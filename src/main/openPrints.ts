import { access } from 'node:fs/promises'
import { isUncut, printOf } from '@shared/cutoutCalls'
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
 * A cut-out whose outline was left on the other computer is printed whole in
 * its place until it is cut again, which the window says and offers
 * (cutoutCalls.ts `isUncut`). One that stands whole here is looked at at each
 * opening, for the outline may have come since.
 */
export type Reprinter = Pick<Cutouts, 'again' | 'hold'>

const there = (path: string): Promise<boolean> => access(path).then(() => true, () => false)
const isHere = async ({ path, offline }: MediaAsset): Promise<boolean> => !offline && isLocalAbsolutePath(path) && (await there(path))
const shorterSide = ({ width, height }: Project['settings']): number => Math.min(width, height)

/** Never throws, and hands back the SAME object when every print is here. One that cannot be made stays as it came. */
export async function withPrintsHere(project: Project, prints: Reprinter): Promise<Project> {
  const made = new Map<string, MediaAsset>()
  for (const asset of project.assets) {
    const { cutout } = asset
    if (!cutout) continue
    const here = await isHere(asset)
    if (here) prints.hold(asset.path)
    if (here && !isUncut(asset.path)) continue
    const photo = project.assets.find((a) => a.id === cutout.of)
    if (!photo || !(await isHere(photo))) continue
    const again = await prints.again({ ...asset, cutout }, photo.path, shorterSide(project.settings)).catch(() => null)
    if (!again || (here && again.path === asset.path)) continue
    const { offline: _gone, source: _s, relativeTo: _r, ...rest } = asset
    made.set(asset.id, { ...rest, ...again })
  }
  return made.size === 0 ? project : { ...project, assets: project.assets.map((a) => made.get(a.id) ?? a) }
}

/** What Relink found, and with it the missing prints of the photos in it. `asked` is the page's list of what is missing. */
export async function withPrintsOf(found: Record<string, Relinked>, asked: readonly unknown[], side: unknown, prints: Pick<Reprinter, 'again'>): Promise<Record<string, Relinked>> {
  const out = { ...found }
  for (const { id, path, width, height, cutout } of asked as (Pick<MediaAsset, 'id' | 'path' | 'width' | 'height'> & { cutout?: Cutout })[]) {
    const how = printOf(cutout)
    if (!how || out[id] || typeof side !== 'number' || !Object.hasOwn(found, cutout!.of)) continue
    const photo = found[cutout!.of]
    const again = await prints.again({ path, width, height, cutout: { of: cutout!.of, ...how } }, typeof photo === 'string' ? photo : photo.path, side).catch(() => null)
    if (again) out[id] = again.path
  }
  return out
}
