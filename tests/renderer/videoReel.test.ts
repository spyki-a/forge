import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { ON_THE_BIGGEST_HIT, REEL_RULE, planReel } from '@shared/automation/reel'
import { reelFiles } from '@shared/automation/reelItems'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { TRANSITIONS } from '@shared/transitions/registry'
import type { VideoCutsProgress, VideoCutsRequest } from '@shared/videoCuts'
import { useCatalog } from '../../src/renderer/src/catalog'
import { REEL_BEATS_UNREAD, REEL_NO_LANE, REEL_STOPPED, useEditor } from '../../src/renderer/src/store'
import { madeSong } from '../madeReels'

/*
 * A beat-synced reel with videos in it, built through the store with a
 * stand-in for main: what is asked in which order, what a Stop and a failure
 * leave, and what one press writes.
 */

const video = (id: string, seconds: number, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/v/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: Math.round(seconds * 30), width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10, ...over
})
const photo = (id: string): MediaAsset => ({ ...video(id, 5), path: `/p/${id}.jpg`, kind: 'image', fps: null, hasAudio: false })
const SONG: MediaAsset = { ...video('song', 60), path: '/m/song.wav', kind: 'audio', width: null, height: null, hasVideo: false }
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})

const FILES = [video('A', 20), photo('p'), video('B', 15), photo('q'), video('C', 30)]
/** The song begins at frame 60 and runs 24 s. */
const projectOf = (assets: MediaAsset[] = FILES, song: Partial<Clip> = {}): Project => ({
  ...emptyProject(), assets: [...assets, SONG], clips: [clip('the-song', 'song', 'a1', 60, 720, song)]
})

const state = useEditor.getState
const real = useEditor.getState()
const pieces = (): Clip[] => state().project.clips.filter((c) => c.generatedBy?.rule === REEL_RULE).sort((a, b) => a.start - b.start)
const told = (): string[] => state().notices.map((n) => n.text)

interface Main {
  asked: string[]
  looked: VideoCutsRequest[]
  stopped: string[]
  progress: ((p: VideoCutsProgress) => void) | null
  beats: (path: string, range: { startMs: number; endMs: number }) => Promise<MusicAnalysis>
  look: (request: VideoCutsRequest) => Promise<number[]>
}
let main: Main

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
async function until(what: string, reached: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (reached()) return
    await tick()
  }
  throw new Error(`the store never reached ${what}`)
}
const never = <T,>(): Promise<T> => new Promise<T>(() => undefined)

