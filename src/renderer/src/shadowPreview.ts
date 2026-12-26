import { shadowPixels, type ClipShadow } from '@shared/render/shadow'

/**
 * A clip's shadow or glow, in the preview: the formula of render/shadow.ts on
 * a canvas, laid on the picture just before its clip is.
 *
 * Not the canvas's own `shadowBlur`. Set on the clip's drawImage it is cut off
 * whole by the window a clip is drawn in, a photo drawn as its depth planes
 * would cast one from each plane onto the next, and it can be neither doubled
 * into a glow nor taken out from under its own clip. So the clip is drawn once
 * more, small, and that is blurred and coloured, as the export does it:
 * against the file the two as they start are within 9 levels of 255, but for
 * the row of pixels the clip's own edge stands on (docs/EFFECTS.md). A shadow
 * much harder than that is a line of its own, and may stand a screen pixel
 * from the file's.
 */

interface Scratch {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

/** One of each for the whole app: a cast is on the picture before the next clip is drawn. They grow and never shrink. */
const scratches: Partial<Record<'shape' | 'soft' | 'whole' | 'hole', Scratch>> = {}

/** The scratch, at least this big, empty and at rest. */
function cleared(name: keyof typeof scratches, width: number, height: number): Scratch | null {
  let scratch = scratches[name]
  if (!scratch) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    scratch = { canvas, ctx }
    scratches[name] = scratch
  }
  const { canvas, ctx } = scratch
  if (canvas.width < width) canvas.width = width
  if (canvas.height < height) canvas.height = height
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, width, height)
  return scratch
}

export interface CastAt {
  /** The finished picture's place on the canvas, and its shorter side, in CSS pixels. */
  frame: { x: number; y: number; width: number; height: number }
  /** Device pixels to a CSS one. The canvas is scaled by it, and neither a blur nor a scratch is. */
  dpr: number
  /** How much of the clip is there on this frame, 0 to 1: what fades it, and its share of its cast. */
  strength: number
  /** Whether the clip can be seen through (`fades`): its own shape is then taken out of its cast. */
  cut: boolean
}

/** `paint` draws the clip's own shape at its place in the picture, at full strength: no fade, no opacity, no wipe. */
export function castShadow(ctx: CanvasRenderingContext2D, paint: (to: CanvasRenderingContext2D) => void, shadow: ClipShadow, at: CastAt): void {
  const { frame, dpr } = at
  const { sigma, down } = shadowPixels(shadow, Math.min(frame.width, frame.height))
  // Room round the frame, or a clip that hangs over its edge loses the part of its cast that falls inside.
  const room = Math.ceil(3 * sigma)
  /*
   * The canvas's blur is three boxes a whole number of pixels wide, so a sigma
   * of 3.4 or 4.2 comes out 3.1 or 4.1. These three come out as asked (with
   * what the enlarging adds): so the shape is drawn at the size where its blur
   * is one of them. Mostly the first, which also makes every softness cost the
   * same.
   */
  const reach = sigma * dpr
  const blur = [3.5, 2.5, 1.5].find((s) => s <= reach) ?? reach
  /** Pixels of the blurred copy to a CSS one. */
  const k = reach > 0 ? (dpr * blur) / reach : dpr
  // The shape itself up to eight times that: a picture's edge lands on a whole pixel, and one of the blurred copy's is 15 levels of a glow.
  const fine = Math.min(dpr, 8 * k)
  const wide = frame.width + 2 * room
  const high = frame.height + 2 * room
  const shape = cleared('shape', Math.ceil(wide * fine), Math.ceil(high * fine))
  const w = Math.ceil(wide * k)
  const h = Math.ceil(high * k)
  const soft = cleared('soft', w, h)
  if (!shape || !soft) return

  shape.ctx.setTransform(fine, 0, 0, fine, (room - frame.x) * fine, (room - frame.y + down) * fine)
  paint(shape.ctx)
  const b = soft.ctx
  b.imageSmoothingQuality = 'medium'
  b.filter = blur > 0.2 ? `blur(${blur}px)` : 'none'
  b.drawImage(shape.canvas, 0, 0, wide * fine, high * fine, 0, 0, wide * k, high * k)
  b.filter = 'none'
  // A glow is the blurred shape over itself, which is `1 - (1 - a)^2`.
  if (shadow.kind === 'glow') b.drawImage(soft.canvas, 0, 0, w, h, 0, 0, w, h)
  b.globalCompositeOperation = 'source-in'
  b.fillStyle = shadow.color
  b.fillRect(0, 0, w, h)

  ctx.save()
  // Never on the grey round the finished picture.
  ctx.beginPath()
  ctx.rect(frame.x, frame.y, frame.width, frame.height)
  ctx.clip()
  ctx.globalAlpha = shadow.opacity * at.strength
  if (!at.cut) {
    ctx.drawImage(soft.canvas, 0, 0, w, h, frame.x - room, frame.y - room, w / k, h / k)
    ctx.restore()
    return
  }

  /*
   * The clip's own shape out of it, `x (1 - A^4)`, in the picture's own pixels
   * and on its own grid, so the hole's edge is the clip's edge: cut out of the
   * small copy, the gap round the clip was as wide as that copy's pixels.
   */
  const left = Math.floor(frame.x * dpr)
  const top = Math.floor(frame.y * dpr)
  const across = Math.ceil((frame.x + frame.width) * dpr) - left
  const tall = Math.ceil((frame.y + frame.height) * dpr) - top
  const whole = cleared('whole', across, tall)
  const hole = cleared('hole', across, tall)
  if (whole && hole) {
    whole.ctx.drawImage(soft.canvas, 0, 0, w, h, (frame.x - room) * dpr - left, (frame.y - room) * dpr - top, (w * dpr) / k, (h * dpr) / k)
    hole.ctx.setTransform(dpr, 0, 0, dpr, -left, -top)
    paint(hole.ctx)
    hole.ctx.setTransform(1, 0, 0, 1, 0, 0)
    // Its alpha times itself, and that times itself.
    hole.ctx.globalCompositeOperation = 'destination-in'
    for (let twice = 0; twice < 2; twice++) hole.ctx.drawImage(hole.canvas, 0, 0, across, tall, 0, 0, across, tall)
    whole.ctx.globalCompositeOperation = 'destination-out'
    whole.ctx.drawImage(hole.canvas, 0, 0, across, tall, 0, 0, across, tall)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(whole.canvas, 0, 0, across, tall, left, top, across, tall)
  }
  ctx.restore()
}
