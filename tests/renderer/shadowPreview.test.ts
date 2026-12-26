import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Clip, MediaAsset, Project } from '@shared/timeline'
import { defaultMask } from '@shared/render/mask'
import { GLOW, SHADOW, type ClipShadow } from '@shared/render/shadow'
import { FRAME, drawnFrame, type Drawn } from './previewLayer'

/*
 * A shadow and a glow in the preview (shadowPreview.ts), drawn by Preview.tsx's
 * own loop on canvases that write down what lands on them. That it LOOKS as the
 * file does was measured on real canvases and cannot be here; that it is under
 * its clip, from the clip's own shape, as strong as the file's and inside the
 * finished picture, can.
 */

afterEach(() => vi.unstubAllGlobals())

const photo: MediaAsset = { id: 'photo', path: 'photo.png', name: 'photo', kind: 'image', durationFrames: 90, width: 900, height: 1200, fps: null, hasVideo: true, hasAudio: false, size: 1 }
const parallax: Project['parallax'] = {
  photo: { width: 900, height: 1200, separated: true, spread: 1, subject: true, layers: [{ file: 'far', index: 0, depth: 0, coverage: 1 }, { file: 'near', index: 1, depth: 1, coverage: 0.4 }] }
}
const clip = (more: Partial<Clip> = {}, place: Partial<Clip['transform']> = {}): Clip => ({
  id: 'c',
  assetId: 'photo',
  trackId: 'v1',
  start: 0,
  duration: 90,
  inPoint: 0,
  volume: 1,
  transform: { x: 0, y: 0, scale: 0.5, scaleY: 0.3, fit: 'cover', rotation: 0, opacity: 1, ...place },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...more
})
const WIPE = { id: 'sweep', label: 'Sweep', family: 'smooth' as const, tier: 1 as const, defaultFrames: 20, mask: 'pattern' }
const draw = (c: Clip, more: Partial<Parameters<typeof drawnFrame>[0]> = {}, others: Clip[] = []): ReturnType<typeof drawnFrame> =>
  drawnFrame({ clips: [c, ...others], assets: [photo], parallax, playhead: 10, transitions: [WIPE], ...more })

/** What a cast is made of, off the page's list: the two draws on the picture, and the shape's, the blurred copy's and the hole's own. */
interface Made {
  cast: Drawn
  own: Drawn
  shape: Drawn
  soft: Drawn[]
}
function made({ all, picture }: { all: Drawn[]; picture: Drawn[] }): Made {
  expect(picture).toHaveLength(2)
  const [cast, own] = picture
  const blurred = all.filter((d) => d.filter.startsWith('blur('))
  expect(blurred).toHaveLength(1)
  const shapes = all.filter((d) => d.on === blurred[0].what)
  expect(shapes).toHaveLength(1)
  return { cast, own, shape: shapes[0], soft: all.filter((d) => d.on === blurred[0].on) }
}

