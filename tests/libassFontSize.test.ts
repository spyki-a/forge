import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fontWeightClass, libassSizeFactor } from '@shared/captions/fontMetrics'
import { buildAss, REFERENCE_HEIGHT } from '@shared/captions/ass'
import { lookStyles } from '@shared/captions/looks'
import { DEFAULT_CAPTION_STYLE, resolveStyle } from '@shared/captions/style'
import { fontFamilyFromFilename } from '@shared/assets/catalog'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Segment, Word } from '@shared/transcript'
import { libassFontScale, prepareCaptions } from '../src/main/captions'

/*
 * LIBASS DRAWS A FACE AT THE SIZE THE PREVIEW DOES (fine-tuning Round 5,
 * item 3). libass sizes a face by its OS/2 win line height, the canvas by its
 * em, so the Fontsize main writes is multiplied by each face's own
 * (usWinAscent + usWinDescent) / unitsPerEm, read from the font file libass
 * will use. The render check is tests/integration/libassSize.int.test.ts.
 *
 * Every expected factor here is computed from the tables this file reads
 * itself (`tablesOf`), never copied from the function under test. The two
 * committed Noto faces run everywhere; the library's files only where the
 * library is (this Mac; not on CI, which has only the app's own faces).
 */

const FONTS = resolve(__dirname, '../assets/fonts')
const DEVANAGARI = join(FONTS, 'NotoSansDevanagari-Regular.ttf')
const TELUGU = join(FONTS, 'NotoSansTelugu-Regular.ttf')

/** The test's own reader: head.unitsPerEm, OS/2 usWinAscent + usWinDescent, hhea ascender - descender, OS/2 weight. */
function tablesOf(bytes: Uint8Array): { upm: number; win: number; hhea: number; weight: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const at = String.fromCharCode(...bytes.slice(0, 4)) === 'ttcf' ? view.getUint32(12) : 0
  const count = view.getUint16(at + 4)
  const offsets: Record<string, number> = {}
  for (let i = 0; i < count; i++) {
    const rec = at + 12 + i * 16
    offsets[String.fromCharCode(...bytes.slice(rec, rec + 4))] = view.getUint32(rec + 8)
  }
  return {
    upm: view.getUint16(offsets.head + 18),
    win: view.getUint16(offsets['OS/2'] + 74) + view.getUint16(offsets['OS/2'] + 76),
    hhea: view.getInt16(offsets.hhea + 4) - view.getInt16(offsets.hhea + 6),
    weight: view.getUint16(offsets['OS/2'] + 4)
  }
}

/**
 * A made-up font: an sfnt with head, OS/2 and hhea only, enough for the
 * reader. `collection` wraps it in a 'ttcf' header whose first face is it.
 */
function madeUpFont(o: { upm: number; winAscent: number; winDescent: number; ascender: number; descender: number; weight?: number; collection?: boolean }): Uint8Array {
  const tables: [string, Uint8Array][] = []
  const head = new Uint8Array(54)
  new DataView(head.buffer).setUint16(18, o.upm)
  tables.push(['head', head])
  const os2 = new Uint8Array(96)
  const os2v = new DataView(os2.buffer)
  os2v.setUint16(4, o.weight ?? 400)
  os2v.setUint16(74, o.winAscent)
  os2v.setUint16(76, o.winDescent)
  tables.push(['OS/2', os2])
  const hhea = new Uint8Array(36)
  const hv = new DataView(hhea.buffer)
  hv.setInt16(4, o.ascender)
  hv.setInt16(6, o.descender)
  tables.push(['hhea', hhea])

  const base = o.collection ? 16 : 0
  const dirSize = 12 + tables.length * 16
  const total = base + dirSize + tables.reduce((s, [, t]) => s + t.length, 0)
  const out = new Uint8Array(total)
  const v = new DataView(out.buffer)
  if (o.collection) {
    out.set([0x74, 0x74, 0x63, 0x66], 0) // 'ttcf'
    v.setUint32(4, 0x00010000)
    v.setUint32(8, 1)
    v.setUint32(12, base)
  }
  v.setUint32(base, 0x00010000)
  v.setUint16(base + 4, tables.length)
  let data = base + dirSize
  tables.forEach(([name, bytes], i) => {
    const rec = base + 12 + i * 16
    out.set([...name].map((c) => c.charCodeAt(0)), rec)
    v.setUint32(rec + 8, data)
    v.setUint32(rec + 12, bytes.length)
    out.set(bytes, data)
    data += bytes.length
  })
  return out
}

