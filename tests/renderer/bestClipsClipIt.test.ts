import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '@shared/types'
import type { IngestRequest } from '@shared/ingest/args'
import type { LinkClip } from '@shared/ingest/linkClip'
import { runFromRows } from '@shared/ingest/wordRun'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { BestClipCard } from '@shared/bestclips/run'
import { clipSegments } from '@shared/bestclips/windows'
import { NOT_SAVED_NOTE, shapeLine, START_NEW_WAITS, STEP_TEXT, stepOf, type CardClipRecord } from '@shared/bestclips/cardClip'

/** The moments' and graphics' bakes, as recorders: there is no WebGL or canvas here, and what is under test is the order. */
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
 * Clip it from a Best clips card through the store (docs/CLIPS.md §7.5 steps
 * 0 to 5), with the HARNESS BRIDGE as window.forge — its twelve-row talk, its
 * director status (no model, so the signals pick), its stubbed reframe job,
 * broadcast through onJobsChanged as main's is — and a download that lands
 * when the test collects it. Every word is the harness's made-up talk.
 *
 *   - step 0: a 16:9 edit is asked about, and no answer re-crops it (the
 *     plan's mutation: setAspect called directly);
 *   - the run is the card's window, word for word;
 *   - Start a new project saves first, and a closed Save dialog drops nothing;
 *   - steps 3-5 after the clip lands, each its own undo step, graphics only
 *     once the reframe job has ended (§12.1);
 *   - M0's Clip it from picked rows is as it was: no question, no step.
 */

const FPS = 30
type Bridge = Record<string, (...args: never[]) => unknown> & {
  onJobsChanged: (cb: (jobs: Job[]) => void) => () => void
  analyseSubjects: (...args: never[]) => Promise<Job>
}
type Editor = (typeof import('../../src/renderer/src/store'))['useEditor']

let editor: Editor
let bridge: Bridge
let listening: (() => void) | null = null
let talkUrl: string
let started: { request: IngestRequest; clip: LinkClip | null; id: string }[] = []
let saves: Project[] = []
let saveAnswer: string | null = null
let analyses = 0
let completes = 0
/** Downloads that land as a portrait file (nothing to follow in it). */
let portrait = new Set<string>()
/** How long the face finder's presence takes to answer (an IPC round trip to the helper in the app). */
let faceModelMs = 0
let faceModelAsked = 0
/** How long a Save takes to answer (the dialog up), and whether the next download refuses to queue. */
let saveMs = 0
let ingestRefuses = false
let harness: typeof import('../../src/renderer/src/harness/bridge')

const state = () => editor.getState()

/** A project open, as loadProject leaves it, at `path` (null: never saved). */
function open(project: Project, path: string | null): void {
  if (path !== null) state().loadProject(project, path, [])
  else {
    state().loadProject(project, '/projects/unsaved.forge', [])
    editor.setState({ projectPath: null })
  }
}

async function until(what: string, ok: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 2))
  }
}

const video = (id: string, path: string, ms: number): MediaAsset => ({
  id, path, name: id, kind: 'video', durationFrames: Math.round((ms / 1000) * FPS), width: 1920, height: 1080, fps: FPS, hasVideo: true, hasAudio: true, size: 1
})

const clipOf = (id: string, start: number, crop: Clip['crop']): Clip => ({
  id, assetId: 'edit', trackId: 'v1', start, duration: 300, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, crop
})

/** A 16:9 edit: two clips of one landscape file, each with a crop of its own; captions off. */
function edit16x9(): Project {
  const base = emptyProject()
  return {
    ...base,
    settings: { ...base.settings, width: 1920, height: 1080, fps: FPS },
    captions: { ...base.captions, enabled: false },
    assets: [video('edit', '/media/edit.mp4', 30_000)],
    clips: [clipOf('e1', 0, { x: 12, y: 0, width: 1800, height: 1012 }), clipOf('e2', 300, { x: 40, y: 8, width: 1700, height: 956 })]
  }
}

/** An empty 16:9 project with captions off. */
function empty16x9(): Project {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, fps: FPS }, captions: { ...base.captions, enabled: false } }
}

beforeEach(async () => {
  listening = null
  started = []
  saves = []
  saveAnswer = null
  analyses = 0
  completes = 0
  portrait = new Set()
  faceModelMs = 0
  faceModelAsked = 0
  saveMs = 0
  ingestRefuses = false
  vi.resetModules()
  vi.stubGlobal('window', {})
  const mod = await import('../../src/renderer/src/harness/bridge')
  mod.installHarnessBridge()
  harness = mod
  talkUrl = mod.HARNESS_LINKS.talk
  mod.harnessReframe.stageMs = 15
  mod.harnessReframe.modelPresent = true
  bridge = (window as unknown as { forge: Bridge }).forge
  const analyse = bridge.analyseSubjects
  const faceModel = bridge.faceModel
  Object.assign(bridge, {
    faceModel: async (...args: never[]) => {
      faceModelAsked++
      if (faceModelMs > 0) await new Promise((r) => setTimeout(r, faceModelMs))
      return faceModel(...args)
    },
    // The download: recorded, queued, and landed when the test collects it.
    startIngest: async (request: IngestRequest, clip?: LinkClip | null) => {
      if (ingestRefuses) throw new Error('yt-dlp is missing')
      const id = `dl-${started.length + 1}`
      started.push({ request, clip: clip ?? null, id })
      return { id, presetId: 'ingest', status: 'queued' }
    },
    collectIngest: async (jobId: string) => {
      const job = started.find((s) => s.id === jobId)!
      const range = job.request.range!
      return {
        path: `/downloads/${jobId}.mp4`,
        asset: {
          ...video(`asset-${jobId}`, `/downloads/${jobId}.mp4`, range.endMs - range.startMs),
          ...(portrait.has(jobId) ? { width: 1080, height: 1920 } : {})
        },
        cached: false,
        approximateRange: false,
        requestedRange: range,
        stems: null,
        link: job.clip
      }
    },
    saveProject: async (project: Project) => {
      saves.push(project)
      if (saveMs > 0) await new Promise((r) => setTimeout(r, saveMs))
      return saveAnswer
    },
    rememberRecent: () => undefined,
    clearAutosave: async () => undefined,
    analyseSubjects: async (...args: never[]) => {
      analyses++
      return analyse(...args)
    },
    directorComplete: async () => {
      completes++
      throw new Error('no model here')
    }
  })
  editor = (await import('../../src/renderer/src/store')).useEditor
  listening = bridge.onJobsChanged((jobs) => state().setJobs(jobs))
})

