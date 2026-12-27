import { describe, expect, it } from 'vitest'
import { cellOf, dotsPainter, liftReader, lightReader, printSize, type PrintPlanes } from '../src/shared/render/dots'
import type { PrintLook } from '../src/shared/cutout'

/** The dots' arithmetic by numbers. What a print looks like, through sharp and ffmpeg: tests/integration/dotsRender.int.test.ts. */

const INK = [20, 17, 15]
const PAPER = [250, 244, 226]
const LOOK: PrintLook = { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2' }
const plainTone = Float32Array.from({ length: 256 }, (_, v) => v / 255)

function painted(planes: PrintPlanes, look: PrintLook = LOOK, tone = plainTone, cell = 12.744): Uint8Array {
  const { pixels, row } = dotsPainter(planes, tone, cell, look)
  for (let y = 0; y < planes.height; y++) row(y)
  return pixels
}

const flat = (width: number, height: number, grey: number): PrintPlanes => {
  const plane = new Uint8Array(width * height).fill(grey)
  return { width, height, light: plane, soft: plane, around: plane, cut: null }
}

/** How far each pixel's red is from the first colour to the second, on the average. */
function shareOf(pixels: Uint8Array, from: number, to: number): number {
  let sum = 0
  for (let i = 0; i < pixels.length; i += 4) sum += (pixels[i] - from) / (to - from)
  return sum / (pixels.length / 4)
}

describe('dots', () => {
  it('cover more of the paper the darker the grey, half of it at half', () => {
    // A light grey prints a little lighter than it is and a dark one darker, at every cell from 5 to 24 pixels: the contrast of the pictures the owner approved.
    for (const [dark, inked] of [[0.15, 0.095], [0.3, 0.225], [0.5, 0.5], [0.7, 0.775], [0.85, 0.905]]) {
      for (const cell of [5, 12.744, 24]) {
        const pixels = painted(flat(400, 400, Math.round((1 - dark) * 255)), LOOK, plainTone, cell)
        expect(Math.abs(shareOf(pixels, PAPER[0], INK[0]) - inked), `${dark} dark at ${cell}`).toBeLessThan(0.02)
      }
    }
  })

  it('leave black black and white white', () => {
    expect(shareOf(painted(flat(200, 200, 0)), PAPER[0], INK[0])).toBeGreaterThan(0.97)
    expect(shareOf(painted(flat(200, 200, 255)), PAPER[0], INK[0])).toBeLessThan(0.03)
  })

  it('keep the shadows dark when the ink is the lighter colour: a face, never its negative', () => {
    const swapped: PrintLook = { ...LOOK, ink: LOOK.paper, paper: LOOK.ink }
    expect(shareOf(painted(flat(300, 300, 204), swapped), INK[0], PAPER[0])).toBeGreaterThan(0.8)
    expect(shareOf(painted(flat(300, 300, 51), swapped), INK[0], PAPER[0])).toBeLessThan(0.2)
  })

  it('are a share of the canvas, however large the picture is made', () => {
    expect(cellOf(0.0118, 1080, 1080, 1080)).toBeCloseTo(12.744)
    // Made at twice the size it is seen, a dot is twice as many of its pixels.
    expect(cellOf(0.0118, 1080, 1600, 800)).toBeCloseTo(25.488)
    expect(cellOf(0.004, 1080, 2048, 40_000)).toBe(4)
  })

  it('are printed a quarter larger than they are seen, between 720 and 2048 pixels', () => {
    expect(printSize({ width: 3000, height: 4000 }, 1080)).toEqual({ width: 1350, height: 1800 })
    expect(printSize({ width: 0.4, height: 0.3 }, 1920)).toEqual({ width: 2048, height: 1536 })
    expect(printSize({ width: 100, height: 50 }, 90)).toEqual({ width: 720, height: 360 })
  })
})

describe('a cut-out in dots', () => {
  const side = 200
  /** A square subject in the middle; its rim plane is as a blur leaves it, falling off over ten pixels. */
  const planes = (light: number, behind: number): PrintPlanes => {
    const plane = (f: (out: number) => number): Uint8Array => {
      const made = new Uint8Array(side * side)
      for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) made[i] = f(Math.max(Math.abs(x - 99.5), Math.abs(y - 99.5)) - 50)
      return made
    }
    const fall = (out: number): number => Math.max(0, Math.min(1, 0.5 - out / 20))
    const shape = plane((out) => (out < 0 ? 255 : 0))
    const lit = plane((out) => (out < 0 ? light : behind))
    return {
      width: side,
      height: side,
      light: lit,
      soft: lit,
      around: plane((out) => light * fall(out)),
      cut: { shape, within: plane((out) => 255 * fall(out)), rim: plane((out) => 255 * fall(out)) }
    }
  }
  const at = (pixels: Uint8Array, x: number, y: number): number[] => [...pixels.subarray((y * side + x) * 4, (y * side + x) * 4 + 4)]

  it('is clear round it with the paper’s colour under the clear part, and has a rim of bare paper', () => {
    const pixels = painted(planes(0, 255))
    expect(at(pixels, 5, 5)).toEqual([...PAPER, 0])
    expect(at(pixels, 48, 100)).toEqual([...PAPER, 255])
    const inked = [...pixels].filter((_, i) => i % 4 === 0 && pixels[i] < 60).length
    expect(inked).toBeGreaterThan(9000)
  })

  it('stands on its ground when it has one, with nothing clear', () => {
    const pixels = painted(planes(0, 255), { ...LOOK, ground: '#e5281e' })
    expect(at(pixels, 5, 5)).toEqual([229, 40, 30, 255])
    expect(at(pixels, 48, 100)).toEqual([...PAPER, 255])
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) throw new Error('a clear pixel')
  })

  it('has the same dots before a black wall and before a white one', () => {
    const pixels = painted(planes(120, 0))
    expect(pixels).toEqual(painted(planes(120, 255)))
    // And as dark at its edge as in its middle: nothing of what was cut away counts as light beside it.
    const inked = (from: number, to: number): number => {
      let sum = 0
      for (let y = 60; y < 140; y++) for (let x = from; x < to; x++) sum += (PAPER[0] - at(pixels, x, y)[0]) / (PAPER[0] - INK[0])
      return sum / (80 * (to - from))
    }
    expect(Math.abs(inked(50, 68) - inked(91, 109))).toBeLessThan(0.05)
  })
})

