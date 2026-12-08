/**
 * Help > Report a Problem (docs/BETA.md, the owner's decisions of 2026-12-01,
 * item 6): what the report is, how it is held to its size, and the words the
 * card shows. Pure: main's half is src/main/report.ts, the card is
 * components/ReportProblem.tsx, the receiver is cloud/report/.
 *
 * The rules this file keeps:
 * - The page hands main only the person's message, the email and whether to
 *   include the log. The address the report goes to is REPORT_ADDRESS, here,
 *   and the log lines are the ones MAIN reads (src/main/log.ts lastLogLines):
 *   a page could otherwise send anything under the app's name.
 * - What is sent is what was shown: main fits the log to the size limit when
 *   the card opens, as if the message and the email were the longest they may
 *   be, so the lines in the box are the lines that go (`fitLog`).
 * - Nothing is sent, read from the network or looked up when the card opens;
 *   only Send sends.
 */

/** Where a report goes: the owner's own site (the receiver is cloud/report/). The page never chooses it. */
export const REPORT_ADDRESS = 'https://3dit.meme/api/report'
/** How long main waits for the receiver. */
export const REPORT_TIMEOUT_MS = 15_000
/** The largest body main sends, and the receiver takes. */
export const REPORT_MAX_BYTES = 64 * 1024
/** The person's message, trimmed, at most this long. */
export const REPORT_MESSAGE_MAX = 4000
/** The email, trimmed, at most this long. */
export const REPORT_EMAIL_MAX = 200
/**
 * The project's public issues page, the other way to report (the owner's
 * answer of 2026-12-08: the Help menu keeps one report item, and this link
 * is inside its card). A fixed https address: never built from anything the
 * page or the network supplies. The card opens it through window.open, so
 * main's window guard (src/main/windowGuard.ts, https only) hands it to the
 * system: main has no other place that opens a link.
 */
export const REPORT_ISSUES_ADDRESS = 'https://github.com/spyki-a/forge/issues'
/** How many of the log's last lines the report offers. */
export const REPORT_LOG_LINES = 200

/** The page's three calls, each main's (src/main/report.ts). */
export const REPORT_CHANNELS = {
  preview: 'report:preview',
  send: 'report:send',
  copy: 'report:copy'
} as const

/* -------------------------------------------------------------- the words */

export const REPORT_TITLE = 'Report a problem'
export const REPORT_WHAT_HAPPENED = 'What happened?'
export const REPORT_EMAIL_LABEL = 'Email, if you want a reply (optional)'
export const REPORT_SHOWN_LINE = 'This is what will be sent. Nothing is sent until you press Send.'
export const REPORT_VERSION = 'Version'
export const REPORT_SYSTEM = 'System'
export const REPORT_INCLUDE_LOG = 'Include the last lines of the log'
export const REPORT_LOG_EMPTY = 'Nothing in the log yet.'
/** Before the number of lines left out, when the log was cut to fit: "The oldest 12 lines were left out to keep the report small." */
export const REPORT_LOG_CUT_HEAD = 'The oldest'
export const REPORT_LOG_CUT_TAIL = 'lines were left out to keep the report small.'
export const REPORT_SEND = 'Send'
export const REPORT_SENDING = 'Sending…'
export const REPORT_COPY = 'Copy'
export const REPORT_COPIED = 'Copied.'
export const REPORT_CANCEL = 'Cancel'
export const REPORT_CLOSE = 'Close'
export const REPORT_SENT = 'Sent. Thank you.'
export const REPORT_READING = 'Reading the log…'
/** The card's link to REPORT_ISSUES_ADDRESS: the first sentence is the link, the second says the page is public. */
export const REPORT_ISSUES_LINK = "Or write it on the project's GitHub page."
export const REPORT_ISSUES_PUBLIC = 'That page is public.'

/** Main's refusals and failures, each a whole sentence (src/shared/errorText.ts lists them as its own). */
export const REPORT_NOT_SENT = "The report could not be sent. Press Copy to keep it, then paste it on the project's GitHub page."
export const REPORT_NEEDS_WORDS = 'Write what happened first, then press Send.'
export const REPORT_EMAIL_REFUSED = 'That email address does not look right. Check it, or leave the box empty.'

/** The cut note's whole sentence. */
export function logCutNote(cut: number): string {
  return `${REPORT_LOG_CUT_HEAD} ${cut} ${REPORT_LOG_CUT_TAIL}`
}

/* -------------------------------------------------------------- the input */

/** What the page hands main: nothing else is read from it. */
export interface ReportInput {
  message: string
  email: string
  includeLog: boolean
}

