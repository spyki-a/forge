import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type SolidSpec } from '@shared/timeline'
import { GLOW, SHADOW } from '@shared/render/shadow'
import type { ShadowPanel as Panel } from '../../src/renderer/src/components/ShadowPanel'

/*
 * No shadow, Shadow, Glow: the row under Rotate in the Trimmer
 * (ShadowPanel.tsx). The real Inspector and the real panel over the real
 * store, called inside a render and their controls used through the props they
 * gave them (colourCardDock.test.tsx's way).
 */

/** What the panel remembers from one render to the next, while it is the same clip's panel. */
let kept: { current: unknown } | null = null
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  const useRef = (init: unknown): { current: unknown } =>
    init && typeof init === 'object' && 'glow' in init ? (kept ??= { current: init }) : real.useRef(init)
  return { ...real, default: { ...real, useRef }, useRef }
})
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
const { ShadowPanel } = await import('../../src/renderer/src/components/ShadowPanel')

const picture: MediaAsset = {
  id: 'p', path: '/drawn/c.png', name: 'Photo', kind: 'image', durationFrames: 90, width: 1080, height: 1920, fps: null, hasVideo: true, hasAudio: false, size: 0
}
const song: MediaAsset = { ...picture, id: 's', path: '/drawn/s.mp3', kind: 'audio', hasVideo: false, hasAudio: true }
const SOLID: SolidSpec = { color: '#3b1d6e', opacity: 1, version: 1 }
const clipOf = (more: Partial<Clip> = {}, place: Partial<Clip['transform']> = {}): Clip => ({
  id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...place }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
function select(clip: Clip): void {
  kept = null
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject('dock'), assets: [picture, song], clips: [clip] }, selectedClipId: clip.id, selectedClipIds: [clip.id], past: [] })
}
const now = (): Clip => useEditor.getState().project.clips[0]
const steps = (): number => useEditor.getState().past.length

type Element = { type: unknown; key: string | null; props: Record<string, unknown> }
/** Every element of one render of `draw`, its own only, and its markup. */
function rendered(draw: () => ReactNode): { all: Element[]; html: string } {
  let tree: ReactNode = null
  const Probe = (): ReactNode => (tree = draw())
  const html = renderToStaticMarkup(<Probe />)
  const all: Element[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    all.push({ type: node.type, key: node.key, props })
    walk(props.children)
  }
  walk(tree)
  return { all, html }
}
const inspector = (): Element[] => rendered(() => Inspector()).all
const offered = (): Element[] => inspector().filter((e) => e.type === ShadowPanel)
const panel = (): Element[] => rendered(() => (ShadowPanel as typeof Panel)({ clip: now() })).all

const buttons = (): Element[] => panel().filter((e) => e.type === 'button')
const lit = (): unknown[] => buttons().filter((b) => b.props['aria-pressed'] === true).map((b) => b.props.children)
/** A click on one, as the page sends it: `detail` is 2 on the second of a double-click, 0 from the keyboard. */
const press = (name: string, detail = 1): void => {
  const found = buttons().filter((b) => b.props.children === name)
  expect(found, name).toHaveLength(1)
  ;(found[0].props.onClick as (e: unknown) => void)({ detail })
}
const sliders = (): [unknown, unknown, unknown, unknown][] =>
  panel().filter((e) => typeof e.props.label === 'string').map((e) => [e.props.label, e.props.value, e.props.min, e.props.max])
const slide = (label: string, value: number): void => {
  const found = panel().filter((e) => e.props.label === label)
  expect(found, label).toHaveLength(1)
  ;(found[0].props.onChange as (v: number) => void)(value)
}

beforeEach(() => vi.stubGlobal('window', { forge: {} }))
afterEach(() => vi.unstubAllGlobals())

describe('where the row is', () => {
  it('stands directly under Rotate, a fresh one for every clip', () => {
    select(clipOf())
    const all = inspector()
    const at = all.findIndex((e) => e.type === ShadowPanel)
    expect(all[at - 1].props.label).toBe('Rotate')
    expect(all[at].key).toBe('c')
  })

  it('is on pictures and on a colour card with room round it, and on nothing that draws its own', () => {
    for (const clip of [clipOf(), clipOf({ title: { template: 't.svg', texts: [], version: 1 } }), clipOf({ solid: SOLID }, { scale: 0.7 }), clipOf({ planes: 'background' })]) {
      select(clip)
      expect(offered(), JSON.stringify(clip)).toHaveLength(1)
    }
    for (const clip of [clipOf({ solid: SOLID }), clipOf({ adjustment: true }), clipOf({ planes: 'front' }), clipOf({ assetId: 's', trackId: 'a1' })]) {
      select(clip)
      expect(offered(), JSON.stringify(clip)).toHaveLength(0)
    }
  })
})

