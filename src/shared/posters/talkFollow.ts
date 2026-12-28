import { withSoundOf } from '../edit/propSounds'
import { MAX_SPEED, MIN_SPEED } from '../render/speed'
import { clipEnd, isPropSound, type Clip, type Frames, type Project } from '../timeline'
import { blocksOf, early } from './arrange'
import type { PosterRow } from './build'
import { laidFrom, postersLocked } from './build'
import { layPosters } from './lay'
import { fromTalkView, goesWith, hearLines, nearEnough, secondsOfFilm, talkClips, talkClock, talkFiles, talkFilm, talkView } from './talk'
import { personIn, spansOf } from './talkFill'
import type { PosterSpan } from './times'
import type { TalkPick } from './types'

/**
 * The posters of a talk go where its words go. Whatever an edit did to the
 * talk (a cut, a silence taken out, another speed, a piece moved or deleted),
 * each poster stands on its own words afterwards, and one whose words are no
 * longer said is gone. In the same step as the edit, so one Undo takes both back.
 */

/** What of a clip decides when its words are heard. */
const heardBy = (c: Clip): string => JSON.stringify([c.assetId, c.start, c.inPoint, c.duration, c.speed, c.ramp, c.hold])
const sameTalk = (a: readonly Clip[], b: readonly Clip[]): boolean => a.length === b.length && a.every((c, i) => c === b[i] || heardBy(c) === heardBy(b[i]))

function placesOf(project: Project): { at: Map<string, { text: string; span: PosterSpan }>; person: ReadonlySet<string> } {
  let n = 0
  const heard = hearLines(project, project.talk!.lines, () => `new-${n++}`)
  const spans = spansOf(project, heard)
  return { at: new Map(heard.lines.map((l, i) => [l.pick.id, { text: l.text, span: spans[i] }])), person: personIn(project, heard.lines) }
}

/**
 * `after`, with the posters of the talk where their words are now: the same
 * project when the talk was not touched or has none. `found`: the project as
 * the gesture found it (the store's `gestureFound`). Every step of a drag is
 * worked out from there, or an edge pulled in and out again loses the posters
 * it passed.
 */
export function talkFollows(before: Project, after: Project, found: Project = before): Project {
  if (!after.talk || !found.talk || before.clips === after.clips || !found.clips.some((c) => c.poster?.talk) || postersLocked(after)) return after
  if (before.settings.fps !== after.settings.fps || before.transcripts !== after.transcripts || sameTalk(talkClips(before), talkClips(after))) return after
  if (found === before) return follows(before, after)
  const next = follows(found, asFound(found, after))
  // Of what was brought back only what is shown stays, or a drag that ends halfway leaves Upload full of cards nobody made.
  const shown = new Set(next.clips.map((c) => c.assetId))
  const from = new Set(next.assets.flatMap((a) => (a.cutout && shown.has(a.id) ? [a.cutout.of] : [])))
  const had = new Set(after.assets.map((a) => a.id))
  return { ...next, assets: next.assets.filter((a) => had.has(a.id) || shown.has(a.id) || from.has(a.id)) }
}

