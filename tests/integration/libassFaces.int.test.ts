import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { buildRenderPlan } from '@shared/render/plan'
import { buildCaptionLayers, captionRoute, captionsNeedBaking } from '@shared/graphics/fromTimeline'
import { captionBand, concatList, planBakeOf } from '@shared/captions/bake'
import { libassMissesFamily } from '@shared/captions/libassFaces'
import { escapeFilterPath } from '@shared/captions/timeline'
import { layoutText } from '@shared/render/textLayout'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { clearCaptionFrames, prepareCaptions, writeCaptionFrame, writeCaptionList } from '../../src/main/captions'
import { newExportId } from '@shared/render/exportId'
import { libassFindsByName, libraryFamilies, type FaceNames } from '../fontNames'
import { ciNotice, oneLine } from './helperDiag'
import { FFMPEG, outputDir, run, writeNote } from './output'

/** This file's own caption folder (caption-bake/<id>/): files run side by side and no longer share one. */
const bakeId = newExportId()

/*
 * THE FACES libass cannot find, on both ffmpegs (beta piece 4, docs/CLIPS.md
 * §16.131), into tests/output/libass-faces/.
 *
 * 1. The measurement behind the table (captions/libassFaces.ts) and the
 *    reader's rule (tests/fontNames.ts `libassFindsByName`): one .ass file
 *    with a Style line for every catalog family whose file is here, burned by
 *    the bundled ffmpeg at `-loglevel verbose`, and libass's own `fontselect`
 *    line read for each: the face it chose is the family's own when its name
 *    is one of the names the family's files hold, another face (Helvetica on
 *    the Mac) when not. That must agree with the reader's rule, family by
 *    family. Read 2026-12-03 on the Mac: 83 families, 14 not found, the rule
 *    and the log agreeing on all 83. On a CI runner only the app's own faces
 *    are here (git tracks nothing else in assets/fonts), so only they are
 *    judged; a libass that logs no fontselect line is recorded, not judged.
 *
 * 2. The render: the Clean preset (Montserrat, in the table), one look, on a
 *    dark grey shot with a made-up transcript, exported through the app's own
 *    path. The app's routing (`captionRoute`, `captionsNeedBaking`) sends it
 *    to the canvas bake; the bake's painting is stood in, as
 *    captionLooks.int's is (the line's block from `layoutText`, in the
 *    spec's colour, inside the app's own `captionBand`), then the app's
 *    concat list and `captionOverlay` composite it. The frames in the middle
 *    of the lines are read: white rows where the caption's block sits. And
 *    the control: Pop (Anton, found) keeps the libass route, burned from
 *    main's `prepareCaptions` with the app's fonts folder, its rows lit too.
 *
 * Nothing new reaches ffmpeg: the `ass` filter, concat of pictures and
 * overlay run in other checks on the 2018 Windows build (EFFECTS.md §25),
 * and this check runs there on CI.
 */

const FPS = 30
const SIZE = { width: 540, height: 960 }
const SECONDS = 4
const LINE_MS = 1000
const fontsDir = resolve(__dirname, '../../assets/fonts')
const savedUserData = process.env.FORGE_TEST_USERDATA
const savedFontsDir = process.env.FORGE_FONTS_DIR

/** Nine short words, three a second from 0.2 s: Pop shows them as three lines of three, Clean (six a line) as two. */
const WORDS: Word[] = Array.from({ length: 9 }, (_, i) => {
  const startMs = 200 + Math.floor(i / 3) * LINE_MS + (i % 3) * 250
  return { index: i, text: ['go', 'up', 'on'][i % 3], startMs, endMs: startMs + 250, confidence: 1 }
})
/** The middle of the second word of second n (Pop's line n): never a cue's edge, and a caption is on screen in both presets. */
const frameOfLine = (n: number): number => Math.round(((200 + n * LINE_MS + 375) * FPS) / 1000)

