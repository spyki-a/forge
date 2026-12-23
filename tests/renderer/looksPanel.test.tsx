import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COLOR, type Clip } from '@shared/timeline'
import { LOOKS, LOOK_STRENGTH } from '@shared/render/looks'
import { lookCard, lookSample } from '@shared/render/lookSample'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The Looks tile (it was Grade; UI round 1, Build 3), run over cardRunner.ts's
 * hooks and the real store: a look is written in the one update that adds its
 * layer, the button adds the CHOSEN look by the file main listed for it, and a
 * look main has no file for has no card. Whether a card is what the layer
 * exports is tests/integration/lookCard.int.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/catalog', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/catalog')>()
  const store = real.useCatalog
  type State = ReturnType<typeof store.getState>
  return { ...real, useCatalog: Object.assign((select: (s: State) => unknown) => select(store.getState()), store) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { GradePanel } = await import('../../src/renderer/src/components/shelf/panels')

/** As main lists them. The names are its own here, so a clip shows whose name it was given. */
const listed = LOOKS.map(({ id, name, description }) => ({ id, name: `${name} (main)`, description, file: `/looks/v1/${id}.cube` }))
/** What main was asked to draw. */
let drawn: unknown[] = []

beforeEach(() => {
  drawn = []
  vi.stubGlobal('window', {
    forge: {
      renderSolid: async (o: { clipId: string }) => {
        drawn.push(o)
        return `/baked/${o.clipId}.png`
      },
      placeAsset: async (file: string) => ({
        id: `asset-${file.split('/').pop()!.replace('.png', '')}`, path: file, name: 'x', kind: 'image' as const, durationFrames: 90,
        width: 16, height: 16, fps: null, hasVideo: true, hasAudio: false, size: 0
      })
    }
  })
  useEditor.setState(useEditor.getInitialState())
  useCatalog.setState({ ...useCatalog.getInitialState(), looks: listed, looksAnswered: true })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const clipOf = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const mounted = (): Mounted => mountTree(createElement(GradePanel))
const lines = (m: Mounted): string[] => m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))
const lutOf = (id: string) => ({ file: `/looks/v1/${id}.cube`, name: `${LOOKS.find((l) => l.id === id)!.name} (main)`, intensity: LOOK_STRENGTH })
/** Neither the first nor the last. */
const MIDDLE = LOOKS[3].id

const HINT = 'Click a card to choose it, then press the button. Double-click adds it at once.'
const FOOT =
  'It covers everything on the tracks below it, for as long as the layer runs. For one clip only, select the clip and use Looks under Colour in the Trimmer.'
const MISSING = 'The looks could not be made on this computer. Close the app, open it again and try once more.'

describe('an adjustment layer with a look', () => {
  it('is added with the look already on it, in one update and one undo step', async () => {
    const before = state().project
    const steps = state().past.length
    const seen: unknown[] = []
    const stop = useEditor.subscribe((s, was) => {
      if (s.project !== was.project) seen.push(s.project.clips.map((c) => c.color.lut))
    })
    const id = (await state().addAdjustmentLayer('v2', 40, { file: '/looks/v1/noir.cube', name: 'Noir' }))!
    stop()
    expect(seen).toEqual([[{ file: '/looks/v1/noir.cube', name: 'Noir', intensity: 0.8 }]])
    expect(clipOf(id)).toMatchObject({ trackId: 'v2', start: 40, duration: state().project.settings.fps * 3, adjustment: true })
    expect(state().past).toHaveLength(steps + 1)
    expect(state().notices.map((n) => n.text)).toEqual(['Grading everything on the tracks below it'])
    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.assets).toEqual(before.assets)
  })

  it('is what the Trimmer’s list makes of an empty layer, and no field more', async () => {
    const id = (await state().addAdjustmentLayer('v2', 0))!
    state().setColor(id, { lut: { file: '/l.cube', name: 'L', intensity: LOOK_STRENGTH } })
    const byHand = JSON.stringify({ ...clipOf(id), id: '', assetId: '' })
    useEditor.setState(useEditor.getInitialState())
    // Handed more than it needs, as main's own entry has: only the file and the name are saved.
    const entry = { id: 'l', file: '/l.cube', name: 'L', description: 'words' }
    const added = (await state().addAdjustmentLayer('v2', 0, entry))!
    expect(JSON.stringify({ ...clipOf(added), id: '', assetId: '' })).toBe(byHand)
  })

  it('with two arguments is today’s empty layer, with no lut at all', async () => {
    const id = (await state().addAdjustmentLayer('v2', 0))!
    // The text below cannot show a key whose value is undefined.
    expect(clipOf(id).color).not.toHaveProperty('lut')
    // In this order too: a saved project is the text of it.
    expect(JSON.stringify({ ...clipOf(id), id: '', assetId: '' })).toBe(
      JSON.stringify({
        id: '', assetId: '', trackId: 'v2', start: 0, duration: state().project.settings.fps * 3, inPoint: 0, volume: 1,
        transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR, adjustment: true
      })
    )
    expect(drawn).toEqual([{ color: '#000000', opacity: 0, clipId: id, width: 16, height: 16 }])
  })

  it('says so when its clear picture cannot be drawn, and adds nothing', async () => {
    ;(window as unknown as { forge: Record<string, unknown> }).forge.renderSolid = async () => {
      throw new Error('no picture')
    }
    expect(await state().addAdjustmentLayer('v2', 0, { file: '/l.cube', name: 'L' })).toBeNull()
    expect(state().project.clips).toEqual([])
    expect(state().notices).toHaveLength(1)
  })
})

