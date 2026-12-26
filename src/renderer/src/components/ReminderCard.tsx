import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { PadReminder } from '@shared/notepad'
import { PAD_TICK_MS, usePad } from '../notepad'
import { ErrorBoundary } from './ErrorBoundary'
import { When } from './Notepad'
import { small } from './SettingsPanel'
import { once } from './tools/shared'

/**
 * The reminders that are due, at the window's foot, over everything: they stay
 * until they are answered. It is also what reads the Notepad when the window
 * opens and looks at the clock, so it is always mounted, the panel open or not.
 *
 * IT TAKES NOTHING FROM WHOEVER IS WORKING. It never asks for the focus, and a
 * press on it leaves the focus where it was: the caret stays in the note or the
 * caption being typed. Reached with Tab, its keys are its own.
 *
 * It stands beside the Notices, outside the editor's own crash boundary, so a
 * reminder still shows while the layout is down; what is inside it has one of
 * its own.
 */
export function ReminderCard(): ReactNode {
  const popped = usePad((s) => s.popped)
  const hide = usePad((s) => s.hide)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const { load, tick } = usePad.getState()
    void load()
    const timer = setInterval(tick, PAD_TICK_MS)
    // A page behind another window is woken once a minute at most, and a computer that slept is hours late.
    const back = (): void => {
      if (!document.hidden) tick()
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])

  if (popped.length === 0) return null

  /** The press takes its own button away. If the keyboard was on it, the card has it, or with nothing left on the card the editor. */
  const answer = (run: () => void, all = false): void => {
    const active = document.activeElement as HTMLElement | null
    if (active && card.current?.contains(active)) {
      if (all || popped.length === 1) active.blur()
      else card.current.focus({ preventScroll: true })
    }
    run()
  }

  return (
    <div
      ref={card}
      role="alert"
      data-reminder=""
      data-own-keys=""
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e: KeyboardEvent) => {
        e.stopPropagation()
        if (e.key !== 'Escape') return
        // Handled: it must not also leave full screen.
        e.preventDefault()
        answer(hide, true)
      }}
      className="no-drag fixed bottom-3 right-3 z-[80] flex max-h-[calc(100vh-24px)] w-[272px] flex-col rounded-lg border border-ink-700 bg-ink-900 p-3 shadow-2xl"
    >
      <button
        type="button"
        title="Hide until 3dit opens again"
        aria-label="Hide until 3dit opens again"
        onClick={once(() => answer(hide, true))}
        className="absolute right-2 top-2 rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200"
      >
        <X size={12} />
      </button>
      <ErrorBoundary>
        <Due ids={popped} answer={answer} />
      </ErrorBoundary>
    </div>
  )
}

function Due({ ids, answer }: { ids: readonly string[]; answer: (run: () => void) => void }): ReactNode {
  const all = usePad((s) => s.pad.reminders)
  const done = usePad((s) => s.done)
  const again = usePad((s) => s.again)
  const due: PadReminder[] = ids.flatMap((id) => all.find((r) => r.id === id) ?? [])
  return (
    <ul className="min-h-0 space-y-3 overflow-y-auto">
      {due.map((r) => (
        <li key={r.id}>
          <div className="pr-6 text-[10.5px] text-ink-500">
            Reminder · <When reminder={r} />
          </div>
          <div className="mt-0.5 break-words text-[12.5px] leading-relaxed text-ink-100">{r.text}</div>
          <div className="mt-2 flex gap-1.5">
            <button type="button" aria-label={`Done: ${r.text}`} onClick={once(() => answer(() => done(r.id, true)))} className="rounded bg-accent-500 px-3 py-1 text-[11px] font-medium text-ink-950 hover:bg-accent-400">
              Done
            </button>
            <button type="button" aria-label={`In 10 minutes: ${r.text}`} onClick={once(() => answer(() => again(r.id)))} className={small}>
              In 10 minutes
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
