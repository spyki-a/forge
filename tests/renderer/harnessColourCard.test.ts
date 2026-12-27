import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSolidSvg } from '@shared/render/text'
import type { CardGradient, CardShape } from '@shared/timeline'

/*
 * The harness page's colour card (UI round 1, build 2). Its bridge painted a
 * rectangle of its own, so a mixed card was flat there and a check by eye
 * passed on nothing: it now paints the very SVG main rasterises, at the size
 * asked for. The page's image and canvas are stood in for; what a browser
 * makes of the SVG is the page's to show.
 */

type Draw = (o: { clipId: string; color: string; opacity: number; width: number; height: number; gradient?: CardGradient; shape?: CardShape }) => Promise<string>
let draw: Draw
let drawn: { svg: string; at: number[]; canvas: [number, number] }[]
let broken = false
let put: { data: Uint8ClampedArray; width: number; height: number }[]

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  loaded = false
  #src = ''
  get src(): string {
    return this.#src
  }
  set src(value: string) {
    this.#src = value
    // Not at once: a picture drawn before it has loaded is an empty one.
    queueMicrotask(() => {
      this.loaded = !broken
      ;(broken ? this.onerror : this.onload)?.()
    })
  }
}

beforeEach(async () => {
  vi.resetModules()
  drawn = []
  put = []
  broken = false
  vi.stubGlobal('window', {})
  vi.stubGlobal('Image', FakeImage)
  vi.stubGlobal('ImageData', class {
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  })
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (image: FakeImage, ...at: number[]) => {
            const [head, body] = image.src.split(/,(.*)/s)
            expect(head).toBe('data:image/svg+xml')
            drawn.push({ svg: image.loaded ? decodeURIComponent(body) : 'nothing', at, canvas: [canvas.width, canvas.height] })
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
          putImageData: (picture: (typeof put)[number]) => put.push(picture)
        }),
        toDataURL: () => 'data:image/png;base64,card'
      }
      return canvas
    }
  })
  const mod = await import('../../src/renderer/src/harness/bridge')
  mod.installHarnessBridge()
  draw = (window as unknown as { forge: { renderSolid: Draw } }).forge.renderSolid
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the harness page’s colour card', () => {
  it('is the SVG main draws, flat and mixed, over the whole of a canvas of the size asked for', async () => {
    const gradient = { to: '#ffb35c', via: '#d6457a', angle: 45 }
    expect(await draw({ clipId: 'c', color: '#3b1d6e', opacity: 0.4, width: 1080, height: 1920, gradient })).toBe('data:image/png;base64,card')
    await draw({ clipId: 'c', color: '#3b1d6e', opacity: 0.4, width: 1920, height: 1080 })
    expect(drawn).toEqual([
      { svg: buildSolidSvg('#3b1d6e', 0.4, 1080, 1920, gradient), at: [0, 0, 1080, 1920], canvas: [1080, 1920] },
      { svg: buildSolidSvg('#3b1d6e', 0.4, 1920, 1080), at: [0, 0, 1920, 1080], canvas: [1920, 1080] }
    ])
    expect(drawn[0].svg).toContain('#ffb35c')
    expect(drawn[1].svg).not.toContain('Gradient')
  })

  it('a shape is cut out by main’s own painter, from the card drawn at the size of the shape’s box', async () => {
    const shape = { kind: 'round', ratio: 3, radius: 0 } as const
    expect(await draw({ clipId: 'c', color: '#3b1d6e', opacity: 1, width: 60, height: 80, shape })).toBe('data:image/png;base64,card')
    expect(drawn).toEqual([{ svg: buildSolidSvg('#3b1d6e', 1, 60, 20), at: [0, 0, 60, 20], canvas: [60, 80] }])
    expect(put).toHaveLength(1)
    const [{ data, width, height }] = put
    expect([width, height, data.length]).toEqual([60, 80, 60 * 80 * 4])
    const alpha = (x: number, y: number): number => data[(y * 60 + x) * 4 + 3]
    expect([alpha(0, 29), alpha(0, 30), alpha(59, 49), alpha(59, 50)]).toEqual([0, 255, 255, 0])
  })

  it('a picture that does not load is a refusal, not an empty card', async () => {
    broken = true
    await expect(draw({ clipId: 'c', color: '#3b1d6e', opacity: 1, width: 16, height: 16 })).rejects.toThrow('The colour card could not be drawn')
    expect(drawn).toEqual([])
  })
})
