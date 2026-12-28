import type { CutFacts, Cutout, FilmStretch, PictureBox, PrintLook } from '../cutout'
import type { WholeBecause } from '../cutoutCalls'
import { filmSize } from '../render/dots'
import { DEFAULT_TEXT, type CardShape, type TextSpec, type Transform } from '../timeline'
import { numberIn, signOf, turnIn, withoutIn } from './kinds'
import { faceFor, type Measure } from './letters'
import { designOf, frameShape, type Anchor, type FrameRow, type Layout, type OrderKey, type ShapeRow } from './layouts'
import { inCard, placePicture, type CutLine, type PictureAt, type PictureProblem } from './pictureAt'
import { DOT_LEAST, DOT_MOST } from './looks'
import { BETWEEN, movedBy, offsetFor, setWords, type Box, type Parts, type TextBox } from './setWords'
import { isFilm } from './types'
import type { BigWords, PosterLook, PosterPartName, PosterPicture, PosterRole } from './types'
import { partsOf, plain, wordCount, wordsOf } from './words'

/**
 * One poster: a line, its big words, its pictures and a design, to the clips
 * it is made of, back to front, each with its place, its colour and its part.
 * Nothing is drawn here and nothing is on a timeline yet: the row's small
 * picture, the printer and `lay.ts` all read the same answer, so what a row
 * shows is what is built.
 */

export const TOO_LONG = 'Too long for one poster'

/** A picture for a line, with what is known of it: of a video, over all the frames its poster stands for. */
export interface KnownPicture {
  picture: PosterPicture
  facts: CutFacts
  /** It has clear parts of its own, so it needs no finder: every prop, a logo. */
  clear: boolean
  /** Of a video: whoever is in it was not looked for, and why. Until then it stands whole. */
  lacks?: Exclude<WholeBecause, 'none'>
}

/** A printed picture a poster needs, before there is one. Equal `key`, equal print. */
export interface PrintWant {
  key: string
  picture: PosterPicture
  cut: Cutout['cut']
  box: PictureBox
  /** The size it is made at, in pixels: a quarter larger than it stands, and never over 2048 long. Of a video as large as it stands (dots.ts `filmSize`). */
  width: number
  height: number
  /** How wide it stands on the canvas, and the canvas's shorter side, in pixels: the dot's step is counted there. */
  shown: number
  side: number
  look: PrintLook
  /** Of a video: the frames, once its place on the timeline is known (films.ts). Until then the small picture of its middle stands for it. */
  film?: FilmStretch
}

/** How a part comes in: with the sheet, by itself from below or from above, or all at once. */
export type Coming = 'sheet' | 'below' | 'above' | 'cut'

export interface PlacedPart {
  part: PosterPartName
  /** Its box in canvas pixels before it is turned, and by how much it is. */
  box: Box
  turn: number
  /** The clip's own place. */
  transform: Transform
  comes: Coming
  /** The big words come after the rest, and what follows them after that. */
  when: 'first' | 'big' | 'after'
  role?: PosterRole
  edge?: PosterRole
  /** A colour card, whole or cut to a shape. */
  card?: { color: string; shape?: CardShape }
  text?: Omit<TextSpec, 'version'>
  print?: PrintWant
  /** One of the app's props as it is, by its name. */
  prop?: string
  /** Where a straight edge of the picture cuts what it shows. */
  cuts?: CutLine[]
  heads?: Box[]
}

export interface PlacedPoster {
  /** `<layout>.<colouring>` */
  design: string
  layout: Layout
  ground: PosterRole
  parts: PlacedPart[]
  prints: PrintWant[]
  /** The words that are set big, for the row to mark: a number, or what the line does without, may be others than the pick's. */
  big: BigWords
  /** How many times as tall as the small words the big ones are. */
  ratio: number
}

export type Placing = { ok: true; poster: PlacedPoster } | { ok: false; why: string }

/** Why a design is not offered for a line, in the words its card says. */
export const WHY = {
  long: 'This line has too many words for this design',
  bigLast: 'Here the big word has to be the last one',
  mark: 'For a question or a quote',
  number: 'Here the big word has to be a number',
  after: 'Here something has to follow the number',
  without: 'For a line that says no to something',
  halves: 'For a line with a turn in the middle',
  picture: 'This design needs a picture',
  several: 'This design needs two or three pictures',
  whole: 'This design needs a picture with clear parts, or one that was cut out',
  person: 'For a person seen to the chest or the waist',
  edge: 'The picture is cut off at its edge, and here that would show',
  face: 'A face would be cut off here',
  wide: 'These pictures are too wide to stand side by side',
  apart: 'The heads are too far apart for a word at one of them',
  drawn: 'This design is for a photo',
  none: 'There is no such design'
} as const

const PROBLEM: Record<PictureProblem, string> = { edge: WHY.edge, face: WHY.face, wide: WHY.wide, person: WHY.person, uncut: WHY.whole }

/* ------------------------------------------------------------------ colours */

const hex = (color: string): number[] => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))

