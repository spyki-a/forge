import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { APP_PROP_FILES, APP_PROP_GROUPS, CATALOG_VERSION, appPropGroup, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { PROPS_MISSING, PROP_RULE } from '@shared/automation/apply'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { BUILT_IN_MANIFEST, PACK_REFRESH_LABEL, type PackListing } from '@shared/assets/pack'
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
 * And the pictures under the block stand in groups, with the pack list under
 * them (Build 5, U32 and U35).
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
/** The app's own props as the scan lists them: by absolute path, in the list's order, tagged with their group. */
const APP_FOLDER = '/Applications/3dit.app/Contents/Resources/assets/app_props'
const appEntry = (file: string, folder = APP_FOLDER): CatalogEntry => {
  const name = file.replace('.png', '').replace(/_/g, ' ')
  return { ...entry('prop', name), id: `prop:${file}`, file: `${folder}${folder.includes('\\') ? '\\' : '/'}${file}`, tags: [name, '3d', appPropGroup(`app_props/${file}`)!.toLowerCase()] }
}
const APP_ENTRIES = APP_PROP_FILES.map((file) => appEntry(file))
const badge: CatalogEntry = { ...entry('prop', 'holographic badge'), file: 'library/props_3d/holographic_badge_3d.png' }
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
  watches = []
  brought = []
  vi.stubGlobal('IntersectionObserver', StandInObserver)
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
/** Each time the pack list under the pictures is brought into view: how, and how many packs it listed by then. */
let brought: unknown[] = []
const packsBox = { scrollIntoView: (how: unknown) => brought.push([how, usePacks.getState().packs.length]) }
/** The box the drawer's pictures scroll in. */
const isScroller = (el: El): boolean => String(el.props.className ?? '').split(' ').includes('overflow-y-auto')
const scrollerBox = {}
const open = (Panel: typeof LibraryPanel = LibraryPanel): Mounted =>
  mountTree(createElement(Panel), (el) =>
    'data-props-block' in el.props ? { get offsetHeight() { return height } } : 'data-packs-under' in el.props ? packsBox : isScroller(el) ? scrollerBox : null
  )
/** The page's observers of the pack list, which say something only when a test makes them. */
interface Watch {
  how: IntersectionObserverInit
  watched: unknown[]
  live: boolean
  says: (...inView: boolean[]) => void
}
let watches: Watch[] = []
const packWatches = (): Watch[] => watches.filter((w) => w.watched.includes(packsBox))
/** The one that is watching the pack list now. */
const watching = (): Watch => {
  const live = packWatches().filter((w) => w.live)
  expect(live).toHaveLength(1)
  return live[0]
}
/** What the page tells whatever is watching the pack list now. */
const sees = (...inView: boolean[]): void => packWatches().filter((w) => w.live).forEach((w) => w.says(...inView))
class StandInObserver {
  private readonly watch: Watch
  constructor(tell: (records: unknown[]) => void, how: IntersectionObserverInit) {
    this.watch = { how, watched: [], live: true, says: (...inView) => tell(inView.map((isIntersecting) => ({ isIntersecting }))) }
    watches.push(this.watch)
  }
  observe(el: unknown): void {
    this.watch.watched.push(el)
  }
  disconnect(): void {
    this.watch.live = false
  }
}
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
/** The pictures, in the order they are drawn, and each one's name. */
const pictures = (m: Mounted): El[] => m.all().filter((el) => String(el.props.title ?? '').endsWith('drag onto the timeline'))
const nameOf = (el: El): string => String(el.props.title).split(' \u2014 ')[0]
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
    expect(pictures(m)).toHaveLength(PROPS.length)
    const first = m.all().indexOf(pictures(m)[0])
    expect(at(m, 'the block', (el) => el === blocks(m)[0])).toBeLessThan(first)
    expect(at(m, 'its button', (el) => el === main(m))).toBeLessThan(first)
  })

  it('the Prop sounds switch heads the block: on until the project says otherwise, one undo step a press, and nothing the block says moves it', () => {
    placed(3)
    const m = propsDrawer()
    const sw = (): El => {
      const found = m.all().filter((el) => 'data-prop-sounds' in el.props)
      expect(found).toHaveLength(1)
      return found[0]
    }
    const inBlock = m.all().slice(m.all().indexOf(blocks(m)[0]) + 1)
    expect(inBlock.find((el) => el.type === 'button' || says('Place props on spoken words')(el))).toBe(sw())
    expect([sw().props.role, wordsOf(sw().props.children), sw().props.title]).toEqual(['switch', 'Prop sounds', 'Each prop lands with its own sound'])
    for (const [checked, says] of [[true, false], [false, undefined]] as const) {
      expect(sw().props['aria-checked']).toBe(checked)
      const steps = useEditor.getState().past.length
      fire(m, sw(), 'onClick')
      expect(useEditor.getState().project.propSounds).toBe(says)
      expect(useEditor.getState().past.length).toBe(steps + 1)
    }
    expect(sw().props['aria-checked']).toBe(true)
  })

  it('under the empty drawer’s line on a damaged copy: the line says to install the app again, and offers no Get', () => {
    // A sound: the library is not empty, so the pack list stays shut, which is where the other drawers show their Get.
    useCatalog.setState({ catalog: catalogOf([entry('sfx', 'whoosh')]) })
    const m = propsDrawer()
    const line = at(m, 'the line', says('The props that come with 3dit are missing from this copy. Install 3dit again to bring them back.'))
    expect(line).toBeLessThan(m.all().indexOf(blocks(m)[0]))
    expect(EMPTY_DRAWER_LINE.prop).toBe(PROPS_MISSING)
    expect(m.all().filter((el) => el.type === 'button' && wordsOf(el.props.children).startsWith('Get'))).toEqual([])
    const markup = renderToStaticMarkup(m.all()[0])
    expect(markup.split('missing from this copy').length - 1).toBe(1)
    expect(markup).not.toMatch(/come with the asset library|Get it in the Library tile/)
  })

  it('over the pack list, which opens itself on an empty library: the list is under the pictures here, and first on the other drawers', () => {
    for (const listed of [[], APP_ENTRIES]) {
      useCatalog.setState({ catalog: catalogOf(listed) })
      const m = propsDrawer()
      const list = at(m, 'the pack list', says('Asset packs'))
      expect(m.all().filter((el) => el.props['aria-label'] === PACK_REFRESH_LABEL).length, 'one list, not two').toBe(1)
      expect(at(m, 'its button', (el) => el === main(m))).toBeLessThan(list)
      expect(pictures(m)).toHaveLength(listed.length)
      for (const picture of pictures(m)) expect(m.all().indexOf(picture)).toBeLessThan(list)
      press(m, 'Titles')
      expect(at(m, 'the pack list on Titles', says('Asset packs'))).toBeLessThan(m.all().findLastIndex(says(EMPTY_DRAWER_LINE.title)))
    }
  })

  it('and still over it while words are searched', () => {
    useCatalog.setState({ catalog: catalogOf(APP_ENTRIES) })
    const m = propsDrawer()
    search(m, 'fire')
    expect(pictures(m)).toHaveLength(1)
    expect(m.all().indexOf(pictures(m)[0])).toBeLessThan(at(m, 'the pack list', says('Asset packs')))
  })

  it('goes while something is typed in the search box, and comes back when it is empty; spaces are nothing typed', () => {
    const m = propsDrawer()
    for (const [typed, there] of [['fla', 0], ['zzz', 0], ['', 1], ['   ', 1], ['  r ', 0], ['', 1]] as const) {
      search(m, typed)
      expect(blocks(m), JSON.stringify(typed)).toHaveLength(there)
    }
  })
})

