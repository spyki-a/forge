import type { CutFacts, CutHead } from './cutout'

/** The outline is read on a grid this long: the head of a full-length figure is then still 30 of it wide. */
const GRID = 512
/** A matte of almost nothing, or of almost everything, has found no subject (the helper's own rule, depth.py MIN_SUBJECT and MAX_SUBJECT). */
const LEAST = 0.01
const MOST = 0.92
/** How many cells of the grid count as an edge of the picture: a matte may be soft in its very last pixels. */
const EDGE = 2
/** Where the outline is looked at again, to tell a cut from a touch. */
const DEEP = 10
/** What lies apart from the subject and is smaller than this beside its largest piece is a speck. Two people standing apart are two large pieces. */
const SPECK = 0.02

/** One stretch of the subject in one row of the grid; `to` is past its end. */
interface Run {
  from: number
  to: number
}
type Rows = Run[][]

/** The stretches of the row above that each stretch of this one touches, asked from left to right: a halftone picture has two hundred in a row. */
function touching<T extends { run: Run }>(above: readonly T[]): (run: Run) => T[] {
  let first = 0
  return (run) => {
    while (first < above.length && above[first].run.to <= run.from) first++
    let end = first
    while (end < above.length && above[end].run.from < run.to) end++
    return above.slice(first, end)
  }
}
const long = (row: Run[]): number => row.reduce((sum, r) => sum + r.to - r.from, 0)

/**
 * What a poster has to know of a cut-out (cutout.ts CutFacts), read from its
 * matte: any size and shape of matte, for a picture of `width` by `height`.
 * The same for a still and for one frame of a video's masks.
 *
 * `own`: the clear parts are the picture's own, so whatever they leave is the
 * subject, however little or much of the picture that is.
 */
export function factsOf(matte: ArrayLike<number>, matteWidth: number, matteHeight: number, width: number, height: number, own = false): CutFacts {
  const scale = GRID / Math.max(width, height)
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const seen = rowsOf(matte, matteWidth, matteHeight, w, h)
  const covered = seen.reduce((sum, row) => sum + long(row), 0) / (w * h)
  if (covered === 0 || (!own && !(covered >= LEAST && covered <= MOST))) return wholePicture(width, height)

  const rows = withoutSpecks(seen)
  const edges = {
    top: cutAt((d) => long(rows[d] ?? []), w),
    foot: cutAt((d) => long(rows[h - 1 - d] ?? []), w),
    left: cutAt((d) => rows.filter((row) => row.some((r) => r.from <= d && d < r.to)).length, h),
    right: cutAt((d) => rows.filter((row) => row.some((r) => r.from < w - d && w - d <= r.to)).length, h)
  }
  const across = rows.slice(0, EDGE).flat()

  const share = (value: number, of: number): number => Math.round((value / of) * 10_000) / 10_000
  const box = boxOf(rows, w)
  return {
    width,
    height,
    found: true,
    box: { x: share(box.x.from, w), y: share(box.y.from, h), width: share(box.x.to - box.x.from, w), height: share(box.y.to - box.y.from, h) },
    edges,
    ...(edges.top ? { topSpan: [share(Math.min(...across.map((r) => r.from)), w), share(Math.max(...across.map((r) => r.to)), w)] as [number, number] } : {}),
    heads: headsOf(rows, box.y, w, edges).map((head): CutHead => ({ x: share(head.middle, w), top: share(head.top, h), foot: share(head.foot, h), width: share(head.width, w) }))
  }
}

/**
 * Whether an edge of the picture cuts the subject. `lying`: how much of it
 * lies so many cells in from that edge, `side` cells long. A round thing cut
 * out close touches the edge at its tip and is wide a little further in; what
 * is cut is as wide at the edge as behind it.
 */
function cutAt(lying: (depth: number) => number, side: number): boolean {
  const there = Math.max(...Array.from({ length: EDGE }, (_, d) => lying(d)))
  return there >= 0.01 * side && there >= 0.5 * lying(DEEP)
}

/** The facts of a picture nothing was cut out of: it is used whole. */
export const wholePicture = (width: number, height: number): CutFacts => ({
  width,
  height,
  found: false,
  box: { x: 0, y: 0, width: 1, height: 1 },
  edges: { top: true, foot: true, left: true, right: true },
  topSpan: [0, 1],
  heads: []
})

