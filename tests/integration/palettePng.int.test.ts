import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { APP_PROPS_FOLDER, APP_PROP_FILES } from '@shared/assets/catalog'
import { DEFAULT_KEY } from '@shared/render/chromaKey'
import type { EncodeSpec } from '@shared/render/encode'
import type { Mask } from '@shared/render/mask'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { transitionsFromMasks } from '@shared/transitions/registry'
import {
  emptyProject, MOTION_MOVES,
  type Clip, type MediaAsset, type MotionMove, type Project
} from '@shared/timeline'
import { clearPalettes, stillsOf } from '../../src/main/render/stillFacts'
import { FFMPEG, keyScale, outputDir, run, writeNote } from './output'

/*
 * A palette PNG with a clear background keeps it in the exported file, with
 * every setting a still can carry (render/plan.ts `keepClearParts`).
 *
 * The app's own lock.png (pal8, a 256-colour palette with a clear entry) goes
 * through the real plan and the bundled ffmpeg beside its twin, the same
 * picture written as RGBA. Shake, the camera moves, zoom keyframes and a hold
 * used to export it as an opaque square, while the preview was right: its
 * clear corner read 75,104,112 where the blue behind it reads 28,61,189.
 *
 * The matrix runs on a half-size project to be quick; the owner's own case
 * and its 4K export run at their real sizes. What each row read is in
 * tests/output/palette-png/README.txt.
 */

type Rgb = [number, number, number]
interface Point { x: number; y: number }
type Variant = 'palette' | 'twin'

/** The frame every position below is worked out in; `read` scales it to the frame's own size. */
const W = 1080
const H = 1920
const FPS = 30
const BACK: Rgb = [0x1e, 0x3e, 0xbe]
const NEXT: Rgb = [0x20, 0xa0, 0x40]
/** The owner's placement. */
const PLACE = { x: 0.008, y: 0.6, scale: 0.4 }
const START = 6
const LENGTH = 24
const TOTAL = 36
/** The middle of the clip, on the timeline. */
const MID = START + LENGTH / 2
/** The picture's solid middle against what is behind it: 85 or more in every row that has a control. */
const APART = 24
/**
 * The clear corner against what is behind it, and the palette picture against
 * its twin. Measured 2026-12-24: at most 0 and 5 in every row that is right,
 * and 61 or more at the clear corner in every row that lost it.
 */
const NEAR = 10
/**
 * The largest difference from the twin anywhere in the frame. At most 55
 * where the clear part is kept (the picture's edges after H.264), 99 or more
 * where it was lost.
 */
const FRAME_GAP = 80
/** A clear spot of the picture, and its solid middle, as shares of its side. */
const CLEAR: Point = { x: 0.06, y: 0.06 }
const BODY: Point = { x: 0.5, y: 0.5 }

/** A space, Cyrillic and Greek, by code point, as in appPropRender.int.test.ts. */
const FOLDER = String.fromCodePoint(0x416, 0x435, 0x43d, 0x44f, 0x20, 0x3a9, 0x3bc, 0x3ad, 0x3b3, 0x3b1)
const LOCK = resolve(__dirname, '..', '..', 'assets', APP_PROPS_FOLDER, 'lock.png')
const SHAKE: Clip['motion'] = { kind: 'shake', amount: 0.41, hz: 17, decay: 0.46 }
const NEUTRAL = { brightness: 0, contrast: 1, saturation: 1 }

/** Names that say another format; ffmpeg reads the content all the same. */
const WRONG_NAMES = ['named-wrong.jpg', 'named-wrong.webp', 'named-wrong.tif']
/** PNGs with no palette, made by the bundled ffmpeg, with the colour type each has. */
const PLAIN = [
  { file: 'plain-colour.png', format: 'rgb24', type: 2 },
  { file: 'plain-grey.png', format: 'gray', type: 0 },
  { file: 'plain-rgba.png', format: 'rgba', type: 6 }
]

