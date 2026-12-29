import { describe, expect, it } from 'vitest'
import { PACES, planPieces, type Pace, type PlanPiecesOptions, type SongPlan } from '@shared/automation/beatCuts'
import type { MusicAnalysis, SongHit } from '@shared/automation/cutPlan'

const FPS = 30
const ALL: Pace[] = ['calm', 'normal', 'fast']
/** One frame, and dust: a cut is on a whole one. */
const FRAME = 1 / FPS + 1e-6

interface Made {
  bpm?: number
  seconds?: number
  per?: 3 | 4
  /** Where its first beat is, and which of its beats is the first "one". */
  from?: number
  one?: number
  sure?: number
  /** How loud it is at a second of it. */
  loud?: (second: number) => number
  /** How strong the sound on each beat is. */
  onBeat?: (index: number) => number
  attacks?: { ms: number; strength: number }[]
  hits?: Partial<SongHit>[]
  stopsMs?: number
}

/** A song made here: its beats, a sound on each, how loud it is, and what comes in. */
function song({ bpm = 120, seconds = 60, per = 4, from = 0, one = 0, sure = 1, loud = () => 0.5, onBeat = () => 1, attacks = [], hits = [], stopsMs }: Made = {}): MusicAnalysis {
  const beats: number[] = []
  for (let ms = from; ms < seconds * 1000; ms += 60_000 / bpm) beats.push(Math.round(ms))
  const own = beats.map((ms, i) => ({ ms, strength: onBeat(i) })).filter((a) => a.strength > 0)
  return {
    bpm, beats, per, sure,
    beatIs: sure < 0.35 ? 'none' : 'steady',
    downbeats: beats.filter((_, i) => i % per === one),
    tiers: [], drops: [], buildups: [], sections: [],
    durationMs: seconds * 1000,
    attacks: [...own, ...attacks].sort((a, b) => a.ms - b.ms),
    hits: hits.map((h) => ({ ms: 0, strength: 1, sharp: true, quietMs: 0, ...h })),
    loud: { stepMs: 100, of: Array.from({ length: seconds * 10 }, (_, i) => loud(i / 10)) },
    ...(stopsMs === undefined ? {} : { stopsMs })
  }
}

const plan = (made: MusicAnalysis, o: Partial<PlanPiecesOptions> = {}): SongPlan =>
  planPieces(made, { fps: FPS, frames: Math.round((made.durationMs / 1000) * FPS), pace: 'normal', speed: 1, ...o })
const lengths = (p: SongPlan, fps = FPS): number[] => p.pieces.map((piece) => piece.frames / fps)
const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1]
/** The seconds the cuts are at: every piece's beginning but the first. */
const cuts = (p: SongPlan): number[] => p.pieces.slice(1).map((piece) => piece.from / FPS)
const cutNear = (p: SongPlan, second: number): boolean => cuts(p).some((c) => c <= second + 0.004 && c > second - FRAME)

/** From the first frame to the last, one after the other. */
function tiles(p: SongPlan, frames: number): void {
  expect(p.pieces.length).toBeGreaterThan(0)
  let at = 0
  for (const piece of p.pieces) {
    expect(piece.from).toBe(at)
    expect(piece.frames).toBeGreaterThan(0)
    at += piece.frames
  }
  expect(at).toBe(frames)
}

/** The most pieces of one length side by side. */
function row(v: number[]): number {
  let [now, most] = [1, 1]
  for (let i = 1; i < v.length; i++) {
    now = Math.abs(v[i] - v[i - 1]) < 0.09 * Math.max(v[i], v[i - 1]) ? now + 1 : 1
    most = Math.max(most, now)
  }
  return most
}

