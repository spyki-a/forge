import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { CATALOG_VERSION, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { FONTS_WITH_LIBRARY } from '@shared/captions/libraryFonts'
import { MORE_WITH_LIBRARY, SELECT_A_CLIP_FIRST } from '@shared/transitions/builtIn'
import { emptyProject, type Clip } from '@shared/timeline'

/*
 * Fine-tuning Round 8, the Library's own items, with the Library run by a
 * small stand-in for React's hooks: state kept between renders, effects run
 * after a render when their inputs change, and their cleanups run when they
 * run again or on unmount. The stores are the real ones, read through plain
 * selectors, with a fake bridge; nothing is drawn.
 *
 *   item 6: one sound at a time (a stand-in for Audio);
 *   item 7: an empty drawer's own line, a search that empties it, no folder;
 *   item 14: a library wipe applied by a click; one font tile per family;
 *   item 18: a failed scan is asked again only by Rescan.
 */

interface Slot {
  deps?: unknown[]
  value?: unknown
  cleanup?: (() => void) | void
}
interface Ctx {
  slots: unknown[]
  i: number
  dirty: boolean
  pending: (() => void)[]
}
const rt = vi.hoisted(() => ({ ctx: null as unknown }))

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  const ctx = (): Ctx => rt.ctx as Ctx
  const changed = (a: unknown[] | undefined, b: unknown[] | undefined): boolean =>
    !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]))
  const memo = (make: () => unknown, deps?: unknown[]): unknown => {
    const c = ctx()
    const i = c.i++
    const prev = c.slots[i] as Slot | undefined
    if (prev && !changed(prev.deps, deps)) return prev.value
    const value = make()
    c.slots[i] = { deps, value }
    return value
  }
  const effect = (run: () => (() => void) | void, deps?: unknown[]): void => {
    const c = ctx()
    const i = c.i++
    const prev = c.slots[i] as Slot | undefined
    if (prev && !changed(prev.deps, deps)) return
    c.slots[i] = { deps, cleanup: prev?.cleanup }
    c.pending.push(() => {
      const slot = c.slots[i] as Slot
      if (typeof slot.cleanup === 'function') slot.cleanup()
      slot.cleanup = run()
    })
  }
  return {
    ...real,
    useState: (initial: unknown) => {
      const c = ctx()
      const i = c.i++
      if (!(i in c.slots)) c.slots[i] = { value: typeof initial === 'function' ? (initial as () => unknown)() : initial }
      const slot = c.slots[i] as Slot
      return [
        slot.value,
        (next: unknown) => {
          slot.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(slot.value) : next
          c.dirty = true
        }
      ]
    },
    useRef: (current: unknown) => {
      const c = ctx()
      const i = c.i++
      if (!(i in c.slots)) c.slots[i] = { value: { current } }
      return (c.slots[i] as Slot).value
    },
    useMemo: memo,
    useCallback: (fn: unknown, deps?: unknown[]) => memo(() => fn, deps),
    useEffect: effect,
    useLayoutEffect: effect
  }
})

function selectorOver<T extends object>(state: () => T) {
  return (select: (s: T) => unknown) => select(state())
}

vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  return { ...real, useCatalog: Object.assign(selectorOver(() => real.useCatalog.getState()), { getState: real.useCatalog.getState, setState: real.useCatalog.setState }) }
})

vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  return { ...real, usePacks: selectorOver(() => ({ ...real.usePacks.getState(), load: async () => undefined })) }
})

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: Object.assign(selectorOver(() => real.useEditor.getState()), { getState: real.useEditor.getState, setState: real.useEditor.setState, getInitialState: real.useEditor.getInitialState }) }
})

const { Library, EMPTY_DRAWER_LINE, noMatchesLine, SFX_PLAY_TITLE, SFX_STOP_TITLE } = await import('../../src/renderer/src/components/Library')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { useEditor } = await import('../../src/renderer/src/store')

/* ------------------------------------------------------------ the runner */

interface Mounted {
  tree: () => ReactNode
  render: () => void
  unmount: () => void
}

