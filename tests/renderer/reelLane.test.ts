import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_TRACKS, emptyProject, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { REEL_RULE, planReel, reelPhotos } from '@shared/automation/reel'
import { ONE_PHOTO_RULE, planOnePhotoReel } from '@shared/automation/onePhoto'
import { FILMSTRIP_RULE } from '@shared/automation/filmstrip'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { plainError } from '@shared/errorText'
import {
  DEPTH_FAILED,
  FILMSTRIP_NO_LANE,
  LYRICS_FAILED,
  REEL_NO_LANE,
  REEL_STOPPED,
  depthFlatLine,
  useEditor
} from '../../src/renderer/src/store'
import { useCatalog } from '../../src/renderer/src/catalog'
import { TRANSITIONS } from '@shared/transitions/registry'

/*
 * The reel makers in the store, with a fake bridge (POLISH.md Round 7, items
 * 1, 3, 7, 8, 9, 10 and 16). The person's own clips sit on the first video
 * track under the song, which is the ordinary project: the reel must land on
 * a free lane at its beat frames, not be slid off them.
 */

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})

const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 30, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}

const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

/** The harness bridge's beats: a steady 120 BPM. */
function fakeBeats(durationMs: number): MusicAnalysis {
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
  } as unknown as MusicAnalysis
}

/** A wait the test ends by hand: `reached` once the store is in it. */
function gate<T>(): { wait: () => Promise<T>; open: (value: T) => void; fail: (err: Error) => void; reached: () => boolean } {
  let open!: (value: T) => void
  let fail!: (err: Error) => void
  const promise = new Promise<T>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  let reached = false
  return {
    wait: () => {
      reached = true
      return promise
    },
    open,
    fail,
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
const real = useEditor.getState()
const forge = (): Record<string, unknown> => (window as unknown as { forge: Record<string, unknown> }).forge
const noticeTexts = (): string[] => state().notices.map((n) => n.text)
const made = (rule: string): Clip[] => state().project.clips.filter((c) => c.generatedBy?.rule === rule)
/** The round's session fields (D25): never in the project, so never saved and never in undo. */
const SESSION_FIELDS = ['chosenPhoto', 'reelMaker', 'reelProgress', 'reelBuilding', 'reelStage']
const sessionInProject = (): string[] => Object.keys(state().project).filter((k) => SESSION_FIELDS.includes(k))

/** The song starts at frame 60 and runs 20 s: the reel's span is [60, 660). */
const SONG_START = 60
const SONG_FRAMES = 20 * 30

function projectWith(clips: Clip[], assets: MediaAsset[] = [photo('a'), photo('b'), photo('c')]): Project {
  return {
    ...emptyProject(),
    assets: [...assets, SONG],
    clips: [...clips, clip('clip-song', 'song', 'a1', SONG_START, SONG_FRAMES)]
  }
}

/** Where the plan puts each shot, on the timeline: the song's start plus its cut frame. */
function plannedStarts(images: MediaAsset[]): number[] {
  const s = state()
  const shots = planReel(images, fakeBeats((SONG_FRAMES / 30) * 1000), {
    fps: 30,
    motionAmount: s.reelMotion,
    transitionRate: s.reelTransitions,
    lyrics: []
  })
  return shots.map((shot) => shot.startFrame + SONG_START)
}

let cancelled: string[] = []
let transcribeCancels: string[] = []

beforeEach(() => {
  cancelled = []
  transcribeCancels = []
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) =>
        fakeBeats((range?.endMs ?? 30_000) - (range?.startMs ?? 0)),
      cancelParallax: async (assetId: string) => {
        cancelled.push(assetId)
      },
      cancelTranscribe: async (assetId: string) => {
        transcribeCancels.push(assetId)
      },
      clearTitleFrames: async () => undefined
    }
  })
  useEditor.setState({
    project: projectWith([clip('clip-a', 'a', 'v1', 0, 150)]),
    projectPath: null,
    dirty: false,
    selectedClipId: null,
    selectedClipIds: [],
    playhead: 0,
    past: [],
    future: [],
    notices: [],
    baking: {},
    transcribing: {},
    reelBuilding: false,
    reelCancelled: false,
    reelStage: null,
    reelProgress: null,
    reelParallax: false,
    reelLyrics: false,
    reelMotion: real.reelMotion,
    onePhotoCaption: '',
    chosenPhoto: {},
    aspect: '16:9',
    bakeParallax: async () => null,
    setText: real.setText,
    rebakeCarousel: async () => undefined,
    rebakeGraphic: async () => undefined
  })
})

