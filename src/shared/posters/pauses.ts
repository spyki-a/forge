import { captionFrameAt, captionPlayedWindowMs } from '../captions/placement'
import { partOf } from '../captions/quiet'
import { joined } from '../edit/joined'
import { cameWithPicture } from '../edit/song'
import { followRipple } from '../graphics/apply'
import { graphicExitKeys } from '../graphics/frame'
import { AFTER_WORD, BEFORE_WORD, LEVELS_A_SECOND, LONG_PAUSE, quietIn, sameMoment, TOO_SHORT, type Quiet } from '../levels'
import { clipsHeard } from '../render/audibility'
import { clipRamp, clipSpeed, sourceFrameAt } from '../render/speed'
import { clipEnd, framesToSeconds, type Clip, type Frames, type Project } from '../timeline'
import type { Transcript } from '../transcript'
import { LOCKED, postersLocked } from './build'
import { FIRST_LOOK } from './looks'
import { fadeGiven } from './songWhole'
import { talkClips, talkFiles, talkHeard, talkWords } from './talk'
import type { Said } from './types'
import { endsSentence } from './words'

/**
 * The long pauses of a talk, and the project without them. Where somebody is
 * quiet is told by the sound of the file (levels.ts); how long that is heard,
 * by the clips as they stand on the timeline.
 */

/** What of a pause goes, in frames of the timeline: about a third of a second of it is left, and over half a one where a sentence ended. */
export interface Goes {
  from: Frames
  to: Frames
}

export const TALK_LOCKED = 'The video or its sound is on a locked track. Unlock it first.'
export const SECOND_LOCKED = 'Another recording of this talk is on a locked track. Unlock it first.'
export const SECOND_RAMP = 'Another recording of this talk speeds up or slows down, so the pauses cannot be cut. Give it one speed first.'

/** What is left after a word that ends a sentence, in seconds: the end of a thought is a longer rest than a hesitation. All of the difference is here, for a poster ends a moment before the next word, and in a longer rest before that it hid it from the captions. */
const AFTER_SENTENCE = 0.35
/** Fewer seconds than this are not worth a jump in the picture. */
const WORTH = 0.3

const read = new WeakMap<Uint8Array, { words: Transcript['words'] | undefined; later: number; quiet: Quiet[] | null }>()
/** Where a file is quiet. `later`: so many seconds later than in the words' own file each of them is said in it. */
function quietOf(levels: Uint8Array, words: Transcript['words'] | undefined, later = 0): Quiet[] | null {
  const had = read.get(levels)
  if (had && had.words === words && had.later === later) return had.quiet
  const found = quietIn(levels, later === 0 ? (words ?? []) : (words ?? []).map((w) => ({ ...w, startMs: w.startMs + later * 1000, endMs: w.endMs + later * 1000 })))
  // Where the sound of a file is over and its picture is not, nobody speaks either.
  const [ends, last] = [levels.length / LEVELS_A_SECOND, found?.at(-1)]
  const quiet = found && ends > 0 ? [...found.filter((q) => q.to < ends), { from: last && last.to >= ends ? last.from : ends, to: Infinity }] : found
  read.set(levels, { words, later, quiet })
  return quiet
}

/** The files that play the talk, each with the one of its picture and where in that it begins, in seconds: a half that was split from it is as loud where it is. */
function playing(project: Project): ReadonlyMap<string, { of: string; from: number }> {
  const files = talkFiles(project)
  return new Map(project.assets.flatMap((a): [string, { of: string; from: number }][] => (files.has(a.id) ? [[a.id, { of: a.id, from: 0 }]] : a.half && files.has(a.half.of) ? [[a.id, { of: a.half.of, from: a.half.fromMs / 1000 }]] : [])))
}
/** The clips of these files that a cut goes through: the talk, its sound where that was lifted onto a track, and a second picture of it above. */
const goesThrough = (project: Project, files = playing(project)): Clip[] => project.clips.filter((c) => files.has(c.assetId) && !c.hold && !c.poster)

/** What lies beside the talk and may be another recording of it: a recorder's sound, a second camera, heard or not. A ding is too short to tell, and a still has no lips. */
function beside(project: Project, files: ReturnType<typeof playing>): { clip: Clip; of: string; from: number }[] {
  const [talk, assets] = [talkClips(project), new Map(project.assets.map((a) => [a.id, a]))]
  return project.clips.flatMap((clip) => {
    const asset = assets.get(clip.assetId)
    if (!asset?.hasAudio || asset.kind === 'image' || asset.library || asset.cutout || asset.durationFrames < TOO_SHORT * project.settings.fps) return []
    if (files.has(asset.id) || clip.hold || clip.poster || cameWithPicture(clip) || !talk.some((t) => t.start < clipEnd(clip) && clipEnd(t) > clip.start)) return []
    return [{ clip, ...(asset.half && assets.has(asset.half.of) ? { of: asset.half.of, from: asset.half.fromMs / 1000 } : { of: asset.id, from: 0 }) }]
  })
}