/** What the steps before this one did to the talk's posters is taken back: their clips, what those show, and what their props sound like. */
function asFound(found: Project, after: Project): Project {
  const there = new Set(after.assets.map((a) => a.id))
  const heard = new Set(after.clips.flatMap((c) => (isPropSound(c) ? [c.forGraphic!] : [])))
  const own = found.clips.filter((c) => c.poster?.talk).map((c) => (heard.has(c.id) ? c : withSoundOf(found, c)))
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

/** A line without its poster, and not because somebody deleted it: with that mark a Build would leave it away for ever. */
export function notBuilt(pick: TalkPick): TalkPick {
  const { built: _, at: _at, ...rest } = pick
  return rest
}

function follows(had: Project, given: Project): Project {
  if (sameTalk(talkClips(had), talkClips(given))) return given
  // A picture that went with the voice in pieces is one again here, for the engine knows one, and is cut anew behind it (`picturesFollow`).
  const own = withTheVoice(had)
  const [before, after] = [wholePictures(had, own), { ...wholePictures(given, own), talk: given.talk! }]
  const [{ at: was }, { at: now, person }] = [placesOf({ ...before, talk: after.talk }), placesOf(after)]
  const { fps } = after.settings
  const stood = new Map(before.clips.map((c) => [c.id, c]))
  const by = (line: string): Frames => now.get(line)!.span.start - (was.get(line)?.span.start ?? now.get(line)!.span.start)
  const blocks = new Map(blocksOf(before.clips.filter((c) => c.poster?.talk), fps).map((b) => [b.line, b]))
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2 * early(fps)
  /** What a hand has moved keeps its length and goes as far as its first word does; the rest gets its new time, as Build again gives it. */
  const byHand = new Set(after.talk.lines.flatMap(({ id, at }) => {
    const block = blocks.get(id)
    return block && now.has(id) && !(at && near(at.from * fps, block.from) && near(at.to * fps, block.to)) ? [id] : []
  }))
  const moved = after.clips.flatMap((c): Clip[] => {
    const line = c.poster?.talk && c.poster.line
    if (!line) return [c]
    if (!now.has(line)) return []
    const start = Math.max(0, (stood.get(c.id) ?? c).start + by(line))
    return [start === c.start ? c : { ...c, start }]
  })
  const lines = after.talk.lines.map((pick) => (!now.has(pick.id) && blocks.has(pick.id) ? notBuilt(pick) : pick.at && now.has(pick.id) ? { ...pick, at: { ...pick.at, from: pick.at.from + by(pick.id) / fps, to: pick.at.to + by(pick.id) / fps } } : pick))
  const asMoved: Project = { ...after, clips: moved, talk: { ...after.talk, lines } }

  const of = laidFrom({ clips: moved.filter((c) => c.poster?.talk) })
  const rows = after.talk.lines.flatMap((pick): (PosterRow & { span: PosterSpan })[] => {
    const at = now.get(pick.id)
    return at && of.has(pick.id) && !byHand.has(pick.id) ? [{ line: at.text, pick, poster: null, of: of.get(pick.id)!, span: at.span }] : []
  })
  if (rows.length === 0) return asMoved
  // They get it from where they stood before the edit: the engine reads what a poster is from how its clips lie to one another.
  const stands: Project = { ...after, clips: moved.map((c) => (c.poster?.talk && !byHand.has(c.poster.line) ? (stood.get(c.id) ?? c) : c)) }
  const laid = layPosters(talkView(stands, after.talk, rows.map((r) => ({ text: r.line, pick: r.pick as TalkPick })), byHand), rows, { prints: new Map(), props: new Map() }, { clock: talkClock(rows.map((r) => r.span), person) })
  if (!laid.done) return asMoved
  const back = fromTalkView(laid.project, stands, after.talk)
  const at = new Map(lines.map((pick) => [pick.id, pick]))
  return { ...back, talk: { ...back.talk!, lines: back.talk!.lines.map((pick) => (byHand.has(pick.id) ? at.get(pick.id)! : pick)) } }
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
/** Those that do not show what is under them. */
function behind(project: Project): Clip[] {
  const all = pictures(project)
  if (all.length === 0) return []
  const talk = talkFilm(project)
  const prints = new Map(project.assets.map((a) => [a.id, a.cutout]))
  return all.filter((c) => {
    const { of, film } = prints.get(c.assetId)!
    const under = talk.under(of, c.start, clipEnd(c))
    // Behind the end of the video nothing is said, and a Build would print nothing for it.
    return under !== null && !goesWith(c, film!, under, talk.said(c.poster!.line), project.settings.fps)
  })
}
/** The lines whose picture goes with the voice: one a hand has put elsewhere stays as it was put. One that was cut here goes with it even where its print lacks some frames, or each of its pieces is taken for a picture by itself, and at the next edit they lie on one another. */
function withTheVoice(project: Project): ReadonlySet<string> {
  const [all, off] = [pictures(project), new Set(behind(project).map((c) => c.poster!.line))]
  const cut = (c: Clip): boolean => all.some((next) => next.id === `${c.id}-1` && next.start === clipEnd(c))
  return new Set(all.flatMap((c) => (off.has(c.poster!.line) && !cut(c) ? [] : [c.poster!.line])))
}

const counted = new WeakMap<readonly Clip[], { of: readonly unknown[]; now: number }>()
/** How many posters show the person as they were before a cut, with frames their print has not: Build again prints them anew. */
export function talkBehind(project: Project): number {
  // Asked at every look at the window, and what decides it changes at an edit.
  const of = [project.assets, project.transcripts, project.talk?.of, project.tracks, project.settings.fps]
  const had = counted.get(project.clips)
  if (had && of.every((one, i) => one === had.of[i])) return had.now
  const now = new Set(behind(project).map((c) => c.poster!.line)).size
  counted.set(project.clips, { of, now })
  return now
}

/** What is said of them at the foot of an Export, and a shorter one at the page's own. */
export const behindNote = (n: number, onPage = false): string | null =>
  n === 0 ? null : `${n === 1 ? '1 poster is' : `${n} posters are`} from before your last cut. Press Build again${onPage ? '' : ' in My video'}.`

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
  const here = (i: number): number => Math.min(i, under.length - 1)
  const at = (i: number): number => under[here(i)]
  const goes = (shows: number, i: number): boolean => Math.abs(shows - at(i)) <= nearEnough(under, here(i), fps)
  const pieces: { from: Frames; inPoint: Frames; speed: number }[] = []
  for (let i = 0; i < clip.duration; ) {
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
      while (i + n < clip.duration && goes(print[Math.min(print.length - 1, Math.floor(j + n * speed + 1e-6))], i + n)) n++
      return n
    }
    // As fast as the print where that will do, and else at the speed the talk has here now.
    const speeds = [1, ...(Number.isFinite(ratio) && ratio >= MIN_SPEED && ratio <= MAX_SPEED ? [Math.round(ratio * 1e4) / 1e4] : [])]
    const speed = speeds.reduce((a, b) => (fits(b) > fits(a) + 1 ? b : a))
    const long = fits(speed)
    if (long >= LEAST_PIECE || i + long >= clip.duration || pieces.length === 0) pieces.push({ from: i, inPoint: j, speed })
    i += long
  }
  if (pieces.length === 0) return null
  // What slides in needs the frames it slides for.
  const least = clip.transitionIn?.durationFrames ?? 0
  const [first] = pieces
  if (first.inPoint < first.from * first.speed - 1) {
    // The print begins later than this: it is a little slower until it has caught up.
    const until = Math.min(Math.max(first.from, least + 1), clip.duration - 1)
    const there = first.inPoint + (until - first.from) * first.speed
    const speed = Math.max(MIN_SPEED, Math.round((there / until) * 1e4) / 1e4)
    pieces[0] = { ...first, from: until, inPoint: Math.round(there) }
    pieces.unshift({ from: 0, inPoint: Math.max(0, Math.round(there - until * speed)), speed })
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
  return cutPictures(after, withTheVoice(found))
}
