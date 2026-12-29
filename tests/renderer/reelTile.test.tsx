import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { ON_THE_BIGGEST_HIT, REEL_RULE } from '@shared/automation/reel'
import { cutsKey } from '@shared/automation/reelItems'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { pageWindow } from './pageWindow'

/*
 * The Beat sync tile with videos in it: what it shows for which files, its
 * numbered tiles and what a press on one does, and each line it says. Drawn
 * for real over the real store; only the build is a stand-in.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const { getState } = real.useEditor
  return { ...real, useEditor: Object.assign((select: (s: unknown) => unknown) => select(getState()), { ...real.useEditor }) }
})
vi.mock('../../src/renderer/src/components/MusicRange', () => ({ MusicRange: () => null }))
vi.mock('../../src/renderer/src/components/tools/VideoFrame', () => ({ VideoFrame: ({ asset, at }: { asset: MediaAsset; at: number }) => createElement('i', { 'data-frame': asset.id, 'data-at': at }) }))
vi.mock('../../src/renderer/src/components/MediaPool', () => ({ Thumbnail: ({ asset }: { asset: MediaAsset }) => createElement('i', { 'data-thumb': asset.id }) }))

const { useEditor } = await import('../../src/renderer/src/store')
const { BeatSync } = await import('../../src/renderer/src/components/tools/BeatSync')

const video = (id: string, seconds: number, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/v/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: Math.round(seconds * 30), width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10, ...over
})
const photo = (id: string): MediaAsset => ({ ...video(id, 5), path: `/p/${id}.jpg`, kind: 'image', fps: null, hasAudio: false })
const SONG: MediaAsset = { ...video('song', 48), path: '/m/song.wav', name: 'song.wav', kind: 'audio', width: null, height: null, hasVideo: false }
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const piece = (id: string, assetId: string, start: number, reason = 'on the beat'): Clip => clip(id, assetId, 'v1', start, 30, { generatedBy: { rule: REEL_RULE, reason } })

const state = useEditor.getState
function open(files: MediaAsset[], over: Partial<Project> = {}, store: Record<string, unknown> = {}): Mounted {
  useEditor.setState({
    ...useEditor.getInitialState(),
    buildReel: async () => undefined,
    project: { ...emptyProject(), assets: [...files, SONG], clips: [clip('song', 'song', 'a1', 0, 48 * 30)], ...over },
    ...store
  })
  return mountTree(createElement(BeatSync))
}

const text = (m: Mounted): string => m.all().map((el) => (typeof el.type === 'string' ? wordsOf(el) : '')).join('\n')
const button = (m: Mounted, label: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el) === label)
  expect(found, label).toHaveLength(1)
  return found[0]
}
const lines = (m: Mounted, mark: string): string[] => m.all().filter((el) => mark in el.props).map(wordsOf)
/** Each file's tile, in the order they stand, with its number; - for one that is out. */
const tiles = (m: Mounted): string =>
  m.all().filter((el) => 'data-reel-file' in el.props).map((el) => {
    const number = /number (\d+)$/.exec(String(el.props['aria-label']))?.[1]
    expect(el.props['aria-pressed']).toBe(number !== undefined)
    return `${String(el.props['data-reel-file'])}${number ?? '-'}`
  }).join(' ')
function press(m: Mounted, id: string, detail = 1): void {
  if (page.press(detail)) fire(m, m.all().find((el) => el.props['data-reel-file'] === id)!, 'onClick', { detail })
}

let page = pageWindow()
beforeEach(() => {
  page = pageWindow()
  vi.stubGlobal('window', page.window)
})
afterEach(() => {
  vi.unstubAllGlobals()
  useEditor.setState(useEditor.getInitialState(), true)
})

const SHOWN = {
  videos: ['Pace', 'Fill the frame'],
  photos: ['Motion', 'Transitions'],
  photosOnly: ['Depth parallax', 'Cut to the words']
}
const has = (m: Mounted, words: readonly string[]): boolean[] => words.map((w) => m.all().some((el) => typeof el.type === 'string' && wordsOf(el) === w))

