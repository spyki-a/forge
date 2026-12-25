import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { APP_NAME } from '@shared/appName'
import { REPORT_CANCEL, REPORT_CLOSE } from '@shared/report'
import { SETTINGS_PAGES, type SettingsPageId } from '@shared/settingsPages'
import { SETUP_AFTER_HELPER, SETUP_NOT_HERE, SETUP_SPEECH_UNLOCKS } from '@shared/setup'
import { MODEL_PRESSES_NETWORK } from '@shared/sidecar/row'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { SELFTEST_GROUP_NAMES } from '@shared/sidecar/selftest'
import type { SidecarStatus } from '@shared/sidecar/status'
import { cardPage, type Spot } from './cardPage'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The settings window (SettingsWindow.tsx), over cardRunner.ts and the real
 * store: the six cards, the page that opens under them, who lands where, what is asked
 * and when, and a double-click on anything that moves what is under the
 * pointer. The keyboard is tests/renderer/cardKeys.test.tsx's, each section's
 * own words and presses settingsPanel.test.tsx's and settingsPanelRender.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { SettingsWindow } = await import('../../src/renderer/src/components/SettingsWindow')
const { HelperPointer, HelperStatusSection, THIS_PACK, dotClass } = await import('../../src/renderer/src/components/SettingsPanel')
const { ReportProblem } = await import('../../src/renderer/src/components/ReportProblem')
const { Shortcuts } = await import('../../src/renderer/src/components/Shortcuts')
const state = () => useEditor.getState()

const ready = (without: string[] = []): SidecarStatus => ({
  state: 'ready',
  hello: { protocolVersion: 1, python: '3.14.8', platform: 'x', capabilities: THIS_PACK.expects.filter((m) => !without.includes(m)), degraded: {}, executable: 'python3', prefix: '', path: [] },
  source: { kind: 'pack', pack: 2, root: 'pack' },
  selftest: Object.fromEntries(SELFTEST_GROUP_NAMES.map((g) => [g, 'ok']))
})
const absent = { state: 'absent', offer: { supported: true, kind: 'install', bytes: 1, bytesOnDisk: 1, hosts: ['github.com'] } } as SidecarStatus
const failed = { state: 'failed', error: 'The AI helper stopped (code 1)' } as unknown as SidecarStatus
const unsupported = { state: 'absent', offer: { supported: false, reason: 'not here' } } as SidecarStatus

const CONFIG = { provider: 'auto', ollama: { baseUrl: 'http://127.0.0.1:11434', model: '' }, openai: { baseUrl: 'http://127.0.0.1:1234/v1', model: '', hasKey: false } }
/** What main answers, so that what a page asks for after an answer is seen too; anything else asked of it waits for ever. */
const ANSWERS: Record<string, (options?: { model?: string }) => unknown> = {
  directorStatus: () => [],
  directorSettings: () => CONFIG,
  setDirectorSettings: () => CONFIG,
  setSetting: () => ({}),
  updateState: () => ({ version: '9.9.9', notice: true }),
  speechModel: (options) => ({ present: false, bytes: 1, label: 'the speech model', host: 'huggingface.co', model: options?.model ?? 'small' })
}
/**
 * Main, noting EVERY call by its name, so a page that asks for something no
 * test thought of is seen. With a list of spies, a Check now run as the
 * Security page opened passed every test: the stub had no such call, and the
 * store swallowed the error.
 */
let asked: [name: string, ...args: unknown[]][] = []
const main = new Proxy(
  {},
  {
    get: (_none, name: string) => (...args: unknown[]) => {
      asked.push([name, ...args])
      return name in ANSWERS ? Promise.resolve(ANSWERS[name](args[0] as { model?: string })) : new Promise<never>(() => undefined)
    }
  }
)
const askedFor = (name: string): unknown[][] => asked.filter((call) => call[0] === name).map((call) => call.slice(1))

let page = cardPage()
let card: Spot
let title: Spot
/** The cards of the six, as the window finds one again (`querySelector`). */
let cards: Record<string, Spot>
const report = vi.fn()

