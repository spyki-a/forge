/**
 * One export as loud as the next.
 *
 * Without this, how loud a video comes out is whatever the source happened to
 * be: a reel cut from a phone recording lands twenty decibels under one cut
 * from a mastered track, and the only way to find out is to watch them back to
 * back. Every platform measures loudness the same way now — integrated LUFS,
 * ITU BS.1770 — so the fix is to hit a number rather than to eyeball a meter.
 */

/** Integrated loudness targets worth offering, loudest first. */
export const LOUDNESS_TARGETS = [
  {
    lufs: -14,
    label: 'Social',
    hint: 'YouTube, Instagram, TikTok and Spotify all normalise to about this'
  },
  { lufs: -16, label: 'Podcast', hint: 'A little quieter, the usual spoken-word target' },
  { lufs: -23, label: 'Broadcast', hint: 'EBU R128, for anything going to television' }
] as const

/** The default for a new project. Absent on a project means OFF. */
export const DEFAULT_LOUDNESS = -14

/**
 * True peak ceiling, in dBFS.
 *
 * A decibel of headroom under full scale. Lossy encoders reconstruct a
 * waveform that can overshoot the samples they were given, so a file mastered
 * to exactly 0 clips once it is AAC — and every one of these goes out as AAC.
 */
export const TRUE_PEAK_CEILING = -1

/** Loudness range. 11 LU is loudnorm's own default and suits music and speech. */
const LOUDNESS_RANGE = 11

/** Targets outside this are not loudness normalisation, they are a volume bug. */
const MIN_TARGET = -40
const MAX_TARGET = -5

export function isLoudnessTarget(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_TARGET &&
    value <= MAX_TARGET
  )
}

/**
 * Where the limiter holds the peaks: 0.7 dB under the ceiling, because AAC
 * puts that much back. Measured on the Mac, a drum loop exported at -14 LUFS:
 * held at -1.3 the file's true peak read -0.4 dBFS and held here it read -0.8;
 * the single pass of `loudnorm` this replaced gave -0.2. The most found, a
 * drum track in a 44.1 kHz file: -0.5, and -0.4 with the single pass.
 */
const LIMIT = TRUE_PEAK_CEILING - 0.7

/** The rate the limiter works at. At 48 kHz it sees the samples and not the wave between them: held at -1, a drum loop's true peak came out at +1.2 dBFS (measured). */
const LIMITER_RATE = 192000

/** `alimiter`'s own two times, written out because the first sets how late its sound comes out. */
const LIMITER_ATTACK_MS = 5
const LIMITER_RELEASE_MS = 50

/** How late: one sample less than the attack (measured with a click), and that much of the end is lost with it. */
const LIMITER_LATE = (LIMITER_RATE * LIMITER_ATTACK_MS) / 1000 - 1

/** What the measuring run read of the finished mix: its loudness in LUFS and its highest true peak in dBFS, -Infinity for none. */
export interface MixReading {
  lufs: number
  peak: number
}

/**
 * The meter the measuring run ends in (plan.ts `RenderPlan.measure`).
 *
 * `ebur128`, not `loudnorm`'s own report. That one hears the last three
 * seconds twice: a six-second mix with two loud seconds and then four 12 dB
 * down read -18.2 LUFS, and it is -16.7. And over an hour of sound it took
 * 105 s where this took 16 (both measured on the Mac). `framelog=verbose`
 * keeps this one's ten lines a second out of what is read. The layout is said
 * again after it for the reason `loudnessFilters` gives.
 */
export const MIX_METER = 'ebur128=peak=true:framelog=verbose,aformat=channel_layouts=stereo'

/*
 * The two lines read, from the summary it prints when the graph closes:
 *
 *   [Parsed_ebur128_5 @ 0x13d704c80] Summary:
 *
 *     Integrated loudness:
 *       I:         -31.2 LUFS
 *       …
 *     True peak:
 *       Peak:        0.6 dBFS
 *
 * The summary and not the per-frame values (`lavfi.r128.…`): those come ten
 * times a second. The 2018 Windows build prints these two the same (read in
 * libavfilter/f_ebur128.c at its commit, f22fcd4), and CI runs it there: an
 * export that fell back to the single pass fails loudness.int.test.ts.
 */
const LOUDNESS_LINE = /^\s*I:\s+(\S+) LUFS\s*$/
const PEAK_LINE = /^\s*Peak:\s+(\S+) dBFS\s*$/

