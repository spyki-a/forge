import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { SMALL } from '@shared/render/dotsFilm'
import { planesOf, printFilm, smallFrames, type FilmPrint, type FilmStretch } from '../../src/main/render/dotsFilm'
import { printDots } from '../../src/main/render/dotsPrint'
import { FFMPEG, outputDir, run } from './output'

/*
 * A moving person in dots: a made-up one, a head and shoulders that walk to
 * the right, a step a frame, so that every frame says which it is.
 */
const [W, H, FPS] = [240, 320, 30]
const LOOK = { kind: 'dots', dot: 0.03, ink: '#14110f', paper: '#faf4e2' } as const
const WHOLE = { x: 0, y: 0, width: 1, height: 1 }
const goes = new AbortController().signal
let dir = ''
let film = ''

const person = (x: number, ink: string, ground: string, skin: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="s" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="${skin}"/><stop offset="1" stop-color="${ink}"/></radialGradient></defs>
  <rect width="100%" height="100%" fill="${ground}"/><rect x="${x - 60}" y="190" width="120" height="140" rx="40" fill="url(#s)"/><ellipse cx="${x}" cy="130" rx="42" ry="56" fill="url(#s)"/>${ink === '#fff' ? '' : [-16, 16].map((e) => `<ellipse cx="${x + e}" cy="120" rx="9" ry="4" fill="#201410"/><path d="M${x + e - 12} 210h24M${x + e - 12} 224h24M${x + e - 12} 238h24" stroke="#e8e4da" stroke-width="5"/>`).join('')}</svg>`
const xAt = (frame: number): number => 70 + 2 * frame
const maskOf = (frame: number): Promise<Buffer> =>
  sharp(Buffer.from(person(xAt(frame), '#fff', '#000', '#fff'))).resize(SMALL, SMALL, { fit: 'fill' }).extractChannel(0).raw().toBuffer()

beforeAll(async () => {
  dir = await outputDir('dots-film')
  for (let i = 0; i < 45; i++) await sharp(Buffer.from(person(xAt(i), '#301810', '#8a93a0', '#f2c9a8'))).png().toFile(join(dir, `in-${String(i).padStart(2, '0')}.png`))
  film = join(dir, 'in.mp4')
  await run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(dir, 'in-%02d.png'), '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', film])
}, 60_000)

const pixels = async (path: string, format: 'rgb24' | 'gray'): Promise<Buffer> =>
  (await run(FFMPEG, ['-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', format, '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })).stdout as unknown as Buffer

/** Frames of the film `shown`, cut by their own masks, printed. */
async function made(name: string, runs: FilmStretch['film']['runs'], shown: number[], more: Partial<FilmPrint> = {}): Promise<{ colour: Buffer; matte: Buffer | null }> {
  const stretch: FilmStretch = { path: film, width: W, height: H, film: { fps: FPS, runs } }
  const [rgb, light, mask] = ['rgb', 'light', 'person'].map((kind) => join(dir, `${name}.${kind}`))
  await smallFrames(stretch, { rgb, light }, goes)
  expect((await planesOf(light)).length).toBe(shown.length)
  await writeFile(mask, Buffer.concat(await Promise.all(shown.map(maskOf))))
  const to = { colour: join(dir, `${name}.mp4`), matte: join(dir, `${name}-matte.mp4`) }
  const whole = more.person === null
  await printFilm(stretch, { light, person: mask, box: WHOLE, look: LOOK, width: W, height: H, cell: 7.2, ...more }, to, goes)
  return { colour: await pixels(to.colour, 'rgb24'), matte: whole ? null : await pixels(to.matte, 'gray') }
}
/** The middle of what is seen in each frame, across. */
const middles = (matte: Buffer): number[] =>
  Array.from({ length: matte.length / (W * H) }, (_, f) => {
    let [sum, n] = [0, 0]
    for (let x = 0; x < W; x++) if (matte[(f * H + 130) * W + x] > 127) [sum, n] = [sum + x, n + 1]
    return sum / n
  })
/** Where the head's own shadow side is printed: the picture's place, told from its ink. */
const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i)

describe('a moving print', () => {
  it('is the still print of the same frame, dot for dot, but for the pixels at the edges of dots', async () => {
    const { colour, matte } = await made('one', [{ at: 0, frames: 45 }], range(0, 45))
    const frame = 12
    const still = join(dir, 'still.matte.png')
    await sharp(await maskOf(frame), { raw: { width: SMALL, height: SMALL, channels: 1 } }).png().toFile(still)
    const print = await printDots({ picture: join(dir, `in-${frame}.png`), matte: still, cut: 'subject', box: WHOLE, look: LOOK, width: W, height: H, cell: 7.2 }, () => undefined)
    const own = await sharp(print).ensureAlpha().raw().toBuffer()
    let [other, both, outline] = [0, 0, 0]
    for (let i = 0; i < W * H; i++) {
      const [seen, seenThere] = [matte![frame * W * H + i] / 255, own[i * 4 + 3] / 255]
      if (Math.abs(seen - seenThere) > 0.5) outline++
      if (seen < 0.98 || seenThere < 0.98) continue
      both++
      if (Math.abs(colour[(frame * W * H + i) * 3 + 1] - own[i * 4 + 1]) > 96) other++
    }
    console.info(`other colour ${((100 * other) / both).toFixed(2)} %, outline ${((100 * outline) / (W * H)).toFixed(2)} %`)
    expect(both).toBeGreaterThan(0.2 * W * H)
    expect(other / both, `${((100 * other) / both).toFixed(2)} %`).toBeLessThan(0.012)
    expect(outline / (W * H)).toBeLessThan(0.01)
    // The paper is a colour card's, as the export makes one of its picture, to a level.
    const card = join(dir, 'card.png')
    await sharp({ create: { width: 16, height: 16, channels: 4, background: LOOK.paper } }).png().toFile(card)
    const yuv = async (path: string, w: number, h: number): Promise<number[]> => {
      const planes = (await run(FFMPEG, ['-v', 'error', '-i', path, '-vf', 'format=yuva420p,format=yuv420p', '-frames:v', '1', '-f', 'rawvideo', '-'], { encoding: 'buffer' })).stdout as unknown as Buffer
      // The middle one of a patch: a dot begins in it, faintly, in the still as here.
      const middle = (at: number, wide: number): number => [0, 1, 2, 3, 4, 5].flatMap((y) => [...planes.subarray(at + (y + 1) * wide + 1, at + (y + 1) * wide + 7)]).sort((a, b) => a - b)[18]
      return [middle(0, w), middle(w * h, w / 2), middle((w * h * 5) / 4, w / 2)]
    }
    const [printed, wanted] = [await yuv(join(dir, 'one.mp4'), W, H), await yuv(card, 16, 16)]
    expect(printed).toEqual(wanted)
  }, 60_000)

  it('over three cuts, one of them a single frame after the last, has each frame once, and each with its own outline', async () => {
    const runs = [{ at: 30 / FPS, frames: 9 }, { at: 4 / FPS, frames: 7 }, { at: 12 / FPS, frames: 1 }, { at: 20 / FPS, frames: 5 }]
    const shown = [...range(30, 9), ...range(4, 7), 12, ...range(20, 5)]
    const { matte, colour } = await made('cuts', runs, shown)
    expect(colour.length / (W * H * 3)).toBe(shown.length)
    middles(matte!).forEach((x, i) => expect(Math.abs(x - xAt(shown[i])), `outline of frame ${i}`).toBeLessThan(2.5))
    // The person inside it: printed whole, their dark side is where they are.
    const { colour: open } = await made('cuts-whole', runs, shown, { person: null })
    const first = await made('whole', [{ at: 0, frames: 45 }], range(0, 45), { person: null })
    const apart = (i: number, frame: number): number => {
      let off = 0
      for (let p = 1; p < W * H * 3; p += 3) if (Math.abs(open[i * W * H * 3 + p] - first.colour[frame * W * H * 3 + p]) > 96) off++
      return off
    }
    shown.forEach((frame, i) => {
      const near = [frame - 2, frame - 1, frame, frame + 1, frame + 2].filter((f) => f >= 0 && f < 45)
      expect(near.reduce((a, b) => (apart(i, b) < apart(i, a) ? b : a)), `picture of frame ${i}`).toBe(frame)
    })
  }, 60_000)
})
