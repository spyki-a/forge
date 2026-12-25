"""The helper's shared media code (sidecar/forge_sidecar/media.py, docs/CLIPS.md §3.6).

Run by tests/integration/sidecarMedia.int.test.ts with the helper's own
interpreter when there is one (sidecar/.venv), else the bare one CI installs —
so everything that needs numpy says so and skips, and everything else must
pass on an interpreter with nothing installed. Fixtures are made with the
bundled ffmpeg the suite hands over (FORGE_TEST_FFMPEG, FORGE_TEST_FFPROBE) and
left in FORGE_TEST_OUT, beside the other render checks' artefacts.

Standard library only: unittest, no pytest.
"""

from __future__ import annotations

import array
import hashlib
import http.client
import http.server
import importlib
import io
import os
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
from typing import Callable, Iterator
from unittest import mock

from forge_sidecar import media
from forge_sidecar.rpc import Cancelled, Server

FFMPEG = os.environ.get("FORGE_TEST_FFMPEG", "")
FFPROBE = os.environ.get("FORGE_TEST_FFPROBE", "")
OUT = os.environ.get("FORGE_TEST_OUT") or tempfile.mkdtemp(prefix="forge-media-")
_MADE_OUT = OUT != os.environ.get("FORGE_TEST_OUT")


def tearDownModule() -> None:
    # A folder of our own (run by hand, no FORGE_TEST_OUT) goes; the runner's is its to keep.
    if _MADE_OUT:
        shutil.rmtree(OUT, True)

try:
    import numpy  # noqa: F401

    HAVE_NUMPY = True
except ImportError:
    HAVE_NUMPY = False

needs_ffmpeg = unittest.skipUnless(FFMPEG and FFPROBE, "FORGE_TEST_FFMPEG and FORGE_TEST_FFPROBE are not set")
needs_numpy = unittest.skipUnless(HAVE_NUMPY, "numpy is not installed")


def ffmpeg(*args: str) -> None:
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


_made: dict[str, str] = {}


def fixture(name: str) -> str:
    """Each fixture once per run, into FORGE_TEST_OUT."""
    if name in _made:
        return _made[name]
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    encode = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]
    if name == "still.png":
        ffmpeg("-f", "lavfi", "-i", "testsrc=size=640x360:rate=1", "-frames:v", "1", path)
    elif name == "plain.mp4":
        # 2 s at 30 fps: red for the first second, blue for the second.
        ffmpeg("-f", "lavfi", "-i", "color=c=red:s=640x360:r=30:d=1",
               "-f", "lavfi", "-i", "color=c=blue:s=640x360:r=30:d=1",
               "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", *encode, path)
    elif name == "pattern.mp4":
        ffmpeg("-loop", "1", "-framerate", "30", "-i", fixture("still.png"), "-t", "1", *encode, path)
    elif name == "rot90.mp4":
        ffmpeg("-i", fixture("pattern.mp4"), "-c", "copy", "-metadata:s:v:0", "rotate=90", path)
    elif name == "rot180.mp4":
        ffmpeg("-i", fixture("pattern.mp4"), "-c", "copy", "-metadata:s:v:0", "rotate=180", path)
    elif name == "numbered.mp4":
        # 2 s at 30 fps, each frame its own grey (16 + 3n): which source frame a sample is, read off its pixels.
        ffmpeg("-f", "lavfi", "-i", "color=c=black:s=64x36:r=30:d=2,format=yuv420p,geq=lum='16+3*N':cb=128:cr=128",
               "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", path)
    elif name == "long.mp4":
        ffmpeg("-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=20", *encode, path)
    else:
        raise KeyError(name)
    _made[name] = path
    return path


class Recorder:
    """A request's context: records progress, cancels after `cancel_after` checks."""

    def __init__(self, cancel_after: int | None = None) -> None:
        self.seen: list[tuple[float | None, str | None]] = []
        self.checks = 0
        self.cancel_after = cancel_after

    def progress(self, progress: float | None, message: str | None = None) -> None:
        self.seen.append((progress, message))

    def raise_if_cancelled(self) -> None:
        self.checks += 1
        if self.cancel_after is not None and self.checks > self.cancel_after:
            raise Cancelled()


# ------------------------------------------------------------------ probing


class DisplayRotation(unittest.TestCase):
    def test_matrix_angle_negated_and_folded(self) -> None:
        def turn(angle: object) -> int:
            return media.display_rotation({"side_data_list": [{"side_data_type": "Display Matrix", "rotation": angle}]})

        self.assertEqual(turn(90), 270)
        self.assertEqual(turn(-90), 90)
        self.assertEqual(turn(180), 180)
        self.assertEqual(turn("-90"), 90)
        self.assertEqual(turn(-89.6), 90)
        self.assertEqual(turn(45), 315)

    def test_the_tag_alone_is_not_a_turn(self) -> None:
        self.assertEqual(media.display_rotation({"tags": {"rotate": "90"}}), 0)
        self.assertEqual(media.display_rotation({}), 0)


@needs_ffmpeg
class ProbeUpright(unittest.TestCase):
    def test_an_untagged_clip_is_as_coded(self) -> None:
        probed = media.probe_upright(fixture("plain.mp4"), FFPROBE)
        self.assertEqual((probed["width"], probed["height"], probed["rotation"]), (640, 360, 0))
        self.assertAlmostEqual(probed["durationMs"], 2000, delta=40)
        self.assertAlmostEqual(probed["fps"], 30, places=3)

    def test_a_90_remux_is_upright(self) -> None:
        probed = media.probe_upright(fixture("rot90.mp4"), FFPROBE)
        self.assertEqual((probed["width"], probed["height"]), (360, 640))
        self.assertIn(probed["rotation"], (90, 270))

    def test_a_half_turn_keeps_its_sides(self) -> None:
        probed = media.probe_upright(fixture("rot180.mp4"), FFPROBE)
        self.assertEqual((probed["width"], probed["height"], probed["rotation"]), (640, 360, 180))

    def test_a_still_has_no_duration_or_rate(self) -> None:
        probed = media.probe_upright(fixture("still.png"), FFPROBE)
        self.assertEqual(probed, {"width": 640, "height": 360, "rotation": 0, "durationMs": None, "fps": None})

    def test_require_upright_refuses_the_coded_size(self) -> None:
        path = fixture("rot90.mp4")
        self.assertEqual(media.require_upright(path, FFPROBE, 360, 640)["width"], 360)
        with self.assertRaises(media.SizeMismatch) as caught:
            media.require_upright(path, FFPROBE, 640, 360)
        self.assertIn("360×640 upright", str(caught.exception))


