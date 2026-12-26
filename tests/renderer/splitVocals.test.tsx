import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { SPLIT_AGAIN_TITLE, SPLIT_ALREADY, SPLIT_CLIP_CHANGED, SPLIT_FILE_MISSING, SPLIT_LABEL, SPLIT_LANDED, SPLIT_LANDED_AGAIN, SPLIT_MUTED, SPLIT_NO_SOUND, SPLIT_TITLE, OWN_SOUND_OFF } from '@shared/edit/splitVocals'
import { SPLIT_BUSY, SPLIT_GET_AGAIN, SPLIT_MAKES_AGAIN, SPLIT_NEEDS_HELPER, SPLIT_NOT_FETCHED, STOP_SPLIT, type SplitProgress, type SplitRunRequest, type SplitRunResult } from '@shared/splitModel'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { zoomToFit } from '@shared/edit/follow'
import { MAX_TRACKS, emptyProject, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * Split vocals and music in the window: the clip menu's item in every state,
 * the store's one press from asking to landing, the strip with its Stop, the
 * quiet original, and the right button that opens the menu.
 *
 * The store is the real one, and so are the components, over cardRunner.ts's
 * hooks. Main is played here, answering as src/main/split.ts does: one run at
 * a time, "Cancelled" to the run a Stop names, progress under the run's id.
 * What a split does to a project is tests/splitVocals.test.ts.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = { ...real.useCatalog }
  return { ...real, useCatalog: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))