beforeEach(() => {
  asked = []
  report.mockClear()
  page = cardPage()
  title = page.spot('the title', [], { tag: 'h2' })
  cards = Object.fromEntries(SETTINGS_PAGES.map(({ id }) => [id, page.spot(`the ${id} card`)]))
  card = page.spot('the window', [title, ...Object.values(cards)], { tag: 'div' })
  card.querySelector = (selector) => cards[/^\[data-settings-go="(\w+)"\]$/.exec(selector)?.[1] ?? ''] ?? null
  vi.stubGlobal('document', page.document)
  vi.stubGlobal('MutationObserver', page.MutationObserver)
  vi.stubGlobal('window', { ...page.window, forge: main })
  useEditor.setState({ ...useEditor.getInitialState(), directorConfig: CONFIG as never })
})
afterEach(() => vi.unstubAllGlobals())

/** Each as it is drawn, its tabIndex too: without one it could not have the focus, on the page as here. */
const host = (el: El): unknown => {
  const at = 'data-settings-card' in el.props ? card : el.props.id === 'settings-title' ? title : null
  if (at) at.tabIndex = el.props.tabIndex as number | undefined
  return at
}
const draw = (covered = false): ReactNode => createElement(SettingsWindow, { covered, onReport: report })
const mount = (): Mounted => mountTree(draw(), host)
/** What the store did since the last look, drawn. */
const words = (m: Mounted): string => {
  m.render()
  return m.all().length === 0 ? '' : wordsOfDrawn(m)
}
/** Every piece of text on it, in the page's order, a line each. */
const wordsOfDrawn = (m: Mounted): string => {
  const out: string[] = []
  const own = (node: ReactNode): void => {
    if (Array.isArray(node)) node.forEach((n) => own(n as ReactNode))
    else if (typeof node === 'string' || typeof node === 'number') out.push(String(node))
  }
  for (const el of m.all()) own(el.props.children)
  return out.join('\n')
}
const one = (m: Mounted, test: (el: El) => boolean, what: string): El => {
  m.render()
  const found = m.all().filter(test)
  expect(found, what).toHaveLength(1)
  return found[0]
}
const has = (attribute: string, value?: unknown) => (el: El) => attribute in el.props && (value === undefined || el.props[attribute] === value)
/** A press as the browser sends it: only when nothing on the window dropped it first. */
const tap = (m: Mounted, el: El, detail = 1): boolean => {
  if (!page.press(detail)) return false
  fire(m, el, 'onClick', { detail })
  m.render()
  return true
}
/** The page open under the row, or 'cards' when none is: the row says the same, and no page is left behind it. */
const at = (m: Mounted): string => {
  const cards = one(m, has('data-settings-cards'), 'the cards').props['data-settings-cards']
  const pages = m.all().filter(has('data-settings-body'))
  expect([cards, pages.length]).toEqual(pages.length === 0 ? ['cards', 0] : ['row', 1])
  return pages.length === 0 ? 'cards' : String(pages[0].props['data-settings-body'])
}
const go = (m: Mounted, id: SettingsPageId, detail = 1): boolean => tap(m, one(m, has('data-settings-go', id), id), detail)
const open = (id?: SettingsPageId): Mounted => {
  if (id) state().openSettingsAt(id)
  else state().setSettingsOpen(true)
  return mount()
}