beforeEach(() => {
  main = {
    asked: [], looked: [], stopped: [], progress: null,
    beats: async (_path, { startMs, endMs }) => madeSong({ seconds: (endMs - startMs) / 1000, bpm: 120, seed: 3 }),
    look: async () => []
  }
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: (path: string, range: { startMs: number; endMs: number }) => {
        main.asked.push('song')
        return main.beats(path, range)
      },
      findVideoCuts: (request: VideoCutsRequest) => {
        main.asked.push(request.path)
        main.looked.push(request)
        return main.look(request)
      },
      cancelVideoCuts: async (id: string) => void main.stopped.push(id),
      onVideoCutsProgress: (cb: (p: VideoCutsProgress) => void) => {
        main.progress = cb
        return () => (main.progress = null)
      },
      clearTitleFrames: async () => undefined
    }
  })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  useCatalog.setState({ transitions: TRANSITIONS } as never)
  useEditor.setState({
    project: projectOf(), projectPath: null, dirty: false, selectedClipId: null, selectedClipIds: [], playhead: 0, past: [], future: [], notices: [],
    baking: {}, transcribing: {}, reelBuilding: false, reelMaker: null, reelCancelled: false, reelStage: null, reelProgress: null, reelParallax: false, reelLyrics: false,
    reelMotion: real.reelMotion, reelTransitions: real.reelTransitions, videoCuts: {}, reelTold: null
  })
})
afterEach(() => {
  useCatalog.setState(useCatalog.getInitialState())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Build', () => {
  it('reads the song first, then looks through each video, and lays the pieces under the song in one step', async () => {
    const before = state().project
    await state().buildReel()
    expect(main.asked).toEqual(['song', '/v/A.mp4', '/v/B.mp4', '/v/C.mp4'])
    expect(main.looked[0]).toMatchObject({ durationMs: 20_000, fps: 30 })
    const clips = pieces()
    expect(clips[0].start).toBe(60)
    expect(clips.at(-1)!.start + clips.at(-1)!.duration).toBe(780)
    for (const [i, c] of clips.entries()) if (i > 0 && !c.transitionIn) expect(c.start, String(i)).toBe(clips[i - 1].start + clips[i - 1].duration)
    expect(new Set(clips.map((c) => c.assetId))).toEqual(new Set(['A', 'p', 'B', 'q', 'C']))
    expect([clips[0].assetId, clips.at(-1)!.assetId]).toEqual(['A', 'C'])
    expect(state().past).toHaveLength(1)
    expect(told().at(-1)).toMatch(/^Built \d+ shots over 24\.0s, 3 of 3 videos and 2 of 2 photos used, 120 BPM$/)
    expect([state().reelBuilding, state().reelStage, state().reelProgress]).toEqual([false, null, null])
    state().undo()
    expect(state().project).toEqual(before)
    state().redo()
    expect(pieces()).toHaveLength(clips.length)
  })

  it('only the song is heard, and a piece in the Trimmer’s hand is as loud as it was', async () => {
    await state().buildReel()
    for (const c of pieces()) expect([c.muted, c.volume], c.assetId).toEqual([c.assetId === 'p' || c.assetId === 'q' ? undefined : true, 1])
  })

  it('no piece holds a cut that was found, though it is told in ms', async () => {
    main.look = async ({ path }) => (path.includes('C') ? [4000, 9500, 16_000, 21_100] : [])
    state().setReelPace('fast')
    await state().buildReel()
    const own = pieces().filter((c) => c.assetId === 'C')
    expect(own.length).toBeGreaterThan(2)
    for (const c of own) for (const cut of [120, 285, 480, 633]) expect(cut >= c.inPoint + c.duration + 2 || cut <= c.inPoint - 2, `${c.inPoint}`).toBe(true)
  })

  it('a second build asks for no video again, takes the same track and no more', async () => {
    await state().buildReel()
    const first = pieces()
    await state().buildReel()
    expect(main.asked.filter((what) => what !== 'song')).toHaveLength(3)
    expect(pieces()).toHaveLength(first.length)
    expect(new Set(pieces().map((c) => c.trackId))).toEqual(new Set(first.map((c) => c.trackId)))
    expect(state().past).toHaveLength(2)
  })

  it('a clip of the person’s under the song: the reel goes on a track above it, and says so', async () => {
    useEditor.setState({ project: { ...projectOf(), clips: [...projectOf().clips, clip('mine', 'A', 'v1', 100, 300)] } })
    await state().buildReel()
    expect(new Set(pieces().map((c) => c.trackId))).toEqual(new Set(['v2']))
    expect(state().project.clips.find((c) => c.id === 'mine')).toMatchObject({ start: 100, duration: 300 })
    expect(told().at(-1)).toContain(' on V2 over ')
  })

  it('pace and frame are the project’s: Fast has more pieces than Calm, and the whole picture is not cut', async () => {
    const count = async (pace: 'calm' | 'fast'): Promise<number> => {
      state().setReelPace(pace)
      await state().buildReel()
      return pieces().length
    }
    expect(await count('fast')).toBeGreaterThan((await count('calm')) * 1.5)
    expect(pieces().every((c) => c.transform.fit === 'cover')).toBe(true)
    state().setReelWhole(true)
    await state().buildReel()
    expect(pieces().filter((c) => c.assetId === 'p' || c.assetId === 'A').every((c) => c.transform.fit === undefined)).toBe(true)
    expect(state().past).toHaveLength(3)
  })

  it('beside a video every cut is plain', async () => {
    state().setReelTransitions(1)
    await state().buildReel()
    const clips = pieces()
    const still = (i: number): boolean => ['p', 'q'].includes(clips[i].assetId)
    for (const [i, c] of clips.entries()) if (c.transitionIn) expect(still(i) && still(i - 1), String(i)).toBe(true)
  })

  it('a song that plays faster is cut where it is heard then', async () => {
    main.beats = async () => ({ ...madeSong({ seconds: 48, bpm: 100, seed: 5 }), hits: [{ ms: 20_000, strength: 1, sharp: true, quietMs: 1000 }] })
    useEditor.setState({ project: projectOf(FILES, { duration: 720, speed: 2 }) })
    await state().buildReel()
    const [biggest] = pieces().filter((c) => c.generatedBy!.reason === ON_THE_BIGGEST_HIT)
    // At 10 s of the film, which begins at frame 60.
    expect(biggest.start - 60).toBeGreaterThanOrEqual(299)
    expect(biggest.start - 60).toBeLessThanOrEqual(300)
  })

  it('a song that posters ended is cut to where it went before them (V19)', async () => {
    useEditor.setState({ project: projectOf(FILES, { duration: 300, fadeOut: 60, postersEnd: { at: 10, was: 24, fade: 0 } as unknown as Clip['postersEnd'] }) })
    await state().buildReel()
    expect(pieces().at(-1)!.start + pieces().at(-1)!.duration).toBe(780)
    expect(state().project.clips.find((c) => c.id === 'the-song')).toMatchObject({ duration: 720 })
    expect(state().past).toHaveLength(1)
  })
})

