import { readFileSync, readdirSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG_VERSION, type CatalogEntry } from '@shared/assets/catalog'
import { PROP_RULE } from '@shared/automation/apply'
import { PROP_SOUND_GAIN } from '@shared/edit/propSounds'
import { deserializeProject, serializeProject } from '@shared/project'
import { MAX_TRACKS, PROP_SOUND_LANE_NAME, addTrack, emptyProject, isPropSound, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { inOneStep, useEditor } from '../../src/renderer/src/store'

/*
 * The sound of a prop, through the real store: every door a prop comes in by
 * brings it, every edit that changes a prop changes it, and each press is one
 * undo step with its sound in it. What the sound is and where it goes is
 * tests/propSounds.test.ts.
 */

const ROOT = resolve(__dirname, '../..')
const APP = '/Applications/3dit.app/Contents/Resources/assets/app_props'
const PACK = '/Users/me/pack'
const entry = (name: string, file = `${APP}/${name}.png`): CatalogEntry => ({ id: `prop:${name}`, kind: 'prop', name, file, tags: [], meta: {} })
const picture = (id: string, path: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path, name: basename(path).split('.')[0], kind: 'image', durationFrames: 300, width: 768, height: 768, fps: null, hasVideo: true, hasAudio: false, size: 10, library: true, ...over
})
const talk = picture('talk', '/v/talk.mov', { kind: 'video', durationFrames: 30 * 120, width: 1920, height: 1080, fps: 30, hasAudio: true, library: undefined })
const song = picture('song', '/m/song.mp3', { kind: 'audio', durationFrames: 3000, hasVideo: false, hasAudio: true, library: undefined })
const CAMERA = picture('camera', `${APP}/camera.png`)
const clip = (id: string, assetId: string, trackId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** Each word twenty seconds after the last. */
const said = (...words: string[]): Transcript => ({
  assetId: 'talk', language: 'en', model: 'test', durationMs: 120_000, segments: [],
  words: words.map((text, index) => ({ index, text, startMs: 1000 + index * 20_000, endMs: 1400 + index * 20_000, confidence: null }))
})

let calls = 0
let entries: CatalogEntry[] = []
const placeAsset = vi.fn(async (file: string): Promise<MediaAsset> => picture(`placed-${++calls}`, file.startsWith('/') ? file : `${PACK}/${file}`))

const state = useEditor.getState
const project = (): Project => state().project
const sounds = (): Clip[] => project().clips.filter(isPropSound)
const fileOf = (c: Clip): string => basename(project().assets.find((a) => a.id === c.assetId)!.path)
/** [the prop's own picture, its sound's file, the frame of both], in time: every sound stands on its prop's first frame. */
const heard = (): [string, string, number][] =>
  sounds().sort((a, b) => a.start - b.start).map((c) => {
    const prop = project().clips.find((p) => p.id === c.forGraphic)!
    expect(prop.start).toBe(c.start)
    return [fileOf(prop), fileOf(c), c.start]
  })
const lanes = (): string[] => project().tracks.filter((t) => t.name === PROP_SOUND_LANE_NAME).map((t) => t.id)
const scene = (over: Partial<Project> = {}, ...clips: Clip[]): void =>
  useEditor.setState({
    project: { ...emptyProject(), assets: [talk, song, CAMERA], clips: [clip('c-talk', 'talk', 'v1', 0, { duration: 30 * 120 }), ...clips], transcripts: { talk: said('camera', 'rocket', 'phone') }, ...over },
    notices: [], past: [], future: []
  })
/** The press is one undo step: Undo is the project as it was, Redo is what the press made. */
const oneStep = async (press: () => unknown): Promise<void> => {
  const [before, steps] = [project(), state().past.length]
  await press()
  const after = project()
  expect(state().past.length - steps).toBe(1)
  state().undo()
  expect(project()).toBe(before)
  state().redo()
  expect(project()).toBe(after)
}
/** A camera at frame 300 of V2, placed as a click in the Library places it, and its id. */
const withCamera = async (): Promise<string> => {
  scene()
  await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
  expect(heard()).toEqual([['camera.png', 'shutter.wav', 300]])
  return sounds()[0].forGraphic!
}
const at = (id: string): Clip => project().clips.find((c) => c.id === id)!

beforeEach(() => {
  calls = 0
  entries = [entry('camera'), entry('rocket'), entry('phone')]
  placeAsset.mockClear()
  vi.stubGlobal('window', {
    forge: { placeAsset, assetCatalog: async () => ({ catalog: { version: CATALOG_VERSION, generatedAt: '', scannedFrom: PACK, entries }, root: PACK, exists: true }) }
  })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

describe('the doors, counted in the source', () => {
  /** Every action of store.ts that puts a clip on the timeline, and what an app's own prop does there. A new one fails here until it says. */
  const DOORS: Record<string, 'brings its sound' | string> = {
    addAssetToTimeline: 'brings its sound',
    placeLibraryAsset: 'brings its sound',
    placePoolAsset: 'brings its sound',
    applyPropRule: 'brings its sound',
    placeCopies: 'a copy has its original’s (edit/recipes.ts pasteClipboard)',
    splitAt: 'the first part keeps it (settlePropSounds)',
    addTextClip: 'draws itself',
    addSolidClip: 'draws itself',
    addPaperClip: 'draws itself',
    addGraphicClip: 'draws itself',
    addCarouselClip: 'draws itself',
    addAdjustmentLayer: 'draws itself',
    placeTitle: 'draws itself',
    addAuditionToTimeline: 'a sound of the Library’s',
    buildReel: 'only the person’s pictures (automation/reel.ts)',
    buildOnePhotoReel: 'only the person’s pictures (automation/onePhoto.ts)',
    buildFilmstrip: 'only the person’s pictures',
    buildGrid: 'only the person’s pictures',
    buildStrips: 'copies of the shot below, a flash of each: no prop lands'
  }
  const SITE = /clips: \[\s*\.\.\.[\w.]+\.clips,|clips = clips\.flatMap\(|placeClipboard\(/g

  it('each door of the store is named here, and those that bring a sound ask for it', () => {
    const source = readFileSync(join(ROOT, 'src/renderer/src/store.ts'), 'utf8')
    const actions = [...source.matchAll(/^  (\w+): (?:async )?\(/gm)]
    const found = new Map<string, string>()
    for (const site of source.matchAll(SITE)) {
      const own = actions.filter((a) => a.index < site.index).at(-1)!
      const next = actions.find((a) => a.index > site.index)
      found.set(own[1], source.slice(own.index, next?.index))
    }
    expect([...found.keys()].sort()).toEqual(Object.keys(DOORS).sort())
    for (const [action, body] of found) expect([action, body.includes('withPropSounds(')]).toEqual([action, DOORS[action] === 'brings its sound'])
  })

  it('and each pure edit that adds a clip, which the store calls', () => {
    const PURE: Record<string, string> = {
      'automation/onePhoto.ts': 'only the person’s pictures',
      'automation/reel.ts': 'only the person’s pictures',
      'automation/sandwich.ts': 'a photo’s subject once more, above the text; only the person’s photos',
      'bestclips/music.ts': 'the song',
      'director/apply.ts': 'never a Library file (director/menu.ts poolOf)',
      'director/apply2.ts': 'never a Library file',
      'edit/propSounds.ts': 'the sounds themselves',
      'edit/recipes.ts': 'a copy has its original’s; a take; the sound of a shot',
      'edit/splitVocals.ts': 'halves of a sound',
      'graphics/apply.ts': 'draws itself',
      'posters/arrange.ts': 'the store’s Build asks for them (postersStore.test.ts)',
      'posters/songAgain.ts': 'the other times of a song, which go with it',
      'posters/songEnd.ts': 'the pieces of the song the posters end',
      'posters/songWhole.ts': 'the pieces of that song, back again',
      'posters/sounds.ts': 'the song or the voice the posters go by',
      'posters/talkFollow.ts': 'the talk’s posters as a drag found them, back again',
      'timeline.ts': 'a freeze frame, of a video'
    }
    const shared = join(ROOT, 'src/shared')
    const files = readdirSync(shared, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
    const adds = files.filter((f) => /clips(?:: | = )(?:\[\s*\.\.\.[\w.]*clips\b|[\w.]*clips\.flatMap\()/.test(readFileSync(join(shared, f), 'utf8')))
    expect(adds.map((f) => relative(shared, join(shared, f)).split('\\').join('/')).sort()).toEqual(Object.keys(PURE).sort())
  })

  it('and nobody counts the sounds’ tracks against the most there can be, nor all of them against the sounds', () => {
    const src = join(ROOT, 'src')
    const counts = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && /tracks\.length[^\n]*MAX_TRACKS/.test(readFileSync(join(src, f), 'utf8')))
      .map((f) => f.split('\\').join('/'))
    // Nor do the sounds count the person's against themselves: they have a number of their own.
    expect(counts).toEqual([])
  })

  it('every edit goes through the store’s one update, which settles the sounds', () => {
    const source = readFileSync(join(ROOT, 'src/renderer/src/store.ts'), 'utf8')
    expect([...source.matchAll(/settlePropSounds\(before, /g)]).toHaveLength(1)
  })
})

describe('a prop comes in', () => {
  it('from the Library, by a click or a drag: with its shutter, in the same undo step', async () => {
    scene()
    await oneStep(() => state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300))
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 300]])
    // The prop is what is selected, not its sound.
    expect(state().selectedClipIds).toEqual([sounds()[0].forGraphic])
    await oneStep(() => state().placeLibraryAsset(`${APP}/dog.png`, 'dog', 'v2', 305))
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 300], ['dog.png', 'dog.wav', 305]])
    expect(lanes()).toHaveLength(2)
  })

  it('from Upload, dropped or added with its button', async () => {
    scene()
    await oneStep(() => state().placePoolAsset('camera', 'v2', 60))
    await oneStep(() => state().addAssetToTimeline('camera'))
    // Added at the end of the first track, after the talk.
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 60], ['camera.png', 'shutter.wav', 3600]])
  })

  it.each<[string, string]>([
    ['a sticker', `${PACK}/library/raster/1f4f7.png`],
    ['a picture of the person’s own Library folder, called camera', `${PACK}/props/camera.png`]
  ])('%s brings nothing', async (_what, file) => {
    scene()
    await state().placeLibraryAsset(file, 'x', 'v2', 300)
    expect([project().clips.length, sounds().length, lanes().length]).toEqual([2, 0, 0])
  })

  it('nor does the person’s own picture, a video or a song', () => {
    scene({ assets: [talk, song, picture('mine', '/Users/me/camera.png', { library: undefined })] })
    for (const [asset, track] of [['mine', 'v2'], ['talk', 'v2'], ['song', 'a1']]) state().placePoolAsset(asset, track, 100)
    expect([project().clips.length, sounds().length, project().tracks.length]).toEqual([4, 0, 5])
  })

  it.each([0, 6, 15])('nine of them %d frames apart, and a photo of the person’s after them: each lands on the frame it was aimed at, as before there were sounds', async (gap) => {
    scene({ assets: [talk, song, picture('mine', '/Users/me/mine.png', { library: undefined })] })
    const names = ['camera', 'dog', 'cat', 'phone', 'siren', 'plant', 'cake', 'gift']
    for (const [i, name] of names.entries()) await state().placeLibraryAsset(`${APP}/${name}.png`, name, 'v2', 300 + i * gap)
    state().placePoolAsset('mine', 'v2', 300 + names.length * gap)
    expect(project().clips.filter((c) => c.id !== 'c-talk' && !isPropSound(c)).map((c) => c.start)).toEqual([...names, 'mine'].map((_, i) => 300 + i * gap))
    // Two sounds at a moment at the most, on two tracks of their own.
    expect(heard().slice(0, 2)).toEqual([['camera.png', 'shutter.wav', 300], ['dog.png', 'dog.wav', 300 + gap]])
    expect(lanes()).toHaveLength(2)
    // Deleted, they leave only the tracks the pictures needed.
    state().selectMany(project().clips.filter((c) => c.id !== 'c-talk' && !isPropSound(c)).map((c) => c.id))
    state().deleteSelection()
    expect([sounds().length, lanes().length]).toEqual([0, 0])
  })

  it('with the most tracks there can be it is heard as well, and nothing is said', async () => {
    let p: Project = emptyProject()
    while (p.tracks.length < MAX_TRACKS) p = addTrack(p, 'video')
    scene({ tracks: p.tracks })
    await oneStep(() => state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300))
    expect([heard(), state().notices.length]).toEqual([[['camera.png', 'shutter.wav', 300]], 0])
    expect(project().tracks.slice(0, MAX_TRACKS)).toEqual(p.tracks)
    // Deleted, its track goes with it, and the twelve stay.
    state().deleteSelection()
    expect([sounds().length, project().tracks]).toEqual([0, p.tracks])
  })
})

