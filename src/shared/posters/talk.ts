import { captionTrack } from '../captions/timeline'
import { FILM_MOST, type FilmRun, type FilmStretch } from '../cutout'
import { inStepWith } from '../edit/song'
import { correctWord } from '../edit/splitVocals'
import { clipsHeard, playsOwnSound } from '../render/audibility'
import { MAX_SPEED, MIN_SPEED, clipRamp, clipRateAt, clipSpeed, rampRate, rampSourceAt } from '../render/speed'
import { clipEnd, isSilentPiece, type Clip, type Frames, type Project, type Track } from '../timeline'
import { early } from './arrange'
import type { Clock } from './clock'
import { bigSaid, getsOf, LEAST_LABEL, LEAST_POSTER, LENDS, letBack, mayShow, surelySaid, type TalkSpan } from './gets'
import { linesHeard, wordsHeard, type HeardWord } from './heard'
import { LANDS_SECONDS } from './songTimes'
import { opensAt, spokenLines, wholeOf } from './spoken'
import { LAST_HOLDS, type PosterSpan } from './times'
import type { BigWords, Said, TalkList, TalkPick } from './types'
import { wordsOf } from './words'

/**
 * "My video": somebody talks in a video on the timeline, and some of the lines
 * they say get a poster or a label while they are said. The video and its
 * sound are the person's: nothing here moves, cuts or mutes them.
 */

/** The videos with a sound of their own, on one of the video tracks. A picture of the app's own is none, nor a piece of a reel that plays under its song. */
const speaking = (project: Project): Clip[] => {
  const speaks = new Set(project.assets.flatMap((a) => (a.kind === 'video' && a.hasAudio && !a.cutout ? [a.id] : [])))
  const video = new Set(project.tracks.flatMap((t) => (t.kind === 'video' ? [t.id] : [])))
  return project.clips.filter((c) => !c.poster && !isSilentPiece(c) && speaks.has(c.assetId) && video.has(c.trackId))
}

/** The track the talk is on: the one its lines are said on, hidden or not; before there are any the one whose words are burned in as captions, or before anything was heard the lowest one that is seen, and heard where one is. */
export function talkTrack(project: Project): Track | null {
  const track = captionTrack(project)
  const said = new Set(project.talk?.lines.map((pick) => pick.said.asset))
  const on = new Set(project.clips.flatMap((c) => (!c.poster && !isSilentPiece(c) && said.has(c.assetId) ? [c.trackId] : [])))
  const own = project.tracks.filter((t) => t.kind === 'video' && on.has(t.id))
  if (own.length > 0) return own.find((t) => t.id === track?.id) ?? own[0]
  if (track && project.clips.some((c) => c.trackId === track.id && !isSilentPiece(c) && project.transcripts[c.assetId])) return track
  const all = speaking(project)
  const first = (test: (t: Track, c: Clip) => boolean): Track | undefined => project.tracks.find((t) => all.some((c) => c.trackId === t.id && test(t, c)))
  // Hidden for a moment it is the talk still: its posters would go with the next Build.
  return first((t, c) => !t.hidden && playsOwnSound(c)) ?? first((t) => !t.hidden) ?? first(() => true) ?? null
}

/** The files somebody talks in: what the person ticked, or else every video on the talk's track. With one there is nothing to tick, and one that was unticked beside another would be heard no more once that one is gone. */
export function talkFiles(project: Project): ReadonlySet<string> {
  const all = speaking(project)
  if (project.talk?.of && new Set(all.map((c) => c.assetId)).size > 1) return new Set(project.talk.of)
  const track = talkTrack(project)
  return new Set(all.flatMap((c) => (c.trackId === track?.id ? [c.assetId] : [])))
}
const named = new WeakMap<TalkList, string>()
/** What of the list says which files those are: for an answer that is kept. */
export function filesOf(talk: TalkList | undefined): string {
  if (!talk) return ''
  if (!named.has(talk)) named.set(talk, JSON.stringify([talk.of, [...new Set(talk.lines.map((pick) => pick.said.asset))]]))
  return named.get(talk)!
}
/** The videos on the timeline somebody may talk in, in their order. */
export const filesThere = (project: Project): string[] => [...new Set([...speaking(project)].sort((a, b) => a.start - b.start).map((c) => c.assetId))]

/**
 * The clips the words are read from, first to last: one long recording, or
 * forty that are left of it. A line is where its PICTURE is, as its caption is
 * (captions/timeline.ts): a clip that was muted, or whose sound was lifted off
 * or replaced by a better recording, still shows the lips that say it. So
 * switching a sound off takes no poster away, only a cut does. A frozen picture
 * says nothing. Of two that lie over each other the lower one is read.
 */
