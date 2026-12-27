import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_TEXT, emptyProject, type Clip, type MediaAsset, type TextSpec } from '@shared/timeline'
import { TEXT_STYLES, styleGlow } from '@shared/render/textStyle'
import { drawTextOnto } from '@shared/render/textPaint'

/*
 * A text card's Glow in the Trimmer, and where its words' chips stand. The
 * real Inspector over the real store, called inside a render and its controls
 * used through the props it gave them (colourCardDock.test.tsx's way). The
 * chips themselves are tests/renderer/wordColours.test.tsx's.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')
const { Slider } = await import('../../src/renderer/src/components/Slider')
const { WordColours } = await import('../../src/renderer/src/components/WordColours')
const { TextStylePicker } = await import('../../src/renderer/src/components/TextStylePicker')

const picture: MediaAsset = {
  id: 'p', path: '/drawn/t.png', name: 'Words', kind: 'image', durationFrames: 90, width: 1080, height: 1920, fps: null, hasVideo: true, hasAudio: false, size: 0
}
const select = (over: Partial<TextSpec> = {}, clip: Partial<Clip> = {}): void =>
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: {
      ...emptyProject('dock'),
      assets: [picture],
      clips: [
        {
          id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
          transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
          text: { ...DEFAULT_TEXT, content: 'We turn long', version: 1, ...over }, ...clip
        }
      ]
    },
    selectedClipId: 'c', selectedClipIds: ['c'], past: []
  })
const now = (): TextSpec => useEditor.getState().project.clips[0].text!
const steps = (): number => useEditor.getState().past.length

type Element = { type: unknown; props: Record<string, unknown> }
/** Every element of one render of the Inspector, its own only, in order. */
function dock(): Element[] {
  let tree: ReactNode = null
  renderToStaticMarkup(<Probe />)
  function Probe(): ReactNode {
    return (tree = Inspector())
  }
  const all: Element[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    all.push({ type: node.type, props })
    walk(props.children)
  }
  walk(tree)
  return all
}
const one = (found: Element[], what: string): Element => {
  expect(found, what).toHaveLength(1)
  return found[0]
}
const slider = (label: string): Element => one(dock().filter((e) => e.type === Slider && e.props.label === label), label)
const drag = (label: string, value: number): void => (slider(label).props.onChange as (v: number) => void)(value)
const picker = (): Element => one(dock().filter((e) => e.type === TextStylePicker), 'the styles')
const pick = (styleId: string | undefined): void => (picker().props.onPick as (id: string | undefined) => void)(styleId)
const well = (): Element[] => dock().filter((e) => e.type === 'input' && e.props['aria-label'] === 'Glow colour')
const reset = (): Element => one(dock().filter((e) => e.type === 'button' && e.props.title === "Back to the glow's own colour"), 'Reset')
/** The colours that glow on the card as it stands: what the painter fills with a blur round it that drops nowhere. */
const glowing = (): string[] => {
  const found = new Set<string>()
  const kept: Record<string, unknown>[] = []
  let brush: Record<string, unknown> = { font: '10px x', shadowBlur: 0, shadowOffsetY: 0 }
  const calls: Record<string, unknown> = {
    measureText: (words: string) => ({ width: words.length * 10 }),
    fillText: () => void ((brush.shadowBlur as number) > 0 && brush.shadowOffsetY === 0 && found.add(brush.fillStyle as string)),
    save: () => void kept.push({ ...brush }),
    restore: () => void (brush = kept.pop()!),
    createLinearGradient: () => ({ addColorStop: () => undefined })
  }
  const ctx = new Proxy({}, {
    get: (_t, key: string) => calls[key] ?? (key in brush ? brush[key] : () => undefined),
    set: (_t, key: string, value) => ((brush[key] = value), true)
  })
  drawTextOnto(ctx as unknown as CanvasRenderingContext2D, now(), 1080, 1920)
  return [...found]
}

beforeEach(() => vi.stubGlobal('window', { forge: {} }))
afterEach(() => vi.unstubAllGlobals())

describe('a text card’s Line spacing', () => {
  it('stands under Tracking, at the number every card starts with, and is written in one step', () => {
    select()
    const labels = dock().filter((e) => e.type === Slider).map((e) => e.props.label)
    expect(labels[labels.indexOf('Tracking') + 1]).toBe('Line spacing')
    expect(slider('Line spacing').props).toMatchObject({ value: 118, min: 60, max: 200, suffix: '%' })
    const steps = useEditor.getState().past.length
    drag('Line spacing', 86)
    expect(now().leading).toBe(0.86)
    expect(slider('Line spacing').props.value).toBe(86)
    expect(useEditor.getState().past.length).toBe(steps + 1)
    // Back at that number it is a card that never had one.
    drag('Line spacing', 118)
    expect(now().leading).toBeUndefined()
    expect(slider('Line spacing').props.value).toBe(118)
  })
})

