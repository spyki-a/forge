import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { CUTS_LEFT_BEHIND, CUT_NOT_HERE, FILM_CUTTING_FAILED, MAKE_THEM_AGAIN, MOST_PICTURES, PRINTS_LEFT, madeWithNoPress, type PrintRequest, type PrintedPicture } from '@shared/cutoutCalls'
import { FIRST_LOOK, FILMS_UNASKED_SECONDS, filmsToMake } from '@shared/edit/print'
import { offlineAssets } from '@shared/project/relink'
import { DEFAULT_COLOR, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The moving prints of a project that opens where they are not, made by the
 * window one after the other (printing.ts makeFilmsAgain). The store is the
 * real one; main is played here, answering as src/main/cutouts.ts does.
 */
vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))
const { useEditor } = await import('../../src/renderer/src/store')
const { CutOutsBar } = await import('../../src/renderer/src/components/CutOuts')
const { ExportStrip } = await import('../../src/renderer/src/components/ExportStrip')
const { Notices } = await import('../../src/renderer/src/components/Notices')
const { makeProjectRoutes } = await import('../../src/renderer/src/projectRoutes')
vi.setConfig({ testTimeout: 5_000 })

const state = useEditor.getState
const notices = (): string[] => state().notices.map((n) => n.text)
const flush = async (): Promise<void> => {
  for (let i = 0; i < 60; i++) await Promise.resolve()
}

