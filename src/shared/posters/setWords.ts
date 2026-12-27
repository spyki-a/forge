import { ASCENT, LINE_HEIGHT } from '../render/textLayout'
import { BIG_FACES, OPTICAL, SMALL_FACE, faceFor, isIndic, type Face, type Ink, type Measure } from './letters'
import type { ColumnRow, FloorRow, FrameShape, HalvesRow, SignRow, WallRow, WordsRow } from './layouts'
import type { BigWords } from './types'

/**
 * The words of a poster to their boxes: how large, on which rows, from which
 * baseline, in whole pixels of the canvas, by the ink of the very letters.
 *
 * The big words have to be big: their capitals at least `BIG_ENOUGH` times as
 * tall as the small words' (rulings R7). By a count of letters, 'comment
 * WEDDING and I will send you the price list' was let through with a big word
 * 1.3 times the small ones. Where a row does not reach it, the small words go
 * down a step or more; where that is not enough, the layout is not offered.
 */
export const BIG_ENOUGH = 2.5
/** A line that is all big words has none to be larger than: 'Congratulations' is no line that is too long. It is only never smaller than small words would be. */
const ALONE_ENOUGH = 1

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** One text card: its rows, and where its first baseline and its ink stand. */
export interface TextBox {
  key: 'lead' | 'big' | 'tail' | 'mark'
  rows: string[]
  face: Face
  px: number
  /** The first row's baseline. */
  base: number
  /** From one row to the next; absent for the small words, which take the painter's own. */
  step?: number
  align: 'left' | 'center'
  /** Of the ink, from the top of the first row's capitals to the last baseline (letters that hang below it are counted in the big words only). */
  box: Box
  /** Where the letters are set from, left of their ink, and how far they run: a quote mark's own width is a tenth more than its ink. */
  origin: number
  run: number
  /** A line of its own colour round it, as a share of its size: Hindi and Telugu in the app's one weight, made as heavy as the big words. */
  stroke?: number
}

export interface WordsAt {
  texts: TextBox[]
  /** The number's floor. */
  floor?: Box
  /** Everything turned by so much about this point. */
  turn?: { by: number; x: number; y: number }
  /** How many times as tall as the small words' capitals the big ones' are; with no small words, as those would be. */
  ratio: number
  /** There are no small words. */
  alone?: boolean
}

export interface Parts {
  lead: string
  big: string
  tail: string
  /** The line's own mark, taken out of its word to be drawn giant. */
  mark?: '?' | '“'
  /** Where the line turns, for the two halves. */
  halves?: [string, string]
  /** The words of the line that are set big. */
  at: BigWords
}

export interface Setting {
  width: number
  height: number
  shape: FrameShape
  measure: Measure
  letters: keyof typeof BIG_FACES
}

/** "Beard ₹150 · Both ₹350": a mark between two things is none at the end of a row. */
export const BETWEEN = /^(?:[·•|/–—-]+\s+)+|(?:\s+[·•|/–—-]+)+$|^[·•|/–—-]+$/g
const split = (text: string): string[] => text.split(/\s+/).filter(Boolean)

/** A text's ink, in ems, at the size it is drawn at. */
const inkAt = ({ measure, width, height }: Setting, text: string, face: Face, px: number): Ink => measure(text, face, (px * 1080) / Math.min(width, height))

/**
 * The small words' size, as a share of the frame's height: a long line is set
 * smaller. On a square and a wide frame a layout's `size` makes up for the
 * lower height. Over six words that is held back, or a line of nine would fill
 * the poster alone.
 */
function smallSize(count: number, size: number, shape: FrameShape): number {
  const by = count <= 3 ? 0.046 : count <= 6 ? 0.041 : count <= 9 ? 0.037 : 0.033
  return by * (count > 6 ? Math.min(size, size * 0.3 + 0.8 * (shape === 'tall' ? 1 : 1.3)) : size)
}
/** The steps the small words go down by where the big ones are not big enough beside them, and the least they are on a phone, as a share of the frame's shorter side. */
const STEPS = [1, 0.93, 0.86, 0.8, 0.7, 0.62, 0.55]
const LEAST_SMALL = 0.034

/* ---------------------------------------------------------- the small words */

interface Small {
  rows: string[]
  px: number
  h: number
  w: number
}

const NONE: Small = { rows: [], px: 0, h: 0, w: 0 }

