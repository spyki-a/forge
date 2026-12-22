import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { readdir, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

/*
 * One split of a song at a time, and nothing half written left behind (Round
 * 10, item 10.21). Stop now ends Beat sync's wait for the split at once while
 * main goes on with it, so a second build can ask for the same song in the
 * middle: it must wait for that split, not read the voice file it is still
 * writing. The files' names are kept for good, so a split that fails takes
 * its own away.
 *
 * ffmpeg is a stand-in that writes both files at its start, as the real one
 * opens them, and ends when the case says so.
 */

const userData = mkdtempSync(join(tmpdir(), 'forge-stems-one-'))
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

const runs = vi.hoisted(() => [] as { args: string[]; end: (err: Error | null) => void }[])
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFile: (_file: string, args: string[], _options: unknown, done: (err: Error | null, out: string) => void) => {
    const files = args.filter((a) => a.endsWith('.voice.wav') || a.endsWith('.instrumental.wav'))
    const started = Promise.all(files.map((f) => writeFile(f, 'half')))
    runs.push({ args, end: (err) => void started.then(() => done(err, '')) })
  }
}))

const { splitStems } = await import('../src/main/stems')

const until = async (count: number): Promise<void> => {
  for (let i = 0; i < 500 && runs.length < count; i++) await new Promise((done) => setTimeout(done, 1))
  expect(runs).toHaveLength(count)
}
/** Long enough for a second ffmpeg to have been started, had one been. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 30))

let song = ''
let songs = 0
beforeEach(async () => {
  runs.length = 0
  song = join(userData, `song-${++songs}.wav`)
  await writeFile(song, `a song ${songs}`)
})
afterAll(() => rmSync(userData, { recursive: true, force: true }))

const kept = async (): Promise<string[]> => (await readdir(join(userData, 'stems'))).sort()

describe('splitting a song', () => {
  it('two asks for one song while it is split are one ffmpeg and one answer, given only when it has ended', async () => {
    const first = splitStems(song)
    await until(1)
    let answered = false
    // Both files are there and not empty by now: the very thing the second ask must not take for a finished split.
    await settle()
    const second = splitStems(song)
    void second.then(() => (answered = true))
    await settle()
    expect(runs).toHaveLength(1)
    expect(answered).toBe(false)
    runs[0].end(null)
    expect(await second).toEqual(await first)
    expect(basename((await first).voice)).toMatch(/^[0-9a-f]{16}\.voice\.wav$/)
    // Afterwards the files on disk answer, with no ffmpeg.
    expect(await splitStems(song)).toEqual(await first)
    expect(runs).toHaveLength(1)
  })

  it('two asks in one moment are one ffmpeg too', async () => {
    const both = Promise.all([splitStems(song), splitStems(song)])
    await until(1)
    await settle()
    expect(runs).toHaveLength(1)
    runs[0].end(null)
    const [a, b] = await both
    expect(a).toEqual(b)
  })

  it('a split that fails leaves neither file, fails for both who asked, and the next ask starts again', async () => {
    const before = await kept().catch(() => [])
    const asks = [splitStems(song), splitStems(song)].map((p) => p.then(() => 'split', (err: Error) => err.message))
    await until(1)
    runs[0].end(new Error('ffmpeg stopped'))
    expect(await Promise.all(asks)).toEqual(['ffmpeg stopped', 'ffmpeg stopped'])
    expect(await kept()).toEqual(before)
    const again = splitStems(song)
    await until(2)
    runs[1].end(null)
    expect(basename((await again).instrumental)).toMatch(/^[0-9a-f]{16}\.instrumental\.wav$/)
    expect(await kept()).toHaveLength(before.length + 2)
  })

  it('another song, or the same one changed, does not wait for it', async () => {
    const one = splitStems(song)
    await until(1)
    await writeFile(song, 'the same song, longer now')
    await utimes(song, new Date(1_000_000), new Date(1_000_000))
    const two = splitStems(song)
    await until(2)
    runs[1].end(null)
    await two
    runs[0].end(null)
    await one
    expect((await one).voice).not.toBe((await two).voice)
  })
})
