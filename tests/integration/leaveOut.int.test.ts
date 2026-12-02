import { beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { buildRenderPlan } from '@shared/render/plan'
import { bakeForExport, type Bakers } from '@shared/render/exportBake'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { buildSlots } from '@shared/director/menu'
import { gate } from '@shared/director/gate'
import { adSeconds, beatsFor, briefFor, expectedRecipe, gridsFor, menu2For, musicFor, settle2, type BriefDraft } from '@shared/director/run'
import { applyRecipe } from '@shared/director/apply2'
import { SPINE_RULE } from '@shared/director/apply'
import { FFMPEG, makeTone, outputDir, run, saveFrame, writeNote } from './output'

/**
 * "Leave out" and the Library, RENDERED (docs/BETA.md R2 items 2 and 3).
 *
 * Three pictures of the person's, three plain colours, the green one left
 * out with the Director's switch; and a yellow Library sticker in the pool,
 * as main places one (a real size, `library`). Direct with no model and no AI
 * helper, built exactly as `direct()` builds it (store.ts; the steps are
 * tests/integration/degraded.int.test.ts's), then the export path,
 * `bakeForExport` and `buildRenderPlan`, through the bundled ffmpeg.
 *
 * EVERY frame of the file is read at one point inside the picture: none is
 * green or yellow, and red and blue each fill frames.
 *
 * Media: lavfi `color` stills and a lavfi `sine` song, older than the 2018
 * floor (tests/oldestFfmpeg.test.ts).
 */

const fps = 30
const canvas = { width: 540, height: 960 }
const ASKED = 12
const RED = '#d03030'
const GREEN = '#30b050'
const BLUE = '#3050d0'
const YELLOW = '#e0d020'
const rgbOf = (hex: string): number[] => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
const POINT = { x: 60, y: 300 }

let dir = ''

async function still(file: string, colour: string): Promise<string> {
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=1080x1350`, '-frames:v', '1', file])
  return file
}

const bakers = (): Bakers => ({
  solid: async (spec, key, w, h) => {
    const file = join(dir, `${key}.png`)
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${spec.color.replace('#', '0x')}:s=${w}x${h}`, '-frames:v', '1', file])
    return file
  },
  text: async (_spec, key) => {
    const file = join(dir, `${key}.png`)
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black@0:s=16x16,format=rgba', '-frames:v', '1', file])
    return file
  },
  textSequence: async () => null,
  title: async () => { throw new Error('no titles in this ad') },
  paper: async () => { throw new Error('no paper in this ad') },
  carousel: async () => { throw new Error('no carousel in this ad') },
  moment: async () => { throw new Error('no moments in this ad') },
  graphic: async () => { throw new Error('no graphics in this ad') }
})

async function edit(): Promise<Project> {
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  const photo = async (id: string, colour: string, over: Partial<MediaAsset> = {}): Promise<MediaAsset> => ({
    id, path: await still(join(media, `${id}.png`), colour), name: `${id}.png`, kind: 'image', durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 100, ...over
  })
  const assets: MediaAsset[] = [
    await photo('red', RED),
    await photo('green', GREEN, { leaveOut: true }),
    await photo('sticker', YELLOW, { library: true }),
    await photo('blue', BLUE),
    {
      id: 'song', path: await makeTone(join(media, 'song.m4a'), 220, 20, 0.3), name: 'song.m4a', kind: 'audio', durationFrames: 20 * fps, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 100
    }
  ]
  const music: Clip = {
    id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const empty = emptyProject()
  return { ...empty, settings: { ...empty.settings, ...canvas, fps }, assets, clips: [music] }
}

/** `direct()`'s steps with no AI helper and no model. */
async function directWithNothing(p: Project): Promise<{ project: Project; slots: string[] }> {
  const draft: BriefDraft = { product: 'Aura serum', benefit: '', audience: '', tone: 'energetic', cta: '', seconds: ASKED, language: 'English' }
  const music = musicFor(p)
  const seconds = adSeconds(draft, music, expectedRecipe(draft, null))
  const beats = await beatsFor(music, async () => {
    throw new Error('The AI helper is not installed')
  })
  const brief = briefFor(draft, seconds)
  const slots = buildSlots(p)
  const gated = gate(slots, {}, {}, { wantsPeople: false })
  const grids = gridsFor(p, music, beats.analysis, seconds)
  const menu = menu2For(p, gated, grids, brief)
  const settled = settle2({ error: 'no model is running' }, menu, brief, grids)
  const applied = applyRecipe(p, settled.composed, menu, { fps, videoTrackId: 'v1', brief, model: 'baseline', catalogue: [], musicClipId: 'music', lookFile: null })
  return { project: applied.project, slots: slots.map((s) => s.assetId) }
}

/** Every frame's colour at one point: one ffmpeg run, the point cropped out of each frame (RGB first: a 1×1 crop of 4:2:0 has no chroma, and ffmpeg refuses it, measured). */
async function everyFrame(file: string): Promise<number[][]> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `format=rgb24,crop=1:1:${POINT.x}:${POINT.y}`, '-f', 'rawvideo', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
  )
  const buf = stdout as unknown as Buffer
  const out: number[][] = []
  for (let i = 0; i + 2 < buf.length; i += 3) out.push([buf[i], buf[i + 1], buf[i + 2]])
  return out
}

const near = (got: number[], hex: string): boolean => rgbOf(hex).every((v, k) => Math.abs(got[k] - v) < 24)

let built: Awaited<ReturnType<typeof directWithNothing>>
let frames: number[][] = []
let file = ''

beforeAll(async () => {
  dir = await outputDir('leave-out')
  built = await directWithNothing(await edit())
  const baked = await bakeForExport(built.project, canvas, bakers(), (clip, err) => { throw new Error(`${clip.id}: ${String(err)}`) })
  file = join(dir, 'left-out.mp4')
  await run(FFMPEG, buildRenderPlan({ project: baked, outputPath: file, canvas }).args, { maxBuffer: 64 * 1024 * 1024 })
  frames = await everyFrame(file)
}, 600_000)

describe('a picture left out, and a Library sticker, never reach the ad', () => {
  it('the cast is the red and the blue; the ad’s shots use only those', () => {
    expect(built.slots).toEqual(['red', 'blue'])
    const used = new Set(built.project.clips.filter((c) => c.generatedBy?.rule === SPINE_RULE).map((c) => c.assetId))
    expect([...used].sort()).toEqual(['blue', 'red'])
  })

  it('no frame of the file is green or yellow, and red and blue each fill frames', async () => {
    const green = frames.filter((f) => near(f, GREEN)).length
    const yellow = frames.filter((f) => near(f, YELLOW)).length
    const red = frames.filter((f) => near(f, RED)).length
    const blue = frames.filter((f) => near(f, BLUE)).length
    await saveFrame(file, 1, join(dir, 'one-second.png'))
    await writeNote(dir, [
      '# leave out',
      '',
      `left-out.mp4 — ${frames.length} frames read at (${POINT.x}, ${POINT.y}): red ${red}, blue ${blue}, green (left out) ${green}, yellow (Library sticker) ${yellow}.`
    ])
    // A real file, about the length asked.
    expect(frames.length).toBeGreaterThan((ASKED - 1) * fps)
    expect(green).toBe(0)
    expect(yellow).toBe(0)
    // Each on screen for a shot, not a stray frame: the standard cut makes red the hero (180 frames, measured) and gives blue one shot (18).
    expect(red).toBeGreaterThan(5)
    expect(blue).toBeGreaterThan(5)
  }, 120_000)
})
