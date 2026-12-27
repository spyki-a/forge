/**
 * Editing more than one clip at a time.
 *
 * The timeline could select exactly one clip, had no clipboard, and had no way
 * to close a gap — so rearranging four shots meant four drags, and copying a
 * title to the end of a reel meant making a new one and retyping it. None of
 * that is exotic: it is the first ten minutes of anyone arriving from CapCut.
 *
 * Pure functions over a Project, for the same reason `withClipSpeed` and
 * `addTransition` are: the interesting part of each of these is not the click,
 * it is what happens to everything ELSE — and that is the part that has to be
 * tested rather than looked at. The store's job is to call one of these and
 * hand the result to `update()`, which makes each gesture exactly one undo
 * entry however many clips it touched.
 */

import {
  addTrack,
  addTransition,
  anchorTransition,
  clipBefore,
  clipEnd,
  findFreeSlot,
  hasHeadroom,
  isPropSound,
  isPropSoundLane,
  maxTransitionFrames,
  removeTransition,
  MAX_TRACKS,
  overlapFrames,
  overlapsOn,
  stackedSlot,
  type Clip,
  type Frames,
  type MediaAsset,
  type Project,
  type Track
} from '../timeline'
import { anySolo, audioRole } from '../render/audibility'
import { clipSpeed } from '../render/speed'
import { isAgain } from '../posters/songWhole'
import { joined } from './joined'
import { withCopiedSound } from './propSounds'

/** A fresh id in the shape the rest of the app makes them. */
export function freshId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * The fields that make a clip one the app draws itself (docs/CLIPS.md §6.4).
 *
 * The one list every guard reads, so the next self-drawn kind is one line
 * here. Each guard used to spell out its own subset, and a kind left off one
 * of them was a bug in that one place: clippings missing from the reframe
 * once caused three.
 */
export const SELF_DRAWN_FIELDS = ['text', 'paper', 'carousel', 'solid', 'title', 'moment', 'graphic'] as const
export type SelfDrawnField = (typeof SELF_DRAWN_FIELDS)[number]

/**
 * The self-drawn kinds the preview draws live, so has nothing to wait for:
 * all but solid and title, which it shows from their baked file.
 */
export const LIVE_DRAWN_FIELDS: readonly Exclude<SelfDrawnField, 'solid' | 'title'>[] = SELF_DRAWN_FIELDS.filter(
  (field): field is Exclude<SelfDrawnField, 'solid' | 'title'> => field !== 'solid' && field !== 'title'
)

/**
 * A clip that PAINTS itself from a spec rather than showing a file.
 *
 * These carry an asset that the app bakes for them, so a copy needs its own —
 * two clips sharing one baked PNG means editing the words on one silently
 * changes the other, and deleting either takes the picture out from under the
 * survivor.
 */
export function drawsItself(clip: Pick<Clip, SelfDrawnField>): boolean {
  return SELF_DRAWN_FIELDS.some((field) => Boolean(clip[field]))
}

/**
 * Something drawn OVER the picture: words, a title, a graphic, clippings, the
 * card ring, a moment, a Library sticker or prop. Not a colour card and not an
 * adjustment layer, though both are the app's own stills too (`library`).
 */
function isOverlay(project: Project, clip: Clip): boolean {
  if (clip.solid || clip.adjustment) return false
  if (drawsItself(clip)) return true
  return project.assets.find((a) => a.id === clip.assetId)?.library === true
}

/**
 * Where a new colour card goes (Round 5 item 4): UNDER the overlays already
 * at that moment, so the words it is for sit on it, and over the footage.
 *
 * The lowest overlay's track is the ceiling and the highest track under it
 * with footage at that time the floor; the first free, unlocked, shown lane strictly
 * between them takes the card, and when there is none a track is made
 * directly under that overlay (`addTrack`'s `below`). Null when nothing
 * overlays that moment, or at the track ceiling with no lane free: the caller
 * then places the card as it always did (`stackOverlay`), on top. The time
 * never moves.
 */
export function cardSlot(
  project: Project,
  desired: Frames,
  duration: Frames
): { project: Project; trackId: string; start: Frames } | null {
  const start = Math.max(0, desired)
  const lanes = project.tracks.filter((t) => t.kind === 'video')
  const busy = (trackId: string): Clip[] => overlapsOn(project, trackId, start, duration)
  const ceiling = lanes.findIndex((t) => busy(t.id).some((c) => isOverlay(project, c)))
  if (ceiling < 0) return null
  let floor = -1
  for (let i = ceiling - 1; i >= 0; i--) {
    if (busy(lanes[i].id).some((c) => !isOverlay(project, c))) {
      floor = i
      break
    }
  }
  for (let i = floor + 1; i < ceiling; i++) {
    const lane = lanes[i]
    if (!lane.locked && !lane.hidden && !lane.director && busy(lane.id).length === 0) return { project, trackId: lane.id, start }
  }
  // At the track limit addTrack adds nothing, and the answer is null.
  const grown = addTrack(project, 'video', { below: lanes[ceiling].id })
  const added = grown.tracks.find((t) => !project.tracks.includes(t))
  return added ? { project: grown, trackId: added.id, start } : null
}