function rowsOf(matte: ArrayLike<number>, mw: number, mh: number, w: number, h: number): Rows {
  return Array.from({ length: h }, (_, y) => {
    const row: Run[] = []
    const start = Math.floor(((y + 0.5) * mh) / h) * mw
    let from = -1
    for (let x = 0; x <= w; x++) {
      const on = x < w && matte[start + Math.floor(((x + 0.5) * mw) / w)] > 127
      if (on && from < 0) from = x
      if (!on && from >= 0) {
        row.push({ from, to: x })
        from = -1
      }
    }
    return row
  })
}

function withoutSpecks(rows: Rows): Rows {
  interface Piece {
    area: number
    into: Piece | null
  }
  const last = (piece: Piece): Piece => {
    while (piece.into) piece = piece.into
    return piece
  }
  let above: { run: Run; piece: Piece }[] = []
  const all = rows.map((row) => {
    const over = touching(above)
    const now = row.map((run) => {
      const [first, ...others] = new Set(over(run).map((other) => last(other.piece)))
      const piece: Piece = first ?? { area: 0, into: null }
      piece.area += run.to - run.from
      for (const other of others) {
        piece.area += other.area
        other.into = piece
      }
      return { run, piece }
    })
    above = now
    return now
  })
  const least = SPECK * all.flat().reduce((most, { piece }) => Math.max(most, last(piece).area), 0)
  return all.map((row) => row.filter(({ piece }) => last(piece).area >= least).map(({ run }) => run))
}

/** Round the subject, its fringe left out: a row or a column under 1 % of the fullest one is a wisp of hair (depth.py `_mask_box`). */
function boxOf(rows: Rows, w: number): { x: Run; y: Run } {
  const columns = new Array<number>(w).fill(0)
  for (const row of rows) for (const { from, to } of row) for (let x = from; x < to; x++) columns[x]++
  const span = (counts: number[]): Run => {
    const least = Math.max(1, Math.max(...counts) * 0.01)
    return { from: counts.findIndex((n) => n >= least), to: counts.findLastIndex((n) => n >= least) + 1 }
  }
  return { x: span(columns), y: span(rows.map(long)) }
}

/* ------------------------------------------------------------- the heads */

/** What hangs under one top of the outline: its width and its middle, row by row down from it. */
interface Lobe {
  top: number
  width: number[]
  middle: number[]
  area: number
  /** The larger one it ran into, at the foot of its own rows. */
  into: Lobe | null
}

/** Every top of the outline. Where two run together the larger one goes on, with the width of both. */
function lobesOf(rows: Rows): Lobe[] {
  const last = (lobe: Lobe): Lobe => {
    while (lobe.into) lobe = lobe.into
    return lobe
  }
  const lobes: Lobe[] = []
  let above: { run: Run; lobe: Lobe }[] = []
  rows.forEach((row, y) => {
    const next = touching(above)
    const now = row.map((run) => {
      const over = [...new Set(next(run).map((a) => last(a.lobe)))]
      let mine = over[0]
      if (!mine) lobes.push((mine = { top: y, width: [], middle: [], area: 0, into: null }))
      for (const other of over) if (other.area > mine.area) mine = other
      for (const other of over) if (other !== mine) other.into = mine
      mine.area += run.to - run.from
      return { run, lobe: mine }
    })
    // A hole, or the gap between an arm and the body, counts as part of what is round it.
    const spans = new Map<Lobe, Run>()
    for (const { run, lobe } of now) {
      const mine = last(lobe)
      spans.set(mine, { from: spans.get(mine)?.from ?? run.from, to: run.to })
    }
    for (const [lobe, { from, to }] of spans) {
      lobe.width.push(to - from)
      lobe.middle.push((from + to) / 2)
    }
    above = now
  })
  return lobes
}

interface Head {
  middle: number
  top: number
  foot: number
  width: number
}

