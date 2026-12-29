import type { Frames, ReelPace } from '../timeline'
import { PACES, type SongPiece, type SongPlan } from './beatCuts'

/**
 * Which picture each piece of a reel shows, and which moment of a video.
 *
 * The song says where a picture begins and how long it stays (beatCuts.ts).
 * Here the person's files go into those pieces: in their order, each of them at
 * least once, a video further on each time it comes back. No piece holds a cut
 * of the video's own, for it would be seen as one that missed the beat, and
 * none shows a moment twice before all there is was shown once.
 */

export interface ReelItem {
  assetId: string
  kind: 'video' | 'photo'
  /** How long a video is, in the film's frames. */
  frames: Frames
  /** Where a video has cuts of its own, in the film's frames. */
  cuts: readonly number[]
  /** A frame of the file begins with every so many frames of the film (`ownStep`). */
  step?: number
}

/** A piece of the song with what it shows. */
export interface ReelMoment extends SongPiece {
  assetId: string
  inPoint: Frames
  /** A picture that would look like the one before it, or that was shown already, is framed another way (reel.ts). */
  reframed: boolean
  /** It was shown already. */
  again: boolean
}

export interface FilledReel {
  moments: ReelMoment[]
  /** How many of them were shown already. */
  again: number
  /** The files that are in the film, in the person's order. */
  used: string[]
  /** The videos that are too short for any piece of this pace. */
  tooShort: string[]
}

export interface FillOptions {
  fps: number
  pace: ReelPace
}

/** Left out at a file's two ends, where a hand is still at the button, as long as so much stays. In seconds. */
const ENDS = 0.4
const ENDS_LEAVE = 2.6
/** Frames of the film between a piece and a cut in the video: the window may show one frame of the file earlier than the export does. */
const CLEAR = 2
/** A video with nothing longer than this between its cuts has no cuts: it is light. */
const ONE_TAKE = PACES.fast.least
/** The longest moment there is holds two of the shortest pieces, and a little. */
const HALVES = 2.1

/**
 * No reel is made of moments shorter than this, in seconds: two pieces in the
 * longest of them would be more than three pictures a second, and that is a
 * flicker. And where a photo can be shown instead, a moment is not so much
 * shorter than the shortest piece of the pace.
 */
const FLICKER = 0.7
const SHORTER = 2 / 3

/** So much of a pace's usual length is still that pace. */
const NEAR_PACE = 0.8
/** A video with so many times as much to show as all the others together is the film, and they stand between its pieces. */
const CARRIES = 3

/** So much dearer it is to show a photo once more than another moment of a video. */
const PHOTO_AGAIN = 6
/** The same photo comes back after so many pieces at the earliest, while there is another picture. */
const PHOTO_APART = 6
/** A video comes back after so many pieces: near enough to be known again. */
const COMES_BACK = 2.4
/** But so many others are shown between, where there are so many: a film of eight files showed the first two by turns for eleven seconds. */
const VIDEO_APART = 3
/** Of more files than pieces the videos come first, for up to so much of the film. */
const VIDEOS_FIRST = 2 / 3
/** Two moments of one take nearer than this look like one that jumped. In seconds. */
const JUMP = 1
/** The furthest apart that starts on the file's own frames may be, in seconds. */
const SELDOM = 0.25
/** The golden share: the moments shown again are spread, and no two in a row are near each other. */
const GOLDEN = 0.618034

/** What each wish weighs beside the place a picture is due at, which is counted in pieces. */
const WISH = { sameAgain: 1e4, ends: 3e3, order: 500, seenBefore: 400, overShare: 300, newFirst: 250, photoSoon: 200, last: 1e3, sameSeen: 191, sameFile: 190, runsLate: 150, videoSoon: 30 }

interface Part {
  from: Frames
  to: Frames
}

interface Item extends ReelItem {
  step: number
  parts: Part[]
  /** The longest piece it can show. */
  holds: number
}

/**
 * Every so many frames of the film a frame of the file begins at the same
 * moment. There, and only there, the window and the export open a video on the
 * same picture: between two frames of the file a player shows the one before,
 * ffmpeg the one after. 1 where the two rates never meet (29.97 in 30), and
 * where they meet too seldom (25 in 24, once a second): too much of a short
 * video would be left out.
 */
