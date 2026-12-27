import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG_VERSION, type CatalogEntry } from '@shared/assets/catalog'
import { PROP_RULE } from '@shared/automation/apply'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { MAX_TRACKS, addTrack, emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Place props finds its picture by FILE and lands it small and aside (UI
 * round 1, decisions U30 and U31).
 *
 * It used to take any pool item with the prop's NAME, and the props are called
 * heart, bell and camera: a person's own photo called heart was placed as the
 * prop, and an old project's "fire" kept the pack's old picture on Regenerate.
 * It reuses an item only when it is the Library's item of the same file, as
 * placeLibraryAsset does since Round 8.
 *
 * The real store with a fake bridge. The fake main hands back a new id every
 * call and the same path for the same file, as 'assets:place' does.
 */

const APP = '/Applications/3dit.app/Contents/Resources/assets/app_props'
const PACK = '/Users/me/Library/Application Support/3dit/assets'
const prop = (name: string, file = `${APP}/${name}.png`): CatalogEntry => ({ id: `prop:${name}`, kind: 'prop', name, file, tags: [], meta: {} })
const picture = (id: string, path: string, name: string, library = true): MediaAsset => ({
  id, path, name, kind: 'image', durationFrames: 150, width: 768, height: 768, fps: null, hasVideo: true, hasAudio: false, size: 10, ...(library ? { library } : {})
})
const talk: MediaAsset = { id: 'talk', path: '/v/talk.mov', name: 'talk.mov', kind: 'video', durationFrames: 30 * 120, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
const clip = (id: string, assetId: string, trackId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration: 30, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** Each word twenty seconds after the last, so neither the gap nor the same-prop wait drops one. */
const said = (...words: string[]): Transcript => ({
  assetId: 'talk', language: 'en', model: 'test', durationMs: 120_000, segments: [],
  words: words.map((text, index) => ({ index, text, startMs: 1000 + index * 20_000, endMs: 1400 + index * 20_000, confidence: null }))
})

let calls = 0
let entries: CatalogEntry[] = []
const placeAsset = vi.fn(async (file: string): Promise<MediaAsset> => {
  const path = file.startsWith('/') ? file : `${PACK}/${file}`
  return picture(`placed-${++calls}`, path, entries.find((e) => e.file === file)!.name)
})

const state = useEditor.getState
/** What is in Upload but for the sounds the props brought (propSoundsStore.test.ts). */
const pictures = (): MediaAsset[] => state().project.assets.filter((a) => a.kind !== 'audio')
const ruled = (): Clip[] => state().project.clips.filter((c) => c.generatedBy?.rule === PROP_RULE)
const scene = (words: string[], assets: MediaAsset[] = [], clips: Clip[] = []): void =>
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [talk, ...assets],
      clips: [clip('c-talk', 'talk', 'v1', 0, { duration: 30 * 120 }), ...clips],
      transcripts: { talk: said(...words) }
    },
    notices: [], past: [], future: []
  })