afterEach(() => {
  listening?.()
  vi.unstubAllGlobals()
})

/** Get transcript on the harness talk, Analyse at 1 min: the three cards. */
async function cards(): Promise<BestClipCard[]> {
  state().setIngest({ url: talkUrl })
  await state().getTranscript()
  await state().analyseBestClips()
  const shown = state().bestClips.last?.result.cards ?? []
  expect(shown).toHaveLength(3)
  return shown
}

const recordOf = (card: BestClipCard): CardClipRecord | undefined => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)

describe('step 0 — where the clip goes', () => {
  it('into a 16:9 edit, ASKS, and neither asking nor "Add it to this project" changes the aspect or any existing clip’s crop', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    const before = state().project
    const crops = before.clips.map((c) => ({ id: c.id, crop: { ...c.crop! } }))
    const depth = state().past.length
    const playhead = state().playhead

    await state().clipItFromCard(shown[0])
    // Asked, nothing sent, nothing changed: not the project, not the history, not the playhead.
    expect(state().bestClipsQuestion?.card.windowId).toBe(shown[0].windowId)
    expect(started).toHaveLength(0)
    expect(state().project).toBe(before)
    expect(state().past.length).toBe(depth)
    expect(state().playhead).toBe(playhead)
    for (const { id, crop } of crops) expect(state().project.clips.find((c) => c.id === id)?.crop, id).toEqual(crop)
    expect(state().project.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(state().aspect).toBe('16:9')

    await state().answerBestClipsQuestion('add')
    expect(state().bestClipsQuestion).toBeNull()
    expect(started).toHaveLength(1)
    for (const { id, crop } of crops) expect(state().project.clips.find((c) => c.id === id)?.crop, id).toEqual(crop)
    expect(state().project.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(state().aspect).toBe('16:9')
    // The project's shape is said on the card, and on a landscape canvas nothing will be followed.
    expect(stepOf(recordOf(shown[0])!, 'shape')?.text).toBe(STEP_TEXT.shapeKept)
    expect(recordOf(shown[0])?.reframe).toBe(false)
  })

  it('"Not now" closes the question and sends nothing', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    await state().clipItFromCard(shown[1])
    await state().answerBestClipsQuestion(null)
    expect(state().bestClipsQuestion).toBeNull()
    expect(started).toHaveLength(0)
    expect(state().bestClipsClipped).toEqual({})
  })

  it('a question left open when the link’s words are replaced is closed by the next Analyse, and a card’s Clip it on the new cards asks afresh', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    await state().clipItFromCard(shown[0])
    expect(state().bestClipsQuestion?.card.windowId).toBe(shown[0].windowId)
    // The link's words replaced (Get transcript read again: a new transcript), the question NOT answered.
    await state().getTranscript()
    const words = state().urlSource!.transcript!
    expect(state().bestClipsQuestion?.transcript).not.toBe(words)
    await state().analyseBestClips()
    const fresh = state().bestClips.last!.result.cards
    expect(fresh.length).toBeGreaterThan(0)
    // MUTATION (Analyse's new result leaves the question): the old one survives here.
    expect(state().bestClipsQuestion).toBeNull()
    await state().clipItFromCard(fresh[0])
    expect(state().bestClipsQuestion).toMatchObject({ card: { windowId: fresh[0].windowId }, transcript: words })
    await state().answerBestClipsQuestion('add')
    expect(started).toHaveLength(1)
  })

  it('Clip it is not held by a question asked over words no longer on screen: that question is closed and the card goes', async () => {
    const shown = await cards()
    const words = state().urlSource!.transcript!
    // A question over other words, on this very card's stretch (the stale one a change of words leaves).
    const stale = { ...words, words: [...words.words] }
    editor.setState({ bestClipsQuestion: { key: `${state().urlSource!.linkKey}|${shown[0].startMs}-${shown[0].endMs}`, card: shown[0], linkKey: state().urlSource!.linkKey, transcript: stale } })
    const notes: string[] = []
    const notify = state().notify
    editor.setState({ notify: (text: string, ...rest: never[]) => { notes.push(text); return (notify as (...a: unknown[]) => unknown)(text, ...rest) } } as never)
    await state().clipItFromCard(shown[0])
    // MUTATION (clipItFromCard's check back to bestClipsQuestion !== null): QUESTION_OPEN_NOTE and nothing sent.
    expect(notes).not.toContain('Answer the question on the card first.')
    expect(state().bestClipsQuestion).toBeNull()
    expect(started).toHaveLength(1)
  })

  it('a LINK’s card waits while a download is being asked for: neither Clip it nor Add starts one or leaves a record', async () => {
    const shown = await cards()
    editor.setState((s) => ({ ingest: { ...s.ingest, busy: true } }))
    // MUTATION (clipItFromCard's busy guard removed): a second download starts and a record is kept.
    await state().clipItFromCard(shown[0])
    expect(started).toHaveLength(0)
    expect(state().bestClipsClipped).toEqual({})
    // The question asked while free, answered while busy: Add waits too.
    editor.setState((s) => ({ ingest: { ...s.ingest, busy: false } }))
    open(edit16x9(), '/projects/edit.forge')
    await state().clipItFromCard(shown[1])
    expect(state().bestClipsQuestion).not.toBeNull()
    editor.setState((s) => ({ ingest: { ...s.ingest, busy: true } }))
    // MUTATION (answerBestClipsQuestion's busy guard removed): Add sends the card.
    await state().answerBestClipsQuestion('add')
    expect(started).toHaveLength(0)
    expect(state().bestClipsClipped).toEqual({})
    expect(state().bestClipsQuestion).not.toBeNull()
  })

  it('on an empty timeline, sets this project to 9:16 and sends exactly the card’s window as the run, exact', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    const card = shown[1]
    await state().clipItFromCard(card)
    expect(state().bestClipsQuestion).toBeNull()
    expect(state().project.settings).toMatchObject({ width: 1080, height: 1920 })
    expect(state().aspect).toBe('9:16')
    expect(started).toHaveLength(1)

    const t = state().urlSource!.transcript!
    const w = state().bestClips.last!.result.candidates.windows.find((x) => x.id === card.windowId)!
    const segs = clipSegments(t)
    const from = started[0].clip!.transcriptFrom
    // The run's first word is the window's first segment's first word; its last, the last segment's last.
    expect(t.words[from.run.from].index).toBe(segs.find((s) => s.id === w.segFrom)!.wordStart)
    expect(t.words[from.run.to].index).toBe(segs.find((s) => s.id === w.segTo)!.wordEnd)
    expect(from.words).toEqual({ count: t.words.length, first: t.words[from.run.from].text, last: t.words[from.run.to].text })
    expect(started[0].request.exact).toBe(true)
    expect(started[0].request.range).toEqual({ startMs: card.startMs, endMs: card.endMs })
    expect(stepOf(recordOf(card)!, 'shape')?.text).toBe(shapeLine('set', '9:16'))
  })

  it('a card clipped is not sent twice; a second card while the first still downloads joins it when the project is the size chosen, and ASKS when it is not (separate shorts)', async () => {
    const shown = await cards()
    open(empty16x9(), '/projects/a.forge')
    await state().clipItFromCard(shown[0])
    await state().clipItFromCard(shown[0])
    expect(started).toHaveLength(1)
    expect(state().aspect).toBe('9:16')
    // The project is now the size chosen (9:16) and the first card's clip is on its way into it: the second joins that
    // short unasked (design 5: a project already that shape takes the clip; "Make it vertical" on asked here).
    await state().clipItFromCard(shown[1])
    expect(state().bestClipsQuestion).toBeNull()
    expect(started).toHaveLength(2)
    expect(stepOf(recordOf(shown[1])!, 'shape')?.text).toBe(shapeLine('already', '9:16'))
    // Another size chosen: the timeline is still empty, but two cards' clips are on their way into it — somebody's short.
    state().setBestClipsSize('1:1')
    await state().clipItFromCard(shown[2])
    expect(started).toHaveLength(2)
    expect(state().bestClipsQuestion?.card.windowId).toBe(shown[2].windowId)

    // Start new waits: the first clips would land nowhere once another project is open.
    const project = state().project
    await state().answerBestClipsQuestion('new')
    expect(state().project).toBe(project)
    expect(state().bestClipsQuestion).not.toBeNull()
    expect(started).toHaveLength(2)
    expect(state().notices.map((n) => n.text)).toContain(START_NEW_WAITS)

    // Add joins it to that short, said; the project keeps its 9:16.
    await state().answerBestClipsQuestion('add')
    expect(started.map((s) => s.request.range)).toEqual([
      { startMs: shown[0].startMs, endMs: shown[0].endMs },
      { startMs: shown[1].startMs, endMs: shown[1].endMs },
      { startMs: shown[2].startMs, endMs: shown[2].endMs }
    ])
    expect(stepOf(recordOf(shown[2])!, 'shape')?.text).toBe(STEP_TEXT.shapeKept)
    expect(state().aspect).toBe('9:16')
  })

  it('"Add it to this project" into an edit with captions OFF lands the clip and leaves the project’s captions exactly as they were', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    editor.setState((s) => ({ project: { ...s.project, captions: { ...s.project.captions, enabled: false, placement: 'style' } } }))
    await state().clipItFromCard(shown[0])
    await state().answerBestClipsQuestion('add')
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[0])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'download')?.state).toBe('done')
    expect(stepOf(record(), 'captions')).toMatchObject({ state: 'skipped', text: STEP_TEXT.captionsLeftOff })
    expect(state().project.captions).toMatchObject({ enabled: false, placement: 'style' })
  })

  it('Clip it with the project’s own shape (16:9) chosen into an edit with captions ON never changes their placement', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    editor.setState((s) => ({ project: { ...s.project, captions: { ...s.project.captions, enabled: true, placement: 'style' } } }))
    // The project's own shape chosen: what Make it vertical off was (added as it is, never asking).
    state().setBestClipsSize('16:9')
    await state().clipItFromCard(shown[1])
    expect(state().bestClipsQuestion).toBeNull()
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[1])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsAlready })
    expect(state().project.captions).toMatchObject({ enabled: true, placement: 'style' })
  })

  it('a download asked in one UNTITLED project does not land in the next untitled one (projects told apart by id, not by a null path)', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    await state().clipItFromCard(shown[0])
    expect(started).toHaveLength(1)
    // File > New: another untitled project, path null like the first.
    state().newProject()
    expect(state().projectPath).toBeNull()
    await state().collectIngest(started[0].id)
    expect(state().project.clips).toEqual([])
    expect(stepOf(recordOf(shown[0])!, 'download')).toMatchObject({ state: 'failed', text: STEP_TEXT.otherProject })
  })

  it('the same card clipped, undone, and clipped again: the card offers Clip it again, and the old chain writes nothing into the new record', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    // The first chain's follow still out when the landing is undone and the card pressed again.
    harness.harnessReframe.stageMs = 60
    await state().clipItFromCard(shown[0])
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[0])!
    await until('the reframe to start', () => Object.keys(state().reframe.pending).length > 0)
    const landedId = record().clipId!
    while (state().project.clips.some((c) => c.id === landedId)) state().undo()

    await state().clipItFromCard(shown[0])
    expect(started).toHaveLength(2)
    expect(record()).toMatchObject({ jobId: started[1].id, clipId: null })
    // The old chain ends (its job lands on nothing) and its lines go nowhere: the new record still waits on its download.
    await until('the old reframe job to end', () => Object.keys(state().reframe.pending).length === 0)
    await new Promise((r) => setTimeout(r, 30))
    expect(stepOf(record(), 'download')).toMatchObject({ state: 'running', text: STEP_TEXT.downloading })
    for (const name of ['reframe', 'captions', 'graphics'] as const) expect(stepOf(record(), name), name).toMatchObject({ state: 'waiting', text: STEP_TEXT.waiting })
  })

  it('a download that cannot be queued changes nothing: not the aspect, and no record', async () => {
    const shown = await cards()
    open(empty16x9(), '/projects/a.forge')
    ingestRefuses = true
    await state().clipItFromCard(shown[0])
    expect(state().aspect).toBe('16:9')
    expect(state().project.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(state().bestClipsClipped).toEqual({})
  })
})

