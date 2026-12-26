import type { PhoneText } from '@shared/phoneWords'
import * as words from '@shared/phoneWords'
import { wantOf } from '@shared/phoneMessage'
import type { AnswerResult, AskKind, BestParts, PointsResult, ReadResult, Talk, WhoAnswers, Wish } from '@shared/talk'
import { pause, type Outbox } from './door'
import type { Given, PhoneFile, Waiting } from './store'
import type { Talks } from './talks'

/**
 * What is done about each message.
 *
 * EVERY MESSAGE IS LOOKED AT THE MOMENT IT COMES, the work running or not: a
 * "stop" is obeyed, and what needs no reading is answered. Only the work waits
 * its turn, one at a time, and says so on the phone.
 *
 * A message leaves the disk (`waiting`) when its answer has gone out, never
 * before, so whatever ends 3dit in between, the next start answers it: twice at
 * worst, which cannot be closed (the phone has the answer and the disk does not
 * know it yet).
 */

/** The reader (reader.ts), as the desk uses it. */
export interface PhoneReader {
  readTalk: (id: string, o: { signal: AbortSignal }) => Promise<ReadResult>
  whoAnswers: () => Promise<WhoAnswers | null>
  startJob: () => Promise<PhoneJob>
}

export interface PhoneJob {
  /** The AI chosen for the whole of it. When it does not answer: the server elsewhere the person chose, or null, any on this computer. */
  who: WhoAnswers | null
  /** What a message wants that code left as a question. One it is still, whenever no AI can say. */
  wish: (talk: Talk, text: string, signal: AbortSignal) => Promise<Wish>
  points: (talk: Talk, signal: AbortSignal) => Promise<PointsResult>
  answer: (talk: Talk, question: string, o: { signal: AbortSignal; onSecondLook: () => void }) => Promise<AnswerResult>
  subject: (talk: Talk, question: string, signal: AbortSignal) => Promise<AnswerResult>
}

export interface DeskOptions {
  outbox: Outbox
  talks: Talks
  reader: PhoneReader
  asksIn: (text: string) => { kind: AskKind; text: string }[]
  bestParts: (talk: Talk) => BestParts
  file: () => PhoneFile
  /** In memory at once, and on the disk with it. */
  write: (change: Partial<PhoneFile>) => void
  /** A fixed code for the log: never a word of the person's or of a talk. */
  log: (code: DeskCode) => void
  changed: () => void
}

export type DeskCode = `video not read: ${Exclude<ReadResult, { ok: true }>['why']}` | `no key points: ${'none' | 'failed'}` | 'an answer failed' | 'given up'

export interface Desk {
  /**
   * Messages that are on the disk already, in the order they were sent. `before`:
   * they were there at a start, so they were taken once, and no line is too long
   * for them now.
   */
  arrived: (messages: readonly Waiting[], before?: boolean) => void
  /** Whether a video is being read, and how many messages wait behind the work in hand. */
  reading: () => boolean
  waiting: () => number
  /** The phone cannot be written to: the work in hand is dropped, the rest waits (`arrived`). */
  shut: () => void
  /** 3dit is closed in good order: the work in hand is begun again next time, and that counts as no try. */
  quit: () => void
  /** Disconnected: resolves when the work in hand has let go. */
  end: () => Promise<void>
  /** The computer goes to sleep: a reading that fails over it is tried again. */
  sleep: () => void
}

/** Videos that wait behind the one being read. */
const VIDEOS_MAX = 5
/** Questions and links together: past this, somebody is only pressing. */
const LINE_MAX = 20
const TRIES = 2
/** After a sleep the Wi-Fi takes a few seconds. This clock stands still while the computer sleeps, so they count from its waking. */
const AWAKE_MS = 10_000

/** The work in hand. */
interface Hand {
  message: Waiting
  stop: AbortController
  done: Promise<void>
  begun: boolean
  /** The line on the phone that still promises something: "Got it", "Looking…". Null when it has become an answer. */
  note: number | null
}

type Step = { do: 'video'; id: string } | { do: 'ask'; kind: AskKind; text: string }

