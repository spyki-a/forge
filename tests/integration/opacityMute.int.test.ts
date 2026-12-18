import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, makeTone, meanVolumeDb, outputDir, pixelAt, run, saveFrame, writeNote } from './output'

/*
 * Round 4 of the fine-tuning (docs/POLISH.md), rendered through the bundled
 * ffmpeg and read back, because a graph that builds is not a picture that is
 * right.
 *
 * Item 9: the Opacity slider under opacity keys. The preview multiplies the
 * two (`blend * boxOf.opacity * layer.keyed.opacity`); the export let the keys
 * REPLACE the slider, so a clip at 50% with a key at 100% came out whole. Now
 * the export multiplies too: the same clip comes out at half, the same grey
 * as a 50% clip with no keys, and a clip at 100% with keys is untouched.
 *
 * Item 13: Mute is a flag that wins over a drawn volume line. A muted sound
 * with a line is silence where it sat, and the sound after it still plays.
 */

const W = 64
const H = 48
const FPS = 30
const LENGTH = 12
const rows: string[] = []
let dir = ''
let white = ''

beforeAll(async () => {
  dir = await outputDir('opacity-mute')
  white = join(dir, 'white.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=white:size=${W}x${H}:rate=1:duration=1`, '-frames:v', '1', white])
}, 60_000)

afterAll(async () => {
  if (!dir) return
  await writeNote(dir, [
    'Item 9: a white still over the black canvas at the opacity and keys named; the centre pixel read at 0.2 s.',
    'Item 13: a muted tone with a volume line (0 to 2 s) and an unmuted tone after it (2 to 4 s); mean volume of each half.',
    '',
    ...rows
  ])
})

const plainClip = (over: Partial<Clip>): Clip => ({
  id: 'c', assetId: 'w', trackId: 'v1', start: 0, duration: LENGTH, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

/** The centre pixel's red of a white still at this opacity, with these keys or none. */
async function centre(name: string, opacity: number, keys: { frame: number; value: number }[] | null): Promise<number> {
  const asset: MediaAsset = {
    id: 'w', path: white, name: 'white.png', kind: 'image', durationFrames: LENGTH,
    width: W, height: H, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  const clip = plainClip({
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity, fit: 'cover' },
    ...(keys ? { keyframes: { opacity: keys } } : {})
  })
  const project: Project = { ...emptyProject(), settings: { width: W, height: H, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [clip] }
  const out = join(dir, `${name}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
  await saveFrame(out, 0.2, join(dir, `${name}.png`))
  const [r] = await pixelAt(out, 0.2, W / 2, H / 2, { width: W, height: H })
  rows.push(`${name}: opacity ${opacity}, keys ${keys ? JSON.stringify(keys.map((k) => k.value)) : 'none'} -> red ${r}`)
  return r
}

const flatKeys = (value: number): { frame: number; value: number }[] => [{ frame: 0, value }, { frame: LENGTH, value }]

describe('the Opacity slider under opacity keys, exported (item 9)', () => {
  it('a clip at 50% with a key at 100% comes out at half, as a 50% clip with no keys does', async () => {
    const keyedHalf = await centre('keyed-50', 0.5, flatKeys(1))
    const plainHalf = await centre('plain-50', 0.5, null)
    const plainWhole = await centre('plain-100', 1, null)
    // White over black: whole is near 255, half near 128.
    expect(plainWhole).toBeGreaterThan(235)
    expect(Math.abs(plainHalf - plainWhole / 2)).toBeLessThan(12)
    // The keyed clip at 50% is the 50% grey, not the whole white it used to be.
    expect(Math.abs(keyedHalf - plainHalf)).toBeLessThanOrEqual(4)
  })

  it('the slider and the keys multiply: 50% of a key at 60% is 30%', async () => {
    const keyed = await centre('keyed-50-of-60', 0.5, flatKeys(0.6))
    const plain = await centre('plain-30', 0.3, null)
    expect(Math.abs(keyed - plain)).toBeLessThanOrEqual(4)
  })

  it('a clip at 100% with keys renders as it did: the keys alone', async () => {
    const keyedWhole = await centre('keyed-100', 1, flatKeys(1))
    const keyedSixty = await centre('keyed-100-of-60', 1, flatKeys(0.6))
    const plainSixty = await centre('plain-60', 0.6, null)
    expect(keyedWhole).toBeGreaterThan(235)
    expect(Math.abs(keyedSixty - plainSixty)).toBeLessThanOrEqual(4)
  })
})

describe('a muted sound with a volume line, exported (item 13)', () => {
  it('is silence where it sat, and the sound after it still plays', async () => {
    const tone = await makeTone(join(dir, 'tone.m4a'), 440, 4)
    const grey = join(dir, 'grey.png')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', `color=c=gray:size=${W}x${H}:rate=1:duration=1`, '-frames:v', '1', grey])
    const assets: MediaAsset[] = [
      { id: 'g', path: grey, name: 'grey.png', kind: 'image', durationFrames: 120, width: W, height: H, fps: null, hasVideo: true, hasAudio: false, size: 0 },
      { id: 't', path: tone, name: 'tone.m4a', kind: 'audio', durationFrames: 120, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 0 }
    ]
    const line = { volume: [{ frame: 0, value: 1 }, { frame: 60, value: 0.8 }] }
    const render = async (name: string, muted: boolean): Promise<[number, number]> => {
      const clips: Clip[] = [
        plainClip({ id: 'pic', assetId: 'g', duration: 120 }),
        // A sticker's shape: a zero fader brought back by a drawn line.
        plainClip({ id: 'first', assetId: 't', trackId: 'a1', duration: 60, volume: 0, keyframes: line, ...(muted ? { muted: true } : {}) }),
        plainClip({ id: 'second', assetId: 't', trackId: 'a1', start: 60, duration: 60, inPoint: 60 })
      ]
      const project: Project = { ...emptyProject(), settings: { width: W, height: H, fps: FPS, sampleRate: 48000 }, assets, clips }
      const out = join(dir, `${name}.mp4`)
      await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
      const levels: [number, number] = [await meanVolumeDb(out, 0.2, 1.5), await meanVolumeDb(out, 2.3, 1.4)]
      rows.push(`${name}: first half ${levels[0]} dB, second half ${levels[1]} dB`)
      return levels
    }
    const heard = await render('line-heard', false)
    const muted = await render('line-muted', true)
    // The line is heard over the zero fader when not muted (the rule of e600d3f) ...
    expect(heard[0]).toBeGreaterThan(-40)
    // ... and Mute wins over it: digital silence (volumedetect reads -91 dB).
    expect(muted[0]).toBeLessThan(-80)
    // The sound after it is untouched.
    expect(muted[1]).toBeGreaterThan(-40)
    expect(Math.abs(muted[1] - heard[1])).toBeLessThan(1.5)
  })
})
