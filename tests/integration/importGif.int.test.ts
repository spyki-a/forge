import { beforeAll, describe, expect, it } from 'vitest'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { probeImports } from '../../src/main/imports'
import { FFMPEG, run, outputDir, pixelAt, writeNote } from './output'

/*
 * A GIF on the timeline exports as a still of its first picture (Round 2
 * item 1), on both builds: CI runs this on the 2018 Windows build too, which
 * is the only proof there.
 *
 * Every still is held with image2's `-loop 1`, and the gif demuxer has no
 * such option: an export holding a GIF failed with "Option loop not found."
 * A new GIF is converted at import to a PNG of its first picture (as AVIF
 * is); a project that already holds the .gif renders it through image2 with
 * the gif decoder named (shared/render/plan.ts `stillInputArgs`).
 *
 * The GIF is made here by the bundled ffmpeg: two pictures, pink then blue,
 * half a second each. A route that plays the animation, or one that ends with
 * the GIF's own second, shows blue or ends early; so the checks are the
 * length and the colour of the LAST frame, not only the exit code.
 */

const SIZE = 64
const FPS = 30
const FRAMES = 60
let dir = ''
/** The GIF's own two pictures' centres, as sharp reads them (the palette moves the colours a little). */
let first: number[] = []
let second: number[] = []
let gif = ''
const notes: string[] = []

beforeAll(async () => {
  dir = await outputDir('importGif')
  gif = join(dir, 'two pictures.gif')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=0xC81E78:s=${SIZE}x${SIZE}:r=2:d=0.5`,
    '-f', 'lavfi', '-i', `color=c=blue:s=${SIZE}x${SIZE}:r=2:d=0.5`,
    '-filter_complex', '[0][1]concat=n=2:v=1', gif
  ])
}, 60_000)

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.max(...a.map((v, k) => Math.abs(v - b[k])))
}

/** The first picture's colour, and plainly not the second's (the render's YUV moves it a little). */
function isFirst(got: readonly number[]): boolean {
  return distance(got, first) < 45 && distance(got, second) > 100
}

async function centreOf(file: string, page = 0): Promise<number[]> {
  const { data, info } = await sharp(file, { page }).raw().toBuffer({ resolveWithObject: true })
  const at = ((info.height >> 1) * info.width + (info.width >> 1)) * info.channels
  return [data[at], data[at + 1], data[at + 2]]
}

function onTimeline(asset: MediaAsset): Project {
  const clip: Clip = {
    id: 'c', assetId: asset.id, trackId: 'v1', start: 0, duration: FRAMES, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, width: SIZE, height: SIZE, fps: FPS }, assets: [asset], clips: [clip] }
}

/** How many video frames the file holds, decoded. */
async function framesIn(file: string): Promise<number> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
  )
  return (stdout as unknown as Buffer).length / (SIZE * SIZE)
}

describe('a GIF', () => {
  it('the control: the GIF has two pictures, pink then blue', async () => {
    expect((await sharp(gif).metadata()).pages).toBe(2)
    first = await centreOf(gif, 0)
    second = await centreOf(gif, 1)
    notes.push(`the GIF's pictures: rgb(${first.join(', ')}) then rgb(${second.join(', ')})`)
    expect(first[0], 'the first is pink').toBeGreaterThan(150)
    expect(second[2], 'the second is blue').toBeGreaterThan(120)
    expect(distance(first, second)).toBeGreaterThan(100)
  })

  it('imports as a PNG of its first picture, under its own name, standing for the GIF', async () => {
    const converted = join(dir, 'converted')
    const { assets, failed } = await probeImports([gif], FPS, converted)
    expect(failed).toEqual([])
    const [still] = assets
    expect(still.name).toBe('two pictures.gif')
    expect(still.path.endsWith('.png')).toBe(true)
    expect(dirname(still.path)).toBe(converted)
    expect(still.source).toBe(gif)
    expect(still.kind).toBe('image')
    expect((await sharp(still.path).metadata()).width).toBe(SIZE)
    const centre = await centreOf(still.path)
    notes.push(`imported: ${basename(still.path)}, centre rgb(${centre.join(', ')})`)
    expect(isFirst(centre), `the PNG's centre rgb(${centre.join(', ')})`).toBe(true)
  }, 60_000)

  it('a project that already holds the .gif exports it for the clip’s whole length, as its first picture', async () => {
    // The old project's asset: the .gif itself, no converted copy.
    const asset: MediaAsset = {
      id: 'g', path: gif, name: 'two pictures.gif', kind: 'image',
      durationFrames: FRAMES, width: SIZE, height: SIZE, fps: FPS, hasVideo: true, hasAudio: false, size: 0
    }
    const out = join(dir, 'gif on the timeline.mp4')
    const plan = buildRenderPlan({ project: onTimeline(asset), outputPath: out })
    let failure = ''
    try {
      await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024 })
    } catch (err) {
      failure = String((err as { stderr?: unknown }).stderr ?? err).split('\n')[0]
    }
    notes.push(`the .gif on the timeline: ${failure ? `FAILED: ${failure}` : 'rendered'}`)
    expect(failure, 'the export of a .gif still').toBe('')
    expect(existsSync(out)).toBe(true)
    const frames = await framesIn(out)
    const last = await pixelAt(out, (FRAMES - 1.5) / FPS, SIZE / 2, SIZE / 2, { width: SIZE, height: SIZE })
    const middle = await pixelAt(out, 0.75, SIZE / 2, SIZE / 2, { width: SIZE, height: SIZE })
    notes.push(`frames ${frames} (want ${FRAMES}); at 0.75 s rgb(${middle.join(', ')}); last frame rgb(${last.join(', ')}); the first picture is rgb(${first.join(', ')})`)
    expect(frames, 'the clip’s whole length, not the GIF’s own second').toBe(FRAMES)
    expect(isFirst(middle), `at 0.75 s rgb(${middle.join(', ')})`).toBe(true)
    expect(isFirst(last), `the last frame rgb(${last.join(', ')}): the first picture, never the second`).toBe(true)
  }, 120_000)

  it('a .gif in a folder whose name holds % and brackets exports too (image2 reads no pattern in its path)', async () => {
    // image2 takes a path as a numbered pattern unless told not to: '100% wedding' was "Could find no file with path …".
    const folder = join(dir, '100% wedding [final]')
    mkdirSync(folder, { recursive: true })
    const held = join(folder, 'Sale 50%d.gif')
    copyFileSync(gif, held)
    const asset: MediaAsset = {
      id: 'g', path: held, name: 'Sale 50%d.gif', kind: 'image',
      durationFrames: FRAMES, width: SIZE, height: SIZE, fps: FPS, hasVideo: true, hasAudio: false, size: 0
    }
    const out = join(dir, 'gif in a percent folder.mp4')
    const plan = buildRenderPlan({ project: onTimeline(asset), outputPath: out })
    let failure = ''
    try {
      await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024 })
    } catch (err) {
      failure = String((err as { stderr?: unknown }).stderr ?? err).split('\n')[0]
    }
    notes.push(`the .gif under a % folder: ${failure ? `FAILED: ${failure}` : 'rendered'}`)
    expect(failure, 'the export of a .gif under a % folder').toBe('')
    expect(await framesIn(out)).toBe(FRAMES)
    const last = await pixelAt(out, (FRAMES - 1.5) / FPS, SIZE / 2, SIZE / 2, { width: SIZE, height: SIZE })
    expect(isFirst(last), `the last frame rgb(${last.join(', ')})`).toBe(true)
    await writeNote(dir, ['# importGif', '', ...notes])
  }, 120_000)
})