// Draws with an animation loop of its own, which has nothing to do with this.
vi.mock('../../src/renderer/src/components/Meter', () => ({ Meter: () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { ClipMenu } = await import('../../src/renderer/src/components/ClipMenu')
const { Timeline } = await import('../../src/renderer/src/components/Timeline')
const { VolumeEnvelope } = await import('../../src/renderer/src/components/VolumeEnvelope')
const { Director } = await import('../../src/renderer/src/components/Director')
const { FadeHandles } = await import('../../src/renderer/src/components/FadeHandles')
const { SECOND_PRESS_MS } = await import('../../src/renderer/src/components/ui/Menu')
const { isMenuPress } = await import('../../src/renderer/src/menuPress')

// Nothing here waits on a clock: a run that never ends is a failure, said in seconds and not in the suite's two minutes.
vi.setConfig({ testTimeout: 5_000 })

const FPS = 30
const state = useEditor.getState
const notices = (): string[] => state().notices.map((n) => n.text)
const steps = (): number => state().past.length
const clipOf = (id: string): Clip | undefined => state().project.clips.find((c) => c.id === id)
const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

/* ------------------------------------------------------------ the project */

const song: MediaAsset = {
  id: 'song', path: '/Users/x/Music/Our first dance.mp3', name: 'Our first dance.mp3', kind: 'audio', durationFrames: 120 * FPS,
  width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 5_000_000
}
const film: MediaAsset = { ...song, id: 'film', path: '/Users/x/Movies/vows.mp4', name: 'vows.mp4', kind: 'video', width: 1920, height: 1080, fps: FPS, hasVideo: true }
const silent: MediaAsset = { ...film, id: 'silent', path: '/Users/x/Movies/b-roll.mp4', name: 'b-roll.mp4', hasAudio: false }
const photo: MediaAsset = { ...silent, id: 'photo', path: '/Users/x/a.jpg', name: 'a.jpg', kind: 'image', fps: null }

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'song', trackId: 'a1', start: 60, duration: 600, inPoint: 90, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

const STEMS = '/Users/x/Library/Application Support/3dit/stems/'
const project = (clips: Clip[], over: Partial<Project> = {}): Project => ({
  ...emptyProject('split'),
  settings: { width: 1920, height: 1080, fps: FPS, sampleRate: 48000 },
  assets: [song, film, silent, photo],
  clips,
  ...over
})

/* ------------------------------------------------------------ main, played */

const PRESENT: ModelStatus = { present: true, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }
const ABSENT: ModelStatus = { ...PRESENT, present: false }
const READY = {
  state: 'ready',
  hello: { capabilities: [SIDECAR_METHODS.split, SIDECAR_METHODS.splitModel], degraded: {} }
} as unknown as SidecarStatus

type Settle<T> = { answer: (value: T) => void; fail: (err: Error) => void }
let main: {
  /** Every call, in order. */
  asked: { call: string; request: unknown }[]
  /** What a status ask answers; an Error rejects it. */
  model: ModelStatus | Error
  fetch: (Settle<ModelStatus> & { id: string }) | null
  runs: (Settle<SplitRunResult> & SplitRunRequest)[]
  say: (update: SplitProgress) => void
}
const asks = (call: string): unknown[] => main.asked.filter((a) => a.call === call).map((a) => a.request)
const cancelled = (): Error => new Error("Error invoking remote method 'split:run': CancelledError: Cancelled")
/** The run in flight. */
const run = (): (typeof main)['runs'][number] => main.runs[main.runs.length - 1]
const half = (part: string, n = 1): { path: string; size: number } => ({ path: `${STEMS}${String(n).repeat(16)}.${part}.wav`, size: 1000 + n })
const answer = async (at = run(), n = 1): Promise<void> => {
  at.answer({ id: at.id, vocals: half('vocals', n), music: half('music', n) })
  await flush()
}

/** Node's EventTarget does not take a listener off by the short `true` for capture, as a browser does: the guards' own clean-up would do nothing here. */
class Page extends EventTarget {
  override removeEventListener(type: string, listener: EventListener | null, how?: boolean | EventListenerOptions): void {
    super.removeEventListener(type, listener, typeof how === 'boolean' ? { capture: how } : how)
  }
}
let view: Page & { forge: Record<string, unknown> }

function open(p: Project, over: Partial<ReturnType<typeof state>> = {}): void {
  useEditor.setState({ ...useEditor.getInitialState(), project: p, helperStatus: READY, splitModel: PRESENT, ...over })
}

beforeEach(() => {
  // The guards of a double-click take themselves off half a second later, by when their test and its window are gone.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const listeners = new Set<(u: SplitProgress) => void>()
  main = { asked: [], model: PRESENT, fetch: null, runs: [], say: (u) => listeners.forEach((cb) => cb(u)) }
  const forge = {
    builtInLooks: async () => [],
    // Refused, not left hanging: three reads run at a time, and three that never end would hold the rest of this file's (peaks.ts).
    peaks: () => Promise.reject(new Error('no such file')),
    splitModel: (request: { download?: boolean; id?: string } = {}) => {
      main.asked.push({ call: 'splitModel', request })
      if (request.download !== true) return main.model instanceof Error ? Promise.reject(main.model) : Promise.resolve(main.model)
      return new Promise<ModelStatus>((answer, fail) => (main.fetch = { id: request.id!, answer, fail }))
    },
    splitVocals: (request: SplitRunRequest) => {
      main.asked.push({ call: 'splitVocals', request })
      return new Promise<SplitRunResult>((answer, fail) => main.runs.push({ ...request, answer, fail }))
    },
    cancelSplit: async (request: { id: string }) => {
      main.asked.push({ call: 'cancelSplit', request })
      if (main.fetch?.id === request.id) main.fetch.fail(cancelled())
      main.runs.find((r) => r.id === request.id)?.fail(cancelled())
    },
    onSplitProgress: (cb: (u: SplitProgress) => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
  view = Object.assign(new Page(), { forge, innerWidth: 1280, innerHeight: 800 })
  vi.stubGlobal('window', view)
  vi.stubGlobal('document', { activeElement: null })
  vi.stubGlobal('navigator', { platform: 'MacIntel' })
  // caughtError writes the raw failure to the log.
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  open(project([clip()]))
})
afterEach(() => {
  // A press left running would refuse the next test's.
  state().stopSplit()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The press, from the store; not waited for, since main answers later. */
const press = (id = 'c'): Promise<void> => state().splitVocals(id)
/** Pressed, answered and landed. */
const landed = async (id = 'c', n = 1): Promise<void> => {
  const done = press(id)
  await flush()
  await answer(run(), n)
  await done
}
const lanes = (): string[] => state().project.tracks.map((t) => t.name)
const halves = (): Clip[] => state().project.clips.filter((c) => state().project.assets.find((a) => a.id === c.assetId)?.half)
const partOf = (c: Clip): string | undefined => state().project.assets.find((a) => a.id === c.assetId)?.half?.part
const vocalsClip = (): Clip => halves().find((c) => partOf(c) === 'vocals')!

/* --------------------------------------------------------------- the item */

const menu = (clipId = 'c', onClose = (): void => undefined): Mounted =>
  mountTree(createElement(ClipMenu, { target: { clipId, x: 10, y: 10, frame: 100 }, onClose }))
const itemIn = (m: Mounted): El | null => {
  const found = m.all().filter((el) => el.props['data-clip-menu-item'] === 'split-vocals')
  expect(found.length).toBeLessThanOrEqual(1)
  return found[0] ?? null
}
/** What the item reads: its label, its second line (or null), its title, whether it is greyed. */
function reads(clipId = 'c'): { label: string; note: string | null; title: unknown; greyed: boolean } | null {
  const m = menu(clipId)
  const el = itemIn(m)
  m.unmount()
  if (!el) return null
  const words = wordsOf(el.props.children)
  expect(words.startsWith(SPLIT_LABEL)).toBe(true)
  return { label: SPLIT_LABEL, note: words.slice(SPLIT_LABEL.length) || null, title: el.props.title, greyed: el.props.disabled === true }
}
const at = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ detail: 1, clientX: 40, clientY: 50, ...over })

describe('the menu’s item', () => {
  it('is a press with no second line once the voice splitter is on this computer', () => {
    expect(reads()).toEqual({ label: SPLIT_LABEL, note: null, title: SPLIT_TITLE, greyed: false })
  })

  it('says the size first when it is not, worked out from the bytes main sends', () => {
    open(project([clip()]), { splitModel: ABSENT })
    expect(reads()).toEqual({ label: SPLIT_LABEL, note: 'First gets a 59 MB file, once', title: SPLIT_TITLE, greyed: false })
    open(project([clip()]), { splitModel: { ...ABSENT, bytes: 120_400_000 } })
    expect(reads()?.note).toBe('First gets a 120 MB file, once')
  })

  it.each([
    ['not installed', { state: 'absent', offer: { supported: false } } as unknown as SidecarStatus],
    ['starting', { state: 'starting' } as unknown as SidecarStatus],
    ['ready without the splitter', { state: 'ready', hello: { capabilities: [SIDECAR_METHODS.transcribe], degraded: {} } } as unknown as SidecarStatus],
    ['not known', null]
  ])('needs the AI helper (%s): its press opens Settings there and splits nothing', async (_what, helperStatus) => {
    open(project([clip()]), { helperStatus, splitModel: null })
    expect(reads()).toEqual({ label: SPLIT_LABEL, note: SPLIT_NEEDS_HELPER, title: SPLIT_TITLE, greyed: false })
    const m = menu()
    fire(m, itemIn(m)!, 'onClick', at())
    await flush()
    expect(state().settingsOpen).toBe(true)
    expect(state().settingsPage).toBe('helper')
    expect(state().splitting).toBeNull()
    // Nor is it asked whether the model is there: there is nobody to ask.
    expect(main.asked).toEqual([])
  })

  it('waits, greyed, while the size is not known, and asks for it without fetching', async () => {
    main.model = ABSENT
    open(project([clip()]), { splitModel: null })
    const m = menu()
    expect(itemIn(m)!.props.disabled).toBe(true)
    expect(asks('splitModel')).toEqual([{}])
    await flush()
    m.render()
    expect(itemIn(m)!.props.disabled).toBe(false)
    expect(wordsOf(itemIn(m)!.props.children)).toContain('59 MB')
  })

  it('a press while the size is not known fetches nothing and splits nothing', async () => {
    open(project([clip()]), { splitModel: null })
    await press()
    expect(main.asked).toEqual([])
    expect(state().splitting).toBeNull()
  })

  it('an ask that failed leaves it greyed, and the next menu asks again', async () => {
    main.model = new Error('no answer')
    open(project([clip()]), { splitModel: null })
    menu().unmount()
    await flush()
    expect(reads()?.greyed).toBe(true)
    expect(asks('splitModel')).toHaveLength(2)
  })

  it.each<[string, () => Project, string]>([
    ['a muted clip', () => project([clip({ muted: true })]), SPLIT_MUTED],
    ['a held frame', () => project([clip({ assetId: 'film', trackId: 'v1', hold: { frame: 10 } as never })]), SPLIT_NO_SOUND],
    ['a missing file', () => project([clip()], { assets: [{ ...song, offline: true }] }), SPLIT_FILE_MISSING],
    [
      'no room for two lanes',
      () => {
        const p = project([clip()])
        const more: Track[] = Array.from({ length: MAX_TRACKS - p.tracks.length }, (_, i) => ({ ...p.tracks[2], id: `x${i}`, name: `X${i}` }))
        return { ...p, tracks: [...p.tracks, ...more] }
      },
      `There is no room for two more tracks (the most is ${MAX_TRACKS}). Remove one, then split again.`
    ]
  ])('is greyed with why on %s, and a press of the store says the same and does nothing', async (_what, make, why) => {
    open(make())
    expect(reads()).toEqual({ label: SPLIT_LABEL, note: null, title: why, greyed: true })
    await press()
    expect(notices()).toEqual([why])
    expect(asks('splitVocals')).toEqual([])
    expect(steps()).toBe(0)
  })

  it.each<[string, Clip]>([
    ['a photo', clip({ assetId: 'photo', trackId: 'v1' })],
    ['a file with no sound', clip({ assetId: 'silent', trackId: 'v1' })],
    ['a picture whose sound was detached', clip({ assetId: 'film', trackId: 'v1', audioDetached: true })]
  ])('is not drawn on %s', (_what, c) => {
    open(project([c]))
    expect(reads()).toBeNull()
  })

  it('reads split already on the original and is not drawn on its halves', async () => {
    await landed()
    // Unmuted, or "muted" would be the reason.
    state().toggleClipMute('c')
    expect(reads()).toMatchObject({ title: SPLIT_ALREADY, greyed: true })
    for (const c of halves()) expect(reads(c.id)).toBeNull()
  })

  it('is greyed while one runs, on this clip and on any other', async () => {
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    void press()
    for (const id of ['c', 'd']) expect(reads(id)).toEqual({ label: SPLIT_LABEL, note: null, title: SPLIT_BUSY, greyed: true })
  })

  it('on missing halves it says it makes them again, on the quiet original and on the half, with the size when there is one', async () => {
    await landed()
    const p = state().project
    open({ ...p, assets: p.assets.map((a) => (a.half ? { ...a, offline: true } : a)) })
    for (const id of ['c', vocalsClip().id]) {
      expect(reads(id)).toEqual({ label: SPLIT_LABEL, note: SPLIT_MAKES_AGAIN, title: SPLIT_AGAIN_TITLE, greyed: false })
    }
    useEditor.setState({ splitModel: ABSENT })
    expect(reads()?.note).toBe(`${SPLIT_MAKES_AGAIN}. First gets a 59 MB file, once`)
  })

  it('stands under Detach audio, and closes the menu with its press', async () => {
    open(project([clip({ assetId: 'film', trackId: 'v1' })]))
    const closed = vi.fn()
    const m = menu('c', closed)
    const labels = m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))
    expect(labels.slice(labels.indexOf('Detach audio'), labels.indexOf('Detach audio') + 3)).toEqual(['Detach audio', SPLIT_LABEL, expect.stringMatching(/^Select all/)])
    fire(m, itemIn(m)!, 'onClick', at())
    expect(closed).toHaveBeenCalledTimes(1)
    expect(asks('splitVocals')).toHaveLength(1)
  })
})

describe('the menu’s room in the window', () => {
  /*
   * The page's own rules, worked out here again and not taken from Menu.tsx:
   * text stands 1.5 lines high (Tailwind's), 1.25 with `leading-tight`; the
   * classes are read off what is drawn, so a row restyled fails here.
   */
  const ROW = 'px-3 py-1.5 text-left text-[12px]'
  const row = 12 * 1.5 + 2 * 6
  const noteLine = 10 * 1.25
  const divider = 2 * 4 + 1
  const shell = 2 * 4 + 2 * 1
  /** Letters of 10 px text to a line of a menu 196 px wide, less its border and a row's padding, at 4.9 px a letter. */
  const letters = Math.floor((196 - 2 - 24) / 4.9)

  /** What is drawn, counted, and the room it asked: how far above the window's foot it is put when opened there. */
  function faceOf(clipId: string): { drawn: number; room: number; rows: number } {
    const m = mountTree(createElement(ClipMenu, { target: { clipId, x: 10, y: 795, frame: 100 }, onClose: () => undefined }))
    const rows = m.all().filter((el) => el.type === 'button')
    for (const el of rows) expect(String(el.props.className)).toContain(ROW)
    const lines = m.all().filter((el) => el.props.className === 'my-1 h-px bg-ink-700').length
    const item = itemIn(m)
    const note = item ? wordsOf(item.props.children).slice(SPLIT_LABEL.length) : ''
    const drawn = rows.length * row + Math.ceil(note.length / letters) * noteLine + lines * divider + shell
    const frame = m.all().find((el) => String(el.props.className ?? '').startsWith('fixed z-50'))!
    m.unmount()
    return { drawn, room: 800 - (frame.props.style as { top: number }).top, rows: rows.length }
  }
  /** All of it inside the window, and not lifted off the pointer for rows it does not have. */
  const fits = (id = 'c'): number => {
    const { drawn, room, rows } = faceOf(id)
    expect(room).toBeGreaterThanOrEqual(drawn)
    expect(room - drawn).toBeLessThan(row)
    return rows
  }

  it.each<[string, Clip, number]>([
    ['a photo', clip({ assetId: 'photo', trackId: 'v1' }), 9],
    ['a photo one frame long', clip({ assetId: 'photo', trackId: 'v1', duration: 1 }), 8],
    ['a silent video', clip({ assetId: 'silent', trackId: 'v1' }), 10],
    ['a song', clip(), 11],
    ['a muted song', clip({ muted: true }), 11],
    ['a talking video', clip({ assetId: 'film', trackId: 'v1' }), 13],
    ['one whose sound was detached', clip({ assetId: 'film', trackId: 'v1', audioDetached: true }), 12]
  ])('%s', (_what, c, rows) => {
    open(project([c]), { splitModel: ABSENT })
    expect(fits()).toBe(rows)
  })

  it('and the tallest: a talking video whose halves are missing, with the voice splitter to get first', async () => {
    open(project([clip({ assetId: 'film', trackId: 'v1' })]))
    await landed()
    const p = state().project
    open({ ...p, assets: p.assets.map((a) => (a.half ? { ...a, offline: true } : a)) }, { splitModel: ABSENT })
    expect(reads()?.note?.length).toBeGreaterThan(letters)
    expect(fits()).toBe(13)
  })
})

/* --------------------------------------------------------- one press, landed */

describe('a press, from asking to landing', () => {
  it('asks main for the file and its stretch, then lands both lanes as one undo step, says so, and selects the Vocals', async () => {
    state().select('c')
    const before = state().project
    const done = press()
    expect(state().splitting).toEqual({ stage: 'split', progress: null })
    await flush()
    expect(asks('splitModel')).toEqual([])
    expect(asks('splitVocals')).toEqual([{ id: expect.any(String), path: song.path, startMs: 0, endMs: 120_000 }])
    main.say({ id: run().id, stage: 'split', progress: 0.42 })
    expect(state().splitting).toEqual({ stage: 'split', progress: 0.42 })
    expect(state().project).toBe(before)

    await answer()
    await done
    expect(state().splitting).toBeNull()
    expect(lanes()).toEqual([...before.tracks.map((t) => t.name), 'Vocals', 'Music'])
    expect(halves().map(partOf)).toEqual(['music', 'vocals'])
    expect(clipOf('c')!.muted).toBe(true)
    expect(steps()).toBe(1)
    expect(state().dirty).toBe(true)
    expect(notices()).toEqual([SPLIT_LANDED])
    expect(state().selectedClipIds).toEqual([vocalsClip().id])

    state().undo()
    expect(state().project).toEqual(before)
    expect(steps()).toBe(0)
    state().redo()
    expect(halves()).toHaveLength(2)
  })

  it('of a long recording asks for the clip’s own stretch', async () => {
    open(project([clip({ assetId: 'film', trackId: 'v1', inPoint: 100 * FPS, duration: 10 * FPS })], { assets: [{ ...film, durationFrames: 3600 * FPS }] }))
    void press()
    await flush()
    expect(asks('splitVocals')).toEqual([{ id: expect.any(String), path: film.path, startMs: 90_000, endMs: 120_000 }])
  })

  it('stops listening for progress once it is over, landed or failed', async () => {
    const listen = view.forge.onSplitProgress as (cb: (u: SplitProgress) => void) => () => void
    let listening = 0
    view.forge.onSplitProgress = (cb: (u: SplitProgress) => void) => {
      const off = listen(cb)
      listening++
      return () => {
        listening--
        off()
      }
    }
    const done = press()
    expect(listening).toBe(1)
    await flush()
    await answer()
    await done
    expect(listening).toBe(0)
    open(project([clip()]))
    const failed = press()
    await flush()
    run().fail(new Error(SPLIT_GET_AGAIN))
    await failed
    expect(listening).toBe(0)
  })

  it('gets the voice splitter first when it is not here, under the same id, then splits', async () => {
    open(project([clip()]), { splitModel: ABSENT })
    const done = press()
    expect(state().splitting).toEqual({ stage: 'model', progress: null })
    expect(asks('splitModel')).toEqual([{ download: true, id: main.fetch!.id }])
    main.say({ id: main.fetch!.id, stage: 'model', progress: 0.5 })
    expect(state().splitting).toEqual({ stage: 'model', progress: 0.5 })
    expect(asks('splitVocals')).toEqual([])
    main.fetch!.answer(PRESENT)
    await flush()
    expect(state().splitModel).toEqual(PRESENT)
    expect(state().splitting).toEqual({ stage: 'split', progress: null })
    expect(run().id).toBe(main.fetch!.id)
    await answer()
    await done
    expect(halves()).toHaveLength(2)
  })

  it('a fetch that ends without the file says so and splits nothing', async () => {
    open(project([clip()]), { splitModel: ABSENT })
    const done = press()
    main.fetch!.answer(ABSENT)
    await done
    expect(notices()).toEqual([SPLIT_NOT_FETCHED])
    expect(asks('splitVocals')).toEqual([])
    expect(state().splitting).toBeNull()
  })

  it('a second press while one runs says so and starts nothing', async () => {
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    void press()
    await press('d')
    await press('c')
    expect(notices()).toEqual([SPLIT_BUSY, SPLIT_BUSY])
    expect(main.runs).toHaveLength(1)
  })

  it('another run’s progress moves nothing', () => {
    void press()
    main.say({ id: 'another', stage: 'model', progress: 0.9 })
    expect(state().splitting).toEqual({ stage: 'split', progress: null })
  })

  it('a failure is said in plain words, changes nothing, and asks again whether the splitter is here', async () => {
    main.model = ABSENT
    const before = state().project
    const done = press()
    await flush()
    run().fail(new Error(`Error invoking remote method 'split:run': Error: ${SPLIT_GET_AGAIN}`))
    await done
    await flush()
    expect(notices()).toEqual([SPLIT_GET_AGAIN])
    expect(state().splitting).toBeNull()
    expect(state().project).toBe(before)
    expect(steps()).toBe(0)
    // So the next press names the size again, and gets it.
    expect(asks('splitModel')).toEqual([{}])
    expect(reads()?.note).toBe('First gets a 59 MB file, once')
    void press()
    expect(asks('splitModel').at(-1)).toMatchObject({ download: true })
  })
})

/* ---------------------------------------------------- while it runs */

describe('the Vocals are selected only while the selection is what it was at the press (M22)', () => {
  it('another clip picked meanwhile stays picked', async () => {
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    state().select('c')
    const done = press()
    await flush()
    state().select('d')
    await answer()
    await done
    expect(halves()).toHaveLength(2)
    expect(state().selectedClipIds).toEqual(['d'])
  })

  it('a second clip taken into the selection meanwhile keeps both', async () => {
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    state().select('c')
    const done = press()
    await flush()
    state().selectMore('d', 'toggle')
    await answer()
    await done
    expect(state().selectedClipIds).toEqual(['c', 'd'])
  })
})

describe('a landing during a drag', () => {
  it('waits for the release and is a step of its own: one Undo takes the lanes back and leaves the drag', async () => {
    const done = press()
    await flush()
    expect(state().begin()).toBe(true)
    state().moveClip('c', 200)
    await answer()
    // Nothing yet, and the strip still says it runs.
    expect(halves()).toEqual([])
    expect(state().splitting).not.toBeNull()
    state().moveClip('c', 300)
    state().commit()
    await done
    expect(halves().map((c) => c.start)).toEqual([300, 300])
    expect(steps()).toBe(2)
    expect(state().splitting).toBeNull()
    state().undo()
    expect(halves()).toEqual([])
    expect(clipOf('c')).toMatchObject({ start: 300 })
    expect(clipOf('c')!.muted).toBeUndefined()
    state().undo()
    expect(clipOf('c')!.start).toBe(60)
  })

  it('Stop pressed in that wait: nothing lands at the release', async () => {
    const done = press()
    await flush()
    state().begin()
    state().moveClip('c', 200)
    await answer()
    state().stopSplit()
    state().commit()
    await done
    expect(halves()).toEqual([])
    expect(steps()).toBe(1)
    expect(notices()).toEqual([])
  })
})

describe('Stop', () => {
  it('stops this run in main, clears the strip at once, and nothing lands or is said', async () => {
    const before = state().project
    const done = press()
    await flush()
    const { id } = run()
    state().stopSplit()
    expect(state().splitting).toBeNull()
    await done
    expect(asks('cancelSplit')).toEqual([{ id }])
    main.say({ id, stage: 'split', progress: 0.9 })
    expect(state().splitting).toBeNull()
    expect(state().project).toBe(before)
    expect(notices()).toEqual([])
  })

  it('stops the fetch too, and no split follows it', async () => {
    open(project([clip()]), { splitModel: ABSENT })
    const done = press()
    state().stopSplit()
    await done
    expect(asks('cancelSplit')).toEqual([{ id: main.fetch!.id }])
    expect(asks('splitVocals')).toEqual([])
    expect(notices()).toEqual([])
  })

  it('a fetch that ended before the Stop reached main starts no split', async () => {
    open(project([clip()]), { splitModel: ABSENT })
    const done = press()
    main.fetch!.answer(PRESENT)
    state().stopSplit()
    await done
    expect(asks('splitVocals')).toEqual([])
    expect(state().splitting).toBeNull()
  })

  it('an answer that was on its way lands nothing, and the press after it is a run of its own', async () => {
    const done = press()
    await flush()
    const first = run()
    state().stopSplit()
    const again = press()
    await flush()
    expect(main.runs).toHaveLength(2)
    expect(run().id).not.toBe(first.id)
    // The stopped run's progress and answer, late.
    main.say({ id: first.id, stage: 'split', progress: 0.9 })
    first.answer({ id: first.id, vocals: half('vocals', 7), music: half('music', 7) })
    await flush()
    await done
    expect(state().splitting).toEqual({ stage: 'split', progress: null })
    expect(halves()).toEqual([])
    await answer(run(), 2)
    await again
    expect(state().project.assets.filter((a) => a.half).map((a) => a.path)).toEqual([half('vocals', 2).path, half('music', 2).path])
  })

  it('with nothing running it asks main nothing', () => {
    state().stopSplit()
    expect(main.asked).toEqual([])
  })
})

const elsewhere = (): Project => project([clip({ id: 'c', start: 0, duration: 90, inPoint: 0 })], { id: 'other', name: 'Other' })
const ROUTES: [string, () => void][] = [
  ['New', () => state().newProject()],
  ['Open', () => state().loadProject(elsewhere(), '/projects/other.forge', [])]
]

describe.each(ROUTES)('%s while it runs', (_route, replace) => {
  it('stops it: the new project shows no progress, and a late answer lands nothing and says nothing', async () => {
    const done = press()
    await flush()
    const first = run()
    main.say({ id: first.id, stage: 'split', progress: 0.3 })
    replace()
    const opened = state().project
    expect(asks('cancelSplit')).toEqual([{ id: first.id }])
    expect(state().splitting).toBeNull()
    first.answer({ id: first.id, vocals: half('vocals'), music: half('music') })
    main.say({ id: first.id, stage: 'split', progress: 0.9 })
    await done
    expect(state().project).toBe(opened)
    expect(state().splitting).toBeNull()
    expect(steps()).toBe(0)
    expect(state().dirty).toBe(false)
    expect(notices()).toEqual([])
  })

  it('stops the fetch', async () => {
    open(project([clip()]), { splitModel: ABSENT })
    const done = press()
    replace()
    await done
    expect(asks('cancelSplit')).toEqual([{ id: main.fetch!.id }])
    expect(asks('splitVocals')).toEqual([])
    expect(notices()).toEqual([])
  })

  it('and a landing that waited for a drag of the closed project is dropped with it', async () => {
    const done = press()
    await flush()
    state().begin()
    state().moveClip('c', 200)
    await answer()
    replace()
    const opened = state().project
    await done
    expect(state().project).toBe(opened)
    expect(steps()).toBe(0)
    expect(notices()).toEqual([])
  })
})

it('Open while it runs, then a split in the project now open: it runs and lands there', async () => {
  void press()
  await flush()
  state().loadProject(elsewhere(), '/projects/other.forge', [])
  await landed()
  expect(state().project.name).toBe('Other')
  expect(halves()).toHaveLength(2)
  expect(notices()).toEqual([SPLIT_LANDED])
})

describe('the clip changed meanwhile', () => {
  it('Undo while it runs takes back the edit before it, and the split still lands', async () => {
    state().moveClip('c', 200)
    const done = press()
    await flush()
    state().undo()
    expect(clipOf('c')!.start).toBe(60)
    expect(state().splitting).not.toBeNull()
    await answer()
    await done
    expect(halves().map((c) => c.start)).toEqual([60, 60])
    expect(steps()).toBe(1)
  })

  it.each<[string, () => void]>([
    ['moved', () => state().moveClip('c', 400)],
    ['trimmed', () => state().trimClipEnd('c', 300)],
    ['trimmed at its head', () => state().trimClipStart('c', 100)],
    ['sped up', () => state().setClipSpeed('c', 1.5)],
    ['turned down', () => state().setClipVolume('c', 0.5)]
  ])('%s: the lanes follow it as it is now', async (_what, change) => {
    const done = press()
    await flush()
    change()
    const now = clipOf('c')!
    await answer()
    await done
    for (const c of halves()) {
      expect(c).toMatchObject({ start: now.start, duration: now.duration, inPoint: now.inPoint, volume: now.volume })
      expect(c.speed).toBe(now.speed)
    }
    expect(halves()).toHaveLength(2)
    // The change, then the lanes: two steps.
    expect(steps()).toBe(2)
  })

  it('at another frame rate the lanes still stand where the clip does', async () => {
    const done = press()
    await flush()
    state().setFrameRate(60)
    const now = clipOf('c')!
    expect(now.start).toBe(120)
    await answer()
    await done
    for (const c of halves()) expect(c).toMatchObject({ start: 120, duration: now.duration, inPoint: now.inPoint })
  })

  it('gone: nothing lands, and it says to press again', async () => {
    const done = press()
    await flush()
    state().select('c')
    state().deleteSelection()
    const without = state().project
    await answer()
    await done
    expect(state().project).toBe(without)
    expect(steps()).toBe(1)
    expect(notices()).toEqual([SPLIT_CLIP_CHANGED])
  })

  it('muted: refused in the words of the item', async () => {
    const done = press()
    await flush()
    state().toggleClipMute('c')
    await answer()
    await done
    expect(halves()).toEqual([])
    expect(notices()).toEqual([SPLIT_MUTED])
  })
})

describe('missing halves made again (M21)', () => {
  it('the same press asks for the same stretch, then only the two files change: no lane, no clip, the selection left alone', async () => {
    await landed()
    const asked = asks('splitVocals')[0] as SplitRunRequest
    const p = state().project
    open({ ...p, assets: p.assets.map((a) => (a.half ? { ...a, offline: true } : a)) })
    state().select('c')
    const before = state().project
    await landed('c', 5)
    expect(asks('splitVocals')[1]).toEqual({ ...asked, id: expect.any(String) })
    const after = state().project
    expect(after.clips).toEqual(before.clips)
    expect(after.tracks).toEqual(before.tracks)
    expect(after.assets.filter((a) => a.offline)).toEqual([])
    expect(after.assets.filter((a) => a.half).map((a) => a.path)).toEqual([half('vocals', 5).path, half('music', 5).path])
    expect(state().selectedClipIds).toEqual(['c'])
    expect(notices()).toEqual([SPLIT_LANDED_AGAIN])
    expect(steps()).toBe(1)
  })
})

/* ------------------------------------------------------- the quiet original */

describe('an original the split made quiet (M23)', () => {
  it('stays quiet when its Level fader moves; the level is kept for later', async () => {
    await landed()
    state().setClipVolume('c', 0.5)
    expect(clipOf('c')).toMatchObject({ muted: true, volume: 0.5 })
  })

  it('and when Level moves a volume line drawn on it', async () => {
    open(project([clip({ keyframes: { volume: [{ frame: 0, value: 1 }, { frame: 60, value: 0.5 }] } })]))
    await landed()
    state().moveVolumeLine(clipOf('c')!, -0.1)
    expect(clipOf('c')!.muted).toBe(true)
    expect(clipOf('c')!.keyframes!.volume![0].value).toBeLessThan(1)
  })

  it('and once its halves are off the timeline, the fader unmutes it as ever', async () => {
    await landed()
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.filter((c) => c.id === 'c') } }))
    state().setClipVolume('c', 0.5)
    expect(clipOf('c')!.muted).toBeUndefined()
  })

  it('Unmute does as it was asked, and says the halves are playing this too', async () => {
    await landed()
    state().toggleClipMute('c')
    expect(clipOf('c')!.muted).toBeUndefined()
    expect(notices()).toEqual([SPLIT_LANDED, 'Vocals and Music are playing this sound too.'])
    // Muting again needs no word.
    state().toggleClipMute('c')
    expect(notices()).toHaveLength(2)
  })

  it('Restore its own sound says it on a video', async () => {
    open(project([clip({ assetId: 'film', trackId: 'v1' })]))
    await landed()
    expect(clipOf('c')!.audioDetached).toBe(true)
    state().reattachAudio('c')
    expect(clipOf('c')!.audioDetached).toBeUndefined()
    expect(notices().at(-1)).toBe('Vocals and Music are playing this sound too.')
  })

  it('a clip that was never split is unmuted without a word', () => {
    open(project([clip({ muted: true })]))
    state().toggleClipMute('c')
    expect(notices()).toEqual([])
  })
})

