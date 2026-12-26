import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Clip } from '@shared/timeline'
import { FLAT_COLOURS, GLOW_COLOURS, MIXED_COLOURS } from '@shared/render/cardColours'
import { buildSolidSvg } from '@shared/render/text'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The Colour cards tile (UI round 1), run over cardRunner.ts's hooks and the
 * real store with a fake bridge: what each card shows and is called, and that
 * the clip it adds is in ITS colours. What the store does with a colour is
 * colourCardUnder.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const { useEditor } = await import('../../src/renderer/src/store')
const { ColourCardsPanel } = await import('../../src/renderer/src/components/shelf/panels')

/** The colours main was asked to draw, in order. */
let drawn: unknown[] = []
/** The mix it was asked for with each, or undefined. */
let mixes: unknown[] = []

beforeEach(() => {
  drawn = []
  mixes = []
  vi.stubGlobal('window', {
    forge: {
      renderSolid: async (o: { clipId: string; color: string; gradient?: unknown }) => {
        drawn.push(o.color)
        mixes.push(o.gradient)
        return `/baked/${o.clipId}.png`
      },
      placeAsset: async (file: string) => ({
        id: `asset-${file.split('/').pop()!.replace('.png', '')}`,
        path: file,
        name: 'Colour',
        kind: 'image' as const,
        durationFrames: 90,
        width: 1920,
        height: 1080,
        fps: null,
        hasVideo: true,
        hasAudio: false,
        size: 0
      })
    }
  })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const solids = (): Clip['solid'][] => state().project.clips.map((c) => c.solid)
const mounted = (): Mounted => mountTree(createElement(ColourCardsPanel))
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const chosenName = (m: Mounted): string[] => m.all().filter((el) => 'data-card-chosen' in el.props).map((el) => wordsOf(el))
const flat = (color: string) => ({ color, opacity: 1, version: 1 })
const NAVY = FLAT_COLOURS.find((c) => c.id === 'navy')!
const CANDY = MIXED_COLOURS.find((c) => c.id === 'cotton-candy')!
const NAMED = [...MIXED_COLOURS, ...GLOW_COLOURS]
const ALL = [...FLAT_COLOURS, ...NAMED]

describe('the Colour cards tile', () => {
  it('opens on every colour in order, then every mixed shade, then every glow, Black chosen and named under the button', () => {
    const m = mounted()
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(ALL.map((c) => c.id))
    expect(chosenIn(m)).toEqual(['black'])
    expect(chosenName(m)).toEqual(['Black'])
    expect(wordsOf(addButton(m).props.children)).toBe('+ Colour')
    expect(m.all().filter((el) => el.props.role === 'radiogroup').map((el) => el.props['aria-label'])).toEqual(['Colours, mixed shades and glows'])
    // The words that are no card's: the headings, then the chosen name, the hint and the line under the cards.
    expect(m.all().filter((el) => el.type === 'div' && typeof el.props.children === 'string').map((el) => wordsOf(el))).toEqual(['Colours', 'Mixed shades', 'Glows'])
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))).toEqual([
      'Black',
      'Click a card to choose it, then press the button. Double-click adds it at once.',
      'It lands at the playhead, over your footage and under any words. To put footage on top of it, drag the footage to a track above: +V beside the timeline adds one.'
    ])
  })

  it('calls each swatch by its name, to a pointer and to a screen reader', () => {
    const m = mounted()
    for (const { id, name } of FLAT_COLOURS) {
      expect(cardOf(m, id).props['aria-label'], id).toBe(name)
      expect(cardOf(m, id).props.title, id).toBe(name)
      expect(wordsOf(cardOf(m, id)), id).toBe('')
    }
  })

  it('writes each mixed shade’s and each glow’s name under it, which is its accessible name too', () => {
    const m = mounted()
    for (const { id, name } of NAMED) {
      expect(wordsOf(cardOf(m, id)), id).toBe(name)
      expect(cardOf(m, id).props['aria-label'], id).toBeUndefined()
      expect(cardOf(m, id).props.title, id).toBe(name)
    }
  })

  it('shows on each card the picture its own clip is drawn from, and nothing painted by CSS', () => {
    const m = mounted()
    // Document order: each card's picture comes straight after its button.
    const seen = m.all().filter((el) => 'data-card' in el.props || el.type === 'img')
    expect(seen).toHaveLength(ALL.length * 2)
    ALL.forEach(({ id, color }, i) => {
      const gradient = NAMED.find((c) => c.id === id)?.gradient
      const [button, img] = [seen[2 * i], seen[2 * i + 1]]
      expect(button.props['data-card']).toBe(id)
      expect(img.type, id).toBe('img')
      const [head, svg] = String(img.props.src).split(/,(.*)/s)
      expect(head, id).toBe('data:image/svg+xml')
      // In the card's own 4:3 (ui/CardGrid.tsx 'picture'): drawn square and stretched, a glow was an ellipse.
      expect(decodeURIComponent(svg), id).toBe(buildSolidSvg(color, 1, 120, 90, gradient))
      expect(svg.includes('linearGradient'), id).toBe(gradient !== undefined && !gradient.round)
      expect(svg.includes('radialGradient'), id).toBe(gradient?.round !== undefined)
      expect(img.props.draggable, id).toBe(false)
      expect(img.props.alt, id).toBe('')
      expect(String(img.props.className).split(' '), id).toEqual(expect.arrayContaining(['absolute', 'inset-0', 'size-full']))
    })
    expect(m.all().filter((el) => el.props.style !== undefined)).toEqual([])
  })

  it('pressed untouched, makes today’s black card', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    expect(solids()).toEqual([flat('#000000')])
  })

  it('a chosen colour is only named; the button then adds one card in it, at the playhead', async () => {
    useEditor.setState({ playhead: 12 })
    const before = state().project
    const steps = state().past.length
    const m = mounted()
    fire(m, cardOf(m, 'navy'), 'onClick')
    await settle()
    expect(chosenIn(m)).toEqual(['navy'])
    expect(chosenName(m)).toEqual(['Navy'])
    expect(state().project).toBe(before)
    expect(drawn).toEqual([])

    fire(m, addButton(m), 'onClick')
    await settle()
    expect(solids()).toEqual([flat(NAVY.color)])
    expect(state().project.clips[0].start).toBe(12)
    expect(state().past).toHaveLength(steps + 1)
    expect(drawn).toEqual([NAVY.color])
  })

  it('adds each card in ITS OWN colour', async () => {
    const m = mounted()
    for (const { id, name, color } of FLAT_COLOURS) {
      useEditor.setState(useEditor.getInitialState())
      fire(m, cardOf(m, id), 'onDoubleClick')
      await settle()
      expect(solids(), name).toEqual([flat(color)])
    }
  })

  it('a chosen mixed shade is only named; the button then adds one card in that mix, in one step', async () => {
    const before = state().project
    const steps = state().past.length
    const m = mounted()
    fire(m, cardOf(m, 'cotton-candy'), 'onClick')
    await settle()
    expect(chosenIn(m)).toEqual(['cotton-candy'])
    expect(chosenName(m)).toEqual(['Cotton candy'])
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
    expect(drawn).toEqual([])

    fire(m, addButton(m), 'onClick')
    await settle()
    expect(solids()).toEqual([{ ...flat(CANDY.color), gradient: CANDY.gradient }])
    expect(state().past).toHaveLength(steps + 1)
    // The picture is asked for once, already mixed.
    expect(drawn).toEqual([CANDY.color])
    expect(mixes).toEqual([CANDY.gradient])
  })

  it('adds each mixed shade and each glow in ITS OWN colours', async () => {
    const m = mounted()
    for (const { id, name, color, gradient } of NAMED) {
      useEditor.setState(useEditor.getInitialState())
      fire(m, cardOf(m, id), 'onDoubleClick')
      await settle()
      expect(solids(), name).toEqual([{ ...flat(color), gradient }])
    }
  })

  it('leaves a colour card that is selected as it is, whatever is chosen', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    const [card] = state().project.clips
    expect(state().selectedClipId).toBe(card.id)
    const before = state().project
    const steps = state().past.length
    for (const id of ['navy', 'blush', 'dusk']) fire(m, cardOf(m, id), 'onClick')
    await settle()
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
    expect(state().selectedClipId).toBe(card.id)
  })
})
