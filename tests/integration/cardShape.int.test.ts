import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { emptyProject, type CardShape, type Clip, type MediaAsset, type Project, type SolidSpec } from '../../src/shared/timeline'
import { bakeForExport, type Bakers } from '../../src/shared/render/exportBake'
import { CARD_SHAPES } from '../../src/shared/render/cardShape'
import { buildRenderPlan, clipBox } from '../../src/shared/render/plan'
import { defaultMask } from '../../src/shared/render/mask'
import { FFMPEG, outputDir, run, saveFrame } from './output'

/*
 * A colour card cut to a shape, from the project to the exported frame, laid
 * over what the window shows. The window draws the canvas-sized picture into
 * the clip's box; the export draws another picture, the shape alone at the
 * size it is shown (exportBake.ts `solidAsShown`), so the two could part.
 *
 * With the editor's own bakers, as tests/integration/gradientCard.int.test.ts.
 */

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name))
  }
}))

const page = (name: string): Promise<unknown> => import(/* @vite-ignore */ `../../src/renderer/src/${name}`)

const GROUND = '#f2e6c8'
const RED = '#e5281e'
interface Size {
  width: number
  height: number
}
type Frame = Size & { luma: Float64Array }

let dir = ''
let liveBakers: Bakers
let renderSolid: typeof import('../../src/main/titles').renderSolid

beforeAll(async () => {
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-card-shape-'))
  dir = await outputDir('card-shape')
  ;({ renderSolid } = await import('../../src/main/titles'))
  vi.stubGlobal('window', { forge: { renderSolid: (o: Parameters<typeof renderSolid>[0]) => renderSolid(structuredClone(o)) } })
  liveBakers = ((await page('exportBakers')) as { liveBakers: Bakers }).liveBakers
})

afterAll(() => {
  vi.unstubAllGlobals()
  rmSync(electron.userData, { recursive: true, force: true })
})

const asset = (id: string, size: Size): MediaAsset => ({
  id, path: join(electron.userData, 'titles', `${id}.png`), name: 'Colour', kind: 'image', durationFrames: 90, ...size, fps: null, hasVideo: true, hasAudio: false, size: 100
})
const card = (id: string, trackId: string, solid: Partial<SolidSpec>, more: Partial<Clip> = {}): Clip => ({
  id, assetId: id, trackId, start: 0, duration: 6, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
  ...more, solid: { color: RED, opacity: 1, version: 1, ...solid }
})
const place = (over: Partial<Clip['transform']>): Pick<Clip, 'transform'> => ({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'contain', ...over } })

/** A shape on a cream ground. */
const edit = (size: Size, clip: Clip): Project => {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, ...size }, assets: [asset('ground', size), asset(clip.id, size)], clips: [card('ground', 'v1', { color: GROUND }), clip] }
}

async function lumaOf(picture: Buffer | string): Promise<Frame> {
  const { data, info } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const luma = Float64Array.from({ length: info.width * info.height }, (_, i) => 0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2])
  return { width: info.width, height: info.height, luma }
}

async function exported(project: Project, name: string, size: Size, bakers = liveBakers): Promise<Frame> {
  const outputPath = join(dir, `${name}.mp4`)
  const baked = await bakeForExport(project, size, bakers, (_clip, err) => {
    throw err
  })
  await run(FFMPEG, buildRenderPlan({ project: baked, outputPath, canvas: size }).args, { maxBuffer: 32 * 1024 * 1024 })
  await saveFrame(outputPath, 0.1, join(dir, `${name}.png`))
  return lumaOf(join(dir, `${name}.png`))
}

/** What the window shows: the picture the edit holds, fitted into the clip's box and turned about its middle. */
async function shown(clip: Clip, size: Size): Promise<Frame> {
  const box = clipBox(clip, size)
  const held = await renderSolid({ ...clip.solid!, clipId: 'window', ...size })
  const fitted = sharp(await sharp(held).resize({ width: box.width, height: box.height, fit: 'contain', background: '#0000' }).png().toBuffer())
  const turned = await fitted.rotate(box.rotation, { background: '#0000' }).png().toBuffer({ resolveWithObject: true })
  const left = Math.round(box.x + box.width / 2 - turned.info.width / 2)
  const top = Math.round(box.y + box.height / 2 - turned.info.height / 2)
  // Only what stands on the canvas can be laid on it.
  const cut = { left: Math.max(0, -left), top: Math.max(0, -top) }
  const input = await sharp(turned.data)
    .extract({ ...cut, width: Math.min(turned.info.width - cut.left, size.width - Math.max(0, left)), height: Math.min(turned.info.height - cut.top, size.height - Math.max(0, top)) })
    .png()
    .toBuffer()
  return lumaOf(await sharp({ create: { ...size, channels: 4, background: GROUND } }).composite([{ input, left: Math.max(0, left), top: Math.max(0, top) }]).png().toBuffer())
}

