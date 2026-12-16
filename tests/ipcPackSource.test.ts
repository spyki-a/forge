import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * The install handler (src/main/ipc.ts, 'assets:installPack') takes the
 * pack it installs from the built-in list this build ships, by id, so the
 * url, checksum and size are visibly the built-in ones: the page hands over
 * an id and nothing else, and no fetched list can re-point an install
 * (2026-12-16, with the held packs). A held id is refused by installPack
 * itself (tests/assetPackFetch.test.ts).
 */

const ipc = readFileSync(join(__dirname, '..', 'src', 'main', 'ipc.ts'), 'utf8')

function handler(channel: string): string {
  const opens = [...ipc.matchAll(new RegExp(`ipcMain\\.handle\\('${channel}'`, 'g'))]
  expect(opens, channel).toHaveLength(1)
  const start = opens[0].index!
  const next = ipc.indexOf('ipcMain.handle(', start + 1)
  expect(next).toBeGreaterThan(start)
  return ipc.slice(start, next)
}

describe('the pack install handler', () => {
  it('finds the pack in BUILT_IN_MANIFEST by the id alone, never in a listing', () => {
    const body = handler('assets:installPack')
    expect([...body.matchAll(/BUILT_IN_MANIFEST\.packs\.find\(\(entry\) => entry\.id === id\)/g)]).toHaveLength(1)
    expect(body).not.toContain('listPacks(')
    // Its one argument is the id: a url or a pack object cannot be handed over.
    expect(body).toMatch(/^ipcMain\.handle\('assets:installPack', async \(_e, id: unknown\) => \{/)
    expect(body).toContain("if (typeof id !== 'string') throw")
    // What it installs is that pack, whole.
    expect(body).toContain('await installPack(pack, {')
  })

  it('BUILT_IN_MANIFEST is the shared list, imported', () => {
    expect(ipc).toContain("import { BUILT_IN_MANIFEST } from '@shared/assets/pack'")
  })
})