export function ownStep(fileFps: number | null, fps: number): number {
  if (!fileFps || !(fps > 0)) return 1
  for (let step = 1; step <= fps * SELDOM; step++) {
    const frames = (step * fileFps) / fps
    if (Math.abs(frames - Math.round(frames)) < 1e-4) return step
  }
  return 1
}

const lengthOf = ({ from, to }: Part): Frames => to - from

/** The stretches of a video a piece can lie in: between its own cuts, and not at the very ends of the file. */
function partsOf({ kind, frames, cuts, step = 1 }: ReelItem, fps: number): Part[] {
  if (kind === 'photo') return []
  const between = (own: readonly number[]): Part[] => {
    const edges = [0, ...own, frames]
    return edges.slice(1).flatMap((end, i) => {
      const [opens, closes] = [i === 0, i === edges.length - 2]
      const long = end - edges[i]
      const spare = Math.max(0, long - ENDS_LEAVE * fps) / (opens && closes ? 2 : 1)
      const off = Math.floor(Math.min(ENDS * fps, spare))
      const from = Math.ceil((Math.ceil(edges[i] - 1e-6) + (opens ? off : CLEAR)) / step) * step
      // The last frame of a file is not always there: its length was rounded.
      const to = Math.floor(end + 1e-6) - (closes ? Math.max(1, off) : CLEAR)
      return to > from ? [{ from, to }] : []
    })
  }
  const inside = [...cuts].filter((cut) => cut > 0 && cut < frames).sort((a, b) => a - b)
  const parts = between(inside)
  return parts.some((part) => lengthOf(part) >= ONE_TAKE * fps) ? parts : between([])
}

const readItem = (item: ReelItem, fps: number): Item => {
  const parts = partsOf(item, fps)
  return { ...item, step: item.step ?? 1, parts, holds: item.kind === 'photo' ? Infinity : Math.max(0, ...parts.map(lengthOf)) }
}

const longestOf = (items: readonly Item[]): number => Math.max(0, ...items.flatMap((item) => (item.kind === 'video' ? [item.holds] : [])))

/** In frames, the shortest piece there may be: the pace's own, or shorter where every video is. And how long a video's longest moment has to be to be in the reel at all. */
function leastOf(items: readonly Item[], { fps, pace }: FillOptions): { least: number; needs: number } {
  const longest = longestOf(items)
  const own = PACES[pace].least * fps
  const carries = Math.max(FLICKER * fps, items.some((item) => item.kind === 'photo') ? own * SHORTER : 0)
  if (longest < carries - 1e-6) return { least: own, needs: carries }
  const least = Math.min(own, longest / HALVES)
  return { least, needs: least }
}

const isShort = (item: Item, needs: number): boolean => item.kind === 'video' && item.holds < needs - 1e-6

/** So much of a video can be shown, in frames, each moment once. */
const showsOf = ({ parts }: Item, needs: number): number => parts.map(lengthOf).filter((long) => long >= needs - 1e-6).reduce((sum, long) => sum + long, 0)

/**
 * The longest piece a reel of these files may ask for, in seconds: as long as
 * two of the videos can hold, for one alone would take turns with itself. That
 * of the longest only where the others are too short for the pace and it is the
 * film: seven clips of two seconds and one of four gave a reel of that one,
 * thirty-nine times running. Nothing where photos carry the reel: a photo holds
 * any piece, and the pace is not given up for the videos between them.
 */
export function longestPiece(items: readonly ReelItem[], o: FillOptions): number | undefined {
  const all = items.map((item) => readItem(item, o.fps))
  const { needs } = leastOf(all, o)
  const held = all.flatMap((item) => (item.kind === 'video' && !isShort(item, needs) ? [{ holds: item.holds, shows: showsOf(item, needs) }] : [])).sort((a, b) => b.holds - a.holds)
  const photos = all.filter((item) => item.kind === 'photo').length
  if (held.length === 0 || (photos >= 3 && photos > all.length - photos)) return undefined
  const { quiet, loud } = PACES[o.pace]
  const [longest, second] = held
  const others = held.slice(1).reduce((sum, { shows }) => sum + shows, 0)
  const alone = !second || (second.holds < NEAR_PACE * Math.sqrt(quiet * loud) * o.fps && longest.shows >= CARRIES * others)
  return (alone ? longest : second).holds / o.fps
}

