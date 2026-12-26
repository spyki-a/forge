import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_TEXT, type TextSpec } from '@shared/timeline'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { cardOf, mountTree } from './cardRunner'

/*
 * The Trimmer's style tiles draw as they did before their canvas work was
 * shared with the Shelf's cards (ui/CardCanvas.tsx paintSample, UI round 1):
 * at once, the person's own words, at the tile's own size and the screen's
 * density. tests/renderer/graphicsSection.test.tsx reads their markup, which
 * runs no effect and so draws nothing.
 *
 * And a tile's tooltip is the one its style has on the Shelf's Text tile.
 */

const painted = vi.hoisted(() => ({ calls: [] as { spec: unknown; width: number; height: number }[] }))

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/textCanvas', async (original) => ({
  ...(await original<typeof import('../../src/renderer/src/textCanvas')>()),
  drawTextOnto: (_ctx: unknown, spec: TextSpec, width: number, height: number) => painted.calls.push({ spec, width, height })
}))
// zustand's own hook is the real React's: a plain selector over the same state.
vi.mock('../../src/renderer/src/catalog', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/catalog')>()
  const over = (select: (s: unknown) => unknown): unknown => select(real.useCatalog.getState())
  return { ...real, useCatalog: Object.assign(over, real.useCatalog) }
})
vi.mock('../../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/store')>()
  const over = (select: (s: unknown) => unknown): unknown => select(real.useEditor.getState())
  return { ...real, useEditor: Object.assign(over, real.useEditor) }
})

const { useCatalog } = await import('../../src/renderer/src/catalog')
const { TextStylePicker } = await import('../../src/renderer/src/components/TextStylePicker')
const { TextPanel } = await import('../../src/renderer/src/components/shelf/panels')

afterEach(() => {
  vi.unstubAllGlobals()
  useCatalog.setState(useCatalog.getInitialState())
  painted.calls = []
})

it('each tile draws the words in its own style, once, at its own size and the screen’s density', () => {
  vi.stubGlobal('window', { devicePixelRatio: 2 })
  const steps: string[] = []
  const canvases: { width: number; height: number }[] = []
  const spec: TextSpec = { ...DEFAULT_TEXT, version: 1, content: 'Good morning', align: 'left', offsetX: 0.2 }
  const m = mountTree(createElement(TextStylePicker, { spec, onPick: () => undefined }), (el) => {
    if (el.type !== 'canvas') return null
    const ctx = {
      setTransform: (...by: number[]) => steps.push(`scale ${by[0]}`),
      clearRect: (...box: number[]) => steps.push(`clear ${box.join(' ')}`)
    }
    const canvas = { clientWidth: 130, clientHeight: 38, width: 0, height: 0, getContext: () => ctx }
    canvases.push(canvas)
    return canvas
  })
  const row = TEXT_STYLES.slice(0, 6)
  expect(painted.calls).toEqual(
    row.map((style) => ({
      spec: {
        ...spec,
        styleId: style.id,
        content: style.accent ? `Good morning\n${style.name}` : 'Good morning',
        size: style.accent ? 0.3 : 0.42,
        align: 'center',
        position: 'center',
        offsetX: 0,
        offsetY: 0
      },
      width: 130,
      height: 38
    }))
  )
  expect(canvases.map((c) => [c.width, c.height])).toEqual(row.map(() => [260, 76]))
  expect(steps).toEqual(row.flatMap(() => ['scale 2', 'clear 0 0 130 38']))
  m.unmount()
})

/*
 * What a pick gives: a style's own glow, whatever Glow the card has, and the
 * words' colours, on the first line's words alone. The numbers go on into the
 * line under it, which on a tile is another line of the card or the style's
 * name, and the name came out with a word of it coloured.
 */
