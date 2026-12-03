import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import {
  LOG_FILES,
  cleanMessage,
  formatLine,
  lastLines,
  mustRotate,
  redactText,
  rotationSteps,
  sourceOfConsoleLine,
  type LogLevel,
  type LogRedaction,
  type LogSource
} from '@shared/logText'

/**
 * The app's log file (docs/BETA.md R11): text lines under userData/logs/,
 * main.log turning over into main.1.log and main.2.log past about 1 MB. The
 * line's form and what is taken out of it are src/shared/logText.ts.
 *
 * `writeLog` only queues: the queue is written on the next turn of the event
 * loop (or at once by `flushLog`, which the quit calls), so a caller is never
 * held up and never sees a throw. A batch that cannot be written (a full
 * disk, a read-only folder) is dropped, silently: the log must never be what
 * takes the app down. Nothing is written before `initLog`.
 *
 * What the log carries is error messages and the app's own lines: the
 * console's error and warning lines (`captureConsole`), the page's
 * (`pageConsoleLine`), every failed channel (`logIpcFailures`), a job's end
 * (queue.ts), the AI helper's start and stop (sidecar/service.ts). Never the
 * words of the person's work: no call here or anywhere logs a brief, a
 * caption, a transcript or a model's answer.
 *
 * No Electron import, so a test drives it against a temp folder.
 */

export interface LogOptions {
  /** userData/logs, joined: never with a separator at its end. */
  dir: string
  /** The person's home folder, which becomes "~". */
  home: string
  /** The saved keys, asked for at each write (a key saved later is taken out too). A throw drops the batch. */
  secrets: () => readonly string[]
  /** For a test: the clock. */
  now?: () => Date
}

interface Pending {
  at: Date
  level: LogLevel
  source: LogSource
  message: string
}

/** Past this many waiting lines, the oldest go: a wedged disk must not grow the queue forever. */
export const LOG_MAX_PENDING = 5000

let options: LogOptions | null = null
let pending: Pending[] = []
let scheduled = false
/** Lines the bound above dropped since the last write: the next write says how many. */
let dropped = 0
/** main.log's size as last known; null when it must be read again. */
let size: number | null = null

export function initLog(next: LogOptions): void {
  options = next
  pending = []
  scheduled = false
  dropped = 0
  size = null
}

/** The current file's path, or null before `initLog`. */
export function logFilePath(): string | null {
  return options ? join(options.dir, LOG_FILES[0]) : null
}

/** Queue one line. Never throws, never waits. */
export function writeLog(level: LogLevel, source: LogSource, message: string): void {
  try {
    if (!options) return
    pending.push({ at: (options.now ?? (() => new Date()))(), level, source, message: String(message) })
    if (pending.length > LOG_MAX_PENDING) dropped += pending.splice(0, pending.length - LOG_MAX_PENDING).length
    if (!scheduled) {
      scheduled = true
      setImmediate(flushLog)
    }
  } catch {
    // Dropped: a line that cannot be queued is not worth a crash.
  }
}

function redaction(o: LogOptions): LogRedaction {
  return { home: o.home, secrets: o.secrets() }
}

function sizeOf(file: string): number {
  try {
    return statSync(file).size
  } catch {
    return 0
  }
}

/** Turn the files over: main.1.log to main.2.log, main.log to main.1.log. A file that is not there is skipped. */
function rotate(dir: string): void {
  for (const step of rotationSteps()) {
    try {
      renameSync(join(dir, step.from), join(dir, step.to))
    } catch {
      // Not there yet, or held open elsewhere: the next turn tries again.
    }
  }
}

/** Write what is queued, now. Never throws. */
export function flushLog(): void {
  scheduled = false
  const o = options
  const batch = pending
  pending = []
  const lost = dropped
  dropped = 0
  if (!o || batch.length === 0) return
  if (lost > 0) batch.unshift({ at: batch[0].at, level: 'warn', source: 'app', message: `${lost} log lines were dropped (too many at once)` })
  try {
    const redact = redaction(o)
    const text = batch.map((p) => formatLine(p.at, p.level, p.source, cleanMessage(p.message, redact))).join('\n') + '\n'
    const bytes = Buffer.byteLength(text, 'utf8')
    mkdirSync(o.dir, { recursive: true })
    const file = join(o.dir, LOG_FILES[0])
    if (size === null) size = sizeOf(file)
    // Read the size again before turning over: another copy of the app writing
    // the same file may have turned it over already, and a second turn would
    // push the older history out.
    if (mustRotate(size, bytes) && mustRotate((size = sizeOf(file)), bytes)) {
      rotate(o.dir)
      size = sizeOf(file)
    }
    appendFileSync(file, text, 'utf8')
    size += bytes
  } catch {
    // Dropped, and the size read again next time.
    size = null
  }
}

