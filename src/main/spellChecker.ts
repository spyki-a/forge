import type { Session } from 'electron'

/**
 * The spell checker: the Mac's own on a Mac, none on Windows.
 *
 * On Windows Electron fetches its dictionaries from a server of Google's
 * (electron.d.ts, `setSpellCheckerDictionaryDownloadURL`): a request nobody
 * pressed for, and one that is not on the list of what leaves this computer
 * (shared/whatLeaves.ts). On a Mac the system's checker is used and nothing is
 * fetched.
 *
 * Turning it off is not enough by itself: with `spellcheck: false` on the
 * window Electron still fetched the dictionaries (electron issue 22995, closed
 * as not planned). So their address is made this computer's too, on port 9,
 * where nothing answers and which Chromium refuses to ask. What that comes to
 * on Windows is scripts/spell-proof.cjs's to show, against the built app.
 */

/** Every window's `webPreferences.spellcheck`. */
export const SPELLCHECK = process.platform === 'darwin'

const NOWHERE = 'http://127.0.0.1:9/'

/** Before any window is made: the first one may already start the download. */
export function keepSpellCheckerHome(session: Pick<Session, 'setSpellCheckerEnabled' | 'setSpellCheckerDictionaryDownloadURL'>, platform: NodeJS.Platform = process.platform): void {
  if (platform === 'darwin') return
  session.setSpellCheckerDictionaryDownloadURL(NOWHERE)
  session.setSpellCheckerEnabled(false)
}