# ----------------------------------------------------------------- decoding


@needs_ffmpeg
@needs_numpy
class Decode(unittest.TestCase):
    def test_one_frame_at_a_time_from_before_the_input(self) -> None:
        path = fixture("plain.mp4")
        early = media.decode_rgb(path, FFMPEG, 64, 36, at_ms=500)
        late = media.decode_rgb(path, FFMPEG, 64, 36, at_ms=1500)
        self.assertEqual(early.shape, (36, 64, 3))
        self.assertGreater(int(early[18, 32, 0]), 200)  # red
        self.assertGreater(int(late[18, 32, 2]), 200)  # blue

    def test_a_still_is_never_seeked(self) -> None:
        # Any -ss before a JPEG decodes nothing; at_ms=0 must still answer.
        jpeg = os.path.join(OUT, "still.jpg")
        ffmpeg("-i", fixture("still.png"), jpeg)
        self.assertEqual(media.decode_rgb(jpeg, FFMPEG, 64, 36, at_ms=0).shape, (36, 64, 3))

    def test_the_turned_clip_decodes_at_its_upright_size_and_the_right_way_round(self) -> None:
        import numpy as np

        probed = media.probe_upright(fixture("rot90.mp4"), FFPROBE)
        turned = media.decode_rgb(fixture("rot90.mp4"), FFMPEG, probed["width"] // 2, probed["height"] // 2)
        coded = media.decode_rgb(fixture("pattern.mp4"), FFMPEG, 320, 180)
        self.assertEqual(turned.shape, (320, 180, 3))
        # The decoder turned it counter-clockwise (transpose=cclock), np.rot90's
        # direction: measured 1.95 against the coded frame turned that way, and
        # 206 the other way (scaled before the turn rather than after, hence not 0).
        difference = np.abs(turned.astype(int) - np.rot90(coded).astype(int)).mean()
        self.assertLess(difference, 6)


def spawned() -> tuple[list[subprocess.Popen], object]:
    """Every decoder iter_frames starts, kept so a test can see it was killed and reaped."""
    made: list[subprocess.Popen] = []
    real = subprocess.Popen

    def spy(*args: object, **kwargs: object) -> subprocess.Popen:
        process = real(*args, **kwargs)
        made.append(process)
        return process

    return made, mock.patch.object(media.subprocess, "Popen", side_effect=spy)


@needs_ffmpeg
@needs_numpy
class IterFrames(unittest.TestCase):
    def test_counts_and_times(self) -> None:
        path = fixture("plain.mp4")
        frames = list(media.iter_frames(path, FFMPEG, 5, 64, 36))
        self.assertEqual([ms for ms, _ in frames], list(range(0, 2000, 200)))
        self.assertTrue(all(frame.shape == (36, 64, 3) for _, frame in frames))
        window = list(media.iter_frames(path, FFMPEG, 5, 64, 36, start_ms=500, end_ms=1500))
        self.assertEqual([ms for ms, _ in window], [500, 700, 900, 1100, 1300])
        # The window's frames are the source's: red before the cut at 1 s, blue after.
        self.assertGreater(int(window[0][1][18, 32, 0]), 200)
        self.assertGreater(int(window[-1][1][18, 32, 2]), 200)

    def test_a_cancel_kills_the_decoder(self) -> None:
        path = fixture("long.mp4")
        made, patch = spawned()
        context = Recorder(cancel_after=3)
        started = time.monotonic()
        with patch:
            got = []
            with self.assertRaises(Cancelled):
                for item in media.iter_frames(path, FFMPEG, 30, 640, 360, context=context):
                    got.append(item[0])
        elapsed = time.monotonic() - started
        self.assertEqual(len(got), 3)
        self.assertEqual(len(made), 1)
        # Killed and reaped, not left to decode 20 s of video nobody reads.
        self.assertIsNotNone(made[0].returncode)
        self.assertNotEqual(made[0].returncode, 0)
        self.assertLess(elapsed, 5)

    def test_stopping_early_kills_the_decoder(self) -> None:
        path = fixture("long.mp4")
        made, patch = spawned()
        with patch:
            frames = media.iter_frames(path, FFMPEG, 30, 640, 360)
            for count, _ in enumerate(frames, start=1):
                if count == 50:
                    break
            frames.close()
        self.assertIsNotNone(made[0].returncode)
        self.assertNotEqual(made[0].returncode, 0)


class _Frame:
    """What ``np.frombuffer(chunk, dtype=np.uint8).reshape(h, w, 3)`` gives
    iter_frames, without numpy: the frame's bytes, and the shape asked for."""

    def __init__(self, data: bytes) -> None:
        self.data = bytes(data)
        self.shape: tuple[int, ...] = (len(self.data),)

    def reshape(self, *shape: int) -> "_Frame":
        self.shape = shape
        return self


#: Just as much numpy as iter_frames uses, so its stream runs where numpy is absent.
BYTES_NUMPY = types.SimpleNamespace(uint8="uint8", frombuffer=lambda data, dtype: _Frame(data))


def rgb_at(data: bytes, width: int, x: int, y: int, frame: int = 0, height: int = 0) -> tuple[int, int, int]:
    """One pixel of raw rgb24 bytes — frame ``frame`` of a stream of ``width``×``height`` frames."""
    at = frame * width * height * 3 + (y * width + x) * 3
    return data[at], data[at + 1], data[at + 2]


@needs_ffmpeg
class DecodeWithoutNumpy(unittest.TestCase):
    """The decodes again, on an interpreter with nothing installed.

    CI's helper interpreter is a bare 3.12 (no ``pip install``), so the numpy
    cases above skip there — and that run is the only one on the 2018 Windows
    ffmpeg. These hand the helper's own argv (``decode_args``, ``frame_args``)
    to the bundled ffmpeg and read the bytes, and run ``iter_frames`` itself
    with a stand-in numpy, so the seek before ``-i``, the ``fps=5`` count,
    the turned clip's decode and cancel → kill are measured on that build too
    (docs/CLIPS.md §3.6). On the venv they run beside the numpy cases.
    """

    W, H = 64, 36

    def bytes_of(self, argv: list[str]) -> bytes:
        result = subprocess.run(argv, capture_output=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr.decode("utf-8", "replace"))
        return result.stdout

    def test_one_frame_seeked_from_before_the_input(self) -> None:
        path = fixture("plain.mp4")
        early = self.bytes_of(media.decode_args(path, FFMPEG, self.W, self.H, at_ms=500))
        late = self.bytes_of(media.decode_args(path, FFMPEG, self.W, self.H, at_ms=1500))
        self.assertEqual(len(early), self.W * self.H * 3)
        self.assertEqual(len(late), self.W * self.H * 3)
        # Measured on the Mac's 4.4: (252, 0, 0) and (0, 0, 253).
        red, _, blue = rgb_at(early, self.W, 32, 18)
        self.assertGreater(red, 200)
        self.assertLess(blue, 60)
        red, _, blue = rgb_at(late, self.W, 32, 18)
        self.assertGreater(blue, 200)
        self.assertLess(red, 60)

    def test_a_jpeg_at_zero_is_one_frame(self) -> None:
        jpeg = os.path.join(OUT, "still-bare.jpg")
        ffmpeg("-i", fixture("still.png"), jpeg)
        self.assertEqual(len(self.bytes_of(media.decode_args(jpeg, FFMPEG, self.W, self.H, at_ms=0))), self.W * self.H * 3)

    def test_the_turned_clip_decodes_upright_and_counter_clockwise(self) -> None:
        probed = media.probe_upright(fixture("rot90.mp4"), FFPROBE)
        self.assertEqual((probed["width"], probed["height"]), (360, 640))
        w, h = probed["width"] // 2, probed["height"] // 2  # 180×320, as the decoder delivers it
        turned = self.bytes_of(media.decode_args(fixture("rot90.mp4"), FFMPEG, w, h))
        coded = self.bytes_of(media.decode_args(fixture("pattern.mp4"), FFMPEG, h, w))  # 320×180, as stored
        self.assertEqual(len(turned), w * h * 3)

        def against(clockwise: bool) -> float:
            # Row i, column j of the turned frame, from the coded one (h wide, w tall).
            total = 0
            for i in range(h):
                for j in range(w):
                    source = ((w - 1 - j) * h + i) if clockwise else (j * h + (h - 1 - i))
                    for k in range(3):
                        total += abs(turned[(i * w + j) * 3 + k] - coded[source * 3 + k])
            return total / (w * h * 3)

        # Measured 1.95 counter-clockwise (transpose=cclock, np.rot90's way) and
        # 206 clockwise; not 0 because the turn comes after the scale here.
        self.assertLess(against(clockwise=False), 6)
        self.assertGreater(against(clockwise=True), 100)

    def test_the_stream_is_five_frames_a_second(self) -> None:
        path = fixture("plain.mp4")
        frame = self.W * self.H * 3
        whole = self.bytes_of(media.frame_args(path, FFMPEG, 5, self.W, self.H))
        self.assertEqual(len(whole), 10 * frame)  # 2 s at fps=5
        window = self.bytes_of(media.frame_args(path, FFMPEG, 5, self.W, self.H, 500, 1500))
        self.assertEqual(len(window), 5 * frame)  # 500, 700, 900, 1100, 1300
        # From the source's own times: red before the cut at 1 s, blue after.
        self.assertGreater(rgb_at(window, self.W, 32, 18, 0, self.H)[0], 200)
        self.assertGreater(rgb_at(window, self.W, 32, 18, 2, self.H)[0], 200)
        self.assertGreater(rgb_at(window, self.W, 32, 18, 3, self.H)[2], 200)
        self.assertGreater(rgb_at(window, self.W, 32, 18, 4, self.H)[2], 200)

    def test_each_sample_is_the_frame_on_screen_at_its_label(self) -> None:
        """``fps=5:round=up``: sample i is source frame 6i on 30 fps, the one on screen at i × 200 ms.

        ``fps``' default rounds to nearest, and gave frames 2, 8, 14… — 66.7 ms
        past each label (measured on the Mac's 4.4, docs/EFFECTS.md §54), so a
        sample labelled just before a cut carried the next shot's face. Each
        frame's grey is read off the stream at 30 a second first, so the
        colour conversion is the same on both sides; on CI this runs on the
        2018 Windows build.
        """
        path = fixture("numbered.mp4")
        grey = lambda data, i: data[i * self.W * self.H * 3 + (18 * self.W + 32) * 3]  # noqa: E731
        every = self.bytes_of(media.frame_args(path, FFMPEG, 30, self.W, self.H))
        frames = len(every) // (self.W * self.H * 3)
        self.assertEqual(frames, 60)
        levels = [grey(every, n) for n in range(frames)]
        self.assertEqual(len(set(levels)), 60, f"every frame its own grey: {levels}")

        def shown(data: bytes) -> list[int]:
            count = len(data) // (self.W * self.H * 3)
            return [min(range(frames), key=lambda n: abs(levels[n] - grey(data, i))) for i in range(count)]

        self.assertEqual(shown(self.bytes_of(media.frame_args(path, FFMPEG, 5, self.W, self.H))), [0, 6, 12, 18, 24, 30, 36, 42, 48, 54])
        # From a seek: 500 ms is frame 15, and each sample after it its own label's frame.
        self.assertEqual(shown(self.bytes_of(media.frame_args(path, FFMPEG, 5, self.W, self.H, 500, 1500))), [15, 21, 27, 33, 39])

    def test_iter_frames_streams_with_nothing_installed(self) -> None:
        path = fixture("plain.mp4")
        with mock.patch.dict(sys.modules, {"numpy": BYTES_NUMPY}):
            frames = list(media.iter_frames(path, FFMPEG, 5, self.W, self.H))
            window = list(media.iter_frames(path, FFMPEG, 5, self.W, self.H, start_ms=500, end_ms=1500))
        self.assertEqual([ms for ms, _ in frames], list(range(0, 2000, 200)))
        self.assertTrue(all(len(f.data) == self.W * self.H * 3 and f.shape == (self.H, self.W, 3) for _, f in frames))
        self.assertEqual([ms for ms, _ in window], [500, 700, 900, 1100, 1300])
        self.assertGreater(rgb_at(window[0][1].data, self.W, 32, 18)[0], 200)
        self.assertGreater(rgb_at(window[-1][1].data, self.W, 32, 18)[2], 200)

    def test_started_is_told_the_decoders_pid_before_the_first_frame(self) -> None:
        # The face worker notes ffmpeg's start through this (workers/mp_faces.py), so a
        # pass stuck before its first frame says whether its decoder ever started.
        made, patch = spawned()
        seen: list[tuple[str, int]] = []
        with patch, mock.patch.dict(sys.modules, {"numpy": BYTES_NUMPY}):
            for ms, _ in media.iter_frames(fixture("plain.mp4"), FFMPEG, 5, self.W, self.H, started=lambda pid: seen.append(("started", pid))):
                seen.append(("frame", ms))
        self.assertEqual(len(made), 1)
        self.assertEqual(seen[0], ("started", made[0].pid))
        self.assertEqual([what for what, _ in seen].count("started"), 1)
        self.assertEqual([at for what, at in seen if what == "frame"], list(range(0, 2000, 200)))

    def test_a_cancel_kills_the_decoder_with_nothing_installed(self) -> None:
        path = fixture("long.mp4")  # made before the spy, so only the decoder is counted
        made, patch = spawned()
        context = Recorder(cancel_after=3)
        got = []
        started = time.monotonic()
        with patch, mock.patch.dict(sys.modules, {"numpy": BYTES_NUMPY}):
            with self.assertRaises(Cancelled):
                for ms, _ in media.iter_frames(path, FFMPEG, 30, 640, 360, context=context):
                    got.append(ms)
        self.assertEqual(len(got), 3)
        self.assertEqual(len(made), 1)
        self.assertIsNotNone(made[0].returncode)
        self.assertNotEqual(made[0].returncode, 0)
        self.assertLess(time.monotonic() - started, 5)

    def test_stopping_early_kills_the_decoder_with_nothing_installed(self) -> None:
        path = fixture("long.mp4")
        made, patch = spawned()
        with patch, mock.patch.dict(sys.modules, {"numpy": BYTES_NUMPY}):
            frames = media.iter_frames(path, FFMPEG, 30, 640, 360)
            for count, _ in enumerate(frames, start=1):
                if count == 50:
                    break
            frames.close()
        self.assertIsNotNone(made[0].returncode)
        self.assertNotEqual(made[0].returncode, 0)


class FrameArgs(unittest.TestCase):
    def test_the_seek_is_before_the_input_and_the_span_after(self) -> None:
        argv = media.frame_args("in.mp4", "ffmpeg", 5, 64, 36, 1500, 2500)
        self.assertLess(argv.index("-ss"), argv.index("-i"))
        self.assertGreater(argv.index("-t"), argv.index("-i"))
        self.assertEqual(argv[argv.index("-ss") + 1], "1.500")
        self.assertEqual(argv[argv.index("-t") + 1], "1.000")
        self.assertNotIn("-ss", media.frame_args("in.mp4", "ffmpeg", 5, 64, 36))


# ------------------------------------------------------------------ folders


class AudioArgs(unittest.TestCase):
    """``audio_args``: the argv, and what the bundled ffmpeg makes of it. Its 2018 filters are held in oldestFfmpeg.test.ts."""

    def samples(self, *stretch: float, path: str) -> "array.array[float]":
        out = subprocess.run(media.audio_args(path, FFMPEG, *stretch), check=True, capture_output=True).stdout
        return array.array("f", out)

    def test_a_whole_file_is_not_cut_and_a_stretch_starts_early_by_the_lead(self) -> None:
        whole = media.audio_args("/in.mp4", "ff")
        self.assertNotIn("-ss", whole)
        self.assertEqual(whole[whole.index("-af") + 1], "aresample=44100:async=1:first_pts=0")
        part = media.audio_args("/in.mp4", "ff", 3000, 7000)
        self.assertEqual(part[part.index("-ss") + 1], "2.750")
        self.assertLess(part.index("-ss"), part.index("-i"))
        self.assertIn("atrim=start_sample=11025:end_sample=187425", part[part.index("-af") + 1])
        # Nothing to seek over inside the first quarter second, and the cut is still at the start asked for.
        near = media.audio_args("/in.mp4", "ff", 100, 1100)
        self.assertNotIn("-ss", near)
        self.assertIn("atrim=start_sample=4410:end_sample=48510", near[near.index("-af") + 1])

    @needs_ffmpeg
    def test_a_stretch_is_the_whole_files_own_samples(self) -> None:
        # An mp3, whose decoder gets its first frames wrong after a seek: without the lead this missed by -10.8 dB.
        path = os.path.join(OUT, "stretch.mp3")
        ffmpeg("-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*(200+90*t)*t)|0.4*sin(2*PI*(900-70*t)*t)':s=48000:d=4", "-b:a", "192k", path)
        whole, part = self.samples(path=path), self.samples(1500, 2500, path=path)
        self.assertEqual(len(part), 44_100 * 2)
        first = round(1.5 * 44_100) * 2
        self.assertLess(max(abs(a - b) for a, b in zip(part, whole[first:first + len(part)])), 1e-4)

    @needs_ffmpeg
    def test_a_sound_that_starts_late_keeps_its_gap(self) -> None:
        # Raw samples carry no clock: without first_pts=0 the sound came out 0.5 s early, against its own picture.
        path = os.path.join(OUT, "late.mov")
        ffmpeg("-f", "lavfi", "-i", "color=c=black:s=64x64:r=30:d=2", "-itsoffset", "0.5",
               "-f", "lavfi", "-i", "aevalsrc=0.5:s=44100:d=1", "-c:v", "mpeg4", "-c:a", "pcm_s16le", path)
        for start, at in ((0, 0.5), (300, 0.2)):
            sound = self.samples(start, 2000, path=path)
            begins = next(i for i, x in enumerate(sound) if abs(x) > 0.1) // 2
            self.assertLessEqual(abs(begins - at * 44_100), 44, f"from {start} ms")
            self.assertEqual(max(map(abs, sound[:begins * 2 - 88])), 0)

    @needs_ffmpeg
    def test_of_two_sounds_the_first_is_decoded(self) -> None:
        # A screen recorder keeps the screen's sound and the microphone's apart. Both mapped come out as one stream,
        # twice as long, a piece of each in turn, and ffmpeg calls that good.
        path = os.path.join(OUT, "two-sounds.mkv")
        ffmpeg("-f", "lavfi", "-i", "aevalsrc=0.25|0.25:s=44100:d=1", "-f", "lavfi", "-i", "aevalsrc=0.75|0.75:s=44100:d=1",
               "-map", "0", "-map", "1", "-c:a", "pcm_s16le", path)
        sound = self.samples(path=path)
        self.assertEqual((len(sound), {round(x, 2) for x in sound}), (2 * 44_100, {0.25}))


class Folders(unittest.TestCase):
    def test_models_dir(self) -> None:
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": "/somewhere/models"}):
            self.assertEqual(media.models_dir(), "/somewhere/models")
        env = {k: v for k, v in os.environ.items() if k != "FORGE_MODELS_DIR"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(media.models_dir(), os.path.join(os.path.expanduser("~"), ".cache", "forge", "models"))

    def test_cache_dir_honours_the_variable(self) -> None:
        with mock.patch.dict(os.environ, {"FORGE_CACHE_DIR": os.path.join("x", "helper-cache")}):
            self.assertEqual(media.cache_dir("parallax"), os.path.join("x", "helper-cache", "parallax"))
            self.assertEqual(media.cache_dir("faces"), os.path.join("x", "helper-cache", "faces"))
        env = {k: v for k, v in os.environ.items() if k != "FORGE_CACHE_DIR"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(media.cache_dir("parallax"), os.path.join(os.path.expanduser("~"), ".cache", "forge", "parallax"))

    def test_cache_dir_is_one_folder_name(self) -> None:
        for bad in ("", ".", "..", "a/b", "a\\b", "c:d"):
            with self.assertRaises(ValueError, msg=bad):
                media.cache_dir(bad)

    def test_parallax_bakes_go_where_the_app_says(self) -> None:
        # depth.py imports nothing heavy at module level, so this runs on a bare interpreter.
        depth = importlib.import_module("forge_sidecar.capabilities.depth")
        with mock.patch.dict(os.environ, {"FORGE_CACHE_DIR": os.path.join("user", "data", "helper-cache")}):
            self.assertEqual(depth._cache_dir(), os.path.join("user", "data", "helper-cache", "parallax"))


# ---------------------------------------------------------------- downloads


class Downloads(unittest.TestCase):
    def test_a_revision_must_be_a_commit(self) -> None:
        # Refused before anything is asked of the Hub. A stand-in
        # huggingface_hub records any call, so the guard is tested offline,
        # installed or not: with the real one, a loose revision let through
        # went to huggingface.co and was caught only by the Hub's 401.
        calls: list[str] = []

        def recorded(name: str) -> object:
            def call(*_args: object, **_kwargs: object) -> None:
                calls.append(name)
                raise AssertionError(f"{name} was asked for a loose revision")

            return call

        hub = types.SimpleNamespace(
            hf_hub_download=recorded("hf_hub_download"),
            try_to_load_from_cache=recorded("try_to_load_from_cache"),
        )
        with mock.patch.dict(sys.modules, {"huggingface_hub": hub}):
            for loose in ("main", "v1.0", "4472b73", None):
                with self.assertRaises(ValueError, msg=str(loose)):
                    media.download("org/repo", "model.onnx", loose, None, "a model")  # type: ignore[arg-type]
        self.assertEqual(calls, [])

    def test_byte_progress_lands_inside_the_span(self) -> None:
        context = Recorder()
        bar = media.progress_class(context, "the depth model", (0.2, 0.3))(total=27_258_801, initial=0, unit="B", desc="x")
        with bar:
            for _ in range(27):
                bar.update(1_000_000)
            bar.update(258_801)
        fractions = [p for p, _ in context.seen]
        self.assertEqual(fractions[0], 0.2)
        self.assertAlmostEqual(fractions[-1], 0.3)
        self.assertEqual(fractions, sorted(fractions))
        self.assertTrue(all(0.2 <= f <= 0.3 for f in fractions))
        self.assertLessEqual(len(fractions), 101)
        self.assertEqual(context.seen[-1][1], "downloading the depth model (27 MB, first run only)")

    def test_sizes_read_as_the_dock_writes_them(self) -> None:
        # docs/CLIPS.md §4.8: "gets the face finder, 1.1 MB, first time".
        self.assertEqual(media._megabytes(1_083_786), "1.1 MB")
        self.assertEqual(media._megabytes(3_000_000), "3 MB")
        self.assertEqual(media._megabytes(9_960_000), "10 MB")
        self.assertEqual(media._megabytes(27_258_801), "27 MB")
        self.assertEqual(media._megabytes(114_538_221), "115 MB")
        self.assertEqual(media._megabytes(229_746), "under 1 MB")

    def test_a_cancel_stops_a_download_at_its_next_chunk(self) -> None:
        # The bar is hf_hub_download's only call back into the request, so it
        # is the download's cancel: depth's models and the subject finder stop
        # within a chunk, not at the end of 115 MB.
        context = Recorder(cancel_after=2)
        bar = media.progress_class(context, "the subject finder")(total=10_000_000)
        bar.update(1_000_000)
        with self.assertRaises(Cancelled):
            bar.update(1_000_000)
        self.assertEqual(context.checks, 3)
        # Without a request there is nothing to cancel, and nothing is asked.
        quiet = media.progress_class(None, "a file")(total=10)
        quiet.update(5)

    def test_no_total_is_one_message_without_a_fraction(self) -> None:
        context = Recorder()
        bar = media.progress_class(context, "a file")(total=None)
        bar.update(10)
        bar.update(10)
        self.assertEqual(context.seen, [(None, "downloading a file (first run only)")])


class FetchUrl(unittest.TestCase):
    def setUp(self) -> None:
        self.models = tempfile.mkdtemp(prefix="forge-models-")
        self.addCleanup(shutil.rmtree, self.models, True)
        self.source = os.path.join(self.models, "source model.tflite")
        with open(self.source, "wb") as handle:
            handle.write(os.urandom(300_000))
        with open(self.source, "rb") as handle:
            self.sha = hashlib.sha256(handle.read()).hexdigest()
        self.url = pathlib.Path(self.source).as_uri()

    def test_kept_under_its_hash_once_it_matches(self) -> None:
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}):
            path = media.fetch_url(self.url, self.sha, Recorder(), "the face model")
            self.assertEqual(os.path.dirname(path), os.path.join(self.models, "files"))
            self.assertTrue(os.path.basename(path).startswith(self.sha[:16] + "-"))
            with open(path, "rb") as handle:
                self.assertEqual(hashlib.sha256(handle.read()).hexdigest(), self.sha)
            # Kept: a second ask does not fetch again.
            os.remove(self.source)
            self.assertEqual(media.fetch_url(self.url, self.sha, None, "the face model"), path)

    def test_fetched_path_is_where_fetch_url_keeps_it(self) -> None:
        # Asked before any fetch, it names the file fetch_url then keeps — and
        # asking makes nothing. faces.model_path is this.
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}):
            expected = media.fetched_path(self.url, self.sha.upper())
            self.assertFalse(os.path.exists(os.path.dirname(expected)))
            self.assertEqual(media.fetch_url(self.url, self.sha, None, "the face model"), expected)
        self.assertTrue(os.path.basename(expected).startswith(self.sha[:16] + "-"))
        with self.assertRaises(ValueError):
            media.fetched_path(self.url, "not a hash")

    def test_a_wrong_hash_keeps_nothing(self) -> None:
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}):
            with self.assertRaises(ValueError):
                media.fetch_url(self.url, "0" * 64, None, "the face model")
            folder = os.path.join(self.models, "files")
            self.assertEqual(os.listdir(folder) if os.path.isdir(folder) else [], [])

    def fetch_from(self, *bodies: object, context: object = None, size: int = 1000) -> tuple[object, int]:
        """``fetch_url`` against ``bodies``, one an ask: bytes, or an exception met after the first 256 of a body.
        ``(what came back or was raised, how often it was asked)``."""
        def respond(body: object) -> mock.MagicMock:
            raw = io.BytesIO(body if isinstance(body, bytes) else os.urandom(256))

            def read(amount: int = -1) -> bytes:
                chunk = raw.read(min(amount, 256))
                if not chunk and isinstance(body, Exception):
                    raise body
                return chunk

            response = mock.MagicMock()
            response.headers = {"Content-Length": str(size)}
            response.read1.side_effect = read
            response.__enter__.return_value = response
            return response

        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}), \
                mock.patch("urllib.request.urlopen", side_effect=[respond(body) for body in bodies]) as opened:
            try:
                answer: object = media.fetch_url("https://example.invalid/m/blaze.tflite", self.sha, context, "the face finder")  # type: ignore[arg-type]
            except Exception as exc:  # noqa: BLE001 - the answer under test
                answer = exc
        return answer, opened.call_count

    def test_a_body_cut_short_every_time_says_so_and_keeps_nothing(self) -> None:
        # http.client hands back b'' at an early end instead of raising, so a
        # dropped connection looks like a whole, short file (measured through
        # the dev sandbox's proxy: 4 of 5 fetches of the face finder).
        answer, asked = self.fetch_from(*[os.urandom(600)] * 5)
        self.assertEqual(asked, 3)
        self.assertIsInstance(answer, ValueError)
        self.assertIn("was cut short (600 of 1,000 bytes); try again", str(answer))
        self.assertNotIn("sha256", str(answer))
        self.assertEqual(os.listdir(os.path.join(self.models, "files")), [])

    def test_a_body_cut_short_is_asked_for_again_from_its_start(self) -> None:
        # Cut quietly, then by an error in the middle, then whole: the file is the third answer alone, and the bar,
        # which had reached 60%, waits there rather than running back.
        for broken in (ConnectionResetError("reset"), http.client.IncompleteRead(b"")):
            whole = os.urandom(1000)
            self.sha = hashlib.sha256(whole).hexdigest()
            context = Recorder()
            answer, asked = self.fetch_from(whole[:600], broken, whole, context=context)
            self.assertEqual(asked, 3)
            with open(str(answer), "rb") as handle:
                self.assertEqual(handle.read(), whole)
            # 256 bytes a read: 0, 256, 512, 600, then the third answer's from 768 on, counted from its own start.
            self.assertEqual([round(progress, 2) for progress, _message in context.seen], [0, 0.26, 0.51, 0.6, 0.77, 1])

    def test_an_answer_that_would_be_the_same_again_is_asked_for_once(self) -> None:
        answer, asked = self.fetch_from(os.urandom(1000), os.urandom(1000))
        self.assertEqual(asked, 1)
        self.assertIn("does not match its sha256", str(answer))
        self.assertEqual(os.listdir(os.path.join(self.models, "files")), [])
        refused = urllib.error.HTTPError("https://example.invalid/m", 404, "Not Found", http.client.HTTPMessage(), io.BytesIO())
        self.addCleanup(refused.close)
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}), \
                mock.patch("urllib.request.urlopen", side_effect=refused) as opened:
            with self.assertRaises(urllib.error.HTTPError):
                media.fetch_url("https://example.invalid/m/blaze.tflite", self.sha, None, "the face finder")
        self.assertEqual(opened.call_count, 1)

    def fetch_over_http(self, answer: Callable[[http.server.BaseHTTPRequestHandler], None], context: object = None) -> str:
        """``fetch_url`` in a real HTTP conversation with a server that gives ``answer``, over a socket pair: the dev
        sandbox lets nothing listen on a port."""
        class Storage(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                answer(self)

            def log_message(self, *_args: object) -> None:
                pass

        def connect(connection: http.client.HTTPConnection) -> None:
            connection.sock, far = socket.socketpair()
            self.server = threading.Thread(target=lambda: (Storage(far, ("", 0), None), far.close()), daemon=True)  # type: ignore[arg-type,func-returns-value]
            self.server.start()
            self.addCleanup(self.server.join, 5)

        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}), \
                mock.patch("http.client.HTTPConnection.connect", connect), \
                mock.patch("urllib.request.getproxies", return_value={}):
            return media.fetch_url("http://storage.invalid/models/model.onnx", self.sha, context, "a model")  # type: ignore[arg-type]

    def test_it_names_itself_as_the_app_does(self) -> None:
        # The app's own storage answers 403 to the name urllib sends by itself, and so does this one.
        named: list[str] = []
        with open(self.source, "rb") as handle:
            body = handle.read()

        def answer(storage: http.server.BaseHTTPRequestHandler) -> None:
            named.append(storage.headers["User-Agent"])
            storage.send_response(403 if named[-1].startswith("Python-urllib") else 200)
            storage.send_header("Content-Length", str(len(body)))
            storage.end_headers()
            storage.wfile.write(body)

        self.assertTrue(os.path.isfile(self.fetch_over_http(answer)))
        self.assertEqual(named, ["3dit"])

    def test_a_cancel_is_heard_at_the_next_bytes_however_few(self) -> None:
        # A thousand bytes of 59 MB, then a line that goes quiet: waiting for a whole megabyte, or for as much as 64 KB,
        # nobody would hear the cancel that came with them.
        heard = threading.Event()
        quiet: list[bool] = []

        def answer(storage: http.server.BaseHTTPRequestHandler) -> None:
            storage.send_response(200)
            storage.send_header("Content-Length", "59000000")
            storage.end_headers()
            storage.wfile.write(bytes(1000))
            quiet.append(heard.wait(3))

        # Asked before the first read, twice; the third time is after it.
        with self.assertRaises(Cancelled):
            self.fetch_over_http(answer, Recorder(cancel_after=2))
        heard.set()
        self.server.join(5)
        self.assertEqual(quiet, [True], "the cancel was heard only once the line had closed")

    def test_a_press_after_a_cancelled_one_keeps_its_own_download(self) -> None:
        # The app forgets a cancelled fetch at once, and one on a quiet line hears of it only when the line speaks again:
        # here in the middle of the next press's download. With one .part between them it took that one's away.
        whole = os.urandom(1000)
        self.sha = hashlib.sha256(whole).hexdigest()
        quiet, awake = threading.Event(), threading.Event()

        def response(half_way: Callable[[], object]) -> mock.MagicMock:
            def body() -> Iterator[bytes]:
                yield whole[:500]
                half_way()
                yield whole[500:]
                yield b""

            made = mock.MagicMock()
            made.headers = {"Content-Length": "1000"}
            made.read1.side_effect = body()
            made.__enter__.return_value = made
            return made

        first_said: list[object] = []
        cancelled = threading.Event()
        context = types.SimpleNamespace(progress=lambda *_: None, raise_if_cancelled=lambda: self.stop_if(cancelled))

        def press(context: object) -> str:
            return media.fetch_url("https://example.invalid/m/model.onnx", self.sha, context, "a model")  # type: ignore[arg-type]

        def first() -> None:
            try:
                first_said.append(press(context))
            except Cancelled as exc:
                first_said.append(type(exc))

        thread = threading.Thread(target=first, daemon=True)
        answers = [response(lambda: (quiet.set(), awake.wait(5))), response(lambda: (awake.set(), thread.join(5)))]
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}), mock.patch("urllib.request.urlopen", side_effect=answers):
            thread.start()
            self.assertTrue(quiet.wait(5))
            cancelled.set()
            path = press(None)
        self.assertEqual(first_said, [Cancelled])
        with open(path, "rb") as handle:
            self.assertEqual(handle.read(), whole)
        self.assertEqual(os.listdir(os.path.dirname(path)), [os.path.basename(path)])

    @staticmethod
    def stop_if(event: threading.Event) -> None:
        if event.is_set():
            raise Cancelled()

    def test_what_a_killed_helper_left_goes_at_the_next_fetch(self) -> None:
        # Up to 59 MB that nothing else would remove: its name carries the number of a process that is gone.
        with mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}):
            target = media.fetched_path(self.url, self.sha)
            os.makedirs(os.path.dirname(target))
            for name, age in (("left", 7200), ("being written", 30)):
                path = f"{target}.{name}.part"
                with open(path, "wb"):
                    pass
                os.utime(path, (time.time() - age,) * 2)
            other = os.path.join(os.path.dirname(target), "another-model.onnx.1-1.part")
            with open(other, "wb"):
                pass
            os.utime(other, (1, 1))
            media.fetch_url(self.url, self.sha, None, "a model")
        self.assertEqual(sorted(os.listdir(os.path.dirname(target))),
                         sorted(map(os.path.basename, (target, f"{target}.being written.part", other))))

    def test_https_is_verified_with_certifi_added_to_the_platform_roots(self) -> None:
        # The dev Mac's python.org 3.14 has an empty etc/openssl: urllib's
        # default context alone failed with CERTIFICATE_VERIFY_FAILED.
        seen: list[object] = []

        def opened(_request: object, timeout: float | None = None, context: object = None) -> object:
            seen.append(context)
            raise urllib.error.URLError("no network in this test")

        for certifi, added in ((types.SimpleNamespace(where=lambda: "/certifi/cacert.pem"), True), (None, False)):
            tls = mock.Mock()
            with mock.patch("ssl.create_default_context", return_value=tls) as made, \
                    mock.patch.dict(sys.modules, {"certifi": certifi}), \
                    mock.patch("urllib.request.urlopen", side_effect=opened), \
                    mock.patch.dict(os.environ, {"FORGE_MODELS_DIR": self.models}):
                with self.assertRaises(urllib.error.URLError):
                    media.fetch_url("https://storage.googleapis.com/m/blaze.tflite", self.sha, None, "the face finder")
            # The platform's roots first, never replaced: a company's own root stays trusted.
            made.assert_called_once_with()
            self.assertIs(seen.pop(), tls, "urlopen was not handed the context")
            if added:
                tls.load_verify_locations.assert_called_once_with(cafile="/certifi/cacert.pem")
            else:
                tls.load_verify_locations.assert_not_called()


