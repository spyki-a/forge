import { access } from 'node:fs/promises'
import { MOST_PICTURES, isUncut, printOf } from '@shared/cutoutCalls'
import type { Cutout } from '@shared/cutout'
import { isLocalAbsolutePath } from '@shared/localPath'
import type { Relinked } from '@shared/project/relink'
import type { MediaAsset, Project } from '@shared/timeline'
import type { Cutouts } from './cutouts'

/**
 * Printed pictures, made again from their photos (cutouts.ts `again`): when a
 * project opens and one is not here (Clear took it, or the project came from
 * another computer), and when Relink finds the photo of one. They are not a
 * person's files, so nobody can be asked for them, and Export is refused only
 * for a photo that is missing itself.
 *
 * Only those that a clip shows, and no more than MOST_PICTURES: prints stay in
 * a project when their clips are deleted, and a stranger's file may list any
 * number of them. The others are marked as not here, and are made when they are
 * placed (edit/print.ts `isNotMade`).
 *
 * A cut-out whose outline was left on the other computer is printed whole in
 * its place until it is cut again, which the window says and offers
 * (cutoutCalls.ts `isUncut`). One that stands whole here is looked at at each
 * opening, for the outline may have come since.
 *
 * A print of a film is seconds of work each, and nobody waits for them before
 * the window opens: one that is not here is marked as such, and the window has
 * it made (renderer/src/printing.ts `makeFilmsAgain`).
 */
export type Reprinter = Pick<Cutouts, 'again' | 'hold' | 'row'>

const there = (path: string): Promise<boolean> => access(path).then(() => true, () => false)
/** A cut-out film whose outline has gone would play as a box where the person was. */
const isHere = async ({ path, matte, offline }: MediaAsset): Promise<boolean> =>
  !offline && (await Promise.all([path, matte ?? path].map(async (file) => isLocalAbsolutePath(file) && (await there(file))))).every(Boolean)
const shorterSide = ({ width, height }: Project['settings']): number => Math.min(width, height)

/** Never throws, and hands back the SAME object when every print is here. */
export async function withPrintsHere(project: Project, prints: Reprinter): Promise<Project> {
  const shown = new Set(project.clips.map((c) => c.assetId))
  const changed = new Map<string, MediaAsset>()
  const wanted: { asset: MediaAsset & { cutout: Cutout }; photo: MediaAsset; here: boolean }[] = []
  for (const asset of project.assets) {
    const { cutout } = asset
    if (!cutout) continue
    const here = await isHere(asset)
    if (here) prints.hold(asset.path)
    if (here && !isUncut(asset.path)) continue
    if (!here) changed.set(asset.id, { ...asset, offline: true })
    const photo = project.assets.find((a) => a.id === cutout.of)
    if (!cutout.film && shown.has(asset.id) && wanted.length < MOST_PICTURES && photo && (await isHere(photo))) wanted.push({ asset: { ...asset, cutout }, photo, here })
  }
  const row = prints.row(wanted.length)
  for (const { asset, photo, here } of wanted) {
    if (!row.next()) break
    const again = await prints.again(asset, photo.path, shorterSide(project.settings)).catch(() => null)
    if (!again || (here && again.path === asset.path)) continue
    const { offline: _gone, source: _s, relativeTo: _r, ...rest } = asset
    changed.set(asset.id, { ...rest, ...again })
  }
  row.done()
  return changed.size === 0 ? project : { ...project, assets: project.assets.map((a) => changed.get(a.id) ?? a) }
}

/** What Relink found, and with it the missing prints of the photos in it; those of films are the window's again. `asked` is the page's list of what is missing. */
export async function withPrintsOf(found: Record<string, Relinked>, asked: readonly unknown[], side: unknown, prints: Pick<Reprinter, 'again' | 'row'>): Promise<Record<string, Relinked>> {
  const out = { ...found }
  if (typeof side !== 'number') return out
  const wanted = (asked as (Pick<MediaAsset, 'id' | 'path' | 'width' | 'height'> & { cutout?: Cutout })[])
    .flatMap(({ id, path, width, height, cutout }) => {
      const how = printOf(cutout)
      return how && !cutout!.film && !out[id] && Object.hasOwn(found, cutout!.of) ? [{ id, path, width, height, cutout: { of: cutout!.of, ...how } }] : []
    })
    .slice(0, MOST_PICTURES)
  const row = prints.row(wanted.length)
  for (const { id, ...print } of wanted) {
    if (!row.next()) break
    const photo = found[print.cutout.of]
    const again = await prints.again(print, typeof photo === 'string' ? photo : photo.path, side).catch(() => null)
    if (again) out[id] = again.path
  }
  row.done()
  return out
}
