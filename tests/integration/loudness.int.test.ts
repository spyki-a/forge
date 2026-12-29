import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { TRUE_PEAK_CEILING, loudnessFilters } from '@shared/render/loudness'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { startRender } from '../../src/main/render/renderJob'
import { meanVolumeDb } from './output'

/*
 * Two exports, two very different sources, one level.
 *
 * This is the whole feature stated as a test. The complaint it answers is
 * "two exports can land at different levels", so the assertion is not that a
 * filter was emitted — it is that a quiet source and a loud source, rendered
 * separately, come out within a decibel of each other.
 *
 * And then the other half of it: what the person made louder or quieter than
 * something else is still that much louder or quieter. The single pass of
 * `loudnorm` this started with rode its gain over a lowered part and brought
 * it back up, so the export measures its mix first (main/render/mixLoudness.ts).
 *
 * Every export here is the app's own job. Runs on Windows CI too, which is
 * where the filters have to hold up: `loudnorm`, `ebur128` and `alimiter` all
 * merged years before the 2018-12-17 snapshot, but "years before" is a
 * prediction until a runner has done it. An export that could not be measured
 * says so and falls back to the single pass, so `render` fails on that line.
 */

/** Makes the job's reader of ffmpeg's lines find nothing: a build that prints its loudness another way. */
const reader = vi.hoisted(() => ({ deaf: false }))
vi.mock('@shared/render/loudness', async (importOriginal) => {
  const real = await importOriginal<typeof import('@shared/render/loudness')>()
  return { ...real, mixReader: () => (reader.deaf ? { line: () => undefined, reading: () => null } : real.mixReader()) }
})

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const FPS = 30
const SECONDS = 6
const TARGET = -14

let dir = ''
let quiet = ''
let loud = ''
let chord = ''
let hits = ''
let blip = ''
let picture = ''
let warned: ReturnType<typeof vi.spyOn>

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-loud-'))
  quiet = join(dir, 'quiet.wav')
  loud = join(dir, 'loud.wav')
  picture = join(dir, 'grey.png')
  // Twenty-six decibels apart, and different material, so nothing about the
  // result can come from the two being the same file at two gains.
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', `sine=frequency=440:duration=${SECONDS}:sample_rate=48000`,
    '-ac', '2', '-af', 'volume=-20dB', quiet])
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', `anoisesrc=d=${SECONDS}:c=pink:a=0.5:r=48000`, '-ac', '2', '-af', 'volume=6dB', loud])
  // Three steady tones: AAC keeps their level to a tenth of a decibel, and noise's only to three.
  chord = join(dir, 'chord.wav')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', `aevalsrc=exprs='0.2*(sin(2*PI*220*t)+sin(2*PI*554*t)+sin(2*PI*1318*t))':s=48000:d=${SECONDS}`, '-ac', '2', chord])
  // A quiet tone under two hits a second: 16 dB from its loudness to its peaks, so the limiter has work to do.
  hits = join(dir, 'hits.wav')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', `aevalsrc=exprs='0.045*sin(2*PI*300*t)+0.38*exp(-60*mod(t\\,0.5))*sin(2*PI*180*t)':s=48000:d=${SECONDS}`, '-ac', '2', hits])
  // Shorter than the 0.4 s a loudness is measured over.
  blip = join(dir, 'blip.wav')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', 'sine=frequency=440:duration=0.3:sample_rate=48000', '-ac', '2', blip])
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
    '-i', 'color=c=gray:size=160x120:rate=1:duration=1', '-frames:v', '1', picture])
}, 240_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

