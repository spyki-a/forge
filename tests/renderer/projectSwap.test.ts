import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { REEL_RULE } from '@shared/automation/reel'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { PROP_RULE } from '@shared/automation/apply'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'
import type { Transcript } from '@shared/transcript'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Replacing the project in the window (docs: the polish audit's round 1,
 * items 1, 2, 12 and 14), through the real store with a fake bridge:
 *
 * - loadProject is clean, except for a recovered autosave (`unsaved`).
 * - newProject and loadProject raise `projectGeneration`, and a long run
 *   started in the project being closed (Direct, Beat sync, One photo, props)
 *   stops quietly after the wait it was in: nothing it built lands in the
 *   project now open, and it says nothing there.
 * - The Director's brief and last result, and the copied clips, leave with
 *   the project; a drag begun in it does not reach the new one's history.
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

/** The harness bridge's beats: a steady 120 BPM. */
function fakeBeats(durationMs: number): Record<string, unknown> {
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
  }
}

/** A wait the test ends by hand (`open`, or `fail`): `reached` once the store is in it. */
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

/**
 * From now on every bridge call is written down. A run that went on past the
 * swap asks the bridge for the closed project's next step (its photos looked
 * at, the model asked, the words read, a prop placed) even where nothing it
 * then builds would land: so each wait's check is seen on its own.
 */
