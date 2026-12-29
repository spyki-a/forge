import { secondsToFrames } from '../timeline'
import { barSecondsFor } from './caption'

/**
 * Plan where cuts land against a piece of music.
 *
 * The governing findings, from researching actual editing practice:
 *  - Never cut on every beat. At 128 BPM that is 128 cuts a minute, which every
 *    source describes as frantic.
 *  - Cut density should be tempo-INVARIANT. Pick the beat multiple that lands a
 *    shot near the target length, so 174 BPM drum-and-bass does not strobe.
 *  - Roughly 90% of cuts in professional short-form are hard cuts. Cycling
 *    through a transition library is the most recognisable tell of an
 *    auto-generated edit.
 * See docs/AUTOMATION.md §5.
 */

export interface MusicAnalysis {
  bpm: number
  /** Beat times in ms. */
  beats: number[]
  downbeats: number[]
  /** Per-beat energy tier, 0 (quiet) to 3 (peak). */
  tiers: number[]
  /** `ms` is the tracked beat it is put on. `hitMs`: when the sound itself comes in, where that is clear. */
  drops: { ms: number; score: number; hitMs?: number }[]
  buildups: { startMs: number; endMs: number; towardsMs: number }[]
  sections: number[]
  durationMs: number
  /** Where the song is over, when what was read goes on: a phone's recording of a reel ends with the reel's beginning, and a file with silence. */
  stopsMs?: number
  /** From where to where it can be played over and over, on the bar and with both ends alike. */
  loop?: { fromMs: number; toMs: number }
  /**
   * Whether there is a beat to cut on: one speed, more than one, or none, as in
   * a film score. `beats` are given even then, for whoever wants a pulse.
   */
  beatIs?: 'steady' | 'changes' | 'none'
  /** How clearly the beat is heard, 0 to 1. It is no promise that the beat is right. */
  sure?: number
  /** Beats in a bar. */
  per?: 3 | 4
  /** How clearly beat 1 stands out, 0 and up. No promise either. */
  barSure?: number
  /** Where something big comes in. `strength` 0 to 1; `quietMs`: how long it was quiet before. */
  hits?: SongHit[]
  /** Every place where a sound starts, 0 to 1. */
  attacks?: { ms: number; strength: number }[]
  /** How loud the song is, a value each `stepMs`: 0 its own quiet, 1 its own loud. */
  loud?: { stepMs: number; of: number[] }
}

export interface SongHit {
  ms: number
  strength: number
  sharp: boolean
  quietMs: number
}

/**
 * The song as it is heard from a clip that plays it faster or slower: every
 * time of it, and how many beats it has a minute.
 */
export function atSpeed(song: MusicAnalysis, speed: number): MusicAnalysis {
  if (speed === 1 || !(speed > 0)) return song
  const at = (ms: number): number => ms / speed
  return {
    ...song,
    bpm: Math.round(song.bpm * speed * 100) / 100,
    beats: song.beats.map(at),
    downbeats: song.downbeats.map(at),
    drops: song.drops.map((d) => ({ ...d, ms: at(d.ms), ...(d.hitMs === undefined ? {} : { hitMs: at(d.hitMs) }) })),
    buildups: song.buildups.map((b) => ({ ...b, startMs: at(b.startMs), endMs: at(b.endMs), towardsMs: at(b.towardsMs) })),
    sections: song.sections.map(at),
    durationMs: at(song.durationMs),
    ...(song.stopsMs === undefined ? {} : { stopsMs: at(song.stopsMs) }),
    ...(song.loop ? { loop: { fromMs: at(song.loop.fromMs), toMs: at(song.loop.toMs) } } : {}),
    ...(song.hits ? { hits: song.hits.map((h) => ({ ...h, ms: at(h.ms), quietMs: at(h.quietMs) })) } : {}),
    ...(song.attacks ? { attacks: song.attacks.map((a) => ({ ...a, ms: at(a.ms) })) } : {}),
    ...(song.loud ? { loud: { ...song.loud, stepMs: at(song.loud.stepMs) } } : {})
  }
}

