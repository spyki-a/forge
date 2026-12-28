import { addTrack, clipEnd, type Clip, type Frames, type Project, type Track } from '../timeline'
import { early } from './arrange'

/**
 * A poster is one thing to an edit that closes or opens a gap along a track
 * (a speed, Ripple delete, Close gap, a transition, a crossfade): it goes
 * where its ground goes. Such an edit moves one track alone and a poster
 * stands on many, so a talk sped up on V1 took every ground with it and left
 * the words, the pictures and their sounds where they were.
 *
 * `from`: the project before the edit, or before the gesture it is a step of.
 * Each part goes as far as its ground has gone since, and so keeps its distance
 * from it, whatever that was; a part whose own track alone was pushed goes
 * nowhere.
 *
 * The posters that stand one after the other are a row, on the track most of
 * their grounds are on, and those grounds stand where the edit left them. One
 * of the row whose ground is on another track, or gone, goes as that track goes
 * where it stands, its ground too: a line mended after a dissolve into its
 * poster is laid on a track above the talk, and with the next pause cut out of
 * the talk that poster stayed behind and lay over the one after it. A poster
 * that stands by itself goes with its own ground, or with that gone with the
 * part furthest back.
 *
 * Only an edit that pushes asks for this (the store's `push`). The store's
 * `update` sees where the clips were and where they are, and cannot know why:
 * some words of two posters dragged together look the same there as words that
 * a push took along, and what a person moves by hand stays where they put it.
 *
 * A poster of a talk goes by its words, and stands where they are when this is
 * asked (`talkStays`, `talkFollows`). Only a clip that was pushed onto a part of
 * one is this one's to mend.
 *
 * Where a clip of the person's would then stand on a part's track, the part
 * takes another between its neighbours in the poster: a free one, or one made
 * for it. At the most tracks there can be it stays as the edit left it.
 */
export function postersFollow(from: Project, after: Project): Project {
  const was = new Map(from.clips.map((c) => [c.id, c]))
  const left = new Map(after.clips.map((c) => [c.id, c]))
  const tracks = new Set(from.tracks.map((t) => t.id))
  const { posters, row } = standing(from)
  if (posters.length === 0) return after

  const goes = new Map<string, Clip>()
  const wentOf = (c: Clip): Frames => left.get(c.id)!.start - c.start
  for (const { place, leads, inRow, parts } of posters.filter((one) => !one.stays)) {
    const there = parts.filter((c) => left.has(c.id))
    if (there.length === 0) continue
    const by = leads && left.has(place.id) ? wentOf(place) : ((inRow ? alongRow(place) : null) ?? wentOf(there.reduce((a, b) => (isBehind(from, b, a) ? b : a))))
    for (const part of there) {
      const c = left.get(part.id)!
      const [start, { trackId }] = [part.start + by, part]
      // One the person had begin long before its poster has no place before the first frame. What it loses there is told from the clip as the gesture found it, or a slider wears it away, a little more at every step.
      if (start !== c.start || trackId !== c.trackId) goes.set(c.id, { ...c, trackId, start: Math.max(0, start), duration: Math.max(1, Math.max(c.duration, part.duration) + Math.min(0, start)) })
    }
  }
  let next = goes.size === 0 ? after : { ...after, clips: after.clips.map((c) => goes.get(c.id) ?? c) }
  // Without the tracks an earlier step of the gesture made: this one finds what it needs itself. One that the talk's posters were just laid on is theirs.
  const used = new Set(next.clips.map((c) => c.trackId))
  const spare = (t: Track): boolean => t.posters === true && !tracks.has(t.id) && !used.has(t.id)
  if (next.tracks.some(spare)) next = { ...next, tracks: next.tracks.filter((t) => !spare(t)) }

  for (const { id } of posters.flatMap(({ parts }) => parts.filter((c) => left.has(c.id)))) {
    const part = next.clips.find((c) => c.id === id)!
    if (!next.clips.some((c) => isInTheWay(c, part))) continue
    const room = roomFor(next, part)
    const { start, duration } = left.get(id)!
    const stands = room ? { ...part, trackId: room.trackId } : { ...part, start, duration }
    next = { ...(room?.project ?? next), clips: next.clips.map((c) => (c === part ? stands : c)) }
  }
  return next

  /** How far the track of the row went where this stood: as the end of what was before it there, or with that taken out as what comes after it. */
  function alongRow({ start }: Clip): Frames | null {
    const lane = from.clips.filter((c) => c.trackId === row).sort((a, b) => a.start - b.start)
    const before = lane.findLast((c) => c.start < start)
    if (!before) return 0
    const still = left.get(before.id)
    if (still) return clipEnd(still) - clipEnd(before)
    const next = lane.find((c) => c.start >= start && left.has(c.id))
    return next ? wentOf(next) : null
  }

  /**
   * A clip of the person's on the part's track that did not stand there as it
   * does now. One that was laid over the part is no news, and nor is one that a
   * transition put on the part made longer (`handTransition`): it is joined to
   * it. One that was slowed down until it ran into the part is: two on one
   * track at once are heard as a crossfade, and its sound faded out under it.
   */
  function isInTheWay(c: Clip, part: Clip): boolean {
    if (c.poster || c.trackId !== part.trackId || shared(c, part) === 0) return false
    const [before, partBefore] = [was.get(c.id), was.get(part.id)!]
    if (!before || before.trackId !== partBefore.trackId) return true
    if (c.start - part.start !== before.start - partBefore.start) return shared(c, part) > shared(before, partBefore)
    return shared(before, partBefore) === 0 && part.transitionIn === partBefore.transitionIn
  }

  function roomFor(p: Project, part: Clip): { project: Project; trackId: string } | null {
    const video = p.tracks.filter((t) => t.kind === 'video')
    const heightOf = (c: Clip): number => video.findIndex((t) => t.id === c.trackId)
    const here = heightOf(part)
    // The next poster slides in a frame before this one ends, and a frame rate rounds each of the two: that much is beside it, and not over it.
    const beside = (c: Clip): Frames => (c.poster ? 2 * early(p.settings.fps) : 0)
    let [low, high] = [-1, video.length]
    for (const c of p.clips) {
      // The rest of its poster, and what lay over it or under it and still does.
      const before = was.get(c.id)
      if (c.poster?.line !== part.poster!.line && !(before && shared(before, was.get(part.id)!) > beside(c) && shared(c, part) > beside(c))) continue
      if (heightOf(c) < here) low = Math.max(low, heightOf(c))
      if (heightOf(c) > here) high = Math.min(high, heightOf(c))
    }
    const taken = (trackId: string): boolean => p.clips.some((c) => c.trackId === trackId && shared(c, part) > beside(c))
    const free = [...video.slice(here + 1, high), ...video.slice(low + 1, here).reverse()].find((t) => !t.locked && !t.hidden && !t.director && !taken(t.id))
    if (free) return { project: p, trackId: free.id }
    const grown = addTrack(p, 'video', high < video.length ? { below: video[high].id } : 'top')
    const made = grown.tracks.find((t) => !p.tracks.includes(t))
    return made ? { project: { ...grown, tracks: grown.tracks.map((t) => (t === made ? { ...t, posters: true as const } : t)) }, trackId: made.id } : null
  }
}

