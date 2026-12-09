import { APP_NAME } from './appName'
import { helperCan, type HelperStatusLike } from './sidecar/helperCan'

/**
 * The first-run setup card (src/renderer/src/components/SetupScreen.tsx,
 * docs/BETA.md's first-run setup screen, the owner's words of 2026-12-01:
 * "when installing the app for the first time user should see all the
 * downloading options python, beirfnt, whiper,graphics,llm API or skip for
 * later toglle").
 *
 * WHEN IT OPENS. At a window's start, once, when the window's own half of the
 * settings file has no `setupSeen` at SETUP_VERSION or above. Closing the card
 * in any way (Later, its X, Escape) writes it, so a person sees it once; a
 * failed read of the settings (the channel throwing) keeps it shut. A settings
 * file main could not parse is read as defaults (src/main/store.ts load()),
 * with no `setupSeen`, so that window shows the card once more: on purpose,
 * since whatever the person chose there is gone with the file. A number rather than a boolean:
 * a later build that adds a row raises SETUP_VERSION and shows it once more.
 * It is the window's key (like `speechModel`), written through `setSetting`:
 * no main field, no channel of its own. Reopened from Help > Set Up… and from
 * the line at the foot of Settings.
 *
 * WHAT IT IS. The rows Settings and the Library already draw, the same
 * components (one source of truth: SetupScreen.tsx holds no key field, no
 * bridge call and no console call of its own, tests/setupScreen.test.ts), in
 * the order of what each unlocks and what each needs: the AI helper, the
 * speech model, the asset library, the model connection, the subject finder.
 * Every download is still the person's own press. Opening the card asks only
 * statuses, and closing it cancels nothing.
 *
 * The words below are the card's own, each a named constant, each rowed in
 * the census (tests/fixtures/ui-census.json, home 'setup').
 */

/** The window's settings key: the SETUP_VERSION the card was last closed at. */
export const SETUP_SETTING = 'setupSeen'
/** Raise it when the card gains a row everyone should see once. */
export const SETUP_VERSION = 1

/**
 * Has this window's settings file seen the card? Only a finite number at
 * SETUP_VERSION or above says yes: a missing key, a string, `true` or a lower
 * number say no.
 */
export function setupSeen(settings: unknown): boolean {
  if (typeof settings !== 'object' || settings === null) return false
  const seen = (settings as Record<string, unknown>)[SETUP_SETTING]
  return typeof seen === 'number' && Number.isFinite(seen) && seen >= SETUP_VERSION
}

/* -------------------------------------------------------------- the words */

/** The card's title. */
export const SETUP_TITLE = `Set up ${APP_NAME}`
/** The X's label. */
export const SETUP_CLOSE = 'Close the setup list'
/** Under the title. */
export const SETUP_INTRO = 'All of this is optional, and nothing downloads until you press it. Help > Set Up… brings this list back.'
/** The speech model row's heading (the owner's "whisper"). */
export const SETUP_SPEECH_TITLE = 'Speech model'
/** What it unlocks. */
export const SETUP_SPEECH_UNLOCKS = 'For Transcribe, captions and Best clips from your own videos.'
/** Rows 2 and 5 before the AI helper can do their work. */
export const SETUP_AFTER_HELPER = 'Comes after the AI helper.'
/** Rows 2 and 5 on a computer the AI helper is not built for. */
export const SETUP_NOT_HERE = 'Not available on this computer.'
/** The subject finder row's heading (the owner's "beirfnt": BiRefNet). */
export const SETUP_SUBJECT_TITLE = 'Subject finder'
/** What it unlocks. */
export const SETUP_SUBJECT_UNLOCKS = 'Used by depth moves on photos. Getting it now shortens the wait at the first one.'
/** The subject finder on disk. */
export const SETUP_SUBJECT_PRESENT = 'On this computer.'
/** The subject finder's status ask failed (the helper did not answer): no size, so no press. Reopening asks again. */
export const SETUP_SUBJECT_NOT_CHECKED = 'Could not check for it just now. Close this list and open it again to try again.'
/**
 * Graphics need no row: said once, at the foot of the list. Not titles: the 50
 * title templates come with the asset library (its row above lists them;
 * docs/PRODUCT.md 4.4, 4.24; the owner, 2026-12-09).
 */
export const SETUP_BUILT_IN = 'Graphics and effects are built in: nothing to download.'
/** Over the foot's press: closing stops nothing. */
export const SETUP_KEEPS_GOING = 'Downloads keep going after you close this.'
/** The foot's press: closes the card, for good (it is reopened from Help or Settings). */
export const SETUP_LATER = 'Later'
/** Settings' foot line: the card again. */
export const SETUP_REOPEN = 'Show the setup list'

/**
 * Where a row that needs the AI helper stands: `ready` when the helper can
 * run `method`, `unavailable` on a computer it is not built for (an absent
 * pack whose offer is unsupported), else `after` (not installed, starting,
 * failed, or a helper without that method).
 */
export function helperDependency(status: HelperStatusLike | null | undefined, method: string): 'ready' | 'unavailable' | 'after' {
  if (helperCan(status, method)) return 'ready'
  if (status && status.state === 'absent' && status.offer.supported === false) return 'unavailable'
  return 'after'
}
