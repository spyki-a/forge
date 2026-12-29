import { isLocalAbsolutePath } from '@shared/localPath'
import { pixelBytes, type FilmPixels } from '@shared/render/parts'
import type { MediaAsset, Project } from '@shared/timeline'
import { PROBE_LIMIT, probePixelFormat } from '../ffmpeg/probe'

/*
 * What an export near the computer's memory has to know of its films: how many
 * bytes a pixel of each takes while ffmpeg holds it. A phone's HDR film has
 * ten bits a colour and takes twice what any other of its size does, and
 * neither the project nor the file's name says so.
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
 * `stopped` says so, no further file is asked.
 */
export async function filmPixels(
  project: Project,
  stopped: () => boolean = () => false,
  ask: (path: string) => Promise<string | undefined> = probePixelFormat
): Promise<FilmPixels> {
  const found: [string, number][] = []
  const waiting = filmsOf(project).filter((film) => isLocalAbsolutePath(film.path))
  const worker = async (): Promise<void> => {
    for (let film = waiting.pop(); film && !stopped(); film = waiting.pop()) {
      const format = await ask(film.path).catch(() => undefined)
      if (format !== undefined) found.push([film.id, pixelBytes(format)])
    }
  }
  await Promise.all(Array.from({ length: Math.min(PROBE_LIMIT, waiting.length) }, worker))
  return Object.fromEntries(found)
}
