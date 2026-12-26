import {
  isFullFrameMask,
  maskGeometry,
  type Mask,
  type MaskGeometry,
  type MaskShape,
  type WaveEdges
} from '@shared/render/mask'

/**
 * The mask, in the preview.
 *
 * Drawing only the outline and leaving the actual blur for the export is the
 * version of this feature that gets reported as broken — the same way the grade
 * sliders were, when they moved numbers nobody could see. So the effect happens
 * on screen too, at the one point in the draw loop where the clip has been
 * fitted to its box: that is the space the mask's fractions are measured in, and
 * the space ffmpeg applies them in.
 *
 * Canvas 2D can express all three modes honestly:
 *
 *   reveal  `destination-in` with the shape — the same operation as the matte
 *   blur    a blurred copy, cut to the shape, drawn back over the sharp one
 *   grade   a graded copy, cut to the shape, drawn back over the plain one
 *
 * The feather is the export's own ramp, from nothing at the shape's edge to
 * whole one feather further in (render/mask.ts), drawn as the shape over and
 * over, each time a little smaller. It was a blur of the shape, half of it
 * outside the edge: a soft window ended on screen in a hard line at half
 * strength, where the file fades to nothing.
 */

interface Scratch {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  /** What a stencil holds, so that a mask that stands still is drawn once. */
  holds?: string
}

const scratches = new Map<string, Scratch>()

function scratchFor(key: string, width: number, height: number): Scratch | null {
  let scratch = scratches.get(key)
  if (!scratch) {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    scratch = { canvas, ctx }
    scratches.set(key, scratch)
  }
  if (scratch.canvas.width !== width || scratch.canvas.height !== height) {
    scratch.canvas.width = width
    scratch.canvas.height = height
  }
  return scratch
}

/**
 * A rectangle whose edges have been slid along by a sine — the same curve the
 * export draws, sampled instead of solved.
 *
 * Both are written against the stream's own dimensions, and both read the sine
 * off the ABSOLUTE position in the stream rather than the position within the
 * shape. That is what lets two cells of a grid share one continuous wave: each
 * is looking at its own stretch of it. Reading it off the local offset instead
 * would restart the wave inside every cell and the pieces would not fit.
 */
function wavePath(
  ctx: CanvasRenderingContext2D,
  g: MaskGeometry,
  wave: WaveEdges,
  width: number,
  height: number
): void {
  /** Sideways slide of a vertical edge, at a local y. */
  const dx = (localY: number, amplitude: number): number => {
    const edge = wave.vertical
    if (!edge || !amplitude) return 0
    const phase = edge.cycles * ((localY + g.cy) / height) + edge.phase
    return amplitude * width * Math.sin(2 * Math.PI * phase)
  }
  /** Vertical slide of a horizontal edge, at a local x. */
  const dy = (localX: number, amplitude: number): number => {
    const edge = wave.horizontal
    if (!edge || !amplitude) return 0
    const phase = edge.cycles * ((localX + g.cx) / width) + edge.phase
    return amplitude * height * Math.sin(2 * Math.PI * phase)
  }

  const left = wave.vertical?.from ?? 0
  const right = wave.vertical?.to ?? 0
  const top = wave.horizontal?.from ?? 0
  const bottom = wave.horizontal?.to ?? 0

  // A sample every couple of pixels: past that the curve is smooth to the eye
  // and the cost is a few hundred lineTo calls on a canvas that redraws anyway.
  const stepsX = Math.max(8, Math.ceil(g.rx))
  const stepsY = Math.max(8, Math.ceil(g.ry))

  ctx.moveTo(-g.rx + dx(-g.ry, left), -g.ry + dy(-g.rx, top))
  for (let i = 1; i <= stepsX; i++) {
    const x = -g.rx + (i / stepsX) * g.rx * 2
    ctx.lineTo(x, -g.ry + dy(x, top))
  }
  for (let i = 1; i <= stepsY; i++) {
    const y = -g.ry + (i / stepsY) * g.ry * 2
    ctx.lineTo(g.rx + dx(y, right), y)
  }
  for (let i = 1; i <= stepsX; i++) {
    const x = g.rx - (i / stepsX) * g.rx * 2
    ctx.lineTo(x, g.ry + dy(x, bottom))
  }
  for (let i = 1; i <= stepsY; i++) {
    const y = g.ry - (i / stepsY) * g.ry * 2
    ctx.lineTo(-g.rx + dx(y, left), y)
  }
  ctx.closePath()
}

