import { describe, expect, it } from 'vitest'
import { PACES, planPieces, type SongPiece, type SongPlan } from '@shared/automation/beatCuts'
import { fillPieces, longestPiece, ownStep, secondsToShow, tooShortFor, type ReelItem } from '@shared/automation/reelMoments'
import type { ReelPace } from '@shared/timeline'
import { SETS, anyFiles, dislikes, madeSong, makeReel, outOfOrder, photo, readFiles, video, type FileAsked } from './madeReels'

/*
 * Which file and which moment each piece of a reel shows. Most of this is not
 * held to a list of moments but to what a person would dislike, counted over
 * many made-up songs and files (madeReels.ts).
 */

const PACE_NAMES = Object.keys(PACES) as ReelPace[]
const SONGS = [
  { seconds: 30, bpm: 88 },
  { seconds: 60, bpm: 132 },
  { seconds: 15, bpm: 120 },
  { seconds: 45, bpm: 174, from: 7.5 },
  { seconds: 66, sure: 0.1 },
  { seconds: 20, sure: 0 },
  { seconds: 48, bpm: 70, stopsMs: 40_000 }
]
const RATES = [30, 24, 25, 29.97, 50, 60]

/** What cannot be helped, and is no fault: a file due last whose only picture has just been on, and a clip no place of the song leaves a piece short enough for. */
const MAY_BE: Record<string, RegExp> = {
  'one photo and one video of 10 s': /^another file last/,
  'three videos, 14 s together': /^another file last/,
  'ten videos': /^another file last/,
  'one long take among clips of 1.5 s': /^(a video that is not in the film|files left out)/
}

describe('a reel a person would not dislike', () => {
  for (const pace of PACE_NAMES) {
    it(`${pace}: every set of files, over songs with a beat and without one`, () => {
      const wrong: string[] = []
      let films = 0
      let excused = 0
      for (const [s, song] of SONGS.entries()) {
        const fps = RATES[s % RATES.length]
        for (const [name, files] of Object.entries(SETS)) {
          films++
          for (const what of dislikes(makeReel(madeSong({ ...song, seed: s + 1 }), readFiles(files, fps, s), fps, pace))) {
            if (MAY_BE[name]?.test(what)) excused++
            else wrong.push(`${song.seconds} s, ${fps}: ${name}: ${what}`)
          }
        }
      }
      expect(wrong).toEqual([])
      // It stays the rare case it is.
      expect(excused / films).toBeLessThan(0.05)
    })
  }

  it('four minutes, too', () => {
    const song = madeSong({ seconds: 240, bpm: 111 })
    for (const name of ['forty short videos', 'a hundred photos and three videos', 'an edited film of 24 shots', 'one long take']) {
      expect(dislikes(makeReel(song, readFiles(SETS[name], 30), 30, 'fast')), name).toEqual([])
    }
  })

  it('and whatever files there are: no gap, no cut inside a piece, no end passed, no photo twice running', () => {
    const wrong: string[] = []
    for (let seed = 1; seed <= 60; seed++) {
      const [song, fps, pace] = [SONGS[seed % SONGS.length], RATES[seed % RATES.length], PACE_NAMES[seed % 3]]
      const found = dislikes(makeReel(madeSong({ ...song, seed }), readFiles(anyFiles(seed), fps, seed), fps, pace))
      wrong.push(...found.filter((what) => !/^(the same short video|a video that is not|another file|videos that gave way|files left out)/.test(what)).map((what) => `${seed}: ${what}`))
    }
    expect(wrong).toEqual([])
  })
})

const reelOf = (files: FileAsked[], pace: ReelPace, seconds = 30, fps = 30) => makeReel(madeSong({ seconds, bpm: 120 }), readFiles(files, fps), fps, pace)
const names = (files: FileAsked[], pace: ReelPace, seconds = 30): string[] => reelOf(files, pace, seconds).reel.moments.map((m) => m.assetId)