beforeEach(() => {
  reader.deaf = false
  warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

function project(audioPath: string, loudness: number | undefined): Project {
  const still: MediaAsset = {
    id: 'p', path: picture, name: 'p', kind: 'image', durationFrames: FPS * SECONDS,
    width: 160, height: 120, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  const sound: MediaAsset = {
    id: 'a', path: audioPath, name: 'a', kind: 'audio', durationFrames: FPS * SECONDS,
    width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 0
  }
  const base = {
    start: 0, duration: FPS * SECONDS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const settings = { width: 160, height: 120, fps: FPS, sampleRate: 48000 }
  return {
    ...emptyProject(),
    settings: loudness === undefined ? settings : { ...settings, loudness },
    assets: [still, sound],
    clips: [
      { id: 'pic', assetId: 'p', trackId: 'v1', ...base },
      { id: 'snd', assetId: 'a', trackId: 'a1', ...base }
    ]
  }
}

/**
 * Integrated loudness and true peak of a finished file.
 *
 * Not by `loudnorm`'s report, which this used to read: it hears the last three
 * seconds of a file twice (measured: two loud seconds and four 12 dB down read
 * -18.2 where `ebur128`, and the sum done by hand, say -16.7).
 */
async function measure(file: string): Promise<{ lufs: number; truePeak: number }> {
  const { stderr } = await run(
    FFMPEG,
    ['-hide_banner', '-nostdin', '-nostats', '-i', file, '-vn', '-af',
     'ebur128=peak=true:framelog=verbose', '-f', 'null', '-'],
    { maxBuffer: 16 * 1024 * 1024 }
  )
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'))
  const lufs = /I:\s+(-?[\d.]+) LUFS/.exec(summary)
  const peak = /Peak:\s+(-?[\d.]+) dBFS/.exec(summary)
  return { lufs: Number(lufs?.[1]), truePeak: Number(peak?.[1]) }
}

/** Through the export job, and measured first: one that fell back to the single pass is a failure here. */
async function render(p: Project, name: string, range?: { start: number; end: number }): Promise<string> {
  const out = join(dir, name)
  await startRender({ project: p, outputPath: out, range, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
  expect(warned.mock.calls, 'the mix was measured').toEqual([])
  return out
}

/** The rate the output's audio stream actually carries. */
async function sampleRate(file: string): Promise<number> {
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-i', file], { maxBuffer: 4 * 1024 * 1024 })
    .catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? '' }))
  const match = /Audio:.*?(\d+) Hz/.exec(String(stderr))
  return match ? Number(match[1]) : Number.NaN
}

/** A stereo WAV of `at(seconds)`, drawn here sample by sample, so that both bundled builds are given the same one. */
function drawSound(name: string, seconds: number, at: (t: number) => number): string {
  const samples = new Float32Array(48000 * seconds * 2)
  for (let i = 0; i < 48000 * seconds; i++) samples.fill(at(i / 48000), i * 2, i * 2 + 2)
  const file = join(dir, name)
  const { status, stderr } = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', file], { input: Buffer.from(samples.buffer), windowsHide: true })
  expect(status, String(stderr)).toBe(0)
  return file
}

describe('loudness normalisation', () => {
  it('lands two very different sources on the same level', async () => {
    const rawQuiet = await render(project(quiet, undefined), 'raw-quiet.mp4')
    const rawLoud = await render(project(loud, undefined), 'raw-loud.mp4')
    const normQuiet = await render(project(quiet, TARGET), 'norm-quiet.mp4')
    const normLoud = await render(project(loud, TARGET), 'norm-loud.mp4')

    const before = [await measure(rawQuiet), await measure(rawLoud)]
    const after = [await measure(normQuiet), await measure(normLoud)]

    // The control: without it, the two exports really are far apart.
    expect(Math.abs(before[0].lufs - before[1].lufs)).toBeGreaterThan(10)

    // With it, both are on target and therefore on each other.
    for (const result of after) {
      expect(Math.abs(result.lufs - TARGET)).toBeLessThan(1)
    }
    expect(Math.abs(after[0].lufs - after[1].lufs)).toBeLessThan(1)
  }, 300_000)

  it('goes to the project’s own loudness, not to one of its own', async () => {
    const out = await render(sounds([sound(chord, 0, 6)], -23), 'broadcast.mp4')
    expect(Math.abs((await measure(out)).lufs - -23)).toBeLessThan(0.5)
  }, 300_000)

  it('keeps the true peak under the ceiling', async () => {
    /*
     * Raising a loud source to target is the case that clips. A file mastered
     * to full scale overshoots once it is AAC, so the ceiling is a decibel
     * down and the output must respect it.
     */
    const out = await render(project(loud, TARGET), 'peak.mp4')
    const { truePeak } = await measure(out)
    expect(truePeak).toBeLessThan(-0.5)
  }, 300_000)

  it('does not leave the export at 192 kHz', async () => {
    /*
     * `loudnorm` resamples internally and emits 192 kHz whatever went in. The
     * `aformat` after it is the only thing putting that back, and nothing
     * about the sound would reveal the difference — the file would simply be
     * four times the samples and disagree with `settings.sampleRate`.
     */
    const out = await render(project(quiet, TARGET), 'rate.mp4')
    expect(await sampleRate(out)).toBe(48000)
  }, 300_000)

  it('renders a project with no audio at all', async () => {
    /*
     * The silence branch. `loudnorm` measures silence at -inf LUFS, so this
     * has to stay off it — and "the render still completes" is the assertion,
     * because the failure mode is a dead export rather than a wrong level.
     */
    const silent = project(quiet, TARGET)
    const noSound: Project = { ...silent, clips: silent.clips.filter((c) => c.id === 'pic') }
    const out = await render(noSound, 'silent.mp4')
    expect(await sampleRate(out)).toBe(48000)
  }, 300_000)
})

/** A clip of `file`, `from` to `to` in seconds, with what is changed about it. */
function sound(file: string, from: number, to: number, over: Partial<Clip> = {}): Partial<Clip> & { file: string } {
  return { file, start: from * FPS, duration: (to - from) * FPS, inPoint: from * FPS, ...over }
}

/** The project of the grey picture and these sounds, all on one lane. */
function sounds(clips: (Partial<Clip> & { file: string })[], loudness: number | undefined): Project {
  const p = project(quiet, loudness)
  const [still, asset] = p.assets
  const files = [...new Set(clips.map((c) => c.file))]
  return {
    ...p,
    assets: [still, ...files.map((path) => ({ ...asset, id: path, path }))],
    clips: [p.clips[0], ...clips.map(({ file, ...over }, i) => ({ ...p.clips[1], id: `s${i}`, assetId: file, ...over }))]
  }
}

const TWELVE_DOWN = 10 ** (-12 / 20)

describe('what is quieter stays quieter by as much', () => {
  /** How much lower the last three seconds are than the first two, in dB, clear of where the level changes. */
  const drop = async (file: string): Promise<number> => (await meanVolumeDb(file, 0.3, 1.5)) - (await meanVolumeDb(file, 2.8, 3))

  const ways: [string, () => (Partial<Clip> & { file: string })[]][] = [
    ['by the fader', () => [sound(chord, 0, 2), sound(chord, 2, 6, { volume: TWELVE_DOWN })]],
    ['by a drawn line', () => [sound(chord, 0, 6, { keyframes: { volume: [{ frame: 60, value: 1 }, { frame: 66, value: TWELVE_DOWN }] } })]],
    // The same sound at two levels, each a file of its own.
    ['by two clips', () => [sound(chord, 0, 2), sound(join(dir, 'lower.wav'), 2, 6)]]
  ]
  for (const [i, [how, clips]] of ways.entries()) {
    it(`twelve decibels down ${how}, twelve decibels down in the file, and the file on target`, async () => {
      if (i === 2) await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', chord, '-af', 'volume=-12dB', join(dir, 'lower.wav')])
      const plain = await render(sounds(clips(), undefined), `drop-${i}-off.mp4`)
      const out = await render(sounds(clips(), TARGET), `drop-${i}.mp4`)
      // The control: twelve apart is what the timeline holds.
      expect(Math.abs((await drop(plain)) - 12)).toBeLessThan(0.3)
      expect(Math.abs((await drop(out)) - 12)).toBeLessThan(0.3)
      const { lufs, truePeak } = await measure(out)
      expect(Math.abs(lufs - TARGET)).toBeLessThan(0.5)
      expect(truePeak).toBeLessThan(TRUE_PEAK_CEILING + 0.3)
    }, 300_000)
  }

  it('the marked range is what is measured, not the edit around it', async () => {
    // Three loud seconds, then three 12 dB down: a file of the last two alone is as loud as any other.
    const p = sounds([sound(chord, 0, 3), sound(chord, 3, 6, { volume: TWELVE_DOWN })], TARGET)
    const out = await render(p, 'range.mp4', { start: 110, end: 170 })
    expect(Math.abs((await measure(out)).lufs - TARGET)).toBeLessThan(0.5)
    // And one that ends before the quiet part is not turned up for what it does not hold.
    const head = await render(sounds([sound(chord, 0, 6, { keyframes: { volume: [{ frame: 60, value: TWELVE_DOWN }, { frame: 61, value: 1 }] } })], TARGET), 'range-head.mp4', { start: 0, end: 60 })
    expect(Math.abs((await measure(head)).lufs - TARGET)).toBeLessThan(0.5)
  }, 300_000)
})

describe('the limiter', () => {
  it('holds the peaks and still lands on the target, given back what it took', async () => {
    // Measured on the Mac: with the plain gain this lands 1.4 LU short.
    const out = await render(sounds([sound(hits, 0, 6)], TARGET), 'hits.mp4')
    const { lufs, truePeak } = await measure(out)
    expect(Math.abs(lufs - TARGET)).toBeLessThan(0.5)
    expect(truePeak).toBeLessThan(TRUE_PEAK_CEILING + 0.3)
  }, 300_000)

  it('holds what is between the samples too, and leaves AAC the room it takes', async () => {
    /*
     * Hits of noise with a 12 kHz tone in them, whose wave goes well past its
     * samples. Measured on the Mac, after the filters and then in the file:
     * -1.5 and -1.1 dBFS. With the limiter at 48 kHz +1.9 and +1.1, and held
     * at the ceiling itself -0.8 and -0.5.
     */
    let seed = 7
    const noise = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31 - 1
    const file = drawSound('sharp.wav', SECONDS, (t) => (0.5 * noise() + 0.4 * Math.sin(2 * Math.PI * 12000 * (t % 0.5) + Math.PI / 4)) * Math.exp(-28 * (t % 0.5)))
    const { stderr } = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', `${loudnessFilters(TARGET, 48000, 1.1).join(',')},ebur128=peak=true:framelog=verbose`, '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true })
    expect(Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(stderr.slice(stderr.lastIndexOf('Summary:')))![1])).toBeLessThan(TRUE_PEAK_CEILING - 0.2)
    const out = await render(sounds([sound(file, 0, SECONDS)], TARGET), 'sharp.mp4')
    expect((await measure(out)).truePeak).toBeLessThan(TRUE_PEAK_CEILING + 0.3)
  }, 300_000)

  it('moves nothing and loses nothing: each click where it was, as loud as it was, the last one too', () => {
    for (const rate of [48000, 44100]) {
      const at = [100, 20000, rate - 60]
      const samples = new Float32Array(rate * 2)
      for (const c of at) for (let k = -8; k <= 8; k++) samples.fill(0.2 * (1 + Math.cos((Math.PI * k) / 8)), (c + k) * 2, (c + k) * 2 + 2)
      const { stdout, stderr } = spawnSync(FFMPEG, ['-v', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', '-',
        '-af', loudnessFilters(TARGET, rate, -6).join(','), '-f', 'f32le', '-'], { input: Buffer.from(samples.buffer), maxBuffer: 1 << 24, windowsHide: true })
      expect(String(stderr)).toBe('')
      const out = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length))
      expect(out).toHaveLength(samples.length)
      for (const c of at) {
        let peak = 0
        let where = 0
        for (let i = Math.max(0, c - 1000); i < Math.min(rate, c + 1000); i++) if (Math.abs(out[i * 2]) > peak) [peak, where] = [Math.abs(out[i * 2]), i]
        expect(where, `${rate} Hz`).toBe(c)
        // 0.4 with 6 dB off it, and not a decibel of the limiter's own.
        expect(20 * Math.log10(peak / 0.4)).toBeCloseTo(-6, 1)
      }
    }
  })
})

