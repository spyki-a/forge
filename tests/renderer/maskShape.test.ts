import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Mask } from '@shared/render/mask'

/*
 * Where the preview draws a mask and a wipe's pattern: over the clip's box, as
 * the export does (plan.ts draws both on the stream after its fit), and not
 * over the picture fitted into it. The two are one only when the picture fills
 * its box: 16:9 footage in a square window hangs over it, and a tall photo in
 * a wide box leaves bars.
 */

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

/** A page whose canvases write down what is drawn on them, in the scratch's own pixels. */
function page(): { drawn: { canvas: number; op: string; what: string; at: number[] }[] } {
  const drawn: { canvas: number; op: string; what: string; at: number[] }[] = []
  let made = 0
  const canvas = (): unknown => {
    const id = made++
    let move = [0, 0]
    const add = (op: string, what: string, at: number[]): void => {
      drawn.push({ canvas: id, op, what, at: at.map((v) => Number(v.toFixed(4))) })
    }
    const ctx = {
      globalCompositeOperation: 'source-over',
      filter: 'none',
      fillStyle: '',
      saved: [] as number[][],
      setTransform: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => (move = [x, y]),
      translate: (x: number, y: number) => (move = [move[0] + x, move[1] + y]),
      save() {
        this.saved.push(move)
      },
      restore() {
        move = this.saved.pop()!
      },
      clearRect: () => undefined,
      rotate: () => undefined,
      beginPath: () => undefined,
      fill: () => undefined,
      fillRect(x: number, y: number, w: number, h: number) {
        add(this.globalCompositeOperation, 'sheet', [x + move[0], y + move[1], w, h])
      },
      roundRect(x: number, y: number, w: number, h: number, corner: number) {
        add(this.globalCompositeOperation, `rounded ${this.filter}`, [x + move[0], y + move[1], w, h, corner])
      },
      drawImage(image: { name?: string }, ...at: number[]) {
        add(this.globalCompositeOperation, image.name ?? 'canvas', at)
      }
    }
    return { width: 0, height: 0, getContext: () => ctx }
  }
  vi.stubGlobal('document', {
    createElement: canvas,
    getElementById: () => ({ isConnected: true, setAttribute: () => undefined })
  })
  return { drawn }
}

const picture = { name: 'picture' } as unknown as CanvasImageSource
const pattern = { name: 'pattern' } as unknown as CanvasImageSource
const rect = { sx: 1, sy: 2, sw: 3, sh: 4 }
const WINDOW: Mask = {
  mode: 'reveal',
  blur: 0,
  shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.5, height: 0.5, rotation: 0, radius: 0.25, feather: 0, invert: false }
}

/** 16:9 footage covering a square window, and a tall photo inside a wide box: the picture's size, and the box on it. */
const CASES = [
  { name: 'a wide film covering a square box', width: 576, height: 324, box: { x: 126, y: 0, width: 324, height: 324 } },
  { name: 'a tall photo inside a wide box', width: 100, height: 200, box: { x: -150, y: 0, width: 400, height: 200 } }
]