describe('there is a film as long as one file can be used (V11)', () => {
  const only: Record<string, FileAsked[]> = {
    'clips of 3 s': SETS['twenty clips of 3 s'],
    'clips of 1.3 s': SETS['ten clips of 1.3 s'],
    'an edited film of short shots': SETS['an edited film of shots of 1 to 2.4 s'],
    'one clip of 0.4 s': [video('A', 0.4)]
  }
  for (const [name, files] of Object.entries(only)) {
    it(`only ${name}`, () => {
      for (const pace of PACE_NAMES) {
        for (const seconds of [30, 60]) {
          const { reel, plan } = reelOf(files, pace, seconds)
          expect(reel.moments.length, `${pace} ${seconds}`).toBeGreaterThanOrEqual(plan.pieces.length)
          expect(reel.moments.reduce((sum, m) => sum + m.frames, 0)).toBe(seconds * 30)
        }
      }
    })
  }

  it('the shortest piece is no longer than the longest moment allows twice', () => {
    const files = readFiles([video('A', 1.3)], 30)
    const { least, files: short } = tooShortFor(files, { fps: 30, pace: 'calm' })
    expect(short).toEqual([])
    expect(least).toBeCloseTo((39 - 1) / 2.1 / 30, 5)
    // With a longer one beside it the pace's own shortest counts, and this one is too short.
    expect(tooShortFor(readFiles([video('A', 1.3), video('B', 20)], 30), { fps: 30, pace: 'calm' })).toEqual({ files: ['A'], least: 1.5 })
  })

  it('at the two ends of a file 0.4 s are left out only as far as 2.6 s stay', () => {
    const shown = (seconds: number): number => secondsToShow(readFiles([video('A', seconds)], 30), { fps: 30, pace: 'normal' })
    expect(shown(2.5)).toBeCloseTo(2.5 - 1 / 30, 3)
    expect(shown(3)).toBeCloseTo(2.6, 3)
    expect(shown(3.2)).toBeCloseTo(2.6, 3)
    expect(shown(10)).toBeCloseTo(9.2, 3)
  })
})

describe('a photo beside a video (V12)', () => {
  it('one photo and one long video: the video carries the film, and the photo is never twice running', () => {
    for (const pace of PACE_NAMES) {
      const shown = names(SETS['one photo and one video of 2 min'], pace, 60)
      const photos = shown.filter((id) => id === 'p').length
      expect(photos).toBeGreaterThan(0)
      expect(photos).toBeLessThan(shown.length / 3)
      expect(shown.some((id, i) => id === 'p' && shown[i - 1] === 'p')).toBe(false)
    }
  })

  it('and with a video of 10 s they take turns, once it was all shown', () => {
    const shown = names(SETS['one photo and one video of 10 s'], 'normal', 60)
    expect(shown.some((id, i) => id === 'p' && shown[i - 1] === 'p')).toBe(false)
    expect(shown.filter((id) => id === 'p').length).toBeGreaterThan(shown.length / 7)
  })

  it('a photo waits for its next turn while there is another picture', () => {
    const shown = names([photo('p'), video('A', 60), photo('q'), video('B', 60)], 'fast', 60)
    const at = shown.flatMap((id, i) => (id === 'p' ? [i] : []))
    expect(Math.min(...at.slice(1).map((i, k) => i - at[k]))).toBeGreaterThan(6)
  })

  it('and where every photo has to come again, none does within six pieces, nor the last one just before the end', () => {
    const photos = (n: number, from = 0): FileAsked[] => Array.from({ length: n }, (_, i) => photo(`p${from + i}`))
    const sets = [[...photos(7), video('A', 3)], [video('A', 5), ...photos(8), video('B', 5)], [...photos(4), video('A', 6), ...photos(3, 4)], [...photos(12), video('A', 4), video('B', 4)]]
    for (const [s, files] of sets.entries()) {
      for (const pace of ['normal', 'fast'] as const) {
        for (const seconds of [30, 60, 90]) {
          const shown = names(files, pace, seconds)
          const apart = shown.flatMap((id, i) => (id.startsWith('p') && shown.lastIndexOf(id, i - 1) >= 0 && i > 0 ? [i - shown.lastIndexOf(id, i - 1)] : []))
          expect(Math.min(...apart, 99), `${s} ${pace} ${seconds}: ${shown.join(' ')}`).toBeGreaterThanOrEqual(6)
        }
      }
    }
  })
})

