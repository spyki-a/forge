import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { APP_NAME } from '@shared/appName'
import { CONTACT_MAILTO } from '@shared/contact'
import { CREDITS, CREDITS_TITLE } from '@shared/credits'
import { KEY_REPLACES, KEY_WAITS_FOR_ADDRESS } from '@shared/director/keyBinding'
import type { LlmStatus, PublicDirectorConfig } from '@shared/director/provider'
import type { PhoneStatus } from '@shared/phone'
import { REPORT_CANCEL, REPORT_CLOSE } from '@shared/report'
import { SETTINGS_PAGES, type SettingsPageId } from '@shared/settingsPages'
import { SETUP_NOT_HERE, SETUP_REOPEN } from '@shared/setup'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { SELFTEST_GROUP_NAMES } from '@shared/sidecar/selftest'
import type { SidecarStatus } from '@shared/sidecar/status'
import { LEAVES_TITLE, LEAVES_TOP, whatLeaves } from '@shared/whatLeaves'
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
const { HelperPointer, HelperStatusSection, ModelServersSection, THIS_PACK, dotClass } = await import('../../src/renderer/src/components/SettingsPanel')
const { ReportProblem } = await import('../../src/renderer/src/components/ReportProblem')
const { Shortcuts } = await import('../../src/renderer/src/components/Shortcuts')
const state = () => useEditor.getState()

const ready = (without: string[] = []): SidecarStatus => ({
  state: 'ready',
  hello: { protocolVersion: 1, python: '3.14.8', platform: 'x', capabilities: [...THIS_PACK.expects, SIDECAR_METHODS.splitModel, SIDECAR_METHODS.people, SIDECAR_METHODS.peopleModel].filter((m) => !without.includes(m)), degraded: {}, executable: 'python3', prefix: '', path: [] },
  source: { kind: 'pack', pack: 2, root: 'pack' },
  selftest: Object.fromEntries(SELFTEST_GROUP_NAMES.map((g) => [g, 'ok']))
})
const absent = { state: 'absent', offer: { supported: true, kind: 'install', bytes: 1, bytesOnDisk: 1, hosts: ['github.com'] } } as SidecarStatus
const failed = { state: 'failed', error: 'The AI helper stopped (code 1)' } as unknown as SidecarStatus
const unsupported = { state: 'absent', offer: { supported: false, reason: 'not here' } } as SidecarStatus

