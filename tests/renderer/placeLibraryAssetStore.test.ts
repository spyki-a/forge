import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { MediaAsset } from '@shared/timeline'
import { serializeProject } from '@shared/project'
import { PROP_RULE, makeGeneratedClip } from '@shared/automation/apply'
import { ASPECTS } from '@shared/render/aspect'
import { solveCrop } from '@shared/render/crop'
import { LIBRARY_DROP_SCALE, SPOKEN_PROP_TRANSFORM } from '@shared/render/dropIntent'
import { clipBox } from '@shared/render/plan'
import { clipCoversFrame } from '@shared/timeline'
import type { DragPayload } from '@shared/dragPayload'
import { dropOnCanvas, dropOnTrack } from '../../src/renderer/src/dropHandlers'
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

/*
 * Round 9, the owner's answer: a Library sticker lands SMALLER, its resizing
 * box showing. The box is the clip's scale times the frame, so at scale 1 it
 * lay on the picture's own edge, drawn and not to be seen.
 */
describe('how big a Library file lands (LIBRARY_DROP_SCALE)', () => {
  const SMALL = { x: 0, y: 0, scale: LIBRARY_DROP_SCALE, rotation: 0, opacity: 1 }
  const only = () => {
    expect(state().project.clips).toHaveLength(1)
    return state().project.clips[0]
  }

  it('a sticker lands small and centred, with no fit and no height of its own, and its box is inside every shape of frame', async () => {
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 40)
    // Exact on purpose: a fit would crop it, a scaleY would unlink the Size slider's two sides.
    expect(only().transform).toEqual(SMALL)
    for (const [width, height] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
      const box = clipBox(only(), { width, height })
      // Clear of the edge on every side, by a tenth of it at least, and still a size a person can see.
      expect(box.x, `${width}x${height}`).toBeGreaterThan(width * 0.1)
      expect(box.y, `${width}x${height}`).toBeGreaterThan(height * 0.1)
      expect(box.x + box.width, `${width}x${height}`).toBeLessThan(width * 0.9)
      expect(box.y + box.height, `${width}x${height}`).toBeLessThan(height * 0.9)
      expect(box.width, `${width}x${height}`).toBeGreaterThan(width * 0.2)
    }
  })

  it('a clip sticker, a video with a cut-out, lands small and muted', async () => {
    placeAsset.mockImplementationOnce(async () => libraryAsset({ id: 'meme', kind: 'video', path: '/lib/stickers/meme.mp4', matte: '/lib/stickers/meme.matte.mp4', hasAudio: true }))
    await state().placeLibraryAsset('stickers/meme.mp4', 'meme', 'v2', 0)
    expect(only().transform).toEqual(SMALL)
    expect(only().volume).toBe(0)
  })

  it('is selected and under the playhead, so its box shows, and the tool in hand stays', async () => {
    for (const [playhead, tool] of [[0, 'mask'], [150, 'crop']] as const) {
      useEditor.setState({ ...useEditor.getInitialState(), playhead, previewTool: tool })
      await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 100)
      expect(state().selectedClipId).toBe(only().id)
      expect(state().selectedClipIds).toEqual([only().id])
      expect(clipCoversFrame(only(), state().playhead)).toBe(true)
      expect(state().previewTool).toBe(tool)
    }
  })

  it('takes no undo step of its own: a file already in the pool is one step, and one undo removes the clip', async () => {
    withAssets([libraryAsset()])
    useEditor.setState({ past: [], future: [] })
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    expect(only().transform.scale).toBe(LIBRARY_DROP_SCALE)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project.clips).toEqual([])
  })

  it('a Library sound has no size: it keeps 1', async () => {
    placeAsset.mockImplementationOnce(async () => libraryAsset({ id: 'pop', kind: 'audio', path: '/lib/sfx/pop.wav', hasVideo: false, hasAudio: true, width: null, height: null }))
    await state().placeLibraryAsset('sfx/pop.wav', 'pop', 'a1', 0)
    expect(only().transform.scale).toBe(1)
  })

  it('lands alike on the picture and on the timeline', async () => {
    const sticker: DragPayload = { kind: 'sticker', file: 'stickers/1F525.svg', name: '\u{1F525}' }
    const actions = () => ({ ...state(), project: () => state().project, setDropChip: vi.fn() })
    await dropOnCanvas(sticker, actions())
    const picture = only().transform
    useEditor.setState(useEditor.getInitialState())
    await dropOnTrack(sticker, 'v2', 'video', 0, actions())
    expect(picture).toEqual(SMALL)
    expect(only().transform).toEqual(SMALL)
    // The same one from Upload: a track gives no place either.
    useEditor.setState(useEditor.getInitialState())
    withAssets([libraryAsset()])
    await dropOnTrack({ kind: 'media', file: RASTER, name: 'x', assetId: 'pool-item', mediaKind: 'image' }, 'v2', 'video', 0, actions())
    expect(only().transform).toEqual(SMALL)
  })

  it('nothing else lands smaller: a pool photo and what the makers place stay at 1', () => {
    const own: MediaAsset = { ...libraryAsset({ id: 'own', path: '/Users/me/photo.png' }) }
    delete own.library
    withAssets([own])
    state().placePoolAsset('own', 'v2', 0)
    expect(only().transform.scale).toBe(1)
    const made = makeGeneratedClip({ id: 'm', assetId: 'own', trackId: 'v2', startFrame: 0, durationFrames: 30, rule: 'reel.beat', reason: '' })
    expect(made.transform).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
  })

  it('but for the props rule (UI round 1, U30): small and aside, and the whole picture is inside every shape of frame', () => {
    const made = makeGeneratedClip({ id: 'm', assetId: 'fire', trackId: 'v2', startFrame: 0, durationFrames: 45, rule: PROP_RULE, reason: '', transform: SPOKEN_PROP_TRANSFORM })
    expect(made.transform).toEqual({ x: 0.5, y: -0.5, scale: LIBRARY_DROP_SCALE, rotation: 0, opacity: 1 })
    for (const [width, height] of [[1080, 1920], [1080, 1080], [1920, 1080]]) {
      const box = clipBox(made, { width, height })
      expect(box.fit).toBe('contain')
      // The square picture as `contain` draws it: as large as the box's shorter side, in the box's middle.
      const side = Math.min(box.width, box.height)
      const left = box.x + (box.width - side) / 2
      const top = box.y + (box.height - side) / 2
      const at = `${width}x${height}`
      expect(left, at).toBeGreaterThanOrEqual(0)
      expect(top, at).toBeGreaterThanOrEqual(0)
      expect(left + side, at).toBeLessThanOrEqual(width)
      expect(top + side, at).toBeLessThanOrEqual(height)
      // Aside: right of the middle and wholly above it, off a speaker's face.
      expect(left, at).toBeGreaterThan(width / 2)
      expect(top + side, at).toBeLessThan(height / 2)
      expect(side, at).toBe(432)
    }
  })

  it('is called by a person’s two drops and nothing else: a maker that starts to use it would land small too', () => {
    const root = resolve(__dirname, '../../src')
    const sites = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file))
      .flatMap((file) => [...readFileSync(join(root, file), 'utf8').matchAll(/\bplaceLibraryAsset\(/g)].map(() => file.replace(/\\/g, '/')))
    expect(sites).toEqual(['renderer/src/dropHandlers.ts', 'renderer/src/dropHandlers.ts'])
  })
})

