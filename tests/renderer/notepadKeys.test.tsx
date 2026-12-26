import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { emptyPad, type PadChange } from '@shared/notepad'
import { cardPage, type Spot } from './cardPage'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The Notepad and the keyboard (components/Notepad.tsx, ReminderCard.tsx,
 * ui/cardKeys.ts usePanelFocus). It stands open over the editor while a clip is
 * selected, so a Backspace that gets past it deletes that clip. What the
 * browser does with the focus is cardPage.ts's, as measured.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/notepad', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/notepad')>()
  const store = { ...real.usePad }
  return { ...real, usePad: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { usePad } = await import('../../src/renderer/src/notepad')
const { NotepadButton } = await import('../../src/renderer/src/components/Notepad')
const { ReminderCard } = await import('../../src/renderer/src/components/ReminderCard')
const { menuTextFocus } = await import('../../src/renderer/src/components/ui/cardKeys')
const state = () => usePad.getState()

/** Every key the editor does something with, and those a list or a field moves by. */
const KEYS = ['Backspace', 'Delete', ' ', 's', 'S', 'x', 'z', 'i', 'o', 'm', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'j', 'k', 'l', '+', '-', 'Tab', 'Escape']

let page = cardPage()
let button: Spot, panel: Spot, words: Spot, day: Spot, add: Spot, area: Spot, deleteIt: Spot, keepIt: Spot, clip: Spot, popup: Spot, done: Spot, inSettings: Spot
let carets: number[][] = []

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 18, 0) })
  page = cardPage()
  clip = page.spot('a clip', [], { tag: 'div', tabIndex: -1 })
  button = page.spot('the Notepad button')
  words = page.spot('Remind me to', [], { tag: 'input', type: 'text' })
  day = page.spot('the day', [], { tag: 'input', type: 'date' })
  add = page.spot('Add')
  deleteIt = page.spot('Delete it')
  keepIt = page.spot('Keep it')
  area = page.spot('the note', [], { tag: 'textarea' })
  panel = page.spot('the panel', [words, day, add, deleteIt, keepIt, area], { tag: 'div' })
  done = page.spot('Done')
  popup = page.spot('the pop-up', [done], { tag: 'div' })
  inSettings = page.spot('a switch in Settings')
  page.spot('Settings', [inSettings], { tag: 'div', ownKeys: true, tabIndex: -1 })
  Object.assign(panel, { getBoundingClientRect: () => ({ top: 40 }) })
  carets = []
  for (const at of [area, words]) Object.assign(at, { value: 'typed', setSelectionRange: (from: number, to: number) => carets.push([from, to]) })
  vi.stubGlobal('document', { ...page.document, hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined })
  // One focus: what the stand-in moves is what the page reads.
  Object.defineProperty(document, 'activeElement', { get: () => page.document.activeElement })
  vi.stubGlobal('MutationObserver', page.MutationObserver)
  const listeners = { resize: true, focus: true } as Record<string, boolean>
  vi.stubGlobal('window', {
    ...page.window,
    addEventListener: (type: string, fn: never, way?: boolean) => (listeners[type] ? undefined : page.window.addEventListener(type, fn, way)),
    removeEventListener: (type: string, fn: never, way?: boolean) => (listeners[type] ? undefined : page.window.removeEventListener(type, fn, way)),
    innerHeight: 652,
    forge: { readPad: async () => ({ pad: state().pad, problem: null, firstDay: 1 }), putPad: async (_c: PadChange) => null }
  })
  usePad.setState({ ...usePad.getInitialState(), ready: true, pad: emptyPad(), now: '2026-12-25T18:00' }, true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Each as it is drawn, its tabIndex and its `data-own-keys` too. */
const host = (el: El): unknown => {
  const at = 'data-notepad' in el.props ? panel : 'data-reminder' in el.props ? popup : 'data-notepad-button' in el.props ? button : 'data-notepad-note' in el.props ? area : 'data-notepad-remind' in el.props ? words : wordsOf(el) === 'Keep it' ? keepIt : null
  if (at) {
    at.tabIndex = el.props.tabIndex as number | undefined
    at.ownKeys = 'data-own-keys' in el.props
  }
  return at
}
const openPanel = (): Mounted => {
  state().setOpen(true)
  return mountTree(createElement(NotepadButton), host)
}
const heard = (m: Mounted, on: Spot, keys = KEYS): string[] => keys.filter((key) => page.key(key, m, on).heard)

describe('a key pressed in the Notepad', () => {
  it.each(['the panel', 'Remind me to', 'the day', 'Add', 'the note'])('with the keyboard on %s never reaches the editor', (name) => {
    const m = openPanel()
    const at = [panel, words, day, add, area].find((s) => s.name === name)!
    for (const key of KEYS.filter((k) => k !== 'Escape')) {
      at.focus()
      expect(page.document.activeElement?.name).toBe(name)
      expect(page.key(key, m, panel).heard, key).toBe(false)
    }
    expect(state().open).toBe(true)
  })

  it('the Edit menu is told whose Delete it is, on a button and on the day box too', () => {
    openPanel()
    for (const at of [panel, add, day, area]) expect(menuTextFocus(at as unknown as Element, false), at.name).toBe(true)
    expect(menuTextFocus(clip as unknown as Element, false)).toBe(false)
  })

  it('has it from the moment it opens, or the next Space would play', () => {
    const m = openPanel()
    expect(page.document.activeElement).toBe(panel)
    expect(heard(m, panel, ['Backspace', ' '])).toEqual([])
  })

  it('Tab goes on to the editor by itself: the panel is no card, and holds nobody', () => {
    const m = openPanel()
    area.focus()
    expect(page.key('Tab', m, panel)).toEqual({ heard: false, prevented: false })
  })

  it('Escape shuts it, leaves full screen alone, and gives its button the keyboard', () => {
    const m = openPanel()
    words.focus()
    const event = { key: 'Escape', nativeEvent: { isComposing: true }, stopPropagation: vi.fn(), preventDefault: vi.fn() }
    // While a word is being put together Escape is the keyboard's own.
    fire(m, m.all().find((el) => 'data-notepad' in el.props)!, 'onKeyDown', event)
    expect([state().open, event.stopPropagation.mock.calls.length, event.preventDefault.mock.calls.length]).toEqual([true, 1, 0])
    fire(m, m.all().find((el) => 'data-notepad' in el.props)!, 'onKeyDown', { ...event, nativeEvent: { isComposing: false } })
    expect([state().open, event.stopPropagation.mock.calls.length, event.preventDefault.mock.calls.length]).toEqual([false, 2, 1])
    expect(page.document.activeElement).toBe(button)
    expect(m.all().some((el) => 'data-notepad' in el.props)).toBe(false)
  })
})

describe('the focus, when a press takes its own button away', () => {
  it('is the panel’s in the same step: gone, or greyed', () => {
    const m = openPanel()
    deleteIt.focus()
    page.gone(deleteIt)
    expect(page.document.activeElement).toBe(page.document.body)
    page.changed()
    expect(page.document.activeElement).toBe(panel)
    expect(heard(m, panel, ['Backspace', 'Delete', 's', ' '])).toEqual([])
    add.focus()
    page.greyed(add)
    page.changed()
    expect(page.document.activeElement).toBe(panel)
  })

  it('asks to be told of a greyed one: a change of attribute, not of the list', () => {
    const asked: unknown[] = []
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe(_el: unknown, what: unknown): void {
          asked.push(what)
        }
        disconnect(): void {}
      }
    )
    openPanel()
    expect(asked).toEqual([{ childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] }])
  })

  it('stays the editor’s when the person is there: the panel is open, and Backspace is the clip’s', () => {
    const m = openPanel()
    page.mouse(clip)
    page.gone(deleteIt)
    page.changed()
    expect(page.document.activeElement).toBe(clip)
    page.document.body.focus()
    page.changed()
    expect(page.document.activeElement).toBe(page.document.body)
    expect(heard(m, panel)).toEqual(KEYS)
  })
})

