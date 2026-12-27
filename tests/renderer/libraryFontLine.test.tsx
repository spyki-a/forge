import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type CaptionSettings } from '@shared/timeline'
import { APP_FONT_FILES, SYSTEM_FONT_FAMILIES, fontFamilyFromFilename, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { CAPTION_STYLES, resolveStyle } from '@shared/captions/style'
import { LOOK_FAMILIES } from '@shared/captions/looks'
import { LIBRARY_PACK_FAMILIES, LOOK_FONT_NEEDS_LIBRARY, choiceFamilies, lookFamilies, needsLibraryFont } from '@shared/captions/libraryFonts'
import { PACK_FONTS } from '@shared/assets/packFonts'

/*
 * One line when a caption look's font comes with the asset library and is not
 * here (the owner, 2026-12-09; docs/PRODUCT.md 4.21, §7 item 8): under the
 * OUTPUT strip's caption looks and under Best clips' captions choice, read
 * from the catalogue's font families (the state the page already has), so it
 * goes as soon as a pack install rescans the catalogue.
 *
 * Rendered to static markup over the REAL stores' state: the editor's store
 * and the catalogue's each mocked to a plain selector, as
 * tests/renderer/captionRouteNote.test.tsx renders the OUTPUT strip.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})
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

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { OutputStrip } = await import('../../src/renderer/src/components/OutputStrip')
const { CaptionsFontLine } = await import('../../src/renderer/src/components/tools/BestClips')

const root = join(__dirname, '..', '..')
const source = (path: string): string => readFileSync(join(root, path), 'utf8')

const font = (family: string): CatalogEntry =>
  ({ id: `font-${family}`, kind: 'font', name: family, file: `fonts/${family}.ttf`, tags: [], meta: { family, source: 'bundled' } }) as unknown as CatalogEntry

/** The catalogue the page holds: null is not read yet. */
function catalogue(families: string[] | null): void {
  const catalog = families === null ? null : ({ version: 2, generatedAt: '', scannedFrom: '', entries: families.map(font) } as unknown as AssetCatalog)
  useCatalog.setState({ catalog })
}

/** The faces the installer carries: the fonts of a fresh install's catalogue. */
const FRESH = APP_FONT_FILES.map((file) => fontFamilyFromFilename(file))
/** Fresh, then the asset library installed. */
const WITH_LIBRARY = [...FRESH, ...LIBRARY_PACK_FAMILIES]

function output(captions: Partial<CaptionSettings>): string {
  const base = emptyProject()
  useEditor.setState({ ...useEditor.getInitialState(), outputOpen: true, project: { ...base, captions: { ...base.captions, ...captions } } })
  return renderToStaticMarkup(createElement(OutputStrip)).replace(/\s+/g, ' ')
}

const shown = (html: string): number => html.split(LOOK_FONT_NEEDS_LIBRARY).length - 1

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState())
  catalogue(null)
})

describe('the families the library brings', () => {
  it('include every preset’s and every look’s family, as the catalogue names the pack’s files', () => {
    for (const style of CAPTION_STYLES) expect(LIBRARY_PACK_FAMILIES, style.id).toContain(style.fontFamily)
    for (const family of LOOK_FAMILIES) expect(LIBRARY_PACK_FAMILIES, family).toContain(family)
    // No pack carries a face the system draws by name, so the line never claims one.
    for (const family of SYSTEM_FONT_FAMILIES) expect(LIBRARY_PACK_FAMILIES, family).not.toContain(family)
    expect(LIBRARY_PACK_FAMILIES.length).toBeLessThanOrEqual(PACK_FONTS.length)
  })
})

describe('needsLibraryFont', () => {
  it('is true for a library family the catalogue does not hold, and only then', () => {
    expect(needsLibraryFont(['Bebas Neue'], FRESH)).toBe(true)
    expect(needsLibraryFont(['Bebas Neue'], WITH_LIBRARY)).toBe(false)
    // One the app carries itself needs no library.
    expect(needsLibraryFont(['Anton'], FRESH)).toBe(false)
    // Compared as the catalogue's names are by the page, case and edge spaces aside.
    expect(needsLibraryFont(['Anton'], [' anton'])).toBe(false)
    expect(needsLibraryFont(['BEBAS NEUE'], ['Bebas Neue'])).toBe(false)
    // One missing family among a look's is enough.
    expect(needsLibraryFont(['Noto Sans Telugu', 'Paytone One'], FRESH)).toBe(true)
  })

  it('says nothing while the catalogue is unread, for a system family, or for a family the library does not bring', () => {
    expect(needsLibraryFont(['Anton'], null)).toBe(false)
    expect(needsLibraryFont(['Arial'], [])).toBe(false)
    expect(needsLibraryFont(['Dunker'], [])).toBe(false)
  })
})