export function createDesk(o: DeskOptions): Desk {
  const line: Waiting[] = []
  let hand: Hand | null = null
  let shut = false
  let ended = false
  let sleeps = 0
  /** "Got it" on its way out, by message: what it says, and its number when it is there. */
  const notes = new Map<number, Promise<{ text: string; id: number | null }>>()
  /** The work in hand, but not one that was told to stop and is still letting go. */
  const busy = (): Hand | null => (hand?.stop.signal.aborted ? null : hand)

  const videosIn = (m: Waiting): string[] => {
    const want = wantOf(m)
    return want.is === 'videos' ? want.ids : []
  }
  const now = (id: number): Waiting | undefined => o.file().waiting.find((m) => m.id === id)
  const alter = (id: number, change: Partial<Waiting>): void => o.write({ waiting: o.file().waiting.map((m) => (m.id === id ? { ...m, ...change } : m)) })
  const drop = (...ids: number[]): void => o.write({ waiting: o.file().waiting.filter((m) => !ids.includes(m.id)), done: [...o.file().done, ...ids].slice(-50) })
  const isAbout = (message: number | null, id: string): void => {
    if (message !== null) o.write({ about: [...o.file().about.filter(([m]) => m !== message), [message, id] as [number, string]].slice(-200) })
  }
  /** The video a question means: that of the message it answers, or the last one asked for ('' where there are no words of that). */
  const videoOf = (m: Waiting): string | null => o.file().about.find(([message]) => message === m.replyTo)?.[1] ?? o.file().video

  /* ------------------------------------------------ what needs no reading */

  async function answer(m: Waiting, text: string): Promise<void> {
    await o.outbox.say(words.plainText(text))
    if (!ended) drop(m.id)
  }

  function stop(m: Waiting): void {
    const waited = line.splice(0)
    const was = busy()
    was?.stop.abort()
    const promised = [...waited, ...(was ? [was.message] : [])].map((w) => ({ hand: was?.message === w && was.begun ? was : null, note: now(w.id)?.note ?? null, sent: notes.get(w.id) }))
    // Off the disk before "Stopped." is said: a start after this must not begin them again.
    drop(...waited.map((w) => w.id), ...(was ? [was.message.id] : []))
    for (const w of waited) notes.delete(w.id)
    void answer(m, waited.length > 0 ? words.STOPPED_ALL : was ? words.STOPPED : words.NOTHING_RUNS).then(async () => {
      // "Got it. I answer this after the video ahead of it.": not any more. What was on its way out before "Stopped." has its number by now.
      for (const { hand: h, note, sent } of promised) {
        const id = h ? h.note : (note ?? (await sent)?.id ?? null)
        if (id !== null && !ended) void o.outbox.change(id, words.plainText(words.STOPPED))
      }
    })
    o.changed()
  }

  function look(m: Waiting, before: Waiting | undefined, taken: boolean): void {
    const want = wantOf(m)
    switch (want.is) {
      case 'stop':
        return stop(m)
      case 'hello':
        return void answer(m, words.HELLO)
      case 'list':
        return void answer(m, words.PLAYLIST)
      case 'noVideo':
        return void answer(m, words.NO_VIDEO_IN_IT)
      case 'elsewhere':
        return void answer(m, words.OTHER_SITE)
      case 'clip':
        return void answer(m, words.NO_CLIPS)
      case 'chat':
        return void answer(m, words.CHATTER)
      case 'noWords':
        // An album is a message for each photo: one answer does.
        return before && wantOf(before).is === 'noWords' ? drop(m.id) : void answer(m, words.TEXT_ONLY)
      case 'videos':
        if (!taken && line.flatMap(videosIn).length >= VIDEOS_MAX) return void answer(m, words.FULL)
        if (!taken && line.length >= LINE_MAX) return void answer(m, words.LINE_FULL)
        line.push(m)
        note(m, false)
        if (want.more) void o.outbox.say(words.plainText(words.FIRST_THREE))
        return
      case 'question':
        if (!taken && line.length >= LINE_MAX) return void answer(m, words.LINE_FULL)
        if (!videoOf(m) && ahead(line) === 0) return void answer(m, videoOf(m) === null ? words.NO_VIDEO : words.NO_WORDS)
        line.push(m)
        if (busy() || line.length > 1) note(m, true)
    }
  }

  /** The videos in the line, the one in hand among them. */
  const ahead = (before: readonly Waiting[]): number => [...(busy() ? [busy()!.message] : []), ...before].flatMap(videosIn).length

  /** "Got it", once: a message that has its note from before a restart gets no other. */
  function note(m: Waiting, question: boolean): void {
    if (m.note !== null || m.step > 0) return
    const text = busy() || line.length > 1 ? words.waitingWords(ahead(line.slice(0, -1)), question) : words.GOT_IT
    notes.set(
      m.id,
      o.outbox.say(words.plainText(text)).then((id) => {
        if (id !== null && !ended) alter(m.id, { note: id })
        return { text, id }
      })
    )
  }

  /* ------------------------------------------------------------- the work */

  function next(): void {
    if (hand || shut || ended) return
    const message = line.shift()
    if (!message) return
    const stopped = new AbortController()
    const done = work(message, stopped.signal)
      .catch(async () => {
        if (stopped.signal.aborted) return
        // Whatever was thrown is not kept: it may quote the talk.
        o.log('an answer failed')
        await o.outbox.say(words.plainText(words.WENT_WRONG), { signal: stopped.signal })
      })
      .then(() => {
        notes.delete(message.id)
        if (!stopped.signal.aborted) drop(message.id)
        hand = null
        o.changed()
        next()
      })
    hand = { message, stop: stopped, done, begun: false, note: null }
    o.changed()
  }

  async function work(message: Waiting, signal: AbortSignal): Promise<void> {
    const said = await notes.get(message.id)
    const m = now(message.id)
    if (!m || signal.aborted) return
    if (m.tries >= TRIES) {
      o.log('given up')
      await o.outbox.say(words.plainText(words.WENT_WRONG), { signal })
      return
    }
    // Before the work, or the work that ends 3dit would never be counted.
    alter(m.id, { tries: m.tries + 1 })
    const mine = hand!
    mine.begun = true
    const steps = stepsOf(m)
    const job = once(() => o.reader.startJob())
    // What this message was answered with already, before a start in between too. Beside a link the points come anyway, and neither "more" nor a remark asks for anything else.
    const had = new Set<Given>([...m.had, ...(videosIn(m).length > 0 ? (['points', 'more', 'other'] as const) : [])])
    for (const [i, step] of steps.entries()) {
      if (i < m.step) continue
      const slate = i === m.step ? createSlate(mine, m.note, said?.text ?? null, signal) : createSlate(mine, null, null, signal)
      if (step.do === 'video') await video(m, step.id, slate, job, signal, i > 0)
      else if (videosIn(m).length === 0) await ask(m, videoOf(m), step, had, slate, job, signal)
      // Beside a link that could not be read: why it could not is said already. The words beside it may be only its title.
      else if (o.file().video && !isTitle(m)) await ask(m, o.file().video, step, had, slate, job, signal)
      if (signal.aborted) return
      alter(m.id, { step: i + 1, note: null, kind: null, had: [...had] })
    }
  }

  /** A link and the question beside it are points first, then the answer; a message can hold more than one question. */
  function stepsOf(m: Waiting): Step[] {
    const want = wantOf(m)
    if (want.is !== 'videos') return asks(m.text)
    return [...want.ids.map((id): Step => ({ do: 'video', id })), ...(want.question ? asks(want.question) : [])]
  }
  /** YouTube's Share writes the video's title beside its link, and "Why I left the city" is not asked by anybody. */
  function isTitle(m: Waiting): boolean {
    const plain = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
    const want = wantOf(m)
    return want.is === 'videos' && want.ids.some((id) => plain(o.talks.get(id)?.talk.title ?? '') === plain(want.question ?? ''))
  }
  function asks(text: string): Extract<Step, { do: 'ask' }>[] {
    const found = o.asksIn(text)
    return (found.length > 0 ? found : [{ kind: 'question' as const, text }]).map((a) => ({ do: 'ask', ...a }))
  }

  async function video(m: Waiting, id: string, slate: Slate, job: () => Promise<PhoneJob>, signal: AbortSignal, later: boolean): Promise<void> {
    // The last link sent is the one a question means, read or not: an answer from the video before it would pass for this one's.
    o.write({ video: '' })
    let talk = o.talks.get(id)?.talk
    if (!talk) {
      await slate.show(words.plainText(later ? words.READING_NEXT : words.GOT_IT))
      const slept = sleeps
      let read = await o.reader.readTalk(id, { signal })
      // The lid was closed in the middle of it: neither YouTube nor the internet was at fault.
      if (!read.ok && (read.why === 'slow' || read.why === 'offline') && sleeps !== slept) {
        await pause(AWAKE_MS, signal)
        if (!signal.aborted) read = await o.reader.readTalk(id, { signal })
      }
      if (signal.aborted) return
      if (!read.ok) {
        o.log(`video not read: ${read.why}`)
        await slate.finish([words.plainText(words.problemWords(read.why, read.length))])
        return
      }
      talk = read.talk
      o.talks.put({ talk, points: null })
    }
    o.write({ video: id })
    isAbout(m.id, id)
    await points(talk, slate, job, signal)
  }

  async function points(talk: Talk, slate: Slate, job: () => Promise<PhoneJob>, signal: AbortSignal): Promise<void> {
    const kept = o.talks.get(talk.id)?.points
    if (kept) return slate.finish(words.pointsMessages(talk, kept, o.bestParts(talk)), talk.id)
    await slate.show(words.lookingWords(talk), talk.id)
    const j = await job()
    const got = await j.points(talk, signal)
    if (signal.aborted) return
    if (got.ok) {
      o.talks.put({ talk, points: got.points })
      return slate.finish(words.pointsMessages(talk, got.points, o.bestParts(talk)), talk.id)
    }
    const why = got.why === 'none' ? 'none' : 'failed'
    o.log(`no key points: ${why}`)
    await slate.finish(words.chaptersMessages(talk, got.chapters, o.bestParts(talk), why, j.who), talk.id)
  }

  async function ask(m: Waiting, id: string | null, { kind: sorted, text }: { kind: AskKind; text: string }, had: Set<Given>, slate: Slate, job: () => Promise<PhoneJob>, signal: AbortSignal): Promise<void> {
    /** Another piece of the message had it. */
    const repeats = (given: Given): boolean => had.has(given) || !had.add(given)
    const kept = id ? o.talks.get(id) : null
    if (!kept) return repeats('noWords') ? undefined : slate.finish([words.plainText(id === null ? words.NO_VIDEO : id === '' ? words.NO_WORDS : words.FORGOTTEN)])
    const { talk } = kept
    // The word it had before a start in between; else code's, which is sure of whatever it does not call a question.
    const wish = now(m.id)?.kind ?? (sorted === 'question' ? await (await job()).wish(talk, text, signal) : sorted)
    if (signal.aborted) return
    // No points yet: "more" is the points.
    const kind = wish === 'more' && !kept.points ? 'points' : wish
    alter(m.id, { kind })
    // Two questions are two; the rest comes once, however many pieces of the message ask for it.
    if (kind !== 'question' && kind !== 'subject' && repeats(kind)) return
    if (kind === 'other') return slate.finish([words.plainText(words.CHATTER)])
    if (kind === 'more') return slate.finish(words.moreMessages(talk, kept.points!), talk.id)
    if (kind === 'points') return points(talk, slate, job, signal)
    if (kind === 'best') return slate.finish(words.bestMessages(talk, o.bestParts(talk)), talk.id)
    if (kind === 'subject') await slate.show(words.plainText(words.LOOKING_THROUGH), talk.id)
    const j = await job()
    const again = (): void => void slate.show(words.plainText(words.LOOKING_AGAIN), talk.id)
    const got = kind === 'subject' ? await j.subject(talk, text, signal) : await j.answer(talk, text, { signal, onSecondLook: again })
    if (signal.aborted) return
    if (got.is === 'failed') o.log('an answer failed')
    await slate.finish(words.answerMessages(talk, got, j.who), talk.id)
  }

  /* ------------------------------------------------------------ the slate */

  /** One place on the phone: "Got it" is written there, wiped, and in the end it is the answer, or its first message. */
  interface Slate {
    show: (text: PhoneText, video?: string) => Promise<void>
    finish: (texts: PhoneText[], video?: string) => Promise<void>
  }
  function createSlate(mine: Hand, note: number | null, said: string | null, signal: AbortSignal): Slate {
    let id = note
    mine.note = note
    let last: Promise<void> = Promise.resolve()
    const write = async (text: PhoneText, video?: string): Promise<void> => {
      id = await o.outbox.say(text, { signal })
      if (video && !ended) isAbout(id, video)
    }
    return {
      show: (text, video) => {
        last = last.then(async () => {
          if (id === null) {
            await write(text, video)
            mine.note = id
            // As "Got it" is: or a start in between would leave "Looking…" on the phone for good, beside the answer.
            if (!ended && !signal.aborted) alter(mine.message.id, { note: id })
          }
          // An edit to the same words is a second of waiting for nothing.
          else if (text.text !== said) await o.outbox.change(id, text, signal)
        })
        return last
      },
      finish: async ([first, ...rest], video) => {
        await last
        // One the person has deleted cannot become the answer, and the answer is not lost with it.
        if (id === null || !(await o.outbox.change(id, first, signal))) await write(first, video)
        else if (video) isAbout(id, video)
        // It holds the answer now, and "stop" must not write over that.
        if (!signal.aborted) mine.note = null
        for (const text of rest) await write(text, video)
      }
    }
  }

  const once = <T>(make: () => Promise<T>): (() => Promise<T>) => {
    let made: Promise<T> | null = null
    return () => (made ??= make())
  }

  return {
    arrived: (messages, before = false) => {
      shut = false
      o.outbox.reopen()
      for (const [i, m] of messages.entries()) look(m, messages[i - 1], before)
      next()
    },
    reading: () => busy() !== null && videosIn(busy()!.message).length > 0,
    waiting: () => line.length,
    shut: () => {
      shut = true
      if (!hand) return
      hand.stop.abort()
      drop(hand.message.id)
    },
    quit: () => {
      ended = true
      if (!hand) return
      hand.stop.abort()
      const m = now(hand.message.id)
      if (m && hand.begun) alter(m.id, { tries: m.tries - 1 })
    },
    end: async () => {
      ended = true
      hand?.stop.abort()
      await hand?.done
    },
    sleep: () => void sleeps++
  }
}