interface Reading {
  frame: number
  /** Where the picture has moved to by then, in canvas pixels. */
  shift?: Point
}

interface Setting {
  name: string
  /** What builds the filter, in render/plan.ts unless it says otherwise. */
  by: string
  clip?: Partial<Clip>
  place?: Partial<Clip['transform']>
  /** Changes to the finished project: another clip, a bake. */
  project?: (project: Project, picture: string) => Project
  request?: () => Promise<Partial<RenderRequest>> | Partial<RenderRequest>
  read?: Reading[]
  /** Half the owner's size unless it says otherwise. */
  size?: { width: number; height: number }
  /** The palette picture under another name. */
  renamed?: boolean
  /** The palette picture's bytes under this name, in the output folder. */
  as?: string
  /** Another picture altogether, by its name in the output folder. */
  other?: string
  /** Plan it with what main reads from the files, as the export job does. */
  facts?: boolean
  /** The 2400 pixel picture, larger than the frame, in place of the 768 one. */
  large?: boolean
  /** The picture is stretched over the whole canvas, whatever its placement: a matte's shape. */
  stretched?: boolean
  /** The clear spot does not show the background even from the twin. */
  noControl?: boolean
}

let dir = ''
let files = { back: '', next: '', white: '', twin: '', large: '', largeTwin: '', renamed: '', none: '', wipe: '', cube: '' }
const rows: string[] = []

beforeAll(async () => {
  dir = await outputDir('palette-png')
  const at = (name: string): string => join(dir, name)
  files = {
    back: at('back.png'), next: at('next.png'), white: at('white.png'), twin: at('twin.png'), large: at('large.png'),
    largeTwin: at('large-twin.png'), renamed: join(dir, FOLDER, 'Our Logo.PNG'), none: at('none.png'), wipe: at('wipe.png'), cube: at('swap.cube')
  }
  const card = (colour: Rgb, to: string): Promise<unknown> =>
    sharp({ create: { width: W, height: H, channels: 3, background: { r: colour[0], g: colour[1], b: colour[2] } } }).png().toFile(to)
  await card(BACK, files.back)
  await card(NEXT, files.next)
  await card([255, 255, 255], files.white)
  await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(files.none)
  const rgba = async (from: string, to: string): Promise<void> => {
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', from, '-vf', 'format=rgba', to], { windowsHide: true })
  }
  await rgba(LOCK, files.twin)
  await mkdir(join(dir, FOLDER), { recursive: true })
  await copyFile(LOCK, files.renamed)
  for (const name of WRONG_NAMES) await copyFile(LOCK, at(name))
  for (const { file, format } of PLAIN) {
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=768x768:rate=1', '-frames:v', '1', '-pix_fmt', format, at(file)], { windowsHide: true })
  }
  await sharp(LOCK).resize(2400, 2400).png({ palette: true }).toFile(files.large)
  await rgba(files.large, files.largeTwin)
  // Dark at the left, bright at the right: a wipe across.
  const ramp = Buffer.alloc(256 * 64)
  for (let i = 0; i < ramp.length; i++) ramp[i] = i % 256
  await sharp(ramp, { raw: { width: 256, height: 64, channels: 1 } }).png().toFile(files.wipe)
  await writeFile(files.cube, ['LUT_3D_SIZE 2', '0 0 0', '0 0 1', '0 1 0', '0 1 1', '1 0 0', '1 0 1', '1 1 0', '1 1 1', ''].join('\n'))

  // The colour type byte of a PNG header: 3 is a palette, 6 is RGBA.
  const kind = async (file: string): Promise<number> => (await readFile(file))[25]
  expect(await Promise.all([LOCK, files.large, files.twin, files.largeTwin].map(kind))).toEqual([3, 3, 6, 6])
  expect(await Promise.all(PLAIN.map(({ file }) => kind(at(file))))).toEqual(PLAIN.map(({ type }) => type))
}, 120_000)

