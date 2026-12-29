import { framesToSeconds, type Frames, type ReelPace } from '../timeline'
import { atSpeed, type MusicAnalysis } from './cutPlan'

export type Pace = ReelPace

/** What a piece begins on. `even`: nothing is heard there, but a piece had to end. */
export type PieceOn = 'start' | 'biggest' | 'great' | 'hit' | 'bar' | 'beat' | 'attack' | 'even'

/** One picture of the reel. Frame 0 is the song clip's first frame. */
export interface SongPiece {
  from: Frames
  frames: Frames
  on: PieceOn
  /** How loud the song is under it, 0 to 1. */
  loud: number
  /** Of one that begins on a hit: how strong that is by itself, 0 to 1, and not beside the rest of its song. */
  strength?: number
}

export interface SongPlan {
  pieces: SongPiece[]
  /** Every frame a piece could begin on, for one that has to be cut in two. */
  places: Frames[]
  /** `hits`: the song has no steady beat, and the cuts fall on what comes in. */
  feel: 'beat' | 'hits'
}

export interface PlanPiecesOptions {
  fps: number
  /** How long the song clip is on the timeline. */
  frames: Frames
  pace: Pace
  /** The song clip's own speed. */
  speed: number
  /** The longest stretch any chosen video has without a cut of its own, in seconds: no piece is planned longer. */
  longest?: number
}

/*
 * Where a reel is cut: the cheapest way through its song.
 *
 * Every place a piece could begin on has a price: beat 1 is cheap, a beat with
 * nothing heard on it is not. So has every length, by how far it is from what
 * so loud a part of the song asks for. The way from the first frame to the last
 * that costs the least is the plan, so there is one rule for a song with a beat
 * and for a score without one: there the hits and the attacks are the places.
 */

/** In seconds, and no number of beats: a pace is the same film at 70 beats a minute and at 174. */
interface Lengths {
  /** Where the song is quietest, and where it is loudest. */
  quiet: number
  loud: number
  /** Never shorter, never longer. */
  least: number
  most: number
  /** A picture that comes in on a great hit stays at least so long. */
  stays: number
}

/** Chosen by measuring seven songs, and not yet by an ear. */
export const PACES: Record<Pace, Lengths> = {
  calm: { quiet: 4.2, loud: 2.4, least: 1.5, most: 6, stays: 1.5 },
  normal: { quiet: 2.8, loud: 1.3, least: 0.8, most: 4.5, stays: 0.8 },
  fast: { quiet: 1.8, loud: 0.75, least: 0.45, most: 3, stays: 0.6 }
}

/** Less sure of its beat than this, a song is cut on what comes in. More is no promise that the beat is right. */
const BEAT_SURE = 0.35
/** From here on a small hit beside the beat is no place: a cut there looks like a beat missed. */
const BEAT_PLAIN = 0.5
/** So near to a beat a sound is on it, and so near to each other two places are one. In seconds. */
const ON_BEAT = 0.045
const ONE_PLACE = 0.07

/** What a cut costs on the first beat of a bar, on the middle one of four, on another. */
const BEAT_COSTS = { first: 0.05, middle: 0.15, other: 0.45 }
/** So much more where nothing is heard on it. */
const UNHEARD = 1.2
/** Nothing at all is heard there: dear, but a long silence has to be cut somewhere. */
const NOTHING = 9
const NOTHING_EVERY = 0.25
/** So much more beside a beat, where there is one. */
const BESIDE = 5
/** A sound fainter than this is no place. */
const FAINT = 0.15
/** A cut on the strongest hit gives this back. */
const HIT = 0.5
/** So many beats without one are a hole: the opening of a song, its end, a break in it. */
const HOLE_BEATS = 1.5

/** A big hit: so much of the song's strongest, or so much of it after so long a quiet. */
const BIG = 0.75
const BIG_FROM_QUIET = 0.5
const QUIET_MS = 500
/** A great hit: a big one, one for each eight seconds, not at the song's two ends, and no faint one. */
const GREAT_APART = 8
const GREAT_AFTER = 2
const GREAT_BEFORE_END = 1.5
const GREAT_LEAST = 0.3
/** What it costs to play past one. */
const GREAT_PASSED = 30
/** The piece that ends on one is so much longer, and may be so much over the longest: the breath before it. */
const BREATH = 1.5
const BREATH_MOST = 1.35
/** The first piece takes no breath, and is not longer than this over a quiet place's length: it is what is seen first. */
const FIRST_MOST = 1.1

