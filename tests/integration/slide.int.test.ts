import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handTransition } from '@shared/edit/recipes'
import { slideMoment } from '@shared/edit/slide'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type Project } from '@shared/timeline'
import { FFMPEG, run } from './output'

/*
 * A moment that was moved (shared/edit/slide.ts), as it is exported. Every
 * frame of the film made here says which one it is: twelve bars, each white
 * where that bit of its number is set, over a stripe that is always white. So
 * the first frame of a piece is known, and a film that ran out shows as a
 * stripe that is not white any more.
 */

const FPS = 30
const [W, H, BAR] = [384, 64, 32]
const FILM = 120
let dir = ''
const film = (): string => join(dir, 'numbers.mp4')

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge slide '))
  const number = `if(gte(Y,48),235,if(mod(floor(N/pow(2,floor(X/${BAR}))),2),235,16))`
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `nullsrc=s=${W}x${H}:r=${FPS},geq=lum='${number}':cb=128:cr=128`, '-frames:v', String(FILM), '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', film()])
}, 120_000)
afterAll(() => rm(dir, { recursive: true, force: true }).catch(() => undefined))

const clip = (id: string, start: number, duration: number, inPoint: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId: 'film', trackId: 'v1', start, duration, inPoint, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
const reel = (clips: Clip[]): Project => ({
  ...emptyProject(),
  settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
  assets: [{ id: 'film', path: film(), name: 'film', kind: 'video', durationFrames: FILM, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: false, size: 0 }],
  clips
})
/** Each frame of the exported file: the number on it, and how white its stripe is where it is darkest. */
async function exported(project: Project): Promise<{ number: number; stripe: number }[]> {
  const out = join(dir, 'out.mp4')
  await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 64 * 1024 * 1024 })
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', out, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 })
  const all = stdout as unknown as Buffer
  return Array.from({ length: Math.floor(all.length / (W * H)) }, (_, f) => {
    const at = (x: number, y: number): number => all[f * W * H + y * W + x]
    const middles = Array.from({ length: W / BAR }, (_, b) => b * BAR + BAR / 2)
    return { number: middles.reduce((sum, x, b) => sum + (at(x, 24) > 128 ? 2 ** b : 0), 0), stripe: Math.min(...middles.map((x) => at(x, 56))) }
  })
}

describe('a moment that was moved, exported', () => {
  it('begins on the frame that was chosen, and the piece after it is what it was', async () => {
    const before = reel([clip('a', 0, 30, 10), clip('b', 30, 15, 5)])
    const frames = await exported(slideMoment(before, 'a', 73))
    expect(frames.map((f) => f.number)).toEqual([...Array.from({ length: 30 }, (_, i) => 73 + i), ...Array.from({ length: 15 }, (_, i) => 5 + i)])
  }, 120_000)

  it('moved to its latest, under a dissolve and twice as fast, it shows the end of the film and is never without one', async () => {
    const joined = handTransition(reel([clip('a', 0, 40, 10), clip('b', 40, 30, 5)]), 'b', 'dissolve', 14)
    const frames = await exported(slideMoment(joined, 'a', 9999))
    expect(frames).toHaveLength(70)
    // It plays on for the 14 frames of the dissolve, and those are the film's last.
    expect(frames.slice(0, 40).map((f) => f.number)).toEqual(Array.from({ length: 40 }, (_, i) => FILM - 54 + i))
    expect(Math.min(...frames.map((f) => f.stripe))).toBeGreaterThan(215)

    const fast = await exported(slideMoment(reel([clip('a', 0, 30, 0, { speed: 2 })]), 'a', 9999))
    expect(fast).toHaveLength(30)
    fast.forEach((f, i) => expect(Math.abs(f.number - (FILM - 60 + 2 * i)), `frame ${i}`).toBeLessThanOrEqual(1))
    expect(Math.min(...fast.map((f) => f.stripe))).toBeGreaterThan(215)
  }, 180_000)
})
