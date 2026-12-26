import { beforeAll, describe, expect, it } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_ENCODE } from '@shared/render/encode'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { startRender } from '../../src/main/render/renderJob'
import { FFMPEG, outputDir, run, writeNote } from './output'
import { ciNotice } from './helperDiag'

/*
 * Every sound of an export where the preview plays it, when it does not begin
 * with its film.
 *
 * What mixes the sounds counts samples and does not look at their times
 * (plan.ts, `addAudio`). A film whose sound began half a second after its
 * picture, as a phone's or a screen recorder's does, came out half a second
 * early beside another sound; first in the mix, it made every later cut half a
 * second late; and a marked range that began before the sound did brought it
 * forward. So each edit here is exported twice, with that film and with the
 * same film whose half second of silence is written in its file. The two must
 * be the same, sample by sample.
 *
 * The export's sound is read by the file's own clock. Read as bare samples, one
 * that begins late looks as if it began at 0, and nothing here could be seen.
 *
 * And most of it is read from an uncoded sound in a .mov, to be the same to the
 * sample. That file has one length for every sample: it keeps a late start and
 * no hole, so what a film's holes do to its sound is read from the MP4 with AAC
 * the app writes, by the times of its packets (`coded`).
 */

const FPS = 30
const W = 160
const H = 120
const RATE = 48_000
const LATE = 0.5
const SECONDS = 8
/** A run that hangs is ended, and fails with its command. One that was not took the whole Windows machine with it, and other tests' time. */
const WAIT = { timeout: 60_000, killSignal: 'SIGKILL' } as const

let dir = ''
const file = (name: string): string => join(dir, name)
const ff = (...args: string[]): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { ...WAIT, maxBuffer: 1 << 26 })
/** Noise on one side only, the other silent, so that two sounds can be told apart in a mix. */
const noise = (name: string, seed: number, side: 0 | 1): Promise<unknown> =>
  ff('-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.4:duration=${SECONDS}:sample_rate=${RATE}:seed=${seed}`,
    '-af', side === 0 ? 'pan=stereo|c0=c0|c1=0*c0' : 'pan=stereo|c0=0*c0|c1=c0', '-c:a', 'pcm_s16le', file(name))
/** Where each buffer that was dropped began, in seconds. */
const HOLES = [1, 2.2, 3.4, 4.6, 5.8]
/** Pictures that differ from frame to frame, a key frame a second and none out of order: a phone's. */
const PICTURE = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-bf', '0', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0']

