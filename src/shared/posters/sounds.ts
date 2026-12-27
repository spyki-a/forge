import { cameWithPicture, songClip, songMuted } from '../edit/song'
import { clipsHeard } from '../render/audibility'
import { freshId } from '../edit/recipes'
import { addTrack, isPropSoundLane, type Clip, type Frames, type MediaAsset, type Project, type Track } from '../timeline'
import type { PosterList } from './types'

/** Which clips on the timeline the posters may take their times from, and a song or a recording put there for them. */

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

/** There is a recording, or a song, and nobody hears it. */
export function silentIn(project: Sounds): { voice: boolean; song: boolean } {
  const speech = speechTracks(project)
  const sounding = new Set(project.assets.flatMap((a) => (a.hasAudio ? [a.id] : [])))
  const recorded = project.clips.some((c) => speech.has(c.trackId) && sounding.has(c.assetId) && !cameWithPicture(c))
  return { voice: recorded && voicesOf(project).length === 0, song: songMuted({ ...project, clips: project.clips.filter((c) => !speech.has(c.trackId)) }) }
}

/** What sets the times: what was chosen, else the voice, else the song, else the lines. */
export const timingOf = (project: Sounds & Pick<Project, 'posters'>): Timing =>
  project.posters?.timing ?? (voicesOf(project).length > 0 ? 'voice' : songFor(project) ? 'song' : 'length')

/**
 * This file on an audio track of its own, from `start` on: one that is there
 * and holds nothing, else a new one. A recording makes its track a speech
 * track, as the red dot does. Null: there is no track left.
 */
export function withSound(project: Project, asset: Pick<MediaAsset, 'id' | 'durationFrames'>, kind: 'song' | 'voice', start: Frames): Project | null {
  const free = (t: Track): boolean => t.kind === 'audio' && !t.locked && !t.muted && !t.director && !isPropSoundLane(t) && (kind === 'voice' || !t.dialogue) && !project.clips.some((c) => c.trackId === t.id)
  const next = project.tracks.some(free) ? project : addTrack(project, 'audio')
  const track = next === project ? project.tracks.find(free) : next.tracks.find((t) => !project.tracks.includes(t))
  if (!track) return null
  const clip: Clip = {
    id: freshId(kind), assetId: asset.id, trackId: track.id, start, duration: Math.max(1, asset.durationFrames), inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return { ...next, tracks: kind === 'voice' && !track.dialogue ? next.tracks.map((t) => (t === track ? { ...t, dialogue: true } : t)) : next.tracks, clips: [...next.clips, clip] }
}
