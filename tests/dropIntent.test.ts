import { describe, it, expect } from 'vitest'
import { BACKGROUND_BLUR, DROP_CHOICES, LIBRARY_DROP_SCALE, dropPatch, dropPlace, libraryTransform } from '@shared/render/dropIntent'
import { isFullFrameMask } from '@shared/render/mask'
import { clipBox } from '@shared/render/plan'
import type { Clip } from '@shared/timeline'

const CANVAS = { width: 1080, height: 1920 }

describe('what a drop becomes', () => {
  it('fills the frame by covering it, not by letterboxing into it', () => {
    // A photo that does not match the project's shape would otherwise arrive
    // as a band floating in black, which reads as the drop going wrong.
    const { transform, mask, layer } = dropPatch('fill', CANVAS)
    expect(transform.fit).toBe('cover')
    expect(transform.scale).toBe(1)
    expect(mask).toBeNull()
    expect(layer).toBe('front')
  })

  it('insets a picture-in-picture without covering the frame', () => {
    const { transform, layer } = dropPatch('pip', CANVAS)
    expect(transform.scale).toBeLessThan(1)
    expect(transform.scale).toBeGreaterThan(0)
    // Off-centre, or it is not in a corner.
    expect(Math.abs(transform.x) + Math.abs(transform.y)).toBeGreaterThan(0)
    // It sits OVER what is there, so it must not be sent under it.
    expect(layer).toBe('front')
  })

  it('sends a backdrop underneath, which is the whole point of a backdrop', () => {
    /*
     * A blurred copy composited ABOVE the shot hides the shot. That is the
     * failure that makes this feature look broken rather than subtle, so the
     * patch carries the instruction rather than leaving it to the caller.
     */
    const { transform, mask, layer } = dropPatch('background', CANVAS)
    expect(layer).toBe('back')
    expect(transform.fit).toBe('cover')
    expect(mask?.mode).toBe('blur')
    expect(mask?.blur).toBe(BACKGROUND_BLUR)
  })

  it('gives the backdrop a mask the renderer will actually apply', () => {
    /*
     * `isFullFrameMask` means "this mask is a no-op" and the graph drops it.
     * A blur that covers NOTHING is exactly that, so a backdrop needs a shape
     * covering everything — half extents of 0.5 — rather than no shape at all.
     * Get this wrong and the clip is sent to the back unblurred, which looks
     * like the blur silently failing.
     */
    const { mask } = dropPatch('background', CANVAS)
    expect(isFullFrameMask(mask ?? undefined)).toBe(false)
    expect(mask?.shape.width).toBe(0.5)
    expect(mask?.shape.height).toBe(0.5)
    expect(mask?.shape.invert).toBe(false)
  })

  it('brings it back to the front after a backdrop, so the chip is reversible', () => {
    /*
     * Choosing Fill after Background must not leave the clip on the floor
     * filling the frame behind everything — invisible, and indistinguishable
     * from the button doing nothing.
     */
    expect(dropPatch('fill', CANVAS).layer).toBe('front')
    expect(dropPatch('pip', CANVAS).layer).toBe('front')
  })

  it('clears a mask when a choice does not want one', () => {
    // Choosing "fill" after "blurred background" has to take the blur off,
    // or the chip only ever adds and never undoes.
    expect(dropPatch('fill', CANVAS).mask).toBeNull()
    expect(dropPatch('pip', CANVAS).mask).toBeNull()
  })

  it('offers fill first, since that is what already happened', () => {
    // The clip is filled the moment it lands, so the first chip is the way
    // BACK from the other two rather than a first action.
    expect(DROP_CHOICES[0].id).toBe('fill')
    expect(DROP_CHOICES.map((c) => c.id)).toEqual(['fill', 'pip', 'background'])
  })
})

/*
 * Round 10, 10.10: a Library sticker dropped on the picture lands under the
 * pointer. The expected numbers are written by hand: the frame stands at
 * 10, 20 in the preview's box and is 540 x 960 of its pixels.
 */
describe('where a sticker dropped on the picture lands (dropPlace)', () => {
  const FRAME = { x: 10, y: 20, width: 540, height: 960 }

  it('the middle of the frame is 0, 0, and any other point is where it is', () => {
    expect(dropPlace({ x: 280, y: 500 }, FRAME)).toEqual({ x: 0, y: 0 })
    // 324 of 540 across is a fifth of the half past the middle; 384 of 960 down is a fifth above it.
    expect(dropPlace({ x: 334, y: 404 }, FRAME)).toEqual({ x: 0.2, y: -0.2 })
    // A wide frame, its own size on each axis.
    expect(dropPlace({ x: 480, y: 135 }, { x: 0, y: 0, width: 960, height: 540 })).toEqual({ x: 0, y: -0.5 })
  })

  it('the box’s own middle stands under the pointer, on the project’s canvas', () => {
    const clip = { transform: libraryTransform(dropPlace({ x: 334, y: 404 }, FRAME)) } as Clip
    const box = clipBox(clip, CANVAS)
    // The same point on 1080 x 1920: 648 across, 768 down.
    expect(Math.abs(box.x + box.width / 2 - 648)).toBeLessThanOrEqual(1)
    expect(Math.abs(box.y + box.height / 2 - 768)).toBeLessThanOrEqual(1)
  })

  it('at every corner, and on the black beside the picture, it is held inside the frame', () => {
    for (const [point, held] of [
      [{ x: 10, y: 20 }, { x: -0.6, y: -0.6 }],
      [{ x: 550, y: 20 }, { x: 0.6, y: -0.6 }],
      [{ x: 10, y: 980 }, { x: -0.6, y: 0.6 }],
      [{ x: 550, y: 980 }, { x: 0.6, y: 0.6 }],
      [{ x: -300, y: 500 }, { x: -0.6, y: 0 }],
      [{ x: 2000, y: 2000 }, { x: 0.6, y: 0.6 }]
    ]) {
      const place = dropPlace(point, FRAME)
      expect(place).toEqual(held)
      const box = clipBox({ transform: libraryTransform(place) } as Clip, CANVAS)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(CANVAS.width)
      expect(box.y + box.height).toBeLessThanOrEqual(CANVAS.height)
    }
  })

  it('writes no -0 and no long fraction into the project', () => {
    const near = dropPlace({ x: 279.95, y: 500 }, FRAME)
    expect(Object.is(near.x, 0)).toBe(true)
    expect(dropPlace({ x: 300, y: 500 }, FRAME).x).toBe(0.074)
  })

  it('libraryTransform is small and whole, in the middle unless a place is given', () => {
    const middle = { x: 0, y: 0, scale: LIBRARY_DROP_SCALE, rotation: 0, opacity: 1 }
    expect(libraryTransform()).toEqual(middle)
    expect(libraryTransform(null)).toEqual(middle)
    expect(libraryTransform({ x: 0.3, y: -0.2 })).toEqual({ ...middle, x: 0.3, y: -0.2 })
  })
})
