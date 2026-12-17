import { beforeAll, describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { buildRenderPlan } from '@shared/render/plan'
import { bakeForExport, exportKey, type Bakers } from '@shared/render/exportBake'
import { DEFAULT_CAPTION_STYLE } from '@shared/captions/style'
import { REFERENCE_HEIGHT, toAssTime } from '@shared/captions/ass'
import { EXIT_S, beatFrame, drawnGraphicAsset, graphicExitKeys, graphicMovingFrames } from '@shared/graphics/frame'
import { drawListAt, graphicBox } from '@shared/graphics/drawList'
import { itemBounds } from '@shared/graphics/items'
import { CLEAN_GRAPHIC_STYLE } from '@shared/graphics/style'
import type { DrawItem, Drawer, GraphicTargets, Rect, TextMeasure } from '@shared/graphics/items'
import { graphicTargetsAt } from '@shared/graphics/targets'
import { realignScreenCards, screenCardKeys, screenCardSpec } from '@shared/graphics/screenCard'
import { landingFrame } from '@shared/graphics/templates/screenCard'
import type { GraphicSpec, KeptGraphic } from '@shared/graphics/template'
import { contentRect } from '@shared/graphics/templates/layout'
import { CLIPS_GRAPHIC_RULE, LIBRARY_GRAPHIC_RULE, applyGraphics } from '@shared/graphics/apply'
import { LIBRARY_GRAPHICS, LIBRARY_LEFT_OUT, libraryGraphicAt } from '@shared/graphics/library'
import { thirdPreference } from '@shared/graphics/place'
import { GRAPHIC_SOUND_LANE_NAME } from '@shared/graphics/sound'
import type { SoundPack } from '@shared/director/soundRoles'
import type { Third } from '@shared/reframe/freeSpace'
import { SUBJECT_TRACK_VERSION, type SubjectTrack, type UnitRect } from '@shared/reframe/types'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { M19_BAR, chromaAlong, strokeBandIndex, strokeLines, type ChromaReading, type StrokeLine } from '../../src/renderer/src/harness/graphicMeasure'
import { FFMPEG, OUTPUT_ROOT, makeColour, outputDir, run, saveFrame, writeNote } from './output'
import { ciNotice } from './helperDiag'

/*
 * The graphics engine's render check (docs/CLIPS.md §6.11, "The render
 * check"), into tests/output/graphic/. Phase 0 is its first case: the libass
 * reference for M22 (§6.11 "Phase 0's cases", §6.15's M22 row). Phases 1-4
 * add theirs below it, on moment.int's pattern.
 *
 * M22 asks whether the canvas painter (`drawTextOnto`) shapes Hindi and
 * Telugu. That is measured in the app's renderer (the harness's `indic`
 * option); what node can give it is the thing the eye compares those frames
 * against: the EFFECTS §51 clusters burnt by libass through the plan's own
 * caption filter, `ass=…:shaping=complex`, and again at `shaping=simple`,
 * kept on disk. captions.int's Indic case cannot be that reference: it
 * carries four of each script's five clusters (no ज्ञ, no స్త) and renders into
 * a temp folder it deletes.
 *
 * Nothing here asserts on a face. `/assets` is gitignored, so on CI libass
 * draws whatever fallback it finds (EFFECTS §60), and on the Mac CoreText's
 * Kohinoor (EFFECTS §51). What is asserted is the shape of the reference:
 * every event is on screen at each level, and each sheet is made of its own
 * level's frames. Whether complex and simple differ is printed, per cluster,
 * in one notice: GitHub keeps ten notices a step (helperDiag.ts `ciNotice`),
 * so ten notices from this file alone would crowd out every other file's.
 */

const FPS = 30

/**
 * M19's folder (docs/CLIPS.md §6.15): a graphic's PNGs, as the harness's
 * `strokes` option bakes them into the app's title-frame folder and names it.
 * Unset, M19's read skips, with why.
 */
const STROKE_FRAMES = process.env.FORGE_GRAPHIC_FRAMES ?? ''

/** Whether `child` is `parent` or inside it; ignoring case on macOS and Windows, whose file systems do, so `Tests/Output/graphic` is caught too. */
const within = (parent: string, child: string): boolean => {
  const fold = process.platform === 'darwin' || process.platform === 'win32' ? (p: string): string => p.toLowerCase() : (p: string): string => p
  const r = relative(fold(parent), fold(child))
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

// This file empties tests/output/graphic first (outputDir): a folder of PNGs inside it would be gone before it is read.
if (STROKE_FRAMES !== '' && within(join(OUTPUT_ROOT, 'graphic'), resolve(STROKE_FRAMES))) {
  throw new Error(`FORGE_GRAPHIC_FRAMES=${STROKE_FRAMES} is inside ${join(OUTPUT_ROOT, 'graphic')}, which this file empties before it runs: copy the PNGs elsewhere first`)
}

let root = ''

beforeAll(async () => {
  root = await outputDir('graphic')
})

/* ------------------------------------------------- phase 0: the libass reference */

/**
 * The EFFECTS §51 clusters (क्ष त्र ज्ञ श्र कि, క్ష త్ర శ్రీ కి స్త): in each script
 * conjuncts that the simple shaper draws as their consonants with a visible
 * virama, and a consonant with its i-matra, which the simple shaper puts
 * after the consonant (a pre-base vowel sign in Devanagari).
 */
const CLUSTERS: readonly { text: string; script: 'Devanagari' | 'Telugu'; reads: string }[] = [
  { text: 'क्ष', script: 'Devanagari', reads: 'ksha' },
  { text: 'त्र', script: 'Devanagari', reads: 'tra' },
  { text: 'ज्ञ', script: 'Devanagari', reads: 'jnya' },
  { text: 'श्र', script: 'Devanagari', reads: 'shra' },
  { text: 'कि', script: 'Devanagari', reads: 'ki' },
  { text: 'క్ష', script: 'Telugu', reads: 'ksha' },
  { text: 'త్ర', script: 'Telugu', reads: 'tra' },
  { text: 'శ్రీ', script: 'Telugu', reads: 'shri' },
  { text: 'కి', script: 'Telugu', reads: 'ki' },
  { text: 'స్త', script: 'Telugu', reads: 'sta' }
]

const LEVELS = ['complex', 'simple'] as const
type Level = (typeof LEVELS)[number]

/** 1080 wide, as the canvas half of M22 draws (§6.11, "The Indic render check"); a band, since a cluster is all there is. */
const W = 1080
const H = 360
/** The sheet: one row per script. */
const COLUMNS = 5
const ROWS = Math.ceil(CLUSTERS.length / COLUMNS)

/**
 * Event k is on screen from LEAD + k·STEP for EVENT ms, then a gap: 12 frames
 * drawn and 3 blank at 30 fps, so every event is a run of its own frames and
 * a dropped one leaves a hole, never a longer run.
 */
const LEAD_MS = 100
const STEP_MS = 500
const EVENT_MS = 400
const SECONDS = (LEAD_MS + CLUSTERS.length * STEP_MS + 100) / 1000

/**
 * The default caption style's face at its own size on a 1080×1920 export
 * (Pop: 84 at 1080 tall, so 149), with no outline or shadow, so the sheet
 * shows the glyphs bare. Anton has neither script, so every cluster comes
 * from the fallback the app's own burn would reach.
 */
const FONT = DEFAULT_CAPTION_STYLE.fontFamily
const FONT_SIZE = Math.round((DEFAULT_CAPTION_STYLE.fontSize * 1920) / REFERENCE_HEIGHT)

/** The hand-written .ass: one Dialogue per cluster, centred (\an5 by the style), white on the dark base. */
function clustersAss(): string {
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Indic,${FONT},${FONT_SIZE},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...CLUSTERS.map((c, k) => {
      const start = LEAD_MS + k * STEP_MS
      return `Dialogue: 0,${toAssTime(start)},${toAssTime(start + EVENT_MS)},Indic,,0,0,0,,${c.text}`
    }),
    ''
  ].join('\n')
}

/** A pixel is ink when its luma is above this: the base (#202830) reads about 40, the white glyphs above 200. */
const INK_LUMA = 128
/** A frame shows an event when this many of its pixels are ink (a cluster at 149 px is thousands; H.264 noise on the flat base is none). */
const INK_PIXELS = 200
/** A pixel of two frames differs when a channel moves more than this (EFFECTS §51's rule for a caption's own pixels). */
const DIFFER_LEVELS = 40

/** The end of the plan's caption step, where the shaping level is swapped. */
const SHAPING_ANCHOR = ':shaping=complex[vsub]'

const pad = (n: number): string => String(n).padStart(2, '0')
const codePoints = (s: string): string => Array.from(s, (c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')

/** Every frame of the file, in order (`-vsync passthrough`, so frame n is the plan's frame n), as luma (`gray`) or RGB (`rgb24`); phase 0's band unless a size is given. */
async function lumaFrames(file: string, size: { width: number; height: number } = { width: W, height: H }, pixFmt: 'gray' | 'rgb24' = 'gray'): Promise<Buffer[]> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', pixFmt, 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 }
  )
  const all = stdout as unknown as Buffer
  const bytes = size.width * size.height * (pixFmt === 'gray' ? 1 : 3)
  if (all.length === 0 || all.length % bytes !== 0) throw new Error(`${file}: ${all.length} bytes of ${pixFmt} is not a whole number of ${size.width}×${size.height} frames`)
  return Array.from({ length: all.length / bytes }, (_, i) => all.subarray(i * bytes, (i + 1) * bytes))
}

/** An image file's pixels, as RGB, and its size as ffmpeg decodes it. */
async function rgbOf(file: string, width: number, height: number): Promise<Buffer> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024
  })
  const rgb = stdout as unknown as Buffer
  if (rgb.length !== width * height * 3) throw new Error(`${file}: ${rgb.length} bytes, not ${width}×${height} RGB`)
  return rgb
}

const inkOf = (luma: Buffer): number => {
  let n = 0
  for (let i = 0; i < luma.length; i++) if (luma[i] > INK_LUMA) n++
  return n
}

/** The runs of consecutive frames that show an event: one per event on screen. */
function inkRuns(frames: Buffer[]): { first: number; last: number }[] {
  const runs: { first: number; last: number }[] = []
  frames.forEach((frame, n) => {
    if (inkOf(frame) < INK_PIXELS) return
    const open = runs.at(-1)
    if (open && open.last === n - 1) open.last = n
    else runs.push({ first: n, last: n })
  })
  return runs
}

/** Mean absolute difference over the frame (RGB, levels), and the pixels where a channel moves more than DIFFER_LEVELS. */
function difference(a: Buffer, b: Buffer): { mean: number; pixels: number } {
  let sum = 0
  let pixels = 0
  for (let p = 0; p < a.length; p += 3) {
    let moved = false
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[p + c] - b[p + c])
      sum += d
      if (d > DIFFER_LEVELS) moved = true
    }
    if (moved) pixels++
  }
  return { mean: sum / a.length, pixels }
}

/** Tile `index` of a sheet COLUMNS wide, cut out as its own W×H RGB frame. */
function tileOf(sheet: Buffer, index: number): Buffer {
  const col = index % COLUMNS
  const row = Math.floor(index / COLUMNS)
  const tile = Buffer.alloc(W * H * 3)
  for (let y = 0; y < H; y++) {
    const from = ((row * H + y) * COLUMNS * W + col * W) * 3
    sheet.copy(tile, y * W * 3, from, from + W * 3)
  }
  return tile
}

interface LevelResult {
  video: string
  /** Each run of frames showing an event, and the frame of it that was written. */
  runs: { first: number; last: number; frame: number }[]
  /** The per-event frames written, in order, and their pixels. */
  pngs: string[]
  rgb: Buffer[]
  sheet: string
}

describe('phase 0: the libass reference for M22 (docs/CLIPS.md §6.11, §6.15)', () => {
  let ref = ''
  let assPath = ''
  let fontsDir = ''
  const results = {} as Record<Level, LevelResult>

  beforeAll(async () => {
    ref = join(root, 'indic-libass')
    await mkdir(ref, { recursive: true })
    assPath = join(ref, 'clusters.ass')
    await writeFile(assPath, clustersAss(), 'utf8')
    // The fonts folder the app hands libass, as captions.int passes it: on CI it holds only the two committed Noto faces (D10).
    fontsDir = resolve(__dirname, '../../assets/fonts')

    const base = await makeColour(join(ref, 'base.mp4'), '0x202830', { width: W, height: H }, SECONDS, FPS)
    const frames = Math.round(SECONDS * FPS)
    const asset: MediaAsset = {
      id: 'base', path: base, name: 'base.mp4', kind: 'video', durationFrames: frames, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: false, size: 1
    }
    const clip: Clip = {
      id: 'base', assetId: 'base', trackId: 'v1', start: 0, duration: frames, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
    }
    const empty = emptyProject()
    const project: Project = { ...empty, settings: { ...empty.settings, width: W, height: H, fps: FPS }, assets: [asset], clips: [clip] }
    const canvas = { width: W, height: H }

    for (const level of LEVELS) {
      const video = join(ref, `${level}.mp4`)
      // The plan's own caption step (render/plan.ts: `[vmix]ass=filename=…:fontsdir=…:shaping=complex[vsub]`)…
      const plan = buildRenderPlan({ project, outputPath: video, canvas, subtitlesPath: assPath, fontsDir })
      const graphAt = plan.args.indexOf('-filter_complex') + 1
      if (graphAt === 0) throw new Error('the plan has no -filter_complex')
      const graph = plan.args[graphAt]
      // Counted, not trusted: one libass burn in the graph, and the anchor the swap replaces occurs once, in it.
      const burns = [...graph.matchAll(/\bass=filename=/g)].length
      const anchors = graph.split(SHAPING_ANCHOR).length - 1
      if (burns !== 1 || anchors !== 1) throw new Error(`the plan has ${burns} ass burns and ${anchors} "${SHAPING_ANCHOR}", not one each: ${graph}`)
      // …and the same step at the simple shaper, which `subtitles=` ran before EFFECTS §51.
      const args = level === 'complex' ? plan.args : plan.args.map((a, i) => (i === graphAt ? a.replace(SHAPING_ANCHOR, ':shaping=simple[vsub]') : a))
      if (plan.args.at(-1) !== video) throw new Error(`the plan's last argument is ${plan.args.at(-1)}, not its output`)
      await writeFile(join(ref, `${level}.graph.txt`), args.join(' ').replace(/;/g, ';\n'), 'utf8')
      await run(FFMPEG, args, { maxBuffer: 64 * 1024 * 1024 })

      // Every frame in order; each run of frames showing an event gives one frame, its middle, sampled at (f − 0.25)/fps.
      const runs = inkRuns(await lumaFrames(video)).map((r) => ({ ...r, frame: Math.floor((r.first + r.last) / 2) }))
      const dir = join(ref, level)
      await mkdir(dir, { recursive: true })
      const pngs: string[] = []
      for (const [i, r] of runs.entries()) {
        const png = join(dir, `${pad(i)}.png`)
        await saveFrame(video, (r.frame - 0.25) / FPS, png)
        pngs.push(png)
      }
      const rgb = await Promise.all(pngs.map((png) => rgbOf(png, W, H)))

      // The contact sheet, from this level's own frames: Devanagari on the first row, Telugu on the second.
      const sheet = join(ref, `${level}.png`)
      await run(FFMPEG, [
        '-hide_banner', '-loglevel', 'error', '-y', '-framerate', '1', '-start_number', '0',
        '-i', join(dir, '%02d.png'), '-vf', `tile=${COLUMNS}x${ROWS}`, '-frames:v', '1', sheet
      ])
      results[level] = { video, runs, pngs, rgb, sheet }
    }
  }, 300_000)

  it('shows every event at each level, one run of frames each, and writes one frame per event', () => {
    for (const level of LEVELS) {
      const { runs, pngs } = results[level]
      expect(runs.length, `${level}: runs of frames showing an event (${JSON.stringify(runs)})`).toBe(CLUSTERS.length)
      expect(pngs.length, `${level}: frames written`).toBe(CLUSTERS.length)
    }
  })

  it('writes one contact sheet per level, made of that level’s own frames', async () => {
    for (const level of LEVELS) {
      const { sheet, rgb, pngs } = results[level]
      expect(existsSync(sheet), `${level}: ${sheet}`).toBe(true)
      expect((await readdir(join(ref, level))).filter((f) => f.endsWith('.png'))).toHaveLength(pngs.length)
      const pixels = await rgbOf(sheet, COLUMNS * W, ROWS * H)
      rgb.forEach((frame, i) => {
        const tile = difference(tileOf(pixels, i), frame)
        expect(tile, `${level}: tile ${i} of ${sheet} is not frame ${pngs[i]}`).toEqual({ mean: 0, pixels: 0 })
      })
    }
  })

  it('says per cluster whether complex and simple differ, and writes the README', async () => {
    const { complex, simple } = results
    const both = Math.min(complex.rgb.length, simple.rgb.length)
    const rows = CLUSTERS.map((c, i) => {
      const d = i < both ? difference(complex.rgb[i], simple.rgb[i]) : null
      const said = d === null ? 'no frame' : `${d.pixels > 0 ? 'DIFFER' : 'same'} (mean ${d.mean.toFixed(3)} levels over the frame, ${d.pixels} px past ${DIFFER_LEVELS})`
      return { c, i, said }
    })
    // Whether the named face is IN the folder, not only whether the folder is there: since D10 CI's
    // assets/fonts holds the two Noto faces alone, so "present" there says nothing of the face (as captionsFree.int's anton).
    const face = `${FONT.replace(/\s+/g, '')}-Regular.ttf`
    const where = `${process.platform}-${process.arch}, fonts dir ${existsSync(fontsDir) ? `present, ${face} ${existsSync(join(fontsDir, face)) ? 'in it' : 'NOT in it'}` : 'absent'}, face named ${FONT} at ${FONT_SIZE}`
    ciNotice(
      'graphic.int: libass Indic reference (M22)',
      [
        `${where}; events on screen: complex ${complex.runs.length}, simple ${simple.runs.length} of ${CLUSTERS.length}`,
        ...rows.map(({ c, i, said }) => `${pad(i)} ${c.text} (${c.script} ${c.reads}): complex against simple ${said}`)
      ].join('\n')
    )
    await writeNote(ref, [
      '# graphic: the libass reference for M22 (docs/CLIPS.md §6.11, §6.15)',
      '',
      'What the eye sets the canvas painter’s Indic frames beside (the harness’s `indic` option, run in the app’s renderer).',
      'The EFFECTS §51 clusters, one Dialogue each (clusters.ass, hand-written), burnt over a flat #202830 base through the',
      'render plan’s own caption step, `ass=filename=…:fontsdir=…:shaping=complex`, and again with only `shaping=simple` swapped in.',
      `${W}×${H} at ${FPS} fps; the default caption style’s face (${FONT}) at ${FONT_SIZE}, its size on a 1080×1920 export, white, no outline or shadow.`,
      `${FONT} has neither script, so every cluster is drawn by whatever fallback libass reaches here: ${where}.`,
      '',
      'complex.png — the contact sheet at shaping=complex: what an export of a Hindi or Telugu caption burns today.',
      '              Conjuncts joined, the i-matra before its consonant, when the libass here has HarfBuzz and a font for the script.',
      'simple.png  — the same at shaping=simple, the shaper `subtitles=` ran before EFFECTS §51: each conjunct as its consonants',
      '              with a visible virama, the i-matra after its consonant. Where it equals complex.png the check cannot see shaping here.',
      `Each sheet is ${COLUMNS} wide and ${ROWS} tall: Devanagari on the first row, Telugu on the second, in the order below.`,
      'complex/NN.png, simple/NN.png — the per-event frames each sheet was made from (the middle frame of the event’s run, taken at (f − 0.25)/fps).',
      'complex.mp4, simple.mp4 — the renders; *.graph.txt their filter graphs; base.mp4 the base.',
      '',
      'NN  cluster  script and reading  code points  frames shown (complex | simple)  complex against simple',
      ...rows.map(({ c, i, said }) => {
        const shown = (r: LevelResult): string => (r.runs[i] ? `${r.runs[i].first}-${r.runs[i].last}` : 'none')
        return `${pad(i)}  ${c.text}  ${c.script} ${c.reads}  ${codePoints(c.text)}  ${shown(complex)} | ${shown(simple)}  ${said}`
      })
    ])
  })
})

/* ------------------------------------------------- phase 1: the render check */