/**
 * A fresh record of its own for a copy of `clip` that draws itself (a paste,
 * the right half of a split), or null for a clip over real media, which keeps
 * sharing its file because that is what a shared file means.
 *
 * Two clips over one generated record was the bug: a draw lands by repointing
 * the record, so whichever was drawn last set the picture of both. The copy
 * keeps the source's path until its own draw lands, so an export in between
 * still finds a picture.
 */
export function ownAssetFor(project: Pick<Project, 'assets'>, clip: Clip): MediaAsset | null {
  if (!drawsItself(clip)) return null
  const source = project.assets.find((a) => a.id === clip.assetId)
  return source ? { ...source, id: freshId('asset') } : null
}

/* ---------------------------------------------------- transitions by hand */

/**
 * How many frames `clip` may play longer at its tail without showing anything
 * it does not have (Round 4 item 11): any number for a still the app shows
 * from one picture (a photo, a colour card, a title, words) or a held frame,
 * none for a run of drawn frames (clippings, a Card ring, a moment, a graphic,
 * moving words) or a speed ramp (a longer ramp is a re-timed one, not a tail),
 * and for footage the frames left in its file at its speed.
 */
export function tailRoom(project: Pick<Project, 'assets'>, clip: Clip): Frames {
  const asset = project.assets.find((a) => a.id === clip.assetId)
  if (clip.ramp) return 0
  if (asset?.kind === 'image') {
    // A drawn clip the preview draws live runs frames, plain words aside.
    const run = Boolean(asset.frames) || (LIVE_DRAWN_FIELDS.some((field) => Boolean(clip[field])) && !clip.text)
    return run ? 0 : Infinity
  }
  // No record (a bare test fixture) or a held frame: nothing runs out.
  if (!asset || clip.hold) return Infinity
  if (!hasHeadroom(clip, asset, 0)) return 0
  // The estimate from the speed, then put right against the rule itself.
  let room = Math.max(0, Math.floor((asset.durationFrames - clip.inPoint) / clipSpeed(clip)) - clip.duration)
  while (room > 0 && !hasHeadroom(clip, asset, room)) room--
  while (hasHeadroom(clip, asset, room + 1)) room++
  return room
}

/**
 * Whether a transition of `frames` on `clip`, put on by hand where it has none,
 * can take its overlap from the clip before's tail (`anchorTransition`), so
 * nothing on any track moves: there is a clip before on the track, it ends
 * exactly where this one starts (not a gap, not a stack), and it has the room
 * (`tailRoom`) for the whole overlap.
 */
export function canAnchor(project: Project, clip: Clip, frames: Frames): boolean {
  const previous = clipBefore(project, clip)
  if (!previous || clipEnd(previous) !== clip.start) return false
  const overlap = Math.max(1, Math.min(frames, maxTransitionFrames(previous, clip)))
  return tailRoom(project, previous) >= overlap
}

/**
 * A transition put on or changed by hand (Round 4 item 11).
 *
 * The clip before plays longer and nothing else moves when the transition is
 * already one made that way (`anchored`), or when there is none yet and
 * `canAnchor` holds; its length then stops where the clip before's footage
 * does. Otherwise it closes the track up as `addTransition` always has. The
 * choice is made once, by the mark, so a Length drag never switches between
 * the two halfway.
 */
export function handTransition(
  project: Project,
  clipId: string,
  transitionId: string,
  durationFrames: Frames
): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip) return project
  const existing = clip.transitionIn
  const anchored = existing ? existing.anchored === true : canAnchor(project, clip, durationFrames)
  if (!anchored) return addTransition(project, clipId, transitionId, durationFrames)

  const previous = clipBefore(project, clip)
  const already = existing?.durationFrames ?? 0
  const room = previous ? tailRoom(project, previous) : Infinity
  const frames = Math.max(1, Math.min(durationFrames, already + room))
  const next = anchorTransition(project, clipId, transitionId, frames)
  if (next === project) return project
  return {
    ...next,
    clips: next.clips.map((c) =>
      c.id === clipId && c.transitionIn ? { ...c, transitionIn: { ...c.transitionIn, anchored: true } } : c
    )
  }
}

/**
 * Cut, pressed by hand (Round 4 item 11). An anchored transition gives its
 * overlap back to the clip before, which plays as long as it did before the
 * transition, and nothing moves. An unmarked one (a rippled hand transition,
 * an automation's, an older project's) is `removeTransition`, as it always was.
 */
export function clearHandTransition(project: Project, clipId: string): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip?.transitionIn) return project
  if (clip.transitionIn.anchored !== true) return removeTransition(project, clipId)
  const previous = clipBefore(project, clip)
  const overlap = previous ? Math.min(clip.transitionIn.durationFrames, overlapFrames(previous, clip)) : 0
  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.id === clipId) {
        const { transitionIn: _removed, ...rest } = c
        return rest
      }
      if (previous && c.id === previous.id) return { ...c, duration: Math.max(1, c.duration - overlap) }
      return c
    })
  }
}

