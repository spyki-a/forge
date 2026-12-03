import {
  REPORT_ADDRESS,
  REPORT_EMAIL_REFUSED,
  REPORT_LOG_LINES,
  REPORT_MAX_BYTES,
  REPORT_NEEDS_WORDS,
  REPORT_NOT_SENT,
  REPORT_TIMEOUT_MS,
  fitLog,
  isEmailShape,
  readReportInput,
  receiverSaidYes,
  reportBody,
  reportBytes,
  reportText,
  type ReportBody,
  type ReportPreview
} from '@shared/report'
import { PLAIN_NO_NETWORK, PLAIN_TOO_SLOW } from '@shared/errorText'

/**
 * Help > Report a Problem, main's half (src/shared/report.ts says what the
 * report is). Main alone reads the log and talks to the network:
 *
 * - `reportPreview`, when the card opens: the version, the system and the
 *   log's last lines (lastLogLines, already clean of keys and the home
 *   folder), fitted to the size limit. Nothing is sent or fetched. The lines
 *   are kept here, so Send sends exactly the lines the card showed.
 * - `sendReport`, on Send: the page's message and email read as a stranger's
 *   (trimmed, capped, the email held to one address's shape), the kept lines,
 *   one request to REPORT_ADDRESS: no cookie, no key, no redirect followed, a
 *   time limit. A "yes" is only the receiver's own `{"ok":true}`.
 * - `copyReport`, on Copy: the same report as text, to the clipboard.
 *
 * What a failure throws is always one of the app's own sentences, never the
 * email or the person's words (the channel wrapper writes every thrown
 * message to the log, src/main/log.ts), and nothing here writes the report
 * to the log or to the disk.
 *
 * Electron-free (its parts are handed in as `ReportDeps`), so a test drives it.
 */

export interface ReportDeps {
  version: () => string
  system: () => string
  /** The log's last lines, clean (src/main/log.ts lastLogLines). */
  lines: (n: number) => string[]
  /** The network: Node's fetch in the app, a stand-in in a test. */
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** Electron's clipboard.writeText (electron.d.ts, Electron 44: returns Promise<void>). */
  writeClipboard: (text: string) => Promise<void> | void
  timeoutMs?: number
}

/** What the card was shown, kept for Send. */
let shown: ReportPreview | null = null

/** For a test: forget what was shown. */
export function forgetReport(): void {
  shown = null
}

function prepare(deps: ReportDeps): ReportPreview {
  const version = String(deps.version())
  const system = String(deps.system())
  const fitted = fitLog(deps.lines(REPORT_LOG_LINES), version, system)
  return { version, system, lines: fitted.lines, cut: fitted.cut }
}

/** The card's opening: read the log, fit it, keep it. Sends nothing. */
export function reportPreview(deps: ReportDeps): ReportPreview {
  shown = prepare(deps)
  return { ...shown, lines: [...shown.lines] }
}

/** The body for the page's input, with the lines the card showed (or, if it showed none yet, read now). */
function bodyFor(raw: unknown, deps: ReportDeps): ReportBody {
  const input = readReportInput(raw)
  const p = shown ?? (shown = prepare(deps))
  const body = reportBody(input, p.version, p.system, p.lines)
  // fitLog leaves room for the longest message and email, so this never runs; if it did, the oldest lines go first.
  while (body.log.length > 0 && reportBytes(body) > REPORT_MAX_BYTES) body.log.shift()
  return body
}

/** A network failure's sentence: too slow, no network, or could not be sent. Never the address or a status. */
export function sendFailure(err: unknown): string {
  const name = err && typeof err === 'object' ? (err as { name?: unknown }).name : undefined
  if (name === 'TimeoutError' || name === 'AbortError') return PLAIN_TOO_SLOW
  const cause = err && typeof err === 'object' ? (err as { cause?: { code?: unknown } }).cause : undefined
  const code = cause && typeof cause === 'object' ? cause.code : undefined
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENETUNREACH' || code === 'ENETDOWN') return PLAIN_NO_NETWORK
  return REPORT_NOT_SENT
}

/** Send: one request, on the person's press. Resolves when the receiver said yes; else rejects with a sentence of the app's. */
export async function sendReport(raw: unknown, deps: ReportDeps): Promise<{ ok: true }> {
  const body = bodyFor(raw, deps)
  if (body.message === '') throw new Error(REPORT_NEEDS_WORDS)
  if (body.email !== '' && !isEmailShape(body.email)) throw new Error(REPORT_EMAIL_REFUSED)
  const json = JSON.stringify(body)
  if (reportBytes(body) > REPORT_MAX_BYTES) throw new Error(REPORT_NOT_SENT)
  let response: Response
  try {
    response = await deps.fetch(REPORT_ADDRESS, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: json,
      // No redirect is followed: an answer that sends the report on elsewhere is a failure.
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(deps.timeoutMs ?? REPORT_TIMEOUT_MS)
    })
  } catch (err) {
    throw new Error(sendFailure(err))
  }
  let text = ''
  try {
    text = (await response.text()).slice(0, 4096)
  } catch {
    text = ''
  }
  if (!receiverSaidYes(response.status, text)) throw new Error(REPORT_NOT_SENT)
  return { ok: true }
}

/** Copy: the whole report as text to the clipboard, for when there is no network. */
export async function copyReport(raw: unknown, deps: ReportDeps): Promise<void> {
  await deps.writeClipboard(reportText(bodyFor(raw, deps)))
}