/** Where each flash and each beep of a finished file begins, in seconds, by its own clocks. */
const begins = async (file: string): Promise<{ flashes: number[]; beeps: number[] }> => {
  const picture = await run(FFMPEG, ['-v', 'error', '-i', file, '-an', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '16x16', '-'], { encoding: 'buffer', maxBuffer: 1 << 26 })
  // Read without `first_pts`, a stream that begins late comes out from its first sample, and nothing here could be seen.
  const sound = await run(FFMPEG, ['-v', 'error', '-i', file, '-vn', '-af', 'aresample=async=1:min_hard_comp=0.001:first_pts=0,aformat=sample_fmts=flt:sample_rates=48000:channel_layouts=stereo', '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 26 })
  const frames = picture.stdout as unknown as Buffer
  const bytes = sound.stdout as unknown as Buffer
  const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - (bytes.length % 8)))
  const flashes: number[] = []
  for (let i = 0; i * 256 < frames.length; i++) if (frames[i * 256] > 128) flashes.push(i / FPS)
  const beeps: number[] = []
  for (let i = 0; i * 2 < samples.length; i++) if (Math.abs(samples[i * 2]) > 0.15 && i / 48000 > (beeps.at(-1) ?? -1) + 0.5) beeps.push(i / 48000)
  return { flashes, beeps }
}

