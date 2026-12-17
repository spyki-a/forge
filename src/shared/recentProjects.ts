import { isLocalAbsolutePath } from './localPath'

/*
 * File > Open Recent's list (the polish audit's round 1, item 11): main's own,
 * kept in the settings as a main-only key (src/main/store.ts), so it is there
 * again at the next launch. Every entry is a local absolute path
 * (localPath.ts): a share or an address is never kept, from the page or from
 * the file. The list is never logged: it is the person's folders.
 */

/** The most projects the list keeps. */
export const RECENT_MAX = 10

/** A list read from the settings file: its local paths only, each once, the first RECENT_MAX. */
export function cleanRecent(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const kept: string[] = []
  for (const entry of raw) {
    if (!isLocalAbsolutePath(entry) || kept.includes(entry)) continue
    kept.push(entry)
    if (kept.length === RECENT_MAX) break
  }
  return kept
}

/** `path` first, once, the list capped. A path that is not local leaves the list as it was (the same array). */
export function addRecent(list: readonly string[], path: unknown): readonly string[] {
  if (!isLocalAbsolutePath(path)) return list
  return [path, ...list.filter((p) => p !== path)].slice(0, RECENT_MAX)
}

/**
 * The entries whose file is gone, checked without blocking (an unplugged
 * drive or a stale network mount can take a long time to answer), one at a
 * time: ten checks at once on a hung network volume could hold every one of
 * libuv's threads.
 */
export async function missingRecent(list: readonly string[], exists: (path: string) => Promise<boolean>): Promise<Set<string>> {
  const missing = new Set<string>()
  for (const path of list) {
    if (!(await exists(path).catch(() => false))) missing.add(path)
  }
  return missing
}
