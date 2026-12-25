import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/*
 * Which messages leave by themselves (Notices.tsx: tone 'info', after eight
 * seconds) and which stay until their X (the default, 'error'). An answer to
 * the press just made is read where it was pressed, and may go. A message that
 * a job the person was waiting for failed, or kept less than was asked, comes
 * when nobody may be looking, and one that says where a file is may be the only
 * word of it: those stay. Twenty-three calls of that kind were 'info' when the
 * messages began to leave (N20), the recording kept at a path among them.
 */

const root = resolve(__dirname, '../..')
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'harness' ? [] : walk(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
const parsed = (dir: string): { at: string; file: ts.SourceFile }[] =>
  walk(resolve(root, dir)).map((path) => ({
    at: relative(root, path).split(sep).join('/'),
    file: ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  }))
const every = (node: ts.Node): ts.Node[] => {
  const out: ts.Node[] = [node]
  ts.forEachChild(node, (child) => void out.push(...every(child)))
  return out
}

const renderer = parsed('src/renderer/src')
/** The sentences kept in a constant, by its name. */
const CONSTANTS = new Map(
  [...renderer, ...parsed('src/shared')].flatMap(({ file }) =>
    every(file)
      .filter((n): n is ts.VariableDeclaration => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined && (ts.isStringLiteralLike(n.initializer) || ts.isTemplateExpression(n.initializer)))
      .map((n) => [n.name.getText(), n.initializer!.getText().slice(1, -1)] as const)
  )
)
/** Every call of notify: where, its first argument with the constants in it read, and its tone as written ('' when left out). */
const CALLS = renderer.flatMap(({ at, file }) =>
  every(file)
    .filter((n): n is ts.CallExpression => ts.isCallExpression(n) && (ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : n.expression.getText()) === 'notify')
    .map((n) => ({
      at: at.replace('src/renderer/src/', ''),
      said: (n.arguments[0]?.getText() ?? '').replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, (name) => CONSTANTS.get(name) ?? name),
      tone: n.arguments[1]?.getText() ?? ''
    }))
)

describe('a message that says something failed, or where a file is', () => {
  it.each([
    ['a recording kept, another project open', 'recorder.ts', 'The take is kept at ${path}', 1],
    ['a download that ended under another project', 'store.ts', 'It is saved at ${result.path}', 1],
    ['Whisper’s words, not kept', 'store.ts', 'The speech model finished, but another link’s words are in the tile now', 1],
    ['a clip that came without its words', 'store.ts', 'That clip landed without its words', 1],
    ['a folder whose files were not added', 'store.ts', 'text', 1],
    ['a song whose beats could not be read', 'store.ts', 'reelBeatsLine(get().helperStatus)', 2],
    ['a song with no beats', 'store.ts', 'No beats found in that track', 2],
    ['a reel with no room for it', 'store.ts', 'Every video track has clips under the song', 2],
    ['the words a reel was to be cut on', 'store.ts', 'Could not read the words, so the reel is cut on the beats alone.', 1],
    ['a reel’s depth', 'store.ts', 'Depth could not be baked, so the photos keep the ordinary move.', 1],
    ['a build dropped because the edit changed', 'store.ts', 'while the music was being analysed — build it again', 2],
    ['graphics found for a clip that has gone', 'store.ts', 'while its graphics were being found — nothing was placed', 1],
    ['a split whose clip changed', 'store.ts', 'landing.why', 1],
    ['framing dropped by a new reading of the file', 'store.ts', 'no longer matched a shot once the file was analysed again', 1],
    ['a subject found for another project', 'store.ts', 'was found after another project was opened', 1],
    ['an opened project whose depth layers are on the other computer', 'App.tsx', 'text', 1],
    ['a card an export could not draw', 'components/ExportStrip.tsx', 'A card could not be redrawn, so its last picture is used.', 1],
    ['a graphic an export drew flat', 'components/ExportStrip.tsx', 'A graphic was ${note}', 1],
    ['captions an export burns in plain', 'components/ExportStrip.tsx', 'message', 1]
  ])('stays: %s', (_what, at, words, count) => {
    // A name alone is the whole argument; words are a part of it.
    const found = CALLS.filter((call) => call.at === at && (/^[a-z.]+$/.test(words) ? call.said === words : call.said.includes(words)))
    expect(found.map((call) => call.tone)).toEqual(Array.from({ length: count }, () => ''))
  })

  it('and none that says so in its own words is sent to leave', () => {
    // The two shapes read above are found at all.
    expect(CALLS.length).toBeGreaterThan(200)
    expect(CALLS.filter((call) => call.tone === "'info'").length).toBeGreaterThan(100)
    const leaving = CALLS.filter((call) => call.tone.includes('info') && /could not|failed|(?:kept|saved) at \$/i.test(call.said))
    expect(leaving.map((call) => `${call.at}: ${call.said}`)).toEqual([
      // An answer to the press, on the spot, and never drawn while the sandwich gives its own reason.
      "store.ts: result.reason ?? 'Could not put that behind the subject'"
    ])
  })
})
