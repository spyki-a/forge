/**
 * Only a part of a clip made quieter or louder: which stretch the in and out
 * marks cover, and the clip's volume line after that stretch was pulled. And
 * the whole of a drawn line, which is what Level moves on a clip that has one.
 *
 * Pure, because the line on the clip and the slider in the dock both change a
 * part, and there is one answer to what a pull does to a line. What it writes
 * are ordinary volume points: nothing here is known to the preview, the export
 * or the project file.
 *
 * Every level here is an absolute one, as the fader's is. A drawn line
 * REPLACES the fader (audibility.ts `clipLevelAt`), so the points outside a
 * part start from the fader's level: written as 1 they would make a clip at
 * -6 dB jump to full.
 */

import type { Clip, Frames } from '../timeline'
import { FADER_FLOOR_DB, MAX_GAIN, clampGain, clipLevelAt, faderPosition, formatDb, gainAtPosition, gainToDb, playsOwnSound } from './audibility'
import { normaliseKeys, valueAt, type Keyframe } from './keyframes'

/** The soft edge on each side of a part, outside it, so the part is fully changed from its first frame to its last. */
export const VOLUME_EDGE_SECONDS = 0.2

export function volumeEdge(fps: number): Frames {
  return Math.max(1, Math.round(VOLUME_EDGE_SECONDS * fps))
}

/** A stretch of a clip in the clip's own frames. `null` is the clip's own start, or end: there is no edge there. */
export interface VolumeStretch {
  from: Frames | null
  to: Frames | null
}

/** The whole of a clip's line, for Level. It has no edges, so any `edge` does for it. */
export const WHOLE_LINE: VolumeStretch = { from: null, to: null }

/**
 * The part being worked on (the store's `volumePart`): a stretch the marks
 * became at the first change made with them, so that they are gone and Play
 * and Export have the whole film again (they read the marks, never this).
 */
export interface VolumePart extends VolumeStretch {
  clipId: string
  /**
   * The level of its loudest place when it was made, or since then with no line
   * drawn: what `partReading` reads the change against. It goes with the line
   * when Level moves the whole of it (`ownAfterLevel`).
   */
  own: number
}

type LineClip = Pick<Clip, 'duration' | 'volume' | 'keyframes'>

/**
 * The line's or the fader's level, of a muted clip too: Level still shows and
 * moves it there. Read as silence, a drawn shape would be flattened by the first
 * step of the slide that is to bring the clip back.
 */
const levelAt = ({ duration, volume, keyframes }: LineClip, frame: Frames): number =>
  clipLevelAt({ duration, volume, keyframes }, frame, (keys, f, d) => valueAt(keys, f, d, 1))

/** Silence on the fader, which ends at -40 dB. */
const isSilent = (level: number): boolean => faderPosition(level) === 0

/**
 * What the marks cover of a clip, or null when they miss it or there are none.
 *
 * A mark at the clip's own edge or past it, and a missing one, is `null`: the
 * part then runs to the edge and has none of its own there. Points written
 * beyond the clip would come back into it as an audible jump once the clip is
 * trimmed longer.
 */
export function stretchOnClip(clip: Pick<Clip, 'start' | 'duration'>, rangeIn: Frames | null, rangeOut: Frames | null): VolumeStretch | null {
  if (rangeIn === null && rangeOut === null) return null
  const from = rangeIn === null ? 0 : rangeIn - clip.start
  const to = rangeOut === null ? clip.duration : rangeOut - clip.start
  if (from >= clip.duration || to <= 0) return null
  return { from: from <= 0 ? null : from, to: to >= clip.duration ? null : to }
}

/** The stretch of this clip that a pull changes now: the part if it is on this clip, or what the marks cover. Null on a clip that is not heard. */
export function stretchNow(clip: Clip, part: VolumePart | null, rangeIn: Frames | null, rangeOut: Frames | null): VolumeStretch | null {
  if (!playsOwnSound(clip)) return null
  if (part) return part.clipId === clip.id ? part : null
  return stretchOnClip(clip, rangeIn, rangeOut)
}

