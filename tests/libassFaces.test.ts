import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { APP_FONT_FILES, fontFamilyFromFilename } from '@shared/assets/catalog'
import { LIBASS_UNFOUND_FAMILIES, libassMissesFamily } from '@shared/captions/libassFaces'
import { LOOK_FAMILIES } from '@shared/captions/looks'
import { CAPTION_STYLES } from '@shared/captions/style'
import { captionRoute, captionsNeedBaking } from '@shared/graphics/fromTimeline'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Project } from '@shared/timeline'
import { fontFaceNames, libassFindsByName, libraryFamilies, type FaceNames } from './fontNames'

/*
 * The caption faces libass cannot find by their catalog name (docs/CLIPS.md
 * §16.131): the table in src/shared/captions/libassFaces.ts, recomputed here
 * from the font files themselves, and the route it gives a one-look track.
 *
 * The library is not in git (of its fonts only the app's own are: .gitignore), so
 * the table is judged against the files on THIS machine: on the owner's Mac
 * all 83 families, on a CI runner the app's own. The rule the reader
 * applies (tests/fontNames.ts `libassFindsByName`) is pinned below on
 * made-up files, so it is held on every machine, and was measured against
 * libass's own log (tests/integration/libassFaces.int.test.ts).
 */

const assetsRoot = resolve(__dirname, '../assets')

/** Each catalog family the library here lists, with the faces libass can see (tests/fontNames.ts `libraryFamilies`). */
function libraryHere(): Map<string, FaceNames[]> {
  return libraryFamilies(assetsRoot)
}

/* ---------------------------------------------- a made-up font file, for the rule */

const be16 = (n: number): number[] => [(n >> 8) & 255, n & 255]
const be32 = (n: number): number[] => [...be16(n >>> 16), ...be16(n & 0xffff)]

/** An sfnt with only a name table: `cff` makes it an 'OTTO' file; records are [platform, nameId, text]. */
function sfnt(cff: boolean, records: Array<[number, number, string]>): Uint8Array {
  const strings: number[] = []
  const recs: number[] = []
  for (const [platform, id, text] of records) {
    const bytes = platform === 1 ? [...text].map((c) => c.charCodeAt(0)) : [...text].flatMap((c) => be16(c.charCodeAt(0)))
    recs.push(...be16(platform), ...be16(platform === 1 ? 0 : 1), ...be16(platform === 1 ? 0 : 0x409), ...be16(id), ...be16(bytes.length), ...be16(strings.length))
    strings.push(...bytes)
  }
  const name = [...be16(0), ...be16(records.length), ...be16(6 + recs.length), ...recs, ...strings]
  const head = [...(cff ? [0x4f, 0x54, 0x54, 0x4f] : be32(0x00010000)), ...be16(1), 0, 0, 0, 0, 0, 0]
  const dir = [0x6e, 0x61, 0x6d, 0x65, 0, 0, 0, 0, ...be32(12 + 16), ...be32(name.length)]
  return Uint8Array.from([...head, ...dir, ...name])
}

describe('the name-table reader and the rule libass was measured to follow', () => {
  const ttf = fontFaceNames(sfnt(false, [[3, 1, 'Snasm Light'], [3, 4, 'Snasm Light Italic'], [3, 6, 'Snasm-LightItalic'], [3, 16, 'Snasm']]))
  const otf = fontFaceNames(sfnt(true, [[3, 1, 'Snasm Light'], [3, 4, 'Snasm Light Italic'], [3, 6, 'Snasm-LightItalic'], [3, 16, 'Snasm']]))
  const macOnly = fontFaceNames(sfnt(false, [[1, 1, 'Futura'], [1, 6, 'Futura-Medium']]))

  it('reads one face, its kind and its names', () => {
    expect(ttf).toHaveLength(1)
    expect(ttf[0].cff).toBe(false)
    expect(otf[0].cff).toBe(true)
    expect(ttf[0].family).toEqual(['Snasm Light'])
    expect(ttf[0].full).toEqual(['Snasm Light Italic'])
    expect(ttf[0].postscript).toEqual(['Snasm-LightItalic'])
    expect(macOnly[0].family).toEqual([])
    expect(macOnly[0].otherFamily).toEqual(['Futura'])
  })

  it('finds by the family name, in any case, and never by the typographic family (name id 16)', () => {
    expect(libassFindsByName(ttf, 'snasm light')).toBe(true)
    expect(libassFindsByName(otf, 'SNASM LIGHT')).toBe(true)
    expect(libassFindsByName(ttf, 'Snasm')).toBe(false)
    expect(libassFindsByName(otf, 'Snasm')).toBe(false)
  })

  it('finds a TrueType face by its full name but not its PostScript name; a CFF face the other way round', () => {
    expect(libassFindsByName(ttf, 'Snasm Light Italic')).toBe(true)
    expect(libassFindsByName(ttf, 'Snasm-LightItalic')).toBe(false)
    expect(libassFindsByName(otf, 'Snasm-LightItalic')).toBe(true)
    expect(libassFindsByName(otf, 'Snasm Light Italic')).toBe(false)
  })

  it('knows a face with no Windows family record by its Mac record’s family', () => {
    expect(libassFindsByName(macOnly, 'Futura')).toBe(true)
  })

  it('reads nothing from a file that is not a font', () => {
    expect(fontFaceNames(Uint8Array.from([1, 2, 3]))).toEqual([])
    expect(fontFaceNames(new TextEncoder().encode('not a font file at all'))).toEqual([])
  })
})

