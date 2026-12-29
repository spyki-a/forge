import { captionFrameAt, captionPlayedWindowMs } from '../captions/placement'
import { partOf } from '../captions/quiet'
import { cameWithPicture } from '../edit/song'
import { followRipple } from '../graphics/apply'
import { graphicExitKeys } from '../graphics/frame'
import { AFTER_WORD, BEFORE_WORD, LEVELS_A_SECOND, LONG_PAUSE, quietIn, type Quiet } from '../levels'
import { clipsHeard } from '../render/audibility'
import { sourceFrameAt } from '../render/speed'
import { clipEnd, framesToSeconds, type Clip, type Frames, type Project } from '../timeline'
import type { Transcript } from '../transcript'
import { LOCKED, postersLocked } from './build'
import { FIRST_LOOK } from './looks'
import { fadeGiven } from './songWhole'
import { talkClips, talkFiles, talkHeard } from './talk'
import type { Said } from './types'

/**
 * The long pauses of a talk, and the project without them. Where somebody is
 * quiet is told by the sound of the file (levels.ts); how long that is heard,
 * by the clips as they stand on the timeline.
 */

/** What of a pause goes, in frames of the timeline: about a third of a second of it is left, most of that before the next word. */
export interface Goes {
  from: Frames
  to: Frames
}

export const TALK_LOCKED = 'The video or its sound is on a locked track. Unlock it first.'

const read = new WeakMap<Uint8Array, { words: Transcript['words'] | undefined; quiet: Quiet[] | null }>()
function quietOf(levels: Uint8Array, words: Transcript['words'] | undefined): Quiet[] | null {
  const had = read.get(levels)
  if (had && had.words === words) return had.quiet
  const found = quietIn(levels, words ?? [])
  // Where the sound of a file is over and its picture is not, nobody speaks either.
  const [ends, last] = [levels.length / LEVELS_A_SECOND, found?.at(-1)]
  const quiet = found && ends > 0 ? [...found.filter((q) => q.to < ends), { from: last && last.to >= ends ? last.from : ends, to: Infinity }] : found
  read.set(levels, { words, quiet })
  return quiet
}

/** The files that play the talk, each with the one of its picture and where in that it begins, in seconds: a half that was split from it is as loud where it is. */
function playing(project: Project): ReadonlyMap<string, { of: string; from: number }> {
  const files = talkFiles(project)
  return new Map(project.assets.flatMap((a): [string, { of: string; from: number }][] => (files.has(a.id) ? [[a.id, { of: a.id, from: 0 }]] : a.half && files.has(a.half.of) ? [[a.id, { of: a.half.of, from: a.half.fromMs / 1000 }]] : [])))
}
/** The clips of these files that a cut goes through: the talk, its sound where that was lifted onto a track, and a second picture of it above. */
const goesThrough = (project: Project, files = playing(project)): Clip[] => project.clips.filter((c) => files.has(c.assetId) && !c.hold && !c.poster)

/** The files whose sound says where the pauses are. */
export function filesToHear(project: Project): string[] {
  const files = playing(project)
  return [...new Set(goesThrough(project, files).map((c) => files.get(c.assetId)!.of))]
}
/** Why the pauses cannot be cut, or null. Cut halfway the lips would not go with the voice any more, or the posters not with either. */
export function pausesLocked(project: Project): string | null {
  const locked = new Set(project.tracks.flatMap((t) => (t.locked ? [t.id] : [])))
  return goesThrough(project).some((c) => locked.has(c.trackId)) ? TALK_LOCKED : project.clips.some((c) => c.poster?.talk) && postersLocked(project) ? LOCKED : null
}

export interface TalkPauses {
  /** In their order; none where nothing of the talk is heard. */
  goes: readonly Goes[]
  /** The room of one of the files is as loud as its voice: there it is not known where nobody speaks. */
  loud: boolean
}

