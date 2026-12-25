import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { buildRenderPlan } from '@shared/render/plan'
import { DEFAULT_ENCODE } from '@shared/render/encode'
import { clipLevelAt, dbToGain, faderPosition, gainToDb } from '@shared/render/audibility'
import { valueAt, type Ease } from '@shared/render/keyframes'
import { moveStretch, stretchOnClip, volumeEdge } from '@shared/render/volumeStretch'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * A volume envelope drawn on a clip, rendered and then listened to.
 *
 * Asserting the filter string only proves we wrote the string we meant.
 * `EFFECTS.md` §1 records `scale` accepting `eval=frame` and then silently
 * ignoring the expression it was handed — asked for 192px, got a constant
 * 138px — so "the option exists" is not evidence that the option works. The
 * only way to know is to measure the output.
 */

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const FPS = 30
const SECONDS = 4
const FRAMES = FPS * SECONDS

let dir = ''
let tone = ''
let picture = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-envelope-'))
  tone = join(dir, 'tone.wav')
  picture = join(dir, 'grey.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${SECONDS}:sample_rate=48000`, tone])
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=gray:size=160x120:rate=1:duration=1', '-frames:v', '1', picture])
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

/** Keys are linear unless they say otherwise. */
function project(keys: { frame: number; value: number; ease?: Ease }[] | null): Project {
  const sound: MediaAsset = {
    id: 'tone', path: tone, name: 'tone', kind: 'audio', durationFrames: FRAMES,
    width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 0
  }
  const still: MediaAsset = {
    id: 'grey', path: picture, name: 'grey', kind: 'image', durationFrames: FRAMES,
    width: 160, height: 120, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  const base = {
    start: 0, duration: FRAMES, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const audio: Clip = {
    id: 'c-tone', assetId: 'tone', trackId: 'a1', ...base,
    ...(keys ? { keyframes: { volume: keys.map((k) => ({ ease: 'linear' as const, ...k })) } } : {})
  }
  return {
    ...emptyProject(),
    settings: { width: 160, height: 120, fps: FPS, sampleRate: 48000 },
    assets: [still, sound],
    clips: [{ id: 'c-grey', assetId: 'grey', trackId: 'v1', ...base }, audio]
  }
}

/** Mean level over a window, in dB. */
async function level(file: string, from: number, length: number): Promise<number> {
  const { stderr } = await run(
    FFMPEG,
    ['-hide_banner', '-nostdin', '-ss', String(from), '-t', String(length),
     '-i', file, '-af', 'volumedetect', '-f', 'null', '-'],
    { maxBuffer: 8 * 1024 * 1024 }
  ).catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? '' }))
  const match = /mean_volume:\s*(-?[\d.]+)/.exec(String(stderr))
  return match ? Number(match[1]) : Number.NaN
}

