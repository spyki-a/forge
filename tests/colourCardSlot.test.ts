import { describe, expect, it } from 'vitest'
import { MAX_TRACKS, addTrack, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { cardSlot } from '@shared/edit/recipes'

/*
 * Round 5 item 4: + Colour after + Text. The card is for words to sit on, so
 * it goes UNDER the overlays already at that moment and over the footage
 * (`cardSlot`), where it used to climb over the words as black.
 */

const clip = (id: string, trackId: string, extra: Partial<Clip> = {}): Clip => ({
  id,
  assetId: `asset-${id}`,
  trackId,
  start: 0,
  duration: 90,
  inPoint: 0,
  volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...extra
})

const asset = (id: string, library?: true): MediaAsset => ({
  id,
  path: `/media/${id}.png`,
  name: id,
  kind: 'image',
  durationFrames: 90,
  width: 1920,
  height: 1080,
  fps: null,
  hasVideo: true,
  hasAudio: false,
  size: 0,
  ...(library ? { library } : {})
})

const TEXT = { text: { content: 'Hello', version: 1 } } as unknown as Partial<Clip>

/** Footage on v1 and whatever is given on top, in a fresh project (v1 under v2). */
function project(clips: Clip[], assets: MediaAsset[] = []): Project {
  const p = emptyProject()
  return { ...p, clips, assets: [asset('asset-shot'), ...assets] }
}

const videoIds = (p: Project): string[] => p.tracks.filter((t) => t.kind === 'video').map((t) => t.id)

describe('cardSlot: where a new colour card goes', () => {
  it('is null when nothing is drawn over the picture at that moment', () => {
    expect(cardSlot(project([clip('shot', 'v1')]), 0, 90)).toBeNull()
    expect(cardSlot(emptyProject(), 0, 90)).toBeNull()
  })

  it('makes a track directly under the words when no lane between them and the footage is free', () => {
    const p = project([clip('shot', 'v1'), clip('words', 'v2', TEXT)])
    const slot = cardSlot(p, 30, 90)!
    expect(slot).not.toBeNull()
    expect(slot.start).toBe(30)
    const order = videoIds(slot.project)
    expect(order).toHaveLength(3)
    expect(order.indexOf(slot.trackId)).toBe(order.indexOf('v2') - 1)
    expect(order.indexOf(slot.trackId)).toBeGreaterThan(order.indexOf('v1'))
    // Video still ahead of audio.
    const kinds = slot.project.tracks.map((t) => t.kind)
    expect(kinds.indexOf('audio')).toBeGreaterThan(kinds.lastIndexOf('video'))
  })

  it('takes a free lane between the footage and the words, and makes none', () => {
    const p = addTrack(project([clip('shot', 'v1'), clip('words', 'v2', TEXT)]), 'video', { below: 'v2' })
    const middle = videoIds(p)[1]
    const slot = cardSlot(p, 0, 90)!
    expect(slot.trackId).toBe(middle)
    expect(slot.project).toBe(p)
  })

  it('counts a Library sticker as something to go under', () => {
    const p = project([clip('shot', 'v1'), clip('sticker', 'v2')], [asset('asset-sticker', true)])
    const slot = cardSlot(p, 0, 90)!
    const order = videoIds(slot.project)
    expect(order.indexOf(slot.trackId)).toBe(order.indexOf('v2') - 1)
  })

  it('goes under the LOWEST of two overlays on different tracks', () => {
    const base = addTrack(project([clip('shot', 'v1'), clip('words', 'v2', TEXT)]), 'video')
    const v3 = videoIds(base)[2]
    const p = { ...base, clips: [...base.clips, clip('title', v3, { title: { template: 'titles/t.svg', texts: [], version: 1 } })] }
    const slot = cardSlot(p, 0, 90)!
    const order = videoIds(slot.project)
    expect(order.indexOf(slot.trackId)).toBe(order.indexOf('v2') - 1)
    expect(order.indexOf(slot.trackId)).toBeLessThan(order.indexOf(v3))
  })

  it('does not count a colour card or an adjustment layer as an overlay, though both are the app’s own stills', () => {
    const solid = clip('card', 'v2', { solid: { color: '#000000', opacity: 1, version: 1 } })
    const grade = clip('grade', 'v2', { adjustment: true })
    expect(cardSlot(project([clip('shot', 'v1'), solid], [asset('asset-card', true)]), 0, 90)).toBeNull()
    expect(cardSlot(project([clip('shot', 'v1'), grade], [asset('asset-grade', true)]), 0, 90)).toBeNull()
  })

  it('only looks at the moment the card is for', () => {
    const p = project([clip('shot', 'v1', { duration: 300 }), clip('words', 'v2', { ...TEXT, start: 200 })])
    expect(cardSlot(p, 0, 90)).toBeNull()
    expect(cardSlot(p, 150, 90)).not.toBeNull()
  })

  it('never uses a locked lane: it makes a track under the words instead', () => {
    const grown = addTrack(project([clip('shot', 'v1'), clip('words', 'v2', TEXT)]), 'video', { below: 'v2' })
    const middle = videoIds(grown)[1]
    const p = { ...grown, tracks: grown.tracks.map((t) => (t.id === middle ? { ...t, locked: true } : t)) }
    const slot = cardSlot(p, 0, 90)!
    expect(slot.trackId).not.toBe(middle)
    const order = videoIds(slot.project)
    expect(order.indexOf(slot.trackId)).toBe(order.indexOf('v2') - 1)
  })

  for (const [flag, value] of [['hidden', true], ['director', true]] as const) {
    it(`never uses a ${flag} lane: it makes a track under the words instead`, () => {
      // A hidden lane draws nothing (render/plan.ts), so a card there would never be seen; a Director lane is the ad's backdrop.
      const grown = addTrack(project([clip('shot', 'v1'), clip('words', 'v2', TEXT)]), 'video', { below: 'v2' })
      const middle = videoIds(grown)[1]
      const p = { ...grown, tracks: grown.tracks.map((t) => (t.id === middle ? { ...t, [flag]: value } : t)) }
      const slot = cardSlot(p, 0, 90)!
      expect(slot.trackId).not.toBe(middle)
      const order = videoIds(slot.project)
      expect(order.indexOf(slot.trackId)).toBe(order.indexOf('v2') - 1)
    })
  }

  it('is null at the track limit with no lane free, so the card lands as it always did', () => {
    let p = project([clip('shot', 'v1'), clip('words', 'v2', TEXT)])
    while (p.tracks.length < MAX_TRACKS) p = addTrack(p, 'video')
    expect(cardSlot(p, 0, 90)).toBeNull()
  })

  it('under words on the bottom track, makes the new bottom track', () => {
    const p = project([clip('words', 'v1', TEXT)])
    const slot = cardSlot(p, 0, 90)!
    expect(videoIds(slot.project)[0]).toBe(slot.trackId)
  })
})

describe('addTrack', () => {
  it('still adds at the top and the bottom as before', () => {
    const top = addTrack(emptyProject(), 'video')
    expect(videoIds(top).slice(0, 2)).toEqual(['v1', 'v2'])
    expect(top.tracks.filter((t) => t.kind === 'video').map((t) => t.name)).toEqual(['V1', 'V2', 'V3'])
    const bottom = addTrack(emptyProject(), 'video', 'bottom')
    expect(videoIds(bottom).slice(1)).toEqual(['v1', 'v2'])
  })

  it('puts a track directly under the one named, and adds nothing for a track that is not there', () => {
    const p = addTrack(emptyProject(), 'video', { below: 'v2' })
    const ids = videoIds(p)
    expect(ids[0]).toBe('v1')
    expect(ids[2]).toBe('v2')
    expect(ids).toHaveLength(3)
    const kinds = p.tracks.map((t) => t.kind)
    expect(kinds.indexOf('audio')).toBeGreaterThan(kinds.lastIndexOf('video'))
    const none = emptyProject()
    expect(addTrack(none, 'video', { below: 'nowhere' })).toBe(none)
    expect(addTrack(none, 'video', { below: 'a1' })).toBe(none)
    let full = emptyProject()
    while (full.tracks.length < MAX_TRACKS) full = addTrack(full, 'video')
    expect(addTrack(full, 'video', { below: 'v2' })).toBe(full)
  })
})