describe('the families a look draws', () => {
  it('are the style’s, and looks 2 and 3’s with them', () => {
    const pop = resolveStyle('pop')
    expect(lookFamilies(pop, undefined)).toEqual(['Anton'])
    expect(lookFamilies(pop, 'smart3')).toEqual(['Anton', 'Paytone One', 'Bebas Neue'])
    expect(lookFamilies(resolveStyle('clean'), 'smart2')).toEqual(['Montserrat', 'Anton'])
  })

  it('for Best clips’ choice, as Clip it would write it', () => {
    const captions = { styleId: 'clean', looks: 'smart2' as const }
    // One look keeps the project's own looks in turn.
    expect(choiceFamilies(captions, { choice: 'one', custom: {} })).toEqual(['Montserrat', 'Anton'])
    expect(choiceFamilies({ styleId: 'clean' }, { choice: 'smart3', custom: {} })).toEqual(['Montserrat', 'Anton', 'Paytone One'])
    // Custom is one look, in its own font; Custom with nothing changed is One look.
    expect(choiceFamilies(captions, { choice: 'custom', custom: { fontFamily: 'Noto Sans Telugu' } })).toEqual(['Noto Sans Telugu'])
    expect(choiceFamilies(captions, { choice: 'custom', custom: {} })).toEqual(['Montserrat', 'Anton'])
  })
})

describe('the OUTPUT strip', () => {
  it('shows the line once under the looks on a fresh install, and not once the library is installed', () => {
    catalogue(FRESH)
    const html = output({ enabled: true, styleId: 'bold-center' })
    expect(shown(html)).toBe(1)
    expect(html).toContain(`<p data-library-font-line="" class="mt-1 text-[10px] leading-snug text-ink-600">${LOOK_FONT_NEEDS_LIBRARY}</p>`)
    // Under the choice: after the looks row.
    expect(html.indexOf('data-caption-looks=""')).toBeLessThan(html.indexOf(LOOK_FONT_NEEDS_LIBRARY))
    // Pop's Anton is one of the app's own.
    expect(shown(output({ enabled: true, styleId: 'pop' }))).toBe(0)
    catalogue(WITH_LIBRARY)
    expect(shown(output({ enabled: true, styleId: 'bold-center' }))).toBe(0)
  })

  it('reads the look chosen: a look 2 in a missing face shows it, a style the catalogue holds does not', () => {
    catalogue([...FRESH, 'Montserrat'])
    expect(shown(output({ enabled: true, styleId: 'clean' }))).toBe(0)
    expect(shown(output({ enabled: true, styleId: 'clean', looks: 'smart3' }))).toBe(1)
    // A font the person chose that the page has.
    expect(shown(output({ enabled: true, styleId: 'pop', overrides: { fontFamily: 'Noto Sans Telugu' } }))).toBe(0)
  })

  it('says nothing with captions off, or before the catalogue is read', () => {
    catalogue(FRESH)
    expect(shown(output({ enabled: false, styleId: 'bold-center' }))).toBe(0)
    catalogue(null)
    expect(shown(output({ enabled: true, styleId: 'bold-center' }))).toBe(0)
  })
})

describe('Best clips’ captions choice', () => {
  const line = (choice: 'one' | 'smart2' | 'smart3' | 'custom', custom = {}): string => {
    useEditor.setState({ bestClipsCaptions: { choice, custom } })
    return renderToStaticMarkup(createElement(CaptionsFontLine))
  }

  it('shows the line for the look chosen while its font is missing, and not once the library is installed', () => {
    useEditor.setState({ project: { ...emptyProject(), captions: { enabled: false, styleId: 'pop' } } })
    catalogue(FRESH)
    expect(line('one')).toBe('')
    expect(line('smart2')).toBe(`<p data-library-font-line="" class="mt-0.5 basis-full text-[10px] leading-snug text-ink-600">${LOOK_FONT_NEEDS_LIBRARY}</p>`)
    expect(line('custom', { fontFamily: 'Noto Sans Telugu' })).toBe('')
    catalogue(WITH_LIBRARY)
    expect(line('smart3')).toBe('')
  })

  it('is drawn on the captions list’s line, after Custom’s controls', () => {
    const best = source('src/renderer/src/components/tools/BestClips.tsx')
    expect([...best.matchAll(/<CaptionsFontLine \/>/g)]).toHaveLength(1)
    expect(best).toMatch(/after: \(\n\s+<>\n\s+\{captionChoice === 'custom' \? <CaptionsCustom \/> : null\}\n\s+<CaptionsFontLine \/>\n\s+<\/>\n\s+\)/)
    expect(best).toMatch(/families=\{choiceFamilies\(captions, choice\)\}/)
  })
})

describe('the line’s words and how it reads the catalogue (the critics, 2026-12-09)', () => {
  it('says "may": a computer with the face installed as a system font draws it anyway, and the page cannot tell', () => {
    expect(LOOK_FONT_NEEDS_LIBRARY).toBe('This look’s font comes with the asset library. Until you get it, captions may use another font.')
    expect(LOOK_FONT_NEEDS_LIBRARY).not.toMatch(/captions use another font/)
  })

  it('subscribes to the catalogue through the hook, so a pack install takes the line away without a restart', () => {
    const line = source('src/renderer/src/components/LibraryFontLine.tsx')
    // The hook re-renders on a rescan; a getState() read would leave the line up until something else redrew it.
    expect([...line.matchAll(/useCatalog\(\(s\) => s\.catalog\)/g)]).toHaveLength(1)
    expect([...line.matchAll(/useCatalog\.getState\(\)/g)]).toHaveLength(0)
    expect([...line.matchAll(/s\.catalog/g)]).toHaveLength(1)
  })
})
