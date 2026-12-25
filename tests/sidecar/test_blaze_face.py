"""The face detector around its network (sidecar/forge_sidecar/workers/blaze_face.py).

What mediapipe did before the network and after it, each step held to a sum written out here another way. That the whole
answers as mediapipe answered was measured on two films which are private and stay on one Mac: every box and every score
of 668 frames the same (blaze_face.py). Here the network is a stand-in, or one written by hand as a .tflite file, which
goes through the real reader, the real onnxruntime and the real worker, so the pack's own CI runs prove all of it but
Google's weights; those are tests/integration/faces.int.test.ts, on a machine that has the file.

Standard library only: unittest, no pytest. The detector is numpy's, so nearly all of it waits for numpy.
"""

from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
import tempfile
import unittest
from fractions import Fraction
from unittest import mock

from test_faces import FFMPEG, FFPROBE, Context, needs_ffmpeg
from test_tflite_onnx import Net

from forge_sidecar.capabilities import faces
from forge_sidecar.workers import blaze_face, mp_faces


class WithNumpy(unittest.TestCase):
    def setUp(self) -> None:
        try:
            import numpy
        except ImportError:
            self.skipTest("numpy is not installed")
        self.np = numpy

    def answers(self, *faces_seen: tuple[int, int, float, float, float, float, float]):  # type: ignore[no-untyped-def]
        """The network's two answers with a face at each ``(row, column, x, y, width, height, score)``, as it gives them:
        the box in the picture's pixels from that place's centre, and the score before the sigmoid."""
        boxes = self.np.zeros((1, 2304, 16), self.np.float32)
        scores = self.np.full((1, 2304, 1), -50, self.np.float32)
        for row, column, x, y, width, height, score in faces_seen:
            boxes[0, row * 48 + column, :4] = x, y, width, height
            scores[0, row * 48 + column, 0] = score
        return boxes, scores


class ThePicture(WithNumpy):
    def pixel(self, frame, x: int, y: int, colour: int) -> int:  # type: ignore[no-untyped-def]
        """One pixel of the 192 by 192 picture, in fractions: OpenCV's bilinear warp, in 32nds, from the pixels' corners."""
        height, width = frame.shape[:2]
        long = max(width, height)
        total = Fraction(0)
        across = round((Fraction(width - long, 2) + Fraction(x * long, 192)) * 32)
        down = round((Fraction(height - long, 2) + Fraction(y * long, 192)) * 32)
        for right in (0, 1):
            for below in (0, 1):
                column, row = across // 32 + right, down // 32 + below
                if 0 <= column < width and 0 <= row < height:
                    share = Fraction(across % 32, 32) if right else 1 - Fraction(across % 32, 32)
                    share *= Fraction(down % 32, 32) if below else 1 - Fraction(down % 32, 32)
                    total += share * int(frame[row, column, colour])
        return int(total + Fraction(1, 2))

    def test_every_pixel_is_the_warps(self) -> None:
        chance = random.Random(7)
        for width, height in ((640, 360), (360, 640), (296, 640), (200, 200), (640, 2), (2, 64), (1600, 214), (100, 64)):
            frame = self.np.random.default_rng(width).integers(0, 256, (height, width, 3), dtype=self.np.uint8)
            picture = blaze_face.Letterbox(width, height)(frame)
            self.assertEqual((picture.shape, picture.dtype), ((1, 192, 192, 3), self.np.dtype("float32")))
            for _ in range(700):
                x, y, colour = chance.randrange(192), chance.randrange(192), chance.randrange(3)
                level = round((float(picture[0, y, x, colour]) + 1) * 127.5, 3)
                self.assertEqual(level, self.pixel(frame, x, y, colour), f"{width}x{height} at {x},{y},{colour}")

    def test_white_is_one_and_the_sides_left_over_are_black(self) -> None:
        picture = blaze_face.Letterbox(320, 160)(self.np.full((160, 320, 3), 255, self.np.uint8))[0]
        self.assertEqual(sorted(set(picture[:, 96, 0].tolist())), [-1.0, 1.0])
        self.assertEqual([i for i in range(192) if picture[i, 96, 0] == 1][:: 95], [48, 143])
        self.assertTrue((picture[60] == 1).all())