/** The pixels of `file`, sharper than the window's, that `window` has nothing like within `reach` pixels of them, as a share of all. */
function strays(file: Frame, window: Frame, reach: number): number {
  let out = 0
  for (let y = 0; y < file.height; y++) {
    for (let x = 0; x < file.width; x++) {
      let [least, most] = [255, 0]
      for (let j = Math.max(0, y - reach); j <= Math.min(file.height - 1, y + reach); j++) {
        for (let i = Math.max(0, x - reach); i <= Math.min(file.width - 1, x + reach); i++) {
          const v = window.luma[j * file.width + i]
          least = Math.min(least, v)
          most = Math.max(most, v)
        }
      }
      const v = file.luma[y * file.width + x]
      if (v < least - 40 || v > most + 40) out++
    }
  }
  return out / (file.width * file.height)
}

/** Where the red is: its edges, how many pixels are mostly red, and how many are neither red nor ground. */
function redOf(f: Frame): { left: number; top: number; width: number; height: number; between: number; area: number } {
  let [x0, y0, x1, y1, between, area] = [f.width, f.height, -1, -1, 0, 0]
  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      const v = (230 - f.luma[y * f.width + x]) / 135
      if (v > 0.15 && v < 0.85) between++
      if (v <= 0.5) continue
      area++
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
  }
  return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, between, area }
}

const CANVASES: Size[] = [{ width: 360, height: 640 }, { width: 640, height: 360 }, { width: 400, height: 400 }]
const SHAPES: [string, CardShape, Partial<Clip['transform']>][] = [
  ['circle', CARD_SHAPES.circle, { scale: 0.7, x: 0.2, y: -0.1 }],
  ['small-circle', CARD_SHAPES.circle, { scale: 0.05, x: 0.5, y: 0.5 }],
  ['bar', CARD_SHAPES.round, { scale: 0.8, y: 0.3 }],
  ['turned-bar', { kind: 'round', ratio: 2.2, radius: 0.2 }, { scale: 0.8, rotation: 24 }],
  ['star', CARD_SHAPES.burst, { scale: 1.3, rotation: -8 }],
  ['stroke', CARD_SHAPES.brush, { scale: 1.5, rotation: 50 }],
  ['dots', { ...CARD_SHAPES.fade, ratio: 0.8, cell: 0.06 }, { scale: 1 }],
  ['turned-dots', { ...CARD_SHAPES.fade, ratio: 5, cell: 0.05 }, { scale: 1.6, rotation: -10 }],
  // A side of the box pulled on the picture: the shape goes by the shorter one.
  ['pulled-circle', CARD_SHAPES.circle, { scale: 0.9, scaleY: 0.5 }],
  ['pulled-stroke', CARD_SHAPES.brush, { scale: 0.7, scaleY: 1.2 }],
  // Lower than one step of its dots.
  ['thin-dots', { ...CARD_SHAPES.fade, ratio: 20, cell: 0.1 }, { scale: 1 }]
]

