import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, run, outputDir, makeColour } from './output'

/*
 * Where the 2018 Windows ffmpeg puts a sound file's sound when it is opened
 * inside the file: a measurement. cutSound.int's AAC case and split.int are
 * red there and green on the Mac (run 51847041999). It fails on Windows on
 * purpose, because a failure's message is what can be read of a run there, and
 * it goes out again with the answer.
 */

const RATE = 48000
const SECONDS = 5
const FPS = 30

const pcm = (b: Buffer): Float32Array => Float32Array.from({ length: b.length >> 2 }, (_, i) => b.readFloatLE(i * 4))

/** Where in the truth `x` from `at` belongs, against where it should be, in samples, and how sure that is in dB. */
function lag(x: Float32Array, at: number, truth: Float32Array, place: number, n = 1500): string {
  if (x.length < at + n) return `short(${x.length})`
  let best = [0, Infinity]
  let all = 0
  for (let i = 0; i < n; i++) all += x[at + i] ** 2
  for (let l = -3500; l <= 3500; l++) {
    const from = place + l
    if (from < 0 || from + n > truth.length) continue
    let d = 0
    for (let i = 0; i < n && d < best[1]; i++) d += (x[at + i] - truth[from + i]) ** 2
    if (d < best[1]) best = [l, d]
  }
  return `${best[0]}(${(10 * Math.log10(best[1] / all + 1e-12)).toFixed(0)}dB)`
}

/** Each 5 ms of the first 50, in dB against the truth there. */
const opening = (x: Float32Array, at: number, truth: Float32Array, place: number): string =>
  Array.from({ length: 10 }, (_, k) => {
    let a = 1e-9
    let b = 1e-9
    for (let i = k * 240; i < (k + 1) * 240; i++) {
      a += (x[at + i] ?? 0) ** 2
      b += (truth[place + i] ?? 0) ** 2
    }
    return (10 * Math.log10(a / b)).toFixed(0)
  }).join(' ')