function watchLate(): string[] {
  const late: string[] = []
  const f = forge()
  for (const [name, fn] of Object.entries(f)) {
    if (typeof fn !== 'function') continue
    f[name] = (...args: unknown[]) => {
      late.push(name)
      return (fn as (...a: unknown[]) => unknown)(...args)
    }
  }
  return late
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
const forge = (): Record<string, unknown> => (window as unknown as { forge: Record<string, unknown> }).forge
const noticeTexts = (): string[] => state().notices.map((n) => n.text)
const made = (rule: string): Clip[] => state().project.clips.filter((c) => c.generatedBy?.rule === rule)

/** The project the person opens while a run waits: its own clip, saved, clean. */
function other(): Project {
  return { ...emptyProject(), name: 'Other', assets: [photo('z')], clips: [clip('clip-z', 'z', 'v1', 0, 90)] }
}

/** The two ways a project is replaced, each its own case: a check missed on one route is caught on it. */
const ROUTES: [string, () => void][] = [
  ['newProject', () => state().newProject()],
  ['loadProject', () => state().loadProject(other(), '/projects/other.forge', [])]
]

beforeEach(() => {
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) =>
        fakeBeats((range?.endMs ?? 30_000) - (range?.startMs ?? 0))
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [photo('a'), photo('b'), photo('c'), SONG],
      clips: [clip('clip-a', 'a', 'v1', 0, 150), clip('clip-song', 'song', 'a1', 0, 30 * 30)]
    },
    projectPath: null,
    dirty: true,
    selectedClipId: 'clip-a',
    selectedClipIds: ['clip-a'],
    playhead: 0,
    past: [],
    future: [],
    notices: [],
    decisions: [],
    clipboard: null,
    reelBuilding: false,
    reelParallax: false,
    reelLyrics: false,
    onePhotoCaption: '',
    lastDirection: null,
    bakeParallax: async () => null,
    rebakeCarousel: async () => undefined,
    rebakeGraphic: async () => undefined
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('loadProject: clean, except a recovered autosave', () => {
  it('a file opened is clean; the same with { unsaved: true } has changes', () => {
    state().loadProject(other(), '/projects/other.forge', [])
    expect(state().dirty).toBe(false)
    state().loadProject(other(), '/projects/other.forge', [], { unsaved: true })
    expect(state().dirty).toBe(true)
    state().loadProject(other(), '/projects/other.forge', [], {})
    expect(state().dirty).toBe(false)
  })
})

describe('what leaves with the project', () => {
  for (const [route, replace] of ROUTES) {
    it(`${route} raises projectGeneration`, () => {
      const before = state().projectGeneration
      replace()
      expect(state().projectGeneration).toBe(before + 1)
    })

    it(`${route} puts the Director's brief, notes and result back`, () => {
      useEditor.setState({
        directBrief: { ...state().directBrief, product: 'Shoes', cta: 'Buy now' },
        slotNotes: { a: 'the red pair' },
        lastDirection: { model: 'm', reasoning: 'r', problems: [], baseline: false }
      })
      replace()
      expect(state().directBrief.product).toBe('')
      expect(state().directBrief.cta).toBe('')
      expect(state().slotNotes).toEqual({})
      expect(state().lastDirection).toBeNull()
    })

    it(`${route} empties the clipboard, so nothing of the closed project is pasted`, async () => {
      state().copySelection()
      // The copy is really there before: the check below is not passing on an empty clipboard.
      expect(state().clipboard).not.toBeNull()
      replace()
      expect(state().clipboard).toBeNull()
      const clips = state().project.clips.length
      await state().pasteClipboard()
      expect(state().project.clips.length).toBe(clips)
    })

    it(`${route} forgets why a photo was printed whole and what its print was like: a project opened again has the same clips`, () => {
      const look = { kind: 'dots', dot: 0.015, ink: '#c00000', paper: '#ffffff' } as const
      useEditor.setState({ printedWhole: { 'clip-a': 'none' }, printBefore: { 'clip-a': { of: 'a', cut: false, box: { x: 0, y: 0, width: 1, height: 1 }, look } } })
      replace()
      expect([state().printedWhole, state().printBefore]).toEqual([{}, {}])
    })

    it(`${route} while it plays: the project now open does not start playing (Round 10, 10.5)`, () => {
      useEditor.setState({ playing: true, playhead: 40 })
      replace()
      expect(state().playing).toBe(false)
      expect(state().playhead).toBe(0)
    })

    it(`${route} while a Library sticker is being made: it does not land in the project now open (Round 10, 10.12)`, async () => {
      const held = gate<MediaAsset>()
      forge().placeAsset = () => held.wait()
      const run = state().placeLibraryAsset('stickers/1F525.svg', 'fire', 'v2', 0)
      await until('the placing', held.reached)
      replace()
      const opened = state().project
      held.open({ ...photo('fire'), library: true, path: '/userData/raster/0123456789abcdef.png' })
      await run
      expect(state().project).toBe(opened)
      expect(state().past).toEqual([])
      expect(state().dirty).toBe(false)
      expect(noticeTexts()).toEqual([])
    })

    it(`${route} while a Library sticker is being made, and the making then fails: no line about it in the project now open`, async () => {
      const held = gate<MediaAsset>()
      forge().placeAsset = () => held.wait()
      const run = state().placeLibraryAsset('stickers/1F525.svg', 'fire', 'v2', 0)
      await until('the placing', held.reached)
      replace()
      held.fail(new Error('the picture broke'))
      await run
      expect(noticeTexts()).toEqual([])
    })

    // A title is three waits (its lines read, its picture drawn, the picture placed): each is held in turn.
    for (const wait of ['titleSlots', 'renderTitle', 'placeAsset'] as const) {
      it(`${route} while a title waits on ${wait}: it does not land in the project now open, and no later step is asked for`, async () => {
        const held = gate<unknown>()
        const asked: string[] = []
        const answers: Record<string, unknown> = {
          titleSlots: [{ index: 0, placeholder: 'Your title' }],
          renderTitle: '/userData/titles/clip-new.png',
          placeAsset: { ...photo('title'), path: '/userData/titles/clip-new.png' }
        }
        for (const name of ['titleSlots', 'renderTitle', 'placeAsset'] as const) {
          forge()[name] = async () => {
            asked.push(name)
            return name === wait ? held.wait() : answers[name]
          }
        }
        const run = state().placeTitle('titles/lower-third.svg', 'Lower third', 'v2', 0)
        await until(`the wait on ${wait}`, held.reached)
        replace()
        const opened = state().project
        const before = [...asked]
        held.open(answers[wait])
        await run
        expect(state().project).toBe(opened)
        expect(state().past).toEqual([])
        expect(state().dirty).toBe(false)
        expect(noticeTexts()).toEqual([])
        expect(asked).toEqual(before)
      })

      it(`${route} while a title waits on ${wait}, and that step then fails: no line about it in the project now open`, async () => {
        const held = gate<unknown>()
        const answers: Record<string, unknown> = {
          titleSlots: [{ index: 0, placeholder: 'Your title' }],
          renderTitle: '/userData/titles/clip-new.png',
          placeAsset: { ...photo('title'), path: '/userData/titles/clip-new.png' }
        }
        for (const name of ['titleSlots', 'renderTitle', 'placeAsset'] as const) {
          forge()[name] = async () => (name === wait ? held.wait() : answers[name])
        }
        const run = state().placeTitle('titles/lower-third.svg', 'Lower third', 'v2', 0)
        await until(`the wait on ${wait}`, held.reached)
        replace()
        held.fail(new Error('the title broke'))
        await run
        expect(noticeTexts()).toEqual([])
      })
    }

    it(`${route} is not needed for a title to land: with no project replaced it is placed as before`, async () => {
      forge().titleSlots = async () => [{ index: 0, placeholder: 'Your title' }]
      forge().renderTitle = async () => '/userData/titles/clip-new.png'
      forge().placeAsset = async () => ({ ...photo('title'), path: '/userData/titles/clip-new.png' })
      await state().placeTitle('titles/lower-third.svg', 'Lower third', 'v2', 0)
      const title = state().project.clips.find((c) => c.title)
      expect(title?.title).toEqual({ template: 'titles/lower-third.svg', texts: ['Your title'], version: 1, pin: true })
      expect(noticeTexts()).toEqual([])
    })

    // A colour card and a looks layer are two waits each (the picture drawn, the picture placed): each is held in turn, then let go and failed.
    const LAYERS: [string, () => Promise<string | null>][] = [
      ['a colour card', () => state().addSolidClip('v2', 0, { color: '#0f1f47' })],
      ['a looks layer', () => state().addAdjustmentLayer('v2', 0, { file: '/looks/noir.cube', name: 'Noir' })]
    ]
    for (const wait of ['renderSolid', 'placeAsset'] as const) {
      const layerHeld = (): { held: ReturnType<typeof gate<unknown>>; asked: string[]; answers: Record<string, unknown> } => {
        const held = gate<unknown>()
        const asked: string[] = []
        const answers: Record<string, unknown> = {
          renderSolid: '/userData/titles/solid-new.png',
          placeAsset: { ...photo('colour'), path: '/userData/titles/solid-new.png' }
        }
        for (const name of ['renderSolid', 'placeAsset'] as const) {
          forge()[name] = async () => {
            asked.push(name)
            return name === wait ? held.wait() : answers[name]
          }
        }
        return { held, asked, answers }
      }

      for (const [layer, add] of LAYERS) it(`${route} while ${layer} waits on ${wait}: it does not land in the project now open, and no later step is asked for`, async () => {
        const { held, asked, answers } = layerHeld()
        const run = add()
        await until(`the wait on ${wait}`, held.reached)
        replace()
        const opened = state().project
        const before = [...asked]
        held.open(answers[wait])
        expect(await run).toBeNull()
        expect(state().project).toBe(opened)
        expect(state().past).toEqual([])
        expect(state().dirty).toBe(false)
        expect(state().selectedClipId).toBeNull()
        expect(noticeTexts()).toEqual([])
        expect(asked).toEqual(before)
      })

      for (const [layer, add] of LAYERS) it(`${route} while ${layer} waits on ${wait}, and that step then fails: no line about it in the project now open`, async () => {
        const { held } = layerHeld()
        const run = add()
        await until(`the wait on ${wait}`, held.reached)
        replace()
        held.fail(new Error('the card broke'))
        expect(await run).toBeNull()
        expect(noticeTexts()).toEqual([])
      })
    }

    it(`${route}: a drag begun in the project being closed does not reach the new one's history`, () => {
      state().begin()
      state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'clip-a' ? { ...c, start: 30 } : c)) }))
      replace()
      state().commit()
      expect(state().past).toEqual([])
      expect(state().dirty).toBe(false)
    })
  }
})

