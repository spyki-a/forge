import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { changesPartWay, soundsToLookAt } from '../src/main/render/evenSound'
import { startRender, sweepTemporaries } from '../src/main/render/renderJob'

/*
 * A sound that changes part way is written out in one shape before the export
 * (main/render/evenSound.ts): which files are, told by their bytes, and what
 * becomes of the copy. That the export then has every sound in it is
 * integration/lateSound.int.test.ts's.
 */

const spawned = vi.hoisted(() => ({
  calls: [] as { args: string[]; there: boolean }[],
  /** What each run of ffmpeg comes to, in order; the rest end well. `held` waits for its cancel. */
  outcomes: [] as ('ok' | 'fail' | 'held')[]
}))

vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { existsSync: exists, rmSync: remove, writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (options: { args: string[]; outputPath: string | null }) => {
      const copy = options.args.find((a) => /sound-[0-9a-f-]{36}\.wav$/.test(a))
      spawned.calls.push({ args: options.args, there: copy !== undefined && exists(copy) })
      const out = options.args[options.args.length - 1]
      write(out, 'NEW')
      const outcome = spawned.outcomes.shift() ?? 'ok'
      let cancel = (): void => undefined
      const promise =
        outcome === 'ok' ? Promise.resolve()
        : outcome === 'fail' ? Promise.reject(new Error('ffmpeg exited with code 1'))
        : new Promise<void>((_, reject) => {
            cancel = () => {
              remove(out)
              reject(new real.CancelledError())
            }
          })
      return { promise, cancel: () => cancel() }
    }
  }
})

/** MP3 frames at 128 kbit/s: mono or stereo, 44,100 or 48,000 Hz, of zeros after the head. */
function mp3(count: number, { mono = false, rate = 44100 } = {}): Buffer {
  const frame = Buffer.alloc(Math.floor((144 * 128_000) / rate))
  frame.set([0xff, 0xfb, 0x90 | (rate === 48000 ? 4 : 0), mono ? 0xc0 : 0x40])
  return Buffer.concat(Array.from({ length: count }, () => frame))
}
/** AAC frames of 200 bytes, 44,100 Hz. */
function adts(count: number, channels: number): Buffer {
  const frame = Buffer.alloc(200)
  frame.set([0xff, 0xf1, 0x50 | (channels >> 2), ((channels & 3) << 6) | (200 >> 11), (200 >> 3) & 255, ((200 & 7) << 5) | 0x1f, 0xfc])
  return Buffer.concat(Array.from({ length: count }, () => frame))
}
/** An ID3v2 tag of `length` bytes in all; one with the room has a piece of another sound in it, as a tag may. */
function id3(length: number): Buffer {
  const tag = Buffer.alloc(length)
  const size = length - 10
  tag.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127])
  if (length > 1_500) tag.set(mp3(3, { mono: true }), 40)
  return tag
}
const changes = (...parts: Buffer[]): Promise<boolean> => {
  const all = Buffer.concat(parts)
  return changesPartWay(async (place, length) => all.subarray(place, place + length))
}