/** `opening`: one of the cuts through what a song has before its first beat. */
export type CutReason = 'grid' | 'section' | 'drop' | 'buildup-end' | 'lyric' | 'opening'

/** 1 = soft, 2 = directional, 3 = aggressive. Null means a hard cut. */
export type TransitionTier = 1 | 2 | 3

export interface PlannedCut {
  ms: number
  frame: number
  reason: CutReason
  energyTier: number
  transitionTier: TransitionTier | null
  /**
   * What the cut landed on, when that is a thing worth naming.
   *
   * Only lyrics use it so far: "on the beat" is all there is to say about a
   * grid cut, but "on ‘break’" is the difference between an edit the user can
   * audit and one they have to take on trust.
   */
  label?: string
}

export interface CutPlanOptions {
  fps: number
  /** Shot length to aim for. ~2.2s sits inside the short-form norm. */
  targetShotSeconds?: number
  /** 0 disables transitions entirely; 1 puts one on every cut. */
  transitionRate?: number
  /**
   * Which cuts may carry a transition.
   *
   * `structural` (the default) reserves them for drops and section changes,
   * which is right for footage. `all` lets ordinary grid cuts have one too —
   * necessary for stills, where nothing else carries continuity across a cut.
   */
  transitionsOn?: 'structural' | 'all'
  /** Beats between cuts, overriding the tempo-derived choice. */
  beatsPerCut?: number
  /**
   * Moments in the VOCAL worth cutting on, from automation/lyrics.ts.
   *
   * A third source beside the grid and the structure, and the one that does not
   * come from the metre: a sung word lands where the singer put it, which is
   * usually a little off the beat, and that displacement is the performance
   * rather than an error to be corrected. They are inserted before the grid is
   * filled in, so a grid cut never lands a few frames from a lyric cut and
   * turns one moment into two.
   */
  lyrics?: { ms: number; punch: number; text: string }[]
  /**
   * How hard a lyric has to land to earn a cut of its own.
   *
   * Every word would be far too many — this is a filter on the punch value, not
   * on the words.
   */
  lyricPunch?: number
}

export const BEAT_MULTIPLES = [1, 2, 4, 8, 16] as const
export const DEFAULT_TARGET_SHOT_SECONDS = 2.2
/** Matches the ~90% hard-cut finding. */
export const DEFAULT_TRANSITION_RATE = 0.1

/**
 * Beats per cut, chosen so shot length lands near the target at any tempo.
 *
 * This is what keeps cut density roughly constant across tempos — a fixed beat
 * multiple gives wildly different pacing at 75 BPM versus 174.
 */
export function chooseBeatsPerCut(
  bpm: number,
  targetSeconds = DEFAULT_TARGET_SHOT_SECONDS
): number {
  if (!Number.isFinite(bpm) || bpm <= 0) return 4
  const beatSeconds = 60 / bpm
  let best: number = BEAT_MULTIPLES[0]
  let bestError = Infinity
  for (const multiple of BEAT_MULTIPLES) {
    const error = Math.abs(multiple * beatSeconds - targetSeconds)
    if (error < bestError) {
      bestError = error
      best = multiple
    }
  }
  return best
}

const inThree = ({ per, downbeats }: MusicAnalysis): boolean => per === 3 && downbeats.length >= 2

/**
 * Bars between two cuts of a song in three, for pictures of about so many
 * seconds. The counts above are made for bars of four, and none of them can be
 * divided by three: rounded, a photo of a waltz stood half as long as one of a
 * march. A slow song in twelve is often read here too, a bar of it a second.
 *
 * The nearest is the one that is the fewest times longer or shorter.
 */
function barsOfThree(bpm: number, seconds: number): number {
  const wanted = seconds / barSecondsFor(bpm, 3)
  const fewer = Math.max(1, Math.floor(wanted))
  return wanted ** 2 > fewer * (fewer + 1) ? fewer + 1 : fewer
}

/** How far apart the cuts on the grid are, in seconds, where a song is neither quiet nor at its peak. */
export function gridStepSeconds(analysis: MusicAnalysis, targetSeconds = DEFAULT_TARGET_SHOT_SECONDS): number {
  const { bpm } = analysis
  if (inThree(analysis)) return barsOfThree(bpm, targetSeconds) * barSecondsFor(bpm, 3)
  return chooseBeatsPerCut(bpm, targetSeconds) * (bpm > 0 ? 60 / bpm : 0.5)
}

