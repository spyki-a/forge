import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import type { CardGradient, CardShape } from '@shared/timeline'
import type { glowPainter, RoundMix } from '@shared/render/cardPixels'
import { CARD_SHAPES, type shapePainter } from '@shared/render/cardShape'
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

/*
 * Main paints a glow itself, on its own thread (render/cardPixels.ts). The real
 * painter, with what it was asked for written down, at every row how often the
 * event loop had turned by then, and a clock on which a row takes 1 ms.
 */
const painted = vi.hoisted(() => ({ cards: [] as { size: string; turnAt: number[] }[], order: [] as number[], turns: 0, clock: 0, fail: false }))
vi.mock('@shared/render/cardPixels', async (importOriginal) => {
  const real = await importOriginal<typeof import('@shared/render/cardPixels')>()
  return {
    ...real,
    glowPainter: (...asked: Parameters<typeof glowPainter>) => {
      if (painted.fail) throw new Error('no room for the picture')
      const card = { size: `${asked[3]}x${asked[4]}`, turnAt: [] as number[] }
      const id = painted.cards.push(card)
      const { pixels, row } = real.glowPainter(...asked)
      return {
        pixels,
        row: (y: number) => {
          card.turnAt.push(painted.turns)
          painted.order.push(id)
          painted.clock++
          row(y)
        }
      }
    }
  }
})
// A shape's painter is watched the same way.
vi.mock('@shared/render/cardShape', async (importOriginal) => {
  const real = await importOriginal<typeof import('@shared/render/cardShape')>()
  return {
    ...real,
    shapePainter: (...asked: Parameters<typeof shapePainter>) => {
      const card = { size: `${asked[2]}x${asked[3]}`, turnAt: [] as number[] }
      painted.cards.push(card)
      const { pixels, row } = real.shapePainter(...asked)
      return {
        pixels,
        row: (y: number) => {
          card.turnAt.push(painted.turns)
          painted.clock++
          row(y)
        }
      }
    }
  }
})
beforeEach(() => {
  painted.cards.length = painted.order.length = 0
})
/** Runs `work` with the turns of the event loop counted, and gives how many rows were painted in each that painted any. */
async function rowsATurn(work: () => Promise<unknown>): Promise<number[]> {
  let watching = true
  const tick = (): void => {
    painted.turns++
    if (watching) setImmediate(tick)
  }
  setImmediate(tick)
  await work()
  watching = false
  const rows = new Map<number, number>()
  for (const turn of painted.cards.flatMap((card) => card.turnAt)) rows.set(turn, (rows.get(turn) ?? 0) + 1)
  return [...rows.values()]
}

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
            expect(off, `${name}, ${t} out, turned ${turn}: ${card.at(px, py)} for ${want}`).toBeLessThanOrEqual(2.75)
          }
        }
      }
    }, 60_000)
  }
})

