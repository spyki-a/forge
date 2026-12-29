"""What a song is made of: its beats and bars, its hits, its drops and its parts.

docs/STACK.md selected madmom, but madmom 0.16.1 has no wheel for this
interpreter and does not build on modern Python — it predates several numpy
removals. The beats, the bars and the hits are read by ``beat.py`` (numpy and
scipy); librosa's tracker did it until 2026-12-29, up to 77 ms late and one song
at two thirds of its speed. librosa still finds the onsets and the parts.

Audio is decoded by the ffmpeg the app already ships rather than by librosa's
own loader, so there is exactly one ffmpeg version in the product and no second
audio-decoding dependency.
"""

from __future__ import annotations

import os
import subprocess
from typing import Any

from .. import again, media
from ..rpc import Context, Server, Unavailable

ANALYSIS_RATE = 22050
"""Enough for percussive onsets; higher rates cost time and change nothing here."""

WIDER_UNDER_MS = 40_000
WIDER_MS = 20_000
"""A part shorter than the first is read with this much more of the song on each side.

Which beat begins a bar cannot be heard in ten seconds: read alone, 11 of 16
such parts had the bars of the whole song, read with this 16 of 16.
"""


def decode_args(path: str, ffmpeg: str, start_ms: float = 0.0, end_ms: float | None = None) -> list[str]:
    """The ffmpeg argv for a file's sound as mono floats, or only for a stretch of it: pure, so the floor test can scan it.

    The stretch matters: a reel is built against the part of the song the user
    kept, not the whole four-minute upload. Seeking before -i is the fast path:
    a decoder that starts in the middle of a file gets the first hundredths of a
    second wrong, and no beat hangs on those. Never ``-ss 0``, which loses an
    AAC's first packet.

    Raw samples carry no clock. The sound of a phone's film or of a screen
    recording often begins after its picture, and a recorder loses pieces of it:
    what is missing is written as silence, in the export's own words
    (``src/shared/render/plan.ts``), or every beat after it came out early.
    """
    seek = round(start_ms)
    trim = ["-ss", f"{seek / 1000:.3f}"] if seek > 0 else []
    if end_ms is not None and end_ms > start_ms:
        trim += ["-t", f"{(end_ms - start_ms) / 1000:.3f}"]
    return [
        ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error",
        *trim,
        "-i", path, "-vn", "-af", f"aresample={ANALYSIS_RATE}:async=1:min_hard_comp=0.03:first_pts=0", "-ac", "1",
        "-f", "f32le", "pipe:1",
    ]


def _decode_mono(path: str, ffmpeg: str, start_ms: float = 0.0, end_ms: float | None = None) -> "Any":
    """The samples of a file, or of a stretch of it, from the stretch's start."""
    import numpy as np

    process = subprocess.run(decode_args(path, ffmpeg, start_ms, end_ms), capture_output=True, check=False, **media._NO_WINDOW)
    if process.returncode != 0:
        message = process.stderr.decode("utf-8", "replace").strip()
        raise ValueError(message or "ffmpeg could not decode this audio")
    return np.frombuffer(process.stdout, dtype="<f4")


LOW_BAND_HZ = 150
"""Kick drums live below this; it is the most discriminative downbeat cue."""

ENERGY_TIERS = 4
"""Quiet / mid / high / peak, quantised over the track's own dynamic range."""


HIT_RISE_DB = 6
"""Half a beat this much louder than the half before it: something came in."""


def _beat_sync(curve: "Any", beat_times: list[float], hop: int) -> "Any":
    """Average a frame-rate curve into one value per beat."""
    import numpy as np

    if not beat_times:
        return np.zeros(0)
    frames = [int(round(t * ANALYSIS_RATE / hop)) for t in beat_times]
    values = []
    for i, start in enumerate(frames):
        end = frames[i + 1] if i + 1 < len(frames) else curve.size
        lo = max(0, min(start, curve.size - 1))
        hi = max(lo + 1, min(end, curve.size))
        values.append(float(curve[lo:hi].mean()))
    return np.asarray(values)


