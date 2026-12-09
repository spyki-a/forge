import {
  UPDATE_ANSWER_MAX_BYTES,
  UPDATE_FILE_ADDRESS,
  UPDATE_LAUNCH_DELAY_MS,
  UPDATE_NOT_CHECKED,
  UPDATE_TIMEOUT_MS,
  UPDATE_USER_AGENT,
  noticeFor,
  parseVersion,
  readUpdateFile,
  readUpdateFound,
  isNewer,
  type UpdateCheck,
  type UpdateFound
} from '@shared/update'
import { networkFailure } from './report'

/**
 * The update notice, main's half (src/shared/update.ts says what it is).
 *
 * - `checkForUpdate`: the one request, to UPDATE_FILE_ADDRESS (the owner's
 *   own update file on downloads.3dit.meme, never GitHub): GET, no key, no
 *   cookie, a generic User-Agent and nothing about the app's version or the
 *   person, no redirect followed, a time limit, at most
 *   UPDATE_ANSWER_MAX_BYTES of the answer read. Nothing else is fetched: not
 *   an installer, not the download page. A failure throws one of the app's
 *   own sentences (the channel wrapper writes it to the log); nothing of the
 *   answer (its status, its headers, its text) is ever in that sentence.
 * - `scheduleLaunchCheck`: in a packaged app, once, UPDATE_LAUNCH_DELAY_MS
 *   after the window is ready, only with the switch on. Its failure is one
 *   line in the log and nothing on screen; a newer version that is also newer
 *   than the one put off with Later is sent to the window.
 * - `laterUpdate`: the bar's Later. The page names no version: main puts off
 *   the one the launch check offered on the bar (Check now's result is not an
 *   offer: the row has no Later).
 *
 * Electron-free (its parts are handed in), so a test drives it.
 */

export interface UpdateDeps {
  /** The app's own version (app.getVersion()). */
  version: () => string
  /** The network: Node's fetch in the app, a stand-in in a test. */
  fetch: (url: string, init: RequestInit) => Promise<Response>
  timeoutMs?: number
}

/** The answer read no further than `max` bytes; past it, the answer is not read at all. */
async function answerText(response: Response, max: number): Promise<string | null> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) return null
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}

/** The update file, parsed, or a thrown sentence of the app's. */
async function updateFile(deps: UpdateDeps): Promise<unknown> {
  let response: Response
  try {
    response = await deps.fetch(UPDATE_FILE_ADDRESS, {
      method: 'GET',
      // JSON, and a User-Agent that says nothing about who asks or which version.
      headers: { accept: 'application/json', 'user-agent': UPDATE_USER_AGENT },
      // No redirect is followed: an answer that sends the check elsewhere is a failure.
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(deps.timeoutMs ?? UPDATE_TIMEOUT_MS)
    })
  } catch (err) {
    throw new Error(networkFailure(err, UPDATE_NOT_CHECKED))
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(UPDATE_NOT_CHECKED)
  }
  let text: string | null
  try {
    text = await answerText(response, UPDATE_ANSWER_MAX_BYTES)
  } catch (err) {
    throw new Error(networkFailure(err, UPDATE_NOT_CHECKED))
  }
  if (text === null) throw new Error(UPDATE_NOT_CHECKED)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(UPDATE_NOT_CHECKED)
  }
}

/** The version the update file names; throws a sentence of the app's when the file could not be had or read. */
async function newest(deps: UpdateDeps): Promise<UpdateFound> {
  const found = readUpdateFile(await updateFile(deps))
  if (found === undefined) throw new Error(UPDATE_NOT_CHECKED)
  return found
}

/**
 * "Check now" (and the launch check's request): newer than this app, or the
 * newest. The app's own version unreadable: nothing to compare with, so no
 * request is made and the check reports it could not check.
 */
export async function checkForUpdate(deps: UpdateDeps): Promise<UpdateCheck> {
  const current = String(deps.version())
  if (!parseVersion(current)) throw new Error(UPDATE_NOT_CHECKED)
  const found = await newest(deps)
  // Not an offer for Later: the row has no Later, and the bar's Later puts off only what the bar showed.
  if (isNewer(found.version, current)) {
    return { kind: 'newer', version: found.version, page: found.page }
  }
  return { kind: 'newest' }
}

/** The version the bar shows (set by the launch check only), which the bar's Later puts off. */
let offered: UpdateFound | null = null

/** For a test: forget the offer and let the launch check run again. */
export function forgetUpdate(): void {
  offered = null
  scheduled = false
}

/** The bar's Later: the offered version, for main's settings to keep; null when nothing was offered. */
export function laterUpdate(): string | null {
  return offered ? offered.version : null
}

export interface LaunchDeps extends UpdateDeps {
  /** app.isPackaged: never while the app is not packaged. */
  packaged: boolean
  /** The switch, as saved, read when the check runs. */
  notice: () => boolean
  /** The version put off with Later, as saved ('' for none). */
  later: () => string
  /** Hand the window the notice (webContents.send of UPDATE_CHANNELS.available). */
  show: (found: UpdateFound) => void
  /** One line in the log (writeLog 'warn' 'app'). */
  log: (message: string) => void
  setTimer?: (run: () => void, ms: number) => unknown
}

/** Whether the launch check has been set: once per run of the app, whatever windows come and go. */
let scheduled = false

/**
 * The launch check: in a packaged app only, once, UPDATE_LAUNCH_DELAY_MS
 * after the window is ready, only with the switch on (read when it runs, so
 * a switch turned off in the meantime holds). Never throws; a failure is one
 * line in the log. Returns whether the timer was set.
 */
export function scheduleLaunchCheck(deps: LaunchDeps): boolean {
  if (!deps.packaged || scheduled) return false
  scheduled = true
  const timer = deps.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  timer(() => void launchCheck(deps), UPDATE_LAUNCH_DELAY_MS)
  return true
}

/** The launch check itself: exported for its test. */
export async function launchCheck(deps: LaunchDeps): Promise<void> {
  try {
    if (!deps.notice()) return
    const current = String(deps.version())
    if (!parseVersion(current)) {
      deps.log('the update check did not run: the app has no version it can read')
      return
    }
    const shown = noticeFor(await newest(deps), current, deps.later())
    if (!shown) return
    offered = shown
    // Read again as the page will read it: a version, and a page only when it is the owner's own (else the fixed one).
    const found = readUpdateFound(shown)
    if (found) deps.show(found)
  } catch (err) {
    try {
      deps.log(`the update check failed: ${err instanceof Error ? err.message : String(err)}`)
    } catch {
      // The log never takes the app down.
    }
  }
}
