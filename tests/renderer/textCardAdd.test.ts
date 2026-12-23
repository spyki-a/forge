import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEXT, type Clip, type TextSpec } from '@shared/timeline'
import { PLAIN_TEXT_CARD, textCardSpec } from '@shared/render/textCards'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf } from './cardRunner'

/*
 * A text clip from one of the Text tile's cards, through the real store with a
 * fake bridge (the pattern of colourCardUnder.test.ts): the style is on the
 * clip in the one write that adds it, so one Undo takes both, and '+ Text'
 * with no style is the clip it always was. The picture for the export is
 * drawn by the page, which this suite has none of: that background work fails
 * here and only says so. And the tile itself, run over cardRunner.ts's hooks:
 * which card adds which style, and what each one draws.
 */

/** What the cards' canvases were asked to draw. */
const painted = vi.hoisted(() => ({ calls: [] as { spec: unknown; width: number; height: number }[] }))
/** What the store asked to have drawn for the export. */
const baked = vi.hoisted(() => ({ calls: [] as unknown[][] }))

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/textCanvas', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/textCanvas')>()
  return {
    ...real,
    drawTextOnto: (_ctx: unknown, spec: TextSpec, width: number, height: number) => painted.calls.push({ spec, width, height }),
    bakeText: (...args: Parameters<typeof real.bakeText>) => {
      baked.calls.push(args)
      return real.bakeText(...args)
    }
  }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { TextPanel } = await import('../../src/renderer/src/components/shelf/panels')

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const clipOf = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
const canvas = (width: number, height: number): void =>
  useEditor.setState({ project: { ...state().project, settings: { ...state().project.settings, width, height } } })

/** A clip with its ids blanked: what is left is what the person gets. */
const bare = (id: string) => ({ ...clipOf(id), id: '', assetId: '' })

const oneLook = TEXT_STYLES.filter((s) => !s.accent)
const LINE = 'two-tone'
const WORD = 'highlight-word'

describe('+ Text with a style', () => {
  it('adds one clip already in that style, in one undo step that takes the clip and its picture’s record', async () => {
    const before = state().project
    const steps = state().past.length
    const id = (await state().addTextClip('v2', 40, 'flames'))!
    expect(clipOf(id)).toMatchObject({ trackId: 'v2', start: 40, text: { styleId: 'flames', content: 'YOUR TEXT' } })
    expect(state().project.clips).toHaveLength(before.clips.length + 1)
    expect(state().past).toHaveLength(steps + 1)
    expect(state().selectedClipIds).toEqual([id])

    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.assets).toEqual(before.assets)
  })

  it('has the picture for the export drawn from the clip’s own words and style', async () => {
    canvas(1080, 1920)
    baked.calls = []
    const id = (await state().addTextClip('v2', 0, WORD))!
    expect(baked.calls).toEqual([[clipOf(id).text, id, 1080, 1920]])
    expect(clipOf(id).text!.styleId).toBe(WORD)
  })

  it('gives a two-line style its second line, and names it on one line for the timeline', async () => {
    const id = (await state().addTextClip('v2', 0, LINE))!
    const { text, assetId } = clipOf(id)
    expect(text!.content).toBe('YOUR\nTEXT')
    expect(state().project.assets.find((a) => a.id === assetId)!.name).toBe('YOUR TEXT')
  })

  it('sizes a one-word style by the project’s own shape', async () => {
    canvas(1080, 1920)
    expect(clipOf((await state().addTextClip('v2', 0, WORD))!).text!.size).toBe(0.06)
    canvas(1920, 1080)
    expect(clipOf((await state().addTextClip('v2', 0, WORD))!).text!.size).toBe(0.1)
  })

  it('is, for every one-look style, what + Text and then that style in the Trimmer gives', async () => {
    expect(oneLook.length).toBeGreaterThan(0)
    for (const { id: style } of oneLook) {
      useEditor.setState(useEditor.getInitialState())
      const card = bare((await state().addTextClip('v2', 10, style))!)
      useEditor.setState(useEditor.getInitialState())
      const plain = (await state().addTextClip('v2', 10))!
      await state().setText(plain, { styleId: style })
      expect(card, style).toEqual(bare(plain))
    }
  })
})

