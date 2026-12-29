import { NOT_A_LOCAL_FILE, isLocalAbsolutePath } from './localPath'
import type { Word } from './transcript'

/**
 * How loud the sound of a file is, from hundredth to hundredth of a second,
 * and where in it nobody speaks. The levels are read in main (main/levels.ts),
 * and everything that is concluded from them is here.
 *
 * The words' own times do not show the pauses: the transcriber lets one last
 * until the next begins. In a talk of 96 s they gave 10 of .7 s and more, 11 s
 * in all, and the sound itself 23, 28 s in all. So the sound is listened to,
 * and a word's time is only what holds a cut back.
 */
export const LEVELS_CHANNELS = {
  /** LevelsRequest → Uint8Array, a level each hundredth (`levelMeter`); empty for a file without sound. Rejects with `Cancelled` after its stop. */
  read: 'levels:read',
  /** { id } → nothing. */
  cancel: 'levels:cancel'
} as const

export interface LevelsRequest {
  id: string
  path: string
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 100

/** Checked where it crosses into main. No refusal repeats what was sent: it would put a person's file name in the log. */
export function levelsRequest(payload: unknown): LevelsRequest {
  const { id, path } = (payload ?? {}) as { id?: unknown; path?: unknown }
  if (!isId(id)) throw new Error('Reading the levels of a sound expects an id')
  if (typeof path !== 'string') throw new Error('Reading the levels of a sound expects a file')
  if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)
  return { id, path }
}

export function levelsCancelRequest(payload: unknown): string {
  const { id } = (payload ?? {}) as { id?: unknown }
  if (!isId(id)) throw new Error('Stopping the levels of a sound expects its id')
  return id
}

export const LEVELS_A_SECOND = 100

/**
 * The levels of a sound that comes in pieces: each over 20 ms, in half
 * decibels under the loudest there can be. 0 is that, 255 is nothing at all.
 */
export function levelMeter(rate: number): { hear: (samples: Int16Array) => void; levels: () => Uint8Array } {
  const step = rate / LEVELS_A_SECOND
  const steps: number[] = []
  let [sum, n] = [0, 0]
  const next = (): void => {
    steps.push(sum / Math.max(1, n))
    ;[sum, n] = [0, 0]
  }
  return {
    hear(samples) {
      for (const sample of samples) {
        sum += sample * sample
        if (++n >= step) next()
      }
    },
    levels() {
      if (n > 0) next()
      return Uint8Array.from(steps, (power, i) => {
        const mean = (power + (steps[i + 1] ?? power)) / 2 / 32768 ** 2
        return mean <= 0 ? 255 : Math.max(0, Math.min(255, Math.round(-20 * Math.log10(mean))))
      })
    }
  }
}

/** A stretch of a file in which nobody speaks, in seconds. */
export interface Quiet {
  from: number
  to: number
}

/** A pause that is heard as one, in seconds. A shorter one is how people speak. */
export const LONG_PAUSE = 0.7
/** What is left of it after the last word and before the next one, in seconds: the end of the one and the breath before the other are whole. */
export const AFTER_WORD = 0.15
export const BEFORE_WORD = 0.2
/**
 * Quiet is what is hardly louder than the room, in decibels, or in a room that
 * is loud itself nearer to it than to the voice by this share. It was 21 dB
 * under the voice, and of a talk with a second person 18 dB further off 8 s of
 * what that one said were a pause. This near to the room a talk in a quiet one
 * has two pauses fewer of 23, and none of those seconds is lost.
 */
const OVER_ROOM = 8
const NEARER = 0.4
/** Under this nobody hears anything beside a voice, in decibels: a file whose silence was made has a room of nothing at all. */
const UNDER_VOICE = 30
/** With less than this between the voice and the room nobody can tell the one from the other. */
const APART = 9
/** Fewer seconds than this are between two syllables. */
const LEAST = 0.1
/** So long, in seconds, is a click. Whatever is longer is somebody, however quiet, and however little of it was written down. */
const CLICK = 0.06
/** Unless there is more of it than this within half a second on either side: what is said under one's breath comes in pieces as short. */
const CLICKS = 0.1
/** A word that lasts longer, in seconds, is one the transcriber lets last into a silence, or begin in one: it is said at one of its ends. */
const LONGEST_WORD = 0.8
/** So near after a word a click is its own, the t it ends with, and so near before one it is the p it begins with. */
const AFTER_IT = 0.25
const BEFORE_IT = 0.1
/** Under this the transcriber doubted a word (posters/heard.ts). */
const DOUBTED = 0.5

