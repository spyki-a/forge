import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { buildCaptionLayers, captionRoute, captionsNeedBaking } from '@shared/graphics/fromTimeline'
import { captionBand, concatList, planBakeOf } from '@shared/captions/bake'
import { LOOK_EVERY, lookStyles, type CaptionLooks } from '@shared/captions/looks'
import { resolveStyle } from '@shared/captions/style'
import { layoutText } from '@shared/render/textLayout'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { clearCaptionFrames, prepareCaptions, writeCaptionFrame, writeCaptionList } from '../../src/main/captions'
import { newExportId } from '@shared/render/exportId'
import { ciNotice, oneLine } from './helperDiag'
import { FFMPEG, outputDir, run, saveFrame, writeNote } from './output'

/** This file's own caption folder (caption-bake/<id>/): files run side by side and no longer share one. */
const bakeId = newExportId()

/*
 * THE RENDER CHECK for caption looks in turn (the clip maker's lane 3,
 * piece 1, and "looks that fit"), on BOTH caption routes, into
 * tests/output/caption-looks/. A track with looks is the canvas bake's
 * (graphics/fromTimeline.ts `captionRoute`): the libass renders here burn the
 * file a failed or empty bake's fallback burns (main's `captionsForExport`
 * with no overlay → `prepareCaptions`), and `canvas-plain` is a plain Pop
 * project, no text style, that the app's own routing (`captionsNeedBaking`)
 * sends to the bake.
 *
 * A dark grey shot (made here, 540×960, 30 fps, 11 s) with a made-up
 * transcript: 15 lines of Pop's three words, each line 600 ms (200 ms a
 * word) and 700 ms apart, one segment, so line n is words 3n–3n+2. Exported
 * through the app's own path with the project's looks set to Smart 2, to
 * Smart 3, and absent (the CONTROL), and read back frame by frame: the frame
 * in the middle of each line's FIRST word, when that word is the spoken one.
 *
 * Pop's looks (captions/looks.ts, tests/captionLooks.test.ts's table):
 *   look 1  words white,  spoken yellow (#FFD400) — Anton 84
 *   look 2  words yellow, spoken white            — Paytone One 60
 *   look 3  words white,  spoken red    (#FF4D2E) — Bebas Neue 77
 * (sized to fit, looks.ts `lookSize`: no look wider than look 1's line by
 * the width table, none larger). So on the frame read, look 1 has yellow
 * LEFT of white (the spoken word is the first), look 2 white left of yellow,
 * look 3 red and white and no yellow. And where the face is held still, look
 * 2's ink is the shortest and look 3's between it and look 1's.
 *
 *   libass        main's `prepareCaptions` writes the .ass (one Style line a
 *                 look, each event naming its line's), the plan burns it
 *                 (`subtitlesPath`) — twice: with the app's fonts folder
 *                 (assets/fonts: on the owner's Mac it holds Anton,
 *                 Paytone One and Bebas Neue; on CI only the app's own faces,
 *                 git tracks nothing else), and with an EMPTY one, where
 *                 libass finds a family only among the system's fonts. None
 *                 of the three is a system font on the CI runners or on the
 *                 owner's Mac, so every look is drawn in one fallback face
 *                 there and the size is compared with the face held still
 *                 (the session's rule C: never the shape of a face). (Look 2
 *                 was Montserrat until 2026-11-29, and its rows were the same
 *                 with and without the fonts folder: not a system Montserrat,
 *                 as first written here, but Helvetica both times — libass
 *                 does not find the library's Montserrat file by that name;
 *                 captions/looks.ts `LOOK_FAMILIES` and
 *                 captionLookFonts.int.test.ts have the measurement);
 *   canvas bake   the same plus a gradient look (`gradient-sunset`), so
 *                 `captionRoute` sends it to the bake even with one look (the
 *                 control); and `canvas-plain`, Pop with no text style, sent
 *                 there by looks alone: buildCaptionLayers →
 *                 planBakeOf → main's writeCaptionFrame / writeCaptionList →
 *                 `captionOverlay`. The painting is stood in, as
 *                 captionsFree.int's is: each picture is the block
 *                 `layoutText` gives the line, split into one column a word,
 *                 the lit word's column in the layer's highlight colour and
 *                 the rest in its spec's colour; the band is the app's own
 *                 `captionBand`. So the look's colours and size reach the
 *                 picture only through the layer's spec and highlight.
 *
 * Nothing new reaches ffmpeg: several Style lines and events naming them are
 * plain ASS, the `ass` filter, concat and overlay run in other checks on the
 * Windows build (EFFECTS.md §25's 2018 floor) — and this check runs there on
 * CI, which is where that libass is measured. A failure carries its readings
 * on one line (`why`); one notice per run publishes them (`ciNotice`).
 */