describe('how loud it is', () => {
  /** A talk whose file is read as its waveform is, when `read` says so: at this peak, or not at all. */
  const quietTalk = (path: string, peak: number | null): { reads: ReturnType<typeof vi.fn>; read: () => void } => {
    let read = (): void => undefined
    const asked = new Promise<void>((done) => (read = done))
    const reads = vi.fn(async (_path: string, buckets: number) => {
      await asked
      if (peak === null) throw new Error('ffmpeg could not read it')
      return { values: Array.from({ length: buckets * 2 }, (_, i) => (i % 2 ? peak : -peak)), buckets, durationMs: 120_000 }
    })
    Object.assign((window as unknown as { forge: object }).forge, { peaks: reads })
    scene({ assets: [{ ...talk, path }, song, CAMERA] })
    return { reads, read }
  }
  const levels = (): number[] => sounds().map((c) => c.volume)

  it('is by the voice it lands over: once that is read, in the step that placed it, and from then on as it lands', async () => {
    const { reads, read } = quietTalk('/v/quiet.mov', 0.05)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    state().moveClip(sounds()[0].forGraphic!, 320)
    state().moveClip(sounds()[0].forGraphic!, 340)
    state().undo()
    // Saved meanwhile: the level is something to save again.
    useEditor.setState({ dirty: false })
    expect(levels()).toEqual([PROP_SOUND_GAIN])
    const steps = state().past.length
    read()
    await vi.waitFor(() => expect(levels()).toEqual([0.07]))
    expect([state().past.length, state().dirty]).toEqual([steps, true])
    // A redo and an undo of what was done before it was read bring no loud one back.
    state().redo()
    expect([heard()[0][2], ...levels()]).toEqual([340, 0.07])
    state().undo()
    state().undo()
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 300]])
    expect(levels()).toEqual([0.07])
    state().undo()
    expect(sounds()).toEqual([])
    state().redo()
    expect(levels()).toEqual([0.07])
    await state().placeLibraryAsset(`${APP}/dog.png`, 'dog', 'v2', 900)
    expect(levels()).toEqual([0.07, 0.07])
    expect(reads).toHaveBeenCalledTimes(1)
    // Place props too, and the switch.
    state().clearPropRule()
    await state().applyPropRule()
    expect(new Set(levels())).toEqual(new Set([0.07]))
    state().setPropSounds(false)
    state().setPropSounds(true)
    expect(new Set(levels())).toEqual(new Set([0.07]))
  })

  it('with its voice deleted or muted, and nothing else to hear, it is as it landed, in that one step, and the voice brings its level back', async () => {
    const { read } = quietTalk('/v/quiet-3.mov', 0.05)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    await state().placeLibraryAsset(`${APP}/dog.png`, 'dog', 'v2', 900)
    read()
    await vi.waitFor(() => expect(levels()).toEqual([0.07, 0.07]))
    state().setClipVolume(sounds()[1].id, 0.9)
    // The voice gone, in a step that Undo takes back by value.
    await oneStep(() => state().removeClip('c-talk'))
    expect(levels()).toEqual([PROP_SOUND_GAIN, 0.9])
    state().undo()
    expect(levels()).toEqual([0.07, 0.9])
    const talkTrack = at('c-talk').trackId
    state().toggleTrackMuted(talkTrack)
    expect(levels()).toEqual([PROP_SOUND_GAIN, 0.9])
    state().toggleTrackMuted(talkTrack)
    expect(levels()).toEqual([0.07, 0.9])
  })

  it('and with the voice and a song deleted one after the other, or turned up before, or drawn down to nothing', async () => {
    const { read } = quietTalk('/v/quiet-5.mov', 0.05)
    // A file of its own: what is read of one is kept for the tests after this.
    state().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, path: '/m/quiet-5.mp3' } : a)), clips: [...p.clips, clip('c-song', 'song', 'a1', 0, { duration: 3000, volume: 0.1 })] }))
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    read()
    await vi.waitFor(() => expect(levels()).toEqual([0.07]))
    const film = project()
    const gone = (...ids: string[]): void => ids.forEach((id) => state().removeClip(id))
    const from = (press: () => void): number[] => (useEditor.setState({ project: film, past: [], future: [] }), press(), levels())
    expect(from(() => gone('c-talk'))).toEqual([0.07])
    expect(from(() => gone('c-talk', 'c-song'))).toEqual([PROP_SOUND_GAIN])
    expect(from(() => gone('c-song', 'c-talk'))).toEqual([PROP_SOUND_GAIN])
    expect(from(() => (state().setClipVolume('c-talk', 1.5), state().selectMany(['c-talk', 'c-song']), state().deleteSelection()))).toEqual([PROP_SOUND_GAIN])
    // The slider all the way down, and up again in the same drag: it has the level the drag found it with.
    const key = {}
    const draw = (...to: number[]): void => to.forEach((v) => inOneStep(key, () => state().setClipVolume('c-talk', v)))
    expect(from(() => (gone('c-song'), draw(0.8, 0.2, 0.01, 0)))).toEqual([PROP_SOUND_GAIN])
    draw(0.01, 0.4, 1)
    expect([levels(), state().past.length]).toEqual([[0.07], 2])
    // One that was drawn up from nothing in a drag of its own has the level for where the talk was let go.
    draw(0)
    state().commit()
    const up = {}
    for (const v of [0.01, 0.5, 1]) inOneStep(up, () => state().setClipVolume('c-talk', v))
    expect(levels()).toEqual([0.07])
    // And saved and opened between the two, it is still known whose level it is.
    const file = deserializeProject(JSON.parse(JSON.stringify(serializeProject(film, { appVersion: '1' })))).project
    useEditor.setState({ project: file, past: [], future: [] })
    gone('c-talk', 'c-song')
    expect(levels()).toEqual([PROP_SOUND_GAIN])
  })

  it('and when all that is left has not been read, once it is known that nobody speaks in it', async () => {
    const { read } = quietTalk('/v/quiet-4.mov', 0.05)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    read()
    await vi.waitFor(() => expect(levels()).toEqual([0.07]))
    let heardIt = (): void => undefined
    const waits = new Promise<void>((done) => (heardIt = done))
    Object.assign((window as unknown as { forge: object }).forge, {
      peaks: async (_path: string, buckets: number) => (await waits, { values: Array.from({ length: buckets * 2 }, () => 0.001), buckets, durationMs: 100_000 })
    })
    state().update((p) => ({ ...p, clips: [...p.clips, clip('shot', 'song', 'a1', 0)] }))
    state().removeClip('c-talk')
    expect(levels()).toEqual([0.07])
    const steps = state().past.length
    heardIt()
    await vi.waitFor(() => expect(levels()).toEqual([PROP_SOUND_GAIN]))
    expect(state().past.length).toBe(steps)
  })

  it('one the person set while it was being read stays as they set it', async () => {
    const { read } = quietTalk('/v/quiet-2.mov', 0.05)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    await state().placeLibraryAsset(`${APP}/dog.png`, 'dog', 'v2', 900)
    state().setClipVolume(sounds()[0].id, 0.9)
    read()
    await vi.waitFor(() => expect(levels()).toEqual([0.9, 0.07]))
  })

  it('a file that cannot be read is asked for once, and the sound is as it landed', async () => {
    const { reads, read } = quietTalk('/v/broken.mov', null)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 300)
    read()
    await new Promise((later) => setTimeout(later, 0))
    for (let at = 310; at < 330; at++) state().moveClip(sounds()[0].forGraphic!, at)
    await new Promise((later) => setTimeout(later, 0))
    expect([levels(), reads.mock.calls.length]).toEqual([[PROP_SOUND_GAIN], 1])
  })
})

