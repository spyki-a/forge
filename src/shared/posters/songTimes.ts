import { chooseBeatsPerCut, type MusicAnalysis } from '../automation/cutPlan'
import { isMusical, rhythmGrid } from '../director/rhythm'
import { readingSeconds } from '../graphics/beats'
import { clipSpeed } from '../render/speed'
import { framesToSeconds, type Clip, type Frames } from '../timeline'
import { bigAt, FINDS, handSeconds, LAST_HOLDS, LEAST_SECONDS, SHORTEST, type PosterSpan, type TimedLine } from './times'

/**
 * Posters that change on the beats of a song. The cuts are the Director's own
 * (`rhythmGrid`: the beats of the song where its clip stands), a poster is
 * never there for less than its line takes to read, and where the song has no
 * beats, before it and past its end, they go on at the same pace.
 */

/** The cut is what the eye waits for on a beat, so a poster rests less there than one by its length (`times.ts` RESTS), and rounding up to a beat gives most of it back. */
const RESTS_ON_BEAT = 0.5
/** About how long a poster is there when its line does not ask for more, so that short lines cut at one pace. */
const PACE_SECONDS = 2.2
/** How long the big word's zoom takes to look whole: it begins this much before the moment it lands on, where it is a twentieth too large, and a frame later a fiftieth. */
export const LANDS_SECONDS = 0.15
/** The big word lands no sooner than this after the cut, and stays at least so long. */
const BIG_AFTER = 0.4
const BIG_HOLDS = 0.7
/** A drop this many beats beside a cut takes it. */
const DROP_NEAR = 2

export interface SongBeats {
  fps: number
  /** The frame each beat is on, first to last. */
  at: readonly Frames[]
  /** From one beat to the next, in frames, where the song has none. */
  step: number
  /** Which beats are strong, the even ones or the odd ones by their place in `at`: a cut falls on those. */
  strong: 0 | 1
  /** The drops, by their place in `at`. */
  drops: readonly number[]
}

/**
 * The beats of a song where its clip stands, plays and how fast; null where
 * there are none to cut on. `analysis` is of the file from `fromMs` on.
 */
export function beatsUnder(clip: Pick<Clip, 'start' | 'inPoint' | 'duration' | 'speed'>, analysis: MusicAnalysis | null, fps: number, fromMs = 0): SongBeats | null {
  if (!isMusical(analysis)) return null
  const speed = clipSpeed(clip)
  const seconds = framesToSeconds(clip.duration, fps)
  const opens = framesToSeconds(clip.inPoint, fps) * 1000
  /** Moments of the file, in ms after the clip begins. */
  const heard = (times: readonly number[]): number[] =>
    times.filter(Number.isFinite).map((ms) => (ms + fromMs - opens) / speed).filter((ms) => ms > 0 && ms <= seconds * 1000).sort((a, b) => a - b)
  const own = heard(analysis.beats)
  if (own.length < 2) return null

  const gaps = own.slice(1).map((ms, i) => ms - own[i])
  const middle = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]
  // Each is off by up to 23 ms, the tracker's own step, and their mean is not.
  const even = gaps.filter((gap) => Math.abs(gap - middle) <= middle / 4)
  const step = even.reduce((a, b) => a + b, 0) / even.length
  if (!(step > 100)) return null
  // A break the tracker heard nothing in: a poster would wait for its end.
  const beats = own.flatMap((ms, i) => {
    const missing = i === 0 ? 0 : Math.round(gaps[i - 1] / step) - 1
    return [...Array.from({ length: Math.max(0, missing) }, (_, k) => own[i - 1] + ((k + 1) * gaps[i - 1]) / (missing + 1)), ms]
  })

  const played: MusicAnalysis = { bpm: 60_000 / step, beats, downbeats: [], tiers: [], drops: heard(analysis.drops.map((d) => d.ms)).map((ms) => ({ ms, score: 1 })), buildups: [], sections: [], durationMs: seconds * 1000 }
  const grid = rhythmGrid(played, { fps, seconds, offsetFrames: clip.start, tempo: played.bpm })
  // The first of them is the song's start, a beat or not: with it the first poster was half as long as the others.
  const at = grid.beats.slice(1)
  if (at.length < 2) return null
  const nearest = (ms: number): number => {
    const frame = clip.start + (ms / 1000) * fps
    return at.reduce((best, beat, i) => (Math.abs(beat - frame) < Math.abs(at[best] - frame) ? i : best), 0)
  }
  const odd = heard(analysis.downbeats).filter((ms) => nearest(ms) % 2 === 1).length
  return {
    fps, at, step: (step / 1000) * fps, strong: odd * 2 > heard(analysis.downbeats).length ? 1 : 0,
    drops: [...grid.structural].flatMap(([frame, { reason }]) => (reason === 'drop' && at.includes(frame) ? [at.indexOf(frame)] : []))
  }
}

