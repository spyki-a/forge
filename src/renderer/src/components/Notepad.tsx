import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, Bell, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, StickyNote, X, type LucideIcon } from 'lucide-react'
import { PAD_PROBLEMS, PAD_WORDS, type PadNote, type PadProblem, type PadReminder } from '@shared/notepad'
import { addDays, capital, dayWords, fullDay, monthDays, monthWords, weekdays, whenWords } from '@shared/month'
import { boxesOf, dayOf, monthOf, usePad, type PadSection } from '../notepad'
import { useEditor } from '../store'
import { ErrorBoundary } from './ErrorBoundary'
import { small } from './SettingsPanel'
import { once } from './tools/shared'
import { tabFromPlace, usePanelFocus } from './ui/cardKeys'

/**
 * The Notepad: its button, left of the gear, and the panel that hangs from it,
 * with reminders, a calendar and notes (UI Round 2, the owner's drawing of
 * 2026-12-25). What it holds, and how no word of it is lost: ../notepad.ts and
 * src/main/notepad.ts. The pop-up of a reminder is ReminderCard.tsx.
 *
 * IT STAYS OPEN WHILE THE PERSON EDITS: notes are written against what is
 * playing, and a panel that shut at a press outside would shut at Play. It
 * shuts by its button, its X, or Escape pressed inside it.
 *
 * NO KEY PRESSED IN IT REACHES THE EDITOR: each stops at its edge (`keys`), the
 * Edit menu's are told whose they are by `data-own-keys` (menuTextFocus), and
 * the focus does not fall out of it by itself (usePanelFocus). Not with
 * `stopInside`, the cards' own: that keeps Tab going round, and here Tab goes on
 * to the editor (tabFromPlace).
 *
 * IT HANGS FROM THE BUTTON'S OWN WRAPPER, inside the header, so a bar that
 * pushes the header down takes it along. What the header cannot know is the
 * room left under it: a small Windows laptop has about 911 by 430 px of page,
 * and the recovery and update bars take from that (`useRoom`).
 */

const SECTIONS: { id: PadSection; name: string; Icon: LucideIcon }[] = [
  { id: 'reminders', name: 'Reminders', Icon: Bell },
  { id: 'calendar', name: 'Calendar', Icon: CalendarDays },
  { id: 'notes', name: 'Notes', Icon: StickyNote }
]

const box = 'min-w-0 rounded border border-ink-800 bg-ink-950 px-1.5 py-1 text-[11px] text-ink-200 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none disabled:opacity-40'
const main = 'shrink-0 rounded bg-accent-500 px-3 py-1 text-[11px] font-medium text-ink-950 hover:bg-accent-400 disabled:opacity-40'
const icon = 'shrink-0 rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200 disabled:opacity-40'
const faint = 'text-[10.5px] leading-snug text-ink-500'

export function NotepadButton(): ReactNode {
  const open = usePad((s) => s.open)
  const setOpen = usePad((s) => s.setOpen)
  const waiting = usePad((s) => s.due.length)
  const problem = usePad((s) => s.problem)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        data-notepad-button=""
        onClick={once(() => setOpen(!open))}
        title="Reminders, calendar and notes"
        aria-expanded={open}
        className={`no-drag flex items-center gap-1 rounded px-1.5 py-1 text-[11px] ${open ? 'bg-ink-800 text-ink-100' : 'text-ink-500 hover:bg-ink-800 hover:text-ink-200'}`}
      >
        Notepad
        <ChevronDown size={11} />
        {/* One due and not answered (the pop-up's X puts away the pop-up, not this), or something to read about the file. */}
        {!open && (problem || waiting > 0) && (
          <span data-notepad-dot="" title={problem ? PAD_PROBLEMS[problem] : 'A reminder is due'} className={`size-1.5 rounded-full ${problem ? 'bg-red-500' : 'bg-accent-500'}`} />
        )}
      </button>
      {open && <NotepadPanel button={button} />}
    </div>
  )
}

/** The room under the panel's top edge, with a little left at the window's foot. */
export const roomUnder = (top: number, windowHeight: number): number => Math.max(0, windowHeight - top - 12)

