import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BUILT_IN_MANIFEST, formatBytes, type PackListing } from '@shared/assets/pack'
import { speechModelPin, type SpeechModelName } from '@shared/asr/speechModel'
import { SIDECAR_METHODS, type HelloResult, type ModelStatus } from '@shared/sidecar/protocol'
import { SELFTEST_GROUP_NAMES } from '@shared/sidecar/selftest'
import type { SidecarStatus } from '@shared/sidecar/status'
import {
  SETUP_AFTER_HELPER,
  SETUP_BUILT_IN,
  SETUP_KEEPS_GOING,
  SETUP_LATER,
  SETUP_NOT_HERE,
  SETUP_SETTING,
  SETUP_SPEECH_TITLE,
  SETUP_INTRO,
  SETUP_SUBJECT_NOT_CHECKED,
  SETUP_SUBJECT_PRESENT,
  SETUP_SUBJECT_TITLE,
  SETUP_TITLE,
  SETUP_VERSION,
  helperDependency,
  setupSeen
} from '@shared/setup'
import { APP_NAME } from '@shared/appName'
import { STOP_SUBJECT_MODEL, SUBJECT_MODEL_NOT_DOWNLOADED, subjectFetchText, subjectModelLabel } from '@shared/subjectModel'
import { MODEL_PRESSES_NETWORK } from '@shared/sidecar/row'
import { SPEECH_MODEL_NAMES } from '@shared/asr/speechModel'

/*
 * The first-run setup card (components/SetupScreen.tsx, shared/setup.ts),
 * rendered and driven: when it opens, what opening it asks (statuses only:
 * no download, no install), the rows in their order and each face, and that
 * closing it in any way writes "seen" and cancels nothing.
 *
 * As tests/renderer/settingsCardSpeechAsk.test.tsx does it: `useEffect`
 * replaced by one that records each effect, which the test runs as React
 * would after the first render; the store and the packs store are the REAL
 * ones behind a plain selector, so the asks are the real actions and what is
 * checked is what reaches the bridge (a stub of spies).
 */

const effects = vi.hoisted(() => ({ list: [] as Array<() => unknown> }))
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  const useEffect = (fn: () => unknown): void => {
    effects.list.push(fn)
  }
  return { ...real, default: { ...real, useEffect }, useEffect }
})