describe('"Start a new 9:16 project for this clip" — the work is saved first, never dropped', () => {
  it('with unsaved changes, saves; a closed Save dialog starts nothing and keeps the question', async () => {
    const shown = await cards()
    open(edit16x9(), null)
    state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'e2' ? { ...c, start: 400 } : c)) }))
    expect(state().dirty).toBe(true)
    const work = state().project

    await state().clipItFromCard(shown[0])
    saveAnswer = null
    await state().answerBestClipsQuestion('new')
    expect(saves).toEqual([work])
    expect(state().project).toBe(work)
    expect(state().dirty).toBe(true)
    expect(state().bestClipsQuestion).not.toBeNull()
    expect(started).toHaveLength(0)
    expect(state().notices.map((n) => n.text)).toContain(NOT_SAVED_NOTE)

    saveAnswer = '/projects/work.forge'
    await state().answerBestClipsQuestion('new')
    expect(saves).toEqual([work, work])
    // A new 9:16 project, empty but for what lands; the cards and the link stay (session state).
    expect(state().project).not.toBe(work)
    expect(state().project.clips).toEqual([])
    expect(state().project.settings).toMatchObject({ width: 1080, height: 1920, fps: FPS })
    expect(state().aspect).toBe('9:16')
    expect(state().bestClips.last?.result.cards).toHaveLength(3)
    expect(started).toHaveLength(1)
    expect(stepOf(recordOf(shown[0])!, 'shape')?.text).toBe(shapeLine('new', '9:16'))
  })

  it('a project recovered from autosave (clean, but never saved to a file of its own) is saved first, never dropped', async () => {
    const shown = await cards()
    open(edit16x9(), null)
    expect(state().dirty).toBe(false)
    const work = state().project
    await state().clipItFromCard(shown[0])
    saveAnswer = null
    await state().answerBestClipsQuestion('new')
    expect(saves).toEqual([work])
    expect(state().project).toBe(work)
    expect(started).toHaveLength(0)
    expect(state().notices.map((n) => n.text)).toContain(NOT_SAVED_NOTE)
  })

  it('a second press of Start new while the Save dialog is up does nothing: one save, one new project, one download', async () => {
    const shown = await cards()
    open(edit16x9(), null)
    await state().clipItFromCard(shown[0])
    saveAnswer = '/projects/work.forge'
    saveMs = 30
    const first = state().answerBestClipsQuestion('new')
    const second = state().answerBestClipsQuestion('new')
    await Promise.all([first, second])
    expect(saves).toHaveLength(1)
    expect(started).toHaveLength(1)
  })

  it('work that lands while the Save dialog is up is in the file before the new project starts (Round 10, 10.2)', async () => {
    const shown = await cards()
    open(edit16x9(), null)
    await state().clipItFromCard(shown[0])
    saveAnswer = '/projects/work.forge'
    saveMs = 30
    const answered = state().answerBestClipsQuestion('new')
    await until('the Save dialog', () => saves.length === 1)
    state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'e2' ? { ...c, start: 444 } : c)) }))
    await answered
    expect(saves).toHaveLength(2)
    expect(saves.at(-1)!.clips.find((c) => c.id === 'e2')!.start).toBe(444)
    expect(state().project.clips).toEqual([])
    expect(started).toHaveLength(1)
  })

  it('work that lands in every write: no new project, and the question stays (Round 10, 10.2)', async () => {
    const shown = await cards()
    open(edit16x9(), null)
    await state().clipItFromCard(shown[0])
    Object.assign(bridge, {
      saveProject: async (project: Project) => {
        saves.push(project)
        state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'e2' ? { ...c, start: c.start + 7 } : c)) }))
        return '/projects/work.forge'
      }
    })
    await state().answerBestClipsQuestion('new')
    expect(saves).toHaveLength(2)
    expect(state().project.clips.find((c) => c.id === 'e2')!.start).toBe(314)
    expect(state().dirty).toBe(true)
    expect(state().bestClipsQuestion).not.toBeNull()
    expect(started).toHaveLength(0)
    expect(state().notices.map((n) => n.text)).toContain(NOT_SAVED_NOTE)
  })

  it('with nothing unsaved, asks no Save of anyone', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    await state().clipItFromCard(shown[0])
    await state().answerBestClipsQuestion('new')
    expect(saves).toEqual([])
    expect(state().project.clips).toEqual([])
    expect(started).toHaveLength(1)
  })

  it('the new project is the Size chosen: 1:1 chosen over a 16:9 edit, "Start a new" opens a 1:1 project', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    state().setBestClipsSize('1:1')
    await state().clipItFromCard(shown[1])
    expect(state().bestClipsQuestion).not.toBeNull()
    await state().answerBestClipsQuestion('new')
    // MUTATION (answerBestClipsQuestion's new project at '9:16' whatever the size): fails this toBe.
    expect(state().aspect).toBe('1:1')
    expect(state().project.settings).toMatchObject({ width: 1080, height: 1080 })
    expect(started).toHaveLength(1)
    expect(stepOf(recordOf(shown[1])!, 'shape')?.text).toBe(shapeLine('new', '1:1'))
  })
  it('Size changed to the project’s own shape while the question is open: "Start a new" still starts a new project (the answer is honoured before the shape)', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    const work = state().project
    await state().clipItFromCard(shown[0])
    expect(state().bestClipsQuestion).not.toBeNull()
    // The card now reads "Start a new 16:9 project for this clip": pressing it must do that.
    state().setBestClipsSize('16:9')
    await state().answerBestClipsQuestion('new')
    // MUTATION (cardClipPlan reads the shape before the answer: `if (same)`): fails here, the clip goes into THIS project.
    expect(state().project).not.toBe(work)
    expect(state().project.clips).toEqual([])
    expect(state().project.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(started).toHaveLength(1)
    expect(stepOf(recordOf(shown[0])!, 'shape')?.text).toBe(shapeLine('new', '16:9'))
  })
})

