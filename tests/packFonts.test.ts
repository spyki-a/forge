import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { PACK_FONTS, PACK_FONT_EXTENSIONS, packFontProblems } from '@shared/assets/packFonts'
import { APP_FONT_FILES, SYSTEM_FONT_FAMILIES, fontFamilyFromFilename, isRestrictedFontFile } from '@shared/assets/catalog'
import { FONT_EXT } from '@shared/media'
import { CAPTION_STYLES } from '@shared/captions/style'
import { LOOK_FAMILIES } from '@shared/captions/looks'
import { CLEAN_GRAPHIC_STYLE, GRAPHIC_STYLES } from '@shared/graphics/style'
import { PAPER_LOOKS } from '@shared/render/paper'
import { fontLicenceWords } from './fontNames'

/*
 * THE LIBRARY PACK'S FONT RULES (docs/BETA.md R6): a pack carries only the
 * faces on PACK_FONTS (src/shared/assets/packFonts.ts), each with its licence
 * text beside it, directly in fonts/; scripts/build-pack.mjs refuses to write
 * any other, and scripts/stage-library.mjs builds the library's tree that
 * way. Every check is by membership: the list may grow by a correctly
 * licensed face without breaking any of them.
 */

const run = promisify(execFile)
const ROOT = resolve(__dirname, '..')
const LICENCES = join(ROOT, 'scripts', 'library-pack', 'licences')
const LIBRARY_FONTS = join(ROOT, 'assets', 'fonts')
const listed = new Set(PACK_FONTS.map((f) => f.file))
const families = new Set(PACK_FONTS.map((f) => fontFamilyFromFilename(f.file)))

/** Files in a development checkout's assets/fonts whose own name tables say they may not be shipped (read 2026-12-08). */
const NOT_SHIPPABLE = [
  'Arial Bold.ttf', 'Arial Black.ttf', 'Impact.ttf', 'Georgia Bold.ttf', 'Courier New Bold.ttf', 'Verdana Bold.ttf',
  'Tahoma Bold.ttf', 'Trebuchet MS Bold Italic.ttf', 'Comic Sans MS Bold.ttf', 'Copperplate.ttc', 'Futura.ttc',
  'Dunker_PERSONAL_USE_ONLY.otf', 'FirstEncounter_PERSONAL_USE_ONLY.otf', 'Mooligat Demo.otf', 'Faster Break.otf',
  'Blade Knight Regular.otf', 'Blade Knight Italic.otf', 'Impact Label SWL.ttf', 'Impact Label SWL Reversed.ttf',
  'Anak Cakep.otf', 'Matcha Mint.ttf', 'Taste Bread.otf', 'ERFNeot-Black.ttf', 'Snasm Lt.otf', 'Super Bouncer.ttf'
]

let tmp = ''
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'forge-packfonts-'))
})
afterAll(async () => {
  await rm(tmp, { recursive: true, force: true })
})

describe('the pack’s font list', () => {
  it('knows the same font extensions as the app (it may not import FONT_EXT)', () => {
    expect([...PACK_FONT_EXTENSIONS].sort()).toEqual([...FONT_EXT].sort())
  })

  it('holds no system or proprietary family, no file that names its own restriction, and none of the faces whose licences forbid shipping', () => {
    for (const font of PACK_FONTS) {
      expect(SYSTEM_FONT_FAMILIES.has(fontFamilyFromFilename(font.file)), font.file).toBe(false)
      expect(isRestrictedFontFile(font.file), font.file).toBe(false)
    }
    for (const name of NOT_SHIPPABLE) expect(listed.has(name), name).toBe(false)
  })

  it('holds the app’s own faces, so the one folder libass is handed with a pack installed has them too', () => {
    for (const name of APP_FONT_FILES) expect(listed.has(name), name).toBe(true)
  })

  it('every family a preset, a look, a graphics style or a paper look names is on the list or a system face', () => {
    const named = new Set<string>([
      ...CAPTION_STYLES.map((s) => s.fontFamily),
      ...LOOK_FAMILIES,
      CLEAN_GRAPHIC_STYLE.font,
      ...GRAPHIC_STYLES.map((g) => g.font),
      ...PAPER_LOOKS.flatMap((p) => [p.masthead, p.headline, p.body, ...p.headlineFaces])
    ])
    const missing = [...named].filter((family) => !families.has(family) && !SYSTEM_FONT_FAMILIES.has(family))
    expect(missing).toEqual([])
    // The faces the presets lean on, by name, so an empty reading above cannot pass.
    for (const family of ['Anton', 'Bebas Neue', 'Paytone One', 'Montserrat']) expect(named.has(family), family).toBe(true)
  })

  it('has a committed licence text for every face, opening with a copyright line and holding its licence', () => {
    for (const font of PACK_FONTS) {
      const path = join(LICENCES, font.licenceFile)
      expect(existsSync(path), `${font.licenceFile} for ${font.file}`).toBe(true)
      const text = readFileSync(path, 'utf8')
      expect(text.split('\n')[0], font.licenceFile).toMatch(/^Copyright/)
      if (font.licence === 'OFL-1.1') {
        expect(font.licenceFile, font.file).toMatch(/^OFL-/)
        expect(text, font.licenceFile).toContain('SIL OPEN FONT LICENSE Version 1.1')
      } else {
        expect(font.licenceFile, font.file).toMatch(/^Apache-/)
        expect(text, font.licenceFile).toContain('Version 2.0, January 2004')
      }
    }
  })

  it('the app’s own faces’ licence texts are the ones committed beside them in assets/fonts', () => {
    for (const name of APP_FONT_FILES) {
      const font = PACK_FONTS.find((f) => f.file === name)!
      expect(readFileSync(join(LICENCES, font.licenceFile), 'utf8')).toBe(readFileSync(join(LIBRARY_FONTS, font.licenceFile), 'utf8'))
    }
  })

  it('where a face’s file is here, its own name table says the licence the list says, and the text opens with its own copyright line', () => {
    let read = 0
    for (const font of PACK_FONTS) {
      const path = join(LIBRARY_FONTS, font.file)
      if (!existsSync(path)) continue
      read++
      const words = fontLicenceWords(readFileSync(path))
      expect(words.licence, font.file).toContain(font.licence === 'OFL-1.1' ? 'Open Font License' : 'Apache License')
      expect(readFileSync(join(LICENCES, font.licenceFile), 'utf8').split('\n')[0], font.file).toBe(words.copyright.replace(/\s*[\r\n]+\s*/g, ' ').trim())
    }
    // The two Noto faces are in git, so at least they are read on a CI runner.
    expect(read).toBeGreaterThanOrEqual(APP_FONT_FILES.length)
  })

  it('where the library is here, every face whose own name table names no free licence is left off the list', () => {
    if (!existsSync(LIBRARY_FONTS)) return
    const offList = readdirSync(LIBRARY_FONTS).filter((n) => PACK_FONT_EXTENSIONS.includes(n.split('.').pop()!.toLowerCase()) && !listed.has(n))
    for (const name of offList) {
      const words = fontLicenceWords(readFileSync(join(LIBRARY_FONTS, name)))
      expect(/Open Font License|Apache License/.test(words.licence), `${name} is freely licensed but not on the list`).toBe(false)
    }
  })
})

