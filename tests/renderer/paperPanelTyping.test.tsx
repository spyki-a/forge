import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { emptyProject, type Clip } from '@shared/timeline'
import { DEFAULT_PAPER, PAPER_LOOKS } from '@shared/render/paper'

/*
 * Typing in the Clippings panel's three boxes (POLISH.md Round 10, item
 * 10.22). Each letter was an undo step of its own: 40 letters, 40 presses of
 * Undo, and 40 of the last 100 steps gone. One visit to a box is one step
 * now, however slowly it is typed, so the letters here are 400 ms apart: a
 * rule that ends its step at a pause would pass a test that types them all in
 * one moment and help nobody.
 *
 * The panel is called as a function, each component keeping its own hooks'
 * values between renders, against the real store.
 */

interface Instance { values: unknown[]; at: number }
const hooks = vi.hoisted(() => ({ now: null as null | { values: unknown[]; at: number } }))
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  const slot = (first: () => unknown): { values: unknown[]; i: number } => {
    const at = hooks.now!
    const i = at.at++
    if (i === at.values.length) at.values.push(first())
    return { values: at.values, i }
  }
  return {
    ...real,
    useState: (initial: unknown) => {
      const { values, i } = slot(() => initial)
      return [values[i], (next: unknown) => (values[i] = typeof next === 'function' ? (next as (v: unknown) => unknown)(values[i]) : next)]
    },
    useRef: (initial: unknown) => {
      const { values, i } = slot(() => ({ current: initial }))
      return values[i]
    }
  }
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

const { useEditor } = await import('../../src/renderer/src/store')
const { PaperPanel } = await import('../../src/renderer/src/components/PaperPanel')

type Props = Record<string, unknown>
let instances = new Map<string, Instance>()

/** Every host element of what is on screen now, small components opened up. A component is the same one while its key is. */
function onScreen(): { type: string; props: Props }[] {
  const out: { type: string; props: Props }[] = []
  const open = (type: (p: Props) => ReactNode, props: Props, name: string): void => {
    const instance = instances.get(name) ?? { values: [], at: 0 }
    instances.set(name, instance)
    instance.at = 0
    const outer = hooks.now
    hooks.now = instance
    const made = type(props)
    hooks.now = outer
    walk(made, name)
  }
  const walk = (node: ReactNode, path: string): void => {
    if (Array.isArray(node)) return node.forEach((child, i) => walk(child as ReactNode, `${path}/${i}`))
    if (!isValidElement(node)) return
    const props = node.props as Props
    if (typeof node.type === 'function') return open(node.type as (p: Props) => ReactNode, props, `${path}:${node.type.name}:${node.key}`)
    if (typeof node.type === 'string') out.push({ type: node.type, props })
    walk(props.children as ReactNode, `${path}>`)
  }
  open(PaperPanel as unknown as (p: Props) => ReactNode, { clip: paperClip() }, 'panel')
  return out
}

const paperClip = (): Clip => {
  const s = useEditor.getState()
  return s.project.clips.find((c) => c.id === s.selectedClipId)!
}
const paper = (): NonNullable<Clip['paper']> => paperClip().paper!
const steps = (): number => useEditor.getState().past.length

const BOXES = {
  keyword: 'BREAKING',
  headline: 'Nobody saw %s coming',
  masthead: 'THE DAILY CHRONICLE'
} as const
type Box = keyof typeof BOXES
const box = (field: Box): Props => {
  const found = onScreen().filter((h) => h.type === 'input' && h.props.placeholder === BOXES[field])
  expect(found, field).toHaveLength(1)
  return found[0].props
}
const focus = (field: Box): void => (box(field).onFocus as undefined | ((e: unknown) => void))?.({})
/** What the browser does for one key: the box's new value, told to React. */
const change = (field: Box, value: string, isComposing = false): void => {
  const element = { value }
  ;(box(field).onChange as (e: unknown) => void)({ target: element, currentTarget: element, nativeEvent: { isComposing } })
}
/** Types letter by letter at the end of what the box shows, 400 ms apart. */
const type = (field: Box, letters: string): void => {
  for (const letter of letters) {
    change(field, String(box(field).value) + letter)
    vi.advanceTimersByTime(400)
  }
}

const clippings = (id: string): Clip => ({
  id, assetId: 'pages', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  paper: { ...DEFAULT_PAPER, keyword: 'NEWS', headline: '', masthead: '' }
})

beforeEach(() => {
  vi.useFakeTimers()
  instances = new Map()
  useEditor.setState(useEditor.getInitialState())
  useEditor.setState({
    project: { ...emptyProject(), clips: [clippings('one'), clippings('two')] },
    selectedClipId: 'one', selectedClipIds: ['one'], past: [], future: [],
    rebakePaper: async () => undefined
  })
  // Customise is where two of the boxes are.
  const customise = onScreen().find((h) => h.type === 'button' && h.props.children === 'Customise')!
  ;(customise.props.onClick as () => void)()
})
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
})

