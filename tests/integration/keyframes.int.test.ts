import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { valueAt, type Keyframe, type KeyframeTracks } from '@shared/render/keyframes'
import { outputDir, writeNote } from './output'

/*
 * Keyframes, rendered.
 *
 * Each property goes through a different filter and each one was verified
 * against the binary before being offered — rotate takes an expression of `t`,
 * geq exposes `T` on the alpha plane, zoompan counts `on`. These render real
 * frames and read them back, because an animation that compiles is not the same
 * as an animation that moves.
 */

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const W = 160
const H = 120
const FPS = 15
const FRAMES = 30

let dir = ''
let still = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-keys-'))
  still = join(dir, 'grid.png')
  // A pattern, not a flat colour: a zoom is only measurable if the picture has
  // detail that changes size.
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=1:duration=1', '-frames:v', '1', still])
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

function keyedProject(keyframes: KeyframeTracks, start = 0): Project {
  const asset: MediaAsset = {
    id: 'img', path: still, name: 'grid.png', kind: 'image', durationFrames: FRAMES,
    width: 320, height: 240, fps: FPS, hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c1', assetId: 'img', trackId: 'v1', start, duration: FRAMES, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    keyframes
  }
  return {
    ...emptyProject(),
    settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
    assets: [asset],
    clips: [clip]
  }
}

async function render(keyframes: KeyframeTracks, start = 0): Promise<string> {
  const out = join(dir, `out-${Math.random().toString(36).slice(2)}.mp4`)
  const plan = buildRenderPlan({ project: keyedProject(keyframes, start), outputPath: out })
  await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024 })
  return out
}

/** One frame as raw grey bytes. */
async function frameAt(file: string, seconds: number): Promise<Buffer> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', file,
     '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }
  )
  return stdout as unknown as Buffer
}

/** Mean absolute difference, 0 = identical. */
function difference(a: Buffer, b: Buffer): number {
  const n = Math.min(a.length, b.length)
  if (n === 0) return 0
  let total = 0
  for (let i = 0; i < n; i++) total += Math.abs(a[i] - b[i])
  return total / n
}

function mean(buffer: Buffer): number {
  let total = 0
  for (const v of buffer) total += v
  return total / buffer.length
}

