import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'

/*
 * The fonts folder libass is handed (src/main/libassFonts.ts, docs/BETA.md R6),
 * rung by rung: FORGE_FONTS_DIR; the app's own folder when FORGE_ASSETS_DIR is
 * set; the library pack's fonts folder when its receipt says it is installed
 * and the folder is there; else the app's own folder.
 *
 * The electron stand-in has no `app.getAppPath`, which `fontsDir()` reads in
 * development, so one is given here for the app's own folder.
 */

const saved = {
  userData: process.env.FORGE_TEST_USERDATA,
  fonts: process.env.FORGE_FONTS_DIR,
  assets: process.env.FORGE_ASSETS_DIR
}
const stand = app as unknown as { getAppPath?: () => string }
const savedGetAppPath = stand.getAppPath

let root = ''
let appDir = ''
let n = 0
let libassFontsDir: typeof import('../src/main/libassFonts').libassFontsDir

/**
 * A fresh userData, with the library's receipt and/or its fonts folder as
 * asked. The stand-in answers getPath('userData') as
 * `<FORGE_TEST_USERDATA>/userData`, so that is the folder returned.
 */
async function userData(opts: { receipt?: boolean; folder?: boolean | 'file' | 'empty' }): Promise<string> {
  const base = join(root, `case-${n++}`)
  const dir = join(base, 'userData')
  await mkdir(join(dir, 'assets', '.packs'), { recursive: true })
  if (opts.receipt) {
    await writeFile(
      join(dir, 'assets', '.packs', 'library.json'),
      JSON.stringify({ id: 'library', version: 1, installedAt: '2026-12-08T00:00:00.000Z', files: 1 })
    )
  }
  if (opts.folder === 'file') {
    await mkdir(join(dir, 'assets', 'library'), { recursive: true })
    await writeFile(join(dir, 'assets', 'library', 'fonts'), 'not a folder')
  } else if (opts.folder === 'empty') {
    await mkdir(join(dir, 'assets', 'library', 'fonts'), { recursive: true })
    await writeFile(join(dir, 'assets', 'library', 'fonts', 'OFL-Anton.txt'), 'a licence, no face')
  } else if (opts.folder) {
    await mkdir(join(dir, 'assets', 'library', 'fonts'), { recursive: true })
    await writeFile(join(dir, 'assets', 'library', 'fonts', 'Anton-Regular.ttf'), 'FONT')
  }
  process.env.FORGE_TEST_USERDATA = base
  return dir
}

const packFonts = (dir: string): string => join(dir, 'assets', 'library', 'fonts')
const appFonts = (): string => join(appDir, 'assets', 'fonts')

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'forge-libassfonts-'))
  appDir = join(root, 'app')
  stand.getAppPath = () => appDir
  ;({ libassFontsDir } = await import('../src/main/libassFonts'))
})

afterEach(() => {
  delete process.env.FORGE_FONTS_DIR
  delete process.env.FORGE_ASSETS_DIR
})

afterAll(async () => {
  for (const [key, value] of [
    ['FORGE_TEST_USERDATA', saved.userData],
    ['FORGE_FONTS_DIR', saved.fonts],
    ['FORGE_ASSETS_DIR', saved.assets]
  ] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (savedGetAppPath) stand.getAppPath = savedGetAppPath
  else delete stand.getAppPath
  await rm(root, { recursive: true, force: true })
})

describe('the fonts folder libass is handed', () => {
  it('FORGE_FONTS_DIR first, even with the library pack installed', async () => {
    await userData({ receipt: true, folder: true })
    // Alone: with FORGE_ASSETS_DIR also set, rung 2's fontsDir() would read
    // FORGE_FONTS_DIR itself and hide a missing rung 1.
    process.env.FORGE_FONTS_DIR = join(root, 'override')
    expect(await libassFontsDir()).toBe(join(root, 'override'))
  })

  it('the app’s own folder when FORGE_ASSETS_DIR is set, even with the library pack installed', async () => {
    await userData({ receipt: true, folder: true })
    process.env.FORGE_ASSETS_DIR = join(root, 'assets-override')
    expect(await libassFontsDir()).toBe(appFonts())
  })

  it('the library pack’s fonts folder when its receipt says it is installed and the folder is there', async () => {
    const dir = await userData({ receipt: true, folder: true })
    expect(await libassFontsDir()).toBe(packFonts(dir))
  })

  it('the app’s own folder when the receipt is there but the folder is not, or is a file', async () => {
    await userData({ receipt: true })
    expect(await libassFontsDir()).toBe(appFonts())
    await userData({ receipt: true, folder: 'file' })
    expect(await libassFontsDir()).toBe(appFonts())
  })

  it('the app’s own folder when the pack’s folder holds no face at its top (a damaged pack)', async () => {
    await userData({ receipt: true, folder: 'empty' })
    expect(await libassFontsDir()).toBe(appFonts())
  })

  it('the app’s own folder when the folder is there but no receipt says the pack is installed', async () => {
    await userData({ folder: true })
    expect(await libassFontsDir()).toBe(appFonts())
  })

  it('the app’s own folder with no pack at all', async () => {
    await userData({})
    expect(await libassFontsDir()).toBe(appFonts())
  })
})