/** A shape's corner and its feather along each axis, in pixels, as render/mask.ts has them: a rounded one has one feather, so its corners and sides fade together. */
function edgesOf(shape: MaskShape, g: MaskGeometry): { corner: number; featherX: number; featherY: number } {
  const wave = shape.wave?.vertical || shape.wave?.horizontal
  const corner = shape.kind === 'rectangle' && !wave ? Math.max(0, Math.min(1, shape.radius ?? 0)) * Math.min(g.rx, g.ry) : 0
  if (corner <= 0.5) return { corner: 0, featherX: g.featherX, featherY: g.featherY }
  const one = Math.min(g.featherX, g.featherY)
  return { corner, featherX: one, featherY: one }
}

/**
 * Where the shape is at least `depth` strong, 0 to 1 of its feather: the shape
 * itself at 0, and smaller by one feather at 1. In the box's own pixels.
 */
function fillAt(
  ctx: CanvasRenderingContext2D,
  mask: Mask,
  width: number,
  height: number,
  depth: number
): void {
  const whole = maskGeometry(mask.shape, width, height)
  const { corner, featherX, featherY } = edgesOf(mask.shape, whole)
  const g = { ...whole, rx: whole.rx - depth * featherX, ry: whole.ry - depth * featherY }
  if (mask.shape.kind !== 'linear' && (g.rx <= 0 || g.ry <= 0)) return
  ctx.save()
  ctx.translate(g.cx, g.cy)
  ctx.rotate(g.angle)
  ctx.beginPath()
  if (mask.shape.kind === 'ellipse') {
    ctx.ellipse(0, 0, g.rx, g.ry, 0, 0, Math.PI * 2)
  } else if (mask.shape.kind === 'rectangle') {
    const wave = mask.shape.wave
    if (wave?.vertical || wave?.horizontal) {
      wavePath(ctx, g, wave, width, height)
    } else {
      // Smaller from every side by the same, so rounder corners get tighter, and square once the radius is used up.
      const round = corner - depth * featherX
      if (corner > 0 && round > 0.5) ctx.roundRect(-g.rx, -g.ry, g.rx * 2, g.ry * 2, round)
      else ctx.rect(-g.rx, -g.ry, g.rx * 2, g.ry * 2)
    }
  } else {
    // A half-plane: far enough in every direction to cover any rotation. Its line is where it is half strong.
    const reach = Math.hypot(width, height)
    ctx.rect(-reach, -reach, reach * 2, reach + (0.5 - depth) * featherY)
  }
  ctx.fill()
  ctx.restore()
}

/**
 * How often a feather this wide is drawn. Each time adds the same whole number
 * of the 255 levels, so that all of them together are exactly solid: 15, 5 or
 * 3, and none of these steps is seen.
 */
const stepsFor = (feather: number): number => (feather <= 1.5 ? 1 : feather <= 17 ? 17 : feather <= 51 ? 51 : 85)

/** Where the clip's box lies on a scratch canvas the size of the fitted picture. */
interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The stencil: white inside the shape, transparent outside, feathered.
 *
 * Kept on its own scratch canvas, where a mask that stands still stays drawn
 * from one frame to the next.
 *
 * Measured on the clip's box, as the export measures it, and moved to where
 * that box lies. Measured on the fitted picture instead, a rounded square
 * window of 16:9 footage (a picture of 576 by 324 on a box of 324 by 324) had
 * its round corners out of sight past the box's sides: square on screen and
 * round in the file.
 */
function stencilFor(key: string, mask: Mask, width: number, height: number, box: Box): Scratch | null {
  const scratch = scratchFor(`${key}:stencil`, width, height)
  if (!scratch) return null
  const { ctx } = scratch
  const holds = JSON.stringify([mask.shape, width, height, box])
  if (scratch.holds === holds) return scratch
  scratch.holds = holds
  const { featherX, featherY } = edgesOf(mask.shape, maskGeometry(mask.shape, box.width, box.height))
  const steps = stepsFor(Math.max(featherX, featherY))

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  // Added up: each one is another share of the strength.
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = 1 / steps
  ctx.fillStyle = '#fff'
  ctx.translate(box.x, box.y)
  // A hard edge stands where the shape says; the steps of a soft one lie in the middle of their shares.
  for (let i = 0; i < steps; i++) fillAt(ctx, mask, box.width, box.height, steps === 1 ? (mask.shape.kind === 'linear' ? 0.5 : 0) : (i + 0.5) / steps)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'

  if (mask.shape.invert) {
    // Punch the shape out of a full sheet rather than drawing the complement,
    // which for an ellipse is not a shape you can describe with one path.
    ctx.globalCompositeOperation = 'xor'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.globalCompositeOperation = 'source-over'
  }
  return scratch
}

