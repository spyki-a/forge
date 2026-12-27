import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import { APP_PROPS_FOLDER } from '@shared/assets/catalog'
import { APP_SOUNDS_FOLDER } from '@shared/assets/propSounds'
import { levelPropSounds, recordedPeak } from '@shared/edit/propSoundLevel'
import { settlePropSounds, withPropSounds } from '@shared/edit/propSounds'
import { buildRenderPlan } from '@shared/render/plan'
import { clipEnd, emptyProject, isPropSound, projectDuration, trimEnd, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { startRender } from '../../src/main/render/renderJob'
import { peaksFor } from '../../src/main/waveform'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * The props' sounds in an exported file (src/shared/edit/propSounds.ts): each
 * is heard from its prop's first frame, whole and with no click, under speech
 * and not over it, and none makes the film longer. The app's own files through
 * the bundled ffmpeg of this machine, the voice drawn here.
 */

const RATE = 48000
const FPS = 30
const ASSETS = resolve(__dirname, '..', '..', 'assets')
/** Prop, its sound, its first frame: apart, so that each can be read by itself. */
const PROPS: [prop: string, sound: string, frame: number][] = [
  ['camera', 'shutter', 17], ['coin', 'coins', 60], ['dog', 'dog', 121], ['lightning', 'thunder', 165], ['laptop', 'typing', 223], ['heart', 'heartbeat', 270]
]
const END = 330

let dir = ''
let voice = ''
/** How loud each voice was recorded (`recordedPeak`), by its file. */
const peaks = new Map<string, number | null>()
const rows: string[] = []

/** One channel of a file's sound, at 48 kHz, -1 to 1: here the two are the same. */
function samples(file: string): Float32Array {
  const { status, stdout, stderr } = spawnSync(FFMPEG, ['-v', 'error', '-i', file, '-vn', '-af', 'pan=mono|c0=c0', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28, windowsHide: true })
  expect(status, String(stderr)).toBe(0)
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length >> 2) * 4))
}

/** As the ear hears it: ITU BS.1770's two filters, at 48 kHz. By power alone a heart's thump is as loud as a voice. */
function asHeard(x: Float32Array): Float32Array {
  const stage = (from: Float32Array, [b0, b1, b2, a1, a2]: number[]): Float32Array => {
    const out = new Float32Array(from.length)
    for (let i = 0; i < from.length; i++) out[i] = b0 * from[i] + b1 * (from[i - 1] ?? 0) + b2 * (from[i - 2] ?? 0) - a1 * (out[i - 1] ?? 0) - a2 * (out[i - 2] ?? 0)
    return out
  }
  return stage(stage(x, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621])
}

/** The loudest tenth of a second between two samples, in LUFS, both channels alike. */
function loudest(x: Float32Array, from: number, to: number): number {
  const width = RATE / 10
  let sum = 0
  let most = 0
  for (let i = from; i < Math.min(to, x.length); i++) {
    sum += x[i] * x[i]
    if (i - from >= width) sum -= x[i - width] * x[i - width]
    if (i - from >= width - 1) most = Math.max(most, sum / width)
  }
  return 10 * Math.log10(Math.max(2 * most, 1e-12)) - 0.691
}
/** How many samples later than `at` the sound `one` is heard in `film`, looked for a hundredth of a second to each side. */
function late(film: Float32Array, one: Float32Array, at: number): number {
  let [best, where] = [-Infinity, 0]
  for (let shift = -480; shift <= 480; shift++) {
    let sum = 0
    for (let i = 0; i < 9600 && i < one.length; i++) sum += one[i] * (film[at + shift + i] ?? 0)
    if (sum > best) [best, where] = [sum, shift]
  }
  return where
}

/** How loud a finished file is, as the platforms measure it. */
async function lufs(file: string): Promise<number> {
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostdin', '-nostats', '-i', file, '-vn', '-af', 'ebur128=framelog=verbose', '-f', 'null', '-'], { maxBuffer: 1 << 24, windowsHide: true })
  return Number(/I:\s+(-?[\d.]+) LUFS/.exec(String(stderr).slice(String(stderr).lastIndexOf('Summary:')))?.[1])
}

