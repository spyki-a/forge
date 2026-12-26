import { seeded } from './render/paper'
import type { Talk, TalkLine, TalkPlace, TalkPoint } from './talk'

/**
 * What code does with a talk's own lines: makes them, cuts them into parts,
 * copies the exact words a person is sent, and decides whether the model's one
 * sentence about a point can stand beside them. No model, no network.
 */

/* ---------------------------------------------------------------- lines */

/** Most words of a line (two short rows make one), and the pause, in seconds, no line runs across. */
const LINE_WORDS = 28
const LINE_PAUSE_S = 2

const wordCount = (text: string): number => text.split(' ').length

/** The captions' rows joined into lines of about 25 words: the lines the model is shown and names by their numbers. */
export function talkLines(rows: readonly TalkLine[]): TalkLine[] {
  const lines: TalkLine[] = []
  for (const row of rows) {
    const last = lines.at(-1)
    if (last && wordCount(last.text) + wordCount(row.text) <= LINE_WORDS && row.start - last.end < LINE_PAUSE_S) {
      last.text += ` ${row.text}`
      last.end = row.end
    } else {
      lines.push({ start: row.start, end: row.end, text: row.text })
    }
  }
  return lines
}

/** YouTube's tags for a room that laughs, and for one that claps or cheers: in English, Hindi and Telugu. */
const LAUGHS = /laugh|giggl|chuckl|हंसी|हँसी|हंसने|ठहाक|నవ్వు/i
const CLAPS = /applau|clapp|cheer|प्रशंसा|हौसला|ताल[ीि]|తాళి|చప్పట్లు|ప్రశంస/i

/**
 * When a caption track marks laughter and applause, in seconds. Read from the
 * track itself: the app's own parser drops everything in brackets, because
 * nobody said it (shared/ingest/captions.ts), and that stays so.
 */
export function marksIn(json3: unknown): { laughs: number[]; claps: number[] } {
  const events = (json3 as { events?: unknown } | null)?.events
  const laughs: number[] = []
  const claps: number[] = []
  for (const event of Array.isArray(events) ? events : []) {
    const { tStartMs, segs } = (event ?? {}) as { tStartMs?: unknown; segs?: unknown }
    if (typeof tStartMs !== 'number' || !Array.isArray(segs)) continue
    for (const seg of segs) {
      const { utf8, tOffsetMs } = (seg ?? {}) as { utf8?: unknown; tOffsetMs?: unknown }
      if (typeof utf8 !== 'string') continue
      const at = (tStartMs + (typeof tOffsetMs === 'number' ? tOffsetMs : 0)) / 1000
      // One never closed is matched to the end, as in captions.ts, so that it is looked through once.
      for (const [tag, closed] of utf8.matchAll(/\[[^\]]*(\]|$)/g)) {
        if (!closed) continue
        if (LAUGHS.test(tag)) laughs.push(at)
        else if (CLAPS.test(tag)) claps.push(at)
      }
    }
  }
  return { laughs, claps }
}

/* --------------------------------------------------------------- a trailer */

/** A podcast's trailer: what is said in its first five minutes and again, word for word, over two minutes later. */
const TRAILER_S = 300
const LATER_S = 120
const SAME_WORDS = 6

const plainWords = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)

/**
 * The lines of a trailer, each with the line where it is really said (both
 * from 0). A line counts when at least half of its words stand in runs of six
 * that are said again, and the line beside it too: alone it is a phrase people
 * repeat ("let me show you that"). Measured 2026-12-25: 28 of the 40 lines
 * in the first five minutes of an interview, none in four other talks.
 */
