import { join } from 'node:path'
import { app } from 'electron'
import { THINKING_EXTRA_TOKENS, askStructured } from '@shared/director/ask'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'
import type { AiProblem, AnswerResult, PointsResult, ReadResult, Talk, TalkLine, TalkPlace, TalkPoint, WhoAnswers, Wish } from '@shared/talk'
import {
  askAgain,
  askPoint,
  askSort,
  askSubject,
  askWhole,
  askWish,
  numbered,
  readAgain,
  readPoint,
  readSort,
  readSubject,
  readWhole,
  readWish,
  tokensAbout,
  type Shown
} from '@shared/talkPrompts'
import { asksOneThing } from '@shared/talkAsk'
import { linesWithWords } from '@shared/talkSearch'
import {
  FEWEST_BALLOTS,
  SENT_UNSORTED,
  answerAt,
  ballotOrders,
  chapterAt,
  chapterParts,
  equalParts,
  firstWordsOf,
  keepsHello,
  opensOrCloses,
  partsOf,
  placesFrom,
  pointFrom,
  shares,
  strongOf,
  trailerOf,
  type Ballot,
  type TalkPart
} from '@shared/talkText'
import { NOT_IN_TIME, chosenElsewhere, holdAi, type HeldAi } from '../director'
import { readVideo, type VideoDeps } from './video'

/**
 * What the phone's desk asks of a video: its words, its key points, an answer,
 * and what a message about it wants.
 *
 * Nothing here is shown or logged. A failure is one word of a list
 * (src/shared/talk.ts), never an error's own text, which may hold a line of the
 * talk, a question or a server's address.
 */

export interface Job {
  /**
   * Who was chosen for it, for the words about who did not answer. When no AI
   * answers it is the server elsewhere the person chose, or null, which is
   * any on this computer; then only the words are looked for.
   */
  who: WhoAnswers | null
  /** What a message wants that code's patterns call a question. One it is still, whenever no AI can say. */
  wish: (talk: Talk, text: string, signal?: AbortSignal) => Promise<Wish>
  points: (talk: Talk, signal?: AbortSignal) => Promise<PointsResult>
  /** `onSecondLook`: nothing was found, and the model is asked again, thinking first (7 to 27 s). */
  answer: (talk: Talk, question: string, options?: { signal?: AbortSignal; onSecondLook?: () => void }) => Promise<AnswerResult>
  subject: (talk: Talk, question: string, signal?: AbortSignal) => Promise<AnswerResult>
}

export interface Reader {
  readTalk: (id: string, options?: { signal?: AbortSignal }) => Promise<ReadResult>
  /** Who would answer now, for the page. */
  whoAnswers: () => Promise<WhoAnswers | null>
  /** Who answers is chosen here, once, and holds until the job is done (`holdAi`). */
  startJob: () => Promise<Job>
}

/** Without the other two: the app's own folder and AI. A test gives its own. */
export type ReaderDeps = Pick<VideoDeps, 'linkTool'> & { folder?: string; holdAi?: () => Promise<HeldAi | null> }

export function createReader(deps: ReaderDeps): Reader {
  const hold = deps.holdAi ?? holdAi
  return {
    readTalk: (id, { signal } = {}) => readVideo(id, { folder: deps.folder ?? join(app.getPath('userData'), 'phone'), linkTool: deps.linkTool }, signal),
    whoAnswers: async () => (await hold())?.who ?? null,
    startJob: async () => jobWith(await hold(), chosenElsewhere())
  }
}

/* ----------------------------------------------------- one ask, any piece */

/**
 * What came of one ask over some of the talk's lines. `unread`: it answered,
 * but not in a form that can be read. `gone`: it did not answer.
 */
type Heard<T> = { is: 'heard'; shown: Shown; value: T } | { is: 'unread' } | { is: 'gone' }

/** The person sent "stop", or the app is closing. */
class Stopped extends Error {}

/** Lines two pieces of a talk share, so that a sentence cut at the edge is whole in one of them. */
const OVERLAP = 3
/** A piece is not cut smaller than this: a model with no room for it cannot read a talk at all. */
const FEWEST_LINES = 8

