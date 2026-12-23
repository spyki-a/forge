import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CATALOG_VERSION, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { PROP_RULE } from '@shared/automation/apply'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { BUILT_IN_MANIFEST, type PackListing } from '@shared/assets/pack'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { pageWindow } from './pageWindow'

/*
 * Place props on spoken words, in the Library's Props drawer (UI round 1,
 * decisions U13 and U22). It was a tile of its own; tools/Props3d.tsx is
 * mounted whole over the pictures, on that drawer alone, with a library or
 * none, and not while words are searched. And its two buttons hold still: a
 * double-click is one press, and no press brings another control under it.
 *
 * The Library and everything in it run for real over cardRunner.ts's hooks and
 * the real stores.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const selectorOver = <S,>(store: { getState: () => S }) => Object.assign((select: (s: S) => unknown) => select(store.getState()), store)
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: selectorOver({ ...real.useEditor }) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  return { ...real, useCatalog: selectorOver({ ...real.useCatalog }) }
})
vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  return { ...real, usePacks: selectorOver({ ...real.usePacks }) }
})

const { EMPTY_DRAWER_LINE, PROPS_CHIP_TITLE } = await import('../../src/renderer/src/components/Library')
const { LibraryPanel, TransitionsPanel } = await import('../../src/renderer/src/components/shelf/panels')
const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { usePacks } = await import('../../src/renderer/src/packs')

/* ------------------------------------------------------------- fixtures */

const catalogOf = (entries: CatalogEntry[]): AssetCatalog => ({ version: CATALOG_VERSION, generatedAt: '', scannedFrom: '', entries })
const entry = (kind: CatalogEntry['kind'], name: string): CatalogEntry => ({ id: `${kind}:${name}`, kind, name, file: `${kind}/${name}.png`, tags: [], meta: {} as CatalogEntry['meta'] })
const PROPS = [entry('prop', 'flame'), entry('prop', 'rocket')]
const talk: MediaAsset = { id: 'talk', path: '/v/talk.mov', name: 'talk.mov', kind: 'video', durationFrames: 600, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
const said: Transcript = {
  assetId: 'talk', language: 'en', model: 'test', durationMs: 20_000,
  words: [{ index: 0, text: 'rocket', startMs: 1000, endMs: 1500, confidence: null }], segments: []
}
const clip = (id: string, trackId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId: 'talk', trackId, start, duration: 30, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** A talk and `n` props placed on it by the rule, one prop picture the person dragged in themselves, and a shot One photo made. */
const placed = (n: number): void =>
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [talk],
      transcripts: { talk: said },
      clips: [
        clip('talk', 'v1', 0, { duration: 600 }),
        clip('mine', 'v2', 500),
        clip('shot', 'v1', 700, { generatedBy: { rule: ONE_PHOTO_RULE, reason: 'the bar' } }),
        ...Array.from({ length: n }, (_, i) => clip(`p${i}`, 'v2', i * 30, { generatedBy: { rule: PROP_RULE, reason: `word ${i}` } }))
      ]
    }
  })