/* ------------------------------------------------------------ the timeline */

/** What the timeline's measuring gets: every box at the window's corner. */
const box = (): unknown => ({
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 400, right: 1000, bottom: 400 }),
  scrollLeft: 0, scrollTop: 0, clientWidth: 1000, offsetHeight: 400, clientHeight: 400, scrollWidth: 1000, style: {}
})
const timeline = (): Mounted => mountTree(createElement(Timeline), (el) => (el.type === 'canvas' ? null : box()))
const clipBox = (m: Mounted, id: string): El => {
  const found = m.all().filter((el) => String(el.props.className ?? '').startsWith('group/clip') && el.key === id)
  expect(found).toHaveLength(1)
  return found[0]
}
const titled = (m: Mounted, title: string): El[] => m.all().filter((el) => el.type !== 'svg' && el.props.title === title)
/** A pointer event as a handler is given it. */
const pointer = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  button: 0, buttons: 1, pointerId: 1, clientX: 100, clientY: 230, shiftKey: false, metaKey: false, ctrlKey: false,
  target: { setPointerCapture: () => undefined }, currentTarget: { setPointerCapture: () => undefined },
  preventDefault: () => undefined, stopPropagation: () => undefined,
  ...over
})

describe('the strip above the tracks', () => {
  const line = (m: Mounted): string | null => {
    const found = m.all().filter((el) => 'data-split-progress' in el.props)
    return found[0] ? wordsOf(found[0].props.children) : null
  }

  it('says which stage it is in and how far, with an X that stops it', async () => {
    const m = timeline()
    expect(line(m)).toBeNull()
    const done = press()
    m.render()
    expect(line(m)).toBe('Splitting vocals and music…')
    main.say({ id: run().id, stage: 'split', progress: 0.42 })
    m.render()
    expect(line(m)).toBe('Splitting vocals and music… 42%')
    useEditor.setState({ splitting: { stage: 'model', progress: 0.05 } })
    m.render()
    expect(line(m)).toBe('Getting the voice splitter… 5%')
    const [x] = titled(m, STOP_SPLIT)
    fire(m, x, 'onClick', at())
    await done
    expect(line(m)).toBeNull()
    expect(asks('cancelSplit')).toHaveLength(1)
    m.unmount()
  })

  it('left of Mark in, so its going moves neither mark', () => {
    void press()
    const m = timeline()
    const order = m.all().filter((el) => el.type === 'button').map((el) => el.props.title)
    expect(order.indexOf(STOP_SPLIT)).toBeGreaterThan(-1)
    expect(order.slice(order.indexOf(STOP_SPLIT) + 1, order.indexOf(STOP_SPLIT) + 3)).toEqual(['Mark in at the playhead (I)', 'Mark out at the playhead (O)'])
    m.unmount()
  })

  it('its second click lands on nothing that acts: the rest of the burst never reaches the page', () => {
    void press()
    const m = timeline()
    fire(m, titled(m, STOP_SPLIT)[0], 'onClick', at())
    const heard = vi.fn()
    for (const type of ['mousedown', 'click']) view.addEventListener(type, heard, true)
    for (const type of ['mousedown', 'click']) view.dispatchEvent(burst(type, 2))
    // onePress stops the event for the page below; a listener on the window itself still sees it, already cancelled.
    expect(heard.mock.calls.map(([e]) => (e as Event).defaultPrevented)).toEqual([true, true])
    m.unmount()
  })

  it('the timeline asks whether the splitter is here before any menu opens, once, and never fetches it', async () => {
    main.model = ABSENT
    open(project([clip()]), { splitModel: null })
    const m = timeline()
    // Drawn again before the answer, when nothing is known yet, and after it.
    m.render()
    m.render()
    await flush()
    m.render()
    expect(asks('splitModel')).toEqual([{}])
    expect(state().splitModel).toEqual(ABSENT)
    m.unmount()
  })

  it('and asks nobody while the AI helper cannot split', async () => {
    open(project([clip()]), { splitModel: null, helperStatus: null })
    const m = timeline()
    await flush()
    expect(main.asked).toEqual([])
    m.unmount()
  })

  it('Remove with the models’ box ticked forgets it, so it is asked again', async () => {
    view.forge.removeHelper = async () => undefined
    useEditor.setState({ helperUi: { busy: null, error: null, removing: { models: true } } })
    await state().confirmRemove()
    expect(state().splitModel).toBeNull()
  })
})

