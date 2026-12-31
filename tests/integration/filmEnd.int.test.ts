import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildRenderPlan } from '@shared/render/plan'
import { exportParts, type Computer } from '@shared/render/parts'
import { GLOW, SHADOW } from '@shared/render/shadow'
import { emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { probeFilmEnd } from '../../src/main/ffmpeg/probe'
import { filmEnds } from '../../src/main/render/filmFacts'
import { startRender, type RenderOptions } from '../../src/main/render/renderJob'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * Behind its film's last picture a clip goes on with that picture, to its cut.
 *
 * A file is as long as its longest stream, which is often the sound, and the
 * last picture of a recorded screen stays for seconds. Such a clip was black
 * from there on, and one that lay behind it altogether ended the whole export
 * when it was slowed or held.
 *
 * What is right is made here: a twin of each film whose last picture really
 * does go on. Every picture has its own grey and runs lighter to the right, so
 * a frame says which picture it is and where it stands. The sound is silent but
 * for a beep.
 */

const W = 96
const H = 64
const FPS = 30
/** The films have so many pictures, 30 a second, and 3 s of sound. */
const PICTURES = 45
const BEEP = 2.2
const grey = (picture: number): number => 40 + 4 * picture
let dir = ''
const at = (name: string): string => join(dir, name)
const notes: string[] = []

const film = (file: string, seconds = 3): MediaAsset => ({
  id: file, path: at(file), name: file, kind: 'video', durationFrames: seconds * FPS, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: true, size: 1
})
/** The last is an MPEG-TS, as a `.ts` is, under a name the type check does not read. */
const KINDS = ['long.mp4', 'long.mov', 'long.mkv', 'long.avi', 'long.mpg']
/** An MPEG-TS begins with the 21 ms its sound's encoder puts in front, and the pictures come so much later. */
const LATE = (file: string): number => (file.endsWith('.mpg') ? 1024 / 48000 : 0)
const OTHERS: [string, number][] = [['keyed.mpg', 3], ['latesound.mpg', 3], ['latepicture.mpg', 3], ['spiky.webm', 5], ['ragged.webm', 5], ['twin.mp4', 3], ['still.mp4', 6], ['one.mp4', 3], ['one.mkv', 3], ['onekey.mpg', 3], ['open10-36.mp4', 6], ['open10-47.mp4', 6], ['open15-36.mp4', 6], ['open15-47.mp4', 6], ['trimmed.mp4', 3], ['browser.webm', 4], ['base.mp4', 3]]
const clip = (assetId: string, inPoint: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id: `${assetId}-${inPoint}`, assetId, trackId: 'v1', start: 0, duration, inPoint, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
/** The clips one after another (one with a transition over the end of the one before), and a clip behind the last, so that every one of them is cut away from. */
const project = (clips: Clip[]): Project => {
  const empty = emptyProject()
  let start = 0
  const laid = [...clips, clip('base.mp4', 0, 6)].map((c, i) => {
    const placed = { ...c, id: `c${i}`, start: start - (c.transitionIn?.durationFrames ?? 0) }
    start = placed.start + c.duration
    return placed
  })
  return {
    ...empty, settings: { ...empty.settings, width: W, height: H, fps: FPS },
    tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
    assets: [...KINDS.map((file) => film(file)), ...OTHERS.map(([file, seconds]) => film(file, seconds))], captions: { ...empty.captions, enabled: false }, clips: laid
  }
}
const bytes = async (args: string[]): Promise<Buffer> => (await run(FFMPEG, ['-v', 'error', ...args], { encoding: 'buffer', maxBuffer: 1 << 28 } as never)).stdout as unknown as Buffer

let made = 0
/** Exported by the app's own job: every frame, and the sound. */
async function exported(edit: Project, more: Partial<RenderOptions> = {}): Promise<{ frames: Buffer[]; sound: Float32Array }> {
  const out = at(`out-${made++}.mp4`)
  await startRender({ project: edit, outputPath: out, tempDir: at('tmp'), steadyDir: at('steady'), ...more }, () => undefined).promise
  const frames = cut(await bytes(['-i', out, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']))
  const heard = await bytes(['-i', out, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'])
  expect(frames.length).toBe(projectDuration(edit))
  return { frames, sound: new Float32Array(heard.buffer.slice(heard.byteOffset, heard.byteOffset + heard.length)) }
}
const cut = (all: Buffer): Buffer[] => Array.from({ length: all.length / (W * H) }, (_, i) => all.subarray(i * W * H, (i + 1) * W * H))
/** Every frame of the plan's picture, before it is encoded: of the whole edit, or of one part. */
async function drawn(edit: Project, range?: { start: number; end: number }, graphOf = (graph: string): string => graph): Promise<Buffer[]> {
  const { args } = buildRenderPlan({ project: edit, outputPath: at('never.mp4'), filmEnds: await filmEnds(edit, range), only: 'picture', ...(range ? { range } : {}) })
  const graph = args.indexOf('-filter_complex') + 1
  args[graph] = graphOf(args[graph])
  return cut(await bytes([...args.slice(args[0] === '-y' ? 1 : 0, args.indexOf('-map')), '-map', '[vout]', '-t', args[args.lastIndexOf('-t') + 1], '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']))
}
/** Which picture each frame shows in its middle; -1 for none of them. */
const shown = (frames: Buffer[]): number[] =>
  frames.map((frame) => {
    const middle = frame[W * (H / 2) + W / 2]
    return middle < grey(0) - 3 ? -1 : Math.round((middle - grey(0)) / 4)
  })
/** How far two frames are apart, over the whole of them, in greys. */
const apart = (a: Buffer, b: Buffer): number => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length
/** When the beep is first heard, in seconds. */
const beepAt = (sound: Float32Array): number => sound.findIndex((sample) => Math.abs(sample) > 0.1) / 48000
/** One clip after another in the place of `film`, against the same edit of the twin: the frames that are not the same, and by how much. */
async function likeTheTwin(name: string, clips: Clip[], of = 'long.mp4', graphOf?: (graph: string) => string): Promise<void> {
  const twin = clips.map((c) => (c.assetId === of ? { ...c, assetId: 'twin.mp4' } : c))
  const [is, should] = [await drawn(project(clips), undefined, graphOf), await drawn(project(twin), undefined, graphOf)]
  expect(is.length).toBe(should.length)
  const off = is.map((frame, i) => apart(frame, should[i]))
  const wrong = off.flatMap((by, i) => (by > 1.6 ? [`${i}: ${by.toFixed(1)}`] : []))
  notes.push(`${name}: furthest from the twin ${Math.max(...off).toFixed(2)} greys`)
  expect(wrong, name).toEqual([])
}

beforeAll(async () => {
  dir = await outputDir('film-end')
  const pictures = (n: number, more = ''): string[] => ['-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=${n / 30},format=gray,geq=lum='28+4*min(N,${PICTURES - 1})+X/4',format=yuv420p${more}`]
  const beep = (seconds: number): string[] => ['-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*1000*t)*between(t,${BEEP},${BEEP + 0.1})':s=48000:d=${seconds}`]
  const coded = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '4', '-g', '12', '-pix_fmt', 'yuv420p']
  const make = (...args: string[]): Promise<unknown> => run(FFMPEG, ['-v', 'error', '-y', ...args])
  for (const file of KINDS) {
    const old = file.endsWith('avi')
    await make(...pictures(PICTURES), ...beep(3), ...(old ? ['-c:v', 'mpeg4', '-q:v', '2', '-g', '12'] : coded), '-c:a', /avi|mkv/.test(file) ? 'pcm_s16le' : 'aac', ...(file.endsWith('mpg') ? ['-f', 'mpegts'] : []), at(file))
  }
  // The same film, its last picture there to the end of the sound; and one for the clip behind them all.
  await make(...pictures(90), ...beep(3), ...coded, '-c:a', 'aac', at('twin.mp4'))
  await make(...pictures(90), ...beep(3), ...coded, '-c:a', 'aac', at('base.mp4'))
  // A recorded screen: its last picture comes at 1.4 s, and the sound goes on to 6 s.
  await make(...pictures(PICTURES, ",select='lt(n,30)+eq(n,42)'"), ...beep(6), '-vsync', 'vfr', ...coded, '-c:a', 'aac', at('still.mp4'))
  // The same as a browser records it: a file that says neither its length nor how long a picture stays.
  await make(...pictures(PICTURES, ",select='lt(n,30)+eq(n,42)'"), ...beep(4), '-vsync', 'vfr', '-c:v', 'libvpx', '-b:v', '2M', '-c:a', 'libopus', '-f', 'webm', '-live', '1', at('browser.webm'))
  // A song with its cover as a film.
  for (const file of ['one.mp4', 'one.mkv']) await make(...pictures(1), ...beep(3), ...coded, '-c:a', file.endsWith('mkv') ? 'pcm_s16le' : 'aac', at(file))
  // One key frame, and pictures that lean on later ones.
  await make(...pictures(PICTURES), ...beep(3), '-c:v', 'libx264', '-crf', '4', '-g', '250', '-bf', '3', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'mpegts', at('onekey.mpg'))
  // Its last picture is a key frame. And two whose streams do not begin together.
  await make(...pictures(37), ...beep(3), ...coded, '-c:a', 'aac', '-f', 'mpegts', at('keyed.mpg'))
  await make(...pictures(PICTURES), '-itsoffset', '0.4', ...beep(3), ...coded, '-c:a', 'aac', '-f', 'mpegts', at('latesound.mpg'))
  await make('-itsoffset', '0.4', ...pictures(PICTURES), ...beep(3), ...coded, '-c:a', 'aac', '-f', 'mpegts', at('latepicture.mpg'))
  // As a browser records, in thousandths of a second, with pictures enough for a freeze in the middle.
  await make(...pictures(90), ...beep(5), '-c:v', 'libvpx', '-b:v', '2M', '-c:a', 'libopus', '-f', 'webm', '-live', '1', at('spiky.webm'))
  // And with its pictures at no steady rate: ffmpeg takes it for a thousand a second.
  await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=1.5,format=gray,geq=lum='28+4*N+X/4',settb=1/1000,setpts='floor(N*33.333+6*sin(N*1.7))',format=yuv420p`, ...beep(5), '-vsync', 'passthrough', '-c:v', 'libvpx', '-b:v', '2M', '-c:a', 'libopus', '-f', 'webm', '-live', '1', at('ragged.webm'))
  // Groups of pictures that lean on the one before, few a second: opened a tenth of a second before their end, the decoder hands on none.
  for (const rate of [10, 15]) for (const n of [36, 47]) await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${rate}:d=${n / rate},format=gray,geq=lum='28+4*N+X/4',format=yuv420p`, ...beep(6), '-c:v', 'libx264', '-preset', 'fast', '-crf', '4', '-bf', '3', '-x264-params', 'open-gop=1:keyint=12:b-adapt=0:b-pyramid=normal', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(`open${rate}-${n}.mp4`))
  // Trimmed without being coded again, as a phone does it: the pictures after 1 s are in the file, and its edit list leaves them out.
  const whole = readFileSync(at('long.mp4'))
  const list = whole.indexOf('elst')
  expect(whole.readUInt32BE(list + 8)).toBe(1)
  whole.writeUInt32BE(1000, list + 12)
  writeFileSync(at('trimmed.mp4'), whole)
}, 120_000)

/** What a clip can be, and how long it is to be then. */
const WAYS: [string, Partial<Clip>][] = [
  ['plain', {}], ['slowed', { speed: 0.5 }], ['twice as fast', { speed: 2 }], ['1.7 times as fast', { speed: 1.7 }],
  ['on a slowing ramp', { ramp: { from: 1, to: 0.5 } }], ['on a quickening ramp', { ramp: { from: 1, to: 2 } }], ['held', { hold: true }],
  ['small, with a shadow', { shadow: SHADOW, transform: { x: 0, y: 0, scale: 0.7, rotation: 0, opacity: 1 } }],
  ['small, with a glow', { shadow: { ...GLOW, color: '#ffffff' }, transform: { x: 0, y: 0, scale: 0.6, rotation: 0, opacity: 1 } }],
  ['turned', { transform: { x: 0, y: 0, scale: 1, rotation: 10, opacity: 1 } }],
  ['on the move', { motion: { kind: 'kenburns', direction: 'in', amount: 0.3 } }],
  ['fading out by keys', { keyframes: { opacity: [{ frame: 5, value: 1 }, { frame: 35, value: 0 }] } as Clip['keyframes'] }],
  ['growing by keys', { keyframes: { zoom: [{ frame: 0, value: 1 }, { frame: 39, value: 2 }] } as Clip['keyframes'] }],
  ['turning by keys', { keyframes: { rotation: [{ frame: 0, value: 0 }, { frame: 39, value: 40 }] } as Clip['keyframes'] }],
  ['dissolving in', { transitionIn: { id: 'dissolve', durationFrames: 20 } }],
  ['sliding in', { transitionIn: { id: 'slide-left', durationFrames: 20 } }],
  ['zooming in', { transitionIn: { id: 'zoom-in', durationFrames: 20 } }]
]

describe('a clip that runs on behind its film’s last picture is what it is when that one goes on', () => {
  // 24 has 21 pictures left, 43 two, 44 the last one, and at 60 there is none.
  it.each(WAYS)('%s', async (name, more) => {
    await likeTheTwin(name, [clip('base.mp4', 0, 24), ...[24, 40, 43, 44, 60].map((inPoint) => clip('long.mp4', inPoint, 40, more))])
  })

  it('smoothed: a picture on every frame, and the last one from where it comes', async () => {
    const clips = [24, 40, 43, 44, 60].map((inPoint) => clip('long.mp4', inPoint, 40, { speed: 0.5, smoothSlow: true }))
    const seen = shown(await drawn(project(clips)))
    clips.forEach(({ inPoint }, i) => {
      const own = seen.slice(i * 40, i * 40 + 40)
      notes.push(`smoothed from ${inPoint}: ${own.join(' ')}`)
      expect(Math.min(...own), `from ${inPoint}`).toBeGreaterThanOrEqual(Math.min(inPoint, 43))
      if (inPoint > 24) expect(own.at(-1)).toBe(PICTURES - 1)
    })
  })

  it('steadied, by the app’s own job', async () => {
    const clips = [24, 60].map((inPoint) => clip('long.mp4', inPoint, 30, { steady: true }))
    const seen = shown((await exported(project(clips))).frames).slice(0, 60)
    notes.push(`steadied: ${seen.join(' ')}`)
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(23)
    expect(new Set(seen.slice(30))).toEqual(new Set([PICTURES - 1]))
  })

  it('where the end of a stream is not re-timed (the 2018 build)', async () => {
    // As in partBorders.int.test.ts: that build's `setpts` leaves a stream's end where it was before it.
    const as2018 = (graph: string): string =>
      graph.replace(/setpts=('[^']*'|[^,;[]*)/g, (all, e: string) => (e === 'PTS-STARTPTS' ? all : `setpts='if(isnan(POS),PTS,${e.startsWith("'") ? e.slice(1, -1) : e})'`))
    // Not the two that zoom: a zoomed picture is a new one, which has no POS either, and the stand-in takes it for an end.
    for (const [name, more] of WAYS.filter(([, { motion, keyframes }]) => !motion && !keyframes?.zoom)) await likeTheTwin(`2018, ${name}`, [clip('base.mp4', 0, 24), ...[24, 43, 60].map((inPoint) => clip('long.mp4', inPoint, 40, more))], 'long.mp4', as2018)
    // Smoothed, that build's last few frames are not made at all, wherever in the film the clip is.
    const smooth = shown(await drawn(project([clip('twin.mp4', 5, 40, { speed: 0.5, smoothSlow: true })]), undefined, as2018)).slice(0, 40)
    expect(Math.min(...smooth), smooth.join(' ')).toBeGreaterThanOrEqual(5)
  })
})

describe('every kind of file', () => {
  it.each(KINDS)('%s: the pictures to its cut, and its own sound behind them', async (file) => {
    // From 2 s: the beep is a fifth of a second into it.
    const { frames } = await exported(project([clip(file, 24, 40), clip(file, 44, 20), clip(file, 60, 20, { muted: true })]))
    const seen = shown(frames)
    const late = LATE(file) > 0 ? 1 : 0
    notes.push(`${file}: ${seen.slice(0, 80).join(' ')}`)
    expect(seen.slice(0, 40).every((picture, k) => Math.min(24 + k, PICTURES - 1) - picture <= late && picture <= 24 + k), seen.join(' ')).toBe(true)
    expect(seen.slice(41, 80).every((picture) => picture === PICTURES - 1), seen.join(' ')).toBe(true)
    const { sound } = await exported(project([clip(file, 60, 20)]))
    expect(Math.abs(beepAt(sound) - (BEEP - 2)), `the beep came at ${beepAt(sound)} s`).toBeLessThan(LATE(file) + 0.002)
  })

  it('a recorded screen, whose last picture is on for seconds: at any speed, and as a browser records it', async () => {
    for (const file of ['still.mp4', 'browser.webm']) {
      const seen = shown(await drawn(project([clip(file, 60, 15), clip(file, 100, 15, { speed: 0.5 }), clip(file, 45, 15, { speed: 2 }), clip(file, 60, 15, { hold: true }), clip(file, 24, 30, { speed: 2 })])))
      notes.push(`${file}: ${seen.slice(0, 90).join(' ')}`)
      expect(seen.slice(0, 60).every((picture) => Math.abs(picture - 42) <= 1), `${file}: ${seen.join(' ')}`).toBe(true)
      // From 24 at twice the speed: 42 is on from the ninth frame.
      expect(seen.slice(70, 90).every((picture) => Math.abs(picture - 42) <= 1), `${file}: ${seen.join(' ')}`).toBe(true)
    }
  })

  it('a film of one picture, with its sound to the end', async () => {
    for (const file of ['one.mp4', 'one.mkv']) {
      const { frames, sound } = await exported(project([clip(file, 0, 90)]))
      expect(new Set(shown(frames).slice(0, 90)), file).toEqual(new Set([0]))
      expect(Math.abs(beepAt(sound) - BEEP), `${file}: the beep came at ${beepAt(sound)} s`).toBeLessThan(0.002)
    }
  })

  it('a film with no index, cut after its last key frame, or with one key frame', async () => {
    const seen = shown((await exported(project([clip('long.mpg', 38, 14), clip('long.mpg', 40, 14, { speed: 0.5 }), clip('onekey.mpg', 20, 30), clip('onekey.mpg', 60, 10), clip('onekey.mpg', 60, 10, { speed: 0.5 })]))).frames)
    notes.push(`no index: ${seen.slice(0, 78).join(' ')}`)
    const should = [...Array.from({ length: 14 }, (_, k) => 38 + k), ...Array.from({ length: 14 }, (_, k) => 40 + Math.floor(k / 2)), ...Array.from({ length: 30 }, (_, k) => 20 + k), ...Array(20).fill(44)]
    expect(seen.slice(0, 78).every((picture, k) => Math.abs(picture - Math.min(should[k], PICTURES - 1)) <= 1), seen.join(' ')).toBe(true)
  })

  it('a film with no index whose last picture is a key frame', async () => {
    const seen = shown((await exported(project([clip('keyed.mpg', 30, 20), clip('keyed.mpg', 60, 10), clip('keyed.mpg', 60, 10, { speed: 0.5 })]))).frames).slice(0, 40)
    notes.push(`the last a key frame: ${seen.join(' ')}`)
    expect(seen.every((picture, k) => Math.abs(picture - Math.min(k < 20 ? 30 + k : 36, 36)) <= 1), seen.join(' ')).toBe(true)
  })

  it('a film with no index whose streams do not begin together, from its first frame: as far apart as in the file', async () => {
    // Of such a file ffmpeg counts from the first stream that is read, so each of the two inputs has to be told of the other.
    for (const [file, beep, first] of [['latesound.mpg', BEEP + 0.4, 0], ['latepicture.mpg', BEEP, 12]] as const) {
      const { frames, sound } = await exported(project([clip(file, 0, 88)]))
      const seen = shown(frames).slice(0, 88)
      notes.push(`${file}: the beep at ${beepAt(sound).toFixed(4)} s, ${seen.join(' ')}`)
      // Before its first picture there is none.
      expect(seen.every((picture, k) => Math.abs(picture - Math.max(-1, Math.min(k - first, PICTURES - 1))) <= 1), `${file}: ${seen.join(' ')}`).toBe(true)
      expect(Math.abs(beepAt(sound) - beep), `${file}: the beep came at ${beepAt(sound)} s`).toBeLessThan(0.03)
    }
  })

  it('a browser’s recording of a thousand pictures a second, as ffmpeg takes it: no more of them than are shown', async () => {
    const { args } = buildRenderPlan({ project: project([clip('ragged.webm', 24, 100)]), outputPath: at('never.mp4'), filmEnds: { 'ragged.webm': (await probeFilmEnd(at('ragged.webm')))! }, only: 'picture' })
    const chain = args[args.indexOf('-filter_complex') + 1].split(';').find((f) => /^\[0:v\]/.test(f))!
    const upTo = chain.slice(chain.indexOf(']') + 1, chain.indexOf('trim=start=0:'))
    const counted = await run(FFMPEG, ['-v', 'error', ...args.slice(args.indexOf('-reinit_filter:v'), args.indexOf(at('ragged.webm')) + 1), '-an', '-vf', `${upTo}trim=start=0:duration=3.3`, '-vsync', 'passthrough', '-f', 'framemd5', '-'], { maxBuffer: 1 << 26 })
    const pictures = String(counted.stdout).split('\n').filter((line) => line && !line.startsWith('#')).length
    notes.push(`ragged.webm: ${pictures} pictures for 100 frames`)
    expect(pictures).toBeGreaterThan(100)
    expect(pictures).toBeLessThan(260)
    const seen = shown(await drawn(project([clip('ragged.webm', 24, 100)]))).slice(0, 100)
    expect(seen.every((picture, k) => Math.abs(picture - Math.min(24 + k, PICTURES - 1)) <= 1), seen.join(' ')).toBe(true)
  })

  it('a freeze as long as anybody likes, in the middle of a film and at its end', async () => {
    const seen = shown(await drawn(project([clip('spiky.webm', 40, 240, { hold: true }), clip('spiky.webm', 120, 240, { hold: true })]))).slice(0, 480)
    expect(seen.slice(0, 240).every((picture) => Math.abs(picture - 40) <= 1), seen.join(' ')).toBe(true)
    expect(seen.slice(240).every((picture) => Math.abs(picture - 44) <= 1), seen.join(' ')).toBe(true)
  })

  it('a clip sticker behind its film’s end keeps its cut-out', async () => {
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=1.5,format=gray,geq=lum='if(lt(X,${W / 2}),255,0)',format=yuv420p`, '-c:v', 'libx264', '-crf', '4', at('matte.mp4')])
    const p = project([clip('long.mp4', 24, 40), clip('long.mp4', 60, 20)])
    const edit = { ...p, assets: p.assets.map((asset) => (asset.id === 'long.mp4' ? { ...asset, matte: at('matte.mp4') } : asset)) }
    const frames = (await drawn(edit)).slice(0, 60)
    for (const [i, frame] of frames.entries()) {
      expect(frame[W * 32 + 20], `frame ${i}, where it is`).toBeGreaterThan(100)
      expect(frame[W * 32 + 80], `frame ${i}, where it is cut away`).toBeLessThan(25)
    }
  })

  it('open groups of pictures, where opened near the end none may come: one just before the last, and no failed export', async () => {
    for (const rate of [10, 15]) {
      for (const n of [36, 47]) {
        const [file, last] = [`open${rate}-${n}.mp4`, Math.round(((n - 1) / rate) * 30)]
        const seen = shown((await exported(project([clip(file, last, 10), clip(file, last + 20, 10), clip(file, last + 20, 10, { speed: 0.5 })]))).frames).slice(0, 30)
        notes.push(`${file}: ${seen.join(' ')}`)
        expect(seen.every((picture) => picture <= n - 1 && picture >= n - 5), `${file}: ${seen.join(' ')}`).toBe(true)
      }
    }
  })

  it('one trimmed without being coded again, whose file holds pictures it does not show', async () => {
    const seen = shown((await exported(project([clip('trimmed.mp4', 20, 24), clip('trimmed.mp4', 60, 15)]))).frames).slice(0, 39)
    notes.push(`trimmed: ${seen.join(' ')}`)
    expect(seen).toEqual([...Array.from({ length: 24 }, (_, k) => Math.min(20 + k, 29)), ...Array(15).fill(29)])
  })

  it('where its pictures end, by its packets', async () => {
    for (const file of KINDS) {
      const end = await probeFilmEnd(at(file), file.endsWith('mpg'))
      notes.push(`${file}: ${JSON.stringify(end)}`)
      expect(end!.last).toBeCloseTo((PICTURES - 1) / 30, 1)
      expect(end!.key === undefined).toBe(!file.endsWith('mpg'))
    }
    expect((await probeFilmEnd(at('still.mp4')))!.last).toBeCloseTo(1.4, 2)
    expect((await probeFilmEnd(at('trimmed.mp4')))!.last).toBeCloseTo(29 / 30, 2)
    expect((await probeFilmEnd(at('one.mp4')))!.last).toBe(0)
    // By the time it is decoded at, a little before it is shown; and in a film with one key frame it is that one, at the front.
    const { key } = (await probeFilmEnd(at('long.mpg'), true))!
    expect(key).toBeGreaterThan(24 / 30)
    expect(key).toBeLessThanOrEqual(36 / 30 + LATE('long.mpg'))
    expect((await probeFilmEnd(at('onekey.mpg'), true))!.key).toBeLessThan(0.05)
    // An old AVI has only the time its packets are decoded at.
    await run(FFMPEG, ['-v', 'error', '-y', '-i', at('long.mp4'), '-an', '-c:v', 'libx264', '-bf', '2', at('old.avi')])
    expect((await probeFilmEnd(at('old.avi')))!.last).toBeCloseTo((PICTURES - 1) / 30, 1)
  })
})

describe('an export in parts', () => {
  const clips = [clip('long.mp4', 10, 80), clip('long.mov', 60, 80), clip('still.mp4', 20, 150), clip('long.mkv', 24, 60, { speed: 0.5 })]

  it('shows the same', async () => {
    const small: Computer = { memory: 2e8, cores: 4, platform: 'darwin' }
    expect(exportParts({ project: project(clips), outputPath: 'x' }, small)!.length).toBeGreaterThan(2)
    const [one, many] = [await exported(project(clips)), await exported(project(clips), { computer: small })]
    expect(shown(many.frames)).toEqual(shown(one.frames))
    expect(shown(one.frames).filter((picture) => picture < 0)).toEqual([])
  })

  it('shows it too where a part begins or ends in what goes on', async () => {
    const whole = await drawn(project(clips))
    expect(whole.length).toBe(376)
    // 192: the still film's last picture comes on the 22nd frame of its clip, and a part begins a second or more behind it.
    for (const [start, end] of [[34, 50], [60, 90], [100, 130], [140, 165], [182, 184], [192, 200], [230, 312], [340, 376]]) {
      const part = await drawn(project(clips), { start, end })
      expect(part.length).toBe(end - start)
      expect(part.every((frame, i) => frame.equals(whole[start + i])), `${start} to ${end}: ${shown(part).join(' ')}`).toBe(true)
    }
  })

  it('and where the last picture falls just behind a whole second of the clip', async () => {
    // 60 pictures a second: the last at exactly 2 s and 1/60, the clip from 1 s.
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=gray:s=${W}x${H}:r=60:d=${122 / 60}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000', '-t', '9', '-c:v', 'libx264', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('sixty.mp4')])
    for (const fps of [24, 25, 30]) {
      const edit = { ...project([]), assets: [film('sixty.mp4', 9), film('base.mp4')], clips: [clip('sixty.mp4', fps, 5 * fps)] }
      const p: Project = { ...edit, settings: { ...edit.settings, fps } }
      for (const second of [2, 3, 4]) {
        const part = await drawn(p, { start: second * fps - 6, end: second * fps + 6 })
        expect(part.every((frame) => frame[W * 32 + 48] > 90), `${fps} fps, ${second} s`).toBe(true)
      }
    }
  })
})

it('a recording of 60 pictures a second that ends on something new shows it', async () => {
  for (const n of [82, 83, 84, 85, 86, 87, 88]) {
    const file = `rec${n}.mov`
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=60:d=${(n + 1) / 60},format=gray,geq=lum='if(eq(N,${n}),200,80)',select='lt(n,60)+eq(n,${n})',format=yuv420p`, '-f', 'lavfi', '-i', 'anullsrc=r=48000', '-t', '5', '-vsync', 'vfr', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(file)])
    for (const speed of [1, 1.5, 2, 4]) {
      const p = { ...project([]), assets: [film(file, 5)], clips: [clip(file, 10, 60, { speed })] }
      const lights = (await drawn(p)).map((frame) => frame[W * 32 + 48])
      const from = Math.ceil((n / 2 - 10) / speed) + 1
      expect(Math.min(...lights.slice(from)), `picture ${n} at ${speed}: ${lights.join(' ')}`).toBeGreaterThan(190)
    }
  }
})

describe('a film on a drive that does not answer', () => {
  it.runIf(process.platform !== 'win32')('is not waited for when the export does not draw it, and Stop is at once when it does', async () => {
    execFileSync('mkfifo', [at('pipe.mp4')])
    const p = project([clip('long.mp4', 0, 10)])
    const second = { id: 'v2', kind: 'video' as const, name: 'V2', muted: true, hidden: true, locked: false }
    const with_ = (hidden: boolean): Project => ({ ...p, tracks: [...p.tracks, { ...second, hidden }], assets: [...p.assets, film('pipe.mp4')], clips: [...p.clips, { ...clip('pipe.mp4', 0, 10, { trackId: 'v2' }), id: 'pipe' }] })
    await exported(with_(true))
    const job = startRender({ project: with_(false), outputPath: at('stopped.mp4'), tempDir: at('tmp') }, () => undefined)
    const over = job.promise.then(() => 'made', (err: Error) => err.name)
    await new Promise((done) => setTimeout(done, 150))
    const from = Date.now()
    job.cancel()
    expect(await over).toBe('CancelledError')
    expect(Date.now() - from).toBeLessThan(500)
  }, 20_000)
})

it('what was seen is written down', () => writeNote(dir, ['Clips that run on behind their film’s last picture. 44 is the last of long.*, 42 of still.mp4.', ...notes]))