describe('Place props', () => {
  it('each word’s prop has its own sound, in the one step; Regenerate gives them anew on the same track', async () => {
    scene()
    await oneStep(() => state().applyPropRule())
    const first = [['camera.png', 'shutter.wav', 30], ['rocket.png', 'swoosh.wav', 630], ['phone.png', 'phone_buzz.wav', 1230]]
    expect(heard()).toEqual(first)
    expect(sounds().every((c) => c.trackId === lanes()[0])).toBe(true)
    // Muted by the person: what is placed next is quiet too.
    state().toggleTrackMuted(lanes()[0])
    const track = project().tracks.find((t) => t.id === lanes()[0])
    await oneStep(() => state().applyPropRule())
    expect(heard()).toEqual(first)
    expect(project().tracks.filter((t) => t.name === PROP_SOUND_LANE_NAME)).toEqual([track])
    expect(project().assets.filter((a) => a.kind === 'audio').map((a) => a.name)).toEqual(['song', 'shutter', 'swoosh', 'phone buzz'])
  })

  it('pressed on words that match nothing, and Clear, take the sounds and their track away with the props', async () => {
    const empty = (): unknown[] => [sounds().length, lanes().length, project().assets.filter((a) => a.kind === 'audio').map((a) => a.id)]
    scene()
    await state().applyPropRule()
    await oneStep(() => state().clearPropRule())
    expect(empty()).toEqual([0, 0, ['song']])
    await state().applyPropRule()
    state().update((p) => ({ ...p, transcripts: { talk: said('nothing') } }))
    await oneStep(() => state().applyPropRule())
    expect(empty()).toEqual([0, 0, ['song']])
  })

  it('at the most tracks there can be the pictures have the tracks they need, and the sounds keep theirs', async () => {
    // Two tracks short of the most: the first press takes one for the props and one for the sounds.
    let p: Project = emptyProject()
    while (p.tracks.length < MAX_TRACKS - 2) p = addTrack(p, 'audio')
    scene({ tracks: p.tracks }, clip('mine', 'song', 'a1', 0), clip('over', 'talk', 'v2', 0, { duration: 3600 }))
    await state().applyPropRule()
    expect([project().tracks.length, heard().length]).toEqual([MAX_TRACKS, 3])
    // The person takes the props' own track for a picture: the next press has to climb over it.
    const props = project().clips.find((c) => c.generatedBy?.rule === PROP_RULE)!.trackId
    state().update((q) => ({ ...q, clips: [...q.clips.filter((c) => c.generatedBy?.rule !== PROP_RULE), clip('logo', 'talk', props, 0, { duration: 3600 }), ...q.clips.filter((c) => c.generatedBy?.rule === PROP_RULE)] }))
    await state().applyPropRule()
    expect(project().clips.filter((c) => c.generatedBy?.rule === PROP_RULE).map((c) => c.start)).toEqual([30, 630, 1230])
    expect(heard()).toHaveLength(3)
    expect(project().tracks.filter((t) => t.name !== PROP_SOUND_LANE_NAME)).toHaveLength(MAX_TRACKS)
  })

  it('pressed again on fewer words, a second track of theirs goes with the sound that needed it', async () => {
    scene()
    // An umbrella placed by hand: its rain rings on over the rocket, 35 frames later.
    await state().placeLibraryAsset(`${APP}/umbrella.png`, 'umbrella', 'v2', 595)
    await state().applyPropRule()
    expect([heard().length, lanes().length]).toEqual([4, 2])
    state().update((p) => ({ ...p, transcripts: { talk: said('camera') } }))
    await state().applyPropRule()
    expect([heard().length, lanes().length]).toEqual([2, 1])
  })
})

