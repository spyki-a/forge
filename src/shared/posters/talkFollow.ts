import { captionFrameAt, captionPlayedWindowMs } from '../captions/placement'
import { withSoundOf } from '../edit/propSounds'
import { MAX_SPEED, MIN_SPEED } from '../render/speed'
import { clipEnd, isPropSound, type Clip, type Frames, type Project } from '../timeline'
import { blocksOf, early } from './arrange'
import type { PosterRow } from './build'
import { laidFrom, postersLocked } from './build'
import { typedNow, type HeardWord } from './heard'
import { alikeBut, inputsOf, readInputs } from './inputs'
import { layPosters, withoutEmpty } from './lay'
import { designOf } from './layouts'
import { fromTalkView, goesWith, hearLines, nearEnough, ONE_PICTURE, secondsOfFilm, secondsShown, talkClips, talkClock, talkFiles, talkFilm, talkView, type TalkHeard, type TalkLine } from './talk'
import { personIn, spansOf } from './talkFill'
import type { PosterSpan } from './times'
import type { TalkPick } from './types'
import { bigNow } from './words'

/**
 * The posters of a talk go where its words go. Whatever an edit did to the
 * talk (a cut, a silence taken out, another speed, a piece moved or deleted),
 * each poster stands on its own words afterwards, and one whose words, or whose
 * big words, are no longer said is gone. In the same step as the edit, so one
 * Undo takes both back.
 */

/** What of a clip decides when its words are heard. */
const heardBy = (c: Clip): string => JSON.stringify([c.assetId, c.start, c.inPoint, c.duration, c.speed, c.ramp, c.hold])
const sameTalk = (a: readonly Clip[], b: readonly Clip[]): boolean => a.length === b.length && a.every((c, i) => c === b[i] || heardBy(c) === heardBy(b[i]))

/**
 * Where the pictures begin whose line opens with a word that lasted into a
 * pause of the press: that word is heard before the cut now, and stood behind
 * the pause when they were printed. In 6 of 13 slow talks a poster showed
 * other lips there for half a second, until the next Build.
 */
function printsOpen(project: Project, { words, lines }: TalkHeard): ReadonlyMap<string, Frames> {
  const { fps } = project.settings
  const opens = new Map<string, Frames>()
  const pauses = project.talk?.pauses
  if (!pauses) return opens
  const [talk, all] = [talkClips(project), pictures(project).sort((a, b) => a.start - b.start)]
  for (const { pick, from, to } of lines) {
    const [first, last] = [words[from], words[to]]
    if (!pauses.some((p) => p.asset === first.asset && p.from < first.toMs && p.to > first.fromMs)) continue
    const shown = all.find((c) => c.poster!.line === pick.id)
    const print = shown && project.assets.find((a) => a.id === shown.assetId)!.cutout!
    if (!shown || print?.of !== first.asset) continue
    const ms = secondsShown(shown, print.film!)[0] * 1000
    const under = talk.find((t) => t.assetId === print.of && clipEnd(t) > first.at && captionPlayedWindowMs(t, fps).endMs > ms)
    const at = under && captionFrameAt(under, ms, fps)
    if (at && at < last.at) opens.set(pick.id, at)
  }
  return opens
}

interface Places {
  heard: TalkHeard
  at: Map<string, { line: TalkLine; span: PosterSpan }>
}
function placesOf(project: Project, picks: readonly TalkPick[]): Places {
  let n = 0
  const heard = hearLines(project, picks, () => `new-${n++}`)
  const spans = spansOf(project, heard, printsOpen(project, heard))
  return { heard, at: new Map(heard.lines.map((line, i) => [line.pick.id, { line, span: spans[i] }])) }
}

/**
 * `after`, with the posters of the talk where their words are now: the same
 * project when the talk was not touched or has none. `found`: the project as
 * the gesture found it (the store's `gestureFound`). Every step of a drag is
 * worked out from there, or an edge pulled in and out again loses the posters
 * it passed.
 */