describe('the lanes and the quiet clip', () => {
  it('a lane’s name is cut to its column, with the whole of it in its title', async () => {
    await landed()
    const m = timeline()
    for (const name of ['Vocals', 'Music', 'V1']) {
      const [el] = titled(m, name)
      expect(wordsOf(el.props.children)).toBe(name)
      expect(String(el.props.className).split(' ')).toEqual(expect.arrayContaining(['truncate', 'shrink-0']))
    }
    m.unmount()
  })

  it('a clip whose own sound is off wears the mark, a faint waveform and no volume line; its halves none of it', async () => {
    await landed()
    const m = timeline()
    const lines = (): number => m.all().filter((el) => el.type === 'title').length
    const wave = (id: string): string => String(m.all().find((el) => el.props['data-waveform'] === id)!.props.className)
    expect(titled(m, OWN_SOUND_OFF)).toHaveLength(1)
    expect(wave('c')).toContain('opacity-40')
    expect(wave(vocalsClip().id)).not.toContain('opacity-40')
    // One line each for the Vocals and the Music.
    expect(lines()).toBe(2)
    state().toggleClipMute('c')
    m.render()
    expect(titled(m, OWN_SOUND_OFF)).toHaveLength(0)
    expect(wave('c')).not.toContain('opacity-40')
    expect(lines()).toBe(3)
    m.unmount()
  })

  it('a half made again is drawn with its waveform, though its file is at the path that could not be read', async () => {
    const read = vi.fn((path: string): Promise<unknown> => Promise.reject(new Error(`no such file: ${path}`)))
    view.forge.peaks = read
    const reads = (part: string): number => read.mock.calls.filter(([path]) => path === half(part, 8).path).length
    await landed('c', 8)
    const p = state().project
    open({ ...p, assets: p.assets.map((a) => (a.half ? { ...a, offline: true } : a)) })
    const m = timeline()
    await flush()
    m.render()
    expect([reads('vocals'), reads('music')]).toEqual([1, 1])
    await landed('c', 8)
    m.render()
    await flush()
    expect(state().project.assets.filter((a) => a.half).map((a) => a.path)).toEqual([half('vocals', 8).path, half('music', 8).path])
    expect([reads('vocals'), reads('music')]).toEqual([2, 2])
    m.unmount()
  })

  it('the lanes trimmed to the film end it there, for Play, End and the timecode, with the quiet original still drawn whole', async () => {
    open(project([clip({ start: 0, inPoint: 0, duration: 100 * FPS })]), { zoom: 1 })
    await landed()
    for (const c of halves()) state().trimClipEnd(c.id, 20 * FPS)
    state().setPlayhead(90 * FPS)
    expect(state().playhead).toBe(20 * FPS)
    const m = timeline()
    const widths = m.all().map((el) => (el.props.style as { width?: unknown } | undefined)?.width).filter((w): w is number => typeof w === 'number')
    // The lanes' own width holds the whole of the longest clip, and Fit (Shift+Z) shows every clip, as they did.
    expect(widths).toContain(100 * FPS + 400)
    vi.stubGlobal('HTMLElement', class {})
    view.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Z', shiftKey: true, metaKey: false, ctrlKey: false }))
    expect(state().zoom).toBe(zoomToFit(100 * FPS, 1000))
    m.unmount()
  })

  it('a picture whose sound was detached wears it; a photo and a silent file do not, whatever their flags', () => {
    open(project([
      clip({ id: 'p', assetId: 'film', trackId: 'v1', audioDetached: true }),
      clip({ id: 'q', assetId: 'photo', trackId: 'v1', start: 900, muted: true }),
      clip({ id: 'r', assetId: 'silent', trackId: 'v1', start: 1800, muted: true })
    ]))
    const m = timeline()
    expect(titled(m, OWN_SOUND_OFF)).toHaveLength(1)
    m.unmount()
  })
})

