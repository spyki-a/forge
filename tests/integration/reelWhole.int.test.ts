import { readdirSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { cutsKey } from '@shared/automation/reelItems'
import { exportParts, type Computer } from '@shared/render/parts'
import { REEL_RULE, clipEnd, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { VideoCutsProgress, VideoCutsRequest, VideoLook } from '@shared/videoCuts'
import { startRender } from '../../src/main/render/renderJob'
import { createVideoCuts } from '../../src/main/videoCuts'
import { madeSong } from '../madeReels'
import { FFMPEG, outputDir, run } from './output'

/*
 * A reel with videos from the press to the file, through all that makes it:
 * the store's Build asks main for the videos' own cuts, main finds them with
 * ffmpeg, the pieces are laid between them, one of them is moved to another
 * moment as the Trimmer does, and the export is made in parts because the
 * computer is said to be small. The file is read back frame by frame.
 *
 * Each film is one flat colour a frame, and the colour is the frame's number.
 * From frame to frame it moves by one step only, up and down again, so ffmpeg
 * sees a cut where there is one: there the red changes.
 */

const [W, H, FPS, SECONDS] = [90, 160, 30, 14]
const FILMS = [
  { id: 'party', fps: 30, seconds: 8, size: [160, 90], cuts: [2, 4.1, 6], reds: [50, 185] },
  { id: 'walk', fps: 25, seconds: 7, size: [90, 160], cuts: [], reds: [95, 95] },
  // Its sound goes on for more than a second behind its picture, and the project counts that too.
  { id: 'live', fps: 30, seconds: 0.8, size: [160, 90], cuts: [], reds: [230, 230], file: 2 },
  { id: 'garden', fps: 30, seconds: 9, size: [160, 90], cuts: [], reds: [140, 140] }
] as const
const LIGHT = { from: 60, step: 9 }
const BLUE = { from: 60, step: 7 }
/** So little that the reel is far too much for one go, and a part holds three or four of its pieces. */
const SMALL: Computer = { memory: 300e6, cores: 8, platform: process.platform }

/** The parts of the page's store used here, by a name the type checker does not follow (as lookCard.int.test.ts). */
interface State {
  project: Project
  videoCuts: Record<string, VideoLook>
  notices: { text: string }[]
  buildReel: () => Promise<void>
  setReelPace: (pace: 'fast') => void
  slideMoment: (clipId: string, inPoint: number) => void
}
interface Store {
  getState: () => State
  setState: (state: Partial<State>) => void
}
const page = (name: string): Promise<unknown> => import(/* @vite-ignore */ `../../src/renderer/src/${name}`)

let dir = ''
let store: Store
let assets: MediaAsset[] = []
const looked: VideoCutsRequest[] = []
const at = (name: string): string => join(dir, name)
const film = (id: string): MediaAsset => assets.find((a) => a.id === id)!
const pieces = (): Clip[] => store.getState().project.clips.filter((c) => c.generatedBy?.rule === REEL_RULE).sort((a, b) => a.start - b.start)

beforeAll(async () => {
  dir = await outputDir('reel-whole')
  const asset = (id: string, over: Partial<MediaAsset>): MediaAsset => ({
    id, path: at(`${id}.mp4`), name: `${id}.mp4`, kind: 'video', durationFrames: 0, width: null, height: null, fps: null, hasVideo: true, hasAudio: false, size: 10, ...over
  })
  for (const { id, fps, seconds, size, cuts, reds, ...film } of FILMS) {
    const file = 'file' in film ? film.file : null
    const scene = cuts.length === 0 ? '0' : `mod(${cuts.map((s) => `gte(N,${Math.round(s * fps)})`).join('+')},2)`
    const [block, place] = ['floor(N/16)', 'mod(N,16)']
    const geq = `geq=lum='${LIGHT.from}+${LIGHT.step}*if(mod(${block},2),15-${place},${place})':cb='${BLUE.from}+${BLUE.step}*${block}':cr='if(${scene},${reds[1]},${reds[0]})'`
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=gray:size=${size.join('x')}:rate=${fps}:duration=${seconds},format=yuv420p,${geq}`, ...(file === null ? [] : ['-f', 'lavfi', '-i', `sine=frequency=500:sample_rate=48000:duration=${file}`, '-c:a', 'aac']), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-pix_fmt', 'yuv420p', at(`${id}.mp4`)])
    assets.push(asset(id, { fps, durationFrames: (file ?? seconds) * FPS, hasAudio: file !== null, width: size[0], height: size[1] }))
  }
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=300:sample_rate=48000:duration=${SECONDS}`, at('song.wav')])
  const song = asset('song', { path: at('song.wav'), kind: 'audio', durationFrames: SECONDS * FPS, hasVideo: false, hasAudio: true })

  const heard = new Set<(update: VideoCutsProgress) => void>()
  const cuts = createVideoCuts({ onProgress: (update) => heard.forEach((cb) => cb(update)) })
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (_path: string, { startMs, endMs }: { startMs: number; endMs: number }) => madeSong({ seconds: (endMs - startMs) / 1000, bpm: 120, seed: 4 }),
      findVideoCuts: (request: VideoCutsRequest) => (looked.push(request), cuts.find(request)),
      cancelVideoCuts: async (id: string) => cuts.cancel({ id }),
      onVideoCutsProgress: (cb: (update: VideoCutsProgress) => void) => (heard.add(cb), () => heard.delete(cb))
    }
  })
  store = ((await page('store')) as { useEditor: Store }).useEditor
  const empty = emptyProject()
  store.setState({
    project: {
      ...empty, settings: { ...empty.settings, width: W, height: H, fps: FPS }, captions: { ...empty.captions, enabled: false }, assets: [...assets, song],
      clips: [{ id: 'the-song', assetId: 'song', trackId: 'a1', start: 0, duration: SECONDS * FPS, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }]
    }
  })
  store.getState().setReelPace('fast')
  await store.getState().buildReel()
}, 300_000)