export function talkClips(project: Project): Clip[] {
  const of = talkFiles(project)
  const height = new Map(project.tracks.map((t, i) => [t.id, i]))
  const all = speaking(project).filter((c) => of.has(c.assetId) && !c.hold).sort((a, b) => a.start - b.start || height.get(a.trackId)! - height.get(b.trackId)!)
  // Asked at every step of a drag, and three hundred pieces on one track have nothing over each other: 10 ms each time.
  if (all.every((c) => c.trackId === all[0].trackId)) return all
  return all.filter((c) => !all.some((d) => d !== c && height.get(d.trackId)! < height.get(c.trackId)! && d.start < clipEnd(c) && clipEnd(d) > c.start))
}

const read = new WeakMap<readonly Clip[], { by: readonly unknown[]; words: HeardWord[] }>()
const readLast = new WeakMap<Project['transcripts'], { clips: readonly Clip[]; fps: number; pauses: TalkList['pauses']; words: HeardWord[] }>()
/** Every word of the talk where it is heard. A drag asks for those of the project it began with at every step, and of three hundred pieces they take 5 ms. After an edit they are asked for again with every poster put in its place: then the clips of the talk are the same ones. */
export function talkWords(project: Project): HeardWord[] {
  const pauses = project.talk?.pauses
  const by = [project.transcripts, project.tracks, project.assets, filesOf(project.talk), pauses, project.settings.fps]
  const had = read.get(project.clips)
  if (had && by.every((one, i) => one === had.by[i])) return had.words
  const { transcripts, settings: { fps } } = project
  const [clips, last] = [talkClips(project), readLast.get(transcripts)]
  const words = last && last.fps === fps && last.pauses === pauses && last.clips.length === clips.length && last.clips.every((c, i) => c === clips[i]) ? last.words : wordsHeard(clips, transcripts, fps, pauses)
  readLast.set(transcripts, { clips, fps, pauses, words })
  read.set(project.clips, { by, words })
  return words
}

/** One line as it is said now. */
export interface TalkLine {
  pick: TalkPick
  /** The words its poster shows: all of them, and of a line 3dit chose by itself only those that were surely heard (gets.ts `surelySaid`). */
  text: string
  /** All that is said in it: `text` is these words or the first of them. */
  whole: string
  /** Its place among the heard words. */
  from: number
  to: number
}
export interface TalkHeard {
  words: HeardWord[]
  lines: TalkLine[]
}

const holdsWord = (said: Said, { asset, fromMs, toMs }: HeardWord): boolean => said.asset === asset && (fromMs + toMs) / 2 >= said.from && (fromMs + toMs) / 2 < said.to

/**
 * The lines of the talk as it stands on the timeline now. A line that is there
 * already keeps its words by where they are in the file, so it is the same one
 * after a cut, a move, another speed, a corrected word and a second hearing;
 * one of which not a word is played any more is gone; and what is said and in
 * no line yet (a second take) is divided into lines of its own.
 */
export function hearLines(project: Project, picks: readonly TalkPick[], newId: () => string): TalkHeard {
  const words = talkWords(project)
  const ofAsset = new Map<string, TalkPick[]>()
  for (const pick of picks) ofAsset.set(pick.said.asset, [...(ofAsset.get(pick.said.asset) ?? []), pick])
  const used = new Set<string>()
  // A clip that was pasted again says the same words twice: the second time they are the next line that holds them.
  const pickOf = (word: HeardWord): TalkPick | null => ofAsset.get(word.asset)?.find((p) => holdsWord(p.said, word) && !used.has(p.id)) ?? null
  const lines: TalkLine[] = []
  const add = (pick: TalkPick, whole: string, from: number, to: number): void => void lines.push(shownOf(words, { pick, text: whole, whole, from, to }))
  for (let from = 0; from < words.length; ) {
    const pick = pickOf(words[from])
    let to = from
    while (to + 1 < words.length && (pick ? holdsWord(pick.said, words[to + 1]) && words[to + 1].fromMs >= words[to].fromMs : pickOf(words[to + 1]) === null)) to++
    if (pick) {
      used.add(pick.id)
      add(pick, pick.words ?? words.slice(from, to + 1).map((w) => w.text.trim()).join(' '), from, to)
    } else {
      for (const line of spokenLines(words.slice(from, to + 1))) {
        const [a, b] = [from + line.from, from + line.to]
        const said: Said = { asset: words[a].asset, from: words[a].fromMs, to: words[b].toMs }
        add({ id: newId(), said }, line.text, a, b)
      }
    }
    from = to + 1
  }
  return { words, lines }
}

