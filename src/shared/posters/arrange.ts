import { clipEnd, isPropSound, MAX_TRACKS, trackCount, type Clip, type Frames, type Project } from '../timeline'
import type { MadeRow, PosterRow, RowPlan } from './build'
import type { OnClock } from './clock'
import { goesOn } from './songWhole'
import { bigAt, spansByLength, tailAt, type PosterSpan } from './times'

/**
 * Where every poster stands, in time and on which tracks. A poster that stays
 * keeps its clips: where nothing before it changed its length they are the
 * very same objects, and else the same but for their start.
 *
 * Two posters meet as in the film the owner saw: the next one's ground begins
 * to slide in one frame before the cut, over the ground of the last one, which
 * runs on under it for as long as it slides. That is measured at 30 frames a
 * second.
 *
 * By their length the posters stand in one another's wake: one that gets
 * longer moves all that comes after it, a song or a talk too. With a song or a
 * voice each has a place of its own, and no sound of the person's is moved for
 * it.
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
export function blocksOf(clips: readonly Clip[], fps: number): Block[] {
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

/**
 * Where the first poster begins when no voice says it: where the posters there
 * do, else after the person's video. Of those a voice had put somewhere nobody
 * knows where they began before, and a film without that voice would open
 * black until its first word: they close up to what is there before them.
 */
export function postersBegin(project: Project): Frames {
  const { clips, posters, settings: { fps } } = project
  const [first] = blocksOf(clips, fps)
  if (!first) return filmEnd(project)
  const at = posters?.lines.find((pick) => pick.id === first.line)?.at
  if (at?.by !== 'voice' || Math.abs(at.from * fps - first.from) > 2 * early(fps)) return first.from
  return Math.min(first.from, filmEnd({ ...project, clips: clips.filter((c) => c.start < first.from) }))
}
const filmEnd = ({ clips, tracks }: Pick<Project, 'clips' | 'tracks'>): Frames =>
  clips.reduce((at, c) => (!c.poster && tracks.some((t) => t.id === c.trackId && t.kind === 'video') ? Math.max(at, clipEnd(c)) : at), 0)

/** Which of these places are already in their order: the longest run of them. */
function inOrder(places: readonly number[]): Set<number> {
  const runs: number[][] = []
  for (const at of places) runs.push([...runs.filter((run) => run[run.length - 1] < at).reduce((a, b) => (b.length > a.length ? b : a), []), at])
  return new Set(runs.reduce((a, b) => (b.length > a.length ? b : a), []))
}

