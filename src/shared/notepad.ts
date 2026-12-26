/**
 * The Notepad (UI Round 2, the owner's drawing of 2026-12-25): notes, reminders
 * and a calendar, one for the whole app. What is in it, how it stands in its
 * own file (`userData/notepad.json`, src/main/notepad.ts), what crosses to the
 * page (`notepad:read`, `notepad:put`), when a reminder is due, and its words.
 *
 * WHERE IT NEVER GOES. A person writes a client's name, a price or a password
 * here. So it is never in the project, the settings, the log, the report or
 * anything an AI is sent: only the files tests/notepadPrivacy.test.ts names may
 * import this one, a problem crosses as a code, and no parse error leaves
 * `padFrom`, because JSON.parse quotes the text it stopped at.
 *
 * THIS FILE IMPORTS NOTHING: main, the preload and the page all read it
 * (tests/importRings.test.ts).
 */

export interface PadNote {
  id: string
  /** The first line is its title: there is no other. */
  text: string
  /** Milliseconds, for the order of the list. */
  changedAt: number
}

export interface PadReminder {
  id: string
  text: string
  /** 'YYYY-MM-DDTHH:MM' as the clock on the wall says it, in whatever time zone the computer is then. */
  at: string
  /** The same form; null until it is answered with Done. */
  doneAt: string | null
}

/** The three boxes half filled in: of a new reminder (`NEW_REMINDER`), or of the one with this id being changed. */
export interface PadDraft {
  id: string
  text: string
  day: string
  time: string
}

export const NEW_REMINDER = 'new'

export interface Pad {
  notes: PadNote[]
  reminders: PadReminder[]
  /** Kept in the file too: a half-written reminder is a person's words like any other. */
  drafts: PadDraft[]
}

export const emptyPad = (): Pad => ({ notes: [], reminders: [], drafts: [] })

/** One thing added or changed, or one gone. The page sends each as it is typed. */
export type PadChange =
  | { list: 'notes'; item: PadNote }
  | { list: 'reminders'; item: PadReminder }
  | { list: 'drafts'; item: PadDraft }
  | { list: keyof Pad; gone: string }

/**
 * - `unread`: the file is there and could not be opened. Nothing is written until it is.
 * - `disk`: what was typed is in memory and not on the disk yet; main goes on trying.
 * - `recovered`: the file was damaged, and a copy of it was kept, or it had gone. What could be read is here.
 * - `long`, `full`: that one change is past a limit and is not kept.
 */
export type PadProblem = 'unread' | 'disk' | 'recovered' | 'long' | 'full'

export interface PadAnswer {
  pad: Pad
  problem: PadProblem | null
  /** The first day of the week where this computer is: 1 Monday to 7 Sunday. */
  firstDay: number
}

export const PAD_CHANNELS = { read: 'notepad:read', put: 'notepad:put' } as const

export const PAD_NOTE_MAX = 100_000
export const PAD_REMINDER_MAX = 300
/** Of notes, of reminders. */
export const PAD_ITEMS_MAX = 500
/** The whole file, in bytes. */
export const PAD_BYTES_MAX = 4 * 1024 * 1024
/** "In 10 minutes". */
export const PAD_AGAIN_MS = 10 * 60_000

export const PAD_WORDS = {
  passed: 'That time has passed. Pick a later one.',
  noTime: 'Pick a day and a time.',
  tooLongToRemind: 'This is too long for a reminder. Put it in a note.',
  nothingToRemember: 'Nothing to remember yet.',
  noNotes: 'No notes yet.',
  whileOpen: 'Reminders show while 3dit is open. One you miss shows the next time you open it.',
  here: 'Kept on this computer.'
} as const

/** What each problem says on screen. */
export const PAD_PROBLEMS: Record<PadProblem, string> = {
  unread: 'The Notepad could not be opened. 3dit is trying again. If this stays, close 3dit and open it again.',
  disk: 'The Notepad could not be saved. Your words are still here: copy them before you close 3dit.',
  recovered: 'The Notepad’s file was damaged or missing. What could be read is here. If it was damaged, the old file was kept.',
  long: 'This note is too long to keep. Start another one.',
  full: 'The Notepad is full. Delete something to make room.'
}

/* ------------------------------------------------------------------ the clock */

const two = (n: number): string => String(n).padStart(2, '0')

/** What the clock on the wall says: by the local getters, never toISOString, which is another day for half the world every evening. */
export function localMinute(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

/** A day there is, the year 0002 too: a day box says that while 2026 is being typed into it. */
export function isDay(v: unknown): v is string {
  const m = typeof v === 'string' ? /^(\d{4})-(\d\d)-(\d\d)$/.exec(v) : null
  if (!m) return false
  const d = new Date(0)
  d.setUTCFullYear(+m[1], +m[2] - 1, +m[3])
  return d.toISOString().slice(0, 10) === v
}

export const isTime = (v: unknown): v is string => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)

export const isMinute = (v: unknown): v is string => typeof v === 'string' && v[10] === 'T' && isDay(v.slice(0, 10)) && isTime(v.slice(11))

/**
 * The reminders that are due: a comparison of two things the clock says. So one
 * set for the 02:30 that a clock going forward jumps over is due at 03:00, and
 * one in the hour that comes twice is due the first time.
 */
export const dueNow = (reminders: readonly PadReminder[], minute: string): PadReminder[] => reminders.filter((r) => r.doneAt === null && r.at <= minute)

