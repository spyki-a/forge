"""A clip's voice and its music as two files, for the timeline.

Two methods, one OPTIONAL row:

- ``audio.split`` (SplitParams -> SplitResult): a stretch of a file's sound
  split into ``<hash>.vocals.wav`` and ``<hash>.music.wav``, 16-bit stereo at
  44.1 kHz, each exactly as long as the stretch, and adding up to it sample
  for sample. NEVER downloads: with the model not on disk, or damaged there,
  it answers ``Unavailable``.
- ``audio.splitModel`` (ModelParams -> ModelStatus): whether the model is on
  disk, with its size and host, and the fetch when ``download`` is exactly
  true. Why two methods is in src/shared/sidecar/protocol.ts above ModelParams.

The work is ``forge_sidecar.workers.mdx_split``, a child process handled as
faces.py handles its own: its progress relayed, a cancel closing its stdin and
killing it if it has not gone within ``faces.STOP_GRACE_S``, and whatever it
left half-written removed.

Not ``audio.stems`` (stems.py), which stays as it is.
"""

from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Mapping

from .. import media
from ..rpc import Context, Server, Unavailable
from . import faces

MODEL_URL = "https://downloads.3dit.meme/models/UVR-MDX-NET-Inst_HQ_4.onnx"
MODEL_SHA256 = "3c4b5b9b05090fdf238f38ba5046813982d50e2a652e9cb3324ea79720c3c9c8"
MODEL_BYTES = 59_074_342
MODEL_LABEL = "the voice splitter"
MODEL_HOST = "downloads.3dit.meme"
MODEL_NET = {"nFft": 5120, "dimF": 2560, "dimT": 256, "hop": 1024, "compensate": 1.019}
"""What this one file was trained with, which it does not carry: UVR's own table under the file's hash. Its answer is
the MUSIC, ``compensate`` too quiet."""

SPLIT_VERSION = 1
"""Part of the files' names: raised when the same sound would come out split another way."""

SPARE_BYTES = 500_000_000
"""What a split leaves free on the disk after its two files."""

TOO_LONG = "This stretch is too long to split in one go. Split a shorter clip."

WORK = "splitting vocals and music"

WORKER_MODULE = "forge_sidecar.workers.mdx_split"
WORKER_BOOTSTRAP = faces.worker_bootstrap(WORKER_MODULE)

BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
"""subprocess's own name for it exists on Windows alone."""

FAKE_ENV = "FORGE_SPLIT_WORKER_FAKE"
"""workers/mdx_split.py's, a literal copy (the helper imports no worker), held equal by tests/sidecar/test_separate.py."""


# ------------------------------------------------------------------- model


def model_path() -> str:
    return media.fetched_path(MODEL_URL, MODEL_SHA256)


def model_status() -> dict[str, Any]:
    return {"present": os.path.isfile(model_path()), "bytes": MODEL_BYTES, "label": MODEL_LABEL, "host": MODEL_HOST}


def split_model(params: dict[str, Any], context: Context) -> dict[str, Any]:
    """``audio.splitModel``: answer, and fetch only when ``download`` is exactly true."""
    if params.get("download") is True and not os.path.isfile(model_path()):
        media.fetch_url(MODEL_URL, MODEL_SHA256, context, MODEL_LABEL)
    return model_status()


# ----------------------------------------------------------------- settings


def settings(params: dict[str, Any]) -> dict[str, Any]:
    """SplitParams checked. No message here names the file: it would reach the app's log."""
    for name in ("path", "ffmpeg", "outDir", "key"):
        if not isinstance(params.get(name), str) or not params[name]:
            raise ValueError(f"Splitting a sound needs {name}")
    if not os.path.isfile(params["path"]):
        raise ValueError("The file to split: no such file or directory")
    start, end = faces._finite(params.get("startMs")), faces._finite(params.get("endMs"))
    if start is None or end is None or start < 0 or end <= start:
        raise ValueError(f"Splitting a sound needs startMs and endMs in order, not {params.get('startMs')!r} and {params.get('endMs')!r}")
    frames = max(1, round((end - start) * media.AUDIO_RATE / 1000))
    # A wav counts what follows its first 8 bytes in 32 bits: 6 h 45 min.
    if wav_bytes(frames) - 8 > 0xFFFFFFFF:
        raise ValueError(TOO_LONG)
    return {
        **{name: params[name] for name in ("path", "ffmpeg", "outDir", "key")},
        "startMs": start,
        "endMs": end,
        "frames": frames,
    }


