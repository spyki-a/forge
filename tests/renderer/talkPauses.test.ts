import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveStyle } from '@shared/captions/style'
import { captionsTold } from '@shared/captions/timeline'
import { LOCKED } from '@shared/posters/build'
import { goneBefore, pausesOf, TALK_LOCKED, withoutPauses } from '@shared/posters/pauses'
import { talkEnds } from '@shared/posters/talk'
import { talkBehind, wholePictures } from '@shared/posters/talkFollow'
import { addTrack, clipEnd, isPropSound, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { laidOnEachOther, plays, saidWithPauses, wordsLost, type Said } from '../fixtures/posters/pauses'
import { lipsOff } from '../fixtures/posters/talk'
import type { PlayedPictures } from './talkPictures'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * The press that cuts the long pauses out of the talk (src/renderer/src/talk.ts
 * `cutPauses`) in the real store, before a Build and after one. What is cut and
 * where everything else goes is tests/pauses.test.ts, and the same press by
 * chance among all the others talkWalk and postersWalk.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
const played = vi.hoisted(() => ({ pictures: null as unknown }))
vi.mock('../../src/renderer/src/posterPictures', async (original) => {
  const { playPictures } = await import('./talkPictures')
  played.pictures = playPictures()
  return { ...(await original<typeof import('../../src/renderer/src/posterPictures')>()), createPictures: () => played.pictures }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { pausesCut, secondsSaid } = await import('../../src/renderer/src/talk')

const world = played.pictures as PlayedPictures
const s = useEditor.getState
const now = (): Project => s().project
const steps = (): number => s().past.length
const notices = (): string[] => s().notices.map((n) => n.text)
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const press = async (go: unknown): Promise<void> => {
  await rest()
  await go
  await rest()
}
const laid = (p: Project = now()): Clip[] => p.clips.filter((c) => c.poster?.talk)
const PATH = '/videos/film.mp4'

let main: PlayedMain
let said: Said
/** The film of it on the lowest track, and what else a test puts there. */
function open(more: (p: Project, track: string) => Project = (p) => p, words = true): void {
  const p = openProject(['bust'], {})
  const track = p.tracks.find((t) => t.kind === 'video')!.id
  const duration = Math.floor(said.seconds * 30)
  const film: MediaAsset = { ...photoAt('film'), id: 'film', path: PATH, name: 'film.mp4', kind: 'video', durationFrames: duration, width: 1080, height: 1920, fps: 30, hasAudio: true }
  const talk: Clip = { id: 'talk', assetId: 'film', trackId: track, start: 0, duration, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  useEditor.setState({
    ...useEditor.getInitialState(), project: more({ ...p, assets: [...p.assets, film], clips: [talk], transcripts: words ? { film: said.transcript } : {} }, track), projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16',
    helperStatus: { state: 'ready', hello: { capabilities: ['asr.transcribe'] } } as never, speechModel: { present: true } as never
  })
  s().refreshTalk(true)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  said = saidWithPauses('film')
  main = playMain()
  main.levels.set(PATH, said.levels)
  main.forge.transcribe = async () => said.transcript
  main.forge.cancelTranscribe = async () => undefined
  stubPage(main)
  Object.assign(world, { looks: 'selfie', because: 'none', findGate: null, printGate: null, failing: false, finds: [], cutShort: 0, prints: [] })
  world.gone.clear()
  world.clear()
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
})
afterEach(async () => {
  s().stopTalk()
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
useEditor.subscribe((state, before) => void (state.project !== before.project && state.shelfTool === 'narration' && state.refreshTalk()))

/** All but the lines of the talk: what is found out about them lands with no step. */
const withoutLines = (p: Project): unknown => JSON.parse(JSON.stringify({ ...p, talk: undefined }, (key, value) => (key === 'version' ? undefined : value)))
const found = (): { count: number; seconds: number } => {
  const is = s().talkPauses()
  if (is.at !== 'found') throw new Error(`the page says ${is.at}`)
  return is
}

describe('what the page is told', () => {
  it('nothing before the words are heard, though the sound is listened to by then, and once', async () => {
    open(undefined, false)
    expect(s().talkPauses().at).toBe('listening')
    await rest()
    expect(s().talkPauses().at).toBe('none')
    await press(s().hearTalk())
    expect(found().count).toBe(9)
    expect(found().seconds).toBeCloseTo(7.7, 0)
    await press(s().buildTalk())
    await press(s().cutPauses())
    s().undo()
    await rest()
    expect(main.listened).toEqual([PATH])
  })

  it('the very same thing while nothing changed, and one that is told apart by what it says', async () => {
    open()
    await rest()
    const was = s().talkPauses()
    expect(s().talkPauses()).toBe(was)
    s().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, volume: 0.8 })) }))
    expect(s().talkPauses()).toBe(was)
    // Through a drag it is as the drag found it.
    s().begin()
    s().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, duration: 200 })) }))
    expect(s().talkPauses()).toBe(was)
    s().commit()
    expect(s().talkPauses()).not.toBe(was)
  })

  it('that the room is too loud, and nothing of a file that cannot be read', async () => {
    main.levels.set(PATH, said.levels.map((v) => Math.min(v, 90)))
    open()
    await rest()
    expect(s().talkPauses().at).toBe('loud')
    s().cutPauses()
    expect(steps()).toBe(0)

    s().stopTalk()
    main.gone.add('film')
    open()
    await rest()
    expect(s().talkPauses().at).toBe('none')
  })

  it('nobody listens on for a project that is closed', async () => {
    let go = (): void => undefined
    main.levelsGate = new Promise((resolve) => (go = resolve))
    open()
    await rest()
    expect([main.listened, s().talkPauses().at]).toEqual([[PATH], 'listening'])
    s().stopTalk()
    expect(main.cancelled).toHaveLength(1)
    go()
    await rest()
    expect(s().talkPauses().at).toBe('listening')
  })
})