/*
 * Phase 1's render check (docs/CLIPS.md §6.11, "The render check", phase 1;
 * §6.3): a graphic clip through the export's own path, `bakeForExport` →
 * `buildRenderPlan` → the bundled ffmpeg, with a fake `Bakers.graphic` in the
 * app's place, as moment.int fakes the moment's drawer (moment.int.test.ts
 * :52-72). The fake keeps the bake's contract and draws nothing of a
 * template's: for moving frame i (`graphicMovingFrames`, so the hold is the
 * render's `tpad`, never baked) it fills the spec's place rect, scaled to the
 * export's size, with grey 20 + 15·(i mod 12), white on an arrival frame
 * (`beatFrame` of a beat), transparent outside. Greys 15 apart, so a frame
 * off by one reads as another grey; mod 12, so a frame names itself.
 *
 * Its box route is the app's (graphicCanvas.ts `bakeGraphicSequence`, with
 * `GRAPHIC_BAKE_REGION` 'box' since M1, 2026-10-27): when the export allows
 * it (`boxAllowed`, `identityPlaced`) the frames are cut to the box
 * `graphicBox` gives a list whose one item is the place rect, and the box is
 * returned for the asset's `frames.box`. The plan's §6.11 says the fake needs
 * no `graphicBox`; it is called here all the same, for its box only (the fake
 * paints no list), so the box the plan overlays is the production one and
 * "(box) an odd x" is a mutation of production code, not of this file. Its
 * canvas route is the same frames at the canvas, no box: the region the
 * app's bake takes when `GRAPHIC_BAKE_REGION` is 'canvas', chosen here by the
 * fake rather than by un-placing the clip (a transition or a mask), which
 * would change the plan's graph for reasons of its own and could not be
 * framemd5-equal for this one's.
 *
 * The spec's box has every edge on an odd pixel at both shapes, so
 * `graphicBox` snaps each side outward and the box route's PNGs carry a
 * transparent margin on all four (one pixel on the left and top, three on
 * the right and at the bottom, where the box keeps two more for the exit
 * geq's copy): the case where the box and the frame's 4:2:0 blocks do not
 * coincide with the ink.
 */

const P1_SHOT = { width: 360, height: 640 }
const P1_SHAPES = { portrait: { width: 360, height: 640 }, landscape: { width: 640, height: 360 } } as const
type P1Shape = keyof typeof P1_SHAPES
const P1_SHAPE_NAMES = Object.keys(P1_SHAPES) as P1Shape[]
/** The red shot, 3.5 s; the graphic from half a second in, for its two seconds: a second of red after it. */
const P1_SHOT_FRAMES = 105
const P1_START = 15
/** In units of the frame. Every edge lands on an odd pixel at 360×640 and at 640×360 (P1_PLACE_PX). */
const P1_PLACE = { x: 0.1985, y: 0.3015, width: 0.5, height: 0.25 }
const P1_SPEC: GraphicSpec = {
  data: { template: 'counter', value: '3', label: 'render check' },
  seconds: 2,
  beats: [0.5, 1.0],
  place: { auto: false, box: P1_PLACE },
  seed: 1,
  version: 1
}
const P1_FRAMES = Math.round(P1_SPEC.seconds * FPS)

/* Hand-derived, so a change to the code they come from fails against them rather than moving the test with it. */
/** The place rect in pixels: round(unit × side) for each edge. */
const P1_PLACE_PX: Record<P1Shape, Rect> = {
  portrait: { x: 71, y: 193, width: 180, height: 160 },
  landscape: { x: 127, y: 109, width: 320, height: 90 }
}
/** `graphicBox` of it: snapped outward to even on every side, then two more columns on the right and rows at the bottom (the exit geq's w − 2 / h − 2). */
const P1_BOX_PX: Record<P1Shape, Rect> = {
  portrait: { x: 70, y: 192, width: 184, height: 164 },
  landscape: { x: 126, y: 108, width: 324, height: 94 }
}
/** `beatFrame(1.0 + SETTLE_S) + 1` at 30 fps: frames 0..45 drawn, 45 the first settled one. */
const P1_MOVING = 46
/** The beats' frames: 0.5 s and 1.0 s at 30 fps. */
const P1_ARRIVALS = [15, 30]
/** The exit's first key (opacity 1), `P1_FRAMES − round(EXIT_S × 30)`; its last (0) on the clip's last frame. */
const P1_EXIT = 51

/** A pixel matches within 5 levels per channel (`toBeLessThan(6)`), as moment.int reads H.264. */
const P1_LEVELS = 6
/**
 * Pixels within this many of an edge (the place rect's, or the shot's where
 * 16:9 pillarboxes it) are left out of the inside and outside readings: H.264
 * at the plan's CRF 20 smears a sharp edge across its transform blocks.
 * Measured on the Mac's 4.4 build (2026-11-03), the worst inside reading of
 * the 9:16 box export against each frame's grey, by margin: 8 levels at 8 px,
 * 5 from 9 to 14, 3 at 16, 2 at 18; at 16:9, 2 from 9. Outside, against the
 * shot's own export, 14 at 7 px and 3 at 8. 10 left the 9:16 reading at 5 of
 * the 5 allowed, and a change that leaves the box's inside alone but moves
 * x264's choices (the boxAllowed-false and geq-interpolation probes) read 6
 * and failed. So 16: 3 levels of headroom on the 5. The edges themselves are
 * read in luma (P1_EDGE_PX), so the wider margin loses no placement check.
 */
const P1_MARGIN = 16
/**
 * Where the red shot shows in the export: the whole 9:16 frame; at 16:9 the
 * plan's contain fit, 202 wide (360 × 360/640, even) from x 218, black
 * either side (read off the base export, 2026-11-03).
 */
const P1_SHOT_RECT: Record<P1Shape, Rect> = {
  portrait: { x: 0, y: 0, width: 360, height: 640 },
  landscape: { x: 218, y: 0, width: 202, height: 360 }
}
/** The grey's first and last columns and rows within this many pixels of the place rect's edges, in luma. */
const P1_EDGE_PX = 1
/** An edge is read on a frame only where the two sides' luma differ by this much (a grey near the base's luma has no edge to find). */
const P1_EDGE_CONTRAST = 40

const p1Grey = (i: number): number => 20 + 15 * (i % 12)

/**
 * The spec's place rect in pixels of `size`, each edge rounded: phase 1's box
 * placed by hand, or for `place.auto` (phase 2) the chosen third's content
 * rect of §6.2's layout (`contentRect`, the rect every drawer is built to).
 */
function placeRect(spec: GraphicSpec, size: { width: number; height: number }): Rect {
  if (spec.place.auto) {
    const c = contentRect(spec.place, size)
    const x0 = Math.round(c.x)
    const y0 = Math.round(c.y)
    return { x: x0, y: y0, width: Math.round(c.x + c.width) - x0, height: Math.round(c.y + c.height) - y0 }
  }
  const b = spec.place.box
  const x0 = Math.round(b.x * size.width)
  const y0 = Math.round(b.y * size.height)
  return { x: x0, y: y0, width: Math.round((b.x + b.width) * size.width) - x0, height: Math.round((b.y + b.height) * size.height) - y0 }
}

/** The place rect as one shape item: what `graphicBox` reads for the box route's box (its bounds only; nothing paints it). */
const placeDrawer: Drawer = (spec, _style, _clock, size) => ({
  items: [{ kind: 'shape', id: 'place', opacity: 1, shape: 'rect', box: placeRect(spec, size), fill: '#ffffff' }]
})
const NO_TEXT: TextMeasure = () => ({ width: 0, ascent: 0, descent: 0 })

/** An RGBA PNG by hand, filter 0 on every row: nothing between the fake and the file decides what is in it. */
function rgbaPng(width: number, height: number, rgba: Buffer): Buffer {
  const row = 1 + width * 4
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) rgba.copy(raw, y * row + 1, y * width * 4, (y + 1) * width * 4)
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

type P1Route = 'box' | 'canvas' | 'null'

/** What the export asked the fake for, and what it wrote. */
interface P1Ask {
  key: string
  width: number
  height: number
  frames: number
  fps: number
  boxAllowed: boolean
  box: Rect | null
  seq: string
}

function p1Bakers(route: P1Route, dir: string, asks: P1Ask[]): Bakers {
  const none = (what: string) => async (): Promise<never> => {
    throw new Error(`the phase 1 project has no ${what}`)
  }
  return {
    moment: none('moment'),
    text: none('text'),
    textSequence: async () => null,
    solid: none('colour card'),
    title: none('title'),
    paper: none('paper'),
    carousel: none('carousel'),
    graphic: async (spec, style, key, width, height, frames, fps, targetsAt, boxAllowed) => {
      const ask: P1Ask = { key, width, height, frames, fps, boxAllowed, box: null, seq: '' }
      asks.push(ask)
      // A bake that could not draw: the export must drop the clip, never read the edit's empty asset.
      if (route === 'null') return null
      const size = { width, height }
      const moving = graphicMovingFrames(spec, style, fps, frames)
      const box = route === 'box' && boxAllowed ? graphicBox(spec, style, fps, frames, size, NO_TEXT, targetsAt, placeDrawer) : null
      if (route === 'box' && boxAllowed && !box) return null
      const region = box ?? { x: 0, y: 0, width, height }
      const place = placeRect(spec, size)
      const arrivals = new Set(spec.beats.map((b) => beatFrame(b, fps)))
      const seq = join(dir, `${key}.seq`)
      await mkdir(seq, { recursive: true })
      for (let i = 0; i < moving; i++) {
        const level = arrivals.has(i) ? 255 : p1Grey(i)
        const rgba = Buffer.alloc(region.width * region.height * 4)
        for (let y = Math.max(place.y, region.y); y < Math.min(place.y + place.height, region.y + region.height); y++) {
          for (let x = Math.max(place.x, region.x); x < Math.min(place.x + place.width, region.x + region.width); x++) {
            const at = ((y - region.y) * region.width + (x - region.x)) * 4
            rgba[at] = level
            rgba[at + 1] = level
            rgba[at + 2] = level
            rgba[at + 3] = 255
          }
        }
        await writeFile(join(seq, `${String(i).padStart(5, '0')}.png`), rgbaPng(region.width, region.height, rgba))
      }
      ask.box = box
      ask.seq = seq
      const pattern = join(seq, '%05d.png')
      return box ? { pattern, frames: moving, box } : { pattern, frames: moving }
    }
  }
}

/** The red shot on V1; with `graphic`, the graphic clip on V2 as the store adds one (the drawn asset, empty; the exit's keys). */
function p1Project(shot: string, graphic: boolean): Project {
  const empty = emptyProject('graphic-phase-1')
  const red: MediaAsset = {
    id: 'red', path: shot, name: 'red.mp4', kind: 'video', durationFrames: P1_SHOT_FRAMES, ...P1_SHOT, fps: FPS, hasVideo: true, hasAudio: false, size: 1
  }
  const drawn = drawnGraphicAsset('g', P1_SHOT.width, P1_SHOT.height, Math.max(P1_FRAMES, FPS * 10), 'counter — graphic')
  const clip = (over: Partial<Clip> & Pick<Clip, 'id' | 'assetId' | 'trackId' | 'start' | 'duration'>): Clip => ({
    inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
  })
  return {
    ...empty,
    settings: { ...empty.settings, ...P1_SHOT, fps: FPS },
    captions: { enabled: false, styleId: empty.captions.styleId },
    assets: graphic ? [red, drawn] : [red],
    clips: [
      clip({ id: 'red', assetId: 'red', trackId: 'v1', start: 0, duration: P1_SHOT_FRAMES }),
      ...(graphic
        ? [clip({ id: 'g', assetId: drawn.id, trackId: 'v2', start: P1_START, duration: P1_FRAMES, graphic: P1_SPEC, keyframes: graphicExitKeys(P1_FRAMES, FPS) })]
        : [])
    ]
  }
}

/** The one export id p1Export bakes under; `g` is p1Project's second clip, so its key is `e-<id>-1` (render/exportId.ts). */
const P1_EXPORT_ID = '0123456789ab'
const P1_KEY = exportKey(P1_EXPORT_ID, 1)

interface P1Export {
  file: string
  /** The plan's argv, as the export ran it. */
  args: string[]
  asks: P1Ask[]
  /** What `onError` heard, as "<clip>: <message>". */
  notes: string[]
  baked: Project
  /** PNGs in the fake's sequence folder. */
  pngs: number
}

/** One export of `project` at `shape`, the fake on `route`, into `<dir>/<name>/`. */
async function p1Export(dir: string, name: string, project: Project, shape: P1Shape, route: P1Route): Promise<P1Export> {
  const out = join(dir, name)
  await mkdir(out, { recursive: true })
  const asks: P1Ask[] = []
  const notes: string[] = []
  const canvas = P1_SHAPES[shape]
  const baked = await bakeForExport(project, canvas, p1Bakers(route, out, asks), (clip, err) => {
    notes.push(`${clip.id}: ${err instanceof Error ? err.message : String(err)}`)
  }, P1_EXPORT_ID)
  const file = join(out, 'export.mp4')
  const plan = buildRenderPlan({ project: baked, outputPath: file, canvas })
  await writeFile(join(out, 'graph.txt'), plan.args.join(' ').replace(/;/g, ';\n'), 'utf8')
  await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
  const pngs = asks[0]?.seq ? (await readdir(asks[0].seq)).filter((f) => /^\d{5}\.png$/.test(f)).length : 0
  return { file, args: plan.args, asks, notes, baked, pngs }
}

/**
 * The plan's own filtered frames, before the encoder, as yuv420p: its argv up
 * to the outputs, then `[vout]` to raw video and `[aout]` to nowhere (the
 * graph's anullsrc must be consumed, and bounded). The encoder is left out
 * because one frame's difference moves x264's decisions on its neighbours:
 * two routes that differ by a column differ in the export's framemd5 frames
 * before it (measured: frame 14, the frame before the clip).
 */
async function planFrames(args: string[], size: { width: number; height: number }): Promise<Buffer[]> {
  const maps = args.flatMap((a, i) => (a === '-map' ? [i] : []))
  if (maps.length !== 2 || args[maps[0] + 1] !== '[vout]' || args[maps[1] + 1] !== '[aout]') throw new Error(`the plan's outputs are not [vout] and [aout]: ${args.join(' ')}`)
  const { stdout } = await run(
    FFMPEG,
    [
      ...args.slice(0, maps[0]),
      '-map', '[vout]', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', 'pipe:1',
      '-map', '[aout]', '-t', String(P1_SHOT_FRAMES / FPS), '-f', 'null', '-'
    ],
    { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 }
  )
  const all = stdout as unknown as Buffer
  const bytes = size.width * size.height * 1.5
  if (all.length === 0 || all.length % bytes !== 0) throw new Error(`${all.length} bytes of yuv420p is not a whole number of ${size.width}×${size.height} frames`)
  return Array.from({ length: all.length / bytes }, (_, i) => all.subarray(i * bytes, (i + 1) * bytes))
}

/** Where two yuv420p frames differ: each differing sample as frame pixels (a chroma sample as the 2×2 it covers), by plane. */
function differingPixels(a: Buffer, b: Buffer, size: { width: number; height: number }): { plane: 'Y' | 'U' | 'V'; x: number; y: number }[] {
  const out: { plane: 'Y' | 'U' | 'V'; x: number; y: number }[] = []
  const luma = size.width * size.height
  const cw = size.width / 2
  for (let k = 0; k < a.length; k++) {
    if (a[k] === b[k]) continue
    if (k < luma) out.push({ plane: 'Y', x: k % size.width, y: Math.floor(k / size.width) })
    else {
      const c = (k - luma) % (luma / 4)
      out.push({ plane: k < luma * 1.25 ? 'U' : 'V', x: 2 * (c % cw), y: 2 * Math.floor(c / cw) })
    }
  }
  return out
}

/** The file's video as framemd5 lines, the header's comments left out. */
async function framemd5(file: string): Promise<string[]> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'framemd5', 'pipe:1'], {
    maxBuffer: 64 * 1024 * 1024
  })
  return String(stdout).split(/\r?\n/).filter((l) => l !== '' && !l.startsWith('#'))
}

const pixelOf = (frame: Buffer, width: number, x: number, y: number): [number, number, number] => {
  const at = (y * width + x) * 3
  return [frame[at], frame[at + 1], frame[at + 2]]
}
const furthest = (px: readonly number[], want: readonly number[]): number => Math.max(...px.map((c, k) => Math.abs(c - want[k])))
const RED = [255, 0, 0] as const

const BLACK = [0, 0, 0] as const

/** Whether (x, y) is at least `m` pixels inside `r` (m 0: inside it). */
const deepIn = (r: Rect, x: number, y: number, m: number): boolean => x >= r.x + m && x < r.x + r.width - m && y >= r.y + m && y < r.y + r.height - m
/** Whether (x, y) is at least `m` pixels clear of `r`. */
const clearOf = (r: Rect, x: number, y: number, m: number): boolean => x < r.x - m || x >= r.x + r.width + m || y < r.y - m || y >= r.y + r.height + m

/**
 * Per pixel of a shape's frame, what the readings make of it: `inside` the
 * place rect by P1_MARGIN or `outside` it by P1_MARGIN (else neither), and
 * what the base shows there, red or black, when it is P1_MARGIN from the
 * shot's edge (else null: the pillarbox's edge is H.264's to smear).
 */
interface PixelZones {
  inside: Uint8Array
  outside: Uint8Array
  under: (typeof RED | typeof BLACK | null)[]
}
function zonesOf(shape: P1Shape): PixelZones {
  const size = P1_SHAPES[shape]
  const place = P1_PLACE_PX[shape]
  const shot = P1_SHOT_RECT[shape]
  const n = size.width * size.height
  const zones: PixelZones = { inside: new Uint8Array(n), outside: new Uint8Array(n), under: new Array(n).fill(null) }
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const k = y * size.width + x
      zones.inside[k] = deepIn(place, x, y, P1_MARGIN) ? 1 : 0
      zones.outside[k] = clearOf(place, x, y, P1_MARGIN) ? 1 : 0
      zones.under[k] = deepIn(shot, x, y, P1_MARGIN) ? RED : clearOf(shot, x, y, P1_MARGIN) ? BLACK : null
    }
  }
  return zones
}

/**
 * One frame's reading: the largest channel distance from `want` over the
 * inside pixels (from the base's colour when `want` is null), and from the
 * base's colour over the outside ones; and the mean distance from the base's
 * colour over the inside, which the exit's fall drives to 0.
 */
function regionReading(frame: Buffer, zones: PixelZones, want: number | null): { inside: number; outside: number; insideMean: number } {
  let worstIn = 0
  let worstOut = 0
  let sumIn = 0
  let nIn = 0
  for (let k = 0; k < zones.inside.length; k++) {
    const under = zones.under[k]
    const at = k * 3
    if (zones.inside[k]) {
      for (let c = 0; c < 3; c++) {
        if (want !== null) worstIn = Math.max(worstIn, Math.abs(frame[at + c] - want))
        else if (under) worstIn = Math.max(worstIn, Math.abs(frame[at + c] - under[c]))
        if (under) {
          sumIn += Math.abs(frame[at + c] - under[c])
          nIn++
        }
      }
    } else if (zones.outside[k] && under) {
      for (let c = 0; c < 3; c++) worstOut = Math.max(worstOut, Math.abs(frame[at + c] - under[c]))
    }
  }
  return { inside: worstIn, outside: worstOut, insideMean: sumIn / Math.max(1, nIn) }
}

type EdgeName = 'left' | 'right' | 'top' | 'bottom'
/**
 * The grey's edges on one frame, in luma, along the place rect's middle row
 * and middle column: each the first pixel, coming from outside, past the
 * midpoint of the two sides' luma (read P1_MARGIN + 2 px either side of the
 * edge). An edge whose two sides differ by less than P1_EDGE_CONTRAST is not
 * read (null).
 */
function edgesOf(luma: Buffer, size: { width: number; height: number }, place: Rect): Record<EdgeName, number | null> {
  const at = (x: number, y: number): number => luma[y * size.width + x]
  const off = P1_MARGIN + 2
  const row = place.y + Math.floor(place.height / 2)
  const col = place.x + Math.floor(place.width / 2)
  /** Walking `from` towards `to` (inside), the first index whose luma is on the inside's side of the midpoint. */
  const cross = (read: (k: number) => number, from: number, to: number): number | null => {
    const outside = read(from)
    const inside = read(to)
    if (Math.abs(inside - outside) < P1_EDGE_CONTRAST) return null
    const mid = (inside + outside) / 2
    const step = to > from ? 1 : -1
    for (let k = from; k !== to + step; k += step) if ((read(k) - mid) * (inside - outside) > 0) return k
    return null
  }
  return {
    left: cross((x) => at(x, row), place.x - off, place.x + off),
    right: cross((x) => at(x, row), place.x + place.width - 1 + off, place.x + place.width - 1 - off),
    top: cross((y) => at(col, y), place.y - off, place.y + off),
    bottom: cross((y) => at(col, y), place.y + place.height - 1 + off, place.y + place.height - 1 - off)
  }
}

