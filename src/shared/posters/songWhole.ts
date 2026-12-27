import { MUSIC_FADE_SECONDS } from '../edit/song'
import { clipSpeed } from '../render/speed'
import { clipEnd, framesToSeconds, secondsToFrames, type Clip, type Frames, type Project } from '../timeline'

/**
 * A song as the person had it, from before the posters ended it (songEnd.ts).
 * By itself, for the Director gives a song its length back too before it
 * reads how long that is.
 */

/** The clips a song that is too short is played again with (songAgain.ts), by their rule. */
export const SONG_AGAIN_RULE = 'posters.song'
export const isAgain = (clip: Pick<Clip, 'generatedBy'>): boolean => clip.generatedBy?.rule === SONG_AGAIN_RULE

/** The piece of a song that one of those was laid behind: the last one before it. */
export const songOf = ({ clips }: Pick<Project, 'clips'>, time: Clip): Clip | undefined =>
  clips.filter((s) => s.postersEnd && !isAgain(s) && s.trackId === time.trackId && s.assetId === time.assetId && s.start < time.start).sort((a, b) => b.start - a.start)[0]
/** The other times of a song: with it they are one to the person, and where they cross they are no pile of clips. */
export const timesOf = (project: Pick<Project, 'clips'>, song: Clip): Clip[] => project.clips.filter((c) => isAgain(c) && songOf(project, c)?.id === song.id)

/** The second of its file a clip stops at. */
export const stopsAt = (clip: Clip, fps: number): number => framesToSeconds(clip.inPoint + clip.duration * clipSpeed(clip), fps)

/** The posters ended it, and no hand has given it another end since. Two frames and less are no hand's work: another frame rate rounds where it begins and how long it is, each by itself. */
export const endedByPosters = (clip: Clip, fps: number): boolean =>
  clip.postersEnd !== undefined && Math.abs(stopsAt(clip, fps) - clip.postersEnd.at) <= (2.01 * Math.max(1, clipSpeed(clip))) / fps

/** Whether `c` plays on where `before` ends, in the file as on its track: cut in two with S a sound is one still. A frame between them is what another frame rate rounds. */
export const goesOn = (before: Clip, c: Clip): boolean =>
  before.trackId === c.trackId && before.assetId === c.assetId && before.start < c.start && Math.abs(clipEnd(before) - c.start) <= 1 && Math.abs(before.inPoint + before.duration * clipSpeed(c) - c.inPoint) <= clipSpeed(c)

/** The fade an end gets that the posters give, in a clip this long. */
export const fadeGiven = (duration: Frames, fps: number): Frames => Math.max(0, Math.min(Math.round(fps * MUSIC_FADE_SECONDS), duration - 1))
/** Whether the fade it has is another one, or it has none: then a hand has set it. */
export const fadedByHand = ({ fadeOut = 0, duration }: Clip, fps: number): boolean => Math.abs(fadeOut - fadeGiven(duration, fps)) > 1

/**
 * Every song that the posters ended goes on to where it did, with the pieces
 * that came after it, at the speed it has now. What was put behind it on its
 * track meanwhile is not lain upon: it goes on as far as there is room, and
 * the rest waits on. On a locked track nothing changes. `all`: the pieces come
 * back though a hand has moved that end, for the posters are gone. Where it was
 * played again for want of its own length, those times are none of the person's.
 */
export function songsWhole(project: Project, all = false): Project {
  const { fps } = project.settings
  if (!project.clips.some((c) => c.postersEnd || isAgain(c))) return project
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  const files = new Set(project.assets.map((a) => a.id))
  const own = project.clips.filter((c) => !isAgain(c) || locked.has(c.trackId))
  let clips = own.length === project.clips.length ? project.clips : own
  // Of a song that was cut in two after its end was set both halves have the mark: the one that has the end comes first.
  for (const clip of [...clips].sort((a, b) => Number(endedByPosters(b, fps)) - Number(endedByPosters(a, fps)))) {
    const ours = endedByPosters(clip, fps)
    if (!clip.postersEnd || locked.has(clip.trackId) || !(ours || all)) continue
    const { postersEnd: { was, fade, rest = [] }, fadeOut, ...bare } = clip
    const next = Math.min(...clips.flatMap((c) => (c.trackId === clip.trackId && c.id !== clip.id && c.start >= clipEnd(clip) - 1 ? [c.start] : [])))
    const long: Frames = ours ? Math.max(clip.duration, Math.round((was * fps - clip.inPoint) / clipSpeed(clip))) : clip.duration
    const end = clip.start + long
    const pieces = rest.filter((piece) => files.has(piece.assetId) && !clips.some((c) => c.id === piece.id)).map((piece) => ({ ...piece, trackId: clip.trackId, start: end + piece.start }))
    if (end > next || pieces.some((piece) => clipEnd(piece) > next)) {
      const duration = Math.max(clip.duration, Math.min(long, next - clip.start))
      if (duration > clip.duration) clips = clips.map((c) => (c === clip ? { ...clip, duration, postersEnd: { ...clip.postersEnd!, at: stopsAt({ ...clip, duration }, fps) } } : c))
      continue
    }
    const fades = ours && !fadedByHand(clip, fps) ? fade && secondsToFrames(fade, fps) : fadeOut
    clips = [...clips.map((c) => (c === clip ? { ...bare, duration: long, ...(fades ? { fadeOut: fades } : {}) } : c)), ...pieces]
  }
  return clips === project.clips ? project : { ...project, clips }
}