/** A server's own words for a prompt that did not fit (LM Studio's, llama.cpp's). */
const TOO_LONG = /context (?:length|size|window)|too (?:long|many tokens)/i

interface Look<T> {
  /** The ask over these lines. */
  request: (shown: string) => CompletionRequest
  /** Its answer: the JSON of an ask with a schema, else the text. Null when it is not in the form asked for. */
  read: (answer: unknown, shown: Shown) => T | null
}

/** The lines of a stretch a model is shown: a part of the points leaves the trailer out. */
type Show = (shown: Shown) => string

/** A piece is halved this often at most: eight pieces of what was one. */
const MOST_HALVES = 3

/**
 * Whether the server read less than it was sent. One that cuts a long prompt
 * without a word (Ollama is said to) shows it by the tokens it counted: they
 * fill the room, or they are far too few for so many characters. Captions are
 * 2.8 to 3.9 characters a token and the instructions more, so a short ask is
 * not judged so; nor is a count under a thousand, which is a server that counts
 * only what it had not read before.
 */
function wasCut(asked: CompletionRequest, room: number, tokens: number | null | undefined): boolean {
  if (!tokens) return false
  const sent = asked.system.length + asked.user.length
  return tokens > room - (asked.maxTokens ?? 0) || (sent > 8_000 && tokens > 1_000 && tokens < sent / 4.8)
}

/** The room an ask leaves for its answer. askStructured may ask once more, with more room for it. */
const forAnswer = (r: CompletionRequest): number => (r.maxTokens ?? 0) + (r.schema ? THINKING_EXTRA_TOKENS : 0)

/** The room an ask needs, its answer in it. */
const roomFor = (ai: HeldAi, r: CompletionRequest): number => ai.room(tokensAbout(r.system + r.user) + forAnswer(r))

/** A stretch in as many pieces as the model's room asks for. */
function piecesOf(ai: HeldAi, whole: Shown, show: Show, request: (shown: string) => CompletionRequest): Shown[] {
  const frame = request('')
  const free = ai.room() - forAnswer(frame) - tokensAbout(frame.system + frame.user)
  const pieces: Shown[] = []
  for (let from = whole.from; from < whole.to; ) {
    let to = from
    for (let used = 0; to < whole.to; to++) {
      used += tokensAbout(show({ from: to, to: to + 1 })) + 1
      if (used > free && to - from >= FEWEST_LINES) break
    }
    pieces.push({ from, to })
    from = to < whole.to ? to - OVERLAP : to
  }
  return pieces
}

/**
 * One look at a stretch of the talk, piece by piece. A piece the server cut, or
 * refused as too long, is halved and asked again; one that still does not fit
 * counts as not read.
 */
async function look<T>(ai: HeldAi, whole: Shown, show: Show, { request, read }: Look<T>, signal?: AbortSignal): Promise<Heard<T>[]> {
  const out: Heard<T>[] = []
  const gone = (): boolean => out.at(-1)?.is === 'gone'

  const one = async (shown: Shown, halves = 0): Promise<void> => {
    if (signal?.aborted) throw new Stopped()
    const asked = request(show(shown))
    const room = roomFor(ai, asked)
    let tokens: number | null = null
    const ask = async (r: CompletionRequest): Promise<CompletionResult> => {
      const result = await ai.ask({ ...r, room }, signal)
      tokens = result.promptTokens
      return result
    }
    let value: T | null = null
    let tooLong = false
    try {
      if (asked.schema) {
        const { parsed } = await askStructured(ask, asked)
        value = 'value' in parsed ? read(parsed.value, shown) : null
      } else {
        value = read((await ask(asked)).text, shown)
      }
      tooLong = wasCut(asked, room, tokens)
    } catch (err) {
      if (signal?.aborted) throw new Stopped()
      tooLong = TOO_LONG.test(err instanceof Error ? err.message : '')
      if (!tooLong) {
        out.push({ is: 'gone' })
        return
      }
    }
    if (tooLong && halves < MOST_HALVES && shown.to - shown.from > FEWEST_LINES) {
      const middle = Math.floor((shown.from + shown.to) / 2)
      await one({ from: shown.from, to: Math.min(shown.to, middle + OVERLAP) }, halves + 1)
      if (!gone()) await one({ from: middle, to: shown.to }, halves + 1)
    } else {
      out.push(tooLong || value === null ? { is: 'unread' } : { is: 'heard', shown, value })
    }
  }

  for (const piece of piecesOf(ai, whole, show, request)) {
    await one(piece)
    // It does not answer at all: the other pieces would only wait for it again.
    if (gone()) break
  }
  return out
}

