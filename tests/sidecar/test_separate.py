"""The voice splitter's helper half and its worker (capabilities/separate.py, workers/mdx_split.py).

Run by tests/integration/sidecarMedia.int.test.ts with every other file here.
The model is never needed: a stand-in for the network says which part of a
sound is its music, a LOPSIDED part (the left side, or everything under 1 kHz),
so that each named file can be compared with what belongs in it, sample by
sample. That the two halves add up proves nothing by itself: they add up with
the names swapped, and with one of them empty.

The conversation with a worker is held with small stand-in workers, as in
test_faces.py, and needs no numpy. The real helper with the real worker, and
the real model where it is on disk, are tests/integration/splitVocals.int.test.ts.

Standard library only: unittest, no pytest.
"""

from __future__ import annotations

import contextlib
import gc
import hashlib
import importlib.machinery
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import tracemalloc
import types
import unittest
import wave
from unittest import mock

from forge_sidecar import media
from forge_sidecar.capabilities import separate
from forge_sidecar.rpc import Cancelled, Server, Unavailable
from forge_sidecar.workers import mdx_split, mp_faces

from test_faces import Context, StdinOnly, stand_in
from test_media import FFMPEG, ffmpeg, needs_ffmpeg

try:
    import numpy as np
except ImportError:
    np = None  # type: ignore[assignment]

needs_numpy = unittest.skipUnless(np is not None, "numpy is not installed")

NET = separate.MODEL_NET
STEP = NET["hop"] * (NET["dimT"] - 1) - NET["nFft"] - mdx_split.JOIN
"""The samples each window adds: 251,590, so 5.7 s."""


class Folder(unittest.TestCase):
    def setUp(self) -> None:
        self.folder = tempfile.mkdtemp(prefix="forge-separate-")
        self.addCleanup(shutil.rmtree, self.folder, True)

    def params(self, **overrides: object) -> dict:
        return {
            "path": __file__, "ffmpeg": "ffmpeg", "outDir": os.path.join(self.folder, "out"),
            "key": "1234567:1728912345678.25", "startMs": 1000, "endMs": 3500, **overrides,
        }


# --------------------------------------------------------------------- sums


def stft() -> "mdx_split.Stft":
    return mdx_split.Stft(NET["nFft"], NET["hop"], NET["dimF"], NET["dimT"])


def tones(frames: int, *, left: float = 441.0, right: float = 1470.0, level: float = 0.4):  # type: ignore[no-untyped-def]
    """Two different tones, one a side, already in 16-bit steps.

    Faded in and out where there is room: a tone cut off is every pitch at once, those under 17 Hz too, and the
    splitter gives those to the music whatever the network says.
    """
    t = np.arange(frames) / media.AUDIO_RATE
    sound = level * np.sin(2 * np.pi * np.array([[left], [right]]) * t)
    if frames >= 44_100:
        ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(22_050) / 22_050)
        sound[:, :22_050] *= ramp
        sound[:, -22_050:] *= ramp[::-1]
    return (np.rint(sound * 32768) / 32768).astype(np.float32)


def reader(sound):  # type: ignore[no-untyped-def]
    """``split``'s ``read`` over an array: silence after its end, as ``Sound`` gives."""
    at = 0

    def read(count: int):  # type: ignore[no-untyped-def]
        nonlocal at
        part = sound[:, at:at + count]
        at += count
        return np.pad(part, ((0, 0), (0, count - part.shape[1])))

    return read


