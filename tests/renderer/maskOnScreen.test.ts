import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { maskExpression, type Mask, type MaskMotion, type MaskShape } from '@shared/render/mask'

/*
 * A mask on screen against the same mask in the file, pixel by pixel.
 *
 * The preview draws shapes on a canvas and the export works out a formula, so
 * nothing but a comparison says they are one shape. Two faults it was written
 * for (2026-12-26): a soft edge was a blur of the shape on screen, so a window
 * ended there in a hard line at half strength where the file fades to nothing;
 * and in a tall box the file's round corners were a share of the longer side.
 */

const run = promisify(execFile)
const SHAPE: MaskShape = { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.5, height: 0.5, rotation: 0, feather: 0, radius: 0, invert: false }

type Point = { x: number; y: number }
interface Fill { alpha: number; op: string; inside: (p: Point) => boolean }

/** A page whose canvases keep every fill as a test of a point, so that they can be added up like the real ones. */
function page(): Fill[][] {
  const canvases: Fill[][] = []
  vi.stubGlobal('document', {
    createElement: () => {
      const fills: Fill[] = []
      canvases.push(fills)
      let at = { x: 0, y: 0, angle: 0 }
      let inside: (p: Point) => boolean = () => false
      const saved: (typeof at)[] = []
      const local = (test: (p: Point) => boolean): ((p: Point) => boolean) => {
        const { x, y, angle } = at
        return (p) => {
          const [dx, dy] = [p.x - x, p.y - y]
          return test({ x: Math.cos(angle) * dx + Math.sin(angle) * dy, y: -Math.sin(angle) * dx + Math.cos(angle) * dy })
        }
      }
      const outline: Point[] = []
      const ctx = {
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        filter: 'none',
        fillStyle: '',
        setTransform: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => (at = { x, y, angle: 0 }),
        translate: (x: number, y: number) => (at = { ...at, x: at.x + x, y: at.y + y }),
        rotate: (angle: number) => (at = { ...at, angle: at.angle + angle }),
        save: () => saved.push(at),
        restore: () => (at = saved.pop()!),
        clearRect: () => (fills.length = 0),
        drawImage: () => undefined,
        beginPath: () => (outline.length = 0),
        moveTo: (x: number, y: number) => outline.push({ x, y }),
        lineTo: (x: number, y: number) => outline.push({ x, y }),
        closePath: () => {
          const around = [...outline]
          inside = local((p) => {
            let odd = false
            for (let i = 0, j = around.length - 1; i < around.length; j = i++) {
              const [a, b] = [around[i], around[j]]
              if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd
            }
            return odd
          })
        },
        rect: (x: number, y: number, w: number, h: number) => (inside = local((p) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h)),
        roundRect: (x: number, y: number, w: number, h: number, r: number) =>
          (inside = local((p) => {
            const [ax, ay] = [Math.abs(p.x - x - w / 2) - (w / 2 - r), Math.abs(p.y - y - h / 2) - (h / 2 - r)]
            return ax > 0 && ay > 0 ? Math.hypot(ax, ay) <= r : ax <= r && ay <= r
          })),
        ellipse: (_x: number, _y: number, rx: number, ry: number) => (inside = local((p) => Math.hypot(p.x / rx, p.y / ry) <= 1)),
        fill() {
          fills.push({ alpha: this.globalAlpha, op: this.globalCompositeOperation, inside })
        },
        fillRect() {
          fills.push({ alpha: this.globalAlpha, op: this.globalCompositeOperation, inside: () => true })
        }
      }
      return { width: 0, height: 0, getContext: () => ctx }
    }
  })
  return canvases
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

/** The mask as the preview has it, 0 to 255: the fills added up, each pixel the mean of four places round its own corner, where ffmpeg works its formula out. */
async function onScreen(shape: MaskShape, width: number, height: number): Promise<number[]> {
  const canvases = page()
  const { maskedSource } = await import('../../src/renderer/src/maskPreview')
  const mask: Mask = { mode: 'reveal', blur: 0, shape }
  maskedSource('clip', {} as CanvasImageSource, mask, null, width, height, undefined, { x: 0, y: 0, width, height })
  const stencils = canvases.filter((fills) => fills.length > 0)
  expect(stencils).toHaveLength(1)
  const fills = stencils[0]
  const out: number[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let s = 0; s < 4; s++) {
        const p = { x: x + (s % 2) / 2 - 0.25, y: y + Math.floor(s / 2) / 2 - 0.25 }
        let level = 0
        for (const f of fills) {
          if (!f.inside(p)) continue
          if (f.op === 'lighter') level = Math.min(1, level + f.alpha)
          else if (f.op === 'xor') level = level * (1 - f.alpha) + f.alpha * (1 - level)
          else throw new Error(`a fill this test does not know: ${f.op}`)
        }
        sum += level
      }
      out.push((sum / 4) * 255)
    }
  }
  return out
}

