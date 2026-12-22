import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { solveCrop } from '@shared/render/crop'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { LIBRARY_DROP_SCALE, dropPatch, dropPlace, type DropPlace } from '@shared/render/dropIntent'
import { canvasDropChip, canvasDropRoute, type DragPayload } from '@shared/dragPayload'
import { FFMPEG, run, outputDir, pixelAt, saveFrame, writeNote } from './output'

/*
 * A reframed photo fills the frame — no sliver of black at its edge.
 *
 * The reframe (`solveCrop`, what every dropped clip and every Director shot
 * gets) is the largest rectangle of the frame's shape, rounded to even pixels:
 * a 1080×1350 photo reframed for 9:16 is 758×1350, 0.5615 against 0.5625. The
 * export fitted that with `contain`, which padded the difference — measured, a
 * two-pixel black column down the right of every such shot. A picture within
 * 1 % of its box's shape is now filled instead (render/plan.ts `fitFor`); a real
 * mismatch is still letterboxed, which is the second check.
 */

let dir = ''
const canvas = { width: 540, height: 960 }

async function photo(name: string, width: number, height: number): Promise<string> {
  const file = join(dir, name)
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=red:s=${width}x${height}`, '-frames:v', '1', file])
  return file
}

function project(path: string, size: { width: number; height: number }, over: Partial<Clip> = {}): Project {
  const asset: MediaAsset = {
    id: 'p', path, name: 'p.png', kind: 'image', durationFrames: 60, width: size.width, height: size.height, fps: null, hasVideo: true, hasAudio: false, size: 1
  }
  const clip: Clip = {
    id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
  const empty = emptyProject()
  return { ...empty, settings: { ...empty.settings, ...canvas, fps: 30 }, assets: [asset], clips: [clip] }
}

async function render(p: Project, name: string): Promise<string> {
  const file = join(dir, `${name}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project: p, outputPath: file, canvas }).args, { maxBuffer: 32 * 1024 * 1024 })
  await saveFrame(file, 0.5, join(dir, `${name}.png`))
  return file
}

const isRed = ([r, g, b]: number[]): boolean => r > 180 && g < 70 && b < 70
const isBlack = ([r, g, b]: number[]): boolean => r < 30 && g < 30 && b < 30
const lines: string[] = []

beforeAll(async () => {
  dir = await outputDir('reframe-fill')
  lines.push('# reframe-fill', '', 'A red photo, reframed for 9:16 by solveCrop and exported at 540x960.', '')
}, 120_000)

