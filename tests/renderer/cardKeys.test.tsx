import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { menuTextFocus } from '../../src/renderer/src/components/ui/cardKeys'
import { cardPage, type Spot } from './cardPage'
import { mountTree, type El, type Mounted } from './cardRunner'

/*
 * The one rule for the keyboard while a card is over the editor
 * (ui/cardKeys.ts), driven on all four that have it: Settings, the setup card,
 * the Report card and the keyboard's own list. With a clip selected under one, Backspace, Delete, S,
 * Space and Cmd+X must change nothing: pressed on one of the card's buttons,
 * with the focus fallen to the page, and right after a press that took its own
 * button off the screen. The menu's half is `menuTextFocus`, and what the menu
 * then does with it is tests/editMenuText.test.ts's.
 *
 * The page is a stand-in (cardPage.ts): real presses and keys are the harness
 * page's and the built app's to show.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  const store = { ...real.usePacks }
  return { ...real, usePacks: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { SettingsWindow } = await import('../../src/renderer/src/components/SettingsWindow')
const { SetupScreen } = await import('../../src/renderer/src/components/SetupScreen')
const { ReportProblem } = await import('../../src/renderer/src/components/ReportProblem')
const { Shortcuts } = await import('../../src/renderer/src/components/Shortcuts')

const never = () => new Promise<never>(() => undefined)
let page = cardPage()
let first: Spot
let last: Spot
let card: Spot
let behind: Spot
const closed = vi.fn()

beforeEach(() => {
  closed.mockClear()
  page = cardPage()
  first = page.spot('its first button')
  last = page.spot('its last button')
  card = page.spot('the card', [first, last], { tag: 'div' })
  behind = page.spot('a button behind it')
  vi.stubGlobal('document', page.document)
  vi.stubGlobal('MutationObserver', page.MutationObserver)
  vi.stubGlobal('window', {
    ...page.window,
    forge: {
      directorStatus: never,
      directorSettings: never,
      reportPreview: never,
      setSetting: async () => ({}),
      assetPacks: async () => [],
      onPackProgress: () => () => undefined
    }
  })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

type Draw = (covered: boolean) => ReactNode
const CARDS: [string, () => void, Draw, () => boolean][] = [
  ['Settings', () => useEditor.setState({ settingsOpen: true }), (covered) => createElement(SettingsWindow, { covered, onReport: () => undefined }), () => !useEditor.getState().settingsOpen],
  ['the setup card', () => useEditor.setState({ setupOpen: true }), (covered) => createElement(SetupScreen, { covered }), () => !useEditor.getState().setupOpen],
  ['the Report card', () => undefined, (covered) => createElement(ReportProblem, { covered, onClose: closed }), () => closed.mock.calls.length > 0],
  ['the shortcuts list', () => undefined, (covered) => createElement(Shortcuts, { covered, onClose: closed }), () => closed.mock.calls.length > 0]
]
/** The card as it is drawn, its tabIndex too: without one it could not have the focus, on the page as here. */
const host = (el: El): unknown => {
  if (!('data-own-keys' in el.props)) return null
  card.tabIndex = el.props.tabIndex as number | undefined
  return card
}
const mount = (open: () => void, draw: Draw, covered = false): Mounted => {
  open()
  return mountTree(draw(covered), host)
}
const focus = (): string => page.document.activeElement!.name
/** The editor's keys, as App.tsx binds them: Delete and its twin, Split, Play, the playhead, and x for Cmd+X. */
const EDITORS = ['Backspace', 'Delete', 's', ' ', 'x', 'z', 'ArrowLeft', 'Home']

