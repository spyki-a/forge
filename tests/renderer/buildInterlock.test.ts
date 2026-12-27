import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { PROPS_MISSING, PROPS_NEED_WORDS, PROP_RULE, hasTranscribedClip } from '@shared/automation/apply'
import { REEL_RULE } from '@shared/automation/reel'
import type { Transcript } from '@shared/transcript'
import { buildRunning, buildWaitsLine, useEditor, type BuildSelf } from '../../src/renderer/src/store'
import { Props3d } from '../../src/renderer/src/components/tools/Props3d'

// A tile rendered to static markup reads what setState put there, not the store's first state (as buildWaitsTiles.test.tsx does it).
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const { getState, setState, getInitialState, subscribe } = real.useEditor
  const useEditor = Object.assign((select: (s: ReturnType<typeof getState>) => unknown) => select(getState()), { getState, setState, getInitialState, subscribe })
  return { ...real, useEditor }
})

/*
 * Two makers at once (POLISH.md Round 7, item 2), through the real store with
 * a fake bridge: `buildRunning`'s table, the guard at the top of each build
 * action, and 3D props placed from the project as it is AFTER their waits, so
 * a build that landed meanwhile is kept. And item 21's two notices: props
 * need a transcribed clip ON THE TIMELINE, and a prop in the catalogue.
 */

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 30, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}
const TALK: MediaAsset = {
  id: 'talk', path: '/v/talk.mov', name: 'talk.mov', kind: 'video', durationFrames: 30 * 20, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10
}
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})
const TRANSCRIPT: Transcript = {
  assetId: 'talk',
  language: 'en',
  model: 'test',
  durationMs: 20_000,
  words: [
    { index: 0, text: 'a', startMs: 1000, endMs: 1200, confidence: null },
    { index: 1, text: 'rocket', startMs: 1200, endMs: 1700, confidence: null }
  ],
  segments: []
}

const state = useEditor.getState
const notices = (): string[] => state().notices.map((n) => n.text)
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

