import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VideoLook } from '../../src/shared/videoCuts'
import { PLAIN_FILE_UNREADABLE } from '../../src/shared/errorText'

/*
 * Where a video has cuts of its own, found by the bundled ffmpeg
 * (src/main/videoCuts.ts), in films made here whose cuts and flashes are known.
 */

const started = vi.hoisted(() => [] as { hidden: unknown }[])
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  return { ...real, spawn: ((command: string, args: string[], options: { windowsHide?: boolean }) => (started.push({ hidden: options.windowsHide }), real.spawn(command, args, options))) as typeof real.spawn }
})
const { createVideoCuts } = await import('../../src/main/videoCuts')

const FPS = 30
let dir = ''
const at = (name: string): string => join(dir, name)
/** A film, small and without sound, from one filter. */
const film = (name: string, seconds: number, picture: string): Promise<unknown> =>
  promisify(execFile)(ffmpegInstaller.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', picture, '-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', at(name)])
/** A picture that slides on by a pixel each frame, dark, bright, dark: three shots, their first frames at 4 and 7.5 s. */
const SHOTS = '(if(lt(N,120),60,if(lt(N,225),150,40))+30*sin((X+N)/9)+20*sin(Y/7))'
/** White, for three frames at a time, at these. */
const FLASHES = [45, 90, 170, 260, 300]
const SHAPE = `nullsrc=s=160x90:r=${FPS}`

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge video cuts '))
  await film('party.mp4', 12, `${SHAPE},geq=lum='if(${FLASHES.map((n) => `between(N,${n},${n + 2})`).join('+')},235,${SHOTS})':cb=128:cr=128`)
  // A light that changes every nine frames for forty seconds: each change stands alone, and there are 133 of them.
  await film('dance floor.mp4', 40, `nullsrc=s=64x36:r=${FPS},geq=lum='if(mod(floor(N/9),2),220,30)':cb=128:cr=128`)
  // Two seconds of sound under a picture of 1.8, as an edited clip and a phone's often are.
  await promisify(execFile)(ffmpegInstaller.path, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=gray:s=64x36:r=${FPS}:d=1.8`, '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('live.mov')])
  await writeFile(at('Bride and Groom.mp4'), 'not a film')
}, 240_000)
afterAll(() => rm(dir, { recursive: true, force: true }).catch(() => undefined))

describe('a video’s own cuts', () => {
  let told: { id: string; done: number }[] = []
  let cuts = createVideoCuts({ onProgress: () => undefined })
  const find = (name: string, seconds: number, id = 'a'): Promise<VideoLook> => cuts.find({ id, path: at(name), durationMs: seconds * 1000, fps: FPS })
  beforeEach(() => {
    started.length = 0
    told = []
    cuts = createVideoCuts({ onProgress: (update) => told.push(update) })
  })

  it('are the frames where another shot begins, and no flash is one', async () => {
    const found = await find('party.mp4', 12)
    expect(found.cuts.map((ms) => Math.round((ms * FPS) / 1000))).toEqual([120, 225])
    // In one pass, with no window of its own on Windows, and again in none.
    expect(started).toEqual([{ hidden: true }])
    expect(found.ends).toBeCloseTo(12_000, -1)
    expect(await find('party.mp4', 12, 'b')).toEqual(found)
    expect(started).toHaveLength(1)
  }, 120_000)

  it('are told as they are looked for, from 0 to 1', async () => {
    await find('party.mp4', 12, 'progress')
    expect(told.length).toBeGreaterThan(0)
    expect(told.every((t, i) => t.id === 'progress' && t.done >= 0 && t.done <= 1 && (i === 0 || t.done >= told[i - 1].done))).toBe(true)
    expect(told[told.length - 1].done).toBe(1)
  }, 120_000)

  it('of a dance floor are none, in one pass too', async () => {
    expect((await find('dance floor.mp4', 40)).cuts).toEqual([])
    expect(started).toHaveLength(1)
  }, 120_000)

  it('of a video over three minutes are not looked for', async () => {
    expect((await find('party.mp4', 181)).cuts).toEqual([])
    expect(started).toHaveLength(0)
  }, 60_000)

  it('come with where its picture ends, which is not where its sound does', async () => {
    const { ends } = await find('live.mov', 2.02)
    expect(ends! / 1000).toBeCloseTo(1.8, 2)
  }, 60_000)

  it('of a file that is no film are an answer without its name', async () => {
    await expect(find('Bride and Groom.mp4', 5)).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
    await expect(find('nothing here.mp4', 5)).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
  }, 60_000)

  it('are not looked for to the end once they are not wanted', async () => {
    const [one, two] = [find('dance floor.mp4', 40, 'one'), find('party.mp4', 12, 'two')]
    cuts.cancel({ id: 'one' })
    await expect(one).rejects.toThrow('Cancelled')
    expect((await two).cuts).toHaveLength(2)
    const three = find('dance floor.mp4', 40, 'three')
    for (let i = 0; i < 400 && started.length < 2; i++) await new Promise((r) => setTimeout(r, 5))
    expect(started).toHaveLength(2)
    cuts.stop()
    await expect(three).rejects.toThrow('Cancelled')
  }, 120_000)
})