describe('libassSizeFactor: the win line height over the em, from the file', () => {
  it('the two committed Noto faces: (usWinAscent + usWinDescent) / unitsPerEm as their tables hold it', () => {
    for (const file of [DEVANAGARI, TELUGU]) {
      const bytes = readFileSync(file)
      const t = tablesOf(bytes)
      expect(t.win, 'a face whose win sum is not its hhea height, so the two rules differ').not.toBe(t.hhea)
      expect(libassSizeFactor(bytes)).toBeCloseTo(t.win / t.upm, 10)
    }
    // Far apart, so a reader of the wrong table cannot pass by chance.
    expect(libassSizeFactor(readFileSync(DEVANAGARI))).toBeGreaterThan(1.8)
  })

  it('a face whose win sum is 0 is read by hhea, as libass does', () => {
    const font = madeUpFont({ upm: 1000, winAscent: 0, winDescent: 0, ascender: 900, descender: -300 })
    expect(libassSizeFactor(font)).toBeCloseTo(1.2, 10)
    // And with a win sum it is the win sum, not hhea.
    expect(libassSizeFactor(madeUpFont({ upm: 1000, winAscent: 1100, winDescent: 400, ascender: 900, descender: -300 }))).toBeCloseTo(1.5, 10)
  })

  it("a collection ('ttcf') is read by its first face", () => {
    const font = madeUpFont({ upm: 2048, winAscent: 2000, winDescent: 1072, ascender: 1800, descender: -400, collection: true })
    expect(libassSizeFactor(font)).toBeCloseTo(3072 / 2048, 10)
  })

  it('garbage, an empty buffer and a font with no metrics give 1, the file as it was', () => {
    expect(libassSizeFactor(new Uint8Array(0))).toBe(1)
    expect(libassSizeFactor(new TextEncoder().encode('this is not a font file at all, only words'))).toBe(1)
    expect(libassSizeFactor(new Uint8Array(4096).fill(0xff))).toBe(1)
    expect(libassSizeFactor(madeUpFont({ upm: 0, winAscent: 1000, winDescent: 200, ascender: 900, descender: -300 }))).toBe(1)
    expect(libassSizeFactor(madeUpFont({ upm: 1000, winAscent: 0, winDescent: 0, ascender: 0, descender: 0 }))).toBe(1)
    // Tables that read, behind a header that is no sfnt's: FreeType would not open it, so libass draws another face.
    const notSfnt = madeUpFont({ upm: 1000, winAscent: 1500, winDescent: 500, ascender: 900, descender: -300 })
    notSfnt.set([0x61, 0x62, 0x63, 0x64], 0)
    expect(libassSizeFactor(notSfnt)).toBe(1)
    // A collection header pointing past the end.
    const broken = madeUpFont({ upm: 1000, winAscent: 1000, winDescent: 300, ascender: 900, descender: -300, collection: true })
    new DataView(broken.buffer).setUint32(12, 1 << 20)
    expect(libassSizeFactor(broken)).toBe(1)
  })

  it('clamped to [0.25, 4] on both sides', () => {
    expect(libassSizeFactor(madeUpFont({ upm: 1000, winAscent: 100, winDescent: 50, ascender: 90, descender: -10 }))).toBe(0.25)
    expect(libassSizeFactor(madeUpFont({ upm: 1000, winAscent: 4000, winDescent: 1000, ascender: 900, descender: -300 }))).toBe(4)
    // Inside the band, a ratio under 1 is kept (a face libass draws LARGER than the em).
    expect(libassSizeFactor(madeUpFont({ upm: 1000, winAscent: 700, winDescent: 200, ascender: 700, descender: -200 }))).toBeCloseTo(0.9, 10)
  })

  it('fontWeightClass reads OS/2 usWeightClass', () => {
    expect(fontWeightClass(madeUpFont({ upm: 1000, winAscent: 1, winDescent: 1, ascender: 1, descender: 0, weight: 700 }))).toBe(700)
    expect(fontWeightClass(readFileSync(DEVANAGARI))).toBe(tablesOf(readFileSync(DEVANAGARI)).weight)
    expect(fontWeightClass(new Uint8Array(0))).toBeNull()
  })
})