/** A line with the words its poster shows. Who pressed Poster on it, or chose its big word further on, saw which words are marked, and has them all. */
function shownOf(words: readonly HeardWord[], line: TalkLine): TalkLine {
  const { pick, whole } = line
  if ((pick.gets ?? 'nothing') === 'nothing' || pick.getsOwn) return line
  const text = surelySaid(whole, unsureIn(words, line)) ?? whole
  const big = pick.own?.includes('big') ? pick.big : undefined
  return text === whole || (big && big.from + big.count > wordsOf(text).length) ? line : { ...line, text }
}

/** The list as it is kept: the lines that are said, in their order, and behind them those that are not at the moment. An end pulled in and out again gives a person's lines back with what they chose. */
export function keptPicks(had: readonly TalkPick[], lines: readonly TalkLine[]): TalkPick[] {
  const said = new Set(lines.map((l) => l.pick.id))
  return [...lines.map((l) => l.pick), ...had.filter((pick) => !said.has(pick.id))]
}

/**
 * A line put right. Word for word where as many were typed as were heard: then
 * it is the transcript that was wrong, and the captions, the poster and the row
 * read one text. Only a line with more words or fewer keeps its own (`words`),
 * for nobody knows when each of those was said. Emptied, it is as it was heard.
 */
export function putRight(project: Project, line: TalkLine, text: string): { project: Project; words?: string } {
  const typed = wordsOf(text)
  if (typed.length === 0) return { project }
  const heard = talkWords(project).slice(line.from, line.to + 1)
  // A word of the transcriber's may hold a space.
  const counts = heard.map((w) => wordsOf(w.text).length)
  if (typed.length !== counts.reduce((a, b) => a + b, 0)) return { project, words: typed.join(' ') }
  let next = project
  let at = 0
  heard.forEach(({ asset, index }, i) => (next = correctWord(next, asset, index, typed.slice(at, (at += counts[i])).join(' '))))
  return { project: next }
}

/** For a file that is about to be heard once more: each line somebody looked at, or with a word that was put right (`correctWord` leaves such a word no confidence), keeps its words, or the second hearing brings the misheard ones back. */
export function keepMended(project: Project, asset: string): Project {
  const all = project.transcripts[asset]?.words ?? []
  if (!project.talk) return project
  // A transcriber that tells no confidence leaves nothing to know it by.
  const mended = new Set(all.every((w) => w.confidence === null) ? [] : all.flatMap((w) => (w.confidence === null ? [w.index] : [])))
  if (mended.size === 0 && !project.talk.lines.some((pick) => pick.sure)) return project
  const { words, lines: said } = hearLines(project, project.talk.lines, () => '')
  const here = new Map(said.map((l) => [l.pick.id, words.slice(l.from, l.to + 1)]))
  const lines = project.talk.lines.map((pick) => {
    if (pick.said.asset !== asset || pick.words !== undefined) return pick
    const own = here.get(pick.id) ?? all.flatMap((w) => ((w.startMs + w.endMs) / 2 >= pick.said.from && (w.startMs + w.endMs) / 2 < pick.said.to ? [w] : []))
    return own.length > 0 && (pick.sure || own.some((w) => mended.has(w.index))) ? { ...pick, words: own.map((w) => w.text.trim()).join(' ') } : pick
  })
  return lines.every((pick, i) => pick === project.talk!.lines[i]) ? project : { ...project, talk: { ...project.talk, lines } }
}

/* ------------------------------------------------------------- the film under them */

/** Where in its file a clip is on a frame of the timeline, in seconds: between two frames where a speed puts it there. */
function secondsAt(clip: Clip, frame: Frames, fps: number): number {
  const ramp = clipRamp(clip)
  const into = ramp ? rampSourceAt(ramp.from, ramp.to, clip.duration * rampRate(ramp.from, ramp.to), frame - clip.start) : (frame - clip.start) * clipSpeed(clip)
  return Math.max(0, (clip.inPoint + into) / fps)
}
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6

/** The frames of one file that are under this stretch of the timeline, run by run: cuts, speeds, ramps. Null where that file is not seen or stands frozen. */
export const filmUnder = (project: Project, asset: string, from: Frames, to: Frames): FilmStretch | null =>
  filmIn(talkClips(project).filter((c) => c.assetId === asset), project.settings.fps, from, to)