/* --------------------------------------------------------------- moving */

/**
 * Move a set of clips together, keeping their shape.
 *
 * The offset is applied to every clip, so the group arrives in the same
 * arrangement it left in — which is the whole reason to select several. It is
 * clamped as a GROUP rather than per clip: clamping each one separately at
 * frame 0 would squash the arrangement against the start of the timeline, and
 * the two clips a user had carefully placed a second apart would arrive on top
 * of each other.
 */
export function moveMany(
  project: Project,
  ids: readonly string[],
  deltaFrames: Frames
): Project {
  const moving = new Set(ids)
  const chosen = project.clips.filter((c) => moving.has(c.id))
  if (chosen.length === 0 || deltaFrames === 0) return project

  const earliest = Math.min(...chosen.map((c) => c.start))
  const shift = Math.max(deltaFrames, -earliest)
  if (shift === 0) return project

  return {
    ...project,
    clips: project.clips.map((c) =>
      moving.has(c.id) ? { ...c, start: c.start + shift } : c
    )
  }
}

/* -------------------------------------------------------------- deleting */

/** Remove clips. Gaps stay: see `rippleDelete` for why that is deliberate. */
export function removeMany(project: Project, ids: readonly string[]): Project {
  const going = new Set(ids)
  if (going.size === 0) return project
  return { ...project, clips: project.clips.filter((c) => !going.has(c.id)) }
}

/**
 * Remove clips AND close the hole each one leaves, on its own track.
 *
 * **Plain Delete deliberately leaves the gap.** Everything the automations
 * place sits on a beat, a drop or a sung word, and rippling by default would
 * drag the rest of the reel off the music — which is the same reason
 * `anchorTransition` exists. So this is the second gesture (Premiere's
 * ⇧Delete), chosen rather than assumed.
 *
 * Two rules keep it from doing damage:
 *
 * - **Only the clip's own track moves.** Rippling every track would slide a
 *   music bed and a caption that had nothing to do with the cut.
 * - **A clip that overlaps something is a LAYER and is never moved.** A grid
 *   piece, a sticker over a face: these share their frames on purpose, and
 *   sliding one to close a gap would tear the arrangement apart. The same
 *   distinction `moveClip` already makes. A prop's sound stands where its prop
 *   does and moves with that alone (propSounds.ts), so it is never moved either.
 *
 * The incoming half of a transition is NOT a layer (Round 4 item 2): it is the
 * sequence, joined to the clip before it by its own transition's frames, and
 * it moves with the clips around it; and so is that of a crossfade, and the
 * ground of a poster (joined.ts). One shift per hole: the removed clip's
 * length less its own lead (the frames it shared with the clip before, when it
 * was joined to it), for every clip on the track that starts after it and is not a
 * layer. A clip whose transition then overlaps nothing (what it was joined to
 * is gone, and nothing ends where it starts) loses the transition, and it and
 * the clips after it move back by the frames it overlapped, so nothing lands
 * on anything.
 *
 * A poster's ground alone leaves no hole: the rest of its poster stands there
 * still, and closed up the next poster came whole over its words. It goes as
 * Delete takes it.
 */
export function rippleDelete(project: Project, ids: readonly string[]): Project {
  const going = new Set(ids)
  const doomed = project.clips.filter((c) => going.has(c.id))
  if (doomed.length === 0) return project

  let clips = project.clips.filter((c) => !going.has(c.id))

  // Track by track, latest first: closing a later hole cannot then move the
  // clips an earlier hole is about to be measured against.
  const byTrack = new Map<string, Clip[]>()
  const stillStands = (ground: Clip): boolean =>
    ground.poster?.part === 'ground' && project.clips.some((c) => c.poster?.line === ground.poster!.line && !going.has(c.id) && c.start < clipEnd(ground) && clipEnd(c) > ground.start)
  for (const clip of doomed) {
    if (stillStands(clip)) continue
    byTrack.set(clip.trackId, [...(byTrack.get(clip.trackId) ?? []), clip])
  }

  for (const [trackId, removed] of byTrack) {
    const pending = [...removed].sort((a, b) => b.start - a.start)
    while (pending.length > 0) {
      const hole = pending.shift()!
      // Measured against the clips as they are now, with the one going still in
      // place: a sticker over it is a layer, the clip joined to it is not.
      const around = [...clips, hole]
      // Its lead is read where it was: nothing before it has moved, and the clip
      // it was joined to may be going too. The frames the two really shared, not
      // the transition's length: a tail trimmed in by hand shares fewer, and the
      // clips after must meet that tail, not stop short of it.
      const base = project.clips.find((other) => joined(other, hole))
      const lead = base ? overlapFrames(base, hole) : 0
      const closed = hole.duration - lead
      const moving = new Set(
        clips
          .filter((c) => c.trackId === trackId && c.start > hole.start && !layered(c, around) && !isPropSound(c))
          .map((c) => c.id)
      )
      // What each mover was joined to before the shift, and by how much.
      const joinedBy = new Map<string, Frames>()
      for (const c of clips) {
        if (!moving.has(c.id)) continue
        const base = around.find((other) => joined(other, c))
        if (base) joinedBy.set(c.id, overlapFrames(base, c))
      }
      // Not held at 0 here: a clip joined to a first clip on its track goes
      // below it for a moment, and the pass below brings it back to the hole.
      clips = clips.map((c) => (moving.has(c.id) ? { ...c, start: c.start - closed } : c))

      // A transition left with nothing to blend from: a cut, and the time back.
      const movers = clips.filter((c) => moving.has(c.id)).sort((a, b) => a.start - b.start)
      for (const mover of movers) {
        const now = clips.find((c) => c.id === mover.id)!
        const overlap = joinedBy.get(now.id)
        if (overlap === undefined) continue
        // A clip still to be taken out counts: its own hole is closed next, and
        // brings this one back onto whatever was before it.
        const underneath = [...clips, ...pending].some(
          (other) => other.id !== now.id && other.trackId === trackId && other.start <= now.start && clipEnd(other) > now.start
        )
        if (underneath) continue
        clips = clips.map((c) => {
          if (c.id === now.id) {
            const { transitionIn: _gone, ...rest } = c
            return { ...rest, start: c.start + overlap }
          }
          return moving.has(c.id) && c.start > now.start ? { ...c, start: c.start + overlap } : c
        })
      }
    }
  }

  return { ...project, clips: clips.map((c) => (c.start < 0 ? { ...c, start: 0 } : c)) }
}