/** Small words on as few rows as fit, and then as even as those rows can be: no lonely last word. Null when a word alone is too wide. */
function setSmall(text: string, px: number, width: number, setting: Setting): Small | null {
  const words = split(text)
  if (words.length === 0) return NONE
  const face = faceFor(SMALL_FACE, text)
  const wide = (row: string): number => inkAt(setting, row, face, px).width * px
  const widest = Math.max(...words.map(wide))
  if (widest > width) return null
  const go = (most: number): string[] => {
    const rows: string[] = []
    for (const word of words) {
      const last = rows[rows.length - 1]
      if (last !== undefined && wide(`${last} ${word}`) <= most) rows[rows.length - 1] = `${last} ${word}`
      else rows.push(word)
    }
    return rows
  }
  const fewest = go(width).length
  let [low, high] = [Math.max(widest, width * 0.4), width]
  for (let i = 0; i < 8 && high > low; i++) {
    const mid = (low + high) / 2
    if (go(mid).length <= fewest) high = mid
    else low = mid
  }
  const rows = go(high).map((row) => row.replace(BETWEEN, ''))
  return { rows, px, w: Math.max(...rows.map(wide)), h: rows.length * Math.round(px * LINE_HEIGHT) - px * SMALL_REST }
}
/** From the top of a small row's capitals to its baseline, and what of its line is outside the two. */
const SMALL_UP = 0.74
const SMALL_REST = LINE_HEIGHT - SMALL_UP - 0.02

const smallBox = (key: 'lead' | 'tail', small: Small, x: number, y: number, width: number, align: TextBox['align']): TextBox => {
  const left = align === 'center' ? x + (width - small.w) / 2 : x
  return {
    key, rows: small.rows, face: faceFor(SMALL_FACE, small.rows.join(' ')), px: small.px, base: y + small.px * SMALL_UP, align, origin: left, run: small.w,
    box: { x: left, y, w: small.w, h: small.h }
  }
}

/* ------------------------------------------------------------ the big words */

interface Big {
  rows: string[]
  face: Face
  px: number
  step: number
  up: number
  h: number
  /** How far a comma hangs out of `h`. */
  hang: number
  w: number
  left: number
  run: number
  stroke?: number
}

/** All the ways to cut words into so many rows. */
function* cuts(words: readonly string[], rows: number): Generator<string[]> {
  if (rows === 1) {
    yield [words.join(' ')]
    return
  }
  for (let k = 1; k <= words.length - rows + 1; k++) for (const rest of cuts(words.slice(k), rows - 1)) yield [words.slice(0, k).join(' '), ...rest]
}

/** Between two rows of capitals: a tenth of their height. */
const CAPITALS_APART = 0.086
/** Under a comma, a semicolon or the tail of a Q, which hang into the next row: a comma that touched it read as an accent. */
const UNDER_A_COMMA = 0.07
/** From one row of letters as typed to the next: a p over a d touches at less. */
const TYPED_STEP = 0.86
/** What a cut with a stop inside a row counts for: "One backup. / No excuses." and not "One / backup. No / excuses.", though its letters are a tenth larger. */
const THROUGH_A_STOP = 0.82
const STOP_INSIDE = /[.,;:!?…।]\s/

/** The big words on one row or up to `most`, all one size: the cut that gives the largest letters that fit `w` by `h`, and of two as large the evener. More rows only when that is really larger. */
function setBig(text: string, w: number, h: number, most: number, setting: Setting): Big {
  const indic = isIndic(text)
  const face = faceFor(BIG_FACES[setting.letters], text)
  // Capitals stand on the baseline, and what hangs below the last row (a comma, a Q's tail) takes no room of its own. Other letters hang.
  const hangs = indic || !face.uppercase
  // Telugu and Hindi letters carry marks above and below: the same height gives them two thirds of the size.
  const room = indic ? h * 1.3 : h
  const words = split(text)
  const at = (rows: string[], size: number): Big => {
    const ink = rows.map((row) => inkAt(setting, row, face, size))
    const n = rows.length
    const down = (i: number): number => Math.max(0, ink[i].down)
    let step = 0
    for (let i = 1; i < n; i++) step = Math.max(step, ink[i].up + (hangs ? down(i - 1) + CAPITALS_APART : Math.max(CAPITALS_APART, down(i - 1) + UNDER_A_COMMA)), hangs && !indic ? TYPED_STEP : 0)
    const tall = ink[0].up + (n - 1) * step + (hangs ? down(n - 1) : 0)
    const wide = Math.max(...ink.map((m) => m.right - m.left))
    const px = Math.floor(Math.min(w / wide, room / tall))
    return { rows, face, px, step: Math.round(step * px), up: ink[0].up * px, h: tall * px, hang: hangs ? 0 : down(n - 1) * px, w: wide * px, left: Math.min(...ink.map((m) => m.left)) * px, run: Math.max(...ink.map((m) => m.width)) * px, ...(indic ? { stroke: 0.05 } : {}) }
  }
  const worth = ({ px, rows }: Big): number => px * (rows.some((row) => STOP_INSIDE.test(row)) ? THROUGH_A_STOP : 1)
  let best: Big | null = null
  for (let n = 1; n <= Math.min(most, words.length); n++) {
    for (const rows of cuts(words, n)) {
      const large = at(rows, Infinity)
      // Small letters are wider ones: measured again at the size they came to.
      const one = large.px * 1080 < OPTICAL * Math.min(setting.width, setting.height) ? at(rows, large.px) : large
      const evener = best?.rows.length === n && worth(one) >= worth(best) && one.w < best.w - 1
      if (best && !evener && worth(one) <= worth(best) * 1.04) continue
      best = one
    }
  }
  return best!
}

