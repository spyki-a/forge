import type { PhoneText } from '@shared/phoneWords'
import { POLL_BYTES, POLL_S, type Answer, type Ask } from './telegram'

/**
 * The two ways through to the phone: `listen` asks Telegram for what came, for
 * as long as it runs, and `createOutbox` says what 3dit has to say, one message
 * at a time.
 */

/** Resolves after `ms`, or at once when `signal` is, or has been, aborted. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const end = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
      resolve()
    }
    const timer = setTimeout(end, ms)
    signal.addEventListener('abort', end, { once: true })
  })
}

const S = 1000
/** After one failure and the next, in seconds; then once a minute, for as long as it takes. */
const AGAIN = [1, 2, 4, 8, 16, 30]
const again = (failed: number): number => (AGAIN[failed - 1] ?? 60) * S
/** A refused key is asked about three times in a minute, then rarely; never for the last time, so that a passing fault does not end it. */
const KEY_AGAIN = [5, 15, 40]
/** Another reader: the newest wins and the other is told, so two of them push each other out for ever. */
const TAKEN_AGAIN = [5, 5]
/** The disk refused what came. Telegram still holds it. */
const DISK_AGAIN = 10 * S
/** A computer that said it goes to sleep and did not say that it woke. */
const ASLEEP = 60 * S

export type HeardLine = 'listening' | 'unreached' | 'key' | 'taken' | 'disk'

export interface ListenOptions {
  ask: Ask
  signal: AbortSignal
  /** The first update not yet put away. */
  next: () => number
  /**
   * What came, and Telegram's clock. It moves `next` itself, and only when the
   * messages are on the disk: that number is what tells Telegram to forget them.
   * False: they are not, and the same ones are asked for again.
   */
  keep: (updates: readonly unknown[], now: number | null) => boolean | Promise<boolean>
  line: (line: HeardLine) => void
}

export interface Listening {
  /** The computer goes to sleep: what is asked now would only hang until it wakes. */
  sleep: () => void
  /** It woke, and asks at once. */
  wake: () => void
}

export function listen(o: ListenOptions): Listening {
  let turn = new AbortController()
  let rest = 0

  async function run(): Promise<void> {
    /** In a row, and of which kind. */
    let failed = 0
    let kind = ''
    /** The first ask, and the first after a failure or a sleep, waits for nothing to come: or the page would say "Connecting…" for half a minute with everything well. */
    let first = true
    while (!o.signal.aborted) {
      if (turn.signal.aborted) {
        turn = new AbortController()
        failed = 0
        first = true
      }
      const now = AbortSignal.any([o.signal, turn.signal])
      if (rest > 0) {
        const ms = rest
        rest = 0
        await pause(ms, now)
        continue
      }
      const began = Date.now()
      const from = o.next()
      const got = await o.ask('getUpdates', { offset: from, limit: 10, timeout: first ? 0 : POLL_S, allowed_updates: ['message'] }, { limitMs: (POLL_S + 15) * S, maxBytes: POLL_BYTES, signal: now })
      if (now.aborted) continue
      if (got.ok) {
        const long = !first
        failed = 0
        first = false
        const updates = Array.isArray(got.result) ? got.result : []
        // Whatever goes wrong in there, the listening goes on.
        const kept = await Promise.resolve()
          .then(() => o.keep(updates, got.now))
          .catch(() => false)
        if (o.signal.aborted) return
        o.line(kept ? 'listening' : 'disk')
        if (!kept) await pause(DISK_AGAIN, now)
        // Something in between that answers for Telegram at once, and with nothing new, must not be asked ten times a second.
        else if (long && o.next() === from && Date.now() - began < S) await pause(S, now)
        continue
      }
      const same = got.why === 'key' || got.why === 'taken' ? got.why : 'unreached'
      failed = same === kind ? failed + 1 : 1
      kind = same
      first = true
      if (got.why === 'wait') {
        const ms = (got.waitS ?? 5) * S
        if (ms > 30 * S) o.line('unreached')
        await pause(ms, now)
      } else if (same === 'key') {
        if (failed > KEY_AGAIN.length - 1) o.line('key')
        await pause((KEY_AGAIN[failed - 1] ?? 600) * S, now)
      } else if (same === 'taken') {
        // One is what a copy of ours that has just closed leaves behind.
        if (failed > TAKEN_AGAIN.length) o.line('taken')
        await pause((TAKEN_AGAIN[failed - 1] ?? 60) * S, now)
      } else {
        if (failed > 1) o.line('unreached')
        await pause(again(failed), now)
      }
    }
  }
  void run()

  return {
    sleep: () => {
      rest = ASLEEP
      turn.abort()
    },
    wake: () => {
      rest = 0
      turn.abort()
    }
  }
}

