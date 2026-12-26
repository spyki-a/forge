/**
 * A talk: what is kept of a video whose words were read for the phone, and
 * what the reader (src/main/phone/reader.ts) answers about it. Types only.
 *
 * What counts is the talk's OWN words. A model points at lines by their
 * numbers; code copies the words and the times. Measured 2026-12-25 on the
 * owner's model and five talks: its own sentences were sometimes false
 * (a joke taken as a fact), the lines it named were nearly always right.
 *
 * THIS FILE IMPORTS NOTHING (tests/importRings.test.ts).
 */

/** About 25 words of the captions, as they were said. Seconds. */
export interface TalkLine {
  start: number
  end: number
  text: string
}

export interface TalkChapter {
  start: number
  end: number
  name: string
}

export interface Talk {
  v: 1
  /** YouTube's video id: the only part of a link that is ever kept or used. */
  id: string
  title: string
  channel: string
  /** Seconds. */
  length: number
  /** The captions' language as YouTube names it. */
  language: string
  lines: TalkLine[]
  /** The video's own chapters; empty when it has none. */
  chapters: TalkChapter[]
  /** YouTube's most replayed graph, 0 to 1; empty when it gives none. */
  replays: { start: number; end: number; value: number }[]
  /** When the captions mark laughter and applause, in seconds. */
  laughs: number[]
  claps: number[]
  /** Milliseconds. */
  readAt: number
}

/** Why a video could not be read. Each has its own sentence for the phone (src/shared/phoneWords.ts). */
export type ReadProblem =
  | 'gone'
  | 'signIn'
  | 'busy'
  | 'offline'
  | 'slow'
  | 'live'
  | 'long'
  /** More words than any talk of four hours has. */
  | 'tooMuch'
  | 'noCaptions'
  | 'noLanguage'
  /** The small program that reads links is missing, or too old for YouTube, and a newer one could not be fetched. */
  | 'tool'
  | 'stopped'
  | 'unknown'

export type ReadResult = { ok: true; talk: Talk } | { ok: false; why: ReadProblem; length?: number }

/** A place in the talk with its exact words, ready to be sent. */
export interface TalkPlace {
  start: number
  end: number
  words: string
}

export interface TalkPoint extends TalkPlace {
  /** The chapter's own name, or null. */
  name: string | null
  /** The model's one sentence, or null when code sees that it cannot stand. Only a point has one, never an answer. */
  say: string | null
  /** Left out of the message with the key points: it is sent for "more". */
  small?: true
}

/** Who answers, decided once when a job starts and held for all of it. */
export interface WhoAnswers {
  /** As the app names it: "LM Studio on this computer", or the host's name. */
  label: string
  /** Nothing asked leaves this computer. */
  here: boolean
}

/** `none`: no AI answers. `failed`: it answered, but not in a way that can be read, or it stopped half way. */
export type AiProblem = 'none' | 'failed' | 'stopped'

export type PointsResult =
  | { ok: true; points: TalkPoint[] }
  /** The chapters with their first words, when there are any: they need no AI. */
  | { ok: false; why: AiProblem; chapters: TalkPoint[] }

export interface BestParts {
  /** Most replayed first. */
  replayed: TalkPlace[]
  /** Most laughs first. */
  laughed: TalkPlace[]
}

export type AnswerResult =
  | { is: 'found'; places: TalkPlace[] }
  /** Nothing found, but these lines hold most of the question's words. */
  | { is: 'closest'; places: TalkPlace[] }
  /** A subject looked for part by part: each part that is really about it, in the talk's order. */
  | { is: 'subject'; places: TalkPoint[] }
  | { is: 'notFound' }
  /** No AI: only the question's words were looked for. */
  | { is: 'wordsOnly'; places: TalkPlace[] }
  | { is: 'failed'; why: AiProblem }

/** What a message asks for, as code's patterns sort it (talkAsk.ts): what none of them is sure of is a `question`. `more`: the points that were left out. */
export type AskKind = 'points' | 'more' | 'best' | 'subject' | 'question'

/** The same once the model was asked about what code left as a `question`. `other`: thanks, a remark, an order. */
export type Wish = AskKind | 'other'