describe('the six cards', () => {
  it('stand in the approved order, each with its name and its few words, and an icon of its own', () => {
    const m = open()
    expect(at(m)).toBe('cards')
    const drawn = m.all().filter(has('data-settings-go'))
    expect(drawn.map((el) => el.props['data-settings-go'])).toEqual(SETTINGS_PAGES.map((p) => p.id))
    expect(drawn.map((el) => (el.props.children as El[]).filter((child) => child?.type === 'span').slice(0, 2).map((child) => wordsOf(child)))).toEqual(SETTINGS_PAGES.map((p) => [p.name, p.words]))
    expect(new Set(drawn.map((el) => (el.props.children as El[])[0].type)).size).toBe(6)
    expect(wordsOf(one(m, has('id', 'settings-title'), 'the title'))).toBe('Settings')
  })

  /** Which card says its page is open, as a screen reader hears it. */
  const opened = (m: Mounted): unknown[] => m.all().filter((el) => 'data-settings-go' in el.props && el.props['aria-expanded'] === true).map((el) => el.props['data-settings-go'])

  it('each opens its page under all six, called what the card is called, and pressed again shuts it', () => {
    const m = open()
    expect(opened(m)).toEqual([])
    for (const { id, name } of SETTINGS_PAGES) {
      go(m, id)
      expect([at(m), state().settingsPage, opened(m)]).toEqual([id, id, [id]])
      const body = one(m, has('data-settings-body'), 'the page').props
      expect([body['aria-label'], body.id]).toEqual([name, one(m, has('data-settings-go', id), id).props['aria-controls']])
      expect(m.all().filter(has('data-settings-go'))).toHaveLength(6)
      expect(one(m, has('data-settings-go', id), id).props.title).toBe(`Close ${name}`)
      go(m, id)
      expect([at(m), state().settingsPage, opened(m)]).toEqual(['cards', null, []])
    }
    expect(state().settingsOpen).toBe(true)
  })

  it('from one page a press goes straight to another, and the small cards still say what each is for', () => {
    const m = open('ai')
    go(m, 'about')
    expect([at(m), opened(m)]).toEqual(['about', ['about']])
    const others = SETTINGS_PAGES.filter((p) => p.id !== 'about')
    expect(others.map((p) => one(m, has('data-settings-go', p.id), p.id).props.title)).toEqual(others.map((p) => p.words))
  })

  it.each([
    ['ready', ready(), 'green', 'Running'],
    ['stopped', failed, 'red', 'Not running']
  ])('AI helper’s carries the gear’s dot, the helper %s, and no other card one', (_what, helperStatus, colour, word) => {
    useEditor.setState({ helperStatus })
    const m = open()
    const on = one(m, has('data-settings-go', 'helper'), 'its card')
    const dots = m.all().filter((el) => el.type === 'span' && String(el.props.className).split(' ').includes('rounded-full'))
    expect(dots.map((el) => [el.props.title, String(el.props.className).includes(dotClass(colour as 'green' | 'red'))])).toEqual([[word, true]])
    expect((on.props.children as El[]).includes(dots[0])).toBe(true)
  })

  it('draws nothing while it is shut', () => {
    expect(mount().all()).toEqual([])
  })
})

describe('who lands where', () => {
  it('the gear opens the six cards, whatever page was up when it was last shut', () => {
    state().openSettingsAt('about')
    state().setSettingsOpen(false)
    state().setSettingsOpen(true)
    expect(at(mount())).toBe('cards')
  })

  it.each(SETTINGS_PAGES.map((p) => p.id))('openSettingsAt(%s) lands on that page', (id) => {
    expect(at(open(id))).toBe(id)
  })

  it('"needs the AI helper" lands on AI helper, and the second click of a double-click presses nothing there', () => {
    const m = mountTree(createElement(HelperPointer))
    expect(tap(m, m.all()[0])).toBe(true)
    expect([state().settingsOpen, state().settingsPage]).toEqual([true, 'helper'])
    expect(page.press(2)).toBe(false)
    expect(page.press(1)).toBe(true)
  })
})