/** The library's top-level font files by catalogue family, where the library is present. */
function libraryByFamily(): Map<string, string[]> | null {
  const names = existsSync(FONTS) ? readdirSync(FONTS).filter((n) => /\.(ttf|otf|ttc)$/i.test(n)) : []
  // One the app does not carry itself: its own faces are in every checkout.
  if (!names.some((n) => /^BebasNeue-Regular\.ttf$/i.test(n))) return null
  const by = new Map<string, string[]>()
  for (const n of names) {
    const fam = fontFamilyFromFilename(n)
    by.set(fam, [...(by.get(fam) ?? []), n])
  }
  return by
}

describe('over the local library (skipped without it: CI has only the app’s own faces)', () => {
  const library = libraryByFamily()
  const libraryIt = library ? it : it.skip
  if (!library) console.log('libassFontSize: no asset library in assets/fonts here (CI, a fresh checkout): the library checks are skipped')

  /*
   * A family with several files takes the one nearest the style's weight
   * (main's `libassFontScale`). Every family of the library whose files
   * agree is safe whichever file libass picks; "Arial" (Arial Black.ttf and
   * Arial Bold.ttf, one family by the catalogue's file-name rule) is the one
   * that does not, and libass draws "Arial" from Arial Bold.ttf at either
   * weight (measured 2026-12-18 by its fontselect line), which is the file
   * nearest both 400 and 700.
   */
  libraryIt('every file of one family gives the same factor within 1%, Arial apart', () => {
    const split: string[] = []
    for (const [family, files] of library!) {
      const factors = files.map((f) => libassSizeFactor(readFileSync(join(FONTS, f))))
      if (Math.max(...factors) / Math.min(...factors) > 1.01) split.push(family)
    }
    expect(split.every((f) => f === 'Arial'), `families whose files disagree: ${split.join(', ')}`).toBe(true)
  })

  libraryIt('Pop, Bold centre and Paytone One get their own factors from the library (Anton 1.733, Bebas Neue 1.3, Paytone One 1.63)', async () => {
    const styles = ['Anton', 'Bebas Neue', 'Paytone One'].map((fontFamily) => ({ ...DEFAULT_CAPTION_STYLE, fontFamily }))
    const scale = await libassFontScale(FONTS, styles)
    for (const [family, file] of [['Anton', 'Anton-Regular.ttf'], ['Bebas Neue', 'BebasNeue-Regular.ttf'], ['Paytone One', 'PaytoneOne-Regular.ttf']]) {
      const t = tablesOf(readFileSync(join(FONTS, file)))
      expect(scale(family, false), family).toBeCloseTo(t.win / t.upm, 10)
    }
  })

  libraryIt('"Arial" is read from Arial Bold.ttf, the file libass draws it from', async () => {
    const t = tablesOf(readFileSync(join(FONTS, 'Arial Bold.ttf')))
    for (const bold of [false, true]) {
      const scale = await libassFontScale(FONTS, [{ ...DEFAULT_CAPTION_STYLE, fontFamily: 'Arial', bold }])
      expect(scale('Arial', bold)).toBeCloseTo(t.win / t.upm, 10)
    }
  })
})

const WORDS: Word[] = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((text, i) => ({
  index: i, text, startMs: i * 400, endMs: i * 400 + 350, confidence: 1
}))
const SEGMENTS: Segment[] = [{ id: 's0', text: WORDS.map((w) => w.text).join(' '), startMs: 0, endMs: 2750, wordStart: 0, wordEnd: 6 }]