/** Where each edge should be read: the place rect's first and last column and row. */
const edgeWant = (place: Rect): Record<EdgeName, number> => ({
  left: place.x,
  right: place.x + place.width - 1,
  top: place.y,
  bottom: place.y + place.height - 1
})

/** The frames saved to look at, each taken at (f − 0.25)/fps: before, the first, each arrival and the frame before it, the last moving, a held one, mid-exit, the clip's last, and after. */
const P1_SAVED = [P1_START - 1, P1_START, ...P1_ARRIVALS.flatMap((a) => [P1_START + a - 1, P1_START + a]), P1_START + P1_MOVING - 1, P1_START + P1_MOVING + 2, P1_START + 55, P1_START + P1_FRAMES - 1, P1_START + P1_FRAMES]

describe('phase 1: a graphic through bakeForExport, the plan and the bundled ffmpeg (docs/CLIPS.md §6.11, §6.3)', () => {
  let dir = ''
  const base = {} as Record<P1Shape, P1Export>
  const boxed = {} as Record<P1Shape, P1Export>
  const canvased = {} as Record<P1Shape, P1Export>
  const zones = {} as Record<P1Shape, PixelZones>
  const rgb = {} as Record<P1Shape, Buffer[]>
  const canvasRgb = {} as Record<P1Shape, Buffer[]>
  const baseRgb = {} as Record<P1Shape, Buffer[]>
  const luma = {} as Record<P1Shape, { box: Buffer[]; canvas: Buffer[] }>
  const md5 = {} as Record<P1Shape, { base: string[]; box: string[]; canvas: string[] }>
  const lines: string[] = []

  beforeAll(async () => {
    dir = join(root, 'phase1')
    await mkdir(dir, { recursive: true })
    const shot = await makeColour(join(dir, 'red.mp4'), 'red', P1_SHOT, P1_SHOT_FRAMES / FPS, FPS)
    for (const shape of P1_SHAPE_NAMES) {
      const size = P1_SHAPES[shape]
      zones[shape] = zonesOf(shape)
      base[shape] = await p1Export(dir, `${shape}-base`, p1Project(shot, false), shape, 'box')
      boxed[shape] = await p1Export(dir, `${shape}-box`, p1Project(shot, true), shape, 'box')
      canvased[shape] = await p1Export(dir, `${shape}-canvas`, p1Project(shot, true), shape, 'canvas')
      rgb[shape] = await lumaFrames(boxed[shape].file, size, 'rgb24')
      canvasRgb[shape] = await lumaFrames(canvased[shape].file, size, 'rgb24')
      baseRgb[shape] = await lumaFrames(base[shape].file, size, 'rgb24')
      luma[shape] = { box: await lumaFrames(boxed[shape].file, size, 'gray'), canvas: await lumaFrames(canvased[shape].file, size, 'gray') }
      md5[shape] = { base: await framemd5(base[shape].file), box: await framemd5(boxed[shape].file), canvas: await framemd5(canvased[shape].file) }
      const saved = join(dir, `${shape}-box`, 'frames')
      await mkdir(saved, { recursive: true })
      for (const f of P1_SAVED) await saveFrame(boxed[shape].file, (f - 0.25) / FPS, join(saved, `f${String(f).padStart(3, '0')}.png`))
    }
  }, 600_000)

  it('moves for the frames the code says, hand-derived: 46 moving, arrivals on 15 and 30, the exit from 51', () => {
    expect(graphicMovingFrames(P1_SPEC, CLEAN_GRAPHIC_STYLE, FPS, P1_FRAMES)).toBe(P1_MOVING)
    expect(P1_SPEC.beats.map((b) => beatFrame(b, FPS))).toEqual(P1_ARRIVALS)
    expect(graphicExitKeys(P1_FRAMES, FPS).opacity).toEqual([
      { frame: P1_EXIT, value: 1, ease: 'smooth' },
      { frame: P1_FRAMES - 1, value: 0 }
    ])
    expect(P1_EXIT).toBe(P1_FRAMES - Math.round(EXIT_S * FPS))
    for (const shape of P1_SHAPE_NAMES) expect(placeRect(P1_SPEC, P1_SHAPES[shape]), shape).toEqual(P1_PLACE_PX[shape])
  })

  it('bakes at the export’s shape, the moving frames only, and the box route’s asset carries the box', () => {
    for (const shape of P1_SHAPE_NAMES) {
      const size = P1_SHAPES[shape]
      for (const [route, e] of [['box', boxed[shape]], ['canvas', canvased[shape]]] as const) {
        expect(e.notes, `${shape} ${route}: onError`).toEqual([])
        expect(e.asks.map(({ key, width, height, frames, fps, boxAllowed }) => ({ key, width, height, frames, fps, boxAllowed })), `${shape} ${route}: what the export asked for`).toEqual([
          { key: P1_KEY, ...size, frames: P1_FRAMES, fps: FPS, boxAllowed: true }
        ])
        expect(e.pngs, `${shape} ${route}: PNGs written, against graphicMovingFrames`).toBe(graphicMovingFrames(P1_SPEC, CLEAN_GRAPHIC_STYLE, FPS, P1_FRAMES))
        expect(e.pngs, `${shape} ${route}: PNGs written, hand-derived`).toBe(P1_MOVING)
      }
      const asset = boxed[shape].baked.assets.find((a) => a.id === 'graphic-asset-g')!
      expect(boxed[shape].asks[0].box, `${shape}: graphicBox`).toEqual(P1_BOX_PX[shape])
      expect(asset.frames, `${shape}: the box route's asset`).toEqual({ pattern: join(boxed[shape].asks[0].seq, '%05d.png'), count: P1_MOVING, box: P1_BOX_PX[shape] })
      expect({ width: asset.width, height: asset.height }, `${shape}: the box route's asset is the box's size`).toEqual({ width: P1_BOX_PX[shape].width, height: P1_BOX_PX[shape].height })
      const whole = canvased[shape].baked.assets.find((a) => a.id === 'graphic-asset-g')!
      expect(whole.frames?.box, `${shape}: the canvas route's asset has no box`).toBeUndefined()
      expect({ width: whole.width, height: whole.height }, `${shape}: the canvas route's asset is the canvas's size`).toEqual(size)
      lines.push(`- ${shape}: ${boxed[shape].pngs} PNGs written by each route (graphicMovingFrames ${P1_MOVING}); the box route's box ${JSON.stringify(boxed[shape].asks[0].box)} for the spec's ${JSON.stringify(P1_PLACE_PX[shape])}`)
    }
  })

  it('reads the base: the red shot where the plan fits it, black beside it at 16:9, on every frame', () => {
    for (const shape of P1_SHAPE_NAMES) {
      expect(baseRgb[shape].length, `${shape}: base frames`).toBe(P1_SHOT_FRAMES)
      let worst = 0
      for (const [f, frame] of baseRgb[shape].entries()) {
        // Against the base's colour everywhere it has one, the box's place included: nothing is drawn there.
        const r = regionReading(frame, zones[shape], null)
        worst = Math.max(worst, r.inside, r.outside)
        expect(Math.max(r.inside, r.outside), `${shape} base frame ${f}`).toBeLessThan(P1_LEVELS)
      }
      lines.push(`- ${shape} base (the shot alone): within ${worst} levels of red in the shot and black beside it, ${P1_MARGIN} px clear of its edges, on all ${P1_SHOT_FRAMES} frames`)
    }
  })

  it('reads every frame by both routes: red before, grey(i) on each moving frame, white arrivals, the hold, the fall to red, red after, the base outside the box', () => {
    for (const [shape, route] of P1_SHAPE_NAMES.flatMap((n) => [[n, 'box'], [n, 'canvas']] as const)) {
      const size = P1_SHAPES[shape]
      const place = P1_PLACE_PX[shape]
      const frames = route === 'box' ? rgb[shape] : canvasRgb[shape]
      const at = `${shape} ${route}`
      expect(frames.length, `${at}: frames`).toBe(P1_SHOT_FRAMES)
      const cx = place.x + Math.floor(place.width / 2)
      const cy = place.y + Math.floor(place.height / 2)

      const readings: { f: number; want: string; inside: number; outside: number; insideMean: number }[] = []
      for (let f = 0; f < P1_SHOT_FRAMES; f++) {
        const i = f - P1_START
        const level = i < 0 || i >= P1_FRAMES ? null : i < P1_MOVING ? (P1_ARRIVALS.includes(i) ? 255 : p1Grey(i)) : i <= P1_EXIT ? p1Grey(P1_MOVING - 1) : null
        const exiting = i > P1_EXIT && i < P1_FRAMES
        const r = regionReading(frames[f], zones[shape], level)
        readings.push({ f, want: exiting ? 'exit' : level === null ? 'base' : String(level), ...r })
        // Outside the box the base shows on every frame.
        expect(r.outside, `${at} frame ${f}: outside the box against the base`).toBeLessThan(P1_LEVELS)
        // Before and after the clip the base inside the box too; each moving frame its grey or white; the hold the last moving frame's grey.
        if (!exiting) expect(r.inside, `${at} frame ${f} (clip frame ${i}): inside the box, want ${level ?? 'the base'}`).toBeLessThan(P1_LEVELS)
      }
      // Red in the box's middle the frame before the clip and the frame after it.
      expect(furthest(pixelOf(frames[P1_START - 1], size.width, cx, cy), RED), `${at}: the frame before the clip`).toBeLessThan(P1_LEVELS)
      expect(furthest(pixelOf(frames[P1_START + P1_FRAMES], size.width, cx, cy), RED), `${at}: the frame after the clip`).toBeLessThan(P1_LEVELS)
      // Each arrival white over the whole inside (the loop above read it against 255), and the frame before it not, read over the inside too.
      for (const a of P1_ARRIVALS) {
        expect(regionReading(frames[P1_START + a], zones[shape], 255).inside, `${at}: arrival ${a} white`).toBeLessThan(P1_LEVELS)
        expect(furthest(pixelOf(frames[P1_START + a], size.width, cx, cy), [255, 255, 255]), `${at}: arrival ${a} white in the middle`).toBeLessThan(P1_LEVELS)
        const before = regionReading(frames[P1_START + a - 1], zones[shape], 255)
        expect(before.inside, `${at}: the frame before arrival ${a} is not white`).toBeGreaterThanOrEqual(P1_LEVELS)
        expect(regionReading(frames[P1_START + a - 1], zones[shape], p1Grey(a - 1)).inside, `${at}: the frame before arrival ${a} is grey(${a - 1})`).toBeLessThan(P1_LEVELS)
      }
      // The exit: from the held grey at its first key, the box falls to the base every frame, and is the base on the clip's last frame (opacity 0).
      const exit = readings.slice(P1_START + P1_EXIT, P1_START + P1_FRAMES)
      expect(exit).toHaveLength(P1_FRAMES - P1_EXIT)
      expect(exit[0].insideMean, `${at}: the exit starts from the held grey, not the base`).toBeGreaterThan(20)
      exit.slice(1).forEach((r, k) => {
        expect(r.insideMean, `${at} exit frame ${r.f}: mean distance from the base ${r.insideMean.toFixed(2)} after ${exit[k].insideMean.toFixed(2)}`).toBeLessThan(exit[k].insideMean)
      })
      const last = regionReading(frames[P1_START + P1_FRAMES - 1], zones[shape], null)
      expect(last.inside, `${at}: the clip's last frame, opacity 0, against the base`).toBeLessThan(P1_LEVELS)
      lines.push(
        `- ${shape} ${size.width}×${size.height}, ${route} route: inside the box within ${Math.max(...readings.filter((r) => r.want !== 'exit').map((r) => r.inside))} levels of what each frame wants ` +
          `(the base before and after, grey(i) or white while moving, grey(${P1_MOVING - 1}) held to clip frame ${P1_EXIT}), outside it within ${Math.max(...readings.map((r) => r.outside))} of the base on all ${P1_SHOT_FRAMES} frames; ` +
          `the exit's mean distance from the base, frames ${P1_START + P1_EXIT}–${P1_START + P1_FRAMES - 1}: ${exit.map((r) => r.insideMean.toFixed(1)).join(', ')}`
      )
    }
  })

  it('samples a frame at (f − 0.25)/fps as decoding every frame in order gives it', async () => {
    for (const shape of P1_SHAPE_NAMES) {
      const size = P1_SHAPES[shape]
      for (const f of P1_SAVED) {
        const png = join(dir, `${shape}-box`, 'frames', `f${String(f).padStart(3, '0')}.png`)
        expect(difference(await rgbOf(png, size.width, size.height), rgb[shape][f]), `${shape}: ${png} against decoded frame ${f}`).toEqual({ mean: 0, pixels: 0 })
      }
    }
  })

  it('(box) puts the grey’s first and last columns and rows within 1 px of the box the spec gave, at both shapes and by both routes, in luma', () => {
    for (const shape of P1_SHAPE_NAMES) {
      const size = P1_SHAPES[shape]
      const place = P1_PLACE_PX[shape]
      const want = edgeWant(place)
      for (const route of ['box', 'canvas'] as const) {
        const read = {} as Record<EdgeName, { frames: number; offsets: Set<number> }>
        for (const name of Object.keys(want) as EdgeName[]) read[name] = { frames: 0, offsets: new Set() }
        // Every frame the graphic is whole: moving and held, to the exit's first key.
        for (let i = 0; i <= P1_EXIT; i++) {
          const edges = edgesOf(luma[shape][route][P1_START + i], size, place)
          for (const name of Object.keys(edges) as EdgeName[]) {
            const at = edges[name]
            if (at === null) continue
            read[name].frames++
            read[name].offsets.add(at - want[name])
            expect(Math.abs(at - want[name]), `${shape} ${route} clip frame ${i}: the ${name} edge at ${at}, the spec's at ${want[name]}`).toBeLessThanOrEqual(P1_EDGE_PX)
          }
        }
        // Read, not skipped: every edge on both arrivals at least, where white meets the base.
        for (const name of Object.keys(read) as EdgeName[]) expect(read[name].frames, `${shape} ${route}: frames the ${name} edge was read on`).toBeGreaterThanOrEqual(P1_ARRIVALS.length)
        const said = (Object.keys(read) as EdgeName[]).map((n) => `${n} on ${read[n].frames} frames, offset ${[...read[n].offsets].sort((a, b) => a - b).join('/')} px`).join('; ')
        lines.push(`- ${shape} ${route} route, the grey's edges in luma against the spec's ${JSON.stringify(place)}: ${said}`)
      }
    }
  })

  /*
   * The plan's claim: the box route and the canvas route are framemd5-equal.
   * f8d74ee measured them NOT equal, by the exit's `geq` (plan.ts, the opacity
   * keys' `geq=r='r(X,Y)'…:a='alpha(X,Y)*…'`): its `getpix` samples bilinearly
   * with x clamped to w − 2 and y to h − 2 (libavfilter/vf_geq.c:91-92 at
   * f22fcd4, the Windows build's 2018 master, which has no `interpolation`
   * option; the Mac's 4.4 build the same, an 8×6 RGBA probe), so the
   * stream's last column is a copy of the one before it and its last row of
   * the row above. With the box ending one past the ink's odd edge, that drew
   * the grey a pixel wider and taller on the box route: 39,893 plan-frame
   * samples at 9:16 and 36,066 at 16:9, all in the box's last column and row,
   * and the exports' framemd5 apart on 60 and 105 of 105 frames (one column
   * moves x264's choices on other frames: frame 14, before the clip,
   * differed). `graphicBox` now keeps two transparent columns and rows past
   * the ink on the far sides, so what geq copies is transparent. Read on the
   * plan's own frames before the encoder (where a difference is) and on the
   * exports' framemd5 (the plan's bar).
   */
  it('(box) exports the same frames by the box route and by the canvas route: the plan’s frames equal before the encoder, the exports framemd5-equal', async () => {
    for (const shape of P1_SHAPE_NAMES) {
      const size = P1_SHAPES[shape]
      const [byBox, byCanvas] = [await planFrames(boxed[shape].args, size), await planFrames(canvased[shape].args, size)]
      expect(byBox.length, `${shape}: the plan's frames`).toBe(P1_SHOT_FRAMES)
      expect(byCanvas.length, `${shape}: the plan's frames, canvas route`).toBe(P1_SHOT_FRAMES)
      let differing = 0
      let frames = 0
      const planes = new Set<string>()
      for (let f = 0; f < P1_SHOT_FRAMES; f++) {
        const where = differingPixels(byBox[f], byCanvas[f], size)
        if (where.length > 0) frames++
        differing += where.length
        for (const p of where) planes.add(p.plane)
      }
      const md5Differ = md5[shape].box.filter((l, f) => l !== md5[shape].canvas[f]).length
      lines.push(
        `- ${shape}: box route against canvas route, the plan's frames before the encoder: ${differing === 0 ? 'equal on every frame' : `${differing} samples differ over ${frames} frames (planes ${[...planes].join(', ')})`}; ` +
          `the exports' framemd5 ${md5Differ === 0 ? 'equal' : `differ on ${md5Differ} of ${md5[shape].box.length} frames`}`
      )
      for (let f = 0; f < P1_SHOT_FRAMES; f++) {
        const where = differingPixels(byBox[f], byCanvas[f], size)
        expect(where.slice(0, 8), `${shape} frame ${f}: the routes' plan frames differ (${where.length} samples)`).toEqual([])
      }
      expect(md5[shape].box.length, `${shape}: framemd5 lines`).toBe(P1_SHOT_FRAMES)
      expect(md5[shape].canvas, `${shape}: the exports' framemd5`).toEqual(md5[shape].box)
    }
  })

  it('drops a graphic whose bake answers null, with a note, and the export is the base’s frame for frame', async () => {
    for (const shape of P1_SHAPE_NAMES) {
      const e = await p1Export(dir, `${shape}-null`, p1Project(join(dir, 'red.mp4'), true), shape, 'null')
      expect(e.notes, `${shape}: onError`).toEqual(['g: the graphic could not be drawn'])
      expect(e.asks.map((a) => a.key), `${shape}: asked once`).toEqual([P1_KEY])
      expect(e.baked.clips.map((c) => c.id), `${shape}: the clip is dropped`).toEqual(['red'])
      const nulled = await framemd5(e.file)
      expect(nulled, `${shape}: the null bake's export against the base's`).toEqual(md5[shape].base)
      lines.push(`- ${shape}: a null bake — note "${e.notes.join('; ')}", clips exported: ${e.baked.clips.map((c) => c.id).join(', ')}; framemd5-equal to the base over ${nulled.length} frames`)
    }
  }, 300_000)

  it('writes the README', async () => {
    await writeNote(dir, [
      '# graphic, phase 1: a graphic through the export (docs/CLIPS.md §6.11 "The render check", §6.3)',
      '',
      `A red ${P1_SHOT.width}×${P1_SHOT.height} shot (red.mp4, ${P1_SHOT_FRAMES} frames at ${FPS} fps) on V1; a graphic clip on V2 from frame ${P1_START} for ${P1_FRAMES} frames,`,
      `its spec placed by hand at ${JSON.stringify(P1_PLACE)} with beats at ${P1_SPEC.beats.join(' and ')} s, its exit the opacity keys of graphicExitKeys.`,
      'Exported through bakeForExport, buildRenderPlan and the bundled ffmpeg at 9:16 (360×640) and 16:9 (640×360), with a fake Bakers.graphic:',
      `moving frame i (${P1_MOVING} of them, graphicMovingFrames) fills the place rect with grey 20 + 15·(i mod 12), white on an arrival frame`,
      `(${P1_ARRIVALS.join(' and ')}), transparent outside; the render holds the last with tpad and fades it from clip frame ${P1_EXIT}.`,
      'The box route cuts the frames to graphicBox\'s box (snapped outward to even, two more columns and rows on the far sides for the exit geq) and hands the box to the plan; the canvas route writes them at the canvas.',
      `Readings ${P1_MARGIN} px clear of every edge, within ${P1_LEVELS - 1} levels; the edges themselves in luma, within ${P1_EDGE_PX} px.`,
      '',
      '<shape>-box/     the box route: export.mp4, graph.txt, g-export.seq/ (the PNGs), frames/fNNN.png (frame NNN, taken at (f − 0.25)/fps)',
      '<shape>-canvas/  the canvas route, read against the box route',
      '<shape>-base/    the shot alone, no graphic: what "the base" means below',
      '<shape>-null/    the graphic\'s bake answering null: dropped with a note, framemd5-equal to the base',
      '',
      ...lines
    ])
  })
})

/* ------------------------------------------------- phase 1: M19's read */