describe('the focus goes to what a press brought up', () => {
  const withOne = (): Mounted => {
    usePad.setState({ pad: { ...emptyPad(), reminders: [{ id: 'a', text: 'call the studio', at: '2026-12-26T10:00', doneAt: null }] } })
    return openPanel()
  }
  const at = (m: Mounted, title: string): El => {
    m.render()
    return m.all().find((el) => el.props.title === title)!
  }

  it('a reminder pressed to be changed: the caret is after its words, in the box above', () => {
    const m = withOne()
    expect(page.document.activeElement).toBe(panel)
    fire(m, at(m, 'Change it'), 'onClick', { detail: 0 })
    expect([page.document.activeElement, carets]).toEqual([words, [[5, 5]]])
    // Pressed again with the caret gone somewhere else: back to them.
    done.focus()
    fire(m, at(m, 'Change it'), 'onClick', { detail: 0, currentTarget: { closest: () => ({ querySelector: (what: string) => (what === '[data-notepad-remind]' ? words : null) }) } })
    expect([page.document.activeElement, carets.length, state().editing]).toEqual([words, 2, 'a'])
  })

  it('but not as the boxes are drawn again with one half changed: the arrows between the sections keep it', () => {
    const m = withOne()
    fire(m, at(m, 'Change it'), 'onClick', { detail: 0 })
    add.focus()
    for (const section of ['calendar', 'reminders'] as const) {
      state().show(section)
      m.render()
      expect(page.document.activeElement, section).toBe(add)
    }
  })

  it('a note that is opened: the caret is after its last word', () => {
    usePad.setState({ section: 'notes', noteId: null, pad: { ...emptyPad(), notes: [{ id: 'n', text: 'typed', changedAt: 1 }] } })
    const m = openPanel()
    state().openNote('n')
    m.render()
    expect([page.document.activeElement, carets]).toEqual([area, [[5, 5]]])
  })

  it('the question before a delete: its harmless answer', () => {
    const m = withOne()
    fire(m, at(m, 'Delete'), 'onClick', { detail: 0 })
    expect(page.document.activeElement).toBe(keepIt)
  })
})