/** The clips of each poster: asked for one poster at a time, sixty of them on six hundred clips took 10 ms at every step of a drag. */
function byLine(clips: readonly Clip[]): ReadonlyMap<string, Clip[]> {
  const of = new Map<string, Clip[]>()
  for (const c of clips) {
    if (!c.poster) continue
    const own = of.get(c.poster.line)
    if (own) own.push(c)
    else of.set(c.poster.line, [c])
  }
  return of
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

/** Everything in its time, and on the tracks it was on. */
interface InTime {
  clips: Clip[]
  removed: Clip[]
  /** The posters there were, and those there will be. */
  old: Block[]
  blocks: Block[]
}

/** The posters one after the other, by their length. `soundStays`: a song or a voice is to set their times and cannot yet. Its pieces would come apart, and nothing would put them back. */
function inTurn(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], spans: ReadonlyMap<string, PosterSpan>, soundStays: boolean): InTime {
  const { fps } = project.settings
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  const audio = new Set(project.tracks.filter((t) => t.kind === 'audio').map((t) => t.id))
  const sound = new Set(soundStays ? audio : [])
  const heard = (c: Clip): boolean => sound.has(c.trackId) || (soundStays && c.audioDetached === true)
  const removed: Clip[] = []
  let { clips } = project
  const old = blocksOf(clips, fps)
  let blocks = old

  /**
   * All that begins at a cut or after it moves with the posters there: they, and what the person put with them. On a track where that would lay two of their clips on one another nothing of theirs moves.
   * `but`: the poster whose end this is. It stays, though it began at that very cut: with its ground deleted and the rest closed up the next one begins where it does.
   * `all`: what is there for all of them too.
   * A sound that was cut in two goes as one, or there is a hole in it: with the poster it began with.
   */
  const move = (from: Frames, by: Frames, but?: string, all = false): void => {
    if (by === 0) return
    const stays = new Set(blocks.filter((b) => b.from < from || b.line === but).map((b) => b.line))
    // A song or a logo that begins with the first poster and lasts longer than it is there for all of them.
    const next = (c: Clip, on: (other: Clip) => boolean): Clip | undefined => (audio.has(c.trackId) ? clips.find(on) : undefined)
    const opens = (c: Clip): Frames => {
      const before = next(c, (b) => goesOn(b, c))
      return before ? opens(before) : c.start
    }
    const ends = (c: Clip): Frames => {
      const after = next(c, (b) => goesOn(c, b))
      return after ? ends(after) : clipEnd(c)
    }
    const whole = (c: Clip): boolean => !all && stays.size === 0 && blocks.length > 0 && opens(c) <= from + early(fps) && ends(c) > blocks[0].to
    // A clip of one frame that is over as the cut begins stands before it.
    const goes = (c: Clip): boolean => (c.poster ? !stays.has(c.poster.line) : opens(c) >= from - early(fps) && ends(c) > from && !whole(c) && !locked.has(c.trackId) && !heard(c))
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
  if (blocks.length > 0) move(blocks[0].from, Math.min(0, postersBegin(project) - old[0].from), undefined, true)

  /* Each line in turn, after the one before it. */
  const end = filmEnd(project)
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
      const from = before?.to ?? blocks[0]?.from ?? old[0]?.from ?? end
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
        // One that a song or a voice had put there has its big words on a beat or a word of it.
        const lands = row.pick.at && landing(own(line), was, { ...span, start: now.from }, fps)
        clips = clips.map((c) => (c.poster?.line === line ? timed(c, was, { from: now.from, to }, row.of, fps, lands) : c))
      }
      blocks = blocks.map((b) => (b.line === line ? { ...b, to, ...(plan[i] === 'make' ? { row: row as MadeRow } : {}) } : b))
    }
  })

  return { clips, removed, old, blocks }
}

/**
 * Each poster at the place a song or a voice gives it. What the person put
 * with a poster on a video track goes with it, and what stands after one with
 * that one's end; a clip whose sound was lifted off it stays under its sound,
 * and nothing on an audio track moves but the sound of a graphic that does.
 */
function inPlace(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], given: readonly (PosterSpan | null)[], live: boolean): InTime {
  const { fps } = project.settings
  const old = blocksOf(project.clips, fps)
  const was = new Map(old.map((b) => [b.line, b]))
  const now = new Map<string, Block>()
  rows.forEach((row, i) => {
    const { id: line } = row.pick
    const span = given[i]
    if (plan[i] === 'keep') now.set(line, was.get(line)!)
    else if (span && plan[i] !== 'away') now.set(line, { line, from: span.start, to: span.start + span.duration, ...(plan[i] === 'make' ? { row: row as MadeRow } : {}) })
  })

  const goesBy = (frame: Frames): Frames =>
    old.reduce((by, b) => {
      const to = now.get(b.line)
      if (!to || b.from - early(fps) > frame) return by
      return frame < b.to - early(fps) ? to.from - b.from : to.to - b.to
    }, 0)
  const free = new Set(project.tracks.filter((t) => t.kind === 'video' && !t.locked).map((t) => t.id))
  // Over a talk nothing of the person's moves: the posters go to the words, and the words are theirs.
  const goes = (c: Clip): Frames => (live || c.poster || c.audioDetached || !free.has(c.trackId) ? 0 : goesBy(c.start))
  // As by length: where two of theirs would come to lie on one another nothing on that track moves.
  const stuck = new Set([...(live ? [] : free)].filter((track) => {
    const own = project.clips.filter((c) => c.trackId === track && !c.poster).sort((a, b) => a.start - b.start)
    return own.some((c, i) => c.start + goes(c) < 0 || own.slice(0, i).some((o) => clipEnd(o) <= c.start && clipEnd(o) + goes(o) > c.start + goes(c)))
  }))
  const by = new Map(project.clips.map((c) => [c.id, stuck.has(c.trackId) ? 0 : goes(c)]))
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))

  const removed: Clip[] = []
  const timing = new Map(rows.flatMap((row, i) => (plan[i] === 'time' ? [[row.pick.id, { row, span: given[i]! }] as const] : [])))
  const mine = byLine(project.clips)
  const lands = new Map([...timing].map(([line, { span }]) => [line, landing(mine.get(line) ?? [], was.get(line)!, span, fps)]))
  const clips = project.clips.flatMap((c): Clip[] => {
    if (!c.poster) {
      const sound = c.forGraphic !== undefined && !isPropSound(c) && !locked.has(c.trackId)
      const frames = (sound ? by.get(c.forGraphic!) : undefined) ?? by.get(c.id)!
      return [frames === 0 ? c : { ...c, start: Math.max(0, c.start + frames) }]
    }
    const { line } = c.poster
    const to = now.get(line)
    if (!to || to.row) {
      removed.push(c)
      return []
    }
    const time = timing.get(line)
    return [time ? timed(c, was.get(line)!, to, time.row.of, fps, lands.get(line)) : c]
  })
  return { clips, removed, old, blocks: [...now.values()].sort((a, b) => a.from - b.from) }
}