/** The light colour: the look's own, or its paper moved more than half way to white. */
export function lightOf(look: Pick<PosterLook, 'paper' | 'light'>): string {
  if (look.light) return look.light
  return `#${hex(look.paper).map((v) => Math.round(v + (255 - v) * 0.55).toString(16).padStart(2, '0')).join('')}`
}
export const colourOf = (look: PosterLook, role: PosterRole): string => (role === 'light' ? lightOf(look) : look[role]).toLowerCase()

/** How far apart two colours are for an eye that reads (WCAG): 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((color) => {
    const [r, g, bl] = hex(color).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  })
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** Large letters are read from 3 on. */
const READ = 3

/** The role some words wear on a colour: their own, but a number is never the accent on ink, and what could not be read there takes the role that can. */
function readable(role: PosterRole, on: PosterRole, text: string, look: PosterLook): PosterRole {
  const [mine, ground] = [colourOf(look, role), colourOf(look, on)]
  if (!(role === 'accent' && on === 'ink' && /\p{N}/u.test(text)) && contrast(mine, ground) >= READ) return role
  const others = (['light', 'paper', 'ink'] as const).filter((r) => r !== role)
  return others.reduce((a, b) => (contrast(colourOf(look, b), ground) > contrast(colourOf(look, a), ground) ? b : a))
}

/* ----------------------------------------------------------------- the parts */

/** The order of a poster's parts, back to front, where a frame does not say another. */
const ORDER: readonly OrderKey[] = ['back', 'mark', 'picture', 'over', 'lead', 'big', 'tail']

const flat: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }
const r5 = (v: number): number => Math.round(v * 1e5) / 1e5

/** A card's place: a plain one is pulled to its box, a shape is as large as `scale` makes it and keeps itself. */
function cardPlace(box: Box, turn: number, W: number, H: number, ratio?: number): Transform {
  const at = { x: r5(((box.x + box.w / 2) / W - 0.5) * 2), y: r5(((box.y + box.h / 2) / H - 0.5) * 2), rotation: turn, opacity: 1 }
  if (ratio === undefined) return { ...at, scale: r5(box.w / W), scaleY: r5(box.h / H), fit: 'cover' }
  return { ...at, scale: r5(box.w / Math.min(W, H * ratio)), fit: 'contain' }
}

/** A picture's place: a box of its own shape, so nothing of it is cut and none of its place stays empty. */
const picturePlace = (box: Box, turn: number, W: number, H: number): Transform => ({ ...cardPlace(box, turn, W, H), fit: 'contain' })

/** A point turned about another, in degrees. */
function turned(x: number, y: number, by: number, cx: number, cy: number): [number, number] {
  const a = (by * Math.PI) / 180
  const [dx, dy] = [x - cx, y - cy]
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)]
}
/** A box carried round with a turn about a point: it turns about its own middle, and its middle goes round. */
function carried(box: Box, turn: { by: number; x: number; y: number }): Box {
  const [x, y] = turned(box.x + box.w / 2, box.y + box.h / 2, turn.by, turn.x, turn.y)
  return { ...box, x: x - box.w / 2, y: y - box.h / 2 }
}

/** The line round big letters, as a share of their size: wider where it alone tells them from what they lie on. */
const EDGE = 0.036
const WIDE_EDGE = 0.09

/** The words as the text painter takes them: their rows by hand, the first baseline where it was measured to stand. */
function textSpec(text: TextBox, color: string, edge: string | undefined, lost: boolean, W: number, H: number): Omit<TextSpec, 'version'> {
  // Room for one word more by hand, and no row ever breaks by itself: not in a small export either, where small letters are wider ones (letters.ts).
  const wide = Math.min(1, (Math.max(text.box.w, text.run) * 1.08) / W + 0.06)
  const margin = r5((1 - wide) / 2)
  return {
    ...DEFAULT_TEXT,
    ...text.face,
    content: text.rows.join('\n'),
    size: text.px / H,
    color,
    align: text.align,
    position: 'top',
    shadow: 0,
    stroke: edge ? (text.key === 'big' ? (lost ? WIDE_EDGE : EDGE) : 0.12) + (text.stroke ?? 0) : (text.stroke ?? 0),
    strokeColor: edge ?? color,
    margin,
    offsetX: r5(text.align === 'center' ? (text.box.x + text.box.w / 2) / W - 0.5 : text.origin / W - margin),
    offsetY: r5(offsetFor(text.base, text.px, H)),
    ...(text.step ? { leading: Math.round((text.step / text.px) * 1e4) / 1e4 } : {})
  }
}

/** A shape's own numbers. A fade's dots are drawn at the canvas's size and grow with the card, so their step is given back. */
function shapeOf(row: ShapeRow, box: Box, scale: (ratio: number) => number): CardShape | undefined {
  const ratio = Math.min(20, Math.max(0.05, Math.round((box.w / box.h) * 1e4) / 1e4))
  switch (row.kind) {
    case 'box':
      return undefined
    case 'circle':
      return { kind: 'circle' }
    case 'round':
      return { kind: 'round', ratio, radius: row.radius ?? 0.5 }
    case 'burst':
      return { kind: 'burst', points: row.points ?? 20, deep: row.deep ?? 0.82 }
    case 'brush':
      return { kind: 'brush', ratio, seed: row.seed ?? 3 }
    case 'fade':
      return { kind: 'fade', ratio, cell: Math.round(((row.cell ?? 0.024) / scale(ratio)) * 1e5) / 1e5, from: row.full?.[0] ?? 0, to: row.full?.[1] ?? 1, way: row.way ?? 'down' }
  }
}

