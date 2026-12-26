import type { AnswerResult, BestParts, PointsResult, ReadResult, Talk, TalkPlace, TalkPoint, WhoAnswers, Wish } from '@shared/talk'
import type { PhoneJob, PhoneReader } from '../../src/main/phone/desk'

/*
 * A talk of the tests' own, and a reader that knows nothing else: it finds a
 * line by a word of the question. The real one is tests of its own.
 */

/** Two videos and more, by their ids. */
export const BREAD = 'bread_talk1'
export const TEA = 'tea_talk_22'
export const SHOP = 'shop-talk-3'
export const link = (id: string): string => `https://youtu.be/${id}?si=made_up`

const SAID = [
  'Good morning and welcome to the small bakery behind the station where the oven is never cold',
  'We begin at four because the dough needs three hours before anybody can touch it',
  'Never put the salt straight on the yeast, it does not like it and the bread stays flat',
  'My father sold one loaf for two coins and he still gave the third one away',
  'People ask me about the price of flour and I tell them it has gone up by nine percent',
  'नहीं, a loaf from yesterday is not old, it is ready for toast',
  'The window broke in the storm and we baked with coats on, and that was the best week of the year',
  'If you remember one thing then remember to wait'
]

export function talk(id = BREAD, over: Partial<Talk> = {}): Talk {
  return {
    v: 1,
    id,
    title: id === BREAD ? 'A morning in the bakery' : `The talk called ${id}`,
    channel: 'Station Street',
    length: SAID.length * 60,
    language: 'en-orig',
    lines: SAID.map((text, i) => ({ start: i * 60, end: i * 60 + 12, text })),
    chapters: [
      { start: 0, end: 180, name: 'Before the doors open' },
      { start: 180, end: 480, name: 'What it costs' }
    ],
    replays: [],
    laughs: [],
    claps: [],
    readAt: 0,
    ...over
  }
}

const placeOf = (t: Talk, i: number): TalkPlace => ({ start: t.lines[i].start, end: t.lines[i].end, words: t.lines[i].text })
export const pointsOf = (t: Talk): TalkPoint[] => [
  { ...placeOf(t, 1), name: 'Before the doors open', say: 'The dough needs three hours, so the day begins at four.' },
  { ...placeOf(t, 4), name: null, say: 'Flour costs nine percent more than it did.' },
  { ...placeOf(t, 7), name: null, say: null }
]
export const chaptersOf = (t: Talk): TalkPoint[] => t.chapters.map((c, i) => ({ ...placeOf(t, i * 3), name: c.name, say: null }))
export const BEST: BestParts = { replayed: [placeOf(talk(), 3)], laughed: [placeOf(talk(), 6)] }

export const HERE: WhoAnswers = { label: 'LM Studio on this computer', here: true }

export interface FakeReader extends PhoneReader {
  /** What was asked of it, in order: "read bread_talk1", "wish …", "points …", "answer …". */
  asked: string[]
  /** A video that cannot be read, and why. */
  cannot: Map<string, Extract<ReadResult, { ok: false }>>
  who: WhoAnswers | null
  /** In place of what it would answer. */
  points: ((t: Talk) => PointsResult) | null
  answers: Map<string, AnswerResult>
  /** What the model says of a message code left as a question; it is one when nothing is set. */
  wishes: Map<string, Wish>
  /** How long each kind of work takes. */
  ms: { read: number; wish: number; points: number; answer: number; second: number }
  /** Every signal it was given. */
  signals: AbortSignal[]
  /** Goes on although it was told to stop. */
  deaf: boolean
}

export function fakeReader(talks: Record<string, Talk> = { [BREAD]: talk(), [TEA]: talk(TEA), [SHOP]: talk(SHOP) }): FakeReader {
  const wait = (ms: number, signal: AbortSignal): Promise<boolean> =>
    new Promise((resolve) => {
      const end = (): void => {
        if (reader.deaf && signal.aborted) return
        clearTimeout(timer)
        resolve(!signal.aborted)
      }
      const timer = setTimeout(() => resolve(!signal.aborted), ms)
      if (signal.aborted) end()
      else signal.addEventListener('abort', end, { once: true })
    })
  const find = (t: Talk, question: string): AnswerResult => {
    const words = (question.toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? []).filter((w) => !/^(?:what|about|does|that)$/.test(w))
    const at = t.lines.findIndex((l) => words.some((w) => l.text.toLowerCase().includes(w)))
    return at < 0 ? { is: 'notFound' } : { is: 'found', places: [placeOf(t, at)] }
  }
  const job = (who: WhoAnswers | null): PhoneJob => ({
    who,
    wish: async (t, text, signal) => {
      reader.asked.push(`wish ${t.id}: ${text}`)
      reader.signals.push(signal)
      return (await wait(reader.ms.wish, signal)) && who ? (reader.wishes.get(text) ?? 'question') : 'question'
    },
    points: async (t, signal) => {
      reader.asked.push(`points ${t.id}`)
      reader.signals.push(signal)
      if (!(await wait(reader.ms.points, signal))) return { ok: false, why: 'stopped', chapters: [] }
      if (reader.points) return reader.points(t)
      return who ? { ok: true, points: pointsOf(t) } : { ok: false, why: 'none', chapters: chaptersOf(t) }
    },
    answer: async (t, question, { signal, onSecondLook }) => {
      reader.asked.push(`answer ${t.id}: ${question}`)
      reader.signals.push(signal)
      if (!(await wait(reader.ms.answer, signal))) return { is: 'failed', why: 'stopped' }
      const set = reader.answers.get(question)
      if (set) return set
      if (!who) return { is: 'wordsOnly', places: [] }
      const found = find(t, question)
      if (found.is !== 'notFound') return found
      onSecondLook()
      return (await wait(reader.ms.second, signal)) ? found : { is: 'failed', why: 'stopped' }
    },
    subject: async (t, question, signal) => {
      reader.asked.push(`subject ${t.id}: ${question}`)
      reader.signals.push(signal)
      if (!(await wait(reader.ms.second, signal))) return { is: 'failed', why: 'stopped' }
      return reader.answers.get(question) ?? { is: 'subject', places: [pointsOf(t)[1]] }
    }
  })
  const reader: FakeReader = {
    asked: [],
    cannot: new Map(),
    who: HERE,
    points: null,
    answers: new Map(),
    wishes: new Map(),
    ms: { read: 3000, wish: 200, points: 6000, answer: 1500, second: 8000 },
    signals: [],
    deaf: false,
    readTalk: async (id, { signal }) => {
      reader.asked.push(`read ${id}`)
      reader.signals.push(signal)
      if (!(await wait(reader.ms.read, signal))) return { ok: false, why: 'stopped' }
      const no = reader.cannot.get(id)
      if (no) return no
      return talks[id] ? { ok: true, talk: talks[id] } : { ok: false, why: 'gone' }
    },
    whoAnswers: async () => reader.who,
    startJob: async () => {
      reader.asked.push('job')
      return job(reader.who)
    }
  }
  return reader
}
