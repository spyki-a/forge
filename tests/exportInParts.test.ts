import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { DEFAULT_ENCODE, type EncodeSpec } from '@shared/render/encode'
import { DEFAULT_KEY } from '@shared/render/chromaKey'
import type { Computer } from '@shared/render/parts'
import { exportFailure, plainError, PLAIN_DISK_FULL, PLAIN_FILE_UNREADABLE, PLAIN_TOO_MANY_PIECES } from '@shared/errorText'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { joinArgs, leastBytes, PARTS_FOLDER, partsFolder, partsList, renderInParts } from '../src/main/render/exportParts'
import { filmEnds, filmPixels } from '../src/main/render/filmFacts'
import { startRender, sweepTemporaries, type RenderOptions } from '../src/main/render/renderJob'

/*
 * An export made in parts, as the job runs it (main/render/exportParts.ts):
 * what is run and in which order, the bar, and that a Stop, a failure and a
 * full disk at every stage leave the chosen file as it was and nothing beside
 * it. ffmpeg is played here; the real one is tests/integration/exportParts.int.test.ts.
 */

interface Call {
  args: string[]
  outputPath: string | null
  cwd?: string
  durationMs?: number | null
  /** Its filter graph, which stands in a file of its own. */
  graph?: string
}
const ffmpeg = vi.hoisted(() => ({
  calls: [] as { args: string[]; outputPath: string | null; cwd?: string; durationMs?: number | null; graph?: string }[],
  /** What the run of this number does: ends well when it says nothing. */
  at: (_run: number): 'wait' | Error | undefined => undefined,
  /** What stood in the parts' folder at each run. */
  stood: [] as string[][],
  logged: [] as string[],
  /** What the films say their pixels are. */
  format: 'yuv420p',
  /** And when their last picture begins. */
  last: 300
}))

vi.mock('../src/main/log', async (original) => ({ ...(await original<typeof import('../src/main/log')>()), writeLog: (level: string, scope: string, text: string) => ffmpeg.logged.push(`${level} ${scope} ${text}`) }))
vi.mock('../src/main/ffmpeg/probe', async (original) => ({ ...(await original<typeof import('../src/main/ffmpeg/probe')>()), probePixelFormat: () => Promise.resolve(ffmpeg.format), probeFilmEnd: () => Promise.resolve({ last: ffmpeg.last }) }))
vi.mock('../src/main/ffmpeg/run', async (original) => {
  const real = await original<typeof import('../src/main/ffmpeg/run')>()
  const { existsSync: there, readdirSync: list, readFileSync: read, rmSync: remove, writeFileSync: write } = await import('node:fs')
  const { basename: name, dirname: folder } = await import('node:path')
  return {
    ...real,
    runFfmpeg: (o: Call & { onProgress?: (p: number, speed: string | null) => void }) => {
      const script = o.args.indexOf('-filter_complex_script')
      const run = ffmpeg.calls.push({ args: o.args, outputPath: o.outputPath, cwd: o.cwd, durationMs: o.durationMs, graph: script < 0 ? undefined : read(o.args[script + 1], 'utf8') }) - 1
      const last = o.args[o.args.length - 1]
      // The reading of a steady clip writes to nothing, and its filter to the file.
      const out = last === '-' ? o.outputPath! : last
      const parts = o.cwd ?? folder(out)
      ffmpeg.stood.push(parts.endsWith('.parts') && there(parts) ? list(parts).sort() : [])
      write(out, `run ${run} ${name(out)}`)
      const does = ffmpeg.at(run)
      let stop = (): void => undefined
      const promise = new Promise<void>((resolve, reject) => {
        // As the real one does before it settles: a half-written file goes.
        const ends = (err: Error): void => {
          remove(out, { force: true })
          reject(err)
        }
        stop = () => ends(new real.CancelledError())
        o.onProgress?.(0.4, '2x')
        if (does === 'wait') return
        if (does) return ends(does)
        o.onProgress?.(1, null)
        resolve()
      })
      return { promise, cancel: () => stop() }
    }
  }
})

