import { extOf } from '../media'
import { clipEnd, type Clip, type Frames, type MediaAsset } from '../timeline'
import { isFullFrameMask } from './mask'
import { clipBox } from './plan'

/**
 * Which clips keep a media player in the preview.
 *
 * One player per clip, never one per file: two clips of one file can be on
 * screen at once, each at its own moment, speed and level. A player was kept
 * until its clip left the project, so an edit played through held one for
 * every clip it had shown (200 videos of a 300-clip edit, measured in the test
 * page), each with its decoder and its open file. Now those far from the
 * playhead are released, and one that is needed again is made again.
 *
 * Frame arithmetic only; what is released, and how, is Preview.tsx's.
 */

/**
 * How many of the nearest video clips keep their player, whatever the distance.
 *
 * Chosen, not measured: high enough that a short edit keeps every one, because
 * a jump back to a released clip shows nothing until its file has opened again.
 * It counts pictures of 1920x1080, whichever way up: see `playerWeight`.
 */
export const PLAYERS_KEPT_VIDEO = 48
/** The same for sound clips: fewer, because a sound is opened before it is reached. */
export const PLAYERS_KEPT_AUDIO = 24
/** How far ahead of the playhead a clip already counts as needed. */
export const PLAYERS_AHEAD_SECONDS = 3
/** The most clips opened early in one go, so a fast-cut edit does not open many large files at once. */
export const PLAYERS_AHEAD_MAX = 4

/**
 * How many of the places kept a video's player takes. An open player holds some
 * decoded pictures of its film, and one of 4K is as large as four of 1920x1080.
 * A reel of forty pieces of 4K kept every piece that had played open, which is
 * what 160 of the ordinary ones hold. A smaller picture takes a whole place too:
 * it is a decoder and an open file all the same.
 */
export function playerWeight(asset: Pick<MediaAsset, 'width' | 'height'> | undefined): number {
  return Math.max(1, ((asset?.width ?? 0) * (asset?.height ?? 0)) / (1920 * 1080))
}

const aheadFrames = (fps: number): Frames => Math.round(PLAYERS_AHEAD_SECONDS * fps)

/** Frames from `frame` to the nearest frame the clip covers: 0 while it covers it. */
function distanceTo(clip: Clip, frame: Frames): Frames {
  if (frame < clip.start) return clip.start - frame
  return Math.max(0, frame - clipEnd(clip) + 1)
}

/**
 * The clips whose player stays, by id.
 *
 * A clip is held when it covers `frame`, when it is among the `kept` nearest,
 * each counted by its `weight`, or when it starts within the ahead window. With a loop, each of the three is
 * asked from the loop's start as well (`loopStart`, null with no loop): a
 * loop's return is a jump that nothing else announces. A clip a held clip is
 * shaped by is held too, wherever it stands on the timeline.
 */
export function heldPlayers(
  clips: readonly Clip[],
  frame: Frames,
  fps: number,
  loopStart: Frames | null,
  kept: number,
  weight: (clip: Clip) => number = () => 1
): Set<string> {
  const ahead = aheadFrames(fps)
  const from = loopStart === null ? [frame] : [frame, loopStart]
  const nearestFirst = clips
    .map((clip) => ({ clip, distance: Math.min(...from.map((f) => distanceTo(clip, f))) }))
    .sort((a, b) => a.distance - b.distance)

  const held = new Set<string>()
  let taken = 0
  for (const { clip, distance } of nearestFirst) {
    const soon = from.some((f) => clip.start > f && clip.start <= f + ahead)
    taken += weight(clip)
    if (taken > kept && distance > 0 && !soon) continue
    held.add(clip.id)
    if (clip.matte) held.add(clip.matte.clipId)
  }
  return held
}

/** The clips that start within the ahead window, nearest first. */
export function playersAhead(clips: readonly Clip[], frame: Frames, fps: number): Clip[] {
  const last = frame + aheadFrames(fps)
  return clips.filter((clip) => clip.start > frame && clip.start <= last).sort((a, b) => a.start - b.start)
}

type Shown = { clip: Clip; asset: MediaAsset }
type Canvas = { width: number; height: number }

