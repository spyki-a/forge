import type { LineKind } from './kinds'
import type { PictureBox } from '../cutout'
import type { PosterRole } from './types'

/**
 * The poster layouts, as data. A layout is one row of `LAYOUTS` and nothing in
 * the code names one, so another is a row more. The approved pictures are
 * `designs/posters.jpg`, `their-test/your-posters-3dit.jpg` and
 * `more-posters.jpg` of 2026-12-26, and these are their numbers.
 *
 * Every number is a share of the frame: x and w of its width, y and h of its
 * height; `d`, `dw`, `dh`, `cell` and the pads of its shorter side. Colours
 * are keys of a design's colouring, and a colouring names roles, never
 * colours. A shape whose key the colouring leaves out is not drawn.
 */

export type FrameShape = 'tall' | 'square' | 'wide'

/** The shape of a video, for the layouts: a phone's, a square one and those near it, a wide one. */
export function frameShape(canvas: { width: number; height: number }): FrameShape {
  const ratio = canvas.width / canvas.height
  return ratio < 0.75 ? 'tall' : ratio < 1.4 ? 'square' : 'wide'
}

/** How a picture has to meet its own edges to stand in a layout (`CutFacts.edges`). */
export type PictureKind = 'stands' | 'hung' | 'free' | 'whole'

/** What a part can be measured from, once the words are laid. */
export type Anchor = 'lead' | 'big' | 'tail' | 'mark' | 'floor' | 'picture'

export interface ShapeRow {
  kind: 'box' | 'circle' | 'round' | 'burst' | 'brush' | 'fade'
  color: string
  /** By its box, or by its middle and its size. */
  x?: number
  y?: number
  w?: number
  h?: number
  cx?: number
  cy?: number
  d?: number
  dw?: number
  dh?: number
  turn?: number
  /** Then its box is in shares of that part's own box, grown by the pads, and it is not drawn when there is no such part. */
  on?: Anchor
  padX?: number
  padY?: number
  /** With `on`: x and w stay shares of the frame. */
  across?: true
  /** With `on`: as far as the frame's right edge. */
  toEdge?: true
  /** Its top edge stands at this share of a part's height, and its foot where it was. */
  from?: { on: Anchor; at: number }
  /** Goes down as far as the words pushed the picture, and is never under them itself. */
  rides?: true
  /** A round one behind a head: it goes where the head is. Behind one the photo's top edge cut it is raised until that whole flat edge lies on it, when it is as dark as the print; else it begins under it. */
  head?: true
  /** Drawn only beside this part, or left out where the words come down to it. */
  beside?: 'lead'
  yields?: true
  /** `round`: a share of its height. */
  radius?: number
  points?: number
  deep?: number
  seed?: number
  cell?: number
  /** `fade`: how full the dots are at its beginning and at its end. */
  full?: [number, number]
  way?: 'down' | 'right'
}

export interface PictureRow {
  /** Its place. A side that lies on the frame's, or under a block, may hide a straight cut; one that stands free may not. */
  x: number
  y: number
  w: number
  h: number
  takes: readonly PictureKind[]
  /** Begins under the words when they come down to it. */
  below?: true
  /** Its foot stands on the big words, or its head lies over them (`lap`: by this share of the words) or under them (by this share of the height), and they stand where the head is. */
  on?: 'foot' | 'over' | 'under'
  lap?: number
  /** The foot of its place lies under a block, or its right side does. */
  hides?: readonly ('foot' | 'right')[]
  /** Larger than its place: this share of the frame's own size, and turned. */
  size?: number
  turn?: number
  /** One of the app's props as it is, not printed: over a live video a print of dots is a sticker nobody knows. The layout stands without it too. */
  real?: true
  /** The dots beside the look's own: finer in a picture that large, or it is all dots. */
  dots?: number
  /** On a card of its own, uncut. The card takes the picture's shape: at least this much of `h`, at most all of it. */
  card?: number
  /** Several, each in a card of its own printed in one of these colours: side by side over the place, or, where they are too wide for that and `stacked` allows it, one under the other. */
  cards?: readonly string[]
  stacked?: true
}

/** Where the words stand. `size`s multiply the small words' own size (`smallSize`, place.ts). */
export interface ColumnRow {
  kind: 'column'
  x: number
  w: number
  align?: 'center'
  top: number
  foot: number
  hold?: 'mid' | 'foot'
  size: number
  tailSize?: number
  /** How wide the small words may run, where it is not `w`. */
  leadW?: number
  gap?: number
  /** `mid`, `foot` or `top`: its own place, when the words do not stand under one another. `least`: over hair, thinner letters than this cannot be read. */
  big: { w: number; h: number; rows: number; mid?: number; foot?: number; top?: number; least?: number }
  tailTop?: number
  /** The small words stand close against the big ones, wherever those are. */
  near?: true
  tailRight?: true
  /** All the words turned about the big ones' middle. */
  turn?: number
  /** A line round the letters, in this colour: they stand on something as dark as they are. */
  edge?: string
}
/** Every row as wide as the block and the big word the tallest: nothing but words. */
export interface WallRow {
  kind: 'wall'
  x: number
  w: number
  top: number
  foot: number
  gap: number
  rowH: number
  /** The big words may stand on several rows of one size, this high together. */
  bigH: number
}
/** A number that stands on a floor, as high as the words on it need; or, on a wide frame, against a wall. */
export interface FloorRow {
  kind: 'floor'
  x: number
  w: number
  top: number
  foot: number
  size: number
  tailSize: number
  pad: number
  bigH: number
  /** The floor's own top, no lower than this. */
  low?: number
  /** The most of the height its words may take. */
  tailMost: number
  wall?: true
}
/** The line's own ? or opening quote mark, giant, and the rest of the line beside it. */
export interface SignRow {
  kind: 'sign'
  question: { x: number; y: number; h: number; after?: number; words: ColumnRow }
  quote: { x: number; y: number; w: number; before?: number; words: ColumnRow }
}
/** Both halves of the line large, each at its own end. */
export interface HalvesRow {
  kind: 'halves'
  first: { x: number; top: number; w: number; h: number; rows: number }
  second: { x: number; foot: number; w: number; h: number; rows: number }
}
export type WordsRow = ColumnRow | WallRow | FloorRow | SignRow | HalvesRow

