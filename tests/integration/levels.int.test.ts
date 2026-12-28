import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PLAIN_FILE_UNREADABLE } from '../../src/shared/errorText'
import { LEVELS_A_SECOND } from '../../src/shared/levels'
import { createLevels } from '../../src/main/levels'

/*
 * How loud the sound of a file is, read by the bundled ffmpeg (src/main/levels.ts).
 * What is concluded from it: tests/levels.test.ts.
 */

const make = (...args: string[]): Promise<unknown> => promisify(execFile)(ffmpegInstaller.path, ['-hide_banner', '-loglevel', 'error', '-y', ...args])
/** Where it is loud, in seconds: the first and the last hundredth over -30 dB. */
const loud = (levels: Uint8Array): number[] => {
  const all = [...levels].flatMap((level, i) => (level < 60 ? [i / LEVELS_A_SECOND] : []))
  return [all[0], all[all.length - 1]]
}

let dir = ''
const at = (name: string): string => join(dir, name)
/** Two seconds of nothing, one of a tone, one of nothing. */
const BEEP = "aevalsrc='if(between(t,2,3),0.5*sin(2*PI*440*t),0)':s=48000:d=4"

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge levels '))
  await make('-f', 'lavfi', '-i', BEEP, '-c:a', 'pcm_s16le', at('beep.wav'))
  await make('-f', 'lavfi', '-i', 'color=c=black:size=64x64:rate=10', '-t', '1', '-pix_fmt', 'yuv420p', at('silent film.mp4'))
  // The picture first, and the sound a second and a half later.
  await make('-f', 'lavfi', '-i', 'color=c=black:size=64x64:rate=10', '-itsoffset', '1.5', '-i', at('beep.wav'), '-t', '5.5', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('late.mkv'))
  await make('-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*50*t)':s=48000:d=2", '-c:a', 'pcm_s16le', at('hum.wav'))
  await writeFile(at('Bride and Groom.mp4'), 'not a film')
}, 180_000)
afterAll(() => rm(dir, { recursive: true, force: true }).catch(() => undefined))

describe('the levels of a file', () => {
  const read = (name: string): Promise<Uint8Array> => createLevels().read({ id: 'a', path: at(name) })

  it('are one each hundredth of a second, and the loud part is where it is', async () => {
    const levels = await read('beep.wav')
    expect(Math.abs(levels.length - 400)).toBeLessThan(3)
    expect(loud(levels)[0]).toBeCloseTo(2, 1)
    expect(loud(levels)[1]).toBeCloseTo(3, 1)
    // A tone of a half: 9 dB under full.
    expect(levels[250] / 2).toBeCloseTo(9, 0)
    expect(levels[50]).toBeGreaterThan(180)
  }, 60_000)

  it('of a sound that starts late are on the clock of the film', async () => {
    expect(loud(await read('late.mkv'))[0]).toBeCloseTo(3.5, 1)
  }, 60_000)

  it('leave the hum of a room out', async () => {
    expect((await read('hum.wav'))[100] / 2).toBeGreaterThan(22)
  }, 60_000)

  it('of a film without sound are none', async () => {
    expect(await read('silent film.mp4')).toHaveLength(0)
  }, 60_000)

  it('of a file that cannot be read are an answer without its name', async () => {
    await expect(read('Bride and Groom.mp4')).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
    await expect(read('nothing here.mp4')).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
  }, 60_000)

  it('are not read to the end once they are not wanted, by their id or all of them', async () => {
    const levels = createLevels()
    const one = levels.read({ id: 'one', path: at('beep.wav') })
    const two = levels.read({ id: 'two', path: at('beep.wav') })
    levels.cancel({ id: 'one' })
    await expect(one).rejects.toThrow('Cancelled')
    expect(await two).not.toHaveLength(0)
    const three = levels.read({ id: 'three', path: at('beep.wav') })
    levels.stop()
    await expect(three).rejects.toThrow('Cancelled')
  }, 60_000)
})