/** The page's own window listeners, which hear a press before anything in the tree. */
let page = pageWindow()
beforeEach(() => {
  page = pageWindow()
  vi.stubGlobal('window', {
    ...page.window,
    forge: {
      assetCatalog: async () => ({ catalog: catalogOf([]), root: '', exists: true }),
      assetPacks: () => new Promise(() => undefined),
      onPackProgress: () => () => undefined
    }
  })
  useEditor.setState(useEditor.getInitialState())
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog: catalogOf(PROPS), exists: true })
  usePacks.setState(usePacks.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

/* ------------------------------------------------------------ the runner */

/** The block's height as the page would measure it. */
let height = 0
const open = (Panel: typeof LibraryPanel = LibraryPanel): Mounted =>
  mountTree(createElement(Panel), (el) => ('data-props-block' in el.props ? { get offsetHeight() { return height } } : null))
const CHIPS = ['Fonts', 'Props', 'Stickers', 'Transitions', 'Titles', 'SFX', 'Graphics']
const isChip = (el: El): boolean => el.type === 'button' && Array.isArray(el.props.children) && CHIPS.includes(el.props.children[0] as string)
const chips = (m: Mounted): El[] => m.all().filter(isChip)
function press(m: Mounted, label: string): void {
  const found = chips(m).filter((el) => (el.props.children as unknown[])[0] === label)
  expect(found, label).toHaveLength(1)
  fire(m, found[0], 'onClick')
}
const search = (m: Mounted, value: string): void =>
  fire(m, m.all().find((el) => el.props.placeholder === 'Search the library')!, 'onChange', { target: { value } })
const blocks = (m: Mounted): El[] => m.all().filter((el) => 'data-props-block' in el.props)
const propsDrawer = (Panel?: typeof LibraryPanel): Mounted => {
  const m = open(Panel)
  press(m, 'Props')
  return m
}
/** Where the first element that passes stands in the document; every anchor is required to be there. */
function at(m: Mounted, what: string, test: (el: El) => boolean): number {
  const i = m.all().findIndex(test)
  expect(i, what).toBeGreaterThan(-1)
  return i
}
const says = (words: string) => (el: El): boolean => el.type !== 'button' && wordsOf(el.props.children) === words
const button = (m: Mounted, ...words: string[]): El => {
  const found = m.all().filter((el) => el.type === 'button' && words.includes(wordsOf(el.props.children)))
  expect(found, words.join(' / ')).toHaveLength(1)
  return found[0]
}
const main = (m: Mounted): El => button(m, 'Place props', 'Regenerate')
/** The row the two buttons stand in: their one parent. */
const row = (m: Mounted): El => {
  const found = m.all().filter((el) => 'onClickCapture' in el.props)
  expect(found).toHaveLength(1)
  const kids = found[0].props.children as unknown[]
  expect(kids).toHaveLength(2)
  expect(kids).toEqual([main(m), button(m, 'Clear')])
  return found[0]
}
/** A click on a button in the row as the page sends it: from the window down through the row, either of which may stop it there. */
function click(m: Mounted, el: El, detail: number): void {
  if (!page.press(detail)) return
  let stopped = false
  fire(m, row(m), 'onClickCapture', { detail, stopPropagation: () => (stopped = true) })
  if (!stopped && !el.props.disabled) fire(m, el, 'onClick', { detail })
}
const ruled = (): string[] => useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === PROP_RULE).map((c) => c.id)

/* ------------------------------------------------------- which drawer */

describe('Place props is in the Props drawer and in no other', () => {
  it.each([['the Library tile', LibraryPanel], ['the Transitions tile', TransitionsPanel]])('from %s: not where it opens, once on Props, on no other drawer', (_name, Panel) => {
    const m = open(Panel)
    expect(chips(m)).toHaveLength(CHIPS.length)
    expect(blocks(m)).toHaveLength(0)
    for (const label of [...CHIPS, 'Props']) {
      press(m, label)
      expect(blocks(m), label).toHaveLength(label === 'Props' ? 1 : 0)
    }
  })

  it('is there while the catalogue is still loading, and when the scan failed', () => {
    useCatalog.setState({ catalog: null, loading: true })
    expect(blocks(propsDrawer())).toHaveLength(1)
    useCatalog.setState({ catalog: null, loading: false, error: 'census' })
    expect(blocks(propsDrawer())).toHaveLength(1)
  })

  it('the Props chip says what else its drawer does, and no other chip has a tooltip', () => {
    const titled = chips(open()).filter((el) => el.props.title !== undefined)
    expect(titled.map((el) => [(el.props.children as unknown[])[0], el.props.title])).toEqual([['Props', PROPS_CHIP_TITLE]])
    expect(PROPS_CHIP_TITLE).toBe('Props, and placing them on the words you say')
  })
})

describe('where it stands in the drawer', () => {
  it('over the pictures, when there are props', () => {
    const m = propsDrawer()
    const pictures = m.all().filter((el) => String(el.props.title ?? '').endsWith('drag onto the timeline'))
    expect(pictures).toHaveLength(PROPS.length)
    const first = m.all().indexOf(pictures[0])
    expect(at(m, 'the block', (el) => el === blocks(m)[0])).toBeLessThan(first)
    expect(at(m, 'its button', (el) => el === main(m))).toBeLessThan(first)
  })

  it('under the empty drawer’s line and its Get props, and the library is asked for once', () => {
    // A sound: the library is not empty, so the pack list stays shut and Get props shows.
    useCatalog.setState({ catalog: catalogOf([entry('sfx', 'whoosh')]) })
    const m = propsDrawer()
    const block = m.all().indexOf(blocks(m)[0])
    expect(at(m, 'Get props', (el) => el.type === 'button' && wordsOf(el.props.children) === 'Get props →')).toBeLessThan(block)
    const markup = renderToStaticMarkup(m.all()[0])
    expect(markup.split('come with the asset library').length - 1).toBe(1)
    expect(markup.indexOf(EMPTY_DRAWER_LINE.prop)).toBeGreaterThan(-1)
    expect(markup).not.toContain('Get it in the Library tile')
  })

  it('under the pack list, which opens itself on an empty library', () => {
    useCatalog.setState({ catalog: catalogOf([]) })
    const m = propsDrawer()
    expect(at(m, 'the pack list', says('Asset packs'))).toBeLessThan(m.all().indexOf(blocks(m)[0]))
    // Asked for once here too: the drawer's line, and none of the block's.
    expect(renderToStaticMarkup(m.all()[0]).split('come with the asset library').length - 1).toBe(1)
  })

  it('goes while something is typed in the search box, and comes back when it is empty; spaces are nothing typed', () => {
    const m = propsDrawer()
    for (const [typed, there] of [['fla', 0], ['zzz', 0], ['', 1], ['   ', 1], ['  r ', 0], ['', 1]] as const) {
      search(m, typed)
      expect(blocks(m), JSON.stringify(typed)).toHaveLength(there)
    }
  })
})