describe('a sound that begins half a second after its picture', () => {
  it('is on its picture in the file, to the millisecond, as it is with loudness off', async () => {
    // A white frame and the start of a beep together at 1, 3 and 5 s; the sound's own stream starts at 0.5.
    const beeps = drawSound('beeps.wav', 5.5, (t) => ((t + 1.5) % 2 < 0.05 ? 0.4 * Math.sin(2 * Math.PI * 1000 * ((t + 1.5) % 2)) : 0))
    const film = join(dir, 'late.mov')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi',
      '-i', `color=c=black:size=160x120:rate=${FPS}:duration=${SECONDS},format=yuv420p,geq=lum='if(eq(mod(N,60),30),235,16)':cb=128:cr=128`,
      '-itsoffset', '0.5', '-i', beeps, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', film])
    const exported = async (loudness: number | undefined, name: string): Promise<{ flashes: number[]; beeps: number[] }> => {
      const p = project(quiet, loudness)
      const asset: MediaAsset = { ...p.assets[0], id: 'film', path: film, kind: 'video', fps: FPS, hasAudio: true }
      return begins(await render({ ...p, assets: [asset], clips: [{ ...p.clips[0], assetId: 'film' }] }, name))
    }
    const off = await exported(undefined, 'late-off.mp4')
    const on = await exported(TARGET, 'late.mp4')
    expect(off.flashes).toEqual([1, 3, 5])
    expect(on.flashes).toEqual([1, 3, 5])
    expect(off.beeps).toHaveLength(3)
    expect(on.beeps).toHaveLength(3)
    // Measured with the sound's clock begun again at 0: 0.5 s early. With the limiter's own delay left in: 5 ms late.
    for (const [i, at] of on.beeps.entries()) {
      expect(Math.abs(at - off.beeps[i]), `beep ${i} against loudness off`).toBeLessThan(0.002)
      expect(Math.abs(at - on.flashes[i]), `beep ${i} against its flash`).toBeLessThan(0.01)
    }
  }, 300_000)
})

