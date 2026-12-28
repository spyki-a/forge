import { beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import sharp from 'sharp'
import { buildRenderPlan } from '@shared/render/plan'
import { DEFAULT_SETTINGS, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FFMPEG, outputDir, run } from './output'

/*
 * A film that brings its outline as a second film: a moving print of a person,
 * a clip sticker. The two have to be done to alike whatever the clip has on it,
 * or the person slides out of their own outline. So the same clip is exported
 * twice: as it is, and with the outline itself for its picture, which goes
 * through every step a picture goes through, as the window draws it.
 */

const FPS = 30
const [PW, PH] = [176, 208]
let dir = ''
const file = (name: string): string => join(dir, name)

beforeAll(async () => {
  dir = await outputDir('own-matte')
  // Somebody who walks to the right, two steps of the picture a frame: a frame early or late shows, and so does a side.
  const walks = (i: number): Buffer => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}"><rect width="100%" height="100%"/><g fill="#fff" transform="translate(${2 * i - 6})"><circle cx="50" cy="60" r="26"/><path d="M10 208L18 120Q50 80 82 120L90 208Z"/></g></svg>`)
  for (let i = 0; i < 60; i++) await sharp(walks(i)).png().toFile(file(`m-${String(i).padStart(2, '0')}.png`))
  const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-bf', '0', '-g', '15', '-pix_fmt', 'yuv420p']
  await run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(FPS), '-i', file('m-%02d.png'), ...x264, file('outline.mp4')])
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=#c01090:s=${PW}x${PH}:r=${FPS}:d=2`, ...x264, file('colour.mp4')])
  await sharp({ create: { width: 64, height: 64, channels: 3, background: '#20c040' } }).png().toFile(file('ground.png'))
}, 60_000)

const asset = (more: Partial<MediaAsset>): MediaAsset => ({ id: 'x', path: '', name: 'x', kind: 'video', durationFrames: 60, width: PW, height: PH, fps: FPS, hasVideo: true, hasAudio: false, size: 1, ...more })
const base: Omit<Clip, 'id' | 'assetId' | 'trackId'> = {
  start: 0, duration: 40, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'contain' },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}
const place = { x: 0.05, y: 0.16, scale: 0.92, scaleY: 0.7, rotation: 0, opacity: 1, fit: 'contain' as const }
type Shape = [number, number]
const TALL: Shape = [270, 480]