describe('a reframed photo fills the frame', () => {
  it('a 4:5 photo reframed for 9:16 reaches every edge, still and under a Ken Burns move', async () => {
    const size = { width: 1080, height: 1350 }
    const file = await photo('portrait.png', size.width, size.height)
    const crop = solveCrop(size, canvas)!
    expect(crop.width / crop.height).not.toBe(canvas.width / canvas.height)
    for (const [name, over] of [
      ['still', {}],
      ['kenburns', { motion: { kind: 'kenburns' as const, direction: 'in' as const, amount: 0.12 } }]
    ] as const) {
      const out = await render(project(file, size, { crop, ...over }), name)
      const edges = {
        right: await pixelAt(out, 0.5, canvas.width - 1, 480, canvas),
        left: await pixelAt(out, 0.5, 0, 480, canvas),
        top: await pixelAt(out, 0.5, 270, 0, canvas),
        bottom: await pixelAt(out, 0.5, 270, canvas.height - 1, canvas)
      }
      lines.push(`- ${name}: crop ${crop.width}x${crop.height}; edges ${Object.entries(edges).map(([k, v]) => `${k} rgb(${v.join(', ')})`).join(', ')}`)
      for (const [edge, px] of Object.entries(edges)) expect(isRed(px), `${name}: ${edge} edge rgb(${px.join(', ')})`).toBe(true)
    }
  }, 300_000)

  it('a real mismatch is still letterboxed: a 16:9 photo with no reframe in a 9:16 frame', async () => {
    const size = { width: 1920, height: 1080 }
    const file = await photo('landscape.png', size.width, size.height)
    const out = await render(project(file, size), 'landscape')
    const top = await pixelAt(out, 0.5, 270, 40, canvas)
    const middle = await pixelAt(out, 0.5, 270, 480, canvas)
    lines.push(`- landscape, no reframe: top rgb(${top.join(', ')}), middle rgb(${middle.join(', ')}) — black above, the photo across the middle`)
    await writeNote(dir, lines)
    expect(isBlack(top)).toBe(true)
    expect(isRed(middle)).toBe(true)
  }, 300_000)

  /*
   * Round 8 item 1, the render check: a Library sticker dropped on the
   * picture is placed as the timeline places it: contained, centred, and since
   * Round 9 at LIBRARY_DROP_SCALE, so a square picture on a tall frame stands
   * whole in the middle with the background above it AND at its sides (at
   * scale 1 it reached both sides); a photo from the Media pool dropped there is still
   * filled (cover), so the same picture reaches the top. Each drop's clip is
   * what dropOnCanvas (renderer/dropHandlers.ts) makes of the route the
   * shared code gives it: the store's placing writes that one constant and no
   * fit (held on the real store by renderer/placeLibraryAssetStore.test.ts),
   * and only a route that offers the chip then gets the fill (dropPatch).
   */
  it('a sticker dropped on the picture is shown whole, a pool photo dropped there still fills the frame', async () => {
    const size = { width: 256, height: 256 }
    const file = await photo('square.png', size.width, size.height)
    const dropped = (payload: DragPayload): Project => {
      const p = project(file, size)
      const route = canvasDropRoute(payload)
      const transform = canvasDropChip(route) ? dropPatch('fill', canvas).transform : { ...p.clips[0].transform, scale: LIBRARY_DROP_SCALE }
      return { ...p, clips: [{ ...p.clips[0], transform }] }
    }
    expect(project(file, size).clips[0].transform.fit).toBeUndefined()
    const sticker = await render(dropped({ kind: 'sticker', file: 'stickers/square.png', name: 'square' }), 'sticker-on-picture')
    const pool = await render(dropped({ kind: 'media', file, name: 'square', assetId: 'p', mediaKind: 'image' }), 'pool-photo-on-picture')
    const stickerTop = await pixelAt(sticker, 0.5, 270, 40, canvas)
    const stickerMiddle = await pixelAt(sticker, 0.5, 270, 480, canvas)
    // 40 of 540 across, level with the middle: the picture itself at scale 1, the background at 0.4.
    const stickerSide = await pixelAt(sticker, 0.5, 40, 480, canvas)
    const poolTop = await pixelAt(pool, 0.5, 270, 40, canvas)
    lines.push(
      `- square sticker dropped on the picture: top rgb(${stickerTop.join(', ')}), middle rgb(${stickerMiddle.join(', ')}), side rgb(${stickerSide.join(', ')}): whole and small, the background all round it`,
      `- the same square from the Media pool dropped on the picture: top rgb(${poolTop.join(', ')}): filled`
    )
    await writeNote(dir, lines)
    expect(isBlack(stickerTop)).toBe(true)
    expect(isRed(stickerMiddle)).toBe(true)
    expect(isBlack(stickerSide)).toBe(true)
    expect(isRed(poolTop)).toBe(true)
  }, 300_000)
})

/*
 * Fine-tuning Round 10, the render checks: the real store places a red square
 * from the Library, and its project is what is exported, so the pixels say
 * what the store really made. At 0.4 of a 540 x 960 frame the square is
 * 216 x 216. Every expected pixel is worked out by hand.
 */