/** The words a colouring colours. A key of a shape is anything else. */
type WordKey = 'lead' | 'big' | 'tail'
/** The parts a frame can put in another order than its own (`ORDER`, place.ts). */
export type OrderKey = 'back' | 'mark' | 'picture' | 'over' | WordKey

export interface FrameRow {
  /** Behind the picture, back to front. */
  back?: readonly ShapeRow[]
  picture?: PictureRow
  /** Over the picture and under the words. One that covers a cut of the picture arrives with it. */
  over?: readonly ShapeRow[]
  words: WordsRow
  order?: readonly OrderKey[]
}

/** Roles for `ground`, for the words, and for the keys the frame's shapes use. */
export type Colouring = { ground: PosterRole; lead: PosterRole; big: PosterRole; tail: PosterRole } & Readonly<Record<string, PosterRole>>

export interface Layout {
  id: string
  /** On its card in a row's Design. Says nothing of a still: a video will stand there too. */
  name: string
  /** Drawn for lines of these kinds, and offered for no other. */
  kinds?: readonly LineKind[]
  /** By itself only for these; anybody may choose it. */
  suits?: readonly LineKind[]
  /** Nothing may follow the big words. */
  bigLast?: true
  /** Which words are the big ones: the pick's, or the kind's own. */
  takes?: 'number' | 'without'
  /** By itself at most once in a video. */
  loud?: true
  /** Its words lie over the middle of the picture: by itself only over one that is known by its ends (`KNOWN_BY_ITS_ENDS`). */
  hidesMiddle?: true
  /** A label: it has no ground and stands over the live video. Offered for no typed line (`LABELS`). */
  live?: true
  /** How many pictures of the line it shows. */
  pictures: 0 | 1 | 3
  /** A picture that belongs to the layout: one of the app's own, and the part of it that is drawn. */
  own?: { prop: string; box: PictureBox }
  colours: readonly Colouring[]
  tall: FrameRow
  square: FrameRow
  wide: FrameRow
}

const words = (role: PosterRole, big: PosterRole = role): Pick<Colouring, 'lead' | 'big' | 'tail'> => ({ lead: role, big, tail: role })

/**
 * A strip from edge to edge behind the big word, a light line along both its
 * sides, and a label behind each small line. `pad`: what the strip leaves
 * above and below the word. `tag`: on a wide frame the labels stand beside the
 * picture, where one in the ground's own colour would not be seen.
 */
const strip = (pad: number, label: 'label' | 'tag' = 'label'): readonly ShapeRow[] => [
  { kind: 'box', color: 'line', on: 'big', across: true, x: -0.3, w: 1.6, y: 0, h: 1, padY: pad + 0.012 },
  { kind: 'box', color: 'band', on: 'big', across: true, x: -0.3, w: 1.6, y: 0, h: 1, padY: pad },
  { kind: 'box', color: label, on: 'lead', x: 0, y: 0, w: 1, h: 1, padX: 0.028, padY: 0.02 },
  { kind: 'box', color: label, on: 'tail', x: 0, y: 0, w: 1, h: 1, padX: 0.028, padY: 0.02 }
]

/** The number's foot goes into dots of the ground's colour, and its words stand on the floor under it. */
const floor: readonly ShapeRow[] = [
  { kind: 'fade', color: 'fade', on: 'big', x: -0.02, y: 0.3, w: 1.04, h: 0.7, full: [0, 0.72], cell: 0.024 },
  { kind: 'box', color: 'floor', on: 'floor', x: 0, y: 0, w: 1, h: 1 }
]

/** The giant mark goes into dots of the ground's colour. */
const faded: readonly ShapeRow[] = [{ kind: 'fade', color: 'fade', on: 'mark', x: -0.02, y: -0.02, w: 1.04, h: 1.04, full: [-0.1, 0.62], cell: 0.024 }]

