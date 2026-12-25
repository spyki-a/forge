import { describe, it } from 'vitest'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, run, outputDir, makeColour, makeTone, meanVolumeDb } from './output'
import { ciWarning } from './helperDiag'

/*
 * What the 2018 Windows ffmpeg does to a drawn line's sound at a cut: a
 * measurement, asserting nothing. split.int.test.ts read 0.6 dB between the
 * whole clip and the split one in the quarter second after the cut there, and
 * 0.02 dB on the Mac (run 51838755663). It goes out again with the answer.
 */

const FPS = 30
const FRAMES = 120
const LINE = 'asetnsamples=n=256:p=0,'
const base = { transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }

const VARIANTS: Record<string, (graph: string) => string> = {
  without: (g) => g.replaceAll(LINE, ''),
  asBuilt: (g) => g,
  n1024: (g) => g.replaceAll(LINE, 'asetnsamples=n=1024:p=0,'),
  restamped: (g) => g.replaceAll(LINE, `asetpts=N/SR/TB,${LINE}`),
  padded: (g) => g.replaceAll(LINE, 'asetnsamples=n=256:p=1,'),
  resampledAfter: (g) => g.replaceAll(LINE, `${LINE}aresample=48000,`)
}

describe('a cut on a drawn line, measured', () => {
  it('is reported', async () => {
    const dir = await outputDir('cut-probe')
    const picture = await makeColour(join(dir, 'p.mp4'), 'blue', { width: 320, height: 240 }, 4, FPS)
    const m4a = await makeTone(join(dir, 't.m4a'), 440, 4)
    const wav = join(dir, 't.wav')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4:sample_rate=48000', wav])
    const asset = (id: string, path: string, kind: MediaAsset['kind'], hasAudio: boolean): MediaAsset => ({
      id, path, name: id, kind, durationFrames: FRAMES, width: 320, height: 240, fps: FPS, hasVideo: kind === 'video', hasAudio, size: 1
    })
    const ramp: Clip = {
      id: 'tone', assetId: 'tone', trackId: 'a1', start: 0, duration: FRAMES, inPoint: 0, volume: 1, ...base,
      keyframes: { volume: [{ frame: 0, value: 1 }, { frame: FRAMES, value: 0.1 }] }
    }
    const project = (sound: string, clips: Clip[]): Project => ({
      ...emptyProject(),
      settings: { width: 320, height: 240, fps: FPS, sampleRate: 48000 },
      assets: [asset('pic', picture, 'video', false), asset('tone', sound, 'audio', true)],
      clips: [{ id: 'bg', assetId: 'pic', trackId: 'v1', start: 0, duration: FRAMES, inPoint: 0, volume: 1, ...base }, ...clips]
    })
    const [left, right] = splitClip(ramp, 45)!
    const db = (x: Float32Array, from: number, to: number): number => {
      let e = 0
      for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) e += (x[i] ?? 0) ** 2
      return 10 * Math.log10(e / ((to - from) * 48000) + 1e-12)
    }
    const render = async (sound: string, clips: Clip[], name: string, variant: string): Promise<{ window: number; pcm: Float32Array }> => {
      const file = join(dir, `${name}.mp4`)
      const args = buildRenderPlan({ project: project(sound, clips), outputPath: file }).args.map((a) => (a.includes('volume=') ? VARIANTS[variant](a) : a))
      await run(FFMPEG, args, { maxBuffer: 32 * 1024 * 1024 })
      const raw = `${file}.wav`
      await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_f32le', raw])
      const { readFile } = await import('node:fs/promises')
      const bytes = await readFile(raw)
      const at = bytes.indexOf('data') + 8
      return { window: await meanVolumeDb(file, 1.5, 0.25), pcm: new Float32Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + bytes.length - ((bytes.length - at) % 4))) }
    }
    const lines: string[] = []
    for (const [name, sound] of [['m4a', m4a], ['wav', wav]] as const) {
      const rows = await Promise.all(Object.keys(VARIANTS).map(async (v) => {
        const [whole, split] = await Promise.all([
          render(sound, [ramp], `${name}-${v}-whole`, v),
          render(sound, [left, { ...right, id: 'tone-b' }], `${name}-${v}-split`, v)
        ])
        const fine = Array.from({ length: 14 }, (_, i) => (db(split.pcm, 1.48 + i / 200, 1.485 + i / 200) - db(whole.pcm, 1.48 + i / 200, 1.485 + i / 200)).toFixed(1))
        // How many samples late the sound after the cut is: where it matches the whole one best.
        let best = [0, Infinity]
        for (let lag = -1500; lag <= 1500; lag++) {
          let d = 0
          for (let i = 76_000; i < 77_000; i++) d += (split.pcm[i + lag] - whole.pcm[i]) ** 2
          if (d < best[1]) best = [lag, d]
        }
        return `${name} ${v}: window ${whole.window} ${split.window}; lag ${best[0]}; length ${whole.pcm.length} ${split.pcm.length}; split-whole by 5 ms from 1.48: ${fine.join(' ')}`
      }))
      lines.push(...rows)
    }
    ciWarning(`cut on a drawn line, ${process.platform}`, lines.join('\n'))

    // The right half's own chain, frame by frame, at each step.
    const steps: string[] = []
    const info = async (label: string, chain: string): Promise<void> => {
      const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-ss', '1.5', '-t', '2.5', '-i', m4a, '-af', `${chain}ashowinfo`, '-f', 'null', '-'], { maxBuffer: 32 * 1024 * 1024 })
      const frames = [...stderr.matchAll(/n:\s*(\d+) pts:\s*(-?\w+) pts_time:\s*(\S+) .*?nb_samples:\s*(\d+).*?plane_checksums: \[ (\w+)/g)]
      steps.push(`${label}: ${frames.length} frames, ${frames.reduce((n, f) => n + Number(f[4]), 0)} samples; ${[...frames.slice(0, 4), ...frames.slice(-2)].map((f) => `${f[2]}+${f[4]}`).join(' ')}`)
    }
    const head = 'aformat=sample_fmts=fltp:channel_layouts=stereo,aresample=48000,'
    await info('decoded', '')
    await info('resampled', head)
    await info('cut to 256', head + LINE)
    await info('volume', `${head}${LINE}volume=volume='if(lt(t,1),1,0.5)':eval=frame,`)
    await info('delayed', `${head}${LINE}volume=0.5,adelay=72000S|72000S,`)
    await info('delayed without the cut', `${head}volume=0.5,adelay=72000S|72000S,`)
    await info('delayed, padded, ended', `${head}${LINE}volume=0.5,adelay=72000S|72000S,apad,atrim=end=4,`)
    ciWarning(`the chain after a cut, ${process.platform}`, steps.join('\n'))
  }, 300_000)
})
