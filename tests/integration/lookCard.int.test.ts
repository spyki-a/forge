import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { emptyProject, type Clip, type MediaAsset, type Project } from '../../src/shared/timeline'
import { LOOKS, cubeFor, lookById, type Look } from '../../src/shared/render/looks'
import { lookCard, lookSample } from '../../src/shared/render/lookSample'
import { buildRenderPlan } from '../../src/shared/render/plan'
import { FFMPEG, outputDir, run, saveFrame, writeNote } from './output'

/*
 * A card of the Looks tile against what its layer exports as (UI round 1,
 * build 3). The card's own picture lies under the layer, the layer is the one
 * the STORE adds (addAdjustmentLayer over main's real renderSolid, not a clip
 * written out here), the look is its real .cube, and the bundled ffmpeg's
 * frame is held to the card's bytes, patch by patch.
 */

const electron = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name))
  }
}))

/** The parts of the page's store used here, by a name the type checker does not follow (as gradientCard.int.test.ts). */
interface Store {
  getState: () => {
    project: Project
    addAdjustmentLayer: (trackId: string, startFrame: number, look?: { file: string; name: string }) => Promise<string | null>
  }
  setState: (state: { project: Project }) => void
}
const page = (name: string): Promise<unknown> => import(/* @vite-ignore */ `../../src/renderer/src/${name}`)

const W = 320
const H = 240
const FPS = 10
const sample = lookSample(W, H)

/** Flat or nearly: left, top, right, bottom, as shares of the picture. The means of these, so a coded edge counts for nothing. */
const PATCHES: Record<string, [number, number, number, number]> = {
  sky: [0.35, 0.05, 0.5, 0.15],
  'lit cheek': [0.58, 0.45, 0.62, 0.52],
  'shaded cheek': [0.7, 0.45, 0.74, 0.52],
  'red top': [0.6, 0.86, 0.72, 0.91],
  hill: [0.05, 0.7, 0.3, 0.75],
  'dark grey': [0.27, 0.95, 0.35, 0.98],
  grey: [0.52, 0.95, 0.6, 0.98],
  'light grey': [0.77, 0.95, 0.85, 0.98]
}

let dir = ''
let store: Store
/** The most any patch is out by with no layer over it: what the video itself costs. */
let loss = 0

/** Each patch's mean colour. */
function means(bytes: ArrayLike<number>, channels: number): Record<string, number[]> {
  return Object.fromEntries(
    Object.entries(PATCHES).map(([name, [l, t, r, b]]) => {
      const sum = [0, 0, 0]
      let n = 0
      for (let y = Math.round(t * H); y < Math.round(b * H); y++) {
        for (let x = Math.round(l * W); x < Math.round(r * W); x++, n++) {
          for (let i = 0; i < 3; i++) sum[i] += bytes[(y * W + x) * channels + i]
        }
      }
      return [name, sum.map((v) => v / n)]
    })
  )
}
/** The most any patch of the frame is out from the card. */
function worst(got: Record<string, number[]>, card: Uint8ClampedArray): number {
  const want = means(card, 4)
  return Math.max(...Object.entries(want).flatMap(([name, rgb]) => rgb.map((v, i) => Math.abs(v - got[name][i]))))
}

async function frameOf(project: Project, name: string): Promise<Record<string, number[]>> {
  const outputPath = join(dir, `${name}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project, outputPath }).args, { maxBuffer: 32 * 1024 * 1024 })
  await saveFrame(outputPath, 1, join(dir, `${name}.png`))
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', outputPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }
  )
  const bytes = stdout as unknown as Buffer
  expect(bytes).toHaveLength(W * H * 3)
  return means(bytes, 3)
}

/** The sample alone on V1, for as long as a layer lasts. */
function under(): Project {
  const picture: MediaAsset = {
    id: 'sample', path: join(dir, 'sample.png'), name: 'sample.png', kind: 'image', durationFrames: 3 * FPS,
    width: W, height: H, fps: null, hasVideo: true, hasAudio: false, size: 100
  }
  const clip: Clip = {
    id: 'c-sample', assetId: 'sample', trackId: 'v1', start: 0, duration: 3 * FPS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, width: W, height: H, fps: FPS }, assets: [picture], clips: [clip] }
}

/** What the store makes of the look's card, exported. */
async function exported(look: Look): Promise<Record<string, number[]>> {
  const file = join(dir, `${look.id}.cube`)
  await writeFile(file, cubeFor(look))
  store.setState({ project: under() })
  const id = await store.getState().addAdjustmentLayer('v2', 0, { file, name: look.name })
  const { project } = store.getState()
  expect(project.clips.find((c) => c.id === id)).toMatchObject({ adjustment: true, start: 0 })
  return frameOf(project, look.id)
}

const notes = ['The Looks tile’s cards against the export of the layer each one adds: the most any patch’s mean is out, of 255.', '']

beforeAll(async () => {
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-look-card-'))
  dir = await outputDir('look-card')
  await sharp(Buffer.from(lookCard(null, sample)), { raw: { width: W, height: H, channels: 4 } }).png().toFile(join(dir, 'sample.png'))
  const { renderSolid } = await import('../../src/main/titles')
  vi.stubGlobal('window', {
    forge: {
      renderSolid,
      placeAsset: async (path: string): Promise<MediaAsset> => ({
        id: `a-${Math.random().toString(36).slice(2)}`, path, name: 'Adjustment', kind: 'image', durationFrames: 90,
        width: 16, height: 16, fps: null, hasVideo: true, hasAudio: false, size: 100
      })
    }
  })
  store = ((await page('store')) as { useEditor: Store }).useEditor
  loss = worst(await frameOf(under(), 'no-layer'), lookCard(null, sample))
  notes.push(`no layer   ${loss.toFixed(2)}`)
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await writeNote(dir, notes)
  rmSync(electron.userData, { recursive: true, force: true })
})

describe('a look’s card is what its layer exports', () => {
  it('the sample comes through an export with no layer nearly untouched, so the cases below can tell a look', () => {
    expect(loss).toBeLessThan(4)
  })

  for (const id of ['noir', 'golden-hour', 'teal-orange']) {
    it(`${id}: every patch of the frame is the card’s, and is no other look’s and no weaker one’s`, async () => {
      const look = lookById(id)!
      const got = await exported(look)
      // A layer's look takes the picture to RGB and back once more than the plain export does, and each trip rounds
      // down: that loss twice, and 2.5 of 255 for the .cube's grid and the mix.
      const tolerance = 2 * loss + 2.5
      const off = worst(got, lookCard(look, sample))
      const weak = worst(got, lookCard(look, sample, 0.2))
      const others = LOOKS.filter((l) => l.id !== id).map((l) => worst(got, lookCard(l, sample)))
      notes.push(`${id}   its card ${off.toFixed(2)} (allowed ${tolerance.toFixed(2)}); its card at 0.2 ${weak.toFixed(2)}; the nearest other look’s ${Math.min(...others).toFixed(2)}`)
      expect(off).toBeLessThanOrEqual(tolerance)
      expect(weak).toBeGreaterThan(tolerance)
      expect(Math.min(...others)).toBeGreaterThan(tolerance)
    }, 120_000)
  }
})