describe('steps 3 to 5 after a card’s clip lands (§7.5, §12.1)', () => {
  it('follow the subject, then captions, then graphics — each its own undo step, graphics only once the reframe job has ended', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    // Every moment Find graphics runs, whether a reframe analysis was still running.
    const overlaps: boolean[] = []
    const stop = editor.subscribe((s, prev) => {
      if (s.findingGraphics !== null && prev.findingGraphics === null) overlaps.push(Object.keys(s.reframe.pending).length > 0)
    })

    const card = shown[0]
    await state().clipItFromCard(card)
    const depth = state().past.length
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(card)!
    expect(stepOf(record(), 'download')).toMatchObject({ state: 'done', text: STEP_TEXT.landed })

    // The analysis is out: graphics waits, and nothing has asked the model.
    await until('the reframe to start', () => Object.keys(state().reframe.pending).length > 0)
    expect(stepOf(record(), 'graphics')?.state).toBe('waiting')
    expect(state().findingGraphics).toBeNull()
    expect(completes).toBe(0)

    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    stop()
    expect(analyses).toBe(1)
    expect(overlaps).toEqual([false])
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'done', text: STEP_TEXT.reframeDone })
    expect(stepOf(record(), 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsSmart })
    // The harness talk has no number: the run placed nothing, and the line says so (it never claims graphics that are not there).
    expect(stepOf(record(), 'graphics')).toMatchObject({ state: 'done', text: STEP_TEXT.graphicsNone })
    const clip = state().project.clips.find((c) => c.id === record().clipId)!
    expect(clip.follow).toBeTruthy()
    expect(state().project.captions).toMatchObject({ enabled: true, placement: 'smart' })
    // The run is the clip's (the baseline's, with no model); on the harness talk it places nothing, so it writes no step.
    expect(state().lastGraphics).toMatchObject({ clipId: clip.id, model: 'baseline' })
    // The landing, the track and the captions: three steps on the history, each its own.
    expect(state().past.length - depth).toBe(3)
    // One undo takes the captions back alone; the next the follow alone; the clip stays through both.
    state().undo()
    expect(state().project.captions.enabled).toBe(false)
    expect(state().project.clips.find((c) => c.id === clip.id)?.follow).toBeTruthy()
    state().undo()
    expect(state().project.clips.find((c) => c.id === clip.id)?.follow).toBeUndefined()
    expect(state().project.clips.map((c) => c.id)).toContain(clip.id)
  })

  it('a second card’s graphics waits while the FIRST card’s reframe analysis runs (never resident together)', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    const overlaps: boolean[] = []
    const stop = editor.subscribe((s, prev) => {
      if (s.findingGraphics !== null && prev.findingGraphics === null) overlaps.push(Object.keys(s.reframe.pending).length > 0)
    })
    await state().clipItFromCard(shown[0])
    await state().clipItFromCard(shown[2])
    // The first is still downloading into this project: the second asks; Add joins it to the same 9:16 short.
    await state().answerBestClipsQuestion('add')
    // The second lands as a portrait file: its own follow is skipped at once, and its graphics is next.
    portrait.add(started[1].id)
    await state().collectIngest(started[0].id)
    await until('the first card’s reframe to start', () => Object.keys(state().reframe.pending).length > 0)
    await state().collectIngest(started[1].id)
    const second = (): CardClipRecord => recordOf(shown[2])!
    expect(stepOf(second(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNothing })
    await new Promise((r) => setTimeout(r, 5))
    expect(stepOf(second(), 'graphics')?.state).toBe('waiting')
    await until('both graphics steps to end', () =>
      [shown[0], shown[2]].every((c) => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(c)!, 'graphics')!.state))
    )
    stop()
    expect(overlaps).toEqual([false, false])
    expect(stepOf(second(), 'graphics')?.state).toBe('done')
  })

  it('no graphics starts while another card’s reframe is still being STARTED (the face finder asked about, the job not yet queued)', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    faceModelMs = 30
    const first = (): CardClipRecord => recordOf(shown[0])!
    // A reframe is out from the moment the face finder is asked about until the first card's follow step has ended.
    const reframeOut = (): boolean => faceModelAsked > 0 && !['done', 'skipped', 'failed'].includes(stepOf(first(), 'reframe')!.state)
    const overlaps: string[] = []
    const stop = editor.subscribe((s, prev) => {
      if (s.findingGraphics !== null && prev.findingGraphics === null && (reframeOut() || Object.keys(s.reframe.pending).length > 0)) overlaps.push('graphics-while-reframe')
      if (Object.keys(s.reframe.pending).length > Object.keys(prev.reframe.pending).length && s.findingGraphics !== null) overlaps.push('reframe-while-graphics')
    })
    await state().clipItFromCard(shown[0])
    await state().clipItFromCard(shown[2])
    await state().answerBestClipsQuestion('add')
    portrait.add(started[1].id)
    await state().collectIngest(started[0].id)
    // Straight after: the first card's face finder is being asked about, its job not yet queued.
    await state().collectIngest(started[1].id)
    await until('both graphics steps to end', () =>
      [shown[0], shown[2]].every((c) => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(c)!, 'graphics')!.state))
    )
    stop()
    expect(faceModelAsked).toBe(1)
    expect(analyses).toBe(1)
    expect(overlaps).toEqual([])
    expect(stepOf(first(), 'reframe')?.state).toBe('done')
    expect(stepOf(recordOf(shown[2])!, 'graphics')?.state).toBe('done')
  })

  it('three cards’ graphics waiting on one Find graphics run each go in turn when it ends: none is refused, none reads failed', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    // The project's own shape chosen: what Make it vertical off was (added as it is, never asking).
    state().setBestClipsSize('16:9')
    // A Find graphics run already out (the user's own press in the Transcript tile).
    editor.setState({ findingGraphics: 'someone-else' })
    for (const card of shown) await state().clipItFromCard(card)
    expect(started).toHaveLength(3)
    for (const job of started) await state().collectIngest(job.id)
    await until('all three graphics steps to wait', () => shown.every((c) => stepOf(recordOf(c)!, 'graphics')?.text === STEP_TEXT.waitingOther))
    for (const card of shown) expect(stepOf(recordOf(card)!, 'graphics')?.state).toBe('waiting')

    editor.setState({ findingGraphics: null })
    await until('all three graphics steps to end', () => shown.every((c) => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(c)!, 'graphics')!.state)))
    expect(shown.map((c) => stepOf(recordOf(c)!, 'graphics')?.state)).toEqual(['done', 'done', 'done'])
    expect(state().notices.map((n) => n.text)).not.toContain('Graphics are still being found — wait for that run to finish')
  })

  it('1:1 chosen: the empty project set to 1:1, and a landscape clip on the square canvas is FOLLOWED (lane 2: the reframe solves landscape to square)', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    state().setBestClipsSize('1:1')
    await state().clipItFromCard(shown[0])
    expect(state().aspect).toBe('1:1')
    // Written out, not through shapeLine: the line must name the size chosen.
    expect(stepOf(recordOf(shown[0])!, 'shape')?.text).toBe('this project set to 1:1.')
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[0])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    // MUTATION (step 3 back to "the canvas is portrait", settings.height > settings.width): fails this toMatchObject (skipped on the square canvas).
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'done', text: STEP_TEXT.reframeDone })
    expect(analyses).toBe(1)
    expect(state().project.clips.find((c) => c.id === record().clipId)?.follow).toBeTruthy()
  })

  it('the canvas is read again when the clip lands: switched to 16:9 while a 9:16 card downloads, the landscape clip is not followed', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    await state().clipItFromCard(shown[0])
    expect(state().aspect).toBe('9:16')
    expect(recordOf(shown[0])!.reframe).toBe(true)
    state().setAspect('16:9')
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[0])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    // MUTATION (cardReframeStep without the narrowerThan check: `if (!asset)`): fails here, the follow runs on a 16:9 canvas.
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNotNarrower })
    expect(analyses).toBe(0)
  })

  it('16:9 chosen over an empty 16:9 project: added as it is, nothing followed, said in plain words', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    state().setBestClipsSize('16:9')
    await state().clipItFromCard(shown[1])
    expect(state().aspect).toBe('16:9')
    expect(stepOf(recordOf(shown[1])!, 'shape')?.text).toBe(shapeLine('already', '16:9'))
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[1])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNotNarrower })
    expect(analyses).toBe(0)
  })

  it('a portrait clip on a 9:16 canvas has nothing to follow: said as such, not as a canvas too wide', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    await state().clipItFromCard(shown[2])
    portrait.add(started[0].id)
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[2])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNothing })
    expect(analyses).toBe(0)
  })

  it('without the AI helper, the crop stays centred, said; captions and graphics still run', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    await state().clipItFromCard(shown[2])
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[2])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(analyses).toBe(0)
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNoHelper })
    expect(stepOf(record(), 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsOn })
    expect(stepOf(record(), 'graphics')?.state).toBe('done')
  })

  it('a Stop of the Find graphics the chain started is no failure: the step reads stopped, skipped', async () => {
    let release: (() => void) | null = null
    let asked = 0
    Object.assign(bridge, {
      directorComplete: () => {
        asked++
        return new Promise((_resolve, reject) => {
          release = () => reject(new Error('no model here'))
        })
      }
    })
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    await state().clipItFromCard(shown[2])
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[2])!
    await until('the graphics run to ask', () => asked > 0 && state().findingGraphics !== null)
    expect(stepOf(record(), 'graphics')?.state).toBe('running')
    state().stopFindGraphics()
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'graphics')).toMatchObject({ state: 'skipped', text: STEP_TEXT.graphicsStopped })
    expect(STEP_TEXT.graphicsStopped).toBe('stopped: none were placed.')
    expect(state().lastGraphics).toBeNull()
    ;(release as (() => void) | null)?.()
  })

  it('a Find graphics that ends with nothing recorded and no Stop still reads could not be found, failed', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    // A run that returns without recording anything, never stopped (a clip gone, an error said on screen).
    editor.setState({ findGraphics: async () => undefined })
    await state().clipItFromCard(shown[2])
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[2])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(stepOf(record(), 'graphics')).toMatchObject({ state: 'failed', text: STEP_TEXT.graphicsFailed })
  })

  it('a face finder not on disk is named, never fetched: the crop stays centred', async () => {
    const mod = await import('../../src/renderer/src/harness/bridge')
    mod.harnessReframe.modelPresent = false
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('ready')
    await state().clipItFromCard(shown[0])
    await state().collectIngest(started[0].id)
    const record = (): CardClipRecord => recordOf(shown[0])!
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(record(), 'graphics')!.state))
    expect(mod.harnessReframe.modelPresent).toBe(false)
    expect(analyses).toBe(0)
    expect(stepOf(record(), 'reframe')).toMatchObject({ state: 'skipped', text: STEP_TEXT.reframeNoModel })
  })

  it('a download that finishes under another project lands nowhere, and every step says it was skipped', async () => {
    const shown = await cards()
    open(empty16x9(), '/projects/a.forge')
    await state().clipItFromCard(shown[0])
    open(empty16x9(), '/projects/b.forge')
    await state().collectIngest(started[0].id)
    const record = recordOf(shown[0])!
    expect(stepOf(record, 'download')).toMatchObject({ state: 'failed', text: STEP_TEXT.otherProject })
    for (const name of ['reframe', 'captions', 'graphics'] as const) expect(stepOf(record, name)).toMatchObject({ state: 'skipped', text: STEP_TEXT.notLanded })
    expect(state().project.clips).toEqual([])
  })
})