describe('one visit to a Clippings box is one undo step', () => {
  it.each([
    ['keyword', ' tonight', 'NEWS TONIGHT'],
    ['headline', 'Nobody saw it', 'Nobody saw it'],
    ['masthead', 'Evening', 'Evening']
  ] as const)('%s: typed at an ordinary speed, and one undo gives the very project back', (field, typed, stored) => {
    const before = useEditor.getState().project
    focus(field)
    type(field, typed)
    expect(paper()[field]).toBe(stored)
    expect(steps()).toBe(1)
    useEditor.getState().undo()
    expect(useEditor.getState().project).toBe(before)
  })

  it('another box is another step, and so is a second visit to the same one', () => {
    focus('headline')
    type('headline', 'ab')
    focus('masthead')
    type('masthead', 'cd')
    expect(steps()).toBe(2)
    focus('headline')
    type('headline', 'e')
    expect(steps()).toBe(3)
    expect(paper()).toMatchObject({ headline: 'abe', masthead: 'cd' })
    focus('keyword')
    type('keyword', 'x')
    expect(steps()).toBe(4)
  })

  it('an edit made elsewhere in the middle keeps its own step, and so do the letters after an undo', () => {
    focus('headline')
    type('headline', 'ab')
    useEditor.getState().update((p) => ({ ...p, name: 'Renamed' }))
    type('headline', 'c')
    expect(steps()).toBe(3)
    useEditor.getState().undo()
    expect(paper().headline).toBe('ab')
    type('headline', 'd')
    expect(steps()).toBe(3)
    expect(paper().headline).toBe('abd')
  })

  it('two clippings clips never share a step or a box', () => {
    const inputs = (): (string | null)[] => {
      const keys: (string | null)[] = []
      const walk = (node: ReactNode): void => {
        if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
        if (!isValidElement(node)) return
        const props = node.props as Props
        if (Object.values(BOXES).includes(props.placeholder as never)) keys.push(node.key)
        walk(props.children as ReactNode)
      }
      hooks.now = instances.get('panel')!
      hooks.now.at = 0
      walk(PaperPanel({ clip: paperClip() }))
      return keys
    }
    // A new element for another clip, so a box still focused is left, and the next letters need a new visit.
    expect(inputs()).toEqual(['one', 'one', 'one'])
    useEditor.setState({ selectedClipId: 'two' })
    expect(inputs()).toEqual(['two', 'two', 'two'])
  })
})

describe('the Highlighted word box', () => {
  it('keeps what was typed while the project holds capitals, so a letter fixed in the middle leaves the caret there', () => {
    focus('keyword')
    change('keyword', 'NEwWS')
    // The box is given back the very value the browser holds: React then does not touch it.
    expect(box('keyword').value).toBe('NEwWS')
    expect(paper().keyword).toBe('NEWWS')
    // And it still looks as it did.
    expect(String(box('keyword').className).split(' ')).toContain('uppercase')
  })

  it('takes an undo’s word, and shows the other clip’s word when that one is selected', () => {
    focus('keyword')
    type('keyword', 'x')
    useEditor.getState().undo()
    expect(box('keyword').value).toBe('NEWS')
    useEditor.setState({ selectedClipId: 'two' })
    expect(box('keyword').value).toBe('NEWS')
  })

  it('writes nothing in the middle of an input method’s composition, and once, in capitals, at its end', () => {
    focus('keyword')
    ;(box('keyword').onCompositionStart as undefined | (() => void))?.()
    change('keyword', 'NEWSk', true)
    change('keyword', 'NEWSka', true)
    expect(paper().keyword).toBe('NEWS')
    expect(box('keyword').value).toBe('NEWSka')
    ;(box('keyword').onCompositionEnd as (e: unknown) => void)({ currentTarget: { value: 'NEWSka' } })
    expect(paper().keyword).toBe('NEWSKA')
    expect(steps()).toBe(1)
  })
})

describe('the Marker swatch', () => {
  const swatch = (): Props => {
    const found = onScreen().filter((h) => h.type === 'input' && h.props.type === 'color')
    expect(found).toHaveLength(1)
    return found[0].props
  }

  it('shows the paper’s own marker while the clip has none of its own, not Newsprint’s yellow for all', () => {
    for (const { id, highlight } of PAPER_LOOKS) {
      useEditor.getState().setPaper('one', { lookId: id })
      expect(swatch().value, id).toBe(highlight)
    }
    useEditor.getState().setPaper('one', { lookId: 'tabloid' })
    expect(swatch().value).toBe('#ff5b3a')
  })

  it('shows the clip’s own colour over it, and the paper’s again after Reset', () => {
    useEditor.getState().setPaper('one', { lookId: 'tabloid', highlight: '#123456' })
    expect(swatch().value).toBe('#123456')
    const reset = onScreen().filter((h) => h.type === 'button' && h.props.children === 'Reset')
    expect(reset).toHaveLength(1)
    ;(reset[0].props.onClick as () => void)()
    expect(swatch().value).toBe('#ff5b3a')
  })
})
