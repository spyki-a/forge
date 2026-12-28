import { useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, Info, X } from 'lucide-react'
import { madeWithNoPress, ofTheProjectLine, type CutoutProgress } from '@shared/cutoutCalls'
import { useEditor, type Notice } from '../store'
import { once } from './tools/shared'

/** How long a message that is not a failure stays: long enough to read twice, and then the timeline under it is free again. */
export const NOTICE_STAYS_MS = 8000

/**
 * The messages at the window's foot, the newest four. The older ones keep their
 * row, drawn as nothing, so their time runs from when they were said: counted
 * from when a row was drawn, ten at once took 24 seconds to go, and one already
 * read came back when those that had pushed it off had left.
 */
export function Notices(): ReactNode {
  const notices = useEditor((s) => s.notices)
  return (
    <div className="pointer-events-none absolute bottom-3 left-1/2 z-50 flex -translate-x-1/2 flex-col gap-1.5">
      {notices.map((notice, i) => (
        <NoticeRow key={notice.id} notice={notice} drawn={i >= notices.length - 4} />
      ))}
      <PrintsOfTheProject />
    </div>
  )
}

/**
 * A project's printed pictures being made while it opens (main/openPrints.ts):
 * until they are, the window still shows the project before it, and said
 * nothing of why. Main speaks only once it has gone on for a second.
 */
function PrintsOfTheProject(): ReactNode {
  const [now, setNow] = useState<CutoutProgress | null>(null)
  useEffect(
    () =>
      window.forge.onCutoutProgress((update) => {
        if (madeWithNoPress(update.id)) setNow(update.of > 0 ? update : null)
      }),
    []
  )
  if (!now) return null
  return (
    <div role="status" className="pointer-events-auto flex items-center gap-2 rounded-md border border-ink-700 bg-ink-850/95 px-3 py-2 text-[11.5px] text-ink-200 shadow-lg">
      <span className="flex-1 tabular-nums">{ofTheProjectLine(now)}</span>
      <button
        title="Stop. The rest can be made later."
        onClick={once(() => void window.forge.cancelCutouts({ id: now.id }).catch(() => undefined))}
        className="shrink-0 rounded bg-ink-800 px-1.5 py-0.5 text-[11px] text-ink-300 hover:bg-ink-700"
      >
        Stop
      </button>
    </div>
  )
}

/**
 * One of tone 'info' leaves by itself; an error stays until its X, or until
 * what it says is over (`Notice.now`), because it may be the only word a person
 * gets that something failed, or of where a file is
 * (tests/renderer/noticeTones.test.ts). Not while the pointer or the keyboard is on it, being read. Seen in the real app on 2026-12-25: two
 * messages lay over the timeline and took the click meant for a clip.
 */
function NoticeRow({ notice, drawn }: { notice: Notice; drawn: boolean }): ReactNode {
  const dismiss = useEditor((s) => s.dismissNotice)
  const says = useEditor((s) => (notice.now ? notice.now(s) : notice.text))
  const [pointer, setPointer] = useState(false)
  const [focus, setFocus] = useState(false)
  const held = pointer || focus
  // Pushed off from under them, neither says that it left: it would be held for ever.
  useEffect(() => {
    if (drawn) return
    setPointer(false)
    setFocus(false)
  }, [drawn])
  useEffect(() => {
    if (notice.tone !== 'info' || held) return
    const timer = setTimeout(() => dismiss(notice.id), NOTICE_STAYS_MS)
    return () => clearTimeout(timer)
  }, [notice, held, dismiss])

  useEffect(() => {
    if (says === null) dismiss(notice.id)
  }, [says, notice.id, dismiss])

  if (!drawn || says === null) return null
  return (
    <div
      onPointerEnter={() => setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      className={`pointer-events-auto flex max-w-lg items-start gap-2 rounded-md border px-3 py-2 text-[11.5px] shadow-lg ${
        notice.tone === 'error'
          ? 'border-red-900 bg-red-950/95 text-red-200'
          : 'border-ink-700 bg-ink-850/95 text-ink-200'
      }`}
    >
      {notice.tone === 'error' ? (
        <AlertCircle size={13} className="mt-px shrink-0" />
      ) : (
        <Info size={13} className="mt-px shrink-0" />
      )}
      <span className="flex-1 leading-snug">{says}</span>
      <button onClick={() => dismiss(notice.id)} className="shrink-0 opacity-60 hover:opacity-100">
        <X size={12} />
      </button>
    </div>
  )
}
