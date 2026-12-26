import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import {
  SETUP_AFTER_HELPER,
  SETUP_BUILT_IN,
  SETUP_CLOSE,
  SETUP_INTRO,
  SETUP_KEEPS_GOING,
  SETUP_LATER,
  SETUP_NOT_HERE,
  SETUP_SPEECH_TITLE,
  SETUP_SPEECH_UNLOCKS,
  SETUP_SUBJECT_NOT_CHECKED,
  SETUP_SUBJECT_PRESENT,
  SETUP_SUBJECT_TITLE,
  SETUP_SUBJECT_UNLOCKS,
  SETUP_TITLE,
  helperDependency
} from '@shared/setup'
import { STOP_SUBJECT_MODEL, subjectFetchText, subjectModelLabel } from '@shared/subjectModel'
import { useEditor } from '../store'
import { usePacks } from '../packs'
import { HelperStatusSection, ModelServersSection, SpeechModelSection, useHelperRow, useSpeechModelsAsked } from './SettingsPanel'
import { PackRow, useLoadedPacks } from './PackList'
import { stopInside, useCardFocus } from './ui/cardKeys'

/**
 * The first-run setup card (shared/setup.ts says when it opens and why).
 *
 * ONE SOURCE OF TRUTH. Every row is the component Settings or the Library
 * already draws: the AI helper's row (HelperStatusSection, the one Install in
 * the app, docs/CLIPS.md §16.41), the speech models (SpeechModelSection), the
 * library's pack row (PackRow), the model servers with the write-only key
 * (ModelServersSection, the key's one field, in SettingsPanel.tsx). So this
 * file holds no key field, no bridge call and no console call of its own
 * (tests/setupScreen.test.ts): its presses are those rows' presses, through
 * the store, and its one row of its own (the subject finder) presses the
 * store's `getSubjectModel`. Opening it asks only statuses (the packs' local
 * listing, the speech models, the subject finder, the model servers): every
 * download is a press. Closing it, any way, cancels nothing: the helper's
 * install and the model fetches live in main, the pack's in the packs store.
 *
 * THE SHAPE is the Report card's, proved at 1100x680: a scrim over the window,
 * the card at most the window's height, its header and foot always in view
 * (shrink-0) and its body scrolling (min-h-0 overflow-y-auto). A press on the
 * scrim does nothing, so a stray click does not lose it mid-download.
 *
 * KEYS. The cards' one rule (ui/cardKeys.ts): Space, S and the arrows never
 * play, split or move the playhead under it, and Escape closes it. While a
 * card App draws over it is open (`covered`: Keyboard Shortcuts, Report a
 * Problem, New project), it lets every key go, Escape included, so that card
 * has the keyboard and one Escape closes only the card on top.
 *
 * Its failure line, above the foot, carries the newest failure raised while
 * it is open (store `setupNotice`): the toasts sit under its scrim.
 */
export function SetupScreen({ covered = false }: { covered?: boolean }): ReactNode {
  const open = useEditor((s) => s.setupOpen)
  if (!open) return null
  return <SetupCard covered={covered} />
}

const heading = 'text-[11.5px] font-medium text-ink-200'
const line = 'text-[10.5px] leading-snug text-ink-500'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-400 hover:bg-ink-700 hover:text-ink-200 disabled:opacity-40'

