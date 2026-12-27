import type { PrintLook } from '../cutout'

/**
 * A picture as printed dots: the arithmetic alone, one row at a time, so that
 * main can stop between two (main/cutouts.ts paints on its own thread, and
 * lets sharp do every blur). The numbers are the ones the approved posters
 * were made with (2026-12-26).
 *
 * A step of the dots is counted in pixels of the picture that is made, its
 * `cell`. The print is never made again when its clip is resized: from 40 to
 * 130 % it showed no pattern of its own, and shrunk to 40 % it looked better
 * than one made for 40 %.
 */

/** The three sizes on screen: a cell as a share of the canvas's shorter side. */
export const DOT_SIZES = { fine: 0.009, medium: 0.0118, large: 0.015 } as const
/** What a project may hold: under it the dots are finer than a phone shows, over it a face is no face. */
export const DOT_LEAST = 0.004
export const DOT_MOST = 0.04

/** The longest side a print is made at, and the shortest it is made at however small it stands: a little prop is often made larger afterwards. */
export const PRINT_LONGEST = 2048
const PRINT_SHORTEST = 720

/** The size a part of a picture, `part` large in any unit, is printed at when it is seen `shown` wide on the canvas: a quarter over that, for a slow zoom. */
export function printSize(part: { width: number; height: number }, shown: number): { width: number; height: number } {
  const longest = (shown * Math.max(part.width, part.height)) / part.width
  const scale = Math.min(PRINT_LONGEST, Math.max(PRINT_SHORTEST, 1.25 * longest)) / Math.max(part.width, part.height)
  return { width: Math.max(2, Math.round(part.width * scale)), height: Math.max(2, Math.round(part.height * scale)) }
}

/** The same for a film, which no slow zoom is laid on by itself: as large as it stands, and even on both sides. An odd side ends the print ("mergeplanes: SAR 811:810"). */
export function filmSize(part: { width: number; height: number }, shown: number): { width: number; height: number } {
  const scale = Math.min(shown / part.width, PRINT_LONGEST / Math.max(part.width, part.height))
  const even = (v: number): number => Math.min(PRINT_LONGEST, Math.max(2, 2 * Math.round((v * scale) / 2)))
  return { width: even(part.width), height: even(part.height) }
}

/** The blurs a print is made from, in cells: what keeps a dot whole, what the light is held against so that eyes and lips stay, and the paper rim round a cut-out. */
export const SOFT_CELLS = 0.2
export const AROUND_CELLS = 1.5
export const RIM_CELLS = 0.4

/** Under this many pixels a cell holds no dot, only a grey: a picture shown many times larger than its frame. */
const CELL_LEAST = 4

/** A cell in pixels of a picture made `made` wide and seen `shown` wide on a canvas whose SHORTER side is `side`: by its width, a 16:9 video's dots were nearly twice as large. */
export const cellOf = (dot: number, side: number, made: number, shown: number): number => Math.max(CELL_LEAST, (dot * side * made) / shown)

const clip = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/* ------------------------------------------------------------- the light */

/** The lift is worked out on a copy this many times smaller: 43 ms against 298 on a full-size print, and no eye tells the two apart. */
const SHRINK = 8

/** Where the subject's own middle is drawn to, and how strongly. */
export const LIFT_TO = 88
export const LIFT_POWER = 0.75
/** How far round a place its surroundings reach, beside the subject's own size: 60 pixels on the three photos this was set on. */
export const LIFT_REACH = 0.07

/** How much brighter each place gets, for the middles of squares `by` pixels wide. */
export interface Lift {
  gain: Float32Array
  width: number
  height: number
  by: number
}

/**
 * Light on the shadow side. A face half in shadow printed as half a black
 * shape under one curve for the whole of it, so each place is first drawn
 * towards the subject's middle by how dark its surroundings are. The
 * surroundings are counted inside the cut-out alone, from the smaller copy on:
 * with what was cut away in them, a cheek before a bright wall came out darker
 * than the middle of the face.
 */
