import { cpus } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { speedVideoFilter } from '@shared/render/speed'
import { ciNotice } from './helperDiag'
import { FFMPEG, outputDir, run } from './output'

/*
 * A reading, not a guard. On 2027-01-01 the 2018 Windows build ended twice in one run with 0xC0000005 (it read or wrote where
 * it may not) while it made smooth slow motion, in two tests that had passed in every run before. So the same clip is made over
 * and over here, as the app makes it and without its two finest steps, beside a plain slow motion; the notice says how many
 * ended that way and on which processor.
 */

const TIMES = process.platform === 'win32' ? 40 : 4
const AT_ONCE = 4
const CRASHED = 3221225477
let dir = ''
let source = ''

beforeAll(async () => {
  dir = await outputDir('smoothCrash')
  source = join(dir, 'moving.mp4')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=64x36:rate=30:duration=3', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv420p', source])
}, 60_000)

/** How each of `TIMES` runs ended: 0, or ffmpeg's own code. */
async function endings(filter: string): Promise<number[]> {
  const ended: number[] = []
  let left = TIMES
  const one = async (): Promise<void> => {
    while (left-- > 0) {
      const code = await run(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-ss', '0.1', '-i', source, '-vf', `trim=start=0:duration=1,${filter},format=yuv420p`, '-f', 'null', '-'])
        .then(() => 0, (err: { code?: number }) => err.code ?? -1)
      ended.push(code)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, one))
  return ended
}

describe('smooth slow motion, made over and over', () => {
  it('says how many runs ended in a crash, and on which processor', async () => {
    const app = speedVideoFilter(0.5, 30, true)!
    const ways = { 'as the app makes it': app, 'without vsbmc': app.replace(':vsbmc=1', ''), 'obmc': app.replace('mc_mode=aobmc:vsbmc=1', 'mc_mode=obmc'), 'blend': app.replace(/mi_mode=.*/, 'mi_mode=blend'), plain: speedVideoFilter(0.5, 30)! }
    expect(new Set(Object.values(ways)).size, 'five different ways').toBe(5)
    const said: string[] = []
    for (const [way, filter] of Object.entries(ways)) {
      const ended = await endings(filter)
      expect(ended).toHaveLength(TIMES)
      const others = ended.filter((code) => code !== 0 && code !== CRASHED)
      said.push(`${way}: ${ended.filter((code) => code === CRASHED).length} of ${TIMES} crashed${others.length ? `, others ended with ${[...new Set(others)].join(', ')}` : ''}`)
    }
    ciNotice('smoothCrash: the reading', `${process.platform}, ${cpus()[0]?.model ?? 'unknown processor'}, ${cpus().length} threads | ${said.join(' | ')}`)
  }, 240_000)
})