let dir = ''
let source = ''
const notes: string[] = []

/* --------------------------------------------------- 1. the measurement */

/** Each catalog family the library here lists, with the faces libass can see in its fonts folder (tests/fontNames.ts `libraryFamilies`). */
function libraryHere(): Map<string, FaceNames[]> {
  return libraryFamilies(resolve(__dirname, '../../assets'))
}

/** libass's first `fontselect: (Family, weight, italic) -> chosen, index, postscript` line for each family. */
function chosen(log: string): Map<string, { name: string; postscript: string }> {
  const found = new Map<string, { name: string; postscript: string }>()
  for (const m of log.replace(/\r/g, '\n').matchAll(/fontselect: \(([^,]+), \d+, \d+\) -> ([^\n]*), -?\d+, ([^\n]*)/g)) {
    if (!found.has(m[1])) found.set(m[1], { name: m[2].trim(), postscript: m[3].trim() })
  }
  return found
}

/** Whether the face libass chose is one of the family's own files': its name or PostScript name is one those faces hold. */
function isOwnFace(faces: FaceNames[], pick: { name: string; postscript: string }): boolean {
  const own = new Set(faces.flatMap((f) => [...f.family, ...f.full, ...f.postscript, ...f.otherFamily]).map((n) => n.toLowerCase()))
  return own.has(pick.name.toLowerCase()) || own.has(pick.postscript.toLowerCase())
}