describe('packFontProblems', () => {
  const anton = ['fonts/Anton-Regular.ttf', 'fonts/OFL-Anton.txt']

  it('accepts listed faces with their licences, and a pack with no fonts at all', () => {
    expect(packFontProblems([...anton, 'fonts/PermanentMarker-Regular.ttf', 'fonts/Apache-PermanentMarker.txt', 'color/svg/1F600.svg'])).toEqual([])
    expect(packFontProblems(['stickers/index.json', 'stickers/a.colour.mp4'])).toEqual([])
  })

  it('refuses a face not on the list', () => {
    const problems = packFontProblems([...anton, 'fonts/Arial Bold.ttf'])
    expect(problems.some((p) => p.startsWith('fonts/Arial Bold.ttf:'))).toBe(true)
    expect(packFontProblems(['fonts/Faster Break.OTF']).length).toBe(1)
  })

  it('refuses a listed face without its licence text beside it', () => {
    expect(packFontProblems(['fonts/Anton-Regular.ttf'])).toEqual([expect.stringContaining('OFL-Anton.txt')])
    expect(packFontProblems(['fonts/Anton-Regular.ttf', 'licences/OFL-Anton.txt']).length).toBe(1)
  })

  it('refuses a face anywhere but directly in fonts/', () => {
    expect(packFontProblems(['fonts/sub/Anton-Regular.ttf', 'fonts/sub/OFL-Anton.txt', 'fonts/OFL-Anton.txt'])).toEqual([expect.stringContaining('directly in fonts/')])
    expect(packFontProblems(['titles/Anton-Regular.ttf', 'fonts/OFL-Anton.txt'])).toEqual([expect.stringContaining('directly in fonts/')])
  })
})

describe('scripts/build-pack.mjs refuses a pack that breaks the font rules', () => {
  async function source(name: string, files: string[]): Promise<string> {
    const dir = join(tmp, name)
    for (const file of files) {
      await mkdir(join(dir, ...file.split('/').slice(0, -1)), { recursive: true })
      await writeFile(join(dir, ...file.split('/')), 'BYTES')
    }
    return dir
  }
  async function build(dir: string): Promise<{ code: number; stderr: string; wrote: boolean }> {
    const out = join(tmp, `${basename(dir)}.tar.gz`)
    try {
      await run(process.execPath, ['scripts/build-pack.mjs', dir, out], { cwd: ROOT })
      return { code: 0, stderr: '', wrote: existsSync(out) }
    } catch (e) {
      const err = e as { code: number; stderr: string }
      return { code: err.code, stderr: err.stderr, wrote: existsSync(out) }
    }
  }

  it('a face not on the list: refused, nothing written', async () => {
    const r = await build(await source('unlisted', ['fonts/Anton-Regular.ttf', 'fonts/OFL-Anton.txt', 'fonts/Arial Bold.ttf']))
    expect(r.code).not.toBe(0)
    expect(r.wrote).toBe(false)
    expect(r.stderr).toContain('fonts/Arial Bold.ttf')
  })

  it('a listed face without its licence: refused, nothing written', async () => {
    const r = await build(await source('unlicensed', ['fonts/Anton-Regular.ttf']))
    expect(r.code).not.toBe(0)
    expect(r.wrote).toBe(false)
    expect(r.stderr).toContain('OFL-Anton.txt')
  })

  it('a face in a subfolder: refused, nothing written', async () => {
    const r = await build(await source('nested', ['fonts/extra/Anton-Regular.ttf', 'fonts/extra/OFL-Anton.txt']))
    expect(r.code).not.toBe(0)
    expect(r.wrote).toBe(false)
    expect(r.stderr).toContain('directly in fonts/')
  })

  it('the same faces done right, and a pack with no fonts, are built', async () => {
    expect((await build(await source('right', ['fonts/Anton-Regular.ttf', 'fonts/OFL-Anton.txt', 'sfxx/pop.wav']))).wrote).toBe(true)
    expect((await build(await source('stickers', ['stickers/index.json']))).wrote).toBe(true)
  })
})