function mount(props: { initialKind?: string } = {}): Mounted {
  const c: Ctx = { slots: [], i: 0, dirty: false, pending: [] }
  let tree: ReactNode = null
  const render = (): void => {
    for (let n = 0; n < 20; n++) {
      c.dirty = false
      c.i = 0
      c.pending = []
      rt.ctx = c
      tree = (Library as (p: { initialKind?: string }) => ReactNode)(props)
      rt.ctx = null
      for (const run of c.pending) run()
      if (!c.dirty) return
    }
    throw new Error('the Library kept setting state')
  }
  render()
  return {
    tree: () => tree,
    render,
    unmount: () => {
      for (const slot of c.slots as (Slot | undefined)[]) if (slot && typeof slot.cleanup === 'function') slot.cleanup()
    }
  }
}

type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>
const elements = (node: ReactNode): El[] => {
  if (Array.isArray(node)) return node.flatMap((n) => elements(n as ReactNode))
  if (!isValidElement(node)) return []
  const el = node as El
  return [el, ...elements(el.props.children)]
}
/** The text the Library's own elements write (not its children components'), one line per element that holds text. */
const texts = (node: ReactNode): string[] =>
  elements(node)
    .filter((el) => typeof el.type === 'string')
    .map((el) => {
      const own = (n: ReactNode): string =>
        Array.isArray(n) ? n.map(own).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : isValidElement(n) && (n.type as unknown) === Symbol.for('react.fragment') ? own((n.props as { children?: ReactNode }).children) : ''
      return own(el.props.children).trim()
    })
    .filter((t) => t !== '')
const allText = (m: Mounted): string => texts(m.tree()).join('\n')
const chip = (m: Mounted, label: string): El => {
  const found = elements(m.tree()).find((el) => el.type === 'button' && Array.isArray(el.props.children) && el.props.children[0] === label)
  if (!found) throw new Error(`no ${label} chip`)
  return found
}
const press = (m: Mounted, el: El): void => {
  ;(el.props.onClick as () => void)()
  m.render()
}
const search = (m: Mounted, words: string): void => {
  const box = elements(m.tree()).find((el) => el.type === 'input')!
  ;(box.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: words } })
  m.render()
}
/** The Library's tiles (its child components), with their props. */
const tiles = (m: Mounted): El[] => elements(m.tree()).filter((el) => typeof el.type === 'function' && 'entry' in el.props && 'onPlay' in el.props)

/* ------------------------------------------------------------- fixtures */

const ROOT = '/Users/someone/Library/Application Support/3dit/assets'
const catalogOf = (entries: CatalogEntry[]): AssetCatalog => ({ version: CATALOG_VERSION, generatedAt: '2026-12-19T00:00:00.000Z', scannedFrom: ROOT, entries })
const sound = (n: number): CatalogEntry => ({ id: `sfx:${n}`, kind: 'sfx', name: `sound ${n}`, file: `sfx/sound-${n}.wav`, tags: [], meta: {} as CatalogEntry['meta'] })
const mask: CatalogEntry = { id: 'transition:x', kind: 'transition', name: 'Ink blot', file: 'transitions/x.png', tags: [], meta: {} as CatalogEntry['meta'] }
const font = (file: string, family: string): CatalogEntry => ({ id: `font:${file}`, kind: 'font', name: family, file: `fonts/${file}`, tags: [family], meta: { family } as CatalogEntry['meta'] })

class FakeAudio {
  static made: FakeAudio[] = []
  paused = true
  listeners: Record<string, (() => void)[]> = {}
  constructor(public src: string) {
    FakeAudio.made.push(this)
  }
  play(): Promise<void> {
    this.paused = false
    return Promise.resolve()
  }
  pause(): void {
    this.paused = true
  }
  addEventListener(type: string, fn: () => void): void {
    ;(this.listeners[type] ??= []).push(fn)
  }
}

const assetCatalog = vi.fn()

