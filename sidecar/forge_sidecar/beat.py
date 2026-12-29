"""Where a song's beats are, its bars, and where something big comes in.

Everything is read from one measure (``Ear``): how much louder each band is in
the 23 ms after a moment than in the 23 ms before it. The two halves are each
other's mirror, so a steady sound gives nothing and the largest value lies on
the moment a sound begins, not half a window beside it. That is what the reader
before this one got wrong: librosa's tracker works in steps of 23 ms and in a
table of speeds, and its beats were up to 77 ms late.

Then, in this order: a speed for each moment (``_speeds``), the beats at that
speed (``_track``), whether that is the beat or two or three halves of it
(``_not_double``, ``_not_three_halves``) and on it or beside it
(``_on_the_beat``), the fewest even stretches the beats make (``_even``), and
what begins a bar (``_bar``).

numpy and scipy only, and both at the top: ``capabilities/beats.py`` imports
this file when a song is asked for and not before, so the helper still starts
on an interpreter that has neither. All times in here are seconds of the
samples given; the caller makes them milliseconds of the part it was asked for.
"""

from __future__ import annotations

import math
from typing import Any, NamedTuple

import numpy as np
from scipy.signal import butter, sosfiltfilt

RATE = 22050
"""The rate the samples come in, ``ANALYSIS_RATE`` of capabilities/beats.py."""

HOP = 110
"""A look every 5 ms."""
STEP = HOP / RATE

HALF = 512
"""The 23 ms on each side of a moment."""

BANDS = 24

SILENCE = 3e-4
"""A file whose largest sample is under this holds nothing."""

SHORTEST_SECONDS = 2
"""Less than this has no speed to find."""

STEADY = 0.35
"""A song whose beat is heard less clearly than this has none. Of 128 made-up songs without a beat two came over it, the most .48."""


def _band_table() -> np.ndarray:
    """Which of the bins of one look belong to which band, 25 Hz to 10.5 kHz."""
    heard = np.fft.rfftfreq(HALF * 2, 1 / RATE)
    edges = np.concatenate([[25], np.geomspace(60, 10500, BANDS)])
    table = np.zeros((heard.size, BANDS))
    for band in range(BANDS):
        inside = (heard >= edges[band]) & (heard < edges[band + 1])
        # A bin is 21.5 Hz wide: the lowest bands are narrower than that, and each takes at least one.
        if not inside.any():
            inside[np.argmin(np.abs(heard - (edges[band] + edges[band + 1]) / 2))] = True
        table[inside, band] = 1
    return table


# Half the numbers' length is enough here, and half the time.
_TABLE = _band_table().astype(np.float32)
_FADE = (np.cos(np.pi * np.arange(HALF) / (2 * HALF)) ** 2).astype(np.float32)
"""Whole at the moment itself, nothing 23 ms from it."""


def _powers(padded: np.ndarray, at: np.ndarray, after: bool) -> np.ndarray:
    """The power of each band in the 23 ms after each sample of `at`, or before it. `padded` has HALF more on both ends."""
    out = np.empty((at.size, BANDS), np.float32)
    fade = _FADE if after else _FADE[::-1]
    looks = np.lib.stride_tricks.sliding_window_view(padded, HALF)
    starts = np.clip(at + (HALF if after else 0), 0, len(looks) - 1)
    # In slices: a song of four minutes is 48,000 looks.
    for first in range(0, at.size, 2048):
        seen = np.fft.rfft(looks[starts[first : first + 2048]] * fade, 2 * HALF, axis=1)
        out[first : first + 2048] = (seen.real**2 + seen.imag**2) @ _TABLE
    return out


class Ear:
    """The song as one curve: how strongly a sound begins, each 5 ms (`curve`, at `times`)."""

    def __init__(self, samples: np.ndarray) -> None:
        self.samples = samples.astype(np.float32)
        self._padded = np.pad(self.samples, (HALF, HALF))
        looks = np.arange(0, samples.size, HOP)
        after = _powers(self._padded, looks, True)
        loud = np.percentile(after.sum(1), 95)
        # What is 40 dB under a band's own loud is nothing, or a hiss would begin as loudly as a drum.
        self._floor = np.maximum(np.percentile(after, 95, axis=0) * 1e-4, loud * 1e-6) + 1e-12
        self.times = looks / RATE
        self.curve = self._rise(after, _powers(self._padded, looks, False))
        self.energy = _summed(self.samples)

    def _rise(self, after: np.ndarray, before: np.ndarray) -> np.ndarray:
        return np.clip(10 * np.log10((after + self._floor) / (before + self._floor)), 0, 24).astype(np.float32).mean(1)

    def at(self, seconds: np.ndarray) -> np.ndarray:
        """The same measure at any moments, not only at the 5 ms steps."""
        moments = np.round(np.asarray(seconds) * RATE).astype(int)
        return self._rise(_powers(self._padded, moments, True), _powers(self._padded, moments, False))

    def level(self, start: np.ndarray, end: np.ndarray) -> np.ndarray:
        """How loud it is between two moments, in dB."""
        return 10 * np.log10(_mean(self.energy, start, end) + 1e-9)


