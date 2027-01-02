import { cpus } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { speedVideoFilter } from '@shared/render/speed'
import { ciWarning } from './helperDiag'
import { FFMPEG, outputDir, run } from './output'

/*
 * Smooth slow motion stays inside its own memory (docs/EFFECTS.md §92).
 *
 * On 2027-01-01 the 2018 Windows build ended twice in one CI run with 0xC0000005 while it made smooth slow motion, and not
 * once in the run after it. `minterpolate`'s `mc_mode=aobmc` weighs a block by its neighbours, and on a picture whose width or
 * height is no multiple of its sixteen-pixel blocks it takes one behind the last column or row: a fault of both builds the app
 * ships. Whether it ends the program is luck, except under the Mac's Guard Malloc, which puts every piece of memory against a
 * page nobody may read. So there the app's own filter is made under it, beside the old one, which has to fail (or the check
 * checks nothing); on Windows both are made over and over, and the app's may not crash once.
 */

const WIN = process.platform === 'win32'
const CRASHED = WIN ? 3221225477 : 'SIGBUS or SIGSEGV'
const app = speedVideoFilter(0.5, 30, true)!
const old = app.replace('mc_mode=obmc', 'mc_mode=aobmc')
/** 64x36 is the clip CI fell over; 1080 is no multiple of 16; 130x98 has two pixels over each way, the fewest that count. */
const SIZES = ['64x36', '160x120', '130x98', '270x480', '1920x1080', '1080x1920']
let dir = ''

/** How one run ended: 0, `CRASHED`, or whatever else ffmpeg said. */
async function ending(filter: string, size: string, env: NodeJS.ProcessEnv = process.env): Promise<number | string> {
  const source = join(dir, `${size}.mp4`)
  return run(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', source, '-vf', `${filter},format=yuv420p`, '-f', 'null', '-'], { env, timeout: 60_000 }).then(
    () => 0,
    (err: { code?: number | string; signal?: string | null; message: string }) => (err.signal === 'SIGBUS' || err.signal === 'SIGSEGV' ? CRASHED : err.code ?? err.message)
  )
}

beforeAll(async () => {
  dir = await outputDir('smoothCrash')
  for (const size of SIZES) await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `mandelbrot=size=${size}:rate=30`, '-frames:v', '8', '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, `${size}.mp4`)])
}, 120_000)

describe('smooth slow motion', () => {
  it.runIf(process.platform === 'darwin')('reads nothing outside its own memory, where the finer way it once used does', async () => {
    const guarded = { ...process.env, DYLD_INSERT_LIBRARIES: '/usr/lib/libgmalloc.dylib' }
    for (const size of SIZES) expect(await ending(app, size, guarded), `the app's, ${size}`).toBe(0)
    // And what stands before a piece of memory.
    for (const size of SIZES) expect(await ending(app, size, { ...guarded, MALLOC_PROTECT_BEFORE: '1' }), `the app's, ${size}, from the front`).toBe(0)
    // Whether the old one strays hangs on what moves in the last blocks too: all six sizes on one Mac, five on CI's.
    const strayed: string[] = []
    for (const size of SIZES) if ((await ending(old, size, guarded)) === CRASHED) strayed.push(size)
    expect(strayed.length, 'the old one strays nowhere: the check sees nothing').toBeGreaterThan(0)
  }, 240_000)

  it.runIf(WIN)('ends no run on Windows, made over and over', async () => {
    const said: string[] = []
    for (const [name, filter] of [['the old one', old], ['the app’s', app]] as const) {
      const ends: (number | string)[] = []
      for (const size of SIZES) {
        const big = size.includes('1920')
        for (let i = 0; i < (big ? 2 : 6); i++) ends.push(...(await Promise.all(Array.from({ length: 3 }, () => ending(filter, size)))))
      }
      const crashed = ends.filter((end) => end === CRASHED).length
      said.push(`${name}: ${crashed} of ${ends.length} crashed`)
      if (filter === app) expect(ends.filter((end) => end !== 0), 'the app’s').toEqual([])
    }
    ciWarning('smoothCrash: the reading', `${cpus()[0]?.model ?? 'unknown processor'}, ${cpus().length} threads | ${said.join(' | ')}`)
  }, 240_000)
})