function filmIn(clips: readonly Clip[], fps: number, from: Frames, to: Frames): FilmStretch | null {
  const end = Math.min(to, from + FILM_MOST.seconds * fps)
  const runs: FilmRun[] = []
  /** The last picture, for as long as nothing of the film is there. At a tenth of its speed the first ten frames are one. */
  const waits = (at: number, frames: Frames): void => void (frames > 0 && runs.push({ at: r6(at), frames, speed: MIN_SPEED }))
  let at = from
  let last: number | null = null
  clips.forEach((clip, i) => {
    // Where the next one dissolves in over it, that is the one that is seen.
    const [a, b] = [Math.max(at, clip.start), Math.min(end, clipEnd(clip), clips[i + 1]?.start ?? Infinity)]
    if (b <= a) return
    const opens = secondsAt(clip, a, fps)
    waits(last ?? opens, a - at)
    const run: FilmRun = { at: r6(opens), frames: b - a }
    const [speed, ends] = clipRamp(clip) ? [clipRateAt(clip, a), clipRateAt(clip, b)] : [clipSpeed(clip), clipSpeed(clip)]
    const before = runs[runs.length - 1]
    // Cut with S and nothing taken out it is one run still. A cut at another speed rounds to a frame of the file.
    if (before && speed === ends && before.to === undefined && (before.speed ?? 1) === speed && Math.abs(before.at + (before.frames * speed) / fps - opens) <= 0.51 / fps) before.frames += b - a
    else runs.push({ ...run, ...(speed === 1 && ends === 1 ? {} : { speed: r6(speed) }), ...(speed === ends ? {} : { to: r6(ends) }) })
    last = secondsAt(clip, b - 1, fps)
    at = b
  })
  // After the last of them its last picture stays, as with a print that is shorter than its clip.
  return last === null ? null : { fps, runs: runs.slice(0, FILM_MOST.runs) }
}

/** Where in its file each frame of a stretch is, in seconds. */
export function secondsOfFilm({ fps, runs }: FilmStretch): number[] {
  return runs.flatMap(({ at, frames, speed = 1, to = speed }) => {
    const span = frames * rampRate(speed, to)
    return Array.from({ length: frames }, (_, i) => at + rampSourceAt(speed, to, span, i) / fps)
  })
}
/** The same of what a clip shows of its print: from its in-point, at its speed, and the last picture where the print is over. */
export function secondsShown(clip: Pick<Clip, 'inPoint' | 'duration' | 'speed' | 'ramp' | 'hold'>, film: FilmStretch): number[] {
  const all = secondsOfFilm(film)
  const speed = clip.hold ? 0 : clipSpeed(clip)
  return Array.from({ length: clip.duration }, (_, i) => all[Math.min(all.length - 1, Math.floor(clip.inPoint + i * speed + 1e-6))])
}
/** Lips that are a frame off are seen by nobody, and a slowed film shows each picture for several. */
export const ONE_PICTURE = 1.01
/** How far a picture may be from the one of the film on this frame, in seconds of the file: a frame, at the speed the talk has there. */
export function nearEnough(film: readonly number[], i: number, fps: number): number {
  const step = (n: number): number => (n < 0 || n + 1 >= film.length ? 0 : Math.abs(film[n + 1] - film[n]) * fps)
  // On both sides of it: at a cut the film leaps, and that is no speed.
  return (ONE_PICTURE * Math.max(1, Math.min(MAX_SPEED, step(i - 1), step(i)))) / fps
}

export interface TalkFilm {
  /** The film of this file under a stretch. */
  under(asset: string, from: Frames, to: Frames): FilmStretch | null
  /** The frames on which a word of this line is said. */
  said(line: string): ReadonlySet<Frames>
}
/** The talk's own film, read once for all its posters: forty of them over three hundred pieces of a recording. */
export function talkFilm(project: Project): TalkFilm {
  const { fps } = project.settings
  const clips = talkClips(project)
  const of = new Map([...new Set(clips.map((c) => c.assetId))].map((id) => [id, clips.filter((c) => c.assetId === id)]))
  const words = talkWords(project)
  const lines = new Map((project.talk?.lines ?? []).map((pick) => [pick.id, pick.said]))
  return {
    under: (asset, from, to) => (of.has(asset) ? filmIn(of.get(asset)!, fps, from, to) : null),
    said(line) {
      const own = lines.get(line)
      return new Set(words.flatMap((w) => (own && holdsWord(own, w) ? Array.from({ length: w.to - w.at }, (_, i) => w.at + i) : [])))
    }
  }
}