/** Every bridge call, written down; each one refused, so a build that went past its guard shows on the notices too. */
let calls: string[]
beforeEach(() => {
  calls = []
  vi.stubGlobal('window', {
    forge: new Proxy({}, {
      get: (_t, name) => (..._args: unknown[]) => {
        calls.push(String(name))
        return Promise.reject(new Error('the test bridge refuses'))
      }
    })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: {
      ...emptyProject(),
      assets: [photo('a'), photo('b'), SONG],
      clips: [clip('clip-song', 'song', 'a1', 0, 30 * 30)]
    },
    directBrief: { ...useEditor.getInitialState().directBrief, product: 'the album' },
    notices: [],
    past: [],
    future: []
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/* ------------------------------------------------------------- the table */

const SELVES: (BuildSelf | null)[] = ['director', 'beat-sync', 'one-photo', 'grid', 'film-strip', 'strips', 'narration', null]
type Running = Parameters<typeof buildRunning>[0]
const IDLE: Running = { directing: false, reelBuilding: false, reelMaker: null, gridBuilding: false, stripsBuilding: false, postersBuilding: false }

describe('buildRunning: the name of a build that runs and is not this tile’s own', () => {
  const table: [string, Partial<Running>, string, BuildSelf][] = [
    ['the Director', { directing: true }, 'the Director', 'director'],
    ['Beat sync', { reelBuilding: true, reelMaker: 'Beat sync' }, 'Beat sync', 'beat-sync'],
    ['One photo', { reelBuilding: true, reelMaker: 'One photo' }, 'One photo', 'one-photo'],
    ['the grid', { gridBuilding: true }, 'Grid split', 'grid'],
    ['the strips', { stripsBuilding: true }, 'Strip flashes', 'strips'],
    ['the posters', { postersBuilding: true }, 'Narration', 'narration']
  ]
  for (const [what, flags, name, own] of table) {
    it(`while ${what} builds: “${name}” to every other tile, null to its own`, () => {
      for (const self of SELVES) {
        expect(buildRunning({ ...IDLE, ...flags }, self), String(self)).toBe(self === own ? null : name)
      }
    })
  }

  it('nothing running: null for every tile', () => {
    for (const self of SELVES) expect(buildRunning(IDLE, self), String(self)).toBeNull()
  })

  it('the two reel tiles name each other: they share reelBuilding, and reelMaker says which runs', () => {
    expect(buildRunning({ ...IDLE, reelBuilding: true, reelMaker: 'Beat sync' }, 'one-photo')).toBe('Beat sync')
    expect(buildRunning({ ...IDLE, reelBuilding: true, reelMaker: 'One photo' }, 'beat-sync')).toBe('One photo')
  })

  it('says it in one sentence, the line and the notice alike', () => {
    expect(buildWaitsLine('the Director')).toBe('Wait for the Director to finish')
    expect(buildWaitsLine('Beat sync')).toBe('Wait for Beat sync to finish')
  })

  it('a reel build sets reelMaker beside reelBuilding, and both finally blocks reset it', async () => {
    // Beat sync: the bridge refuses the beats, so the build ends at once through its finally.
    const reel = state().buildReel()
    expect([state().reelBuilding, state().reelMaker]).toEqual([true, 'Beat sync'])
    await reel
    expect([state().reelBuilding, state().reelMaker]).toEqual([false, null])
    const one = state().buildOnePhotoReel('a')
    expect([state().reelBuilding, state().reelMaker]).toEqual([true, 'One photo'])
    await one
    expect([state().reelBuilding, state().reelMaker]).toEqual([false, null])
  })
})

/* ------------------------------------------------------------ the guards */

describe('each build refuses while another runs: one sentence, nothing written, the bridge not asked', () => {
  const refuses = async (run: () => unknown, line: string): Promise<void> => {
    const before = state().project
    await run()
    await tick()
    expect(notices()).toEqual([line])
    expect(state().project).toBe(before)
    expect(state().past).toEqual([])
    expect(calls).toEqual([])
  }

  it('direct, while Beat sync builds', async () => {
    useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync' })
    await refuses(() => state().direct(), 'Wait for Beat sync to finish')
    expect(state().directing).toBe(false)
  })

  it('buildReel, while the grid builds', async () => {
    useEditor.setState({ gridBuilding: true })
    await refuses(() => state().buildReel(), 'Wait for Grid split to finish')
    expect(state().reelMaker).toBeNull()
  })

  it('buildReel, while One photo builds (they share reelBuilding)', async () => {
    useEditor.setState({ reelBuilding: true, reelMaker: 'One photo' })
    await refuses(() => state().buildReel(), 'Wait for One photo to finish')
    expect(state().reelMaker).toBe('One photo')
  })

  it('buildOnePhotoReel, while the Director directs', async () => {
    useEditor.setState({ directing: true })
    await refuses(() => state().buildOnePhotoReel('a'), 'Wait for the Director to finish')
  })

  it('buildGrid, while One photo builds', async () => {
    useEditor.setState({ reelBuilding: true, reelMaker: 'One photo' })
    await refuses(() => state().buildGrid('a'), 'Wait for One photo to finish')
    expect(state().gridBuilding).toBe(false)
  })

  it('buildStrips, while the Director directs (its tile is hidden for 0.1; the rule is the same)', async () => {
    useEditor.setState({ directing: true })
    await refuses(() => state().buildStrips(), 'Wait for the Director to finish')
    expect(state().stripsBuilding).toBe(false)
  })

  it('buildStrips, while Grid split builds', async () => {
    useEditor.setState({ gridBuilding: true })
    await refuses(() => state().buildStrips(), 'Wait for Grid split to finish')
  })

  it('buildFilmstrip, while the Director directs', async () => {
    useEditor.setState({ directing: true })
    await refuses(() => state().buildFilmstrip(), 'Wait for the Director to finish')
  })

  it('buildFilmstrip, nothing else running, still builds (so the refusal above is the guard’s)', () => {
    state().buildFilmstrip()
    expect(state().project.clips.length).toBeGreaterThan(1)
  })
})

/* ------------------------------------------------ props after their waits */

/** A wait the test ends by hand. */
function gate<T>(): { wait: () => Promise<T>; open: (value: T) => void; reached: () => boolean } {
  let open!: (value: T) => void
  const promise = new Promise<T>((resolve) => (open = resolve))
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
async function until(what: string, reached: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (reached()) return
    await tick()
  }
  throw new Error(`the store never reached ${what}`)
}

const LIBRARY = {
  catalog: { version: 3, generatedAt: '', scannedFrom: '', entries: [{ id: 'p-rocket', kind: 'prop', name: 'rocket', file: 'props/rocket.glb', tags: [], meta: {} }] }
}
const EMPTY_LIBRARY = { catalog: { version: 3, generatedAt: '', scannedFrom: '', entries: [] } }
/** A reel shot as a build lands it while props wait (its own asset, on V2). */
const landed: Clip = { ...clip('reel-shot', 'a', 'v2', 0, 30), generatedBy: { rule: REEL_RULE, reason: 'test' } }

function talkScene(): void {
  useEditor.setState({
    project: { ...emptyProject(), assets: [TALK, photo('a')], clips: [clip('clip-talk', 'talk', 'v1', 0, 30 * 20)], transcripts: { talk: TRANSCRIPT } }
  })
}
const forge = (): Record<string, unknown> => (window as unknown as { forge: Record<string, unknown> }).forge

describe('3D props are placed on the project as it is after their waits (Round 7, item 2)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      forge: {
        assetCatalog: async () => LIBRARY,
        placeAsset: async () => ({ ...photo('rocket-asset'), id: 'rocket-asset', path: '/lib/props/rocket.glb' })
      }
    })
    talkScene()
  })

  it('a build that lands while the library is listed is still there afterwards, beside the prop', async () => {
    const listed = gate<unknown>()
    forge().assetCatalog = () => listed.wait()
    const run = state().applyPropRule()
    await until('the library', listed.reached)
    state().update((p) => ({ ...p, clips: [...p.clips, landed] }))
    listed.open(LIBRARY)
    await run
    expect(state().project.clips.some((c) => c.id === 'reel-shot')).toBe(true)
    expect(state().project.clips.filter((c) => c.generatedBy?.rule === PROP_RULE)).toHaveLength(1)
  })

  it('no word matched: the earlier props are cleared from the project as it is NOW, so a build that landed meanwhile stays', async () => {
    const earlier: Clip = { ...clip('old-prop', 'a', 'v2', 300, 30), generatedBy: { rule: PROP_RULE, reason: 'earlier' } }
    useEditor.setState({
      project: {
        ...state().project,
        clips: [...state().project.clips, earlier],
        transcripts: { talk: { ...TRANSCRIPT, words: [{ index: 0, text: 'boat', startMs: 1000, endMs: 1500, confidence: null }] } }
      }
    })
    const listed = gate<unknown>()
    forge().assetCatalog = () => listed.wait()
    const run = state().applyPropRule()
    await until('the library', listed.reached)
    state().update((p) => ({ ...p, clips: [...p.clips, landed] }))
    listed.open(LIBRARY)
    await run
    expect(state().project.clips.some((c) => c.id === 'reel-shot')).toBe(true)
    expect(state().project.clips.some((c) => c.id === 'old-prop')).toBe(false)
  })

  it('a build that lands while the prop is placed is still there afterwards, and the live asset list is never pushed into', async () => {
    const placed = gate<unknown>()
    forge().placeAsset = () => placed.wait()
    const live = state().project.assets
    const count = live.length
    const run = state().applyPropRule()
    await until('the prop', placed.reached)
    state().update((p) => ({ ...p, clips: [...p.clips, landed] }))
    placed.open({ ...photo('rocket-asset'), id: 'rocket-asset', path: '/lib/props/rocket.glb' })
    await run
    expect(state().project.clips.some((c) => c.id === 'reel-shot')).toBe(true)
    expect(state().project.clips.filter((c) => c.generatedBy?.rule === PROP_RULE)).toHaveLength(1)
    expect(state().project.assets.filter((a) => a.id === 'rocket-asset')).toHaveLength(1)
    expect(live.length).toBe(count)
  })
})

