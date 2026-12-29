"""Where a song can be played again, when it is shorter than what it is under.

Two answers, both in seconds of the samples: where the song itself is over, and
a stretch of it that can follow on itself. Only numpy and librosa, imported
when they are asked for, as the beats are (capabilities/beats.py).
"""

from __future__ import annotations

from typing import Any

NOTHING_DB = 50
"""So much under the loud of it a moment is nothing at all."""

GAP_SECONDS = 0.06
"""A stop of a phone's recorder. A song that takes a breath is quiet and not silent."""

RESTS_SECONDS = 4
"""A song that is still for as long once in so many seconds is so by itself. A drum or a clap that plays alone has nothing between two hits."""

ALIKE = 0.9
"""How alike what comes after a gap has to be to the beginning, to be the beginning."""

BEGINNING_SECONDS = 3
"""It is looked for this far after the first sound: a drum that plays one bar over and over is like itself everywhere."""

UP = 0.6
"""A beat that is less than this beside most of the song is not in the loud of it."""

BESIDE_SECONDS = 0.08
"""So far from a beat of the tracker's its sound can be."""
CLEARLY = 0.1
"""So much liker the sound has to be there."""


def _levels(samples: "Any", rate: int) -> "Any":
    """The level of each hundredth of a second or so (`rate // 100` samples), in dB under the loud of it."""
    import numpy as np

    step = rate // 100
    power = np.square(samples[: samples.size // step * step].astype(np.float64)).reshape(-1, step).mean(axis=1)
    loud = float(np.percentile(power, 95)) if power.size else 0.0
    return 10 * np.log10(np.maximum(power, 1e-12) / max(loud, 1e-12))


def song_stops(samples: "Any", rate: int) -> float:
    """The second at which the song is over.

    The sound of a reel recorded off a phone's screen ends with the reel's
    beginning: it had begun again before the recorder was stopped. In a real
    one of 14.3 s the sound stops at 13.49, 160 ms are nothing at all, and what
    comes then is what stood at 1.83. And a file may end in seconds of silence.
    A song has rests of its own: so that is looked for in the last fifth alone,
    and all that comes after it has to be the beginning. In a loop it always is,
    so a gap that is like many before it is none: a clap on its own was said to be
    over a fifth before its end.
    """
    import librosa
    import numpy as np

    levels = _levels(samples, rate)
    heard = np.flatnonzero(levels > -NOTHING_DB)
    if heard.size == 0:
        return samples.size / rate
    hop = rate // 100
    seconds = hop / rate
    first, last = int(heard[0]), int(heard[-1]) + 1
    gaps = [(int(a) + 1, int(b)) for a, b in zip(heard[:-1], heard[1:]) if b - a - 1 >= GAP_SECONDS * 100]
    late = first + 0.8 * (last - first)
    rests = np.array([b - a for a, b in gaps if a < late])
    gaps = [(a, b) for a, b in gaps if a >= late and (rests >= 0.8 * (b - a)).sum() * RESTS_SECONDS < (late - first) * seconds]
    if not gaps:
        return min(last * seconds, samples.size / rate)

    mel = librosa.power_to_db(librosa.feature.melspectrogram(y=samples, sr=rate, n_fft=1024, hop_length=hop, n_mels=40), top_db=60)

    def alike(a: int, b: int, long: int) -> float:
        x, y = (part - part.mean() for part in (mel[:, a : a + long], mel[:, b : b + long]))
        return float((x * y).sum() / (np.linalg.norm(x) * np.linalg.norm(y) + 1e-9))

    for ends, begins in gaps:
        # The first of it is the recorder's and the player's own, and the least that tells one sound from another is a sixth of a second.
        after = begins + 3
        long = last - after
        if long < 16:
            continue
        for at in range(first, min(first + BEGINNING_SECONDS * 100, ends - long)):
            # A second of it first: all of it at every place takes minutes in a long song.
            if alike(after, at, min(long, 100)) >= ALIKE and alike(after, at, long) >= ALIKE:
                return ends * seconds
    return min(last * seconds, samples.size / rate)


def tuning(spectrogram: "Any", rate: int, bins: int) -> float:
    """How far beside A = 440 a song is tuned, in parts of one of `bins` to the octave, as librosa finds it by itself.

    By itself it looks at the whole song at once, and in one of four minutes
    that was the most memory of the whole answer (1 GB with all the rest): here
    it is read in pieces. capabilities/beats.py asks for it too.
    """
    import librosa
    import numpy as np

    pitches, heights = [], []
    for first in range(0, spectrogram.shape[1], 1024):
        pitch, height = librosa.piptrack(S=spectrogram[:, first : first + 1024], sr=rate)
        pitches.append(pitch[pitch > 0])
        heights.append(height[pitch > 0])
    pitch, height = np.concatenate(pitches), np.concatenate(heights)
    if pitch.size == 0:
        return 0.0
    return float(librosa.pitch_tuning(pitch[height >= np.median(height)], bins_per_octave=bins))


def _in_step(samples: "Any", rate: int, stops: float, leaves: float, takes: float, beat: float) -> float:
    """`takes`, to 3 ms: the place where the sound rises round it as it does round `leaves`.

    A person plays beside the beat, and the tracker of before 2026-12-29 knew it
    to 23 ms: from one to another it was up to 57 ms more or less than whole
    beats, and a join that far beside the beat is heard.
    """
    import librosa
    import numpy as np

    step = rate // 344
    before, after = min(2 * beat, takes), min(4 * beat, stops - leaves)
    if before + after < beat:
        return takes
    padded = np.pad(samples, rate)

    def rises(at: float, more: float) -> "Any":
        """From two beats before a place to four after it. A tenth of a second more is read on both sides: where the sound is cut, that is a rise too."""
        a, b = int((at - before - more + 0.9) * rate), int((at + after + more + 1.1) * rate)
        edge = rate // 10 // step
        return librosa.onset.onset_strength(y=padded[a:b], sr=rate, n_fft=512, hop_length=step, n_mels=24)[edge:-edge]

    left, taken = rises(leaves, 0), rises(takes, BESIDE_SECONDS)
    parts = [taken[i : i + left.size] for i in range(taken.size - left.size + 1)]
    like = [float(left @ part / (np.linalg.norm(left) * np.linalg.norm(part) + 1e-9)) for part in parts]
    best = int(np.argmax(like))
    # Two places with little in common have no such place, and where one is hardly liker than the beat itself it is chance: in soft music all of them are alike.
    here = like[min(int(round(BESIDE_SECONDS * rate / step)), len(like) - 1)]
    return max(0.0, takes - BESIDE_SECONDS + best * step / rate) if like[best] > max(0.5, here + CLEARLY) else takes


def song_loop(samples: "Any", rate: int, beats: list[float], phase: int, stops: float, hits: list[float]) -> tuple[float, float] | None:
    """From where to where the song is played over and over, or None.

    `phase`: the first beat that begins a bar. `hits`: when the sound of each
    drop comes in; a beat it comes in the middle of is still the quiet before it.

    Whole bars, so that the count goes on; not back to a quiet opening, or a
    voice would lose the music under it each time round; and of all those the
    one whose two ends sound alike, for there the ear goes on without a stop.
    """
    import librosa
    import numpy as np

    last = sum(1 for beat in beats if beat <= stops + 0.02)
    if last < 9:
        return None
    hop = 512
    frames = [int(round(beat * rate / hop)) for beat in beats[:last]]
    heard = np.abs(librosa.stft(samples, n_fft=2048, hop_length=hop)) ** 2
    mel = librosa.power_to_db(librosa.feature.melspectrogram(S=heard, sr=rate, n_mels=48), top_db=60)
    chroma = librosa.feature.chroma_stft(S=heard, sr=rate, tuning=tuning(heard, rate, 12))
    del heard

    def by_beat(curve: "Any") -> "Any":
        """One column a beat, from each beat to the next that is heard whole."""
        parts = [curve[:, a : max(a + 1, b)].mean(axis=1) for a, b in zip(frames[:-1], frames[1:])]
        table = np.stack(parts, axis=1)
        table = table - table.mean(axis=0, keepdims=True)
        return table / (np.linalg.norm(table, axis=0, keepdims=True) + 1e-9)

    sound, notes = by_beat(mel), by_beat(chroma)
    level = np.array([float(np.sqrt(np.mean(np.square(samples[int(a * rate) : int(b * rate)]))) if b > a else 0.0) for a, b in zip(beats[: last - 1], beats[1:last])])
    # Where it is up: from the first beat that begins a bar in which no beat is quiet beside most of the song, to the end of the last such bar.
    bars = np.array([level[i : i + 4].min() for i in range(level.size - 3)])
    loud = np.flatnonzero(bars >= UP * np.median(level))
    up, down = (int(loud[0]), int(loud[-1]) + 4) if loud.size else (0, last - 1)
    # It is not left before its last third, nor after it has begun to fade: it would come in again out of nothing.
    least = max(8, last * 2 // 3)
    ends = down if down >= least else last - 1

    def alike(leaves: int, takes: int) -> float:
        """A bar before the two places and a bar after them, beat beside beat."""
        pairs = [(leaves + d, takes + d) for d in range(-4, 4) if takes + d >= 0 and leaves + d < last - 1]
        # From the first beat to the last nothing stands beside them.
        return float(np.mean([0.5 * sound[:, a] @ sound[:, b] + 0.5 * notes[:, a] @ notes[:, b] for a, b in pairs])) if pairs else -1.0

    best: tuple[float, int, int] | None = None
    # What is left out of the loud of it is no more than sixteen beats.
    for leaves in range(max(least, ends - 16), ends + 1):
        for takes in range(leaves - 8, up - 1, -4):
            if any(beats[takes] + 0.05 < hit < beats[takes + 1] for hit in hits):
                continue
            seconds = beats[leaves] - beats[takes]
            # The longer it is the later it is heard for the same: up to half a minute that is worth as much as being alike.
            score = alike(leaves, takes) + 0.3 * min(1.0, seconds / 30) - 0.1 * (stops - beats[leaves]) / max(stops, 1e-6)
            # Two places as good as one another: the one that begins a bar.
            score += 0.03 * ((takes - phase) % 4 == 0)
            if best is None or score > best[0] + 1e-9:
                best = (score, leaves, takes)
    if best is None:
        return None
    leaves, takes = beats[best[1]], beats[best[2]]
    return _in_step(samples, rate, stops, leaves, takes, (beats[last - 1] - beats[0]) / (last - 1)), leaves