describe('an edit of the prop', () => {
  it('dragged, as a drag writes it: one step, and its sound on its first frame at every move', async () => {
    const id = await withCamera()
    await oneStep(() => {
      state().begin()
      for (let to = 299; to >= 100; to -= 7) {
        state().moveClip(id, to)
        expect(heard()).toEqual([['camera.png', 'shutter.wav', to]])
      }
      state().commit()
    })
  })

  it.each<[string, number, (id: string) => void]>([
    ['dragged with others', 340, (id) => state().moveSelectionTo(new Map([[id, 300], ['mine', 1000]]), 40)],
    ['dragged with its sound selected too', 340, (id) => state().moveSelectionTo(new Map([[id, 300], [sounds()[0].id, 300]]), 40)],
    ['nudged', 305, (id) => { state().select(id); state().nudgeSelection(5) }],
    ['trimmed at its start', 330, (id) => state().trimClipStart(id, 330)],
    ['trimmed at its end', 300, (id) => state().trimClipEnd(id, 305)],
    ['made longer', 300, (id) => state().setClipDuration(id, 200)],
    ['sent to the back', 300, (id) => state().sendToBack(id)],
    ['split', 300, (id) => state().splitAt(340, id)],
    ['closed up with a gap before it', 210, () => {
      state().update((p) => ({ ...p, clips: [...p.clips, clip('first', 'talk', 'v2', 0, { duration: 210 })] }))
      state().selectGapAt('v2', 250)
      state().deleteSelection()
    }]
  ])('%s, its sound is at its first frame', async (_what, start, press) => {
    const id = await withCamera()
    state().update((p) => ({ ...p, clips: [...p.clips, clip('mine', 'talk', 'v2', 1000)] }))
    press(id)
    expect(at(id).start).toBe(start)
    expect(heard()).toEqual([['camera.png', 'shutter.wav', start]])
  })

  it('an edit that pushes along the sounds’ own track moves none of them but the one it is about', async () => {
    await withCamera()
    await state().placeLibraryAsset(`${APP}/umbrella.png`, 'umbrella', 'v2', 100)
    await state().placeLibraryAsset(`${APP}/camera.png`, 'camera', 'v2', 400)
    const [start, tracks] = [heard(), lanes()]
    expect([start.map(([, , at]) => at), tracks.length]).toEqual([[100, 300, 400], 1])
    const rain = (): Clip => sounds().find((c) => c.start === 100)!
    const undone = (): void => {
      state().undo()
      expect(heard()).toEqual(start)
    }

    // Half as fast it is twice as long, and rings on where nothing else is.
    const long = rain().duration
    await oneStep(() => state().setClipSpeed(rain().id, 0.5))
    expect([heard(), rain().duration, lanes()]).toEqual([start, 2 * long, tracks])
    undone()
    // So long that it would ring over the next: that one is heard beside it.
    state().setClipSpeed(rain().id, 0.2)
    expect([heard(), rain().duration, lanes().length]).toEqual([start, 5 * long, 2])
    expect(sounds().filter((c) => c.trackId === rain().trackId).map((c) => c.start)).toEqual([100, 400])
    undone()
    // A gap between them closes nothing, so it is no step, and that is said.
    const before = [project(), state().past.length, state().dirty, state().notices.length] as const
    state().selectGapAt(tracks[0], 250)
    state().deleteSelection()
    expect([project() === before[0], state().past.length, state().dirty, state().selectedGap]).toEqual([true, before[1], before[2], null])
    expect(state().notices.slice(before[3]).map((n) => [n.text, n.tone])).toEqual([['The sound of a prop stays with its prop. Drag it to move it by itself.', 'info']])
    // One that is asked for a sound itself moves that one, and not the ones after it.
    const second = sounds().find((c) => c.start === 300)!.id
    const others = (): number[] => sounds().filter((c) => c.id !== second).map((c) => c.start).sort((a, b) => a - b)
    state().crossfadeWithPrevious(second)
    expect([at(second).start < 300, others()]).toEqual([true, [100, 400]])
    undone()
    state().setTransition(second, 'dissolve', 5)
    const joined = at(second).start
    expect([joined < 300, others()]).toEqual([true, [100, 400]])
    state().clearTransition(second)
    expect([at(second).start > joined, others()]).toEqual([true, [100, 400]])
  })

  it('Ripple delete before it: it moves up, and its sound with it', async () => {
    await withCamera()
    state().update((p) => ({ ...p, clips: [...p.clips, clip('first', 'talk', 'v2', 0, { duration: 100 })] }))
    state().select('first')
    await oneStep(() => state().rippleDeleteSelection())
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 200]])
  })

  it.each<[string, (id: string) => void]>([
    ['Delete', (id) => { state().select(id); state().deleteSelection() }],
    ['Ripple delete', (id) => { state().select(id); state().rippleDeleteSelection() }],
    ['Cut', (id) => { state().select(id); state().cutSelection() }],
    ['the clip menu’s Delete', (id) => state().removeClip(id)],
    ['its track deleted', (id) => state().removeTrack(at(id).trackId)],
    ['its picture taken out of the project', () => { state().removeAsset(project().assets.find((a) => a.name === 'camera')!.id); state().confirmRemoveAsset() }]
  ])('%s: gone with its sound and the sound’s file, and one Undo has both back', async (_what, press) => {
    const id = await withCamera()
    await oneStep(() => press(id))
    expect([sounds().length, project().assets.some((a) => a.name === 'shutter')]).toEqual([0, false])
    state().undo()
    expect(heard()).toEqual([['camera.png', 'shutter.wav', 300]])
  })

  it('copied and pasted, duplicated, and cut and pasted: each has a sound of its own, in one step', async () => {
    const id = await withCamera()
    state().select(id)
    state().copySelection()
    state().setPlayhead(900)
    await oneStep(() => state().pasteClipboard())
    expect(heard().map(([, file, start]) => [file, start])).toEqual([['shutter.wav', 300], ['shutter.wav', 900]])
    state().select(id)
    await oneStep(() => state().duplicateSelection())
    expect(heard().map(([, , start]) => start)).toEqual([300, 390, 900])
    state().selectMany(project().clips.filter((c) => c.assetId === at(id).assetId).map((c) => c.id))
    state().cutSelection()
    expect(sounds()).toEqual([])
    state().setPlayhead(0)
    await oneStep(() => state().pasteClipboard())
    expect(heard().map(([, file, start]) => [file, start])).toEqual([['shutter.wav', 0], ['shutter.wav', 90], ['shutter.wav', 600]])
  })

  it('the project’s frame rate changed: both are at the same moment still', async () => {
    const id = await withCamera()
    state().setFrameRate(24)
    expect([at(id).start, sounds()[0].start, project().settings.fps]).toEqual([240, 240, 24])
  })
})

