import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '@shared/types'
import type { IngestRequest } from '@shared/ingest/args'
import type { LinkClip } from '@shared/ingest/linkClip'
import { clipEnd, emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { BestClipCard } from '@shared/bestclips/run'
import { STEP_TEXT, stepEnded, stepOf, type CardClipRecord } from '@shared/bestclips/cardClip'
import { MUSIC_LANE_NAME, MUSIC_LEVEL, MUSIC_RULE } from '@shared/bestclips/music'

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
 * Best clips' Music (the clip maker's lane 4, piece 1) through the store, with
 * the HARNESS BRIDGE as window.forge: its talk, its made-up song (a tone it
 * writes, known as a 20 s sound file), a download that lands when the test
 * collects it. The chip's choice, then the music step after graphics: the song
 * laid under the card's clip on a lane the export and the preview duck, laid
 * again by a later card, left alone in an edit with music of its own, and
 * nothing at all when Off.
 */

const FPS = 30
type Bridge = Record<string, (...args: never[]) => unknown> & { onJobsChanged: (cb: (jobs: Job[]) => void) => () => void }
type Editor = (typeof import('../../src/renderer/src/store'))['useEditor']

let editor: Editor
let bridge: Bridge
let harness: typeof import('../../src/renderer/src/harness/bridge')
let listening: (() => void) | null = null
let started: { request: IngestRequest; clip: LinkClip | null; id: string }[] = []

const state = () => editor.getState()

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

function empty9x16(): Project {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, width: 1080, height: 1920, fps: FPS }, captions: { ...base.captions, enabled: false } }
}

