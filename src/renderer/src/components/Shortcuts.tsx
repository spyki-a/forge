import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { once } from './tools/shared'
import { stopInside, useCardFocus } from './ui/cardKeys'

/**
 * The keyboard, written down.
 *
 * Every one of these already worked and none of them was discoverable: there
 * was no menu, no help, and no list — so the only way to learn that ⇧Delete
 * ripples or that Alt+arrow nudges was to be told. An editor is driven by the
 * keyboard, and a keyboard nobody can see is a feature nobody has.
 *
 * Grouped by what you are doing rather than alphabetically, because the
 * question people arrive with is "how do I move this", not "what does D do".
 *
 * It keeps the keyboard by the cards' one rule (ui/cardKeys.ts): opened over
 * Settings, Backspace after a press on its words took out the clip selected
 * under both. `covered`: Report a Problem or New project is over it.
 */

const MAC = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
const MOD = MAC ? '⌘' : 'Ctrl'
const ALT = MAC ? '⌥' : 'Alt'

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Playing',
    keys: [
      ['Space', 'Play / pause'],
      ['← →', 'One frame'],
      [`${MOD}← ${MOD}→`, 'One second'],
      ['Home / End', 'Start / end'],
      ['I / O', 'Mark in / mark out'],
      [`${ALT}X`, 'Clear the marked range']
    ]
  },
  {
    title: 'Selecting',
    keys: [
      ['Click', 'Select a clip'],
      [`⇧ or ${MOD} click`, 'Add to the selection'],
      ['Drag on empty lane', 'Marquee'],
      [`${MOD}A`, 'Select all'],
      ['Click a gap', 'Select the gap']
    ]
  },
  {
    title: 'Editing',
    keys: [
      ['S', 'Split at the playhead'],
      [`${ALT}← ${ALT}→`, 'Nudge one frame'],
      [`⇧${ALT}← ⇧${ALT}→`, 'Nudge ten frames'],
      [`${MOD}X / ${MOD}C / ${MOD}V`, 'Cut / copy / paste'],
      [`${MOD}D`, 'Duplicate'],
      ['Delete', 'Delete, leaving the gap'],
      ['⇧Delete', 'Ripple delete, closing it'],
      ['Right-click', 'Speed, voice, look and the rest']
    ]
  },
  {
    title: 'The project',
    keys: [
      [`${MOD}Z / ${MOD}⇧Z`, 'Undo / redo'],
      [`${MOD}S`, 'Save'],
      [`${MOD}⇧S`, 'Save As'],
      [`${MOD}O`, 'Open'],
      [`${MOD}E`, 'Export'],
      ['⇧Z', 'Fit the whole project'],
      [`${MOD}/`, 'This list']
    ]
  }
]

export function Shortcuts({ onClose, covered = false }: { onClose: () => void; covered?: boolean }): ReactNode {
  const card = useRef<HTMLDivElement>(null)
  const coveredNow = useRef(covered)
  coveredNow.current = covered

  // What had the focus gets it back: a caption half typed when the list was asked for goes on.
  useEffect(() => {
    if (coveredNow.current) return
    const had = document.activeElement as HTMLElement | null
    card.current?.focus()
    return () => {
      if (had?.isConnected) had.focus({ preventScroll: true })
    }
  }, [])

  useCardFocus(card, coveredNow)

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      // The card over it may have taken this Escape already: React can draw between two listeners.
      if (coveredNow.current || e.defaultPrevented) return
      if (e.key === 'Escape') {
        // Handled: closing this sheet must not also leave full screen.
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  return (
    <div
      // Click anywhere off the sheet to close it, which is what every sheet
      // like this does and what people try first.
      onClick={once(onClose)}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/70 p-6"
    >
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        data-own-keys=""
        tabIndex={-1}
        onKeyDown={stopInside}
        onClick={(e) => e.stopPropagation()}
        className="max-h-full w-full max-w-3xl overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 p-5 shadow-2xl no-drag"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-sm font-semibold text-ink-100">Keyboard shortcuts</h2>
          <button
            onClick={once(onClose)}
            className="rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200"
          >
            <X size={15} />
          </button>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <div className="mb-1.5 text-[10px] uppercase tracking-wide text-ink-600">
                {group.title}
              </div>
              <div className="space-y-1">
                {group.keys.map(([key, what]) => (
                  <div key={key} className="flex items-baseline justify-between gap-4">
                    <span className="text-[12px] text-ink-300">{what}</span>
                    <kbd className="shrink-0 rounded border border-ink-700 bg-ink-800 px-1.5 py-0.5 font-mono text-[10px] text-ink-300">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
