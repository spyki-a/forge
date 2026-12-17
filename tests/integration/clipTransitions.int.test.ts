import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import { captionBand, concatList, planBakeOf } from '@shared/captions/bake'
import { layoutText } from '@shared/render/textLayout'
import { emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Segment, Word } from '@shared/transcript'
import { CARD_TRANSITION_ID, joinCard } from '@shared/bestclips/transitions'
import { clearCaptionFrames, prepareCaptions, writeCaptionFrame, writeCaptionList } from '../../src/main/captions'
import { newExportId } from '@shared/render/exportId'
import { ciNotice, oneLine } from './helperDiag'
import { FFMPEG, outputDir, run, saveFrame, writeNote } from './output'

/** This file's own caption folder (caption-bake/<id>/): files run side by side and no longer share one. */
const bakeId = newExportId()

/*
 * THE RENDER CHECKS for the clip maker's transitions (lane 4, piece 2), into
 * tests/output/clip-transitions/, through the real export path. Every file is
 * made here; every word is made up. Runs on both CI runners: the 2018 Windows
 * build is where it counts. Nothing new reaches ffmpeg — a dissolve is an
 * overlap plus the registry's alpha fade, the captions are the `ass` filter or
 * the bake's concat and overlay, each already rendered on that build.
 *
 * 1. THE BLEND (design 4). One made-up file, red for its first 3 s and blue
 *    for its last 3; two stretches of it placed as two cards' clips would be
 *    — 0 to 2 s (red) at frame 0, 4 to 6 s (blue) at frame 60, butted — and
 *    the step's own `joinCard` anchors the dissolve: the frame in the middle
 *    of the overlap is a blend of both, the frames outside it each clip's own,
 *    the blue clip still starts at 2 s, and the export is as long as before.
 *
 * 2. CAPTIONS NEVER DOUBLE (design 5), on BOTH routes, over a dark grey file
 *    with a made-up transcript of three-word lines: A shows 0 to 2 s of it,
 *    B 4 to 6 s from frame 60, the dissolve anchored, which lengthens A to
 *    2.33 s — over a line nobody picked (2.0 to 2.3 s of the file). B's first
 *    word is at 4.2 s of the file, frame 66. Read at frame 63 (in the overlap,
 *    before B's first word): nothing on either route (without the rule,
 *    libass and the bake both drew A's unpicked line there); at frame 68 (in
 *    the overlap, B speaking): libass one line's height (without the rule,
 *    A's unpicked line stacked over B's), the bake B's line only. And outside
 *    the overlap each clip's own line (frames 15 and 75).
 *    libass: main's `prepareCaptions` writes the .ass, the plan burns it.
 *    The bake: buildCaptionLayers → planBakeOf → main's writeCaptionFrame /
 *    writeCaptionList → `captionOverlay`, the painting stood in (as
 *    captionLooks.int's is): each layer's block painted RED when the layer is
 *    the outgoing clip's (its id, `cap-A-…`), GREEN when the incoming clip's.
 */

const FPS = 30
const W = 320
const H = 240
const SIZE = { width: 540, height: 960 }
const BLEND = 10

let dir = ''
const notes: string[] = []
const fontsDir = resolve(__dirname, '../../assets/fonts')
const savedUserData = process.env.FORGE_TEST_USERDATA
const savedFontsDir = process.env.FORGE_FONTS_DIR

function clip(over: Partial<Clip> & Pick<Clip, 'id' | 'assetId' | 'start' | 'inPoint' | 'duration'>): Clip {
  return { trackId: 'v1', volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over }
}

function video(id: string, path: string, seconds: number, size: { width: number; height: number }): MediaAsset {
  return { id, path, name: id, kind: 'video', durationFrames: seconds * FPS, width: size.width, height: size.height, fps: FPS, hasVideo: true, hasAudio: false, size: 0 }
}

/** Every frame of a render, as RGB. */
async function frames(file: string, size: { width: number; height: number }): Promise<{ buf: Buffer; count: number }> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 1024 * 1024 * 1024
  })
  const buf = stdout as unknown as Buffer
  return { buf, count: Math.floor(buf.length / (size.width * size.height * 3)) }
}

