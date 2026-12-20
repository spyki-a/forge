/**
 * What main's own dialogs say when the window dies or cannot start (docs/BETA.md
 * R2 item 5). Plain words only: no reason code, no exit code, no folder (a
 * path can hold the person's user name), and nothing untrue. Each detail goes
 * to the log (console.error) instead.
 *
 * The crash dialog used to say "Your project was not saved automatically" and
 * "use Cmd+S early next time". Both were wrong: while a project has unsaved
 * changes the window writes an autosave every minute (App.tsx's interval,
 * `AUTOSAVE_INTERVAL_MS`), and the next launch offers it back when it is newer
 * than the saved file (App.tsx's recovery bar); and Cmd+S is the Mac's key only.
 */

/** The title of the dialog shown when the window's process is gone (Round 8, item 19: it did not close, it stopped). */
export const CRASH_TITLE = 'The window stopped unexpectedly'

/** Its body when the window is opened again on OK: what happened, what is kept, and where it is offered. */
export const CRASH_RELOAD_BODY =
  'The window will open again when you press OK. While a project has unsaved changes, the app keeps a copy of it every minute, ' +
  'and the window offers to bring that copy back. Changes from the last minute may be missing.'

/** Its body when the window is not opened again (a second stop within a minute, or a window that is closing): what to do. */
export const CRASH_STAY_BODY =
  'Quit and reopen the app. While a project has unsaved changes, the app keeps a copy of it every minute, ' +
  'and when it next opens it offers to bring that copy back. Changes from the last minute may be missing.'

/** How soon after a reload a second stop is not reloaded again: a page that dies at once would loop. */
export const CRASH_RELOAD_GRACE_MS = 60_000

export type CrashAction = 'reload' | 'stay'

/**
 * After the window's process is gone: open the page again, or leave it.
 * 'stay' for a clean exit (the window is closing, or the app quitting) and
 * for a stop less than a minute after the last reload; 'reload' otherwise.
 */
export function afterCrash(lastReloadAt: number | null, now: number, reason: string): CrashAction {
  if (reason === 'clean-exit') return 'stay'
  if (lastReloadAt !== null && now - lastReloadAt < CRASH_RELOAD_GRACE_MS) return 'stay'
  return 'reload'
}

/** The crash dialog's words for what happens after it. */
export function crashWords(action: CrashAction): { title: string; body: string } {
  return { title: CRASH_TITLE, body: action === 'reload' ? CRASH_RELOAD_BODY : CRASH_STAY_BODY }
}

/** The preload failed: the window cannot talk to the rest of the app. */
export const PRELOAD_TITLE = 'The app could not start'
export const PRELOAD_BODY = 'Part of the app failed to load. Quit and reopen it; if this happens again, reinstall the app.'

/** ffmpeg or ffprobe is missing from the install (the path goes to the log, never the dialog). */
export const BINARIES_TITLE = 'The app cannot start its video engine'
export const BINARIES_BODY = 'A part of the app that reads and writes video is missing. Reinstall the app.'