describe('buildAss with a fontScale changes the Fontsize of the Style it names and nothing else', () => {
  const opts = { width: 1080, height: 1920, style: DEFAULT_CAPTION_STYLE }

  it('one look: only the third field of the Default Style line changes', () => {
    const plain = buildAss(SEGMENTS, WORDS, opts)
    const asked: [string, boolean][] = []
    const scaled = buildAss(SEGMENTS, WORDS, { ...opts, fontScale: (family, bold) => (asked.push([family, bold]), 1.7334) })
    expect(asked).toEqual([['Anton', false]])
    const a = plain.split('\n')
    const b = scaled.split('\n')
    expect(b.length).toBe(a.length)
    const differing = a.map((line, i) => [line, b[i]] as const).filter(([x, y]) => x !== y)
    expect(differing).toHaveLength(1)
    const [before, after] = differing[0].map((l) => l.split(','))
    expect(before[0]).toBe('Style: Default')
    const scale = 1920 / REFERENCE_HEIGHT
    expect(before[2]).toBe(String(Math.round(DEFAULT_CAPTION_STYLE.fontSize * scale)))
    expect(after[2]).toBe(String(Math.round(DEFAULT_CAPTION_STYLE.fontSize * scale * 1.7334)))
    expect(after.filter((_, i) => i !== 2)).toEqual(before.filter((_, i) => i !== 2))
  })

  it('looks in turn: each Style line by its own family', () => {
    const looks = lookStyles(DEFAULT_CAPTION_STYLE, 'smart3')
    const factors: Record<string, number> = { [looks[0].fontFamily]: 1.5, [looks[1].fontFamily]: 2, [looks[2].fontFamily]: 0.5 }
    const plain = buildAss(SEGMENTS, WORDS, { ...opts, looks })
    const scaled = buildAss(SEGMENTS, WORDS, { ...opts, looks, fontScale: (family) => factors[family] })
    const styleLines = (s: string): string[][] => s.split('\n').filter((l) => l.startsWith('Style: ')).map((l) => l.split(','))
    const scale = 1920 / REFERENCE_HEIGHT
    expect(styleLines(scaled).map((f) => f[2])).toEqual(looks.map((l) => String(Math.round(l.fontSize * scale * factors[l.fontFamily]))))
    expect(styleLines(scaled).map((f) => f.filter((_, i) => i !== 2))).toEqual(styleLines(plain).map((f) => f.filter((_, i) => i !== 2)))
    expect(scaled.split('\n').filter((l) => !l.startsWith('Style: '))).toEqual(plain.split('\n').filter((l) => !l.startsWith('Style: ')))
  })

  it('without one, and with a factor that is not a positive number, the Fontsize is today’s', () => {
    const plain = buildAss(SEGMENTS, WORDS, opts)
    const scale = 1920 / REFERENCE_HEIGHT
    const sizeOf = (s: string): string => s.split('\n').find((l) => l.startsWith('Style: Default'))!.split(',')[2]
    expect(sizeOf(plain)).toBe(String(Math.round(DEFAULT_CAPTION_STYLE.fontSize * scale)))
    for (const bad of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(buildAss(SEGMENTS, WORDS, { ...opts, fontScale: () => bad })).toBe(plain)
    }
  })
})