/** The meter's own floor: nothing under it is counted, so a mix that reads this is silent, too quiet, or shorter than its 0.4 s window. */
const TOO_QUIET = -70

/**
 * Reads the measuring run's stderr a line at a time (run.ts `onStderrLine`).
 *
 * A summary is printed for every graph ffmpeg built, and it builds more than
 * one. The first is only to learn what comes out of it, and closes having heard
 * nothing: `I: -70.0 LUFS` (measured). And it builds the graph again when a
 * sound changes part way, from mono to stereo or to another rate (two MP3s
 * joined, an advert put into a podcast), each summary then being of its own
 * stretch. Two loud stretches do not say how loud they are together, so there
 * is no reading of them: the gain worked out from the last one alone put a loud
 * file with a quiet end at -8.3 LUFS for a target of -14 (measured).
 *
 * `null` too when no whole summary was printed, or one whose numbers are not
 * numbers. Only a peak may be none: that is silence, `-inf`, which another C
 * library writes another way (`-1.#J`).
 */
export function mixReader(): { line: (line: string) => void; reading: () => MixReading | null } {
  const summaries: MixReading[] = []
  let lufs: number | null = null
  return {
    line: (line) => {
      const loudness = LOUDNESS_LINE.exec(line)
      if (loudness) {
        lufs = Number(loudness[1])
        return
      }
      const highest = PEAK_LINE.exec(line)
      if (!highest || lufs === null) return
      const peak = Number(highest[1])
      summaries.push({ lufs, peak: Number.isFinite(peak) ? peak : -Infinity })
      lufs = null
    },
    reading: () => {
      if (lufs !== null || summaries.length === 0) return null
      if (summaries.some((s) => !Number.isFinite(s.lufs) || (s.lufs > TOO_QUIET && s.peak === -Infinity))) return null
      const loud = summaries.filter((s) => s.lufs > TOO_QUIET)
      if (loud.length > 1) return null
      return { lufs: loud[0]?.lufs ?? TOO_QUIET, peak: Math.max(...summaries.map((s) => s.peak)) }
    }
  }
}

/**
 * The one gain that takes a mix from what was read to the target, in dB, or
 * null when there was nothing to read: no gain and no limiter then.
 */
export function gainToTarget(target: number, mix: MixReading): number | null {
  if (mix.lufs <= TOO_QUIET || mix.peak === -Infinity) return null
  return target - mix.lufs
}

/**
 * The same for a mix that must come out as it is, only louder: never so much
 * that the limiter has anything to hold. For a film in which only props' sounds
 * are heard (audibility.ts `onlyPropsHeard`).
 */
export function gainUnsquashed(target: number, mix: MixReading): number | null {
  const gain = gainToTarget(target, mix)
  return gain === null ? null : Math.min(gain, LIMIT - mix.peak)
}

/** How far a gain pushes the mix's highest peak past where the limiter holds it, in dB. */
const over = (mix: MixReading, gain: number): number => mix.peak + gain - LIMIT

/** How far from the target a finished export may land, in LU. */
const MISS_ALLOWED = 0.5

/** The most given back ahead of time, in dB, for what the limiter will take of the gain it is given: past this it is not a louder mix, it is a flatter one. */
const MOST_GIVEN_BACK = 3

/**
 * Whether the limiter could leave a mix further under the target than is
 * allowed. It turns nothing down by more than the highest peak is over, so with
 * that small there is nothing to measure again. With it larger the loudness can
 * fall by more than the peaks do: one hit can be what made the whole mix read
 * loud, and a mix 1.9 dB over came out 4.7 LU short (measured).
 */
export function limiterMayMiss(mix: MixReading, gain: number): boolean {
  return over(mix, gain) > MISS_ALLOWED
}

/**
 * The gain put right for what the limiter takes, `limited` being the mix read
 * again with `gain` and the limiter on it.
 *
 * More gain is also more for the limiter to take: what it takes is counted as
 * growing in step with how far the peaks are over, and the gain is solved for
 * that. Measured at -14 through an export: speech at -30 LUFS with peaks at -8
 * lands 0.6 LU short without this and within 0.1 with it. A drum loop whose hits
 * are at the top already stays short whatever it is given (-16.4 LUFS with
 * peaks at -0.4 lands on -14.8): the limiter holds each hit where it is.
 *
 * What was lost is given back whole, however much it is: a decibel more of gain
 * is never more than a decibel louder, so that alone cannot pass the target. Talk
 * at -30 with three loud hits of a tenth of a second in it (a bump on the phone,
 * a clap) lost 5.9 LU to them: with 3 dB given back the file was at -17.6, and so
 * it is at -15.2. Two readings do not say more than that. Talk at -44 with one
 * such hit stays far under (-27.6): the hit is all that the first one heard.
 */