/** A clip stacked on another of its track on purpose: it overlaps one it is not joined to. */
function layered(clip: Clip, among: readonly Clip[]): boolean {
  return among.some(
    (other) =>
      other.id !== clip.id &&
      other.trackId === clip.trackId &&
      clip.start < clipEnd(other) &&
      clipEnd(clip) > other.start &&
      !joined(other, clip) &&
      !joined(clip, other)
  )
}

/**
 * The empty run around `frame` on a track, or null when there is no hole.
 *
 * Clicking a gap has to select something, and a gap is not an object — so it is
 * derived on demand from its neighbours. Bounded by the clip before it and the
 * clip after it; a gap with nothing after it is the end of the track and is not
 * a hole at all, it is just where the track stops.
 */
export function gapAt(
  project: Project,
  trackId: string,
  frame: Frames
): { trackId: string; start: Frames; duration: Frames } | null {
  const lane = project.clips
    .filter((c) => c.trackId === trackId)
    .sort((a, b) => a.start - b.start)
  if (lane.length === 0) return null

  const covering = lane.find((c) => frame >= c.start && frame < clipEnd(c))
  if (covering) return null

  const after = lane.find((c) => c.start > frame)
  if (!after) return null

  const before = [...lane].reverse().find((c) => clipEnd(c) <= frame)
  const start = before ? clipEnd(before) : 0
  const duration = after.start - start
  return duration > 0 ? { trackId, start, duration } : null
}

/** Close a gap: everything after it on that track slides back by its length. */
export function closeGap(
  project: Project,
  gap: { trackId: string; start: Frames; duration: Frames }
): Project {
  if (gap.duration <= 0) return project
  return {
    ...project,
    clips: project.clips.map((c) =>
      c.trackId === gap.trackId && c.start >= gap.start + gap.duration
        ? { ...c, start: Math.max(0, c.start - gap.duration) }
        : c
    )
  }
}

/* ------------------------------------------------------------- clipboard */

export interface Clipboard {
  clips: Clip[]
  /**
   * What those clips show, as it was, and the photo of a printed picture: a
   * file can leave the project between the copy and the paste (Remove from
   * project, an Undo of its import), and a print does with its next colour. A
   * clip pasted without it could not be exported, and a project saved with one
   * could not be opened again.
   */
  assets: MediaAsset[]
  /** The sounds the copied props brought, whether they were picked or not: each goes with its prop's copy. */
  sounds?: Clip[]
  /**
   * The tracks those clips stood on, back to front. A track can leave the
   * project between the copy and the paste as well: the props' sounds' goes
   * with the last of them, a poster's with a Build or a Clear.
   */
  tracks: Track[]
  /** Where the earliest of them sat, so relative offsets survive a paste. */
  anchor: Frames
}

/** Copy, keeping each clip's offset from the earliest one in the set. */
export function copySelection(project: Project, ids: readonly string[]): Clipboard | null {
  const wanted = new Set(ids)
  const sounds = project.clips.filter((c) => isPropSound(c) && wanted.has(c.forGraphic!))
  const clips = project.clips.filter((c) => wanted.has(c.id) && !sounds.includes(c))
  if (clips.length === 0) return null
  const shown = new Set([...clips, ...sounds].map((c) => c.assetId))
  for (const { id, cutout } of project.assets) if (cutout && shown.has(id)) shown.add(cutout.of)
  return {
    clips: clips.map((c) => ({ ...c })),
    assets: project.assets.filter((a) => shown.has(a.id)),
    ...(sounds.length > 0 ? { sounds } : {}),
    tracks: project.tracks.filter((t) => clips.some((c) => c.trackId === t.id)),
    anchor: Math.min(...clips.map((c) => c.start))
  }
}

