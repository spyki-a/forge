"""The one door to onnxruntime: loaded with its usage reports switched off.

onnxruntime's official builds report to Microsoft by default (its own
``Privacy.md``, 1.30.0: "Telemetry is turned **ON** by default"). On macOS and
Linux that is an HTTPS upload; on Windows it is the system's own event log.
Measured on the Mac (2026-12-25, 1.30.0): ``import onnxruntime`` alone makes
``Library/Application Support/Microsoft/DeveloperTools/.onnxruntime`` with a
device id in it. The app promises that it sends nothing by itself but the
update check, so this is off, in two halves because neither is enough:

- ``ORT_DISABLE_TELEMETRY=1``, set BEFORE the import, stops all of it on macOS
  and Linux. Set after the import, or replaced by the call below, the first
  message is already queued. Privacy.md lists it as "non-Windows";
- ``disable_telemetry_events()``, right after the import, is the switch
  Windows has, for this process only: every child that loads onnxruntime
  makes the call for itself.

So nothing under ``forge_sidecar`` imports onnxruntime any other way but the
self-test's child, which writes the same two lines out because it imports none
of the helper (tests/sidecar/test_quiet_ort.py holds both). A library that imports it by itself
(faster-whisper's voice detector) runs in the helper's own process, after
``depth.register`` has come through here.
"""

from __future__ import annotations

import os
from typing import Any

SWITCH = "ORT_DISABLE_TELEMETRY"


def hush() -> None:
    """Set the switch for this process and for every child that copies its environment."""
    os.environ[SWITCH] = "1"


def load() -> Any:
    """``onnxruntime``, quiet. Raises ImportError where it is not installed."""
    hush()
    import onnxruntime

    onnxruntime.disable_telemetry_events()
    return onnxruntime