/*
 * M19 (docs/CLIPS.md §6.15): how much of a thin stroke's colour survives the
 * plan's 4:2:0 overlay. The PNGs are the app's (the harness's `strokes`
 * option bakes them through `bakeGraphicSequence` and prints the folder); the
 * overlay and the read are here, through the bundled ffmpeg.
 *
 * The overlay is the render plan's own: `buildRenderPlan` over a flat colour
 * clip on V1 and the folder's sequence on V2 as the export's bake leaves a
 * graphic's asset (`frames: { pattern, count }`, the opacity exit's keys from
 * `graphicExitKeys`), its filter graph run as it is, only its outputs swapped
 * for the raw 4:2:0 frames: `format=yuva420p` on the sequence, the exit's
 * `geq` (a round trip through RGB), `overlay=…:format=yuv420`, then
 * `format=yuv420p`. The reference is the same PNG over the same frame with no
 * subsampling and no `geq`: `format=yuva444p`, `overlay=…:format=yuv444`, one
 * swscale matrix on both sides. So what differs is the plan's whole chain: the
 * 4:2:0, and the exit `geq`'s RGB round trip, which is a second chroma
 * subsample (0954b3d's probe without it: 58/51/22 levels of U against
 * 63/54/29 with it, on node-made PNGs).
 *
 * Read along each line's centre line (`strokeLines`: per scan line across it,
 * the pixels nearest its alpha-weighted middle, 4 px clear of each end): the overlay's U
 * and V at each pixel (the 4:2:0 sample it is stored with) against the
 * reference's. The bar (M19, proposal) is 8 levels; this measures and prints,
 * it sets nothing: STROKE_MIN_PX is the user's to set from it. What is
 * asserted is that the read measured something, and measured it on the right
 * frame: every PNG has lines, every line a centre; away from the lines the two
 * sides' U and V agree; on every inked pixel their Y agrees (luma is full
 * resolution on both sides, so a graphic a frame late or a pixel off shows
 * there, where a flat background cannot); and the reference's U and V on the
 * crisp pixels (alpha 255) are the PNG's own, converted alone, so the
 * reference is not subsampled itself.
 */

/** The flat colours under the strokes: the render check's dark base, and the app's cream (#f2efe7). */
const M19_COLOURS: readonly { name: string; hex: string }[] = [
  { name: 'dark', hex: '0x202830' },
  { name: 'cream', hex: '0xf2efe7' }
]

/** Away from the lines, the two sides' U and V may differ by this much (rounding of one conversion against another); more, and they are not one frame. */
const BACKGROUND_LEVELS = 1
/** A 4:2:0 sample is background when no inked pixel lies within this many pixels of its 2×2 block (swscale's chroma filters reach a few pixels). */
const BACKGROUND_CLEAR = 8
/** On every inked pixel the two sides' Y may differ by this much; more, and the overlay's frame is not the PNG's, or not where it is (measured 0 on the Mac, 2026-11-03). */
const INK_LUMA_LEVELS = 2
/** On a crisp pixel (alpha 255) the reference's U and V may differ from the PNG converted alone by this much; more, and the reference is subsampled (measured 0 on the Mac, 2026-11-03). */
const REFERENCE_LEVELS = 1

/** A PNG's width and height, from its IHDR. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 24 || bytes.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** An image's pixels as straight RGBA, as ffmpeg decodes them. */
async function rgbaOf(file: string, width: number, height: number): Promise<Buffer> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024
  })
  const rgba = stdout as unknown as Buffer
  if (rgba.length !== width * height * 4) throw new Error(`${file}: ${rgba.length} bytes, not ${width}×${height} RGBA`)
  return rgba
}

/** The flat colour as a lossless 4:2:0 clip (x264 at qp 0), so the base is exactly the colour on both sides. */
async function flatClip(file: string, hex: string, size: { width: number; height: number }, frames: number): Promise<void> {
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=${hex}:size=${size.width}x${size.height}:rate=${FPS}:duration=${frames / FPS}`,
    '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', file
  ])
}

/** A project as the export hands the plan a baked graphic: the flat clip on V1, the sequence on V2 at the identity, with its exit's keys. */
function m19Project(base: string, pattern: string, count: number, size: { width: number; height: number }, duration: number): Project {
  const empty = emptyProject('m19')
  const flat: MediaAsset = { id: 'flat', path: base, name: 'flat.mp4', kind: 'video', durationFrames: duration, ...size, fps: FPS, hasVideo: true, hasAudio: false, size: 1 }
  const strokes: MediaAsset = {
    id: 'strokes', path: pattern.replace('%05d', '00000'), name: 'strokes — graphic', kind: 'image', durationFrames: duration, ...size,
    fps: null, hasVideo: true, hasAudio: false, size: 0, frames: { pattern, count }
  }
  const clip = (id: string, trackId: string, keyframes?: Clip['keyframes']): Clip => ({
    id, assetId: id, trackId, start: 0, duration, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
    ...(keyframes ? { keyframes } : {})
  })
  return {
    ...empty,
    settings: { ...empty.settings, ...size, fps: FPS },
    assets: [flat, strokes],
    clips: [clip('flat', 'v1'), clip('strokes', 'v2', graphicExitKeys(duration, FPS))]
  }
}

/**
 * The plan's arguments up to its filter graph, and the graph without its
 * audio source, its video's three steps each found once on the sequence's
 * input (`[1:v]`, the second input): the plan's own, not a copy that could
 * drift from it.
 */
function m19Graph(project: Project, size: { width: number; height: number }): { inputs: string[]; graph: string; steps: string[] } {
  const plan = buildRenderPlan({ project, outputPath: join(root, 'm19-unused.mp4'), canvas: size })
  const at = plan.args.indexOf('-filter_complex')
  if (at < 0) throw new Error('the plan has no -filter_complex')
  const segments = plan.args[at + 1].split(';')
  const audio = segments.filter((s) => s.startsWith('anullsrc'))
  const sequence = segments.filter((s) => s.startsWith('[1:v]'))
  const overlays = segments.filter((s) => /\[v1\]overlay=/.test(s))
  const out = segments.filter((s) => s === '[vmix]format=yuv420p[vout]')
  if (audio.length !== 1 || sequence.length !== 1 || overlays.length !== 1 || out.length !== 1) {
    throw new Error(`the plan's graph is not the shape M19 reads (audio ${audio.length}, sequence ${sequence.length}, overlay ${overlays.length}, out ${out.length}): ${plan.args[at + 1]}`)
  }
  const steps = [
    ...[...sequence[0].matchAll(/format=yuva420p/g)].map((m) => m[0]),
    ...[...sequence[0].matchAll(/geq=r=/g)].map((m) => m[0]),
    ...[...overlays[0].matchAll(/:format=yuv420:/g)].map((m) => m[0]),
    out[0]
  ]
  return { inputs: plan.args.slice(0, at), graph: segments.filter((s) => !s.startsWith('anullsrc')).join(';'), steps }
}

interface M19Line {
  png: string
  colour: string
  line: StrokeLine
  chroma: ChromaReading
}

/** The largest |a − b| over the pixels `which` picks (by index into one plane), and how many it picked. */
function largestOver(a: ArrayLike<number>, b: ArrayLike<number>, n: number, which: (i: number) => boolean): { max: number; pixels: number } {
  let max = 0
  let pixels = 0
  for (let i = 0; i < n; i++) {
    if (!which(i)) continue
    pixels++
    const d = Math.abs(a[i] - b[i])
    if (d > max) max = d
  }
  return { max, pixels }
}

describe('phase 1: the plan’s overlay of a graphic’s PNGs, as M19 reads it (docs/CLIPS.md §6.15)', () => {
  // Always: the read below runs the plan's own graph, so a plan that stops emitting these steps fails here, not silently there.
  it('emits format=yuva420p and the exit’s geq on the sequence, overlay format=yuv420, then format=yuv420p, once each', () => {
    const size = { width: 1080, height: 1920 }
    const { steps, inputs } = m19Graph(m19Project('/media/flat.mp4', '/cache/strokes.seq/%05d.png', 16, size, 40), size)
    expect(steps).toEqual(['format=yuva420p', 'geq=r=', ':format=yuv420:', '[vmix]format=yuv420p[vout]'])
    expect(inputs.join(' ')).toContain('-start_number 0 -framerate 30 -i /cache/strokes.seq/%05d.png')
  })
})

const m19Body = (): void => {
  const lines: M19Line[] = []
  const background: { colour: string; png: string; maxU: number; maxV: number; blocks: number }[] = []
  const ink: { colour: string; png: string; maxY: number; pixels: number }[] = []
  const crisp: { colour: string; png: string; maxU: number; maxV: number; pixels: number }[] = []
  let pngs: string[] = []
  let distinct: { file: string; frame: number }[] = []
  let dir = ''
  let graphNote = ''

  beforeAll(async () => {
    dir = join(root, 'm19')
    await mkdir(dir, { recursive: true })
    pngs = (await readdir(STROKE_FRAMES)).filter((f) => /^\d{5}\.png$/.test(f)).sort()
    if (pngs.length === 0) return
    if (pngs[0] !== '00000.png' || pngs.at(-1) !== `${String(pngs.length - 1).padStart(5, '0')}.png`) {
      throw new Error(`${STROKE_FRAMES}: the PNGs are not one sequence numbered from 00000 (${pngs[0]} to ${pngs.at(-1)} of ${pngs.length})`)
    }
    const bytes = await Promise.all(pngs.map((f) => readFile(join(STROKE_FRAMES, f))))
    const size = pngSize(bytes[0])
    // The moving frames are often one picture (the strokes option's are): each picture is read once, at its first frame.
    distinct = []
    bytes.forEach((b, frame) => {
      if (!bytes.slice(0, frame).some((earlier) => earlier.equals(b))) distinct.push({ file: pngs[frame], frame })
    })
    const pattern = join(STROKE_FRAMES, '%05d.png')
    // The moving frames, half a second held, then the exit: every frame read is before the exit's first key.
    const duration = pngs.length + Math.round(FPS / 2) + Math.round(EXIT_S * FPS)

    for (const colour of M19_COLOURS) {
      const base = join(dir, `${colour.name}.mp4`)
      await flatClip(base, colour.hex, size, duration)
      const { inputs, graph } = m19Graph(m19Project(base, pattern, pngs.length, size, duration), size)
      graphNote = graph.replace(base, '<flat clip>').replace(/;/g, ';\n')
      // `-vsync passthrough`, as lumaFrames reads: frame n out is the plan's frame n.
      const { stdout } = await run(FFMPEG, [...inputs, '-filter_complex', graph, '-map', '[vout]', '-frames:v', String(pngs.length), '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', 'pipe:1'], {
        encoding: 'buffer',
        maxBuffer: 512 * 1024 * 1024
      })
      const all = stdout as unknown as Buffer
      const luma = size.width * size.height
      const half = Math.ceil(size.width / 2) * Math.ceil(size.height / 2)
      const frameBytes = luma + 2 * half
      if (all.length !== frameBytes * pngs.length) throw new Error(`${colour.name}: ${all.length} bytes of 4:2:0 is not ${pngs.length} frames of ${size.width}×${size.height}`)

      for (const { file, frame } of distinct) {
        const png = join(STROKE_FRAMES, file)
        const at = frame * frameBytes
        const measured = { u: all.subarray(at + luma, at + luma + half), v: all.subarray(at + luma + half, at + frameBytes) }
        const { stdout: ref } = await run(FFMPEG, [
          '-hide_banner', '-loglevel', 'error', '-i', base, '-i', png, '-filter_complex',
          "[0:v]format=yuv444p[b];[1:v]format=yuva444p[g];[b][g]overlay=x='0':y='0':format=yuv444,format=yuv444p[out]",
          '-map', '[out]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv444p', 'pipe:1'
        ], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 })
        const full = ref as unknown as Buffer
        if (full.length !== luma * 3) throw new Error(`${colour.name} reference: ${full.length} bytes, not ${size.width}×${size.height} 4:4:4`)
        const reference = { u: full.subarray(luma, 2 * luma), v: full.subarray(2 * luma, 3 * luma) }

        const rgba = await rgbaOf(png, size.width, size.height)
        // The right frame, in the right place: Y over every inked pixel.
        const y = largestOver(all.subarray(at, at + luma), full.subarray(0, luma), luma, (i) => rgba[i * 4 + 3] > 0)
        ink.push({ colour: colour.name, png: file, maxY: y.max, pixels: y.pixels })
        // The reference unsubsampled: its U and V on the crisp pixels are the PNG's, converted alone through the same swscale.
        const { stdout: alone } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', png, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv444p', 'pipe:1'], {
          encoding: 'buffer',
          maxBuffer: 256 * 1024 * 1024
        })
        const own = alone as unknown as Buffer
        if (own.length !== luma * 3) throw new Error(`${file} alone: ${own.length} bytes, not ${size.width}×${size.height} 4:4:4`)
        const opaque = (i: number): boolean => rgba[i * 4 + 3] === 255
        const u = largestOver(reference.u, own.subarray(luma, 2 * luma), luma, opaque)
        const v = largestOver(reference.v, own.subarray(2 * luma, 3 * luma), luma, opaque)
        crisp.push({ colour: colour.name, png: file, maxU: u.max, maxV: v.max, pixels: u.pixels })
        for (const line of strokeLines(rgba, size.width, size.height)) {
          lines.push({ png: file, colour: colour.name, line, chroma: chromaAlong(line.centre, reference, measured, size.width) })
        }

        // Background: every 4:2:0 sample with no ink within BACKGROUND_CLEAR px of its block, by a summed-area table of the ink.
        const W = size.width
        const H = size.height
        const sat = new Int32Array((W + 1) * (H + 1))
        for (let y = 0; y < H; y++) {
          let row = 0
          for (let x = 0; x < W; x++) {
            row += rgba[(y * W + x) * 4 + 3] > 0 ? 1 : 0
            sat[(y + 1) * (W + 1) + x + 1] = sat[y * (W + 1) + x + 1] + row
          }
        }
        const inkIn = (x0: number, y0: number, x1: number, y1: number): number => {
          const a = Math.max(0, x0)
          const b = Math.max(0, y0)
          const c = Math.min(W, x1)
          const d = Math.min(H, y1)
          return sat[d * (W + 1) + c] - sat[b * (W + 1) + c] - sat[d * (W + 1) + a] + sat[b * (W + 1) + a]
        }
        let maxU = 0
        let maxV = 0
        let blocks = 0
        const cw = Math.ceil(W / 2)
        for (let by = 0; by < Math.ceil(H / 2); by++) {
          for (let bx = 0; bx < cw; bx++) {
            const x = 2 * bx
            const y = 2 * by
            if (inkIn(x - BACKGROUND_CLEAR, y - BACKGROUND_CLEAR, x + 2 + BACKGROUND_CLEAR, y + 2 + BACKGROUND_CLEAR) > 0) continue
            blocks++
            for (const [px, py] of [[x, y], [Math.min(W - 1, x + 1), Math.min(H - 1, y + 1)]]) {
              maxU = Math.max(maxU, Math.abs(reference.u[py * W + px] - measured.u[by * cw + bx]))
              maxV = Math.max(maxV, Math.abs(reference.v[py * W + px] - measured.v[by * cw + bx]))
            }
          }
        }
        background.push({ colour: colour.name, png: file, maxU, maxV, blocks })

        // The overlay's frame, to look at.
        const raw = join(dir, `${colour.name}-${file}.yuv`)
        await writeFile(raw, all.subarray(at, at + frameBytes))
        await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${size.width}x${size.height}`, '-i', raw, join(dir, `${colour.name}-${file}`)])
        await unlink(raw)
      }
    }
  }, 600_000)

  it('reads every line of every picture over each colour, with a centre line, the two sides agreeing away from the lines', async () => {
    expect(pngs.length, `no 00000.png… sequence in FORGE_GRAPHIC_FRAMES=${STROKE_FRAMES}`).toBeGreaterThan(0)
    for (const colour of M19_COLOURS) {
      for (const { file } of distinct) {
        const here = lines.filter((l) => l.colour === colour.name && l.png === file)
        expect(here.length, `${colour.name} ${file}: lines found`).toBeGreaterThan(0)
        for (const l of here) expect(l.chroma.pixels, `${colour.name} ${file}: a line at ${JSON.stringify(l.line.box)} has no centre`).toBeGreaterThan(0)
      }
    }
    for (const b of background) {
      expect(b.blocks, `${b.colour} ${b.png}: no background sample`).toBeGreaterThan(0)
      expect(Math.max(b.maxU, b.maxV), `${b.colour} ${b.png}: U and V away from the lines`).toBeLessThanOrEqual(BACKGROUND_LEVELS)
    }
    expect(ink.length).toBe(M19_COLOURS.length * distinct.length)
    for (const k of ink) {
      expect(k.pixels, `${k.colour} ${k.png}: no inked pixel`).toBeGreaterThan(0)
      expect(k.maxY, `${k.colour} ${k.png}: Y on the inked pixels, the overlay's frame against the PNG's (a frame late, or a pixel off?)`).toBeLessThanOrEqual(INK_LUMA_LEVELS)
    }
    expect(crisp.length).toBe(M19_COLOURS.length * distinct.length)
    for (const c of crisp) {
      expect(c.pixels, `${c.colour} ${c.png}: no crisp pixel`).toBeGreaterThan(0)
      expect(Math.max(c.maxU, c.maxV), `${c.colour} ${c.png}: the reference's U and V on the crisp pixels against the PNG's own (is the reference subsampled?)`).toBeLessThanOrEqual(REFERENCE_LEVELS)
    }

    // Per band, as drawn (strokeBandIndex): a band is one width, labelled by its horizontal's read width, whatever its diagonal reads; narrowest first.
    const bands = [...new Set(lines.map((l) => strokeBandIndex(l.line.box)))]
    const verdicts = bands.map((band) => {
      const of = lines.filter((l) => strokeBandIndex(l.line.box) === band)
      const flat = of.filter((l) => Math.abs(l.line.slope) < 0.01)
      const width = (flat.length ? flat : of)[0].line.width
      const w = `${band === null ? 'outside the bands, ' : ''}${width.toFixed(1)}`
      const maxU = Math.max(...of.map((l) => l.chroma.maxU))
      const maxV = Math.max(...of.map((l) => l.chroma.maxV))
      return { w, width, of, maxU, maxV, within: band !== null && of.every((l) => l.chroma.within) }
    }).sort((a, b) => a.width - b.width)
    const smallest = verdicts.find((v) => v.within)?.w ?? 'none'
    const rows = lines.map((l) => {
      const orientation = Math.abs(l.line.slope) < 0.01 ? 'horizontal' : `slope ${l.line.slope.toFixed(3)}`
      return (
        `${l.png}  ${l.colour}  ${l.line.width.toFixed(3)} px  ${orientation}  at ${l.line.box.x},${l.line.box.y} ${l.line.box.width}x${l.line.box.height}  ` +
        `${l.chroma.pixels} centre px  U max ${l.chroma.maxU} mean ${l.chroma.meanU.toFixed(2)}  V max ${l.chroma.maxV} mean ${l.chroma.meanV.toFixed(2)}  ${l.chroma.within ? 'within' : 'OVER'} ${M19_BAR.chromaLevels}`
      )
    })
    const said = verdicts.map((v) => `${v.w} px: U max ${v.maxU}, V max ${v.maxV} over ${v.of.length} lines, ${v.within ? 'within' : 'OVER'} ${M19_BAR.chromaLevels}`).join('; ')
    process.stderr.write(
      `graphic.int M19 (${process.platform}-${process.arch}, ${FFMPEG}): ${pngs.length} PNGs, ${distinct.length} distinct, from ${STROKE_FRAMES}; ${said}; ` +
        `the smallest width within the bar: ${smallest}; background U/V ${background.map((b) => `${b.colour} ${Math.max(b.maxU, b.maxV)}`).join(', ')}; ` +
        `ink Y ${ink.map((k) => `${k.colour} ${k.maxY}`).join(', ')}; reference U/V on crisp pixels ${crisp.map((c) => `${c.colour} ${Math.max(c.maxU, c.maxV)}`).join(', ')}\n`
    )
    await writeFile(join(dir, 'graph.txt'), `${graphNote}\n`, 'utf8')
    await writeNote(dir, [
      '# graphic: M19, a stroke\'s chroma through the plan\'s 4:2:0 overlay (docs/CLIPS.md §6.15)',
      '',
      `${pngs.length} PNGs from FORGE_GRAPHIC_FRAMES=${STROKE_FRAMES} (${distinct.length} distinct, each read at its first frame), ${process.platform}-${process.arch}, ${new Date().toISOString()}.`,
      'Each overlaid by the render plan\'s own graph (graph.txt: format=yuva420p, the exit\'s geq, overlay format=yuv420, format=yuv420p) on a lossless',
      'flat clip, and again with no subsampling (format=yuva444p, overlay format=yuv444) as the reference. Along each line\'s centre line, the overlay\'s',
      `U and V (the 4:2:0 sample each pixel is stored with) against the reference's; the bar is ${M19_BAR.chromaLevels} levels (M19, proposal). STROKE_MIN_PX is yours to set.`,
      '',
      `Per width: ${said}.`,
      `The smallest width within the bar: ${smallest}.`,
      `Away from the lines (no ink within ${BACKGROUND_CLEAR} px of a sample): ${background.map((b) => `${b.colour} ${b.png} U ${b.maxU} V ${b.maxV} over ${b.blocks} samples`).join('; ')}.`,
      `Y on every inked pixel, the overlay against the reference (bar ${INK_LUMA_LEVELS}: the same frame, in the same place): ${ink.map((k) => `${k.colour} ${k.png} ${k.maxY} over ${k.pixels} px`).join('; ')}.`,
      `The reference's U and V on the crisp pixels against the PNG converted alone (bar ${REFERENCE_LEVELS}: not subsampled): ${crisp.map((c) => `${c.colour} ${c.png} U ${c.maxU} V ${c.maxV} over ${c.pixels} px`).join('; ')}.`,
      'The measured side is the plan\'s whole chain, the exit geq\'s RGB round trip included (a second chroma subsample: up to 7 levels of U in 0954b3d\'s probe without it);',
      'the reference has neither the 4:2:0 nor the geq.',
      '',
      '<colour>-<png> — the overlay\'s frame, to look at; <colour>.mp4 the flat clip.',
      '',
      'png  colour  width  slope  box  centre  U  V',
      ...rows
    ])
  })
}