/** Lengths nearer than this share are the same to the eye. Two side by side cost a little. */
const SAME = 0.1
const SAME_AGAIN = 0.35
/** What a length costs that is not the wanted one. */
const OFF_LENGTH = 3
/** The last piece is so much over the shortest at least. */
const LAST_LEAST = 1.2
/** The longest there may be holds two of the shortest, and a little. */
const HALVES = 2.1
/** A cut is on the frame its sound falls in, so the picture is there first, by less than a frame. What falls in the last tenth of a frame is on the next one. */
const EARLY = 0.1

interface Place {
  /** Seconds from the song clip's first frame, as all here. */
  at: number
  cost: number
  on: Exclude<PieceOn, 'start' | 'biggest' | 'great'>
}

interface Hit {
  at: number
  strength: number
  /** Of the song's strongest, 0 to 1. */
  share: number
  big: boolean
}

interface Limits extends Lengths {
  /** The first piece, and one that ends on a great hit. */
  first: number
  breath: number
  /** The longest moment there is to show: whole frames of it, and seconds. */
  room: Frames
  held: number
}

/** What the prices are reckoned from. */
interface Heard {
  /** The frame a cut at this moment is on. */
  frameOf: (at: number) => Frames
  /** Where the last piece ends: with the clip, or where its song is over long before that. */
  end: number
  /** Where the sound is over. */
  over: number
  hits: Hit[]
  great: Hit[]
  /** How loud it is between two moments, 0 to 1. */
  loud: (from: number, to: number) => number
  limits: Limits
}

/** A way to a place: the stop its last piece begins on, and whether that is the second of one length in a row. */
interface Way {
  from: number
  row: 1 | 2
  cost: number
  before: Way | null
}

/** A reel's pieces under its song: always at least one, from the clip's first frame to its last, without a gap. */
export function planPieces(song: MusicAnalysis, o: PlanPiecesOptions): SongPlan {
  const { fps, frames } = o
  const played = atSpeed(song, o.speed)
  const whole = framesToSeconds(frames, fps)
  // Only where the helper says that the song is over: one that fades is still heard.
  const over = Math.min(whole, (played.stopsMs ?? Infinity) / 1000)
  const limits = limitsOf(o)
  // A silence that is long enough for a picture is not left to the last one: the song is cut to where it stops, and what follows evenly.
  const quiet = whole - over >= limits.quiet
  const end = quiet ? over : whole
  const beats = hasBeat(played) ? played.beats.map((ms) => ms / 1000) : []
  const hits = hitsIn(played, beats)
  const frameOf = (at: number): Frames => (at >= whole ? frames : Math.floor(at * fps + EARLY))
  const heard: Heard = { frameOf, end, over, hits, great: greatOf(hits, end), loud: loudness(played), limits }

  const places = placesIn(played, beats, heard)
  // Pictures so short that they hold one or two beats may be of one length for long, and now and then one ends beside
  // the beat: that costs more than any beat, and less than to play past a great hit.
  const sung = cheapest(places, heard, true) ?? cheapest(placesIn(played, beats, heard, true), heard, false) ?? evenly(0, end, limits)
  const chosen = !quiet ? sung : end < limits.least ? evenly(0, whole, limits) : [...sung, ...evenly(end, whole, limits)]

  const pieces = chosen.map((place, i): SongPiece => {
    const to = chosen[i + 1]?.at ?? whole
    const hit = hits.find((h) => h.at === place.at)
    const great = heard.great.findIndex((h) => h === hit)
    const on = i === 0 ? 'start' : great === 0 ? 'biggest' : great > 0 ? 'great' : place.on
    return {
      from: frameOf(place.at), frames: frameOf(to) - frameOf(place.at), on,
      loud: place.at < over ? heard.loud(place.at, Math.min(to, over)) : 0,
      ...(hit && i > 0 ? { strength: hit.strength } : {})
    }
  })
  const begins = new Set(places.filter((p) => p.on !== 'even').map((p) => frameOf(p.at)))
  return { pieces, places: [...begins].filter((f) => f > 0 && f < frames).sort((a, b) => a - b), feel: beats.length > 0 ? 'beat' : 'hits' }
}

const hasBeat = (song: MusicAnalysis): boolean => song.beats.length > 1 && song.beatIs !== 'none' && (song.sure ?? 1) >= BEAT_SURE