describe('main: prepareCaptions reads each face’s factor from the fonts folder libass is handed', () => {
  let dir = ''
  const saved = { fonts: process.env.FORGE_FONTS_DIR, userData: process.env.FORGE_TEST_USERDATA }
  const SIZE = { width: 540, height: 960 }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forge-libass-size-'))
    await mkdir(join(dir, 'fonts', 'nested'), { recursive: true })
    await mkdir(join(dir, 'userData'), { recursive: true })
    await copyFile(DEVANAGARI, join(dir, 'fonts', 'NotoSansDevanagari-Regular.ttf'))
    // A family libass does not find by its catalogue name (LIBASS_UNFOUND), with a file here all the same.
    await writeFile(join(dir, 'fonts', 'Montserrat-ExtraBold.ttf'), madeUpFont({ upm: 1000, winAscent: 1400, winDescent: 600, ascender: 900, descender: -300, weight: 800 }))
    // A family with two weights.
    await writeFile(join(dir, 'fonts', 'Madeup-Regular.ttf'), madeUpFont({ upm: 1000, winAscent: 1000, winDescent: 200, ascender: 900, descender: -300, weight: 400 }))
    await writeFile(join(dir, 'fonts', 'Madeup-Bold.ttf'), madeUpFont({ upm: 1000, winAscent: 1200, winDescent: 300, ascender: 900, descender: -300, weight: 700 }))
    // A face only in a subfolder: libass does not walk the folder.
    await writeFile(join(dir, 'fonts', 'nested', 'Deep-Regular.ttf'), madeUpFont({ upm: 1000, winAscent: 1500, winDescent: 500, ascender: 900, descender: -300 }))
    // A web font: not read.
    await writeFile(join(dir, 'fonts', 'Webby-Regular.woff'), madeUpFont({ upm: 1000, winAscent: 1500, winDescent: 500, ascender: 900, descender: -300 }))
    process.env.FORGE_FONTS_DIR = join(dir, 'fonts')
    process.env.FORGE_TEST_USERDATA = dir
  })

  afterAll(async () => {
    for (const [key, value] of [['FORGE_FONTS_DIR', saved.fonts], ['FORGE_TEST_USERDATA', saved.userData]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  function project(fontFamily: string): Project {
    const asset: MediaAsset = {
      id: 'v', path: '/media/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 90,
      width: SIZE.width, height: SIZE.height, fps: 30, hasVideo: true, hasAudio: true, size: 0
    }
    const clip: Clip = {
      id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
    }
    return {
      ...emptyProject(),
      settings: { width: SIZE.width, height: SIZE.height, fps: 30, sampleRate: 48000 },
      tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
      assets: [asset],
      clips: [clip],
      transcripts: { v: { assetId: 'v', language: 'en', model: 'made-up', durationMs: 3000, words: WORDS, segments: SEGMENTS } },
      captions: { enabled: true, styleId: 'pop', overrides: { fontFamily } }
    }
  }

  async function fontsizeFor(fontFamily: string): Promise<{ size: number; expected1: number }> {
    const prepared = await prepareCaptions(project(fontFamily), SIZE)
    if (!prepared) throw new Error('nothing prepared')
    const ass = await readFile(prepared.subtitlesPath, 'utf8')
    await prepared.cleanup()
    const line = ass.split('\n').find((l) => l.startsWith('Style: Default'))!.split(',')
    expect(line[1]).toBe(fontFamily)
    const style = resolveStyle('pop', { fontFamily })
    return { size: Number(line[2]), expected1: Math.round(style.fontSize * (SIZE.height / REFERENCE_HEIGHT)) }
  }

  it('a family whose file is at the top of the folder gets that file’s factor', async () => {
    const t = tablesOf(readFileSync(DEVANAGARI))
    const { size, expected1 } = await fontsizeFor('Noto Sans Devanagari')
    const style = resolveStyle('pop', { fontFamily: 'Noto Sans Devanagari' })
    expect(size).toBe(Math.round(style.fontSize * (SIZE.height / REFERENCE_HEIGHT) * (t.win / t.upm)))
    expect(size).toBeGreaterThan(expected1 * 1.8)
  })

  it('a family with no file there, one only in a subfolder, a web font, and a family libass does not find: 1', async () => {
    for (const family of ['Anton', 'Deep', 'Webby', 'Montserrat']) {
      const { size, expected1 } = await fontsizeFor(family)
      expect(size, family).toBe(expected1)
    }
  })

  it('a family with several files takes the one nearest the style’s weight', async () => {
    const regular = await libassFontScale(join(dir, 'fonts'), [{ ...DEFAULT_CAPTION_STYLE, fontFamily: 'Madeup', bold: false }])
    const bold = await libassFontScale(join(dir, 'fonts'), [{ ...DEFAULT_CAPTION_STYLE, fontFamily: 'Madeup', bold: true }])
    expect(regular('Madeup', false)).toBeCloseTo(1.2, 10)
    expect(bold('Madeup', true)).toBeCloseTo(1.5, 10)
    // Case is ignored, as libass and the catalogue ignore it: the file named for 'Madeup' answers a style naming 'MADEUP'.
    const shouted = await libassFontScale(join(dir, 'fonts'), [{ ...DEFAULT_CAPTION_STYLE, fontFamily: 'MADEUP', bold: true }])
    expect(shouted('MADEUP', true)).toBeCloseTo(1.5, 10)
  })

  it('no folder, or a folder that is not there: 1', async () => {
    expect((await libassFontScale(undefined, [DEFAULT_CAPTION_STYLE]))('Anton', false)).toBe(1)
    expect((await libassFontScale(join(dir, 'not-here'), [{ ...DEFAULT_CAPTION_STYLE, fontFamily: 'Noto Sans Devanagari' }]))('Noto Sans Devanagari', false)).toBe(1)
  })
})