describe('what is shown for which files', () => {
  it('photos only, or nothing: the tile it was, with the photos to choose from', () => {
    for (const files of [[], [photo('a'), photo('b')]]) {
      const m = open(files)
      expect(has(m, SHOWN.videos)).toEqual([false, false])
      expect(has(m, [...SHOWN.photos, ...SHOWN.photosOnly])).toEqual([true, true, true, true])
      expect(text(m)).toContain('Cuts your photos to the music — pacing set by tempo, treatment by how loud the moment is.')
      expect(lines(m, 'data-reel-line')).toEqual([])
      expect(m.all().some((el) => 'data-reel-files' in el.props)).toBe(files.length > 0)
    }
  })

  it('videos only: pace and frame, and nothing that is for photos', () => {
    const m = open([video('A', 60)])
    expect(has(m, [...SHOWN.videos, ...SHOWN.photos, ...SHOWN.photosOnly])).toEqual([true, true, false, false, false, false])
    expect(text(m)).toContain('Cuts your videos and photos to the music: longer pieces where it is quiet, shorter where it is loud, and a cut on the big hits.')
  })

  it('both: the photos’ move and transitions too, and the transitions say where', () => {
    const m = open([video('A', 60), photo('p')])
    expect(has(m, [...SHOWN.videos, ...SHOWN.photos, ...SHOWN.photosOnly])).toEqual([true, true, true, true, false, false])
    expect(m.all().map((el) => el.props.title)).toContain('Between two photos. A cut into a video or out of one is plain.')
    // The photo taken out, though it is still in Upload: nothing for photos.
    press(m, 'p')
    expect(has(m, [...SHOWN.videos, ...SHOWN.photos, ...SHOWN.photosOnly])).toEqual([true, true, false, false, false, false])
    press(m, 'p', 1)
    // The video taken out: a reel of photos again.
    press(m, 'A')
    expect(has(m, [...SHOWN.videos, ...SHOWN.photos, ...SHOWN.photosOnly])).toEqual([false, false, true, true, true, true])
  })
})

describe('the numbered tiles', () => {
  const files = [video('A', 60), photo('p'), video('B', 30)]

  it('each file in its place with its number; a press takes it out, and another puts it last', () => {
    const m = open(files)
    expect(tiles(m)).toBe('A1 p2 B3')
    press(m, 'A')
    expect(tiles(m)).toBe('A- p1 B2')
    press(m, 'A')
    expect(tiles(m)).toBe('A3 p1 B2')
    expect(text(m)).toContain('1 photo and 2 videos, in the order of their numbers')
  })

  it('a double-click is one press', () => {
    const m = open(files)
    press(m, 'A', 1)
    press(m, 'A', 2)
    expect(tiles(m)).toBe('A- p1 B2')
  })

  it('all out, one after the other, all in', () => {
    const m = open(files)
    fire(m, button(m, 'Take all out'), 'onClick', { detail: 1 })
    expect(tiles(m)).toBe('A- p- B-')
    expect([button(m, 'Take all out').props.disabled, button(m, 'Put all in').props.disabled]).toEqual([true, false])
    expect(text(m)).toContain('Nothing is in your reel. Press a picture above.')
    expect(button(m, 'Analyse & build').props.disabled).toBe(true)
    page = pageWindow()
    vi.stubGlobal('window', page.window)
    press(m, 'B')
    expect(tiles(m)).toBe('A- p- B1')
    expect(button(m, 'Analyse & build').props.disabled).toBe(false)
    fire(m, button(m, 'Put all in'), 'onClick', { detail: 1 })
    expect(tiles(m)).toBe('A2 p3 B1')
    expect([button(m, 'Take all out').props.disabled, button(m, 'Put all in').props.disabled]).toEqual([false, true])
  })

  it('a video is seen as a frame of it with its length, a photo as itself', () => {
    const m = open([video('A', 74), photo('p')])
    expect(m.all().filter((el) => 'data-frame' in el.props || 'data-thumb' in el.props).map((el) => el.props['data-frame'] ?? el.props['data-thumb'])).toEqual(['A', 'p'])
    expect(text(m)).toContain('1:14')
    // Not its first one, which is black often enough; of a short one a third of the way in.
    const at = (seconds: number): unknown => open([video('A', seconds)]).all().find((el) => 'data-frame' in el.props)!.props['data-at']
    expect([at(74), at(1.5)]).toEqual([1, 0.5])
  })

  it('somebody talks in one: it starts out, and the tile says why', () => {
    const words = { assetId: 'A', language: 'en', model: 'm', durationMs: 1, segments: [], words: [{ index: 0, text: 'hello', startMs: 0, endMs: 1, confidence: 1 }] }
    const m = open(files, { transcripts: { A: words } })
    expect(tiles(m)).toBe('A- p1 B2')
    expect(lines(m, 'data-reel-talks')).toEqual(['Somebody talks in 1 of your videos, so it starts out. Press it to put it in.'])
    press(m, 'A')
    expect(lines(m, 'data-reel-talks')).toEqual([])
    // Words that are heard while the tile is open are seen at once.
    const late = open(files)
    expect(tiles(late)).toBe('A1 p2 B3')
    useEditor.setState((s) => ({ project: { ...s.project, transcripts: { B: { ...words, assetId: 'B' } } } }))
    late.render()
    expect(tiles(late)).toBe('A1 p2 B-')
  })
})