describe('the library as the catalog lists it and libass sees it (libraryFamilies)', () => {
  const anton = (): Uint8Array => sfnt(false, [[3, 1, 'Anton'], [3, 4, 'Anton Regular'], [3, 6, 'Anton-Regular']])
  let root = ''
  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it('lists every family the catalog would, but gives faces only to a file directly in fonts/', () => {
    root = mkdtempSync(join(tmpdir(), 'forge-faces-'))
    for (const sub of ['fonts', join('fonts', 'extra'), 'font', join('fonts', '.hidden')]) mkdirSync(join(root, sub), { recursive: true })
    writeFileSync(join(root, 'fonts', 'Anton-Regular.ttf'), anton())
    writeFileSync(join(root, 'fonts', 'extra', 'Bebas Neue-Regular.ttf'), sfnt(false, [[3, 1, 'Bebas Neue']]))
    writeFileSync(join(root, 'font', 'Alfa Slab One-Regular.ttf'), sfnt(false, [[3, 1, 'Alfa Slab One']]))
    writeFileSync(join(root, 'fonts', 'Paytone One-Regular.woff2'), sfnt(false, [[3, 1, 'Paytone One']]))
    writeFileSync(join(root, 'fonts', '.hidden', 'Secret-Regular.ttf'), sfnt(false, [[3, 1, 'Secret']]))
    writeFileSync(join(root, 'fonts', 'OFL.txt'), 'licence')
    const lib = libraryFamilies(root)
    expect([...lib.keys()].sort()).toEqual(['Alfa Slab One', 'Anton', 'Bebas Neue', 'Paytone One'])
    expect(libassFindsByName(lib.get('Anton')!, 'Anton')).toBe(true)
    // In a subfolder, in the 'font' alias, a .woff2: in the catalog, never drawn by libass.
    for (const family of ['Bebas Neue', 'Alfa Slab One', 'Paytone One']) expect(libassFindsByName(lib.get(family)!, family), family).toBe(false)
  })

  it('reads nothing for a root with no fonts', () => {
    expect(libraryFamilies(join(tmpdir(), 'forge-faces-none-here')).size).toBe(0)
  })
})

describe('the table of families libass cannot find (captions/libassFaces.ts)', () => {
  const here = libraryHere()

  it('is the library’s own: every family libass misses is in it, and none in it is one libass finds', () => {
    const missing: string[] = []
    const wrong: string[] = []
    for (const [family, faces] of here) {
      const finds = libassFindsByName(faces, family)
      if (!finds && !libassMissesFamily(family)) missing.push(family)
      if (finds && libassMissesFamily(family)) wrong.push(family)
    }
    expect(missing, 'families libass cannot find by their catalog name, missing from the table').toEqual([])
    expect(wrong, 'families in the table that libass finds by name').toEqual([])
  })

  it('names only families whose files are in the library, where the library is here', () => {
    // A CI runner holds only the app's own faces: there the rest of the table cannot be looked for.
    if (here.size <= APP_FONT_FILES.length) return
    expect(LIBASS_UNFOUND_FAMILIES.filter((family) => !here.has(family))).toEqual([])
  })

  it('leaves out the app’s own faces but Bricolage Grotesque, and every family a preset or a look is drawn in but the Clean preset’s', () => {
    // A fresh install's catalogue holds it, so a track in it goes to the canvas and not to libass's fallback.
    const own = APP_FONT_FILES.map((file) => fontFamilyFromFilename(file))
    expect(own.filter((family) => libassMissesFamily(family))).toEqual(['Bricolage Grotesque'])
    const track = { ...emptyProject(), captions: { enabled: true, styleId: 'pop', overrides: { fontFamily: 'Bricolage Grotesque' } } } as Project
    expect(captionRoute(track, own)).toMatchObject({ route: 'canvas', face: true })
    for (const family of LOOK_FAMILIES) expect(libassMissesFamily(family), family).toBe(false)
    const presets = new Map(CAPTION_STYLES.map((s) => [s.id, s.fontFamily]))
    expect(libassMissesFamily(presets.get('clean')!)).toBe(true)
    for (const id of ['pop', 'kinetic', 'bold-center']) expect(libassMissesFamily(presets.get(id)!), id).toBe(false)
  })

  it('knows a family in any case, as libass compares names', () => {
    expect(libassMissesFamily('montserrat')).toBe(true)
    expect(libassMissesFamily('MONTSERRAT')).toBe(true)
    expect(captionRoute(project('pop', 'montserrat')).route).toBe('canvas')
    expect(libassMissesFamily('anton')).toBe(false)
  })

  it('lists each family once', () => {
    expect(new Set(LIBASS_UNFOUND_FAMILIES).size).toBe(LIBASS_UNFOUND_FAMILIES.length)
  })
})

