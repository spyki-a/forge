import { describe, expect, it } from 'vitest'
import { clipEnd, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { barMs, fitBeats, type SongBeats } from '@shared/bestclips/beatFit'
import { layMusic, musicClips } from '@shared/bestclips/music'
import { CARD_TRANSITION_ID, laneJoins } from '@shared/bestclips/transitions'

/*
 * The clip maker's lane 4, piece 3, its pure half (shared/bestclips/beatFit.ts):
 * the song slid (never the cuts) by at most one bar so that its beats fall on
 * the joins of the clips Clip it blended. Every beat list is made up.
 */

const FPS = 30
/** A steady tempo: a beat every `stepMs` from 0 to `ms`, every fourth one a downbeat (as the helper infers them). */
function steady(bpm: number, ms: number, phase = 0): SongBeats {
  const step = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t < ms; t += step) beats.push(Math.round(t))
  // Every fourth, written out: not BEATS_PER_BAR, the constant under test, so the fixture does not move with a mutation.
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === phase) }
}

/** Distance (ms) from a song moment to the nearest of a steady 120 BPM's beats, worked out by hand: every 500 ms. */
const offBeat120 = (songMs: number): number => Math.abs(songMs - Math.round(songMs / 500) * 500)

describe('the bar', () => {
  it('is the downbeats’ usual spacing, else four beats at the tempo, else unknown', () => {
    expect(barMs(steady(120, 20_000))).toBe(2000)
    expect(barMs({ bpm: 90, beats: [0, 667], downbeats: [] })).toBeCloseTo(2666.67, 1)
    expect(barMs({ bpm: 0, beats: [0, 500], downbeats: [0] })).toBeNull()
  })

  it('is the MEDIAN of uneven downbeat gaps, not the largest or the smallest', () => {
    // Gaps 2000, 2000, 3000: the median 2000. MUTATION (the largest gap): 3000.
    expect(barMs({ bpm: 0, beats: [], downbeats: [0, 2000, 4000, 7000] })).toBe(2000)
    // Gaps 1000, 2000, 2000 (given out of order): 2000. The smallest would be 1000.
    expect(barMs({ bpm: 0, beats: [], downbeats: [5000, 0, 3000, 2000] })).toBe(2000)
  })
})

