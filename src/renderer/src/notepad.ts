import { create } from 'zustand'
import {
  NEW_REMINDER,
  PAD_AGAIN_MS,
  PAD_ITEMS_MAX,
  PAD_PROBLEMS,
  PAD_REMINDER_MAX,
  PAD_WORDS,
  dueNow,
  emptyPad,
  isDay,
  isTime,
  localMinute,
  reminderKey,
  withChange,
  type Pad,
  type PadChange,
  type PadDraft,
  type PadProblem
} from '@shared/notepad'
import { addMonths, monthDays } from '@shared/month'
import { useEditor } from './store'

/**
 * The Notepad as the page has it (src/shared/notepad.ts), a store of its own
 * as the packs' is. Nothing that reads the project, saves it or shows it to an
 * AI reads this one.
 *
 * EVERY CHANGE GOES TO MAIN AS IT IS TYPED (`send`), with no timer here, so a
 * page that crashes or is closed holds no word main has not been sent. Main's
 * answer is never written back over what is on screen: that would move the
 * caret and lose the box's own undo. What main refuses (a note too long, a full
 * Notepad) stays here and says so, and is sent again when there is room.
 */

export type PadSection = 'reminders' | 'calendar' | 'notes'

/** How often the clock is read here. A file main could not open or write is asked about as often. */
export const PAD_TICK_MS = 5000

interface PadState {
  pad: Pad
  /** Main has answered with what is in the file. Until then every box is grey: a word typed would have nowhere to go. */
  ready: boolean
  problem: Extract<PadProblem, 'unread' | 'disk' | 'recovered'> | null
  /** What main would not take, by list and id. */
  refused: Readonly<Record<string, 'long' | 'full'>>
  /** Changes main has not said are on the disk. */
  unsaved: number
  firstDay: number

  /** What the clock says, and what it said when the Notepad was read: due before that, a reminder was missed. */
  now: string
  startedAt: string
  /** Each reminder that has been due, at its time: it stays due until it is answered, though the clock go back. */
  shown: readonly string[]
  /** Put away from the pop-up until then (milliseconds; Infinity is until the next start). */
  away: Readonly<Record<string, number>>
  /** The ids of those due and not answered, the oldest first; and of those the pop-up shows. */
  due: readonly string[]
  popped: readonly string[]

  open: boolean
  section: PadSection
  /** The note that is open, or null for the list of them. Kept when the panel closes. */
  noteId: string | null
  /** The reminder the three boxes are changing, or null for a new one. */
  editing: string | null
  /** What the boxes answered the last press, until they change. */
  says: string | null
  /** The calendar's day, and its month; null is today's. */
  day: string | null
  month: string | null
  /** The new reminder being written was begun in the calendar and has been given no day by hand: it is for the day chosen there. */
  follows: boolean
  /** That the file was damaged or missing has been read: main goes on saying it for as long as it runs. */
  told: boolean

  load: () => Promise<void>
  tick: () => void
  setOpen: (open: boolean) => void
  show: (section: PadSection) => void

  newNote: () => void
  openNote: (id: string | null) => void
  typeNote: (id: string, text: string) => void

  fill: (part: Partial<Omit<PadDraft, 'id'>>) => void
  /** Add, or Save. */
  keep: () => void
  edit: (id: string | null) => void
  done: (id: string, yes: boolean) => void
  again: (id: string) => void
  hide: () => void
  remove: (list: 'notes' | 'reminders', id: string) => void

  choose: (day: string) => void
  turn: (months: number) => void
  toToday: () => void
}

const blank = (text: string): boolean => text.trim() === ''
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