/* ------------------------------------------------------------ the words */

describe('its words', () => {
  it('says what it does, how many are placed, and why, in a list of its own height', () => {
    placed(14)
    const m = propsDrawer()
    expect(m.all().filter(says('Place props on spoken words')).length).toBeGreaterThan(0)
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el.props.children))).toContain(
      'A prop appears when its word is spoken in a transcribed clip: fire on “flame”, a rocket on “launch”.'
    )
    expect(m.all().some(says('14 placed. They are ordinary clips: move, trim or delete any of them.'))).toBe(true)
    expect(wordsOf(blocks(m)[0])).not.toMatch(/—|3D/)
    const [reasons] = m.all().filter((el) => 'data-props-reasons' in el.props)
    expect((reasons.props.children as unknown[]).length).toBe(12)
    expect(String(reasons.props.className).split(' ')).toEqual(expect.arrayContaining(['max-h-24', 'overflow-y-auto']))
  })
})

/* --------------------------------------------------------- an old project */

describe('an old project on a computer with no library', () => {
  it('can still be cleared: exactly the rule’s clips go, in one Undo step', () => {
    useCatalog.setState({ catalog: catalogOf([]) })
    placed(3)
    const { project, past } = useEditor.getState()
    const m = propsDrawer()
    expect(main(m).props.disabled).toBe(true)
    const clear = button(m, 'Clear')
    expect(clear.props.disabled).toBeFalsy()
    expect(clear.props.className).not.toContain('invisible')
    click(m, clear, 1)
    expect(ruled()).toEqual([])
    expect(useEditor.getState().project.clips.map((c) => c.id)).toEqual(['talk', 'mine', 'shot'])
    expect(useEditor.getState().past).toHaveLength(past.length + 1)
    expect(useEditor.getState().past.at(-1)).toBe(project)
  })
})

/* ------------------------------------------------- the buttons hold still */

