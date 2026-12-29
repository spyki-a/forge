import { PACES, planPieces, type SongPlan } from '@shared/automation/beatCuts'
import type { MusicAnalysis, SongHit } from '@shared/automation/cutPlan'
import { fillPieces, longestPiece, ownStep, tooShortFor, type FilledReel, type ReelItem } from '@shared/automation/reelMoments'
import type { ReelPace } from '@shared/timeline'

/**
 * Songs and files made up for the tests of a reel with videos, and what a
 * person who watches such a reel would dislike, counted.
 */

/** Chance that is the same on every run. */
export function chance(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface SongAsked {
  seconds: number
  bpm?: number
  /** 0: no steady beat, only what comes in. */
  sure?: number
  seed?: number
  /** The beat begins so late. */
  from?: number
  stopsMs?: number
}

/** A song as the reader tells of it: louder and quieter parts, a sound on most beats, hits, some of them after a quiet. */
export function madeSong({ seconds, bpm = 120, sure = 1, seed = 1, from = 0.2, stopsMs }: SongAsked): MusicAnalysis {
  const next = chance(seed)
  const beats: number[] = []
  for (let at = from; at < seconds; at += 60 / bpm) beats.push(Math.round(at * 1000))
  const parts = Array.from({ length: Math.ceil(seconds / 12) }, () => next())
  const loud = (at: number): number => Math.min(1, Math.max(0, parts[Math.floor(at / 12)] * 0.8 + 0.2 * Math.sin(at * 1.7) + 0.1))
  const onBeat = sure >= 0.35 ? beats.flatMap((ms, i) => (next() < 0.85 ? [{ ms, strength: i % 4 === 0 ? 0.6 + 0.4 * next() : 0.2 + 0.5 * next() }] : [])) : []
  const between = Array.from({ length: Math.floor(seconds * (sure >= 0.35 ? 0.5 : 1.1)) }, () => ({ ms: Math.round(next() * seconds * 1000), strength: 0.15 + 0.7 * next() }))
  const attacks = [...onBeat, ...between].sort((a, b) => a.ms - b.ms).filter((a, i, all) => i === 0 || a.ms - all[i - 1].ms >= 60)
  const hits = attacks.filter(() => next() < 0.08).map((a): SongHit => ({ ms: a.ms, strength: 0.3 + 0.7 * next(), sharp: next() < 0.6, quietMs: next() < 0.3 ? 900 : 0 }))
  return {
    bpm, beats, sure, per: 4, barSure: 1, beatIs: sure < 0.35 ? 'none' : 'steady',
    downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map((ms) => Math.min(3, Math.floor(loud(ms / 1000) * 4))),
    drops: [], buildups: [], sections: [], durationMs: seconds * 1000, attacks, hits,
    loud: { stepMs: 100, of: Array.from({ length: Math.ceil(seconds * 10) }, (_, i) => loud(i / 10)) },
    ...(stopsMs === undefined ? {} : { stopsMs })
  }
}

export interface FileAsked {
  id: string
  /** Of a video, in seconds: where each of its shots ends, the last one with the file. None: a photo. */
  shots?: number[]
  fps?: number
}
export const video = (id: string, ...shots: number[]): FileAsked => ({ id, shots })
export const photo = (id: string): FileAsked => ({ id })
const many = <T,>(count: number, one: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => one(i))
const RATES = [30, 24, 25, 29.97, 50, 60, 23.976, 59.94]

/** What a person may bring. */
export const SETS: Record<string, FileAsked[]> = {
  'ten videos': [video('A', 12), video('B', 8), video('C', 6, 13.5, 20), video('D', 5), video('E', 15), video('F', 9), video('G', 2), video('H', 40), video('I', 5, 10), video('J', 6)],
  'one long take': [video('A', 180)],
  'an edited film of 24 shots': [video('A', ...many(24, (n) => many(n + 1, (k) => 1 + ((k * 7) % 9) / 2).reduce((a, b) => a + b, 0)))],
  'an edited film of shots of 1 to 2.4 s': [video('A', ...many(40, (n) => many(n + 1, (k) => 1 + ((k * 5) % 8) / 5).reduce((a, b) => a + b, 0)))],
  'one video of 5 s': [video('A', 5)],
  'three videos, 14 s together': [video('A', 4), video('B', 6), video('C', 4)],
  'photos between videos': [photo('p'), video('A', 12), photo('q'), video('B', 8), photo('r'), video('C', 30), photo('s')],
  'twenty photos and one video of 6 s': [...many(10, (i) => photo(`p${i}`)), video('A', 6), ...many(10, (i) => photo(`q${i}`))],
  'forty short videos': many(40, (i) => video(`v${i}`, 3 + ((i * 5) % 4))),
  'one take as long as the song': [video('A', 62)],
  'two videos': [video('A', 30), video('B', 45)],
  'twenty clips of 3 s': many(20, (i) => video(`v${i}`, 3)),
  'ten clips of 1.3 s': many(10, (i) => video(`v${i}`, 1.3)),
  'ten clips of 2.8 s': many(10, (i) => video(`v${i}`, 2.8)),
  'one photo and one video of 10 s': [photo('p'), video('A', 10)],
  'one photo and one video of 2 min': [photo('p'), video('A', 120)],
  'one video of 2 min and one photo': [video('A', 120), photo('p')],
  'three photos and one video of 6 s': [photo('p'), video('A', 6), photo('q'), photo('r')],
  'one photo and one clip of 1.3 s': [photo('p'), video('A', 1.3)],
  'a hundred photos and three videos': [...many(100, (i) => photo(`p${i}`)), video('A', 20), video('B', 30), video('C', 15)],
  'sixty photos with five videos in the middle': [...many(30, (i) => photo(`p${i}`)), ...many(5, (i) => video(`v${i}`, 20)), ...many(30, (i) => photo(`q${i}`))],
  'thirty photos and one clip of 1.6 s': [...many(15, (i) => photo(`p${i}`)), video('A', 1.6), ...many(15, (i) => photo(`q${i}`))],
  'one long take among clips of 1.5 s': [...many(8, (i) => video(`v${i}`, 1.5)), video('A', 60), ...many(8, (i) => video(`w${i}`, 1.5))]
}

/** Files nobody thought of: up to thirty, of any length, some of them edited films. */
export function anyFiles(seed: number): FileAsked[] {
  const next = chance(seed)
  const photos = next()
  return many(1 + Math.floor(next() ** 2 * 30), (i) => {
    if (next() < photos * 0.8) return photo(`p${i}`)
    const long = 0.6 * 200 ** (next() ** 1.5)
    const shots: number[] = []
    if (next() < 0.3) for (let at = 0.5 + 5 * next(); at < long - 0.3; at += 0.4 + 6 * next() ** 2) shots.push(at)
    return video(`v${i}`, ...shots, long)
  })
}

/** The files as the store reads them, the videos in every rate there is. */
export const readFiles = (files: readonly FileAsked[], fps: number, turn = 0): ReelItem[] =>
  files.map(({ id, shots, fps: own }, i): ReelItem => {
    if (!shots) return { assetId: id, kind: 'photo', frames: 150, cuts: [] }
    return { assetId: id, kind: 'video', frames: Math.round(shots[shots.length - 1] * fps), cuts: shots.slice(0, -1).map((s) => s * fps), step: ownStep(own ?? RATES[(i + turn) % RATES.length], fps) }
  })

export interface MadeReel {
  files: ReelItem[]
  plan: SongPlan
  reel: FilledReel
  fps: number
  pace: ReelPace
}

export function makeReel(song: MusicAnalysis, files: ReelItem[], fps: number, pace: ReelPace): MadeReel {
  const plan = planPieces(song, { fps, frames: Math.round((song.durationMs / 1000) * fps), pace, speed: 1, longest: longestPiece(files, { fps, pace }) })
  return { files, plan, reel: fillPieces(files, plan, { fps, pace }), fps, pace }
}

/** What a person would dislike in it, in words; nothing for a reel that keeps every rule. */
export function dislikes({ files, plan, reel, fps, pace }: MadeReel): string[] {
  const wrong: string[] = []
  const say = (what: string, at: number | string): void => void wrong.push(`${what} (${at})`)
  const { moments } = reel
  const file = new Map(files.map((f) => [f.assetId, f]))
  const { quiet, most } = PACES[pace]
  const short = new Set(tooShortFor(files, { fps, pace }).files)
  const usable = files.filter((f) => !short.has(f.assetId))
  const songEnds = plan.pieces.reduce((sum, p) => sum + p.frames, 0)

  if (moments.length === 0) return usable.length > 0 ? ['no film'] : []
  let at = 0
  for (const [j, m] of moments.entries()) {
    if (m.from !== at) say('a gap', j)
    at += m.frames
    if (!(m.frames >= 1) || !Number.isInteger(m.frames) || !Number.isInteger(m.inPoint)) say('no whole frames', j)
    if (m.frames / fps > most * 1.35 + 1 / fps + 1e-6) say('a piece too long', j)
    const f = file.get(m.assetId)!
    if (f.kind === 'photo') {
      if (m.inPoint !== 0) say('a photo that begins later', j)
      continue
    }
    const end = m.inPoint + m.frames
    if (m.inPoint < 0 || end > f.frames - 1) say('past the end of the file', j)
    if (m.inPoint % (f.step ?? 1) !== 0) say('between two frames of the file', j)
    // Where no shot has 0.45 s clear of its cuts the video counts as one take: a flicker is not kept apart.
    const edges = [0, ...f.cuts, f.frames]
    const shots = edges.slice(1).some((to, k) => to - edges[k] - 5 > 0.45 * fps) ? f.cuts : []
    if (shots.some((cut) => cut > m.inPoint - 1.99 && cut < end + 1.99)) say('a cut inside a piece', j)
  }
  if (at !== songEnds) say('not as long as the song', at)
  if (moments[0].frames / fps > quiet * 1.1 + 1 / fps + 1e-6) say('a first piece that stands too long', moments[0].frames)

  // Side by side.
  for (const [j, m] of moments.entries()) {
    const before = moments[j - 1]
    if (!before || before.assetId !== m.assetId) continue
    const f = file.get(m.assetId)!
    if (f.kind === 'photo') {
      if (usable.length > 1) say('the same photo twice running', j)
      continue
    }
    const over = Math.min(before.inPoint + before.frames, m.inPoint + m.frames) - Math.max(before.inPoint, m.inPoint)
    if (over > 0 && before.reframed === m.reframed) say('the same moment twice running', j)
    if (over > 0.5 * m.frames && usable.length > 1 && f.frames - f.cuts.length * 4 < 2 * m.frames) say('the same short video twice running', j)
    if (over < 0 && over > -fps * 0.9 && before.reframed === m.reframed && !f.cuts.some((c) => c >= Math.min(before.inPoint, m.inPoint) && c <= Math.max(before.inPoint, m.inPoint))) say('one take that jumps', j)
  }

  // One file in a row for longer than it has to be, where another could stand between: a photo not before six pieces are over.
  const before = (id: string): number => moments.findIndex((m) => m.assetId === id)
  for (let j = 0, long = 0; j < moments.length; j++) {
    const { assetId: id, frames } = moments[j]
    const others = usable.filter((f) => f.assetId !== id && holds(f, frames, fps))
    long = others.length === 0 ? 0 : moments[j - 1]?.assetId === id ? long + 1 : 1
    const own = moments.filter((m) => m.assetId === id).length
    const most = Math.ceil(own / Math.max(1, moments.length - before(id) - own + (moments[moments.length - 1].assetId === id ? 1 : 0))) + 1
    if (long > Math.max(most, others.every((f) => f.kind === 'photo') ? 6 : 0)) say('one file again and again', j)
  }

  // Shown again though there was something new.
  const spans = new Map<string, [number, number][]>()
  for (const [j, m] of moments.entries()) {
    if (m.again || file.get(m.assetId)!.kind === 'photo') continue
    const had = spans.get(m.assetId) ?? []
    if (had.some(([a, b]) => m.inPoint < b && m.inPoint + m.frames > a)) say('a moment shown twice that says it is new', j)
    spans.set(m.assetId, [...had, [m.inPoint, m.inPoint + m.frames]])
  }

  // Who is in it.
  const shown = [...new Set(moments.map((m) => m.assetId))]
  const videos = usable.filter((f) => f.kind === 'video')
  const missing = usable.filter((f) => !shown.includes(f.assetId))
  if (usable.length <= plan.pieces.length) for (const f of missing) say(`a ${f.kind} that is not in the film`, f.assetId)
  else {
    const seen = videos.filter((f) => shown.includes(f.assetId)).length
    if (seen < Math.min(videos.length, Math.floor((plan.pieces.length * 2) / 3))) say('videos that gave way to photos', seen)
    if (shown.length < Math.min(plan.pieces.length, usable.length) * 0.9) say('files left out though there was room', shown.length)
  }
  if (moments.length > 1 && usable.length <= plan.pieces.length) {
    if (moments[0].assetId !== usable[0].assetId && holds(usable[0], moments[0].frames, fps)) say('another file first', moments[0].assetId)
    if (moments[moments.length - 1].assetId !== usable[usable.length - 1].assetId && holds(usable[usable.length - 1], moments[moments.length - 1].frames, fps)) say('another file last', moments[moments.length - 1].assetId)
  }
  // One video in more than half of it, though another has more to show.
  const mean = songEnds / moments.length
  const more = (f: ReelItem): boolean => f.frames - f.cuts.length * 4 - 0.8 * fps - (spans.get(f.assetId) ?? []).reduce((sum, [a, b]) => sum + b - a, 0) > 2.5 * mean && f.cuts.length === 0
  for (const f of videos) {
    const times = moments.filter((m) => m.assetId === f.assetId).length
    if (times > Math.ceil(moments.length / 2) + 1 && videos.some((other) => other !== f && more(other))) say('one video in more than half of the film', f.assetId)
  }
  return wrong
}

/** Whether a file has one stretch so long, a frame and its ends clear of a cut. */
export function holds(f: ReelItem, frames: number, fps: number): boolean {
  if (f.kind === 'photo') return true
  const edges = [0, ...f.cuts, f.frames]
  return edges.slice(1).some((end, i) => end - edges[i] - 0.8 * fps - 4 - (f.step ?? 1) >= frames)
}

/** How many files come before one they were put behind, when each is first shown. */
export function outOfOrder({ files, reel }: MadeReel): number {
  const place = new Map(files.map((f, i) => [f.assetId, i]))
  const first = [...new Set(reel.moments.map((m) => m.assetId))].map((id) => place.get(id)!)
  return first.filter((p, i) => first.slice(0, i).some((q) => q > p)).length
}