const FPS = 30
const SIZE = { width: 540, height: 960 }
const SECONDS = 11
const LINES = 15
const WORD_MS = 200
const LINE_GAP_MS = 700
const FIRST_MS = 200
const GRADIENT_LOOK = 'gradient-sunset'

/** Two letters a word, so no face wraps a line at 540 wide. */
const WORDS: Word[] = Array.from({ length: LINES * 3 }, (_, i) => {
  const line = Math.floor(i / 3)
  const startMs = FIRST_MS + line * LINE_GAP_MS + (i % 3) * WORD_MS
  return { index: i, text: ['go', 'up', 'on'][i % 3], startMs, endMs: startMs + WORD_MS, confidence: 1 }
})

/** The frame in the middle of line n's first word (100 ms into it): never a cue's edge. */
const frameOfLine = (n: number): number => Math.round(((FIRST_MS + n * LINE_GAP_MS + WORD_MS / 2) * FPS) / 1000)
/** The lines read: one in each look of three, and one more. */
const READ = [0, LOOK_EVERY, 2 * LOOK_EVERY, 3 * LOOK_EVERY - 1]

let dir = ''
let source = ''
let emptyFonts = ''
const fontsDir = resolve(__dirname, '../../assets/fonts')
const savedUserData = process.env.FORGE_TEST_USERDATA
const savedFontsDir = process.env.FORGE_FONTS_DIR
const notes: string[] = []

function projectFor(looks: CaptionLooks | undefined, gradient: boolean): Project {
  const asset: MediaAsset = {
    id: 'v', path: source, name: 'grey.mp4', kind: 'video', durationFrames: SECONDS * FPS,
    width: SIZE.width, height: SIZE.height, fps: FPS, hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: SECONDS * FPS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return {
    ...emptyProject(),
    settings: { width: SIZE.width, height: SIZE.height, fps: FPS, sampleRate: 48000 },
    tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
    assets: [asset],
    clips: [clip],
    transcripts: {
      v: {
        assetId: 'v', language: 'en', model: 'made-up', durationMs: SECONDS * 1000, words: WORDS,
        segments: [{ id: 's0', text: WORDS.map((w) => w.text).join(' '), startMs: WORDS[0].startMs, endMs: WORDS[WORDS.length - 1].endMs, wordStart: 0, wordEnd: WORDS.length - 1 }]
      }
    },
    captions: { enabled: true, styleId: 'pop', overrides: gradient ? { textStyleId: GRADIENT_LOOK } : {}, ...(looks ? { looks } : {}) }
  }
}

/* ------------------------------------------------- the canvas bake, stood in */

function png(width: number, height: number, paint: (x: number, y: number) => [number, number, number, number] | null): Buffer {
  const row = 1 + width * 4
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = paint(x, y)
      if (c) raw.set(c, y * row + 1 + x * 4)
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const hexRgba = (hex: string): [number, number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255]

/** The renderer's bakeCaptions, its painting stood in: the app's spec, plan, band, files and list. */
async function bake(project: Project, name: string): Promise<{ listPath: string; y: number; height: number }> {
  const spec = buildCaptionLayers(project, SIZE)
  const baked = spec ? planBakeOf(spec) : null
  if (!baked) throw new Error(`${name}: nothing to bake`)
  const blocks = baked.layers.map((l) => {
    const layout = layoutText(l.spec, SIZE.width, SIZE.height)
    return { top: Math.round(layout.top), bottom: Math.round(layout.top + layout.blockHeight), left: layout.marginX, right: SIZE.width - layout.marginX }
  })
  const band = captionBand(baked.layers.map((l, i) => ({ spec: l.spec, top: blocks[i].top, bottom: blocks[i].bottom - 1 })), SIZE.width, SIZE.height)
  if (!band) throw new Error(`${name}: no band`)
  await clearCaptionFrames(bakeId)
  const files: string[] = []
  for (const [i, picture] of baked.plan.pictures.entries()) {
    const layer = picture.layer < 0 ? null : baked.layers[picture.layer]
    const b = picture.layer < 0 ? null : blocks[picture.layer]
    const words = layer ? layer.spec.content.split(' ').length : 1
    files.push(
      await writeCaptionFrame(bakeId, 
        i,
        png(SIZE.width, band.height, (x, y) => {
          if (!layer || !b) return null
          const fy = y + band.y
          if (fy < b.top || fy >= b.bottom || x < b.left || x >= b.right) return null
          const column = Math.min(words - 1, Math.floor(((x - b.left) * words) / (b.right - b.left)))
          return hexRgba(column === picture.word && layer.highlight ? layer.highlight.color : layer.spec.color)
        })
      )
    )
  }
  const listPath = await writeCaptionList(bakeId, concatList(baked.plan, (q) => files[q]))
  return { listPath, y: band.y, height: band.height }
}

/* ------------------------------------------------------------- reading */

interface Reading {
  yellow: number
  white: number
  red: number
  /** Mean column of each colour's pixels, or -1. */
  yellowX: number
  whiteX: number
  /** The ink's rows: any of the three colours, at least 3 pixels a row. */
  top: number
  bottom: number
}

/** Pixel classes, in RGB: the background is #303030, the outline black. */
const isYellow = (r: number, g: number, b: number): boolean => r > 200 && g > 170 && g < 240 && b < 100
const isWhite = (r: number, g: number, b: number): boolean => r > 210 && g > 210 && b > 210
const isRed = (r: number, g: number, b: number): boolean => r > 190 && g < 140 && b < 120

async function readFrames(file: string, wanted: number[]): Promise<Map<number, Reading>> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 1024 * 1024 * 1024
  })
  const buf = stdout as unknown as Buffer
  const frameBytes = SIZE.width * SIZE.height * 3
  const out = new Map<number, Reading>()
  for (const f of wanted) {
    const at = f * frameBytes
    if (at + frameBytes > buf.length) continue
    let yellow = 0, white = 0, red = 0, yx = 0, wx = 0
    let top = -1, bottom = -1
    for (let y = 0; y < SIZE.height; y++) {
      let ink = 0
      for (let x = 0; x < SIZE.width; x++) {
        const i = at + (y * SIZE.width + x) * 3
        const r = buf[i], g = buf[i + 1], b = buf[i + 2]
        if (isYellow(r, g, b)) { yellow++; yx += x; ink++ }
        else if (isWhite(r, g, b)) { white++; wx += x; ink++ }
        else if (isRed(r, g, b)) { red++; ink++ }
      }
      if (ink >= 3) {
        if (top < 0) top = y
        bottom = y
      }
    }
    out.set(f, { yellow, white, red, yellowX: yellow ? yx / yellow : -1, whiteX: white ? wx / white : -1, top, bottom })
  }
  return out
}

