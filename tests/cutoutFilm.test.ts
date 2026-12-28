import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { factsOfFilm, factsOfFrame, momentsOf, onlySure } from '../src/shared/cutoutFilm'
import { LAYOUTS } from '../src/shared/posters/layouts'
import { placePicture, type PictureAt, type PictureProblem } from '../src/shared/posters/pictureAt'

/**
 * What a poster is told of a person in a stretch of video, on drawn masks: the
 * room they take over the whole of it. The numbers were set on the masks of
 * real people, which are their faces and stay out of the repository.
 */
const SIDE = 256
const [W, H] = [1080, 1920]

/** A person in a phone's upright video: the head's middle at x, y, `r` half its height. `low`: so much of the chin is not seen, as on a head that is bowed. */
const person = (x: number, y: number, r = 260, low = 0): string =>
  `<g transform="translate(${x} ${y}) scale(${r / 100})"><ellipse rx="75" ry="100"/><rect x="-42" y="${50 - low}" width="84" height="${90 + low}"/><path d="M-42 ${120 - low}C-120 ${150 - low} -200 ${160 - low} -215 ${260 - low}L-230 1400L230 1400L215 ${260 - low}C200 ${160 - low} 120 ${150 - low} 42 ${120 - low}Z"/></g>`
async function mask(shapes: string, soft = 0): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%"/><g fill="#fff">${shapes}</g></svg>`
  const drawn = sharp(Buffer.from(svg)).resize(SIDE, SIDE, { fit: 'fill' })
  return new Uint8Array(await (soft ? drawn.blur(soft) : drawn).extractChannel(0).raw().toBuffer())
}
const frames = (count: number, each: (i: number) => Promise<Uint8Array>): Promise<Uint8Array[]> => Promise.all(Array.from({ length: count }, (_, i) => each(i)))
const facts = (masks: Uint8Array[]): ReturnType<typeof factsOfFilm> => factsOfFilm(masks.map((mask) => factsOfFrame(mask, SIDE, W, H)), W, H)

