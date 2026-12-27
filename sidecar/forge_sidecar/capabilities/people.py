"""The person in a stretch of video, frame by frame, for a poster's moving picture.

Two methods, one OPTIONAL row, as every capability with a model of its own has
them (src/shared/sidecar/protocol.ts, above ModelParams):

- ``vision.people`` (PeopleParams -> PeopleResult): the frames in, one mask a
  frame out. Main decodes: it hands over a file of raw frames, 256 by 256, and
  gets one of raw masks, 256 by 256 of one byte each, in the same order. So
  the frames that are cut are the very frames that are printed, and nothing
  here knows of films, turned phones or frame rates. NEVER downloads.
- ``vision.peopleModel`` (ModelParams -> ModelStatus): whether the model is on
  disk, and the fetch when ``download`` is exactly true.

The model is Google's selfie segmenter (250 KB, Apache 2.0), read by
workers/tflite_onnx.py and run on onnxruntime: 4 ms a frame on the user's Mac.
Never Google's own library, which reports to them with no switch.
"""

from __future__ import annotations

import contextlib
import os
import threading
from typing import Any, Callable

from .. import media, quiet_ort
from ..rpc import Context, Server, Unavailable

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/image_segmenter/"
    "selfie_segmenter/float16/1/selfie_segmenter.tflite"
)
MODEL_SHA256 = "191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b"
MODEL_BYTES = 249_537
MODEL_LABEL = "the person finder"
MODEL_HOST = "storage.googleapis.com"

SIDE = 256
"""The model's own: a frame is SIDE by SIDE of red, green and blue whatever the picture's shape, a mask SIDE by SIDE."""

WORK = "finding the person"


def model_path() -> str:
    return media.fetched_path(MODEL_URL, MODEL_SHA256)


def people_model(params: dict[str, Any], context: Context) -> dict[str, Any]:
    if params.get("download") is True and not os.path.isfile(model_path()):
        media.fetch_url(MODEL_URL, MODEL_SHA256, context, MODEL_LABEL)
    return {"present": os.path.isfile(model_path()), "bytes": MODEL_BYTES, "label": MODEL_LABEL, "host": MODEL_HOST}


def checked(params: dict[str, Any]) -> tuple[str, str, list[int]]:
    """The params, or a ValueError. No message names the file: it would reach the app's log."""
    frames, out, runs = params.get("frames"), params.get("out"), params.get("runs")
    if not (isinstance(frames, str) and os.path.isabs(frames) and isinstance(out, str) and os.path.isabs(out)):
        raise ValueError("vision.people needs whole paths for its frames and its masks")
    if not isinstance(runs, list) or not runs or any(type(n) is not int or n < 1 for n in runs):
        raise ValueError(f"vision.people needs its runs' lengths in frames, not {runs!r}")
    if not os.path.isfile(frames) or os.path.getsize(frames) != sum(runs) * SIDE * SIDE * 3:
        raise ValueError("vision.people got another number of frames than its runs say")
    return frames, out, runs


def _finder() -> Callable[[Any], Any]:
    """One frame (SIDE, SIDE, 3, 0..255) to its mask (SIDE, SIDE, 0..1)."""
    import numpy as np

    from ..workers import tflite_onnx

    path = model_path()
    if not os.path.isfile(path):
        raise Unavailable("The person finder is not on this computer")
    ort = quiet_ort.load()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    try:
        with open(path, "rb") as handle:
            session = ort.InferenceSession(tflite_onnx.onnx_from_tflite(handle.read(), MODEL_LABEL), options, providers=["CPUExecutionProvider"])
    except Exception as exc:
        # Whole when it was fetched, damaged since: gone, so the next press gets it again.
        with contextlib.suppress(OSError):
            os.remove(path)
        raise Unavailable("The person finder's file is damaged. Get it again.") from exc
    name = session.get_inputs()[0].name
    return lambda rgb: session.run(None, {name: rgb[None].astype(np.float32) / 255})[0][0, :, :, 0]


def people(params: dict[str, Any], context: Context) -> dict[str, Any]:
    frames, out, runs = checked(params)
    find = _finder()
    import numpy as np

    total, done = sum(runs), 0
    part = f"{out}.{os.getpid()}-{threading.get_ident()}.part"
    try:
        with open(frames, "rb") as film, open(part, "wb") as made:
            for length in runs:
                # Each mask with its neighbours', one part, two and one: the outline trembles half as much. Never over a jump.
                last = now = None
                for at in range(length + 1):
                    context.raise_if_cancelled()
                    if at < length:
                        after = find(np.frombuffer(film.read(SIDE * SIDE * 3), np.uint8).reshape(SIDE, SIDE, 3))
                    if now is not None:
                        made.write(np.rint((last + 2 * now + after) * 63.75).clip(0, 255).astype(np.uint8).tobytes())
                        done += 1
                        if done % 15 == 0:
                            context.progress(done / total, WORK)
                    last, now = (after if now is None else now), after
        os.replace(part, out)
    except BaseException:
        with contextlib.suppress(OSError):
            os.remove(part)
        raise
    return {"frames": total}


def register(server: Server) -> None:
    import numpy  # noqa: F401 - absent, both methods say so rather than fail at the first press

    quiet_ort.load()
    server.register("vision.people", people)
    server.register("vision.peopleModel", people_model)