/*
 * Fine-tuning Round 10, stickers and placing. Four faults of one place: a
 * change of shape cropped every sticker to a strip (10.1), the first drop of a
 * file took two Undos (10.12), a drop on a corner of the picture landed in the
 * middle (10.10), and the same sticker filled the frame when it came from
 * Upload (10.11).
 */
const SMALL = { x: 0, y: 0, scale: LIBRARY_DROP_SCALE, rotation: 0, opacity: 1 }
const only = () => {
  expect(state().project.clips).toHaveLength(1)
  return state().project.clips[0]
}
/** A person's own square photo: no `library`, whatever its folder is called. */
function ownPhoto(over: Partial<MediaAsset> = {}): MediaAsset {
  const own = { ...libraryAsset({ id: 'own', path: '/Users/me/stickers/photo.png', name: 'photo' }), ...over }
  delete own.library
  return own
}
const meme = (over: Partial<MediaAsset> = {}): MediaAsset =>
  libraryAsset({ id: 'meme', name: 'meme', kind: 'video', durationFrames: 45, fps: 30, path: '/lib/stickers/meme.mp4', matte: '/lib/stickers/meme.matte.mp4', hasAudio: true, ...over })

describe('a change of shape leaves a Library sticker whole (Round 10, 10.1)', () => {
  it('16:9, 9:16, 1:1 and back: no crop, the landed place and size, one undo step a change', async () => {
    state().setAspect('16:9')
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    const landed = state().project
    for (const aspect of ['9:16', '1:1', '16:9'] as const) {
      const steps = state().past.length
      state().setAspect(aspect)
      expect(only().crop, aspect).toBeUndefined()
      expect(only().transform, aspect).toEqual(SMALL)
      expect(state().past, aspect).toHaveLength(steps + 1)
    }
    for (let i = 0; i < 3; i++) state().undo()
    expect(state().project).toBe(landed)
  })

  it('a person’s own photo is still re-solved for the new shape, even with no crop before', () => {
    // On a square frame a square photo has no crop yet: a rule that asked only for "no crop" would leave it.
    state().setAspect('1:1')
    withAssets([ownPhoto()])
    state().placePoolAsset('own', 'v2', 0)
    expect(only().crop).toBeUndefined()
    state().setAspect('9:16')
    expect(only().crop).toEqual(solveCrop(ownPhoto(), ASPECTS['9:16']))
    expect(only().crop).toBeDefined()
  })

  it('a sticker the person cropped by hand is re-solved, as footage is', async () => {
    state().setAspect('16:9')
    await state().placeLibraryAsset('stickers/1F525.svg', '\u{1F525}', 'v2', 0)
    state().setCrop(only().id, { x: 10, y: 10, width: 400, height: 225 })
    state().setAspect('9:16')
    expect(only().crop).toEqual(solveCrop(libraryAsset(), ASPECTS['9:16']))
  })

  it('a title’s or a colour card’s picture placed again is still solved, and one that draws itself never keeps a crop', async () => {
    const card = libraryAsset({ id: 'card', path: '/userData/titles/clip-1.png', width: 1080, height: 1080 })
    state().setAspect('1:1')
    withAssets([card])
    state().placePoolAsset('card', 'v2', 0)
    state().setAspect('9:16')
    expect(only().crop).toEqual(solveCrop(card, ASPECTS['9:16']))
    // The same clip, now drawing itself, with a stray crop: the crop goes.
    useEditor.setState({
      rebakeGenerated: async () => undefined,
      project: { ...state().project, clips: [{ ...only(), solid: { version: 1, color: '#ff0000', opacity: 1 } }] }
    })
    state().setAspect('16:9')
    expect(only().crop).toBeUndefined()
  })
})

