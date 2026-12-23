import { LOOK_STRENGTH, type Look, type Rgb } from './looks'

/**
 * The picture on the Looks tile's cards: one small drawn scene, put through
 * each look as the clip will be.
 *
 * Drawn by sums, so there is no picture file to ship and none of the person's
 * own on a card. It holds what a look is judged by: a sky from blue to warm, a
 * face from lit to shaded, dark hair, a saturated red, a green in light and in
 * shade, and a grey ramp from black to white.
 *
 * A card runs the look's own `apply`, which is what its .cube is written from
 * (looks.ts `cubeFor`), so a card and an export agree
 * (tests/integration/lookCard.int.test.ts). When a look's maths changes, raise
 * LOOKS_VERSION in src/main/looks.ts with it, or the file already on a
 * person's computer stays the old one and the card no longer shows it.
 */

/** Red, green and blue of every pixel, 0 to 1, row by row. */
export type LookSample = Float32Array

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)
const hex = (value: string): Rgb => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
/** 1 inside `edge`, 0 outside it, `soft` wide between. */
const inside = (at: number, edge: number, soft: number): number => clamp01((edge - at) / soft + 0.5)

const SKY_TOP = hex('#3f7fc4')
const SKY_LOW = hex('#f3c68f')
const SUN = hex('#fff3d2')
const HILL_LIT = hex('#5b8a4a')
const HILL_SHADE = hex('#1f3322')
const TOP = hex('#b3322e')
const NECK = hex('#b98262')
const HAIR = hex('#2a1c17')
const FACE_LIT = hex('#eec3a0')
const FACE_SHADE = hex('#a86f50')

/** The greys along the bottom, black to white. */
const GREYS = 8

/** The scene's colour at `u` across and `v` down, 0 to 1 each. `aspect` keeps the face and the sun their shape. */
function sceneAt(u: number, v: number, aspect: number): Rgb {
  if (v > 0.93) {
    const grey = Math.min(GREYS - 1, Math.floor(u * GREYS)) / (GREYS - 1)
    return [grey, grey, grey]
  }
  let c = mix(SKY_TOP, SKY_LOW, clamp01(v / 0.62) ** 1.5)
  c = mix(c, SUN, inside(Math.hypot((u - 0.2) * aspect, v - 0.3), 0.085, 0.012))
  const hill = 0.56 + 0.07 * Math.sin(u * 5 + 0.6)
  c = mix(c, mix(HILL_LIT, HILL_SHADE, clamp01((v - hill) / 0.42)), inside(hill, v, 0.012))
  // The person, from the back forward: the red top, the neck, the hair, the face lit from the left.
  const x = (u - 0.66) * aspect
  c = mix(c, TOP, inside(Math.hypot(x / 0.34, (v - 1.06) / 0.34), 1, 0.03))
  c = mix(c, NECK, inside(Math.hypot(x / 0.07, (v - 0.72) / 0.12), 1, 0.1))
  c = mix(c, HAIR, inside(Math.hypot(x / 0.195, (v - 0.42) / 0.235), 1, 0.05))
  return mix(c, mix(FACE_LIT, FACE_SHADE, clamp01(x / 0.3 + 0.5)), inside(Math.hypot(x / 0.15, (v - 0.485) / 0.195), 1, 0.06))
}

export function lookSample(width: number, height: number): LookSample {
  const sample = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sample.set(sceneAt((x + 0.5) / width, (y + 0.5) / height, width / height), (y * width + x) * 3)
    }
  }
  return sample
}

/**
 * The sample in `look`, as a canvas's own bytes (RGBA), or untouched with no
 * look. At the strength a card's clip really gets: at full strength the card
 * would promise more than the press gives.
 */
export function lookCard(look: Look | null, sample: LookSample, strength = LOOK_STRENGTH): Uint8ClampedArray {
  const pixels = sample.length / 3
  const bytes = new Uint8ClampedArray(pixels * 4)
  for (let i = 0; i < pixels; i++) {
    const from: Rgb = [sample[i * 3], sample[i * 3 + 1], sample[i * 3 + 2]]
    const [r, g, b] = look ? mix(from, look.apply(from), strength) : from
    bytes[i * 4] = r * 255
    bytes[i * 4 + 1] = g * 255
    bytes[i * 4 + 2] = b * 255
    bytes[i * 4 + 3] = 255
  }
  return bytes
}
