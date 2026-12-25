"""Google's BlazeFace, its full-range model, on onnxruntime: the faces in one frame.

Until 2026-12-25 the worker ran this model through Google's own library, mediapipe, which sends usage reports to
``play.googleapis.com`` about a minute after it starts (``portable_clearcut_uploader.cc`` in its log) and has no official
way to stop it (google-ai-edge/mediapipe issues 6291 and 6397). The app tells people that it sends nothing by itself. So
the same downloaded file runs on onnxruntime, loaded quiet (quiet_ort.py), and what mediapipe did around the network is
done here, to the pixel, so that nobody's faces move: against the tracks mediapipe 0.10.35 wrote of two films on this
Mac (668 frames, 795 faces, down to a score of 0.1), every frame has the same faces, and every box and every score is the
same at the four decimals a track keeps. What decided each step is noted where it is.

numpy is imported by the functions that need it: the worker's other parts run on a bare interpreter.
"""

from __future__ import annotations

from typing import Any, Callable

from . import tflite_onnx

Detection = tuple[float, float, float, float, float]
"""``(x, y, width, height, score)`` in the frame's pixels: whole ones, as mediapipe gave them."""

INPUT, BOXES, SCORES = "input", "reshaped_regressor_face_4", "reshaped_classifier_face_4"
"""The network's own names: a 192x192 picture in, and for each of 2,304 places a box (with six points of the face, not
used here) and a score."""

SIDE = 192
CELLS = 48
"""The places: a grid of 48 by 48, each the centre of 4x4 of the picture's pixels, and each a box as large as the whole."""

OVERLAP = 0.3
"""Two boxes that share more than this of what they cover together are one face: mediapipe's own default."""

THREADS = 1
"""It runs beside an edit. Two threads are faster at the network alone (3.4 ms a frame for 5.4, this Mac), but a pass over
a 4K film was no quicker for it (2.0 s on one, 2.2 on two: ffmpeg wants the cores), and the second one spins between
frames, so the pass took twice the processor time (2.9 s for 1.4)."""


def session(ort: Any, tflite: bytes) -> Any:
    """The network in ``tflite``, the downloaded file's bytes, ready to run. On the processor.

    Not on Core ML, which has little to win: over the 4K film ffmpeg took 12 s of processor time and all of this 1.4.
    """
    options = ort.SessionOptions()
    options.intra_op_num_threads = THREADS
    return ort.InferenceSession(tflite_onnx.onnx_from_tflite(tflite), options, providers=["CPUExecutionProvider"], enable_fallback=0)


# -------------------------------------------------------------- the picture


class Letterbox:
    """A frame of one size as the network sees it: whole, its long side 192, black on the two sides left over.

    OpenCV's ``warpPerspective``, which mediapipe calls for this, to the bit. It counts from the pixels' corners and not
    from their centres, works in thirty-seconds of a pixel, and takes the four pixels around each place without averaging
    the ones it skips. The first two were tried the other way against the tracks: from the centres 68 of 287 frames had
    another number of faces, and without the thirty-seconds 2 had, and scores moved by up to 0.013.
    """

    def __init__(self, width: int, height: int) -> None:
        import numpy as np

        self.long = max(width, height)
        self.left, self.top = (width - self.long) / 2, (height - self.long) / 2
        self.across = self._places(self.left, width)
        self.down = self._places(self.top, height)
        # The numbers the network was trained on: 0 to 255 as -1 to 1. Black is -1, not 0.
        self.levels = np.arange(256, dtype=np.float32) * np.float32(2 / 255) - np.float32(1)

    def _places(self, start: float, size: int) -> tuple[Any, Any, Any]:
        """For each of the 192: the pixel before it, the one after it, and the second one's share in 32nds.

        A pixel outside the frame is number ``size``, the black one that ``__call__`` puts behind the last.
        """
        import numpy as np

        at = np.rint((start + np.arange(SIDE) * (self.long / SIDE)) * 32).astype(np.int64)
        before, share = at >> 5, at & 31
        first, second = (np.where((one >= 0) & (one < size), one, size) for one in (before, before + 1))
        return first, second, share.astype(np.int32)

    def __call__(self, frame: Any) -> Any:
        """``(1, 192, 192, 3)`` of 32-bit floats from the frame's rows, columns and three colours, 8 bits each."""
        import numpy as np

        framed = np.zeros((frame.shape[0] + 1, frame.shape[1] + 1, 3), np.uint8)
        framed[:-1, :-1] = frame
        above, below, down = self.down
        first, second, across = self.across
        down, across = down[:, None, None], across[None, :, None]
        upper, lower = framed[above], framed[below]
        mixed = (upper[:, first] * (32 - across) + upper[:, second] * across) * (32 - down)
        mixed += (lower[:, first] * (32 - across) + lower[:, second] * across) * down
        return self.levels[mixed + 512 >> 10][None]