@needs_numpy
class Sums(unittest.TestCase):
    def test_the_transform_is_the_one_the_network_was_trained_on(self) -> None:
        # One bin of one frame by the definition: centred, so frame t starts n/2 before t hops, the start reflected.
        st = stft()
        sound = np.random.default_rng(3).normal(0, 0.2, (2, st.size)).astype(np.float32)
        spec = st.forward(sound)
        self.assertEqual(spec.shape, (1, 4, 2560, 256))
        n, half = NET["nFft"], NET["nFft"] // 2
        padded = np.concatenate([sound[:, half:0:-1], sound], axis=1).astype(np.float64)
        for side, bin_, frame in ((0, 7, 0), (1, 900, 5), (0, 2559, 200)):
            k = np.arange(n)
            piece = padded[side, frame * NET["hop"]:frame * NET["hop"] + n] * (0.5 - 0.5 * np.cos(2 * np.pi * k / n))
            want = (piece * np.exp(-2j * np.pi * bin_ * k / n)).sum()
            self.assertAlmostEqual(complex(spec[0, 2 * side, bin_, frame], spec[0, 2 * side + 1, bin_, frame]), want, places=3)
        # And back. Not of noise: the network's bins stop one short of 22,050 Hz.
        np.testing.assert_allclose(st.inverse(st.forward(tones(st.size))), tones(st.size), atol=2e-6)

    def test_the_halves_add_up_and_stay_in_range_however_loud(self) -> None:
        rng = np.random.default_rng(5)
        sound = np.concatenate([rng.uniform(-1.3, 1.3, (2, 5000)), [[1, -1, 1, -1], [1, -1, -1, 1]]], axis=1).astype(np.float32)
        music = np.concatenate([rng.uniform(-1.9, 1.9, (2, 5000)), [[-1.5, 1.5, 2, -2], [0, 0, -2, 2]]], axis=1).astype(np.float32)
        part, voice = mdx_split.halves(sound, music)
        self.assertEqual((part.dtype, voice.dtype), (np.int16, np.int16))
        whole = np.clip(np.rint(sound.astype(np.float64) * 32768), -32768, 32767)
        np.testing.assert_array_equal(part.astype(int) + voice, whole)
        # In range and nothing clipped: the music is what was asked for, wherever the voice it leaves fits 16 bits.
        want = np.clip(np.rint(music.astype(np.float64) * 32768), -32768, 32767)
        fits = np.abs(whole - want) < 32767
        self.assertGreater(fits.mean(), 0.5)
        np.testing.assert_array_equal(part[fits], want[fits])

    def test_each_window_reaches_the_network_at_its_own_level_without_its_low_bins(self) -> None:
        # Speech 40 dB under a clap: 1.5 dB with one level for the whole file, 21.3 dB so. The network is handed each
        # window at 0.9, and what it answers comes back at the level the sound had.
        sound = np.concatenate([tones(STEP, level=0.8), tones(2 * STEP, level=0.004)], axis=1)
        st, peaks, lows = stft(), [], []

        def network(spec):  # type: ignore[no-untyped-def]
            lows.append(float(np.abs(spec[:, :, :3]).max()))
            peaks.append(float(np.abs(st.inverse(spec)).max()))
            return spec / 2

        out = []
        mdx_split.split(sound.shape[1], st, 1.0, reader(sound), network, lambda m, v: out.append((m, v)), lambda *_: None)
        self.assertEqual(lows, [0, 0, 0])
        self.assertAlmostEqual(peaks[0], 0.9, delta=0.02)
        self.assertAlmostEqual(peaks[2], 0.9, delta=0.02)
        music = np.concatenate([m for m, _ in out], axis=1)
        for part in (slice(5000, STEP - 5000), slice(2 * STEP, 3 * STEP - 5000)):
            np.testing.assert_allclose(music[:, part], sound[:, part] * 16384, atol=1.6)

    def test_two_windows_that_disagree_are_crossed_over_a_tenth_of_a_second(self) -> None:
        # The first window calls it all music and the second none of it: a hard change-over would be a click.
        frames = STEP + 44_100
        sound = tones(frames)
        answers, out = iter((1, 0)), []
        mdx_split.split(frames, stft(), 1.0, reader(sound), lambda spec: spec * next(answers), lambda m, v: out.append(m), lambda *_: None)
        music = np.concatenate(out, axis=1) / 32768
        fade = np.concatenate([np.ones(STEP), np.linspace(1, 0, 4412)[1:-1], np.zeros(frames - STEP - 4410)])
        np.testing.assert_allclose(music, sound * fade, atol=1e-4)

    def test_the_low_bins_go_to_the_music_and_not_to_the_voice(self) -> None:
        # 8.6 Hz is the network's bin 1, which it was trained without. An answer of nothing at all still gets it back.
        frames = STEP
        sound = tones(frames, left=8.61328125, right=8.61328125)
        out = []
        mdx_split.split(frames, stft(), 1.019, reader(sound), np.zeros_like, lambda m, v: out.append((m, v)), lambda *_: None)
        middle = slice(10_000, frames - 10_000)
        self.assertLess(np.abs(out[0][1][:, middle]).max(), 40)
        self.assertGreater(np.abs(out[0][0][:, middle]).max(), 13_000)

    def test_every_length_comes_out_as_long_as_it_went_in(self) -> None:
        st = stft()
        for frames, windows in ((1, 1), (44, 1), (17_640, 1), (STEP, 1), (STEP + 1, 2), (2 * STEP, 2)):
            sizes, counted = [], []
            mdx_split.split(frames, st, 1.0, reader(tones(frames)), lambda spec: spec, lambda m, v: sizes.append((m.shape[1], v.shape[1])),
                            lambda done, count: counted.append((done, count)))
            self.assertEqual((sum(m for m, _ in sizes), sum(v for _, v in sizes)), (frames, frames))
            self.assertEqual(counted, [(done, windows) for done in range(windows + 1)], frames)

    def test_silence_is_never_worth_a_run(self) -> None:
        network = mock.Mock(side_effect=AssertionError("the network was run on silence"))
        hiss = np.full((2, STEP + 100), 0.4 / 32768, np.float32)  # under half a step: silent in the file too
        out = []
        mdx_split.split(STEP + 100, stft(), 1.0, reader(hiss), network, lambda m, v: out.append((m, v)), lambda *_: None)
        self.assertTrue(all(not m.any() and not v.any() for m, v in out))

    def test_a_quiet_sound_is_still_split(self) -> None:
        # 8 steps of 32,768, -72 dB: taken for silence, a quiet passage would go whole into the voice.
        sound = tones(44_100, level=8 / 32768)
        network, out = mock.Mock(side_effect=lambda spec: spec), []
        mdx_split.split(44_100, stft(), 1.0, reader(sound), network, lambda m, v: out.append(m), lambda *_: None)
        self.assertEqual(network.call_count, 1)
        np.testing.assert_allclose(out[0], sound * 32768, atol=1)

    def test_a_sample_that_is_not_a_number_is_refused(self) -> None:
        sound = tones(5000)
        sound[0, 100] = np.nan
        with self.assertRaisesRegex(ValueError, "not a number"):
            mdx_split.split(5000, stft(), 1.0, reader(sound), lambda spec: spec, lambda *_: None, lambda *_: None)

    def test_twenty_minutes_take_the_memory_of_ten_seconds(self) -> None:
        silence = lambda count: np.zeros((2, count), np.float32)  # noqa: E731
        st = stft()

        def peak(windows: int) -> int:
            tracemalloc.start()
            try:
                with mock.patch.object(mdx_split, "music_of", side_effect=lambda window, *_: window * 0.5):
                    mdx_split.split(windows * STEP, st, 1.0, silence, None, lambda *_: None, lambda *_: None)  # type: ignore[arg-type]
                return tracemalloc.get_traced_memory()[1]
            finally:
                tracemalloc.stop()

        peak(2)
        self.assertLess(peak(211), peak(2) + 1_000_000)


# ---------------------------------------------------------------- the sound


