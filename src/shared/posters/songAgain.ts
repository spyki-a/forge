import type { MusicAnalysis } from '../automation/cutPlan'
import { clipLevelAt } from '../render/audibility'
import { valueAt } from '../render/keyframes'
import { clipSpeed } from '../render/speed'
import { clipEnd, type Clip, type Frames, type Project } from '../timeline'
import { blocksOf } from './arrange'
import { endedByPosters, fadeGiven, goesOn, isAgain, SONG_AGAIN_RULE, songsWhole, stopsAt } from './songWhole'
import { namedSong, songsFor } from './sounds'

/**
 * A song that is over before the posters are, or before somebody has said
 * their last word, is played again: more clips of the same file behind it on
 * its own track, as Best clips lays its music (bestclips/music.ts), whose
 * overlap is a crossfade in the preview and in the file.
 *
 * WHERE is what the AI helper hears (`loop` beside the beats): from one bar
 * line to another whose sound is like it, never back to a quiet opening. What
 * a phone recorded of a reel ends with the reel's beginning, and that is not
 * the song's any more (`stopsMs`). With no beat known the whole of it is
 * played again, from its first sound on, and the two cross for a second.
 */

const REASON = 'your song again, to the end of the posters'
/** The join is on a beat, and this much of the sound before it is the last time's still: a cut there is heard as a click. */
const CROSSES_SECONDS = 0.1
/** With no beat to join it on. */
const SOFT_SECONDS = 1
/** Less of a song than this is not played over and over. */
const LEAST_SECONDS = 3
/** So little without the song is no hole. */
export const LACKS_SECONDS = 0.25
/** What is as long as this many times is not laid. */
const MOST_TIMES = 400

/** Where a song is left and taken up again. In frames, from the first of the piece of it that is played last. */
export interface SongAgain {
  /** That piece. */
  clip: string
  /** The frame of it at which the next time takes over. */
  leaves: Frames
  /** So many frames of its file earlier it goes on. */
  back: Frames
  /** So long it could be played past that place: the last time it is. */
  rest: Frames
  crosses: Frames
  /** The person wants it once. */
  once?: true
}

/** What is known of the file this piece of a song plays: its beats from `fromMs` on, or null where they cannot be known, and between which seconds of it something is heard. Null itself: not yet. */
export type SongRead = (piece: Clip) => { of: MusicAnalysis | null; fromMs: number; sounds?: { from: number; to: number } } | null

const soundOf = (project: Project, clip: Clip): Clip[] => project.clips.filter((c) => c.trackId === clip.trackId && c.id !== clip.id)

/** The frame of the file from which on it is heard without a break up to this piece. */
function opensAt(project: Project, piece: Clip): Frames {
  const before = project.clips.find((c) => goesOn(c, piece))
  return before ? opensAt(project, before) : piece.inPoint
}

/** One that is over before the first poster comes is not theirs, and is not played again under them. */
export const overBefore = (ends: Frames, from: Frames, fps: number): boolean => ends < from + fps

/** What else is on its track where it would be played again. */
export const standsBehind = (project: Project, piece: Clip, { leaves }: SongAgain): Clip[] => soundOf(project, piece).filter((c) => c.start > piece.start && clipEnd(c) > piece.start + leaves && !isAgain(c))

/** How loud a piece is there, by its line where one is drawn. */
const levelAt = (piece: Clip, frame: Frames): number => clipLevelAt({ ...piece, muted: false }, frame, (keys, at, long) => valueAt(keys, at, long, 1))
/** Its end is a fade that a hand gave it, or a line drawn down to next to nothing there. */
const fadedOut = (piece: Clip): boolean => !!piece.fadeOut || levelAt(piece, piece.duration) <= Math.max(...(piece.keyframes?.volume ?? []).map((key) => key.value)) / 10

/** Of these pieces the last that begins before the posters there are end, or goes on from one that does: another sound that was laid after them is in nobody's way. */
export function lastUnder(project: Project, pieces: readonly Clip[]): Clip | undefined {
  const { fps } = project.settings
  const to = blocksOf(project.clips, fps).at(-1)?.to ?? Infinity
  const under = (i: number): boolean => pieces[i].start < to || (i > 0 && namedSong(project, pieces[i]) && pieces[i].start - clipEnd(pieces[i - 1]) < fps && under(i - 1))
  return pieces.findLast((_, i) => under(i))
}

/** How long a piece is heard: its own sound ends there though the clip goes on. */
export const heardFor = ({ leaves, rest }: SongAgain): Frames => leaves + rest

