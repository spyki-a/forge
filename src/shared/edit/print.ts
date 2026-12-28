import type { Cutout, FilmStretch, PrintLook } from '../cutout'
import { CUTS_LEFT_BEHIND, PRINTS_LEFT, isUncut, type PrintAsk } from '../cutoutCalls'
import { safeCrop, scaleCrop } from '../render/crop'
import { DOT_SIZES } from '../render/dots'
import { clipBox } from '../render/plan'
import { offlineAssets } from '../project/relink'
import { PROP_SOUND_RULE, type Clip, type MediaAsset, type Project } from '../timeline'
import { drawsItself, freshId } from './recipes'

/**
 * A photo on the timeline as printed dots, and back (the Trimmer's Photo and
 * Printed dots). The print is a picture of its own beside the photo, and the
 * clip is moved onto it: whatever else the clip has (its place, its movement,
 * its colours) is its own and stays, and the photo is one press away.
 */

/** The look of the pictures the owner approved. */
export const FIRST_LOOK: PrintLook = { kind: 'dots', dot: DOT_SIZES.medium, ink: '#14110f', paper: '#faf4e2' }

/** The look a photo's first print has: that of the newest print in the project, so that a second photo matches the first. Not a poster's ground, which is that poster's own. */
export function nextLook(project: Pick<Project, 'assets'>): PrintLook {
  const look = project.assets.findLast((a) => a.cutout)?.cutout?.look
  if (!look) return FIRST_LOOK
  const { ground: _its, ...rest } = look
  return rest
}

/** What the panel changes. `cut`: the person or thing cut out, or the whole picture. */
export type PrintPatch = Partial<Omit<PrintLook, 'kind'>> & { cut?: boolean }

/**
 * A photo, a prop or a print of one, and not a picture the app draws for the
 * clip (words, a colour card), one it takes apart in planes, or a clear square
 * that only holds a look.
 */
export function canPrint(clip: Clip, asset: MediaAsset | null): boolean {
  return asset?.kind === 'image' && asset.size > 0 && Boolean(asset.width && asset.height) && !drawsItself(clip) && !clip.adjustment && !clip.planes && !clip.matteOnly
}

/** The picture a print was made from, or the asset itself when it is no print. Null when that picture has left the project. */
export function printedFrom(project: Pick<Project, 'assets'>, asset: MediaAsset): MediaAsset | null {
  const { cutout } = asset
  return cutout ? (project.assets.find((a) => a.id === cutout.of) ?? null) : asset
}

/**
 * A print that is not on this computer though its photo is: nothing to look
 * for, but to make. Opening a project makes those its clips show, and leaves
 * the others (main/openPrints.ts).
 */
export const isNotMade = (project: Pick<Project, 'assets'>, asset: MediaAsset): boolean =>
  asset.offline === true && asset.cutout !== undefined && project.assets.some((a) => a.id === asset.cutout?.of && !a.offline)

/**
 * The files Upload says are missing, and Relink looks for: all of the
 * project's, a poster's pieces among them, though they have no tile there, for
 * the export is refused over those too and says to look in Upload. Not a print
 * while the project knows its picture: that is made again from it (`standIns`).
 * Nor a sound a prop brought, which the film is whole without, but for one that
 * was copied alone.
 */
export function missingFiles(project: Project): MediaAsset[] {
  const stops = new Set(offlineAssets(project))
  return project.assets.filter((a) => a.offline && !(a.cutout && printedFrom(project, a)) && (a.broughtBy !== PROP_SOUND_RULE || stops.has(a)))
}

/** The clips whose print is to be made again: not made here yet, or a cut-out that stands whole because its outline was left on another computer (cutoutCalls.ts `isUncut`). */
export function standIns(project: Pick<Project, 'assets' | 'clips'>): Clip[] {
  const again = new Set(project.assets.filter((a) => a.cutout && (isUncut(a.path) || isNotMade(project, a))).map((a) => a.id))
  return again.size === 0 ? [] : project.clips.filter((c) => again.has(c.assetId))
}

/** The moving prints that clips show and that are not here, though their video is. */
export function filmsToMake(project: Pick<Project, 'assets' | 'clips'>): MediaAsset[] {
  const shown = new Set(project.clips.map((c) => c.assetId))
  return project.assets.filter((a) => a.cutout?.film !== undefined && shown.has(a.id) && isNotMade(project, a))
}

