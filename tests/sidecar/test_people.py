"""The person in a stretch of video (sidecar/forge_sidecar/capabilities/people.py).

The frames are made up and the model is stood in: a square that moves, found
by its red. The model itself, on real frames, is tests/integration/people.int.test.ts.

Standard library only: unittest, no pytest.
"""

from __future__ import annotations

import os
import tempfile
import unittest
from unittest import mock

from forge_sidecar.capabilities import people
from forge_sidecar.rpc import Cancelled, Unavailable

SIDE = people.SIDE


class Recorder:
    def __init__(self, cancel_after: "int | None" = None) -> None:
        self.seen: list[float] = []
        self.checks, self.cancel_after = 0, cancel_after

    def progress(self, progress: float, message: "str | None" = None) -> None:
        self.seen.append(progress)

    def raise_if_cancelled(self) -> None:
        self.checks += 1
        if self.cancel_after is not None and self.checks > self.cancel_after:
            raise Cancelled()


def frame(left: int, red: int = 255) -> bytes:
    """A red square 64 wide, `left` from the left side, on black."""
    row = bytes(3 * left) + bytes([red, 0, 0]) * 64 + bytes(3 * (SIDE - 64 - left))
    return bytes(3 * SIDE) * 96 + row * 64 + bytes(3 * SIDE) * 96


class Stretch(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory(prefix="forge-people-")
        self.addCleanup(folder.cleanup)
        self.dir = folder.name
        self.frames, self.out = os.path.join(self.dir, "in.rgb"), os.path.join(self.dir, "out.person")

    def write(self, *frames: bytes) -> None:
        with open(self.frames, "wb") as handle:
            handle.write(b"".join(frames))

    def ask(self, runs: "list[int]", context: "Recorder | None" = None) -> "dict[str, object]":
        return people.people({"frames": self.frames, "out": self.out, "runs": runs}, context or Recorder())  # type: ignore[arg-type]


class Params(Stretch):
    def test_what_main_got_wrong_is_said_without_a_name(self) -> None:
        self.write(frame(0))
        for runs in ([], [0], [2], [True], [1.0], "1"):
            with self.assertRaises(ValueError) as caught:
                self.ask(runs)  # type: ignore[arg-type]
            self.assertNotIn(self.dir, str(caught.exception))
        with self.assertRaises(ValueError):
            people.people({"frames": "in.rgb", "out": self.out, "runs": [1]}, Recorder())  # type: ignore[arg-type]

    def test_without_the_model_it_is_unavailable_and_nothing_is_fetched(self) -> None:
        self.write(frame(0))
        with mock.patch.object(people, "model_path", return_value=os.path.join(self.dir, "none")), \
                mock.patch.object(people.media, "fetch_url", side_effect=AssertionError("fetched")):
            with self.assertRaises((Unavailable, ImportError)):
                self.ask([1])
            self.assertFalse(people.people_model({"download": "yes"}, Recorder())["present"])  # type: ignore[arg-type]


class Masks(Stretch):
    def setUp(self) -> None:
        super().setUp()
        try:
            import numpy as np
        except ImportError:
            self.skipTest("numpy is not installed")
        patch = mock.patch.object(people, "_finder", lambda: lambda rgb: rgb[..., 0].astype(np.float32) / 255)
        patch.start()
        self.addCleanup(patch.stop)

    def masks(self) -> "list[bytes]":
        with open(self.out, "rb") as handle:
            raw = handle.read()
        self.assertEqual(len(raw) % (SIDE * SIDE), 0)
        return [raw[at : at + SIDE * SIDE] for at in range(0, len(raw), SIDE * SIDE)]

    def test_each_mask_is_its_own_frames_and_a_quarter_of_its_neighbours(self) -> None:
        self.write(frame(0), frame(64), frame(128))
        self.assertEqual(self.ask([3]), {"frames": 3})
        at = lambda mask, x: mask[128 * SIDE + x]  # noqa: E731
        self.assertEqual([[at(m, x) for x in (32, 96, 160, 224)] for m in self.masks()], [[191, 64, 0, 0], [64, 128, 64, 0], [0, 64, 191, 0]])

    def test_nothing_is_mixed_over_a_jump(self) -> None:
        self.write(frame(0), frame(0), frame(128))
        self.ask([2, 1])
        self.assertEqual([[m[128 * SIDE + x] for x in (32, 160)] for m in self.masks()], [[255, 0], [255, 0], [0, 255]])

    def test_a_stop_leaves_nothing(self) -> None:
        self.write(*[frame(0)] * 9)
        with self.assertRaises(Cancelled):
            self.ask([9], Recorder(cancel_after=4))
        self.assertEqual(os.listdir(self.dir), ["in.rgb"])


if __name__ == "__main__":
    unittest.main()
