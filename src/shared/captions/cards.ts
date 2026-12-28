import { SYSTEM_FONT_FAMILIES } from '../assets/catalog'
import type { TalkPick } from '../posters/types'
import { wordsOf } from '../posters/words'
import { spokenRoom } from '../render/textLayout'
import { textInkReach, textStyleById } from '../render/textStyle'
import { clipsOnTrack, framesToSeconds, type Clip, type Frames, type Project, type Track } from '../timeline'
import { endsSentence, type Transcript, type Word } from '../transcript'
import { CAPTION_MARGIN, REFERENCE_HEIGHT, type AssOptions } from './ass'
import { captionLookStyles, familyWidth } from './looks'
import { captionFrameAt, captionPlayedWindowMs } from './placement'
import { LEAST_SECONDS, wordsBetween } from './quiet'
import type { CaptionStyle } from './style'
import { saidTyped, type SaidAt } from './typed'

/**
 * The captions of a talk My video has heard: each card is one row (R93). A
 * card of two or three rows grows upwards from its place, and over a person who
 * talks into a phone that is the mouth, the nose and the eyes.
 *
 * Two painters draw captions, and each wraps by itself: libass in the file, the
 * text painter in the window and in a drawn export. So neither is asked. The
 * words are divided here, once, by the widths in the face's own file, and each
 * route is handed a project in which every card is a sentence of its own: they
 * group, light and time it as they always did, and are told that it is one row
 * (`TextSpec.oneRow`, `AssOptions.oneRow`).
 */

/** The advance of a text in ems by a face's own file (fontMetrics.ts `advanceReader`), or undefined for a face nobody has read. */
export type FontMeasure = NonNullable<AssOptions['fontMeasure']>

/** What every route draws the captions from. */
export interface CaptionsTold {
  project: Project
  /** Each card is one row, however its painter measures it. */
  oneRow: boolean
}

/** libass and the painter leave kerning out or in, round the size to a pixel each its own way, and a face may be drawn wider the smaller it is: a card that just fits on one of them would not on the other. */
const ROOM = 0.985
/**
 * About how wide a letter is in Anton, in ems, and in another face by its
 * `familyWidth`: for a face nobody has read, or a letter it has not got. Over
 * nine texts in every face of the library this gives between 0.97 and 1.35 of
 * what they are.
 */