describe('how long a piece is', () => {
  const wave = (second: number): number => 0.5 + 0.5 * Math.sin(second / 5)

  it('keeps inside the pace, whatever the speed of the song', () => {
    for (const pace of ALL) {
      const middles: number[] = []
      for (const bpm of [70, 120, 174]) {
        const p = plan(song({ bpm, loud: wave }), { pace })
        tiles(p, 1800)
        const { least, most } = PACES[pace]
        for (const long of lengths(p)) {
          expect(long).toBeGreaterThan(least - FRAME)
          expect(long).toBeLessThan(most + FRAME)
        }
        middles.push(middle(lengths(p)))
      }
      // Seconds and no number of beats: at 174 the beats are two and a half times as close as at 70.
      expect(Math.max(...middles) / Math.min(...middles)).toBeLessThan(1.8)
    }
  })

  it('holds a picture longer where the song is quiet', () => {
    const p = plan(song({ loud: (second) => (second < 30 ? 0 : 1) }))
    const of = (from: number, to: number): number => middle(p.pieces.filter((x) => x.from >= from * FPS && x.from + x.frames <= to * FPS).map((x) => x.frames))
    expect(of(0, 30)).toBeGreaterThanOrEqual(1.4 * of(30, 60))
    expect(p.pieces[1].loud).toBeLessThan(0.1)
    expect(p.pieces.at(-2)!.loud).toBeGreaterThan(0.9)
  })

  it('goes by a dearer way before it shows a picture too briefly', () => {
    // No beat, and four clear sounds: the only way from one to the next is through two that are a second apart.
    const attacks = [6000, 11_900, 12_900, 18_800].map((ms) => ({ ms, strength: 1 }))
    const p = plan(song({ sure: 0, seconds: 24, onBeat: () => 0, attacks, loud: () => 1 }), { pace: 'calm' })
    expect(Math.min(...lengths(p))).toBeGreaterThan(PACES.calm.least - FRAME)
  })

  it('never has three pieces of one length in a row', () => {
    for (const pace of ALL) for (const bpm of [90, 120, 174]) expect(row(lengths(plan(song({ bpm }), { pace })))).toBeLessThan(3)
  })

  it('shows a first picture that is no longer than a quiet place asks for, though a great hit comes after it', () => {
    // The breath before a great hit would hold it for more than four seconds.
    const p = plan(song({ loud: () => 0, hits: [{ ms: 4500 }] }))
    expect(lengths(p)[0]).toBeLessThan(PACES.normal.quiet * 1.1 + FRAME)
    expect(cutNear(p, 4.5)).toBe(true)
    // Nor is it held for the breath where there is room for that: it would be three seconds here.
    expect(lengths(plan(song({ loud: () => 0.8, hits: [{ ms: 3000 }] })))[0]).toBeLessThan(2)
  })
})