const plain = <T extends { getState: () => unknown }>(store: T): T =>
  Object.assign((select: (s: unknown) => unknown) => select(store.getState()), store) as unknown as T

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: plain(real.useEditor) }
})
vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  return { ...real, usePacks: plain(real.usePacks) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { usePacks } = await import('../../src/renderer/src/packs')
const { SetupScreen, setupStops } = await import('../../src/renderer/src/components/SetupScreen')
const { THIS_PACK, HelperSection } = await import('../../src/renderer/src/components/SettingsPanel')

const hello = (capabilities: readonly string[]): HelloResult => ({
  protocolVersion: 1,
  python: '3.14.8',
  platform: 'Darwin-arm64',
  capabilities: [...capabilities],
  degraded: {},
  executable: '/x/python3',
  prefix: '/x',
  path: []
})
const ready = (capabilities: readonly string[] = THIS_PACK.expects): SidecarStatus => ({
  state: 'ready',
  hello: hello(capabilities),
  source: { kind: 'pack', pack: 1, root: '/x' },
  selftest: Object.fromEntries(SELFTEST_GROUP_NAMES.map((g) => [g, 'ok']))
})
const absent: SidecarStatus = { state: 'absent', offer: { supported: true, kind: 'install', bytes: 174_000_000, bytesOnDisk: 666_871_585, hosts: ['github.com'] } }
const unsupported: SidecarStatus = { state: 'absent', offer: { supported: false, reason: 'The AI helper is not available on Intel Macs' } } as SidecarStatus

const SUBJECT: ModelStatus = { present: false, bytes: 114_538_221, label: 'the subject finder', host: 'huggingface.co' }
const library = (): PackListing => ({ ...(BUILT_IN_MANIFEST.packs.find((p) => p.group === 'library') as PackListing), state: { kind: 'available' } } as PackListing)

const forge = {
  getSettings: vi.fn(async (): Promise<Record<string, unknown>> => ({})),
  setSetting: vi.fn(async (_key: string, _value: unknown) => ({})),
  directorStatus: vi.fn(async () => []),
  directorSettings: vi.fn(async () => ({ provider: 'auto', ollama: { baseUrl: 'http://127.0.0.1:11434', model: '' }, openai: { baseUrl: 'http://127.0.0.1:1234/v1', model: '', hasKey: false } })),
  speechModel: vi.fn(async (request: { download?: boolean; model?: SpeechModelName }) => ({
    present: false,
    bytes: speechModelPin(request.model ?? 'small').bytes,
    label: 'the speech model',
    host: 'huggingface.co',
    model: request.model ?? 'small'
  })),
  cancelSpeechModel: vi.fn(async () => undefined),
  onSpeechModelProgress: vi.fn(() => () => undefined),
  subjectModel: vi.fn(async (_request: { download?: boolean }) => SUBJECT),
  cancelSubjectModel: vi.fn(async () => undefined),
  onSubjectModelProgress: vi.fn((_cb: (u: { progress: number | null }) => void) => () => undefined),
  assetPacks: vi.fn(async (_refresh: boolean) => [library()]),
  installAssetPack: vi.fn(async () => library()),
  cancelAssetPack: vi.fn(async () => undefined),
  removeAssetPack: vi.fn(async () => []),
  onPackProgress: vi.fn(() => () => undefined),
  installHelper: vi.fn(async () => undefined),
  removeHelper: vi.fn(async () => undefined),
  checkHelperAgain: vi.fn(async () => undefined),
  helperModelsBytes: vi.fn(async () => null),
  setDirectorSettings: vi.fn(async () => undefined)
}

/** Every call that would fetch, install, remove or cancel something. */
const presses = (): unknown[][] => [
  ...forge.speechModel.mock.calls.filter((c) => (c[0] as { download?: boolean }).download === true),
  ...forge.subjectModel.mock.calls.filter((c) => (c[0] as { download?: boolean }).download === true),
  ...forge.assetPacks.mock.calls.filter((c) => c[0] === true),
  ...forge.installAssetPack.mock.calls,
  ...forge.cancelAssetPack.mock.calls,
  ...forge.removeAssetPack.mock.calls,
  ...forge.installHelper.mock.calls,
  ...forge.removeHelper.mock.calls,
  ...forge.checkHelperAgain.mock.calls,
  ...forge.cancelSpeechModel.mock.calls,
  ...forge.cancelSubjectModel.mock.calls,
  ...forge.setDirectorSettings.mock.calls
]

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** What each effect of the last openCard returned: its cleanup, which React runs when the card unmounts. */
let cleanups: Array<() => void> = []

/** Render the card, run the effects its render registered, let the asks land, render again. */
async function openCard(props: { covered?: boolean } = {}): Promise<string> {
  effects.list = []
  cleanups = []
  renderToStaticMarkup(createElement(SetupScreen, props))
  for (const effect of effects.list) {
    const cleanup = effect()
    if (typeof cleanup === 'function') cleanups.push(cleanup as () => void)
  }
  await settle()
  await settle()
  effects.list = []
  return renderToStaticMarkup(createElement(SetupScreen, props))
}

/** The window's keydown listeners as the stub records them, and a dispatch in the DOM's order: capture, then bubble. */
type Listener = { type: string; fn: (e: unknown) => void; capture: boolean }
let listeners: Listener[] = []
function press(key: string, target: unknown): { stopped: boolean; bubbled: string[] } {
  let stopped = false
  const bubbled: string[] = []
  const event = { key, target, stopPropagation: () => void (stopped = true), preventDefault: () => undefined }
  for (const l of listeners.filter((l) => l.type === 'keydown' && l.capture)) {
    l.fn(event)
    if (stopped) return { stopped, bubbled }
  }
  for (const l of listeners.filter((l) => l.type === 'keydown' && !l.capture)) l.fn(event)
  // The editor's shortcuts (tinykeys on the window, bubbling) would see it now.
  bubbled.push(key)
  return { stopped, bubbled }
}

const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

beforeEach(() => {
  for (const spy of Object.values(forge)) spy.mockClear()
  forge.getSettings.mockImplementation(async () => ({}))
  forge.subjectModel.mockImplementation(async () => SUBJECT)
  listeners = []
  vi.stubGlobal('window', {
    forge,
    addEventListener: (type: string, fn: (e: unknown) => void, capture?: boolean) => void listeners.push({ type, fn, capture: capture === true }),
    removeEventListener: (type: string, fn: (e: unknown) => void, capture?: boolean) => {
      listeners = listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === (capture === true)))
    }
  })
  useEditor.setState({ ...useEditor.getInitialState(), setupOpen: true })
  usePacks.setState({ ...usePacks.getInitialState(), inFlight: new Map(), failed: new Map() })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('when the card opens (shared/setup.ts)', () => {
  it('seen only at SETUP_VERSION or above, as a number', () => {
    expect(setupSeen({ [SETUP_SETTING]: SETUP_VERSION })).toBe(true)
    expect(setupSeen({ [SETUP_SETTING]: SETUP_VERSION + 1 })).toBe(true)
    for (const no of [{}, null, undefined, 'x', { [SETUP_SETTING]: SETUP_VERSION - 1 }, { [SETUP_SETTING]: true }, { [SETUP_SETTING]: '1' }, { [SETUP_SETTING]: Number.NaN }, { speechModel: 'small' }]) {
      expect(setupSeen(no), JSON.stringify(no)).toBe(false)
    }
  })

  it('a settings file without the key opens it, once asked; one with it does not; an unread file keeps it shut', async () => {
    useEditor.setState({ setupOpen: false, settingsOpen: true })
    await useEditor.getState().checkSetup()
    expect(useEditor.getState().setupOpen).toBe(true)
    // Opening it closes Settings: one card at a time.
    expect(useEditor.getState().settingsOpen).toBe(false)

    useEditor.setState({ setupOpen: false })
    forge.getSettings.mockImplementation(async () => ({ [SETUP_SETTING]: SETUP_VERSION, speechModel: 'small' }))
    await useEditor.getState().checkSetup()
    expect(useEditor.getState().setupOpen).toBe(false)

    forge.getSettings.mockImplementation(async () => {
      throw new Error('unread')
    })
    await useEditor.getState().checkSetup()
    expect(useEditor.getState().setupOpen).toBe(false)
    // Asking writes nothing: only closing does.
    expect(forge.setSetting).not.toHaveBeenCalled()
  })

  it('the fallback bridge (no preload) answers seen, so its window never opens a card whose every press throws', async () => {
    vi.stubGlobal('window', {})
    const { installFallbackBridge } = await import('../../src/renderer/src/fallbackBridge')
    installFallbackBridge()
    const settings = await (window as unknown as { forge: { getSettings: () => Promise<unknown> } }).forge.getSettings()
    expect(setupSeen(settings)).toBe(true)
  })
})

describe('opening it asks statuses, and nothing else', () => {
  it('with the helper ready: the speech models, the subject finder and the packs’ local list are asked, and nothing is fetched', async () => {
    useEditor.setState({ helperStatus: ready() })
    const html = await openCard()
    expect(presses()).toEqual([])
    expect(forge.assetPacks.mock.calls).toEqual([[false]])
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])
    expect(forge.speechModel.mock.calls.length).toBeGreaterThanOrEqual(4)
    // The rows, in their order: the AI helper, the speech model, the library, the model servers, the subject finder.
    const words = text(html)
    const order = ['AI helper (Python)', SETUP_SPEECH_TITLE, 'Asset library', 'Model servers', SETUP_SUBJECT_TITLE, SETUP_BUILT_IN]
    const at = order.map((w) => words.indexOf(w))
    for (const [i, w] of order.entries()) expect(at[i], w).toBeGreaterThanOrEqual(0)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(html).toContain(`>${SETUP_TITLE}<`)
    expect(SETUP_TITLE).toBe(`Set up ${APP_NAME}`)
    expect(html).toContain(`>${SETUP_KEEPS_GOING}<`)
    expect(html).toContain(`>${SETUP_LATER}<`)
    // The subject finder's own sized press, from main's bytes; never "the subject model".
    expect(html).toContain(`>${subjectModelLabel(SUBJECT)}<`)
    expect(subjectModelLabel(SUBJECT)).toBe(`Get the subject finder · ${formatBytes(114_538_221)}`)
    expect(html).not.toMatch(/subject model/i)
    // The library's own press with its size, from the listing.
    expect(words).toContain(`Get · ${formatBytes(library().bytes)}`)
    // No key on the card but the Settings section's one write-only field.
    expect([...html.matchAll(/type="password"/g)]).toHaveLength(1)
  })

  it('before the helper: the speech and subject rows say they come after it, and nothing of theirs is asked', async () => {
    useEditor.setState({ helperStatus: absent })
    const html = await openCard()
    expect(presses()).toEqual([])
    expect(forge.subjectModel).not.toHaveBeenCalled()
    expect(forge.speechModel).not.toHaveBeenCalled()
    expect([...text(html).matchAll(new RegExp(SETUP_AFTER_HELPER.replace('.', '\\.'), 'g'))]).toHaveLength(2)
    expect(html).toContain('data-helper-action="install"')
  })

  it('on a computer the helper is not built for: those two rows say so, with no press; the library and the servers are there', async () => {
    useEditor.setState({ helperStatus: unsupported })
    const html = await openCard()
    expect(presses()).toEqual([])
    expect([...text(html).matchAll(new RegExp(SETUP_NOT_HERE.replace('.', '\\.'), 'g'))]).toHaveLength(2)
    expect(html).not.toContain('data-subject-get')
    expect(html).not.toContain('data-helper-action')
    expect(text(html)).toContain('Asset library')
    expect(text(html)).toContain('Model servers')
  })

  it('the subject finder on disk, and while it is fetched (its words and its X)', async () => {
    useEditor.setState({ helperStatus: ready(), subjectModel: { ...SUBJECT, present: true } })
    expect(await openCard()).toContain(`>${SETUP_SUBJECT_PRESENT}<`)
    useEditor.setState({ subjectFetch: { progress: 0.42 } })
    const html = renderToStaticMarkup(createElement(SetupScreen))
    expect(html).toContain(`>${subjectFetchText({ progress: 0.42 })}<`)
    expect(subjectFetchText({ progress: 0.42 })).toBe('Getting the subject finder… 42%')
    expect(html).toContain(`aria-label="${STOP_SUBJECT_MODEL}"`)
  })

  it('draws nothing while closed', () => {
    useEditor.setState({ setupOpen: false })
    expect(renderToStaticMarkup(createElement(SetupScreen))).toBe('')
  })
})

