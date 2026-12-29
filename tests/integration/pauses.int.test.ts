import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { pausesOf, withoutPauses, type Goes } from '@shared/posters/pauses'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, projectDuration, type Clip, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { createLevels } from '../../src/main/levels'
import { probeImports } from '../../src/main/imports'

/*
 * A talk without its long pauses, exported (src/shared/posters/pauses.ts).
 * Every picture of the made-up video carries its own number, and every word is
 * a chord of its own, so what is seen while a word begins can be read out of
 * the file: at the rates that phones and cameras film in, and at one that
 * changes all the time, as a phone's does in the dark.
 */

const run = promisify(execFile)
const make = (...args: string[]): Promise<unknown> => run(ffmpegInstaller.path, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 26 })
const [W, H, BIT] = [160, 90, 16]
const SOUND = 48000
/** When each word sounds, in seconds, and how long the video is. */
const WORDS = [[1.5, 2.3], [2.42, 3.2], [4.61, 5.4], [5.52, 6.1], [7.43, 8.2], [8.3, 8.9], [10.17, 10.9]]
const SECONDS = 12.3
/** Seven sentences and three pauses between them, one before and one after. */
const PAUSES = 5
const RATES = [
  { name: '30', film: '30', rate: 30, fps: 30 },
  { name: '29.97', film: '30000/1001', rate: 30000 / 1001, fps: 30 },
  { name: '25', film: '25', rate: 25, fps: 25 },
  { name: '23.976', film: '24000/1001', rate: 24000 / 1001, fps: 24 },
  { name: 'a rate that changes', film: '30', rate: 30, fps: 30, drops: "select='not(eq(mod(n,7),3)+eq(mod(n,11),5)+between(mod(n,90),40,44))'," }
]

let dir = ''
const at = (name: string): string => join(dir, name)
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge pauses '))
  let seed = 7
  const noise = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1
  const sound = new Int16Array(Math.round(SECONDS * SOUND))
  for (let i = 0; i < sound.length; i++) {
    const t = i / SOUND
    const word = WORDS.findIndex(([from, to]) => t >= from && t < to)
    // A room at -54 dB with a hum under it, as rooms have, and three notes that are no octaves of each other.
    sound[i] = Math.round(32767 * (noise() * 0.0035 + 0.015 * Math.sin(2 * Math.PI * 47 * t) + (word < 0 ? 0 : [210, 463, 1187].reduce((sum, hz, k) => sum + 0.09 * Math.sin(2 * Math.PI * (hz + 37 * word * (k + 1)) * (t - WORDS[word][0])), 0))))
  }
  await writeFile(at('voice.raw'), Buffer.from(sound.buffer))
}, 60_000)
afterAll(() => rm(dir, { recursive: true, force: true }).catch(() => undefined))

/** Its number in black and white, the lowest bit on the left. */
const NUMBERED = `geq=lum='if(mod(floor(N/pow(2,floor(X/${BIT}))),2),235,16)':cb=128:cr=128`

const transcript: Transcript = {
  assetId: 'talk', language: 'en', model: 'made up', durationMs: SECONDS * 1000, segments: [],
  // As a transcriber times them: every other one begins in the silence before it.
  words: WORDS.map(([from, to], index) => ({ index, text: `word${index}`, startMs: (index % 2 ? from : Math.max(0, from - 0.9)) * 1000, endMs: to * 1000, confidence: 0.9 }))
}

async function filmOf({ film, fps, drops = '' }: (typeof RATES)[number], name: string): Promise<{ p: Project; goes: readonly Goes[]; after: Project }> {
  await make('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${film}:d=${SECONDS},format=yuv420p`, '-f', 's16le', '-ar', `${SOUND}`, '-ac', '1', '-i', at('voice.raw'), '-vf', `${NUMBERED},${drops}setsar=1`, ...(drops ? ['-vsync', 'vfr'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', at(name))
  const { assets } = await probeImports([at(name)], fps)
  const asset = { ...assets[0], id: 'talk' }
  const base = emptyProject()
  const talk: Clip = { id: 'clip', assetId: 'talk', trackId: base.tracks.find((t) => t.kind === 'video')!.id, start: 0, duration: asset.durationFrames, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  const p: Project = { ...base, settings: { ...base.settings, width: W, height: H, fps, sampleRate: SOUND, loudness: undefined }, assets: [asset], clips: [talk], transcripts: { talk: transcript } }
  const is = pausesOf(p, new Map([['talk', await createLevels().read({ id: 'a', path: asset.path })]]))
  return { p, goes: is.goes, after: withoutPauses(p, is).project }
}

/** The number of every picture of the export, and its sound. */
async function exported(p: Project, name: string): Promise<{ numbers: number[]; sound: Float32Array }> {
  await run(ffmpegInstaller.path, buildRenderPlan({ project: p, outputPath: at(`${name}.mp4`), crf: 16, preset: 'ultrafast' }).args, { maxBuffer: 1 << 26 })
  await make('-i', at(`${name}.mp4`), '-map', '0:v', '-f', 'rawvideo', '-pix_fmt', 'gray', at('seen.raw'), '-map', '0:a', '-f', 's16le', '-ac', '1', '-ar', `${SOUND}`, at('heard.raw'))
  const { readFile } = await import('node:fs/promises')
  const [seen, heard] = [await readFile(at('seen.raw')), await readFile(at('heard.raw'))]
  const numbers = Array.from({ length: seen.length / (W * H) }, (_, frame) =>
    Array.from({ length: W / BIT }, (_, bit) => (seen[frame * W * H + (H >> 1) * W + bit * BIT + (BIT >> 1)] > 128 ? 2 ** bit : 0)).reduce((a, b) => a + b, 0))
  return { numbers, sound: Float32Array.from({ length: heard.length >> 1 }, (_, i) => heard.readInt16LE(i * 2) / 32768) }
}
const rms = (sound: Float32Array, from: number, seconds: number): number => {
  const [a, n] = [Math.round(from * SOUND), Math.round(seconds * SOUND)]
  let sum = 0
  for (let i = a; i < a + n; i++) sum += (sound[i] ?? 0) ** 2
  return Math.sqrt(sum / n)
}
/** Where each word begins: over the room after a tenth of a second under it. */
function begins(sound: Float32Array): number[] {
  const out: number[] = []
  let quiet = SOUND
  for (let i = 0; i < sound.length; i++) {
    if (Math.abs(sound[i]) < 0.02) quiet++
    else {
      if (quiet > 0.05 * SOUND) out.push(i / SOUND)
      quiet = 0
    }
  }
  return out
}
/** How alike two stretches of sound are, at the best of a few samples' lag, and by how much the one is late. */
function alike(a: Float32Array, from: number, b: Float32Array, as: number, seconds: number): { is: number; late: number } {
  const [n, x, y] = [Math.round(seconds * SOUND), Math.round(from * SOUND), Math.round(as * SOUND)]
  let best = { is: -1, late: 0 }
  for (let lag = -60; lag <= 60; lag++) {
    let [ab, aa, bb] = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      const [p, q] = [a[x + i] ?? 0, b[y + lag + i] ?? 0]
      ab += p * q
      aa += p * p
      bb += q * q
    }
    const is = ab / Math.sqrt(aa * bb)
    if (is > best.is) best = { is, late: lag / SOUND }
  }
  return best
}

