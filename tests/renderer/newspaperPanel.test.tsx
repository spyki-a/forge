import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { basename } from 'node:path'
import { SYSTEM_FONT_FAMILIES, type AssetCatalog } from '@shared/assets/catalog'
import type { Clip } from '@shared/timeline'
import { DEFAULT_PAPER, PAPER_CARD, PAPER_CARD_CROP, PAPER_LOOKS, type PaperSpec } from '@shared/render/paper'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The Newspaper clipping tile (UI round 1, Build 3), run over cardRunner.ts's
 * hooks and the real store: a clip in a card's paper is written in the one
 * update that adds it, the button adds the CHOSEN paper, and each card is that
 * paper's own page, by the painter that draws the clip. Node has no canvas, so
 * the ink itself is recorded here, never seen; the page's layout is
 * tests/paper.test.ts's.
 */

/** Every bake the store asked for: the spec it was given, and for which clip. */
const baked = vi.hoisted(() => ({ calls: [] as unknown[][] }))
/** Every page the painter was asked to draw. */
const painted = vi.hoisted(() => ({ calls: [] as { spec: unknown; width: number; height: number; frame: number; canvas: unknown }[] }))

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/catalog', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/catalog')>()
  const store = real.useCatalog
  type State = ReturnType<typeof store.getState>
  return { ...real, useCatalog: Object.assign((select: (s: State) => unknown) => select(store.getState()), store) }
})
vi.mock('@shared/render/paperPaint', async (original) => ({
  ...(await original<typeof import('@shared/render/paperPaint')>()),
  drawPaperOnto: (ctx: { canvas: unknown }, spec: PaperSpec, width: number, height: number, at: { frame: number }) =>
    painted.calls.push({ spec, width, height, frame: at.frame, canvas: ctx.canvas })
}))
vi.mock('../../src/renderer/src/paperCanvas', async (original) => ({
  ...(await original<typeof import('../../src/renderer/src/paperCanvas')>()),
  bakePaperSequence: async (...args: unknown[]) => {
    baked.calls.push(args)
    return { pattern: `/drawn/${String(args[1])}/%05d.png`, frames: 100 }
  }
}))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { NewspaperPanel } = await import('../../src/renderer/src/components/shelf/panels')