export interface PasteResult {
  project: Project
  /** The new clips' ids, so the caller can select what it just made. */
  ids: string[]
  /**
   * Clips that need a fresh asset baked, paired with the id they were copied
   * from. Baking is asynchronous and belongs to the store; deciding WHICH need
   * it is a property of the clip and belongs here.
   */
  toBake: { clipId: string; from: Clip }[]
  /** How many were not pasted: their track is gone, and there is no other for them. */
  left: number
}

/** Said when some of a paste, or a duplicate, found no place. */
export const notPastedText = (count: number): string =>
  `${count === 1 ? '1 clip was' : `${count} clips were`} not pasted: no track is free there, and the timeline already has the most it can hold (${MAX_TRACKS}).`

/**
 * Where a copy lands that cannot have its own track: at the very moment it
 * wants, on a free track of the kind or on one made for it.
 *
 * What was copied with it keeps its order back to front, so it goes between
 * the copies from the tracks behind its own and those from the tracks in front.
 * With nothing behind it that was copied too, it goes over whatever is there
 * then: a word pasted under a photo would not be seen. A muted track is no
 * place for a sound. Null when there is no such track and none can be made.
 */
function landingFor(
  project: Project,
  { tracks }: Clipboard,
  source: Clip,
  start: Frames,
  pasted: readonly { from: Clip; trackId: string }[]
): { project: Project; trackId: string; start: Frames } | null {
  const height = (c: Clip): number => tracks.findIndex((t) => t.id === c.trackId)
  const { kind } = tracks[height(source)]
  const lanes = project.tracks.filter((t) => t.kind === kind)
  const busy = (t: Track): boolean => overlapsOn(project, t.id, start, source.duration).length > 0
  let [low, high] = [-1, lanes.length]
  if (kind === 'video') {
    for (const { from, trackId } of pasted) {
      const at = lanes.findIndex((t) => t.id === trackId)
      // Of two stacked on one track the later lies over the other.
      const behind = height(from) < height(source) || (from.trackId === source.trackId && overlapFrames(from, source) > 0)
      if (behind) low = Math.max(low, at)
      else if (at >= 0 && height(from) > height(source)) high = Math.min(high, at)
    }
    // One behind may have climbed over one in front: then there is no between.
    if (high <= low) high = lanes.length
    if (low < 0) low = lanes.slice(0, high).findLastIndex(busy)
  }
  const free = lanes.slice(low + 1, high).find((t) => !t.locked && !t.hidden && !t.director && !isPropSoundLane(t) && !(kind === 'audio' && t.muted) && !busy(t))
  if (free) return { project, trackId: free.id, start }
  const above = kind === 'video' ? lanes[low + 1] : undefined
  const grown = addTrack(project, kind, above ? { below: above.id } : 'top')
  const made = grown.tracks.find((t) => !project.tracks.includes(t))
  return made ? { project: grown, trackId: made.id, start } : null
}

/**
 * Paste at a frame, keeping the arrangement.
 *
 * Every clip lands at `frame + (its own start - the anchor)`, so a pair a
 * second apart is still a second apart. Its own track first; if that lane is
 * busy at the moment it wants, the same rule the rest of the timeline uses
 * decides where it goes instead — a layer climbs (`stackedSlot`), a sequence
 * clip walks forward (`findFreeSlot`) — so a paste never silently overwrites
 * and never silently stacks something that was meant to be a cut.
 *
 * A clip whose track has gone since goes where `landingFor` says, once those
 * that have theirs are down. It used to keep the name of that track and was
 * lost: in the project, in its length and its file, and nowhere to be seen.
 *
 * And so do the clips of one poster, copied together, that find their own
 * tracks busy. They are one thing: each walking forward by itself, the ground
 * of a poster that was pasted over a talk stood behind it, seconds after its
 * words.
 */
