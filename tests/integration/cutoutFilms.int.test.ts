import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, truncateSync, utimesSync, writeFileSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import sharp from 'sharp'
import { FILM_NOT_READ, NO_PRESS, PRINTING_FAILED, cellIn, isUncut, type CutoutProgress, type FoundFilm, type PrintAsk, type PrintedFile } from '@shared/cutoutCalls'
import type { FilmStretch, PrintLook } from '@shared/cutout'
import type { PeopleParams } from '@shared/sidecar/protocol'
import { FILM_FILE, PRINT_FILE } from '../../src/main/cacheSweep'
import { createCutouts, filmKeyOf, type Cutouts } from '../../src/main/cutouts'
import { FFMPEG, outputDir, run } from './output'

/*
 * Finding the person in a video and printing it, main's half (main/cutouts.ts),
 * with real films drawn here, the real ffmpeg, and a stand-in for the AI helper
 * that calls every red place the person. What the real finder says of a real
 * person is tests/sidecar/test_people.py's and the eye's.
 */

const LOOK: PrintLook = { kind: 'dots', dot: 0.03, ink: '#14110f', paper: '#faf4e2' }
const WHOLE = { x: 0, y: 0, width: 1, height: 1 }
const FPS = 30
let dir = ''
let userData = ''
let made = 0
/** `walks`: eight seconds of a red man before a blue wall, who has gone after 130 frames. `large`: three frames, 900 by 1400. `talks`: the wall for a second and the man in one last picture, with four seconds of sound. `cover`: one picture of him, and the sound. */
const films = { walks: '', large: '', talks: '', cover: '' }

const man = (fill: string): string => `<g fill="${fill}" transform="translate(-70 -25) scale(.3)"><ellipse cx="500" cy="250" rx="90" ry="120"/><rect x="455" y="330" width="90" height="80"/><path d="M300 900L320 520C360 420 420 390 500 390C580 390 640 420 680 520L700 900Z"/></g>`
const still = async (name: string, width: number, height: number, body: string): Promise<string> => {
  const path = join(dir, name)
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 240" preserveAspectRatio="none" width="${width}" height="${height}"><rect width="160" height="240" fill="#2040b0"/>${body}</svg>`)).png().toFile(path)
  return path
}
const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']