describe('the light of a picture', () => {
  const [width, height] = [320, 200]
  /** A subject in the middle: its left half in shadow. */
  const picture = (behind: number, [dark, bright]: [number, number] = [45, 175]): { light: Uint8Array; shape: Uint8Array } => {
    const light = new Uint8Array(width * height)
    const shape = new Uint8Array(width * height)
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const inside = x >= 60 && x < 260 && y >= 20
        shape[i] = inside ? 255 : 0
        light[i] = inside ? (x < 160 ? dark : bright) + ((x * 7 + y * 13) % 30) : behind
      }
    }
    return { light, shape }
  }
  const read = ({ light, shape }: ReturnType<typeof picture>, by: number | null): { light: Uint8Array; tone: Float32Array } => {
    const own = light.slice()
    const seen = by === null ? null : liftReader(light, shape, width, height, by)
    for (let y = 0; y < height; y++) seen?.row(y)
    const reader = lightReader(own, shape, width, height, seen?.lift() ?? null)
    for (let y = 0; y < height; y++) reader.row(y)
    return { light: own, tone: reader.tone() }
  }
  const mean = (plane: Uint8Array, from: number, to: number): number => {
    let sum = 0
    for (let y = 60; y < 180; y++) for (let x = from; x < to; x++) sum += plane[y * width + x]
    return sum / (120 * (to - from))
  }

  it('has its black and its white in the subject, whatever is behind it', () => {
    expect(read(picture(0), null).tone).toEqual(read(picture(255), null).tone)
    const { tone } = read(picture(255), null)
    expect(tone[45]).toBe(0)
    expect(tone[204]).toBe(1)
  })

  it('is not stretched to black and white on a subject that is one flat grey', () => {
    const { tone } = read(picture(0, [120, 120]), null)
    expect(tone[120]).toBeGreaterThan(0.2)
    expect(tone[149]).toBeLessThan(0.8)
  })

  it('is lifted on the shadow side, towards the bright one', () => {
    const before = picture(255)
    const { light } = read(before, 8)
    const gap = (plane: Uint8Array): number => mean(plane, 180, 240) - mean(plane, 80, 140)
    expect(mean(light, 80, 140)).toBeGreaterThan(mean(before.light, 80, 140) + 15)
    expect(gap(light)).toBeLessThan(0.5 * gap(before.light))
    expect(gap(light)).toBeGreaterThan(0)
  })

  it('is lifted by the subject alone: its edge before a bright wall is no darker than its middle', () => {
    const { light } = read(picture(255), 8)
    expect(mean(light, 60, 70)).toBeGreaterThan(mean(light, 90, 110) - 4)
    const black = read(picture(0), 8)
    expect(Math.abs(mean(black.light, 60, 70) - mean(light, 60, 70))).toBeLessThan(3)
  })

  it('is lifted alike from the small copy and from the picture itself', () => {
    const small = read(picture(255), 8).light
    const full = read(picture(255), 1).light
    let [sum, most, n] = [0, 0, 0]
    for (let y = 20; y < height; y++) {
      for (let x = 60; x < 260; x++, n++) {
        const off = Math.abs(small[y * width + x] - full[y * width + x])
        sum += off
        most = Math.max(most, off)
      }
    }
    expect(sum / n).toBeLessThan(3)
    expect(most).toBeLessThan(16)
  })
})
