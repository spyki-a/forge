import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { emptyPad } from '@shared/notepad'
import { cardPage, type Spot } from './cardPage'
import { fire, mountTree, type El, type Mounted } from './cardRunner'

/*
 * One key rule and one Escape for everything that lies over the editor at the
 * same time: the Notepad open, a reminder's pop-up over it, and the cards the
 * menu opens over both. Each alone is cardKeys.test.tsx's and
 * notepadKeys.test.tsx's; what neither sees is a person who asks for a card
 * while a note is half typed, shuts it, and goes on typing: left to the page,
 * that typing splits and deletes clips.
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
vi.mock('../../src/renderer/src/notepad', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/notepad')>()
  const store = { ...real.usePad }
  return { ...real, usePad: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { usePad } = await import('../../src/renderer/src/notepad')
const { NotepadButton } = await import('../../src/renderer/src/components/Notepad')
const { ReminderCard } = await import('../../src/renderer/src/components/ReminderCard')
const { SettingsWindow } = await import('../../src/renderer/src/components/SettingsWindow')
const { SetupScreen } = await import('../../src/renderer/src/components/SetupScreen')
const { ReportProblem } = await import('../../src/renderer/src/components/ReportProblem')
const { Shortcuts } = await import('../../src/renderer/src/components/Shortcuts')

const never = () => new Promise<never>(() => undefined)
const CARDS = ['settings', 'setup', 'shortcuts', 'report'] as const
type Card = (typeof CARDS)[number]

let page = cardPage()
let button: Spot, note: Spot, panel: Spot, popup: Spot, done: Spot, clip: Spot
/** Each card and a button in it, by the mark it is drawn with. */
let spots: Record<Card, { card: Spot; inside: Spot }>
let up: { shortcuts: boolean; report: boolean }

const isUp = (card: Card): boolean => (card === 'settings' ? useEditor.getState().settingsOpen : card === 'setup' ? useEditor.getState().setupOpen : up[card])
const open = (card: Card): void => {
  if (card === 'settings') useEditor.getState().setSettingsOpen(true)
  else if (card === 'setup') useEditor.getState().setSetupOpen(true)
  else up[card] = true
}

/** The parts as App.tsx draws them, in its order; and a card that has gone takes the focus in it along, before any effect hears of it. */
function Everything(): ReactNode {
  for (const card of CARDS) if (!isUp(card) && spots[card].card.contains(page.document.activeElement)) page.document.activeElement = page.document.body
  if (!usePad.getState().open && panel.contains(page.document.activeElement)) page.document.activeElement = page.document.body
  const { shortcuts, report } = up
  return [
    createElement(NotepadButton, { key: 'notepad' }),
    createElement(SettingsWindow, { key: 'settings', covered: shortcuts || report, onReport: () => undefined }),
    createElement(SetupScreen, { key: 'setup', covered: shortcuts || report }),
    shortcuts && createElement(Shortcuts, { key: 'shortcuts', covered: report, onClose: () => void (up.shortcuts = false) }),
    report && createElement(ReportProblem, { key: 'report', covered: false, onClose: () => void (up.report = false) }),
    createElement(ReminderCard, { key: 'reminder' })
  ]
}

const host = (el: El): unknown => {
  const at =
    'data-notepad' in el.props ? panel
    : 'data-reminder' in el.props ? popup
    : 'data-notepad-button' in el.props ? button
    : 'data-notepad-note' in el.props ? note
    : 'data-settings-card' in el.props ? spots.settings.card
    : 'data-setup-card' in el.props ? spots.setup.card
    : 'data-report-card' in el.props ? spots.report.card
    : el.props['aria-labelledby'] === 'shortcuts-title' ? spots.shortcuts.card
    : null
  if (at) {
    at.tabIndex = el.props.tabIndex as number | undefined
    at.ownKeys = 'data-own-keys' in el.props
  }
  // Its message box has autoFocus: the browser gives it the focus as it is drawn, before any effect runs.
  if (at === spots.report.card) spots.report.inside.focus()
  return at
}
const focus = (): string => page.document.activeElement!.name
/** A key on whatever has the focus, through whatever that thing is in. */
const key = (m: Mounted, name: string): { heard: boolean; prevented: boolean } => {
  const holds = [panel, popup, ...CARDS.map((card) => spots[card].card)].find((s) => s.contains(page.document.activeElement))
  return page.key(name, m, holds ?? panel)
}
/** Backspace, Split, Play, Cut and the playhead: what the editor would do to the clip that is selected. */
const EDITORS = ['Backspace', 'Delete', 's', ' ', 'x', 'ArrowLeft']
const there = (): unknown => ({ notepad: usePad.getState().open, reminder: usePad.getState().popped.length, cards: CARDS.filter(isUp) })