describe('a volume envelope', () => {
  it('actually changes the level it was drawn to change', async () => {
    /*
     * Full for the first two seconds, a quarter for the last two. A quarter is
     * −12.04 dB, so the two halves must differ by about twelve — and the flat
     * render is the control proving the difference is the envelope rather than
     * something about the tone.
     */
    const out = join(dir, 'enveloped.mp4')
    const flat = join(dir, 'flat.mp4')

    await run(FFMPEG, buildRenderPlan({ project: project(null), outputPath: flat }).args,
      { maxBuffer: 32 * 1024 * 1024 })
    await run(
      FFMPEG,
      buildRenderPlan({
        project: project([
          { frame: 0, value: 1 },
          { frame: FPS * 2 - 1, value: 1 },
          { frame: FPS * 2, value: 0.25 },
          { frame: FRAMES, value: 0.25 }
        ]),
        outputPath: out
      }).args,
      { maxBuffer: 32 * 1024 * 1024 }
    )

    const flatFirst = await level(flat, 0.2, 1.2)
    const flatLast = await level(flat, 2.6, 1.0)
    const first = await level(out, 0.2, 1.2)
    const last = await level(out, 2.6, 1.0)

    // The control is even end to end.
    expect(Math.abs(flatFirst - flatLast)).toBeLessThan(1.5)
    // The envelope is not. Twelve dB down, within a decibel and a half of it.
    expect(first - last).toBeGreaterThan(9)
    expect(first - last).toBeLessThan(15)
    // And the loud half still matches the control, so it dipped rather than
    // quietening the whole clip.
    expect(Math.abs(first - flatFirst)).toBeLessThan(1.5)
  }, 180_000)

  it('times the dip from the CLIP, not from the start of the timeline', async () => {
    /*
     * The clip above starts at frame 0, so clip time and timeline time are the
     * same and it cannot tell the two apart — a mutation check pointed that
     * out by changing the time base and passing anyway.
     *
     * `adelay` comes AFTER `volume` in the chain, so at this point the stream
     * runs from zero whatever the clip's position. A clip starting a second in
     * with a dip a second into itself must go quiet at TWO seconds absolute,
     * not at one.
     */
    const shifted = project([
      { frame: 0, value: 1 },
      { frame: FPS - 1, value: 1 },
      { frame: FPS, value: 0.25 },
      { frame: FRAMES, value: 0.25 }
    ])
    const moved: Project = {
      ...shifted,
      clips: shifted.clips.map((c) => (c.id === 'c-tone' ? { ...c, start: FPS } : c))
    }
    const out = join(dir, 'shifted.mp4')
    await run(FFMPEG, buildRenderPlan({ project: moved, outputPath: out }).args,
      { maxBuffer: 32 * 1024 * 1024 })

    // Loud from 1s to 2s absolute (the clip's own first second), quiet after.
    const loud = await level(out, 1.2, 0.6)
    const quiet = await level(out, 2.4, 0.8)
    expect(loud - quiet).toBeGreaterThan(9)
  }, 180_000)

  it('writes an expression rather than a fixed level', () => {
    const graph = buildRenderPlan({
      project: project([
        { frame: 0, value: 1 },
        { frame: FRAMES, value: 0 }
      ]),
      outputPath: '/tmp/x.mp4'
    }).args.join(' ')
    expect(graph).toContain('eval=frame')
    expect(graph).toMatch(/volume=volume='/)
  })

  it('leaves a clip with no envelope on the plain, cheap path', () => {
    // An expression per sample for a clip nobody drew on is pure cost, and it
    // is also how a graph becomes unreadable when something goes wrong.
    const graph = buildRenderPlan({ project: project(null), outputPath: '/tmp/x.mp4' }).args.join(' ')
    expect(graph).not.toContain('eval=frame')
  })
})

/*
 * A held volume key, heard where it was drawn.
 *
 * The envelope compiles through the same `keyframeExpression` as a picture's
 * keys, but its clock is not a frame clock. `volume` evaluates once per audio
 * frame, at that frame's own start, so a held step can only come in on the
 * first audio frame at or after the key. A picture's segments end half a frame
 * before their key (docs/CLIPS.md §3.2); on the sound that brought a step in
 * BEFORE its key — at 30 fps, key 4 at −5.33 ms and key 8 at −10.67 ms
 * (EFFECTS.md §45). So the envelope keeps the key's own instant
 * (`boundary: 'instant'` in plan.ts), and this hears that it does.
 *
 * The late bound is one audio frame, which the plan cuts to 256 samples ahead
 * of `volume` (`asetnsamples`); the tone's own are 2048, a WAV's packet. The
 * export is AAC in mp4, whose 1024-sample priming the edit list hides; the
 * exact-cut checks hold the 2018 demuxer to that.
 *
 * Measured on the Mac: key 4 comes in at sample 6400, the key's own, and key 8
 * at 13056 for 12800 (+5.33 ms: the expression holds 0.2667 for 0.26666…);
 * before the step the loudest sample is 8% of peak (AAC's pre-echo), under the
 * quarter read here. In the file's own frames they were 8192 and 14336. With
 * the envelope on the half frame: 5632 and 12032 (−16 ms), and both of these
 * fail.
 */
describe('a held volume key', () => {
  /** The export's sound as 48 kHz mono samples, from the export's own t = 0. */
  async function samples(file: string): Promise<number[]> {
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    )
    const bytes = stdout as unknown as Buffer
    return Array.from({ length: Math.floor(bytes.length / 2) }, (_, i) => bytes.readInt16LE(i * 2))
  }

  for (const key of [4, 8]) {
    it(`30 fps, held 0 → 1 at frame ${key}: the sound comes in at the key, never before it, within one audio frame`, async () => {
      const out = join(dir, `held-${key}.mp4`)
      await run(
        FFMPEG,
        buildRenderPlan({
          project: project([
            { frame: 0, value: 0, ease: 'hold' },
            { frame: key, value: 1 }
          ]),
          outputPath: out
        }).args,
        { maxBuffer: 32 * 1024 * 1024 }
      )
      const sound = await samples(out)
      const peak = sound.slice(48_000).reduce((most, s) => Math.max(most, Math.abs(s)), 0)
      expect(peak, 'the tone is there once it has come in').toBeGreaterThan(1000)
      const first = sound.findIndex((s) => Math.abs(s) > peak / 4)
      const at = (key * 48_000) / FPS
      const ms = (((first - at) / 48_000) * 1000).toFixed(2)
      expect(first, `the first sample over a quarter of peak, ${ms} ms from the key`).toBeGreaterThanOrEqual(at)
      expect(first - at, `${ms} ms after the key`).toBeLessThanOrEqual(256)
    }, 180_000)
  }
})