export function gainGivenBack(target: number, mix: MixReading, gain: number, limited: MixReading): number {
  const lost = target - limited.lufs
  if (lost <= 0) return gain
  const peaks = over(mix, gain)
  return gain + Math.max(lost, lost < peaks ? Math.min(MOST_GIVEN_BACK, (lost * peaks) / (peaks - lost)) : MOST_GIVEN_BACK)
}

/**
 * The filters that put the finished mix on target.
 *
 * Returns nothing when normalisation is off or the target is nonsense, so the
 * caller can splice the result in unconditionally and a project without it
 * produces exactly the graph it produced before.
 *
 * `gain` is what the measuring run found (main/render/mixLoudness.ts): ONE
 * gain on the whole mix, then a limiter for the peaks it pushes past the
 * ceiling. This was a single pass of `loudnorm`, which rides its gain up and
 * down as it goes, over what the person had drawn. Measured through an export
 * at -14, 15 seconds of a song lowered by 6, 12 and 20 dB came out 4.9, 6.4
 * and 15.1 lower at the least, and the music after them up to 1.1 dB louder.
 * With one gain they are 5.9, 11.9 and 19.9 lower, and nothing after them moves.
 * Only the limiter brings two stretches closer, where it takes the louder one's
 * peaks: two speakers 10.4 dB apart are 9.5 apart in the file (7.0 before).
 *
 * `null`: there was nothing to measure, so nothing is laid on. Left out: not
 * measured, because the run failed or the plan was built without main, and the
 * single pass is what is left.
 *
 * **`level=disabled` is not optional.** `alimiter` otherwise turns its output
 * up by as much as it holds the peaks down: 1.7 dB on everything here.
 *
 * **Neither is the trim.** It works 5 ms ahead of what it lets out, so its
 * sound comes out that late, and its last 5 ms not at all. The mix is given
 * that much silence to push it out with, and the front comes off, of the sound
 * and of its clock. Only that much of the clock: a film's sound can begin after
 * its picture, and `PTS-STARTPTS` moved one that began 0.5 s in to 0, half a
 * second early (measured).
 *
 * **`aformat` is not optional.** `loudnorm` resamples internally and emits
 * **192 kHz** — measured on this build, every time, whatever went in. Without
 * pinning the rate back, every export's audio would silently be 192 kHz
 * instead of the project's own rate: four times the samples into the AAC
 * encoder, and a file that disagrees with `settings.sampleRate` everywhere
 * else in the app reads it. The limiter's rate is put back the same way.
 *
 * The channel layout has to be pinned in the same breath. `loudnorm` followed
 * by a bare `aresample` fails outright — *"Cannot select channel layout for
 * the link between filters"* — because nothing downstream can work out what
 * came out of it. Every clip is forced to stereo before the mix, so the layout
 * here is never in doubt; saying so costs nothing and turns a class of render
 * failure into an impossibility.
 */
export function loudnessFilters(target: number | undefined, sampleRate: number, gain?: number | null): string[] {
  if (!isLoudnessTarget(target)) return []
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return []
  if (gain === null) return []
  const finished = `aformat=sample_fmts=fltp:sample_rates=${Math.round(sampleRate)}:channel_layouts=stereo`
  if (gain === undefined || !Number.isFinite(gain)) {
    return [`loudnorm=I=${target}:TP=${TRUE_PEAK_CEILING}:LRA=${LOUDNESS_RANGE}`, finished]
  }
  return [
    `volume=${gain.toFixed(2)}dB`,
    `aformat=sample_rates=${LIMITER_RATE}:channel_layouts=stereo`,
    `apad=pad_len=${LIMITER_LATE}`,
    `alimiter=limit=${(10 ** (LIMIT / 20)).toFixed(6)}:attack=${LIMITER_ATTACK_MS}:release=${LIMITER_RELEASE_MS}:level=disabled`,
    `atrim=start_sample=${LIMITER_LATE}`,
    `asetpts=PTS-${LIMITER_LATE}/SR/TB`,
    finished
  ]
}