describe('where a cut falls', () => {
  it('is on the first beat of a bar or its middle one more often than not', () => {
    const p = plan(song())
    const strong = cuts(p).filter((c) => Math.round(c * 2) % 2 === 0)
    expect(cuts(p).length).toBeGreaterThan(15)
    expect(strong.length / cuts(p).length).toBeGreaterThanOrEqual(0.6)
    expect(p.pieces.filter((x) => x.on === 'bar').length).toBeGreaterThan(0)
  })

  it('counts a bar from its own first beat, in three as in four', () => {
    const p = plan(song({ bpm: 100, per: 3, one: 1 }))
    const bars = p.pieces.filter((x) => x.on === 'bar').map((x) => Math.round(x.from / FPS / 0.6))
    expect(bars.length).toBeGreaterThan(6)
    expect(bars.every((beat) => beat % 3 === 1)).toBe(true)
    // In three there is no middle beat, and the first is the cheapest.
    expect(bars.length / cuts(p).length).toBeGreaterThan(0.5)
  })

  it('is where something is heard, though the bar begins elsewhere', () => {
    // Drums on two and four alone: nothing at all on the "one".
    const p = plan(song({ onBeat: (i) => (i % 2 === 1 ? 0.9 : 0) }))
    const heard = cuts(p).filter((c) => Math.round(c * 2) % 2 === 1)
    expect(heard.length / cuts(p).length).toBeGreaterThan(0.9)
  })

  it('is on the frame its sound falls in: early by less than a frame, and never late', () => {
    for (const fps of [24, 25, 30, 60]) {
      const made = song({ bpm: 97.3, from: 211 })
      const p = plan(made, { fps, frames: 60 * fps })
      tiles(p, 60 * fps)
      for (const piece of p.pieces.slice(1)) {
        const [late] = made.beats.map((ms) => piece.from / fps - ms / 1000).sort((a, b) => Math.abs(a) - Math.abs(b))
        expect(late).toBeLessThanOrEqual(0.1 / fps + 1e-6)
        expect(late).toBeGreaterThan(-1 / fps)
      }
    }
  })

  it('goes by what comes in where there is no steady beat, and says so', () => {
    // Beats are given all the same, and nothing is heard on them.
    const attacks = Array.from({ length: 40 }, (_, i) => ({ ms: 700 + i * 1490, strength: 0.6 + (i % 4) / 10 }))
    const made = { ...song({ sure: 0.34, onBeat: () => 0, attacks }), tiers: [] }
    for (const pace of ALL) {
      const p = plan(made, { pace })
      tiles(p, 1800)
      expect(p.feel).toBe('hits')
      expect(p.pieces.some((x) => x.on === 'bar' || x.on === 'beat')).toBe(false)
      expect(cuts(p).filter((c) => attacks.some((a) => Math.abs(a.ms / 1000 - c) < 0.04)).length / cuts(p).length).toBeGreaterThan(0.8)
    }
    expect(plan(song({ sure: 0.35 })).feel).toBe('beat')
    // Either of the two that the reader says is enough.
    expect(plan({ ...song({ sure: 0.34 }), beatIs: 'steady' }).feel).toBe('hits')
    expect(plan({ ...song(), beatIs: 'none' }).feel).toBe('hits')
  })

  it('finds its way through an opening that has no beat', () => {
    const attacks = [1200, 2900, 4400, 6000].map((ms) => ({ ms, strength: 0.7 }))
    const made = song({ from: 7500, attacks })
    for (const pace of ALL) {
      const p = plan(made, { pace })
      tiles(p, 1800)
      const early = p.pieces.filter((x) => x.from > 0 && x.from < 7.4 * FPS)
      expect(early.length).toBeGreaterThan(0)
      expect(early.filter((x) => x.on === 'attack').length).toBeGreaterThanOrEqual(early.length - 1)
      expect(row(lengths(p))).toBeLessThan(3)
      // And what is cut in two is cut there too.
      expect(p.places).toEqual(expect.arrayContaining([36, 87, 132, 180]))
    }
  })

  it('is one place with the beat it is right beside, and the hit says where', () => {
    // A strong hit two frames after the beat at 20 s.
    const { places } = plan(song({ hits: [{ ms: 20_060 }] }))
    expect(places).toContain(601)
    expect(places).not.toContain(600)
  })

  it('has every beat among its places, and no place where nothing is heard', () => {
    const p = plan(song({ from: 7500 }))
    expect(p.places[0]).toBe(225)
    expect(p.places).toHaveLength(105)
  })
})