/** The current file, made if there is none (Help > Show Logs shows it). Null when it cannot be made. */
export function ensureLogFile(): string | null {
  flushLog()
  const file = logFilePath()
  if (!options || !file) return null
  try {
    mkdirSync(options.dir, { recursive: true })
    closeSync(openSync(file, 'a'))
    return file
  } catch {
    return null
  }
}

/**
 * The last `n` lines of the log, oldest first, already clean: each is taken
 * through the redactions again as it is read, so a key saved after its line
 * was written is out of it too. Empty before `initLog` or with no file.
 */
export function lastLogLines(n: number): string[] {
  flushLog()
  const o = options
  if (!o) return []
  const texts = LOG_FILES.map((name) => {
    try {
      return readFileSync(join(o.dir, name), 'utf8')
    } catch {
      return ''
    }
  })
  let redact: LogRedaction
  try {
    redact = redaction(o)
  } catch {
    return []
  }
  return lastLines(texts, n).map((line) => redactText(line, redact))
}

/* ------------------------------------------------------------ the sources */

type Write = (level: LogLevel, source: LogSource, message: string) => void

const CAPTURED = Symbol.for('forge.log.captured')

/**
 * Every console.error and console.warn of main lands in the log too, and still
 * reaches the terminal exactly as before (the original is called with the same
 * arguments, after the line is queued). Wrapped once: a second call changes
 * nothing.
 */
export function captureConsole(target: Pick<Console, 'error' | 'warn'>, write: Write = writeLog): void {
  const marked = target as unknown as Record<symbol, boolean>
  if (marked[CAPTURED]) return
  marked[CAPTURED] = true
  for (const level of ['error', 'warn'] as const) {
    const original = target[level]
    target[level] = function (this: unknown, ...args: unknown[]): void {
      try {
        const text = format(...args)
        write(level, sourceOfConsoleLine(text), text)
      } catch {
        // The log's trouble is never the caller's.
      }
      original.apply(this ?? target, args)
    }
  }
}

/** A thrown thing's message: an Error's, a string itself, else its String. */
export function thrownMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') return (err as { message: string }).message
  try {
    return String(err)
  } catch {
    return 'something that cannot be written'
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (event: any, ...args: any[]) => unknown

/**
 * One handler, wrapped: a throw or a rejection writes the channel's name and
 * the message, then goes on to the page exactly as it was (the same value
 * thrown again, a sync throw still sync); an answer passes through untouched.
 */
export function wrapHandler(channel: string, listener: Handler, write: Write = writeLog): Handler {
  const failed = (err: unknown): void => {
    try {
      write('error', 'ipc', `${channel} failed: ${thrownMessage(err)}`)
    } catch {
      // Never the page's trouble.
    }
  }
  return function (this: unknown, event: unknown, ...args: unknown[]): unknown {
    let result: unknown
    try {
      result = listener.call(this, event, ...args)
    } catch (err) {
      failed(err)
      throw err
    }
    if (result !== null && (typeof result === 'object' || typeof result === 'function') && typeof (result as PromiseLike<unknown>).then === 'function') {
      return Promise.resolve(result as PromiseLike<unknown>).then(undefined, (err: unknown) => {
        failed(err)
        throw err
      })
    }
    return result
  }
}

/** What `logIpcFailures` needs of ipcMain: its `handle`. */
export interface HandleRegistry {
  handle(channel: string, listener: Handler): void
}

/**
 * Wrap `ipc.handle` once, so every handler registered through it from now on
 * logs its failures (`wrapHandler`). Called before `registerIpc`.
 */
export function logIpcFailures(ipc: HandleRegistry, write: Write = writeLog): void {
  const marked = ipc as unknown as Record<symbol, boolean>
  if (marked[CAPTURED]) return
  marked[CAPTURED] = true
  const original = ipc.handle.bind(ipc)
  ipc.handle = (channel: string, listener: Handler): void => original(channel, wrapHandler(channel, listener, write))
}

/**
 * The page's own errors and warnings, from the window's `console-message`
 * event (electron.d.ts, Electron 44: the listener's first argument is
 * `Event<WebContentsConsoleMessageEventParams>`, whose `level` is 'info',
 * 'warning', 'error' or 'debug' and `message` the text; the positional
 * level and message after it are deprecated). caughtError's lines
 * (src/shared/errorText.ts) arrive this way. Info and debug are not written.
 */
export function pageConsoleLine(details: { level?: unknown; message?: unknown }, write: Write = writeLog): void {
  const level = details?.level === 'error' ? 'error' : details?.level === 'warning' ? 'warn' : null
  if (!level) return
  write(level, 'page', typeof details.message === 'string' ? details.message : String(details.message))
}

/** An uncaught exception's or unhandled rejection's line. */
export function fatalMessage(err: unknown, origin: string): string {
  const what = origin === 'unhandledRejection' ? 'unhandled rejection' : 'uncaught exception'
  const text = err instanceof Error ? (err.stack ?? err.message) : thrownMessage(err)
  return `${what}: ${text}`
}