/**
 * Where nobody speaks in a file, by its own voice and its own room. Null where
 * the two cannot be told apart, for there nothing is guessed. Which of these is
 * long is told on the timeline (posters/pauses.ts): a cut may have joined two.
 */
export function quietIn(levels: Uint8Array, words: readonly Pick<Word, 'startMs' | 'endMs' | 'confidence'>[]): Quiet[] | null {
  const at = (seconds: number): number => Math.max(0, Math.min(levels.length, Math.round(seconds * LEVELS_A_SECOND)))
  /** 1 where a word is said. */
  const said = new Uint8Array(levels.length)
  for (const w of words) {
    const [from, to] = [w.startMs / 1000, w.endMs / 1000]
    said.fill(1, at(from), at(Math.min(to, from + LONGEST_WORD)))
    said.fill(1, at(Math.max(from, to - LONGEST_WORD)), at(to))
  }
  /** In decibels under full, as the levels are. */
  const voice = shareOf(levels, 0.9, (i) => said[i] === 1)
  const room = shareOf(levels, 0.05)
  if (voice === null || room === null) return []
  if (voice - room < APART) return null
  const under = Math.max(voice - UNDER_VOICE, room + Math.min(OVER_ROOM, NEARER * (voice - room)))

  const out: Quiet[] = []
  /** The quiet runs that are one stretch so far. */
  let runs: { from: number; to: number }[] = []
  const settle = (): void => {
    const near = (run: { from: number; to: number }, seconds: number): boolean => runs.length > 1 && run.to - run.from < seconds * LEVELS_A_SECOND
    while (runs.length > 0 && runs[0].from > 0 && near(runs[0], AFTER_IT)) runs.shift()
    while (runs.length > 0 && runs[runs.length - 1].to < levels.length && near(runs[runs.length - 1], BEFORE_IT)) runs.pop()
    const [from, to] = [runs[0]?.from ?? 0, runs[runs.length - 1]?.to ?? 0]
    if (to - from >= LEAST * LEVELS_A_SECOND) out.push({ from: from / LEVELS_A_SECOND, to: to / LEVELS_A_SECOND })
    runs = []
  }
  const all: { from: number; to: number; quiet: boolean }[] = []
  levels.forEach((level, i) => {
    const [quiet, now] = [dB(level) < under, all[all.length - 1]]
    if (now?.quiet === quiet) now.to = i + 1
    else all.push({ from: i, to: i + 1, quiet })
  })
  const short = ({ from, to }: { from: number; to: number }): boolean => to - from <= CLICK * LEVELS_A_SECOND
  /** How much of all before each hundredth is in sounds as short as a click. */
  const clicks = new Uint32Array(levels.length + 1)
  for (const { from, to, quiet } of all) for (let i = from; i < to; i++) clicks[i + 1] = clicks[i] + (!quiet && short({ from, to }) ? 1 : 0)
  for (const one of all) {
    if (one.quiet) runs.push(one)
    else if (!short(one) || clicks[at(one.to / LEVELS_A_SECOND + 0.5)] - clicks[at(one.from / LEVELS_A_SECOND - 0.5)] > CLICKS * LEVELS_A_SECOND) settle()
  }
  settle()
  // A word that was heard clearly and lies whole in the quiet was said quietly. In what is left beside the voice it is the time that is a little out: the words round a pause are.
  return out.filter(({ from, to }) => !words.some(({ startMs, endMs, confidence }) => {
    const [begins, ends] = [startMs / 1000, endMs / 1000]
    return (confidence === null || confidence >= DOUBTED) && begins >= from && ends <= to && begins < to - BEFORE_WORD && ends > from + AFTER_WORD
  }))
}