describe('a glow’s grain', () => {
  const glow = (i: number): RoundMix => GLOW_COLOURS[i].gradient as RoundMix
  const pixelsOf = async (file: string): Promise<Buffer> => sharp(file).ensureAlpha().raw().toBuffer()
  const rendered = async (o: { color: string; gradient: CardGradient; width: number; height: number; opacity?: number }, clipId = 'grain'): Promise<Buffer> => {
    const { renderSolid } = await import('../src/main/titles')
    return pixelsOf(await renderSolid({ opacity: 1, clipId, ...o }))
  }
  /** Each 32 px square of a picture: how far its mean is from the formula's, the worst of the three colours, and how far one pixel strays. */
  function against(data: Buffer, color: string, mix: RoundMix, width: number, height: number): { mean: number; one: number } {
    const radius = mix.round.size * Math.sqrt(width * height)
    let [mean, one] = [0, 0]
    for (let top = 0; top + 32 <= height; top += 32) {
      for (let left = 0; left + 32 <= width; left += 32) {
        const sum = [0, 0, 0]
        for (let y = top; y < top + 32; y++) {
          for (let x = left; x < left + 32; x++) {
            const want = glowColour(color, mix, Math.hypot(x + 0.5 - mix.round.x * width, y + 0.5 - mix.round.y * height) / radius)
            for (let c = 0; c < 3; c++) {
              const off = data[(y * width + x) * 4 + c] - want[c]
              sum[c] += off
              one = Math.max(one, Math.abs(off))
            }
          }
        }
        mean = Math.max(mean, ...sum.map((v) => Math.abs(v) / 1024))
      }
    }
    return { mean, one }
  }

  /*
   * What the grain is for: between two levels the picture holds that share of
   * each, so there is no step to see. Laid over colours already rounded, the
   * mean stays up to half a level out, and the rings stay with it.
   */
  it('leaves the mean of every patch where the formula has it, and moves no pixel further than two levels and its rounding', async () => {
    const cases: [string, RoundMix][] = [
      [GLOW_COLOURS[0].color, glow(0)],
      [GLOW_COLOURS[7].color, glow(7)],
      ['#3b1d6e', { to: '#ffb35c', via: '#d6457a', angle: 90, round: { x: 0.2, y: 0.9, size: 1.1, centre: 'from' } }],
      // At black and at white a grain that is cut off would lift the one and dull the other.
      ['#000000', { to: '#ffffff', angle: 90, round: { x: 0.5, y: 0.5, size: 0.7, centre: 'to' } }]
    ]
    for (const [color, mix] of cases) {
      const off = against(await rendered({ color, gradient: mix, width: 640, height: 480 }), color, mix, 640, 480)
      expect(off.mean, `${color} to ${mix.to}`).toBeLessThan(0.3)
      expect(off.one, `${color} to ${mix.to}`).toBeLessThanOrEqual(2.75)
    }
  })

  it('is there, in squares of two pixels, and not where the glow has come to the colour around it', async () => {
    const [width, height] = [640, 480]
    const mix = (size: number): RoundMix => ({ to: '#1f49d8', angle: 90, round: { x: 0.5, y: 0.5, size, centre: 'to' } })
    const at = (x: number, y: number): number => (y * width + x) * 4
    // The middle of a wide one, where the colour itself hardly moves: whole squares, and neighbours that differ.
    let data = await rendered({ color: '#07080d', gradient: mix(2), width, height })
    let [split, differ, squares] = [0, 0, 0]
    for (let y = 220; y < 260; y += 2) {
      for (let x = 300; x < 340; x += 2) {
        const b = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), at(x + 2, y)].map((i) => data[i + 2])
        squares++
        if (new Set(b.slice(0, 4)).size > 1) split++
        if (b[4] !== b[0]) differ++
      }
    }
    expect([split / squares < 0.1, differ / squares > 0.5], `${split} squares of ${squares} split, ${differ} unlike the next`).toEqual([true, true])
    data = await rendered({ color: '#07080d', gradient: mix(0.4), width, height })
    const radius = 0.4 * Math.sqrt(width * height)
    let outside = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) <= radius) continue
        outside++
        if (data[at(x, y)] !== 7 || data[at(x, y) + 1] !== 8 || data[at(x, y) + 2] !== 13) throw new Error(`not the colour around at ${x}, ${y}: ${[...data.subarray(at(x, y), at(x, y) + 4)]}`)
      }
    }
    expect(outside).toBeGreaterThan(100_000)
  })

  it('one that could not be painted is said, and leaves the next one to be', async () => {
    const card = { color: GLOW_COLOURS[0].color, gradient: glow(0), width: 64, height: 64 }
    painted.fail = true
    await expect(rendered(card).finally(() => (painted.fail = false))).rejects.toThrow('no room for the picture')
    const next = await Promise.race([rendered(card), new Promise((_, no) => setTimeout(() => no(new Error('the next glow never came')), 10_000))])
    expect((next as Buffer).length).toBe(64 * 64 * 4)
  })

  it('is the same every time, on every start of the app, and the card is as see-through as it was asked to be', async () => {
    const card = { color: GLOW_COLOURS[2].color, gradient: glow(2), width: 320, height: 180 }
    const first = await rendered(card)
    expect((await rendered(card, 'grain-again')).equals(first)).toBe(true)
    // Read afresh, as when the app starts: a card kept from yesterday and one drawn today are one picture.
    const anew = async (): Promise<Uint8Array> => {
      vi.resetModules()
      const { glowPainter } = await vi.importActual<typeof import('@shared/render/cardPixels')>('@shared/render/cardPixels')
      const { pixels, row } = glowPainter(card.color, 1, card.gradient, card.width, card.height)
      for (let y = 0; y < card.height; y++) row(y)
      return pixels
    }
    expect(first.equals(await anew())).toBe(true)
    expect(first.equals(await anew())).toBe(true)
    const half = await rendered({ ...card, opacity: 0.4 })
    for (let i = 3; i < half.length; i += 4) if (half[i] !== 102 || first[i] !== 255) throw new Error(`alpha ${half[i]} and ${first[i]}`)
  })

  it('is for a glow alone: a flat and a straight mixed card are their SVG, byte for byte', async () => {
    const { renderSolid } = await import('../src/main/titles')
    for (const gradient of [undefined, RED_TO_BLUE, ...MIXED_COLOURS.map((c) => c.gradient)]) {
      const file = await renderSolid({ color: '#0b1026', opacity: 0.8, gradient, clipId: 'plain', width: 320, height: 180 })
      const plain = await sharp(Buffer.from(buildSolidSvg('#0b1026', 0.8, 320, 180, gradient)), { density: 72 }).png().toBuffer()
      expect(readFileSync(file).equals(plain), JSON.stringify(gradient)).toBe(true)
    }
    expect(painted.cards).toEqual([])
  })

  it('is painted in short turns: the rest of the app gets its own all through a 4K card', async () => {
    const rows = await rowsATurn(() => rendered({ color: GLOW_COLOURS[0].color, gradient: glow(0), width: 3840, height: 2160 }))
    expect(painted.cards.map((c) => c.size)).toEqual(['3840x2160'])
    expect(painted.cards[0].turnAt).toHaveLength(2160)
    // 4 ms at a time out of 80 on the Mac this was measured on: about 20 turns.
    expect(rows.length).toBeGreaterThanOrEqual(5)
    expect(Math.max(...rows)).toBeLessThan(1080)
  }, 60_000)

  /*
   * How long a turn is, on a clock of the test's own, so that a fast computer
   * and a busy one say the same: the clock above cannot tell 4 ms from 20.
   */
  it('never holds the rest of the app for more than 8 ms, in one glow or where one ends and the next begins', async () => {
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => painted.clock)
    try {
      const card = (i: number, height: number): Promise<Buffer> => rendered({ color: GLOW_COLOURS[i].color, gradient: glow(i), width: 16, height }, `turn-${i}`)
      expect(Math.max(...(await rowsATurn(() => card(0, 100))))).toBeLessThanOrEqual(8)
      painted.cards.length = 0
      // Small ones, each done well inside a turn: four at once are what a project's opening asks for.
      const four = await rowsATurn(() => Promise.all([0, 1, 2, 3].map((i) => card(i, 3))))
      expect(painted.cards.map((c) => c.turnAt.length)).toEqual([3, 3, 3, 3])
      expect(Math.max(...four)).toBeLessThanOrEqual(8)
    } finally {
      clock.mockRestore()
    }
  })

  it('is one glow’s work at a time, so that four asked for at once do not take four turns out of one', async () => {
    const { renderSolid } = await import('../src/main/titles')
    await Promise.all([0, 1, 2, 3].map((i) => renderSolid({ color: GLOW_COLOURS[i].color, opacity: 1, gradient: glow(i), clipId: `four-${i}`, width: 1920, height: 1080 })))
    const began = painted.order.filter((id, i) => id !== painted.order[i - 1])
    expect(began).toEqual([1, 2, 3, 4])
  }, 60_000)

  it('a size that is none, or past 4K, is never painted on main’s thread: it is the plain glow, or refused', async () => {
    const { renderSolid } = await import('../src/main/titles')
    const ask = (width: number, height: number): Promise<string> => renderSolid({ color: '#07080d', opacity: 1, gradient: glow(0), clipId: 'size', width, height })
    for (const [width, height] of [[1e6, 1e6], [9_000_000, 1], [0, 1080]]) await expect(ask(width, height), `${width}x${height}`).rejects.toThrow()
    for (const [width, height, w, h] of [[1080.5, 1920, 1081, 1920], [4000, 2300, 4000, 2300], [8200, 100, 8200, 100]]) {
      const card = await read(await ask(width, height))
      expect([card.width, card.height]).toEqual([w, h])
      const [r, g, b] = card.at(Math.floor(w / 2), Math.floor(h / 2))
      expect(Math.max(Math.abs(r - 31), Math.abs(g - 73), Math.abs(b - 216)), `${[r, g, b]}`).toBeLessThanOrEqual(2)
    }
    // Whatever sharp makes of these, main's thread painted nothing for them.
    for (const [width, height] of [[NaN, 1080], [Infinity, 1080], [-1080, -1920]]) await ask(width, height).catch(() => undefined)
    expect(painted.cards).toEqual([])
  }, 60_000)
})