/** `given`: the places of a song or a voice, null for a poster that gets none; absent, the posters go by length. `under`: new posters stay below what the person laid over the old ones. Given up where the timeline has no tracks for it, or a sticker would be the end of Build. */
export function arrange(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], { spans: given, soundStays = false, live = false, shown }: { spans?: OnClock['spans']; soundStays?: boolean; /** Over a talk (`Clock` by 'talk'). */ live?: boolean; /** The posters there with its own person on them. */ shown?: ReadonlySet<string> } = {}, under = true): Arranged {
  const { fps } = project.settings
  const spans = new Map((given ?? spansByLength(rows, fps)).flatMap((span, i) => (span ? [[rows[i].pick.id, span] as const] : [])))
  const { clips, removed, old, blocks } = given ? inPlace(project, rows, plan, given, live) : inTurn(project, rows, plan, spans, soundStays)
  const video = project.tracks.filter((t) => t.kind === 'video')
  const blockOf = (line: string): Block | undefined => blocks.find((b) => b.line === line)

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
   * A voice may be under the person's own video, and there the posters come to
   * stand over it: above all of theirs they meet there, but what lay over the
   * posters before, a logo. By length a poster is beside such a clip and never
   * on it.
   */
  const lies0 = new Map(video.map((t, i) => [t.id, i]))
  const stood = byLine(given ? project.clips : [])
  const was = new Map(given ? old.map((b) => [b.line, { ...b, on: (stood.get(b.line) ?? []).map((c) => lies0.get(c.trackId)!) }]) : [])
  const before = new Map(given ? project.clips.map((c) => [c.id, c]) : [])
  const laps = (c: Clip, { from, to }: Pick<Block, 'from' | 'to'>): boolean => c.start < to && clipEnd(c) > from
  const isLogo = (c: Clip): boolean => [...was.values()].some((b) => laps(before.get(c.id)!, b) && lies0.get(c.trackId)! > Math.max(...b.on))
  const theirs = given ? clips.filter((c) => !c.poster && lies0.has(c.trackId) && !unseen.has(c.trackId)) : []
  const logos = new Set(theirs.filter(isLogo))
  /** The lowest track a poster may lie on there. */
  const least = ({ line, from, to }: Block): number => {
    const stood = was.get(line)
    const met = theirs.filter((c) => !logos.has(c) && laps(c, { from, to }) && !(stood && laps(before.get(c.id)!, stood)))
    return Math.max(stood ? Math.min(...stood.on.map((at) => lanesNow.indexOf(video[at].id))) : 0, 1 + Math.max(-1, ...met.map(height)))
  }
  const stay = given ? blocks.filter((b) => !b.row) : []
  const mine = byLine(clips)
  const lowest = ({ line }: Block): number => Math.min(...(mine.get(line) ?? []).map(height))
  if (stay.some((b) => lowest(b) < least(b))) {
    // All of them go up together, or one would slide in under the ground of the last.
    const [own, others] = [clips.filter((c) => c.poster), clips.filter((c) => !c.poster)]
    let at = Math.max(...stay.map(least))
    for (const lane of [...new Set(own.map(height))].sort((a, b) => a - b).map((i) => lanesNow[i])) {
      const top = (): number => (under ? Math.min(lanesNow.length, ...[...logos].filter((c) => stay.some((b) => laps(c, b))).map(height)) : lanesNow.length)
      while (at < top() && (!usable.has(lanesNow[at]) || stay.some((b) => taken(lanesNow[at], b, true, others)))) at++
      const to = at < top() ? lanesNow[at] : make(at)
      for (const c of own) if (c.trackId === lane) moves.set(c.id, to)
      at++
    }
  }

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
    const meets = (lane: Lane, whom: (o: Clip) => boolean): boolean => clips.some((o) => o.start < until && clipEnd(o) > from && o !== c && whom(o) && lanesNow[height(o)] === lane)
    // A ground runs on under the next poster, and what slides in begins that little before the last one ends: a frame of 24 a second is up to three of 60.
    const strayed = (o: Clip): boolean => o.poster!.line !== c.poster!.line && o.poster!.part !== 'ground' && c.poster!.part !== 'ground' && o.start < clipEnd(c) - 2 * early(fps) && clipEnd(o) > c.start + 2 * early(fps)
    if (!meets(lanesNow[at], (o) => !o.poster || strayed(o))) continue
    const below = lanesNow[at - 1]
    moves.set(c.id, usable.has(below) && !meets(below, () => true) ? below : make(at))
  }

  /*
   * And for each new poster by itself: the free ones there are, from the ground
   * of the poster before it up, for that one runs on past its cut over whatever
   * lies below it, and up to the lowest clip of the person's that lay over the
   * posters there, a logo; and then new ones, right below that clip or on top.
   */
  function taken(lane: Lane, block: Block, ground: boolean, among: readonly Clip[] = clips): boolean {
    return among.some((c) => {
      if (lanesNow[height(c)] !== lane) return false
      // Another frame rate rounds each end by itself: two posters that meet may lie over each other by that much, or a new one would need tracks of its own.
      const beside = c.poster ? early(fps) : 0
      if (c.poster?.part === 'ground') return c.start < block.to - early(fps) - beside && clipEnd(c) > block.from + runsOn(fps) + beside
      // The next poster's parts slide in a frame early, and its other parts may not lie under this one's ground as it runs on.
      const to = c.poster && c.transitionIn ? block.to - early(fps) : ground ? groundEnds(block) : block.to
      return c.start < to - beside && clipEnd(c) > block.from + beside
    })
  }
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
    const lowest = least(block)
    const over = given
      ? theirs.filter((c) => logos.has(c) && laps(c, block) && height(c) >= lowest).map(height)
      : clips.filter((c) => !c.poster && !unseen.has(c.trackId) && c.start < block.to && clipEnd(c) > block.from && height(c) >= Math.min(...tops)).map(height)
    const logo = under ? lanesNow[Math.min(...over)] : undefined
    const ceiling = (): number => (logo === undefined ? lanesNow.length : lanesNow.indexOf(logo))
    const beside = before && sameCut(before.to, block.from, fps) && lies.has(before.line) ? lanesNow.indexOf(lies.get(before.line)!) : 0
    const low = Math.max(lowest, beside)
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
      // Nor is a label, which has none: the live face is there.
      const runs = before.row ? !before.row.poster.layout.live : asLaid(groundOf(clips, before.line)!, before.to, fps)
      return slidesIn && runs ? [block.line] : []
    })
  )
  const has = trackCount(project)
  const full = has + added > MAX_TRACKS ? { has, needs: added } : null
  if (full && under) return arrange(project, rows, plan, { spans: given, soundStays, live, shown }, false)
  return {
    clips: joined(clips, blocks, over, fps, (line) => over.has(line) || (live && !shown?.has(line))), removed, blocks, lanes, moves, order: lanesNow, over, spans, full,
    after: old.length === 0 && blocks.length > 0 && blocks[0].from > 0 && blocks[0].from === filmEnd(project)
  }
}

