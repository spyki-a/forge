import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PLAIN_FILE_UNREADABLE } from '../src/shared/errorText'
import { NOT_A_LOCAL_FILE } from '../src/shared/localPath'
import { VIDEO_CUTS_LONGEST_SECONDS, cutsAmong, videoCutsCancelRequest, videoCutsRequest, type VideoCutsProgress, type VideoLook } from '../src/shared/videoCuts'
import { CancelledError } from '../src/main/ffmpeg/run'
import type { FindShotsOptions, ShotsFound } from '../src/main/ffmpeg/shots'
import { createVideoCuts, type VideoCuts } from '../src/main/videoCuts'

/*
 * Where a video has cuts of its own: which of ffmpeg's marks are cuts, what
 * main takes from the page, and what it does not do twice. ffmpeg's own part
 * is tests/integration/videoCuts.int.test.ts.
 */

describe('which marks are cuts', () => {
  it('those that stand alone; light comes and goes within a fifth of a second', () => {
    expect(cutsAmong([1000, 4000, 9000])).toEqual([1000, 4000, 9000])
    // A flash of three frames, and one of six.
    expect(cutsAmong([1000, 4000, 4100, 9000, 9200])).toEqual([1000])
    // The next frame at 30 a second after that is a cut again.
    expect(cutsAmong([1000, 1233.333])).toEqual([1000, 1233.333])
    // Six frames, as ffmpeg tells them past ten seconds: six places in all.
    expect(cutsAmong([10033.3, 10233.4])).toEqual([])
  })

  it('and none of a run of them, however long', () => {
    expect(cutsAmong([500, ...Array.from({ length: 30 }, (_, i) => 3000 + i * 150), 9000])).toEqual([500, 9000])
  })

  it('in any order they come, and the marks themselves are left as they were', () => {
    const marks = [9000, 1000, 4100, 4000]
    expect(cutsAmong(marks)).toEqual([1000, 9000])
    expect(marks).toEqual([9000, 1000, 4100, 4000])
  })

  it('more than 120 of them are no edit: none is trusted. The light among them does not count', () => {
    const each = (n: number): number[] => Array.from({ length: n }, (_, i) => 1000 + i * 700)
    expect(cutsAmong(each(120))).toHaveLength(120)
    expect(cutsAmong(each(121))).toEqual([])
    expect(cutsAmong([...each(100), ...Array.from({ length: 60 }, (_, i) => 100_000 + i * 100)])).toEqual(each(100))
  })
})

describe('what crosses into main', () => {
  const good = { id: 'a', path: '/films/one.mp4', durationMs: 4000, fps: 30 }

  it('is an id, a file on this computer, its length and its rate', () => {
    expect(videoCutsRequest({ ...good, more: 1 })).toEqual(good)
    for (const bad of [undefined, {}, { ...good, id: '' }, { ...good, id: 'x'.repeat(101) }, { ...good, path: 7 }, { ...good, durationMs: 0 }, { ...good, durationMs: Number.NaN }, { ...good, fps: null }]) {
      expect(() => videoCutsRequest(bad)).toThrow(/expects/)
    }
    expect(videoCutsCancelRequest({ id: 'a' })).toBe('a')
    expect(() => videoCutsCancelRequest({})).toThrow(/expects/)
  })

  it('an address and a share are refused, and no refusal says what was sent', () => {
    for (const path of ['https://somebody.example/Bride.mp4', '\\\\server\\share\\Bride.mp4', 'Bride.mp4', 'concat:/a|/b']) {
      expect(() => videoCutsRequest({ ...good, path })).toThrow(new Error(NOT_A_LOCAL_FILE))
    }
    for (const bad of [{ ...good, path: '/films/Bride.mp4', fps: 0 }, { ...good, path: '/films/Bride.mp4', id: 3 }]) {
      expect(() => videoCutsRequest(bad)).toThrow(/^(?!.*Bride)/)
    }
  })
})