/** The clip still plays the same stretch of its file at the same speed: the part's frames, and a line worked out before, are still about the same sound. */
export function sameStretchOfSound(a: Pick<Clip, 'inPoint' | 'duration' | 'speed'>, b: Pick<Clip, 'inPoint' | 'duration' | 'speed'>): boolean {
  return a.inPoint === b.inPoint && a.duration === b.duration && (a.speed ?? 1) === (b.speed ?? 1)
}

/**
 * The stretch without another part's soft edge that one of its marks stands in.
 *
 * The next part is usually marked where the last one ended, and that is the
 * first frame of its edge. Changed with this part, it would be changed twice:
 * two parts of −12 dB side by side had a hole of −24 dB at the join. And beside
 * a part raised to the top this one could not be raised at all, its loudest
 * place being the other's. So that edge becomes this part's own, from the level
 * the other one ends at.
 *
 * A part's own points at its marks are told from that by the edge outside them.
 * The one frame over is what a change of the project's frame rate can leave.
 */
function clearOfEdges(clip: LineClip, { from, to }: VolumeStretch, edge: Frames): VolumeStretch {
  const keys = normaliseKeys(clip.keyframes?.volume ?? [], clip.duration)
  /** The line runs from this point to the next as an edge does: a short slope. */
  const isEdge = (i: number): boolean =>
    i >= 0 && i + 1 < keys.length && keys[i + 1].frame - keys[i].frame <= edge + 1 &&
    keys[i].value !== keys[i + 1].value && (keys[i].ease ?? 'linear') === 'linear'

  let first = from
  if (from !== null) {
    const i = keys.findLastIndex((k) => k.frame <= from)
    const own = isEdge(i - 1) && keys[i].frame === from
    if (isEdge(i) && !own && (to === null || keys[i + 1].frame < to)) first = keys[i + 1].frame
  }
  let last = to
  if (to !== null) {
    const i = keys.findIndex((k) => k.frame >= to)
    const own = isEdge(i) && keys[i].frame === to
    // At or after `first`: the two edges of a short gap between parts may share the one point in its middle.
    if (isEdge(i - 1) && !own && (from === null || (keys[i - 1].frame > from && keys[i - 1].frame >= first!))) last = keys[i - 1].frame
  }
  return { from: first, to: last }
}

/** How loud a stretch is at its loudest: at one of its ends or one of its points, since a line turns nowhere else. */
export function loudestIn(clip: LineClip, stretch: VolumeStretch, edge: Frames): number {
  const { from, to } = clearOfEdges(clip, stretch, edge)
  const first = from ?? 0
  const last = to ?? clip.duration
  const points = (clip.keyframes?.volume ?? []).map((k) => k.frame).filter((f) => f > first && f < last)
  return Math.max(...[first, last, ...points].map((frame) => levelAt(clip, frame)))
}

/**
 * What `travel` does to a level of the stretch, not yet held to the fader's top;
 * null when the stretch stays as it is.
 */
function mover(clip: LineClip, stretch: VolumeStretch, travel: number, edge: Frames): ((level: number) => number) | null {
  const height = faderPosition(loudestIn(clip, stretch, edge))
  const by = Math.min(travel, 1 - height)
  if (by === 0 || (height === 0 && by < 0)) return null
  if (height === 0) return (level) => (isSilent(level) ? gainAtPosition(by) : level)
  const factor = height + by <= 0 ? 0 : 10 ** ((by * (gainToDb(MAX_GAIN) - FADER_FLOOR_DB)) / 20)
  return (level) => level * factor
}

/**
 * The points a stretch is moved from: the clip's own, but for an open end where
 * the line slopes on to a point beyond the clip that `move` would take past the
 * fader's top. Held to the top there, that point takes the slope the clip plays
 * with it: a clip cut half-way through a fade from silence to 0 dB could be
 * raised to 0 dB and no further, however far the slider went. So the line then
 * ends at the clip's own edge, at the level it has there (a smooth slope is
 * eased anew to it). Only then, because a clip pulled long again holds that
 * level and no longer goes on up the slope.
 */
