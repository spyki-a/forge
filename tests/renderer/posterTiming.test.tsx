import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { NOTHING_CHANGED, STAYS } from '@shared/posters/build'
import { clearPosters } from '@shared/posters/lay'
import { SONG_ENDS } from '@shared/posters/songEnd'
import { withNamed } from '@shared/posters/sounds'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { addTrack, clipEnd, MAX_TRACKS, trackCount, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * The Timing fold of "My words, my photos" (PosterTiming.tsx, posterTimes.ts)
 * over the real store: when the AI helper is asked for a song's beats and for
 * what is said, what a Build waits for, and what is said when neither is to be
 * had. Where the posters then stand is tests/posterClock.test.ts's.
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
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/posterCanvas', () => ({ pictureAt: () => null, wantPictures: () => () => undefined, drawPoster: () => null, drawPicture: () => null }))
vi.mock('../../src/renderer/src/components/ui/CardCanvas', () => ({ CardCanvas: () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { Narration } = await import('../../src/renderer/src/components/tools/Narration')
const { NO_SOUND_FILE, NO_SOUND_TRACK } = await import('../../src/renderer/src/posterTimes')

const s = useEditor.getState
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const now = (): Project => s().project
const LINES = ['The light was perfect', 'We opened our cafe in March', 'She said yes', 'It rained all day']
const FPS = 30

/** 120 beats a minute from half a second on. */
const beatsOf = (seconds: number): MusicAnalysis => {
  const beats = Array.from({ length: Math.floor((seconds - 0.5) * 2) + 1 }, (_, i) => 500 + i * 500)
  return { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: seconds * 1000 }
}
/** Each line said once from .6 s on, a word every .3 s and a second between two. */
const said = (assetId: string, lines: readonly string[] = LINES): Transcript => {
  let at = 600
  const words = lines.flatMap((line) => {
    const own = line.split(' ').map((text): Word => ({ index: 0, text, startMs: (at += 300) - 300, endMs: at - 20, confidence: 0.9 }))
    at += 1000
    return own
  }).map((w, index) => ({ ...w, index }))
  return { assetId, language: 'en', model: 'made up', durationMs: 40_000, words, segments: segmentIntoSentences(words) }
}
/** Another folder in every test: what was read of a file is kept for as long as the app is open. */
let app = 0
const sound = (id: string, seconds: number): MediaAsset => ({ ...photoAt(id), id, path: `/sound/${app}/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: seconds * FPS, width: null, height: null, hasVideo: false, hasAudio: true })
const clipOn = (id: string, trackId: string, seconds: number, more: Partial<Clip> = {}): Clip => ({
  id: `${id}-1`, assetId: id, trackId, start: 0, duration: seconds * FPS, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
/** A sound dragged from Upload onto a track like any other. */
const withSound = (p: Project): Project => ({ ...p, assets: [...p.assets, sound('song', 60)], clips: [...p.clips, clipOn('song', p.tracks.find((t) => t.kind === 'audio')!.id, 60)] })
const withSong = (p: Project): Project => withNamed(withSound(p), 'song', 'song')!
const withVoice = (p: Project): Project => {
  const next = addTrack(p, 'audio')
  const lane = next.tracks.find((t) => !p.tracks.includes(t))!.id
  return { ...next, tracks: next.tracks.map((t) => (t.id === lane ? { ...t, dialogue: true } : t)), assets: [...next.assets, sound('take', 40)], clips: [...next.clips, clipOn('take', lane, 40)] }
}

const READY = { state: 'ready', hello: { capabilities: [SIDECAR_METHODS.beats, SIDECAR_METHODS.transcribe], degraded: {} } } as never
const MODEL = { present: true } as never
interface Helper {
  beats: { path: string; range: unknown }[]
  answer: (path: string) => Promise<MusicAnalysis | null>
  heard: string[]
  /** Answers the transcriptions that wait. */
  tell: (() => void) | null
  stopped: string[]
  lines: readonly string[]
  picked: string[]
}
let main: PlayedMain
let helper: Helper
let m: Mounted
/** The tile opened on this project with the lines typed. */
async function open(project: Project, { state = READY, model = MODEL, words = LINES }: { state?: unknown; model?: unknown; words?: string[] } = {}): Promise<void> {
  m?.unmount()
  useEditor.setState({ ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16', helperStatus: state as never, speechModel: model as never })
  s().refreshPosters(true)
  s().typePosterWords(words.join('\n'))
  s().settlePosters(true)
  useEditor.setState({ past: [], future: [] })
  m = mountTree(createElement(Narration), (el) => ('data-card-scroll' in el.props ? { scrollTop: 0, querySelectorAll: () => [] } : el.type === 'textarea' ? { value: el.props.value, focus: () => undefined, setSelectionRange: () => undefined } : null))
  await rest()
  m.render()
  // Without a word the tile opens on the choice of where they come from.
  if (words.length > 0) return
  click(one('data-narration-open'))
  await rest()
  m.render()
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  helper = { beats: [], answer: async () => beatsOf(60), heard: [], tell: null, stopped: [], lines: LINES, picked: [] }
  let stop: ((err: Error) => void) | null = null
  Object.assign(main.forge, {
    analyseBeats: (path: string, range: unknown) => (helper.beats.push({ path, range }), helper.answer(path)),
    transcribe: ({ assetId }: { assetId: string }) => new Promise<Transcript>((yes, no) => {
      helper.heard.push(assetId)
      helper.tell = () => yes(said(assetId, helper.lines))
      stop = no
    }),
    cancelTranscribe: async (assetId: string) => (helper.stopped.push(assetId), stop?.(new Error('Cancelled'))),
    pickMedia: async () => helper.picked,
    probe: async (paths: string[]) => ({ assets: paths.map((path) => ({ ...sound(path.split('/').pop()!.replace(/\.\w+$/, ''), 40), path, hasAudio: !path.includes('silent') })), failed: [] }),
    refreshSpeechModel: async () => undefined
  })
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: `/timing/${(app += 1)}/assets`, loadedFonts: FACES })
})
afterEach(async () => {
  m?.unmount()
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const all = (name: string, value?: unknown): El[] => m.all().filter((el) => name in el.props && (value === undefined || el.props[name] === value))
const one = (name: string, value?: unknown): El => {
  const found = all(name, value)
  if (found.length !== 1) throw new Error(`${found.length} of ${name} ${String(value ?? '')}`)
  return found[0]
}
/** What the fold says, a sentence or a press after the other; its first is its name and what sets the times. */
const fold = (): string[] => {
  const drawn = m.all()
  const from = drawn.indexOf(one('data-poster-timing'))
  return drawn.slice(from, drawn.findIndex((el) => 'data-poster-foot' in el.props)).filter((el) => el.type === 'p' || el.type === 'button').map((el) => wordsOf(el).replace(/\s+/g, ' ').trim()).filter(Boolean)
}
const click = (el: El): void => {
  if (el.props.disabled) throw new Error('disabled')
  fire(m, el, 'onClick', { detail: 1, target: null, currentTarget: null, stopPropagation: () => undefined })
}
const unfold = (): void => click(m.all().find((el) => el.type === 'button' && wordsOf(el).startsWith('Timing'))!)
const footSays = (): string[] => all('data-poster-said').map((el) => wordsOf(el))
/** A Build from the press to its end, and what it was at meanwhile. */
async function build(ms = 1500): Promise<void> {
  const done = s().buildPosters()
  await rest(ms)
  await done
  m.render()
}
const posters = (): Clip[] => now().clips.filter((c) => c.poster)
/** The frames the words of each poster end on. */
const ends = (): number[] => s().posterList().lines.map(({ id }) => Math.max(0, ...posters().filter((c) => c.poster!.line === id && c.poster!.part !== 'ground').map(clipEnd)))
const onBeat = (frame: number): boolean => frame % 15 === 0
const length = async (): Promise<number[]> => {
  await open(openProject())
  await build()
  return ends()
}

describe('a song', () => {
  it('is read whole and once when the tile is open, and the posters go on its beats, one Undo for them and for its end', async () => {
    await open(withSong(openProject()))
    expect(helper.beats).toEqual([{ path: `/sound/${app}/song.wav`, range: { startMs: 0, endMs: 60_000 } }])
    expect(fold()).toEqual(['TimingSong'])
    const before = now()
    await build()
    expect(ends().every(onBeat)).toBe(true)
    expect(s().posterSaid()).toMatch(new RegExp(`${SONG_ENDS}$`))
    expect(now().clips.find((c) => c.id === 'song-1')!.duration).toBe(Math.max(...ends()))
    s().undo()
    expect(now()).toBe(before)
    expect(helper.beats).toHaveLength(1)
  })

  it('that is still being read: nothing is said of the posters, and a Build waits for it and can be stopped', async () => {
    let tell = (): void => undefined
    helper.answer = () => new Promise((yes) => (tell = () => yes(beatsOf(60))))
    await open(withSong(openProject()))
    expect(fold()).toContain('Finding the beats of song.wav')
    expect(s().posterPlan()).toMatchObject({ problem: null, plan: null })
    const done = s().buildPosters()
    await rest(500)
    expect(s().posterWork?.line).toBe('Finding the beats of the song…')
    s().cancelPosters()
    await done
    expect(posters()).toEqual([])
    const again = s().buildPosters()
    await rest(500)
    expect(posters()).toEqual([])
    tell()
    await rest(1500)
    await again
    expect(ends().every(onBeat)).toBe(true)
    expect(helper.beats).toHaveLength(1)
  })

  it('without the AI helper, not to be read and without a beat: by length, and the fold says why though it is shut', async () => {
    const byLength = await length()
    await open(withSong(openProject()), { state: { state: 'absent' } })
    expect(fold().slice(1)).toEqual(['Finding the beats , so the posters go by length.', 'needs the AI helper'])
    expect(helper.beats).toEqual([])
    await build()
    expect(ends()).toEqual(byLength)
    // Installed now: it is asked, and the plan is another one.
    useEditor.setState({ helperStatus: READY })
    m.render()
    await rest()
    m.render()
    expect(helper.beats).toHaveLength(1)
    expect(footSays()).toEqual(['Build again to put them on the song.', STAYS])

    helper.answer = async () => Promise.reject(new Error('The file /sound/other.wav is broken'))
    const other = withSong(openProject())
    await open({ ...other, assets: other.assets.map((a) => (a.id === 'song' ? { ...a, path: `/sound/${app}/other.wav` } : a)) })
    expect(fold()).toContain('The beats of song.wav could not be read, so the posters go by length.')
    expect(s().notices).toEqual([])
    helper.answer = async () => ({ ...beatsOf(60), beats: [] })
    click(one('data-poster-beats-again'))
    await rest()
    m.render()
    expect(fold()).toContain('song.wav has no beat to follow, so the posters go by length.')
    await build()
    expect(ends()).toEqual(byLength)
  })

  it('of an hour is read for twelve minutes from the minute it begins in, and a drag of its edge asks once', async () => {
    const p = withSong(openProject())
    const long: Project = { ...p, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, path: '/sound/mix.wav', durationFrames: 3600 * FPS } : a)), clips: p.clips.map((c) => ({ ...c, inPoint: 125 * FPS })) }
    await open(long)
    expect(helper.beats).toEqual([{ path: '/sound/mix.wav', range: { startMs: 120_000, endMs: 840_000 } }])
    for (const inPoint of [126, 130, 179]) s().update((q) => ({ ...q, clips: q.clips.map((c) => ({ ...c, inPoint: inPoint * FPS })) }))
    m.render()
    await rest()
    expect(helper.beats).toHaveLength(1)
    s().update((q) => ({ ...q, clips: q.clips.map((c) => ({ ...c, inPoint: 200 * FPS })) }))
    m.render()
    await rest()
    expect(helper.beats[1].range).toEqual({ startMs: 180_000, endMs: 900_000 })
  })

  it('that was cut is read once, its pieces have the beats of the file each at its place, and two files are both read', async () => {
    const p = withSong(openProject())
    const lane = p.clips[0].trackId
    const pieces = [clipOn('song', lane, 5), clipOn('song', lane, 40, { id: 'song-2', start: 150, inPoint: 157 })]
    await open({ ...p, clips: pieces })
    expect(helper.beats).toHaveLength(1)
    await build()
    // The second piece is played seven frames on, so its beats come eight later than those of a song that was not cut.
    expect(ends().slice(0, -1).every((frame) => (frame <= 150 ? frame % 15 === 0 : (frame + 7) % 15 === 0))).toBe(true)
    expect(ends().some((frame) => frame > 180)).toBe(true)

    const two = { ...p, assets: [...p.assets, sound('next', 30)], clips: [clipOn('song', lane, 5), clipOn('next', lane, 30, { start: 150 })] }
    await open(two)
    expect(helper.beats.map(({ path }) => path).slice(1)).toEqual([`/sound/${app}/next.wav`])
    expect(s().posterTimes().lacks).toBeNull()
  })

  it('whose file is not where it was is said to be missing, with the way to Upload and nothing to try again', async () => {
    const p = withSong(openProject())
    await open({ ...p, assets: p.assets.map((a) => ({ ...a, offline: true }) as MediaAsset) })
    expect(helper.beats).toEqual([])
    expect(fold().slice(1)).toEqual(['song.wav is not where it was, so the posters go by length. Find it in Upload.', 'Upload'])
    click(m.all().find((el) => el.type === 'button' && wordsOf(el) === 'Upload')!)
    expect(s().shelfTool).toBe('upload')
  })
})

describe('a sound that lies on a track like any other', () => {
  it('is asked about though the fold is shut, gives its beats, and only ends with the posters when it is said to be a song', async () => {
    await open(withSound(openProject()))
    expect(fold()).toEqual(['TimingSong', 'Is song.wav a song, or your voice?', 'A song', 'My voice'])
    const [laid] = now().clips
    await build()
    expect(ends().every(onBeat)).toBe(true)
    expect(now().clips.find((c) => c.id === 'song-1')).toBe(laid)
    expect(s().posterSaid()).not.toContain('song')
    useEditor.setState({ past: [] })
    click(one('data-poster-name', 'song'))
    expect([fold(), s().past.length]).toEqual([['TimingSong'], 1])
    expect(footSays()).toEqual(['The song will end with the last poster.'])
    await build()
    expect(now().clips.find((c) => c.id === 'song-1')!.duration).toBe(Math.max(...ends()))
    expect(clearPosters(now()).clips.find((c) => c.id === 'song-1')).toEqual(laid)
  })

  it('is the voice where it lies after My voice, and Add a voice with its file lays no second one', async () => {
    for (const way of ['press', 'pick'] as const) {
      await open(withSound(openProject()))
      s().setPosterTiming('voice')
      m.render()
      expect(fold()).toEqual(expect.arrayContaining(['Is song.wav a song, or your voice?', 'Or add another one.']))
      useEditor.setState({ past: [] })
      const [laid] = now().clips
      helper.picked = [now().assets.find((a) => a.id === 'song')!.path]
      click(way === 'press' ? one('data-poster-name', 'voice') : one('data-poster-add', 'voice'))
      await rest()
      m.render()
      expect(now().clips).toEqual([laid])
      expect(now().tracks.find((t) => t.id === laid.trackId)!.dialogue).toBe(true)
      expect([s().posterTimes().by, s().posterTimes().asks, s().past.length]).toEqual(['voice', undefined, 1])
      expect(fold()).toContain('3dit has to hear the words of song.wav once.')
      s().undo()
      expect(now().tracks.some((t) => t.dialogue)).toBe(false)
    }
  })

  it('whose words were read sets no times before it is named, and a press is there for it without a line in the box', async () => {
    const p = withSound(openProject())
    await open({ ...p, transcripts: { song: said('song') } }, { words: [] })
    expect(fold()).toEqual(['TimingBy length', 'Is song.wav a song, or your voice?', 'A song', 'My voice'])
    click(one('data-poster-name', 'voice'))
    expect(all('data-poster-timing')).toEqual([])
    expect(all('data-poster-said-words', 'use')).toHaveLength(1)
  })
})

describe('a voice', () => {
  it('is listened to by a Build that finds no words of it, and then each poster is where its line is said', async () => {
    await open(withVoice(openProject()))
    expect(fold()).toContain('3dit has to hear the words of take.wav once.')
    expect(helper.heard).toEqual([])
    const done = s().buildPosters()
    await rest(500)
    expect(s().posterWork?.line).toBe('Listening to your voice…')
    m.render()
    expect(fold()).toContain('Listening to take.wav')
    helper.tell!()
    await rest(1500)
    await done
    m.render()
    // Four words from .6 s on and a second: the next line begins at 2.8 s, and its poster three frames before.
    expect(ends()[0]).toBe(84 - 3)
    expect(now().clips.find((c) => c.id === 'take-1')).toEqual(clipOn('take', now().tracks.at(-1)!.kind === 'audio' ? now().clips.find((c) => c.id === 'take-1')!.trackId : '', 40))
    expect(helper.heard).toEqual(['take'])
    // The posters go first, and the words stay: they are not to be heard twice.
    s().undo()
    expect(posters()).toEqual([])
    expect(now().transcripts.take).toBeDefined()
  })

  it('Stop while it listens stops that too, and nothing is placed; an Undo while it prints takes back the Build and not the words', async () => {
    await open(withVoice(openProject()))
    const done = s().buildPosters()
    await rest(500)
    s().cancelPosters()
    await rest(500)
    await done
    expect([helper.stopped, posters(), now().transcripts]).toEqual([['take'], [], {}])

    main.printGate = new Promise(() => undefined)
    s().setPosterPictures(s().posterList().lines[0].id, [{ prop: 'camera' }])
    const again = s().buildPosters()
    await rest(500)
    helper.tell!()
    await rest(1500)
    expect(s().postersBuilding).toBe(true)
    s().undo()
    await again
    expect(s().postersBuilding).toBe(false)
    expect(now().transcripts.take).toBeDefined()
  })

  it('Listen reads it before any Build, and the rows say which line is not in it', async () => {
    helper.lines = LINES.filter((_, i) => i !== 2)
    await open(withVoice(openProject()))
    click(one('data-poster-listen'))
    await rest(100)
    helper.tell!()
    await rest()
    m.render()
    expect(fold()).toEqual(['TimingVoice'])
    expect(all('data-poster-unheard')).toHaveLength(1)
    const rows = m.all()
    const at = rows.findIndex((el) => 'data-poster-unheard' in el.props)
    expect(rows.slice(0, at).filter((el) => 'data-poster-row' in el.props)).toHaveLength(3)
    // Not one of them: then the fold says it, and no row.
    s().typePosterWords('Nobody ever spoke these\nNor any others')
    s().settlePosters(true)
    await rest()
    m.render()
    expect(all('data-poster-unheard')).toEqual([])
    expect(fold()).toContain('None of your lines is heard in take.wav, so the posters go by length.')
  })

  it('a line that is said, but not where it stands in the box, is told apart from one that nobody said', async () => {
    await open({ ...withVoice(openProject()), transcripts: { take: said('take') } }, { words: [LINES[2], LINES[0], LINES[1], 'Nobody ever spoke this', LINES[3]] })
    expect(all('data-poster-unheard').map((el) => wordsOf(el).trim())).toEqual(['Said in another place. Put the lines in the order you say them.', 'Not heard in the recording.'])
  })

  it('without the speech model or the helper the posters go by length, and what is missing stands there with its press', async () => {
    const byLength = await length()
    await open(withVoice(openProject()), { model: { present: false, bytes: 464e6, host: 'example.org', model: 'small' } })
    expect(fold()).toContain('3dit has to hear the words of take.wav once.')
    expect(all('data-speech-press')).toHaveLength(1)
    // The press alone: beside it there was room for one letter of the pool's words.
    expect(wordsOf(one('data-speech-press'))).not.toContain('Transcribe')
    expect(all('data-poster-listen')).toEqual([])
    await build()
    expect([ends(), helper.heard]).toEqual([byLength, []])
    await open(withVoice(openProject()), { state: { state: 'absent' }, model: null })
    expect(fold().slice(1)).toEqual(['Hearing the words , so the posters go by length.', 'needs the AI helper'])
  })
})

describe('the words that were said', () => {
  const press = (): string[] => all('data-poster-said-words').map((el) => wordsOf(el).trim())

  it('go into an empty box as they were heard, a sentence a line, in one step, and the posters come when they are said', async () => {
    helper.lines = ['So the light was perfect.', 'She said yes!', 'We opened our little cafe in March and nobody came for the first two weeks of it.']
    await open(withVoice(openProject()), { words: [] })
    expect([press(), all('data-poster-timing'), all('data-poster-add')]).toEqual([['Use the words I said'], [], []])
    click(one('data-poster-said-words'))
    await rest(300)
    m.render()
    expect([press(), one('data-poster-said-words').props.disabled]).toEqual([['Listening to your voice'], true])
    helper.tell!()
    await rest()
    m.render()
    const { words } = s().posterList()
    expect(words.split('\n').slice(0, 2)).toEqual(helper.lines.slice(0, 2))
    expect(words.split('\n').length).toBeGreaterThan(3)
    expect(words.replace(/\n/g, ' ')).toBe(helper.lines.join(' '))
    // Nothing is left to press: they stand in the box.
    expect(press()).toEqual([])
    expect(s().posterPlan().plan!.heard!.every(Boolean)).toBe(true)
    s().undo()
    expect(s().posterList().words).toBe('')
    expect(now().transcripts.take).toBeDefined()
  })

  it('never by themselves, never over what stands there without the press that says so, and not over what was typed while they were heard', async () => {
    await open({ ...withVoice(openProject()), transcripts: { take: said('take', ['They are other words.']) } })
    expect([press(), s().posterList().words]).toEqual([['Use the words I said instead'], LINES.join('\n')])
    click(one('data-poster-said-words'))
    expect([s().posterList().words, s().past.length]).toEqual(['They are other words.', 1])
    s().undo()
    expect(s().posterList().words).toBe(LINES.join('\n'))

    await open(withVoice(openProject()), { words: [] })
    click(one('data-poster-said-words'))
    await rest(300)
    s().typePosterWords('I am typing already')
    helper.tell!()
    await rest()
    m.render()
    expect(s().posterList().words).toBe('I am typing already')
    expect(press()).toEqual(['Use the words I said instead'])
  })

  it('are not to be had without a voice, without what hears one, or where there are none; an empty box says how to bring a voice', async () => {
    await open(openProject(), { words: [] })
    expect([press(), all('data-poster-add', 'voice').length]).toEqual([[], 1])
    await open(openProject())
    expect([press(), all('data-poster-add')]).toEqual([[], []])
    await open(withVoice(openProject()), { words: [], state: { state: 'absent' } })
    expect([press(), fold().slice(1)]).toEqual([[], ['Hearing the words , so the posters go by length.', 'needs the AI helper']])
    await open({ ...withVoice(openProject()), transcripts: { take: said('take', []) } })
    expect(press()).toEqual([])
    expect(fold()).toContain('No words are heard in take.wav, so the posters go by length.')
  })
})

describe('the fold', () => {
  it('says what sets the times, is quiet where nothing is in the way, and a choice moves nothing before the next Build', async () => {
    await open(openProject())
    expect(fold()).toEqual(['TimingBy length'])
    unfold()
    expect(fold().at(-1)).toMatch(/^Each poster stays long enough to read: \d+ s in all\.$/)
    await build()
    const before = posters()
    click(one('data-poster-time', 'song'))
    expect(fold()).toContain('No song on the timeline yet.')
    expect(s().past).toHaveLength(2)
    expect(footSays()).toEqual([NOTHING_CHANGED])
    s().update(withSong)
    m.render()
    await rest()
    m.render()
    expect(fold()).toContain('The posters change on the beats of song.wav.')
    expect(posters()).toEqual(before)
    expect(footSays()).toEqual(['Build again to put them on the song.', STAYS])
    click(one('data-poster-time', 'length'))
    expect(footSays()).toEqual(['The song will end with the last poster.'])
    s().undo()
    expect(s().posterTimes().by).toBe('song')
  })

  it('a song that is over too soon is listened to under a voice and by length too, and a Build waits for it', async () => {
    const short = (p: Project): Project => ({ ...withSong(p), assets: withSong(p).assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 6 * FPS } : a)), clips: withSong(p).clips.map((c) => (c.assetId === 'song' ? { ...c, duration: 6 * FPS } : c)) })
    const again = (): Clip[] => now().clips.filter((c) => c.assetId === 'song' && c.generatedBy?.rule === 'posters.song')
    for (const by of ['voice', 'length'] as const) {
      let tell = (_: MusicAnalysis | null): void => undefined
      helper.answer = () => new Promise((yes) => (tell = yes))
      helper.beats = []
      const p = by === 'voice' ? withVoice(short(openProject())) : short(openProject())
      await open({ ...p, transcripts: { take: said('take') }, posters: { ...p.posters!, timing: by } })
      expect(helper.beats.map(({ path }) => path)).toEqual([`/sound/${app}/song.wav`])
      expect(s().posterPlan().plan).toBeNull()
      void s().buildPosters()
      await rest()
      expect([s().posterWork?.line, posters().length]).toEqual(['Finding the beats of the song…', 0])
      tell({ ...beatsOf(6), loop: { fromMs: 500, toMs: 4500 } })
      await rest(5000)
      m.render()
      expect(s().posterSaid()).toMatch(/The song repeats to the end\.$/)
      expect(again().length).toBeGreaterThan(0)
      expect(again()[0].start).toBe(135 - 3)
      if (all('data-poster-song-once').length === 0) unfold()
      expect(fold()).toContain('song.wav is over too soon, so it repeats.')
      const steps = s().past.length
      click(one('data-poster-song-once', 'on'))
      expect(fold()).toContain('song.wav is over too soon.')
      expect([footSays()[0], s().past.length]).toEqual(['The song will play once.', steps + 1])
      await build()
      expect(again()).toEqual([])
      click(one('data-poster-song-once', 'off'))
      expect(footSays()[0]).toBe('The song will repeat to the end.')
      useCatalog.setState({ ...useCatalog.getState(), root: `/timing/${(app += 1)}/assets` })
    }
    // Long enough for all there is to say, it is not listened to, and ends with them.
    helper.beats = []
    const long = withVoice(withSong(openProject()))
    const take = { ...long, clips: long.clips.map((c) => (c.assetId === 'take' ? { ...c, duration: 10 * FPS } : c)), transcripts: { take: said('take') } }
    for (const by of ['voice', 'length'] as const) {
      await open({ ...take, posters: { ...take.posters!, timing: by } })
      await build()
      expect(clipEnd(now().clips.find((c) => c.assetId === 'song')!), by).toBe(Math.max(...posters().map(clipEnd)))
    }
    expect(helper.beats).toEqual([])
  })

  it('without the helper it is played again from its beginning', async () => {
    const p = withSong(openProject())
    await open({ ...p, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 6 * FPS } : a)), clips: p.clips.map((c) => (c.assetId === 'song' ? { ...c, duration: 6 * FPS } : c)) }, { state: { state: 'missing' } })
    await build()
    const [one_] = now().clips.filter((c) => c.generatedBy?.rule === 'posters.song')
    expect([one_.start, one_.inPoint]).toEqual([5 * FPS, 0])
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
    // And of a file with nothing in its first second and a half from where something is heard.
    main.forge.peaks = async () => ({ values: Array.from({ length: 4000 }, (_, i) => (i < 1000 ? 0 : 0.5)).flatMap((v) => [-v, v]), durationMs: 6000 })
    useCatalog.setState({ ...useCatalog.getState(), root: `/timing/${(app += 1)}/assets` })
    const q = withSong(openProject())
    await open({ ...q, assets: q.assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 6 * FPS } : a)), clips: q.clips.map((c) => (c.assetId === 'song' ? { ...c, duration: 6 * FPS } : c)) }, { state: { state: 'missing' } })
    await build()
    const [late] = now().clips.filter((c) => c.generatedBy?.rule === 'posters.song')
    expect([late.start, late.inPoint]).toEqual([5 * FPS, 45])
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
  })

  it('a song that is played again is dragged to where there is room for all of it, and each time of it for itself', async () => {
    const p = withVoice(withSong(openProject()))
    const [song, take] = p.clips
    await open({ ...p, posters: { ...p.posters!, timing: 'length' }, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 6 * FPS } : a)), clips: [{ ...song, duration: 6 * FPS }, { ...take, start: 1000 }] }, { state: { state: 'missing' } })
    await build()
    const times = (): Clip[] => now().clips.filter((c) => c.generatedBy?.rule === 'posters.song')
    const places = (): number[] => [now().clips.find((c) => c.id === song.id)!, ...times()].map((c) => c.start)
    const [was] = [places()]
    const long = Math.max(...times().map(clipEnd))
    expect(long).toBeGreaterThan(300)
    // On its own track by a frame it goes by a frame.
    s().moveClip(song.id, 1)
    expect(places()).toEqual(was.map((at) => at + 1))
    s().undo()
    // It would fit before the voice, and its times would not.
    s().moveClip(song.id, 1000 - 7 * FPS, take.trackId)
    expect(places()).toEqual(was.map((at) => at + 1000 + 40 * FPS))
    s().undo()
    s().moveClip(times()[0].id, 1100, take.trackId)
    expect(places()).toEqual([was[0], 1000 + 40 * FPS, ...was.slice(2)])
  })

  it('is not there before a line is typed', async () => {
    await open(openProject(), { words: [] })
    expect(all('data-poster-timing')).toEqual([])
  })

  it('a song or a voice that is muted is said to be', async () => {
    const mute = (p: Project): Project => ({ ...p, clips: p.clips.map((c) => ({ ...c, muted: true })), })
    for (const [timing, make] of [['song', withSong], ['voice', withVoice]] as const) {
      await open(mute(make(openProject())))
      s().setPosterTiming(timing)
      m.render()
      expect(fold()).toContain(`The ${timing} on the timeline is muted, so the posters go by length.`)
    }
  })

  it('what the page asks for in a selector is the same object while nothing changed', async () => {
    await open(withVoice(withSound(openProject())))
    const asked = [s().posterTimes(), s().posterPlan()]
    expect(s().posterTimes().asks).toBeDefined()
    s().setPlayhead(9)
    useEditor.setState({ zoom: 2 } as never)
    expect([s().posterTimes(), s().posterPlan()].map((one, i) => one === asked[i])).toEqual([true, true])
    // An edit that is nothing to the times makes no other answer of them.
    s().update((p) => ({ ...p, name: 'Another' }))
    expect(s().posterTimes()).toBe(asked[0])
  })

  it('how long a poster stays goes by the beat on a song, and is the voice’s with a voice', async () => {
    await open(withSong(openProject()))
    click(all('data-poster-open')[1])
    const stays = (): string => wordsOf(one('data-poster-seconds'))
    const press = (name: string): El => one('aria-label', name)
    const was = Number(stays().replace(' s', ''))
    click(press('Longer'))
    expect(Number(stays().replace(' s', ''))).toBeCloseTo(was + 0.5, 5)
    click(press('Shorter'))
    click(press('Shorter'))
    expect(Number(stays().replace(' s', ''))).toBeCloseTo(was - 0.5, 5)
    expect(m.all().some((el) => el.type === 'button' && wordsOf(el) === 'By the song')).toBe(true)
    await build()
    expect(ends().every(onBeat)).toBe(true)

    await open({ ...withVoice(openProject()), transcripts: { take: said('take') } })
    click(all('data-poster-open')[1])
    expect([press('Longer').props.disabled, press('Shorter').props.disabled]).toEqual([true, true])
    // Six words and a second.
    expect(stays()).toBe('2.8 s')
  })
})

describe('Add a song and Add a voice', () => {
  it('lay the file from where something is heard in it, a voice a breath before that, and all of one that begins at once', async () => {
    /** Forty seconds as main draws them, 4000 to the file: a quiet room, and then somebody or something loud. */
    const drawn = (quiet: number, room: number): number[] => Array.from({ length: 4000 }, (_, i) => (i < quiet * 100 || (i - quiet * 100) % 60 > 40 ? room : 0.5)).flatMap((v) => [-v, v])
    for (const [kind, quiet, room, inPoint] of [['song', 2, 0, 60], ['voice', 2, 0.02, 54], ['song', 0.2, 0, 0], ['voice', 0.4, 0.02, 0]] as const) {
      await open(openProject())
      s().setPosterTiming(kind)
      Object.assign(main.forge, { peaks: async () => ({ values: drawn(quiet, room), durationMs: 40_000 }) })
      helper.picked = [`/pick/${kind}.wav`]
      await s().addPosterSound(kind)
      expect(Math.abs(now().clips[0].inPoint - inPoint), `${kind} ${quiet}`).toBeLessThanOrEqual(1)
      expect(now().clips[0]).toMatchObject({ start: 0, duration: 40 * FPS - now().clips[0].inPoint })
    }
  })

  it('bring the file in and lay it from where the posters begin, on a track of its own, in one step', async () => {
    const film = (p: Project): Project => ({ ...p, assets: [...p.assets, { ...photoAt('film'), id: 'film' }], clips: [clipOn('film', p.tracks[0].id, 5)] })
    for (const kind of ['song', 'voice'] as const) {
      await open(film(openProject()))
      s().setPosterTiming(kind)
      useEditor.setState({ past: [], future: [] })
      m.render()
      const before = now()
      helper.picked = [`/pick/${kind}.wav`]
      click(one('data-poster-add', kind))
      await rest()
      const clip = now().clips.at(-1)!
      expect(clip).toMatchObject({ start: 5 * FPS, duration: 40 * FPS, inPoint: 0, volume: 1 })
      const track = now().tracks.find((t) => t.id === clip.trackId)!
      expect([track.kind, track.dialogue === true, now().clips.filter((c) => c.trackId === track.id).length]).toEqual(['audio', kind === 'voice', 1])
      expect(s().posterTimes().lacks).toBe(kind === 'song' ? null : 'unheard')
      expect(s().past).toHaveLength(1)
      s().undo()
      expect(now()).toBe(before)
    }
  })

  it('go on a new track where the others hold something, and say so where there is none left', async () => {
    let p = withSong(openProject())
    await open(p)
    helper.picked = ['/pick/voice.wav']
    await s().addPosterSound('voice')
    const [song, voice] = [now().clips[0], now().clips.at(-1)!]
    expect(voice.trackId).not.toBe(song.trackId)
    expect(now().tracks.find((t) => t.id === song.trackId)!.dialogue).toBeUndefined()

    p = withSong(openProject())
    while (trackCount(p) < MAX_TRACKS) p = addTrack(p, 'video')
    p = { ...p, tracks: p.tracks.map((t) => (t.kind === 'audio' && t.id !== p.clips[0].trackId ? { ...t, locked: true } : t)) }
    await open(p)
    await s().addPosterSound('voice')
    expect(now().clips).toHaveLength(1)
    expect(s().notices.map((n) => n.text)).toEqual([NO_SOUND_TRACK])
  })

  it('do nothing when the box is shut, when another project is open by then, and with a file that has no sound', async () => {
    await open(openProject())
    const before = now()
    await s().addPosterSound('song')
    expect(now()).toBe(before)
    helper.picked = ['/pick/silent.wav']
    await s().addPosterSound('song')
    expect(now().clips).toEqual([])
    expect(s().notices.map((n) => n.text)).toEqual([NO_SOUND_FILE])

    const other = openProject([], { id: 'other' })
    Object.assign(main.forge, { pickMedia: async () => (useEditor.setState({ project: other, projectGeneration: s().projectGeneration + 1 }), ['/pick/song.wav']) })
    await s().addPosterSound('song')
    expect(now()).toBe(other)
  })
})