describe('M0’s Clip it from picked rows is as it was', () => {
  it('into a 16:9 edit: no question, no aspect change, and on landing ONE undo step and no step after it', async () => {
    await cards()
    open(edit16x9(), '/projects/edit.forge')
    state().setReframeHelper('ready')
    const crops = state().project.clips.map((c) => ({ id: c.id, crop: { ...c.crop! } }))
    state().setUrlRun(runFromRows(state().urlSource!.transcript!, 2, 5))
    await state().clipItFromLink()
    expect(state().bestClipsQuestion).toBeNull()
    expect(started).toHaveLength(1)
    expect(state().aspect).toBe('16:9')

    const depth = state().past.length
    await state().collectIngest(started[0].id)
    // Let anything chained run, were anything chained.
    await new Promise((r) => setTimeout(r, 120))
    expect(state().past.length - depth).toBe(1)
    expect(state().project.captions.enabled).toBe(false)
    expect(analyses).toBe(0)
    expect(completes).toBe(0)
    expect(state().lastGraphics).toBeNull()
    expect(state().bestClipsClipped).toEqual({})
    for (const { id, crop } of crops) expect(state().project.clips.find((c) => c.id === id)?.crop, id).toEqual(crop)
  })
})

/*
 * Best clips' captions choice at Clip it (the clip maker's lane 3, piece 3,
 * design 9), through the real store over the harness's made-up talk: the
 * choice as a person sets it (the store's setters the chip and Custom's
 * controls call), the card's clip landing, and step 4's one update.
 */
