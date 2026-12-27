import type { Clip, Frames, Project } from '../timeline'
import { blocksOf, early } from './arrange'
import type { PosterRow } from './build'
import { laidFrom, postersLocked } from './build'
import { layPosters } from './lay'
import { fromTalkView, hearLines, talkClips, talkClock, talkEnds, talkTimes, talkView } from './talk'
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

function placesOf(project: Project): Map<string, { text: string; span: PosterSpan }> {
  let n = 0
  const heard = hearLines(project, project.talk!.lines, () => `new-${n++}`)
  const spans = talkTimes(heard, talkEnds(project), project.settings.fps)
  return new Map(heard.lines.map((l, i) => [l.pick.id, { text: l.text, span: spans[i] }]))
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

/** What the steps before this one did to the talk's posters is taken back: their clips, and what those show. */
function asFound(found: Project, after: Project): Project {
  const there = new Set(after.assets.map((a) => a.id))
  const own = found.clips.filter((c) => c.poster?.talk)
  return {
    ...after,
    talk: found.talk,
    assets: [...after.assets, ...found.assets.filter((a) => !there.has(a.id) && own.length > 0)],
    clips: [...after.clips.filter((c) => !c.poster?.talk), ...own]
  }
}

function follows(before: Project, given: Project): Project {
  const after = { ...given, talk: given.talk! }
  if (sameTalk(talkClips(before), talkClips(after))) return given
  const [was, now] = [placesOf({ ...before, talk: after.talk }), placesOf(after)]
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
  const lines = after.talk.lines.map((pick) => (pick.at && now.has(pick.id) ? { ...pick, at: { ...pick.at, from: pick.at.from + by(pick.id) / fps, to: pick.at.to + by(pick.id) / fps } } : pick))
  const asMoved: Project = { ...after, clips: moved, talk: { ...after.talk, lines } }

  const of = laidFrom({ clips: moved.filter((c) => c.poster?.talk) })
  const rows = after.talk.lines.flatMap((pick): (PosterRow & { span: PosterSpan })[] => {
    const at = now.get(pick.id)
    return at && of.has(pick.id) && !byHand.has(pick.id) ? [{ line: at.text, pick, poster: null, of: of.get(pick.id)!, span: at.span }] : []
  })
  if (rows.length === 0) return asMoved
  // They get it from where they stood before the edit: the engine reads what a poster is from how its clips lie to one another.
  const stands: Project = { ...after, clips: moved.map((c) => (c.poster?.talk && !byHand.has(c.poster.line) ? (stood.get(c.id) ?? c) : c)) }
  const laid = layPosters(talkView(stands, after.talk, rows.map((r) => ({ text: r.line, pick: r.pick as TalkPick })), byHand), rows, { prints: new Map(), props: new Map() }, { clock: talkClock(rows.map((r) => r.span), new Set()) })
  if (!laid.done) return asMoved
  const back = fromTalkView(laid.project, stands, after.talk)
  const at = new Map(lines.map((pick) => [pick.id, pick]))
  return { ...back, talk: { ...back.talk!, lines: back.talk!.lines.map((pick) => (byHand.has(pick.id) ? at.get(pick.id)! : pick)) } }
}
