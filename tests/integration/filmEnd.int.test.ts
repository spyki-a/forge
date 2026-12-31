import { execFileSync } from 'node:child_process'
import { closeSync, constants, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildRenderPlan, type Still } from '@shared/render/plan'
import { exportParts, type Computer } from '@shared/render/parts'
import { GLOW, SHADOW } from '@shared/render/shadow'
import { emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFPROBE_PATH } from '../../src/main/ffmpeg/paths'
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
const GAPS = ['gap.mp4', 'gap.mov', 'gap.mkv', 'gap-late.mkv', 'gap-keys.mp4', 'gap-keys.mov', 'gap.webm']
/** The frames, 30 a second, on which the pictures of `lone.mp4` come. */
const LONE = [0, 4, 9, 24, 39, 60, 90, 110, 113, 150, 160, 186, 230, 232, 260, 262, 280, 300, 330, 333]
const OTHERS: [string, number][] = [...[...GAPS, 'gap-twin.mp4'].map((file): [string, number] => [file, 6]), ['lone.mp4', 12], ['lone-trimmed.mp4', 12], ['late.mkv', 3], ['slide.mpg', 60], ['slide.mp4', 60], ['open-37.mp4', 4], ['nvop.avi', 2], ['a25.avi', 6], ['m25.mov', 6], ['long.fade.mkv', 130], ['keyed.mpg', 3], ['latesound.mpg', 3], ['latepicture.mpg', 3], ['spiky.webm', 5], ['ragged.webm', 5], ['twin.mp4', 3], ['still.mp4', 6], ['one.mp4', 3], ['one.mkv', 3], ['onekey.mpg', 3], ['open10-36.mp4', 6], ['open10-47.mp4', 6], ['open15-36.mp4', 6], ['open15-47.mp4', 6], ['trimmed.mp4', 3], ['browser.webm', 4], ['base.mp4', 3]]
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
  const { args } = buildRenderPlan({ project: edit, outputPath: at('never.mp4'), filmEnds: await filmEnds(edit, range, undefined, undefined, range !== undefined), only: 'picture', ...(range ? { range } : {}) })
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
/** The place of a film's own edit list, which is its picture's: when in the file it begins, and how long it is shown for, in thousandths. */
const editList = (file: Buffer): number => file.indexOf('elst')
/**
 * A film as ffmpeg writes it, with its last picture in it. The 2018 build reckons how long the pictures of an MP4
 * are by when they are DECODED, and with pictures that lean on later ones it cuts the last off after a pause.
 */