/** The longest side a print is made at, and how much larger than it stands: a camera move goes closer. */
const LONGEST = 2048
const LARGER = 1.25

/** A print that is to stand `size` large on the canvas. `video`: the size of the video it is of. */
export function printWant(what: Pick<PrintWant, 'picture' | 'cut' | 'box' | 'look' | 'film'>, size: { w: number; h: number }, canvas: { width: number; height: number }, video?: { width: number; height: number }): PrintWant {
  const k = Math.min(LARGER, LONGEST / Math.max(size.w, size.h))
  const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2))
  const { picture, cut, box, look, film } = what
  const shown = Math.round(size.w)
  const made = video ? filmSize({ width: box.width * video.width, height: box.height * video.height }, shown) : { width: even(size.w * k), height: even(size.h * k) }
  const want: Omit<PrintWant, 'key'> = { picture, cut, box, ...made, shown, side: Math.min(canvas.width, canvas.height), look, ...(film ? { film } : {}) }
  return { key: JSON.stringify(want), ...want }
}

function printFor(known: KnownPicture, whole: boolean, at: PictureAt, dots: number, ground: PosterRole | null, look: PosterLook, canvas: { width: number; height: number }): PrintWant {
  const { rect } = at
  // A small thing needs a dozen dots across to be itself.
  const fits = Math.min(rect.w, rect.h) / Math.min(canvas.width, canvas.height) / 14
  return printWant({
    picture: known.picture,
    cut: whole ? 'whole' : known.clear ? 'clear' : 'subject',
    box: at.box,
    look: {
      kind: 'dots', dot: Math.round(Math.max(DOT_LEAST, Math.min(DOT_MOST, look.dot * dots, fits)) * 1e5) / 1e5,
      ink: colourOf(look, 'ink'), paper: colourOf(look, 'light'), ...(ground ? { ground: colourOf(look, ground) } : {})
    }
  }, rect, canvas, isFilm(known.picture) ? known.facts : undefined)
}

/* ------------------------------------------------------------- the poster */

export interface PosterInput {
  /** The line as it was typed. */
  line: string
  /** Nobody typed it: a comma at its end, or at the end of the big words, is the transcriber's, and is not set. */
  spoken?: boolean
  big: BigWords
  /** The words were chosen by hand: a design with big words of its own is then not offered. */
  bigByHand?: boolean
  design: string
  pictures: readonly KnownPicture[]
  look: PosterLook
  canvas: { width: number; height: number }
  measure: Measure
}

/** "3 am" is one thing; "14 days" is 14, and days. */
const ONE_THING = /^(?:am|pm|a\.m|p\.m|k|x|%)$/

