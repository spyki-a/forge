/**
 * The one notice an import gives for the files it could not take in (POLISH.md
 * Round 6 item 3). A drop of 150 iPhone photos on Windows used to put up 150
 * notices, each closed by its own X; now it is one, naming the first three.
 *
 * `reason` is already plain: each caller passes main's failure through
 * `plainError` on its own notify line, where tests/renderer/plainErrors.test.ts
 * can see it. Pure, and the renderer has no node:path: a name is the path's
 * last part on either separator.
 */

export interface ImportFailure {
  path: string
  reason: string
}

const SHOWN = 3

/** The file's own name: the last part of its path, on either separator. */
function nameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** "a", "a and b", "a, b and c", "a, b, c and 9 more". */
function namesText(names: string[]): string {
  if (names.length <= SHOWN) {
    if (names.length === 1) return names[0]
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  }
  return `${names.slice(0, SHOWN).join(', ')} and ${names.length - SHOWN} more`
}

/** The notice for an import's failures, or null when every file came in. */
export function importFailedText(failed: readonly ImportFailure[]): string | null {
  if (failed.length === 0) return null
  if (failed.length === 1) return `${nameOf(failed[0].path)}: ${failed[0].reason}`
  const names = namesText(failed.map((f) => nameOf(f.path)))
  const same = failed.every((f) => f.reason === failed[0].reason)
  return `${failed.length} files could not be imported: ${names}. ${same ? failed[0].reason : 'Import one of them on its own to see why.'}`
}