/** A picture that goes less than this share of what is under it stands still, and nobody sees that for so long. */
const STILL = 0.35
const STILL_SECONDS = 0.35
/**
 * Whether a picture shows what is under it, as far as anybody can see it: while
 * a word of its line is said. In the rest beside it the mouth is shut or
 * another line begins, and after a silence was cut out there every poster would
 * have to be printed anew for a tenth of a second. And nobody reads the lips of
 * a picture that still slides in. But a face that stands still while the person
 * talks on is seen at once (`still`): that is another moment than its print has.
 */
export function goesWith(clip: Clip, print: FilmStretch, film: FilmStretch, said: ReadonlySet<Frames>, fps: number, still = true): boolean {
  if (print.fps !== fps) return false
  const [shows, is] = [secondsShown(clip, print), secondsOfFilm(film)]
  const slides = clip.transitionIn?.durationFrames ?? -1
  const steps = [shows, is].map((all) => shows.map((_, i) => (i > 0 && i < all.length ? Math.abs(all[i] - all[i - 1]) : 0)))
  // A cut in the talk is no pace: there it goes as fast as just before.
  const goes = steps[1].map((step, i) => Math.min(step, steps[1][i - 1] || step))
  const long = Math.round(STILL_SECONDS * fps)
  let ahead = 0
  const stands = goes.some((step, i) => {
    ahead += STILL * step - steps[0][i]
    if (i >= long) ahead -= STILL * goes[i - long] - steps[0][i - long]
    return i >= long && ahead > 1e-6
  })
  return !(still && stands) && shows.every((at, i) => {
    const n = Math.min(i, is.length - 1)
    return i <= slides || !said.has(clip.start + i) || Math.abs(at - is[n]) <= nearEnough(is, n, fps)
  })
}

/**
 * For `filmsNeeded`: which frames belong on a picture of the talk's posters.
 * One of the video itself shows what is under it, so the lips go with the
 * voice; one of another video runs on from where it begins. Null for one that
 * shows that already: after a cut it does so in several pieces (talkFollow.ts).
 */
export function talkUnder(project: Project): (clip: Clip) => FilmStretch | null {
  const { fps } = project.settings
  const [files, own] = [talkFiles(project), talkFilm(project)]
  const assets = new Map(project.assets.map((a) => [a.id, a]))
  const picks = new Map((project.talk?.lines ?? []).map((pick) => [pick.id, pick]))
  return (clip) => {
    const cutout = clip.poster?.talk && clip.poster.part === 'picture' ? assets.get(clip.assetId)?.cutout : undefined
    if (!cutout || assets.get(cutout.of)?.kind !== 'video') return null
    if (files.has(cutout.of)) {
      const film = own.under(cutout.of, clip.start, clipEnd(clip))
      return film && cutout.film && goesWith(clip, cutout.film, film, own.said(clip.poster!.line), fps) ? null : film
    }
    const from = picks.get(clip.poster!.line)?.pictures?.flatMap((p) => ('asset' in p && p.asset === cutout.of ? [p.from ?? 0] : []))[0]
    if (from === undefined) return null
    const film = { fps, runs: [{ at: from, frames: Math.min(clip.duration, FILM_MOST.seconds * fps) }] }
    // It begins where it was chosen to, and past its end its last picture stays.
    return cutout.film?.fps === fps && Math.abs(cutout.film.runs[0].at - from) <= ONE_PICTURE / fps && cutout.film.runs.length === 1 && cutout.film.runs[0].frames >= clip.duration ? null : film
  }
}

/* ------------------------------------------------------------------ the times */

/** The eye needs a moment to follow the cut (voiceTimes.ts). */
const BEFORE_SECONDS = 0.1
/** After its last word a poster is there this much longer, or until the next line. */
const AFTER_SECONDS = 0.6
/** A face that is back for less than this between two posters is a flash: the first one stays. */
const FACE_SECONDS = 1
/** The big word is there so long at the least; in a line too short for that it comes with the sheet. */
const SEEN_SECONDS = 1
/** A poster stands so long at the most, and no longer than this after its big word: then the face is back, and the captions of what is still said. */
const LONGEST = 4.5
const READ_AFTER = 1.5
/** The sheet has come to rest by then: a big word that began while it still slid lay over the live face beside it. */
const SOONEST = 6 / 30