/* ------------------------------------------------------------ the groups */

describe('the pictures in their groups (U35)', () => {
  const HEADINGS = ['Hype', 'Reactions', 'Money', 'Ideas', 'Tech', 'Creator', 'Celebrations', 'Food', 'Style', 'Home and shop', 'Nature', 'Life', 'Travel and sport']
  /** What the drawer draws under the block: each heading with the pictures' names after it, up to the next; '' before any heading. */
  const drawn = (m: Mounted): [string, string[]][] => {
    const out: [string, string[]][] = []
    for (const el of m.all()) {
      if ('data-props-group' in el.props) out.push([wordsOf(el.props.children), []])
      else if (pictures(m).includes(el)) {
        if (out.length === 0) out.push(['', []])
        out.at(-1)![1].push(nameOf(el))
      }
    }
    return out
  }
  const show = (...entries: CatalogEntry[]): Mounted => {
    useCatalog.setState({ catalog: catalogOf(entries) })
    return propsDrawer()
  }
  const named = (files: readonly string[]): string[] => files.map((file) => file.replace('.png', '').replace(/_/g, ' '))

  it('the headings in their order, each over its own pictures in theirs, and every picture once', () => {
    const m = show(...APP_ENTRIES)
    const groups = drawn(m)
    expect(groups.map(([heading]) => heading)).toEqual(HEADINGS)
    expect(groups).toEqual(APP_PROP_GROUPS.map((group) => [group.label, named(group.files)]))
    expect(pictures(m)).toHaveLength(APP_PROP_FILES.length)
  })

  it('none of the app’s own waits for a scroll, whatever the catalogue lists first: they passed a page’s 120, and the first groups had holes', () => {
    const others = Array.from({ length: 300 }, (_, i) => entry('prop', `another ${i}`))
    for (const listed of [[...others, ...APP_ENTRIES], [...APP_ENTRIES, ...others]]) {
      const groups = drawn(show(...listed))
      expect(groups.slice(0, HEADINGS.length)).toEqual(APP_PROP_GROUPS.map((group) => [group.label, named(group.files)]))
      // And the others still come a page at a time.
      expect(groups.at(-1)![0]).toBe('More')
      expect(groups.at(-1)![1]).toHaveLength(120)
    }
  })

  it('knows them by a Windows path too', () => {
    const m = show(...APP_PROP_FILES.map((file) => appEntry(file, 'D:\\3dit\\resources\\assets\\app_props')))
    expect(drawn(m).map(([heading]) => heading)).toEqual(HEADINGS)
  })

  it('a prop that is not the app’s comes last, under More, wherever the catalogue lists it', () => {
    for (const listed of [[badge, ...APP_ENTRIES], [...APP_ENTRIES, badge]]) {
      const groups = drawn(show(...listed, entry('prop', 'zebra')))
      expect(groups.map(([heading]) => heading)).toEqual([...HEADINGS, 'More'])
      expect(groups.at(-1)).toEqual(['More', ['holographic badge', 'zebra']])
    }
  })

  it('a group with no picture listed draws nothing, its heading included', () => {
    expect(drawn(show(appEntry('robot.png'), appEntry('fire.png'), badge))).toEqual([['Hype', ['fire']], ['Tech', ['robot']], ['More', ['holographic badge']]])
  })

  it('with no app prop listed there is no heading at all: one grid, as it was', () => {
    expect(drawn(show(badge, entry('prop', 'flame')))).toEqual([['', ['holographic badge', 'flame']]])
  })

  it('with something typed it is one grid of what matched and no heading; spaces are nothing typed', () => {
    const m = show(...APP_ENTRIES, badge)
    search(m, 'tech')
    expect(m.all().filter((el) => 'data-props-group' in el.props)).toEqual([])
    expect(new Set(pictures(m).map(nameOf))).toEqual(new Set(named(APP_PROP_GROUPS.find((g) => g.label === 'Tech')!.files)))
    search(m, '   ')
    expect(drawn(m).map(([heading]) => heading)).toEqual([...HEADINGS, 'More'])
  })

  it('is one grid of the same four columns and the same tiles, grouped or not, each heading a row across it', () => {
    const grid = (m: Mounted): El => {
      const found = m.all().filter((el) => String(el.props.className ?? '').split(' ').includes('grid'))
      expect(found).toHaveLength(1)
      return found[0]
    }
    const plain = show(badge)
    const before = [grid(plain).props.className, pictures(plain)[0].props.className]
    expect(before[0]).toBe('grid grid-cols-4 gap-1.5')
    const m = show(...APP_ENTRIES, badge)
    expect(grid(m).props.className).toBe(before[0])
    expect(new Set(pictures(m).map((el) => el.props.className))).toEqual(new Set([before[1]]))
    for (const el of m.all().filter((el) => 'data-props-group' in el.props)) expect(String(el.props.className).split(' ')).toContain('col-span-full')
  })

  it('a heading is no control, and no other drawer has one', () => {
    const m = show(...APP_ENTRIES, badge)
    for (const el of m.all().filter((el) => 'data-props-group' in el.props)) {
      expect(el.type).toBe('div')
      expect(Object.keys(el.props).filter((name) => /^on|^role$|^tabIndex$/.test(name))).toEqual([])
    }
    for (const label of CHIPS.filter((c) => c !== 'Props')) {
      press(m, label)
      expect(m.all().filter((el) => 'data-props-group' in el.props), label).toEqual([])
    }
  })

  it('a picture in any group is dragged as before, by the file the catalogue gives', () => {
    const m = show(...APP_ENTRIES, badge)
    for (const [name, file] of [['fire', `${APP_FOLDER}/fire.png`], ['bug', `${APP_FOLDER}/bug.png`], ['holographic badge', badge.file]]) {
      const setData = vi.fn()
      const el = pictures(m).find((p) => nameOf(p) === name)!
      expect(el.props.draggable).toBe(true)
      expect(el.props.onClick).toBeUndefined()
      fire(m, el, 'onDragStart', { dataTransfer: { setData } })
      expect(JSON.parse(setData.mock.calls[0][1] as string)).toEqual({ kind: 'prop', file, name })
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
    // A fresh install: the app's own props, and the pack list open under them.
    useCatalog.setState({ catalog: catalogOf(APP_ENTRIES) })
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
    // A press of its own is heard, and so is the double-click it may start: nothing is held after it. The row takes one of them.
    expect(pressGet(1)).toBe(true)
    expect(pressGet(2)).toBe(true)
    expect(install).toHaveBeenCalledTimes(1)
    expect(pressGet(1)).toBe(true)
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
      // But for the two the row stands in, whose words are the row's too.
      return inside.filter((el) => el !== blocks(m)[0] && el.type !== 'section').map((el) => `${String(el.type)} ${wordsOf(el.props.children)}`)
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

/* ------------------------------------- nothing moves under the pointer */

describe('no press in the drawer brings another control under the pointer (U21)', () => {
  /** What is drawn before an element, in document order: what would push it, or slide over it, if it changed. */
  const over = (m: Mounted, el: El): string[] => {
    const i = m.all().indexOf(el)
    expect(i).toBeGreaterThan(-1)
    // An element that holds the pressed one is not over it, so its words (which hold everything) are left out.
    return m.all().slice(0, i).map((e) => {
      const kids = Array.isArray(e.props.children) ? e.props.children : [e.props.children]
      // Regenerate is Place props in the same place and size (the row's own test above).
      return [String(e.type), String(e.props.title ?? ''), ...kids.filter((k) => typeof k === 'string' || typeof k === 'number')].join('|').replace('Regenerate', 'Place props')
    })
  }
  const pack = (state: PackListing['state']): PackListing => ({ ...BUILT_IN_MANIFEST.packs[0], state }) as PackListing
  const states: [string, CatalogEntry[], PackListing['state']][] = [
    ['the library not installed', APP_ENTRIES, { kind: 'available' } as PackListing['state']],
    ['the library installed', [...APP_ENTRIES, badge], { kind: 'installed', version: 2 } as unknown as PackListing['state']]
  ]

  /*
   * The first press on each. What comes after a pack is taken off the disk, or
   * lands on it, is not a press and is not held here: the pictures are read
   * again, and 'More' goes or comes above the list with the pack's one prop.
   */
  it.each(states)('%s: a press leaves what is above it as it was', (_name, entries, state) => {
    useEditor.setState({ applyPropRule: vi.fn(async () => placed(9)) })
    placed(3)
    const find: [string, (m: Mounted) => El][] = [
      ['the package button', (m) => m.all().find((el) => String(el.props.title ?? '').startsWith('Asset packs:'))!],
      ['Rescan', (m) => m.all().find((el) => el.props.title === 'Rescan the asset library')!],
      ['the Props chip', (m) => chips(m).find((el) => (el.props.children as unknown[])[0] === 'Props')!],
      ['Regenerate', (m) => main(m)],
      ['Clear', (m) => button(m, 'Clear')],
      ['the pack list’s refresh', (m) => m.all().find((el) => el.props['aria-label'] === PACK_REFRESH_LABEL)!],
      ['the pack’s own button', (m) => m.all().filter((el) => el.type === 'button').at(-1)!]
    ]
    for (const [what, el] of find) {
      useCatalog.setState({ catalog: catalogOf(entries) })
      usePacks.setState({ loaded: true, packs: [pack(state)], load: async () => undefined, install: async () => undefined })
      placed(3)
      const m = propsDrawer()
      // Shut on an installed library until it is asked for.
      if (!m.all().some(says('Asset packs')) && what.startsWith('the pack')) fire(m, find[0][1](m), 'onClick')
      const pressed = el(m)
      expect(pressed, what).toBeDefined()
      // The pack's own row turns into its question where it stands; what is above the row is what may not move.
      const row = m.all().findIndex((el) => el.props['aria-label'] === PACK_REFRESH_LABEL)
      const before = over(m, what === 'the pack’s own button' ? m.all()[row] : pressed)
      if (what === 'Regenerate' || what === 'Clear') click(m, pressed, 1)
      else fire(m, pressed, 'onClick')
      if (what === 'Regenerate') m.render()
      // Drawn again where it was: found by its place, since its own words may have changed.
      expect(m.all().slice(0, before.length).length, what).toBe(before.length)
      expect(over(m, m.all()[before.length]), what).toEqual(before)
    }
  })

  it('opened with its button under the pictures, the list is brought into view, and again once its rows are read; no other way of opening scrolls', () => {
    const nearest = { block: 'nearest' }
    const button = (m: Mounted): El => m.all().find((el) => String(el.props.title ?? '').startsWith('Asset packs:'))!
    usePacks.setState({ load: async () => undefined })
    // It opens itself on an empty library: nothing scrolls, nor when its rows arrive, nor when it is shut from in view.
    useCatalog.setState({ catalog: catalogOf(APP_ENTRIES) })
    const m = propsDrawer()
    expect(m.all().some(says('Asset packs'))).toBe(true)
    usePacks.setState({ loaded: true, packs: [pack({ kind: 'available' } as PackListing['state'])] })
    m.render()
    expect(brought).toEqual([])
    sees(true)
    fire(m, button(m), 'onClick')
    expect(m.all().some(says('Asset packs'))).toBe(false)
    expect(brought).toEqual([])
    // Pressed open with its rows known: once, and never again on its own.
    fire(m, button(m), 'onClick')
    expect(brought).toEqual([[nearest, 1]])
    m.render()
    press(m, 'Graphics')
    press(m, 'Props')
    expect(brought).toHaveLength(1)
    // Pressed open before they are: a heading, then the list.
    brought = []
    usePacks.setState({ loaded: false, packs: [] })
    useCatalog.setState({ catalog: catalogOf([...APP_ENTRIES, entry('sfx', 'whoosh')]) })
    const early = propsDrawer()
    fire(early, button(early), 'onClick')
    usePacks.setState({ loaded: true, packs: [pack({ kind: 'available' } as PackListing['state'])] })
    early.render()
    expect(brought).toEqual([[nearest, 0], [nearest, 1]])
    // On a drawer that has the list first there is nothing to bring.
    sees(true)
    fire(early, button(early), 'onClick')
    press(early, 'Titles')
    fire(early, button(early), 'onClick')
    press(early, 'Props')
    expect(brought).toHaveLength(2)
  })

  it('a pack list that opens itself, or is opened, changes nothing above itself', () => {
    const upTo = (m: Mounted): string[] => over(m, pictures(m).at(-1)!)
    useCatalog.setState({ catalog: catalogOf([...APP_ENTRIES, entry('sfx', 'whoosh')]) })
    const shut = propsDrawer()
    expect(shut.all().some(says('Asset packs'))).toBe(false)
    const before = upTo(shut)
    fire(shut, shut.all().find((el) => String(el.props.title ?? '').startsWith('Asset packs:'))!, 'onClick')
    expect(shut.all().some(says('Asset packs'))).toBe(true)
    expect(upTo(shut)).toEqual(before)
  })
})

/* ------------------------------------------------- the package button */

describe('the package button with the list under the pictures (U42, U43)', () => {
  const nearest = { block: 'nearest' }
  const packages = (m: Mounted): El => {
    const found = m.all().filter((el) => String(el.props.title ?? '').startsWith('Asset packs:'))
    expect(found).toHaveLength(1)
    return found[0]
  }
  const tap = (m: Mounted, detail = 1): void => fire(m, packages(m), 'onClick', { detail })
  const listed = (m: Mounted): boolean => m.all().some(says('Asset packs'))
  const library = { ...BUILT_IN_MANIFEST.packs[0], state: { kind: 'available' } } as PackListing
  const FRESH = APP_ENTRIES
  const INSTALLED = [...APP_ENTRIES, badge, entry('sfx', 'whoosh')]
  let load = vi.fn(async (_refresh?: boolean) => undefined)
  /** The Library on a drawer, with these pictures, the pack rows read or not yet. */
  const on = (drawer: string, entries: CatalogEntry[], rows = true): Mounted => {
    useCatalog.setState({ catalog: catalogOf(entries) })
    load = vi.fn(async (_refresh?: boolean) => undefined)
    usePacks.setState({ load, loaded: rows, packs: rows ? [library] : [] })
    const m = open()
    press(m, drawer)
    load.mockClear()
    return m
  }
  const rowsArrive = (m: Mounted): void => {
    usePacks.setState({ loaded: true, packs: [library] })
    m.render()
  }

  it.each(['Props', 'Graphics'])('%s: open and out of view it is brought, not shut, and the packs are read; from in view a press shuts it', (drawer) => {
    const m = on(drawer, FRESH)
    expect(listed(m)).toBe(true)
    sees(false)
    tap(m)
    expect(listed(m)).toBe(true)
    expect(brought).toEqual([[nearest, 1]])
    expect(load.mock.calls).toEqual([[true]])
    sees(true)
    tap(m)
    expect(listed(m)).toBe(false)
    expect(brought).toHaveLength(1)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('scrolled away from again, the next press brings it again', () => {
    const m = on('Props', FRESH)
    // The observer's last word is the one that counts.
    sees(false, true)
    sees(true, false)
    tap(m)
    expect(listed(m)).toBe(true)
    expect(brought).toHaveLength(1)
  })

  it('in view is the list’s own box in the drawer’s scroller, less its heading’s height at the foot', () => {
    on('Props', FRESH)
    expect(watching().watched).toEqual([packsBox])
    expect(watching().how.root).toBe(scrollerBox)
    // Less than the list is tall with its heading alone (about 37 px, while its rows are read), and more than a sliver.
    const foot = /^0px 0px -(\d+)px 0px$/.exec(String(watching().how.rootMargin))
    expect(foot).not.toBeNull()
    expect(Number(foot![1])).toBeGreaterThanOrEqual(16)
    expect(Number(foot![1])).toBeLessThanOrEqual(28)
  })

  it.each(['Fonts', 'Stickers', 'Titles', 'SFX'])('%s has the list over its pictures: one press shuts it and brings nothing', (drawer) => {
    const m = on(drawer, FRESH)
    expect(listed(m)).toBe(true)
    expect(packWatches().filter((w) => w.live)).toEqual([])
    tap(m)
    expect(listed(m)).toBe(false)
    expect(brought).toEqual([])
    expect(load).not.toHaveBeenCalled()
  })

  it('with the list shut a press opens it, reads the packs and brings it', () => {
    const m = on('Props', INSTALLED)
    expect(listed(m)).toBe(false)
    tap(m)
    expect(listed(m)).toBe(true)
    expect(brought).toEqual([[nearest, 1]])
    expect(load.mock.calls).toEqual([[true]])
  })

  it('takes the first click of a burst alone, in every state, and a key press', () => {
    const states: [string, () => Mounted][] = [
      ['open, out of view', () => on('Props', FRESH)],
      ['open, in view', () => { const m = on('Props', FRESH); sees(true); return m }],
      ['open, over the pictures', () => on('Titles', FRESH)],
      ['shut', () => on('Props', INSTALLED)]
    ]
    for (const [what, stand] of states) {
      for (const detail of [2, 3]) {
        brought = []
        const m = stand()
        const was = listed(m)
        tap(m, detail)
        expect([listed(m), brought, load.mock.calls], `${what}, click ${detail}`).toEqual([was, [], []])
      }
      brought = []
      const m = stand()
      const was = listed(m)
      tap(m, 0)
      expect([listed(m) !== was, brought.length], `${what}, a key`).toEqual(what === 'open, out of view' ? [false, 1] : [true, what === 'shut' ? 1 : 0])
    }
  })

  it('the rest of a double-click never shuts what its first click brought', () => {
    const m = on('Props', FRESH)
    tap(m, 1)
    sees(true)
    tap(m, 2)
    expect(listed(m)).toBe(true)
    expect(brought).toHaveLength(1)
  })

  const between: [string, (m: Mounted) => void, number][] = [
    ['nothing', () => undefined, 2],
    ['the pointer enters the pictures', (m) => fire(m, m.all().find(isScroller)!, 'onPointerEnter'), 1],
    ['another drawer’s chip is pressed', (m) => press(m, 'Graphics'), 1]
  ]
  const presses: [string, CatalogEntry[]][] = [['opens the list', INSTALLED], ['brings the one that opened itself', FRESH]]
  it.each(presses.flatMap(([press, entries]) => between.map(([what, act, times]) => [press, what, entries, act, times] as const)))(
    'a press %s before its rows are read, then %s: the second scroll comes only to a person who waited',
    (_press, _what, entries, act, times) => {
      const m = on('Props', entries, false)
      tap(m)
      expect(brought).toEqual([[nearest, 0]])
      act(m)
      expect(brought).toHaveLength(1)
      rowsArrive(m)
      expect(listed(m)).toBe(true)
      expect(brought).toEqual([[nearest, 0], [nearest, 1]].slice(0, times))
      // And nothing is left waiting.
      usePacks.setState({ loaded: false })
      m.render()
      rowsArrive(m)
      expect(brought).toHaveLength(times)
    }
  )

  it('stops watching when the list shuts and when the drawer changes, and starts again from not in view', () => {
    const m = on('Props', FRESH)
    const first = watching()
    first.says(true)
    press(m, 'Graphics')
    expect(first.live).toBe(false)
    // In view on Props says nothing of Graphics: a press before its observer has spoken brings the list.
    expect(watching()).not.toBe(first)
    tap(m)
    expect(listed(m)).toBe(true)
    expect(brought).toHaveLength(1)
    const second = watching()
    second.says(true)
    tap(m)
    expect(listed(m)).toBe(false)
    expect(second.live).toBe(false)
    expect(packWatches().filter((w) => w.live)).toEqual([])
    // Opened again, and not yet in view.
    tap(m)
    expect(brought).toHaveLength(2)
    tap(m)
    expect(listed(m)).toBe(true)
    expect(brought).toHaveLength(3)
    const last = watching()
    m.unmount()
    expect(last.live).toBe(false)
  })
})
