import { clipSpeed } from '../render/speed'
import { clipsHeard } from '../render/audibility'
import { cameWithPicture, songClipIds } from '../edit/song'
import { freshId } from '../edit/recipes'
import { clipEnd, framesToSeconds, type Clip, type Frames, type Project } from '../timeline'
import { wordsHeard } from './heard'
import { heardFor, LACKS_SECONDS, overBefore, playedAgain, type SongAgain } from './songAgain'
import { endedByPosters, fadedByHand, fadeGiven, isAgain, songsWhole, stopsAt } from './songWhole'
import { namedSong, songsFor, voicesOf } from './sounds'
import { LAST_HOLDS } from './times'

/**
 * A song that goes on after the last poster is ended with it, faded as the
 * Director fades it: a song of three minutes under twenty seconds of posters
 * was a film of three minutes, black but for its beginning. Only one that
 * somebody has said is a song (`namedSong`): a talk of forty seconds that was
 * taken for one lost thirty of them. It gets its end back when there is
 * something after the posters and when they go (songWhole.ts). And one that is
 * over before them is played again until they are (songAgain.ts).
 */

export const SONG_ENDS = 'The song ends with them.'
export const SONG_ENDS_LATER = 'The song ends after your last word.'
export const SONG_REPEATS = 'The song repeats to the end.'

/** It plays to the end of its file, with no fade: nobody chose where it ends. */
function endsByItself(project: Project, clip: Clip): boolean {
  const file = project.assets.find((a) => a.id === clip.assetId)
  // Another frame rate rounds the file and the clip each by itself.
  return !clip.directorTrim && !clip.fadeOut && !!file && clip.inPoint + clip.duration * clipSpeed(clip) >= file.durationFrames - 3
}

/** The pieces of the song that follow one another round this frame: two with a second and more between them are not one. */
function runOver(project: Project, end: Frames): Clip[] {
  const { fps } = project.settings
  const runs: Clip[][] = []
  for (const c of songsFor(project)) {
    const run = runs[runs.length - 1] ?? []
    if (!namedSong(project, c)) runs.push([])
    else if (run.length > 0 && c.start - clipEnd(run[run.length - 1]) < fps) run.push(c)
    else runs.push([c])
  }
  // One that hardly begins before that end is for what comes then.
  return runs.find((run) => run.length > 0 && run[0].start <= end - fps && clipEnd(run[run.length - 1]) > end + fps / 2) ?? []
}

/** Where the last word is said by somebody who still speaks after this frame, and a moment more; what nobody has read is spoken to its end. */
function talkEnds(project: Project, end: Frames, song: ReadonlySet<string>): Frames {
  const { fps } = project.settings
  const audio = new Set(project.tracks.flatMap((t) => (t.kind === 'audio' ? [t.id] : [])))
  const voices = new Set(voicesOf(project).map((c) => c.id))
  let last = 0
  for (const c of clipsHeard(project)) {
    if (!audio.has(c.trackId) || song.has(c.id) || cameWithPicture(c) || clipEnd(c) <= end) continue
    if (!project.transcripts[c.assetId]) last = voices.has(c.id) ? Math.max(last, clipEnd(c)) : last
    else for (const word of wordsHeard([c], project.transcripts, fps, project.talk?.pauses)) last = Math.max(last, word.to)
  }
  return last > end ? last + Math.round(LAST_HOLDS * fps) : end
}

export interface SongEnded {
  project: Project
  /** What became of the song, in words. */
  said: string | null
  /** The song by itself is over before the posters are, or before the last word. */
  lacks?: true
}

/** The very same project where that is what these clips are. */
const withClips = (project: Project, clips: Clip[]): Project => (clips.length === project.clips.length && clips.every((c, i) => c === project.clips[i]) ? project : { ...project, clips })

/** The song under the posters played again until they end, `from` the first of them on; null where it is long enough, or is not to be. */
function repeated(project: Project, whole: Project, { from, to }: { from: Frames; to: Frames }, again: SongAgain): SongEnded | null {
  const { fps } = project.settings
  const song = whole.clips.find((c) => c.id === again.clip)
  if (!song) return null
  const over = song.start + heardFor(again)
  const parts = songClipIds(whole, song.id).all
  const end = talkEnds(whole, to, parts)
  if (over >= end - LACKS_SECONDS * fps || overBefore(over, from, fps) || song.start >= to) return null
  if (again.once) return { project: withClips(project, whole.clips), said: null, lacks: true }
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  const own = whole.clips.filter((c) => parts.has(c.id))
  // Of a song that was split the original is muted: with something in its way it stays as it is, and its halves are played again.
  const made = own.map((c) => (locked.has(c.trackId) ? null : playedAgain(project, whole, c, again, end, () => freshId('song'))) ?? (c.muted ? [c] : null))
  if (made.includes(null)) return null
  const first = new Map(own.map((c, i) => [c.id, made[i]![0]]))
  // In the order they stand in now, or one that stays would look like a change.
  const laid = new Set(made.flatMap((all) => all!.slice(1)))
  const stay = project.clips.filter((c) => laid.has(c))
  const clips = stay.length === laid.size && whole.clips.length + laid.size === project.clips.length
    ? project.clips.map((c) => first.get(c.id) ?? c)
    : [...whole.clips.map((c) => first.get(c.id) ?? c), ...laid]
  return { project: withClips(project, clips), said: SONG_REPEATS, lacks: true }
}