/** Energy tier at a moment, from the per-beat tiers. */
export function tierAt(analysis: MusicAnalysis, ms: number): number {
  if (analysis.tiers.length === 0 || analysis.beats.length === 0) return 1
  let index = 0
  for (let i = 0; i < analysis.beats.length; i++) {
    if (analysis.beats[i] > ms) break
    index = i
  }
  return analysis.tiers[Math.min(index, analysis.tiers.length - 1)] ?? 1
}

function nearest(values: number[], ms: number): number | null {
  if (values.length === 0) return null
  let best = values[0]
  for (const value of values) {
    if (Math.abs(value - ms) < Math.abs(best - ms)) best = value
  }
  return best
}

/**
 * Transition intensity for a moment.
 *
 * Aggressive treatments are reserved for drops. Quiet sections get soft ones or
 * nothing — matching intensity to energy is the whole of the craft advice here.
 */
export function transitionTierFor(reason: CutReason, energyTier: number): TransitionTier {
  if (reason === 'drop' || energyTier >= 3) return 3
  if (energyTier >= 2 || reason === 'buildup-end') return 2
  return 1
}

const isStructural = (reason: CutReason): boolean => reason === 'drop' || reason === 'section' || reason === 'buildup-end'

/** A cut on the grid stands no nearer than this to one the song itself asks for, and none so near to the end. */
const GRID_KEEPS_MS = 600
/** A sound fainter than this is nothing to cut on. */
const OPENING_FAINT = 0.15

/**
 * The cuts before the music finds its beat. A song may open on seconds of pads
 * or of nothing, and one picture held through all of it is dead air. So that
 * time is divided too, near the length asked for, on what is heard there; where
 * nothing is, evenly.
 */
function openingCuts(cuts: readonly PlannedCut[], attacks: NonNullable<MusicAnalysis['attacks']>, targetMs: number): number[] {
  const first = cuts.find((c) => c.reason !== 'lyric')?.ms ?? 0
  const edges = [0, ...cuts.filter((c) => c.ms < first).map((c) => c.ms), first]
  return edges.slice(1).flatMap((to, i) => {
    const from = edges[i]
    const count = Math.round((to - from) / targetMs)
    const step = (to - from) / count
    return Array.from({ length: count }, (_, k) => {
      const even = from + k * step
      if (k === 0) return even
      const away = (ms: number): number => Math.abs(ms - even) / step
      const near = attacks.filter((a) => a.strength >= OPENING_FAINT && away(a.ms) <= 0.25)
      return near.sort((a, b) => b.strength - away(b.ms) - (a.strength - away(a.ms)))[0]?.ms ?? even
    })
  })
}