/** From the big words to what stands under them. */
const under = (big: Big, gap: number): number => (big.hang > 0 ? Math.max(gap, big.hang + UNDER_A_COMMA * big.px) : gap)

const bigBox = (key: TextBox['key'], big: Big, x: number, y: number, width: number, align: TextBox['align']): TextBox => {
  const left = align === 'center' ? x + (width - big.w) / 2 : x
  return {
    key, rows: big.rows, face: big.face, px: big.px, base: y + big.up, align, origin: left - big.left, run: big.run,
    ...(big.rows.length > 1 ? { step: big.step } : {}), ...(big.stroke ? { stroke: big.stroke } : {}),
    box: { x: left, y, w: big.w, h: big.h }
  }
}

/** How tall a face's capitals are, in ems. */
const capitals = (face: Face, { measure }: Setting): number => measure('H', face).up

/** How many times as tall as the small letters the big ones are. With no small words, beside the size they would have. */
function ratioOf(big: { px: number; face: Face }, smalls: readonly Small[], usual: number, setting: Setting): Pick<WordsAt, 'ratio' | 'alone'> {
  const set = smalls.filter((s) => s.rows.length > 0)
  const px = set.length > 0 ? Math.max(...set.map((s) => s.px)) : usual
  return { ratio: (big.px * capitals(big.face, setting)) / (px * capitals(SMALL_FACE, setting)), ...(set.length === 0 ? { alone: true } : {}) }
}

/* ------------------------------------------------------------- the settings */

type Setter<Row> = (row: Row, parts: Parts, setting: Setting, down: number) => WordsAt | null

