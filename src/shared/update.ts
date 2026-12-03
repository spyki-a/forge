/**
 * The update notice (docs/BETA.md, the owner's decisions of 2026-12-01, item
 * 7): for the beta, a notice that a newer version is out, with a Download
 * button that opens the release's own page in the browser. No silent
 * self-update: the app downloads nothing and installs nothing.
 *
 * Pure: main's half is src/main/update.ts (the one request, when it runs),
 * the bar is components/UpdateBar.tsx and the row is SettingsPanel.tsx's
 * UpdatesSection.
 *
 * The rules this file keeps:
 * - Main asks one fixed address (RELEASES_ADDRESS), GitHub's public list of
 *   this project's releases, with no key and nothing about the person or the
 *   app's version: the comparison is made here, on this machine.
 * - "Newer" is a version comparison (`compareVersions`), never a date or the
 *   list's order: pre-releases count, because the beta's builds are
 *   pre-releases.
 * - The Download button opens only an https address under the project's own
 *   releases (`safeReleasePage`): an answer naming anything else gets no
 *   button.
 */

/** GitHub's public list of the project's releases: the newest first, drafts hidden from anyone without a key. */
export const RELEASES_ADDRESS = 'https://api.github.com/repos/spyki-a/forge/releases?per_page=20'
/** Where a release's own page must be. */
export const RELEASE_PAGE_PREFIX = 'https://github.com/spyki-a/forge/releases/'
/** The only thing the request says about who asks: GitHub refuses a request with no User-Agent. */
export const UPDATE_USER_AGENT = '3dit'
/** How long main waits for the list. */
export const UPDATE_TIMEOUT_MS = 10_000
/** How long after the window is ready the launch check runs (a packaged app only, with the switch on). */
export const UPDATE_LAUNCH_DELAY_MS = 15_000
/** The most of the answer main reads: twenty releases with their notes are far less. */
export const UPDATE_ANSWER_MAX_BYTES = 2 * 1024 * 1024
/** A version is never longer than this (a stranger's string is capped before it is read). */
export const VERSION_MAX = 64

/** The page's calls, each main's (src/main/update.ts), and the one main sends. */
export const UPDATE_CHANNELS = {
  /** The app's version and the switch. */
  state: 'update:state',
  /** The switch, on or off. */
  notice: 'update:notice',
  /** "Check now": the one request. */
  check: 'update:check',
  /** The bar's Later: main remembers the version it offered. */
  later: 'update:later',
  /** Main to the page: a newer version, found by the launch check. */
  available: 'update:available'
} as const

/* -------------------------------------------------------------- the words */

/** The Settings row's heading. */
export const UPDATE_ROW_TITLE = 'Updates'
/** Before the app's own version: "Version 1.0.0". */
export const UPDATE_VERSION = 'Version'
export const UPDATE_SWITCH = 'Tell me when a new version is out'
export const UPDATE_CHECK_NOW = 'Check now'
export const UPDATE_NEWEST = 'You have the newest version.'
/** After the app's name and the version: "3dit 0.1.0-beta.2 is out." */
export const UPDATE_IS_OUT = 'is out.'
export const UPDATE_DOWNLOAD = 'Download'
export const UPDATE_LATER = 'Later'
/** A check that failed for a reason with no sentence of its own (src/shared/errorText.ts lists it as one of the app's). */
export const UPDATE_NOT_CHECKED = 'Could not check for a new version. Try again later.'

/** The whole line, as the bar and the row put it together. */
export function updateLine(appName: string, version: string): string {
  return `${appName} ${version} ${UPDATE_IS_OUT}`
}

/* ----------------------------------------------------------- versions */

/** A version as numbers: MAJOR.MINOR.PATCH and the pre-release's parts ("beta", 2). */
export interface Version {
  major: number
  minor: number
  patch: number
  /** Empty for a release; [] sorts above any pre-release of the same numbers. */
  pre: (string | number)[]
}

/*
 * MAJOR.MINOR.PATCH with an optional "-" and dot-separated parts, no leading
 * zero on a number (the versioning rule every package manager reads). No
 * "+build" part: a tag with one is not a tag this project makes, and ignored.
 */
const VERSION_SHAPE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-((?:0|[1-9]\d{0,8}|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d{0,8}|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/

/** "0.1.0-beta.2" → its parts; anything else (a stranger's string included) → null. */
export function parseVersion(text: unknown): Version | null {
  if (typeof text !== 'string' || text.length > VERSION_MAX) return null
  const m = VERSION_SHAPE.exec(text)
  if (!m) return null
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] === undefined ? [] : m[4].split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
  }
}

/** A tag's version: "v" then a version ("v0.1.0-beta.2"); anything else → null. */
export function tagVersion(tag: unknown): string | null {
  if (typeof tag !== 'string' || !tag.startsWith('v')) return null
  const version = tag.slice(1)
  return parseVersion(version) ? version : null
}