/** One reminder at one time: put off, or changed, it is another. */
export const reminderKey = (r: Pick<PadReminder, 'id' | 'at'>): string => `${r.id}@${r.at}`

/* --------------------------------------------------------------- a change, made */

/** The pad with a change in it. The page and main both make it here, so the two never differ. */
export function withChange(pad: Pad, change: PadChange): Pad {
  const list = pad[change.list] as { id: string }[]
  const next =
    'gone' in change
      ? list.filter((it) => it.id !== change.gone)
      : list.some((it) => it.id === change.item.id)
        ? list.map((it) => (it.id === change.item.id ? change.item : it))
        : [...list, change.item]
  return { ...pad, [change.list]: next }
}

/* ----------------------------------------------------------- read as a stranger's */

type Loose = Record<string, unknown>
const loose = (v: unknown): Loose | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : null)
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
const isWhen = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const itemOf = {
  notes: (v: Loose): PadNote | null => (isId(v.id) && typeof v.text === 'string' && isWhen(v.changedAt) ? { id: v.id, text: v.text, changedAt: v.changedAt } : null),
  reminders: (v: Loose): PadReminder | null =>
    isId(v.id) && typeof v.text === 'string' && isMinute(v.at) && (v.doneAt === null || isMinute(v.doneAt)) ? { id: v.id, text: v.text, at: v.at, doneAt: v.doneAt } : null,
  // A day or a time still being typed is an empty box: kept as it is.
  drafts: (v: Loose): PadDraft | null =>
    isId(v.id) && typeof v.text === 'string' && (v.day === '' || isDay(v.day)) && (v.time === '' || isTime(v.time)) ? { id: v.id, text: v.text, day: v.day, time: v.time } : null
}

/** The change a page sent, or null when it is not one. */
export function changeFrom(raw: unknown): PadChange | null {
  const v = loose(raw)
  if (!v || typeof v.list !== 'string' || !Object.hasOwn(itemOf, v.list)) return null
  const list = v.list as keyof Pad
  if ('gone' in v) return isId(v.gone) ? { list, gone: v.gone } : null
  const item = loose(v.item)
  const read = item && itemOf[list](item)
  return read ? ({ list, item: read } as PadChange) : null
}

export interface PadRead {
  pad: Pad
  /** How many times it had been written: the larger of two copies is the newer. */
  saves: number
  /** Something in it was not as it is written, so the file is to be kept beside the one that replaces it. */
  damaged: boolean
}

/**
 * The Notepad in a file's text, read item by item, so that one bad item loses
 * only itself. Words are never what is dropped: a reminder with no readable
 * time comes back as a note. Null when nothing of the shape is there. Never
 * throws, and says nothing of why: what JSON.parse says holds the words.
 */
export function padFrom(text: string, newId: () => string, now: number): PadRead | null {
  let file: Loose | null
  try {
    file = loose(JSON.parse(text))
  } catch {
    return null
  }
  if (!file || (!Array.isArray(file.notes) && !Array.isArray(file.reminders))) return null

  // Another version's file is read for what this one knows, and kept.
  let damaged = file.notepad !== 1
  const pad = emptyPad()
  const taken = new Set<string>()
  const wordsOf = (v: Loose | null): string => (typeof v?.text === 'string' && v.text.trim() !== '' ? v.text : '')
  const read = <T extends { id: string }>(list: keyof Pad, of: (v: Loose) => T | null, mend: (v: Loose, id: string) => T | null): T[] => {
    const raw = file[list]
    if (raw === undefined && list === 'drafts') return []
    if (!Array.isArray(raw)) {
      damaged = true
      return []
    }
    return raw.flatMap((one) => {
      const v = loose(one)
      const blank = typeof v?.text === 'string' && v.text.trim() === ''
      // An empty note is one that was open when the app went: nothing is lost with it.
      if (blank) return []
      let item = v && of(v)
      if (item && !taken.has(`${list}:${item.id}`)) {
        taken.add(`${list}:${item.id}`)
        return [item]
      }
      damaged = true
      if (!v || !wordsOf(v)) return []
      const id = isId(v.id) && !taken.has(`${list}:${v.id}`) ? v.id : newId()
      item = item ? { ...item, id } : mend(v, id)
      if (!item) {
        pad.notes.push({ id: newId(), text: wordsOf(v), changedAt: now })
        return []
      }
      taken.add(`${list}:${id}`)
      return [item]
    })
  }
  pad.notes.push(...read('notes', itemOf.notes, (v, id) => ({ id, text: wordsOf(v), changedAt: isWhen(v.changedAt) ? v.changedAt : now })))
  pad.reminders = read('reminders', itemOf.reminders, (v, id) => (isMinute(v.at) ? { id, text: wordsOf(v), at: v.at, doneAt: null } : null))
  pad.drafts = read('drafts', itemOf.drafts, () => null)
  // The boxes of a reminder that is not here any more: its words are a note.
  const homeless = (d: PadDraft): boolean => d.id !== NEW_REMINDER && !pad.reminders.some((r) => r.id === d.id)
  for (const d of pad.drafts.filter(homeless)) pad.notes.push({ id: newId(), text: d.text, changedAt: now })
  pad.drafts = pad.drafts.filter((d) => !homeless(d))
  return { pad, saves: isWhen(file.saves) ? file.saves : 0, damaged }
}