afterAll(async () => {
  if (!dir) return
  await writeNote(dir, [
    'lock.png over a flat colour through the real plan: the palette picture and its RGBA twin.',
    'clear: a clear spot of the picture. behind: the same frame outside the picture. body: the solid middle.',
    'gap: the largest difference from the twin anywhere in the frame.',
    '', ...rows
  ])
})

const picture = (id: string, path: string, width: number, height: number): MediaAsset => ({
  id, path, name: id, kind: 'image', durationFrames: TOTAL, width, height, fps: null, hasVideo: true, hasAudio: false, size: 0
})

const clipOf = (id: string, trackId: string, start: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId: id, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: NEUTRAL, ...more
})

function projectOf(s: Setting, path: string): Project {
  const size = s.size ?? { width: W / 2, height: H / 2 }
  const side = s.large ? 2400 : 768
  const base = emptyProject()
  const project: Project = {
    ...base,
    settings: { ...size, fps: FPS, sampleRate: 48000 },
    tracks: [...base.tracks.slice(0, 2), { ...base.tracks[1], id: 'v3', name: 'V3' }, ...base.tracks.slice(2)],
    assets: [picture('back', files.back, W, H), picture('next', files.next, W, H), picture('none', files.none, 64, 64), picture('prop', path, side, side)],
    clips: [
      clipOf('back', 'v1', 0, TOTAL),
      clipOf('prop', 'v2', START, LENGTH, { ...s.clip, transform: { rotation: 0, opacity: 1, ...PLACE, ...s.place } })
    ]
  }
  return s.project ? s.project(project, path) : project
}

interface Frame { data: Buffer; width: number; height: number }

async function frames(s: Setting, variant: Variant, reads: Reading[]): Promise<Frame[]> {
  const named = s.other ?? s.as
  const palette = named ? join(dir, named) : s.renamed ? files.renamed : s.large ? files.large : LOCK
  const path = variant === 'twin' ? (s.large ? files.largeTwin : files.twin) : palette
  const extra = { ...(await s.request?.()) }
  const out = join(dir, `${slug(s.name)}-${variant}.${extra.encode?.container ?? 'mp4'}`)
  const project = projectOf(s, path)
  if (s.facts) extra.clearPalette = await clearPalettes(stillsOf(project))
  const plan = buildRenderPlan({ project, outputPath: out, crf: 12, preset: 'veryfast', ...extra })
  await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  const { width, height } = extra.canvas ?? project.settings
  const wanted = reads.map(({ frame }) => `eq(n,${frame})`).join('+')
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `select='${wanted}'`, '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { encoding: 'buffer', maxBuffer: 128 * 1024 * 1024, windowsHide: true }
  )
  const bytes = stdout as unknown as Buffer
  const each = width * height * 3
  expect(bytes.length, 'every frame asked for came back, at the export size').toBe(each * reads.length)
  return reads.map((_, r) => ({ data: bytes.subarray(r * each, (r + 1) * each), width, height }))
}

const slug = (name: string): string => name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()

/** A spot of the picture in the frame, worked out from the placement rather than asked of the plan's own clipBox. */
function inFrame(p: Point, s: Setting, shift: Point = { x: 0, y: 0 }): Point {
  if (s.stretched) return { x: p.x * W, y: p.y * H }
  const place = { ...PLACE, ...s.place }
  const size = W * place.scale * (s.place?.fit === 'cover' ? H / W : 1)
  const turn = ((s.clip?.keyframes?.rotation?.[0].value ?? s.place?.rotation ?? 0) * Math.PI) / 180
  const dx = (p.x - 0.5) * size
  const dy = (p.y - 0.5) * size
  return {
    x: W / 2 + (place.x * W) / 2 + shift.x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y: H / 2 + (place.y * H) / 2 + shift.y + dx * Math.sin(turn) + dy * Math.cos(turn)
  }
}