/** Which look a reading shows, by its colours (above): 1, 2, 3, or 0 for none of them. */
function lookOf(r: Reading): number {
  const MIN = 40
  if (r.red >= MIN && r.white >= MIN && r.yellow < MIN / 4) return 3
  if (r.yellow >= MIN && r.white >= MIN && r.red < MIN / 4) return r.yellowX < r.whiteX ? 1 : 2
  return 0
}

const said = (r: Reading | undefined): string => (r ? `y${r.yellow}@${Math.round(r.yellowX)} w${r.white}@${Math.round(r.whiteX)} r${r.red} rows ${r.top}-${r.bottom}` : 'not read')

/**
 * `libass` and `libass-no-fonts` burn what main's prepareCaptions writes (for a track with looks, the failed
 * bake's fallback); `canvas` bakes a gradient-look project; `canvas-plain` takes whichever route the app's own
 * `captionsNeedBaking` picks for a plain Pop project, and is only rendered with looks on, where that is the bake.
 */
type Route = 'libass' | 'libass-no-fonts' | 'canvas' | 'canvas-plain'
interface Rendered {
  name: string
  readings: Map<number, Reading>
  ass?: string
}

const rendered = new Map<string, Promise<Rendered>>()

async function render(route: Route, looks: CaptionLooks | undefined): Promise<Rendered> {
  const name = `${route}-${looks ?? 'one-look'}`
  const project = projectFor(looks, route === 'canvas')
  // The app's route: the canvas for the gradient look and for any track with looks; libass only for one plain look.
  expect(captionRoute(project).route, `${name}: the app's route`).toBe(route === 'canvas' || looks ? 'canvas' : 'libass')
  process.env.FORGE_TEST_USERDATA = join(dir, 'userData', name)
  process.env.FORGE_FONTS_DIR = route === 'libass-no-fonts' ? emptyFonts : fontsDir
  const out = join(dir, `${name}.mp4`)
  let request: Partial<RenderRequest>
  let cleanup = async (): Promise<void> => undefined
  let ass: string | undefined
  // canvas-plain: the app's own routing decides, nothing here forces the bake.
  const toBake = route === 'canvas' || (route === 'canvas-plain' && captionsNeedBaking(project))
  if (route === 'canvas-plain') expect(toBake, `${name}: the app's routing sends a plain Pop project with looks to the bake`).toBe(true)
  if (toBake) {
    const baked = await bake(project, name)
    request = { captionOverlay: baked }
  } else {
    const prepared = await prepareCaptions(project, SIZE)
    if (!prepared) throw new Error(`${name}: prepareCaptions burned nothing`)
    cleanup = prepared.cleanup
    ass = await readFile(prepared.subtitlesPath, 'utf8')
    await copyFile(prepared.subtitlesPath, join(dir, `${name}.ass`))
    request = { subtitlesPath: prepared.subtitlesPath, fontsDir: prepared.fontsDir }
  }
  const plan = buildRenderPlan({ project, outputPath: out, canvas: SIZE, ...request })
  await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
  await cleanup()
  const readings = await readFrames(out, READ.map(frameOfLine))
  for (const n of READ) await saveFrame(out, (frameOfLine(n) + 0.5) / FPS, join(dir, `${name}-line${n}.png`))
  notes.push(`- ${name}: ${READ.map((n) => `line ${n} look ${lookOf(readings.get(frameOfLine(n))!)} (${said(readings.get(frameOfLine(n)))})`).join('; ')}`)
  return { name, readings, ass }
}