describe('the buttons hold still (U22)', () => {
  const applyPropRule = vi.fn(async () => undefined)
  const clearPropRule = vi.fn()
  beforeEach(() => {
    applyPropRule.mockClear()
    clearPropRule.mockClear()
    useEditor.setState({ applyPropRule, clearPropRule })
  })
  /** Let the run come home, so the button is not greyed by it. */
  const settle = async (m: Mounted): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
    m.render()
  }

  it.each([['Place props', 0], ['Regenerate', 3], ['Clear', 3]] as const)('%s takes the first click of a burst and a key, and no later click', async (words, n) => {
    placed(n)
    const m = propsDrawer()
    const [mine, other] = words === 'Clear' ? [clearPropRule, applyPropRule] : [applyPropRule, clearPropRule]
    for (const [detail, runs] of [[1, 1], [2, 1], [3, 1], [1, 2], [0, 3], [2, 3]]) {
      click(m, button(m, words), detail)
      await settle(m)
      expect(mine, `detail ${detail}`).toHaveBeenCalledTimes(runs)
    }
    expect(other).not.toHaveBeenCalled()
  })

  it('neither button takes the second click of a burst that began outside the row', () => {
    placed(3)
    const m = propsDrawer()
    expect(page.listening()).toBe(0)
    click(m, main(m), 2)
    click(m, button(m, 'Clear'), 2)
    expect(applyPropRule).not.toHaveBeenCalled()
    expect(clearPropRule).not.toHaveBeenCalled()
  })

  it('a double-click on Clear clears, and does not place them again', () => {
    useEditor.setState({ clearPropRule: useEditor.getInitialState().clearPropRule })
    placed(3)
    const m = propsDrawer()
    click(m, button(m, 'Clear'), 1)
    expect(ruled()).toEqual([])
    // Wherever the second click lands in that row.
    click(m, main(m), 2)
    click(m, button(m, 'Clear'), 2)
    expect(applyPropRule).not.toHaveBeenCalled()
  })

  it('the rest of a double-click on Clear does nothing outside the row either: with a placed prop selected the dock closes and the drawer slides', () => {
    useEditor.setState({ clearPropRule: useEditor.getInitialState().clearPropRule })
    useCatalog.setState({ catalog: catalogOf([]) })
    const install = vi.fn(async () => undefined)
    usePacks.setState({
      loaded: true,
      install,
      packs: [{ ...BUILT_IN_MANIFEST.packs[0], state: { kind: 'available' } } as PackListing]
    })
    placed(3)
    useEditor.getState().select('p0')
    const m = propsDrawer()
    const get = (): El => m.all().find((el) => el.type === 'button' && wordsOf(el.props.children).startsWith('Get'))!
    /** A press on the pack's Get, as the page sends it. */
    const pressGet = (detail: number): boolean => {
      const heard = page.press(detail)
      if (heard) fire(m, get(), 'onClick', { detail })
      return heard
    }
    click(m, button(m, 'Clear'), 1)
    expect(ruled()).toEqual([])
    expect(pressGet(2)).toBe(false)
    expect(pressGet(3)).toBe(false)
    expect(install).not.toHaveBeenCalled()
    // A press of its own is heard, and so is the double-click it may start: nothing is held after it.
    expect(pressGet(1)).toBe(true)
    expect(pressGet(2)).toBe(true)
    expect(install).toHaveBeenCalledTimes(2)
    expect(page.listening()).toBe(0)
    // A key ends it as well, and a key on the row's own button starts none.
    placed(3)
    m.render()
    click(m, button(m, 'Clear'), 1)
    expect(page.listening()).toBeGreaterThan(0)
    page.press(0)
    expect(page.listening()).toBe(0)
    click(m, button(m, 'Clear'), 0)
    expect(page.listening()).toBe(0)
  })

  it('Clear keeps its place with nothing to clear, out of sight and out of reach, so neither button ever takes the other’s', () => {
    const faces = [0, 3].map((n) => {
      placed(n)
      const m = propsDrawer()
      return { row: row(m).props.className, main: main(m).props.className, clear: String(button(m, 'Clear').props.className).split(' ') }
    })
    expect(faces[0].row).toBe(faces[1].row)
    expect(faces[0].main).toBe(faces[1].main)
    // visibility: hidden keeps the box, and takes no click, no focus and no reader.
    expect(faces[0].clear).toContain('invisible')
    expect(faces[1].clear).not.toContain('invisible')
    expect(faces[0].clear.filter((c) => c && c !== 'invisible')).toEqual(faces[1].clear.filter(Boolean))
  })

  it('has every line that comes and goes under the row, never over it', () => {
    const over = (set: () => void): string[] => {
      set()
      const m = propsDrawer()
      const inside = m.all().slice(m.all().indexOf(blocks(m)[0]), m.all().indexOf(row(m)))
      return inside.map((el) => `${String(el.type)} ${wordsOf(el.props.children)}`).slice(2)
    }
    const quiet = over(() => placed(0))
    expect(quiet.length).toBeGreaterThan(5)
    expect(over(() => placed(12))).toEqual(quiet)
    expect(over(() => useEditor.setState({ reelBuilding: true, reelMaker: 'One photo' }))).toEqual(quiet)
    expect(over(() => useEditor.setState({ project: emptyProject() }))).toEqual(quiet)
  })

  it('keeps the height it was pressed at until the pointer leaves, so a drawer scrolled to its end does not slide', () => {
    useEditor.setState({ clearPropRule: useEditor.getInitialState().clearPropRule })
    placed(3)
    const m = propsDrawer()
    const kept = (): unknown => (blocks(m)[0].props.style as { minHeight: unknown }).minHeight
    expect(kept()).toBe(0)
    height = 341
    click(m, button(m, 'Clear'), 1)
    expect(kept()).toBe(341)
    // The second click of that double-click changes nothing.
    height = 200
    click(m, button(m, 'Clear'), 2)
    expect(kept()).toBe(341)
    fire(m, blocks(m)[0], 'onPointerLeave')
    expect(kept()).toBe(0)
    // A key moves no pointer, so there is nothing to keep still.
    click(m, main(m), 0)
    expect(kept()).toBe(0)
  })
})