function read(f: Frame, p: Point): Rgb {
  const i = (Math.round((p.y / H) * f.height) * f.width + Math.round((p.x / W) * f.width)) * 3
  return [f.data[i], f.data[i + 1], f.data[i + 2]]
}

const apart = (a: Rgb, b: Rgb): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

function gap(a: Frame, b: Frame): number {
  let most = 0
  for (let i = 0; i < a.data.length; i++) most = Math.max(most, Math.abs(a.data[i] - b.data[i]))
  return most
}

const still = (value: number): { frame: number; value: number }[] => [{ frame: 0, value }, { frame: LENGTH - 1, value }]
const maskOf = (mode: Mask['mode'], half: number, blur = 24): Mask => ({
  mode, blur, shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: half, height: half, rotation: 0, feather: 0, invert: false }
})
const moves = (directions: MotionMove[]): Setting[] =>
  directions.map((direction) => ({
    name: `camera move ${direction}`, by: 'motionFilter', clip: { motion: { kind: 'kenburns', direction, amount: 0.2 } }
  }))
/** Two planes of the same picture: only their transparency is under test, not a real bake. */
const baked = (project: Project, path: string): Project => ({
  ...project,
  parallax: {
    prop: {
      width: 768, height: 768, separated: true, spread: 0.5,
      layers: [{ file: path, index: 0, depth: 0, coverage: 1 }, { file: path, index: 1, depth: 1, coverage: 1 }]
    }
  }
})
const prores: EncodeSpec = { encoder: 'prores_ks', quality: { mode: 'bitrate', kbps: 0 }, audioKbps: 192, container: 'mov' }
const curves = { master: [{ x: 0, y: 0 }, { x: 0.5, y: 0.65 }, { x: 1, y: 1 }] }
const inMiddle: Reading[] = [{ frame: START + 6 }, { frame: START + 18 }]
const transition = (id: string): Partial<Clip> => ({ transitionIn: { id, durationFrames: 12 } })
const layer = (color: Partial<Clip['color']>) => (p: Project): Project => ({
  ...p, clips: [...p.clips, clipOf('none', 'v3', 0, TOTAL, { adjustment: true, color: { ...NEUTRAL, ...color } })]
})