if (STROKE_FRAMES === '') {
  process.stderr.write('graphic.int M19: skipped, FORGE_GRAPHIC_FRAMES is not set (the folder the harness\'s strokes option prints; docs/CLIPS.md §6.15)\n')
  describe.skip('phase 1: M19, a stroke’s chroma through the plan’s overlay — skipped: FORGE_GRAPHIC_FRAMES is not set (a folder of a graphic’s PNGs)', m19Body)
} else {
  describe('phase 1: M19, a stroke’s chroma through the plan’s overlay (docs/CLIPS.md §6.15)', m19Body)
}

/* ------------------------------------------------- phase 2: graphics landed on their words */

/*
 * Phase 2's render check (docs/CLIPS.md §6.11, "The render check", phase 2;
 * §6.2, §6.8, §6.9, §6.14): graphics made the way a run lands them, as
 * hand-built `KeptGraphic`s through `applyGraphics` on a fixture project (no
 * model, no settle), then exported as phase 1 exports: `bakeForExport` with
 * phase 1's fake `Bakers.graphic` (the box route), `buildRenderPlan`, the
 * bundled ffmpeg. The fake fills the place rect, here the chosen third's
 * content rect (`placeRect` → §6.2's `contentRect`), with grey(i), white on
 * each arrival frame.
 *
 * The project: one red 9:16 source (360×640, 10 s) cut into two footage
 * clips on V1, [0, 180) from in-point 0 and [180, 300) from in-point 165
 * (source 165-285: the second clip's in-point is OFF its timeline start, so
 * a word's timeline frame is its source frame + 15 there, and the render
 * reads graphicBeats' offset, the captions' own, end to end), because the
 * budget allows one graphic per 20 s of a footage clip (§6.9 rule
 * 1, `GRAPHIC_SPACING.perS`) and onsets 6 s apart (`minGapS`). A transcript
 * whose words start on whole frames: "forty" at 1.000 s (the counter's one
 * beat, timeline frame 30), "plan," "shoot," "edit." at 7.0, 7.5 and 8.0 s
 * of the source (the steps' three beats, a tree of three items, source
 * frames 210, 225, 240, timeline frames 225, 240, 255).
 * Captions on, Pop (`styleId: 'pop'`), at its own bottom or moved to the top;
 * nothing burns them here (no `subtitlesPath`: the burn is captions.int's),
 * so placement reads them (§6.9 step 1) and the frames show only the graphic.
 * The style `clean`, whose `dim` is false. A subject track written by hand,
 * as captionsFree.int writes its own: one shot, a face in every sample at
 * P2_FACE, in the middle third. A sound pack of one entry, `clock_tick.wav`
 * by name, whose file is a 20 ms 1 kHz tone this file writes (CI has no
 * library).
 *
 * The cases (P2_CASES), each at 9:16 and 16:9: the face in the middle and the
 * captions at the bottom (the plan's case); no track, the captions at the
 * bottom (the plan's no-track case: the style's third); and, beyond the
 * plan's words, the face in the middle and the captions at the TOP, the one
 * case where a graphic placed without reading the captions lands elsewhere
 * (in the other two the third it would pick is free of the captions anyway).
 */

const P2_SOURCE_FRAMES = 300
/** The second footage clip's first frame on the timeline. */
const P2_SPLIT = 180
/** The second footage clip's in-point: 15 frames before its start, so its timeline frame = source frame + 15. */
const P2_B_IN = 165
/** The face, in units of the 360×640 source: rows 0.40-0.55, 0.625 with §5.1's chin extension (half its height), all inside the middle third (0.333-0.667). */
const P2_FACE: UnitRect = { x: 0.2, y: 0.4, width: 0.6, height: 0.15 }

/** The words, each on a whole frame at 30 fps; `index` is the position. */
const P2_WORDS: Word[] = [
  { text: 'We', startMs: 300, endMs: 600 },
  { text: 'shot', startMs: 600, endMs: 1000 },
  { text: 'forty', startMs: 1000, endMs: 1400 },
  { text: 'weddings.', startMs: 1400, endMs: 2000 },
  { text: 'Then', startMs: 6600, endMs: 7000 },
  { text: 'plan,', startMs: 7000, endMs: 7400 },
  { text: 'shoot,', startMs: 7500, endMs: 7900 },
  { text: 'edit.', startMs: 8000, endMs: 8400 }
].map((w, index) => ({ ...w, index, confidence: 0.9 }))

const P2_COUNTER: KeptGraphic = {
  clipId: 'a',
  assetId: 'red',
  candidate: {
    sentence: 'We shot forty weddings.',
    data: { template: 'counter', value: '40', label: 'weddings' },
    bound: [2, 3],
    beatWords: [2],
    why: 'a number said',
    source: 'baseline'
  }
}
const P2_STEPS: KeptGraphic = {
  clipId: 'b',
  assetId: 'red',
  candidate: {
    sentence: 'Then plan, shoot, edit.',
    data: { template: 'steps', title: 'Step by step', items: [{ label: 'plan', parent: -1 }, { label: 'shoot', parent: 0 }, { label: 'edit', parent: 0 }], connector: 'tree' },
    bound: [5, 6, 7],
    beatWords: [5, 6, 7],
    why: 'three steps said',
    source: 'baseline'
  }
}

/* Hand-derived from the words (§6.8): a beat is its word's start on the timeline, the graphic starts at the first frame at or after the first beat less 0.5 s. */
/** Each beat word's timeline frame: startMs × 30 / 1000, + 15 on clip b (in-point 165, start 180): source 210, 225, 240 there. */
const P2_BEAT_FRAMES = { counter: [30], steps: [225, 240, 255] } as const
/** counter: 1.0 − 0.5 s = frame 15, its 2 s minimum (60 frames; the last beat plus 0.8 s is 1.3 s); steps: 7.5 − 0.5 = 7.0 s on the timeline, frame 210, its 3 s minimum (the last beat 1.5 s + 0.8 is 2.3 s), so 90 frames, ending at clip b's end, 300. */
const P2_TIMING = {
  counter: { start: 15, duration: 60, beats: [0.5] },
  steps: { start: 210, duration: 90, beats: [0.5, 1.0, 1.5] }
} as const
/** Each tick's onset in seconds (§6.14: restrained `clean` ticks a counter's arrival and a steps' first item; the tone's peak is its onset, peakSeconds 0): timeline frames 30 and 225. */
const P2_TICK_S = [1.0, 7.5]

type P2CaseName = 'face-captions-bottom' | 'no-track-captions-bottom' | 'face-captions-top'
const P2_CASES: readonly { name: P2CaseName; face: boolean; captions: 'bottom' | 'top' }[] = [
  { name: 'face-captions-bottom', face: true, captions: 'bottom' },
  { name: 'no-track-captions-bottom', face: false, captions: 'bottom' },
  { name: 'face-captions-top', face: true, captions: 'top' }
]
/**
 * The third each case's graphics take, worked out by hand from §6.9 steps
 * 1-3 (not from place.ts): a counter's and a steps' preference is middle,
 * top, bottom; the captions' third is excluded; a third is free when the
 * face covers at most 0.05 of it. The face, chin-extended, covers rows
 * 0.40-0.625 of the frame at both shapes (the source fills the height): 0.6
 * of the width at 9:16, 0.6 × 202/640 = 0.19 at 16:9 (the contain fit's 202
 * px of 640), so 0.405 and 0.128 of the middle third, 0 of the others.
 *
 * - face, captions bottom: middle covered, top free → top.
 * - no track, captions bottom: middle free → middle (§6.9 step 3's no-track
 *   default, the template's first third the captions leave).
 * - face, captions top: middle covered, top excluded → bottom. Placed
 *   ignoring the captions, it would take the top.
 */
const P2_EXPECTED: Record<P2CaseName, Third> = { 'face-captions-bottom': 'top', 'no-track-captions-bottom': 'middle', 'face-captions-top': 'bottom' }
/**
 * Each third's content rect in pixels (§6.2): the full width less 0.05 of it
 * each side, a third of the height, less 0.05 of the height where the third
 * meets the frame's top or bottom; each edge rounded. 9:16 (360×640): x 18
 * to 342; thirds at 213.33 and 426.67; top 32 to 213, middle 213 to 427,
 * bottom 427 to 608. 16:9 (640×360): x 32 to 608; top 18 to 120, middle 120
 * to 240, bottom 240 to 342.
 */
const P2_RECT_PX: Record<P1Shape, Record<Third, Rect>> = {
  portrait: { top: { x: 18, y: 32, width: 324, height: 181 }, middle: { x: 18, y: 213, width: 324, height: 214 }, bottom: { x: 18, y: 427, width: 324, height: 181 } },
  landscape: { top: { x: 32, y: 18, width: 576, height: 102 }, middle: { x: 32, y: 120, width: 576, height: 120 }, bottom: { x: 32, y: 240, width: 576, height: 102 } }
}
/** Each third's rows [from, to) of the frame, for the centre's reading. */
const thirdRows = (third: Third, height: number): [number, number] => {
  const k = third === 'top' ? 0 : third === 'middle' ? 1 : 2
  return [(k * height) / 3, ((k + 1) * height) / 3]
}

/** The tone: 1 kHz, 20 ms, 48 kHz mono 16-bit, at −10 dBFS peak, from sample 0 (sin 0): its peak, as the pack says, is its onset. */
const P2_RATE = 48000
const P2_TONE = { hz: 1000, seconds: 0.02, peakDb: -10 }
/**
 * An onset is the first sample whose magnitude passes this share of the
 * read's own peak, after at least P2_ONSET_GAP_S below it. A 1 kHz sine from
 * phase 0 at 48 kHz reaches sin(2π/48) = 0.13 of its peak on its second
 * sample, so a tenth is crossed within one sample (0.02 ms) of where the
 * tone starts, whatever level the fader gives it. What comes before it is
 * not exact silence: the master's `loudnorm` resamples internally, and rings
 * ahead of the tone up to 0.0017 of the peak in the plan's own audio; the
 * export's AAC spreads 0.0095 ahead of it (pre-echo), both measured on the
 * Mac's 4.4 build, 2026-11-14, and printed in the README on every run. A
 * tenth is ten times the larger, so neither is read as an onset. Relative,
 * not absolute, so the reading does not depend on GRAPHIC_SOUND_DB or on
 * `loudnorm`'s gain (the read's peak is 0.89, the tone's −10 dBFS through
 * the −14 dB fader and the master).
 */
const P2_ONSET_SHARE = 0.1
const P2_ONSET_GAP_S = 0.1
/** The plan's bar: within 1 ms of the beat frame's time. */
const P2_ONSET_MS = 1

/** A 16-bit PCM WAV, mono, written by hand. */
function toneWav(): Buffer {
  const n = Math.round(P2_TONE.seconds * P2_RATE)
  const amp = Math.pow(10, P2_TONE.peakDb / 20)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(32767 * amp * Math.sin((2 * Math.PI * P2_TONE.hz * i) / P2_RATE)), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVE', 8, 'latin1')
  head.write('fmt ', 12, 'latin1')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(P2_RATE, 24)
  head.writeUInt32LE(P2_RATE * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36, 'latin1')
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

/** The subject track, as a reframe stores one: one shot, a sample every 500 ms, the face in each. */
function p2Track(): SubjectTrack {
  const ms = (P2_SOURCE_FRAMES * 1000) / FPS
  return {
    key: 'hand-built:graphic-phase-2',
    version: SUBJECT_TRACK_VERSION,
    ...P1_SHOT,
    durationMs: ms,
    shots: [{ startMs: 0, endMs: ms, score: 0 }],
    samples: Array.from({ length: ms / 500 }, (_, i) => ({ ms: i * 500, faces: [{ ...P2_FACE, score: 0.9 }] })),
    perShot: [{}],
    detector: 'hand-built (no detector)',
    scene: { threshold: 0.3, minShotMs: 500, backend: 'ffmpeg-select-rgb24' },
    at: '2026-11-14T00:00:00.000Z'
  }
}

/** The fixture project at `shape` for one case, before any graphic. */
function p2Project(shot: string, shape: P1Shape, c: (typeof P2_CASES)[number]): Project {
  const empty = emptyProject('graphic-phase-2')
  const red: MediaAsset = {
    id: 'red', path: shot, name: 'red.mp4', kind: 'video', durationFrames: P2_SOURCE_FRAMES, ...P1_SHOT, fps: FPS, hasVideo: true, hasAudio: false, size: 1
  }
  const clip = (id: string, start: number, duration: number, inPoint: number): Clip => ({
    id, assetId: 'red', trackId: 'v1', start, duration, inPoint, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  })
  return {
    ...empty,
    settings: { ...empty.settings, ...P1_SHAPES[shape], fps: FPS, sampleRate: P2_RATE },
    assets: [red],
    clips: [clip('a', 0, P2_SPLIT, 0), clip('b', P2_SPLIT, P2_SOURCE_FRAMES - P2_SPLIT, P2_B_IN)],
    transcripts: {
      red: { assetId: 'red', language: 'en', model: 'test', durationMs: (P2_SOURCE_FRAMES * 1000) / FPS, words: P2_WORDS, segments: segmentIntoSentences(P2_WORDS) }
    },
    ...(c.face ? { subjects: { red: p2Track() } } : {}),
    captions: { enabled: true, styleId: 'pop', ...(c.captions === 'top' ? { overrides: { position: 'top' } } : {}) },
    graphics: { styleId: CLEAN_GRAPHIC_STYLE.id, sound: true }
  }
}

/** The plan's own mixed audio before the encoder, channel 0 (the graph's `[aout]` to raw f32le, `[vout]` to nowhere). */
async function planAudio(args: string[], seconds: number): Promise<Float32Array> {
  const maps = args.flatMap((a, i) => (a === '-map' ? [i] : []))
  if (maps.length !== 2 || args[maps[0] + 1] !== '[vout]' || args[maps[1] + 1] !== '[aout]') throw new Error(`the plan's outputs are not [vout] and [aout]: ${args.join(' ')}`)
  const { stdout } = await run(
    FFMPEG,
    [...args.slice(0, maps[0]), '-map', '[vout]', '-f', 'null', '-', '-map', '[aout]', '-t', String(seconds), '-f', 'f32le', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }
  )
  return channel0(stdout as unknown as Buffer)
}

/** The export's audio as decoded (AAC), channel 0. */
async function fileAudio(file: string): Promise<Float32Array> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a:0', '-f', 'f32le', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 256 * 1024 * 1024
  })
  return channel0(stdout as unknown as Buffer)
}

/** The first channel of interleaved stereo f32le. */
function channel0(raw: Buffer): Float32Array {
  if (raw.length === 0 || raw.length % 8 !== 0) throw new Error(`${raw.length} bytes is not whole stereo f32 samples`)
  const out = new Float32Array(raw.length / 8)
  for (let i = 0; i < out.length; i++) out[i] = raw.readFloatLE(i * 8)
  return out
}

/** Each onset (P2_ONSET_SHARE of the read's peak, after P2_ONSET_GAP_S below it), in samples; and the peak, and the largest magnitude in the 10 ms before each onset as a share of the peak. */
function onsetsOf(samples: Float32Array): { onsets: number[]; peak: number; before: number[] } {
  let peak = 0
  for (const s of samples) peak = Math.max(peak, Math.abs(s))
  const threshold = P2_ONSET_SHARE * peak
  const onsets: number[] = []
  let last = Number.NEGATIVE_INFINITY
  for (let i = 0; i < samples.length; i++) {
    if (!(Math.abs(samples[i]) > threshold)) continue
    if (i - last > P2_ONSET_GAP_S * P2_RATE) onsets.push(i)
    last = i
  }
  const before = onsets.map((o) => {
    let m = 0
    for (let i = Math.max(0, o - P2_RATE / 100); i < o; i++) m = Math.max(m, Math.abs(samples[i]))
    return peak > 0 ? m / peak : 0
  })
  return { onsets, peak, before }
}

interface P2Run {
  applied: ReturnType<typeof applyGraphics>
  export: P1Export
  /** Luma of each beat frame and the frame before it, by timeline frame. */
  luma: Map<number, Buffer>
  frames: number
  planOnsets: ReturnType<typeof onsetsOf>
  fileOnsets: ReturnType<typeof onsetsOf>
}

