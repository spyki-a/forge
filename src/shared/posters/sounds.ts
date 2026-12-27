import { cameWithPicture, songClip } from '../edit/song'
import { clipsHeard } from '../render/audibility'
import type { Clip, Project } from '../timeline'
import type { PosterList } from './types'

/** Which clips on the timeline the posters may take their times from. */

export type Timing = NonNullable<PosterList['timing']>
type Sounds = Pick<Project, 'clips' | 'tracks' | 'assets'>

const speechTracks = ({ tracks }: Pick<Project, 'tracks'>): Set<string> => new Set(tracks.flatMap((t) => (t.kind === 'audio' && t.dialogue ? [t.id] : [])))

/** The recordings: what is heard on the speech tracks, as it follows on the timeline. */
export function voicesOf(project: Sounds): Clip[] {
  const speech = speechTracks(project)
  if (speech.size === 0) return []
  return clipsHeard(project).filter((c) => speech.has(c.trackId) && !cameWithPicture(c)).sort((a, b) => a.start - b.start)
}

/** The song: everybody's (`songClip`), but never somebody speaking. */
export function songFor(project: Sounds): Clip | undefined {
  const speech = speechTracks(project)
  return songClip(speech.size === 0 ? project : { ...project, clips: project.clips.filter((c) => !speech.has(c.trackId)) })
}

/** What sets the times: what was chosen, else the voice, else the song, else the lines. */
export const timingOf = (project: Sounds & Pick<Project, 'posters'>): Timing =>
  project.posters?.timing ?? (voicesOf(project).length > 0 ? 'voice' : songFor(project) ? 'song' : 'length')