function rendering(route: Route, looks: CaptionLooks | undefined): Promise<Rendered> {
  const key = `${route}-${looks ?? 'one-look'}`
  let p = rendered.get(key)
  if (!p) {
    p = render(route, looks)
    rendered.set(key, p)
  }
  return p
}

const why = (r: Rendered): string =>
  oneLine(`${r.name} (${process.platform}): ${READ.map((n) => `line ${n}: ${said(r.readings.get(frameOfLine(n)))}`).join('; ')}`, 1500)

beforeAll(async () => {
  dir = await outputDir('caption-looks')
  emptyFonts = join(dir, 'no-fonts')
  await mkdir(emptyFonts, { recursive: true })
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  source = join(media, 'grey.mp4')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=0x303030:s=${SIZE.width}x${SIZE.height}:r=${FPS}:d=${SECONDS}`,
    '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', source
  ])
}, 120_000)

afterAll(async () => {
  if (savedUserData === undefined) delete process.env.FORGE_TEST_USERDATA
  else process.env.FORGE_TEST_USERDATA = savedUserData
  if (savedFontsDir === undefined) delete process.env.FORGE_FONTS_DIR
  else process.env.FORGE_FONTS_DIR = savedFontsDir
  if (!dir) return
  const style = resolveStyle('pop', {})
  await writeNote(
    dir,
    [
      'Caption looks in turn (the clip maker\'s lane 3, piece 1, and looks that fit): the render check.',
      'A track with looks is the canvas bake\'s: the libass renders burn the failed bake\'s fallback file; canvas-plain is Pop with no text style, sent to the bake by the app\'s own routing.',
      '',
      `Pop's looks: ${lookStyles(style, 'smart3').map((l, i) => `look ${i + 1} ${l.fontFamily} ${l.fontSize} words ${l.primaryColor} spoken ${l.highlightColor}`).join('; ')}.`,
      `Each line's first word is read at its middle frame (${READ.map((n) => `line ${n} frame ${frameOfLine(n)}`).join(', ')}).`,
      'look 1: yellow left of white; look 2: white left of yellow; look 3: red and white, no yellow. "rows" is the ink\'s first and last row.',
      '',
      ...notes
    ]
  )
  ciNotice('caption looks: the readings', notes.join(' | '))
})