/* ------------------------------------------------------------------ 1. the blend */

describe('the clip maker’s dissolve, rendered', () => {
  let out = ''
  let before: Project
  let after: Project

  beforeAll(async () => {
    dir = await outputDir('clip-transitions')
    const media = join(dir, 'media')
    await mkdir(media, { recursive: true })
    const source = join(media, 'red-then-blue.mp4')
    // Two colour sources joined by concat: both far older than the 2018 floor.
    await run(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', `color=c=red:size=${W}x${H}:rate=${FPS}:duration=3`,
      '-f', 'lavfi', '-i', `color=c=blue:size=${W}x${H}:rate=${FPS}:duration=3`,
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source
    ])
    const base = emptyProject()
    before = {
      ...base,
      settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
      assets: [video('file', source, 6, { width: W, height: H })],
      clips: [clip({ id: 'a', assetId: 'file', start: 0, inPoint: 0, duration: 60 }), clip({ id: 'b', assetId: 'file', start: 60, inPoint: 120, duration: 60 })]
    }
    const joined = joinCard(before, { clipId: 'b', placed: ['a', 'b'] })
    expect(joined.kind).toBe('joined')
    after = joined.project
    out = join(dir, 'dissolve.mp4')
    await run(FFMPEG, buildRenderPlan({ project: after, outputPath: out }).args, { maxBuffer: 64 * 1024 * 1024 })
    for (const f of [55, 65, 75]) await saveFrame(out, (f + 0.5) / FPS, join(dir, `dissolve-frame${f}.png`))
  }, 180_000)

  it('the middle of the overlap is a blend of both clips; outside it each clip is its own; nothing moved; the length is unchanged', async () => {
    const b = after.clips.find((c) => c.id === 'b')!
    expect(b.transitionIn).toEqual({ id: CARD_TRANSITION_ID, durationFrames: BLEND })
    expect(b.start).toBe(60)
    expect(projectDuration(after)).toBe(projectDuration(before))
    const { buf, count } = await frames(out, { width: W, height: H })
    const centre = (f: number): [number, number, number] => {
      const i = f * W * H * 3 + ((H / 2) * W + W / 2) * 3
      return [buf[i], buf[i + 1], buf[i + 2]]
    }
    const [early, mid, late] = [centre(55), centre(65), centre(75)]
    const said = oneLine(`frames ${count}; frame 55 ${early}; frame 65 ${mid}; frame 75 ${late}`, 400)
    notes.push(`- the dissolve: ${said}`)
    // The export is the project's length: 120 frames, as it was before the blend.
    expect(count, said).toBe(projectDuration(before))
    expect(early[0], said).toBeGreaterThan(200)
    expect(early[2], said).toBeLessThan(60)
    expect(late[2], said).toBeGreaterThan(200)
    expect(late[0], said).toBeLessThan(60)
    // Half way through the blend: a good part of each.
    expect(mid[0], said).toBeGreaterThan(70)
    expect(mid[2], said).toBeGreaterThan(70)
  }, 180_000)
})

/* ------------------------------------------------------------- 2. the captions */

/** Three-word lines (one segment each) of made-up words, at these starts in seconds, each word `ms` long. */
function lines(starts: { at: number; ms: number }[]): { words: Word[]; segments: Segment[] } {
  const words: Word[] = []
  const segments: Segment[] = []
  for (const [n, { at, ms }] of starts.entries()) {
    const first = words.length
    for (let k = 0; k < 3; k++) {
      const startMs = Math.round(at * 1000) + k * ms
      words.push({ index: words.length, text: ['go', 'up', 'on'][k], startMs, endMs: startMs + ms, confidence: 1 })
    }
    segments.push({ id: `s${n}`, text: 'go up on', startMs: words[first].startMs, endMs: words[words.length - 1].endMs, wordStart: first, wordEnd: words.length - 1 })
  }
  return { words, segments }
}