/** The videos no piece of this pace fits into, and how long a moment of one has to be, in seconds. */
export function tooShortFor(items: readonly ReelItem[], o: FillOptions): { files: string[]; least: number } {
  const all = items.map((item) => readItem(item, o.fps))
  const { needs } = leastOf(all, o)
  return { files: all.filter((item) => isShort(item, needs)).map((item) => item.assetId), least: needs / o.fps }
}

/** How much of the videos can be shown, in seconds, each moment once. */
export function secondsToShow(items: readonly ReelItem[], o: FillOptions): number {
  const all = items.map((item) => readItem(item, o.fps))
  const { needs } = leastOf(all, o)
  return all.reduce((sum, item) => sum + showsOf(item, needs), 0) / o.fps
}

/* ------------------------------------------------- who is in, and how often */

/** So many of a list, evenly, its first and its last among them. */
const evenly = (list: readonly number[], count: number): number[] =>
  count >= list.length ? [...list] : Array.from({ length: Math.max(0, count) }, (_, i) => list[Math.round((i * (list.length - 1)) / Math.max(1, count - 1))])

/** Of more files than pieces: the videos first, the photos thinned out. */
function thinned(items: readonly Item[], from: readonly number[], pieces: number): number[] {
  if (from.length <= pieces) return [...from]
  const of = (kind: Item['kind']): number[] => from.filter((i) => items[i].kind === kind)
  const [videos, photos] = [of('video'), of('photo')]
  const film = evenly(videos, Math.min(videos.length, Math.max(pieces - photos.length, Math.ceil(pieces * VIDEOS_FIRST))))
  return [...film, ...evenly(photos, pieces - film.length)].sort((a, b) => a - b)
}

/** Of more files than a song of so many seconds can have pieces, those it could show, spread as they are when it is cut. Those too short for any piece are not among them. */
export function couldShow(items: readonly ReelItem[], seconds: number, o: FillOptions): string[] {
  const all = items.map((item) => readItem(item, o.fps))
  const { needs } = leastOf(all, o)
  const able = all.flatMap((item, i) => (isShort(item, needs) ? [] : [i]))
  // No song measured had more than four fifths of this.
  return thinned(all, able, Math.ceil(seconds / PACES[o.pace].loud)).map((i) => items[i].assetId)
}

/** Whether each of these can have a piece of its own, one that it can hold: null, or those of whom one is too many, the shortest first. */
function crowded(items: readonly Item[], who: readonly number[], lengths: readonly number[]): number[] | null {
  const byHold = [...who].sort((a, b) => items[a].holds - items[b].holds)
  const sorted = [...lengths].sort((a, b) => a - b)
  let fitting = 0
  for (const [k, i] of byHold.entries()) {
    while (fitting < sorted.length && sorted[fitting] <= items[i].holds) fitting++
    if (fitting < k + 1) return byHold.slice(0, k + 1)
  }
  return null
}

/** The same with the film's first piece kept for the first of them, and its last for the last, where they can hold those. */
function crowdedInside(items: readonly Item[], who: readonly number[], lengths: readonly number[]): number[] | null {
  if (who.length < 2 || lengths.length < 2) return crowded(items, who, lengths)
  const [first, last] = [who[0], who[who.length - 1]]
  const [opens, closes] = [items[first].holds >= lengths[0], items[last].holds >= lengths[lengths.length - 1]]
  return crowded(items, who.filter((i) => !(opens && i === first) && !(closes && i === last)), lengths.slice(opens ? 1 : 0, closes ? -1 : undefined))
}

/** Of these the one that is missed least: those before and behind it are near each other. */
function missedLeast(some: readonly number[], among: readonly number[]): number {
  const gap = (i: number): number => {
    const at = among.indexOf(i)
    return at === 0 || at === among.length - 1 ? Infinity : among[at + 1] - among[at - 1]
  }
  return some.reduce((best, i) => (gap(i) < gap(best) ? i : best))
}