export function liftReader(light: Uint8Array, shape: Uint8Array, width: number, height: number, by = SHRINK): { row: (y: number) => void; lift: () => Lift } {
  const small = { width: Math.ceil(width / by), height: Math.ceil(height / by) }
  const lit = new Float32Array(small.width * small.height)
  const there = new Float32Array(small.width * small.height)
  return {
    row: (y) => {
      const start = Math.floor(y / by) * small.width
      for (let x = 0, i = y * width; x < width; x++, i++) {
        const cell = start + ((x / by) | 0)
        there[cell] += shape[i]
        lit[cell] += light[i] * shape[i]
      }
    },
    lift: () => {
      const area = there.reduce((sum, v) => sum + v, 0) / (255 * by * by)
      const reach = LIFT_REACH * Math.sqrt(area)
      blur(lit, small.width, small.height, reach)
      blur(there, small.width, small.height, reach)
      const least = 0.05 * 255 * by * by
      return { ...small, by, gain: lit.map((sum, i) => Math.pow(LIFT_TO / Math.max(10, sum / Math.max(least, there[i])), LIFT_POWER)) }
    }
  }
}

/** A soft blur in place: three passes of a plain average each way are a bell curve of this spread to the eye. */
function blur(plane: Float32Array, width: number, height: number, spread: number): void {
  const radius = Math.max(1, Math.round((Math.sqrt(4 * spread * spread + 1) - 1) / 2))
  const line = new Float32Array(Math.max(width, height))
  const along = (start: number, step: number, length: number): void => {
    let sum = 0
    const at = (i: number): number => plane[start + step * (i < 0 ? 0 : i >= length ? length - 1 : i)]
    for (let i = -radius; i <= radius; i++) sum += at(i)
    for (let i = 0; i < length; i++) {
      line[i] = sum / (2 * radius + 1)
      sum += at(i + radius + 1) - at(i - radius)
    }
    for (let i = 0; i < length; i++) plane[start + step * i] = line[i]
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < height; y++) along(y * width, 1, width)
    for (let x = 0; x < width; x++) along(x, width, height)
  }
}

/** Reads the light of the picture row by row, lifting it on the way, and then says where its black and its white begin. */
export interface LightReader {
  row: (y: number) => void
  tone: () => Float32Array
  /** The light inside the cut-out, and none outside it. Null for a picture printed whole. */
  inside: Uint8Array | null
}

/** `light` is written over. Without a `lift` it stays as it is. */
export function lightReader(
  light: Uint8Array,
  shape: Uint8Array | null,
  width: number,
  height: number,
  lift: Lift | null,
  counts = new Uint32Array(256)
): LightReader {
  const inside = shape && new Uint8Array(light.length)
  return {
    inside,
    row: (y) => {
      const start = y * width
      // Between the four places of the smaller copy round it.
      const down = lift ? Math.min(lift.height - 1, Math.max(0, (y + 0.5) / lift.by - 0.5)) : 0
      const top = Math.floor(down)
      const upper = lift ? top * lift.width : 0
      const lower = lift ? Math.min(lift.height - 1, top + 1) * lift.width : 0
      for (let x = 0; x < width; x++) {
        const i = start + x
        if (lift) {
          const across = Math.min(lift.width - 1, Math.max(0, (x + 0.5) / lift.by - 0.5))
          const left = across | 0
          const right = left + 1 < lift.width ? left + 1 : left
          const { gain } = lift
          const over = gain[upper + left] + (gain[upper + right] - gain[upper + left]) * (across - left)
          const under = gain[lower + left] + (gain[lower + right] - gain[lower + left]) * (across - left)
          const v = light[i] * (over + (under - over) * (down - top)) + 0.5
          light[i] = v > 255 ? 255 : v
        }
        if (shape === null || shape[i] > 200) counts[light[i]]++
        if (shape && inside) inside[i] = (light[i] * shape[i]) / 255 + 0.5
      }
    },
    tone: () => toneOf(counts)
  }
}

/**
 * From a level of light to a share of white, by the subject's own light: its
 * darkest 3 % are black, its brightest 5 % white, and the bend in between puts
 * its middle near half. By the whole picture's light instead, one person
 * printed dark before a window and pale before a wall. A flat grey picture is
 * not stretched past three times.
 */
