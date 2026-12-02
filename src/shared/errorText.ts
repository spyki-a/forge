/**
 * An error, in the words the person needs (docs/BETA.md R2 item 5).
 *
 * Every toast, notice and status line that shows why something failed goes
 * through `plainError` (or `caughtError`, which is it plus a line in the log).
 * A raw error never reaches the screen: no channel name, no "Error:", no
 * stack, no exit code, and no folder path, which can hold the person's user
 * name (so this is a privacy matter too).
 *
 * What it does, in order:
 *
 * 1. `unwrapError`: the message as main wrote it. Electron's `invoke` rejects
 *    with "Error invoking remote method '<channel>': <Class>: <message>"; both
 *    prefixes go. The store matches on this text ('Cancelled', the speech
 *    model's "not downloaded yet") and never shows it.
 * 2. Folders go: an absolute path (POSIX, `~/`, a drive letter, UNC,
 *    `file://`) keeps only its last part, the file's own name.
 * 3. The failures the app knows get the app's own sentences: the AI helper
 *    not installed, stopped or unable to start, a part of it missing, too
 *    slow; a file that is gone or cannot be opened; no room on the disk; no
 *    network or nothing answering; a timeout.
 * 4. Anything left that reads as a plain sentence is main's own (they are
 *    written to be shown: "That is not a link this app read") and is kept as
 *    it is.
 * 5. Anything else, a stack, an exit code, a program's output, words such as
 *    "undefined" or "JSON", is `SOMETHING_WENT_WRONG`, which never carries the
 *    raw text. `caughtError` puts the raw text in the log (console.error,
 *    where R11's log file will read it).
 *
 * Pure: `plainError` reads nothing and writes nothing, so it can run while a
 * panel draws. It is idempotent: each of its own sentences comes back
 * unchanged.
 */
import { HELPER_NEEDS_UPDATE, HELPER_NOT_INSTALLED } from './sidecar/status'

/* ----------------------------------------------------------- the sentences */

/** "Install it in Settings, then try again" is REEL_BEATS_NO_HELPER's own step. */
export const PLAIN_HELPER_NOT_INSTALLED = `${HELPER_NOT_INSTALLED}. Install it in Settings, then try again.`
export const PLAIN_HELPER_NEEDS_UPDATE = `${HELPER_NEEDS_UPDATE}. Update it in Settings, then try again.`
/** Main's "The AI helper stopped (code N)" without its code. */
export const PLAIN_HELPER_STOPPED = 'The AI helper stopped unexpectedly. Try again; if it stops again, repair it in Settings.'
/** A spawn that failed, Windows' 9009 (no Python where one was looked for) among them. */
export const PLAIN_HELPER_NO_START = 'The AI helper could not start. Repair or install it in Settings, then try again.'
/** The helper's "<part> unavailable: <why>" for a method whose module would not load. */
export const PLAIN_HELPER_PART_MISSING = 'That needs a part of the AI helper that is not working on this computer. Repair it in Settings, then try again.'
export const PLAIN_HELPER_TOO_SLOW = 'The AI helper took too long to answer. Try again.'
export const PLAIN_FILE_GONE = 'A file it needs is no longer where it was. If it was moved, renamed or on a drive that was unplugged, put it back and try again.'
export const PLAIN_FILE_LOCKED = 'A file it needs could not be opened. It may be open in another app, or the app may not be allowed to use that folder.'
export const PLAIN_DISK_FULL = 'There is not enough room on the disk. Free some space, then try again.'
export const PLAIN_NO_NETWORK = 'The internet could not be reached. Check the connection, then try again.'
export const PLAIN_NO_ANSWER = 'Nothing answered the call. If it uses a model on this computer, check that the model is running, then try again.'
export const PLAIN_TOO_SLOW = 'It took too long to answer. Try again.'
/** The model's answer would not parse (provider.ts), or is not the shape asked for (validate.ts, validateGraphics.ts). */
export const PLAIN_MODEL_UNREADABLE = "The model's answer could not be read. Try again, or try another model."
export const PLAIN_MODEL_CUT_OFF = "The model's answer was cut off before its end. Try again, or try another model."
export const PLAIN_APP_PART_MISSING = 'A part of the app is missing. Reinstall the app, then try again.'
/** Everything the app cannot put in plain words. Never carries the raw text. */
export const SOMETHING_WENT_WRONG = 'Something went wrong. Try again; if it keeps happening, restart the app.'