describe('the person over a stretch of video', () => {
  it('a head that sways: its room is where it was in any frame', async () => {
    const at = (i: number): number => 540 + 160 * Math.sin((i / 30) * 2 * Math.PI)
    const all = facts(await frames(30, (i) => mask(person(at(i), 600))))
    const [still] = facts([await mask(person(540, 600))]).heads
    expect(all.found).toBe(true)
    expect(all.heads).toHaveLength(1)
    const [head] = all.heads
    expect(head.x).toBeCloseTo(0.5, 1)
    expect(head.width - still.width).toBeCloseTo(320 / W, 1)
    // The furthest frame's own head is in it.
    for (const i of [7, 22]) {
      const [one] = facts([await mask(person(at(i), 600))]).heads
      expect(head.x - head.width / 2).toBeLessThanOrEqual(one.x - one.width / 2 + 1e-6)
      expect(head.x + head.width / 2).toBeGreaterThanOrEqual(one.x + one.width / 2 - 1e-6)
    }
  })

  it('one who leaves half way is not cut out, and the head that was there is told all the same', async () => {
    const nobody = await mask('')
    const half = facts(await frames(30, async (i) => (i < 16 ? mask(person(800, 600)) : nobody)))
    expect(half.found).toBe(false)
    expect(half.box).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    expect(half.heads).toHaveLength(1)
    expect(half.heads[0].x).toBeCloseTo(800 / W, 1)
    // For a third of it, when most of the frames are empty.
    expect(facts(await frames(30, async (i) => (i < 10 ? mask(person(800, 600)) : nobody))).heads).toHaveLength(1)
    // Two frames of thirty that the finder missed are no leaving.
    expect(facts(await frames(30, async (i) => (i === 9 || i === 20 ? nobody : mask(person(540, 600))))).found).toBe(true)
    expect(facts([nobody, nobody])).toMatchObject({ found: false, heads: [] })
    // So framed, a wide place of the poster holds the head that was there: by the middle of the picture it was cut at the ear, and by the top at the eyes.
    const row = LAYOUTS.find((l) => l.id === 'over')!.tall.picture!
    const canvas = { width: 1080, height: 1920 }
    const placed = (width: number, height: number, x: number, y: number): PictureAt | PictureProblem =>
      placePicture(row, { ...half, width, height, heads: [{ x, top: y, foot: y + 0.3, width: 0.16 }] }, { x: 0, y: 0, w: 1080, h: 1100 }, canvas)
    for (const [w, h, x, y] of [[1920, 1080, 0.12, 0.2], [1920, 1080, 0.9, 0.3], [1080, 1920, 0.5, 0.01], [1080, 1920, 0.5, 0.62]]) {
      const at = placed(w, h, x, y)
      if (typeof at === 'string') throw new Error(at)
      expect(at.box.x).toBeLessThanOrEqual(x - 0.08 + 1e-4)
      expect(at.box.x + at.box.width).toBeGreaterThanOrEqual(x + 0.08 - 1e-4)
      expect(at.box.y).toBeLessThanOrEqual(y + 1e-4)
      expect(at.box.y + at.box.height).toBeGreaterThanOrEqual(y + 0.3 - 1e-4)
    }
    // One that walked all the way across it holds in no such place.
    expect(placePicture(row, { ...half, width: 1920, height: 1080, heads: [{ x: 0.5, top: 0.2, foot: 0.5, width: 0.9 }] }, { x: 0, y: 0, w: 1080, h: 1100 }, canvas)).toBe('face')
  })

  it('one at the edge: what cuts them for three frames cuts them, and for one it does not', async () => {
    const reaches = (count: number) => frames(60, (i) => mask(person(i < count ? 280 : 560, 700, 200)))
    expect(facts(await reaches(1)).edges).toEqual({ top: false, foot: true, left: false, right: false })
    expect(facts(await reaches(3)).edges).toEqual({ top: false, foot: true, left: true, right: false })
  })

  it('a bowed head goes down to its chin, though its outline is narrowest at the eyes', async () => {
    const [head] = facts(await frames(4, () => mask(person(540, 600, 260, 75)))).heads
    // The ellipse's own foot is the chin.
    expect(head.foot).toBeGreaterThan((600 + 0.9 * 260) / H)
    expect(head.foot).toBeLessThan((600 + 2 * 260) / H)
  })

  it('what the finder is not sure of is nobody', async () => {
    const grey = (await mask(person(540, 600))).map((v) => Math.round(v * 0.55))
    expect(facts([grey, grey, grey])).toMatchObject({ found: false, heads: [] })
    // Nor for a part of it: the frames with nothing at all do not make it surer.
    const nobody = await mask('')
    expect(facts([grey, nobody, nobody])).toMatchObject({ found: false, heads: [] })
  })
})

describe('only what the finder is sure of', () => {
  it('a loose patch goes, whatever its size; what hangs on a sure place stays, and the soft edge with it', async () => {
    const one = await mask(person(540, 600), 1.2)
    const with_ = one.slice()
    // At the wall, 30 by 40 of 256, as sure as a cushion ever was.
    for (let y = 10; y < 50; y++) for (let x = 220; x < 250; x++) with_[y * SIDE + x] = 150
    expect(onlySure(with_, SIDE)).toEqual(onlySure(one, SIDE))
    expect(onlySure(one, SIDE)).toEqual(one)
    // An arm it is half sure of, that hangs on them.
    const arm = one.slice()
    for (let y = 150; y < 160; y++) for (let x = 0; x < 128; x++) arm[y * SIDE + x] = Math.max(arm[y * SIDE + x], 120)
    expect(onlySure(arm, SIDE)).toEqual(arm)
  })
})

describe('the moments a stretch shows', () => {
  it('go on over a cut, at a speed and on a ramp, whose end is where the footage it uses ends', () => {
    const near = (got: number[], wanted: number[]): void => wanted.forEach((v, i) => expect(got[i], String(i)).toBeCloseTo(v, 6))
    near(momentsOf({ fps: 10, runs: [{ at: 2, frames: 3 }, { at: 7, frames: 2, speed: 2 }] }), [2, 2.1, 2.2, 7, 7.2])
    const ramp = momentsOf({ fps: 100, runs: [{ at: 1, frames: 200, speed: 1, to: 2 }] })
    expect(ramp).toHaveLength(200)
    expect(ramp[1] - ramp[0]).toBeCloseTo(0.01, 3)
    expect(ramp[199] - ramp[198]).toBeCloseTo(0.02, 3)
    expect(ramp[199]).toBeCloseTo(1 + 2 / Math.log(2) - 0.02, 2)
  })
})
