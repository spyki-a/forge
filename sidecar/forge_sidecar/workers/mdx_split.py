"""A sound's voice and its music, apart: the MDX-Net splitter, a CHILD process of the AI helper.

``capabilities/separate.py`` starts it. A process of its own because what the
model took, over 1 GB, stays with whichever process ran it, its session
dropped or not (measured, three splits in a row), and because a crash inside
Core ML then ends this child and not the helper.

The conversation is the face worker's (mp_faces.py): one line of JSON on
stdin, held open, whose end is the cancel; and on stdout, one flushed line
each: ``ready <versions>`` once numpy and onnxruntime are in, ``note <text>``
for the helper's log, ``progress <windows done> <windows to do>``, then
``done <backend>`` once both files are in place, or ``error <kind> <message>``
before a handled non-zero exit. No line, and nothing on stderr, names the
media file: both can reach the app's log.

**The method** is the network's own (UVR's MDX-Net): a short-time Fourier
transform of a 5.92 s window goes in, the MUSIC's comes out, and the voice is
what is left of the sound. What is this file's, each measured on a mix whose
two halves are known:

- **One window in memory, never the song.** Only the middle of each answer is
  kept, which the edges' reflection does not reach, joined over 0.1 s: 0.12 dB
  under overlapping them by half, in 3 runs instead of 5.
- **Each window at its own level** (``LEVEL``). The network is weak on quiet
  sound: speech 40 dB under a clap scored 1.5 dB with one level for the whole
  file, and 21.3 dB so.
- **Its lowest three bins put back.** It was trained with them empty, and left
  so they end up in the voice as rumble.
- **The halves are whole numbers** (``halves``), so the two 16-bit files add
  up to the 16-bit sound exactly and neither goes over full scale.

``FORGE_SPLIT_WORKER_FAKE=left[:<ms a window>]`` is for the tests alone: a
stand-in for the network that calls the LEFT side the music, so a test can
say of every sample which file it belongs in. The result's ``backend`` names
it and ``separate.py`` names the files by it, so its halves are never served
as real ones.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import types
import wave
from typing import Any, Callable, Iterator, Mapping

from .. import media, quiet_ort, stdio
from ..rpc import Cancelled
from .mp_faces import EXIT_CANCELLED, EXIT_IMPORT, EXIT_INPUT, _say, _StdinEnd, _utf8_stdio

FAKE_ENV = "FORGE_SPLIT_WORKER_FAKE"

COREML, CPU, STAND_IN = "coreml", "cpu", "test-stand-in"
COREML_PROVIDER = "CoreMLExecutionProvider"

NICE = 10
"""How far this process steps back for the rest of the computer (POSIX; on Windows separate.py starts it so). It
takes every core the network can use: with half of them a small PC would need longer than the sound lasts."""

LEVEL = 0.9
"""The peak each window is brought to before the network, and back from after it."""

LOW_BINS = 3
JOIN = media.AUDIO_RATE // 10
"""The samples two windows' answers cross over."""

NO_SOUND = "There is no sound here to split."
UNREADABLE = "The sound could not be read"
READ_FAILED = "The sound could not be read to its end. If its file is on a drive that was unplugged, plug it in and try again."
NOT_A_NUMBER = "The sound could not be split: a sample of it is not a number."

INVALID = "Invalid data found when processing input"
"""ffmpeg's words for a file it cannot make sense of, or cannot get to the rest of (``Sound._read_failed``)."""


# ------------------------------------------------------------------- sums