beforeEach(() => {
  calls = 0
  entries = [prop('fire'), prop('rocket'), prop('heart')]
  placeAsset.mockClear()
  vi.stubGlobal('window', {
    forge: { placeAsset, assetCatalog: async () => ({ catalog: { version: CATALOG_VERSION, generatedAt: '', scannedFrom: PACK, entries }, root: PACK, exists: true }) }
  })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

describe('which picture Place props uses (U31)', () => {
  it('a person’s own photo called heart is not the heart', async () => {
    const own = picture('own', '/Users/me/Weddings/heart.png', 'heart', false)
    scene(['love'], [own])
    await state().applyPropRule()
    expect(ruled().map((c) => c.assetId)).toEqual(['placed-1'])
    expect(pictures()).toEqual([talk, own, picture('placed-1', `${APP}/heart.png`, 'heart')])
  })

  it('nor is a photo of theirs at that very path, or a Library item of another kind there', async () => {
    const own = picture('own', `${APP}/heart.png`, 'heart', false)
    const video: MediaAsset = { ...picture('video', `${APP}/heart.png`, 'heart'), kind: 'video' }
    scene(['love'], [own, video])
    await state().applyPropRule()
    expect(ruled().map((c) => c.assetId)).toEqual(['placed-1'])
  })

  it('an old project’s fire from the pack gives way to the app’s on Regenerate, as a second pool item; the old one is left alone', async () => {
    const old = picture('old-fire', `${PACK}/library/props_3d/fire_3d.png`, 'fire')
    const dragged = clip('dragged', 'old-fire', 'v2', 3000)
    scene(['fire'], [old], [clip('old-prop', 'old-fire', 'v2', 30, { generatedBy: { rule: PROP_RULE, reason: 'earlier' } }), dragged])
    await state().applyPropRule()
    expect(ruled().map((c) => c.assetId)).toEqual(['placed-1'])
    expect(pictures().map((a) => [a.id, a.path])).toEqual([['talk', talk.path], ['old-fire', old.path], ['placed-1', `${APP}/fire.png`]])
    // The one the person dragged in still shows the old picture.
    expect(state().project.clips.find((c) => c.id === 'dragged')).toBe(dragged)
  })

  it('one pool item per file, however many times it fires and however many times it is pressed', async () => {
    scene(['fire', 'rocket', 'fire', 'rocket', 'fire'])
    for (let press = 1; press <= 3; press++) {
      await state().applyPropRule()
      expect(ruled(), `press ${press}`).toHaveLength(5)
      expect(pictures().map((a) => a.name), `press ${press}`).toEqual(['talk.mov', 'fire', 'rocket'])
      // Main is asked once a file at each press, not once a word.
      expect(placeAsset, `press ${press}`).toHaveBeenCalledTimes(2 * press)
    }
    const at = new Map(pictures().map((a) => [a.id, a.name]))
    expect(ruled().map((c) => at.get(c.assetId))).toEqual(['fire', 'rocket', 'fire', 'rocket', 'fire'])
  })

  it('the item already in the pool is used when it is the same file, though it was renamed or added by a drop while this waited', async () => {
    const mine = picture('mine', `${APP}/fire.png`, 'my flame')
    scene(['fire'])
    placeAsset.mockImplementationOnce(async (file) => {
      state().update((p) => ({ ...p, assets: [...p.assets, mine] }))
      return picture('placed-late', file, 'fire')
    })
    await state().applyPropRule()
    expect(ruled().map((c) => c.assetId)).toEqual(['mine'])
    expect(pictures()).toEqual([talk, mine])
  })

  it('the same Windows file is one item, whichever separator the pool’s path has', async () => {
    const file = 'D:\\3dit\\resources\\assets\\app_props\\fire.png'
    entries = [prop('fire', file)]
    placeAsset.mockImplementationOnce(async () => picture('placed-again', file, 'fire'))
    const known = picture('known', file.replaceAll('\\', '/'), 'fire')
    scene(['fire'], [known])
    await state().applyPropRule()
    expect(ruled().map((c) => c.assetId)).toEqual(['known'])
    expect(pictures()).toEqual([talk, known])
  })

  it('a prop of a person’s own folder, listed by a relative path, is one item too', async () => {
    entries = [prop('fire'), prop('zebra', 'props/zebra.png')]
    scene(['zebra'])
    await state().applyPropRule()
    await state().applyPropRule()
    expect(pictures().map((a) => a.path)).toEqual([talk.path, `${PACK}/props/zebra.png`])
  })
})

describe('how often (U29)', () => {
  it('the Frequency slider is the rate it places at, held to 1 to 30; each stays a second and a half', async () => {
    const starts = async (rate: number): Promise<number[]> => {
      // Six words, twenty seconds apart, from the first second.
      scene(['fire', 'rocket', 'love', 'fire', 'rocket', 'love'])
      state().setPropsPerMinute(rate)
      await state().applyPropRule()
      expect(ruled().every((c) => c.duration === 45)).toBe(true)
      return ruled().map((c) => c.start).sort((a, b) => a - b)
    }
    expect(await starts(1)).toEqual([30, 1830])
    expect(await starts(2)).toEqual([30, 1230, 2430])
    expect(await starts(20)).toEqual([30, 630, 1230, 1830, 2430, 3030])
    for (const [asked, held] of [[300, 30], [0, 1], [7, 7]]) {
      state().setPropsPerMinute(asked)
      expect(state().propsPerMinute).toBe(held)
    }
  })

  it('a second and a half is 90 frames at 60 frames a second', async () => {
    scene(['fire', 'rocket'])
    useEditor.setState((s) => ({ project: { ...s.project, settings: { ...s.project.settings, fps: 60 } } }))
    await state().applyPropRule()
    expect(ruled().map((c) => [c.start, c.duration])).toEqual([[60, 90], [1260, 90]])
  })
})

/*
 * Decision U36: "follow" and "subscribe" are what a short video ends on, and a
 * press made the video a second longer, black with a bell on it.
 */
describe('the video stays as long as it was (U36)', () => {
  /** A talk of this many frames that says one word at this moment, and what else is there. */
  const ending = (word: string, startMs: number, duration = 150, change: (p: Project) => Project = (p) => p): void => {
    entries = [prop('bell'), prop('fire')]
    scene([])
    useEditor.setState((s) => ({
      project: change({
        ...s.project,
        clips: [clip('c-talk', 'talk', 'v1', 0, { duration })],
        transcripts: { talk: { ...said(word), words: [{ index: 0, text: word, startMs, endMs: startMs + 300, confidence: null }] } }
      })
    }))
  }
  const placed = (): [number, number][] => ruled().map((c) => [c.start, c.duration])
  /** Every track there may be, with something on the topmost video one: a prop can only slide later on it. */
  const full = (busy: [start: number, end: number]) => (p: Project): Project => {
    let grown = p
    while (grown.tracks.length < MAX_TRACKS) grown = addTrack(grown, 'video')
    const top = grown.tracks.filter((t) => t.kind === 'video').at(-1)!
    return { ...grown, clips: [...grown.clips, clip('busy', 'talk', top.id, busy[0], { duration: busy[1] - busy[0] })] }
  }

  it('after a press and after Regenerate, with a word half a second before the end', async () => {
    ending('follow', 4500)
    expect(projectDuration(state().project)).toBe(150)
    for (const press of ['Place props', 'Regenerate']) {
      await state().applyPropRule()
      expect(placed(), press).toEqual([[135, 15]])
      expect(projectDuration(state().project), press).toBe(150)
    }
  })

  it('Regenerate over props an earlier build left past the end: the video is as long as before any prop', async () => {
    ending('follow', 4500, 150, (p) => ({ ...p, clips: [...p.clips, clip('old', 'talk', 'v2', 135, { duration: 45, generatedBy: { rule: PROP_RULE, reason: 'earlier' } })] }))
    expect(projectDuration(state().project)).toBe(180)
    await state().applyPropRule()
    expect(placed()).toEqual([[135, 15]])
    expect(projectDuration(state().project)).toBe(150)
  })

  it('a clip cut shorter while the picture was fetched: the end is where it is now', async () => {
    ending('follow', 4500, 600)
    placeAsset.mockImplementationOnce(async (file) => {
      state().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, duration: 150 })) }))
      return picture('placed-late', file, 'bell')
    })
    await state().applyPropRule()
    expect(placed()).toEqual([[135, 15]])
  })

  it('at the track ceiling a prop slides later, and is cut to the end there', async () => {
    ending('follow', 4500, 600, full([100, 580]))
    await state().applyPropRule()
    expect(placed()).toEqual([[580, 20]])
    expect(projectDuration(state().project)).toBe(600)
  })

  it('and with less than half a second left there it is not placed: no picture, no Undo step, and the reason said', async () => {
    ending('follow', 4500, 600, full([100, 590]))
    useEditor.setState({ dirty: false })
    const before = state().project
    await state().applyPropRule()
    expect(state().project).toBe(before)
    expect([state().past.length, state().dirty]).toEqual([0, false])
    expect(state().notices.map((n) => n.text)).toEqual(['No free video track at that time'])
  })

  it('one of two left out there: the other is placed, and only its picture joins the pool, with its sound', async () => {
    ending('follow', 20_000, 660, full([590, 650]))
    useEditor.setState((s) => ({
      project: { ...s.project, transcripts: { talk: { ...said('fire', 'follow'), words: [
        { index: 0, text: 'fire', startMs: 1000, endMs: 1300, confidence: null }, { index: 1, text: 'follow', startMs: 20_000, endMs: 20_300, confidence: null }
      ] } } }
    }))
    await state().applyPropRule()
    expect(placed()).toEqual([[30, 45]])
    // The person's tracks are full, and that is no matter to the sound: it has one of its own.
    expect(state().project.assets.map((x) => x.name)).toEqual(['talk.mov', 'fire', 'match'])
    expect(state().notices.map((n) => n.text)).toEqual(['Placed 1 prop'])
  })
})