/** A at 0–2 s of the file, B at 4–6 s from frame 60, the Clip it dissolve anchored between them. */
function captionProject(source: string): Project {
  const { words, segments } = lines([
    { at: 0.2, ms: 200 },
    { at: 1.0, ms: 200 },
    // Past A's out point: the anchored blend lengthens A over it. Nobody picked it.
    { at: 2.0, ms: 100 },
    { at: 4.2, ms: 200 },
    { at: 5.0, ms: 200 }
  ])
  const base = emptyProject()
  const butted: Project = {
    ...base,
    settings: { width: SIZE.width, height: SIZE.height, fps: FPS, sampleRate: 48000 },
    tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
    assets: [video('grey', source, 8, SIZE)],
    clips: [clip({ id: 'A', assetId: 'grey', start: 0, inPoint: 0, duration: 60 }), clip({ id: 'B', assetId: 'grey', start: 60, inPoint: 120, duration: 60 })],
    transcripts: { grey: { assetId: 'grey', language: 'en', model: 'made-up', durationMs: 8000, words, segments } },
    captions: { enabled: true, styleId: 'pop', overrides: {} }
  }
  const joined = joinCard(butted, { clipId: 'B', placed: ['A', 'B'] })
  if (joined.kind !== 'joined') throw new Error(`the blend was not laid: ${joined.kind}`)
  return joined.project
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

const RED: [number, number, number, number] = [255, 0, 0, 255]
const GREEN: [number, number, number, number] = [0, 255, 0, 255]

/** The renderer's bakeCaptions, its painting stood in: each layer's block red for the outgoing clip's, green for the incoming one's. */
async function bake(project: Project): Promise<NonNullable<RenderRequest['captionOverlay']>> {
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
          return layer.id.startsWith('cap-A-') ? RED : GREEN
        })
      )
    )
  }
  const listPath = await writeCaptionList(bakeId, concatList(baked.plan, (q) => files[q]))
  return { listPath, y: band.y, height: band.height }
}

interface Ink {
  /** Caption-coloured pixels: libass's white and yellow; the bake's red and green. */
  light: number
  red: number
  green: number
  /** The rows with any ink, at least 3 pixels a row (inclusive), or -1. */
  top: number
  bottom: number
}

function inkAt(buf: Buffer, f: number): Ink {
  const at = f * SIZE.width * SIZE.height * 3
  let light = 0, red = 0, green = 0, top = -1, bottom = -1
  for (let y = 0; y < SIZE.height; y++) {
    let row = 0
    for (let x = 0; x < SIZE.width; x++) {
      const i = at + (y * SIZE.width + x) * 3
      const r = buf[i], g = buf[i + 1], b = buf[i + 2]
      if (r > 190 && g > 170 && b < 100) { light++; row++ } // yellow
      else if (r > 210 && g > 210 && b > 210) { light++; row++ } // white
      else if (r > 190 && g < 140 && b < 120) { red++; row++ }
      else if (g > 190 && r < 140 && b < 120) { green++; row++ }
    }
    if (row >= 3) {
      if (top < 0) top = y
      bottom = y
    }
  }
  return { light, red, green, top, bottom }
}

const rows = (i: Ink): number => (i.top < 0 ? 0 : i.bottom - i.top + 1)
const told = (i: Ink): string => `light ${i.light} red ${i.red} green ${i.green} rows ${i.top}-${i.bottom}`
const READ = [15, 63, 68, 75]

