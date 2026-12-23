import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowRight } from 'lucide-react'
import { emptyProject, type Clip, type MediaAsset, type SolidSpec } from '@shared/timeline'

/*
 * A colour card in the Trimmer (UI round 1, build 2): a flat one has its
 * Colour and a button that mixes a second one in; a mixed one has From, To,
 * Middle when there is a middle colour, a Direction of four arrows, and a
 * button back to one colour.
 *
 * The real Inspector over the real store, called inside a render and its
 * controls used through the props it gave them (inspectorSize.test.tsx's way).
 * That each well is one undo step a drag is held by oneStepSites.test.ts and
 * oneStepControls.test.ts; here each is one event with its element.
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

const picture: MediaAsset = {
  id: 'p', path: '/drawn/c.png', name: 'Card', kind: 'image', durationFrames: 90, width: 1080, height: 1920, fps: null, hasVideo: true, hasAudio: false, size: 0
}
const FLAT: SolidSpec = { color: '#3b1d6e', opacity: 1, version: 1 }
const TWO: SolidSpec = { ...FLAT, gradient: { to: '#ffb35c', angle: 90 } }
const THREE: SolidSpec = { ...FLAT, gradient: { to: '#ffb35c', via: '#d6457a', angle: 90 } }

function select(solid: SolidSpec): void {
  const clip: Clip = {
    id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, solid
  }
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject('dock'), assets: [picture], clips: [clip] }, selectedClipId: 'c', selectedClipIds: ['c'], past: [] })
}
const now = (): SolidSpec => useEditor.getState().project.clips[0].solid!
const steps = (): number => useEditor.getState().past.length

type Element = { type: unknown; props: Record<string, unknown> }

/** Every element of one render of the Inspector, its own only, and its markup. */
function dock(): { all: Element[]; html: string } {
  let tree: ReactNode = null
  function Probe(): ReactNode {
    tree = Inspector()
    return tree
  }
  const html = renderToStaticMarkup(<Probe />)
  const all: Element[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    all.push({ type: node.type, props })
    walk(props.children)
  }
  walk(tree)
  return { all, html }
}

/** The colour wells by the name each has beside it, in order. */
const wells = (): [string, unknown][] =>
  dock().all.filter((e) => e.type === 'input' && e.props.type === 'color').map((e) => [e.props['aria-label'] as string, e.props.value])
const pick = (name: string, value: string): void => {
  const well = dock().all.filter((e) => e.type === 'input' && e.props.type === 'color' && e.props['aria-label'] === name)
  expect(well, name).toHaveLength(1)
  ;(well[0].props.onChange as (e: unknown) => void)({ currentTarget: {}, target: { value } })
}
const buttons = (words: string): Element[] => dock().all.filter((e) => e.type === 'button' && e.props.children === words)
/** A click on one, as the page sends it: `detail` is 2 on the second of a double-click, 0 from the keyboard. */
const press = (words: string, detail = 1): void => {
  const found = buttons(words)
  expect(found, words).toHaveLength(1)
  ;(found[0].props.onClick as (e: unknown) => void)({ detail })
}
/** How many elements the Inspector draws before the card's own button: what is above it. */
const above = (words: string): number => {
  const { all } = dock()
  const at = all.findIndex((e) => e.type === 'button' && e.props.children === words)
  expect(at, words).toBeGreaterThan(-1)
  return at
}
const WAYS = ['Left to right', 'Corner to corner, down to the right', 'Top to bottom', 'Corner to corner, down to the left']
const arrows = (): Element[] => dock().all.filter((e) => e.type === 'button' && WAYS.includes(e.props.title as string))
const clickArrow = (i: number): void => (arrows()[i].props.onClick as () => void)()
const lit = (): unknown[] => arrows().filter((e) => (e.props.className as string).split(' ').includes('bg-ink-700')).map((e) => e.props.title)
const pressed = (): unknown[] => arrows().filter((e) => e.props['aria-pressed'] === true).map((e) => e.props.title)

