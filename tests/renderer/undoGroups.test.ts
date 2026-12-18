import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEXT, emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { DEFAULT_PAPER } from '@shared/render/paper'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { GRAPHIC_TRIM_REBAKE_MS, inOneStep, useEditor } from '../../src/renderer/src/store'
import { paperDuration } from '../../src/renderer/src/paperCanvas'

/*
 * Undo's history core (docs/POLISH.md, Round 3, items 1 to 4), through the
 * real store with a fake bridge:
 *
 * - A run (`inOneStep`) is one undo step however many writes it takes, and
 *   never holds anything open: another key, an unrelated edit or an undo ends
 *   it, and at a full history it evicts no more than its own one step.
 * - begin()/commit() groups: a second begin() changes nothing, only the
 *   opener commits, Cmd+Z in the middle of a held drag leaves the rest of the
 *   drag one more step, and a download that lands mid-drag waits for it.
 * - Background results (a redraw at a new canvas, a depth bake) land with no
 *   undo step, keep Redo, never split a run, and only if they still apply.
 * - One photo is one step; Pages and the clip's length are one step.
 */

const bakes = vi.hoisted(() => ({
  text: null as null | (() => Promise<string>),
  /** The frames a Card ring, a clippings run or a moment bakes to; null (nothing drawn) unless a case sets it. */
  sequence: null as null | { pattern: string; frames: number },
  /** A wait the Card ring's bake makes first, when a case sets one. */
  ringWait: null as null | (() => Promise<unknown>)
}))

vi.mock('../../src/renderer/src/textCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/textCanvas')>()
  return {
    ...real,
    bakeText: (...args: Parameters<typeof real.bakeText>) => (bakes.text ? bakes.text() : Promise.resolve('/drawn/text.png')),
    bakeTextSequence: async () => null
  }
})

// The clippings', the Card ring's and a moment's frames are drawn on a canvas, which node has not: `bakes.sequence` stands in.
vi.mock('../../src/renderer/src/paperCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/paperCanvas')>()
  return { ...real, bakePaperSequence: async () => bakes.sequence }
})

vi.mock('../../src/renderer/src/carouselCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/carouselCanvas')>()
  return {
    ...real,
    bakeCarouselSequence: async () => {
      if (bakes.ringWait) await bakes.ringWait()
      return bakes.sequence
    }
  }
})

vi.mock('../../src/renderer/src/momentCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/momentCanvas')>()
  return { ...real, bakeMomentSequence: async () => bakes.sequence }
})

vi.mock('@shared/render/momentTextures', async (importOriginal) => {
  const real = await importOriginal<typeof import('@shared/render/momentTextures')>()
  return { ...real, momentTextures: (...args: Parameters<typeof real.momentTextures>) => (bakes.sequence ? ({} as ReturnType<typeof real.momentTextures>) : real.momentTextures(...args)) }
})

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})

const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 30, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}

/** A drawn card's asset: canvas-sized, as the store makes them. */
const drawnAsset = (id: string): MediaAsset => ({
  id, path: `/drawn/${id}.png`, name: id, kind: 'image', durationFrames: 300, width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 0
})

const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

function fakeBeats(durationMs: number): Record<string, unknown> {
  const step = 500
  const beats = Array.from({ length: Math.floor(durationMs / step) }, (_, i) => i * step)
  return {
    bpm: 120,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    tiers: beats.map((_, i) => (i % 16 >= 12 ? 3 : 2)),
    drops: [{ ms: Math.round(durationMs * 0.5), score: 0.9 }],
    buildups: [],
    sections: [0, Math.round(durationMs * 0.5)],
    durationMs,
    onsets: beats,
    windowStartMs: 0
  }
}

/** A wait the test ends by hand: `reached` once the store is in it. */
function gate<T>(): { wait: () => Promise<T>; open: (value: T) => void; reached: () => boolean } {
  let open!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    open = resolve
  })
  let reached = false
  return {
    wait: () => {
      reached = true
      return promise
    },
    open,
    reached: () => reached
  }
}

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
async function until(what: string, reached: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (reached()) return
    await tick()
  }
  throw new Error(`the store never reached ${what}`)
}

const state = useEditor.getState
/** The store's own actions, put back before every case: a case that stubs one must not hand its stub to the next. */
const real = useEditor.getState()
const forge = (): Record<string, unknown> => (window as unknown as { forge: Record<string, unknown> }).forge
const clipNow = (id: string): Clip => state().project.clips.find((c) => c.id === id)!

/** A write of one clip's volume: an ordinary edit, as a slider's move is. */
const volume = (id: string, value: number) => (): void =>
  state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, volume: value } : c)) }))

