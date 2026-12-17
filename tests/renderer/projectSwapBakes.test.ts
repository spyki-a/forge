import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { GRID_RULE } from '@shared/automation/grid'
import { STRIP_RULE } from '@shared/automation/strips'
import type { CompletionResult } from '@shared/director/provider'
import { useEditor } from '../../src/renderer/src/store'

/*
 * The same project reopened while a build or a bake of it is still out
 * (round 1's notes, fix F): the ids are the same, so the id re-checks after
 * each wait pass, and only `projectGeneration` tells the reopened project from
 * the one the work was for. Nothing late may land in it or mark it changed:
 * Grid's and Strips' builds after their beats, and Direct's detached bakes
 * (its headline cards, its colour cards and its moments).
 */

/** A wait the test ends by hand: `reached` once something is in it. */
function gate<T>(): { wait: () => Promise<T>; open: (value: T) => void; reached: () => boolean; count: () => number } {
  let open!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    open = resolve
  })
  let n = 0
  return {
    wait: () => {
      n++
      return promise
    },
    open,
    reached: () => n > 0,
    count: () => n
  }
}

const bakes = vi.hoisted(() => ({
  text: null as null | (() => Promise<string>),
  moment: null as null | (() => Promise<{ pattern: string; frames: number } | null>)
}))

vi.mock('../../src/renderer/src/textCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/textCanvas')>()
  return { ...real, bakeText: (...args: Parameters<typeof real.bakeText>) => (bakes.text ? bakes.text() : real.bakeText(...args)) }
})

vi.mock('../../src/renderer/src/momentCanvas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/momentCanvas')>()
  return {
    ...real,
    bakeMomentSequence: (...args: Parameters<typeof real.bakeMomentSequence>) =>
      bakes.moment ? bakes.moment() : real.bakeMomentSequence(...args)
  }
})

const photo = (id: string, width = 1600, height = 1067): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width, height, fps: null, hasVideo: true, hasAudio: false, size: 10
})

const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 30, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}

const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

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

/** The same file opened again: the same project id, assets, tracks and clips, a copy of each. */
function reopen(project: Project): Project {
  const same = structuredClone(project)
  state().loadProject(same, '/projects/same.forge', [])
  return state().project
}

/** The opened project as it was when opened: nothing landed, nothing marked changed, nothing said. */
function untouched(opened: Project, snapshot: string): void {
  expect(state().project).toBe(opened)
  expect(JSON.stringify(state().project)).toBe(snapshot)
  expect(state().dirty).toBe(false)
  expect(state().past).toEqual([])
  expect(noticeTexts()).toEqual([])
}

beforeEach(() => {
  bakes.text = null
  bakes.moment = null
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) =>
        fakeBeats((range?.endMs ?? 30_000) - (range?.startMs ?? 0))
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [photo('a'), SONG],
      clips: [clip('clip-a', 'a', 'v1', 0, 300), clip('clip-song', 'song', 'a1', 0, 30 * 30)]
    },
    projectPath: '/projects/same.forge',
    dirty: false,
    selectedClipId: 'clip-a',
    selectedClipIds: ['clip-a'],
    playhead: 0,
    past: [],
    future: [],
    notices: [],
    decisions: [],
    gridBuilding: false,
    stripsBuilding: false,
    lastDirection: null
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('Grid and Strips: the same project reopened while the beats are read', () => {
  const builds: [string, string, () => Promise<void>][] = [
    ['Grid', GRID_RULE, () => state().buildGrid('a')],
    ['Strips', STRIP_RULE, () => state().buildStrips()]
  ]

  for (const [name, rule, build] of builds) {
    it(`${name} builds when nothing changed (so the case below is not passing on a build that never lands)`, async () => {
      await build()
      expect(made(rule).length).toBeGreaterThan(0)
      expect(state().dirty).toBe(true)
    })

    it(`${name}: a stale build writes nothing into the reopened project and does not mark it changed`, async () => {
      const beats = gate<unknown>()
      forge().analyseBeats = () => beats.wait()
      const run = build()
      await until('the beats', beats.reached)
      const opened = reopen(state().project)
      const snapshot = JSON.stringify(opened)
      beats.open(fakeBeats(30_000))
      await run
      untouched(opened, snapshot)
      expect(made(rule)).toEqual([])
    })
  }
})

/* ---------------------------------------------------------------- Direct */

const PHOTO_4_5 = (id: string): MediaAsset => photo(id, 1080, 1350)

describe('Direct’s detached bakes: the same project reopened before they land', () => {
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
      directBrief: { ...state().directBrief, product: 'Aura serum', tone: 'premium', seconds: 12, cta: 'Shop now' },
      directRecipe: 'energy',
      selectedClipId: null,
      selectedClipIds: []
    })
  })

  /** Direct run to its end with every detached bake held: the three gates, each asked by now. */
  async function directHeld(): Promise<{
    text: ReturnType<typeof gate<string>>
    solid: ReturnType<typeof gate<string>>
    moment: ReturnType<typeof gate<{ pattern: string; frames: number } | null>>
  }> {
    const text = gate<string>()
    const solid = gate<string>()
    const moment = gate<{ pattern: string; frames: number } | null>()
    bakes.text = () => text.wait()
    bakes.moment = () => moment.wait()
    forge().renderSolid = () => solid.wait()
    await state().direct()
    await until('the bakes', () => text.reached() && solid.reached() && moment.reached())
    return { text, solid, moment }
  }

  const answers = {
    text: '/baked/card.png',
    solid: '/baked/solid.png',
    moment: { pattern: '/baked/moment-%05d.png', frames: 5 }
  }
  const landed = (path: string): boolean => state().project.assets.some((a) => a.path === path)

  it('the bakes land when nothing changed (so the cases below are not passing on bakes that never land)', async () => {
    const held = await directHeld()
    held.text.open(answers.text)
    held.solid.open(answers.solid)
    held.moment.open(answers.moment)
    for (let i = 0; i < 5; i++) await tick()
    expect(landed(answers.text)).toBe(true)
    expect(landed(answers.solid)).toBe(true)
    expect(landed('/baked/moment-00000.png')).toBe(true)
  })

  for (const kind of ['text', 'solid', 'moment'] as const) {
    it(`a stale ${kind} bake writes nothing into the reopened project and does not mark it changed`, async () => {
      const held = await directHeld()
      useEditor.setState({ notices: [] })
      const opened = reopen(state().project)
      const snapshot = JSON.stringify(opened)
      if (kind === 'text') held.text.open(answers.text)
      if (kind === 'solid') held.solid.open(answers.solid)
      if (kind === 'moment') held.moment.open(answers.moment)
      for (let i = 0; i < 5; i++) await tick()
      untouched(opened, snapshot)
    })
  }
})