describe('Stop', () => {
  it('while a video is looked through: main is told, nothing is placed, and it is said once', async () => {
    main.look = ({ path }) => (path.includes('B') ? never() : Promise.resolve([]))
    const before = state().project
    const build = state().buildReel()
    await until('the second video', () => main.looked.length === 2)
    expect(state().reelStage).toBe('looking through video 2 of 3')
    main.progress!({ id: main.looked[1].id, done: 0.4 })
    expect(state().reelProgress).toBe(0.4)
    main.progress!({ id: 'another', done: 0.9 })
    expect(state().reelProgress).toBe(0.4)
    state().cancelReel()
    await build
    expect(main.stopped).toEqual([main.looked[1].id])
    expect(state().project).toBe(before)
    expect(told()).toEqual([REEL_STOPPED])
    expect([state().reelBuilding, state().reelStage, state().reelProgress, main.progress]).toEqual([false, null, null, null])
    // The one that was looked through is known, and is not asked for again.
    main.look = async () => []
    await state().buildReel()
    expect(main.looked.map((r) => r.path)).toEqual(['/v/A.mp4', '/v/B.mp4', '/v/B.mp4', '/v/C.mp4'])
  })

  it('while the song is read: no video is looked through', async () => {
    main.beats = () => never()
    const build = state().buildReel()
    await until('the song', () => main.asked.length === 1)
    state().cancelReel()
    await build
    expect(main.looked).toEqual([])
    expect(told()).toEqual([REEL_STOPPED])
  })
})

describe('what goes wrong', () => {
  it('no beats: said at once, before any video is looked through', async () => {
    main.beats = async () => Promise.reject(new Error('no'))
    await state().buildReel()
    expect(main.looked).toEqual([])
    expect(told()).toEqual([REEL_BEATS_UNREAD])
    expect(pieces()).toEqual([])
  })

  it('a video that cannot be looked through is one take, is said, and is asked for again next time', async () => {
    main.look = async ({ path }) => (path.includes('B') ? Promise.reject(new Error('/v/B.mp4: broken')) : [])
    await state().buildReel()
    expect(new Set(pieces().map((c) => c.assetId))).toContain('B')
    expect(state().reelTold!.clip).toBe(pieces()[0].id)
    expect(state().reelTold!.lines).toEqual(['1 video could not be looked through, so a piece may hold a cut of its own.'])
    // Its name stays out of the log.
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('B.mp4')
    await state().buildReel()
    expect(main.looked.filter((r) => r.path === '/v/B.mp4')).toHaveLength(2)
  })

  it('one over three minutes is not looked through', async () => {
    useEditor.setState({ project: projectOf([video('A', 181), video('B', 10)]) })
    await state().buildReel()
    expect(main.looked.map((r) => r.path)).toEqual(['/v/B.mp4'])
    expect(pieces().length).toBeGreaterThan(5)
  })

  it('another project opened meanwhile gets nothing, and the other videos are not looked through', async () => {
    let answer: (cuts: number[]) => void = () => undefined
    main.look = () => new Promise((done) => (answer = done))
    const build = state().buildReel()
    await until('the first video', () => main.looked.length === 1)
    const other = projectOf([photo('z')])
    useEditor.setState((s) => ({ project: other, projectGeneration: s.projectGeneration + 1 }))
    answer([])
    await build
    expect(main.looked).toHaveLength(1)
    expect(state().project).toBe(other)
  })

  it('a file that is taken out while it builds is not in the reel', async () => {
    let answer: (cuts: number[]) => void = () => undefined
    main.look = ({ path }) => (path.includes('A') ? new Promise((done) => (answer = done)) : Promise.resolve([]))
    const build = state().buildReel()
    await until('the first video', () => main.looked.length === 1)
    state().update((p) => ({ ...p, assets: p.assets.filter((a) => a.id !== 'B') }))
    answer([])
    await build
    expect(pieces().length).toBeGreaterThan(3)
    expect(pieces().some((c) => c.assetId === 'B')).toBe(false)
  })

  it('every video track is taken and no more can be added: said, and nothing is changed', async () => {
    const full = projectOf()
    const tracks = Array.from({ length: 64 }, (_, i) => ({ ...full.tracks.find((t) => t.kind === 'video')!, id: `v${i + 1}`, name: `V${i + 1}` }))
    const crowded = { ...full, tracks: [...tracks, ...full.tracks.filter((t) => t.kind === 'audio')], clips: [...full.clips, ...tracks.map((t) => clip(`on-${t.id}`, 'A', t.id, 0, 900))] }
    useEditor.setState({ project: crowded })
    await state().buildReel()
    expect(told()).toEqual([REEL_NO_LANE])
    expect(state().project).toBe(crowded)
  })

  it('only a video that is too short: its line, and no build', async () => {
    useEditor.setState({ project: projectOf([video('A', 1 / 30)]) })
    await state().buildReel()
    expect(pieces()).toEqual([])
    expect(told()).toHaveLength(1)
  })
})

