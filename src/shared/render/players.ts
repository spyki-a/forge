import { clipEnd, type Clip, type Frames, type MediaAsset } from '../timeline'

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