async function written(args: string[]): Promise<void> {
  await run(FFMPEG, args)
  const path = args[args.length - 1]
  if (!/\.(mp4|mov)$/.test(path)) return
  const { stdout } = await run(FFPROBE_PATH, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', path])
  const packets = stdout.split(/\r?\n/).filter(Boolean).map((line) => line.split(','))
  if (!packets.some(([, flags]) => flags.includes('D'))) return
  const file = readFileSync(path)
  const list = editList(file)
  if (list < 0) return
  file.writeUInt32BE(Math.max(file.readUInt32BE(list + 12), Math.ceil(1000 * Math.max(...packets.map(([at]) => Number(at)))) + 34), list + 12)
  writeFileSync(path, file)
}

/** How far two frames are apart, over the whole of them, in greys. */
const apart = (a: Buffer, b: Buffer): number => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length
/** When the beep is first heard, in seconds. */
const beepAt = (sound: Float32Array): number => sound.findIndex((sample) => Math.abs(sample) > 0.1) / 48000
/** One clip after another in the place of `film`, against the same edit of the twin: the frames that are not the same, and by how much. */
async function likeTheTwin(name: string, clips: Clip[], of = 'long.mp4', graphOf?: (graph: string) => string, by = 'twin.mp4'): Promise<void> {
  const twin = clips.map((c) => (c.assetId === of ? { ...c, assetId: by } : c))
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
  const make = (...args: string[]): Promise<unknown> => written(['-v', 'error', '-y', ...args])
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
  // A recorded screen on which nothing moves from 1 s to 3 s, nor from 3.3 s to 5.7 s; and its twin, with a picture on every frame.
  const still = `if(lt(N,30),N,if(lt(N,90),29,if(lt(N,100),N-60,if(lt(N,170),39,N-130))))`
  const screen = (more = ''): string[] => ['-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=6,format=gray,geq=lum='28+4*(${still})+X/4',format=yuv420p${more}`]
  const moves = ",select='lt(n,30)+gte(n,90)*lt(n,100)+gte(n,170)'"
  const leaning = ['-c:v', 'libx264', '-crf', '4', '-bf', '3', '-g', '60', '-pix_fmt', 'yuv420p']
  await make(...screen(), ...beep(6), ...coded, '-c:a', 'aac', at('gap-twin.mp4'))
  for (const file of ['gap.mp4', 'gap.mov', 'gap.mkv']) await make(...screen(moves), ...beep(6), '-vsync', 'vfr', ...leaning, '-c:a', file.endsWith('mkv') ? 'pcm_s16le' : 'aac', at(file))
  // As encoders write a screen where a window opens after the pause: the first picture behind it is a key frame, which an MP4 counts by when it is decoded, two pictures before.
  for (const file of ['gap-keys.mp4', 'gap-keys.mov']) await make(...screen(moves), ...beep(6), '-vsync', 'vfr', ...leaning, '-force_key_frames', '0.5,3,5.66', '-c:a', 'aac', at(file))
  // Pictures far apart, and a key frame at every sixth: picture n is on from beat n.
  const beats = `select='${LONE.map((n) => `eq(n,${n})`).join('+')}'`
  await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=12,format=gray,${beats},geq=lum='28+4*N+X/4',format=yuv420p`, ...beep(12), '-vsync', 'vfr', ...leaning, '-g', '250', '-force_key_frames', 'expr:eq(mod(n,6),0)', '-c:a', 'aac', at('lone.mp4'))
  // Two pictures a second for two seconds, one more after a pause of more than 100 s, and another.
  await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=2:d=140,format=gray,select='lt(n,4)+eq(n,260)+eq(n,279)',geq=lum='28+4*N+X/4',format=yuv420p`, '-vsync', 'vfr', ...leaning, at('pause.mp4'))
  await make('-itsoffset', '0.4', ...screen(moves), '-itsoffset', '0.4', ...beep(6), '-vsync', 'vfr', ...leaning, '-c:a', 'pcm_s16le', '-copyts', at('gap-late.mkv'))
  await make(...screen(moves), ...beep(6), '-vsync', 'vfr', '-c:v', 'libvpx', '-b:v', '2M', '-c:a', 'libopus', '-f', 'webm', '-live', '1', at('gap.webm'))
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
  // Both of its streams begin 0.4 s into the file.
  await make('-itsoffset', '0.4', ...pictures(PICTURES), '-itsoffset', '0.4', ...beep(3), ...coded, '-c:a', 'pcm_s16le', '-copyts', at('late.mkv'))
  // One picture a second, as a slide show has.
  for (const file of ['slide.mpg', 'slide.mp4']) await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=1:d=24,format=gray,geq=lum='28+4*N+X/4',format=yuv420p`, ...beep(60), '-c:v', 'libx264', '-crf', '4', '-bf', '3', '-g', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...(file.endsWith('mpg') ? ['-f', 'mpegts'] : []), at(file))
  await make(...pictures(37), ...beep(4), '-c:v', 'libx264', '-preset', 'fast', '-crf', '4', '-x264-params', 'open-gop=1:keyint=12:min-keyint=12:bframes=3:b-adapt=0:scenecut=0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('open-37.mp4'))
  // 25 a second on clocks that tick once a picture.
  await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=25:d=6,format=gray,geq=lum='90+X/4',format=yuv420p`, ...beep(6), '-c:v', 'mpeg4', '-q:v', '2', '-c:a', 'pcm_s16le', at('a25.avi'))
  await make('-i', at('a25.avi'), '-c', 'copy', '-video_track_timescale', '25', at('m25.mov'))
  // Half a second of film, and two minutes of voice.
  await make(...pictures(15), '-f', 'lavfi', '-i', 'anullsrc=r=48000', '-t', '130', ...coded, '-c:a', 'pcm_s16le', at('long.fade.mkv'))
  // An AVI whose recorder dropped its last 15 pictures: a packet of a few bytes for each.
  await make(...pictures(30), '-c:v', 'mpeg4', '-q:v', '2', '-g', '12', at('drop.avi'))
  writeFileSync(at('nvop.avi'), withDropped(readFileSync(at('drop.avi')), 15))
  // Groups of pictures that lean on the one before, few a second: opened a tenth of a second before their end, the decoder hands on none.
  for (const rate of [10, 15]) for (const n of [36, 47]) await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${rate}:d=${n / rate},format=gray,geq=lum='28+4*N+X/4',format=yuv420p`, ...beep(6), '-c:v', 'libx264', '-preset', 'fast', '-crf', '4', '-bf', '3', '-x264-params', 'open-gop=1:keyint=12:b-adapt=0:b-pyramid=normal', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(`open${rate}-${n}.mp4`))
  // Trimmed without being coded again, as a phone does it: the pictures after 1 s are in the file, and its edit list leaves them out.
  // The other in front of a key frame that is decoded, though never shown, before the last picture that is. (The 2018 build writes `lone.mp4` like that by itself.)
  for (const [from, to, ms] of [['long.mp4', 'trimmed.mp4', 1000], ['lone.mp4', 'lone-trimmed.mp4', 10_020]] as const) {
    const whole = readFileSync(at(from))
    const list = editList(whole)
    expect(whole.readUInt32BE(list + 8)).toBe(1)
    whole.writeUInt32BE(ms, list + 12)
    writeFileSync(at(to), whole)
  }
}, 120_000)

/** An AVI with so many more pictures that were never coded behind its last: their packets, their places in its index, and its counts. */
function withDropped(film: Buffer, more: number): Buffer {
  const empty = Buffer.from([0x30, 0x30, 0x64, 0x63, 6, 0, 0, 0, 0, 0, 1, 0xb6, 0, 0])
  const movi = film.indexOf('movi') - 8
  const end = movi + 8 + film.readUInt32LE(movi + 4)
  const index = film.indexOf('idx1', end)
  const old = film.subarray(index + 8, index + 8 + film.readUInt32LE(index + 4))
  const added = Buffer.concat(
    Array.from({ length: more }, (_, i) => {
      const entry = Buffer.alloc(16)
      entry.write('00dc', 0, 'latin1')
      entry.writeUInt32LE(end - (movi + 8) + i * empty.length, 8)
      entry.writeUInt32LE(6, 12)
      return entry
    })
  )
  const head = Buffer.from(film.subarray(0, end))
  head.writeUInt32LE(head.readUInt32LE(movi + 4) + more * empty.length, movi + 4)
  for (const [name, at] of [['avih', 16], ['strh', 32]] as const) {
    const place = head.indexOf(name) + 8 + at
    head.writeUInt32LE(head.readUInt32LE(place) + more, place)
  }
  const size = Buffer.alloc(8)
  size.write('idx1', 0, 'latin1')
  size.writeUInt32LE(old.length + added.length, 4)
  const all = Buffer.concat([head, ...Array<Buffer>(more).fill(empty), size, old, added])
  all.writeUInt32LE(all.length - 8, 4)
  return all
}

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

describe('a clip that begins where nothing moved in a recorded screen shows what was on, and not what comes next', () => {
  // 31, 60 and 88 lie in the first still stretch, whose picture came at 29; 120 in the second.
  const cuts = [31, 60, 88, 120]

  it.each(WAYS)('%s', async (name, more) => {
    await likeTheTwin(`in a still stretch, ${name}`, [clip('base.mp4', 0, 24), ...cuts.map((inPoint) => clip('gap.mp4', inPoint, 40, more))], 'gap.mp4', undefined, 'gap-twin.mp4')
  })

  it('of every kind of file, also to behind its last picture', async () => {
    for (const file of GAPS) {
      const seen = shown((await exported(project([...cuts.map((inPoint) => clip(file, inPoint, 20)), clip(file, 150, 60)]))).frames).slice(0, 140)
      notes.push(`${file}: ${seen.join(' ')}`)
      const should = [...cuts.flatMap((from) => Array.from({ length: 20 }, (_, i) => from + i)), ...Array.from({ length: 60 }, (_, i) => Math.min(150 + i, 179))]
      const on = should.map((n) => (n < 30 ? n : n < 90 ? 29 : n < 100 ? n - 60 : n < 170 ? 39 : n - 130))
      expect(seen.every((picture, i) => Math.abs(picture - on[i]) <= (file.endsWith('webm') ? 1 : 0)), `${file}: ${seen.join(' ')}`).toBe(true)
    }
  })

  it('in a part of an export that begins there too', async () => {
    const p = project([clip('gap.mp4', 40, 130), clip('gap.mkv', 101, 100)])
    const whole = await drawn(p)
    for (const [start, end] of [[10, 20], [46, 56], [62, 70], [128, 134], [175, 185], [215, 226]]) {
      const part = await drawn(p, { start, end })
      expect(part.every((frame, i) => frame.equals(whole[start + i])), `${start} to ${end}: ${shown(part).join(' ')}, not ${shown(whole.slice(start, end)).join(' ')}`).toBe(true)
    }
    expect(shown(whole.slice(0, 51))).toEqual([...Array<number>(50).fill(29), 30])
  })

  it('smoothed: also when all of it lies in the stretch, and there is one picture to make it of', async () => {
    for (const file of ['gap.mp4', 'gap-keys.mov']) {
      const seen = shown((await exported(project([clip(file, 40, 45, { speed: 0.5, smoothSlow: true }), clip(file, 60, 30, { speed: 0.25, smoothSlow: true }), clip(file, 80, 40, { speed: 0.5, smoothSlow: true })]))).frames).slice(0, 115)
      notes.push(`${file}, smoothed: ${seen.join(' ')}`)
      // From 80 at half the speed the next picture comes on the twentieth frame, and is blended in just before.
      expect(seen.slice(0, 93).every((picture) => picture === 29), `${file}: ${seen.join(' ')}`).toBe(true)
      expect(seen.slice(93).every((picture) => picture >= 29 && picture <= 39), `${file}: ${seen.join(' ')}`).toBe(true)
    }
  })

  it('wherever a clip of one alone is cut, also where the picture after the stretch is a key frame', async () => {
    const wrong: string[] = []
    for (const file of ['gap-keys.mp4', 'gap-keys.mov']) {
      for (const from of [31, 45, 60, 75, 87, 102, 135, 166]) {
        const [first] = shown(await drawn({ ...project([]), clips: [clip(file, from, 3)] }))
        if (first !== (from < 90 ? 29 : 39)) wrong.push(`${file} from ${from}: ${first}`)
      }
    }
    // Pictures far apart: opened a tenth of a second before the one that is on, ffmpeg may land on the key frame after it.
    for (let from = 5; from < 330; from += 13) {
      const [first] = shown(await drawn({ ...project([]), clips: [clip('lone.mp4', from, 3)] }))
      const on = LONE.filter((at) => at <= from).length - 1
      const soon = LONE.some((at) => at > from && at - from <= 1)
      if (first !== on && !soon) wrong.push(`lone.mp4 from ${from}: ${first}, not ${on}`)
    }
    expect(wrong).toEqual([])
  })

  it('and a part of an export that begins again in a stretch in the middle of a clip', async () => {
    for (const file of ['gap.mp4', 'gap-keys.mp4', 'gap-keys.mov', 'gap.mkv']) {
      const p = { ...project([]), clips: [clip(file, 0, 180)] }
      const whole = shown(await drawn(p))
      for (const start of [47, 55, 66, 78, 88, 118, 140, 168]) expect(shown(await drawn(p, { start, end: start + 6 })), `${file} from ${start}`).toEqual(whole.slice(start, start + 6))
    }
  })

  it('and in an export that the job makes in parts', async () => {
    // Small clips in a corner, whose edges are where a part may begin.
    const over = [47, 66, 88, 118, 140, 160].map((start, i) => ({ ...clip('base.mp4', 0, 8, { trackId: 'v2', muted: true, transform: { x: -36, y: -24, scale: 0.15, rotation: 0, opacity: 1 } }), id: `o${i}`, start }))
    const base = project([])
    const p: Project = { ...base, tracks: [...base.tracks, { ...base.tracks[0], id: 'v2' }], clips: [{ ...clip('gap-keys.mp4', 0, 180), id: 'under' }, ...over] }
    const small: Computer = { memory: 1.4e8, cores: 4, platform: 'darwin' }
    const borders = exportParts({ project: p, outputPath: 'x' }, small)!.map(({ start }) => start)
    expect(borders.filter((at) => (at > 45 && at < 90) || (at > 115 && at < 170)).length, borders.join(' ')).toBeGreaterThan(1)
    expect(shown((await exported(p, { computer: small })).frames)).toEqual(shown((await exported(p)).frames))
  })

  it('and steadied', async () => {
    const seen = shown((await exported(project([clip('gap.mp4', 60, 25, { steady: true })]))).frames).slice(0, 25)
    expect(seen.every((picture) => picture === 29), seen.join(' ')).toBe(true)
  })

  it('by the packets: where the stretches are, each once, for as many cuts as there are, and none in an ordinary film', async () => {
    const all = Array.from({ length: 1400 }, (_, i) => (i * 6) / 1400)
    const inFrames = (stills: readonly Still[] = []): number[][] => stills.map(({ on, next }) => [on, next].map((time) => Math.round(time * 30))).sort((a, b) => a[0] - b[0])
    for (const file of GAPS.slice(0, 6)) {
      const { stills, last } = (await probeFilmEnd(at(file), false, undefined, all))!
      expect(last, file).toBeCloseTo(179 / 30, 2)
      expect(inFrames(stills), file).toEqual([[29, 90], [99, 170]])
      expect(inFrames((await probeFilmEnd(at(file), false, undefined, [1.5]))!.stills), file).toEqual([[29, 90]])
    }
    // Two frames before the next one comes; and beside a cut much further on, whose own pictures are not taken for the next.
    const frames = async (file: string, cuts: number[]): Promise<number[][]> => inFrames((await probeFilmEnd(at(file), false, undefined, cuts.map((n) => n / 30)))!.stills)
    expect(await frames('gap.mp4', [88])).toEqual([[29, 90]])
    expect(await frames('gap-keys.mp4', [33, 174])).toEqual([[29, 90]])
    // After a pause of more than 100 s.
    expect(await frames('pause.mp4', [60, 1200, 3899])).toEqual([[45, 3900]])
    for (const file of ['long.mp4', 'long.mkv', 'a25.avi', 'open-37.mp4']) expect((await probeFilmEnd(at(file), false, undefined, all))!.stills, file).toBeUndefined()
    expect((await probeFilmEnd(at('gap.mp4')))!.stills).toBeUndefined()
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

  it('open groups with the last key frame at its very end, and few pictures a second in a film with no index', async () => {
    const seen = shown((await exported(project([clip('open-37.mp4', 36, 20), clip('open-37.mp4', 57, 20), clip('open-37.mp4', 57, 20, { speed: 0.5 })]))).frames).slice(0, 60)
    notes.push(`open-37.mp4: ${seen.join(' ')}`)
    expect(seen.every((picture) => picture <= 36 && picture >= 32), seen.join(' ')).toBe(true)
    // 23 is on from 23 s.
    const slides = shown((await exported(project([clip('slide.mpg', 800, 10), clip('slide.mpg', 800, 10, { speed: 0.5 }), clip('slide.mpg', 1500, 10, { ramp: { from: 1, to: 0.5 } })]))).frames).slice(0, 30)
    notes.push(`slide.mpg: ${slides.join(' ')}`)
    expect(slides.every((picture) => picture <= 23 && picture >= 20), slides.join(' ')).toBe(true)
  })

  it('a clip of one picture of a slide show, whose speed changes on its way; also as a two-up', async () => {
    const ramps = [{ from: 2, to: 1 }, { from: 2, to: 0.5 }, { from: 1, to: 0.25 }]
    const seen = shown(await drawn(project([36, 96, 800].flatMap((from) => ramps.map((ramp) => clip('slide.mp4', from, 10, { ramp })))))).slice(0, 90)
    notes.push(`slide.mp4 on ramps: ${seen.join(' ')}`)
    expect(seen.every((picture, k) => Math.abs(picture - [1, 3, 23][Math.floor(k / 30)]) <= 1), seen.join(' ')).toBe(true)
  })

  it('a film whose file begins before its streams do, and one whose last pictures were dropped', async () => {
    const seen = shown((await exported(project([clip('late.mkv', 24, 40), clip('late.mkv', 60, 10)]))).frames).slice(0, 50)
    notes.push(`late.mkv: ${JSON.stringify(await probeFilmEnd(at('late.mkv')))} ${seen.join(' ')}`)
    expect(seen.every((picture, k) => Math.abs(picture - Math.min(k < 40 ? 24 + k : 44, 44)) <= 1), seen.join(' ')).toBe(true)
    // One that ends inside those 0.4 s: counted without them, nothing says that it runs out.
    const inside = shown((await exported(project([clip('late.mkv', 30, 24), clip('late.mkv', 40, 12)]))).frames).slice(0, 36)
    expect(inside.every((picture, k) => Math.abs(picture - Math.min(k < 24 ? 30 + k : 16 + k, 44)) <= 1), inside.join(' ')).toBe(true)
    expect((await probeFilmEnd(at('nvop.avi')))!.last).toBeCloseTo(29 / 30, 2)
    const p = project([clip('nvop.avi', 25, 15), clip('nvop.avi', 33, 8), clip('nvop.avi', 33, 8, { speed: 0.5 }), clip('nvop.avi', 33, 8, { hold: true })])
    const dropped = shown((await exported({ ...p, assets: p.assets.map((a) => (a.id === 'nvop.avi' ? { ...a, hasAudio: false } : a)) })).frames).slice(0, 39)
    notes.push(`nvop.avi: ${dropped.join(' ')}`)
    expect(dropped.every((picture, k) => Math.abs(picture - Math.min(k < 15 ? 25 + k : 29, 29)) <= 1), dropped.join(' ')).toBe(true)
  })

  it('a fade at the end of what goes on ends dark: after two minutes of an MKV, and where the decoder kept pictures back', async () => {
    const fade = (length: number): Partial<Clip> => ({ keyframes: { opacity: [{ frame: length - 30, value: 1 }, { frame: length - 1, value: 0 }] } as Clip['keyframes'] })
    const lights = async (edit: Project, from: number, length: number): Promise<number[]> => (await drawn(edit, { start: from, end: from + length })).map((frame) => frame[W * 32 + 48])
    const long = await lights({ ...project([]), clips: [clip('long.fade.mkv', 3, 3600, fade(3600))] }, 3570, 30)
    const kept = await lights({ ...project([]), clips: [clip('open10-36.mp4', 130, 40, fade(40))] }, 10, 30)
    for (const [name, all] of [['two minutes', long], ['open10-36.mp4', kept]] as const) {
      notes.push(`${name}: ${all.join(' ')}`)
      expect(all[0], name).toBeGreaterThan(60)
      expect(all.at(-1), `${name}: ${all.join(' ')}`).toBeLessThan(20)
      expect(all.every((light, i) => i === 0 || light <= all[i - 1] + 1), `${name}: ${all.join(' ')}`).toBe(true)
    }
  })

  it('one trimmed without being coded again, whose file holds pictures it does not show', async () => {
    const seen = shown((await exported(project([clip('trimmed.mp4', 20, 24), clip('trimmed.mp4', 60, 15)]))).frames).slice(0, 39)
    notes.push(`trimmed: ${seen.join(' ')}`)
    expect(seen).toEqual([...Array.from({ length: 24 }, (_, k) => Math.min(20 + k, 29)), ...Array(15).fill(29)])
  })

  it('one trimmed in front of a key frame that counts as from before its last picture: that is where ffmpeg would land', async () => {
    const end = (await probeFilmEnd(at('lone-trimmed.mp4')))!
    expect(end.last).toBeCloseTo(10, 2)
    expect(end.open).toBeLessThan(9.9)
    // From 305 there is no picture left. Slowed, held and in a part too: the export ended there.
    const p = project([clip('lone-trimmed.mp4', 290, 20), clip('lone-trimmed.mp4', 305, 40), clip('lone-trimmed.mp4', 320, 20, { speed: 0.5 }), clip('lone-trimmed.mp4', 320, 20, { hold: true })])
    const seen = shown(await drawn(p)).slice(0, 100)
    expect(seen.every((picture, k) => picture === (k < 10 ? 16 : 17)), seen.join(' ')).toBe(true)
    const long = { ...project([]), clips: [clip('lone-trimmed.mp4', 240, 150)] }
    const whole = shown(await drawn(long))
    for (const start of [80, 110, 140]) expect(shown(await drawn(long, { start, end: start + 6 })), `from ${start}`).toEqual(whole.slice(start, start + 6))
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

  it('and it is the same still picture on both sides of a border, of a film of open groups', async () => {
    // Opened behind its last picture, one of 35, 46 or 47 pictures hands on another one last than opened in front of it.
    for (const n of [35, 41, 47]) {
      const name = `op${n}.mp4`
      await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=30:d=${n / 30},format=gray,geq=lum='28+4*N+X/4',format=yuv420p`, '-f', 'lavfi', '-i', 'anullsrc=r=48000', '-t', '6', '-c:v', 'libx264', '-crf', '4', '-x264-params', 'open-gop=1:keyint=12:bframes=3:b-pyramid=normal', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(name)])
      const p = { ...project([]), assets: [film(name, 6)], clips: [clip(name, 24, 150)] }
      const whole = shown(await drawn(p))
      for (const start of [47, 69, 100, 131]) expect(shown(await drawn(p, { start, end: start + 10 })), `${name} from ${start}`).toEqual(whole.slice(start, start + 10))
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
    await written(['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=60:d=${(n + 1) / 60},format=gray,geq=lum='if(eq(N,${n}),200,80)',select='lt(n,60)+eq(n,${n})',format=yuv420p`, '-f', 'lavfi', '-i', 'anullsrc=r=48000', '-t', '5', '-vsync', 'vfr', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at(file)])
    for (const speed of [1, 1.5, 2, 4]) {
      const p = { ...project([]), assets: [film(file, 5)], clips: [clip(file, 10, 60, { speed })] }
      const lights = (await drawn(p)).map((frame) => frame[W * 32 + 48])
      const from = Math.ceil((n / 2 - 10) / speed) + 1
      expect(Math.min(...lights.slice(from)), `picture ${n} at ${speed}: ${lights.join(' ')}`).toBeGreaterThan(190)
    }
  }
})

