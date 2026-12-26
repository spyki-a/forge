import { createElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COLOR, DEFAULT_TEXT, DEFAULT_TRANSFORM, emptyProject, type TextSpec } from '@shared/timeline'
import { mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The words of a text card as chips (components/WordColours.tsx), over the
 * real store: a click colours a word or makes it the card's again, a coloured
 * one's dot is its well, a double-click is one press, and a press made just as
 * the box on the picture hands its words over goes to the word it was made on.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(real.useEditor.getState()), {
    getState: real.useEditor.getState,
    setState: real.useEditor.setState,
    getInitialState: real.useEditor.getInitialState,
    subscribe: real.useEditor.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { WordColours } = await import('../../src/renderer/src/components/WordColours')

const now = (): TextSpec => useEditor.getState().project.clips[0].text!
const steps = (): number => useEditor.getState().past.length
const chips = (): Mounted => {
  const el = (): ReturnType<typeof createElement> => createElement(WordColours, { clipId: 'a', spec: now() })
  const m = mountTree(el())
  return { ...m, render: () => m.render(el()) }
}
const card = (content: string, over: Partial<TextSpec> = {}): Mounted => {
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: {
      ...emptyProject('chips'),
      clips: [{ id: 'a', assetId: 'x', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, text: { ...DEFAULT_TEXT, content, version: 1, ...over } }]
    },
    selectedClipId: 'a', selectedClipIds: ['a'], past: []
  })
  return chips()
}

const buttons = (m: Mounted): El[] => m.all().filter((el) => el.type === 'button')
const button = (m: Mounted, word: string): El => {
  const found = buttons(m).filter((el) => wordsOf(el) === word)
  expect(found, word).toHaveLength(1)
  return found[0]
}
const wells = (m: Mounted): El[] => m.all().filter((el) => el.type === 'input')
/** The box the chips are in: the one element that hears a press before they do. */
const box = (m: Mounted): El => m.all().find((el) => 'onPointerDownCapture' in el.props)!
type Event = { detail: number; target?: { value: string }; currentTarget?: object; prevented?: boolean; preventDefault?: () => void }
const call = (el: El, handler: string, e: Event): void => (el.props[handler] as ((e: unknown) => void) | undefined)?.(e)

/** The mouse goes down on this, as the page tells it: the box first, then what is under it. */
const down = (m: Mounted, el: El): void => {
  call(box(m), 'onPointerDownCapture', { detail: 0 })
  call(el, 'onPointerDown', { detail: 0, currentTarget: el })
}
/** And its click comes: on this and on the box round it, or on the box alone. True when the page was told not to open anything. */
const click = (m: Mounted, el: El | null, detail = 1): boolean => {
  const e: Event = { detail, prevented: false }
  e.preventDefault = () => (e.prevented = true)
  if (el) call(el, 'onClick', e)
  call(box(m), 'onClick', e)
  m.render()
  return e.prevented === true
}
const press = (m: Mounted, word: string, detail = 1): void => {
  down(m, button(m, word))
  click(m, button(m, word), detail)
}
/** The words the box on the picture hands over as it loses the focus. */
const handOver = (m: Mounted, content: string): void => {
  void useEditor.getState().setText('a', { content })
  m.render()
}

beforeEach(() => vi.stubGlobal('window', { forge: {} }))

