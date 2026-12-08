/**
 * The owner's sticker pick (docs/BETA.md, the decisions of 2026-12-01, item
 * 8: "some 2, 3 hundred" hand-picked stickers): an optional list that
 * narrows what scripts/build-stickers.mjs builds. No list means every clip
 * in the vault, as before; an empty list is refused rather than read as
 * "none" or "all".
 *
 * One `<category folder>/<vault file name>` per line, as the vault holds
 * them, e.g. `02_Telugu_Memes/Brahmi shock.mp4`. Blank lines and lines that
 * start with `#` are skipped; a backslash is read as a slash, so a list
 * written on Windows reads the same.
 *
 * IMPORTS NOTHING: build-stickers.mjs loads this one file through esbuild
 * from a data URL, as build-pack.mjs loads pack.ts.
 */

/** The names a pick list holds, or why it cannot be used. */
export function parsePickList(text: string): { names: Set<string> } | { error: string } {
  const names = new Set<string>()
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const name = line.split('\\').join('/')
    const parts = name.split('/')
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { error: `"${line}" is not <category folder>/<file name>` }
    }
    names.add(name)
  }
  if (names.size === 0) return { error: 'the pick list names no sticker' }
  return { names }
}

/** Whether one vault file is built: always with no list, else only when the list names it. */
export function isPicked(pick: Set<string> | null, category: string, file: string): boolean {
  return pick === null || pick.has(`${category}/${file}`)
}

/** The list's names that match no file in the vault: a typo would otherwise drop a sticker silently. */
export function unknownPicks(pick: Set<string>, available: Iterable<string>): string[] {
  const have = new Set(available)
  return [...pick].filter((name) => !have.has(name)).sort()
}