/*
 * Each of Done, X, Delete it and Save takes its own button away, and the panel
 * has the focus. Tab went on from the panel's top: with nine reminders "Delete
 * it" was 24 stops off, and after Done the next was the first section's tab
 * (measured in Chromium, on the built page).
 */
describe('where Tab goes on from, when a press took its own button away', () => {
  let m: Mounted
  let rows: Spot[]
  let its: Spot[][]
  let inTab: Spot, otherDay: Spot
  const tab = (shift = false): { to: string; prevented: boolean } => {
    const { prevented } = page.key('Tab', m, panel, shift)
    return { to: page.document.activeElement!.name, prevented }
  }
  /** The thing pressed, and what goes with it; the panel then has the focus. */
  const pressed = (at: Spot, gone: Spot): void => {
    at.focus()
    page.gone(gone)
    page.changed()
    expect(page.document.activeElement).toBe(panel)
  }

  beforeEach(() => {
    inTab = page.spot('Reminders', [], { tabIndex: 0 })
    const others = [page.spot('Calendar', [], { tabIndex: -1 }), page.spot('Notes', [], { tabIndex: -1 })]
    otherDay = page.spot('another day', [], { tabIndex: -1 })
    words = page.spot('Remind me to', [], { tag: 'input', type: 'text' })
    add = page.spot('Add')
    const form = page.spot('the boxes', [words, add], { tag: 'form' })
    its = ['1', '2', '3'].map((n) => ['Done', 'Change it', 'Delete'].map((what) => page.spot(`${what} ${n}`)))
    rows = its.map((buttons, i) => page.spot(`row ${i + 1}`, buttons, { tag: 'li' }))
    const list = page.spot('the list', [...rows, ...its.flat()], { tag: 'ul' })
    panel = page.spot('the panel', [inTab, ...others, otherDay, form, words, add, list, ...rows, ...its.flat()], { tag: 'div' })
    Object.assign(panel, { getBoundingClientRect: () => ({ top: 40 }) })
    m = openPanel()
  })

  it('a row that has gone: the row after it, and back from there the one before', () => {
    pressed(its[1][0], rows[1])
    expect(tab()).toEqual({ to: 'Done 3', prevented: true })
    panel.focus()
    expect(tab(true)).toEqual({ to: 'Delete 1', prevented: true })
  })

  it('the last row: the one before it, and with no row left the boxes over them', () => {
    pressed(its[2][0], rows[2])
    expect(tab().to).toBe('Done 2')
    pressed(its[1][0], rows[1])
    expect(tab().to).toBe('Done 1')
    pressed(its[0][0], rows[0])
    expect(tab(true).to).toBe('Add')
  })

  it('a button greyed by its own press: the next one, and no tab or day the arrows reach', () => {
    inTab.focus()
    page.greyed(inTab)
    page.changed()
    expect(tab()).toEqual({ to: 'Remind me to', prevented: true })
  })

  it('never goes round: past the last the browser goes on from it, and back from the first to what stands before the panel', () => {
    its[2][2].focus()
    page.greyed(its[2][2])
    page.changed()
    // The last there is now, and the press is the browser's, which takes it out of the panel.
    expect(tab()).toEqual({ to: 'Change it 3', prevented: false })
    inTab.focus()
    page.greyed(inTab)
    page.changed()
    expect(tab(true)).toEqual({ to: 'the panel', prevented: false })
  })

  it('and in between it is the browser’s: nothing is held', () => {
    for (const at of [words, its[0][0], its[2][2]]) {
      at.focus()
      for (const shift of [false, true]) expect(tab(shift)).toEqual({ to: at.name, prevented: false })
    }
  })

  it('keeps no place once the panel is shut', () => {
    const before = page.keyListeners()
    m.unmount()
    expect(page.keyListeners()).toBeLessThan(before)
    expect(page.keyListeners()).toBe(0)
  })
})