describe('keyframes', () => {
  it('emits nothing extra for a clip with no keys', () => {
    const plan = buildRenderPlan({ project: keyedProject({}), outputPath: '/tmp/x.mp4' })
    const graph = plan.args.join(' ')
    // geq is expensive; it must never appear for a clip that does not animate.
    expect(graph).not.toContain('geq=')
  })

  it('a single key is a constant: the cheap mixer at its value, never geq', () => {
    const plan = buildRenderPlan({
      project: keyedProject({ opacity: [{ frame: 0, value: 0.5 }] }),
      outputPath: '/tmp/x.mp4'
    })
    expect(plan.args.join(' ')).not.toContain('geq=')
    expect(plan.args.join(' ')).toContain('colorchannelmixer=aa=0.500')
  })

  it('fades opacity over the clip', async () => {
    const out = await render({ opacity: [{ frame: 0, value: 0 }, { frame: FRAMES, value: 1 }] })
    const start = mean(await frameAt(out, 0.1))
    const end = mean(await frameAt(out, 1.8))
    // Against a black base, rising alpha is a brightening frame.
    expect(end).toBeGreaterThan(start + 10)
  }, 120_000)

  it('holds opacity flat until the next key when told to', async () => {
    const out = await render({
      opacity: [
        { frame: 0, value: 0, ease: 'hold' },
        { frame: FRAMES - 1, value: 1 }
      ]
    })
    // Nothing should appear until the very end.
    expect(mean(await frameAt(out, 0.1))).toBeLessThan(4)
    expect(mean(await frameAt(out, 1.0))).toBeLessThan(4)
  }, 120_000)

  it('turns the picture over the clip', async () => {
    const out = await render({ rotation: [{ frame: 0, value: 0 }, { frame: FRAMES, value: 45 }] })
    const start = await frameAt(out, 0.1)
    const end = await frameAt(out, 1.8)
    expect(difference(start, end)).toBeGreaterThan(8)
  }, 120_000)

  it('leaves nothing of its earlier frames beside a clip that turns', async () => {
    // A white clip over a grey one, small, so that what stands round it is seen: turned by 100 degrees within two seconds.
    const [white, grey] = [join(dir, 'white.png'), join(dir, 'grey.png')]
    for (const [file, color] of [[white, 'white'], [grey, 'gray']]) await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${W}x${H}:d=1`, '-frames:v', '1', file])
    const p = keyedProject({ rotation: [{ frame: 0, value: 0 }, { frame: FRAMES - 1, value: 100 }] })
    const [asset, clip] = [p.assets[0], p.clips[0]]
    const edit: Project = {
      ...p,
      tracks: ['v1', 'v2'].map((id) => ({ id, kind: 'video', name: id, muted: false, hidden: false, locked: false })),
      assets: [{ ...asset, path: grey, width: W, height: H }, { ...asset, id: 'white', path: white, width: W, height: H }],
      clips: [{ ...clip, keyframes: undefined }, { ...clip, id: 'c2', assetId: 'white', trackId: 'v2', transform: { ...clip.transform, scale: 0.5 } }]
    }
    const out = join(dir, 'turned.mp4')
    await run(FFMPEG, buildRenderPlan({ project: edit, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
    const { stdout } = (await run(FFMPEG, ['-v', 'error', '-i', out, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 26 })) as unknown as { stdout: Buffer }
    expect(stdout.length / (W * H)).toBe(FRAMES)
    const wrong: string[] = []
    let on = 0
    for (let frame = 0; frame < FRAMES; frame++) {
      const angle = ((100 / (FRAMES - 1)) * frame * Math.PI) / 180
      let left = 0
      for (let y = 0; y < H; y += 2) {
        for (let x = 0; x < W; x += 2) {
          const [dx, dy] = [x - W / 2, y - H / 2]
          const beside = Math.max(Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) - W / 4, Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) - H / 4)
          const light = stdout[frame * W * H + y * W + x] > 180
          if (beside < -4 && light) on++
          // Four pixels for the edge, and for the encoder.
          if (beside > 4 && light) left++
        }
      }
      if (left > 0) wrong.push(`${frame}: ${left}`)
    }
    expect(on).toBeGreaterThan(FRAMES * 500)
    expect(wrong).toEqual([])
  }, 60_000)

  it('shows no edge round a turned clip on a ground of its own colour, by the slider as by keys', async () => {
    const light = join(dir, 'light.png')
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0xe0e0e0:s=${W}x${H}:d=1`, '-frames:v', '1', light])
    const p = keyedProject({})
    const [asset, clip] = [p.assets[0], p.clips[0]]
    for (const turned of [{ transform: { ...clip.transform, scale: 0.5, rotation: 17 } }, { transform: { ...clip.transform, scale: 0.5 }, keyframes: { rotation: [{ frame: 0, value: 0 }, { frame: FRAMES - 1, value: 80 }] } }]) {
      const edit: Project = {
        ...p,
        tracks: ['v1', 'v2'].map((id) => ({ id, kind: 'video', name: id, muted: false, hidden: false, locked: false })),
        assets: [{ ...asset, path: light, width: W, height: H }],
        clips: [{ ...clip, keyframes: undefined }, { ...clip, keyframes: undefined, ...turned, id: 'c2', trackId: 'v2' }]
      }
      // The picture before it is encoded, or the encoder's own edges are counted.
      const { args } = buildRenderPlan({ project: edit, outputPath: '/never.mp4', only: 'picture' })
      const { stdout } = (await run(FFMPEG, [...args.slice(0, args.indexOf('-map')), '-map', '[vout]', '-t', '2', '-f', 'rawvideo', '-pix_fmt', 'yuv444p', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 28 })) as unknown as { stdout: Buffer }
      const plane = W * H
      expect(stdout.length).toBe(FRAMES * 3 * plane)
      const ground = [0, 1, 2].map((channel) => stdout[channel * plane])
      let off = 0
      for (let i = 0; i < stdout.length; i++) if (Math.abs(stdout[i] - ground[Math.floor(i / plane) % 3]) > 3) off++
      expect(off, turned.keyframes ? 'by keys' : 'by the slider').toBe(0)
    }
  }, 60_000)

  it('zooms into the picture over the clip', async () => {
    const out = await render({ zoom: [{ frame: 0, value: 1 }, { frame: FRAMES, value: 2 }] })
    const start = await frameAt(out, 0.1)
    const end = await frameAt(out, 1.8)
    expect(difference(start, end)).toBeGreaterThan(8)
  }, 120_000)

  /*
   * The one that would have shipped silently.
   *
   * rotate, geq and zoompan all run BEFORE setpts, so they see source
   * timestamps starting at zero rather than timeline time. Writing the curve
   * against the clip's timeline position worked perfectly for the first clip and
   * froze every clip after it — which nothing but a clip that starts late would
   * ever catch.
   */
  it('animates a clip that does not start at zero', async () => {
    const start = FPS // one second in
    const out = await render(
      { opacity: [{ frame: 0, value: 0 }, { frame: FRAMES, value: 1 }] },
      start
    )
    const early = mean(await frameAt(out, 1.1))
    const late = mean(await frameAt(out, 2.8))
    expect(late).toBeGreaterThan(early + 10)
  }, 120_000)

  it('animates two properties on one clip without either being dropped', async () => {
    // They go through different filters, so it is genuinely possible for one to
    // silently win.
    const out = await render({
      opacity: [{ frame: 0, value: 0.2 }, { frame: FRAMES, value: 1 }],
      rotation: [{ frame: 0, value: 0 }, { frame: FRAMES, value: 30 }]
    })
    const start = await frameAt(out, 0.1)
    const end = await frameAt(out, 1.8)
    expect(mean(end)).toBeGreaterThan(mean(start))
    expect(difference(start, end)).toBeGreaterThan(8)
  }, 120_000)
})