describe('the Looks tile', () => {
  it('opens on No look, chosen, then every look main listed, in the Trimmer’s names and words', () => {
    const m = mounted()
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(['none', ...LOOKS.map((l) => l.id)])
    expect(chosenIn(m)).toEqual(['none'])
    expect(wordsOf(cardOf(m, 'none'))).toBe('No look')
    expect(cardOf(m, 'none').props.title).toBe('No look: An empty layer, for your own colour or .cube file')
    for (const { id, name, description } of LOOKS) {
      expect(wordsOf(cardOf(m, id)), id).toBe(name)
      expect(cardOf(m, id).props.title, id).toBe(`${name}: ${description}`)
      expect(description, id).not.toContain('—')
    }
    expect(wordsOf(addButton(m).props.children)).toBe('+ Look')
    expect(m.all().filter((el) => el.props.role === 'radiogroup').map((el) => el.props['aria-label'])).toEqual(['Colour looks'])
    expect(lines(m)).toEqual([HINT, FOOT])
  })

  it('pressed untouched, makes today’s empty layer', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    expect(state().project.clips.map((c) => c.color)).toEqual([DEFAULT_COLOR])
    expect(state().project.clips[0].color).not.toHaveProperty('lut')
  })

  it('hands the store two arguments for No look, and a look’s own file and name for a look', async () => {
    const asked: unknown[][] = []
    useEditor.setState({
      addAdjustmentLayer: async (...args: unknown[]) => {
        asked.push(args)
        return null
      }
    })
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    fire(m, cardOf(m, MIDDLE), 'onDoubleClick')
    await settle()
    const { file, name } = lutOf(MIDDLE)
    expect(asked).toEqual([[expect.any(String), 0], [expect.any(String), 0, { file, name }]])
    expect(asked[0]).toHaveLength(2)
  })

  it('choosing adds nothing; the button then adds the CHOSEN look, at the playhead, in one step', async () => {
    useEditor.setState({ playhead: 12 })
    const before = state().project
    const steps = state().past.length
    const m = mounted()
    for (const id of ['noir', 'none', MIDDLE]) fire(m, cardOf(m, id), 'onClick')
    await settle()
    expect(chosenIn(m)).toEqual([MIDDLE])
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
    expect(drawn).toEqual([])

    fire(m, addButton(m), 'onClick')
    await settle()
    expect(state().project.clips.map((c) => c.color.lut)).toEqual([lutOf(MIDDLE)])
    expect(state().project.clips[0].start).toBe(12)
    expect(state().past).toHaveLength(steps + 1)
  })

  it('a double-click adds that card’s OWN look, whichever is chosen', async () => {
    const m = mounted()
    for (const { id } of LOOKS) {
      useEditor.setState(useEditor.getInitialState())
      fire(m, cardOf(m, id), 'onDoubleClick')
      await settle()
      expect(state().project.clips.map((c) => c.color.lut), id).toEqual([lutOf(id)])
    }
  })

  it('leaves a layer that is selected under the playhead as it is, whatever is chosen', async () => {
    const m = mounted()
    fire(m, cardOf(m, MIDDLE), 'onDoubleClick')
    await settle()
    const [layer] = state().project.clips
    expect(state().selectedClipId).toBe(layer.id)
    expect(layer.start).toBe(state().playhead)
    const before = state().project
    const steps = state().past.length
    for (const card of cardsOf(m)) fire(m, card, 'onClick')
    await settle()
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
  })

  it('has no card for a look main has no file for, and the others stand', async () => {
    const [gone, empty] = [LOOKS[2].id, LOOKS[4].id]
    useCatalog.setState({ looks: listed.filter((l) => l.id !== gone).map((l) => (l.id === empty ? { ...l, file: '' } : l)) })
    const m = mounted()
    const ids = cardsOf(m).map((c) => c.props['data-card'])
    expect(ids).toEqual(['none', ...LOOKS.map((l) => l.id).filter((id) => id !== gone && id !== empty)])
    expect(lines(m)).toEqual([HINT, FOOT])
    fire(m, cardOf(m, 'noir'), 'onDoubleClick')
    await settle()
    expect(state().project.clips.map((c) => c.color.lut)).toEqual([lutOf('noir')])
  })

  it('says nothing about missing looks before main has answered: an empty list is then no news', () => {
    useCatalog.setState({ looks: [], looksAnswered: false })
    const m = mounted()
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(['none'])
    expect(lines(m)).toEqual([FOOT])
    // The answer comes, and it is none: now it is true, and said.
    useCatalog.setState({ looks: [], looksAnswered: true })
    m.render()
    expect(lines(m)).toEqual([MISSING, FOOT])
  })

  it('with no look at all says so in the hint’s place, and No look still adds an empty layer; the looks come when main has them', async () => {
    useCatalog.setState({ looks: [], looksAnswered: true })
    const m = mounted()
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(['none'])
    expect(lines(m)).toEqual([MISSING, FOOT])
    // Over the cards, and under the button.
    const order = m.all()
    const at = order.findIndex((el) => el.type === 'p' && wordsOf(el) === MISSING)
    expect(at).toBeGreaterThan(order.indexOf(addButton(m)))
    expect(at).toBeLessThan(order.indexOf(cardOf(m, 'none')))
    fire(m, addButton(m), 'onClick')
    await settle()
    expect(state().project.clips.map((c) => c.color)).toEqual([DEFAULT_COLOR])

    useCatalog.setState({ looks: listed })
    m.render()
    expect(cardsOf(m)).toHaveLength(LOOKS.length + 1)
    expect(chosenIn(m)).toEqual(['none'])
    expect(lines(m)).toEqual([HINT, FOOT])
  })
})

