import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { CardGradient } from '@shared/timeline'
import { glowColour } from '@shared/render/cardColour'
import { GLOW_COLOURS, MIXED_COLOURS } from '@shared/render/cardColours'
import { buildSolidSvg } from '@shared/render/text'

/*
 * A colour card's picture as main draws it (titles.ts renderSolid), with the
 * real sharp. Its size is part of the picture: the edit records the canvas as
 * the card's size and the preview cuts its source in recorded pixels, so a
 * file a third too large showed the top left three quarters of a mixed card
 * and never its last colour, while the export was right.
 */

let root = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-card-picture-'))
  process.env.FORGE_TEST_USERDATA = root
})

afterAll(() => {
  delete process.env.FORGE_TEST_USERDATA
  rmSync(root, { recursive: true, force: true })
})

type Picture = { width: number; height: number; at: (x: number, y: number) => number[] }

async function read(picture: string | Buffer): Promise<Picture> {
  const { data, info } = await sharp(picture).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return {
    width: info.width,
    height: info.height,
    at: (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
  }
}

async function draw(width: number, height: number, gradient?: CardGradient, color = '#ff0000'): Promise<Picture> {
  const { renderSolid } = await import('../src/main/titles')
  const file = await renderSolid({ color, opacity: 1, gradient, clipId: `card-${width}x${height}`, width, height })
  return read(file)
}

const RED_TO_BLUE: CardGradient = { to: '#0000ff', angle: 45 }

describe('a colour card’s picture', () => {
  for (const [width, height] of [[1920, 1080], [720, 1280], [1280, 720]] as const) {
    it(`at ${width}x${height} is exactly that size, and solid to its edges`, async () => {
      for (const gradient of [undefined, RED_TO_BLUE]) {
        const card = await draw(width, height, gradient)
        expect([card.width, card.height]).toEqual([width, height])
        const edge: number[] = []
        for (let x = 0; x < width; x++) edge.push(card.at(x, 0)[3], card.at(x, height - 1)[3])
        for (let y = 0; y < height; y++) edge.push(card.at(0, y)[3], card.at(width - 1, y)[3])
        expect(Math.min(...edge)).toBe(255)
      }
    }, 60_000)
  }

  for (const [width, height] of [[320, 180], [180, 320]] as const) {
    it(`mixed from corner to corner at ${width}x${height}: its first colour, its last, and half of each in the other two`, async () => {
      const card = await draw(width, height, RED_TO_BLUE)
      const near = (got: number[], want: number[], within: number): void =>
        want.forEach((v, i) => expect(Math.abs(got[i] - v), `${got} for ${want}`).toBeLessThanOrEqual(within))
      near(card.at(0, 0), [255, 0, 0, 255], 3)
      near(card.at(width - 1, height - 1), [0, 0, 255, 255], 3)
      near(card.at(width - 1, 0), [127.5, 0, 127.5, 255], 3)
      near(card.at(0, height - 1), [127.5, 0, 127.5, 255], 3)
      // Even all the way: a quarter in is a quarter of the way.
      near(card.at(width / 4, height / 4), [191, 0, 64, 255], 3)
    })
  }

  it('is its middle colour in the middle', async () => {
    const card = await draw(320, 180, { to: '#0000ff', via: '#00ff00', angle: 90 })
    const [r, g, b] = card.at(160, 90)
    expect(g).toBeGreaterThan(248)
    expect(Math.max(r, b)).toBeLessThan(8)
  })

  it('is the picture the Colour tile shows for it, at every shape', async () => {
    // The tile's sample is the same SVG 120 by 90 (panels.tsx ColourFace), its 4:3 box.
    for (const { name, color, gradient } of MIXED_COLOURS) {
      const sample = await read(Buffer.from(buildSolidSvg(color, 1, 120, 90, gradient)))
      for (const [width, height] of [[320, 180], [180, 320]] as const) {
        const card = await draw(width, height, gradient, color)
        for (const across of [0, 0.25, 0.5, 0.75, 1]) {
          for (const down of [0, 0.25, 0.5, 0.75, 1]) {
            const there = (p: Picture): number[] => p.at(Math.round(across * (p.width - 1)), Math.round(down * (p.height - 1)))
            const [want, got] = [there(sample), there(card)]
            const off = Math.max(...want.map((v, i) => Math.abs(v - got[i])))
            expect(off, `${name} at ${width}x${height}, ${across} across and ${down} down: ${got} for ${want}`).toBeLessThanOrEqual(5)
          }
        }
      }
    }
  }, 60_000)

  for (const [width, height] of [[360, 640], [640, 360], [480, 480]] as const) {
    it(`a glow at ${width}x${height} is round and cut off by nothing: at each distance from its middle one colour, the formula’s`, async () => {
      for (const { name, color, gradient } of GLOW_COLOURS) {
        const card = await draw(width, height, gradient, color)
        expect([card.width, card.height]).toEqual([width, height])
        const { x, y, size } = gradient.round!
        const radius = size * Math.sqrt(width * height)
        for (let turn = 0; turn < 16; turn++) {
          const [across, down] = [Math.cos((turn * Math.PI) / 8), Math.sin((turn * Math.PI) / 8)]
          for (const t of [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1, 1.2]) {
            const [px, py] = [Math.floor(x * width + across * t * radius), Math.floor(y * height + down * t * radius)]
            if (px < 0 || py < 0 || px >= width || py >= height) continue
            const want = glowColour(color, gradient, Math.hypot(px + 0.5 - x * width, py + 0.5 - y * height) / radius)
            const off = Math.max(...want.map((v, i) => Math.abs(v - card.at(px, py)[i])))
            expect(off, `${name}, ${t} out, turned ${turn}: ${card.at(px, py)} for ${want}`).toBeLessThanOrEqual(2.5)
          }
        }
      }
    }, 60_000)
  }
})
