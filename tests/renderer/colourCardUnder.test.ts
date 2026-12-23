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
        name: file.split('/').pop()!,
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

describe('+ Colour with a colour', () => {
  /** Every ask for a picture, in order. */
  function watched(): Record<string, unknown>[] {
    const asked: Record<string, unknown>[] = []
    const forge = (window as unknown as { forge: { renderSolid: (o: { clipId: string }) => Promise<string> } }).forge
    const draw = forge.renderSolid
    forge.renderSolid = (o) => {
      asked.push({ ...o })
      return draw(o)
    }
    return asked
  }

  it('lands under the words in that colour, its picture asked for once and already in it, in one undo step', async () => {
    footage()
    // A shape of its own, so width and height cannot be taken for each other.
    useEditor.setState({ project: { ...state().project, settings: { ...state().project.settings, width: 1080, height: 1920 } } })
    const words = (await state().addTextClip('v1', 0))!
    const before = state().project
    const steps = state().past.length
    const asked = watched()

    const card = (await state().addSolidClip(topVideo(), 0, { color: '#0f1f47' }))!
    const placed = state().project.clips.find((c) => c.id === card)!
    const wordsTrack = state().project.clips.find((c) => c.id === words)!.trackId
    expect(videoIds().indexOf(placed.trackId)).toBeLessThan(videoIds().indexOf(wordsTrack))
    expect(videoIds().indexOf(placed.trackId)).toBeGreaterThan(videoIds().indexOf('v1'))
    expect(placed.solid).toEqual({ color: '#0f1f47', opacity: 1, version: 1 })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ color: '#0f1f47', opacity: 1, clipId: card, width: 1080, height: 1920 })
    expect(state().project.assets.find((a) => a.id === placed.assetId)!.name).toBe('Colour')
    expect(state().past.length).toBe(steps + 1)

    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.tracks).toEqual(before.tracks)
    expect(state().project.assets).toEqual(before.assets)
  })

  it('lands a mixed shade already mixed: one picture asked for, one undo step, and only a mix’s own fields kept', async () => {
    footage()
    const words = (await state().addTextClip('v1', 0))!
    const before = state().project
    const steps = state().past.length
    const asked = watched()
    // A card of the tile's list has a name beside its colours, and an angle may be written past a turn.
    const dusk = { id: 'dusk', name: 'Dusk', color: '#3b1d6e', gradient: { to: '#ffb35c', via: '#d6457a', angle: 450, name: 'Dusk' } }

    const card = (await state().addSolidClip(topVideo(), 0, dusk))!
    const placed = state().project.clips.find((c) => c.id === card)!
    const gradient = { to: '#ffb35c', via: '#d6457a', angle: 90 }
    expect(placed.solid).toStrictEqual({ color: '#3b1d6e', opacity: 1, version: 1, gradient })
    const wordsTrack = state().project.clips.find((c) => c.id === words)!.trackId
    expect(videoIds().indexOf(placed.trackId)).toBeLessThan(videoIds().indexOf(wordsTrack))
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ color: '#3b1d6e', opacity: 1, clipId: card, gradient })
    expect(state().past.length).toBe(steps + 1)

    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.assets).toEqual(before.assets)
  })

  it('a bad mix leaves the card flat with no gradient key, and a bad first colour is no look at all', async () => {
    const asked = watched()
    const flat = (await state().addSolidClip('v2', 0, { color: '#0f1f47', gradient: { to: 'red', angle: 45 } }))!
    expect(state().project.clips.find((c) => c.id === flat)!.solid).toStrictEqual({ color: '#0f1f47', opacity: 1, version: 1 })
    const black = (await state().addSolidClip('v2', 0, { color: 'navy', gradient: { to: '#ffb35c', angle: 45 } }))!
    expect(state().project.clips.find((c) => c.id === black)!.solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
    expect(asked.map((o) => 'gradient' in o)).toEqual([false, false])
  })

  it('keeps of a colour only its colour: the saved card has the three fields it always had', async () => {
    const navy = { id: 'navy', name: 'Navy', color: '#0f1f47' }
    const card = (await state().addSolidClip('v2', 0, navy))!
    expect(state().project.clips.find((c) => c.id === card)!.solid).toStrictEqual({ color: '#0f1f47', opacity: 1, version: 1 })
  })

  it('adds nothing on a locked track, asks for no picture, and says why', async () => {
    useEditor.setState({ project: { ...state().project, tracks: state().project.tracks.map((t) => (t.id === 'v2' ? { ...t, locked: true } : t)) } })
    const before = state().project
    const asked = watched()
    expect(await state().addSolidClip('v2', 0, { color: '#0f1f47' })).toBeNull()
    expect(asked).toEqual([])
    expect(state().project).toBe(before)
    expect(state().notices.map((n) => n.text)).toContain('Pick a video track for a colour card')
  })

  it('takes what is not #rrggbb for no colour at all: today’s black card', async () => {
    for (const color of ['navy', '#fff', '#0f1f4780', '#0f1f4g', '', ' #0f1f47', 'url(#x)']) {
      useEditor.setState(useEditor.getInitialState())
      const asked = watched()
      const card = (await state().addSolidClip('v2', 0, { color }))!
      expect(state().project.clips.find((c) => c.id === card)!.solid, color).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
      expect(asked[0].color, color).toBe('#000000')
    }
  })
})
