import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isBotKey } from '@shared/telegramKey'
import type { PhoneMessage } from '@shared/phoneMessage'
import type { Wish } from '@shared/talk'

/**
 * `userData/phone/phone.json`: the key, whose phone it is, and what the phone
 * sent and has no answer yet.
 *
 * - THE KEY STANDS IN THIS FILE AND NO OTHER, readable by this user alone. Not
 *   in the settings, whose failed write is silent (main/store.ts): here that would
 *   lose a message.
 * - What came and how far Telegram has been read are ONE write, a whole file
 *   renamed over the old one, and only a write that landed counts.
 * - A file that is NOT THERE means "not connected", and so does one that is
 *   there and is no connection. Then the page offers no Disconnect, so whatever
 *   else stands in the folder goes at once: the key, and the words of videos.
 *   One that is only held for a moment is asked for again and nothing is
 *   touched; the settings file was once written over that way
 *   (docs/SECURITY.md §28 c).
 * - After `forget` nothing is ever written again, whoever still tries.
 *
 * No Electron import, so a test drives it against a temp folder.
 */

/** What one part of a message was answered with; `noWords`: that there are no words of the video. */
export type Given = Wish | 'noWords'

/** A message with no answer yet, and how far the answering got. */
export interface Waiting extends PhoneMessage {
  /** The times its work was begun: a message that has ended 3dit twice is not begun a third time. */
  tries: number
  /** The parts of it that are answered (a link, then the question beside it). */
  step: number
  /** The "Got it" on the phone, which becomes the answer. */
  note: number | null
  /** What the part in hand was taken for. The model is not asked that again after a start in between: it may say another word. */
  kind: Wish | null
  /** What the parts before it were answered with: most of it comes once for a message. */
  had: Given[]
}

export interface PhoneFile {
  v: 1
  key: string
  /** The bot's name, without the @. */
  bot: string
  phone: { chat: number; name: string }
  /** The first update of Telegram's not yet in `waiting`. */
  next: number
  waiting: Waiting[]
  /** The last messages answered, for an update that comes twice. */
  done: number[]
  /** The video the next question is about: the last one asked for. '' where that could not be read, or was stopped; null before the first. */
  video: string | null
  /** Messages about a video, 3dit's and the person's, for a reply to one: [message, video]. */
  about: [number, string][]
  /** "Stay reachable while plugged in". */
  stay: boolean
  /** When Telegram last answered, by its own clock, in seconds. */
  heard: number
}

const FILE = 'phone.json'
const TEMP = 'phone.json.tmp'
/** Written the moment Disconnect is pressed, and gone with the rest: whatever ends 3dit before that, or holds the folder, the next start removes it and connects nothing. */
const LEFT = 'disconnected'

/** The disk, handed in so that a test can refuse, or stop dead between two steps. Each throws as Node's own does. */
export interface PhoneDisk {
  read: (path: string) => string
  /** The whole text, on the disk before it returns. */
  write: (path: string, text: string) => void
  rename: (from: string, to: string) => void
  exists: (path: string) => boolean
  makeDir: (path: string) => void
  /** A file or a whole folder; one that is not there is no failure. */
  remove: (path: string) => void
}

export const codeOf = (err: unknown): string => String((err as { code?: unknown } | null)?.code ?? '')

export const DISK: PhoneDisk = {
  read: (path) => readFileSync(path, 'utf8'),
  write: (path, text) => writeFileSync(path, text, { encoding: 'utf8', mode: 0o600, flush: true }),
  rename: renameSync,
  exists: (path) => {
    try {
      statSync(path)
      return true
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return false
      throw err
    }
  },
  makeDir: (path) => void mkdirSync(path, { recursive: true, mode: 0o700 }),
  remove: (path) => rmSync(path, { recursive: true, force: true })
}

const isNumber = (value: unknown): value is number => Number.isSafeInteger(value)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function waitingFrom(raw: unknown): Waiting | null {
  const m = raw as Partial<Waiting> | null
  if (!m || !isNumber(m.id) || typeof m.text !== 'string') return null
  const links = list(m.links).filter((l): l is string => typeof l === 'string')
  return { id: m.id, text: m.text, links, replyTo: isNumber(m.replyTo) ? m.replyTo : null, tries: isNumber(m.tries) ? m.tries : 0, step: isNumber(m.step) ? m.step : 0, note: isNumber(m.note) ? m.note : null, kind: typeof m.kind === 'string' ? m.kind : null, had: list(m.had).filter((h): h is Given => typeof h === 'string') }
}