const lettersOf = (text: string, family: string): number => {
  let sum = 0
  for (const letter of text) {
    // As wide as it is high whatever the face: Chinese, Japanese, Korean, a picture.
    if (/[\u2e80-\ud7ff\uf900-\ufaff\uff00-\uffef]|\p{Extended_Pictographic}/u.test(letter)) sum += 1.1
    else if (!/\p{M}/u.test(letter)) sum += familyWidth(family) * (letter === ' ' ? 0.23 : /[iIl1.,:;'’!|()-]/.test(letter) ? 0.25 : /[mwMW%@&]/.test(letter) ? 0.7 : 0.47)
  }
  return sum
}

/** Of a word that was cut in two so much is that word still, as for its line (posters/heard.ts). */
const HEARD_MS = 150
/** After so long a rest, in seconds, something else begins: a card would stand there and wait for its last word. */
const RESTS = 0.7
/** For so long a card holds on until the next one comes, in seconds: one that blinks off between two words is looked at and not read. */
const HOLDS = 0.5

const seconds = (frames: Frames, fps: number): number => framesToSeconds(frames, fps)

/* ------------------------------------------------------------------- the words */

/** A word as a card shows it, where it is heard on the timeline: over a gap (`run`), or a poster that has the words, no card goes on. */
interface Told extends SaidAt {
  /** A card ends with it: the line, the sentence or the take does. */
  last: boolean
}

const sentences = new WeakMap<Transcript, ReadonlyMap<number, string>>()
/** The sentence each word is of. One in none is shown by no route. */
function sentencesOf(transcript: Transcript): ReadonlyMap<number, string> {
  const known = sentences.get(transcript)
  if (known) return known
  const of = new Map(transcript.words.map((w) => [w.index, '']))
  for (const s of transcript.segments) for (let i = s.wordStart; i <= s.wordEnd; i++) if (of.has(i)) of.set(i, s.id)
  sentences.set(transcript, of)
  return of
}

/** A word of a recording, where it is heard on the timeline. */
interface Heard extends SaidAt {
  asset: string
  index: number
  ms: number
  middle: number
  line?: string
  sentence: string
}
const holds = ({ said }: TalkPick, middle: number): boolean => middle >= said.from && middle < said.to

/** The words of these clips, and each stretch of the track without a gap. */
function heardOn(project: Project, onTrack: readonly Clip[], ends: readonly Frames[]): { heard: Heard[]; runs: { from: Frames; to: Frames }[] } {
  const { fps } = project.settings
  const lines = new Map<string, TalkPick[]>()
  for (const pick of project.talk?.lines ?? []) {
    const own = lines.get(pick.said.asset)
    if (own) own.push(pick)
    else lines.set(pick.said.asset, [pick])
  }
  const runs: { from: Frames; to: Frames }[] = []
  const heard: Heard[] = []
  onTrack.forEach((clip, i) => {
    if (clip.hold || ends[i] <= clip.start) return
    const now = runs[runs.length - 1]
    if (!now || now.to < clip.start) runs.push({ from: clip.start, to: ends[i] })
    else now.to = Math.max(now.to, ends[i])
    const transcript = project.transcripts[clip.assetId]
    if (!transcript) return
    const { startMs, endMs } = captionPlayedWindowMs(clip, fps, ends[i])
    const own = sentencesOf(transcript)
    const picks = lines.get(clip.assetId) ?? []
    let line: TalkPick | undefined
    for (const w of wordsBetween(transcript, startMs, endMs)) {
      const middle = (w.startMs + w.endMs) / 2
      const sentence = own.get(w.index)
      if (!sentence || !(middle >= startMs && middle < endMs) && Math.min(w.endMs, endMs) - Math.max(w.startMs, startMs) < HEARD_MS) continue
      const at = captionFrameAt(clip, w.startMs, fps, ends[i])!
      const to = Math.min(ends[i], Math.max(at + 1, captionFrameAt(clip, w.endMs, fps, ends[i])!))
      if (to <= at) continue
      const before = heard[heard.length - 1]
      // Cut in the middle with nothing taken out, it is one word.
      if (before && before.asset === clip.assetId && before.index === w.index && at - before.to <= 1) {
        before.to = to
        continue
      }
      if (!line || !holds(line, middle)) line = picks.find((pick) => holds(pick, middle))
      heard.push({ text: w.text, asset: clip.assetId, index: w.index, ms: w.startMs, middle, at, to, run: runs.length - 1, line: line?.id, sentence })
    }
  })
  return { heard, runs }
}

/**
 * The words with those of a line that has words of its own in its own (typed.ts).
 * `whole`: what is heard with no caption resting. Where a poster has the first
 * half of such a line, its words are put to their times by all that is said.
 */
function asTyped(project: Project, { heard, runs }: ReturnType<typeof heardOn>, whole: () => Heard[]): Heard[] {
  const lines = project.talk?.lines ?? []
  if (!lines.some((pick) => pick.words !== undefined)) return heard
  const all = whole()
  let out = heard
  // A clip that was pasted again says a line twice, and the second time it is another one (posters/talk.ts `hearLines`).
  const used = new Set<string>()
  for (let from = 0, to = 1; from < all.length; from = to++) {
    const { asset, middle } = all[from]
    const pick = lines.find((one) => one.said.asset === asset && holds(one, middle) && !used.has(one.id))
    if (!pick) continue
    used.add(pick.id)
    while (to < all.length && all[to].asset === asset && holds(pick, all[to].middle) && all[to].ms >= all[to - 1].ms) to++
    if (pick.words === undefined) continue
    const own = all.slice(from, to)
    const [first, last] = [own[0].at, own[own.length - 1].to]
    const typed = saidTyped(wordsOf(pick.words), own.flatMap((w) => parted(w)), project.settings.fps).flatMap((word): Heard[] => {
      const run = runs.findIndex((r) => (word.at + word.to) / 2 >= r.from && (word.at + word.to) / 2 < r.to)
      return run < 0 ? [] : [{ ...own[0], ...word, at: Math.max(word.at, runs[run].from), to: Math.min(word.to, runs[run].to), run, sentence: pick.id }]
    })
    out = [...out.filter((w) => w.at < first || w.at >= last), ...typed]
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Its words one by one, where somebody corrected it into several: each is lit by itself (ass.ts `captionTokens`). */
function parted<T extends SaidAt>(word: T): T[] {
  const parts = word.text.trim().split(/\s+/).filter(Boolean)
  const at = (k: number): Frames => word.at + Math.round(((word.to - word.at) * k) / parts.length)
  return parts.map((text, k) => ({ ...word, text, at: at(k), to: at(k + 1) }))
}

/** Every word the captions show, in the order it is heard, and which of them a card ends with. */
function wordsTold(project: Project, track: Track, onTrack: readonly Clip[], endsOf: (clips: readonly Clip[]) => Frames[]): { words: Told[]; runs: Frames[] } {
  const { fps } = project.settings
  const on = heardOn(project, onTrack, endsOf(onTrack))
  const heard = asTyped(project, on, () => {
    const whole = clipsOnTrack(project, track.id)
    return heardOn(project, whole, endsOf(whole)).heard
  })
  const words = heard.flatMap((w, i): Told[] => {
    const next = heard[i + 1]
    const last =
      !next || next.run !== w.run || next.asset !== w.asset || next.ms < w.ms || next.line !== w.line || next.sentence !== w.sentence || endsSentence(w.text.trim()) || next.at - w.to > RESTS * fps
    return parted(w).map(({ text, at, to, run }, k, all) => ({ text, at, to, run, last: last && k === all.length - 1 }))
  })
  return { words, runs: on.runs.map((run) => run.to) }
}

/* -------------------------------------------------------------------- the cards */

/** How wide these words are on one row in a look, as a share of what a row may have: with the spoken one at its size, whichever it is, and the outline, the bar or the depth round the letters. */
function rowIn(look: CaptionStyle, measure: FontMeasure | undefined, shape: number): (words: readonly string[]) => number {
  const paint = textStyleById(look.textStyleId)?.base
  const px = (look.fontSize / REFERENCE_HEIGHT) * (paint?.sizeScale ?? 1)
  const family = paint?.font ?? look.fontFamily
  // A system's own face is no file the window can read, and one the export reads is not always the same one.
  const read = SYSTEM_FONT_FAMILIES.has(family) ? undefined : measure?.(family, look.bold)
  const reach = textInkReach(look.textStyleId, 1).user
  const round = look.textStyleId ? reach.left + reach.right : (2 * look.outlineWidth) / look.fontSize
  const known = new Map<string, number>()
  const wide = (text: string): number => {
    const had = known.get(text)
    if (had !== undefined) return had
    const cased = look.uppercase || paint?.uppercase ? text.toUpperCase() : text
    const ems = (read?.(cased) ?? lettersOf(cased, family)) + (paint?.tracking ?? 0) * [...cased].length
    known.set(text, ems)
    return ems
  }
  const room = (shape * (1 - 2 * CAPTION_MARGIN) * ROOM) / px
  return (words) => {
    const all = words.map(wide)
    const row = all.reduce((sum, ems) => sum + ems, 0) + (words.length - 1) * wide(' ')
    return (row + spokenRoom(all, look.highlightScale) + round) / room
  }
}

interface Card {
  words: readonly Told[]
  from: Frames
  to: Frames
}

/**
 * The words between two ends, divided: never more on a card than fit on its
 * row, or than the person chose. Of the ways to do it the one in which no card
 * flashes, then the one with the fewest cards, then the one whose cards are the
 * most alike: seven words are 3, 2 and 2, and no last one stands alone.
 */
function divided(words: readonly Told[], most: number, fits: (words: readonly string[]) => boolean, least: Frames): Told[][] {
  type Way = { cost: readonly [number, number, number]; from: number }
  const best: (Way | undefined)[] = [{ cost: [0, 0, 0], from: 0 }]
  const texts = words.map((w) => w.text)
  for (let to = 1; to <= words.length; to++) {
    for (let from = to - 1; from >= Math.max(0, to - most); from--) {
      if (to - from > 1 && !fits(texts.slice(from, to))) break
      const [flashes, cards, uneven] = best[from]!.cost
      const ends = to < words.length ? words[to].at : words[to - 1].to
      const cost = [flashes + Math.max(0, least - (ends - words[from].at)), cards + 1, uneven + texts.slice(from, to).join(' ').length ** 2] as const
      const had = best[to]?.cost
      const nth = had ? cost.findIndex((c, i) => c !== had[i]) : 0
      if (!had || (nth >= 0 && cost[nth] < had[nth])) best[to] = { cost, from }
    }
  }
  const out: Told[][] = []
  for (let to = words.length; to > 0; to = best[to]!.from) out.unshift(words.slice(best[to]!.from, to))
  return out
}

/**
 * From when to when each card is there: until the next one comes, where that is
 * soon. One that would flash gets its time from those beside it, which come so
 * much sooner or stay so much longer; where a whole row of them is said faster
 * than it can be read, each has its share of the time there is.
 */
function timed(cards: readonly (readonly Told[])[], runs: readonly Frames[], least: Frames, holds: Frames): Card[] {
  const out = cards.map((words): Card => ({ words, from: words[0].at, to: words[words.length - 1].to }))
  const beside = (i: number): boolean => i < out.length && out[i].words[0].run === out[i - 1].words[0].run
  for (let first = 0, end = 1; first < out.length; first = end++) {
    while (beside(end) && out[end].from - out[end - 1].to <= holds) end++
    const [row, last] = [out.slice(first, end), out[end - 1]]
    const over = beside(end) ? out[end].from : runs[last.words[0].run]
    const lacks = row[0].from + row.length * least - last.to
    const to = Math.max(last.to, Math.min(over, last.to + Math.max(lacks, last.words[0].at + least - last.to)))
    const each = Math.min(least, Math.floor((to - row[0].from) / row.length))
    const at = [...row.map((card) => card.from), to]
    for (let i = 1; i < row.length; i++) at[i] = Math.max(at[i], at[i - 1] + each)
    for (let i = row.length - 1; i > 0; i--) at[i] = Math.min(at[i], at[i + 1] - each)
    row.forEach((card, i) => ([card.from, card.to] = [at[i], at[i + 1]]))
  }
  return out
}

/* -------------------------------------------------------- as the routes read them */

/** The file these words are of, for the routes: no file has such a name. */
const TOLD = 'captions of the talk'

/** The project as the caption routes read it: one clip over all of the timeline, and what is said in it, where it is heard, a sentence to a card. */
function asSaid(project: Project, track: Track, cards: readonly Card[]): Project {
  const { fps } = project.settings
  const ms = (frame: Frames): number => seconds(frame, fps) * 1000
  const words: Word[] = []
  const segments = cards.map((card, n) => {
    const wordStart = words.length
    const at = (k: number): Frames => (k === 0 ? card.from : k === card.words.length ? card.to : Math.min(card.to, Math.max(card.from, card.words[k].at)))
    card.words.forEach(({ text }, k) => words.push({ index: words.length, text, startMs: ms(at(k)), endMs: ms(at(k + 1)), confidence: null }))
    return { id: `c${n}`, startMs: ms(card.from), endMs: ms(card.to), text: card.words.map((w) => w.text).join(' '), wordStart, wordEnd: words.length - 1 }
  })
  const duration = Math.max(1, ...cards.map((c) => c.to))
  const clip: Clip = {
    id: 'captions', assetId: TOLD, trackId: track.id, start: 0, duration, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const { talk: _, ...rest } = project
  return { ...rest, clips: [clip], transcripts: { [TOLD]: { assetId: TOLD, language: '', model: '', durationMs: ms(duration), words, segments } } }
}

/** The talk's captions, divided into cards; null where the clips the captions are read from are not of a talk. */
export function talkCards(project: Project, track: Track, onTrack: readonly Clip[], endsOf: (clips: readonly Clip[]) => Frames[], style: CaptionStyle, measure: FontMeasure | undefined): Project | null {
  const said = new Set(project.talk?.lines.map((pick) => pick.said.asset))
  if (!onTrack.some((c) => said.has(c.assetId))) return null
  const { width, height, fps } = project.settings
  // In turn each look has some of the cards, and which ones goes by how many there are: a card fits in every one.
  const rows = captionLookStyles(project.captions, style).map((look) => rowIn(look, measure, width / height))
  const fits = (words: readonly string[]): boolean => rows.every((row) => row(words) <= 1)
  const least = Math.ceil(LEAST_SECONDS * fps)
  const { words, runs } = wordsTold(project, track, onTrack, endsOf)
  const cards: Told[][] = []
  let from = 0
  words.forEach((word, i) => {
    if (!word.last) return
    cards.push(...divided(words.slice(from, i + 1), Math.max(1, Math.floor(style.wordsPerLine)), fits, least))
    from = i + 1
  })
  return asSaid(project, track, timed(cards, runs, least, Math.round(HOLDS * fps)))
}