def split_paths(s: dict[str, Any], environ: Mapping[str, str] = os.environ) -> dict[str, str]:
    """``{vocals, music}``: two names on one hash of everything that decides what is in them, a stand-in included."""
    identity = {
        "version": SPLIT_VERSION,
        "model": MODEL_SHA256,
        "standIn": environ.get(FAKE_ENV) or None,
        **{name: s[name] for name in ("path", "key", "startMs", "endMs")},
    }
    digest = hashlib.sha1(json.dumps(identity, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    return {half: os.path.join(s["outDir"], f"{digest}.{half}.wav") for half in ("vocals", "music")}


def wav_bytes(frames: int) -> int:
    """A whole half's size on disk: its header, then 16 bits for each side of each sample."""
    return 44 + frames * 4


def _whole(path: str, frames: int) -> bool:
    try:
        return os.path.getsize(path) == wav_bytes(frames)
    except OSError:
        return False


def coreml_cache() -> str | None:
    """Where Core ML keeps its converted copy of the model: one folder for this file at this fixed shape. None off a Mac."""
    if sys.platform != "darwin":
        return None
    shape = f"1x4x{MODEL_NET['dimF']}x{MODEL_NET['dimT']}"
    return os.path.join(media.cache_dir("coreml"), f"{MODEL_SHA256[:16]}-{shape}")


# ------------------------------------------------------------------- worker


class WorkerDied(Unavailable):
    """The worker ended without saying why. ``backend`` is what it had answered by then, if it had."""

    def __init__(self, code: int, tail: str, backend: str | None = None) -> None:
        super().__init__(f"{MODEL_LABEL} stopped (code {code})" + (f": {tail}" if tail else ""))
        self.code = code
        self.backend = backend


def worker_command(base: Mapping[str, str] = os.environ) -> dict[str, Any]:
    """How the worker is started: argv, cwd and environment, the one place the tests stand in for."""
    return {
        "argv": [sys.executable or "python", *faces.WORKER_FLAGS, "-c", WORKER_BOOTSTRAP],
        "cwd": faces.PACKAGE_PARENT,
        "env": faces.worker_env(base),
    }


def run_worker(spec: dict[str, Any], context: Context) -> str:
    """One split in the worker, its progress relayed; which backend answered, once both files are in place.

    Raises ``Cancelled``, ``ValueError`` (the sound cannot be split, in the worker's own words) or ``Unavailable``
    (it could not start, or it died). However it ends, no ``.part`` stays: removed here, after the worker has gone,
    because Windows will not remove a file somebody still has open.
    """
    command = worker_command()
    lines: "queue.Queue[str | None]" = queue.Queue()
    said: dict[str, str] = {}
    code: int | None = None

    with tempfile.TemporaryFile() as errors:
        began = time.monotonic()
        process = subprocess.Popen(
            command["argv"], cwd=command["cwd"], env=command["env"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errors,
            # The window stays usable beside a worker that takes every core: here on Windows, os.nice in the worker elsewhere.
            **{name: flags | BELOW_NORMAL_PRIORITY_CLASS for name, flags in media._NO_WINDOW.items()},
        )
        print(f"separate: worker {process.pid} started", file=sys.stderr, flush=True)

        def read() -> None:
            try:
                for raw in process.stdout:
                    lines.put(raw.decode("utf-8", "replace").strip())
            finally:
                lines.put(None)

        reader = threading.Thread(target=read, daemon=True)
        reader.start()
        try:
            with contextlib.suppress(OSError):  # it died before reading: its exit code says why
                process.stdin.write(json.dumps(spec).encode("utf-8") + b"\n")
                process.stdin.flush()
            while True:
                context.raise_if_cancelled()
                try:
                    line = lines.get(timeout=0.1)
                except queue.Empty:
                    if "ready" not in said and time.monotonic() - began >= faces.READY_TIMEOUT_S:
                        break
                    continue
                if line is None:
                    code = process.wait()
                    break
                kind, _, rest = line.partition(" ")
                said[kind] = rest
                if kind == "progress":
                    done, _, count = rest.partition(" ")
                    context.progress(int(done) / int(count), f"{WORK} ({done} of {count})")
                elif kind in ("ready", "note"):
                    print(f"separate: worker {process.pid} {line}", file=sys.stderr, flush=True)
        finally:
            faces._stop(process)
            reader.join(timeout=5.0)
            # faces.run_worker's rule: closing a pipe another thread is still reading would wait for it.
            if not reader.is_alive():
                process.stdout.close()
            for half in ("vocals", "music"):
                with contextlib.suppress(OSError):
                    os.remove(spec[half]["partial"])
            print(f"separate: worker {process.pid} ended (code {process.returncode}) after {time.monotonic() - began:.1f} s", file=sys.stderr, flush=True)
        tail = faces.last_words(faces.worker_log(errors))

    if code == 0 and "done" in said:
        return said["done"]
    if code is None:
        raise Unavailable(f"{MODEL_LABEL} did not start within {faces.READY_TIMEOUT_S:g} s" + (f": {tail}" if tail else ""))
    what, _, message = said.get("error", "").partition(" ")
    if what == "import":
        raise Unavailable(f"{MODEL_LABEL} could not start: {message}")
    if what == "input":
        raise ValueError(message)
    raise WorkerDied(code, tail, said.get("done"))


# -------------------------------------------------------------------- split


def split(params: dict[str, Any], context: Context) -> dict[str, Any]:
    """``audio.split``: the files already there, else the model gate, the room on the disk, then the worker."""
    s = settings(params)
    files = split_paths(s)

    def answer(backend: str | None) -> dict[str, Any]:
        return {**files, "startMs": s["startMs"], "durationMs": s["endMs"] - s["startMs"], "backend": backend, "cached": backend is None}

    def whole() -> bool:
        # Only both together: one alone may have been made on another backend, and would not add up with a new other one.
        return all(_whole(path, s["frames"]) for path in files.values())

    if whole():
        context.progress(1.0, WORK)
        return answer(None)

    model = model_path()
    if not os.path.isfile(model):
        raise Unavailable(f"{MODEL_LABEL} is not downloaded yet ({media._megabytes(MODEL_BYTES)} from {MODEL_HOST})")
    # A damaged file fails every split, or, hurt in its weights alone (64 KB of zeros), makes each one a little wrong;
    # and Get fetches nothing while a file of that name is there. Asked here and not in model_status, which is a
    # question the window asks. A stand-in never opens the file.
    if not os.environ.get(FAKE_ENV) and media.sha256_of(model) != MODEL_SHA256:
        try:
            os.remove(model)
        except FileNotFoundError:
            pass
        except OSError:  # held open on Windows: still there, so Get would fetch nothing, as the face finder says it (faces.py)
            raise Unavailable(f"{MODEL_LABEL}'s file is damaged and could not be removed; try again in a moment") from None
        raise Unavailable(f"{MODEL_LABEL}'s file was damaged and has been removed; get it again")

    os.makedirs(s["outDir"], exist_ok=True)
    if shutil.disk_usage(s["outDir"]).free < 2 * wav_bytes(s["frames"]) + SPARE_BYTES:
        raise ValueError("not enough free disk space")

    spec = {
        **{name: s[name] for name in ("path", "ffmpeg", "startMs", "endMs", "frames")},
        "model": model,
        "net": MODEL_NET,
        "coreml": coreml_cache(),
        **{half: {"file": path, "partial": f"{path}.{os.getpid()}-{context.request_id}.part"} for half, path in files.items()},
    }

    def work(spec: dict[str, Any]) -> dict[str, Any]:
        try:
            return answer(run_worker(spec, context))
        except WorkerDied as died:
            # It died on its way out with its work done, as a native library's own shutdown can make it; or, on Windows,
            # another split of this stretch was first and its files are in use. The halves are there either way.
            if not whole():
                raise
            print(f"separate: the worker ended with code {died.code}, both halves in place", file=sys.stderr, flush=True)
            return answer(died.backend)

    context.progress(0.0, WORK)
    try:
        return work(spec)
    except WorkerDied as died:
        # Killed by a signal, so perhaps by Core ML, which the worker could not live to turn away from.
        if died.code >= 0 or spec["coreml"] is None:
            raise
        print(f"separate: {died}; once more without Core ML", file=sys.stderr, flush=True)
        shutil.rmtree(spec["coreml"], ignore_errors=True)
        return work({**spec, "coreml": None})


def register(server: Server) -> None:
    # Only looked for: the worker loads them, and the helper's own copy of the model's library is depth's.
    for name in ("numpy", "onnxruntime"):
        if importlib.util.find_spec(name) is None:
            raise Unavailable(f"{name} is not installed (pip install -r sidecar/requirements.txt)")
    server.register("audio.split", split)
    server.register("audio.splitModel", split_model)