describe('closing it', () => {
  it('writes seen at SETUP_VERSION, and cancels nothing: a pack, a speech model and the subject finder keep downloading', async () => {
    useEditor.setState({ helperStatus: ready(), speechFetch: { progress: 0.3, model: 'medium' }, subjectFetch: { progress: 0.5 } })
    usePacks.setState({ inFlight: new Map([['library', { progress: 0.2, message: 'downloading' }]]) })
    await openCard()
    forge.setSetting.mockClear()
    useEditor.getState().closeSetup()
    // The card unmounts: React runs every cleanup its effects returned.
    expect(cleanups.length).toBeGreaterThan(0)
    for (const cleanup of cleanups) cleanup()
    await settle()
    expect(useEditor.getState().setupOpen).toBe(false)
    expect(forge.setSetting.mock.calls).toEqual([[SETUP_SETTING, SETUP_VERSION]])
    expect(presses()).toEqual([])
    // and its window listeners are gone with it.
    expect(listeners).toEqual([])
    expect(useEditor.getState().speechFetch).not.toBeNull()
    expect(useEditor.getState().subjectFetch).not.toBeNull()
    expect(usePacks.getState().inFlight.has('library')).toBe(true)
  })

  it('a refused write closes it all the same, quietly', async () => {
    forge.setSetting.mockImplementationOnce(async () => {
      throw new Error('disk full')
    })
    useEditor.getState().closeSetup()
    await settle()
    expect(useEditor.getState().setupOpen).toBe(false)
    expect(useEditor.getState().notices).toEqual([])
  })
})