/** How often each file is shown: all of them once, then by turns. And how many of a video's moments are new. */
function shares(items: readonly Item[], who: readonly number[], lengths: readonly number[]): { share: Map<number, number>; moments: Map<number, number> } {
  const pieces = lengths.length
  const mean = lengths.reduce((sum, long) => sum + long, 0) / pieces
  const moments = new Map(who.map((i) => [i, Math.max(1, items[i].parts.reduce((sum, part) => sum + Math.floor(lengthOf(part) / mean), 0))]))
  const share = new Map(who.map((i) => [i, 1]))
  const videos = who.filter((i) => items[i].kind === 'video')
  for (let left = pieces - who.length; left > 0; left--) {
    // Round by round: no video has more of the film than another that still has something new.
    const free = videos.filter((i) => share.get(i)! < moments.get(i)!)
    const price = (i: number): number => {
      const shown = share.get(i)!
      if (items[i].kind === 'photo') return free.length > 0 ? shown * PHOTO_AGAIN : shown
      if (free.length > 0) return free.includes(i) ? shown : Infinity
      // Everything was shown: a video with four moments is four pictures, and a photo is one.
      return shown / moments.get(i)!
    }
    const next = who.reduce((best, i) => (price(i) < price(best) - 1e-9 ? i : best), who[0])
    share.set(next, share.get(next)! + 1)
  }
  return { share, moments }
}

/** Where in the film a file is due, each time it is shown: around its place in the person's order, or all through it where it has to be shown again. */
function dueAt(kind: Item['kind'], place: number, share: number, moments: number, pieces: number): number[] {
  const middle = place * pieces
  if (kind === 'photo') return Array.from({ length: share }, (_, k) => (middle + (k * pieces) / share) % pieces).sort((a, b) => a - b)
  const step = Math.min(Math.max(1, (pieces - 1) / share), share > moments ? Infinity : COMES_BACK)
  const span = (share - 1) * step
  const first = Math.min(Math.max(0, middle - span / 2), Math.max(0, pieces - 1 - span))
  return Array.from({ length: share }, (_, k) => first + k * step)
}

/* ------------------------------------------------------ moments of a video */

/** What these pieces take of one part: each begins on a frame of the file's own. */
const takes = (lengths: readonly number[], step: number): number =>
  lengths.length === 1 ? lengths[0] : lengths.reduce((sum, long) => sum + Math.ceil(long / step) * step, 0)

/** Which part each piece lies in, forward through the file, the parts used as evenly as they are long. Null: in that order they do not fit. */
function forward(lengths: readonly number[], { parts, step }: Item): number[] | null {
  const count = lengths.length
  // best[k]: the cheapest way to have the first k pieces in the parts so far; from[p][k]: how many of them were before part p.
  let best = Array.from({ length: count + 1 }, (_, k) => (k === 0 ? 0 : Infinity))
  const from: number[][] = []
  for (const part of parts) {
    const size = lengthOf(part)
    const next = best.map(() => Infinity)
    const came = best.map(() => 0)
    for (let k = 0; k <= count; k++) {
      for (let h = k; h >= 0; h--) {
        const used = h === k ? 0 : takes(lengths.slice(h, k), step)
        if (used > size) break
        const cost = best[h] + (used * used) / size
        if (cost < next[k] - 1e-9) [next[k], came[k]] = [cost, h]
      }
    }
    best = next
    from.push(came)
  }
  if (best[count] === Infinity) return null
  const where = new Array<number>(count)
  for (let p = parts.length - 1, k = count; p >= 0; p--) {
    const h = from[p][k]
    where.fill(p, h, k)
    k = h
  }
  return where
}

/** The same in any order, where they do not fit one after the other: each into the tightest part that has room, the longest first. */
function anyhow(lengths: readonly number[], { parts, step }: Item): number[] | null {
  const held = parts.map((): number[] => [])
  const where = new Array<number>(lengths.length)
  for (const j of lengths.map((_, i) => i).sort((a, b) => lengths[b] - lengths[a])) {
    let tightest = -1
    let least = Infinity
    for (const [p, part] of parts.entries()) {
      const room = lengthOf(part) - takes([...held[p], lengths[j]], step)
      if (room >= 0 && room < least) [tightest, least] = [p, room]
    }
    if (tightest < 0) return null
    held[tightest].push(lengths[j])
    where[j] = tightest
  }
  // Forward through the file as far as that goes: two that stand the wrong way round change places where both fit.
  const room = (p: number, out: number, into: number): boolean => {
    const own = lengths.filter((_, j) => where[j] === p && j !== out)
    return takes([...own, lengths[into]], step) <= lengthOf(parts[p])
  }
  for (let a = 0; a < where.length; a++) {
    for (let b = a + 1; b < where.length; b++) {
      if (where[a] > where[b] && room(where[a], a, b) && room(where[b], b, a)) [where[a], where[b]] = [where[b], where[a]]
    }
  }
  return where
}