/* ------------------------------------------------------------- the pictures */

interface Picture {
  width: number
  height: number
  bytes: Uint8ClampedArray | null
}
let made: Picture[] = []
let copies: { from: Picture; at: number[]; smooth: unknown[] }[] = []

/** A page with canvases that record, every card on screen, 120 by 90. */
function withCanvases(): Mounted {
  copies = []
  vi.stubGlobal('window', { devicePixelRatio: 2, forge: {} })
  vi.stubGlobal('document', {
    createElement: () => {
      const picture: Picture & { getContext: () => unknown } = {
        width: 300,
        height: 150,
        bytes: null,
        getContext: () => ({
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: (image: { data: Uint8ClampedArray }, x: number, y: number) => {
            expect([x, y]).toEqual([0, 0])
            picture.bytes = image.data
          }
        })
      }
      made.push(picture)
      return picture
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
  return mountTree(createElement(GradePanel), (el) => {
    if (el.type !== 'canvas') return null
    const ctx = {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      setTransform: () => undefined,
      clearRect: () => undefined,
      drawImage: (from: Picture, ...at: number[]) => copies.push({ from, at, smooth: [ctx.imageSmoothingEnabled, ctx.imageSmoothingQuality] })
    }
    return { clientWidth: 120, clientHeight: 90, closest: () => null, getContext: () => ctx }
  })
}

describe('the looks’ pictures', () => {
  it('are the one sample in each card’s own look, put on the card whole, and made once a session', () => {
    const m = withCanvases()
    expect(copies).toHaveLength(LOOKS.length + 1)
    const { width, height } = copies[0].from
    expect(width / height).toBeCloseTo(4 / 3, 6)
    const sample = lookSample(width, height)
    copies.forEach(({ from, at, smooth }, i) => {
      const look = i === 0 ? null : LOOKS[i - 1]
      expect([from.width, from.height]).toEqual([width, height])
      expect(Buffer.from(from.bytes!).equals(Buffer.from(lookCard(look, sample))), look?.id ?? 'none').toBe(true)
      expect(at).toEqual([0, 0, 120, 90])
      expect(smooth).toEqual([true, 'high'])
    })
    const canvases = m.all().filter((el) => el.type === 'canvas')
    expect(canvases).toHaveLength(LOOKS.length + 1)
    for (const el of canvases) {
      expect(el.props.draggable).toBe(false)
      expect(String(el.props.className).split(' ')).toContain('pointer-events-none')
    }
    m.render()
    fire(m, cardOf(m, 'noir'), 'onClick')
    expect(copies).toHaveLength(LOOKS.length + 1)
    m.unmount()

    const before = made.length
    withCanvases().unmount()
    expect(copies).toHaveLength(LOOKS.length + 1)
    expect(made).toHaveLength(before)
  })
})
