import { addTrack, clipEnd, type Clip, type Frames, type Project } from '../timeline'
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
 * nowhere. The grounds stand where the edit left them, and with its ground
 * gone the part furthest back stands in for it.
 *
 * Only an edit that pushes asks for this (the store's `push`). The store's
 * `update` sees where the clips were and where they are, and cannot know why:
 * some words of two posters dragged together look the same there as words that
 * a push took along, and what a person moves by hand stays where they put it.
 *
 * Where a clip of the person's would then stand on a part's track, the part
 * takes another between its neighbours in the poster: a free one, or one made
 * for it. At the most tracks there can be it stays as the edit left it.
 */
export function postersFollow(from: Project, after: Project): Project {
  const was = new Map(from.clips.map((c) => [c.id, c]))
  const left = new Map(after.clips.map((c) => [c.id, c]))
  const tracks = new Set(from.tracks.map((t) => t.id))
  const posters = new Map<string, Clip[]>()
  for (const c of from.clips) if (c.poster && left.has(c.id)) posters.set(c.poster.line, [...(posters.get(c.poster.line) ?? []), c])
  if (posters.size === 0) return after

  const goes = new Map<string, Clip>()
  for (const parts of posters.values()) {
    const back = parts.reduce((a, b) => (isBehind(from, b, a) ? b : a))
    const by = left.get(back.id)!.start - back.start
    for (const part of parts) {
      if (part.poster!.part === 'ground') continue
      const c = left.get(part.id)!
      const [start, { trackId }] = [part.start + by, part]
      // One the person had begin long before its poster has no place before the first frame.
      if (start !== c.start || trackId !== c.trackId) goes.set(c.id, { ...c, trackId, start: Math.max(0, start), duration: Math.max(1, c.duration + Math.min(0, start)) })
    }
  }
  let next = goes.size === 0 ? after : { ...after, clips: after.clips.map((c) => goes.get(c.id) ?? c) }
  // Without the tracks an earlier step of the gesture made: this one finds what it needs itself.
  if (next.tracks.some((t) => t.posters && !tracks.has(t.id))) next = { ...next, tracks: next.tracks.filter((t) => !t.posters || tracks.has(t.id)) }

  for (const { id } of [...posters.values()].flat()) {
    const part = next.clips.find((c) => c.id === id)!
    if (part.poster!.part === 'ground' || !next.clips.some((c) => isInTheWay(c, part))) continue
    const room = roomFor(next, part)
    const { start, duration } = left.get(id)!
    const stands = room ? { ...part, trackId: room.trackId } : { ...part, start, duration }
    next = { ...(room?.project ?? next), clips: next.clips.map((c) => (c === part ? stands : c)) }
  }
  return next

  /** A clip of the person's on the part's track that did not stand there as it does now. One that was laid over a part, or only got longer, is no news. */
  function isInTheWay(c: Clip, part: Clip): boolean {
    if (c.poster || c.trackId !== part.trackId || shared(c, part) === 0) return false
    const [before, partBefore] = [was.get(c.id), was.get(part.id)!]
    return !before || before.trackId !== partBefore.trackId || (shared(c, part) > shared(before, partBefore) && c.start - part.start !== before.start - partBefore.start)
  }

  function roomFor(p: Project, part: Clip): { project: Project; trackId: string } | null {
    const video = p.tracks.filter((t) => t.kind === 'video')
    const heightOf = (c: Clip): number => video.findIndex((t) => t.id === c.trackId)
    const here = heightOf(part)
    let [low, high] = [-1, video.length]
    for (const c of p.clips) {
      // The rest of its poster, and what lay over it or under it and still does.
      const before = was.get(c.id)
      if (c.poster?.line !== part.poster!.line && !(before && shared(before, was.get(part.id)!) > 0 && shared(c, part) > 0)) continue
      if (heightOf(c) < here) low = Math.max(low, heightOf(c))
      if (heightOf(c) > here) high = Math.min(high, heightOf(c))
    }
    // The next poster slides in a frame before this one ends, and a frame rate rounds each of the two.
    const taken = (trackId: string): boolean => p.clips.some((c) => c.trackId === trackId && shared(c, part) > (c.poster ? 2 * early(p.settings.fps) : 0))
    const free = [...video.slice(here + 1, high), ...video.slice(low + 1, here).reverse()].find((t) => !t.locked && !t.hidden && !t.director && !taken(t.id))
    if (free) return { project: p, trackId: free.id }
    const grown = addTrack(p, 'video', high < video.length ? { below: video[high].id } : 'top')
    const made = grown.tracks.find((t) => !p.tracks.includes(t))
    return made ? { project: { ...grown, tracks: grown.tracks.map((t) => (t === made ? { ...t, posters: true as const } : t)) }, trackId: made.id } : null
  }
}

/** Whether `a` lies further back in their poster than `b`: its ground does, then what is on the lower track. */
function isBehind(p: Project, a: Clip, b: Clip): boolean {
  const height = (c: Clip): number => (c.poster!.part === 'ground' ? -1 : p.tracks.findIndex((t) => t.id === c.trackId))
  return (height(a) - height(b) || a.start - b.start) < 0
}

/** The frames in which both are there. */
const shared = (a: Clip, b: Clip): Frames => Math.max(0, Math.min(clipEnd(a), clipEnd(b)) - Math.max(a.start, b.start))