/** The state with the clock read again; itself, when nothing on screen changes by it. */
function withClock(s: PadState): PadState {
  const now = localMinute(new Date())
  const fresh = dueNow(s.pad.reminders, now).map(reminderKey).filter((key) => !s.shown.includes(key))
  const shown = fresh.length > 0 ? [...s.shown, ...fresh] : s.shown
  const waiting = s.pad.reminders.filter((r) => r.doneAt === null && shown.includes(reminderKey(r))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const due = waiting.map((r) => r.id)
  const popped = waiting.filter((r) => (s.away[reminderKey(r)] ?? 0) <= Date.now()).map((r) => r.id)
  if (now === s.now && shown === s.shown && same(due, s.due) && same(popped, s.popped)) return s
  return { ...s, now, shown, due: same(due, s.due) ? s.due : due, popped: same(popped, s.popped) ? s.popped : popped }
}

/** The three boxes: what is half written in them, else the reminder being changed, else a new one at a whole hour, 30 to 90 minutes on: at 17:59 the next one has passed before the words are typed. */
export function boxesOf(s: Pick<PadState, 'pad' | 'editing' | 'section' | 'day'>): PadDraft {
  const id = s.editing ?? NEW_REMINDER
  const half = s.pad.drafts.find((d) => d.id === id)
  if (half) return half
  const was = s.pad.reminders.find((r) => r.id === id)
  if (was) return { id, text: was.text, day: was.at.slice(0, 10), time: was.at.slice(11) }
  const soon = localMinute(new Date(Date.now() + 90 * 60_000))
  const day = (s.section === 'calendar' ? s.day : null) ?? soon.slice(0, 10)
  return { id, text: '', day, time: day === soon.slice(0, 10) ? `${soon.slice(11, 13)}:00` : '09:00' }
}

/** The calendar's month: the one turned to, else today's. */
export const monthOf = (s: Pick<PadState, 'month' | 'now'>): string => s.month ?? s.now.slice(0, 7)
export const dayOf = (s: Pick<PadState, 'day' | 'now'>): string => s.day ?? s.now.slice(0, 10)

/** How many times each thing has been sent: only the answer to the last of them says anything about it. */
const turns = new Map<string, number>()

export const usePad = create<PadState>((set, get) => {
  const send = (change: PadChange): void => {
    const key = `${change.list}:${'gone' in change ? change.gone : change.item.id}`
    const turn = (turns.get(key) ?? 0) + 1
    turns.set(key, turn)
    set((s) => withClock({ ...s, pad: withChange(s.pad, change), unsaved: s.unsaved + 1 }))
    void window.forge
      .putPad(change)
      .catch(() => 'disk' as const)
      .then((problem) => settled(change, problem, turns.get(key) === turn ? key : null))
  }

  const settled = (change: PadChange, problem: PadProblem | null, last: string | null): void => {
    const { problem: before, open } = get()
    const refusal = problem === 'long' || problem === 'full' ? problem : null
    set((s) => {
      const refused = { ...s.refused }
      if (last) delete refused[last]
      if (last && refusal) refused[last] = refusal
      const told = refusal ? s.problem : problem !== null ? 'disk' : s.problem === 'disk' ? null : s.problem
      return { unsaved: s.unsaved - 1, refused, problem: told }
    })
    // With the panel shut its sentence would be read by nobody.
    if (get().problem === 'disk' && before !== 'disk' && !open) useEditor.getState().notify(PAD_PROBLEMS.disk)
    // Something went, so what was too much may have room now.
    if (!('gone' in change) || problem !== null) return
    for (const [key, why] of Object.entries(get().refused)) {
      const [list, id] = key.split(':') as [keyof Pad, string]
      const item = get().pad[list].find((it) => it.id === id)
      if (why === 'full' && item) send({ list, item } as PadChange)
    }
  }

  /** Into the three boxes. */
  const write = (part: Partial<Omit<PadDraft, 'id'>>): void => {
    const boxes = { ...boxesOf(get()), ...part }
    // A year of five figures is no day main would take, and the words beside it would not be kept.
    send({ list: 'drafts', item: { ...boxes, day: isDay(boxes.day) ? boxes.day : '', time: isTime(boxes.time) ? boxes.time : '' } })
  }
  const written = (): PadDraft | undefined => get().pad.drafts.find((d) => d.id === NEW_REMINDER)
  /** The calendar at a day, in the month it is in. */
  const lookAt = (day: string): void => set((s) => ({ day, month: monthDays(monthOf(s), s.firstDay).includes(day) ? monthOf(s) : day.slice(0, 7) }))

  /** An empty note goes when it is left. */
  const leaveNote = (): void => {
    const { noteId, pad } = get()
    const note = pad.notes.find((n) => n.id === noteId)
    if (!note || blank(note.text)) set({ noteId: null })
    if (note && blank(note.text)) send({ list: 'notes', gone: note.id })
  }
  const reminder = (id: string): Pad['reminders'][number] | undefined => get().pad.reminders.find((r) => r.id === id)

  return {
    pad: emptyPad(),
    ready: false,
    problem: null,
    refused: {},
    unsaved: 0,
    firstDay: 1,
    now: localMinute(new Date()),
    startedAt: localMinute(new Date()),
    shown: [],
    away: {},
    due: [],
    popped: [],
    open: false,
    section: 'reminders',
    noteId: null,
    editing: null,
    says: null,
    day: null,
    month: null,
    follows: false,
    told: false,

    load: async () => {
      const answer = await window.forge.readPad().catch(() => null)
      set((s) => {
        // Read already: what is on screen is newer than any answer, and only the problem is asked about.
        if (s.ready) return answer && answer.problem !== 'long' && answer.problem !== 'full' ? { problem: answer.problem === 'recovered' && s.told ? null : answer.problem } : s
        if (!answer || answer.problem === 'unread') return { problem: 'unread' }
        const problem = answer.problem === 'disk' || answer.problem === 'recovered' ? answer.problem : null
        return withClock({ ...s, ready: true, pad: answer.pad, problem, firstDay: answer.firstDay, startedAt: localMinute(new Date()) })
      })
    },

    tick: () => {
      set(withClock)
      if (!get().ready || get().problem === 'disk') void get().load()
    },

    setOpen: (open) => {
      if (open) {
        // A day picked for a reminder never written would stand there for weeks: the boxes start again.
        const half = written()
        if (half && blank(half.text)) send({ list: 'drafts', gone: NEW_REMINDER })
        return set({ open, day: null, month: null, follows: false })
      }
      leaveNote()
      // Read, once the panel that says it is shut.
      set((s) => ({ open, says: null, ...(s.problem === 'recovered' ? { problem: null, told: true } : {}) }))
    },

    show: (section) => {
      leaveNote()
      set({ section, says: null, follows: false })
    },

    newNote: () => {
      const id = crypto.randomUUID()
      // Nothing to send before its first letter.
      set((s) => ({ noteId: id, pad: withChange(s.pad, { list: 'notes', item: { id, text: '', changedAt: Date.now() } }) }))
    },

    openNote: (id) => {
      leaveNote()
      set({ noteId: id })
    },

    typeNote: (id, text) => {
      if (get().pad.notes.some((n) => n.id === id)) send({ list: 'notes', item: { id, text, changedAt: Date.now() } })
    },

    fill: (part) => {
      set((s) => ({ says: null, follows: s.editing !== null ? s.follows : part.day === undefined && (written() ? s.follows : s.section === 'calendar') }))
      write(part)
    },

    keep: () => {
      const s = get()
      const { id, text, day, time } = boxesOf(s)
      const was = reminder(id)
      const at = `${day}T${time}`
      const words = text.trim()
      if (words === '') return
      const says =
        !isDay(day) || !isTime(time)
          ? PAD_WORDS.noTime
          : words.length > PAD_REMINDER_MAX
            ? PAD_WORDS.tooLongToRemind
            : // A missed one whose words alone are changed keeps its time.
              at !== was?.at && at <= localMinute(new Date())
              ? PAD_WORDS.passed
              : !was && s.pad.reminders.length >= PAD_ITEMS_MAX
                ? PAD_PROBLEMS.full
                : null
      if (says) return set({ says })
      send({ list: 'reminders', item: { id: was?.id ?? crypto.randomUUID(), text: words, at, doneAt: was?.at === at ? was.doneAt : null } })
      send({ list: 'drafts', gone: id })
      set({ editing: null, says: null })
      if (s.section === 'calendar') lookAt(day)
    },

    edit: (id) => {
      // Cancel: the boxes of the one being changed are emptied, and a new one half written comes back.
      const { editing } = get()
      if (id === null && editing) send({ list: 'drafts', gone: editing })
      set({ editing: id, says: null })
    },

    done: (id, yes) => {
      const was = reminder(id)
      if (was) send({ list: 'reminders', item: { ...was, doneAt: yes ? localMinute(new Date()) : null } })
    },

    again: (id) => {
      const was = reminder(id)
      if (!was) return
      // The start of that minute: main bounces the Dock by it, and the person who came at the bounce found nothing for up to a minute.
      const until = Math.floor((Date.now() + PAD_AGAIN_MS) / 60_000) * 60_000
      const item = { ...was, at: localMinute(new Date(until)) }
      // Held by the clock's own count too: ten minutes on from 01:55, on the night it goes back, the wall says 01:05, which has been.
      set((s) => ({ away: { ...s.away, [reminderKey(item)]: until } }))
      send({ list: 'reminders', item })
    },

    hide: () =>
      set((s) => {
        const away = { ...s.away }
        for (const r of s.pad.reminders) if (s.popped.includes(r.id)) away[reminderKey(r)] = Infinity
        return withClock({ ...s, away })
      }),

    remove: (list, id) => {
      set((s) => ({ noteId: s.noteId === id ? null : s.noteId, editing: s.editing === id ? null : s.editing }))
      send({ list, gone: id })
      if (get().pad.drafts.some((d) => d.id === id)) send({ list: 'drafts', gone: id })
    },

    choose: (day) => {
      lookAt(day)
      // Words begun elsewhere, or for a day put in by hand, keep their day: only looking at another one moved them to it.
      const half = written()
      if (get().editing === null && half && (get().follows || blank(half.text))) write({ day })
    },
    turn: (months) => set((s) => ({ month: addMonths(monthOf(s), months) })),
    toToday: () => {
      const today = localMinute(new Date()).slice(0, 10)
      set({ month: today.slice(0, 7) })
      get().choose(today)
    }
  }
})