beforeEach(() => {
  // The redraw waits for the control to rest; none of it is this file's.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('window', { forge: {} })
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a flat colour card in the Trimmer', () => {
  it('has its Colour and the button to mix, and nothing of a mix', () => {
    select(FLAT)
    expect(wells()).toEqual([['Colour', '#3b1d6e']])
    expect(buttons('Mix a second colour')).toHaveLength(1)
    expect(buttons('One colour')).toHaveLength(0)
    expect(arrows()).toHaveLength(0)
    const { html } = dock()
    for (const word of ['From', 'Middle', 'To', 'Direction']) expect(html, word).not.toContain(`>${word}</span>`)
    expect(html).toContain('>Colour</span>')
  })

  it('mixes in one step: a second colour that is another colour, top to bottom, the first as it was', () => {
    for (const color of ['#000000', '#ffffff', '#3b1d6e', '#ffd21f']) {
      select({ ...FLAT, color })
      press('Mix a second colour')
      expect(now().color).toBe(color)
      expect(now().gradient).toEqual({ to: expect.stringMatching(/^#[0-9a-f]{6}$/), angle: 90 })
      expect(now().gradient!.to, color).not.toBe(color)
      expect(steps()).toBe(1)
    }
  })
})

describe('a mixed colour card in the Trimmer', () => {
  it('has From and To, a Middle only when it has a middle colour, and a Direction', () => {
    select(TWO)
    expect(wells()).toEqual([['From', '#3b1d6e'], ['To', '#ffb35c']])
    select(THREE)
    expect(wells()).toEqual([['From', '#3b1d6e'], ['Middle', '#d6457a'], ['To', '#ffb35c']])
    const { html } = dock()
    for (const word of ['From', 'Middle', 'To', 'Direction']) expect(html.split(`>${word}</span>`), word).toHaveLength(2)
    expect(buttons('One colour')).toHaveLength(1)
    expect(buttons('Mix a second colour')).toHaveLength(0)
    // The colour written beside each well is that well's own.
    const written = [...html.slice(html.indexOf('>From</span>'), html.indexOf('>Direction</span>')).matchAll(/>(#[0-9a-f]+)<\/span>/g)]
    expect(written.map((m) => m[1])).toEqual(['#3b1d6e', '#d6457a', '#ffb35c'])
  })

  /*
   * The button was last in the block. The mix's rows came and went ABOVE it,
   * so the second click of a double-click landed on whatever had moved under
   * the pointer: a direction arrow one way, and 'Put behind the subject' the
   * other (seen on the harness page, 2026-12-23). First in the block, nothing
   * above it changes with the mix, so that click lands on the button again.
   */
  it('the button is first in the block: nothing above it comes or goes with the mix', () => {
    select(FLAT)
    const flat = above('Mix a second colour')
    const firstWell = dock().all.findIndex((e) => e.type === 'input' && e.props.type === 'color' && e.props['aria-label'] === 'Colour')
    expect(flat).toBeLessThan(firstWell)
    for (const mixed of [TWO, THREE]) {
      select(mixed)
      expect(above('One colour')).toBe(flat)
      const { all } = dock()
      const from = all.findIndex((e) => e.type === 'input' && e.props.type === 'color' && e.props['aria-label'] === 'From')
      expect(above('One colour')).toBeLessThan(from)
      for (const arrow of arrows()) expect(above('One colour')).toBeLessThan(all.indexOf(all.find((e) => e.props.title === arrow.props.title)!))
    }
  })

  it('a double-click on the button is one press: its second click, on the same button, is ignored', () => {
    select(FLAT)
    press('Mix a second colour')
    const mixed = now()
    press('One colour', 2)
    expect(now()).toBe(mixed)
    expect(steps()).toBe(1)

    select(THREE)
    press('One colour')
    const flat = now()
    press('Mix a second colour', 2)
    expect(now()).toBe(flat)
    expect(steps()).toBe(1)
    // The keyboard's press has a detail of 0.
    press('Mix a second colour', 0)
    expect(now().gradient).toBeDefined()
    expect(steps()).toBe(2)
  })

  it('an edit keeps what a newer build wrote inside the mix', () => {
    const newer = { ...THREE.gradient!, later: 1 }
    for (const edit of [() => pick('From', '#00ff00'), () => pick('Middle', '#00ff00'), () => pick('To', '#00ff00'), () => clickArrow(0)]) {
      select({ ...THREE, gradient: newer })
      edit()
      expect(steps()).toBe(1)
      expect(now().gradient).toHaveProperty('later', 1)
    }
  })

  it('each well writes its own colour, in one step, and leaves the other two and the direction', () => {
    const cases: [string, SolidSpec][] = [
      ['From', { ...THREE, color: '#00ff00' }],
      ['Middle', { ...THREE, gradient: { ...THREE.gradient!, via: '#00ff00' } }],
      ['To', { ...THREE, gradient: { ...THREE.gradient!, to: '#00ff00' } }]
    ]
    for (const [name, after] of cases) {
      select(THREE)
      pick(name, '#00ff00')
      expect(now(), name).toEqual(after)
      expect(steps(), name).toBe(1)
    }
  })

  it('has four directions in words and no degrees; each writes its angle in one step and is then the pressed one', () => {
    select(THREE)
    expect(arrows().map((e) => e.props.title)).toEqual(WAYS)
    expect(arrows().map((e) => e.props['aria-label'])).toEqual(WAYS)
    // The arrow is all a person sees of it without pointing at it.
    expect(arrows().map((e) => (e.props.children as Element).type)).toEqual([ArrowRight, ArrowDownRight, ArrowDown, ArrowDownLeft])
    expect(pressed()).toEqual(['Top to bottom'])
    expect(lit()).toEqual(['Top to bottom'])
    WAYS.forEach((way, i) => {
      select({ ...THREE, gradient: { ...THREE.gradient!, angle: 200 } })
      // An angle of a file's own is none of the four.
      expect(pressed()).toEqual([])
      expect(lit()).toEqual([])
      clickArrow(i)
      expect(now()).toEqual({ ...THREE, gradient: { ...THREE.gradient!, angle: i * 45 } })
      expect(steps(), way).toBe(1)
      expect(pressed()).toEqual([way])
      expect(lit()).toEqual([way])
      // The pressed one again changes nothing.
      clickArrow(i)
      expect(steps(), way).toBe(1)
    })
    // The card's block alone: a rotation further down the Trimmer may have its own.
    const { html } = dock()
    // From its own button, which is first in it, to the button that follows the block.
    const [from, to] = [html.indexOf('>One colour<'), html.indexOf('>Fill with the picture below<')]
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    const block = html.slice(from, to)
    expect(block).toContain('>From</span>')
    expect(block).toContain('Direction')
    expect(block).not.toMatch(/°|degree/i)
  })

  it('One colour keeps the first and leaves no gradient key, in one step; undo brings the mix back', () => {
    select(THREE)
    press('One colour')
    expect(now()).toStrictEqual(FLAT)
    expect(steps()).toBe(1)
    expect(wells()).toEqual([['Colour', '#3b1d6e']])
    useEditor.getState().undo()
    expect(now()).toEqual(THREE)
  })
})