describe('a sound file opened inside, measured', () => {
  it('is reported', async () => {
    const dir = await outputDir('cut-probe')
    const noise = join(dir, 'noise.wav')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.4:duration=${SECONDS}:sample_rate=${RATE}:seed=4`, '-c:a', 'pcm_s16le', noise])
    const picture = await makeColour(join(dir, 'p.mp4'), 'gray', { width: 160, height: 120 }, SECONDS, FPS)
    const aac = ['-c:a', 'aac', '-b:a', '128k', '-aac_pns', '0']
    const make: [string, string[], string][] = [
      ['m4a44', ['-i', noise, '-ar', '44100', ...aac], 'a44.m4a'],
      ['m4a48', ['-i', noise, ...aac], 'a48.m4a'],
      ['adts', ['-i', noise, '-ar', '44100', ...aac], 'a.aac'],
      ['mp3', ['-i', noise, '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k'], 'a.mp3'],
      ['opus', ['-i', noise, '-c:a', 'libopus', '-b:a', '128k'], 'a.webm'],
      ['mp4av', ['-i', noise, '-i', picture, '-map', '1:v', '-map', '0:a', '-c:v', 'copy', ...aac], 'av.mp4']
    ]
    await Promise.all(make.map(([, args, file]) => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args, join(dir, file)])))
    const file = (name: string): string => join(dir, make.find((m) => m[0] === name)![2])

    const raw = async (args: string[]): Promise<Float32Array> => {
      const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args, '-f', 'f32le', '-c:a', 'pcm_f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 })
      return pcm(stdout as unknown as Buffer)
    }
    const truth = await raw(['-i', noise, '-af', 'pan=mono|c0=c0'])

    // One input opened as an export opens it: where its clock starts, where its sound is from, how it opens.
    const opened = async (name: string, options: string[], ss: string | null): Promise<string> => {
      const { stdout, stderr } = await run(
        FFMPEG,
        ['-hide_banner', '-nostats', ...options, ...(ss === null ? [] : ['-ss', ss]), '-t', '1', '-i', file(name), '-vn',
          '-af', `ashowinfo,aresample=${RATE},pan=mono|c0=c0`, '-f', 'f32le', '-c:a', 'pcm_f32le', 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
      )
      const x = pcm(stdout as unknown as Buffer)
      const frames = [...String(stderr).matchAll(/ n:\s*\d+ pts:\s*(-?\w+) .*?nb_samples:\s*(\d+)/g)].slice(0, 2).map((f) => `${f[1]}+${f[2]}`)
      const place = Math.round(Number(ss ?? 0) * RATE)
      return `${name}${options.length ? ` ${options.join(' ')}` : ''} ss ${ss ?? 'none'}: pts ${frames.join(' ')} | n ${x.length} | lag ${lag(x, 7200, truth, place + 7200)} | ${opening(x, 0, truth, place)}`
    }
    const TIMES = [null, '0', '0.133333', '1.3', '1.5']
    const first = await Promise.all(['m4a44', 'm4a48', 'mp3'].flatMap((name) => TIMES.map((ss) => opened(name, [], ss))))
    const second = await Promise.all([
      ...['adts', 'opus', 'mp4av'].flatMap((name) => TIMES.map((ss) => opened(name, [], ss))),
      ...[['-ignore_editlist', '1'], ['-advanced_editlist', '0'], ['-seek_streams_individually', '0']].flatMap((o) => [null, '0', '1.3'].map((ss) => opened('m4a44', o, ss)))
    ])

    // The export itself, whole and split at 1.5 s, from each file: where the sound is after 0.5 s and 0.2 s after the cut, and how it opens at both.
    const base = { volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
    const exported = async (name: string, how: string, change: (args: string[]) => string[]): Promise<string> => {
      const video = name === 'mp4av'
      const asset: MediaAsset = { id: 's', path: file(name), name: 's', kind: video ? 'video' : 'audio', durationFrames: SECONDS * FPS, width: video ? 160 : null, height: video ? 120 : null, fps: video ? FPS : null, hasVideo: video, hasAudio: true, size: 1 }
      const pic: MediaAsset = { ...asset, id: 'pic', path: picture, kind: 'video', width: 160, height: 120, fps: FPS, hasVideo: true, hasAudio: false }
      const whole: Clip = { id: 'c', assetId: 's', trackId: video ? 'v1' : 'a1', start: 0, duration: SECONDS * FPS, inPoint: 0, ...base }
      const pair = splitClip(whole, 45)!
      const heard = async (clips: Clip[], tag: string): Promise<Float32Array> => {
        const p: Project = {
          ...emptyProject(), settings: { width: 160, height: 120, fps: FPS, sampleRate: RATE }, assets: [asset, pic],
          clips: video ? clips : [{ ...whole, id: 'bg', assetId: 'pic', trackId: 'v1' }, ...clips]
        }
        const out = join(dir, `${name}-${how}-${tag}.mov`)
        const plain: Record<string, string> = { aac: 'pcm_f32le', mp4: 'mov' }
        await run(FFMPEG, change(buildRenderPlan({ project: p, outputPath: out }).args).map((a) => plain[a] ?? a), { maxBuffer: 32 * 1024 * 1024 })
        return raw(['-i', out, '-map', '0:a:0', '-af', 'pan=mono|c0=c0'])
      }
      const [w, s] = await Promise.all([heard([whole], 'whole'), heard([pair[0], { ...pair[1], id: 'd' }], 'split')])
      const cut = 1.5 * RATE
      return `${name} ${how}: whole lag ${lag(w, 24000, truth, 24000)} opens ${opening(w, 0, truth, 0)} | split lag ${lag(s, 24000, truth, 24000)}, after ${lag(s, cut + 9600, truth, cut + 9600)} opens ${opening(s, cut, truth, cut)}`
    }
    const asBuilt = (a: string[]): string[] => a
    // As it was before the run-up: opened at the cut, nothing taken off.
    const before = (a: string[]): string[] => a.map((x, i) => (a[i - 1] === '-ss' && x === '1.300000' ? '1.500000' : a[i - 1] === '-t' && x === '3.700000' ? '3.500000' : x.replace(/,atrim=start=0\.200000,asetpts=PTS-9600/g, '')))
    const third = await Promise.all([
      ...['m4a44', 'mp3', 'adts', 'opus'].map((name) => exported(name, 'built', asBuilt)),
      ...['m4a44', 'mp3', 'adts'].map((name) => exported(name, 'before', before)),
      exported('mp4av', 'built', asBuilt)
    ])
    const version = (await run(FFMPEG, ['-version'])).stdout.split('\n')[0]
    const report = [version, ...first].join('\n')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(dir, 'report.txt'), [report, ...second, ...third].join('\n'))
    void readFile
    const parts = [report, second.join('\n'), third.join('\n')]
    expect.soft(process.platform === 'win32' ? parts[0] : '', parts[0]).toBe('')
    expect.soft(process.platform === 'win32' ? parts[1] : '', parts[1]).toBe('')
    expect.soft(process.platform === 'win32' ? parts[2] : '', parts[2]).toBe('')
  }, 300_000)
})