beforeEach(() => {
  page = cardPage()
  up = { shortcuts: false, report: false }
  clip = page.spot('a clip', [], { tag: 'div', tabIndex: -1 })
  button = page.spot('the Notepad button')
  note = page.spot('the note', [], { tag: 'textarea' })
  panel = page.spot('the Notepad', [note], { tag: 'div' })
  spots = Object.fromEntries(
    CARDS.map((card) => {
      const inside = page.spot(`a button in ${card}`)
      return [card, { inside, card: page.spot(card, [inside], { tag: 'div' }) }]
    })
  ) as typeof spots
  done = page.spot('Done')
  popup = page.spot('the pop-up', [done], { tag: 'div' })
  Object.assign(panel, { getBoundingClientRect: () => ({ top: 40 }) })
  Object.assign(note, { value: 'typed', setSelectionRange: () => undefined })
  vi.stubGlobal('document', { ...page.document, hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined })
  Object.defineProperty(document, 'activeElement', { get: () => page.document.activeElement })
  vi.stubGlobal('MutationObserver', page.MutationObserver)
  // Two of the window's events nothing here sends.
  const quiet = new Set(['resize', 'focus'])
  vi.stubGlobal('window', {
    ...page.window,
    addEventListener: (type: string, fn: never, way?: boolean) => (quiet.has(type) ? undefined : page.window.addEventListener(type, fn, way)),
    removeEventListener: (type: string, fn: never, way?: boolean) => (quiet.has(type) ? undefined : page.window.removeEventListener(type, fn, way)),
    innerHeight: 652,
    forge: {
      readPad: never,
      putPad: never,
      directorStatus: never,
      directorSettings: never,
      reportPreview: never,
      setSetting: async () => ({}),
      assetPacks: async () => [],
      onPackProgress: () => () => undefined
    }
  })
  useEditor.setState(useEditor.getInitialState())
  // A note half typed, and a reminder due an hour ago whose pop-up stands over it.
  usePad.setState(
    {
      ...usePad.getInitialState(),
      ready: true,
      open: true,
      section: 'notes',
      noteId: 'n',
      pad: { ...emptyPad(), notes: [{ id: 'n', text: 'typed', changedAt: 1 }], reminders: [{ id: 'r', text: 'call', at: '2020-01-01T10:00', doneAt: null }] }
    },
    true
  )
  usePad.getState().tick()
})
afterEach(() => {
  vi.unstubAllGlobals()
  usePad.setState(usePad.getInitialState(), true)
})

describe.each(CARDS)('%s, opened from the menu while a note is being typed', (name) => {
  it('has every key but the pop-up’s own, one Escape shuts it alone, and the typing goes on in the note', () => {
    const m = mountTree(createElement(Everything), host)
    expect(focus()).toBe('the note')
    open(name)
    m.render()
    // Wherever the focus is, the clip under it all is safe; and the note takes no letter meant for the card.
    for (const at of [spots[name].card, spots[name].inside, page.document.body, note, clip]) {
      for (const k of EDITORS) {
        at.focus()
        expect(key(m, k).heard, `${k} on ${at.name}`).toBe(false)
        expect(spots[name].card.contains(page.document.activeElement), `${k} on ${at.name}`).toBe(true)
      }
    }
    expect(there()).toEqual({ notepad: true, reminder: 1, cards: [name] })
    spots[name].inside.focus()
    expect(key(m, 'Escape').prevented).toBe(true)
    expect(there()).toEqual({ notepad: true, reminder: 1, cards: [] })
    expect(focus()).toBe('the note')
    for (const k of EDITORS) expect(key(m, k).heard, k).toBe(false)
    // Its own Escape, and then the page's again: full screen's.
    expect(key(m, 'Escape')).toEqual({ heard: false, prevented: true })
    expect(there()).toEqual({ notepad: false, reminder: 1, cards: [] })
    expect(focus()).toBe('the Notepad button')
    expect(key(m, 'Escape')).toEqual({ heard: true, prevented: false })
    expect(there()).toEqual({ notepad: false, reminder: 1, cards: [] })
  })

  it('a reminder is answered over it with the mouse, and the card keeps the focus', () => {
    const m = mountTree(createElement(Everything), host)
    open(name)
    m.render()
    spots[name].inside.focus()
    // The pop-up cancels its own press (notepadKeys.test.tsx).
    page.mouse(done, true)
    fire(m, m.all().find((el) => el.props['aria-label'] === 'Done: call')!, 'onClick', { detail: 1 })
    page.changed()
    expect(there()).toEqual({ notepad: true, reminder: 0, cards: [name] })
    expect(focus()).toBe(`a button in ${name}`)
    for (const k of EDITORS) expect(key(m, k).heard, k).toBe(false)
  })
})

it('each lies over what it may cover: the Notepad under every card, a reminder over them all', () => {
  const z = (m: Mounted, mark: (el: El) => boolean): number => {
    const found = m.all().filter(mark).map((el) => /\bz-(?:\[(\d+)\]|(\d+))/.exec(String(el.props.className))!)
    expect(found).toHaveLength(1)
    return Number(found[0][1] ?? found[0][2])
  }
  const m = mountTree(createElement(Everything), host)
  const [notepad, reminder] = [z(m, (el) => 'data-notepad' in el.props), z(m, (el) => 'data-reminder' in el.props)]
  for (const name of CARDS) {
    open(name)
    m.render()
    // The dimmed part, which holds the card.
    const card = z(m, (el) => /^fixed inset-0 /.test(String(el.props.className)))
    expect([notepad < card, card < reminder], name).toEqual([true, true])
    spots[name].inside.focus()
    key(m, 'Escape')
    expect(there(), name).toMatchObject({ cards: [] })
  }
})

it('Report over Settings over the Notepad: an Escape each, from the top down', () => {
  const m = mountTree(createElement(Everything), host)
  open('settings')
  m.render()
  spots.settings.inside.focus()
  // The window remembers what the focus was on in it.
  fire(m, m.all().find((el) => 'data-settings-card' in el.props)!, 'onFocus', { target: spots.settings.inside })
  open('report')
  m.render()
  spots.report.inside.focus()
  const seen: unknown[] = []
  for (let i = 0; i < 3; i++) {
    expect(key(m, 'Escape').prevented).toBe(true)
    seen.push([there(), focus()])
  }
  expect(seen).toEqual([
    [{ notepad: true, reminder: 1, cards: ['settings'] }, 'a button in settings'],
    [{ notepad: true, reminder: 1, cards: [] }, 'the note'],
    [{ notepad: false, reminder: 1, cards: [] }, 'the Notepad button']
  ])
})