export function talkFollows(before: Project, after: Project, found: Project = before): Project {
  if (!after.talk || !found.talk || before.clips === after.clips || postersLocked(after)) return after
  if (!found.clips.some((c) => c.poster?.talk) && !found.talk.lines.some(byHand)) return after
  if (before.settings.fps !== after.settings.fps || before.transcripts !== after.transcripts || sameTalk(talkClips(before), talkClips(after))) return after
  if (found === before) return follows(before, after)
  const next = follows(found, asFound(found, after))
  // Of what was brought back only what is shown stays, or a drag that ends halfway leaves Upload full of cards nobody made.
  const shown = new Set(next.clips.map((c) => c.assetId))
  const from = new Set(next.assets.flatMap((a) => (a.cutout && shown.has(a.id) ? [a.cutout.of] : [])))
  const had = new Set(after.assets.map((a) => a.id))
  return { ...next, assets: next.assets.filter((a) => had.has(a.id) || shown.has(a.id) || from.has(a.id)) }
}

const sounding = new WeakMap<Project, readonly { clip: Clip; loud: Clip }[]>()
/** The talk's posters as a gesture found them, each as it is and with what its prop sounds like in it. */
function postersOf(found: Project): readonly { clip: Clip; loud: Clip }[] {
  const all = sounding.get(found) ?? found.clips.filter((c) => c.poster?.talk).map((clip) => ({ clip, loud: withSoundOf(found, clip) }))
  sounding.set(found, all)
  return all
}
/** What the steps before this one did to the talk's posters is taken back: their clips, what those show, and what their props sound like. */
function asFound(found: Project, after: Project): Project {
  const there = new Set(after.assets.map((a) => a.id))
  const heard = new Set(after.clips.flatMap((c) => (isPropSound(c) ? [c.forGraphic!] : [])))
  const own = postersOf(found).map(({ clip, loud }) => (heard.has(clip.id) ? clip : loud))
  // With the last of them their tracks went as well, and they stand where they stood.
  const [now, on] = [new Map(after.tracks.map((t) => [t.id, t])), new Set(own.map((c) => c.trackId))]
  const had = new Set(found.tracks.map((t) => t.id))
  const tracks = found.tracks.every((t) => now.has(t.id) || !on.has(t.id)) ? after.tracks : [...found.tracks.flatMap((t) => now.get(t.id) ?? (on.has(t.id) ? [t] : [])), ...after.tracks.filter((t) => !had.has(t.id))]
  return {
    ...after,
    tracks,
    talk: found.talk,
    assets: [...after.assets, ...found.assets.filter((a) => !there.has(a.id) && own.length > 0)],
    clips: [...after.clips.filter((c) => !c.poster?.talk), ...own]
  }
}

/** What somebody chose or typed that goes by the words of its line. */
const byHand = (pick: TalkPick): boolean => pick.words !== undefined || pick.own?.includes('big') === true
/** Of words that were put right by hand those that are still said, and the big words somebody chose where they are now: they are kept by their places. */
function saidNow(pick: TalkPick, was: TalkHeard, before: TalkLine, now: TalkHeard, after: TalkLine): TalkPick {
  if (!byHand(pick)) return pick
  const wordsIn = ({ words }: TalkHeard, { from, to }: TalkLine): HeardWord[] => words.slice(from, to + 1)
  const [had, here] = [wordsIn(was, before), wordsIn(now, after)]
  if (had.length === here.length && had.every((w, i) => w.index === here[i].index)) return pick
  const words = pick.words === undefined ? undefined : typedNow(before.whole, had, here)
  const big = pick.own?.includes('big') ? pick.big : undefined
  const { big: _, own, ...rest } = pick
  const at = big && bigNow(before.whole, words ?? after.whole, big)
  const left = own?.filter((what) => what !== 'big')
  return { ...(!big ? pick : at ? { ...pick, big: at } : { ...rest, ...(left?.length ? { own: left } : {}) }), ...(words === undefined ? {} : { words }) }
}

/** A line without its poster, and not because somebody deleted it: with that mark a Build would leave it away for ever. */
export function notBuilt(pick: TalkPick): TalkPick {
  const { built: _, at: _at, ...rest } = pick
  return rest
}