function fileFrom(text: string): PhoneFile | null {
  let raw: Partial<PhoneFile> | null
  try {
    raw = JSON.parse(text) as typeof raw
  } catch {
    // Never handed on: V8's error quotes the text, and the key is in it.
    return null
  }
  if (typeof raw?.key !== 'string' || !isBotKey(raw.key) || typeof raw.bot !== 'string' || !isNumber(raw.phone?.chat) || !isNumber(raw.next)) return null
  return {
    v: 1,
    key: raw.key,
    bot: raw.bot,
    phone: { chat: raw.phone.chat, name: String(raw.phone.name ?? '') },
    next: raw.next,
    waiting: list(raw.waiting).map(waitingFrom).filter((m) => m !== null),
    done: list(raw.done).filter(isNumber),
    video: typeof raw.video === 'string' ? raw.video : null,
    about: list(raw.about).filter((a): a is [number, string] => Array.isArray(a) && isNumber(a[0]) && typeof a[1] === 'string'),
    stay: raw.stay === true,
    heard: typeof raw.heard === 'number' ? raw.heard : 0
  }
}

export type StoreRead =
  | { is: 'none' }
  | { is: 'file'; file: PhoneFile }
  /** Something has it: not an empty one. */
  | { is: 'held' }
  /** What a Disconnect did not get to, or could not remove. */
  | { is: 'left' }

export interface PhoneStore {
  read: () => StoreRead
  /** The first write, over whatever an earlier connection left. */
  create: (file: PhoneFile) => boolean
  /** `gone`: somebody removed the file, or `forget` did, and it is not made again. */
  save: (file: PhoneFile) => 'saved' | 'disk' | 'gone'
  /** Whether somebody removed the file: the connection is over, and the key with it. */
  gone: () => boolean
  /** Takes out what no connection needs: a reading's leftovers. Only while the folder's lock is held. */
  sweep: () => void
  /** Disconnect was pressed: from here on the next start connects nothing. */
  leave: () => void
  /** The key and everything beside it, off the disk. False when something still holds it. */
  forget: () => boolean
  /** Nothing is written after this, and what is there stays. */
  close: () => void
}

/** What the folder holds while a phone is connected (`.lock` is sidecar/lock.ts's, `talks` talks.ts's). */
const KEPT = new Set([FILE, '.lock', 'talks'])

export function createStore(dir: string, disk: PhoneDisk = DISK, log: (code: 'damaged') => void = () => undefined): PhoneStore {
  const at = (name: string): string => join(dir, name)
  let closed = false

  function write(file: PhoneFile): boolean {
    try {
      disk.makeDir(dir)
      disk.write(at(TEMP), JSON.stringify(file))
      disk.rename(at(TEMP), at(FILE))
      return true
    } catch {
      return false
    }
  }
  function gone(): boolean {
    try {
      return closed || !disk.exists(at(FILE))
    } catch {
      return false
    }
  }
  function sweep(keep: (name: string) => boolean): void {
    let names: string[] = []
    try {
      names = readdirSync(dir)
    } catch {
      // Not there yet.
    }
    for (const name of names) {
      if (keep(name)) continue
      try {
        disk.remove(at(name))
      } catch {
        // Held: the next start has it.
      }
    }
  }

  /** No connection: everything goes but a lock, which another copy of 3dit may hold this moment to make one. */
  function clear(): void {
    sweep((name) => name === '.lock')
    try {
      if (readdirSync(dir).length === 0) disk.remove(dir)
    } catch {
      // Not there.
    }
  }
  function leave(): void {
    try {
      disk.makeDir(dir)
      disk.write(at(LEFT), '')
    } catch {
      // Then the file is removed whole, or emptied, or held; the page says that it is still there.
    }
  }

  return {
    read: () => {
      try {
        if (disk.exists(at(LEFT))) return { is: 'left' }
        if (!disk.exists(at(FILE))) {
          clear()
          return { is: 'none' }
        }
        const text = disk.read(at(FILE))
        // Emptied by a Disconnect that got no further.
        if (text === '') return { is: 'left' }
        const file = fileFrom(text)
        if (file) return { is: 'file', file }
        // Nothing can be read out of it again, and the key may stand in it.
        disk.remove(at(FILE))
        log('damaged')
        clear()
        return { is: 'none' }
      } catch (err) {
        return { is: codeOf(err) === 'ENOENT' ? 'none' : 'held' }
      }
    },
    create: (file) => {
      if (closed) return false
      sweep((name) => name === '.lock')
      return write(file)
    },
    save: (file) => (gone() ? 'gone' : write(file) ? 'saved' : 'disk'),
    gone,
    sweep: () => sweep((name) => KEPT.has(name)),
    leave,
    forget: () => {
      closed = true
      try {
        // Emptied first: a folder that will not go must not keep the key.
        for (const name of [FILE, TEMP]) if (disk.exists(at(name))) disk.write(at(name), '')
        disk.remove(dir)
        return true
      } catch {
        leave()
        return false
      }
    },
    close: () => {
      closed = true
    }
  }
}
