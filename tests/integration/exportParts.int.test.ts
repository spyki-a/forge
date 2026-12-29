import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { exportFailure, plainError, PLAIN_OUT_OF_MEMORY } from '@shared/errorText'
import { ENCODERS, containerFor, type EncodeSpec } from '@shared/render/encode'
import { exportParts, type Computer } from '@shared/render/parts'
import { GLOBALS, type RenderRequest } from '@shared/render/plan'
import { clipEnd, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { runFfmpeg } from '../../src/main/ffmpeg/run'
import { probeEncoders } from '../../src/main/render/encoders'
import { startRender, type RenderOptions } from '../../src/main/render/renderJob'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * An export made in parts by itself, against the same edit in one go: through
 * the job a person's export runs (main/render/renderJob.ts), with the bundled
 * ffmpeg. The two differ in one thing only, how much memory the computer is
 * said to have.
 *
 * Each picture of the films here carries its number as ten bars, so what is
 * read back says which picture of which film stands at each frame of the file.
 * Where a part may begin and end is tests/integration/partBorders.int.test.ts.
 */

const W = 160
const H = 90
const FPS = 30
const BARS = 10
const ROOMY: Computer = { memory: 64e9, cores: 8, platform: process.platform }
/** So little that a part of the reel below holds six or seven of its pieces. */
const SMALL: Computer = { ...ROOMY, memory: 550e6 }
let dir = ''
const notes: string[] = []
const at = (name: string): string => join(dir, name)

beforeAll(async () => {
  dir = await outputDir('export-parts')
  const bars = (rate: number, first: number): string[] => [
    '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${rate}:d=10`,
    '-vf', `geq=lum='if(mod(floor((N+${first})/pow(2,floor(X/${W / BARS}))),2),235,16)':cb=128:cr=128`
  ]
  const sound = (hz: number): string[] => ['-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=10:sample_rate=48000`]
  for (const [name, rate, first, hz] of [['one', 30, 0, 330], ['two', 60, 400, 550]] as const) {
    const [input, source, ...rest] = [bars(rate, first).slice(0, 4), sound(hz), ...bars(rate, first).slice(4)]
    await run(FFMPEG, ['-v', 'error', '-y', ...(input as string[]), ...(source as string[]), ...(rest as string[]), '-c:v', 'libx264', '-crf', '10', '-g', '40', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(`${name}.mp4`)])
  }
  // A song that is loud, then quiet, then loud: the loudness and the ducking have something to do across every border.
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='(0.1+0.6*lt(mod(t,3),1.4))*(sin(2*PI*220*t)+0.4*sin(2*PI*1870*t)*gt(sin(2*PI*2*t),0.7))|0.5*sin(2*PI*223*t)':s=44100:d=20", '-c:a', 'aac', '-b:a', '160k', at('song.m4a')])
})

afterAll(() => writeNote(dir, ['The same edit exported in one go and in parts, and read back frame by frame and sample by sample.', '', ...notes]))

const film = (id: string, fps: number): MediaAsset => ({
  id, path: at(`${id}.mp4`), name: `${id}.mp4`, kind: 'video', durationFrames: 10 * FPS, width: W, height: H, fps, hasVideo: true, hasAudio: true, size: 1
})
const LENGTHS = [17, 23, 11, 37, 7, 29, 13, 41, 19, 8, 26, 14, 31, 9, 22, 16, 27, 12, 33, 10, 21, 15, 24, 18]

/** Twenty-four pieces of two films, back to back, of lengths that are no round number of milliseconds; every fourth is heard over a song. */
function reel(loudness?: number): Project {
  const empty = emptyProject()
  let start = 0
  const clips: Clip[] = LENGTHS.map((duration, i) => {
    const clip: Clip = {
      id: `p${i}`, assetId: i % 2 ? 'two' : 'one', trackId: 'v1', start, duration, inPoint: 9 + ((i * 37) % 240), volume: 1, ...(i % 4 ? { muted: true } : {}),
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
    }
    start += duration
    return clip
  })
  clips.push({ ...clips[0], id: 'song', assetId: 'song', trackId: 'a1', start: 0, duration: start, inPoint: 11, volume: 0.6, muted: undefined })
  return {
    ...empty,
    settings: { ...empty.settings, width: W, height: H, fps: FPS, loudness },
    tracks: empty.tracks.map((t) => (t.id === 'a1' ? { ...t, role: 'music' } : t)),
    assets: [film('one', 30), film('two', 60), { ...film('song', 0), path: at('song.m4a'), name: 'song.m4a', kind: 'audio', width: null, height: null, fps: null, hasVideo: false, durationFrames: 20 * FPS }],
    captions: { ...empty.captions, enabled: false },
    clips
  }
}
/** The number each frame of the reel should carry. */
const wanted = (project: Project): number[] =>
  project.clips.filter((c) => c.trackId === 'v1').flatMap((c) => Array.from({ length: c.duration }, (_, i) => (c.assetId === 'one' ? c.inPoint + i : (400 + 2 * (c.inPoint + i)) % 1024)))

const bytes = async (args: string[]): Promise<Buffer> => (await run(FFMPEG, ['-v', 'error', ...args], { encoding: 'buffer', maxBuffer: 1 << 28 })).stdout as unknown as Buffer

/** What a file holds: the number on each picture, when each is shown, the sound's packets and its samples, and what a player is told. */
async function read(file: string): Promise<{ numbers: number[]; times: number[]; packets: string; samples: Buffer; told: string[] }> {
  const grey = await bytes(['-i', file, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'])
  const numbers: number[] = []
  for (let from = 0; from < grey.length; from += W * H) {
    let value = 0
    for (let b = 0; b < BARS; b++) if (grey[from + (H / 2) * W + (b + 0.5) * (W / BARS)] > 128) value |= 1 << b
    numbers.push(value)
  }
  const probe = async (...args: string[]): Promise<string[]> => String((await run(ffprobeInstaller.path, ['-v', 'error', ...args, file], { maxBuffer: 1 << 26 })).stdout).trim().split(/\r?\n/)
  return {
    numbers,
    times: (await probe('-select_streams', 'v', '-show_entries', 'packet=pts', '-of', 'csv=p=0')).map((line) => parseInt(line, 10)).sort((a, b) => a - b),
    packets: String(await bytes(['-i', file, '-map', '0:a', '-c', 'copy', '-f', 'framemd5', 'pipe:1'])),
    samples: await bytes(['-i', file, '-map', '0:a', '-f', 'f32le', 'pipe:1']),
    told: (await probe('-show_streams', '-show_format', '-of', 'flat')).filter((line) => !/bit_rate|filename|\.size=|probe_score/.test(line))
  }
}

/** Export it on this computer. `bar`: all the job said of how far it is. `beside`: every name that stood in the folder while it ran. */
async function exported(name: string, project: Project, computer: Computer, more: Partial<RenderOptions> = {}): Promise<{ file: string; bar: number[]; beside: Set<string> }> {
  const file = at(name)
  const bar: number[] = []
  const beside = new Set<string>()
  const looks: Promise<void>[] = []
  const job = startRender({ project, outputPath: file, tempDir: at('tmp'), computer, ...more }, (progress) => {
    bar.push(progress)
    looks.push(readdir(dir).then((names) => names.forEach((n) => beside.add(n))))
  })
  await job.promise
  await Promise.all(looks)
  return { file, bar, beside }
}

/** The same export both ways, compared; the number of parts it took. */
async function compared(name: string, project: Project, more: Partial<RenderOptions> = {}, ext = 'mp4'): Promise<number> {
  const parts = exportParts({ project, outputPath: 'x', ...more } as RenderRequest, SMALL)
  expect(parts, 'this computer is too small for one go').not.toBeNull()
  const one = await exported(`${name}-one.${ext}`, project, ROOMY, more)
  const many = await exported(`${name}-parts.${ext}`, project, SMALL, more)
  expect([...one.beside].some((n) => n.endsWith('.parts')), 'one go makes no parts').toBe(false)
  expect([...many.beside].some((n) => n.startsWith(`${name}-parts.${ext}.`) && n.endsWith('.parts')), 'the parts stood beside the film').toBe(true)
  expect((await readdir(dir)).filter((n) => n.endsWith('.parts') || n.endsWith('.part')), 'and are gone').toEqual([])
  expect(existsSync(at('tmp')) ? await readdir(at('tmp')) : []).toEqual([])

  const [a, b] = [await read(one.file), await read(many.file)]
  const range = more.range ?? { start: 0, end: Infinity }
  expect(b.numbers, 'every picture is the one it should be').toEqual(wanted(project).slice(range.start, range.end))
  expect(b.numbers).toEqual(a.numbers)
  // A Mac's own encoder writes some pictures a tick (1/15360 s) beside their time, in one go as well, and not the same ones each time.
  const ownEncoder = ENCODERS.some((known) => known.id === more.encode?.encoder && known.hardware)
  const besides = b.times.map((time, i) => Math.abs(time - a.times[i]))
  expect(b.times.length).toBe(a.times.length)
  expect(Math.max(...besides), 'and stands at its own time, to the tick').toBeLessThanOrEqual(ownEncoder ? 2 : 0)
  expect(b.times[0]).toBe(0)
  expect(b.samples.length).toBeGreaterThan(48_000 * 4)
  expect(b.samples.equals(a.samples), 'the sound is the same, sample by sample').toBe(true)
  expect(b.packets).toBe(a.packets)
  expect(b.told, 'a player is told the same of both').toEqual(a.told)

  for (const { bar } of [one, many]) {
    expect(bar.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= bar[i - 1] - 1e-9)), 'the bar goes one way').toBe(true)
    expect(bar.at(-1)).toBeCloseTo(1, 6)
  }
  notes.push(`${name}: ${parts!.length} parts, ${b.numbers.length} frames`)
  return parts!.length
}

describe('an export in parts is the export in one go', () => {
  it('with its sound set to the project’s loudness', async () => {
    expect(await compared('reel', reel(-14))).toBeGreaterThan(3)
  })

  it('of what is between the marks', async () => {
    const project = reel(-14)
    // Both marks inside a piece.
    const range = { start: project.clips[2].start + 5, end: clipEnd(project.clips[20]) - 3 }
    expect(await compared('marked', project, { range })).toBeGreaterThan(2)
  })

  it.each([
    ['h264-kbps', { encoder: 'libx264', quality: { mode: 'bitrate', kbps: 2500 }, preset: 'fast', audioKbps: 128, container: 'mp4' }],
    ['h264-mov', { encoder: 'libx264', quality: { mode: 'crf', crf: 26 }, preset: 'veryfast', audioKbps: 256, container: 'mov' }],
    ['h265', { encoder: 'libx265', quality: { mode: 'crf', crf: 20 }, preset: 'veryfast', audioKbps: 192, container: 'mp4' }],
    ['h265-kbps', { encoder: 'libx265', quality: { mode: 'bitrate', kbps: 1500 }, preset: 'veryfast', audioKbps: 192, container: 'mp4' }],
    ['prores', { encoder: 'prores_ks', quality: { mode: 'crf', crf: 20 }, audioKbps: 192, container: 'mov' }]
  ] as [string, EncodeSpec][])('written as %s', async (name, encode) => {
    await compared(name, reel(), { encode }, encode.container)
  })

  it('of a film with no index whose sound and picture do not begin together, used from its first frame', async () => {
    // Not beside the other films: the typecheck reads what is there, and takes a film's .ts for a program's.
    const apart = await mkdtemp(join(tmpdir(), 'forge begins '))
    // ffmpeg takes such a file to begin where the first stream begins that is read of it, and a half of an export reads only one.
    const kinds = { 'sound late.ts': [0, 0.4], 'picture late.ts': [0.4, 0], 'sound late.mpg': [0, 0.4], 'picture late.mpeg': [0.4, 0] }
    for (const [name, [seen, heard]] of Object.entries(kinds)) {
      const codec = name.endsWith('.ts') ? ['-c:v', 'libx264', '-crf', '10', '-c:a', 'aac'] : ['-c:v', 'mpeg2video', '-q:v', '2', '-c:a', 'mp2']
      await run(FFMPEG, [
        '-v', 'error', '-y', '-itsoffset', String(seen), '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=5,geq=lum='if(mod(floor(N/pow(2,floor(X/${W / BARS}))),2),235,16)':cb=128:cr=128`,
        '-itsoffset', String(heard), '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*(300+200*t)*t)':s=48000:d=5", '-pix_fmt', 'yuv420p', ...codec, join(apart, name)
      ])
    }
    const base = reel()
    let start = 0
    const lay = (id: string, assetId: string, more: Partial<Clip> = {}): Clip => {
      const clip = { ...base.clips[0], id, assetId, start, duration: 45, inPoint: 0, ...more }
      start += clip.duration
      return clip
    }
    // Heard, and beside it muted: then the whole reads one stream of it too. And from inside, where the seek decides.
    const clips = Object.keys(kinds).flatMap((name, i) => [lay(`a${i}`, name), lay(`b${i}`, name, { muted: true }), lay(`c${i}`, name, { inPoint: 12 }), lay(`d${i}`, i % 2 ? 'one' : 'two', { duration: 20, inPoint: 60 })])
    const project: Project = { ...base, clips, assets: [...base.assets, ...Object.keys(kinds).map((name) => ({ ...film(name, 30), path: join(apart, name), durationFrames: 5 * FPS }))] }
    const small = { ...SMALL, memory: 250e6 }
    expect(exportParts({ project, outputPath: 'x' }, small)?.length).toBeGreaterThan(1)
    const [a, b] = [await read((await exported('begins-one.mp4', project, ROOMY)).file), await read((await exported('begins-parts.mp4', project, small)).file)]
    await rm(apart, { recursive: true, force: true })
    for (const clip of clips) expect(b.numbers.slice(clip.start, clipEnd(clip)), `the picture of ${clip.assetId}, ${clip.id}`).toEqual(a.numbers.slice(clip.start, clipEnd(clip)))
    expect(b.numbers).toHaveLength(start)
    expect(b.samples.length).toBe(a.samples.length)
    expect(b.samples.equals(a.samples), 'the sound is the same, sample by sample').toBe(true)
  })

  it('by every encoder of this computer’s own that works here', async () => {
    const works = (await probeEncoders()).filter((e) => e.ok && ENCODERS.some((known) => known.id === e.id && known.hardware))
    for (const { id } of works) {
      const container = containerFor(id, 'mp4')
      await compared(id, reel(), { encode: { encoder: id, quality: { mode: 'bitrate', kbps: 4000 }, audioKbps: 192, container } }, container)
    }
    notes.push(`this computer's own encoders: ${works.map((e) => e.id).join(', ') || 'none works here'}`)
  })
})

describe('an export in parts that does not end well', () => {
  it('for want of memory says so', async () => {
    // ffmpeg's own limit on one piece of memory, set below a picture's: it fails as it does when the system has none to give.
    const args = [...GLOBALS, '-max_alloc', '60000', '-i', at('one.mp4'), '-filter_complex', `[0:v]scale=${8 * W}:${8 * H},format=yuva420p[v]`, '-map', '[v]', '-t', '1', '-c:v', 'libx264', '-f', 'mp4', at('memory.mp4')]
    const failed = await runFfmpeg({ args, complete: true, durationMs: 1000, outputPath: at('memory.mp4'), onProgress: () => undefined }).promise.then(() => null, (err: unknown) => err)
    notes.push(`with no memory to give, ffmpeg said: ${String((failed as Error)?.message).split('\n').join(' | ')}`)
    expect(plainError(exportFailure(failed))).toBe(PLAIN_OUT_OF_MEMORY)
  })

  it('leaves the chosen file as it was and nothing beside it, stopped in the middle of a part', async () => {
    await writeFile(at('kept.mp4'), 'the one from yesterday')
    let stop = (): void => undefined
    const job = startRender({ project: reel(), outputPath: at('kept.mp4'), tempDir: at('tmp'), computer: SMALL }, (progress) => {
      if (progress > 0.3) stop()
    })
    stop = job.cancel
    await expect(job.promise).rejects.toMatchObject({ name: 'CancelledError' })
    expect((await readdir(dir)).filter((n) => n.startsWith('kept'))).toEqual(['kept.mp4'])
    expect(await readdir(at('tmp'))).toEqual([])
  })
})