/*
 * One key is a value, and the export has to have it (POLISH.md Round 10, item
 * 10.20). One touch of a Keyframes row showed in the preview, which reads a
 * lone key, and the export asked for two keys and rendered the clip as if the
 * row had never been touched. Each case is held against the same clip with no
 * key, against the same value written the way that always exported, and on one
 * pixel of a white picture over the black canvas.
 */
describe('a single key is in the exported file', () => {
  const rows: string[] = []
  let loneDir = ''
  /** 320 by 240, white on its left three eighths: x 0 to 59 of the 160 wide canvas. */
  let part = ''

  beforeAll(async () => {
    loneDir = await outputDir('lone-keys')
    part = join(loneDir, 'part.png')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=white:size=120x240:rate=1:duration=1', '-vf', 'pad=320:240:0:0:black', '-frames:v', '1', part])
  }, 60_000)

  afterAll(async () => {
    if (loneDir) await writeNote(loneDir, ['One key against no key: grey levels read from the export through buildRenderPlan.', '', ...rows])
  })

  /** One frame of an export of `picture`, with these keys and this transform. */
  async function shown(
    keyframes: KeyframeTracks,
    { transform = {}, at = 0.5, start = 0, picture = still }: { transform?: Partial<Clip['transform']>; at?: number; start?: number; picture?: string } = {}
  ): Promise<Buffer> {
    const out = join(loneDir, `out-${Math.random().toString(36).slice(2)}.mp4`)
    const p = keyedProject(keyframes, start)
    p.assets = p.assets.map((a) => ({ ...a, path: picture }))
    p.clips = p.clips.map((c) => ({ ...c, transform: { ...c.transform, ...transform } }))
    await run(FFMPEG, buildRenderPlan({ project: p, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
    return frameAt(out, at)
  }

  const cases = [
    { name: 'Rotate', lone: { rotation: [{ frame: 0, value: 30 }] }, as: {}, turned: { rotation: 30 } },
    { name: 'Opacity', lone: { opacity: [{ frame: 0, value: 0.5 }] }, as: {}, turned: { opacity: 0.5 } },
    { name: 'Zoom', lone: { zoom: [{ frame: 0, value: 2 }] }, as: { zoom: [{ frame: 0, value: 2 }, { frame: 20, value: 2 }] }, turned: {} }
  ] as const

  it.each(cases)('$name: the picture is the one its value always gave, and not the one with no key', async ({ name, lone, as, turned }) => {
    const none = await shown({})
    const one = await shown(lone as unknown as KeyframeTracks)
    const same = await shown(as as unknown as KeyframeTracks, { transform: turned })
    rows.push(`${name}: against no key ${difference(one, none).toFixed(2)}, against the same value ${difference(one, same).toFixed(2)}`)
    expect(difference(one, none)).toBeGreaterThan(8)
    expect(difference(one, same)).toBeLessThan(1)
  }, 120_000)

  it('one pixel each: a turn, a fade and a zoom of a picture white down its left side', async () => {
    const pixel = async (keyframes: KeyframeTracks, x: number, y: number): Promise<number> => (await shown(keyframes, { picture: part }))[y * W + x]
    const read = {
      // Turned a quarter, the white side is the top.
      rotate: [await pixel({}, 95, 20), await pixel({ rotation: [{ frame: 0, value: 90 }] }, 95, 20)],
      opacity: [await pixel({}, 20, 60), await pixel({ opacity: [{ frame: 0, value: 0.5 }] }, 20, 60)],
      // At twice the size the white ends at x 40, not 60.
      zoom: [await pixel({}, 50, 60), await pixel({ zoom: [{ frame: 0, value: 2 }] }, 50, 60)]
    }
    rows.push(`one pixel, no key then one key: ${JSON.stringify(read)}`)
    expect(read.rotate[0]).toBeLessThan(25)
    expect(read.rotate[1]).toBeGreaterThan(230)
    expect(read.opacity[0]).toBeGreaterThan(230)
    expect(read.opacity[1]).toBeGreaterThan(110)
    expect(read.opacity[1]).toBeLessThan(145)
    expect(read.zoom[0]).toBeGreaterThan(230)
    expect(read.zoom[1]).toBeLessThan(25)
  }, 180_000)

  it('holds from the clip’s first frame though the key is later, and on a clip that starts late', async () => {
    const key = { opacity: [{ frame: 20, value: 0.5 }] }
    const none = mean(await shown({}, { at: 0.05 }))
    expect(mean(await shown(key, { at: 0.05 })) / none).toBeLessThan(0.7)
    expect(mean(await shown(key, { at: 1.1, start: FPS })) / none).toBeLessThan(0.7)
  }, 120_000)
})

/*
 * A held key steps ON its frame — every frame of the export read back.
 *
 * Each boundary used to be `lt(t, (frame/fps).toFixed(4))`. Frame 5 at 30 fps
 * is t = 0.16666…, still under 0.1667, so the export held the old value
 * through frame 5 and stepped on frame 6, while the preview's `valueAt` steps
 * on frame 5 (docs/CLIPS.md §3.2, EFFECTS.md §45). Rounding up is what makes
 * it late, so which frames it hits depends on the rate: at 30 fps every key on
 * a frame ≡ 2 (mod 3), at 24 and 60 every key on a frame ≡ 1 (mod 3), and at
 * 25 none. The boundary is now the half frame, which no frame time is near.
 *
 * The test above sampled only 0.1 s and 1.0 s of a hold, so it could not see
 * this. These decode the whole export and look at the frame before the key
 * and the frame at it.
 */
describe('a held key steps on its own frame in the export', () => {
  const HW = 64
  const HH = 48
  const LENGTH = 12
  let heldDir = ''
  let white = ''
  const rows: string[] = []

  beforeAll(async () => {
    heldDir = await outputDir('held-keys')
    white = join(heldDir, 'white.png')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', `color=c=white:size=${HW}x${HH}:rate=1:duration=1`, '-frames:v', '1', white])
  }, 60_000)

  afterAll(async () => {
    if (!heldDir) return
    await writeNote(heldDir, [
      'Opacity keys on a white still over the black canvas, rendered through buildRenderPlan.',
      'Each row: the frame rate, the key, and the mean grey of every frame of the export, in order.',
      'The frame at a held key must be the first one with the new value.',
      '',
      ...rows
    ])
  })

  function heldProject(fps: number, keys: Keyframe[]): Project {
    const asset: MediaAsset = {
      id: 'w', path: white, name: 'white.png', kind: 'image', durationFrames: LENGTH,
      width: HW, height: HH, fps: null, hasVideo: true, hasAudio: false, size: 0
    }
    const clip: Clip = {
      id: 'c', assetId: 'w', trackId: 'v1', start: 0, duration: LENGTH, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      keyframes: { opacity: keys }
    }
    return { ...emptyProject(), settings: { width: HW, height: HH, fps, sampleRate: 48000 }, assets: [asset], clips: [clip] }
  }

  /** The mean grey of every frame of an export, decoded whole and in order. */
  async function everyFrame(name: string, fps: number, keys: Keyframe[]): Promise<number[]> {
    const out = join(heldDir, `${name}.mp4`)
    const plan = buildRenderPlan({ project: heldProject(fps, keys), outputPath: out })
    await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024 })
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', out, '-vsync', 'passthrough',
       '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    )
    const bytes = stdout as unknown as Buffer
    const size = HW * HH
    const means: number[] = []
    for (let at = 0; at + size <= bytes.length; at += size) means.push(mean(bytes.subarray(at, at + size)))
    rows.push(`${name}: ${means.map((m) => m.toFixed(1)).join(' ')}`)
    return means
  }

  /*
   * 5 and 8 are the plan's rows; at 30 fps both were late. 4 is late at 24
   * fps (0.166666… written 0.1667, as frame 5 at 30). 25 fps was exact all
   * along, and stays so.
   */
  for (const fps of [24, 25, 30]) {
    for (const key of [4, 5, 8]) {
      it(`${fps} fps, opacity held 0 → 1 at frame ${key}: the frame at the key is the first lit`, async () => {
        const means = await everyFrame(`${fps}fps-key${key}`, fps, [
          { frame: 0, value: 0, ease: 'hold' },
          { frame: key, value: 1 }
        ])
        expect(means.length).toBe(LENGTH)
        const lit = means.findIndex((m) => m > 128)
        expect(lit, `the first lit frame (${means.map((m) => m.toFixed(0)).join(' ')})`).toBe(key)
        // The frame before the key is still the held value, and the key's frame is the new one, whole.
        expect(means[key - 1]).toBeLessThan(30)
        expect(means[key]).toBeGreaterThan(200)
      }, 120_000)
    }
  }

  /*
   * And a curve that does not hold is untouched.
   *
   * Where a segment eases or runs linearly, both sides of its boundary give
   * the key's own value AT the key, so moving the boundary half a frame earlier
   * changes nothing a frame can land on. Every frame is held to the preview's
   * `valueAt`, read on the export's own scale (frame 0 at value 0, frame 8 —
   * the key at 1 — at value 1).
   */
  it('a linear rise and a smooth fall land every frame where the preview has it, at 30 fps', async () => {
    const keys: Keyframe[] = [
      { frame: 0, value: 0 },
      { frame: 5, value: 0.5 },
      { frame: 8, value: 1, ease: 'smooth' },
      { frame: 11, value: 0 }
    ]
    const means = await everyFrame('30fps-eased', 30, keys)
    expect(means.length).toBe(LENGTH)
    const lo = means[0]
    const hi = means[8]
    expect(hi - lo).toBeGreaterThan(150)
    for (let frame = 0; frame < LENGTH; frame++) {
      const read = (means[frame] - lo) / (hi - lo)
      expect(read, `frame ${frame}`).toBeCloseTo(valueAt(keys, frame, LENGTH, 1), 1)
    }
  }, 120_000)
})
