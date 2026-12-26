import { beforeAll, describe, expect, it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { landSplit, splitOffer, type SplitAsk, type SplitFiles } from '@shared/edit/splitVocals'
import { DEFAULT_ENCODE } from '@shared/render/encode'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { FFMPEG, makeColour, outputDir, run, writeNote } from './output'

/*
 * Do the two lanes sound as the clip did? Asked of the export: the same edit
 * is exported with the original and with its lanes, by the app's own render
 * plan and the bundled ffmpeg, and the two sounds are compared sample by
 * sample.
 *
 * The halves are made here, from a singer and a song that are known, so what
 * is measured is where the lanes put them and at what level: never how well a
 * network took them apart (splitVocals.int.test.ts and tests/sidecar do that).
 *
 * The export is written without a lossy codec: aac alone is some -45 dB away
 * from what it was given, which would hide a fade that was lost.
 */

const FPS = 30
const W = 320
const H = 240
/** The files' rate and the halves'; the project's is 48 kHz. */
const RATE = 44_100
const SECONDS = 20
/** How far apart two exports may be: nothing a person hears, and far under what any fault here gives. */
const SAME_DB = -90

let dir = ''
let picture = ''
let songFile = ''
let talkFile = ''
let lateFile = ''
/** The singer and the song, interleaved stereo in 16 bits; the song file is their sum, whole steps, so nothing is lost to rounding. */
let singer = new Int16Array(0)
let band = new Int16Array(0)

/** 16-bit stereo, 44.1 kHz: what the AI helper writes. */
function writeWav(file: string, samples: Int16Array): string {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(36 + samples.length * 2, 4)
  head.write('WAVEfmt ', 8, 'latin1')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 4, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36, 'latin1')
  head.writeUInt32LE(samples.length * 2, 40)
  const body = Buffer.alloc(samples.length * 2)
  samples.forEach((s, i) => body.writeInt16LE(s, i * 2))
  writeFileSync(file, Buffer.concat([head, body]))
  return file
}

/** Two sounds that never repeat, so any shift of one against the other shows, and that differ on the two sides. */
function makePair(): void {
  const n = SECONDS * RATE
  singer = new Int16Array(n * 2)
  band = new Int16Array(n * 2)
  let seed = 1
  const noise = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 31 - 1
  }
  let rumble = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    // A rising tone that comes and goes, as phrases do.
    const sung = Math.sin(2 * Math.PI * (300 * t + 9 * t * t)) * Math.max(0, Math.sin(2 * Math.PI * 0.4 * t)) * 7000
    rumble = rumble * 0.9 + noise() * 0.1
    const played = rumble * 24_000 + Math.sin(2 * Math.PI * 110 * t) * 2500
    singer[2 * i] = Math.round(sung)
    singer[2 * i + 1] = Math.round(sung * 0.7)
    band[2 * i] = Math.round(played)
    band[2 * i + 1] = Math.round(played * 0.8 + noise() * 300)
  }
}

/** The part of a sound an ask names, silent where the file's sound had not begun or was over: SplitResult's own promise. */
function part(samples: Int16Array, ask: SplitAsk, lateMs: number): Int16Array {
  const out = new Int16Array(Math.round(((ask.endMs - ask.startMs) * RATE) / 1000) * 2)
  const from = Math.round(((ask.startMs - lateMs) * RATE) / 1000) * 2
  for (let i = 0; i < out.length; i++) out[i] = samples[from + i] ?? 0
  return out
}

let made = 0
function halvesFor(ask: SplitAsk): SplitFiles {
  const name = String(++made).padStart(16, '0')
  const late = ask.path === lateFile ? 500 : 0
  const file = (which: string, samples: Int16Array): { path: string; size: number } => {
    const cut = part(samples, ask, late)
    return { path: writeWav(join(dir, `${name}.${which}.wav`), cut), size: 44 + cut.length * 2 }
  }
  return { vocals: file('vocals', singer), music: file('music', band) }
}

/** The project with this clip split, through the item's own offer and the landing's own code. */
function split(p: Project, id: string): Project {
  const offer = splitOffer(p, id)
  if (!offer?.ok) throw new Error(`not offered: ${offer?.why ?? 'not drawn'}`)
  const landed = landSplit(p, id, offer.ask, halvesFor(offer.ask))
  if (!landed.ok) throw new Error(landed.why)
  return landed.project
}

let exports = 0
/** The export's sound, both sides interleaved at 48 kHz, from the file's first instant. */
async function sound(p: Project): Promise<Float32Array> {
  const file = join(dir, `export-${++exports}.mov`)
  const { args } = buildRenderPlan({ project: p, outputPath: file, encode: { ...DEFAULT_ENCODE, preset: 'veryfast', container: 'mov' } })
  const codec = args.indexOf('-c:a')
  expect(args.slice(codec, codec + 3)).toEqual(['-c:a', 'aac', '-b:a'])
  args.splice(codec + 1, 3, 'pcm_f32le')
  await run(FFMPEG, args, { maxBuffer: 32 * 1024 * 1024 })
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-vn', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '2', '-f', 'f32le', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 1 << 28 }
  )
  const raw = stdout as unknown as Buffer
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length))
}

