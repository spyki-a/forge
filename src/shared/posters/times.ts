import { readingSeconds } from '../graphics/beats'
import type { PosterPick } from './types'
import { wordsOf } from './words'

/**
 * How long each poster stays, by the length of its line. A song (songTimes.ts)
 * and a voice (voiceTimes.ts) give the same spans, and `lay.ts` asks no more
 * of any of them.
 */
export interface PosterSpan {
  /** In frames of the timeline. */
  start: number
  duration: number
  /** When the big words come, in frames from the poster's first. Absent: `bigAt`. */
  bigAt?: number
  /** How long the song would have it there, when a hand gave it another end: by that the next Build knows it for one. */
  asked?: number
}

/** A line and what its times are worked out from. */
export interface TimedLine {
  line: string
  pick?: Pick<PosterPick, 'seconds'>
  /** The words that come large, after the others. A song does not ask. */
  big?: { from: number; count: number } | null
  /** The words that stand there before the big ones. */
  lead: string
  /** Nothing does, no words and no picture. */
  alone: boolean
}

/** What a hand may set, in seconds. */
export const LEAST_SECONDS = 1
export const MOST_SECONDS = 10

/** The eye finds the poster, reads it, and has a moment more. */
export const FINDS = 0.35
const RESTS = 0.8
export const SHORTEST = 1.5
const LONGEST = 4
/** The last one is what stays: it holds this much longer, unless a hand set its time. */
export const LAST_HOLDS = 1

/** A line's own time, before the last one's second more. */
export const lineSeconds = (line: string): number => Math.min(LONGEST, Math.max(SHORTEST, FINDS + readingSeconds(line) + RESTS))

/** What a hand set for it, or undefined. */
export const handSeconds = (pick: Pick<PosterPick, 'seconds'> | undefined): number | undefined =>
  pick?.seconds === undefined ? undefined : Math.min(MOST_SECONDS, Math.max(LEAST_SECONDS, pick.seconds))

export const secondsOf = (line: string, pick: Pick<PosterPick, 'seconds'> | undefined, last: boolean): number =>
  handSeconds(pick) ?? lineSeconds(line) + (last ? LAST_HOLDS : 0)

/** One poster after the other from `start`, each a whole number of frames. */
export function spansByLength(lines: readonly { line: string; pick?: Pick<PosterPick, 'seconds'> }[], fps: number, start = 0): PosterSpan[] {
  let at = start
  return lines.map(({ line, pick }, i) => {
    const duration = Math.max(1, Math.round(secondsOf(line, pick, i === lines.length - 1) * fps))
    const span = { start: at, duration }
    at += duration
    return span
  })
}

/**
 * When the big words come: once the words before them are read, so later after
 * a longer lead, and never past the middle of the poster. Where nothing stands
 * there before them they come with the poster, or it would be an empty one.
 */
export function bigAt(lead: string, alone: boolean, duration: number, fps: number): number {
  const frames = (n: number): number => Math.round((n * fps) / 30)
  if (alone) return Math.min(frames(3), Math.floor(duration / 3))
  return Math.round(Math.min(duration * 0.45, Math.max(duration * 0.2, frames(8 + 1.5 * wordsOf(lead).length))))
}

/** What follows the big words comes this long after them, and with them when it would then be seen for less than `LEAST_TAIL`. */
const AFTER_BIG = 9
const LEAST_TAIL = 6

/** When what follows the big words comes, from the poster's first frame. `big`: when those do. */
export function tailAt(big: number, duration: number, fps: number): number {
  const frames = (n: number): number => Math.max(1, Math.round((n * fps) / 30))
  return duration - big - frames(AFTER_BIG) >= frames(LEAST_TAIL) ? big + frames(AFTER_BIG) : big
}