/** Where each line stands: from a moment before its first word until the next line's, and never before the talk's own first frame. A label too: the captions rest for all of its line (captions/quiet.ts), and what is said before its big word stood nowhere for up to two seconds. `room`: where something else begins after the talk. `opens`: before this a line's poster has no picture. */
export function talkTimes({ words, lines }: TalkHeard, ends: Frames, fps: number, person: ReadonlySet<string> = new Set(), room: Frames = Infinity, opens?: ReadonlyMap<string, Frames>): PosterSpan[] {
  const frames = (seconds: number): Frames => Math.round(seconds * fps)
  const begins = lines.map((l) => Math.max(opens?.get(l.pick.id) ?? 0, opensAt(words[l.from], fps) - frames(BEFORE_SECONDS)))
  const shows = (i: number): boolean => (lines[i]?.pick.gets ?? 'nothing') !== 'nothing'
  const spans = lines.map((line, i): PosterSpan => {
    const spoken = words[line.to].to
    const next = begins[i + 1]
    const start = begins[i]
    let to = spoken + frames(AFTER_SECONDS)
    if (next === undefined) {
      // The last one is what stays. A poster may be there after the video, until something else is; a label over nothing may not.
      to = Math.min(spoken + frames(LAST_HOLDS), room)
      if (line.pick.gets === 'label' || to < ends) to = Math.min(ends, Math.max(to, ends - spoken < frames(2) ? ends : to))
    } else if (to > next || (shows(i + 1) && next - to < frames(FACE_SECONDS))) to = next
    const said = bigHeard(line, words, fps)
    if (said === null) return { start, duration: Math.max(1, to - start) }
    const lands = opensAt(words[said], fps) - start - frames(LANDS_SECONDS)
    if (line.pick.gets === 'label') {
      // A label that opens with its big word opens with that: where it stands is read from its first clip.
      if (said === line.from) return { start, duration: Math.max(1, to - start), bigAt: 0 }
    } else if (next !== undefined && !person.has(line.pick.id)) {
      const most = start + Math.max(frames(LONGEST), lands + frames(READ_AFTER))
      // Unless the face were back only for a flash.
      if (most + frames(FACE_SECONDS) < (shows(i + 1) ? next : to)) to = most
    }
    const duration = Math.max(1, to - start)
    return { start, duration, bigAt: Math.max(Math.min(frames(SOONEST), Math.floor(duration / 3)), Math.min(lands, duration - frames(SEEN_SECONDS + 2 * LANDS_SECONDS))) }
  })
  // One that would flash is lent a little: it holds on over the first word of a line that shows nothing, or comes sooner.
  const [least, most] = [Math.ceil(LEAST_POSTER * fps), frames(LENDS)]
  const over = (span: PosterSpan): Frames => span.start + span.duration
  spans.forEach((span, i) => {
    if (lines[i].pick.gets !== 'poster' || span.duration >= least) return
    const [before, after] = [lines.findLastIndex((_, k) => k < i && shows(k)), lines.findIndex((_, k) => k > i && shows(k))]
    const later = after === i + 1 || i === lines.length - 1 ? 0 : Math.min(least - span.duration, most, after < 0 ? most : spans[after].start - over(span))
    span.duration += Math.max(0, later)
    const had = spans[before]
    const spare = had && over(had) > span.start - most ? Math.max(0, span.start - over(had)) + Math.max(0, had.duration - (lines[before].pick.gets === 'label' ? Math.ceil(LEAST_LABEL * fps) : least)) : most
    const sooner = Math.max(0, Math.min(least - span.duration, most, spare, span.start))
    if (sooner === 0) return
    span.start -= sooner
    span.duration += sooner
    if (span.bigAt !== undefined) span.bigAt += sooner
    if (had && over(had) > span.start) had.duration = span.start - had.start
  })
  return spans
}

const bigs = new WeakMap<TalkPick, { by: string; big: BigWords | null }>()
/** The heard word a line's big words begin on: in one put right by hand the one that is most like it. */
function bigHeard(line: TalkLine, words: readonly HeardWord[], fps: number): number | null {
  const unsure = unsureIn(words, line)
  const by = `${[...unsure]} ${line.text}`
  const known = bigs.get(line.pick)
  const big = known?.by === by ? known.big : bigSaid(line.text, line.pick, unsure)
  // The times of a talk are read several times at every step of a drag, and in an hour a thousand lines are read again for the same words.
  bigs.set(line.pick, { by, big })
  if (!big) return null
  if (line.pick.words === undefined) return Math.min(line.to, line.from + big.from)
  const at = linesHeard([line.text], [big], words.slice(line.from, line.to + 1), fps)[0]
  return at ? line.from + at.big : null
}

/** The words of a line the transcriber doubted, by their places in it; none in one somebody has looked at. */
export const unsureIn = (words: readonly HeardWord[], line: Pick<TalkLine, 'pick' | 'from' | 'to'>): ReadonlySet<number> =>
  new Set(line.pick.words !== undefined || line.pick.sure ? [] : words.slice(line.from, line.to + 1).flatMap((w) => wordsOf(w.text).map(() => w.unsure === true)).flatMap((is, i) => (is ? [i] : [])))