beforeAll(async () => {
  dir = await outputDir('late-sound')
  await Promise.all([
    noise('left.wav', 4, 0),
    noise('right.wav', 9, 1),
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=${FPS}:duration=${SECONDS}`, ...PICTURE, file('picture.mp4')),
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=24:duration=${SECONDS}`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${SECONDS}:sample_rate=${RATE}`, ...PICTURE, '-c:a', 'aac', file('cinema.mp4')),
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=25:duration=${SECONDS}`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${SECONDS}:sample_rate=${RATE}`, '-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-c:a', 'pcm_s16le', file('camera.avi')),
    // One picture a second.
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=1:duration=${SECONDS}`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${SECONDS}:sample_rate=${RATE}`, ...PICTURE, '-c:a', 'aac', file('slides.mp4')),
    // Its groups of pictures open, as x265 makes them by itself: the five pictures ahead of each key frame, one a second, lean on it.
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=${FPS}:duration=${SECONDS}`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${SECONDS}:sample_rate=${RATE}`,
      '-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-x264-params', 'open-gop=1:keyint=30:min-keyint=30:scenecut=0:bframes=5:b-adapt=0', '-c:a', 'aac', file('open.mp4')),
    // Held in a hand.
    ff('-f', 'lavfi', '-i', `testsrc2=size=${W * 2}x${H * 2}:rate=${FPS}:duration=${SECONDS},crop=${W}:${H}:x='80+9*sin(n*1.3)':y='60+7*cos(n*1.7)'`, '-f', 'lavfi', '-i', `sine=frequency=300:duration=${SECONDS}:sample_rate=${RATE}`, ...PICTURE, '-c:a', 'aac', file('hand.mp4'))
  ])
  const film = (name: string, sound: string[], ...codec: string[]): Promise<unknown> => ff('-i', file('picture.mp4'), ...sound, '-map', '0:v', '-c:v', 'copy', ...codec, file(name))
  const left = ['-i', file('left.wav')]
  await Promise.all([
    film('late.mov', ['-itsoffset', String(LATE), ...left], '-map', '1:a', '-c:a', 'pcm_s16le', '-t', '7'),
    film('written.mov', left, '-map', '1:a', '-af', `adelay=${LATE * RATE}S|${LATE * RATE}S`, '-c:a', 'pcm_s16le', '-t', '7'),
    // A second of it missing at 3 s, in a clock of whole milliseconds; and with that second written.
    ...[['hole.mkv', "asetpts='if(gte(T,3),PTS+1/TB,PTS)'"], ['whole.mkv', "asetpts='if(gte(T,3),PTS+1/TB,PTS)',aresample=async=1:first_pts=0"]].map(([name, how]) =>
      film(name, [...left, '-filter_complex', `[1:a]asetnsamples=n=960,${how}[a]`], '-map', '[a]', '-c:a', 'pcm_s16le', '-t', '7')),
    // Five buffers of 50 ms dropped in a recording, and with that silence written; the picture has none of it.
    ...[['dropped.mkv', ''], ['filled.mkv', ',aresample=async=1:min_hard_comp=0.001:first_pts=0']].map(([name, how]) =>
      film(name, [...left, '-filter_complex', `[1:a]asetnsamples=n=480,aselect='${HOLES.map((t) => `not(between(t,${t},${(t + 0.0499).toFixed(4)}))`).join('*')}'${how}[a]`], '-map', '[a]', '-c:a', 'pcm_s16le', '-t', '7')),
    // The sound is over after three seconds, the picture is not.
    film('short.mov', ['-t', '3', ...left], '-map', '1:a', '-c:a', 'pcm_s16le'),
    film('aac.mp4', left, '-map', '1:a', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', '-aac_pns', '0'),
    film('mp3.mp4', left, '-map', '1:a', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '64k'),
    // Its sound begins a little late, so that the picture's key frames are on the whole second, as a recorder's are.
    film('mp3.mkv', ['-itsoffset', '0.05', ...left], '-map', '1:a', '-c:a', 'libmp3lame', '-b:a', '128k'),
    film('opus.mkv', ['-itsoffset', '0.05', ...left], '-map', '1:a', '-c:a', 'libopus', '-b:a', '160k'),
    ff('-i', file('right.wav'), '-c:a', 'libopus', '-b:a', '160k', file('opus.webm')),
    ff('-t', '3', ...left, '-c:a', 'pcm_s16le', file('short.wav')),
    // Three seconds in mono, then three in stereo at another rate.
    ...[['one.mp3', '1', '44100', '0'], ['two.mp3', '2', '48000', '3']].map(([name, channels, rate, from]) =>
      ff('-ss', from, '-t', '3', ...left, '-ar', rate, '-ac', channels, '-c:a', 'libmp3lame', '-b:a', '128k', '-write_xing', '0', '-id3v2_version', '0', file(name)))
  ])
  await writeFile(file('joined.mp3'), Buffer.concat([await readFile(file('one.mp3')), await readFile(file('two.mp3'))]))
  // Recordings of a window that is made larger, or taller, after four seconds: a white picture for a tenth of every second.
  // Not in a browser's own VP8: with it, on Windows, this never ended.
  const browser = (name: string, size: string): Promise<unknown> =>
    ff('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${FPS}:d=4,drawbox=c=white:t=fill:enable='lt(mod(n\\,30)\\,3)',scale=${size}`, '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', file(name))
  await Promise.all([browser('before.mkv', `${W}:${H}`), browser('larger.mkv', `${W * 2}:${H * 2}`), browser('taller.mkv', `${H}:${W}`)])
  await Promise.all(['larger', 'taller'].map(async (size) => {
    await writeFile(file(`${size}.txt`), `file before.mkv\nfile ${size}.mkv\n`)
    // With `/`: the 2018 build finds the films beside their list by nothing else.
    await ff('-f', 'concat', '-safe', '0', '-i', file(`${size}.txt`).replaceAll('\\', '/'), ...left, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'pcm_s16le', file(`window-${size}.mkv`))
  }))
  await writeNote(dir, [
    'late.mov: a sound that begins half a second after its picture. written.mov: the same with that silence written in the file.',
    '<edit>-late.mov and <edit>-written.mov: one edit exported with each. They must sound the same.'
  ])
}, 300_000)

const asset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => {
  const picture = /\.(mov|mp4|mkv|avi)$/.test(id)
  return {
    id, path: file(id), name: id, kind: picture ? 'video' : 'audio', durationFrames: SECONDS * FPS,
    width: picture ? W : null, height: picture ? H : null, fps: picture ? FPS : null, hasVideo: picture, hasAudio: id !== 'picture.mp4', size: 1, ...over
  }
}
const clip = (assetId: string, trackId: string, start: number, duration: number, inPoint = 0, over: Partial<Clip> = {}): Clip => ({
  id: `${assetId}@${trackId}:${start}`, assetId, trackId, start, duration, inPoint, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const project = (clips: Clip[], tracks: Partial<Record<string, Partial<Track>>> = {}): Project => {
  const empty = emptyProject()
  return {
    ...empty, settings: { width: W, height: H, fps: FPS, sampleRate: RATE },
    assets: [...new Set(clips.map((c) => c.assetId))].map((id) => asset(id)),
    tracks: empty.tracks.map((t) => ({ ...t, ...(tracks[t.id] ?? {}) })), clips
  }
}

/** A file's sound, both sides, at the project's rate: by the file's own clock, or its samples as they come. */
async function sound(path: string, byClock = true): Promise<[Float32Array, Float32Array]> {
  // Each packet at its time, to the millisecond: ffmpeg's own step for a hole is a tenth of a second, and nothing smaller would be seen.
  const clock = byClock ? ['-af', `aresample=${RATE}:async=1:min_hard_comp=0.001:first_pts=0`] : []
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', path, '-vn', ...clock, '-ac', '2', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], { ...WAIT, encoding: 'buffer', maxBuffer: 1 << 28 })
  const bytes = stdout as unknown as Buffer
  const both = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  return [both.filter((_, i) => i % 2 === 0), both.filter((_, i) => i % 2 === 1)]
}

/** One edit through its plan, and what the file sounds like: uncoded in a .mov, or `coded`, the MP4 with AAC the app writes. */
async function exported(p: Project, name: string, request: Partial<RenderRequest> = {}, coded = false): Promise<[Float32Array, Float32Array]> {
  const out = file(`${name}.${coded ? 'mp4' : 'mov'}`)
  const { args } = buildRenderPlan({ project: p, outputPath: out, encode: { ...DEFAULT_ENCODE, preset: 'veryfast', container: coded ? 'mp4' : 'mov' }, ...request })
  const codec = args.indexOf('-c:a')
  expect(args.slice(codec, codec + 3)).toEqual(['-c:a', 'aac', '-b:a'])
  // AAC alone is some -45 dB from what it was given.
  if (!coded) args.splice(codec + 1, 3, 'pcm_f32le')
  await run(FFMPEG, args, { ...WAIT, maxBuffer: 1 << 25 })
  return sound(out)
}

const at = (frame: number): number => (frame * RATE) / FPS
const db = (x: Float32Array, from = 0, to = x.length): number => {
  let sum = 0
  for (let i = from; i < to; i++) sum += (x[i] ?? 0) ** 2
  return 10 * Math.log10(sum / (to - from) + 1e-20)
}
/** What is left of a stretch of one sound when the same stretch of another is taken from it, in dB under it. */
function apart(x: Float32Array, y: Float32Array, from = 0, to = Math.max(x.length, y.length), shift = 0): number {
  let wrong = 0
  let all = 0
  for (let i = from; i < to; i++) {
    wrong += ((x[i] ?? 0) - (y[i + shift] ?? 0)) ** 2
    all += (y[i + shift] ?? 0) ** 2
  }
  return 10 * Math.log10(wrong / (all + 1e-20) + 1e-20)
}
/** One side of a sound as it was drawn. */
async function wav(name: string, side: number): Promise<Float32Array> {
  const bytes = (await readFile(file(name))).subarray(-SECONDS * RATE * 4)
  return Float32Array.from({ length: SECONDS * RATE }, (_, i) => bytes.readInt16LE(i * 4 + side * 2) / 32768)
}
/** How many samples after its place the sound is that `y` has at `from`. */
function late(x: Float32Array, y: Float32Array, from: number): number {
  let best = [0, Infinity]
  for (let shift = -1500; shift <= 1500; shift++) {
    const left = apart(x, y, from, from + 1500, shift)
    if (left < best[1]) best = [shift, left]
  }
  return 0 - best[0]
}

const line = { volume: [{ frame: 0, value: 1 }, { frame: 30, value: 0.3 }, { frame: 80, value: 0.9 }] }
const song = (start: number, duration: number): Clip => clip('right.wav', 'a1', start, duration, 20)

/** Each edit, told which film to use. */
const EDITS: { name: string; edit: (film: string) => Clip[]; tracks?: Parameters<typeof project>[1]; request?: Partial<RenderRequest> }[] = [
  { name: 'first on the timeline, with a later cut on its track and a song after it', edit: (f) => [clip(f, 'v1', 0, 60), clip('written.mov', 'v1', 60, 40, 33), song(75, 45)] },
  { name: 'alone, off the start of the timeline', edit: (f) => [clip('picture.mp4', 'v1', 0, 25), clip(f, 'v1', 25, 60)] },
  { name: 'second, beside a song from the start', edit: (f) => [clip('picture.mp4', 'v1', 0, 25), clip(f, 'v1', 25, 60), song(0, 90)] },
  { name: 'cut inside its silence, and cut again after it', edit: (f) => { const [a, rest] = splitClip(clip(f, 'v1', 0, 100), 9)!; return [a, ...splitClip({ ...rest, id: 'rest' }, 47)!.map((c, i) => ({ ...c, id: `c${i}` })), song(10, 80)] } },
  { name: 'detached, on a sound track, from inside its silence', edit: (f) => [clip('picture.mp4', 'v1', 0, 90), clip(f, 'a2', 10, 70, 8), song(0, 90)] },
  { name: 'at half as fast again, faded, with a line on its volume', edit: (f) => [clip(f, 'v1', 0, 80, 0, { speed: 1.5, fadeIn: 30, fadeOut: 12, keyframes: line }), song(0, 80)] },
  { name: 'with another voice, crossfaded into the next clip', edit: (f) => [clip(f, 'v1', 0, 60, 0, { voice: { id: 'deep' } }), clip('written.mov', 'v1', 45, 50, 60)] },
  { name: 'in a marked range that begins before the sound does', edit: (f) => [clip(f, 'v1', 0, 100)], request: { range: { start: 6, end: 80 } } },
  { name: 'in a marked range, on the project’s loudness, beside a song', edit: (f) => [clip(f, 'v1', 0, 100), song(0, 100)], request: { range: { start: 6, end: 80 }, mixGain: 3 } },
  { name: 'under speech that a song steps back for', edit: (f) => [clip(f, 'v1', 0, 90), song(0, 90)], tracks: { a1: { duck: true } } }
]

describe('a film whose sound begins half a second after its picture sounds as if that silence were in its file', () => {
  it.each(EDITS)('$name', async ({ name, edit, tracks, request }) => {
    const loud = request?.mixGain === undefined ? {} : { loudness: -14 }
    const each = async (film: string): Promise<[Float32Array, Float32Array]> => {
      const p = project(edit(film), tracks)
      return exported({ ...p, settings: { ...p.settings, ...loud } }, `${EDITS.findIndex((e) => e.name === name)}-${film.slice(0, -4)}`, request)
    }
    const [a, b] = await Promise.all([each('late.mov'), each('written.mov')])
    for (const side of [0, 1]) {
      expect(a[side].length, 'as long').toBe(b[side].length)
      if (db(b[side]) > -90) expect(apart(a[side], b[side]), `side ${side}`).toBeLessThan(-90)
      else expect(db(a[side])).toBeLessThan(-90)
    }
    expect(db(b[0]), 'the film is heard').toBeGreaterThan(-40)
  }, 300_000)

  it('and it is where the timeline has it, and so is what comes after it', async () => {
    const [heard, songHeard] = await exported(project([clip('late.mov', 'v1', 0, 60), song(75, 45)]), 'placed')
    const [left, right] = await Promise.all([wav('left.wav', 0), wav('right.wav', 1)])
    const begins = LATE * RATE
    expect(db(heard, 0, begins)).toBeLessThan(-150)
    expect(apart(heard, left, begins, at(60), -begins)).toBeLessThan(-90)
    expect(db(songHeard, 0, at(75))).toBeLessThan(-150)
    expect(apart(songHeard, right, at(75), at(120), at(20 - 75))).toBeLessThan(-90)
  }, 300_000)

  it('is measured as it is exported', async () => {
    // The run that hears the mix to set its loudness reads the same lines: it must hear the same mix.
    const readings = await Promise.all(['late.mov', 'written.mov'].map(async (film) => {
      const p = project([clip(film, 'v1', 0, 60, 12), song(20, 60)])
      const { measure } = buildRenderPlan({ project: { ...p, settings: { ...p.settings, loudness: -14 } }, outputPath: file('unused.mov'), mixGain: null, range: { start: 1, end: 75 } })
      const { stderr } = await run(FFMPEG, measure!, { ...WAIT, maxBuffer: 1 << 25 })
      const summary = String(stderr).slice(String(stderr).lastIndexOf('Summary:'))
      return [/I:\s+(\S+) LUFS/.exec(summary)![1], /Peak:\s+(\S+) dBFS/.exec(summary)![1]]
    }))
    expect(Number(readings[0][0])).toBeGreaterThan(-60)
    expect(readings[0]).toEqual(readings[1])
  }, 300_000)
})

describe('a sound with a clock of its own', () => {
  it('keeps its place after a second that is missing from the middle of it', async () => {
    const [a, b] = await Promise.all(['hole.mkv', 'whole.mkv'].map((film) => exported(project([clip(film, 'v1', 0, 200), song(0, 200)]), film.slice(0, -4))))
    expect(db(a[0], 3 * RATE + 100, 4 * RATE - 100), 'the hole is silent').toBeLessThan(-150)
    expect(db(a[0], 5 * RATE, 6 * RATE)).toBeGreaterThan(-40)
    expect(apart(a[0], b[0])).toBeLessThan(-90)
  }, 300_000)

  it.each<[string, (film: string) => Clip[]]>([
    ['alone', (f) => [clip(f, 'v1', 0, 200)]],
    ['beside a song that is first', (f) => [clip('picture.mp4', 'v1', 0, 200), song(0, 200), clip(f, 'a2', 0, 200)]]
  ])('stays with its picture when a recorder dropped short pieces of it: %s', async (name, edit) => {
    // Left alone they closed up, one after another, until the sound was a tenth of a second ahead.
    const [a, b] = await Promise.all(['dropped.mkv', 'filled.mkv'].map((film) => exported(project(edit(film)), `${film.slice(0, -4)}-${name.slice(0, 5)}`, {}, true)))
    expect(apart(a[0], b[0])).toBeLessThan(-90)
    const left = await wav('left.wav', 0)
    for (const hole of HOLES) {
      // Its clock is in whole milliseconds.
      expect(Math.abs(late(a[0], left, Math.round((hole + 0.3) * RATE))), `after the hole at ${hole} s`).toBeLessThanOrEqual(RATE / 1000)
    }
  }, 300_000)

  it('meets itself at a cut: an Opus file was 7 ms early up to its first one', async () => {
    const whole = clip('opus.webm', 'a1', 0, 150)
    const picture = clip('picture.mp4', 'v1', 0, 150)
    // Beside another sound, that puts it where its samples are counted to.
    const beside = clip('left.wav', 'a2', 0, 150)
    const [[, x], [, y]] = await Promise.all([
      exported(project([picture, whole, beside]), 'opus-whole'),
      exported(project([picture, ...splitClip(whole, 47)!.map((c, i) => ({ ...c, id: `o${i}` })), beside]), 'opus-split')
    ])
    expect(late(y, x, at(20))).toBe(0)
    // Its clock is in whole milliseconds, and the two sides are read from two places in it. It was 336 samples.
    expect(Math.abs(late(y, x, at(47) + 4800)), 'after the cut').toBeLessThanOrEqual(RATE / 500)
  }, 300_000)

  it.each(['short.mov', 'short.wav'])('with nothing in the clip, takes nothing from the others: %s', async (over) => {
    // The sound is over before this piece of it, and it is the first in the mix: the song was gone from an uncoded file, and 21 ms late in the app's own.
    const film = over === 'short.mov'
    const past = clip(over, film ? 'v1' : 'a1', 0, 40, 120)
    const clips = [past, clip('picture.mp4', 'v1', film ? 40 : 0, film ? 60 : 100), { ...song(0, 100), trackId: 'a2' }]
    const alone = [{ ...past, muted: true }, ...clips.slice(1)]
    for (const [duck, coded] of [[false, false], [true, false], [false, true]]) {
      const name = `past-${film}-${duck}-${coded}`
      const [[, x], [, y]] = await Promise.all([exported(project(clips, { a2: { duck } }), name, {}, coded), exported(project(alone), `${name}-muted`, {}, coded)])
      expect(db(y)).toBeGreaterThan(-40)
      expect(apart(x, y), name).toBeLessThan(-90)
    }
  }, 300_000)
})

/** An export's pictures, one hash a frame. */
async function pictures(args: string[], graph: string): Promise<string[]> {
  const { stdout } = await run(FFMPEG, [...args.slice(0, args.indexOf('-filter_complex') + 1), graph, '-map', '[vout]', '-t', args[args.lastIndexOf('-t') + 1], '-f', 'framemd5', 'pipe:1', '-map', '[aout]', '-t', '0.1', '-f', 'null', '-'], { ...WAIT, maxBuffer: 1 << 25 })
  return stdout.split('\n').filter((l) => l !== '' && !l.startsWith('#'))
}

describe('a sound that changes part way, two MP3s joined', () => {
  it('is heard whole, and so is what comes after it', async () => {
    // At the change ffmpeg built the graph again: the rest of the file went, and the voice after it was silent.
    const p = project([clip('picture.mp4', 'v1', 0, 220), clip('joined.mp3', 'a1', 0, 180), clip('right.wav', 'a2', 130, 80, 20)])
    const out = file('joined.mp4')
    await startRender({ project: p, outputPath: out, tempDir: join(dir, 'tmp') }, () => undefined).promise
    const [heard, voice] = await sound(out)
    const [left, right] = await Promise.all([wav('left.wav', 0), wav('right.wav', 1)])
    // Two encoders' run-ins of some 25 ms stand in the file, before each of its halves: where it sounds is asked of the file by itself.
    const [alone] = await sound(file('joined.mp3'), false)
    for (const second of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]) {
      const from = second * RATE
      expect(late(heard, alone, from), `${second} s into the joined file`).toBe(0)
      expect(Math.abs(late(heard, left, from)), `${second} s, of what was joined`).toBeLessThan(0.06 * RATE)
      expect(Math.abs(db(heard, from, from + RATE / 4) - db(alone, from, from + RATE / 4)), `as loud, ${second} s`).toBeLessThan(1)
    }
    for (const frame of [135, 160, 200]) expect(late(voice.subarray(at(130 - 20)), right, at(frame - 130 + 20)), `the voice, at frame ${frame}`).toBe(0)
  }, 300_000)
})

describe('a film cut on its own key frame', () => {
  it.each(['aac.mp4', 'mp3.mp4', 'mp3.mkv', 'opus.mkv'])('starts with its sound whole: %s', async (film) => {
    const [[whole], [cut]] = await Promise.all([
      exported(project([clip(film, 'v1', 0, 200)]), `${film}-whole`),
      exported(project([clip(film, 'v1', 0, 90, 90), clip('picture.mp4', 'v1', 90, 30)]), `${film}-cut`)
    ])
    // An MKV's clock is in whole milliseconds, and the two are read from two places in it.
    const shift = at(90) + late(whole.subarray(at(90)), cut, 24_000)
    expect(Math.abs(shift - at(90))).toBeLessThanOrEqual(film.endsWith('.mkv') ? RATE / 1000 : 0)
    // The first 12 to 60 ms were soft or silent, in pieces of 2.5.
    for (let ms = 0; ms < 80; ms += 2.5) {
      const from = (ms * RATE) / 1000
      expect(apart(cut, whole, from, from + 120, shift), `${ms} ms after the cut`).toBeLessThan(-60)
    }
    // The file is read past the clip's end (plan.ts `openFilm`), and is not heard there.
    expect(cut.subarray(at(90)).some((v) => Math.abs(v) > 1e-6), 'a sound after the clip').toBe(false)
  }, 300_000)

  /*
   * Its input is opened a tenth of a second early for that, and its picture is
   * not to know: here is the same edit with the film opened at the cut, as it
   * was. In places where the two clocks round apart, where the last frame is
   * one that only a later look reaches, and where the cut is half a tick of a
   * clock as coarse as an AVI's, which counts in its frames. Held steady, which
   * looks from each frame to the one before it: the first has none. And in a
   * film of one picture a second, cut just past one: the next is after the
   * clip's end, and slowed, with none at all, ffmpeg crashed.
   */
  it.each<[string, number, number, number, Partial<Clip>?]>([
    ['cinema.mp4', 30, 3, 1], ['cinema.mp4', 30, 47, 1], ['cinema.mp4', 30, 90, 1.5], ['cinema.mp4', 25, 1, 1], ['cinema.mp4', 25, 6, 0.5], ['cinema.mp4', 25, 31, 2],
    ['cinema.mp4', 24, 24, 1], ['cinema.mp4', 60, 1, 1], ['cinema.mp4', 60, 11, 2], ['cinema.mp4', 60, 131, 1], ['hand.mp4', 30, 100, 1, { steady: true }], ['mp3.mkv', 30, 91, 1],
    ['camera.avi', 60, 138, 1], ['camera.avi', 60, 150, 1], ['camera.avi', 24, 60, 2], ['camera.avi', 30, 69, 1], ['slides.mp4', 30, 61, 1], ['slides.mp4', 30, 61, 0.5]
  ])('has the pictures it had: %s at %i fps from frame %i, at %f times its speed', async (film, fps, inPoint, speed, over) => {
    const p = project([clip(film, 'v1', 0, Math.round(fps * 0.7), inPoint, { speed, ...over })])
    const { args } = buildRenderPlan({ project: { ...p, settings: { ...p.settings, fps } }, outputPath: 'unused.mp4' })
    const graph = args[args.indexOf('-filter_complex') + 1]
    const head = /(?:scale,)?setpts=PTS-floor\(([\d.]+)[^,]*,trim=start=0:duration=([\d.]+),/.exec(graph)!
    const input = args.indexOf('-i')
    // A cut within a tenth of a second of the film's start is opened at that start, with no seek.
    expect(args.slice(5, input).includes('-ss')).toBe(inPoint / fps > 0.1)
    const atTheCut = [...args.slice(0, 5), '-ss', head[1], '-t', head[2], ...args.slice(input)]
    const [early, was] = await Promise.all([pictures(args, graph), pictures(atTheCut, graph.replace(head[0], ''))])
    expect(was).toHaveLength(Math.round(fps * 0.7))
    if (film !== 'slides.mp4') expect(new Set(was.map((l) => l.split(',').at(-1))).size, 'pictures that differ').toBeGreaterThan(5)
    expect(early).toEqual(was)
  }, 120_000)

  it('has the pictures of the film when its groups of pictures are open', async () => {
    // Opened at the cut, five frames ahead of the key frame, it began on the key frame: five frames early for its whole length.
    const of = async (inPoint: number, duration: number): Promise<string[]> => {
      const { args } = buildRenderPlan({ project: project([clip('open.mp4', 'v1', 0, duration, inPoint)]), outputPath: 'unused.mp4' })
      return (await pictures(args, args[args.indexOf('-filter_complex') + 1])).map((l) => l.split(',').at(-1)!)
    }
    const whole = await of(0, 100)
    expect(new Set(whole).size).toBe(100)
    for (const inPoint of [54, 55, 56, 57, 60]) expect(await of(inPoint, 20), `from frame ${inPoint}`).toEqual(whole.slice(inPoint, inPoint + 20))
  }, 120_000)
})

describe('a recording of a window whose size changes', () => {
  /*
   * ffmpeg built the whole graph again at the change. The picture went black
   * or came two frames late, and four seconds of silence were written a second
   * time into no time at all: right by the file's clock, and by its count of
   * samples everything after it four seconds late.
   *
   * `-reinit_filter` is in the 2018 build's options; whether that build heeds
   * it could not be read here. So it is asked: a graph that is built again
   * counts its frames from 0 again.
   */
  const heeded = async (): Promise<boolean> => {
    const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-reinit_filter:v', '0', '-i', file('window-larger.mkv'), '-an', '-vf', "scale,select='eq(n,0)'", '-vsync', '0', '-f', 'framemd5', 'pipe:1'], WAIT)
    const frames = String(stdout).split('\n').filter((l) => l !== '' && !l.startsWith('#')).length
    expect([1, 2]).toContain(frames)
    return frames === 1
  }

  it('is held to one graph by this build of ffmpeg, or the export is as it was', async () => {
    const kept = await heeded()
    if (process.platform === 'darwin') expect(kept).toBe(true)
    else if (!kept) ciNotice('lateSound.int: -reinit_filter', 'this build of ffmpeg builds the graph again whatever -reinit_filter says: a browser recording whose window changes size is exported as it was before, its picture lost or late from there. The six cases of it are not run.')
  })

  it.each<[string, string, Partial<Clip>]>([
    ['larger', 'as it is', {}],
    ['larger', 'cropped', { crop: { x: 20, y: 10, width: 120, height: 100 } }],
    ['larger', 'held steady', { steady: true }],
    // Without the size held, this one ended ffmpeg.
    ['larger', 'slowed smoothly', { speed: 0.5, smoothSlow: true }],
    ['taller', 'as it is', {}],
    ['taller', 'cropped', { crop: { x: 20, y: 10, width: 120, height: 100 } }]
  ])('made %s, %s: keeps its picture and its sound', async (size, _name, over) => {
    if (!(await heeded())) return
    const speed = over.speed ?? 1
    // From frame 45, so that the change comes 75 frames of the film in.
    const name = `window-${size}-${Object.keys(over).join('-')}`
    const p = project([clip(`window-${size}.mkv`, 'v1', 0, 150 / speed, 45, over)])
    const [left] = await exported(p, name, {}, true)
    // As the frames come out of the file, on its middle: white on the film's frames 60, 90 and so on.
    const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', file(`${name}.mp4`), '-vf', 'crop=40:30,scale=1:1:flags=area,format=gray', '-f', 'rawvideo', 'pipe:1'], { ...WAIT, encoding: 'buffer', maxBuffer: 1 << 25 })
    const light = [...(stdout as unknown as Buffer)]
    expect(light).toHaveLength(150 / speed)
    for (const frame of [60, 90, 120, 150, 180]) {
      const on = (frame + 1 - 45) / speed
      expect(light[on], `the film's frame ${frame + 1}`).toBeGreaterThan(150)
      expect(light[on + 10 / speed], `the film's frame ${frame + 11}`).toBeLessThan(80)
    }
    const [counted] = await sound(file(`${name}.mp4`), false)
    expect(Math.abs(counted.length - left.length), 'as long by its count of samples as by its clock').toBeLessThan(RATE / 50)
    if (speed === 1) expect(Math.abs(late(left, (await wav('left.wav', 0)).subarray(at(45)), at(120))), 'the sound after the change').toBeLessThanOrEqual(RATE / 1000)
  }, 300_000)
})
