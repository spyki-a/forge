import { describe, expect, it } from 'vitest'
import {
  addTransition,
  anchorTransition,
  emptyProject,
  removeTransition,
  type Clip,
  type MediaAsset,
  type Project
} from '@shared/timeline'
import { hasHeadroom as bestClipsHeadroom } from '@shared/bestclips/transitions'
import { hasHeadroom } from '@shared/timeline'
import { canAnchor, clearHandTransition, handTransition, tailRoom } from '@shared/edit/recipes'
import { deserializeProject, serializeProject } from '@shared/project'
import { sanitizeProject } from '@shared/project/sanitize'

/*
 * Round 4 of the fine-tuning, item 11 (docs/POLISH.md 4.11): a transition put
 * on by hand moved only its own track, leaving titles and music behind. Where
 * the clip before has the room, it now plays longer and nothing moves on any
 * track (`handTransition`), its Length stops at that room, and Cut gives the
 * room back and moves nothing (`clearHandTransition`). Without the room, and
 * for every transition not marked `anchored` (an automation's, an older
 * project's), it is exactly today's `addTransition` and `removeTransition`.
 */

const asset = (id: string, kind: MediaAsset['kind'], durationFrames: number, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/media/${id}`, name: id, kind, durationFrames, width: kind === 'audio' ? null : 1920, height: kind === 'audio' ? null : 1080,
  fps: 30, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 1, ...over
})

const clip = (id: string, assetId: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

const ASSETS = [
  asset('photo', 'image', 150),
  // 200 frames of film: a clip of its first 100 has 100 more after its out point.
  asset('film', 'video', 200),
  asset('song', 'audio', 900),
  asset('card', 'image', 300),
  asset('seq', 'image', 300, { frames: { pattern: '/media/seq/%05d.png', count: 20 } })
]

/** A on V1 then B on V1 at A's end, a title on V2 over the cut and music on A1. */
function edit(first: Partial<Clip> & { assetId?: string } = {}): Project {
  const { assetId = 'photo', ...over } = first
  return {
    ...emptyProject('hand'),
    assets: ASSETS,
    clips: [
      clip('A', assetId, 'v1', 0, 100, over),
      clip('B', 'photo', 'v1', 100, 100),
      clip('C', 'photo', 'v1', 200, 60),
      clip('T', 'card', 'v2', 150, 40, { solid: { color: '#ffffff', opacity: 1, version: 1 } }),
      clip('M', 'song', 'a1', 0, 600)
    ]
  }
}

const at = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!
const starts = (p: Project): Record<string, number> => Object.fromEntries(p.clips.map((c) => [c.id, c.start]))

describe('the room at a clip’s tail', () => {
  it('is any amount for a still, a colour card or a held frame, none for a run of frames or a ramp', () => {
    const p = edit()
    expect(tailRoom(p, at(p, 'A'))).toBe(Infinity)
    expect(tailRoom(p, clip('x', 'card', 'v1', 0, 30, { solid: { color: '#000000', opacity: 1, version: 1 } }))).toBe(Infinity)
    expect(tailRoom(p, clip('x', 'seq', 'v1', 0, 30))).toBe(0)
    expect(tailRoom(p, clip('x', 'card', 'v1', 0, 30, { paper: {} as Clip['paper'] }))).toBe(0)
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 30, { ramp: { from: 1, to: 2 } }))).toBe(0)
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 30, { hold: true, inPoint: 199 }))).toBe(Infinity)
  })

  it('is the footage left in the file for a video, at its speed, by the Best clips rule', () => {
    const p = edit()
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 100))).toBe(100)
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 100, { inPoint: 50 }))).toBe(50)
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 200))).toBe(0)
    // At 2× a hundred timeline frames read 200 source frames: the file is used up.
    expect(tailRoom(p, clip('x', 'film', 'v1', 0, 50, { speed: 2 }))).toBe(50)
    const twice = clip('x', 'film', 'v1', 0, 50, { speed: 2 })
    const film = ASSETS[1]
    expect(hasHeadroom(twice, film, 50)).toBe(true)
    expect(hasHeadroom(twice, film, 51)).toBe(false)
  })

  it('is read by Best clips from the timeline, moved and not copied', () => {
    expect(bestClipsHeadroom).toBe(hasHeadroom)
  })
})

describe('whether a hand transition can take its overlap from the clip before', () => {
  it('can after a photo, or a video with the footage, that ends where this clip starts', () => {
    expect(canAnchor(edit(), at(edit(), 'B'), 14)).toBe(true)
    const film = edit({ assetId: 'film' })
    expect(canAnchor(film, at(film, 'B'), 14)).toBe(true)
  })

  it('cannot after a video at its file’s end, a ramp, a gap or a stack', () => {
    const end = edit({ assetId: 'film', inPoint: 100 })
    expect(canAnchor(end, at(end, 'B'), 14)).toBe(false)
    const short = edit({ assetId: 'film', inPoint: 90 })
    expect(canAnchor(short, at(short, 'B'), 14)).toBe(false)
    expect(canAnchor(short, at(short, 'B'), 10)).toBe(true)
    const ramped = edit({ assetId: 'film', ramp: { from: 1, to: 0.5 } })
    expect(canAnchor(ramped, at(ramped, 'B'), 14)).toBe(false)
    const gap = edit({ duration: 90 })
    expect(canAnchor(gap, at(gap, 'B'), 14)).toBe(false)
    const stack = edit({ duration: 110 })
    expect(canAnchor(stack, at(stack, 'B'), 14)).toBe(false)
  })
})

describe('a transition put on by hand', () => {
  it('moves no clip on any track when the clip before has the room: it plays longer by the overlap', () => {
    const before = edit({ assetId: 'film' })
    const after = handTransition(before, 'B', 'dissolve', 14)
    expect(starts(after)).toEqual(starts(before))
    expect(at(after, 'T').start).toBe(150)
    expect(at(after, 'M').start).toBe(0)
    expect(at(after, 'A').duration).toBe(114)
    expect(at(after, 'B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 14, anchored: true })
  })

  it('stops its Length at the footage, and back down returns every start and length', () => {
    // 20 frames of film after A's out point.
    const before = edit({ assetId: 'film', inPoint: 80 })
    let p = before
    const seen: number[] = []
    for (const frames of [14, 18, 25, 40, 30, 10, 3]) {
      p = handTransition(p, 'B', 'dissolve', frames)
      // Inside the one drag the incoming clip never moves: the two ways never mix.
      expect(starts(p), `length ${frames}`).toEqual(starts(before))
      seen.push(at(p, 'B').transitionIn!.durationFrames)
      expect(at(p, 'A').duration, `length ${frames}`).toBe(100 + at(p, 'B').transitionIn!.durationFrames)
    }
    expect(seen).toEqual([14, 18, 20, 20, 20, 10, 3])
    expect(clearHandTransition(p, 'B')).toEqual(before)
  })

  it('Cut gives the overlap back to the clip before and moves nothing', () => {
    const before = edit()
    const cut = clearHandTransition(handTransition(handTransition(before, 'B', 'slide-left', 9), 'B', 'dissolve', 22), 'B')
    expect(cut).toEqual(before)
  })

  it('without the room, closes the track up exactly as today, and Cut is today’s round trip', () => {
    const before = edit({ assetId: 'film', inPoint: 100 })
    let p = before
    for (const frames of [14, 20, 8]) {
      const next = handTransition(p, 'B', 'dissolve', frames)
      expect(next).toEqual(addTransition(p, 'B', 'dissolve', frames))
      // Inside the drag the clip before never grows: the two ways never mix.
      expect(at(next, 'A').duration).toBe(100)
      p = next
    }
    expect(at(p, 'B').transitionIn?.anchored).toBeUndefined()
    expect(at(p, 'B').start).toBe(92)
    expect(at(p, 'T').start).toBe(150)
    expect(clearHandTransition(p, 'B')).toEqual(removeTransition(p, 'B'))
    expect(clearHandTransition(p, 'B')).toEqual(before)
  })

  it('leaves an unmarked transition (an automation’s, an older project’s) to today’s rules', () => {
    // An automation anchors without the mark: a hand Length change and Cut behave as they did.
    const placed = anchorTransition(edit(), 'B', 'dissolve', 10)
    expect(at(placed, 'B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 10 })
    expect(handTransition(placed, 'B', 'dissolve', 16)).toEqual(addTransition(placed, 'B', 'dissolve', 16))
    expect(clearHandTransition(placed, 'B')).toEqual(removeTransition(placed, 'B'))
  })

  it('a layered clip with nothing before it on its track gains the transition where it sits', () => {
    const before = edit()
    const after = handTransition(before, 'T', 'dissolve', 10)
    expect(starts(after)).toEqual(starts(before))
    expect(at(after, 'T').transitionIn).toEqual({ id: 'dissolve', durationFrames: 10 })
    expect(clearHandTransition(after, 'T')).toEqual(before)
  })
})

describe('the anchored mark in the project file', () => {
  it('survives the sanitizer, and a save and an open', () => {
    const p = handTransition(edit(), 'B', 'dissolve', 14)
    const file = JSON.parse(JSON.stringify(serializeProject(p, { appVersion: '0.1.0', now: new Date(0) })))
    const opened = deserializeProject(file).project
    expect(at(opened, 'B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 14, anchored: true })
    // Cut after the open still gives the overlap back.
    expect(at(clearHandTransition(opened, 'B'), 'A').duration).toBe(100)
  })

  it('is a flag that is true or absent: anything else is taken off', () => {
    const raw = JSON.parse(JSON.stringify(handTransition(edit(), 'B', 'dissolve', 14)))
    raw.clips.find((c: { id: string }) => c.id === 'B').transitionIn.anchored = 'yes'
    const safe = sanitizeProject(raw) as unknown as Project
    expect(at(safe, 'B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 14 })
  })
})