/**
 * How the song there is would be played again, or null: there is none that
 * somebody has called one, its end is one that a hand gave it, or it is too
 * short. 'unread': its beats are still being found.
 */
export function songAgain(project: Project, read: SongRead): SongAgain | 'unread' | null {
  const { fps } = project.settings
  const whole = songsWhole(project)
  const piece = lastUnder(project, songsFor(whole))
  if (!piece || !namedSong(whole, piece) || fadedOut(piece) || project.tracks.find((t) => t.id === piece.trackId)?.locked) return null
  const now = project.clips.find((c) => c.id === piece.id)
  const laid = project.clips.filter((c) => isAgain(c) && c.trackId === piece.trackId && c.assetId === piece.assetId).sort((a, b) => a.start - b.start)
  // A hand has cut what the posters had ended, and nothing was to come after it.
  if (piece.postersEnd && laid.length === 0) return null
  const once = project.posters?.songOnce ? { once: true as const } : {}
  const speed = clipSpeed(piece)
  const got = read(piece)
  // Its beats are not to be had now, and were when these were laid: they are right as they stand.
  if (!got?.of && now && laid.length > 0 && endedByPosters(now, fps)) {
    const crosses = clipEnd(now) - laid[0].start
    const back = Math.round(now.inPoint + (laid[0].start - now.start) * speed) - laid[0].inPoint
    const last = laid[laid.length - 1]
    return crosses >= 0 && back > 0 ? { clip: piece.id, leaves: now.duration, back, crosses, rest: Math.max(0, last.duration - crosses - Math.round(back / speed)), ...once } : null
  }
  if (!got) return 'unread'

  const inFile = (seconds: number): number => (seconds * fps - piece.inPoint) / speed
  const opens = Math.max(opensAt(whole, piece) / fps, got.sounds?.from ?? 0)
  const at = (ms: number): number => (ms + got.fromMs) / 1000
  // The place it is left at is in this piece of it, with room to cross: of one that begins after the song is over there is only its own end.
  const after = (piece.inPoint + CROSSES_SECONDS * fps * speed) / fps
  const over = Math.min(got.sounds?.to ?? Infinity, got.of?.stopsMs === undefined ? Infinity : at(got.of.stopsMs))
  const stops = Math.min(stopsAt(piece, fps), over < after && opens * fps < piece.inPoint ? Infinity : Math.max(opens, over))
  if (stops - opens < LEAST_SECONDS * speed) return null
  const join = placeIn(got.of, opens, stops, at, after)
  const soft = join === null
  const crosses = Math.round((soft ? SOFT_SECONDS : CROSSES_SECONDS) * fps)
  const [from, to] = join ?? [opens + (crosses * speed) / fps, stops]
  const leaves = Math.round(inFile(to))
  return {
    clip: piece.id, leaves, back: Math.round((to - from) * fps), rest: Math.max(0, Math.floor(inFile(stops)) - leaves),
    // Its beginning has nothing before it to cross with, and one that was cut in two is crossed with its last piece alone.
    crosses: Math.max(0, Math.min(crosses, leaves, Math.floor((from * fps) / speed))), ...once
  }
}

/** From where to where of the file it is played over and over, in seconds, and that not before `after`. What the helper heard, where the person has kept that much of the song; else the first and last bar line of what they have, and not back to before its loud part where that is long enough. */
function placeIn(of: MusicAnalysis | null, opens: number, stops: number, at: (ms: number) => number, after: number): [from: number, to: number] | null {
  if (!of) return null
  const near = 0.05
  if (of.loop && at(of.loop.fromMs) >= opens - near && at(of.loop.toMs) <= stops + near && at(of.loop.toMs) >= after) return [at(of.loop.fromMs), Math.min(stops, at(of.loop.toMs))]
  const bars = of.downbeats.filter(Number.isFinite).map(at).filter((s) => s >= opens - near && s <= stops + near).sort((a, b) => a - b)
  const last = bars[bars.length - 1]
  // The place it is taken up at is up to a tenth beside its bar line, where the sound is.
  const loud = of.loop && bars.find((s) => s >= at(of.loop!.fromMs) - 0.1)
  const first = loud !== undefined && last - loud >= LEAST_SECONDS ? loud : bars[0]
  return bars.length > 1 && last - first >= LEAST_SECONDS && last >= Math.max(after, opens + (stops - opens) / 2) ? [first, Math.min(stops, last)] : null
}

