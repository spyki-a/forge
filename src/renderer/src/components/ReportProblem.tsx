import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { caughtError } from '@shared/errorText'
import {
  REPORT_CANCEL,
  REPORT_CLOSE,
  REPORT_COPIED,
  REPORT_COPY,
  REPORT_EMAIL_LABEL,
  REPORT_EMAIL_MAX,
  REPORT_INCLUDE_LOG,
  REPORT_ISSUES_ADDRESS,
  REPORT_ISSUES_LINK,
  REPORT_ISSUES_PUBLIC,
  REPORT_LOG_CUT_HEAD,
  REPORT_LOG_CUT_TAIL,
  REPORT_LOG_EMPTY,
  REPORT_MESSAGE_MAX,
  REPORT_READING,
  REPORT_SEND,
  REPORT_SENDING,
  REPORT_SENT,
  REPORT_SHOWN_LINE,
  REPORT_SYSTEM,
  REPORT_TITLE,
  REPORT_VERSION,
  REPORT_WHAT_HAPPENED,
  canSendReport,
  emailRefusal,
  type ReportPreview
} from '@shared/report'

/**
 * Help > Report a Problem… (docs/BETA.md, the owner's decisions of
 * 2026-12-01, item 6): the person's words, an email if they want a reply,
 * and under them the report exactly as it will go — the version, the system
 * and the log's last lines, which main read and fitted when the card opened
 * (src/main/report.ts). Nothing is sent until Send; Copy puts the same report
 * on the clipboard (through main) for when there is no network, without the
 * email (the email is for the receiver only).
 *
 * Under it, in every face, one line links the project's GitHub issues page
 * (REPORT_ISSUES_ADDRESS, a fixed https address), the other way to report:
 * the Help menu keeps this card as its only report item (the owner's answer
 * of 2026-12-08). It opens through window.open, which main's window guard
 * hands to the system (https only); main has no other place that opens one.
 *
 * Opened from the menu as the shortcuts card is (App.tsx's menu router), and
 * closed by Cancel (Close once sent), its X or Escape. The page never
 * supplies the log's text or the address: it hands main its message, its
 * email and the switch.
 *
 * `ReportCard` draws it from what it is handed and holds nothing, so a test
 * renders each face; `ReportProblem` holds the state and talks to main.
 */

export type ReportStatus = 'idle' | 'sending' | 'sent'

/** The issues page in the browser: the guard in main opens it (https only) and the editor stays. Never an address from anywhere else. */
export function openIssuesPage(): void {
  window.open(REPORT_ISSUES_ADDRESS, '_blank', 'noopener,noreferrer')
}

export interface ReportCardProps {
  preview: ReportPreview | null
  message: string
  email: string
  includeLog: boolean
  status: ReportStatus
  error: string | null
  copied: boolean
  onMessage: (text: string) => void
  onEmail: (text: string) => void
  onIncludeLog: (on: boolean) => void
  onSend: () => void
  onCopy: () => void
  onClose: () => void
}