const talk: MediaAsset = { id: 'talk', path: '/Users/x/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 9000, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 5 }
const film = (id: string, seconds = 3, more: Partial<MediaAsset> = {}): MediaAsset => ({
  ...talk, id, path: `/Users/other/prints/${id.padStart(16, '0')}-1274.mp4`, matte: `/Users/other/prints/${id.padStart(16, '0')}-1274.matte.mp4`, name: 'talk.mp4 (printed dots)', durationFrames: seconds * 30, width: 810, height: 1200, hasAudio: false, library: true, offline: true,
  cutout: { of: 'talk', film: { fps: 30, runs: [{ at: 2, frames: seconds * 30 }] }, cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: FIRST_LOOK }, ...more
})
const clip = (id: string, assetId = id): Clip => ({ id, assetId, trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR })
const projectOf = (films: MediaAsset[], clips = films.map((a) => clip(a.id)), of = talk): Project => ({ ...emptyProject('films'), settings: { width: 1080, height: 1920, fps: 30, sampleRate: 48000 }, assets: [of, ...films], clips })
const the = (id: string): MediaAsset => state().project.assets.find((a) => a.id === id)!

let main: { prints: PrintRequest[]; cancelled: string[]; answer: (request: PrintRequest) => Promise<PrintedPicture>; finder: { present: boolean; bytes: number } | null; found: Record<string, string> }
const made = (request: PrintRequest, uncut = false): PrintedPicture => {
  const name = `/Users/x/prints/${String(main.prints.length).padStart(16, 'a')}-1274`
  const { width, height } = request.prints[0].as!
  return { path: `${name}${uncut ? '.uncut' : ''}.mp4`, width, height, size: 9, frames: 90, ...(uncut ? {} : { matte: `${name}.matte.mp4` }) }
}

beforeEach(() => {
  main = { prints: [], cancelled: [], answer: async (request) => made(request), finder: { present: true, bytes: 249_537 }, found: {} }
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    forge: {
      printCutouts: async (request: PrintRequest) => {
        main.prints.push(request)
        return [await main.answer(request)]
      },
      cancelCutouts: async ({ id }: { id: string }) => void main.cancelled.push(id),
      onCutoutProgress: () => () => undefined,
      peopleModel: async ({ download }: { download?: boolean }) => {
        if (!main.finder) throw new Error('no helper')
        if (download) main.finder.present = true
        return main.finder
      },
      onPeopleModelProgress: () => () => undefined,
      relinkAssets: async () => main.found,
      cancelSplit: async () => undefined
    }
  }))
  // Raised by every project that opens, and never set back.
  useEditor.setState({ ...useEditor.getInitialState(), projectGeneration: state().projectGeneration })
})
afterEach(() => {
  state().stopPrinting()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const load = async (project: Project): Promise<void> => {
  state().loadProject(project, '/Users/x/edit.forge', [])
  await flush()
}

describe('a project that opens where its moving prints are not', () => {
  it('has them made one by one, as they were, each landing by itself: no undo step, nothing to save', async () => {
    await load(projectOf([film('a'), film('b'), film('unused')], [clip('a'), clip('b')]))
    expect(main.prints.map((p) => [p.row, p.prints.length])).toEqual([[{ at: 1, of: 2 }, 1], [{ at: 2, of: 2 }, 1]])
    expect(main.prints[0].prints[0]).toMatchObject({ picture: talk.path, film: film('a').cutout!.film, cut: 'subject', look: FIRST_LOOK, as: { width: 810, height: 1200, cell: 12.74 } })
    // Its line at the foot, with a Stop, is asked for by the name it goes by, and goes at the end.
    expect([...new Set(main.prints.map((p) => madeWithNoPress(p.id)))]).toEqual([true])
    expect(main.cancelled).toEqual([main.prints[0].id])
    expect(the('a')).toMatchObject({ path: expect.stringMatching(/^\/Users\/x\/prints\//), matte: expect.stringMatching(/\.matte\.mp4$/) })
    expect([the('a').offline, the('b').offline, the('unused').offline]).toEqual([undefined, undefined, true])
    expect(offlineAssets(state().project)).toEqual([])
    expect([state().past.length, state().dirty, state().filmsAgain, notices()]).toEqual([0, false, null, []])
  })

  it('makes two minutes of film unasked, from the first on, and the rest at a press', async () => {
    // 130 seconds: the fifth would go over it, and a short one after it does not jump the queue.
    const films = [film('a', 30), film('b', 30), film('c', 30), film('d', 25), film('e', 14), film('f', 1)]
    await load(projectOf(films))
    expect(FILMS_UNASKED_SECONDS).toBe(120)
    expect(main.prints).toHaveLength(4)
    expect(filmsToMake(state().project).map((a) => a.id)).toEqual(['e', 'f'])
    // An Undo, or anything else that looks again, does not begin another two minutes.
    await state().makeFilmsAgain(false)
    expect(main.prints).toHaveLength(4)
    await state().makeCutOutsAgain()
    expect(main.prints).toHaveLength(6)
    expect(offlineAssets(state().project)).toEqual([])
    expect(state().past).toHaveLength(0)
  })

  it('and no more of them than one press may ask for', async () => {
    const many = Array.from({ length: MOST_PICTURES + 5 }, (_, i) => film(`f${i}`, 0.1))
    state().loadProject(projectOf(many), '/x.forge', [])
    for (let i = 0; i < 100; i++) await flush()
    expect(main.prints).toHaveLength(MOST_PICTURES)
    expect(main.prints.at(-1)!.row).toEqual({ at: MOST_PICTURES, of: MOST_PICTURES })
  })

  it('what is said on opening leaves out what is being made', async () => {
    const said: string[] = []
    const open = (project: Project): Promise<unknown> =>
      makeProjectRoutes({
        current: () => ({ dirty: false, recording: false, projectId: null }), openProject: async () => ({ project, path: '/x.forge', decisions: [] }), load: () => undefined, rememberRecent: () => undefined, notify: (text: string) => said.push(text)
      } as unknown as Parameters<typeof makeProjectRoutes>[0]).openFromFile()
    await open(projectOf([film('a'), film('b', 30)]))
    expect(said).toEqual([])
    await open(projectOf([film('a', 100), film('b', 30)]))
    expect(said).toEqual([PRINTS_LEFT])
    // One that stands whole is here, and stays so until somebody presses.
    await open(projectOf([film('a', 3, { offline: undefined, matte: undefined, path: '/Users/x/prints/0123456789abcdef-1274.uncut.mp4' })]))
    expect(said).toEqual([PRINTS_LEFT, CUTS_LEFT_BEHIND])
  })

  it('Stop ends all of it, is not begun again behind their back, and a press goes on where it was', async () => {
    let stop = (): void => undefined
    main.answer = (request) => (request.row!.at === 1 ? Promise.resolve(made(request)) : new Promise((_, reject) => (stop = () => reject(new Error('Cancelled')))))
    await load(projectOf([film('a'), film('b'), film('c')]))
    expect(state().filmsAgain).toEqual({ queue: ['a', 'b', 'c'], at: 2 })
    stop()
    await flush()
    expect([main.prints.length, state().filmsAgain, notices()]).toEqual([2, null, [PRINTS_LEFT]])
    await state().makeFilmsAgain(false)
    expect(main.prints).toHaveLength(2)
    main.answer = async (request) => made(request)
    await state().makeFilmsAgain(true)
    expect(main.prints.slice(2).map((p) => p.row)).toEqual([{ at: 1, of: 2 }, { at: 2, of: 2 }])
    expect(offlineAssets(state().project)).toEqual([])
  })

  it('one that fails is said, and does not keep the others from being made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    main.answer = async (request) => {
      if (request.row!.at === 1) throw new Error(`Error invoking remote method: Error: ${FILM_CUTTING_FAILED}`)
      return made(request)
    }
    await load(projectOf([film('a'), film('b')]))
    expect([the('a').offline, the('b').offline]).toEqual([true, undefined])
    expect(notices()).toHaveLength(1)
  })

  it('nothing lands in a project opened meanwhile, and what is still running is stopped', async () => {
    let go = (): void => undefined
    main.answer = (request) => new Promise((done) => (go = () => done(made(request))))
    await load(projectOf([film('a'), film('b')]))
    const { id } = main.prints[0]
    main.answer = async (request) => made(request)
    await load(projectOf([film('a')], undefined, { ...talk, offline: true }))
    expect(main.cancelled).toContain(id)
    go()
    await flush()
    expect(the('a').offline).toBe(true)
    expect(main.prints).toHaveLength(1)
  })

  it('an Undo to a moment before one was made has it all the same, with nothing printed twice', async () => {
    let go = (): void => undefined
    main.answer = (request) => new Promise((done) => (go = () => done(made(request))))
    await load(projectOf([film('a')]))
    state().update((p) => ({ ...p, name: 'edited' }))
    go()
    await flush()
    const { path } = the('a')
    state().undo()
    await flush()
    expect([the('a').path, the('a').offline, main.prints.length]).toEqual([path, undefined, 1])
  })

  it('a video that is found again brings its prints, and one placed from Upload is made there', async () => {
    await load(projectOf([film('a'), film('unused')], [clip('a')], { ...talk, offline: true, path: '/Users/other/talk.mp4' }))
    expect(main.prints).toEqual([])
    main.found = { talk: '/Volumes/new/talk.mp4' }
    await state().relinkMedia()
    await flush()
    expect(main.prints.map((p) => p.prints[0].picture)).toEqual(['/Volumes/new/talk.mp4'])
    expect(the('a').offline).toBeUndefined()
    state().addAssetToTimeline('unused')
    await flush()
    expect(main.prints).toHaveLength(2)
    expect(the('unused').offline).toBeUndefined()
  })
})

describe('Export while they are printed again', () => {
  const press = async (): Promise<void> => {
    const strip = mountTree(createElement(ExportStrip))
    fire(strip, strip.all().find((el) => el.type === 'button' && wordsOf(el).trim() === 'Export')!, 'onClick')
    await flush()
    strip.unmount()
  }
  /** The messages at the window's foot as they are read now. */
  const foot = (m: Mounted): string[] => {
    m.render()
    m.render()
    return m.all().filter((el) => el.type === 'span').map((el) => wordsOf(el))
  }
  const printing = (at: number, of: number): string => `The pictures of this project are still being printed, ${at} of ${of}. Export when they are there.`

  it('says that they are being printed and how far, and no more once they are there', async () => {
    const go: (() => void)[] = []
    main.answer = (request) => new Promise((done) => void go.push(() => done(made(request))))
    await load(projectOf([film('a'), film('b')]))
    await press()
    const m = mountTree(createElement(Notices))
    expect(foot(m)).toEqual([printing(1, 2)])
    go[0]()
    await flush()
    expect(foot(m)).toEqual([printing(2, 2)])
    go[1]()
    await flush()
    expect([foot(m), notices()]).toEqual([[], []])
    m.unmount()
  })

  it('names what is really missing and nothing that is on its way, and says so only for as long as it is, never in another project', async () => {
    main.answer = () => new Promise(() => undefined)
    const gone: MediaAsset = { ...talk, id: 'gone', name: 'garden.mp4', offline: true }
    await load(projectOf([film('a'), film('b')], [clip('a'), clip('b'), clip('c', 'gone')]))
    useEditor.setState({ project: { ...state().project, assets: [...state().project.assets, gone] } })
    await press()
    const m = mountTree(createElement(Notices))
    expect(foot(m)).toEqual(['Cannot export — 1 file is missing: garden.mp4. Use Relink in Upload.'])
    useEditor.setState({ project: { ...state().project, assets: state().project.assets.map((a) => (a.id === 'gone' ? { ...a, offline: undefined } : a)) } })
    expect([foot(m), notices()]).toEqual([[], []])

    useEditor.setState({ project: { ...state().project, assets: state().project.assets.map((a) => (a.id === 'gone' ? { ...a, offline: true } : a)) } })
    await press()
    expect(foot(m)).toHaveLength(1)
    await load(projectOf([gone], [clip('c', 'gone')]))
    expect([foot(m), notices()]).toEqual([[], []])
    m.unmount()
  })

  it('stopped, they are missing, and the press that makes them again takes the refusal back', async () => {
    main.answer = () => new Promise(() => undefined)
    await load(projectOf([film('a'), film('b')]))
    state().stopFilmsAgain()
    await press()
    const m = mountTree(createElement(Notices))
    expect(foot(m)).toEqual([`Cannot export — 2 files are missing: talk.mp4 (printed dots), talk.mp4 (printed dots). Press ${MAKE_THEM_AGAIN} in Upload.`])
    void state().makeCutOutsAgain()
    await flush()
    expect(foot(m)).toEqual([])
    await press()
    expect(foot(m)).toEqual([printing(1, 2)])
    m.unmount()
  })
})

describe('with no person finder', () => {
  const bar = (): { m: Mounted; words: string } => {
    const m = mountTree(createElement(CutOutsBar))
    return { m, words: m.all().filter((el) => ['p', 'span'].includes(el.type as string)).map((el) => wordsOf(el)).join(' | ') }
  }
  const button = (m: Mounted, name: string): void => {
    const found = m.all().filter((el) => el.type === 'button' && wordsOf(el.props.children) === name)
    expect(found, name).toHaveLength(1)
    fire(m, found[0], 'onClick', { detail: 1 })
  }
  it('they are printed whole for now; Upload says so, gets the finder, and cuts them out', async () => {
    main.finder = { present: false, bytes: 249_537 }
    main.answer = async (request) => made(request, !main.finder!.present)
    await load(projectOf([film('a')]))
    expect([the('a').offline, the('a').matte]).toEqual([undefined, undefined])
    expect(notices()).toEqual([CUTS_LEFT_BEHIND])
    expect(bar().words).toContain(CUT_NOT_HERE)
    const { m } = bar()
    await flush()
    m.render()
    button(m, 'Get the person finder · 0.2 MB')
    await flush()
    expect(main.prints).toHaveLength(2)
    expect(the('a').matte).toMatch(/\.matte\.mp4$/)
    expect(bar().words).toBe('')
    // It is cut out from now on: that is to be saved.
    expect(state().dirty).toBe(true)
  })

  it('while they are made again the bar says how many are left, and its Stop stops them', async () => {
    main.answer = () => new Promise(() => undefined)
    await load(projectOf([film('a'), film('b')]))
    expect(bar().words).toContain('Making them again… 2 left')
    button(bar().m, 'Stop')
    expect([state().filmsAgain, main.cancelled]).toEqual([null, [main.prints[0].id]])
    expect(bar().m.all().some((el) => el.type === 'button' && wordsOf(el.props.children) === MAKE_THEM_AGAIN)).toBe(true)
  })
})
