import type { CardShape, Clip } from '../timeline'
import type { CardPainter } from './cardPixels'

/**
 * A colour card that is not the whole card (timeline.ts `CardShape`): checked,
 * measured and cut out, for main's file and for the harness page alike. One
 * painter for both, because two (an SVG here, a canvas there) cannot draw the
 * same bristles.
 *
 * The card's colours lie on the SHAPE's own box, not on the frame: a mix ends
 * in the corners of the bar and a glow stands in the middle of the circle,
 * where on the frame a small shape would show one shade of either.
 */

/** Each shape as the Trimmer gives it, the numbers of the approved posters. A field of dots takes the box it is put into. */
export const CARD_SHAPES = {
  circle: { kind: 'circle' },
  round: { kind: 'round', ratio: 3, radius: 0.5 },
  burst: { kind: 'burst', points: 20, deep: 0.82 },
  brush: { kind: 'brush', ratio: 5.4, seed: 3 },
  fade: { kind: 'fade', ratio: 1, cell: 0.034, from: 0, to: 0.9, way: 'down' }
} as const satisfies { [K in CardShape['kind']]: Extract<CardShape, { kind: K }> }

const WAYS = ['down', 'up', 'right', 'left'] as const

/** The shape a value describes, a new object of its known keys with every number in its bounds, or null: the whole card. */
export function cardShape(value: unknown): CardShape | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const said = value as Record<string, unknown>
  const held = (key: string, min: number, max: number, otherwise: number): number => {
    const v = said[key]
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : otherwise
  }
  const ratio = (otherwise: number): number => held('ratio', 0.05, 20, otherwise)
  switch (said.kind) {
    case 'circle':
      return { kind: 'circle' }
    case 'round':
      return { kind: 'round', ratio: ratio(CARD_SHAPES.round.ratio), radius: held('radius', 0, 0.5, CARD_SHAPES.round.radius) }
    case 'burst':
      return { kind: 'burst', points: Math.round(held('points', 3, 60, CARD_SHAPES.burst.points)), deep: held('deep', 0.1, 1, CARD_SHAPES.burst.deep) }
    case 'brush':
      return { kind: 'brush', ratio: ratio(CARD_SHAPES.brush.ratio), seed: Math.round(held('seed', 0, 0xffffffff, CARD_SHAPES.brush.seed)) }
    case 'fade': {
      const { ratio: whole, cell, from, to, way } = CARD_SHAPES.fade
      return {
        kind: 'fade',
        ratio: ratio(whole),
        // Over 1 in a strip lower than one step of its dots, whose own picture the export draws, and in a very small place.
        cell: held('cell', 0.004, 20, cell),
        from: held('from', -1, 2, from),
        to: held('to', -1, 2, to),
        way: WAYS.find((w) => w === said.way) ?? way
      }
    }
    default:
      return null
  }
}

interface Size {
  width: number
  height: number
}

export interface ShapeBox extends Size {
  x: number
  y: number
}

/** Width by height. */
const ratioOf = (shape: CardShape): number => ('ratio' in shape ? shape.ratio : 1)

/** The largest box of the shape's ratio in a picture, in the middle, in whole pixels. */
export function shapeBox(shape: CardShape, width: number, height: number): ShapeBox {
  const ratio = ratioOf(shape)
  const beside = (side: number, taken: number): number => Math.max(0, Math.min(Math.round((side - taken) / 2), Math.floor((side - 1) / 2)))
  const x = beside(width, Math.min(width, height * ratio))
  const y = beside(height, Math.min(height, width / ratio))
  return { x, y, width: width - 2 * x, height: height - 2 * y }
}

/** The shape's own size on the canvas, at a clip's scale. */
export function shapeSize(shape: CardShape, canvas: Size, scale: number): Size {
  const ratio = ratioOf(shape)
  const width = Math.min(canvas.width, canvas.height * ratio) * scale
  return { width, height: width / ratio }
}

/**
 * A shape as large as a place on the canvas holds it, with the one scale its
 * clip then has. Dots take the place whole, whatever its ratio, and
 * `shape.cell` is their step as it is to be SEEN: in a small place they are
 * fewer, not finer.
 */
