import { captionTrack } from '../captions/timeline'
import { playsOwnSound } from '../render/audibility'
import { clipEnd, type Clip, type Frames, type Project, type Track } from '../timeline'
import type { Clock } from './clock'
import { bigSaid, getsOf } from './gets'
import { linesHeard, wordsHeard, type HeardWord } from './heard'
import { LANDS_SECONDS } from './songTimes'
import { opensAt, spokenLines, wholeOf } from './spoken'
import { LAST_HOLDS, type PosterSpan } from './times'
import type { Said, TalkList, TalkPick } from './types'
import { wordsOf } from './words'

/**
 * "My video": somebody talks in a video on the timeline, and some of the lines
 * they say get a poster or a label while they are said. The video and its
 * sound are the person's: nothing here moves, cuts or mutes them.
 */

/** The videos with a sound of their own, on one of the video tracks. A picture of the app's own is none. */
const speaking = (project: Project): Clip[] => {
  const speaks = new Set(project.assets.flatMap((a) => (a.kind === 'video' && a.hasAudio && !a.cutout ? [a.id] : [])))
  const video = new Set(project.tracks.flatMap((t) => (t.kind === 'video' ? [t.id] : [])))
  return project.clips.filter((c) => !c.poster && speaks.has(c.assetId) && video.has(c.trackId))
}

/** The track the talk is on: the one whose words are burned in as captions, or before anything was heard the lowest one that is seen, and heard where one is. */
export function talkTrack(project: Project): Track | null {
  const track = captionTrack(project)
  if (track && project.clips.some((c) => c.trackId === track.id && project.transcripts[c.assetId])) return track
  const all = speaking(project)
  const seen = (heard: boolean): Track | undefined => project.tracks.find((t) => !t.hidden && all.some((c) => c.trackId === t.id && (!heard || playsOwnSound(c))))
  return seen(true) ?? seen(false) ?? null
}

/** The files somebody talks in: what the person ticked, or else every video on the talk's track. */
export function talkFiles(project: Project): ReadonlySet<string> {
  if (project.talk?.of) return new Set(project.talk.of)
  const track = talkTrack(project)
  return new Set(speaking(project).flatMap((c) => (c.trackId === track?.id ? [c.assetId] : [])))
}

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
  return all.filter((c) => !all.some((d) => d !== c && height.get(d.trackId)! < height.get(c.trackId)! && d.start < clipEnd(c) && clipEnd(d) > c.start))
}

/** One line as it is said now. */
export interface TalkLine {
  pick: TalkPick
  /** The words its poster shows. */
  text: string
  /** Its place among the heard words. */
  from: number
  to: number
}
export interface TalkHeard {
  words: HeardWord[]
  lines: TalkLine[]
}

/**
 * The lines of the talk as it stands on the timeline now. A line that is there
 * already keeps its words by where they are in the file, so it is the same one
 * after a cut, a move, another speed, a corrected word and a second hearing;
 * one of which not a word is played any more is gone; and what is said and in
 * no line yet (a second take) is divided into lines of its own.
 */
export function hearLines(project: Project, picks: readonly TalkPick[], newId: () => string): TalkHeard {
  const { fps } = project.settings
  const words = wordsHeard(talkClips(project), project.transcripts, fps)
  const ofAsset = new Map<string, TalkPick[]>()
  for (const pick of picks) ofAsset.set(pick.said.asset, [...(ofAsset.get(pick.said.asset) ?? []), pick])
  const used = new Set<string>()
  const holds = (pick: TalkPick, { asset, fromMs, toMs }: HeardWord): boolean => pick.said.asset === asset && (fromMs + toMs) / 2 >= pick.said.from && (fromMs + toMs) / 2 < pick.said.to
  // A clip that was pasted again says the same words twice: the second time they are the next line that holds them.
  const pickOf = (word: HeardWord): TalkPick | null => ofAsset.get(word.asset)?.find((p) => holds(p, word) && !used.has(p.id)) ?? null
  const lines: TalkLine[] = []
  const textOf = (from: number, to: number): string => words.slice(from, to + 1).map((w) => w.text.trim()).join(' ')
  for (let from = 0; from < words.length; ) {
    const pick = pickOf(words[from])
    let to = from
    while (to + 1 < words.length && (pick ? holds(pick, words[to + 1]) && words[to + 1].fromMs >= words[to].fromMs : pickOf(words[to + 1]) === null)) to++
    if (pick) {
      used.add(pick.id)
      lines.push({ pick, text: pick.words ?? textOf(from, to), from, to })
    } else {
      for (const line of spokenLines(words.slice(from, to + 1))) {
        const [a, b] = [from + line.from, from + line.to]
        const said: Said = { asset: words[a].asset, from: words[a].fromMs, to: words[b].toMs }
        lines.push({ pick: { id: newId(), said }, text: line.text, from: a, to: b })
      }
    }
    from = to + 1
  }
  return { words, lines }
}