describe('a shadow in the preview', () => {
  it('is nothing at all without one, and while a colour is being picked off the picture', async () => {
    const plain = await draw(clip())
    expect(plain.all).toHaveLength(1)
    expect((await draw(clip({ shadow: { ...SHADOW, opacity: 0 } }))).all).toEqual(plain.all)
    expect((await draw(clip({ shadow: SHADOW, adjustment: true }))).all).toEqual(plain.all)
    const raw = await draw(clip({ shadow: SHADOW }), { raw: true })
    expect(raw.all).toEqual((await draw(clip(), { raw: true })).all)
    // One place asks for it, and it asks after `raw`.
    const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/Preview.tsx'), 'utf8')
    expect(source.split('shadowOf(')).toHaveLength(2)
    expect(source).toContain('const cast = raw ? null : shadowOf(layer.clip)')
  })

  it.each([1, 2])('lies under its clip, softened and moved down by shares of the picture, on a screen of %i pixels to one', async (dpr) => {
    const { cast, own, shape, soft } = made(await draw(clip({ shadow: SHADOW }), { dpr }))
    expect(own.what).toBe('graded photo.png')
    // 0.03 of the picture's 270 is a sigma of 8.1: 25 of room on every side, whatever the screen.
    const frame = [FRAME.x, FRAME.y, FRAME.width, FRAME.height].map((v) => v * dpr)
    const room = 25 * dpr
    expect(cast.at[0]).toBe(frame[0] - room)
    expect(cast.at[1]).toBe(frame[1] - room)
    expect(cast).toMatchObject({ alpha: 0.45, op: 'source-over', turn: 0, cut: frame })

    // The blur is one that comes out as asked, on a copy where it is that many pixels of 8.1.
    expect(soft[0].filter).toBe('blur(3.5px)')
    const k = 3.5 / (8.1 * dpr)
    expect(cast.from![2] / cast.at[2]).toBeCloseTo(k, 3)
    expect(cast.from![3] / cast.at[3]).toBeCloseTo(k, 3)
    expect(soft[0].at[2] / soft[0].from![2]).toBeCloseTo(k / Math.min(1, 8 * k), 3)

    // The clip's own picture, whole and at full strength, and down by 0.02 of 270.
    const fine = Math.min(dpr, 8 * k * dpr)
    expect(shape).toMatchObject({ what: own.what, from: own.from, alpha: 1 })
    expect(shape.at[2] / own.at[2]).toBeCloseTo(fine / dpr, 3)
    expect(shape.at[0]).toBeCloseTo((own.at[0] / dpr - FRAME.x + 25) * fine, 1)
    expect(shape.at[1]).toBeCloseTo((own.at[1] / dpr - FRAME.y + 25 + 5.4) * fine, 1)
    expect(shape.cut![3] / own.cut![3]).toBeCloseTo(fine / dpr, 3)
    // Coloured after it is blurred, and only where it is.
    expect(soft.map((d) => [d.what, d.op])).toEqual([[shape.on, 'source-over'], ['fill #000000', 'source-in']])
  })

  it('a glow is its blurred shape laid over itself once, and lies where its clip does', async () => {
    const glow: ClipShadow = { ...GLOW, color: '#ff8800', y: 0.1 }
    const { cast, own, shape, soft } = made(await draw(clip({ shadow: glow })))
    expect(soft.map((d) => [d.what, d.op])).toEqual([[shape.on, 'source-over'], [soft[0].on, 'source-over'], ['fill #ff8800', 'source-in']])
    expect(soft[1].at).toEqual([0, 0, soft[1].from![2], soft[1].from![3]])
    expect(cast.alpha).toBe(0.9)
    const fine = shape.at[2] / own.at[2]
    expect(shape.at[1] / fine).toBeCloseTo(own.at[1] - FRAME.y + 41, 1)
  })

  it('is blurred by a size the canvas keeps to, down to the smallest, and not at all at nought', async () => {
    for (const [blur, filter] of [[0.02, 'blur(3.5px)'], [0.01, 'blur(2.5px)'], [0.006, 'blur(1.5px)'], [0.004, 'blur(1.08px)'], [0, 'none']] as const) {
      const { all } = await draw(clip({ shadow: { ...SHADOW, blur } }))
      const soft = all.find((d) => d.what.startsWith('scratch') && d.on.startsWith('scratch'))!
      expect(soft.filter).toBe(filter)
    }
  })

  it('has the clip’s turn and its window', async () => {
    const { own, shape } = made(await draw(clip({ shadow: SHADOW }, { rotation: 30 })))
    expect([shape.turn, own.turn]).toEqual([30, 30])
    expect(shape.cut).not.toBeNull()
  })

  it('is cast by what the clip is cut to, not by its whole picture', async () => {
    const mask = { ...defaultMask('reveal'), shape: { ...defaultMask().shape, kind: 'rectangle' as const, feather: 0, radius: 0.3 } }
    const { own, shape } = made(await draw(clip({ mask, shadow: SHADOW })))
    expect(own.what).toMatch(/^scratch/)
    expect(shape.what).toBe(own.what)
  })

  it('is one for a photo drawn as its depth planes, not one for each onto the next', async () => {
    const { own, shape } = made(await draw(clip({ motion: { kind: 'parallax', direction: 'in', amount: 0.2 }, shadow: SHADOW }, { fit: 'contain' })))
    expect(own.what).toMatch(/^scratch/)
    expect(shape.what).toBe(own.what)
  })
})