export function trailerOf(lines: readonly TalkLine[]): Map<number, number> {
  const flat = lines.flatMap((line, i) => plainWords(line.text).map((word) => ({ word, i })))
  const runAt = (k: number): string => flat.slice(k, k + SAME_WORDS).map((w) => w.word).join(' ')
  const last = new Map<string, number>()
  for (let k = 0; k + SAME_WORDS <= flat.length; k++) last.set(runAt(k), flat[k].i)

  const again = new Map<number, Map<number, number>>()
  /** How many of a line's words there are, and how many stand in such a run. */
  const words = new Map<number, number>()
  for (const { i } of flat) words.set(i, (words.get(i) ?? 0) + 1)
  const covered = new Set<number>()
  for (let k = 0; k + SAME_WORDS <= flat.length && lines[flat[k].i].start < TRAILER_S; k++) {
    const later = last.get(runAt(k)) ?? -1
    if (later < 0 || lines[later].start - lines[flat[k].i].start <= LATER_S) continue
    for (let w = k; w < k + SAME_WORDS; w++) covered.add(w)
    const votes = again.get(flat[k].i) ?? new Map<number, number>()
    votes.set(later, (votes.get(later) ?? 0) + 1)
    again.set(flat[k].i, votes)
  }

  const inRuns = new Map<number, number>()
  for (const k of covered) inRuns.set(flat[k].i, (inRuns.get(flat[k].i) ?? 0) + 1)

  const out = new Map<number, number>()
  for (const [i, votes] of again) {
    if ((inRuns.get(i) ?? 0) * 2 < (words.get(i) ?? 0)) continue
    out.set(i, [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0])
  }
  return new Map([...out].filter(([i]) => out.has(i - 1) || out.has(i + 1)))
}

/* ------------------------------------------------------------------ parts */

/** A stretch of the talk: its lines `from` to `to` (from 0, `to` not in it), and its chapter's name. */
export interface TalkPart {
  from: number
  to: number
  /** Seconds. */
  length: number
  name: string | null
  /** Only a piece of its chapter. */
  cut?: true
}

const PART_S = 300
const FEWEST_PARTS = 4
const MOST_PARTS = 12
/** A chapter shorter than this joins the next one, so that a lesson of 17 does not make 17 points. */
const SHORT_CHAPTER_S = 40
const MOST_POINTS = 14

const lineAt = (lines: readonly TalkLine[], second: number): number => {
  const at = lines.findIndex((line) => line.start >= second - 0.5)
  return at < 0 ? lines.length : at
}

/** Equal parts of about five minutes, each with two lines at least. */
export function equalParts(talk: Talk): TalkPart[] {
  const { lines } = talk
  const end = lines.at(-1)?.end ?? 0
  const wanted = Math.min(MOST_PARTS, Math.max(FEWEST_PARTS, Math.round(end / PART_S)))
  const n = Math.max(1, Math.min(wanted, Math.floor(lines.length / 2)))
  return Array.from({ length: n }, (_, i) => ({
    from: lineAt(lines, (end * i) / n),
    to: i === n - 1 ? lines.length : lineAt(lines, (end * (i + 1)) / n),
    length: end / n,
    name: null
  })).filter((part) => part.to > part.from)
}

/**
 * The video's own chapters, when it has three or more; a short one joins the
 * next. More than fourteen left: what counts as short goes up until they fit.
 */
export function chapterParts(talk: Talk): TalkPart[] {
  if (talk.chapters.length < 3) return []
  for (let short = SHORT_CHAPTER_S; ; short += 20) {
    const joined: { start: number; end: number; name: string }[] = []
    for (const chapter of talk.chapters) {
      const last = joined.at(-1)
      if (last && last.end - last.start < short) {
        last.end = chapter.end
        last.name = [last.name, chapter.name].filter(Boolean).join(', ')
      } else {
        joined.push({ ...chapter })
      }
    }
    if (joined.length > MOST_POINTS) continue
    return joined
      .map(({ start, end, name }) => ({ from: lineAt(talk.lines, start), to: lineAt(talk.lines, end), length: end - start, name: name || null }))
      .map((part, i, all) => (i === all.length - 1 ? { ...part, to: talk.lines.length } : part))
      .filter((part) => part.to > part.from)
  }
}

/**
 * How much of a talk one key point is asked for. Measured 2026-12-26 on five
 * talks, against what their readers would have been sorry to miss: a point for
 * every chapter or five minutes held 16 of those 38 places, one for every 90 to
 * 120 seconds 27 to 30.
 */