describe('the person’s own sounds, and a graphic’s', () => {
  /** Where the clips of this file are: [the track's name, the frame], in time. */
  const placesOf = (assetId: string): [string, number][] =>
    project().clips.filter((c) => c.assetId === assetId).sort((a, b) => a.start - b.start).map((c) => [project().tracks.find((t) => t.id === c.trackId)!.name, c.start])

  it('go where they went before there were props’ sounds: never onto their track, free though it is there', async () => {
    await withCamera()
    // Dropped where A1 is taken, then A2: a track of its own is made.
    for (const _ of [1, 2, 3]) state().placePoolAsset('song', 'a1', 900)
    // (The fourth sound track there is, so A4.)
    expect(placesOf('song')).toEqual([['A1', 900], ['A2', 900], ['A4', 900]])
    expect(lanes()).toHaveLength(1)
    // Two layered ones pasted over themselves.
    state().selectMany(project().clips.filter((c) => c.assetId === 'song').slice(0, 1).map((c) => c.id))
    state().copySelection()
    state().setPlayhead(1000)
    state().pasteClipboard()
    expect(placesOf('song').some(([track]) => track === PROP_SOUND_LANE_NAME)).toBe(false)
  })

  it('nor when every track of their own is locked or gone', async () => {
    await withCamera()
    state().update((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === 'a1' || t.id === 'a2' ? { ...t, locked: true } : t)) }))
    const props = { ...project().clips.find(isPropSound)! }
    state().addAssetToTimeline('song')
    await state().dropExternal([song.path], 'v1', 900)
    state().setAudition({ path: song.path, name: 'song' })
    state().setAuditionRange(0, 1000)
    state().setPlayhead(0)
    await state().addAuditionToTimeline()
    expect(project().clips.filter((c) => c.trackId === props.trackId)).toEqual([props])
  })
})