/** The same mask as the export has it, asked of ffmpeg. */
async function inTheFile(shape: MaskShape, width: number, height: number, motion?: MaskMotion): Promise<number[]> {
  const { stdout } = await run(
    ffmpegInstaller.path,
    ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=white:s=${width}x${height}:r=1:d=1`,
      '-vf', `format=gray,geq=lum='${maskExpression(shape, motion, { width, height })}'`,
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 1e7 }
  )
  return [...(stdout as unknown as Buffer)]
}

const WIDE = { width: 160, height: 90 }
const TALL = { width: 90, height: 160 }
const CASES: { name: string; shape: Partial<MaskShape> }[] = [
  { name: 'a hard rounded window', shape: { radius: 0.4 } },
  { name: 'a stadium', shape: { width: 0.4, height: 0.3, radius: 1 } },
  { name: 'rounded, its feather inside its corners', shape: { radius: 0.6, feather: 0.4 } },
  { name: 'rounded, its feather wider than its corners', shape: { radius: 0.12, feather: 0.5 } },
  { name: 'rounded and soft all the way in', shape: { radius: 0.12, feather: 1 } },
  { name: 'square corners and a wide feather', shape: { feather: 0.4 } },
  { name: 'a low band, softer sideways than up', shape: { height: 0.15, feather: 0.5 } },
  { name: 'a round one', shape: { kind: 'ellipse', feather: 0.5, width: 0.45, height: 0.4 } },
  { name: 'turned', shape: { rotation: 25, width: 0.3, height: 0.3, radius: 0.3, feather: 0.4 } },
  { name: 'a line across, turned', shape: { kind: 'linear', rotation: 30, height: 0.3, feather: 0.8 } },
  { name: 'inside out', shape: { radius: 0.3, feather: 0.4, width: 0.35, height: 0.35, invert: true } },
  { name: 'with waving sides', shape: { width: 0.35, feather: 0.4, wave: { vertical: { from: 0.05, to: 0.05, cycles: 1.5, phase: 0 } } } }
]

describe('a mask on screen is the mask in the file', () => {
  for (const [box, size] of Object.entries({ wide: WIDE, tall: TALL })) {
    it.each(CASES)(`$name, in a ${box} box`, async ({ shape }) => {
      const whole = { ...SHAPE, ...shape }
      const [screen, file] = [await onScreen(whole, size.width, size.height), await inTheFile(whole, size.width, size.height)]
      expect(file).toHaveLength(screen.length)
      const off = screen.map((level, i) => Math.abs(level - file[i]))
      // Both shapes are there: some of it solid and some of it nothing.
      expect(Math.max(...file)).toBeGreaterThan(200)
      expect(Math.min(...file)).toBeLessThan(20)
      if (whole.feather === 0) {
        // A hard edge is one pixel of ramp in the file and one of smoothing on screen: only that pixel may differ.
        const edge = off.filter((d) => d > 40).length
        expect(edge).toBeLessThan(2 * (size.width + size.height))
        const thick = off.filter((d, i) => d > 40 && off[i + 1] > 40 && off[i + 2] > 40 && off[i + size.width] > 40 && off[i + 2 * size.width] > 40).length
        expect(thick).toBe(0)
      } else {
        const [worst, mean] = [Math.max(...off), off.reduce((a, b) => a + b, 0) / off.length]
        // Of 255. Measured: 1.5 to 5.5 at the worst, and 27 on a few pixels where a waving side meets a straight one.
        expect(worst).toBeLessThanOrEqual(whole.wave ? 32 : 8)
        expect(mean).toBeLessThan(1)
      }
    })
  }

  it.each(Object.entries({ wide: WIDE, tall: TALL }))('and one whose size is keyed has the corners and the edge of one that is not, in a %s box', async (_name, { width, height }) => {
    const shape = { ...SHAPE, width: 0.4, height: 0.45, radius: 0.5, feather: 0.7 }
    const motion: MaskMotion = { keyframes: { maskWidth: [{ frame: 0, value: 0.4 }, { frame: 9, value: 0.4 }] }, fps: 1, durationFrames: 10 }
    const [still, moving] = [await inTheFile(shape, width, height), await inTheFile(shape, width, height, motion)]
    expect(Math.max(...still.map((level, i) => Math.abs(level - moving[i])))).toBeLessThanOrEqual(1)
  })
})
