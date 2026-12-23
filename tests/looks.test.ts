import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { LOOKS, LOOK_STRENGTH, cubeFor, lookById, luma, sCurve, CUBE_SIZE, type Rgb } from '@shared/render/looks'
import { lookCard, lookSample } from '@shared/render/lookSample'
import { parseCube, sampleNearest, type CubeLut } from '@shared/render/cube'

/*
 * The built-in looks.
 *
 * They exist because a LUT picker that only says "load a .cube" is useless to
 * anyone who does not already own LUTs. Being generated, they are also the one
 * place a colour bug would be silent — a look that clips or inverts still
 * produces a valid file.
 */

describe('LOOKS', () => {
  it('has a unique id for every look', () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length)
  })

  it('says what each one does, in words someone choosing would use', () => {
    for (const look of LOOKS) {
      expect(look.name.length).toBeGreaterThan(2)
      expect(look.description.length).toBeGreaterThan(10)
    }
  })

  it('never sends a colour outside the cube', () => {
    // A value past 1 is silently clipped by the render and looks like blown
    // highlights nobody asked for.
    for (const look of LOOKS) {
      for (let i = 0; i <= 8; i++) {
        for (const rgb of [
          [i / 8, 0, 0],
          [0, i / 8, 0],
          [0, 0, i / 8],
          [i / 8, i / 8, i / 8],
          [1, i / 8, 0]
        ] as Rgb[]) {
          for (const v of look.apply(rgb)) {
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
          }
        }
      }
    }
  })

  it('keeps black dark and white bright', () => {
    // A look that lifts black to mid-grey or crushes white is broken, whatever
    // it was aiming for.
    for (const look of LOOKS) {
      expect(luma(look.apply([0, 0, 0]))).toBeLessThan(0.2)
      expect(luma(look.apply([1, 1, 1]))).toBeGreaterThan(0.75)
    }
  })

  it('rises monotonically in luma, so no look inverts the picture', () => {
    for (const look of LOOKS) {
      let previous = -1
      for (let i = 0; i <= 16; i++) {
        const y = luma(look.apply([i / 16, i / 16, i / 16]))
        expect(y).toBeGreaterThanOrEqual(previous - 0.001)
        previous = y
      }
    }
  })

  it('actually changes the picture', () => {
    // A no-op look would be indistinguishable from the LUT failing to load.
    for (const look of LOOKS) {
      const before: Rgb = [0.6, 0.35, 0.25]
      const after = look.apply(before)
      const moved = after.some((v, i) => Math.abs(v - before[i]) > 0.01)
      expect(moved, `${look.id} does nothing`).toBe(true)
    }
  })

  describe('individual looks', () => {
    it('makes Noir actually grey', () => {
      const [r, g, b] = lookById('noir')!.apply([0.8, 0.2, 0.3])
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.01)
    })

    it('lifts the blacks for Faded, which is the whole effect', () => {
      expect(luma(lookById('faded')!.apply([0, 0, 0]))).toBeGreaterThan(0.04)
    })

    it('cools the shadows and warms the highlights for Teal & Orange', () => {
      const shadow = lookById('teal-orange')!.apply([0.12, 0.12, 0.12])
      const highlight = lookById('teal-orange')!.apply([0.85, 0.85, 0.85])
      expect(shadow[2]).toBeGreaterThan(shadow[0])
      expect(highlight[0]).toBeGreaterThan(highlight[2])
    })

    it('drains colour for Bleach Bypass', () => {
      const before: Rgb = [0.9, 0.2, 0.2]
      const after = lookById('bleach-bypass')!.apply(before)
      const spread = (c: Rgb): number => Math.max(...c) - Math.min(...c)
      expect(spread(after)).toBeLessThan(spread(before))
    })
  })
})

