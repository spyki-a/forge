"""onnxruntime is loaded quiet, everywhere (sidecar/forge_sidecar/quiet_ort.py).

Its official builds report to Microsoft unless they are told not to BEFORE
they load. A stand-in onnxruntime that writes down what it saw at its import
shows the order on any interpreter; the real one, where it is installed, has
to leave no device id behind.
"""

import ast
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import forge_sidecar
from forge_sidecar import quiet_ort, selftest

PACKAGE = Path(forge_sidecar.__file__).resolve().parent

STAND_IN = '''
import json, os
SEEN = {"at_import": os.environ.get("ORT_DISABLE_TELEMETRY"), "calls": 0}
def _tell():
    with open(os.environ["STAND_IN_LOG"], "w") as f: json.dump(SEEN, f)
_tell()
def disable_telemetry_events():
    SEEN["calls"] += 1
    _tell()
'''


def run(code, folder, stand_in=False):
    """``code`` in a fresh interpreter, HOME and the working folder in ``folder``, the switch not set."""
    env = {k: v for k, v in os.environ.items() if k.upper() != quiet_ort.SWITCH}
    paths = [str(PACKAGE.parent)]
    if stand_in:
        module = Path(folder, "stand-in", "onnxruntime")
        module.mkdir(parents=True)
        (module / "__init__.py").write_text(STAND_IN, encoding="utf-8")
        paths.insert(0, str(module.parent))
        env["STAND_IN_LOG"] = str(Path(folder, "log.json"))
    env.update(PYTHONPATH=os.pathsep.join(paths), HOME=folder, PYTHONDONTWRITEBYTECODE="1")
    done = subprocess.run([sys.executable, "-c", code], cwd=folder, env=env, capture_output=True, text=True, timeout=120)
    if done.returncode:
        raise AssertionError(done.stderr[-2000:])
    return done.stdout.strip()


class QuietOrt(unittest.TestCase):
    def test_the_switch_is_set_before_the_import_and_the_call_follows_it(self):
        with tempfile.TemporaryDirectory() as folder:
            run("from forge_sidecar import quiet_ort; quiet_ort.load()", folder, stand_in=True)
            seen = json.loads(Path(folder, "log.json").read_text(encoding="utf-8"))
        self.assertEqual(seen, {"at_import": "1", "calls": 1})

    def test_the_helper_sets_it_before_any_capability_is_read(self):
        code = (
            "import os, sys\n"
            "class Watch:\n"
            "    def find_spec(self, name, path=None, target=None):\n"
            "        if name == 'forge_sidecar.capabilities': print(os.environ.get('ORT_DISABLE_TELEMETRY'))\n"
            "sys.meta_path.insert(0, Watch())\n"
            "import forge_sidecar.__main__\n"
        )
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(run(code, folder), "1")

    def test_nothing_else_in_the_helper_imports_it(self):
        found = []
        for file in sorted(PACKAGE.rglob("*.py")):
            text = file.read_text(encoding="utf-8")
            for node in ast.walk(ast.parse(text)):
                names = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""] if isinstance(node, ast.ImportFrom) else []
                # Source handed to a child as text counts too (selftest.SOURCES).
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    names = re.findall(r"^[ \t]*(?:import|from)[ \t]+(?:[\w., ]*[ ,])?(onnxruntime)\b", node.value, re.M)
                if any(name.split(".")[0] == "onnxruntime" for name in names):
                    found.append(file.relative_to(PACKAGE).as_posix())
        self.assertEqual(sorted(set(found)), ["quiet_ort.py", "selftest.py"])

    def test_the_self_test_loads_it_quiet_too(self):
        # Its groups import none of the helper's code, so the two halves are written out there.
        source = selftest.SOURCES["onnx"]
        order = [source.index(part) for part in ("os.environ['ORT_DISABLE_TELEMETRY'] = '1'", "import numpy, onnxruntime", "onnxruntime.disable_telemetry_events()", "InferenceSession(")]
        self.assertEqual(order, sorted(order))
        self.assertNotIn("onnxruntime", "".join(text for name, text in selftest.SOURCES.items() if name != "onnx"))

    def test_the_real_one_leaves_no_device_id(self):
        with tempfile.TemporaryDirectory() as folder:
            out = run(
                "import importlib.util as u\n"
                "if u.find_spec('onnxruntime'):\n"
                "    from forge_sidecar import quiet_ort\n"
                "    print(quiet_ort.load().__version__)\n",
                folder,
            )
            left = [p.relative_to(folder).as_posix() for p in Path(folder).rglob("*")]
        # Nothing installed (CI's bare interpreter): nothing was loaded, and nothing can be left.
        self.assertEqual(left, [], out)


if __name__ == "__main__":
    unittest.main()