afterAll(async () => {
  vi.unstubAllGlobals()
  for (const name of [...FILMS.map((f) => `${f.id}.mp4`), 'song.wav']) await rm(at(name), { force: true })
})

it('Build asks main for the cuts of every video, keeps them for the Trimmer, and lays no piece over one', () => {
  expect(store.getState().notices.map((n) => n.text)).toEqual([expect.stringMatching(/^Built \d+ shots over 14\.0s, 4 of 4 videos used/)])
  expect(looked.map((r) => r.path)).toEqual(FILMS.map((f) => at(`${f.id}.mp4`)))
  const { videoCuts } = store.getState()
  // Where the strip looks for its marks (MomentStrip.tsx).
  expect(videoCuts[cutsKey(film('party'))].cuts.map((ms) => Math.round((ms / 1000) * FPS))).toEqual([60, 123, 180])
  expect([videoCuts[cutsKey(film('walk'))].cuts, videoCuts[cutsKey(film('garden'))].cuts]).toEqual([[], []])
  const live = pieces().filter((c) => c.assetId === 'live')
  expect(live.length).toBeGreaterThan(0)
  for (const c of live) expect(c.inPoint + c.duration, 'before its picture ends').toBeLessThanOrEqual(24)
  const own = pieces().filter((c) => c.assetId === 'party')
  expect(own.length).toBeGreaterThan(1)
  for (const c of own) for (const cut of [60, 123, 180]) expect(cut <= c.inPoint - 2 || cut >= c.inPoint + c.duration + 2, `${c.inPoint} + ${c.duration}`).toBe(true)
})

it('and with one piece moved to another moment the file, made in parts, shows every piece from its first frame to its last', async () => {
  const before = pieces()
  const moved = before.find((c) => c.assetId === 'garden')!
  const to = moved.inPoint > 100 ? moved.inPoint - 37 : moved.inPoint + 37
  store.getState().slideMoment(moved.id, to)
  expect(pieces()).toEqual(before.map((c) => (c.id === moved.id ? { ...c, inPoint: to } : c)))

  const { project } = store.getState()
  const outputPath = at('reel.mp4')
  const parts = exportParts({ project, outputPath }, SMALL)
  expect(parts!.length).toBeGreaterThan(2)
  let beside = false
  await startRender({ project, outputPath, tempDir: at('tmp'), computer: SMALL }, () => void (beside ||= readdirSync(dir).some((name) => name.endsWith('.parts')))).promise
  expect(beside, 'it was made in parts').toBe(true)
  expect((await readdir(dir)).filter((name) => /\.parts?$/.test(name))).toEqual([])

  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', outputPath, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', 'pipe:1'], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 })
  const buf = stdout as unknown as Buffer
  expect(buf.length).toBe(SECONDS * FPS * ((W * H * 3) / 2))
  const wrong: string[] = []
  for (const [i, clip] of pieces().entries()) {
    const { fps, reds } = FILMS.find((f) => f.id === clip.assetId)!
    expect(clip.start, 'back to back').toBe(i === 0 ? 0 : clipEnd(pieces()[i - 1]))
    for (let f = clip.start; f < clipEnd(clip); f++) {
      const from = f * ((W * H * 3) / 2)
      const chroma = from + W * H + (H >> 2) * (W >> 1) + (W >> 2)
      const [light, blue, red] = [buf[from + (H >> 1) * W + (W >> 1)], buf[chroma], buf[chroma + (W * H) / 4]]
      const block = Math.round((blue - BLUE.from) / BLUE.step)
      const place = Math.round((light - LIGHT.from) / LIGHT.step)
      const number = block * 16 + (block % 2 ? 15 - place : place)
      const due = ((clip.inPoint + f - clip.start) / FPS) * fps
      // A film of the reel's own rate is exact; of another one it is the frame before or after.
      if (Math.min(...reds.map((r) => Math.abs(r - red))) > 15) wrong.push(`frame ${f}: not ${clip.assetId}`)
      else if (Math.abs(number - due) > (fps === FPS ? 0.01 : 1.01)) wrong.push(`frame ${f}: ${clip.assetId} at ${number}, not ${due.toFixed(2)}`)
    }
  }
  expect(wrong).toEqual([])
  expect(clipEnd(pieces().at(-1)!)).toBe(SECONDS * FPS)
}, 600_000)