/** Lead, big words and tail, one under the other; or the big ones at a place of their own. */
const column: Setter<ColumnRow> = (row, parts, setting, down) => {
  const { width: W, height: H } = setting
  const count = split(`${parts.lead} ${parts.big} ${parts.tail}`).length
  const [x, w] = [row.x * W, row.w * W]
  const align = row.align ?? 'left'
  const px = (size: number): number => Math.round(smallSize(count, size, setting.shape) * H * down)
  const lead = setSmall(parts.lead, px(row.size), (row.leadW ?? row.w) * W, setting)
  const tail = setSmall(parts.tail, px(row.tailSize ?? row.size), w, setting)
  if (!lead || !tail) return null
  const indic = isIndic(parts.big)
  const gap = (row.gap === undefined ? px(row.size) * 0.5 : row.gap * H) * (indic ? 1.4 : 1)
  const [top, foot] = [row.top * H, row.foot * H]
  const { big: at } = row
  const bigW = at.w * W * (indic && row.turn ? 0.88 : 1)
  // Wider than the small words: it stands in the middle of the frame, and they stay at its side.
  const middle = at.w > row.w ? 'center' : align
  const bigX = at.w > row.w ? (W - bigW) / 2 : align === 'center' ? x + (w - bigW) / 2 : x
  const texts: TextBox[] = []
  let big: Big

  if (at.mid !== undefined || at.foot !== undefined || at.top !== undefined) {
    big = setBig(parts.big, bigW, at.h * H, at.rows, setting)
    // A long lead pushes a word that hangs under it down with it.
    const y = at.mid !== undefined ? at.mid * H - big.h / 2 : at.foot !== undefined ? at.foot * H - big.h : at.top! * H + Math.max(0, lead.rows.length - 1) * Math.round(lead.px * LINE_HEIGHT)
    const bigAt = bigBox('big', big, bigX, y, bigW, middle)
    if (lead.h > 0) {
      const leadY = row.near ? y - gap - lead.h : row.hold === 'foot' ? foot - lead.h : top
      if (leadY < top - 1 || (!row.near && at.top === undefined && leadY + lead.h > foot + 1)) return null
      texts.push(smallBox('lead', lead, x, leadY, w, align))
    }
    texts.push(bigAt)
    if (tail.h > 0) {
      const tailY = row.near ? y + big.h + under(big, gap) : (row.tailTop ?? row.foot) * H
      if (tailY + tail.h > (row.near ? foot : 0.94 * H) + 1) return null
      const tailBox = smallBox('tail', tail, x, tailY, w, align)
      texts.push(row.tailRight ? movedBy(tailBox, x + w - tail.w - tailBox.box.x) : tailBox)
    }
  } else {
    const room = foot - top - (lead.h ? lead.h + gap : 0) - (tail.h ? tail.h + gap : 0)
    if (room <= 0) return null
    big = setBig(parts.big, bigW, Math.min(at.h * H, indic ? room / 1.3 : room), at.rows, setting)
    const all = (lead.h ? lead.h + gap : 0) + big.h + (tail.h ? under(big, gap) + tail.h : 0)
    let y = row.hold === 'mid' ? (top + foot - all) / 2 : row.hold === 'foot' ? foot - all : top
    if (lead.h) {
      texts.push(smallBox('lead', lead, x, y, w, align))
      y += lead.h + gap
    }
    texts.push(bigBox('big', big, bigX, y, bigW, middle))
    y += big.h + under(big, gap)
    if (tail.h) texts.push(smallBox('tail', tail, x, y, w, align))
  }
  if (at.least !== undefined && big.h < at.least * H) return null
  const middleOf = texts.find((t) => t.key === 'big')!.box
  return {
    texts,
    ...ratioOf(big, [lead, tail], px(row.size), setting),
    ...(row.turn ? { turn: { by: row.turn, x: W / 2, y: middleOf.y + middleOf.h / 2 } } : {})
  }
}

/** A text further along by so many pixels. */
export const movedBy = (text: TextBox, by: number): TextBox => ({ ...text, origin: text.origin + by, box: { ...text.box, x: text.box.x + by } })

/** The most rows of words round the big one: with the ground and one shape that is nine clips. */
const WALL_ROWS = 6

/**
 * Nothing but words, every row as wide as the block, the big one the tallest.
 * All the ways to part the words over the rows are tried, and the evenest one
 * that fills the block is taken. A row that would come near the big word's
 * size is made smaller, and is then not as wide as the block.
 */