interface Found {
  picks: readonly TalkPick[]
  own: ReadonlySet<string>
  before: Project
  was: Places
}
const foundAs = new WeakMap<Project, Found>()
/** The project before the edit, read once: every step of a drag is worked out from the same one, and a talk of 25 minutes takes 10 ms to read. */
function readFound(had: Project, picks: readonly TalkPick[]): Found {
  const known = foundAs.get(had)
  if (known?.picks === picks) return known
  // A picture that went with the voice in pieces is one again here, for the engine knows one, and is cut anew behind it (`picturesFollow`).
  const own = withTheVoice(had)
  const before = wholePictures(had, own)
  const found = { picks, own, before, was: placesOf(before, picks) }
  foundAs.set(had, found)
  return found
}

/** One that a hand has moved keeps its length only as far as what comes next on its tracks leaves it room: that is nearer now, and there they lay on each other. */
function leavesRoom(before: Project, after: Project, moved: ReadonlySet<string>): Project {
  const { fps } = after.settings
  const stood = new Map(before.clips.map((c) => [c.id, c]))
  const theirs = after.clips.filter((c) => c.poster?.talk && moved.has(c.poster.line))
  const less = new Map<string, { from: Frames; by: number }>()
  for (const line of new Set(theirs.map((c) => c.poster!.line))) {
    const own = theirs.filter((c) => c.poster!.line === line)
    const from = Math.min(...own.map((c) => c.start))
    const by = Math.min(...own.flatMap((c) => after.clips.flatMap((o) => {
      if (o.trackId !== c.trackId || o.poster?.line === line || o.start <= c.start || o.start + early(fps) >= clipEnd(c)) return []
      // What it lay over before it lies over still.
      const [a, b] = [stood.get(c.id), stood.get(o.id)]
      return a && b && b.start + 2 * early(fps) < clipEnd(a) ? [] : [(o.start - from) / (clipEnd(c) - from)]
    })))
    if (by < 1) less.set(line, { from, by })
  }
  if (less.size === 0) return after
  return { ...after, clips: after.clips.map((c) => {
    const is = c.poster?.talk && less.get(c.poster.line)
    if (!is) return c
    const [start, end] = [c.start, clipEnd(c)].map((at) => is.from + Math.round((at - is.from) * is.by))
    return { ...c, start, duration: Math.max(1, end - start) }
  }) }
}

