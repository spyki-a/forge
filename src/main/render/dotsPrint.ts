import sharp, { type Sharp } from 'sharp'
import type { Cutout } from '@shared/cutout'
import { factsOf } from '@shared/cutoutFacts'
import { AROUND_CELLS, RIM_CELLS, SOFT_CELLS, dotsPainter, liftReader, lightReader, type Lift } from '@shared/render/dots'

/**
 * One picture printed in dots, as a PNG: sharp opens it, cuts the part out and
 * does the blurs on its own threads; the arithmetic is shared/render/dots.ts,
 * a row at a time on main's own thread.
 */
export interface DotsJob extends Pick<Cutout, 'cut' | 'box' | 'look'> {
  picture: string
  /** The finder's matte, a square of any size, for a `subject`. */
  matte: string | null
  /** One of the app's own props: a thing, whatever its outline looks like. */
  prop?: boolean
  /** The size it is made at, in pixels. */
  width: number
  height: number
  /** A dot's step in those pixels. */
  cell: number
}

/** How long the painting holds main's own thread before the rest of the app has its turn, as a glow's does (titles.ts). */
const PAINT_MS = 4
const giveWay = (): Promise<void> => new Promise((done) => setImmediate(done))

/** One picture at a time: several side by side would each take their time out of the same turn, and hold their planes meanwhile. */
let painting: Promise<unknown> = Promise.resolve()

/** `stopped` throws when nobody waits for the print any more. */
export function printDots(job: DotsJob, stopped: () => void): Promise<Buffer> {
  const printed = painting.then(() => print(job, stopped))
  painting = printed.then(giveWay, giveWay)
  return printed
}

async function print({ picture, matte, prop, cut, box, width, height, cell, look }: DotsJob, stopped: () => void): Promise<Buffer> {
  stopped()
  const size = { width, height, channels: 1 } as const
  const plane = (data: Uint8Array): Sharp => sharp(data, { raw: size })
  const blurred = (data: Uint8Array, spread: number): Promise<Buffer> => plane(data).blur(spread).extractChannel(0).raw().toBuffer()
  const rows = async (row: (y: number) => void): Promise<void> => {
    let until = performance.now() + PAINT_MS
    for (let y = 0; y < height; y++) {
      if (performance.now() >= until) {
        await giveWay()
        stopped()
        until = performance.now() + PAINT_MS
      }
      row(y)
    }
  }

  const part = await partOf(picture, box)
  // Printed whole, a picture's clear parts are bare paper: what is hidden under them is most often black.
  const seen = cut === 'whole' ? part.flatten({ background: '#ffffff' }) : part
  const light = await seen.resize(width, height, { fit: 'fill' }).removeAlpha().greyscale().extractChannel(0).raw().toBuffer()
  let shape: Uint8Array | null = null
  if (cut !== 'whole') {
    const from = cut === 'clear' ? (await partOf(picture, box)).ensureAlpha().extractChannel(3) : (await partOf(matte ?? '', box)).extractChannel(0)
    const soft = await from.resize(width, height, { fit: 'fill' }).raw().toBuffer()
    // Its soft edge pulled in to about a pixel: the finder's hair is a haze, in which every dot would stand half printed.
    shape = await plane(soft).blur(1.2).linear(3, -255).extractChannel(0).raw().toBuffer()
  }
  stopped()

  /*
   * The light on the shadow side is for a face. A whole photo's dark corners
   * are its own, and a thing with clear parts is most often a drawn one, whose
   * shading is all that says it is round: lifted, a bomb was a grey disc.
   */
  let lift: Lift | null = null
  if (shape && (cut === 'subject' || (!prop && factsOf(shape, width, height, width, height, true).heads.length > 0))) {
    const shade = liftReader(light, shape, width, height)
    await rows(shade.row)
    lift = shade.lift()
  }
  const reader = lightReader(light, shape, width, height, lift)
  await rows(reader.row)

  const soft = await blurred(light, SOFT_CELLS * cell)
  const around = await blurred(reader.inside ?? light, AROUND_CELLS * cell)
  const within = shape && (await blurred(shape, AROUND_CELLS * cell))
  const rim = shape && (await blurred(shape, RIM_CELLS * cell))
  const cutOut = shape && within && rim ? { shape, within, rim } : null
  const { pixels, row } = dotsPainter({ width, height, light, soft, around, cut: cutOut }, reader.tone(), cell, look)
  await rows(row)
  // Never a palette: under a camera move ffmpeg drops a palette picture's clear part (docs/EFFECTS.md §71).
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png({ palette: false }).toBuffer()
}

/** A picture file as a person sees it: stood up, when it says it lies on its side. */
export async function uprightPicture(file: string): Promise<{ width: number; height: number; turned: boolean; hasAlpha: boolean; open: () => Sharp }> {
  const { width, height, orientation = 1, hasAlpha } = await sharp(file).metadata()
  const aside = orientation >= 5
  return { width: aside ? height : width, height: aside ? width : height, turned: orientation > 1, hasAlpha: hasAlpha === true, open: () => sharp(file).rotate() }
}

/** That part of a picture file, in its own pixels. */
async function partOf(file: string, box: Cutout['box']): Promise<Sharp> {
  const { width, height, open } = await uprightPicture(file)
  const left = Math.min(width - 1, Math.round(box.x * width))
  const top = Math.min(height - 1, Math.round(box.y * height))
  return open().extract({
    left,
    top,
    width: Math.max(1, Math.min(width - left, Math.round(box.width * width))),
    height: Math.max(1, Math.min(height - top, Math.round(box.height * height)))
  })
}