export function planCuts(analysis: MusicAnalysis, options: CutPlanOptions): PlannedCut[] {
  const { fps } = options
  const target = options.targetShotSeconds ?? DEFAULT_TARGET_SHOT_SECONDS
  const transitionRate = options.transitionRate ?? DEFAULT_TRANSITION_RATE
  // Only where these are known is the opening looked at. An answer without them is cut as it always was.
  const { attacks } = analysis

  if (analysis.beats.length < 2) return []

  const baseBeats = options.beatsPerCut ?? chooseBeatsPerCut(analysis.bpm, target)
  const grid = analysis.downbeats.length >= 2 ? analysis.downbeats : analysis.beats
  const beatsPerGridStep = analysis.downbeats.length >= 2 ? (analysis.per ?? 4) : 1
  const bySeconds = options.beatsPerCut === undefined && inThree(analysis)

  /*
   * Structural moments always get a cut: a section change outranks the grid.
   * They are kept by the beat they are on, so that a section or a build-up that
   * ends on the drop is the drop, wherever its sound comes in beside that beat.
   */
  const structural = new Map<number, { reason: CutReason; hitMs?: number }>()
  for (const drop of analysis.drops) structural.set(drop.ms, { reason: 'drop', hitMs: drop.hitMs })
  for (const section of analysis.sections) {
    // A beat or two beside the drop it is the drop, found a second time.
    if (attacks && analysis.drops.some((d) => Math.abs((d.hitMs ?? d.ms) - section) < GRID_KEEPS_MS)) continue
    if (!structural.has(section)) structural.set(section, { reason: 'section' })
  }
  for (const buildup of analysis.buildups) {
    if (!structural.has(buildup.endMs)) structural.set(buildup.endMs, { reason: 'buildup-end' })
  }

  const cuts: PlannedCut[] = []
  const seen = new Set<number>()

  // `beatMs`: the beat it belongs to, where that is not the moment itself.
  const push = (ms: number, reason: CutReason, label?: string, beatMs = ms): void => {
    const rounded = Math.round(ms)
    if (rounded < 0 || rounded > analysis.durationMs) return
    // Nor right before the end: the last picture was gone before it was seen.
    if (attacks && reason !== 'lyric' && rounded > analysis.durationMs - GRID_KEEPS_MS) return
    // Two cuts a few frames apart read as a glitch, not an edit.
    if (cuts.some((c) => Math.abs(c.ms - rounded) < 120)) return
    if (seen.has(rounded)) return
    seen.add(rounded)
    cuts.push({
      ms: rounded,
      frame: secondsToFrames(rounded / 1000, fps),
      reason,
      // Not rounded: in a song that plays faster or slower a beat is a fraction, and what is a hair before it has the energy of the one before.
      energyTier: tierAt(analysis, beatMs),
      transitionTier: null,
      ...(label ? { label } : {})
    })
  }

  for (const [ms, { reason, hitMs }] of structural) {
    // Where the sound of a drop comes in is the drop: a cut a tenth of a second before it is seen to be early.
    if (hitMs !== undefined) {
      push(hitMs, reason, undefined, ms)
      continue
    }
    // Snap structural moments onto the grid so they stay musical.
    const snapped = nearest(grid, ms)
    push(snapped !== null && Math.abs(snapped - ms) < 200 ? snapped : ms, reason)
  }

  /*
   * The vocal, before the grid rather than after it.
   *
   * Order is the whole of it. `push` refuses anything within 120ms of a cut
   * that is already there, so whichever source goes first wins the moment — and
   * a lyric that lost to a grid cut two frames away would have been silently
   * replaced by the mechanical version of itself, which is the exact thing
   * cutting to the lyric is for. Structural moments still outrank it: a drop is
   * a bigger event than a word.
   */
  const lyricFloor = options.lyricPunch ?? 0.7
  for (const lyric of options.lyrics ?? []) {
    if (lyric.punch >= lyricFloor) push(lyric.ms, 'lyric', lyric.text)
  }

  /* Then fill the gaps on the grid, pacing by energy. */
  let index = 0
  while (index < grid.length) {
    const ms = grid[index]
    // A bar line right beside a drop or a section is no cut of its own: the picture between them was gone in half a second.
    if (!cuts.some((c) => isStructural(c.reason) && Math.abs(c.ms - ms) < GRID_KEEPS_MS)) push(ms, 'grid')

    const tier = tierAt(analysis, ms)
    // Denser through peaks, sparser when quiet — every source endorses varying
    // pace with energy rather than holding one rate throughout.
    // The very first picture is not held double for the quiet: it is what is seen first.
    const scale = tier >= 3 ? 0.5 : tier <= 0 && !(attacks && index === 0) ? 2 : 1
    const beats = Math.max(1, Math.round(baseBeats * scale))
    index += bySeconds ? barsOfThree(analysis.bpm, target * scale) : Math.max(1, Math.round(beats / beatsPerGridStep))
  }

  cuts.sort((a, b) => a.ms - b.ms)
  if (attacks) {
    for (const ms of openingCuts(cuts, attacks, target * 1000)) push(ms, 'opening')
    cuts.sort((a, b) => a.ms - b.ms)
  }

  /* Transitions are rare and earned — unless the caller says otherwise. */
  /*
   * A lyric cut is never eligible for a transition, even when the caller asked
   * for transitions on everything.
   *
   * The reason to put an edit on a plosive is the hardness of it — the closure
   * releasing, which is the one thing in a vocal that has a transient in it.
   * Dissolving through that moment spends it. Hard cut or nothing.
   */
  const eligible =
    (options.transitionsOn ?? 'structural') === 'all'
      ? cuts.filter((c) => c.reason !== 'lyric')
      : cuts.filter((c) => isStructural(c.reason))
  // A floor of one keeps a short piece from getting none at all — but never
  // when the caller has explicitly asked for zero.
  const budget =
    transitionRate <= 0
      ? 0
      : Math.max(eligible.length > 0 ? 1 : 0, Math.round(cuts.length * transitionRate))

  // Structural cuts first — a drop outranks a section change.
  const ranked = eligible
    .filter((c) => isStructural(c.reason))
    .sort((a, b) => {
      const weight = (cut: PlannedCut): number =>
        cut.reason === 'drop' ? 3 : cut.reason === 'buildup-end' ? 2 : 1
      return weight(b) - weight(a) || b.energyTier - a.energyTier
    })

  const selected = new Set<PlannedCut>(ranked.slice(0, budget))

  /*
   * Spread whatever budget is left EVENLY rather than by rank.
   *
   * Ranking alone piles every transition into the loudest passage and leaves
   * the quiet one with none — which is backwards for stills, where a quiet
   * stretch of hard cuts is exactly what looks unfinished.
   */
  const remaining = budget - selected.size
  if (remaining > 0) {
    const rest = eligible.filter((c) => !selected.has(c))
    if (rest.length > 0) {
      const step = rest.length / remaining
      for (let i = 0; i < remaining && i < rest.length; i++) {
        selected.add(rest[Math.min(rest.length - 1, Math.floor(i * step))])
      }
    }
  }

  for (const cut of selected) {
    cut.transitionTier = transitionTierFor(cut.reason, cut.energyTier)
  }

  return cuts
}