export const LAYOUTS: readonly Layout[] = [
  {
    id: 'disc', name: 'Circle', pictures: 1,
    colours: [
      { ground: 'paper', disc: 'accent', dot: 'ink', ...words('ink') },
      { ground: 'ink', disc: 'accent', dot: 'accent', ...words('light') },
      { ground: 'accent', disc: 'ink', dot: 'light', ...words('light') }
    ],
    tall: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.6, cy: 0.582, d: 0.96, rides: true }, { kind: 'circle', color: 'dot', cx: 0.905, cy: 0.101, d: 0.052, beside: 'lead', yields: true }],
      picture: { x: 0, y: 0.325, w: 1, h: 0.675, takes: ['stands'], below: true },
      words: { kind: 'column', x: 0.07, w: 0.86, leadW: 0.78, top: 0.085, foot: 0.5, size: 1, big: { w: 0.86, h: 0.14, rows: 2 } }
    },
    square: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.76, cy: 0.68, d: 0.72 }, { kind: 'circle', color: 'dot', cx: 0.085, cy: 0.905, d: 0.05, yields: true }],
      picture: { x: 0.46, y: 0.345, w: 0.54, h: 0.655, takes: ['stands'] },
      words: { kind: 'column', x: 0.06, w: 0.52, top: 0.09, foot: 0.86, size: 1.35, big: { w: 0.52, h: 0.2, rows: 2 } }
    },
    wide: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.735, cy: 0.54, d: 0.92 }, { kind: 'circle', color: 'dot', cx: 0.064, cy: 0.875, d: 0.055, yields: true }],
      picture: { x: 0.5, y: 0.12, w: 0.5, h: 0.88, takes: ['stands'] },
      words: { kind: 'column', x: 0.05, w: 0.42, top: 0.13, foot: 0.83, size: 1.75, big: { w: 0.42, h: 0.34, rows: 2 } }
    }
  },
  {
    id: 'foot', name: 'Stands on the word', pictures: 1, bigLast: true,
    colours: [
      { ground: 'accent', floor: 'paper', ...words('light', 'ink') },
      { ground: 'paper', floor: 'accent', ...words('ink', 'light') },
      { ground: 'ink', floor: 'accent', ...words('light') }
    ],
    tall: {
      back: [{ kind: 'box', color: 'floor', x: 0, y: 0.54, w: 1, h: 0.46, from: { on: 'picture', at: 0.74 } }],
      picture: { x: 0.05, y: 0.2, w: 0.9, h: 0.47, takes: ['free'], on: 'foot' },
      words: { kind: 'column', x: 0.07, w: 0.78, top: 0.085, foot: 0.2, size: 1.08, big: { w: 0.93, h: 0.245, rows: 2, foot: 0.835 } }
    },
    square: {
      back: [{ kind: 'box', color: 'floor', x: 0, y: 0.54, w: 1, h: 0.46, from: { on: 'picture', at: 0.74 } }],
      picture: { x: 0.47, y: 0.06, w: 0.46, h: 0.6, takes: ['free'], on: 'foot' },
      words: { kind: 'column', x: 0.06, w: 0.4, top: 0.08, foot: 0.44, size: 1.35, big: { w: 0.92, h: 0.34, rows: 1, foot: 0.94 } }
    },
    wide: {
      back: [{ kind: 'box', color: 'floor', x: 0, y: 0.44, w: 1, h: 0.56, from: { on: 'picture', at: 0.74 } }],
      picture: { x: 0.56, y: 0.06, w: 0.38, h: 0.55, takes: ['free'], on: 'foot' },
      words: { kind: 'column', x: 0.05, w: 0.44, top: 0.09, foot: 0.42, size: 1.75, big: { w: 0.9, h: 0.37, rows: 1, foot: 0.93 } }
    }
  },
  {
    id: 'behind', name: 'Word behind', pictures: 1, bigLast: true,
    colours: [
      { ground: 'accent', ...words('light') },
      { ground: 'ink', ...words('light', 'paper') },
      { ground: 'paper', ...words('ink', 'accent') }
    ],
    tall: {
      picture: { x: 0, y: 0.345, w: 1, h: 0.655, takes: ['stands'], on: 'over', lap: 0.12 },
      words: { kind: 'column', x: 0.07, w: 0.86, top: 0.085, foot: 0.2, size: 1.1, big: { w: 0.9, h: 0.235, rows: 1, top: 0.142 } },
      order: ['back', 'big', 'picture', 'lead']
    },
    square: {
      picture: { x: 0, y: 0.4, w: 1, h: 0.6, takes: ['stands'], on: 'over', lap: 0.12 },
      words: { kind: 'column', x: 0.05, w: 0.9, top: 0.06, foot: 0.2, size: 1.45, big: { w: 0.9, h: 0.3, rows: 1, top: 0.15 } },
      order: ['back', 'big', 'picture', 'lead']
    },
    wide: {
      picture: { x: 0, y: 0.5, w: 1, h: 0.5, takes: ['stands'], on: 'over', lap: 0.12 },
      words: { kind: 'column', x: 0.05, w: 0.9, align: 'center', top: 0.07, foot: 0.22, size: 1.75, big: { w: 0.9, h: 0.36, rows: 1, top: 0.17 } },
      order: ['back', 'big', 'picture', 'lead']
    }
  },
  {
    id: 'night', name: 'Black', pictures: 1,
    colours: [{ ground: 'ink', disc: 'accent', ...words('light') }],
    tall: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.315, d: 0.8 }],
      picture: { x: 0.06, y: 0.105, w: 0.88, h: 0.42, takes: ['free'] },
      words: { kind: 'column', x: 0.07, w: 0.86, top: 0.555, foot: 0.82, hold: 'foot', size: 1.08, big: { w: 0.86, h: 0.2, rows: 2 } }
    },
    square: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.7, cy: 0.34, d: 0.56 }],
      picture: { x: 0.42, y: 0.07, w: 0.54, h: 0.54, takes: ['free'] },
      words: { kind: 'column', x: 0.06, w: 0.88, top: 0.6, foot: 0.94, hold: 'foot', size: 1.35, big: { w: 0.88, h: 0.26, rows: 1 } }
    },
    wide: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.735, cy: 0.5, d: 0.8 }],
      picture: { x: 0.5, y: 0.12, w: 0.47, h: 0.76, takes: ['free'] },
      words: { kind: 'column', x: 0.05, w: 0.43, top: 0.12, foot: 0.88, hold: 'foot', size: 1.75, big: { w: 0.43, h: 0.36, rows: 2 } }
    }
  },
  {
    id: 'red', name: 'Colour', pictures: 1,
    colours: [{ ground: 'accent', disc: 'ink', ...words('light') }],
    tall: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.605, d: 0.86, rides: true }],
      picture: { x: 0.11, y: 0.405, w: 0.78, h: 0.4, takes: ['free'], below: true },
      words: { kind: 'column', x: 0.07, w: 0.86, align: 'center', top: 0.095, foot: 0.44, size: 1.15, big: { w: 0.86, h: 0.2, rows: 2 } }
    },
    square: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.86, d: 0.92 }],
      picture: { x: 0.22, y: 0.5, w: 0.56, h: 0.46, takes: ['free'] },
      words: { kind: 'column', x: 0.06, w: 0.88, align: 'center', top: 0.07, foot: 0.46, size: 1.35, big: { w: 0.88, h: 0.21, rows: 1 } }
    },
    wide: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.27, cy: 0.52, d: 0.86 }],
      picture: { x: 0.07, y: 0.14, w: 0.4, h: 0.76, takes: ['free'] },
      words: { kind: 'column', x: 0.53, w: 0.42, top: 0.12, foot: 0.88, hold: 'mid', size: 1.75, big: { w: 0.42, h: 0.36, rows: 2 } }
    }
  },
  {
    id: 'wall', name: 'Words only', pictures: 0,
    colours: [
      { ground: 'paper', dot: 'accent', ...words('ink', 'accent') },
      { ground: 'accent', dot: 'ink', ...words('light') },
      { ground: 'ink', dot: 'accent', ...words('light', 'accent') }
    ],
    tall: {
      back: [{ kind: 'circle', color: 'dot', cx: 0.85, cy: 0.795, d: 0.16, yields: true }],
      words: { kind: 'wall', x: 0.07, w: 0.86, top: 0.09, foot: 0.84, gap: 0.017, rowH: 0.2, bigH: 0.38 }
    },
    square: {
      back: [{ kind: 'circle', color: 'dot', cx: 0.87, cy: 0.86, d: 0.14, yields: true }],
      words: { kind: 'wall', x: 0.06, w: 0.88, top: 0.07, foot: 0.93, gap: 0.022, rowH: 0.34, bigH: 0.64 }
    },
    wide: {
      back: [{ kind: 'circle', color: 'dot', cx: 0.8, cy: 0.5, d: 0.58 }],
      words: { kind: 'wall', x: 0.05, w: 0.54, top: 0.09, foot: 0.91, gap: 0.03, rowH: 0.46, bigH: 0.8 }
    }
  },
  {
    id: 'print', name: 'Whole picture', pictures: 1,
    colours: [
      { ground: 'paper', card: 'accent', ...words('ink') },
      { ground: 'ink', card: 'accent', ...words('light') },
      { ground: 'accent', card: 'ink', ...words('light') }
    ],
    tall: {
      back: [{ kind: 'box', color: 'card', on: 'picture', x: 0.144, y: 0.066, w: 1, h: 1, toEdge: true }],
      picture: { x: 0, y: 0.37, w: 0.9, h: 0.475, takes: ['whole'], below: true, card: 0.88 },
      words: { kind: 'column', x: 0.07, w: 0.86, top: 0.085, foot: 0.44, size: 1.08, big: { w: 0.86, h: 0.19, rows: 2 } }
    },
    square: {
      back: [{ kind: 'box', color: 'card', on: 'picture', x: 0.13, y: 0.058, w: 1, h: 1.01 }],
      picture: { x: 0.48, y: 0.07, w: 0.46, h: 0.86, takes: ['whole'], card: 0.84 },
      words: { kind: 'column', x: 0.06, w: 0.38, top: 0.09, foot: 0.91, size: 1.35, big: { w: 0.38, h: 0.24, rows: 2 } }
    },
    wide: {
      back: [{ kind: 'box', color: 'card', on: 'picture', x: 0.085, y: 0.081, w: 1.02, h: 1 }],
      picture: { x: 0.48, y: 0.07, w: 0.47, h: 0.86, takes: ['whole'], card: 0.84 },
      words: { kind: 'column', x: 0.05, w: 0.38, top: 0.13, foot: 0.87, size: 1.75, big: { w: 0.38, h: 0.34, rows: 2 } }
    }
  },
  {
    id: 'three', name: 'Three at once', pictures: 3,
    colours: [
      { ground: 'paper', side: 'accent', middle: 'ink', ...words('ink') },
      { ground: 'ink', side: 'accent', middle: 'paper', ...words('light') },
      { ground: 'accent', side: 'ink', middle: 'paper', ...words('light') }
    ],
    tall: {
      picture: { x: 0, y: 0.4, w: 1, h: 0.6, takes: ['stands', 'hung', 'free', 'whole'], below: true, stacked: true, cards: ['side', 'middle', 'side'] },
      words: { kind: 'column', x: 0.07, w: 0.86, top: 0.085, foot: 0.44, size: 1.08, big: { w: 0.86, h: 0.19, rows: 2 } }
    },
    square: {
      picture: { x: 0, y: 0.46, w: 1, h: 0.54, takes: ['stands', 'hung', 'free', 'whole'], below: true, cards: ['side', 'middle', 'side'] },
      words: { kind: 'column', x: 0.06, w: 0.88, top: 0.08, foot: 0.46, size: 1.35, big: { w: 0.88, h: 0.24, rows: 1 } }
    },
    wide: {
      picture: { x: 0.46, y: 0, w: 0.54, h: 1, takes: ['stands', 'hung', 'free', 'whole'], stacked: true, cards: ['side', 'middle', 'side'] },
      words: { kind: 'column', x: 0.05, w: 0.37, top: 0.13, foot: 0.87, hold: 'mid', size: 1.75, big: { w: 0.37, h: 0.34, rows: 2 } }
    }
  },
  {
    // The app's own arrow, without the three ticks of its click: under the big word they would read as an accent.
    id: 'last', name: 'The button', pictures: 0, suits: ['ask'], own: { prop: 'cursor', box: { x: 0.362, y: 0.242, width: 0.438, height: 0.646 } },
    colours: [
      { ground: 'accent', button: 'paper', ...words('light', 'ink') },
      { ground: 'paper', button: 'accent', ...words('ink', 'light') },
      { ground: 'ink', button: 'accent', ...words('light') }
    ],
    tall: {
      back: [{ kind: 'round', color: 'button', x: 0.045, y: 0.335, w: 0.91, h: 0.235, radius: 0.21 }],
      picture: { x: 0.66, y: 0.505, w: 0.26, h: 0.18, takes: ['free'] },
      words: { kind: 'column', x: 0.08, w: 0.84, align: 'center', top: 0.07, foot: 0.305, hold: 'foot', size: 1.6, big: { w: 0.8, h: 0.15, rows: 1, mid: 0.4525 }, tailTop: 0.735 },
      order: ['back', 'over', 'lead', 'big', 'tail', 'picture']
    },
    square: {
      back: [{ kind: 'round', color: 'button', x: 0.06, y: 0.34, w: 0.88, h: 0.32, radius: 0.21 }],
      picture: { x: 0.74, y: 0.575, w: 0.19, h: 0.18, takes: ['free'] },
      words: { kind: 'column', x: 0.08, w: 0.84, align: 'center', top: 0.05, foot: 0.285, hold: 'foot', size: 1.9, big: { w: 0.74, h: 0.2, rows: 1, mid: 0.5 }, tailTop: 0.785 },
      order: ['back', 'over', 'lead', 'big', 'tail', 'picture']
    },
    wide: {
      back: [{ kind: 'round', color: 'button', x: 0.18, y: 0.33, w: 0.64, h: 0.34, radius: 0.21 }],
      picture: { x: 0.735, y: 0.575, w: 0.11, h: 0.19, takes: ['free'] },
      words: { kind: 'column', x: 0.15, w: 0.7, align: 'center', top: 0.05, foot: 0.275, hold: 'foot', size: 2.2, big: { w: 0.54, h: 0.22, rows: 1, mid: 0.5 }, tailTop: 0.795 },
      order: ['back', 'over', 'lead', 'big', 'tail', 'picture']
    }
  },
  {
    id: 'over', name: 'Picture above', pictures: 1,
    colours: [
      { ground: 'accent', block: 'paper', ...words('ink') },
      { ground: 'paper', disc: 'accent', block: 'ink', ...words('paper', 'accent') },
      { ground: 'ink', disc: 'accent', block: 'paper', ...words('ink') }
    ],
    tall: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.69, cy: 0.3, d: 0.9 }],
      picture: { x: 0, y: 0.05, w: 1, h: 0.55, takes: ['hung', 'stands', 'free', 'whole'], hides: ['foot'] },
      over: [{ kind: 'box', color: 'block', x: 0, y: 0.6, w: 1, h: 0.4 }],
      words: { kind: 'column', x: 0.065, w: 0.87, top: 0.632, foot: 0.885, hold: 'mid', size: 1, big: { w: 0.87, h: 0.235, rows: 2 } }
    },
    square: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.72, cy: 0.36, d: 0.8 }],
      picture: { x: 0, y: 0.05, w: 1, h: 0.53, takes: ['hung', 'stands', 'free', 'whole'], hides: ['foot'] },
      over: [{ kind: 'box', color: 'block', x: 0, y: 0.58, w: 1, h: 0.42 }],
      words: { kind: 'column', x: 0.055, w: 0.89, top: 0.62, foot: 0.95, hold: 'mid', size: 1.3, big: { w: 0.89, h: 0.24, rows: 1 } }
    },
    wide: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.27, cy: 0.46, d: 0.86 }],
      picture: { x: 0, y: 0.06, w: 0.54, h: 0.94, takes: ['hung', 'stands', 'free', 'whole'], hides: ['right'] },
      over: [{ kind: 'box', color: 'block', x: 0.54, y: 0, w: 0.46, h: 1 }],
      words: { kind: 'column', x: 0.575, w: 0.385, top: 0.12, foot: 0.88, hold: 'mid', size: 1.75, big: { w: 0.385, h: 0.4, rows: 2 } }
    }
  },
  {
    id: 'front', name: 'Word in front', pictures: 1, bigLast: true,
    colours: [
      { ground: 'accent', disc: 'ink', ...words('paper') },
      { ground: 'ink', disc: 'accent', ...words('paper') },
      { ground: 'paper', disc: 'ink', ...words('ink', 'accent') }
    ],
    tall: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.53, d: 0.84, head: true }],
      picture: { x: 0, y: 0.25, w: 1, h: 0.75, takes: ['hung', 'stands'], on: 'under', lap: 0.045 },
      words: { kind: 'column', x: 0.065, w: 0.87, top: 0.078, foot: 0.4, size: 1, big: { w: 0.87, h: 0.21, rows: 1, least: 0.15 } }
    },
    square: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.66, d: 0.74, head: true }],
      picture: { x: 0, y: 0.3, w: 1, h: 0.7, takes: ['hung', 'stands'], on: 'under', lap: 0.05 },
      words: { kind: 'column', x: 0.055, w: 0.89, top: 0.05, foot: 0.44, size: 1.3, big: { w: 0.89, h: 0.26, rows: 1, least: 0.15 } }
    },
    wide: {
      back: [{ kind: 'circle', color: 'disc', cx: 0.5, cy: 0.62, d: 0.74, head: true }],
      picture: { x: 0, y: 0.4, w: 1, h: 0.6, takes: ['hung', 'stands'], on: 'under', lap: 0.05 },
      words: { kind: 'column', x: 0.05, w: 0.9, align: 'center', top: 0.06, foot: 0.52, size: 1.75, big: { w: 0.9, h: 0.32, rows: 1, least: 0.15 } }
    }
  },
  {
    id: 'cross', name: 'Crossed out', pictures: 0, kinds: ['without'], takes: 'without',
    colours: [
      { ground: 'paper', brush: 'accent', ...words('ink'), edge: 'paper' },
      { ground: 'ink', brush: 'accent', ...words('light'), edge: 'ink' }
    ],
    tall: {
      back: [{ kind: 'brush', color: 'brush', cx: 0.5, cy: 0.45, dw: 1.62, dh: 0.3, turn: 58, seed: 3 }, { kind: 'brush', color: 'brush', cx: 0.5, cy: 0.45, dw: 1.62, dh: 0.3, turn: -58, seed: 11 }],
      words: { kind: 'column', x: 0.06, w: 0.88, align: 'center', top: 0.1, foot: 0.8, hold: 'mid', gap: 0.028, size: 1.8, tailSize: 1.3, big: { w: 0.88, h: 0.5, rows: 3 }, edge: 'edge' }
    },
    square: {
      back: [{ kind: 'brush', color: 'brush', cx: 0.5, cy: 0.5, dw: 1.3, dh: 0.27, turn: 44, seed: 3 }, { kind: 'brush', color: 'brush', cx: 0.5, cy: 0.5, dw: 1.3, dh: 0.27, turn: -44, seed: 11 }],
      words: { kind: 'column', x: 0.06, w: 0.88, align: 'center', top: 0.07, foot: 0.93, hold: 'mid', gap: 0.035, size: 2.2, tailSize: 1.6, big: { w: 0.86, h: 0.56, rows: 2 }, edge: 'edge' }
    },
    wide: {
      back: [{ kind: 'brush', color: 'brush', cx: 0.5, cy: 0.5, dw: 1.95, dh: 0.28, turn: 27, seed: 3 }, { kind: 'brush', color: 'brush', cx: 0.5, cy: 0.5, dw: 1.95, dh: 0.28, turn: -27, seed: 11 }],
      words: { kind: 'column', x: 0.1, w: 0.8, align: 'center', top: 0.08, foot: 0.92, hold: 'mid', gap: 0.045, size: 2.5, tailSize: 1.9, big: { w: 0.8, h: 0.5, rows: 2 }, edge: 'edge' }
    }
  },
  {
    id: 'strip', name: 'Strip across', pictures: 1, hidesMiddle: true,
    colours: [
      { ground: 'accent', band: 'ink', line: 'light', label: 'accent', tag: 'light', ...words('light') },
      { ground: 'ink', band: 'accent', line: 'light', label: 'light', tag: 'light', ...words('ink', 'light') },
      { ground: 'paper', band: 'ink', line: 'light', label: 'accent', tag: 'accent', ...words('light') }
    ],
    tall: {
      picture: { x: 0.02, y: 0.02, w: 1, h: 0.9, takes: ['free'], size: 1.12, turn: 8, dots: 0.8 },
      over: strip(0.043),
      words: { kind: 'column', x: 0.09, w: 0.82, top: 0.08, foot: 0.86, gap: 0.042, size: 1.1, big: { w: 0.82, h: 0.17, rows: 1, mid: 0.5 }, near: true, tailRight: true, turn: -7 }
    },
    square: {
      picture: { x: 0.02, y: 0, w: 1, h: 1, takes: ['free'], size: 1.18, turn: 8, dots: 0.8 },
      over: strip(0.024),
      words: { kind: 'column', x: 0.08, w: 0.84, top: 0.06, foot: 0.94, gap: 0.056, size: 1.35, big: { w: 0.84, h: 0.25, rows: 1, mid: 0.51 }, near: true, tailRight: true, turn: -7 }
    },
    wide: {
      picture: { x: 0.02, y: 0, w: 1, h: 1, takes: ['free'], size: 0.92, turn: 8, dots: 0.8 },
      over: strip(0.024, 'tag'),
      words: { kind: 'column', x: 0.1, w: 0.8, top: 0.05, foot: 0.95, gap: 0.056, size: 1.75, big: { w: 0.72, h: 0.3, rows: 1, mid: 0.52 }, near: true, tailRight: true, turn: -5 }
    }
  },
  {
    id: 'number', name: 'Big number', pictures: 0, kinds: ['number'], takes: 'number',
    colours: [
      { ground: 'ink', big: 'paper', fade: 'ink', floor: 'accent', lead: 'light', tail: 'light' },
      { ground: 'accent', big: 'light', fade: 'accent', floor: 'ink', lead: 'light', tail: 'light' },
      { ground: 'paper', big: 'accent', fade: 'paper', floor: 'ink', lead: 'ink', tail: 'light' }
    ],
    tall: {
      over: floor,
      order: ['back', 'big', 'over', 'lead', 'tail'],
      words: { kind: 'floor', x: 0.06, w: 0.88, top: 0.085, foot: 0.805, low: 0.71, pad: 0.035, size: 1.5, tailSize: 2, tailMost: 0.15, bigH: 0.6 }
    },
    square: {
      over: floor,
      order: ['back', 'big', 'over', 'lead', 'tail'],
      words: { kind: 'floor', x: 0.06, w: 0.88, top: 0.07, foot: 0.93, low: 0.82, pad: 0.045, size: 1.6, tailSize: 2, tailMost: 0.2, bigH: 0.7 }
    },
    wide: {
      over: floor,
      order: ['back', 'big', 'over', 'lead', 'tail'],
      words: { kind: 'floor', wall: true, x: 0.05, w: 0.56, top: 0.1, foot: 0.9, pad: 0.045, size: 2, tailSize: 5.2, tailMost: 0.52, bigH: 0.8 }
    }
  },
  {
    id: 'sign', name: 'The sign', pictures: 0, kinds: ['question', 'quote'],
    colours: [
      { ground: 'paper', mark: 'accent', fade: 'paper', ...words('ink') },
      { ground: 'accent', mark: 'ink', fade: 'accent', ...words('light') },
      { ground: 'ink', mark: 'accent', fade: 'ink', ...words('light') }
    ],
    tall: {
      over: faded,
      order: ['back', 'mark', 'over', 'lead', 'big', 'tail'],
      words: {
        kind: 'sign',
        question: { x: 0.3, y: 0.42, h: 0.6, after: 0.04, words: { kind: 'column', x: 0.07, w: 0.86, top: 0.085, foot: 0.62, gap: 0.022, size: 1.25, tailSize: 1, big: { w: 0.86, h: 0.24, rows: 2 } } },
        quote: { x: 0.07, y: 0.085, w: 0.86, before: 0.04, words: { kind: 'column', x: 0.07, w: 0.86, top: 0.24, foot: 0.825, hold: 'foot', gap: 0.022, size: 1.25, tailSize: 1, big: { w: 0.86, h: 0.24, rows: 2 } } }
      }
    },
    square: {
      over: faded,
      order: ['back', 'mark', 'over', 'lead', 'big', 'tail'],
      words: {
        kind: 'sign',
        question: { x: 0.5, y: 0.4, h: 0.66, after: 0.05, words: { kind: 'column', x: 0.06, w: 0.88, top: 0.075, foot: 0.64, gap: 0.03, size: 1.5, tailSize: 1.1, big: { w: 0.88, h: 0.25, rows: 1 } } },
        quote: { x: 0.06, y: 0.075, w: 0.56, before: 0.05, words: { kind: 'column', x: 0.06, w: 0.88, top: 0.26, foot: 0.93, hold: 'foot', gap: 0.03, size: 1.5, tailSize: 1.1, big: { w: 0.88, h: 0.25, rows: 1 } } }
      }
    },
    wide: {
      over: faded,
      order: ['back', 'mark', 'over', 'lead', 'big', 'tail'],
      words: {
        kind: 'sign',
        question: { x: 0.64, y: 0.06, h: 1, words: { kind: 'column', x: 0.05, w: 0.52, top: 0.1, foot: 0.9, hold: 'mid', gap: 0.04, size: 2, tailSize: 1.6, big: { w: 0.52, h: 0.52, rows: 2 } } },
        quote: { x: 0.05, y: 0.1, w: 0.33, words: { kind: 'column', x: 0.43, w: 0.52, top: 0.1, foot: 0.9, hold: 'foot', gap: 0.04, size: 2, tailSize: 1.6, big: { w: 0.52, h: 0.52, rows: 2 } } }
      }
    }
  },
  {
    id: 'burst', name: 'Price burst', pictures: 0, suits: ['offer'], loud: true,
    colours: [
      { ground: 'paper', dots: 'accent', shade: 'ink', star: 'accent', ...words('light') },
      { ground: 'ink', dots: 'accent', shade: 'light', star: 'accent', ...words('light') }
    ],
    tall: {
      back: [
        { kind: 'fade', color: 'dots', x: 0, y: 0.4, w: 1, h: 0.6, full: [0, 0.47], cell: 0.034 },
        { kind: 'burst', color: 'shade', cx: 0.54, cy: 0.487, d: 1.3, turn: -8, points: 20, deep: 0.82 },
        { kind: 'burst', color: 'star', cx: 0.5, cy: 0.462, d: 1.3, turn: -8, points: 20, deep: 0.82 }
      ],
      words: { kind: 'column', x: 0.12, w: 0.76, align: 'center', top: 0.2, foot: 0.725, hold: 'mid', gap: 0.02, size: 1.35, big: { w: 0.76, h: 0.36, rows: 2 }, turn: -8 }
    },
    square: {
      back: [
        { kind: 'fade', color: 'dots', x: 0, y: 0.25, w: 1, h: 0.75, full: [0, 0.47], cell: 0.034 },
        { kind: 'burst', color: 'shade', cx: 0.54, cy: 0.535, d: 1.06, turn: -8, points: 20, deep: 0.82 },
        { kind: 'burst', color: 'star', cx: 0.5, cy: 0.495, d: 1.06, turn: -8, points: 20, deep: 0.82 }
      ],
      words: { kind: 'column', x: 0.15, w: 0.7, align: 'center', top: 0.12, foot: 0.87, hold: 'mid', gap: 0.03, size: 1.7, big: { w: 0.7, h: 0.48, rows: 2 }, turn: -8 }
    },
    wide: {
      back: [
        { kind: 'fade', color: 'dots', x: 0, y: 0.2, w: 1, h: 0.8, full: [0, 0.47], cell: 0.034 },
        { kind: 'burst', color: 'shade', cx: 0.522, cy: 0.54, d: 1.22, turn: -8, points: 20, deep: 0.82 },
        { kind: 'burst', color: 'star', cx: 0.5, cy: 0.5, d: 1.22, turn: -8, points: 20, deep: 0.82 }
      ],
      words: { kind: 'column', x: 0.28, w: 0.44, align: 'center', top: 0.08, foot: 0.92, hold: 'mid', gap: 0.035, size: 2, big: { w: 0.44, h: 0.56, rows: 2 }, turn: -8 }
    }
  },
  {
    id: 'halves', name: 'Two halves', pictures: 0, kinds: ['halves'],
    colours: [
      { ground: 'paper', other: 'accent', lead: 'ink', big: 'light', tail: 'light' },
      { ground: 'ink', other: 'accent', lead: 'light', big: 'light', tail: 'light' },
      { ground: 'accent', other: 'ink', lead: 'light', big: 'light', tail: 'light' }
    ],
    tall: {
      back: [
        { kind: 'fade', color: 'other', x: -0.12, y: 0.345, w: 1.24, h: 0.1537, turn: -10, full: [0, 1.05], cell: 0.024 },
        { kind: 'box', color: 'other', x: -0.3, y: 0.4985, w: 1.6, h: 0.8, turn: -10 }
      ],
      words: { kind: 'halves', first: { x: 0.07, top: 0.085, w: 0.86, h: 0.26, rows: 3 }, second: { x: 0.07, foot: 0.825, w: 0.86, h: 0.27, rows: 3 } }
    },
    square: {
      back: [
        { kind: 'fade', color: 'other', x: -0.12, y: 0.375, w: 1.24, h: 0.135, turn: -8, full: [0, 1.05], cell: 0.024 },
        { kind: 'box', color: 'other', x: -0.3, y: 0.5085, w: 1.6, h: 0.8, turn: -8 }
      ],
      words: { kind: 'halves', first: { x: 0.06, top: 0.07, w: 0.86, h: 0.235, rows: 2 }, second: { x: 0.06, foot: 0.93, w: 0.88, h: 0.32, rows: 2 } }
    },
    wide: {
      back: [
        { kind: 'fade', color: 'other', x: 0.41, y: -0.2, w: 0.1, h: 1.4, turn: 9, full: [0, 1.05], cell: 0.024, way: 'right' },
        { kind: 'box', color: 'other', x: 0.509, y: -0.3, w: 0.8, h: 1.6, turn: 9 }
      ],
      words: { kind: 'halves', first: { x: 0.05, top: 0.1, w: 0.335, h: 0.56, rows: 3 }, second: { x: 0.53, foot: 0.9, w: 0.42, h: 0.6, rows: 3 } }
    }
  }
]

