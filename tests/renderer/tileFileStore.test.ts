import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '@shared/types'
import type { IngestRequest } from '@shared/ingest/args'
import { runFromRows } from '@shared/ingest/wordRun'
import { emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { BestClipCard } from '@shared/bestclips/run'
import { STEP_TEXT, stepOf, type CardClipRecord } from '@shared/bestclips/cardClip'
import { CHOOSE_NO_SOUND, CHOOSE_NOT_A_PICTURE, fileOfSourceKey, fileRunStretch, fileSourceKey } from '@shared/tileSource'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { layMusic, musicClips } from '@shared/bestclips/music'
import { laneJoins } from '@shared/bestclips/transitions'
import { audioRole } from '@shared/render/audibility'

/** The moments' and graphics' bakes, as recorders: there is no WebGL or canvas here. */
vi.mock('../../src/renderer/src/momentCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/momentCanvas')>()),
  bakeMomentSequence: async (_spec: unknown, clipId: string) => ({ pattern: `/frames/${clipId}/%05d.png`, frames: 12 })
}))
vi.mock('../../src/renderer/src/graphicCanvas', () => ({
  bakeGraphicSequence: async () => null,
  forgetGraphicPreview: () => undefined,
  graphicPreviewCanvas: () => null
}))

/*
 * The URL tile's OWN-VIDEO source through the store (the clip maker's lane 2,
 * piece 2, designs 6 to 9), with the HARNESS BRIDGE as window.forge — its
 * director status (no model, so the talk's signals pick), its stubbed
 * transcription (the harness talk's twelve made-up rows as the file's words,
 * once the stub's AI helper is ready and its small speech model "on disk"),
 * and its stubbed reframe job — and a file picker and probe of the test's own.
 * Every word is made up; no media file exists.
 */

const FPS = 30
const TALK_PATH = '/media/talk recording.mp4'
const PHOTO_PATH = '/media/photo.jpg'
const SILENT_PATH = '/media/silent.mp4'
type Bridge = Record<string, (...args: never[]) => unknown> & { onJobsChanged: (cb: (jobs: Job[]) => void) => () => void }
type Editor = (typeof import('../../src/renderer/src/store'))['useEditor']
type Store = typeof import('../../src/renderer/src/store')

let editor: Editor
let store: Store
let bridge: Bridge
let harness: typeof import('../../src/renderer/src/harness/bridge')
let listening: (() => void) | null = null
let picked: { options: unknown; answer: string[] }[] = []
let pickAnswer: string[] = []
let probeFails = false
let probed: string[][] = []
let started: IngestRequest[] = []

const state = () => editor.getState()

const talkAsset = (path: string): MediaAsset => ({
  id: `asset-${path.length}`,
  path,
  name: 'talk recording.mp4',
  kind: 'video',
  durationFrames: 150 * FPS,
  width: 1920,
  height: 1080,
  fps: FPS,
  hasVideo: true,
  hasAudio: true,
  size: 1
})

const photoAsset = (path: string): MediaAsset => ({ ...talkAsset(path), id: 'asset-photo', name: 'photo.jpg', kind: 'image', durationFrames: 5 * FPS, fps: null, hasAudio: false })

async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 2))
  }
}

function empty16x9(): Project {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, fps: FPS }, captions: { ...base.captions, enabled: false } }
}

beforeEach(async () => {
  listening = null
  picked = []
  pickAnswer = [TALK_PATH]
  probeFails = false
  probed = []
  started = []
  vi.resetModules()
  vi.stubGlobal('window', {})
  harness = await import('../../src/renderer/src/harness/bridge')
  harness.installHarnessBridge()
  harness.harnessReframe.stageMs = 15
  harness.harnessReframe.modelPresent = true
  harness.harnessTranscribe.stepMs = 2
  harness.harnessTranscribe.hold = false
  harness.harnessTranscribe.fail = false
  harness.harnessTranscribe.asked.length = 0
  bridge = (window as unknown as { forge: Bridge }).forge
  Object.assign(bridge, {
    pickMedia: async (options?: unknown) => {
      picked.push({ options, answer: pickAnswer })
      return pickAnswer
    },
    probe: async (paths: string[]) => {
      probed.push(paths)
      if (probeFails) return { assets: [], failed: paths.map((path) => ({ path, error: 'not a media file' })) }
      return { assets: paths.map((p) => (p === PHOTO_PATH ? photoAsset(p) : p === SILENT_PATH ? { ...talkAsset(p), hasAudio: false } : talkAsset(p))), failed: [] }
    },
    startIngest: async (request: IngestRequest) => {
      started.push(request)
      return { id: `dl-${started.length}`, presetId: 'ingest', status: 'queued' }
    },
    saveProject: async () => '/projects/saved.forge',
    rememberRecent: () => undefined,
    clearAutosave: async () => undefined
  })
  store = await import('../../src/renderer/src/store')
  editor = store.useEditor
  state().loadProject(empty16x9(), '/projects/a.forge', [])
  listening = bridge.onJobsChanged((jobs) => state().setJobs(jobs))
})

afterEach(() => {
  listening?.()
  vi.unstubAllGlobals()
})

/** The stub's AI helper ready and its small speech model on disk, as the store hears it. */
function helperReady(): void {
  harness.harnessHelper.speechOnDisk.small = true
  state().setHelperStatus(harness.harnessHelper.set('ready'))
}

const view = () => store.urlSourceFor(state())
const fileId = (): string => state().tileFile!.assetId

/** Choose the talk recording and transcribe it with the stub's speech model: the file's words. */
async function chosenWithWords(): Promise<string> {
  await state().chooseSourceFile()
  helperReady()
  expect(await state().transcribeSourceFile()).toBe('done')
  expect(view()?.status).toBe('ready')
  return fileId()
}

