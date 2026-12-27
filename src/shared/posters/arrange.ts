import { clipEnd, isPropSound, MAX_TRACKS, trackCount, type Clip, type Frames, type Project } from '../timeline'
import type { MadeRow, PosterRow, RowPlan } from './build'
import { spansByLength, type PosterSpan } from './times'

/**
 * Where every poster stands, in time and on which tracks. A poster that stays
 * keeps its clips: where nothing before it changed its length they are the
 * very same objects, and else the same but for their start.
 *
 * Two posters meet as in the film the owner saw: the next one's ground begins
 * to slide in one frame before the cut, over the ground of the last one, which
 * runs on under it for as long as it slides. That is measured at 30 frames a
 * second.
 */

const framesAt = (n: number, fps: number): Frames => Math.max(1, Math.round((n * fps) / 30))
/** How long before the cut what slides begins: its first frame is all outside the picture. */
export const early = (fps: number): Frames => framesAt(1, fps)
export const slides = (fps: number): Frames => framesAt(7, fps)
/** How long a ground runs on past its cut. */
export const runsOn = (fps: number): Frames => slides(fps) - early(fps)

/** A track of the project's by its id, or one of those to be made, from 0. */
export type Lane = string | number

export interface Block {
  line: string
  /** The cut into this poster, and the cut out of it. */
  from: Frames
  to: Frames
  /** It is to be laid here. Absent: it stands. */
  row?: MadeRow
}

const groundOf = (clips: readonly Clip[], line: string): Clip | undefined => clips.find((c) => c.poster?.line === line && c.poster.part === 'ground')
/** Whether two cuts are one. A ground whose slide was taken off by hand still begins that little before its cut. */
export const sameCut = (a: Frames, b: Frames, fps: number): boolean => Math.abs(a - b) <= early(fps)

/** Whether a ground still ends where its poster was laid to end, on the cut or as long after it as the next one slides. A frame beside it is no hand's work: another frame rate rounds every end by itself. */
const asLaid = (ground: Clip, cut: Frames, fps: number): boolean => [cut, cut + runsOn(fps)].some((end) => sameCut(end, clipEnd(ground), fps))

/**
 * What says where a poster stands: its ground. With that gone, or dragged away
 * from all the rest of its poster by hand, the first of the others: a poster
 * went with such a ground, and its words landed as far before the film's start.
 */
function placeOf(own: readonly Clip[], fps: number): Clip {
  const ground = own.find((c) => c.poster!.part === 'ground')
  const others = own.filter((c) => c.poster!.part !== 'ground')
  // Of two that stand apart nothing says which was moved.
  const beside = (g: Clip): boolean => others.length < 2 || others.some((c) => c.start >= g.start - early(fps) && c.start < g.start + g.duration / 2)
  return ground && beside(ground) ? ground : others.reduce((a, b) => (b.start < a.start ? b : a))
}

/** The posters on the timeline, first to last. */
function blocksOf(clips: readonly Clip[], fps: number): Block[] {
  const parts = new Map<string, Clip[]>()
  for (const c of clips) if (c.poster) parts.set(c.poster.line, [...(parts.get(c.poster.line) ?? []), c])
  const blocks = [...parts].map(([line, all]) => {
    const first = placeOf(all, fps)
    // Nor is a ground that was dragged away there for the end of its poster.
    const own = first.poster!.part === 'ground' ? all : all.filter((c) => c.poster!.part !== 'ground')
    return { line, own, from: first.start + (first.transitionIn ? early(fps) : 0) }
  })
  blocks.sort((a, b) => a.from - b.from)
  return blocks.map(({ line, own, from }, i) => {
    const next = blocks[i + 1]
    const end = Math.max(...own.map(clipEnd))
    // The words end on the cut and the ground runs on, so a poster ends where the next one begins; the last one with its words.
    if (next && end >= next.from - early(fps)) return { line, from, to: next.from }
    const words = Math.max(0, ...own.filter((c) => c.poster!.part !== 'ground').map(clipEnd))
    return { line, from, to: words > 0 && end <= words + runsOn(fps) ? words : end }
  })
}