/**
 * Transition families that suit each intensity tier.
 *
 * Tier is chosen from the music; the family is chosen from the tier; the
 * specific transition is chosen by index. Three small deterministic steps beat
 * one lookup table, and it means the 400-odd mask transitions slot in without
 * anything here knowing they exist.
 */
export const TIER_FAMILIES: Record<TransitionTier, string[]> = {
  1: ['dissolve', 'smooth', 'film', 'light'],
  2: ['slide', 'wipe', 'whip'],
  3: ['zoom', 'glitch', 'whip']
}

/**
 * Pick a transition for a cut from whatever the catalogue holds.
 *
 * Walks tier-appropriate families and varies by index, so consecutive
 * transitions differ even when the tier does not. Falls back down the tiers
 * before giving up, because an install with no glitch masks should still get
 * *something* on a drop.
 */
export function pickTransition(
  tier: TransitionTier,
  index: number,
  available: { id: string; family: string }[]
): string | null {
  if (available.length === 0) return null

  for (let t = tier; t >= 1; t--) {
    const families = TIER_FAMILIES[t as TransitionTier]
    const pool = available.filter((x) => families.includes(x.family))
    if (pool.length > 0) {
      // Stride across families first so two adjacent cuts rarely share one.
      const family = families[index % families.length]
      const inFamily = pool.filter((x) => x.family === family)
      const chosen = inFamily.length > 0 ? inFamily : pool
      return chosen[Math.abs(index * 7) % chosen.length].id
    }
  }
  return available[Math.abs(index) % available.length].id
}

/** Shot lengths a plan produces, for sanity-checking pacing. */
export function shotLengths(cuts: PlannedCut[], durationMs: number): number[] {
  if (cuts.length === 0) return []
  const lengths: number[] = []
  for (let i = 0; i < cuts.length; i++) {
    const end = i + 1 < cuts.length ? cuts[i + 1].ms : durationMs
    lengths.push(end - cuts[i].ms)
  }
  return lengths
}

export function cutsPerMinute(cuts: PlannedCut[], durationMs: number): number {
  if (durationMs <= 0) return 0
  return (cuts.length / durationMs) * 60_000
}