describe('Choose — the tile’s source is your own video (design 6)', () => {
  it('asks the picker for ONE file, imports it as the Upload tile does (one undo step), makes it the source and clears the link box', async () => {
    state().setIngest({ url: harness.HARNESS_LINKS.talk })
    const depth = state().past.length
    await state().chooseSourceFile()
    expect(picked.map((p) => p.options)).toEqual([{ one: true }])
    expect(state().project.assets.map((a) => a.path)).toEqual([TALK_PATH])
    expect(state().past.length).toBe(depth + 1)
    expect(state().tileFile).toMatchObject({ assetId: state().project.assets[0].id, run: null, clipped: false, failed: false })
    expect(state().ingest.url).toBe('')
    expect(store.sourceIsFile(state())).toBe(true)
    const source = view()!
    expect(source.file).toEqual({ assetId: fileId(), name: 'talk recording.mp4', kind: 'video' })
    expect(source.linkKey).toBe(fileSourceKey(fileId()))
    expect(source.url).toBe('')
    expect(source.meta).toBeNull()
    // No words yet: not "ready", and nothing to show beside the picture.
    expect(source.transcript).toBeNull()
    expect(store.wordsShown(state())).toBe(false)
  })

  it('a file already in the project is used as it is: no second import, no undo step', async () => {
    await state().chooseSourceFile()
    const assets = state().project.assets
    state().leaveSourceFile()
    const depth = state().past.length
    await state().chooseSourceFile()
    expect(state().project.assets).toBe(assets)
    expect(state().past.length).toBe(depth)
    expect(probed).toHaveLength(1)
    expect(state().tileFile?.assetId).toBe(assets[0].id)
  })

  it('the file lands through Upload while Choose still reads it: one asset, and the source is that one (Round 10, 10.15)', async () => {
    let release: () => void = () => undefined
    const wait = new Promise<void>((r) => (release = r))
    let asks = 0
    Object.assign(bridge, {
      probe: async (paths: string[]) => {
        // Main gives every probe a fresh id.
        const id = `asset-probe-${++asks}`
        if (asks === 1) await wait
        return { assets: paths.map((p) => ({ ...talkAsset(p), id })), failed: [] }
      }
    })
    const choosing = state().chooseSourceFile()
    await until('Choose to read the file', () => asks === 1)
    await state().importAssets([TALK_PATH])
    const depth = state().past.length
    release()
    await choosing
    expect(state().project.assets.map((a) => a.id)).toEqual(['asset-probe-2'])
    expect(state().past).toHaveLength(depth)
    expect(state().tileFile?.assetId).toBe('asset-probe-2')
  })

  it('a picture is refused with the words said, and nothing is imported; a refused file and a closed picker change nothing', async () => {
    pickAnswer = [PHOTO_PATH]
    await state().chooseSourceFile()
    expect(state().project.assets).toEqual([])
    expect(state().tileFile).toBeNull()
    expect(state().notices.map((n) => n.text)).toContain(CHOOSE_NOT_A_PICTURE)

    // A video with no sound has no words to clip: refused the same way.
    pickAnswer = [SILENT_PATH]
    await state().chooseSourceFile()
    expect(state().project.assets).toEqual([])
    expect(state().tileFile).toBeNull()
    expect(state().notices.map((n) => n.text)).toContain(CHOOSE_NO_SOUND)

    pickAnswer = [TALK_PATH]
    probeFails = true
    await state().chooseSourceFile()
    expect(state().project.assets).toEqual([])
    expect(state().tileFile).toBeNull()
    expect(state().notices.map((n) => n.text)).toContain('talk recording.mp4: not a media file')

    pickAnswer = []
    const before = state().project
    await state().chooseSourceFile()
    expect(state().project).toBe(before)
    expect(state().tileFile).toBeNull()
  })

  it('is session state: Back to a link keeps the file; New Project, Open, Remove from project and an undo of the import each clear it', async () => {
    await state().chooseSourceFile()
    const id = fileId()
    state().leaveSourceFile()
    expect(state().tileFile).toBeNull()
    expect(state().project.assets.map((a) => a.id)).toEqual([id])

    await state().chooseSourceFile()
    state().newProject()
    expect(state().tileFile).toBeNull()

    state().loadProject(empty16x9(), '/projects/b.forge', [])
    await state().chooseSourceFile()
    state().loadProject(empty16x9(), '/projects/c.forge', [])
    expect(state().tileFile).toBeNull()

    await state().chooseSourceFile()
    state().removeAsset(fileId())
    expect(state().project.assets).toEqual([])
    expect(state().tileFile).toBeNull()
    // Back with an undo, the file is not the source again by itself.
    state().undo()
    expect(state().project.assets).toHaveLength(1)
    expect(state().tileFile).toBeNull()

    state().loadProject(empty16x9(), '/projects/d.forge', [])
    await state().chooseSourceFile()
    state().undo()
    expect(state().project.assets).toEqual([])
    expect(state().tileFile).toBeNull()
  })
})

describe('Transcribe with Whisper on your own video (design 7)', () => {
  it('runs transcribeAsset on the file with the project’s Listen for words, and the words are the project’s transcript of it, one undo step', async () => {
    await state().chooseSourceFile()
    state().setVocabulary('Zorvath, Quillon')
    helperReady()
    const depth = state().past.length
    expect(await state().transcribeSourceFile()).toBe('done')
    expect(harness.harnessTranscribe.asked).toEqual([{ assetId: fileId(), path: TALK_PATH, initialPrompt: expect.stringContaining('Zorvath') }])
    const words = state().project.transcripts[fileId()]
    expect(words?.words.length).toBeGreaterThan(0)
    expect(state().past.length).toBe(depth + 1)
    expect(view()?.transcript).toBe(words)
    expect(store.wordsShown(state())).toBe(true)
    // Nothing was downloaded.
    expect(started).toEqual([])
  })

  it('a failed press is said in the tile until the next press; a stopped one is not a failure', async () => {
    await state().chooseSourceFile()
    helperReady()
    harness.harnessTranscribe.fail = true
    expect(await state().transcribeSourceFile()).toBe('failed')
    expect(state().tileFile?.failed).toBe(true)
    expect(state().project.transcripts[fileId()]).toBeUndefined()

    harness.harnessTranscribe.hold = true
    const running = state().transcribeSourceFile()
    expect(state().tileFile?.failed).toBe(false)
    await until('the transcription to start', () => Boolean(state().transcribing[fileId()]))
    state().cancelTranscribe(fileId())
    expect(await running).toBe('cancelled')
    expect(state().tileFile?.failed).toBe(false)
  })

  it('new words drop the run picked over the old ones: the rows start clean', async () => {
    const id = await chosenWithWords()
    state().setUrlRun(runFromRows(view()!.transcript!, 2, 4))
    expect(view()?.run).not.toBeNull()
    expect(await state().transcribeSourceFile()).toBe('done')
    expect(state().project.transcripts[id]).not.toBe(state().tileFile?.words)
    expect(view()?.run).toBeNull()
    expect(view()?.clipped).toBe(false)
  })
})

