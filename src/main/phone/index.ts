import { randomInt } from 'node:crypto'
import { uptime } from 'node:os'
import { join } from 'node:path'
import type { ConnectProblem, PhoneLine, PhoneStatus } from '@shared/phone'
import { digitsIn, readMessage, type Incoming } from '@shared/phoneMessage'
import { GOODBYE, awayWords, plainText, spoken } from '@shared/phoneWords'
import type { AskKind, BestParts, Talk, WhoAnswers } from '@shared/talk'
import { keyIn } from '@shared/telegramKey'
import { nodePackFs } from '../sidecar/install'
import { LockRefused, acquireLock, pidAlive, type PackLock } from '../sidecar/lock'
import { createAwake, type Awake, type Power } from './awake'
import { createDesk, type Desk, type DeskCode, type PhoneReader } from './desk'
import { createOutbox, listen, pause, type HeardLine, type Listening, type Outbox } from './door'
import { DISK, createStore, type PhoneDisk, type PhoneFile, type PhoneStore, type Waiting } from './store'
import { createTalks, type Talks } from './talks'
import { POLL_BYTES, telegram, type Ask } from './telegram'

/**
 * The phone (Settings > Telegram): a person's own Telegram bot carries a YouTube
 * link in, and the words of the video back. This file connects, holds the one
 * connection there may be, and ends it.
 *
 * WHOSE PHONE IT IS. The page shows six digits, and the first private chat that
 * sends them is the phone. Nobody else is ever answered, before or after: a
 * stranger who finds the bot does not learn that anybody listens. The key is not
 * on the disk until then, so Cancel has nothing to remove.
 *
 * NOTHING IS LOST. What comes is on the disk before Telegram is told to forget
 * it (`take`), and leaves it when it is answered (desk.ts).
 *
 * WHAT IT NEVER TOUCHES: the open project, the window (but for the status it is
 * told), the settings, the person's downloads. Its reading, its stop signals and
 * its folder, `userData/phone/`, are its own. The one thing it shares is the
 * app's yt-dlp, which a link of its may fetch or renew (ingest/fresh.ts).
 *
 * Without a phone connected it costs one look for a file, at the start.
 */

export interface PhoneDeps {
  /** userData/phone. */
  dir: string
  /** False in an installed app, for now: Telegram is never asked there, whatever is on the disk. */
  open: boolean
  fetch: typeof globalThis.fetch
  reader: PhoneReader
  asksIn: (text: string) => { kind: AskKind; text: string }[]
  bestParts: (talk: Talk) => BestParts
  /** Null where "Stay reachable while plugged in" is not offered: on Windows, until it was tried there. */
  power: Power | null
  changed: (status: PhoneStatus) => void
  /** Fixed words with a code: nothing of the person's, of a talk or of Telegram's is ever in one. */
  log: (line: PhoneLog) => void
  /** For the tests. */
  disk?: PhoneDisk
  lock?: typeof acquireLock
  newDigits?: () => string
}

export type PhoneLog = DeskCode | `telegram: ${PhoneLine}` | `telegram: heard again after ${number} min` | 'the phone’s file was damaged, and removed' | 'the phone’s file could not be removed'

export interface Phone {
  status: () => PhoneStatus
  connect: (text: string) => Promise<void>
  newDigits: () => Promise<void>
  cancel: () => void
  setStay: (on: boolean) => void
  disconnect: () => Promise<void>
  /** Picks up the phone connected before. */
  start: () => void
  /** At a quit: everything is on the disk and the lock is let go of when it returns. */
  stop: () => void
  /** For the log, which takes them out of every line (src/main/index.ts); the one being checked too. */
  keys: () => string[]
  sleep: () => void
  wake: () => void
}

/** How long the digits stand. */
export const DIGITS_MS = 600_000
/** Wrong numbers from one chat, after which it is not read until there are new digits; and from all of them, which ends the digits. */
export const TRIES_CHAT = 3
export const TRIES_ALL = 30
const CHECK_MS = 15_000
const AGAIN_HELD_MS = 5_000
const AGAIN_TWICE_MS = 15_000
const HOUR_MS = 3_600_000
const DAY_S = 86_400