# ---------------------------------------------------------------- spawning


class NoWindow(unittest.TestCase):
    def test_every_spawn_in_the_helper_passes_the_no_window_flag(self) -> None:
        # A packaged Windows app has no console, so every console child it
        # starts without CREATE_NO_WINDOW opens a window (CLAUDE.md,
        # "Spawning") — and off Windows the flag is {}, so nothing that runs
        # here can see it missing. Read from the source instead: every
        # subprocess call in the package, each with its own arguments up to its
        # closing parenthesis. depth's PNG write and beats' decode went without
        # it until 2026-10-13. test_faces holds the worker's spawn by
        # behaviour as well.
        root = os.path.dirname(media.__file__)
        sites: list[tuple[str, int, str]] = []
        for folder, _dirs, files in os.walk(root):
            for name in sorted(files):
                if not name.endswith(".py"):
                    continue
                path = os.path.join(folder, name)
                with open(path, encoding="utf-8") as handle:
                    source = handle.read()
                for call in re.finditer(r"\bsubprocess\.(?:run|Popen|call|check_call|check_output)\(", source):
                    depth, end = 1, call.end()
                    while depth:
                        depth += {"(": 1, ")": -1}.get(source[end], 0)
                        end += 1
                    where = os.path.relpath(path, root)
                    sites.append((where, source.count("\n", 0, call.start()) + 1, source[call.end():end]))
        # media's probe, one-frame decode and stream; the face worker; depth's PNG; beats' audio; the splitter's
        # worker and that worker's decoder.
        self.assertGreaterEqual(len(sites), 8, [f"{w}:{n}" for w, n, _ in sites])
        for where, line, arguments in sites:
            self.assertIn("_NO_WINDOW", arguments, f"{where}:{line} spawns without the no-window flag")


