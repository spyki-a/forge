import type { CutFacts, CutHead, PictureBox } from '../cutout'
import type { PictureKind, PictureRow } from './layouts'
import type { Box } from './setWords'

/**
 * A picture to its place in a poster: which part of it is printed, and where
 * it stands. What is true of the picture comes in shares (`CutFacts`), so a
 * still and a stretch of a video are placed alike.
 *
 * The rule under all of it: where a picture's own edge cuts a person or a
 * thing there is a straight line, and it may lie only on the frame's edge or
 * under something that covers it. A photo that cannot be placed so is not
 * offered for that layout. And no face is cut or covered: two people are
 * framed as two.
 */

/** What keeps a picture out of a layout. */
export type PictureProblem = 'edge' | 'face' | 'wide' | 'person' | 'uncut'

/** A straight cut, in canvas pixels, along the picture's side it is on. */
export interface CutLine {
  side: 'top' | 'foot' | 'left' | 'right'
  from: number
  to: number
}

export interface PictureAt {
  /** The part that is printed, in shares of the picture. */
  box: PictureBox
  /** Where it stands, in canvas pixels, unturned. */
  rect: Box
  turn: number
  cuts: CutLine[]
  /** The heads that are in it, in canvas pixels. */
  heads: Box[]
}

/**
 * A picture runs this far under what covers its edge, and past the frame's:
 * ffmpeg puts a picture on an even pixel, and a line of the ground showed
 * between a photo and its block at 16:9 and at 1:1 (rulings R13).
 */
export const UNDER = 4

export function pictureKind(facts: CutFacts): PictureKind {
  if (!facts.found) return 'whole'
  return facts.edges.top ? 'hung' : facts.edges.foot ? 'stands' : 'free'
}

interface Pixels {
  w: number
  h: number
  /** The subject. */
  x0: number
  y0: number
  x1: number
  y1: number
  /** The heads together. */
  group: { x0: number; x1: number; top: number; foot: number; count: number } | null
}

function pixelsOf({ width: w, height: h, box, heads }: CutFacts): Pixels {
  const group =
    heads.length === 0
      ? null
      : {
          x0: Math.min(...heads.map((a) => a.x - a.width / 2)) * w,
          x1: Math.max(...heads.map((a) => a.x + a.width / 2)) * w,
          top: Math.min(...heads.map((a) => a.top)) * h,
          foot: Math.max(...heads.map((a) => a.foot)) * h,
          count: heads.length
        }
  return { w, h, x0: box.x * w, y0: box.y * h, x1: (box.x + box.width) * w, y1: (box.y + box.height) * h, group }
}

const share = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1e5) / 1e5

/** The part of the picture between these pixels, standing at `s` times its size with its left top corner at X, Y. */
function standing(facts: CutFacts, p: Pixels, part: { x0: number; y0: number; x1: number; y1: number }, s: number, X: number, Y: number, turn = 0): PictureAt {
  const rect = { x: X, y: Y, w: (part.x1 - part.x0) * s, h: (part.y1 - part.y0) * s }
  const near = 0.004 * Math.max(p.w, p.h)
  const cuts: CutLine[] = []
  const { edges } = facts
  // A cut is made by the picture's own edge, or by printing less than the whole subject.
  if (part.y0 > p.y0 + near) cuts.push({ side: 'top', from: rect.x, to: rect.x + rect.w })
  else if (edges.top) {
    const [a, b] = facts.topSpan ?? [facts.box.x, facts.box.x + facts.box.width]
    cuts.push({ side: 'top', from: Math.max(rect.x, X + (a * p.w - part.x0) * s), to: Math.min(rect.x + rect.w, X + (b * p.w - part.x0) * s) })
  }
  if (edges.foot || part.y1 < p.y1 - near) cuts.push({ side: 'foot', from: rect.x, to: rect.x + rect.w })
  if (edges.left || part.x0 > p.x0 + near) cuts.push({ side: 'left', from: rect.y, to: rect.y + rect.h })
  if (edges.right || part.x1 < p.x1 - near) cuts.push({ side: 'right', from: rect.y, to: rect.y + rect.h })
  return {
    box: { x: share(part.x0 / p.w), y: share(part.y0 / p.h), width: share((part.x1 - part.x0) / p.w), height: share((part.y1 - part.y0) / p.h) },
    rect,
    turn,
    cuts,
    heads: facts.heads.map((head) => headAt(head, p, part, s, X, Y))
  }
}
const headAt = (head: CutHead, p: Pixels, part: { x0: number; y0: number }, s: number, X: number, Y: number): Box => ({
  x: X + ((head.x - head.width / 2) * p.w - part.x0) * s,
  y: Y + (head.top * p.h - part.y0) * s,
  w: head.width * p.w * s,
  h: (head.foot - head.top) * p.h * s
})

