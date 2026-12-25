import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * Where the preview draws the shape a clip is filled into: over the clip's
 * box, as the export does (tests/integration/matteShapes.int.test.ts).
 */

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('the shape in the preview', () => {
  it('lies over the clip’s box, not over the picture fitted into it', async () => {
    const drawn: unknown[][] = []
    const ctx = {
      globalCompositeOperation: '',
      clearRect: () => undefined,
      drawImage(...args: unknown[]) {
        drawn.push([this.globalCompositeOperation, ...args])
      }
    }
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) })
    const { mattedSource } = await import('../../src/renderer/src/matte')

    const photo = { photo: true } as unknown as CanvasImageSource
    const word = { word: true } as unknown as CanvasImageSource
    // A wide photo in a tall box: a 90x50 band, 55 below the box's top.
    mattedSource('clip', photo, word, { sx: 1, sy: 2, sw: 3, sh: 4 }, 90, 50, { x: 0, y: -55, width: 90, height: 160 })

    expect(drawn).toEqual([
      ['source-over', photo, 1, 2, 3, 4, 0, 0, 90, 50],
      ['destination-in', word, 0, -55, 90, 160]
    ])

    // A picture that fills its box fills the whole pixels of the scratch as well: no sliver short at its right and foot.
    drawn.length = 0
    mattedSource('clip', photo, word, { sx: 0, sy: 0, sw: 1, sh: 1 }, 522.51, 293.51, { x: 0, y: 0, width: 522.51, height: 293.51 })
    expect(drawn[1].slice(2).map((v) => Number((v as number).toFixed(6)))).toEqual([0, 0, 523, 294])
  })

  it('is the word’s letters alone, as the export bakes them', () => {
    const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/Preview.tsx'), 'utf8')
    const calls = [...source.matchAll(/\btextPreviewCanvas\(\s*layer\.(clip|matteClip)\.id,([\s\S]*?)\n\s*\)/g)]
    expect(calls.map((c) => [c[1], /\btrue\s*$/.test(c[2])])).toEqual([['clip', false], ['matteClip', true]])
  })

  it('is handed the box by the one place that draws it', () => {
    const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/Preview.tsx'), 'utf8')
    const calls = [...source.matchAll(/\bmattedSource\(([\s\S]*?)\n {14}\)/g)]
    expect(calls).toHaveLength(1)
    // `inner` is the fit of the picture in its box, so the box begins at minus its offset.
    expect(calls[0][1].replace(/\s+/g, ' ')).toContain(
      'destination[2], destination[3], { x: -inner.offsetX, y: -inner.offsetY, width: boxOf.width * px, height: boxOf.height * py }'
    )
  })
})
