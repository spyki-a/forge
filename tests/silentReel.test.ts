import { describe, expect, it } from 'vitest'
import { hasPropWord, hasTranscribedClip, planPropClips } from '@shared/automation/apply'
import { DEFAULT_CAPTION_STYLE } from '@shared/captions/style'
import { buildTimelineCaptions, captionSourceClip, captionTrack, captionedAt } from '@shared/captions/timeline'
import { captionThirds } from '@shared/reframe/freeSpace'
import { filesThere, talkClips, talkFiles, talkTrack } from '@shared/posters/talk'
import { REEL_RULE, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'

/*
 * The videos of a reel play under its song without a sound. A film whose words
 * were heard once is then no talk, gives no captions and brings no props:
 * nobody hears those words.
 */

const film = (id: string): MediaAsset => ({
  id, path: `/v/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: 900, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10
})
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** A piece of a reel, as Beat sync places it. */
const piece = (id: string, start: number, over: Partial<Clip> = {}): Clip =>
  clip(id, 'said', 'v1', start, 60, { muted: true, generatedBy: { rule: REEL_RULE, reason: 'on the beat' }, ...over })

const said = (assetId: string, words: string[]): Transcript => ({
  assetId, language: 'en', model: 'made', createdAt: 0,
  words: words.map((text, index) => ({ index, text, startMs: index * 400, endMs: index * 400 + 350, confidence: 1 })),
  segments: [{ id: 's0', text: words.join(' '), startMs: 0, endMs: words.length * 400, wordStart: 0, wordEnd: words.length - 1 }]
}) as unknown as Transcript

const project = (clips: Clip[]): Project => ({
  ...emptyProject(),
  assets: [film('said'), film('talk')],
  clips,
  transcripts: { said: said('said', ['money', 'is', 'here']), talk: said('talk', ['the', 'money', 'talks']) }
})
const money = [{ assetId: 'prop', file: 'p/money.png', name: 'money bag', tag: 'money', tags: ['money'] }] as unknown as Parameters<typeof planPropClips>[1]
const often = { perMinute: 20, cooldownMs: 0 } as Parameters<typeof planPropClips>[2]
const captions = (p: Project): string | null => buildTimelineCaptions(p, DEFAULT_CAPTION_STYLE, { width: 1080, height: 1920 })

describe('a silent piece of a reel says nothing', () => {
  const reel = project([piece('r0', 0), piece('r1', 60)])

  it('it is no talk, and has no captions', () => {
    expect(talkFiles(reel).size).toBe(0)
    expect(filesThere(reel)).toEqual([])
    expect(talkClips(reel)).toEqual([])
    expect(talkTrack(reel)).toBeNull()
    expect(captions(reel)).toBeNull()
    expect(captionSourceClip(reel, 10)).toBeNull()
    expect(captionedAt(reel, 10)).toBeNull()
  })

  it('it brings no props', () => {
    expect(hasTranscribedClip(reel)).toBe(false)
    expect(hasPropWord(reel, money)).toBe(false)
    expect(planPropClips(reel, money, often, 60)).toEqual([])
  })

  it('the talk on another track keeps its captions, though the reel is under it', () => {
    const both = project([piece('r0', 0), piece('r1', 60), clip('t', 'talk', 'v2', 0, 300)])
    const two: Project = { ...both, tracks: [both.tracks.find((t) => t.id === 'v1')!, { ...both.tracks.find((t) => t.id === 'v1')!, id: 'v2', name: 'V2' }, ...both.tracks.filter((t) => t.id !== 'v1' && t.id !== 'v2')] }
    expect(captionTrack(two)?.id).toBe('v2')
    expect(talkTrack(two)?.id).toBe('v2')
    expect([...talkFiles(two)]).toEqual(['talk'])
    expect(captions(two)?.toLowerCase()).toContain('talks')
    expect(captions(two)?.toLowerCase()).not.toContain('here')
  })

  it('and on the same track the captions are the talk’s alone, up to its own end', () => {
    // A transition laid the piece over the talk's last frames.
    const one = project([clip('t', 'talk', 'v1', 0, 60), piece('r0', 50)])
    expect(captionedAt(one, 55)?.clip.id).toBe('t')
    expect(captionedAt(one, 70)).toBeNull()
    expect(captions(one)?.toLowerCase()).not.toContain('here')
    expect(captionThirds(one, DEFAULT_CAPTION_STYLE, { width: 1080, height: 1920 }).map((t) => t.endFrame)).toEqual([60])
  })
})

describe('switched on again', () => {
  const heard = project([piece('r0', 0, { muted: undefined }), piece('r1', 60)])

  it('a piece counts like any other clip, and the ones beside it do not', () => {
    expect([...talkFiles(heard)]).toEqual(['said'])
    expect(talkClips(heard).map((c) => c.id)).toEqual(['r0'])
    expect(captions(heard)?.toLowerCase()).toContain('money')
    expect(planPropClips(heard, money, often, 60)).toHaveLength(1)
  })
})

describe('a clip somebody muted by hand', () => {
  it('is the talk still, and keeps its captions; but it brings no props', () => {
    const muted = project([clip('t', 'talk', 'v1', 0, 300, { muted: true })])
    expect([...talkFiles(muted)]).toEqual(['talk'])
    expect(captions(muted)?.toLowerCase()).toContain('talks')
    expect(hasTranscribedClip(muted)).toBe(false)
    expect(planPropClips(muted, money, often, 60)).toEqual([])
  })
})