describe('what is on each page', () => {
  const FOOT = 'On this machine: transcription, beat finding'
  /** Each once, and in that order. */
  const inOrder = (text: string, parts: string[]): void => {
    for (const part of parts) expect(text.split(part), part).toHaveLength(2)
    const at = parts.map((part) => text.indexOf(part))
    expect(at).toEqual([...at].sort((a, b) => a - b))
  }
  const shown = (id: SettingsPageId, helperStatus: SidecarStatus | null = ready()): { m: Mounted; text: string } => {
    useEditor.setState({ helperStatus })
    const m = open(id)
    return { m, text: words(m) }
  }

  it('AI models: the model servers and the one key box, Pexels last, and no heading that says the page’s name again', () => {
    const { m, text } = shown('ai')
    expect(text).toContain('The Director plans with one of these.')
    expect(m.all().filter(has('type', 'password'))).toHaveLength(1)
    expect(text.trim().split('\n').at(-1)).toBe('Stock photos and clips (Pexels) · coming with Narration')
    expect(m.all().filter((el) => el.type === 'h3')).toEqual([])
  })

  it('AI helper: its row, then its presses, then its foot line, last and once; the speech models are not there', () => {
    const { m, text } = shown('helper')
    expect(m.all().filter(has('data-helper-row'))).toHaveLength(1)
    expect(m.all().filter(has('data-helper-action')).map((el) => el.props['data-helper-action'])).toEqual(['repair', 'remove'])
    inOrder(text, ['Running', 'Repair', 'Remove', FOOT])
    expect(text.trim().split('\n').at(-1)).toContain(FOOT)
    expect(text).not.toContain('AI helper (Python)')
    expect(m.all().filter(has('data-speech-model'))).toEqual([])
  })

  it('and as the setup card draws it, under its own heading, in the same order', () => {
    useEditor.setState({ helperStatus: ready() })
    inOrder(wordsOfDrawn(mountTree(createElement(HelperStatusSection))), ['AI helper (Python)', 'Running', 'Repair', 'Remove', FOOT])
  })

  it('Voice models with a ready helper: the heading, the three lines, where model presses download from, and the hosted voice to come', () => {
    const { m, text } = shown('voice')
    expect(m.all().filter(has('data-speech-line')).map((el) => el.props['data-speech-line'])).toEqual(['small', 'medium', 'large-v3'])
    // The heading is the approved drawing's.
    inOrder(text, ['Speech to words', SETUP_SPEECH_UNLOCKS, 'Small', 'Medium', 'Large', MODEL_PRESSES_NETWORK, 'Hosted voice', 'coming with Narration'])
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
  })

  const STARTING = 'The AI helper is starting.'
  const NOT_WHOLE = 'Needs the AI helper, which is not fully working.'
  const offered = (kind: string): SidecarStatus => ({ ...absent, offer: { ...(absent as { offer: object }).offer, kind } }) as SidecarStatus

  /*
   * "Comes after the AI helper." stood there for an installed one too: while it
   * started, at every launch, and once it had stopped, which reads as "not
   * installed".
   */
  it.each([
    ['not installed', absent, SETUP_AFTER_HELPER],
    ['being installed', { state: 'installing', stage: 'downloading' } as SidecarStatus, SETUP_AFTER_HELPER],
    ['stopped', failed, NOT_WHOLE],
    ['damaged', { ...offered('repair'), state: 'damaged', reason: 'x' } as SidecarStatus, NOT_WHOLE],
    ['an older one, waiting for its update', offered('update'), NOT_WHOLE],
    ['ready without the transcriber', ready([SIDECAR_METHODS.transcribe]), NOT_WHOLE]
  ])('Voice models is never empty, the helper %s: it says why, and a press goes there', (_what, helperStatus, why) => {
    const { m, text } = shown('voice', helperStatus)
    expect([STARTING, SETUP_AFTER_HELPER, NOT_WHOLE].filter((line) => text.includes(line))).toEqual([why])
    expect(m.all().filter(has('data-speech-line'))).toEqual([])
    const press = one(m, has('data-settings-open-helper'), 'Open AI helper')
    expect(wordsOf(press)).toBe('Open AI helper')
    tap(m, press)
    expect(at(m)).toBe('helper')
    expect(page.press(2)).toBe(false)
  })

  it.each([
    ['starting', { state: 'starting' } as unknown as SidecarStatus],
    ['not heard from yet', null]
  ])('Voice models with the helper %s: it says so, with nothing to press, and the lines come by themselves', (_what, helperStatus) => {
    const { m, text } = shown('voice', helperStatus)
    expect([STARTING, SETUP_AFTER_HELPER, NOT_WHOLE].filter((line) => text.includes(line))).toEqual([STARTING])
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
    useEditor.setState({ helperStatus: ready() })
    m.render()
    expect(m.all().filter(has('data-speech-line'))).toHaveLength(3)
  })

  it('Voice models on a computer the helper is not built for: it says so, and there is no press to a dead end', () => {
    const { m, text } = shown('voice', unsupported)
    expect(text).toContain(SETUP_NOT_HERE)
    expect(text).not.toContain(SETUP_AFTER_HELPER)
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
  })

  it('Telegram says it is not ready, that nothing is connected and nothing is sent, and has nothing to press', () => {
    const { m, text } = shown('telegram')
    for (const line of ['Not ready yet.', 'The plan: send 3dit a link from your phone, and get clips back.', 'Nothing is connected now, and nothing is sent.']) expect(text).toContain(line)
    const body = one(m, has('data-settings-body'), 'the body')
    const pressable = (node: ReactNode): number =>
      Array.isArray(node) ? node.reduce((n: number, child) => n + pressable(child as ReactNode), 0) : typeof node === 'object' && node !== null && 'props' in node ? Number(['button', 'input', 'a', 'select'].includes(String((node as El).type))) + pressable((node as El).props.children) : 0
    expect(pressable(body)).toBe(0)
    // The X and the six cards.
    expect(m.all().filter((el) => el.type === 'button')).toHaveLength(7)
  })

  it('Security: the updates row, Report a problem, and where the log is', () => {
    const { m, text } = shown('security')
    expect(m.all().filter(has('data-updates-row'))).toHaveLength(1)
    expect(text).toContain('You see every word before anything is sent.')
    expect(text).toContain('The log is a file on this computer. Help > Show Logs opens its folder.')
    tap(m, one(m, has('data-settings-report'), 'Report a problem'))
    expect(report).toHaveBeenCalledTimes(1)
    // It opens over Settings, which stays where it was.
    expect([state().settingsOpen, at(m)]).toEqual([true, 'security'])
    expect(page.press(2)).toBe(false)
  })

  it('About: the app, its version as main says it, the website through the window guard, and the setup list', () => {
    useEditor.setState({ updateInfo: { version: '9.9.9', notice: true } })
    const { m, text } = shown('about')
    expect(wordsOf(one(m, (el) => el.type === 'h3', 'the name'))).toBe(APP_NAME)
    expect(text).toMatch(/Version\n \n9\.9\.9/)
    const link = one(m, (el) => el.type === 'a', 'the link')
    expect([link.props.href, link.props.target, link.props.rel, wordsOf(link)]).toEqual(['https://3dit.meme', '_blank', 'noreferrer', 'https://3dit.meme'])
    tap(m, one(m, has('data-setup-reopen'), 'Show the setup list'))
    // One card at a time: the setup card is up and this window is gone.
    expect([state().setupOpen, state().settingsOpen]).toEqual([true, false])
    expect(m.all()).toEqual([])
    expect(page.press(2)).toBe(false)
  })
})

