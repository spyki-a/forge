import { bedPieces } from './music'

/**
 * Sync (the clip maker's lane 4, piece 3; the owner's sheet 30: "transcition
 * music sync", and 2026-11-30: the music slides so its beats land on the
 * cuts). Pure arithmetic: no `window`, no clock, no `node:`.
 *
 * The MUSIC is slid, never the cuts: a card's clip is cut on its words, and
 * speech cannot be moved to a beat without cutting a word. So the song's start
 * point under the first card's clip (the first music clip's in point; every
 * repeat starts from the song's start, as music.ts `bedPieces` lays them) is
 * moved by at most ONE BAR, so that the beats fall on the joins as closely as
 * possible: the least total distance from each join's middle frame to the
 * nearest beat of the song at that moment. When two slides fit equally, the
 * one putting more joins on a downbeat wins, then the smaller slide (so the
 * song is moved no more than it has to be).
 *
 * The beats are the AI helper's (`audio.beats`, librosa), in ms of the song,
 * asked for its whole length (so the window starts at the song's start). A
 * join is a frame on the timeline. Where a join falls in the song depends on
 * the slide AND on the repeats (a later repeat starts again from the song's
 * start), so each slide is tried through `bedPieces` itself: the slide the
 * step writes is exactly what was measured.
 */

/** What the helper's analysis gives that the fit reads (ms, from the song's start). */
export interface SongBeats {
  bpm: number
  beats: readonly number[]
  downbeats: readonly number[]
}

/** The beats in a bar when the downbeats do not say (librosa's inferred downbeats are every fourth beat). */
export const BEATS_PER_BAR = 4

export interface BeatFit {
  /** Frames into the song where the first music clip starts: 0 to one bar. */
  slide: number
  /** Each join's distance (ms) to the nearest beat once slid, in the order given. */
  distancesMs: number[]
  /** The farthest of them (ms). */
  worstMs: number
}

/** A bar's length in ms: the downbeats' usual spacing, else four beats at the tempo; null when neither is known. */
export function barMs(beats: SongBeats): number | null {
  const down = [...beats.downbeats].sort((a, b) => a - b)
  if (down.length >= 2) {
    const gaps = down
      .slice(1)
      .map((t, i) => t - down[i])
      .filter((g) => g > 0)
      .sort((a, b) => a - b)
    if (gaps.length > 0) return gaps[Math.floor(gaps.length / 2)]
  }
  if (beats.bpm > 0) return (BEATS_PER_BAR * 60_000) / beats.bpm
  return null
}

/** The nearest of sorted `times` to `t`: its distance, and the time itself. */
function nearest(times: readonly number[], t: number): { distance: number; at: number } {
  let lo = 0
  let hi = times.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] < t) lo = mid + 1
    else hi = mid
  }
  const candidates = [times[lo], times[lo - 1]].filter((x): x is number => x !== undefined)
  let best = { distance: Infinity, at: NaN }
  for (const at of candidates) {
    const distance = Math.abs(at - t)
    if (distance < best.distance) best = { distance, at }
  }
  return best
}

/**
 * The best slide for joins at timeline frames `joins` under a song of
 * `songFrames` laid over [start, end) at `fps`. Null when there is nothing to
 * fit: no beats, no known bar, or no join inside the span.
 */
export function fitBeats(o: { beats: SongBeats; joins: readonly number[]; fps: number; songFrames: number; start: number; end: number }): BeatFit | null {
  const beats = [...o.beats.beats].filter((t) => Number.isFinite(t)).sort((a, b) => a - b)
  const downs = new Set(o.beats.downbeats)
  const bar = barMs(o.beats)
  const joins = o.joins.filter((j) => j >= o.start && j < o.end)
  if (beats.length === 0 || bar === null || joins.length === 0 || !(o.fps > 0) || !(o.songFrames > 0)) return null
  const most = Math.max(0, Math.min(Math.round((bar / 1000) * o.fps), Math.floor(o.songFrames) - 1))
  const frameMs = 1000 / o.fps
  let best: { slide: number; total: number; onDown: number; distancesMs: number[] } | null = null
  for (let slide = 0; slide <= most; slide++) {
    const pieces = bedPieces({ songFrames: o.songFrames, start: o.start, end: o.end, fps: o.fps, slide })
    if (pieces.length === 0) continue
    const distancesMs: number[] = []
    let onDown = 0
    for (const j of joins) {
      // In a repeat's crossfade two pieces sound: the later one, which carries on after it, is the one heard on.
      const piece = [...pieces].reverse().find((p) => p.start <= j && j < p.start + p.duration) ?? pieces[pieces.length - 1]
      const songMs = (piece.inPoint + (j - piece.start)) * frameMs
      const near = nearest(beats, songMs)
      distancesMs.push(near.distance)
      if (downs.has(near.at)) onDown++
    }
    // Compared in whole frames: a difference under a frame is no difference to the eye.
    const total = Math.round(distancesMs.reduce((a, b) => a + b, 0) / frameMs)
    if (!best || total < best.total || (total === best.total && onDown > best.onDown)) best = { slide, total, onDown, distancesMs }
  }
  if (!best) return null
  // To a thousandth of a ms: frames times 1000/fps leave float dust, which is no distance.
  const distancesMs = best.distancesMs.map((d) => Math.round(d * 1000) / 1000)
  return { slide: best.slide, distancesMs, worstMs: Math.max(...distancesMs) }
}
