import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowRight, CircleDot } from 'lucide-react'
import { emptyProject, type CardRound, type Clip, type MediaAsset, type SolidSpec } from '@shared/timeline'
import { MIXED_COLOURS } from '@shared/render/cardColours'
import { sameLook } from '@shared/render/cardColour'
import { CARD_SHAPES } from '@shared/render/cardShape'
import { pageWindow } from './pageWindow'

/*
 * A colour card in the Trimmer (UI round 1, build 2): a flat one has its
 * Colour and a button that mixes a second one in; a mixed one has From, To,
 * Middle when there is a middle colour, a Direction of four arrows and one
 * from the centre out, and a button back to one colour. From the centre out
 * it is a glow: its wells say where each colour stands, and Size, Across and
 * Down are under Direction.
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
const { CardShapeRow } = await import('../../src/renderer/src/components/CardShapeRow')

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
const ROUND = 'From the centre out'
const roundButton = (): Element => {
  const found = dock().all.filter((e) => e.type === 'button' && e.props.title === ROUND)
  expect(found).toHaveLength(1)
  return found[0]
}
const pressRound = (): void => (roundButton().props.onClick as () => void)()
/** The card's own sliders: the shared Slider's elements from its button down. */
const sliders = (): Element[] => {
  const { all } = dock()
  const from = all.findIndex((e) => e.type === 'button' && ['One colour', 'Mix a second colour'].includes(e.props.children as string))
  const to = all.findIndex((e) => e.type === 'button' && e.props.children === 'Fill with the picture below')
  expect(from).toBeGreaterThan(-1)
  expect(to).toBeGreaterThan(from)
  return all.slice(from, to).filter((e) => typeof e.props.label === 'string' && 'suffix' in e.props)
}
const slide = (label: string, v: number): void => {
  const found = sliders().filter((e) => e.props.label === label)
  expect(found, label).toHaveLength(1)
  ;(found[0].props.onChange as (v: number) => void)(v)
}
const WAYS = ['Left to right', 'Corner to corner, down to the right', 'Top to bottom', 'Corner to corner, down to the left']
const arrows = (): Element[] => dock().all.filter((e) => e.type === 'button' && WAYS.includes(e.props.title as string))
const clickArrow = (i: number, detail = 1): void => (arrows()[i].props.onClick as (e: unknown) => void)({ detail })
const lit = (): unknown[] => arrows().filter((e) => (e.props.className as string).split(' ').includes('bg-ink-700')).map((e) => e.props.title)
const pressed = (): unknown[] => arrows().filter((e) => e.props['aria-pressed'] === true).map((e) => e.props.title)

let page = pageWindow()
/** What a press, just made with that `detail`, leaves of its burst: after a first click nothing on the page hears the rest, and the next press is heard again. */
const restIsDropped = (detail: number): void => {
  expect([page.press(2), page.press(3)]).toEqual([detail !== 1, detail !== 1])
  expect(page.press(1)).toBe(true)
  expect(page.listening()).toBe(0)
}

