import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyProject, type CardGradient, type Clip, type MediaAsset, type Project } from '../../src/shared/timeline'
import { bakeForExport, type Bakers } from '../../src/shared/render/exportBake'
import { glowColour } from '../../src/shared/render/cardColour'
import { GLOW_COLOURS } from '../../src/shared/render/cardColours'
import { buildRenderPlan } from '../../src/shared/render/plan'
import { FFMPEG, outputDir, pixelAt, run, saveFrame, writeNote } from './output'

/*
 * A mixed colour card, from the project to the exported pixel (UI round 1,
 * build 2). The bakers are the editor's OWN (exportBakers.ts), over a
 * `window.forge` that calls main's real renderSolid: the export's baker names
 * a card's fields one by one, so a gradient left out there is right on screen
 * and flat in the file, and a baker written out here by hand could not show it.
 */

const electron = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name))
  }
}))

/** By a name the type checker does not follow: page code, and this folder is checked without the page's types (startupLoads.test.ts). */
const page = (name: string): Promise<unknown> => import(/* @vite-ignore */ `../../src/renderer/src/${name}`)

let dir = ''
let liveBakers: Bakers

beforeAll(async () => {
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-gradient-card-'))
  dir = await outputDir('gradient-card')
  const { renderSolid } = await import('../../src/main/titles')
  // As the bridge carries it: a copy, not the page's own object.
  vi.stubGlobal('window', { forge: { renderSolid: (o: Parameters<typeof renderSolid>[0]) => renderSolid(structuredClone(o)) } })
  liveBakers = ((await page('exportBakers')) as { liveBakers: Bakers }).liveBakers
})

afterAll(() => {
  vi.unstubAllGlobals()
  rmSync(electron.userData, { recursive: true, force: true })
})

const card = (id: string, trackId: string, solid: { color: string; opacity: number; gradient?: CardGradient }): { asset: MediaAsset; clip: Clip } => ({
  asset: {
    id: `a-${id}`, path: join(electron.userData, 'titles', `${id}.png`), name: 'Colour', kind: 'image', durationFrames: 90,
    width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 100
  },
  clip: {
    id, assetId: `a-${id}`, trackId, start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
    solid: { ...solid, version: 1 }
  }
})

const edit = (...cards: { asset: MediaAsset; clip: Clip }[]): Project => {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, width: 1920, height: 1080 }, assets: cards.map((c) => c.asset), clips: cards.map((c) => c.clip) }
}

async function exported(project: Project, name: string, size: { width: number; height: number }): Promise<(x: number, y: number) => Promise<number[]>> {
  const outputPath = join(dir, `${name}.mp4`)
  const baked = await bakeForExport(project, size, liveBakers, (_clip, err) => {
    throw err
  })
  await run(FFMPEG, buildRenderPlan({ project: baked, outputPath, canvas: size }).args, { maxBuffer: 32 * 1024 * 1024 })
  await saveFrame(outputPath, 0.5, join(dir, `${name}.png`))
  return (x, y) => pixelAt(outputPath, 0.5, x, y, size)
}

const near = (got: number[], want: number[], within: number): void =>
  want.forEach((v, i) => expect(Math.abs(got[i] - v), `${got} for ${want}`).toBeLessThanOrEqual(within))

const notes: string[] = ['A mixed colour card exported with the editor’s own bakers and the bundled ffmpeg.', '']

describe('a mixed colour card, exported', () => {
  for (const size of [{ width: 320, height: 180 }, { width: 180, height: 320 }]) {
    const { width, height } = size
    const shape = `${width}x${height}`

    it(`at ${shape} runs from its first colour in the top left to its last in the bottom right`, async () => {
      const at = await exported(edit(card('corner', 'v1', { color: '#ff0000', opacity: 1, gradient: { to: '#0000ff', angle: 45 } })), `corner-${shape}`, size)
      const [first, middle, last] = [await at(4, 4), await at(width / 2, height / 2), await at(width - 5, height - 5)]
      const [right, left] = [await at(width - 5, 4), await at(4, height - 5)]
      notes.push(`corner-${shape}   red to blue at 45: top left ${first}; centre ${middle}; bottom right ${last}; top right ${right}; bottom left ${left}`)
      await writeNote(dir, notes)
      expect(first[0]).toBeGreaterThan(200)
      expect(first[2]).toBeLessThan(60)
      expect(last[2]).toBeGreaterThan(200)
      expect(last[0]).toBeLessThan(60)
      for (const mix of [middle, right, left]) {
        for (const channel of [mix[0], mix[2]]) {
          expect(channel).toBeGreaterThan(90)
          expect(channel).toBeLessThan(165)
        }
      }
    }, 120_000)

    it(`at ${shape}, half clear over a white card, runs from top to bottom through its middle colour`, async () => {
      const at = await exported(
        edit(card('white', 'v1', { color: '#ffffff', opacity: 1 }), card('wash', 'v2', { color: '#ff0000', opacity: 0.5, gradient: { to: '#0000ff', via: '#00ff00', angle: 90 } })),
        `wash-${shape}`,
        size
      )
      const [top, middle, bottom] = [await at(width / 2, 2), await at(width / 2, height / 2), await at(width / 2, height - 3)]
      const [left, right] = [await at(4, height / 2), await at(width - 5, height / 2)]
      notes.push(`wash-${shape}   red, green, blue at 90, half clear over white: top ${top}; middle ${middle}; bottom ${bottom}; middle row's ends ${left} and ${right}`)
      await writeNote(dir, notes)
      near(top, [250, 125, 125], 14)
      near(middle, [125, 250, 125], 14)
      near(bottom, [125, 125, 250], 14)
      // The same all along a row: it runs down, not across.
      near(left, middle, 6)
      near(right, middle, 6)
    }, 120_000)
  }

  it('is a flat card of its first colour when it has no gradient', async () => {
    const size = { width: 320, height: 180 }
    const at = await exported(edit(card('flat', 'v1', { color: '#ff0000', opacity: 1 })), 'flat', size)
    const [first, last] = [await at(4, 4), await at(315, 175)]
    near(last, first, 3)
    expect(last[0]).toBeGreaterThan(200)
  }, 60_000)
})

