import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Clip } from '@shared/timeline'
import { FLAT_COLOURS } from '@shared/render/cardColours'
import { buildSolidSvg } from '@shared/render/text'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The Colour cards tile (UI round 1), run over cardRunner.ts's hooks and the
 * real store with a fake bridge: what each swatch shows and is called, and that
 * the card it adds is in ITS colour. What the store does with a colour is
 * colourCardUnder.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const { useEditor } = await import('../../src/renderer/src/store')
const { ColourCardsPanel } = await import('../../src/renderer/src/components/shelf/panels')

/** The colours main was asked to draw, in order. */
let drawn: unknown[] = []

beforeEach(() => {
  drawn = []
  vi.stubGlobal('window', {
    forge: {
      renderSolid: async (o: { clipId: string; color: string }) => {
        drawn.push(o.color)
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

describe('the Colour cards tile', () => {
  it('opens on every colour in order, Black chosen and named under the button', () => {
    const m = mounted()
    expect(cardsOf(m).map((c) => c.props['data-card'])).toEqual(FLAT_COLOURS.map((c) => c.id))
    expect(chosenIn(m)).toEqual(['black'])
    expect(chosenName(m)).toEqual(['Black'])
    expect(wordsOf(addButton(m).props.children)).toBe('+ Colour')
    expect(m.all().filter((el) => el.props.role === 'radiogroup').map((el) => el.props['aria-label'])).toEqual(['Colours'])
    // One group: no heading, so the only words are the hint, the chosen name and the line under the cards.
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))).toEqual([
      'Black',
      'Click a card to choose it, then press the button. Double-click adds it at once.',
      'It lands at the playhead, under any words already there. Change its colour in the Trimmer below.'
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

  it('shows on each swatch the picture its own card is drawn from, and nothing painted by CSS', () => {
    const m = mounted()
    // Document order: each card's picture comes straight after its button.
    const seen = m.all().filter((el) => 'data-card' in el.props || el.type === 'img')
    expect(seen).toHaveLength(FLAT_COLOURS.length * 2)
    FLAT_COLOURS.forEach(({ id, color }, i) => {
      const [button, img] = [seen[2 * i], seen[2 * i + 1]]
      expect(button.props['data-card']).toBe(id)
      expect(img.type, id).toBe('img')
      const [head, svg] = String(img.props.src).split(/,(.*)/s)
      expect(head, id).toBe('data:image/svg+xml')
      expect(decodeURIComponent(svg), id).toBe(buildSolidSvg(color, 1, 90, 90))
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

  it('leaves a colour card that is selected as it is, whatever is chosen', async () => {
    const m = mounted()
    fire(m, addButton(m), 'onClick')
    await settle()
    const [card] = state().project.clips
    expect(state().selectedClipId).toBe(card.id)
    const before = state().project
    const steps = state().past.length
    for (const id of ['navy', 'blush', 'red']) fire(m, cardOf(m, id), 'onClick')
    await settle()
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)
    expect(state().selectedClipId).toBe(card.id)
  })
})
