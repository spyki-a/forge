import { describe, expect, it } from 'vitest'
import type { CardShape, Clip } from '@shared/timeline'
import { CARD_SHAPES, cardShape, dotsAgain, shapeAsShown, shapeBox, shapeInto, shapePainter, shapeSize } from '@shared/render/cardShape'

/*
 * A colour card cut to a shape (src/shared/render/cardShape.ts): what a project
 * file may say of one, the box it stands in, and the drawing itself. The file
 * main writes of it is tests/cardPicture.test.ts, the export
 * tests/integration/cardShape.int.test.ts.
 */

const CANVASES = [[270, 480], [480, 270], [270, 270]] as const
const SHAPES: [string, CardShape][] = [
  ['a circle', CARD_SHAPES.circle],
  ['a bar', CARD_SHAPES.round],
  ['a tall bar with small corners', { kind: 'round', ratio: 0.4, radius: 0.1 }],
  ['a star', CARD_SHAPES.burst],
  ['a stroke', CARD_SHAPES.brush],
  ['dots', { ...CARD_SHAPES.fade, ratio: 0.9 }]
]
const COLOUR = [229, 40, 30]

interface Picture {
  width: number
  height: number
  /** 0 to 1. */
  alpha: (x: number, y: number) => number
  colour: (x: number, y: number) => number[]
}

function draw(shape: CardShape, width: number, height: number, card = [...COLOUR, 255]): Picture {
  const box = shapeBox(shape, width, height)
  const { pixels, row } = shapePainter(shape, Uint8Array.from({ length: box.width * box.height * 4 }, (_, i) => card[i % 4]), width, height)
  for (let y = 0; y < height; y++) row(y)
  const at = (x: number, y: number): number => (y * width + x) * 4
  return { width, height, alpha: (x, y) => pixels[at(x, y) + 3] / 255, colour: (x, y) => [...pixels.subarray(at(x, y), at(x, y) + 3)] }
}

/** Covered pixels of a part of the picture, over its size. */
function covered(p: Picture, x0 = 0, y0 = 0, x1 = p.width, y1 = p.height): number {
  let sum = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += p.alpha(x, y)
  return sum / ((x1 - x0) * (y1 - y0))
}

describe('a shape as a project file says it', () => {
  it('comes back as it is, a new object of its known keys', () => {
    for (const [name, shape] of SHAPES) {
      const got = cardShape({ ...shape, href: 'http://x' })
      expect(got, name).toEqual(shape)
      expect(got).not.toBe(shape)
    }
  })

  it('is the whole card for anything that is none', () => {
    for (const no of [undefined, null, 'circle', 3, [], ['circle'], {}, { kind: 'heart' }, { kind: 'constructor' }, { kind: ['circle'] }]) expect(cardShape(no)).toBeNull()
  })

  it('holds every number in its bounds, and takes the ready one for what is no number', () => {
    expect(cardShape({ kind: 'round', ratio: 0, radius: 9 })).toEqual({ kind: 'round', ratio: 0.05, radius: 0.5 })
    expect(cardShape({ kind: 'round', ratio: '3', radius: NaN })).toEqual(CARD_SHAPES.round)
    expect(cardShape({ kind: 'burst', points: 1e9, deep: -1 })).toEqual({ kind: 'burst', points: 60, deep: 0.1 })
    expect(cardShape({ kind: 'burst', points: 12.4, deep: Infinity })).toEqual({ kind: 'burst', points: 12, deep: CARD_SHAPES.burst.deep })
    expect(cardShape({ kind: 'brush', ratio: 1e6, seed: -4 })).toEqual({ kind: 'brush', ratio: 20, seed: 0 })
    expect(cardShape({ kind: 'brush', ratio: 5, seed: 1e30 })).toEqual({ kind: 'brush', ratio: 5, seed: 0xffffffff })
    expect(cardShape({ kind: 'fade', ratio: 2, cell: 0, from: -9, to: 9, way: 'round' })).toEqual({ kind: 'fade', ratio: 2, cell: 0.004, from: -1, to: 2, way: 'down' })
    expect(cardShape({ kind: 'fade' })).toEqual(CARD_SHAPES.fade)
    expect(cardShape({ kind: 'fade', cell: 99 })).toMatchObject({ cell: 20 })
  })
})

