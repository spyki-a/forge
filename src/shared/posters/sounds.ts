import { MUSIC_LEVEL } from '../bestclips/music'
import { SFX_MAX_SECONDS } from '../edit/clipKind'
import { cameWithPicture, couldBeSong, songClip, songMuted } from '../edit/song'
import { clipsHeard, playsOwnSound } from '../render/audibility'
import { detachAudio, freshId } from '../edit/recipes'
import { addTrack, framesToSeconds, isPropSoundLane, type Clip, type Frames, type MediaAsset, type Project, type Track } from '../timeline'
import { FIRST_LOOK } from './looks'
import type { PosterList } from './types'

/**
 * Which clips on the timeline the posters may take their times from, and a
 * song or a recording put there for them.
 *
 * A recording that was dragged in from Upload lies on a track like any song,
 * and nothing in it says which of the two it is: the beats of a voice are
 * found as well (46 of them, 108 a minute, in 25 s of somebody talking). So
 * what was read and has words in it is no song by itself, and what nobody has
 * said the name of is asked about (`unnamed`) and never ended (songEnd.ts).
 */

export type Timing = NonNullable<PosterList['timing']>
type Sounds = Pick<Project, 'clips' | 'tracks' | 'assets' | 'settings' | 'transcripts' | 'posters'>

const speechTracks = ({ tracks }: Pick<Project, 'tracks'>): Set<string> => new Set(tracks.flatMap((t) => (t.kind === 'audio' && t.dialogue ? [t.id] : [])))

/** The recordings: what is heard on the speech tracks, as it follows on the timeline. */
export function voicesOf(project: Sounds): Clip[] {
  const speech = speechTracks(project)
  if (speech.size === 0) return []
  return clipsHeard(project).filter((c) => speech.has(c.trackId) && !cameWithPicture(c)).sort((a, b) => a.start - b.start)
}

/** The project with those of its sounds alone that could be a song: never on a speech track, no hit and nothing of the Library's. */
function withSongs(project: Sounds): Sounds {
  const speech = speechTracks(project)
  const long = new Set(project.assets.flatMap((a) => (!a.library && framesToSeconds(a.durationFrames, project.settings.fps) > SFX_MAX_SECONDS ? [a.id] : [])))
  return { ...project, clips: project.clips.filter((c) => !speech.has(c.trackId) && long.has(c.assetId) && couldBeSong(project, c)) }
}

/** Its words were read, and there are some. */
const talks = ({ transcripts }: Pick<Project, 'transcripts'>, { assetId }: Clip): boolean => (transcripts[assetId]?.words.length ?? 0) > 0

/** Somebody has said that it is a song: in this tile, by a track that steps back for voices, or by splitting its music off. */
export function namedSong(project: Pick<Project, 'tracks' | 'assets' | 'posters'>, { assetId, trackId }: Clip): boolean {
  const songs = project.posters?.songs ?? []
  const half = project.assets.find((a) => a.id === assetId)?.half
  return songs.includes(assetId) || half?.part === 'music' || (half !== undefined && songs.includes(half.of)) || project.tracks.find((t) => t.id === trackId)?.duck === true
}

/** The song: everybody's (`songClip`), one that was named before any other, and never somebody speaking. */
export function songFor(project: Sounds): Clip | undefined {
  const could = withSongs(project)
  const named = songClip({ ...could, clips: could.clips.filter((c) => namedSong(project, c)) })
  return named ?? songClip({ ...could, clips: could.clips.filter((c) => !talks(project, c)) })
}

/** The song and all that is heard before and after it on its track, first to last: its other pieces, or another song. */
export function songsFor(project: Sounds): Clip[] {
  const song = songFor(project)
  if (!song) return []
  return withSongs(project).clips.filter((c) => c === song || (c.trackId === song.trackId && !c.muted && (namedSong(project, c) || !talks(project, c)))).sort((a, b) => a.start - b.start)
}

/** There is a recording, or a song, and nobody hears it. */
export function silentIn(project: Sounds): { voice: boolean; song: boolean } {
  const speech = speechTracks(project)
  const sounding = new Set(project.assets.flatMap((a) => (a.hasAudio ? [a.id] : [])))
  const recorded = project.clips.some((c) => speech.has(c.trackId) && sounding.has(c.assetId) && !cameWithPicture(c))
  return { voice: recorded && voicesOf(project).length === 0, song: songMuted(withSongs(project)) }
}

/** What sets the times: what was chosen, else the voice, else the song, else the lines. */
export const timingOf = (project: Sounds): Timing => project.posters?.timing ?? (voicesOf(project).length > 0 ? 'voice' : songFor(project) ? 'song' : 'length')

/** The file of the sound the times hang on, or would end, while nobody has said whether it is a song or somebody's voice. Null: there is none. */
export function unnamed(project: Sounds): string | null {
  if (project.posters?.timing === 'length') return null
  const [timing, voices] = [timingOf(project), voicesOf(project)]
  const song = timing === 'song' || voices.length > 0 ? songFor(project) : undefined
  if (song) return namedSong(project, song) ? null : song.assetId
  if (voices.length > 0) return null
  const left = withSongs(project).clips.filter((c) => !c.muted && !namedSong(project, c))
  return (left.find((c) => talks(project, c)) ?? left[0])?.assetId ?? null
}

/* ------------------------------------------------------- what the person says it is */

const NO_LINES: PosterList = { words: '', lines: [], look: FIRST_LOOK }