/** The times after the first, until `end`: where each stands and what it plays. */
export function timesAgain(piece: Clip, { leaves, back, rest, crosses }: SongAgain, end: Frames): Pick<Clip, 'start' | 'duration' | 'inPoint'>[] {
  const speed = clipSpeed(piece)
  const long = Math.max(1, Math.round(back / speed))
  const inPoint = Math.max(0, Math.round(piece.inPoint + (leaves - crosses) * speed) - back)
  const times: Pick<Clip, 'start' | 'duration' | 'inPoint'>[] = []
  for (let at = piece.start + leaves; at < end && times.length < MOST_TIMES; at += long) {
    const start = at - crosses
    const last = at + long + rest >= end
    times.push({ start, inPoint, duration: last ? end - start : long + crosses })
    if (last) break
  }
  return times
}

/** This piece of the song left where it is to be, and the others after it. Null: something of the person's stands there. `was`: how it stands now, which stays the very same where nothing is another. */
export function playedAgain(project: Project, whole: Project, piece: Clip, again: SongAgain, end: Frames, newId: () => string): Clip[] | null {
  const { fps } = project.settings
  if (standsBehind(whole, piece, again).some((c) => c.start < end)) return null
  const now = project.clips.find((c) => c.id === piece.id)
  const laid = project.clips.filter((c) => isAgain(c) && c.trackId === piece.trackId).sort((a, b) => a.start - b.start)
  const times = timesAgain(piece, again, end)
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1.01 * Math.max(1, clipSpeed(piece))
  const same = now?.postersEnd !== undefined && near(now.duration, again.leaves) && laid.length === times.length
    && laid.every((c, i) => c.assetId === piece.assetId && near(c.start, times[i].start) && near(clipEnd(c), times[i].start + times[i].duration) && near(c.inPoint, times[i].inPoint))
  if (same) return [now, ...laid]
  const { fadeOut: _, ...bare } = piece
  const first: Clip = { ...bare, duration: again.leaves }
  // An end that a hand gave it since is what the person had.
  const was = piece.postersEnd && endedByPosters(piece, fps) ? piece.postersEnd.was : stopsAt(piece, fps)
  const { keyframes, fadeIn, postersEnd, directorTrim, transitionIn, ...sound } = bare
  const { volume: __, ...others } = keyframes ?? {}
  // A line that was drawn on it is for the first time: the others go on at the level it is left with.
  const level = levelAt(piece, again.leaves)
  return [
    { ...first, postersEnd: { ...piece.postersEnd, was, at: stopsAt(first, fps) } },
    ...times.map((time, i): Clip => ({
      ...sound, ...(Object.keys(others).length > 0 ? { keyframes: others } : {}), id: newId(), volume: level, ...time,
      ...(i === times.length - 1 ? { fadeOut: fadeGiven(time.duration, fps) } : {}), generatedBy: { rule: SONG_AGAIN_RULE, reason: REASON }
    }))
  ]
}

/**
 * What an edit did to a song, done to its other times: they are one song to
 * the person. Deleted, they go too; moved, louder, muted or with another
 * voice, so are they. One that the edit changed itself stays as it left it.
 */
export function withItsSong(before: Project, after: Project): Project {
  if (before.clips === after.clips || !after.clips.some(isAgain)) return after
  const had = new Map(before.clips.map((c) => [c.id, c]))
  const now = new Map(after.clips.map((c) => [c.id, c]))
  /** The piece that a time was laid behind: the last one before it. */
  const songOf = (p: Project, time: Clip): Clip | undefined => p.clips.filter((s) => s.postersEnd && !isAgain(s) && s.trackId === time.trackId && s.assetId === time.assetId && s.start < time.start).sort((a, b) => b.start - a.start)[0]
  let changed = false
  const clips = after.clips.flatMap((c) => {
    const then = isAgain(c) ? had.get(c.id) : undefined
    const was = then && songOf(before, then)
    if (!then || !was) return [c]
    const song = now.get(was.id)
    if (!song) {
      changed = true
      return []
    }
    if (then !== c || song === was) return [c]
    const by = song.duration === was.duration && song.inPoint === was.inPoint ? song.start - was.start : 0
    if (by === 0 && song.trackId === was.trackId && song.volume === was.volume && song.muted === was.muted && song.voice === was.voice) return [c]
    changed = true
    const { muted: _, voice: __, ...rest } = c
    return [{ ...rest, start: Math.max(0, c.start + by), trackId: song.trackId, volume: was.volume === song.volume ? c.volume : song.volume, ...(song.muted ? { muted: true as const } : {}), ...(song.voice ? { voice: song.voice } : {}) }]
  })
  return changed ? { ...after, clips } : after
}