/** What comes later than the rest of its poster, the big words and what follows them. One laid before the mark was there is told by how it comes in. */
const comesLater = (c: Clip): boolean => c.poster!.later !== undefined || (['big', 'tail'].includes(c.poster!.part) && ['zoom-out', 'rise'].includes(c.text?.animationId ?? ''))

/** The words that stand in a poster before its big ones, read off its clips, and whether nothing does. */
export function leadIn(own: readonly Clip[]): { lead: string; alone: boolean } {
  const first = own.filter((c) => !comesLater(c))
  return { lead: first.flatMap((c) => (c.poster!.part === 'lead' && c.text ? [c.text.content] : [])).join(' '), alone: !first.some((c) => c.text || !c.solid) }
}

/** Where the big words and what follows them come in a poster's new time; nothing for one that a hand has moved. */
function landing(own: readonly Clip[], was: Block, { start, duration, bigAt: given }: PosterSpan, fps: number): (c: Clip) => Frames | undefined {
  const { lead, alone } = leadIn(own)
  const coming = (part: string): Clip[] => own.filter((c) => c.poster!.part === part && c.poster!.later !== undefined)
  // A label's last card comes with the words on it, or it is an empty bar until they do. Told by when it came, and where all came at once by its place: it was laid behind the big one's.
  const tail = coming('tail')[0]?.poster!.later
  const card = coming('big')[0]?.poster!.later === tail ? coming('shape').slice(1).at(-1) : coming('shape').find((c) => c.poster!.later === tail)
  const comes = (c: Clip, at: Frames, long: Frames): Frames => (c.poster!.part === 'tail' || (tail !== undefined && c === card) ? tailAt(at, long, fps) : at)
  const big = given ?? bigAt(lead, alone, duration, fps)
  const long = was.to - was.from
  return (c) => {
    if (!comesLater(c)) return undefined
    const { later } = c.poster!
    // One without the mark was laid by the length of its line.
    const laid = later === undefined ? comes(c, bigAt(lead, alone, long, fps), long) : later * fps
    if (Math.abs(c.start - was.from - laid) > 1.01) return undefined
    return start + comes(c, big, duration)
  }
}

