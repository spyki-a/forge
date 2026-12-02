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

/** The title of the dialog shown when the window's process is gone. */
export const CRASH_TITLE = 'The window closed unexpectedly'

/** Its body: what happened, what is kept, and what to do. */
export const CRASH_BODY =
  'Reopen the app. While a project has unsaved changes, the app keeps a copy of it every minute, ' +
  'and when it next opens it offers to bring that copy back. Changes from the last minute may be missing.'

/** The preload failed: the window cannot talk to the rest of the app. */
export const PRELOAD_TITLE = 'The app could not start'
export const PRELOAD_BODY = 'Part of the app failed to load. Quit and reopen it; if this happens again, reinstall the app.'

/** ffmpeg or ffprobe is missing from the install (the path goes to the log, never the dialog). */
export const BINARIES_TITLE = 'The app cannot start its video engine'
export const BINARIES_BODY = 'A part of the app that reads and writes video is missing. Reinstall the app.'