/** Which of these places are already in their order: the longest run of them. */
function inOrder(places: readonly number[]): Set<number> {
  const runs: number[][] = []
  for (const at of places) runs.push([...runs.filter((run) => run[run.length - 1] < at).reduce((a, b) => (b.length > a.length ? b : a), []), at])
  return new Set(runs.reduce((a, b) => (b.length > a.length ? b : a), []))
}

export interface Arranged {
  /** The clips that stay, each at its new time. */
  clips: Clip[]
  /** Those that go. */
  removed: Clip[]
  blocks: Block[]
  /** The tracks each new poster stands on, back to front; the clips of the others that go to another one; and all the video tracks there will be, those to be made among them. */
  lanes: ReadonlyMap<string, Lane[]>
  moves: ReadonlyMap<string, Lane>
  order: readonly Lane[]
  /** The posters that slide in over the one before them. */
  over: ReadonlySet<string>
  /** There are not enough tracks. */
  full: { has: number; needs: number } | null
  /** Whether they are the first, and stand after other clips. */
  after: boolean
  spans: ReadonlyMap<string, PosterSpan>
}

/** `under`: new posters stay below what the person laid over the old ones. Given up where the timeline has no tracks for it, or a sticker would be the end of Build. */
export function arrange(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], given?: readonly PosterSpan[], under = true): Arranged {
  const { fps } = project.settings
  const spans = new Map((given ?? spansByLength(rows, fps)).map((span, i) => [rows[i].pick.id, span]))
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  const video = project.tracks.filter((t) => t.kind === 'video')
  const removed: Clip[] = []
  let { clips } = project
  const old = blocksOf(clips, fps)
  let blocks = old

  /**
   * All that begins at a cut or after it moves with the posters there: they, and what the person put with them. On a track where that would lay two of their clips on one another nothing of theirs moves.
   * `but`: the poster whose end this is. It stays, though it began at that very cut: with its ground deleted and the rest closed up the next one begins where it does.
   */
  const move = (from: Frames, by: Frames, but?: string): void => {
    if (by === 0) return
    const stays = new Set(blocks.filter((b) => b.from < from || b.line === but).map((b) => b.line))
    // A song or a logo that begins with the first poster and lasts longer than it is there for all of them.
    const whole = (c: Clip): boolean => stays.size === 0 && blocks.length > 0 && c.start <= from + early(fps) && clipEnd(c) > blocks[0].to
    const goes = (c: Clip): boolean => (c.poster ? !stays.has(c.poster.line) : c.start >= from - early(fps) && !whole(c) && !locked.has(c.trackId))
    // A prop's sound goes where its prop goes, and the store's settling takes it there (edit/propSounds.ts): moved here as well it was seconds away from it. It is in nobody's way but where its prop stays: a poster that is lifted out has it with it.
    const byId = new Map(clips.map((c) => [c.id, c]))
    // The sound of a graphic goes with its graphic too, and nothing settles that one afterwards. By its own time a tick went on without a chart that lay over the cut.
    const leads = (c: Clip): Clip => (c.forGraphic !== undefined && !isPropSound(c) && byId.get(c.forGraphic)) || c
    const stands = (c: Clip | undefined): boolean => c !== undefined && !goes(c)
    const stuck = (track: string): boolean => {
      const own = clips.filter((c) => c.trackId === track && !c.poster)
      const still = own.filter((c) => stands(isPropSound(c) ? byId.get(c.forGraphic!) : leads(c)))
      return own.some((c) => !isPropSound(c) && leads(c) === c && goes(c) && (c.start + by < 0 || still.some((s) => clipEnd(s) <= c.start && clipEnd(s) > c.start + by)))
    }
    const tracks = new Set(project.tracks.filter((t) => by < 0 && stuck(t.id)).map((t) => t.id))
    clips = clips.map((c) => {
      const lead = leads(c)
      if (isPropSound(c) || !goes(lead) || (!lead.poster && tracks.has(lead.trackId)) || (lead !== c && locked.has(c.trackId))) return c
      return { ...c, start: lead === c ? c.start + by : Math.max(0, c.start + by) }
    })
    blocks = blocks.map((b) => (stays.has(b.line) ? b : { ...b, from: b.from + by, to: b.to + by }))
  }
  const own = (line: string): Clip[] => clips.filter((c) => c.poster?.line === line)
  const blockOf = (line: string): Block | undefined => blocks.find((b) => b.line === line)
  /** Takes a poster out; what follows closes up. */
  const lift = (line: string): { clips: Clip[]; block: Block } => {
    const lifted = { clips: own(line), block: blockOf(line)! }
    clips = clips.filter((c) => c.poster?.line !== line)
    blocks = blocks.filter((b) => b.line !== line)
    move(lifted.block.to, lifted.block.from - lifted.block.to)
    return lifted
  }

  /* What is gone, and what was moved in the list. */
  const ids = rows.map((row) => row.pick.id)
  for (const { line } of old) if (!ids.includes(line)) removed.push(...lift(line).clips)
  const order = inOrder(ids.flatMap((id) => (blockOf(id) ? [blocks.indexOf(blockOf(id)!)] : [])))
  const held = new Map(blocks.filter((_, at) => !order.has(at)).map(({ line }) => [line, lift(line)] as const))

  /* Each line in turn, after the one before it. */
  const end = clips.reduce((at, c) => (!c.poster && video.some((t) => t.id === c.trackId) ? Math.max(at, clipEnd(c)) : at), 0)
  rows.forEach((row, i) => {
    const line = ids[i]
    if (plan[i] === 'away') return
    const span = spans.get(line)!
    const here = blockOf(line)
    if (here) {
      if (plan[i] === 'keep') return
      if (plan[i] === 'make') {
        removed.push(...own(line))
        clips = clips.filter((c) => c.poster?.line !== line)
      }
    } else {
      const before = ids.slice(0, i).reverse().map(blockOf).find(Boolean)
      const from = before?.to ?? blocks[0]?.from ?? old[0]?.from ?? (given ? span.start : end)
      const lifted = held.get(line)
      const length = lifted ? lifted.block.to - lifted.block.from : span.duration
      if (old.length > 0) move(from, length)
      if (lifted && plan[i] === 'make') removed.push(...lifted.clips)
      else if (lifted) clips = [...clips, ...lifted.clips.map((c) => ({ ...c, start: c.start + from - lifted.block.from }))]
      blocks = [...blocks, { line, from, to: from + length }].sort((a, b) => a.from - b.from)
    }
    const now = blockOf(line)!
    const to = now.from + span.duration
    if (plan[i] !== 'keep') {
      move(now.to, to - now.to, line)
      if (plan[i] === 'time') {
        // One the next poster lies over, for its own ground was taken out and the gap closed up, ended with its own clips and not where that one begins.
        const words = own(line).filter((c) => c.poster!.part !== 'ground')
        const ended = Math.min(...(words.length > 0 ? words : own(line)).map(clipEnd))
        const was = ended > now.to + runsOn(fps) ? { ...now, to: ended } : now
        clips = clips.map((c) => (c.poster?.line === line ? timed(c, was, to, row.of, fps) : c))
      }
      blocks = blocks.map((b) => (b.line === line ? { ...b, to, ...(plan[i] === 'make' ? { row: row as MadeRow } : {}) } : b))
    }
  })

  /* The tracks, back to front, those that are made here among them. */
  const lanesNow: Lane[] = video.map((t) => t.id)
  const usable = new Set<Lane>(video.filter((t) => !t.locked && !t.hidden && !t.director).map((t) => t.id))
  const unseen = new Set(video.filter((t) => t.hidden).map((t) => t.id))
  let added = 0
  /** Makes a track right below that place. */
  const make = (at: number): Lane => {
    lanesNow.splice(at, 0, added)
    usable.add(added)
    return added++
  }
  const moves = new Map<string, Lane>()
  const height = (c: Clip): number => lanesNow.indexOf(moves.get(c.id) ?? c.trackId)
  /** Where the ground of a poster ends: on its cut, but where another poster begins there and slides in over it. With those frames counted for the last one too, the person's next clip was in its way, and it left the track the talk and the other grounds are on. */
  const groundEnds = (block: Block): Frames => block.to + (blocks.some((b) => b !== block && sameCut(block.to, b.from, fps)) ? runsOn(fps) : 0)

  /*
   * A poster that stays may have come upon a clip of the person's on one of
   * its tracks, when a line between them went or got longer, or upon a word
   * that was moved to begin long before its own poster. Two clips on one track
   * at once play as one or the other, so the poster's goes to the one below
   * it, or to a new one there.
   */
  for (const c of clips) {
    if (!c.poster) continue
    const at = height(c)
    // What slides in begins a frame before its cut, and as the first poster it does not (`joined`).
    const from = c.start + (c.transitionIn ? early(fps) : 0)
    const block = blockOf(c.poster.line)!
    const until = c.poster.part === 'ground' && asLaid(c, block.to, fps) ? groundEnds(block) : clipEnd(c)
    const meets = (lane: Lane, whom: (o: Clip) => boolean): boolean => clips.some((o) => o !== c && whom(o) && lanesNow[height(o)] === lane && o.start < until && clipEnd(o) > from)
    // A ground runs on under the next poster, and what slides in begins that little before the last one ends: a frame of 24 a second is up to three of 60.
    const strayed = (o: Clip): boolean => o.poster!.line !== c.poster!.line && o.poster!.part !== 'ground' && c.poster!.part !== 'ground' && o.start < clipEnd(c) - 2 * early(fps) && clipEnd(o) > c.start + 2 * early(fps)
    if (!meets(c.trackId, (o) => !o.poster || strayed(o))) continue
    const below = lanesNow[at - 1]
    moves.set(c.id, usable.has(below) && !meets(below, () => true) ? below : make(at))
  }

  /*
   * And for each new poster by itself: the free ones there are, from the ground
   * of the poster before it up, for that one runs on past its cut over whatever
   * lies below it, and up to the lowest clip of the person's that lay over the
   * posters there, a logo; and then new ones, right below that clip or on top.
   */
  const taken = (lane: Lane, block: Block, ground: boolean): boolean =>
    clips.some((c) => {
      if (lanesNow[height(c)] !== lane) return false
      // Another frame rate rounds each end by itself: two posters that meet may lie over each other by that much, or a new one would need tracks of its own.
      const beside = c.poster ? early(fps) : 0
      if (c.poster?.part === 'ground') return c.start < block.to - early(fps) - beside && clipEnd(c) > block.from + runsOn(fps) + beside
      // The next poster's parts slide in a frame early, and its other parts may not lie under this one's ground as it runs on.
      const to = c.poster && c.transitionIn ? block.to - early(fps) : ground ? groundEnds(block) : block.to
      return c.start < to - beside && clipEnd(c) > block.from + beside
    })
  const lanes = new Map<string, Lane[]>()
  const lies = new Map<string, Lane>()
  /** The highest of a poster's tracks, as it stands or stood; -1 for one that never was. */
  const topOf = (line: string): number => Math.max(-1, ...(lanes.get(line) ?? []).map((lane) => lanesNow.indexOf(lane)), ...[...clips, ...removed].filter((c) => c.poster?.line === line).map(height))
  blocks.forEach((block, i) => {
    if (!block.row) {
      const ground = groundOf(clips, block.line)
      if (ground) lies.set(block.line, lanesNow[height(ground)])
      return
    }
    const before = blocks[i - 1]
    // Over which it lay is told by the poster that was there, or for a new line by those beside it.
    const tops = [[block.line], [before?.line, blocks[i + 1]?.line]].map((lines) => lines.map((line) => (line ? topOf(line) : -1)).filter((top) => top >= 0)).find((all) => all.length > 0) ?? [Infinity]
    const over = clips.filter((c) => !c.poster && !unseen.has(c.trackId) && c.start < block.to && clipEnd(c) > block.from && height(c) >= Math.min(...tops)).map(height)
    const logo = under ? lanesNow[Math.min(...over)] : undefined
    const ceiling = (): number => (logo === undefined ? lanesNow.length : lanesNow.indexOf(logo))
    const low = before && sameCut(before.to, block.from, fps) && lies.has(before.line) ? lanesNow.indexOf(lies.get(before.line)!) : 0
    const own: Lane[] = []
    const count = block.row.poster.parts.length
    for (const lane of lanesNow.slice(low, ceiling())) if (own.length < count && usable.has(lane) && !taken(lane, block, own.length === 0)) own.push(lane)
    while (own.length < count) own.push(make(ceiling()))
    lanes.set(block.line, own)
    lies.set(block.line, own[0])
  })
  /** Whether the second of two posters that meet slides in over the ground of the first. */
  const over = new Set(
    blocks.flatMap((block, i) => {
      const before = blocks[i - 1]
      if (!before || !sameCut(before.to, block.from, fps) || !lies.has(before.line) || !lies.has(block.line) || lanesNow.indexOf(lies.get(before.line)!) > lanesNow.indexOf(lies.get(block.line)!)) return []
      const slidesIn = block.row ? block.row.poster.parts[0].comes !== 'cut' : groundOf(clips, block.line)!.transitionIn !== undefined
      // A ground that was cut short by hand is not there to be slid over.
      const runs = before.row || asLaid(groundOf(clips, before.line)!, before.to, fps)
      return slidesIn && runs ? [block.line] : []
    })
  )
  const has = trackCount(project)
  const full = has + added > MAX_TRACKS ? { has, needs: added } : null
  if (full && under) return arrange(project, rows, plan, given, false)
  return {
    clips: joined(clips, blocks, over, fps), removed, blocks, lanes, moves, order: lanesNow, over, spans, full,
    after: old.length === 0 && !given && end > 0
  }
}

