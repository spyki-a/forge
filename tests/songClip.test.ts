import { describe, expect, it } from 'vitest'
import { songClip, songClipIds, songMuted } from '@shared/edit/song'
import { PROP_SOUND_RULE, emptyProject, type Clip, type HalfPart, type MediaAsset, type Project } from '@shared/timeline'

/*
 * Which clip is the song (src/shared/edit/song.ts): the one rule Beat sync, One
 * photo, the grid, the film strips and the Director build to.
 */

const asset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/m/${id}`, name: id, kind: 'audio', durationFrames: 900, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1, ...over
})
const half = (id: string, part: HalfPart, fromMs = 0, of = 'song'): MediaAsset => asset(id, { half: { of, part, fromMs } })
const clip = (id: string, assetId: string, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'a1', start: 0, duration: 300, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const project = (clips: Clip[]): Project => ({
  ...emptyProject(),
  assets: [asset('song'), asset('other'), asset('silent', { hasAudio: false }), asset('talk', { kind: 'video', hasVideo: true }), half('v', 'vocals'), half('m', 'music'), half('v90', 'vocals', 90_000), half('vx', 'vocals', 0, 'other')],
  clips
})

describe('the song on the timeline', () => {
  it('is the first clip on an audio track whose file has sound', () => {
    expect(songClip(project([clip('t', 'talk', { trackId: 'v1' }), clip('s', 'silent'), clip('a', 'song', { trackId: 'a2', start: 500 }), clip('b', 'other')]))?.id).toBe('a')
    expect(songClip(project([]))).toBeUndefined()
    // The lifted sound of a video counts, as it did.
    expect(songClip(project([clip('t', 'talk')]))?.id).toBe('t')
  })

  it('is never a sound that came with something on screen, though it was there first', () => {
    const tick = clip('tick', 'other', { trackId: 'a2', forGraphic: 'chart' })
    expect(songClip(project([tick, clip('s', 'song')]))?.id).toBe('s')
    expect(songClip(project([tick]))).toBeUndefined()
    // Nor is a prop's sound that was copied alone and follows nothing.
    expect(songClip(project([clip('shutter', 'other', { generatedBy: { rule: PROP_SOUND_RULE, reason: 'comes with the camera' } }), clip('s', 'song')]))?.id).toBe('s')
    // Muted, it is not the song that is muted either.
    expect(songMuted(project([{ ...tick, muted: true }]))).toBe(false)
    expect(songMuted(project([{ ...tick, muted: true }, clip('s', 'song', { muted: true })]))).toBe(true)
  })

  it('is not muted, and is not the Vocals of a split song; its Music is', () => {
    expect(songClip(project([clip('quiet', 'song', { muted: true }), clip('next', 'other')]))?.id).toBe('next')
    expect(songClip(project([clip('quiet', 'song', { muted: true }), clip('sung', 'v'), clip('played', 'm')]))?.id).toBe('played')
    expect(songClip(project([clip('sung', 'v')]))).toBeUndefined()
  })

  it('counts a song turned down to nothing: its level is a level, and Mute is the flag', () => {
    expect(songClip(project([clip('low', 'song', { volume: 0 })]))?.id).toBe('low')
  })
})

describe('a Music half whose lane is muted', () => {
  const off = (clips: Clip[]): Project => {
    const p = project(clips)
    return { ...p, tracks: p.tracks.map((t) => (t.id === 'a2' ? { ...t, muted: true } : t)) }
  }

  it('gives way to the song added in its place, wherever it stands in the clips', () => {
    const split = [clip('talk', 'talk', { trackId: 'v1', audioDetached: true }), clip('played', 'm', { trackId: 'a2' }), clip('sung', 'v', { trackId: 'a2' })]
    expect(songClip(off([...split, clip('new', 'other')]))?.id).toBe('new')
    // With no other song it is the one there is, as any song on a muted lane is.
    expect(songClip(off(split))?.id).toBe('played')
  })

  it('and only it: a whole song on a muted lane is still the song, not the next sound after it', () => {
    expect(songClip(off([clip('song', 'song', { trackId: 'a2' }), clip('spoken', 'other')]))?.id).toBe('song')
  })
})

describe('what ends, ducks and falls silent with it', () => {
  const quiet = clip('quiet', 'song', { muted: true })
  const parts = [quiet, clip('m', 'm'), clip('v', 'v', { trackId: 'a2' })]
  const ids = (p: Project, id: string): { all: string[]; heard: string[] } => {
    const { all, heard } = songClipIds(p, id)
    return { all: [...all], heard: [...heard] }
  }

  it('all three clips of a split song from any one of them; heard, the two that are', () => {
    for (const id of ['quiet', 'm', 'v']) expect(ids(project(parts), id), id).toEqual({ all: ['quiet', 'm', 'v'], heard: ['m', 'v'] })
    // Unmuted, it plays with them, and ducks with them.
    expect(ids(project([clip('quiet', 'song'), ...parts.slice(1)]), 'm').heard).toEqual(['quiet', 'm', 'v'])
  })

  it('of a part of a long recording too, where a half begins later in the file', () => {
    // 100 s into the file; its halves begin at 90 s.
    const p = project([{ ...quiet, inPoint: 3000 }, clip('v', 'v90', { inPoint: 300 })])
    expect(ids(p, 'v').all).toEqual(['quiet', 'v'])
    expect(ids(project([{ ...quiet, inPoint: 300 }, clip('v', 'v90', { inPoint: 300 })]), 'v').all).toEqual(['v'])
  })

  it('never a clip that was moved, is at another place in the file, or is of another song; nor the picture the sound was split from', () => {
    const others = [clip('moved', 'v', { start: 10 }), clip('later', 'v', { inPoint: 10 }), clip('stretch', 'v90'), clip('song', 'vx'), clip('film', 'song', { trackId: 'v1', audioDetached: true })]
    expect(ids(project([clip('m', 'm'), ...others]), 'm').all).toEqual(['m'])
  })

  it('a song that was never split is alone, muted or not, twice over itself or not, and so is a clip that is not there', () => {
    const p = project([clip('a', 'other'), clip('b', 'other', { trackId: 'a2' }), clip('v', 'v')])
    expect(ids(p, 'a')).toEqual({ all: ['a'], heard: ['a'] })
    expect(ids(project([clip('a', 'other', { muted: true })]), 'a')).toEqual({ all: ['a'], heard: ['a'] })
    expect(ids(p, 'gone')).toEqual({ all: ['gone'], heard: ['gone'] })
  })
})