describe('the first drop of a Library file is one step (Round 10, 10.12)', () => {
  it('a sticker and a sound: one undo takes the clip AND the file, redo brings both back', async () => {
    for (const [file, track, answer] of [
      ['stickers/1F525.svg', 'v2', libraryAsset({ id: 'placed-a' })],
      ['sfx/pop.wav', 'a1', libraryAsset({ id: 'placed-b', kind: 'audio', path: '/lib/sfx/pop.wav', hasVideo: false, hasAudio: true, width: null, height: null })]
    ] as const) {
      useEditor.setState(useEditor.getInitialState())
      placeAsset.mockImplementationOnce(async () => answer)
      const before = state().project
      await state().placeLibraryAsset(file, 'x', track, 0)
      expect(state().past, file).toHaveLength(1)
      state().undo()
      expect(state().project, file).toBe(before)
      state().redo()
      expect(state().project.assets.map((a) => a.id), file).toEqual([answer.id])
      expect(only().assetId, file).toBe(answer.id)
    }
  })

  it('two first drops started together share one pool item: two clips, two steps', async () => {
    await Promise.all([state().placeLibraryAsset('stickers/1F525.svg', 'x', 'v2', 0), state().placeLibraryAsset('stickers/1F525.svg', 'x', 'v2', 200)])
    expect(state().project.assets).toHaveLength(1)
    expect(state().project.clips.map((c) => c.assetId)).toEqual([state().project.assets[0].id, state().project.assets[0].id])
    expect(state().past).toHaveLength(2)
  })
})

