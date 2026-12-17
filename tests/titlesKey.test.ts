import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DEFAULT_TEXT } from '@shared/timeline'

/*
 * Security review B4, from the side of a stranger's project: a clip id that
 * climbs out of the title cache. Each of the six title-cache writers in
 * main/titles.ts is called, through the real file system, with ids that
 * would land a picture outside the cache or remove a folder ending `.seq`
 * outside it; every target is a made-up name inside this test's own temp
 * folder, which stands in for the person's home. The electron stand-in
 * (tests/stubs/electron.ts) puts userData under FORGE_TEST_USERDATA.
 */

let root = ''
let cache = ''
const PIXELS = new Uint8Array([137, 80, 78, 71])
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#f00"/></svg>'

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-b4-'))
  process.env.FORGE_TEST_USERDATA = root
  cache = join(root, 'userData', 'titles')
  // A real title template in the library, so the writer would get as far as writing if the id let it.
  process.env.FORGE_ASSETS_DIR = join(root, 'library')
  mkdirSync(join(root, 'library', 'titles'), { recursive: true })
  writeFileSync(join(root, 'library', 'titles', 'title.svg'), SVG)
  // And the same picture outside the library: a stranger's project naming it must never draw it.
  writeFileSync(join(root, 'secret.svg'), SVG)
  writeFileSync(join(root, 'library', 'titles', 'notes.txt'), SVG)
})

afterAll(() => {
  delete process.env.FORGE_TEST_USERDATA
  delete process.env.FORGE_ASSETS_DIR
  rmSync(root, { recursive: true, force: true })
})

async function titles(): Promise<typeof import('../src/main/titles')> {
  return import('../src/main/titles')
}

/** Each writer, with the id it is given. */
function writers(t: typeof import('../src/main/titles')): [string, (id: string) => Promise<unknown>][] {
  return [
    ['renderTitle', (id) => t.renderTitle({ template: 'titles/title.svg', texts: [], clipId: id, width: 16, height: 16 })],
    ['renderText', (id) => t.renderText({ spec: { ...DEFAULT_TEXT, version: 1 }, clipId: id, width: 16, height: 16 })],
    ['writeTitleFrame', (id) => t.writeTitleFrame(id, 0, Buffer.from(PIXELS))],
    ['clearTitleFrames', (id) => t.clearTitleFrames(id)],
    ['writeTitleImage', (id) => t.writeTitleImage(id, Buffer.from(PIXELS))],
    ['renderSolid', (id) => t.renderSolid({ color: '#000000', opacity: 1, clipId: id, width: 16, height: 16 })]
  ]
}

describe('a clip id that climbs out of the title cache (B4)', () => {
  it('writes no picture outside the cache, from any of the six writers', async () => {
    const t = await titles()
    for (const [name, write] of writers(t)) {
      // Relative, so no user name is needed: userData/titles/../../planted lands in this temp folder.
      await expect(write(`../../planted-${name}`), name).rejects.toThrow()
      expect(existsSync(join(root, `planted-${name}.png`)), name).toBe(false)
      expect(existsSync(join(root, `planted-${name}.seq`)), name).toBe(false)
    }
  })

  it('removes no folder ending .seq outside the cache', async () => {
    const t = await titles()
    const victim = join(root, 'Wedding-export.seq')
    mkdirSync(victim, { recursive: true })
    writeFileSync(join(victim, 'keep.txt'), 'the person’s own')
    await expect(t.clearTitleFrames('../../Wedding-export')).rejects.toThrow()
    expect(existsSync(join(victim, 'keep.txt'))).toBe(true)
  })

  it('refuses an id that is not one file name, even where it would stay in the folder', async () => {
    const t = await titles()
    // A Windows file's second stream, a device name, a separator either way, nothing at all.
    for (const id of ['x:stream', 'CON', 'nul.export', 'a/b', 'a\\b', '', 'x'.repeat(4097)]) {
      expect(() => t.titleFile(id, '.png'), id).toThrow()
    }
  })

  it('writes an id of the app’s own shape, the export’s suffix included, as one file in the cache', async () => {
    const t = await titles()
    // An export's key since Round 2 (shared/render/exportId.ts), and beta.1's `-export` one.
    for (const id of ['e-0123456789ab-3', 'text-mo3x2k-abcde-export', 'auto-props.keyword-0-mo3x2k', 'graphic-mo3x2k-abcde']) {
      for (const [name, write] of writers(t)) {
        if (name === 'clearTitleFrames' || name === 'writeTitleFrame') continue
        const written = (await write(id)) as string
        expect(basename(written), name).toBe(`${id}.png`)
        expect(resolve(dirname(written)), name).toBe(resolve(cache))
        expect(existsSync(written), name).toBe(true)
      }
      const pattern = await t.writeTitleFrame(id, 3, Buffer.from(PIXELS))
      expect(basename(dirname(pattern))).toBe(`${id}.seq`)
      expect(resolve(dirname(dirname(pattern)))).toBe(resolve(cache))
      await t.clearTitleFrames(id)
      expect(existsSync(dirname(pattern))).toBe(false)
    }
  })

  it('names a long id’s file by its hash, inside the cache: a text clip cut twenty times still bakes', async () => {
    const t = await titles()
    // The store's razor adds `-b-<time>` to the right half's id at each cut (store.ts splitAtPlayhead).
    let id = 'text-mo3x2k-abcde'
    for (let i = 0; i < 20; i++) id = `${id}-b-${(1764000000000 + i).toString(36)}`
    expect(id.length).toBeGreaterThan(t.TITLE_NAME_MAX)
    for (const [name, write] of writers(t)) {
      if (name === 'clearTitleFrames' || name === 'writeTitleFrame') continue
      const written = (await write(`${id}-export`)) as string
      expect(basename(written), name).toMatch(/^h-[0-9a-f]{40}\.png$/)
      expect(resolve(dirname(written)), name).toBe(resolve(cache))
      expect(existsSync(written), name).toBe(true)
    }
    // An id up to the old limit keeps the name it always had, so a saved project's files are where they were.
    const kept = 'x'.repeat(t.TITLE_NAME_MAX)
    expect(basename(t.titleFile(kept, '.png'))).toBe(`${kept}.png`)
  })
})

describe('a title whose template is not a file of the library (B5)', () => {
  it('draws no picture from outside the library, and writes nothing', async () => {
    const t = await titles()
    for (const template of ['../secret.svg', '../../secret.svg', join(root, 'secret.svg'), 'titles/notes.txt', '', 'titles/../../secret.svg']) {
      const clipId = `title-${template.length}-probe`
      await expect(t.renderTitle({ template, texts: [], clipId, width: 16, height: 16 }), template).rejects.toThrow()
      await expect(t.readTitleSlots(template), template).rejects.toThrow()
      expect(existsSync(join(cache, `${clipId}.png`)), template).toBe(false)
    }
  })

  it('still draws a template of the library', async () => {
    const t = await titles()
    expect(basename(await t.renderTitle({ template: 'titles/title.svg', texts: [], clipId: 'title-library', width: 16, height: 16 }))).toBe('title-library.png')
    expect(await t.readTitleSlots('titles/title.svg')).toEqual([])
  })
})