function follows(had: Project, given: Project): Project {
  if (sameTalk(talkClips(had), talkClips(given))) return given
  const { own, before, was } = readFound(had, given.talk!.lines)
  const after = { ...wholePictures(given, own), talk: given.talk! }
  let now = placesOf(after, after.talk.lines)
  const picks = after.talk.lines.map((pick) => {
    const [a, b] = [was.at.get(pick.id), now.at.get(pick.id)]
    return a && b ? saidNow(pick, was.heard, a.line, now.heard, b.line) : pick
  })
  if (picks.some((pick, i) => pick !== after.talk.lines[i])) now = placesOf(after, picks)
  const { fps } = after.settings
  const stood = new Map(before.clips.map((c) => [c.id, c]))
  const by = (line: string): Frames => now.at.get(line)!.span.start - (was.at.get(line)?.span.start ?? now.at.get(line)!.span.start)
  const blocks = new Map(blocksOf(before.clips.filter((c) => c.poster?.talk), fps).map((b) => [b.line, b]))
  if (blocks.size === 0) return picks.every((pick, i) => pick === after.talk.lines[i]) ? given : { ...given, talk: { ...after.talk, lines: picks } }
  const of = laidFrom({ clips: before.clips.filter((c) => c.poster?.talk) })
  /** Of a poster whose big words are cut out nothing is left that is true, and Build makes it anew. */
  const saysNoMore = (line: string): boolean => {
    const [shown, a, b] = [readInputs(of.get(line)), was.at.get(line), now.at.get(line)]
    const says = ({ line: { whole } }: { line: TalkLine }): boolean => bigNow(shown!.line, whole, shown!.pick.big!) !== null
    return !b || (!!shown?.pick.big && !!a && a.line.text !== b.line.text && says(a) && !says(b))
  }
  const gone = new Set([...blocks.keys()].filter(saysNoMore))
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2 * early(fps)
  const ends = new Map<string, Frames>()
  for (const c of before.clips) if (c.poster?.talk && c.poster.part !== 'ground') ends.set(c.poster.line, Math.max(ends.get(c.poster.line) ?? 0, clipEnd(c)))
  /** What a hand has moved keeps its length and goes as far as its first word does; the rest gets its new time, as Build again gives it. */
  const moved = new Set(picks.flatMap(({ id, at }) => {
    const block = blocks.get(id)
    // A block ends where the next poster begins: one that a hand has put over the end of this one has moved itself, and not this one.
    return block && !gone.has(id) && !(at && near(at.from * fps, block.from) && [block.to, ends.get(id)!].some((to) => near(at.to * fps, to))) ? [id] : []
  }))
  // Nor has the engine to do with one that stands as it stood. An edge that is pulled at the end of a talk changes one of sixty, and to lay them all took most of the time of a step. Those that meet go together: one slides in over the other, and a ground runs on under the next.
  const still = (line: string): boolean => {
    const [a, b, block] = [was.at.get(line), now.at.get(line), blocks.get(line)!]
    if (moved.has(line)) return true
    return !gone.has(line) && !!a && !!b && a.line.pick === b.line.pick && a.line.text === b.line.text && (['start', 'duration', 'bigAt'] as const).every((of) => a.span[of] === b.span[of]) &&
      near(block.from, b.span.start) && near(block.to, b.span.start + b.span.duration)
  }
  let meets: string[] = []
  let until = -Infinity
  const settle = (): void => {
    if (meets.every(still)) for (const line of meets) moved.add(line)
    meets = []
  }
  for (const { line, from, to } of [...blocks.values()].sort((a, b) => a.from - b.from)) {
    if (from > until + 2 * early(fps)) settle()
    meets.push(line)
    until = Math.max(until, to)
  }
  settle()
  const clips = after.clips.flatMap((c): Clip[] => {
    const line = c.poster?.talk && c.poster.line
    if (!line) return [c]
    if (gone.has(line)) return []
    const start = Math.max(0, (stood.get(c.id) ?? c).start + by(line))
    return [start === c.start ? c : { ...c, start }]
  })
  // A time is kept to the thousandth of a second: at the first frame it came out a hair before it, and a saved project with that in it lost the time.
  const lines = picks.map((pick) => (gone.has(pick.id) ? notBuilt(pick) : pick.at && now.at.has(pick.id) && by(pick.id) !== 0 ? { ...pick, at: { ...pick.at, from: Math.max(0, pick.at.from + by(pick.id) / fps), to: pick.at.to + by(pick.id) / fps } } : pick))
  const asMoved: Project = { ...after, clips, talk: { ...after.talk, lines } }

  const rows = picks.flatMap((pick): (PosterRow & { span: PosterSpan })[] => (of.has(pick.id) && !gone.has(pick.id) && !moved.has(pick.id) ? [{ line: now.at.get(pick.id)!.line.text, pick, poster: null, of: of.get(pick.id)!, span: now.at.get(pick.id)!.span }] : []))
  if (rows.length === 0) return leavesRoom(before, withoutEmpty(asMoved), moved)
  // They get it from where they stood before the edit: the engine reads what a poster is from how its clips lie to one another.
  const stands: Project = { ...after, clips: clips.map((c) => (c.poster?.talk && !moved.has(c.poster.line) ? (stood.get(c.id) ?? c) : c)) }
  const talk = { ...after.talk, lines: picks.map((pick, i) => (gone.has(pick.id) || moved.has(pick.id) ? lines[i] : pick)) }
  const laid = layPosters(talkView(stands, talk, rows.map((r) => ({ text: r.line, pick: r.pick as TalkPick })), moved), rows, { prints: new Map(), props: new Map() }, { clock: talkClock(rows.map((r) => r.span), personIn(after, now.heard.lines)) })
  if (laid.done) return leavesRoom(before, fromTalkView(laid.project, stands, talk), moved)
  // Beside a poster that a hand has moved the next one can need more tracks than there can be. Each that has less time now is as much shorter then, or it would stand over the words of the next line.
  const share = new Map(rows.flatMap(({ pick, span }) => {
    const had = was.at.get(pick.id)?.span.duration ?? 0
    return span.duration < had ? [[pick.id, span.duration / had] as const] : []
  }))
  return leavesRoom(before, {
    ...asMoved,
    clips: clips.map((c) => {
      const [less, block] = [c.poster?.talk && share.get(c.poster.line), c.poster?.talk && blocks.get(c.poster.line)]
      if (!less || !block) return c
      const from = block.from + by(c.poster!.line)
      const [start, end] = [from + Math.round((c.start - from) * less), from + Math.round((clipEnd(c) - from) * less)]
      return { ...c, start, duration: Math.max(1, end - start) }
    }),
    talk: { ...asMoved.talk!, lines: lines.map((pick) => (pick.at && share.has(pick.id) ? { ...pick, at: { ...pick.at, to: pick.at.from + (pick.at.to - pick.at.from) * share.get(pick.id)! } } : pick)) }
  }, moved)
}

