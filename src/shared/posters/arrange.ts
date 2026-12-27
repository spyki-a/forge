import { clipEnd, MAX_TRACKS, type Clip, type Frames, type Project } from '../timeline'
import type { PosterRow, RowPlan } from './build'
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
  row?: PosterRow
}

const groundOf = (clips: readonly Clip[], line: string): Clip | undefined => clips.find((c) => c.poster?.line === line && c.poster.part === 'ground')
/** Whether two cuts are one. A ground whose slide was taken off by hand still begins that little before its cut. */
export const sameCut = (a: Frames, b: Frames, fps: number): boolean => Math.abs(a - b) <= early(fps)

/** The posters on the timeline, first to last. */
function blocksOf(clips: readonly Clip[], fps: number): Block[] {
  const parts = new Map<string, Clip[]>()
  for (const c of clips) if (c.poster) parts.set(c.poster.line, [...(parts.get(c.poster.line) ?? []), c])
  const blocks = [...parts].map(([line, own]) => {
    const first = groundOf(own, line) ?? own.reduce((a, b) => (b.start < a.start ? b : a))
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
  /** The tracks each new poster stands on, back to front, and how many have to be made on top for them. */
  lanes: ReadonlyMap<string, Lane[]>
  added: number
  /** The posters that slide in over the one before them. */
  over: ReadonlySet<string>
  /** There are not enough tracks. */
  full: { has: number; needs: number } | null
  /** Whether they are the first, and stand after other clips. */
  after: boolean
  spans: ReadonlyMap<string, PosterSpan>
}

export function arrange(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], given?: readonly PosterSpan[]): Arranged {
  const { fps } = project.settings
  const spans = new Map((given ?? spansByLength(rows, fps)).map((span, i) => [rows[i].pick.id, span]))
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  const video = project.tracks.filter((t) => t.kind === 'video')
  const removed: Clip[] = []
  let { clips } = project
  const old = blocksOf(clips, fps)
  let blocks = old

  /** All that begins at a cut or after it moves with the posters there: they, and what the person put with them. On a track where that would lay two of their clips on one another nothing of theirs moves. */
  const move = (from: Frames, by: Frames): void => {
    if (by === 0) return
    const stays = new Set(blocks.filter((b) => b.from < from).map((b) => b.line))
    // A song or a logo that begins with the first poster and lasts longer than it is there for all of them.
    const whole = (c: Clip): boolean => stays.size === 0 && blocks.length > 0 && c.start <= from + early(fps) && clipEnd(c) > blocks[0].to
    const goes = (c: Clip): boolean => (c.poster ? !stays.has(c.poster.line) : c.start >= from - early(fps) && !whole(c) && !locked.has(c.trackId))
    const stuck = (track: string): boolean => {
      const own = clips.filter((c) => c.trackId === track && !c.poster)
      const still = own.filter((c) => !goes(c))
      return own.some((c) => goes(c) && (c.start + by < 0 || still.some((s) => clipEnd(s) <= c.start && clipEnd(s) > c.start + by)))
    }
    const tracks = new Set(project.tracks.filter((t) => by < 0 && stuck(t.id)).map((t) => t.id))
    clips = clips.map((c) => (goes(c) && (c.poster || !tracks.has(c.trackId)) ? { ...c, start: c.start + by } : c))
    blocks = blocks.map((b) => (b.from >= from ? { ...b, from: b.from + by, to: b.to + by } : b))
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
      move(now.to, to - now.to)
      if (plan[i] === 'time') clips = clips.map((c) => (c.poster?.line === line ? timed(c, now, to, row.of, fps) : c))
      blocks = blocks.map((b) => (b.line === line ? { ...b, to, ...(plan[i] === 'make' ? { row } : {}) } : b))
    }
  })

  /*
   * The tracks, back to front, for each new poster by itself: the free ones
   * there are, from the ground of the poster before it up, for that one runs on
   * past its cut over whatever lies below it; and then new ones above them all.
   */
  const heights = new Map(video.map((t, i) => [t.id, i]))
  const usable = video.filter((t) => !t.locked && !t.hidden && !t.director)
  const taken = (track: string, block: Block, ground: boolean): boolean =>
    clips.some((c) => {
      if (c.trackId !== track) return false
      if (c.poster?.part === 'ground') return c.start < block.to - early(fps) && clipEnd(c) > block.from + runsOn(fps)
      // The next poster's parts slide in a frame early, and its other parts may not lie under this one's ground as it runs on.
      const to = c.poster && c.transitionIn ? block.to - early(fps) : ground ? block.to + runsOn(fps) : block.to
      return c.start < to && clipEnd(c) > block.from
    })
  const lanes = new Map<string, Lane[]>()
  const lies = new Map<string, number>()
  let added = 0
  blocks.forEach((block, i) => {
    if (!block.row) {
      const ground = groundOf(clips, block.line)
      if (ground) lies.set(block.line, heights.get(ground.trackId) ?? 0)
      return
    }
    const before = blocks[i - 1]
    const low = before && sameCut(before.to, block.from, fps) ? (lies.get(before.line) ?? 0) : 0
    const own: Lane[] = []
    for (const t of usable) if (own.length < block.row.poster.parts.length && heights.get(t.id)! >= low && !taken(t.id, block, own.length === 0)) own.push(t.id)
    for (let k = Math.max(0, low - video.length); own.length < block.row.poster.parts.length; k++) {
      own.push(k)
      added = Math.max(added, k + 1)
    }
    lanes.set(block.line, own)
    lies.set(block.line, typeof own[0] === 'number' ? video.length + own[0] : heights.get(own[0])!)
  })
  /** Whether the second of two posters that meet slides in over the ground of the first. */
  const over = new Set(
    blocks.flatMap((block, i) => {
      const before = blocks[i - 1]
      if (!before || !sameCut(before.to, block.from, fps) || !lies.has(before.line) || !lies.has(block.line) || lies.get(before.line)! > lies.get(block.line)!) return []
      const slidesIn = block.row ? block.row.poster.parts[0].comes !== 'cut' : groundOf(clips, block.line)!.transitionIn !== undefined
      // A ground that was cut short by hand is not there to be slid over.
      const runs = before.row || [before.to, before.to + runsOn(fps)].includes(clipEnd(groundOf(clips, before.line)!))
      return slidesIn && runs ? [block.line] : []
    })
  )
  return {
    clips: joined(clips, blocks, over, fps), removed, blocks, lanes, added, over, spans,
    full: project.tracks.length + added > MAX_TRACKS ? { has: project.tracks.length, needs: added } : null,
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
    if (c.poster!.part === 'ground' && [block.to, block.to + runsOn(fps)].includes(clipEnd(c))) {
      const to = block.to + (block.runs ? runsOn(fps) : 0)
      if (to !== clipEnd(c)) next = { ...next, duration: to - next.start }
    }
    if (!block.slides && next.transitionIn && next.start < block.from) {
      const { transitionIn: _, ...rest } = next
      next = { ...rest, start: block.from, duration: clipEnd(next) - block.from }
    }
    return next
  })
}
