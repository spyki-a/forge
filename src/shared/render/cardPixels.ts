import type { CardGradient, CardRound } from '../timeline'
import { cardColour, glowColour } from './cardColour'

/**
 * A round colour card (cardColour.ts) as pixels, with a little grain in it.
 *
 * Why not the SVG: a glow runs over the whole card in as few as 60 steps of
 * light, each some 20 pixels wide, and a blue one on near black showed them as
 * rings in the exported frame. Grain laid over the finished picture did next
 * to nothing, for the rings were in it already. So the exact colour of each
 * pixel is worked out, the grain added to THAT, and the sum rounded: a colour
 * between two levels is then that share of each. It does not shimmer, since
 * every frame of the card is the same picture.
 *
 * It is main's (titles.ts). The page draws the SVG, its cards being small.
 */

/**
 * The most the grain moves a colour, in levels. It stands in squares of two
 * pixels: the export keeps colour, not light, at half the size, and in a grain
 * of single pixels every four averaged out to next to nothing there. Measured
 * in the exported frame, what was left of the rings in its two colour planes
 * went from 0.13 and 0.17 of a level to 0.05 with the squares (0.21 and 0.28
 * with no grain), and the picture's file is over a third smaller.
 */
const GRAIN = 2

/** The curve's steps, from the middle to where the glow ends: no two side by side are half a level apart. */
const STEPS = 2048

/** Numbers from -1 up to 1, near nothing the likeliest, the same every time: one card is one picture. */
const NOISE = 65_536
let noise: Float32Array | null = null
function grainTable(): Float32Array {
  if (noise) return noise
  let seed = 1
  const next = (): number => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4_294_967_296
  }
  return (noise = Float32Array.from({ length: NOISE }, () => next() + next() - 1))
}

export type RoundMix = CardGradient & { round: CardRound }

/** The picture, four bytes a pixel, and what fills it one row at a time, so that the caller can stop between two (main draws it on its own thread). */
export interface CardPainter {
  pixels: Uint8Array
  row: (y: number) => void
}

/** `mix` is one the checking door built (cardGradient), and `width` and `height` whole: the caller sees to both. */
export function glowPainter(color: string, opacity: number, mix: RoundMix, width: number, height: number): CardPainter {
  const { x, y: down, size } = mix.round
  const first = cardColour(color)
  const table = grainTable()
  const around = glowColour(first, mix, 1)
  /*
   * Per step and channel, the colour plus the half that rounds it, and how far
   * the grain may move it: nowhere where the glow has come to the colour
   * around it (an even ground needs none, and the grain's own edge would be a
   * ring), and never past black or white, where cutting it off would lift the
   * one and dull the other.
   */
  const colour = new Float32Array((STEPS + 1) * 3)
  const reach = new Float32Array((STEPS + 1) * 3)
  for (let i = 0; i <= STEPS; i++) {
    glowColour(first, mix, i / STEPS).forEach((v, c) => {
      colour[i * 3 + c] = v + 0.5
      reach[i * 3 + c] = Math.min(GRAIN, 4 * Math.abs(v - around[c]), v, 255 - v)
    })
  }
  const alpha = Math.round(Math.max(0, Math.min(1, opacity)) * 255)
  const pixels = new Uint8Array(width * height * 4)
  const perPixel = STEPS / (size * Math.sqrt(width * height))
  const [left, top] = [x * width - 0.5, down * height - 0.5]
  return {
    pixels,
    row: (y) => {
      const away = (y - top) ** 2
      let at = y * width * 4
      // A place of its own in the table for every two rows, or the same grain would stand in stripes.
      let n = Math.imul((y >> 1) + 1, 0x9e3779b1) >>> 16
      for (let px = 0; px < width; px++) {
        const out = Math.sqrt((px - left) ** 2 + away) * perPixel
        const i = (out < STEPS ? (out + 0.5) | 0 : STEPS) * 3
        pixels[at] = colour[i] + table[n] * reach[i]
        pixels[at + 1] = colour[i + 1] + table[(n + 1) % NOISE] * reach[i + 1]
        pixels[at + 2] = colour[i + 2] + table[(n + 2) % NOISE] * reach[i + 2]
        pixels[at + 3] = alpha
        at += 4
        if (px & 1) n = (n + 3) % NOISE
      }
    }
  }
}
