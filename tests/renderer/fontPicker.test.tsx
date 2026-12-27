import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { APP_FONT_FILES, fontFamilyFromFilename, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { FONTS_WITH_LIBRARY } from '@shared/captions/libraryFonts'
import { styleById } from '@shared/captions/style'
import { DEFAULT_TEXT } from '@shared/timeline'
import { TEXT_PRESETS } from '@shared/render/textPresets'

/*
 * The font picker without the asset library (fine-tuning Round 5, item 5):
 * the default face is the first row, tagged "default", and when the
 * catalogue is read and holds no font but the app's own, one line at the
 * top says where the rest come from. Rendered to static markup over the REAL
 * catalogue store's state, mocked to a plain selector as
 * tests/renderer/libraryFontLine.test.tsx does (no DOM in the suite, so the
 * picker's effects and its search box do not run: the search is its pure
 * half, `filterFontRows`).
 *
 * And the two callers: the OUTPUT strip's caption font writes no override for
 * the preset's own face (so it is taken away and the other edits stay), and
 * the text card's picker starts from the card's first face.
 */

vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = real.useCatalog
  const useCatalog = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useCatalog }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useCatalog } = await import('../../src/renderer/src/catalog')
const { FontPicker, filterFontRows, fontPickerRows, onlyAppFonts } = await import('../../src/renderer/src/components/FontPicker')
const { useEditor } = await import('../../src/renderer/src/store')
const { captionFontOverride } = await import('../../src/renderer/src/components/OutputStrip')

const root = join(__dirname, '..', '..')
const source = (path: string): string => readFileSync(join(root, path), 'utf8')

const font = (family: string, file = `fonts/${family}.ttf`): CatalogEntry =>
  ({ id: `font-${family}`, kind: 'font', name: family, file, tags: [], meta: { family, source: 'bundled' } }) as unknown as CatalogEntry
const sound = (n: number): CatalogEntry =>
  ({ id: `sfx-${n}`, kind: 'sfx', name: `sound ${n}`, file: `sfx/s${n}.wav`, tags: [], meta: { durationMs: 500 } }) as unknown as CatalogEntry

/** What a fresh install lists: the app's own faces (APP_FONT_FILES). */
const FRESH = APP_FONT_FILES.map((file) => font(fontFamilyFromFilename(file), `fonts/${file}`))

function withCatalog(entries: CatalogEntry[] | null): void {
  useCatalog.setState({
    catalog: entries === null ? null : ({ version: 2, generatedAt: '', scannedFrom: '', entries } as unknown as AssetCatalog)
  })
}

function picker(defaultFamily: string, value = defaultFamily): string {
  return renderToStaticMarkup(createElement(FontPicker, { value, defaultFamily, onChange: () => undefined, onClose: () => undefined }))
}