describe('the last frame before a cut, in a project faster than the film', () => {
  const at60 = (assets: MediaAsset[], clips: Clip[]): Project => {
    let start = 0
    const p = project([])
    return { ...p, settings: { ...p.settings, fps: 60 }, assets, clips: clips.map((c, i) => ({ ...c, id: `c${i}`, start: (start += c.duration) - c.duration })) }
  }
  const dark = (frames: Buffer[]): number[] => frames.flatMap((frame, i) => (frame[W * 32 + 48] < 60 ? [i] : []))

  it('a freeze, from a clock that ticks once a picture', async () => {
    for (const file of ['a25.avi', 'm25.mov']) expect(dark(await drawn(at60([film(file, 6)], [90, 13, 20, 30, 61, 7, 150].map((n) => clip(file, 60, n, { hold: true }))))), file).toEqual([])
  })

  it('a plain clip of an AVI, and one on a ramp', async () => {
    expect(dark(await drawn(at60([film('a25.avi', 6)], [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].map((n) => clip('a25.avi', 60, n)))))).toEqual([])
    const p = at60([film('a25.avi', 6)], [21, 22, 23, 24, 25, 26, 27, 28].map((n) => clip('a25.avi', 30, n, { ramp: { from: 1, to: 2 } })))
    expect(dark(await drawn({ ...p, settings: { ...p.settings, fps: 30 } }))).toEqual([])
  })

  it('a photo, of any length, and one with depth', async () => {
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=gray:s=${W}x${H}:d=1`, '-frames:v', '1', at('photo.png')])
    const photo: MediaAsset = { ...film('photo.png'), kind: 'image', fps: null, hasAudio: false }
    expect(dark(await drawn(at60([photo], Array.from({ length: 60 }, (_, i) => clip('photo.png', 0, i + 1)))))).toEqual([])
    const p = at60([photo], Array.from({ length: 30 }, (_, i) => clip('photo.png', 0, i + 10, { motion: { kind: 'parallax', direction: 'in', amount: 0.1 } })))
    const layers = [0, 1].map((index) => ({ file: at('photo.png'), index, depth: index, coverage: 1 }))
    expect(dark(await drawn({ ...p, parallax: { 'photo.png': { width: W, height: H, separated: true, spread: 1, layers } } }))).toEqual([])
  })

  it('and the first behind it, of a clip cut by a film of another rate: the shape is there from its first frame', async () => {
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=25:d=4,format=gray,geq=lum='if(lt(X,${W / 2}),255,0)',format=yuv420p`, '-c:v', 'libx264', '-crf', '4', at('shape.mp4')])
    const p = at60([film('a25.avi', 6), film('shape.mp4', 4)], [])
    const tracks = [p.tracks[0], { ...p.tracks[0], id: 'v2' }]
    for (const inPoint of [7, 8, 9, 10, 11]) {
      const clips = [{ ...clip('a25.avi', 30, 40, { matte: { clipId: 'shape' } }), id: 'cut' }, { ...clip('shape.mp4', inPoint, 40, { trackId: 'v2', matteOnly: true }), id: 'shape' }]
      const frames = await drawn({ ...p, tracks, clips })
      expect(frames.flatMap((frame, i) => (frame[W * 32 + 80] > 30 ? [i] : [])), `from ${inPoint}`).toEqual([])
      expect(frames[0][W * 32 + 16]).toBeGreaterThan(60)
    }
  })
})