/** `posters`: where they begin and end, or null where they end no song. `again`: how it would be played again. */
export function songEnded(project: Project, posters: { from: Frames; to: Frames } | null, again: SongAgain | null = null): SongEnded {
  const { fps } = project.settings
  const whole = songsWhole(project)
  const more = posters && again && repeated(project, whole, posters, again)
  if (more) return more
  const last = posters && posters.to
  const run = last === null ? [] : runOver(whole, last)
  if (run.length === 0) return { project: whole, said: null }
  const parts = new Set(run.flatMap((c) => [...songClipIds(whole, c.id).all]))
  const end = talkEnds(whole, last!, parts)
  if (clipEnd(run[run.length - 1]) <= end + fps / 2) return { project: whole, said: null }
  const before = new Map(project.clips.map((c) => [c.id, c]))
  const kind = new Map(project.tracks.map((t) => [t.id, t.hidden ? 'hidden' : t.kind]))
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  // A picture that is there after them, or a sound that begins there and is not only a picture's: the film goes on.
  const goesOn = whole.clips.some((c) => !c.poster && !parts.has(c.id) && !cameWithPicture(c) && (kind.get(c.trackId) === 'video' ? clipEnd(c) > end + 1 : kind.get(c.trackId) === 'audio' && c.start >= end))

  /** What becomes of each part: another clip, or none. */
  const made = new Map<string, Clip | null>()
  for (const track of new Set(whole.clips.filter((c) => parts.has(c.id)).map((c) => c.trackId))) {
    const own = whole.clips.filter((c) => c.trackId === track && parts.has(c.id)).sort((a, b) => a.start - b.start)
    const final = own[own.length - 1]
    const was = before.get(final.id)
    // One that is not there now waits since an earlier Build, which found its end to be nobody's choice.
    const ours = was === undefined || endedByPosters(was, fps) || endsByItself(whole, final)
    if (goesOn || locked.has(track) || !ours) return { project: whole, said: null }
    const kept = own.filter((c, i) => i === 0 || c.start < end)
    const holds = kept[kept.length - 1]
    const after = own.slice(kept.length)
    // Pieces of it wait already, behind an end that a hand gave it or for want of room: with others beside them there is one place for two, and one of them was lost.
    if (after.length > 0 && [holds, ...after].some((c) => c.postersEnd?.rest?.some(({ id }) => !whole.clips.some((o) => o.id === id)))) return { project: whole, said: null }
    for (const c of after) made.set(c.id, null)
    made.set(holds.id, endedAt(holds, end, after))
  }
  const clips = whole.clips.flatMap((c) => {
    const one = made.get(c.id)
    return one === undefined ? [c] : one ? [one] : []
  })
  return { project: withClips(project, clips), said: end > last! ? SONG_ENDS_LATER : SONG_ENDS }

  /** This piece ended there, with what comes after it kept. */
  function endedAt(piece: Clip, at: Frames, after: readonly Clip[]): Clip {
    const now = before.get(piece.id)
    // One that was played again had its end without a fade.
    const ours = now !== undefined && endedByPosters(now, fps) && !project.clips.some((c) => isAgain(c) && c.trackId === piece.trackId)
    const duration = Math.min(piece.duration, Math.max(1, at - piece.start))
    // It had no room to be whole, and what it was is still written on it.
    const still = after.length === 0 && endedByPosters(piece, fps) ? piece.postersEnd : undefined
    // Cut with S after its end was set, a piece has the mark of the other one.
    const rest = still?.rest ?? after.map(({ postersEnd: _, ...c }) => ({ ...c, start: c.start - clipEnd(piece) }))
    // The very same clip when it ends there already, though another frame rate has rounded it.
    if (ours && Math.abs(now.duration - duration) <= 1 && (now.postersEnd!.rest ?? []).map((c) => c.id).join() === rest.map((c) => c.id).join()) return now
    if (duration === piece.duration && rest.length === 0) return piece
    const { fadeOut, ...bare } = piece
    // A fade that a hand gave that end stays, or none.
    const byHand = ours && fadedByHand(now, fps)
    const fades = byHand ? Math.min(now.fadeOut ?? 0, duration - 1) : duration < piece.duration ? fadeGiven(duration, fps) : (fadeOut ?? 0)
    const cut: Clip = { ...bare, duration, ...(fades > 0 ? { fadeOut: fades } : {}) }
    return { ...cut, postersEnd: { ...(still ?? { was: stopsAt(piece, fps), ...(fadeOut && !byHand ? { fade: framesToSeconds(fadeOut, fps) } : {}), ...(rest.length > 0 ? { rest } : {}) }), at: stopsAt(cut, fps) } }
  }
}