/* ------------------------------------------------------------- the route */

/** A one-look project with a few Latin words, in a preset and optionally another family. */
function project(styleId: string, fontFamily?: string): Project {
  const base = emptyProject('faces')
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const words = ['go', 'up', 'on'].map((text, index) => ({ index, text, startMs: index * 300, endMs: index * 300 + 250, confidence: 1 }))
  return {
    ...base,
    assets: [{ id: 'a', path: '/m/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 90, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: false, size: 0 }],
    clips: [{ id: 'c', assetId: 'a', trackId, start: 0, duration: 90, inPoint: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR } }],
    transcripts: {
      a: { assetId: 'a', language: 'en', model: 'made-up', durationMs: 3000, words, segments: [{ id: 's', text: 'go up on', startMs: 0, endMs: 850, wordStart: 0, wordEnd: 2 }] }
    },
    captions: { enabled: true, styleId, overrides: fontFamily ? { fontFamily } : {} }
  }
}

describe('the route of a one-look track (captionRoute)', () => {
  it('sends the Clean preset (Montserrat) to the canvas, for its face alone', () => {
    const r = captionRoute(project('clean'))
    expect(r).toEqual({ route: 'canvas', shaped: false, indic: false, face: true })
    expect(captionsNeedBaking(project('clean'))).toBe(true)
  })

  it('keeps the other presets where they were: Pop and Bold centre on libass, Kinetic on the canvas for its animation', () => {
    expect(captionRoute(project('pop'))).toEqual({ route: 'libass', shaped: false, indic: false, face: false })
    expect(captionRoute(project('bold-center'))).toEqual({ route: 'libass', shaped: false, indic: false, face: false })
    expect(captionRoute(project('kinetic'))).toEqual({ route: 'canvas', shaped: false, indic: false, face: false })
  })

  it('sends every family in the table to the canvas, chosen on a Pop track', () => {
    for (const family of LIBASS_UNFOUND_FAMILIES) {
      const r = captionRoute(project('pop', family))
      expect([r.route, r.face], family).toEqual(['canvas', true])
    }
  })

  it('keeps every family libass finds on libass, chosen on a Pop track (the library here, and the looks’ and presets’ families everywhere)', () => {
    const found = new Set([...LOOK_FAMILIES, 'Anton', 'Bebas Neue'])
    for (const [family, faces] of libraryHere()) if (libassFindsByName(faces, family)) found.add(family)
    for (const family of found) {
      const r = captionRoute(project('pop', family))
      expect([r.route, r.face], family).toEqual(['libass', false])
    }
  })

  it('leaves a face it has never heard of (an installed pack’s) on libass, as before', () => {
    expect(captionRoute(project('pop', 'A Pack Family')).route).toBe('libass')
  })
  /*
   * Fine-tuning Round 5, item 13: the face reason only when the page has the
   * face. Without the asset library the canvas draws the fallback face too,
   * so Clean goes to libass; with it, the canvas. Null or no list is "not
   * known", today's answer, which every one-argument caller keeps.
   */
  const NOTO = APP_FONT_FILES.map((file) => fontFamilyFromFilename(file))

  it('sends Clean to libass when the catalogue is read and lacks Montserrat, to the canvas when it holds it, in any case', () => {
    expect(captionRoute(project('clean'), NOTO)).toEqual({ route: 'libass', shaped: false, indic: false, face: false })
    expect(captionRoute(project('clean'), [])).toEqual({ route: 'libass', shaped: false, indic: false, face: false })
    expect(captionRoute(project('clean'), [...NOTO, 'Montserrat'])).toEqual({ route: 'canvas', shaped: false, indic: false, face: true })
    expect(captionRoute(project('clean'), ['montserrat'])).toEqual({ route: 'canvas', shaped: false, indic: false, face: true })
  })

  it('answers as it always did when the families are not known (null or left out)', () => {
    expect(captionRoute(project('clean'), null)).toEqual(captionRoute(project('clean')))
    expect(captionRoute(project('clean'), undefined)).toEqual({ route: 'canvas', shaped: false, indic: false, face: true })
    for (const id of ['pop', 'kinetic', 'bold-center']) expect(captionRoute(project(id), null), id).toEqual(captionRoute(project(id)))
  })

  it('leaves Pop on libass and a styled look on the canvas whatever the list holds', () => {
    for (const list of [NOTO, [...NOTO, 'Anton', 'Montserrat'], null]) {
      expect(captionRoute(project('pop'), list).route).toBe('libass')
      expect(captionRoute(project('kinetic'), list)).toEqual({ route: 'canvas', shaped: false, indic: false, face: false })
      const styled = { ...project('pop'), captions: { enabled: true, styleId: 'pop', overrides: { textStyleId: 'neon' } } }
      expect(captionRoute(styled, list).route).toBe('canvas')
    }
  })
})