/* ----------------------------------------------------------- the lips go with the voice */

/** A picture in more pieces than this is printed anew instead, and so is one that would make more than so many of all: each is two more files on ffmpeg's command line. */
const MOST_PIECES = 4
const MOST_CUTS = 30
/** Fewer frames than this are no piece of their own. */
const LEAST_PIECE = 3

/** The pictures of the talk itself on its posters. */
function pictures(project: Project): Clip[] {
  if (!project.clips.some((c) => c.poster?.talk && c.poster.part === 'picture')) return []
  const files = talkFiles(project)
  const own = new Set(project.assets.flatMap((a) => (a.cutout?.film && files.has(a.cutout.of) ? [a.id] : [])))
  return project.clips.filter((c) => c.poster?.talk && c.poster.part === 'picture' && own.has(c.assetId))
}
/** Those that do not show what is under them; without `still` only those whose lips are wrong. */
function behind(project: Project, still = true): Clip[] {
  const all = pictures(project)
  if (all.length === 0) return []
  const talk = talkFilm(project)
  const prints = new Map(project.assets.map((a) => [a.id, a.cutout]))
  return all.filter((c) => {
    const { of, film } = prints.get(c.assetId)!
    const under = talk.under(of, c.start, clipEnd(c))
    // Behind the end of the video nothing is said, and a Build would print nothing for it.
    return under !== null && !goesWith(c, film!, under, talk.said(c.poster!.line), project.settings.fps, still)
  })
}
/** The lines whose picture goes with the voice: one a hand has put elsewhere stays as it was put. One that was cut here goes with it even where its print lacks some frames, or each of its pieces is taken for a picture by itself, and at the next edit they lie on one another. */
function withTheVoice(project: Project): ReadonlySet<string> {
  const [all, off] = [pictures(project), new Set(behind(project, false).map((c) => c.poster!.line))]
  const cut = (c: Clip): boolean => all.some((next) => next.id === `${c.id}-1` && next.start === clipEnd(c))
  return new Set(all.flatMap((c) => (off.has(c.poster!.line) && !cut(c) ? [] : [c.poster!.line])))
}

const counted = new WeakMap<readonly Clip[], { of: readonly unknown[]; now: ReadonlySet<string> }>()
/**
 * The lines whose poster or label shows something else than it would be made
 * with now: words that were cut out, a choice that was changed since, a place
 * the face has taken, or the person with other lips than are heard. None right
 * after a Build.
 */
export function linesBehind(project: Project): ReadonlySet<string> {
  // Asked at every look at the window, and what decides it changes at an edit.
  const of = [project.assets, project.transcripts, project.talk, project.tracks, project.settings]
  const had = counted.get(project.clips)
  if (had && of.every((one, i) => one === had.of[i])) return had.now
  const made = laidFrom({ clips: project.clips.filter((c) => c.poster?.talk) })
  const lines = made.size > 0 && project.talk ? hearLines(project, project.talk.lines, () => '').lines : []
  const now = new Set(behind(project).map((c) => c.poster!.line))
  const said = new Map(lines.map((l) => [l.pick.id, l]))
  for (const [line, was] of made) {
    const is = said.get(line)
    if (!is || is.pick.gets === 'nothing' || !alikeBut(was, inputsOf(is.text, is.pick, project.settings), 'seconds')) now.add(line)
  }
  counted.set(project.clips, { of, now })
  return now
}
export const talkBehind = (project: Project): number => linesBehind(project).size