describe('more files than pieces (V13)', () => {
  it('the videos stay, and the photos are thinned out evenly', () => {
    for (const name of ['a hundred photos and three videos', 'sixty photos with five videos in the middle']) {
      for (const pace of PACE_NAMES) {
        const { files, reel } = reelOf(SETS[name], pace, 30)
        for (const file of files) if (file.kind === 'video') expect(reel.used, `${name} ${pace}`).toContain(file.assetId)
        const photos = files.filter((f) => f.kind === 'photo').map((f) => f.assetId)
        const places = reel.used.flatMap((id) => (photos.includes(id) ? [photos.indexOf(id)] : []))
        const gaps = places.slice(1).map((p, i) => p - places[i])
        expect(Math.max(...gaps) - Math.min(...gaps), `${name} ${pace}`).toBeLessThanOrEqual(3)
      }
    }
  })

  it('of forty videos as many as there are pieces, the first first and the last last', () => {
    const { reel } = reelOf(SETS['forty short videos'], 'normal', 60)
    expect(reel.moments.length).toBeLessThan(40)
    expect(reel.used).toHaveLength(reel.moments.length)
    expect(reel.moments[0].assetId).toBe('v0')
    expect(reel.moments.at(-1)!.assetId).toBe('v39')
  })
})

describe('the person’s order', () => {
  it('ten videos long enough are shown the first time in the order of their numbers', () => {
    const files = Array.from({ length: 10 }, (_, i) => video(`v${i}`, 12))
    for (const pace of PACE_NAMES) {
      const made = makeReel(madeSong({ seconds: 60, bpm: 120 }), readFiles(files, 30), 30, pace)
      expect(outOfOrder(made), pace).toBe(0)
      expect(made.reel.moments[0].assetId).toBe('v0')
      expect(made.reel.moments.at(-1)!.assetId).toBe('v9')
    }
  })
})

describe('side by side', () => {
  it('no file opens the film twice while others wait, and where there are seven of them hardly ever one follows itself', () => {
    const files = [video('A', 6, 14), photo('p'), video('B', 9), photo('q'), photo('r'), video('C', 12), video('D', 4)]
    let [pieces, pairs] = [0, 0]
    for (const [s, song] of SONGS.entries()) {
      for (const pace of PACE_NAMES) {
        const shown = makeReel(madeSong({ ...song, seed: s + 7 }), readFiles(files, 30, s), 30, pace).reel.moments.map((m) => m.assetId)
        expect(shown[1], `${song.seconds} ${pace}`).not.toBe(shown[0])
        pieces += shown.length
        pairs += shown.filter((id, i) => id === shown[i - 1]).length
      }
    }
    expect(pairs / pieces).toBeLessThan(0.05)
  })
})

