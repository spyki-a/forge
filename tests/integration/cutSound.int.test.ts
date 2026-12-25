import { describe, it, expect, beforeAll } from 'vitest'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, run, outputDir, makeColour, writeNote } from './output'

/*
 * A cut in a compressed sound file starts with its sound.
 *
 * audioSplit.int.test.ts holds the cut to its sample, from a WAV, "so decoding
 * it is exact". An MP3 or an AAC file is not: opened at the cut, its decoder
 * has no packet before that one to lean on, and the export had 25 to 40 ms of
 * silence there from an MP3 and a soft start of 12 to 26 ms from an AAC file
 * (plan.ts `soundRunUp`). The preview, which plays the file through, had
 * neither. A song split in two is rendered whole and split here, and the two
 * files must sound the same through every cut.
 *
 * Noise, not a tone: a tone against itself a few samples off still looks alike.
 */

const W = 160
const H = 120
const RATE = 48000
const FPS = 30
const FRAMES = 150
/** The first is inside the run-up of the file's own start; the others are audioSplit.int's. */
const CUTS = [4, 47, 62, 73]
/** What is looked at after each cut: past the longest silence there was. */
const AFTER = Math.round(0.12 * RATE)

const SOURCES = [
  { name: 'mp3', file: 'song.mp3', args: ['-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k'] },
  // The worst measured: 106 ms were wrong, and 0.1 s of run-up left 15.
  { name: 'a small mp3', file: 'small.mp3', args: ['-ar', '22050', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '32k'] },
  // No noise substitution: the decoder makes that noise up anew each time, so the file would not even match itself.
  { name: 'aac', file: 'song.m4a', args: ['-ar', '44100', '-c:a', 'aac', '-b:a', '128k', '-aac_pns', '0'] },
  { name: 'wav', file: 'song.wav', args: ['-c:a', 'pcm_s16le'] }
]

let dir = ''
let picture = ''

beforeAll(async () => {
  dir = await outputDir('cut-sound')
  picture = await makeColour(join(dir, 'source-picture.mp4'), 'gray', { width: W, height: H }, FRAMES / FPS, FPS)
  await Promise.all(
    SOURCES.map((s) =>
      run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
        '-i', `anoisesrc=color=pink:amplitude=0.4:duration=${FRAMES / FPS}:sample_rate=${RATE}:seed=4`, ...s.args, join(dir, s.file)])
    )
  )
  await writeNote(dir, [
    `Noise in four kinds of file, each split at frames ${CUTS.join(', ')} (30 fps), against the same clip whole.`,
    '',
    'Before the fix every cut in the mp3 opened with 25 to 40 ms of silence.'
  ])
}, 300_000)

const base = {
  volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}

function project(source: (typeof SOURCES)[number], sound: Clip[]): Project {
  const asset = (id: string, path: string, kind: MediaAsset['kind']): MediaAsset => ({
    id, path, name: id, kind, durationFrames: FRAMES,
    width: kind === 'video' ? W : null, height: kind === 'video' ? H : null, fps: kind === 'video' ? FPS : null,
    hasVideo: kind === 'video', hasAudio: kind === 'audio', size: 1
  })
  return {
    ...emptyProject(),
    settings: { width: W, height: H, fps: FPS, sampleRate: RATE },
    assets: [asset('pic', picture, 'video'), asset('song', join(dir, source.file), 'audio')],
    clips: [{ id: 'bg', assetId: 'pic', trackId: 'v1', start: 0, duration: FRAMES, inPoint: 0, ...base }, ...sound]
  }
}

const song = (over: Partial<Clip> = {}): Clip => ({ id: 'song', assetId: 'song', trackId: 'a1', start: 0, duration: FRAMES, inPoint: 0, ...base, ...over })

function splitAt(clip: Clip, frames: number[]): Clip[] {
  const out: Clip[] = []
  let rest = clip
  for (const frame of frames) {
    const pair = splitClip(rest, frame)
    if (!pair) throw new Error(`splitClip refused frame ${frame}`)
    out.push(pair[0])
    rest = { ...pair[1], id: `after-${frame}` }
  }
  return [...out, rest]
}

/**
 * The left channel of the export's sound, as the mix hands it to the encoder:
 * AAC makes some of its noise up, and two files with the same sound in them
 * came back 28 dB apart.
 */
async function heard(p: Project, name: string): Promise<Float32Array> {
  const file = join(dir, `${name}.mov`)
  const { args } = buildRenderPlan({ project: p, outputPath: file })
  const plain: Record<string, string> = { aac: 'pcm_f32le', mp4: 'mov' }
  expect(args.filter((a) => a in plain)).toEqual(['aac', 'mp4'])
  await run(FFMPEG, args.map((a) => plain[a] ?? a), { maxBuffer: 32 * 1024 * 1024 })
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-f', 'f32le', '-c:a', 'pcm_f32le', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }
  )
  const bytes = stdout as unknown as Buffer
  return Float32Array.from({ length: bytes.length >> 2 }, (_, i) => bytes.readFloatLE(i * 4))
}

/** How far a stretch is from what it should be, in dB under it: 0 is silence, or another sound. */
function apart(x: Float32Array, truth: Float32Array, from: number, length: number): number {
  let wrong = 0
  let all = 0
  for (let i = from; i < from + length; i++) {
    wrong += (x[i] - truth[i]) ** 2
    all += truth[i] ** 2
  }
  return 10 * Math.log10(wrong / all + 1e-12)
}

describe('a cut in a sound file', () => {
  it.each(SOURCES)('is not heard in the export: $name', async (source) => {
    const [whole, split] = await Promise.all([
      heard(project(source, [song()]), `${source.name}-whole`),
      heard(project(source, splitAt(song(), CUTS)), `${source.name}-split`)
    ])
    const measured = CUTS.map((frame) => +apart(split, whole, Math.round((frame / FPS) * RATE), AFTER).toFixed(1))
    const worst = Math.max(...measured)
    expect(worst, `the ${(AFTER * 1000) / RATE} ms after each cut against the whole, in dB: ${measured.join(', ')}`).toBeLessThan(-60)
  }, 300_000)

  it('keeps its place and its start on a clip that is sped up', async () => {
    // The same stretch from both files: the MP3's must start as the WAV's does, not late, and not quieter.
    const fast = [song({ start: 30, duration: 60, inPoint: 45, speed: 1.5 })]
    const [mp3, wav] = await Promise.all([
      heard(project(SOURCES[0], fast), 'fast-mp3'),
      heard(project(SOURCES[3], fast), 'fast-wav')
    ])
    const level = (x: Float32Array, from: number, to: number): number => {
      let e = 0
      // One sound is not padded: the file's ends with the clip.
      for (let i = from; i < to; i++) e += (x[i] ?? 0) ** 2
      return 10 * Math.log10(e / (to - from) + 1e-12)
    }
    expect(level(mp3, 0, RATE)).toBeLessThan(-100)
    for (const [from, to] of [[0, 960], [960, 1920], [RATE * 2 - 1920, RATE * 2 - 960]]) {
      const [a, b] = [level(mp3, RATE + from, RATE + to), level(wav, RATE + from, RATE + to)]
      expect(Math.abs(a - b), `samples ${from} to ${to}: ${a.toFixed(1)} dB from the mp3, ${b.toFixed(1)} from the wav`).toBeLessThan(2)
    }
    expect(level(mp3, RATE * 3 + 1024, RATE * 3 + 9600)).toBeLessThan(-100)
  }, 300_000)
})