/** Frame `at` of the clip over a green ground, three bytes a pixel. */
async function frameOf(name: string, what: 'print' | 'outline', [width, height]: Shape, over: Partial<Clip>, at: number[], own: Partial<MediaAsset> = {}): Promise<Buffer[]> {
  const track = emptyProject('t').tracks[0]
  const project: Project = {
    ...emptyProject('t'),
    settings: { ...DEFAULT_SETTINGS, width, height, fps: FPS },
    assets: [
      asset({ id: 'g', path: file('ground.png'), kind: 'image', width: 64, height: 64, fps: null }),
      what === 'print' ? asset({ id: 'p', path: file('colour.mp4'), matte: file('outline.mp4'), ...own }) : asset({ id: 'p', path: file('outline.mp4') })
    ],
    tracks: [{ ...track, id: 'v0', kind: 'video' }, { ...track, id: 'v1', kind: 'video' }],
    clips: [{ ...base, transform: { ...base.transform, fit: 'cover' }, duration: 90, id: 'g', assetId: 'g', trackId: 'v0' }, { ...base, transform: place, ...over, id: 'c', assetId: 'p', trackId: 'v1' }]
  }
  const out = file(`${name}-${what}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project, outputPath: out, crf: 10, preset: 'ultrafast' }).args)
  const { stdout } = await run(FFMPEG, ['-v', 'error', '-i', out, '-vf', `select='${at.map((n) => `eq(n,${n})`).join('+')}'`, '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })
  const all = stdout as unknown as Buffer
  expect(all.length, name).toBe(at.length * width * height * 3)
  return at.map((_, i) => all.subarray(i * width * height * 3, (i + 1) * width * height * 3))
}
const isGround = (b: Buffer, i: number): boolean => b[i * 3 + 1] > 130 && b[i * 3] < 110

describe('a film and its outline', () => {
  it.each<[string, Partial<Clip>, Shape?]>([
    ['plain', {}],
    ['cropped by hand', { crop: { x: 40, y: 20, width: 100, height: 120 } }],
    ['at half its speed', { speed: 0.5 }],
    ['at 1.4 times its speed', { speed: 1.4 }],
    ['on a ramp', { ramp: { from: 1.4, to: 0.6 } }],
    ['frozen', { hold: true, inPoint: 25 }],
    ['with Shake', { motion: { kind: 'shake', amount: 0.6 } }],
    ['zooming in', { motion: { kind: 'kenburns', direction: 'in', amount: 0.4 } }],
    ['on a square canvas', {}, [360, 360]],
    ['on a wide one', {}, [480, 270]],
    ['filling a square one', { transform: { ...place, fit: 'cover' } }, [360, 360]],
    ['turned', { transform: { ...place, rotation: 12 } }]
  ] as [string, Partial<Clip>, Shape?][])('%s: stay together', async (name, over, shape = TALL) => {
    const at = [12, 22, 37]
    const [print, outline] = [await frameOf(name, 'print', shape, over, at), await frameOf(name, 'outline', shape, over, at)]
    at.forEach((frame, f) => {
      let [wrong, person] = [0, 0]
      const all = shape[0] * shape[1]
      for (let i = 0; i < all; i++) {
        const there = outline[f][i * 3] > 128 && outline[f][i * 3 + 1] > 128 && outline[f][i * 3 + 2] > 128
        if (there) person++
        if (there === isGround(print[f], i)) wrong++
      }
      expect(person / all, `frame ${frame}: somebody is there`).toBeGreaterThan(0.03)
      // The outline's own soft edge, one pixel of it.
      expect(wrong / all, `frame ${frame}`).toBeLessThan(0.013)
    })
  }, 60_000)

  it('with Steady and no analysis of its motion: the outline stays on it', async () => {
    // Its film alone is steadied then, and is of one colour here, so what is seen is the outline as it was.
    const at = [12, 22, 37]
    const [print, outline] = [await frameOf('steady', 'print', TALL, { steady: true }, at), await frameOf('steady', 'outline', TALL, {}, at)]
    at.forEach((frame, f) => {
      let wrong = 0
      const all = TALL[0] * TALL[1]
      for (let i = 0; i < all; i++) if ([0, 1, 2].every((c) => outline[f][i * 3 + c] > 128) === isGround(print[f], i)) wrong++
      expect(wrong / all, `frame ${frame}`).toBeLessThan(0.013)
    })
  }, 60_000)

  it('on a clip that is longer than the film: the last picture stays, with its outline, to the clip’s end', async () => {
    // From its forty-first frame on there are twenty, and the clip is of sixty.
    const frames = await frameOf('longer', 'print', TALL, { inPoint: 40, duration: 60 }, [18, 21, 40, 59, 61])
    const seen = frames.map((b) => {
      let n = 0
      for (let i = 0; i < TALL[0] * TALL[1]; i++) if (!isGround(b, i)) n++
      return n / (TALL[0] * TALL[1])
    })
    for (const there of seen.slice(0, 4)) expect(there).toBeGreaterThan(0.05)
    expect(Math.abs(seen[3] - seen[1])).toBeLessThan(0.005)
    expect(seen[4]).toBeLessThan(0.001)
  }, 60_000)

  it.each([['cut out', true], ['whole', false]] as const)('a moving print that is pulled longer, or cut in two behind its last picture, holds that one: %s', async (name, cut) => {
    const film: Partial<MediaAsset> = { cutout: { of: 'v', cut: cut ? 'subject' : 'whole', box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots', dot: 8, ink: '#000000', paper: '#ffffff' }, film: { fps: FPS, runs: [{ at: 0, frames: 60 }] } }, ...(cut ? {} : { matte: undefined }) }
    const there = (b: Buffer): number => {
      let n = 0
      for (let i = 0; i < TALL[0] * TALL[1]; i++) if (!isGround(b, i)) n++
      return n / (TALL[0] * TALL[1])
    }
    const longer = (await frameOf(`held-${name}`, 'print', TALL, { inPoint: 40, duration: 60 }, [18, 40, 59, 61], film)).map(there)
    const behind = (await frameOf(`behind-${name}`, 'print', TALL, { inPoint: 75, duration: 30 }, [0, 29, 31], film)).map(there)
    expect(longer[0]).toBeGreaterThan(0.05)
    for (const seen of [longer[1], longer[2], behind[0], behind[1]]) expect(Math.abs(seen - longer[0])).toBeLessThan(0.005)
    for (const seen of [longer[3], behind[2]]) expect(seen).toBeLessThan(0.001)
  }, 60_000)
})