/** Fast: whether so many new moments fit. It is asked for every file at every piece. */
function fits(lengths: readonly number[], item: Item): boolean {
  let p = 0
  let held: number[] = []
  for (const long of lengths) {
    while (p < item.parts.length && takes([...held, long], item.step) > lengthOf(item.parts[p])) [p, held] = [p + 1, []]
    if (p === item.parts.length) return anyhow(lengths, item) !== null
    held.push(long)
  }
  return true
}

/** The first frame of each piece, with the same room between them, and before the first and behind the last half of it. */
function placedIn(part: Part, lengths: readonly number[], step: number): Frames[] {
  const free = (lengthOf(part) - takes(lengths, step)) / lengths.length
  let taken = 0
  return lengths.map((long, k) => {
    const at = Math.floor((taken + free * (k + 0.5)) / step + 1e-9) * step
    taken += Math.ceil(long / step) * step
    return part.from + at
  })
}

/* ---------------------------------------------------------------- the film */

/** A piece in two, at one of the song's places near `at`; null where neither end would be long enough. */
function inTwo(piece: SongPiece, places: readonly Frames[], at: number, least: number, fitsIn: (frames: number) => boolean = () => true): [SongPiece, SongPiece] | null {
  const end = piece.from + piece.frames
  const free = places.filter((f) => f - piece.from >= least && end - f >= least && (fitsIn(f - piece.from) || fitsIn(end - f)))
  if (free.length === 0) return null
  const cut = free.reduce((best, f) => (Math.abs(f - at) < Math.abs(best - at) ? f : best))
  return [{ ...piece, frames: cut - piece.from }, { from: cut, frames: end - cut, on: 'even', loud: piece.loud }]
}

const isGreat = ({ on }: SongPiece): boolean => on === 'biggest' || on === 'great'

/** Every piece short enough for one of the files. The planner sees to that, but where a song gave no way through. */
function shortEnough(pieces: readonly SongPiece[], places: readonly Frames[], most: number, least: number): SongPiece[] {
  return pieces.flatMap((piece): SongPiece[] => {
    if (piece.frames <= most || piece.frames < 2) return [piece]
    const middle = piece.from + piece.frames / 2
    const half = Math.floor(piece.frames / 2)
    const two = inTwo(piece, places, middle, least) ?? [{ ...piece, frames: half }, { ...piece, from: piece.from + half, frames: piece.frames - half, on: 'even' as const, strength: undefined }]
    return shortEnough(two, places, most, least)
  })
}

/** The song's pieces with the person's files in them. There is a film as long as one file has anything to show. */
export function fillPieces(files: readonly ReelItem[], plan: SongPlan, o: FillOptions): FilledReel {
  const items = files.map((file) => readItem(file, o.fps))
  const { least, needs } = leastOf(items, o)
  const short = items.filter((item) => isShort(item, needs)).map((item) => item.assetId)
  let able = items.flatMap((item, i) => (isShort(item, needs) ? [] : [i]))
  if (able.length === 0) return { moments: [], again: 0, used: [], tooShort: short }

  let pieces = shortEnough(plan.pieces, plan.places, Math.max(...able.map((i) => items[i].holds)), least)
  let who = thinned(items, able, pieces.length)
  const row = oneEach(items, able, who, pieces.map((p) => p.frames))
  const divided = new Set<SongPiece>()
  while (!row) {
    const lengths = pieces.map((p) => p.frames)
    const odd = crowdedInside(items, who, lengths)?.[0]
    if (odd === undefined) break
    // A video shorter than the pieces: the nearest longer one gives it an end. Where there are more files than pieces another video is taken.
    const due = ((who.indexOf(odd) + 0.5) / who.length) * pieces.length
    const others = able.some((i) => items[i].kind === 'video' && !who.includes(i))
    const near = others ? [] : pieces.map((piece, k) => ({ piece, k, far: Math.abs(k + 0.5 - due) + (isGreat(piece) ? 3 : 0) })).filter(({ piece }) => !divided.has(piece)).sort((a, b) => a.far - b.far)
    const found = near.flatMap(({ piece, k }) => {
      const two = inTwo(piece, plan.places, piece.from + piece.frames / 2, least, (frames) => frames <= items[odd].holds)
      return two ? [{ k, two }] : []
    })[0]
    if (found) {
      for (const half of found.two) divided.add(half)
      pieces = [...pieces.slice(0, found.k), ...found.two, ...pieces.slice(found.k + 1)]
    } else {
      const crowd = crowded(items, who, lengths)
      if (crowd === null) break
      const none = missedLeast(crowd, who)
      able = able.filter((i) => i !== none)
    }
    who = thinned(items, able, pieces.length)
  }

  const order = row ?? inTurns(items, who, pieces.map((p) => p.frames))
  const moments = momentsOf(items, order, pieces, o.fps)
  const seen = new Set(order.map(({ item }) => item))
  return { moments, again: moments.filter((m) => m.again).length, used: files.filter((_, i) => seen.has(i)).map((file) => file.assetId), tooShort: short }
}