/** Every sentence `plainError` writes itself (each passes through it unchanged). */
export const PLAIN_ERROR_SENTENCES = [
  PLAIN_HELPER_NOT_INSTALLED,
  PLAIN_HELPER_NEEDS_UPDATE,
  PLAIN_HELPER_STOPPED,
  PLAIN_HELPER_NO_START,
  PLAIN_HELPER_PART_MISSING,
  PLAIN_HELPER_TOO_SLOW,
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_DISK_FULL,
  PLAIN_NO_NETWORK,
  PLAIN_NO_ANSWER,
  PLAIN_TOO_SLOW,
  PLAIN_MODEL_UNREADABLE,
  PLAIN_MODEL_CUT_OFF,
  PLAIN_APP_PART_MISSING,
  SOMETHING_WENT_WRONG
] as const

/* --------------------------------------------------------------- unwrap */

/** The thrown thing's own text: an Error's message, a string, an object's `message`, else its String. */
function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') return (err as { message: string }).message
  return String(err)
}

/**
 * Main's sentence without Electron's wrapping ("Error invoking remote method
 * '<channel>': ") and without a class name in front ("Error: ",
 * "SidecarError: ", "TypeError [ERR_X]: "). For matching only: never shown.
 */
export function unwrapError(err: unknown): string {
  let text = messageOf(err).trim()
  text = text.replace(/^Error invoking remote method '[^']*': /, '')
  // A class name, as many times as it was put in front (an Error whose message is another's "Error: …").
  for (;;) {
    const next = text.replace(/^[A-Za-z]*Error(?: \[[A-Z0-9_]+\])?: /, '')
    if (next === text) break
    text = next
  }
  return text
}

/* ---------------------------------------------------------------- paths */

/**
 * The folders of every absolute path, gone: what is left is the file's own
 * name. A path starts at `~/`, `file://`, a drive letter (`C:\`, `C:/`) that
 * no letter comes before (so "https://" is not one), a UNC `\\server\`, or a
 * `/` at the start or after a space, quote, bracket or `=`. Its folders may
 * hold spaces ("my claude"), never a space just before a separator, so two
 * paths in one line stay two names.
 */
export function withoutFolders(text: string): string {
  const segment = String.raw`(?:[^\\/\n'"\x60]*[^\\/\n'"\x60\s])?[\\/]`
  const start = String.raw`(?:file:\/\/|~[\\/]|(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\|(?<=^|[\s'"(\[=\x60]|: )\/)`
  return text.replace(new RegExp(`${start}(?:${segment})*`, 'g'), '')
}

/* ------------------------------------------------------------- classify */

/** Node's and the network's error codes, and the words their messages carry. */
const DISK_FULL = /\bENOSPC\b|no space left|disk (?:is )?full|not enough (?:free )?(?:disk )?space/i
const NO_NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN|ECONNRESET|ECONNABORTED)\b|getaddrinfo|fetch failed|failed to fetch|networkerror|net::ERR_|socket hang up/i
const NO_ANSWER = /\bECONNREFUSED\b|connection refused/i
const TIMED_OUT = /\bETIMEDOUT\b|\btimed out\b|\btimeout\b/i
const FILE_GONE = /\bENOENT\b|no such file or directory/i
const FILE_LOCKED = /\b(?:EACCES|EPERM|EBUSY|EROFS|EISDIR|ENOTDIR|EMFILE)\b|permission denied|operation not permitted|resource busy|read-only file system/i

/**
 * What marks a text as not written for a person: more than one line, a stack
 * frame, an exit code or signal, an error code, a class name, a program's
 * function prefix ("flattenPath: "), braces, and the words the screen never
 * shows (docs/BETA.md rule B), plus the engine's own phrases.
 */