describe('a glow, exported', () => {
  const [AROUND, CENTRE] = [[16, 16, 32], [40, 100, 230]]
  const glow = { color: '#101020', opacity: 1, gradient: { to: '#2864e6', angle: 90, round: { x: 0.5, y: 0.5, size: 0.4, centre: 'to' } } } as const

  for (const size of [{ width: 320, height: 180 }, { width: 180, height: 320 }, { width: 240, height: 240 }]) {
    const { width, height } = size
    const shape = `${width}x${height}`

    it(`at ${shape} is as wide as it is tall: one colour at one distance across, down and corner-wise, and its corners the colour around it`, async () => {
      const at = await exported(edit(card('glow', 'v1', glow)), `glow-${shape}`, size)
      const [cx, cy] = [width / 2, height / 2]
      const middle = await at(cx, cy)
      // Each pixel's own middle 47.4 or 47.5 px from the glow's: the slope is up to four levels a pixel here.
      const ring = [await at(cx - 48, cy), await at(cx + 47, cy), await at(cx, cy - 48), await at(cx, cy + 47), await at(cx + 33, cy + 33), await at(cx - 34, cy - 34)]
      const corners = [await at(3, 3), await at(width - 4, 3), await at(3, height - 4), await at(width - 4, height - 4)]
      notes.push(`glow-${shape}   centre ${middle}; 48 px out ${ring.join(' | ')}; corners ${corners.join(' | ')}`)
      await writeNote(dir, notes)
      near(middle, CENTRE, 14)
      for (const corner of corners) near(corner, AROUND, 10)
      for (const point of ring) near(point, ring[0], 12)
      // The ring is on the slope, neither the middle's colour nor the edge's: on the shorter side alone it would be one of them.
      expect(ring[0][2]).toBeLessThan(middle[2] - 60)
      expect(ring[0][2]).toBeGreaterThan(corners[0][2] + 40)
    }, 120_000)
  }

  /*
   * The rings: how far the mean of each ring a pixel wide is
   * from the formula's colour, the slow part of it taken away, in the frame's
   * own three planes. Measured on the Mac's ffmpeg: 0.30, 0.21 and 0.28 of a
   * level with no grain; 0.04, 0.14 and 0.17 with a grain of single pixels,
   * which its half-size colour planes average away; 0.03, 0.05 and 0.06 as it is.
   */
  it('shows no rings in a full HD frame, in light or in colour', async () => {
    const [width, height] = [1080, 1920]
    const { color, gradient } = GLOW_COLOURS[0]
    // Two seconds: the encoder spends more on a frame the longer it stands, and a second gives it less than any card has.
    const still = card('rings', 'v1', { color, opacity: 1, gradient })
    await exported(edit({ ...still, clip: { ...still.clip, duration: 60 } }), 'rings', { width, height })
    const raw = join(dir, 'rings.yuv')
    await run(FFMPEG, ['-y', '-loglevel', 'error', '-ss', '0.5', '-i', join(dir, 'rings.mp4'), '-frames:v', '1', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', raw])
    const frame = readFileSync(raw)
    rmSync(raw)
    expect(frame.length).toBe(width * height * 1.5)
    const radius = gradient.round!.size * Math.sqrt(width * height)
    const planes = [
      { from: 0, step: 1, of: ([r, g, b]: number[]) => 16 + ((0.299 * r + 0.587 * g + 0.114 * b) * 219) / 255 },
      { from: width * height, step: 2, of: ([r, g, b]: number[]) => 128 + ((-0.168736 * r - 0.331264 * g + 0.5 * b) * 224) / 255 },
      { from: width * height * 1.25, step: 2, of: ([r, g, b]: number[]) => 128 + ((0.5 * r - 0.418688 * g - 0.081312 * b) * 224) / 255 }
    ]
    const rings = planes.map(({ from, step, of }) => {
      const [across, down] = [width / step, height / step]
      const [sum, count] = [new Float64Array(2400), new Float64Array(2400)]
      for (let y = 0; y < down; y++) {
        for (let x = 0; x < across; x++) {
          const out = Math.floor(Math.hypot((x + 0.5) * step - width / 2, (y + 0.5) * step - height / 2) / step)
          sum[out] += frame[from + y * across + x]
          count[out]++
        }
      }
      const off = Array.from({ length: Math.floor(height / 2 / step) - 6 }, (_, i) => sum[i + 6] / count[i + 6] - of(glowColour(color, gradient, Math.min(1, ((i + 6.5) * step) / radius))))
      const slow = Math.round(60 / step)
      const ring = off.map((v, i) => {
        const beside = off.slice(Math.max(0, i - slow), i + slow + 1)
        return v - beside.reduce((a, b) => a + b, 0) / beside.length
      })
      return Math.sqrt(ring.reduce((a, v) => a + v * v, 0) / ring.length)
    })
    notes.push(`rings-1080x1920   Blue glow: left of its steps, in levels: light ${rings[0].toFixed(3)}, Cb ${rings[1].toFixed(3)}, Cr ${rings[2].toFixed(3)}`)
    await writeNote(dir, notes)
    expect(rings[0], 'light').toBeLessThan(0.12)
    expect(rings[1], 'Cb').toBeLessThan(0.1)
    expect(rings[2], 'Cr').toBeLessThan(0.12)
  }, 120_000)
})