interface Turn {
  item: number
  again: boolean
}

/** So many pieces are how a film opens. */
const OPENING = 6
/** So often at the most the turns are given out anew. */
const ROUNDS = 5

/** No row at all may cost this: a piece that was meant for a video would show a photo. */
const VIDEO_LOST = 1e6

/** Of more files than pieces one each, in the person's order: those chosen evenly, or one near it where that one is too short for its piece. Null where there is no such row. */
function oneEach(items: readonly Item[], able: readonly number[], who: readonly number[], lengths: readonly number[]): Turn[] | null {
  if (able.length <= who.length || who.length !== lengths.length) return null
  // cost[k]: the cheapest row for the pieces so far that ends with the k-th file; came[j][k]: the file before it.
  let cost: number[] = []
  const came: number[][] = []
  for (const [j, long] of lengths.entries()) {
    let [best, from] = [j === 0 ? 0 : Infinity, -1]
    const next = able.map((i, k) => {
      if (j > 0 && k > 0 && cost[k - 1] < best) [best, from] = [cost[k - 1], k - 1]
      came[j] ??= []
      came[j][k] = from
      const lost = items[who[j]].kind === 'video' && items[i].kind === 'photo' ? VIDEO_LOST : 0
      return items[i].holds >= long ? best + (k - able.indexOf(who[j])) ** 2 + lost : Infinity
    })
    cost = next
  }
  let at = cost.reduce((best, c, k) => (c < cost[best] ? k : best), 0)
  if (cost[at] >= VIDEO_LOST) return null
  const row = new Array<Turn>(lengths.length)
  for (let j = lengths.length - 1; j >= 0; j--) {
    row[j] = { item: able[at], again: false }
    at = came[j][at]
  }
  return row
}

/**
 * Whose turn it is at each piece. How often each file is shown is a guess
 * before it is known which piece it gets: what did not fit one of them another
 * one took, and that one then stood in a row at the end. So it is done again
 * with what came of it, and the one with the fewest pictures shown again or
 * twice running is taken, two in a row rather than three.
 */
function inTurns(items: readonly Item[], who: readonly number[], lengths: readonly number[]): Turn[] {
  let { share, moments } = shares(items, who, lengths)
  let best: Turn[] = []
  let least = Infinity
  for (let round = 0; round < ROUNDS; round++) {
    const turns = inOrder(items, who, lengths, share, moments)
    const came = new Map(who.map((i) => [i, turns.filter((turn) => turn.item === i).length]))
    const unseen = (i: number): number => moments.get(i)! - came.get(i)!
    let [cost, row] = [0, 0]
    for (const [j, { item, again }] of turns.entries()) {
      row = item === turns[j - 1]?.item ? row + 1 : 0
      cost += (again ? 1 : 0) + Math.max(0, 2 * row - 1)
      // It was to be new, and there was no room for it: a turn for one that has more to show.
      const richest = who.reduce((a, b) => (unseen(b) > unseen(a) ? b : a))
      if (again && share.get(item)! <= moments.get(item)! && unseen(richest) > 0 && came.get(item)! > 1) came.set(item, came.get(item)! - 1).set(richest, came.get(richest)! + 1)
    }
    if (cost < least) [best, least] = [turns, cost]
    if (who.every((i) => came.get(i) === share.get(i))) break
    share = came
  }
  return best
}