describe.each(CARDS)('%s', (_name, open, draw, isClosed) => {
  it('keeps every key pressed on one of its buttons', () => {
    const m = mount(open, draw)
    first.focus()
    for (const key of EDITORS) expect(page.key(key, m, card).heard, key).toBe(false)
    expect(focus()).toBe('its first button')
    // They stop, and still do what a key does there: Enter and Space press the button, a letter is typed.
    for (const key of ['Enter', ' ', 's', 'Backspace']) expect(page.key(key, m, card).prevented, key).toBe(false)
  })

  it('stops a key pressed with the focus on the page or on something behind it, and takes the focus back', () => {
    const m = mount(open, draw)
    for (const spot of [page.document.body, behind]) {
      for (const key of EDITORS) {
        spot.focus()
        expect(page.key(key, m, card).heard, key).toBe(false)
        expect(focus(), key).toBe('the card')
      }
    }
  })

  it('takes the focus in the same step when a press took its own button away, and leaves it alone when it did not', () => {
    mount(open, draw)
    page.document.body.focus()
    page.changed()
    expect(focus()).toBe('the card')
    last.focus()
    page.changed()
    expect(focus()).toBe('its last button')
  })

  it('goes round with Tab: past the last is the first, back from the first is the last, and in between the page’s own', () => {
    const m = mount(open, draw)
    last.focus()
    expect(page.key('Tab', m, card)).toEqual({ heard: false, prevented: true })
    expect(focus()).toBe('its first button')
    expect(page.key('Tab', m, card, true)).toEqual({ heard: false, prevented: true })
    expect(focus()).toBe('its last button')
    // The page moves the focus itself here: nothing is prevented.
    expect(page.key('Tab', m, card, true)).toEqual({ heard: false, prevented: false })
    // From the page: into the card, never past it.
    page.document.body.focus()
    page.key('Tab', m, card, true)
    expect(focus()).toBe('its first button')
  })

  it('closes on Escape, wherever the focus is, and marks it handled so full screen stays', () => {
    const m = mount(open, draw)
    behind.focus()
    expect(page.key('Escape', m, card)).toEqual({ heard: true, prevented: true })
    expect(isClosed()).toBe(true)
  })

  it('stays for an Escape in the middle of a Telugu word: that one is the keyboard’s own', () => {
    const m = mount(open, draw)
    first.focus()
    expect(page.key('Escape', m, card, false, true).prevented).toBe(false)
    expect(isClosed()).toBe(false)
  })

  it('under a card over it: every key and the focus are that one’s, and Escape does not close this one', () => {
    const m = mount(open, draw, true)
    behind.focus()
    for (const key of [...EDITORS, 'Escape']) expect(page.key(key, m, card).heard, key).toBe(true)
    page.document.body.focus()
    page.changed()
    expect(focus()).toBe('the page')
    expect(isClosed()).toBe(false)
  })

  it('leaves nothing on the window once it is gone', () => {
    const m = mount(open, draw)
    expect([page.keyListeners() > 0, page.watching()]).toEqual([true, 1])
    m.unmount()
    expect([page.keyListeners(), page.watching()]).toEqual([0, 0])
  })
})

/*
 * The focus given back is the whole card's, and from there Tab began at its top
 * again: with the keyboard alone, the question that Remove opens was four stops
 * away, and Download after Check now five (measured in Chromium 149; before the
 * window, one). The things below stand as they do on those two pages.
 */
describe.each(CARDS)('where Tab goes on from after a press, in %s', (_name, open, draw) => {
  let back: Spot
  let repair: Spot
  let remove: Spot
  let box: Spot
  let keep: Spot
  let question: Spot
  let words: Spot
  let after: Spot
  let m: Mounted

  beforeEach(() => {
    back = page.spot('Back')
    repair = page.spot('Repair')
    remove = page.spot('Remove')
    box = page.spot('also remove the downloaded models', [], { tag: 'input', type: 'checkbox' })
    keep = page.spot('Keep it')
    question = page.spot('the question', [box, keep], { tag: 'div' })
    const section = page.spot('the section', [repair, remove, box, keep, question], { tag: 'section' })
    words = page.spot('a sentence', [], { tag: 'p' })
    after = page.spot('the one after it')
    card = page.spot('the card', [back, repair, remove, box, keep, question, section, words, after], { tag: 'div' })
    m = mount(open, draw)
  })
  const tab = (shift = false): string => {
    page.key('Tab', m, card, shift)
    return focus()
  }

  it('a button its own press greyed: the next one, which is what the press brought up', () => {
    remove.focus()
    page.greyed(remove)
    expect(focus()).toBe('the page')
    page.changed()
    expect(focus()).toBe('the card')
    expect(tab()).toBe('also remove the downloaded models')
  })

  it('and with Tab pressed before anything came up, from the page itself', () => {
    remove.focus()
    page.greyed(remove)
    expect(tab(true)).toBe('Repair')
  })

  it('a button that has gone with what held it: the start of the nearest part that is left', () => {
    keep.focus()
    page.gone(question)
    page.changed()
    expect(focus()).toBe('the card')
    expect(tab()).toBe('Repair')
    // And back from there, what stands before that part.
    keep.isConnected = true
    card.focus()
    expect(tab(true)).toBe('Back')
  })

  it('words pressed with the mouse: from those words', () => {
    remove.focus()
    page.mouse(words)
    expect(focus()).toBe('the card')
    expect(tab()).toBe('the one after it')
  })

  it('nothing used yet: its first, and back from there its last', () => {
    card.focus()
    expect(tab()).toBe('Back')
    page.key('Tab', m, card, true)
    expect(focus()).toBe('the one after it')
  })

  it('stops at no greyed button and at no radio but the chosen one, which the arrows change', () => {
    const chosen = page.spot('Small, chosen', [], { tag: 'input', type: 'radio', checked: true })
    const radio = page.spot('Medium', [], { tag: 'input', type: 'radio' })
    const link = page.spot('3dit.meme', [], { tag: 'a' })
    const greyed = page.spot('Send', [], { disabled: true })
    card.inside.push(chosen, radio, link, greyed)
    // The last thing it stops at is the link: past it is the first, never the radio and never the greyed one.
    after.focus()
    expect(page.key('Tab', m, card).prevented).toBe(false)
    link.focus()
    expect(tab()).toBe('Back')
    expect(tab(true)).toBe('3dit.meme')
    // With the link gone the last is the chosen radio.
    page.gone(link)
    back.focus()
    expect(tab(true)).toBe('Small, chosen')
  })
})