/** The long pauses of the talk as it stands now. `levels`: of each of its files that has been listened to. */
export function pausesOf(project: Project, levels: ReadonlyMap<string, Uint8Array>): TalkPauses {
  const { fps } = project.settings
  const files = playing(project)
  const talk = talkClips(project)
  const quiet = new Map(filesToHear(project).map((id) => [id, quietOf(levels.get(id) ?? new Uint8Array(), project.transcripts[id]?.words)]))
  const loud = [...quiet.values()].includes(null)
  if (talk.length === 0 || !talkHeard(project)) return { goes: [], loud: false }

  const heard = new Set(clipsHeard(project).map((c) => c.id))
  const sounds = goesThrough(project, files).filter((c) => heard.has(c.id))
  /** Of each frame: 0 nothing of the talk, 1 somebody is seen and quiet, 2 not. */
  const at = new Uint8Array(Math.max(...[...talk, ...sounds].map(clipEnd)))
  for (const c of [...talk, ...sounds]) at.fill(2, c.start, clipEnd(c))
  // A stretch that was muted, or that runs on a ramp and has no sound, is no pause.
  const seen = new Uint8Array(at.length)
  for (const c of talk) seen.fill(1, c.start, clipEnd(c))
  for (const c of sounds) for (let i = c.start; i < clipEnd(c); i++) if (seen[i] === 1) at[i] = 1
  // A sound that was moved against its picture has its pauses elsewhere: only where all of it is quiet is one.
  for (const c of new Set([...talk, ...sounds])) {
    const { of, from } = files.get(c.assetId)!
    const plays = captionPlayedWindowMs(c, fps)
    let spoken = c.start
    for (const q of (quiet.get(of) ?? []).filter((one) => (one.to - from) * 1000 > plays.startMs && (one.from - from) * 1000 < plays.endMs)) {
      // A frame in which a word begins is not quiet.
      const [a, b] = [q.from, q.to - 1 / fps + 1e-6].map((s) => captionFrameAt(c, (s - from) * 1000, fps)!)
      if (b <= a) continue
      at.fill(2, spoken, a)
      spoken = b
    }
    at.fill(2, spoken, clipEnd(c))
    // What fades or comes in over another is as somebody made it.
    at.fill(2, c.start, Math.min(clipEnd(c), c.start + Math.max(c.fadeIn ?? 0, c.transitionIn?.durationFrames ?? 0)))
    at.fill(2, Math.max(c.start, clipEnd(c) - (c.fadeOut ?? 0)), clipEnd(c))
  }
  for (const [i, c] of talk.entries()) for (const next of talk.slice(i + 1)) if (next.start < clipEnd(c)) at.fill(2, next.start, clipEnd(c))

  const [after, before] = [AFTER_WORD, BEFORE_WORD].map((s) => Math.ceil(s * fps - 1e-6))
  const goes: Goes[] = []
  for (let from = 0; from < at.length; ) {
    let to = from + 1
    while (to < at.length && at[to] === at[from]) to++
    // Its ends are frames, each rounded by itself.
    if (at[from] === 1 && to - from >= LONG_PAUSE * fps - 1) {
      // Where nothing of the talk is beside it, at its start and at its end, all that is left of it is by the voice. A clip in which nobody speaks at all is no pause.
      const [begins, ends] = [at[from - 1] !== 2, at[to] !== 2]
      if (!(begins && ends)) goes.push({ from: begins ? from : from + (ends ? after + before : after), to: ends ? to : to - (begins ? after + before : before) })
    }
    from = to
  }
  return { goes: goes.filter((g) => !stands(project, files, g)), loud }
}

/** What somebody laid into a pause is there for that pause: a sticker, a title, a cut from one picture to another. */
function stands(project: Project, files: ReturnType<typeof playing>, { from, to }: Goes): boolean {
  const { fps } = project.settings
  const video = new Set(project.tracks.flatMap((t) => (t.kind === 'video' ? [t.id] : [])))
  const within = (a: Frames, b: Frames): boolean => a < to && b > from
  return project.clips.some((c) => {
    if (!video.has(c.trackId) || c.poster?.talk || (files.has(c.assetId) && !c.hold) || !within(c.start, clipEnd(c))) return false
    const left = c.duration - (Math.min(to, clipEnd(c)) - Math.max(from, c.start))
    return left < Math.min(c.duration, fps / 2) || within(c.start, c.start + (c.transitionIn?.durationFrames ?? 0))
  })
}

/** Where a moment of the timeline is without these. */
export function goneBefore(goes: readonly Goes[], at: number): number {
  return at - goes.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(at, to) - from), 0)
}

/** Where the press cut a file, all its presses together and in order. */
function cutOut(had: readonly Said[], more: readonly Said[]): Said[] {
  const out: Said[] = []
  for (const one of [...had, ...more].sort((a, b) => (a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : a.from - b.from))) {
    const last = out[out.length - 1]
    if (last?.asset === one.asset && one.from <= last.to) out[out.length - 1] = { ...last, to: Math.max(last.to, one.to) }
    else out.push(one)
  }
  return out
}

export interface WithoutPauses {
  project: Project
  /** What stayed where it was while the words under it went: a sound of the person's own, or something on a locked track. */
  stayed: number
}

/**
 * The project without these pauses. The talk is cut as S cuts, and the holes
 * are closed along every picture track: what lies over the talk begins and
 * ends with the words it began and ended with. A sound of the person's own is
 * not cut and does not move, and ends with the picture where it did, or it
 * would play on over black. The posters of the talk stay for `talkFollows`,
 * unless `all` goes.
 */