describe('hits', () => {
  const on = (p: SongPlan, second: number): string | undefined => p.pieces.find((x) => Math.abs(x.from / FPS - second) < 0.05)?.on

  it('cuts on the great ones: the strongest, one for each eight seconds, and a softer one after a quiet', () => {
    const hits = [{ ms: 12_000, strength: 0.9 }, { ms: 15_000, strength: 0.85 }, { ms: 30_000, strength: 0.46, quietMs: 1700 }]
    const p = plan(song({ hits }))
    expect(on(p, 12)).toBe('biggest')
    expect(on(p, 15)).not.toBe('great')
    expect(on(p, 30)).toBe('great')
    expect(p.pieces.filter((x) => x.on === 'biggest')).toHaveLength(1)
    // As strong, and no quiet before it: that is a hit like others.
    expect(on(plan(song({ hits: [...hits.slice(0, 2), { ms: 30_000, strength: 0.46 }] })), 30)).not.toBe('great')
  })

  it('says how strong a hit is by itself, which is not how it stands beside the others', () => {
    // A soft song: its strongest is its biggest all the same.
    const p = plan(song({ hits: [{ ms: 20_000, strength: 0.4 }, { ms: 40_000, strength: 0.3 }] }))
    expect(p.pieces.find((x) => x.on === 'biggest')?.strength).toBe(0.4)
    expect(p.pieces.filter((x) => x.strength !== undefined).length).toBeGreaterThan(0)
    expect(p.pieces.every((x) => (x.strength !== undefined) === ['biggest', 'great', 'hit'].includes(x.on))).toBe(true)
  })

  it('of two great ones near each other takes the stronger, though it comes second', () => {
    const p = plan(song({ hits: [{ ms: 14_000, strength: 0.8 }, { ms: 20_000, strength: 1 }, { ms: 40_000, strength: 0.85 }] }))
    expect(on(p, 20)).toBe('biggest')
    expect(on(p, 14)).not.toBe('great')
    expect(on(p, 40)).toBe('great')
  })

  it('takes a breath before a great one, and lets the picture that comes in on it stay', () => {
    const hits = [{ ms: 20_250 }]
    const with_ = plan(song({ hits, loud: () => 1 }))
    const before = with_.pieces[with_.pieces.findIndex((x) => x.on === 'biggest') - 1]
    expect(before.frames / FPS).toBeGreaterThan(1.3 * middle(lengths(with_)))
    // Fast, and a second strong one on the very next beat, 480 ms on.
    const fast = plan(song({ bpm: 125, hits: [{ ms: 20_160 }, { ms: 20_640, strength: 0.8 }], loud: () => 1 }), { pace: 'fast' })
    const after = fast.pieces.find((x) => x.on === 'biggest')!
    expect(after.frames / FPS).toBeGreaterThan(0.6 - FRAME)
  })

  it('has no great one at the song’s two ends, and none that is faint', () => {
    const p = plan(song({ hits: [{ ms: 1500, strength: 0.9 }, { ms: 59_000, strength: 0.9 }] }))
    expect(p.pieces.some((x) => x.on === 'great' || x.on === 'biggest')).toBe(false)
    // The strongest of a soft song is still soft.
    const soft = plan(song({ hits: [{ ms: 20_000, strength: 0.29 }] }))
    expect(soft.pieces.some((x) => x.on === 'biggest')).toBe(false)
    expect(plan(song({ hits: [{ ms: 20_000, strength: 0.3 }] })).pieces.some((x) => x.on === 'biggest')).toBe(true)
  })

  it('cuts beside a plain beat only for a big one', () => {
    // 170 ms after a beat.
    const beside = (strength: number, sure: number): SongPlan => plan(song({ sure, hits: [{ ms: 30_000, strength: 0.9 }, { ms: 40_170, strength }] }))
    expect(cutNear(beside(0.8, 1), 40.17)).toBe(true)
    expect(cutNear(beside(0.6, 1), 40.17)).toBe(false)
    expect(beside(0.6, 1).places).not.toContain(1205)
    // Where the beat is not so plain, it may be the hit that is right.
    expect(beside(0.6, 0.45).places).toContain(1205)
  })

  it('is heard sooner in a song that plays faster', () => {
    const made = song({ bpm: 96, hits: [{ ms: 4232, quietMs: 1700 }] })
    const p = plan(made, { speed: 1.25, frames: 48 * FPS })
    tiles(p, 48 * FPS)
    expect(p.pieces.find((x) => x.on === 'biggest')?.from).toBe(101)
    // 96 beats a minute are 120 then: a beat each 15 frames.
    expect(p.places.slice(0, 3)).toEqual([15, 30, 45])
  })
})