/** A design's layout and colouring, or null for a name that is in no table. */
/* ------------------------------------------------------------ over the live video */

/** An ink card behind the small words, the accent's behind the big ones, close under one another. */
const cards: readonly ShapeRow[] = [
  { kind: 'box', color: 'card', on: 'lead', x: 0, y: 0, w: 1, h: 1, padX: 0.024, padY: 0.017 },
  { kind: 'box', color: 'band', on: 'big', x: 0, y: 0, w: 1, h: 1, padX: 0.028, padY: 0.026 },
  { kind: 'box', color: 'card', on: 'tail', x: 0, y: 0, w: 1, h: 1, padX: 0.028, padY: 0.02 }
]
const PROPS: readonly PictureKind[] = ['stands', 'free']
const CARDS: readonly Colouring[] = [
  { ground: 'ink', card: 'ink', band: 'accent', ...words('light') },
  { ground: 'ink', card: 'accent', band: 'ink', ...words('light') }
]
const label = { live: true, pictures: 1, colours: CARDS } as const
const row = (over: Omit<ColumnRow, 'kind'>): ColumnRow => ({ kind: 'column', ...over })

/**
 * Labels: words on cards over the live video. One place each, for which of them
 * a line gets is said by where the face is while it is said (label.ts), and the
 * places are tried in this order. Over the hair first: under the chin are the
 * captions, and a phone's own buttons.
 */