describe('the subject finder’s press (the store)', () => {
  it('asking never downloads; the press downloads once, with its progress; its X cancels without a notice', async () => {
    useEditor.setState({ helperStatus: ready() })
    await useEditor.getState().refreshSubjectModel()
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])
    expect(useEditor.getState().subjectModel).toEqual(SUBJECT)

    let push: ((u: { progress: number | null }) => void) | null = null
    forge.onSubjectModelProgress.mockImplementation((cb) => {
      push = cb
      return () => {
        push = null
      }
    })
    let finish: (s: ModelStatus) => void = () => undefined
    forge.subjectModel.mockImplementationOnce(() => new Promise<ModelStatus>((resolve) => (finish = resolve)))
    const pressed = useEditor.getState().getSubjectModel()
    // A second press while it runs asks nothing more.
    await useEditor.getState().getSubjectModel()
    expect(forge.subjectModel.mock.calls.slice(1)).toEqual([[{ download: true }]])
    push!({ progress: 0.5 })
    expect(useEditor.getState().subjectFetch).toEqual({ progress: 0.5 })
    useEditor.getState().cancelSubjectModel()
    expect(forge.cancelSubjectModel).toHaveBeenCalledTimes(1)
    finish({ ...SUBJECT, present: true })
    await pressed
    expect(useEditor.getState().subjectFetch).toBeNull()
    expect(useEditor.getState().subjectModel?.present).toBe(true)
    expect(push).toBeNull()

    forge.subjectModel.mockImplementationOnce(async () => {
      throw new Error('Cancelled')
    })
    await useEditor.getState().getSubjectModel()
    expect(useEditor.getState().notices).toEqual([])
  })
})