/** The pace's lengths, and nothing asks for more than the longest moment there is to show. */
function limitsOf({ pace, longest = Infinity, fps }: PlanPiecesOptions): Limits {
  const { quiet, loud, least, most, stays } = PACES[pace]
  const room = Math.max(1, Math.floor(longest * fps + 1e-6))
  const held = room / fps
  const half = held / HALVES
  return {
    quiet: Math.min(quiet, held), loud: Math.min(loud, held), least: Math.min(least, half), stays: Math.min(stays, half),
    most, first: quiet * FIRST_MOST, breath: most * BREATH_MOST, room, held
  }
}

function loudness({ loud }: MusicAnalysis): Heard['loud'] {
  if (!loud || loud.of.length === 0) return () => 0.5
  const step = loud.stepMs / 1000
  return (from, to) => {
    const first = Math.floor(from / step)
    const part = loud.of.slice(first, Math.max(first + 1, Math.floor(to / step)))
    return part.length === 0 ? 0 : part.reduce((sum, level) => sum + level, 0) / part.length
  }
}

function hitsIn(song: MusicAnalysis, beats: readonly number[]): Hit[] {
  const strongest = Math.max(0, ...(song.hits ?? []).map((h) => h.strength))
  const beside = (at: number): boolean => beats.length > 0 && (song.sure ?? 1) >= BEAT_PLAIN && beats.every((beat) => Math.abs(beat - at) > ON_BEAT)
  return (song.hits ?? [])
    .map(({ ms, strength, quietMs }): Hit => {
      const share = strongest > 0 ? strength / strongest : 0
      return { at: ms / 1000, strength, share, big: share >= BIG || (quietMs >= QUIET_MS && share >= BIG_FROM_QUIET) }
    })
    .filter((hit) => hit.big || !beside(hit.at))
}

/** The strongest of them first. */
function greatOf(hits: readonly Hit[], end: number): Hit[] {
  const taken: Hit[] = []
  for (const hit of [...hits].sort((a, b) => b.strength - a.strength)) {
    const may = hit.big && hit.strength >= GREAT_LEAST && hit.at >= GREAT_AFTER && hit.at <= end - GREAT_BEFORE_END
    if (may && taken.every((other) => Math.abs(other.at - hit.at) >= GREAT_APART)) taken.push(hit)
  }
  return taken
}

/** From where to where the song has no beat. */
function holesIn(beats: readonly number[], over: number): [from: number, to: number][] {
  if (beats.length === 0) return [[0, over]]
  const gaps = beats.slice(1).map((beat, i) => beat - beats[i]).sort((a, b) => a - b)
  const most = HOLE_BEATS * gaps[gaps.length >> 1] + 1e-6
  return [...beats, over].map((to, i): [number, number] => [beats[i - 1] ?? 0, to]).filter(([from, to]) => to - from > most)
}

/** Every place a piece could begin on: the beats, what is heard in the holes, and the hits. `anywhere`: beside the beats too, where they alone give no way through. */
function placesIn(song: MusicAnalysis, beats: readonly number[], { end, over, hits, limits }: Heard, anywhere = false): Place[] {
  let places: Place[] = []
  const beside = (at: number): Place[] => places.filter((p) => Math.abs(p.at - at) < ONE_PLACE)
  const put = (place: Place): void => {
    const there = beside(place.at)
    // Two that are one: the cheaper.
    if (there.some((p) => p.cost <= place.cost)) return
    if (there.length > 0) places = places.filter((p) => !there.includes(p))
    places.push(place)
  }
  const attacks = (song.attacks ?? []).map(({ ms, strength }) => ({ at: ms / 1000, strength }))

  const firsts = new Set(song.downbeats.map((ms) => ms / 1000))
  const per = song.per ?? 4
  const opens = Math.max(0, beats.findIndex((beat) => firsts.has(beat)))
  beats.forEach((at, i) => {
    const place = (((i - opens) % per) + per) % per
    const strongest = attacks.reduce((most, a) => (Math.abs(a.at - at) < ON_BEAT ? Math.max(most, a.strength) : most), 0)
    const cost = place === 0 ? BEAT_COSTS.first : place === 2 && per === 4 ? BEAT_COSTS.middle : BEAT_COSTS.other
    put({ at, cost: cost + UNHEARD * (1 - strongest), on: place === 0 ? 'bar' : 'beat' })
  })

  const fill = (from: number, to: number, every: number, more: number): void => {
    for (const { at, strength } of attacks) {
      if (strength >= FAINT && at > from + ONE_PLACE && at < to - ONE_PLACE) put({ at, cost: UNHEARD * (1 - strength) + more, on: 'attack' })
    }
    for (let i = Math.floor(from / every + 1e-9) + 1; i * every < to; i++) put({ at: i * every, cost: NOTHING + more, on: 'even' })
  }
  for (const [from, to] of holesIn(beats, over)) fill(from, to, NOTHING_EVERY, 0)
  if (anywhere) fill(0, end, Math.min(NOTHING_EVERY, limits.held / 3), BESIDE)

  // A hit takes the place it is near to: the cut is where it is heard.
  for (const { at, share } of hits) {
    const there = beside(at)
    places = [...places.filter((p) => !there.includes(p)), { at, cost: -HIT * share, on: 'hit' }]
  }
  return places
}