/** A clip of a poster that gets another time: what ended with the poster ends with it again, and what would then be seen for no more than a blink begins sooner. */
function timed(c: Clip, was: Block, { from, to }: Pick<Block, 'from' | 'to'>, of: string, fps: number, lands?: (c: Clip) => Frames | undefined): Clip {
  const by = from - was.from
  const end = clipEnd(c) >= was.to - early(fps) ? clipEnd(c) + to - was.to : Math.min(clipEnd(c) + by, to)
  const least = Math.min(c.duration, framesAt(12, fps), Math.ceil((to - from) / 4))
  const landed = lands?.(c)
  const wanted = landed ?? c.start + by
  const start = end - wanted >= least ? wanted : Math.max(0, end - least)
  return { ...c, start, duration: end - start, poster: { ...c.poster!, of, ...(landed === undefined ? {} : { later: (start - from) / fps }) } }
}

/**
 * The posters that stay, beside the ones they stand beside now. A ground runs
 * on where the next poster slides in over it, and ends on the cut where none
 * does; one that slid in over a poster that is not there any more just begins,
 * but over a talk, which is there under every poster; one with the person of
 * the talk just begins there too, or there would be two of them.
 * A ground that was cut by hand stays as it is.
 */
function joined(clips: Clip[], blocks: readonly Block[], over: ReadonlySet<string>, fps: number, slides: (line: string) => boolean): Clip[] {
  const stays = new Map(blocks.flatMap((block, i) => (block.row ? [] : [[block.line, { ...block, runs: over.has(blocks[i + 1]?.line ?? ''), slides: slides(block.line) }]])))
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
