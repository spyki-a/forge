/**
 * The app's log file, its pure half (docs/BETA.md R11): the form of a line,
 * what is taken out of it before it is written, the rotation's arithmetic and
 * the choice of the last lines. The writer is src/main/log.ts; nothing here
 * reads or writes anything, so all of it is tested without Electron.
 *
 * A line is `<ISO time> <level> <source> <message>`: one event, on one line
 * (line breaks inside the message become " | "), cut at LOG_LINE_MAX
 * characters AFTER everything below is taken out, so a cut can never leave
 * half a key behind.
 *
 * What never reaches the file:
 * - a key: every key-shaped run (`withoutKeys`, errorText.ts) and the exact
 *   saved keys main's store holds, whatever their shape (`withoutSecrets`);
 * - the person's home folder: its path in either slash form, doubled
 *   backslashes too, and on Windows with its drive letter in either case,
 *   becomes "~" (`withoutHome`), so a report built from the log never names
 *   the person's account;
 * - the few characters of a model's answer V8 quotes in a JSON parse error
 *   ("Unexpected token 'x', "...the answer..." is not valid JSON"): the quote
 *   becomes "…" (`withoutParseSnippet`). The log carries error messages and
 *   the app's own lines, never the words of the person's work.
 */
import { withoutKeys } from './errorText'

export type LogLevel = 'error' | 'warn' | 'info'
export type LogSource = 'app' | 'page' | 'helper' | 'export' | 'model' | 'ipc'

/** The longest a written line's message may be. */
export const LOG_LINE_MAX = 2000
/** Past this size, main.log becomes main.1.log before the next write. */
export const LOG_ROTATE_BYTES = 1024 * 1024
/** The files, newest first: at most three. */
export const LOG_FILES = ['main.log', 'main.1.log', 'main.2.log'] as const
/** The folder under userData. */
export const LOG_FOLDER = 'logs'
/** A saved key shorter than this is not looked for (it would take letters out of every word). */
export const SECRET_MIN_LENGTH = 4

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Line breaks become " | ", so one event is one line. */
export function oneLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' | ')
}

/**
 * The home folder becomes "~". `home` is the folder as the system gives it
 * (`/Users/jane`, `C:\Users\Jane`); every form it can be written in is
 * looked for: forward and back slashes, doubled backslashes (a path inside
 * JSON text), and with a drive letter, that letter in either case. A home
 * that is empty or the root is not looked for.
 */
export function withoutHome(text: string, home: string): string {
  const trimmed = home.replace(/[\\/]+$/, '')
  if (trimmed.length < 2) return text
  const forward = trimmed.split('\\').join('/')
  const back = trimmed.split('/').join('\\')
  const forms = new Set([trimmed, forward, back, back.split('\\').join('\\\\')])
  for (const form of [...forms]) {
    if (/^[A-Za-z]:/.test(form)) {
      forms.add(form[0].toUpperCase() + form.slice(1))
      forms.add(form[0].toLowerCase() + form.slice(1))
    }
  }
  const pattern = [...forms]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  return text.replace(new RegExp(pattern, 'g'), '~')
}

/** Every saved key that appears, exactly as saved, becomes "[key]". */
export function withoutSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    if (typeof secret !== 'string') continue
    const key = secret.trim()
    if (key.length < SECRET_MIN_LENGTH) continue
    out = out.split(key).join('[key]')
  }
  return out
}

/** V8's quote of the text it could not parse (a model's answer, in this app) becomes "…". */
export function withoutParseSnippet(text: string): string {
  // The quote is not escaped inside (V8 writes `"{"a": tru wedding w"...`), so it runs to the last quote before the words.
  return text.replace(/, (?:\.\.\.)?"[^\n]*?"(?:\.\.\.)? is not valid JSON/g, ', "…" is not valid JSON')
}

/** What is taken out of every line before it is written, and before it is read back. */
export interface LogRedaction {
  home: string
  secrets: readonly string[]
}

/** Keys, saved keys, the home folder and a parse quote taken out of a text (a line read back goes through this again). */
export function redactText(text: string, redact: LogRedaction): string {
  let out = withoutKeys(text)
  out = withoutSecrets(out, redact.secrets)
  out = withoutHome(out, redact.home)
  return withoutParseSnippet(out)
}

/** A message made safe to write: one line, everything above taken out, and cut LAST. */
export function cleanMessage(message: string, redact: LogRedaction): string {
  const text = redactText(oneLine(message), redact)
  return text.length > LOG_LINE_MAX ? `${text.slice(0, LOG_LINE_MAX - 1)}…` : text
}