beforeAll(async () => {
  dir = await outputDir('cutout-films')
  const [there, gone, large] = [await still('there.png', 160, 240, man('#d02010')), await still('gone.png', 160, 240, ''), await still('large.png', 900, 1400, man('#d02010'))]
  films.walks = join(dir, 'Bride 5.30pm walks.mp4')
  films.large = join(dir, 'large.mp4')
  films.talks = join(dir, 'talks.mp4')
  films.cover = join(dir, 'cover.mp4')
  const input = (path: string, frames: number): string[] => ['-loop', '1', '-framerate', String(FPS), '-t', String(frames / FPS), '-i', path]
  // With a sound that goes on for four seconds after the last picture.
  await run(FFMPEG, ['-v', 'error', '-y', ...input(there, 130), ...input(gone, 110), '-f', 'lavfi', '-t', '12', '-i', 'sine=440', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a', ...x264, '-c:a', 'aac', films.walks])
  await run(FFMPEG, ['-v', 'error', '-y', ...input(large, 3), ...x264, films.large])
  const sound = ['-f', 'lavfi', '-t', '4', '-i', 'sine=440']
  await run(FFMPEG, ['-v', 'error', '-y', ...input(gone, 30), ...input(there, 1), ...sound, '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a', ...x264, '-c:a', 'aac', films.talks])
  await run(FFMPEG, ['-v', 'error', '-y', ...input(there, 1), ...sound, '-map', '0:v', '-map', '1:a', ...x264, '-c:a', 'aac', films.cover])
}, 60_000)

let helper: { finder: boolean | 'off'; cuts: boolean; /** What the finder is once a cut has failed. */ then: boolean | 'off'; asked: number[][]; atOnce: number; most: number; gate: Promise<void> | null; reached: () => void }
let told: CutoutProgress[] = []
let cut: Cutouts

beforeEach(() => {
  helper = { finder: true, cuts: true, then: true, asked: [], atOnce: 0, most: 0, gate: null, reached: () => undefined }
  userData = join(dir, `u${made++}`)
  told = []
  cut = createCutouts({
    userData, ffmpeg: FFMPEG, ffprobe: ffprobeInstaller.path,
    onProgress: (update) => told.push(update),
    sidecar: () => ({
      request: (async (method: string, params: PeopleParams, options?: { signal?: AbortSignal }) => {
        if (helper.finder === 'off') throw new Error('There is no AI helper')
        if (method === 'vision.peopleModel') return { present: helper.finder, bytes: 1, label: '', host: '' }
        expect(method).toBe('vision.people')
        helper.asked.push(params.runs)
        helper.most = Math.max(helper.most, ++helper.atOnce)
        try {
          helper.reached()
          await helper.gate
          if (options?.signal?.aborted) throw new Error('Cancelled')
          if (!helper.cuts) {
            helper.finder = helper.then
            throw new Error(`could not read ${params.frames}`)
          }
          const rgb = readFileSync(params.frames)
          expect(rgb.length).toBe(params.runs.reduce((sum, n) => sum + n, 0) * 256 * 256 * 3)
          await writeFile(params.out, Uint8Array.from({ length: rgb.length / 3 }, (_, i) => (rgb[3 * i] > 120 && rgb[3 * i + 2] < 100 ? 255 : 0)))
          return { frames: params.runs.length }
        } finally {
          helper.atOnce--
        }
      }) as never
    })
  })
})
/** Whatever a test did, nothing of it stands in the working folder, and every other name is one the sweeps know. */
afterEach(() => {
  const prints = join(userData, 'prints')
  if (!existsSync(prints)) return
  expect(existsSync(join(prints, 'work')) ? readdirSync(join(prints, 'work')) : []).toEqual([])
  for (const name of readdirSync(prints).filter((n) => n !== 'work')) expect([name, FILM_FILE.test(name), PRINT_FILE.test(name)]).toEqual([name, true, true])
})

const part = (at = 0, frames = 30): FilmStretch => ({ fps: FPS, runs: [{ at, frames }] })
const find = (film: FilmStretch, path = films.walks): Promise<FoundFilm[]> => cut.films({ id: 'p1', for: 'posters', films: [{ path, film }] })
const ask = (over: Partial<PrintAsk> = {}): PrintAsk => ({ picture: films.walks, film: part(), cut: 'subject', box: WHOLE, look: LOOK, shown: 160, side: 160, ...over })
const print = (id: string, ...prints: PrintAsk[]): ReturnType<Cutouts['print']> => cut.print({ id, for: id, prints })
const file = (answer: Awaited<ReturnType<Cutouts['print']>>[number]): PrintedFile => {
  if (!('path' in answer)) throw new Error(`nothing was printed: ${answer.missing}`)
  return answer
}
const gate = (): (() => void) => {
  let open = (): void => undefined
  helper.gate = new Promise((done) => (open = done))
  return open
}
/** The next cut has begun. */
const begun = (): Promise<void> => new Promise((done) => (helper.reached = done))

describe('finding the person in a video', () => {
  it('says where they are over all of it, and keeps two small pictures of its middle', async () => {
    const [found] = await find(part(0, 45))
    if (!('cut' in found) || found.cut !== 'subject') throw new Error(JSON.stringify(found))
    expect(found.facts).toMatchObject({ width: 160, height: 240, found: true, edges: { top: false, foot: true, left: false, right: false } })
    expect(found.facts.heads).toHaveLength(1)
    expect(told).toEqual([{ id: 'p1', stage: 'find', at: 1, of: 1, film: true }])
    const alone = await sharp(found.still.cut).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number): number[] => [...alone.data.subarray((y * alone.info.width + x) * 4).subarray(0, 4)]
    expect([alone.info.width, alone.info.height, alone.info.channels]).toEqual([160, 240, 4])
    expect([at(80, 60)[3], at(8, 8)[3]]).toEqual([255, 0])
    expect(at(80, 60)[0]).toBeGreaterThan(150)
    expect((await sharp(found.still.whole).metadata()).hasAlpha).toBe(false)
  })

  it('one who has left after 130 frames of 240 is not cut out: the poster would stand empty', async () => {
    expect(await find(part(0, 240))).toMatchObject([{ cut: 'whole', because: 'none', facts: { found: false } }])
    expect(await find(part(0, 130))).toMatchObject([{ cut: 'subject' }])
  })

  it('says why not: no finder, no helper, one that failed', async () => {
    helper.finder = false
    expect(await find(part())).toMatchObject([{ cut: 'whole', because: 'finder' }])
    expect(helper.asked).toEqual([])
    helper.finder = 'off'
    expect(await find(part())).toMatchObject([{ cut: 'whole', because: 'helper' }])
    helper.finder = true
    helper.cuts = false
    expect(await find(part())).toMatchObject([{ cut: 'whole', because: 'failed' }])
  })

  it('a file that is not there is gone; one that is there and cannot be read now is not, and is read as soon as it can be', async () => {
    const [text, nowhere] = [join(dir, 'notes.mp4'), join(dir, 'nowhere.mp4')]
    writeFileSync(text, 'not a film')
    expect(await find(part(), nowhere)).toEqual([{ gone: true }])
    expect(await print('p', ask({ picture: nowhere }))).toEqual([{ missing: 'picture' }])
    expect(await find(part(), text)).toEqual([{ unread: true }])
    await expect(print('p', ask({ picture: text }))).rejects.toThrow(FILM_NOT_READ)
    // Nothing can be written: a file stands where the working folder goes.
    mkdirSync(join(userData, 'prints'), { recursive: true })
    const inTheWay = join(userData, 'prints', 'work')
    writeFileSync(inTheWay, '')
    expect(await find(part())).toEqual([{ unread: true }])
    await rm(inTheWay)
    expect(await find(part())).toMatchObject([{ cut: 'subject' }])
  })

  it('a stretch that begins after the last picture shows that one, for a sound may go on after it, and nothing crashes', async () => {
    const seen = async (path: string, film: FilmStretch): Promise<string[]> => {
      const [found] = await find(film, path)
      if (!('still' in found)) throw new Error(JSON.stringify(found))
      const { data } = await sharp(found.still.whole).resize(16, 24).raw().toBuffer({ resolveWithObject: true })
      const [r, , b] = data.subarray((14 * 16 + 8) * 3)
      return [found.cut, r > b ? 'the man' : 'the wall', found.ends!.toFixed(1)]
    }
    // Its pictures end after 1.03 seconds, and the man is in the last one alone.
    for (const at of [1.02, 1.04, 2.4, 3.9]) expect(await seen(films.talks, part(at, 60)), String(at)).toEqual(['subject', 'the man', '1.0'])
    expect(await seen(films.cover, part(0.8, 60))).toEqual(['subject', 'the man', '0.0'])
    expect(await seen(films.walks, part(9))).toEqual(['whole', 'the wall', '8.0'])
    expect(await seen(films.walks, { fps: FPS, runs: [{ at: 1, frames: 5 }, { at: 7.9, frames: 30 }] })).toEqual(['whole', 'the wall', '8.0'])
    const [made] = (await print('p', ask({ picture: films.talks, film: part(2.4, 20) }))).map(file)
    expect([made.frames, isUncut(made.path), made.matte !== undefined]).toEqual([20, false, true])
    const { stdout } = await run(FFMPEG, ['-v', 'error', '-i', made.matte!, '-f', 'framemd5', '-'])
    expect(String(stdout).split('\n').filter((l) => /^0,/.test(l))).toHaveLength(20)
  }, 30_000)
})

describe('printing it', () => {
  it('makes a film with its outline beside it, once, and a second time only looks', async () => {
    const [made] = (await print('a', ask())).map(file)
    expect(made).toMatchObject({ width: 160, height: 240, frames: 30, size: statSync(made.path).size })
    expect([cellIn(made.path), isUncut(made.path)]).toEqual([4.8, false])
    expect(made.matte).toBe(made.path.replace('.mp4', '.matte.mp4'))
    expect(told).toEqual([{ id: 'a', stage: 'print', at: 1, of: 1, film: true }])
    const before = statSync(made.path).ino
    expect(await print('b', ask())).toEqual([made])
    expect([statSync(made.path).ino, helper.asked.length]).toEqual([before, 1])
    // One of the two has gone: both are made again.
    await rm(made.matte!)
    expect(await print('c', ask())).toMatchObject([{ path: made.path, matte: made.matte }])
    expect(existsSync(made.matte!)).toBe(true)
  })

  it('with a ground of its own it is all there, and has no outline', async () => {
    const [made] = (await print('a', ask({ look: { ...LOOK, ground: '#e4572e' } }))).map(file)
    expect(made.matte).toBeUndefined()
    const { stdout } = await run(FFMPEG, ['-v', 'error', '-i', made.path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' })
    const at = (x: number, y: number): number[] => [...(stdout as unknown as Buffer).subarray((y * 160 + x) * 3).subarray(0, 3)]
    at(8, 8).forEach((v, i) => expect(Math.abs(v - [0xe4, 0x57, 0x2e][i])).toBeLessThan(5))
    // The bare paper round the man, or his own dots: never the ground through him.
    const [r, g, b] = at(80, 200)
    expect(Math.max(r - g, g - b), `${r} ${g} ${b}`).toBeLessThan(40)
  })

  it('at a size that is odd in the film, in either direction or both', async () => {
    for (const [w, h] of [[811, 1300], [810, 1301], [811, 1301]]) {
      const [made] = (await print('a', ask({ picture: films.large, film: part(0, 3), box: { x: 0, y: 0, width: w / 900, height: h / 1400 }, shown: 271 }))).map(file)
      expect([made.width % 2, made.height % 2, made.frames]).toEqual([0, 0, 3])
    }
  }, 30_000)

  it('when the finder has gone since, it says so; a project’s own, that nobody asked for, is printed whole in its place', async () => {
    helper.finder = 'off'
    expect(await print('a', ask())).toEqual([{ missing: 'helper' }])
    helper.finder = false
    expect(await print('a', ask())).toEqual([{ missing: 'finder' }])
    const [whole] = (await print(`${NO_PRESS}1`, ask())).map(file)
    expect([isUncut(whole.path), whole.matte]).toEqual([true, undefined])
    helper.finder = true
    const [again] = (await print('b', ask())).map(file)
    expect([isUncut(again.path), again.matte !== undefined]).toEqual([false, true])
  })

  it('when it goes in the middle of a print, that is what is said of it, and a project’s own is printed whole; a cut that failed with the finder here is a print that failed', async () => {
    helper.cuts = false
    for (const then of [false, 'off'] as const) {
      Object.assign(helper, { finder: true, then })
      expect(await print('a', ask())).toEqual([{ missing: then === 'off' ? 'helper' : 'finder' }])
    }
    helper.finder = true
    const [whole] = (await print(`${NO_PRESS}1`, ask())).map(file)
    expect([isUncut(whole.path), whole.matte]).toEqual([true, undefined])
    Object.assign(helper, { finder: true, then: true })
    await expect(print('a', ask())).rejects.toThrow(PRINTING_FAILED)
  })

  it('as it was, for one that was made before: its own size and its own dot', async () => {
    const [made] = (await print('a', ask({ shown: 500, side: 1080, as: { width: 120, height: 180, cell: 6.5 } }))).map(file)
    expect([made.width, made.height, cellIn(made.path)]).toEqual([120, 180, 6.5])
  })

  it('the row says which one it is, when each is asked for by itself', async () => {
    await cut.print({ id: 'a', for: 'a', prints: [ask()], row: { at: 3, of: 9 } })
    expect(told).toEqual([{ id: 'a', stage: 'print', at: 3, of: 9, film: true }])
  })
})

describe('one at a time', () => {
  it('one that nobody pressed for says so only when it takes a while, and its line goes when it is stopped or done with', async () => {
    const id = `${NO_PRESS}1`
    const from = Date.now()
    await cut.print({ id, for: 'again', prints: [ask()], row: { at: 1, of: 2 } })
    // On a computer that is busy with something else it may take a while.
    if (Date.now() - from < 950) expect(told).toEqual([])
    told.length = 0
    const open = gate()
    const slow = cut.print({ id, for: 'again', prints: [ask({ film: part(1) })], row: { at: 2, of: 2 } })
    while (told.length === 0) await new Promise((done) => setTimeout(done, 20))
    expect(told).toEqual([{ id, stage: 'print', at: 2, of: 2, film: true }])
    open()
    await slow
    cut.cancel({ id })
    expect(told.slice(1)).toEqual([{ id, stage: 'print', at: 0, of: 0 }])
  })

  it('two presses for different things never cut or print together, and the second one says that it waits', async () => {
    const [open, first] = [gate(), begun()]
    const one = print('a', ask())
    await first
    const two = cut.films({ id: 'b', for: 'other', films: [{ path: films.walks, film: part(1) }] })
    while (!told.some((u) => u.waiting)) await new Promise((done) => setTimeout(done, 5))
    expect(told.at(-1)).toEqual({ id: 'b', stage: 'find', at: 1, of: 1, film: true, waiting: true })
    // Time enough for its frames, which take a tenth of this.
    await new Promise((done) => setTimeout(done, 700))
    expect([readdirSync(join(userData, 'prints', 'work')).length, helper.asked.length]).toEqual([1, 1])
    open()
    expect([(await one).length, (await two).length, helper.most]).toEqual([1, 1, 1])
  })

  it('a Stop ends it at once, whatever it is at, leaves nothing behind, and the next one is made', async () => {
    const [open, first] = [gate(), begun()]
    const stopped = expect(print('a', ask())).rejects.toThrow('Cancelled')
    await first
    const waits = expect(print('b', ask({ film: part(1) }))).rejects.toThrow('Cancelled')
    while (!told.some((u) => u.waiting)) await new Promise((done) => setTimeout(done, 5))
    await new Promise((done) => setTimeout(done, 1100))
    expect(told.at(-1)).toMatchObject({ id: 'b', waiting: true })
    // The one that only waits does not wait for the other's end.
    cut.cancel({ id: 'b' })
    await waits
    cut.cancel({ id: 'a' })
    open()
    await stopped
    helper.gate = null
    // In the middle of the print itself.
    const long = expect(print('c', ask({ film: part(0, 200), shown: 1080 }))).rejects.toThrow('Cancelled')
    while (!(existsSync(join(userData, 'prints', 'work')) && readdirSync(join(userData, 'prints', 'work'), { recursive: true }).some((name) => String(name).endsWith('.matte.part')))) await new Promise((done) => setTimeout(done, 5))
    const pressed = Date.now()
    cut.cancel({ id: 'c' })
    await long
    expect(Date.now() - pressed).toBeLessThan(1000)
    expect(readdirSync(join(userData, 'prints'))).toEqual(['work'])
    expect(readdirSync(join(userData, 'prints', 'work'))).toEqual([])
    file((await print('d', ask()))[0])
  }, 30_000)
})

describe('a film’s own name', () => {
  const goes = new AbortController().signal

  it('is read from three pieces of it, and forty gigabytes take no longer than four', async () => {
    const [path, twin, other] = ['long.mov', 'its twin.mov', 'another.mov'].map((name) => join(dir, name))
    // Windows gives such a file all of its room on the disk.
    const size = process.platform === 'win32' ? 200e6 : 40e9
    for (const [file, last] of [[path, 'a'], [twin, 'a'], [other, 'b']]) {
      writeFileSync(file, '')
      truncateSync(file, size - 1)
      writeFileSync(file, last, { flag: 'a' })
    }
    const from = Date.now()
    const key = await filmKeyOf(path, goes)
    expect(Date.now() - from).toBeLessThan(1000)
    expect(key).toMatch(/^[0-9a-f]{16}$/)
    expect(await filmKeyOf(twin, goes)).toBe(key)
    expect(await filmKeyOf(other, goes)).not.toBe(key)
    expect(await filmKeyOf(join(dir, 'nowhere.mov'), goes)).toBeNull()
    await expect(filmKeyOf(path, AbortSignal.abort())).rejects.toThrow('Cancelled')
    for (const file of [path, twin, other]) await rm(file)
  }, 60_000)
})

it('a film that is held begins its thirty days anew, and its outline with it', async () => {
  const [made] = (await print('a', ask())).map(file)
  const old = new Date(Date.now() - 1e9)
  for (const path of [made.path, made.matte!]) utimesSync(path, old, old)
  cut.hold(made.path)
  while (statSync(made.path).mtimeMs < Date.now() - 1e6 || statSync(made.matte!).mtimeMs < Date.now() - 1e6) await new Promise((done) => setTimeout(done, 5))
  expect([cut.isHeld(made.path), cut.isHeld(made.matte!), cut.isHeld(join(userData, basename(films.walks)))]).toEqual([true, true, false])
})