class TheFaces(WithNumpy):
    def test_a_place_and_its_box(self) -> None:
        # Row 10, column 30: its centre is at 30.5 and 10.5 of 48. The box's middle is 6 pixels right of it and 3 above.
        edges, scores = blaze_face.candidates(*self.answers((10, 30, 6, -3, 48, 24, 2)), 0.5)
        self.assertEqual(edges.shape, (1, 4))
        x, y = 30.5 / 48 + 6 / 192, 10.5 / 48 - 3 / 192
        for seen, wanted in zip(edges[0], (x - 0.125, y - 0.0625, x + 0.125, y + 0.0625)):
            self.assertAlmostEqual(float(seen), wanted, places=6)
        self.assertAlmostEqual(float(scores[0]), 0.880797, places=6)

    def test_the_likeliest_first_and_the_floor_itself_is_kept(self) -> None:
        seen = self.answers((1, 1, 0, 0, 9, 9, 0), (2, 2, 0, 0, 9, 9, 3), (3, 3, 0, 0, 9, 9, 1), (4, 4, 0, 0, 9, 9, -0.01))
        _edges, scores = blaze_face.candidates(*seen, 0.5)
        self.assertEqual([round(float(one), 4) for one in scores], [0.9526, 0.7311, 0.5])

    def test_an_answer_that_is_no_box_is_no_face_and_a_wild_score_is_quiet(self) -> None:
        nan, inf = float("nan"), float("inf")
        seen = self.answers(
            (1, 1, 0, 0, -9, 9, 3), (2, 2, 0, 0, 9, -9, 3), (3, 3, nan, 0, 9, 9, 3), (4, 4, 0, inf, 9, 9, 3),
            (5, 5, 0, 0, 9, nan, 3), (6, 6, 0, 0, 9, 9, nan), (7, 7, 0, 0, 9, 9, 5000), (8, 8, 0, 0, 9, 9, -5000),
        )
        with self.np.errstate(over="raise", divide="raise"):
            edges, scores = blaze_face.candidates(*seen, 0.0001)
        self.assertEqual((edges.shape, scores.tolist()), ((1, 4), [1.0]))

    def test_the_boxes_of_one_face_are_averaged_by_their_scores_under_the_likeliest_one(self) -> None:
        np = self.np
        edges = np.array([[0.1, 0.1, 0.3, 0.3], [0.12, 0.1, 0.32, 0.34], [0.6, 0.6, 0.8, 0.8]], np.float32)
        (first, score), (second, other) = blaze_face.merged(edges, np.array([0.9, 0.6, 0.5], np.float32))
        self.assertAlmostEqual(score, 0.9, places=6)
        for seen, wanted in zip(first, ((0.1 * 0.9 + 0.12 * 0.6) / 1.5, 0.1, (0.3 * 0.9 + 0.32 * 0.6) / 1.5, (0.3 * 0.9 + 0.34 * 0.6) / 1.5)):
            self.assertAlmostEqual(float(seen), wanted, places=6)
        self.assertAlmostEqual(other, 0.5, places=6)
        np.testing.assert_allclose(second, edges[2], atol=1e-6)

    def test_two_faces_are_one_only_past_three_tenths_shared(self) -> None:
        np = self.np
        # Two boxes 1 by 1, the second moved across: moved by d they share (1 - d) of (1 + d).
        for moved, wanted in ((0.53, 1), (0.545, 2)):
            edges = np.array([[0, 0, 1, 1], [moved, 0, 1 + moved, 1]], np.float32)
            self.assertEqual(len(blaze_face.merged(edges, np.array([0.9, 0.8], np.float32))), wanted, f"{(1 - moved) / (1 + moved):.3f} shared")

    def test_what_two_boxes_share_is_an_area_whatever_their_shape(self) -> None:
        # Two that are twice as long as wide, or as wide as long, the second moved along the long side by d: 2 - d of 2 + d.
        np = self.np
        for wide, high in ((1, 2), (2, 1)):
            for moved, wanted in ((1.06, 1), (1.09, 2)):
                right, down = (moved, 0) if wide > high else (0, moved)
                pair = [[0, 0, wide, high], [right, down, right + wide, down + high]]
                for boxes in (pair, pair[::-1]):
                    found = blaze_face.merged(np.array(boxes, np.float32), np.array([0.9, 0.8], np.float32))
                    self.assertEqual(len(found), wanted, f"{boxes}: {(2 - moved) / (2 + moved):.3f} shared")
        # Beside each other at the same height, and past each other both ways, where two sums below nothing make one above.
        for x, y in ((1.5, 0), (0, 1.5), (1.75, 1.75)):
            boxes = np.array([[0, 0, 1, 1], [x, y, x + 1, y + 1]], np.float32)
            self.assertEqual(len(blaze_face.merged(boxes, np.array([0.9, 0.8], np.float32))), 2, f"moved by {x}, {y}")

    def test_a_face_is_compared_with_the_likeliest_box_and_not_with_the_average(self) -> None:
        # Three in a row, each half over the last: the third shares 0.33 with the second and nothing with the first.
        np = self.np
        edges = np.array([[0, 0, 1, 1], [0.5, 0, 1.5, 1], [1, 0, 2, 1]], np.float32)
        found = blaze_face.merged(edges, np.array([0.9, 0.8, 0.7], np.float32))
        self.assertEqual([round(score, 4) for _edges, score in found], [0.9, 0.7])

    def test_a_box_with_no_size_ends(self) -> None:
        # It overlaps nothing, itself neither: a loop that waits for it to leave would never end.
        np = self.np
        edges = np.array([[0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5], [0, 0, 1, 1]], np.float32)
        # One answer for each round, and none for a fourth: a loop fails here by name, and does not hang the suite.
        rounds = [blaze_face._shared(edges[i], edges[i:]) for i in range(3)]
        with mock.patch.object(blaze_face, "_shared", side_effect=rounds):
            self.assertEqual(len(blaze_face.merged(edges, np.array([0.9, 0.8, 0.7], np.float32))), 3)

    def one(self, width: int, height: int, *seen: tuple) -> list:  # type: ignore[type-arg]
        frame = self.np.zeros((height, width, 3), self.np.uint8)
        return blaze_face.detector(lambda _picture: self.answers(*seen), width, height, 0.5)(frame)

    def test_every_face_in_the_frame_comes_back_the_likeliest_first(self) -> None:
        # Three apart, the smallest the likeliest. Which two a track keeps is by size, and is the worker's to say
        # (mp_faces.boxes_of): it can only choose among all of them.
        found = self.one(192, 192, (10, 10, 0, 0, 20.1, 20.1, 5), (10, 36, 0, 0, 30.1, 30.1, 4), (34, 20, 0, 0, 50.1, 50.1, 3))
        self.assertEqual([box[2:4] for box in found], [(20.0, 20.0), (30.0, 30.0), (50.0, 50.0)])
        self.assertEqual([round(box[4], 4) for box in found], [0.9933, 0.982, 0.9526])
        kept = mp_faces.boxes_of(found, 192, 192, 0.5)
        self.assertEqual([round(box["width"] * 192) for box in kept], [50, 30])

    def test_the_black_sides_are_taken_off_again(self) -> None:
        # The centre of the picture is the frame's centre, whichever way round it is; 192 pixels are its long side.
        # Place 24, 24 is centred at 98 of 192: 2 pixels before it is the middle. A tenth over, or a sum that comes out a
        # hair under a whole pixel is cut to the one before.
        middle = (24, 24, -1.9, -1.9, 48.06, 24.06, 5)
        (wide,) = self.one(640, 360, middle)
        self.assertEqual(wide[:4], (240.0, 140.0, 160.0, 80.0))
        (tall,) = self.one(360, 640, middle)
        self.assertEqual(tall[:4], (100.0, 280.0, 160.0, 80.0))
        self.assertAlmostEqual(tall[4], 0.993307, places=5)

    def test_whole_pixels_are_cut_and_not_rounded(self) -> None:
        # 640 pixels on 192: the box starts at 288.8 and is 64.8 wide.
        (box,) = self.one(640, 640, (24, 24, -2 + 0.36, -2 + 0.36, 19.44, 19.44, 5))
        self.assertEqual(box[:4], (288.0, 288.0, 64.0, 64.0))

    def test_a_corner_past_the_left_or_the_top_comes_to_the_edge_and_the_size_stays(self) -> None:
        # mediapipe's, seen on 120 of the 668 frames: of a face from -32 to 209 it said 0 and 241 wide.
        (box,) = self.one(192, 192, (2, 2, 0, 0, 40.1, 48.1, 5))
        self.assertEqual(box[:4], (0.0, 0.0, 40.0, 48.0))
        # Past the right and the bottom it says what it found, and the track's own rule cuts it (mp_faces.boxes_of).
        (box,) = self.one(192, 192, (45, 45, 0.1, 0.1, 40.1, 48.1, 5))
        self.assertEqual(box[:4], (162.0, 158.0, 40.0, 48.0))