export function shapeInto(shape: CardShape, place: Size, canvas: Size): { shape: CardShape; scale: number } {
  const cut = shape.kind === 'fade' ? cardShape({ ...shape, ratio: place.width / place.height })! : shape
  const scale = Math.min(place.width, place.height * ratioOf(cut)) / shapeSize(cut, canvas, 1).width
  return { shape: cut.kind === 'fade' ? cardShape({ ...cut, cell: cut.cell / scale })! : cut, scale }
}

/**
 * Whether a card's shape is where a picture filled into it is shown
 * (`Clip.matteOnly`): the export and the window lay it over that picture's own
 * box, in the middle and as large as it holds, wherever the card stands. A
 * card that is no shape is filled as it always was.
 */
export function fillsWhereItStands({ solid, transform }: Clip): boolean {
  if (!cardShape(solid?.shape)) return true
  const { x = 0, y = 0, rotation = 0, scale = 1, scaleY = scale } = transform ?? {}
  return Math.max(...[x, y, scale - 1, scaleY - 1].map(Math.abs)) < 0.01 && Math.abs(rotation) < 0.5
}

/**
 * A card of dots on a canvas of another shape, the edit's when the video turns
 * and an export's own: the same part of the frame, with the same step, as a
 * whole card keeps its part of it. The other shapes keep their own form, and
 * dots that filled the frame would be a column in it.
 */
export function dotsAgain(clip: Clip, from: Size, to: Size): Clip {
  const shape = cardShape(clip.solid?.shape)
  if (shape?.kind !== 'fade') return clip
  const { scale = 1, scaleY = scale } = clip.transform ?? {}
  const seen = Math.min(scale, scaleY)
  const was = shapeSize(shape, from, seen)
  const place = { width: (was.width * to.width) / from.width, height: (was.height * to.height) / from.height }
  const now = shapeInto({ ...shape, cell: shape.cell * seen }, place, to)
  const { scaleY: _, ...transform } = clip.transform
  return { ...clip, transform: { ...transform, scale: now.scale }, solid: { ...clip.solid!, shape: now.shape } }
}

/** The most pixels an export draws a shape with: a 4K canvas and a little more. */
const MOST_PIXELS = 9_000_000

/** What is left clear round a shape's own picture: past it ffmpeg's `pad` is black, and a turned clip would have a dark line along its sides. */
const MARGIN = 4

/**
 * The same shape without most of the clear part round it and as large as it is
 * SHOWN, for the export's own picture. ffmpeg fits it into the clip's box,
 * which is where the shape stood in the canvas-sized one, so nothing moves.
 *
 * Why: the star of the approved posters is 1.3 times its frame wide and a brush
 * stroke 1.6. Enlarged from a canvas-sized picture their edges and dots were
 * soft; a canvas-sized picture drawn that much larger is decoded for every
 * frame, 5 million pixels for a stroke that covers half a million of them.
 *
 * The box is measured as `clipBox` measures it, and cut at an even distance
 * from its sides, or the colour planes, half the size, take black from the pad.
 * What is nearly the box's own shape is all of it: ffmpeg's fit fills there
 * instead of fitting (plan.ts `NEAR_SHAPE`).
 */
export function shapeAsShown(shape: CardShape, canvas: Size, scale: number): { shape: CardShape } & Size {
  const at = (k: number): Size => {
    const [w, h] = [canvas.width, canvas.height].map((side) => Math.max(2, Math.round((side * k) / 2) * 2))
    const box = shapeBox(shape, w, h)
    const [x, y] = [box.x, box.y].map((clear) => 2 * Math.floor(Math.max(0, clear - MARGIN) / 2))
    const cut = { width: w - 2 * x, height: h - 2 * y }
    return Math.abs(cut.width / cut.height / (w / h) - 1) < 0.01 ? { width: w, height: h } : cut
  }
  const whole = at(scale)
  const k = Math.min(1, Math.sqrt(MOST_PIXELS / (whole.width * whole.height))) * scale
  const { width, height } = k < scale ? at(k) : whole
  // A dot's step is a share of the picture's shorter side, and that side is another one now.
  const cut = shape.kind === 'fade' ? { ...shape, cell: (shape.cell * Math.min(canvas.width, canvas.height) * k) / Math.min(width, height) } : shape
  return { shape: cut, width, height }
}