describe('the words of your own video, and Clip it (design 8)', () => {
  it('a run is the file’s, not the link’s; Clip it places just that stretch of the same file, where a link’s clip lands, in ONE undo step', async () => {
    const id = await chosenWithWords()
    // A clip already on the timeline: the stretch lands after it, as addAssetToTimeline places a link's download.
    const first = state().placeAssetRange(id, 0, 4000)!
    const firstEnd = ((c: Clip) => c.start + c.duration)(state().project.clips.find((c) => c.id === first)!)
    const linkBefore = state().urlSource

    const t = view()!.transcript!
    state().setUrlRun(runFromRows(t, 2, 4))
    expect(state().urlSource).toBe(linkBefore)
    const run = view()!.run!
    const stretch = fileRunStretch(t, run)!
    expect(stretch).toEqual({ startMs: t.words[run.from].startMs, endMs: t.words[run.to].endMs })

    const depth = state().past.length
    const clipsBefore = state().project.clips.length
    state().clipItFromFile()
    expect(state().past.length).toBe(depth + 1)
    expect(state().project.clips).toHaveLength(clipsBefore + 1)
    const placed = state().project.clips[state().project.clips.length - 1]
    expect(placed.assetId).toBe(id)
    expect(state().project.assets).toHaveLength(1)
    expect(placed.start).toBe(firstEnd)
    expect(placed.inPoint).toBe(Math.round((stretch.startMs / 1000) * FPS))
    expect(placed.duration).toBe(Math.round((stretch.endMs / 1000) * FPS) - placed.inPoint)
    expect(view()?.clipped).toBe(true)
    expect(started).toEqual([])

    // Pressed again it places nothing; Add another clip clears the run and starts nothing.
    state().clipItFromFile()
    expect(state().project.clips).toHaveLength(clipsBefore + 1)
    state().addAnotherClip()
    expect(view()?.run).toBeNull()
    expect(view()?.clipped).toBe(false)
    expect(state().project.clips).toHaveLength(clipsBefore + 1)

    // One undo takes the clip and leaves the file and its words.
    state().undo()
    expect(state().project.clips).toHaveLength(clipsBefore)
    expect(state().project.transcripts[id]).toBe(t)
  })

  it('a link’s run and Clip download are as they were while no file is the source', async () => {
    state().setIngest({ url: harness.HARNESS_LINKS.talk })
    await state().getTranscript()
    const linkKey = linkCacheKey(parseLink(harness.HARNESS_LINKS.talk)!)
    expect(view()?.linkKey).toBe(linkKey)
    expect(view()?.file).toBeUndefined()
    state().setUrlRun(runFromRows(state().urlSource!.transcript!, 2, 4))
    expect(state().urlSource?.run).not.toBeNull()
    await state().clipItFromLink()
    expect(started).toHaveLength(1)
    expect(state().urlSource?.clipped).toBe(true)
  })
})

describe('Best clips on your own video (design 9)', () => {
  const recordOf = (card: BestClipCard): CardClipRecord | undefined => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)

  async function fileCards(): Promise<BestClipCard[]> {
    await chosenWithWords()
    await state().analyseBestClips()
    const last = state().bestClips.last
    expect(last?.linkKey).toBe(fileSourceKey(fileId()))
    expect(fileOfSourceKey(last!.linkKey)).toBe(fileId())
    const cards = last?.result.cards ?? []
    expect(cards).toHaveLength(3)
    return cards
  }

  it('Analyse reads the file’s words (no captions, no site details), and the cards are shown for it', async () => {
    const cards = await fileCards()
    expect(cards.every((c) => c.scoredBy === 'signals')).toBe(true)
    expect(started).toEqual([])
  })

  it('a card’s Clip it on an empty timeline sets the size, places the stretch with NO download, and runs steps 3 to 5 through the same record', async () => {
    const cards = await fileCards()
    const card = cards[1]
    state().setReframeHelper('ready')
    await state().clipItFromCard(card)
    expect(started).toEqual([])
    expect(state().aspect).toBe('9:16')
    expect(state().project.settings).toMatchObject({ width: 1080, height: 1920 })
    const placed = state().project.clips.filter((c) => c.assetId === fileId())
    expect(placed).toHaveLength(1)
    expect(placed[0].inPoint).toBe(Math.round((card.startMs / 1000) * FPS))
    const record = (): CardClipRecord => recordOf(card)!
    expect(stepOf(record(), 'download')).toMatchObject({ state: 'done', text: STEP_TEXT.notNeeded })
    expect(record().clipId).toBe(placed[0].id)
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    // A landscape file on a 9:16 canvas is followed (the bridge's stubbed reframe), captions go on with the file's words.
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'done', text: STEP_TEXT.reframeDone })
    expect(stepOf(record(), 'captions')?.state).toBe('done')
    expect(state().project.captions.enabled).toBe(true)
    // Clipped already: pressed again, nothing more is placed.
    await state().clipItFromCard(card)
    expect(state().project.clips.filter((c) => c.assetId === fileId() && !c.graphic)).toHaveLength(1)
  })

  it('into an edit of another shape it ASKS; "Start a new project" carries the file and its words with the clip, and the file stays the source', async () => {
    const cards = await fileCards()
    const id = fileId()
    const words = state().project.transcripts[id]
    state().placeAssetRange(id, 0, 4000)
    await state().clipItFromCard(cards[0])
    expect(state().bestClipsQuestion?.card.windowId).toBe(cards[0].windowId)
    const oldProject = state().project.id
    await state().answerBestClipsQuestion('new')
    expect(state().project.id).not.toBe(oldProject)
    expect(state().project.settings).toMatchObject({ width: 1080, height: 1920 })
    expect(state().project.assets.map((a) => a.id)).toEqual([id])
    expect(state().project.transcripts[id]).toBe(words)
    expect(state().tileFile?.assetId).toBe(id)
    const placed = state().project.clips.filter((c) => c.assetId === id && !c.graphic)
    expect(placed).toHaveLength(1)
    expect(started).toEqual([])
    // The other cards are still the ones on screen: their words are the same transcript.
    expect(store.urlSourceFor(state())?.transcript).toBe(words)
  })
  it('a card of your own video goes through the same captions step: Custom’s place written, Smart placement not switched on; the next card, onto a timeline no longer empty, leaves them as they are', async () => {
    const cards = await fileCards()
    state().setReframeHelper('ready')
    state().setBestClipsCaptionChoice('custom')
    state().setBestClipsCaptionCustom({ position: 'top' })
    await state().clipItFromCard(cards[0])
    const first = (): CardClipRecord => recordOf(cards[0])!
    await until('the first card’s graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(first(), 'graphics')!.state))
    expect(stepOf(first(), 'reframe')?.state).toBe('done')
    expect(stepOf(first(), 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsCustom })
    // MUTATION (placeFileCard's record made without the choice): the overrides absent and placement 'smart'.
    expect(state().project.captions).toMatchObject({ enabled: true, overrides: { position: 'top' } })
    expect(state().project.captions.placement).not.toBe('smart')
    const after = JSON.stringify(state().project.captions)
    // A file card is placed at once, so the next press finds clips on the timeline: its captions are this short's own.
    state().setBestClipsCaptionChoice('smart2')
    await state().clipItFromCard(cards[1])
    const second = (): CardClipRecord => recordOf(cards[1])!
    await until('the second card’s graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(second(), 'graphics')!.state))
    expect(second().captions).toBe(false)
    expect(stepOf(second(), 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsAlready })
    expect(JSON.stringify(state().project.captions)).toBe(after)
  })
})

/*
 * The seams between the two sources (the critics of piece 2): what one source
 * leaves behind must not hold or hide the other's.
 */