describe('pace and frame', () => {
  it('Normal and filled to begin with; a press is kept with the project and is no step of undo', () => {
    const m = open([video('A', 60)])
    const on = (): unknown[] => m.all().filter((el) => 'data-reel-pace' in el.props && el.props['aria-pressed'] === true).map((el) => el.props['data-reel-pace'])
    expect(on()).toEqual(['normal'])
    expect(text(m)).toContain('About 2 seconds a piece')
    fire(m, button(m, 'Fast'), 'onClick', { detail: 1 })
    expect(on()).toEqual(['fast'])
    expect(text(m)).toContain('About 1 second a piece')
    const box = (): El => m.all().find((el) => el.type === 'input' && el.props.type === 'checkbox')!
    expect(box().props.checked).toBe(true)
    fire(m, box(), 'onChange', { target: { checked: false } })
    expect(box().props.checked).toBe(false)
    expect(state().project.beatReel).toEqual({ pace: 'fast', whole: true })
    expect(state().past).toEqual([])
  })
})

describe('while it builds', () => {
  it('nothing can be chosen that this build would not hear of; Stop can be pressed', () => {
    const held = (m: Mounted): unknown[] => m.all().filter((el) => el.type === 'fieldset').map((el) => el.props.disabled)
    const inside = (m: Mounted, test: (el: El) => boolean): boolean =>
      m.all().filter((el) => el.type === 'fieldset').some((el) => {
        const within = mountTree(el.props.children)
        const found = within.all().some(test)
        within.unmount()
        return found
      })
    for (const files of [[video('A', 60), photo('p')], [photo('p')]]) {
      const m = open(files)
      expect(held(m)).toEqual([false, false])
      expect(inside(m, (el) => 'data-reel-file' in el.props)).toBe(true)
      expect(inside(m, (el) => el.type === 'input' && el.props.type === 'range')).toBe(true)
      expect(inside(m, (el) => 'data-reel-pace' in el.props)).toBe(files.length === 2)
      useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync' })
      m.render()
      expect(held(m)).toEqual([true, true])
      expect(inside(m, (el) => el.type === 'button' && wordsOf(el) === 'Stop')).toBe(false)
      expect(button(m, 'Stop').props.disabled).toBeUndefined()
      // Another maker's build takes nothing from this tile.
      useEditor.setState({ reelMaker: 'One photo' })
      m.render()
      expect(held(m)).toEqual([false, false])
    }
  })
})