describe('sCurve', () => {
  it('leaves the ends and the middle alone', () => {
    for (const amount of [0.3, -0.3, 1]) {
      expect(sCurve(0, amount)).toBeCloseTo(0, 5)
      expect(sCurve(1, amount)).toBeCloseTo(1, 5)
      expect(sCurve(0.5, amount)).toBeCloseTo(0.5, 5)
    }
  })

  it('darkens below the midpoint and lifts above it', () => {
    expect(sCurve(0.25, 0.5)).toBeLessThan(0.25)
    expect(sCurve(0.75, 0.5)).toBeGreaterThan(0.75)
  })

  it('does nothing at zero', () => {
    expect(sCurve(0.3, 0)).toBe(0.3)
  })
})

describe('cubeFor', () => {
  it('writes a file our own parser reads back', () => {
    // The generator and the reader are the two halves of the same contract.
    const lut = parseCube(cubeFor(lookById('noir')!, 5))
    expect(lut.size).toBe(5)
    expect(lut.title).toBe('Noir')
    expect(lut.data).toHaveLength(5 ** 3 * 3)
  })

  it('writes entries red-fastest, the order ffmpeg expects', () => {
    /*
     * The bug that would ship silently: a cube with the axes transposed still
     * loads, still looks plausible on greys, and is wrong on everything else.
     * Teal & Orange is asymmetric in red and blue, so it catches a transpose.
     */
    const look = lookById('teal-orange')!
    const lut = parseCube(cubeFor(look, 17))
    for (const probe of [
      [1, 0, 0],
      [0, 0, 1],
      [0.75, 0.5, 0.25]
    ] as Rgb[]) {
      const sampled = sampleNearest(lut, ...probe)
      const direct = look.apply(probe)
      for (let i = 0; i < 3; i++) expect(sampled[i]).toBeCloseTo(direct[i], 1)
    }
  })

  it('defaults to a resolution fine enough not to band', () => {
    expect(CUBE_SIZE).toBeGreaterThanOrEqual(17)
  })

  it('produces a file for every shipped look', () => {
    for (const look of LOOKS) {
      expect(() => parseCube(cubeFor(look, 9))).not.toThrow()
    }
  })
})

/* ---------------------------------------------------- the Looks tile's cards */

/** The cube at a colour, all eight neighbours weighed: `sampleNearest` is too coarse to hold a card to. */
function cubeAt(lut: CubeLut, rgb: Rgb): Rgb {
  const last = lut.size - 1
  const low = rgb.map((v) => Math.min(last - 1, Math.floor(v * last)))
  const out: Rgb = [0, 0, 0]
  for (let corner = 0; corner < 8; corner++) {
    const up = [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1]
    const weight = up.reduce((w, u, i) => w * (u ? rgb[i] * last - low[i] : 1 - (rgb[i] * last - low[i])), 1)
    const at = (low[0] + up[0] + (low[1] + up[1]) * lut.size + (low[2] + up[2]) * lut.size ** 2) * 3
    for (let i = 0; i < 3; i++) out[i] += weight * lut.data[at + i]
  }
  return out
}