@needs_numpy
class Decoder(Folder):
    """``mdx_split.Sound``: what a decoder that stops means. Stand-in decoders, but for the last test's."""

    def sound(self, body: str) -> "mdx_split.Sound":
        # One that says what ffmpeg does, by the name the file has: a person's own words.
        self.path = os.path.join(self.folder, "Bride (1) song.mp4")
        if not os.path.exists(self.path):
            with open(self.path, "wb") as file:
                file.truncate(1000)
        script = f"import sys\nout, path = sys.stdout.buffer, {self.path!r}\ndef say(line): sys.stderr.buffer.write((line + chr(10)).encode())\n{body}"
        with mock.patch.object(media, "audio_args", return_value=[sys.executable, "-c", script]):
            made = mdx_split.Sound({"path": self.path, "ffmpeg": "f", "startMs": 0, "endMs": 1})
        self.addCleanup(made.close)
        return made

    HALF = "import array; out.write(array.array('f', [0.5] * 2000).tobytes())\n"

    def test_a_decoder_that_dies_part_way_is_not_the_sounds_end(self) -> None:
        with self.assertRaisesRegex(ValueError, "^The sound could not be read: ffmpeg exited with code 1$"):
            self.sound(self.HALF + "sys.exit(1)").read(5000)

    def test_a_file_that_stops_answering_is_not_the_sounds_end(self) -> None:
        # ffmpeg says it in one line and calls the decode good: half a song came back as a whole one, silent from there
        # on, and was kept. A film says of it what it says of one cut short, but for where: byte 0x1f4 of 1,000 is there.
        partial = "say('[mov,mp4 @ 0x1] stream 0, offset 0x{:x}: partial file')\nsay(path + ': Invalid data found when processing input')"
        for said in ("say(path + ': Input/output error')", "say(path + ': Invalid argument')", partial.format(500)):
            with self.assertRaises(ValueError) as caught:
                self.sound(self.HALF + said).read(5000)
            self.assertEqual(str(caught.exception), mdx_split.READ_FAILED, said)
        # The drive gone before anybody could look.
        gone = self.sound(self.HALF + partial.format(2000))
        os.remove(self.path)
        with self.assertRaisesRegex(ValueError, "read to its end"):
            gone.read(5000)

    def test_a_file_cut_short_on_the_disk_is_what_it_is(self) -> None:
        for said in ("", "say('[mov,mp4 @ 0x1] stream 0, offset 0x3e8: partial file')\nsay(path + ': Invalid data found when processing input')",
                     "say('[aac @ 0x1] Error while decoding stream #0:0: Input/output error')"):
            sound = self.sound(self.HALF + said).read(5000)
            self.assertEqual((sound[:, :1000].min(), np.abs(sound[:, 1000:]).max()), (0.5, 0), said)

    def test_only_what_was_asked_for_is_held(self) -> None:
        sound = self.sound("for _ in range(64): out.write(bytes(1 << 20))")
        tracemalloc.start()
        self.addCleanup(tracemalloc.stop)
        sound.read(44_100)
        self.assertLess(tracemalloc.get_traced_memory()[1], 8_000_000)

    @needs_ffmpeg
    def test_the_two_in_the_words_of_the_bundled_ffmpeg(self) -> None:
        whole = os.path.join(self.folder, "whole.mp4")
        ffmpeg("-f", "lavfi", "-i", "color=c=black:s=64x64:r=30:d=4", "-f", "lavfi", "-i", "sine=frequency=441:sample_rate=44100:duration=4",
               "-c:v", "mpeg4", "-c:a", "aac", "-movflags", "+faststart", whole)
        size = os.path.getsize(whole)
        cut = os.path.join(self.folder, "Bride (1) cut.mp4")
        with open(whole, "rb") as file, open(cut, "wb") as out:
            out.write(file.read(size * 6 // 10))

        def read() -> object:
            sound = mdx_split.Sound({"path": cut, "ffmpeg": FFMPEG, "startMs": 0, "endMs": 4000})
            self.addCleanup(sound.close)
            return sound.read(5 * 44_100)

        loud = np.nonzero(np.abs(read()[0]) > 0.01)[0]
        self.assertTrue(44_100 < loud[-1] < 3.5 * 44_100, loud[-1] / 44_100)
        # A read that fails cannot be made here on every computer. To ffmpeg it is a file that ends there, and is longer.
        with mock.patch.object(mdx_split.os.path, "getsize", return_value=size), self.assertRaisesRegex(ValueError, "read to its end"):
            read()


# ---------------------------------------------------------------- the files


def stand_in_network(kind: str):  # type: ignore[no-untyped-def]
    """The music as a known part of the sound: the left side, or everything under 1 kHz of both."""
    def network(spec):  # type: ignore[no-untyped-def]
        answer = spec / NET["compensate"]
        if kind == "left":
            answer[:, 2:] = 0
        else:
            answer[:, :, round(1000 * NET["nFft"] / media.AUDIO_RATE):] = 0
        return answer

    network.backend = kind  # type: ignore[attr-defined]
    return network


@needs_numpy
class Files(Folder):
    """``mdx_split.run``: which half ends up under which name, and that nothing half-made stays."""

    def spec(self, frames: int) -> dict:
        names = {half: os.path.join(self.folder, f"x.{half}.wav") for half in ("vocals", "music")}
        return {"frames": frames, "net": NET, **{half: {"file": path, "partial": f"{path}.1-7.part"} for half, path in names.items()}}

    def run_on(self, sound, network, stop=None):  # type: ignore[no-untyped-def]
        spec = self.spec(sound.shape[1])
        read = reader(sound)
        self.said = io.StringIO()
        with mock.patch.object(mdx_split, "Sound", return_value=types.SimpleNamespace(read=read, close=lambda: None)), \
                contextlib.redirect_stdout(self.said):
            return mdx_split.run(spec, network, stop or mock.Mock()), spec

    def samples(self, path: str):  # type: ignore[no-untyped-def]
        with wave.open(path, "rb") as file:
            self.assertEqual((file.getnchannels(), file.getsampwidth(), file.getframerate()), (2, 2, 44_100))
            return np.frombuffer(file.readframes(file.getnframes()), np.int16).reshape(-1, 2).T.astype(int)

    def test_each_name_holds_its_own_half_across_two_joins(self) -> None:
        frames = 2 * STEP + 30_000
        # The left side is the music.
        sound = tones(frames)
        code, spec = self.run_on(sound, stand_in_network("left"))
        self.assertEqual(code, 0, self.said.getvalue())
        whole = np.rint(sound * 32768).astype(int)
        music, voice = self.samples(spec["music"]["file"]), self.samples(spec["vocals"]["file"])
        for name, got, want in (("music, left", music[0], whole[0]), ("music, right", music[1], 0 * whole[1]),
                                ("voice, left", voice[0], 0 * whole[0]), ("voice, right", voice[1], whole[1])):
            self.assertLessEqual(np.abs(got - want).max(), 2, name)
        np.testing.assert_array_equal(music + voice, whole)
        # Everything under 1 kHz is the music: the low tone on one side, the high one on the other, then changed over,
        # so neither a side nor a name can stand for the other.
        for left, right, low_side in ((441.0, 4410.0, 0), (4410.0, 441.0, 1)):
            sound = tones(frames, left=left, right=right)
            _code, spec = self.run_on(sound, stand_in_network("low"))
            whole = np.rint(sound * 32768).astype(int)
            music, voice = self.samples(spec["music"]["file"]), self.samples(spec["vocals"]["file"])
            for name, got, side in (("music", music, low_side), ("voice", voice, 1 - low_side)):
                want = np.zeros_like(whole)
                want[side] = whole[side]
                self.assertLessEqual(np.abs(got - want).max(), 2, f"{name}, the low tone on side {low_side}")

    def test_the_files_are_exactly_as_long_as_the_stretch(self) -> None:
        for frames in (44, 17_640, STEP):
            _code, spec = self.run_on(tones(frames), stand_in_network("left"))
            for half in ("vocals", "music"):
                self.assertEqual(os.path.getsize(spec[half]["file"]), separate.wav_bytes(frames))
                self.assertEqual(self.samples(spec[half]["file"]).shape, (2, frames))
        self.assertEqual(self.said.getvalue().splitlines(), ["progress 0 1", "progress 1 1", "done left"])
        self.assertEqual(sorted(os.listdir(self.folder)), ["x.music.wav", "x.vocals.wav"])

    def test_a_split_that_stops_short_leaves_nothing(self) -> None:
        # A cancel, a sound that cannot be read, and a helper that died (the next progress line has nobody to go to).
        def broken(error: BaseException):  # type: ignore[no-untyped-def]
            network = mock.Mock(side_effect=error, backend="left")
            return network

        sound = tones(STEP * 2)
        late = mock.Mock()
        late.raise_if_cancelled.side_effect = [None, Cancelled()]
        self.assertEqual(self.run_on(sound, stand_in_network("left"), late)[0], mp_faces.EXIT_CANCELLED)
        self.assertEqual(os.listdir(self.folder), [])
        self.assertEqual(self.run_on(sound, broken(ValueError(mdx_split.NO_SOUND)))[0], mp_faces.EXIT_INPUT)
        self.assertEqual(self.said.getvalue().splitlines()[-1], f"error input {mdx_split.NO_SOUND}")
        self.assertEqual(os.listdir(self.folder), [])
        with self.assertRaises(BrokenPipeError):
            self.run_on(sound, broken(BrokenPipeError()))
        self.assertEqual(os.listdir(self.folder), [])

    def test_both_files_are_closed_and_on_the_disk_before_either_has_its_name(self) -> None:
        # Windows moves and removes no file that is open; and only the length of a finished file is ever looked at.
        def steps(network):  # type: ignore[no-untyped-def]
            # Those that earlier tests left behind close again when they are collected, and when that is hangs on how many
            # objects have been made by now: a line changed in another file turned this red in 15 runs of 15.
            gc.collect()
            seen: list[str] = []

            def noted(what: str, real):  # type: ignore[no-untyped-def]
                return lambda *args: (seen.append(what), real(*args))[1]

            def close(out: wave.Wave_write) -> None:
                if out.getnchannels() and out not in closed:  # wave closes again when it is collected
                    closed.append(out)
                    seen.append("closed")
                closing(out)

            closed: list[wave.Wave_write] = []
            closing = wave.Wave_write.close
            with mock.patch.object(wave.Wave_write, "close", close), mock.patch.object(mdx_split.os, "fsync", noted("synced", os.fsync)), \
                    mock.patch.object(mdx_split.os, "replace", noted("moved", os.replace)), mock.patch.object(mdx_split.os, "remove", noted("removed", os.remove)):
                self.run_on(tones(1000), network)
            return seen

        self.assertEqual(steps(stand_in_network("left")), ["closed", "closed", "synced", "synced", "moved", "moved"])
        self.assertEqual(steps(mock.Mock(side_effect=ValueError("x"), backend="left")), ["closed", "closed", "removed", "removed"])


# ------------------------------------------------------------- the network


class Answers:
    """A session that answers each run with the next thing given: a value, or an exception to raise."""

    def __init__(self, *answers: object) -> None:
        self.answers = list(answers)

    def run(self, _names: object, _feeds: object, options: object) -> list[object]:
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return [answer]


class BackendOrder(Folder):
    def test_core_ml_is_asked_again_without_a_cache_that_was_there(self) -> None:
        cache = os.path.join(self.folder, "coreml", "x")
        os.makedirs(cache)
        order = mdx_split.backends(cache)
        self.assertEqual(next(order), "coreml")
        self.assertTrue(os.path.isdir(cache), "the cache went before Core ML had been asked with it")
        self.assertEqual(next(order), "coreml")
        self.assertFalse(os.path.exists(cache), "Core ML was asked again with the cache it had just failed with")
        os.makedirs(cache)  # its half-made one
        self.assertEqual(list(order), ["cpu"])
        self.assertFalse(os.path.exists(cache))

    def test_without_one_it_is_asked_once_and_off_a_mac_never(self) -> None:
        self.assertEqual(list(mdx_split.backends(os.path.join(self.folder, "none"))), ["coreml", "cpu"])
        self.assertEqual(list(mdx_split.backends(None)), ["cpu"])

    def test_the_sessions_settings(self) -> None:
        made: list[tuple] = []
        ort = types.SimpleNamespace(
            SessionOptions=lambda: types.SimpleNamespace(
                enable_mem_pattern=True, enable_cpu_mem_arena=True, intra_op_num_threads=0, add_free_dimension_override_by_name=mock.Mock(),
            ),
            InferenceSession=lambda model, options, **kwargs: made.append((model, options, kwargs)),
        )
        for backend in ("coreml", "cpu"):
            mdx_split.session(ort, "/m.onnx", backend, "/cache")
        for (_model, options, kwargs) in made:
            self.assertFalse(options.enable_mem_pattern, "a second run took 812 MB more with it")
            self.assertTrue(options.enable_cpu_mem_arena)
            options.add_free_dimension_override_by_name.assert_called_once_with("batch_size", 1)
            self.assertEqual(options.intra_op_num_threads, 0, "every core, onnxruntime's own choice")
            self.assertEqual(kwargs["enable_fallback"], 0, "onnxruntime's own fallback prints on stdout and hides which backend answered")
        (coreml, cpu) = (kwargs["providers"] for _m, _o, kwargs in made)
        self.assertEqual(cpu, ["CPUExecutionProvider"])
        self.assertEqual(coreml[0][0], "CoreMLExecutionProvider")
        self.assertEqual((coreml[0][1]["ModelCacheDirectory"], coreml[0][1]["RequireStaticInputShapes"]), ("/cache", "1"))


@needs_numpy
class Fallback(unittest.TestCase):
    def ask(self, sessions: dict, order: list[str], terminate: bool = False, times: int = 1):  # type: ignore[no-untyped-def]
        def make(backend: str) -> object:
            made = sessions[backend]
            if isinstance(made, Exception):
                raise made
            return made

        self.said = io.StringIO()
        with contextlib.redirect_stdout(self.said):
            network = mdx_split.Network(make, iter(order), types.SimpleNamespace(terminate=terminate))
            return [network(np.zeros(1)) for _ in range(times)], network.backend

    def test_the_first_backend_that_answers_is_named(self) -> None:
        one, two = np.ones(2), np.full(2, 2.0)
        self.assertEqual(self.ask({"coreml": Answers(one)}, ["coreml", "cpu"])[1], "coreml")
        self.assertEqual(self.said.getvalue(), "")
        for coreml in (RuntimeError("no folder\nfor it"), Answers(RuntimeError("a run failed")), Answers(np.array([1, np.nan])), Answers(np.array([np.inf]))):
            (answer,), backend = self.ask({"coreml": coreml, "cpu": Answers(two)}, ["coreml", "cpu"])
            self.assertEqual(backend, "cpu")
            self.assertIs(answer, two)
            lines = self.said.getvalue().splitlines()
            self.assertEqual(len(lines), 1, "a note of two lines reads as two words of the conversation")
            self.assertTrue(lines[0].startswith("note coreml did not answer: "), lines[0])

    def test_a_failure_part_way_asks_the_same_window_of_the_next(self) -> None:
        one, two, three = np.ones(1), np.full(1, 2.0), np.full(1, 3.0)
        answers, backend = self.ask({"coreml": Answers(one, RuntimeError("gone")), "cpu": Answers(two, three)}, ["coreml", "cpu"], times=3)
        self.assertEqual([float(a[0]) for a in answers], [1, 2, 3])
        self.assertEqual(backend, "cpu")

    def test_the_last_ones_failure_is_the_answer(self) -> None:
        with self.assertRaisesRegex(RuntimeError, "no memory"):
            self.ask({"coreml": RuntimeError("no folder"), "cpu": RuntimeError("no memory")}, ["coreml", "cpu"])
        with self.assertRaisesRegex(ArithmeticError, "not a number"):
            self.ask({"cpu": Answers(np.array([np.nan]))}, ["cpu"])

    def test_a_run_that_was_stopped_is_a_cancel_and_nobody_else_is_asked(self) -> None:
        cpu = Answers(np.ones(1))
        with self.assertRaises(Cancelled):
            self.ask({"coreml": Answers(RuntimeError("terminate flag being set")), "cpu": cpu}, ["coreml", "cpu"], terminate=True)
        self.assertEqual(len(cpu.answers), 1)


@needs_numpy
class RealLoad(unittest.TestCase):
    """``load`` with an onnxruntime that is a stand-in itself: what is asked of it, in what order, and that a stop can reach a run."""

    def network(self, available: list[str], fails: str = "") -> "mdx_split.Network":
        self.made: list[tuple] = []
        self.ran: list[object] = []

        def session(model: str, _options: object, providers: list, **_kwargs: object) -> object:
            first = providers[0] if isinstance(providers[0], str) else providers[0][0]
            self.made.append((model, first, providers))
            if first == fails:
                raise RuntimeError("no folder")
            return types.SimpleNamespace(run=lambda _names, feeds, options: (self.ran.append(options), [feeds["input"]])[1])

        ort = types.SimpleNamespace(
            __version__="1.30.0", get_available_providers=lambda: available, InferenceSession=session,
            SessionOptions=lambda: types.SimpleNamespace(add_free_dimension_override_by_name=lambda *_: None),
            RunOptions=lambda: types.SimpleNamespace(terminate=False),
        )
        said = io.StringIO()
        with mock.patch.object(mdx_split.quiet_ort, "load", return_value=ort), contextlib.redirect_stdout(said):
            network = mdx_split.load({"net": NET, "model": "/m.onnx", "coreml": "/no/such/cache"}, {})
            assert isinstance(network, mdx_split.Network)
            network(np.zeros(2))
        self.said = said.getvalue().splitlines()
        return network

    def test_a_mac_asks_core_ml_and_a_stop_reaches_the_run(self) -> None:
        network = self.network(["CoreMLExecutionProvider", "CPUExecutionProvider"])
        self.assertEqual(network.backend, "coreml")
        ((model, first, providers),) = self.made
        self.assertEqual((model, first), ("/m.onnx", "CoreMLExecutionProvider"))
        self.assertEqual((providers[0][1]["MLComputeUnits"], providers[0][1]["ModelFormat"]), ("ALL", "MLProgram"))
        # _Stop sets ``terminate`` on network.options: with any other object a stop waits for the window to end.
        self.assertIs(self.ran[0], network.options)
        # Said before anything slow is made: what comes before it is held to READY_TIMEOUT_S.
        self.assertEqual(self.said, [f"ready numpy {np.__version__} onnxruntime 1.30.0"])

    def test_without_core_ml_or_when_it_fails_it_is_the_processor_by_name_and_in_fact(self) -> None:
        self.assertEqual(self.network(["CPUExecutionProvider"]).backend, "cpu")
        self.assertEqual([first for _model, first, _providers in self.made], ["CPUExecutionProvider"])
        self.assertEqual(self.network(["CoreMLExecutionProvider", "CPUExecutionProvider"], fails="CoreMLExecutionProvider").backend, "cpu")
        self.assertEqual([first for _model, first, _providers in self.made], ["CoreMLExecutionProvider", "CPUExecutionProvider"])
        self.assertEqual(self.said[1:], ["note coreml did not answer: RuntimeError: no folder"])


# ---------------------------------------------------------------- the order


class Order(Folder):
    def test_everything_is_imported_and_made_before_stdin_is_watched(self) -> None:
        # test_faces.WorkerOrder's rule and reason; and the watch, once the end comes, stops the run under way.
        r, w = os.pipe()
        os.write(w, b'{"net": 1}\n')
        watching: list[bool] = []
        options = types.SimpleNamespace(terminate=False)

        def watched() -> bool:
            return any(t.name.endswith("(_watch)") and t.is_alive() for t in threading.enumerate())

        def load(spec: dict, _environ: object) -> object:
            self.assertEqual(spec, {"net": 1})
            watching.append(watched())
            return mock.Mock(spec=mdx_split.Network, options=options)

        def run(_spec: dict, _network: object, stop: mdx_split._Stop) -> int:
            watching.append(watched())
            self.assertFalse(options.terminate)
            os.close(w)
            for thread in threading.enumerate():
                if thread.name.endswith("(_watch)"):
                    thread.join(5)
            with self.assertRaises(Cancelled):
                stop.raise_if_cancelled()
            self.assertTrue(options.terminate, "the run under way is not told to stop")
            return 0

        self.addCleanup(os.close, r)
        with mock.patch.object(sys, "stdin", StdinOnly(r)), mock.patch.object(mdx_split, "load", load), \
                mock.patch.object(mdx_split, "run", run), mock.patch.object(mdx_split.os, "nice", create=True) as nice, \
                mock.patch.object(mdx_split, "_utf8_stdio") as utf8, \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(mdx_split.main(), 0)
        self.assertEqual(watching, [False, True])
        ((step,),) = [call.args for call in nice.call_args_list]
        self.assertGreater(step, 0, "a step forward, or none")
        # Windows' own code page cannot say every message, and would end the worker over one.
        utf8.assert_called_once_with()

    def test_a_computer_that_will_not_let_it_step_back_still_gets_its_split(self) -> None:
        r, w = os.pipe()
        os.close(w)  # and a helper that went before it said what to do is a cancel
        self.addCleanup(os.close, r)
        with mock.patch.object(sys, "stdin", StdinOnly(r)), \
                mock.patch.object(mdx_split.os, "nice", create=True, side_effect=PermissionError(1, "Operation not permitted")):
            self.assertEqual(mdx_split.main(), mp_faces.EXIT_CANCELLED)

    @needs_numpy
    def test_an_import_that_fails_is_said(self) -> None:
        with mock.patch.object(mdx_split.quiet_ort, "load", side_effect=ImportError("DLL load failed\nwhile importing")), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(mdx_split.load({"net": NET}, {}), mp_faces.EXIT_IMPORT)
        self.assertEqual(out.getvalue(), "error import ImportError: DLL load failed while importing\n")


# ----------------------------------------------------------------- settings


class Settings(Folder):
    def test_what_is_missing_or_wrong_is_said_without_the_files_name(self) -> None:
        secret = os.path.join(self.folder, "Bride and Groom.mp4")
        for wrong, said in (
            ({"path": secret}, "no such file"), ({"path": ""}, "needs path"), ({"ffmpeg": None}, "needs ffmpeg"),
            ({"outDir": 3}, "needs outDir"), ({"key": ""}, "needs key"), ({"startMs": None}, "startMs and endMs"),
            ({"endMs": 1000}, "startMs and endMs"), ({"startMs": -1}, "startMs and endMs"), ({"endMs": float("nan")}, "startMs and endMs"),
        ):
            with self.assertRaises(ValueError) as caught:
                separate.settings(self.params(**wrong))
            self.assertIn(said, str(caught.exception))
            self.assertNotIn("Bride", str(caught.exception))

    def test_the_length_is_in_whole_samples(self) -> None:
        self.assertEqual(separate.settings(self.params())["frames"], 110_250)
        self.assertEqual(separate.settings(self.params(startMs=0, endMs=0.001))["frames"], 1)
        # To the nearest, not the one before: 30 fps and its like fall between two.
        self.assertEqual(separate.settings(self.params(startMs=0, endMs=1000.0174))["frames"], 44_101)

    def test_a_stretch_no_wav_can_hold_is_refused_before_it_is_begun(self) -> None:
        # wave.py fails on the first write of one sample more than this, as "'L' format requires 0 <= number".
        most = 1_073_741_814
        self.assertEqual(separate.settings(self.params(startMs=0, endMs=most / 44.1))["frames"], most)
        with self.assertRaisesRegex(ValueError, "^This stretch is too long to split in one go. Split a shorter clip.$"):
            separate.settings(self.params(startMs=0, endMs=(most + 1) / 44.1))

    def test_the_names_follow_everything_that_decides_what_is_in_the_files(self) -> None:
        def names(environ: dict | None = None, **overrides: object) -> dict:
            return separate.split_paths(separate.settings(self.params(**overrides)), environ or {})

        base = names()
        self.assertEqual({half: os.path.dirname(path) for half, path in base.items()}, {half: self.params()["outDir"] for half in ("vocals", "music")})
        # Not stems.py's .voice.wav and .instrumental.wav, which sit in the same folder with another split in them.
        self.assertRegex(os.path.basename(base["vocals"]), r"^[0-9a-f]{16}\.vocals\.wav$")
        self.assertRegex(os.path.basename(base["music"]), r"^[0-9a-f]{16}\.music\.wav$")
        self.assertEqual(os.path.basename(base["vocals"])[:16], os.path.basename(base["music"])[:16])
        self.assertEqual(names(ffmpeg="another"), base)
        others = [names(key="2:2"), names(startMs=1001), names(endMs=3501), names(path=separate.__file__), names({separate.FAKE_ENV: "left"})]
        with mock.patch.object(separate, "SPLIT_VERSION", 2):
            others.append(names())
        with mock.patch.object(separate, "MODEL_SHA256", "0" * 64):
            others.append(names())
        self.assertEqual(len({base["music"], *(other["music"] for other in others)}), len(others) + 1)


# -------------------------------------------------------- the model, the gate


class Gate(Folder):
    def setUp(self) -> None:
        super().setUp()
        self.models = os.path.join(self.folder, "models")
        environ = {"FORGE_MODELS_DIR": self.models, "FORGE_CACHE_DIR": os.path.join(self.folder, "cache")}
        for patcher in (mock.patch.dict(os.environ, environ), mock.patch("urllib.request.urlopen", side_effect=AssertionError("the network was touched"))):
            patcher.start()
            self.addCleanup(patcher.stop)
        os.environ.pop(separate.FAKE_ENV, None)

    def with_model(self) -> None:
        """A file where the model goes, taken for the model: test_a_damaged_model asks for its real hash."""
        os.makedirs(os.path.dirname(separate.model_path()), exist_ok=True)
        with open(separate.model_path(), "wb"):
            pass
        right = mock.patch.object(separate.media, "sha256_of", return_value=separate.MODEL_SHA256)
        right.start()
        self.addCleanup(right.stop)

    def half(self, name: str, size: int) -> str:
        s = separate.settings(self.params())
        path = separate.split_paths(s)[name]
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.truncate(size)
        return path

    def test_the_pin(self) -> None:
        self.assertEqual(separate.MODEL_URL, "https://downloads.3dit.meme/models/UVR-MDX-NET-Inst_HQ_4.onnx")
        self.assertEqual(separate.MODEL_SHA256, "3c4b5b9b05090fdf238f38ba5046813982d50e2a652e9cb3324ea79720c3c9c8")
        self.assertEqual(separate.MODEL_NET, {"nFft": 5120, "dimF": 2560, "dimT": 256, "hop": 1024, "compensate": 1.019})
        self.assertEqual(separate.FAKE_ENV, mdx_split.FAKE_ENV)

    def test_a_question_never_fetches_and_a_press_does(self) -> None:
        absent = {"present": False, "bytes": 59_074_342, "label": "the voice splitter", "host": "downloads.3dit.meme"}
        for params in ({}, {"download": False}, {"download": "yes"}, {"download": 1}):
            self.assertEqual(separate.split_model(params, Context()), absent)
        self.assertFalse(os.path.exists(self.models))
        context = Context()
        with mock.patch.object(separate.media, "fetch_url", side_effect=lambda *_: self.with_model()) as fetch:
            self.assertEqual(separate.split_model({"download": True}, context), {**absent, "present": True})
            self.assertTrue(separate.split_model({"download": True}, context)["present"])
        fetch.assert_called_once_with(separate.MODEL_URL, separate.MODEL_SHA256, context, "the voice splitter")

    def test_without_its_model_it_says_so_and_starts_nothing(self) -> None:
        with mock.patch.object(separate, "run_worker", side_effect=AssertionError("a worker was started")):
            with self.assertRaises(Unavailable) as caught:
                separate.split(self.params(), Context())
        self.assertEqual(str(caught.exception), "the voice splitter is not downloaded yet (59 MB from downloads.3dit.meme)")
        self.assertFalse(os.path.exists(self.params()["outDir"]))

    def test_another_model_beside_it_is_not_this_one(self) -> None:
        os.makedirs(os.path.dirname(separate.model_path()))
        with open(separate.faces.model_path(), "wb"):
            pass
        with mock.patch.object(separate, "run_worker", side_effect=AssertionError("a worker was started")), \
                self.assertRaisesRegex(Unavailable, "is not downloaded yet"):
            separate.split(self.params(), Context())

    def test_a_damaged_model_is_taken_away_so_that_it_can_be_fetched_again(self) -> None:
        # Left there, every split failed, or came out slightly wrong and was kept, and Get fetched nothing.
        whole = os.urandom(5000)
        with mock.patch.object(separate, "MODEL_SHA256", hashlib.sha256(whole).hexdigest()), \
                mock.patch.object(separate, "run_worker", return_value="cpu") as worker:
            os.makedirs(os.path.dirname(separate.model_path()))
            for held, answers in ((whole, True), (whole[:-1], False), (bytes([whole[0] ^ 1]) + whole[1:], False), (b"", False)):
                with open(separate.model_path(), "wb") as file:
                    file.write(held)
                worker.reset_mock()
                if answers:
                    self.assertEqual(separate.split(self.params(), Context())["backend"], "cpu")
                else:
                    with self.assertRaises(Unavailable) as caught:
                        separate.split(self.params(), Context())
                    self.assertEqual(str(caught.exception), "the voice splitter's file was damaged and has been removed; get it again")
                    worker.assert_not_called()
                self.assertEqual(separate.model_status()["present"], answers)

    def test_a_damaged_model_that_something_holds_open_is_not_said_to_be_gone(self) -> None:
        os.makedirs(os.path.dirname(separate.model_path()))
        with open(separate.model_path(), "wb") as file:
            file.write(b"not the model")
        with mock.patch.object(separate.os, "remove", side_effect=PermissionError(13, "held", separate.model_path())), \
                self.assertRaises(Unavailable) as caught:
            separate.split(self.params(), Context())
        self.assertEqual(str(caught.exception), "the voice splitter's file is damaged and could not be removed; try again in a moment")
        self.assertTrue(separate.model_status()["present"])

    def test_two_whole_halves_are_the_answer_and_one_is_not(self) -> None:
        whole = separate.wav_bytes(110_250)
        music = self.half("music", whole)
        self.with_model()
        with mock.patch.object(separate, "run_worker", return_value="cpu") as worker:
            self.assertFalse(separate.split(self.params(), Context())["cached"])
            self.half("vocals", whole - 1)
            self.assertFalse(separate.split(self.params(), Context())["cached"])
            self.assertEqual(worker.call_count, 2)
            vocals = self.half("vocals", whole)
            shutil.rmtree(self.models)  # both there: nothing more is needed, the model included
            context = Context()
            self.assertEqual(separate.split(self.params(), context), {
                "vocals": vocals, "music": music, "startMs": 1000, "durationMs": 2500, "backend": None, "cached": True,
            })
        self.assertEqual(worker.call_count, 2)
        self.assertEqual(context.seen, [(1.0, "splitting vocals and music")])

    def test_a_full_disk_is_said_before_anything_is_started(self) -> None:
        self.with_model()
        need = 2 * separate.wav_bytes(110_250) + 500_000_000
        with mock.patch.object(separate, "run_worker", return_value="cpu") as worker:
            for free, answered in ((need, True), (need - 1, False)):
                with mock.patch.object(separate.shutil, "disk_usage", return_value=mock.Mock(free=free)) as asked:
                    if answered:
                        separate.split(self.params(), Context())
                    else:
                        with self.assertRaisesRegex(ValueError, "not enough free disk space"):
                            separate.split(self.params(), Context())
                # The disk the files go on, which need not be the one the helper runs from.
                asked.assert_called_once_with(self.params()["outDir"])
        self.assertEqual(worker.call_count, 1)

    def test_what_the_worker_is_told(self) -> None:
        self.with_model()
        for platform in ("darwin", "win32"):
            with mock.patch.object(separate, "run_worker", return_value="cpu") as worker, mock.patch.object(separate.sys, "platform", platform):
                answer = separate.split(self.params(), Context())
            spec = worker.call_args.args[0]
            self.assertEqual((spec["startMs"], spec["endMs"], spec["frames"], spec["net"]), (1000, 3500, 110_250, separate.MODEL_NET))
            for half in ("vocals", "music"):
                self.assertEqual(spec[half], {"file": answer[half], "partial": f"{answer[half]}.{os.getpid()}-7.part"})
            if platform == "darwin":
                # The file's hash and the shape: another model, or another window, never meets this one's cache.
                self.assertEqual(spec["coreml"], os.path.join(self.folder, "cache", "coreml", "3c4b5b9b05090fdf-1x4x2560x256"))
            else:
                self.assertIsNone(spec["coreml"])

    def test_a_worker_that_was_killed_is_asked_once_more_without_core_ml(self) -> None:
        self.with_model()
        for platform, codes, calls in (("darwin", [-6], 2), ("darwin", [-6, -9], 2), ("darwin", [1], 1), ("win32", [-6], 1)):
            died = [separate.WorkerDied(code, "") for code in codes]
            cache = os.path.join(self.folder, "cache", "coreml", "3c4b5b9b05090fdf-1x4x2560x256")
            os.makedirs(cache, exist_ok=True)
            with mock.patch.object(separate, "run_worker", side_effect=[*died, "cpu"]) as worker, \
                    mock.patch.object(separate.sys, "platform", platform), contextlib.redirect_stderr(io.StringIO()) as log:
                if calls == 2 and len(codes) == 1:
                    self.assertEqual(separate.split(self.params(), Context())["backend"], "cpu")
                    self.assertIsNone(worker.call_args.args[0]["coreml"])
                else:
                    with self.assertRaises(separate.WorkerDied):
                        separate.split(self.params(), Context())
            self.assertEqual(worker.call_count, calls, (platform, codes))
            # What it crashed on would crash the first worker of every split after this one.
            self.assertEqual(os.path.exists(cache), calls == 1, (platform, codes))
            self.assertEqual("once more without Core ML" in log.getvalue(), calls == 2)

    def test_a_worker_that_dies_with_its_work_done_has_done_it(self) -> None:
        # A real process that is killed after ``done``, as a library's own shutdown can kill it: the split was made again
        # on the processor, and Core ML's copy of the model thrown away, every time.
        self.with_model()
        whole = 'for half in ("vocals", "music"):\n    with open(spec[half]["file"], "wb") as file: file.truncate(44 + 4 * spec["frames"])\n'
        dies = "import signal\nos.kill(os.getpid(), signal.SIGTERM)\ntime.sleep(5)"
        cache = os.path.join(self.folder, "converted")
        os.makedirs(cache)
        with mock.patch.object(separate, "coreml_cache", return_value=cache), contextlib.redirect_stderr(io.StringIO()) as log, \
                mock.patch.object(separate, "worker_command", return_value={**stand_in(whole + 'say("ready")\nsay("done", "coreml")\n' + dies), "cwd": self.folder}):
            answer = separate.split(self.params(), Context())
        self.assertEqual((answer["backend"], answer["cached"]), ("coreml", False))
        self.assertTrue(os.path.isdir(cache))
        self.assertEqual(log.getvalue().count("started"), 1)
        self.assertRegex(log.getvalue(), r"ended with code -?15, both halves in place")

    def test_the_second_worker_too_and_one_that_found_its_files_in_use(self) -> None:
        self.with_model()

        def finds(backend: str | None, code: int):  # type: ignore[no-untyped-def]
            def run(*_args: object) -> str:
                for name in ("vocals", "music"):
                    self.half(name, separate.wav_bytes(110_250))
                raise separate.WorkerDied(code, "PermissionError: [WinError 5] Access is denied", backend)
            return run

        for platform, first, second, backend in (
            ("darwin", lambda *_: (_ for _ in ()).throw(separate.WorkerDied(-6, "")), finds("cpu", -6), "cpu"),
            ("win32", finds(None, 1), None, None),  # another split of the same stretch was first, and its halves are open
        ):
            shutil.rmtree(self.params()["outDir"], True)
            with mock.patch.object(separate, "run_worker", side_effect=lambda *args, left=[first, second]: left.pop(0)(*args)), \
                    mock.patch.object(separate.sys, "platform", platform), contextlib.redirect_stderr(io.StringIO()):
                answer = separate.split(self.params(), Context())
            self.assertEqual((answer["backend"], answer["cached"]), (backend, backend is None))


# --------------------------------------------------------- the worker's pipe


class Pipe(Folder):
    """separate.run_worker against test_faces' stand-in workers. No sum here needs numpy, so CI's bare interpreter runs it."""

    def run_with(self, body: str, context: Context | None = None) -> tuple[str, Context, str]:
        self.spec = {half: {"file": os.path.join(self.folder, f"x.{half}.wav"), "partial": os.path.join(self.folder, f"x.{half}.wav.1-7.part")} for half in ("vocals", "music")}
        context = context or Context()
        begin = 'for half in ("vocals", "music"): open(spec[half]["partial"], "w").write("RIFF")\n'
        log = io.StringIO()
        with mock.patch.object(separate, "worker_command", return_value={**stand_in(begin + body), "cwd": self.folder}), contextlib.redirect_stderr(log):
            return separate.run_worker(self.spec, context), context, log.getvalue()

    def test_progress_is_windows_done_of_windows_to_do(self) -> None:
        backend, context, log = self.run_with(
            'say("ready", "numpy 2.5.3")\nsay("note", "coreml did not answer")\nsay("progress", 0, 28)\nsay("progress", 7, 28)\n'
            'for half in ("vocals", "music"): os.replace(spec[half]["partial"], spec[half]["file"])\nsay("done", "cpu")'
        )
        self.assertEqual(backend, "cpu")
        self.assertEqual(context.seen, [(0.0, "splitting vocals and music (0 of 28)"), (0.25, "splitting vocals and music (7 of 28)")])
        self.assertIn("note coreml did not answer", log)
        self.assertEqual(sorted(os.listdir(self.folder)), ["x.music.wav", "x.vocals.wav"])

    def test_however_it_ends_no_half_made_file_stays(self) -> None:
        for body, error, said in (
            ('say("error", "import", "ImportError: no numpy"); sys.exit(69)', Unavailable, "the voice splitter could not start: ImportError: no numpy"),
            ('say("error", "input", "There is no sound here to split."); sys.exit(65)', ValueError, "There is no sound here to split."),
            ('sys.stderr.write("OSError: [Errno 28] No space left on device\\n"); sys.exit(1)', separate.WorkerDied, "the voice splitter stopped (code 1): OSError: [Errno 28] No space left on device"),
            ('say("done"); sys.exit(3)', separate.WorkerDied, "the voice splitter stopped (code 3)"),
            ('sys.exit(0)', separate.WorkerDied, "the voice splitter stopped (code 0)"),
        ):
            with self.assertRaises(error) as caught:
                self.run_with(body)
            self.assertEqual(str(caught.exception), said)
            self.assertEqual(os.listdir(self.folder), [])

    def test_a_cancel_ends_the_worker_and_leaves_nothing(self) -> None:
        # One that hears its stdin end, and one that does not: killed after the grace.
        popen, removing = subprocess.Popen, os.remove
        for hears in (True, False):
            context = Context()
            told = threading.Timer(0.5, context.cancel.set)
            told.start()
            self.addCleanup(told.cancel)
            started: list[subprocess.Popen] = []
            gone: list[bool] = []

            def start(*args: object, **kwargs: object) -> subprocess.Popen:
                started.append(popen(*args, **kwargs))  # type: ignore[call-overload]
                return started[-1]

            def remove(path: str) -> None:
                gone.append(started[0].poll() is not None)
                removing(path)

            with mock.patch.object(separate.faces, "STOP_GRACE_S", 0.4), mock.patch.object(separate.subprocess, "Popen", side_effect=start), \
                    mock.patch.object(separate.os, "remove", side_effect=remove), self.assertRaises(Cancelled):
                self.run_with('say("ready")\n' + ("sys.stdin.buffer.read(); sys.exit(75)" if hears else "time.sleep(30)"), context)
            self.assertEqual(len(started), 1)
            self.assertEqual(gone, [True, True], "a file was removed under a worker that may still have it open, which Windows refuses")
            self.assertEqual(os.listdir(self.folder), [])

    def test_one_that_never_starts_is_given_up_on(self) -> None:
        with mock.patch.object(separate.faces, "READY_TIMEOUT_S", 0.5), mock.patch.object(separate.faces, "STOP_GRACE_S", 0.2):
            with self.assertRaisesRegex(Unavailable, "did not start within 0.5 s"):
                self.run_with("time.sleep(30)")
        self.assertEqual(os.listdir(self.folder), [])

    def test_the_time_it_has_to_start_is_not_the_time_it_has_to_split(self) -> None:
        # A song of 2 min 36 s took 57 s on the processor: a limit on the whole would refuse the next longer one.
        with mock.patch.object(separate.faces, "READY_TIMEOUT_S", 0.5):
            self.assertEqual(self.run_with('say("ready")\ntime.sleep(1.2)\nsay("done", "cpu")')[0], "cpu")

    def test_on_windows_it_starts_without_a_window_and_a_step_back(self) -> None:
        # The flags do not exist elsewhere, so what is asked for is read, not run.
        with mock.patch.object(separate.media, "_NO_WINDOW", {"creationflags": 0x08000000}), \
                mock.patch.object(separate.subprocess, "Popen", side_effect=InterruptedError) as started, self.assertRaises(InterruptedError):
            separate.run_worker({}, Context())
        self.assertEqual(started.call_args.kwargs["creationflags"], 0x08004000)

    def test_the_worker_is_started_clean_and_is_this_one(self) -> None:
        command = separate.worker_command({"FORGE_MODELS_DIR": "/m"})
        self.assertEqual(command["argv"][1:-1], ["-E", "-s", "-B", "-c"])
        self.assertIn(separate.WORKER_MODULE, command["argv"][-1])


# ------------------------------------------------------------- registration


class Registration(unittest.TestCase):
    def test_without_its_libraries_it_is_unavailable_with_how_to_install(self) -> None:
        for missing in ("numpy", "onnxruntime"):
            server = Server()
            with mock.patch.object(separate.importlib.util, "find_spec", side_effect=lambda name: None if name == missing else object()):
                with self.assertRaisesRegex(Unavailable, f"{missing} is not installed"):
                    separate.register(server)
            self.assertNotIn("audio.split", server.capabilities)

    def test_with_them_it_registers_both_and_loads_neither(self) -> None:
        server = Server()
        # None in sys.modules refuses the import: another file's tests may have loaded both by now.
        with mock.patch.object(separate.importlib.util, "find_spec", return_value=importlib.machinery.ModuleSpec("x", None)), \
                mock.patch.dict(sys.modules, {"numpy": None, "onnxruntime": None}):
            separate.register(server)
        self.assertIn("audio.split", server.capabilities)
        self.assertIn("audio.splitModel", server.capabilities)


if __name__ == "__main__":
    unittest.main()
