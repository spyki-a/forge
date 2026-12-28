import type { CutFacts, CutHead, FilmStretch } from './cutout'
import { factsOf, wholePicture } from './cutoutFacts'
import { rampRate, rampSourceAt } from './render/speed'

/** The second of the file that each frame of a stretch shows. */
export const momentsOf = ({ fps, runs }: FilmStretch): number[] =>
  runs.flatMap(({ at, frames, speed = 1, to = speed }) => {
    const long = (frames / fps) * rampRate(speed, to)
    return Array.from({ length: frames }, (_, i) => at + rampSourceAt(speed, to, long, i / fps))
  })

/** A person is to be there in this share of the frames, or the whole picture is printed: one who walks out half way would leave an empty poster. */
const THERE = 0.9
/** Less than this share of what they mostly take, and they are leaving. */
const LEAVING = 1 / 3
/** The finder's answer between no and yes, beside its yes: .02 to .10 for people, .48 for a toy bear (measured). */
const UNSURE = 0.25
/** What an edge cuts for a tenth of a second at the most no eye finds straight. */
const SEEN = 0.03
/** A head this much higher or wider than it mostly is was read off an arm in front of it. */
const MISREAD = 1.5

/** From the hair to the chin a head is at least so many times as high as it is wide. Its narrowest place, where the finder's outline ends it, is the mouth, and on a bowed head the eyes: a poster cut there hides the lips. Read off a grid on two people. */
const FACE_HIGH = 1.65
const middleOf = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0

/** One frame of a stretch: how much of it the finder calls a person, how unsure it is, and where they are. */
export interface FrameFacts {
  yes: number
  unsure: number
  facts: CutFacts
}
/** By its mask, `side` by `side` whatever the picture's shape. Two milliseconds each: whoever has a thousand of them lets others have their turn between. */
export function factsOfFrame(mask: Uint8Array, side: number, width: number, height: number): FrameFacts {
  let yes = 0
  let between = 0
  for (const v of mask) {
    if (v > 127) yes++
    if (v > 50 && v < 205) between++
  }
  return { yes, unsure: between / Math.max(1, yes), facts: factsOf(mask, side, side, width, height) }
}

/**
 * What a poster has to know of a stretch of video, from its frames: the room
 * its person takes over the whole of it. So a head that sways stays in its
 * circle, and an edge that cuts them for a moment counts as one that does. One
 * who is there for a part of it only is not cut out, and their head is handed
 * on all the same: the picture is then printed whole, and framed so that it
 * holds it.
 */
export function factsOfFilm(seen: readonly FrameFacts[], width: number, height: number): CutFacts {
  const mostly = middleOf(seen.map((f) => f.yes))
  const there = seen.filter((f) => f.facts.found && f.yes >= LEAVING * mostly).map((f) => f.facts)
  if (there.length === 0 || middleOf(seen.filter((f) => f.yes > 0).map((f) => f.unsure)) > UNSURE) return wholePicture(width, height)
  if (there.length < THERE * seen.length) return { ...wholePicture(width, height), heads: headsOf(there, width / height) }
  const often = (side: keyof CutFacts['edges']): boolean => there.filter((f) => f.edges[side]).length > SEEN * there.length
  const [x, y] = [Math.min(...there.map((f) => f.box.x)), Math.min(...there.map((f) => f.box.y))]
  const edges = { top: often('top'), foot: often('foot'), left: often('left'), right: often('right') }
  const spans = there.flatMap((f) => (f.topSpan ? [f.topSpan] : []))
  return {
    width,
    height,
    found: true,
    box: { x, y, width: Math.max(...there.map((f) => f.box.x + f.box.width)) - x, height: Math.max(...there.map((f) => f.box.y + f.box.height)) - y },
    edges,
    ...(edges.top ? { topSpan: [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))] as [number, number] } : {}),
    heads: headsOf(there, width / height)
  }
}

/** As many heads as most of the frames have, each as the room it moves in. */
function headsOf(there: readonly CutFacts[], shape: number): CutHead[] {
  const often = new Map<number, number>()
  for (const { heads } of there) often.set(heads.length, (often.get(heads.length) ?? 0) + 1)
  const [count] = [...often].sort((a, b) => b[1] - a[1])[0]
  const same = there.filter((f) => f.heads.length === count)
  return Array.from({ length: count }, (_, i) => {
    const all = same.map((f) => f.heads[i])
    const [wide, high] = [middleOf(all.map((h) => h.width)), middleOf(all.map((h) => h.foot - h.top))]
    const one = all.filter((h) => h.width <= MISREAD * wide && h.foot - h.top <= MISREAD * high)
    const left = Math.max(0, Math.min(...one.map((h) => h.x - h.width / 2)))
    const right = Math.min(1, Math.max(...one.map((h) => h.x + h.width / 2)))
    const top = Math.min(...one.map((h) => h.top))
    return { x: (left + right) / 2, width: right - left, top, foot: Math.min(1, Math.max(...one.map((h) => Math.max(h.foot, h.top + FACE_HIGH * wide * shape)))) }
  })
}

/** What the finder is sure of, of 255. */
const SURE = 170
/** From here on a mask shows in the print (render/dotsFilm.ts: 3 * value - 255). */
const SEEN_FROM = 85

/** The finder's mask without what it is never sure of: a patch that would show and touches no sure place is something at the wall. Before the facts are read and before it is printed. */
export function onlySure(mask: Uint8Array, side: number): Uint8Array {
  const kept = new Uint8Array(mask.length)
  const next: number[] = []
  const take = (i: number): void => {
    if (kept[i] || mask[i] < SEEN_FROM) return
    kept[i] = 1
    next.push(i)
  }
  mask.forEach((v, i) => {
    if (v >= SURE) take(i)
    for (let p = next.pop(); p !== undefined; p = next.pop()) {
      if (p % side > 0) take(p - 1)
      if (p % side < side - 1) take(p + 1)
      if (p >= side) take(p - side)
      if (p + side < mask.length) take(p + side)
    }
  })
  return mask.map((v, i) => (v >= SEEN_FROM && !kept[i] ? 0 : v))
}