/** Trimmed and capped. A non-string is empty: the page's object is a stranger's until read. */
function capped(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/**
 * The page's object read as a stranger's: the message and the email trimmed
 * and capped, `includeLog` true only when it is exactly true. Every other
 * field is dropped. An email longer than its cap is not cut (a cut address
 * would be someone else's): it is kept whole so `isEmailShape` refuses it.
 */
export function readReportInput(raw: unknown): ReportInput {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const email = typeof o.email === 'string' ? o.email.trim() : ''
  return {
    message: capped(o.message, REPORT_MESSAGE_MAX),
    email: email.length > REPORT_EMAIL_MAX ? email.slice(0, REPORT_EMAIL_MAX + 1) : email,
    includeLog: o.includeLog === true
  }
}

/** One address: a name, an @, a host with a dot, no spaces, no second @, at most REPORT_EMAIL_MAX characters. */
export function isEmailShape(email: string): boolean {
  if (email.length === 0 || email.length > REPORT_EMAIL_MAX) return false
  return /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/.test(email)
}

/* --------------------------------------------------------- the system line */

/**
 * The system in a person's words: "macOS 15.5, Apple silicon", "Windows 11,
 * x64". `version` is Electron's process.getSystemVersion() (electron.d.ts:
 * "The version of the host operating system", the real macOS version, not
 * the kernel's); on Windows it is "10.0.<build>", and a build from 22000 on
 * is Windows 11.
 */
export function systemLabel(platform: string, version: string, arch: string): string {
  if (platform === 'darwin') {
    const v = version.replace(/(\.0)+$/, '')
    const chip = arch === 'arm64' ? 'Apple silicon' : arch === 'x64' ? 'Intel' : arch
    return `macOS ${v || '?'}, ${chip}`
  }
  if (platform === 'win32') {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
    const name = m && m[1] === '10' && m[2] === '0' ? (Number(m[3]) >= 22000 ? 'Windows 11' : 'Windows 10') : `Windows ${version || '?'}`
    return `${name}, ${arch}`
  }
  return `${platform === 'linux' ? 'Linux' : platform} ${version || '?'}, ${arch}`
}

/* ------------------------------------------------------------ the report */

/** What is sent, as JSON: these fields and no others (the receiver keeps these and no others). */
export interface ReportBody {
  version: string
  system: string
  message: string
  email: string
  log: string[]
}

const bytes = (text: string): number => new TextEncoder().encode(text).length

/**
 * The most bytes a message and an email can take in the JSON, whatever they
 * hold: a UTF-16 unit is at most 6 bytes there (a control character written
 * as \u0001; anything else is 3 or less, a surrogate pair 4 for two units).
 */
export const REPORT_WORDS_RESERVE = 6 * (REPORT_MESSAGE_MAX + REPORT_EMAIL_MAX)

/**
 * The log lines that fit, newest kept, and how many of the oldest were left
 * out: what is left of REPORT_MAX_BYTES once the body's other fields are
 * counted at their largest (REPORT_WORDS_RESERVE), so the lines chosen when
 * the card opens are the lines sent, whatever is typed after.
 */
export function fitLog(lines: readonly string[], version: string, system: string): { lines: string[]; cut: number } {
  const frame = bytes(JSON.stringify({ version, system, message: '', email: '', log: [] } satisfies ReportBody))
  let room = REPORT_MAX_BYTES - frame - REPORT_WORDS_RESERVE
  let kept = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    const cost = bytes(JSON.stringify(lines[i])) + (kept > 0 ? 1 : 0)
    if (cost > room) break
    room -= cost
    kept++
  }
  return { lines: lines.slice(lines.length - kept), cut: lines.length - kept }
}

/** The body main sends. */
export function reportBody(input: ReportInput, version: string, system: string, log: readonly string[]): ReportBody {
  return { version, system, message: input.message, email: input.email, log: input.includeLog ? [...log] : [] }
}

/** The body's size in bytes, as sent. */
export function reportBytes(body: ReportBody): number {
  return bytes(JSON.stringify(body))
}

/**
 * The report as text, for Copy: the fields as sent, WITHOUT the email. Copy
 * is the way out when Send fails, and the card points at the project's
 * GitHub page, which is public: the email is for the receiver only (the
 * owner's answer of 2026-12-08). What Send sends is unchanged.
 */
export function reportText(body: ReportBody): string {
  const parts = [`${REPORT_WHAT_HAPPENED}\n${body.message}`]
  parts.push(`${REPORT_VERSION}: ${body.version}\n${REPORT_SYSTEM}: ${body.system}`)
  if (body.log.length > 0) parts.push(`The last lines of the log:\n${body.log.join('\n')}`)
  return parts.join('\n\n') + '\n'
}

/** What the card shows when it opens: main's version, system and log lines, fitted. */
export interface ReportPreview {
  version: string
  system: string
  lines: string[]
  /** How many of the oldest lines were left out to fit. */
  cut: number
}

/** Whether the receiver's answer is a yes: a 2xx with `{"ok":true}`. A 404 page, a 405 or anything else is "could not be sent". */
export function receiverSaidYes(status: number, text: string): boolean {
  if (status < 200 || status > 299) return false
  try {
    const answer = JSON.parse(text) as unknown
    return !!answer && typeof answer === 'object' && (answer as { ok?: unknown }).ok === true
  } catch {
    return false
  }
}

/** The card's own check before Send reaches main: the refusal's sentence for an email that is not one address, or null. */
export function emailRefusal(email: string): string | null {
  const trimmed = email.trim()
  return trimmed !== '' && !isEmailShape(trimmed) ? REPORT_EMAIL_REFUSED : null
}

/** Whether Send can be pressed: words written, and no send already out. */
export function canSendReport(message: string, sending: boolean): boolean {
  return message.trim() !== '' && !sending
}