describe('the sound itself', () => {
  it('deleted by hand it stays deleted, moved or turned down it stays so', async () => {
    const id = await withCamera()
    state().setClipVolume(sounds()[0].id, 0.1)
    state().moveClip(sounds()[0].id, 306)
    state().moveClip(id, 400)
    expect([sounds()[0].start, sounds()[0].volume]).toEqual([406, 0.1])
    await oneStep(() => state().removeClip(sounds()[0].id))
    state().moveClip(id, 500)
    state().setPropSounds(false)
    state().setPropSounds(true)
    expect(sounds()).toEqual([])
  })
})

describe('the switch', () => {
  it('off and on, one step each; a prop placed while it is off is silent until it is on', async () => {
    const id = await withCamera()
    await oneStep(() => state().setPropSounds(false))
    expect([sounds().length, project().propSounds]).toEqual([0, false])
    await state().placeLibraryAsset(`${APP}/dog.png`, 'dog', 'v2', 900)
    await state().applyPropRule()
    expect(sounds()).toEqual([])
    await oneStep(() => state().setPropSounds(true))
    expect(heard().slice(0, 3)).toEqual([['camera.png', 'shutter.wav', 30], ['camera.png', 'shutter.wav', 300], ['rocket.png', 'swoosh.wav', 630]])
    expect(at(id).propSoundOff).toBeUndefined()
    // Pressed to where it is already, nothing changes and there is nothing to undo.
    const steps = state().past.length
    state().setPropSounds(true)
    expect(state().past.length).toBe(steps)
  })
})