/** What is said of them at the foot of an Export, and a shorter one at the page's own, of those only that `but` has not. */
export function behindNote(project: Project, { onPage = false, but = new Set() }: { onPage?: boolean; but?: ReadonlySet<string> } = {}): string | null {
  const lines = new Set([...linesBehind(project)].filter((line) => !but.has(line)))
  if (lines.size === 0) return null
  const labels = new Set(project.clips.flatMap((c) => (c.poster && lines.has(c.poster.line) && designOf(c.poster.design)?.layout.live ? [c.poster.line] : []))).size
  const what = labels === 0 ? 'poster' : labels === lines.size ? 'label' : 'posters and labels'
  return `${lines.size} ${lines.size === 1 ? `${what} is` : `${what}${what.endsWith('s') ? '' : 's'} are`} from before your last change. Press Build again${onPage ? '' : ' in My video'}.`
}

/** All of a clip that the pieces of one picture have in common. */
function common({ id: _, start: _s, duration: _d, inPoint: _i, speed: _v, transitionIn: _t, ...rest }: Clip): string {
  return JSON.stringify(rest)
}
/** The pictures of these lines each in one piece, as they were laid. */
export function wholePictures(project: Project, lines: ReadonlySet<string>): Project {
  const whole = new Map<string, Clip | null>()
  const open = new Map<string, Clip>()
  for (const c of pictures(project).filter((p) => lines.has(p.poster!.line)).sort((a, b) => a.start - b.start)) {
    const key = common(c)
    const had = open.get(key)
    if (!had || clipEnd(had) !== c.start) {
      open.set(key, c)
      continue
    }
    const longer = { ...had, duration: had.duration + c.duration }
    open.set(key, longer)
    whole.set(longer.id, longer)
    whole.set(c.id, null)
  }
  return whole.size === 0 ? project : { ...project, clips: project.clips.flatMap((c) => (whole.has(c.id) ? (whole.get(c.id) ?? []) : [c])) }
}