describe('the end of a song', () => {
  it('that fades is cut like the rest of it', () => {
    const p = plan(song({ loud: (second) => (second < 52 ? 0.8 : 0) }))
    expect(lengths(p).at(-1)!).toBeLessThan(PACES.normal.most + FRAME)
  })

  it('may be over long before its clip is: it is cut to where it stops, and what is left is divided evenly', () => {
    for (const pace of ALL) {
      const { quiet, most } = PACES[pace]
      const p = plan(song({ stopsMs: 50_000 }), { pace })
      tiles(p, 1800)
      const after = p.pieces.filter((x) => x.from >= 50 * FPS)
      expect(after[0].from).toBe(50 * FPS)
      for (const long of lengths({ ...p, pieces: after })) {
        expect(long).toBeGreaterThan(quiet - FRAME)
        expect(long).toBeLessThan(most + FRAME)
      }
      expect(Math.max(...after.map((x) => x.frames)) - Math.min(...after.map((x) => x.frames))).toBeLessThanOrEqual(1)
      // Nothing is heard there, and nothing is said to be.
      expect(after.every((x) => x.on === 'even' && x.loud === 0)).toBe(true)
    }
  })

  it('and a moment of silence behind it is the last picture’s, which is no longer for that than any other may be', () => {
    for (const pace of ALL) {
      for (const stopsMs of [59_500, 59_000, 58_300]) {
        const p = plan(song({ stopsMs }), { pace })
        tiles(p, 1800)
        expect(Math.max(...lengths(p))).toBeLessThan(PACES[pace].most * 1.35 + FRAME)
        expect(lengths(p).at(-1)!).toBeLessThan(PACES[pace].most + FRAME)
        expect(p.pieces.at(-1)!.from).toBeLessThan((stopsMs / 1000) * FPS)
      }
    }
  })

  it('that is over as soon as it begins is all of that silence', () => {
    const p = plan(song({ stopsMs: 200 }))
    tiles(p, 1800)
    expect(Math.min(...lengths(p))).toBeGreaterThan(PACES.normal.quiet - FRAME)
  })
})

describe('there is always a film', () => {
  it('under a song clip shorter than the pace’s shortest piece', () => {
    for (const pace of ALL) {
      for (const frames of [1, 6, 14, 30, 44]) {
        const p = plan(song({ seconds: 2 }), { pace, frames })
        tiles(p, frames)
        if (frames < PACES[pace].least * FPS) expect(p.pieces).toHaveLength(1)
      }
    }
    expect(plan(song({ seconds: 2, onBeat: () => 0, sure: 0 }), { frames: 60 }).pieces[0].on).toBe('start')
  })

  it('and no piece is longer than the longest moment there is to show', () => {
    for (const pace of ALL) {
      for (const longest of [5, 2.2, 1.3, 1, 0.5, 0.2]) {
        for (const made of [song(), song({ bpm: 60 }), song({ bpm: 90, hits: [{ ms: 21_333 }] }), song({ sure: 0 }), song({ stopsMs: 50_000 })]) {
          const p = plan(made, { pace, longest })
          tiles(p, 1800)
          expect(Math.max(...p.pieces.map((x) => x.frames))).toBeLessThanOrEqual(longest * FPS + 1e-6)
        }
      }
    }
  })

  it('from short clips stays on the beat, as long as a beat fits into them', () => {
    // Clips of 3 s, of which 2.2 can be used.
    const p = plan(song(), { pace: 'calm', longest: 2.2 })
    expect(row(lengths(p))).toBeLessThan(3)
    expect(middle(lengths(p))).toBeGreaterThan(1.4)
    // Two beats and no more fit into 1.3 s: all of one length, and on the beat, is the best there is.
    // A sound beside each beat, as clear as the beat's own, does not lead it away.
    const beside = Array.from({ length: 118 }, (_, i) => ({ ms: i * 500 + 200, strength: 1 }))
    const short = plan(song({ onBeat: () => 0.9, attacks: beside }), { pace: 'calm', longest: 1.3 })
    expect(cuts(short).every((c) => Math.abs(c * 2 - Math.round(c * 2)) < 1e-6)).toBe(true)
  })

  it('from clips shorter than a beat still cuts on every beat, and once between', () => {
    const made = song({ bpm: 70 })
    const p = plan(made, { pace: 'fast', longest: 0.5 })
    tiles(p, 1800)
    const on = made.beats.filter((ms) => cutNear(p, ms / 1000))
    expect(on.length / made.beats.length).toBeGreaterThan(0.9)
  })

  it('from an answer of an older reader too, which has beats and no more', () => {
    const { attacks: _, hits: __, loud: ___, sure: ____, beatIs: _____, per: ______, ...old } = song()
    for (const pace of ALL) {
      const p = plan(old, { pace })
      tiles(p, 1800)
      expect(p.feel).toBe('beat')
      expect(p.pieces.every((x) => x.loud === 0.5)).toBe(true)
    }
  })
})
