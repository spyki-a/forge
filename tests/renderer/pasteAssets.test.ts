import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deserializeProject, serializeProject } from '@shared/project'
import { DEFAULT_COLOR, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../../src/renderer/src/store'

/**
 * Paste and duplicate through the store, with a fake bridge: a self-drawn
 * clip's copy gets an asset of its OWN, its bake lands there, and editing the
 * copy leaves the original's record alone (shared/edit/recipes.ts
 * pasteClipboard; store.ts placeCopies).
 *
 * Before the fix the copy kept the source's `assetId`. The export rebakes
 * every generated card and repoints the record BY ASSET ID (exportBake.ts),
 * so with two clips over one record the last bake won and one card exported
 * with the other's picture.
 */

const renders: { clipId: string; color: string }[] = []

beforeEach(() => {
  renders.length = 0
  vi.stubGlobal('window', {
    forge: {
      // The colour card's picture: a file named by the CLIP, as main writes it.
      renderSolid: async (o: { color: string; opacity: number; width: number; height: number; clipId: string }) => {
        renders.push({ clipId: o.clipId, color: o.color })
        return `/baked/${o.clipId}.png`
      },
      placeAsset: async (file: string) => ({
        id: `asset-${file.split('/').pop()!.replace('.png', '')}`,
        path: file,
        name: 'Colour',
        kind: 'image' as const,
        durationFrames: 90,
        width: 1920,
        height: 1080,
        fps: null,
        hasVideo: true,
        hasAudio: false,
        size: 0
      })
    }
  })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()

describe('pasting a self-drawn clip', () => {
  it('gives the copy its own asset record, baked under the copy’s id', async () => {
    const original = (await state().addSolidClip('v1', 0))!
    expect(original).toBeTruthy()
    const before = state().project.clips.find((c) => c.id === original)!

    state().select(original)
    await state().duplicateSelection()

    const clips = state().project.clips
    expect(clips).toHaveLength(2)
    const copy = clips.find((c) => c.id !== original)!
    // Two clips, two records.
    expect(copy.assetId).not.toBe(before.assetId)
    const ids = state().project.assets.map((a) => a.id)
    expect(ids).toContain(before.assetId)
    expect(ids).toContain(copy.assetId)
    expect(new Set(ids).size).toBe(ids.length)
    // And the copy's bake was asked for under the COPY's id, not the source's.
    expect(renders.map((r) => r.clipId)).toContain(copy.id)
  })

  it('a pasted caption is one undo step: nothing is drawn for it, and one undo takes the copy away', async () => {
    // A track above for the caption, as the app has when one is added.
    const caption = (await state().addTextClip('v2', 0))!
    expect(caption).toBeTruthy()
    state().setText(caption, { content: 'Hello' })
    state().select(caption)
    const steps = state().past.length
    await state().duplicateSelection()
    const captions = state().project.clips.filter((c) => c.text)
    expect(captions).toHaveLength(2)
    expect(captions.map((c) => c.text!.content)).toEqual(['Hello', 'Hello'])
    // It used to be two: the paste, and a setText of nothing after it.
    expect(state().past.length).toBe(steps + 1)
    state().undo()
    expect(state().project.clips.filter((c) => c.text)).toHaveLength(1)
  })

  it('keeps the original untouched when the copy is edited', async () => {
    const original = (await state().addSolidClip('v1', 0))!
    state().select(original)
    await state().duplicateSelection()
    const copy = state().project.clips.find((c) => c.id !== original)!
    const originalAssetBefore = state().project.assets.find((a) => a.id === state().project.clips.find((c) => c.id === original)!.assetId)!

    renders.length = 0
    state().setSolid(copy.id, { color: '#ff0000' })
    // The picture is drawn once the control rests (docs/POLISH.md Round 3, item 11): wait for it.
    await vi.waitFor(() => expect(renders).toHaveLength(1))

    const after = state().project
    expect(after.clips.find((c) => c.id === copy.id)!.solid!.color).toBe('#ff0000')
    expect(after.clips.find((c) => c.id === original)!.solid!.color).toBe('#000000')
    // The edit rendered the copy's picture only, and the original's record is as it was.
    expect(renders).toEqual([{ clipId: copy.id, color: '#ff0000' }])
    expect(after.assets.find((a) => a.id === originalAssetBefore.id)).toEqual(originalAssetBefore)
  })
})

describe('pasting what has left the project since it was copied', () => {
  /** A project that holds together: it is saved, and opens again. */
  const opensAgain = () => deserializeProject(JSON.parse(JSON.stringify(serializeProject(state().project, { appVersion: '0' })))).project
  const photo: MediaAsset = { id: 'photo', path: '/x/a.jpg', name: 'a.jpg', kind: 'image', durationFrames: 90, width: 300, height: 400, fps: null, hasVideo: true, hasAudio: false, size: 5 }

  it('a photo removed from the project comes back with its clip, in the paste’s own undo step', async () => {
    state().update((p) => ({
      ...p,
      assets: [photo],
      clips: [{ id: 'c', assetId: 'photo', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR }]
    }))
    state().select('c')
    state().copySelection()
    state().removeAsset('photo')
    state().confirmRemoveAsset()
    expect([state().project.clips, state().project.assets]).toEqual([[], []])
    const steps = state().past.length
    await state().pasteClipboard()
    expect(state().project.clips.map((c) => c.assetId)).toEqual(['photo'])
    expect(state().project.assets).toEqual([photo])
    expect(opensAgain().clips).toHaveLength(1)
    // Pasted once more, it is the same file and not a second one, as the project has it by now.
    state().update((p) => ({ ...p, assets: p.assets.map((a) => ({ ...a, path: '/y/a.jpg' })) }))
    await state().pasteClipboard()
    expect(state().project.clips).toHaveLength(2)
    expect(state().project.assets).toEqual([{ ...photo, path: '/y/a.jpg' }])
    for (let i = 0; i < 3; i++) state().undo()
    expect([state().past.length, state().project.assets]).toEqual([steps, []])
  })

  it('words whose adding was undone come back with a record of their own, and only that one', async () => {
    const caption = (await state().addTextClip('v2', 0))!
    state().setText(caption, { content: 'Hello' })
    state().select(caption)
    state().copySelection()
    while (state().past.length > 0) state().undo()
    expect(state().project.assets).toEqual([])
    await state().pasteClipboard()
    const [copy] = opensAgain().clips
    expect(copy.text!.content).toBe('Hello')
    expect(state().project.assets.map((a) => a.id)).toEqual([copy.assetId])
  })
})