describe('a colour card in the project it was asked for', () => {
  it('lands, however much was edited while its picture was drawn', async () => {
    const held = gate<string>()
    forge().renderSolid = () => held.wait()
    forge().placeAsset = async () => ({ ...photo('colour'), path: '/userData/titles/solid-new.png' })
    const run = state().addSolidClip('v2', 0, { color: '#0f1f47' })
    await until('the picture', held.reached)
    state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'clip-a' ? { ...c, start: 30 } : c)) }))
    held.open('/userData/titles/solid-new.png')
    const id = await run
    expect(id).not.toBeNull()
    expect(state().project.clips.find((c) => c.id === id)?.solid).toEqual({ color: '#0f1f47', opacity: 1, version: 1 })
    expect(state().project.clips.find((c) => c.id === 'clip-a')?.start).toBe(30)
    expect(noticeTexts()).toEqual([])
  })

  it('says so when its picture fails there (so the cases above are not passing on a failure never shown)', async () => {
    forge().renderSolid = async () => {
      throw new Error('the card broke')
    }
    expect(await state().addSolidClip('v2', 0)).toBeNull()
    expect(noticeTexts()).toHaveLength(1)
  })
})

/* ---------------------------------------------------------------- imports */

describe('an import is dropped quietly when the project is replaced while it waits (Round 10, 10.16)', () => {
  const NEW = '/p/new.jpg'
  const landed = { assets: [photo('new')], failed: [] as { path: string; error: string }[] }
  const refused = { assets: [], failed: [{ path: NEW, error: 'Invalid data found when processing input' }] }
  const has = (): boolean => state().project.assets.some((a) => a.path === NEW)
  /** The project now open, exactly as it was opened, with nothing said in it. */
  function untouched(opened: Project): void {
    expect(state().project).toBe(opened)
    expect(state().past).toEqual([])
    expect(state().dirty).toBe(false)
    expect(noticeTexts()).toEqual([])
    expect(state().importing).toBe(0)
  }

  it('each lands when nothing changed (so the cases below are not passing on an import that never lands)', async () => {
    forge().probe = async () => landed
    forge().listDropped = async () => ({ loose: [NEW], folders: [] })
    forge().pickMedia = async () => [TALK.path]
    const before = state().project
    await state().importAssets([NEW])
    expect(has()).toBe(true)
    useEditor.setState({ project: before })
    await state().importDropped([NEW])
    expect(has()).toBe(true)
    forge().probe = async () => ({ assets: [TALK], failed: [] })
    await state().chooseSourceFile()
    expect(state().tileFile?.assetId).toBe('talk')
    // And a failure is said.
    forge().probe = async () => refused
    useEditor.setState({ project: before, notices: [] })
    await state().importAssets([NEW])
    expect(noticeTexts()).toHaveLength(1)
  })

  for (const [route, replace] of ROUTES) {
    /** Start `run`, replace the project while main probes, then let the probe end. */
    async function swapped(run: () => Promise<void>, answer: unknown): Promise<Project> {
      const probe = gate<unknown>()
      forge().probe = () => probe.wait()
      const running = run()
      await until('the probe', probe.reached)
      replace()
      const opened = state().project
      if (answer instanceof Error) probe.fail(answer)
      else probe.open(answer)
      await running
      return opened
    }

    it(`${route} while Upload reads the files: none lands, whatever the probe says`, async () => {
      for (const answer of [landed, refused, new Error('the probe broke')]) untouched(await swapped(() => state().importAssets([NEW]), answer))
    })

    it(`${route} while a dropped folder is listed: nothing is probed and nothing is said of the folder`, async () => {
      const list = gate<unknown>()
      let probes = 0
      forge().listDropped = () => list.wait()
      forge().probe = async () => {
        probes++
        return landed
      }
      const run = state().importDropped(['/p'])
      await until('the list', list.reached)
      replace()
      const opened = state().project
      // An empty folder: its own line, about a drop into the closed project.
      list.open({ loose: [NEW], folders: [{ name: 'Empty', files: [], capped: false }] })
      await run
      expect(probes).toBe(0)
      untouched(opened)
    })

    it(`${route} while a dropped folder's files are read: no file and no folder lands`, async () => {
      forge().listDropped = async () => ({ loose: [], folders: [{ name: 'Day 1', files: [NEW], capped: false }] })
      for (const answer of [landed, refused, new Error('the probe broke')]) untouched(await swapped(() => state().importDropped(['/p']), answer))
    })

    it(`${route} while the URL tile's Choose reads its file: no asset, and the tile is not on it`, async () => {
      forge().pickMedia = async () => [TALK.path]
      for (const answer of [{ assets: [TALK], failed: [] }, { assets: [], failed: [{ path: TALK.path, error: 'x' }] }, new Error('the probe broke')]) {
        untouched(await swapped(() => state().chooseSourceFile(), answer))
        expect(state().tileFile).toBeNull()
      }
    })
  }

  /** A project that ALREADY holds the file being imported, with nothing on its timeline. */
  const holding = (asset: MediaAsset): Project => ({ ...emptyProject(), name: 'Other', assets: [asset] })

  it('loadProject while Add music reads the song: it is not placed in the project now open, which has that song', async () => {
    useEditor.setState({ project: emptyProject() })
    forge().pickMedia = async () => [SONG.path]
    const probe = gate<unknown>()
    forge().probe = () => probe.wait()
    const run = state().addMusic()
    await until('the probe', probe.reached)
    state().loadProject(holding(SONG), '/projects/other.forge', [])
    const opened = state().project
    probe.open({ assets: [{ ...SONG, id: 'song-2' }], failed: [] })
    await run
    untouched(opened)
    expect(state().addMusicNote).toBeNull()
  })

  it('loadProject while files dropped on the timeline are read: they are not placed in the project now open, which has one of them', async () => {
    const probe = gate<unknown>()
    forge().probe = () => probe.wait()
    const run = state().dropExternal([NEW], 'v1', 0)
    await until('the probe', probe.reached)
    state().loadProject(holding(photo('new')), '/projects/other.forge', [])
    const opened = state().project
    probe.open(landed)
    await run
    untouched(opened)
  })
})