describe('a sound that changes part way, told by its bytes', () => {
  it('MP3s joined, of other channels or another rate, in either order, with a tag between them or not', async () => {
    const [mono, stereo, faster] = [mp3(20, { mono: true }), mp3(20), mp3(20, { rate: 48000 })]
    expect(await changes(mono, stereo)).toBe(true)
    expect(await changes(stereo, mono)).toBe(true)
    expect(await changes(stereo, faster)).toBe(true)
    expect(await changes(id3(300), mono, id3(2_000), stereo)).toBe(true)
    // One that was cut short in the middle of a frame.
    expect(await changes(mono.subarray(0, -100), stereo)).toBe(true)
  })

  it('AACs joined', async () => {
    expect(await changes(adts(20, 2), adts(20, 1))).toBe(true)
    expect(await changes(adts(40, 2))).toBe(false)
  })

  it('one that keeps its shape does not, whatever its tags, its pictures and its end hold', async () => {
    expect(await changes(mp3(40))).toBe(false)
    expect(await changes(id3(300), mp3(20), id3(2_000), mp3(20))).toBe(false)
    // A head with no other where it would end is a stray pair of bytes.
    expect(await changes(mp3(20), Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(900), mp3(20))).toBe(false)
    expect(await changes(mp3(20), mp3(1, { mono: true }).subarray(0, 60))).toBe(false)
    for (const other of [Buffer.alloc(0), Buffer.alloc(5_000), Buffer.from('RIFF....WAVEfmt '), Buffer.alloc(5_000, 0xff)]) expect(await changes(other)).toBe(false)
  })

  it('wherever the change falls among the pieces the file is read in', async () => {
    // Frames of 417 bytes: 2,514 of them end a little under a megabyte, and a tag moves them over its end byte by byte.
    // The change is one whole frame and the last one's head: missed, if the frame on the border were passed over.
    const [first, then] = [mp3(2_514), mp3(2, { mono: true })]
    const over = (1 << 20) - first.length
    for (let shift = -12; shift <= 12; shift++) {
      const tag = id3(over + shift)
      expect(await changes(tag, first, then), `a change ${shift} bytes from the end of a piece`).toBe(true)
      expect(await changes(tag, first, mp3(3)), `no change, ${shift}`).toBe(false)
    }
    // And a tag longer than a piece, as a cover picture's is.
    expect(await changes(id3((1 << 20) + 5_000), first, then)).toBe(true)
    expect(await changes(id3((1 << 20) + 5_000), first, mp3(3))).toBe(false)
  })

  it('and stops when it is told to', async () => {
    let pieces = 0
    const all = mp3(10_000)
    expect(await changesPartWay(async (place, length) => { pieces++; return all.subarray(place, place + length) }, () => pieces > 0)).toBe(false)
    expect(pieces).toBe(1)
  })
})