/**
 * Which comes later: negative when `a` is older, positive when newer, 0 the
 * same. The numbers first; then a release above any pre-release of the same
 * numbers (0.1.0 over 0.1.0-beta.9); then the pre-release's parts in turn, a
 * number as a number (beta.10 over beta.9), a number below a word, and more
 * parts above fewer when the rest agree.
 */
export function compareVersions(a: Version, b: Version): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    if (a.pre.length === b.pre.length) return 0
    return a.pre.length === 0 ? 1 : -1
  }
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1
    if (typeof x === 'number') return -1
    if (typeof y === 'number') return 1
    return x < y ? -1 : 1
  }
  return 0
}

/** Is `candidate` newer than `current`? Either unreadable (the app's own version among them) → no. */
export function isNewer(candidate: unknown, current: unknown): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b) return false
  return compareVersions(a, b) > 0
}

/* ----------------------------------------------------------- releases */

/**
 * A release's page, if it is the project's own: the address the browser
 * will read (WHATWG's parse, so "../" and "%2e%2e" are already resolved)
 * begins RELEASE_PAGE_PREFIX + "tag/" and then a tag ("v" and a version),
 * so never a file under the releases; the prefix fixes https, github.com with no name or
 * password before it, and the project's releases; and that parsed form is
 * exactly what was written, so an address the browser would read otherwise
 * (a dot segment inside, a host in capitals) is not taken. Anything else →
 * null, and the bar has no Download button.
 */
export function safeReleasePage(address: unknown): string | null {
  if (typeof address !== 'string' || address.length > 512) return null
  let u: URL
  try {
    u = new URL(address)
  } catch {
    return null
  }
  // The browser goes where the parsed address says: hold THAT to the prefix, and only when it is what was written.
  if (u.href !== address) return null
  // A release's own page, "<prefix>tag/v<version>", and nothing else under the releases: never a file
  // to download (".../releases/download/..."), which the browser would fetch at once.
  const tagPage = `${RELEASE_PAGE_PREFIX}tag/`
  if (!u.href.startsWith(tagPage) || tagVersion(u.href.slice(tagPage.length)) === null) return null
  return u.href
}

/** A newer version found, with its page when the page is the project's own. */
export interface UpdateFound {
  version: string
  /** null: the answer named no page of the project's, so there is no Download button. */
  page: string | null
}

/**
 * The newest release in GitHub's answer: not a draft, its tag "v" and a
 * version. null when the answer has none; undefined when the answer is not a
 * list at all (an answer that could not be read, which the check reports as a
 * failure). Nothing in the answer but `draft`, `tag_name` and `html_url` is
 * read: an asset's address is never looked at.
 */
export function newestRelease(answer: unknown): UpdateFound | null | undefined {
  if (!Array.isArray(answer)) return undefined
  let best: { found: UpdateFound; version: Version } | null = null
  for (const item of answer.slice(0, 100)) {
    if (typeof item !== 'object' || item === null) continue
    const release = item as { draft?: unknown; tag_name?: unknown; html_url?: unknown }
    if (release.draft !== false) continue
    const version = tagVersion(release.tag_name)
    const parsed = version === null ? null : parseVersion(version)
    if (version === null || parsed === null) continue
    if (best && compareVersions(parsed, best.version) <= 0) continue
    // The page only when it is this very release's own: the page of its own tag.
    const page = safeReleasePage(release.html_url)
    best = { found: { version, page: page === `${RELEASE_PAGE_PREFIX}tag/v${version}` ? page : null }, version: parsed }
  }
  return best ? best.found : null
}

/**
 * What the launch check shows: the newest release when it is newer than this
 * app AND newer than the version the person said Later to. The app's own
 * version unreadable → nothing.
 */
export function noticeFor(found: UpdateFound | null | undefined, current: unknown, later: unknown): UpdateFound | null {
  if (!found) return null
  if (!isNewer(found.version, current)) return null
  if (parseVersion(later) && !isNewer(found.version, later)) return null
  return found
}

/** What "Check now" answers: a newer version with its page, or that this one is the newest. */
export type UpdateCheck = { kind: 'newer'; version: string; page: string | null } | { kind: 'newest' }

/** The app's version and the switch, as the Settings row shows them. */
export interface UpdateState {
  version: string
  notice: boolean
}

/**
 * A notice the page was handed (main's `update:available`, or a check's
 * answer), read as a stranger's: a version, and a page only when it is the
 * project's own. Anything else → null, and nothing is shown.
 */
export function readUpdateFound(raw: unknown): UpdateFound | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as { version?: unknown; page?: unknown }
  if (!parseVersion(r.version)) return null
  return { version: r.version as string, page: safeReleasePage(r.page) }
}