const wall: Setter<WallRow> = (row, parts, setting) => {
  const { width: W, height: H, letters } = setting
  const [x, w, gap] = [row.x * W, row.w * W, row.gap * H]
  const room = (row.foot - row.top) * H
  const line = (text: string, cap: number): Big => setBig(text, w, cap * H, 1, setting)
  const lead = split(parts.lead)
  const tail = split(parts.tail)
  const big = setBig(parts.big, w, row.bigH * H, 3, setting)
  const face = BIG_FACES[letters]
  const rowsFor = new Map<string, Big[]>()
  /** The evenest way of cutting some words into so many rows. */
  const even = (words: readonly string[], n: number): Big[] => {
    if (n === 0) return []
    const key = `${n} ${words.join(' ')}`
    const known = rowsFor.get(key)
    if (known) return known
    let [best, least]: [Big[], number] = [[], Infinity]
    for (const cut of cuts(words, n)) {
      const set = cut.map((text) => line(text, row.rowH))
      const sizes = set.map((r) => r.px)
      const off = Math.max(...sizes) / Math.min(...sizes)
      if (off < least) [best, least] = [set, off]
    }
    rowsFor.set(key, best)
    return best
  }
  const heightOf = (rows: readonly Big[]): number => rows.reduce((sum, r, i) => sum + r.h + (i < rows.length - 1 ? under(r, gap) : 0), 0)
  let best: { rows: Big[]; at: number; k: number; score: number } | null = null
  for (let a = lead.length ? 1 : 0; a <= Math.min(5, lead.length); a++) {
    for (let z = tail.length ? 1 : 0; z <= Math.min(4, tail.length, WALL_ROWS - a); z++) {
      const small = [...even(lead, a), ...even(tail, z)].map((r) => scaled(r, Math.min(1, big.px / BIG_ENOUGH / r.px)))
      const rows = [...small.slice(0, a), big, ...small.slice(a)]
      const tall = heightOf(rows)
      const k = Math.min(1, room / tall)
      const sizes = small.map((r) => r.px * k * capitals(face, setting))
      // Under this a row is not read on a phone.
      if (sizes.some((s) => s < Math.min(0.027 * H, 0.028 * W))) continue
      const uneven = sizes.length ? Math.max(...sizes) / Math.min(...sizes) : 0
      const thin = sizes.length ? Math.max(0, (0.062 * Math.max(H, W)) / Math.min(...sizes) - 1) : 0
      const short = small.length ? 1 - small.reduce((sum, r) => sum + r.w, 0) / small.length / w : 0
      const score = (1 - k) * 14 + uneven * 0.6 + thin * 6 + (1 - Math.min(1, tall / room)) * 4 + short * 9
      if (!best || score < best.score) best = { rows, at: a, k, score }
    }
  }
  if (!best) return null
  const { at, k } = best
  const rows = best.rows.map((r) => scaled(r, k))
  const all = heightOf(rows)
  // A few words do not hang from the top with an empty poster under them.
  let y = row.top * H + (all < 0.6 * room ? (room - all) * 0.42 : 0)
  const texts = rows.map((r, i) => {
    const text = bigBox(i < at ? 'lead' : i === at ? 'big' : 'tail', r, x, y, w, 'left')
    y += r.h + under(r, gap)
    return text
  })
  const smalls = rows.filter((_, i) => i !== at).map((r) => r.px)
  const beside = smalls.length ? Math.max(...smalls) : (0.046 * H * capitals(SMALL_FACE, setting)) / capitals(face, setting)
  return { texts, ratio: rows[at].px / beside, ...(smalls.length === 0 ? { alone: true } : {}) }
}

/** A row the same but for its size, down to a whole pixel. */
function scaled(row: Big, by: number): Big {
  const px = Math.floor(row.px * by)
  const k = px / row.px
  return { ...row, px, up: row.up * k, h: row.h * k, hang: row.hang * k, w: row.w * k, left: row.left * k, run: row.run * k, step: Math.round(row.step * k) }
}

/** A number on its floor, which is as high as the words on it need. On a wide frame, against a wall with its words on it. */
const floorRow: Setter<FloorRow> = (row, parts, setting, down) => {
  const { width: W, height: H } = setting
  const count = split(`${parts.lead} ${parts.big} ${parts.tail}`).length
  const px = (size: number): number => Math.round(smallSize(count, size, setting.shape) * H * down)
  const [x, w, pad] = [row.x * W, row.w * W, row.pad * H]
  const lead = setSmall(parts.lead, px(row.size), w, setting)
  if (!lead) return null
  const gap = px(row.size) * 0.5
  const hLead = lead.h ? lead.h + gap : 0
  /** The words on the floor go down until they take no more than their share. */
  const fit = (width: number): Small | null => {
    for (let size = row.tailSize; size >= 1.1; size -= 0.1) {
      const tail = setSmall(parts.tail, px(size), width, setting)
      if (tail && tail.h <= row.tailMost * H) return tail
    }
    return null
  }
  // The digits stand on the floor, and the foot of a $ behind it. The comma in 1,999 would be a point there: then the number stands that much higher.
  const dip = Math.max(0, setting.measure(parts.big.replace(/[$₹€£]/g, '') || parts.big, faceFor(BIG_FACES[setting.letters], parts.big)).down)
  const texts: TextBox[] = []
  let floor: Box
  let big: Big
  let tail: Small | null
  if (row.wall) {
    big = setBig(parts.big, w, Math.min(row.bigH * H, (row.foot - row.top) * H - hLead), 1, setting)
    const top = row.foot * H - big.h
    const at = Math.max(x + big.w, x + lead.w) + pad
    const width = W - at - 2 * pad
    tail = fit(width)
    if (!tail) return null
    floor = { x: at, y: 0, w: W - at, h: H }
    if (lead.h) texts.push(smallBox('lead', lead, x, top - hLead, w, 'left'))
    texts.push(bigBox('big', big, x, top, w, 'left'))
    if (tail.h) texts.push(smallBox('tail', tail, at + pad, row.foot * H - tail.h, width, 'left'))
  } else {
    tail = fit(w)
    if (!tail) return null
    const y = Math.min((row.low ?? 1) * H, row.foot * H - tail.h - pad)
    const room = y - row.top * H - hLead
    if (room <= 0) return null
    big = setBig(parts.big, w, Math.min(row.bigH * H, room), 1, setting)
    const rises = (b: Big): number => (isIndic(parts.big) ? b.h : b.up + dip * b.px)
    big = scaled(big, Math.min(1, room / rises(big)))
    const top = y - rises(big)
    floor = { x: 0, y, w: W, h: H - y }
    if (lead.h) texts.push(smallBox('lead', lead, x, top - hLead, w, 'left'))
    texts.push(bigBox('big', big, x, top, w, 'left'))
    if (tail.h) texts.push(smallBox('tail', tail, x, y + pad, w, 'left'))
  }
  return { texts, floor, ...ratioOf(big, [lead, tail], px(row.size), setting) }
}

