/**
 * The timeline pointer's arithmetic, pure so it can be tested without React:
 * what a drag snaps to, how wide a clip's trim handles are, and which frame a
 * right-click's "Split here" cuts at. Timeline.tsx is its one caller.
 */

import { clipEnd, type Clip, type Frames, type Project } from '../timeline'

/**
 * What a drag may snap to: frame 0, the playhead, and both edges of every
 * clip that is NOT being dragged.
 *
 * Left out by id, not by value. The dragged clips' own edges move with them,
 * so as targets they pulled a slow drag back to where the clip already was
 * until the pointer was a whole threshold away (about twelve frames at the
 * default zoom), and the clip moved in jumps. Leaving out a frame VALUE also
 * dropped a neighbour's edge that sat on the same frame. A graphic's own
 * sounds (`forGraphic`) travel with it, so they go when it does. The in and
 * out marks were never targets, and are not now.
 */
export function snapTargets(project: Pick<Project, 'clips'>, playhead: Frames, skip: ReadonlySet<string>): Frames[] {
  const targets = [0, playhead]
  for (const clip of project.clips) {
    if (skip.has(clip.id) || (clip.forGraphic !== undefined && skip.has(clip.forGraphic))) continue
    targets.push(clip.start, clipEnd(clip))
  }
  return targets
}

/** The nearest target closer than `threshold` frames, or the frame itself; always a whole frame. */
export function snapFrame(frame: number, targets: readonly number[], threshold: number): Frames {
  let best = frame
  let bestDistance = threshold
  for (const target of targets) {
    const distance = Math.abs(target - frame)
    if (distance < bestDistance) {
      bestDistance = distance
      best = target
    }
  }
  return Math.round(best)
}

/**
 * A trim handle's width in pixels for a clip drawn `widthPx` wide: eight, but
 * never more than a quarter of the clip, so the two together never cover more
 * than half of it and the rest still moves it. Under two pixels there are no
 * handles (the clip only moves; zoom in to trim it). A one-frame clip at the
 * highest zoom, twelve pixels, still gets three.
 */
export function trimHandlePx(widthPx: number): number {
  const px = Math.min(8, Math.floor(widthPx / 4))
  return px < 2 ? 0 : px
}

/**
 * The frame a right-click's "Split here" cuts at: the one under the pointer,
 * `offsetPx` into the clip's box at `zoom` pixels per frame, kept inside the
 * clip (one frame from either edge) so it always makes two halves. A clip
 * under two frames has no such frame; the menu does not offer the item there.
 */
export function splitFrameAt(clip: Pick<Clip, 'start' | 'duration'>, offsetPx: number, zoom: number): Frames {
  const under = clip.start + Math.round(offsetPx / zoom)
  return Math.min(Math.max(under, clip.start + 1), clip.start + clip.duration - 1)
}
