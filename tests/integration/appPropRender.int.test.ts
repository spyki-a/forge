import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { APP_PROPS_FOLDER } from '@shared/assets/catalog'
import { LIBRARY_DROP_SCALE } from '@shared/render/dropIntent'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * One of the props the app ships, exported (UI Round 1, Build 5): the real
 * plan over a flat colour, small and to the upper right as Place props lands
 * it, one frame through the bundled ffmpeg. A spot that is solid in the
 * picture is the picture's colour in the frame, and where the picture is
 * clear or absent the background shows. Once from the repo's own folder and
 * once from under a folder whose name has letters outside Windows-1252, where
 * the app's own files are for a Windows account named in such letters
 * (nonLatinExport.int.test.ts has the rest of that story).
 */

const W = 1080
const H = 1920
const FPS = 30
/** Blue: nothing in the fire is near it. */
const BACK: Rgb = [0x20, 0x40, 0xc0]
/** Cyrillic, then Greek, by code point. */
const FOLDER = String.fromCodePoint(0x416, 0x435, 0x43d, 0x44f, 0x20, 0x3a9, 0x3bc, 0x3ad, 0x3b3, 0x3b1)
const FIRE = resolve(__dirname, '..', '..', 'assets', APP_PROPS_FOLDER, 'fire.png')

type Rgb = [number, number, number]

/** An even, solid spot of a picture: a square of `SPOT` source pixels, opaque and of one colour throughout. */
const SPOT = 41
interface Spot { x: number; y: number; colour: Rgb }

let dir = ''
let back = ''
let side = 0
let spot: Spot
/** A spot that is wholly clear in the picture, inside its square. */
let clear: { x: number; y: number }
const rows: string[] = []

beforeAll(async () => {
  dir = await outputDir('app-props')
  back = join(dir, 'back.png')
  await sharp({ create: { width: W, height: H, channels: 3, background: { r: BACK[0], g: BACK[1], b: BACK[2] } } }).png().toFile(back)
  const { data, info } = await sharp(FIRE).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  expect(info.width, 'a square picture').toBe(info.height)
  side = info.width
  const at = (x: number, y: number): number[] => [...data.subarray((y * side + x) * 4, (y * side + x) * 4 + 4)]
  const spread = (cx: number, cy: number): { opaque: boolean; clear: boolean; range: number } => {
    const lo = [255, 255, 255]
    const hi = [0, 0, 0]
    let opaque = true
    let none = true
    const r = (SPOT - 1) / 2
    for (let y = cy - r; y <= cy + r; y += 4) {
      for (let x = cx - r; x <= cx + r; x += 4) {
        const px = at(x, y)
        opaque &&= px[3] === 255
        none &&= px[3] === 0
        for (const c of [0, 1, 2]) {
          lo[c] = Math.min(lo[c], px[c])
          hi[c] = Math.max(hi[c], px[c])
        }
      }
    }
    return { opaque, clear: none, range: Math.max(...hi.map((v, c) => v - lo[c])) }
  }
  let best = Infinity
  let clearAt: typeof clear | null = null
  for (let y = SPOT; y < side - SPOT; y += 8) {
    for (let x = SPOT; x < side - SPOT; x += 8) {
      const s = spread(x, y)
      if (s.clear) clearAt ??= { x, y }
      if (!s.opaque || s.range >= best) continue
      best = s.range
      const [r, g, b] = at(x, y)
      spot = { x, y, colour: [r, g, b] }
    }
  }
  expect(best, 'the picture has an even solid spot').toBeLessThan(24)
  expect(clearAt, 'and a clear one').not.toBeNull()
  clear = clearAt!
  rows.push(`the picture is ${side} square; solid at ${spot.x},${spot.y} (${spot.colour}); clear at ${clear.x},${clear.y}`)
}, 60_000)

afterAll(async () => {
  if (dir) await writeNote(dir, ['The app\'s fire.png at 0.4, upper right, over flat blue; one frame each.', '', ...rows])
})

/**
 * Where a pixel of the picture is in the frame. Worked out here from the
 * placement, not asked of the plan's own clipBox, which is part of what is
 * checked: the box is 0.4 of the frame, its middle half-way from the frame's
 * middle to the right edge and to the top, and the square fits its width.
 */
function inFrame(p: { x: number; y: number }): { x: number; y: number } {
  const size = W * 0.4
  const centre = { x: W * 0.75, y: H * 0.25 }
  return { x: Math.round(centre.x - size / 2 + (p.x / side) * size), y: Math.round(centre.y - size / 2 + (p.y / side) * size) }
}

const clip = (id: string, trackId: string, transform: Partial<Clip['transform']>): Clip => ({
  id, assetId: id, trackId, start: 0, duration: 6, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...transform },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const picture = (id: string, path: string, width: number, height: number): MediaAsset => ({
  id, path, name: id, kind: 'image', durationFrames: 6, width, height, fps: null, hasVideo: true, hasAudio: false, size: 0
})

/** The project exported through the real plan, its first frame left beside it and read. */
async function frameWith(name: string, prop: string): Promise<(p: { x: number; y: number }) => Rgb> {
  const project: Project = {
    ...emptyProject(),
    settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
    assets: [picture('back', back, W, H), { ...picture('prop', prop, side, side), library: true }],
    clips: [clip('back', 'v1', {}), clip('prop', 'v2', { x: 0.5, y: -0.5, scale: LIBRARY_DROP_SCALE })]
  }
  const out = join(dir, `${name}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  const png = join(dir, `${name}.png`)
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', out, '-frames:v', '1', png], { windowsHide: true })
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  expect([info.width, info.height]).toEqual([W, H])
  return ({ x, y }) => {
    const i = (y * W + x) * 3
    return [data[i], data[i + 1], data[i + 2]]
  }
}

const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

async function expectProp(name: string, prop: string): Promise<void> {
  const read = await frameWith(name, prop)
  const solid = read(inFrame(spot))
  const through = read(inFrame(clear))
  const corner = read({ x: 20, y: H - 21 })
  // Over the picture but inside its box, which is taller: a picture made to FILL the box has the fire's red here.
  const over = read({ x: W * 0.75, y: H * 0.25 - 260 })
  rows.push(`${name}: solid ${solid}, clear ${through}, over it ${over}, far corner ${corner}`)
  expect(apart(solid, spot.colour), `the prop's own colour ${spot.colour}, got ${solid}`).toBeLessThan(24)
  expect(apart(corner, BACK), `the background in the far corner, got ${corner}`).toBeLessThan(24)
  expect(apart(over, BACK), `the background over the whole picture, got ${over}`).toBeLessThan(24)
  expect(apart(through, BACK), `the background through the clear part, got ${through}`).toBeLessThan(24)
}

describe('a prop the app ships, in the exported file', () => {
  it('is drawn small, aside and with its clear parts clear, from the app’s own folder', async () => {
    await expectProp('plain', FIRE)
  })

  it('and from under a folder named in Cyrillic and Greek letters', async () => {
    const away = join(dir, FOLDER, 'resources', 'assets', APP_PROPS_FOLDER)
    await mkdir(away, { recursive: true })
    const copy = join(away, 'fire.png')
    await copyFile(FIRE, copy)
    await expectProp('non-latin', copy)
  })
})