/** The mark is always the tall face's: in the other one a quote mark is two specks. */
const MARK_FACE = { ...BIG_FACES.capitals, tracking: 0 }

/** The line's own mark, giant: a ? starts under the words, a quote mark stands before them. */
const sign: Setter<SignRow> = (row, parts, setting, down) => {
  const { width: W, height: H, measure } = setting
  if (!parts.mark) return null
  const at = parts.mark === '?' ? row.question : row.quote
  const words = column(at.words, parts, setting, down)
  if (!words) return null
  const boxes = words.texts.map((t) => t.box)
  const [top, foot] = [Math.min(...boxes.map((b) => b.y)), Math.max(...boxes.map((b) => b.y + b.h))]
  const ink = measure(parts.mark, MARK_FACE)
  const tall = ink.up + ink.down
  let y = at.y * H
  let px: number
  if ('h' in at) {
    if (at.after !== undefined) y = Math.max(y, foot + at.after * H)
    // It may run a little past the foot of the frame, as in the approved one.
    px = Math.min((at.h * H) / tall, (1.03 * H - y) / tall)
  } else {
    px = (at.w * W) / (ink.right - ink.left)
    if (at.before !== undefined) px = Math.min(px, (top - at.before * H - y) / tall)
  }
  px = Math.floor(px)
  if (px * tall < 0.08 * H) return null
  const mark: TextBox = {
    key: 'mark', rows: [parts.mark], face: MARK_FACE, px, base: y + ink.up * px, align: 'left', origin: at.x * W - ink.left * px, run: ink.width * px,
    box: { x: at.x * W, y, w: (ink.right - ink.left) * px, h: tall * px }
  }
  return { ...words, texts: [mark, ...words.texts] }
}

/** Both halves of the line large, the first from the top, the second to the foot. */
const halves: Setter<HalvesRow> = (row, parts, setting) => {
  const { width: W, height: H } = setting
  if (!parts.halves) return null
  const [first, second] = [row.first, row.second].map((at, i) => setBig(parts.halves![i], at.w * W, at.h * H, at.rows, setting))
  const usual = 0.041 * H * (setting.shape === 'tall' ? 1 : 1.35)
  return {
    texts: [bigBox('lead', first, row.first.x * W, row.first.top * H, row.first.w * W, 'left'), bigBox('big', second, row.second.x * W, row.second.foot * H - second.h, row.second.w * W, 'left')],
    // Not alone: a line has other designs than two halves that are not large.
    ratio: Math.min(...[first, second].map((half) => ratioOf(half, [], usual, setting).ratio))
  }
}

const SET: { [K in WordsRow['kind']]: Setter<Extract<WordsRow, { kind: K }>> } = { column, wall, floor: floorRow, sign, halves }

/** The words in their places, the small ones as large as leaves the big ones big; null when this frame cannot hold them so. */
export function setWords(row: WordsRow, parts: Parts, setting: Setting): WordsAt | null {
  for (const down of STEPS) {
    const at = (SET[row.kind] as Setter<WordsRow>)(row, parts, setting, down)
    if (!at) continue
    if (at.alone) return at.ratio >= ALONE_ENOUGH ? at : null
    if (at.ratio >= BIG_ENOUGH) return at.texts.some((t) => t.face.font === SMALL_FACE.font && t.px < LEAST_SMALL * Math.min(setting.width, setting.height)) ? null : at
  }
  return null
}

/** `offsetY` that sets a text card's first baseline (`position: 'top'`) at `base`. */
export const offsetFor = (base: number, px: number, height: number): number => (base - ASCENT * px) / height - 0.05
