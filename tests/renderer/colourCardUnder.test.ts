import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditor } from '../../src/renderer/src/store'
import type { Clip } from '@shared/timeline'

/*
 * Round 5 item 4, through the real store with a fake bridge (the pattern of
 * pasteAssets.test.ts): + Text, then + Colour. The card used to climb over
 * the words as solid black (stackOverlay climbs UP and adds a track on top);
 * now it lands under them and over the footage, in one undo step, still
 * black and opaque (the session's decision: the placement is the fix).
 */

beforeEach(() => {
  vi.stubGlobal('window', {
    forge: {
      renderSolid: async (o: { clipId: string }) => `/baked/${o.clipId}.png`,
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
const videoIds = (): string[] => state().project.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
const topVideo = (): string => videoIds().at(-1)!

/** A clip of footage on v1, as a person's shot would be. */
function footage(): void {
  const shot: Clip = {
    id: 'shot',
    assetId: 'asset-shot',
    trackId: 'v1',
    start: 0,
    duration: 300,
    inPoint: 0,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  useEditor.setState({
    project: {
      ...state().project,
      assets: [
        ...state().project.assets,
        { id: 'asset-shot', path: '/media/shot.mp4', name: 'shot', kind: 'video', durationFrames: 300, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
      ],
      clips: [shot]
    },
    past: []
  })
}

describe('+ Colour after + Text', () => {
  it('lands the card under the words and over the footage, black and opaque, in one undo step that also takes the track it made', async () => {
    footage()
    const words = (await state().addTextClip('v1', 0))!
    const textTrack = state().project.clips.find((c) => c.id === words)!.trackId
    expect(textTrack).toBe('v2')
    const tracksBefore = state().project.tracks.length
    const pastBefore = state().past.length

    const card = (await state().addSolidClip(topVideo(), 0))!
    const placed = state().project.clips.find((c) => c.id === card)!
    const order = videoIds()
    expect(order.indexOf(placed.trackId)).toBeLessThan(order.indexOf(textTrack))
    expect(order.indexOf(placed.trackId)).toBeGreaterThan(order.indexOf('v1'))
    expect(placed.start).toBe(0)
    expect(placed.solid).toEqual({ color: '#000000', opacity: 1, version: 1 })
    // The words keep their track, still the top one.
    expect(state().project.clips.find((c) => c.id === words)!.trackId).toBe(textTrack)
    expect(topVideo()).toBe(textTrack)
    expect(state().project.tracks.length).toBe(tracksBefore + 1)
    expect(state().past.length).toBe(pastBefore + 1)

    state().undo()
    expect(state().project.clips.some((c) => c.id === card)).toBe(false)
    expect(state().project.tracks.length).toBe(tracksBefore)
    expect(state().project.clips.some((c) => c.id === words)).toBe(true)
  })

  it('with nothing over the picture, lands exactly where it always did: the asked track, at the playhead', async () => {
    footage()
    const card = (await state().addSolidClip('v2', 45))!
    const placed = state().project.clips.find((c) => c.id === card)!
    expect(placed.trackId).toBe('v2')
    expect(placed.start).toBe(45)
    expect(state().project.tracks.length).toBe(4)
    expect(placed.solid).toEqual({ color: '#000000', opacity: 1, version: 1 })
  })
})