/** The files whose sound says where the pauses are, and then those that may hold the same talk once more. */
export function filesToHear(project: Project): { talk: string[]; beside: string[] } {
  const files = playing(project)
  const talk = new Set(goesThrough(project, files).map((c) => files.get(c.assetId)!.of))
  return { talk: [...talk], beside: [...new Set(beside(project, files).map((b) => b.of))].filter((id) => !talk.has(id)) }
}
/** Why the pauses cannot be cut, or null. Cut halfway the lips would not go with the voice any more, or the posters not with either. */
export function pausesLocked(project: Project): string | null {
  const locked = new Set(project.tracks.flatMap((t) => (t.locked ? [t.id] : [])))
  return goesThrough(project).some((c) => locked.has(c.trackId)) ? TALK_LOCKED : project.clips.some((c) => c.poster?.talk) && postersLocked(project) ? LOCKED : null
}

/** The other recordings of the talk. */
interface Seconds {
  /** Those that go with it, clip by clip, each with where in its file it is quiet. */
  along: ReadonlyMap<string, { quiet: Quiet[] | null; from: number }>
  /** What may be one and cannot be heard, or is one and goes with the talk only here and there. */
  unsure: ReadonlySet<string>
  /** One that goes with it where it begins, and then at another speed. */
  ramped: readonly Clip[]
}
function secondsOf(project: Project, files: ReturnType<typeof playing>, levels: ReadonlyMap<string, Uint8Array>): Seconds {
  const { fps } = project.settings
  const talk = talkClips(project)
  const along = new Map<string, { quiet: Quiet[] | null; from: number }>()
  const [unsure, ramped] = [new Set<string>(), [] as Clip[]]
  for (const { clip, of, from } of beside(project, files)) {
    const own = levels.get(of)
    if (!own) {
      unsure.add(clip.id)
      continue
    }
    let [shared, inStep] = [0, 0]
    let goes: { later: number; words: Transcript['words'] | undefined } | null = null
    for (const t of talk) {
      const [a, b, theirs] = [Math.max(clip.start, t.start), Math.min(clipEnd(clip), clipEnd(t)), levels.get(t.assetId)]
      if (b <= a || !theirs) continue
      shared += b - a
      const later = sameMoment(theirs, own, framesToSeconds(sourceFrameAt(clip, a) - sourceFrameAt(t, a), fps) + from)
      if (later === null) continue
      if (clipRamp(clip)) ramped.push(clip)
      else if (!clipRamp(t) && Math.abs(clipSpeed(clip) - clipSpeed(t)) < 1e-3) [inStep, goes] = [inStep + b - a, { later, words: project.transcripts[t.assetId]?.words }]
    }
    if (goes && inStep * 2 >= shared) along.set(clip.id, { quiet: quietOf(own, goes.words, goes.later), from })
    else if (goes) unsure.add(clip.id)
  }
  return { along, unsure, ramped }
}

export interface TalkPauses {
  /** In their order; none where nothing of the talk is heard. */
  goes: readonly Goes[]
  /** The room of one of the files is as loud as its voice: there it is not known where nobody speaks. */
  loud: boolean
  /** The clips of another recording of the talk, which are cut with it. */
  along?: ReadonlySet<string>
  /** Those that may be one. */
  unsure?: ReadonlySet<string>
  /** Why another recording cannot be cut, and so nothing is. */
  stuck?: string
}