export function ReportCard(p: ReportCardProps): ReactNode {
  const { preview, includeLog, status } = p
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/70 p-6">
      {/*
        The card never scrolls as a whole: at the smallest window (1100x680) with the log cut, a failure and
        Copied all showing, the log box gives up height (min-h-0 on it and on what holds it) and every other
        part keeps its own (shrink-0), so the Cancel / Copy / Send row stays on screen. overflow-hidden, not
        auto, so a part that still did not fit would read as cut off in the overlap check, not as scrolled.
      */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        data-report-card={status}
        data-report-ready={preview ? '' : undefined}
        className="flex max-h-full w-full max-w-xl flex-col gap-3 overflow-hidden rounded-lg border border-ink-700 bg-ink-900 p-5 shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between">
          <h2 id="report-title" className="text-sm font-semibold text-ink-100">{REPORT_TITLE}</h2>
          <button onClick={p.onClose} aria-label={REPORT_CLOSE} className="rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200">
            <X size={15} />
          </button>
        </div>

        <label className="flex shrink-0 flex-col gap-1">
          <span className="text-[12px] text-ink-300">{REPORT_WHAT_HAPPENED}</span>
          <textarea
            data-report-message=""
            autoFocus
            value={p.message}
            maxLength={REPORT_MESSAGE_MAX}
            onChange={(e) => p.onMessage(e.target.value)}
            rows={4}
            className="resize-none rounded border border-ink-700 bg-ink-800 px-2 py-1.5 text-[12px] text-ink-100 focus:border-accent-500 focus:outline-none"
          />
        </label>

        <label className="flex shrink-0 flex-col gap-1">
          <span className="text-[12px] text-ink-300">{REPORT_EMAIL_LABEL}</span>
          <input
            data-report-email=""
            type="email"
            value={p.email}
            maxLength={REPORT_EMAIL_MAX}
            onChange={(e) => p.onEmail(e.target.value)}
            className="rounded border border-ink-700 bg-ink-800 px-2 py-1.5 text-[12px] text-ink-100 focus:border-accent-500 focus:outline-none"
          />
        </label>

        <p className="shrink-0 text-[11px] text-ink-400">{REPORT_SHOWN_LINE}</p>

        {preview ? (
          <div data-report-preview="" className="flex min-h-0 flex-col gap-2">
            <div className="shrink-0 text-[11px] text-ink-300">
              <div>
                <span className="text-ink-500">{REPORT_VERSION}</span> <span>{preview.version}</span>
              </div>
              <div>
                <span className="text-ink-500">{REPORT_SYSTEM}</span> <span>{preview.system}</span>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={includeLog}
              data-report-include-log=""
              onClick={() => p.onIncludeLog(!includeLog)}
              className="flex w-full shrink-0 items-center justify-between rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-100"
            >
              <span>{REPORT_INCLUDE_LOG}</span>
              <span aria-hidden className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${includeLog ? 'bg-accent-500' : 'bg-ink-600'}`}>
                <span className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${includeLog ? 'left-3.5' : 'left-0.5'}`} />
              </span>
            </button>
            {/* Off: the lines leave the box AND what is sent (main sends no log with the switch off). */}
            {includeLog &&
              (preview.lines.length === 0 ? (
                <p className="shrink-0 text-[11px] text-ink-500">{REPORT_LOG_EMPTY}</p>
              ) : (
                <>
                  {preview.cut > 0 && (
                    <p data-report-cut="" className="shrink-0 text-[11px] text-ink-500">
                      {REPORT_LOG_CUT_HEAD} {preview.cut} {REPORT_LOG_CUT_TAIL}
                    </p>
                  )}
                  <pre
                    data-report-log=""
                    className="max-h-48 min-h-0 overflow-y-auto whitespace-pre-wrap break-all rounded border border-ink-700 bg-ink-950 p-2 font-mono text-[10px] leading-snug text-ink-300"
                  >
                    {preview.lines.join('\n')}
                  </pre>
                </>
              ))}
          </div>
        ) : (
          !p.error && <p className="shrink-0 text-[11px] text-ink-500">{REPORT_READING}</p>
        )}

        {p.error && (
          <p data-report-error="" className="shrink-0 text-[11px] text-red-800">
            {p.error}
          </p>
        )}
        {status === 'sent' && (
          <p data-report-sent="" className="shrink-0 text-[12px] text-ink-100">
            {REPORT_SENT}
          </p>
        )}
        {p.copied && <p className="shrink-0 text-[11px] text-ink-400">{REPORT_COPIED}</p>}

        {/* Another way to tell us, in every face but after a send that worked. */}
        {status !== 'sent' && (
          <p data-report-issues-line="" className="shrink-0 text-[11px] text-ink-400">
            <button type="button" data-report-issues="" onClick={openIssuesPage} className="text-accent-400 underline hover:text-accent-300">
              {REPORT_ISSUES_LINK}
            </button>{' '}
            <span>{REPORT_ISSUES_PUBLIC}</span>
          </p>
        )}

        <div data-report-buttons="" className="flex shrink-0 items-center justify-end gap-2">
          <button onClick={p.onClose} className="rounded px-3 py-1 text-[12px] text-ink-400 hover:bg-ink-800 hover:text-ink-200">
            {status === 'sent' ? REPORT_CLOSE : REPORT_CANCEL}
          </button>
          <button
            onClick={p.onCopy}
            disabled={!preview}
            className="rounded border border-ink-700 px-3 py-1 text-[12px] text-ink-200 hover:bg-ink-800 disabled:opacity-40"
          >
            {REPORT_COPY}
          </button>
          <button
            data-report-send=""
            onClick={p.onSend}
            // No preview, no Send: a report only ever carries lines the card showed (main refuses it too).
            disabled={!preview || !canSendReport(p.message, status === 'sending')}
            className="rounded bg-accent-500 px-3 py-1 text-[12px] font-medium text-ink-950 hover:bg-accent-400 disabled:opacity-40"
          >
            {status === 'sending' ? REPORT_SENDING : REPORT_SEND}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ReportProblem({ onClose }: { onClose: () => void }): ReactNode {
  const [preview, setPreview] = useState<ReportPreview | null>(null)
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [includeLog, setIncludeLog] = useState(true)
  const [status, setStatus] = useState<ReportStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // Opening reads main's preview, and nothing else: no send, no fetch.
  useEffect(() => {
    let live = true
    window.forge
      .reportPreview()
      .then((p) => live && setPreview(p))
      .catch((err: unknown) => live && setError(caughtError(err, 'report preview')))
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        // Handled: closing this card must not also leave full screen.
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const send = (): void => {
    setCopied(false)
    // Refused here before anything leaves; main refuses it again.
    const refused = emailRefusal(email)
    if (refused) {
      setError(refused)
      return
    }
    setError(null)
    setStatus('sending')
    window.forge
      .sendReport({ message, email, includeLog })
      .then(() => {
        setStatus('sent')
        // Nothing of the email is kept: the boxes are emptied, and nothing was written anywhere.
        setMessage('')
        setEmail('')
      })
      .catch((err: unknown) => {
        setStatus('idle')
        setError(caughtError(err, 'report'))
      })
  }

  const copy = (): void => {
    window.forge
      // Copy is for pasting on a public page: the email stays on this side (reportText leaves it out too).
      .copyReport({ message, email: '', includeLog })
      .then(() => setCopied(true))
      .catch((err: unknown) => setError(caughtError(err, 'report copy')))
  }

  return (
    <ReportCard
      preview={preview}
      message={message}
      email={email}
      includeLog={includeLog}
      status={status}
      error={error}
      copied={copied}
      onMessage={(text) => {
        setMessage(text)
        setCopied(false)
        // A refusal or a failure answers what was there before: the words changed, so it goes.
        if (preview) setError(null)
        if (status === 'sent') setStatus('idle')
      }}
      onEmail={(text) => {
        setEmail(text)
        setCopied(false)
        if (preview) setError(null)
      }}
      onIncludeLog={(on) => {
        setIncludeLog(on)
        setCopied(false)
      }}
      onSend={send}
      onCopy={copy}
      onClose={onClose}
    />
  )
}