/** Where to take the picture from, when it has not already been fitted. */
export interface SourceRect {
  sx: number
  sy: number
  sw: number
  sh: number
}

/**
 * The clip with its mask applied, at the fitted picture's size, ready to draw whole.
 *
 * `box` is where the clip's box lies on that picture, as `mattedSource` has it
 * (matte.ts): a mask's fractions are of the box.
 *
 * `graded` is the same picture with the clip's colour on it, needed only by
 * grade mode — where the plain copy is the background and the graded one is
 * what shows through the shape.
 */
export function maskedSource(
  key: string,
  source: CanvasImageSource,
  mask: Mask,
  rect: SourceRect | null,
  width: number,
  height: number,
  graded: CanvasImageSource | undefined,
  box: Box
): CanvasImageSource | null {
  if (isFullFrameMask(mask)) return null
  const w = Math.round(width)
  const h = Math.round(height)
  if (w < 2 || h < 2) return null

  const out = scratchFor(`${key}:out`, w, h)
  // The scratch is whole pixels and the box is not: by the same rounding, or a box that is the picture ends a sliver short.
  const kx = w / width
  const ky = h / height
  const stencil = stencilFor(key, mask, w, h, { x: box.x * kx, y: box.y * ky, width: box.width * kx, height: box.height * ky })
  if (!out || !stencil) return null

  const { canvas, ctx } = out
  const draw = (image: CanvasImageSource, target: CanvasRenderingContext2D): void => {
    if (rect) target.drawImage(image, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, w, h)
    else target.drawImage(image, 0, 0, w, h)
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, w, h)

  if (mask.mode === 'reveal') {
    draw(source, ctx)
    // Keep the picture only where the stencil has ink — the same operation the
    // matte uses, and the same one alphamerge performs at export.
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(stencil.canvas, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    return canvas
  }

  // The untouched picture underneath.
  draw(source, ctx)

  // The affected copy, cut to the shape, on its own canvas so cutting it does
  // not cut the background out from under it.
  const inner = scratchFor(`${key}:inner`, w, h)
  if (!inner) return canvas
  inner.ctx.setTransform(1, 0, 0, 1, 0, 0)
  inner.ctx.globalCompositeOperation = 'source-over'
  inner.ctx.clearRect(0, 0, w, h)
  if (mask.mode === 'blur') {
    /*
     * A blur samples beyond its own edges, so a copy drawn at exactly box size
     * fades towards transparent at the border and leaves a pale rim. Drawing it
     * slightly oversized pushes that artefact off the canvas.
     */
    const bleed = Math.ceil(mask.blur)
    inner.ctx.filter = `blur(${Math.max(0.5, mask.blur / 2).toFixed(1)}px)`
    if (rect) {
      inner.ctx.drawImage(
        source, rect.sx, rect.sy, rect.sw, rect.sh,
        -bleed, -bleed, w + bleed * 2, h + bleed * 2
      )
    } else {
      inner.ctx.drawImage(source, -bleed, -bleed, w + bleed * 2, h + bleed * 2)
    }
    inner.ctx.filter = 'none'

    /*
     * Put the original silhouette back before the shape is applied.
     *
     * Canvas blurs alpha along with colour, so a transparent layer — a text
     * card, a sticker — grew a soft halo out beyond its own edges. ffmpeg does
     * not do that: the export blurs the colour planes and restores the clip's
     * own alpha, so the letters keep their exact shape and only their fill goes
     * soft. Caught in the harness at a large blur radius, where the preview
     * glowed and the export would not have. Multiplying the blurred copy back
     * by the source's alpha makes the two agree.
     *
     * For opaque media — a face, a background, everything this tool is actually
     * for — both are a plain blur and this step changes nothing.
     */
    inner.ctx.globalCompositeOperation = 'destination-in'
    draw(source, inner.ctx)
  } else {
    // Grade mode: nothing to show unless a graded copy was handed over. It
    // carries the same alpha as the source, so there is no silhouette to repair.
    if (!graded) return canvas
    draw(graded, inner.ctx)
  }
  // Confine whatever that produced to the shape.
  inner.ctx.globalCompositeOperation = 'destination-in'
  inner.ctx.drawImage(stencil.canvas, 0, 0)
  inner.ctx.globalCompositeOperation = 'source-over'

  ctx.drawImage(inner.canvas, 0, 0)
  return canvas
}

/** Drop a clip's scratch canvases — deleted, or no longer masked. */
export function forgetMask(key: string): void {
  scratches.delete(`${key}:out`)
  scratches.delete(`${key}:inner`)
  scratches.delete(`${key}:stencil`)
}