describe('a card cut to a shape, exported', () => {
  for (const size of CANVASES) {
    it(`at ${size.width}x${size.height} is where the window has it, pixel by pixel, and a circle is round`, async () => {
      for (const [name, shape, at] of SHAPES) {
        const clip = card('shape', 'v2', { shape }, place(at))
        const file = await exported(edit(size, clip), `${name}-${size.width}x${size.height}`, size)
        const window = await shown(clip, size)
        expect([file.width, file.height]).toEqual([size.width, size.height])
        const [got, want] = [redOf(file), redOf(window)]
        expect(want.area, name).toBeGreaterThan(200)
        const said = `${name} at ${size.width}x${size.height}: ${JSON.stringify(got)} for ${JSON.stringify(want)}`
        // ffmpeg lays every picture on an even pixel, one or, for a turned one, two to the side of where the window has it.
        expect(strays(file, window, at.rotation ? 2 : 1), said).toBeLessThan(0.005)
        expect(Math.abs(got.area / want.area - 1), said).toBeLessThan(0.04)
        if (name === 'circle') {
          const d = Math.min(size.width, size.height) * 0.7
          expect(Math.abs(got.width - d), JSON.stringify(got)).toBeLessThanOrEqual(1)
          expect(Math.abs(got.height - d), JSON.stringify(got)).toBeLessThanOrEqual(1)
        }
      }
    }, 120_000)
  }

  it('a star larger than its frame has the edge of one drawn at its size, not of one enlarged', async () => {
    const size = { width: 360, height: 640 }
    const project = edit(size, card('shape', 'v2', { shape: CARD_SHAPES.burst }, place({ scale: 1.8 })))
    const own = redOf(await exported(project, 'star-own', size)).between
    // The same star as the edit's picture has it, made larger by ffmpeg.
    const held: Bakers = { ...liveBakers, solid: (spec, key) => liveBakers.solid({ ...spec, shape: spec.shape ? CARD_SHAPES.burst : undefined }, key, size.width, size.height) }
    const enlarged = redOf(await exported(project, 'star-enlarged', size, held)).between
    expect(own, `${own} soft pixels against ${enlarged}`).toBeLessThan(enlarged * 0.8)
  }, 60_000)

  it('has no dark line round it where it is turned or stands between two pixels, and no black corner', async () => {
    const size = { width: 360, height: 640 }
    for (const [name, shape, at] of [
      ['bar', { kind: 'round', ratio: 2.2, radius: 0 }, { scale: 0.78, rotation: 17 }],
      ['circle', CARD_SHAPES.circle, { scale: 0.63, x: 0.013 }],
      ['stroke', CARD_SHAPES.brush, { scale: 1.37, rotation: 33 }]
    ] as [string, CardShape, Partial<Clip['transform']>][]) {
      const file = await exported(edit(size, card('shape', 'v2', { color: '#ffd400', shape }, place(at))), `rim-${name}`, size)
      // Yellow on cream: 201 and 230 of brightness. Anything much under the yellow is black that was mixed in.
      expect(file.luma.reduce((a, b) => Math.min(a, b)), name).toBeGreaterThan(180)
    }
  }, 60_000)

  it('is not darker under a blur, which reaches past its edge', async () => {
    const size = { width: 360, height: 640 }
    const least = (f: Frame): number => f.luma.reduce((a, b) => Math.min(a, b))
    for (const [name, shape, at] of [['circle', CARD_SHAPES.circle, { scale: 0.6 }], ['bar', CARD_SHAPES.round, { scale: 0.9 }]] as [string, CardShape, Partial<Clip['transform']>][]) {
      const clip = card('shape', 'v2', { shape }, place(at))
      const plain = least(await exported(edit(size, clip), `unblurred-${name}`, size))
      const mask = { ...defaultMask('blur'), blur: 40 }
      // The whole picture blurred, which has a road of its own in plan.ts, and a part of it.
      for (const [how, over] of [['whole', { kind: 'rectangle', width: 0.5, height: 0.5, feather: 0 }], ['part', {}]] as const) {
        const blurred: Clip = { ...clip, mask: { ...mask, shape: { ...mask.shape, ...over } } }
        expect(least(await exported(edit(size, blurred), `blurred-${how}-${name}`, size)), `${name}, ${how}: ${plain} without`).toBeGreaterThan(plain - 6)
      }
    }
  }, 60_000)

  it('goes through ffmpeg with everything a clip can have on it, and is there', async () => {
    const size = { width: 320, height: 568 }
    const motion = { kind: 'zoom', direction: 'in', amount: 0.2 } as unknown as Clip['motion']
    const cases: [string, Partial<Clip>][] = [
      ['move', { ...place({ scale: 0.6 }), motion }],
      ['shadow', { ...place({ scale: 0.6 }), shadow: { kind: 'shadow', color: '#000000', opacity: 0.6, blur: 0.02, y: 0.01 } }],
      ['crop', { ...place({ scale: 0.6 }), crop: { x: 0, y: 0, width: 320, height: 320 } }],
      ['filled', place({ scale: 0.6, scaleY: 0.3, fit: 'cover' })],
      ['zoomed', { ...place({ scale: 0.6 }), keyframes: { zoom: [{ frame: 0, value: 1, ease: 'linear' }, { frame: 5, value: 1.4, ease: 'linear' }] } } as Partial<Clip>],
      ['turning', { ...place({ scale: 0.6 }), keyframes: { rotation: [{ frame: 0, value: 0, ease: 'linear' }, { frame: 5, value: 90, ease: 'linear' }] } } as Partial<Clip>]
    ]
    for (const [name, more] of cases) {
      const file = await exported(edit(size, card('shape', 'v2', { shape: CARD_SHAPES.circle }, more)), `with-${name}`, size)
      const { area } = redOf(file)
      expect(area, name).toBeGreaterThan(0.02 * 320 * 568)
      expect(area, name).toBeLessThan(0.5 * 320 * 568)
    }
  }, 60_000)
})
