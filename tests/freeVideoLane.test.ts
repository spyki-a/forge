import { describe, expect, it } from 'vitest'
import { freeVideoLane } from '@shared/automation/apply'
import { planReel, reelPhotos } from '@shared/automation/reel'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { MAX_TRACKS, buildTrack, emptyProject, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'

/*
 * The lane a reel maker lays its block on (POLISH.md Round 7, item 1), and the
 * photos a reel will use (item 8). Pure: no store.
 */

const clip = (id: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId: 'x', trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const video = (id: string, over: Partial<Track> = {}): Track => ({
  id, kind: 'video', name: id.toUpperCase(), muted: false, hidden: false, locked: false, ...over
})

function withClips(clips: Clip[], tracks?: Track[]): Project {
  const p = emptyProject()
  return { ...p, tracks: tracks ?? p.tracks, clips }
}

const from = (p: Project): Track => buildTrack(p, 'video')!

describe('freeVideoLane', () => {
  it('the build track when nothing is on it over the span, and the same project', () => {
    const p = withClips([clip('late', 'v1', 300, 30)])
    const lane = freeVideoLane(p, 0, 300, from(p))
    expect(lane?.track.id).toBe('v1')
    expect(lane?.project).toBe(p)
  })

  it('the next video track up when the first is busy over the span', () => {
    const p = withClips([clip('mine', 'v1', 100, 50)])
    const lane = freeVideoLane(p, 0, 300, from(p))
    expect(lane?.track.id).toBe('v2')
    expect(lane?.project).toBe(p)
  })

  it('a clip that only touches the span’s edge does not block it', () => {
    // One ends exactly at the start, one starts exactly at the end.
    const p = withClips([clip('before', 'v1', 0, 60), clip('after', 'v1', 360, 30)])
    expect(freeVideoLane(p, 60, 360, from(p))?.track.id).toBe('v1')
    // One frame into the span at either edge does.
    expect(freeVideoLane(withClips([clip('in', 'v1', 0, 61)]), 60, 360, from(p))?.track.id).toBe('v2')
    expect(freeVideoLane(withClips([clip('in', 'v1', 359, 5)]), 60, 360, from(p))?.track.id).toBe('v2')
  })

  it('adds one video track at the top when every lane is busy, named as the timeline names it, above the others and below the sound', () => {
    const p = withClips([clip('one', 'v1', 0, 300), clip('two', 'v2', 50, 10)])
    const lane = freeVideoLane(p, 0, 300, from(p))
    expect(lane).not.toBeNull()
    expect(lane!.project).not.toBe(p)
    expect(lane!.project.tracks).toHaveLength(p.tracks.length + 1)
    expect(lane!.track.name).toBe('V3')
    const kinds = lane!.project.tracks.map((t) => (t.id === lane!.track.id ? 'new' : t.kind))
    // The new lane is the last video track: drawn over the others, never among the audio tracks.
    expect(kinds).toEqual(['video', 'video', 'new', 'audio', 'audio'])
    // Nothing else of the project changed.
    expect(lane!.project.clips).toBe(p.clips)
  })

  it('null at the track ceiling, with every lane busy', () => {
    const tracks: Track[] = Array.from({ length: MAX_TRACKS }, (_, i) => video(`v${i + 1}`))
    const p = withClips(tracks.map((t) => clip(`c-${t.id}`, t.id, 0, 300)), tracks)
    expect(freeVideoLane(p, 0, 300, from(p))).toBeNull()
    // One lane free at the ceiling is still found: the ceiling only stops the adding.
    const oneFree = withClips(p.clips.filter((c) => c.trackId !== 'v7'), tracks)
    expect(freeVideoLane(oneFree, 0, 300, from(oneFree))?.track.id).toBe('v7')
  })

  it('skips a locked lane and the Director’s own lane, however empty, and never goes below the build track', () => {
    const tracks: Track[] = [
      video('below'),
      video('v1'),
      video('locked', { locked: true }),
      video('dir', { director: true }),
      video('free'),
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false }
    ]
    const p = withClips([clip('mine', 'v1', 0, 300)], tracks)
    // From v1 (the "below" lane is empty, but under the build track).
    const lane = freeVideoLane(p, 0, 300, tracks[1])
    expect(lane?.track.id).toBe('free')
  })

  it('skips a hidden lane, however empty: a hidden track is left out of the preview and the export', () => {
    const tracks: Track[] = [
      video('v1'),
      video('hid', { hidden: true }),
      video('free'),
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false }
    ]
    const p = withClips([clip('mine', 'v1', 0, 300)], tracks)
    expect(freeVideoLane(p, 0, 300, tracks[0])?.track.id).toBe('free')
    // A hidden build track is passed over too.
    const hiddenFrom: Track[] = [video('v1', { hidden: true }), video('v2'), tracks[3]]
    expect(freeVideoLane(withClips([], hiddenFrom), 0, 300, hiddenFrom[0])?.track.id).toBe('v2')
    // With only the hidden lane above a busy V1, a new lane is added rather than the hidden one used.
    const onlyHidden: Track[] = [video('v1'), video('v2', { hidden: true }), tracks[3]]
    const grown = freeVideoLane(withClips([clip('mine', 'v1', 0, 300)], onlyHidden), 0, 300, onlyHidden[0])
    expect(grown?.track.id).not.toBe('v2')
    expect(grown?.track.hidden).toBe(false)
    expect(grown?.project.tracks).toHaveLength(onlyHidden.length + 1)
  })
})