describe('+ Text with no style', () => {
  it('is today’s clip exactly, with no style key, on the asked track and frame, in one step', async () => {
    const steps = state().past.length
    const id = (await state().addTextClip('v2', 25))!
    const clip = clipOf(id)
    expect(clip.text).toEqual({ ...DEFAULT_TEXT, version: 1 })
    expect('styleId' in clip.text!).toBe(false)
    expect(clip).toMatchObject({ trackId: 'v2', start: 25 })
    expect(state().past).toHaveLength(steps + 1)
  })

  it('still adds nothing, and says why, without a video track to put it on', async () => {
    const before = state().project
    expect(await state().addTextClip('', 0, 'flames')).toBeNull()
    expect(state().project).toBe(before)
    expect(state().notices.map((n) => n.text)).toContain('Pick a video track for text')
  })
})

describe('the Text tile', () => {
  /** Every card in order: Plain, then the styles as the Trimmer lists them. */
  const IDS = [PLAIN_TEXT_CARD, ...TEXT_STYLES.map((s) => s.id)]
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }

  it('shows Plain first and chosen, then every text style with its name and what it is for', () => {
    const m = mountTree(createElement(TextPanel))
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(IDS)
    expect(chosenIn(m)).toEqual([PLAIN_TEXT_CARD])
    expect(wordsOf(addButton(m).props.children)).toBe('+ Text')
    expect(cardOf(m, PLAIN_TEXT_CARD).props.title).toBe('Plain: White capitals with a soft shadow')
    expect(wordsOf(cardOf(m, PLAIN_TEXT_CARD))).toBe('Plain')
    for (const { id, name, description } of TEXT_STYLES) {
      expect(cardOf(m, id).props.title, id).toBe(`${name}: ${description}`)
      expect(wordsOf(cardOf(m, id)), id).toBe(name)
    }
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el)).at(-1)).toBe(
      'It lands at the playhead, over the picture. Change its words, font, style and movement in the Trimmer below. Title templates are in the Library, under Titles.'
    )
  })

  it('adds each card in its OWN style, and Plain and the untouched button in none', async () => {
    const asked: unknown[][] = []
    useEditor.setState({
      playhead: 12,
      addTextClip: async (...args: unknown[]) => {
        asked.push(args)
        return null
      }
    })
    const tracks = state().project.tracks.filter((t) => t.kind === 'video')
    const top = tracks[tracks.length - 1].id
    const m = mountTree(createElement(TextPanel))
    fire(m, addButton(m), 'onClick')
    await settle()
    for (const id of IDS) {
      fire(m, cardOf(m, id), 'onDoubleClick')
      await settle()
    }
    expect(asked).toEqual([undefined, undefined, ...TEXT_STYLES.map((s) => s.id)].map((style) => [top, 12, style]))
  })

  it('pressed untouched, makes today’s clip; a click on a card makes none', async () => {
    const m = mountTree(createElement(TextPanel))
    fire(m, cardOf(m, 'flames'), 'onClick')
    fire(m, cardOf(m, PLAIN_TEXT_CARD), 'onClick')
    expect(state().project.clips).toHaveLength(0)
    fire(m, addButton(m), 'onClick')
    expect(state().project.clips).toHaveLength(1)
    expect(state().project.clips[0].text).toEqual({ ...DEFAULT_TEXT, version: 1 })
  })

  it('draws on each card that card’s own clip, by the clip’s own painter, on the dark stage', () => {
    painted.calls = []
    vi.stubGlobal('window', { devicePixelRatio: 1, forge: {} })
    // Every card is on screen at once.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly tell: (records: unknown[]) => void) {}
        observe(): void {
          this.tell([{ isIntersecting: true }])
        }
        disconnect(): void {}
      }
    )
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect(): void {}
      }
    )
    const canvases: unknown[] = []
    const m = mountTree(createElement(TextPanel), (el) => {
      if (el.type !== 'canvas') return null
      canvases.push(el.props.className)
      return {
        clientWidth: 120,
        clientHeight: 60,
        closest: () => null,
        getContext: () => ({ setTransform: () => undefined, clearRect: () => undefined })
      }
    })
    expect(painted.calls).toEqual(IDS.map((id) => ({ spec: textCardSpec(id, 120, 60), width: 120, height: 60 })))
    expect(canvases).toHaveLength(IDS.length)
    for (const className of canvases) expect(String(className).split(' ')).toContain('bg-stage')
    m.unmount()
  })
})