describe('a mask in the preview', () => {
  it.each(CASES)('is measured on the clip’s box: $name', async ({ width, height, box }) => {
    const { drawn } = page()
    const { maskedSource } = await import('../../src/renderer/src/maskPreview')
    maskedSource('clip', picture, WINDOW, rect, width, height, undefined, box)

    const shape = drawn.filter((d) => d.what.startsWith('rounded'))
    const short = Math.min(box.width, box.height) / 2
    // The whole box, its corners a share of the box's shorter half.
    expect(shape).toEqual([expect.objectContaining({ what: 'rounded none', at: [box.x, box.y, box.width, box.height, 0.25 * short] })])
    // The picture still fills its own scratch.
    expect(drawn.find((d) => d.what === 'picture')!.at).toEqual([1, 2, 3, 4, 0, 0, width, height])
  })

  it('has a soft edge from the shape’s own edge inward, in steps that add up to whole', async () => {
    const { drawn } = page()
    const { maskedSource } = await import('../../src/renderer/src/maskPreview')
    const { width, height, box } = CASES[0]
    // 20 % of the shorter half is 32 px: 51 steps, each 5 of the 255 levels.
    maskedSource('clip', picture, { ...WINDOW, shape: { ...WINDOW.shape, feather: 0.2 } }, rect, width, height, undefined, box)
    const steps = drawn.filter((d) => d.what === 'rounded none')
    expect(steps).toHaveLength(51)
    expect(new Set(steps.map((d) => d.op))).toEqual(new Set(['lighter']))
    const inset = steps.map((d) => d.at[0] - box.x)
    expect(Math.min(...inset)).toBeCloseTo(32.4 * (0.5 / 51), 3)
    expect(Math.max(...inset)).toBeCloseTo(32.4 * (50.5 / 51), 3)
  })

  it('is drawn once while it stands still, and again when it, the picture or its box changes', async () => {
    const { drawn } = page()
    const { maskedSource } = await import('../../src/renderer/src/maskPreview')
    const { width, height, box } = CASES[0]
    const shapes = (): number => drawn.filter((d) => d.what.startsWith('rounded')).length
    const frame = (mask: Mask, w = width, at = box): unknown => maskedSource('clip', picture, mask, rect, w, height, undefined, at)
    frame(WINDOW)
    frame({ ...WINDOW, shape: { ...WINDOW.shape } })
    expect(shapes()).toBe(1)
    frame({ ...WINDOW, shape: { ...WINDOW.shape, x: 0.4 } })
    expect(shapes()).toBe(2)
    frame({ ...WINDOW, shape: { ...WINDOW.shape, x: 0.4 } }, width, { ...box, x: 100 })
    expect(shapes()).toBe(3)
    // Another size empties the canvas, whatever the mask.
    frame({ ...WINDOW, shape: { ...WINDOW.shape, x: 0.4 } }, width + 10, { ...box, x: 100 })
    expect(shapes()).toBe(4)
    // And the picture is cut to it every time.
    expect(drawn.filter((d) => d.op === 'destination-in')).toHaveLength(5)
  })

  it('turned inside out, clears the whole picture and not the box alone', async () => {
    const { drawn } = page()
    const { maskedSource } = await import('../../src/renderer/src/maskPreview')
    const { width, height, box } = CASES[0]
    maskedSource('clip', picture, { ...WINDOW, shape: { ...WINDOW.shape, invert: true, width: 0.3 } }, rect, width, height, undefined, box)
    expect(drawn.filter((d) => d.what === 'sheet')).toEqual([expect.objectContaining({ op: 'xor', at: [0, 0, width, height] })])
  })

  it('ends on a whole pixel when the box is the picture, though neither is one', async () => {
    const { drawn } = page()
    const { maskedSource } = await import('../../src/renderer/src/maskPreview')
    maskedSource('clip', picture, WINDOW, rect, 522.51, 293.51, undefined, { x: 0, y: 0, width: 522.51, height: 293.51 })
    expect(drawn.find((d) => d.what.startsWith('rounded'))!.at.slice(0, 4)).toEqual([0, 0, 523, 294])
  })
})

describe('a wipe in the preview', () => {
  it.each(CASES)('lies over the clip’s box: $name', async ({ width, height, box }) => {
    const { drawn } = page()
    const { wipedSource } = await import('../../src/renderer/src/wipe')
    wipedSource('clip#wipe', picture, pattern, rect, width, height, 0.5, undefined, box)
    expect(drawn).toEqual([
      { canvas: 0, op: 'source-over', what: 'picture', at: [1, 2, 3, 4, 0, 0, width, height] },
      // One pixel past the box, so nothing of the picture beside it shows along its edge.
      { canvas: 0, op: 'destination-in', what: 'pattern', at: [box.x - 1, box.y - 1, box.width + 2, box.height + 2] }
    ])
  })
})

describe('the preview’s draw', () => {
  it('hands the mask and the wipe the box it hands a filled clip’s shape', () => {
    const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/Preview.tsx'), 'utf8')
    expect(source.match(/const boxHere = \{ x: -inner\.offsetX, y: -inner\.offsetY, width: boxOf\.width \* px, height: boxOf\.height \* py \}/g)).toHaveLength(1)
    for (const name of ['maskedSource', 'wipedSource']) {
      const calls = [...source.matchAll(new RegExp(`\\? ${name}\\(([\\s\\S]*?)\\n\\s*\\)\\n`, 'g'))]
      expect(calls, name).toHaveLength(1)
      expect(calls[0][1].trimEnd().endsWith('boxHere'), name).toBe(true)
    }
  })
})