class Stft:
    """The network's picture of one window and the way back: a periodic Hann window, centred, the ends reflected.

    ``(2, size)`` samples <-> ``(1, 4, dim_f, dim_t)``: each side's real and imaginary parts. Held to torch.stft's
    definition, which the network was trained on (7.5e-8 apart, measured).
    """

    def __init__(self, n_fft: int, hop: int, dim_f: int, dim_t: int) -> None:
        import numpy as np

        self.n, self.hop, self.f, self.t = n_fft, hop, dim_f, dim_t
        self.size = hop * (dim_t - 1)
        self.window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)).astype(np.float32)
        weight = np.zeros(self.size + n_fft, np.float32)
        for i in range(dim_t):
            weight[i * hop : i * hop + n_fft] += self.window**2
        self.weight = np.maximum(weight, 1e-8)

    def forward(self, sound: Any) -> Any:
        import numpy as np

        half = self.n // 2
        padded = np.pad(sound, ((0, 0), (half, half)), mode="reflect")
        frames = np.lib.stride_tricks.sliding_window_view(padded, self.n, axis=1)[:, :: self.hop]
        spec = np.fft.rfft(frames * self.window, axis=2)[:, :, : self.f]
        out = np.empty((1, 4, self.f, self.t), np.float32)
        for side in (0, 1):
            out[0, 2 * side] = spec[side].real.T
            out[0, 2 * side + 1] = spec[side].imag.T
        return out

    def inverse(self, spec: Any) -> Any:
        import numpy as np

        full = np.zeros((2, self.t, self.n // 2 + 1), np.complex64)
        for side in (0, 1):
            full[side, :, : self.f] = (spec[0, 2 * side] + 1j * spec[0, 2 * side + 1]).T
        frames = np.fft.irfft(full, self.n, axis=2) * self.window
        out = np.zeros((2, self.size + self.n), np.float32)
        for i in range(self.t):
            out[:, i * self.hop : i * self.hop + self.n] += frames[:, i]
        half = self.n // 2
        return (out / self.weight)[:, half:-half]


def music_of(window: Any, stft: Stft, network: Callable[[Any], Any], compensate: float) -> Any:
    """One window's music, ``(2, size)`` in and out. A window that is silent in 16 bits is not worth a run, and gets none."""
    import numpy as np

    peak = float(np.abs(window).max())
    if not np.isfinite(peak):
        raise ValueError(NOT_A_NUMBER)
    if peak * 32768 <= 0.5:
        return np.zeros_like(window)
    spec = stft.forward(window * (LEVEL / peak))
    low = spec[:, :, :LOW_BINS].copy()
    spec[:, :, :LOW_BINS] = 0
    music = network(spec)
    music[:, :, :LOW_BINS] = low / compensate
    return stft.inverse(music) * (compensate * peak / LEVEL)


def halves(sound: Any, music: Any) -> tuple[Any, Any]:
    """``(music, voice)`` in 16 bits, whose sum is the 16-bit sound, sample for sample, and neither out of range.

    Worked out in whole numbers: two float halves rounded and clipped each on its own missed a loud song by up to
    7,501 steps where one of them passed full scale.
    """
    import numpy as np

    low, high = -32768, 32767
    whole = np.clip(np.rint(sound.astype(np.float64) * 32768), low, high).astype(np.int32)
    part = np.clip(np.rint(music.astype(np.float64) * 32768), low, high).astype(np.int32)
    voice = np.clip(whole - part, low, high)
    part = np.clip(whole - voice, low, high)
    return part.astype(np.int16), (whole - part).astype(np.int16)


def split(
    frames: int, stft: Stft, compensate: float,
    read: Callable[[int], Any], network: Callable[[Any], Any],
    write: Callable[[Any, Any], None], progress: Callable[[int, int], None],
) -> None:
    """``frames`` samples through the network, a window at a time.

    ``read(n)`` gives the sound's next ``n`` samples, silence after its end; ``write(music, voice)`` takes them in
    16 bits, in order, ``frames`` in all; ``progress(done, count)`` counts windows, a silent one too.
    """
    import numpy as np

    edge = stft.n // 2
    keep = stft.size - 2 * edge
    step = keep - JOIN
    ramp = np.linspace(0, 1, JOIN + 2, dtype=np.float32)[1:-1]
    window = np.zeros((2, stft.size), np.float32)
    have = edge
    tail = None
    count = max(1, -(-frames // step))
    progress(0, count)
    for index in range(count):
        window[:, have:] = read(stft.size - have)
        music = music_of(window, stft, network, compensate)[:, edge : edge + keep]
        if tail is not None:
            music[:, :JOIN] = music[:, :JOIN] * ramp + tail * (1 - ramp)
        n = min(step, frames - index * step)
        write(*halves(window[:, edge : edge + n], music[:, :n]))
        progress(index + 1, count)
        tail = music[:, step:].copy()
        have = stft.size - step
        window[:, :have] = window[:, step:].copy()


# -------------------------------------------------------------- the network


def _one_line(exc: Exception) -> str:
    """A second line would be read as another word of the conversation."""
    return f"{type(exc).__name__}: {' '.join(str(exc).split())}"[:300]


class Network:
    """The model behind ``network(spec)``, on the first backend that answers.

    ``make(backend)`` builds a session and ``backends`` names them in order. One that cannot be made, fails in a run,
    or answers with something that is not a number is left for the next, and the same window is asked of that one.
    """

    def __init__(self, make: Callable[[str], Any], backends: Iterator[str], options: Any) -> None:
        self._make, self._backends, self.options = make, backends, options
        self.backend = ""
        self._next(None)

    def _next(self, failed: Exception | None) -> None:
        self._session = None
        while self._session is None:
            if failed is not None:
                _say("note", f"{self.backend} did not answer: {_one_line(failed)}")
            backend = next(self._backends, None)
            if backend is None:
                raise failed or RuntimeError("no backend")
            self.backend = backend
            try:
                self._session = self._make(backend)
            except Exception as exc:  # noqa: BLE001 - whatever onnxruntime raises, the next backend may answer
                failed = exc

    def __call__(self, spec: Any) -> Any:
        import numpy as np

        while True:
            try:
                answer = self._session.run(None, {"input": spec}, self.options)[0]
                if np.isfinite(answer).all():
                    return answer
                raise ArithmeticError("its answer is not a number")
            except Exception as exc:  # noqa: BLE001 - as above
                if self.options.terminate:
                    raise Cancelled() from None
                self._next(exc)


def backends(cache: str | None) -> Iterator[str]:
    """Core ML where ``cache`` names its folder, then the processor.

    Core ML converts the model once and keeps the result (59 MB), and a folder of it that has gone bad would fail
    every split from then on: so when it fails and one was there, it goes, and Core ML is asked once more. It
    leaves its half-made one behind on a failure too (measured), which goes as well. Resumed only on a failure.
    """
    if cache is not None:
        if os.path.isdir(cache):
            yield COREML
            shutil.rmtree(cache, ignore_errors=True)
        yield COREML
        shutil.rmtree(cache, ignore_errors=True)
    yield CPU


def session(ort: Any, model: str, backend: str, cache: str | None) -> Any:
    options = ort.SessionOptions()
    # The plan it makes of the first run's memory is taken on top of what that run holds: 1,958 MB with it, 1,146
    # without, the same time and the same answer.
    options.enable_mem_pattern = False
    # The file leaves the batch open, and Core ML takes fixed shapes only.
    options.add_free_dimension_override_by_name("batch_size", 1)
    providers: list[Any] = ["CPUExecutionProvider"]
    if backend == COREML:
        providers.insert(0, (COREML_PROVIDER, {
            "ModelFormat": "MLProgram", "MLComputeUnits": "ALL",
            "RequireStaticInputShapes": "1", "ModelCacheDirectory": cache,
        }))
    # Its own fallback would turn to the processor by itself, print on stdout, and leave ``backend`` wrong.
    return ort.InferenceSession(model, options, providers=providers, enable_fallback=0)


class _LeftIsMusic:
    """``FORGE_SPLIT_WORKER_FAKE``'s session: the left side is the music, so the right one is the voice."""

    def __init__(self, compensate: float, delay_ms: float) -> None:
        self.compensate, self.delay_ms = compensate, delay_ms

    def run(self, _names: Any, feeds: dict[str, Any], _options: Any) -> list[Any]:
        time.sleep(self.delay_ms / 1000)
        answer = feeds["input"] / self.compensate
        answer[:, 2:] = 0
        return [answer]


def load(spec: dict[str, Any], environ: Mapping[str, str]) -> Network | int:
    """The network, everything it needs imported, or the exit code to end with. Says ``ready``.

    Before ``_Stop`` watches stdin, for mp_faces.load's reason: on Windows a native library loaded beside a read of
    stdin never finished loading.
    """
    fake = environ.get(FAKE_ENV)
    compensate = spec["net"]["compensate"]
    try:
        import numpy

        ort = None if fake else quiet_ort.load()
    except Exception as exc:  # noqa: BLE001 - any import failure is the same answer
        _say("error", "import", _one_line(exc))
        return EXIT_IMPORT
    _say("ready", f"numpy {numpy.__version__}", f"stand-in {fake}" if fake else f"onnxruntime {ort.__version__}")
    if fake:
        _name, _, delay = fake.partition(":")
        return Network(lambda _backend: _LeftIsMusic(compensate, float(delay or 0)), iter([STAND_IN]), types.SimpleNamespace(terminate=False))
    cache = spec["coreml"] if COREML_PROVIDER in ort.get_available_providers() else None
    return Network(lambda backend: session(ort, spec["model"], backend, cache), backends(cache), ort.RunOptions())


# --------------------------------------------------------------------- run


class _Stop(_StdinEnd):
    """The face worker's watch on stdin, which also ends the run under way: gone in 0.1 s, where a window takes 2."""

    def __init__(self, reader: stdio.LineReader, options: Any) -> None:
        self._options = options
        super().__init__(reader)

    def _watch(self, reader: stdio.LineReader) -> None:
        super()._watch(reader)
        self._options.terminate = True


class Sound:
    """The stretch's samples as ffmpeg decodes them, never more than one read of them held."""

    def __init__(self, spec: dict[str, Any]) -> None:
        self._path = spec["path"]
        self._heard = False
        self._ended = False
        # Not a pipe: one nobody reads would fill, and stall the decoder.
        self._errors = tempfile.TemporaryFile()
        self._process = subprocess.Popen(
            media.audio_args(spec["path"], spec["ffmpeg"], spec["startMs"], spec["endMs"]),
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=self._errors,
            **media._NO_WINDOW,
        )

    def read(self, count: int) -> Any:
        """The next ``count`` samples of both sides, ``(2, count)``, silence after the sound's end."""
        import numpy as np

        raw = b"" if self._ended else media._read_exact(self._process.stdout, count * 8)
        self._heard = self._heard or len(raw) >= 8
        if len(raw) < count * 8 and not self._ended:
            self._ended = True
            self._check()
        out = np.zeros((2, count), np.float32)
        got = np.frombuffer(raw[: len(raw) // 8 * 8], np.float32).reshape(-1, 2).T
        out[:, : got.shape[1]] = got
        return out

    def _check(self) -> None:
        """Why the sound ended here, when it is not that it was over. In words of our own: ffmpeg's name the file."""
        code = self._process.wait()
        self._errors.seek(0)
        said = self._errors.read().decode("utf-8", "replace")
        if "matches no streams" in said:
            raise ValueError(NO_SOUND)
        if code != 0:
            why = [words for words in (INVALID, "Permission denied", "No such file or directory") if words in said]
            raise ValueError(f"{UNREADABLE}: {why[0] if why else f'ffmpeg exited with code {code}'}")
        if self._read_failed(said):
            raise ValueError(READ_FAILED)
        if not self._heard:
            raise ValueError(NO_SOUND)

    def _read_failed(self, said: str) -> bool:
        """Whether a decode that calls itself good (exit 0) stopped because the file did: its drive unplugged, a bad sector.

        ffmpeg then ends as at the end of the file, and only a line of its own about its input says otherwise:
        ``<path>: Input/output error``, or Windows' words for it. No whole file of 31 kinds gave such a line.

        A file cut short on the disk is what it is, and its sound ends there. But a mov or an mp4 gives ``INVALID`` for
        that and for a failed read alike. What differs is the place ffmpeg could not get to: past the end of a cut file
        (none of 1,620 cuts gave one inside it), inside one whose read failed. A raw .aac cut inside a frame's 7-byte
        header (24 cuts of 900) says ``Input/output error`` too, and is refused with the rest.
        """
        lines = re.findall(rf"^{re.escape(self._path)}: (.*)", said, re.MULTILINE)
        if not lines:
            return False
        if any(not line.startswith(INVALID) for line in lines):
            return True
        try:
            size = os.path.getsize(self._path)
        except OSError:
            return True
        return any(int(at, 16) < size for at in re.findall(r"offset 0x([0-9a-f]+): partial file", said))

    def close(self) -> None:
        if self._process.poll() is None:
            self._process.kill()
        self._process.wait()
        self._process.stdout.close()
        self._errors.close()


def run(spec: dict[str, Any], network: Network, stop: _StdinEnd) -> int:
    """The split: both files written beside their names, and put in place only when both are whole.

    A split that stops short removes its own ``.part`` files. The helper does too, once this process has gone; but
    the end of stdin is also how the helper's DEATH shows, and then nobody else is left to.
    """
    net = spec["net"]
    names = ("music", "vocals")
    files: list[wave.Wave_write] = []
    whole = False
    sound = Sound(spec)
    try:
        for name in names:
            out = wave.open(spec[name]["partial"], "wb")
            files.append(out)
            out.setnchannels(2)
            out.setsampwidth(2)
            out.setframerate(media.AUDIO_RATE)
            out.setnframes(spec["frames"])

        def write(*parts: Any) -> None:
            for out, part in zip(files, parts, strict=True):
                out.writeframesraw(part.T.tobytes())

        def progress(done: int, count: int) -> None:
            _say("progress", done, count)
            stop.raise_if_cancelled()

        split(spec["frames"], Stft(net["nFft"], net["hop"], net["dimF"], net["dimT"]), net["compensate"], sound.read, network, write, progress)
        for out in files:
            out.close()
        for name in names:
            # Its length is all that is asked of a finished file later, and after a power cut one can have that and hold
            # zeros: so it is on the disk before it has its name.
            with open(spec[name]["partial"], "rb+") as file:
                os.fsync(file.fileno())
        for name in names:
            os.replace(spec[name]["partial"], spec[name]["file"])
        whole = True
    except Cancelled:
        return EXIT_CANCELLED
    except ValueError as exc:
        _say("error", "input", exc)
        return EXIT_INPUT
    finally:
        sound.close()
        if not whole:
            # Closed first: Windows will not delete a file that is still open.
            for out in files:
                with contextlib.suppress(OSError):  # a full disk refuses the last of it again
                    out.close()
            for name in names:
                with contextlib.suppress(OSError):
                    os.remove(spec[name]["partial"])
    _say("done", network.backend)
    return 0


def main() -> int:
    """The spec, then ``load`` (every import), then the watch on stdin, then the split: in that order."""
    _utf8_stdio()
    if hasattr(os, "nice"):
        with contextlib.suppress(OSError):  # a sandbox can refuse it, and a split at full priority is still a split
            os.nice(NICE)
    reader = stdio.LineReader(sys.stdin.fileno())
    spec = json.loads(reader.readline() or b"null")
    if spec is None:  # the helper went before it said what to do
        return EXIT_CANCELLED
    network = load(spec, os.environ)
    if isinstance(network, int):
        return network
    return run(spec, network, _Stop(reader, network.options))


if __name__ == "__main__":
    raise SystemExit(main())
