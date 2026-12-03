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
 * - a key: the exact saved keys main's store holds, whatever their shape,
 *   as saved, percent-encoded or JSON-escaped (`withoutSecrets`, FIRST, so a
 *   shape rule cannot eat only a saved key's head), then every key-shaped run
 *   (`withoutLogKeys`: errorText's shapes and a few more);
 * - an account's folder: any `/Users/<name>`, `/home/<name>` or
 *   `<drive>:\Users\<name>`, in any case, slash, doubling, JSON escape or
 *   percent-encoding, the 8.3 short form too (`withoutUserFolders`), then the
 *   person's own home in all those forms (`withoutHome`), becomes "~", so a
 *   report built from the log never names the person's account;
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

/** A separator in any form a path is written in: either slash, doubled, JSON's "\/", or percent-encoded. */
const SEP = '(?:[\\\\/]|%2[Ff]|%5[Cc])+'
/** One folder name: any character but a separator, a line break, a quote or a character Windows refuses; %20 and its kind kept inside. */
const SEGMENT = `(?:%(?!2[Ff]|5[Cc])[0-9A-Fa-f]{2}|[^\\\\/\\r\\n\\t"'\`<>|*?:%]){1,64}`
/** Where a folder name ends: a separator, a space, a quote, a colon, a bracket or comma, or the end. */
const SEGMENT_END = `(?=${SEP}|[\\s"'\`),;:\\]]|$)`
const USER_FOLDER = new RegExp(`(?:\\b[A-Za-z](?::|%3[Aa]))?${SEP}(?:Users|home|Documents and Settings)${SEP}${SEGMENT}${SEGMENT_END}`, 'gi')

/**
 * Any account's folder becomes "~", whoever's it is and however it is
 * written: `/Users/<name>`, `/home/<name>`, `<drive>:\Users\<name>` in either
 * slash, in any case, doubled, JSON-escaped or percent-encoded (a page's
 * stack frame is a `file:///C:/Users/Jane%20Doe/...` address, the media
 * address is `?p=%2FUsers%2Fjane%2F...`), and the 8.3 short form Windows
 * puts in TEMP (`C:\Users\JANEDO~1`). The exact home below catches a home
 * that is not under such a folder.
 */
export function withoutUserFolders(text: string): string {
  return text.replace(USER_FOLDER, '~')
}

function encodedForms(form: string): string[] {
  const out = [form]
  try {
    out.push(encodeURI(form), encodeURIComponent(form))
  } catch {
    // A lone surrogate: no encoded form exists.
  }
  return out
}

/**
 * The home folder becomes "~". `home` is the folder as the system gives it
 * (`/Users/jane`, `C:\Users\Jane`); every form it can be written in is
 * looked for, in any case (both systems' folders ignore case): forward and
 * back slashes, doubled backslashes (a path inside JSON text), JSON's "\/",
 * and percent-encoded (a file: address). Only a whole folder name: home
 * `/Users/jane` leaves `/Users/janet` to `withoutUserFolders`. A home that is
 * empty or the root is not looked for.
 */
export function withoutHome(text: string, home: string): string {
  const trimmed = home.replace(/[\\/]+$/, '')
  if (trimmed.length < 2) return text
  const forward = trimmed.split('\\').join('/')
  const back = trimmed.split('/').join('\\')
  const forms = new Set<string>()
  for (const form of [trimmed, forward, back, back.split('\\').join('\\\\'), forward.split('/').join('\\/')]) {
    for (const each of encodedForms(form)) forms.add(each)
  }
  const pattern = [...forms]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  return text.replace(new RegExp(`(?:${pattern})(?![\\p{L}\\p{N}_])`, 'giu'), '~')
}

/** Every saved key that appears, exactly as saved, percent-encoded or JSON-escaped, becomes "[key]". */
export function withoutSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    if (typeof secret !== 'string') continue
    const key = secret.trim()
    if (key.length < SECRET_MIN_LENGTH) continue
    const forms = new Set([...encodedForms(key), JSON.stringify(key).slice(1, -1)])
    for (const form of [...forms].sort((a, b) => b.length - a.length)) out = out.split(form).join('[key]')
  }
  return out
}

/** Key shapes the log takes out beyond errorText's: a Basic header, an api-key field, and Groq, GitHub and Hugging Face tokens. */
const LOG_KEY_SHAPES = [
  // "Authorization: Basic …", and a bare "Basic <base64>" that holds a digit, + / or = (so the word "basic" in a sentence stays).
  /\bauthorization["']?\s*[:=]\s*["']?basic\s+[^\s"',;}]+/gi,
  /\bBasic\s+(?=[A-Za-z0-9+/]*[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}/g,
  /\b(?:x-)?api[-_]key\b["']?\s*[:=]\s*["']?[^\s"',;}]+/gi,
  /\b(?:gsk|ghp|gho|hf|github_pat)_[A-Za-z0-9_]{16,}/g
]

/** Every key-shaped run taken out: errorText's shapes, then the log's own. */
export function withoutLogKeys(text: string): string {
  return LOG_KEY_SHAPES.reduce((out, shape) => out.replace(shape, '[key]'), withoutKeys(text))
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
  // The exact saved keys FIRST: a key-shape rule could eat only a saved key's head ("sk-abcd" of "sk-abcd.efgh") and leave its tail.
  let out = withoutSecrets(text, redact.secrets)
  out = withoutLogKeys(out)
  out = withoutUserFolders(out)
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