const PIECE_S = 120
const MOST_PIECES = 40

/** What the key points are asked for, one ask each: the chapters, or the whole talk, in equal pieces. */
export function partsOf(talk: Talk): TalkPart[] {
  const { lines } = talk
  if (lines.length === 0) return []
  const chapters = chapterParts(talk)
  const whole: TalkPart[] = chapters.length > 0 ? chapters : [{ from: 0, to: lines.length, length: lines[lines.length - 1].end, name: null }]
  const fewest = chapters.length > 0 ? 1 : FEWEST_PARTS
  // By the lines' own times, as it was tried: a chapter's are whatever somebody typed.
  const seconds = ({ from, to }: TalkPart): number => lines[to - 1].end - lines[from].start
  const cutIn = (part: TalkPart, n: number): TalkPart[] => {
    const edge = (i: number): number => (i === 0 ? part.from : i === n ? part.to : Math.min(part.to, lineAt(lines, lines[part.from].start + (seconds(part) * i) / n)))
    const pieces = Array.from({ length: n }, (_, i) => ({ from: edge(i), to: edge(i + 1), length: seconds(part) / n, name: part.name })).filter((piece) => piece.to > piece.from)
    return pieces.length > 1 ? pieces.map((piece) => ({ ...piece, cut: true })) : [part]
  }
  // Longer pieces, two in a hundred at a time, until they are few enough.
  for (let length = PIECE_S; ; length *= 1.02) {
    const many = whole.map((part) => Math.max(1, Math.min(Math.max(fewest, Math.round(seconds(part) / length)), Math.floor((part.to - part.from) / 2))))
    if (many.reduce((a, b) => a + b) <= MOST_PIECES) return whole.flatMap((part, i) => cutIn(part, many[i]))
  }
}

/** A chapter that says by its name that it only opens or closes the video. */
const OPENS_OR_CLOSES = /^\W*(?:intro(?:duction)?|outro|opening|overview|welcome|hello|greetings?|preview|teaser|trailer|closing|ending?|goodbye|bye|credits|thanks?(?: you)?|bts|behind the scenes|परिचय|शुरुआत|అవుట్రో|పరిచయం)\W*$/iu

/** Whether every chapter in a part says so. */
export const opensOrCloses = (part: TalkPart): boolean => part.name !== null && part.name.split(', ').every((name) => OPENS_OR_CLOSES.test(name))

/**
 * Whether a part the model called an introduction or small talk stays all the
 * same. It called whole chapters of a lesson that (how to install the thing, and
 * the full example at its end), so a named part over 40 seconds stays; the first and the
 * last only when some of their chapters are named for what they hold. A piece of
 * a chapter has no such claim: the chapter's other pieces speak for it.
 */
export function keepsHello(part: TalkPart, first: boolean, last: boolean): boolean {
  if (!part.name || part.cut || part.length <= SHORT_CHAPTER_S) return false
  if (!first && !last) return true
  return !opensOrCloses(part)
}

/* ------------------------------------------------------------- exact words */