describe('phase 2: graphics landed by applyGraphics on their words, placed and sounded, through the export (docs/CLIPS.md §6.11, §6.8, §6.9, §6.14)', () => {
  let dir = ''
  let tone = ''
  const runs = {} as Record<P2CaseName, Record<P1Shape, P2Run>>
  const lines: string[] = []
  const beatFrames = [...P2_BEAT_FRAMES.counter, ...P2_BEAT_FRAMES.steps]

  beforeAll(async () => {
    dir = join(root, 'phase2')
    await mkdir(dir, { recursive: true })
    const shot = await makeColour(join(dir, 'red.mp4'), 'red', P1_SHOT, P2_SOURCE_FRAMES / FPS, FPS)
    tone = join(dir, 'tick-1khz-20ms.wav')
    await writeFile(tone, toneWav())
    const pack: SoundPack = [{ id: 'stand-in-tick', name: 'clock_tick.wav', file: tone, role: 'tick', seconds: P2_TONE.seconds, peakSeconds: 0, peakDb: P2_TONE.peakDb }]
    for (const c of P2_CASES) {
      runs[c.name] = {} as Record<P1Shape, P2Run>
      for (const shape of P1_SHAPE_NAMES) {
        let n = 0
        const applied = applyGraphics(p2Project(shot, shape, c), [P2_COUNTER, P2_STEPS], [], CLIPS_GRAPHIC_RULE, {
          fps: FPS,
          newId: (prefix) => `${prefix}-${++n}`,
          sounds: pack
        })
        const e = await p1Export(dir, `${c.name}-${shape}`, applied.project, shape, 'box')
        const all = await lumaFrames(e.file, P1_SHAPES[shape], 'gray')
        const luma = new Map<number, Buffer>()
        for (const f of beatFrames) for (const g of [f - 1, f]) luma.set(g, all[g])
        const seconds = P2_SOURCE_FRAMES / FPS
        runs[c.name][shape] = { applied, export: e, luma, frames: all.length, planOnsets: onsetsOf(await planAudio(e.args, seconds)), fileOnsets: onsetsOf(await fileAudio(e.file)) }
        const saved = join(dir, `${c.name}-${shape}`, 'frames')
        await mkdir(saved, { recursive: true })
        for (const f of beatFrames) for (const g of [f - 1, f]) await saveFrame(e.file, (g - 0.25) / FPS, join(saved, `f${String(g).padStart(3, '0')}.png`))
      }
    }
  }, 600_000)

  it('lands the counter and the steps through applyGraphics, timed on their words and placed in the third worked out by hand, with a tick each on the sound lane', () => {
    for (const c of P2_CASES) {
      for (const shape of P1_SHAPE_NAMES) {
        const at = `${c.name} ${shape}`
        const { applied } = runs[c.name][shape]
        expect(applied.problems, `${at}: applyGraphics' problems`).toEqual([])
        expect(applied.clipIds, `${at}: graphics landed`).toHaveLength(2)
        const graphics = applied.clipIds.map((id) => applied.project.clips.find((x) => x.id === id)!)
        const [counter, steps] = graphics
        expect(counter.graphic?.data.template, `${at}: the first landed`).toBe('counter')
        expect(steps.graphic?.data.template, `${at}: the second landed`).toBe('steps')
        for (const [g, want] of [[counter, P2_TIMING.counter], [steps, P2_TIMING.steps]] as const) {
          expect({ start: g.start, duration: g.duration }, `${at} ${g.graphic!.data.template}: its span`).toEqual({ start: want.start, duration: want.duration })
          expect(g.graphic!.beats.length, `${at} ${g.graphic!.data.template}: beats`).toBe(want.beats.length)
          g.graphic!.beats.forEach((b, i) => expect(b, `${at} ${g.graphic!.data.template}: beat ${i}`).toBeCloseTo(want.beats[i], 9))
          expect(g.graphic!.place, `${at} ${g.graphic!.data.template}: its place`).toEqual({ auto: true, third: P2_EXPECTED[c.name] })
        }
        const lane = applied.project.tracks.find((t) => t.kind === 'audio' && t.name === GRAPHIC_SOUND_LANE_NAME)
        expect(lane, `${at}: the "${GRAPHIC_SOUND_LANE_NAME}" lane`).toBeDefined()
        const ticks = applied.project.clips.filter((x) => x.trackId === lane!.id)
        // One string, so a failure prints every frame (vitest cuts a list short in its message).
        expect(ticks.map((x) => `${x.start} for ${x.forGraphic}`).join('; '), `${at}: the sound clips`).toBe(
          `${P2_BEAT_FRAMES.counter[0]} for ${counter.id}; ${P2_BEAT_FRAMES.steps[0]} for ${steps.id}`
        )
        expect(runs[c.name][shape].export.notes, `${at}: the export's onError`).toEqual([])
        expect(runs[c.name][shape].export.asks.map((a) => a.box !== null), `${at}: both baked by the box route`).toEqual([true, true])
        expect(runs[c.name][shape].frames, `${at}: frames exported`).toBe(P2_SOURCE_FRAMES)
      }
    }
    // The hand-derived rects are what the fake fills: §6.2's contentRect, rounded.
    for (const shape of P1_SHAPE_NAMES) {
      for (const third of ['top', 'middle', 'bottom'] as const) {
        const spec = { ...P1_SPEC, place: { auto: true as const, third } }
        expect(placeRect(spec, P1_SHAPES[shape]), `${shape} ${third}`).toEqual(P2_RECT_PX[shape][third])
      }
    }
  })

  it('shows each element white on the frame of its beat word, and not on the frame before', () => {
    for (const c of P2_CASES) {
      for (const shape of P1_SHAPE_NAMES) {
        const size = P1_SHAPES[shape]
        const rect = P2_RECT_PX[shape][P2_EXPECTED[c.name]]
        const said: string[] = []
        for (const f of beatFrames) {
          const on = runs[c.name][shape].luma.get(f)!
          const before = runs[c.name][shape].luma.get(f - 1)!
          let worstOn = 0
          let whiteBefore = 0
          let inside = 0
          for (let y = 0; y < size.height; y++) {
            for (let x = 0; x < size.width; x++) {
              if (!deepIn(rect, x, y, P1_MARGIN)) continue
              inside++
              const k = y * size.width + x
              worstOn = Math.max(worstOn, 255 - on[k])
              if (255 - before[k] < P1_LEVELS) whiteBefore++
            }
          }
          expect(inside, `${c.name} ${shape}: pixels read inside`).toBeGreaterThan(0)
          expect(worstOn, `${c.name} ${shape} frame ${f}, a beat word's frame: inside the ${P2_EXPECTED[c.name]} third's rect, the furthest luma from white`).toBeLessThan(P1_LEVELS)
          expect(whiteBefore, `${c.name} ${shape} frame ${f - 1}, the frame before a beat word's: white pixels inside the rect`).toBe(0)
          said.push(`${f} white within ${worstOn}, ${f - 1} none white`)
        }
        lines.push(`- ${c.name} ${shape}: ${said.join('; ')} (over the ${P2_EXPECTED[c.name]} rect less ${P1_MARGIN} px, in luma)`)
      }
    }
  })

  it('puts each graphic’s box where the third’s content rect is, its centre in the third worked out by hand; with no track, §6.9’s no-track default', () => {
    for (const c of P2_CASES) {
      for (const shape of P1_SHAPE_NAMES) {
        const size = P1_SHAPES[shape]
        const third = P2_EXPECTED[c.name]
        const rect = P2_RECT_PX[shape][third]
        const want = edgeWant(rect)
        const [r0, r1] = thirdRows(third, size.height)
        for (const f of beatFrames) {
          const luma = runs[c.name][shape].luma.get(f)!
          const edges = edgesOf(luma, size, rect)
          for (const name of Object.keys(want) as EdgeName[]) {
            expect(edges[name], `${c.name} ${shape} frame ${f}: the ${name} edge read`).not.toBeNull()
            expect(Math.abs(edges[name]! - want[name]), `${c.name} ${shape} frame ${f}: the ${name} edge at ${edges[name]}, the ${third} third's rect at ${want[name]}`).toBeLessThanOrEqual(P1_EDGE_PX)
          }
          const centre = (edges.top! + edges.bottom!) / 2
          expect(centre >= r0 && centre < r1, `${c.name} ${shape} frame ${f}: the box's centre row ${centre} in the ${third} third, rows ${r0.toFixed(1)}-${r1.toFixed(1)}`).toBe(true)
          // And nothing white elsewhere: a graphic in another third would show here.
          let stray = 0
          for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) if (clearOf(rect, x, y, P1_MARGIN) && 255 - luma[y * size.width + x] < P1_LEVELS) stray++
          expect(stray, `${c.name} ${shape} frame ${f}: white pixels ${P1_MARGIN} px clear of the ${third} rect`).toBe(0)
          if (f === beatFrames[0]) lines.push(`- ${c.name} ${shape}: the box's edges ${JSON.stringify(edges)} against the ${third} third's ${JSON.stringify(rect)}, centre row ${centre}`)
        }
      }
    }
  })

  it('places the stand-in tick on the counter’s beat: the mixed audio’s onset within 1 ms of the beat frame’s time, before the encoder and in the export', () => {
    for (const c of P2_CASES) {
      for (const shape of P1_SHAPE_NAMES) {
        const r = runs[c.name][shape]
        for (const [where, read] of [['the plan\'s audio before the encoder', r.planOnsets], ['the export\'s AAC', r.fileOnsets]] as const) {
          const at = `${c.name} ${shape}, ${where}`
          expect(read.peak, `${at}: a sound at all`).toBeGreaterThan(0)
          expect(read.onsets.length, `${at}: onsets at samples ${read.onsets.join(', ')}`).toBe(P2_TICK_S.length)
          read.onsets.forEach((o, i) => {
            const ms = (o / P2_RATE - P2_TICK_S[i]) * 1000
            expect(Math.abs(ms), `${at}: onset ${i} at ${(o / P2_RATE).toFixed(5)} s, the beat frame's ${P2_TICK_S[i]} s, ${ms.toFixed(3)} ms off`).toBeLessThanOrEqual(P2_ONSET_MS)
          })
          if (shape === 'portrait') {
            lines.push(
              `- ${c.name}, ${where}: onsets ${read.onsets.map((o, i) => `${(o / P2_RATE).toFixed(5)} s (${((o / P2_RATE - P2_TICK_S[i]) * 1000).toFixed(3)} ms from ${P2_TICK_S[i]} s)`).join(', ')}; ` +
                `peak ${read.peak.toFixed(4)}; the largest magnitude in the 10 ms before each, of the peak: ${read.before.map((b) => b.toFixed(4)).join(', ')}`
            )
          }
        }
      }
    }
  })

  it('writes the README', async () => {
    await writeNote(dir, [
      '# graphic, phase 2: graphics landed on their words (docs/CLIPS.md §6.11 "The render check", §6.8, §6.9, §6.14)',
      '',
      `A red ${P1_SHOT.width}×${P1_SHOT.height} source (red.mp4, ${P2_SOURCE_FRAMES} frames at ${FPS} fps) as two footage clips, [0, ${P2_SPLIT}) from in-point 0 and [${P2_SPLIT}, ${P2_SOURCE_FRAMES}) from in-point ${P2_B_IN}.`,
      `A counter on "forty" (frame ${P2_BEAT_FRAMES.counter[0]}) and a steps tree on "plan," "shoot," "edit." (frames ${P2_BEAT_FRAMES.steps.join(', ')}), hand-built KeptGraphics`,
      'through applyGraphics (no model, no settle), style clean (no dim), Pop captions on but not burnt; the fake Bakers.graphic fills the chosen third\'s',
      'content rect with grey(i), white on each arrival frame. A 20 ms 1 kHz tone (tick-1khz-20ms.wav) as the pack\'s clock_tick.wav.',
      'Cases: a face in the middle third with the captions at the bottom (graphics: top), no subject track (middle), the face with the captions at the top (bottom).',
      '',
      '<case>-<shape>/  export.mp4, graph.txt, the PNG sequences, frames/fNNN.png (each beat word\'s frame and the frame before it, taken at (f − 0.25)/fps)',
      '',
      ...lines
    ])
  })
})

/* ------------------------------------------------- try-out 1 piece 6: the Library's graphics */

/*
 * The Library's Graphics drawer (try-out 1, 2026-11-15, piece 6;
 * graphics/library.ts): every tile it offers, its spec made by the list's own
 * `libraryGraphicAt` over a red footage clip (no Speaker: the lower third
 * draws its placeholder name), landed as the store lands one (the drawn
 * asset, the exit's keys, `LIBRARY_GRAPHIC_RULE`), then exported as phase 1
 * exports: `bakeForExport`, `buildRenderPlan`, the bundled ffmpeg. The fake
 * `Bakers.graphic` here paints what the TEMPLATE draws, not a place rect:
 * each item of the real drawer's list at that frame (`drawListAt` with
 * node's 0.55 em measure) as a white box of its `itemBounds`, and its box
 * route crops to `graphicBox` of the real drawer. So an entry whose drawer
 * drew nothing at its settled frame would export an empty frame and fail.
 * The callout is not offered (`LIBRARY_LEFT_OUT`, measured in
 * tests/graphicLibrary.test.ts: it draws nothing by hand with no subject),
 * so it has no case here. No new filter: the graph is phase 1's.
 */

const LIB_SHOT_FRAMES = 210
const LIB_START = 15
const LIB_MEASURE: TextMeasure = (text, look) => ({ width: text.length * look.px * 0.55, ascent: look.px * 0.8, descent: look.px * 0.2 })
/** Luma at or above this is the fake's white; the red shot reads about 81. */
const LIB_WHITE = 200

function libBakers(dir: string, asks: P1Ask[]): Bakers {
  const none = (what: string) => async (): Promise<never> => {
    throw new Error(`the Library project has no ${what}`)
  }
  return {
    moment: none('moment'),
    text: none('text'),
    textSequence: async () => null,
    solid: none('colour card'),
    title: none('title'),
    paper: none('paper'),
    carousel: none('carousel'),
    graphic: async (spec, style, key, width, height, frames, fps, targetsAt, boxAllowed) => {
      const ask: P1Ask = { key, width, height, frames, fps, boxAllowed, box: null, seq: '' }
      asks.push(ask)
      const size = { width, height }
      const moving = graphicMovingFrames(spec, style, fps, frames)
      const box = boxAllowed ? graphicBox(spec, style, fps, frames, size, LIB_MEASURE, targetsAt) : null
      if (boxAllowed && !box) return null
      const region = box ?? { x: 0, y: 0, width, height }
      const seq = join(dir, `${key}.seq`)
      await mkdir(seq, { recursive: true })
      for (let i = 0; i < moving; i++) {
        const rgba = Buffer.alloc(region.width * region.height * 4)
        for (const item of drawListAt(spec, style, i, fps, size, LIB_MEASURE, targetsAt(i)).items) {
          if (!(item.opacity > 0)) continue
          const r = itemBounds(item, size, LIB_MEASURE)
          if (!r) continue
          for (let y = Math.max(Math.floor(r.y), region.y); y < Math.min(Math.ceil(r.y + r.height), region.y + region.height); y++) {
            for (let x = Math.max(Math.floor(r.x), region.x); x < Math.min(Math.ceil(r.x + r.width), region.x + region.width); x++) {
              const at = ((y - region.y) * region.width + (x - region.x)) * 4
              rgba.fill(255, at, at + 4)
            }
          }
        }
        await writeFile(join(seq, `${String(i).padStart(5, '0')}.png`), rgbaPng(region.width, region.height, rgba))
      }
      ask.box = box
      ask.seq = seq
      const pattern = join(seq, '%05d.png')
      return box ? { pattern, frames: moving, box } : { pattern, frames: moving }
    }
  }
}

/** The red footage on V1 at `shape`, captions off, the clean look, and the entry landed at LIB_START as the store lands it. */
function libProject(shot: string, shape: P1Shape, templateId: string): { project: Project; spec: GraphicSpec; duration: number } {
  const empty = emptyProject('graphic-library')
  const red: MediaAsset = {
    id: 'red', path: shot, name: 'red.mp4', kind: 'video', durationFrames: LIB_SHOT_FRAMES, ...P1_SHOT, fps: FPS, hasVideo: true, hasAudio: false, size: 1
  }
  const base: Project = {
    ...empty,
    settings: { ...empty.settings, ...P1_SHAPES[shape], fps: FPS },
    captions: { enabled: false, styleId: empty.captions.styleId },
    graphics: { styleId: CLEAN_GRAPHIC_STYLE.id, sound: true },
    assets: [red],
    clips: [{ id: 'red', assetId: 'red', trackId: 'v1', start: 0, duration: LIB_SHOT_FRAMES, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }]
  }
  const ready = libraryGraphicAt(base, templateId, LIB_START)
  if ('refused' in ready) throw new Error(`${templateId}: refused, ${ready.refused}`)
  const drawn = drawnGraphicAsset('g', P1_SHAPES[shape].width, P1_SHAPES[shape].height, Math.max(ready.duration, FPS * 10), `${templateId} — graphic`)
  const clip: Clip = {
    id: 'g', assetId: drawn.id, trackId: 'v2', start: LIB_START, duration: ready.duration, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
    keyframes: graphicExitKeys(ready.duration, FPS), graphic: ready.spec, generatedBy: { rule: LIBRARY_GRAPHIC_RULE, reason: 'placed from the Library' }
  }
  return { project: { ...base, assets: [...base.assets, drawn], clips: [...base.clips, clip] }, spec: ready.spec, duration: ready.duration }
}

interface LibRun {
  spec: GraphicSpec
  duration: number
  /** The frame read: a held frame, after the last moving one and before the exit. */
  held: number
  luma: Buffer[]
  asks: P1Ask[]
  notes: string[]
}

describe('try-out 1 piece 6: each Library graphic, made by the list’s own function, through the export (graphics/library.ts)', () => {
  let dir = ''
  const runs = {} as Record<string, Record<P1Shape, LibRun>>
  const lines: string[] = []

  beforeAll(async () => {
    dir = join(root, 'library')
    await mkdir(dir, { recursive: true })
    const shot = await makeColour(join(dir, 'red.mp4'), 'red', P1_SHOT, LIB_SHOT_FRAMES / FPS, FPS)
    for (const entry of LIBRARY_GRAPHICS) {
      runs[entry.id] = {} as Record<P1Shape, LibRun>
      for (const shape of P1_SHAPE_NAMES) {
        const { project, spec, duration } = libProject(shot, shape, entry.id)
        const out = join(dir, `${entry.id}-${shape}`)
        await mkdir(out, { recursive: true })
        const asks: P1Ask[] = []
        const notes: string[] = []
        const canvas = P1_SHAPES[shape]
        const baked = await bakeForExport(project, canvas, libBakers(out, asks), (clip, err) => {
          notes.push(`${clip.id}: ${err instanceof Error ? err.message : String(err)}`)
        })
        const file = join(out, 'export.mp4')
        const plan = buildRenderPlan({ project: baked, outputPath: file, canvas })
        await writeFile(join(out, 'graph.txt'), plan.args.join(' ').replace(/;/g, ';\n'), 'utf8')
        await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
        const moving = graphicMovingFrames(spec, CLEAN_GRAPHIC_STYLE, FPS, duration)
        const exit = duration - Math.round(EXIT_S * FPS)
        const held = LIB_START + Math.min(moving + 2, exit - 1)
        runs[entry.id][shape] = { spec, duration, held, luma: await lumaFrames(file, canvas, 'gray'), asks, notes }
        await saveFrame(file, (held - 0.25) / FPS, join(out, `held-f${String(held).padStart(3, '0')}.png`))
      }
    }
  }, 600_000)

  it('offers every drawn template but the left-out ones, and each lands over the footage in the third placement gives', () => {
    expect(Object.keys(LIBRARY_LEFT_OUT)).toContain('callout')
    for (const entry of LIBRARY_GRAPHICS) {
      for (const shape of P1_SHAPE_NAMES) {
        const r = runs[entry.id][shape]
        expect(r.spec.place, `${entry.id} ${shape}`).toEqual({ auto: true, third: thirdPreference(entry.id)[0] })
        expect(r.notes, `${entry.id} ${shape}: the export's onError`).toEqual([])
        expect(r.asks.map((a) => a.box !== null), `${entry.id} ${shape}: baked by the box route`).toEqual([true])
        expect(r.luma.length, `${entry.id} ${shape}: frames exported`).toBe(LIB_SHOT_FRAMES)
      }
    }
  })

  it('draws on its held frame inside its third’s content rect, nothing outside it, and nothing before it starts', () => {
    for (const entry of LIBRARY_GRAPHICS) {
      for (const shape of P1_SHAPE_NAMES) {
        const r = runs[entry.id][shape]
        const size = P1_SHAPES[shape]
        const rect = placeRect(r.spec, size)
        const frame = r.luma[r.held]
        const before = r.luma[LIB_START - 1]
        let inside = 0
        let stray = 0
        let early = 0
        for (let y = 0; y < size.height; y++) {
          for (let x = 0; x < size.width; x++) {
            const k = y * size.width + x
            if (frame[k] >= LIB_WHITE) {
              if (deepIn(rect, x, y, 0)) inside++
              else if (clearOf(rect, x, y, P1_MARGIN)) stray++
            }
            if (before[k] >= LIB_WHITE) early++
          }
        }
        const at = `${entry.id} ${shape}, frame ${r.held}`
        expect(inside, `${at}: white pixels inside the ${r.spec.place.auto ? r.spec.place.third : 'box'} third's content rect`).toBeGreaterThan(200)
        expect(stray, `${at}: white pixels ${P1_MARGIN} px clear of that rect`).toBe(0)
        expect(early, `${entry.id} ${shape}, frame ${LIB_START - 1} (before it starts): white pixels`).toBe(0)
        lines.push(`- ${at}: ${inside} white pixels inside its rect ${JSON.stringify(rect)}, ${stray} stray; ${early} on frame ${LIB_START - 1}`)
      }
    }
  })

  it('writes the README', async () => {
    await writeNote(dir, [
      '# graphic, try-out 1 piece 6: the Library\'s graphics through the export',
      '',
      `A red ${P1_SHOT.width}×${P1_SHOT.height} source (red.mp4, ${LIB_SHOT_FRAMES} frames at ${FPS} fps) on V1, captions off, the clean look.`,
      `Each Library tile (${LIBRARY_GRAPHICS.map((e) => e.id).join(', ')}) made by libraryGraphicAt at frame ${LIB_START} and landed on V2 as the store lands it;`,
      'the fake Bakers.graphic paints each item of the real drawer\'s list as a white box of its bounds (node\'s 0.55 em measure). Left out of the Library:',
      ...Object.entries(LIBRARY_LEFT_OUT).map(([id, why]) => `  ${id}: ${why}`),
      '',
      '<template>-<shape>/  export.mp4, graph.txt, the PNG sequence, held-fNNN.png (the frame read, taken at (f − 0.25)/fps)',
      '',
      ...lines
    ])
  })
})

/* ------------------------------------------ step 6: the three 3D templates, flat */

/*
 * Step 6, piece 1 (docs/CLIPS.md §9 "The 3D templates"; the render check of
 * §6.11, phase 2's bar "frame-exact at both shapes, on both builds"): each of
 * `timeline`, `before-after` and `versus`, its English fixture from
 * specs.json, on V2 over the red shot from frame S6_START, the clean look,
 * flat, exported as phase 1 exports (`bakeForExport`, `buildRenderPlan`, the
 * bundled ffmpeg; no new filter, so the 2018 Windows build runs what it
 * already runs). The fake `Bakers.graphic` (`s6Bakers`) is the Library
 * case's with two levels: each item of the REAL drawer's list at each moving
 * frame as a box of its bounds, a shape grey and a word or a stroke white
 * over it (so a word arriving over its panel shows), the box route cropped
 * to `graphicBox`.
 *
 * Frame-exact: on each frame read, every exported pixel at least S6_MARGIN
 * px inside a word the drawer's own list asks for at THAT frame (the last
 * moving frame's for a held one) is white, every pixel that far inside a
 * shape and clear of every word is the grey, and every pixel that far clear
 * of everything is the red. The frames read are, for each element, the
 * first frame it shows on and the frame before (their pictures differ, so an
 * export one frame early or late fails), its beat frame, the last moving
 * frame, a held frame before the exit, and the frame before the clip starts.
 */