class TheFloorAskedFor(WithNumpy):
    def test_the_worker_hands_the_floor_it_was_asked_to_the_detector(self) -> None:
        # The app asks for 0.5 today; the method takes any, and a face at 0.18 is there at 0.1 and not at 0.5.
        path = os.path.join(tempfile.mkdtemp(prefix="forge-blaze-face-"), "model.tflite")
        self.addCleanup(shutil.rmtree, os.path.dirname(path), True)
        with open(path, "wb") as handle:
            handle.write(b"the network is stood in for")
        network = mock.Mock(run=lambda _names, _given: self.answers((24, 24, 0, 0, 40.1, 40.1, -1.5)))
        frame = self.np.zeros((360, 640, 3), self.np.uint8)
        with mock.patch.object(blaze_face, "session", return_value=network):
            for floor, wanted in ((0.1, [0.1824]), (0.5, [])):
                detect = mp_faces._blaze_face(None, {"model": path, "edge": 640, "width": 1280, "height": 720, "minScore": floor})
                self.assertEqual([round(box[4], 4) for box in detect(frame)], wanted, f"asked for {floor}")


def red_finder() -> bytes:
    """A .tflite file, written by hand, that takes red for a face: a score of 0.95 for each place that is red all over, and
    a box 96 wide and 88 high around a point 4 pixels right of the place and 2 under it, and a quarter more of each, so
    that no sum of the test's ends on a whole pixel."""
    net = Net()
    given = net.tensor([1, 192, 192, 3], blaze_face.INPUT)
    square = {0: 1, 1: 4, 2: 4}
    red = [0.25, 0.0, 0.0] * 16
    score = net.step("CONV_2D", [given, net.half([1, 4, 4, 3], red), net.half([1], [-1.0])], [1, 48, 48, 1], square)
    box = net.step(
        "CONV_2D", [given, net.half([16, 4, 4, 3], [0.0] * 768), net.half([16], [4.25, 2.25, 96.25, 88.25] + [0.0] * 12)], [1, 48, 48, 16], square,
    )
    boxes = net.step("RESHAPE", [box], [1, 2304, 16], {}, blaze_face.BOXES)
    scores = net.step("RESHAPE", [score], [1, 2304, 1], {}, blaze_face.SCORES)
    return net.file(given, [boxes, scores])


