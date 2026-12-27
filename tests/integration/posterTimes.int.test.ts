import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { clockOf } from '@shared/posters/clock'
import { layPosters } from '@shared/posters/lay'
import { bakeForExport, type Bakers } from '@shared/render/exportBake'
import { buildRenderPlan } from '@shared/render/plan'
import { animationFrames, stepAt, textAnimationById } from '@shared/render/textAnimation'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { clipEnd, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { clip, filesFor, filled, newId, project, rowsOf } from '../fixtures/posters/laid'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * Posters on a song and on a voice, exported, and the FILE asked: the frames
 * where the picture changes against the moments the sound in it begins. Both
 * are read from the export, so a frame lost anywhere between the plan and the
 * file is one here too.
 *
 * There is no canvas in node, so the words and the cards are drawn by
 * stand-ins: the big words as one bar that comes in at the size and the
 * strength their zoom gives them, the grounds in two plain colours in turn,
 * and all that is not looked at as nothing.
 */
const W = 180
const H = 320
const FPS = 30
const RATE = 8000
/** The bar of the big words, at rest. */
const BAR = 80
const GROUNDS = ['#00a000', '#0000c8']
const LINES = [
  'We opened our cafe in March', 'The light was perfect', 'She said yes at last', 'We shot forty weddings last year',
  'Our team never sleeps in December', 'Come and see us tomorrow', 'It rained the whole day', 'Good coffee is free'
]
let dir = ''

/** Tones at these moments, as a WAV: a tenth of a second and less each, so that every one of them begins out of silence. */
async function sounds(name: string, at: readonly number[], seconds: number, long: number): Promise<string> {
  const rate = 48_000
  const samples = Buffer.alloc(44 + seconds * rate * 2)
  samples.write('RIFF', 0)
  samples.writeUInt32LE(samples.length - 8, 4)
  samples.write('WAVEfmt ', 8)
  samples.writeUInt32LE(16, 16)
  samples.writeUInt16LE(1, 20)
  samples.writeUInt16LE(1, 22)
  samples.writeUInt32LE(rate, 24)
  samples.writeUInt32LE(rate * 2, 28)
  samples.writeUInt16LE(2, 32)
  samples.writeUInt16LE(16, 34)
  samples.write('data', 36)
  samples.writeUInt32LE(samples.length - 44, 40)
  for (const ms of at) {
    const first = Math.round((ms / 1000) * rate)
    for (let i = 0; i < long * rate; i++) samples.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 1000 * i) / rate) * 20_000), 44 + (first + i) * 2)
  }
  const path = join(dir, name)
  await writeFile(path, samples)
  return path
}