describe('the box a shape stands in', () => {
  it('is the largest of its ratio the picture holds, in the middle, in whole pixels', () => {
    for (const [width, height] of [...CANVASES, [1080, 1920], [1921, 1081], [7, 900]] as const) {
      for (const [name, shape] of SHAPES) {
        const box = shapeBox(shape, width, height)
        const ratio = 'ratio' in shape ? shape.ratio : 1
        const said = `${name} on ${width}x${height}: ${JSON.stringify(box)}`
        expect(Object.values(box).every(Number.isInteger), said).toBe(true)
        expect([2 * box.x + box.width, 2 * box.y + box.height], said).toEqual([width, height])
        expect(Math.min(box.x, box.y), said).toBe(0)
        // Within the pixel that whole numbers cost on either side.
        expect(Math.abs(box.width - Math.min(width, height * ratio)), said).toBeLessThanOrEqual(1)
        expect(Math.abs(box.height - Math.min(height, width / ratio)), said).toBeLessThanOrEqual(1)
        expect(Math.min(box.width, box.height), said).toBeGreaterThan(0)
      }
    }
  })
})

describe('a shape put into a place on the picture', () => {
  const TALL = { width: 1080, height: 1920 }

  it('is as large as the place holds, and dots take all of it', () => {
    const block = { width: 1080, height: 768 }
    for (const [name, shape] of SHAPES) {
      const into = shapeInto(shape, block, TALL)
      const size = shapeSize(into.shape, TALL, into.scale)
      const said = `${name}: ${JSON.stringify(into)}`
      expect(size.width <= block.width + 1e-6 && size.height <= block.height + 1e-6, said).toBe(true)
      expect(Math.max(size.width / block.width, size.height / block.height), said).toBeCloseTo(1, 9)
      if (shape.kind === 'fade') expect([size.width, size.height], said).toEqual([expect.closeTo(1080, 6), expect.closeTo(768, 6)])
      else expect(into.shape, name).toEqual(shape)
    }
    expect(shapeInto(CARD_SHAPES.circle, block, TALL).scale).toBeCloseTo(768 / 1080, 9)
    expect(shapeInto(CARD_SHAPES.circle, TALL, TALL).scale).toBe(1)
  })

  it('has fewer dots in a small place, not finer ones', () => {
    const small = shapeInto(CARD_SHAPES.fade, { width: 270, height: 270 }, TALL)
    expect(small.scale).toBe(0.25)
    expect((small.shape as { cell: number }).cell * small.scale).toBeCloseTo(CARD_SHAPES.fade.cell, 9)
    // Smaller than one step of them.
    const speck = shapeInto(CARD_SHAPES.fade, { width: 24, height: 24 }, TALL)
    expect((speck.shape as { cell: number }).cell * speck.scale).toBeCloseTo(CARD_SHAPES.fade.cell, 9)
  })

  it('dots keep their part of the frame and their step when the video turns, and every other clip is itself', () => {
    const clip = (shape: CardShape | undefined, transform: Partial<Clip['transform']> = {}): Clip =>
      ({ id: 'c', transform: { x: 0.1, y: 0.2, scale: 1, rotation: 5, opacity: 1, ...transform }, solid: { color: '#e5281e', opacity: 1, version: 1, ...(shape ? { shape } : {}) } }) as Clip
    const WIDE = { width: 1920, height: 1080 }
    // The whole frame, and the lower two fifths of it.
    for (const [ratio, part] of [[1080 / 1920, [1, 1]], [1080 / 768, [1, 0.4]]] as const) {
      const turned = dotsAgain(clip({ ...CARD_SHAPES.fade, ratio }), TALL, WIDE)
      const shape = turned.solid!.shape as Extract<CardShape, { kind: 'fade' }>
      const size = shapeSize(shape, WIDE, turned.transform.scale)
      expect([size.width / 1920, size.height / 1080]).toEqual(part.map((v) => expect.closeTo(v, 6)))
      expect(shape.cell * turned.transform.scale).toBeCloseTo(CARD_SHAPES.fade.cell, 9)
      expect(turned.transform).toMatchObject({ x: 0.1, y: 0.2, rotation: 5 })
      const back = dotsAgain(turned, WIDE, TALL)
      expect((back.solid!.shape as { ratio: number }).ratio).toBeCloseTo(ratio, 9)
      expect(back.transform.scale).toBeCloseTo(1, 9)
    }
    for (const other of [clip(undefined), clip(CARD_SHAPES.circle), clip(CARD_SHAPES.brush, { scale: 1.6 }), { id: 't' } as Clip]) expect(dotsAgain(other, TALL, WIDE)).toBe(other)
  })

  it('smaller dots, and ones whose box was pulled, keep the part and the step that were SEEN, in one scale', () => {
    const WIDE = { width: 1920, height: 1080 }
    // Seen by the shorter side of the box, as the window fits them into it: half the frame, and two fifths of it.
    for (const [transform, part] of [[{ scale: 0.5 }, 0.5], [{ scale: 0.8, scaleY: 0.4 }, 0.4], [{ scale: 0.4, scaleY: 0.8 }, 0.4]] as const) {
      const was = { id: 'c', transform: { x: 0, y: 0, rotation: 0, opacity: 1, ...transform }, solid: { color: '#e5281e', opacity: 1, version: 1, shape: { ...CARD_SHAPES.fade, ratio: 1080 / 1920, cell: 0.05 } } } as unknown as Clip
      const now = dotsAgain(was, TALL, WIDE)
      const shape = now.solid!.shape as Extract<CardShape, { kind: 'fade' }>
      const size = shapeSize(shape, WIDE, now.transform.scale)
      const said = JSON.stringify(transform)
      expect([size.width / 1920, size.height / 1080], said).toEqual([expect.closeTo(part, 6), expect.closeTo(part, 6)])
      expect(shape.cell * now.transform.scale, said).toBeCloseTo(0.05 * part, 9)
      expect(now.transform, said).not.toHaveProperty('scaleY')
    }
  })
})