const picture = (name: string): MediaAsset => ({
  id: name, path: join(ASSETS, APP_PROPS_FOLDER, `${name}.png`), name, kind: 'image', durationFrames: 300, width: 768, height: 768, fps: null, hasVideo: true, hasAudio: false, size: 1, library: true
})
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 0.4, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
})
/** The props over nothing, each placed as a door of the store places it. */
function film({ spoken = false, sounds = true, loudness, fps = FPS, file = voice }: { spoken?: boolean; sounds?: boolean; loudness?: number; fps?: number; file?: string } = {}): Project {
  const empty = emptyProject()
  const speech: MediaAsset = { ...picture('voice'), path: file, kind: 'audio', durationFrames: END, width: null, height: null, hasVideo: false, hasAudio: true, library: undefined }
  const props = PROPS.map(([name, , start], i) => clip(`p${i}`, name, 'v1', start, (PROPS[i + 1]?.[2] ?? END) - start))
  const p: Project = {
    ...empty,
    settings: { width: 160, height: 120, fps, sampleRate: RATE, ...(loudness === undefined ? {} : { loudness }) },
    assets: [...PROPS.map(([name]) => picture(name)), ...(spoken ? [speech] : [])],
    tracks: empty.tracks.map((t) => (t.id === 'a1' ? { ...t, dialogue: true } : t)),
    clips: [...props, ...(spoken ? [clip('voice', 'voice', 'a1', 0, END)] : [])]
  }
  // As loud as the voice was recorded, for what the timeline's own reading of it says.
  return sounds ? levelPropSounds(withPropSounds(p, props.map((c) => c.id)), (a) => peaks.get(a.path)).project : p
}
/** The plan of the export, rendered, its sound as the mix hands it to the encoder: how an AAC file is opened again is not the same on both systems. */
async function exported(name: string, project: Project): Promise<string> {
  const out = join(dir, `${name}.mov`)
  const { args } = buildRenderPlan({ project, outputPath: out })
  const plain: Record<string, string> = { aac: 'pcm_f32le', mp4: 'mov' }
  expect(args.filter((a) => a in plain)).toEqual(['aac', 'mp4'])
  await run(FFMPEG, args.map((a) => plain[a] ?? a), { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  return out
}

beforeAll(async () => {
  dir = await outputDir('prop-sounds')
  /*
   * Eleven seconds of a voice: a buzz of 130 Hz through three formants, four
   * syllables a second with a breath after every eighth, as loud as the export
   * makes a voice (-14 LUFS, read below).
   */
  const x = new Float32Array((RATE * END) / FPS)
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE
    const syllable = (t * 4) % 1
    if (Math.floor(t * 4) % 9 === 8) continue
    const envelope = Math.sin(Math.PI * Math.min(1, syllable * 1.2)) ** 2
    let v = 0
    for (let h = 1; h <= 26; h++) {
      const f = 130 * h
      const formant = [[600, 1], [1300, 0.5], [2600, 0.3]].reduce((sum, [at, much]) => sum + much * Math.exp(-(((f - at) / 220) ** 2)), 0.05)
      v += formant * Math.sin(2 * Math.PI * f * t + h * h)
    }
    x[i] = 0.278 * envelope * v
  }
  voice = join(dir, 'voice.wav')
  const { status, stderr } = spawnSync(FFMPEG, ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-ac', '2', voice], { input: Buffer.from(x.buffer), windowsHide: true })
  expect(status, String(stderr)).toBe(0)
  expect(Math.abs((await lufs(voice)) + 14), 'the voice is as loud as an export').toBeLessThan(0.5)
  peaks.set(voice, recordedPeak(await peaksFor(voice, 220)))
}, 60_000)

afterAll(async () => {
  if (dir) await writeNote(dir, ['The props’ sounds in exported films.', '', ...rows])
})

describe('when a prop’s sound is heard', () => {
  it.each([30, 24, 60])('from the prop’s first frame, at %d frames a second', async (fps) => {
    const heard = samples(await exported(`alone-${fps}`, film({ fps })))
    for (const [prop, sound, frame] of PROPS) {
      const at = Math.round((frame / fps) * RATE)
      const own = samples(join(ASSETS, APP_SOUNDS_FOLDER, `${sound}.wav`))
      const samplesLate = late(heard, own, at)
      rows.push(`${fps} fps, ${prop}: frame ${frame} is sample ${at}, its sound ${samplesLate} samples later`)
      expect(Math.abs(samplesLate), `${prop} at ${fps}`).toBeLessThanOrEqual(2)
    }
  }, 120_000)

  it('whole, and with no click where it begins and where it ends', async () => {
    const heard = samples(await exported('clicks', film()))
    for (const sound of film().clips.filter(isPropSound)) {
      const [from, to] = [sound.start, clipEnd(sound)].map((frame) => Math.round((frame / FPS) * RATE))
      const before = Math.max(...heard.slice(from - 240, from - 24).map(Math.abs))
      const after = Math.max(...heard.slice(to + 24, to + 240).map(Math.abs))
      let step = 0
      for (const edge of [from, to]) for (let i = edge - 24; i < edge + 24; i++) step = Math.max(step, Math.abs((heard[i] ?? 0) - (heard[i - 1] ?? 0)))
      rows.push(`${sound.generatedBy!.reason}: at most ${before.toFixed(4)} before it, ${after.toFixed(4)} after it, a step of ${step.toFixed(4)} at its edges`)
      expect(Math.max(before, after, step), sound.generatedBy!.reason).toBeLessThan(0.01)
    }
  }, 120_000)

  it('trimmed shorter than its sound, the last prop does not hold the film on: it ends with its picture', async () => {
    const base = film()
    const p = settlePropSounds(base, { ...base, clips: base.clips.map((c) => (c.id === 'p5' ? trimEnd(c, 282, 9999) : c)) })
    expect([projectDuration(p), Math.max(...p.clips.map(clipEnd))]).toEqual([282, 295])
    const heard = samples(await exported('short', p))
    expect(Math.abs(heard.length / RATE - 282 / FPS)).toBeLessThan(0.05)
  }, 60_000)
})

describe('a sound that is not in this copy of the app', () => {
  it('is left out, and the film is made whole: its pictures, and every other sound', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const whole = film()
    const gone = whole.assets.find((a) => basename(a.path) === 'dog.wav')!
    const elsewhere = { ...whole, assets: whole.assets.map((a) => (a === gone ? { ...a, path: join(dir, 'app_sounds', 'dog.wav') } : a)) }
    const out = join(dir, 'missing.mp4')
    await startRender({ project: elsewhere, outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
    expect(warned.mock.calls).toEqual([['[forge] exported without 1 of the props\' sounds: this copy of the app does not have them']])
    warned.mockRestore()
    const heard = samples(out)
    const most = (frame: number): number => Math.max(...heard.slice((frame / FPS) * RATE, ((frame + 12) / FPS) * RATE).map(Math.abs))
    rows.push(`without the dog’s file: ${PROPS.map(([prop, , frame]) => `${prop} ${most(frame).toFixed(3)}`).join(', ')}`)
    expect(PROPS.map(([prop, , frame]) => [prop, most(frame) > 0.02])).toEqual(PROPS.map(([prop]) => [prop, prop !== 'dog']))
    expect(Math.abs(heard.length / RATE - END / FPS)).toBeLessThan(0.1)
  }, 120_000)
})

describe('how loud', () => {
  it.each([0, -26])('under a voice, 6 dB at the least and still heard, as much so under one recorded at %d dB of the export’s own loudness', async (gain) => {
    const file = join(dir, `voice${gain}.wav`)
    await run(FFMPEG, ['-v', 'error', '-y', '-i', voice, '-af', `volume=${gain}dB`, file], { windowsHide: true })
    peaks.set(file, recordedPeak(await peaksFor(file, 220)))
    const [mixed, without] = [samples(await exported(`voice${gain}`, film({ spoken: true, file }))), samples(await exported(`voice${gain}-alone`, film({ spoken: true, sounds: false, file })))]
    const [spoken, alone] = [without, mixed.map((x, i) => x - without[i])].map(asHeard)
    const speech = loudest(spoken, 0, spoken.length)
    const under = PROPS.map(([prop, , frame]) => {
      const at = Math.round((frame / FPS) * RATE)
      const down = speech - loudest(alone, at, at + RATE)
      rows.push(`${prop}: ${down.toFixed(1)} dB under a voice recorded at ${-14 + gain} LUFS (the loudest tenth of a second of each)`)
      return down
    })
    expect(Math.min(...under)).toBeGreaterThan(6)
    expect(Math.max(...under)).toBeLessThan(15)
  }, 120_000)

  it('and the finished film, through the app’s own export job, is as loud with them as without', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const loudness = async (name: string, sounds: boolean): Promise<number> => {
      const out = join(dir, `${name}.mp4`)
      await startRender({ project: film({ spoken: true, sounds, loudness: -14 }), outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp') }, () => undefined).promise
      return lufs(out)
    }
    const [without, withThem] = [await loudness('finished-without', false), await loudness('finished', true)]
    rows.push(`the finished film: ${without} LUFS without the sounds, ${withThem} with them`)
    expect(warned).not.toHaveBeenCalled()
    warned.mockRestore()
    expect(Math.abs(without + 14)).toBeLessThan(1)
    expect(Math.abs(withThem - without)).toBeLessThan(0.5)
  }, 120_000)

  it('with nothing else to hear they are made louder in the finished film, all by as much, until the highest of them has no more room', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const finished = async (name: string, project: Project, range?: { start: number; end: number }): Promise<string> => {
      const out = join(dir, `${name}.mp4`)
      await startRender({ project: { ...project, settings: { ...project.settings, loudness: -14 } }, outputPath: out, preset: 'ultrafast', tempDir: join(dir, 'tmp'), range }, () => undefined).promise
      return out
    }
    /** The loudest tenth of a second of each prop's sound. */
    const each = (file: string, from = 0): number[] => {
      const heard = asHeard(samples(file))
      return PROPS.map(([, , frame]) => Math.round(((frame - from) / FPS) * RATE)).map((at) => loudest(heard, at, at + RATE))
    }
    const alone = film()
    const [off, file] = [each(await exported('alone-off', alone)), each(await finished('alone', alone))]
    rows.push(`with nothing else to hear: ${PROPS.map(([prop], i) => `${prop} ${file[i].toFixed(1)}`).join(', ')} LUFS in the finished film`)
    const gains = file.map((level, i) => level - off[i])
    rows.push(`each made louder by ${gains.map((g) => g.toFixed(1)).join(', ')} dB`)
    expect(Math.min(...gains)).toBeGreaterThan(3)
    // By as much each, or the limiter was at work: lifted to the loudness itself they were at -7 to -14, held down by 8 dB and more.
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThan(1)
    expect(Math.max(...file)).toBeLessThan(-12)

    // One sound that is not a prop's, and the film is as loud as any other.
    const beep = join(dir, 'beep.wav')
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*520*t):d=1:s=48000', '-ac', '2', beep], { windowsHide: true })
    const other = { ...picture('beep'), path: beep, kind: 'audio' as const, durationFrames: 30, width: null, height: null, hasVideo: false, hasAudio: true }
    const beside = { ...alone, assets: [...alone.assets, other], clips: [...alone.clips, clip('beep', 'beep', 'a1', 95, 25)] }
    const lifted = await lufs(await finished('beside', beside))
    rows.push(`with a sound of the Library’s beside them the film is at ${lifted} LUFS`)
    expect(Math.abs(lifted + 14)).toBeLessThan(1)

    // The dog's part of a film whose voice is over before it: as loud as in the whole film.
    const spoken = film({ spoken: true })
    const early = { ...spoken, clips: spoken.clips.map((c) => (c.id === 'voice' ? { ...c, duration: 90 } : c)) }
    const dog = PROPS.findIndex(([prop]) => prop === 'dog')
    const [whole, part] = [each(await finished('early', early))[dog], each(await finished('early-part', early, { start: 100, end: 160 }), 100)[dog]]
    rows.push(`the dog in a film with a voice before it: ${whole.toFixed(1)} LUFS, and ${part.toFixed(1)} in its part of it alone`)
    expect(Math.abs(part - whole)).toBeLessThan(0.5)
    expect(warned).not.toHaveBeenCalled()
    warned.mockRestore()
  }, 120_000)
})