const temp = mkdtempSync(join(tmpdir(), 'forge-even-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

const asset = (id: string, path: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path, name: id, kind: 'audio', durationFrames: 300, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1, ...over
})
const clip = (assetId: string, over: Partial<Clip> = {}): Clip => ({
  id: `c-${assetId}`, assetId, trackId: 'a1', start: 0, duration: 60, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const project = (assets: MediaAsset[], clips: Clip[]): Project => ({
  // Loudness off, so the export is one run of ffmpeg.
  ...emptyProject(), settings: { ...emptyProject().settings, loudness: undefined }, assets, clips
})

describe('which sounds are looked through', () => {
  it('the MP3s and AACs that are heard, each once', () => {
    const files = ['/m/a.mp3', '/m/b.AAC', '/m/c.wav', '/m/d.m4a', '/m/e.mp4', '/m/f.mp3', '/m/g.mp3']
    const all = files.map((path) => asset(path, path))
    const clips = [...files.slice(0, 5).map((id) => clip(id)), clip('/m/a.mp3', { id: 'again' }), clip('/m/f.mp3', { muted: true })]
    expect(soundsToLookAt(project(all, clips)).map((a) => a.path)).toEqual(['/m/a.mp3', '/m/b.AAC'])
  })
})

describe('the export job, with a sound that changes part way', () => {
  let n = 0
  beforeEach(() => {
    spawned.calls.length = 0
    spawned.outcomes.length = 0
  })
  afterEach(() => vi.restoreAllMocks())

  function start(...parts: Buffer[]): { handle: ReturnType<typeof startRender>; out: string; tmp: string; song: string } {
    const dir = join(temp, String(++n))
    mkdirSync(join(dir, 'out'), { recursive: true })
    const song = join(dir, 'song.mp3')
    writeFileSync(song, Buffer.concat(parts))
    const tmp = join(dir, 'tmp')
    const film = asset('v', join(dir, 'film.mp4'), { kind: 'video', width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: false })
    const handle = startRender({ project: project([film, asset('s', song)], [clip('v', { trackId: 'v1' }), clip('s')]), outputPath: join(dir, 'out', 'Final.mp4'), tempDir: tmp }, () => undefined)
    return { handle, out: join(dir, 'out'), tmp, song }
  }
  const JOINED = [mp3(20, { mono: true }), mp3(20)]
  const copiesIn = (tmp: string): string[] => (existsSync(tmp) ? readdirSync(tmp).filter((f) => f.startsWith('sound-')) : [])

  it('writes it out in one shape, at the project’s rate, exports that, and removes it', async () => {
    const { handle, tmp, song } = start(...JOINED)
    await handle.promise
    expect(spawned.calls).toHaveLength(2)
    const [made, exported] = spawned.calls
    const copy = made.args[made.args.length - 1]
    expect(made.args.slice(0, -1)).toEqual(['-i', song, '-map', '0:a:0', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_f32le', '-rf64', 'auto'])
    expect(exported.there, 'there while it is exported').toBe(true)
    const inputs = exported.args.filter((_, i) => exported.args[i - 1] === '-i')
    expect(inputs).toContain(copy)
    expect(inputs).not.toContain(song)
    expect(copiesIn(tmp)).toEqual([])
  })

  it('exports one that keeps its shape from its own file', async () => {
    const { handle, song } = start(...JOINED.slice(1))
    await handle.promise
    expect(spawned.calls).toHaveLength(1)
    expect(spawned.calls[0].args).toContain(song)
  })

  it('exports it as it is when the copy could not be made, and names no file in the log', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    spawned.outcomes.push('fail')
    const { handle, song } = start(...JOINED)
    await handle.promise
    expect(spawned.calls).toHaveLength(2)
    expect(spawned.calls[1].args).toContain(song)
    expect(said).toHaveBeenCalledTimes(1)
    expect(said.mock.calls[0].join(' ')).not.toContain('song')
  })

  it('leaves nothing of an export that failed, and the sweep takes what a quit left', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    spawned.outcomes.push('ok', 'fail')
    const { handle, tmp } = start(...JOINED)
    await expect(handle.promise).rejects.toThrow()
    expect(spawned.calls).toHaveLength(2)
    expect(copiesIn(tmp)).toEqual([])
    const { args } = spawned.calls[0]
    writeFileSync(args[args.length - 1], 'HALF')
    expect(await sweepTemporaries(tmp, 1_000, Date.now() + 5_000)).toEqual([expect.stringMatching(/^graph-/), expect.stringMatching(/^sound-/)])
  })

  it('leaves none of several when it is cancelled while a later one is made', async () => {
    spawned.outcomes.push('ok', 'held')
    const dir = join(temp, String(++n))
    mkdirSync(dir)
    const songs = ['a', 'b'].map((id) => asset(id, join(dir, `${id}.mp3`)))
    for (const { path } of songs) writeFileSync(path, Buffer.concat(JOINED))
    const film = asset('v', join(dir, 'film.mp4'), { kind: 'video', width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: false })
    const tmp = join(dir, 'tmp')
    const handle = startRender({ project: project([film, ...songs], [clip('v', { trackId: 'v1' }), clip('a'), clip('b', { trackId: 'a2' })]), outputPath: join(dir, 'Final.mp4'), tempDir: tmp }, () => undefined)
    await vi.waitFor(() => expect(spawned.calls).toHaveLength(2))
    expect(copiesIn(tmp)).toHaveLength(2)
    handle.cancel()
    await expect(handle.promise).rejects.toMatchObject({ name: 'CancelledError' })
    expect(copiesIn(tmp)).toEqual([])
  })

  it.each<[string, ('ok' | 'held')[]]>([
    ['while it is looked through', []], ['while the copy is made', ['held']], ['while it is exported', ['ok', 'held']]
  ])('leaves nothing when it is cancelled %s', async (_when, outcomes) => {
    spawned.outcomes.push(...outcomes)
    const { handle, out, tmp } = start(...JOINED)
    if (outcomes.length > 0) await vi.waitFor(() => expect(spawned.calls).toHaveLength(outcomes.length))
    handle.cancel()
    await expect(handle.promise).rejects.toMatchObject({ name: 'CancelledError' })
    await vi.waitFor(() => expect(copiesIn(tmp)).toEqual([]))
    expect(spawned.calls).toHaveLength(outcomes.length)
    expect(readdirSync(out)).toEqual([])
  })
})