/** One such row, where each has so many turns. Every file of `who` gets one. */
function inOrder(items: readonly Item[], who: readonly number[], lengths: readonly number[], share: ReadonlyMap<number, number>, moments: ReadonlyMap<number, number>): Turn[] {
  const count = lengths.length
  const dues = new Map(who.map((i, r) => [i, dueAt(items[i].kind, (r + 0.5) / who.length, share.get(i)!, moments.get(i)!, count)]))
  /** Between a photo and itself so many others: where it has to come every four pieces it does, and not after six and then every second one. */
  const apart = (i: number): number => Math.min(PHOTO_APART, Math.max(1, Math.floor(count / share.get(i)!) - 1))
  /** And between a video and itself. Where one has more than half of the film the others are what stands between: they come when they can. */
  const between = who.some((i) => share.get(i)! * 2 > count) ? 0 : VIDEO_APART
  const [first, last] = [who[0], who[who.length - 1]]
  const closes = who.length > 1 && items[last].holds >= lengths[count - 1] && crowdedInside(items, who, lengths) === null
  /** The new moments each of them has given, and how often it was shown. */
  const given = new Map(who.map((i) => [i, [] as number[]]))
  const shown = new Map(who.map((i) => [i, 0]))
  /** Where each video was on last. */
  const lastAt = new Map<number, number>()
  const turns: Turn[] = []
  /** How many pieces in a row the file on screen has, and how many it is to have. */
  let [row, rows] = [0, 0]

  for (const [j, long] of lengths.entries()) {
    const [left, before] = [count - j, turns.at(-1)?.item]
    const waits = who.filter((i) => shown.get(i) === 0)
    const rest = lengths.slice(j + 1)
    // Nobody is left without a piece it can hold.
    const able = who.filter((i) => items[i].holds >= long)
    const kept = closes && j < count - 1
    const [ones, room] = kept ? [waits.filter((w) => w !== last), rest.slice(0, -1)] : [waits, rest]
    const may = able.filter((i) => crowded(items, ones.filter((w) => w !== i), room) === null)
    const from = may.length > 0 ? may : able
    const isNew = new Map(from.map((i) => [i, items[i].kind === 'photo' ? shown.get(i) === 0 : fits([...given.get(i)!, long], items[i])]))
    /*
     * Who has to go now, or it stands twice in a row at the end: one with half
     * of what is left, the last piece being the last one's. Those that wait
     * ahead of it go first, so they have to be out of its way by then.
     */
    const due = new Set<number>()
    /** Twice running it would be the same picture. */
    const alone = (i: number): boolean => items[i].kind === 'photo' || takes([long, long], items[i].step) > items[i].holds
    for (const i of who) {
      const ahead = shown.get(i) === 0 ? waits.filter((w) => w < i) : []
      const turnsLeft = share.get(i)! - shown.get(i)!
      if (i === before ? row < rows && !alone(i) : turnsLeft * 2 > left - ahead.length - (kept && i !== last ? 1 : 0)) due.add(ahead[0] ?? i)
    }

    const price = (i: number): number => {
      const [item, times, own] = [items[i], shown.get(i)!, share.get(i)!]
      const [photo, seen] = [item.kind === 'photo', times > 0]
      const lately = photo ? turns.slice(-apart(i)).map((t) => t.item).lastIndexOf(i) : -1
      let cost = dues.get(i)![Math.min(times, own - 1)]
      if (i === before && !due.has(i)) cost += isNew.get(i) ? WISH.sameFile : alone(i) ? WISH.sameAgain : WISH.sameSeen
      if (j === 0 && i !== first) cost += WISH.ends
      if (j === count - 1 && i !== last) cost += WISH.ends
      if (times >= own) cost += WISH.overShare + times
      // What has to come again comes in its turn.
      if (!isNew.get(i) && (times >= own || (!photo && own <= moments.get(i)!))) cost += WISH.seenBefore
      if (lately >= 0) cost += WISH.photoSoon + 10 * lately
      // The one on screen pays it as well: spared it, one that had its turn stood there for a second piece, and so did the next (AABBAABB).
      if (!photo) cost += WISH.videoSoon * Math.max(0, between + 1 - (j - (lastAt.get(i) ?? -Infinity)))
      if (!seen && waits.some((w) => w < i && from.includes(w))) cost += WISH.order
      if (!isNew.get(i) && waits.some((w) => w !== last && from.includes(w))) cost += WISH.newFirst
      // The last piece is the last one's: not the piece before it with the same picture, nor its only turn before that, nor, where it can hold it, the last new thing it has.
      if (i === last && who.length > 1 && left > 1) {
        const spent = own === 1 || (closes && !photo && times === own - 1 && isNew.get(i) && !fits([...given.get(i)!, long, lengths[count - 1]], item))
        if (spent || (left === 2 && (photo || takes([long, rest[0]], item.step) > item.holds))) cost += WISH.last
      }
      // And a photo that closes the film was not on just before.
      if (i === last && photo && seen && who.length > 2 && left > 1 && left <= apart(i)) cost += WISH.photoSoon
      if (due.has(i)) cost -= WISH.runsLate
      return cost
    }
    const prices = new Map(from.map((i) => [i, price(i)]))
    const item = from.reduce((best, i) => (prices.get(i)! < prices.get(best)! ? i : best))
    const again = !isNew.get(item)
    // One that has more than half of the film stands in rows, all as long as each other.
    if (item !== before) {
      const own = share.get(item)! - shown.get(item)!
      const each = own / Math.max(1, left - own + (kept && item !== last ? 0 : 1))
      // The longer ones not where the film opens.
      ;[row, rows] = [0, j < OPENING ? Math.floor(each) : Math.ceil(each)]
    }
    row++
    if (!again) given.get(item)!.push(long)
    shown.set(item, shown.get(item)! + 1)
    if (items[item].kind === 'video') lastAt.set(item, j)
    turns.push({ item, again })
  }
  return turns
}