/** A clip of a poster that gets another time: what ended with the poster ends with it again, and what would then be seen for no more than a blink begins sooner. */
function timed(c: Clip, { from, to: was }: Block, to: Frames, of: string, fps: number): Clip {
  const end = clipEnd(c) >= was - early(fps) ? clipEnd(c) + to - was : Math.min(clipEnd(c), to)
  const least = Math.min(c.duration, framesAt(12, fps), Math.ceil((to - from) / 4))
  const start = end - c.start >= least ? c.start : Math.max(0, end - least)
  return { ...c, start, duration: end - start, poster: { ...c.poster!, of } }
}

/**
 * The posters that stay, beside the ones they stand beside now. A ground runs
 * on where the next poster slides in over it, and ends on the cut where none
 * does; one that slid in over a poster that is not there any more just begins.
 * A ground that was cut by hand stays as it is.
 */
function joined(clips: Clip[], blocks: readonly Block[], over: ReadonlySet<string>, fps: number): Clip[] {
  const stays = new Map(blocks.flatMap((block, i) => (block.row ? [] : [[block.line, { ...block, runs: over.has(blocks[i + 1]?.line ?? ''), slides: over.has(block.line) }]])))
  return clips.map((c) => {
    const block = c.poster && stays.get(c.poster.line)
    if (!block) return c
    let next = c
    if (c.poster!.part === 'ground' && asLaid(c, block.to, fps)) {
      const to = block.to + (block.runs ? runsOn(fps) : 0)
      if (to !== clipEnd(c)) next = { ...next, duration: to - next.start }
    }
    if (!block.slides && next.transitionIn && next.start < block.from) {
      const { transitionIn: _, ...rest } = next
      // What slides begins a frame early, which another frame rate rounds. One that a hand moved further ahead than that begins there still.
      const slid = block.from - next.start <= 2 * early(fps) && clipEnd(next) > block.from
      next = slid ? { ...rest, start: block.from, duration: clipEnd(next) - block.from } : rest
    }
    // A word that was moved to begin long before its poster has no place before the first frame.
    return next.start < 0 ? { ...next, start: 0, duration: Math.max(1, clipEnd(next)) } : next
  })
}