export const LABELS: readonly Layout[] = [
  {
    id: 'label-top', name: 'Over the hair', ...label,
    tall: { back: cards, picture: { x: 0.56, y: 0.72, w: 0.38, h: 0.2, takes: PROPS, real: true }, words: row({ x: 0.075, w: 0.86, top: 0.056, foot: 0.32, size: 0.9, gap: 0.024, big: { w: 0.8, h: 0.082, rows: 1 } }) },
    square: { back: cards, picture: { x: 0.68, y: 0.66, w: 0.28, h: 0.28, takes: PROPS, real: true }, words: row({ x: 0.065, w: 0.86, top: 0.066, foot: 0.4, size: 1.2, gap: 0.046, big: { w: 0.7, h: 0.13, rows: 1 } }) },
    wide: { back: cards, picture: { x: 0.78, y: 0.6, w: 0.18, h: 0.32, takes: PROPS, real: true }, words: row({ x: 0.05, w: 0.6, top: 0.075, foot: 0.45, size: 1.5, gap: 0.046, big: { w: 0.5, h: 0.17, rows: 1 } }) }
  },
  {
    id: 'label-foot', name: 'Under the chin', ...label,
    tall: { back: cards, picture: { x: 0.62, y: 0.045, w: 0.32, h: 0.17, takes: PROPS, real: true }, words: row({ x: 0.075, w: 0.85, top: 0.56, foot: 0.88, hold: 'foot', size: 0.9, gap: 0.024, big: { w: 0.8, h: 0.082, rows: 1 } }) },
    square: { back: cards, picture: { x: 0.72, y: 0.05, w: 0.24, h: 0.24, takes: PROPS, real: true }, words: row({ x: 0.065, w: 0.86, top: 0.55, foot: 0.93, hold: 'foot', size: 1.2, gap: 0.046, big: { w: 0.7, h: 0.13, rows: 1 } }) },
    wide: { back: cards, picture: { x: 0.8, y: 0.06, w: 0.16, h: 0.28, takes: PROPS, real: true }, words: row({ x: 0.05, w: 0.6, top: 0.5, foot: 0.92, hold: 'foot', size: 1.5, gap: 0.046, big: { w: 0.5, h: 0.17, rows: 1 } }) }
  },
  {
    id: 'label-side', name: 'Beside the face', ...label,
    tall: { back: cards, words: row({ x: 0.075, w: 0.5, top: 0.3, foot: 0.7, hold: 'mid', size: 0.9, gap: 0.024, big: { w: 0.46, h: 0.082, rows: 2 } }) },
    square: { back: cards, words: row({ x: 0.065, w: 0.42, top: 0.2, foot: 0.85, hold: 'mid', size: 1.2, gap: 0.046, big: { w: 0.4, h: 0.14, rows: 2 } }) },
    wide: { back: cards, picture: { x: 0.05, y: 0.62, w: 0.2, h: 0.32, takes: PROPS, real: true }, words: row({ x: 0.04, w: 0.28, top: 0.1, foot: 0.6, hold: 'mid', size: 1.4, gap: 0.046, big: { w: 0.28, h: 0.17, rows: 2 } }) }
  },
  {
    id: 'label-other', name: 'Beside the face', ...label,
    tall: { back: cards, words: row({ x: 0.5, w: 0.44, top: 0.3, foot: 0.7, hold: 'mid', size: 0.9, gap: 0.024, big: { w: 0.44, h: 0.082, rows: 2 } }) },
    square: { back: cards, words: row({ x: 0.54, w: 0.4, top: 0.2, foot: 0.85, hold: 'mid', size: 1.2, gap: 0.046, big: { w: 0.4, h: 0.14, rows: 2 } }) },
    wide: { back: cards, picture: { x: 0.74, y: 0.62, w: 0.2, h: 0.32, takes: PROPS, real: true }, words: row({ x: 0.66, w: 0.3, top: 0.1, foot: 0.6, hold: 'mid', size: 1.4, gap: 0.046, big: { w: 0.3, h: 0.17, rows: 2 } }) }
  }
]

export function designOf(design: string): { layout: Layout; colours: Colouring; colouring: number } | null {
  const [id, at, ...rest] = design.split('.')
  const layout = LAYOUTS.find((l) => l.id === id) ?? LABELS.find((l) => l.id === id)
  const colouring = Number(at)
  if (!layout || rest.length > 0 || !/^\d$/.test(at ?? '') || !layout.colours[colouring]) return null
  return { layout, colours: layout.colours[colouring], colouring }
}