const SETTINGS: Setting[] = [
  { name: 'the owner’s lock: shake 0.41 at 17 Hz, decay 0.46, at 0.4', by: 'motionFilter', clip: { motion: SHAKE }, size: { width: W, height: H } },
  { name: 'a name in capitals (.PNG) in a folder with a space and non-Latin letters', by: 'motionFilter', renamed: true, clip: { motion: SHAKE } },
  ...WRONG_NAMES.flatMap((as): Setting[] => [
    { name: `${as}, shake, read by main`, by: 'motionFilter', as, facts: true, clip: { motion: SHAKE } },
    { name: `${as}, hold, read by main`, by: 'holdFilter', as, facts: true, clip: { hold: true } }
  ]),
  { name: 'no setting', by: 'fitFilter, then format=yuva420p' },
  { name: 'cover fit', by: 'fitFilter', place: { fit: 'cover' } },
  { name: 'shake', by: 'motionFilter', clip: { motion: SHAKE } },
  { name: 'shake at 2160x3840 ProRes', by: 'motionFilter', clip: { motion: SHAKE }, size: { width: W, height: H }, request: () => ({ canvas: { width: 2160, height: 3840 }, encode: prores }) },
  { name: 'shake no decay', by: 'motionFilter', clip: { motion: { kind: 'shake', amount: 0.1, decay: 0 } } },
  { name: 'shake anchored, no bake', by: 'motionFilter', clip: { motion: { ...SHAKE, anchor: 'subject' } } },
  { name: 'large picture, no setting', by: 'fitFilter', large: true },
  { name: 'large picture, shake', by: 'motionFilter, with its scale first', large: true, clip: { motion: SHAKE } },
  { name: 'large picture, zoom keys', by: 'zoomKeyframeFilter, with its scale first', large: true, clip: { keyframes: { zoom: still(1.2) } } },
  ...moves(MOTION_MOVES),
  { name: 'depth move, no bake', by: 'motionFilter', clip: { motion: { kind: 'parallax', direction: 'in', amount: 0.2 } } },
  { name: 'depth move, baked planes', by: 'the plane chain', clip: { motion: { kind: 'parallax', direction: 'in', amount: 0.2 } }, project: baked },
  { name: 'front plane only', by: 'the plane chain', clip: { planes: 'front' }, project: baked },
  { name: 'zoom keys', by: 'zoomKeyframeFilter', clip: { keyframes: { zoom: [{ frame: 0, value: 1 }, { frame: 23, value: 1.4 }] } } },
  { name: 'one zoom key', by: 'zoomKeyframeFilter', clip: { keyframes: { zoom: [{ frame: 0, value: 1.2 }] } } },
  { name: 'crop', by: 'cropFilter', clip: { crop: { x: 0, y: 0, width: 768, height: 768 } } },
  { name: 'crop to a part', by: 'cropFilter', clip: { crop: { x: 20, y: 20, width: 728, height: 728 } } },
  { name: 'crop and shake', by: 'cropFilter, motionFilter', clip: { crop: { x: 20, y: 20, width: 728, height: 728 }, motion: SHAKE } },
  { name: 'rotation', by: 'rotationFilter', place: { rotation: 20 } },
  { name: 'rotation keys', by: 'rotationFilter', clip: { keyframes: { rotation: still(20) } } },
  { name: 'opacity 0.5', by: 'opacityFilter', place: { opacity: 0.5 } },
  { name: 'opacity keys', by: 'opacityFilter', clip: { keyframes: { opacity: [{ frame: 0, value: 0.4 }, { frame: 23, value: 1 }] } } },
  { name: 'brightness', by: 'eqFilter', clip: { color: { ...NEUTRAL, brightness: 0.1 } } },
  { name: 'contrast', by: 'eqFilter', clip: { color: { ...NEUTRAL, contrast: 1.3 } } },
  { name: 'saturation', by: 'eqFilter', clip: { color: { ...NEUTRAL, saturation: 0.5 } } },
  { name: 'temperature', by: 'whiteBalanceFilter', clip: { color: { ...NEUTRAL, temperature: 0.5 } } },
  { name: 'tint', by: 'whiteBalanceFilter', clip: { color: { ...NEUTRAL, tint: 0.5 } } },
  { name: 'curves', by: 'curvesFilter', clip: { color: { ...NEUTRAL, curves } } },
  { name: 'look, full', by: 'applyLook', clip: { color: { ...NEUTRAL, get lut() { return { file: files.cube, intensity: 1 } } } } },
  { name: 'look, half', by: 'applyLook', clip: { color: { ...NEUTRAL, get lut() { return { file: files.cube, intensity: 0.5 } } } } },
  { name: 'mask, blur whole picture', by: 'the whole-frame blur', clip: { mask: maskOf('blur', 1) } },
  { name: 'mask, blur inside', by: 'the masked copy', clip: { mask: maskOf('blur', 0.49, 8) } },
  { name: 'mask, colour inside', by: 'the masked copy', clip: { mask: maskOf('grade', 0.49), color: { ...NEUTRAL, brightness: 0.1, temperature: 0.4 } } },
  { name: 'mask, show inside', by: 'the shapes stencil', clip: { mask: maskOf('reveal', 0.49) } },
  { name: 'chroma key', by: 'chromakeyFilter', clip: { key: DEFAULT_KEY }, request: async () => ({ keyScale: await keyScale() }) },
  { name: 'position path', by: 'pathExpression on the overlay', clip: { path: [{ frame: 0, x: 0, y: 0 }, { frame: 23, x: 0.02, y: 0.02 }] } },
  { name: 'dissolve in', by: 'transitions/registry.ts fadeIn', clip: transition('dissolve'), read: inMiddle },
  { name: 'zoom in', by: 'transitions/registry.ts punchIn', clip: transition('zoom-in'), read: inMiddle },
  { name: 'slide left', by: 'transitions/registry.ts slide', clip: transition('slide-left'), read: [{ frame: START + 6, shift: { x: 270, y: 0 } }, { frame: START + 18 }] },
  {
    name: 'luma wipe in', by: 'the wipe stencil', clip: transition('test-wipe'), read: inMiddle,
    request: () => ({ extraTransitions: transitionsFromMasks([{ id: 'test-wipe', name: 'test', file: 'wipe.png' }]), resolveAsset: () => files.wipe })
  },
  {
    name: 'dissolve out, into the next clip', by: 'fadeIn on the clip after', read: [{ frame: START + 6 }, { frame: START + 18 }],
    project: (p) => ({ ...p, clips: [...p.clips, clipOf('next', 'v2', START + 12, TOTAL - START - 12, transition('dissolve'))] })
  },
  { name: 'Look layer above, sliders and balance', by: 'the adjustment branch', project: layer({ brightness: 0.1, temperature: 0.4, curves }) },
  { name: 'Look layer above, half look', by: 'the adjustment branch', project: (p) => layer({ lut: { file: files.cube, intensity: 0.5 } })(p) },
  { name: 'hold', by: 'holdFilter', clip: { hold: true } },
  { name: 'hold and shake', by: 'holdFilter, motionFilter', clip: { hold: true, motion: SHAKE } },
  { name: 'speed 0.5 with smooth slow', by: 'nothing: a still is not retimed', clip: { speed: 0.5, smoothSlow: true } },
  { name: 'steady', by: 'nothing: canSteady refuses a still', clip: { steady: true } },
  { name: 'shake, brightness, rotation and opacity', by: 'motionFilter first', clip: { motion: SHAKE, color: { ...NEUTRAL, brightness: 0.1 } }, place: { rotation: 20, opacity: 0.8 } },
  {
    name: 'the shape of a matte', by: 'the matteOnly chain', clip: { matteOnly: true }, stretched: true, noControl: true,
    project: (p) => ({ ...p, clips: [...p.clips, clipOf('next', 'v3', START, LENGTH, { matte: { clipId: 'prop' } })] })
  },
  {
    name: 'filled into a matte', by: 'the shapes stencil', clip: { matte: { clipId: 'white' } }, place: { x: 0, y: 0, scale: 1 },
    project: (p) => ({
      ...p, assets: [...p.assets, picture('white', files.white, W, H)],
      clips: [...p.clips, clipOf('white', 'v3', START, LENGTH, { matteOnly: true })]
    })
  }
]