class TheWholeWay(WithNumpy):
    """A film, the helper's method, the real worker in its own process, the real reader and onnxruntime, on a network made by hand."""

    @needs_ffmpeg
    def test_a_red_square_is_found_where_it_is(self) -> None:
        folder = tempfile.mkdtemp(prefix="forge-blaze-face-")
        self.addCleanup(shutil.rmtree, folder, True)
        film = os.path.join(folder, "red.mp4")
        # 768 by 384, analysed at half of that, where two pixels are one of the picture's. The square is there for the
        # first second, from 80 to 144 across and 40 to 88 down of the analysed frame.
        subprocess.run(
            [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=768x384:r=10:d=2",
             "-vf", "drawbox=x=160:y=80:w=128:h=96:color=red:t=fill:enable='lt(t,1)'", "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv444p", film],
            check=True,
        )
        model = red_finder()
        environ = {"FORGE_CACHE_DIR": os.path.join(folder, "cache"), "FORGE_MODELS_DIR": os.path.join(folder, "models")}
        with mock.patch.dict(os.environ, environ), mock.patch.object(faces, "MODEL_SHA256", self.sha256(model)):
            os.environ.pop(faces.FAKE_ENV, None)
            path = faces.model_path()
            os.makedirs(os.path.dirname(path))
            with open(path, "wb") as handle:
                handle.write(model)
            asked = {"path": film, "ffmpeg": FFMPEG, "ffprobe": FFPROBE, "width": 768, "height": 384, "key": "1:2", "edge": 384}
            answer = faces.faces(asked, Context())
        self.assertEqual((answer["frames"], answer["withFace"], answer["detector"]), (10, 5, faces.DETECTOR))
        with open(answer["track"], encoding="utf-8") as handle:
            samples = json.load(handle)["samples"]
        self.assertEqual([len(sample["faces"]) for sample in samples], [1] * 5 + [0] * 5)
        # The square is the places from 10 to 17 across and 17 to 22 down, whose middle is 56 and 80 of the picture. The
        # box around it is 12 to 108 across and 38 to 126 down there: 24 to 216 of the analysed frame, and -20 to 156,
        # brought to 0 with its height as it was.
        self.assertEqual(
            samples[0]["faces"], [{"x": round(24 / 384, 4), "y": 0.0, "width": round(192 / 384, 4), "height": round(176 / 192, 4), "score": samples[0]["faces"][0]["score"]}],
        )
        self.assertAlmostEqual(samples[0]["faces"][0]["score"], 0.952, delta=0.004)

    def sha256(self, data: bytes) -> str:
        import hashlib

        return hashlib.sha256(data).hexdigest()

    def test_the_network_runs_on_one_thread_and_on_the_processor(self) -> None:
        from forge_sidecar import quiet_ort

        ort = quiet_ort.load()
        made: list = []
        real = ort.InferenceSession

        def watched(*args: object, **kwargs: object) -> object:
            made.append((args[1].intra_op_num_threads, kwargs))  # type: ignore[attr-defined]
            return real(*args, **kwargs)

        with mock.patch.object(ort, "InferenceSession", side_effect=watched):
            session = blaze_face.session(ort, red_finder())
        self.assertEqual(made, [(1, {"providers": ["CPUExecutionProvider"], "enable_fallback": 0})])
        self.assertEqual(session.get_providers(), ["CPUExecutionProvider"])