describe('the press', () => {
  it('cuts them in one step before a Build: every word stays, and it is said', async () => {
    open()
    await rest()
    const [before, { count, seconds }] = [now(), found()]
    s().selectMany(['talk'])
    s().setPlayhead(600)
    s().cutPauses()
    const after = now()
    expect([steps(), s().selectedClipIds]).toEqual([1, []])
    expect([wordsLost(before, after, said), plays(after).length]).toEqual([[], count - 1])
    expect((projectDuration(before) - projectDuration(after)) / 30).toBeCloseTo(seconds, 5)
    expect(s().talkSaid()).toBe(`${count} long pauses cut. Your video is ${Math.round(seconds)} seconds shorter.`)
    // What was looked at is looked at still.
    const under = (p: Project, at: number): number => plays(p).flatMap((c) => (at >= c.start && at < clipEnd(c) ? [c.inPoint + at - c.start] : []))[0]
    expect(under(after, s().playhead)).toBe(under(before, 600))
    await rest()
    expect([s().talkPauses().at, s().talkSaid() !== null, notices()]).toEqual(['none', true, []])
    s().undo()
    await rest()
    expect([withoutLines(now()), found().count, s().talkSaid()]).toEqual([withoutLines(before), count, null])
    s().redo()
    await rest()
    expect([withoutLines(now()), s().talkPauses().at]).toEqual([withoutLines(after), 'none'])
  })

  it('and after one: each poster and label stands on its words, with its lips and its sound, and the captions rest where they did', async () => {
    open()
    await rest()
    await press(s().buildTalk())
    const before = now()
    const words = (p: Project): string => Object.values(captionsTold(p, resolveStyle(p.captions.styleId)).project.transcripts).flatMap((t) => t.words.map((w) => w.text)).join(' ')
    const was = steps()
    await press(s().cutPauses())
    const after = now()
    expect([steps() - was, wordsLost(before, after, said), laidOnEachOther(before, after)]).toEqual([1, [], []])
    expect(new Set(laid(after).map((c) => c.poster!.line))).toEqual(new Set(laid(before).map((c) => c.poster!.line)))
    expect([lipsOff(after), talkBehind(after), words(after)]).toEqual([[], 0, words(before)])
    const sounds = (p: Project): string[] => p.clips.flatMap((c) => (isPropSound(c) ? [`${c.forGraphic} ${c.start - p.clips.find((o) => o.id === c.forGraphic)!.start}`] : []))
    expect(sounds(after)).toEqual(sounds(before))
    s().undo()
    await rest()
    expect(withoutLines(now())).toEqual(withoutLines(before))
  })

  it('cut and then built it is the film that is built and then cut', async () => {
    // A print that was made before the cut is there in pieces, and shows the same.
    const film = (p: Project): unknown[] => wholePictures(p, new Set(laid(p).map((c) => c.poster!.line))).clips.filter((c) => !isPropSound(c)).map((c) => [c.poster?.line ?? '', c.poster?.part ?? '', c.start, c.duration, c.poster ? (c.text?.content ?? c.solid?.color ?? 'picture') : c.inPoint]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    // The same lines, or their names would not be.
    open()
    await rest()
    const start = now()
    await press(s().cutPauses())
    await press(s().buildTalk())
    const cutFirst = film(now())
    useEditor.setState({ project: start, past: [], future: [] })
    await rest()
    await press(s().buildTalk())
    await press(s().cutPauses())
    const builtFirst = film(now())
    expect(cutFirst.length).toBeGreaterThan(12)
    expect(builtFirst).toEqual(cutFirst)
    // The last one holds on after the video, and there its picture goes on as it went.
    const ends = talkEnds(now())
    const held = laid().filter((c) => c.poster!.part === 'picture' && clipEnd(c) > ends)
    expect([held.length, held.filter((c) => c.start >= ends)]).toEqual([1, []])
    expect(lipsOff(now())).toEqual([])
  })

  it('on a locked track nothing happens but a word', async () => {
    open()
    await rest()
    const lock = (is: boolean) => (p: Project): Project => ({ ...p, tracks: p.tracks.map((t) => (p.clips.some((c) => c.trackId === t.id && (c.poster?.talk === true) === is) ? { ...t, locked: true } : t)) })
    const open_ = now()
    s().update(lock(false))
    const before = now()
    s().cutPauses()
    expect([now(), notices()]).toEqual([before, [TALK_LOCKED]])
    useEditor.setState({ project: open_, notices: [] })
    await press(s().buildTalk())
    s().update(lock(true))
    const stands = now()
    s().cutPauses()
    expect([now(), notices()]).toEqual([stands, [LOCKED]])
  })

  it('a song ends with the picture, and a sound that stood among the words is told of', async () => {
    const tune = (id: string): MediaAsset => ({ ...photoAt(id), id, path: `/songs/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: 9000, width: null, height: null, hasVideo: false, hasAudio: true })
    open((p) => {
      const grown = addTrack(addTrack(p, 'audio'), 'audio')
      const [one, two] = grown.tracks.filter((t) => t.kind === 'audio').slice(-2)
      const [talk] = p.clips
      return { ...grown, assets: [...p.assets, tune('song'), tune('ding')], clips: [talk, { ...talk, id: 'song', assetId: 'song', trackId: one.id }, { ...talk, id: 'ding', assetId: 'ding', trackId: two.id, start: 400, duration: 20 }] }
    })
    await rest()
    const { count, seconds } = found()
    s().cutPauses()
    const [song, ding] = ['song', 'ding'].map((id) => now().clips.find((c) => c.id === id)!)
    expect([song.start, clipEnd(song), ding.start]).toEqual([0, clipEnd(plays(now()).at(-1)!), 400])
    expect(s().talkSaid()).toBe(pausesCut(count, seconds, 1))
    expect(s().talkSaid()).toContain('1 thing you added stayed where it was. Have a look at it.')
  })

  it('leaves none in a talk that was sped up either, though a pause is a frame longer where it goes to', async () => {
    let longer = 0
    for (let ms = 1000; ms < 1080; ms += 5) {
      said = saidWithPauses('film', `|0.4 One. |1.93 Two. |${ms / 1000} Three. |1.5 Four.`)
      main.levels.set(PATH, said.levels)
      s().stopTalk()
      open((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, speed: 1.5, duration: Math.floor(c.duration / 1.5) })) }))
      await rest()
      const { goes } = pausesOf(now(), new Map([['film', said.levels]]))
      if (pausesOf(withoutPauses(now(), goes).project, new Map([['film', said.levels]])).goes.length > 0) longer++
      s().cutPauses()
      expect([steps(), s().talkPauses().at], `${ms}`).toEqual([1, 'none'])
    }
    expect(longer).toBeGreaterThan(0)
  })

  it('is not there while it builds or hears', async () => {
    open()
    await rest()
    world.printGate = new Promise(() => undefined)
    void s().buildTalk()
    await rest()
    const before = now()
    s().cutPauses()
    expect([now(), s().postersBuilding]).toEqual([before, true])
    s().cancelTalk()
    s().cutPauses()
    expect(now()).not.toBe(before)
  })
})

it('a time is said as people say it', () => {
  expect([0.4, 0.8, 1.4, 1.6, 23.4].map(secondsSaid)).toEqual(['half a second', '1 second', '1 second', '2 seconds', '23 seconds'])
  expect(pausesCut(1, 0.9, 0)).toBe('1 long pause cut. Your video is 1 second shorter.')
  expect(pausesCut(3, 4, 2)).toBe('3 long pauses cut. Your video is 4 seconds shorter. 2 things you added stayed where they were. Have a look at them.')
  expect(goneBefore([{ from: 10, to: 20 }], 15)).toBe(10)
})
