import { sourceMsAt } from '../reframe/frameMap'
import type { UnitRect } from '../reframe/types'
import type { Frames, Project } from '../timeline'
import { bigSaid, needNobody, withPerson } from './gets'
import { facesDuring, labelPlaces, labelsFor, type LabelAt } from './label'
import { designOf, LABELS } from './layouts'
import { fillPicks, without, type PosterSetting } from './pick'
import { placePoster, type KnownPicture, type PlacedPart } from './place'
import { propsFor } from './pictures'
import { afterTalk, talkClips, talkEnds, talkFiles, talkTimes, unsureIn, type TalkHeard, type TalkLine } from './talk'
import type { PosterSpan } from './times'
import type { PosterPicture, TalkPick } from './types'

/**
 * What each line of a talk that gets a poster or a label is made of: its big
 * words, its picture and its design, or for a label its place beside the face.
 * As on the typed page a choice stays once it was made, by 3dit or by the
 * person; what is not chosen yet goes round it.
 */

/** What was seen of the video while a line is said. */
export interface TalkEyes {
  /** The video itself as that line's picture. Null: nobody has looked yet. */
  me(line: TalkLine): PosterPicture | null
  /** The room each head takes from the line's first frame to its last, in shares of the upright picture. Null: nobody has looked yet. */
  heads(line: TalkLine): readonly UnitRect[] | null
}

/** The lines whose poster has the person themselves in it. */
export function personIn(project: Project, lines: readonly TalkLine[]): ReadonlySet<string> {
  const files = talkFiles(project)
  return new Set(lines.flatMap(({ pick }) => {
    const shows = pick.gets === 'poster' ? (pick.pictures ?? []).slice(0, designOf(pick.design ?? '')?.layout.pictures ?? 3) : []
    return shows.some((p) => 'asset' in p && files.has(p.asset)) ? [pick.id] : []
  }))
}
export const spansOf = (project: Project, heard: TalkHeard, opens?: ReadonlyMap<string, Frames>): PosterSpan[] => talkTimes(heard, talkEnds(project), project.settings.fps, personIn(project, heard.lines), afterTalk(project), opens)

/** A label's own picture: the thing its words name, and none that is only a feeling. */
export const labelPicture = (text: string, pick: TalkPick, unsure?: ReadonlySet<number>): PosterPicture[] => {
  if (pick.pictures && pick.own?.includes('pictures')) return pick.pictures
  const big = bigSaid(text, pick, unsure)
  const prop = big && propsFor(text, big).find((p) => p.sure && p.thing)
  return prop ? [{ prop: prop.prop }] : []
}

/** A label's words and picture in one of its designs, or null where they do not fit. */
export function labelIn(line: TalkLine, pictures: readonly PosterPicture[], design: string, setting: PosterSetting, unsure?: ReadonlySet<number>): PlacedPart[] | null {
  const big = bigSaid(line.text, line.pick, unsure)
  const known = pictures.flatMap((p): KnownPicture[] => {
    const one = setting.known(p)
    return one && one !== 'gone' ? [one] : []
  })
  const got = big && placePoster({ line: line.text, big, design, pictures: known, look: setting.look, canvas: setting.canvas, measure: setting.measure, spoken: setting.spoken })
  return got && got.ok ? got.poster.parts : null
}

/** Where a label of these words touches no face for as long as it stands. */
export function labelRoom(project: Project, line: TalkLine, span: PosterSpan, setting: PosterSetting, heads: readonly UnitRect[], unsure?: ReadonlySet<number>): LabelAt[] {
  const { fps } = project.settings
  const during = { from: span.start, to: span.start + span.duration }
  const faces = facesDuring(project, talkClips(project), during, setting.canvas, () => heads, (clip, frame: Frames) => sourceMsAt(clip, fps, frame - clip.start))
  const pictures = labelPicture(line.text, line.pick, unsure)
  return labelPlaces((design) => labelIn(line, pictures, design, setting, unsure), faces, setting.canvas.height)
}

const isLabel = (design: string | undefined): boolean => LABELS.some((l) => l.id === design?.split('.')[0])

