import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SPLIT_BUSY, SPLIT_GET_AGAIN, type SplitProgress, type SplitRunRequest, type SplitRunResult } from '@shared/splitModel'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import { helperCan } from '@shared/sidecar/helperCan'

/*
 * The harness page's stand-in for Split vocals and music (ruling M32), so that
 * all of it can be looked at with no AI helper: it keeps main's rules
 * (src/main/split.ts), or the page would show something the app does not do.
 */

type Bridge = {
  splitModel: (request?: unknown) => Promise<ModelStatus>
  splitVocals: (request: SplitRunRequest) => Promise<SplitRunResult>
  cancelSplit: (request: unknown) => Promise<void>
  onSplitProgress: (cb: (update: SplitProgress) => void) => () => void
  peaks: (path: string) => Promise<{ durationMs: number }>
}

let bridge: Bridge
let helper: typeof import('../../src/renderer/src/harness/bridge').harnessHelper
let stub: typeof import('../../src/renderer/src/harness/bridge').harnessSplit
let said: SplitProgress[]

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('window', {})
  const mod = await import('../../src/renderer/src/harness/bridge')
  mod.installHarnessBridge()
  bridge = (window as unknown as { forge: Bridge }).forge
  helper = mod.harnessHelper
  stub = mod.harnessSplit
  helper.reset()
  helper.set('ready')
  stub.stepMs = 1
  said = []
  bridge.onSplitProgress((u) => said.push(u))
})

const ask = (over: Partial<SplitRunRequest> = {}): SplitRunRequest => ({ id: 'r1', path: 'blob:harness/song', startMs: 0, endMs: 3000, ...over })
const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !check(); i++) await new Promise((r) => setTimeout(r, 2))
  if (!check()) throw new Error('never happened')
}

describe('the harness stand-in for Split vocals and music', () => {
  it('takes about two seconds a stage, as the page is left', () => {
    stub.reset()
    expect(stub.stepMs * 8).toBe(2000)
  })

  it('its ready helper can split, and refuses as main does without one', async () => {
    expect(helperCan(helper.status, SIDECAR_METHODS.split)).toBe(true)
    helper.set('harness')
    expect(helperCan(helper.status, SIDECAR_METHODS.split)).toBe(false)
    stub.onDisk = true
    const why = 'The AI helper stopped'
    await expect(bridge.splitModel({})).rejects.toThrow(why)
    await expect(bridge.splitVocals(ask())).rejects.toThrow(why)
  })

  it('a status ask fetches nothing; the press fetches with its progress, and the split then gives two sounds of the stretch’s length', async () => {
    expect(await bridge.splitModel({})).toEqual({ present: false, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' })
    expect(said).toEqual([])
    await expect(bridge.splitVocals(ask())).rejects.toThrow(SPLIT_GET_AGAIN)
    expect((await bridge.splitModel({ download: true, id: 'r1' })).present).toBe(true)
    expect(said.map((u) => u.stage)).toEqual(Array(8).fill('model'))
    said.length = 0

    const made = await bridge.splitVocals(ask())
    expect(said.map((u) => u.progress)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => n / 8))
    expect(said.every((u) => u.id === 'r1' && u.stage === 'split')).toBe(true)
    expect(made.id).toBe('r1')
    const bytes = async (path: string): Promise<Int16Array> => new Int16Array((await (await fetch(path)).arrayBuffer()).slice(44))
    const [vocals, music] = [await bytes(made.vocals.path), await bytes(made.music.path)]
    for (const [file, sound] of [[made.vocals, vocals], [made.music, music]] as const) {
      expect(sound.length).toBe(3 * 8000)
      expect(file.size).toBe(44 + sound.length * 2)
      expect((await bridge.peaks(file.path)).durationMs).toBe(3000)
    }
    // Two different sounds, and the Vocals the higher: a lane swapped is heard, and seen here.
    const crossings = (s: Int16Array): number => s.reduce((n, v, i) => n + (i > 0 && v >= 0 !== s[i - 1] >= 0 ? 1 : 0), 0)
    expect(crossings(vocals)).toBeGreaterThan(crossings(music) * 3)
    // The same stretch again is the same two files, as main's cache answers.
    expect(await bridge.splitVocals(ask({ id: 'r2' }))).toEqual({ ...made, id: 'r2' })
    expect((await bridge.splitVocals(ask({ id: 'r3', endMs: 2000 }))).vocals.path).not.toBe(made.vocals.path)
  })

  it('one at a time; a Stop ends its own run alone, and frees the next at once', async () => {
    stub.onDisk = true
    stub.hold = true
    const first = bridge.splitVocals(ask())
    first.catch(() => undefined)
    await until(() => said.at(-1)?.progress === 0.5)
    await expect(bridge.splitVocals(ask({ id: 'r2' }))).rejects.toThrow(SPLIT_BUSY)
    await bridge.cancelSplit({ id: 'r2' })
    await expect(bridge.splitVocals(ask({ id: 'r3' }))).rejects.toThrow(SPLIT_BUSY)
    await bridge.cancelSplit({ id: 'r1' })
    stub.hold = false
    const next = bridge.splitVocals(ask({ id: 'r4' }))
    await expect(first).rejects.toThrow('Cancelled')
    expect((await next).id).toBe('r4')
  })

  it('fails once when told to, then works again', async () => {
    stub.onDisk = true
    stub.fail = 'The sound could not be split.'
    await expect(bridge.splitVocals(ask())).rejects.toThrow('The sound could not be split.')
    expect((await bridge.splitVocals(ask({ id: 'r2' }))).id).toBe('r2')
  })

  it('refuses what main refuses: no id, a stretch the wrong way round, a Stop with no id', async () => {
    stub.onDisk = true
    await expect(bridge.splitVocals(ask({ id: '' }))).rejects.toThrow()
    await expect(bridge.splitVocals(ask({ startMs: 5, endMs: 5 }))).rejects.toThrow()
    await expect(bridge.splitModel({ download: true })).rejects.toThrow()
    await expect(bridge.cancelSplit({})).rejects.toThrow()
  })
})

describe('the whole of it on the harness page, through the store', () => {
  it('a song from this page’s own file dialog: got, split, landed on two lanes that play its two sounds', async () => {
    const { useEditor } = await import('../../src/renderer/src/store')
    const forge = bridge as unknown as { pickMedia: (o: { one: boolean; sound: boolean }) => Promise<string[]> }
    const [song] = await forge.pickMedia({ one: true, sound: true })
    const state = useEditor.getState
    await state().importAssets([song])
    const asset = state().project.assets[0]
    state().addAssetToTimeline(asset.id)
    const [clip] = state().project.clips
    expect(state().project.tracks.find((t) => t.id === clip.trackId)?.kind).toBe('audio')
    state().setHelperStatus(helper.status)
    await state().refreshSplitModel()
    expect(state().splitModel?.present).toBe(false)

    await state().splitVocals(clip.id)
    expect(stub.asked.map((a) => a.call)).toEqual(['splitModel', 'splitModel', 'splitVocals'])
    expect(state().splitModel?.present).toBe(true)
    expect(state().splitting).toBeNull()
    const halves = state().project.assets.filter((a) => a.half)
    expect(halves.map((a) => a.name)).toEqual(['harness song (vocals)', 'harness song (music)'])
    expect(halves.every((a) => a.path.startsWith('blob:') && a.path !== song && a.durationFrames === asset.durationFrames)).toBe(true)
    expect(state().project.tracks.slice(-2).map((t) => t.name)).toEqual(['Vocals', 'Music'])
    expect(state().project.clips).toHaveLength(3)
  })
})