describe('a palette PNG with a clear background, in the exported file', () => {
  it.each(SETTINGS)('$name', async (s) => {
    const reads = s.read ?? [{ frame: MID }]
    const [palette, twin] = await Promise.all([frames(s, 'palette', reads), frames(s, 'twin', reads)])
    const seen = reads.map(({ frame, shift }, r) => {
      const of = (f: Frame): { clear: Rgb; behind: Rgb; body: Rgb } => ({
        clear: read(f, inFrame(CLEAR, s, shift)), behind: read(f, { x: 40, y: 200 }), body: read(f, inFrame(BODY, s, shift))
      })
      return { frame, p: of(palette[r]), t: of(twin[r]), gap: gap(palette[r], twin[r]) }
    })
    // Written down before anything is asserted, so a failing row is in the note too.
    for (const { frame, p, t, gap: g } of seen) {
      rows.push(
        `${s.name} | frame ${frame} | palette clear ${p.clear} behind ${p.behind} body ${p.body} | ` +
          `twin clear ${t.clear} behind ${t.behind} body ${t.body} | gap ${g} | ${s.by}`
      )
    }
    for (const { p, t, gap: g } of seen) {
      if (!s.noControl) {
        expect(apart(t.clear, t.behind), `the twin shows what is behind it at its clear spot, got ${t.clear}`).toBeLessThan(NEAR)
        expect(apart(p.clear, p.behind), `the palette picture's clear spot shows ${p.behind} behind it, got ${p.clear}`).toBeLessThan(NEAR)
        expect(apart(p.body, p.behind), `and its own colour in its middle, got ${p.body}`).toBeGreaterThan(APART)
      }
      expect(apart(p.clear, t.clear), `clear spot: palette ${p.clear}, twin ${t.clear}`).toBeLessThan(NEAR)
      expect(apart(p.body, t.body), `solid middle: palette ${p.body}, twin ${t.body}`).toBeLessThan(NEAR)
      expect(g, 'the largest difference from the twin anywhere in the frame').toBeLessThan(FRAME_GAP)
    }
  }, 300_000)
})