describe('the seams between a link and your own video', () => {
  const SECOND_PATH = '/media/second take.mp4'

  async function cardsOfChosen(path: string): Promise<BestClipCard[]> {
    pickAnswer = [path]
    await state().chooseSourceFile()
    helperReady()
    expect(await state().transcribeSourceFile()).toBe('done')
    await state().analyseBestClips()
    const cards = state().bestClips.last?.result.cards ?? []
    expect(state().bestClips.last?.linkKey).toBe(fileSourceKey(fileId()))
    expect(cards.length).toBeGreaterThan(0)
    return cards
  }

  it('a card’s open question closes when the source changes (the way back, or Choose), so the new source’s cards can be pressed', async () => {
    const a = await cardsOfChosen(TALK_PATH)
    const aId = fileId()
    state().placeAssetRange(aId, 0, 4000)
    await state().clipItFromCard(a[0])
    expect(state().bestClipsQuestion?.linkKey).toBe(fileSourceKey(aId))
    state().leaveSourceFile()
    expect(state().bestClipsQuestion).toBeNull()

    const b = await cardsOfChosen(SECOND_PATH)
    const bId = fileId()
    expect(bId).not.toBe(aId)
    await state().clipItFromCard(b[0])
    // B's own card asks (the edit is 16:9 with a clip on it), and 'add' places it.
    expect(state().bestClipsQuestion?.linkKey).toBe(fileSourceKey(bId))
    await state().answerBestClipsQuestion('add')
    expect(state().project.clips.filter((c) => c.assetId === bId && !c.graphic)).toHaveLength(1)

    // Choose (here straight over the file, as the store allows) closes an open question too.
    await state().clipItFromCard(b[1])
    expect(state().bestClipsQuestion?.linkKey).toBe(fileSourceKey(bId))
    pickAnswer = [TALK_PATH]
    await state().chooseSourceFile()
    expect(state().tileFile?.assetId).toBe(aId)
    expect(state().bestClipsQuestion).toBeNull()
  })

  it('a link’s words, run and Best clips result survive Choose → the way back → the link pasted again; Choose turns Just a part of it off', async () => {
    state().setIngest({ url: harness.HARNESS_LINKS.talk })
    await state().getTranscript()
    state().setUrlRun(runFromRows(state().urlSource!.transcript!, 2, 4))
    await state().analyseBestClips()
    const link = state().urlSource
    const last = state().bestClips.last
    expect(link?.run).not.toBeNull()
    expect(last?.linkKey).toBe(link?.linkKey)
    state().setIngest({ useRange: true })

    await state().chooseSourceFile()
    expect(state().ingest).toMatchObject({ url: '', useRange: false })
    state().leaveSourceFile()
    state().setIngest({ url: harness.HARNESS_LINKS.talk })
    expect(state().urlSource).toBe(link)
    expect(view()).toBe(link)
    expect(view()?.run).toEqual(link?.run)
    expect(state().bestClips.last).toBe(last)
  })

  it('a card of your own video is not held by a link’s download being asked for (Clip it, and the question’s answer)', async () => {
    const cards = await cardsOfChosen(TALK_PATH)
    const id = fileId()
    editor.setState((s) => ({ ingest: { ...s.ingest, busy: true } }))
    // Empty timeline: placed at once.
    await state().clipItFromCard(cards[0])
    expect(state().project.clips.filter((c) => c.assetId === id && !c.graphic)).toHaveLength(1)
    // Clips on it, the edit now 9:16: choose 16:9 so the next card asks, then answer it while the download is still asked for.
    state().setBestClipsSize('16:9')
    await state().clipItFromCard(cards[1])
    expect(state().bestClipsQuestion?.card.windowId).toBe(cards[1].windowId)
    await state().answerBestClipsQuestion('add')
    expect(state().bestClipsQuestion).toBeNull()
    expect(state().project.clips.filter((c) => c.assetId === id && !c.graphic)).toHaveLength(2)
  })

  it('an Analyse in flight on your own video shows nothing when its file left the project before the answer', async () => {
    await chosenWithWords()
    let release: () => void = () => undefined
    const held = new Promise<void>((r) => (release = r))
    const status = bridge.directorStatus
    Object.assign(bridge, { directorStatus: async () => (await held, (status as () => Promise<unknown>)()) })
    const running = state().analyseBestClips()
    await until('the Analyse to start', () => state().bestClips.running !== null)
    state().removeAsset(fileId())
    expect(state().tileFile).toBeNull()
    release()
    await running
    expect(state().bestClips.last).toBeNull()
  })

  it('a picture or a silent video already in the project is refused through Choose too, with no undo step', async () => {
    await state().importAssets([PHOTO_PATH, SILENT_PATH])
    expect(state().project.assets).toHaveLength(2)
    const depth = state().past.length
    pickAnswer = [PHOTO_PATH]
    await state().chooseSourceFile()
    expect(state().tileFile).toBeNull()
    expect(state().notices.map((n) => n.text)).toContain(CHOOSE_NOT_A_PICTURE)
    pickAnswer = [SILENT_PATH]
    await state().chooseSourceFile()
    expect(state().tileFile).toBeNull()
    expect(state().notices.map((n) => n.text)).toContain(CHOOSE_NO_SOUND)
    expect(state().past.length).toBe(depth)
    expect(state().project.assets).toHaveLength(2)
  })

  it('an undo of Clip it takes the clip off and Clip it is offered again (not "It is on the timeline")', async () => {
    const id = await chosenWithWords()
    state().setUrlRun(runFromRows(view()!.transcript!, 2, 4))
    state().clipItFromFile()
    expect(view()?.clipped).toBe(true)
    state().undo()
    expect(state().project.clips.filter((c) => c.assetId === id)).toHaveLength(0)
    expect(view()?.run).not.toBeNull()
    expect(view()?.clipped).toBe(false)
    state().clipItFromFile()
    expect(state().project.clips.filter((c) => c.assetId === id)).toHaveLength(1)
    expect(view()?.clipped).toBe(true)
  })

  it('"Start a new project" carries the file loose (no folder, no path relative to the old project), even when the way back was pressed during the Save dialog', async () => {
    const cards = await cardsOfChosen(TALK_PATH)
    const id = fileId()
    editor.setState((s) => ({
      project: { ...s.project, assets: s.project.assets.map((a) => (a.id === id ? { ...a, folder: 'Day one', relativeTo: 'media/talk recording.mp4' } : a)) }
    }))
    state().placeAssetRange(id, 0, 4000)
    await state().clipItFromCard(cards[0])
    expect(state().bestClipsQuestion).not.toBeNull()
    let release: ((path: string) => void) | null = null
    Object.assign(bridge, { saveProject: () => new Promise<string>((r) => (release = r)) })
    const answering = state().answerBestClipsQuestion('new')
    await until('the Save dialog', () => release !== null)
    // The way back while the dialog is up: the answer is being carried out, so the question stays.
    state().leaveSourceFile()
    expect(state().bestClipsQuestion).not.toBeNull()
    ;(release as unknown as (path: string) => void)('/projects/saved.forge')
    await answering
    const carried = state().project.assets.find((a) => a.id === id)
    expect(carried).toBeDefined()
    expect(carried && 'folder' in carried).toBe(false)
    expect(carried && 'relativeTo' in carried).toBe(false)
    // Placed in the new project, and the tile stays on the link box it was sent back to.
    const placed = state().project.clips.filter((c) => c.assetId === id && !c.graphic)
    expect(placed).toHaveLength(1)
    expect(state().tileFile).toBeNull()
    expect(stepOf(recordOfCard(cards[0])!, 'download')).toMatchObject({ state: 'done', text: STEP_TEXT.notNeeded })
  })

  const recordOfCard = (card: BestClipCard): CardClipRecord | undefined => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)
})