# ------------------------------------------------------------- registration


class Registration(unittest.TestCase):
    def test_a_module_that_fails_part_way_is_withdrawn_whole(self) -> None:
        from forge_sidecar import capabilities

        name = "_partial_for_test"
        module = types.ModuleType(f"forge_sidecar.capabilities.{name}")

        def register(server: Server) -> None:
            server.register("partial.first", lambda params, context: None)
            raise RuntimeError("the second half is missing")

        module.register = register  # type: ignore[attr-defined]
        sys.modules[module.__name__] = module
        setattr(capabilities, name, module)
        try:
            with mock.patch.object(capabilities, "OPTIONAL", [(("partial.first", "partial.second"), name)]):
                server = Server()
                capabilities.register_all(server)
        finally:
            sys.modules.pop(module.__name__, None)
            delattr(capabilities, name)
        self.assertNotIn("partial.first", server.capabilities)
        self.assertIn("partial.first", server.degraded)
        self.assertIn("partial.second", server.degraded)
        self.assertIn("the second half is missing", server.degraded["partial.second"])

    def test_each_module_lists_every_method_it_registers(self) -> None:
        # The voice.voices bug: a module's OPTIONAL tuple naming fewer methods
        # than it registers, so the rest answered "unknown method" wherever the
        # module could not load. Read from the source — every
        # `server.register("…"` site in the file, not the first — so it runs
        # with none of the modules' dependencies installed.
        from forge_sidecar import capabilities

        folder = os.path.dirname(capabilities.__file__)
        for methods, name in capabilities.OPTIONAL:
            path = os.path.join(folder, f"{name}.py")
            # Every row's module is read, faces and salient included now both
            # are written: a row naming a missing file fails here.
            self.assertTrue(os.path.isfile(path), f"OPTIONAL names {name}, and {path} is not there")
            with open(path, encoding="utf-8") as handle:
                source = handle.read()
            registered = re.findall(r"""server\.register\(\s*["']([^"']+)["']""", source)
            self.assertTrue(registered, f"{name}.py registers nothing this test can read")
            self.assertEqual(sorted(registered), sorted(methods), f"{name}.py registers {registered}, OPTIONAL lists {methods}")


if __name__ == "__main__":
    unittest.main()