beforeEach(() => {
  baked.calls = []
  painted.calls = []
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState(useEditor.getInitialState())
  useCatalog.setState(useCatalog.getInitialState())
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const clipOf = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
const papers = (): (PaperSpec | undefined)[] => state().project.clips.map((c) => c.paper)
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const mounted = (): Mounted => mountTree(createElement(NewspaperPanel))

/** A clip whose seed and ids are blanked: what is left is the same at every press. */
const bare = (id: string) => ({ ...clipOf(id), id: '', assetId: '', paper: { ...clipOf(id).paper, seed: 0 } })

describe('+ Newspaper clippings with a paper', () => {
  it('adds one clip already in that paper, in one undo step that takes the clip and its picture’s record', async () => {
    const before = state().project
    const steps = state().past.length
    const updates: string[] = []
    const stop = useEditor.subscribe((s, was) => {
      if (s.project !== was.project) updates.push(...s.project.clips.map((c) => String(c.paper?.lookId)))
    })
    const id = (await state().addPaperClip('v2', 40, undefined, 'aged'))!
    // Before the bake lands: the first write already held the paper.
    expect(updates[0]).toBe('aged')
    await settle()
    stop()
    expect(updates.every((look) => look === 'aged')).toBe(true)
    expect(clipOf(id)).toMatchObject({ trackId: 'v2', start: 40, paper: { lookId: 'aged', keyword: 'BREAKING' } })
    expect(state().project.clips).toHaveLength(before.clips.length + 1)
    expect(state().past).toHaveLength(steps + 1)

    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.assets).toEqual(before.assets)
  })

  it('has its pages drawn once, in that paper', async () => {
    const id = (await state().addPaperClip('v2', 0, undefined, 'tabloid'))!
    await settle()
    expect(baked.calls.map(([spec, clip]) => [(spec as PaperSpec).lookId, clip])).toEqual([['tabloid', id]])
    const asset = state().project.assets.find((a) => a.id === clipOf(id).assetId)!
    expect(basename(asset.path)).toBe('00000.png')
  })

  it('takes a word and a paper together', async () => {
    const id = (await state().addPaperClip('v2', 0, 'launch', 'press'))!
    expect(clipOf(id).paper).toMatchObject({ keyword: 'LAUNCH', lookId: 'press' })
  })

  it('gives the default paper for one it does not know, and never writes the unknown one', async () => {
    const id = (await state().addPaperClip('v2', 0, undefined, 'papyrus'))!
    expect(clipOf(id).paper!.lookId).toBe(DEFAULT_PAPER.lookId)
    expect(JSON.stringify(state().project)).not.toContain('papyrus')
  })
})

describe('+ Newspaper clippings with no paper', () => {
  it('is today’s clip: Newsprint, BREAKING, twenty pages of five frames, a seed of its own', async () => {
    const steps = state().past.length
    const id = (await state().addPaperClip('v2', 25))!
    const { paper } = clipOf(id)
    // In this order too: a saved project is the text of it.
    expect(JSON.stringify(paper)).toBe(
      JSON.stringify({ lookId: 'newsprint', seed: paper!.seed, holdFrames: 5, clippings: 20, keyword: 'BREAKING' })
    )
    expect(paper!.seed).toBeGreaterThan(0)
    expect(clipOf(id)).toMatchObject({ trackId: 'v2', start: 25 })
    await settle()
    expect(state().past).toHaveLength(steps + 1)
  })

  it('has a seed no other clip has to share, from the store and from the tile’s button: two runs are two stacks of paper', async () => {
    const random = vi.spyOn(Math, 'random')
    const m = mounted()
    try {
      const seeds: (number | undefined)[] = []
      for (const [roll, add] of [
        [0.2, () => state().addPaperClip('v2', 0)],
        [0.4, () => state().addPaperClip('v2', 200, undefined, 'aged')],
        [0.6, () => fire(m, addButton(m), 'onClick')],
        [0.8, () => fire(m, addButton(m), 'onClick')]
      ] as const) {
        useEditor.setState(useEditor.getInitialState())
        random.mockReturnValue(roll)
        await add()
        await settle()
        seeds.push(papers()[0]?.seed)
      }
      expect(seeds.every((s) => s! > 0)).toBe(true)
      expect(new Set(seeds).size).toBe(4)
    } finally {
      random.mockRestore()
    }
  })

  it('is the clip the first card makes, seed apart', async () => {
    const plain = bare((await state().addPaperClip('v2', 25))!)
    useEditor.setState(useEditor.getInitialState())
    expect(bare((await state().addPaperClip('v2', 25, undefined, PAPER_LOOKS[0].id))!)).toEqual(plain)
  })
})

describe('the Newspaper clipping tile', () => {
  it('opens on the papers by the dock’s names, today’s chosen', () => {
    const m = mounted()
    expect(cardsOf(m)).toHaveLength(PAPER_LOOKS.length)
    for (const { id, label } of PAPER_LOOKS) {
      expect(wordsOf(cardOf(m, id)), id).toBe(label)
      expect(cardOf(m, id).props.title, id).toBe(label)
    }
    expect(chosenIn(m)).toEqual([DEFAULT_PAPER.lookId])
    expect(cardsOf(m)[0].props['data-card']).toBe(DEFAULT_PAPER.lookId)
    expect(wordsOf(addButton(m).props.children)).toBe('+ Newspaper clippings')
    expect(m.all().filter((el) => el.props.role === 'radiogroup').map((el) => el.props['aria-label'])).toEqual(['Papers'])
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))).toEqual([
      'Click a card to choose it, then press the button. Double-click adds it at once.',
      'A word highlighted across a run of torn newspaper clippings, over your footage. Put in your own word in the Trimmer below.'
    ])
  })

  it('pressed untouched, makes today’s clip', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    expect(papers()).toEqual([{ ...DEFAULT_PAPER, keyword: 'BREAKING', seed: papers()[0]!.seed }])
  })

  it('choosing adds nothing; the button then adds the CHOSEN paper, at the playhead, in one step', async () => {
    // Neither the first nor the last.
    const middle = PAPER_LOOKS[2].id
    useEditor.setState({ playhead: 12 })
    const before = state().project
    const steps = state().past.length
    const m = mounted()
    for (const id of ['press', 'tabloid', middle]) fire(m, cardOf(m, id), 'onClick')
    await settle()
    expect(chosenIn(m)).toEqual([middle])
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
    expect(baked.calls).toEqual([])

    fire(m, addButton(m), 'onClick')
    await settle()
    expect(papers().map((p) => p?.lookId)).toEqual([middle])
    expect(papers()[0]!.keyword).toBe('BREAKING')
    expect(state().project.clips[0].start).toBe(12)
    expect(state().past).toHaveLength(steps + 1)
  })

  it('a double-click adds that card’s OWN paper, whichever is chosen', async () => {
    const m = mounted()
    for (const { id } of PAPER_LOOKS) {
      useEditor.setState(useEditor.getInitialState())
      fire(m, cardOf(m, id), 'onDoubleClick')
      await settle()
      expect(papers().map((p) => p?.lookId), id).toEqual([id])
    }
  })

  it('leaves a clippings clip that is selected as it is, whatever is chosen', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    expect(state().selectedClipId).toBe(state().project.clips[0].id)
    const before = state().project
    for (const { id } of PAPER_LOOKS) fire(m, cardOf(m, id), 'onClick')
    await settle()
    expect(state().project).toBe(before)
  })
})

