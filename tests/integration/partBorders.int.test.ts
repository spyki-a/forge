import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { layPosters } from '@shared/posters/lay'
import { CONCAT_RATE, concatPath } from '@shared/captions/bake'
import { DEFAULT_KEY } from '@shared/render/chromaKey'
import { bakeForExport, type Bakers } from '@shared/render/exportBake'
import type { FrameRange } from '@shared/render/exportShape'
import { buildRenderPlan, leftOut, type RenderRequest } from '@shared/render/plan'
import { SHADOW } from '@shared/render/shadow'
import { animationFrames, stepAt, textAnimationById } from '@shared/render/textAnimation'
import { assetById, emptyProject, projectDuration, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { analyseSteady } from '../../src/main/render/steady'
import { clip as posterClip, filesFor, filled, newId, project as posterProject, rowsOf } from '../fixtures/posters/laid'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * A part of an export (shared/render/parts.ts) shows what the export in one go
 * shows, to the last bit, wherever it begins or ends.
 *
 * What an edit can hold is laid across a border here: two clips that dissolve,
 * a poster, words that come in, a moving print, Steady, a ramp. The graph's
 * own pictures are compared before any encoder sees them, the frames before
 * the border and the frames after it, so one picture that is another one, or
 * the same one in another place, is a fault.
 */

const W = 108
const H = 192
const FPS = 30
/** Frames of a part that are looked at on each side of a border. */
const BESIDE = 5
let dir = ''
const at = (name: string): string => join(dir, name)
const notes: string[] = []

const track = (id: string, kind: Track['kind'] = 'video'): Track => ({ id, kind, name: id, muted: false, hidden: false, locked: false })
const film = (id: string, file: string, fps: number, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: at(file), name: file, kind: 'video', durationFrames: 12 * FPS, width: 192, height: 108, fps, hasVideo: true, hasAudio: false, size: 1, ...more
})
const still = (id: string, width: number, height: number, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: at(`${id}.png`), name: `${id}.png`, kind: 'image', durationFrames: 300, width, height, fps: null, hasVideo: true, hasAudio: false, size: 1, ...more
})
const clip = (assetId: string, start: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id: `${assetId}@${start}-${more.trackId ?? 'v1'}`, assetId, trackId: 'v1', start, duration, inPoint: 20, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
const small: Clip['transform'] = { x: 0.1, y: -0.2, scale: 0.6, rotation: 0, opacity: 1 }

/** Films of 12 s, every picture of each another one, at the rates cameras have, and one whose pictures come when they like. */
const RATES: [string, string][] = [['r24', '24000/1001'], ['r25', '25'], ['r2997', '30000/1001'], ['r30', '30'], ['r50', '50'], ['r60', '60']]
/** The seconds of the odd film's pictures: close together, then none for seconds, as in a recording of a still screen. */
const ODD = [0, 0.21, 0.23, 1.1, 1.13, 1.19, 2, 2.017, 2.05, 5.4, 5.44, 5.52, 9.5, 9.53, 9.6, 11.9]

const project = (clips: Clip[], more: Partial<Project> = {}): Project => {
  const empty = emptyProject()
  return {
    ...empty,
    settings: { ...empty.settings, width: W, height: H, fps: FPS },
    tracks: ['v1', 'v2', 'v3', 'v4'].map((id) => track(id)),
    assets: [
      ...RATES.map(([id]) => film(id, `${id}.mp4`, FPS)), film('odd', 'odd.mp4', FPS), film('open', 'open.mp4', FPS), film('green', 'green.mp4', FPS),
      still('photo', 400, 300), still('card', W, H), still('word', W, H), still('far', 200, 200),
      still('drawn', W, H, { frames: { pattern: at('drawn-%04d.png'), count: 8 } }),
      film('print', 'r30.mp4', FPS, { matte: at('matte.mp4'), durationFrames: 40, cutout: { of: 'r30', cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots', dot: 0.03, ink: '#000000', paper: '#ffffff' }, film: { fps: FPS, runs: [{ at: 0, frames: 40 }] } } })
    ],
    parallax: { far: { width: 200, height: 200, separated: true, spread: 1, subject: true, layers: [{ file: at('far.png'), index: 0, depth: 0, coverage: 1 }, { file: at('near.png'), index: 1, depth: 1, coverage: 0.1 }] } },
    captions: { ...empty.captions, enabled: false },
    clips,
    ...more
  }
}

beforeAll(async () => {
  dir = await outputDir('part-borders')
  const pictures = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-g', '40', '-pix_fmt', 'yuv420p']
  const source = (rate: string, seconds = 12): string[] => ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=192x108:r=${rate}:d=${seconds}`]
  for (const [id, rate] of RATES) await run(FFMPEG, [...source(rate), ...pictures, at(`${id}.mp4`)])
  // A phone's own film and x265's: groups of pictures that lean on the one before.
  await run(FFMPEG, [...source('30'), '-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error:keyint=40:min-keyint=40:open-gop=1', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', at('open.mp4')])
  const kept = ODD.map((t) => Math.round(t * 1000))
  await run(FFMPEG, [...source('1000'), '-vf', `select='${kept.map((n) => `eq(n,${n})`).join('+')}'`, '-vsync', 'vfr', '-video_track_timescale', '90000', ...pictures, at('odd.mp4')])
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00b140:s=192x108:r=30:d=12', '-f', 'lavfi', '-i', 'testsrc2=s=60x60:r=30:d=12', '-filter_complex', '[0:v][1:v]overlay=x=t*10:y=20,format=yuv420p[v]', '-map', '[v]', ...pictures, at('green.mp4')])
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=192x108:r=30:d=12', '-f', 'lavfi', '-i', 'color=c=white:s=80x80:r=30:d=12', '-filter_complex', '[0:v][1:v]overlay=x=20+t*20:y=10,format=yuv420p[v]', '-map', '[v]', ...pictures, at('matte.mp4')])
  const svg = (name: string, w: number, h: number, body: string): Promise<unknown> => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toFile(at(name))
  await svg('photo.png', 400, 300, '<defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#e04020"/><stop offset="1" stop-color="#2050c0"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><circle cx="130" cy="120" r="50" fill="#f0e040"/>')
  await svg('card.png', W, H, '<rect width="108" height="192" fill="#208060"/><rect x="20" y="30" width="30" height="60" fill="#f0f0f0"/>')
  await svg('word.png', W, H, '<rect x="14" y="70" width="80" height="40" rx="9" fill="#ff2060"/>')
  await svg('far.png', 200, 200, '<rect width="200" height="200" fill="#406080"/><circle cx="60" cy="60" r="30" fill="#e0b050"/>')
  await svg('near.png', 200, 200, '<circle cx="120" cy="130" r="50" fill="#d04060"/>')
  await svg('wipe.png', W, H, '<defs><linearGradient id="g" x2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="108" height="192" fill="url(#g)"/>')
  for (let i = 0; i < 8; i++) await svg(`drawn-${String(i).padStart(4, '0')}.png`, W, H, `<rect x="${54 - 5 * i}" y="60" width="${10 * i + 4}" height="30" fill="#fff" fill-opacity="${(i + 1) / 8}"/>`)
  await writeFile(at('look.cube'), 'LUT_3D_SIZE 2\n0 0 0.2\n1 0.1 0\n0 0.8 0.1\n1 0.9 0\n0 0 0.9\n0.9 0 1\n0 1 0.8\n1 1 0.9\n')
  await writeFile(at('captions.ass'), [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,16,&H00FFFFFF,&H0000FFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,2,0,2,4,4,40,1', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:00.50,0:00:02.00,Default,,0,0,0,,{\\fad(300,300)}{\\k40}one {\\k60}two', 'Dialogue: 0,0:00:01.80,0:00:04.00,Default,,0,0,0,,{\\t(0,1500,\\fscx180\\c&H0000FF&)}grows'
  ].join('\n'))
  await mkdir(at('bake'), { recursive: true })
  // The caption pictures' list, as main/captions.ts writes it: a picture, and how many ticks it is held.
  const held = [7, 1, 1, 1, 30, 2, 2, 40, 40]
  for (let i = 0; i < held.length; i++) await svg(`bake/${i}.png`, W, 40, `<rect x="${i * 9}" y="6" width="26" height="26" fill="#fd0" fill-opacity="${0.4 + i / 20}"/>`)
  // Whole paths, as the app writes them: beside a list named by a Windows path the demuxer finds no bare name.
  const picture = (i: number): string => `file ${concatPath(at(`bake/${i}.png`))}`
  await writeFile(at('bake/captions.txt'), ['ffconcat version 1.0', ...held.flatMap((ticks, i) => [picture(i), `duration ${(ticks / CONCAT_RATE).toFixed(6)}`]), picture(held.length - 1), ''].join('\n'))
})

/**
 * The 2018 build's `setpts`, which leaves a stream's end where it was before it
 * (reframe.int.test.ts has it at length): there is no frame at an end, so POS
 * is no number there. Nor has a made-up canvas one, whose own is left alone.
 */
const as2018 = (graph: string): string =>
  graph.replace(/setpts=('[^']*'|[^,;[]*)/g, (whole, e: string) => (e === 'PTS-STARTPTS' ? whole : `setpts='if(isnan(POS),PTS,${e.startsWith("'") ? e.slice(1, -1) : e})'`))

/** Every frame of the plan's picture before it is encoded, as its own md5, and each at its own time. */
async function pictures(request: Partial<RenderRequest> & { project: Project }, part?: FrameRange, graphOf = (graph: string): string => graph): Promise<string[]> {
  const { args, durationFrames } = buildRenderPlan({
    outputPath: at('never.mp4'),
    resolveAsset: (name) => at(name),
    extraTransitions: [{ id: 'wipe', label: 'Wipe', family: 'smooth', tier: 1, defaultFrames: 12, mask: 'wipe.png' }],
    ...request,
    ...(part ? { only: 'picture' as const, range: part } : {})
  })
  const length = ['-t', args[args.lastIndexOf('-t') + 1]]
  const graph = args.indexOf('-filter_complex') + 1
  args[graph] = graphOf(args[graph])
  const { stdout } = await run(
    FFMPEG,
    [...args.slice(0, args.indexOf('-map')), '-map', '[vout]', ...length, '-c:v', 'rawvideo', '-f', 'framemd5', 'pipe:1', ...(part ? [] : ['-map', '[aout]', ...length, '-f', 'null', '-'])],
    { maxBuffer: 1 << 26, cwd: dir }
  )
  const rows = String(stdout).split('\n').filter((line) => line !== '' && !line.startsWith('#')).map((line) => line.split(',').map((cell) => cell.trim()))
  expect(rows.map((row) => Number(row[2])), 'every frame at its own time').toEqual(Array.from({ length: durationFrames }, (_, i) => i))
  return rows.map((row) => row[5])
}

/** The whole edit once, then the part that ends and the part that begins at each border, against it. */
async function same(name: string, request: Partial<RenderRequest> & { project: Project }, borders: readonly number[]): Promise<string[]> {
  const whole = await pictures(request)
  const total = projectDuration(request.project)
  expect(whole).toHaveLength(total)
  expect(new Set(whole).size, 'the edit moves, or a frame too many could not be told').toBeGreaterThan(3)
  for (const border of borders) {
    const ends = { start: Math.max(0, border - BESIDE), end: border }
    const begins = { start: border, end: Math.min(total, border + BESIDE) }
    for (const part of [ends, begins]) {
      expect(await pictures(request, part), `${name}: frames ${part.start} to ${part.end}`).toEqual(whole.slice(part.start, part.end))
    }
  }
  notes.push(`${name}: the same at ${borders.join(', ')}`)
  return whole
}

const long = (assetId: string, more: Partial<Clip> = {}): Clip => clip(assetId, 6, 290, more)
const word = (start: number, more: Partial<Clip> = {}): Clip => clip('word', start, 40, { trackId: 'v2', ...more })

describe('a border between two clips', () => {
  it('at a plain cut, one frame beside it, in a gap, and where a clip on another track runs over it', async () => {
    const p = project([clip('r30', 0, 31), clip('r24', 31, 29, { inPoint: 7 }), clip('r60', 72, 28), clip('r25', 20, 50, { trackId: 'v2', transform: small })])
    await same('cuts', { project: p }, [31, 30, 32, 60, 66, 72, 85])
  })

  it('at the start, in the middle and at the end of a dissolve, with a shadow under both', async () => {
    const p = project([
      clip('card', 0, 70), clip('r30', 5, 40, { trackId: 'v2', transform: small, shadow: SHADOW }),
      clip('r25', 33, 40, { trackId: 'v2', transform: small, shadow: SHADOW, transitionIn: { id: 'dissolve', durationFrames: 12 } })
    ])
    await same('dissolve', { project: p }, [33, 38, 45, 46])
  })

  it('far into a slow one, whose clip is only read from later on once it has come', async () => {
    for (const id of ['dissolve', 'slide-left', 'zoom-in']) {
      const p = project([clip('r30', 0, 70), clip('r25', 10, 120, { transitionIn: { id, durationFrames: 60 } })])
      expect([57, 118].map((border) => leftOut(p.clips[1], assetById(p, 'r25')!, border, FPS)), id).toEqual([0, 30])
      await same(`a slow ${id}`, { project: p }, [57, 118])
    }
  })

  it('in a slide, a zoom and a wipe', async () => {
    for (const id of ['slide-left', 'zoom-in', 'wipe']) {
      const p = project([clip('r30', 0, 40), clip('r60', 28, 40, { transitionIn: { id, durationFrames: 12 } })])
      await same(id, { project: p }, [28, 34, 40])
    }
  })

  it('of a clip whose shadow goes as the next one comes, when that one is over before the border', async () => {
    const p = project([
      clip('card', 0, 80), clip('r30', 5, 60, { trackId: 'v2', transform: small, shadow: SHADOW }),
      clip('r25', 20, 15, { trackId: 'v2', transform: small, transitionIn: { id: 'dissolve', durationFrames: 8 } })
    ])
    await same('shadow alone', { project: p }, [36, 50])
  })
})

describe('a border inside a clip', () => {
  /** Too near the clip's start for anything to be left out in front, and past one second, four and eight. */
  const INSIDE = [22, 52, 141, 281]

  it.each([...RATES.map(([id]) => id), 'odd', 'open'])('that only plays, a film of %s', async (id) => {
    const p = project([long(id), word(120)])
    const left = INSIDE.map((border) => leftOut(p.clips[0], assetById(p, id)!, border, FPS))
    expect(left, 'its front is left out').toEqual([0, 30, 120, 240])
    await same(id, { project: p }, INSIDE)
  })

  it('that only plays from its first picture, from under a transition, cropped, graded, keyed and masked', async () => {
    const cube = { file: at('look.cube'), intensity: 0.6, name: 'look' } as NonNullable<Clip['color']['lut']>
    const plays: [string, Partial<Clip>][] = [
      ['from 0', { inPoint: 0 }],
      ['a dissolve', { transitionIn: { id: 'dissolve', durationFrames: 20 } }],
      ['a crop and a turn', { crop: { x: 40, y: 10, width: 60, height: 90 }, transform: { ...small, rotation: 12 } }],
      ['a grade and a look', { color: { brightness: 0.1, contrast: 1.2, saturation: 0.7, temperature: 0.4, lut: cube } }],
      ['a shape', { mask: { mode: 'reveal', blur: 0, shape: { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.3, height: 0.3, rotation: 0, feather: 0.2, invert: false } } }],
      ['a blur', { mask: { mode: 'blur', blur: 8, shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.3, height: 0.2, rotation: 0, feather: 0.2, invert: false } } }],
      ['a shadow', { transform: { ...small, opacity: 0.8 }, shadow: SHADOW }]
    ]
    for (const [name, more] of plays) {
      const p = project([clip('card', 0, 300, { trackId: 'v1' }), long('r30', { trackId: 'v2', ...more })])
      expect(leftOut(p.clips[1], assetById(p, 'r30')!, 101, FPS), name).toBeGreaterThan(0)
      await same(name, { project: p }, [101])
    }
    const p = project([clip('card', 0, 300), long('green', { trackId: 'v2', key: DEFAULT_KEY })])
    await same('a key', { project: p }, [101])
  })

  it('that began in a still stretch of its film, on the picture that comes next', async () => {
    // From 2.5 s: nothing new comes until 5.4 s, and what was there before the cut is not shown.
    const p = project([clip('odd', 0, 200, { inPoint: 75 }), word(120)])
    expect(leftOut(p.clips[0], assetById(p, 'odd')!, 60, FPS)).toBe(30)
    await same('a recording of a still screen', { project: p }, [60, 86])
  })

  /*
   * `setpts` in the 2018 build moves the pictures and not the end of their
   * stream, and a clip that ended before it did lost its last picture or two:
   * a photo went black, words went early. On Windows this is the build's own
   * run; here it is emulated.
   */
  it('that ends in the part, where an end is not re-timed (the 2018 build)', async () => {
    const graphOf = process.platform === 'darwin' ? as2018 : undefined
    for (const fps of [30, 60]) {
      const ends = 6 * fps
      const last = (assetId: string): number => (assetId === 'photo' || assetId === 'word' ? 0 : ends)
      const plays: [string, Clip[]][] = [
        ...['photo', 'r30', 'r24', 'r60'].map((id): [string, Clip[]] => [id, [clip(id, 0, ends, { inPoint: last(id) }), clip('r25', ends, fps)]]),
        ['word', [clip('r25', 0, 7 * fps), clip('word', 0, ends, { trackId: 'v2', inPoint: 0 })]]
      ]
      for (const [name, clips] of plays) {
        const given = project(clips)
        const p = { ...given, settings: { ...given.settings, fps }, assets: given.assets.map((a) => (a.kind === 'video' ? { ...a, durationFrames: 12 * fps } : a)) }
        const begins = { start: 3 * fps, end: ends + 5 }
        const own = p.clips.find((c) => c.assetId === name)!
        expect(leftOut(own, assetById(p, name)!, begins.start, fps), name).toBe(2 * fps)
        expect(await pictures({ project: p }, begins, graphOf), `${name} at ${fps} fps`).toEqual((await pictures({ project: p })).slice(begins.start, begins.end))
      }
    }
    notes.push('the end of a clip inside a part, with an end that is not re-timed: the same')
  })

  it('that stands still, a photo with words over it', async () => {
    const p = project([long('photo', { transitionIn: { id: 'dissolve', durationFrames: 10 } }), clip('r30', 90, 60, { trackId: 'v2', transform: small }), word(200)])
    expect(leftOut(p.clips[0], assetById(p, 'photo')!, 100, FPS)).toBe(60)
    await same('photo', { project: p }, [22, 100, 141, 215, 285])
  })

  it('that changes its speed, its place, its size or its picture as it goes', async () => {
    const key = (values: [number, number][]): { frame: number; value: number; ease: 'linear' }[] => values.map(([frame, value]) => ({ frame, value, ease: 'linear' }))
    const goes: [string, Partial<Clip>, string?][] = [
      ['twice as fast', { speed: 2 }], ['half as fast', { speed: 0.5 }], ['a ramp', { ramp: { from: 0.5, to: 2 } }], ['a freeze', { hold: true }],
      ['a path', { transform: small, path: [{ frame: 0, x: 0, y: 0 }, { frame: 40, x: 0.4, y: 0.2 }, { frame: 70, x: -0.2, y: 0.1 }] }],
      ['keys', { keyframes: { opacity: key([[0, 0.2], [70, 1]]), rotation: key([[0, 0], [70, 40]]) } }],
      ['zoom keys', { keyframes: { zoom: key([[0, 1], [70, 1.6]]) } }],
      ['a camera move', { motion: { kind: 'kenburns', direction: 'in', amount: 0.2 }, inPoint: 0 }, 'photo'],
      ['a shake', { motion: { kind: 'shake', amount: 0.08 }, inPoint: 0 }, 'photo'],
      ['depth', { motion: { kind: 'parallax', direction: 'inRight', amount: 0.2 }, inPoint: 0 }, 'far'],
      ['a moving shape', { mask: { mode: 'reveal', blur: 0, shape: { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.3, height: 0.3, rotation: 0, feather: 0.2, invert: false } }, keyframes: { maskX: key([[0, 0.2], [70, 0.8]]) } }],
      ['drawn words', { inPoint: 0 }, 'drawn'],
      ['a moving print', { inPoint: 0 }, 'print']
    ]
    for (const [name, more, asset = 'r30'] of goes) {
      const p = project([clip('r25', 0, 90), clip(asset, 10, 70, { trackId: 'v2', ...more })])
      expect(leftOut(p.clips[1], assetById(p, asset)!, 80, FPS), name).toBe(0)
      await same(name, { project: p }, [14, 47, 70])
    }
  })

  it('that is steadied, with its motion read or without', async () => {
    const p = project([clip('r30', 0, 70, { steady: true }), clip('r25', 70, 20)])
    const steady = await analyseSteady(p, dir, () => undefined).promise
    await same(`steady (${Object.values(steady)[0].kind})`, { project: p, steady }, [20, 50])
    await same('steady (deshake)', { project: p }, [20, 50])
  })

  it('that is cut out by a word, whose own time is elsewhere', async () => {
    const p = project([clip('card', 0, 100), clip('r30', 10, 80, { trackId: 'v2', matte: { clipId: 'shape' } }), { ...clip('drawn', 0, 30, { trackId: 'v3', matteOnly: true }), id: 'shape' }])
    await same('a filled word', { project: p }, [35, 60])
  })

  it('under a layer of colour, burned-in captions and caption pictures', async () => {
    const color = { brightness: 0.05, contrast: 1.3, saturation: 1.4, lut: { file: at('look.cube'), intensity: 0.5, name: 'look' } } as Clip['color']
    const p = project([clip('r30', 0, 120), clip('card', 20, 70, { trackId: 'v2', adjustment: true, color })])
    await same('a layer of colour', { project: p }, [20, 50, 90])
    await same('captions', { project: p, subtitlesPath: at('captions.ass') }, [18, 30, 57, 80])
    await same('caption pictures', { project: p, captionOverlay: { listPath: at('bake/captions.txt'), y: 120, height: 40 } }, [8, 30, 52, 80])
  })
})

describe('a border in posters', () => {
  it('at the change of two, in the middle of the words that come in, and under a poster that stands', async () => {
    const lines = ['We opened our cafe in March', 'The light was perfect', 'She said yes at last']
    const given = posterProject(lines.join('\n'), { canvas: { width: W, height: H }, clips: [posterClip('talk', 'v1', 0, 200, { inPoint: 10 })] })
    const ready: Project = { ...given, posters: { ...given.posters!, lines: filled(given) } }
    const rows = rowsOf(ready)
    const files = filesFor(rows)
    const got = layPosters(ready, rows, { prints: new Map([...files.prints].map(([key, print]) => [key, { ...print, path: at('near.png') }])), props: new Map([...files.props].map(([key, prop]) => [key, { ...prop, path: at('near.png') }])) }, { newId })
    expect(got.done, got.note).toBe(true)
    let drawn = 0
    const draw = async (w: number, h: number, body: string): Promise<string> => {
      const path = at(`poster-${++drawn}.png`)
      await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toFile(path)
      return path
    }
    const box = (w: number, h: number, scale: number, alpha: number): string => `<rect x="${(w * (1 - 0.6 * scale)) / 2}" y="${h * 0.4}" width="${w * 0.6 * scale}" height="${h * 0.2}" fill="#fff" fill-opacity="${alpha}"/>`
    const notHere = async (): Promise<never> => { throw new Error('not in this film') }
    const bakers: Bakers = {
      moment: notHere, title: notHere, paper: notHere, carousel: notHere, graphic: notHere,
      solid: (spec, _key, w, h) => draw(w, h, `<rect width="${w}" height="${h}" fill="${spec.color}"/>`),
      text: (_spec, _key, w, h) => draw(w, h, box(w, h, 1, 1)),
      textSequence: async (spec, _key, w, h, fps, most) => {
        const animation = textAnimationById(spec.animationId)
        if (!animation) return null
        const frames = Math.min(most, animationFrames(animation, fps, 1))
        const name = `words-${++drawn}`
        for (let i = 0; i < frames; i++) {
          const { scale, alpha } = stepAt(animation, i, fps, 0, 1)
          await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${box(w, h, scale, alpha)}</svg>`)).png().toFile(at(`${name}-${String(i).padStart(4, '0')}.png`))
        }
        return { pattern: at(`${name}-%04d.png`), frames }
      }
    }
    const p: Project = { ...got.project, assets: got.project.assets.map((a) => (a.id === 'film' ? { ...a, path: at('r25.mp4'), width: 192, height: 108 } : a.path.startsWith('/photos/') ? { ...a, path: at('photo.png'), width: 400, height: 300 } : a)) }
    const baked = await bakeForExport(p, { width: W, height: H }, bakers, (c, err) => { throw new Error(`${c.poster?.part}: ${String(err)}`) })
    const firsts = [...new Set(p.clips.filter((c) => c.poster).map((c) => c.start))].sort((a, b) => a - b)
    const change = firsts.find((start) => start > 20)!
    expect(change).toBeDefined()
    await same('posters', { project: baked }, [3, 8, change, change + 3, change + 9])
    await writeNote(dir, ['What was laid across a border between two parts of an export, and where the borders were, in frames.', '', ...notes])
  })
})