const db = (samples: Float32Array): number => {
  let sum = 0
  for (const s of samples) sum += s * s
  return 10 * Math.log10(sum / Math.max(1, samples.length) + 1e-20)
}
const at = (samples: Float32Array, from: number, to: number): Float32Array => samples.subarray(from * 48_000 * 2, to * 48_000 * 2)

/** What is left of one export when the other is taken from it, in dB of full scale. */
function apart(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length)
  // The mix of two lanes is padded to the project's end; one clip's sound stops with the clip.
  for (const longer of [a, b]) expect(db(longer.subarray(n))).toBeLessThan(-150)
  const left = new Float32Array(n)
  for (let i = 0; i < n; i++) left[i] = a[i] - b[i]
  return db(left)
}

const measured: string[] = []
/** The two exports, the original's first; both heard, and their difference written down. */
async function compare(name: string, before: Project, after: Project): Promise<number> {
  const [a, b] = await Promise.all([sound(before), sound(after)])
  expect(db(a), `${name}: the original is heard`).toBeGreaterThan(-40)
  const left = apart(a, b)
  measured.push(`${name}: ${left.toFixed(1)} dB apart, levels ${db(a).toFixed(2)} and ${db(b).toFixed(2)} dB`)
  return left
}

const asset = (id: string, path: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path, name: id, kind: 'audio', durationFrames: SECONDS * FPS, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1, ...over
})
const footage = (id: string, path: string, over: Partial<MediaAsset> = {}): MediaAsset => asset(id, path, { kind: 'video', hasVideo: true, width: W, height: H, fps: FPS, ...over })
const clip = (over: Partial<Clip>): Clip => ({
  id: 'c', assetId: 'song', trackId: 'a1', start: 0, duration: 4 * FPS, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** An edit `seconds` long over a silent picture: the render refuses a timeline with none. */
const project = (seconds: number, clips: Clip[], tracks: Partial<Record<string, Partial<Track>>> = {}): Project => {
  const empty = emptyProject()
  return {
    ...empty,
    settings: { width: W, height: H, fps: FPS, sampleRate: 48_000 },
    assets: [footage('picture', picture, { hasAudio: false }), asset('song', songFile), footage('talk', talkFile), footage('late', lateFile), asset('hour', songFile, { durationFrames: 3600 * FPS })],
    tracks: empty.tracks.map((t) => ({ ...t, ...(tracks[t.id] ?? {}) })),
    clips: [clip({ id: 'picture', assetId: 'picture', trackId: 'v1', duration: seconds * FPS }), ...clips]
  }
}

beforeAll(async () => {
  dir = await outputDir('split-lanes')
  makePair()
  songFile = writeWav(join(dir, 'source-song.wav'), singer.map((s, i) => s + band[i]))
  picture = await makeColour(join(dir, 'source-picture.mp4'), 'blue', { width: W, height: H }, 10, FPS)
  talkFile = join(dir, 'source-talk.mkv')
  lateFile = join(dir, 'source-late.mkv')
  const ff = (...args: string[]): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args])
  await Promise.all([
    // Someone speaking from one second to three, for a song to step back from.
    ff('-i', picture, '-f', 'lavfi', '-i', 'sine=frequency=700:duration=10:sample_rate=48000', '-af', "volume='between(t,1,3)*4':eval=frame", '-c:v', 'copy', '-c:a', 'pcm_s16le', '-shortest', talkFile),
    // A picture whose sound starts half a second after it, as a phone's or a screen recorder's does.
    ff('-i', picture, '-itsoffset', '0.5', '-i', songFile, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-t', '10', lateFile)
  ])
  await writeNote(dir, ['Split vocals and music: the same edit exported with the original and with its two lanes.', 'source-*  what was made here; <16 digits>.*.wav  the halves; export-*.mov  the exports, in the order of the test.'])
}, 300_000)

describe('the two lanes, exported', () => {
  it('a trimmed song with a volume line and a fade sounds as it did, and each half alone does not', async () => {
    const line = { volume: [{ frame: 0, value: 1 }, { frame: 60, value: 0.3 }, { frame: 120, value: 0.9 }] }
    const before = project(8, [clip({ start: FPS, inPoint: 3 * FPS + 7, duration: 5 * FPS, fadeIn: 20, keyframes: line })])
    const after = split(before, 'c')
    expect(await compare('trimmed', before, after)).toBeLessThan(SAME_DB)
    // The measure is worth something: without one lane it is plainly another sound.
    const lane = after.tracks.find((t) => t.name === 'Vocals')!
    const instrumental = { ...after, tracks: after.tracks.map((t) => (t === lane ? { ...t, muted: true } : t)) }
    expect(await compare('trimmed, without the Vocals', before, instrumental)).toBeGreaterThan(-40)
  }, 300_000)

  it('a song crossfaded with its neighbour, one split and then both', async () => {
    const before = project(8, [clip({ id: 'a', duration: 4 * FPS, inPoint: FPS }), clip({ id: 'b', start: 3 * FPS, duration: 4 * FPS, inPoint: 12 * FPS })])
    const one = split(before, 'a')
    expect(await compare('crossfaded, the first split', before, one)).toBeLessThan(SAME_DB)
    expect(await compare('crossfaded, both split', before, split(one, 'b'))).toBeLessThan(SAME_DB)
  }, 300_000)

  it('a song that steps back under speech steps back on both lanes', async () => {
    const talk = clip({ id: 'talk', assetId: 'talk', trackId: 'v1', duration: 5 * FPS })
    const plain = project(5, [clip({ duration: 5 * FPS })], { a1: { duck: true } })
    const before = { ...plain, clips: [talk, plain.clips[1]] }
    const after = split(before, 'c')
    expect(await compare('ducked', before, after)).toBeLessThan(SAME_DB)
    // It does duck, or the line above says nothing about ducking.
    const [a, open] = await Promise.all([sound(before), sound({ ...before, tracks: before.tracks.map((t) => ({ ...t, duck: false })) })])
    expect(apart(a, open)).toBeGreaterThan(-40)
  }, 300_000)

  it('a clip deep in a long recording plays its own stretch of it', async () => {
    const before = project(5, [clip({ assetId: 'hour', inPoint: 15 * FPS + 13, duration: 4 * FPS })])
    const after = split(before, 'c')
    expect(after.assets.find((a) => a.half)?.half?.fromMs).toBe(5000)
    expect(await compare('from a long recording', before, after)).toBeLessThan(SAME_DB)
  }, 300_000)

  it('a video whose sound starts late keeps its gap: alone in the film, and beside another sound, where it was placed too early', async () => {
    const plain = project(5, [])
    const alone = { ...plain, clips: [clip({ assetId: 'late', trackId: 'v1', duration: 5 * FPS })] }
    // The other sound begins after the first second, which is looked at alone.
    const beside = { ...alone, clips: [...alone.clips, clip({ id: 'other', assetId: 'song', trackId: 'a2', start: FPS, duration: 2 * FPS, inPoint: 3 * FPS })] }
    for (const [name, before] of [['late', alone], ['late, beside another sound', beside]] as const) {
      const after = split(before, 'c')
      expect(await compare(name, before, after)).toBeLessThan(SAME_DB)
      const [a, b] = await Promise.all([sound(before), sound(after)])
      for (const s of [a, b]) {
        expect(db(at(s, 0, 0.49)), name).toBeLessThan(-100)
        expect(db(at(s, 0.5, 1)), name).toBeGreaterThan(-40)
      }
    }
  }, 300_000)

  it('with both lanes trimmed to a 2 s picture the file is 2 s, as with the song itself trimmed: the quiet original does not run it on', async () => {
    const song = clip({ inPoint: FPS, duration: 6 * FPS })
    const shorter = (p: Project, ids: (c: Clip) => boolean): Project => ({ ...p, clips: p.clips.map((c) => (ids(c) ? { ...c, duration: 2 * FPS } : c)) })
    const before = shorter(project(2, [song]), (c) => c.id === 'c')
    const after = shorter(split(project(2, [song]), 'c'), (c) => c.id !== 'c')
    expect(after.clips.find((c) => c.id === 'c')).toMatchObject({ muted: true, duration: 6 * FPS })
    expect(await compare('trimmed by hand', before, after)).toBeLessThan(SAME_DB)
    const seconds = (await sound(after)).length / (48_000 * 2)
    expect(Math.abs(seconds - 2)).toBeLessThan(0.05)
  }, 300_000)

  it('a sped-up song is as loud as it was, second by second: at another speed no more is promised', async () => {
    const before = project(5, [clip({ inPoint: 2 * FPS, duration: 5 * FPS, speed: 1.5 })])
    const [a, b] = await Promise.all([sound(before), sound(split(before, 'c'))])
    for (let second = 0; second < 5; second++) {
      const levels = [a, b].map((s) => db(at(s, second, second + 1)))
      measured.push(`1.5x, second ${second}: ${levels.map((l) => l.toFixed(2)).join(' and ')} dB`)
      expect(Math.abs(levels[0] - levels[1]), `second ${second}`).toBeLessThan(1)
    }
    writeFileSync(join(dir, 'measured.txt'), `${measured.join('\n')}\n`)
  }, 300_000)
})