/** A cut-out's soft edge: a little more than its box is printed, where there is more. */
const FRINGE = 0.006

/** A thing no edge cuts, whole, in the middle of its place or standing on its foot. One that a side of the photo cut stands against that side of the frame, and nowhere else (`edge`: where the frame ends on the right, or a block begins). */
function fits(row: PictureRow, facts: CutFacts, slot: Box, edge: number, stand: boolean): PictureAt | PictureProblem {
  const p = pixelsOf(facts)
  const { left, right } = facts.edges
  const part = {
    x0: Math.max(0, p.x0 - FRINGE * p.w), x1: Math.min(p.w, p.x1 + FRINGE * p.w),
    y0: Math.max(0, p.y0 - FRINGE * p.h), y1: Math.min(p.h, p.y1 + (stand ? 0 : FRINGE * p.h))
  }
  const [w, h] = [part.x1 - part.x0, part.y1 - part.y0]
  if (row.size !== undefined) {
    if (left || right) return 'edge'
    const s = (row.size * Math.sqrt(slot.w * slot.h)) / Math.sqrt(w * h)
    return standing(facts, p, part, s, slot.x + (slot.w - w * s) / 2, slot.y + (slot.h - h * s) / 2, row.turn ?? 0)
  }
  // Cut on both sides it has to reach from side to side; cut on one, from that side as far as its place does.
  const wide = left && right ? edge + 2 * UNDER : left ? slot.x + slot.w + UNDER : right ? edge - slot.x + UNDER : slot.w
  const s = left && right ? wide / w : Math.min(wide / w, slot.h / h)
  if (h * s > slot.h * 1.02) return 'edge'
  const x = left ? -UNDER : right ? edge + UNDER - w * s : slot.x + (slot.w - w * s) / 2
  return standing(facts, p, part, s, x, stand ? slot.y + slot.h - h * s : slot.y + (slot.h - h * s) / 2)
}

/** So much of a head is hair, from the top of it. */
const HAIR = 0.25

/** What a face may be of its place across: nearly all of it, with a little air. */
const HEAD_ROOM = 0.94

/**
 * A person, or anything the foot or the top of the photo cut, as large as
 * fills its place: its foot under the frame's edge or a block, its head whole.
 * The size is the one that gives a head half the width of the place, held
 * between what the place needs to be filled and what the heads need to stay
 * whole; two people and more are framed together.
 */