describe('the chips', () => {
  it('are the card’s words in order, the coloured ones with a dot of their colour, the Director’s picked one among them', () => {
    const m = card('We turn\nlong videos', { wordColors: [{ word: 3, color: '#2f6bff' }], highlight: { word: 1, color: '#FFD400', scale: 1.15 } })
    expect(buttons(m).map((el) => [wordsOf(el), el.props['aria-pressed'], el.props.title])).toEqual([
      ['We', false, 'Give this word a colour of its own'],
      ['turn', true, "Take this word's own colour off"],
      ['long', false, 'Give this word a colour of its own'],
      ['videos', true, "Take this word's own colour off"]
    ])
    expect(wells(m).map((el) => [el.props.type, el.props.value, el.props.title])).toEqual([
      ['color', '#FFD400', "Change this word's colour"],
      ['color', '#2f6bff', "Change this word's colour"]
    ])
    expect(wordsOf(m.all()[0])).toContain('Click a word to give it a colour. Its dot changes the colour.')
  })

  it('a click gives a word a colour, the last one in use; the next takes it off; each is one undo step', () => {
    const m = card('We turn long videos')
    press(m, 'long')
    expect(now().wordColors).toEqual([{ word: 2, color: '#ffd400' }])
    expect(steps()).toBe(1)
    call(wells(m)[0], 'onChange', { detail: 0, target: { value: '#2f6bff' }, currentTarget: wells(m)[0] })
    m.render()
    press(m, 'We')
    expect(now().wordColors).toEqual([{ word: 0, color: '#2f6bff' }, { word: 2, color: '#2f6bff' }])
    const before = steps()
    press(m, 'long')
    expect(now().wordColors).toEqual([{ word: 0, color: '#2f6bff' }])
    expect(steps()).toBe(before + 1)
  })

  it('taking the Director’s pick off takes the pick; a colour from its dot goes on over it', () => {
    const picked = { word: 1, color: '#FFD400', scale: 1.15 }
    const m = card('We turn', { highlight: picked })
    call(wells(m)[0], 'onChange', { detail: 0, target: { value: '#2f6bff' }, currentTarget: wells(m)[0] })
    expect([now().highlight, now().wordColors]).toEqual([picked, [{ word: 1, color: '#2f6bff' }]])
    m.render()
    press(m, 'turn')
    expect([now().highlight, now().wordColors]).toEqual([undefined, undefined])
  })

  it('a double-click is one press, on a word and on a dot; the keyboard’s click, which has a detail of 0, is a press', () => {
    const m = card('We turn')
    press(m, 'turn')
    press(m, 'turn', 2)
    expect(now().wordColors).toHaveLength(1)
    expect(steps()).toBe(1)
    down(m, wells(m)[0])
    expect(click(m, wells(m)[0], 2)).toBe(true)
    expect(click(m, wells(m)[0], 1)).toBe(false)
    click(m, button(m, 'We'), 0)
    expect(now().wordColors!.map((w) => w.word)).toEqual([0, 1])
  })

  it('a drag through the colours is one undo step, whatever its pauses', () => {
    const m = card('We turn', { wordColors: [{ word: 1, color: '#2f6bff' }] })
    const dot = wells(m)[0]
    call(dot, 'onPointerDown', { detail: 0, currentTarget: dot })
    for (const value of ['#2f6bf0', '#2f6be0', '#2f6bd0']) {
      call(wells(m)[0], 'onChange', { detail: 0, target: { value }, currentTarget: dot })
      m.render()
    }
    expect(now().wordColors).toEqual([{ word: 1, color: '#2f6bd0' }])
    expect(steps()).toBe(1)
  })

  it('the box is as high for no word as for a thousand, and past two hundred one line says why there are no more', () => {
    const heights = [0, 1, 199, 200, 201, 1000].map((count) => {
      const m = card(Array.from({ length: count }, (_, i) => `w${i}`).join(' '))
      expect(buttons(m)).toHaveLength(Math.min(count, 200))
      expect(wordsOf(box(m)).includes('Only the first 200 words can have a colour of their own.')).toBe(count > 200)
      const { className } = box(m).props as { className: string }
      expect(className).toMatch(/(^| )h-\[46px\]( |$)/)
      expect(className).toMatch(/(^| )overflow-y-auto( |$)/)
      return className
    })
    expect(new Set(heights).size).toBe(1)
  })
})

/*
 * The box on the picture keeps what is typed to itself and hands it over when
 * it loses the focus, which a press in the dock is. So the words change between
 * a press and its click, and under the pointer stands another word's chip, or
 * none. (By the order of the page's own events: pointerdown, blur, click.)
 */
