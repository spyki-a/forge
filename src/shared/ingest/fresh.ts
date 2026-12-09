/**
 * When the app's own copy of yt-dlp is old enough to fetch again, and the
 * words a link action's row shows while it does (the pure half; the
 * refreshing itself is src/main/ingest/fresh.ts).
 *
 * yt-dlp goes stale every few weeks: the sites it reads change on purpose,
 * and then every link fails for everyone until a newer yt-dlp is fetched.
 * Nothing fetches it in the background (every download in this app is the
 * person's click), so a link action the person pressed does it, at most once
 * a run of the app, when the copy is older than this.
 */

/** A managed copy fetched more than this many days ago is fetched again by the next link action. */
export const YTDLP_STALE_DAYS = 14

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The manifest's fetch time in milliseconds, or null when it cannot be
 * trusted: no manifest, not an object, no `fetchedAt` string, a date that does
 * not parse, or one in the future (a clock that was wrong when it was written).
 */
export function fetchedAtMs(manifest: unknown, nowMs: number): number | null {
  if (!manifest || typeof manifest !== 'object') return null
  const at = (manifest as { fetchedAt?: unknown }).fetchedAt
  if (typeof at !== 'string') return null
  const ms = Date.parse(at)
  if (!Number.isFinite(ms) || ms > nowMs) return null
  return ms
}

/**
 * Whether the managed copy described by `manifest` (binary.ts `ytDlpManifest`)
 * is stale at `nowMs`: fetched MORE than YTDLP_STALE_DAYS ago, or with a
 * manifest that cannot say when (`fetchedAtMs` null). Exactly fourteen days is
 * not stale yet.
 */
export function ytDlpIsStale(manifest: unknown, nowMs: number): boolean {
  const at = fetchedAtMs(manifest, nowMs)
  return at === null || nowMs - at > YTDLP_STALE_DAYS * DAY_MS
}

/**
 * yt-dlp failed because the network is away, as it says so. Measured with
 * yt-dlp 2026.08.19 on macOS (2026-12-09), each the last line of a
 * `--simulate` run that exited with an error:
 *
 *   a host that does not resolve, straight:
 *     "Unable to download webpage: HTTPSConnection(host='x.invalid', port=443):
 *      Failed to resolve 'x.invalid' ([Errno 8] nodename nor servname provided…)"
 *   the same host through a proxy that cannot reach it:
 *     "Unable to download webpage: HTTPSConnectionPool(host='x.invalid',
 *      port=443): Read timed out. (read timeout=20.0)"
 *   a proxy that refuses the connection:
 *     "Unable to download API page: ('Unable to connect to proxy',
 *      NewConnectionError(… Failed to establish a new connection: [Errno 1] …"
 *
 * Every phrase matched is urllib3's own, around the operating system's error,
 * so it is the same words on Windows. A newer yt-dlp would not help with any
 * of these, so they are never a reason to fetch one.
 */
const OFFLINE = /Failed to resolve|Failed to establish a new connection|Unable to connect to proxy|\btimed out\b/i

/**
 * Read on the line the failure is reported by, as `humanError` (args.ts)
 * chooses it: the last `ERROR:` line, else the last line. Never on the lines
 * before it: a retry or a warning that timed out on the way ("Got error: Read
 * timed out. Retrying fragment 3") says nothing about why the run failed, and
 * a site that changed, after one slow fragment, is exactly what a newer yt-dlp
 * is fetched for.
 */
export function looksOffline(stderr: readonly string[]): boolean {
  const lines = stderr.map((line) => line.trim()).filter(Boolean)
  const reported = lines.findLast((line) => /^ERROR:/i.test(line)) ?? lines.at(-1)
  return reported !== undefined && OFFLINE.test(reported)
}

/*
 * The row's words while a link action fetches yt-dlp again: lower case, in
 * the speed column, beside "checking the yt-dlp release" and "waiting for
 * yt-dlp to finish downloading".
 */

/** A stale copy: fetched again before the action runs. */
export const YTDLP_GETTING_NEWEST = 'getting the newest yt-dlp'
/** The action failed in yt-dlp itself: a newer one is fetched before it is tried again. */
export const YTDLP_FAILED_GETTING_NEWEST = 'yt-dlp failed, getting the newest yt-dlp'
/** The newer copy is a different version: the action runs once more with it. */
export const YTDLP_TRYING_AGAIN = 'trying again with the newest yt-dlp'
/** The transfer line of a fetch over a copy that is already there: "first time only" would not be true. */
export const YTDLP_DOWNLOADING_NEWEST = 'downloading the newest yt-dlp (~30MB)'
