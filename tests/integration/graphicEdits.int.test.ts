import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { graphicExitKeys } from '@shared/graphics/frame'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, meanVolumeDb, outputDir, run, writeNote } from './output'

/*
 * Two edits of a graphic, through the real store and then exported
 * (fine-tuning Round 10, 10.3 and 10.4): the Duration slider, whose graphic
 * used to fade out at its OLD end and leave the added time black, and Ripple
 * delete, which left the graphic's sound playing over nothing and the later
 * graphic's where it was. The drawing itself needs a page's canvas, so a
 * white still stands in for it, under the clip's own keys and frames.
 */

const FPS = 30
const SIZE = 64
let dir = ''
let white = ''
let tone = ''
const lines: string[] = ['# graphicEdits', '']

// The renderer's store by a name the checker does not follow, as reframeFill.int.test.ts loads it: it belongs to the other tsconfig.
const STORE_MODULE = '../../src/renderer/src/store'
interface Editor {
  project: Project
  setClipDuration: (clipId: string, frames: number) => void
  selectMany: (ids: string[]) => void
  rippleDeleteSelection: () => void
}
let useEditor: { getState: () => Editor; getInitialState: () => Editor; setState: (s: Partial<Editor> | Record<string, unknown>) => void }

beforeAll(async () => {
  dir = await outputDir('graphicEdits')
  white = join(dir, 'white.png')
  tone = join(dir, 'tone.wav')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=white:s=${SIZE}x${SIZE}`, '-frames:v', '1', white])
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5:sample_rate=48000', tone])
  useEditor = ((await import(/* @vite-ignore */ STORE_MODULE)) as { useEditor: typeof useEditor }).useEditor
}, 120_000)
// The redraw a trim asks for is a page's; its timer must not outlive the case.
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
afterEach(() => vi.useRealTimers())

const base = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
})
const graphic = (id: string, start: number, duration: number): Clip => ({
  ...base(id, 'drawn', 'v2', start, duration),
  graphic: { data: { template: 'counter', value: '40', label: 'forty' }, seconds: duration / FPS, beats: [0.2], place: { auto: true, third: 'bottom' }, seed: 7, version: 1 },
  keyframes: graphicExitKeys(duration, FPS)
})
const sound = (id: string, forGraphic: string, start: number): Clip => ({ ...base(id, 'tone', 'a1', start, 15), forGraphic })

function open(clips: Clip[]): void {
  const empty = emptyProject()
  const { loudness: _off, ...settings } = empty.settings
  const drawn: MediaAsset = { id: 'drawn', path: white, name: 'drawn', kind: 'image', durationFrames: 300, width: SIZE, height: SIZE, fps: null, hasVideo: true, hasAudio: false, size: 1 }
  const file: MediaAsset = { id: 'tone', path: tone, name: 'tone', kind: 'audio', durationFrames: 15, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1 }
  useEditor.setState(useEditor.getInitialState())
  useEditor.setState({ project: { ...empty, settings: { ...settings, width: SIZE, height: SIZE, fps: FPS }, assets: [drawn, file], clips } })
}

/** The store's project exported, the still standing in for the graphic's drawn frames. */
async function exported(name: string): Promise<string> {
  const project = useEditor.getState().project
  const out = join(dir, `${name}.mp4`)
  const plain = { ...project, clips: project.clips.map(({ graphic: _drawn, forGraphic: _of, ...c }) => c) }
  await run(FFMPEG, buildRenderPlan({ project: plain, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
  return out
}

/** The mean grey of every frame. */
async function greys(file: string): Promise<number[]> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file, '-an', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 })
  const bytes = stdout as unknown as Buffer
  const out: number[] = []
  for (let at = 0; at + SIZE * SIZE <= bytes.length; at += SIZE * SIZE) out.push(bytes.subarray(at, at + SIZE * SIZE).reduce((sum, v) => sum + v, 0) / (SIZE * SIZE))
  return out
}

describe('a graphic edited in the store, exported', () => {
  it('made longer with the Duration slider it stays until its new end and fades there (10.4)', async () => {
    open([graphic('g', 0, 30)])
    useEditor.getState().setClipDuration('g', 60)
    const read = await greys(await exported('longer'))
    lines.push(`- 30 frames made 60 with the slider, the mean grey of each: ${read.map((v) => v.toFixed(0)).join(' ')}`)
    await writeNote(dir, lines)
    expect(read).toHaveLength(60)
    // Whole up to the new fade's start (0.3 s = 9 frames before the end), the old end at 30 included.
    expect(Math.min(...read.slice(0, 51))).toBeGreaterThan(200)
    expect(read[59]).toBeLessThan(60)
  }, 300_000)

  it('ripple deleted, its sound goes with it and the later graphic’s sound is still on that graphic (10.3)', async () => {
    // Graphics at 0-60 and 120-180, each with half a second of tone 15 frames in.
    open([graphic('g1', 0, 60), sound('s1', 'g1', 15), graphic('g2', 120, 60), sound('s2', 'g2', 135)])
    useEditor.getState().selectMany(['g1'])
    useEditor.getState().rippleDeleteSelection()
    const file = await exported('rippled')
    // g2 is at 60 now: its tone at 75-90 (2.5 to 3 s), nothing at 0.5 to 1 s, nothing where it was.
    const [gone, moved] = [await meanVolumeDb(file, 0.55, 0.4), await meanVolumeDb(file, 2.55, 0.4)]
    lines.push(`- ripple delete: the deleted graphic's sound ${gone.toFixed(1)} dB, the later graphic's at its new place ${moved.toFixed(1)} dB`)
    await writeNote(dir, lines)
    expect(gone).toBeLessThan(-60)
    expect(moved).toBeGreaterThan(-30)
  }, 300_000)
})