describe('Remove with the models', () => {
  it('forgets the subject finder’s status with the speech models’, so its row asks again; without the models it is kept', async () => {
    useEditor.setState({ helperStatus: ready(), subjectModel: { ...SUBJECT, present: true }, helperUi: { busy: null, error: null, removing: { models: false } } })
    await useEditor.getState().confirmRemove()
    expect(useEditor.getState().subjectModel).toEqual({ ...SUBJECT, present: true })
    useEditor.setState({ helperUi: { busy: null, error: null, removing: { models: true } } })
    await useEditor.getState().confirmRemove()
    expect(forge.removeHelper.mock.calls).toEqual([[{ models: false }], [{ models: true }]])
    expect(useEditor.getState().subjectModel).toBeNull()
  })
})

describe('what a row needs from the helper (helperDependency)', () => {
  it('ready only when the helper can run it; unavailable only on an unsupported machine; after otherwise', () => {
    expect(helperDependency(ready(), SIDECAR_METHODS.salientModel)).toBe('ready')
    expect(helperDependency(ready(THIS_PACK.expects.filter((m) => m !== SIDECAR_METHODS.salientModel)), SIDECAR_METHODS.salientModel)).toBe('after')
    expect(helperDependency(unsupported, SIDECAR_METHODS.transcribe)).toBe('unavailable')
    expect(helperDependency(absent, SIDECAR_METHODS.transcribe)).toBe('after')
    expect(helperDependency(null, SIDECAR_METHODS.transcribe)).toBe('after')
    expect(helperDependency({ state: 'starting', source: { kind: 'path', python: 'python3' } } as SidecarStatus, SIDECAR_METHODS.transcribe)).toBe('after')
  })
})

describe('keys while it is open (setupStops, the window capture listener)', () => {
  const inside = { nodeType: 1 }
  const outside = { nodeType: 1 }
  const card = { contains: (n: unknown) => n === inside }

  it('stops a key pressed outside the card, never Escape, never one inside it, never while a card is over it', () => {
    expect(setupStops(' ', outside as never, card as never, false)).toBe(true)
    expect(setupStops('s', outside as never, card as never, false)).toBe(true)
    // The window or the document as the target (nothing focused) is outside it too.
    expect(setupStops('ArrowLeft', {} as never, card as never, false)).toBe(true)
    expect(setupStops(' ', inside as never, card as never, false)).toBe(false)
    expect(setupStops('Escape', outside as never, card as never, false)).toBe(false)
    expect(setupStops(' ', outside as never, card as never, true)).toBe(false)
  })

  it('focus fallen to the page (the pressed button replaced by its progress): Space and S never reach the editor’s shortcuts', async () => {
    useEditor.setState({ helperStatus: ready() })
    await openCard()
    expect(listeners.filter((l) => l.type === 'keydown' && l.capture)).toHaveLength(1)
    for (const key of [' ', 's', 'ArrowLeft', 'Home']) expect(press(key, { nodeType: 1 }), key).toEqual({ stopped: true, bubbled: [] })
    expect(useEditor.getState().setupOpen).toBe(true)
    // Escape still closes it.
    expect(press('Escape', { nodeType: 1 }).stopped).toBe(false)
    expect(useEditor.getState().setupOpen).toBe(false)
  })

  it('with a card over it (Report a Problem, Shortcuts, New project), every key is that card’s, and Escape does not close this one', async () => {
    await openCard({ covered: true })
    expect(press(' ', { nodeType: 1 })).toEqual({ stopped: false, bubbled: [' '] })
    press('Escape', { nodeType: 1 })
    expect(useEditor.getState().setupOpen).toBe(true)
  })
})