describe('captions never double in a transition, burned through the real export path', () => {
  const readings = new Map<string, Map<number, Ink>>()

  beforeAll(async () => {
    if (!dir) dir = await outputDir('clip-transitions')
    const media = join(dir, 'media')
    await mkdir(media, { recursive: true })
    const source = join(media, 'grey.mp4')
    await run(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
      '-i', `color=c=0x303030:s=${SIZE.width}x${SIZE.height}:r=${FPS}:d=8`,
      '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', source
    ])
    const project = captionProject(source)
    for (const route of ['libass', 'canvas'] as const) {
      process.env.FORGE_TEST_USERDATA = join(dir, 'userData', route)
      process.env.FORGE_FONTS_DIR = fontsDir
      const out = join(dir, `captions-${route}.mp4`)
      let request: Partial<RenderRequest>
      let cleanup = async (): Promise<void> => undefined
      if (route === 'canvas') request = { captionOverlay: await bake(project) }
      else {
        const prepared = await prepareCaptions(project, SIZE)
        if (!prepared) throw new Error('prepareCaptions burned nothing')
        cleanup = prepared.cleanup
        request = { subtitlesPath: prepared.subtitlesPath, fontsDir: prepared.fontsDir }
      }
      await run(FFMPEG, buildRenderPlan({ project, outputPath: out, canvas: SIZE, ...request }).args, { maxBuffer: 64 * 1024 * 1024 })
      await cleanup()
      const { buf } = await frames(out, SIZE)
      const map = new Map(READ.map((f) => [f, inkAt(buf, f)] as const))
      readings.set(route, map)
      for (const f of READ) await saveFrame(out, (f + 0.5) / FPS, join(dir, `captions-${route}-frame${f}.png`))
      notes.push(`- captions, ${route}: ${READ.map((f) => `frame ${f} ${told(map.get(f)!)}`).join('; ')}`)
    }
  }, 300_000)

  afterAll(async () => {
    if (savedUserData === undefined) delete process.env.FORGE_TEST_USERDATA
    else process.env.FORGE_TEST_USERDATA = savedUserData
    if (savedFontsDir === undefined) delete process.env.FORGE_FONTS_DIR
    else process.env.FORGE_FONTS_DIR = savedFontsDir
    if (!dir) return
    await writeNote(dir, [
      'The clip maker\'s transitions (lane 4, piece 2): the render checks.',
      'The dissolve: red 0-2 s then blue from frame 60, the Clip it dissolve anchored (10 frames): centre pixel RGB at frames 55, 65, 75.',
      'Captions: A 0-2 s, B 4-6 s from frame 60, A lengthened over an unpicked line (2.0-2.3 s). Frame 63: in the overlap, before B speaks; 68: in the overlap, B speaking; 15 and 75: outside it.',
      'The bake is stood in: the outgoing clip\'s lines red, the incoming one\'s green.',
      '',
      ...notes
    ])
    ciNotice('clip transitions: the readings', notes.join(' | '))
  })

  const why = (route: string): string => oneLine(`${route} (${process.platform}): ${READ.map((f) => `frame ${f} ${told(readings.get(route)!.get(f)!)}`).join('; ')}`, 1200)

  it('libass: each clip’s own line outside the overlap; in it, nothing before the incoming clip speaks, then its line alone', () => {
    const r = readings.get('libass')!
    expect(r.get(15)!.light, why('libass')).toBeGreaterThan(40)
    expect(r.get(75)!.light, why('libass')).toBeGreaterThan(40)
    // Before B's first word, inside the overlap: A's unpicked line is not drawn.
    expect(r.get(63)!.light, why('libass')).toBe(0)
    // B speaking inside the overlap: one line's height, as at frame 75 (two lines stacked would be about twice it).
    expect(r.get(68)!.light, why('libass')).toBeGreaterThan(40)
    expect(rows(r.get(68)!), why('libass')).toBeLessThan(rows(r.get(75)!) * 1.4)
  })

  it('the canvas bake: the outgoing clip’s line outside the overlap only; in it, nothing, then the incoming clip’s line alone', () => {
    const r = readings.get('canvas')!
    expect(r.get(15)!.red, why('canvas')).toBeGreaterThan(40)
    expect(r.get(15)!.green, why('canvas')).toBe(0)
    expect(r.get(75)!.green, why('canvas')).toBeGreaterThan(40)
    expect(r.get(75)!.red, why('canvas')).toBe(0)
    expect(r.get(63)!.red + r.get(63)!.green, why('canvas')).toBe(0)
    expect(r.get(68)!.green, why('canvas')).toBeGreaterThan(40)
    expect(r.get(68)!.red, why('canvas')).toBe(0)
  })
})
