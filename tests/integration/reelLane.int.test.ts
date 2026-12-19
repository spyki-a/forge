import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { buildRenderPlan } from '@shared/render/plan'
import { freeVideoLane } from '@shared/automation/apply'
import { reelClips, type ReelShot } from '@shared/automation/reel'
import { buildTrack, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * The reel's lane, rendered (POLISH.md Round 7, item 1). The person's own clip
 * sits on the first video track under the song; the reel's shot is laid where
 * the store lays it (freeVideoLane over the song's span, then reelClips on that
 * lane). The export must SHOW the reel's shot at that moment: before the fix it
 * went on the first track and was slid past the person's clip, so the frame
 * showed the person's colour instead.
 */

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path

const W = 320
const H = 240
let dir = ''
let blue = ''
let red = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-lane-'))
  blue = join(dir, 'blue.mp4')
  red = join(dir, 'red.png')
  // Two flat colours: which one shows is plain from one pixel. The reel's shot is a still, as a reel's are.
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=blue:size=${W}x${H}:rate=30:duration=4`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', blue])
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=red:size=${W}x${H}:rate=1:duration=1`, '-frames:v', '1', red])
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

const person: Clip = {
  id: 'person', assetId: 'blue', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}

function project(): Project {
  const blueAsset: MediaAsset = {
    id: 'blue', path: blue, name: 'blue', kind: 'video', durationFrames: 120,
    width: W, height: H, fps: 30, hasVideo: true, hasAudio: false, size: 0
  }
  const redAsset: MediaAsset = {
    id: 'red', path: red, name: 'red.png', kind: 'image', durationFrames: 150,
    width: W, height: H, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  return {
    ...emptyProject(),
    settings: { width: W, height: H, fps: 30, sampleRate: 48000 },
    assets: [blueAsset, redAsset],
    clips: [person]
  }
}

async function centrePixel(file: string, atSeconds: number): Promise<[number, number, number]> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-ss', String(atSeconds), '-i', file,
     '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 }
  )
  const buf = stdout as unknown as Buffer
  const i = ((H / 2) * W + W / 2) * 3
  return [buf[i], buf[i + 1], buf[i + 2]]
}

describe('a reel laid over the person’s own clip (Round 7, item 1)', () => {
  it('lands on the lane above, at its planned frame, and the export shows it there', async () => {
    const base = project()
    // The song's span: the reel's one shot fills [0, 60), over the person's blue clip on V1.
    const shot: ReelShot = { assetId: 'red', startFrame: 0, durationFrames: 60, motion: null, transitionTier: null, reason: 'on the beat' }
    const lane = freeVideoLane(base, 0, 60, buildTrack(base, 'video')!)
    expect(lane).not.toBeNull()
    const clips = reelClips(lane!.project, [shot], lane!.track.id)
    const out = join(dir, 'lane.mp4')
    await run(FFMPEG, buildRenderPlan({ project: { ...lane!.project, clips: [...lane!.project.clips, ...clips] }, outputPath: out }).args, {
      maxBuffer: 16 * 1024 * 1024
    })
    // One second in: inside the shot's planned span. The reel's red shows, not the person's blue under it.
    const [r, g, b] = await centrePixel(out, 1)
    expect(r).toBeGreaterThan(150)
    expect(g).toBeLessThan(80)
    expect(b).toBeLessThan(80)
    // And once the shot ends, the person's clip is still there underneath.
    const later = await centrePixel(out, 2.5)
    expect(later[2]).toBeGreaterThan(150)
    expect(later[0]).toBeLessThan(80)
    // Read after the frames, so a wrong lane fails on what the export shows first.
    expect(clips.map((c) => [c.trackId, c.start])).toEqual([['v2', 0]])
  }, 180_000)
})