/** Every clip of this file on a track that is, or is not, a speech track, where it stood. What else lies on its track stays what it is, so there it gets a track of its own. Null: there is none left. */
function onTracks(project: Project, assetId: string, speech: boolean): Project | null {
  let next = project
  for (const track of project.tracks) {
    const mine = (c: Clip): boolean => c.trackId === track.id && c.assetId === assetId && !cameWithPicture(c)
    if (track.kind !== 'audio' || (track.dialogue === true) === speech || !project.clips.some(mine)) continue
    let to = track.id
    if (project.clips.some((c) => c.trackId === track.id && !mine(c))) {
      const grown = addTrack(next, 'audio')
      if (grown === next) return null
      to = grown.tracks.find((t) => !next.tracks.includes(t))!.id
      next = { ...grown, clips: grown.clips.map((c) => (mine(c) ? { ...c, trackId: to } : c)) }
    }
    next = {
      ...next,
      tracks: next.tracks.map((t) => {
        if (t.id !== to) return t
        const { dialogue: _, duck: __, ...rest } = t
        return { ...rest, muted: track.muted, ...(track.solo ? { solo: true } : {}), ...(speech ? { dialogue: true } : {}) }
      })
    }
  }
  return next
}

/**
 * A named song is background to whoever speaks: its track steps back while
 * they do, and at full volume it comes down to where Best clips has its music.
 * As it was, the loud part of a song was 5 dB over a voice off a phone. A
 * level that a hand has set stays.
 */
function underVoice(project: Project): Project {
  const named = new Set(project.posters?.songs)
  const alone = new Set(project.tracks.filter((t) => t.kind === 'audio' && !t.dialogue).map((t) => t.id))
  for (const c of project.clips) if (!named.has(c.assetId)) alone.delete(c.trackId)
  const songs = project.clips.filter((c) => alone.has(c.trackId))
  // The voice of a talk is the video's own: it is on no speech track, and speaks all the same.
  const speaks = voicesOf(project).length > 0 || (project.talk?.lines.length ?? 0) > 0
  const loud = new Set(speaks ? songs.filter((c) => c.volume === 1 && !c.keyframes?.volume?.length) : [])
  const steps = new Set(songs.map((c) => c.trackId))
  if (loud.size === 0 && project.tracks.every((t) => t.duck || !steps.has(t.id))) return project
  return {
    ...project,
    tracks: project.tracks.map((t) => (steps.has(t.id) && !t.duck ? { ...t, duck: true } : t)),
    clips: project.clips.map((c) => (loud.has(c) ? { ...c, volume: MUSIC_LEVEL } : c))
  }
}

/** This file is a song, or the person's voice: their word for it. Null: there is no track left for it. */
export function withNamed(project: Project, assetId: string, kind: 'song' | 'voice'): Project | null {
  const { songs: named = [], ...list } = project.posters ?? NO_LINES
  const others = named.filter((id) => id !== assetId)
  const next = onTracks(project, assetId, kind === 'voice')
  if (!next || named.includes(assetId) === (kind === 'song')) return next && underVoice(next)
  const songs = kind === 'song' ? [...others, assetId] : others
  return underVoice({ ...next, posters: { ...list, ...(songs.length > 0 ? { songs } : {}) } })
}

/**
 * This file on an audio track of its own, from `start` on: one that is there
 * and holds nothing, else a new one. A recording makes its track a speech
 * track, as the red dot does. `opens`: the frame of the file it begins with.
 * Null: there is no track left.
 */
export function withSound(project: Project, asset: Pick<MediaAsset, 'id' | 'durationFrames'>, kind: 'song' | 'voice', start: Frames, opens: Frames = 0): Project | null {
  const free = (t: Track): boolean => t.kind === 'audio' && !t.locked && !t.muted && !t.director && !isPropSoundLane(t) && (kind === 'voice' || !t.dialogue) && !project.clips.some((c) => c.trackId === t.id)
  const next = project.tracks.some(free) ? project : addTrack(project, 'audio')
  const track = next === project ? project.tracks.find(free) : next.tracks.find((t) => !project.tracks.includes(t))
  if (!track) return null
  const clip: Clip = {
    id: freshId(kind), assetId: asset.id, trackId: track.id, start, duration: Math.max(1, asset.durationFrames - opens), inPoint: opens, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return withNamed({ ...next, clips: [...next.clips, clip] }, asset.id, kind)
}

/**
 * A file the person has picked for their song or their voice. What lies on the
 * timeline of it is that from now on, where it is: laid a second time both
 * were heard. Of a video that is there it is the video's own sound, lifted off
 * it. One that is not there is laid (`withSound`).
 */
export function withPicked(project: Project, asset: Pick<MediaAsset, 'id' | 'durationFrames'>, kind: 'song' | 'voice', start: Frames, opens: Frames): Project | null {
  const on = (which: Track['kind']): Clip[] => project.clips.filter((c) => c.assetId === asset.id && project.tracks.some((t) => t.id === c.trackId && t.kind === which) && !cameWithPicture(c))
  if (on('audio').length > 0) return withNamed(project, asset.id, kind)
  const seen = kind === 'voice' ? on('video').filter(playsOwnSound) : []
  if (seen.length === 0) return withSound(project, asset, kind, start, opens)
  let next = project
  for (const { id } of seen) {
    const got = detachAudio(next, id)
    if (!got.ok) return null
    next = got.project
  }
  return underVoice(next)
}