describe('step 4 with the captions choice', () => {
  const settle = async (card: BestClipCard): Promise<CardClipRecord> => {
    await until('the graphics step to end', () => ['done', 'skipped', 'failed'].includes(stepOf(recordOf(card)!, 'graphics')!.state))
    return recordOf(card)!
  }

  it('Smart 2 into an empty project: captions on with two looks in turn, said, in ONE undo step that takes both back', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    state().setBestClipsCaptionChoice('smart2')
    expect(state().dirty).toBe(false)
    const captionsBefore = JSON.stringify(state().project.captions)
    await state().clipItFromCard(shown[0])
    await state().collectIngest(started[0].id)
    const record = await settle(shown[0])
    // MUTATION (sendCard's record made without the choice: `{ ...plan, projectId }`): looks absent, the line "on.".
    expect(stepOf(record, 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsLooks2 })
    expect(state().project.captions).toMatchObject({ enabled: true, looks: 'smart2' })
    const clipId = record.clipId!
    state().undo()
    expect(state().project.captions.enabled).toBe(false)
    expect('looks' in state().project.captions).toBe(false)
    // The one undo step gives the captions back exactly as they were, key for key.
    expect(JSON.stringify(state().project.captions)).toBe(captionsBefore)
    expect(state().project.clips.map((c) => c.id)).toContain(clipId)
  })

  it('through the size question, "Start a new" lands with the choice; the chip changed while the question is open is read at the ANSWER, as the Size is', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    state().setReframeHelper('missing')
    state().setBestClipsSize('9:16')
    state().setBestClipsCaptionChoice('smart2')
    await state().clipItFromCard(shown[0])
    expect(state().bestClipsQuestion).not.toBeNull()
    // Changed while the question is open: the record is made at the answer, so it takes Smart 3.
    // MUTATION (the choice read at the Clip it press and carried through the question): smart2 here.
    state().setBestClipsCaptionChoice('smart3')
    await state().answerBestClipsQuestion('new')
    expect(recordOf(shown[0])!.captionChoice).toEqual({ choice: 'smart3', custom: {} })
    await state().collectIngest(started[0].id)
    const record = await settle(shown[0])
    expect(stepOf(record, 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsLooks3 })
    expect(state().project.captions).toMatchObject({ enabled: true, looks: 'smart3' })
  })

  it('through the size question, "Add to this project" leaves the captions exactly as they were, whatever is chosen', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    state().setReframeHelper('missing')
    state().setBestClipsSize('9:16')
    state().setBestClipsCaptionChoice('smart2')
    const before = JSON.stringify(state().project.captions)
    await state().clipItFromCard(shown[0])
    expect(state().bestClipsQuestion).not.toBeNull()
    await state().answerBestClipsQuestion('add')
    await state().collectIngest(started[0].id)
    const record = await settle(shown[0])
    expect([STEP_TEXT.captionsAlready, STEP_TEXT.captionsLeftOff]).toContain(stepOf(record, 'captions')!.text)
    expect(JSON.stringify(state().project.captions)).toBe(before)
  })

  it('Custom with a size and a place: written into the overrides, the looks in turn cleared, and Smart placement NOT switched on over a subject track', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setCaptionLooks('smart3')
    state().setReframeHelper('ready')
    state().setBestClipsCaptionChoice('custom')
    state().setBestClipsCaptionCustom({ fontSize: 130 })
    state().setBestClipsCaptionCustom({ position: 'top' })
    await state().clipItFromCard(shown[0])
    await state().collectIngest(started[0].id)
    const record = await settle(shown[0])
    // A subject track was found (the follow landed), so One look would have switched Smart placement on.
    expect(stepOf(record, 'reframe')).toMatchObject({ state: 'done', text: STEP_TEXT.reframeDone })
    expect(stepOf(record, 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsCustom })
    const captions = state().project.captions
    // MUTATION (captionsStep's `offFaces = smart && !placed` back to `smart`): placement 'smart', the line "…kept off the faces."
    expect(captions.placement).not.toBe('smart')
    expect(captions.overrides).toEqual({ fontSize: 130, position: 'top' })
    expect(captions.enabled).toBe(true)
    expect('looks' in captions).toBe(false)
  })

  it('into an existing edit nothing of the captions changes, whatever is chosen', async () => {
    const shown = await cards()
    open(edit16x9(), '/projects/edit.forge')
    editor.setState((s) => ({ project: { ...s.project, captions: { ...s.project.captions, enabled: true, placement: 'style', overrides: { fontSize: 99 } } } }))
    const before = JSON.stringify(state().project.captions)
    state().setBestClipsSize('16:9')
    state().setBestClipsCaptionChoice('smart3')
    await state().clipItFromCard(shown[1])
    expect(state().bestClipsQuestion).toBeNull()
    await state().collectIngest(started[0].id)
    const record = await settle(shown[1])
    expect(stepOf(record, 'captions')).toMatchObject({ state: 'done', text: STEP_TEXT.captionsAlready })
    expect(JSON.stringify(state().project.captions)).toBe(before)
  })

  it('the record keeps the choice as it was at the press: the chip changed while the card downloads does not change that card', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    state().setBestClipsCaptionChoice('smart2')
    await state().clipItFromCard(shown[0])
    state().setBestClipsCaptionChoice('smart3')
    expect(recordOf(shown[0])!.captionChoice).toEqual({ choice: 'smart2', custom: {} })
    await state().collectIngest(started[0].id)
    await settle(shown[0])
    // MUTATION (step 4 reading the store's chip, `editor().bestClipsCaptions`, not the record's): smart3 here.
    expect(state().project.captions.looks).toBe('smart2')
  })

  it('a second card pressed while the first still downloads into the same new project writes ITS choice when it lands; one pressed after the first landed leaves the captions as they are', async () => {
    const shown = await cards()
    open(empty16x9(), null)
    state().setReframeHelper('missing')
    state().setBestClipsCaptionChoice('smart2')
    await state().clipItFromCard(shown[0])
    state().setBestClipsCaptionChoice('smart3')
    // Still empty (the first is on its way, the project already 9:16): the second joins unasked, and may change the captions.
    await state().clipItFromCard(shown[1])
    expect(recordOf(shown[1])!.captions).toBe(true)
    await state().collectIngest(started[0].id)
    await settle(shown[0])
    expect(state().project.captions.looks).toBe('smart2')
    await state().collectIngest(started[1].id)
    expect(stepOf(await settle(shown[1]), 'captions')?.text).toBe(STEP_TEXT.captionsLooks3)
    expect(state().project.captions.looks).toBe('smart3')
    // After both landed the timeline is somebody's short: a third card leaves its captions alone, whatever is chosen.
    state().setBestClipsCaptionChoice('custom')
    state().setBestClipsCaptionCustom({ position: 'center' })
    await state().clipItFromCard(shown[2])
    expect(recordOf(shown[2])!.captions).toBe(false)
    await state().collectIngest(started[2].id)
    expect(stepOf(await settle(shown[2]), 'captions')?.text).toBe(STEP_TEXT.captionsAlready)
    expect(state().project.captions.looks).toBe('smart3')
    expect(state().project.captions.overrides?.position).toBeUndefined()
  })

  it('is session state with the Size’s lifetime: New Project and Open leave it, and no undo step or unsaved mark comes of it', async () => {
    await cards()
    const depth = state().past.length
    state().setBestClipsCaptionChoice('custom')
    state().setBestClipsCaptionCustom({ fontFamily: 'Made Up Sans' })
    expect(state().past.length).toBe(depth)
    expect(state().dirty).toBe(false)
    state().newProject()
    open(edit16x9(), '/projects/edit.forge')
    expect(state().bestClipsCaptions).toEqual({ choice: 'custom', custom: { fontFamily: 'Made Up Sans' } })
    expect('bestClipsCaptions' in state().project).toBe(false)
  })
})