it('each tile draws the style with the glow it comes with, and the colours of the words it shows', () => {
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  const colours = [0, 1, 2, 3].map((word) => ({ word, color: '#2f6bff' }))
  const spec: TextSpec = { ...DEFAULT_TEXT, version: 1, content: '\nGood morning\nall of you', glow: 0, glowColor: '#123456', wordColors: colours }
  const m = mountTree(createElement(TextStylePicker, { spec, onPick: () => undefined }), (el) =>
    el.type === 'canvas' ? { clientWidth: 130, clientHeight: 38, getContext: () => ({ setTransform: () => undefined, clearRect: () => undefined }) } : null
  )
  expect(painted.calls).toHaveLength(6)
  for (const { spec: drawn } of painted.calls) {
    expect(drawn).not.toHaveProperty('glow')
    expect(drawn).not.toHaveProperty('glowColor')
    expect((drawn as TextSpec).wordColors).toEqual(colours.slice(0, 2))
  }
  m.unmount()
})

it('and so does the big picture over the frame, with every word’s colour', () => {
  vi.stubGlobal('window', { devicePixelRatio: 1, addEventListener: () => undefined, removeEventListener: () => undefined })
  vi.stubGlobal('document', { querySelector: () => null })
  const wordColors = [{ word: 4, color: '#2f6bff' }]
  const spec: TextSpec = { ...DEFAULT_TEXT, version: 1, content: 'Good morning\nall of you', styleId: 'neon-green', glow: 0, glowColor: '#123456', wordColors }
  const m = mountTree(createElement(TextStylePicker, { spec, onPick: () => undefined, initialBrowsing: true }), (el) =>
    el.type === 'canvas' ? { clientWidth: 300, clientHeight: 200, getContext: () => ({ setTransform: () => undefined, clearRect: () => undefined, fillRect: () => undefined }) } : null
  )
  const [big, ...more] = painted.calls.filter(({ spec: drawn }) => (drawn as TextSpec).content === spec.content && (drawn as TextSpec).size === spec.size)
  expect(more).toEqual([])
  expect(big.spec).toMatchObject({ styleId: 'neon-green', wordColors })
  expect(big.spec).not.toHaveProperty('glow')
  expect(big.spec).not.toHaveProperty('glowColor')
  m.unmount()
})

it('each tile draws again when the words change or a font has loaded, and not otherwise', () => {
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  const picker = (content: string) => {
    const spec: TextSpec = { ...DEFAULT_TEXT, version: 1, content }
    return createElement(TextStylePicker, { spec, onPick: () => undefined })
  }
  const m = mountTree(picker('Good morning'), (el) =>
    el.type === 'canvas'
      ? { clientWidth: 130, clientHeight: 38, getContext: () => ({ setTransform: () => undefined, clearRect: () => undefined }) }
      : null
  )
  /** What an act had drawn: the first line of each tile's words. */
  const drawnBy = (act: () => void): string[] => {
    painted.calls = []
    act()
    return painted.calls.map(({ spec }) => (spec as TextSpec).content.split('\n')[0])
  }
  const six = (words: string): string[] => Array<string>(6).fill(words)
  expect(drawnBy(() => m.render())).toEqual([])
  expect(drawnBy(() => m.render(picker('Good night')))).toEqual(six('Good night'))
  expect(
    drawnBy(() => {
      useCatalog.setState({ loadedFonts: new Set(['Anton']) })
      m.render()
    })
  ).toEqual(six('Good night'))
  expect(drawnBy(() => m.render())).toEqual([])
  m.unmount()
})

it('each style has one tooltip, in the Trimmer and on its card in the Text tile', () => {
  const cards = mountTree(createElement(TextPanel))
  const spec: TextSpec = { ...DEFAULT_TEXT, version: 1 }
  for (const { id, name, description } of TEXT_STYLES) {
    // The picker over this one style, so its row is this style's tile.
    const picker = mountTree(createElement(TextStylePicker, { spec, ids: [id], onPick: () => undefined }))
    const titles = picker.all().filter((el) => el.type === 'button' && 'title' in el.props).map((el) => el.props.title)
    expect(titles, id).toEqual([cardOf(cards, id).props.title])
    expect(titles, id).toEqual([`${name}: ${description}`])
    picker.unmount()
  }
  cards.unmount()
})