/*
 * Decision U47: since a prop may not run past the end (U36), a word can match
 * and still bring nothing. 'No keywords matched' was then untrue.
 */
describe('a word that matched with no room left to show its prop (U47)', () => {
  const noRoom = 'A keyword was spoken, but too close to the end of the video: a prop needs half a second to show.'
  /** A talk of 150 frames that says these words at these moments. */
  const talkSays = (...words: [text: string, startMs: number][]): void => {
    entries = [prop('bell'), prop('fire')]
    scene([])
    useEditor.setState((s) => ({
      project: {
        ...s.project,
        clips: [clip('c-talk', 'talk', 'v1', 0, { duration: 150 })],
        transcripts: { talk: { ...said(), words: words.map(([text, startMs], index) => ({ index, text, startMs, endMs: startMs + 200, confidence: null })) } }
      },
      dirty: false
    }))
  }

  it('says so, and changes nothing: not the project, the Undo list or the saved mark', async () => {
    talkSays(['follow', 4900])
    const before = state().project
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([noRoom])
    expect(state().project).toBe(before)
    expect([state().past.length, state().dirty]).toEqual([0, false])
    expect(placeAsset).not.toHaveBeenCalled()
  })

  it('says so for several such words, and clears earlier props under it in one step', async () => {
    talkSays(['fire', 4700], ['follow', 4900])
    useEditor.setState((s) => ({
      project: { ...s.project, clips: [...s.project.clips, clip('old', 'talk', 'v2', 10, { generatedBy: { rule: PROP_RULE, reason: 'earlier' } })] },
      dirty: false
    }))
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([noRoom])
    expect(state().project.clips.map((c) => c.id)).toEqual(['c-talk'])
    expect(state().past.length).toBe(1)
  })

  it('is not said when no word matched, nor when the word is on a hidden track or cut out of the clip', async () => {
    const none = 'No keywords matched — nothing to place'
    talkSays(['nothing', 4900])
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([none])

    // The word is there, but in the part of the file the clip does not show.
    talkSays(['follow', 5100])
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([none])

    // The word is there and in time, on a second talk that is hidden; the shown one says nothing.
    talkSays(['nothing', 1000])
    useEditor.setState((s) => {
      const withTrack = addTrack(s.project, 'video')
      const added = withTrack.tracks.find((t) => !s.project.tracks.some((u) => u.id === t.id))!
      return {
        project: {
          ...withTrack,
          tracks: withTrack.tracks.map((t) => (t.id === added.id ? { ...t, hidden: true } : t)),
          assets: [...withTrack.assets, { ...talk, id: 'talk2', path: '/v/talk2.mov', name: 'talk2.mov' }],
          clips: [...withTrack.clips, clip('c-talk2', 'talk2', added.id, 0, { duration: 150 })],
          transcripts: { ...withTrack.transcripts, talk2: { ...said(), assetId: 'talk2', words: [{ index: 0, text: 'follow', startMs: 4900, endMs: 5000, confidence: null }] } }
        }
      }
    })
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([none])
  })

  it('is not said when a word with room is placed beside one without', async () => {
    talkSays(['fire', 1000], ['follow', 4900])
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual(['Placed 1 prop'])
  })
})