beforeEach(() => {
  FakeAudio.made = []
  assetCatalog.mockReset()
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('window', { forge: { assetCatalog } })
  useEditor.setState(useEditor.getInitialState())
  useCatalog.setState({ catalog: catalogOf([]), root: ROOT, exists: true, loading: false, error: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/* ---------------------------------------------------------------- item 6 */

describe('one sound at a time (Round 8 item 6)', () => {
  beforeEach(() => useCatalog.setState({ catalog: catalogOf([sound(1), sound(2)]) }))
  const row = (m: Mounted, n: number): El => tiles(m).find((t) => (t.props.entry as CatalogEntry).id === `sfx:${n}`)!
  const playRow = (m: Mounted, n: number): void => {
    ;(row(m, n).props.onPlay as () => void)()
    m.render()
  }

  it('a second sound stops the first; a second click on the playing row stops it', () => {
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    expect(FakeAudio.made).toHaveLength(1)
    expect(FakeAudio.made[0].paused).toBe(false)
    expect(row(m, 1).props.playing).toBe(true)
    expect(useEditor.getState().audition?.name).toBe('sound 1')
    playRow(m, 2)
    expect(FakeAudio.made).toHaveLength(2)
    expect(FakeAudio.made[0].paused).toBe(true)
    expect(FakeAudio.made[1].paused).toBe(false)
    expect([row(m, 1).props.playing, row(m, 2).props.playing]).toEqual([false, true])
    playRow(m, 2)
    expect(FakeAudio.made).toHaveLength(2)
    expect(FakeAudio.made[1].paused).toBe(true)
    expect(row(m, 2).props.playing).toBe(false)
  })

  it('switching drawer stops it', () => {
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    press(m, chip(m, 'Stickers'))
    expect(FakeAudio.made[0].paused).toBe(true)
  })

  it('leaving the Library stops it and ends the audition', () => {
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    m.unmount()
    expect(FakeAudio.made[0].paused).toBe(true)
    expect(useEditor.getState().audition).toBeNull()
  })

  it('the audition ending elsewhere (the dock’s X) stops it', () => {
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    useEditor.getState().setAudition(null)
    m.render()
    expect(FakeAudio.made[0].paused).toBe(true)
    expect(row(m, 1).props.playing).toBe(false)
  })

  it('a sound that ends is no longer shown playing', () => {
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    for (const fn of FakeAudio.made[0].listeners.ended ?? []) fn()
    m.render()
    expect(row(m, 1).props.playing).toBe(false)
  })

  it('while a row plays it shows a square titled Stop; otherwise a triangle titled as before', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const m = mount({ initialKind: 'sfx' })
    playRow(m, 1)
    // The tile run in a hook context of its own, and what it returns drawn by React's server renderer.
    const drawn = (t: El): string => {
      rt.ctx = { slots: [], i: 0, dirty: false, pending: [] } satisfies Ctx
      try {
        return renderToStaticMarkup((t.type as (p: unknown) => ReactElement)(t.props))
      } finally {
        rt.ctx = null
      }
    }
    const one = drawn(row(m, 1))
    const two = drawn(row(m, 2))
    expect(SFX_STOP_TITLE).toBe('Stop')
    expect(SFX_PLAY_TITLE).toBe('Play and show in the trimmer')
    expect(one).toContain(`title="${SFX_STOP_TITLE}"`)
    expect(one).toContain('>■</span>')
    expect(one).not.toContain('▶')
    expect(two).toContain(`title="${SFX_PLAY_TITLE}"`)
    expect(two).toContain('>▶</span>')
  })
})

/* ---------------------------------------------------------------- item 7 */

describe('an empty drawer, an empty search, and no folder (Round 8 item 7)', () => {
  const drawers: [string, string][] = [
    ['font', FONTS_WITH_LIBRARY],
    ['prop', 'The props that come with 3dit are missing from this copy. Install 3dit again to bring them back.'],
    ['sticker', 'Emoji come with the asset library.'],
    ['transition', MORE_WITH_LIBRARY],
    ['title', 'Titles come with the asset library.'],
    ['sfx', 'Sounds come with the asset library.']
  ]

  it('each empty drawer says where its files come from, with its Get button (sounds for SFX); Props, whose files are the app’s own, has none', () => {
    // A library holding one sound in another drawer: not empty, so the pack list stays closed and Get shows.
    for (const [kind, line] of drawers) {
      useCatalog.setState({ catalog: catalogOf(kind === 'sfx' ? [mask] : [sound(1)]) })
      const m = mount({ initialKind: kind })
      const shown = texts(m.tree())
      expect(EMPTY_DRAWER_LINE[kind as keyof typeof EMPTY_DRAWER_LINE], kind).toBe(line)
      expect(shown, kind).toContain(line)
      const noun = { font: 'fonts', sticker: 'stickers', transition: 'transitions', title: 'titles', sfx: 'sounds' }[kind]
      expect(shown.filter((t) => /^Get\b.*→$/.test(t)), kind).toEqual(noun ? [`Get ${noun} →`] : [])
    }
  })

  it('reads "Get sounds →" on SFX, never "Get sfx →"', () => {
    useCatalog.setState({ catalog: catalogOf([mask]) })
    const shown = allText(mount({ initialKind: 'sfx' }))
    expect(shown).toContain('Get sounds →')
    expect(shown).not.toContain('Get sfx')
  })

  it('a search that empties a drawer says so, with the words and the drawer, and nothing under it', () => {
    for (const [kind, label] of [['sticker', 'Stickers'], ['sfx', 'SFX'], ['font', 'Fonts'], ['transition', 'Transitions'], ['graphic', 'Graphics']] as const) {
      useCatalog.setState({ catalog: catalogOf([sound(1)]) })
      const m = mount({ initialKind: kind })
      search(m, '  zzzz  ')
      const shown = texts(m.tree())
      expect(shown, kind).toContain(`No matches for "zzzz" in ${label}.`)
      expect(noMatchesLine('zzzz', label)).toBe(`No matches for "zzzz" in ${label}.`)
      expect(shown.filter((t) => t.startsWith('Get ')), kind).toEqual([])
      for (const [, line] of drawers) expect(shown, kind).not.toContain(line)
    }
  })

  it('a search on Transitions that matched a built-in did not empty it: more come with the library, as before', () => {
    useCatalog.setState({ catalog: catalogOf([sound(1)]) })
    const m = mount({ initialKind: 'transition' })
    search(m, 'fade')
    expect(texts(m.tree())).toContain(MORE_WITH_LIBRARY)
    expect(allText(m)).not.toContain('No matches')
  })

  it('shows no folder path and no "Looked in" in any drawer, empty or searched, list open or closed', () => {
    for (const catalog of [catalogOf([]), catalogOf([sound(1)])]) {
      for (const kind of ['font', 'prop', 'sticker', 'transition', 'title', 'sfx', 'graphic']) {
        for (const words of ['', 'zzzz']) {
          useCatalog.setState({ catalog })
          const m = mount({ initialKind: kind })
          if (words) search(m, words)
          const shown = allText(m)
          expect(shown, `${kind} ${words}`).not.toContain('Looked in')
          expect(shown, `${kind} ${words}`).not.toContain(ROOT)
          expect(shown, `${kind} ${words}`).not.toContain('Application Support')
          expect(shown, `${kind} ${words}`).not.toContain('Nothing here.')
        }
      }
    }
  })
})

/* --------------------------------------------------------------- item 14 */

describe('a library wipe clicked, and one font tile per family (Round 8 item 14)', () => {
  const clip = (id: string): Clip => ({
    id, assetId: 'a', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  })
  /** The library wipe's tile, run in a hook context of its own: what it draws. */
  const drawnMask = (m: Mounted): El => {
    const tile = tiles(m).find((t) => (t.props.entry as CatalogEntry).id === mask.id)!
    rt.ctx = { slots: [], i: 0, dirty: false, pending: [] } satisfies Ctx
    try {
      return (tile.type as (p: unknown) => El)(tile.props)
    } finally {
      rt.ctx = null
    }
  }
  /** The tile pressed: its own onClick, as a person's click reaches it. */
  const pressMask = (m: Mounted): void => (drawnMask(m).props.onClick as () => void)()

  it('applies it to the selected clip and says so, as a built-in’s click does', () => {
    useCatalog.setState({ catalog: catalogOf([mask]) })
    const setTransition = vi.fn()
    useEditor.setState({ project: { ...emptyProject(), clips: [clip('c1')] }, selectedClipId: 'c1', setTransition })
    const m = mount({ initialKind: 'transition' })
    pressMask(m)
    expect(setTransition.mock.calls).toEqual([['c1', mask.id]])
    expect(useEditor.getState().notices.map((n) => n.text)).toContain('Ink blot applied')
  })

  it('with no clip selected says to select one first and applies nothing', () => {
    useCatalog.setState({ catalog: catalogOf([mask]) })
    const setTransition = vi.fn()
    useEditor.setState({ project: { ...emptyProject(), clips: [clip('c1')] }, selectedClipId: null, setTransition })
    const m = mount({ initialKind: 'transition' })
    pressMask(m)
    expect(setTransition).not.toHaveBeenCalled()
    expect(useEditor.getState().notices.map((n) => n.text)).toContain(SELECT_A_CLIP_FIRST)
  })

  it('draws the tile clickable and titled as a built-in, after its name', () => {
    useCatalog.setState({ catalog: catalogOf([mask]) })
    const drawn = drawnMask(mount({ initialKind: 'transition' }))
    expect(drawn.props['data-library-transition']).toBe(mask.id)
    expect(drawn.props.title).toBe('Ink blot: click to apply it to the selected clip, or drag onto a clip')
    expect(typeof drawn.props.onClick).toBe('function')
  })

  it('shows one tile per font family, the family’s first file, and counts families; the catalogue keeps every file', () => {
    const entries = [font('Kanit-Black.ttf', 'Kanit'), font('Kanit-ExtraBold.ttf', 'Kanit'), font('Poppins-Black.ttf', 'Poppins'), font('Poppins-ExtraBold.ttf', 'Poppins')]
    useCatalog.setState({ catalog: catalogOf(entries) })
    const m = mount({ initialKind: 'font' })
    expect(tiles(m).map((t) => (t.props.entry as CatalogEntry).id)).toEqual(['font:Kanit-Black.ttf', 'font:Poppins-Black.ttf'])
    const fontsChip = chip(m, 'Fonts')
    expect(elements(fontsChip.props.children).map((el) => el.props.children)).toEqual([2])
    expect(useCatalog.getState().catalog!.entries).toHaveLength(4)
  })
})

/* --------------------------------------------------------------- item 18 */

describe('a failed scan is asked again only by Rescan (Round 8 item 18)', () => {
  it('asks once on opening, not again however often it draws, and once more on Rescan', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      assetCatalog.mockImplementation(async () => {
        throw new Error('census: the scan failed')
      })
      useCatalog.setState({ catalog: null, loading: false, error: null })
      const m = mount()
      // Over a minute of the Library open, drawn again whenever the store moved.
      for (let n = 0; n < 30; n++) {
        await vi.advanceTimersByTimeAsync(2000)
        m.render()
      }
      expect(assetCatalog).toHaveBeenCalledTimes(1)
      expect(useCatalog.getState().error).not.toBeNull()
      expect(allText(m)).toContain(useCatalog.getState().error!)
      expect(error).toHaveBeenCalledTimes(1)
      const rescan = elements(m.tree()).find((el) => el.props.title === 'Rescan the asset library')!
      press(m, rescan)
      for (let n = 0; n < 10; n++) {
        await vi.advanceTimersByTimeAsync(2000)
        m.render()
      }
      expect(assetCatalog).toHaveBeenCalledTimes(2)
      expect(error).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('still asks on opening when no scan has failed', async () => {
    assetCatalog.mockImplementation(async () => ({ catalog: catalogOf([]), root: ROOT, exists: true }))
    useCatalog.setState({ catalog: null, loading: false, error: null })
    mount()
    await Promise.resolve()
    expect(assetCatalog).toHaveBeenCalledTimes(1)
  })
})

/* ---------------------------------------------------------- items 2, 7 */

describe('the words of the Library and Transitions tiles (Round 8 items 2 and 7)', () => {
  it('the package button, the Library tile and the Transitions tile say what they do, with no em dash', async () => {
    const { SHELF_TOOLS } = await import('../../src/renderer/src/components/shelf/tools')
    const m = mount()
    const packages = elements(m.tree()).filter((el) => el.type === 'button' && String(el.props.title ?? '').startsWith('Asset packs'))
    expect(packages.map((el) => el.props.title)).toEqual(['Asset packs: get or remove the asset library'])
    const hint = (id: string): string | undefined => SHELF_TOOLS.find((t) => t.id === id)?.hint
    expect(hint('library')).toBe('Stickers, props, transitions, titles, sounds, fonts and graphics. Props can also be placed on spoken words')
    expect(hint('transitions')).toBe('Wipes and blends: click one for the selected clip, or drag it onto a clip')
    for (const words of [packages[0].props.title, hint('library'), hint('transitions')]) expect(String(words)).not.toContain('—')
  })

  it('still opens on Stickers (the owner’s choice)', () => {
    useCatalog.setState({ catalog: catalogOf([sound(1)]) })
    expect(texts(mount().tree())).toContain('Emoji come with the asset library.')
  })
})