/* ------------------------------------------------- props' two sentences */

describe('3D props say what they need (Round 7, item 21)', () => {
  it('hasTranscribedClip: a clip on a VIDEO track whose file is transcribed; not a transcript off the timeline, nor on an audio track', () => {
    const base = { ...emptyProject(), assets: [TALK], transcripts: { talk: TRANSCRIPT } }
    expect(hasTranscribedClip({ ...base, clips: [clip('c', 'talk', 'v1', 0, 30)] })).toBe(true)
    expect(hasTranscribedClip({ ...base, clips: [] })).toBe(false)
    expect(hasTranscribedClip({ ...base, clips: [clip('c', 'talk', 'a1', 0, 30)] })).toBe(false)
    expect(hasTranscribedClip({ ...base, transcripts: {}, clips: [clip('c', 'talk', 'v1', 0, 30)] })).toBe(false)
    // Nor on a hidden one: planPropClips reads no word there.
    const hidden = base.tracks.map((t) => (t.id === 'v1' ? { ...t, hidden: true } : t))
    expect(hasTranscribedClip({ ...base, tracks: hidden, clips: [clip('c', 'talk', 'v1', 0, 30)] })).toBe(false)
  })

  it('the only transcribed clip on a hidden video track: the block says a track that is showing, and the button is greyed', () => {
    const tile = (hidden: boolean): { says: boolean; greyed: boolean } => {
      const base = emptyProject()
      useEditor.setState({
        project: {
          ...base, assets: [TALK], transcripts: { talk: TRANSCRIPT }, clips: [clip('c', 'talk', 'v1', 0, 60)],
          tracks: base.tracks.map((t) => (t.id === 'v1' ? { ...t, hidden } : t))
        }
      })
      const markup = renderToStaticMarkup(createElement(Props3d))
      const buttons = [...markup.matchAll(/<button([^>]*)>(?:(?!<\/button>).)*Place props<\/button>/g)]
      expect(buttons).toHaveLength(1)
      return {
        says: markup.includes('>Transcribe a clip on a video track that is showing: props fire on its spoken words.<'),
        greyed: /\sdisabled=""/.test(buttons[0][1])
      }
    }
    expect(tile(true)).toEqual({ says: true, greyed: true })
    expect(tile(false)).toEqual({ says: false, greyed: false })
  })

  it('a transcript of a file not on the timeline: the words sentence, and the library is never asked', async () => {
    const asked: string[] = []
    vi.stubGlobal('window', { forge: { assetCatalog: async () => (asked.push('catalog'), LIBRARY) } })
    useEditor.setState({ project: { ...emptyProject(), assets: [TALK], clips: [], transcripts: { talk: TRANSCRIPT } } })
    const before = state().project
    await state().applyPropRule()
    expect(notices()).toEqual([PROPS_NEED_WORDS])
    expect(PROPS_NEED_WORDS).toBe('Transcribe a clip on a video track that is showing: props fire on its spoken words.')
    expect(asked).toEqual([])
    expect(state().project).toBe(before)
  })

  it('no prop at all, neither the app’s nor the library’s: the missing-props sentence, and nothing changes', async () => {
    vi.stubGlobal('window', { forge: { assetCatalog: async () => EMPTY_LIBRARY } })
    talkScene()
    const before = state().project
    await state().applyPropRule()
    expect(notices()).toEqual([PROPS_MISSING])
    expect(PROPS_MISSING).toBe('The props that come with 3dit are missing from this copy. Install 3dit again to bring them back.')
    expect(state().project).toBe(before)
  })
})
