import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { ON_THE_BIGGEST_HIT, REEL_RULE, planReel } from '@shared/automation/reel'
import { reelFiles, withRoom } from '@shared/automation/reelItems'
import { linesBefore } from '@shared/automation/reelLines'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { TRANSITIONS } from '@shared/transitions/registry'
import type { VideoCutsProgress, VideoCutsRequest, VideoLook } from '@shared/videoCuts'
import { useCatalog } from '../../src/renderer/src/catalog'
import { REEL_BEATS_UNREAD, REEL_NO_LANE, REEL_SONG_CHANGED, REEL_STOPPED, useEditor } from '../../src/renderer/src/store'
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
  /** Where a file's picture ends, in ms. */
  ends: (path: string) => number | null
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
    look: async () => [],
    ends: () => null
  }
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: (path: string, range: { startMs: number; endMs: number }) => {
        main.asked.push('song')
        return main.beats(path, range)
      },
      findVideoCuts: async (request: VideoCutsRequest): Promise<VideoLook> => {
        main.asked.push(request.path)
        main.looked.push(request)
        return { cuts: await main.look(request), ends: main.ends(request.path) }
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

  it('no piece goes behind where a picture ends, though the file goes on with its sound', async () => {
    main.ends = (path) => (path.includes('B') ? 6000 : null)
    state().setReelPace('fast')
    await state().buildReel()
    const own = pieces().filter((c) => c.assetId === 'B')
    expect(own.length).toBeGreaterThan(1)
    for (const c of own) expect(c.inPoint + c.duration).toBeLessThan(180)
  })

  it('a video is asked at its own rate, for that is how its frames are counted', async () => {
    useEditor.setState({ project: projectOf([video('A', 20, { fps: 25 }), video('B', 20, { fps: null })]) })
    await state().buildReel()
    expect(main.looked.map((r) => r.fps)).toEqual([25, 30])
  })

  it('of forty videos those the song has room for are looked through, and all of them are counted', async () => {
    const forty = Array.from({ length: 40 }, (_, i) => video(`v${i}`, i === 5 ? 0.2 : 8))
    useEditor.setState({ project: projectOf(forty) })
    const stages = new Set<string | null>()
    main.look = async () => (stages.add(state().reelStage), [])
    await state().buildReel()
    // 24 s at 1.3 s a piece, where the song is loud all through.
    expect(main.looked).toHaveLength(19)
    expect([...stages].at(-1)).toBe('looking through video 19 of 19')
    expect([pieces()[0].assetId, pieces().at(-1)!.assetId]).toEqual(['v0', 'v39'])
    const used = new Set(pieces().map((c) => c.assetId)).size
    expect(used).toBe(pieces().length)
    expect(told().at(-1)).toContain(`${used} of 40 videos used`)
    expect(state().reelTold!.lines).toEqual([`${used} of 40 videos are in it. Choose Fast to fit more.`])
  })

  it('one that is too short is not said to have found no room', async () => {
    useEditor.setState({ project: projectOf([...FILES, video('blink', 0.2)]) })
    await state().buildReel()
    expect(told().at(-1)).toContain('3 of 4 videos')
    expect(state().reelTold!.lines).toEqual([])
  })

  it('and the others too where those have less to show than it seemed', async () => {
    const forty = Array.from({ length: 40 }, (_, i) => video(`v${i}`, 8))
    useEditor.setState({ project: projectOf(forty) })
    // Every second one is a flicker of cuts: no piece fits between them.
    main.look = async ({ path }) => (Number(/v(\d+)/.exec(path)![1]) % 2 === 1 ? [] : Array.from({ length: 13 }, (_, i) => 600 * (i + 1)))
    state().setReelPace('calm')
    main.beats = async () => madeSong({ seconds: 24, bpm: 120, seed: 3 })
    await state().buildReel()
    expect(new Set(pieces().map((c) => c.assetId)).size).toBe(pieces().length)
    for (const c of pieces()) expect(Number(c.assetId.slice(1)) % 2).toBe(1)
  })

  /** Cut every second, but these, which are whole takes: no piece of a calm reel fits into the others. */
  const edited = (count: number, whole: readonly number[]): void => {
    useEditor.setState({ project: projectOf(Array.from({ length: count }, (_, i) => video(`v${i}`, 12)), { duration: 450 }) })
    main.look = async ({ path }) => (whole.includes(Number(/v(\d+)/.exec(path)![1])) ? [] : Array.from({ length: 11 }, (_, i) => 1000 * (i + 1)))
    state().setReelPace('calm')
  }
  const says = (): string[] => linesBefore(reelFiles(state().project), { known: state().videoCuts, fps: 30, pace: 'calm', song: 450 })

  it('a video that is all cuts gives its place to one that was not looked at yet, and that one is looked through too', async () => {
    // The song has room for seven of the ten: 0, 2, 3, 5, 6, 8 and 9 are looked at first.
    for (const whole of [[1, 4, 7], [1, 4, 7, 9]]) {
      edited(10, whole)
      useEditor.setState({ videoCuts: {} })
      await state().buildReel()
      expect(new Set(pieces().map((c) => c.assetId)), String(whole)).toEqual(new Set(whole.map((i) => `v${i}`)))
      expect(Math.min(...pieces().map((c) => c.duration))).toBeGreaterThanOrEqual(45)
      // What the tile then says is true of the reel: those that cannot be used are not in it.
      expect(says()[0]).toBe(`${10 - whole.length} videos cannot be used: nowhere in them are 1.6 seconds without a cut.`)
      expect(state().reelTold!.lines).toEqual([])
    }
  })

  it('and where every one is all cuts they are the film, the same one at each press', async () => {
    edited(20, [])
    await state().buildReel()
    const first = pieces().map((c) => [c.assetId, c.inPoint])
    expect(first.length).toBeGreaterThan(10)
    expect(says().filter((line) => line.includes('cannot be used'))).toEqual([])
    const looked = main.looked.length
    await state().buildReel()
    expect(pieces().map((c) => [c.assetId, c.inPoint])).toEqual(first)
    expect(main.looked).toHaveLength(looked)
  })

  it('those that make no film by themselves are not the end of it: the others are looked through', async () => {
    // Fast: 0.6 s is long enough for a piece beside longer ones, and too short for a film of nothing else.
    const files = Array.from({ length: 25 }, (_, i) => video(`v${i}`, 12))
    useEditor.setState({ project: projectOf(files, { duration: 450 }) })
    state().setReelPace('fast')
    const first = withRoom(files, {}, 450, { fps: 30, pace: 'fast' }).map((file) => file.id)
    expect(first).toHaveLength(20)
    main.look = async ({ path }) => (first.includes(/v\d+/.exec(path)![0]) ? Array.from({ length: 19 }, (_, i) => 620 * (i + 1)) : [])
    await state().buildReel()
    expect(main.looked).toHaveLength(25)
    expect(pieces().length).toBeGreaterThan(10)
    expect(told().at(-1)).toMatch(/^Built /)
  })

  it('where the first ones would have to come again the others are looked through too, and nothing comes twice', async () => {
    const files = Array.from({ length: 30 }, (_, i) => video(`v${i}`, 12))
    useEditor.setState({ project: projectOf(files) })
    state().setReelPace('calm')
    const first = withRoom(files, {}, 720, { fps: 30, pace: 'calm' }).map((file) => file.id)
    expect(first).toHaveLength(10)
    // Each has one shot of 1.7 s, and the rest of it is too short for a piece.
    main.look = async ({ path }) => (first.includes(/v\d+/.exec(path)![0]) ? Array.from({ length: 17 }, (_, i) => 1700 + 600 * i) : [])
    await state().buildReel()
    expect(main.looked).toHaveLength(30)
    expect(new Set(pieces().map((c) => c.assetId)).size).toBe(pieces().length)
  })

  it('one that cannot be looked through is asked once in a build, and the others do not wait for it', async () => {
    edited(10, [1, 4, 7])
    const look = main.look
    main.look = async (request) => { if (request.path.includes('v4')) throw new Error('no'); return look(request) }
    await state().buildReel()
    expect(main.looked.filter((r) => r.path.includes('v4'))).toHaveLength(1)
    expect(new Set(pieces().map((c) => c.assetId))).toEqual(new Set(['v1', 'v4', 'v7']))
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

  it('one over three minutes is only asked where its picture ends, and nobody is told to wait for it', async () => {
    useEditor.setState({ project: projectOf([video('A', 181), video('B', 10)]) })
    const stages: (string | null)[] = []
    main.look = async () => (stages.push(state().reelStage), [])
    await state().buildReel()
    expect(main.looked.map((r) => r.path)).toEqual(['/v/A.mp4', '/v/B.mp4'])
    expect(stages).toEqual([null, 'looking through the video'])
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

  it('one opened, or a new one begun, while a video is looked through: main is told to stop, and nothing is said', async () => {
    for (const open of [() => state().newProject(), () => state().loadProject(projectOf([photo('z')]), '/p/other.forge', [])]) {
      main.stopped = []
      main.looked = []
      useEditor.setState({ project: projectOf(), videoCuts: {}, notices: [] })
      main.look = () => never()
      const build = state().buildReel()
      await until('the first video', () => main.looked.length === 1)
      open()
      await build
      expect(main.stopped).toEqual([main.looked[0].id])
      expect(told()).toEqual([])
      expect(pieces()).toEqual([])
      expect([state().reelBuilding, state().reelCancelled, state().past]).toEqual([false, false, []])
    }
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

describe('the song is changed while the videos are looked through', () => {
  /** A build that is held at its first video, what is done meanwhile, and its end. */
  async function meanwhile(change: () => void): Promise<Project> {
    let answer: (cuts: number[]) => void = () => undefined
    main.look = ({ path }) => (path.includes('A') ? new Promise((done) => (answer = done)) : Promise.resolve([]))
    const build = state().buildReel()
    await until('the first video', () => main.looked.length === 1)
    change()
    const { project } = state()
    answer([])
    await build
    return project
  }
  const song = (over: Partial<Clip>) => (): void => state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'the-song' ? { ...c, ...over } : c)) }))

  it('moved: the reel is where it is now', async () => {
    await meanwhile(song({ start: 200 }))
    expect(pieces()[0].start).toBe(200)
    expect(pieces().at(-1)!.start + pieces().at(-1)!.duration).toBe(920)
  })

  const other = clip('another', 'song', 'a1', 60, 300)
  const changes: Record<string, () => void> = {
    trimmed: song({ duration: 500 }),
    'begun later in the file': song({ inPoint: 90 }),
    'played faster': song({ speed: 1.5 }),
    muted: song({ muted: true }),
    'taken away': () => state().update((p) => ({ ...p, clips: [] })),
    'a short part of it in its place': () => state().update((p) => ({ ...p, clips: [other] })),
    'another song of that length in its place': () => state().update((p) => ({ ...p, assets: [...p.assets, { ...SONG, id: 'second', path: '/m/second.wav' }], clips: [clip('another', 'second', 'a1', 60, 720)] })),
    'counted in other frames': () => state().update((p) => ({ ...p, settings: { ...p.settings, fps: 24 } }))
  }
  for (const [how, change] of Object.entries(changes)) {
    it(`${how}: nothing is laid over a song that was not read, and it is said`, async () => {
      const left = await meanwhile(change)
      expect(told()).toEqual([REEL_SONG_CHANGED])
      expect(state().project).toBe(left)
      expect([state().reelBuilding, state().reelStage]).toEqual([false, null])
    })
  }

  it('and so it is with photos, while their depth is made', async () => {
    const photos = ['a', 'b', 'c'].map(photo)
    for (const [change, start] of [[song({ start: 200 }), 200], [song({ start: 0 }), 0], [song({ duration: 300 }), null]] as const) {
      useEditor.setState({
        project: projectOf(photos), notices: [], reelParallax: true,
        bakeParallax: (async () => {
          if (state().project.clips.some((c) => c.id === 'the-song' && c.start === 60 && c.duration === 720)) change()
          return null
        }) as never
      })
      await state().buildReel()
      if (start === null) expect([told(), pieces()]).toEqual([[REEL_SONG_CHANGED], []])
      else expect([pieces()[0].start, pieces().at(-1)!.start + pieces().at(-1)!.duration]).toEqual([start, start + 720])
    }
    useEditor.setState({ bakeParallax: real.bakeParallax })
  })
})

describe('the choice', () => {
  it('is no step of undo, and an undo of the reel leaves it', async () => {
    await state().buildReel()
    // Each of them is something to save.
    for (const choose of [() => state().pressReelFile('p'), () => state().setReelPace('fast')]) {
      useEditor.setState({ dirty: false })
      choose()
      expect(state().dirty).toBe(true)
    }
    expect(state().past).toHaveLength(1)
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
    // One that was taken out of the reel is out when it is back.
    state().removeAsset('p')
    expect(state().project.beatReel!.off).toEqual(['A'])
    state().undo()
    expect(state().project.beatReel!.off).toEqual(['A', 'p'])
    expect(order()).toEqual(['B', 'q', 'C'])
  })

  it('a photo whose file is missing is in no reel, with a video beside it or without', async () => {
    for (const assets of [[photo('p'), { ...photo('q'), offline: true }, video('A', 20)], [photo('p'), { ...photo('q'), offline: true }]]) {
      useEditor.setState({ project: projectOf(assets) })
      await state().buildReel()
      expect(pieces().length).toBeGreaterThan(3)
      expect(pieces().some((c) => c.assetId === 'q')).toBe(false)
    }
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