/** The list as it is kept: the lines that are said, in their order, and behind them those that are not at the moment. An end pulled in and out again gives a person's lines back with what they chose. */
export function keptPicks(had: readonly TalkPick[], lines: readonly TalkLine[]): TalkPick[] {
  const said = new Set(lines.map((l) => l.pick.id))
  return [...lines.map((l) => l.pick), ...had.filter((pick) => !said.has(pick.id))]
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
/** A label is there no longer than this before its big word. */
const LABEL_WAITS = 0.8
/** And comes no later than so long before its end. */
const LABEL_STAYS = 1.5
/** The sheet has come to rest by then: a big word that began while it still slid lay over the live face beside it. */
const SOONEST = 6 / 30

/** Where each line stands: from a moment before its first word until the next line's, and never before the talk's own first frame. */
export function talkTimes({ words, lines }: TalkHeard, ends: Frames, fps: number, person: ReadonlySet<string> = new Set()): PosterSpan[] {
  const frames = (seconds: number): Frames => Math.round(seconds * fps)
  const begins = lines.map((l) => Math.max(0, opensAt(words[l.from], fps) - frames(BEFORE_SECONDS)))
  const shows = (i: number): boolean => (lines[i]?.pick.gets ?? 'nothing') !== 'nothing'
  return lines.map((line, i): PosterSpan => {
    const spoken = words[line.to].to
    const next = begins[i + 1]
    let start = begins[i]
    let to = spoken + frames(AFTER_SECONDS)
    if (next === undefined) {
      // The last one is what stays. A poster may be there after the video; a label over nothing may not.
      to = spoken + frames(LAST_HOLDS)
      if (line.pick.gets === 'label' || to < ends) to = Math.min(ends, Math.max(to, ends - spoken < frames(2) ? ends : to))
    } else if (to > next || (shows(i + 1) && next - to < frames(FACE_SECONDS))) to = next
    const said = bigHeard(line, words, fps)
    if (said === null) return { start, duration: Math.max(1, to - start) }
    let lands = opensAt(words[said], fps) - start - frames(LANDS_SECONDS)
    if (line.pick.gets === 'label') {
      // A label that opens with its big word opens with that: where it stands is read from its first clip.
      if (said === line.from) return { start, duration: Math.max(1, to - start), bigAt: 0 }
      // Half a sentence beside a face says nothing: it comes a moment before the word it is there for.
      const later = Math.max(0, Math.min(lands - frames(LABEL_WAITS), to - start - frames(LABEL_STAYS)))
      start += later
      lands -= later
    } else if (next !== undefined && !person.has(line.pick.id)) {
      const most = start + Math.max(frames(LONGEST), lands + frames(READ_AFTER))
      // Unless the face were back only for a flash.
      if (most + frames(FACE_SECONDS) < (shows(i + 1) ? next : to)) to = most
    }
    const duration = Math.max(1, to - start)
    return { start, duration, bigAt: Math.max(Math.min(frames(SOONEST), Math.floor(duration / 3)), Math.min(lands, duration - frames(SEEN_SECONDS + 2 * LANDS_SECONDS))) }
  })
}

/** The heard word a line's big words begin on: in one put right by hand the one that is most like it. */
function bigHeard(line: TalkLine, words: readonly HeardWord[], fps: number): number | null {
  const big = bigSaid(line.text, line.pick, unsureIn(words, line))
  if (!big) return null
  if (line.pick.words === undefined) return Math.min(line.to, line.from + big.from)
  const at = linesHeard([line.text], [big], words.slice(line.from, line.to + 1), fps)[0]
  return at ? line.from + at.big : null
}

/** The words of a line the transcriber doubted, by their places in it; none in one whose words were put right by hand. */
export const unsureIn = (words: readonly HeardWord[], line: TalkLine): ReadonlySet<number> =>
  new Set(line.pick.words !== undefined ? [] : words.slice(line.from, line.to + 1).flatMap((w) => wordsOf(w.text).map(() => w.unsure === true)).flatMap((is, i) => (is ? [i] : [])))

/** What every line gets, where that is not chosen yet (gets.ts): what was chosen, by 3dit or by the person, stays. */
export function withGets(heard: TalkHeard, ends: Frames, fps: number): TalkHeard {
  if (heard.lines.every((l) => l.pick.gets)) return heard
  const spans = talkTimes({ ...heard, lines: heard.lines.map((l) => ({ ...l, pick: { ...l.pick, gets: 'nothing' as const } })) }, ends, fps)
  const got = getsOf(heard.lines.map((l, i) => ({ text: l.text, from: spans[i].start / fps, to: (spans[i].start + spans[i].duration) / fps, ...wholeOf(heard.words, l.from, l.to), unsure: unsureIn(heard.words, l), ...(l.pick.gets ? { gets: l.pick.gets } : {}) })))
  return { ...heard, lines: heard.lines.map((l, i) => (l.pick.gets ? l : { ...l, pick: { ...l.pick, gets: got[i].gets } })) }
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
/** And for "My words, my photos": the project without the marks on the talk's clips. */
export const typedView = (project: Project): Project => (project.clips.some((c) => c.poster?.talk) ? { ...project, clips: hidden(project.clips, (c) => !c.poster!.talk) } : project)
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

/** Where the talk is over. */
export const talkEnds = (project: Project): Frames => Math.max(0, ...talkClips(project).map(clipEnd))