describe('what main reads from real files', () => {
  it('every one of the app’s own props is a palette with clear entries', async () => {
    const folder = resolve(LOCK, '..')
    const names = (await readdir(folder)).filter((name) => name.endsWith('.png'))
    expect(names.sort()).toEqual([...APP_PROP_FILES].sort())
    const read = await clearPalettes(names.map((name) => ({ id: name, path: join(folder, name) })))
    expect(read).toEqual(Object.fromEntries(names.map((name) => [name, true])))
  })

  it('a colour, a grey and an RGBA PNG are not, and the palette one is, whatever it is called', async () => {
    const plain = PLAIN.map(({ file }) => file)
    const read = await clearPalettes([...plain, ...WRONG_NAMES, 'twin.png'].map((name) => ({ id: name, path: join(dir, name) })))
    expect(read).toEqual(Object.fromEntries([...plain.map((name) => [name, false]), ...WRONG_NAMES.map((name) => [name, true]), ['twin.png', false]]))
  })
})

describe('a PNG with no palette, shaken', () => {
  it.each(PLAIN.filter(({ type }) => type !== 6))('$file is not converted, and the picture is the one a conversion would give', async ({ file }) => {
    const s: Setting = { name: file, by: 'motionFilter', other: file, clip: { motion: SHAKE } }
    const reads: Reading[] = [{ frame: START }, { frame: MID }]
    const project = projectOf(s, join(dir, file))
    const planned = (clearPalette?: Record<string, boolean>): string[] => buildRenderPlan({ project, outputPath: '/o.mp4', clearPalette }).args
    const args = planned(await clearPalettes(stillsOf(project)))
    expect(args.join(' ')).not.toContain('format=rgba')
    // Without what main read, the name has it converted: the same command but for that.
    expect(planned().join('\n').split('format=rgba,')).toHaveLength(2)
    expect(args).toEqual(planned().map((arg) => arg.replace('format=rgba,', '')))
    const now = await frames({ ...s, facts: true }, 'palette', reads)
    const converted = await frames({ ...s, name: `${file} converted` }, 'palette', reads)
    for (let r = 0; r < reads.length; r++) {
      const spots = (f: Frame): Rgb[] => [CLEAR, BODY, { x: 0.3, y: 0.7 }].map((p) => read(f, inFrame(p, s)))
      const most = gap(now[r], converted[r])
      rows.push(`${file}, shake | frame ${reads[r].frame} | as read ${spots(now[r]).join(' / ')} | converted ${spots(converted[r]).join(' / ')} | gap ${most} | not converted`)
      spots(now[r]).forEach((colour, i) => expect(apart(colour, spots(converted[r])[i]), `spot ${i}: ${colour}`).toBeLessThan(NEAR))
      expect(most).toBeLessThan(FRAME_GAP)
      expect(apart(read(now[r], inFrame(CLEAR, s)), BACK), 'its corner is its own, not the background').toBeGreaterThan(APART)
    }
  }, 300_000)
})