beforeEach(() => {
  // The redraw waits for the control to rest; none of it is this file's.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  page = pageWindow()
  vi.stubGlobal('window', { forge: {}, ...page.window })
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

  /*
   * The rows that leave with the mix are below the button, and with the dock
   * scrolled to its end the browser then moves everything above them down. The
   * second click fell on the Looks' file button, or on Saturate, which it set
   * to 130 % (seen in the real dock, 2026-12-26).
   */
  it('One colour drops the rest of a double-click, wherever in the dock it lands; a key press has none', () => {
    for (const detail of [1, 0]) {
      select(THREE)
      press('One colour', detail)
      expect(now()).toStrictEqual(FLAT)
      restIsDropped(detail)
    }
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

describe('a glow in the Trimmer', () => {
  const MIDDLE: CardRound = { x: 0.5, y: 0.5, size: 0.8, centre: 'to' }
  const AWAY: CardRound = { x: 0.2, y: 0.1, size: 1.3, centre: 'to' }
  const GLOW: SolidSpec = { ...THREE, gradient: { ...THREE.gradient!, round: AWAY } }

  it('is the fifth direction, after the four arrows and on their row, there on any mix and not on a flat card', () => {
    for (const mixed of [TWO, THREE, GLOW]) {
      select(mixed)
      const { all } = dock()
      const row = all.find((e) => e.type === 'div' && Array.isArray(e.props.children) && (e.props.children as unknown[]).some((c) => isValidElement(c) && (c.props as { title?: string }).title === ROUND))!
      const inRow = all.slice(all.indexOf(row) + 1, all.indexOf(row) + 20).filter((e) => e.type === 'button').slice(0, 5)
      expect(inRow.map((e) => e.props.title)).toEqual([...WAYS, ROUND])
      expect(roundButton().props['aria-label']).toBe(ROUND)
      expect((roundButton().props.children as Element).type).toBe(CircleDot)
    }
    select(FLAT)
    expect(dock().html).not.toContain(ROUND)
  })

  it('pressed, it makes the mix a glow in one step: in the middle, the lighter end its centre, no colour moved', () => {
    // Dark first, then light first.
    for (const [solid, centre] of [[THREE, 'to'], [{ ...THREE, color: '#ffffff' }, 'from']] as const) {
      select(solid)
      expect(roundButton().props['aria-pressed']).toBe(false)
      pressRound()
      expect(now()).toEqual({ ...solid, gradient: { ...solid.gradient!, round: { ...MIDDLE, centre } } })
      expect(steps()).toBe(1)
      expect(roundButton().props['aria-pressed']).toBe(true)
      expect((roundButton().props.className as string).split(' ')).toContain('bg-ink-700')
      // The angle is kept and not drawn, so none of the arrows is the way it runs.
      expect(pressed()).toEqual([])
      expect(lit()).toEqual([])
    }
  })

  it('pressed on a glow, or twice, it does nothing: a glow that was moved stays where it is', () => {
    select(GLOW)
    pressRound()
    expect(now()).toBe(useEditor.getState().project.clips[0].solid)
    expect(now()).toEqual(GLOW)
    expect(steps()).toBe(0)
    select(TWO)
    pressRound()
    slide('Down', 10)
    pressRound()
    expect(now().gradient!.round).toEqual({ ...MIDDLE, y: 0.1 })
    expect(steps()).toBe(2)
  })

  it('an arrow makes it straight again: that angle, the same colours, and no glow left in the project', () => {
    WAYS.forEach((way, i) => {
      select(GLOW)
      clickArrow(i)
      expect(now(), way).toStrictEqual({ ...THREE, gradient: { ...THREE.gradient!, angle: i * 45 } })
      expect(steps(), way).toBe(1)
      expect(pressed()).toEqual([way])
      expect(roundButton().props['aria-pressed']).toBe(false)
    })
  })

  /*
   * Size, Across and Down leave with the glow, and as with One colour a dock
   * scrolled to its end slides down: the second click opened the colour picker
   * of whichever well had come up there. Dropped here and not at the wells: a
   * second press on a well shuts its picker and the click opens it again, so a
   * well that took no second click would be left shut by a double-click.
   */
  it('an arrow drops the rest of a double-click, wherever in the dock it lands; a key press has none', () => {
    WAYS.forEach((_, i) => {
      for (const detail of [1, 0]) {
        select(GLOW)
        clickArrow(i, detail)
        expect(now().gradient).not.toHaveProperty('round')
        restIsDropped(detail)
      }
    })
  })

  it('through all five directions and back is the card it was, for every ready mix and one a person made', () => {
    const made = { name: 'made', color: '#fafafa', gradient: { to: '#123456', via: '#ff8800', angle: 135 } }
    for (const { name, color, gradient } of [...MIXED_COLOURS, made]) {
      const start: SolidSpec = { color, opacity: 0.7, version: 1, gradient }
      select(start)
      for (const i of [0, 1, 2, 3]) {
        pressRound()
        clickArrow(i)
      }
      pressRound()
      clickArrow(gradient.angle / 45)
      expect(sameLook(now(), start), name).toBe(true)
      expect(now(), name).toStrictEqual(start)
    }
  })

  it('its wells keep their order and their fields, and each says where its colour stands', () => {
    select(GLOW)
    expect(wells()).toEqual([['Around', '#3b1d6e'], ['Between', '#d6457a'], ['Centre', '#ffb35c']])
    select({ ...GLOW, gradient: { ...GLOW.gradient!, round: { ...AWAY, centre: 'from' } } })
    expect(wells()).toEqual([['Centre', '#3b1d6e'], ['Between', '#d6457a'], ['Around', '#ffb35c']])
    // The word on screen is the well's own name.
    const { html } = dock()
    for (const word of ['Centre', 'Between', 'Around']) expect(html.split(`>${word}</span>`), word).toHaveLength(2)
    for (const word of ['From', 'Middle', 'To']) expect(html, word).not.toContain(`>${word}</span>`)
    const { via: _, ...two } = GLOW.gradient!
    select({ ...GLOW, gradient: two })
    expect(wells()).toEqual([['Around', '#3b1d6e'], ['Centre', '#ffb35c']])
    const cases: [string, SolidSpec][] = [
      ['Around', { ...GLOW, color: '#00ff00' }],
      ['Between', { ...GLOW, gradient: { ...GLOW.gradient!, via: '#00ff00' } }],
      ['Centre', { ...GLOW, gradient: { ...GLOW.gradient!, to: '#00ff00' } }]
    ]
    for (const [name, after] of cases) {
      select(GLOW)
      pick(name, '#00ff00')
      expect(now(), name).toEqual(after)
      expect(steps(), name).toBe(1)
    }
  })

  it('has Size, Across and Down between Direction and Opacity, and only a glow has them', () => {
    for (const other of [FLAT, TWO, THREE]) {
      select(other)
      expect(sliders().map((e) => e.props.label)).toEqual(['Opacity'])
    }
    select(GLOW)
    expect(sliders().map((e) => [e.props.label, e.props.value, e.props.min, e.props.max, e.props.suffix])).toEqual([
      ['Size', 130, 10, 200, '%'], ['Across', 20, 0, 100, '%'], ['Down', 10, 0, 100, '%'], ['Opacity', 100, 0, 100, '%']
    ])
    // Below the pressed button, so nothing slides under the pointer when they come.
    const { all } = dock()
    expect(all.findIndex((e) => e.props.title === ROUND)).toBeLessThan(all.indexOf(all.find((e) => e.props.label === 'Across')!))
  })

  it('each slider writes its own number, as a part of one, in one step', () => {
    for (const [label, v, field] of [['Size', 45, { size: 0.45 }], ['Across', 100, { x: 1 }], ['Down', 0, { y: 0 }]] as const) {
      select(GLOW)
      slide(label, v)
      expect(now(), label).toEqual({ ...GLOW, gradient: { ...GLOW.gradient!, round: { ...AWAY, ...field } } })
      expect(steps(), label).toBe(1)
    }
  })

  it('One colour keeps the CENTRE’s colour, whichever end it is, in one step; undo brings the glow back', () => {
    for (const [centre, color] of [['to', '#ffb35c'], ['from', '#3b1d6e']] as const) {
      const glow: SolidSpec = { ...GLOW, gradient: { ...GLOW.gradient!, round: { ...AWAY, centre } } }
      select(glow)
      press('One colour')
      expect(now(), centre).toStrictEqual({ ...FLAT, color })
      expect(steps()).toBe(1)
      useEditor.getState().undo()
      expect(now()).toEqual(glow)
    }
  })

  it('an edit keeps what a newer build wrote inside the glow', () => {
    for (const edit of [() => slide('Size', 40), () => slide('Across', 40), () => slide('Down', 40), () => pick('Centre', '#00ff00')]) {
      select({ ...GLOW, gradient: { ...GLOW.gradient!, round: { ...AWAY, later: 1 } as CardRound } })
      edit()
      expect(steps()).toBe(1)
      expect(now().gradient!.round).toHaveProperty('later', 1)
    }
  })
})

describe('the row of shapes', () => {
  const NAMES = ['Card', 'Circle', 'Bar', 'Star', 'Brush', 'Dots']
  /** The six buttons, called inside a render as `dock` calls the Inspector. */
  function row(): Element[] {
    const drawn: Element[] = []
    function Probe(): ReactNode {
      const tree = CardShapeRow({ clip: useEditor.getState().project.clips[0] })
      const walk = (node: ReactNode): void => {
        if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
        if (!isValidElement(node)) return
        const props = node.props as Record<string, unknown> & { children?: ReactNode }
        if (node.type === 'button') drawn.push({ type: node.type, props })
        walk(props.children)
      }
      walk(tree)
      return tree
    }
    renderToStaticMarkup(<Probe />)
    return drawn
  }
  const litShapes = (): unknown[] => {
    const on = row().filter((b) => b.props['aria-pressed'] === true)
    expect(on.map((b) => (b.props.className as string).split(' ').includes('bg-ink-700'))).toEqual(on.map(() => true))
    return on.map((b) => b.props.title)
  }

  it('is the first thing in a colour card’s block, on a flat one, a mixed one and a glow, and on no other clip', () => {
    for (const solid of [FLAT, THREE, { ...FLAT, shape: { kind: 'circle' } } as SolidSpec]) {
      select(solid)
      const { all, html } = dock()
      const at = all.findIndex((e) => e.type === CardShapeRow)
      expect(at).toBeGreaterThan(-1)
      expect(at).toBeLessThan(all.findIndex((e) => e.type === 'button' && ['One colour', 'Mix a second colour'].includes(e.props.children as string)))
      expect(html.split('>Shape</span>')).toHaveLength(2)
    }
    select(FLAT)
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map(({ solid: _, ...c }) => c) } }))
    expect(dock().all.filter((e) => e.type === CardShapeRow)).toEqual([])
  })

  it('has six drawings, each named for a pointer and a screen reader, and one lit: what the card is', () => {
    select(FLAT)
    expect(row().map((b) => [b.props.title, b.props['aria-label']])).toEqual(NAMES.map((n) => [n, n]))
    expect(litShapes()).toEqual(['Card'])
    for (const [i, kind] of (['circle', 'round', 'burst', 'brush', 'fade'] as const).entries()) {
      // A poster's own numbers are the same shape.
      select({ ...FLAT, shape: { ...CARD_SHAPES[kind], ...(kind === 'brush' ? { seed: 11 } : {}) } as SolidSpec['shape'] })
      expect(litShapes()).toEqual([NAMES[i + 1]])
    }
  })

  it('can be filled with the picture below only where the picture would show in it: at full size, in the middle', () => {
    const fill = (): Element => {
      const found = dock().all.filter((e) => e.type === 'button' && e.props.children === 'Fill with the picture below')
      expect(found).toHaveLength(1)
      return found[0]
    }
    const place = (over: Partial<Clip['transform']>): void =>
      useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => ({ ...c, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...over } })) } }))
    select({ ...FLAT, shape: { kind: 'circle' } })
    for (const over of [{}, { x: 0.004, scale: 0.996 }, { scaleY: 1 }, { opacity: 0.5 }]) {
      place(over)
      expect(fill().props.disabled, JSON.stringify(over)).toBe(false)
      expect(fill().props.title).toBe('The clip on the track below is shown only inside this shape')
    }
    for (const over of [{ x: 0.5 }, { y: -0.2 }, { scale: 0.3 }, { scale: 1.3 }, { scaleY: 0.5 }, { rotation: 20 }]) {
      place(over)
      expect(fill().props.disabled, JSON.stringify(over)).toBe(true)
      expect(fill().props.title).toBe('First set its Size to 100% and X, Y and Rotate to 0. Then move and size the picture instead')
    }
    // A card that is no shape, and any other clip, is filled as it always was.
    select(FLAT)
    place({ x: 0.5, scale: 0.3 })
    expect(fill().props.disabled).toBe(false)
  })

  it('a press makes it that shape in one step, and the rest of its burst falls on nothing', () => {
    for (const [i, kind] of [null, 'circle', 'round', 'burst', 'brush', 'fade'].entries()) {
      select(kind === null ? { ...FLAT, shape: { kind: 'circle' } } : FLAT)
      ;(row()[i].props.onClick as (e: unknown) => void)({ detail: 1 })
      expect(now().shape?.kind ?? null, NAMES[i]).toBe(kind)
      expect(steps(), NAMES[i]).toBe(1)
      restIsDropped(1)
    }
  })
})