/** The frame of a beat by its place, which may lie before the song's first or after its last. */
export function beatFrame({ at, step }: SongBeats, i: number): Frames {
  if (i < 0) return Math.round(at[0] + i * step)
  return i < at.length ? at[i] : Math.round(at[at.length - 1] + (i - at.length + 1) * step)
}

/** The first beat at this frame or after it, by its place. */
export function beatFrom(beats: SongBeats, frame: number): number {
  const { at, step } = beats
  const [first, last] = [at[0], at[at.length - 1]]
  let i = frame <= first ? Math.floor((frame - first) / step) - 1 : frame > last ? at.length - 1 + Math.floor((frame - last) / step) : at.findIndex((beat) => beat >= frame)
  while (beatFrame(beats, i) < frame) i++
  return i
}

/** Whether this frame is on a beat: a hand, another rate and the ear all allow it one frame. */
export function onBeat(beats: SongBeats, frame: number): boolean {
  return beatFrame(beats, beatFrom(beats, frame - 1.5)) <= frame + 1.5
}

/** What a line asks for on a song, in seconds. */
export const songSeconds = (line: string, last: boolean): number => Math.max(SHORTEST, FINDS + readingSeconds(line) + RESTS_ON_BEAT) + (last ? LAST_HOLDS : 0)

/** One poster from `from` on: it ends on a beat, and its big words land on one. */
export function songSpan({ line, pick, lead, alone }: TimedLine, from: Frames, last: boolean, beats: SongBeats): PosterSpan {
  const { fps, step, strong, drops } = beats
  const hand = handSeconds(pick)
  // Half a frame less: a beat is rounded to its frame.
  const reaches = (i: number, seconds: number): boolean => beatFrame(beats, i) - from >= seconds * fps - 0.5
  let to: number
  if (hand !== undefined) {
    const after = beatFrom(beats, from + hand * fps)
    const nearer = from + hand * fps - beatFrame(beats, after - 1) <= beatFrame(beats, after) - from - hand * fps
    to = nearer && reaches(after - 1, LEAST_SECONDS) ? after - 1 : after
  } else {
    const need = songSeconds(line, last)
    const pace = Math.max(2, chooseBeatsPerCut((60 * fps) / step, PACE_SECONDS))
    to = beatFrom(beats, from + Math.max(need * fps - 0.5, (pace - 0.5) * step))
    if ((to - strong) % 2 !== 0) to++
    const drop = drops.find((d) => Math.abs(d - to) <= DROP_NEAR && reaches(d, need))
    if (drop !== undefined && !last) to = drop
  }
  const duration = Math.max(1, beatFrame(beats, to) - from)
  const big = alone ? undefined : bigOnBeat(beats, from, duration, bigAt(lead, false, duration, fps))
  return { start: from, duration, ...(big !== undefined ? { bigAt: big } : {}) }
}

/** The big words land on the beat nearest to when the words before them are read; none where a poster is too short for that. */
function bigOnBeat(beats: SongBeats, from: Frames, duration: Frames, read: Frames): Frames | undefined {
  const { fps } = beats
  const lands = Math.round(LANDS_SECONDS * fps)
  let best: Frames | undefined
  for (let i = beatFrom(beats, from + BIG_AFTER * fps); beatFrame(beats, i) <= from + duration - BIG_HOLDS * fps + 0.5; i++) {
    const at = beatFrame(beats, i) - from - lands
    if (best === undefined || Math.abs(at - read) < Math.abs(best - read)) best = at
  }
  return best
}

/** One poster after the other from `start`, each cut on a beat. */
export function songTimes(lines: readonly TimedLine[], beats: SongBeats, start: Frames): PosterSpan[] {
  let from = start
  return lines.map((line, i) => {
    const span = songSpan(line, from, i === lines.length - 1, beats)
    from += span.duration
    return span
  })
}
