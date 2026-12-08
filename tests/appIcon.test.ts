import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { getPngSize } from 'app-builder-lib/out/util/iconConverter'
import { ICON_SIZE, renderIcon } from '../scripts/render-icon.mjs'

/*
 * The app's icon (docs/BETA.md R7): the owner's blue design of 2026-09-27,
 * build/icon.svg, drawn to build/icon.png by scripts/render-icon.mjs.
 * electron-builder converts that one PNG to the Mac's icns (512 px at least)
 * and Windows' ico (256 at least) at pack time; it reads the size from the
 * PNG's header (iconConverter.js getPngSize, used here).
 *
 * The committed PNG is compared with a fresh render by size and by sampled
 * pixels, never by bytes (sharp's encoder may write the same picture
 * differently), and the samples are held to the SVG's own colours, so the
 * orange placeholder this replaced, or a PNG that drifted from its source,
 * fails.
 */

const ROOT = join(__dirname, '..')
const COMMITTED = join(ROOT, 'build', 'icon.png')
const SOURCE = join(ROOT, 'build', 'icon.svg')
const dir = mkdtempSync(join(tmpdir(), 'forge-icon-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** RGBA at (x, y) of a PNG. */
async function pixels(file: string): Promise<(x: number, y: number) => [number, number, number, number]> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return (x, y) => {
    const i = (y * info.width + x) * info.channels
    return [data[i], data[i + 1], data[i + 2], data[i + 3]]
  }
}

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

/*
 * Points inside each shape of the SVG (its 1024 grid is the PNG's pixels),
 * away from every edge so antialiasing does not touch them, with the colour
 * the SVG fills there.
 */
const SAMPLES: { at: [number, number]; what: string; fill: [number, number, number] | null }[] = [
  { at: [2, 2], what: 'the corner outside the rounded tile', fill: null },
  { at: [1021, 1021], what: 'the opposite corner', fill: null },
  { at: [12, 512], what: 'the rim', fill: hex('#1D4ED8') },
  { at: [512, 12], what: 'the rim, top', fill: hex('#1D4ED8') },
  { at: [120, 512], what: 'the dark tile', fill: hex('#0D1320') },
  { at: [600, 400], what: 'the dark tile inside the letter', fill: hex('#0D1320') },
  { at: [368, 272], what: 'the light bar, top left', fill: hex('#93C5FD') },
  { at: [752, 500], what: 'the tall bar', fill: hex('#3B82F6') },
  { at: [600, 496], what: 'the middle bar', fill: hex('#3B82F6') },
  { at: [336, 720], what: 'the bottom left bar', fill: hex('#3B82F6') },
  { at: [640, 272], what: 'the top bar', fill: hex('#3B82F6') }
]

describe('the app’s icon', () => {
  it('is a 1024 px square PNG, what electron-builder converts to icns and ico', async () => {
    expect(ICON_SIZE).toBe(1024)
    expect(await getPngSize(COMMITTED)).toEqual({ width: 1024, height: 1024 })
    const meta = await sharp(COMMITTED).metadata()
    expect(meta.format).toBe('png')
    expect(meta.channels).toBe(4)
  })

  it('is the owner’s blue design: every sampled point is the SVG’s colour there, the corners clear', async () => {
    const at = await pixels(COMMITTED)
    for (const s of SAMPLES) {
      const [r, g, b, a] = at(...s.at)
      if (s.fill === null) {
        expect(a, s.what).toBe(0)
        continue
      }
      expect(a, s.what).toBe(255)
      const [er, eg, eb] = s.fill
      expect(Math.max(Math.abs(r - er), Math.abs(g - eg), Math.abs(b - eb)), `${s.what} at ${s.at}: ${[r, g, b]}`).toBeLessThanOrEqual(2)
    }
    // And blue over all: the mean of the opaque picture leans to blue, which the orange placeholder did not.
    const stats = await sharp(COMMITTED).stats()
    expect(stats.channels[2].mean).toBeGreaterThan(stats.channels[0].mean + 30)
  })

  it('is what the script draws from the SVG today (compared by size and pixels, not bytes)', async () => {
    const fresh = await renderIcon(SOURCE, join(dir, 'icon.png'))
    expect(await getPngSize(fresh)).toEqual({ width: 1024, height: 1024 })
    const a = await pixels(COMMITTED)
    const b = await pixels(fresh)
    // The samples, plus a grid across the whole square, edges included.
    const points: [number, number][] = SAMPLES.map((s) => s.at)
    for (let y = 0; y < 1024; y += 31) for (let x = 0; x < 1024; x += 31) points.push([x, y])
    let worst = 0
    for (const [x, y] of points) {
      const p = a(x, y)
      const q = b(x, y)
      worst = Math.max(worst, ...p.map((v, i) => Math.abs(v - q[i])))
    }
    expect(worst).toBeLessThanOrEqual(3)
  })

  it('has its source committed beside it, and the source is the design’s SVG', () => {
    const svg = readFileSync(SOURCE, 'utf8')
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 1024 1024"/)
    for (const fill of ['#1D4ED8', '#0D1320', '#3B82F6', '#93C5FD']) expect(svg).toContain(`fill="${fill}"`)
  })
})