/** A move of one clip: a drag's write. */
const moveTo = (id: string, start: number): void =>
  state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, start } : c)) }))

beforeEach(() => {
  bakes.text = null
  bakes.sequence = null
  bakes.ringWait = null
  useEditor.setState({
    setText: real.setText,
    bakeParallax: real.bakeParallax,
    rebakeCarousel: real.rebakeCarousel,
    rebakeGraphic: real.rebakeGraphic,
    rebakePaper: real.rebakePaper
  })
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) =>
        fakeBeats((range?.endMs ?? 30_000) - (range?.startMs ?? 0)),
      clearTitleFrames: async () => undefined
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [photo('a'), photo('b'), SONG],
      clips: [clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v1', 150, 150), clip('clip-song', 'song', 'a1', 0, 30 * 30)]
    },
    projectPath: null,
    dirty: false,
    selectedClipId: null,
    selectedClipIds: [],
    playhead: 0,
    past: [],
    future: [],
    notices: [],
    pendingIngests: {},
    reelBuilding: false,
    reelCancelled: false,
    onePhotoCaption: '',
    aspect: '16:9'
  })
})

afterEach(() => vi.unstubAllGlobals())

/* ------------------------------------------------------------------ runs */

describe('a run (inOneStep): one undo step, never held open', () => {
  it('a run of writes under one key is one step, and one undo takes all of it back', () => {
    const before = state().project
    const key = {}
    for (const v of [0.9, 0.8, 0.7, 0.6]) inOneStep(key, volume('clip-a', v))
    expect(state().past).toHaveLength(1)
    expect(clipNow('clip-a').volume).toBe(0.6)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('two writes in one run’s call are one step too', () => {
    inOneStep({}, () => {
      volume('clip-a', 0.5)()
      volume('clip-b', 0.5)()
    })
    expect(state().past).toHaveLength(1)
  })

  it('another key starts a new step', () => {
    const one = {}
    const two = {}
    inOneStep(one, volume('clip-a', 0.9))
    inOneStep(one, volume('clip-a', 0.8))
    inOneStep(two, volume('clip-a', 0.7))
    inOneStep(two, volume('clip-a', 0.6))
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(clipNow('clip-a').volume).toBe(0.8)
  })

  it('an unrelated edit between two writes ends the run: it keeps its own step, and the run’s next write starts another', () => {
    const key = {}
    inOneStep(key, volume('clip-a', 0.9))
    moveTo('clip-b', 200)
    inOneStep(key, volume('clip-a', 0.8))
    expect(state().past).toHaveLength(3)
    state().undo()
    expect(clipNow('clip-a').volume).toBe(0.9)
    expect(clipNow('clip-b').start, 'the move was not swallowed by the run').toBe(200)
  })

  it('an undo inside a run ends it: the next write is a new step, and Redo is then cleared as any edit clears it', () => {
    const before = state().project
    const key = {}
    inOneStep(key, volume('clip-a', 0.9))
    inOneStep(key, volume('clip-a', 0.8))
    state().undo()
    expect(state().project).toBe(before)
    inOneStep(key, volume('clip-a', 0.5))
    expect(state().past, 'the write after the undo pushed a step of its own').toHaveLength(1)
    expect(state().past[0]).toBe(before)
    expect(state().future).toEqual([])
  })

  it('a history written from outside the store (a harness putting it back) ends a run', () => {
    const key = {}
    inOneStep(key, volume('clip-a', 0.9))
    useEditor.setState({ past: [] })
    inOneStep(key, volume('clip-a', 0.8))
    expect(state().past).toHaveLength(1)
  })

  it('at a full history a run evicts no more than its one step', () => {
    const seeded = Array.from({ length: 99 }, () => ({ ...state().project }))
    useEditor.setState({ past: seeded })
    const key = {}
    for (let i = 0; i < 20; i++) inOneStep(key, volume('clip-a', 0.5 + i / 100))
    // 99 + the run's one step: the limit is reached and nothing is evicted.
    expect(state().past).toHaveLength(100)
    expect(state().past[0], 'the oldest step is still there').toBe(seeded[0])

    // At 100 already: the run's one step evicts exactly one.
    const full = Array.from({ length: 100 }, () => ({ ...state().project }))
    useEditor.setState({ past: full })
    const again = {}
    for (let i = 0; i < 20; i++) inOneStep(again, volume('clip-a', 0.2 + i / 100))
    expect(state().past).toHaveLength(100)
    expect(state().past[0]).toBe(full[1])
  })

  it('typing a caption at a full history: twenty letters cost one step, and the oldest step is still there', () => {
    const text: Clip = { ...clip('t1', 'text-asset', 'v2', 0, 90), text: { ...DEFAULT_TEXT, content: '', version: 1 } }
    useEditor.setState({ project: { ...state().project, assets: [...state().project.assets, drawnAsset('text-asset')], clips: [...state().project.clips, text] } })
    const seeded = Array.from({ length: 99 }, () => ({ ...state().project }))
    useEditor.setState({ past: seeded })
    let typed = ''
    for (const letter of 'twenty letters typed') {
      typed += letter
      void state().setText('t1', { content: typed })
    }
    expect(clipNow('t1').text?.content).toBe('twenty letters typed')
    expect(state().past).toHaveLength(100)
    expect(state().past[0]).toBe(seeded[0])
  })

  it('a caption burst is still ended by an unrelated edit between two keystrokes', () => {
    const text: Clip = { ...clip('t2', 'text-asset', 'v2', 0, 90), text: { ...DEFAULT_TEXT, content: '', version: 1 } }
    useEditor.setState({ project: { ...state().project, assets: [...state().project.assets, drawnAsset('text-asset')], clips: [...state().project.clips, text] } })
    void state().setText('t2', { content: 'a' })
    void state().setText('t2', { content: 'ab' })
    moveTo('clip-b', 210)
    void state().setText('t2', { content: 'abc' })
    expect(state().past).toHaveLength(3)
  })
})

/* ---------------------------------------------------------------- groups */

describe('begin()/commit(): one group, its opener’s', () => {
  it('a begin() inside an open group changes nothing and says so; the outer group is one step back to where it began', () => {
    const before = state().project
    expect(state().begin()).toBe(true)
    moveTo('clip-a', 10)
    expect(state().begin(), 'a group is already open').toBe(false)
    moveTo('clip-a', 20)
    state().commit()
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project, 'the state at the FIRST begin, not the second').toBe(before)
  })

  it('placeAssetRange inside an open group joins it and does not close it', () => {
    const talk: MediaAsset = { ...photo('t'), id: 'talk', kind: 'video', durationFrames: 300, fps: 30 }
    useEditor.setState({ project: { ...state().project, assets: [...state().project.assets, talk] } })
    const before = state().project
    expect(state().begin()).toBe(true)
    moveTo('clip-a', 10)
    expect(state().placeAssetRange('talk', 1000, 3000)).not.toBeNull()
    moveTo('clip-a', 30)
    state().commit()
    expect(state().past, 'the outer group is one step, still open after the range was placed').toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('Cmd+Z in the middle of a held drag: the drag so far is undone, the rest of the drag is ONE more step, and Redo works', () => {
    moveTo('clip-b', 160)
    const beforeDrag = state().project
    expect(state().past).toHaveLength(1)
    expect(state().begin()).toBe(true)
    moveTo('clip-a', 10)
    moveTo('clip-a', 20)
    state().undo()
    expect(state().project, 'the drag so far is taken back, not the step before it').toBe(beforeDrag)
    state().redo()
    expect(clipNow('clip-a').start, 'Redo brings the drag so far back').toBe(20)
    state().undo()
    expect(state().project).toBe(beforeDrag)
    // Three more moves of the still-held drag, then the release.
    moveTo('clip-a', 30)
    moveTo('clip-a', 40)
    moveTo('clip-a', 50)
    state().commit()
    expect(state().past, 'past grew by one: the move before, and the rest of the drag').toHaveLength(2)
    state().undo()
    expect(state().project).toBe(beforeDrag)
    state().redo()
    expect(clipNow('clip-a').start).toBe(50)
  })

  it('a download that lands while a drag is held waits for the release and is an undo step of its own', async () => {
    const talk: MediaAsset = { ...photo('dl'), id: 'dl', path: '/downloads/dl.mp4', kind: 'video', durationFrames: 300, fps: 30, hasAudio: true }
    forge().collectIngest = async () => ({
      path: talk.path, asset: talk, cached: false, approximateRange: false, requestedRange: null, stems: null
    })
    const before = state().project
    expect(state().begin()).toBe(true)
    moveTo('clip-a', 40)
    const landing = state().collectIngest('job-1')
    await tick()
    await tick()
    expect(state().project.assets.some((a) => a.id === 'dl'), 'nothing landed while the drag is held').toBe(false)
    state().commit()
    await landing
    expect(state().project.assets.some((a) => a.id === 'dl')).toBe(true)
    expect(clipNow('clip-a').start).toBe(40)
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(state().project.assets.some((a) => a.id === 'dl')).toBe(false)
    expect(clipNow('clip-a').start, 'the drag is the step before').toBe(40)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('a download waiting on a drag when another file is opened (loadProject) is told at once and lands nothing there', async () => {
    const talk: MediaAsset = { ...photo('dl'), id: 'dl', path: '/downloads/dl.mp4', kind: 'video', durationFrames: 300, fps: 30, hasAudio: true }
    forge().collectIngest = async () => ({
      path: talk.path, asset: talk, cached: false, approximateRange: false, requestedRange: null, stems: null
    })
    useEditor.setState({ pendingIngests: { 'job-3': { projectPath: null, projectId: state().project.id ?? null } } })
    state().begin()
    moveTo('clip-a', 40)
    let settled = false
    const landing = state().collectIngest('job-3').then(() => {
      settled = true
    })
    await tick()
    await tick()
    state().loadProject({ ...structuredClone(state().project), id: 'another-project' }, '/projects/other.forge', [])
    const opened = state().project
    await tick()
    await tick()
    expect(settled, 'told at once, not on some later commit').toBe(true)
    await landing
    expect(state().project).toBe(opened)
    expect(state().notices.map((n) => n.text).some((t) => t.startsWith('That download finished under a different project'))).toBe(true)
  })

  it('a download waiting on a drag in a project that is then replaced does not land in the one opened', async () => {
    const talk: MediaAsset = { ...photo('dl'), id: 'dl', path: '/downloads/dl.mp4', kind: 'video', durationFrames: 300, fps: 30, hasAudio: true }
    forge().collectIngest = async () => ({
      path: talk.path, asset: talk, cached: false, approximateRange: false, requestedRange: null, stems: null
    })
    useEditor.setState({ pendingIngests: { 'job-2': { projectPath: null, projectId: state().project.id ?? null } } })
    state().begin()
    moveTo('clip-a', 40)
    const landing = state().collectIngest('job-2')
    await tick()
    await tick()
    state().newProject()
    const opened = state().project
    await landing
    expect(state().project).toBe(opened)
    expect(state().past).toEqual([])
    expect(state().notices.map((n) => n.text).some((t) => t.startsWith('That download finished under a different project'))).toBe(true)
  })
})

/* -------------------------------------------------------- background landings */

describe('a background result lands with no undo step', () => {
  it('a depth bake: no step, Redo kept, and a run it lands in is not split', async () => {
    const bake = gate<unknown>()
    forge().bakeParallax = () => bake.wait()
    moveTo('clip-b', 170)
    state().undo()
    expect(state().future).toHaveLength(1)
    const key = {}
    inOneStep(key, volume('clip-a', 0.9))
    const asked = state().bakeParallax('a')
    await until('the bake', bake.reached)
    bake.open({ separated: true, subjectBox: null })
    await asked
    expect(state().project.parallax?.a).toBeDefined()
    expect(state().past, 'the landing is no step of its own').toHaveLength(1)
    inOneStep(key, volume('clip-a', 0.8))
    expect(state().past, 'and the run goes on as one step').toHaveLength(1)
  })

  it('a landing in the middle of a run stays when the run is undone (the run’s step takes it in too)', async () => {
    const bake = gate<unknown>()
    forge().bakeParallax = () => bake.wait()
    const key = {}
    inOneStep(key, volume('clip-a', 0.9))
    const asked = state().bakeParallax('a')
    await until('the bake', bake.reached)
    bake.open({ separated: true, subjectBox: null })
    await asked
    state().fillAssetPath('b', { path: '/p/b-filled.jpg' })
    inOneStep(key, volume('clip-a', 0.8))
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(clipNow('clip-a').volume, 'the run is undone').toBe(1)
    expect(state().project.parallax?.a, 'the depth bake is not').toBeDefined()
    expect(state().project.assets.find((a) => a.id === 'b')?.path, 'nor the filled path').toBe('/p/b-filled.jpg')
  })

  it('a depth bake for a project that was replaced (the same file reopened) lands nothing in the one opened', async () => {
    const bake = gate<unknown>()
    forge().bakeParallax = () => bake.wait()
    const asked = state().bakeParallax('a')
    await until('the bake', bake.reached)
    state().loadProject(structuredClone(state().project), '/projects/same.forge', [])
    const opened = state().project
    bake.open({ separated: true, subjectBox: null })
    await asked
    expect(state().project).toBe(opened)
    expect(state().dirty).toBe(false)
  })

  it('a depth bake keeps Redo when it lands after an undo', async () => {
    const bake = gate<unknown>()
    forge().bakeParallax = () => bake.wait()
    const asked = state().bakeParallax('a')
    await until('the bake', bake.reached)
    moveTo('clip-b', 170)
    state().undo()
    bake.open({ separated: false, subjectBox: null, reason: 'flat' })
    await asked
    expect(state().project.parallax?.a).toBeDefined()
    expect(state().future).toHaveLength(1)
    expect(state().past).toHaveLength(0)
  })
})

describe('changing the shape is one undo step and one redo, whatever its redraws do', () => {
  /** A colour card, a title and a caption: the three drawn kinds whose spec the landing checks. */
  function withCards(): void {
    const solid: Clip = { ...clip('s', 'solid-asset', 'v2', 0, 90), solid: { color: '#ff0000', opacity: 1, version: 1 } }
    const title: Clip = { ...clip('ti', 'title-asset', 'v2', 90, 90), title: { template: 'lower-third', texts: ['Hello'], version: 1 } }
    const text: Clip = { ...clip('tx', 'text-asset', 'v2', 180, 90), text: { ...DEFAULT_TEXT, content: 'OLD WORDS', version: 1 } }
    const p = state().project
    useEditor.setState({
      project: {
        ...p,
        assets: [...p.assets, drawnAsset('solid-asset'), drawnAsset('title-asset'), drawnAsset('text-asset')],
        clips: [...p.clips, solid, title, text]
      }
    })
  }

  it('one undo puts 16:9 back with the cards as they were, one redo gives 9:16 with the cards redrawn', async () => {
    withCards()
    forge().renderSolid = async (o: { clipId: string }) => `/drawn/${o.clipId}-916.png`
    forge().renderTitle = async (o: { clipId: string }) => `/drawn/${o.clipId}-916.png`
    const before = state().project
    state().setAspect('9:16')
    await until('the redraws', () => state().project.assets.find((a) => a.id === 'text-asset')?.height === 1920)
    await until('the title', () => state().project.assets.find((a) => a.id === 'title-asset')?.height === 1920)
    const landed = state().project
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
    expect(state().aspect).toBe('16:9')
    state().redo()
    expect(state().project).toBe(landed)
    expect(state().project.assets.find((a) => a.id === 'solid-asset')?.width).toBe(1080)
  })

  it('an undo before the redraws land: nothing lands in the 16:9 project, and Redo still gives 9:16', async () => {
    withCards()
    const solid = gate<string>()
    const asked: { clipId: string; width: number; height: number }[] = []
    forge().renderSolid = (o: { clipId: string; width: number; height: number }) => {
      asked.push(o)
      return solid.wait()
    }
    forge().renderTitle = async (o: { clipId: string; width: number; height: number }) => {
      asked.push(o)
      return `/drawn/${o.clipId}-${o.width}.png`
    }
    const before = state().project
    state().setAspect('9:16')
    await until('the solid redraw', solid.reached)
    state().undo()
    solid.open('/drawn/s.png')
    for (let i = 0; i < 6; i++) await tick()
    /*
     * Nothing drawn for 9:16 lands in the 16:9 project. Since the undo redraws
     * the colour card and the title whose picture on disk was the 9:16 one
     * (Round 3, item 2), the 16:9 project does take in THOSE pictures — drawn
     * at 1920x1080, history-less — so it is no longer the very object undo
     * restored; the rest of it is.
     */
    const now = state().project
    expect(now.settings).toBe(before.settings)
    expect(now.assets.filter((a) => a.height === 1920), 'nothing at 9:16').toEqual([])
    expect(now.assets.find((a) => a.id === 'text-asset')).toBe(before.assets.find((a) => a.id === 'text-asset'))
    expect(clipNow('s').solid?.color).toBe('#ff0000')
    expect(clipNow('ti').title?.texts).toEqual(['Hello'])
    // Each card's last picture is a 16:9 one: the file on disk is the restored project's.
    expect(asked.filter((o) => o.clipId === 's').at(-1)).toMatchObject({ width: 1920, height: 1080 })
    expect(asked.filter((o) => o.clipId === 'ti').at(-1)).toMatchObject({ width: 1920, height: 1080 })
    expect(state().future).toHaveLength(1)
    state().redo()
    expect(state().project.settings.height).toBe(1920)
  })

  it('words typed while the caption is redrawn stay: the redraw of the old words does not land over them', async () => {
    withCards()
    forge().renderSolid = async (o: { clipId: string }) => `/drawn/${o.clipId}-916.png`
    forge().renderTitle = async (o: { clipId: string }) => `/drawn/${o.clipId}-916.png`
    const drawn = gate<string>()
    bakes.text = () => drawn.wait()
    state().setAspect('9:16')
    await until('the caption redraw', drawn.reached)
    void state().setText('tx', { content: 'NEW WORDS' })
    drawn.open('/drawn/tx-916.png')
    await tick()
    await tick()
    expect(clipNow('tx').text?.content).toBe('NEW WORDS')
  })

  it('a solid’s and a title’s redraws never re-issue a version an undone picture had', async () => {
    withCards()
    forge().renderSolid = async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    forge().renderTitle = async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    state().setAspect('9:16')
    await until('the solid', () => clipNow('s').solid?.version !== 1)
    const first = clipNow('s').solid!.version
    state().undo()
    expect(clipNow('s').solid?.version).toBe(1)
    // The undo draws the restored card again (its picture on disk was the 9:16 one): never under the undone picture's number.
    await until('the undo’s redraw', () => clipNow('s').solid?.version !== 1)
    const afterUndo = clipNow('s').solid!.version
    expect(afterUndo).toBeGreaterThan(first)
    state().setAspect('1:1')
    await until('the solid again', () => clipNow('s').solid?.version !== afterUndo)
    expect(clipNow('s').solid!.version).toBeGreaterThan(afterUndo)
  })

  /** A Card ring, a clippings run and a moment: the drawn kinds whose frames land as a sequence. */
  function withSequences(): void {
    const ring: Clip = { ...clip('rr', 'ring-asset', 'v2', 0, 60), carousel: { ...({} as NonNullable<Clip['carousel']>), assetIds: ['a'], cards: 3 } }
    const paper: Clip = { ...clip('pr', 'paper-asset', 'v2', 60, 60), paper: { ...DEFAULT_PAPER, keyword: 'NEWS' } }
    const moment: Clip = {
      ...clip('mo', 'moment-asset', 'v2', 120, 30),
      moment: { kind: 'zoom-punch', from: { clipId: 'clip-a' }, to: { clipId: 'clip-b' }, seconds: 0.5, intensity: 0.5, seed: 1, version: 1 }
    }
    const p = state().project
    useEditor.setState({
      project: {
        ...p,
        assets: [...p.assets, drawnAsset('ring-asset'), drawnAsset('paper-asset'), drawnAsset('moment-asset')],
        clips: [...p.clips, ring, paper, moment]
      }
    })
  }

  it('a Card ring’s frames landing (rebakeCarousel): no step, and Redo kept', async () => {
    withSequences()
    bakes.sequence = { pattern: '/frames/rr/%05d.png', frames: 3 }
    moveTo('clip-b', 170)
    state().undo()
    const { past, future } = state()
    expect(future).toHaveLength(1)
    await state().rebakeCarousel('rr')
    expect(state().project.assets.find((a) => a.id === 'ring-asset')?.frames?.count).toBe(3)
    expect(state().past).toBe(past)
    expect(state().future).toBe(future)
  })

  it('a Card ring’s frames for a ring deleted while they were drawn land nothing', async () => {
    withSequences()
    bakes.sequence = { pattern: '/frames/rr/%05d.png', frames: 3 }
    const ring = gate<unknown>()
    bakes.ringWait = ring.wait
    const asked = state().rebakeCarousel('rr')
    await until('the bake', ring.reached)
    useEditor.setState({
      project: {
        ...state().project,
        clips: state().project.clips.filter((c) => c.id !== 'rr'),
        assets: state().project.assets.filter((a) => a.id !== 'ring-asset')
      },
      dirty: false
    })
    const gone = state().project
    ring.open(undefined)
    await asked
    expect(state().project).toBe(gone)
    expect(state().dirty).toBe(false)
  })

  it('after a shape change the Card ring’s, the clippings’ and the moment’s frames land with no step of their own', async () => {
    withSequences()
    bakes.sequence = { pattern: '/frames/new/%05d.png', frames: 3 }
    state().setAspect('9:16')
    const landed = (id: string) => (): boolean => state().project.assets.find((a) => a.id === id)?.path === '/frames/new/00000.png'
    await until('the ring', landed('ring-asset'))
    await until('the clippings', landed('paper-asset'))
    await until('the moment', landed('moment-asset'))
    for (const id of ['ring-asset', 'paper-asset', 'moment-asset']) {
      expect(state().project.assets.find((a) => a.id === id)?.height, id).toBe(1920)
    }
    expect(state().past, 'the shape change is the one step').toHaveLength(1)
  })

  it('a redraw for a project that was replaced lands nothing in the one opened', async () => {
    withCards()
    const solid = gate<string>()
    forge().renderSolid = () => solid.wait()
    forge().renderTitle = async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    state().setAspect('9:16')
    await until('the solid redraw', solid.reached)
    const same = structuredClone(state().project)
    state().loadProject(same, '/projects/same.forge', [])
    const opened = state().project
    solid.open('/drawn/s.png')
    await tick()
    await tick()
    expect(state().project).toBe(opened)
    expect(state().dirty).toBe(false)
  })
})

/* -------------------------------------------------------------- One photo */

describe('One photo is one undo step', () => {
  beforeEach(() => {
    useEditor.setState({
      bakeParallax: async () => null,
      rebakeCarousel: async () => undefined,
      rebakeGraphic: async () => undefined,
      selectedClipId: 'clip-a',
      selectedClipIds: ['clip-a']
    })
  })
  const built = (): Clip[] => state().project.clips.filter((c) => c.generatedBy?.rule === ONE_PHOTO_RULE)

  it('the shots, the transitions and the caption cards: one step, and one undo gives back the project before Build', async () => {
    useEditor.setState({ onePhotoCaption: 'One day in June. Forever begins' })
    const before = state().project
    await state().buildOnePhotoReel('a')
    expect(built().length).toBeGreaterThan(0)
    expect(state().project.clips.some((c) => c.text), 'its caption cards are there').toBe(true)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('Stop while the beats are read: no depth bake starts, nothing is added', async () => {
    const beats = gate<unknown>()
    forge().analyseBeats = () => beats.wait()
    const baked: string[] = []
    useEditor.setState({
      bakeParallax: async (assetId: string) => {
        baked.push(assetId)
        return null
      }
    })
    const before = state().project
    const run = state().buildOnePhotoReel('a')
    await until('the beats', beats.reached)
    useEditor.setState({ reelCancelled: true })
    beats.open(fakeBeats(30_000))
    await run
    expect(baked).toEqual([])
    expect(state().project).toBe(before)
    expect(state().past).toEqual([])
  })

  it('a failure while the cards are made leaves the project as it was before Build', async () => {
    useEditor.setState({
      onePhotoCaption: 'One day in June. Forever begins',
      setText: async () => {
        throw new Error('the words would not set')
      }
    })
    const before = state().project
    await state().buildOnePhotoReel('a')
    expect(state().project).toBe(before)
    expect(state().past).toEqual([])
    expect(state().dirty).toBe(false)
  })

  it('Stop while the cards are made leaves the project as it was before Build', async () => {
    const realSetText = state().setText
    const words: string[] = []
    useEditor.setState({
      // Two lines, two cards: Stop is pressed after the first, with the second still to make.
      onePhotoCaption: 'One day in June\nForever begins',
      setText: async (clipId, patch) => {
        words.push(patch.content ?? '')
        await realSetText(clipId, patch)
        useEditor.setState({ reelCancelled: true })
      }
    })
    const before = state().project
    await state().buildOnePhotoReel('a')
    expect(words, 'stopped after the first card, not after the last').toEqual(['One day in June'])
    expect(state().project).toBe(before)
    expect(state().past).toEqual([])
  })

  it('a drag held when the build’s waits end: the build waits for its release, and they are two separate steps', async () => {
    const bake = gate<null>()
    useEditor.setState({ bakeParallax: () => bake.wait() })
    const before = state().project
    const run = state().buildOnePhotoReel('a')
    await until('the bake', bake.reached)
    expect(state().begin()).toBe(true)
    moveTo('clip-b', 220)
    bake.open(null)
    await tick()
    await tick()
    expect(built(), 'nothing of the build while the drag is held').toEqual([])
    moveTo('clip-b', 230)
    state().commit()
    await run
    expect(built().length).toBeGreaterThan(0)
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(built()).toEqual([])
    expect(clipNow('clip-b').start, 'the drag is the step before').toBe(230)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('Stop pressed while the build waits on a held drag: nothing is built after the release, and the drag is the only step', async () => {
    const bake = gate<null>()
    useEditor.setState({ bakeParallax: () => bake.wait() })
    const run = state().buildOnePhotoReel('a')
    await until('the bake', bake.reached)
    expect(state().begin()).toBe(true)
    moveTo('clip-b', 220)
    bake.open(null)
    await tick()
    await tick()
    useEditor.setState({ reelCancelled: true })
    state().commit()
    await run
    expect(built(), 'no shot (this build has no caption cards, so nothing later would have stopped it)').toEqual([])
    expect(state().past).toHaveLength(1)
    expect(clipNow('clip-b').start).toBe(220)
    // The group the build did not open is not left open: the next edit is a step of its own.
    moveTo('clip-b', 240)
    expect(state().past).toHaveLength(2)
  })
})

/* ------------------------------------------------------------------ Pages */

describe('Pages and the clip’s length are one step', () => {
  it('raising Pages retimes the clip in the same step; one undo restores both', () => {
    const spec = { ...DEFAULT_PAPER, keyword: 'NEWS', clippings: 20 }
    const fps = state().project.settings.fps
    const paper: Clip = { ...clip('pp', 'paper-asset', 'v2', 0, paperDuration(spec, fps)), paper: spec }
    const p = state().project
    useEditor.setState({ project: { ...p, assets: [...p.assets, drawnAsset('paper-asset')], clips: [...p.clips, paper] } })
    const before = state().project
    state().setPaper('pp', { clippings: 40 })
    expect(clipNow('pp').paper?.clippings).toBe(40)
    expect(clipNow('pp').duration).toBe(paperDuration({ ...spec, clippings: 40 }, fps))
    expect(clipNow('pp').duration).toBeGreaterThan(before.clips.find((c) => c.id === 'pp')!.duration)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('raising Pages is never cut short by a clip after it on the track (Round 4 item 4 stops hand trims only)', () => {
    const spec = { ...DEFAULT_PAPER, keyword: 'NEWS', clippings: 20 }
    const fps = state().project.settings.fps
    const length = paperDuration(spec, fps)
    const paper: Clip = { ...clip('pn', 'paper-asset', 'v2', 0, length), paper: spec }
    // A neighbour butted against the run's end, on the same track.
    const next: Clip = clip('pn-next', 'paper-asset', 'v2', length, 60)
    const p = state().project
    useEditor.setState({ project: { ...p, assets: [...p.assets, drawnAsset('paper-asset')], clips: [...p.clips, paper, next] } })
    state().setPaper('pn', { clippings: 40 })
    const longer = paperDuration({ ...spec, clippings: 40 }, fps)
    expect(longer).toBeGreaterThan(length)
    // The whole run, into the neighbour: Pages is not a hand trim.
    expect(clipNow('pn').duration).toBe(longer)
    expect(clipNow('pn-next').start).toBe(length)
  })

  it('a slider drag over Pages or a Card ring is one redraw once it rests, from the latest spec, not one per move', () => {
    vi.useFakeTimers()
    // Put back afterwards: a rest timer of another case may still fire, and must meet the real actions.
    const { rebakePaper, rebakeCarousel } = state()
    try {
      const spec = { ...DEFAULT_PAPER, keyword: 'NEWS', clippings: 20 }
      const paper: Clip = { ...clip('pr', 'paper-asset', 'v2', 0, 60), paper: spec }
      const ring: Clip = { ...clip('rr', 'ring-asset', 'v2', 60, 60), carousel: { ...({} as NonNullable<Clip['carousel']>), assetIds: ['a'], cards: 3 } }
      const p = state().project
      useEditor.setState({ project: { ...p, assets: [...p.assets, drawnAsset('paper-asset'), drawnAsset('ring-asset')], clips: [...p.clips, paper, ring] } })
      const papers: number[] = []
      const rings: number[] = []
      useEditor.setState({
        rebakePaper: async (id: string) => {
          const spec = useEditor.getState().project.clips.find((c) => c.id === id)?.paper
          if (spec) papers.push(spec.clippings)
        },
        rebakeCarousel: async (id: string) => {
          const spec = useEditor.getState().project.clips.find((c) => c.id === id)?.carousel
          if (spec) rings.push(spec.cards)
        }
      })
      for (let n = 21; n <= 30; n++) state().setPaper('pr', { clippings: n })
      for (let n = 4; n <= 9; n++) state().setCarousel('rr', { cards: n })
      expect(papers).toEqual([])
      expect(rings).toEqual([])
      vi.advanceTimersByTime(GRAPHIC_TRIM_REBAKE_MS)
      expect(papers).toEqual([30])
      expect(rings).toEqual([9])
    } finally {
      vi.useRealTimers()
      useEditor.setState({ rebakePaper, rebakeCarousel })
    }
  })

  it('a style change does not retime a hand-trimmed run', () => {
    const spec = { ...DEFAULT_PAPER, keyword: 'NEWS', clippings: 20 }
    const paper: Clip = { ...clip('pq', 'paper-asset', 'v2', 0, 45), paper: spec }
    const p = state().project
    useEditor.setState({ project: { ...p, assets: [...p.assets, drawnAsset('paper-asset')], clips: [...p.clips, paper] } })
    state().setPaper('pq', { keyword: 'OTHER' })
    expect(clipNow('pq').duration).toBe(45)
  })
})