describe('what it says', () => {
  it('before the build: too short, and too little for the song, by the pace that is on', () => {
    const m = open([video('A', 14), video('B', 0.9)])
    const little = 'Your videos give 0:14 and the song is 0:48, so some pictures come again. Add more, or take a shorter part of the song.'
    expect(lines(m, 'data-reel-line')).toEqual([little])
    fire(m, button(m, 'Calm'), 'onClick', { detail: 1 })
    expect(lines(m, 'data-reel-line')[0]).toBe('1 video is too short to use: it needs at least 1.6 seconds.')
  })

  it('as soon as a video was looked through, what was found in it', () => {
    const [a, b] = [video('A', 60), video('B', 20)]
    const m = open([a, b])
    expect(lines(m, 'data-reel-line')).toEqual([])
    useEditor.setState({ videoCuts: { [cutsKey(b)]: { cuts: Array.from({ length: 24 }, (_, i) => (i + 1) * 800), ends: null } } })
    m.render()
    expect(lines(m, 'data-reel-line')).toEqual(['1 video cannot be used: nowhere in it are 0.9 seconds without a cut.'])
  })

  it('that clips on the timeline are heard under the reel, with the press that mutes them and nothing else (V37)', () => {
    const song = clip('song', 'song', 'a1', 0, 1440)
    const clips = [song, clip('mine', 'A', 'v1', 0, 300), clip('two', 'A', 'v1', 300, 300), clip('off', 'A', 'v1', 600, 300, { muted: true }), clip('after', 'A', 'v1', 1500, 60), { ...piece('piece', 'A', 900), muted: false }]
    const m = open([video('A', 90)], { clips })
    expect(lines(m, 'data-reel-line')).toEqual(['2 clips on your timeline are heard under the reel. Mute them to hear only the song.'])
    const before = state().project
    const press = m.all().find((el) => 'data-reel-mute' in el.props)!
    fire(m, press, 'onClick', { detail: 1 })
    expect(state().project.clips).toEqual(clips.map((c) => (c.id === 'mine' || c.id === 'two' ? { ...c, muted: true } : c)))
    expect([lines(m, 'data-reel-line'), lines(m, 'data-reel-mute')]).toEqual([[], []])
    // It goes away under the pointer: the second click of a double-click reaches nobody.
    expect([page.press(2), page.press(1)]).toEqual([false, true])
    // One step, and what was muted before is as it was.
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toEqual(before)
    m.render()
    expect(lines(m, 'data-reel-mute')).toEqual(['Mute them'])
    // One alone.
    const alone = open([video('A', 90)], { clips: clips.filter((c) => c.id !== 'two') })
    expect([lines(alone, 'data-reel-line'), lines(alone, 'data-reel-mute')]).toEqual([['A clip on your timeline is heard under the reel. Mute it to hear only the song.'], ['Mute it']])
    // Without a video in the reel nothing is said of it, as before.
    expect(lines(open([video('A', 90), photo('p')], { clips, beatReel: { on: ['p'], off: ['A'] } }), 'data-reel-mute')).toEqual([])
  })

  it('a song and no file at all', () => {
    const m = open([])
    expect(text(m)).toContain('Upload some photos or videos — they are what the cuts are made of.')
    expect(text(m)).toContain('no photos or videos yet — upload some')
    expect(button(m, 'Analyse & build').props.disabled).toBe(true)
  })

  it('after it: what was found, only while that reel is there, and the way to its biggest hit', () => {
    const reel = [piece('one', 'A', 0), piece('two', 'A', 30, ON_THE_BIGGEST_HIT), piece('three', 'A', 660)]
    const told = { clip: 'one', lines: ['3 of 3 videos and 29 of 100 photos are in it. Choose Fast to fit more.'] }
    const song = clip('song', 'song', 'a1', 0, 1440)
    const m = open([video('A', 90)], { clips: [song, ...reel.map((c, i) => (i === 1 ? { ...c, start: 690 } : c))] }, { reelTold: told })
    expect(lines(m, 'data-reel-told')).toEqual(told.lines)
    expect(text(m)).toContain('3 shots placed. Every one is an ordinary clip.')
    expect(lines(m, 'data-reel-hint')[0]).toMatch(/^To show another moment, select a piece and drag the Moment bar in the Trimmer\. Rebuild starts again/)
    const link = m.all().find((el) => 'data-reel-biggest' in el.props)!
    expect(wordsOf(link)).toBe('The biggest hit is at 0:23')
    fire(m, link, 'onClick', { detail: 1 })
    expect([state().selectedClipId, state().playhead]).toEqual(['two', 690])
    // Another reel, as an undo brings back: these lines are not of it.
    const other = open([video('A', 90)], { clips: [song, piece('old', 'A', 0)] }, { reelTold: told })
    expect(lines(other, 'data-reel-told')).toEqual([])
    expect(other.all().some((el) => 'data-reel-biggest' in el.props)).toBe(false)
  })

  it('a reel of photos says none of that', () => {
    const m = open([photo('p')], { clips: [clip('song', 'song', 'a1', 0, 1440), piece('one', 'p', 0)] })
    expect(text(m)).toContain('1 shot placed. It is an ordinary clip.')
    expect(lines(m, 'data-reel-hint')).toEqual([])
  })

  it('a song that posters ended counts at its whole length', () => {
    const song = clip('song', 'song', 'a1', 0, 300, { postersEnd: { at: 10, was: 48, fade: 0 } as unknown as Clip['postersEnd'] })
    const m = open([video('A', 14)], { clips: [song] })
    expect(lines(m, 'data-reel-line')[0]).toContain('the song is 0:48')
  })
})