/** Printing goes at half the speed of the film at the best: more than this at a stretch is asked for first. */
export const FILMS_UNASKED_SECONDS = 120

export const filmSeconds = ({ fps, runs }: FilmStretch): number => runs.reduce((sum, run) => sum + run.frames, 0) / fps

/** Those of them that are made when a project opens, with nobody asking: from the first on, for as long as they are short enough together. */
export function filmsUnasked(project: Pick<Project, 'assets' | 'clips'>, seconds = FILMS_UNASKED_SECONDS): MediaAsset[] {
  let left = seconds
  return filmsToMake(project).filter(({ cutout }) => (left -= filmSeconds(cutout!.film!)) >= 0)
}

/** What there is to say of the prints among `about` that are not as the project had them, or null. The button is in the Upload tile. */
export function printsLeft(project: Project, about: (asset: string) => boolean): string | null {
  const again = new Set(standIns(project).map((c) => c.assetId).filter(about))
  if (again.size === 0) return null
  return project.assets.some((a) => a.offline && again.has(a.id)) ? PRINTS_LEFT : CUTS_LEFT_BEHIND
}

/** How large the whole picture stands on the canvas in this clip, what its crop leaves out included. */
export function shownSize(project: Pick<Project, 'settings'>, clip: Clip, asset: MediaAsset): Pick<PrintAsk, 'shown' | 'side'> {
  const { settings } = project
  const size = { width: asset.width ?? 1, height: asset.height ?? 1 }
  const part = (clip.crop && safeCrop(clip.crop, size)) ?? size
  const box = clipBox(clip, settings)
  const across = box.width / part.width
  const down = box.height / part.height
  return { shown: size.width * (box.fit === 'cover' ? Math.max(across, down) : Math.min(across, down)), side: Math.min(settings.width, settings.height) }
}

/** The clip on another asset, its crop in that one's pixels, and the print it leaves gone from the project when no other clip shows it. */
function movedTo(project: Project, clipId: string, from: MediaAsset, to: MediaAsset): Project {
  const clips = project.clips.map((c) => {
    if (c.id !== clipId) return c
    const crop = c.crop && scaleCrop(c.crop, { width: from.width ?? 0, height: from.height ?? 0 }, { width: to.width ?? 0, height: to.height ?? 0 })
    return { ...c, assetId: to.id, ...(crop ? { crop } : {}) }
  })
  const assets = project.assets.some((a) => a.id === to.id) ? project.assets : [...project.assets, to]
  const gone = from.cutout !== undefined && !clips.some((c) => c.assetId === from.id)
  return { ...project, clips, assets: gone ? assets.filter((a) => a.id !== from.id) : assets }
}

/** What was on the clip when its print was asked for, still there; null when it has changed or gone meanwhile. */
function onClip(project: Project, clipId: string, assetId: string): MediaAsset | null {
  const clip = project.clips.find((c) => c.id === clipId)
  return clip?.assetId === assetId ? (project.assets.find((a) => a.id === assetId) ?? null) : null
}

/** The clip shows this print of `cutout.of`. The same project back when the clip no longer shows `assetId`, or the photo has gone. */
export function withPrint(
  project: Project,
  clipId: string,
  assetId: string,
  print: { path: string; width: number; height: number; size: number },
  cutout: Cutout
): Project {
  const from = onClip(project, clipId, assetId)
  const photo = project.assets.find((a) => a.id === cutout.of)
  if (!from || !photo) return project
  return movedTo(project, clipId, from, {
    id: freshId('print'),
    path: print.path,
    name: from.cutout ? from.name : `${photo.name} (printed dots)`,
    kind: 'image',
    durationFrames: photo.durationFrames,
    width: print.width,
    height: print.height,
    fps: null,
    hasVideo: photo.hasVideo,
    hasAudio: false,
    size: print.size,
    // Whose picture it is goes with it. Where the photo was found does not: a project moved elsewhere would put the photo in the print's place.
    ...(photo.credit ? { credit: photo.credit } : {}),
    ...(from.folder ? { folder: from.folder } : {}),
    library: true,
    cutout
  })
}

/** The clip shows its photo again. */
export function withPhoto(project: Project, clipId: string): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  const from = clip && project.assets.find((a) => a.id === clip.assetId)
  const photo = from?.cutout && printedFrom(project, from)
  return from && photo ? movedTo(project, clipId, from, photo) : project
}