/** A head is one to two of its own widths high, down to the neck. A tier of a cake and a bun of hair are lower, the neck of a bottle is higher. */
const HIGH = { least: 0.95, most: 2 }
/**
 * The neck is this much narrower than the head, and never a point: the tip of
 * a heart or of a map pin is no neck. Big curls or a turban spread to the
 * sides and make a neck look thin beside them, so one under `least` of the
 * width still is one when it is `high` of the head's height: a tree's trunk is
 * thinner than that.
 */
const NECK = { least: 0.4, most: 0.88, high: 0.22 }
/** Under this share of the subject's height across, it is no head but a knob, or the tip of a curl that stands up from the hair: the head of a full-length figure is a tenth. */
const SMALL = 0.07
/** Shoulders are this much wider than the head, and stand out on both sides of it. Less is enough where the picture's own side ends them. */
const SHOULDERS = 1.4
const SHOULDERS_CUT = 1.12
/** Two heads that touch have shown this much of their height, in their own widths, above the place where they do. */
const TOUCHING = 0.25

/**
 * The heads of the subject, left to right, or none for a thing: each is a
 * round top (or one the picture's edge cut), about as high as a head is, with
 * shoulders under it. Read from the outline alone, so it errs towards none: a
 * poster then places the whole figure, where a head seen on a bottle would
 * have it enlarge the cap.
 */
function headsOf(rows: Rows, tall: Run, w: number, edges: CutFacts['edges']): Head[] {
  const band = tall.from + 0.4 * (tall.to - tall.from)
  const at = { rows, tall, w, edges }
  const lobes = lobesOf(rows).filter((lobe) => lobe.top <= band)
  const found = new Map<Lobe, Head>()
  for (const lobe of lobes) {
    const head = headOf(lobe, at)
    if (head) found.set(lobe, head)
  }
  for (const lobe of lobes) {
    if (!lobe.into || !lobes.includes(lobe.into) || found.has(lobe)) continue
    // The larger one's own head is not another's, unless it was read off the two of them together.
    const join = lobe.top + lobe.width.length
    if ((found.get(lobe.into)?.foot ?? Infinity) <= join) continue
    for (const [one, head] of twoHeads(lobe, lobe.into, join, at)) found.set(one, head)
  }
  for (const [one, head] of besideThem(lobes, found, at)) found.set(one, head)
  const heads = [...found.values()]
  // A raised hand, or a flower in the hair, beside the head it belongs to.
  const widest = Math.max(0, ...heads.map((head) => head.width))
  return heads.filter((head) => head.width >= 0.4 * widest).sort((a, b) => a.middle - b.middle)
}

interface Outline {
  rows: Rows
  tall: Run
  w: number
  edges: CutFacts['edges']
}

const leastWidth = ({ tall }: Outline): number => SMALL * (tall.to - tall.from)
const isCut = (lobe: Lobe, { tall, edges }: Outline): boolean => edges.top && lobe.top <= tall.from + 1

function headOf(lobe: Lobe, at: Outline): Head | null {
  const cut = isCut(lobe, at)
  const { width } = lobe
  let most = 0
  for (let y = 0; y < width.length; y++) {
    most = Math.max(most, width[y])
    if (most < leastWidth(at)) continue
    if (y / most > HIGH.most) return null
    if (!cut && y / most < HIGH.least) continue
    if (width[y] > NECK.most * most) {
      // No neck to see: long hair, a veil, a hand at the chin. The head ends where the shoulders begin.
      const before = y - Math.floor(0.4 * most)
      if (before > 0 && width[y] === most && width[before] >= 0.85 * most && isRound(lobe, y, at) && shoulders(lobe, y, most, 0.35, SHOULDERS, at)) {
        return made(lobe, y, Math.min(y, Math.round(1.5 * most)), most)
      }
      continue
    }
    // The neck is where it is narrowest before it widens again.
    let neck = y
    for (let k = y; k < width.length && width[k] < 1.15 * width[neck]; k++) if (width[k] <= width[neck]) neck = k
    if (neck / most > HIGH.most || width[neck] < Math.min(NECK.least * most, NECK.high * neck) || !isRound(lobe, neck, at)) return null
    // Under the neck there are shoulders, or the picture ends: a face and nothing more.
    const from = lobe.top + neck
    if (shoulders(lobe, neck, most, 1, SHOULDERS, at) || (at.edges.foot && at.tall.to - from < 0.5 * most)) return made(lobe, neck, neck, most)
  }
  return null
}