describe('what is asked of main as each page opens', () => {
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
  const inTurn = (calls: unknown[]): string[] => calls.map((call) => JSON.stringify(call)).sort()
  const SPEECH = [['speechModel', {}], ['speechModel', { model: 'small' }], ['speechModel', { model: 'medium' }], ['speechModel', { model: 'large-v3' }]]
  const EVERY: [SettingsPageId | null, unknown[], unknown[]][] = [
    // The page, asked with no helper, asked with a ready one.
    [null, [], []],
    ['ai', [['directorSettings'], ['directorStatus']], [['directorSettings'], ['directorStatus']]],
    ['voice', [], SPEECH],
    ['helper', [], []],
    ['telegram', [], []],
    ['security', [['updateState']], [['updateState']]],
    ['about', [['updateState']], [['updateState']]]
  ]

  it.each(EVERY)('%s: its own statuses and nothing else, no check for an update, no touch of the helper, no download, and nothing as it shuts', async (id, without, withOne) => {
    for (const [helperStatus, wanted] of [[absent, without], [ready(), withOne]] as const) {
      asked = []
      useEditor.setState({ ...useEditor.getInitialState(), directorConfig: CONFIG as never, helperStatus })
      const m = open(id ?? undefined)
      await settled()
      m.render()
      expect(inTurn(asked)).toEqual(inTurn(wanted))
      asked = []
      tap(m, one(m, has('title', 'Close settings'), 'the X'))
      page.press(1)
      await settled()
      expect(asked).toEqual([])
    }
  })
})