describe('Music under a card of your own file (the clip maker’s lane 4, piece 1)', () => {
  const SOUND_PATH = '/media/talk recording.mp3'
  const SONG_PATH = '/music/our song.mp3'
  const recordOf = (card: BestClipCard): CardClipRecord | undefined => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)
  const soundTalk = (path: string): MediaAsset => ({ ...talkAsset(path), id: 'asset-sound', name: 'talk recording.mp3', kind: 'audio', width: null, height: null, hasVideo: false })
  const songOf = (path: string): MediaAsset => ({ ...talkAsset(path), id: 'asset-song', name: 'our song.mp3', kind: 'audio', durationFrames: 20 * FPS, width: null, height: null, hasVideo: false })

  async function clippedWithSong(path: string) {
    bridge.probe = (async (paths: string[]) => {
      probed.push(paths)
      return { assets: paths.map((p) => (p === SONG_PATH ? songOf(p) : p === SOUND_PATH ? soundTalk(p) : talkAsset(p))), failed: [] }
    }) as never
    pickAnswer = [path]
    await chosenWithWords()
    await state().analyseBestClips()
    const card = state().bestClips.last!.result.cards[1]
    editor.setState({ bestClipsMusic: { song: { path: SONG_PATH, name: 'our song.mp3', durationMs: 20_000 }, known: null } })
    await state().clipItFromCard(card)
    await until('the music step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(card)!, 'music')!.state))
    return recordOf(card)!
  }

  it('a card of your own SOUND file (a talk saved as a sound file) into a new project: the song is laid, and the talk’s track is speech, so the song steps back under it', async () => {
    const record = await clippedWithSong(SOUND_PATH)
    // MUTATION (the card's clip counted as the project's own music): 'skipped: this project has music of its own'.
    expect(stepOf(record, 'music')).toMatchObject({ state: 'done', text: STEP_TEXT.musicLaid })
    const p = state().project
    const card = p.clips.find((c) => c.id === record.clipId)!
    const talkTrack = p.tracks.find((t) => t.id === card.trackId)!
    expect(talkTrack.kind).toBe('audio')
    // MUTATION (the talk's track not marked as speech): its role is 'other', and nothing ducks under it.
    expect(audioRole(talkTrack)).toBe('dialogue')
    const ours = musicClips(p)
    expect(ours.length).toBeGreaterThan(0)
    expect(ours.every((c) => c.trackId !== card.trackId)).toBe(true)
    expect(audioRole(p.tracks.find((t) => t.id === ours[0].trackId)!)).toBe('music')
    // One undo takes the song, its lane and the speech mark back together; the card's clip stays.
    state().undo()
    expect(musicClips(state().project)).toEqual([])
    expect(state().project.tracks.find((t) => t.id === card.trackId)?.dialogue).toBeUndefined()
    expect(state().project.clips.some((c) => c.id === record.clipId)).toBe(true)
  })

  it('a card of your own VIDEO into a new project: the song is laid under it (a video’s own sound is speech already)', async () => {
    const record = await clippedWithSong(TALK_PATH)
    expect(stepOf(record, 'music')).toMatchObject({ state: 'done', text: STEP_TEXT.musicLaid })
    const p = state().project
    const card = p.clips.find((c) => c.id === record.clipId)!
    expect(p.tracks.find((t) => t.id === card.trackId)?.kind).toBe('video')
    expect(musicClips(p).length).toBeGreaterThan(0)
  })
})

describe('Transitions between cards of your own video (the clip maker’s lane 4, piece 2)', () => {
  const recordOf = (card: BestClipCard): CardClipRecord => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)!
  const ended = (card: BestClipCard): boolean => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(card), 'transitions')?.state ?? '')

  async function twoCards(on: boolean): Promise<{ first: CardClipRecord; second: CardClipRecord }> {
    await chosenWithWords()
    await state().analyseBestClips()
    const cards = state().bestClips.last!.result.cards
    state().setBestClipsTransitions(on)
    await state().clipItFromCard(cards[0])
    await until('the first card’s transitions step to end', () => ended(cards[0]))
    await state().clipItFromCard(cards[1])
    await until('the second card’s transitions step to end', () => ended(cards[1]))
    return { first: recordOf(cards[0]), second: recordOf(cards[1]) }
  }

  it('On: the second card’s clip blends into the first’s — the first plays a third of a second longer, nothing moves, nothing gets longer, one undo step', async () => {
    const { first, second } = await twoCards(true)
    expect(first.transitionsChoice).toBe(true)
    expect(stepOf(first, 'transitions')).toMatchObject({ state: 'skipped', text: STEP_TEXT.transitionsFirst })
    expect(stepOf(second, 'transitions')).toMatchObject({ state: 'done', text: STEP_TEXT.transitionsJoined })
    const p = state().project
    const a = p.clips.find((c) => c.id === first.clipId)!
    const b = p.clips.find((c) => c.id === second.clipId)!
    expect(b.transitionIn).toEqual({ id: 'dissolve', durationFrames: 10 })
    // One undo step of its own: one undo takes the blend away and nothing else — the first clip back to its words'
    // length, the second still placed where it was.
    const end = projectDuration(p)
    state().undo()
    const back = state().project
    const a0 = back.clips.find((c) => c.id === first.clipId)!
    const b0 = back.clips.find((c) => c.id === second.clipId)!
    expect(b0).toBeDefined()
    expect(b0.transitionIn).toBeUndefined()
    expect(a.duration - a0.duration).toBe(10)
    expect(b0.start).toBe(b.start)
    expect(a0.start + a0.duration).toBe(b.start)
    expect(projectDuration(back)).toBe(end)
  })

  it('Off (as it starts): each card says so, and the join stays a cut', async () => {
    expect(state().bestClipsTransitions).toBe(false)
    const { first, second } = await twoCards(false)
    for (const r of [first, second]) expect(stepOf(r, 'transitions')).toMatchObject({ state: 'skipped', text: STEP_TEXT.transitionsOff })
    expect(state().project.clips.some((c) => c.transitionIn)).toBe(false)
  })

  it('the choice is session state: no undo step, not dirty, never in the project, and New Project and Open leave it as it is', async () => {
    const depth = state().past.length
    const dirty = state().dirty
    const project = state().project
    state().setBestClipsTransitions(true)
    expect(state().bestClipsTransitions).toBe(true)
    expect(state().past.length).toBe(depth)
    expect(state().dirty).toBe(dirty)
    expect(state().project).toBe(project)
    expect(JSON.stringify(state().project)).not.toContain('bestClipsTransitions')
    state().newProject()
    expect(state().bestClipsTransitions).toBe(true)
    state().loadProject(empty16x9(), '/projects/b.forge', [])
    expect(state().bestClipsTransitions).toBe(true)
  })
})