describe('a failure while it is open is on the card (the toasts are under its scrim)', () => {
  it('a press that ends without the model: its words on the card’s failure line, above the foot', async () => {
    useEditor.setState({ helperStatus: ready() })
    await openCard()
    forge.subjectModel.mockImplementationOnce(async () => SUBJECT)
    await useEditor.getState().getSubjectModel()
    expect(useEditor.getState().setupNotice).toBe(SUBJECT_MODEL_NOT_DOWNLOADED)
    const html = renderToStaticMarkup(createElement(SetupScreen))
    expect(html).toMatch(new RegExp(`data-setup-failure=""[^>]*>${SUBJECT_MODEL_NOT_DOWNLOADED}<`))
    // Above the foot, after the body.
    expect(html.indexOf('data-setup-failure')).toBeGreaterThan(html.indexOf('data-setup-body'))
    expect(html.indexOf('data-setup-failure')).toBeLessThan(html.indexOf('data-setup-later'))
  })

  it('a press that throws: the cause, in plain words, on the line; a speech press’s failure too; its own X says nothing', async () => {
    useEditor.setState({ helperStatus: ready() })
    await openCard()
    forge.subjectModel.mockImplementationOnce(async () => {
      throw new Error('Error invoking remote method: the network went away')
    })
    await useEditor.getState().getSubjectModel()
    const first = useEditor.getState().setupNotice
    expect(first).not.toBeNull()
    expect(text(renderToStaticMarkup(createElement(SetupScreen)))).toContain(first!)

    forge.speechModel.mockImplementationOnce(async () => ({ present: false, bytes: 1, label: 'the speech model', host: 'huggingface.co', model: 'small' }))
    await useEditor.getState().getSpeechModel('small')
    expect(useEditor.getState().setupNotice).not.toBe(first)
    expect(useEditor.getState().setupNotice).toMatch(/speech model/i)

    useEditor.setState({ setupNotice: null })
    forge.subjectModel.mockImplementationOnce(async () => {
      throw new Error('Cancelled')
    })
    await useEditor.getState().getSubjectModel()
    expect(useEditor.getState().setupNotice).toBeNull()
    expect(renderToStaticMarkup(createElement(SetupScreen))).not.toContain('data-setup-failure')
  })

  it('only while it is open, and gone when it closes', async () => {
    useEditor.setState({ setupOpen: false })
    useEditor.getState().notify('Something failed')
    expect(useEditor.getState().setupNotice).toBeNull()
    useEditor.getState().setSetupOpen(true)
    useEditor.getState().notify('Something else failed')
    useEditor.getState().notify('Saved', 'info')
    expect(useEditor.getState().setupNotice).toBe('Something else failed')
    useEditor.getState().closeSetup()
    expect(useEditor.getState().setupNotice).toBeNull()
  })
})