describe('scripts/stage-library.mjs builds the library’s tree by the rules', () => {
  it('takes only the listed faces with their licences, leaves sfxx/cinematic out, copies the rest, and build-pack accepts it', async () => {
    const assets = join(tmp, 'assets')
    const put = async (rel: string): Promise<void> => {
      await mkdir(join(assets, ...rel.split('/').slice(0, -1)), { recursive: true })
      await writeFile(join(assets, ...rel.split('/')), 'BYTES')
    }
    for (const font of PACK_FONTS) await put(`fonts/${font.file}`)
    for (const name of ['Arial Bold.ttf', 'Faster Break.otf', 'Dunker_PERSONAL_USE_ONLY.otf', 'Futura.ttc']) await put(`fonts/${name}`)
    for (const rel of ['color/svg/1F600.svg', 'transitions/wipe.jpg', 'titles/a.svg', 'props_3d/p.glb', 'sfxx/pop.wav', 'sfxx/cinematic/riser.mp3', 'sfxx/cinematic/CREDITS.md', 'color/.DS_Store']) await put(rel)
    const out = join(tmp, 'staged')
    await run(process.execPath, ['scripts/stage-library.mjs', assets, out], { cwd: ROOT })

    const fonts = await readdir(join(out, 'fonts'))
    const fontFiles = fonts.filter((n) => PACK_FONT_EXTENSIONS.includes(n.split('.').pop()!.toLowerCase()))
    for (const name of fontFiles) expect(listed.has(name), `${name} staged but not listed`).toBe(true)
    for (const font of PACK_FONTS) {
      expect(fonts, font.file).toContain(font.file)
      expect(fonts, font.licenceFile).toContain(font.licenceFile)
      expect(readFileSync(join(out, 'fonts', font.licenceFile), 'utf8')).toBe(readFileSync(join(LICENCES, font.licenceFile), 'utf8'))
    }
    for (const name of ['Arial Bold.ttf', 'Faster Break.otf', 'Dunker_PERSONAL_USE_ONLY.otf', 'Futura.ttc']) expect(fonts, name).not.toContain(name)
    expect(existsSync(join(out, 'sfxx', 'cinematic')), 'sfxx/cinematic is left out').toBe(false)
    for (const rel of ['color/svg/1F600.svg', 'transitions/wipe.jpg', 'titles/a.svg', 'props_3d/p.glb', 'sfxx/pop.wav']) expect(existsSync(join(out, ...rel.split('/'))), rel).toBe(true)
    expect(existsSync(join(out, 'color', '.DS_Store'))).toBe(false)

    const archive = join(tmp, 'staged.tar.gz')
    await run(process.execPath, ['scripts/build-pack.mjs', out, archive], { cwd: ROOT })
    expect(existsSync(archive)).toBe(true)

    // Staged again over its own folder: emptied and rebuilt, not refused.
    await run(process.execPath, ['scripts/stage-library.mjs', assets, out], { cwd: ROOT })
    expect(existsSync(join(out, 'fonts', 'Anton-Regular.ttf'))).toBe(true)
  })

  it('refuses a listed face missing from the source, and an output folder it did not stage', async () => {
    const assets = join(tmp, 'assets-short')
    await mkdir(join(assets, 'fonts'), { recursive: true })
    await writeFile(join(assets, 'fonts', 'Anton-Regular.ttf'), 'BYTES')
    await expect(run(process.execPath, ['scripts/stage-library.mjs', assets, join(tmp, 'staged-short')], { cwd: ROOT })).rejects.toMatchObject({
      stderr: expect.stringContaining('BebasNeue-Regular.ttf')
    })
    const foreign = join(tmp, 'someone-elses')
    await mkdir(foreign, { recursive: true })
    await writeFile(join(foreign, 'keep.txt'), 'mine')
    await expect(run(process.execPath, ['scripts/stage-library.mjs', join(tmp, 'assets'), foreign], { cwd: ROOT })).rejects.toBeTruthy()
    expect(readFileSync(join(foreign, 'keep.txt'), 'utf8')).toBe('mine')
  })
})