type View =
  | { is: 'off'; problem?: ConnectProblem }
  | { is: 'checking' }
  | { is: 'digits'; bot: string; digits: string | null; why?: 'over' | 'tries' | 'unreached'; wrong: boolean }
  | { is: 'on'; bot: string; phone: string; line: PhoneLine; leftBehind?: true }

/** The time between the key and the phone. */
interface Pairing {
  ask: Ask
  bot: string
  next: number
  /** Ends these digits: their clock and their listening. */
  stage: AbortController
  /** Ends them when they are too old, by the clock on the wall: the one that ends them otherwise stands still while the computer sleeps. */
  old: () => boolean
}

interface Connection {
  file: PhoneFile
  ask: Ask
  store: PhoneStore
  talks: Talks
  lock: PackLock
  outbox: Outbox
  desk: Desk
  awake: Awake | null
  /** Telegram has answered since this start: until then what waits on the disk is not begun, since there may be no internet at all. */
  heard: boolean
  /** When it last did, by this computer's clock. */
  goodAt: number
  savedHeard: number
  /** Something of `file` is not on the disk. */
  unsaved: boolean
  /** The person blocked the bot. */
  shut: boolean
}

/** One more than the last update's number; null where there is none. Never compared with the number before: after a quiet week Telegram starts anywhere, also lower. */
function afterLast(updates: readonly unknown[]): number | null {
  const ids = updates.map((u) => (u as { update_id?: unknown } | null)?.update_id).filter((id): id is number => Number.isSafeInteger(id))
  return ids.length > 0 ? ids[ids.length - 1] + 1 : null
}

const waitingOf = (message: Incoming['message']): Waiting => ({ ...message, tries: 0, step: 0, note: null, kind: null, had: [] })