/** What a line gets is 3dit's choice, and nothing on it is the person's. */
export const byItself = (pick: TalkPick): boolean => !pick.getsOwn && !pick.own?.length

/** What every line gets, where that is not chosen yet (gets.ts), and where a line was held back for its words that are heard now: what was chosen else, by 3dit or by the person, stays. */
export function withGets(heard: TalkHeard, ends: Frames, fps: number): TalkHeard {
  const unsure = heard.lines.map((l) => unsureIn(heard.words, l))
  /** One 3dit made of words that are doubted now, by a build before this or because the video was heard again, has no choice either. */
  const chosen = heard.lines.map(({ pick, whole }, i) => pick.gets !== undefined && (!byItself(pick) || mayShow(pick.gets, whole, unsure[i])))
  if (chosen.every(Boolean) && !heard.lines.some((l, i) => l.pick.held && mayShow('poster', l.whole, unsure[i]))) return heard
  const spans = talkTimes({ ...heard, lines: heard.lines.map((l) => ({ ...l, pick: { ...l.pick, gets: 'nothing' as const } })) }, ends, fps)
  const lines = heard.lines.map((l, i): TalkSpan => ({
    text: l.whole, from: spans[i].start / fps, to: (spans[i].start + spans[i].duration) / fps, ...wholeOf(heard.words, l.from, l.to), unsure: unsure[i], own: !byItself(l.pick), held: chosen[i] && l.pick.held === true, ...(chosen[i] ? { gets: l.pick.gets } : {})
  }))
  const got = chosen.every(Boolean) ? lines : getsOf(lines).map(({ gets, held }, i) => ({ ...lines[i], gets, held: held === true || lines[i].held }))
  const back = letBack(got)
  return {
    ...heard,
    lines: heard.lines.map((l, i) => {
      // A poster at the end holds on after the video; a label stops with it.
      const gets = back[i].gets === 'label' && l.pick.gets !== 'label' && ends - spans[i].start < LEAST_LABEL * fps ? 'nothing' : back[i].gets
      if (gets === l.pick.gets && back[i].held === (l.pick.held === true)) return l
      const { held: _, ...pick } = l.pick
      return shownOf(heard.words, { ...l, pick: { ...pick, gets, ...(back[i].held ? { held: true as const } : {}) } })
    })
  }
}

/* ----------------------------------------------- the engine, on this list of the two */

/** Another list's clips are clips like any other here: no Build, Clear or change of the look of this list takes one. */
const hidden = (clips: readonly Clip[], isMine: (c: Clip) => boolean): Clip[] => clips.map((c) => (c.poster && !isMine(c) ? { ...c, poster: undefined } : c))

/**
 * The project as the posters' engine reads it, with the talk's lines as its
 * list: the engine (build.ts, lay.ts, dress.ts) knows one list, and there are
 * two. `but`: lines of the talk that are to be left alone too.
 */
export function talkView(project: Project, talk: TalkList, lines: readonly { text: string; pick: TalkPick }[], but: ReadonlySet<string> = new Set()): Project {
  return {
    ...project,
    posters: { words: lines.map((l) => l.text).join('\n'), lines: lines.map((l) => l.pick), look: talk.look, timing: 'voice' },
    clips: hidden(project.clips, (c) => c.poster!.talk === true && !but.has(c.poster!.line))
  }
}
const seen = new WeakMap<Project, Project>()
/** And for "My words, my photos": the project without the marks on the talk's clips. The same one for the same project: that page asks at every look. */
export function typedView(project: Project): Project {
  if (!project.clips.some((c) => c.poster?.talk)) return project
  const view = seen.get(project) ?? { ...project, clips: hidden(project.clips, (c) => !c.poster!.talk) }
  seen.set(project, view)
  return view
}
/** Back from either: the marks again on the clips that were only looked past. */
const marked = (clips: readonly Clip[], was: readonly Clip[]): Clip[] => {
  const marks = new Map(was.map((c) => [c.id, c]))
  return clips.map((c) => {
    const before = marks.get(c.id)
    if (!before?.poster || c.poster) return c
    const { poster: _, ...bare } = c
    return Object.keys(bare).every((key) => bare[key as keyof typeof bare] === before[key as keyof typeof before]) ? before : { ...bare, poster: before.poster }
  })
}
export const fromTypedView = (view: Project, was: Project): Project => ({ ...view, clips: marked(view.clips, was.clips) })