describe('the moments of a video', () => {
  it('no piece holds a cut of the video’s own, nor stands within two frames of one', () => {
    const files: ReelItem[] = [{ assetId: 'A', kind: 'video', frames: 600, cuts: [180, 405] }]
    for (const pace of PACE_NAMES) {
      const plan = planPieces(madeSong({ seconds: 15, bpm: 120 }), { fps: 30, frames: 450, pace, speed: 1, longest: longestPiece(files, { fps: 30, pace }) })
      const { moments } = fillPieces(files, plan, { fps: 30, pace })
      for (const m of moments) for (const cut of [180, 405]) expect(cut >= m.inPoint + m.frames + 2 || cut <= m.inPoint - 2, `${pace} ${m.inPoint}`).toBe(true)
    }
  })

  it('one take goes forward in even steps, and never the same twice', () => {
    const { reel } = reelOf([video('A', 60)], 'normal', 30)
    const { moments } = reel
    const free = moments.slice(1).map((m, i) => m.inPoint - moments[i].inPoint - moments[i].frames)
    expect(Math.min(...free)).toBeGreaterThan(0)
    expect(Math.max(...free) - Math.min(...free)).toBeLessThanOrEqual(6)
    expect(reel.again).toBe(0)
  })

  it('what was shown already comes closer, or the cut could not be seen', () => {
    const { reel } = reelOf([video('A', 5)], 'normal', 48)
    expect(reel.again).toBeGreaterThan(5)
    for (const [i, m] of reel.moments.entries()) if (i > 0) expect(m.reframed !== reel.moments[i - 1].reframed || Math.abs(m.inPoint - reel.moments[i - 1].inPoint) >= m.frames, String(i)).toBe(true)
  })
})

describe('a moment begins on a frame of the file’s own (V34)', () => {
  it('where the two rates meet often enough', () => {
    expect([24, 25, 30, 50, 60, 120].map((own) => ownStep(own, 30))).toEqual([5, 6, 1, 3, 1, 1])
    expect([24, 25, 30, 60].map((own) => ownStep(own, 60))).toEqual([5, 12, 2, 1])
  })
  it('and not at all where they never do, or once a second', () => {
    expect([29.97, 59.94, 23.976].map((own) => ownStep(own, 30))).toEqual([1, 1, 1])
    expect([ownStep(25, 24), ownStep(24, 25), ownStep(null, 30), ownStep(0, 30)]).toEqual([1, 1, 1, 1])
  })
  it('every in-point of a 24 fps video in a 30 fps film', () => {
    const files = readFiles([{ id: 'A', shots: [40], fps: 24 }, { id: 'B', shots: [30], fps: 25 }], 30)
    const { moments } = makeReel(madeSong({ seconds: 30 }), files, 30, 'normal').reel
    expect(new Set(moments.map((m) => m.inPoint % (m.assetId === 'A' ? 5 : 6)))).toEqual(new Set([0]))
  })
})

describe('a song that gives one way only', () => {
  it('a piece longer than any moment is divided, and one video that is too short is said to be', () => {
    const piece: SongPiece = { from: 0, frames: 200, on: 'start', loud: 0.5 }
    const plan: SongPlan = { pieces: [piece], places: [60, 100, 140], feel: 'hits' }
    const files: ReelItem[] = [{ assetId: 'A', kind: 'video', frames: 126, cuts: [] }, { assetId: 'B', kind: 'video', frames: 12, cuts: [] }]
    const { moments, tooShort } = fillPieces(files, plan, { fps: 30, pace: 'normal' })
    expect(moments.map((m) => [m.from, m.frames])).toEqual([[0, 100], [100, 100]])
    expect(tooShort).toEqual(['B'])
  })

  it('and with no place in it where it could be, in its middle', () => {
    const plan: SongPlan = { pieces: [{ from: 0, frames: 200, on: 'start', loud: 0.5 }], places: [], feel: 'hits' }
    const { moments } = fillPieces([{ assetId: 'A', kind: 'video', frames: 126, cuts: [] }], plan, { fps: 30, pace: 'normal' })
    expect(moments.map((m) => [m.from, m.frames])).toEqual([[0, 100], [100, 100]])
  })

  it('with nothing to show there is no film', () => {
    const plan: SongPlan = { pieces: [{ from: 0, frames: 90, on: 'start', loud: 0.5 }], places: [], feel: 'hits' }
    expect(fillPieces([], plan, { fps: 30, pace: 'normal' }).moments).toEqual([])
  })
})