export function pasteClipboard(
  project: Project,
  clipboard: Clipboard,
  frame: Frames
): PasteResult {
  const ids: string[] = []
  const toBake: { clipId: string; from: Clip }[] = []
  /** Each source clip's id to its copy's, so a pasted screen card can follow its pasted recording. */
  const pastedAs = new Map<string, string>()
  let next = project
  let left = 0
  const pasted: { from: Clip; trackId: string }[] = []

  const there = new Set(project.tracks.map((t) => t.id))
  const inTime = [...clipboard.clips].sort((a, b) => a.start - b.start)
  const at = (c: Clip): Frames => Math.max(0, frame + (c.start - clipboard.anchor))
  const together = new Set(inTime.filter((c) => c.poster && inTime.some((o) => o !== c && o.poster?.line === c.poster!.line)))
  const busy = (c: Clip): boolean => overlapsOn(project, c.trackId, at(c), c.duration).length > 0
  // Those without a track, back to front.
  const lost = clipboard.tracks.flatMap((t) => inTime.filter((c) => c.trackId === t.id && (!there.has(t.id) || (together.has(c) && busy(c)))))
  for (const source of [...inTime.filter((c) => !lost.includes(c)), ...lost]) {
    const id = freshId('clip')
    const wanted = at(source)

    /*
     * Was this clip stacked where it came from?
     *
     * A grid piece or a sticker overlapped its neighbours on purpose, and it
     * should still overlap them after a paste. A clip that stood alone in its
     * lane is a shot, and two shots at the same moment on one track is a
     * collision rather than a composite.
     */
    const wasLayered =
      overlapsOn(project, source.trackId, source.start, source.duration, source.id).length > 0

    const instead = lost.includes(source) ? landingFor(next, clipboard, source, wanted, pasted) : undefined
    if (instead === null) {
      left++
      continue
    }
    if (instead) next = instead.project
    const landing =
      instead ??
      (wasLayered
        ? (stackedSlot(next, source.trackId, wanted, source.duration) ?? {
            trackId: source.trackId,
            start: findFreeSlot(next, source.trackId, wanted, source.duration)
          })
        : {
            trackId: source.trackId,
            start: findFreeSlot(next, source.trackId, wanted, source.duration)
          })
    pasted.push({ from: source, trackId: landing.trackId })

    /*
     * A clip that draws itself gets an asset of its OWN.
     *
     * A text card, a colour card, a clipping, a ring, a title or a moment has
     * a generated asset — the PNG or frame sequence its spec is baked into,
     * written under the CLIP's id. Copying the clip with the same `assetId`
     * left two clips over one record: the copy's bake landed in the shared
     * record, so editing the words on either card silently redrew the other's
     * export picture, and the comment on the test below promised otherwise.
     * So the asset record is copied too, under a fresh id, and the copy's
     * bake (`toBake`, run by the store) lands there. The record keeps the
     * source's path until that bake lands, so an export in between still
     * finds a picture. A clip over real media keeps sharing its file, which
     * is what a shared file means.
     */
    const generated = drawsItself(source)
    // Its record as the project has it now, or as it was copied when it has gone since.
    const recordOf = (assetId: string | undefined): MediaAsset | undefined => [...next.assets, ...clipboard.assets].find((a) => a.id === assetId)
    const asset = recordOf(source.assetId)
    const ownAsset = asset ? ownAssetFor({ assets: [asset] }, source) : null
    const shows = [ownAsset ?? asset, recordOf(asset?.cutout?.of)]
    const back = shows.filter((a): a is MediaAsset => a !== undefined && !next.assets.includes(a))

    const copy: Clip = {
      ...source,
      id,
      ...(ownAsset ? { assetId: ownAsset.id } : {}),
      start: landing.start,
      trackId: landing.trackId,
      /*
       * A pasted clip is not the incoming half of a transition.
       *
       * `transitionIn` describes an overlap with whatever used to be before it,
       * and the copy has landed somewhere else entirely — keeping it would
       * blend the new clip against a neighbour it has no relationship with.
       */
      transitionIn: undefined,
      /*
       * A pasted sound is an ordinary sound (docs/CLIPS.md §6.14): it no
       * longer follows the graphic it was placed for, so Drop and removeClip
       * on that graphic never take it, and a move of it never shifts it.
       * A copied prop's own sound is not here but in `sounds`, below.
       */
      forGraphic: undefined,
      /*
       * A copy of a poster's clip is the person's own: with the mark, Build
       * again and Clear took it away with the poster it was copied from.
       * And so is one of the times a song is played again under them.
       */
      poster: undefined,
      ...(isAgain(source) ? { generatedBy: undefined } : {})
    }

    if (generated) toBake.push({ clipId: id, from: source })

    next = {
      ...next,
      assets: back.length > 0 ? [...next.assets, ...back] : next.assets,
      clips: [...next.clips, copy]
    }
    ids.push(id)
    pastedAs.set(source.id, id)
  }

  // Nothing landed: no edit, and no undo step.
  if (ids.length === 0) return { project, ids, toBake, left }

  /*
   * A screen card pasted with its recording frames the pasted recording
   * (docs/CLIPS.md §6.16): its `clipId` named the source, which keeps its own
   * card, so the store's realign (one card per recording) would quietly drop
   * the copy and leave the pasted recording hidden by the card's two keys. A
   * card pasted without its recording still names the source, and realign
   * removes it there, the source having its card.
   */
  next = {
    ...next,
    clips: next.clips.map((c) => {
      const data = c.graphic?.data
      if (!ids.includes(c.id) || data?.template !== 'screen-card') return c
      const to = pastedAs.get(data.clipId)
      return to ? { ...c, graphic: { ...c.graphic!, data: { ...data, clipId: to } } } : c
    })
  }

  for (const sound of clipboard.sounds ?? []) {
    const was = clipboard.clips.find((c) => c.id === sound.forGraphic)
    const copy = was && next.clips.find((c) => c.id === pastedAs.get(was.id))
    const file = [...next.assets, ...clipboard.assets].find((a) => a.id === sound.assetId)
    if (was && copy && file) next = withCopiedSound(next, sound, file, was, copy)
  }

  return { project: next, ids, toBake, left }
}