function assFor(families: string[]): string {
  const style = (name: string, i: number): string =>
    `Style: S${i},${name},40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,10,10,10,1`
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${SIZE.width}`, `PlayResY: ${SIZE.height}`, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...families.map(style), '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...families.map((_, i) => `Dialogue: 0,0:00:00.00,0:00:00.40,S${i},,0,0,0,,go up`), ''
  ].join('\n')
}

/* ------------------------------------------------------- 2. the render */

function projectFor(styleId: string): Project {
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
    captions: { enabled: true, styleId, overrides: {} }
  }
}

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

/** The renderer's bakeCaptions with its painting stood in: the app's layers, plan, band, files and list. */
async function bake(project: Project): Promise<{ overlay: { listPath: string; y: number; height: number }; tops: number[]; bottoms: number[] }> {
  const spec = buildCaptionLayers(project, SIZE)
  const baked = spec ? planBakeOf(spec) : null
  if (!baked) throw new Error('nothing to bake')
  const blocks = baked.layers.map((l) => {
    const layout = layoutText(l.spec, SIZE.width, SIZE.height)
    return { top: Math.round(layout.top), bottom: Math.round(layout.top + layout.blockHeight), left: layout.marginX, right: SIZE.width - layout.marginX }
  })
  const band = captionBand(baked.layers.map((l, i) => ({ spec: l.spec, top: blocks[i].top, bottom: blocks[i].bottom - 1 })), SIZE.width, SIZE.height)
  if (!band) throw new Error('no band')
  await clearCaptionFrames(bakeId)
  const files: string[] = []
  for (const [i, picture] of baked.plan.pictures.entries()) {
    const layer = picture.layer < 0 ? null : baked.layers[picture.layer]
    const b = picture.layer < 0 ? null : blocks[picture.layer]
    files.push(
      await writeCaptionFrame(bakeId, 
        i,
        png(SIZE.width, band.height, (x, y) => {
          if (!layer || !b) return null
          const fy = y + band.y
          if (fy < b.top || fy >= b.bottom || x < b.left || x >= b.right) return null
          return hexRgba(layer.spec.color)
        })
      )
    )
  }
  const listPath = await writeCaptionList(bakeId, concatList(baked.plan, (q) => files[q]))
  return { overlay: { listPath, y: band.y, height: band.height }, tops: blocks.map((b) => b.top), bottoms: blocks.map((b) => b.bottom) }
}

/** The rows of a frame with at least 3 white pixels (the captions' fill; the shot is #303030). */
async function litRows(file: string, frames: number[]): Promise<Map<number, number[]>> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 512 * 1024 * 1024
  })
  const buf = stdout as unknown as Buffer
  const frameBytes = SIZE.width * SIZE.height * 3
  const out = new Map<number, number[]>()
  for (const f of frames) {
    const at = f * frameBytes
    const rows: number[] = []
    if (at + frameBytes <= buf.length) {
      for (let y = 0; y < SIZE.height; y++) {
        let white = 0
        for (let x = 0; x < SIZE.width; x++) {
          const i = at + (y * SIZE.width + x) * 3
          if (buf[i] > 210 && buf[i + 1] > 210 && buf[i + 2] > 210) white++
        }
        if (white >= 3) rows.push(y)
      }
    }
    out.set(f, rows)
  }
  return out
}

const LINES = [0, 1, 2]
const said = (rows: Map<number, number[]>): string =>
  LINES.map((n) => {
    const r = rows.get(frameOfLine(n)) ?? []
    return `line ${n}: ${r.length} rows${r.length ? ` ${r[0]}-${r[r.length - 1]}` : ''}`
  }).join('; ')

beforeAll(async () => {
  dir = await outputDir('libass-faces')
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
  await writeNote(dir, ['The faces libass cannot find by their catalog name (beta piece 4, docs/CLIPS.md §16.131).', `${process.platform}.`, '', ...notes])
  ciNotice('libass faces: the readings', notes.join(' | '))
})

describe('the faces libass cannot find by their catalog name', () => {
  it('libass’s own log agrees with the reader’s rule and the table, for every family whose file is here', async () => {
    const here = libraryHere()
    const families = [...here.keys()]
    expect(families.length, 'the app’s own faces are in git, so at least they are here').toBeGreaterThanOrEqual(4)
    const assPath = join(dir, 'families.ass')
    await writeFile(assPath, assFor(families), 'utf8')
    const { stderr } = await run(
      FFMPEG,
      [
        '-hide_banner', '-loglevel', 'verbose', '-f', 'lavfi', '-i', `color=c=0x303030:s=${SIZE.width}x${SIZE.height}:r=10:d=0.3`,
        '-vf', `ass=filename=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)}`, '-f', 'null', '-'
      ],
      { maxBuffer: 64 * 1024 * 1024 }
    )
    await writeFile(join(dir, 'families.log'), stderr, 'utf8')
    const picks = chosen(stderr)
    if (picks.size === 0) {
      notes.push(`this libass logged no fontselect line: ${families.length} families here, not judged`)
      return
    }
    const disagree: string[] = []
    const misses: string[] = []
    for (const family of families) {
      const pick = picks.get(family)
      if (!pick) {
        disagree.push(`${family}: no fontselect line`)
        continue
      }
      const own = isOwnFace(here.get(family)!, pick)
      if (!own) misses.push(family)
      if (own !== libassFindsByName(here.get(family)!, family)) disagree.push(`${family}: libass chose ${pick.name} (${pick.postscript}), the rule says ${own ? 'not found' : 'found'}`)
      if (own === libassMissesFamily(family)) disagree.push(`${family}: libass chose ${pick.name} (${pick.postscript}), the table says ${own ? 'not found' : 'found'}`)
    }
    notes.push(`${families.length} families here; libass did not find ${misses.length}: ${misses.join(', ') || 'none'}`)
    expect(disagree, oneLine(disagree.join('; '))).toEqual([])
  }, 120_000)

  it('the Clean preset, one look, is sent to the canvas by the app’s routing and exported with its captions drawn', async () => {
    const project = projectFor('clean')
    expect(project.captions.looks, 'one look: nothing but the face sends it to the canvas').toBeUndefined()
    expect(captionRoute(project)).toMatchObject({ route: 'canvas', face: true, shaped: false })
    expect(captionsNeedBaking(project)).toBe(true)
    process.env.FORGE_TEST_USERDATA = join(dir, 'userData', 'clean')
    process.env.FORGE_FONTS_DIR = fontsDir
    // The picture follows the route the app takes (ExportStrip's choice: the
    // canvas bake, or main's libass file), so a return to libass shows in
    // the rows as well as in the routing above.
    const out = join(dir, 'clean-canvas.mp4')
    let top = 0
    let bottom = 0
    let blocks = ''
    if (captionRoute(project).route === 'canvas') {
      const { overlay, tops, bottoms } = await bake(project)
      const plan = buildRenderPlan({ project, outputPath: out, canvas: SIZE, captionOverlay: overlay })
      expect(plan.args.join(' '), 'no caption file is burned on the canvas route').not.toMatch(/(^|[^a-z])(ass|subtitles)=/)
      await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
      top = Math.min(...tops)
      bottom = Math.max(...bottoms)
      blocks = tops.map((t, i) => `${t}-${bottoms[i]}`).join(', ')
    } else {
      const prepared = await prepareCaptions(project, SIZE)
      if (!prepared) throw new Error('prepareCaptions burned nothing')
      const plan = buildRenderPlan({ project, outputPath: out, canvas: SIZE, subtitlesPath: prepared.subtitlesPath, fontsDir: prepared.fontsDir })
      await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
      await prepared.cleanup()
      const spec = buildCaptionLayers(project, SIZE)
      const layers = (spec ? planBakeOf(spec)?.layers : undefined) ?? []
      const laid = layers.map((l) => layoutText(l.spec, SIZE.width, SIZE.height))
      top = Math.round(Math.min(...laid.map((l) => l.top)))
      bottom = Math.round(Math.max(...laid.map((l) => l.top + l.blockHeight)))
      blocks = `libass, the painter's block ${top}-${bottom}`
    }
    const rows = await litRows(out, LINES.map(frameOfLine))
    notes.push(`clean (canvas): blocks ${blocks}; ${said(rows)}`)
    for (const n of LINES) {
      const r = rows.get(frameOfLine(n)) ?? []
      expect(r.length, `line ${n}: rows lit (${said(rows)})`).toBeGreaterThan(10)
      // Lit only where the caption's block sits, with a row's room for the encode,
      expect(r[0], `line ${n} (${said(rows)})`).toBeGreaterThanOrEqual(top - 1)
      expect(r[r.length - 1], `line ${n} (${said(rows)})`).toBeLessThanOrEqual(bottom + 1)
      // and from the block's top: the canvas fills the painter's block, libass's
      // Helvetica lights a narrower span lower down (782-816 against 753-818).
      expect(r[0], `line ${n}: lit from the block's top (${said(rows)})`).toBeLessThanOrEqual(top + 2)
    }
  }, 180_000)

  it('the Pop preset (Anton, found by name) keeps the libass route and is burned in with its rows lit', async () => {
    const project = projectFor('pop')
    expect(captionRoute(project)).toMatchObject({ route: 'libass', face: false })
    expect(captionsNeedBaking(project)).toBe(false)
    process.env.FORGE_TEST_USERDATA = join(dir, 'userData', 'pop')
    process.env.FORGE_FONTS_DIR = fontsDir
    const prepared = await prepareCaptions(project, SIZE)
    if (!prepared) throw new Error('prepareCaptions burned nothing')
    const out = join(dir, 'pop-libass.mp4')
    const plan = buildRenderPlan({ project, outputPath: out, canvas: SIZE, subtitlesPath: prepared.subtitlesPath, fontsDir: prepared.fontsDir })
    await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
    await prepared.cleanup()
    const rows = await litRows(out, LINES.map(frameOfLine))
    notes.push(`pop (libass): ${said(rows)}`)
    for (const n of LINES) expect((rows.get(frameOfLine(n)) ?? []).length, `line ${n}: rows lit (${said(rows)})`).toBeGreaterThan(5)
  }, 180_000)
})