const S6_START = 15
const S6_SHOT_FRAMES = 300
/** Pixels clear of an edge of the asked-for white, either side, before a pixel is judged: the encoder's ringing at a sharp edge (measured, see the README). */
const S6_MARGIN = 3
const S6_TEMPLATES = ['timeline', 'before-after', 'versus'] as const
const S6_FIXTURES: Record<(typeof S6_TEMPLATES)[number], GraphicSpec> = (() => {
  const all = (JSON.parse(readFileSync(new URL('../fixtures/graphics/specs.json', import.meta.url), 'utf8')) as { specs: { id: string; spec: GraphicSpec }[] }).specs
  const of = (id: string): GraphicSpec => {
    const f = all.find((e) => e.id === `${id}-en`)
    if (!f) throw new Error(`specs.json has no ${id}-en`)
    return f.spec
  }
  return { timeline: of('timeline'), 'before-after': of('before-after'), versus: of('versus') }
})()

/** The red footage on V1 at `shape`, captions off, the clean look, and `spec` on V2 from S6_START, landed as the store lands a graphic. */
function s6Project(shot: string, shape: P1Shape, spec: GraphicSpec): { project: Project; duration: number } {
  const empty = emptyProject('graphic-step6')
  const red: MediaAsset = {
    id: 'red', path: shot, name: 'red.mp4', kind: 'video', durationFrames: S6_SHOT_FRAMES, ...P1_SHOT, fps: FPS, hasVideo: true, hasAudio: false, size: 1
  }
  const duration = Math.round(spec.seconds * FPS)
  const size = P1_SHAPES[shape]
  const drawn = drawnGraphicAsset('g', size.width, size.height, Math.max(duration, FPS * 10), `${spec.data.template} — graphic`)
  const transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }
  const color = { brightness: 0, contrast: 1, saturation: 1 }
  const project: Project = {
    ...empty,
    settings: { ...empty.settings, ...size, fps: FPS },
    captions: { enabled: false, styleId: empty.captions.styleId },
    graphics: { styleId: CLEAN_GRAPHIC_STYLE.id, sound: true },
    assets: [red, drawn],
    clips: [
      { id: 'red', assetId: 'red', trackId: 'v1', start: 0, duration: S6_SHOT_FRAMES, inPoint: 0, volume: 1, transform, color },
      { id: 'g', assetId: drawn.id, trackId: 'v2', start: S6_START, duration, inPoint: 0, volume: 1, transform, color, keyframes: graphicExitKeys(duration, FPS), graphic: spec, generatedBy: { rule: CLIPS_GRAPHIC_RULE, reason: 'step 6 render check' } }
    ]
  }
  return { project, duration }
}

/** The grey a shape item is painted in, under the white of words and strokes: luma far from the red's (about 81) and the white's alike. */
const S6_GREY = 150
/** Luma at or above this is a shape's grey or a word's white; under it, the red base. */
const S6_SHAPE_FLOOR = 115

/**
 * The fake `Bakers.graphic` of this case: `libBakers`' (the real drawer's list
 * at each moving frame, the box route cropped to `graphicBox`), but each
 * shape item (a panel, the reveal, a dot) a box of S6_GREY and each word and
 * stroke a white box over them, so a word that arrives over its panel shows.
 */
function s6Bakers(dir: string, asks: P1Ask[]): Bakers {
  const lib = libBakers(dir, asks)
  return {
    ...lib,
    graphic: async (spec, style, key, width, height, frames, fps, targetsAt, boxAllowed) => {
      const ask: P1Ask = { key, width, height, frames, fps, boxAllowed, box: null, seq: '' }
      asks.push(ask)
      const size = { width, height }
      const moving = graphicMovingFrames(spec, style, fps, frames)
      const box = boxAllowed ? graphicBox(spec, style, fps, frames, size, LIB_MEASURE, targetsAt) : null
      if (boxAllowed && !box) return null
      const region = box ?? { x: 0, y: 0, width, height }
      const seq = join(dir, `${key}.seq`)
      await mkdir(seq, { recursive: true })
      for (let i = 0; i < moving; i++) {
        const rgba = Buffer.alloc(region.width * region.height * 4)
        const { shapes, words } = s6Masks(spec, i, size, region)
        for (let k = 0; k < region.width * region.height; k++) {
          const v = words[k] ? 255 : shapes[k] ? S6_GREY : -1
          if (v >= 0) rgba.fill(v, k * 4, k * 4 + 3), (rgba[k * 4 + 3] = 255)
        }
        await writeFile(join(seq, `${String(i).padStart(5, '0')}.png`), rgbaPng(region.width, region.height, rgba))
      }
      ask.box = box
      ask.seq = seq
      const pattern = join(seq, '%05d.png')
      return box ? { pattern, frames: moving, box } : { pattern, frames: moving }
    }
  }
}

/** What the drawer asks for at a local frame, in `region` of the frame: its shape items' boxes and its words' and strokes' (opacity above 0, `itemBounds`, whole pixels). */
function s6Masks(spec: GraphicSpec, local: number, size: { width: number; height: number }, region: Rect = { x: 0, y: 0, width: size.width, height: size.height }): { shapes: Uint8Array; words: Uint8Array } {
  const shapes = new Uint8Array(region.width * region.height)
  const words = new Uint8Array(region.width * region.height)
  for (const item of drawListAt(spec, CLEAN_GRAPHIC_STYLE, local, FPS, size, LIB_MEASURE).items) {
    if (!(item.opacity > 0)) continue
    const r = itemBounds(item, size, LIB_MEASURE)
    if (!r) continue
    const into = item.kind === 'shape' ? shapes : words
    for (let y = Math.max(Math.floor(r.y), region.y); y < Math.min(Math.ceil(r.y + r.height), region.y + region.height); y++) {
      for (let x = Math.max(Math.floor(r.x), region.x); x < Math.min(Math.ceil(r.x + r.width), region.x + region.width); x++) into[(y - region.y) * region.width + (x - region.x)] = 1
    }
  }
  return { shapes, words }
}

/** A summed-area table's window count: how many of a mask's pixels within `m` of (x, y) are set, and how many pixels the window holds. */
function s6Window(mask: Uint8Array, size: { width: number; height: number }): (x: number, y: number, m: number) => { n: number; of: number } {
  const { width, height } = size
  const sat = new Int32Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x]
      sat[(y + 1) * (width + 1) + x + 1] = sat[y * (width + 1) + x + 1] + row
    }
  }
  return (x, y, m) => {
    const x0 = Math.max(0, x - m), y0 = Math.max(0, y - m), x1 = Math.min(width, x + m + 1), y1 = Math.min(height, y + m + 1)
    return { n: sat[y1 * (width + 1) + x1] - sat[y0 * (width + 1) + x1] - sat[y1 * (width + 1) + x0] + sat[y0 * (width + 1) + x0], of: (x1 - x0) * (y1 - y0) }
  }
}

/**
 * Exported luma against what the drawer asks for, S6_MARGIN px in from and
 * clear of every edge: a word's white is white; clear of every word, nothing
 * is white; a shape's grey clear of every word is the grey (between
 * S6_SHAPE_FLOOR and white); clear of everything, the red base. How many of
 * each were read and how many failed.
 */
function s6Compare(luma: Buffer, masks: { shapes: Uint8Array; words: Uint8Array }, size: { width: number; height: number }) {
  const words = s6Window(masks.words, size)
  const shapes = s6Window(masks.shapes, size)
  const m = S6_MARGIN
  const out = { words: 0, wordsBad: 0, grey: 0, greyBad: 0, base: 0, baseBad: 0 }
  for (let y = m; y < size.height - m; y++) {
    for (let x = m; x < size.width - m; x++) {
      const v = luma[y * size.width + x]
      const w = words(x, y, m)
      const sh = shapes(x, y, m)
      if (w.n === w.of) {
        out.words++
        if (v < LIB_WHITE) out.wordsBad++
      } else if (w.n === 0 && sh.n === sh.of) {
        out.grey++
        if (v < S6_SHAPE_FLOOR || v >= LIB_WHITE) out.greyBad++
      } else if (w.n === 0 && sh.n === 0) {
        out.base++
        if (v >= S6_SHAPE_FLOOR) out.baseBad++
      }
    }
  }
  return out
}

interface S6Run {
  spec: GraphicSpec
  duration: number
  moving: number
  luma: Buffer[]
  asks: P1Ask[]
  notes: string[]
  /** Each frame read, local to the clip (−1 the frame before it starts), and why. */
  frames: { local: number; why: string }[]
}

describe('step 6, piece 1: timeline, before-after and versus drawn flat, through the export frame-exact at both shapes (docs/CLIPS.md §9, §6.11)', () => {
  let dir = ''
  const runs = {} as Record<string, Record<P1Shape, S6Run>>
  const lines: string[] = []

  beforeAll(async () => {
    dir = join(root, 'step6')
    await mkdir(dir, { recursive: true })
    const shot = await makeColour(join(dir, 'red.mp4'), 'red', P1_SHOT, S6_SHOT_FRAMES / FPS, FPS)
    for (const template of S6_TEMPLATES) {
      runs[template] = {} as Record<P1Shape, S6Run>
      const spec = S6_FIXTURES[template]
      for (const shape of P1_SHAPE_NAMES) {
        const { project, duration } = s6Project(shot, shape, spec)
        const out = join(dir, `${template}-${shape}`)
        await mkdir(out, { recursive: true })
        const asks: P1Ask[] = []
        const notes: string[] = []
        const canvas = P1_SHAPES[shape]
        const baked = await bakeForExport(project, canvas, s6Bakers(out, asks), (clip, err) => {
          notes.push(`${clip.id}: ${err instanceof Error ? err.message : String(err)}`)
        })
        const file = join(out, 'export.mp4')
        const plan = buildRenderPlan({ project: baked, outputPath: file, canvas })
        await writeFile(join(out, 'graph.txt'), plan.args.join(' ').replace(/;/g, ';\n'), 'utf8')
        await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
        const moving = graphicMovingFrames(spec, CLEAN_GRAPHIC_STYLE, FPS, duration)
        const exit = duration - Math.round(EXIT_S * FPS)
        // Each element's first frame on screen: the first frame any of its words is drawn with opacity above 0 that was not on the frame before
        // (its words, not its shapes: the reveal comes on at a width under a pixel, which paints nothing to tell apart).
        const frames: { local: number; why: string }[] = [{ local: -1, why: 'before the clip' }]
        const shown = (local: number): Set<string> =>
          new Set(drawListAt(spec, CLEAN_GRAPHIC_STYLE, local, FPS, canvas, LIB_MEASURE).items.filter((i) => i.kind === 'text' && i.opacity > 0).map((i) => i.id))
        let prev = shown(0)
        frames.push({ local: 0, why: 'the first frame' })
        for (let f = 1; f < moving; f++) {
          const now = shown(f)
          const came = [...now].filter((id) => !prev.has(id))
          if (came.length > 0) frames.push({ local: f - 1, why: `before ${came.join(', ')}` }, { local: f, why: `${came.join(', ')} first shown` })
          prev = now
        }
        spec.beats.forEach((b, i) => frames.push({ local: beatFrame(b, FPS), why: `beat ${i}` }))
        frames.push({ local: moving - 1, why: 'the last moving frame' }, { local: Math.min(moving + 2, exit - 1), why: 'held' })
        runs[template][shape] = { spec, duration, moving, luma: await lumaFrames(file, canvas, 'gray'), asks, notes, frames }
        for (const { local } of frames) {
          const g = S6_START + local
          await saveFrame(file, (g - 0.25) / FPS, join(out, `f${String(g).padStart(3, '0')}.png`))
        }
      }
    }
  }, 600_000)

  it('bakes each by the box route with no error, every frame exported, and each element comes on a frame of its own after the first', () => {
    for (const template of S6_TEMPLATES) {
      for (const shape of P1_SHAPE_NAMES) {
        const r = runs[template][shape]
        const at = `${template} ${shape}`
        expect(r.notes, `${at}: the export's onError`).toEqual([])
        expect(r.asks.map((a) => a.box !== null), `${at}: baked by the box route`).toEqual([true])
        expect(r.asks[0].frames, `${at}: the clip's frames asked`).toBe(r.duration)
        expect(r.luma.length, `${at}: frames exported`).toBe(S6_SHOT_FRAMES)
        // As many comings as elements: a beat each (the timeline's edges and the versus' divider are there from the first frame, at 0 drawn).
        expect(r.frames.filter((f) => f.why.endsWith('first shown')).length, `${at}: elements coming on`).toBeGreaterThanOrEqual(r.spec.beats.length)
      }
    }
  })

  it('on every frame read the export is the drawer’s own picture for that frame: its words white, its shapes grey, the red elsewhere; and the frame before an element comes differs from the frame it comes on', () => {
    for (const template of S6_TEMPLATES) {
      for (const shape of P1_SHAPE_NAMES) {
        const r = runs[template][shape]
        const size = P1_SHAPES[shape]
        const said: string[] = []
        const none = { shapes: new Uint8Array(size.width * size.height), words: new Uint8Array(size.width * size.height) }
        for (const { local, why } of r.frames) {
          const g = S6_START + local
          const c = s6Compare(r.luma[g], local < 0 ? none : s6Masks(r.spec, Math.min(local, r.moving - 1), size), size)
          const at = `${template} ${shape} frame ${g} (local ${local}, ${why})`
          if (local >= 0 && why !== 'the first frame' && !why.startsWith('before ')) expect(c.words, `${at}: word pixels read`).toBeGreaterThan(0)
          expect(c.wordsBad, `${at}: of ${c.words} pixels the drawer asks a word's white, not white`).toBe(0)
          expect(c.greyBad, `${at}: of ${c.grey} pixels the drawer asks a shape's grey, not grey`).toBe(0)
          expect(c.baseBad, `${at}: of ${c.base} pixels the drawer asks nothing of, not the red`).toBe(0)
          said.push(`${g} (${why}) ${c.words} white, ${c.grey} grey, ${c.base} base`)
        }
        // Sensitivity: the words before an element comes are not the words it comes on.
        const comings = r.frames.filter((x) => x.why.endsWith('first shown'))
        expect(comings.length, `${template} ${shape}: comings`).toBeGreaterThan(0)
        for (const f of comings) {
          const a = s6Masks(r.spec, f.local - 1, size).words
          const b = s6Masks(r.spec, f.local, size).words
          expect(a.some((v, i) => v !== b[i]), `${template} ${shape}: local ${f.local - 1} and ${f.local} differ`).toBe(true)
        }
        lines.push(`- ${template} ${shape}: ${said.join('; ')}`)
      }
    }
  })

  it('writes the README', async () => {
    await writeNote(dir, [
      '# graphic, step 6 piece 1: timeline, before-after and versus, flat, through the export (docs/CLIPS.md §9, §6.11)',
      '',
      `A red ${P1_SHOT.width}×${P1_SHOT.height} source (red.mp4, ${S6_SHOT_FRAMES} frames at ${FPS} fps) on V1, captions off, the clean look.`,
      `Each template's English fixture (specs.json: ${S6_TEMPLATES.map((t) => `${t}-en`).join(', ')}) on V2 from frame ${S6_START}, its exit keys as the store writes them;`,
      `the fake Bakers.graphic paints each item of the real drawer's list as a box of its bounds (node's 0.55 em measure), a shape in grey ${S6_GREY}, a word or a stroke white over it, the box route.`,
      `Each frame read is compared with the drawer's own list at that frame, ${S6_MARGIN} px in from and clear of each edge.`,
      '',
      '<template>-<shape>/  export.mp4, graph.txt, the PNG sequence, fNNN.png (each frame read, taken at (f − 0.25)/fps)',
      '',
      ...lines
    ])
  })
})

/* ------------------------------------------ phase 3: the screen card's hand-off */

/*
 * Phase 3 (docs/CLIPS.md §6.11 "Phase 3", §6.16 "The hand-off" and "The
 * export"): a screen card's hand-off through the real plan. A 3 s 16:9
 * recording (640×360, 30 fps) whose every frame is one flat grey of its own
 * (`p3Grey`: 20 greys 10 levels apart, so any frame within twenty of another
 * is told apart, a repeated or skipped frame by 10 levels), contained in a
 * 9:16 frame (360×640) on V2 over a red track on V1; a Tilt in card on V3
 * made by the store-side functions (`screenCardSpec`, `screenCardKeys` on the
 * recording, aligned as `realignScreenCards` leaves it), exported through
 * `bakeForExport` (whose drop strikes the card's keys, `strikeScreenCardKeys`),
 * `buildRenderPlan` and the bundled ffmpeg, its frames read back.
 *
 * The stand-in baker (node has no WebGL, and no decoder for the pull) draws
 * the REAL drawer's list (`drawListAt`, `drawScreenCard`) of every moving
 * frame with a painter of its own, the camera and the transforms ignored: a
 * `dim` as its colour at opacity × alpha, its hole left clear; an `image`
 * (the recording's frame, whose file the renderer's `screenTargetsAt` would
 * fill up to `L`; here a name, `rec-<f>`) as a card of `P3_CARD` at
 * `P3_CARD_ALPHA` × its opacity over its box, HALF-transparent on purpose,
 * so the recording under it shows whenever it is not hidden; the `bezel` as a
 * ring. So up to `L` the box reads the card over the dim over whatever the
 * recording's opacity key leaves beneath: red where the hold key hides the
 * recording, the recording's grey where it does not.
 */

const P3_CANVAS = { width: 360, height: 640 } as const
const P3_REC = { width: 640, height: 360 } as const
const P3_FRAMES = 90
/**
 * The recording sits at timeline frame `P3_REC_START` with `P3_REC_IN` frames
 * trimmed from its head, the card at the recording's start: so the timeline
 * frame, the frame within the clip and the source frame are three different
 * numbers, and a key or a pull counted from the wrong base is seen through
 * the real plan (a card and a recording both at frame 0 with no trim would
 * make the three the same, and pass either way).
 */
const P3_REC_START = 12
const P3_REC_IN = 7
/** The recording clip's length (the file less its trimmed head), the card's too; and the timeline's, the red track's. */
const P3_CLIP = P3_FRAMES - P3_REC_IN
const P3_TIMELINE = P3_REC_START + P3_CLIP
const P3_PERIOD = 20
const p3Grey = (i: number): number => 50 + 10 * (i % P3_PERIOD)
/** Hand-derived: `landingFrame(30)` = round(1.0 × 30); the card's moving frames under clean, L + 1 + round(SETTLE_S × 30). */
const P3_L = 30
const P3_MOVING = 46
const P3_CARD: readonly [number, number, number] = [40, 40, 200]
const P3_CARD_ALPHA = 0.4
/** Readings this far clear of the box's edges (H.264's smear and the bezel), as phase 1's. */
const P3_MARGIN = 16
/** A region's mean colour against what it should be, per channel. */
const P3_LEVELS = 5
/** The two readings a frame is told apart by (the recording hidden, or showing) are at least this far apart: the check can see the difference it looks for. */
const P3_APART = 12