describe('the Director’s panel', () => {
  it('says the length of the song Direct will cut to: the Music of a split one, not the quiet original before it', async () => {
    const never = (): Promise<never> => new Promise(() => undefined)
    Object.assign(view.forge, { directorStatus: never, directorModels: never, directorSettings: never })
    open(project([clip({ start: 0, duration: 8 * FPS, inPoint: 0 })]))
    await landed()
    // The original cut shorter since: only the halves are heard.
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => (c.id === 'c' ? { ...c, duration: 5 * FPS } : c)) } }))
    const m = mountTree(createElement(Director))
    fire(m, m.all().find((el) => el.type === 'button' && wordsOf(el.props.children).startsWith('More'))!, 'onClick')
    expect(m.all().map((el) => el.props.placeholder)).toContain('8 s (from the music)')
    m.unmount()
  })
})

/* -------------------------------------------------------- the right button */

describe('a press for the menu starts nothing (M27)', () => {
  it('is any button but the first, and on a Mac the first with Ctrl', () => {
    expect(isMenuPress({ button: 0, ctrlKey: false }, 'MacIntel')).toBe(false)
    expect(isMenuPress({ button: 2, ctrlKey: false }, 'MacIntel')).toBe(true)
    expect(isMenuPress({ button: 2, ctrlKey: false }, 'Win32')).toBe(true)
    expect(isMenuPress({ button: 0, ctrlKey: true }, 'MacIntel')).toBe(true)
    expect(isMenuPress({ button: 0, ctrlKey: true }, 'Win32')).toBe(false)
  })

  /** The pressed pointer moved or let go: a held clip hears it on the window (drag.ts, followPointer). */
  const drag = (type: string, clientX: number, how: Record<string, unknown> = {}): void => {
    const { clientY, pointerId } = pointer() as { clientY: number; pointerId: number }
    view.dispatchEvent(Object.assign(new Event(type), { ...how, clientX, clientY, pointerId }))
  }

  const PRESSES: [string, Record<string, unknown>][] = [
    ['the right button', { button: 2, buttons: 2 }],
    ['Ctrl+click on a Mac', { ctrlKey: true }]
  ]
  it.each(PRESSES)('%s on a clip, 20 px of wobble and a release: it has not moved, nor its edges, no undo step, and no band is drawn', (_what, how) => {
    state().select('c')
    const m = timeline()
    const before = state().project
    const handles = m.all().filter((el) => /cursor-[we]-resize/.test(String(el.props.className ?? '')) && String(el.props.className).includes('absolute'))
    expect(handles.length).toBe(2)
    for (const el of [clipBox(m, 'c'), ...handles]) {
      fire(m, el, 'onPointerDown', pointer(how))
      // The lane underneath hears it too.
      const lane = m.all().filter((e) => typeof e.props.onPointerDown === 'function' && typeof e.props.onDrop === 'function')
      for (const l of lane) fire(m, l, 'onPointerDown', pointer(how))
      drag('pointermove', 120, how)
      drag('pointerup', 120, how)
    }
    expect(state().project).toBe(before)
    expect(steps()).toBe(0)
    expect(state().selectedClipIds).toEqual(['c'])
    expect(m.all().filter((el) => String(el.props.className ?? '').includes('fixed z-40'))).toEqual([])
    // No group left open: the next edit is a step of its own.
    expect(state().begin()).toBe(true)
    state().commit()
    m.unmount()
  })

  it('the right button opens the menu on the clip it pressed and selects it: Cut, Copy and Delete act on the selection', () => {
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    state().select('c')
    const m = timeline()
    const how = pointer({ button: 2, buttons: 2, currentTarget: { getBoundingClientRect: () => ({ left: 0 }) } })
    fire(m, clipBox(m, 'd'), 'onPointerDown', how)
    fire(m, clipBox(m, 'd'), 'onContextMenu', how)
    expect(state().selectedClipIds).toEqual(['d'])
    expect(itemIn(m)).not.toBeNull()
    m.unmount()
  })

  it('the first button still drags it, as one step', () => {
    const m = timeline()
    const zoom = state().zoom
    fire(m, clipBox(m, 'c'), 'onPointerDown', pointer())
    drag('pointermove', 100 + 200 * zoom)
    drag('pointerup', 100 + 200 * zoom)
    expect(clipOf('c')!.start).toBe(260)
    expect(steps()).toBe(1)
    m.unmount()
  })

  it('Ctrl+click on Windows still takes one more clip into the selection', () => {
    vi.stubGlobal('navigator', { platform: 'Win32' })
    open(project([clip(), clip({ id: 'd', start: 900 })]))
    state().select('c')
    const m = timeline()
    fire(m, clipBox(m, 'd'), 'onPointerDown', pointer({ ctrlKey: true }))
    expect(state().selectedClipIds).toEqual(['c', 'd'])
    m.unmount()
  })

  it.each(PRESSES)('%s on the volume line adds no point, and on a point moves none; both go on to the clip', (_what, how) => {
    const line = [{ frame: 100, value: 0.5, ease: 'linear' as const }]
    open(project([clip({ keyframes: { volume: line } })]))
    const m = mountTree(createElement(VolumeEnvelope, { clip: clipOf('c')!, zoom: 1, height: 50 }), () => box())
    const stopped = vi.fn()
    const path = m.all().find((el) => el.type === 'path' && typeof el.props.onPointerDown === 'function')!
    const dot = m.all().find((el) => el.type === 'span')!
    for (const el of [path, dot]) {
      fire(m, el, 'onPointerDown', pointer({ ...how, stopPropagation: stopped }))
      view.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 300, clientY: 10 }))
      view.dispatchEvent(new Event('pointerup'))
    }
    expect(clipOf('c')!.keyframes!.volume).toEqual(line)
    expect(steps()).toBe(0)
    expect(stopped).not.toHaveBeenCalled()
    // The first button adds one, so the line really was pressed.
    fire(m, path, 'onPointerDown', pointer({ clientX: 250 }))
    expect(clipOf('c')!.keyframes!.volume).toHaveLength(2)
    m.unmount()
  })

  it.each(PRESSES)('%s on a fade grip pulls no fade', (_what, how) => {
    const m = mountTree(createElement(FadeHandles, { clip: clipOf('c')!, zoom: 1, height: 50, selected: true }), () => box())
    const [grip] = m.all().filter((el) => el.type === 'span')
    fire(m, grip, 'onPointerDown', pointer(how))
    view.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 60 }))
    view.dispatchEvent(new Event('pointerup'))
    expect(clipOf('c')!.fadeIn).toBeUndefined()
    fire(m, grip, 'onPointerDown', pointer())
    view.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 60 }))
    view.dispatchEvent(new Event('pointerup'))
    expect(clipOf('c')!.fadeIn).toBe(60)
    m.unmount()
  })
})

