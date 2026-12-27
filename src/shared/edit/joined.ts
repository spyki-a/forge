import type { Clip } from '../timeline'

/**
 * Two clips of one track that share frames because they were joined there: the
 * later one comes in from the earlier by a transition whose frames cover all
 * they share, or by a crossfade (`crossfadeAt` fades its sound in over it), or
 * as the ground of a poster, which comes in over whatever is before it; and
 * then plays on. They are the sequence, and what pushes the one pushes the
 * other. Any other overlap is a stack: a grid's piece, a sticker over a face.
 *
 * In a file of its own that imports nothing: speed.ts asks it too, and
 * timeline.ts imports that.
 */
export function joined(earlier: Clip, later: Clip): boolean {
  if (earlier.id === later.id || earlier.trackId !== later.trackId || earlier.start >= later.start) return false
  const [end, laterEnd] = [earlier, later].map((c) => c.start + c.duration)
  const shared = Math.min(end, laterEnd) - later.start
  if (shared <= 0) return false
  if (later.transitionIn && shared <= later.transitionIn.durationFrames) return true
  return laterEnd > end && ((later.fadeIn ?? 0) > 0 || later.poster?.part === 'ground')
}