describe('a press that takes the words out of the box on the picture', () => {
  it('goes to the word it was made on: the same place on the page is another word by then', () => {
    const m = card('WE TURN LONG VIDEOS')
    down(m, button(m, 'LONG'))
    handOver(m, 'NOW WE TURN LONG VIDEOS')
    // The third chip was LONG and is TURN.
    click(m, buttons(m)[2])
    expect(now().wordColors).toEqual([{ word: 3, color: '#ffd400' }])
    // The words are one undo step and the colour another, though a moment lies between them.
    useEditor.getState().undo()
    expect([now().content, now().wordColors]).toEqual(['NOW WE TURN LONG VIDEOS', undefined])
    useEditor.getState().undo()
    expect(now().content).toBe('WE TURN LONG VIDEOS')
  })

  it('also when the pressed chip has gone from under the pointer, and the click is the box’s', () => {
    const m = card('WE TURN LONG VIDEOS')
    down(m, button(m, 'LONG'))
    handOver(m, 'NOW WE TURN LONG VIDEOS')
    click(m, null)
    expect(now().wordColors).toEqual([{ word: 3, color: '#ffd400' }])
  })

  it('takes a colour off the word it was on', () => {
    const m = card('WE TURN LONG VIDEOS', { wordColors: [{ word: 2, color: '#2f6bff' }] })
    down(m, button(m, 'LONG'))
    handOver(m, 'NOW WE TURN LONG VIDEOS')
    click(m, buttons(m)[2])
    expect(now().wordColors).toBeUndefined()
  })

  it('does nothing when the word is gone, when it was made beside the chips, and when the words are as they were', () => {
    const m = card('WE TURN LONG VIDEOS')
    down(m, button(m, 'LONG'))
    handOver(m, 'WE TURN VIDEOS')
    click(m, buttons(m)[2])
    down(m, box(m))
    handOver(m, 'NOW WE TURN VIDEOS')
    click(m, null)
    // Dragged from one chip to another: the click is the box's, as it is no button's.
    down(m, buttons(m)[0])
    click(m, null)
    expect(now().wordColors).toBeUndefined()
    // And a key later is about the word it is on, not about an old press.
    down(m, buttons(m)[0])
    handOver(m, 'WE TURN VIDEOS')
    click(m, button(m, 'VIDEOS'), 0)
    expect(now().wordColors).toEqual([{ word: 2, color: '#ffd400' }])
  })

  it('opens no other word’s colours: a dot pressed as the words came in is not this dot any more', () => {
    const m = card('A B C', { wordColors: [{ word: 1, color: '#2f6bff' }, { word: 2, color: '#ff3b30' }] })
    down(m, wells(m)[1])
    handOver(m, 'NOW A B C')
    expect(click(m, wells(m)[1])).toBe(true)
    expect(now().wordColors!.map((w) => w.word)).toEqual([2, 3])
  })

  it('and colours that stay open, another coloured word having come to their place, are still those of the word they were opened for', () => {
    const m = card('A B C', { wordColors: [{ word: 1, color: '#2f6bff' }, { word: 2, color: '#ff3b30' }] })
    const [, dot] = wells(m)
    down(m, dot)
    expect(click(m, dot)).toBe(false)
    handOver(m, 'NOW A B C')
    // The second dot is B's now; the colours that are open are C's.
    const pick = (value: string): void => {
      call(wells(m)[0], 'onChange', { detail: 0, target: { value }, currentTarget: dot })
      m.render()
    }
    pick('#00ff00')
    expect(now().wordColors).toEqual([{ word: 2, color: '#2f6bff' }, { word: 3, color: '#00ff00' }])
    handOver(m, 'NOW A B')
    const left = now().wordColors
    pick('#0000ff')
    expect(now().wordColors).toEqual(left)
  })
})
