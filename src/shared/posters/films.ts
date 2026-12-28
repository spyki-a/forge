import { FILM_MOST, type FilmStretch } from '../cutout'
import type { PrintedFile } from '../cutoutCalls'
import { momentsOf } from '../cutoutFilm'
import { shownSize } from '../edit/print'
import { scaleCrop } from '../render/crop'
import type { Clip, MediaAsset, Project } from '../timeline'
import { readInputs } from './inputs'
import { freshId, sweep } from './lay'
import { stretchOf } from './pictures'
import { printWant, type PrintWant } from './place'
import { isFilm } from './types'

/**
 * The moving pictures of posters. A film is printed after its poster has been
 * laid, for only then is it known which of its frames are seen: a song or a
 * voice sets the time, and a talk may lie there in pieces. So a poster is laid
 * with an asset that has no file yet (lay.ts), each clip is asked which frames
 * belong under it, and what is not printed is. The same question finds a poster
 * that got another time, or that a hand has made longer.
 */
export interface FilmNeed {
  clip: string
  want: PrintWant & { film: FilmStretch }
}

/** Half a frame of the timeline: nearer than that no eye tells two films apart. */
const alike = (a: readonly number[], b: readonly number[], fps: number): boolean => a.length === b.length && a.every((moment, i) => Math.abs(moment - b[i]) <= 0.5 / fps)

/** Equal to half a frame of the timeline, whatever the runs are cut into. */
export const sameFrames = (a: FilmStretch, b: FilmStretch): boolean => a.fps === b.fps && alike(momentsOf(a), momentsOf(b), a.fps)

/** Whether a clip that shows this print from its in point on shows just these frames. */
const shows = (clip: Clip, film: FilmStretch, asked: FilmStretch): boolean => {
  const moments = momentsOf(asked)
  return film.fps === asked.fps && alike(momentsOf(film).slice(clip.inPoint, clip.inPoint + moments.length), moments, asked.fps)
}

/**
 * Every picture clip of a poster whose frames are not those its place asks for.
 * `under`: what belongs there, or null for a clip that is left alone. One whose
 * video is not here keeps what it has: nothing could be printed for it.
 */
export function filmsNeeded(project: Project, under: (clip: Clip) => FilmStretch | null): FilmNeed[] {
  const assets = new Map(project.assets.map((a) => [a.id, a]))
  return project.clips.flatMap((clip): FilmNeed[] => {
    const print = assets.get(clip.assetId)
    const video = assets.get(print?.cutout?.of ?? '')
    if (clip.poster?.part !== 'picture' || print?.kind !== 'video' || !print.cutout || !video) return []
    const film = under(clip)
    if (!film || (print.path !== '' && (video.offline || (print.cutout.film && shows(clip, print.cutout.film, film))))) return []
    const { cut, box, look } = print.cutout
    const { shown } = shownSize(project, clip, print)
    const size = { w: shown, h: (shown * (print.height ?? 1)) / (print.width ?? 1) }
    const want = printWant({ picture: { asset: video.id, from: film.runs[0].at }, cut, box, look, film }, size, project.settings, { width: video.width ?? 1, height: video.height ?? 1 })
    return [{ clip: clip.id, want: { ...want, film } }]
  })
}

/** The prints on their clips, each an asset of its own. Hand work on a clip stays: a crop is the same part of the picture, whatever size that is made at. */
export function withFilms(project: Project, needs: readonly FilmNeed[], prints: ReadonlyMap<string, PrintedFile>, newId: (prefix: string) => string = freshId): Project {
  const wants = new Map(needs.map(({ clip, want }) => [clip, want]))
  const assets = [...project.assets]
  const left: Clip[] = []
  const clips = project.clips.map((clip) => {
    const want = wants.get(clip.id)
    const file = want && prints.get(want.key)
    const from = file && project.assets.find((a) => a.id === clip.assetId)
    if (!want || !file || !from?.cutout) return clip
    const { offline: _not, matte: _was, ...rest } = from
    const { path, width, height, size, matte } = file
    const asset: MediaAsset = {
      ...rest, id: newId('print'), path, width, height, size, ...(matte ? { matte } : {}),
      fps: want.film.fps, durationFrames: want.film.runs.reduce((sum, run) => sum + run.frames, 0), cutout: { ...from.cutout, film: want.film }
    }
    assets.push(asset)
    left.push(clip)
    const crop = clip.crop && scaleCrop(clip.crop, { width: from.width ?? 0, height: from.height ?? 0 }, { width, height })
    return { ...clip, assetId: asset.id, inPoint: 0, ...(crop ? { crop } : {}) }
  })
  return left.length === 0 ? project : sweep({ ...project, assets, clips }, project, left)
}

/**
 * For the typed page: from its picture's `from`, on through the poster. One that
 * has its film goes on from what it begins with now, so a clip that was cut in
 * two, trimmed or moved by hand shows what it showed. One that a hand made
 * faster, slower or froze is left alone.
 */
export function typedUnder(project: Project): (clip: Clip) => FilmStretch | null {
  const { fps } = project.settings
  const assets = new Map(project.assets.map((a) => [a.id, a]))
  return (clip) => {
    const { poster, inPoint, duration } = clip
    const cutout = assets.get(clip.assetId)?.cutout
    if (!poster || poster.talk || !cutout || clip.speed !== undefined || clip.ramp || clip.hold) return null
    const { film } = cutout
    const moments = film ? momentsOf(film) : []
    // Cut in two behind the end of its film, the second half goes on from where that would have been.
    const at = film ? Math.round((inPoint * film.fps) / fps) : 0
    const behind = film ? Math.max(0, at - moments.length + 1) / film.fps : 0
    const from = film ? moments[Math.min(at, moments.length - 1)] + behind : readInputs(poster.of)?.pick.pictures?.filter(isFilm).find((picture) => picture.asset === cutout.of)?.from
    return from === undefined ? null : stretchOf({ asset: cutout.of, from }, fps, Math.min(FILM_MOST.seconds, duration / fps))
  }
}