describe('a film on a drive that does not answer', () => {
  it.runIf(process.platform !== 'win32')('is not waited for when the export does not draw it, and Stop is at once when it does', async () => {
    execFileSync('mkfifo', [at('pipe.mp4')])
    const p = project([clip('long.mp4', 0, 10)])
    const second = { id: 'v2', kind: 'video' as const, name: 'V2', muted: true, hidden: true, locked: false }
    const with_ = (hidden: boolean): Project => ({ ...p, tracks: [...p.tracks, { ...second, hidden }], assets: [...p.assets, film('pipe.mp4')], clips: [...p.clips, { ...clip('pipe.mp4', 0, 10, { trackId: 'v2' }), id: 'pipe' }] })
    await exported(with_(true))
    // Nor behind the marks: asked, it would be waited for until the limit is up.
    const far = with_(false)
    const began = Date.now()
    await startRender({ project: { ...far, clips: far.clips.map((c) => (c.id === 'pipe' ? { ...c, start: 500 } : c)) }, range: { start: 0, end: 12 }, outputPath: at('marked.mp4'), tempDir: at('tmp') }, () => undefined).promise
    expect(Date.now() - began).toBeLessThan(10_000)
    const job = startRender({ project: with_(false), outputPath: at('stopped.mp4'), tempDir: at('tmp') }, () => undefined)
    const over = job.promise.then(() => 'made', (err: Error) => err.name)
    await new Promise((done) => setTimeout(done, 150))
    const from = Date.now()
    job.cancel()
    expect(await over).toBe('CancelledError')
    expect(Date.now() - from).toBeLessThan(500)
    // And nobody goes on reading it, or an ffprobe would stay when the app is quit: opened to write, it says so.
    const read = (): string => {
      try {
        closeSync(openSync(at('pipe.mp4'), constants.O_WRONLY | constants.O_NONBLOCK))
        return 'read'
      } catch (err) {
        return (err as NodeJS.ErrnoException).code ?? 'other'
      }
    }
    await new Promise((done) => setTimeout(done, 200))
    expect(read()).toBe('ENXIO')
    // It has a limit of its own too.
    await expect(probeFilmEnd(at('pipe.mp4'), false, undefined, [], 300)).rejects.toThrow()
    expect(read()).toBe('ENXIO')
  }, 20_000)
})

it('what was seen is written down', () => writeNote(dir, ['Clips that run on behind their film’s last picture. 44 is the last of long.*, 42 of still.mp4.', ...notes]))