const dB = (level: number): number => -level / 2
/** The level, in decibels, that this share of the hundredths stay under. */
function shareOf(levels: Uint8Array, share: number, of: (i: number) => boolean = () => true): number | null {
  const count = new Uint32Array(256)
  let all = 0
  levels.forEach((level, i) => {
    if (!of(i)) return
    count[level]++
    all++
  })
  if (all === 0) return null
  let left = all * share
  for (let level = 255; level > 0; level--) {
    left -= count[level]
    if (left <= 0) return dB(level)
  }
  return 0
}

/* ------------------------------------------------- another recording of the same moment */

/** Compared in steps of so many hundredths. */
const STEP = 5
/** Put beside the other by hand a recording is some frames off: so far, in seconds, at the most. */
const OFF = 0.3
/**
 * How alike two of them rise and fall, from -1 to 1. A recorder and a camera
 * further off, with an echo and with a room 8 dB under them, had .77 and more
 * against the talk; songs, other people and the same person at another moment
 * .13 and less; and a song against a talk that was filmed with that song in the
 * room .6 where it was hardly under the voice. Short ones are alike by chance:
 * of 3 s a song had .82 once.
 */
const ALIKE = 0.7
const ALIKE_SHORT = 0.85
/** In seconds. */
const SHORT = 8
export const TOO_SHORT = 3

const coarse = new WeakMap<Uint8Array, Float32Array>()
/** In decibels, a step at a time, and the room as if it were always as loud: what a second recorder hears in a pause is another room. */
function stepsOf(levels: Uint8Array): Float32Array {
  const had = coarse.get(levels)
  if (had) return had
  const [voice, room] = [shareOf(levels, 0.9) ?? 0, shareOf(levels, 0.05) ?? 0]
  const least = room + NEARER * (voice - room)
  const steps = Float32Array.from({ length: Math.floor(levels.length / STEP) }, (_, i) => {
    let sum = 0
    for (let k = i * STEP; k < (i + 1) * STEP; k++) sum += Math.max(least, dB(levels[k]))
    return sum / STEP
  })
  coarse.set(levels, steps)
  return steps
}

/** Whether two files are recordings of the same moment, when a second of the first is so many seconds later in the other: how many it is then exactly, or null. */
export function sameMoment(one: Uint8Array, other: Uint8Array, later: number): number | null {
  const by = Math.round((later * LEVELS_A_SECOND) / STEP)
  const of = asked.get(one) ?? new WeakMap<Uint8Array, Map<number, number | null>>()
  const known = of.get(other) ?? new Map<number, number | null>()
  if (!known.has(by)) known.set(by, moment(one, other, by))
  asked.set(one, of.set(other, known))
  return known.get(by)!
}
/** Each answer is kept: with the pauses cut out an hour and its recorder are 600 pieces each, which all ask the same, and that took 4.4 s after every edit. */
const asked = new WeakMap<Uint8Array, WeakMap<Uint8Array, Map<number, number | null>>>()
function moment(one: Uint8Array, other: Uint8Array, by: number): number | null {
  const [a, b] = [stepsOf(one), stepsOf(other)]
  const second = LEVELS_A_SECOND / STEP
  const off = Math.round(OFF * second)
  let best = { alike: -1, by: 0 }
  for (let at = by - off; at <= by + off; at++) {
    const [from, to] = [Math.max(0, -at), Math.min(a.length, b.length - at)]
    const n = to - from
    if (n < TOO_SHORT * second) continue
    let [sa, sb, aa, bb, ab] = [0, 0, 0, 0, 0]
    for (let i = from; i < to; i++) {
      const [x, y] = [a[i], b[i + at]]
      sa += x
      sb += y
      aa += x * x
      bb += y * y
      ab += x * y
    }
    const [va, vb] = [aa / n - (sa / n) ** 2, bb / n - (sb / n) ** 2]
    const alike = va > 0.01 && vb > 0.01 ? (ab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb) : 0
    if (alike >= (n < SHORT * second ? ALIKE_SHORT : ALIKE) && alike > best.alike) best = { alike, by: at }
  }
  return best.alike < 0 ? null : best.by / second
}