describe('the drawing', () => {
  for (const [width, height] of CANVASES) {
    it(`a circle at ${width}x${height} is one: as far out in every direction, and as wide as the shorter side`, () => {
      const p = draw(CARD_SHAPES.circle, width, height)
      const r = Math.min(width, height) / 2
      // How far out its edge is, by what is covered along a ray.
      const out = (angle: number): number => {
        let far = 0
        for (let d = 0; d < Math.hypot(width, height) / 2; d += 0.25) {
          const [x, y] = [Math.floor(width / 2 + Math.cos(angle) * d), Math.floor(height / 2 + Math.sin(angle) * d)]
          if (x >= 0 && y >= 0 && x < width && y < height) far += 0.25 * p.alpha(x, y)
        }
        return far
      }
      for (let i = 0; i < 16; i++) expect(Math.abs(out((i * Math.PI) / 8) - r), `at ${i * 22.5} degrees`).toBeLessThan(1)
      expect(covered(p)).toBeCloseTo((Math.PI * r * r) / (width * height), 3)
    })
  }

  it('a bar is as wide by its height as it says, with corners of its own height’s share', () => {
    const p = draw({ kind: 'round', ratio: 3, radius: 0.5 }, 300, 200)
    // 300 by 100 from y 50: straight along the top between the two half circles, and nothing in the corners.
    expect([p.alpha(150, 49), p.alpha(150, 50), p.alpha(52, 50), p.alpha(8, 58)]).toEqual([0, 1, expect.closeTo(1, 1), 0])
    expect(covered(p)).toBeCloseTo((200 * 100 + Math.PI * 50 * 50) / (300 * 200), 3)
    const square = draw({ kind: 'round', ratio: 3, radius: 0 }, 300, 200)
    expect(square.alpha(0, 50)).toBe(1)
    // The posters' own corners, .21 of the height: 21 pixels of a bar 300 by 100, so the first row begins 21 in.
    const posters = draw({ kind: 'round', ratio: 3, radius: 0.21 }, 300, 200)
    expect(covered(posters)).toBeCloseTo((300 * 100 - (4 - Math.PI) * 21 * 21) / (300 * 200), 3)
    expect([posters.alpha(0, 73), posters.alpha(23, 50), posters.alpha(3, 53)]).toEqual([1, 1, 0])
    // One taller than wide: its corners are held to half its width.
    expect(covered(draw({ kind: 'round', ratio: 0.4, radius: 0.5 }, 80, 100))).toBeCloseTo((40 * 60 + Math.PI * 20 * 20) / 8000, 2)
  })

  it('a star has the points it says, one upright, and notches as deep', () => {
    const p = draw({ kind: 'burst', points: 20, deep: 0.82 }, 400, 400)
    /** The covered share of a ring at `share` of the way out, and how often it goes in and out. */
    const ring = (share: number): { filled: number; points: number } => {
      const on = Array.from({ length: 1440 }, (_, i) => p.alpha(Math.floor(200 + Math.sin((i * Math.PI) / 720) * 200 * share), Math.floor(200 - Math.cos((i * Math.PI) / 720) * 200 * share)) > 0.5)
      return { filled: on.filter(Boolean).length / 1440, points: on.filter((v, i) => v && !on.at(i - 1)).length }
    }
    expect(ring(0.79)).toEqual({ filled: 1, points: 0 })
    expect(ring(0.9).points).toBe(20)
    expect(ring(0.9).filled).toBeGreaterThan(0.35)
    expect(ring(0.9).filled).toBeLessThan(0.6)
    expect(p.alpha(200, 6)).toBe(1)
    expect(p.alpha(200 + Math.round(Math.sin(Math.PI / 20) * 190), 200 - Math.round(Math.cos(Math.PI / 20) * 190))).toBe(0)
  })

  it('a stroke starts blunt, is full to its middle and runs out in long bristles', () => {
    const p = draw(CARD_SHAPES.brush, 810, 150)
    const tenth = Array.from({ length: 10 }, (_, i) => covered(p, i * 81, 0, (i + 1) * 81))
    // Read off the approved poster's own picture of this stroke, 1750 by 324.
    const approved = [0.697, 0.885, 0.883, 0.901, 0.901, 0.896, 0.894, 0.84, 0.717, 0.239]
    tenth.forEach((v, i) => expect(Math.abs(v - approved[i]), `${tenth.map((t) => t.toFixed(3))}`).toBeLessThan(0.012))
    /** How many bristles stand side by side in a column. */
    const bristles = (x: number): number => Array.from({ length: 150 }, (_, y) => p.alpha(x, y) > 0.5).filter((on, y, all) => on && !all[y - 1]).length
    expect(bristles(300)).toBeLessThan(5)
    expect(bristles(735)).toBeGreaterThan(8)
    // Long ones: a pixel of paint has paint beside it far more often than under it.
    let [along, down, all] = [0, 0, 0]
    for (let y = 20; y < 130; y++) {
      for (let x = 650; x < 760; x++) {
        if (p.alpha(x, y) <= 0.5) continue
        all++
        if (p.alpha(x + 8, y) > 0.5) along++
        if (p.alpha(x, y + 8) > 0.5) down++
      }
    }
    expect(along / all).toBeGreaterThan(down / all + 0.15)
  })

  it('a stroke is its seed’s: the same again, and another for another', () => {
    const one = draw(CARD_SHAPES.brush, 270, 50)
    const apart = (other: Picture): number => {
      let sum = 0
      for (let y = 0; y < 50; y++) for (let x = 0; x < 270; x++) sum += Math.abs(one.alpha(x, y) - other.alpha(x, y))
      return sum
    }
    expect(apart(draw(CARD_SHAPES.brush, 270, 50))).toBe(0)
    expect(apart(draw({ ...CARD_SHAPES.brush, seed: 11 }, 270, 50))).toBeGreaterThan(200)
  })

  it('dots begin as nothing and grow along the way they go', () => {
    const shape = { kind: 'fade', ratio: 1, cell: 0.05, from: 0, to: 1 } as const
    for (const way of ['down', 'up', 'right', 'left'] as const) {
      const p = draw({ ...shape, way }, 200, 200)
      const bands = Array.from({ length: 10 }, (_, i) => {
        const [a, b] = [i * 20, i * 20 + 20]
        return way === 'down' || way === 'up' ? covered(p, 0, a, 200, b) : covered(p, a, 0, b, 200)
      })
      if (way === 'up' || way === 'left') bands.reverse()
      const said = `${way}: ${bands.map((b) => b.toFixed(2))}`
      expect(bands[0], said).toBeLessThan(0.06)
      expect(bands[9], said).toBeGreaterThan(0.94)
      bands.slice(1).forEach((b, i) => expect(b, said).toBeGreaterThan(bands[i]))
    }
  })

  it('dots are a step apart, a share of the shorter side whatever the canvas’s shape', () => {
    for (const [width, height] of [[200, 400], [400, 200], [200, 200]]) {
      const p = draw({ kind: 'fade', ratio: width / height, cell: 0.1, from: 0.3, to: 0.3, way: 'down' }, width, height)
      // A dot stands at the corner, and the next ones along the diagonals: along a row they are a step and its root apart.
      const row = Array.from({ length: width }, (_, x) => p.alpha(x, 0) > 0.5)
      const starts = row.flatMap((on, x) => (on && !row[x - 1] && x > 0 ? [x] : []))
      const step = (starts.at(-1)! - starts[0]) / (starts.length - 1)
      expect(Math.abs(step - 20 * Math.SQRT2), `${width}x${height}: ${starts}`).toBeLessThan(0.6)
    }
  })

  /** The half covered pixels of a picture for each pixel of the edge between what is covered and what is clear. */
  const softness = (p: Picture): number => {
    let [soft, edge] = [0, 0]
    for (let y = 1; y < p.height; y++) {
      for (let x = 1; x < p.width; x++) {
        const v = p.alpha(x, y)
        if (v > 0.1 && v < 0.9) soft++
        if (v > 0.5 !== p.alpha(x - 1, y) > 0.5 || v > 0.5 !== p.alpha(x, y - 1) > 0.5) edge++
      }
    }
    return soft / edge
  }

  it('has an edge one pixel soft: no steps in it, and no haze round it, however large the dots', () => {
    for (const [name, shape] of [
      ...SHAPES.filter(([, { kind }]) => kind !== 'brush' && kind !== 'round'),
      ['small dots', { kind: 'fade', ratio: 1, cell: 0.04, from: 0.3, to: 0.3, way: 'down' }],
      ['large dots', { kind: 'fade', ratio: 1, cell: 0.16, from: 0.3, to: 0.3, way: 'down' }]
    ] as [string, CardShape][]) {
      const soft = softness(draw(shape, 500, 500))
      expect(soft, `${name}: ${soft}`).toBeGreaterThan(0.5)
      expect(soft, `${name}: ${soft}`).toBeLessThan(1.4)
    }
  })

  it('keeps the card’s colour under its clear part, for ffmpeg scales colour and alpha apart', () => {
    for (const [name, shape] of SHAPES) {
      const p = draw(shape, 90, 160)
      let clear = 0
      for (let y = 0; y < 160; y++) {
        for (let x = 0; x < 90; x++) {
          expect(p.colour(x, y), `${name} at ${x},${y}`).toEqual(COLOUR)
          if (p.alpha(x, y) === 0) clear++
        }
      }
      expect(clear, name).toBeGreaterThan(0)
    }
  })

  it('is as see-through as its card', () => {
    expect(draw(CARD_SHAPES.circle, 90, 160, [...COLOUR, 102]).alpha(45, 80)).toBeCloseTo(0.4, 5)
  })
})