/** From so much of the frame on, a clip is the picture that is looked at, and not one beside another or on top of it. */
const MOST_OF_IT = 0.75

/** Stands on most of the frame, and nothing of what is below is seen through it. The film's own shape is not asked: a wide one in a tall frame has black over it and under it, and is the picture all the same. */
function takesFrame({ clip, asset }: Shown, canvas: Canvas): boolean {
  if (clip.matte || clip.key || asset.matte || (clip.mask?.mode === 'reveal' && !isFullFrameMask(clip.mask))) return false
  const { x, y, width, height, opacity } = clipBox(clip, canvas)
  const [across, down] = [Math.min(canvas.width, x + width) - Math.max(0, x), Math.min(canvas.height, y + height) - Math.max(0, y)]
  return opacity === 1 && across > 0 && down > 0 && across * down >= MOST_OF_IT * canvas.width * canvas.height
}

/** Covers the frame to its edges at this frame of the timeline, and for certain. Of a still only what can have no clear part: a photo, a whole colour card. */
function hidesTheRest(shown: Shown, frame: Frames, canvas: Canvas): boolean {
  const { clip, asset } = shown
  if (!takesFrame(shown, canvas) || clip.transform.rotation || clip.keyframes?.rotation || clip.keyframes?.opacity || clip.path) return false
  if (clip.transitionIn && frame < clip.start + clip.transitionIn.durationFrames) return false
  if (asset.kind !== 'video' && !(clip.solid ? clip.solid.opacity >= 1 && !clip.solid.shape : ['jpg', 'jpeg', 'heic', 'heif'].includes(extOf(asset.source ?? asset.path)))) return false
  const box = clipBox(clip, canvas)
  let [width, height] = [box.width, box.height]
  if (box.fit === 'contain') {
    const picture = clip.crop ?? asset
    if (!picture.width || !picture.height) return false
    const fit = Math.min(box.width / picture.width, box.height / picture.height)
    ;[width, height] = [picture.width * fit, picture.height * fit]
  }
  // In the middle of its box. A pixel is nobody's black bar.
  const [left, top] = [box.x + (box.width - width) / 2, box.y + (box.height - height) / 2]
  return left <= 1 && top <= 1 && left + width >= canvas.width - 1 && top + height >= canvas.height - 1
}

/**
 * The films the frame would be black without, of the clips that are on (the
 * lowest first): each that takes most of the frame, down to the first clip that
 * hides what is below it. For one of these the picture before it is kept a moment
 * (playersInStep.ts, `waits`); a small one, or one behind a photo, was waited
 * for as well, and the whole canvas stood still for it.
 *
 * They come in groups: the frame is black where none of a group has a picture.
 * One that takes the frame is a group by itself. Where none does, and nothing
 * hides what is below, all of them together are one: a film made a little
 * smaller, or two side by side, black at every click, and yet neither of two
 * waits for the other.
 */
export function filmsSeen<T extends Shown>(on: readonly T[], frame: Frames, canvas: Canvas): T[][] {
  const [seen, others]: [T[][], T[]] = [[], []]
  for (const shown of [...on].reverse()) {
    if (shown.asset.kind === 'video') {
      if (takesFrame(shown, canvas)) seen.push([shown])
      else others.push(shown)
    }
    if (hidesTheRest(shown, frame, canvas)) return seen
  }
  return seen.length === 0 && others.length > 0 ? [others] : seen
}

/** The file a player was made on, and whether that file was missing at the time. */
export interface MadeFrom {
  path: string
  offline: boolean
}

/**
 * Whether a player no longer shows its clip's file, so a new one must be made.
 *
 * A project opened with its files missing makes its players on dead paths, and
 * a player that failed to load never tries again. Relink (or a redraw) then
 * changes the file's path, or only clears "offline" at the same one. One way
 * on purpose: a file that goes missing at its own path keeps its player,
 * because the "Media offline" card covers it.
 */
export function playerStale(made: MadeFrom | undefined, path: string, offline: boolean | undefined): boolean {
  if (!made) return false
  return made.path !== path || (made.offline && !offline)
}