/**
 * Every line with what it lacks: the same object while it lacks nothing, or what
 * it lacks waits for a look at the video. What needs nobody's face comes at once,
 * and the rest from the top as far as the video was looked at; each goes round
 * those that are there, and none is changed by what comes after it. What a line
 * gets is not touched: one that no design holds, or that has no room beside the
 * face, lacks a design, and is looked at again the next time.
 */
export function fillTalk(project: Project, heard: TalkHeard, setting: PosterSetting, eyes: TalkEyes): TalkHeard {
  const next = new Map<string, TalkPick>()
  const doubt = new Map(heard.lines.map((l) => [l.pick.id, unsureIn(heard.words, l)]))
  /** Its big words, and nothing that belongs to the other kind. */
  const ready = (line: TalkLine): TalkPick => {
    const { pick, text } = line
    const wrong = pick.design !== undefined && isLabel(pick.design) !== (pick.gets === 'label')
    const own = pick.own?.filter((what) => what !== 'design')
    const left: TalkPick = wrong ? { ...without(pick, 'design', ...(pick.own?.includes('pictures') ? [] : (['pictures'] as const))), id: pick.id, said: pick.said, ...(own?.length ? { own } : { own: undefined }) } : pick
    if (left.own?.includes('big')) return left
    const big = bigSaid(text, {}, doubt.get(pick.id))
    return !big || (left.big?.from === big.from && left.big.count === big.count) ? left : { ...left, big }
  }

  /* ---- posters: who is on one goes by the one before it */
  const posters = heard.lines.filter((l) => l.pick.gets === 'poster')
  const texts = posters.map((l) => l.text)
  const picks = posters.map(ready)
  const nobody = needNobody(texts, picks, setting)
  const first = fillPicks(texts, picks, setting, (i) => nobody[i])
  const unseen = posters.findIndex((l, i) => !nobody[i] && eyes.me(l) === null)
  const until = unseen < 0 ? posters.length : unseen
  for (const pick of fillPicks(texts, withPerson(texts, first, (i) => eyes.me(posters[i]), setting, until), setting, (i) => i < until)) next.set(pick.id, pick as TalkPick)

  /* ---- labels: one place for all of them, that of those above where it holds most */
  const spans = spansOf(project, heard)
  const labels = heard.lines.flatMap((line, i) => (line.pick.gets === 'label' ? [{ line: { ...line, pick: ready(line) }, span: spans[i], heads: eyes.heads(line) }] : []))
  const far = labels.findIndex((l) => l.heads === null)
  const rooms: LabelAt[][] = []
  labels.slice(0, far < 0 ? undefined : far).forEach(({ line, span, heads }) => {
    const { pick, text } = line
    const room = labelRoom(project, line, span, setting, heads!, doubt.get(pick.id))
    rooms.push(room)
    const at = room.find((r) => r.design === pick.design) ?? (pick.own?.includes('design') ? undefined : labelsFor(rooms).at(-1))
    const pictures = at && !at.bare ? labelPicture(text, pick, doubt.get(pick.id)) : pick.own?.includes('pictures') ? pick.pictures! : []
    next.set(pick.id, at ? { ...pick, design: at.design, pictures } : pick.own?.includes('design') ? pick : (without(pick, 'design') as TalkPick))
  })
  const lines = heard.lines.map((l) => {
    const pick = next.get(l.pick.id)
    return !pick || JSON.stringify(pick) === JSON.stringify(l.pick) ? l : { ...l, pick }
  })
  return lines.every((l, i) => l === heard.lines[i]) ? heard : { ...heard, lines }
}

/** Every line with the heads that were found while it is said: the captions stand under them, in the window and in the file, with this page open or not. */
export function withHeads(heard: TalkHeard, headsOf: (line: TalkLine) => readonly UnitRect[] | null): TalkHeard {
  const short = (v: number): number => Math.round(v * 1e4) / 1e4
  const lines = heard.lines.map((l) => {
    const heads = l.pick.gets === 'nothing' ? null : headsOf(l)?.map(({ x, y, width, height }) => ({ x: short(x), y: short(y), width: short(width), height: short(height) }))
    return !heads || JSON.stringify(heads) === JSON.stringify(l.pick.heads) ? l : { ...l, pick: { ...l.pick, heads } }
  })
  return lines.every((l, i) => l === heard.lines[i]) ? heard : { ...heard, lines }
}