# --------------------------------------------------------------- the faces


def candidates(boxes: Any, scores: Any, min_score: float) -> tuple[Any, Any]:
    """The places that hold a face, the likeliest first: ``(n, 4)`` left, top, right and bottom, 0 to 1, and ``(n,)`` scores."""
    import numpy as np

    # mediapipe holds an answer within 100 of nothing. 80 is enough below it, and past 88 a 32-bit exponential overflows,
    # which numpy says on stderr, where the helper looks for why a worker died.
    likely = 1 / (1 + np.exp(-np.clip(scores.reshape(-1), -80, 100)))
    # In 32 bits, as mediapipe asks it: a score of exactly 0.1 is kept at 0.1.
    kept = np.nonzero(likely >= np.float32(min_score))[0]
    kept = kept[np.argsort(-likely[kept], kind="stable")]
    x, y, width, height = boxes.reshape(-1, boxes.shape[-1])[kept, :4].T / SIDE
    x, y = x + (kept % CELLS + 0.5) / CELLS, y + (kept // CELLS + 0.5) / CELLS
    edges = np.stack([x - width / 2, y - height / 2, x + width / 2, y + height / 2], axis=1)
    # The network can answer with a size below nothing, which mediapipe drops too, or with what is no number at all.
    whole = np.isfinite(edges).all(axis=1) & (width >= 0) & (height >= 0)
    return edges[whole], likely[kept][whole]


def _shared(one: Any, others: Any) -> Any:
    """How much of what ``one`` and each of ``others`` cover together is covered by both, 0 to 1."""
    import numpy as np

    width = np.minimum(others[:, 2], one[2]) - np.maximum(others[:, 0], one[0])
    height = np.minimum(others[:, 3], one[3]) - np.maximum(others[:, 1], one[1])
    both = np.where((width > 0) & (height > 0), width * height, 0)
    area = (others[:, 2] - others[:, 0]) * (others[:, 3] - others[:, 1]) + (one[2] - one[0]) * (one[3] - one[1]) - both
    return np.where(area > 0, both / np.where(area > 0, area, 1), 0)


def merged(edges: Any, scores: Any) -> list[tuple[Any, float]]:
    """One box for each face: the likeliest and all that overlap it, averaged by their scores, under the likeliest's score.

    mediapipe's WEIGHTED suppression. The plain rule, which keeps the likeliest box and drops the rest, puts the boxes
    elsewhere, because a face answers from a dozen places and each draws its box a little differently.
    """
    found = []
    while len(scores):
        same = _shared(edges[0], edges) > OVERLAP
        if not same[0]:  # a box with no size overlaps nothing, itself neither
            same[0] = True
        weight = scores[same]
        found.append(((edges[same] * weight[:, None]).sum(axis=0) / weight.sum(), float(scores[0])))
        edges, scores = edges[~same], scores[~same]
    return found


def detector(run: Callable[[Any], tuple[Any, Any]], width: int, height: int, min_score: float) -> Callable[[Any], list[Detection]]:
    """The faces of one ``width`` by ``height`` frame. ``run`` is the network: the picture in, its boxes and scores out."""
    letterbox = Letterbox(width, height)

    def detect(frame: Any) -> list[Detection]:
        found: list[Detection] = []
        for edges, score in merged(*candidates(*run(letterbox(frame)), min_score)):
            left, top, right, bottom = (float(edge) * letterbox.long for edge in edges)
            x, y = int(left + letterbox.left), int(top + letterbox.top)
            # Cut down to whole pixels, not rounded: 83 of 287 frames were the same with rounding. And a corner past the
            # left or the top edge is brought to it with the box's size left alone, so the box ends too far in by what
            # was outside. mediapipe's way, kept: a person's reframe was made with it.
            found.append((float(max(x, 0)), float(max(y, 0)), float(int(right - left)), float(int(bottom - top)), score))
        return found

    return detect