/** Which moment of its video each piece shows. */
function momentsOf(items: readonly Item[], turns: readonly Turn[], pieces: readonly SongPiece[], fps: number): ReelMoment[] {
  const at = new Array<{ inPoint: Frames; part: number }>(pieces.length)
  for (const i of new Set(turns.map((t) => t.item))) {
    const item = items[i]
    if (item.kind === 'photo') continue
    const own = turns.flatMap((t, j) => (t.item === i && !t.again ? [j] : []))
    const lengths = own.map((j) => pieces[j].frames)
    const where = forward(lengths, item) ?? anyhow(lengths, item)!
    for (const [p, part] of item.parts.entries()) {
      const here = own.filter((_, k) => where[k] === p)
      placedIn(part, here.map((j) => pieces[j].frames), item.step).forEach((inPoint, k) => (at[here[k]] = { inPoint, part: p }))
    }
  }

  const moments: ReelMoment[] = []
  /** How often each file has shown something again. */
  const times = new Map<number, number>()
  for (const [j, piece] of pieces.entries()) {
    const { item: i, again } = turns[j]
    const item = items[i]
    const before = j > 0 && turns[j - 1].item === i ? { ...at[j - 1], end: (at[j - 1]?.inPoint ?? 0) + pieces[j - 1].frames, reframed: moments[j - 1].reframed } : null
    if (item.kind === 'photo') at[j] = { inPoint: 0, part: 0 }
    else if (again) {
      const wide = item.parts.flatMap((part, p) => (lengthOf(part) >= piece.frames ? [p] : []))
      const tries = Array.from({ length: 8 }, (_, k) => {
        const n = (times.get(i) ?? 0) + k
        const part = item.parts[wide[n % wide.length]]
        const spare = lengthOf(part) - piece.frames
        return { n, part: wide[n % wide.length], inPoint: part.from + Math.floor((spare * ((n * GOLDEN) % 1)) / item.step) * item.step }
      })
      const far = ({ inPoint, part }: { inPoint: Frames; part: number }): number => (!before || before.part !== part ? Infinity : Math.abs(inPoint - before.inPoint))
      // Not what has just been on screen: another part, or one that does not lie over it, or else the furthest there is.
      const taken = tries.find((t) => far(t) >= piece.frames) ?? tries.reduce((best, t) => (far(t) > far(best) ? t : best))
      times.set(i, taken.n + 1)
      at[j] = taken
    }
    const { inPoint, part } = at[j]
    const jumps = before !== null && item.kind === 'video' && before.part === part && inPoint < before.end + JUMP * fps && inPoint + piece.frames > before.inPoint - JUMP * fps
    const reframed = item.kind === 'video' && (jumps ? !before!.reframed : again && !before?.reframed)
    moments.push({ ...piece, assetId: item.assetId, inPoint, reframed, again })
  }
  return moments
}