/** The long pauses of the talk as it stands now. `levels`: of each of its files that has been listened to, and of what lies beside it. */
export function pausesOf(project: Project, levels: ReadonlyMap<string, Uint8Array>): TalkPauses {
  const { fps } = project.settings
  const files = playing(project)
  const talk = talkClips(project)
  const own = goesThrough(project, files)
  const quiet = new Map([...new Set(own.map((c) => files.get(c.assetId)!.of))].map((id) => [id, quietOf(levels.get(id) ?? new Uint8Array(), project.transcripts[id]?.words)]))
  if (talk.length === 0 || !talkHeard(project)) return { goes: [], loud: false }

  const heard = new Set(clipsHeard(project).map((c) => c.id))
  const { along, unsure, ramped } = secondsOf(project, files, levels)
  const quietIn = (c: Clip): { quiet: Quiet[] | null; from: number } => along.get(c.id) ?? { quiet: quiet.get(files.get(c.assetId)!.of) ?? null, from: files.get(c.assetId)!.from }
  const sounds = [...own, ...project.clips.filter((c) => along.has(c.id))].filter((c) => heard.has(c.id))
  const loud = [...quiet.values()].includes(null) || sounds.some((c) => quietIn(c).quiet === null)
  /** Of each frame: 0 nothing of the talk, 1 somebody is seen and quiet, 2 not. */
  const at = new Uint8Array(Math.max(...[...talk, ...sounds].map(clipEnd)))
  for (const c of [...talk, ...sounds]) at.fill(2, c.start, clipEnd(c))
  // A stretch that was muted, or that runs on a ramp and has no sound, is no pause.
  const seen = new Uint8Array(at.length)
  for (const c of talk) seen.fill(1, c.start, clipEnd(c))
  for (const c of sounds) for (let i = c.start; i < clipEnd(c); i++) if (seen[i] === 1) at[i] = 1
  // A sound that was moved against its picture has its pauses elsewhere: only where all of it is quiet is one.
  for (const c of new Set([...talk, ...sounds])) {
    const { quiet: stretches, from } = quietIn(c)
    const plays = captionPlayedWindowMs(c, fps)
    let spoken = c.start
    for (const q of (stretches ?? []).filter((one) => (one.to - from) * 1000 > plays.startMs && (one.from - from) * 1000 < plays.endMs)) {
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

  const frames = (seconds: number): Frames => Math.ceil(seconds * fps - 1e-6)
  const words = talkWords(project)
  /** Whether the last word before this pause ends a sentence. Cut by hand in the pause it lasts into, that word is heard behind the cut: it was said where it begins in its file. */
  const endsThought = (from: Frames, to: Frames): boolean => {
    const under = talk.find((c) => c.start <= from && clipEnd(c) > from)
    const ms = under ? framesToSeconds(sourceFrameAt(under, from), fps) * 1000 : 0
    const i = words.findLastIndex((w) => w.at < from || (w.at < to && w.asset === under?.assetId && w.fromMs < ms))
    return i >= 0 && endsSentence(words[i].text, words[i + 1]?.text, i === 0)
  }
  const goes: Goes[] = []
  for (let from = 0; from < at.length; ) {
    let to = from + 1
    while (to < at.length && at[to] === at[from]) to++
    // Its ends are frames, each rounded by itself.
    if (at[from] === 1 && to - from >= LONG_PAUSE * fps - 1) {
      // Where nothing of the talk is beside it, at its start and at its end, all that is left of it is by the voice. A clip in which nobody speaks at all is no pause.
      const [begins, ends] = [at[from - 1] !== 2, at[to] !== 2]
      const [after, before] = [!begins && !ends && endsThought(from, to) ? AFTER_SENTENCE : AFTER_WORD, BEFORE_WORD].map(frames)
      const go = { from: begins ? from : from + (ends ? after + before : after), to: ends ? to : to - (begins ? after + before : before) }
      if (!(begins && ends) && go.to - go.from >= WORTH * fps) goes.push(go)
    }
    from = to
  }
  const left = goes.filter((g) => !stands(project, files, g))
  const cuts = (c: Clip): boolean => left.some((g) => g.from < clipEnd(c) && g.to > c.start)
  const locked = new Set(project.tracks.flatMap((t) => (t.locked ? [t.id] : [])))
  const stuck = project.clips.some((c) => along.has(c.id) && locked.has(c.trackId) && clipEnd(c) > (left[0]?.from ?? Infinity)) ? SECOND_LOCKED : ramped.some(cuts) ? SECOND_RAMP : undefined
  return { goes: left, loud, ...(along.size > 0 ? { along: new Set(along.keys()) } : {}), ...(unsure.size > 0 ? { unsure } : {}), ...(stuck ? { stuck } : {}) }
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

/** What a clip that begins and ends with other words animates: the drawing in stays at its beginning and the drawing out at its end, and what is between them goes with its words. */
function animated(c: Clip, duration: Frames, at: (frame: Frames) => Frames, fps: number): Pick<Clip, 'keyframes' | 'path'> {
  const [first, ends] = [at(c.start), c.duration - duration]
  const drawnOut = (frame: Frames): boolean => frame >= c.duration / 2 && c.duration - frame <= fps
  const to = <T extends { frame: Frames }>(keys: readonly T[]): T[] => {
    const out = keys.find((k) => drawnOut(k.frame))?.frame
    const most = out === undefined ? Infinity : Math.max(0, out - ends)
    return keys.map((k) => ({ ...k, frame: out !== undefined && k.frame >= out ? Math.max(0, k.frame - ends) : Math.min(most, k.frame <= fps ? k.frame : at(c.start + k.frame) - first) }))
  }
  return {
    ...(c.keyframes ? { keyframes: Object.fromEntries(Object.entries(c.keyframes).map(([what, keys]) => [what, keys && to(keys)])) as Clip['keyframes'] } : {}),
    ...(c.path ? { path: to(c.path) } : {})
  }
}

export interface WithoutPauses {
  project: Project
  /** What stayed where it was while the words under it went: a sound of the person's own, or something on a locked track. */
  stayed: number
  /** A sound on a locked track is there after the picture has ended, and was not. */
  playsOn: boolean
}

/**
 * The project without these pauses. The talk is cut as S cuts, with every other
 * recording of it, and the holes are closed along every picture track: what
 * lies over the talk begins and ends with the words it began and ended with. A
 * sound of the person's own is not cut (`soundsAfter`). The posters of the talk
 * stay for `talkFollows`, unless `all` goes.
 */
export function withoutPauses(project: Project, { goes, along = new Set(), unsure = new Set() }: Pick<TalkPauses, 'goes' | 'along' | 'unsure'>, all = false): WithoutPauses {
  if (goes.length === 0) return { project, stayed: 0, playsOn: false }
  const { fps } = project.settings
  const at = (frame: number): number => goneBefore(goes, frame)
  const tracks = new Map(project.tracks.map((t) => [t.id, t]))
  const own = new Set([...goesThrough(project).map((c) => c.id), ...along])
  const said = new Set(talkClips(project).map((c) => c.id))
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
    if (next.duration === c.duration) return next
    Object.assign(next, animated(c, next.duration, at, fps))
    if (!c.graphic) return next
    // What comes in it word by word comes with those words.
    const beats = c.graphic.beats.map((beat) => (at(c.start + beat * fps) - start) / fps)
    return { ...next, graphic: { ...c.graphic, seconds: next.duration / fps, beats, version: c.graphic.version + 1 }, keyframes: { ...next.keyframes, ...graphicExitKeys(next.duration, fps) } }
  }

  const under = (c: Clip): boolean => goes.some((g) => g.from < clipEnd(c) && g.to > c.start)
  const pictures = project.clips.flatMap((c): Clip[] => {
    if (c.poster?.talk) return [all ? moved(c) : c]
    if (own.has(c.id)) return cut(c)
    const track = tracks.get(c.trackId)
    if (track?.kind !== 'video') return [c]
    if ((track.locked && moved(c) !== c) || (unsure.has(c.id) && under(c))) stayed++
    return [track.locked ? c : moved(c)]
  })
  const sounds = soundsAfter(project, pictures, { at, moved, own, unsure: new Set([...unsure].filter((id) => project.clips.some((c) => c.id === id && under(c)))) })
  const clips = pictures.map((c) => sounds.now.get(c.id) ?? c)
  const next = followRipple(project, { ...project, clips, talk: { look: project.posters?.look ?? FIRST_LOOK, lines: [], ...project.talk, pauses: cutOut(project.talk?.pauses ?? [], out) } })
  // A tick of a graphic goes with its beat, which a pause under the graphic may bring nearer to its start.
  const graphics = new Map(project.clips.flatMap((c) => (c.graphic ? [[c.id, c.start]] : [])))
  const inside = new Map(project.clips.flatMap((c) => (c.forGraphic !== undefined && c.start > (graphics.get(c.forGraphic) ?? Infinity) ? [[c.id, at(c.start)]] : [])))
  return { project: inside.size === 0 ? next : { ...next, clips: next.clips.map((c) => ({ ...c, start: inside.get(c.id) ?? c.start })) }, stayed: stayed + sounds.stayed, playsOn: sounds.playsOn }
}

/**
 * The person's own sounds, once the pauses are out of the talk. One that began
 * under the talk is not cut and stays where it is. One that would begin after
 * the talk then, the second of two songs, begins with the words it began with
 * and ends the first. One that began with what follows the talk goes with that,
 * whole, and what goes on from a sound that moves goes with it. What was lifted
 * off a picture goes with that. None is there after the picture where it was
 * not, and none lies on the next one of its track.
 */
function soundsAfter(project: Project, pictures: readonly Clip[], { at, moved, own, unsure }: { at: (frame: Frames) => Frames; moved: (c: Clip) => Clip; own: ReadonlySet<string>; unsure: ReadonlySet<string> }): { now: ReadonlyMap<string, Clip>; stayed: number; playsOn: boolean } {
  const { fps } = project.settings
  const tracks = new Map(project.tracks.map((t) => [t.id, t]))
  const heard = new Set(clipsHeard(project).map((c) => c.id))
  const isPicture = (c: Clip): boolean => tracks.get(c.trackId)?.kind === 'video' && !c.poster?.talk
  const [was, is] = [project.clips, pictures].map((clips) => Math.max(0, ...clips.filter(isPicture).map(clipEnd)))
  /** As far over the end as it was, which mostly is not at all. */
  const ends = (c: Clip): Frames => is + Math.max(0, clipEnd(c) - was)
  const halves = new Map(project.assets.flatMap((a) => (a.half ? [[a.id, a.half]] : [])))
  /** Whether a sound was lifted off a picture, or split from it: there is one of its file, at the same place in it. */
  const lifted = (c: Clip): boolean => {
    const half = halves.get(c.assetId)
    const [file, opens] = [half?.of ?? c.assetId, c.inPoint + ((half?.fromMs ?? 0) / 1000) * fps]
    return project.clips.some((p) => p.assetId === file && isPicture(p) && !tracks.get(p.trackId)!.locked && p.start <= c.start && clipEnd(p) > c.start && Math.abs(sourceFrameAt(p, c.start) - opens) <= 1)
  }

  const all = project.clips.filter((c) => tracks.get(c.trackId)?.kind === 'audio' && !own.has(c.id) && !cameWithPicture(c)).sort((a, b) => a.start - b.start)
  const [now, places] = [new Map<string, Clip>(), new Map<string, Frames>()]
  const talk = talkClips(project)
  /** Where the talk that is under this frame ends, or null where there is none. */
  const talkOver = (frame: Frames): Frames | null => {
    let end: Frames | null = null
    for (const t of talk) if (end === null ? t.start <= frame && clipEnd(t) > frame : t.start <= end + 1) end = Math.max(end ?? 0, clipEnd(t))
    return end
  }
  const cutHere = new Set(project.clips.flatMap((c) => (own.has(c.id) ? [c.trackId] : [])))
  let [stayed, playsOn] = [0, false]
  for (const c of all) {
    if (tracks.get(c.trackId)!.locked) continue
    if (lifted(c)) {
      now.set(c.id, moved(c))
      continue
    }
    const end = talkOver(c.start)
    // Beside pieces that move up it goes with them, or it would lie on them; and behind the end of the talk it stood under nothing that was said.
    const stays = end !== null && c.start < at(end) && !cutHere.has(c.trackId) && !all.some((b) => b.start < c.start && places.get(b.id)! < b.start && (joined(b, c) || Math.abs(clipEnd(b) - c.start) <= 2))
    places.set(c.id, stays ? c.start : at(c.start))
  }
  for (const c of [...all].reverse()) {
    if (tracks.get(c.trackId)!.locked) {
      if (heard.has(c.id) && clipEnd(c) > ends(c)) playsOn = true
      else if ((heard.has(c.id) && at(c.start) !== c.start) || unsure.has(c.id)) stayed++
      continue
    }
    const place = places.get(c.id)
    if (place === undefined) continue
    // The next one of its track, or one that goes on from it on another: as much of it lies under that as did.
    const until = Math.min(ends(c), ...project.clips.flatMap((next) => {
      if (next.id === c.id || next.start <= c.start || (next.trackId !== c.trackId && Math.abs(clipEnd(c) - next.start) > 2)) return []
      const start = now.get(next.id)?.start ?? (own.has(next.id) ? pictures.find((p) => p.id === next.id)?.start : undefined)
      return start === undefined ? [] : [start + Math.max(0, clipEnd(c) - next.start)]
    }))
    // A short one is whole all the same, and of a long one a second is heard.
    const start = Math.max(0, Math.min(place, until - Math.min(c.duration, fps)))
    const duration = Math.max(1, Math.min(c.duration, until - start))
    if ((heard.has(c.id) && start > at(c.start)) || unsure.has(c.id)) stayed++
    if (start !== c.start || duration !== c.duration) now.set(c.id, { ...c, start, duration, ...(duration < c.duration && !c.fadeOut ? { fadeOut: fadeGiven(duration, fps) } : {}) })
    else now.set(c.id, c)
  }
  return { now, stayed, playsOn }
}