export function withoutPauses(project: Project, goes: readonly Goes[], all = false): WithoutPauses {
  if (goes.length === 0) return { project, stayed: 0 }
  const { fps } = project.settings
  const at = (frame: number): number => goneBefore(goes, frame)
  const tracks = new Map(project.tracks.map((t) => [t.id, t]))
  const own = new Set(goesThrough(project).map((c) => c.id))
  const said = new Set(talkClips(project).map((c) => c.id))
  const heard = new Set(clipsHeard(project).map((c) => c.id))
  const taken = new Set(project.clips.map((c) => c.id))
  const idFor = (id: string): string => {
    let n = 1
    while (taken.has(`${id}-p${n}`)) n++
    const made = `${id}-p${n}`
    for (const ids of [taken, own]) ids.add(made)
    return made
  }
  let stayed = 0
  /** What of the talk's files goes, for its words (captions/quiet.ts). */
  const out: Said[] = []

  const cut = (c: Clip): Clip[] => {
    const edges = goes.filter((g) => g.from < clipEnd(c) && g.to > c.start)
    if (said.has(c.id)) for (const g of edges) {
      const [from, to] = [Math.max(g.from, c.start), Math.min(g.to, clipEnd(c))].map((frame) => framesToSeconds(sourceFrameAt(c, frame), fps) * 1000)
      out.push({ asset: c.assetId, from: Math.floor(from), to: Math.ceil(to) })
    }
    const parts = [...edges, { from: clipEnd(c), to: clipEnd(c) }].flatMap((g, i) => {
      const from = i === 0 ? c.start : edges[i - 1].to
      const part = g.from > from ? partOf(c, from, g.from) : null
      return part ? [{ ...part, start: at(from) }] : []
    })
    return parts.map((part, i) => ({ ...part, id: i === 0 ? c.id : idFor(c.id) }))
  }
  const moved = (c: Clip): Clip => {
    const [start, end] = [at(c.start), at(clipEnd(c))]
    if (start === c.start && end - start === c.duration) return c
    const next: Clip = { ...c, start, duration: Math.max(1, end - start) }
    if (!c.graphic || next.duration === c.duration) return next
    // What comes in it word by word comes with those words.
    const beats = c.graphic.beats.map((beat) => (at(c.start + beat * fps) - start) / fps)
    return { ...next, graphic: { ...c.graphic, seconds: next.duration / fps, beats, version: c.graphic.version + 1 }, keyframes: { ...c.keyframes, ...graphicExitKeys(next.duration, fps) } }
  }

  const pictures = project.clips.flatMap((c): Clip[] => {
    if (c.poster?.talk) return [all ? moved(c) : c]
    if (own.has(c.id)) return cut(c)
    const track = tracks.get(c.trackId)
    if (track?.kind !== 'video') return [c]
    if (!track.locked) return [moved(c)]
    if (moved(c) !== c) stayed++
    return [c]
  })
  const [was, is] = [project.clips, pictures].map((clips) => Math.max(0, ...clips.flatMap((c) => (tracks.get(c.trackId)?.kind === 'video' && !c.poster?.talk ? [clipEnd(c)] : []))))
  const clips = pictures.map((c) => {
    const track = tracks.get(c.trackId)
    if (track?.kind !== 'audio' || own.has(c.id) || cameWithPicture(c)) return c
    const went = at(c.start) !== c.start && heard.has(c.id)
    // As far over the end as it was, which mostly is not at all.
    const end = Math.max(is, clipEnd(c) - Math.max(0, was - is))
    if (clipEnd(c) <= end || track.locked) return (went && stayed++, c)
    // One that would only begin after the picture goes with it.
    const late = Math.max(0, Math.min(at(c.start), end - c.duration))
    if (c.start >= is) return pictures.some((o) => o !== c && o.trackId === c.trackId && o.start < late + c.duration && clipEnd(o) > late) ? (stayed++, c) : { ...c, start: late }
    if (went) stayed++
    const duration = end - c.start
    return { ...c, duration, ...(c.fadeOut ? {} : { fadeOut: fadeGiven(duration, fps) }) }
  })
  const next = followRipple(project, { ...project, clips, talk: { look: project.posters?.look ?? FIRST_LOOK, lines: [], ...project.talk, pauses: cutOut(project.talk?.pauses ?? [], out) } })
  // A tick of a graphic goes with its beat, which a pause under the graphic may bring nearer to its start.
  const graphics = new Map(project.clips.flatMap((c) => (c.graphic ? [[c.id, c.start]] : [])))
  const inside = new Map(project.clips.flatMap((c) => (c.forGraphic !== undefined && c.start > (graphics.get(c.forGraphic) ?? Infinity) ? [[c.id, at(c.start)]] : [])))
  return { project: inside.size === 0 ? next : { ...next, clips: next.clips.map((c) => ({ ...c, start: inside.get(c.id) ?? c.start })) }, stayed }
}