/* ------------------------------------------------------------- the pictures */

interface FakeCanvas {
  width: number
  height: number
  getContext: () => unknown
}
/** Each picture put on a card: from which canvas, and drawImage's eight numbers. */
let copies: { from: FakeCanvas; at: number[]; smooth: unknown[] }[] = []

/** A page with canvases that record, every card on screen, 120 by 90. */
function withCanvases(): Mounted {
  copies = []
  vi.stubGlobal('window', { devicePixelRatio: 1, forge: {} })
  vi.stubGlobal('document', {
    createElement: (): FakeCanvas => {
      const canvas: FakeCanvas = { width: 300, height: 150, getContext: () => ({ canvas, clearRect: () => undefined }) }
      return canvas
    }
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly tell: (records: unknown[]) => void) {}
    observe(): void {
      this.tell([{ isIntersecting: true }])
    }
    disconnect(): void {}
  })
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  })
  return mountTree(createElement(NewspaperPanel), (el) => {
    if (el.type !== 'canvas') return null
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      setTransform: () => undefined,
      clearRect: () => undefined,
      drawImage: (from: FakeCanvas, ...at: number[]) =>
        copies.push({ from, at, smooth: [ctx.imageSmoothingEnabled, ctx.imageSmoothingQuality] })
    }
    return { clientWidth: 120, clientHeight: 90, closest: () => null, getContext: () => ctx }
  })
}
const LOOKS = PAPER_LOOKS.map((l) => l.id)
const lookOf = (call: { spec: unknown }): string => (call.spec as PaperSpec).lookId
/** The catalogue read; its faces are still on their way. */
const readCatalogue = (): void => useCatalog.setState({ catalog: { entries: [] } as unknown as AssetCatalog })
const slowFaces = (): void => useCatalog.setState({ ensureFont: () => new Promise(() => undefined) })
/** The papers' faces that the library has to load; the computer has the others. */
const LIBRARY_FACES = [...new Set(PAPER_LOOKS.flatMap((l) => [l.masthead, l.body, ...l.headlineFaces]))].filter((f) => !SYSTEM_FONT_FAMILIES.has(f))
/** Loaded one by one, as they are. */
const loadFaces = (each: () => void): void => {
  for (const face of LIBRARY_FACES) {
    useCatalog.setState((s) => ({ loadedFonts: new Set(s.loadedFonts).add(face) }))
    each()
  }
}

