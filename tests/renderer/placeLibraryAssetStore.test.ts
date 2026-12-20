import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaAsset } from '@shared/timeline'
import { serializeProject } from '@shared/project'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Fine-tuning Round 8 item 5: one pool item per Library file, named as the
 * Library names it.
 *
 * The store's placeLibraryAsset used to reuse a pool item whose NAME equalled
 * the Library entry's. Main named the placed file differently (an emoji by its
 * code, '1F525', while the Library calls it by its character), so every drop
 * of an emoji added another copy; and a person's own file that happened to
 * share a name was placed instead of the Library's. Now main is always asked
 * and its answer is matched by path among the pool's Library items of the
 * same kind; main names a catalogue file by its entry (placedName, tested in
 * tests/placedName.test.ts and through main in libraryPlace.int.test.ts).
 *
 * The real store with a fake bridge, as tests/renderer/pasteAssets.test.ts
 * runs it. The fake main hands back a NEW id every call and the same path for
 * the same file, as 'assets:place' does (a raster is keyed by its file).
 */

const RASTER = '/userData/raster/0123456789abcdef.png'
let calls = 0

function libraryAsset(over: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'pool-item',
    path: RASTER,
    name: '\u{1F525}',
    kind: 'image',
    durationFrames: 90,
    width: 1024,
    height: 1024,
    fps: null,
    hasVideo: true,
    hasAudio: false,
    size: 100,
    library: true,
    ...over
  }
}

// A new id on every call, as main's toAsset gives one.
const placeAsset = vi.fn(async (_file: string, _fps: number): Promise<MediaAsset> => libraryAsset({ id: `placed-${++calls}` }))

beforeEach(() => {
  calls = 0
  placeAsset.mockClear()
  vi.stubGlobal('window', { forge: { placeAsset } })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const withAssets = (assets: MediaAsset[]): void => useEditor.setState({ project: { ...state().project, assets } })

describe('placing a Library file (store placeLibraryAsset)', () => {
  it('the same Library file placed three times leaves one pool item and three clips', async () => {
    for (const frame of [0, 100, 200]) await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', frame)
    const { assets, clips } = state().project
    expect(placeAsset).toHaveBeenCalledTimes(3)
    expect(assets).toHaveLength(1)
    expect(assets[0].name).toBe('\u{1F525}')
    // The pool item is main's answer as it came, whole: no key of the store's own reaches the project file.
    expect(assets[0]).toEqual(await placeAsset.mock.results[0].value)
    expect(clips).toHaveLength(3)
    expect(new Set(clips.map((c) => c.assetId))).toEqual(new Set([assets[0].id]))
  })

  it('two different Library files of one kind are two pool items', async () => {
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    placeAsset.mockImplementationOnce(async () => libraryAsset({ id: `placed-${++calls}`, name: '\u{2764}', path: '/userData/raster/fedcba9876543210.png' }))
    await state().placeLibraryAsset('stickers/2764.svg', '\u{2764}', 'v2', 100)
    expect(state().project.assets.map((a) => a.id)).toEqual(['placed-1', 'placed-2'])
    expect(state().project.clips.map((c) => c.assetId)).toEqual(['placed-1', 'placed-2'])
  })

  it('a person’s own file with the Library item’s name is never placed instead', async () => {
    const own: MediaAsset = { ...libraryAsset({ id: 'own', path: '/Users/me/Weddings/bruh.png', name: 'bruh' }), library: undefined }
    delete own.library
    withAssets([own])
    placeAsset.mockImplementationOnce(async () => libraryAsset({ id: `placed-${++calls}`, name: 'bruh', path: '/lib/stickers/bruh.png' }))
    await state().placeLibraryAsset('stickers/bruh.png', 'bruh', 'v2', 0)
    const { assets, clips } = state().project
    expect(assets.map((a) => a.id)).toEqual(['own', 'placed-1'])
    expect(clips.map((c) => c.assetId)).toEqual(['placed-1'])
  })

  it('a pool item that is not the Library’s, or of another kind, is not reused even at the same path', async () => {
    const own: MediaAsset = { ...libraryAsset({ id: 'own' }) }
    delete own.library
    const otherKind = libraryAsset({ id: 'video-at-path', kind: 'video' })
    withAssets([own, otherKind])
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    const { assets, clips } = state().project
    expect(assets.map((a) => a.id)).toEqual(['own', 'video-at-path', 'placed-1'])
    expect(clips.map((c) => c.assetId)).toEqual(['placed-1'])
  })

  it('an older project’s Library item named by a code is reused by its path and keeps its name; nothing new is written', async () => {
    const older = libraryAsset({ id: 'older', name: '1F525' })
    withAssets([older])
    const saved = (): unknown => ({ ...serializeProject({ ...state().project, clips: [] }), savedAt: '' })
    const before = saved()
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    const { assets, clips } = state().project
    expect(assets).toEqual([older])
    expect(clips.map((c) => c.assetId)).toEqual(['older'])
    // The saved project differs by the one clip and nothing else: no new field, no renamed item.
    expect(saved()).toEqual(before)
  })
})
