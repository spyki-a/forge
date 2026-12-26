import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PAD_BYTES_MAX,
  PAD_ITEMS_MAX,
  PAD_NOTE_MAX,
  PAD_REMINDER_MAX,
  changeFrom,
  emptyPad,
  localMinute,
  padFrom,
  withChange,
  type Pad,
  type PadAnswer,
  type PadChange,
  type PadProblem,
  type PadRead,
  type PadReminder
} from '@shared/notepad'

/**
 * The Notepad's one owner (src/shared/notepad.ts): the pad in memory, and
 * `userData/notepad.json`.
 *
 * WORDS ARE NOT LOST, as far as a program can see to it:
 *
 * - The page sends every change as it is typed. It is in memory here at once,
 *   and in the file within a second (`PAD_WRITE_MS`), the page alive or not. So
 *   a page that crashes loses nothing it had sent; this process killed, or the
 *   power gone, loses at most that second.
 * - `flush` writes what is waiting NOW: at the quit, when the window has gone,
 *   when the page has crashed, when the computer goes to sleep and when Windows
 *   shuts down, which ends the app with no quit (index.ts). Every write is
 *   synchronous for its sake: one still in the air at a quit could put older
 *   words over the last ones.
 * - Only a file that is NOT THERE is an empty Notepad. The settings take any
 *   error for "use the defaults" (store.ts); here that would show an empty
 *   Notepad for a file a virus scanner held for a moment, and the next word
 *   typed would write over it. A file that cannot be read is asked for again
 *   and nothing is written until it is.
 * - A write is a whole file under another name (`.tmp`), then renamed over the
 *   old one. Windows refuses the rename while something holds the old file, and
 *   the `.tmp` itself while a scanner reads that: it is tried again, and at a
 *   flush the file is written in place. Where a whole `.tmp` is the newer of the
 *   two at the next start, it is what is read.
 * - A damaged file is copied before anything replaces it, and then the good
 *   items in it, or the copy of the last start (`notepad.previous.json`), are
 *   what there is. So is that copy when the file has gone and it has not: a
 *   scanner's quarantine or a cleaning tool takes one and leaves the other.
 *
 * WHAT IS SAID. The log gets one fixed line and the system's code, never a word
 * or a path; `put` throws one fixed sentence at a change it cannot read.
 *
 * No Electron import, so a test drives it against a temp folder.
 */

const FILE = 'notepad.json'
const TEMP = 'notepad.json.tmp'
const PREVIOUS = 'notepad.previous.json'

/** Past this it is not read: no Notepad this app wrote is as large. */
const READ_MAX = 2 * PAD_BYTES_MAX
/** Typing writes at most once in this long. */
export const PAD_WRITE_MS = 1000
/** A refused write is tried this often before the person is told: a scanner lets go in a moment. */
export const PAD_TRIES = 3
/** And then this often, for as long as it takes. */
export const PAD_AGAIN_LATER_MS = 10_000

export const NOT_A_CHANGE = 'That is not a change to the Notepad'

/** No room, or a disk that is failing: written in place, the file would be emptied for nothing. */
const LEAVE_THE_FILE: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT', 'EIO'])

/** The disk, handed in so that a test can refuse. Each throws as Node's own does. */
export interface PadDisk {
  stat: (path: string) => { size: number; isFile: () => boolean }
  read: (path: string) => string
  /** The whole text, and on the disk before it returns. */
  write: (path: string, text: string) => void
  rename: (from: string, to: string) => void
  copy: (from: string, to: string) => void
  remove: (path: string) => void
}

const DISK: PadDisk = {
  stat: (path) => statSync(path),
  read: (path) => readFileSync(path, 'utf8'),
  // Measured on this Mac: 5 ms, and 8 ms for the largest Notepad there can be. Without the flush a power cut can leave a renamed file with nothing in it.
  write: (path, text) => writeFileSync(path, text, { encoding: 'utf8', mode: 0o600, flush: true }),
  rename: renameSync,
  copy: (from, to) => copyFileSync(from, to),
  remove: (path) => rmSync(path, { force: true })
}