describe('fitting the song’s beat to the cuts (fitBeats)', () => {
  const long = 120 * FPS // a song longer than any span here: no repeat

  it('one join: the song slid so a beat lands on it exactly, and on a DOWNBEAT when a downbeat fits as well', () => {
    // A beat every 15 frames, a downbeat every 60. The join at frame 37: a slide of 8 puts it on the beat at
    // song frame 45, and a slide of 23 on the downbeat at song frame 60. Both are exact.
    const fit = fitBeats({ beats: steady(120, 120_000), joins: [37], fps: FPS, songFrames: long, start: 0, end: 300 })!
    // MUTATION (no downbeat preference): the smallest exact slide, 8.
    expect(fit.slide).toBe(23)
    expect(fit.distancesMs).toEqual([0])
    expect(fit.worstMs).toBe(0)
  })

  it('several joins: no slide within a bar fits better than the one chosen (worked out by hand)', () => {
    const joins = [37, 57, 131, 200]
    const fit = fitBeats({ beats: steady(120, 120_000), joins, fps: FPS, songFrames: long, start: 0, end: 300 })!
    const total = (slide: number): number => joins.reduce((sum, j) => sum + offBeat120(((j + slide) * 1000) / FPS), 0)
    for (let slide = 0; slide <= 60; slide++) expect(total(fit.slide), `slide ${slide}`).toBeLessThanOrEqual(total(slide) + 1000 / FPS)
    // And what it reports is what it chose.
    expect(fit.distancesMs.map((d) => Math.round(d))).toEqual(joins.map((j) => Math.round(offBeat120(((j + fit.slide) * 1000) / FPS))))
    expect(fit.worstMs).toBe(Math.max(...fit.distancesMs))
  })

  it('exact cases worked by hand (30 fps, 120 BPM: a beat every 15 frames, a downbeat every 60)', () => {
    const beats = steady(120, 120_000)
    // Two joins a bar and a half apart (frames 30 and 120): slide 0 puts both on beats (song frames 30 and 120), and
    // every slide that puts both on a beat puts exactly one on a downbeat, so the tie goes to the smaller slide.
    expect(fitBeats({ beats, joins: [30, 120], fps: FPS, songFrames: long, start: 0, end: 300 })).toEqual({ slide: 0, distancesMs: [0, 0], worstMs: 0 })
    // Joins 7 frames apart (100 and 107): no slide puts both on beats 15 frames apart. Slide 13 puts 107 on the
    // downbeat at song frame 120 and leaves 100 at 113, 7 frames (233.333 ms) from 120.
    expect(fitBeats({ beats, joins: [100, 107], fps: FPS, songFrames: long, start: 0, end: 300 })).toEqual({ slide: 13, distancesMs: [233.333, 0], worstMs: 233.333 })
    // A first beat 400 ms in (song frame 12), then every 500 ms, downbeats every 2 s from it: the join at frame 2
    // lands on the first beat (a downbeat) with a slide of 10.
    const late: SongBeats = { bpm: 120, beats: [400, 900, 1400, 1900, 2400], downbeats: [400, 2400] }
    expect(fitBeats({ beats: late, joins: [2], fps: FPS, songFrames: long, start: 0, end: 300 })?.slide).toBe(10)
  })

  it('a bar that is not a whole number of frames: never past it (120 BPM at 29.97 fps, a bar of 59.94 frames)', () => {
    // One beat only, at 3 s: the join at frame 0 wants as far as it can go. MUTATION (rounded): 60, 2002 ms, past the bar.
    const fit = fitBeats({ beats: { bpm: 120, beats: [3000], downbeats: [] }, joins: [0], fps: 29.97, songFrames: long, start: 0, end: 300 })!
    expect(fit.slide).toBe(59)
    expect((fit.slide * 1000) / 29.97).toBeLessThanOrEqual(2000)
  })

  it('a song too short to repeat is never slid shorter: where the music ends does not move', () => {
    // 50 frames (under 2 s: laid once, no repeat) under a 300-frame span. A slide of 40 would put the join at frame 20
    // on the downbeat at song frame 60, but leave only 10 frames of song. MUTATION (no such check): 40.
    const fit = fitBeats({ beats: steady(120, 120_000), joins: [20], fps: FPS, songFrames: 50, start: 0, end: 300 })!
    expect(fit.slide).toBe(0)
    expect(fit.distancesMs[0]).toBeCloseTo(166.667, 2)
    // A join past where that song ends has no music under it: nothing to fit.
    expect(fitBeats({ beats: steady(120, 120_000), joins: [100], fps: FPS, songFrames: 50, start: 0, end: 300 })).toBeNull()
  })

  it('never slides more than one bar, even when a later beat would fit better', () => {
    // One beat only, at 3 s (frame 90): a join at frame 0 would want a slide of 90. A bar is 2 s (60 frames) at 120 BPM.
    const fit = fitBeats({ beats: { bpm: 120, beats: [3000], downbeats: [] }, joins: [0], fps: FPS, songFrames: long, start: 0, end: 300 })!
    // MUTATION (the cap at two bars): 90.
    expect(fit.slide).toBe(60)
    expect(fit.distancesMs[0]).toBeCloseTo(1000, 2)
  })

  it('a join in a REPEAT of a short song is fitted where the repeat plays it (the repeat starts again from the song’s start)', () => {
    // A 4 s song under 20 s of clips: repeats. Fitted through the very clips layMusic lays with the slide chosen.
    const songFrames = 4 * FPS
    const joins = [100, 205, 333, 470]
    const beats: SongBeats = { bpm: 120, beats: [130, 1170, 2300, 3610], downbeats: [130] }
    const fit = fitBeats({ beats, joins, fps: FPS, songFrames, start: 0, end: 600 })!
    const asset: Pick<MediaAsset, 'id' | 'durationFrames'> = { id: 'song', durationFrames: songFrames }
    const base = emptyProject()
    const p: Project = {
      ...base,
      settings: { ...base.settings, fps: FPS },
      clips: [{ id: 'card1', assetId: 'talk', trackId: 'v1', start: 0, duration: 600, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }]
    }
    let n = 0
    const laid = musicClips(layMusic(p, { asset, placed: ['card1'], slide: fit.slide, newId: () => `m${++n}` }).project)
    expect(laid.length).toBeGreaterThan(2)
    // MUTATION (every join read in the first clip, as if the song never repeated): these distances differ.
    joins.forEach((j, i) => {
      const playing = [...laid].reverse().find((c) => c.start <= j && j < clipEnd(c))!
      const songMs = ((playing.inPoint + j - playing.start) * 1000) / FPS
      const near = Math.min(...beats.beats.map((b) => Math.abs(b - songMs)))
      expect(fit.distancesMs[i], `join ${j}`).toBeCloseTo(near, 2)
    })
  })

  it('nothing to fit: no beats, no bar, or no join inside the song’s span', () => {
    const args = { fps: FPS, songFrames: long, start: 100, end: 300 }
    expect(fitBeats({ ...args, beats: { bpm: 120, beats: [], downbeats: [] }, joins: [150] })).toBeNull()
    expect(fitBeats({ ...args, beats: { bpm: 0, beats: [0, 500], downbeats: [] }, joins: [150] })).toBeNull()
    expect(fitBeats({ ...args, beats: steady(120, 60_000), joins: [50, 300] })).toBeNull()
    expect(fitBeats({ ...args, beats: steady(120, 60_000), joins: [] })).toBeNull()
  })
})

describe('the joins of this lane (laneJoins)', () => {
  const clip = (over: Partial<Clip> & Pick<Clip, 'id' | 'start' | 'duration'>): Clip => ({
    assetId: 'talk', trackId: 'v1', inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  })

  it('the middle frame of each blend between two clips a card placed; a cut, another transition, or the owner’s clip is not one', () => {
    const base = emptyProject()
    const p: Project = {
      ...base,
      clips: [
        clip({ id: 'own', start: 0, duration: 100 }),
        clip({ id: 'a', start: 100, duration: 110 }),
        clip({ id: 'b', start: 200, duration: 100, transitionIn: { id: CARD_TRANSITION_ID, durationFrames: 10 } }),
        clip({ id: 'c', start: 300, duration: 100 }),
        clip({ id: 'd', start: 395, duration: 100, transitionIn: { id: 'slide-left', durationFrames: 5 } }),
        clip({ id: 'e', start: 495, duration: 100 })
      ]
    }
    expect(laneJoins(p, ['a', 'b', 'c', 'd', 'e'])).toEqual([205])
    // The clip before not a card's: not this lane's join.
    expect(laneJoins(p, ['b', 'c'])).toEqual([])
  })
})