/**
 * The cheapest way through these places, the first frame before them; null
 * where there is none. `uneven`: never three pieces of one length in a row.
 */
function cheapest(places: readonly Place[], { frameOf, end, over, hits, great, loud, limits }: Heard, uneven: boolean): Place[] | null {
  const { least, stays, most, first, breath, room } = limits
  const stops: Place[] = [
    { at: 0, cost: 0, on: 'even' },
    ...places.filter((p) => p.at >= least && p.at <= end - least * LAST_LEAST).sort((a, b) => a.at - b.at),
    { at: end, cost: 0, on: 'even' }
  ]
  const last = stops.length - 1
  const isGreat = stops.map((stop) => great.some((hit) => hit.at === stop.at))
  const silence = end - over
  const on = stops.map((stop) => frameOf(stop.at))

  /** What a piece from here to there costs. Null: there is no such piece. */
  const priceOf = (i: number, j: number): number | null => {
    const [from, to] = [stops[i].at, stops[j].at]
    const long = to - from
    const longest = i === 0 ? first : isGreat[j] ? breath : most
    if (long < (isGreat[i] ? stays : least) || long > longest) return null
    const level = loud(from, Math.min(to, over))
    const wanted = limits.quiet ** (1 - level) * limits.loud ** level * (isGreat[j] && i > 0 ? BREATH : 1)
    // Of the last piece what stands after the song counts for nothing.
    const counts = j === last ? Math.max(long - silence, 0.1) : long
    const passed = hits.filter((hit) => hit.at > from + ONE_PLACE && hit.at < to - ONE_PLACE)
    return OFF_LENGTH * Math.log(counts / wanted) ** 2 + stops[j].cost + passed.reduce((sum, hit) => sum + (great.includes(hit) ? GREAT_PASSED : hit.share ** 2), 0)
  }

  const ways: Way[][] = stops.map(() => [])
  for (let j = 1; j <= last; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const long = stops[j].at - stops[i].at
      if (long > breath || on[j] - on[i] > room) break
      const price = priceOf(i, j)
      if (price === null) continue
      if (i === 0) {
        ways[j].push({ from: 0, row: 1, cost: price, before: null })
        continue
      }
      // One for each row: the dearer may be the only one that can go on.
      const best = new Map<Way['row'], Way>()
      for (const before of ways[i]) {
        const was = stops[i].at - stops[before.from].at
        const same = Math.abs(was - long) < SAME * Math.max(was, long)
        if (same && before.row === 2 && uneven) continue
        const row = same ? 2 : 1
        const cost = before.cost + price + (same ? SAME_AGAIN : 0)
        const now = best.get(row)
        if (!now || cost < now.cost) best.set(row, { from: i, row, cost, before })
      }
      ways[j].push(...best.values())
    }
  }

  let way: Way | null = ways[last].reduce<Way | null>((best, w) => (best && best.cost <= w.cost ? best : w), null)
  if (!way) return null
  const chosen: Place[] = []
  for (; way; way = way.before) chosen.unshift(stops[way.from])
  return chosen
}

/** Nothing in the song tells where: as few pieces as there may be, all of one length. */
function evenly(from: number, to: number, { most, held }: Limits): Place[] {
  const count = Math.max(1, Math.ceil((to - from) / Math.min(most, held) - 1e-9))
  return Array.from({ length: count }, (_, i) => ({ at: from + (i * (to - from)) / count, cost: 0, on: 'even' }))
}