/** The words as this layout parts them, or why it cannot. */
export function partedFor(layout: Layout, line: string, big: BigWords, byHand: boolean, spoken = false): Parts | string {
  const bare = (words: string): string => (spoken ? words.replace(/[,;:]+$/, '') : words)
  const wall = layout.tall.words.kind
  if (wall === 'halves') {
    const at = turnIn(line)
    if (at < 0 || byHand) return WHY.halves
    const words = wordsOf(line)
    const halves: [string, string] = [words.slice(0, at).join(' '), words.slice(at).join(' ')]
    // Both are large; the row goes on marking its own.
    const [first, second] = halves.map(bare)
    return { lead: first, big: second, tail: '', halves: [first, second], at: big }
  }
  let at: BigWords = big
  if (layout.takes === 'number') {
    const number = numberIn(line, big)
    if (number < 0) return WHY.number
    at = { from: number, count: ONE_THING.test(plain(wordsOf(line)[number + 1] ?? '')) ? 2 : 1 }
  }
  if (layout.takes === 'without') {
    const without = withoutIn(line)
    if (!without) return WHY.without
    if (!byHand || big.from === 0) at = without
  }
  const { lead, big: said, tail } = partsOf(line, at)
  // Under a number as high as the frame a comma is a blot.
  const parts: Parts = { lead: lead.replace(BETWEEN, ''), big: layout.takes === 'number' ? said.replace(/[.,;:]+$/, '') : bare(said), tail: bare(tail.replace(BETWEEN, '')), at }
  if (layout.bigLast && parts.tail) return WHY.bigLast
  // Its floor is for the words after it, and an empty one is half a poster.
  if (layout.takes === 'number' && !parts.tail) return WHY.after
  if (wall !== 'sign') return parts
  const mark = signOf(line)
  if (!mark) return WHY.mark
  const key = mark === '?' ? (parts.tail ? 'tail' : 'big') : parts.lead ? 'lead' : 'big'
  const unmarked = mark === '?' ? parts[key].replace(/\s*\?(["”’']?)$/, '$1') : parts[key].replace(/^["“‘']\s*/, '')
  // "Why ?" with a space, or a mark that is the big word: nothing is left to set large.
  if (/^["”’']?$/.test(unmarked)) return WHY.mark
  return { ...parts, [key]: unmarked, mark }
}

/** Longer than any line a poster holds, in words and in characters: not even tried. */
const MOST_WORDS = 18
const MOST_CHARS = 240

/** How much the words give way to a close face: whether its picture may begin higher, the hair over a third of a word that stands behind it, and how large the big word stays. */
const GIVES: readonly { rises: boolean; big: number }[] = [{ rises: false, big: 1 }, { rises: true, big: 1 }, { rises: true, big: 0.85 }, { rises: true, big: 0.7 }]
const HAIR_OVER = 0.34

export function placePoster(input: PosterInput): Placing {
  const film = input.pictures.some(({ picture }) => isFilm(picture))
  let first: Placing | null = null
  for (const gives of film ? GIVES : GIVES.slice(0, 1)) {
    const got = placeWith(input, gives)
    if (got.ok || got.why !== WHY.face) return got.ok ? got : (first ?? got)
    first ??= got
  }
  return first!
}

function placeWith(input: PosterInput, gives: (typeof GIVES)[number]): Placing {
  const no = (why: string): Placing => ({ ok: false, why })
  const design = designOf(input.design)
  if (!design) return no(WHY.none)
  const { layout, colours } = design
  const { line, look, canvas, measure } = input
  const given = input.pictures.map(plainThing)
  const [W, H] = [canvas.width, canvas.height]
  if (line.length > MOST_CHARS || wordCount(line) > MOST_WORDS) return no(WHY.long)
  const parts = partedFor(layout, line, input.big, input.bigByHand ?? false, input.spoken)
  if (typeof parts === 'string') return no(parts)
  if (layout.pictures === 1 && given.length < 1 && !layout.live) return no(WHY.picture)
  if (layout.pictures === 3 && given.length < 2) return no(WHY.several)
  const shape = frameShape(canvas)
  const drawn: FrameRow = layout[shape]
  const frame: FrameRow = gives.big < 1 && 'big' in drawn.words ? ({ ...drawn, words: { ...drawn.words, big: { ...drawn.words.big, h: drawn.words.big.h * gives.big } } } as FrameRow) : drawn
  const words = setWords(frame.words, parts, { width: W, height: H, shape, measure, letters: look.letters })
  if (!words) return no(WHY.long)

  const boxes: Partial<Record<Anchor, Box>> = { ...(words.floor ? { floor: words.floor } : {}) }
  for (const { key, box } of words.texts) {
    const known = boxes[key]
    // Several rows of small words, each a card: one box round them.
    boxes[key] = known ? around(known, box) : box
  }
  const wordsFoot = Math.max(...words.texts.map((t) => t.box.y + t.box.h))

  const S = Math.min(W, H)

  /* ---- the picture ---- */
  const pictures: { at: PictureAt; print: PrintWant; ground?: PosterRole }[] = []
  let pushed = 0
  /** One of the app's own as it is, over a live video: there without a word being lost where none fits. */
  let prop: PlacedPart | null = null
  const row = frame.picture
  if (row?.real) {
    const known = given[0]
    const slot: Box = { x: row.x * W, y: row.y * H, w: row.w * W, h: row.h * H }
    const at = known && 'prop' in known.picture ? placePicture(row, known.facts, slot, canvas) : null
    if (at && typeof at !== 'string' && !words.texts.some((t) => overlaps(t.box, at.rect, 0.02 * S))) {
      prop = { part: 'picture', box: at.rect, turn: 0, transform: picturePlace(wholeOf(at), 0, W, H), comes: at.rect.y + at.rect.h / 2 < H / 2 ? 'above' : 'below', when: 'first', prop: (known.picture as { prop: string }).prop }
    }
  } else if (row) {
    const slot: Box = { x: row.x * W, y: row.y * H, w: row.w * W, h: row.h * H }
    const down = (y: number): void => {
      slot.h = slot.y + slot.h - y
      slot.y = y
    }
    const big = boxes.big!
    if (row.on === 'foot') slot.h = big.y + 0.004 * H - slot.y
    if (row.on === 'foot' && boxes.lead && overlapsAcross(slot, boxes.lead)) down(Math.max(slot.y, boxes.lead.y + boxes.lead.h + 0.022 * H))
    if (row.on === 'over') down(big.y + big.h * (1 - (gives.rises ? HAIR_OVER : (row.lap ?? 0))))
    if (row.on === 'under') down(big.y + big.h - (row.lap ?? 0) * H)
    if (row.below) {
      const riding = (frame.back ?? []).filter((s) => s.rides).map((s) => shapeBox(s, boxes, W, H, S)!.y)
      if (gives.rises && row.card === undefined) down(Math.min(slot.y, wordsFoot + 0.028 * H))
      pushed = Math.max(0, wordsFoot + 0.028 * H - slot.y, ...riding.map((y) => wordsFoot + 0.014 * H - y))
      down(slot.y + pushed)
    }
    if (row.cards) {
      const set = given.slice(0, row.cards.length)
      if (slot.h < 0.3 * H) return no(WHY.long)
      const side = sideBySide(set, slot, W, H, false)
      const at = typeof side === 'string' && row.stacked ? sideBySide(set, slot, W, H, true) : side
      if (typeof at === 'string') return no(PROBLEM[at])
      for (const [i, one] of at.entries()) {
        const role = colours[row.cards[i]]
        pictures.push({ at: one, print: printFor(set[i], !set[i].facts.found, one, 1, role, look, canvas), ground: role })
      }
    } else {
      const known: KnownPicture | undefined = layout.own ? ownPicture(layout.own) : given[0]
      if (!known) return no(WHY.picture)
      const whole = row.card !== undefined || !known.facts.found
      if (whole && known.clear) return no(WHY.drawn)
      const at = placePicture(row, known.facts, slot, canvas, gives.rises)
      if (typeof at === 'string') return no(PROBLEM[at])
      if (whole && at.rect.h < 0.18 * H) return no(WHY.long)
      if (row.on === 'under' && at.heads.some((head) => big.y + big.h - head.y > 0.34 * head.h)) return no(WHY.face)
      pictures.push({ at, print: printFor(known, whole, at, row.dots ?? 1, null, look, canvas) })
      if (row.on === 'over' || row.on === 'under') {
        followHead(words.texts, at, frame.words, W)
        boxes.big = words.texts.find((t) => t.key === 'big')!.box
        if (!(at.heads.length > 0 ? at.heads : [at.rect]).some((head) => overlapsAcross(head, boxes.big!))) return no(WHY.apart)
        boxes.lead = words.texts.find((t) => t.key === 'lead')?.box
      }
    }
    const first = pictures[0].at.rect
    boxes.picture = first
  }

  /* ---- the shapes ---- */
  const shapes = (rows: readonly ShapeRow[] | undefined): PlacedPart[] =>
    (rows ?? []).flatMap((s): PlacedPart[] => {
      const role = colours[s.color]
      if (!role || (s.beside && !boxes[s.beside])) return []
      let box = shapeBox(s, boxes, W, H, S)
      if (!box) return []
      if (s.rides) box.y += pushed
      if (s.head && pictures[0]) box = underCut(behindHead(box, pictures[0].at), role, pictures[0].at)
      if (s.from) {
        const anchor = boxes[s.from.on]!
        const y = anchor.y + anchor.h * s.from.at
        box = { ...box, y, h: box.y + box.h - y }
      }
      if (s.yields && words.texts.some((t) => overlaps(t.box, box!, 0.02 * H))) return []
      const turn = (s.turn ?? 0) + (s.on && s.on !== 'picture' && words.turn ? words.turn.by : 0)
      if (s.on && s.on !== 'picture' && words.turn) box = carried(box, words.turn)
      const scale = (ratio: number): number => box!.w / Math.min(W, H * ratio)
      const cut = shapeOf(s, box, scale)
      const ratio = cut && ('ratio' in cut ? cut.ratio : 1)
      // Over a live video a card with nothing on it yet is a stain: each comes with its words.
      const when = layout.live && s.on === 'tail' ? 'after' : layout.live && s.on === 'big' ? 'big' : 'first'
      return [{ part: 'shape', box, turn, transform: cardPlace(box, turn, W, H, ratio), comes: layout.live ? 'cut' : 'sheet', when, role, card: { color: colourOf(look, role), ...(cut ? { shape: cut } : {}) } }]
    })

  const ground: PlacedPart = {
    part: 'ground', box: { x: 0, y: 0, w: W, h: H }, turn: 0, transform: { ...flat, fit: 'cover' }, comes: 'sheet', when: 'first', role: colours.ground,
    card: { color: colourOf(look, colours.ground) }
  }
  const groups: Record<OrderKey, PlacedPart[]> = {
    back: shapes(frame.back),
    over: shapes(frame.over).map((p) => ({ ...p, part: 'over' })),
    picture: prop ? [prop] : pictures.map(({ at, print, ground: on }) => ({
      part: 'picture', box: at.rect, turn: at.turn, transform: picturePlace(at.rect, at.turn, W, H), comes: 'sheet', when: 'first', print, cuts: at.cuts, heads: at.heads,
      ...(on ? { role: on } : {})
    })),
    mark: [], lead: [], big: [], tail: []
  }
  const order = frame.order ?? ORDER
  // What stands behind a text has to be known before its colour is: the texts go in last.
  const cards = [...(layout.live ? [] : [ground]), ...order.flatMap((key) => groups[key])]
  const designed = 'edge' in frame.words && frame.words.edge ? colours[frame.words.edge] : undefined
  for (const text of words.texts) {
    const named = text.key === 'mark' ? colours.mark : colours[text.key]
    const box = words.turn ? carried(text.box, words.turn) : text.box
    const turn = words.turn?.by ?? 0
    const under = order.indexOf('over') < order.indexOf(text.key) ? cards : cards.filter((c) => c.part !== 'over')
    const lost = (role: PosterRole): boolean => text.key !== 'mark' && liesOn(under, box, turn).some((on) => contrast(colourOf(look, role), colourOf(look, on)) < READ)
    const plain = designed ? named : readable(named, text.key === 'mark' ? colours.ground : (behind(under, box.x + box.w / 2, box.y + box.h / 2) ?? colours.ground), text.rows.join(' '), look)
    // A word that lies on two colours and is lost on one of them keeps its own, and has a line of the ground's round it.
    const lined = !designed && text.key === 'big' && lost(plain)
    const [role, edge] = lined ? [named, colours.ground] : [plain, designed]
    const spec = textSpec(text, colourOf(look, role), edge && colourOf(look, edge), lost(role), W, H)
    groups[text.key].push({
      part: text.key === 'mark' ? 'shape' : text.key, box, turn,
      transform: words.turn ? turnedCard(words.turn, W, H) : { ...flat },
      comes: layout.live ? 'cut' : 'sheet', when: text.key === 'big' ? 'big' : text.key === 'tail' ? 'after' : 'first', role, ...(edge ? { edge } : {}), text: { ...spec, ...faceFor(text.face, spec.content) }
    })
  }
  const all = [...(layout.live ? [] : [ground]), ...order.flatMap((key) => groups[key])]
  if (layout.live) return { ok: true, poster: { design: input.design, layout, ground: colours.ground, parts: all, prints: [], big: parts.at, ratio: words.ratio } }
  arrive(all, groups, W, H)
  if (cutsShown(all, W, H).length > 0) return no(WHY.edge)
  if (groups.picture.some((picture) => faceLost(picture, all.slice(all.indexOf(picture) + 1), W, H))) return no(WHY.face)
  return { ok: true, poster: { design: input.design, layout, ground: colours.ground, parts: all, prints: pictures.map((p) => p.print), big: parts.at, ratio: words.ratio } }
}

/** A round card where the heads are: behind all of them when it holds them, else behind the one nearest to it. In the middle of a wide frame it hung empty beside the person, or between two. */
function behindHead(box: Box, { heads }: PictureAt): Box {
  if (heads.length === 0) return box
  const [a, b] = [Math.min(...heads.map((head) => head.x)), Math.max(...heads.map((head) => head.x + head.w))]
  const middle = box.x + box.w / 2
  const nearest = heads.map((head) => head.x + head.w / 2).reduce((x, y) => (Math.abs(y - middle) < Math.abs(x - middle) ? y : x))
  return { ...box, x: (b - a < 0.8 * box.w ? (a + b) / 2 : nearest) - box.w / 2 }
}

/** A round card behind the flat top of a head: raised till that edge lies on it where nobody can tell the two apart, and else begun under it. */
function underCut(box: Box, role: PosterRole, at: PictureAt): Box {
  const top = at.cuts.find((c) => c.side === 'top')
  if (!top || at.rect.y <= 0) return box
  const R = box.w / 2
  const middle = (top.from + top.to) / 2
  const cx = middle + Math.min(0.2 * R, Math.max(-0.2 * R, box.x + R - middle))
  if (role !== 'ink') return { ...box, x: cx - R, y: Math.max(box.y, at.rect.y + 2) }
  const half = Math.min(R, Math.max(cx - top.from, top.to - cx) + 0.03 * R)
  return { ...box, x: cx - R, y: Math.min(box.y, at.rect.y - R + Math.sqrt(R * R - half * half)) }
}

/** A whole-canvas card turned about a point: turned about its own middle, and moved so the point stays. */
function turnedCard(turn: { by: number; x: number; y: number }, W: number, H: number): Transform {
  const [x, y] = turned(W / 2, H / 2, turn.by, turn.x, turn.y)
  return { x: r5((x - W / 2) / (W / 2)), y: r5((y - H / 2) / (H / 2)), scale: 1, rotation: turn.by, opacity: 1 }
}

function shapeBox(s: ShapeRow, boxes: Partial<Record<Anchor, Box>>, W: number, H: number, S: number): Box | null {
  if (s.on) {
    const o = boxes[s.on]
    if (!o) return null
    const [px, py] = [(s.padX ?? 0) * S, (s.padY ?? 0) * S]
    const y = o.y - py + (s.y ?? 0) * (o.h + 2 * py)
    const h = (s.h ?? 1) * (o.h + 2 * py)
    if (s.across) return { x: (s.x ?? 0) * W, y, w: (s.w ?? 1) * W, h }
    if (s.toEdge) return { x: o.x + (s.x ?? 0) * o.w, y, w: W - o.x - (s.x ?? 0) * o.w, h }
    return { x: o.x - px + (s.x ?? 0) * (o.w + 2 * px), y, w: (s.w ?? 1) * (o.w + 2 * px), h }
  }
  if (s.cx !== undefined && s.cy !== undefined) {
    const [w, h] = [(s.d ?? s.dw ?? 0) * S, (s.d ?? s.dh ?? 0) * S]
    return { x: s.cx * W - w / 2, y: s.cy * H - h / 2, w, h }
  }
  return { x: (s.x ?? 0) * W, y: (s.y ?? 0) * H, w: (s.w ?? 1) * W, h: (s.h ?? 1) * H }
}

const around = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)]
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
const overlaps = (a: Box, b: Box, air = 0): boolean => a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air
/** The place of a whole picture, of which this part stands there. */
const wholeOf = ({ box, rect }: PictureAt): Box => ({ x: rect.x - (box.x / box.width) * rect.w, y: rect.y - (box.y / box.height) * rect.h, w: rect.w / box.width, h: rect.h / box.height })
const overlapsAcross = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w

/** Several pictures over one place, each in a card from one whole pixel to the next, so no line of the ground shows between two. */
function sideBySide(set: readonly KnownPicture[], slot: Box, W: number, H: number, stacked: boolean): PictureAt[] | PictureProblem {
  const out: PictureAt[] = []
  const [x0, y0, x1, y1] = [Math.round(slot.x), Math.round(slot.y), W, H]
  for (const [i, { facts }] of set.entries()) {
    const part = (from: number, to: number): [number, number] => [Math.round(from + ((to - from) * i) / set.length), Math.round(from + ((to - from) * (i + 1)) / set.length)]
    const [left, right] = stacked ? [x0, x1] : part(x0, x1)
    const [top, foot] = stacked ? part(y0, y1) : [y0, y1]
    const at = inCard(facts, { x: left, y: top, w: right - left, h: foot - top })
    if (typeof at === 'string') return at
    out.push(at)
  }
  return out
}

/**
 * Words that lie over a head or under one go to where the head is, as little
 * as they must, and words that are set in the middle to its middle: a short
 * word stayed at its margin while the head stood in the middle of a square
 * frame. Over a head the photo's top edge cut they have to
 * hide all of that edge.
 */
function followHead(texts: TextBox[], at: PictureAt, words: FrameRow['words'], W: number): void {
  const big = texts.find((t) => t.key === 'big')
  if (!big || !('x' in words)) return
  const top = at.cuts.find((c) => c.side === 'top')
  const heads = at.heads.length > 0 ? at.heads : [at.rect]
  const [a, b] = [Math.min(...heads.map((head) => head.x)), Math.max(...heads.map((head) => head.x + head.w))]
  const [from, to] = top ? [top.from - 0.08 * big.box.h, top.to + 0.08 * big.box.h] : [a + (b - a) * 0.25, b - (b - a) * 0.25]
  const least = Math.min(...texts.map((t) => t.box.x))
  const most = Math.max(...texts.map((t) => t.box.x + t.box.w))
  const wish = 'align' in words && words.align === 'center' ? (from + to) / 2 - big.box.x - big.box.w / 2 : to > big.box.x + big.box.w ? to - big.box.x - big.box.w : from < big.box.x ? from - big.box.x : 0
  const by = Math.min(Math.max(0, (1 - words.x) * W - most), Math.max(Math.min(0, words.x * W - least), wish))
  if (by !== 0) for (const [i, text] of texts.entries()) texts[i] = movedBy(text, by)
}

/** A prop has no face: the outline of a gift has two tops, and they were read as two heads. */
const plainThing = (known: KnownPicture): KnownPicture => ('prop' in known.picture && known.facts.heads.length > 0 ? { ...known, facts: { ...known.facts, heads: [] } } : known)

/** All that is asked of a picture the layout brings: the part of it that is drawn. */
const ownPicture = ({ prop, box }: NonNullable<Layout['own']>): KnownPicture => ({
  picture: { prop }, clear: true,
  facts: { width: 1024, height: 1024, found: true, box, edges: { top: false, foot: false, left: false, right: false }, heads: [] }
})

/** The colour at a point: that of the last full card there. `round`: how far from its middle a round one counts, as a share of its width. */
function behind(under: readonly PlacedPart[], x: number, y: number, round = 0.41, brushes = false): PosterRole | null {
  for (let i = under.length - 1; i >= 0; i--) {
    const { card, role, box: b, turn } = under[i]
    if (!card || !role || card.shape?.kind === 'fade' || (card.shape?.kind === 'brush' && !brushes)) continue
    const [px, py] = turned(x, y, -turn, b.x + b.w / 2, b.y + b.h / 2)
    if (px < b.x || px > b.x + b.w || py < b.y || py > b.y + b.h) continue
    if ((card.shape?.kind === 'circle' || card.shape?.kind === 'burst') && Math.hypot(px - b.x - b.w / 2, py - b.y - b.h / 2) > b.w * (card.shape.kind === 'circle' ? round : 0.41)) continue
    return role
  }
  return null
}

/** The colours a text's box lies on, a brush's too: each that is under more than a tenth of it. */
function liesOn(under: readonly PlacedPart[], box: Box, turn: number): PosterRole[] {
  const seen = new Map<PosterRole, number>()
  const [across, down] = [12, 5]
  for (let i = 0; i < across * down; i++) {
    const [x, y] = turned(box.x + (((i % across) + 0.5) / across) * box.w, box.y + ((Math.floor(i / across) + 0.5) / down) * box.h, turn, box.x + box.w / 2, box.y + box.h / 2)
    const role = behind(under, x, y, 0.5, true)
    if (role) seen.set(role, (seen.get(role) ?? 0) + 1 / across / down)
  }
  return [...seen].filter(([, share]) => share > 0.1).map(([role]) => role)
}

/* ----------------------------------------------------------- how it comes in */

/**
 * A picture an edge of which cuts what it shows comes in along that edge, so
 * the cut is never in the frame: hung from the top it comes from above, on its
 * foot from below. What covers a cut comes with the picture, and so do the
 * words on it. One that is cut above and below by the frame itself cannot move
 * at all: the whole poster cuts in. And where a word hides the flat top of a
 * head, all of the poster comes as one: the edge shows between two letters
 * wherever what is behind them is not as dark as the hair.
 */
function arrive(all: readonly PlacedPart[], groups: Record<OrderKey, PlacedPart[]>, W: number, H: number): void {
  const [picture] = groups.picture
  if (!picture?.cuts?.length) return
  const cut = (side: CutLine['side']): boolean => picture.cuts!.some((c) => c.side === side)
  const { box } = picture
  const atFrame = { top: cut('top') && box.y <= 0, foot: cut('foot') && box.y + box.h >= H }
  if (atFrame.top && atFrame.foot) {
    for (const part of all) part.comes = 'cut'
    return
  }
  if (cut('top') && !atFrame.top) {
    for (const part of all) part.comes = 'below'
    for (const big of groups.big) big.when = 'first'
    return
  }
  const comes: Coming = atFrame.top ? 'above' : 'below'
  picture.comes = comes
  const block = groups.over.filter((over) => overlaps(over.box, box))
  for (const over of block) over.comes = comes
  if (block.length > 0) for (const text of [...groups.lead, ...groups.big, ...groups.tail]) text.comes = comes
}

/** How far from its place a part is at a share of its way in, as the slides move (transitions/registry.ts). */
export function offsetAt(comes: Coming, p: number, sheet: 'left' | 'up', W: number, H: number): [number, number] {
  const left = (1 - p) ** 2
  const way = comes === 'sheet' ? sheet : comes
  return way === 'cut' ? [0, 0] : way === 'left' ? [W * left, 0] : way === 'above' ? [0, -H * left] : [0, H * left]
}

/** The straight cuts that would be seen, at rest or on the way in: none, or the poster is not offered. */
export function cutsShown(parts: readonly PlacedPart[], W: number, H: number): CutLine[] {
  const seen: CutLine[] = []
  const steps = [1, 0.85, 0.6, 0.35, 0.15]
  parts.forEach((picture, i) => {
    for (const cut of picture.cuts ?? []) {
      const shown = (['left', 'up'] as const).some((sheet) =>
        steps.some((p) => {
          const [dx, dy] = offsetAt(picture.comes, p, sheet, W, H)
          const { box } = picture
          const upright = cut.side === 'left' || cut.side === 'right'
          for (let k = 0; k <= 24; k++) {
            const along = cut.from + ((cut.to - cut.from) * k) / 24
            const x = dx + (upright ? (cut.side === 'left' ? box.x : box.x + box.w) : along)
            const y = dy + (upright ? along : cut.side === 'top' ? box.y : box.y + box.h)
            // On the frame's own edge it is no line, and past it there is nothing.
            if (x <= 1 || x >= W - 1 || y <= 1 || y >= H - 1) continue
            if (parts.slice(i + 1).some((over) => over.part !== 'big' && covers(over, x, y, offsetAt(over.comes, p, sheet, W, H)))) continue
            // Between two letters the edge is seen, unless what is behind it is the print's own dark.
            if (cut.side === 'top' && parts.some((over) => over.part === 'big' && covers(over, x, y, offsetAt(over.comes, p, sheet, W, H))) && behind(parts.slice(0, i), x - dx, y - dy, 0.5) === 'ink') continue
            return true
          }
          return false
        })
      )
      if (shown) seen.push(cut)
    }
  })
  return seen
}

/** Whether a part drawn later hides a point: a full card, or the big words' own box, which is drawn close enough to be one. */
function covers(over: PlacedPart, x: number, y: number, [dx, dy]: [number, number]): boolean {
  if (!(over.card && !over.card.shape) && over.part !== 'big') return false
  const { box, turn } = over
  const [px, py] = turned(x - dx, y - dy, -turn, box.x + box.w / 2, box.y + box.h / 2)
  return px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h
}

/** A head that would leave the frame, or lie under a block or a word. The big word may lie on the hair. */
function faceLost(picture: PlacedPart, over: readonly PlacedPart[], W: number, H: number): boolean {
  const hung = picture.cuts!.some((c) => c.side === 'top')
  return picture.heads!.some((flat) => {
    const { box } = picture
    const head = carried(flat, { by: picture.turn, x: box.x + box.w / 2, y: box.y + box.h / 2 })
    const air = 0.05 * head.w
    if (head.x < -air || head.x + head.w > W + air || head.y + head.h > H + 1 || (!hung && head.y < -1)) return true
    return over.some(({ part, box: b }) => {
      if (part === 'picture' || b.x >= head.x + head.w || b.x + b.w <= head.x || b.y >= head.y + head.h * 0.98) return false
      return b.y + b.h > head.y + (part === 'big' ? 0.34 : 0) * head.h
    })
  })
}