describe('an older project', () => {
  it('with props placed before there were sounds is the same project, whatever is done to them', async () => {
    const old = [clip('old', 'camera', 'v2', 300), clip('ruled', 'camera', 'v2', 900, { generatedBy: { rule: PROP_RULE, reason: 'said' } })]
    scene({}, ...old)
    state().moveClip('old', 200)
    state().select('ruled')
    state().nudgeSelection(3)
    state().splitAt(240, 'old')
    expect([sounds().length, project().tracks, project().assets]).toEqual([0, emptyProject().tracks, [talk, song, CAMERA]])
  })
})

describe('with graphics in the same project', () => {
  it('each follows its own, and neither switch takes the other’s', async () => {
    const id = await withCamera()
    const chart = clip('chart', 'talk', 'v2', 600, { graphic: { data: { template: 'counter' }, seconds: 3, beats: [], version: 1 } as unknown as Clip['graphic'] })
    const tick = clip('tick', 'song', 'a2', 610, { duration: 5, forGraphic: 'chart', generatedBy: { rule: 'clips.graphic', reason: 'tick' } })
    state().update((p) => ({ ...p, clips: [...p.clips, chart, tick] }))
    state().moveClip('chart', 650)
    expect([at('tick').start, sounds()[0].start]).toEqual([660, 300])
    state().moveClip(id, 310)
    expect([at('tick').start, sounds()[0].start]).toEqual([660, 310])
    state().setPropSounds(false)
    expect(at('tick')).toBeDefined()
    state().setPropSounds(true)
    state().setGraphicSounds(false)
    expect([at('tick'), heard()]).toEqual([undefined, [['camera.png', 'shutter.wav', 310]]])
    state().removeClip(id)
    expect(project().clips.map((c) => c.id)).toEqual(['c-talk', 'chart'])
  })
})