describe('a Library sticker placed by the store, exported', () => {
  /*
   * The renderer's store by a name the checker does not follow, as
   * bestClipsCard.int.test.ts loads it: it belongs to the other tsconfig.
   */
  const STORE_MODULE = '../../src/renderer/src/store'
  interface Editor {
    project: Project
    setAspect: (aspect: '16:9' | '9:16') => void
    placeLibraryAsset: (file: string, name: string, trackId: string, startFrame: number, at?: DropPlace) => Promise<void>
    placePoolAsset: (assetId: string, trackId: string, startFrame: number) => void
    addAssetToTimeline: (assetId: string) => void
  }
  let useEditor: { getState: () => Editor; getInitialState: () => Editor; setState: (s: Partial<Editor>) => void }
  beforeAll(async () => {
    useEditor = ((await import(/* @vite-ignore */ STORE_MODULE)) as { useEditor: typeof useEditor }).useEditor
  }, 60_000)
  const state = (): Editor => useEditor.getState()
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** A new 16:9 project, the Library answering with a red square under a stickers folder. */
  async function library(): Promise<MediaAsset> {
    await mkdir(join(dir, 'stickers'), { recursive: true })
    const path = await photo(join('stickers', 'square.png'), 256, 256)
    const asset: MediaAsset = {
      id: 'square', path, name: 'square', kind: 'image', durationFrames: 90, width: 256, height: 256, fps: null, hasVideo: true, hasAudio: false, size: 1, library: true
    }
    vi.stubGlobal('window', { forge: { placeAsset: async () => asset } })
    useEditor.setState(useEditor.getInitialState())
    state().setAspect('16:9')
    return asset
  }
  const pixels = async (file: string, points: Record<string, [number, number]>): Promise<Record<string, string>> => {
    const read: Record<string, string> = {}
    for (const [name, [x, y]] of Object.entries(points)) {
      const px = await pixelAt(file, 0.5, x, y, canvas)
      read[name] = isRed(px) ? 'red' : isBlack(px) ? 'black' : `rgb(${px.join(', ')})`
    }
    return read
  }

  it('is still a whole square after the shape changes from 16:9 to 9:16 (10.1)', async () => {
    await library()
    await state().placeLibraryAsset('stickers/square.png', 'square', 'v2', 0)
    state().setAspect('9:16')
    const out = await render(state().project, 'sticker-after-shape')
    // The square is 162..378 across and 372..588 down. Cut to a 9:16 strip it filled its whole 216 x 384 box, 288..672 down.
    const read = await pixels(out, { left: [170, 480], right: [370, 480], above: [270, 340], below: [270, 620] })
    lines.push(`- a Library sticker placed on 16:9, then 9:16: ${JSON.stringify(read)}`)
    await writeNote(dir, lines)
    expect(read).toEqual({ left: 'red', right: 'red', above: 'black', below: 'black' })
  }, 300_000)

  it('stands where the pointer was (10.10)', async () => {
    await library()
    state().setAspect('9:16')
    // A frame drawn at 100, 50 and half the export's size: a drop at 180, 170 is 160 across and 240 down in the export.
    await state().placeLibraryAsset('stickers/square.png', 'square', 'v2', 0, dropPlace({ x: 180, y: 170 }, { x: 100, y: 50, width: 270, height: 480 }))
    const out = await render(state().project, 'sticker-under-pointer')
    // Its square is 52..268 across and 132..348 down, the drop in its middle.
    const read = await pixels(out, { pointer: [160, 240], topLeft: [70, 145], bottomRight: [255, 335], middle: [270, 480] })
    lines.push(`- a Library sticker dropped at 160, 240: ${JSON.stringify(read)}`)
    await writeNote(dir, lines)
    expect(read).toEqual({ pointer: 'red', topLeft: 'red', bottomRight: 'red', middle: 'black' })
  }, 300_000)

  it('from Upload it is the same small square, on both of the pool’s routes (10.11)', async () => {
    const asset = await library()
    for (const [route, place] of [
      ['drag', () => state().placePoolAsset('square', 'v2', 0)],
      ['add', () => state().addAssetToTimeline('square')]
    ] as const) {
      useEditor.setState(useEditor.getInitialState())
      state().setAspect('9:16')
      useEditor.setState({ project: { ...state().project, assets: [asset] } })
      place()
      const out = await render(state().project, `sticker-from-upload-${route}`)
      const read = await pixels(out, { middle: [270, 480], top: [270, 40], side: [40, 480] })
      lines.push(`- the same sticker from Upload (${route}): ${JSON.stringify(read)}`)
      expect(read, route).toEqual({ middle: 'red', top: 'black', side: 'black' })
    }
    await writeNote(dir, lines)
  }, 300_000)
})