/**
 * Duplicate in place: each copy lands directly after the clip it came from.
 *
 * Distinct from copy-then-paste, which lands at the playhead. ⌘D means *one
 * more of these, here* — the gesture for repeating a sticker down a reel or
 * doubling a beat — so the anchor is the end of the selection rather than
 * wherever the playhead happens to be.
 */
export function duplicateSelection(project: Project, ids: readonly string[]): PasteResult {
  const clipboard = copySelection(project, ids)
  if (!clipboard) return { project, ids: [], toBake: [], left: 0 }
  const last = Math.max(...clipboard.clips.map(clipEnd))
  return pasteClipboard(project, clipboard, last)
}

/* --------------------------------------------------------- detach audio */

/**
 * Why a detach did not happen — each one is a different thing to tell someone.
 *
 * This was a bare `null`, and the store read every null as "that clip has no
 * sound", so a clip that plainly had sound, refused only because there was no
 * room for it, was told it had none. Found by the B1 review.
 */
export type DetachRefusal = 'no-clip' | 'no-sound' | 'already-detached' | 'no-room'

export type DetachResult =
  | {
      ok: true
      project: Project
      /** The audio clip that now carries the sound. */
      audioClipId: string
    }
  | { ok: false; reason: DetachRefusal }

/** What to tell someone whose detach was refused — one sentence per reason. */
export function detachRefusalMessage(reason: DetachRefusal): string {
  switch (reason) {
    case 'no-clip':
      return 'That clip is no longer on the timeline'
    case 'no-sound':
      return 'That clip has no sound of its own to detach'
    case 'already-detached':
      return 'That clip’s sound is already detached — “Restore its own sound” puts it back'
    case 'no-room':
      return `There is no free audio track under that clip, and the timeline already has the most tracks it can hold (${MAX_TRACKS}). Clear a lane or remove a track, then detach again.`
  }
}

/**
 * A clip's sound as a clip of its own on the audio track `on.trackId`, playing
 * `on.assetId`: everything that describes the sound and nothing that describes
 * the picture. For Detach audio and for each half of Split vocals and music
 * (splitVocals.ts), so the two cannot come to carry different things. The
 * fades are the clip's own unless `fades` says otherwise.
 */
export function soundOf(
  clip: Clip,
  on: Pick<Clip, 'id' | 'assetId' | 'trackId'>,
  fades: Pick<Clip, 'fadeIn' | 'fadeOut'> = clip
): Clip {
  const envelope = clip.keyframes?.volume
  return {
    id: on.id,
    assetId: on.assetId,
    trackId: on.trackId,
    start: clip.start,
    duration: clip.duration,
    inPoint: clip.inPoint,
    volume: clip.volume,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...(clip.speed !== undefined ? { speed: clip.speed } : {}),
    ...(envelope && envelope.length > 0 ? { keyframes: { volume: envelope } } : {}),
    ...(fades.fadeIn !== undefined ? { fadeIn: fades.fadeIn } : {}),
    ...(fades.fadeOut !== undefined ? { fadeOut: fades.fadeOut } : {}),
    ...(clip.voice ? { voice: clip.voice } : {}),
    // A muted clip's sound stays muted when it is lifted off.
    ...(clip.muted ? { muted: true } : {})
  }
}

/**
 * Lift a video clip's sound onto an audio track of its own.
 *
 * The gesture every editor has and this one did not: the picture and the sound
 * of a shot are two things once you want to cut them differently — the audio
 * running under the next shot (a J- or L-cut), or the voice kept while the
 * picture is replaced by b-roll. Until now a clip's sound was welded to its
 * picture.
 *
 * The new clip takes everything that describes the SOUND — asset, in-point,
 * length, speed, fader, envelope, fades, voice effect — and nothing that
 * describes the picture. It lands at exactly the same frame, because audio one
 * frame off its picture is lip-sync drift; so a lane with room for it at
 * exactly that span is used if there is one, and otherwise a new audio track
 * is made rather than sliding the sound later to find room.
 *
 * The original keeps its fader and envelope untouched and is marked
 * `audioDetached`, which the render and the preview both treat as "skip this
 * clip's sound". Not `volume: 0`: the render keeps a zero-volume clip that has
 * an envelope (`volume === 0 && !hasEnvelope` is the guard), so zeroing the
 * fader would leave a drawn envelope still speaking in the file. And leaving
 * the original's level alone is what lets it be reattached exactly as it was.
 *
 * **The sound plays as it did.** A lane is only used if the sound would be
 * heard the same way on it, which rules out three that looked free:
 *
 * - a **muted** lane, where the lifted sound would simply vanish — the
 *   detach would look like it had thrown the sound away (the B1 review);
 * - a lane on the wrong side of a **solo**: with the picture's track soloed,
 *   an unsoloed lane silences the sound; with something else soloed, a soloed
 *   lane makes it suddenly audible. A new lane copies the picture track's solo;
 * - a lane in the wrong **part of the mix**. A video track's sound is dialogue
 *   (`audioRole`) — what a ducked music bed steps back for. On an ordinary
 *   lane it would stop being dialogue and the music would stop ducking under
 *   the vows. So the lane must be a dialogue lane already, or an empty,
 *   unducked one that becomes one; a lane with other clips on it is never
 *   re-roled, because that would change how THOSE clips mix.
 *
 * The picture track's mute and hidden do not follow the sound. Detaching is
 * how a sound is taken out from under its picture's track.
 *
 * Refuses, and says which, when there is no clip, no sound of its own (a
 * still, a silent file, a clip on an audio track already), the sound is
 * already detached, or there is no room at the track limit.
 */