describe('main', () => {
  let dir = ''
  const at = (name: string): string => join(dir, name)
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forge cuts '))
    for (const name of ['one.mp4', 'two.mp4', 'Bride and Groom.mp4']) await writeFile(at(name), 'made up')
  })
  afterAll(() => rm(dir, { recursive: true, force: true }).catch(() => undefined))

  /** Each time a film was looked through, by its file, and how each of them ends. */
  let looks: FindShotsOptions[] = []
  let ends: { done: (marks: number[]) => void; failed: (error: Error) => void }[] = []
  let told: VideoCutsProgress[] = []
  /** The files whose picture's end was asked for, and what is said of it. */
  let probed: string[] = []
  let pictures: number | null = 8800
  let cuts: VideoCuts
  const look = (o: FindShotsOptions): Promise<ShotsFound> => {
    looks.push(o)
    return new Promise((resolve, reject) => {
      o.signal!.addEventListener('abort', () => reject(new CancelledError()))
      ends.push({ done: (marks) => resolve({ shots: [], cuts: marks.map((ms) => ({ ms, score: 1 })), scene: { threshold: 0.3, minShotMs: 500, backend: 'ffmpeg-select-rgb24' } }), failed: reject })
    })
  }
  const ask = (name: string, more: object = {}): Promise<VideoLook> => cuts.find({ id: name, path: at(name), durationMs: 9000, fps: 30, ...more })
  const found = (...cuts: number[]): VideoLook => ({ cuts, ends: 8800 })
  /** Until so many looks have begun: a file's size is read first. */
  const begun = async (n: number): Promise<void> => {
    for (let i = 0; i < 400 && looks.length < n; i++) await new Promise((r) => setTimeout(r, 5))
    expect(looks).toHaveLength(n)
  }
  beforeEach(() => {
    ;[looks, ends, told, probed, pictures] = [[], [], [], [], 8800]
    cuts = createVideoCuts({ onProgress: (update) => told.push(update), look, ends: async (path) => (probed.push(path), pictures) })
  })

  it('looks through the whole file once and says which of the marks are cuts', async () => {
    const answer = ask('one.mp4')
    await begun(1)
    expect(looks[0]).toMatchObject({ path: at('one.mp4'), durationMs: 9000, fps: 30 })
    expect([looks[0].startMs, looks[0].endMs]).toEqual([undefined, undefined])
    looks[0].onProgress!(0.5)
    ends[0].done([2000, 5000, 5100])
    expect(await answer).toEqual(found(2000))
    expect(told).toEqual([{ id: 'one.mp4', done: 0.5 }])
  })

  it('a second time it is not looked through again, under another id either; a file written again is', async () => {
    const answer = ask('one.mp4')
    await begun(1)
    ends[0].done([2000])
    await answer
    expect(await ask('one.mp4', { id: 'later' })).toEqual(found(2000))
    expect(looks).toHaveLength(1)
    expect(probed).toEqual([at('one.mp4')])
    // Another file of the same length and time is another film.
    const same = new Date(1_700_000_000_000)
    await Promise.all(['one.mp4', 'two.mp4'].map((name) => utimes(at(name), same, same)))
    const again = ask('one.mp4')
    await begun(2)
    ends[1].done([3000])
    expect(await again).toEqual(found(3000))
    const other = ask('two.mp4')
    await begun(3)
    ends[2].done([])
    expect(await other).toEqual(found())
    expect(await ask('two.mp4')).toEqual(found())
    expect(looks).toHaveLength(3)
  })

  it('a video longer than the limit is one take: it is not looked through, but asked where its picture ends', async () => {
    pictures = 199_000
    expect(await ask('one.mp4', { durationMs: VIDEO_CUTS_LONGEST_SECONDS * 1000 + 1000 })).toEqual({ cuts: [], ends: 199_000 })
    expect(looks).toHaveLength(0)
    expect(probed).toEqual([at('one.mp4')])
    cuts = createVideoCuts({ onProgress: () => undefined, look, ends: async () => null })
    const answer = ask('one.mp4', { durationMs: VIDEO_CUTS_LONGEST_SECONDS * 1000 })
    await begun(1)
    ends[0].done([])
    await answer
  })

  it('stops by its id, all of them at once, and before the first look too; what was stopped is not known', async () => {
    const [one, two] = [ask('one.mp4'), ask('two.mp4')]
    await begun(2)
    cuts.cancel({ id: 'one.mp4' })
    await expect(one).rejects.toThrow('Cancelled')
    cuts.stop()
    await expect(two).rejects.toThrow('Cancelled')
    const early = ask('one.mp4')
    cuts.cancel({ id: 'one.mp4' })
    await expect(early).rejects.toThrow('Cancelled')
    expect(looks).toHaveLength(2)
    const again = ask('one.mp4')
    await begun(3)
    ends[2].done([7000])
    expect(await again).toEqual(found(7000))
  })

  it('a stop while the end of its picture is asked, which takes no stop, is one all the same', async () => {
    let say: (ends: number | null) => void = () => undefined
    cuts = createVideoCuts({ onProgress: () => undefined, look, ends: () => (probed.push('asked'), new Promise((resolve) => (say = resolve))) })
    const answer = ask('one.mp4')
    const stopped = expect(answer).rejects.toThrow('Cancelled')
    await begun(1)
    ends[0].done([2000])
    for (let i = 0; i < 400 && probed.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
    cuts.cancel({ id: 'one.mp4' })
    say(8800)
    await stopped
    // Nor is it known the next time.
    void ask('one.mp4').catch(() => undefined)
    await begun(2)
    cuts.stop()
  })

  it('a second ask under one id ends the first', async () => {
    const first = ask('one.mp4')
    await begun(1)
    const second = ask('two.mp4', { id: 'one.mp4' })
    await expect(first).rejects.toThrow('Cancelled')
    await begun(2)
    ends[1].done([4000])
    expect(await second).toEqual(found(4000))
  })

  it('what ffmpeg says of a file is told to nobody', async () => {
    const answer = ask('Bride and Groom.mp4')
    const refused = expect(answer).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
    await begun(1)
    ends[0].failed(new Error(`${at('Bride and Groom.mp4')}: Invalid data found when processing input`))
    await refused
    // Nor is that an answer to keep.
    const again = ask('Bride and Groom.mp4')
    await begun(2)
    ends[1].done([7000])
    expect(await again).toEqual(found(7000))
  })
})