describe('a look’s card (lookSample.ts)', () => {
  const SIZE = { width: 60, height: 45 }
  const sample = lookSample(SIZE.width, SIZE.height)
  const pixels = SIZE.width * SIZE.height
  const at = (i: number): Rgb => [sample[i * 3], sample[i * 3 + 1], sample[i * 3 + 2]]

  it('is the sample through the look’s own .cube, at the strength its layer lands at', () => {
    for (const look of LOOKS) {
      const lut = parseCube(cubeFor(look))
      const card = lookCard(look, sample)
      expect(card).toHaveLength(pixels * 4)
      let worst = 0
      for (let i = 0; i < pixels; i++) {
        const from = at(i)
        const to = cubeAt(lut, from)
        for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(card[i * 4 + k] - 255 * (from[k] * (1 - LOOK_STRENGTH) + to[k] * LOOK_STRENGTH)))
        expect(card[i * 4 + 3]).toBe(255)
      }
      expect(worst, look.id).toBeLessThanOrEqual(4)
    }
  })

  it('with no look is the sample untouched', () => {
    const card = lookCard(null, sample)
    for (let i = 0; i < pixels; i++) for (let k = 0; k < 3; k++) expect(Math.abs(card[i * 4 + k] - sample[i * 3 + k] * 255)).toBeLessThanOrEqual(0.51)
  })

  it('tells every two apart, the untouched one too', () => {
    const cards = [null, ...LOOKS].map((look) => ({ id: look?.id ?? 'none', card: lookCard(look, sample) }))
    cards.forEach((a, n) => {
      for (const b of cards.slice(n + 1)) {
        const off = a.card.reduce((sum, v, i) => sum + Math.abs(v - b.card[i]), 0) / (pixels * 3)
        expect(off, `${a.id} and ${b.id}`).toBeGreaterThanOrEqual(2)
      }
    })
  })

  it('shows what a look is judged by: greys from black to white, skin, a saturated red', () => {
    const colours = Array.from({ length: pixels }, (_, i) => at(i))
    const near = (want: Rgb) => colours.filter((c) => c.every((v, i) => Math.abs(v - want[i]) < 0.03)).length / pixels
    for (let step = 0; step < 8; step++) expect(near([step / 7, step / 7, step / 7]), `grey ${step}`).toBeGreaterThan(0.004)
    // The lit cheek, and the top.
    expect(near([0.86, 0.68, 0.55])).toBeGreaterThan(0.004)
    expect(near([0.702, 0.196, 0.18])).toBeGreaterThan(0.02)
    for (const v of sample) expect(v >= 0 && v <= 1).toBe(true)
  })
})

describe('the strength a look is put on at', () => {
  const root = resolve(__dirname, '..')
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name)
      return entry.isDirectory() ? walk(path) : /\.tsx?$/.test(entry.name) ? [path] : []
    })

  /** Every `intensity` written into a look (an object put on `lut`, or one with a `file`), as `file: what it is given`. */
  function written(): string[] {
    const out: string[] = []
    for (const path of walk(join(root, 'src'))) {
      const text = readFileSync(path, 'utf8')
      if (!text.includes('intensity')) continue
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const visit = (node: ts.Node): void => {
        if (ts.isObjectLiteralExpression(node)) {
          const named = (name: string) => node.properties.find((p) => p.name?.getText(file) === name)
          const intensity = named('intensity')
          const onLut = ts.isPropertyAssignment(node.parent) && node.parent.name.getText(file) === 'lut'
          if (intensity && (onLut || named('file'))) {
            const value = ts.isPropertyAssignment(intensity) ? intensity.initializer.getText(file) : intensity.getText(file)
            out.push(`${relative(root, path).split(sep).join('/')}: ${value}`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(file)
    }
    return out.sort()
  }

  it('is LOOK_STRENGTH, by that name, at every way in', () => {
    expect(LOOK_STRENGTH).toBe(0.8)
    const page = 'src/renderer/src'
    const sites = written()
    expect(sites.filter((s) => s.endsWith(': LOOK_STRENGTH'))).toEqual([
      `${page}/components/ClipMenu.tsx: LOOK_STRENGTH`,
      `${page}/components/Inspector.tsx: LOOK_STRENGTH`,
      `${page}/harness/census.ts: LOOK_STRENGTH`,
      // The Looks tile's layer, and a .cube of the person's own.
      `${page}/store.ts: LOOK_STRENGTH`,
      `${page}/store.ts: LOOK_STRENGTH`
    ])
    // The two that are not a look being put on by hand: the Intensity slider, and the Director's own by the ad's mood.
    // The reader of a saved project keeps what the file says.
    expect(sites.filter((s) => !s.endsWith(': LOOK_STRENGTH'))).toEqual([
      `${page}/components/Inspector.tsx: v / 100`,
      'src/shared/director/apply2.ts: 0.6 + 0.3 * intensity',
      'src/shared/project/sanitize.ts: or(n, 0)'
    ])
  })
})
