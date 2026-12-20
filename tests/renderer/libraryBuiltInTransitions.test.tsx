import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CATALOG_VERSION, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { DRAG_MIME } from '@shared/dragPayload'
import { TRANSITIONS } from '@shared/transitions/registry'
import { BUILT_IN_HEADING, BUILT_IN_TILE_TITLE, MORE_WITH_LIBRARY, builtInDragPayload } from '@shared/transitions/builtIn'
import { PACK_REFRESH_LABEL } from '@shared/assets/pack'

/*
 * The Transitions drawer starts with the built-in transitions (the owner,
 * 2026-12-09; docs/PRODUCT.md 4.9, 5, 6.1, 6.2): rendered to static markup
 * over plain-selector stand-ins for the stores, as
 * tests/renderer/libraryGraphicsDrawer.test.tsx renders the Library. On a
 * fresh install the drawer was empty until the asset library was fetched;
 * now the eight that need nothing installed are its first tiles, under
 * "Built in", library or none, before the library's own; and where it said
 * "Nothing here." over them it says more come with the asset library. What
 * a click and a drop DO is tests/renderer/builtInTransitions.test.ts.
 */

const stand = vi.hoisted(() => ({ catalog: null as unknown, loading: false, error: null as string | null }))

function selectorOver<T extends object>(state: () => T) {
  return (select: (s: T) => unknown) => select(state())
}

vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const useCatalog = selectorOver(() => ({
    ...real.useCatalog.getState(),
    catalog: stand.catalog as AssetCatalog | null,
    root: '/assets',
    loading: stand.loading,
    error: stand.error
  }))
  return { ...real, useCatalog }
})

vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  return { ...real, usePacks: selectorOver(() => real.usePacks.getState()) }
})

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: Object.assign(selectorOver(() => real.useEditor.getState()), { getState: real.useEditor.getState }) }
})

const { Library, BuiltInTransitionTile } = await import('../../src/renderer/src/components/Library')

type Props = { initialKind?: string }
function render(catalog: AssetCatalog | null, initialKind: string | null = 'transition', over: { loading?: boolean; error?: string | null } = {}): string {
  stand.catalog = catalog
  stand.loading = over.loading ?? false
  stand.error = over.error ?? null
  return renderToStaticMarkup(createElement(Library as (props: Props) => ReactNode, initialKind === null ? {} : { initialKind }))
}

const catalogOf = (entries: CatalogEntry[]): AssetCatalog => ({ version: CATALOG_VERSION, generatedAt: '2026-12-09T00:00:00.000Z', scannedFrom: '/assets', entries })
const mask: CatalogEntry = { id: 'mask:x', kind: 'transition', name: 'a mask wipe', file: 'transitions/x.png', tags: [], meta: {} as CatalogEntry['meta'] }
const sticker: CatalogEntry = { id: 'sticker:x', kind: 'sticker', name: 'a sticker', file: 'stickers/x.png', tags: [], meta: {} }

/** The built-in tiles the markup draws, by id, in order. */
const builtIns = (html: string): string[] => [...html.matchAll(/data-builtin-transition="([^"]+)"/g)].map((m) => m[1])
const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

afterEach(() => {
  stand.catalog = null
  stand.loading = false
  stand.error = null
})