/** One picture in the pieces of its print that show what is under it. What the print has not is held a moment or runs on, and `talkBehind` counts it. */
function inPieces(clip: Clip, print: readonly number[], under: readonly number[], fps: number): Clip[] | null {
  // The last poster holds on after the video: there it goes on as it went.
  const over = Math.min(clip.duration, under.length)
  const at = (i: number): number => under[i]
  const goes = (shows: number, i: number): boolean => Math.abs(shows - at(i)) <= nearEnough(under, i, fps)
  const pieces: { from: Frames; inPoint: Frames; speed: number }[] = []
  for (let i = 0; i < over; ) {
    let j = 0
    for (let k = 1; k < print.length; k++) if (Math.abs(print[k] - at(i)) < Math.abs(print[j] - at(i)) - 1e-9) j = k
    if (!goes(print[j], i)) {
      i++
      continue
    }
    const step = (all: (n: number) => number, n: number, last: number): number => (n < last ? all(n + 1) - all(n) : all(n) - all(n - 1))
    const ratio = step(at, i, under.length - 1) / step((n) => print[n], j, print.length - 1)
    const fits = (speed: number): number => {
      let n = 1
      while (i + n < over && goes(print[Math.min(print.length - 1, Math.floor(j + n * speed + 1e-6))], i + n)) n++
      return n
    }
    // As fast as the print where that will do, and else at the speed the talk has here now.
    const speeds = [1, ...(Number.isFinite(ratio) && ratio >= MIN_SPEED && ratio <= MAX_SPEED ? [Math.round(ratio * 1e4) / 1e4] : [])]
    const speed = speeds.reduce((a, b) => (fits(b) > fits(a) + 1 ? b : a))
    const long = fits(speed)
    if (long >= LEAST_PIECE || i + long >= over || pieces.length === 0) pieces.push({ from: i, inPoint: j, speed })
    i += long
  }
  if (pieces.length === 0) return null
  // What slides in needs the frames it slides for.
  const least = clip.transitionIn?.durationFrames ?? 0
  const [first] = pieces
  /** So many frames before the first one of the print. A frame is not seen. */
  const lacks = first.from - (first.inPoint - (print[first.inPoint] - at(first.from)) * fps) / first.speed
  const until = Math.max(Math.ceil(lacks / (1 - MIN_SPEED)), least + 1)
  if (lacks > ONE_PICTURE && until < (pieces[1]?.from ?? clip.duration)) {
    // It is slower until it has caught up, and as short a while as can be.
    const there = (until - lacks) * first.speed
    pieces[0] = { ...first, from: until, inPoint: Math.round(there) }
    pieces.unshift({ from: 0, inPoint: 0, speed: Math.max(MIN_SPEED, Math.round((there / until) * 1e4) / 1e4) })
  } else pieces[0] = { ...first, from: 0, inPoint: Math.max(0, Math.round(first.inPoint - first.from * first.speed)) }
  while (pieces.length > 1 && pieces[1].from <= least) {
    const [, second] = pieces
    const from = least + 1
    if (from < (pieces[2]?.from ?? clip.duration)) pieces[1] = { ...second, from, inPoint: Math.round(second.inPoint + (from - second.from) * second.speed) }
    else pieces.splice(1, 1)
  }
  const { transitionIn, speed: _, ...rest } = clip
  return pieces.map(({ from, inPoint, speed }, n): Clip => ({
    ...rest, id: n === 0 ? clip.id : `${clip.id}-${n}`, start: clip.start + from, duration: (pieces[n + 1]?.from ?? clip.duration) - from, inPoint,
    ...(speed === 1 ? {} : { speed }), ...(n === 0 && transitionIn ? { transitionIn } : {})
  }))
}

/** The pictures of these lines, each showing what is under it now, as far as its print has it. */
export function cutPictures(given: Project, lines: ReadonlySet<string>): Project {
  if (lines.size === 0) return given
  const project = wholePictures(given, lines)
  const { fps } = project.settings
  const talk = talkFilm(project)
  const prints = new Map(project.assets.map((a) => [a.id, a.cutout]))
  const taken = new Set(project.clips.map((c) => c.id))
  let left = MOST_CUTS - (pictures(project).length - new Set(pictures(project).map((c) => `${c.poster!.line} ${c.assetId}`)).size)
  const cut = new Map<string, Clip[]>()
  for (const c of pictures(project)) {
    const { of, film } = prints.get(c.assetId)!
    const under = lines.has(c.poster!.line) && film!.fps === fps ? talk.under(of, c.start, clipEnd(c)) : null
    const pieces = under && inPieces(c, secondsOfFilm(film!), secondsOfFilm(under), fps)
    if (!pieces || pieces.length > MOST_PIECES || pieces.length - 1 > left || pieces.slice(1).some((p) => taken.has(p.id))) continue
    left -= pieces.length - 1
    cut.set(c.id, pieces)
  }
  const had = new Map(given.clips.map((c) => [c.id, c]))
  const clips = project.clips.flatMap((c) => (cut.get(c.id) ?? [c]).map((p) => {
    const was = had.get(p.id)
    return was && JSON.stringify(was) === JSON.stringify(p) ? was : p
  }))
  return clips.length === given.clips.length && clips.every((c, i) => c === given.clips[i]) ? given : { ...project, clips }
}

/**
 * After an edit of the talk the posters stand with their words again
 * (`talkFollows`), and here the person on them says those words: the moving
 * picture is cut where the talk was, and each piece put where its frames are
 * said now. In the same step, so one Undo takes both back; nothing is printed
 * for it.
 */
export function picturesFollow(before: Project, after: Project, found: Project = before): Project {
  if (!after.talk || before.clips === after.clips || before.settings.fps !== after.settings.fps || pictures(after).length === 0 || postersLocked(after)) return after
  if (sameTalk(talkClips(before), talkClips(after))) return after
  return cutPictures(after, foundAs.get(found)?.own ?? withTheVoice(found))
}