const INTERNAL = [
  /\n/,
  /^\s*at\s/m,
  /\bcode -?\d+\b/i,
  /\(-?\d{3,}\)/,
  /\bsignal SIG[A-Z]+\b/,
  /\bSIG(?:TERM|KILL|SEGV|ABRT|INT|HUP)\b/,
  /\bE(?!XPORT\b|DIT\b)[A-Z]{3,}\b/,
  /\bERR_[A-Z_]+\b/,
  /\b[A-Za-z]*Error\b/,
  /^[a-z]+[A-Z]\w*:/,
  /[{}]/,
  /\[object /,
  /\b(?:ipc|invoke|invoking|remote method|sidecar|null|undefined|NaN|json|slot|grid|fallback|stack|errno|syscall|spawn|stderr|stdout|exit(?:ed)? (?:with )?code|exit status|traceback|exception)\b/i,
  /cannot read propert|is not a function|is not defined|is not iterable|unexpected token|unexpected end|maximum call stack|failed to execute|out of memory/i
]

/** The longest a kept sentence may be: past it, it is a program's output, not a sentence. */
const LONGEST_KEPT = 240

/**
 * The sentence the person needs for a failure: see the file's comment. Pure.
 */
export function plainError(err: unknown): string {
  const raw = unwrapError(err)
  if (raw === '') return SOMETHING_WENT_WRONG
  // Already one of ours (idempotence: a stored plain line shown again).
  if ((PLAIN_ERROR_SENTENCES as readonly string[]).includes(raw)) return raw

  // The AI helper, by main's and the helper's own sentences (status.ts, client.ts, service.ts, rpc.py).
  if (raw === HELPER_NOT_INSTALLED) return PLAIN_HELPER_NOT_INSTALLED
  if (raw === HELPER_NEEDS_UPDATE) return PLAIN_HELPER_NEEDS_UPDATE
  if (/^Could not start the AI helper\b/.test(raw) || /\b9009\b/.test(raw)) return PLAIN_HELPER_NO_START
  if (/^The AI helper stopped \((?:code|signal)\b/.test(raw) || /^Could not send [\w.]+:/.test(raw)) return PLAIN_HELPER_STOPPED
  if (/^[\w.]+ unavailable: /.test(raw) || /^Unknown method: /.test(raw)) return PLAIN_HELPER_PART_MISSING
  if (/^[a-z]+\.[A-Za-z]+ timed out$/.test(raw) || /^The AI helper did not answer within\b/.test(raw)) return PLAIN_HELPER_TOO_SLOW

  // A model's answer that would not parse (director/provider.ts), cut off or not.
  if (/^The model returned (?:JSON that does not parse|no JSON object)/.test(raw)) return /cut off/.test(raw) ? PLAIN_MODEL_CUT_OFF : PLAIN_MODEL_UNREADABLE
  // An answer that parsed but is not the plan's or the graphics' shape (validate.ts, validateGraphics.ts): its path is the schema's, not the person's.
  if (/^The (?:plan is|graphics are) not the shape asked for\b/.test(raw)) return PLAIN_MODEL_UNREADABLE

  // The machine's and the network's own failures.
  if (DISK_FULL.test(raw)) return PLAIN_DISK_FULL
  if (/\bspawn\b.*\bENOENT\b/.test(raw)) return PLAIN_APP_PART_MISSING
  if (NO_ANSWER.test(raw)) return PLAIN_NO_ANSWER
  if (NO_NETWORK.test(raw)) return PLAIN_NO_NETWORK
  if (FILE_GONE.test(raw)) return PLAIN_FILE_GONE
  if (FILE_LOCKED.test(raw)) return PLAIN_FILE_LOCKED
  if (TIMED_OUT.test(raw)) return PLAIN_TOO_SLOW

  // Main's own sentence, its folders gone, kept as written when nothing in it is a program's.
  const named = withoutFolders(raw).trim()
  if (named !== '' && named.length <= LONGEST_KEPT && !INTERNAL.some((mark) => mark.test(named))) return named
  return SOMETHING_WENT_WRONG
}

/**
 * `plainError` for a `catch`: the raw text goes to the log (console.error,
 * where R11's log file will read it), the sentence to the screen. The one
 * place a caught error's raw text is written anywhere.
 */
export function caughtError(err: unknown, where?: string): string {
  const plain = plainError(err)
  console.error(`[forge] ${where ?? 'failed'}:`, err instanceof Error ? err : messageOf(err))
  return plain
}