describe('a card cut to a shape', () => {
  const shaped = async (o: { shape: CardShape; width: number; height: number; color?: string; opacity?: number; gradient?: CardGradient }): Promise<Picture> => {
    const { renderSolid } = await import('../src/main/titles')
    return read(await renderSolid({ color: '#e5281e', opacity: 1, clipId: 'cut', ...o }))
  }

  it('is the canvas’s size, red inside and clear round it, with the red kept under the clear part', async () => {
    for (const [width, height] of [[180, 320], [320, 180], [200, 200]]) {
      const card = await shaped({ shape: CARD_SHAPES.circle, width, height })
      const r = Math.min(width, height) / 2
      expect([card.width, card.height]).toEqual([width, height])
      for (const [x, y] of [[width / 2, height / 2], [width / 2 - r + 2, height / 2], [width / 2, height / 2 + r - 3]]) expect(card.at(x, y), `${x},${y}`).toEqual([229, 40, 30, 255])
      for (const [x, y] of [[1, 1], [width / 2 - r + 6, height / 2 - r + 6], [width - 1, height - 1]]) expect(card.at(x, y), `${x},${y}`).toEqual([229, 40, 30, 0])
    }
  })

  it('has its colours on the shape’s own box: a mix ends in the bar’s corners, and a glow stands in the circle and is round', async () => {
    // A bar of 300 by 100 with square corners, in the middle of 300 by 400.
    const bar = await shaped({ shape: { kind: 'round', ratio: 3, radius: 0 }, width: 300, height: 400, color: '#ff0000', gradient: RED_TO_BLUE })
    const whole = await draw(300, 100, RED_TO_BLUE)
    for (const [x, y] of [[0, 0], [299, 99], [150, 50], [40, 80]]) expect(bar.at(x, 150 + y), `${x},${y}`).toEqual(whole.at(x, y))
    expect([bar.at(150, 149)[3], bar.at(150, 250)[3]]).toEqual([0, 0])

    const mix: CardGradient = { to: '#ffffff', angle: 90, round: { x: 0.5, y: 0.5, size: 0.4, centre: 'to' } }
    const ball = await shaped({ shape: CARD_SHAPES.circle, width: 200, height: 360, color: '#000000', gradient: mix })
    for (const [dx, dy] of [[0, 0], [40, 0], [0, 40], [-28, 28], [60, 0]]) {
      const want = glowColour('#000000', mix, Math.hypot(dx + 0.5, dy + 0.5) / (0.4 * 200))
      expect(Math.abs(ball.at(100 + dx, 180 + dy)[0] - want[0]), `${dx},${dy}`).toBeLessThanOrEqual(2.75)
    }
  })

  it('is as see-through as it was asked to be, and at none is clear', async () => {
    const half = await shaped({ shape: CARD_SHAPES.burst, width: 120, height: 120, opacity: 0.4 })
    // The colour as a whole card has it at 0.4: librsvg's own rounding, two levels.
    expect(half.at(60, 60)).toEqual([expect.closeTo(229, -1), expect.closeTo(40, -1), expect.closeTo(30, -1), 102])
    expect((await shaped({ shape: CARD_SHAPES.burst, width: 120, height: 120, opacity: 0 })).at(60, 60)[3]).toBe(0)
  })

  it('is a shape whatever the page sends, and the whole card for one that is none', async () => {
    const card = await shaped({ shape: { kind: 'burst', points: 1e9, deep: NaN } as CardShape, width: 90, height: 90 })
    expect([card.at(45, 45)[3], card.at(2, 2)[3]]).toEqual([255, 0])
    expect((await shaped({ shape: { kind: 'heart' } as never, width: 90, height: 90 })).at(0, 0)).toEqual([229, 40, 30, 255])
  })

  it('is painted in short turns, on a canvas of 4K at most: a larger one is painted smaller, and is its own size and round', async () => {
    const rows = await rowsATurn(() => shaped({ shape: CARD_SHAPES.brush, width: 3840, height: 2160 }))
    expect(painted.cards.map((c) => c.size)).toEqual(['3840x2160'])
    expect(rows.length).toBeGreaterThanOrEqual(3)
    painted.cards.length = 0
    const card = await shaped({ shape: CARD_SHAPES.circle, width: 5000, height: 3000 })
    const [w, h] = painted.cards[0].size.split('x').map(Number)
    expect(w * h).toBeLessThanOrEqual(9_010_000)
    expect([card.width, card.height]).toEqual([5000, 3000])
    const row = (y: number): number => Array.from({ length: 5000 }, (_, x) => card.at(x, y)[3]).filter((a) => a > 127).length
    const column = Array.from({ length: 3000 }, (_, y) => card.at(2500, y)[3]).filter((a) => a > 127).length
    expect(Math.abs(row(1500) - 3000)).toBeLessThanOrEqual(4)
    expect(Math.abs(column - 3000)).toBeLessThanOrEqual(4)
  }, 60_000)

  it('of a size no picture has is refused before anything is painted', async () => {
    for (const [width, height] of [[1e6, 1e6], [32_767, 32_767], [NaN, 100]]) await expect(shaped({ shape: CARD_SHAPES.circle, width, height }), `${width}x${height}`).rejects.toThrow()
    expect(painted.cards).toEqual([])
  })
})
