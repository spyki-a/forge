/**
 * The update notice (docs/BETA.md, the owner's decisions of 2026-12-01, item
 * 7): for the beta, a notice that a newer version is out, with a Download
 * button that opens the download page on the owner's website in the browser.
 * No silent self-update: the app downloads nothing and installs nothing.
 *
 * Pure: main's half is src/main/update.ts (the one request, when it runs),
 * the bar is components/UpdateBar.tsx and the row is SettingsPanel.tsx's
 * UpdatesSection.
 *
 * The rules this file keeps:
 * - Main asks one fixed address (UPDATE_FILE_ADDRESS): one small file on the
 *   owner's own storage (Cloudflare, downloads.3dit.meme), nothing of
 *   GitHub's (the owner's decision of 2026-12-08: the repository goes
 *   private after the launch). The file is ONE JSON object,
 *   {"version":"0.1.0-beta.2","page":"https://3dit.meme/download"}, written
 *   by scripts/publish-downloads.mjs after a release's installers are up.
 *   No key, and nothing about the person or the app's version goes with the
 *   request: the comparison is made here, on this machine.
 * - Only "version" and "page" are read (`readUpdateFile`), each a string held
 *   to its cap before it is looked at; anything else in the object is
 *   ignored, and an answer of any other shape is a failed check. "version"
 *   is a version as `parseVersion` reads it, with no leading "v" (the tag
 *   form is not taken).
 * - "Newer" is a version comparison (`compareVersions`), never a date:
 *   pre-releases count, because the beta's builds are pre-releases. A file
 *   naming this app's own version or an older one is "the newest".
 * - The Download button opens only an https address on the owner's website,
 *   held to DOWNLOAD_PAGE_PREFIX (`safeDownloadPage`); a file with no page,
 *   or a page that fails the rule, gets the fixed DOWNLOAD_PAGE instead
 *   (`downloadPageFor`), so a newer version always has its button and the
 *   button only ever opens an address this file holds to the prefix.
 */

/** The owner's update file: one small JSON object, public, fetched with no key. */
export const UPDATE_FILE_ADDRESS = 'https://downloads.3dit.meme/latest.json'
/** Where a download page must be: the owner's website, https, the exact host, nothing before it. */
export const DOWNLOAD_PAGE_PREFIX = 'https://3dit.meme/'
/** The page Download opens when the file names none, or one that is not under the prefix. */
export const DOWNLOAD_PAGE = 'https://3dit.meme/download'
/** A page address is never longer than this (a stranger's string is capped before it is read). */
export const PAGE_MAX = 512
/** The only thing the request says about who asks: a generic name, never the app's version. */
export const UPDATE_USER_AGENT = '3dit'
/** How long main waits for the file. */
export const UPDATE_TIMEOUT_MS = 10_000
/** How long after the window is ready the launch check runs (a packaged app only, with the switch on). */
export const UPDATE_LAUNCH_DELAY_MS = 15_000
/**
 * The most of the answer main reads: the file is one object of two fields,
 * at most VERSION_MAX and PAGE_MAX characters, so well under 1 KiB; 4 KiB
 * leaves room for spacing and a field added later, and no more.
 */
export const UPDATE_ANSWER_MAX_BYTES = 4 * 1024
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
/** Check now's own words while the check runs (Round 8, item 20): held and greyed, it said nothing of why. */
export const UPDATE_CHECKING = 'Checking…'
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

/** A tag's version: "v" then a version ("v0.1.0-beta.2"); anything else → null. The release tag's check (scripts/release-tag.mjs); the update file takes the bare version only. */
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

/* ------------------------------------------------------- the update file */

/**
 * A download page, if it is the owner's own: the address the browser will
 * read (WHATWG's parse, so "../" and "%2e%2e" are already resolved) is
 * exactly what was written (a dot segment, a backslash, a host in capitals,
 * a line break: each read otherwise, so refused), begins DOWNLOAD_PAGE_PREFIX
 * (https, the exact host 3dit.meme: no name or password before it, no port,
 * no "3dit.meme.evil.example"), and goes on with "download" and, if any,
 * lowercase words under it ("download", "download/mac"): never another page
 * of the site; no dot, so never a file the browser would fetch at once; no
 * "%", so no encoded slash; no query and no fragment. The prefix alone (the
 * home page) is not a download page.
 * Anything else → null.
 */
export function safeDownloadPage(address: unknown): string | null {
  if (typeof address !== 'string' || address.length > PAGE_MAX) return null
  let u: URL
  try {
    u = new URL(address)
  } catch {
    return null
  }
  // The browser goes where the parsed address says: hold THAT to the prefix, and only when it is what was written.
  if (u.href !== address) return null
  if (!u.href.startsWith(DOWNLOAD_PAGE_PREFIX)) return null
  if (!/^download(?:\/[a-z0-9-]+)*$/.test(u.href.slice(DOWNLOAD_PAGE_PREFIX.length))) return null
  return u.href
}

/** The page Download opens: the file's own when it is the owner's (`safeDownloadPage`), else the fixed DOWNLOAD_PAGE. */
export function downloadPageFor(address: unknown): string {
  return safeDownloadPage(address) ?? DOWNLOAD_PAGE
}

/** A version that is out, with the page its Download opens (always one under DOWNLOAD_PAGE_PREFIX). */
export interface UpdateFound {
  version: string
  page: string
}

/**
 * The owner's update file, read as a stranger's: one JSON object whose
 * "version" is a version (`parseVersion`: a string, capped at VERSION_MAX
 * before it is matched; no leading "v") and whose "page", if any, is read
 * through `downloadPageFor` (capped at PAGE_MAX before it is parsed).
 * Nothing else in the object is read. undefined for anything that is not
 * that shape (an array, a string, a number, null, an object whose version
 * does not parse): a failed check.
 */
export function readUpdateFile(answer: unknown): UpdateFound | undefined {
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return undefined
  const file = answer as { version?: unknown; page?: unknown }
  if (!parseVersion(file.version)) return undefined
  return { version: file.version as string, page: downloadPageFor(file.page) }
}

/**
 * What the launch check shows: the version out when it is newer than this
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
export type UpdateCheck = { kind: 'newer'; version: string; page: string } | { kind: 'newest' }

/** The app's version and the switch, as the Settings row shows them. */
export interface UpdateState {
  version: string
  notice: boolean
}

/**
 * A notice the page was handed (main's `update:available`, or a check's
 * answer), read as a stranger's: a version, and its page only when it is
 * the owner's own (else the fixed DOWNLOAD_PAGE). No version → null, and
 * nothing is shown.
 */
export function readUpdateFound(raw: unknown): UpdateFound | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as { version?: unknown; page?: unknown }
  if (!parseVersion(r.version)) return null
  return { version: r.version as string, page: downloadPageFor(r.page) }
}