/*
 * Only a part of a clip made quieter (shared/render/volumeStretch.ts), in the
 * file: outside the part the clip is at its own fader, inside it is down by
 * what was pulled, as `clipLevelAt` says, which is what the preview plays. The
 * fader here is not at 0 dB, because a drawn line replaces it: points written
 * from full level would come out 6 dB too loud, and at 0 dB nothing would show.
 *
 * Exported without a lossy codec, and read one millisecond at a time: a 1 kHz
 * tone is one period of 48 samples, so its level in each is exact.
 */
describe('a part of a clip, lowered between two marks', () => {
  const LONG = 6 * FPS
  const FADER = dbToGain(-6)
  /** Marks at 2 s and 4 s of the film; the clip begins half a second in. */
  const MARKS = [2 * FPS, 4 * FPS] as const
  let wav = ''
  let flac = ''

  beforeAll(async () => {
    wav = join(dir, 'kilohertz.wav')
    flac = join(dir, 'kilohertz.flac')
    const made = '0.5*sin(2*PI*1000*t)'
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${made}|${made}:s=48000:d=10`, '-c:a', 'pcm_s16le', wav])
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav, flac])
  }, 180_000)

  /** The clip with the stretch between the marks moved by `down` dB, in the film it stands in. */
  function pulled(file: string, down: number, over: Partial<Clip> = {}): { project: Project; clip: Clip } {
    const bare = project(null)
    const tone = bare.clips.find((c) => c.id === 'c-tone')!
    const before: Clip = { ...tone, start: FPS / 2, duration: 5 * FPS, volume: FADER, ...over }
    const travel = faderPosition(dbToGain(down)) - faderPosition(1)
    const clip: Clip = { ...before, keyframes: { volume: moveStretch(before, stretchOnClip(before, ...MARKS)!, travel, volumeEdge(FPS)) } }
    return {
      clip,
      project: {
        ...bare,
        assets: bare.assets.map((a) => ({ ...a, durationFrames: 10 * FPS, ...(a.id === 'tone' ? { path: file } : {}) })),
        clips: bare.clips.map((c) => (c.id === 'c-tone' ? clip : { ...c, duration: LONG }))
      }
    }
  }

  /** The export's level at each millisecond, 1 being the tone as it was made. */
  async function levels(name: string, p: Project): Promise<number[]> {
    const out = join(dir, `${name}.mov`)
    const { args } = buildRenderPlan({ project: p, outputPath: out, encode: { ...DEFAULT_ENCODE, preset: 'veryfast', container: 'mov' } })
    const codec = args.indexOf('-c:a')
    expect(args.slice(codec, codec + 3)).toEqual(['-c:a', 'aac', '-b:a'])
    args.splice(codec + 1, 3, 'pcm_f32le')
    await run(FFMPEG, args, { maxBuffer: 32 * 1024 * 1024 })
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', out, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-f', 'f32le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 1 << 28 }
    )
    const raw = stdout as unknown as Buffer
    const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
    return Array.from({ length: Math.floor(samples.length / 48) }, (_, ms) => {
      let sine = 0
      let cosine = 0
      for (let i = 0; i < 48; i++) {
        sine += samples[ms * 48 + i] * Math.sin((2 * Math.PI * i) / 48)
        cosine += samples[ms * 48 + i] * Math.cos((2 * Math.PI * i) / 48)
      }
      return Math.hypot(sine, cosine) / 24 / 0.5
    })
  }

  /** The largest gap between the file and `clipLevelAt`, in dB, at every frame of the clip where the line is not moving. */
  function farthest(heard: number[], clip: Clip): { read: number; db: number } {
    const said = (frame: number): number => clipLevelAt(clip, frame, (keys, f, d) => valueAt(keys, f, d, 1))
    let read = 0
    let db = 0
    for (let f = 2; f < clip.duration - 2; f++) {
      if (said(f - 1) !== said(f) || said(f + 1) !== said(f)) continue
      read++
      // Half a frame in: a millisecond that no step of the line falls in.
      db = Math.max(db, Math.abs(gainToDb(heard[Math.round(((clip.start + f + 0.5) * 1000) / FPS)]) - gainToDb(said(f))))
    }
    return { read, db }
  }

  it.each<[string, Partial<Clip>]>([
    ['at normal speed', {}],
    // Its points are frames of the timeline, like every other clip's, so nothing is converted.
    ['on a clip at 1.5x', { speed: 1.5 }]
  ])('is down by what was pulled and at the fader outside it, as the preview plays it: %s', async (name, over) => {
    const { project: p, clip } = pulled(wav, -12, over)
    const heard = await levels(`part ${name}`.replace(/\W+/g, '-'), p)
    const near = (seconds: number): number => gainToDb(heard[Math.round(seconds * 1000)])
    // The film's own clock: before the mark, just inside each mark, and after it.
    expect(near(1.7)).toBeCloseTo(-6, 1)
    for (const inside of [2.02, 3, 3.98]) expect(near(inside), `${inside} s`).toBeCloseTo(-18, 1)
    expect(near(4.3)).toBeCloseTo(-6, 1)
    const { read, db } = farthest(heard, clip)
    expect(read).toBeGreaterThan(120)
    expect(db).toBeLessThan(0.1)
  }, 180_000)

  it.each(['WAV', 'FLAC'])('its edge is a slope and not a flight of steps, whatever the file’s own frames are: %s', async (kind) => {
    const { project: p } = pulled(kind === 'WAV' ? wav : flac, -12)
    const heard = await levels(`edge-${kind}`, p)
    const jumps = heard.slice(1700, 4300).map((level, i, all) => (i === 0 ? 0 : Math.abs(gainToDb(level) - gainToDb(all[i - 1]))))
    // In frames of 256 samples 0.7 dB. In the file's own, a WAV's edge jumped by 1.9 and a FLAC's by 7.2.
    expect(Math.max(...jumps)).toBeLessThan(1)
  }, 180_000)

  it('pulled to the bottom it is silence, and the clip comes back after it', async () => {
    const { project: p } = pulled(wav, -100)
    const heard = await levels('silent', p)
    expect(Math.max(...heard.slice(2020, 3980))).toBeLessThan(0.0001)
    expect(gainToDb(heard[4300])).toBeCloseTo(-6, 1)
  }, 180_000)

  /*
   * A song under a talk, lowered under each sentence. A part is four points and
   * a point was one more `if` inside the last, which ffmpeg stops reading a
   * hundred deep: 23 parts rendered, and with 24 there was no export at all.
   */
  it('in thirty places on one clip it still exports, and each of them is heard', async () => {
    const PARTS = 30
    const EVERY = 24
    const film = PARTS * EVERY + 20
    const long = join(dir, 'long.wav')
    const made = '0.5*sin(2*PI*1000*t)'
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${made}|${made}:s=48000:d=${film / FPS + 1}`, '-c:a', 'pcm_s16le', long])
    const { project: one, clip: first } = pulled(long, -12, { start: 0, duration: film })
    let clip: Clip = { ...first, keyframes: undefined }
    const travel = faderPosition(dbToGain(-12)) - faderPosition(1)
    for (let i = 0; i < PARTS; i++) {
      const from = 10 + i * EVERY
      clip = { ...clip, keyframes: { volume: moveStretch(clip, { from, to: from + 10 }, travel, volumeEdge(FPS)) } }
    }
    expect(clip.keyframes!.volume).toHaveLength(PARTS * 4)
    const heard = await levels('thirty', {
      ...one,
      assets: one.assets.map((a) => ({ ...a, durationFrames: film })),
      clips: one.clips.map((c) => (c.id === clip.id ? clip : { ...c, duration: film }))
    })
    for (let i = 0; i < PARTS; i++) {
      const at = (frame: number): number => gainToDb(heard[Math.round(((10 + i * EVERY + frame) * 1000) / FPS)])
      expect(at(5), `part ${i + 1}`).toBeCloseTo(-18, 1)
      expect(at(17), `after part ${i + 1}`).toBeCloseTo(-6, 1)
    }
    const { read, db } = farthest(heard, clip)
    expect(read).toBeGreaterThan(PARTS * 8)
    expect(db).toBeLessThan(0.1)
  }, 180_000)
})