/** How much of a pixel is covered when its middle is `out` pixels outside an edge. */
const edge = (out: number): number => (out <= -0.5 ? 1 : out >= 0.5 ? 0 : 0.5 - out)

/** Fills `line` with one row of the shape in its box: 0 clear, 1 covered. */
type Row = (y: number, line: Float32Array) => void

/** Straight sides and round corners of `r` pixels; a circle is all corner. */
function rounded(w: number, h: number, boxWidth: number, boxHeight: number, r: number): Row {
  return (y, line) => {
    const ay = Math.abs(y + 0.5 - boxHeight / 2) - (h / 2 - r)
    for (let x = 0; x < line.length; x++) {
      const ax = Math.abs(x + 0.5 - boxWidth / 2) - (w / 2 - r)
      line[x] = edge((ax > 0 && ay > 0 ? Math.sqrt(ax * ax + ay * ay) : Math.max(ax, ay)) - r)
    }
  }
}

/** One tip upright. Every pixel is folded into the half of a point it lies in, and there the star has one edge. */
function burst(w: number, h: number, points: number, deep: number): Row {
  const r = Math.min(w, h) / 2
  const half = Math.PI / points
  // The edge from the tip, at (r, 0), to the notch beside it.
  const [nx, ny] = [r * deep * Math.cos(half), r * deep * Math.sin(half)]
  const long = Math.hypot(nx - r, ny)
  const [ax, ay] = [ny / long, (r - nx) / long]
  const away = r * ax
  return (y, line) => {
    const dy = y + 0.5 - h / 2
    for (let x = 0; x < line.length; x++) {
      const dx = x + 0.5 - w / 2
      const out = Math.sqrt(dx * dx + dy * dy)
      if (out < away - 1) line[x] = 1
      else if (out > r + 1) line[x] = 0
      else {
        const turn = (Math.atan2(dy, dx) + Math.PI / 2) / (2 * half)
        const a = Math.abs(turn - Math.round(turn)) * 2 * half
        line[x] = edge(out * (Math.cos(a) * ax + Math.sin(a) * ay) - away)
      }
    }
  }
}

/** The noise a stroke is made of: 512 by 64 numbers of the seed's own, smoothed between. */
function brushNoise(seed: number): (a: number, b: number) => number {
  const across = 512
  let at = seed >>> 0
  const table = Float64Array.from({ length: across * 64 }, () => {
    // Under 2^53 all the way, so every computer has the same numbers.
    at = (at * 1664525 + 1013904223) >>> 0
    return at / 4294967296
  })
  const smooth = (t: number): number => t * t * (3 - 2 * t)
  return (a, b) => {
    const [i, j] = [Math.floor(a), Math.floor(b)]
    const [u, v] = [smooth(a - i), smooth(b - j)]
    const [up, down] = [(j & 63) * across, ((j + 1) & 63) * across]
    const [left, right] = [i & 511, (i + 1) & 511]
    return (table[up + left] * (1 - u) + table[up + right] * u) * (1 - v) + (table[down + left] * (1 - u) + table[down + right] * u) * v
  }
}

/**
 * One pull of a dry brush, left to right: it starts blunt, and from half way
 * the paint runs out in long streaks. It is noise stretched along the pull, as
 * the approved posters drew it: every number here is that drawing's.
 */