describe('a talk without its long pauses, as a file', () => {
  it.each(RATES)('filmed at $name has every word whole, with its picture, from the first cut to the last', async (one) => {
    const name = one.name.replace(/[^a-z0-9]/g, '-')
    const { p, goes, after } = await filmOf(one, `film ${name}.mp4`)
    expect(goes).toHaveLength(PAUSES)
    const [uncut, cut] = [await exported(p, `uncut ${name}`), await exported(after, `cut ${name}`)]

    // As long as it says, picture and sound.
    expect(Math.abs(cut.numbers.length - projectDuration(after))).toBeLessThanOrEqual(1)
    expect(Math.abs(cut.sound.length / SOUND - projectDuration(after) / one.fps)).toBeLessThan(0.06)

    const [were, are] = [begins(uncut.sound), begins(cut.sound)]
    expect([were.length, are.length]).toEqual([WORDS.length, WORDS.length])
    // What is seen as a word begins is what was filmed then: how late the lips are, in seconds.
    const late = (film: typeof cut, starts: number[]): number[] => starts.map((s, i) => film.numbers[Math.floor(s * one.fps)] / one.rate - WORDS[i][0])
    const [before, now] = [late(uncut, were), late(cut, are)]
    for (const [i, by] of now.entries()) {
      expect(Math.abs(by), `word ${i}`).toBeLessThan(1.5 / one.rate + (one.drops ? 0.17 : 0))
      // And no other than it was in the uncut one, at the last as at the first: a frame is as near as a cut can come.
      expect(Math.abs(by - before[i]), `word ${i} moved`).toBeLessThan(1.1 / one.fps)
    }

    // Its first 80 ms are the ones it had, as loud, and not a millisecond off what the frames say.
    for (const [i, s] of are.entries()) {
      const { is } = alike(uncut.sound, were[i] - 0.005, cut.sound, s - 0.005, 0.08)
      expect(is, `word ${i} begins as it did`).toBeGreaterThan(0.995)
      expect(rms(cut.sound, s, 0.08) / rms(uncut.sound, were[i], 0.08)).toBeCloseTo(1, 1)
    }

    // Where two rooms meet there is neither a click nor a hole. Without the hum, whose wave is longer than the pieces.
    let gone = 0
    const [hiss, was] = [cut.sound, uncut.sound].map((sound) => sound.map((v, i) => v - (sound[i - 1] ?? 0)))
    const room = rms(was, 0.3, 0.8)
    const sharpest = (sound: Float32Array, from: number, seconds: number): number => sound.slice(Math.round(from * SOUND), Math.round((from + seconds) * SOUND)).reduce((most, v, i, all) => (i > 0 ? Math.max(most, Math.abs(v - all[i - 1])) : most), 0)
    for (const { from, to } of goes) {
      const joint = (from - gone) / one.fps
      gone += to - from
      if (joint < 0.03 || joint > projectDuration(after) / one.fps - 0.05) continue
      for (let ms = -20; ms < 20; ms += 5) {
        const heard = rms(hiss, joint + ms / 1000, 0.005) / room
        expect(heard, `at ${joint.toFixed(2)} ${ms} ms`).toBeGreaterThan(0.4)
        expect(heard, `at ${joint.toFixed(2)} ${ms} ms`).toBeLessThan(2)
      }
      // The hum jumps to another place of its wave there, which is a tick.
      expect(sharpest(hiss, joint - 0.002, 0.004) / sharpest(was, 0.3, 0.8), `at ${joint.toFixed(2)}`).toBeLessThan(1.2)
    }
  }, 180_000)
})