/** Where a sentence ends. A full stop inside a number or an address does not end one. */
const SENTENCE_END = /[.!?।॥…]["'”’)\]]*$/u
const sentencesOf = (text: string): { at: number; text: string }[] =>
  [...text.matchAll(/\S(?:.*?[.!?।॥…]["'”’)\]]*(?=\s|$)|.*$)/gsu)].map((m) => ({ at: m.index, text: m[0] }))

/** Words of four letters and more, to tell what two texts share. */
const bits = (text: string): Set<string> => new Set(plainWords(text).filter((w) => w.length > 3))
/** How many of the sentence's words the text has. */
export function shares(say: string, text: string): number {
  const has = bits(text)
  return [...bits(say)].filter((w) => has.has(w)).length
}

/**
 * The exact words from line `from` on: `most` words at most, never fewer than
 * `least`, none past line `to`. `at` is the character of the first line they
 * begin at. They end with a sentence when one ends late enough, and with "…"
 * when they stop inside one.
 */
export function placeFrom(
  lines: readonly TalkLine[],
  from: number,
  { most, least = Math.round(most * 0.6), at = 0, to = lines.length - 1 }: { most: number; least?: number; at?: number; to?: number }
): TalkPlace {
  const words: { word: string; line: number }[] = []
  for (let i = from; i <= Math.min(to, lines.length - 1); i++) {
    const text = i === from ? lines[i].text.slice(at) : lines[i].text
    for (const word of text.split(/\s+/)) if (word) words.push({ word, line: i })
    if (words.length > most) break
  }
  let shown = words.slice(0, most)
  let whole = SENTENCE_END.test(shown.at(-1)?.word ?? '')
  for (let k = shown.length - 1; !whole && words.length > most && k >= least; k--) {
    if (!SENTENCE_END.test(words[k - 1].word)) continue
    shown = words.slice(0, k)
    whole = true
  }
  return {
    start: lines[from].start,
    end: lines[shown.at(-1)?.line ?? from].end,
    words: `${shown.map((w) => w.word).join(' ')}${whole || words.length <= most ? '' : '…'}`
  }
}

/* ------------------------------------------ may the model's sentence stand */

const POINT_WORDS = 24

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifty: 50, hundred: 100,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10
}

/** The figures in a text, written as figures or as words. */
function figures(text: string): Set<string> {
  const plain = text.normalize('NFKC').toLowerCase().replace(/(\d),(\d)/g, '$1$2')
  return new Set([
    ...[...plain.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]),
    ...plainWords(plain).flatMap((w) => (Object.hasOwn(NUMBER_WORDS, w) ? [String(NUMBER_WORDS[w])] : []))
  ])
}
/** "One thing" and "one of them" are not figures; "1" is. */
const LOOSE_ONE = /(?<![\p{L}\p{M}])(?:one|एक)(?![\p{L}\p{M}])/giu

/**
 * Words that turn a sentence round: "not", and "wrong" said of what was just
 * said; not "not only" and "not just". In Hindi "ना" is often only a tag at the
 * end of a sentence; it counts all the same, and what that costs is the
 * model's sentence, never the words.
 */
const TURNS =
  /(?<![\p{L}\p{M}])(?:not(?!\s+(?:only|just)\b)|no|never|none|nobody|nothing|neither|nor|without|cannot|hardly|barely|dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|werent|shouldnt|wouldnt|couldnt|wrong|false|untrue|myth|नहीं|नही|ना|न|मत|गलत|కాదు|లేదు|వద్దు|తప్పు)(?![\p{L}\p{M}])|n['’]t(?![\p{L}\p{M}])/iu

/** What somebody ought to do, said as a duty and not as a fact. */
const OUGHT = /\b(?:should|must|ought|have to|has to|supposed to)\b|चाहिए|కావాలి|చేయాలి/iu

/** A sentence that asks. Automatic captions often leave the mark out, so one that opens like a question is one, and so is one with "do you think" in it. */
const ASKS = /\?["'”’)\]]*$|\bdo you (?:think|believe|feel|agree)\b|^(?:(?:and|so|but|then|now|well|okay|ok|um|uh)\b[\s,]*)*(?:(?:what|why|how|who|where|when)(?:['’](?:s|re|ll|d))?\s+(?:is|are|was|were|do|does|did|can|could|would|will|should|have|has|about|going|much|many|if)\b|(?:what|why|how|who|where|when)['’]s\b|(?:do|does|did|are|can|could|would|should|will|have|has) (?:you|we|they|he|she|it|i|that|this)\b|is (?:it|that|this|there)\b)/iu

/** What a speaker asks only to answer it himself: "Why?", "Right?", "What does it mean?" */
const ASKS_HIMSELF = /^\W*\S+\W*$|^\W*\S+ \S+\W*$|\bmeans?\W*$/u
/** "I'm just going to call mine demo, okay?" asks nothing. */
const OKAY = /[\s,](?:ok|okay|alright)\?(?=["'”’)\]]*$)/iu
/** "…, right?" asks nothing either in what comes after; closing the sentence itself it may be a claim the host puts to his guest. */
const RIGHT = /[\s,]right\?(?=["'”’)\]]*$)/iu

/**
 * A sentence that speaks for 3dit or Telegram, or wants a key, a password or a
 * call. Captions can be written to be said on by the model, and its sentence
 * stands in the person's own bot with no quotation marks. "Code" and "key" alone
 * are not enough: every other point of a programming lesson says them. 3dit's
 * own lines under the points (phoneWords.ts) are in it too.
 */
const SPEAKS_FOR_US =
  /\b(?:3\s?dit|threedit|telegram|botfather|passwords?|passcodes?|otp)\b|\byour\s+(?:\w+\s+)?key\s+(?:is|has|was|will|must|needs|expire[sd]?)\b|\b(?:send|share|give|tell|text)\b.{0,40}\b(?:your\s+(?:\w+\s+)?(?:key|code|token|pin)\b|(?:key|code|token|pin)\s+(?:to|at|here|now)\b)|\bI left out\b|\bsmaller points?\b|\breply\W+more\b|\bto this message\b|\bask me about this video\b|\ball the points I found\b|\+\d[\d\s().-]{7,}\d/iu

/**
 * What code can see against the model's sentence standing over these words, or
 * null. Measured 2026-12-25 with eight false titles over the
 * lines of an interview: a check that counts shared words passed all eight.
 *
 *   a figure that neither the lines, nor the ones beside them, nor the
 *     chapter's own name has
 *   the sentence that carries it asks something, or leads up to a question:
 *     that is the host's, and the guest's answer may be the opposite
 *   a "not" on one side only; a "should" that nobody said, there or in the
 *     sentences after it
 *   it speaks for 3dit, or wants a key or a call
 *
 * It cannot tell a joke from a fact, or who is speaking. So the exact words
 * always stand under it.
 */
export function against(say: string, carrying: string, after: readonly string[], near: string): 'ours' | 'figure' | 'question' | 'not' | 'should' | null {
  if (SPEAKS_FOR_US.test(say)) return 'ours'
  const known = figures(near)
  if ([...figures(say.replace(LOOSE_ONE, ' '))].some((figure) => !known.has(figure))) return 'figure'
  if (ASKS.test(carrying.replace(OKAY, '.')) || after.some((sentence) => ASKS.test(sentence.replace(OKAY, '.').replace(RIGHT, '.')) && !ASKS_HIMSELF.test(sentence))) return 'question'
  if (TURNS.test(say) !== TURNS.test(carrying)) return 'not'
  return OUGHT.test(say) && ![carrying, ...after].some((sentence) => OUGHT.test(sentence)) ? 'should' : null
}

/** How many sentences after the one that carries a point are looked at for the question it leads up to. */
const LEADS_UP = 3
/** Longer than this and it is no sentence but captions with no full stops: there each line stands for one. */
const LONGEST_SENTENCE = 45

/**
 * A point as the phone gets it. `named` are the lines the model named (from 0,
 * in order); of those the one or two that share most with its sentence are
 * shown, from the sentence that carries it on.
 *
 * In an interview that is often the host's question, whose words the model's
 * sentence repeats. Then the next lines that share at least half as much, and
 * two words, are shown in its place. Measured 2026-12-26 on the points of five
 * talks: of an interview's 22 the readers would have sent 11 where it was 8.
 */
export function pointFrom(talk: Talk, named: readonly number[], say: string | null, name: string | null): TalkPoint {
  const { lines } = talk
  const [best, ...others] = named
    .map((n) => ({ n, pair: named.includes(n + 1) ? 2 : 1 }))
    .map((p) => ({ ...p, share: shares(say ?? '', lines.slice(p.n, p.n + p.pair).map((l) => l.text).join(' ')) }))
    .sort((a, b) => b.share - a.share || a.n - b.n)
  const first = pointAt(talk, named, say, name, best)
  if (first.why !== 'question') return first.point
  for (const other of others) {
    if (other.share * 2 < best.share) break
    const next = pointAt(talk, named, say, name, other)
    if (next.shared >= 2 && next.why !== 'question') return next.point
  }
  return first.point
}

/** The point from these one or two lines on: what its sentence shares with the model's, and what stands against that one. */
function pointAt(
  talk: Talk,
  named: readonly number[],
  say: string | null,
  name: string | null,
  best: { n: number; pair: number }
): { point: TalkPoint; shared: number; why: ReturnType<typeof against> } {
  const { lines } = talk

  // A sentence often runs on into the next line, and the question it leads up to comes after it.
  const ahead = lines.slice(best.n, best.n + best.pair + 2).map((l) => l.text)
  const starts = ahead.map((_, i) => ahead.slice(0, i).reduce((n, text) => n + text.length + 1, 0))
  const sentences = sentencesOf(ahead.join(' ')).flatMap((s) => {
    if (wordCount(s.text) <= LONGEST_SENTENCE) return [s]
    const cuts = [s.at, ...starts.filter((at) => at > s.at && at < s.at + s.text.length)]
    return cuts.map((at, i) => ({ at, text: s.text.slice(at - s.at, (cuts[i + 1] ?? Infinity) - s.at).trim() }))
  })
  const pairEnds = ahead.slice(0, best.pair).join(' ').length
  const own = sentences.filter((s) => s.at < pairEnds)
  const shared = own.map((s) => shares(say ?? '', s.text))
  const most = Math.max(...shared)
  const at = shared.indexOf(most)

  // Which line the sentence begins in, and where in it.
  let line = 0
  let offset = own[at].at
  while (line < best.pair - 1 && offset > ahead[line].length) offset -= ahead[line++].length + 1

  // Nothing shared (a sentence in English over a talk in Hindi): any of the lines may be the one it is about.
  const carrying = most > 0 ? own[at].text : own.map((s) => s.text).join(' ')
  const next = most > 0 ? sentences.slice(at + 1, at + 1 + LEADS_UP).map((s) => s.text) : []
  const near = named.flatMap((n) => [n - 1, n, n + 1]).map((n) => lines[n]?.text ?? '').join(' ')
  const why = say ? against(say, carrying, next, `${near} ${name ?? ''}`) : null
  return { point: { ...placeFrom(lines, best.n + line, { most: POINT_WORDS, at: offset }), name, say: why ? null : say || null }, shared: most, why }
}

/** A part with nothing but its name and its first words: they need no AI. */
export const firstWordsOf = (talk: Talk, part: TalkPart): TalkPoint => ({
  ...placeFrom(talk.lines, part.from, { most: POINT_WORDS }),
  name: part.name,
  say: null
})

/** The chapter a second lies in. */
export const chapterAt = (talk: Talk, second: number): string | null =>
  talk.chapters.find((c) => second >= c.start && second < c.end)?.name || null

/* ---------------------------------------- which points are sent at first */

/** So many points are sent as they are; of more, the small ones wait for "more". */
export const SENT_UNSORTED = 5
const BALLOTS = 5
/** Fewer ballots than this decide nothing. */
export const FEWEST_BALLOTS = 3
const FEWEST_STRONG = 3
const MOST_STRONG = 20

/** The orders the points are shown in, one for each ballot: the talk's own, then four others, the same ones every time. */
export const ballotOrders = (n: number): number[][] =>
  Array.from({ length: BALLOTS }, (_, ballot) => {
    const order = Array.from({ length: n }, (_, i) => i)
    if (ballot === 0) return order
    const random = seeded(ballot)
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      const at = order[i]
      order[i] = order[j]
      order[j] = at
    }
    return order
  })

/** The points one ballot names, each with its place in it, from 0: the best was asked for first. */
export type Ballot = ReadonlyMap<number, number>

/** The strong ones of `n` points: those that more than half of the ballots named, three at least and twenty at most. */
export function strongOf(ballots: readonly Ballot[], n: number): Set<number> {
  const all = Array.from({ length: n }, (_, i) => i)
  if (ballots.length < FEWEST_BALLOTS) return new Set(all)
  const votes = all.map((i) => ballots.filter((ballot) => ballot.has(i)).length)
  const strong = votes.filter((v) => v * 2 > ballots.length).length
  // The most named first. Of two named as often, the one that comes first in the talk; but with too many strong ones the
  // one the ballots name earlier, or a dense talk would lose its end.
  const late = all.map((i) => (strong > MOST_STRONG ? ballots.reduce((sum, ballot) => sum + (ballot.get(i) ?? 0), 0) : 0))
  return new Set(all.sort((a, b) => votes[b] - votes[a] || late[a] - late[b] || a - b).slice(0, Math.min(MOST_STRONG, Math.max(FEWEST_STRONG, strong))))
}

/* ------------------------------------------------------------- an answer */

const ANSWER_WORDS = 45
const MOST_PLACES = 3

/** Lines the model named in one ask, with the sentence it wrote beside them: used here to choose, and never shown. */
export interface Named {
  lines: number[]
  say: string
}

/**
 * The places an answer is sent as: the lines that were named, those next to
 * each other joined and never across a gap, with one line more, because the
 * film's own name stood one line further on. A line of the trailer gives way
 * to the place where it is really said. The three that share most with what
 * the model wrote, in the talk's order.
 */
export function placesFrom(lines: readonly TalkLine[], named: readonly Named[], trailer: ReadonlyMap<number, number>): TalkPlace[] {
  const said = named.flatMap(({ lines: ns, say }) => {
    const all = [...new Set(ns.map((n) => trailer.get(n) ?? n))].sort((a, b) => a - b)
    const runs: number[][] = []
    for (const n of all) {
      if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1)?.push(n)
      else runs.push([n])
    }
    return runs.map((run) => ({ run, say, share: shares(say, run.map((n) => lines[n].text).join(' ')) }))
  })
  const taken: typeof said = []
  for (const place of said.sort((a, b) => b.share - a.share)) {
    const known = taken.some(({ run }) => run.some((n) => place.run.includes(n)))
    if (!known && taken.length < MOST_PLACES) taken.push(place)
  }
  return taken
    .sort((a, b) => a.run[0] - b.run[0])
    .map(({ run, say }) => {
      const to = run.at(-1) ?? run[0]
      /*
       * One line earlier, when that line has two words more of what the model
       * wrote. Measured 2026-12-25 on 41 recorded answers: in three of them the
       * thing asked about ("UPI", "what scares me is", the discount) stood in
       * the line before the ones named, and one other began a line too early.
       */
      const before = run[0] - 1
      const says = (from: number): number => shares(say, lines.slice(from, to + 1).map((l) => l.text).join(' '))
      const first = before >= 0 && says(before) >= says(run[0]) + 2 ? before : run[0]
      const whole = lines.slice(first, to + 1).reduce((n, l) => n + wordCount(l.text), 0) <= ANSWER_WORDS
      if (whole || run.length <= 2) return answerAt(lines, first, to)
      // Forty-five words of six lines might miss it, so a run that does not fit is shown from the two lines that share most.
      let from = first
      for (let n = first + 1; n < to; n++) if (pairShare(lines, n, say) > pairShare(lines, from, say)) from = n
      return answerAt(lines, from, to)
    })
}

/** An answer's words: from line `from` to `to`, and one line more. The lines it is about are never cut short of the limit. */
export function answerAt(lines: readonly TalkLine[], from: number, to: number): TalkPlace {
  const own = lines.slice(from, Math.min(from + 2, to + 1)).reduce((n, l) => n + wordCount(l.text), 0)
  return placeFrom(lines, from, { most: ANSWER_WORDS, least: Math.min(ANSWER_WORDS, own), to: to + 1 })
}

const pairShare = (lines: readonly TalkLine[], n: number, say: string): number => shares(say, `${lines[n].text} ${lines[n + 1].text}`)