function fills(row: PictureRow, facts: CutFacts, slot: Box, W: number, H: number, hair = false): PictureAt | PictureProblem {
  const p = pixelsOf(facts)
  const { edges } = facts
  const shut = {
    left: slot.x <= 0, right: slot.x + slot.w >= W - 1 || !!row.hides?.includes('right'),
    foot: slot.y + slot.h >= H - 1 || !!row.hides?.includes('foot')
  }
  if (!shut.foot || (edges.left && !shut.left) || (edges.right && !shut.right)) return 'edge'
  const x0 = slot.x - (shut.left ? UNDER : 0)
  const x1 = slot.x + slot.w + (shut.right ? UNDER : 0)
  const y0 = slot.y - (slot.y <= 0 ? UNDER : 0)
  const foot = slot.y + slot.h + UNDER
  const [w, h] = [x1 - x0, foot - y0]
  // From the hair, or from the photo's own top.
  let top = edges.top ? 0 : Math.max(0, p.y0 - FRINGE * p.h)
  const heads = p.group ?? { x0: p.x0 + (p.x1 - p.x0) * 0.2, x1: p.x1 - (p.x1 - p.x0) * 0.2, top, foot: top + (p.y1 - top) * 0.5, count: 1 }
  const wide = heads.x1 - heads.x0
  const across = edges.left && edges.right ? w / p.w : 0
  // A close face at the frame's own top: the frame may take the hair, and nothing under it.
  if (hair && slot.y <= 0 && across > 0) top = Math.max(top, Math.min(heads.top + HAIR * (heads.foot - heads.top), heads.foot - (h * 0.97) / across))
  const least = Math.max(edges.foot ? h / (p.h - top) : 0, across)
  // A head stays out from under the block at its foot, and leaves room for the shoulders.
  const most = Math.min((w * HEAD_ROOM) / wide, (h * 0.97) / (heads.foot - top))
  if (least > most) return 'face'
  const one = wide / Math.max(1, heads.count * 0.8)
  const best = Math.min(most, Math.max(least, Math.min(w / (2 * one), (0.6 * h) / (heads.foot - heads.top))))
  for (let k = 0; k < 60; k++) {
    // From the best size outwards, up and down in turn.
    const s = best * 1.03 ** (k % 2 ? (k + 1) / 2 : -k / 2)
    if (s < least - 1e-9 || s > most + 1e-9) continue
    const half = w / 2 / s
    const air = (w * (1 - HEAD_ROOM)) / 2 / s
    // No air is asked for where the photo itself ends beside a head.
    const from = Math.max(edges.left ? half : -Infinity, Math.min(p.w, heads.x1 + air) - half, shut.right ? -Infinity : p.x1 - half)
    const to = Math.min(edges.right ? p.w - half : Infinity, Math.max(0, heads.x0 - air) + half, shut.left ? Infinity : p.x0 + half)
    if (from > to + 1e-6) continue
    const c = Math.min(to, Math.max(from, (heads.x0 + heads.x1) / 2))
    const part = {
      x0: Math.max(0, c - half, p.x0 - FRINGE * p.w), x1: Math.min(p.w, c + half, p.x1 + FRINGE * p.w),
      y0: top, y1: Math.min(p.h, top + h / s)
    }
    return standing(facts, p, part, s, x0 + (part.x0 - (c - half)) * s, y0)
  }
  return 'edge'
}

/** How far down an upright photo its card begins: people leave room over a head, and the middle of a phone's photo is the chest. */
const FROM_TOP = 0.06

/** A picture as it is, on a card of its own: as much of its shape as the place holds, and the faces that are known all in it. */
function onCard(row: PictureRow, facts: CutFacts, slot: Box): PictureAt | PictureProblem {
  const p = pixelsOf(facts)
  const ratio = p.w / p.h
  const { group } = p
  const across = group ? (group.x1 - group.x0) * 1.12 : 0
  // An upright photo on a narrower card is a taller one: two thirds of it are seen, not half. A face that fills its photo asks for a narrower one still.
  const tall = group ? (group.foot - Math.max(0, group.top - 0.02 * p.h)) * 1.03 : 0
  const least = Math.max(0.55 * slot.w, Math.min(0.8 * slot.w, tall > 0 ? (slot.h / tall) * p.w : Infinity))
  const w = ratio < 0.8 ? Math.min(slot.w, Math.max(least, Math.min(slot.h * ratio * 1.35, tall > 0 ? (slot.h / tall) * p.w : Infinity))) : slot.w
  let h = Math.min(slot.h, Math.max((row.card ?? 1) * slot.h, w / ratio))
  let s = Math.max(w / p.w, h / p.h)
  if (group && w / s < across) {
    s = w / Math.min(p.w, across)
    h = Math.min(h, p.h * s)
    if (w / s < (group.x1 - group.x0) || h < 0.4 * slot.h) return 'face'
  }
  const [cw, ch] = [w / s, h / s]
  let top = Math.min(p.h - ch, FROM_TOP * p.h)
  if (group) {
    top = Math.min(top, Math.max(0, group.top - 0.03 * p.h))
    top = Math.max(top, Math.min(p.h - ch, group.foot + 0.02 * p.h - ch))
    if (group.top > 0.01 * p.h && top > group.top) return 'face'
  }
  const middle = group ? (group.x0 + group.x1) / 2 : facts.found ? (p.x0 + p.x1) / 2 : p.w / 2
  const x0 = Math.min(p.w - cw, Math.max(0, middle - cw / 2))
  const at = standing(facts, p, { x0, y0: top, x1: x0 + cw, y1: top + ch }, s, slot.x <= 0 ? slot.x : slot.x + (slot.w - w) / 2, row.below ? slot.y : slot.y + (slot.h - h) / 2)
  // Its four straight sides are the card's own.
  return { ...at, cuts: [] }
}