describe('a song that plays faster or slower, the only sound there is', () => {
  it('begins where its clip does, with loudness on as with it off, measured or not', async () => {
    // One beep, a second into the clip as the file plays; the clip begins at 3 s.
    const song = drawSound('beep.wav', SECONDS, (t) => (t >= 2 && t < 2.2 ? 0.4 * Math.sin(2 * Math.PI * 1000 * t) : 0))
    // And two of them: each has its own place.
    const pair = project(song, TARGET)
    const played = { ...pair.clips[1], duration: 2 * FPS, inPoint: FPS, speed: 2 }
    const two = join(dir, 'fast-two.mp4')
    await startRender({ project: { ...pair, clips: [pair.clips[0], { ...played, start: FPS }, { ...played, id: 'other', trackId: 'a2', start: 4 * FPS }] }, outputPath: two, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
    expect((await begins(two)).beeps.map((at) => Math.round(at * 10) / 10)).toEqual([1.5, 4.5])
    for (const speed of [1, 1.25, 2, 0.5]) {
      for (const [how, loudness, deaf] of [['off', undefined, false], ['on', TARGET, false], ['not measured', TARGET, true]] as const) {
        const p = project(song, loudness)
        reader.deaf = deaf
        const out = join(dir, `fast-${speed}-${how}.mp4`)
        await startRender({ project: { ...p, clips: [p.clips[0], { ...p.clips[1], start: 3 * FPS, duration: 3 * FPS, inPoint: FPS, speed }] }, outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
        const { beeps } = await begins(out)
        expect(beeps, `${speed} times, loudness ${how}`).toHaveLength(1)
        // A few hundredths early or late is what a change of tempo does to a sharp sound.
        expect(Math.abs(beeps[0] - (3 + 1 / speed)), `${speed} times, loudness ${how}: heard at ${beeps[0]}`).toBeLessThan(0.05)
      }
    }
  }, 300_000)
})

describe('when there is nothing to go by', () => {
  it.each<[string, string, number]>([
    // Written out in one shape before anything is made of it (main/render/evenSound.ts), so it is measured like any other.
    ['aac', 'adts', 0],
    // Not one of the kinds that is looked through.
    ['ts', 'mpegts', 1]
  ])('sets a file whose sound changes part way (.%s) on its whole, and does not go by its last part', async (kind, muxer, warnings) => {
    // Six loud seconds in stereo and six quiet ones in mono, put end to end as two recordings are. The gain its tail asks for is far too much for the whole.
    const parts = await Promise.all([[loud, '2'], [quiet, '1']].map(async ([from, layout], i) => {
      const part = join(dir, `part-${i}.${kind}`)
      await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', from, '-ac', layout, '-c:a', 'aac', '-b:a', '128k', '-f', muxer, part])
      return readFile(part)
    }))
    const joined = join(dir, `joined.${kind}`)
    await writeFile(joined, Buffer.concat(parts))
    const p = sounds([sound(joined, 0, 12)], TARGET)
    p.clips[0].duration = 12 * FPS
    const out = join(dir, `joined-${kind}.mp4`)
    await startRender({ project: p, outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
    expect(warned).toHaveBeenCalledTimes(warnings)
    if (warnings > 0) expect(String(warned.mock.calls[0][0])).toContain('(no one reading came out)')
    expect(Math.abs((await measure(out)).lufs - TARGET)).toBeLessThan(1)
  }, 300_000)

  it('leaves a sound too short to be measured at its own level', async () => {
    const at = async (loudness: number | undefined, name: string): Promise<number> => meanVolumeDb(await render(sounds([sound(blip, 0, 0.3)], loudness), name), 0.05, 0.2)
    expect(Math.abs((await at(TARGET, 'blip.mp4')) - (await at(undefined, 'blip-off.mp4')))).toBeLessThan(0.2)
  }, 300_000)

  it('exports silence as silence', async () => {
    const silence = join(dir, 'silence.wav')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '3', silence])
    const out = await render(sounds([sound(silence, 0, 3)], TARGET), 'silence.mp4')
    expect(await meanVolumeDb(out, 0, 3)).toBeLessThan(-85)
  }, 300_000)

  it('still makes the export when the loudness cannot be read, in the single pass it was made in before', async () => {
    reader.deaf = true
    const out = join(dir, 'deaf.mp4')
    await startRender({ project: project(quiet, TARGET), outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
    expect(warned).toHaveBeenCalledTimes(1)
    expect(String(warned.mock.calls[0][0])).not.toContain('quiet')
    expect(Math.abs((await measure(out)).lufs - TARGET)).toBeLessThan(1)
    expect(await sampleRate(out)).toBe(48000)
  }, 300_000)
})

describe('a cancel while the mix is measured', () => {
  it('stops it there: no export, no file beside the chosen name, no graph left behind', async () => {
    // Sixty sounds across six minutes: a mix that takes seconds to hear.
    const long = sounds(Array.from({ length: 60 }, (_, i) => ({ ...sound(loud, 0, 6), start: i * 6 * FPS })), TARGET)
    long.clips[0].duration = 360 * FPS
    const folder = join(dir, 'cancelled')
    const temp = join(dir, 'cancelled-tmp')
    await mkdir(folder)
    const seen: number[] = []
    let begun = (): void => undefined
    const measuring = new Promise<void>((resolve) => (begun = resolve))
    const job = startRender({ project: long, outputPath: join(folder, 'Final.mp4'), tempDir: temp }, (f) => {
      seen.push(f)
      begun()
    })
    await measuring
    expect(await readdir(temp), 'the measuring run is on').toHaveLength(1)
    job.cancel()
    const err = await job.promise.then(() => null, (e: Error) => e)
    expect(err?.name).toBe('CancelledError')
    expect(Math.max(...seen), 'still in the measuring’s part of the bar').toBeLessThan(0.05)
    expect(await readdir(folder)).toEqual([])
    expect(await readdir(temp)).toEqual([])
  }, 300_000)
})