describe('an address typed and not yet saved', () => {
  const type = (m: Mounted): void => {
    const box = m.all().find((el) => el.type === 'input' && el.props.value === CONFIG.openai.baseUrl)!
    fire(m, box, 'onChange', { target: { value: 'https://api.example.com/v1' } })
    expect(saved()).toEqual([])
  }
  const saved = (): unknown[] => askedFor('setDirectorSettings').flat()

  it.each(['ai', 'about'] as const)('is saved by a press on the %s card, once: the page is taken away, not hidden', (card) => {
    const m = open('ai')
    type(m)
    go(m, card)
    expect(saved()).toEqual([{ openai: { baseUrl: 'https://api.example.com/v1' } }])
  })

  it.each(['the X', 'Escape'])('and by %s', (way) => {
    const m = open('ai')
    type(m)
    if (way === 'Escape') page.key('Escape', m, card)
    else tap(m, one(m, has('title', 'Close settings'), 'the X'))
    expect(state().settingsOpen).toBe(false)
    expect(saved()).toEqual([{ openai: { baseUrl: 'https://api.example.com/v1' } }])
  })
})

describe('a double-click is one press', () => {
  it('a card: the second click reaches nothing on the page it opened, a press of its own does', () => {
    const m = open()
    go(m, 'ai')
    expect(page.press(2)).toBe(false)
    expect(page.press(3)).toBe(false)
    expect(page.press(1)).toBe(true)
  })

  it('shutting a page, and the X: what they uncover does not take the second one', () => {
    const m = open('helper')
    go(m, 'helper')
    expect(page.press(2)).toBe(false)
    page.press(1)
    tap(m, one(m, has('title', 'Close settings'), 'the X'))
    expect(m.all()).toEqual([])
    expect(page.press(2)).toBe(false)
  })

  // The second one turned off "Tell me when a new version is out", without a word: that switch stands under the Report's X.
  it.each([
    ['the Report, by its X', ReportProblem, (el: El) => el.props['aria-label'] === REPORT_CLOSE],
    ['the Report, by Cancel', ReportProblem, (el: El) => el.type === 'button' && wordsOf(el) === REPORT_CANCEL],
    ['the shortcuts list, by its X', Shortcuts, (el: El) => el.type === 'button'],
    ['the shortcuts list, by its dimmed part', Shortcuts, (el: El) => String(el.props.className).startsWith('fixed inset-0')]
  ])('%s shut over Settings: the page under it does not take the second one', (_which, Card, test) => {
    const m = open('security')
    const shut = vi.fn()
    const over = mountTree(createElement(Card, { onClose: shut }))
    tap(over, one(over, test, 'the press'))
    expect(shut).toHaveBeenCalledTimes(1)
    expect(page.press(2)).toBe(false)
    expect(at(m)).toBe('security')
    expect(page.press(1)).toBe(true)
  })

  it('a key press (detail 0) waits for no second click', () => {
    const m = open()
    go(m, 'about', 0)
    expect(at(m)).toBe('about')
    expect(page.press(1)).toBe(true)
  })
})