const draw = async (name: string, width: number, height: number, inside: string): Promise<string> => {
  const path = join(dir, name)
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inside}</svg>`)).png().toFile(path)
  return path
}
const notHere = async (): Promise<never> => { throw new Error('not in this film') }
const bakers = (big: ReadonlySet<string>): Bakers => ({
  moment: notHere, title: notHere, paper: notHere, carousel: notHere, graphic: notHere,
  solid: (spec, key, w, h) => draw(`${key}.png`, w, h, spec.shape ? '' : `<rect width="${w}" height="${h}" fill="${spec.color}"/>`),
  text: (spec, key, w, h) => draw(`${key}.png`, w, h, big.has(spec.content) ? bar(w, h, 1, 1) : ''),
  textSequence: async (spec, key, w, h, fps, most) => {
    const animation = textAnimationById(spec.animationId)
    if (!animation) return null
    const frames = Math.min(most, animationFrames(animation, fps, 1))
    for (let i = 0; i < frames; i++) {
      const { scale, alpha } = stepAt(animation, i, fps, 0, 1)
      await draw(`${key}-${String(i).padStart(4, '0')}.png`, w, h, big.has(spec.content) ? bar(w, h, scale, alpha) : '')
    }
    return { pattern: join(dir, `${key}-%04d.png`), frames }
  }
})
const bar = (w: number, h: number, scale: number, alpha: number): string =>
  `<rect x="${(w - BAR * scale) / 2}" y="${h / 2 - 10 * scale}" width="${BAR * scale}" height="${20 * scale}" fill="#ff00ff" fill-opacity="${alpha}"/>`

interface Seen {
  /** Where each poster is first seen. */
  cuts: number[]
  /** Where each poster's big words are first at their size. */
  whole: number[]
  /** Where a sound begins after a silence. */
  begins: number[]
}
/** Lays the lines on this sound, exports them and looks at the file. */
async function filmed(name: string, given: Project, clock: ReturnType<typeof clockOf>): Promise<{ laid: Project; seen: Seen }> {
  const ready: Project = { ...given, posters: { ...given.posters!, lines: filled(given) } }
  const rows = rowsOf(ready)
  const files = filesFor(rows)
  const nothing = await draw(`${name}-nothing.png`, 40, 60, '')
  const got = layPosters(ready, rows, { prints: new Map([...files.prints].map(([key, print]) => [key, { ...print, path: nothing }])), props: new Map([...files.props].map(([key, prop]) => [key, { ...prop, path: nothing }])) }, { newId, clock })
  expect(got.done, got.note).toBe(true)
  const laid = got.project
  const order = laid.posters!.lines.map((l) => l.id)
  const shown: Project = { ...laid, clips: laid.clips.map((c) => (c.poster?.part === 'ground' && c.solid ? { ...c, solid: { ...c.solid, color: GROUNDS[order.indexOf(c.poster.line) % 2] } } : c)) }
  const big = laid.clips.filter((c) => c.poster?.part === 'big')
  const out = join(dir, `${name}.mp4`)
  const baked = await bakeForExport(shown, { width: W, height: H }, bakers(new Set(big.map((c) => c.text!.content))), (c, err) => { throw new Error(`${c.poster?.part}: ${String(err)}`) })
  const plan = buildRenderPlan({ project: baked, outputPath: out, crf: 16, preset: 'ultrafast' })
  await run(FFMPEG, plan.args, { maxBuffer: 1 << 26 })
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', out, '-an', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 28 })
  const heard = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', out, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 26 })
  return { laid, seen: look(stdout as unknown as Buffer, heard.stdout as unknown as Buffer, order, big) }
}

function look(film: Buffer, sound: Buffer, order: readonly string[], big: readonly Clip[]): Seen {
  const frames = film.length / (W * H * 3)
  expect(Number.isInteger(frames)).toBe(true)
  /** How much of a frame is this ground: the greener or the bluer of the two. */
  const share = (frame: number, ground: number): number => {
    let n = 0
    for (let i = frame * W * H * 3, end = i + W * H * 3; i < end; i += 3 * 7) {
      const [r, g, b] = [film[i], film[i + 1], film[i + 2]]
      if (r < 90 && (ground === 0 ? g > 100 && b < 70 : b > 130 && g < 70)) n++
    }
    return (n * 7) / (W * H)
  }
  const wide = (frame: number): number => {
    let n = 0
    for (let x = 0, i = (frame * H + H / 2) * W * 3; x < W; x++, i += 3) if (film[i] > 150 && film[i + 1] < 110 && film[i + 2] > 150) n++
    return n
  }
  const cuts = [0]
  for (let i = 1; i < order.length; i++) {
    let at = cuts[i - 1] + 10
    while (at < frames && share(at, i % 2) < 0.04) at++
    cuts.push(at)
  }
  const whole = big.map((c) => {
    const i = order.indexOf(c.poster!.line)
    const last = (cuts[i + 1] ?? clipEnd(c)) - 2
    const rest = wide(last)
    expect(Math.abs(rest - BAR), `the bar of line ${i + 1}, at rest`).toBeLessThan(4)
    for (let at = cuts[i] + 1; at < last; at++) if (wide(at) > 0 && wide(at) <= rest * 1.04) return at
    return NaN
  })
  const begins: number[] = []
  let quiet = RATE
  for (let i = 0; i < sound.length / 2; i++) {
    if (Math.abs(sound.readInt16LE(i * 2)) < 1500) { quiet++; continue }
    if (quiet > RATE * 0.03) begins.push((i / RATE) * FPS)
    quiet = 0
  }
  return { cuts, whole, begins }
}

const audio = (id: string, path: string, seconds: number): MediaAsset => ({ id, path, name: basename(path), kind: 'audio', durationFrames: seconds * FPS, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 9 })
const nearest = (to: number, all: readonly number[]): number => Math.min(...all.map((at) => Math.abs(at - to)))
const small = (): Project => project(LINES.join('\n'), { canvas: { width: W, height: H } })

beforeAll(async () => {
  dir = await outputDir('poster-times')
  await writeNote(dir, [
    'Eight posters on a click track of 120 beats a minute (song.mp4), and on tones where the words of a voice would be (voice.mp4).',
    '',
    'The grounds are two colours in turn and the big words are the bar. A ground changes on a click, and the bar is as wide as it',
    'stays two frames after one at the latest; in voice.mp4 a ground comes .1 s before the first tone of its line.'
  ])
})

describe('eight posters exported', () => {
  it('on a click track of 120 beats: each ground changes within a frame of a click, each big word is at its size within two', async () => {
    const clicks = Array.from({ length: 59 }, (_, i) => 500 + i * 500)
    const path = await sounds('clicks.wav', clicks, 30, 0.05)
    const p = small()
    const song: Project = { ...p, assets: [...p.assets, audio('song', path, 30)], clips: [clip('song-1', 'a1', 0, 30 * FPS, { assetId: 'song' })] }
    const analysis = { bpm: 120, beats: clicks, downbeats: clicks.filter((_, i) => i % 4 === 0), tiers: clicks.map(() => 2), drops: [], buildups: [], sections: [], durationMs: 30_000 }
    const { seen } = await filmed('song', song, clockOf(song, () => ({ of: analysis, fromMs: 0 })))
    expect(seen.begins.length).toBeGreaterThan(20)
    for (const [i, cut] of seen.cuts.entries()) if (i > 0) expect(nearest(cut, seen.begins), `the cut to poster ${i + 1}, at frame ${cut}`).toBeLessThanOrEqual(1)
    expect(seen.whole.length).toBeGreaterThanOrEqual(6)
    for (const at of seen.whole) expect(nearest(at, seen.begins), `the big word whole at frame ${at}`).toBeLessThanOrEqual(2)
  })

  it('on a song that a verse was cut out of, and whose drop comes between two beats: every ground changes on what is heard, the one at the drop with it, and the film ends with the posters', async () => {
    const clicks = Array.from({ length: 79 }, (_, i) => 500 + i * 500)
    // The sound comes in 200 ms before the beat that the tracker put the drop on.
    const [drop, hit] = [9500, 9300]
    const path = await sounds('cut.wav', [...clicks.filter((ms) => ms !== drop), hit].sort((a, b) => a - b), 40, 0.05)
    const p = small()
    const pieces = [clip('song-1', 'a1', 0, 5 * FPS, { assetId: 'song' }), clip('song-2', 'a1', 5 * FPS, 40 * FPS - 187, { assetId: 'song', inPoint: 187 })]
    const song: Project = { ...p, posters: { ...p.posters!, songs: ['song'] }, assets: [...p.assets, audio('song', path, 40)], clips: pieces }
    const analysis = { bpm: 120, beats: clicks, downbeats: clicks.filter((_, i) => i % 4 === 2), tiers: clicks.map(() => 2), drops: [{ ms: drop, score: 1, hitMs: hit }], buildups: [], sections: [], durationMs: 40_000 }
    const { laid, seen } = await filmed('cut', song, clockOf(song, () => ({ of: analysis, fromMs: 0 })))
    for (const [i, cut] of seen.cuts.entries()) if (i > 0) expect(nearest(cut, seen.begins), `the cut to poster ${i + 1}, at frame ${cut}`).toBeLessThanOrEqual(1)
    const jump = 5 * FPS + (hit / 1000) * FPS - 187
    expect(nearest(jump, seen.cuts), `no cut on the drop at ${jump}: ${seen.cuts}`).toBeLessThanOrEqual(1)
    expect(Math.max(...laid.clips.map(clipEnd))).toBe(Math.max(...laid.clips.filter((c) => c.poster).map(clipEnd)))
  })

  it('on a voice: each ground is there when its line begins, .1 s before it at most a frame off, and its big word is whole within two of the word', async () => {
    let at = 900
    const words = LINES.flatMap((line, l) => {
      const own = line.split(' ').map((text, i): Word & { line: number } => {
        // Somebody thinks in the middle of a line, longer than between two.
        if (l === 4 && i === 3) at += 700
        const startMs = at
        at += 310
        return { index: 0, text, startMs, endMs: startMs + 200, confidence: 0.9, line: l }
      })
      at += 540
      return own
    }).map((w, index) => ({ ...w, index }))
    const path = await sounds('voice.wav', words.map((w) => w.startMs), 30, 0.2)
    const p = small()
    const voice: Project = {
      ...p, assets: [...p.assets, audio('take', path, 30)], tracks: p.tracks.map((t) => (t.id === 'a1' ? { ...t, dialogue: true } : t)), clips: [clip('take-1', 'a1', 0, 30 * FPS, { assetId: 'take' })],
      transcripts: { take: { assetId: 'take', language: 'en', model: 'made up', durationMs: 30_000, words, segments: segmentIntoSentences(words) } }
    }
    const { laid, seen } = await filmed('voice', voice, clockOf(voice))
    // Every word is heard in the file, where it was said.
    expect(seen.begins).toHaveLength(words.length)
    for (const [i, cut] of seen.cuts.entries()) {
      const first = words.findIndex((w) => w.line === i)
      if (i > 0) expect(Math.abs(cut - (seen.begins[first] - 0.1 * FPS)), `poster ${i + 1}, at frame ${cut}`).toBeLessThanOrEqual(1)
    }
    const big = laid.clips.filter((c) => c.poster?.part === 'big')
    expect(big.length).toBeGreaterThanOrEqual(6)
    for (const [n, c] of big.entries()) {
      const line = laid.posters!.lines.findIndex((l) => l.id === c.poster!.line)
      const says = c.text!.content.toLowerCase().split(/\s+/)[0]
      const word = words.findIndex((w) => w.line === line && w.text.toLowerCase() === says)
      expect(word, says).toBeGreaterThanOrEqual(0)
      // A word that begins between two frames is on the later one.
      expect(Math.abs(seen.whole[n] - Math.round(seen.begins[word])), `“${says}” whole at frame ${seen.whole[n]}`).toBeLessThanOrEqual(2)
    }
  })
})