/** Telegram asks for no more than one message a second in one chat (its FAQ). */
const APART = 1100

export interface OutboxOptions {
  ask: Ask
  signal: AbortSignal
  /** The one chat it ever writes to. */
  chat: number
  /** The person blocked the bot: nothing goes out until they write again (`reopen`). */
  shut: () => void
}

export interface Outbox {
  /** Its number, or null: refused, stopped, or Telegram took it and its answer was lost. */
  say: (text: PhoneText, o?: { signal?: AbortSignal; quiet?: boolean }) => Promise<number | null>
  /** The same message with other words. False when Telegram will not change it (the person deleted it), or loses it every time. */
  change: (id: number, text: PhoneText, signal?: AbortSignal) => Promise<boolean>
  reopen: () => void
}

export function createOutbox(o: OutboxOptions): Outbox {
  let last: Promise<unknown> = Promise.resolve()
  let sentAt = 0
  let blocked = false

  /** One request to its end. What is said of each refusal is the table in the tests (tests/phoneDoor.test.ts). */
  async function deliver(method: string, params: Record<string, unknown>, bare: Record<string, unknown> | null, signal: AbortSignal): Promise<Answer | null> {
    let failed = 0
    let lost = 0
    let body = params
    while (!blocked) {
      await pause(Math.max(0, Math.min(APART, sentAt + APART - Date.now())), signal)
      if (signal.aborted) return null
      sentAt = Date.now()
      const got = await o.ask(method, body, { signal: o.signal })
      if (got.ok) return got
      switch (got.why) {
        case 'wait':
          await pause((got.waitS ?? 5) * S, signal)
          break
        case 'refused':
          // Something in how it is written: the bare words once, then this message is given up, so that it never holds up the next.
          if (bare === null || body === bare) return got
          body = bare
          break
        case 'shut':
          blocked = true
          o.shut()
          return got
        case 'same':
          return got
        case 'lost':
          // A message goes twice at most: where every answer is lost it would come for ever. An edit may go more often, but not for ever either: everything behind it waits.
          if (++lost > (method === 'sendMessage' ? 1 : 2)) return method === 'sendMessage' ? got : { ok: false, why: 'refused' }
          await pause(again(lost), signal)
          // The next goes when Telegram answers again, or a dead minute of Wi-Fi would eat them all.
          while (!signal.aborted && !(await o.ask('getMe', {}, { limitMs: 45 * S, signal })).ok) await pause(again(++failed), signal)
          failed = 0
          break
        default:
          // It never reached Telegram, so it waits for as long as that takes. The page says why (`listen`).
          await pause(again(++failed), signal)
      }
    }
    return null
  }

  function queued<T>(run: () => Promise<T>): Promise<T> {
    const mine = last.then(run)
    last = mine
    return mine
  }
  const base = (text: PhoneText): Record<string, unknown> => ({ chat_id: o.chat, text: text.text })
  const whole = (text: PhoneText): Record<string, unknown> => ({ ...base(text), entities: text.entities, link_preview_options: { is_disabled: true } })
  const both = (signal?: AbortSignal): AbortSignal => (signal ? AbortSignal.any([o.signal, signal]) : o.signal)

  return {
    say: (text, { signal, quiet } = {}) =>
      queued(async () => {
        const got = await deliver('sendMessage', { ...whole(text), ...(quiet ? { disable_notification: true } : {}) }, base(text), both(signal))
        const id = got?.ok ? (got.result as { message_id?: unknown } | null)?.message_id : null
        return Number.isSafeInteger(id) ? (id as number) : null
      }),
    change: (id, text, signal) =>
      queued(async () => {
        const got = await deliver('editMessageText', { ...whole(text), message_id: id }, null, both(signal))
        return got === null || got.ok || got.why !== 'refused'
      }),
    reopen: () => {
      blocked = false
    }
  }
}