describe('the dimmed part', () => {
  const scrim = (m: Mounted): El => one(m, has('data-settings-scrim'), 'the dimmed part')
  /** As the browser sends one: the click goes to the nearest thing that holds both ends, so to the dimmed part unless both are in the window. */
  const press = (m: Mounted, from: 'dim' | 'in a box', to: 'dim' | 'in a box', detail = 1): boolean => {
    const el = scrim(m)
    const spot = { dim: el, 'in a box': {} }
    fire(m, el, 'onMouseDown', { detail, target: spot[from], currentTarget: el })
    if (m.all().length === 0) throw new Error('it closed on the way down')
    fire(m, el, 'onMouseUp', { detail, target: spot[to], currentTarget: el })
    fire(m, el, 'onClick', { detail, target: from === to ? spot[to] : el, currentTarget: el })
    return state().settingsOpen
  }

  it('closes the window on a whole press of its own, and what is under it does not take the second click', () => {
    const m = open()
    expect(press(m, 'dim', 'dim')).toBe(false)
    expect(page.press(2)).toBe(false)
  })

  it('not on the second click of a double-click, not when the press began in a box, not on one let go in a box', () => {
    const m = open('ai')
    expect(press(m, 'dim', 'dim', 2)).toBe(true)
    expect(press(m, 'in a box', 'dim')).toBe(true)
    expect(press(m, 'dim', 'in a box')).toBe(true)
    expect(press(m, 'in a box', 'in a box')).toBe(true)
    // None of them is remembered against the next whole press.
    expect(press(m, 'dim', 'dim')).toBe(false)
  })
})

