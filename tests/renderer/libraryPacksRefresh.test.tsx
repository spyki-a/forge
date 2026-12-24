import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { CATALOG_VERSION, type AssetCatalog, type AssetKind } from '@shared/assets/catalog'

/*
 * The held packs (2026-12-16) are released by a file on the owner's storage,
 * read only after a press: the website's privacy page promises that the
 * update check is the only thing the app reaches on its own. So the Library's
 * two presses that open the pack list, its package button and the empty
 * drawer's "Get … →", load the list as a refresh (`load(true)`), and the list
 * that opens itself on an empty library asks nothing (the setup card's own
 * guard is tests/renderer/setupScreen.test.tsx).
 *
 * The Library is called as a function, its hooks stood in for (state never
 * changes, effects never run), and its buttons pressed from the elements it
 * returns, as tests/renderer/mediaPool.test.tsx presses its own.
 */

const stand = vi.hoisted(() => ({
  catalog: null as unknown,
  loadPacks: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  setters: [] as unknown[][],
  /** What the Library's first useState(false), `showPacks`, starts as in this render. */
  showPacks: false,
  falseSeen: false
}))

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  return {
    ...real,
    useState: (initial: unknown) => {
      let value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      if (value === false && !stand.falseSeen) {
        stand.falseSeen = true
        value = stand.showPacks
      }
      return [value, (next: unknown) => void stand.setters.push([next])]
    },
    useEffect: () => undefined,
    useLayoutEffect: () => undefined,
    useMemo: (make: () => unknown) => make(),
    useCallback: (fn: unknown) => fn,
    useRef: (current: unknown) => ({ current })
  }
})

function selectorOver<T extends object>(state: () => T) {
  return (select: (s: T) => unknown) => select(state())
}

vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const useCatalog = selectorOver(() => ({
    ...real.useCatalog.getState(),
    catalog: stand.catalog as AssetCatalog | null,
    root: '/assets',
    loading: false,
    error: null
  }))
  return { ...real, useCatalog }
})

vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  return { ...real, usePacks: selectorOver(() => ({ ...real.usePacks.getState(), load: stand.loadPacks })) }
})

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: selectorOver(() => real.useEditor.getState()) }
})

const { Library } = await import('../../src/renderer/src/components/Library')

type Host = { type: string; props: Record<string, unknown> }
const hostsOf = (node: ReactNode): Host[] => {
  if (Array.isArray(node)) return node.flatMap((n) => hostsOf(n as ReactNode))
  if (!isValidElement(node)) return []
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  const own = typeof node.type === 'string' ? [{ type: node.type, props }] : []
  return [...own, ...hostsOf(props.children)]
}
const textOf = (node: unknown): string =>
  Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : ''

const empty: AssetCatalog = { version: CATALOG_VERSION, generatedAt: '2026-12-16T00:00:00.000Z', scannedFrom: '/assets', entries: [] }

function buttons(catalog: AssetCatalog | null, initialKind: AssetKind = 'sticker', showPacks = false): Host[] {
  stand.catalog = catalog
  stand.showPacks = showPacks
  stand.falseSeen = false
  const tree = (Library as (props: { initialKind?: AssetKind }) => ReactNode)({ initialKind })
  return hostsOf(tree).filter((h) => h.type === 'button')
}

beforeEach(() => {
  stand.loadPacks = vi.fn(async () => undefined)
  stand.setters = []
})
afterEach(() => {
  stand.catalog = null
})

describe('the Library’s presses that open the pack list read the release file', () => {
  it('the package button opens the list with a refresh', () => {
    const toggle = buttons(empty).filter((b) => String(b.props.title ?? '').startsWith('Asset packs'))
    expect(toggle).toHaveLength(1)
    expect(stand.loadPacks).not.toHaveBeenCalled()
    ;(toggle[0].props.onClick as (e: { detail: number }) => void)({ detail: 1 })
    expect(stand.loadPacks.mock.calls).toEqual([[true]])
    expect(stand.setters).toContainEqual([true])
  })

  it('the package button closing the list reads nothing', () => {
    const toggle = buttons(empty, 'sticker', true).filter((b) => String(b.props.title ?? '').startsWith('Asset packs'))
    expect(toggle).toHaveLength(1)
    // The stand-in really did draw the list as open: the button wears the accent.
    expect(String(toggle[0].props.className)).toContain('text-accent-400')
    ;(toggle[0].props.onClick as (e: { detail: number }) => void)({ detail: 1 })
    expect(stand.setters).toContainEqual([false])
    expect(stand.loadPacks).not.toHaveBeenCalled()
  })

  it('the empty drawer’s "Get stickers →" opens the list with a refresh', () => {
    const get = buttons(empty, 'sticker').filter((b) => /^Get .+ →$/.test(textOf(b.props.children)))
    expect(get.map((b) => textOf(b.props.children))).toEqual(['Get stickers →'])
    expect(stand.loadPacks).not.toHaveBeenCalled()
    ;(get[0].props.onClick as () => void)()
    expect(stand.loadPacks.mock.calls).toEqual([[true]])
    expect(stand.setters).toContainEqual([true])
  })

  it('the list that opens itself on an empty library asks nothing', () => {
    buttons(empty)
    // It did open itself (the latch's setters ran during the render) ...
    expect(stand.setters).toContainEqual([true])
    // ... and nothing was loaded, let alone refreshed.
    expect(stand.loadPacks).not.toHaveBeenCalled()
  })
})