/* ------------------------------------------------------------------ a job */

/** A point on its way out. */
interface Found {
  point: TalkPoint
  /** How it stands on the list that is sorted: the model's own sentence, even one that is not shown. */
  note: string
  /** An advert or a greeting. */
  aside: boolean
}

const MOST_SUBJECT_PLACES = 6
/** A model that did not answer two parts in a row has been closed, or hangs for three minutes each time. */
const GONE_AFTER = 2
/**
 * The second look is not taken in more pieces than this. Thinking, an ask took
 * 7 to 27 s, and a model loaded with a room of 4,096 would think 59 times over a
 * talk of two hours, with every other message of the phone waiting behind it.
 */
const MOST_THINKING = 4
/** A longer message is a question, and is not asked about: nobody writes so much to say "the main points". */
const LONGEST_WISH = 300
/**
 * What a message wants takes 0.2 s to say. A model that has said nothing after
 * this hangs, and the question itself then waits its own three minutes. No
 * shorter: the first ask may have to load the model.
 */
const WISH_MS = 30_000

function jobWith(ai: HeldAi | null, chosen: WhoAnswers | null): Job {
  /** "Stop" is an answer of its own, not an error. */
  const unlessStopped = async <T>(work: () => Promise<T>, stopped: T): Promise<T> => {
    try {
      return await work()
    } catch (err) {
      if (err instanceof Stopped) return stopped
      throw err
    }
  }
  const failed = (why: AiProblem): AnswerResult => ({ is: 'failed', why })

  /** It hung at a message's wish: the pieces after that one are questions, or each would wait for it again. */
  let hangs = false
  async function wish(talk: Talk, text: string, signal?: AbortSignal): Promise<Wish> {
    if (!ai || hangs || text.length > LONGEST_WISH) return 'question'
    // The room the question itself will need: Ollama loads the model again for every other, and would do it twice for each question.
    const room = roomFor(ai, askWhole(talk.title, numbered(talk.lines, 0, talk.lines.length), text))
    try {
      const said = readWish((await ai.ask({ ...askWish(text), room, limitMs: WISH_MS }, signal)).text)
      return said === 'points' && asksOneThing(text) ? 'question' : said
    } catch (err) {
      hangs = err instanceof Error && err.message === NOT_IN_TIME
      // Whatever went wrong, or "stop": the question is answered, or not, as if this had never been asked.
      return 'question'
    }
  }

  /** The parts of a talk asked one after another. Null when the model went away in the middle. */
  async function eachPart<P extends Shown, T>(held: HeldAi, parts: P[], show: Show, lookAt: (part: P) => Look<T>, signal?: AbortSignal): Promise<{ part: P; heard: Heard<T>[] }[] | null> {
    const out: { part: P; heard: Heard<T>[] }[] = []
    let gone = 0
    for (const part of parts) {
      const heard = await look(held, part, show, lookAt(part), signal)
      out.push({ part, heard })
      gone = heard.some((h) => h.is === 'gone') ? gone + 1 : 0
      if (gone >= Math.min(GONE_AFTER, parts.length)) return null
    }
    return out
  }

  async function points(talk: Talk, signal?: AbortSignal): Promise<PointsResult> {
    const chapters = chapterParts(talk).map((part) => firstWordsOf(talk, part))
    const without = (why: AiProblem): PointsResult => ({ ok: false, why, chapters })
    if (!ai) return without('none')
    const trailer = trailerOf(talk.lines)
    const parts = partsOf(talk).filter((part) => linesOf(part, trailer).length > 0)
    const answers = await eachPart(ai, parts, withoutTrailer(talk.lines, trailer), (part) => ({
      request: (shown) => askPoint(talk.title, part.name, shown),
      read: (text, shown) => readPoint(String(text), shown)
    }), signal)
    if (!answers) return without('failed')

    let read = 0
    // "Intro" with nothing said of it is no point, whatever the model called the part.
    const settled = (part: TalkPart, point: TalkPoint, say: string | null, aside = false): Found[] => [{ point, note: say ?? point.words, aside: aside || (point.say === null && opensOrCloses(part)) }]
    // A chapter with no answer keeps its name and first words. A piece of one is left out: the chapter's other pieces have its name.
    const unanswered = (part: TalkPart): Found[] => (part.name && !part.cut ? settled(part, firstWordsOf(talk, part), null) : [])
    const all = answers.flatMap(({ part, heard }, i) => {
      const said = heard.flatMap((h) => (h.is === 'heard' ? [h.value] : []))
      // A chapter in two pieces has a point in the one that holds something.
      const best = said.find((s) => s.kind === 'TALK') ?? said[0]
      if (!best) return unanswered(part)
      read++
      const own = linesOf(part, trailer)
      const named = best.lines.filter((n) => !trailer.has(n))
      // It gave a sentence and no line of this part: the two lines that share most with it, if any do.
      const lines = named.length > 0 ? named : carrying(talk.lines, own, best.say)
      if (lines.length === 0) return unanswered(part)
      const aside = best.kind === 'ADVERT' || (best.kind === 'HELLO' && !keepsHello(part, i === 0, i === answers.length - 1))
      return settled(part, pointFrom(talk, lines, best.say, part.name), best.say, aside)
    })
    if (read === 0) return without('failed')
    // A Short that is all greeting and advert still says something: better that than nothing.
    const kept = all.some((p) => !p.aside) ? all.filter((p) => !p.aside) : all
    return kept.length > 0 ? { ok: true, points: await sorted(ai, talk.title, kept, signal) } : without('failed')
  }

  /**
   * The points, the small ones among more than five marked. A model that goes
   * away here costs nobody their points: with fewer than three ballots none of
   * them is small.
   */
  async function sorted(held: HeldAi, title: string, all: Found[], signal?: AbortSignal): Promise<TalkPoint[]> {
    if (all.length <= SENT_UNSORTED) return all.map((p) => p.point)
    const orders = ballotOrders(all.length)
    const ballots: Ballot[] = []
    for (const [i, order] of orders.entries()) {
      // It ends when three can no longer be had, and not after two that failed: a model that gave two empty answers has not gone away.
      if (ballots.length + orders.length - i < FEWEST_BALLOTS) break
      const show: Show = ({ from, to }) => order.slice(from, to).map((n, k) => `${from + k + 1}. ${all[n].note}`).join('\n')
      const heard = await look(held, { from: 0, to: order.length }, show, { request: (shown) => askSort(title, shown), read: (text, shown) => readSort(String(text), shown) }, signal)
      // A list in two pieces is one ballot, and one of the two may name none.
      const named = new Map<number, number>()
      for (const h of heard) {
        if (h.is === 'heard') for (const [place, n] of h.value.entries()) if (!named.has(order[n])) named.set(order[n], place)
      }
      if (named.size > 0 && heard.every((h) => h.is === 'heard')) ballots.push(named)
    }
    const strong = strongOf(ballots, all.length)
    return all.map(({ point }, i) => (strong.has(i) ? point : { ...point, small: true }))
  }

  async function answer(talk: Talk, question: string, signal?: AbortSignal, onSecondLook?: () => void): Promise<AnswerResult> {
    const { lines } = talk
    const trailer = trailerOf(lines)
    const byWords = (most: number): TalkPlace[] =>
      [...new Set(linesWithWords(lines, question).map((n) => trailer.get(n) ?? n))].slice(0, most).map((n) => answerAt(lines, n, n))
    if (!ai) return { is: 'wordsOnly', places: byWords(3) }

    const whole = { from: 0, to: lines.length }
    const show: Show = ({ from, to }) => numbered(lines, from, to)
    const settle = <T extends { lines: number[]; say: string }>(heard: Heard<T>[]): AnswerResult | null => {
      const named = heard.flatMap((h) => (h.is === 'heard' && h.value.lines.length > 0 ? [h.value] : []))
      if (named.length > 0) return { is: 'found', places: placesFrom(lines, named, trailer) }
      // Never "not found" when a piece was not read.
      return heard.every((h) => h.is === 'heard') ? null : failed('failed')
    }
    const first = settle(await look(ai, whole, show, {
      request: (shown) => askWhole(talk.title, shown, question),
      read: readWhole
    }, signal))
    if (first) return first

    const again = (shown: string): CompletionRequest => askAgain(talk.title, shown, question)
    if (piecesOf(ai, whole, show, again).length <= MOST_THINKING) {
      onSecondLook?.()
      const second = settle(await look(ai, whole, show, { request: again, read: (text, shown) => readAgain(String(text), shown) }, signal))
      if (second) return second
    }
    const places = byWords(1)
    return places.length > 0 ? { is: 'closest', places } : { is: 'notFound' }
  }

  async function subject(talk: Talk, question: string, signal?: AbortSignal): Promise<AnswerResult> {
    if (ai) {
      const trailer = trailerOf(talk.lines)
      /*
       * The trailer is shown here, unlike for the points. Measured 2026-12-25:
       * the one passage of an interview about a president was named by the
       * trailer's line alone; the part that holds it was taken for "only
       * touched". What is named there is sent from where it is really said.
       */
      const answers = await eachPart(ai, equalParts(talk), ({ from, to }) => numbered(talk.lines, from, to), () => ({
        request: (shown) => askSubject(talk.title, shown, question),
        read: (text, shown) => readSubject(String(text), shown)
      }), signal)
      if (!answers) return failed('failed')
      const places = answers.flatMap(({ heard }) =>
        heard.flatMap((h) => {
          if (h.is !== 'heard' || !h.value.much) return []
          const named = [...new Set(h.value.lines.map((n) => trailer.get(n) ?? n))].sort((a, b) => a - b)
          const lines = named.length > 0 ? named : carrying(talk.lines, linesOf(h.shown, trailer), h.value.say)
          if (lines.length === 0) return []
          const point = pointFrom(talk, lines, h.value.say, null)
          return [{ point: { ...point, name: chapterAt(talk, point.start) }, share: shares(question, lines.map((n) => talk.lines[n].text).join(' ')) }]
        })
      )
      // Those that say the question's own words first, six at most, and one of two that show the same words; then in the talk's order.
      const kept: typeof places = []
      for (const place of places.sort((a, b) => b.share - a.share)) {
        const known = kept.some(({ point }) => point.start < place.point.end && place.point.start < point.end)
        if (!known && kept.length < MOST_SUBJECT_PLACES) kept.push(place)
      }
      if (kept.length > 0) return { is: 'subject', places: kept.map((p) => p.point).sort((a, b) => a.start - b.start) }
    }
    return answer(talk, question, signal)
  }

  return {
    who: ai ? ai.who : chosen,
    wish,
    points: (talk, signal) => unlessStopped(() => points(talk, signal), { ok: false, why: 'stopped', chapters: [] }),
    answer: (talk, question, { signal, onSecondLook } = {}) => unlessStopped(() => answer(talk, question, signal, onSecondLook), failed('stopped')),
    subject: (talk, question, signal) => unlessStopped(() => subject(talk, question, signal), failed('stopped'))
  }
}

const linesOf = ({ from, to }: Shown, trailer: ReadonlyMap<number, number>): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i).filter((n) => !trailer.has(n))

/** A part as it is asked about: a line that is only the trailer's is said again where it belongs. */
const withoutTrailer =
  (lines: readonly TalkLine[], trailer: ReadonlyMap<number, number>): Show =>
  (shown) =>
    linesOf(shown, trailer).map((n) => numbered(lines, n, n + 1)).join('\n')

/** The one or two lines that share most with a sentence, two words at least. */
function carrying(lines: readonly TalkLine[], among: readonly number[], say: string | null): number[] {
  let best: { n: number; share: number } | null = null
  for (const n of among) {
    const share = shares(say ?? '', `${lines[n].text} ${among.includes(n + 1) ? lines[n + 1].text : ''}`)
    if (share >= 2 && share > (best?.share ?? 0)) best = { n, share }
  }
  return best ? [best.n, ...(among.includes(best.n + 1) ? [best.n + 1] : [])] : []
}
