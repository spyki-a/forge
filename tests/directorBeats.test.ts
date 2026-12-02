import { describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { RECIPES, PRODUCT_REVEAL } from '@shared/director/recipes'
import { isMusical, rhythmGrid } from '@shared/director/rhythm'
import { BEATS_NEED_HELPER_NOTE, BEATS_NOTES, BEATS_UNREAD_NOTE, NO_BEATS_NOTE, beatsFor, gridsFor, musicFor } from '@shared/director/run'

/**
 * No beats is not no ad (docs/BETA.md R1, docs/PLAN.md §9's "no sidecar" and
 * "no music" rows). `beatsFor` is how Direct asks for the beats: never an
 * error, and the note whenever the song gave nothing to cut on. With no
 * analysis, `gridsFor` is the recipe's own tempo — every recipe's — bounded
 * by the music's window as it is with beats.
 */

const fps = 30

function project(seconds = 20): Project {
  const song: MediaAsset = {
    id: 'song', path: '/Users/someone/Music/song.m4a', name: 'song.m4a', kind: 'audio', durationFrames: 60 * fps, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 10
  }
  const music: Clip = {
    id: 'm', assetId: 'song', trackId: 'a1', start: 15, duration: seconds * fps, inPoint: 2 * fps, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const empty = emptyProject()
  return { ...empty, settings: { ...empty.settings, fps }, assets: [song], clips: [music] }
}

const analysis = (over: Partial<MusicAnalysis> = {}): MusicAnalysis => {
  const beats = Array.from({ length: 40 }, (_, i) => i * 500)
  return { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 1), drops: [], buildups: [], sections: [], durationMs: 20_000, ...over }
}

describe('isMusical — the one test of whether a song gives beats', () => {
  it('two beats and a tempo, nothing less', () => {
    expect(isMusical(analysis())).toBe(true)
    expect(isMusical(null)).toBe(false)
    expect(isMusical(undefined)).toBe(false)
    expect(isMusical(analysis({ beats: [] }))).toBe(false)
    expect(isMusical(analysis({ beats: [500] }))).toBe(false)
    expect(isMusical(analysis({ bpm: 0 }))).toBe(false)
  })

  it('is what rhythmGrid decides by: a one-beat answer is cut at the tempo given', () => {
    const grid = rhythmGrid(analysis({ beats: [500], bpm: 133 }), { fps, seconds: 12, tempo: 100 })
    expect(grid.beatFrames).toBeCloseTo((60 * fps) / 100, 5)
  })
})

describe('beatsFor — asked once, never an error', () => {
  const music = (): ReturnType<typeof musicFor> => musicFor(project())

  it('no song: nothing asked, nothing said', async () => {
    let asked = 0
    const out = await beatsFor(null, async () => {
      asked++
      return analysis()
    })
    expect(out).toEqual({ analysis: null, note: null })
    expect(asked).toBe(0)
  })

  it('asks for the part of the file the clip plays', async () => {
    const seen: { path: string; range: { startMs: number; endMs: number } }[] = []
    const out = await beatsFor(music(), async (path, range) => {
      seen.push({ path, range })
      return analysis()
    })
    expect(seen).toEqual([{ path: '/Users/someone/Music/song.m4a', range: { startMs: 2000, endMs: 22_000 } }])
    expect(out.note).toBeNull()
    expect(out.analysis!.bpm).toBe(120)
  })

  // The whole-group review: a failed ask read nothing, so it must not say the song has no beats.
  it('an ask that rejects gives no analysis and the unread note — not the error, and not "none were found"', async () => {
    const out = await beatsFor(music(), async () => {
      throw new Error("Error invoking remote method 'audio:beats': Error: The AI helper is not installed (/Users/someone/x)")
    })
    expect(out).toEqual({ analysis: null, note: BEATS_UNREAD_NOTE })
  })

  it('with the AI helper not installed, the unread note is the install line', async () => {
    const out = await beatsFor(
      music(),
      async () => {
        throw new Error('The AI helper is not installed')
      },
      { helperAbsent: true }
    )
    expect(out).toEqual({ analysis: null, note: BEATS_NEED_HELPER_NOTE })
    expect(BEATS_NEED_HELPER_NOTE).toMatch(/Install it in Settings/)
    expect(BEATS_UNREAD_NOTE).not.toMatch(/install/i)
  })

  it('an ask that throws before it answers is the same', async () => {
    const out = await beatsFor(music(), () => {
      throw new Error('window.forge.analyseBeats is not a function')
    })
    expect(out).toEqual({ analysis: null, note: BEATS_UNREAD_NOTE })
  })

  it('a song that was read is never given the install line, even with the helper said absent', async () => {
    const out = await beatsFor(music(), async () => analysis({ beats: [] }), { helperAbsent: true })
    expect(out).toEqual({ analysis: null, note: NO_BEATS_NOTE })
  })

  it('an answer with no beats, one beat, or no tempo gives the note too', async () => {
    for (const over of [{ beats: [] }, { beats: [700] }, { bpm: 0 }]) {
      const out = await beatsFor(music(), async () => analysis(over))
      expect(out, JSON.stringify(over)).toEqual({ analysis: null, note: NO_BEATS_NOTE })
    }
  })

  it('the notes are plain words, three different lines', () => {
    for (const note of BEATS_NOTES) expect(note).not.toMatch(/sidecar|grid|IPC|invoke|exit code|null|undefined|JSON|slot|fallback|Error/i)
    expect(new Set(BEATS_NOTES).size).toBe(3)
    expect(BEATS_NOTES).toEqual(expect.arrayContaining([NO_BEATS_NOTE, BEATS_UNREAD_NOTE, BEATS_NEED_HELPER_NOTE]))
  })
})

describe('with music and no analysis, the ad is cut at the recipe’s own tempo', () => {
  it('every recipe’s tempo, from where the music starts, inside the music’s window', () => {
    const p = project(10)
    const grids = gridsFor(p, musicFor(p), null, 30)
    for (const recipe of RECIPES) {
      const grid = grids(recipe)
      // The tempo taken is the recipe's (BETA.md R1: "assert the tempo it takes").
      expect(grid.beatFrames, recipe.id).toBeCloseTo((60 * fps) / recipe.tempo, 5)
      expect(grid.start, recipe.id).toBe(15)
      // Bounded by the 10 s music window, not the 30 s asked for.
      expect(grid.end - grid.start, recipe.id).toBeLessThanOrEqual(10 * fps)
      expect(grid.end - grid.start, recipe.id).toBeGreaterThan(10 * fps - grid.beatFrames - 1)
      // An even grid: every step one beat, to the frame.
      for (let i = 1; i < grid.beats.length; i++) expect(Math.abs(grid.beats[i] - grid.beats[i - 1] - grid.beatFrames), `${recipe.id} beat ${i}`).toBeLessThanOrEqual(1)
      expect(grid.structural.size).toBe(0)
    }
  })

  it('the product reveal at 100 BPM: eighteen frames a beat at 30 fps', () => {
    const p = project()
    expect(gridsFor(p, musicFor(p), null, 12)(PRODUCT_REVEAL).beatFrames).toBeCloseTo(18, 5)
  })
})