describe('the export’s own picture of a shape', () => {
  const PLACED: [string, CardShape, number][] = [
    ['the star of the posters', CARD_SHAPES.burst, 1.3],
    ['a long stroke', CARD_SHAPES.brush, 1.62],
    ['a small full stop', CARD_SHAPES.circle, 0.052],
    ['a circle', CARD_SHAPES.circle, 0.96],
    ['a bar', { kind: 'round', ratio: 2.18, radius: 0.21 }, 0.91],
    ['the seam of two halves', { kind: 'fade', ratio: 5.86, cell: 0.015, from: 0, to: 1.05, way: 'down' }, 1.6],
    ['a strip lower than one step of its dots', { kind: 'fade', ratio: 20, cell: 0.1, from: 0, to: 0.9, way: 'down' }, 1],
    ['dots of nearly the frame’s own shape', { kind: 'fade', ratio: 0.5662, cell: 0.034, from: 0, to: 1, way: 'down' }, 0.8]
  ]

  it('is as large as the clip shows it, and stands where the canvas-sized one stood', () => {
    for (const canvas of [{ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, { width: 1080, height: 1080 }, { width: 2160, height: 3840 }]) {
      for (const [name, shape, scale] of PLACED) {
        const shown = shapeAsShown(shape, canvas, scale)
        const said = `${name} on ${canvas.width}x${canvas.height}: ${JSON.stringify(shown)}`
        // The clip's box, as plan.ts measures it, and the picture fitted into it: one side is the box's own, so ffmpeg scales nothing.
        const box = { width: Math.round((canvas.width * scale) / 2) * 2, height: Math.round((canvas.height * scale) / 2) * 2 }
        expect(shown.width === box.width || shown.height === box.height, said).toBe(true)
        const pad = [box.width - shown.width, box.height - shown.height]
        // Even on each side: half of an odd one is half a pixel, and one that is not even puts the colour a pixel off.
        for (const p of pad) expect([p >= 0, p % 4], said).toEqual([true, 0])
        // Never within a hundredth of the box's shape without being it: ffmpeg would fill the box with it and cut its sides.
        const off = Math.abs(shown.width / shown.height / (box.width / box.height) - 1)
        expect(off === 0 || off >= 0.01, said).toBe(true)
        // The shape itself, against the canvas-sized picture's enlarged.
        const own = shapeBox(shown.shape, shown.width, shown.height)
        const canvasBox = shapeBox(shape, canvas.width, canvas.height)
        expect(Math.abs(own.width - canvasBox.width * scale), said).toBeLessThanOrEqual(2)
        expect(Math.abs(own.height - canvasBox.height * scale), said).toBeLessThanOrEqual(2)
        if (shape.kind === 'fade' && shown.shape.kind === 'fade') {
          const [step, was] = [shown.shape.cell * Math.min(shown.width, shown.height), shape.cell * Math.min(canvas.width, canvas.height) * scale]
          expect(step / was, said).toBeCloseTo(1, 9)
          // And main, which checks what it is sent, draws just that.
          expect(cardShape(shown.shape), said).toEqual(shown.shape)
        }
      }
    }
  })

  it('leaves out most of the clear part: a stroke across the frame is a tenth of the frame’s own pixels', () => {
    const { width, height } = shapeAsShown(CARD_SHAPES.brush, { width: 1080, height: 1920 }, 1.62)
    expect(width * height).toBeLessThan(0.12 * 1080 * 1.62 * 1920 * 1.62)
  })

  it('is never more pixels than a 4K picture and a little, however large it is shown', () => {
    for (const scale of [1.3, 4]) {
      const { width, height } = shapeAsShown(CARD_SHAPES.burst, { width: 3840, height: 2160 }, scale)
      expect(width * height, `${scale}`).toBeLessThanOrEqual(9_100_000)
      expect(Math.min(width, height)).toBeGreaterThan(2800)
    }
  })
})