afterEach(() => {
  useCatalog.setState(useCatalog.getInitialState())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/* ------------------------------------------------------------------ item 1 */

describe('Beat sync lands on a free lane, at its beat frames (item 1)', () => {
  it('a clip of the person’s on V1 under the song: every shot on V2, at the song’s start plus its planned frame', async () => {
    await state().buildReel()
    const shots = made(REEL_RULE)
    expect(shots.length).toBeGreaterThan(1)
    expect(new Set(shots.map((c) => c.trackId))).toEqual(new Set(['v2']))
    expect(shots.map((c) => c.start).sort((x, y) => x - y)).toEqual(plannedStarts(state().project.assets.filter((a) => a.kind === 'image')))
    // The person's clip is where it was.
    expect(state().project.clips.find((c) => c.id === 'clip-a')).toMatchObject({ trackId: 'v1', start: 0, duration: 150 })
    // The result says where the reel went, since it is not the first video track; and still starts "Built ".
    const built = noticeTexts().filter((t) => t.startsWith('Built '))
    expect(built).toHaveLength(1)
    expect(built[0]).toMatch(/^Built \d+ shots on V2 over 20\.0s, 3 of 3 photos used, \d+ with transitions, 120 BPM$/)
    expect(built[0]).not.toContain('—')
    expect(state().past).toHaveLength(1)
  })

  it('V1 busy: the transitions the plan calls for follow the shots onto V2', async () => {
    // A catalogue with every built-in transition, seeded as the panel tests seed it.
    useCatalog.setState({ transitions: [...TRANSITIONS], transitionsError: null })
    await state().buildReel()
    const shots = made(REEL_RULE)
    expect(new Set(shots.map((c) => c.trackId))).toEqual(new Set(['v2']))
    const withTransition = shots.filter((c) => c.transitionIn)
    expect(withTransition.length).toBeGreaterThan(0)
    for (const c of withTransition) expect(TRANSITIONS.map((t) => t.id)).toContain(c.transitionIn!.id)
    // Each on a shot after the lane's first: it blends from the shot before it on the same lane.
    const first = Math.min(...shots.map((c) => c.start))
    for (const c of withTransition) expect(c.start).toBeGreaterThan(first)
    // Nothing of the reel's on V1, the person's clip untouched there.
    expect(state().project.clips.filter((c) => c.trackId === 'v1').map((c) => c.id)).toEqual(['clip-a'])
  })

  it('nothing on V1: the reel stays on V1, and the result names no track', async () => {
    useEditor.setState({ project: projectWith([]) })
    await state().buildReel()
    const shots = made(REEL_RULE)
    expect(new Set(shots.map((c) => c.trackId))).toEqual(new Set(['v1']))
    expect(shots.map((c) => c.start).sort((x, y) => x - y)).toEqual(plannedStarts(state().project.assets.filter((a) => a.kind === 'image')))
    expect(noticeTexts().filter((t) => t.startsWith('Built ')).map((t) => t.includes(' on V'))).toEqual([false])
  })

  it('V1 and V2 both busy under the song: one track is added and the shots go there; a rebuild adds none', async () => {
    useEditor.setState({ project: projectWith([clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v2', 300, 30)]) })
    const tracksBefore = state().project.tracks.length
    await state().buildReel()
    const tracks = state().project.tracks
    expect(tracks).toHaveLength(tracksBefore + 1)
    const added = tracks.find((t) => t.name === 'V3')!
    expect(added.kind).toBe('video')
    const first = made(REEL_RULE)
    expect(new Set(first.map((c) => c.trackId))).toEqual(new Set([added.id]))
    expect(first.map((c) => c.start).sort((x, y) => x - y)).toEqual(plannedStarts(state().project.assets.filter((a) => a.kind === 'image')))
    expect(noticeTexts().some((t) => t.startsWith('Built ') && t.includes(' on V3 over '))).toBe(true)

    await state().buildReel()
    expect(state().project.tracks).toHaveLength(tracksBefore + 1)
    const again = made(REEL_RULE)
    expect(again.length).toBe(first.length)
    expect(again.some((c) => first.some((f) => f.id === c.id)), 'the earlier reel was replaced').toBe(false)
    expect(new Set(again.map((c) => c.trackId))).toEqual(new Set([added.id]))
    expect(again.map((c) => c.start).sort((x, y) => x - y)).toEqual(first.map((c) => c.start).sort((x, y) => x - y))
  })

  it('V1 busy and V2 empty but hidden: the shots are not on V2, they go to a new visible lane', async () => {
    const p = projectWith([clip('clip-a', 'a', 'v1', 0, 150)])
    useEditor.setState({ project: { ...p, tracks: p.tracks.map((t) => (t.id === 'v2' ? { ...t, hidden: true } : t)) } })
    const tracksBefore = state().project.tracks.length
    await state().buildReel()
    const shots = made(REEL_RULE)
    expect(shots.length).toBeGreaterThan(1)
    expect(shots.some((c) => c.trackId === 'v2')).toBe(false)
    const lanes = new Set(shots.map((c) => c.trackId))
    expect(lanes.size).toBe(1)
    const lane = state().project.tracks.find((t) => lanes.has(t.id))!
    expect(lane.hidden).toBe(false)
    expect(state().project.tracks).toHaveLength(tracksBefore + 1)
    expect(noticeTexts().some((t) => t.startsWith('Built ') && t.includes(` on ${lane.name} over `))).toBe(true)
  })

  it('at the track ceiling with every lane busy: the one line, and nothing written', async () => {
    const tracks: Track[] = [
      ...Array.from({ length: MAX_TRACKS - 1 }, (_, i): Track => ({ id: `v${i + 1}`, kind: 'video', name: `V${i + 1}`, muted: false, hidden: false, locked: false })),
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false }
    ]
    const busy = tracks.filter((t) => t.kind === 'video').map((t) => clip(`busy-${t.id}`, 'a', t.id, 0, 30 * 40))
    useEditor.setState({ project: { ...projectWith(busy), tracks } })
    const before = state().project
    await state().buildReel()
    expect(state().project).toBe(before)
    expect(noticeTexts()).toEqual([REEL_NO_LANE])
    expect(state().past).toEqual([])
  })
})

describe('One photo lands on a free lane too (item 1)', () => {
  /** One photo's planned starts, from the store's own inputs: no subject (the bake gave none), no caption. */
  function onePhotoStarts(): number[] {
    const s = state()
    const { shots } = planOnePhotoReel({
      analysis: fakeBeats((SONG_FRAMES / 30) * 1000),
      fps: 30,
      source: { width: 1600, height: 1067 },
      aspectRatio: s.project.settings.width / s.project.settings.height,
      outputHeight: s.project.settings.height,
      subject: null,
      caption: '',
      hasDepth: false,
      motionAmount: s.reelMotion,
      transitionRate: s.reelTransitions
    })
    return shots.map((shot) => shot.startFrame + SONG_START)
  }

  it('V1 busy: every shot on V2 at the song’s start plus its planned frame, one undo step', async () => {
    const before = state().project
    await state().buildOnePhotoReel('a')
    const shots = made(ONE_PHOTO_RULE)
    expect(shots.length).toBeGreaterThan(1)
    expect(new Set(shots.map((c) => c.trackId))).toEqual(new Set(['v2']))
    expect(shots.map((c) => c.start).sort((x, y) => x - y)).toEqual(onePhotoStarts())
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
  })

  it('the result names the lane when it is not the build track, as Beat sync’s does, and nothing when it is', async () => {
    await state().buildOnePhotoReel('a')
    const onV2 = noticeTexts().filter((t) => t.includes(' shots from one photo'))
    expect(onV2).toHaveLength(1)
    expect(onV2[0]).toMatch(/^\d+ shots from one photo on V2, \d+ framings/)
    expect(onV2[0]).not.toContain('—')
    useEditor.setState({ project: projectWith([]), notices: [] })
    await state().buildOnePhotoReel('a')
    expect(new Set(made(ONE_PHOTO_RULE).map((c) => c.trackId))).toEqual(new Set(['v1']))
    const onV1 = noticeTexts().filter((t) => t.includes(' shots from one photo'))
    expect(onV1).toHaveLength(1)
    expect(onV1[0]).toMatch(/^\d+ shots from one photo, \d+ framings/)
    expect(onV1[0]).not.toContain('—')
  })

  it('V1 and V2 busy: the added lane is part of the one step, its caption cards go above it, and a rebuild adds none', async () => {
    useEditor.setState({
      project: projectWith([clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v2', 300, 30)]),
      onePhotoCaption: 'One day in June'
    })
    const before = state().project
    await state().buildOnePhotoReel('a')
    const lanes = state().project.tracks.filter((t) => t.kind === 'video')
    const shotLane = lanes.find((t) => t.name === 'V3')!
    expect(new Set(made(ONE_PHOTO_RULE).map((c) => c.trackId))).toEqual(new Set([shotLane.id]))
    expect(made(ONE_PHOTO_RULE).map((c) => c.start).sort((x, y) => x - y)).toEqual(onePhotoStarts())
    // The caption card sits on a lane above the shots' (the topmost, climbed off the busy one).
    const cards = state().project.clips.filter((c) => c.text)
    expect(cards.length).toBeGreaterThan(0)
    const at = (id: string): number => lanes.findIndex((t) => t.id === id)
    for (const card of cards) expect(at(card.trackId)).toBeGreaterThan(at(shotLane.id))
    expect(state().past).toHaveLength(1)
    const tracksAfter = state().project.tracks.length
    state().undo()
    expect(state().project).toBe(before)
    state().redo()
    // A rebuild over its own reel: the same lanes, nothing added.
    await state().buildOnePhotoReel('a')
    expect(state().project.tracks).toHaveLength(tracksAfter)
    expect(new Set(made(ONE_PHOTO_RULE).map((c) => c.trackId))).toEqual(new Set([shotLane.id]))
  })

  it('V1 busy and a hidden V3 on top: the caption cards never go on the hidden track, they stay above the shots', async () => {
    const p = projectWith([clip('clip-a', 'a', 'v1', 0, 150)])
    const v3: Track = { id: 'v3', kind: 'video', name: 'V3', muted: false, hidden: true, locked: false }
    const at = p.tracks.findIndex((t) => t.id === 'v2') + 1
    useEditor.setState({
      project: { ...p, tracks: [...p.tracks.slice(0, at), v3, ...p.tracks.slice(at)] },
      onePhotoCaption: 'One day in June'
    })
    await state().buildOnePhotoReel('a')
    expect(new Set(made(ONE_PHOTO_RULE).map((c) => c.trackId))).toEqual(new Set(['v2']))
    const cards = state().project.clips.filter((c) => c.text)
    expect(cards.length).toBeGreaterThan(0)
    const lanes = state().project.tracks.filter((t) => t.kind === 'video')
    for (const card of cards) {
      expect(card.trackId).not.toBe('v3')
      const lane = lanes.find((t) => t.id === card.trackId)!
      expect(lane.hidden).toBe(false)
      expect(lanes.indexOf(lane)).toBeGreaterThan(lanes.findIndex((t) => t.id === 'v2'))
    }
  })

  it('a One photo Stop and then New: the stopped line is not said over the new project', async () => {
    const beats = gate<unknown>()
    forge().analyseBeats = () => beats.wait()
    const run = state().buildOnePhotoReel('a')
    await until('the beats', beats.reached)
    state().cancelReel()
    state().newProject()
    beats.open(fakeBeats(20_000))
    await run
    expect(noticeTexts()).not.toContain(REEL_STOPPED)
    expect(made(ONE_PHOTO_RULE)).toEqual([])
    // The same Stop with no New: the line is said, once (so the silence above is the project's, not the Stop's).
    const again = gate<unknown>()
    useEditor.setState({ project: projectWith([clip('clip-a', 'a', 'v1', 0, 150)]), notices: [] })
    forge().analyseBeats = () => again.wait()
    const second = state().buildOnePhotoReel('a')
    await until('the beats again', again.reached)
    state().cancelReel()
    again.open(fakeBeats(20_000))
    await second
    expect(noticeTexts()).toEqual([REEL_STOPPED])
  })

  it('a One photo build that finishes says nothing of a Stop (item 7)', async () => {
    await state().buildOnePhotoReel('a')
    expect(made(ONE_PHOTO_RULE).length).toBeGreaterThan(0)
    expect(noticeTexts()).not.toContain(REEL_STOPPED)
  })

  it('Stop during One photo’s subject bake cancels its own bake, never one already running (item 7)', async () => {
    const stopDuringBake = async (): Promise<void> => {
      const bake = gate<null>()
      useEditor.setState({ bakeParallax: () => bake.wait() })
      const run = state().buildOnePhotoReel('a')
      await until('the subject bake', bake.reached)
      state().cancelReel()
      bake.open(null)
      await run
    }
    // The build's own bake: Stop cancels it.
    await stopDuringBake()
    expect(cancelled).toEqual(['a'])
    expect(noticeTexts()).toEqual([REEL_STOPPED])
    // This photo is already baking, from elsewhere: the reel's Stop leaves that bake alone.
    cancelled = []
    useEditor.setState({ notices: [], baking: { a: { progress: null } } })
    await stopDuringBake()
    expect(cancelled).toEqual([])
    expect(noticeTexts()).toEqual([REEL_STOPPED])
  })

  it('V1 and V2 busy, Stop while the cards are made: the added track goes with the rest, and one line says so', async () => {
    const realSetText = state().setText
    useEditor.setState({
      project: projectWith([clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v2', 300, 30)]),
      onePhotoCaption: 'One day in June\nForever begins',
      setText: async (clipId, patch) => {
        await realSetText(clipId, patch)
        useEditor.setState({ reelCancelled: true })
      }
    })
    const before = state().project
    await state().buildOnePhotoReel('a')
    expect(state().project).toBe(before)
    expect(state().project.tracks).toHaveLength(before.tracks.length)
    expect(state().past).toEqual([])
    expect(noticeTexts()).toEqual([REEL_STOPPED])
  })
})

/* ------------------------------------------------------------------ item 3 */

describe('Film strip lands on a free lane as one block at the playhead (item 3)', () => {
  it('over the person’s footage at the playhead: every panel on V2 at the playhead; a rebuild replaces it there', () => {
    useEditor.setState({ playhead: 30 })
    state().buildFilmstrip()
    const panels = made(FILMSTRIP_RULE)
    expect(panels.length).toBeGreaterThan(1)
    expect(new Set(panels.map((c) => c.trackId))).toEqual(new Set(['v2']))
    expect(new Set(panels.map((c) => c.start))).toEqual(new Set([30]))
    const tracks = state().project.tracks.length
    state().buildFilmstrip()
    expect(state().project.tracks).toHaveLength(tracks)
    const again = made(FILMSTRIP_RULE)
    expect(again.some((c) => panels.some((p) => p.id === c.id))).toBe(false)
    expect(new Set(again.map((c) => c.trackId))).toEqual(new Set(['v2']))
  })

  it('a playhead past the footage keeps the strip on V1', () => {
    useEditor.setState({ playhead: 150 })
    state().buildFilmstrip()
    expect(new Set(made(FILMSTRIP_RULE).map((c) => c.trackId))).toEqual(new Set(['v1']))
  })

  it('V1 and V2 busy at the playhead: one track added; at the ceiling, the one line and nothing written', () => {
    useEditor.setState({ project: projectWith([clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v2', 0, 150)]), playhead: 10 })
    state().buildFilmstrip()
    const lane = state().project.tracks.find((t) => t.name === 'V3')
    expect(lane).toBeDefined()
    expect(new Set(made(FILMSTRIP_RULE).map((c) => c.trackId))).toEqual(new Set([lane!.id]))

    const tracks: Track[] = Array.from({ length: MAX_TRACKS }, (_, i): Track => ({ id: `v${i + 1}`, kind: 'video', name: `V${i + 1}`, muted: false, hidden: false, locked: false }))
    useEditor.setState({ project: { ...projectWith(tracks.map((t) => clip(`busy-${t.id}`, 'a', t.id, 0, 300))), tracks }, notices: [], past: [] })
    const before = state().project
    state().buildFilmstrip()
    expect(state().project).toBe(before)
    expect(noticeTexts()).toEqual([FILMSTRIP_NO_LANE])
  })
})

/* ------------------------------------------------------- items 7, 8, 9, 16 */

describe('Stop during depth (item 7)', () => {
  it('the earlier reel is untouched, nothing is written, one line says so, and only the reel’s own bake is cancelled', async () => {
    await state().buildReel()
    const earlier = made(REEL_RULE).map((c) => c.id)
    expect(earlier.length).toBeGreaterThan(0)
    const past = state().past.length
    useEditor.setState({ notices: [], reelParallax: true, bakeParallax: real.bakeParallax })
    // A bake of another photo that the build did not start: its Stop is not for it.
    useEditor.setState({ baking: { elsewhere: { progress: null } } })
    const bake = gate<unknown>()
    const asked: string[] = []
    forge().bakeParallax = ({ assetId }: { assetId: string }) => {
      asked.push(assetId)
      return bake.wait()
    }
    const run = state().buildReel()
    await until('the first bake', bake.reached)
    state().cancelReel()
    bake.fail(new Error('Cancelled'))
    await run
    expect(asked).toEqual(['a'])
    expect(cancelled).toEqual(['a'])
    expect(made(REEL_RULE).map((c) => c.id)).toEqual(earlier)
    expect(state().past).toHaveLength(past)
    expect(noticeTexts()).toEqual([REEL_STOPPED])
    expect(state().reelBuilding).toBe(false)
  })

  it('Stop while the beats are read: nothing is written and the line is said once', async () => {
    const beats = gate<unknown>()
    forge().analyseBeats = () => beats.wait()
    const before = state().project
    const run = state().buildReel()
    await until('the beats', beats.reached)
    state().cancelReel()
    beats.open(fakeBeats(20_000))
    await run
    expect(state().project).toBe(before)
    expect(noticeTexts()).toEqual([REEL_STOPPED])
  })

  it('a Stop and then New: the stopped line is not said over the new project', async () => {
    const beats = gate<unknown>()
    forge().analyseBeats = () => beats.wait()
    const run = state().buildReel()
    await until('the beats', beats.reached)
    state().cancelReel()
    state().newProject()
    beats.open(fakeBeats(20_000))
    await run
    expect(noticeTexts()).not.toContain(REEL_STOPPED)
    expect(made(REEL_RULE)).toEqual([])
  })

  /*
   * Round 10, item 10.21: Stop was read only once the wait had ended by
   * itself. These answers never come, so nothing here awaits the build before
   * it is seen to be over.
   */
  describe.each([
    ['Beat sync', (): Promise<unknown> => state().buildReel()],
    ['One photo', (): Promise<unknown> => state().buildOnePhotoReel('a')]
  ] as const)('%s, while the music is analysed for as long as it likes (item 10.21)', (_name, build) => {
    it('Stop ends the build at once: nothing written, the one line said once', async () => {
      const beats = gate<unknown>()
      forge().analyseBeats = () => beats.wait()
      const before = state().project
      const run = build()
      await until('the beats', beats.reached)
      state().cancelReel()
      for (let i = 0; i < 5; i++) await tick()
      expect(state().reelBuilding).toBe(false)
      expect(state().reelMaker).toBeNull()
      await run
      expect(state().project).toBe(before)
      expect(state().past).toEqual([])
      expect(noticeTexts()).toEqual([REEL_STOPPED])
      // The reading failing afterwards, unheard, says nothing more.
      beats.fail(new Error("Error invoking remote method 'beats': Error: too late"))
      for (let i = 0; i < 5; i++) await tick()
      expect(noticeTexts()).toEqual([REEL_STOPPED])
    })

    it('a new build straight after is its own: the first one’s late answer changes nothing, and its own Stop still works', async () => {
      const first = gate<unknown>()
      const second = gate<unknown>()
      const third = gate<unknown>()
      const waits = [first, second, third]
      forge().analyseBeats = () => waits.shift()!.wait()
      const stopped = build()
      await until('the first beats', first.reached)
      state().cancelReel()
      await stopped
      const next = build()
      await until('the second beats', second.reached)
      const before = state().project
      first.open(fakeBeats(20_000))
      for (let i = 0; i < 5; i++) await tick()
      expect(state().project).toBe(before)
      expect(state().reelBuilding).toBe(true)
      second.open(fakeBeats(20_000))
      await next
      expect(state().project).not.toBe(before)
      expect(noticeTexts().filter((t) => t === REEL_STOPPED)).toHaveLength(1)
      const last = build()
      await until('the third beats', third.reached)
      state().cancelReel()
      for (let i = 0; i < 5; i++) await tick()
      expect(state().reelBuilding).toBe(false)
      await last
    })
  })

  it('a build that finishes says nothing of a Stop', async () => {
    await state().buildReel()
    expect(noticeTexts()).not.toContain(REEL_STOPPED)
  })
})

describe('only the photos used are baked, and the result counts them (item 8)', () => {
  it('twelve photos and a short song: the bakes are the photos the plan uses, and the line says how many of the twelve', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => photo(`p${String(i).padStart(2, '0')}`))
    // A 4 s song: fewer shots than photos.
    useEditor.setState({
      project: { ...emptyProject(), assets: [...twelve, SONG], clips: [clip('clip-song', 'song', 'a1', 0, 120)] },
      reelParallax: true
    })
    const used = reelPhotos(twelve, fakeBeats(4000), { fps: 30, motionAmount: state().reelMotion, transitionRate: state().reelTransitions, lyrics: [] })
    expect(used.length).toBeGreaterThan(1)
    expect(used.length).toBeLessThan(12)
    const asked: string[] = []
    useEditor.setState({
      bakeParallax: async (assetId: string) => {
        asked.push(assetId)
        return null
      }
    })
    await state().buildReel()
    expect(asked).toEqual(used)
    const built = noticeTexts().find((t) => t.startsWith('Built '))
    expect(built).toContain(`, ${used.length} of 12 photos used, `)
  })
})

describe('one depth notice for the reel (item 9)', () => {
  const FLAT = { width: 1600, height: 1067, separated: false, spread: 0, subject: false, layers: [], reason: 'this photo is too flat to separate' }

  beforeEach(() => {
    useEditor.setState({ reelParallax: true, bakeParallax: real.bakeParallax })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('a bake that fails: asked once, one notice with the plain reason, and the reel is built without depth', async () => {
    const err = new Error("Error invoking remote method 'depth:bake': Error: The AI helper is not installed")
    const asked: string[] = []
    forge().bakeParallax = async ({ assetId }: { assetId: string }) => {
      asked.push(assetId)
      throw err
    }
    await state().buildReel()
    expect(asked).toEqual(['a'])
    const depth = noticeTexts().filter((t) => t.startsWith(DEPTH_FAILED))
    expect(depth).toEqual([`${DEPTH_FAILED} ${plainError(err)}`])
    // No notice of the bake's own beside it.
    expect(noticeTexts().filter((t) => !t.startsWith('Built '))).toEqual(depth)
    const built = noticeTexts().find((t) => t.startsWith('Built '))!
    expect(built).toContain(', without depth, ')
    expect(built).not.toContain('no photo had enough depth')
    expect(made(REEL_RULE).length).toBeGreaterThan(0)
  })

  it('every photo flat: one notice counting them, none of the per-photo reasons, and the old depth note', async () => {
    const asked: string[] = []
    forge().bakeParallax = async ({ assetId }: { assetId: string }) => {
      asked.push(assetId)
      return FLAT
    }
    await state().buildReel()
    expect(asked).toEqual(['a', 'b', 'c'])
    expect(noticeTexts().filter((t) => !t.startsWith('Built '))).toEqual([depthFlatLine(3, 3)])
    expect(depthFlatLine(3, 3)).toBe('3 of 3 photos are too flat to separate, so they keep the ordinary move.')
    expect(noticeTexts().find((t) => t.startsWith('Built '))).toContain(', no photo had enough depth to separate, ')
  })

  it('every bake worked and the photos separated, but Motion is 0 so no shot moves with depth: nothing is said of depth', async () => {
    const SEPARATED = { width: 1600, height: 1067, separated: true, spread: 0.6, subject: false, layers: [{ file: '/far.png', index: 0, depth: 0, coverage: 1 }, { file: '/near.png', index: 1, depth: 1, coverage: 0.4 }] }
    forge().bakeParallax = async () => SEPARATED
    useEditor.setState({ reelMotion: 0 })
    await state().buildReel()
    const built = noticeTexts().find((t) => t.startsWith('Built '))!
    // The case is real: the bakes separated, and no shot moves.
    expect(Object.values(state().project.parallax ?? {}).every((b) => b.separated)).toBe(true)
    expect(made(REEL_RULE).every((c) => !c.motion)).toBe(true)
    expect(built).not.toMatch(/depth/)
    expect(built).toMatch(/ with transitions, 120 BPM$/)
    // The same build with one photo flat beside the separated ones: still nothing of depth.
    useEditor.setState({ notices: [], project: projectWith([clip('clip-a', 'a', 'v1', 0, 150)]) })
    forge().bakeParallax = async ({ assetId }: { assetId: string }) => (assetId === 'b' ? FLAT : SEPARATED)
    await state().buildReel()
    expect(noticeTexts().find((t) => t.startsWith('Built '))).not.toMatch(/depth/)
  })

  it('a photo already baking counts as not baked, not as flat', async () => {
    useEditor.setState({ baking: { a: { progress: null } } })
    forge().bakeParallax = async () => FLAT
    await state().buildReel()
    expect(noticeTexts().filter((t) => !t.startsWith('Built '))).toEqual([depthFlatLine(2, 3)])
    const built = noticeTexts().find((t) => t.startsWith('Built '))!
    expect(built).toContain(', without depth, ')
    expect(built).not.toContain('no photo had enough depth')
  })

  it('a bake asked for with no report (One photo’s) still says each itself, as before', async () => {
    forge().bakeParallax = async () => FLAT
    await state().bakeParallax('a')
    expect(noticeTexts()).toEqual(['this photo is too flat to separate'])
    const err = new Error('The AI helper is not installed')
    forge().bakeParallax = async () => {
      throw err
    }
    useEditor.setState({ notices: [] })
    await state().bakeParallax('b')
    expect(noticeTexts()).toEqual([plainError(err)])
  })

  it('with a report, a file that is gone or is not a photo: null and no notice; without one, the notice as before', async () => {
    const asked: string[] = []
    forge().bakeParallax = async ({ assetId }: { assetId: string }) => {
      asked.push(assetId)
      return FLAT
    }
    const failed: string[] = []
    const report = { failed: (plain: string) => failed.push(plain) }
    expect(await state().bakeParallax('song', report)).toBeNull()
    expect(await state().bakeParallax('gone', report)).toBeNull()
    expect(noticeTexts()).toEqual([])
    expect(failed).toEqual([])
    expect(asked).toEqual([])
    expect(await state().bakeParallax('song')).toBeNull()
    expect(noticeTexts()).toEqual(['Parallax works on photos'])
  })
})

describe('the depth count (item 16)', () => {
  it('reads 1 of n while the first photo bakes', async () => {
    useEditor.setState({ reelParallax: true })
    const bake = gate<null>()
    const stages: (string | null)[] = []
    useEditor.setState({
      bakeParallax: () => {
        stages.push(state().reelStage)
        return bake.wait()
      }
    })
    const run = state().buildReel()
    await until('the first bake', bake.reached)
    expect(state().reelStage).toBe('depth 1/3')
    bake.open(null)
    await run
    expect(stages).toEqual(['depth 1/3', 'depth 2/3', 'depth 3/3'])
  })
})

/* ------------------------------------------------------------------ beat sync with videos, the photo reels */

describe('a reel begins with its song, not at its first beat', () => {
  const MAKERS = [
    ['Beat sync', REEL_RULE, () => state().buildReel()],
    ['One photo', ONE_PHOTO_RULE, () => state().buildOnePhotoReel('a')]
  ] as const

  /** The same steady song, with its first beat at `from`. */
  const beginningAt = (from: number, over: Partial<MusicAnalysis> = {}): MusicAnalysis => {
    const song = fakeBeats((SONG_FRAMES / 30) * 1000)
    const beats = song.beats.map((ms) => ms + from).filter((ms) => ms < song.durationMs)
    return { ...song, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], sections: [], ...over }
  }
  const inOrder = (rule: string): Clip[] => made(rule).sort((a, b) => a.start - b.start)

  it.each(MAKERS)('%s: the first picture is there from the song’s first frame, and the others are on their beats', async (_, rule, build) => {
    forge().analyseBeats = async () => beginningAt(570)
    await build()
    const shots = inOrder(rule)
    // Beats at 570 ms, 2570 ms: the screen was black for the first 17 frames.
    expect(shots.slice(0, 3).map((c) => c.start)).toEqual([SONG_START, SONG_START + 77, SONG_START + 137])
    // It goes on under the transition into the second.
    expect(shots[0].duration).toBeGreaterThanOrEqual(77)
    expect(shots.at(-1)!.start + shots.at(-1)!.duration).toBe(SONG_START + SONG_FRAMES)
  })

  it.each(MAKERS)('%s: an opening of seven seconds without a beat is no single picture', async (_, rule, build) => {
    forge().analyseBeats = async () => beginningAt(7000, { attacks: [{ ms: 2500, strength: 0.8 }] })
    await build()
    expect(inOrder(rule).slice(0, 4).map((c) => c.start - SONG_START)).toEqual([0, 75, 140, 210])
  })

  it.each(MAKERS)('%s: a song that is played faster is read as far as it plays, and cut where it is heard', async (_, rule, build) => {
    const asked: unknown[] = []
    forge().analyseBeats = async (path: string, range: { startMs: number; endMs: number }) => {
      asked.push([path, range])
      return { ...fakeBeats(range.endMs - range.startMs), drops: [], sections: [], tiers: [] }
    }
    const project = projectWith([])
    useEditor.setState({ project: { ...project, clips: project.clips.map((c) => ({ ...c, inPoint: 30, duration: 480, speed: 1.25 })) } })
    await build()
    // Sixteen seconds on the timeline are twenty of the file.
    expect(asked).toEqual([['/m/song.wav', { startMs: 1000, endMs: 21_000 }]])
    const shots = inOrder(rule)
    // 120 beats a minute are 150 now: a bar is 48 frames.
    expect(shots.map((c) => c.start - SONG_START)).toEqual(Array.from({ length: 10 }, (_, i) => i * 48))
    expect(shots.at(-1)!.start + shots.at(-1)!.duration).toBe(SONG_START + 480)
    expect(noticeTexts().some((t) => t.includes(', 150 BPM'))).toBe(true)
  })

  it('and a word is cut on where it is sung then', async () => {
    useEditor.setState({ reelLyrics: true })
    forge().splitStems = async () => ({ voice: '/m/voice.wav' })
    forge().transcribe = async () => ({ words: [{ text: 'back', startMs: 11_500, endMs: 11_900 }] })
    const project = projectWith([])
    useEditor.setState({ project: { ...project, clips: project.clips.map((c) => ({ ...c, inPoint: 30, duration: 480, speed: 1.25 })) } })
    await state().buildReel()
    // 10.5 s into the part that is played, at 1.25 times its speed.
    expect(inOrder(REEL_RULE).find((c) => c.generatedBy?.reason.includes('back'))?.start).toBe(SONG_START + 252)
    expect(noticeTexts().some((t) => / over 16\.0s,/.test(t))).toBe(true)
  })
})

/* ------------------------------------------------------------------ item 10 */

describe('Cut to the words (item 10)', () => {
  beforeEach(() => {
    useEditor.setState({ reelLyrics: true })
    forge().splitStems = async () => ({ voice: '/m/voice.wav' })
  })

  it('Stop cancels the reading of the words under the build’s key, builds nothing, and says the one line', async () => {
    const heard = gate<unknown>()
    forge().transcribe = () => heard.wait()
    const before = state().project
    const run = state().buildReel()
    await until('the words', heard.reached)
    state().cancelReel()
    expect(transcribeCancels).toEqual(['lyrics:song'])
    heard.fail(new Error("Error invoking remote method 'asr:transcribe': Error: Cancelled"))
    await run
    expect(state().project).toBe(before)
    expect(noticeTexts()).toEqual([REEL_STOPPED])
    // The key is the build's only while it reads: a later Stop cancels no transcription.
    state().cancelReel()
    expect(transcribeCancels).toEqual(['lyrics:song'])
  })

  it('Stop while the song is split, for as long as that takes: over at once, no words asked for, the one line (item 10.21)', async () => {
    const split = gate<unknown>()
    forge().splitStems = () => split.wait()
    const transcribe = vi.fn()
    forge().transcribe = transcribe
    const before = state().project
    const run = state().buildReel()
    await until('the split', split.reached)
    expect(state().reelStage).toBe('splitting the song')
    state().cancelReel()
    for (let i = 0; i < 5; i++) await tick()
    expect(state().reelBuilding).toBe(false)
    await run
    split.open({ voice: '/m/voice.wav' })
    for (let i = 0; i < 5; i++) await tick()
    expect(transcribe).not.toHaveBeenCalled()
    expect(state().project).toBe(before)
    expect(noticeTexts()).toEqual([REEL_STOPPED])
  })

  it('a reading that fails: the reel is cut on the beats, and the line carries the plain reason, never logged as a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const err = new Error("Error invoking remote method 'asr:transcribe': Error: The AI helper is not installed")
    forge().transcribe = async () => {
      throw err
    }
    await state().buildReel()
    expect(made(REEL_RULE).length).toBeGreaterThan(0)
    expect(noticeTexts()).toContain(`${LYRICS_FAILED} ${plainError(err)}`)
    expect(noticeTexts().some((t) => t.includes('—'))).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it('the reading’s progress reaches the reel’s bar for its own key, only while the reel builds', async () => {
    const heard = gate<unknown>()
    forge().transcribe = () => heard.wait()
    const run = state().buildReel()
    await until('the words', heard.reached)
    state().setTranscribeProgress('lyrics:song', 0.4)
    expect(state().reelProgress).toBe(0.4)
    // Session state only: the reel's maker and progress stay out of the project.
    expect(state().reelMaker).toBe('Beat sync')
    expect(sessionInProject()).toEqual([])
    // Another file's progress is not the reel's.
    state().setTranscribeProgress('song', 0.9)
    expect(state().reelProgress).toBe(0.4)
    heard.open({ words: [] })
    await run
    expect(state().reelProgress).toBeNull()
    state().setTranscribeProgress('lyrics:song', 0.7)
    expect(state().reelProgress).toBeNull()
  })
})

/* ------------------------------------------------------------------ item 20 */

describe('the chosen photo is the store’s, per tool (item 20)', () => {
  it('is kept per tool, forgotten with its file, and on New and Open', () => {
    const before = state().project
    state().setChosenPhoto('grid-split', 'b')
    state().setChosenPhoto('one-photo', 'c')
    expect(state().chosenPhoto).toEqual({ 'grid-split': 'b', 'one-photo': 'c' })
    // Session state only (D25): the project, its dirt and its undo are untouched.
    expect(state().project).toBe(before)
    expect(sessionInProject()).toEqual([])
    expect(state().dirty).toBe(false)
    expect(state().past).toEqual([])
    // b has no clip on the timeline: taken out at once.
    state().removeAsset('b')
    expect(state().project.assets.some((a) => a.id === 'b')).toBe(false)
    expect(state().chosenPhoto).toEqual({ 'one-photo': 'c' })
    state().newProject()
    expect(state().chosenPhoto).toEqual({})
    state().setChosenPhoto('grid-split', 'z')
    state().loadProject({ ...emptyProject(), name: 'Other' }, '/projects/other.forge', [])
    expect(state().chosenPhoto).toEqual({})
  })
})