describe('the Transitions drawer’s built-in tiles', () => {
  const cases: [string, AssetCatalog | null, { loading?: boolean; error?: string | null }][] = [
    ['an empty catalogue (an installer’s)', catalogOf([]), {}],
    ['no catalogue, none loading', null, {}],
    ['no catalogue, still loading', null, { loading: true }],
    ['a catalogue that failed', null, { error: 'census: the scan failed' }],
    ['a catalogue holding a sticker', catalogOf([sticker]), {}],
    ['a catalogue holding a library transition', catalogOf([mask]), {}]
  ]
  for (const [name, catalog, over] of cases) {
    it(`draws every built-in, in the Trimmer's order, under its heading, with ${name}`, () => {
      const html = render(catalog, 'transition', over)
      expect(builtIns(html)).toEqual(TRANSITIONS.map((t) => t.id))
      expect(html).toContain(`>${BUILT_IN_HEADING}</div>`)
      for (const t of TRANSITIONS) {
        expect(html, t.id).toContain(`title="${escape(`${t.label}${BUILT_IN_TILE_TITLE}`)}"`)
        expect(html, t.id).toMatch(new RegExp(`data-builtin-transition="${t.id}"[^>]*>${t.label}</button>`))
      }
    })
  }

  it('puts them first: before the pack list an empty library opens, and before the library’s own transitions', () => {
    // The pack list's refresh BUTTON, counted (its words are its title and its aria-label, Round 8 item 17).
    const refresh = [...render(catalogOf([])).matchAll(new RegExp(`<button[^>]*title="${PACK_REFRESH_LABEL}"[^>]*>`, 'g'))]
    expect(refresh).toHaveLength(1)
    const empty = render(catalogOf([]))
    expect(empty.indexOf('data-builtin-transitions')).toBeGreaterThan(-1)
    expect(empty.indexOf('data-builtin-transitions')).toBeLessThan(refresh[0].index)
    const full = render(catalogOf([mask]))
    const libraryTile = full.indexOf(`a mask wipe${BUILT_IN_TILE_TITLE}`)
    expect(libraryTile).toBeGreaterThan(-1)
    expect(full.lastIndexOf('data-builtin-transition=')).toBeLessThan(libraryTile)
  })

  it('says more come with the asset library where it said “Nothing here.”, and keeps the way to it', () => {
    const html = render(catalogOf([]))
    expect(html).toContain(MORE_WITH_LIBRARY)
    expect(html).not.toContain('Nothing here.')
    // The same way out as before: the pack list (open by itself on an empty library), or "Get transitions →";
    // and no folder's path under it any more (Round 8 item 7: it said "Looked in /assets").
    expect([...html.matchAll(new RegExp(`<button[^>]*title="${PACK_REFRESH_LABEL}"[^>]*>`, 'g'))]).toHaveLength(1)
    expect(html).not.toContain('Looked in')
    const withSticker = render(catalogOf([sticker]))
    expect(withSticker).toContain(MORE_WITH_LIBRARY)
    expect(withSticker).toContain('Get transitions')
    // With the library's own transitions there, neither line: the tiles are the drawer.
    const full = render(catalogOf([mask]))
    expect(full).not.toContain(MORE_WITH_LIBRARY)
    expect(full).not.toContain('Nothing here.')
  })

  it('counts them on the chip and beside the search, with the library’s own', () => {
    expect(render(catalogOf([]))).toContain(`Transitions<span class="ml-1 text-ink-600">${TRANSITIONS.length}</span>`)
    expect(render(catalogOf([]))).toContain(`tabular-nums text-ink-600">${TRANSITIONS.length}</span>`)
    expect(render(catalogOf([mask]))).toContain(`Transitions<span class="ml-1 text-ink-600">${TRANSITIONS.length + 1}</span>`)
  })

  it('draws none on any other drawer, and says where Stickers come from there (Round 8 item 7)', () => {
    for (const kind of [null, 'sticker', 'graphic', 'font', 'sfx']) {
      const html = render(catalogOf([]), kind)
      expect(builtIns(html), String(kind)).toEqual([])
      expect(html, String(kind)).not.toContain(MORE_WITH_LIBRARY)
    }
    expect(render(catalogOf([]), 'sticker')).toContain('Emoji come with the asset library.')
    expect(render(catalogOf([]), 'sticker')).not.toContain('Nothing here.')
  })

  it('applies a click through the store’s own setTransition and notify, read at the click', () => {
    // The Library's handler: once, with the store's actions (the click itself is builtInTransitions.test.ts).
    const library = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'Library.tsx'), 'utf8')
    expect([...library.matchAll(/applyBuiltInTransition\(chosen, \{\n\s*project: state\.project,\n\s*selectedClipId: state\.selectedClipId,\n\s*setTransition,\n\s*notify\n\s*\}\)/g)]).toHaveLength(1)
    // And no other call: the library's own wipes are clicked through the same one handler (Round 8 item 14).
    expect([...library.matchAll(/applyBuiltInTransition\(/g)]).toHaveLength(1)
    expect([...library.matchAll(/^ {2}const setTransition = useEditor\(\(s\) => s\.setTransition\)$/gm)]).toHaveLength(1)
    // The drawer's search reaches them: the box's own query, on the Transitions drawer only.
    expect([...library.matchAll(/searchBuiltInTransitions\(/g)]).toHaveLength(2)
    expect(library).toContain("const builtInMatches = useMemo(() => (kind === 'transition' ? searchBuiltInTransitions(query) : []), [kind, query])")
    expect([...library.matchAll(/^ {2}const notify = useEditor\(\(s\) => s\.notify\)$/gm)]).toHaveLength(1)
  })
})

describe('a built-in tile, pressed', () => {
  const transition = TRANSITIONS.find((t) => t.id === 'slide-up')!
  const applied: string[] = []
  const tile = BuiltInTransitionTile({ transition, onApply: (t) => applied.push(t.id) }) as ReactElement<{
    draggable: boolean
    title: string
    onClick: () => void
    onDragStart: (e: unknown) => void
  }>

  it('is a draggable button titled with its name', () => {
    expect(isValidElement(tile)).toBe(true)
    expect(tile.type).toBe('button')
    expect(tile.props.draggable).toBe(true)
    expect(tile.props.title).toBe(`Slide from below${BUILT_IN_TILE_TITLE}`)
    expect(tile.props.title).toBe('Slide from below: click to apply it to the selected clip, or drag onto a clip')
  })

  it('carries a library transition’s payload on a drag', () => {
    const data = new Map<string, string>()
    tile.props.onDragStart({ dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' } })
    expect(JSON.parse(data.get(DRAG_MIME)!)).toEqual(builtInDragPayload(transition))
  })

  it('hands its transition to the Library on a click', () => {
    tile.props.onClick()
    expect(applied).toEqual(['slide-up'])
  })
})