/** A picture as it is, from edge to edge of a place whose sides are all the frame's or a block's. The heads that are known are in it: of a photo with no cut-out none is, of a video whose person left half way theirs is. */
function bleeds(facts: CutFacts, slot: Box): PictureAt | PictureProblem {
  const p = pixelsOf(facts)
  const [w, h] = [slot.w + 2 * UNDER, slot.h + 2 * UNDER]
  const s = Math.max(w / p.w, h / p.h)
  let y0 = Math.min(p.h - h / s, FROM_TOP * p.h)
  let x0 = (p.w - w / s) / 2
  if (p.group) {
    const { x0: left, x1: right, top, foot } = p.group
    if (right - left > w / s || foot - top > h / s) return 'face'
    x0 = Math.min(left, Math.max(right - w / s, x0))
    y0 = Math.min(top, Math.max(foot - h / s, y0))
  }
  return { ...standing(facts, p, { x0, y0, x1: x0 + w / s, y1: y0 + h / s }, s, slot.x - UNDER, slot.y - UNDER), cuts: [] }
}

/** One of several, in a card `w` by `h` that it fills, its ground printed in the card's colour. */
export function inCard(facts: CutFacts, card: Box): PictureAt | PictureProblem {
  const p = pixelsOf(facts)
  const ratio = card.w / card.h
  const { group } = p
  const upright = pictureKind(facts) !== 'free' || group !== null
  const most = Math.min(p.w, p.h * ratio)
  let cw: number
  let x: number
  let y: number
  if (group || !facts.found) {
    const across = group ? group.x1 - group.x0 : 0
    if (across * 1.04 > most || (group && (group.foot - group.top) * 1.04 > most / ratio)) return 'wide'
    cw = group ? Math.min(most, Math.max(across / 0.74, ((group.foot - group.top) / 0.62) * ratio)) : most
    x = group ? (group.x0 + group.x1) / 2 : p.w / 2
    // A tenth of the card over the hair, and never less than the whole head.
    y = group ? Math.max(group.top - 0.1 * (cw / ratio), group.foot + 0.02 * p.h - cw / ratio) : FROM_TOP * p.h
  } else {
    // A thing is shown whole, or not here.
    const [bw, bh] = [p.x1 - p.x0, p.y1 - p.y0]
    cw = Math.min(most, Math.max(bw * 1.12, (upright ? 0.5 : 1.12) * bh * ratio))
    if (bw > cw) return 'wide'
    x = (p.x0 + p.x1) / 2
    y = upright ? p.y0 - 0.06 * (cw / ratio) : (p.y0 + p.y1) / 2 - cw / ratio / 2
  }
  const ch = cw / ratio
  const x0 = Math.min(p.w - cw, Math.max(0, x - cw / 2))
  const y0 = Math.min(p.h - ch, Math.max(0, y))
  const at = standing(facts, p, { x0, y0, x1: x0 + cw, y1: y0 + ch }, card.w / cw, card.x, card.y)
  return { ...at, cuts: [] }
}

/** The picture in its place, or why it cannot stand there. `slot`: the place in canvas pixels, once the words have pushed it. */
export function placePicture(row: PictureRow, facts: CutFacts, slot: Box, canvas: { width: number; height: number }, hair = false): PictureAt | PictureProblem {
  const kind = pictureKind(facts)
  if (row.card !== undefined) return onCard(row, facts, slot)
  if (!row.takes.includes(kind)) return kind === 'whole' ? 'uncut' : kind === 'free' ? 'person' : 'edge'
  if (kind === 'whole') return bleeds(facts, { ...slot, y: 0, h: slot.y + slot.h })
  if (kind !== 'free') return fills(row, facts, (kind === 'hung' && row.on !== 'under') || (hair && row.hides?.includes('foot')) ? { ...slot, y: 0, h: slot.y + slot.h } : slot, canvas.width, canvas.height, hair)
  // Over a block a thing floats: it does not sink into the block, and leaves air at its sides.
  const free = row.hides ? { x: slot.x + slot.w * 0.08, y: slot.y, w: slot.w * 0.84, h: slot.h - (row.hides.includes('foot') ? 0.035 : 0.08) * canvas.height } : slot
  return fits(row, facts, free, row.hides?.includes('right') ? slot.x + slot.w : canvas.width, row.on === 'foot')
}
