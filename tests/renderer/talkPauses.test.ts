import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveStyle } from '@shared/captions/style'
import { captionsTold } from '@shared/captions/timeline'
import { LOCKED } from '@shared/posters/build'
import { goneBefore, pausesOf, SECOND_LOCKED, TALK_LOCKED, withoutPauses } from '@shared/posters/pauses'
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

const tune = (id: string): MediaAsset => ({ ...photoAt(id), id, path: `/songs/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: 9000, width: null, height: null, hasVideo: false, hasAudio: true })
/** With this sound under all of the talk, on a track of its own. */
function withSound(p: Project, asset: MediaAsset, locked = false): Project {
  const grown = addTrack(p, 'audio')
  const track = grown.tracks.find((t) => !p.tracks.includes(t))!.id
  return { ...grown, tracks: grown.tracks.map((t) => (t.id === track ? { ...t, locked } : t)), assets: [...p.assets, asset], clips: [...p.clips, { ...p.clips[0], id: asset.id, assetId: asset.id, trackId: track }] }
}

describe('what the page is told', () => {
  it('nothing before the words are heard, though the sound is listened to by then, and once', async () => {
    open(undefined, false)
    expect(s().talkPauses().at).toBe('listening')
    await rest()
    expect(s().talkPauses().at).toBe('none')
    await press(s().hearTalk())
    expect(found().count).toBe(8)
    expect(found().seconds).toBeCloseTo(6.6, 0)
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

  it('of a file that could not be read once, all when the page is opened again and it is there', async () => {
    main.gone.add('film')
    open()
    await rest()
    expect(s().talkPauses().at).toBe('none')
    main.gone.clear()
    // Not at every edit, or a drive that is unplugged is asked again and again.
    s().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, volume: 0.8 })) }))
    await rest()
    expect([s().talkPauses().at, main.listened.length]).toEqual(['none', 1])
    s().refreshTalk(true)
    await rest()
    expect(found().count).toBe(8)
    s().refreshTalk(true)
    await rest()
    expect(main.listened).toEqual([PATH, PATH])
  })

  it('nothing yet while a sound beside the talk is not known, for it may be the same talk once more', async () => {
    let go = (): void => undefined
    const gate = new Promise<void>((resolve) => (go = resolve))
    main.forge.levels = async ({ path }: { path: string }) => (path === PATH ? said.levels : (await gate, new Uint8Array(4000)))
    open((p) => withSound(p, tune('song')))
    await rest()
    expect(s().talkPauses().at).toBe('listening')
    s().cutPauses()
    expect(steps()).toBe(0)
    go()
    await rest()
    expect(found().count).toBe(8)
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

  it('a recorder that ran beside the camera is cut with it, and on a locked track it says so and does nothing', async () => {
    main.levels.set('/songs/mic.wav', said.levels.map((v) => Math.min(120, v + 12)))
    open((p) => withSound(p, tune('mic')))
    await rest()
    const before = now()
    const track = before.clips.find((c) => c.id === 'mic')!.trackId
    s().update((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track ? { ...t, locked: true } : t)) }))
    const locked = now()
    s().cutPauses()
    expect([now(), notices()]).toEqual([locked, [SECOND_LOCKED]])
    useEditor.setState({ project: before, past: [], notices: [] })
    s().cutPauses()
    const [picture, sound] = [plays(now()), plays(now(), 'mic')]
    expect(sound.map((c) => [c.start, c.duration, c.inPoint])).toEqual(picture.map((c) => [c.start, c.duration, c.inPoint]))
    expect([picture.length > 5, steps(), s().talkSaid()]).toEqual([true, 1, pausesCut(8, (talkEnds(before) - talkEnds(now())) / 30, 0)])
  })

  it('a song on a locked track that is longer than the video now is told of', async () => {
    open((p) => withSound(p, tune('song'), true))
    await rest()
    s().cutPauses()
    expect(s().talkSaid()).toMatch(/shorter\. A sound on a locked track plays on after it\.$/)
  })

  it('a song ends with the picture, and a sound that stood among the words is told of', async () => {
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
    for (let ms = 960; ms < 1040; ms += 5) {
      said = saidWithPauses('film', `|0.4 Then |1.85 we |${ms / 1000} went |1.5 home.`)
      main.levels.set(PATH, said.levels)
      s().stopTalk()
      open((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, speed: 1.5, duration: Math.floor(c.duration / 1.5) })) }))
      await rest()
      const is = pausesOf(now(), new Map([['film', said.levels]]))
      if (pausesOf(withoutPauses(now(), is).project, new Map([['film', said.levels]])).goes.length > 0) longer++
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
  expect([0.4, 0.8, 1.4, 1.6, 23.4, 89.4].map(secondsSaid)).toEqual(['half a second', '1 second', '1 second', '2 seconds', '23 seconds', '89 seconds'])
  expect([89.6, 119.6, 121, 652].map(secondsSaid)).toEqual(['1 minute 30 seconds', '2 minutes', '2 minutes 1 second', '10 minutes 52 seconds'])
  expect(pausesCut(22, 22.1, 0, true)).toBe('22 long pauses cut. Your video is 22 seconds shorter. A sound on a locked track plays on after it.')
  expect(pausesCut(1, 0.9, 0)).toBe('1 long pause cut. Your video is 1 second shorter.')
  expect(pausesCut(3, 4, 2)).toBe('3 long pauses cut. Your video is 4 seconds shorter. 2 things you added stayed where they were. Have a look at them.')
  expect(goneBefore([{ from: 10, to: 20 }], 15)).toBe(10)
})
