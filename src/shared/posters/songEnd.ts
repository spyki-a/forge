import { restoreTrim, trimMusic } from '../director/apply'
import { clipSpeed } from '../render/speed'
import { clipEnd, framesToSeconds, type Clip, type Frames, type Project } from '../timeline'
import { songClipIds } from '../edit/song'
import { songFor } from './sounds'

/**
 * A song that goes on after the last poster is ended with it, faded as the
 * Director fades it: a song of three minutes under twenty seconds of posters
 * was a film of three minutes, black but for its beginning. The song knows its
 * own length still (`Clip.directorTrim`), and gets it back when there is
 * something after the posters, when they go, and when no song sets their times.
 */

export const SONG_ENDS = 'The song ends with them.'

/** Ended by the last poster, and not changed by a hand since. */
const oursIn = (clip: Clip, fps: number): boolean =>
  clip.directorTrim?.posters !== undefined && Math.abs(clip.directorTrim.posters - framesToSeconds(clip.duration, fps)) <= 1.01 / fps

/** The clip as the person had it. */
export const asPlaced = (clip: Clip, fps: number): Clip => (oursIn(clip, fps) ? restoreTrim(clip) : clip)

/** The project with every song whole that the posters had ended. */
export function songsWhole(project: Project): Project {
  const { fps } = project.settings
  return project.clips.some((c) => oursIn(c, fps)) ? { ...project, clips: project.clips.map((c) => asPlaced(c, fps)) } : project
}

/** A song that plays to the end of its file, with no fade: nobody chose where it ends. */
function endsByItself(project: Project, clip: Clip): boolean {
  const file = project.assets.find((a) => a.id === clip.assetId)
  // Another frame rate rounds the file and the clip each by itself.
  return !clip.directorTrim && !clip.fadeOut && !!file && clip.inPoint + clip.duration * clipSpeed(clip) >= file.durationFrames - 3
}

/** `end`: where the last poster ends, or null where the posters end no song. */
export function songEnded(project: Project, end: Frames | null): { project: Project; said: string | null } {
  const { fps } = project.settings
  const whole = songsWhole(project)
  const song = end === null ? undefined : songFor(whole)
  // One that hardly begins before that end is for what comes then.
  if (!song || clipEnd(song) <= end! + fps / 2 || song.start > end! - fps) return { project: whole, said: null }
  const { all } = songClipIds(whole, song.id)
  const kind = new Map(project.tracks.map((t) => [t.id, t.hidden ? 'hidden' : t.kind]))
  // A picture that is there after them, or a sound that begins there: the film goes on.
  const goesOn = whole.clips.some((c) => !c.poster && !all.has(c.id) && (kind.get(c.trackId) === 'video' ? clipEnd(c) > end! + 1 : kind.get(c.trackId) === 'audio' && c.start >= end!))
  const parts = whole.clips.filter((c) => all.has(c.id))
  if (goesOn || !parts.every((c) => endsByItself(whole, c))) return { project: whole, said: null }
  const before = new Map(project.clips.map((c) => [c.id, c]))
  const clips = whole.clips.map((c) => {
    if (!all.has(c.id)) return c
    const cut = trimMusic(c, end!, fps)
    const made: Clip = { ...cut, directorTrim: { ...cut.directorTrim!, posters: framesToSeconds(cut.duration, fps) } }
    const was = before.get(c.id)!
    // The very same clip when it ends there already.
    return was.duration === made.duration && oursIn(was, fps) ? was : made
  })
  return { project: { ...project, clips: clips.every((c, i) => c === project.clips[i]) ? project.clips : clips }, said: SONG_ENDS }
}