describe('Beat sync stops quietly when the project is replaced while it waits', () => {
  it('builds when nothing changed (so the cases below are not passing on a reel that never lands)', async () => {
    useEditor.setState({ reelParallax: true, reelLyrics: true })
    forge().splitStems = async () => ({ voice: '/m/voice.wav' })
    forge().transcribe = async () => ({ words: [] })
    await state().buildReel()
    expect(made(REEL_RULE).length).toBeGreaterThan(0)
    expect(noticeTexts().some((t) => t.startsWith('Built '))).toBe(true)
  })

  for (const [route, replace] of ROUTES) {
    it(`${route} while the beats are read`, async () => {
      const beats = gate<unknown>()
      forge().analyseBeats = () => beats.wait()
      const run = state().buildReel()
      await until('the beats', beats.reached)
      replace()
      const late = watchLate()
      const opened = state().project
      beats.open(fakeBeats(30_000))
      await run
      expect(late).toEqual([])
      expect(state().project).toBe(opened)
      expect(state().past).toEqual([])
      expect(noticeTexts()).toEqual([])
      expect(state().reelBuilding).toBe(false)
    })
  }

  it('newProject while the song is split', async () => {
    useEditor.setState({ reelLyrics: true })
    const split = gate<unknown>()
    forge().splitStems = () => split.wait()
    forge().transcribe = async () => ({ words: [] })
    const run = state().buildReel()
    await until('the split', split.reached)
    state().newProject()
    const late = watchLate()
    const opened = state().project
    split.open({ voice: '/m/voice.wav' })
    await run
    expect(late).toEqual([])
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('newProject while the song is split, and the split then fails: no line about the words in the opened project', async () => {
    useEditor.setState({ reelLyrics: true })
    const split = gate<unknown>()
    forge().splitStems = () => split.wait()
    const run = state().buildReel()
    await until('the split', split.reached)
    state().newProject()
    const opened = state().project
    split.fail(new Error('the split broke'))
    await run
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('newProject while the words are read', async () => {
    useEditor.setState({ reelLyrics: true })
    const heard = gate<unknown>()
    forge().splitStems = async () => ({ voice: '/m/voice.wav' })
    forge().transcribe = () => heard.wait()
    const run = state().buildReel()
    await until('the words', heard.reached)
    state().newProject()
    const late = watchLate()
    const opened = state().project
    heard.open({ words: [] })
    await run
    expect(late).toEqual([])
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('newProject while a photo is baked: no bake is asked of the next photo, and nothing lands', async () => {
    useEditor.setState({ reelParallax: true })
    const bake = gate<null>()
    const asked: string[] = []
    useEditor.setState({
      bakeParallax: (assetId: string) => {
        asked.push(assetId)
        return bake.wait()
      }
    })
    const run = state().buildReel()
    await until('the first bake', bake.reached)
    state().newProject()
    const opened = state().project
    bake.open(null)
    await run
    expect(asked).toEqual(['a'])
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })
})

describe('One photo stops quietly when the project is replaced while it waits', () => {
  it('builds, with its caption cards, when nothing changed', async () => {
    useEditor.setState({ onePhotoCaption: 'One day in June' })
    await state().buildOnePhotoReel('a')
    expect(made(ONE_PHOTO_RULE).length).toBeGreaterThan(0)
    expect(noticeTexts().some((t) => t.includes('shots from one photo'))).toBe(true)
  })

  it('loadProject while the beats are read: the closed project’s photo is not baked', async () => {
    const beats = gate<unknown>()
    forge().analyseBeats = () => beats.wait()
    const baked: string[] = []
    useEditor.setState({
      bakeParallax: async (assetId: string) => {
        baked.push(assetId)
        return null
      }
    })
    const run = state().buildOnePhotoReel('a')
    await until('the beats', beats.reached)
    state().loadProject(other(), '/projects/other.forge', [])
    const opened = state().project
    beats.open(fakeBeats(30_000))
    await run
    expect(baked).toEqual([])
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('loadProject while the subject is found', async () => {
    const bake = gate<null>()
    useEditor.setState({ bakeParallax: () => bake.wait() })
    const run = state().buildOnePhotoReel('a')
    await until('the bake', bake.reached)
    state().loadProject(other(), '/projects/other.forge', [])
    const opened = state().project
    bake.open(null)
    await run
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('loadProject while a caption card is made: the card is not retimed into the opened project', async () => {
    useEditor.setState({ onePhotoCaption: 'One day in June' })
    const card = gate<string | null>()
    useEditor.setState({ addTextClip: () => card.wait() })
    const run = state().buildOnePhotoReel('a')
    await until('the first card', card.reached)
    state().loadProject(other(), '/projects/other.forge', [])
    const opened = state().project
    card.open('clip-z')
    await run
    expect(state().project).toBe(opened)
    expect(state().past).toEqual([])
    expect(state().dirty).toBe(false)
    expect(noticeTexts()).toEqual([])
  })

  it('loadProject while a caption card’s words are set: no next card, no line about the reel', async () => {
    useEditor.setState({ onePhotoCaption: 'One day in June. Forever begins' })
    const words = gate<void>()
    let cards = 0
    useEditor.setState({
      addTextClip: async () => {
        cards++
        return 'card-1'
      },
      setText: () => words.wait()
    })
    const run = state().buildOnePhotoReel('a')
    await until('the words', words.reached)
    state().loadProject(other(), '/projects/other.forge', [])
    words.open(undefined)
    await run
    expect(cards).toBe(1)
    expect(noticeTexts()).toEqual([])
  })
})

/* ---------------------------------------------------------------- Direct */

const PHOTO_4_5 = (id: string): MediaAsset => ({ ...photo(id), width: 1080, height: 1350 })

describe('Direct stops quietly when the project is replaced while it waits', () => {
  beforeEach(() => {
    Object.assign(forge(), {
      fileKeys: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `k:${p}`])),
      measurePhotos: async (paths: string[]) => ({
        measures: paths.map((p, i) => ({
          path: p, sharpness: 400, luma: 0.5, lumaStd: 0.2, darkClip: 0, brightClip: 0,
          dhash: ['ff00ff00ff00ff00', '00ff00ff00ff00ff', 'f0f0f0f00f0f0f0f'][i % 3], width: 1080, height: 1350
        })),
        keys: Object.fromEntries(paths.map((p) => [p, `k:${p}`]))
      }),
      directorComplete: async (): Promise<CompletionResult> => ({
        text: 'prose', provider: 'openai', model: 'fake', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated: false
      }),
      builtInLooks: async () => [{ id: 'cool-cine', name: 'Cool cine', description: '', file: '/looks/cool-cine.cube' }],
      renderSolid: async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    })
    useEditor.setState({
      project: { ...emptyProject(), assets: [PHOTO_4_5('a'), PHOTO_4_5('b'), PHOTO_4_5('c'), SONG], clips: [clip('clip-song', 'song', 'a1', 0, 30 * 12)] },
      directBrief: { ...state().directBrief, product: 'Aura serum', tone: 'premium', seconds: 12 },
      directRecipe: 'auto',
      selectedClipId: null,
      selectedClipIds: []
    })
  })

  it('lands its ad when nothing changed', async () => {
    await state().direct()
    expect(state().project.clips.some((c) => c.generatedBy?.rule === 'director.spine')).toBe(true)
    expect(state().lastDirection).not.toBeNull()
  })

  /**
   * Open project B while Direct waits on `where`, then let the wait end: B as
   * it was opened. B is the same file reopened (the same photos, by the same
   * ids, without the music): what Direct asks next for them would be asked.
   */
  async function opensMidway(where: string, hold: (wait: () => Promise<unknown>) => void, answer: unknown): Promise<void> {
    const g = gate<unknown>()
    hold(() => g.wait())
    const end = (): void => (answer instanceof Error ? g.fail(answer) : g.open(answer))
    const run = state().direct()
    await until(where, g.reached)
    state().loadProject({ ...emptyProject(), assets: [PHOTO_4_5('a'), PHOTO_4_5('b'), PHOTO_4_5('c')] }, '/projects/same.forge', [])
    const late = watchLate()
    const opened = state().project
    end()
    await run
    await tick()
    expect(late, where).toEqual([])
    expect(state().project, where).toBe(opened)
    expect(state().decisions, where).toEqual([])
    expect(state().lastDirection, where).toBeNull()
    expect(noticeTexts(), where).toEqual([])
    expect(state().directing, where).toBe(false)
  }

  it('the song’s beats', () =>
    opensMidway('the beats', (wait) => (forge().analyseBeats = wait), fakeBeats(12_000)))

  // The first picture's look, failing: the eyes stop there (seeSlots), and Direct is back from its wait.
  it('the pictures looked at', () =>
    opensMidway(
      'the eyes',
      (wait) => {
        const spine = forge().directorComplete as (r: CompletionRequest) => Promise<CompletionResult>
        forge().directorComplete = (r: CompletionRequest) => (r.images ? wait() : spine(r))
      },
      new Error('this model cannot see')
    ))

  // Failing, so the ask is not made again with thinking on (askStructured): Direct is back from its wait.
  it('the model’s answer', () =>
    opensMidway(
      'the model',
      (wait) => {
        const eyes = forge().directorComplete as (r: CompletionRequest) => Promise<CompletionResult>
        forge().directorComplete = (r: CompletionRequest) => (r.images ? eyes(r) : wait())
      },
      new Error('the model server stopped')
    ))

  it('the looks listed', () =>
    opensMidway('the looks', (wait) => (forge().builtInLooks = wait), []))
})

/* ----------------------------------------------------------------- props */

const PROP_TRANSCRIPT: Transcript = {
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

describe('props stop quietly when the project is replaced while they wait', () => {
  beforeEach(() => {
    Object.assign(forge(), {
      assetCatalog: async () => ({
        catalog: { version: 3, generatedAt: '', scannedFrom: '', entries: [{ id: 'p-rocket', kind: 'prop', name: 'rocket', file: 'props/rocket.glb', tags: [], meta: {} }] }
      }),
      placeAsset: async () => ({ ...photo('rocket-asset'), id: 'rocket-asset', path: '/lib/props/rocket.glb' })
    })
    useEditor.setState({
      project: { ...emptyProject(), assets: [TALK], clips: [clip('clip-talk', 'talk', 'v1', 0, 30 * 20)], transcripts: { talk: PROP_TRANSCRIPT } }
    })
  })

  it('places its prop when nothing changed', async () => {
    await state().applyPropRule()
    expect(made(PROP_RULE).length).toBe(1)
  })

  it('newProject while the library is listed', async () => {
    const listed = gate<unknown>()
    const real = forge().assetCatalog as () => Promise<unknown>
    forge().assetCatalog = () => listed.wait()
    const run = state().applyPropRule()
    await until('the library', listed.reached)
    state().newProject()
    const late = watchLate()
    const opened = state().project
    listed.open(await real())
    await run
    expect(late).toEqual([])
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('newProject while the prop is placed: the closed project is not put back whole', async () => {
    const placed = gate<unknown>()
    const real = forge().placeAsset as () => Promise<unknown>
    forge().placeAsset = () => placed.wait()
    const run = state().applyPropRule()
    await until('the prop', placed.reached)
    state().newProject()
    const opened = state().project
    placed.open(await real())
    await run
    expect(state().project).toBe(opened)
    expect(state().project.assets.some((a) => a.id === 'talk')).toBe(false)
    expect(noticeTexts()).toEqual([])
  })

  it('newProject while the prop is placed, and the placing then fails: no failure line in the opened project', async () => {
    const placed = gate<unknown>()
    forge().placeAsset = () => placed.wait()
    const run = state().applyPropRule()
    await until('the prop', placed.reached)
    state().newProject()
    const opened = state().project
    placed.fail(new Error('the prop could not be placed'))
    await run
    expect(state().project).toBe(opened)
    expect(noticeTexts()).toEqual([])
  })

  it('the same failure with nothing changed is said (so the case above is not passing on a failure never shown)', async () => {
    forge().placeAsset = async () => {
      throw new Error('the prop could not be placed')
    }
    await state().applyPropRule()
    expect(noticeTexts().length).toBe(1)
  })
})

/* ------------------------------------------------- Direct's graphics pass */

/** A talk of `n` sentences of six words, one word every 400 ms, as directGraphics.test.ts builds it. */
function talk(assetId: string, n: number): Transcript {
  const words: Transcript['words'] = []
  const segments: Transcript['segments'] = []
  let index = 0
  for (let k = 0; k < n; k++) {
    const start = index
    const text = `In week ${k} sales${k} grew today.`
    for (const w of text.split(' ')) {
      words.push({ index, text: w, startMs: index * 400, endMs: index * 400 + 350, confidence: null })
      index += 1
    }
    segments.push({ id: `s${String(k).padStart(2, '0')}`, startMs: start * 400, endMs: (index - 1) * 400 + 350, text, wordStart: start, wordEnd: index - 1 })
  }
  return { assetId, language: 'en', model: 'whisper-small', durationMs: index * 400, words, segments }
}

describe('Direct’s graphics pass stops quietly when the project is replaced while it waits', () => {
  const isGraphics = (r: CompletionRequest): boolean => 'graphics' in ((r.schema as { properties?: Record<string, unknown> }).properties ?? {})
  const prose = (): CompletionResult => ({ text: 'I cannot answer in JSON.', provider: 'openai', model: 'fake', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated: false })
  const FOOTAGE: MediaAsset = { ...TALK, durationFrames: 30 * 120, width: 1080, height: 1920 }
  let graphics: (r: CompletionRequest) => Promise<CompletionResult>

  beforeEach(() => {
    graphics = async () => prose()
    Object.assign(forge(), {
      fileKeys: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `k:${p}`])),
      measurePhotos: async () => ({ measures: [], keys: {} }),
      builtInLooks: async () => [],
      renderSolid: async (o: { clipId: string }) => `/drawn/${o.clipId}.png`,
      directorComplete: (r: CompletionRequest): Promise<CompletionResult> => (isGraphics(r) ? graphics(r) : Promise.resolve(prose()))
    })
    const base = emptyProject('direct graphics')
    useEditor.setState({
      project: { ...base, settings: { ...base.settings, fps: 30, width: 1080, height: 1920 }, assets: [FOOTAGE], transcripts: { talk: talk('talk', 50) } },
      directBrief: { ...state().directBrief, product: 'Aura serum', seconds: 30 },
      directRecipe: 'energy',
      selectedClipId: null,
      selectedClipIds: []
    })
  })

  it('asks the pass when nothing changed (so the case below is not passing on a pass never asked)', async () => {
    let asked = 0
    graphics = async () => {
      asked++
      return prose()
    }
    await state().direct()
    expect(asked).toBeGreaterThan(0)
    expect(state().decisions.length).toBeGreaterThan(1)
  })

  it('loadProject while the pass is asked: no record, no notes and no line in the opened project', async () => {
    const g = gate<CompletionResult>()
    graphics = () => g.wait()
    const run = state().direct()
    await until('the graphics pass', g.reached)
    state().loadProject(other(), '/projects/other.forge', [])
    const opened = state().project
    g.open(prose())
    await run
    await tick()
    expect(state().project).toBe(opened)
    expect(state().decisions).toEqual([])
    expect(state().lastDirection).toBeNull()
    expect(noticeTexts()).toEqual([])
  })
})