/** How tall the panel may be: read when it opens, when the window changes, and when a bar comes or goes over the header. */
function useRoom(panel: RefObject<HTMLElement | null>): number | undefined {
  const recovery = useEditor((s) => s.recoveryOffer)
  const update = useEditor((s) => s.updateOffer)
  const [room, setRoom] = useState<number | undefined>(undefined)
  useLayoutEffect(() => {
    const read = (): void => {
      if (panel.current) setRoom(roomUnder(panel.current.getBoundingClientRect().top, window.innerHeight))
    }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [panel, recovery, update])
  return room
}

function NotepadPanel({ button }: { button: RefObject<HTMLButtonElement | null> }): ReactNode {
  const section = usePad((s) => s.section)
  const show = usePad((s) => s.show)
  const setOpen = usePad((s) => s.setOpen)
  const ready = usePad((s) => s.ready)
  const waiting = usePad((s) => s.due.length)
  const panel = useRef<HTMLDivElement>(null)
  const room = useRoom(panel)
  usePanelFocus(panel)

  const close = (): void => {
    // The focus goes back to its button before the panel goes: left to the page, no event would tell the menu that the keys are the timeline's.
    if (panel.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true })
    setOpen(false)
  }
  const keys = (e: KeyboardEvent): void => {
    e.stopPropagation()
    tabFromPlace(e, panel.current)
    // While a Hindi or a Telugu word is being put together, Escape is the keyboard's own.
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
    // Handled: closing the Notepad must not also leave full screen.
    e.preventDefault()
    close()
  }

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Notepad"
      data-notepad={section}
      data-own-keys=""
      tabIndex={-1}
      onKeyDown={keys}
      style={{ maxHeight: room }}
      className="no-drag absolute right-0 top-full z-40 mt-1.5 flex h-[430px] w-[460px] max-w-[calc(100vw-16px)] overflow-hidden rounded-lg border border-ink-700 bg-ink-900 text-left shadow-2xl xl:h-[480px]"
    >
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Notepad"
        onKeyDown={(e) => {
          const way = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          if (way === 0) return
          e.preventDefault()
          const to = SECTIONS[(SECTIONS.findIndex((it) => it.id === section) + way + SECTIONS.length) % SECTIONS.length]
          show(to.id)
          e.currentTarget.querySelector<HTMLElement>(`[data-notepad-go="${to.id}"]`)?.focus()
        }}
        className="w-[132px] shrink-0 space-y-1 overflow-y-auto border-r border-ink-800 bg-ink-850 p-1.5"
      >
        {SECTIONS.map(({ id, name, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-notepad-go={id}
            aria-selected={id === section}
            tabIndex={id === section ? 0 : -1}
            onClick={() => show(id)}
            className={`flex w-full items-center gap-2 rounded px-2 py-2 text-left text-[12px] ${id === section ? 'bg-accent-900 text-accent-300' : 'text-ink-400 hover:bg-ink-800 hover:text-ink-200'}`}
          >
            <Icon size={14} className="shrink-0" />
            {name}
            {id === 'reminders' && waiting > 0 && <span className="ml-auto rounded-full bg-accent-500 px-1.5 text-[10px] text-ink-950">{waiting}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-800 pl-3 pr-2">
          <h2 className="text-[12px] font-semibold text-ink-100">{SECTIONS.find((it) => it.id === section)!.name}</h2>
          <button type="button" onClick={once(close)} title="Close the Notepad" aria-label="Close the Notepad" className={icon}>
            <X size={13} />
          </button>
        </div>
        <Trouble />
        {/* Its own boundary: a section that throws leaves the panel its X, and the editor whole. */}
        <ErrorBoundary key={section}>
          {/* Grey until the file has been read: a word typed over one that cannot be opened would be kept nowhere. */}
          <fieldset disabled={!ready} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
            {section === 'reminders' && <Reminders />}
            {section === 'calendar' && <Calendar />}
            {section === 'notes' && <Notes />}
          </fieldset>
        </ErrorBoundary>
      </div>
    </div>
  )
}

/** What stands in the way of keeping what is typed, over the boxes. */
function Trouble(): ReactNode {
  const problem = usePad((s) => s.problem)
  const refused = usePad((s): PadProblem | undefined => (s.section === 'notes' && s.noteId ? s.refused[`notes:${s.noteId}`] : Object.values(s.refused)[0]))
  // Words not kept say so over a file that was damaged and is whole again.
  const what = refused ?? problem
  if (!what) return null
  return (
    <p role="alert" data-notepad-trouble={what} className={`shrink-0 border-b border-ink-800 px-3 py-1.5 text-[11px] leading-snug ${what === 'recovered' ? 'text-amber-800' : 'text-red-800'}`}>
      {PAD_PROBLEMS[what]}
    </p>
  )
}

/* -------------------------------------------------------------- reminders */

/** The three boxes and their button: of a new reminder, or of the one being changed. */
function Boxes(): ReactNode {
  const { id, text, day, time } = usePad(useSame(boxesOf))
  const editing = usePad((s) => s.editing)
  const says = usePad((s) => s.says)
  const fill = usePad((s) => s.fill)
  const keep = usePad((s) => s.keep)
  const edit = usePad((s) => s.edit)
  const words = useRef<HTMLInputElement>(null)
  const last = useRef(editing)

  // "Change it" was pressed in the list: the caret comes here, and the boxes into view. Not as they are drawn with one left
  // half changed: the arrows between the three sections draw them too, and the focus stays on those.
  useEffect(() => {
    if (editing && editing !== last.current) caretAtEnd(words.current)
    last.current = editing
  }, [editing])

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        keep()
      }}
      className="space-y-1.5 p-3"
    >
      <input
        key={id}
        ref={words}
        type="text"
        data-notepad-remind=""
        value={text}
        onChange={(e) => fill({ text: e.target.value })}
        placeholder="Remind me to…"
        aria-label="Remind me to…"
        spellCheck={false}
        autoComplete="off"
        // The line a tall Telugu letter needs: in the box's own the loop over స్త్రీ was cut flat.
        className={`${box} w-full leading-[20px]`}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {/* The last day there is with four figures: without one the box takes six for the year. */}
        <input type="date" value={day} max="9999-12-31" onChange={(e) => fill({ day: e.target.value })} aria-label="Day" className={box} />
        <input type="time" value={time} onChange={(e) => fill({ time: e.target.value })} aria-label="Time" className={box} />
        <button type="submit" disabled={text.trim() === ''} className={main}>
          {editing ? 'Save' : 'Add'}
        </button>
        {editing && (
          <button type="button" onClick={once(() => edit(null))} className={small}>
            Cancel
          </button>
        )}
      </div>
      {says && (
        <p role="alert" className="text-[10.5px] leading-snug text-red-800">
          {says}
        </p>
      )}
    </form>
  )
}

/** To the words, the caret after the last of them. */
function caretAtEnd(el: HTMLInputElement | null | undefined): void {
  el?.focus()
  el?.setSelectionRange(el.value.length, el.value.length)
}

/** A selector that makes a new object each time, held still while what is in it is the same: zustand draws again for ever otherwise. */
function useSame<S, T extends object>(pick: (s: S) => T): (s: S) => T {
  const last = useRef<T | null>(null)
  return (s) => {
    const next = pick(s)
    const was = last.current as Record<string, unknown> | null
    if (was && Object.entries(next).every(([key, value]) => Object.is(was[key], value))) return last.current!
    last.current = next
    return next
  }
}

function Reminders(): ReactNode {
  const all = usePad((s) => s.pad.reminders)
  const due = usePad((s) => s.due)
  const byTime = (a: PadReminder, b: PadReminder): number => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
  const groups: [string, PadReminder[]][] = [
    ['Due', due.flatMap((id) => all.find((r) => r.id === id) ?? [])],
    ['Coming up', all.filter((r) => r.doneAt === null && !due.includes(r.id)).sort(byTime)],
    ['Done', all.filter((r) => r.doneAt !== null).sort((a, b) => (a.doneAt! < b.doneAt! ? 1 : -1))]
  ]
  return (
    <>
      <div className="shrink-0 border-b border-ink-800">
        <Boxes />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {all.length === 0 && <p className={`p-1.5 ${faint}`}>{PAD_WORDS.nothingToRemember}</p>}
        {groups.map(([name, rows]) =>
          rows.length === 0 ? null : (
            <section key={name} className="mb-1.5">
              <h3 className="px-2 pb-0.5 pt-1 text-[10px] uppercase tracking-wide text-ink-600">{name}</h3>
              <ul>
                {rows.map((r) => (
                  <ReminderRow key={r.id} reminder={r} />
                ))}
              </ul>
            </section>
          )
        )}
      </div>
      <p className={`shrink-0 border-t border-ink-800 px-3 py-1.5 ${faint}`}>{PAD_WORDS.whileOpen}</p>
    </>
  )
}

/** When a reminder is for, or was. */
export function When({ reminder: r }: { reminder: PadReminder }): ReactNode {
  const now = usePad((s) => s.now)
  const missed = usePad((s) => s.due.includes(r.id) && r.at < s.startedAt)
  const due = usePad((s) => s.due.includes(r.id))
  if (r.doneAt) return <span className={faint}>Done {whenWords(r.doneAt, now)}</span>
  return <span className={due ? 'text-[10.5px] font-medium leading-snug text-amber-800' : faint}>{missed ? `Missed. It was for ${whenWords(r.at, now)}` : capital(whenWords(r.at, now))}</span>
}

function ReminderRow({ reminder: r }: { reminder: PadReminder }): ReactNode {
  const [asking, setAsking] = useState(false)
  const edit = usePad((s) => s.edit)
  const editing = usePad((s) => s.editing === r.id)
  const done = usePad((s) => s.done)
  const remove = usePad((s) => s.remove)
  if (asking) return <Sure as="li" what="Delete this reminder?" yes={() => remove('reminders', r.id)} no={() => setAsking(false)} />
  return (
    <li className={`group flex items-start gap-2 rounded px-2 py-1.5 hover:bg-ink-850 ${editing ? 'bg-ink-850' : ''}`}>
      <button
        type="button"
        aria-pressed={r.doneAt !== null}
        aria-label={`Done: ${r.text}`}
        title={r.doneAt ? 'Not done' : 'Done'}
        onClick={once(() => done(r.id, r.doneAt === null))}
        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${r.doneAt ? 'border-accent-500 bg-accent-500 text-ink-950' : 'border-ink-600 hover:border-accent-500'}`}
      >
        {r.doneAt && <Check size={10} strokeWidth={3} />}
      </button>
      <button
        type="button"
        title="Change it"
        aria-expanded={editing}
        onClick={(e) => {
          // In the boxes already: back to them.
          if (editing) caretAtEnd(e.currentTarget.closest('[data-notepad]')?.querySelector<HTMLInputElement>('[data-notepad-remind]'))
          else once(() => edit(r.id))(e)
        }}
        className="min-w-0 flex-1 text-left"
      >
        <span className={`block break-words text-[12px] leading-relaxed ${r.doneAt ? 'text-ink-500 line-through' : 'text-ink-200'}`}>{r.text}</span>
        <span className="block">
          <When reminder={r} />
        </span>
      </button>
      <button
        type="button"
        aria-label={`Delete: ${r.text}`}
        title="Delete"
        onClick={once(() => setAsking(true))}
        className={`${icon} opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60`}
      >
        <X size={11} />
      </button>
    </li>
  )
}

/** Asked in the place of the thing itself, with the harmless answer where the press that asked was, and the focus on it. */
function Sure({ as: Tag = 'div', what, yes, no }: { as?: 'li' | 'div'; what: string; yes: () => void; no: () => void }): ReactNode {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => keep.current?.focus(), [])
  return (
    <Tag className="flex flex-wrap items-center justify-end gap-1.5 rounded bg-ink-850 px-2 py-1.5 text-[11px] text-ink-200">
      <span className="mr-auto">{what}</span>
      <button type="button" onClick={once(yes)} className="rounded bg-red-900 px-2 py-1 text-[10.5px] text-red-200 hover:bg-red-800 hover:text-ink-950">
        Delete it
      </button>
      <button ref={keep} type="button" onClick={once(no)} className={small}>
        Keep it
      </button>
    </Tag>
  )
}

/* --------------------------------------------------------------- calendar */

function Calendar(): ReactNode {
  const today = usePad((s) => s.now.slice(0, 10))
  const month = usePad(monthOf)
  const day = usePad(dayOf)
  const firstDay = usePad((s) => s.firstDay)
  const reminders = usePad((s) => s.pad.reminders)
  const choose = usePad((s) => s.choose)
  const turn = usePad((s) => s.turn)
  const toToday = usePad((s) => s.toToday)
  const grid = useRef<HTMLDivElement>(null)
  /** Set by an arrow key: the focus goes with the day it chose. */
  const moved = useRef(false)

  const days = monthDays(month, firstDay)
  const on = (d: string): PadReminder[] => reminders.filter((r) => r.at.slice(0, 10) === d)
  // One Tab stop: the chosen day, or the month's first where that is in another month.
  const stop = days.includes(day) ? day : `${month}-01`
  const here = on(day).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))

  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus()
    moved.current = false
  }, [day, month])

  return (
    // All of it scrolls as one: under a bar, on a small screen, six weeks alone fill the room.
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="px-3 pt-2">
        <div className="mb-1 flex items-center gap-1">
          <span aria-live="polite" className="flex-1 text-[12px] font-medium text-ink-100">
            {capital(monthWords(month))}
          </span>
          <button type="button" onClick={toToday} className={small}>
            Today
          </button>
          <button type="button" aria-label="The month before" title="The month before" onClick={() => turn(-1)} className={icon}>
            <ChevronLeft size={14} />
          </button>
          <button type="button" aria-label="The month after" title="The month after" onClick={() => turn(1)} className={icon}>
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="grid grid-cols-7">
          {weekdays(firstDay).map((name) => (
            <span key={name} className="truncate pb-0.5 text-center text-[10px] leading-relaxed text-ink-600">
              {name}
            </span>
          ))}
        </div>
        <div
          ref={grid}
          role="group"
          aria-label="Days"
          onKeyDown={(e) => {
            const from = (e.target as HTMLElement).closest<HTMLElement>('[data-day]')?.dataset.day
            const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
            if (!from || !by) return
            e.preventDefault()
            moved.current = true
            choose(addDays(from, by))
          }}
          className="grid grid-cols-7"
        >
          {days.map((d) => {
            const theirs = on(d)
            const inMonth = d.slice(0, 7) === month
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                tabIndex={d === stop ? 0 : -1}
                aria-label={`${fullDay(d)}${theirs.length > 0 ? `, ${theirs.length} ${theirs.length === 1 ? 'reminder' : 'reminders'}` : ''}`}
                aria-current={d === today ? 'date' : undefined}
                aria-pressed={d === day}
                onClick={() => choose(d)}
                // Lower in the smallest window (1100 by 680), so that the day's first reminder and the boxes stand under six weeks.
                className={`relative flex h-7 items-center justify-center rounded text-[11.5px] tabular-nums xl:h-9 ${
                  d === day ? 'bg-accent-900 text-accent-300 shadow-lit' : `hover:bg-ink-850 ${d === today ? 'font-semibold text-accent-400' : inMonth ? 'text-ink-200' : 'text-ink-600'}`
                }`}
              >
                {Number(d.slice(8))}
                {theirs.length > 0 && <span className={`absolute bottom-0.5 size-1 rounded-full xl:bottom-1 ${theirs.some((r) => r.doneAt === null) ? 'bg-accent-500' : 'bg-ink-600'}`} />}
              </button>
            )
          })}
        </div>
      </div>
      {/* The day's own first: under the boxes, a pressed day's reminders were below the panel's foot in the smallest window. */}
      <div className="mt-1.5 border-t border-ink-800 p-1.5">
        <h3 className="px-2 pb-0.5 pt-1 text-[10.5px] text-ink-500">{capital(dayWords(day, today))}</h3>
        {here.length === 0 && <p className={`px-2 py-1 ${faint}`}>{PAD_WORDS.nothingToRemember}</p>}
        <ul>
          {here.map((r) => (
            <ReminderRow key={r.id} reminder={r} />
          ))}
        </ul>
      </div>
      <div className="border-t border-ink-800">
        <Boxes />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ notes */

/** A note's first line with something on it. Cut by the row's own edge; past 400 letters none could be seen, and the whole of a long note would stand in the list. */
const titleOf = (note: PadNote): string => (note.text.split('\n').find((line) => line.trim() !== '') ?? '').slice(0, 400)

function Notes(): ReactNode {
  const notes = usePad((s) => s.pad.notes)
  const open = usePad((s) => s.pad.notes.find((n) => n.id === s.noteId))
  const now = usePad((s) => s.now)
  const newNote = usePad((s) => s.newNote)
  const openNote = usePad((s) => s.openNote)
  if (open) return <OpenNote key={open.id} note={open} />
  return (
    <>
      <div className="flex shrink-0 items-center justify-between border-b border-ink-800 p-3">
        <span className="text-[11px] text-ink-500">{notes.length === 0 ? '' : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}</span>
        <button type="button" data-notepad-new="" onClick={once(newNote)} className={`${main} flex items-center gap-1 px-2`}>
          <Plus size={11} />
          New note
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {notes.length === 0 && <p className={`p-1.5 ${faint}`}>{PAD_WORDS.noNotes}</p>}
        <ul>
          {[...notes]
            .sort((a, b) => b.changedAt - a.changedAt)
            .map((note) => (
              <li key={note.id}>
                <button type="button" data-note={note.id} onClick={once(() => openNote(note.id))} className="block w-full rounded px-2 py-1.5 text-left hover:bg-ink-850">
                  {/* relaxed: Telugu and Hindi stand above and below the line, and `truncate` cuts what is outside it. */}
                  <span className="block truncate text-[12px] leading-relaxed text-ink-200">{titleOf(note)}</span>
                  <span className={`block ${faint}`}>{capital(dayWords(dayAt(note.changedAt), now))}</span>
                </button>
              </li>
            ))}
        </ul>
      </div>
      <p className={`shrink-0 border-t border-ink-800 px-3 py-1.5 ${faint}`}>{PAD_WORDS.here}</p>
    </>
  )
}

/**
 * One note. Its box has the words to itself from the moment it is drawn
 * (`defaultValue`): nothing is ever written back into it, which would move the
 * caret and empty its undo. It is keyed by the note, so Cmd+Z in one can never
 * bring up another's words.
 */
function OpenNote({ note }: { note: PadNote }): ReactNode {
  const [asking, setAsking] = useState(false)
  const openNote = usePad((s) => s.openNote)
  const typeNote = usePad((s) => s.typeNote)
  const remove = usePad((s) => s.remove)
  const saved = usePad((s) => s.unsaved === 0 && s.problem !== 'disk' && !s.refused[`notes:${note.id}`])
  const area = useRef<HTMLTextAreaElement>(null)

  // Opened to be written in: the caret after the last word, the top in view.
  useEffect(() => {
    const el = area.current
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])

  return (
    <>
      <div className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-ink-800 px-2 py-1.5">
        {asking ? (
          <div className="flex-1">
            <Sure what="Delete this note?" yes={() => remove('notes', note.id)} no={() => setAsking(false)} />
          </div>
        ) : (
          <>
            <button type="button" onClick={once(() => openNote(null))} className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-ink-400 hover:bg-ink-800 hover:text-ink-200">
              <ArrowLeft size={12} />
              All notes
            </button>
            <span className="text-[10.5px] text-ink-600">{saved && note.text.trim() !== '' ? 'Saved' : ''}</span>
            <button type="button" onClick={once(() => setAsking(true))} className={small}>
              Delete
            </button>
          </>
        )}
      </div>
      <textarea
        ref={area}
        data-notepad-note={note.id}
        aria-label="The note"
        defaultValue={note.text}
        onChange={(e) => typeNote(note.id, e.target.value)}
        // Notes are in two and three languages at once, and it would underline most of them.
        spellCheck={false}
        className="min-h-0 w-full flex-1 resize-none bg-ink-950 p-3 text-[12.5px] leading-relaxed text-ink-200 outline-none"
      />
    </>
  )
}

/** The day a moment was, here. */
function dayAt(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
