import { designOf } from './layouts'
import { placeRow, without, type PosterSetting } from './pick'
import { samePicture } from './pictures'
import { LEAST_SECONDS, MOST_SECONDS } from './times'
import type { BigWords, PosterChoice, PosterLook, PosterPick, PosterPicture } from './types'

/**
 * What a press in a row, or in Look, does to the choices.
 *
 * The last wish is the one that counts. A design the person chose stays as
 * long as it can show what they choose after it; where it cannot, it gives way
 * and 3dit finds the line another one, or a press on a word would end in a
 * poster that cannot be built and a sentence about designs. So `own` is kept
 * in the order things were chosen.
 */

const own = (pick: PosterPick, what: PosterChoice): PosterPick => ({ ...pick, own: [...(pick.own ?? []).filter((one) => one !== what), what] })
const notOwn = (pick: PosterPick, what: PosterChoice): PosterPick => {
  if (!pick.own?.includes(what)) return pick
  const { own: all, ...rest } = pick
  const left = all!.filter((one) => one !== what)
  return left.length > 0 ? { ...rest, own: left } : rest
}

export const withBig = (pick: PosterPick, big: BigWords): PosterPick =>
  pick.big?.from === big.from && pick.big.count === big.count && pick.own?.includes('big') ? pick : own({ ...pick, big }, 'big')

/** Where a video of its own begins: the same one from another moment is another picture. */
const begins = (picture: PosterPicture): number | undefined => ('asset' in picture ? picture.from : undefined)

/** Empty: words only. A design that shows another number of pictures goes. */
export function withPictures(pick: PosterPick, pictures: readonly PosterPicture[]): PosterPick {
  const had = pick.pictures
  if (had && pick.own?.includes('pictures') && had.length === pictures.length && had.every((p, i) => samePicture(p, pictures[i]) && begins(p) === begins(pictures[i]))) return pick
  const next = own({ ...pick, pictures: pictures.slice(0, 3) }, 'pictures')
  const shows = next.design ? (designOf(next.design)?.layout.pictures ?? 0) : 0
  const fits = pictures.length === 0 ? shows === 0 : pictures.length === 1 ? shows === 1 : shows === 3
  return fits ? next : notOwn(without(next, 'design'), 'design')
}

/** Where in the video its poster begins to show it, in seconds. */
export function withBegin(pick: PosterPick, asset: string, from: number): PosterPick {
  const at = Math.round(Math.max(0, from) * 1000) / 1000
  if (!pick.pictures?.some((p) => 'asset' in p && p.asset === asset && p.from !== at)) return pick
  return own({ ...pick, pictures: pick.pictures.map((p) => ('asset' in p && p.asset === asset ? { asset, from: at } : p)) }, 'pictures')
}

export const withDesign = (pick: PosterPick, design: string): PosterPick => (pick.design === design && pick.own?.includes('design') ? pick : own({ ...pick, design }, 'design'))
/** Another design by itself, when the one it has cannot hold the line. */
export const withoutDesign = (pick: PosterPick): PosterPick => notOwn(without(pick, 'design'), 'design')

/** Null: by the length of its line again. */
export function withSeconds(pick: PosterPick, seconds: number | null): PosterPick {
  if (seconds === null) return notOwn(without(pick, 'seconds'), 'seconds')
  const held = Math.min(MOST_SECONDS, Math.max(LEAST_SECONDS, Math.round(seconds * 10) / 10))
  return pick.seconds === held ? pick : own({ ...pick, seconds: held }, 'seconds')
}

/** A look with something of it changed. The light colour is the set's own, and made from the paper once that is another. */
export function withLook(look: PosterLook, patch: Partial<Omit<PosterLook, 'id'>>): PosterLook {
  const next = { ...look, ...patch }
  if (patch.paper !== undefined && patch.light === undefined && patch.paper.toLowerCase() !== look.paper.toLowerCase()) delete next.light
  return next
}

/**
 * The picks with every design that cannot hold its line any more given up,
 * where something was chosen after it; with `all`, also where the design came
 * last: for another look or another shape of video, which are wishes for all
 * of them. Words typed after it leave it as it is, for they are half a line
 * most of the time: the row says so and offers another one. And so does a
 * design for somebody cut out, while the finder is not here: with it, it holds.
 */
export function givingWay(lines: readonly string[], picks: readonly PosterPick[], setting: PosterSetting, all = false): readonly PosterPick[] {
  let changed = false
  const next = picks.map((pick, i) => {
    if (i >= lines.length || !pick.own?.includes('design') || (!all && pick.own[pick.own.length - 1] === 'design')) return pick
    const got = placeRow(lines[i], pick, setting)
    if (got.ok || 'waits' in got || 'lacks' in got) return pick
    changed = true
    return withoutDesign(pick)
  })
  return changed ? next : picks
}