describe('two cards', () => {
  /*
   * React can draw between two listeners of one key press: the card on top
   * closes, the one under it is not covered any more, and the same Escape
   * arrives there, handled (tried in Chromium 149: Report open, then Help > Set
   * Up…, and one Escape closed both).
   */
  it.each(CARDS)('%s keeps an Escape that a card over it has taken, and closes on its own', (_name, open, draw, isClosed) => {
    const m = mount(open, draw)
    const taken = (e: { preventDefault: () => void }): void => e.preventDefault()
    page.window.addEventListener('keydown', taken as never, true)
    page.key('Escape', m, card)
    expect(isClosed()).toBe(false)
    page.window.removeEventListener('keydown', taken as never, true)
    page.key('Escape', m, card)
    expect(isClosed()).toBe(true)
  })

  it.each(CARDS.filter(([name]) => ['the setup card', 'the shortcuts list'].includes(name)))('%s takes the focus as it opens, but not opened under another', (_name, open, draw) => {
    behind.focus()
    mount(open, draw, true)
    expect(focus()).toBe('a button behind it')
    mount(open, draw)
    expect(focus()).toBe('the card')
  })

  it('the setup card opened under the Report has the focus once that one closes', () => {
    behind.focus()
    const m = mount(CARDS[1][1], CARDS[1][2], true)
    page.document.body.focus()
    m.render(CARDS[1][2](false))
    expect(focus()).toBe('the card')
  })

  it.each(CARDS)('%s gives the focus back to what had it, if it is still on the page, and not from a card that has it by now', (_name, open, draw) => {
    for (const [there, by, then] of [[true, page.document.body, 'a button behind it'], [false, page.document.body, 'the page'], [true, last, 'its last button']] as const) {
      behind.focus()
      const m = mount(open, draw)
      behind.isConnected = there
      by.focus()
      m.unmount()
      expect(focus()).toBe(then)
      behind.isConnected = true
    }
  })

  it('Report over Settings: one Escape closes the Report alone, even if Settings hears of it before it is drawn as covered', () => {
    const settings = mount(CARDS[0][1], CARDS[0][2], true)
    page.key('Escape', settings, card)
    expect(useEditor.getState().settingsOpen).toBe(true)
    // React can draw between two listeners: the Report has gone, Settings is not covered any more, and the same Escape arrives, handled.
    settings.render(CARDS[0][2](false))
    const taken = (e: { preventDefault: () => void }): void => e.preventDefault()
    page.window.addEventListener('keydown', taken as never, true)
    page.key('Escape', settings, card)
    expect(useEditor.getState().settingsOpen).toBe(true)
    page.window.removeEventListener('keydown', taken as never, true)
    page.key('Escape', settings, card)
    expect(useEditor.getState().settingsOpen).toBe(false)
  })
})

describe('whose the Edit menu’s keys are (menuTextFocus)', () => {
  const button = (own: boolean): Element => ({ tagName: 'BUTTON', closest: (selector: string) => (own && selector === '[data-own-keys]' ? {} : null) }) as unknown as Element

  it('the page’s own under a card, whatever has the focus, and the timeline’s again when it has gone', () => {
    for (const active of [null, button(false), button(true)]) expect(menuTextFocus(active, true)).toBe(true)
    expect(menuTextFocus(null, false)).toBe(false)
    expect(menuTextFocus(button(false), false)).toBe(false)
  })

  it('the page’s own in a panel that keeps its keys, and in a text box, with no card open', () => {
    expect(menuTextFocus(button(true), false)).toBe(true)
    expect(menuTextFocus({ tagName: 'INPUT', type: 'text', closest: () => null } as unknown as Element, false)).toBe(true)
    // A slider is not text: Cmd+C on one still copies the selected clip.
    expect(menuTextFocus({ tagName: 'INPUT', type: 'range', closest: () => null } as unknown as Element, false)).toBe(false)
  })

  it('is what App tells the menu, for each of the four cards, and again once a card is off the page', () => {
    const app = readFileSync(resolve(__dirname, '../../src/renderer/src/App.tsx'), 'utf8')
    const count = (needle: string): number => app.split(needle).length - 1
    expect(count('textFocus: ')).toBe(1)
    expect(count('textFocus: menuTextFocus(document.activeElement, cardOpen),')).toBe(1)
    expect(count('const cardOpen = useEditor((s) => s.settingsOpen || s.setupOpen) || shortcutsOpen || reportOpen\n')).toBe(1)
    // The report runs again on the change: no focus event says that a card has gone.
    expect([...app.matchAll(/document\.removeEventListener\('focusout', report\)\s*\}\s*(?:\/\/[^\n]*\s*)*\}, \[cardOpen\]\)/g)]).toHaveLength(1)
  })
})