/** Two heads side by side that touch: two round tops alike in size that run together before either has a neck, with shoulders wider than both. */
function twoHeads(small: Lobe, large: Lobe, join: number, at: Outline): [Lobe, Head][] {
  const parts = [small, large].map((lobe) => {
    const high = join - lobe.top
    return { lobe, high, width: Math.max(...lobe.width.slice(0, high)) }
  })
  const [a, b] = parts
  const alike = Math.min(a.width, b.width) >= 0.55 * Math.max(a.width, b.width)
  const headlike = parts.every(
    ({ lobe, high, width }) =>
      width >= leastWidth(at) && high >= TOUCHING * width && lobe.width[high - 1] > NECK.most * width && lobe.width[high >> 1] >= 0.7 * width && isRound(lobe, high, at)
  )
  if (!alike || !headlike || !shoulders(large, join - large.top, a.width + b.width, 0.9, 1.25, at)) return []
  return parts.map(({ lobe, high, width }) => [lobe, made(lobe, high, Math.min(Math.round(1.5 * width), at.tall.to - lobe.top), width)])
}

/**
 * Beside a head that is certain, another round top of its size is one too,
 * though a veil or an arm round the shoulders hides its neck: a poster that
 * takes a couple for one person cuts the other face in two. A child's head at a
 * parent's shoulder runs into it early, so .4 of the sure one's width is enough
 * to see; at .25 a rucksack's strap was a head too.
 */
function besideThem(lobes: Lobe[], found: ReadonlyMap<Lobe, Head>, at: Outline): [Lobe, Head][] {
  const sure = Math.max(0, ...[...found.values()].map((head) => head.width))
  return lobes.flatMap((lobe): [Lobe, Head][] => {
    if (sure === 0 || found.has(lobe)) return []
    const joins = [lobe, ...lobes.filter((other) => other.into === lobe)].filter((l) => l.into).map((l) => l.top + l.width.length)
    const high = Math.min(...joins) - lobe.top
    if (!Number.isFinite(high) || high < 0.4 * sure || !isRound(lobe, Math.min(high, Math.round(1.5 * sure)), at)) return []
    const width = lobe.width[Math.min(high - 1, Math.round(sure))]
    if (width < 0.7 * sure || width > 1.6 * sure) return []
    return [[lobe, made(lobe, high, Math.min(Math.round(1.5 * width), at.tall.to - lobe.top), width)]]
  })
}

/** Narrower at its top than lower down, as a head is and the end of a bottle or of a box is not. Where the picture cut it there is nothing to see. */
const isRound = (lobe: Lobe, foot: number, at: Outline): boolean =>
  isCut(lobe, at) || lobe.width[Math.floor(foot * 0.06)] <= 0.8 * lobe.width[Math.floor(foot * 0.35)]

/** Whether it widens on both sides within `reach` widths under the row `foot` of the lobe, as shoulders do. */
function shoulders(lobe: Lobe, foot: number, most: number, reach: number, wider: number, { rows, tall, w }: Outline): boolean {
  const middle = lobe.middle[foot]
  const from = lobe.top + foot
  let left = middle
  let right = middle
  for (let y = from; y < Math.min(tall.to, from + reach * most); y++) {
    const under = rows[y].filter((r) => r.to > middle - most / 2 && r.from < middle + most / 2)
    if (under.length === 0) continue
    left = Math.min(left, ...under.map((r) => r.from))
    right = Math.max(right, ...under.map((r) => r.to))
  }
  const side = 0.5 * wider * 0.8 * most
  if (!(left === 0 || middle - left >= side) || !(right === w || right - middle >= side)) return false
  return right - left >= (left === 0 || right === w ? SHOULDERS_CUT : wider) * most
}

function made(lobe: Lobe, rows: number, foot: number, width: number): Head {
  const middles = lobe.middle.slice(0, Math.max(1, rows))
  return { middle: middles.reduce((sum, x) => sum + x, 0) / middles.length, top: lobe.top, foot: lobe.top + foot, width }
}