class NoModelNoStart(unittest.TestCase):
    def test_a_file_that_is_no_model_is_said_in_one_line(self) -> None:
        # Through the worker's own load, onnxruntime stood in: the reader comes first, so a bare interpreter runs this.
        folder = tempfile.mkdtemp(prefix="forge-blaze-face-")
        self.addCleanup(shutil.rmtree, folder, True)
        path = os.path.join(folder, "model.tflite")
        with open(path, "wb") as handle:
            handle.write(b"<html>\n<body>not here</body>\n</html>" * 40)
        spec = {"mode": "detect", "model": path, "edge": 640, "width": 640, "height": 360, "minScore": 0.5}
        said: list[str] = []
        with mock.patch.dict("sys.modules", {"numpy": mock.Mock()}), \
                mock.patch.object(mp_faces.quiet_ort, "load", return_value=mock.Mock(__version__="1.30.0")), \
                mock.patch.object(mp_faces, "_say", side_effect=lambda *words: said.append(" ".join(map(str, words)))):
            code = mp_faces.load(spec, {})
        self.assertEqual(code, mp_faces.EXIT_IMPORT)
        self.assertRegex(said[0], r"^ready 1\.30\.0 \d+\.\d{3}$")
        self.assertEqual(said[1:], ["error import ValueError: the face finder's file could not be read: it is not a TensorFlow Lite file"])


if __name__ == "__main__":
    unittest.main()