type RGB = readonly [number, number, number]
const hexRgb = (hex: string): RGB => {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
/** `top` (straight colour, alpha 0..1) over an opaque `under`, rounded as an 8-bit picture is. */
const overRgb = (top: RGB, alpha: number, under: RGB): RGB => top.map((c, k) => Math.round(c * alpha + under[k] * (1 - alpha))) as unknown as RGB
const p3Dist = (a: RGB, b: RGB): number => Math.max(...a.map((c, k) => Math.abs(c - b[k])))

interface P3Pixel {
  rgb: RGB
  alpha: number
}

/**
 * The stand-in's picture of one list: premultiplied accumulation in floats,
 * written straight. The camera and every transform are ignored (a stand-in:
 * what is read is which items the drawer emits on which frame, and the dim's
 * hole). Returns the RGBA bytes and a sampler for the expected readings.
 */
function p3Paint(list: { items: DrawItem[] }, size: { width: number; height: number }): { rgba: Buffer; at: (x: number, y: number) => P3Pixel } {
  const n = size.width * size.height
  const pr = new Float64Array(n)
  const pg = new Float64Array(n)
  const pb = new Float64Array(n)
  const pa = new Float64Array(n)
  const over = (k: number, c: RGB, a: number): void => {
    pr[k] = c[0] * a + pr[k] * (1 - a)
    pg[k] = c[1] * a + pg[k] * (1 - a)
    pb[k] = c[2] * a + pb[k] * (1 - a)
    pa[k] = a + pa[k] * (1 - a)
  }
  const inRect = (r: Rect, x: number, y: number): boolean => x + 0.5 >= r.x && x + 0.5 < r.x + r.width && y + 0.5 >= r.y && y + 0.5 < r.y + r.height
  for (const item of list.items) {
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        const k = y * size.width + x
        if (item.kind === 'dim') {
          if (item.hole && inRect(item.hole.box, x, y)) continue
          over(k, hexRgb(item.color), item.opacity * item.alpha)
        } else if (item.kind === 'image') {
          if (inRect(item.box, x, y)) over(k, P3_CARD, P3_CARD_ALPHA * item.opacity)
        } else if (item.kind === 'stroke' && item.id === 'bezel') {
          // The bezel's ring: its box from the path's numbers (bezelPath: "M x y H x2 V y2 H x Z"), a pixel's centre within half its width of an edge.
          const [x0, y0, x1, y1] = (item.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
          const half = Math.max(1, item.width) / 2
          const px = x + 0.5
          const py = y + 0.5
          const near =
            px >= x0 - half && px <= x1 + half && py >= y0 - half && py <= y1 + half && !(px > x0 + half && px < x1 - half && py > y0 + half && py < y1 - half)
          if (near) over(k, hexRgb(item.color), item.opacity)
        }
      }
    }
  }
  const rgba = Buffer.alloc(n * 4)
  for (let k = 0; k < n; k++) {
    const a = pa[k]
    rgba[k * 4 + 3] = Math.round(a * 255)
    if (a > 0) {
      rgba[k * 4] = Math.round(pr[k] / a)
      rgba[k * 4 + 1] = Math.round(pg[k] / a)
      rgba[k * 4 + 2] = Math.round(pb[k] / a)
    }
  }
  return {
    rgba,
    at: (x, y) => {
      const k = (y * size.width + x) * 4
      return { rgb: [rgba[k], rgba[k + 1], rgba[k + 2]], alpha: rgba[k + 3] / 255 }
    }
  }
}

/** What the export asked the stand-in for, the pictures it painted (by card frame), and where it wrote them. */
interface P3Ask {
  frames: number
  footage: { first: number; count: number; path: string; inPoint: number } | null
  seq: string
  pngs: number
  /** Per moving frame, the stand-in's pixel at the box's centre and in the band above the box. */
  inBox: P3Pixel[]
  above: P3Pixel[]
  /** The ids the drawer emitted per moving frame. */
  ids: string[][]
}

function p3Bakers(dir: string, asks: P3Ask[], route: 'draw' | 'null'): Bakers {
  const none = (what: string) => async (): Promise<never> => {
    throw new Error(`the phase 3 project has no ${what}`)
  }
  return {
    moment: none('moment'),
    text: none('text'),
    textSequence: async () => null,
    solid: none('colour card'),
    title: none('title'),
    paper: none('paper'),
    carousel: none('carousel'),
    graphic: async (spec, style, key, width, height, frames, fps, targetsAt, _boxAllowed, footage) => {
      const ask: P3Ask = { frames, footage: footage ? { first: footage.first, count: footage.count, path: footage.path, inPoint: footage.inPoint } : null, seq: '', pngs: 0, inBox: [], above: [], ids: [] }
      asks.push(ask)
      if (route === 'null') return null
      const size = { width, height }
      const L = landingFrame(fps)
      // As the renderer's screenTargetsAt fills them: the pulled frame's file up to L, null after.
      const filled = (f: number): GraphicTargets => {
        const t = targetsAt(f)
        return f <= L && t.screen ? { ...t, screen: { box: t.screen.box, file: `rec-${f}` } } : t
      }
      const box = targetsAt(0).screen?.box
      if (!box) throw new Error('the stand-in found no card box')
      const cx = Math.floor(box.x + box.width / 2)
      const cy = Math.floor(box.y + box.height / 2)
      const moving = graphicMovingFrames(spec, style, fps, frames)
      const seq = join(dir, `${key}.seq`)
      await mkdir(seq, { recursive: true })
      for (let f = 0; f < moving; f++) {
        const list = drawListAt(spec, style, f, fps, size, NO_TEXT, filled(f))
        const painted = p3Paint(list, size)
        ask.inBox.push(painted.at(cx, cy))
        ask.above.push(painted.at(cx, Math.floor(box.y / 2)))
        ask.ids.push(list.items.map((i) => i.id))
        await writeFile(join(seq, `${String(f).padStart(5, '0')}.png`), rgbaPng(width, height, painted.rgba))
      }
      ask.seq = seq
      ask.pngs = (await readdir(seq)).filter((name) => /^\d{5}\.png$/.test(name)).length
      return { pattern: join(seq, '%05d.png'), frames: moving }
    }
  }
}

/** The recording: every frame its own flat grey, written as PNGs and encoded by the bundled ffmpeg (image2 and libx264, both long before the 2018 floor). */
async function p3Recording(dir: string): Promise<string> {
  const frames = join(dir, 'rec-frames')
  await mkdir(frames, { recursive: true })
  for (let i = 0; i < P3_FRAMES; i++) {
    const g = p3Grey(i)
    const rgba = Buffer.alloc(P3_REC.width * P3_REC.height * 4)
    for (let k = 0; k < rgba.length; k += 4) {
      rgba[k] = g
      rgba[k + 1] = g
      rgba[k + 2] = g
      rgba[k + 3] = 255
    }
    await writeFile(join(frames, `${String(i).padStart(5, '0')}.png`), rgbaPng(P3_REC.width, P3_REC.height, rgba))
  }
  const file = join(dir, 'recording.mp4')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(FPS), '-start_number', '0', '-i', join(frames, '%05d.png'), '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file])
  return file
}

/** The red track, the recording on V2 with the card's two keys, and the card on V3, as the store leaves them. */
function p3Project(red: string, recordingFile: string): { project: Project; recording: Clip; card: Clip } {
  const empty = emptyProject('graphic-phase-3')
  const redAsset: MediaAsset = { id: 'red', path: red, name: 'red.mp4', kind: 'video', durationFrames: P3_TIMELINE, ...P3_CANVAS, fps: FPS, hasVideo: true, hasAudio: false, size: 1 }
  const recAsset: MediaAsset = { id: 'rec', path: recordingFile, name: 'recording.mp4', kind: 'video', durationFrames: P3_FRAMES, ...P3_REC, fps: FPS, hasVideo: true, hasAudio: false, size: 1 }
  const drawn = drawnGraphicAsset('card', P3_CANVAS.width, P3_CANVAS.height, P3_CLIP, 'screen card — graphic')
  const clip = (over: Partial<Clip> & Pick<Clip, 'id' | 'assetId' | 'trackId' | 'start' | 'duration'>): Clip => ({
    inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
  })
  const bare = clip({ id: 'rec', assetId: 'rec', trackId: 'v2', start: P3_REC_START, duration: P3_CLIP, inPoint: P3_REC_IN })
  const card = clip({ id: 'card', assetId: drawn.id, trackId: 'v3', start: P3_REC_START, duration: P3_CLIP, graphic: screenCardSpec(bare, 'tilt-in', FPS) })
  const recording: Clip = { ...bare, keyframes: { opacity: screenCardKeys(card, bare, FPS) } }
  const v3 = { id: 'v3', kind: 'video' as const, name: 'V3', muted: false, hidden: false, locked: false }
  const tracks = [...empty.tracks.filter((t) => t.kind === 'video'), v3, ...empty.tracks.filter((t) => t.kind !== 'video')]
  const project: Project = {
    ...empty,
    tracks,
    settings: { ...empty.settings, ...P3_CANVAS, fps: FPS },
    captions: { enabled: false, styleId: empty.captions.styleId },
    assets: [redAsset, recAsset, drawn],
    clips: [clip({ id: 'red', assetId: 'red', trackId: 'v1', start: 0, duration: P3_TIMELINE }), recording, card]
  }
  return { project, recording, card }
}

interface P3Export {
  rgb: Buffer[]
  asks: P3Ask[]
  notes: string[]
  baked: Project
}

async function p3Export(dir: string, name: string, project: Project, route: 'draw' | 'null'): Promise<P3Export> {
  const out = join(dir, name)
  await mkdir(out, { recursive: true })
  const asks: P3Ask[] = []
  const notes: string[] = []
  const baked = await bakeForExport(project, P3_CANVAS, p3Bakers(out, asks, route), (clip, err) => {
    notes.push(`${clip.id}: ${err instanceof Error ? err.message : String(err)}`)
  })
  const file = join(out, 'export.mp4')
  const plan = buildRenderPlan({ project: baked, outputPath: file, canvas: P3_CANVAS })
  await writeFile(join(out, 'graph.txt'), plan.args.join(' ').replace(/;/g, ';\n'), 'utf8')
  await run(FFMPEG, plan.args, { maxBuffer: 64 * 1024 * 1024 })
  // Export (timeline) frames: before the card, and around the card's landing. Never a negative seek (the 2018 build's first).
  for (const f of [0, P3_REC_START + P3_L - 1, P3_REC_START + P3_L, P3_REC_START + P3_L + 1, P3_REC_START + P3_L + 2, P3_REC_START + P3_MOVING + 5]) {
    await saveFrame(file, Math.max(0, (f - 0.25) / FPS), join(out, `f${String(f).padStart(3, '0')}.png`))
  }
  return { rgb: await lumaFrames(file, P3_CANVAS, 'rgb24'), asks, notes, baked }
}

/** A region's mean colour on one RGB frame. */
function p3Mean(frame: Buffer, r: Rect): RGB {
  const sum = [0, 0, 0]
  let n = 0
  for (let y = r.y; y < r.y + r.height; y++) {
    for (let x = r.x; x < r.x + r.width; x++) {
      const at = (y * P3_CANVAS.width + x) * 3
      for (let c = 0; c < 3; c++) sum[c] += frame[at + c]
      n++
    }
  }
  return sum.map((s) => s / Math.max(1, n)) as unknown as RGB
}

/** The recording's frame a mean grey reads as: the nearest of the twenty greys, and how far it is from it. */
function p3Nearest(mean: RGB): { index: number; off: number } {
  let best = { index: -1, off: Infinity }
  for (let i = 0; i < P3_PERIOD; i++) {
    const off = p3Dist(mean, [p3Grey(i), p3Grey(i), p3Grey(i)])
    if (off < best.off) best = { index: i, off }
  }
  return best
}

describe('phase 3: the screen card’s hand-off through the real plan (docs/CLIPS.md §6.11, §6.16)', () => {
  let dir = ''
  let drawnRun: P3Export
  let nullRun: P3Export
  let parts: ReturnType<typeof p3Project>
  let box: Rect
  let inside: Rect
  let above: Rect
  const lines: string[] = []

  beforeAll(async () => {
    dir = join(root, 'phase3')
    await mkdir(dir, { recursive: true })
    const red = await makeColour(join(dir, 'red.mp4'), 'red', P3_CANVAS, P3_TIMELINE / FPS, FPS)
    const recording = await p3Recording(dir)
    parts = p3Project(red, recording)
    box = graphicTargetsAt(parts.project, parts.card, parts.card.graphic!, 0, P3_CANVAS).screen!.box
    expect(box.width, 'the card found its box').toBeGreaterThan(0)
    inside = { x: Math.ceil(box.x) + P3_MARGIN, y: Math.ceil(box.y) + P3_MARGIN, width: Math.floor(box.width) - 2 * P3_MARGIN, height: Math.floor(box.height) - 2 * P3_MARGIN }
    above = { x: P3_MARGIN, y: P3_MARGIN, width: P3_CANVAS.width - 2 * P3_MARGIN, height: Math.floor(box.y) - 2 * P3_MARGIN }
    drawnRun = await p3Export(dir, 'card', parts.project, 'draw')
    nullRun = await p3Export(dir, 'card-null', parts.project, 'null')
  }, 600_000)

  it('is the store’s card: its spec, its two keys on the recording (0 held at 0, 1 at L + 1), aligned as realign leaves it; L and the moving frames hand-derived', () => {
    expect(landingFrame(FPS)).toBe(P3_L)
    expect(graphicMovingFrames(parts.card.graphic!, CLEAN_GRAPHIC_STYLE, FPS, P3_CLIP)).toBe(P3_MOVING)
    // A key counts from the recording's own start (the card is at it): 0 and L + 1, never the timeline's 12 and 43.
    expect(parts.recording.start).toBe(P3_REC_START)
    expect(parts.recording.inPoint).toBe(P3_REC_IN)
    expect(parts.recording.keyframes?.opacity).toEqual([{ frame: 0, value: 0, ease: 'hold' }, { frame: P3_L + 1, value: 1 }])
    expect(realignScreenCards(parts.project, parts.project)).toBe(parts.project)
    // The card's box is the recording contained in the 9:16 frame: the whole width, a band in the middle.
    expect(box.x).toBe(0)
    expect(box.width).toBe(P3_CANVAS.width)
    expect(box.height).toBeCloseTo((P3_CANVAS.width * P3_REC.height) / P3_REC.width, 6)
    expect(inside.height).toBeGreaterThan(100)
    expect(above.height).toBeGreaterThan(100)
  })

  it('bakes the card’s moving frames only (L + 1 + the settle, never the clip’s), asks the pull for frames 0..L, and the drawer’s image is there up to L and gone after', () => {
    expect(drawnRun.notes).toEqual([])
    expect(drawnRun.asks).toHaveLength(1)
    const ask = drawnRun.asks[0]
    expect(ask.frames).toBe(P3_CLIP)
    expect(ask.pngs).toBe(P3_MOVING)
    // The pull from the card's first frame within the clip (0, not the timeline's 12), the trim handed on for the pre-pass to apply.
    expect(ask.footage).toEqual({ first: 0, count: P3_L + 1, path: parts.project.assets.find((a) => a.id === 'rec')!.path, inPoint: P3_REC_IN })
    ask.ids.forEach((ids, f) => expect(ids.includes('screen'), `frame ${f}: the image`).toBe(f <= P3_L))
    expect(drawnRun.rgb).toHaveLength(P3_TIMELINE)
  })

  it('before the recording and its card start, the export is the red track alone', () => {
    for (let t = 0; t < P3_REC_START; t++) {
      expect(p3Dist(p3Mean(drawnRun.rgb[t], inside), RED), `frame ${t}: the box is red`).toBeLessThanOrEqual(P3_LEVELS)
      expect(p3Dist(p3Mean(drawnRun.rgb[t], above), RED), `frame ${t}: above the box is red`).toBeLessThanOrEqual(P3_LEVELS)
    }
  })

  it('up to L the box shows the card over the red beneath, never the recording (the hold key hides it), and at L the card’s frame', () => {
    const ask = drawnRun.asks[0]
    for (let f = 0; f <= P3_L; f++) {
      const t = P3_REC_START + f
      const source = P3_REC_IN + f
      const card = ask.inBox[f]
      const hidden = overRgb(card.rgb, card.alpha, RED)
      const showing = overRgb(card.rgb, card.alpha, [p3Grey(source), p3Grey(source), p3Grey(source)])
      // The check can tell the two apart on this frame, or it reads nothing.
      expect(p3Dist(hidden, showing), `card frame ${f}: hidden and showing apart`).toBeGreaterThan(P3_APART)
      const mean = p3Mean(drawnRun.rgb[t], inside)
      lines.push(`export frame ${t} (card frame ${f}): the box ${mean.map((c) => c.toFixed(1)).join(',')}, the card over red ${hidden.join(',')}, over the recording ${showing.join(',')}`)
      expect(p3Dist(mean, hidden), `export frame ${t} (card frame ${f}): the box is the card over red`).toBeLessThanOrEqual(P3_LEVELS)
    }
  })

  it('from L + 1 the box shows the recording’s own frame through the hole: the right source frame, none repeated, none skipped', () => {
    for (let f = P3_L + 1; f < P3_CLIP; f++) {
      const t = P3_REC_START + f
      // The source frame under card frame f: the trim's 7 on from the clip's own frame.
      const want = (P3_REC_IN + f) % P3_PERIOD
      const read = p3Nearest(p3Mean(drawnRun.rgb[t], inside))
      lines.push(`export frame ${t} (card frame ${f}): the box reads grey index ${read.index} (want ${want}), ${read.off.toFixed(1)} off`)
      expect(read.index, `export frame ${t} (card frame ${f}): the recording's frame`).toBe(want)
      expect(read.off, `export frame ${t} (card frame ${f}): the recording's grey`).toBeLessThanOrEqual(P3_LEVELS)
    }
  })

  it('outside the box the dim over the red, fading in to L, the same dim after it, through the hold', () => {
    const ask = drawnRun.asks[0]
    const held = ask.above[ask.above.length - 1]
    const dimmed = overRgb(held.rgb, held.alpha, RED)
    expect(p3Dist(dimmed, RED), 'the dim is there').toBeGreaterThan(P3_APART)
    // It fades in: none on the card's first frame, part-way at half the landing, whole at L, the held dim's.
    const half = Math.round(P3_L / 2)
    expect(ask.above[0].alpha, 'no dim on frame 0').toBe(0)
    expect(ask.above[half].alpha, 'the dim rising by half the landing').toBeGreaterThan(0)
    expect(ask.above[half].alpha, 'the dim not whole by half the landing').toBeLessThan(ask.above[P3_L].alpha)
    expect(ask.above[P3_L], 'the dim whole at L').toEqual(held)
    for (let f = 0; f < P3_CLIP; f++) {
      const t = P3_REC_START + f
      const stand = ask.above[Math.min(f, ask.above.length - 1)]
      const want = overRgb(stand.rgb, stand.alpha, RED)
      expect(p3Dist(p3Mean(drawnRun.rgb[t], above), want), `export frame ${t} (card frame ${f}): above the box`).toBeLessThanOrEqual(P3_LEVELS)
      if (f > P3_L) expect(want, `card frame ${f}: the held dim`).toEqual(dimmed)
    }
  })

  it('a card whose bake answers null is dropped with its note AND its keys struck: the export is the plain recording from frame 0', () => {
    expect(nullRun.notes).toEqual(['card: the graphic could not be drawn'])
    expect(nullRun.baked.clips.map((c) => c.id)).toEqual(['red', 'rec'])
    // The picture first, so a strike skipped fails on the frames themselves, not only on the copy's keys.
    for (let f = 0; f < P3_CLIP; f++) {
      const t = P3_REC_START + f
      const read = p3Nearest(p3Mean(nullRun.rgb[t], inside))
      expect(read.index, `export frame ${t} (clip frame ${f}): the recording's frame`).toBe((P3_REC_IN + f) % P3_PERIOD)
      expect(read.off, `export frame ${t} (clip frame ${f}): the recording's grey`).toBeLessThanOrEqual(P3_LEVELS)
      expect(p3Dist(p3Mean(nullRun.rgb[t], above), RED), `export frame ${t}: no dim`).toBeLessThanOrEqual(P3_LEVELS)
    }
    expect(nullRun.baked.clips.find((c) => c.id === 'rec')!.keyframes?.opacity ?? []).toEqual([])
  })

  it('writes the README', async () => {
    await writeNote(dir, [
      "# graphic, phase 3: the screen card's hand-off through the real plan (docs/CLIPS.md §6.11, §6.16)",
      '',
      `A red ${P3_CANVAS.width}×${P3_CANVAS.height} track (red.mp4, ${P3_TIMELINE} frames) on V1; a ${P3_REC.width}×${P3_REC.height} recording (recording.mp4, ${P3_FRAMES} frames at ${FPS} fps, frame i a flat grey 50 + 10·(i mod ${P3_PERIOD})) on V2,`,
      `at timeline frame ${P3_REC_START} with its first ${P3_REC_IN} frames trimmed (so card frame f is export frame ${P3_REC_START} + f and source frame ${P3_REC_IN} + f),`,
      `contained in the 9:16 frame (the card's box ${JSON.stringify(box)}); a Tilt in screen card on V3 spanning it (screenCardSpec), the recording carrying screenCardKeys' two keys (0 held at 0, 1 at L + 1 = ${P3_L + 1}).`,
      `Exported through bakeForExport, buildRenderPlan and the bundled ffmpeg, with a stand-in Bakers.graphic that paints the real drawer's list of each of the ${P3_MOVING} moving frames:`,
      `a dim as itself (its hole clear), the image item as a card of rgb(${P3_CARD.join(',')}) at ${P3_CARD_ALPHA} × its opacity over its box (half-transparent, so a recording left showing under it is seen), the bezel as a ring; camera and transforms ignored.`,
      `Readings: means over the box less ${P3_MARGIN} px and over the band above it, within ${P3_LEVELS} levels per channel.`,
      '',
      'card/       export.mp4, graph.txt, card-export.seq/ (the stand-in PNGs), fNNN.png (export frame NNN, taken at (f − 0.25)/fps, at least 0)',
      "card-null/  the card's bake answering null: dropped with its note, its keys struck, the plain recording from frame 0",
      '',
      ...lines
    ])
  })
})