/* Decision U39: the press used to add an Undo step that did nothing, and mark the project as changed. */
describe('a press that matches no word (U39)', () => {
  const none = 'No keywords matched — nothing to place'

  it('with no earlier prop says so and changes nothing: not the project, the Undo list or the saved mark', async () => {
    scene(['nothing', 'here'])
    useEditor.setState({ dirty: false })
    const before = state().project
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([none])
    expect(state().project).toBe(before)
    expect([state().past.length, state().dirty]).toEqual([0, false])
  })

  it('with earlier props clears them, in one step', async () => {
    const old = (id: string, start: number): Clip => clip(id, 'talk', 'v2', start, { generatedBy: { rule: PROP_RULE, reason: 'earlier' } })
    scene(['nothing', 'here'], [], [old('o1', 100), old('o2', 900), clip('mine', 'talk', 'v2', 2000)])
    useEditor.setState({ dirty: false })
    const before = state().project
    await state().applyPropRule()
    expect(state().notices.map((n) => n.text)).toEqual([none])
    expect(state().project.clips.map((c) => c.id)).toEqual(['c-talk', 'mine'])
    expect([state().past.length, state().dirty]).toEqual([1, true])
    state().undo()
    expect(state().project).toBe(before)
  })
})

describe('where they land, and the steps they take', () => {
  it('each lands small and aside, with no fit, each with a transform of its own', async () => {
    scene(['fire', 'rocket'])
    await state().applyPropRule()
    // Exact on purpose: a fit would crop the picture.
    expect(ruled().map((c) => c.transform)).toEqual(Array(2).fill({ x: 0.5, y: -0.5, scale: 0.4, rotation: 0, opacity: 1 }))
    expect(ruled()[0].transform).not.toBe(ruled()[1].transform)
  })

  it('a whole press is one Undo step, pictures and all; Clear removes exactly the rule’s clips, in one more', async () => {
    const others = [clip('mine', 'talk', 'v2', 3000), clip('shot', 'talk', 'v2', 3200, { generatedBy: { rule: ONE_PHOTO_RULE, reason: 'the bar' } })]
    scene(['fire', 'rocket', 'love'], [], others)
    const before = state().project
    await state().applyPropRule()
    expect(ruled()).toHaveLength(3)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project).toBe(before)
    state().redo()
    const steps = state().past.length
    state().clearPropRule()
    expect(state().past).toHaveLength(steps + 1)
    expect(state().project.clips.map((c) => c.id)).toEqual(['c-talk', 'mine', 'shot'])
  })
})