beforeEach(async () => {
  listening = null
  started = []
  vi.resetModules()
  vi.stubGlobal('window', {})
  harness = await import('../../src/renderer/src/harness/bridge')
  harness.installHarnessBridge()
  harness.harnessSong.seconds = 20
  harness.harnessSong.unreadable = false
  harness.harnessSong.chosen = []
  bridge = (window as unknown as { forge: Bridge }).forge
  Object.assign(bridge, {
    startIngest: async (request: IngestRequest, clip?: LinkClip | null) => {
      const id = `dl-${started.length + 1}`
      started.push({ request, clip: clip ?? null, id })
      return { id, presetId: 'ingest', status: 'queued' }
    },
    collectIngest: async (jobId: string) => {
      const job = started.find((s) => s.id === jobId)!
      const range = job.request.range!
      return {
        path: `/downloads/${jobId}.mp4`,
        asset: video(`asset-${jobId}`, `/downloads/${jobId}.mp4`, range.endMs - range.startMs),
        cached: false,
        approximateRange: false,
        requestedRange: range,
        stems: null,
        link: job.clip
      }
    },
    saveProject: async () => '/projects/saved.forge',
    rememberRecent: () => undefined,
    clearAutosave: async () => undefined,
    directorComplete: async () => {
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

async function cards(): Promise<BestClipCard[]> {
  state().setIngest({ url: harness.HARNESS_LINKS.talk })
  await state().getTranscript()
  await state().analyseBestClips()
  const shown = state().bestClips.last?.result.cards ?? []
  expect(shown).toHaveLength(3)
  return shown
}

const recordOf = (card: BestClipCard): CardClipRecord => Object.values(state().bestClipsClipped).find((r) => r.windowId === card.windowId)!

/** A card pressed and its download collected, then every step through music ended. */
async function clipped(card: BestClipCard): Promise<CardClipRecord> {
  const before = started.length
  await state().clipItFromCard(card)
  expect(started.length).toBe(before + 1)
  await state().collectIngest(started[before].id)
  await until('the music step to end', () => stepEnded(stepOf(recordOf(card), 'music')))
  return recordOf(card)
}

const musicOn = (p: Project): Clip[] => p.clips.filter((c) => c.generatedBy?.rule === MUSIC_RULE).sort((a, b) => a.start - b.start)

describe('the Music choice', () => {
  it('a song chosen is read, not imported: its path, name and length in the chip, the project untouched, no undo step, not dirty', async () => {
    const project = state().project
    const depth = state().past.length
    const dirty = state().dirty
    await state().chooseBestClipsSong()
    const path = harness.harnessSong.chosen[0]
    expect(state().bestClipsMusic.song).toEqual({ path, name: harness.harnessSong.name, durationMs: 20_000 })
    expect(state().bestClipsMusic.known).toEqual(state().bestClipsMusic.song)
    expect(state().project).toBe(project)
    expect(state().past.length).toBe(depth)
    expect(state().dirty).toBe(dirty)
  })

  it('Off and back is one press each, and the choice survives New Project and Open', async () => {
    await state().chooseBestClipsSong()
    const song = state().bestClipsMusic.song
    state().setBestClipsMusicOn(false)
    expect(state().bestClipsMusic).toEqual({ song: null, known: song })
    state().setBestClipsMusicOn(true)
    expect(state().bestClipsMusic.song).toEqual(song)
    state().newProject()
    expect(state().bestClipsMusic.song).toEqual(song)
    state().loadProject(empty9x16(), '/projects/other.forge', [])
    expect(state().bestClipsMusic.song).toEqual(song)
    expect(JSON.stringify(state().project)).not.toContain(song!.path)
  })

  it('a file with no sound in it is refused, said, and the choice left as it was', async () => {
    await state().chooseBestClipsSong()
    const song = state().bestClipsMusic.song
    harness.harnessSong.unreadable = true
    await state().chooseBestClipsSong()
    // MUTATION (chooseBestClipsSong's songUsable check removed): the silent file becomes the song.
    expect(state().bestClipsMusicRefused).toBe(true)
    expect(state().bestClipsMusic.song).toEqual(song)
    // The next choice takes the line away.
    state().setBestClipsMusicOn(false)
    expect(state().bestClipsMusicRefused).toBe(false)
  })
})

describe('the music step', () => {
  it('with a song chosen: the song laid under the card’s clip on a lane of its own marked to duck, at the music level; one undo takes the song and its file back out', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    await state().chooseBestClipsSong()
    const record = await clipped(shown[0])
    expect(stepOf(record, 'music')).toEqual({ name: 'music', state: 'done', text: STEP_TEXT.musicLaid })
    const p = state().project
    const card = p.clips.find((c) => c.id === record.clipId)!
    const music = musicOn(p)
    expect(music.length).toBeGreaterThan(0)
    const lane = p.tracks.find((t) => t.id === music[0].trackId)!
    expect(lane).toMatchObject({ kind: 'audio', name: MUSIC_LANE_NAME, duck: true })
    expect(music.every((c) => c.volume === MUSIC_LEVEL && c.trackId === lane.id)).toBe(true)
    // From the card's first frame to its last, and the project no longer for it.
    expect(music[0].start).toBe(card.start)
    expect(Math.max(...music.map(clipEnd))).toBe(clipEnd(card))
    expect(projectDuration(p)).toBe(clipEnd(card))
    // The song imported once, as the file the owner chose.
    const songs = p.assets.filter((a) => a.path === harness.harnessSong.chosen[0])
    expect(songs).toHaveLength(1)
    expect(music.every((c) => c.assetId === songs[0].id)).toBe(true)

    // ONE undo step: the song's clips, its lane's mark and its file go together; the card's clip stays.
    state().undo()
    const back = state().project
    expect(musicOn(back)).toEqual([])
    expect(back.assets.some((a) => a.path === harness.harnessSong.chosen[0])).toBe(false)
    expect(back.clips.some((c) => c.id === record.clipId)).toBe(true)
  })

  it('the card keeps the song it was pressed with: Off chosen while it downloads changes nothing for it', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    await state().chooseBestClipsSong()
    await state().clipItFromCard(shown[1])
    state().setBestClipsMusicOn(false)
    await state().collectIngest(started[0].id)
    await until('the music step to end', () => stepEnded(stepOf(recordOf(shown[1]), 'music')))
    expect(stepOf(recordOf(shown[1]), 'music')?.text).toBe(STEP_TEXT.musicLaid)
    expect(musicOn(state().project).length).toBeGreaterThan(0)
  })

  it('a second card into the same project lays it again, to the new end, on the same lane', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    await state().chooseBestClipsSong()
    const first = await clipped(shown[0])
    const lane = musicOn(state().project)[0].trackId
    const second = await clipped(shown[1])
    expect(stepOf(second, 'music')?.text).toBe(STEP_TEXT.musicAgain)
    const p = state().project
    const one = p.clips.find((c) => c.id === first.clipId)!
    const two = p.clips.find((c) => c.id === second.clipId)!
    const music = musicOn(p)
    expect(music[0].start).toBe(one.start)
    expect(Math.max(...music.map(clipEnd))).toBe(clipEnd(two))
    expect(new Set(music.map((c) => c.trackId))).toEqual(new Set([lane]))
    expect(p.tracks.filter((t) => t.name === MUSIC_LANE_NAME)).toHaveLength(1)
    expect(p.assets.filter((a) => a.path === harness.harnessSong.chosen[0])).toHaveLength(1)
  })

  it('a second card after the owner changed the song’s level on the timeline leaves it as they made it, and says so', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    await state().chooseBestClipsSong()
    await clipped(shown[0])
    const mine = musicOn(state().project)[0]
    state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === mine.id ? { ...c, volume: 0.8 } : c)) }))
    const before = musicOn(state().project)
    const second = await clipped(shown[1])
    // MUTATION (layMusic's 'changed' return removed): the owner's level is cleared and laid again at the music level.
    expect(stepOf(second, 'music')).toMatchObject({ state: 'skipped', text: STEP_TEXT.musicChanged })
    expect(musicOn(state().project)).toEqual(before)
  })

  it('Off: skipped with its line, and nothing touched', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    const record = await clipped(shown[0])
    expect(stepOf(record, 'music')).toMatchObject({ state: 'skipped', text: STEP_TEXT.musicOff })
    expect(state().project.tracks.some((t) => t.name === MUSIC_LANE_NAME || t.duck)).toBe(false)
  })

  it('Off (a song known, then switched Off) with Transitions Off: the project after the graphics step is the project after the last step, the same object, no undo step', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    await state().chooseBestClipsSong()
    state().setBestClipsMusicOn(false)
    state().setBestClipsTransitions(false)
    // The project and undo depth at the moment the graphics step ends, caught as the store changes (the music step follows at once).
    let atGraphics: { project: Project; depth: number } | null = null
    const stop = editor.subscribe((s) => {
      const r = Object.values(s.bestClipsClipped).find((x) => x.windowId === shown[0].windowId)
      if (!atGraphics && r && stepEnded(stepOf(r, 'graphics'))) atGraphics = { project: s.project, depth: s.past.length }
    })
    try {
      await clipped(shown[0])
      await until('the transitions step to end', () => stepEnded(stepOf(recordOf(shown[0]), 'transitions')))
    } finally {
      stop()
    }
    expect(stepOf(recordOf(shown[0]), 'music')).toMatchObject({ state: 'skipped', text: STEP_TEXT.musicOff })
    expect(atGraphics).not.toBeNull()
    // MUTATION (the Off path laying the known song, importing it, or marking the card's track as speech): a new project, a deeper undo.
    expect(state().project).toBe(atGraphics!.project)
    expect(state().past.length).toBe(atGraphics!.depth)
  })

  it('into an edit with music of its own, the edit’s sound is left exactly as it is', async () => {
    const shown = await cards()
    const base = empty9x16()
    const theirs: MediaAsset = { id: 'theirs', path: '/music/theirs.mp3', name: 'theirs.mp3', kind: 'audio', durationFrames: 30 * FPS, width: null, height: null, fps: FPS, hasVideo: false, hasAudio: true, size: 1 }
    const bed: Clip = { id: 'their-song', assetId: 'theirs', trackId: 'a1', start: 0, duration: 30 * FPS, inPoint: 0, volume: 0.5, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
    state().loadProject({ ...base, assets: [theirs], clips: [bed] }, '/projects/edit.forge', [])
    await state().chooseBestClipsSong()
    const record = await clipped(shown[0])
    expect(stepOf(record, 'music')).toMatchObject({ state: 'skipped', text: STEP_TEXT.musicOwn })
    const p = state().project
    expect(musicOn(p)).toEqual([])
    expect(p.clips.find((c) => c.id === 'their-song')).toEqual(bed)
    expect(p.tracks.some((t) => t.duck)).toBe(false)
    expect(p.assets.some((a) => a.path === harness.harnessSong.chosen[0])).toBe(false)
  })
})

describe('Transitions on a link’s cards (the clip maker’s lane 4, piece 2)', () => {
  it('On counts as Off for a link: two cards into one project, each says a link’s clip needs none, and the join stays a cut', async () => {
    const shown = await cards()
    state().loadProject(empty9x16(), '/projects/a.forge', [])
    state().setBestClipsTransitions(true)
    const first = await clipped(shown[0])
    const second = await clipped(shown[1])
    await until('the transitions steps to end', () => stepEnded(stepOf(recordOf(shown[1]), 'transitions')))
    // The record keeps the chip as it was at the press; the step reads the source.
    expect(first.transitionsChoice).toBe(true)
    // MUTATION (the link check taken out of the step): the second card says 'skipped: the clip before has no more of its video'.
    for (const card of shown.slice(0, 2)) expect(stepOf(recordOf(card), 'transitions')).toMatchObject({ state: 'skipped', text: STEP_TEXT.transitionsLink })
    expect(state().project.clips.some((c) => c.transitionIn)).toBe(false)
    expect(second.clipId).not.toBeNull()
  })
})