describe('the subject finder’s status, per opening', () => {
  it('a failed ask says so with no press and is not repeated; closing forgets it, so the next opening asks again', async () => {
    useEditor.setState({ helperStatus: ready() })
    forge.subjectModel.mockImplementationOnce(async () => {
      throw new Error('timed out')
    })
    let html = await openCard()
    expect(html).toContain(`>${SETUP_SUBJECT_NOT_CHECKED}<`)
    expect(html).not.toContain('data-subject-get')
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])
    // The effect, run again over the same state, asks nothing more.
    html = await openCard()
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])

    useEditor.getState().closeSetup()
    useEditor.getState().setSetupOpen(true)
    html = await openCard()
    expect(forge.subjectModel.mock.calls).toEqual([[{}], [{}]])
    expect(html).toContain(`>${subjectModelLabel(SUBJECT)}<`)
    expect(html).not.toContain(SETUP_SUBJECT_NOT_CHECKED)
    expect(presses()).toEqual([])
  })

  it('an answer is asked again at each opening: a model a depth bake fetched meanwhile reads as on this computer', async () => {
    useEditor.setState({ helperStatus: ready() })
    expect(await openCard()).toContain(`>${subjectModelLabel(SUBJECT)}<`)
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])
    useEditor.getState().closeSetup()
    // The first depth bake fetched it while the card was shut.
    forge.subjectModel.mockImplementation(async () => ({ ...SUBJECT, present: true }))
    useEditor.getState().setSetupOpen(true)
    const html = await openCard()
    expect(forge.subjectModel.mock.calls).toEqual([[{}], [{}]])
    expect(html).toContain(`>${SETUP_SUBJECT_PRESENT}<`)
    expect(presses()).toEqual([])
  })

  it('the helper turning ready while it is open: the speech and subject rows ask, and their presses are drawn', async () => {
    useEditor.setState({ helperStatus: absent })
    await openCard()
    expect(forge.subjectModel).not.toHaveBeenCalled()
    expect(forge.speechModel).not.toHaveBeenCalled()
    useEditor.setState({ helperStatus: ready() })
    const html = await openCard()
    expect(forge.subjectModel.mock.calls).toEqual([[{}]])
    expect(forge.speechModel.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(text(html)).not.toContain(SETUP_AFTER_HELPER)
    expect(html).toContain('data-subject-get')
    expect(html).toContain('data-speech-line="small"')
    expect(presses()).toEqual([])
  })
})

describe('one card at a time', () => {
  it('Settings opening, by the gear or by a pointer, closes the setup card as a close does (seen written, nothing cancelled)', async () => {
    for (const open of [() => useEditor.getState().setSettingsOpen(true), () => useEditor.getState().openSettingsAt('helper')]) {
      forge.setSetting.mockClear()
      useEditor.setState({ setupOpen: true, settingsOpen: false, subjectFetch: { progress: 0.5 } })
      open()
      expect(useEditor.getState().settingsOpen).toBe(true)
      expect(useEditor.getState().setupOpen).toBe(false)
      expect(forge.setSetting.mock.calls).toEqual([[SETUP_SETTING, SETUP_VERSION]])
      expect(useEditor.getState().subjectFetch).not.toBeNull()
    }
    // and the other way round.
    useEditor.getState().setSetupOpen(true)
    expect(useEditor.getState().settingsOpen).toBe(false)
    // Settings closing touches nothing of the card's.
    forge.setSetting.mockClear()
    useEditor.getState().setSettingsOpen(false)
    expect(useEditor.getState().setupOpen).toBe(true)
    expect(forge.setSetting).not.toHaveBeenCalled()
  })
})

describe('its words are true', () => {
  it('the intro does not send the person to Settings for rows only the card has (the subject finder; the library is the Library’s)', () => {
    expect(SETUP_INTRO).not.toMatch(/settings/i)
    expect(SETUP_INTRO).toMatch(/Set Up…/)
  })
})

describe('Settings’ AI helper section draws as before the refactor (HelperStatusSection around SpeechModelSection)', () => {
  it('heading, row, presses, the speech model with its legend and lines, the network sentence, then the foot line once', () => {
    const known = Object.fromEntries(
      SPEECH_MODEL_NAMES.map((name) => [name, { present: name === 'small', bytes: speechModelPin(name).bytes, label: 'the speech model', host: 'huggingface.co', model: name }])
    )
    useEditor.setState({ setupOpen: false, helperStatus: ready(), speechModels: known, speechChoice: 'small' })
    const html = renderToStaticMarkup(createElement(HelperSection))
    const foot = 'On this machine: transcription, beat finding'
    expect([...html.matchAll(new RegExp(foot, 'g'))]).toHaveLength(1)
    const order = ['>AI helper (Python)<', 'data-helper-action=', '<legend', '>Speech model<', 'data-speech-line="small"', 'data-speech-line="medium"', 'data-speech-line="large-v3"', `>${MODEL_PRESSES_NETWORK}<`, foot]
    const at = order.map((part) => {
      expect(html.indexOf(part), part).toBeGreaterThanOrEqual(0)
      return html.indexOf(part)
    })
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})
