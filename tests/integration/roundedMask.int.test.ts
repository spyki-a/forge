import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { defaultMask, maskExpression, type MaskMotion, type MaskShape } from '@shared/render/mask'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip } from '@shared/timeline'

/*
 * Rounded corners, rendered.
 *
 * The picture-in-picture look depends on a rounded rectangle, which the mask
 * expression builds from the standard rounded-box distance: pull the radius in
 * from both half-extents, measure how far outside that inner box the point sits
 * on each axis, and take the length of the pair. Near a flat edge one term is
 * zero and the sides stay straight; only at a corner do both contribute.
 *
 * That relies on `max` being available inside `geq`, which is not documented
 * anywhere obvious. It was measured against the bundled binary before the code
 * was written, and this is that measurement kept.
 */

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const SIZE = 240

let dir = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-rounded-'))
}, 60_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

/** Render a mask shape to a greyscale frame and read single pixels from it. */
async function render(shape: MaskShape, name: string, motion?: MaskMotion): Promise<(x: number, y: number) => Promise<number>> {
  const file = join(dir, `${name}.png`)
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=white:s=${SIZE}x${SIZE}:d=1`,
    '-vf', `format=gray,geq=lum='${maskExpression(shape, motion)}'`,
    '-frames:v', '1', file])

  return async (x: number, y: number): Promise<number> => {
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', file,
       '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 1024 }
    )
    return (stdout as unknown as Buffer)[0]
  }
}

/** A box covering most of the frame, as a picture-in-picture frame would. */
function box(radius: number): MaskShape {
  return {
    kind: 'rectangle',
    x: 0.5,
    y: 0.5,
    width: 0.4,
    height: 0.4,
    rotation: 0,
    radius,
    feather: 0.02,
    invert: false
  }
}

describe('a rounded rectangle mask', () => {
  it('keeps the middle and the flat edges, and cuts the corners', async () => {
    const at = await render(box(0.5), 'rounded')

    // Half-extent 0.4 of 240 = 96px, so the box spans 24..216.
    expect(await at(120, 120), 'centre').toBeGreaterThan(200)
    // Just inside the top edge, on the centre line: a flat edge, kept.
    expect(await at(120, 30), 'top edge').toBeGreaterThan(200)
    expect(await at(30, 120), 'left edge').toBeGreaterThan(200)
    // The corner of the bounding box, which the radius removes.
    expect(await at(28, 28), 'corner').toBeLessThan(40)
  })

  it('is a plain box when the radius is zero', async () => {
    // Every existing mask has no radius at all, and must be untouched by this.
    const at = await render(box(0), 'square')
    expect(await at(120, 120), 'centre').toBeGreaterThan(200)
    expect(await at(28, 28), 'corner').toBeGreaterThan(200)
  })

  it('cuts more as the radius grows', async () => {
    const gentle = await render(box(0.25), 'gentle')
    const heavy = await render(box(1), 'heavy')
    // A point near the corner survives a small radius and not a large one.
    expect(await gentle(40, 40)).toBeGreaterThan(await heavy(40, 40))
  })

  it('keeps the corners circular in a box that is not square', async () => {
    /*
     * The radius is a fraction of the SHORTER half-extent. Measured against
     * each axis separately it would stretch into an oval on a wide box, which
     * is exactly what a hand-rolled version gets wrong.
     */
    const wide: MaskShape = { ...box(1), width: 0.45, height: 0.15 }
    const at = await render(wide, 'wide')
    // Half-extents: 108 x 36, so the box spans x 12..228, y 84..156. With the
    // radius at a full 36, the ends are semicircles and the middle is flat.
    expect(await at(120, 120), 'centre').toBeGreaterThan(200)
    expect(await at(120, 88), 'top edge mid').toBeGreaterThan(200)
    // A corner of the bounding box is well outside the rounded end.
    expect(await at(16, 88), 'corner').toBeLessThan(40)
  })

  it('is whole in its middle however soft its edge, and as soft along a flat side as the box without corners', async () => {
    /*
     * A softness wider than the corner is deep. The corner alone was measured,
     * so nothing went further in than the corner's own radius: Layout's
     * corners (0.12) with a feather of 0.4 left the whole window at 30 % in
     * the file, and whole on screen.
     */
    const rounded: MaskShape = { ...box(0.12), feather: 0.4 }
    const at = await render(rounded, 'soft')
    const plain = await render({ ...rounded, radius: 0 }, 'soft-plain')
    expect(await at(120, 120), 'centre').toBe(255)
    // The side stands at 24 and the band is 38 deep: into it, at its end, and past it. Along the middle row, then the column.
    for (const depth of [2, 10, 20, 30, 37, 50]) {
      const flat = await plain(24 + depth, 120)
      expect(flat, `${depth} in`).toBeLessThanOrEqual(Math.min(255, depth * 6.7 + 1))
      expect(Math.abs((await at(24 + depth, 120)) - flat), `${depth} in`).toBeLessThanOrEqual(1)
      expect(Math.abs((await at(120, 24 + depth)) - flat), `${depth} down`).toBeLessThanOrEqual(1)
    }
    // And its corners are still round.
    expect(await at(25, 25), 'corner').toBeLessThan(await plain(25, 25))
  })

  it('and so is one turned, one that is a hole, one whose size is keyed, and one with hardly a corner', async () => {
    const soft: MaskShape = { ...box(0.12), feather: 1 }
    const motion: MaskMotion = { keyframes: { maskWidth: [{ frame: 0, value: 0.4 }, { frame: 20, value: 0.2 }] }, fps: 1, durationFrames: 21 }
    expect(await (await render({ ...soft, rotation: 30 }, 'turned'))(120, 120)).toBeGreaterThan(250)
    expect(await (await render({ ...soft, invert: true }, 'soft-hole'))(120, 120)).toBeLessThan(5)
    expect(await (await render(soft, 'keyed', motion))(120, 120)).toBeGreaterThan(250)
    expect(await (await render({ ...box(0.003), feather: 0 }, 'hardly'))(120, 120)).toBe(255)
  })

  it('shows the picture itself in the middle of a soft window, in the whole export', async () => {
    const photo = join(dir, 'photo.png')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0xc83020:s=64x64', '-frames:v', '1', photo])
    const clip: Clip = {
      id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 4, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      mask: { ...defaultMask('reveal'), shape: { ...box(0.12), feather: 0.4 } }
    }
    const middle = async (c: Clip, name: string): Promise<number[]> => {
      const out = join(dir, name)
      const project = {
        ...emptyProject(), settings: { width: 160, height: 120, fps: 12, sampleRate: 48000 }, clips: [c],
        assets: [{ id: 'p', path: photo, name: 'p', kind: 'image' as const, durationFrames: 4, width: 64, height: 64, fps: null, hasVideo: true, hasAudio: false, size: 0 }]
      }
      await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 32 * 1024 * 1024 })
      const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', 'crop=2:2:80:60', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { encoding: 'buffer' })
      return [...(stdout as unknown as Buffer).subarray(0, 3)]
    }
    const [soft, whole] = [await middle(clip, 'soft.mp4'), await middle({ ...clip, mask: undefined }, 'whole.mp4')]
    expect(whole[0]).toBeGreaterThan(180)
    for (const i of [0, 1, 2]) expect(Math.abs(soft[i] - whole[i]), `${soft} for ${whole}`).toBeLessThanOrEqual(3)
  }, 60_000)

  it('is written as it always was when its softness is no wider than its corner', () => {
    // Any other text here is another picture in an edit made before, or at best more work for the same one.
    for (const [radius, feather] of [[0.12, 0.05], [0.12, 0.12], [1, 1], [0.5, 0]]) {
      expect(maskExpression({ ...box(radius), feather })).toMatch(/^\(clip\(\(\([\d.]+\*H\)-hypot\(max\(.*,0\),max\(.*,0\)\)\)\/\([\d.]+\*H\),0,1\)\)\*255$/)
    }
  })

  it('still respects invert, so a rounded hole works too', async () => {
    const at = await render({ ...box(0.5), invert: true }, 'hole')
    expect(await at(120, 120), 'centre').toBeLessThan(40)
    expect(await at(28, 28), 'corner').toBeGreaterThan(200)
  })
})