describe('the frame round the pages', () => {
  it('a page that throws leaves the title, the cards and the X, and the next page is drawn', () => {
    useEditor.setState({ directorConfig: { ...CONFIG, ollama: null } as never })
    const m = open('ai')
    expect(words(m)).toContain('Something in the interface crashed')
    expect(m.all().filter(has('type', 'password'))).toEqual([])
    expect(wordsOf(one(m, has('id', 'settings-title'), 'the title'))).toBe('Settings')
    one(m, has('title', 'Close settings'), 'the X')
    go(m, 'telegram')
    expect(words(m)).not.toContain('Something in the interface crashed')
    expect(words(m)).toContain('Not ready yet.')
  })

  it('is a dialog called by its title, and its X says what it does', () => {
    const m = open()
    const dialog = one(m, has('data-settings-card'), 'the window').props
    expect([dialog.role, dialog['aria-modal'], dialog['aria-labelledby']]).toEqual(['dialog', 'true', one(m, has('id', 'settings-title'), 'the title').props.id])
    expect(one(m, has('title', 'Close settings'), 'the X').props['aria-label']).toBe('Close settings')
  })

  const COMPONENTS = resolve(__dirname, '../../src/renderer/src/components')
  const source = (file: string): string => readFileSync(resolve(COMPONENTS, file), 'utf8')
  const classes = (text: string, before: RegExp): string[] => {
    const found = [...text.matchAll(new RegExp(`${before.source}[^]*?className=(?:"([^"]*)"|{\`([^\`]*)\`})`, 'g'))]
    expect(found, String(before)).toHaveLength(1)
    return (found[0][1] ?? found[0][2]).split(' ')
  }

  it('lies over the editor, under the cards Help opens over it, and the messages stay in sight over its dimmed part', () => {
    const window = source('SettingsWindow.tsx')
    expect(classes(window, /data-settings-scrim=""/)).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'z-50']))
    for (const [file, z] of [['ReportProblem.tsx', 'z-[60]'], ['SetupScreen.tsx', 'z-[60]'], ['Shortcuts.tsx', 'z-[60]'], ['NewProject.tsx', 'z-[70]']]) {
      expect([...source(file).matchAll(/className="fixed inset-0 (z-\S+) /g)].map((m) => m[1]), file).toEqual([z])
    }
    // The same z as the window's, and later in the page (App.tsx), so on top of it.
    expect([...source('Notices.tsx').matchAll(/className="pointer-events-none absolute [^"]*\b(z-\S+) /g)].map((m) => m[1])).toEqual(['z-50'])
    const app = source('../App.tsx')
    expect(app.split('<Notices />')).toHaveLength(2)
    expect(app.indexOf('<Notices />')).toBeGreaterThan(app.indexOf('<SettingsWindow '))
  })

  it('only its body scrolls, each page from its own top, and on a Mac none of it drags the window', () => {
    const window = source('SettingsWindow.tsx')
    // What grows and shrinks is its foot: the room it stands in has one height, lets a press beside the window through, and gives it no more than there is.
    expect(classes(window, /whatever is open;[^]*?\*\/\}/)).toEqual(expect.arrayContaining(['pointer-events-none', 'h-[560px]', 'max-h-full', 'flex-col']))
    expect(classes(window, /data-settings-card=""/)).toEqual(expect.arrayContaining(['no-drag', 'pointer-events-auto', 'max-h-full', 'min-h-0', 'flex-col', 'overflow-hidden']))
    // The key takes the page away with its scroll, its crash and its half-typed address.
    expect([...window.matchAll(/<div key=\{page\.id\} id="settings-page"[^>]* data-settings-body=\{page\.id\}/g)]).toHaveLength(1)
    expect(classes(window, /data-settings-body=/)).toEqual(expect.arrayContaining(['min-h-[180px]', 'overflow-y-auto']))
    expect(classes(window, /data-settings-cards=/)).toContain('shrink-0')
    for (const [file, mark] of [['ReportProblem.tsx', /data-report-card=/], ['SetupScreen.tsx', /data-setup-card=/], ['Shortcuts.tsx', /aria-labelledby="shortcuts-title"/]] as const) {
      expect(classes(source(file), mark), file).toContain('no-drag')
    }
  })

  it('no frame is drawn round what nobody can press: the title and the cards that keep the keys', () => {
    const styles = readFileSync(resolve(COMPONENTS, '../styles.css'), 'utf8')
    const ring = [...styles.matchAll(/^:focus-visible \{\s*outline: 2px/gm)]
    const none = [...styles.matchAll(/^\[data-own-keys\]:focus-visible,\n#settings-title:focus-visible \{\s*outline: none;\s*\}/gm)]
    expect([ring.length, none.length]).toEqual([1, 1])
    // In no layer, as the ring is: an outline-none utility loses to it.
    expect(none[0].index).toBeGreaterThan(ring[0].index)
  })
})

describe('where the focus goes', () => {
  const focus = (): string => page.document.activeElement!.name

  it('to the title on opening, to the card whose page opened or shut, and at the end to what had it', () => {
    const gear = page.spot('the gear')
    gear.focus()
    const m = open()
    expect(focus()).toBe('the title')
    page.document.body.focus()
    go(m, 'voice')
    expect(focus()).toBe('the voice card')
    page.document.body.focus()
    // "Open AI helper" on that page has gone with it.
    state().setSettingsPage('helper')
    m.render()
    expect(focus()).toBe('the helper card')
    page.document.body.focus()
    go(m, 'helper')
    expect(focus()).toBe('the helper card')
    tap(m, one(m, has('title', 'Close settings'), 'the X'))
    expect(focus()).toBe('the gear')
  })

  it('to the title, not the card, when something else opens it at a page', () => {
    open('helper')
    expect(focus()).toBe('the title')
  })

  it('not to an opener that has left the page', () => {
    const item = page.spot('a menu’s item')
    item.focus()
    const m = open('helper')
    item.isConnected = false
    page.document.body.focus()
    state().setSettingsOpen(false)
    m.render()
    expect(focus()).toBe('the page')
  })

  it('and, a card over it closing, to where it was in here', () => {
    const m = open('security')
    const press = page.spot('Report a problem')
    fire(m, one(m, has('data-settings-card'), 'the window'), 'onFocus', { target: press })
    page.spot('the report’s box').focus()
    m.render(draw(true))
    expect(focus()).toBe('the report’s box')
    page.document.body.focus()
    m.render(draw(false))
    expect(focus()).toBe('Report a problem')
    // Gone meanwhile: the window itself.
    m.render(draw(true))
    press.isConnected = false
    m.render(draw(false))
    expect(focus()).toBe('the window')
  })
})