describe('caption looks in turn, burned through the real export path', () => {
  const ROUTES: Route[] = ['libass', 'libass-no-fonts', 'canvas']

  for (const route of ROUTES) {
    it(`${route}: Smart 3 draws line 0 in look 1, line 5 in look 2, line 10 in look 3`, async () => {
      const r = await rendering(route, 'smart3')
      const looks = READ.map((n) => lookOf(r.readings.get(frameOfLine(n))!))
      expect(looks, why(r)).toEqual([1, 2, 3, 3])
    }, 180_000)

    it(`${route}: Smart 2 draws line 10 in look 1 again`, async () => {
      const r = await rendering(route, 'smart2')
      const looks = READ.map((n) => lookOf(r.readings.get(frameOfLine(n))!))
      expect(looks, why(r)).toEqual([1, 2, 1, 1])
    }, 180_000)

    it(`${route}: with one look (the control) every line is look 1`, async () => {
      const r = await rendering(route, undefined)
      const looks = READ.map((n) => lookOf(r.readings.get(frameOfLine(n))!))
      expect(looks, why(r)).toEqual([1, 1, 1, 1])
    }, 180_000)
  }

  /*
   * Pop's look 2 is 60 to look 1's 84 (0.71), look 3 77 (0.92): look 2 the
   * shortest, look 3 between. Compared where the face is held still: libass
   * with no fonts folder (one fallback face for every look) and the canvas
   * stand-ins (the block's height is layoutText's, from the spec's size).
   * With the app's fonts folder each look is its own face, whose letters
   * differ in height, so that render's rows are recorded in README, not
   * judged. The margins, against the heights read on the Mac 2026-11-29
   * (README): libass-no-fonts look 1 56 rows, look 2 40, look 3 51 (look 2
   * 0.78 of look 3, look 3 0.91 of look 1); the canvas stand-ins, gradient
   * and plain alike, 89, 63 and 80 (0.79 and 0.90). So "look 2 under 0.9 of
   * look 3" and "look 3 under 0.98 of look 1" clear by about a tenth and
   * seven hundredths, with room for the Windows build's fallback face. Why
   * that room holds: the reader counts only fill-coloured pixels (yellow,
   * white, red), never the black outline, and every line is the same "GO UP
   * ON", so where one face draws every look (the no-fonts route, whatever
   * face that build falls back to) ink height goes with font size: 60/84 =
   * 0.71 and 77/84 = 0.92, against the limits 0.9 and 0.98, about 6 and 3.5
   * rows at 540x960, more than the one row rounding can lose.
   */
  for (const route of ['libass-no-fonts', 'canvas', 'canvas-plain'] as const) {
    it(`${route}: look 2's ink is the shortest, look 3's between it and look 1's`, async () => {
      const r = await rendering(route, 'smart3')
      const h = (n: number): number => {
        const x = r.readings.get(frameOfLine(n))!
        return x.bottom - x.top + 1
      }
      expect(h(LOOK_EVERY), why(r)).toBeLessThan(h(2 * LOOK_EVERY) * 0.9)
      expect(h(2 * LOOK_EVERY), why(r)).toBeLessThan(h(0) * 0.98)
    }, 180_000)
  }

  it('canvas-plain: a plain Pop project with Smart 3, no text style, is sent to the bake by the app’s own routing and draws looks 1, 2, 3', async () => {
    const project = projectFor('smart3', false)
    expect(project.captions.overrides, 'no text style: nothing but looks sends it to the canvas').toEqual({})
    expect(captionRoute(project).route).toBe('canvas')
    expect(captionsNeedBaking(project)).toBe(true)
    const r = await rendering('canvas-plain', 'smart3')
    expect(r.ass, 'baked, so no caption file was written').toBeUndefined()
    expect(READ.map((n) => lookOf(r.readings.get(frameOfLine(n))!)), why(r)).toEqual([1, 2, 3, 3])
  }, 180_000)

  it('canvas-plain: Smart 2 too, line 10 in look 1 again', async () => {
    const r = await rendering('canvas-plain', 'smart2')
    expect(r.ass).toBeUndefined()
    expect(READ.map((n) => lookOf(r.readings.get(frameOfLine(n))!)), why(r)).toEqual([1, 2, 1, 1])
  }, 180_000)

  it("libass: the file names each line's look in its events", async () => {
    const r = await rendering('libass', 'smart3')
    const styles = r.ass!.split('\n').filter((l) => l.startsWith('Style: ')).map((l) => l.split(',')[0])
    expect(styles).toEqual(['Style: Default', 'Style: Look2', 'Style: Look3'])
    const events = r.ass!.split('\n').filter((l) => l.startsWith('Dialogue:'))
    expect(events).toHaveLength(LINES * 3)
    events.forEach((e, i) => expect(e.split(',')[3], `event ${i}`).toBe(['Default', 'Look2', 'Look3'][Math.floor(Math.floor(i / 3) / LOOK_EVERY) % 3]))
  }, 180_000)
})