describe('the papers’ pictures', () => {
  it('are each paper’s own page, laid out large and put on the card smaller, on the dark stage', () => {
    // Another catalogue than any case's before: the pictures are kept between openings.
    useCatalog.setState({ fontsEpoch: 101 })
    const m = withCanvases()
    expect(painted.calls.map(lookOf)).toEqual(LOOKS)
    for (const { spec, width, height, frame, canvas } of painted.calls) {
      expect(spec).toEqual({ ...PAPER_CARD.spec, lookId: (spec as PaperSpec).lookId })
      expect([width, height]).toEqual([640, 424])
      expect(canvas).toMatchObject({ width: 640, height: 424 })
      expect(frame).toBe(PAPER_CARD.frame)
    }
    // Card by card, its own page, cut to the one crop and scaled down whole.
    const { x, y, w, h } = PAPER_CARD_CROP
    expect(copies.map((c) => c.from)).toEqual(painted.calls.map((c) => c.canvas))
    for (const { at, smooth } of copies) {
      expect(at).toEqual([x, y, w, h, 0, 0, 120, 90])
      expect(smooth).toEqual([true, 'high'])
    }
    const canvases = m.all().filter((el) => el.type === 'canvas')
    expect(canvases).toHaveLength(LOOKS.length)
    for (const el of canvases) {
      expect(String(el.props.className).split(' ')).toEqual(expect.arrayContaining(['bg-stage', 'pointer-events-none']))
      expect(el.props.draggable).toBe(false)
    }
    m.unmount()
  })

  it('show a crop inside the page, in a card’s own shape', () => {
    const { x, y, w, h } = PAPER_CARD_CROP
    expect(w / h).toBeCloseTo(4 / 3, 6)
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
    expect(x + w).toBeLessThanOrEqual(PAPER_CARD.width)
    expect(y + h).toBeLessThanOrEqual(PAPER_CARD.height)
  })

  it('are drawn once, not at every render nor at every opening, and once more when the last face has come', () => {
    useCatalog.setState({ fontsEpoch: 102 })
    slowFaces()
    readCatalogue()
    const m = withCanvases()
    m.render()
    fire(m, cardOf(m, 'aged'), 'onClick')
    expect(painted.calls.map(lookOf)).toEqual(LOOKS)

    const drawn: number[] = []
    loadFaces(() => {
      m.render()
      drawn.push(painted.calls.length)
    })
    // Nothing at any face but the last, then each paper once.
    expect(drawn.length).toBeGreaterThan(1)
    expect(drawn).toEqual(LIBRARY_FACES.map((_, i) => (i < LIBRARY_FACES.length - 1 ? LOOKS.length : 2 * LOOKS.length)))
    expect(painted.calls.slice(LOOKS.length).map(lookOf)).toEqual(LOOKS)
    expect(copies).toHaveLength(2 * LOOKS.length)
    // Some other face, for a caption, is not theirs.
    useCatalog.setState((s) => ({ loadedFonts: new Set(s.loadedFonts).add('Montserrat') }))
    m.render()
    expect(copies).toHaveLength(2 * LOOKS.length)
    m.unmount()

    const again = withCanvases()
    expect(copies).toHaveLength(LOOKS.length)
    expect(painted.calls).toHaveLength(2 * LOOKS.length)
    again.unmount()
  })

  it('count a face that cannot be had as come, and draw again when a new library forgets it', () => {
    useCatalog.setState({ fontsEpoch: 103, failedFonts: new Map(LIBRARY_FACES.map((f) => [f, 'not in the catalog'])) })
    withCanvases().unmount()
    withCanvases().unmount()
    expect(painted.calls).toHaveLength(LOOKS.length)
    useCatalog.setState({ fontsEpoch: 104, failedFonts: new Map(), loadedFonts: new Set(LIBRARY_FACES) })
    withCanvases().unmount()
    expect(painted.calls).toHaveLength(2 * LOOKS.length)
  })

  it('ask for the clippings’ faces when the tile opens, and again when the catalogue is read or read anew', () => {
    const asked: string[] = []
    useCatalog.setState({
      ensureFont: async (family) => {
        asked.push(family)
        return false
      }
    })
    const m = withCanvases()
    const faces = new Set(PAPER_LOOKS.flatMap((l) => [l.masthead, l.body, ...l.headlineFaces]))
    const all = (): void => {
      expect(new Set(asked)).toEqual(faces)
      asked.length = 0
    }
    all()
    m.render()
    expect(asked).toEqual([])
    readCatalogue()
    m.render()
    all()
    useCatalog.setState((s) => ({ fontsEpoch: s.fontsEpoch + 1 }))
    m.render()
    all()
    m.unmount()
  })
})