describe('a sticker dropped on the picture lands under the pointer (Round 10, 10.10)', () => {
  const sticker: DragPayload = { kind: 'sticker', file: 'stickers/1F525.svg', name: '\u{1F525}' }
  const actions = () => ({ ...state(), project: () => state().project, setDropChip: vi.fn() })
  const at = { x: 0.3, y: -0.2 }

  it('at the place it is given, and in the middle when there is none', async () => {
    await dropOnCanvas(sticker, actions(), at)
    expect(only().transform).toEqual({ ...SMALL, ...at })
    useEditor.setState(useEditor.getInitialState())
    await dropOnCanvas(sticker, actions(), null)
    expect(only().transform).toEqual(SMALL)
  })

  it('a sticker from Upload too; a sound takes no place', async () => {
    withAssets([libraryAsset()])
    await dropOnCanvas({ kind: 'media', file: RASTER, name: 'x', assetId: 'pool-item', mediaKind: 'image' }, actions(), at)
    expect(only().transform).toEqual({ ...SMALL, ...at })
    useEditor.setState(useEditor.getInitialState())
    placeAsset.mockImplementationOnce(async () => libraryAsset({ id: 'pop', kind: 'audio', path: '/lib/sfx/pop.wav', hasVideo: false, hasAudio: true, width: null, height: null }))
    await state().placeLibraryAsset('sfx/pop.wav', 'pop', 'a1', 0, at)
    expect(only().transform).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
  })

  it('a person’s own photo takes no place from the pointer: it fills the frame, as before', async () => {
    withAssets([ownPhoto()])
    await dropOnCanvas({ kind: 'media', file: '/x', name: 'x', assetId: 'own', mediaKind: 'image' }, actions(), at)
    expect(only().transform).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover' })
    // The fill writes a place of its own, so the store is asked by itself too.
    useEditor.setState({ project: { ...state().project, clips: [] } })
    state().placePoolAsset('own', 'v2', 0, at)
    expect(only().transform).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
  })
})

describe('a Library sticker from Upload lands as it does from the Library (Round 10, 10.11)', () => {
  const PLACED: [string, (id: string) => void][] = [
    ['dragged to a track', (id) => state().placePoolAsset(id, 'v2', 0)],
    ['Add to timeline', (id) => state().addAssetToTimeline(id)]
  ]
  for (const [route, place] of PLACED) {
    it(`${route}: small and whole, a clip sticker muted`, () => {
      state().setAspect('16:9')
      withAssets([libraryAsset(), meme(), meme({ id: 'plain-video', matte: undefined })])
      for (const [id, volume] of [['pool-item', 1], ['meme', 0], ['plain-video', 1]] as const) {
        useEditor.setState({ project: { ...state().project, clips: [] } })
        place(id)
        expect(only().transform, id).toEqual(SMALL)
        expect(only().crop, id).toBeUndefined()
        expect(only().volume, id).toBe(volume)
      }
    })

    it(`${route}: a title card’s picture and a person’s own photo land as before`, () => {
      state().setAspect('16:9')
      const card = libraryAsset({ id: 'card', path: '/Users/stickers/3dit/titles/clip-1.png' })
      withAssets([card, ownPhoto()])
      for (const asset of [card, ownPhoto()]) {
        useEditor.setState({ project: { ...state().project, clips: [] } })
        place(asset.id)
        expect(only().transform, asset.id).toEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
        expect(only().crop, asset.id).toEqual(solveCrop(asset, ASPECTS['16:9']))
        expect(only().volume, asset.id).toBe(1)
      }
    })
  }

  it('dropped on the picture: no fill and no chip, while a person’s photo still gets both', async () => {
    withAssets([libraryAsset(), ownPhoto()])
    const setDropChip = vi.fn()
    const actions = { ...state(), project: () => state().project, setDropChip }
    await dropOnCanvas({ kind: 'media', file: RASTER, name: 'x', assetId: 'pool-item', mediaKind: 'image' }, actions)
    expect(only().transform).toEqual(SMALL)
    expect(setDropChip).not.toHaveBeenCalled()
    await dropOnCanvas({ kind: 'media', file: '/x', name: 'x', assetId: 'own', mediaKind: 'image' }, { ...actions, playhead: 500 })
    expect(setDropChip).toHaveBeenCalledTimes(1)
    expect(state().project.clips[1].transform.fit).toBe('cover')
  })
})