describe('the choice', () => {
  it('is no step of undo, and an undo of the reel leaves it', async () => {
    await state().buildReel()
    state().pressReelFile('p')
    state().setReelPace('fast')
    expect(state().past).toHaveLength(1)
    expect(state().dirty).toBe(true)
    state().undo()
    expect(pieces()).toEqual([])
    expect(state().project.beatReel).toMatchObject({ off: ['p'], pace: 'fast' })
    state().redo()
    expect(pieces().length).toBeGreaterThan(3)
    expect(state().project.beatReel).toMatchObject({ off: ['p'], pace: 'fast' })
  })

  it('what is out is not in the film, and the first is the first', async () => {
    state().takeReelFilesOut()
    await state().buildReel()
    expect(told()).toEqual(['Nothing is in your reel'])
    for (const id of ['C', 'p', 'A']) state().pressReelFile(id)
    await state().buildReel()
    expect([pieces()[0].assetId, pieces().at(-1)!.assetId]).toEqual(['C', 'A'])
    expect(new Set(pieces().map((c) => c.assetId))).toEqual(new Set(['C', 'p', 'A']))
    expect(main.looked.map((r) => r.path)).toEqual(['/v/C.mp4', '/v/A.mp4'])
    state().putReelFilesIn()
    expect(reelFiles(state().project).on.map((a) => a.id)).toEqual(['C', 'p', 'A', 'B', 'q'])
  })

  it('a file taken out of the project leaves it; Undo brings the file back to its place', () => {
    for (const id of ['A', 'p']) state().pressReelFile(id)
    const order = (): string[] => reelFiles(state().project).on.map((a) => a.id)
    expect(order()).toEqual(['B', 'q', 'C'])
    state().removeAsset('q')
    expect(state().project.beatReel!.on).toEqual(['B', 'C'])
    state().undo()
    expect(order()).toEqual(['B', 'q', 'C'])
  })
})

describe('no video in it', () => {
  it('the photos go the road they always went, in the order of their numbers, and no video is looked through', async () => {
    const photos = ['a', 'b', 'c', 'd'].map(photo)
    useEditor.setState({ project: projectOf([...photos, video('A', 20)]) })
    state().pressReelFile('A')
    state().pressReelFile('a')
    state().pressReelFile('a')
    await state().buildReel()
    expect(main.looked).toEqual([])
    const order = ['b', 'c', 'd', 'a'].map((id) => photos.find((p) => p.id === id)!)
    const shots = planReel(order, madeSong({ seconds: 24, bpm: 120, seed: 3 }), { fps: 30, motionAmount: real.reelMotion, transitionRate: real.reelTransitions })
    expect(pieces().map((c) => c.assetId)).toEqual(shots.map((s) => s.assetId))
    expect(pieces().map((c) => c.start)).toEqual(shots.map((s, i) => (i === 0 ? 60 : s.startFrame + 60)))
    expect(pieces().every((c) => c.transform.fit === undefined && c.muted === undefined)).toBe(true)
    expect(told().at(-1)).toMatch(/4 of 4 photos used, \d+ with transitions, 120 BPM$/)
    expect(state().reelTold).toBeNull()
  })
})
