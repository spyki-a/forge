import { describe, expect, it } from 'vitest'
import { PACES, planPieces, type SongPiece, type SongPlan } from '@shared/automation/beatCuts'
import { fillPieces, longestPiece, ownStep, secondsToShow, tooShortFor, type ReelItem } from '@shared/automation/reelMoments'
import type { ReelPace } from '@shared/timeline'
import { SETS, anyFiles, chance, dislikes, madeSong, makeReel, outOfOrder, photo, readFiles, video, type FileAsked } from './madeReels'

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

/** What cannot be helped, and is no fault: a file due last whose only picture has just been on, one of two videos that holds no more of the longer pieces, and a clip no place of the song leaves a piece short enough for. */
const MAY_BE: Record<string, RegExp> = {
  'one photo and one video of 10 s': /^another file last/,
  'three videos, 14 s together': /^another file last/,
  'ten videos': /^another file last/,
  'two videos': /^one video in more than half/,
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
    'one clip of 0.8 s': [video('A', 0.8)]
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

  it('and its turns are about as far apart at the end as at the start', () => {
    for (const pace of ['normal', 'fast'] as const) {
      for (const seconds of [30, 48, 60]) {
        const shown = names([photo('p'), video('A', 10)], pace, seconds)
        const at = shown.flatMap((id, i) => (id === 'p' ? [i] : []))
        const apart = at.slice(1).map((i, k) => i - at[k])
        expect(Math.max(...apart) - Math.min(...apart), `${pace} ${seconds}: ${shown.join('')}`).toBeLessThanOrEqual(3)
      }
    }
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

/** The longest row of one file, in the whole film or in its last pieces. */
const longestRow = (shown: readonly string[]): number => {
  let [row, longest] = [0, 0]
  for (const [i, id] of shown.entries()) longest = Math.max(longest, (row = id === shown[i - 1] ? row + 1 : 1))
  return longest
}

describe('others are shown between a video and itself', () => {
  const names = (files: FileAsked[], seconds: number, pace: ReelPace): string[] =>
    makeReel(madeSong({ seconds, bpm: 132, seed: 3 }), readFiles(files, 30), 30, pace).reel.moments.map((m) => m.assetId)
  /** How often a file is on again after one other. */
  const toAndFro = (shown: readonly string[]): number => shown.filter((name, i) => i > 1 && shown[i - 2] === name && shown[i - 1] !== name).length

  it('six videos and two photos: no two of them take turns while the others wait', () => {
    const files = [video('A', 9), video('B', 12), video('C', 7), video('D', 14), video('E', 6), video('F', 8), photo('G'), photo('H')]
    for (const pace of ['normal', 'fast'] as const) {
      const shown = names(files, 42, pace)
      expect(new Set(shown.slice(0, 4)).size, shown.join('')).toBe(4)
      expect(toAndFro(shown.slice(0, -5)), shown.join('')).toBe(0)
      // The story still goes on in the person's order.
      expect([...new Set(shown)].join(''), shown.join('')).toBe('ABCDEFGH')
    }
  })

  it('three videos come one after the other, and two take turns', () => {
    expect(names([video('A', 20), video('B', 30), video('C', 15)], 30, 'normal').slice(0, 9).join('')).toBe('ABCABCABC')
    expect(names([video('A', 40), video('B', 40)], 30, 'normal').slice(0, 6).join('')).toBe('ABABAB')
  })

  it('and where the short ones are soon shown the two long ones take turns, not each of them twice running', () => {
    /** So many times in a row a file stands twice: AABBAABB is four. */
    const pairs = (shown: readonly string[]): number => Math.max(0, ...[...shown.join('').matchAll(/(?:(\w)\1)+/g)].map(([row]) => row.length / 2))
    expect([pairs([...'AABBAABB']), pairs([...'ABAABBAB']), pairs([...'ABABAB'])]).toEqual([4, 2, 0])
    for (const seconds of [[23, 25, 5], [29, 27, 11], [30, 5, 24, 6]]) {
      const files = readFiles(seconds.map((long, i) => video('ABCD'[i], long)), 30)
      for (const pace of ['normal', 'fast'] as const) {
        for (const song of [{ seconds: 45, bpm: 100 }, { seconds: 60, bpm: 128 }, { seconds: 45, bpm: 132 }]) {
          const shown = makeReel(madeSong({ ...song, seed: 3 }), files, 30, pace).reel.moments.map((m) => m.assetId)
          expect(pairs(shown), `${seconds} s, ${pace}, ${song.seconds}: ${shown.join('')}`).toBeLessThan(3)
        }
      }
    }
  })
})

describe('the end of the film', () => {
  it('is something new of the last video, while there is anything new: its last turn is kept for it', () => {
    const files = readFiles([24.8, 16, 14.4, 9.1].map((long, i) => video('ABCD'[i], long)), 30)
    for (const song of [{ seconds: 45, bpm: 120 }, { seconds: 50, bpm: 100 }]) {
      const { moments } = makeReel(madeSong({ ...song, seed: 3 }), files, 30, 'calm').reel
      expect([moments.at(-1)!.assetId, moments.at(-1)!.again], moments.map((m) => m.assetId).join('')).toEqual(['D', false])
    }
    // Four or five videos with a little more in them than the film is long.
    let [films, old] = [0, 0]
    for (const count of [4, 5]) {
      for (const pace of PACE_NAMES) {
        for (let seed = 1; seed <= 40; seed++) {
          const next = chance(seed * 97 + count)
          const some = readFiles(Array.from({ length: count }, (_, i) => video(`v${i}`, 3 + 27 * next())), 30)
          const song = [{ seconds: 30, bpm: 120 }, { seconds: 45, bpm: 100 }, { seconds: 60, bpm: 132 }][seed % 3]
          if (secondsToShow(some, { fps: 30, pace }) < 1.15 * song.seconds) continue
          films++
          if (makeReel(madeSong({ ...song, seed }), some, 30, pace).reel.moments.at(-1)!.again) old++
        }
      }
    }
    expect(films).toBeGreaterThan(150)
    // It was eleven of them.
    expect(old).toBeLessThanOrEqual(3)
  })

  /** Pieces of a second, and the last one so many frames. */
  const filled = (files: ReelItem[], count: number, last = 30) => {
    const pieces = Array.from({ length: count }, (_, k): SongPiece => ({ from: k * 30, frames: k === count - 1 ? last : 30, on: 'even', loud: 0.5 }))
    return fillPieces(files, { pieces, places: [], feel: 'beat' }, { fps: 30, pace: 'fast' })
  }
  const file = (assetId: string, frames: number): ReelItem => ({ assetId, kind: 'video', frames, cuts: [] })

  it('and a photo that is shown once is shown there, and not before it as well', () => {
    const { moments, again } = filled([file('A', 240), file('B', 240), { assetId: 'p', kind: 'photo', frames: 150, cuts: [] }], 6)
    expect([moments.map((m) => m.assetId).join(''), again]).toEqual(['ABABAp', 0])
  })

  it('and where the last piece is too long for the last video nothing of it is kept back', () => {
    const { moments, again } = filled([file('A', 150), file('B', 150), file('C', 75)], 11, 120)
    // C has two new moments, and both are shown.
    expect(moments.map((m) => m.assetId).join('')).toBe('ABCABCABABA')
    expect(again).toBe(1)
  })
})

describe('a video that is much longer than the others', () => {
  const others = [video('B', 12), video('C', 15), video('D', 11)]
  const orders: Record<string, FileAsked[]> = { first: [video('A', 58), ...others], last: [...others, video('A', 58)], 'in the middle': [others[0], video('A', 58), ...others.slice(1)] }
  for (const [where, files] of Object.entries(orders)) {
    it(`${where}: it stands evenly among them, and is not all there is at the end`, () => {
      for (const pace of PACE_NAMES) {
        for (const [s, song] of SONGS.entries()) {
          if (song.seconds < 30) continue
          const shown = makeReel(madeSong({ ...song, seed: s + 1 }), readFiles(files, 30, s), 30, pace).reel.moments.map((m) => m.assetId)
          const said = `${pace} ${song.seconds}: ${shown.join('')}`
          expect(longestRow(shown.slice(-8)), said).toBeLessThanOrEqual(2)
          expect(longestRow(shown), said).toBeLessThanOrEqual(2)
          expect([shown[0], shown.at(-1)], said).toEqual([files[0].id, files[3].id])
        }
      }
    })
  }

  it('with two others beside it that are soon shown it stands in rows as long as each other', () => {
    const shown = names([video('B', 12), video('A', 58), video('D', 11)], 'normal', 60)
    const rows = shown.join('').split(/[BD]/).filter((row) => row !== '').map((row) => row.length)
    expect(rows.length).toBeGreaterThan(6)
    expect(Math.max(...rows) - Math.min(...rows), shown.join('')).toBeLessThanOrEqual(1)
  })

  it('one that has more than half of the film does not stand twice running where the film opens', () => {
    for (const files of [[video('A', 58), video('B', 12), video('C', 15), video('D', 11)], [video('A', 40), video('B', 14), video('C', 14)]]) {
      for (const pace of ['normal', 'fast'] as const) {
        const shown = names(files, pace, 60)
        expect(longestRow(shown.slice(0, 6)), `${pace}: ${shown.join('')}`).toBe(1)
      }
    }
  })

  it('whatever clips there are, hardly a film ends on one of them twice running, and none opens so', () => {
    const kinds: ((next: () => number) => FileAsked[])[] = [
      (next) => Array.from({ length: 3 + Math.floor(next() * 4) }, (_, i) => video(`v${i}`, 8 + 40 * next() ** 1.5)),
      (next) => Array.from({ length: 6 + Math.floor(next() * 7) }, (_, i) => video(`v${i}`, 5 + 20 * next() ** 1.5)),
      (next) => Array.from({ length: 5 + Math.floor(next() * 10) }, (_, i) => (next() < 0.4 ? photo(`p${i}`) : video(`v${i}`, 5 + 20 * next() ** 1.5)))
    ]
    const songs = [...SONGS.filter((song) => song.seconds >= 30), { seconds: 120, bpm: 120 }, { seconds: 200, bpm: 132 }, { seconds: 150, bpm: 174 }]
    let [films, opens, ends] = [0, 0, 0]
    for (const make of kinds) {
      for (const pace of ['normal', 'fast'] as const) {
        for (let seed = 1; seed <= 24; seed++) {
          const shown = makeReel(madeSong({ ...songs[seed % songs.length], seed }), readFiles(make(chance(seed * 31)), 30, seed), 30, pace).reel.moments.map((m) => m.assetId)
          films++
          if (longestRow(shown.slice(0, 6)) > 1) opens++
          if (longestRow(shown.slice(-8)) > 1) ends++
        }
      }
    }
    expect(opens).toBeLessThanOrEqual(1)
    // It was more than one film in three.
    expect(ends / films).toBeLessThan(0.05)
  })

  it('eight ordinary clips: none twice running at the end, nor at the start', () => {
    const files = [9, 14, 7, 22, 6, 11, 18, 25].map((seconds, i) => video('ABCDEFGH'[i], seconds))
    let twice = 0
    for (const pace of PACE_NAMES) {
      for (const [s, song] of SONGS.entries()) {
        const shown = makeReel(madeSong({ ...song, seed: s + 20 }), readFiles(files, 30, s), 30, pace).reel.moments.map((m) => m.assetId)
        expect(longestRow(shown.slice(0, 6)), `${pace} ${song.seconds}: ${shown.join('')}`).toBe(1)
        twice += longestRow(shown.slice(-8)) - 1
      }
    }
    expect(twice).toBeLessThanOrEqual(1)
  })
})

describe('videos of a blink', () => {
  const o = { fps: 30, pace: 'normal' as const }
  it('alone they are no film: two pieces in one would be more than three pictures a second', () => {
    for (const seconds of [0.1, 0.3, 0.6]) {
      for (const pace of PACE_NAMES) {
        expect(reelOf([video('A', seconds)], pace).reel).toMatchObject({ moments: [], tooShort: ['A'] })
        expect(tooShortFor(readFiles([video('A', seconds)], 30), { fps: 30, pace }).least).toBeCloseTo(0.7, 5)
      }
    }
  })

  it('beside a photo they are left out, and the film keeps its pace', () => {
    for (const pace of PACE_NAMES) {
      for (const photos of [[photo('p')], [photo('p'), photo('q')]]) {
        const { reel } = reelOf([...photos, video('A', 0.5)], pace)
        expect(reel.tooShort).toEqual(['A'])
        expect(Math.min(...reel.moments.map((m) => m.frames)) / 30, pace).toBeGreaterThanOrEqual(PACES[pace].least - 1 / 30)
      }
    }
    // A second of video is too little beside a photo in a calm film, and enough in the others.
    expect((['calm', 'normal', 'fast'] as const).map((pace) => reelOf([photo('p'), video('A', 1)], pace).reel.tooShort)).toEqual([['A'], [], []])
    expect(reelOf([video('A', 1)], 'calm').reel.tooShort).toEqual([])
  })

  it('a few short ones do not make the pieces of two long ones short', () => {
    expect(longestPiece(readFiles([video('A', 40), video('b', 1.5), video('C', 30), video('d', 1.5), video('e', 1.5)], 30), { ...o, pace: 'fast' })).toBeCloseTo(29.2, 1)
    const usual = reelOf([video('A', 40), video('C', 30)], 'fast', 60).plan.pieces.length
    expect(reelOf([video('A', 40), video('b', 1.5), video('C', 30), video('d', 1.5), video('e', 1.5)], 'fast', 60).plan.pieces.length).toBeLessThan(usual * 1.1)
  })

  it('and one long one among many short ones does not have the long pieces alone', () => {
    const files = readFiles([...Array.from({ length: 6 }, (_, i) => video(`v${i}`, 3)), video('A', 60)], 30)
    expect(longestPiece(files, o)).toBeCloseTo(2.6, 5)
    // Where that would be another pace and it is the film, it has.
    expect(longestPiece(readFiles([video('b', 1.2), video('c', 1.2), video('A', 60)], 30), o)).toBeCloseTo(59.2, 1)
    // Not where the others have a third as much to show as it, however short each of them is.
    for (const long of [4, 15]) expect(longestPiece(readFiles([...Array.from({ length: 7 }, (_, i) => video(`v${i}`, 1.3)), video('A', long)], 30), o), `${long} s`).toBeCloseTo(1.27, 1)
  })

  it('clips as long as a Live Photo take turns at Calm, all of them, and a little longer one does not have the film', () => {
    const sets = { 'of 1.5 to 2.9 s': [2, 2.8, 1.9, 1.8, 2, 1.8, 2.2, 1.7], 'of 2 s and one of 4': [2, 2, 4, 1.8, 2.1, 1.7, 2, 1.6], 'of 2 s and one of 15': [2, 2, 15, 1.8, 2.1, 1.7, 2, 1.6], 'six of 1.5 to 2.4 s': [1.8, 2.4, 1.8, 1.7, 1.8, 1.7] }
    for (const [name, seconds] of Object.entries(sets)) {
      const files = seconds.map((long, i) => video('ABCDEFGH'[i], long))
      for (const song of [{ seconds: 48, bpm: 120 }, { seconds: 62, bpm: 132 }, { seconds: 75, bpm: 112 }, { seconds: 66, sure: 0.1 }, { seconds: 116, bpm: 175 }]) {
        const shown = makeReel(madeSong({ ...song, seed: 4 }), readFiles(files, 30), 30, 'calm').reel.moments.map((m) => m.assetId)
        const said = `${name}, ${song.seconds} s: ${shown.join('')}`
        expect(new Set(shown).size, said).toBe(files.length)
        // One that has as much to show as the seven others together has half of the film.
        const half = name.endsWith('15')
        expect(longestRow(shown), said).toBeLessThanOrEqual(half ? 3 : 1)
        const most = Math.max(...files.map(({ id }) => shown.filter((file) => file === id).length))
        expect(most / shown.length, said).toBeLessThan(half ? 0.6 : 0.45)
      }
    }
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

describe('where a moment lies', () => {
  it('in the middle of its share of a stretch, not at the very start of each', () => {
    // Three stretches of 8 s, one piece in each: as much is left out before it as behind it.
    const file: ReelItem = { assetId: 'A', kind: 'video', frames: 720, cuts: [240, 480] }
    const plan: SongPlan = { pieces: [0, 1, 2].map((k): SongPiece => ({ from: k * 60, frames: 60, on: 'even', loud: 0.5 })), places: [], feel: 'beat' }
    const { moments } = fillPieces([file], plan, { fps: 30, pace: 'normal' })
    for (const [k, m] of moments.entries()) {
      const [before, behind] = [m.inPoint - k * 240, (k + 1) * 240 - m.inPoint - m.frames]
      expect(Math.abs(before - behind), String(k)).toBeLessThanOrEqual(12)
    }
  })

  it('one that comes again beside itself is not the one that is on screen', () => {
    for (const seconds of [9, 12]) {
      const { moments } = reelOf([video('A', seconds)], 'fast', 60).reel
      for (const [j, m] of moments.entries()) {
        const before = moments[j - 1]
        if (!before || !m.again) continue
        const over = Math.min(before.inPoint + before.frames, m.inPoint + m.frames) - Math.max(before.inPoint, m.inPoint)
        expect(over, `${seconds} s, piece ${j}`).toBeLessThanOrEqual(0)
      }
    }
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
