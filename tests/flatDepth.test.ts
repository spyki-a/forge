import { describe, expect, it } from 'vitest'
import type { Clip, Project } from '@shared/timeline'
import { countFlatDepth, flatDepthNote } from '@shared/project/flatDepth'
import { parallaxBakeFor, wantsPlanes } from '@shared/render/plan'

/*
 * Round 1, item 13: depth layers are kept on the computer that baked them.
 * Opened elsewhere, project:open drops the bakes (ipc.ts) and the page says,
 * once, how many photos' depth moves now play flat.
 */

const clip = (over: Partial<Clip>): Clip => ({ id: 'c', assetId: 'photo-1', trackId: 't', start: 0, duration: 90, ...over }) as Clip

describe('which clips draw a photo’s depth planes (wantsPlanes, pulled out of parallaxBakeFor)', () => {
  it('a depth move, an anchored shake and either half of a text-behind pair do; a plain move does not', () => {
    expect(wantsPlanes(clip({ motion: { kind: 'parallax' } as Clip['motion'] }))).toBe(true)
    expect(wantsPlanes(clip({ motion: { kind: 'shake', anchor: 'subject' } as Clip['motion'] }))).toBe(true)
    expect(wantsPlanes(clip({ planes: 'front' }))).toBe(true)
    expect(wantsPlanes(clip({ planes: 'background' }))).toBe(true)
    expect(wantsPlanes(clip({ motion: { kind: 'kenburns' } as Clip['motion'] }))).toBe(false)
    expect(wantsPlanes(clip({ motion: { kind: 'shake' } as Clip['motion'] }))).toBe(false)
    expect(wantsPlanes(clip({}))).toBe(false)
  })

  it('parallaxBakeFor still answers by it', () => {
    const bake = { separated: true, layers: [{ file: '/a.png', depth: 0 }, { file: '/b.png', depth: 1 }], width: 10, height: 10 }
    const project = { parallax: { 'photo-1': bake } } as unknown as Project
    expect(parallaxBakeFor(project, clip({ motion: { kind: 'parallax' } as Clip['motion'] }))).toBe(bake)
    expect(parallaxBakeFor(project, clip({ motion: { kind: 'kenburns' } as Clip['motion'] }))).toBeNull()
  })
})

describe('what dropping the bakes did (countFlatDepth)', () => {
  it('counts each photo once, however many of its clips move in depth', () => {
    const clips = [
      clip({ id: 'a', assetId: 'p1', motion: { kind: 'parallax' } as Clip['motion'] }),
      clip({ id: 'b', assetId: 'p1', motion: { kind: 'parallax' } as Clip['motion'] }),
      clip({ id: 'c', assetId: 'p2', motion: { kind: 'shake', anchor: 'subject' } as Clip['motion'] })
    ]
    expect(countFlatDepth({ clips }, ['p1', 'p2'])).toEqual({ flatDepth: 2, behindLost: false })
  })

  it('a dropped bake no clip draws as depth counts for nothing (a Beat sync bake under a plain move)', () => {
    const clips = [clip({ assetId: 'p1', motion: { kind: 'kenburns' } as Clip['motion'] })]
    expect(countFlatDepth({ clips }, ['p1'])).toEqual({ flatDepth: 0, behindLost: false })
  })

  it('a depth clip whose bake was not dropped counts for nothing', () => {
    const clips = [clip({ assetId: 'kept', motion: { kind: 'parallax' } as Clip['motion'] })]
    expect(countFlatDepth({ clips }, ['other'])).toEqual({ flatDepth: 0, behindLost: false })
  })

  it('the front of a text-behind pair marks the text as covered', () => {
    const clips = [clip({ id: 'bg', assetId: 'p1', planes: 'background' }), clip({ id: 'fr', assetId: 'p1', planes: 'front' })]
    expect(countFlatDepth({ clips }, ['p1'])).toEqual({ flatDepth: 1, behindLost: true })
    expect(countFlatDepth({ clips: [clips[0]] }, ['p1']).behindLost).toBe(false)
  })
})

describe('the notice after an Open (flatDepthNote)', () => {
  it('one photo, and several', () => {
    expect(flatDepthNote(1)).toBe(
      'Depth layers for 1 photo are not on this computer, so its depth move plays flat. Build the reel again with Depth parallax on to bake it here.'
    )
    expect(flatDepthNote(4)).toBe(
      'Depth layers for 4 photos are not on this computer, so their depth moves play flat. Build the reel again with Depth parallax on to bake them here.'
    )
  })

  it('says the text behind the subject is covered only when it is', () => {
    expect(flatDepthNote(1, true)).toMatch(/ Until then, text put behind the subject is hidden by the photo\.$/)
    expect(flatDepthNote(1, false)).not.toContain('behind the subject')
  })

  it('nothing when no depth move turned flat', () => {
    expect(flatDepthNote(0)).toBeNull()
    expect(flatDepthNote(undefined)).toBeNull()
  })
})