export function detachAudio(project: Project, clipId: string): DetachResult {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip) return { ok: false, reason: 'no-clip' }
  if (clip.audioDetached) return { ok: false, reason: 'already-detached' }
  const track = project.tracks.find((t) => t.id === clip.trackId)
  const asset = project.assets.find((a) => a.id === clip.assetId)
  if (!track || track.kind !== 'video' || !asset?.hasAudio || asset.kind === 'image') {
    return { ok: false, reason: 'no-sound' }
  }

  const soloing = anySolo(project.tracks)
  const soloed = track.solo === true
  const empty = (t: Track): boolean => !project.clips.some((c) => c.trackId === t.id)
  /*
   * A lane free for EXACTLY this span, or a new one.
   *
   * `findFreeSlot` would slide the sound later until it fitted, which is the
   * one thing this must never do.
   */
  let next = project
  let lane = next.tracks.find(
    (t) =>
      t.kind === 'audio' &&
      !isPropSoundLane(t) &&
      !t.locked &&
      !t.muted &&
      (!soloing || (t.solo === true) === soloed) &&
      (audioRole(t) === 'dialogue' || (t.duck !== true && empty(t))) &&
      overlapsOn(next, t.id, clip.start, clip.duration).length === 0
  )
  if (!lane) {
    const grown = addTrack(next, 'audio')
    // At the track limit there is nowhere to put it, and a detach that quietly
    // stacked the sound onto a busy lane would be worse than refusing.
    if (grown === next) return { ok: false, reason: 'no-room' }
    next = grown
    lane = next.tracks[next.tracks.length - 1]
  }
  const laneId = lane.id
  const laneSolo = soloing && soloed

  const audioClipId = freshId('audio')
  const sound = soundOf(clip, { id: audioClipId, assetId: clip.assetId, trackId: laneId })

  return {
    ok: true,
    audioClipId,
    project: {
      ...next,
      tracks: next.tracks.map((t) =>
        t.id === laneId ? { ...t, dialogue: true, ...(laneSolo ? { solo: true } : {}) } : t
      ),
      clips: [
        ...next.clips.map((c) => (c.id === clipId ? { ...c, audioDetached: true } : c)),
        sound
      ]
    }
  }
}

/**
 * Give a clip its own sound back.
 *
 * Only the flag is cleared; the detached audio clip is left where it is, since
 * it may have been cut or moved on purpose and deleting someone's edit to undo
 * a different one is not a thing to do silently. If both are then heard, the
 * clip menu says so and deleting the spare is one keypress.
 */
export function reattachAudio(project: Project, clipId: string): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip?.audioDetached) return project
  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.id !== clipId) return c
      const { audioDetached: _gone, ...rest } = c
      return rest
    })
  }
}

/* ------------------------------------------------------------ voice-over */

export interface TakeResult {
  project: Project
  clipId: string
  trackId: string
}

/**
 * Put a recorded take on the timeline exactly where it was spoken.
 *
 * At the frame recording began, on the track that was armed — the whole point
 * of recording into the edit is that what you said lands under the picture you
 * said it to. If that track is busy for the take's span, a new audio track is
 * made rather than sliding the take along to find room: a voice-over a second
 * late is a voice-over talking about the wrong shot.
 *
 * The track it lands on is marked as speech, so music marked to duck steps
 * back for it — which is what a voice-over is for, and what nobody should have
 * to remember to switch on.
 */
export function placeTake(
  project: Project,
  armedTrackId: string,
  asset: MediaAsset,
  startFrame: Frames
): TakeResult | null {
  const start = Math.max(0, Math.round(startFrame))
  const duration = Math.max(1, Math.round(asset.durationFrames))

  let next: Project = project.assets.some((a) => a.id === asset.id)
    ? project
    : { ...project, assets: [...project.assets, asset] }

  const armed = next.tracks.find((t) => t.id === armedTrackId && t.kind === 'audio' && !t.locked)
  let lane =
    armed && overlapsOn(next, armed.id, start, duration).length === 0 ? armed : undefined

  if (!lane) {
    const grown = addTrack(next, 'audio')
    if (grown === next) return null
    next = grown
    lane = next.tracks[next.tracks.length - 1]
  }

  const trackId = lane.id
  const clipId = freshId('vo')
  const clip: Clip = {
    id: clipId,
    assetId: asset.id,
    trackId,
    start,
    duration,
    inPoint: 0,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }

  return {
    clipId,
    trackId,
    project: {
      ...next,
      tracks: next.tracks.map((t) => (t.id === trackId ? { ...t, dialogue: true } : t)),
      clips: [...next.clips, clip]
    }
  }
}