function brush(w: number, h: number, seed: number): Row {
  const noise = brushNoise(seed)
  const columns = Array.from({ length: w }, (_, x) => {
    const u = x / w
    const dry = Math.max(0, (u - 0.5) / 0.5)
    return {
      top: h * (0.035 + 0.02 * noise(u * 5, 41) + 0.008 * noise(u * 40, 47)),
      foot: h * (0.035 + 0.024 * noise(u * 4, 51) + 0.008 * noise(u * 36, 57)),
      long: u * 7 + 90,
      short: u * 26 + 40,
      gone: 0.1 + 0.46 * dry ** 1.35
    }
  })
  return (y, line) => {
    const t = y / h
    const rim = (Math.abs(t - 0.5) * 2) ** 4
    const start = w * (0.004 + 0.02 * noise(3, t * 9) + 0.01 * noise(9, t * 60) + 0.018 * rim)
    const end = w * (1 - 0.05 * noise(17, t * 7) - 0.1 * noise(23, t * 46) ** 1.5 - 0.03 * rim)
    for (let x = 0; x < w; x++) {
      const { top, foot, long, short, gone } = columns[x]
      const inside = Math.min((x - start) / 1.6, (end - x) / 1.6, (y - top) / 1.4, (h - foot - y) / 1.4)
      if (inside <= -0.5) line[x] = 0
      else {
        const streak = 0.62 * noise(long, t * 44) + 0.38 * noise(short, t * 112)
        line[x] = Math.max(0, Math.min(1, Math.min(inside, (streak - gone) * 26) + 0.5))
      }
    }
  }
}

/** Dots on a screen turned 45 degrees, `step` pixels apart, that grow from `from` to `to` of the paper along the way. */
function fade(w: number, h: number, step: number, { from, to, way }: Extract<CardShape, { kind: 'fade' }>): Row {
  const turn = (2 * Math.PI * Math.SQRT1_2) / step
  // Both waves run on the diagonals, so each needs one number for every sum or difference of x and y.
  const wave = Float64Array.from({ length: w + h }, (_, n) => 0.24 * Math.cos(n * turn))
  const slope = (0.24 * Math.PI * 2 * 1.15) / step / 0.7
  return (y, line) => {
    const down = y / h
    for (let x = 0; x < w; x++) {
      const along = way === 'down' ? down : way === 'up' ? 1 - down : way === 'right' ? x / w : 1 - x / w
      const full = from + (to - from) * along
      line[x] = full <= 0 ? 0 : full >= 1 ? 1 : Math.min(1, Math.max(0, (full * 1.04 - 0.52 - wave[x + y] - wave[Math.abs(y - x)]) / slope + 0.5))
    }
  }
}

function rowsOf(shape: CardShape, box: ShapeBox, picture: Size): Row {
  const { width: w, height: h } = box
  switch (shape.kind) {
    case 'circle': {
      // Whole pixels leave the box one longer on one side at times: by the shorter, it is a circle still.
      const d = Math.min(w, h)
      return rounded(d, d, w, h, d / 2)
    }
    case 'round':
      return rounded(w, h, w, h, Math.min(shape.radius * h, w / 2))
    case 'burst':
      return burst(w, h, shape.points, shape.deep)
    case 'brush':
      return brush(w, h, shape.seed)
    case 'fade':
      return fade(w, h, shape.cell * Math.min(picture.width, picture.height), shape)
  }
}

/**
 * The picture of a card cut to its shape, four bytes a pixel, a row at a time
 * (`CardPainter`). `card` is the card as it would be drawn at the size of the
 * shape's box. Its colour is kept under the clear part too, the edge's own
 * running outwards: ffmpeg scales colour and alpha apart, and black there is a
 * dark line round the shape.
 */
export function shapePainter(shape: CardShape, card: ArrayLike<number>, width: number, height: number): CardPainter {
  const box = shapeBox(shape, width, height)
  const pixels = new Uint8Array(width * height * 4)
  const line = new Float32Array(box.width)
  const cover = rowsOf(shape, box, { width, height })
  return {
    pixels,
    row: (y) => {
      const inside = y - box.y
      const from = Math.min(box.height - 1, Math.max(0, inside))
      if (inside === from) cover(inside, line)
      else line.fill(0)
      let at = y * width * 4
      for (let px = 0; px < width; px++, at += 4) {
        const x = px - box.x
        const cx = x < 0 ? 0 : x >= box.width ? box.width - 1 : x
        const source = (from * box.width + cx) * 4
        pixels[at] = card[source]
        pixels[at + 1] = card[source + 1]
        pixels[at + 2] = card[source + 2]
        pixels[at + 3] = x === cx ? Math.round(card[source + 3] * line[cx]) : 0
      }
    }
  }
}