def _normalise(values: "Any") -> "Any":
    """Scale to 0..1 over the track's own range, not absolute levels."""
    import numpy as np

    if values.size == 0:
        return values
    lo = float(np.percentile(values, 2))
    hi = float(np.percentile(values, 98))
    if hi - lo < 1e-9:
        return np.zeros_like(values)
    return np.clip((values - lo) / (hi - lo), 0.0, 1.0)


def _hit_ms(samples: "Any", at: float, beat: float) -> int | None:
    """The moment, in ms, at which the sound itself jumps beside a drop, or None.

    A drop is found on a downbeat, and a tracker puts its beats on an even grid:
    a picture that changes with it was a quarter of a second behind the bass in
    a real song (7407 ms for a jump at 7150). So the level is looked at from a
    beat and a half before that beat to half a beat after it, half a beat of
    sound against the half before it. A kick alone rises as steeply and is gone
    again; what comes in and stays is the drop.
    """
    import numpy as np

    step = ANALYSIS_RATE // 200
    first = int(max(0.0, at - 2 * beat) * ANALYSIS_RATE)
    piece = samples[first : int((at + beat) * ANALYSIS_RATE)]
    power = np.square(piece[: piece.size // step * step].astype(np.float64)).reshape(-1, step).mean(axis=1)
    half = max(1, int(round(beat / 2 * ANALYSIS_RATE / step)))
    if power.size < 2 * half + 1:
        return None

    summed = np.concatenate([[0.0], np.cumsum(power)])
    places = np.arange(half, power.size - half + 1)
    after = (summed[places + half] - summed[places]) / half
    before = (summed[places] - summed[places - half]) / half
    # Out of silence a tick is as great a rise as the bass 180 ms after it, unless the quiet is taken for something.
    floor = max(float(after.max()) * 0.05, 1e-9)
    rise = 10 * np.log10((after + floor) / (before + floor))
    best = int(np.argmax(rise))
    if rise[best] < HIT_RISE_DB:
        return None

    return int(round((first + int(places[best]) * step) / ANALYSIS_RATE * 1000))


DROP_HIT_MS = 150
"""A hit so near to where a drop is heard is the drop. Told as two moments, a photo changed at the one and a film at the other."""


NOTE_BINS = 36
"""How finely chroma_cqt divides an octave, unless it is told another number."""


def _analyse_structure(
    samples: "Any",
    beat_times: list[float],
    downbeat_indices: list[int],
    beats_per_bar: int,
    hits: list[int],
) -> dict[str, Any]:
    """Energy tiers, drops and build-ups. `hits`: when something big comes in, in ms.

    Built directly on librosa because the turnkey options are unavailable on
    this interpreter: allin1 and BeatNet both depend on madmom, and msaf is
    pinned against a librosa API that no longer exists. The parts actually
    needed here — where the energy jumps, where it climbs — are the cheap part
    of structure analysis. Semantic labelling ("this is a chorus") is the hard
    part, and nothing downstream needs it.
    """
    import librosa
    import numpy as np

    hop = 512
    if len(beat_times) < 8:
        return {"energy": [], "tiers": [], "drops": [], "buildups": [], "sections": []}

    spectrogram = np.abs(librosa.stft(samples, n_fft=2048, hop_length=hop))
    frequencies = librosa.fft_frequencies(sr=ANALYSIS_RATE, n_fft=2048)

    rms = librosa.feature.rms(S=spectrogram, frame_length=2048, hop_length=hop)[0]
    low_band = spectrogram[frequencies < LOW_BAND_HZ].sum(axis=0)
    centroid = librosa.feature.spectral_centroid(S=spectrogram, sr=ANALYSIS_RATE)[0]
    tuning = again.tuning(spectrogram, ANALYSIS_RATE, NOTE_BINS)
    del spectrogram

    beat_rms = _normalise(_beat_sync(rms, beat_times, hop))
    beat_low = _normalise(_beat_sync(low_band, beat_times, hop))
    beat_centroid = _normalise(_beat_sync(centroid, beat_times, hop))

    # Tier over a smoothed curve: per-beat energy is too jittery to threshold.
    window = min(8, max(1, beat_rms.size // 8))
    smoothed = np.convolve(beat_rms, np.ones(window) / window, mode="same")
    tiers = np.clip((smoothed * ENERGY_TIERS).astype(int), 0, ENERGY_TIERS - 1)

    # --- drops ---------------------------------------------------------
    #
    # A drop is a downbeat where low-frequency energy jumps sharply AND the bars
    # before it are quiet. Requiring the quiet run-up is what separates a drop
    # from any loud passage — without it, every chorus scores.
    bar_seconds = (
        (beat_times[-1] - beat_times[0]) / max(1, len(beat_times) - 1) * beats_per_bar
        if len(beat_times) > 1
        else 2.0
    )

    # Asymmetric windows, on RAW energy.
    #
    # Two reasons, both learned the hard way:
    #  - Percentile normalisation destroys this signal. Low-band energy is
    #    near-silent between kicks and enormous on them, so a normalised curve
    #    has a mean near zero and no threshold works.
    #  - A symmetric window straddles the boundary: the bars BEFORE a drop score
    #    higher than the drop itself, because their forward window already
    #    contains it. Looking back further than forward fixes that.
    look_back = bar_seconds * 2
    look_forward = bar_seconds

    def window_mean(start_seconds: float, end_seconds: float) -> float:
        lo = int(round(max(0.0, start_seconds) * ANALYSIS_RATE / hop))
        hi = int(round(max(0.0, end_seconds) * ANALYSIS_RATE / hop))
        lo = max(0, min(lo, low_band.size - 1))
        hi = max(lo + 1, min(hi, low_band.size))
        return float(low_band[lo:hi].mean())

    track_mean_low = float(low_band.mean())
    candidates: list[dict[str, Any]] = []

    for index in downbeat_indices:
        if index >= len(beat_times):
            continue
        at = beat_times[index]
        if at < look_back or at + look_forward > beat_times[-1]:
            continue

        pre_mean = window_mean(at - look_back, at)
        post_mean = window_mean(at, at + look_forward)
        # A ratio, not a difference: raw energy has no fixed scale.
        ratio = (post_mean - pre_mean) / (pre_mean + 1e-6)

        # Quiet before, loud after — both judged against the track's own mean,
        # which is what distinguishes a drop from any other loud passage.
        quiet_before = pre_mean < track_mean_low
        loud_after = post_mean > track_mean_low

        if ratio > 2.0 and quiet_before and loud_after:
            candidates.append(
                {
                    "ms": int(round(at * 1000)),
                    "beatIndex": index,
                    "score": round(min(1.0, ratio / 10), 3),
                }
            )

    # Neighbouring bars can both qualify; keep the strongest of each cluster.
    candidates.sort(key=lambda d: d["score"], reverse=True)
    drops: list[dict[str, Any]] = []
    for candidate in candidates:
        if any(
            abs(candidate["beatIndex"] - kept["beatIndex"]) < beats_per_bar * 2 for kept in drops
        ):
            continue
        drops.append(candidate)
        if len(drops) >= 6:
            break
    # It is looked for on the bars and heard where it is heard: the beat nearest to that is its own. On the bar line the
    # picture changed 350 to 640 ms beside the sound in two real songs.
    for drop in drops:
        hit = _hit_ms(samples, drop["ms"] / 1000, bar_seconds / beats_per_bar)
        heard = drop["ms"] if hit is None else hit
        hit = min((ms for ms in hits if abs(ms - heard) <= DROP_HIT_MS), key=lambda ms: abs(ms - heard), default=hit)
        if hit is not None:
            index = int(np.argmin(np.abs(np.asarray(beat_times) - hit / 1000)))
            drop.update(hitMs=hit, beatIndex=index, ms=int(round(beat_times[index] * 1000)))
    drops.sort(key=lambda d: d["ms"])

    # --- build-ups -----------------------------------------------------
    #
    # The bars before a drop, if energy is climbing. A riser also sweeps upward
    # in pitch, so a rising spectral centroid corroborates it.
    buildups: list[dict[str, Any]] = []
    for drop in drops:
        index = drop["beatIndex"]
        start = max(0, index - beats_per_bar * 4)
        if index - start < 4:
            continue
        segment = beat_rms[start:index]
        centroid_segment = beat_centroid[start:index]
        x = np.arange(segment.size)
        rms_slope = float(np.polyfit(x, segment, 1)[0]) if segment.size > 1 else 0.0
        centroid_slope = (
            float(np.polyfit(x, centroid_segment, 1)[0]) if centroid_segment.size > 1 else 0.0
        )
        if rms_slope > 0.004 or centroid_slope > 0.004:
            buildups.append(
                {
                    "startMs": int(round(beat_times[start] * 1000)),
                    "endMs": drop["ms"],
                    "towardsMs": drop["ms"],
                    "rising": round(max(rms_slope, centroid_slope), 4),
                }
            )

    # --- sections ------------------------------------------------------
    sections: list[int] = []
    try:
        chroma = librosa.feature.chroma_cqt(
            y=samples, sr=ANALYSIS_RATE, hop_length=hop, tuning=tuning, bins_per_octave=NOTE_BINS
        )
        synced = librosa.util.sync(
            chroma, [int(round(t * ANALYSIS_RATE / hop)) for t in beat_times], aggregate=np.median
        )
        if synced.shape[1] >= 8:
            recurrence = librosa.segment.recurrence_matrix(synced, mode="affinity", sym=True)
            enhanced = librosa.segment.path_enhance(recurrence, n=7)
            k = int(max(2, min(10, synced.shape[1] // 32)))
            boundaries = librosa.segment.agglomerative(enhanced, k)
            sections = [
                int(round(beat_times[min(int(b), len(beat_times) - 1)] * 1000)) for b in boundaries
            ]
    except Exception:
        # Section detection is a bonus; drops and tiers are what drive editing.
        sections = []

    return {
        "energy": [round(float(v), 3) for v in beat_rms],
        "tiers": [int(t) for t in tiers],
        "drops": [{key: d[key] for key in ("ms", "score", "hitMs") if key in d} for d in drops],
        "buildups": buildups,
        "sections": sorted(set(sections)),
    }


def _again(samples: "Any", beats: list[float], phase: int, drops: list[dict[str, Any]]) -> dict[str, Any]:
    """Where the song is over, when the file is not, and what of it can follow on itself (again.py)."""
    try:
        length = samples.size / ANALYSIS_RATE
        stops = again.song_stops(samples, ANALYSIS_RATE)
        loop = again.song_loop(samples, ANALYSIS_RATE, beats, phase, stops, [d["hitMs"] / 1000 for d in drops if "hitMs" in d])
    except Exception:
        # As the sections are: the beats are what a cut needs, and a song that is played again without this crosses into its own beginning.
        return {}
    return {
        **({"stopsMs": int(round(stops * 1000))} if length - stops > 0.1 else {}),
        **({} if loop is None else {"loop": {"fromMs": int(round(loop[0] * 1000)), "toMs": int(round(loop[1] * 1000))}}),
    }


def register(server: Server) -> None:
    try:
        import librosa  # noqa: F401
        import numpy  # noqa: F401
        import scipy  # noqa: F401
    except ImportError as exc:
        raise Unavailable(f"librosa is not installed: {exc}") from exc

    def analyse(params: dict[str, Any], context: Context) -> dict[str, Any]:
        import librosa

        from .. import beat

        path = params.get("path")
        if not isinstance(path, str) or not os.path.isfile(path):
            raise ValueError(f"No such audio file: {path!r}")

        ffmpeg = params.get("ffmpeg")
        if not isinstance(ffmpeg, str):
            raise ValueError("Beat analysis needs the path to ffmpeg")

        start_ms = params.get("startMs")
        end_ms = params.get("endMs")
        start_ms = float(start_ms) if isinstance(start_ms, (int, float)) else 0.0
        end_ms = float(end_ms) if isinstance(end_ms, (int, float)) else None

        context.progress(None, "decoding")
        ends = end_ms is not None and end_ms > start_ms
        short = not ends or end_ms - start_ms < WIDER_UNDER_MS
        from_ms = max(0.0, start_ms - WIDER_MS) if short else start_ms
        heard = _decode_mono(path, ffmpeg, from_ms, end_ms + WIDER_MS if ends and short else end_ms)
        first = int(round((start_ms - from_ms) / 1000 * ANALYSIS_RATE))
        samples = heard[first : first + int(round((end_ms - start_ms) / 1000 * ANALYSIS_RATE)) if ends else None]
        if samples.size == 0 or samples.size >= WIDER_UNDER_MS / 1000 * ANALYSIS_RATE:
            # Nothing of the file lies there; or it was asked for to the end of the file, and that is long enough by itself.
            heard, first = samples, 0

        context.raise_if_cancelled()
        context.progress(0.35, "finding onsets")

        # Spectral flux: where energy rises sharply, i.e. transients. librosa takes no empty sound; all the rest here does.
        onset_times: Any = []
        if samples.size > 0:
            onset_env = librosa.onset.onset_strength(y=samples, sr=ANALYSIS_RATE)
            onset_frames = librosa.onset.onset_detect(
                onset_envelope=onset_env, sr=ANALYSIS_RATE, backtrack=True
            )
            onset_times = librosa.frames_to_time(onset_frames, sr=ANALYSIS_RATE)

        context.raise_if_cancelled()
        context.progress(0.5, "tracking beats")

        # Read over what was decoded, and only what lies in the part that was asked for is told.
        song = beat.read(heard).part(first / ANALYSIS_RATE, (first + samples.size) / ANALYSIS_RATE)
        beats = song["beats"]
        ones = song["ones"]
        phase = ones[0] if ones else 0

        context.raise_if_cancelled()
        context.progress(0.8, "reading structure")

        def ms(seconds: float) -> int:
            return int(round(seconds * 1000))

        structure = _analyse_structure(samples, beats, ones, song["per"], [ms(h["at"]) for h in song["hits"]])

        context.progress(1.0, "done")
        return {
            "bpm": round(song["bpm"], 2),
            "beats": [ms(t) for t in beats],
            "downbeats": [ms(beats[i]) for i in ones],
            "onsets": [ms(float(t)) for t in onset_times],
            "durationMs": ms(samples.size / ANALYSIS_RATE),
            "backend": "librosa",
            "downbeatsInferred": True,
            "downbeatPhase": phase,
            # Every time above is relative to the window, not the file. The
            # caller knows where the window sits on the timeline; the analysis
            # deliberately does not.
            "windowStartMs": int(round(start_ms)),
            # How far to trust the beats, for whoever cuts on them. Neither
            # number promises that the beat is right, only that one is heard.
            "beatIs": song["beatIs"],
            "sure": round(song["sure"], 2),
            "per": song["per"],
            "barSure": round(song["barSure"], 2),
            "hits": [
                {"ms": ms(h["at"]), "strength": round(h["strength"], 3), "sharp": h["sharp"], "quietMs": ms(h["quiet"])}
                for h in song["hits"]
            ],
            "attacks": [{"ms": ms(a["at"]), "strength": round(a["strength"], 2)} for a in song["attacks"]],
            "loud": {"stepMs": ms(beat.LOUD_STEP), "of": [round(v, 2) for v in beat.loudness(samples)]},
            **structure,
            **_again(samples, beats, phase, structure["drops"]),
        }

    server.register("audio.beats", analyse)