function startingPoints(clip: LineClip, { from, to }: VolumeStretch, move: (level: number) => number): Keyframe[] {
  let keys = normaliseKeys(clip.keyframes?.volume ?? [], clip.duration)
  // One as loud as the loudest place inside lands on the top itself, give or take the last digit.
  const passesTop = (k: Keyframe | undefined): boolean => k !== undefined && move(k.value) > MAX_GAIN + 1e-6
  if (to === null) {
    const next = keys.findIndex((k) => k.frame >= clip.duration)
    // Beyond a held step it has no say in what the clip plays.
    if (passesTop(keys[next]) && keys[next - 1]?.ease !== 'hold') {
      keys = [...keys.slice(0, next), { frame: clip.duration, value: levelAt(clip, clip.duration), ease: 'linear' }]
    }
  }
  if (from === null) {
    const last = keys.findLastIndex((k) => k.frame <= 0)
    if (passesTop(keys[last])) {
      keys = [{ ...keys[last], frame: 0, value: levelAt(clip, 0) }, ...keys.slice(last + 1)]
    }
  }
  return keys
}

/**
 * The clip's volume points after its stretch moved by `travel`, in heights of
 * the fader (1 is the whole of it, up is louder).
 *
 * Always worked out from the line as it was when the pull began: from the line
 * as the last movement left it, a drawn shape would be lost for good the
 * moment it touched silence.
 *
 * The same distance on the fader is the same number of decibels, which is one
 * factor on every level, so a drawn shape inside keeps its form exactly and a
 * point at silence stays silent. Up, the travel ends when the loudest place
 * reaches the top; down, it is silence when that one reaches the bottom. A
 * stretch that is silent all over has nothing to multiply and rises as one.
 */
export function moveStretch(clip: LineClip, stretch: VolumeStretch, travel: number, edge: Frames): Keyframe[] {
  const { from, to } = clearOfEdges(clip, stretch, edge)
  const move = mover(clip, stretch, travel, edge)
  if (!move) return normaliseKeys(clip.keyframes?.volume ?? [], clip.duration)

  const keys = startingPoints(clip, { from, to }, move)
  const moved = (level: number): number => clampGain(move(level))
  const easeAt = (frame: Frames): Keyframe['ease'] => keys.filter((k) => k.frame <= frame).at(-1)?.ease ?? 'linear'

  const inside = keys.filter((k) => (from === null || k.frame > from) && (to === null || k.frame < to))
  const out = inside.map((k) => ({ ...k, value: moved(k.value) }))
  if (from !== null) {
    out.push(
      ...keys.filter((k) => k.frame < from - edge),
      { frame: from - edge, value: levelAt(clip, from - edge), ease: 'linear' },
      { frame: from, value: moved(levelAt(clip, from)), ease: easeAt(from) }
    )
  } else if (inside.length === 0) {
    // Nothing drawn before the stretch's end: one point, which holds back to the clip's start.
    out.push({ frame: 0, value: moved(levelAt(clip, 0)), ease: 'linear' })
  }
  if (to !== null) {
    out.push(
      { frame: to, value: moved(levelAt(clip, to)), ease: 'linear' },
      // It keeps the ease it stands in, so a held step after the part is still a step.
      { frame: to + edge, value: levelAt(clip, to + edge), ease: easeAt(to + edge) },
      ...keys.filter((k) => k.frame > to + edge)
    )
  }
  return normaliseKeys(out, clip.duration)
}

/**
 * What a part is read against once Level moved the whole line it stands in:
 * the same distance on. Lowered with its clip, a part is no quieter against it
 * than it was. Not held to the fader's top, which the line itself never passes
 * and the level a lowered part came from may.
 */
export function ownAfterLevel(clip: LineClip, travel: number, own: number): number {
  return mover(clip, WHOLE_LINE, travel, 0)?.(own) ?? own
}

/**
 * How high on the fader a part's loudest place is now, and how that reads: the
 * change from the clip's own line, "−12 dB". The loudest place, because it is
 * the one a pull is stopped by at both ends. A part that was silent has no
 * level to be compared with and reads as the level itself. Silent is nothing at
 * all here and not the fader's floor: Level takes the quieter places of a line
 * under -40 dB, and a part there is still played, as far from its clip as before.
 */
export function partReading(clip: LineClip, stretch: VolumeStretch, own: number, edge: Frames): { height: number; text: string } {
  const level = loudestIn(clip, stretch, edge)
  return { height: faderPosition(level), text: formatDb(level / (own > 0 ? own : 1)) }
}