/* ------------------------------------------------------------------ reelPhotos */

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})

/** A steady 120 BPM over `durationMs`, as the harness bridge answers. */
function beats(durationMs: number): MusicAnalysis {
  const step = 500
  const at = Array.from({ length: Math.floor(durationMs / step) }, (_, i) => i * step)
  return {
    bpm: 120,
    beats: at,
    downbeats: at.filter((_, i) => i % 4 === 0),
    tiers: at.map((_, i) => (i % 16 >= 12 ? 3 : 2)),
    drops: [{ ms: Math.round(durationMs * 0.5), score: 0.9 }],
    buildups: [],
    sections: [0, Math.round(durationMs * 0.5)],
    durationMs,
    onsets: at,
    windowStartMs: 0
  } as unknown as MusicAnalysis
}

describe('reelPhotos', () => {
  const options = { fps: 30 }

  it('the distinct photos the plan uses, in first-use order: fewer cuts than photos leaves the rest out', () => {
    const images = Array.from({ length: 30 }, (_, i) => photo(`p${String(i).padStart(2, '0')}`))
    const analysis = beats(4000)
    const shots = planReel(images, analysis, options)
    // The case is real: fewer shots than photos.
    expect(shots.length).toBeGreaterThan(1)
    expect(shots.length).toBeLessThan(images.length)
    const used = reelPhotos(images, analysis, options)
    expect(used).toEqual(images.slice(0, shots.length).map((i) => i.id))
  })

  it('every photo once when the shots outnumber them, however they repeat', () => {
    const images = [photo('a'), photo('b'), photo('c')]
    const analysis = beats(20_000)
    expect(planReel(images, analysis, options).length).toBeGreaterThan(images.length)
    expect(reelPhotos(images, analysis, options)).toEqual(['a', 'b', 'c'])
  })

  it('is what the plan uses whatever depth the photos have: depth changes a shot’s move, never its picture', () => {
    const images = Array.from({ length: 12 }, (_, i) => photo(`q${i}`))
    const analysis = beats(3000)
    const used = reelPhotos(images, analysis, options)
    for (const parallaxAssets of [new Set<string>(), new Set(images.map((i) => i.id)), new Set(['q0', 'q3'])]) {
      const distinct = [...new Set(planReel(images, analysis, { ...options, parallaxAssets }).map((s) => s.assetId))]
      expect(distinct).toEqual(used)
    }
  })
})