describe('a press outside', () => {
  it('lets go of what had the focus in here, though the timeline cancels its presses', () => {
    const m = openPanel()
    for (const at of [day, add, area, panel]) {
      at.focus()
      page.mouse(clip, true)
      expect(page.document.activeElement, at.name).toBe(page.document.body)
      page.changed()
      expect(heard(m, panel, ['Backspace', ' ', 's'])).toEqual(['Backspace', ' ', 's'])
    }
    // The Notepad stays open: notes are written against what is playing.
    expect(state().open).toBe(true)
  })

  it('on a reminder’s pop-up, or in a card, does not: the caret stays in the note', () => {
    openPanel()
    popup.ownKeys = true
    area.focus()
    page.mouse(done, true)
    expect(page.document.activeElement).toBe(area)
    page.mouse(inSettings, true)
    expect(page.document.activeElement).toBe(area)
  })

  it('its listeners go with it', () => {
    const m = openPanel()
    m.unmount()
    area.focus()
    page.mouse(clip, true)
    expect([page.document.activeElement, page.watching()]).toEqual([area, 0])
  })
})

describe('a reminder’s pop-up', () => {
  const due = (...ids: string[]): Mounted => {
    usePad.setState({ pad: { ...emptyPad(), reminders: ids.map((id) => ({ id, text: `call ${id}`, at: '2026-12-25T17:00', doneAt: null })) } })
    state().tick()
    return mountTree(createElement(ReminderCard), host)
  }
  const press = (m: Mounted, label: string): void => fire(m, m.all().find((el) => el.props['aria-label'] === label)!, 'onClick', { detail: 0 })
  const card = (m: Mounted): El => m.all().find((el) => 'data-reminder' in el.props)!

  it('takes nothing when it comes: neither the focus nor, pressed, the caret', () => {
    clip.focus()
    const m = due('a')
    page.changed()
    expect(page.document.activeElement).toBe(clip)
    const e = { preventDefault: vi.fn() }
    fire(m, card(m), 'onMouseDown', e)
    expect(e.preventDefault).toHaveBeenCalledTimes(1)
    for (const el of m.all()) expect(el.props.autoFocus).toBeUndefined()
  })

  it('reached with Tab, its keys are its own', () => {
    const m = due('a')
    for (const key of KEYS.filter((k) => k !== 'Escape')) {
      done.focus()
      expect(page.key(key, m, popup).heard, key).toBe(false)
    }
    expect(menuTextFocus(done as unknown as Element, false)).toBe(true)
  })

  it('answered from the keyboard, the next one has it, and after the last the editor', () => {
    const m = due('a', 'b')
    done.focus()
    press(m, 'Done: call a')
    expect(page.document.activeElement).toBe(popup)
    press(m, 'In 10 minutes: call b')
    expect(page.document.activeElement).toBe(page.document.body)
    expect(m.all()).toEqual([])
  })

  it('answered with the mouse, the focus is where it was', () => {
    const m = due('a')
    area.focus()
    press(m, 'Done: call a')
    expect(page.document.activeElement).toBe(area)
  })

  it('Escape hides it, and does not also leave full screen', () => {
    const m = due('a', 'b')
    done.focus()
    expect(page.key('Escape', m, popup)).toEqual({ heard: false, prevented: true })
    expect([m.all(), page.document.activeElement]).toEqual([[], page.document.body])
  })
})
