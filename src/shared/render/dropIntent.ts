import type { Mask } from './mask'
import type { Transform } from '../timeline'
import { DEFAULT_PIP, pipTransform } from './layout'

/**
 * What something BECOMES when it is dropped on the picture.
 *
 * Dropping a photo onto the canvas has no single right answer — it might be
 * the shot, or a corner inset over the shot, or a soft backdrop behind it —
 * and an editor that silently picks one is wrong two times in three. So it
 * picks the commonest and offers the others, the way a paste in a slide
 * program offers what kind of paste it was.
 *
 * Pure, and separate from the panel that shows it: what each choice DOES is
 * arithmetic, and arithmetic is the part worth testing. Every one of them
 * writes ordinary transform and mask values, so the result stays draggable and
 * editable exactly like a clip placed any other way — none of these is a mode.
 */

/**
 * The size a Library sticker or prop lands at, on the picture and on the
 * timeline alike (the store's `placeLibraryAsset`).
 *
 * A clip's resizing box is its scale times the FRAME (`clipBox`), so at scale
 * 1 the box lies on the picture's own edge and cannot be seen. At 0.4 it
 * stands clear on every side, in any shape of frame, and says that the
 * sticker can be pulled bigger.
 */
export const LIBRARY_DROP_SCALE = 0.4

/** A place on the frame in `Transform`'s units: 0, 0 is the middle, 1 half the frame away. */
export interface DropPlace {
  x: number
  y: number
}

/**
 * Where a Library sticker dropped on the picture lands: under the pointer
 * (fine-tuning Round 10, 10.10).
 *
 * `point` and `frame` (the finished picture, Preview's `outputFrame`) are in
 * the same pixels. Held so that the whole box, `LIBRARY_DROP_SCALE` of the
 * frame, stays inside the picture and can be grabbed: a drop on the very
 * corner, or on the black beside the picture, stops a little way in.
 */
export function dropPlace(
  point: { x: number; y: number },
  frame: { x: number; y: number; width: number; height: number }
): DropPlace {
  const reach = 1 - LIBRARY_DROP_SCALE
  const along = (at: number, start: number, size: number): number => {
    const place = Math.round(((2 * (at - start)) / size - 1) * 1000) / 1000
    // The + 0 turns a -0 into 0, so a project file never holds one.
    return Math.max(-reach, Math.min(reach, place)) + 0
  }
  return { x: along(point.x, frame.x, frame.width), y: along(point.y, frame.y, frame.height) }
}

/** The transform a Library sticker or prop lands with: small and whole, in the middle unless a place is given. */
export function libraryTransform(at?: DropPlace | null): Transform {
  return { x: at?.x ?? 0, y: at?.y ?? 0, scale: LIBRARY_DROP_SCALE, rotation: 0, opacity: 1 }
}

/**
 * Where a prop lands that the app places on a spoken word (the props rule,
 * automation/apply.ts): as small as one dropped by hand, and in the upper right
 * instead of the middle, where it covered whoever was speaking. The box is
 * wholly inside the picture at 9:16, 1:1 and 16:9.
 */
export const SPOKEN_PROP_TRANSFORM: Readonly<Transform> = libraryTransform({ x: 0.5, y: -0.5 })

export type DropIntent = 'fill' | 'pip' | 'background'

export interface DropChoice {
  id: DropIntent
  label: string
  hint: string
}

/**
 * Offered in the order they are wanted, commonest first.
 *
 * `fill` is already applied by the time the chip appears — the clip has to
 * look like something the moment it lands — so choosing it is the way BACK
 * from one of the others, not a first action.
 */
export const DROP_CHOICES: readonly DropChoice[] = [
  { id: 'fill', label: 'Fill the frame', hint: 'Cover the whole picture' },
  { id: 'pip', label: 'Picture in picture', hint: 'A corner inset over what is behind' },
  { id: 'background', label: 'Blurred background', hint: 'Soft, behind everything else' }
]

/** How hard to blur a backdrop. The same units as a blur mask's `blur`. */
export const BACKGROUND_BLUR = 40

export interface DropPatch {
  transform: Transform
  /**
   * A mask to set, or null to clear whatever is there.
   *
   * A blurred backdrop is a blur mask whose shape covers the WHOLE frame. Half
   * extents of 0.5 do exactly that — the same trick the rounded-corner inset
   * uses — and it matters that the shape covers rather than being absent,
   * because `isFullFrameMask` treats a mask covering nothing as a no-op and
   * drops it from the graph entirely.
   */
  mask: Mask | null
  /**
   * Where it belongs in the stack.
   *
   * A backdrop goes `back`, and that is the whole point of a backdrop: a
   * blurred copy composited ABOVE the shot hides the shot, which is the
   * failure that makes the feature look broken rather than subtle.
   *
   * The other two say `front` rather than "leave it alone", so the chip can be
   * changed its mind about. Choosing Fill after Background otherwise leaves
   * the clip on the floor filling the frame BEHIND everything — invisible, and
   * indistinguishable from the button doing nothing.
   */
  layer: 'front' | 'back'
}

export function dropPatch(
  intent: DropIntent,
  canvas: { width: number; height: number }
): DropPatch {
  if (intent === 'pip') {
    return {
      transform: pipTransform({ ...DEFAULT_PIP, canvas }),
      mask: null,
      layer: 'front'
    }
  }

  const cover: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' }

  if (intent === 'background') {
    return {
      transform: cover,
      mask: {
        mode: 'blur',
        blur: BACKGROUND_BLUR,
        shape: {
          kind: 'rectangle',
          x: 0.5,
          y: 0.5,
          width: 0.5,
          height: 0.5,
          rotation: 0,
          feather: 0,
          invert: false
        }
      },
      layer: 'back'
    }
  }

  return { transform: cover, mask: null, layer: 'front' }
}