GRAIN = 22
"""The samples of a millisecond. A level is summed up by these: by each sample it took 250 MB in a song of four minutes."""


def _summed(samples: np.ndarray) -> np.ndarray:
    """The power of a sound, summed up from its start, a value each millisecond."""
    grains = samples[: samples.size // GRAIN * GRAIN].reshape(-1, GRAIN)
    return np.concatenate([[0], np.cumsum(np.einsum("ij,ij->i", grains, grains, dtype=np.float64))])


def _mean(summed: np.ndarray, start: np.ndarray, end: np.ndarray) -> np.ndarray:
    """The mean power between two moments of what was summed up."""
    last = summed.size - 1
    a, b = (np.clip(np.round(np.asarray(t) * RATE / GRAIN).astype(int), 0, last) for t in (start, end))
    return (summed[b] - summed[a]) / (np.maximum(b - a, 1) * GRAIN)


def _smooth(values: np.ndarray, long: float) -> np.ndarray:
    n = max(1, int(long)) | 1
    window = np.hanning(n + 2)[1:-1]
    return np.convolve(np.pad(values, n // 2, mode="edge"), window / window.sum(), "valid")


def _pulse(ear: Ear) -> np.ndarray:
    """The curve with its own neighbourhood taken off, and evened out, so that a quiet part counts too."""
    stands_out = np.maximum(0, ear.curve - 1.15 * _smooth(ear.curve, 1 / STEP))
    here = np.sqrt(_smooth(stands_out**2, 6 / STEP))
    whole = np.sqrt((stands_out**2).mean()) + 1e-9
    return stands_out / (here + 0.35 * whole)


def _near(curve: np.ndarray, at: np.ndarray, reach: int) -> np.ndarray:
    """The most of a curve within `reach` steps of 5 ms of each moment."""
    here = np.round(np.asarray(at) / HOP * RATE).astype(int)
    return np.max(np.stack([curve[np.clip(here + d, 0, curve.size - 1)] for d in range(-reach, reach + 1)]), 0)


# ------------------------------------------------------------- the speed

SPEEDS = np.geomspace(40, 480, 720)
"""Beats a minute that are looked at. The fast ones are never the beat, they are what it is divided into."""
WINDOW_SECONDS = 8.0


def _pulls(pulse: np.ndarray, times: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """For windows of 8 s, one a second: how well the attacks in it stand on an even beat, for each speed. 0 to 1."""
    end = times[-1]
    centres = np.arange(min(WINDOW_SECONDS / 2, end / 2), max(end - WINDOW_SECONDS / 2, end / 2) + 1e-6, 1.0)
    # 10 ms is fine enough here.
    pairs = pulse[: pulse.size // 2 * 2].reshape(-1, 2).sum(1)
    long = int(WINDOW_SECONDS / (2 * STEP))
    # One table for every window, counted from the window's own start: how well they stand on a beat does not hang on where
    # one begins to count, and the whole song's table took 280 MB.
    turns = np.exp(-2j * np.pi * np.outer(np.arange(long) * 2 * STEP, SPEEDS / 60))
    pulls = np.zeros((centres.size, SPEEDS.size))
    for row, centre in enumerate(centres):
        first = int(round((centre - WINDOW_SECONDS / 2) / (2 * STEP)))
        a, b = max(first, 0), min(first + long, pairs.size)
        away = (np.arange(a, b) - first + 0.5) * 2 * STEP - WINDOW_SECONDS / 2
        weight = np.cos(np.pi * away / WINDOW_SECONDS) ** 2 * pairs[a:b]
        pulls[row] = np.abs(weight @ turns[a - first : b - first]) / (weight.sum() + 1e-9)
    return centres, pulls


def _speed_scores(pull: np.ndarray) -> np.ndarray:
    """How good each speed of 55 to 215 is as the beat: its own pull, that of its halves and its pairs, and how usual it is."""
    speeds = np.log(SPEEDS)

    def times(k: float) -> np.ndarray:
        return np.interp(speeds + math.log(k), speeds, pull, left=0, right=0)

    score = times(1) + 0.55 * times(2) + 0.3 * times(0.5) + 0.25 * times(4) + 0.15 * np.maximum(times(3), times(1 / 3))
    usual = np.exp(-0.5 * (np.log2(SPEEDS / 122) / 0.62) ** 2)
    score = score * (0.35 + 0.65 * usual)
    score[(SPEEDS < 55) | (SPEEDS > 215)] = 0
    return score


def _speeds(pulls: np.ndarray) -> np.ndarray:
    """The speed in each window: the best way through them all, where a change of speed costs."""
    scores = np.stack([_speed_scores(pull) for pull in pulls])
    kept = np.flatnonzero(scores.max(0) > 0)
    if kept.size == 0:
        return np.full(len(pulls), 120.0)
    scores = scores[:, kept]
    octave = np.log2(SPEEDS[kept])
    cost = np.minimum(6 * np.maximum(0, np.abs(octave[:, None] - octave[None]) - 0.003), 0.45)
    best = scores[0].copy()
    came_from = []
    for score in scores[1:]:
        ways = best[None] - cost
        from_ = ways.argmax(1)
        came_from.append(from_)
        best = ways[np.arange(from_.size), from_] + score
    at = int(best.argmax())
    way = [at]
    for from_ in reversed(came_from):
        at = int(from_[at])
        way.append(at)
    return SPEEDS[kept][way[::-1]]


# ------------------------------------------------------------- the beats


def _track(pulse: np.ndarray, times: np.ndarray, centres: np.ndarray, speed: np.ndarray) -> np.ndarray:
    """The beats at the speed of each moment: the best way through the attacks, where an uneven step costs (Ellis, 2007)."""
    gaps = 60 / np.interp(times, centres, speed) / STEP
    height = _smooth(pulse, 7)
    height = height / (height.std() + 1e-9)
    score = height.copy()
    before = np.full(score.size, -1)
    # In a steady song every step asks for the same row.
    costs: dict[float, np.ndarray] = {}
    for here in range(score.size):
        gap = float(gaps[here])
        far, close = int(1.35 * gap), int(0.74 * gap)
        if here < close:
            continue
        cost = costs.get(gap)
        if cost is None:
            if len(costs) > 64:
                costs.clear()
            cost = costs[gap] = 420 * np.log(np.arange(far, close - 1, -1) / gap) ** 2
        first = max(here - far, 0)
        ways = score[first : here - close + 1] - cost[first - (here - far) :]
        best = int(ways.argmax())
        if ways[best] > 0:
            score[here] = height[here] + ways[best]
            before[here] = first + best
    tail = min(int(1.2 * gaps[-1]), score.size)
    at = score.size - tail + int(score[-tail:].argmax())
    found = [at]
    while before[at] >= 0:
        at = int(before[at])
        found.append(at)
    return times[np.array(found[::-1])]


def _own_attacks(ear: Ear, beats: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Where the attack beside each beat begins, to a millisecond, and how strong it is: 0 where there is none within 30 ms."""
    beside = np.arange(-30, 31) / 1000
    rises = ear.at((beats[:, None] + beside).ravel()).reshape(beats.size, beside.size)
    top = rises.argmax(1)
    return beats + beside[top], np.maximum(0, rises[np.arange(beats.size), top] - np.median(rises, axis=1))


def _stretches(count: np.ndarray, at: np.ndarray, weight: np.ndarray) -> list[tuple[int, int]]:
    """The fewest even stretches the beats make: straight lines through their attacks, each new one at a price."""
    beside, price = 0.012, 22.0

    def summed(values: np.ndarray) -> np.ndarray:
        return np.concatenate([[0], np.cumsum(values)])

    w, x, y = summed(weight), summed(weight * count), summed(weight * at)
    xx, xy, yy = summed(weight * count * count), summed(weight * count * at), summed(weight * at * at)
    best = np.full(count.size + 1, np.inf)
    best[0] = 0
    cut = np.zeros(count.size + 1, int)
    for end in range(1, count.size + 1):
        start = np.arange(end)
        total = np.maximum(w[end] - w[start], 1e-9)
        sx, sy = x[end] - x[start], y[end] - y[start]
        spread_x = np.maximum(xx[end] - xx[start] - sx * sx / total, 1e-9)
        together = xy[end] - xy[start] - sx * sy / total
        left = np.maximum(yy[end] - yy[start] - sy * sy / total - together**2 / spread_x, 0) / beside**2
        # Through a handful of beats a line can always be laid.
        ways = best[start] + left + np.where(end - start < 6, 40.0, 0) + price
        cut[end] = int(ways.argmin())
        best[end] = ways[cut[end]]
    found = []
    end = count.size
    while end > 0:
        found.append((int(cut[end]), end))
        end = int(cut[end])
    return found[::-1]


def _line(count: np.ndarray, at: np.ndarray, weight: np.ndarray) -> tuple[float, float, np.ndarray]:
    """The line through these beats, its start, its gap and what is left over; a beat far beside it counts for little."""
    now = weight
    start = gap = 0.0
    left = np.zeros(count.size)
    for _ in range(6):
        total = np.sum(now)
        middle_x, middle_y = np.sum(now * count) / total, np.sum(now * at) / total
        gap = np.sum(now * (count - middle_x) * (at - middle_y)) / max(np.sum(now * (count - middle_x) ** 2), 1e-12)
        start = middle_y - gap * middle_x
        left = at - (start + gap * count)
        now = weight / (1 + (left / (2 * max(1.5 * np.median(np.abs(left)), 0.003))) ** 2)
    return float(start), float(gap), left


class Stretch(NamedTuple):
    """An even run of beats, `first` to `end` (not in it)."""

    first: int
    end: int
    gap: float
    spread: float
    """How far its attacks lie from its line, the middle one, in seconds."""


def _even(ear: Ear, beats: np.ndarray) -> tuple[np.ndarray, list[Stretch], np.ndarray, np.ndarray]:
    """The beats laid on their lines; the lines; and the attack beside each beat with its weight."""
    at, strong = _own_attacks(ear, beats)
    weight = np.minimum(strong, np.percentile(strong, 80) + 1e-9)
    weight = weight / (weight.max() + 1e-9) + 0.02
    count = np.arange(beats.size, dtype=float)
    laid = beats.copy()
    runs = []
    for first, end in _stretches(count, at, weight):
        start, gap, left = _line(count[first:end], at[first:end], weight[first:end])
        laid[first:end] = start + gap * count[first:end]
        beside = np.abs(left)
        order = np.argsort(beside)
        half = np.cumsum(weight[first:end][order])
        runs.append(Stretch(first, end, gap, float(beside[order][np.searchsorted(half, half[-1] / 2)])))
    return laid, runs, at, weight


def _as_played(pulse: np.ndarray, laid: np.ndarray, runs: list[Stretch], at: np.ndarray, weight: np.ndarray) -> tuple[np.ndarray, list[float]]:
    """The beats, each a little back to its own attack where a person plays, and how far each run stands out.

    A machine is on its line and a person is beside it, and the reading itself
    is out by 3 ms: so the more the attacks spread, the more each beat is its
    own. How far a run stands out: how much is heard on its beats against a
    quarter of a beat beside them, or an eighth, whichever is the emptier.
    """
    played = laid.copy()
    gaps = np.diff(laid)
    stands = []
    for first, end, _gap, _spread in runs:
        part = weight[first:end]
        left = at[first:end] - laid[first:end]
        heard = part > 0.35 * np.median(part[part > 0.1]) if (part > 0.1).any() else np.zeros(end - first, bool)
        beside = 1.48 * float(np.median(np.abs(left[heard]))) if heard.sum() > 3 else 9e-3
        own = max(0.0, 1 - (0.0045 / max(beside, 1e-4)) ** 2)
        kept = 1 / (1 + (left / (3 * max(beside, 0.003))) ** 4)
        played[first:end] = laid[first:end] + own * np.where(heard, kept, 0) * left
        last = min(end, gaps.size)
        empty = 9e9
        if last > first:
            for parts in ((0.25, 0.75), (0.125, 0.375, 0.625, 0.875)):
                empty = min(empty, float(np.mean([_near(pulse, laid[first:last] + gaps[first:last] * p, 2).mean() for p in parts])))
        stands.append(float(_near(pulse, played[first:end], 2).mean() / (empty + 0.15)))
    return played, stands


# ------------------------------------------------------------- the hits


class Levels:
    """The level between two moments of the deep, the middle and the high of the sound, in dB under the loud of the song."""

    WEIGHTS = np.array([1, 1, 0.7]) / 2.7

    def __init__(self, samples: np.ndarray) -> None:
        self._summed = []
        self._loud = []
        long = int(0.35 * RATE / GRAIN)
        for band in ((150, "low"), ([150, 2000], "band"), (2000, "high")):
            sos = butter(2, band[0], btype=band[1], fs=RATE, output="sos")
            summed = _summed(sosfiltfilt(sos, samples))
            powers = np.diff(summed[::long]) / (long * GRAIN) if summed.size > long else [summed[-1] / samples.size]
            self._summed.append(summed)
            self._loud.append(max(np.percentile(powers, 95), 1e-12))

    def __call__(self, part: int, start: np.ndarray, end: np.ndarray) -> np.ndarray:
        # 35 dB under the loud is nothing.
        return 10 * np.log10(_mean(self._summed[part], start, end) / self._loud[part] + 10**-3.5)


LEAST_HIT = 5.0
HITS_APART = 0.28
COMES_SECONDS = 0.35
"""What comes in is looked for so far ahead: that long it has to stay."""
START_SECONDS = 0.1
"""What comes in sooner than this is how a song begins."""

FALLS_DB = 14
"""A hit whose sound falls by this much within .3 s was not the great one yet."""
BACK_DB = 2
"""What comes after it and is less than this under it was."""


def _comes_in(ear: Ear, levels: Levels, steps: np.ndarray, end: np.ndarray) -> np.ndarray:
    """At these steps of 5 ms: how much comes in there until `end`, how loud it is then, and how sharply it begins."""
    now = ear.times[steps]
    came = np.zeros(now.size)
    for part, weight in enumerate(Levels.WEIGHTS):
        after = levels(part, now, end)
        came += weight * np.clip(after - levels(part, now - COMES_SECONDS, now - 0.01), 0, 20) * np.clip(1 + after / 15, 0, 1.2)
    return came * (0.4 + 0.6 * np.clip(ear.curve[steps] / 12, 0, 1))


def _moment(ear: Ear, levels: Levels, about: float) -> tuple[float, bool]:
    """The moment itself, to a millisecond, and whether it is a sharp one.

    A blow is there within 23 ms. Strings and brass take longer: theirs is where they rise the fastest.
    """
    beside = np.arange(-60, 61) / 1000
    rises = ear.at(about + beside)
    top = int(rises.argmax())
    if rises[top] >= 6:
        return float(about + beside[top]), True
    now = about + np.arange(-180, 181, 2) / 1000
    rise = sum(
        weight * np.clip(levels(part, now, now + 0.07) - levels(part, now - 0.07, now), 0, 24)
        for part, weight in enumerate(Levels.WEIGHTS)
    )
    return float(now[int(np.argmax(rise))]), False


def _stays(ear: Ear, at: float) -> float:
    """The hit, or where its sound comes back when it does not stay.

    A song that stops before its great moment often plays one short note first,
    half a beat early: after the silence that is the greater rise of the two,
    and the picture changed on it was 170 ms before the bang.
    """
    first = float(ear.level(at, at + 0.08))
    within = at + np.arange(0.05, 0.3, 0.01)
    levels = ear.level(within, within + 0.03)
    low = int(levels.argmin())
    if levels[low] > first - FALLS_DB:
        return at
    later = np.arange(within[low], at + 0.301, 0.005)
    rises = ear.at(later)
    top = int(rises.argmax())
    back = float(later[top])
    return back if rises[top] >= 6 and float(ear.level(back, back + 0.08)) >= first - BACK_DB else at


def _quiet_before(levels: Levels, at: float) -> float:
    """For how many seconds it was quiet before a hit: ten dB and more under what comes in."""
    before = at - 0.06 - np.arange(0, 6, 0.02)
    before = before[before > 0]
    if before.size == 0:
        return 0.0
    parts = list(enumerate(Levels.WEIGHTS))
    full = max(float(sum(weight * levels(part, at, at + 0.5) for part, weight in parts)), -12)
    level = sum(weight * levels(part, before, before + 0.05) for part, weight in parts)
    if float(np.median(level[:10])) - full >= -8:
        return 0.0
    heard = np.flatnonzero(level > full - 10)
    return 0.06 + 0.02 * float(heard[0] if heard.size else before.size)


def _hits(ear: Ear, levels: Levels) -> list[dict[str, Any]]:
    steps = np.arange(ear.times.size)
    came = _comes_in(ear, levels, steps, ear.times + COMES_SECONDS)
    apart = int(HITS_APART / STEP)
    free = np.ones(came.size, bool)
    found: list[dict[str, Any]] = []
    # Where something was heard to begin: the hits, and the short notes before them.
    seen: list[float] = []
    for step in np.argsort(-came):
        if came[step] < LEAST_HIT:
            break
        if not free[step]:
            continue
        # A blow is seen from the silence before it too. That is no hit: without the blow nothing comes in there.
        now = float(ear.times[step])
        next_ = min((at - 0.01 for at in seen if at - 0.01 > now), default=math.inf)
        if next_ < now + COMES_SECONDS and _comes_in(ear, levels, steps[step : step + 1], np.array([next_]))[0] < LEAST_HIT:
            continue
        free[max(0, step - apart) : step + apart + 1] = False
        first, sharp = _moment(ear, levels, now)
        at = _stays(ear, first)
        seen += [first, at]
        # The strongest comes first, so what is beside one that is there already is its own echo.
        if any(abs(at - hit["at"]) < 0.2 for hit in found):
            continue
        found.append({"at": at, "strength": min(1.0, float(came[step]) / 20), "sharp": sharp, "quiet": _quiet_before(levels, first)})
    # What the file begins with is no hit: there is no moment before it to come in from, and it says nothing of the bars.
    return sorted((hit for hit in found if hit["at"] > START_SECONDS), key=lambda hit: hit["at"])


# ------------------------------------------------------------- which speed, and beat 1


def _deep(ear: Ear) -> np.ndarray:
    """The deep of the sound, summed up."""
    sos = butter(3, 160, fs=RATE, output="sos")
    return _summed(sosfiltfilt(sos, ear.samples))


def _cues(ear: Ear, deep: np.ndarray, beats: np.ndarray, hits: list[dict[str, Any]]) -> list[tuple[float, np.ndarray]]:
    """What a beat that begins a bar has more of than the others, each with its weight."""
    gap = float(np.median(np.diff(beats)))
    short = min(0.1, gap / 3)

    def db(power: np.ndarray) -> np.ndarray:
        return 10 * np.log10(power)

    floor_deep = np.percentile(_mean(deep, beats, beats + short), 90) * 1e-2 + 1e-12
    floor = np.percentile(_mean(ear.energy, beats, beats + gap), 90) * 1e-3 + 1e-12

    # The notes of each beat, and how unlike the two beats after it are to the two before it.
    long = 4096
    padded = np.pad(ear.samples, (0, long))
    starts = np.clip(((beats + 0.04) * RATE).astype(int), 0, ear.samples.size)
    heard = np.fft.rfftfreq(long, 1 / RATE)
    tones = (heard > 60) & (heard < 2000)
    note = np.round(12 * np.log2(heard[tones] / 440)).astype(int) % 12
    spectrum = np.concatenate([
        np.abs(np.fft.rfft(padded[part[:, None] + np.arange(long)[None]] * np.hanning(long), axis=1))[:, tones].astype(np.float32)
        for part in np.array_split(starts, starts.size // 256 + 1)
    ])
    notes = np.stack([spectrum[:, note == n].sum(1) for n in range(12)], 1)
    notes = notes / (np.linalg.norm(notes, axis=1, keepdims=True) + 1e-9)
    summed = np.concatenate([np.zeros((1, 12)), np.cumsum(notes, 0)])
    n = beats.size
    here = np.arange(n)
    before = summed[here] - summed[np.maximum(here - 2, 0)]
    after = summed[np.minimum(here + 2, n)] - summed[here]
    alike = (before * after).sum(1) / (np.linalg.norm(before, axis=1) * np.linalg.norm(after, axis=1) + 1e-9)
    change = np.where((here >= 2) & (here + 2 <= n), 1 - alike, 0)

    def louder(beats_long: int) -> np.ndarray:
        reach = gap * beats_long
        return np.maximum(0, db((_mean(ear.energy, beats, beats + reach) + floor) / (_mean(ear.energy, beats - reach, beats) + floor)))

    big = np.zeros(n)
    for hit in hits:
        beside = int(np.argmin(np.abs(beats - hit["at"])))
        if abs(beats[beside] - hit["at"]) < 0.06:
            big[beside] = max(big[beside], hit["strength"])
    on = _mean(deep, beats, beats + short) + floor_deep
    return [
        (1.0, db(on / (_mean(deep, beats - short, beats) + floor_deep))),
        (0.5, db(on)),
        (1.0, _near(ear.curve, beats, 3)),
        (1.0, change),
        (0.7, louder(2)),
        (0.5, louder(4)),
        (1.2, big),
    ]


CHANCE = math.sqrt(sum(weight**2 for weight in (1, 0.5, 1, 1, 0.7, 0.5, 1.2)))
"""How far the sum of the cues goes by chance alone."""


def _places(cues: list[tuple[float, np.ndarray]], per: int) -> np.ndarray:
    """For each place in a bar of `per` beats: how far the cues of its beats stand out, in chances."""
    out = np.zeros(per)
    for weight, values in cues:
        spread = values.std()
        if spread > 1e-9:
            out += weight * np.array(
                [(values[p::per].mean() - values.mean()) / spread * math.sqrt(values[p::per].size) for p in range(per)]
            )
    return out


def _bar(cues: list[tuple[float, np.ndarray]]) -> tuple[int, int, float]:
    """The beats in a bar, which of the first ones begins one, and how far that place is before the next."""
    four, three = _places(cues, 4), _places(cues, 3)
    # Three only where it says much more than four does: most songs by far are in four.
    waltz = three.max() > four.max() + 1.5 * CHANCE and three.max() > 3 * CHANCE
    places = three if waltz else four
    order = np.sort(places)[::-1]
    return places.size, int(places.argmax()), float((order[0] - order[1]) / (CHANCE * math.sqrt(2)))


def _not_double(ear: Ear, deep: np.ndarray, pulse: np.ndarray, beats: np.ndarray) -> np.ndarray:
    """The beats, or every second one where the others are no beat."""
    for _ in range(2):
        gaps = np.diff(beats)
        speed = 60 / float(np.median(gaps))
        quarters = np.r_[beats[:-1] + gaps / 4, beats[:-1] + 3 * gaps / 4]
        nothing = _near(pulse, quarters, 5).mean()
        even, odd = (_near(pulse, beats[p::2], 5).mean() - nothing for p in (0, 1))
        weak = min(even, odd) / max(even, odd, 1e-9)
        # Every second beat with hardly a sound of its own is no beat, unless it is a drum so deep that few bands have it.
        drum = _cues(ear, deep, beats, [])[0][1] if beats.size > 8 else np.zeros(beats.size)
        others = drum[1::2] if even >= odd else drum[::2]
        least = 0.31 if speed > 150 else 0.27 if speed > 125 else 0.2 if speed > 105 else 0.12
        if speed / 2 < 54 or (others.size and np.median(others) > 4) or weak >= least:
            break
        beats = beats[(0 if even >= odd else 1) :: 2]
    return beats


MORE_ON_IT = 1.12
"""So much more has to be heard on the slower beat than on the one that was found."""


def _not_three_halves(ear: Ear, pulse: np.ndarray, centres: np.ndarray, speed: np.ndarray, beats: np.ndarray) -> np.ndarray:
    """The beats, or two for every three of them where that is what is played.

    A kick on every beat and a snare on 3/4 and 1 1/2 (most dance music from the
    Caribbean, and a drum in six) pulls as hard at three halves of its speed as
    at its own: 88 beats a minute were read as 132, and one cut in three stood
    on no sound at all. Laid out evenly the wrong beats miss most drums, and the
    right ones meet a kick each time. A straight song read right cannot win by
    this, for every second of the slower beats would stand between two of its
    own. Of 90 made-up songs read right none gave more than 1.06 times as much,
    and of 28 read wrong none less than 1.2.
    """
    found = 60 / float(np.median(np.diff(beats)))
    if found * 2 / 3 < 54:
        return beats

    def heard(laid: np.ndarray, part: float) -> float:
        return float(_near(pulse, laid[:-1] + np.diff(laid) * part, 2).mean())

    laid = _even(ear, beats)[0]
    now = max(heard(laid, 0), heard(laid, 0.5))
    slower = _track(pulse, ear.times, centres, speed * (found / float(np.median(speed)) * 2 / 3))
    if slower.size < 9:
        return beats
    laid = _even(ear, slower)[0]
    thirds = [heard(laid, part) for part in (0, 1 / 3, 2 / 3)]
    best = int(np.argmax(thirds))
    if thirds[best] < MORE_ON_IT * now:
        return beats
    return laid if best == 0 else laid[:-1] + np.diff(laid) * best / 3


BESIDE_THE_BEAT = (1 / 2, 1 / 4, 3 / 4, 1 / 3, 2 / 3)
CLEARLY_THERE = 4 * math.sqrt(2) * 1.5
HEARD_THERE = 1.0
"""The least of the pulse at a place that can be the beat. Beside the drums of a song it is .1 to .7, on them 1.3 and more."""


def _on_the_beat(ear: Ear, deep: np.ndarray, pulse: np.ndarray, beats: np.ndarray) -> np.ndarray:
    """The beats, or that place between them where the deep comes in and the notes change.

    The loudest thing is often beside the beat: a hat between two kicks, a snare
    on the three quarters. It does not become the beat by being loud.
    """
    if beats.size <= 12:
        return beats
    gaps = np.diff(beats)
    now = _near(pulse, beats, 2).mean()
    more = []
    for part in BESIDE_THE_BEAT:
        between = beats[:-1] + gaps * part
        # Without a deep drum the notes alone would put it where nothing is played. Half a beat beside is an everyday mistake,
        # a quarter or a third is a rare one: there it has to be heard half as well as the beats that were found.
        heard = _near(pulse, between, 2).mean()
        if heard < HEARD_THERE or (part != 1 / 2 and heard < 0.5 * now):
            more.append(0.0)
            continue
        cues = _cues(ear, deep, np.sort(np.r_[beats, between]), [])
        on, off = _places([cues[0], cues[1], cues[3]], 2)
        more.append(off - on)
    best = int(np.argmax(more))
    return beats[:-1] + gaps * BESIDE_THE_BEAT[best] if more[best] > CLEARLY_THERE else beats


def _heard_clearly(beats: int, spread: float, stands: float) -> float:
    """How sure an even run of beats is one, 0 to 1: long, its attacks near its line, and far more on it than beside it."""
    return float(np.clip((stands - 2.5) / 2.5, 0, 1) * np.clip((0.013 - spread) / 0.0045, 0, 1) * np.clip((beats - 6) / 10, 0, 1))


# ------------------------------------------------------------- the whole of it


class Song(NamedTuple):
    """What was read, in seconds of the samples given."""

    beats: np.ndarray
    runs: list[Stretch]
    clear: list[float]
    """How sure each run is a beat."""
    per: int
    one: int
    """Which of the first beats begins a bar."""
    bar_sure: float
    hits: list[dict[str, Any]]
    ear: Ear | None

    def part(self, start: float, end: float) -> dict[str, Any]:
        """What of it lies between two moments, in seconds from the first."""
        # A part cut on the beat begins with it, though that was read a hair before the cut.
        inside = np.flatnonzero((self.beats > start - 0.015) & (self.beats < end))
        runs = []
        for run, clear in zip(self.runs, self.clear):
            own = inside[(inside >= run.first) & (inside < run.end)]
            if own.size > 1:
                runs.append((run, clear, own.size, float(self.beats[own[-1]] - self.beats[own[0]])))
        sure, good = 0.0, [run for run in runs if run[1] > 0.25]
        if good:
            whole = max(float(self.beats[inside[-1]] - self.beats[inside[0]]), 1e-9)
            sure = min(1.0, sum(run[3] for run in good) / whole / 0.85)
            sure *= sum(run[1] * run[2] for run in good) / sum(run[2] for run in good)
        gaps = [run[0].gap for run in good]
        if sure < STEADY:
            beat_is = "none"
        else:
            beat_is = "steady" if max(gaps) < 1.02 * min(gaps) else "changes"
        if inside.size < 2:
            speed = 0.0
        else:
            speed = 60 / (runs[0][0].gap if len(runs) == 1 else float(np.median(np.diff(self.beats[inside]))))
        beats = [max(0.0, float(self.beats[i]) - start) for i in inside]
        # Nor is what a part begins with a hit in it: nobody hears what came before.
        hits = [{**hit, "at": hit["at"] - start} for hit in self.hits if start + START_SECONDS < hit["at"] < end]
        return {
            "bpm": speed,
            "beats": beats,
            "ones": [k for k, i in enumerate(inside) if i % self.per == self.one],
            "beatIs": beat_is,
            "sure": sure,
            "per": self.per,
            "barSure": self.bar_sure,
            "hits": hits,
            "attacks": _attacks(self.ear, start, end) if self.ear is not None else [],
        }


NOTHING = Song(np.zeros(0), [], [], 4, 0, 0.0, [], None)


def read(samples: np.ndarray) -> Song:
    """The beats, the bars and the hits of these samples."""
    if samples.size < SHORTEST_SECONDS * RATE or float(np.abs(samples).max()) < SILENCE:
        return NOTHING
    ear = Ear(samples)
    hits = _hits(ear, Levels(samples))
    pulse = _pulse(ear)
    centres, pulls = _pulls(pulse, ear.times)
    speed = _speeds(pulls)
    beats = _track(pulse, ear.times, centres, speed)
    if beats.size < 3:
        return NOTHING._replace(hits=hits, ear=ear)
    deep = _deep(ear)
    beats = _not_double(ear, deep, pulse, beats)
    beats = _on_the_beat(ear, deep, pulse, _not_three_halves(ear, pulse, centres, speed, beats))
    laid, runs, at, weight = _even(ear, beats)
    beats, stands = _as_played(pulse, laid, runs, at, weight)
    clear = [_heard_clearly(run.end - run.first, run.spread, out) for run, out in zip(runs, stands)]
    per, one, bar_sure = _bar(_cues(ear, deep, beats, hits)) if beats.size >= 8 else (4, 0, 0.0)
    return Song(beats, runs, clear, per, one, bar_sure, hits, ear)


def _attacks(ear: Ear, start: float, end: float) -> list[dict[str, float]]:
    """Every place between two moments where a sound begins, at least 60 ms apart, against the strong ones of that part."""
    first, last = np.searchsorted(ear.times, [start, end])
    curve = ear.curve[first:last]
    if curve.size < 3:
        return []
    beside = int(round(0.06 / STEP))
    around = np.lib.stride_tricks.sliding_window_view(np.pad(curve, beside, constant_values=-1), 2 * beside + 1).max(1)
    tops = np.flatnonzero((curve == around) & (curve > np.percentile(curve, 75)))
    # Of two as high as one another the first.
    tops = tops[np.diff(tops, prepend=-beside - 1) > beside] if tops.size else tops
    if tops.size == 0:
        return []
    strong = float(np.percentile(curve[tops], 95))
    return [{"at": float(ear.times[first + top] - start), "strength": min(1.0, float(curve[top]) / strong)} for top in tops]


LOUD_STEP = 0.1


def loudness(samples: np.ndarray) -> list[float]:
    """How loud it is each tenth of a second, over .4 s: 0 its own quiet, 1 its own loud, and at least 6 dB between the two."""
    summed = _summed(samples)
    now = np.arange(0, samples.size / RATE, LOUD_STEP)
    if now.size == 0:
        return []
    power = _mean(summed, np.maximum(now - 0.2, 0), np.minimum(now + 0.2, samples.size / RATE))
    # Silence is 60 dB under the loudest and no deeper, or one rest would make all the rest of a song loud.
    level = 10 * np.log10(power + power.max() * 1e-6 + 1e-20)
    quiet, loud = np.percentile(level, [10, 95])
    return [float(value) for value in np.clip((level - quiet) / max(loud - quiet, 6), 0, 1)]