const temp = mkdtempSync(join(tmpdir(), 'forge-parts-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))
beforeEach(() => {
  ffmpeg.calls.length = 0
  ffmpeg.stood.length = 0
  ffmpeg.logged.length = 0
  ffmpeg.at = () => undefined
  ffmpeg.format = 'yuv420p'
  ffmpeg.last = 300
})
const folder = (name: string): string => mkdtempSync(join(temp, `${name}-`))

/** Eight pieces of 4K of two seconds; `SMALL` holds two of them in one part. */
function project(): Project {
  const film: MediaAsset = { id: 'uhd', path: '/films/uhd.mov', name: 'uhd.mov', kind: 'video', durationFrames: 9000, width: 3840, height: 2160, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
  const clips: Clip[] = Array.from({ length: 8 }, (_, i) => ({
    id: `c${i}`, assetId: 'uhd', trackId: 'v1', start: i * 60, duration: 60, inPoint: 30, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }))
  const empty = emptyProject()
  // Loudness off, so every ffmpeg here is the export's own (tests/mixLoudness.test.ts has the runs that measure).
  return { ...empty, settings: { ...empty.settings, width: 1080, height: 1920, fps: 30, loudness: undefined }, assets: [film], clips }
}
const SMALL: Computer = { memory: 7e9, cores: 8, platform: process.platform }
const ROOMY: Computer = { ...SMALL, memory: 64e9 }
const start = (dir: string, more: Partial<RenderOptions> = {}, onProgress: (p: number) => void = () => undefined): ReturnType<typeof startRender> =>
  startRender({ project: project(), outputPath: join(dir, 'Final.mp4'), tempDir: join(dir, 'tmp'), computer: SMALL, ...more }, onProgress)
/** Everything under the folder, but for the folder of temporaries and a graph in it, which a failed export keeps for a week (renderJob.ts). */
const left = (dir: string): string[] => readdirSync(dir, { recursive: true }).map(String).filter((n) => n !== 'tmp' && !/^tmp.graph-[0-9a-f-]{36}\.txt$/.test(n)).sort()
const until = async (what: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !what(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(what()).toBe(true)
}
const value = (args: string[], flag: string): string => args[args.indexOf(flag) + 1]

describe('an export made in parts', () => {
  it('makes the sound, then each part of the picture, then one file of them, under the chosen name', async () => {
    const dir = folder('well')
    writeFileSync(join(dir, 'Final.mp4'), 'OLD')
    const bar: number[] = []
    await start(dir, {}, (p) => bar.push(p)).promise
    const { calls } = ffmpeg
    const names = calls.map((c) => basename(c.outputPath!))
    const parts = names.slice(1, -1)
    expect(parts.length).toBeGreaterThan(2)
    expect(names[0]).toBe('sound.mp4')
    expect(parts).toEqual(parts.map((_, i) => `000${i + 1}.mp4`))
    expect(names.at(-1)).toMatch(/^Final\.mp4\.[0-9a-f]{8}\.part$/)
    // The sound: no picture. A part: no sound, and a stretch of its own.
    expect(calls[0].args).toContain('-c:a')
    expect(calls[0].args).not.toContain('-c:v')
    for (const { args } of calls.slice(1, -1)) {
      expect(args).toContain('-c:v')
      expect(args).not.toContain('-c:a')
    }
    // Their lengths, which are all of it, once.
    const seconds = calls.slice(1, -1).map(({ args }) => Number(value(args, '-t')))
    expect(seconds.reduce((a, b) => a + b, 0)).toBeCloseTo(16, 6)
    expect(Number(value(calls[0].args, '-t'))).toBeCloseTo(16, 6)
    // One folder, beside the film and on its disk; every run's file in it, and each only once.
    const home = dirname(calls[0].outputPath!)
    expect(basename(home)).toMatch(/^Final\.mp4\.[0-9a-f]{8}\.parts$/)
    expect(dirname(home)).toBe(dir)
    expect(calls.at(-1)).toMatchObject({ cwd: home, durationMs: 16_000 })
    expect(ffmpeg.stood.at(-1)).toEqual([...parts, 'list.txt', 'sound.mp4'])
    expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe(`run ${calls.length - 1} ${names.at(-1)}`)
    expect(left(dir)).toEqual(['Final.mp4'])
    // The bar goes from nought to one, once.
    expect(bar.every((p, i) => p > 0 && p <= 1 && (i === 0 || p >= bar[i - 1] - 1e-9))).toBe(true)
    expect(bar.at(-1)).toBeCloseTo(1, 9)
    expect(bar[0]).toBeLessThan(0.02)
    // One line of the log, of numbers and no name.
    expect(ffmpeg.logged).toHaveLength(1)
    expect(ffmpeg.logged[0]).toMatch(/^info export made in \d parts: about \d\.\d GB of memory in one go, and the computer has 7\.0 GB$/)
  })

  it('is made where every clip is heard: their sounds are as many files more, and a Mac opens 256', async () => {
    const p = project()
    const film = { ...p.assets[0], width: 64, height: 64 }
    const runs = async (muted: boolean): Promise<number[]> => {
      ffmpeg.calls.length = 0
      const clips = Array.from({ length: 120 }, (_, i) => ({ ...p.clips[0], id: `c${i}`, start: i * 3, duration: 3, muted }))
      await start(folder(`heard-${!muted}`), { project: { ...p, assets: [film], clips }, computer: { ...ROOMY, platform: 'darwin' } }).promise
      return ffmpeg.calls.map(({ args }) => args.filter((arg) => arg === '-i').length)
    }
    expect(await runs(true)).toEqual([120])
    // The sound, the picture in one part, and the join.
    expect(await runs(false)).toEqual([120, 120, 2])
  })

  it('is told where the films end: a last picture that is held takes room', async () => {
    const p = project()
    const edit = { ...p, assets: [{ ...p.assets[0], width: 1080, height: 1920 }], clips: Array.from({ length: 40 }, (_, i) => ({ ...p.clips[0], id: `c${i}`, start: i * 12, duration: 12 })) }
    const runs = async (last: number): Promise<number> => {
      ffmpeg.last = last
      ffmpeg.calls.length = 0
      await start(folder(`ends-${last}`), { project: edit, computer: { ...SMALL, memory: 14.2e9 }, ...({ filmEnds: { uhd: { last: last === 300 ? 0.5 : 300 } } } as Partial<RenderOptions>) }).promise
      expect(ffmpeg.calls.some(({ graph }) => graph?.includes('eof_action=repeat'))).toBe(last === 0.5)
      return ffmpeg.calls.length
    }
    // 4.4 GB of 14.2 in one go, and 5.1 where each of the forty holds one. What a caller says of the ends is not listened to: only main has read them.
    expect(await runs(300)).toBe(1)
    expect(await runs(0.5)).toBeGreaterThan(3)
    expect(ffmpeg.logged.at(-1)).toMatch(/about 5\.\d GB of memory in one go/)
  })

  it('hands every part all that one go is made with: the size, Steady, a look’s copy, the key’s scale, both kinds of captions, what the pictures are', async () => {
    const dir = folder('all')
    // A palette PNG by its header alone, whose name says something else.
    const palette = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('\0\0\0\rIHDR\0\0\x01\0\0\0\x01\0\x08\x03\0\0\0crc!\0\0\0\x01tRNS\0', 'latin1')])
    writeFileSync(join(dir, 'logo.jpg'), palette)
    writeFileSync(join(dir, 'Свадьба.cube'), 'LUT_3D_SIZE 2\n')
    writeFileSync(join(dir, 'words.ass'), '[Script Info]\n')
    const plain = project()
    const logo: MediaAsset = { ...plain.assets[0], id: 'logo', path: join(dir, 'logo.jpg'), name: 'logo.jpg', kind: 'image', width: 256, height: 256, fps: null, hasAudio: false }
    const lut = { file: join(dir, 'Свадьба.cube'), intensity: 0.5, name: 'Свадьба' } as NonNullable<Clip['color']['lut']>
    const pieces = plain.clips.map((c): Clip => ({ ...c, steady: true, key: DEFAULT_KEY, color: { ...c.color, lut } }))
    const over: Clip = { ...plain.clips[0], id: 'over', assetId: 'logo', trackId: 'v2', duration: 480, inPoint: 0, motion: { kind: 'kenburns', direction: 'in', amount: 0.2 } }
    const more: Partial<RenderOptions> = {
      project: { ...plain, assets: [...plain.assets, logo], clips: [...pieces, over] }, canvas: { width: 540, height: 960 }, keyScale: 1.25,
      steadyDir: join(dir, 'steady'), subtitlesPath: join(dir, 'words.ass'), captionOverlay: { listPath: '/bake/captions.txt', y: 700, height: 90 }
    }
    const pictures = (): Call[] => ffmpeg.calls.filter(({ args }) => args.includes('[vout]'))
    await start(dir, { ...more, computer: ROOMY }).promise
    const [one] = pictures()
    ffmpeg.calls.length = 0
    await start(dir, more).promise
    const parts = pictures()
    expect(parts.length).toBeGreaterThan(1)
    const KINDS = {
      size: /color=c=black:s=\d+x\d+/g, steady: /(?:vidstabtransform|deshake)=[^,;]*/g, look: /lut3d=[^,;]*/g, key: /chromakey=[^,;]*/g, captions: /ass=[^,;[]*/g, clear: /format=rgba,(?:[^;]*,)?zoompan/g
    }
    const found = ({ graph }: Call, kind: RegExp): string[] => [...graph!.matchAll(kind)].map(([text]) => text)
    expect(found(one, KINDS.size)).toEqual(['color=c=black:s=540x960'])
    expect(found(one, KINDS.look)[0]).toMatch(/look-[0-9a-f]{32}\.cube/)
    for (const part of parts) {
      for (const [name, kind] of Object.entries(KINDS)) {
        expect(found(part, kind), name).not.toEqual([])
        expect(found(one, kind), name).toEqual(expect.arrayContaining(found(part, kind)))
      }
      expect(part.args).toContain('/bake/captions.txt')
      expect(part.cwd).toBe(one.cwd)
    }
  })

  it('is not made so on a computer with room for it, and then nothing of its one run is another', async () => {
    await start(folder('one'), { computer: ROOMY }).promise
    expect(ffmpeg.calls).toHaveLength(1)
    expect(ffmpeg.calls[0].args).toContain('-c:a')
    expect(ffmpeg.calls[0].args).toContain('-c:v')
    expect(ffmpeg.calls[0].args).not.toContain('-noaccurate_seek')
    expect(ffmpeg.logged).toEqual([])
  })

  it('asks the films first where that decides it: a phone’s HDR takes twice an ordinary film’s room', async () => {
    const between = { ...SMALL, memory: 10e9 }
    await start(folder('plain'), { computer: between }).promise
    expect(ffmpeg.calls).toHaveLength(1)
    ffmpeg.format = 'yuv420p10le'
    await start(folder('deep'), { computer: between }).promise
    expect(ffmpeg.calls.length).toBeGreaterThan(4)
  })

  it('makes only what is between the marks, each part of it', async () => {
    await start(folder('marks'), { range: { start: 30, end: 451 } }).promise
    const seconds = ffmpeg.calls.slice(1, -1).map(({ args }) => Number(value(args, '-t')))
    expect(seconds.length).toBeGreaterThan(1)
    expect(seconds.reduce((a, b) => a + b, 0)).toBeCloseTo(421 / 30, 5)
  })

  it('stopped at any stage, ends as stopped with the old film kept and nothing beside it', async () => {
    const runs = async (): Promise<number> => {
      ffmpeg.calls.length = 0
      await start(folder('count')).promise
      return ffmpeg.calls.length
    }
    const all = await runs()
    for (let stage = 0; stage < all; stage++) {
      const dir = folder(`stop-${stage}`)
      writeFileSync(join(dir, 'Final.mp4'), 'OLD')
      ffmpeg.calls.length = 0
      ffmpeg.at = (run) => (run === stage ? 'wait' : undefined)
      const job = start(dir)
      await until(() => ffmpeg.calls.length === stage + 1)
      job.cancel()
      await expect(job.promise, `stage ${stage}`).rejects.toMatchObject({ name: 'CancelledError' })
      // Gone by the time the job says it ended: a quit waits for that and no longer.
      expect(left(dir), `stage ${stage}`).toEqual(['Final.mp4'])
      expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('OLD')
      await new Promise((r) => setTimeout(r, 20))
      expect(ffmpeg.calls, 'and nothing more is started').toHaveLength(stage + 1)
    }
  })

  it('stopped before the first run, or between two, starts nothing more', async () => {
    const dir = folder('early')
    const job = start(dir)
    job.cancel()
    await expect(job.promise).rejects.toMatchObject({ name: 'CancelledError' })
    expect(ffmpeg.calls).toEqual([])
    expect(left(dir)).toEqual([])
    let stop = (): void => undefined
    const between = start(dir, {}, (p) => p > 0.3 && stop())
    stop = () => {
      stop = () => undefined
      // Just as the run ends well.
      void Promise.resolve().then(between.cancel)
    }
    await expect(between.promise).rejects.toMatchObject({ name: 'CancelledError' })
    expect(ffmpeg.calls.length).toBeGreaterThan(1)
    expect(ffmpeg.calls.at(-1)!.args).not.toContain('concat')
    expect(left(dir)).toEqual([])
  })

  it('that fails at any stage says ffmpeg’s own reason and leaves nothing beside the old film', async () => {
    await start(folder('count')).promise
    const all = ffmpeg.calls.length
    for (let stage = 0; stage < all; stage++) {
      const dir = folder(`fail-${stage}`)
      writeFileSync(join(dir, 'Final.mp4'), 'OLD')
      ffmpeg.calls.length = 0
      ffmpeg.at = (run) => (run === stage ? new Error('uhd.mov: Invalid data found when processing input') : undefined)
      const failed = await start(dir).promise.then(() => null, (err: unknown) => err)
      expect(plainError(exportFailure(failed)), `stage ${stage}`).toBe(PLAIN_FILE_UNREADABLE)
      expect(ffmpeg.calls).toHaveLength(stage + 1)
      expect(left(dir), `stage ${stage}`).toEqual(['Final.mp4'])
      expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('OLD')
    }
  })
})

describe('what even parts cannot do', () => {
  it('is said in a moment: the sound, whose every file stands on one line, is made first', async () => {
    const dir = folder('long')
    ffmpeg.at = () => Object.assign(new Error('Could not start ffmpeg: spawn ENAMETOOLONG'), { cause: { code: 'ENAMETOOLONG' } })
    const failed = await start(dir).promise.then(() => null, (err: unknown) => err)
    expect(plainError(exportFailure(failed))).toBe(PLAIN_TOO_MANY_PIECES)
    expect(ffmpeg.calls.map((c) => basename(c.outputPath!))).toEqual(['sound.mp4'])
    expect(left(dir)).toEqual([])
  })
})

describe('the disk an export in parts needs', () => {
  const spec: EncodeSpec = { ...DEFAULT_ENCODE, quality: { mode: 'bitrate', kbps: 8000 } }
  const parts = [{ start: 0, end: 300 }, { start: 300, end: 600 }, { start: 600, end: 900 }]
  /** Three parts of ten seconds, on a disk that has this many bytes at each look. */
  const on = (dir: string, free: (look: number) => number | null, bytes = 1000): { promise: Promise<void>; runs: string[] } => {
    let look = 0
    const runs: string[] = []
    const { promise } = renderInParts({
      parts, fps: 30, spec, pixels: 1080 * 1920, target: join(dir, 'Final.part'), folder: join(dir, 'Final.parts'), onProgress: () => undefined,
      run: (_half, to) => {
        runs.push(basename(to))
        writeFileSync(to, Buffer.alloc(bytes))
        return { promise: Promise.resolve(), cancel: () => undefined }
      },
      freeBytes: () => Promise.resolve(free(look++))
    })
    return { promise, runs }
  }

  it('is looked at before anything is made: one that could not hold it is said to be full', async () => {
    const dir = folder('full')
    const least = leastBytes(spec, 1080 * 1920, 900, 30)
    // An eighth of thirty seconds at 8 Mbit.
    expect(least).toBeCloseTo((8e6 * 30) / 8 / 8, 6)
    const full = on(dir, () => 2 * least - 1)
    await expect(full.promise.catch((err: unknown) => plainError(exportFailure(err)))).resolves.toBe(PLAIN_DISK_FULL)
    expect(full.runs).toEqual([])
    expect(left(dir)).toEqual([])
    await on(dir, () => 2 * least).promise
  })

  it('and again after each part: what is written must fit once more, for the film itself', async () => {
    const dir = folder('fills')
    // The sound and two parts are 3000 bytes.
    const fills = on(dir, (look) => (look === 2 ? 2999 : 1e12))
    await expect(fills.promise.catch((err: unknown) => plainError(exportFailure(err)))).resolves.toBe(PLAIN_DISK_FULL)
    expect(fills.runs).toEqual(['sound.mp4', '0001.mp4', '0002.mp4'])
    expect(left(dir)).toEqual([])
    const fits = on(dir, (look) => (look === 0 ? 1e12 : 4000))
    await fits.promise
    expect(fits.runs).toHaveLength(4)
  })

  it('one that does not say how much it has is not asked to', async () => {
    await expect(on(folder('silent'), () => null).promise).resolves.toBeUndefined()
  })

  it('is reckoned by the encoder’s own rate', () => {
    const pixels = 1080 * 1920
    const prores = leastBytes({ encoder: 'prores_ks', quality: { mode: 'crf', crf: 20 }, audioKbps: 192, container: 'mov' }, pixels, 900, 30)
    expect(prores).toBeCloseTo((pixels * 2 * 900) / 8 / 8, 3)
    expect(leastBytes(DEFAULT_ENCODE, pixels, 900, 30)).toBeLessThan(prores)
    expect(leastBytes(DEFAULT_ENCODE, pixels, 900, 30)).toBeGreaterThan(0)
  })
})

describe('the parts’ folder and list', () => {
  it('stands beside the film, or in the temporaries where a name would be too long or the film has no temporary', () => {
    expect(partsFolder('/Users/me/Final.mp4.ab12cd34.part', '/tmp/x', 'darwin')).toBe('/Users/me/Final.mp4.ab12cd34.parts')
    const inTemp = (made: string): boolean => dirname(made) === join('/tmp/x') && PARTS_FOLDER.test(basename(made))
    expect(inTemp(partsFolder(null, '/tmp/x'))).toBe(true)
    const name = (n: number): string => `${'a'.repeat(n - '.part'.length)}.part`
    expect(partsFolder(`/m/${name(254)}`, '/tmp/x', 'darwin')).toBe(`/m/${name(254)}s`)
    expect(inTemp(partsFolder(`/m/${name(255)}`, '/tmp/x', 'darwin'))).toBe(true)
    // The 2018 build opens no path past 259 characters, and a file's name comes after the folder's: the sound's is the longest.
    const path = (n: number): string => `C:\\${'d'.repeat(100)}\\${name(n - 104)}`
    expect(partsFolder(path(248), '/tmp/x', 'win32')).toBe(`${path(248)}s`)
    expect(`${path(248)}s\\sound.mp4`).toHaveLength(259)
    expect(inTemp(partsFolder(path(249), '/tmp/x', 'win32'))).toBe(true)
    expect(partsFolder(path(249), '/tmp/x', 'darwin')).toBe(`${path(249)}s`)
  })

  it('says each part’s length in millionths that do not add up to a wrong one', () => {
    const parts = Array.from({ length: 50 }, (_, i) => ({ start: 7 + i * 7, end: 14 + i * 7 }))
    const list = partsList(parts.map((_, i) => `${i}.mp4`), parts, 30)
    expect(list.startsWith("ffconcat version 1.0\nfile '0.mp4'\nduration 0.233333\nfile '1.mp4'\nduration 0.233334\n")).toBe(true)
    const said = [...list.matchAll(/^duration (.+)$/gm)].map((m) => Number(m[1]))
    expect(said.reduce((a, b) => a + b, 0)).toBeCloseTo(350 / 30, 6)
  })

  it('is joined with nothing encoded again, by bare names', () => {
    const args = joinArgs({ ...DEFAULT_ENCODE, encoder: 'libx265' }, '/out/Final.part')
    expect(args.slice(args.indexOf('-f'))).toEqual(['-f', 'concat', '-i', 'list.txt', '-i', 'sound.mp4', '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', '/out/Final.part'])
    // A computer's own encoder may write its headers anew in each part.
    expect(joinArgs(DEFAULT_ENCODE, 'x').join(' ')).toContain('-auto_convert 0 -f concat')
    expect(joinArgs({ ...DEFAULT_ENCODE, encoder: 'h264_videotoolbox' }, 'x')).not.toContain('-auto_convert')
    const prores = joinArgs({ ...DEFAULT_ENCODE, encoder: 'prores_ks', container: 'mp4' }, 'x')
    expect(prores).toContain('sound.mov')
    expect(prores.slice(-3)).toEqual(['-f', 'mov', 'x'])
  })

  it('left in the temporaries by a crash is swept with them, when it is old', async () => {
    const dir = folder('sweep')
    const old = `parts-${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`
    const young = old.replace('0', '1')
    for (const name of [old, young, 'parts-of-a-film']) {
      mkdirSync(join(dir, name))
      writeFileSync(join(dir, name, '0001.mp4'), 'x')
    }
    for (const name of [old, 'parts-of-a-film']) utimesSync(join(dir, name), 1, 1)
    // A file by that name is not one of ours.
    writeFileSync(join(dir, old.replace('0', '2')), 'x')
    utimesSync(join(dir, old.replace('0', '2')), 1, 1)
    expect(await sweepTemporaries(dir, 60_000)).toEqual([old])
    expect(existsSync(join(dir, old))).toBe(false)
    expect(existsSync(join(dir, young, '0001.mp4'))).toBe(true)
  })
})

describe('what the films are asked', () => {
  const film = (id: string, path: string, kind: MediaAsset['kind'] = 'video'): MediaAsset => ({ ...project().assets[0], id, path, kind })
  const with_ = (assets: MediaAsset[], used = assets.map((a) => a.id)): Project => ({ ...project(), assets, clips: used.map((id, i) => ({ ...project().clips[0], id: `c${i}`, assetId: id })) })

  it('each once, those the edit uses, and only on this computer; one that cannot be read is left out', async () => {
    const asked: string[] = []
    const formats: Record<string, string | undefined> = { '/a.mp4': 'yuv420p10le', '/b.mp4': 'yuv420p', '/none.mp4': undefined }
    const p = with_([film('a', '/a.mp4'), film('b', '/b.mp4'), film('gone', '/gone.mp4'), film('none', '/none.mp4'), film('net', '\\\\server\\x.mp4'), film('photo', '/p.png', 'image'), film('unused', '/u.mp4')], ['a', 'b', 'a', 'gone', 'none', 'net', 'photo'])
    const found = await filmPixels(p, undefined, (path) => {
      asked.push(path)
      return path in formats ? Promise.resolve(formats[path]) : Promise.reject(new Error('No such file'))
    })
    expect(asked.sort()).toEqual(['/a.mp4', '/b.mp4', '/gone.mp4', '/none.mp4'])
    expect(found).toEqual({ a: 3, b: 1.5 })
    asked.length = 0
    const ends = await filmEnds(p, undefined, undefined, (path) => {
      asked.push(path)
      return path === '/a.mp4' ? Promise.resolve({ last: 2 }) : path === '/b.mp4' ? Promise.resolve(null) : Promise.reject(new Error('No such file'))
    })
    expect(asked.sort()).toEqual(['/a.mp4', '/b.mp4', '/gone.mp4', '/none.mp4'])
    expect(ends).toEqual({ a: { last: 2 } })
    // Nor is one asked that the export does not draw: it may be on a drive that is not there.
    asked.length = 0
    const hidden = { ...p, tracks: p.tracks.map((track) => ({ ...track, hidden: true })) }
    await filmEnds(hidden, undefined, undefined, (path) => (asked.push(path), Promise.resolve(null)))
    expect(asked).toEqual([])
    const [first] = p.clips
    await filmEnds({ ...p, clips: p.clips.map((c, i) => ({ ...c, start: i === 0 ? 0 : 500 + i })) }, { start: 0, end: 10 }, undefined, (path) => (asked.push(path), Promise.resolve(null)))
    expect(asked).toEqual([p.assets.find((asset) => asset.id === first.assetId)!.path])
  })

  it('each is asked for what is on where its own clips are cut', async () => {
    const p = with_([film('a', '/a.mp4'), film('b', '/b.mp4')])
    const base = p.clips[0]
    const cutAt = (assetId: string, inPoint: number, i: number): Clip => ({ ...base, id: `x${i}`, assetId, inPoint, start: i * 100 })
    const asked: Record<string, readonly number[]> = {}
    const { fps } = p.settings
    await filmEnds({ ...p, clips: [cutAt('a', 0, 0), cutAt('b', fps, 1), cutAt('a', fps * 3, 2), cutAt('a', fps * 9, 9)] }, { start: 0, end: 250 }, undefined, (path, _unindexed, _signal, cuts) => {
      asked[path] = cuts
      return Promise.resolve(null)
    })
    expect(asked).toEqual({ '/a.mp4': [0, 3], '/b.mp4': [1] })
    // And, in an export that may be made in parts, where one can begin inside a clip: at an edge of another, in whole seconds.
    const long = { ...cutAt('a', fps, 0), duration: fps * 20 }
    const over = { ...cutAt('b', 0, 1), start: fps * 7, duration: fps * 4 }
    const edit = { ...p, clips: [long, over] }
    for (const inParts of [false, true]) {
      await filmEnds(edit, { start: fps * 3, end: fps * 18 }, undefined, (path, _unindexed, _signal, cuts) => ((asked[path] = [...cuts].sort((a, b) => a - b)), Promise.resolve(null)), inParts)
      expect(asked['/a.mp4']).toEqual(inParts ? [1, 3, 7, 11] : [1])
    }
  })

  it('and none after a stop', async () => {
    const asked: string[] = []
    const stop = new AbortController()
    const p = with_(Array.from({ length: 40 }, (_, i) => film(`f${i}`, `/${i}.mp4`)))
    await filmPixels(p, stop.signal, (path, signal) => {
      asked.push(path)
      expect(signal).toBe(stop.signal)
      stop.abort()
      return Promise.resolve('yuv420p')
    })
    expect(asked.length).toBeLessThan(10)
  })
})