/** And back: the typed list as it was, its clips with their marks again, and the talk's lines as the engine left them. */
export function fromTalkView(view: Project, was: Project, talk: TalkList): Project {
  const now = new Map((view.posters?.lines ?? []).map((pick) => [pick.id, pick as TalkPick]))
  const { posters: _, ...rest } = view
  return {
    ...rest,
    ...(was.posters ? { posters: was.posters } : {}),
    talk: { ...talk, lines: talk.lines.map((pick) => now.get(pick.id) ?? pick) },
    clips: marked(view.clips, was.clips)
  }
}

/** The clock of a talk's Build. `shown`: the lines whose poster has the talk's own person in it. */
export const talkClock = (spans: readonly PosterSpan[], shown: ReadonlySet<string>): Clock => ({ by: 'talk', spans, shown })

/** The files the talk is heard from: its own, and the voice that was split from one of them (edit/splitVocals.ts). */
function voicesOf(project: Project): ReadonlySet<string> {
  const files = talkFiles(project)
  return new Set([...files, ...project.assets.flatMap((a) => (a.half?.part === 'vocals' && files.has(a.half.of) ? [a.id] : []))])
}
/** Whether anything of the talk is heard: by its picture's own sound, by that sound lifted onto a track, or by the voice split from it. */
export function talkHeard(project: Project): boolean {
  const voices = voicesOf(project)
  return clipsHeard(project).some((c) => voices.has(c.assetId))
}
/**
 * The talk with its sound on again. First what silences all of it, a track that
 * is muted, hidden or steps aside for another: a cough somebody muted by hand stays
 * muted. Only where that is not it, the clips themselves.
 */
export function withTalkSound(project: Project): Project {
  const voices = voicesOf(project)
  const own = project.clips.filter((c) => voices.has(c.assetId))
  const on = new Set(own.map((c) => c.trackId))
  let next: Project = { ...project, tracks: project.tracks.map((t) => (on.has(t.id) && t.muted ? { ...t, muted: false } : t)) }
  if (talkHeard(next)) return next
  next = { ...next, tracks: next.tracks.map((t) => (t.solo || (t.hidden && on.has(t.id)) ? { ...t, solo: false, hidden: on.has(t.id) ? false : t.hidden } : t)) }
  if (talkHeard(next)) return next
  const lifted = new Set(project.tracks.flatMap((t) => (t.kind === 'audio' ? own.filter((c) => c.trackId === t.id).map((c) => c.assetId) : [])))
  return {
    ...next,
    clips: next.clips.map((c) => {
      // Split, it is the voice beside it that is heard, or it would sound twice.
      if (!voices.has(c.assetId) || inStepWith(project, c).some((o) => o.half?.part === 'vocals')) return c
      const { muted: _, audioDetached, ...rest } = c
      // And lifted off and still there, that one.
      return { ...rest, ...(audioDetached && lifted.has(c.assetId) ? { audioDetached } : {}), ...(c.volume === 0 && !c.keyframes?.volume?.length ? { volume: 1 } : {}) }
    })
  }
}

/** Whether somebody loses something when the lines of `was` are those of `is`: what they chose or put right, or the words that were heard. What 3dit found by itself it finds again. */
export const linesLost = (was: Project, is: Project): boolean =>
  chosenByHand(was.talk) !== chosenByHand(is.talk) || (was.talk?.lines ?? []).some(({ said: { asset } }) => was.transcripts[asset] && !is.transcripts[asset])
const chosenByHand = (talk: TalkList | undefined): string =>
  JSON.stringify((talk?.lines ?? []).flatMap(({ id, getsOwn, gets, words, own, big, pictures, design }) => (getsOwn || words !== undefined || own?.length ? [[id, getsOwn && gets, words, own, own?.includes('big') && big, own?.includes('pictures') && pictures, own?.includes('design') && design]] : [])))

/** Where the talk is over. */
export const talkEnds = (project: Project): Frames => Math.max(0, ...talkClips(project).map(clipEnd))
/** Where the first picture after it begins: a clip of the person's, or a poster of the other page, which slides in from a moment before that. */
export function afterTalk(project: Project): Frames {
  const [ends, pictures] = [talkEnds(project), new Set(project.tracks.flatMap((t) => (t.kind === 'video' ? [t.id] : [])))]
  return project.clips.reduce((first, c) => (c.start < ends - early(project.settings.fps) || c.poster?.talk || !pictures.has(c.trackId) ? first : Math.min(first, Math.max(ends, c.start))), Infinity)
}