/** A poster before the edit. */
interface Standing {
  /** What says where it stands: its ground, or with that gone the first of the others. */
  place: Clip
  /** That is a ground of the row. */
  leads: boolean
  /** It stands in the row, by itself or against others that do. */
  inRow: boolean
  /** It is on its words, and not in the row. */
  stays?: true
  /** What goes where the poster goes: all of it but a ground of the row, which stands where the edit left it. */
  parts: Clip[]
}

/** The posters, and the track of their row: the one most grounds are on, and of two with as many the one that was not made for posters, or the lower. */
function standing(p: Project): { posters: Standing[]; row: string | undefined } {
  const { fps } = p.settings
  const lines = new Map<string, Clip[]>()
  const talks = new Map<string, Clip[]>()
  for (const c of p.clips) if (c.poster) (c.poster.talk ? talks : lines).set(c.poster.line, [...((c.poster.talk ? talks : lines).get(c.poster.line) ?? []), c])
  const isGround = (c: Clip): boolean => c.poster!.part === 'ground'
  const all = [...lines.values()].map((own) => ({ own, place: own.find(isGround) ?? own.reduce((a, b) => (b.start < a.start ? b : a)) })).sort((a, b) => a.place.start - b.place.start)
  const grounds = (trackId: string): number => all.filter(({ place }) => isGround(place) && place.trackId === trackId).length
  const row = p.tracks.filter((t) => grounds(t.id) > 0).sort((a, b) => grounds(b.id) - grounds(a.id) || Number(a.posters ?? false) - Number(b.posters ?? false))[0]?.id

  const posters: Standing[] = []
  let [run, end]: [Standing[], Frames] = [[], -Infinity]
  for (const { own, place } of all) {
    const leads = isGround(place) && place.trackId === row
    const one: Standing = { place, leads, inRow: leads, parts: leads ? own.filter((c) => !isGround(c)) : own }
    // The next one slides in a frame early, and a frame rate rounds each of the two.
    if (place.start > end + 2 * early(fps)) run = []
    run.push(one)
    if (run.some((o) => o.leads)) for (const o of run) o.inRow = true
    end = Math.max(run.length > 1 ? end : -Infinity, ...(isGround(place) ? [place] : own).map(clipEnd))
    posters.push(one)
  }
  for (const parts of talks.values()) posters.push({ place: parts[0], leads: false, inRow: false, stays: true, parts })
  return { posters, row }
}

/** `after` a push along a track that parts of the talk's posters are on as well: they stand where they stood. */
export function talkStays(before: Project, after: Project): Project {
  const stood = new Map(before.clips.flatMap((c) => (c.poster?.talk ? [[c.id, c.start] as const] : [])))
  const strayed = (c: Clip): boolean => stood.has(c.id) && stood.get(c.id) !== c.start
  return after.clips.some(strayed) ? { ...after, clips: after.clips.map((c) => (strayed(c) ? { ...c, start: stood.get(c.id)! } : c)) } : after
}

/** Whether `a` lies further back in their poster than `b`: its ground does, then what is on the lower track. */
function isBehind(p: Project, a: Clip, b: Clip): boolean {
  const height = (c: Clip): number => (c.poster!.part === 'ground' ? -1 : p.tracks.findIndex((t) => t.id === c.trackId))
  return (height(a) - height(b) || a.start - b.start) < 0
}

/** The frames in which both are there. */
const shared = (a: Clip, b: Clip): Frames => Math.max(0, Math.min(clipEnd(a), clipEnd(b)) - Math.max(a.start, b.start))