export interface NotepadOptions {
  /** The app's own folder. */
  dir: string
  log: (line: string) => void
  /** The first day of the week here, asked for at each read (`firstWeekday`). */
  firstDay?: () => number
  now?: () => Date
  disk?: Partial<PadDisk>
}

export interface Notepad {
  read: () => PadAnswer
  /** Answers once the write that holds the change has landed (null), or at once with why it is not kept. */
  put: (change: unknown) => Promise<PadProblem | null> | PadProblem
  /** Everything typed, on the disk now. */
  flush: () => void
  reminders: () => readonly PadReminder[]
}

type Look = { is: 'none' } | { is: 'bad' } | { is: 'shut'; code: string } | ({ is: 'pad' } & PadRead)

const codeOf = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && /^[A-Z0-9_]{1,24}$/.test(code) ? code : 'unknown'
}
const bytesOf = (item: unknown): number => Buffer.byteLength(JSON.stringify(item))

export function createNotepad(o: NotepadOptions): Notepad {
  const disk = { ...DISK, ...o.disk }
  const now = o.now ?? (() => new Date())
  const at = (name: string): string => join(o.dir, name)

  /** Null until the file has been read. */
  let pad: Pad | null = null
  let bytes = 0
  let saves = 0
  let recovered = false
  /** What is in memory and not in the file. */
  let unsaved = false
  let fails = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let waiting: ((problem: PadProblem | null) => void)[] = []
  /** The last line said, so that a failure that goes on is one line. */
  let said = ''
  const say = (line: string): void => {
    if (line !== said) o.log(line)
    said = line
  }

  function look(name: string): Look {
    try {
      const file = disk.stat(at(name))
      if (!file.isFile() || file.size > READ_MAX) return { is: 'bad' }
      const read = padFrom(disk.read(at(name)), randomUUID, now().getTime())
      return read ? { is: 'pad', ...read } : { is: 'bad' }
    } catch (err) {
      const code = codeOf(err)
      return code === 'ENOENT' ? { is: 'none' } : { is: 'shut', code }
    }
  }

  /** Reads the file, once it can be. Until then `pad` is null, and nothing is written. */
  function open(): void {
    if (pad) return
    const shut = (code: string): void => say(`the Notepad could not be opened (${code})`)
    const file = look(FILE)
    if (file.is === 'shut') return shut(file.code)
    // A whole write whose rename never came: newer words than the file's, or the only ones.
    const left = look(TEMP)
    if (left.is === 'shut') return shut(left.code)
    // Held for a moment too: taken for nothing, the next start would write over the only good copy.
    const previous: Look = file.is === 'pad' ? { is: 'none' } : look(PREVIOUS)
    if (previous.is === 'shut') return shut(previous.code)
    if (file.is === 'bad' || (file.is === 'pad' && file.damaged)) {
      try {
        disk.copy(at(FILE), at(`notepad.damaged-${localMinute(now()).replace(/\D/g, '')}${String(now().getSeconds()).padStart(2, '0')}.json`))
      } catch (err) {
        return shut(codeOf(err))
      }
      recovered = true
      say('the Notepad’s file was damaged: a copy of it was kept')
    }
    let found: PadRead | null = file.is === 'pad' ? file : previous.is === 'pad' ? previous : null
    const newer = left.is === 'pad' && left.saves > (found?.saves ?? -1)
    if (newer) found = left
    // Neither, at a first run, is an empty Notepad and nothing to say.
    if (file.is === 'none' && found !== null && found === previous) {
      recovered = true
      say('the Notepad’s file was missing: the copy of the last start was read')
    }

    pad = found?.pad ?? emptyPad()
    saves = found?.saves ?? 0
    bytes = [...pad.notes, ...pad.reminders, ...pad.drafts].reduce((sum, item) => sum + bytesOf(item), 0)
    if (recovered || newer) {
      // At once: until it is written, every start would make another copy of the damaged one.
      unsaved = true
      write(false)
    } else if (pad.notes.length + pad.reminders.length > 0) keepPrevious()
  }

  /** The Notepad as this start found it, for the day its file is damaged. */
  function keepPrevious(): void {
    try {
      const temp = `${at(PREVIOUS)}.tmp`
      disk.write(temp, text())
      disk.rename(temp, at(PREVIOUS))
    } catch (err) {
      say(`the Notepad’s second copy could not be written (${codeOf(err)})`)
    }
  }

  const text = (): string => JSON.stringify({ notepad: 1, saves, ...pad })

  /** One try. `last`: there may be no other, so what Windows refuses is written in place. */
  function write(last: boolean): void {
    if (timer) clearTimeout(timer)
    timer = null
    try {
      mkdirSync(o.dir, { recursive: true })
      saves++
      const whole = text()
      try {
        disk.write(at(TEMP), whole)
        disk.rename(at(TEMP), at(FILE))
      } catch (err) {
        if (!last || LEAVE_THE_FILE.has(codeOf(err))) throw err
        disk.write(at(FILE), whole)
        try {
          disk.remove(at(TEMP))
        } catch {
          // Held as well: no newer than the file, it is passed over at the next start.
        }
      }
      unsaved = false
      fails = 0
      said = ''
      settle(null)
    } catch (err) {
      fails++
      say(`the Notepad could not be saved (${codeOf(err)})`)
      if (fails >= PAD_TRIES) settle('disk')
      later(fails >= PAD_TRIES ? PAD_AGAIN_LATER_MS : PAD_WRITE_MS)
    }
  }

  function settle(problem: PadProblem | null): void {
    const answered = waiting
    waiting = []
    for (const answer of answered) answer(problem)
  }

  function later(ms: number): void {
    timer ??= setTimeout(() => write(false), ms)
  }

  /**
   * Why a change is not taken. One that leaves less than there was always is, or
   * a Notepad over a limit (a file made by hand) could not be made smaller.
   */
  function refused(change: PadChange, was: { text: string } | undefined, grows: number): PadProblem | null {
    if ('gone' in change) return null
    const most = change.list === 'reminders' ? PAD_REMINDER_MAX : PAD_NOTE_MAX
    if (change.item.text.length > most && change.item.text.length > (was?.text.length ?? 0)) return 'long'
    if (!was && pad![change.list].length >= PAD_ITEMS_MAX) return 'full'
    return grows > 0 && bytes + grows > PAD_BYTES_MAX ? 'full' : null
  }

  return {
    read: () => {
      open()
      const problem = !pad ? 'unread' : fails >= PAD_TRIES ? 'disk' : recovered ? 'recovered' : null
      return { pad: pad ?? emptyPad(), problem, firstDay: o.firstDay?.() ?? 1 }
    },
    put: (raw) => {
      const change = changeFrom(raw)
      if (!change) throw new Error(NOT_A_CHANGE)
      open()
      if (!pad) return 'unread'
      const id = 'gone' in change ? change.gone : change.item.id
      const was = pad[change.list].find((it) => it.id === id)
      const grows = ('gone' in change ? 0 : bytesOf(change.item)) - (was ? bytesOf(was) : 0)
      const why = refused(change, was, grows)
      if (why) return why
      pad = withChange(pad, change)
      bytes += grows
      unsaved = true
      return new Promise((answer) => {
        waiting.push(answer)
        later(PAD_WRITE_MS)
      })
    },
    flush: () => {
      if (pad && unsaved) write(true)
    },
    reminders: () => {
      open()
      return pad?.reminders ?? []
    }
  }
}

/** The first day of the week of a region (`app.getSystemLocale()`), 1 Monday to 7 Sunday; Monday where it says none. */
export function firstWeekday(locale: string): number {
  try {
    const region = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay?: number } }
    return region.getWeekInfo?.().firstDay ?? 1
  } catch {
    return 1
  }
}