describe('a text card’s Glow', () => {
  it('shows the card’s own, or what its style glows with, which is never 0 for a style that glows', () => {
    select()
    expect(slider('Glow').props).toMatchObject({ value: 0, min: 0, max: 100, suffix: '%' })
    select({ styleId: 'neon-green' })
    expect(slider('Glow').props.value).toBe(42)
    select({ styleId: 'neon-green', glow: 0.1 })
    expect(slider('Glow').props.value).toBe(10)
    for (const { id } of TEXT_STYLES) {
      select({ styleId: id })
      expect((slider('Glow').props.value as number) > 0, id).toBe(styleGlow(id) > 0)
    }
  })

  it('is put on in one step; back at 0 a plain card has no trace of it, and a style that glows is told to stop', () => {
    select()
    drag('Glow', 50)
    expect(now().glow).toBe(0.5)
    expect(glowing()).toHaveLength(1)
    drag('Glow', 0)
    expect(now().glow).toBeUndefined()
    expect(glowing()).toEqual([])
    // It glows on one word alone.
    select({ styleId: 'ocean-word' })
    expect(glowing()).toHaveLength(1)
    drag('Glow', 0)
    expect(now().glow).toBe(0)
    expect(slider('Glow').props.value).toBe(0)
    expect(glowing()).toEqual([])
  })

  it('put back to the number a style came with, is the style’s own glow again: on one word alone, as it was', () => {
    for (const { id } of TEXT_STYLES.filter((style) => styleGlow(style.id) > 0)) {
      select({ styleId: id })
      const came = slider('Glow').props.value as number
      const picked = now()
      drag('Glow', came + 20)
      expect(now().glow, id).toBe((came + 20) / 100)
      drag('Glow', came)
      expect(now(), id).toEqual(picked)
      expect(slider('Glow').props.value, id).toBe(came)
    }
  })

  it('a style is picked with the glow it comes with, whatever was on the card, and so is None', () => {
    for (const before of [{ glow: 0 }, { glow: 1, glowColor: '#123456' }, { styleId: 'neon-green', glow: 0 }]) {
      select(before)
      pick('white-glow')
      expect([now().styleId, now().glow, now().glowColor]).toEqual(['white-glow', undefined, undefined])
      expect(steps()).toBe(1)
      expect(glowing()).toEqual(['rgba(255,255,255,0.5)'])
      expect(slider('Glow').props.value).toBe(25)
    }
    select({ styleId: 'white-glow', glow: 1, glowColor: '#123456' })
    pick(undefined)
    expect([now().styleId, now().glow, now().glowColor]).toEqual([undefined, undefined, undefined])
    expect(glowing()).toEqual([])
  })

  it('has a colour of its own to change and to take back, there only while there is a glow', () => {
    select()
    expect(well()).toEqual([])
    select({ styleId: 'neon-green' })
    expect(one(well(), 'the well').props.value).toBe('#63d92f')
    expect(reset().props.disabled).toBe(true)
    ;(well()[0].props.onChange as (e: unknown) => void)({ currentTarget: {}, target: { value: '#2f6bff' } })
    expect([now().glowColor, now().glow]).toEqual(['#2f6bff', undefined])
    expect(steps()).toBe(1)
    expect(glowing()).toEqual(['rgba(47,107,255,0.65)'])
    expect(well()[0].props.value).toBe('#2f6bff')
    expect(reset().props.disabled).toBe(false)
    ;(reset().props.onClick as () => void)()
    expect(now().glowColor).toBeUndefined()
    expect(glowing()).toEqual(['rgba(99,217,47,0.65)'])
    // The colour alone goes back: the strength is the slider's.
    select({ styleId: 'neon-green', glow: 0.1, glowColor: '#2f6bff' })
    ;(reset().props.onClick as () => void)()
    expect([now().glowColor, now().glow]).toEqual([undefined, 0.1])
    drag('Glow', 0)
    expect(well()).toEqual([])
  })
})

describe('where they stand', () => {
  it('the words’ chips are right under the words, over the presets; Glow is under Shadow', () => {
    select()
    const all = dock()
    const at = (find: (e: Element) => boolean): number => all.findIndex(find)
    const [area, chips, styles, shadow, glow, outline] = [
      at((e) => e.type === 'textarea'),
      at((e) => e.type === WordColours),
      at((e) => e.type === TextStylePicker),
      at((e) => e.type === Slider && e.props.label === 'Shadow'),
      at((e) => e.type === Slider && e.props.label === 'Glow'),
      at((e) => e.type === Slider && e.props.label === 'Outline')
    ]
    // The chips' own wrapper is all there is between.
    expect(chips).toBe(area + 2)
    expect([area, chips, styles, shadow, glow, outline]).toEqual([area, chips, styles, shadow, glow, outline].sort((a, b) => a - b))
    expect(all[chips].props).toMatchObject({ clipId: 'c', spec: now() })
  })

  /*
   * A press may not change what is drawn above the pressed control (docs/WINDOW.md 8.6): the second click of a
   * double-click on 'Fill with the picture below' would fall on whatever slid up under the pointer.
   */
  it('a word that is another picture’s shape keeps both in their place, dimmed and out of reach', () => {
    const above = (words: string): { count: number; out: unknown[] } => {
      const all = dock()
      const count = all.findIndex((e) => e.type === 'button' && e.props.children === words)
      expect(count, words).toBeGreaterThan(-1)
      return { count, out: all.slice(0, count).filter((e) => e.props.inert).map((e) => String(e.props.className).includes('opacity-40')) }
    }
    for (const look of [{}, { styleId: 'neon-green' }]) {
      select(look)
      const plain = above('Fill with the picture below')
      expect(plain.out).toEqual([])
      select(look, { matteOnly: true })
      expect(above('The picture below shows through this — put it back')).toEqual({ count: plain.count, out: [true, true] })
    }
  })
})