export function toneOf(counts: Uint32Array): Float32Array {
  const { low, high, bend } = toneShape(counts)
  return Float32Array.from({ length: 256 }, (_, v) => Math.pow(clip((v - low) / (high - low)), bend))
}
export function toneShape(counts: Uint32Array): { low: number; high: number; bend: number } {
  const all = counts.reduce((sum, n) => sum + n, 0)
  const at = (share: number): number => {
    let seen = 0
    for (let v = 0; v < 256; v++) if ((seen += counts[v]) >= share * all) return v
    return 255
  }
  let low = at(0.03)
  let high = at(0.95)
  const middle = at(0.5)
  if (high - low < 85) {
    const centre = (high + low) / 2
    low = centre - 42.5
    high = centre + 42.5
  }
  const m = Math.min(0.95, Math.max(0.05, (middle - low) / (high - low)))
  const bend = 1 + 0.6 * (Math.min(1.5, Math.max(0.6, Math.log(0.5) / Math.log(m))) - 1)
  return { low, high, bend }
}

/* -------------------------------------------------------------- the dots */


/** The planes a print is painted from, one byte a pixel, all of them the size it is made at. */
export interface PrintPlanes {
  width: number
  height: number
  /** The light, read and lifted, and the same blurred by SOFT_CELLS. */
  light: Uint8Array
  soft: Uint8Array
  /** The light round each place, blurred by AROUND_CELLS: of a cut-out only what is inside it. */
  around: Uint8Array
  /** The cut-out with a hard edge, the same blurred by AROUND_CELLS (how much of what is round a place is inside), and by RIM_CELLS. Null: the picture is printed whole. */
  cut: { shape: Uint8Array; within: Uint8Array; rim: Uint8Array } | null
}

/** `[r, g, b]` of a '#rrggbb'. */
const rgb = (colour: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number]
const bright = ([r, g, b]: readonly number[]): number => 0.299 * r + 0.587 * g + 0.114 * b

/** The print, four bytes a pixel, and what fills it a row at a time. The colours have been through `isSixDigitColour`. */
export function dotsPainter(planes: PrintPlanes, tone: Float32Array, cell: number, look: PrintLook): { pixels: Uint8Array; row: (y: number) => void } {
  const { width, height, light, soft, around, cut } = planes
  const ink = rgb(look.ink)
  const paper = rgb(look.paper)
  const ground = look.ground === undefined ? null : rgb(look.ground)
  // An ink that is lighter than its paper prints the light and not the shadows: a face stays a face, never a negative.
  const printsLight = bright(ink) > bright(paper)

  /* The height a grey has to pass, at 45 degrees: two waves crossing. Their dots are round in the light, and squares that meet at half. */
  const turn = (Math.PI * Math.SQRT1_2) / cell
  const one = Float32Array.from({ length: width + height }, (_, i) => 0.24 * Math.cos(i * turn))
  const other = Float32Array.from({ length: width + height }, (_, i) => 0.24 * Math.cos((i - width) * turn))
  /** The edge of a dot is about two pixels soft at any size, and so is the edge of the rim. */
  const sharp = 0.53 * cell
  const rimSharp = RIM_CELLS * cell * 2.2

  const pixels = new Uint8Array(width * height * 4)
  return {
    pixels,
    row: (y) => {
      let i = y * width
      let p = i * 4
      for (let x = 0; x < width; x++, i++, p += 4) {
        const inside = cut ? cut.shape[i] / 255 : 1
        // A strip of bare paper round what was cut out, as scissors leave one. It hides a matte's small faults too.
        const there = cut ? Math.max(inside, clip((cut.rim[i] / 255 - 0.17) * rimSharp + 0.5)) : 1
        // Held against what is round it inside the cut-out: against the room behind as well, the dots of one person changed with the wall, and a prop, with nothing behind it, had a wide pale edge.
        const beside = cut ? (around[i] * 255) / Math.max(1, cut.within[i]) : around[i]
        const v = soft[i] + 0.9 * (light[i] - beside)
        const white = tone[v < 0 ? 0 : v > 255 ? 255 : v | 0]
        const wanted = (printsLight ? white : 1 - white) * inside
        const inked = there === 0 ? 0 : clip((wanted - 0.5 + one[x + y] + other[y - x + width]) * sharp + 0.5)
        for (let c = 0; c < 3; c++) {
          // The paper's colour stands under the clear part as well: with black there, a print drawn smaller had a thin dark line round it.
          const printed = paper[c] + (ink[c] - paper[c]) * inked
          pixels[p + c] = (ground ? ground[c] + (printed - ground[c]) * there : printed) + 0.5
        }
        pixels[p + 3] = ground ? 255 : there * 255 + 0.5
      }
    }
  }
}