export function createPhone(o: PhoneDeps): Phone {
  const disk = o.disk ?? DISK
  let view: View = { is: 'off' }
  let key: string | null = null
  /** The key of a goodbye still on its way. */
  let parting: string | null = null
  /** Everything of the connection in hand, or of the try for one, ends with this. */
  let live = new AbortController()
  let pairing: Pairing | null = null
  let on: Connection | null = null
  let listening: Listening | null = null
  let ending: Promise<void> | null = null
  /** The app is closing. */
  let ended = false
  let ai: WhoAnswers | null = null
  let told = ''

  const newStore = (): PhoneStore => createStore(o.dir, disk, () => o.log('the phone’s file was damaged, and removed'))

  /* ---------------------------------------------------------- what is seen */

  function snapshot(): PhoneStatus {
    if (!o.open) return { is: 'closed' }
    if (view.is !== 'on') return view
    const { bot, phone, line, leftBehind } = view
    return {
      is: 'on',
      bot,
      phone,
      line: on?.shut && line === 'listening' ? 'shut' : line,
      reading: on?.desk.reading() ?? false,
      waiting: on?.desk.waiting() ?? 0,
      ai,
      stay: o.power && on ? { on: on.file.stay, held: on.awake?.held() ?? 'no' } : null,
      ...(leftBehind ? { leftBehind } : {})
    }
  }
  function changed(): void {
    const status = snapshot()
    const text = JSON.stringify(status)
    if (text === told) return
    told = text
    try {
      o.changed(status)
    } catch {
      // A window on its way out. What the phone hears does not hang on who is looking.
    }
  }
  function show(next: View): void {
    view = next
    changed()
  }

  let asking = false
  /** Asked when somebody looks and around each piece of work, never by a clock: LM Studio writes down every ask. */
  function lookAtAi(): void {
    if (asking || view.is !== 'on') return
    asking = true
    void o.reader
      .whoAnswers()
      .catch(() => null)
      .then((who) => {
        asking = false
        ai = who
        changed()
      })
  }

  /** Ends whatever goes on, and is the start of what comes next. */
  function begin(): AbortSignal {
    live.abort()
    live = new AbortController()
    listening = null
    pairing = null
    return live.signal
  }

  function giveUp(problem?: ConnectProblem): void {
    begin()
    key = null
    show(problem ? { is: 'off', problem } : { is: 'off' })
  }

  /* -------------------------------------------------------- the connecting */

  async function connect(text: string): Promise<void> {
    if (!o.open || view.is !== 'off') return
    // Another copy of 3dit may have connected a phone since this one looked.
    start()
    if (view.is !== 'off') return
    const given = typeof text === 'string' ? keyIn(text) : null
    if (!given) return show({ is: 'off', problem: 'notAKey' })
    const signal = begin()
    key = given
    show({ is: 'checking' })
    const ask = telegram(given, o)
    const me = await ask('getMe', {}, { limitMs: CHECK_MS, signal })
    if (signal.aborted) return
    if (!me.ok) return giveUp(me.why === 'key' ? 'refused' : 'unreached')
    const bot = (me.result as { username?: unknown } | null)?.username
    const hook = await ask('getWebhookInfo', {}, { limitMs: CHECK_MS, signal })
    if (signal.aborted) return
    if (!hook.ok || typeof bot !== 'string') return giveUp('unreached')
    // It works for somebody else's program, which taking the webhook away would silently break.
    if ((hook.result as { url?: unknown } | null)?.url) return giveUp('webhook')
    pairing = { ask, bot, next: 0, stage: new AbortController(), old: () => false }
    await showDigits(pairing, signal, () => giveUp('unreached'))
  }

  async function showDigits(p: Pairing, all: AbortSignal, unreached: () => void): Promise<void> {
    p.stage.abort()
    p.stage = new AbortController()
    const signal = AbortSignal.any([all, p.stage.signal])
    // Telegram holds a day of messages: yesterday's wrong numbers, or a stranger's, would use up these digits the moment they show.
    for (let round = 0; round < 100; round++) {
      const held = await p.ask('getUpdates', { offset: p.next, limit: 100, timeout: 0, allowed_updates: ['message'] }, { limitMs: CHECK_MS, maxBytes: POLL_BYTES, signal })
      if (signal.aborted) return
      if (!held.ok) return held.why === 'taken' ? giveUp('webhook') : unreached()
      const next = afterLast(Array.isArray(held.result) ? held.result : [])
      if (next === null) break
      p.next = next
    }

    const digits = o.newDigits?.() ?? String(randomInt(1_000_000)).padStart(6, '0')
    const over = (why: 'over' | 'tries'): void => {
      p.stage.abort()
      show({ is: 'digits', bot: p.bot, digits: null, why, wrong: false })
    }
    const until = Date.now() + DIGITS_MS
    p.old = () => {
      if (signal.aborted || on || Date.now() < until) return false
      over('over')
      return true
    }
    void pause(DIGITS_MS, signal).then(p.old)
    show({ is: 'digits', bot: p.bot, digits, wrong: false })

    /** In memory only, and gone with these digits. */
    const wrong = new Map<number, number>()
    let wrongAll = 0
    const pair = async (updates: readonly unknown[], now: number | null): Promise<boolean> => {
      if (p.old()) return true
      const next = afterLast(updates) ?? p.next
      for (const [i, update] of updates.entries()) {
        const who = readMessage(update)
        const said = who && digitsIn(who.message.text)
        if (!who || said === null || (wrong.get(who.chat) ?? 0) >= TRIES_CHAT) continue
        if (said === digits) {
          // Sent in the same breath: the first of what is to be answered.
          const more = updates.slice(i + 1).map(readMessage).filter((m) => m?.chat === who.chat).map((m) => waitingOf(m!.message))
          await paired(p, who, { next, now, more }, signal)
          return true
        }
        wrong.set(who.chat, (wrong.get(who.chat) ?? 0) + 1)
        if (++wrongAll >= TRIES_ALL) {
          over('tries')
          return true
        }
        show({ is: 'digits', bot: p.bot, digits, wrong: true })
      }
      p.next = next
      return true
    }

    listening = listen({
      ask: p.ask,
      signal,
      next: () => on?.file.next ?? p.next,
      keep: (updates, now) => (on ? take(on, updates, now) : pair(updates, now)),
      line: (line) => {
        if (on) lineIs(on, line)
        else if (line === 'key') giveUp('refused')
        else if (line === 'taken') giveUp('webhook')
      }
    })
  }

  async function paired(p: Pairing, who: Incoming, at: { next: number; now: number | null; more: Waiting[] }, signal: AbortSignal): Promise<void> {
    const lock = await takeLock()
    if (signal.aborted) return void (lock !== 'twice' && lock !== 'disk' && lock.releaseSync())
    if (lock === 'disk') return giveUp('disk')
    // Another copy has a phone already: this one says so.
    if (lock === 'twice') return start()
    const file: PhoneFile = {
      v: 1,
      key: key!,
      bot: p.bot,
      phone: { chat: who.chat, name: spoken(who.name, 60) },
      next: at.next,
      // The digits are a message too, and what they are answered with is how 3dit works: as Start is.
      waiting: [{ ...waitingOf(who.message), text: '/start', links: [] }, ...at.more],
      done: [],
      video: null,
      about: [],
      stay: false,
      heard: at.now ?? 0
    }
    const store = newStore()
    if (!store.create(file)) {
      lock.releaseSync()
      // Half of it may be there, the key in it.
      store.forget()
      return giveUp('disk')
    }
    const c = hold(file, store, lock, p.ask, signal)
    c.heard = true
    lineIs(c, 'listening')
    c.desk.arrived(file.waiting)
  }

  /* ------------------------------------------------------- the connection */

  async function takeLock(): Promise<PackLock | 'twice' | 'disk'> {
    let startedAt = 0
    try {
      startedAt = Date.now() - uptime() * 1000
    } catch {
      // It may not be asked here: then a lock is as old as its holder says.
    }
    try {
      disk.makeDir(o.dir)
      return await (o.lock ?? acquireLock)(o.dir, nodePackFs(), {
        pid: process.pid,
        now: Date.now,
        // From before the computer last started: its number is another program's now, and would keep the phone silent.
        isAlive: (pid, since) => since > startedAt && pidAlive(pid)
      })
    } catch (err) {
      return err instanceof LockRefused ? 'twice' : 'disk'
    }
  }

  function hold(file: PhoneFile, store: PhoneStore, lock: PackLock, ask: Ask, signal: AbortSignal): Connection {
    const talks = createTalks(join(o.dir, 'talks'), disk)
    const outbox = createOutbox({
      ask,
      signal,
      chat: file.phone.chat,
      shut: () => {
        c.shut = true
        o.log('telegram: shut')
        c.desk.shut()
        c.awake?.check()
        changed()
      }
    })
    const c: Connection = {
      file,
      ask,
      store,
      talks,
      lock,
      outbox,
      desk: createDesk({
        outbox,
        talks,
        reader: o.reader,
        asksIn: o.asksIn,
        bestParts: o.bestParts,
        file: () => c.file,
        write: (change) => write(c, change),
        log: o.log,
        changed: () => {
          changed()
          lookAtAi()
        }
      }),
      awake: o.power && createAwake(o.power, () => c.file.stay && !c.shut && canBeHeard(c), changed),
      heard: false,
      goodAt: Date.now(),
      savedHeard: file.heard,
      unsaved: false,
      shut: false
    }
    on = c
    store.sweep()
    talks.sweep()
    show({ is: 'on', bot: file.bot, phone: file.phone.name, line: 'starting' })
    c.awake?.start()
    lookAtAi()
    return c
  }

  /** Not while the key is refused, another copy listens or the disk is full: the computer would be kept awake for nothing. */
  function canBeHeard(c: Connection): boolean {
    const line = view.is === 'on' ? view.line : null
    return line === 'listening' || ((line === 'starting' || line === 'unreached') && Date.now() - c.goodAt < HOUR_MS)
  }

  function write(c: Connection, change: Partial<PhoneFile>): void {
    c.file = { ...c.file, ...change }
    c.unsaved = c.store.save(c.file) !== 'saved'
  }

  function lineIs(c: Connection, line: HeardLine): void {
    if (c !== on || view.is !== 'on') return
    if (view.line !== line && line !== 'listening' && line !== 'unreached') o.log(`telegram: ${line}`)
    show({ ...view, line })
    c.awake?.check()
  }

  /** What Telegram had for us, on the disk before `next` moves. */
  function take(c: Connection, updates: readonly unknown[], now: number | null): boolean {
    if (c.store.gone()) {
      forgotten(c)
      return true
    }
    const silent = Date.now() - c.goodAt
    if (c.heard && silent > 5 * 60_000) o.log(`telegram: heard again after ${Math.round(silent / 60_000)} min`)
    c.goodAt = Date.now()
    if (c.unsaved) write(c, {})
    if (now !== null) heardAt(c, now)
    if (!c.heard) {
      c.heard = true
      c.desk.arrived(c.file.waiting, true)
    }

    const known = new Set([...c.file.done, ...c.file.waiting.map((m) => m.id)])
    const mine: Waiting[] = []
    for (const update of updates) {
      const from = readMessage(update)
      if (from?.chat !== c.file.phone.chat || known.has(from.message.id)) continue
      known.add(from.message.id)
      mine.push(waitingOf(from.message))
    }
    const next = afterLast(updates) ?? c.file.next
    if (mine.length === 0) {
      // A stranger's: stepped over, with no answer, no line in the log and no write.
      c.file = { ...c.file, next }
      return true
    }
    const file = { ...c.file, next, waiting: [...c.file.waiting, ...mine] }
    if (c.store.save(file) !== 'saved') return false
    c.file = file
    c.unsaved = false
    // They can write, so they can be written to.
    c.shut = false
    c.desk.arrived(mine)
    changed()
    return true
  }

  /** Telegram's clock, not this computer's: after more than a day out of reach, older messages are gone, and the phone is told so once. */
  function heardAt(c: Connection, now: number): void {
    const away = now - c.file.heard
    if (c.file.heard > 0 && away > DAY_S) void c.outbox.say(plainText(awayWords(away)), { quiet: true })
    c.file = { ...c.file, heard: now }
    if (now - c.savedHeard < 3600 && now >= c.savedHeard) return
    c.savedHeard = now
    write(c, {})
  }

  /** Lets go of everything but the disk. */
  function letGo(c: Connection): void {
    c.talks.close()
    c.store.close()
    c.lock.releaseSync()
    c.awake?.stop()
    if (on === c) on = null
  }

  /** Somebody took the file away by hand, or another copy of 3dit disconnected: that ends it here too. */
  function forgotten(c: Connection): void {
    const work = c.desk.end()
    letGo(c)
    c.store.forget()
    giveUp()
    void work.then(forgetAgain)
  }

  /** A reading that would not stop at once may have written its captions since. */
  function forgetAgain(): void {
    if (view.is === 'off') newStore().forget()
  }

  function start(): void {
    if (!o.open || on) return
    const signal = begin()
    void (async () => {
      while (!signal.aborted) {
        const store = newStore()
        const got = store.read()
        if (got.is === 'none') return view.is === 'off' ? undefined : giveUp()
        if (got.is === 'left') return store.forget() ? giveUp() : show({ is: 'on', bot: '', phone: '', line: 'unreadable', leftBehind: true })
        if (got.is === 'held') {
          if (view.is !== 'on' || view.line !== 'unreadable') o.log('telegram: unreadable')
          show({ is: 'on', bot: '', phone: '', line: 'unreadable' })
          await pause(AGAIN_HELD_MS, signal)
          continue
        }
        const { bot, phone } = got.file
        key = got.file.key
        const was = view.is === 'on' ? view.line : null
        if (was !== 'twice' && was !== 'disk') show({ is: 'on', bot, phone: phone.name, line: 'starting' })
        const lock = await takeLock()
        if (signal.aborted) return void (lock !== 'twice' && lock !== 'disk' && lock.releaseSync())
        // Read again now that nobody else writes it: the copy that held it may have saved since.
        const file = typeof lock === 'string' ? null : store.read()
        if (typeof lock === 'string' || file?.is !== 'file') {
          if (typeof lock !== 'string') lock.releaseSync()
          else if (lock !== was) {
            o.log(`telegram: ${lock}`)
            show({ is: 'on', bot, phone: phone.name, line: lock })
          }
          await pause(AGAIN_TWICE_MS, signal)
          continue
        }
        const c = hold(file.file, store, lock, telegram(file.file.key, o), signal)
        listening = listen({ ask: c.ask, signal, next: () => c.file.next, keep: (updates, now) => take(c, updates, now), line: (line) => lineIs(c, line) })
        return
      }
    })()
  }

  /*
   * In this order: nothing listens, nothing answers, nothing writes, and only
   * then the key and the words go off the disk, or a write that was on its way
   * would put them back. The goodbye is last, and nobody waits for it: with no
   * internet it never comes.
   */
  async function end(): Promise<void> {
    const c = on
    begin()
    // First of all, or a 3dit that ends in the seconds the work needs to let go would be connected again at its next start.
    ;(c?.store ?? newStore()).leave()
    if (c) {
      const work = c.desk.end()
      await Promise.race([work, pause(5000, live.signal)])
      void work.then(forgetAgain)
    }
    // `stop` has done it: the app was closed meanwhile.
    if (ended) return
    remove(c)
    if (!c) return
    parting = c.file.key
    void c.ask('sendMessage', { chat_id: c.file.phone.chat, text: GOODBYE }, { limitMs: 5000 }).then(() => {
      parting = null
    })
  }

  function remove(c: Connection | null): void {
    const { bot, phone } = view as Extract<View, { is: 'on' }>
    if (c) letGo(c)
    key = null
    if ((c?.store ?? newStore()).forget()) return show({ is: 'off' })
    o.log('the phone’s file could not be removed')
    show({ is: 'on', bot, phone, line: 'unreadable', leftBehind: true })
  }

  return {
    status: () => {
      lookAtAi()
      return snapshot()
    },
    connect,
    newDigits: async () => {
      if (view.is !== 'digits' || !pairing) return
      const { bot } = pairing
      await showDigits(pairing, live.signal, () => show({ is: 'digits', bot, digits: null, why: 'unreached', wrong: false }))
    },
    cancel: () => {
      if (view.is === 'checking' || view.is === 'digits') giveUp()
    },
    setStay: (stay) => {
      if (!on || !o.power) return
      write(on, { stay })
      on.awake?.check()
      changed()
    },
    disconnect: () => {
      // The copy that listens has the key in its memory and would write the file again: it is disconnected there.
      if (view.is !== 'on' || (!on && view.line === 'twice')) return Promise.resolve()
      ending ??= end().finally(() => {
        ending = null
      })
      return ending
    },
    start,
    stop: () => {
      const c = on
      ended = true
      c?.desk.quit()
      live.abort()
      if (!c) return
      // Disconnect was pressed and still waits for the work to let go: it is done now, or the key would stay.
      if (ending) return remove(c)
      write(c, {})
      letGo(c)
    },
    keys: () => [key, parting].filter((k): k is string => k !== null),
    sleep: () => {
      on?.desk.sleep()
      listening?.sleep()
    },
    wake: () => {
      pairing?.old()
      listening?.wake()
      on?.awake?.check()
    }
  }
}