describe('Sync: the song slid so its beat falls on the blends (the clip maker’s lane 4, piece 3)', () => {
  const SONG_PATH = '/music/our song.mp3'
  const SONG = { path: SONG_PATH, name: 'our song.mp3', durationMs: 20_000 }
  const SONG_B_PATH = '/music/another song.mp3'
  const SONG_B = { path: SONG_B_PATH, name: 'another song.mp3', durationMs: 20_000 }
  const recordOf = (card: BestClipCard): CardClipRecord => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)!
  const ended = (card: BestClipCard, step: 'music' | 'transitions' | 'graphics' = 'transitions'): boolean => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(card), step)?.state ?? '')
  const songOf = (path: string): MediaAsset => ({ ...talkAsset(path), id: 'asset-song', name: 'our song.mp3', kind: 'audio', durationFrames: 20 * FPS, width: null, height: null, hasVideo: false })
  let beatsAsked: { path: string; range: unknown }[] = []
  let probeHeld: (() => void) | null = null
  let holdProbe = false

  /** The talk chosen with its words, the song and Transitions On, the cards shown; the bridge's beats (a steady 120 BPM) recorded. */
  async function ready(music: boolean): Promise<BestClipCard[]> {
    beatsAsked = []
    holdProbe = false
    probeHeld = null
    const fake = bridge.analyseBeats as unknown as (path: string, range?: { startMs?: number; endMs?: number }) => Promise<unknown>
    bridge.analyseBeats = (async (path: string, range?: { startMs?: number; endMs?: number }) => {
      beatsAsked.push({ path, range })
      return fake(path, range)
    }) as never
    bridge.probe = (async (paths: string[]) => {
      probed.push(paths)
      if (holdProbe && paths.includes(SONG_PATH)) await new Promise<void>((resolve) => (probeHeld = resolve))
      return { assets: paths.map((p) => (p === SONG_PATH ? songOf(p) : p === SONG_B_PATH ? { ...songOf(p), id: 'asset-song-b', name: 'another song.mp3' } : talkAsset(p))), failed: [] }
    }) as never
    await chosenWithWords()
    await state().analyseBestClips()
    state().setBestClipsTransitions(true)
    if (music) editor.setState({ bestClipsMusic: { song: SONG, known: SONG } })
    return state().bestClips.last!.result.cards
  }

  async function clip(card: BestClipCard): Promise<CardClipRecord> {
    await state().clipItFromCard(card)
    await until('the card’s last step to end', () => ended(card), 6000)
    return recordOf(card)
  }

  /** Where in the song (ms) the music playing at timeline frame `j` is. */
  function songMsAt(p: Project, j: number): number {
    const playing = [...musicClips(p)].reverse().find((c) => c.start <= j && j < c.start + c.duration)!
    return ((playing.inPoint + j - playing.start) * 1000) / FPS
  }

  it('the second card’s blend: the beats asked once for the whole song, the song slid by under a bar so a DOWNBEAT lands on the blend’s middle, in the one update that lays it again', async () => {
    const cards = await ready(true)
    const first = await clip(cards[0])
    // The first card has no blend: nothing to fit, so no beats are asked and its line is the plain one.
    expect(stepOf(first, 'music')).toMatchObject({ state: 'done', text: STEP_TEXT.musicLaid })
    expect(beatsAsked).toEqual([])
    expect(musicClips(state().project)[0].inPoint).toBe(0)
    const second = await clip(cards[1])
    expect(stepOf(second, 'transitions')).toMatchObject({ state: 'done', text: STEP_TEXT.transitionsJoined })
    // MUTATION (this card's own blend not foreseen at the music step, which runs before it): no beats asked, the plain line.
    expect(beatsAsked).toEqual([{ path: SONG_PATH, range: { startMs: 0, endMs: 20_000 } }])
    expect(stepOf(second, 'music')).toMatchObject({ state: 'done', text: `${STEP_TEXT.musicBeatAgain} ${STEP_TEXT.musicBeatExact}` })
    const p = state().project
    const b = p.clips.find((c) => c.id === second.clipId)!
    const middle = b.start + Math.floor(b.transitionIn!.durationFrames / 2)
    const slide = musicClips(p)[0].inPoint
    expect(slide).toBeGreaterThan(0)
    expect(slide).toBeLessThanOrEqual(60) // one bar at 120 BPM, 30 fps
    // The bridge's downbeats are every 2 s of the song: the blend's middle is on one (worked out from the clips laid, not the fit).
    expect(songMsAt(p, middle) % 2000).toBe(0)
    // The slide and the song laid again are one undo step: the blend's undo first, then the music's, back to the first card's song from its start.
    state().undo()
    expect(musicClips(state().project)[0].inPoint).toBe(slide)
    state().undo()
    expect(musicClips(state().project)[0].inPoint).toBe(0)
    expect(Math.max(...musicClips(state().project).map((c) => c.start + c.duration))).toBe(state().project.clips.find((c) => c.id === first.clipId)!.start + state().project.clips.find((c) => c.id === first.clipId)!.duration)
  })

  it('a third card fits again over every blend, and the beats are not asked again (kept for the session)', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    await clip(cards[1])
    const third = await clip(cards[2])
    expect(stepOf(third, 'transitions')?.text).toBe(STEP_TEXT.transitionsJoined)
    // MUTATION (no keeping of the beats read): asked twice.
    expect(beatsAsked).toHaveLength(1)
    expect(stepOf(third, 'music')?.text.startsWith(STEP_TEXT.musicBeatAgain)).toBe(true)
    const p = state().project
    const joins = laneJoins(p, Object.values(state().bestClipsClipped).map((r) => r.clipId!))
    expect(joins).toHaveLength(2)
    // No slide within a bar (60 frames at 120 BPM) puts the two blends nearer the beat (every 500 ms) than the one
    // laid: each slide laid as the step lays it, and read off its clips.
    const off = (ms: number): number => Math.abs(ms - Math.round(ms / 500) * 500)
    const total = (q: Project): number => joins.reduce((sum, j) => sum + off(songMsAt(q, j)), 0)
    const asset = p.assets.find((a) => a.id === musicClips(p)[0].assetId)!
    const placed = Object.values(state().bestClipsClipped).map((r) => r.clipId!)
    for (let slide = 0; slide <= 60; slide++) {
      const other = layMusic(p, { asset, placed, slide }).project
      expect(total(p), `slide ${slide}`).toBeLessThanOrEqual(total(other) + 1000 / FPS)
    }
    // And the line says how far the farthest blend is.
    const worst = Math.max(...joins.map((j) => off(songMsAt(p, j))))
    expect(stepOf(third, 'music')?.text).toBe(`${STEP_TEXT.musicBeatAgain} ${STEP_TEXT.musicBeatFarthest} ${(worst / 1000).toFixed(2)} ${STEP_TEXT.musicBeatFrom}`)
  })

  it('no AI helper that can read beats: the song laid exactly as without the sync, said plainly, and nothing asked', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    state().setHelperStatus(harness.harnessHelper.set('absent'))
    const second = await clip(cards[1])
    expect(beatsAsked).toEqual([])
    expect(stepOf(second, 'music')).toMatchObject({ state: 'done', text: `${STEP_TEXT.musicAgain} ${STEP_TEXT.musicBeatNoHelper}` })
    expect(musicClips(state().project)[0].inPoint).toBe(0)
    expect(stepOf(second, 'transitions')?.text).toBe(STEP_TEXT.transitionsJoined)
  })

  it('a helper whose beat reading is broken here (its self-test failed, as on a Windows without the C++ runtime): not asked, said as wanting the helper', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    state().setHelperStatus(harness.harnessHelper.set('ready-short'))
    const second = await clip(cards[1])
    // MUTATION (helperCan not asked): the bridge answers anyway, and the song is slid.
    expect(beatsAsked).toEqual([])
    expect(stepOf(second, 'music')?.text).toBe(`${STEP_TEXT.musicAgain} ${STEP_TEXT.musicBeatNoHelper}`)
  })

  it('the helper failing to read the beats: laid without the sync, said in fixed words (never the error’s, which could name a path); the failure is not kept, so the next card asks again', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    const working = bridge.analyseBeats
    bridge.analyseBeats = (async () => {
      throw new Error('could not open /Users/someone/secret/our song.mp3')
    }) as never
    const second = await clip(cards[1])
    expect(stepOf(second, 'music')).toMatchObject({ state: 'done', text: `${STEP_TEXT.musicAgain} ${STEP_TEXT.musicBeatUnread}` })
    expect(stepOf(second, 'music')?.text).not.toContain('secret')
    expect(musicClips(state().project)[0].inPoint).toBe(0)
    // MUTATION (a failure kept as a reading with no beats): the third card asks nothing and says the beats could not be read.
    bridge.analyseBeats = working
    const third = await clip(cards[2])
    expect(beatsAsked).toHaveLength(1)
    expect(stepOf(third, 'music')?.text.startsWith(STEP_TEXT.musicBeatAgain)).toBe(true)
  })

  it('a bridge that throws at once (not a rejected promise): said as unread, and the claim on the helper is let go, so later cards’ graphics still run', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    bridge.analyseBeats = (() => {
      throw new Error('no such method')
    }) as never
    const second = await clip(cards[1])
    expect(stepOf(second, 'music')?.text).toBe(`${STEP_TEXT.musicAgain} ${STEP_TEXT.musicBeatUnread}`)
    // MUTATION (the call made outside the promise chain): the claim is never released and the third card's graphics wait forever.
    await clip(cards[2])
    expect(['done', 'skipped', 'failed']).toContain(stepOf(recordOf(cards[2]), 'graphics')?.state)
  })

  it('another song chosen between cards starts from ITS OWN start when the next card has no fit (the old song’s slide is not carried over)', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    await clip(cards[1])
    const slide = musicClips(state().project)[0].inPoint
    expect(slide).toBeGreaterThan(0)
    // Song B chosen, and the third card with Transitions Off: nothing to fit, so no beats asked.
    editor.setState({ bestClipsMusic: { song: SONG_B, known: SONG_B } })
    state().setBestClipsTransitions(false)
    const third = await clip(cards[2])
    expect(stepOf(third, 'music')).toMatchObject({ state: 'done', text: STEP_TEXT.musicAgain })
    const laid = musicClips(state().project)
    expect(laid.length).toBeGreaterThan(0)
    expect(laid.every((c) => c.assetId === 'asset-song-b')).toBe(true)
    // MUTATION (the first music clip's in point kept whatever its song): B starts at A's fitted frame.
    expect(laid[0].inPoint).toBe(0)
  })

  it('another song chosen between cards: its own beats are asked for when the next card fits', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    await clip(cards[1])
    editor.setState({ bestClipsMusic: { song: SONG_B, known: SONG_B } })
    const third = await clip(cards[2])
    expect(beatsAsked.map((a) => a.path)).toEqual([SONG_PATH, SONG_B_PATH])
    expect(stepOf(third, 'music')?.text.startsWith(STEP_TEXT.musicBeatAgain)).toBe(true)
    expect(musicClips(state().project).every((c) => c.assetId === 'asset-song-b')).toBe(true)
  })

  it('the blends gone while the beats were read: the plain line, not “could not be read” (the beats were read)', async () => {
    const cards = await ready(true)
    const first = await clip(cards[0])
    let answer: (() => void) | null = null
    const fake = bridge.analyseBeats as unknown as (path: string, range?: unknown) => Promise<unknown>
    bridge.analyseBeats = (async (path: string, range?: unknown) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return fake(path, range)
    }) as never
    await state().clipItFromCard(cards[1])
    await until('the beats being asked', () => answer !== null, 6000)
    // The first card's clip removed: the second card has no clip before it, so there is no blend to fit.
    state().removeClip(first.clipId!)
    answer!()
    await until('the second card to end', () => ended(cards[1]), 6000)
    const line = stepOf(recordOf(cards[1]), 'music')?.text ?? ''
    // MUTATION (a fit of nothing said as a miss): the line ends with the unread sentence.
    expect([STEP_TEXT.musicAgain, STEP_TEXT.musicLaid]).toContain(line)
  })

  it('beats that take longer than BEATS_WAIT_MS: the song laid without them, said; the claim held until the helper answers, holding later graphics back; the late answer kept', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      let answer: (() => void) | null = null
      const fake = bridge.analyseBeats as unknown as (path: string, range?: unknown) => Promise<unknown>
      bridge.analyseBeats = (async (path: string, range?: unknown) => {
        await new Promise<void>((resolve) => (answer = resolve))
        return fake(path, range)
      }) as never
      await state().clipItFromCard(cards[1])
      await until('the beats being asked', () => answer !== null, 6000)
      // While they are read the card says so. MUTATION (no running mark): 'waits for the one before.'
      expect(stepOf(recordOf(cards[1]), 'music')).toMatchObject({ state: 'running', text: STEP_TEXT.musicBeatReading })
      await vi.advanceTimersByTimeAsync(store.BEATS_WAIT_MS)
      // (a) MUTATION (no race with the wait): the second card never ends.
      await until('the second card to end', () => ended(cards[1]), 6000)
      const second = recordOf(cards[1])
      expect(stepOf(second, 'music')).toMatchObject({ state: 'done', text: `${STEP_TEXT.musicAgain} ${STEP_TEXT.musicBeatUnread}` })
      expect(musicClips(state().project)[0].inPoint).toBe(0)
      expect(stepOf(second, 'transitions')).toMatchObject({ state: 'done', text: STEP_TEXT.transitionsJoined })
      // (b) The helper has not answered: a third card's graphics wait. MUTATION (the claim let go at the wait's end): they run.
      await state().clipItFromCard(cards[2])
      await until('the third card’s follow to end', () => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(cards[2]), 'reframe')?.state ?? ''), 6000)
      await new Promise((r) => setTimeout(r, 60))
      expect(stepOf(recordOf(cards[2]), 'graphics')?.state).toBe('waiting')
      answer!()
      await until('the third card to end', () => ended(cards[2]), 6000)
      expect(['done', 'skipped', 'failed']).toContain(stepOf(recordOf(cards[2]), 'graphics')?.state)
      // (c) The late answer was kept: the third card fitted with it and asked nothing.
      expect(beatsAsked).toHaveLength(1)
      expect(stepOf(recordOf(cards[2]), 'music')?.text.startsWith(STEP_TEXT.musicBeatAgain)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Transitions Off: no blend, so no beats asked, and the line is the plain one', async () => {
    const cards = await ready(true)
    state().setBestClipsTransitions(false)
    await clip(cards[0])
    const second = await clip(cards[1])
    expect(beatsAsked).toEqual([])
    expect(stepOf(second, 'music')).toMatchObject({ state: 'done', text: STEP_TEXT.musicAgain })
  })

  it('a join left a cut (a card pressed with Transitions Off) is not fitted, and the line claims nothing about cuts: it speaks of blends only', async () => {
    const cards = await ready(true)
    state().setBestClipsTransitions(false)
    await clip(cards[0])
    const second = await clip(cards[1])
    expect(stepOf(second, 'transitions')).toMatchObject({ state: 'skipped', text: STEP_TEXT.transitionsOff })
    state().setBestClipsTransitions(true)
    const third = await clip(cards[2])
    expect(stepOf(third, 'transitions')).toMatchObject({ state: 'done', text: STEP_TEXT.transitionsJoined })
    // One blend (2 into 3) was fitted; the join of 1 and 2 is a hard cut nobody fitted.
    expect(laneJoins(state().project, Object.values(state().bestClipsClipped).map((r) => r.clipId!))).toHaveLength(1)
    const line = stepOf(third, 'music')?.text ?? ''
    expect(line.startsWith(STEP_TEXT.musicBeatAgain)).toBe(true)
    // MUTATION (the line back to "…falls on your cuts: every cut is on a beat."): it would claim the hard cut too.
    expect(line).not.toMatch(/\bcuts?\b/)
    expect(line).toMatch(/\bblends?\b/)
  })

  it('the order (§12.1): the beats are not asked while a graphics run is out, and no card’s graphics start while they are being read', async () => {
    const cards = await ready(false)
    await clip(cards[0])
    // The second card brings the song: its music step reads the file first (held here), then the beats.
    editor.setState({ bestClipsMusic: { song: SONG, known: SONG } })
    holdProbe = true
    await state().clipItFromCard(cards[1])
    await until('the song being read', () => probeHeld !== null, 6000)
    editor.setState({ findingGraphics: 'someone else’s clip' })
    probeHeld!()
    await new Promise((r) => setTimeout(r, 60))
    // MUTATION (beatsMayStart not asked): the beats are asked beside a graphics run.
    expect(beatsAsked).toEqual([])
    // And the card says what it waits for. MUTATION (no wait line): 'waits for the one before.'
    expect(stepOf(recordOf(cards[1]), 'music')).toMatchObject({ state: 'waiting', text: STEP_TEXT.waitingOther })
    // The beats held now, once the graphics run is over: asked; and the third card's graphics wait for them.
    let answer: (() => void) | null = null
    const fake = bridge.analyseBeats as unknown as (path: string, range?: unknown) => Promise<unknown>
    bridge.analyseBeats = (async (path: string, range?: unknown) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return fake(path, range)
    }) as never
    editor.setState({ findingGraphics: null })
    await until('the beats being asked', () => answer !== null, 6000)
    await state().clipItFromCard(cards[2])
    await until('the third card’s follow to end', () => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(cards[2]), 'reframe')?.state ?? ''), 6000)
    await new Promise((r) => setTimeout(r, 60))
    // MUTATION (graphicsMayStart not reading the beats running): the third card's graphics would run now.
    expect(stepOf(recordOf(cards[2]), 'graphics')?.state).toBe('waiting')
    answer!()
    await until('the second card to end', () => ended(cards[1]), 6000)
    await until('the third card to end', () => ended(cards[2]), 6000)
    expect(stepOf(recordOf(cards[1]), 'music')?.text.startsWith(STEP_TEXT.musicBeatAgain) || stepOf(recordOf(cards[1]), 'music')?.text.startsWith(STEP_TEXT.musicBeatLaid)).toBe(true)
    expect(['done', 'skipped', 'failed']).toContain(stepOf(recordOf(cards[2]), 'graphics')?.state)
  })

  /** The second card brings the song and its music step waits on a graphics run (the probe held, then let go under it). */
  async function waitingOnGraphics(cards: BestClipCard[]): Promise<void> {
    await clip(cards[0])
    editor.setState({ bestClipsMusic: { song: SONG, known: SONG } })
    holdProbe = true
    await state().clipItFromCard(cards[1])
    await until('the song being read', () => probeHeld !== null, 6000)
    editor.setState({ findingGraphics: 'someone else’s clip' })
    probeHeld!()
    await until('the music step waiting', () => stepOf(recordOf(cards[1]), 'music')?.text === STEP_TEXT.waitingOther, 6000)
  }

  it('New Project while the music step waits on a graphics run: the helper is asked nothing, the new project untouched', async () => {
    const cards = await ready(false)
    await waitingOnGraphics(cards)
    state().newProject()
    const fresh = state().project
    editor.setState({ findingGraphics: null })
    await until('the second card to end', () => ended(cards[1], 'music'), 6000)
    // MUTATION (the wait not stopping for a chain whose clip is gone): the whole song's beats asked for nothing.
    expect(beatsAsked).toEqual([])
    expect(stepOf(recordOf(cards[1]), 'music')?.text).toBe(STEP_TEXT.clipGone)
    expect(state().project).toBe(fresh)
  })

  it('New Project while the beats are read: their answer writes nothing into the new project', async () => {
    const cards = await ready(true)
    await clip(cards[0])
    let answer: (() => void) | null = null
    const fake = bridge.analyseBeats as unknown as (path: string, range?: unknown) => Promise<unknown>
    bridge.analyseBeats = (async (path: string, range?: unknown) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return fake(path, range)
    }) as never
    await state().clipItFromCard(cards[1])
    await until('the beats being asked', () => answer !== null, 6000)
    state().newProject()
    const fresh = state().project
    answer!()
    await until('the second card’s music to end', () => ended(cards[1], 'music'), 6000)
    expect(state().project).toBe(fresh)
    expect(musicClips(state().project)).toEqual([])
    // Two routes reach this, both held here: the music step's re-check after the beats, and, without it, layMusic's
    // 'nothing' for a project with no card clips (which reads as the same line). Removing the re-check alone passes.
    expect(stepOf(recordOf(cards[1]), 'music')?.text).toBe(STEP_TEXT.clipGone)
  })

  it('the helper gone while the music step waited for a graphics run: said as wanting the helper, nothing asked', async () => {
    const cards = await ready(false)
    // Transitions On, the song chosen at the second card's press (waitingOnGraphics), and a blend foreseen.
    await waitingOnGraphics(cards)
    state().setHelperStatus(harness.harnessHelper.set('absent'))
    editor.setState({ findingGraphics: null })
    await until('the second card’s music to end', () => ended(cards[1], 'music'), 6000)
    expect(beatsAsked).toEqual([])
    // MUTATION (helperCan read only before the wait): the call is made and fails, said as unread.
    // (The song is laid first by this card, so the head is the first-time line.)
    expect(stepOf(recordOf(cards[1]), 'music')?.text).toBe(`${STEP_TEXT.musicLaid} ${STEP_TEXT.musicBeatNoHelper}`)
  })
})