function SetupCard({ covered }: { covered: boolean }): ReactNode {
  const onClose = useEditor((s) => s.closeSetup)
  const helperStatus = useEditor((s) => s.helperStatus)
  const failure = useEditor((s) => s.setupNotice)
  const card = useRef<HTMLDivElement>(null)
  const coveredNow = useRef(covered)
  coveredNow.current = covered

  // The statuses Settings asks for, and the packs' local listing: never a download.
  useSpeechModelsAsked()
  useLoadedPacks()

  // Not from a card over it: opened under one (Help > Set Up…), it has the focus once that one closes.
  useEffect(() => {
    if (!covered) card.current?.focus()
  }, [covered])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // The card over it may have taken this Escape already: React can draw between two listeners.
      if (coveredNow.current || e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        // Handled: closing the card must not also leave full screen.
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useCardFocus(card, coveredNow)

  const speech = helperDependency(helperStatus, SIDECAR_METHODS.transcribe)

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/70 p-6">
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
        data-setup-card=""
        data-own-keys=""
        tabIndex={-1}
        onKeyDown={stopInside}
        className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900 shadow-2xl no-drag"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-ink-800 px-5 py-3">
          <h2 id="setup-title" className="text-sm font-semibold text-ink-100">
            {SETUP_TITLE}
          </h2>
          <button type="button" onClick={onClose} aria-label={SETUP_CLOSE} title={SETUP_CLOSE} className="rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200">
            <X size={15} />
          </button>
        </div>

        <p data-setup-intro="" className="shrink-0 px-5 pt-3 text-[11.5px] leading-snug text-ink-300">
          {SETUP_INTRO}
        </p>

        <div data-setup-body="" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3">
          <HelperStatusSection />

          <section data-setup-row="speech" className="space-y-1">
            <h3 className={heading}>{SETUP_SPEECH_TITLE}</h3>
            <p className={line}>{SETUP_SPEECH_UNLOCKS}</p>
            {speech === 'ready' ? (
              <SpeechModelSection />
            ) : (
              <p className={line}>{speech === 'unavailable' ? SETUP_NOT_HERE : SETUP_AFTER_HELPER}</p>
            )}
          </section>

          <LibraryRow />

          <ModelServersSection />

          <SubjectRow />

          <p data-setup-built-in="" className="text-[10.5px] leading-snug text-ink-600">
            {SETUP_BUILT_IN}
          </p>
        </div>

        {failure && (
          <p data-setup-failure="" role="alert" className="shrink-0 break-words border-t border-ink-800 px-5 pt-2 text-[10.5px] leading-snug text-red-800 line-clamp-3">
            {failure}
          </p>
        )}

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-ink-800 px-5 py-3">
          <p data-setup-keeps-going="" className="min-w-0 text-[11px] text-ink-400">
            {SETUP_KEEPS_GOING}
          </p>
          <button
            type="button"
            data-setup-later=""
            onClick={onClose}
            className="shrink-0 rounded bg-accent-500 px-3 py-1 text-[12px] font-medium text-ink-950 hover:bg-accent-400"
          >
            {SETUP_LATER}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The asset library's pack, as the Library draws it: the listing's own name, summary, size, bar and press. */
function LibraryRow(): ReactNode {
  const packs = usePacks((s) => s.packs)
  const inFlight = usePacks((s) => s.inFlight)
  const failed = usePacks((s) => s.failed)
  const library = packs.find((pack) => pack.group === 'library')
  if (!library) return null
  return (
    <section data-setup-row="library">
      <PackRow pack={library} inFlight={inFlight.get(library.id) ?? null} error={failed.get(library.id) ?? null} />
    </section>
  )
}

/**
 * The subject finder (shared/subjectModel.ts): its status asked once the AI
 * helper can answer it, its sized press, its progress and X, or on disk.
 */
function SubjectRow(): ReactNode {
  const helperStatus = useEditor((s) => s.helperStatus)
  const status = useEditor((s) => s.subjectModel)
  const fetching = useEditor((s) => s.subjectFetch)
  const askFailed = useEditor((s) => s.subjectAskFailed)
  const ask = useEditor((s) => s.refreshSubjectModel)
  const get = useEditor((s) => s.getSubjectModel)
  const cancel = useEditor((s) => s.cancelSubjectModel)
  const row = useHelperRow()
  const dependency = helperDependency(helperStatus, SIDECAR_METHODS.salientModel)
  // A helper job running (an install, a repair): the press waits for it, with its reason (row.ts).
  const jobReason = row.actions.find((a) => a.disabled !== undefined)?.disabled

  useEffect(() => {
    // Asked once per opening (closing forgets the answer); a failed ask is said, and asked again at the next opening.
    if (dependency === 'ready' && status === null && !askFailed) void ask()
  }, [dependency, status, askFailed, ask])

  return (
    <section data-setup-row="subject" className="space-y-1">
      <h3 className={heading}>{SETUP_SUBJECT_TITLE}</h3>
      <p className={line}>{SETUP_SUBJECT_UNLOCKS}</p>
      {dependency === 'unavailable' && <p className={line}>{SETUP_NOT_HERE}</p>}
      {dependency === 'after' && <p className={line}>{SETUP_AFTER_HELPER}</p>}
      {dependency === 'ready' &&
        (fetching ? (
          <div className="flex items-center gap-1 text-[10.5px] text-ink-400">
            <span>{subjectFetchText(fetching)}</span>
            <button type="button" data-subject-cancel="" className={small} title={STOP_SUBJECT_MODEL} aria-label={STOP_SUBJECT_MODEL} onClick={cancel}>
              <X size={10} />
            </button>
          </div>
        ) : status?.present ? (
          <p data-subject-present="" className="text-[10.5px] leading-snug text-ink-300">
            {SETUP_SUBJECT_PRESENT}
          </p>
        ) : status ? (
          <button type="button" data-subject-get="" className={small} disabled={jobReason !== undefined} title={jobReason} onClick={() => void get()}>
            {subjectModelLabel(status)}
          </button>
        ) : askFailed ? (
          <p data-subject-unchecked="" className={line}>
            {SETUP_SUBJECT_NOT_CHECKED}
          </p>
        ) : null)}
    </section>
  )
}