const CONFIG: PublicDirectorConfig = {
  provider: 'auto',
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: '' },
  openai: { baseUrl: 'http://127.0.0.1:1234/v1', model: '', hasKey: false, keyGoes: false }
}
/** What main answers, so that what a page asks for after an answer is seen too; anything else asked of it waits for ever. */
const ANSWERS: Record<string, (options?: { model?: string }) => unknown> = {
  directorStatus: () => [],
  directorSettings: () => CONFIG,
  setDirectorSettings: () => CONFIG,
  setSetting: () => ({}),
  updateState: () => ({ version: '9.9.9', notice: true }),
  splitModel: () => ({ present: true, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }),
  faceModel: () => ({ present: false, bytes: 1_083_786, label: 'the face finder', host: 'storage.googleapis.com' }),
  peopleModel: () => ({ present: false, bytes: 249_537, label: 'the person finder', host: 'storage.googleapis.com' }),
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
  // The census's rows are the Mac's words (Show in Finder); Windows names the same button in its own.
  vi.stubGlobal('navigator', { platform: 'MacIntel' })
  useEditor.setState({ ...useEditor.getInitialState(), directorConfig: CONFIG })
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
  it('stand in the approved order, each with its name and one word, and an icon of its own', () => {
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

  it('Telegram’s says "soon" only where no phone can be connected yet, and nothing else on the six changes', () => {
    const of = (phoneStatus: PhoneStatus | null): string[] => {
      useEditor.setState({ phoneStatus })
      return wordsOfDrawn(open()).split('\n')
    }
    const before = of({ is: 'closed' })
    expect(before.filter((word) => word === 'soon')).toHaveLength(1)
    expect(of(null)).toEqual(before)
    for (const phoneStatus of [{ is: 'off' }, { is: 'checking' }, { is: 'digits', bot: 'b', digits: '123456', wrong: false }] as const) {
      expect(of(phoneStatus)).toEqual(before.filter((word) => word !== 'soon'))
    }
  })

  it('under the six stands the contact card, outside their row, and only while no page is open', () => {
    const m = open()
    const row = one(m, has('data-settings-cards'), 'the six')
    expect(row.props.children).toHaveLength(6)
    one(m, has('data-contact'), 'the contact card')
    for (const { id } of SETTINGS_PAGES.filter((p) => p.id !== 'about')) {
      go(m, id)
      expect(m.all().filter(has('data-contact')), id).toEqual([])
      go(m, id)
      one(m, has('data-contact'), 'the contact card')
    }
    // On About it is the page's own, and not a second one.
    go(m, 'about')
    one(m, has('data-contact'), 'the contact card')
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

/** A press of a fold: what is in it is on the page after the press, and was not before. */
const unfold = (m: Mounted, id: string): void => void tap(m, one(m, has('data-settings-fold', id), `the fold ${id}`))

describe('what is on each page', () => {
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

  /*
   * The owner, 2027-01-01: "just one words kind of information". What explains
   * is on a title. A sentence comes back with something wrong, a question, or a
   * press that sends something away: each has its own test below.
   */
  it.each(SETTINGS_PAGES.map((p) => p.id))('%s at rest, all well: names, values and controls, and not one sentence', async (id) => {
    const well = (name: 'ollama' | 'openai'): LlmStatus => ({ id: name, label: name, kind: 'local', ready: true, reason: null, models: ['g'] })
    useEditor.setState({ phoneStatus: { is: 'closed' }, directorStatus: [well('ollama'), well('openai')], refreshDirector: async () => undefined, updateInfo: { version: '9.9.9', notice: true } })
    const { m } = shown(id)
    await new Promise((done) => setTimeout(done, 0))
    const said = words(m).split('\n').map((piece) => piece.trim())
    // The six names at least, and what the page has: a page that drew nothing would pass.
    expect(said.length).toBeGreaterThan(SETTINGS_PAGES.length)
    expect(said.filter((piece) => /[.!?]$/.test(piece) || piece.split(/ (?:· )?/).length > 8)).toEqual(id === 'telegram' ? ['Coming soon.'] : [])
  })

  it('AI models: the model servers and the one key box, and no heading that says the page’s name again', () => {
    const { m, text } = shown('ai')
    expect(m.all().filter(has('type', 'password'))).toHaveLength(1)
    expect(text.trim().split('\n').at(-1)).toBe('Check again')
    expect(m.all().filter((el) => el.type === 'h3')).toEqual([])
  })

  it('AI helper: its row, then its presses, and nothing after them; the speech models are not there', () => {
    const { m, text } = shown('helper')
    expect(m.all().filter(has('data-helper-row'))).toHaveLength(1)
    expect(m.all().filter(has('data-helper-action')).map((el) => el.props['data-helper-action'])).toEqual(['repair', 'remove'])
    inOrder(text, ['Running', 'Repair', 'Remove'])
    expect(text.trim().split('\n').at(-1)).toBe('Remove')
    expect(m.all().filter((el) => el.type === 'h3')).toEqual([])
    expect(m.all().filter(has('data-speech-model'))).toEqual([])
  })

  it('and as the setup card draws it, under its own heading, in the same order', () => {
    useEditor.setState({ helperStatus: ready() })
    const m = mountTree(createElement(HelperStatusSection))
    inOrder(wordsOfDrawn(m), ['AI helper', 'Running', 'Repair', 'Remove'])
    // The page's name for it, whole: not what it is made of.
    expect(m.all().filter((el) => el.type === 'h3').map((el) => wordsOf(el))).toEqual(['AI helper'])
  })

  it('Voice models with a ready helper: the three lines and nothing else', () => {
    const { m, text } = shown('voice')
    expect(m.all().filter(has('data-speech-line')).map((el) => el.props['data-speech-line'])).toEqual(['small', 'medium', 'large-v3'])
    inOrder(text, ['Small', 'Medium', 'Large'])
    expect(m.all().filter((el) => el.type === 'h3' || el.type === 'p')).toEqual([])
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
  })

  const STARTING = 'Starting…'
  const NEEDS = 'Needs the AI helper.'
  const offered = (kind: string): SidecarStatus => ({ ...absent, offer: { ...(absent as { offer: object }).offer, kind } }) as SidecarStatus

  it.each([
    ['not installed', absent],
    ['being installed', { state: 'installing', stage: 'downloading' } as SidecarStatus],
    ['stopped', failed],
    ['damaged', { ...offered('repair'), state: 'damaged', reason: 'x' } as SidecarStatus],
    ['an older one, waiting for its update', offered('update')],
    ['ready without the transcriber', ready([SIDECAR_METHODS.transcribe])]
  ])('Voice models is never empty, the helper %s: it says what it needs, and a press goes there', (_what, helperStatus) => {
    const { m, text } = shown('voice', helperStatus)
    expect([STARTING, NEEDS].filter((line) => text.includes(line))).toEqual([NEEDS])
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
    expect([STARTING, NEEDS].filter((line) => text.includes(line))).toEqual([STARTING])
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
    useEditor.setState({ helperStatus: ready() })
    m.render()
    expect(m.all().filter(has('data-speech-line'))).toHaveLength(3)
  })

  it('Voice models on a computer the helper is not built for: it says so, and there is no press to a dead end', () => {
    const { m, text } = shown('voice', unsupported)
    expect(text).toContain(SETUP_NOT_HERE)
    expect(text).not.toContain(NEEDS)
    expect(m.all().filter(has('data-settings-open-helper'))).toEqual([])
  })

  it.each([['an installed app', { is: 'closed' }], ['main not heard from yet', null]] as const)('Telegram, %s: it is coming soon, and there is nothing to press', (_what, phoneStatus) => {
    useEditor.setState({ phoneStatus })
    const { m } = shown('telegram')
    const body = one(m, has('data-settings-body'), 'the body')
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))).toEqual(['Coming soon.'])
    const pressable = (node: ReactNode): number =>
      Array.isArray(node) ? node.reduce((n: number, child) => n + pressable(child as ReactNode), 0) : typeof node === 'object' && node !== null && 'props' in node ? Number(['button', 'input', 'a', 'select'].includes(String((node as El).type))) + pressable((node as El).props.children) : 0
    expect(pressable(body)).toBe(0)
    // The X and the six cards.
    expect(m.all().filter((el) => el.type === 'button')).toHaveLength(7)
  })

  it('AI helper, ready: the three parts with no press of their own there, each there or how it comes', async () => {
    useEditor.setState({ helperStatus: ready() })
    const m = open('helper')
    await new Promise((done) => setTimeout(done, 0))
    const parts = one(m, has('data-helper-parts'), 'the parts')
    expect((parts.props.children as El[]).map((el) => wordsOf(el))).toEqual([
      'Voice splitter · 59 MB · installed',
      'Face finder · 1.1 MB · on first use',
      'Person finder · 0.2 MB · on first use'
    ])
  })

  it('AI helper, ready: the person finder is asked about once, and then has its line', () => {
    let asked = 0
    const at = { present: false, bytes: 249_537, label: 'x', host: 'x' }
    useEditor.setState({ helperStatus: ready(), personModel: null, askPersonFinder: async () => void (asked++, useEditor.setState({ personModel: at })) })
    const m = open('helper')
    m.render()
    m.render()
    expect(asked).toBe(1)
    const parts = one(m, has('data-helper-parts'), 'the parts')
    expect((parts.props.children as El[]).map((el) => wordsOf(el)).at(-1)).toBe('Person finder · 0.2 MB · on first use')
  })

  it('Remove with the models ticked: neither part is still said to be installed (N8)', async () => {
    const here = { present: true, bytes: 59_074_342, label: 'x', host: 'x' }
    useEditor.setState({ splitModel: here, helperStatus: ready() })
    state().setReframeModel({ ...here, bytes: 1_083_786 })
    const m = open('helper')
    const said = (): string[] => {
      m.render()
      return m.all().filter(has('data-helper-parts')).flatMap((el) => (el.props.children as El[]).map((part) => wordsOf(part)))
    }
    expect(said()).toEqual(['Voice splitter · 59 MB · installed', 'Face finder · 1.1 MB · installed'])
    ANSWERS.removeHelper = () => undefined
    const answers = [ANSWERS.splitModel, ANSWERS.faceModel]
    ANSWERS.splitModel = () => ({ ...here, present: false })
    ANSWERS.faceModel = () => ({ ...here, present: false, bytes: 1_083_786 })
    useEditor.setState({ helperUi: { busy: null, error: null, removing: { models: true } } })
    await state().confirmRemove()
    m.render()
    await new Promise((done) => setTimeout(done, 0))
    expect(askedFor('removeHelper')).toEqual([[{ models: true }]])
    expect(said()).toEqual(['Voice splitter · 59 MB · on first use', 'Face finder · 1.1 MB · on first use'])
    delete ANSWERS.removeHelper
    ;[ANSWERS.splitModel, ANSWERS.faceModel] = answers
  })

  it('AI helper, with none that can be asked: no line for the parts, and nothing asked', () => {
    const { m } = shown('helper', absent)
    expect(m.all().filter(has('data-helper-parts'))).toEqual([])
  })

  it('AI helper stopped by a sentence that sends to Settings: here it names the press instead (N26)', () => {
    useEditor.setState({ helperUi: { busy: null, error: 'The AI helper stopped working. Repair it in Settings, then try again.', removing: null } })
    const { text } = shown('helper', { ...failed, source: { kind: 'pack', pack: 2, root: 'pack' } } as SidecarStatus)
    expect(text).toContain('The AI helper stopped working. Press Repair to fix it.')
    expect(text).not.toMatch(/\bin Settings\b/)
  })

  it('Privacy is shut until it is pressed: one word, and nothing under it', () => {
    const { m, text } = shown('security')
    const press = (): El => one(m, has('data-settings-fold', 'privacy'), 'Privacy')
    expect([press().type, wordsOf(press()), press().props['aria-expanded'], press().props['aria-controls']]).toEqual(['button', LEAVES_TITLE, false, undefined])
    expect(text).not.toContain(LEAVES_TOP)
    expect(m.all().filter((el) => el.type === 'li')).toEqual([])
    unfold(m, 'privacy')
    const list = one(m, has('id', press().props['aria-controls']), 'what it says it opens')
    expect([press().props['aria-expanded'], wordsOf(list).startsWith(LEAVES_TOP)]).toEqual([true, true])
    // A double-click opens it: its second press lands on nothing.
    expect(page.press(2)).toBe(false)
    page.press(1)
    unfold(m, 'privacy')
    expect([press().props['aria-expanded'], m.all().filter((el) => el.type === 'li')]).toEqual([false, []])
  })

  it('Privacy, opened: between the updates and the files, the list for the saved servers, whole', () => {
    const hosted: PublicDirectorConfig = { ...CONFIG, openai: { baseUrl: 'https://api.example.com/v1/secret-path', model: 'm', hasKey: true, keyGoes: true } }
    for (const config of [CONFIG, hosted]) {
      useEditor.setState({ directorConfig: config })
      const { m } = shown('security')
      unfold(m, 'privacy')
      const text = words(m)
      const rows = m.all().filter((el) => el.type === 'li')
      expect(rows.map((el) => (el.props.children as El[]).map((part) => wordsOf(part)))).toEqual(whatLeaves(config, null, false).map(({ lead, words }) => [lead, words]))
      inOrder(text, ['Tell me when a new version is out', LEAVES_TITLE, LEAVES_TOP, 'Working files'])
      // A server's host, never its path: that may hold a key.
      expect(text).not.toContain('secret-path')
    }
  })

  it('Privacy names the phone as soon as one can be connected here, and not before main has said so', () => {
    const list = (): unknown[] => {
      const { m } = shown('security')
      unfold(m, 'privacy')
      return m.all().filter((el) => el.type === 'li').map((el) => (el.props.children as El[]).map((part) => wordsOf(part)))
    }
    const as = (phone: boolean): unknown[] => whatLeaves(CONFIG, null, phone).map(({ lead, words }) => [lead, words])
    expect(as(true)).not.toEqual(as(false))
    for (const [phoneStatus, phone] of [[null, false], [{ is: 'closed' }, false], [{ is: 'off' }, true]] as const) {
      useEditor.setState({ phoneStatus })
      expect(list()).toEqual(as(phone))
    }
  })

  it('Privacy is whole when the saved addresses cannot be read', async () => {
    const settings = ANSWERS.directorSettings
    ANSWERS.directorSettings = () => Promise.reject(new Error('refused'))
    try {
      useEditor.setState({ directorConfig: null })
      const { m } = shown('security')
      await new Promise((done) => setTimeout(done, 0))
      unfold(m, 'privacy')
      expect(words(m)).toContain('It goes to the AI chosen on AI models.')
      expect(m.all().filter((el) => el.type === 'li')).toHaveLength(whatLeaves(null, null, false).length)
    } finally {
      ANSWERS.directorSettings = settings
    }
  })

  it('Security: its four parts under their own headings, in the drawing’s order, and Report a problem', () => {
    const { m } = shown('security')
    expect(m.all().filter((el) => el.type === 'h3').map((el) => wordsOf(el))).toEqual(['Updates', 'Privacy', 'Files', 'Report'])
    // Each part's own mark, one time (what is in them: whatLeaves.test.ts, filesSection.test.tsx).
    const marks = ['data-updates-row', 'data-what-leaves', 'data-files', 'data-settings-report']
    expect(m.all().flatMap((el) => marks.filter((mark) => mark in el.props))).toEqual(marks)
    tap(m, one(m, has('data-settings-report'), 'Report a problem'))
    expect(report).toHaveBeenCalledTimes(1)
    // It opens over Settings, which stays where it was.
    expect([state().settingsOpen, at(m)]).toEqual([true, 'security'])
    expect(page.press(2)).toBe(false)
  })

  it('About: the app, its version as main says it, the website through the window guard, the contact card, the setup list and the licences', () => {
    useEditor.setState({ updateInfo: { version: '9.9.9', notice: true } })
    const { m, text } = shown('about')
    expect(m.all().filter((el) => el.type === 'h3').map((el) => wordsOf(el))).toEqual([APP_NAME, 'Contact', CREDITS_TITLE])
    expect(text).toMatch(/Version\n \n9\.9\.9/)
    const links = m.all().filter((el) => el.type === 'a').map(({ props }) => [props.href, props.target, props.rel])
    expect(links).toEqual([['https://3dit.meme', '_blank', 'noreferrer'], [CONTACT_MAILTO, '_blank', 'noreferrer']])
    inOrder(text, ['\n3dit.meme\n', 'Contact', SETUP_REOPEN, CREDITS_TITLE])
    tap(m, one(m, has('data-setup-reopen'), 'Setup list'))
    // One card at a time: the setup card is up and this window is gone.
    expect([state().setupOpen, state().settingsOpen]).toEqual([true, false])
    expect(m.all()).toEqual([])
    expect(page.press(2)).toBe(false)
  })
})

describe('the licences, on About', () => {
  it('are behind their one word, all there once it is pressed, and hold no link', () => {
    const m = open('about')
    const fold = one(m, has('data-settings-fold', 'licences'), 'Licences')
    expect([wordsOf(fold), fold.props['aria-expanded'], m.all().filter((el) => el.type === 'h4')]).toEqual([CREDITS_TITLE, false, []])
    const links = m.all().filter((el) => el.type === 'a').length
    unfold(m, 'licences')
    const said = wordsOf(one(m, has('id', 'settings-fold-licences'), 'the list'))
    for (const { title, lines } of CREDITS) {
      expect(said, title).toContain(title)
      for (const { lead, rest } of lines) expect(said, lead).toContain(rest ? `${lead} · ${rest}` : lead)
    }
    // A name with nothing to add has no dot after it.
    expect(said).not.toContain('FFmpeg ·')
    expect(m.all().filter((el) => el.type === 'a')).toHaveLength(links)
  })
})

describe('the four AI choices', () => {
  const LOCAL = 'http://127.0.0.1:1234/v1'
  const HOSTED = 'https://api.example.com/v1'
  const config = (patch: Partial<PublicDirectorConfig>): PublicDirectorConfig => ({ ...CONFIG, ...patch })
  const lmStudio = config({ provider: 'openai', openai: { baseUrl: LOCAL, model: 'g', hasKey: false, keyGoes: false } })
  const hosted = config({ provider: 'openai', openai: { baseUrl: HOSTED, model: 'm', hasKey: true, keyGoes: true }, other: { side: 'lmstudio', baseUrl: LOCAL, model: 'g' } })
  /** Hosted set up, its key saved, then LM Studio pressed. */
  const hostedLeft = config({ provider: 'openai', openai: { baseUrl: LOCAL, model: 'g', hasKey: true, keyGoes: false }, other: { side: 'hosted', baseUrl: HOSTED, model: 'm' } })
  const show = (directorConfig: PublicDirectorConfig, directorStatus: LlmStatus[] | null = []): { m: Mounted; text: string } => {
    useEditor.setState({ directorConfig, directorStatus, refreshDirector: async () => undefined })
    const m = open('ai')
    return { m, text: words(m) }
  }
  const row = (id: 'ollama' | 'openai', more: Partial<LlmStatus> = {}): LlmStatus => ({ id, label: id, kind: 'local', ready: true, reason: null, ...more })
  const labels = (m: Mounted): string[] => m.all().filter((el) => el.type === 'span' && ['Server', 'Model', 'Key'].includes(wordsOf(el))).map((el) => wordsOf(el))
  const pressed = (m: Mounted): unknown[] => m.all().filter((el) => 'data-ai-choice' in el.props && el.props['aria-pressed'] === true).map((el) => el.props['data-ai-choice'])
  /** What stands over each server's boxes, and beside it how that server is. */
  const heads = (m: Mounted): string[] => m.all().filter((el) => el.type === 'span' && String(el.props.className).includes('uppercase')).map((el) => wordsOf(el))
  const states = (m: Mounted): unknown[] => m.all().filter(has('data-ai-state')).map((el) => [el.props['data-ai-state'], wordsOf(el), el.props.title])
  const ELSEWHERE = "This model runs on Ollama's own servers, so what it is asked goes there."

  it('stand as Auto, Ollama, LM Studio, Hosted, and one is pressed: the saved choice, its side read from the address', () => {
    for (const [c, on] of [[CONFIG, 'auto'], [config({ provider: 'ollama' }), 'ollama'], [lmStudio, 'lmstudio'], [hosted, 'hosted']] as const) {
      const { m } = show(c)
      expect(m.all().filter(has('data-ai-choice')).map((el) => [el.props['data-ai-choice'], wordsOf(el)])).toEqual([['auto', 'Auto'], ['ollama', 'Ollama'], ['lmstudio', 'LM Studio'], ['hosted', 'Hosted']])
      expect(pressed(m)).toEqual([on])
    }
  })

  /** Using it gives the person's words and photos away, and no box on the page shows that. */
  it('says in sight that words and photos go to a hosted server, on Auto too, and says it of no other', () => {
    const said = (c: PublicDirectorConfig): boolean => show(c).text.includes('Your words and photos go there.')
    expect([hosted, { ...hosted, provider: 'auto' as const }].map(said)).toEqual([true, true])
    expect([CONFIG, config({ provider: 'ollama' }), lmStudio, hostedLeft].map(said)).toEqual([false, false, false, false])
  })

  /** The Key is wherever the server's address is, so a sentence that asks for the key never stands on a page without its box (N7). */
  it('each shows its own rows, and the Key wherever the address of its server is', () => {
    const cases: [PublicDirectorConfig, string[], string[], string][] = [
      [CONFIG, ['Server', 'Model', 'Server', 'Model', 'Key'], ['Ollama', 'LM Studio'], 'not needed locally'],
      [config({ provider: 'ollama' }), ['Server', 'Model'], ['Ollama'], ''],
      [lmStudio, ['Server', 'Model', 'Key'], ['LM Studio'], 'not needed locally'],
      [hosted, ['Server', 'Model', 'Key'], ['Hosted'], '•••••••• (saved)'],
      // The one key is the hosted server's: on LM Studio's rows it is not theirs, and on Auto's neither.
      [hostedLeft, ['Server', 'Model', 'Key'], ['LM Studio'], 'not needed locally'],
      [{ ...hostedLeft, provider: 'auto' }, ['Server', 'Model', 'Server', 'Model', 'Key'], ['Ollama', 'LM Studio'], 'not needed locally'],
      [config({ provider: 'openai', openai: { baseUrl: '', model: '', hasKey: false, keyGoes: false }, other: { side: 'lmstudio', baseUrl: LOCAL, model: '' } }), ['Server', 'Model', 'Key'], ['Hosted'], 'paste your key']
    ]
    for (const [c, rows, servers, placeholder] of cases) {
      const { m } = show(c)
      expect([labels(m), heads(m)]).toEqual([rows, servers])
      expect(m.all().filter(has('type', 'password')).map((el) => el.props.placeholder)).toEqual(placeholder === '' ? [] : [placeholder])
    }
  })

  /*
   * Ready or Not ready beside each name. Why not is in sight only for the
   * server somebody chose by its name; on Auto nobody chose it, so it waits on
   * the word's title.
   */
  it('each server says how it is in a word, and why not under its boxes only when it was chosen by name', () => {
    const WHY = 'LM Studio is not running.'
    const off = [row('ollama', { ready: false, reason: 'Ollama is not running.' }), row('openai', { ready: false, reason: WHY })]
    const auto = show(CONFIG, off)
    expect(states(auto.m)).toEqual([['ollama', 'Not ready', 'Ollama is not running.'], ['openai', 'Not ready', WHY]])
    expect(auto.text).not.toContain('is not running.')
    const named = show(lmStudio, off)
    expect(states(named.m)).toEqual([['openai', 'Not ready', undefined]])
    expect(named.text).toContain(WHY)
    expect(named.text).not.toContain('Ollama is not running.')
    const ollama = show(config({ provider: 'ollama' }), off)
    expect(states(ollama.m)).toEqual([['ollama', 'Not ready', undefined]])
    expect(ollama.text).toContain('Ollama is not running.')
    const well = show(CONFIG, [row('ollama'), row('openai')])
    expect(states(well.m)).toEqual([['ollama', 'Ready', undefined], ['openai', 'Ready', undefined]])
    // Not asked yet: no word, since neither is known.
    expect(states(show(CONFIG, null).m)).toEqual([])
  })

  it('and the setup card draws the same for each', () => {
    for (const c of [CONFIG, config({ provider: 'ollama' }), lmStudio, hosted]) {
      const onPage = show(c)
      const page = [labels(onPage.m), pressed(onPage.m)]
      const setup = mountTree(createElement(ModelServersSection))
      expect([labels(setup), pressed(setup)]).toEqual(page)
      expect(wordsOf(setup.all().find((el) => el.type === 'h3')!)).toBe('AI models')
    }
  })

  it('a press sends that choice alone: LM Studio and Hosted as a side, with no address, no model and no key', () => {
    const { m } = show(CONFIG)
    for (const id of ['ollama', 'lmstudio', 'hosted', 'auto']) tap(m, one(m, has('data-ai-choice', id), id))
    expect(askedFor('setDirectorSettings').flat()).toEqual([{ provider: 'ollama' }, { side: 'lmstudio' }, { side: 'hosted' }, { provider: 'auto' }])
  })

  it('a key typed and not saved is gone after a press of another choice, so it cannot be saved for the next server', () => {
    const { m } = show(hosted)
    const box = (): El => one(m, has('type', 'password'), 'the key box')
    fire(m, box(), 'onChange', { target: { value: 'sk-typed-for-hosted' } })
    m.render()
    expect(box().props.value).toBe('sk-typed-for-hosted')
    tap(m, one(m, has('data-ai-choice', 'lmstudio'), 'LM Studio'))
    useEditor.setState({ directorConfig: lmStudio })
    expect(box().props.value).toBe('')
    expect(askedFor('setDirectorSettings').flat()).toEqual([{ side: 'lmstudio' }])
  })

  /*
   * One key is kept. With Hosted's saved, LM Studio's rows said "(saved)" and
   * had a Clear: it deleted the hosted server's key, which its service may
   * show only once.
   */
  describe('the one key', () => {
    const box = (m: Mounted): El => one(m, has('type', 'password'), 'the key box')
    const button = (m: Mounted, says: string): El | undefined => m.all().find((el) => el.type === 'button' && wordsOf(el) === says)
    const type = (m: Mounted, value: string): string => {
      fire(m, box(m), 'onChange', { target: { value } })
      return words(m)
    }

    it('is cleared only from the rows of the server it goes to, and from Hosted’s', () => {
      const own = config({ provider: 'openai', openai: { baseUrl: LOCAL, model: 'g', hasKey: true, keyGoes: true } })
      // Hosted's own, saved for another address: still there to clear, under the line that says whose it is.
      const moved = { ...hosted, openai: { ...hosted.openai, keyGoes: false } }
      for (const [c, clears] of [[hostedLeft, false], [{ ...hostedLeft, provider: 'auto' as const }, false], [lmStudio, false], [own, true], [hosted, true], [moved, true]] as const) {
        const { m } = show(c)
        expect(button(m, 'Clear') !== undefined, JSON.stringify(c)).toBe(clears)
        expect(box(m).props.placeholder === '•••••••• (saved)').toBe(clears)
      }
    })

    it('typed for LM Studio while the hosted server’s is saved: says that Save replaces it, before Save', () => {
      const { m, text } = show(hostedLeft)
      expect(text).not.toContain(KEY_REPLACES)
      expect(type(m, ' ')).not.toContain(KEY_REPLACES)
      expect(type(m, 'sk-lm')).toContain(KEY_REPLACES)
      expect(button(m, 'Save')?.props.disabled).toBe(false)
      for (const c of [lmStudio, hosted]) expect(type(show(c).m, 'sk-x')).not.toContain(KEY_REPLACES)
    })

    it('waits for the address it is saved for: typed first, it was saved for none and never sent', () => {
      const nowhere = config({ provider: 'openai', openai: { baseUrl: '', model: '', hasKey: false, keyGoes: false }, other: { side: 'lmstudio', baseUrl: LOCAL, model: '' } })
      const { m, text } = show(nowhere)
      expect(text).not.toContain(KEY_WAITS_FOR_ADDRESS)
      expect(type(m, 'sk-hosted')).toContain(KEY_WAITS_FOR_ADDRESS)
      expect(button(m, 'Save')?.props.disabled).toBe(true)
      // The address saved, what was typed is still there, and can be saved.
      useEditor.setState({ directorConfig: { ...nowhere, openai: { ...nowhere.openai, baseUrl: HOSTED } } })
      expect(words(m)).not.toContain(KEY_WAITS_FOR_ADDRESS)
      const save = button(m, 'Save')!
      expect(save.props.disabled).toBe(false)
      tap(m, save)
      expect(askedFor('setDirectorSettings').flat()).toEqual([{ openai: { apiKey: 'sk-hosted' } }])
    })
  })

  it('a server on this computer is not called hosted, whatever kind of address it has, and a reason sends no one to the page they are on', () => {
    const { text } = show(lmStudio, [row('ollama'), row('openai', { ready: false, reason: 'The server did not accept the key. Check the key in Settings > AI models, then try again.' })])
    expect(text).toContain('The server did not accept the key. Check the key, then try again.')
    expect(text).not.toContain('in Settings')
  })

  /*
   * A press of another choice asks its server, up to a second and a half, while
   * the ask about the last one is still out: the later answer is the one to
   * keep, whichever comes first, and until it is there none of the last
   * server's models or reasons stand under the new one's name.
   */
  it('an answer about the server that was left never stands under the one that was pressed', async () => {
    const answers: ((rows: LlmStatus[]) => void)[] = []
    const [status, settings] = [ANSWERS.directorStatus, ANSWERS.directorSettings]
    ANSWERS.directorStatus = () => new Promise((resolve) => answers.push(resolve as never))
    ANSWERS.setDirectorSettings = () => lmStudio
    ANSWERS.directorSettings = () => lmStudio
    try {
      useEditor.setState({ directorConfig: hosted, directorStatus: [row('openai', { kind: 'hosted', ready: false, reason: 'old reason', models: ['old'] })] })
      const m = open('ai')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      tap(m, one(m, has('data-ai-choice', 'lmstudio'), 'LM Studio'))
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      expect(state().directorStatus).toBeNull()
      expect(words(m)).not.toContain('old')
      answers[1]([row('openai', { models: ['new'] })])
      await vi.waitFor(() => expect(state().directorStatus?.[0].models).toEqual(['new']))
      answers[0]([row('openai', { kind: 'hosted', models: ['old'] })])
      await new Promise((done) => setTimeout(done, 5))
      expect(state().directorStatus?.[0].models).toEqual(['new'])
    } finally {
      ;[ANSWERS.directorStatus, ANSWERS.directorSettings] = [status, settings]
      ANSWERS.setDirectorSettings = () => CONFIG
    }
  })

  it('Auto has one short line for the kept server, and on its title what that means: asked and ready, asked and not, or kept and not asked', () => {
    const kept = (other: PublicDirectorConfig['other']): PublicDirectorConfig => ({ ...hosted, provider: 'auto', other })
    const line = (c: PublicDirectorConfig, asked?: LlmStatus[] | null): unknown[] => show(c, asked).m.all().filter(has('data-ai-kept')).map((el) => [wordsOf(el), el.props.title])
    const on = kept({ side: 'lmstudio', baseUrl: LOCAL, model: 'gemma' })
    expect(line(on, [row('ollama'), row('openai'), row('openai', { aside: true })])).toEqual([['LM Studio · Ready', 'LM Studio is kept too, and is ready with gemma.']])
    expect(line(on, [row('ollama'), row('openai'), row('openai', { aside: true, ready: false, reason: 'x' })])).toEqual([['LM Studio · Not ready', 'LM Studio is kept too, but is not ready. Press LM Studio to see why.']])
    expect(line(on, null)).toEqual([])
    const off = { ...lmStudio, provider: 'auto' as const, other: { side: 'hosted' as const, baseUrl: HOSTED, model: 'm' } }
    expect(line(off)).toEqual([['Hosted · Kept', 'Your hosted server is kept, and Auto does not ask it. Press Hosted to use it.']])
    // Nothing is kept, or the kept box is empty: no line. And none under a choice that asks one server.
    expect(line({ ...off, other: { side: 'hosted', baseUrl: '', model: '' } })).toEqual([])
    expect(line({ ...off, provider: 'openai' })).toEqual([])
  })

  it('an Ollama model that runs elsewhere says so under its box, by its name or by what the server lists (N23)', () => {
    const cloud = config({ provider: 'ollama', ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'gpt-oss:120b-cloud' } })
    expect(show(cloud, null).text).toContain(ELSEWHERE)
    const listed = config({ provider: 'ollama', ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'big' } })
    expect(show(listed, [row('ollama', { elsewhere: [{ model: 'big', host: 'ollama.com' }] })]).text).toContain(ELSEWHERE)
    expect(show(listed, [row('ollama', { elsewhere: [] })]).text).not.toContain('This model runs')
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
    ['helper', [], [['splitModel', {}], ['faceModel', {}], ['peopleModel', {}]]],
    ['telegram', [], []],
    // The saved addresses and no AI: the page that says what goes out sends nothing to a server.
    ['security', [['updateState'], ['directorSettings'], ['measureFiles']], [['updateState'], ['directorSettings'], ['measureFiles']]],
    ['about', [['updateState']], [['updateState']]]
  ]

  it.each(EVERY)('%s: its own statuses and nothing else, no check for an update, no install, no download, and nothing as it shuts', async (id, without, withOne) => {
    for (const [helperStatus, wanted] of [[absent, without], [ready(), withOne]] as const) {
      asked = []
      useEditor.setState({ ...useEditor.getInitialState(), directorConfig: CONFIG, helperStatus })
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
    expect(words(m)).toContain('Coming soon.')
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
    // The two, and an open note, which fills its panel: the ring was cut to a line on two of its sides.
    const none = [...styles.matchAll(/^\[data-own-keys\]:focus-visible,\r?\n\[data-notepad-note\]:focus-visible,\r?\n#settings-title:focus-visible \{\s*outline: none;\s*\}/gm)]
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
    // The window has gone, and the X the focus was on with it.
    page.document.body.focus()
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

/*
 * The census counts these rows on the harness page, which needs a browser. Here
 * the same rows are counted against what the window draws as each page opens,
 * so a word changed without its row, or a row left behind by a word that went,
 * fails without one. Telegram's are telegramPage.test.tsx's.
 */
describe('the census’s rows of this window', () => {
  interface Row {
    label: string
    match: 'text' | 'title' | 'placeholder'
    home: string
    needs: string
    part?: true
    count?: number
  }
  const rows = (JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as Row[]).filter((row) => row.home === 'settings')
  const WORD = /[\p{L}\p{N}]/u
  /** As census.ts has it: whole, or inside a longer text at a word's edge. */
  const fits = (text: string, { label, part }: Row): boolean => {
    if (text === label) return true
    if (!part) return false
    const from = text.indexOf(label)
    return from >= 0 && !(WORD.test(label[0]) && WORD.test(text[from - 1] ?? '')) && !(WORD.test(label.at(-1)!) && WORD.test(text[from + label.length] ?? ''))
  }

  const SERVERS: LlmStatus[] = [
    { id: 'ollama', label: 'Ollama', kind: 'local', ready: false, reason: 'no model server' },
    { id: 'openai', label: 'Local server', kind: 'local', ready: false, reason: 'no model server' }
  ]
  const ELSEWHERE = { baseUrl: 'https://census.invalid/v1', model: 'census', hasKey: true, keyGoes: true }
  type Given = Partial<ReturnType<typeof state>>
  const on = (id: SettingsPageId | undefined, given: Given = {}): Mounted => {
    useEditor.setState({ helperStatus: failed, directorStatus: SERVERS, phoneStatus: { is: 'off' }, ...given })
    return open(id)
  }
  const ai = (config: Partial<PublicDirectorConfig> = {}, status = SERVERS): Mounted => {
    ANSWERS.directorSettings = () => ({ ...CONFIG, ...config })
    ANSWERS.directorStatus = () => status
    return on('ai')
  }
  /** Auto, with Hosted in use and LM Studio kept beside it. */
  const kept = (here: boolean): Mounted =>
    ai({ openai: ELSEWHERE, other: { side: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'census-model' } }, [
      { ...SERVERS[0], ready: true, reason: null },
      { ...SERVERS[1], kind: 'hosted', ready: true, reason: null },
      { ...SERVERS[1], aside: true, ready: here, reason: here ? null : 'no model server' }
    ])
  const pressed = (m: Mounted, attribute: string, value?: unknown): Mounted => {
    tap(m, one(m, has(attribute, value), attribute))
    return m
  }
  const offer = (kind: 'install' | 'update', bytesLeft?: number) => ({ state: 'absent', offer: { supported: true, kind, bytes: 9e6, bytesOnDisk: 9e6, hosts: ['github.com'], ...(bytesLeft ? { bytesLeft } : {}) } }) as unknown as SidecarStatus

  /** The states the pages rest in and the ones a press of theirs opens, as harness/census.ts's recipes of the same names build them. */
  const SHOWN: Record<string, () => Mounted> = {
    'settings-cards': () => on(undefined),
    'settings-cards-closed': () => on(undefined, { phoneStatus: { is: 'closed' } }),
    'settings-contact-copied': () => pressed(on(undefined), 'data-contact-copy'),
    'settings-contact-failed': () => {
      ANSWERS.copyContact = () => Promise.reject(new Error('no clipboard'))
      return pressed(on(undefined), 'data-contact-copy')
    },
    'settings-ai': () => ai(),
    'director-hosted': () => ai({ openai: { ...CONFIG.openai, baseUrl: 'https://census.invalid/v1' } }),
    'ai-auto-kept': () => kept(true),
    'ai-auto-kept-off': () => kept(false),
    'ai-auto-hosted-kept': () => ai({ other: { side: 'hosted', baseUrl: 'https://census.invalid/v1', model: 'census' } }),
    'settings-voice': () => on('voice'),
    'settings-voice-absent': () => on('voice', { helperStatus: absent }),
    'settings-voice-starting': () => on('voice', { helperStatus: null }),
    'settings-voice-unsupported': () => on('voice', { helperStatus: unsupported }),
    'speech-model-offered': () => on('voice', { helperStatus: ready() }),
    'speech-models-choice': () => on('voice', { helperStatus: ready() }),
    'settings-helper': () => on('helper', { helperStatus: { state: 'failed', error: 'The AI helper stopped (code 9009)' } as unknown as SidecarStatus }),
    'settings-helper-parts': () => on('helper', { helperStatus: ready() }),
    'sidecar-running': () => on('helper', { helperStatus: ready() }),
    'sidecar-starting': () => on('helper', { helperStatus: null }),
    'helper-absent': () => on('helper', { helperStatus: offer('install') }),
    'helper-partial': () => on('helper', { helperStatus: offer('install', 2e6) }),
    'helper-update': () => on('helper', { helperStatus: offer('update') }),
    'helper-env': () => on('helper', { helperStatus: { ...(ready() as Extract<SidecarStatus, { state: 'ready' }>), source: { kind: 'env', python: 'python3' } } }),
    'helper-remove-asked': () => on('helper', { helperStatus: ready(), helperUi: { busy: null, error: null, removing: { models: false } } }),
    'settings-security': () => on('security'),
    'settings-security-privacy': () => pressed(on('security'), 'data-settings-fold', 'privacy'),
    'settings-security-privacy-closed': () => pressed(on('security', { phoneStatus: { is: 'closed' } }), 'data-settings-fold', 'privacy'),
    'settings-files-asked': () => on('security'),
    'settings-about': () => on('about'),
    'settings-about-licences': () => pressed(on('about'), 'data-settings-fold', 'licences')
  }
  const before = { ...ANSWERS }
  beforeEach(() => {
    ANSWERS.copyContact = () => undefined
    ANSWERS.measureFiles = () => ({
      working: { bytes: 1.2e9, free: 1.1e9 },
      kept: { downloads: { bytes: 4e9, folder: '/d' }, split: { bytes: 3e8, folder: '/s' }, recordings: { bytes: 0, folder: null }, pictures: { bytes: 9e7, folder: null } }
    })
  })
  afterEach(() => {
    for (const name of Object.keys(ANSWERS)) delete ANSWERS[name]
    Object.assign(ANSWERS, before)
  })
  const answered = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

  it.each(Object.keys(SHOWN))('%s: each is drawn, as often as it says', async (needs) => {
    const own = rows.filter((row) => row.needs === needs)
    expect(own.length, 'no row: no such state').toBeGreaterThan(0)
    const m = SHOWN[needs]()
    await answered()
    m.render()
    if (needs === 'settings-files-asked') {
      tap(m, one(m, (el) => el.type === 'button' && wordsOf(el) === 'Clear', 'Clear'))
      await answered()
      m.render()
    }
    const pieces = (node: ReactNode): string[] => (Array.isArray(node) ? node.flatMap((n) => pieces(n as ReactNode)) : typeof node === 'string' || typeof node === 'number' ? [String(node)] : [])
    const norm = (text: unknown): string => String(text ?? '').replace(/\s+/g, ' ').trim()
    const carriers = { text: m.all().flatMap((el) => pieces(el.props.children)).map(norm), title: m.all().map((el) => norm(el.props.title)), placeholder: m.all().map((el) => norm(el.props.placeholder)) }
    const wrong = own.flatMap((row) => {
      const seen = carriers[row.match].filter((text) => fits(text, row)).length
      return seen === (row.count ?? 1) ? [] : [`${row.label}: ${seen}, not ${row.count ?? 1}`]
    })
    expect(wrong).toEqual([])
    m.unmount()
  })
})