/** Each row button's markup, in order. */
const rowsOf = (html: string): string[] => [...html.matchAll(/<button[^>]*class="flex w-full[^"]*"[^>]*>.*?<\/button>/g)].map((m) => m[0])

beforeEach(() => {
  useCatalog.setState(useCatalog.getInitialState())
})

describe('the font picker’s default row and its library line', () => {
  it('without the library: the line at the top, then the default face first, tagged default, asking for nothing', () => {
    withCatalog(FRESH)
    // Bold centre's: Pop's Anton is one of the app's own.
    const html = picker('Bebas Neue')
    expect(html).toContain(FONTS_WITH_LIBRARY)
    // The line comes before any row.
    expect(html.indexOf(FONTS_WITH_LIBRARY)).toBeLessThan(html.indexOf('data-font-default'))
    const rows = rowsOf(html)
    expect(rows).toHaveLength(FRESH.length + 1)
    expect(rows[0]).toContain('Bebas Neue')
    expect(rows[0]).toContain('data-font-default=""')
    expect(rows[0]).toMatch(/>default<\/span>/)
    // Not in the catalogue: no data-family, so the picker's observer never asks for it (no "not in the catalog" loop).
    expect(rows[0]).not.toContain('data-family=')
    // Its specimen is drawn (in the fallback face), not a pulse.
    expect(rows[0]).not.toContain('animate-pulse')
    for (const other of rows.slice(1)) {
      expect(other).not.toContain('data-font-default')
      expect(other).not.toMatch(/>default<\/span>/)
    }
  })

  it('with the library: no line, and the default face listed once, first, from the catalogue', () => {
    withCatalog([...FRESH, font('Bebas Neue')])
    const html = picker('Anton')
    expect(html).not.toContain(FONTS_WITH_LIBRARY)
    const rows = rowsOf(html)
    expect(rows).toHaveLength(FRESH.length + 1)
    expect(rows[0]).toContain('data-family="Anton"')
    expect(rows[0]).toContain('data-font-default=""')
    expect(rows.filter((row) => row.includes('Anton'))).toHaveLength(1)
  })

  it('shows the line when only sounds came with a pack: it reads the fonts, not whether the library is empty', () => {
    withCatalog([...FRESH, sound(1), sound(2)])
    expect(onlyAppFonts(useCatalog.getState().catalog)).toBe(true)
    expect(picker('Anton')).toContain(FONTS_WITH_LIBRARY)
  })

  it('says nothing while the catalogue is unread, and still offers the default row', () => {
    withCatalog(null)
    const html = picker('sans-serif')
    expect(html).not.toContain(FONTS_WITH_LIBRARY)
    const rows = rowsOf(html)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('sans-serif')
    expect(rows[0]).toContain('data-font-default=""')
  })

  it('draws a face that failed in its fallback, not an endless pulse; one still loading pulses', () => {
    withCatalog([...FRESH, font('Bebas Neue')])
    useCatalog.setState({ failedFonts: new Map([['Bebas Neue', 'font Bebas Neue: could not load']]), loadedFonts: new Set() })
    const rows = rowsOf(picker('Anton'))
    const bebas = rows.find((row) => row.includes('data-family="Bebas Neue"'))!
    expect(bebas).not.toContain('animate-pulse')
    const anton = rows.find((row) => row.includes('data-family="Anton"'))!
    expect(anton).toContain('animate-pulse')
  })

  it('counts the default row in its search placeholder', () => {
    withCatalog(FRESH)
    expect(picker('Bebas Neue')).toContain(`placeholder="Search ${FRESH.length + 1} fonts"`)
  })
})

describe('the picker’s search', () => {
  const rows = fontPickerRows([...FRESH, font('Bebas Neue')], 'Anton')

  it('filters the default row like any other', () => {
    expect(filterFontRows(rows, '').map((r) => r.font.family)).toEqual(['Anton', 'Noto Sans Devanagari', 'Noto Sans Telugu', 'Bricolage Grotesque', 'Bebas Neue'])
    expect(filterFontRows(rows, 'noto').map((r) => r.font.family)).toEqual(['Noto Sans Devanagari', 'Noto Sans Telugu'])
    expect(filterFontRows(rows, ' ANT ').map((r) => [r.font.family, r.isDefault])).toEqual([['Anton', true]])
  })

  it('finds nothing for a search nothing matches, and the picker then says No match', () => {
    expect(filterFontRows(rows, 'zzz')).toEqual([])
    const text = source('src/renderer/src/components/FontPicker.tsx')
    expect([...text.matchAll(/\{filtered\.length === 0 && \(\s*<div[^>]*>No match<\/div>\s*\)\}/g)]).toHaveLength(1)
  })

  it('no longer carries the empty-library words nobody could reach', () => {
    const text = source('src/renderer/src/components/FontPicker.tsx')
    expect(text).not.toContain('No font library found.')
    expect(text).not.toContain('Expected a fonts folder under the assets directory.')
  })

  it('writes its "default" tag once in the interface’s source, so the census row matches it alone', () => {
    const text = source('src/renderer/src/components/FontPicker.tsx')
    expect([...text.matchAll(/>default</g)]).toHaveLength(1)
  })
})

describe('the two callers start from their own default face', () => {
  beforeEach(() => {
    useEditor.setState(useEditor.getInitialState())
  })

  it('captions: the preset’s own face takes the override away, any other face is the override', () => {
    for (const id of ['pop', 'kinetic', 'clean', 'bold-center']) {
      expect(captionFontOverride(id, styleById(id).fontFamily), id).toBeUndefined()
      expect(captionFontOverride(id, 'Noto Sans Telugu'), id).toBe('Noto Sans Telugu')
    }
  })

  it('captions: picking the default row through the store removes the fontFamily override and keeps the other edits', () => {
    const editor = useEditor.getState()
    editor.setCaptionStyle('pop')
    editor.setCaptionOverride('fontFamily', captionFontOverride('pop', 'Noto Sans Telugu'))
    editor.setCaptionOverride('fontSize', 90)
    expect(useEditor.getState().project.captions.overrides).toEqual({ fontFamily: 'Noto Sans Telugu', fontSize: 90 })
    useEditor.getState().setCaptionOverride('fontFamily', captionFontOverride('pop', styleById('pop').fontFamily))
    const overrides = useEditor.getState().project.captions.overrides ?? {}
    expect('fontFamily' in overrides).toBe(false)
    expect(overrides).toHaveProperty('fontSize', 90)
  })

  it('the OUTPUT strip passes the preset’s face and maps the choice through captionFontOverride; the Inspector passes the card’s first face', () => {
    const output = source('src/renderer/src/components/OutputStrip.tsx')
    expect([...output.matchAll(/<FontPicker\b/g)]).toHaveLength(1)
    expect([...output.matchAll(/defaultFamily=\{styleById\(project\.captions\.styleId\)\.fontFamily\}/g)]).toHaveLength(1)
    expect([...output.matchAll(/setCaptionOverride\('fontFamily', captionFontOverride\(project\.captions\.styleId, family\)\)/g)]).toHaveLength(1)
    const inspector = source('src/renderer/src/components/Inspector.tsx')
    expect([...inspector.matchAll(/<FontPicker\b/g)]).toHaveLength(1)
    expect([...inspector.matchAll(/defaultFamily=\{DEFAULT_TEXT\.font\}/g)]).toHaveLength(1)
    // And picking that row writes that face, which is the card's first one.
    expect([...inspector.matchAll(/void setText\(clip\.id, \{ font: family \}\)/g)]).toHaveLength(1)
    expect(DEFAULT_TEXT.font).toBe('sans-serif')
  })
})

describe('the Sticker layout’s words (fine-tuning Round 5, item 14)', () => {
  it('says it sits at the top, where it is placed', () => {
    const sticker = TEXT_PRESETS.find((p) => p.id === 'sticker')!
    expect(sticker.spec.position).toBe('top')
    expect(sticker.description).toBe('Small, outlined, sits at the top like a label.')
    expect(sticker.description).not.toContain('corner')
  })

  it('the text card’s header says only that it is placed by you', () => {
    const inspector = source('src/renderer/src/components/Inspector.tsx')
    expect([...inspector.matchAll(/>placed by you</g)]).toHaveLength(1)
    expect(inspector).not.toContain('one line, placed by you')
  })
})

describe('the census rows of these words (tests/fixtures/ui-census.json)', () => {
  const rows: { label: string; needs: string; home: string; match: string }[] = JSON.parse(source('tests/fixtures/ui-census.json'))
  const has = (label: string, needs: string, home: string): boolean =>
    rows.some((row) => row.label === label && row.needs === needs && row.home === home && row.match === 'text')

  it('holds the picker’s line and its default tag in both pickers, and the header’s new words', () => {
    for (const [needs, home] of [['caption-fontpicker', 'output'], ['text-fontpicker', 'dock']]) {
      expect(has(FONTS_WITH_LIBRARY, needs, home), `${needs}: the line`).toBe(true)
      expect(has('default', needs, home), `${needs}: the tag`).toBe(true)
    }
    expect(has('placed by you', 'text-clip', 'dock')).toBe(true)
  })

  it('no longer holds the removed words', () => {
    for (const gone of ['No font library found.', 'Expected a fonts folder under the assets directory.', 'one line, placed by you']) {
      expect(rows.some((row) => row.label === gone), gone).toBe(false)
    }
  })
})