describe('a colour card made whole again', () => {
  it('keeps the row for as long as it has a look, and then has none', () => {
    select(clipOf({ solid: SOLID }, { scale: 0.8 }))
    press('Shadow')
    useEditor.getState().setTransform('c', { scale: 1, x: 0.5, rotation: 20 })
    expect(offered()).toHaveLength(1)
    slide('Strength', 0)
    expect(offered()).toHaveLength(1)
    press('No shadow')
    expect(offered()).toHaveLength(0)
  })
})

describe('the row', () => {
  it('is three buttons and nothing more until one is on, and then what that one needs', () => {
    select(clipOf())
    expect(buttons().map((b) => b.props.children)).toEqual(['No shadow', 'Shadow', 'Glow'])
    expect(lit()).toEqual(['No shadow'])
    expect(sliders()).toEqual([])
    const line = 'Seen round a clip that is smaller than the frame, or cut to a shape.'
    expect(rendered(() => ShadowPanel({ clip: now() })).html).not.toContain(line)

    press('Shadow')
    expect(now().shadow).toEqual(SHADOW)
    expect(lit()).toEqual(['Shadow'])
    expect(sliders()).toEqual([['Strength', 45, 0, 100], ['Softness', 30, 0, 100], ['Distance', 20, 0, 100]])
    expect(rendered(() => ShadowPanel({ clip: now() })).html).toContain(line)
    expect(panel().filter((e) => e.type === 'input')).toHaveLength(0)

    press('Glow')
    expect(now().shadow).toEqual(GLOW)
    expect(lit()).toEqual(['Glow'])
    expect(sliders()).toEqual([['Strength', 90, 0, 100], ['Softness', 50, 5, 100]])
    const wells = panel().filter((e) => e.type === 'input')
    expect(wells.map((w) => [w.props.type, w.props['aria-label'], w.props.value])).toEqual([['color', 'Glow colour', '#4f8cff']])

    press('No shadow')
    expect('shadow' in now()).toBe(false)
    expect(steps()).toBe(3)
  })

  it('takes one press as one choice: the one in use and a double-click’s second click do nothing', () => {
    select(clipOf())
    press('No shadow')
    expect(steps()).toBe(0)
    press('Shadow', 1)
    press('Shadow', 2)
    press('Glow', 2)
    press('Shadow', 1)
    expect(now().shadow).toEqual(SHADOW)
    expect(steps()).toBe(1)
    press('Glow', 0)
    expect(now().shadow).toEqual(GLOW)
  })

  it('sets the numbers as shares of the picture, one step a gesture', () => {
    select(clipOf({ shadow: SHADOW }))
    slide('Strength', 70)
    slide('Softness', 100)
    slide('Distance', 0)
    expect(now().shadow).toEqual({ ...SHADOW, opacity: 0.7, blur: 0.1, y: 0 })
    select(clipOf({ shadow: GLOW }))
    const well = panel().find((e) => e.type === 'input')!
    ;(well.props.onChange as (e: unknown) => void)({ currentTarget: {}, target: { value: '#ffcc00' } })
    expect(now().shadow).toEqual({ ...GLOW, color: '#ffcc00' })
  })

  it('keeps each one’s numbers while the clip stays selected, and only the one in use in the project', () => {
    select(clipOf({ shadow: { ...SHADOW, opacity: 0.2 } }))
    press('Glow')
    slide('Softness', 80)
    press('No shadow')
    expect('shadow' in now()).toBe(false)
    press('Shadow')
    expect(now().shadow).toEqual({ ...SHADOW, opacity: 0.2 })
    press('Glow')
    expect(now().shadow).toEqual({ ...GLOW, blur: 0.08 })
    // Another clip's panel is a new one.
    kept = null
    press('Shadow')
    expect(now().shadow).toEqual(SHADOW)
  })

  it('and the store holds only sane ones, whoever asks', () => {
    select(clipOf())
    useEditor.getState().setShadow('c', { kind: 'glow', color: 'red', opacity: '0.5', blur: 9, y: 1 } as unknown as Clip['shadow'])
    expect(now().shadow).toEqual({ ...GLOW, blur: 0.1 })
  })

  it('shows and writes sane numbers for what a file brought', () => {
    select(clipOf({ shadow: { kind: 'glow', color: 'red', opacity: 40, blur: '1', y: 3 } as unknown as Clip['shadow'] }))
    expect(lit()).toEqual(['Glow'])
    expect(sliders()).toEqual([['Strength', 100, 0, 100], ['Softness', 50, 5, 100]])
    slide('Strength', 50)
    expect(now().shadow).toEqual({ ...GLOW, opacity: 0.5 })
  })
})