/* ---------------------------------------------------------- a double-click */

function burst(type: string, detail: number, where: Record<string, number> = { clientX: 40, clientY: 50 }): Event {
  return Object.assign(new Event(type, { cancelable: true }), { detail, ...where })
}

describe('a double-click on the item is one press', () => {
  /** What the page under the closed menu hears of an event. */
  const heard = (e: Event): boolean => {
    let got = false
    const listen = (): void => void (got = true)
    view.addEventListener(e.type, listen)
    view.dispatchEvent(e)
    view.removeEventListener(e.type, listen)
    return got
  }
  const pressed = (): void => {
    const m = menu()
    fire(m, itemIn(m)!, 'onClick', at())
    m.unmount()
  }

  it('its second press is dropped on the way down, where a volume line or another clip would take it, and so are its click and its dblclick', () => {
    pressed()
    expect(heard(burst('pointerdown', 0, { clientX: 41, clientY: 50 }))).toBe(false)
    expect(heard(burst('click', 2))).toBe(false)
    expect(heard(burst('dblclick', 2))).toBe(false)
    expect(main.runs).toHaveLength(1)
    // Only that one: the press after it is heard.
    expect(heard(burst('pointerdown', 0))).toBe(true)
  })

  it('a press somewhere else is heard at once', () => {
    pressed()
    expect(heard(burst('pointerdown', 0, { clientX: 300, clientY: 50 }))).toBe(true)
    expect(heard(burst('click', 1))).toBe(true)
  })

  it('and one in the same place, later than a double-click, is heard too', () => {
    pressed()
    vi.advanceTimersByTime(SECOND_PRESS_MS + 1)
    expect(heard(burst('pointerdown', 0))).toBe(true)
  })
})