describe('a shadow of a clip that can be seen through', () => {
  /** The picture's own draw, and what was laid under it: the cast with the clip's shape taken out. */
  async function through(c: Clip, more: Parameters<typeof draw>[1] = {}, others: Clip[] = []): Promise<{ cast: Drawn; own: Drawn; whole: Drawn[]; hole: Drawn[] }> {
    const { all, picture } = await draw(c, more, others)
    const [cast, own] = picture
    const whole = all.filter((d) => d.on === cast.what)
    const out = whole.find((d) => d.op === 'destination-out')
    expect(out, 'the shape is taken out').toBeDefined()
    return { cast, own, whole, hole: all.filter((d) => d.on === out!.what) }
  }

  it.each([1, 2])('has the clip’s shape taken out of it in the picture’s own pixels, its alpha to the fourth, at %i to one', async (dpr) => {
    const { cast, own, whole, hole } = await through(clip({ shadow: SHADOW }, { opacity: 0.4 }), { dpr })
    const size = [FRAME.width * dpr, FRAME.height * dpr]
    expect(cast).toMatchObject({ at: [FRAME.x * dpr, FRAME.y * dpr, ...size], from: [0, 0, ...size], alpha: 0.18 })
    expect(own.alpha).toBe(0.4)
    expect(whole.map((d) => d.op)).toEqual(['source-over', 'destination-out'])
    expect(whole[1].at).toEqual([0, 0, ...size])
    // The enlarged cast stands round the frame by its room.
    expect(whole[0].at.slice(0, 2)).toEqual([-25 * dpr, -25 * dpr])
    // The shape at full strength, at its own place to the pixel, then its alpha by itself, twice.
    expect(hole).toHaveLength(3)
    expect(hole[0]).toMatchObject({ what: own.what, alpha: 1, op: 'source-over', at: [own.at[0] - FRAME.x * dpr, own.at[1] - FRAME.y * dpr, own.at[2], own.at[3]] })
    for (const again of hole.slice(1)) expect(again).toMatchObject({ what: hole[0].on, op: 'destination-in', at: [0, 0, ...size] })
  })

  it('is as faint as the clip: its opacity, its key and its dissolve', async () => {
    const c = clip(
      { shadow: SHADOW, transitionIn: { id: 'dissolve', durationFrames: 20 }, keyframes: { opacity: [{ frame: 0, value: 0.5 }, { frame: 1, value: 0.5 }] } },
      { opacity: 0.8 }
    )
    const { cast, own } = await through(c)
    expect(own.alpha).toBeCloseTo(0.5 * 0.5 * 0.8, 4)
    expect(cast.alpha).toBeCloseTo(0.45 * 0.5 * 0.5 * 0.8, 4)
    // And after its dissolve the shape is still out of it: nothing jumps at the end.
    expect((await through(c, { playhead: 40 })).cast.alpha).toBeCloseTo(0.45 * 0.5 * 0.8, 4)
  })

  it('comes up with a wipe, from the picture the wipe has not cut yet', async () => {
    const { cast, own, hole } = await through(clip({ shadow: SHADOW, transitionIn: { id: 'sweep', durationFrames: 20 } }), { playhead: 5 })
    expect(cast.alpha).toBeCloseTo(0.45 * 0.25, 4)
    expect(own.alpha).toBe(1)
    expect(own.what).toMatch(/^scratch/)
    expect(hole[0].what).toBe('graded photo.png')
  })
})

describe('the canvases every shadow is made on', () => {
  it('are emptied for each one over all that is read of them, and grow for a bigger one', async () => {
    // Each on a track of its own, half there: hard, then soft (the first canvas is bigger, the blurred copy smaller), then hard again.
    const casts = [0.006, 0.09, 0.006].map((blur, i) => clip({ id: `c${i}`, trackId: `t${i}`, shadow: { ...SHADOW, blur } }, { opacity: 0.5 }))
    const { all, picture, emptied } = await draw(casts[0], {}, casts.slice(1))
    const under = picture.filter((_, i) => i % 2 === 0)
    expect(under).toHaveLength(3)
    const whole = under[0].what
    const hole = all.find((d) => d.on === whole && d.op === 'destination-out')!.what
    const { on: soft, what: shape } = all.find((d) => d.filter.startsWith('blur('))!
    const four = [shape, soft, whole, hole]
    expect(new Set(four).size).toBe(4)
    for (const name of four) {
      const clears = emptied.filter((e) => e.on === name)
      expect(clears, name).toHaveLength(3)
      for (const [i, { at, size, after }] of clears.entries()) {
        // Before this one's first draw on it, and after the last one's.
        const its = all.map((d, n) => ({ ...d, n })).filter((d) => d.n >= after && d.n < (clears[i + 1]?.after ?? all.length))
        expect(its.some((d) => d.on === name), name).toBe(true)
        const read = its.filter((d) => d.what === name)
        expect(read.length, name).toBeGreaterThan(0)
        for (const { from } of read) {
          expect(at.slice(0, 2)).toEqual([0, 0])
          for (const side of [0, 1]) {
            expect(at[side + 2], `${name} emptied`).toBeGreaterThanOrEqual(from![side] + from![side + 2])
            expect(size[side], `${name} big enough`).toBeGreaterThanOrEqual(at[side + 2])
          }
        }
      }
    }
  })
})

describe('a shadow under the next clip of its track', () => {
  it('goes as that one dissolves in, while the clip itself stays whole', async () => {
    const first = clip({ shadow: SHADOW, duration: 20 })
    const next = clip({ id: 'd', start: 5, transitionIn: { id: 'dissolve', durationFrames: 10 } })
    const { picture } = await draw(first, { playhead: 8 }, [next])
    expect(picture.map((d) => [d.what.startsWith('scratch'), Number(d.alpha.toFixed(3))])).toEqual([[true, 0.315], [false, 1], [false, 0.3]])
  })
})
