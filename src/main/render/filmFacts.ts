import { isLocalAbsolutePath } from '@shared/localPath'
import { extOf } from '@shared/media'
import { pixelBytes, type FilmPixels } from '@shared/render/parts'
import type { FrameRange } from '@shared/render/exportShape'
import { NO_KEY_FRAME_INDEX, clipsForRange, leftOut, type FilmEnd } from '@shared/render/plan'
import { clipEnd, framesToSeconds, type MediaAsset, type Project } from '@shared/timeline'
import { PROBE_LIMIT, probeFilmEnd, probePixelFormat } from '../ffmpeg/probe'

/*
 * What an export has to know of its films, and neither the project nor the
 * file's name says. Where the pictures of each end: a file is as long as its
 * longest stream, which is often the sound. And, near the computer's memory,
 * how many bytes a pixel of each takes while ffmpeg holds it: a phone's HDR
 * film has ten bits a colour and takes twice what any other of its size does.
 *
 * Nothing here writes to the log: a line would carry the name of a file.
 */

/** The films the project's clips use, each once. */
export function filmsOf(project: Project): MediaAsset[] {
  const used = new Set(project.clips.map((clip) => clip.assetId))
  return project.assets.filter((asset) => asset.kind === 'video' && used.has(asset.id))
}

/**
 * `pixelBytes` of each film, by asset id. One that could not be read has no
 * entry and is taken for an ordinary one; so has one whose path is not a file
 * of this computer (docs/SECURITY.md §13), which is never opened. Once
 * `signal` says so, no further file is asked, and those that are asked are let go.
 */
export async function filmPixels(
  project: Project,
  signal?: AbortSignal,
  ask: (path: string, signal?: AbortSignal) => Promise<string | undefined> = probePixelFormat
): Promise<FilmPixels> {
  return ofEach(filmsOf(project), signal, async (path) => {
    const format = await ask(path, signal)
    return format === undefined ? null : pixelBytes(format)
  })
}

/**
 * Where the pictures of each film end that this export draws, by asset id,
 * under the same rules; and what is on where its clips are cut and, when the
 * export may be made in parts, where one may begin again inside a clip
 * (`leftOut`): a part begins and ends where some clip does. Not of one on a hidden track or outside the marks: the
 * export does not open that, and it may be on a drive that is not there.
 */
export async function filmEnds(
  project: Project,
  range: FrameRange | undefined,
  signal?: AbortSignal,
  ask: (path: string, unindexed: boolean, signal: AbortSignal | undefined, cuts: readonly number[]) => Promise<FilmEnd | null> = probeFilmEnd,
  inParts = false
): Promise<Record<string, FilmEnd>> {
  const shown = new Set(project.tracks.filter((track) => track.kind === 'video' && !track.hidden).map((track) => track.id))
  const drawn = (range ? clipsForRange(project.clips, range) : project.clips).filter((clip) => shown.has(clip.trackId))
  const { fps } = project.settings
  const edges = inParts ? [...new Set([range?.start ?? 0, ...drawn.flatMap((clip) => [clip.start, clipEnd(clip)])])] : []
  return ofEach(filmsOf({ ...project, clips: drawn }), signal, (path, film) => {
    const cuts = drawn
      .filter((clip) => clip.assetId === film.id)
      .flatMap((clip) => [0, ...edges.filter((at) => at > clip.start && at < clipEnd(clip)).map((at) => leftOut(clip, film, at, fps))].map((left) => framesToSeconds(clip.inPoint + left, fps)))
    return ask(path, NO_KEY_FRAME_INDEX.has(extOf(path)), signal, cuts)
  })
}

async function ofEach<T>(films: readonly MediaAsset[], signal: AbortSignal | undefined, ask: (path: string, film: MediaAsset) => Promise<T | null>): Promise<Record<string, T>> {
  const found: [string, T][] = []
  const waiting = films.filter((film) => isLocalAbsolutePath(film.path))
  const worker = async (): Promise<void> => {
    for (let film = waiting.pop(); film && !signal?.aborted; film = waiting.pop()) {
      const answer = await ask(film.path, film).catch(() => null)
      if (answer !== null) found.push([film.id, answer])
    }
  }
  await Promise.all(Array.from({ length: Math.min(PROBE_LIMIT, waiting.length) }, worker))
  return Object.fromEntries(found)
}