/** One line of the file, without its line ending. The message must already be clean. */
export function formatLine(at: Date, level: LogLevel, source: LogSource, message: string): string {
  return `${at.toISOString()} ${level} ${source} ${message}`
}

/** Whether the file must turn over before `adding` bytes go in: only a file with something in it. */
export function mustRotate(size: number, adding: number, limit = LOG_ROTATE_BYTES): boolean {
  return size > 0 && size + adding > limit
}

/**
 * The renames that turn the files over, in the order they must happen:
 * main.1.log to main.2.log (the old main.2.log goes), then main.log to
 * main.1.log. Names only; the writer joins them to the folder.
 */
export function rotationSteps(): Array<{ from: string; to: string }> {
  const steps: Array<{ from: string; to: string }> = []
  for (let i = LOG_FILES.length - 1; i > 0; i--) steps.push({ from: LOG_FILES[i - 1], to: LOG_FILES[i] })
  return steps
}

/**
 * The last `n` lines of the files' texts, newest file first in `texts`
 * (main.log, then main.1.log, …): the lines come back oldest first, empty
 * lines left out.
 */
export function lastLines(texts: readonly string[], n: number): string[] {
  if (!(n > 0)) return []
  const out: string[] = []
  for (const text of texts) {
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
    out.unshift(...lines.slice(Math.max(0, lines.length - (n - out.length))))
    if (out.length >= n) break
  }
  return out.slice(Math.max(0, out.length - n))
}

/** The source a console line belongs to, by the prefix main's lines carry. */
export function sourceOfConsoleLine(text: string): LogSource {
  if (/^\[(?:sidecar|helper)\]/.test(text)) return 'helper'
  if (/^\[forge\] export\b/.test(text)) return 'export'
  return 'app'
}

/** A job's source word, by its queue's preset. */
export function sourceOfJob(presetId: string): LogSource {
  if (presetId === 'render') return 'export'
  if (presetId === 'helper' || presetId.startsWith('helper')) return 'helper'
  return 'app'
}

/** The property a failed ffmpeg run's error carries its last stderr lines on (main/ffmpeg/run.ts). */
export const STDERR_TAIL = 'stderrTail'

/**
 * The last lines ffmpeg wrote to stderr before a failed run, as the run's
 * error carries them, for the log only: the error's message is the shorter
 * tail it always was, so nothing that reads the message changes. Empty for
 * anything else.
 */
export function stderrTailOf(err: unknown): string[] {
  const tail = err && typeof err === 'object' ? (err as Record<string, unknown>)[STDERR_TAIL] : undefined
  return Array.isArray(tail) ? tail.filter((line): line is string => typeof line === 'string') : []
}

/** One line to write. */
export interface LogEntry {
  level: LogLevel
  source: LogSource
  message: string
}

/**
 * What a finished job writes: one line with its kind and how long it took;
 * for a failure, then each of ffmpeg's last stderr lines (`tail`) as a line
 * of its own, so the 2,000-character cut of one line cannot hide the error at
 * their end. A cancel writes nothing. Never the job's input or its name.
 */
export function jobEntries(presetId: string, ms: number, outcome: 'done' | 'failed' | 'cancelled', tail: readonly string[] = []): LogEntry[] {
  if (outcome === 'cancelled') return []
  const source = sourceOfJob(presetId)
  const seconds = `${(Math.max(0, ms) / 1000).toFixed(1)} s`
  if (outcome === 'done') return [{ level: 'info', source, message: `${presetId} job done in ${seconds}` }]
  return [
    { level: 'error', source, message: `${presetId} job failed after ${seconds}${tail.length > 0 ? `; ffmpeg's last ${tail.length} lines follow` : ''}` },
    ...tail.map((line) => ({ level: 'error' as const, source, message: `ffmpeg: ${line}` }))
  ]
}

/** The first line written at start. */
export interface StartFacts {
  name: string
  version: string
  packaged: boolean
  platform: string
  systemVersion: string
  arch: string
  electron: string
  chrome: string
}

export function startMessage(f: StartFacts): string {
  return `${f.name} ${f.version} started (${f.packaged ? 'packaged' : 'development'}); ${f.platform} ${f.systemVersion}, ${f.arch}; Electron ${f.electron}, Chrome ${f.chrome}`
}
