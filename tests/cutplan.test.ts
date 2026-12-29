import { describe, it, expect } from 'vitest'
import {
  atSpeed,
  chooseBeatsPerCut,
  gridStepSeconds,
  planCuts,
  shotLengths,
  cutsPerMinute,
  pickTransition,
  tierAt,
  transitionTierFor,
  type MusicAnalysis
} from '@shared/automation/cutPlan'

/** A steady track at a given tempo, with uniform mid energy. */
function analysis(bpm: number, seconds = 60, over: Partial<MusicAnalysis> = {}): MusicAnalysis {
  const beatMs = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t < seconds * 1000; t += beatMs) beats.push(Math.round(t))
  return {
    bpm,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    tiers: beats.map(() => 1),
    drops: [],
    buildups: [],
    sections: [],
    durationMs: seconds * 1000,
    ...over
  }
}

describe('chooseBeatsPerCut', () => {
  it('lands shot length near the target at any tempo', () => {
    for (const bpm of [75, 90, 110, 128, 145, 174]) {
      const n = chooseBeatsPerCut(bpm)
      const shot = (n * 60) / bpm
      // The whole point: pacing should not depend on tempo.
      expect(shot).toBeGreaterThan(1.2)
      expect(shot).toBeLessThan(3.6)
    }
  })

  it('uses a larger multiple at faster tempos', () => {
    expect(chooseBeatsPerCut(174)).toBeGreaterThan(chooseBeatsPerCut(75))
  })

  it('only ever returns a musical multiple', () => {
    for (const bpm of [60, 90, 128, 200]) {
      expect([1, 2, 4, 8, 16]).toContain(chooseBeatsPerCut(bpm))
    }
  })

  it('survives nonsense input', () => {
    expect(chooseBeatsPerCut(0)).toBe(4)
    expect(chooseBeatsPerCut(Number.NaN)).toBe(4)
  })

  it('respects a different target', () => {
    expect(chooseBeatsPerCut(120, 4)).toBeGreaterThan(chooseBeatsPerCut(120, 1))
  })
})

describe('planCuts pacing', () => {
  it('never cuts on every beat', () => {
    const music = analysis(128)
    const cuts = planCuts(music, { fps: 30 })
    const rate = cutsPerMinute(cuts, music.durationMs)
    // 128 BPM is 128 beats/min; cutting on each would be frantic.
    expect(rate).toBeLessThan(60)
  })

  it('keeps cut density similar across wildly different tempos', () => {
    const slow = analysis(75)
    const fast = analysis(174)
    const slowRate = cutsPerMinute(planCuts(slow, { fps: 30 }), slow.durationMs)
    const fastRate = cutsPerMinute(planCuts(fast, { fps: 30 }), fast.durationMs)
    // Tempo-invariance is the reason for the beat-multiple search.
    expect(Math.abs(slowRate - fastRate)).toBeLessThan(25)
  })

  it('produces shots in the short-form range', () => {
    const music = analysis(120)
    const lengths = shotLengths(planCuts(music, { fps: 30 }), music.durationMs)
    const median = [...lengths].sort((a, b) => a - b)[Math.floor(lengths.length / 2)]
    expect(median).toBeGreaterThan(1000)
    expect(median).toBeLessThan(5000)
  })

  it('lands every cut on a real beat', () => {
    const music = analysis(120)
    const beats = new Set(music.beats)
    for (const cut of planCuts(music, { fps: 30 })) {
      expect(beats.has(cut.ms)).toBe(true)
    }
  })

  it('honours an explicit beats-per-cut override', () => {
    const music = analysis(120)
    const sparse = planCuts(music, { fps: 30, beatsPerCut: 16 })
    const dense = planCuts(music, { fps: 30, beatsPerCut: 2 })
    expect(dense.length).toBeGreaterThan(sparse.length)
  })

  it('cuts faster through peaks than through quiet passages', () => {
    const beatMs = 500
    const beats = Array.from({ length: 120 }, (_, i) => i * beatMs)
    const music: MusicAnalysis = {
      bpm: 120,
      beats,
      downbeats: beats.filter((_, i) => i % 4 === 0),
      // First half quiet, second half peak.
      tiers: beats.map((_, i) => (i < 60 ? 0 : 3)),
      drops: [],
      buildups: [],
      sections: [],
      durationMs: 60_000
    }
    const cuts = planCuts(music, { fps: 30 })
    const half = 30_000
    const quiet = cuts.filter((c) => c.ms < half).length
    const loud = cuts.filter((c) => c.ms >= half).length
    expect(loud).toBeGreaterThan(quiet)
  })

  it('returns nothing for music with no beats', () => {
    expect(planCuts({ ...analysis(120), beats: [], downbeats: [] }, { fps: 30 })).toEqual([])
  })
})

describe('planCuts structure', () => {
  const withStructure = (): MusicAnalysis =>
    analysis(120, 60, {
      drops: [{ ms: 30_000, score: 0.8 }],
      sections: [15_000, 45_000],
      buildups: [{ startMs: 26_000, endMs: 30_000, towardsMs: 30_000 }]
    })

  it('always cuts on a drop', () => {
    const cuts = planCuts(withStructure(), { fps: 30 })
    const atDrop = cuts.find((c) => Math.abs(c.ms - 30_000) < 250)
    expect(atDrop).toBeDefined()
    expect(atDrop?.reason).toBe('drop')
  })

  it('always cuts on a section boundary', () => {
    const cuts = planCuts(withStructure(), { fps: 30 })
    expect(cuts.some((c) => Math.abs(c.ms - 15_000) < 250 && c.reason === 'section')).toBe(true)
  })

  it('converts ms to frames consistently', () => {
    const cuts = planCuts(withStructure(), { fps: 30 })
    for (const cut of cuts) {
      expect(cut.frame).toBe(Math.round((cut.ms / 1000) * 30))
    }
  })

  it('never places two cuts within a few frames', () => {
    const cuts = planCuts(withStructure(), { fps: 30 })
    for (let i = 1; i < cuts.length; i++) {
      expect(cuts[i].ms - cuts[i - 1].ms).toBeGreaterThanOrEqual(120)
    }
  })
})

describe('a drop is where its sound comes in', () => {
  /** The drop's beat is 14.0 s, and the bass is heard 160 ms before it. */
  const drop = { ms: 14_000, score: 0.9, hitMs: 13_840 }

  it('is cut there, and not moved to the bar line', () => {
    const cuts = planCuts(analysis(120, 30, { drops: [drop] }), { fps: 30 })
    expect(cuts.filter((c) => c.reason === 'drop').map((c) => c.ms)).toEqual([13_840])
    // One that says nothing of its sound goes to the bar line as before.
    const old = planCuts(analysis(120, 30, { drops: [{ ms: 13_900, score: 0.9 }] }), { fps: 30 })
    expect(old.filter((c) => c.reason === 'drop').map((c) => c.ms)).toEqual([14_000])
  })

  it('has the energy of its beat, not of the quiet before it', () => {
    const music = analysis(120, 30, { drops: [drop] })
    music.tiers = music.beats.map((ms) => (ms < 14_000 ? 0 : 3))
    expect(planCuts(music, { fps: 30 }).find((c) => c.reason === 'drop')?.energyTier).toBe(3)
  })

  it('is one cut with the build-up and the section that end on it', () => {
    const cuts = planCuts(analysis(120, 30, { drops: [drop], sections: [14_000], buildups: [{ startMs: 8000, endMs: 14_000, towardsMs: 14_000 }] }), { fps: 30 })
    expect(cuts.filter((c) => Math.abs(c.ms - 14_000) < 1000).map((c) => [c.ms, c.reason])).toEqual([[13_840, 'drop']])
  })

  it('is no second time a section that was found a beat beside it', () => {
    const beside = { drops: [{ ms: 14_000, score: 0.9 }], sections: [14_500, 20_500] }
    const cuts = planCuts(analysis(120, 30, { ...beside, attacks: [] }), { fps: 30 })
    expect(cuts.filter((c) => c.reason === 'section').map((c) => c.ms)).toEqual([20_500])
    // As it was from a reader that tells no attacks.
    expect(planCuts(analysis(120, 30, beside), { fps: 30 }).filter((c) => c.reason === 'section').map((c) => c.ms)).toEqual([14_500, 20_500])
  })
})

describe('the grid', () => {
  it('has no cut right beside one the song asks for', () => {
    // A section one beat before a bar line: a shot of half a second between them.
    const cuts = planCuts(analysis(120, 30, { sections: [11_500], buildups: [{ startMs: 16_000, endMs: 20_500, towardsMs: 25_000 }] }), { fps: 30 })
    const at = cuts.map((c) => c.ms)
    expect(at).toEqual(expect.arrayContaining([10_000, 11_500, 14_000, 18_000, 20_500, 22_000]))
    expect(at).not.toContain(12_000)
    expect(at).not.toContain(20_000)
    expect(Math.min(...at.slice(1).map((ms, i) => ms - at[i]))).toBeGreaterThanOrEqual(600)
  })

  it('goes by the bars of a waltz', () => {
    const music = analysis(180, 30, { per: 3 })
    music.downbeats = music.beats.filter((_, i) => i % 3 === 0)
    const cuts = planCuts(music, { fps: 30, beatsPerCut: 12 })
    // Twelve beats are four of its bars, and at 180 four seconds.
    expect(cuts.slice(0, 5).map((c) => c.ms)).toEqual([0, 4000, 8000, 12_000, 16_000])
  })

  it('shows a picture of a song in three about as long as any other, whatever its speed', () => {
    const inThree = (bpm: number, tier: number): MusicAnalysis => {
      const music = analysis(bpm, 60, { per: 3 })
      return { ...music, downbeats: music.beats.filter((_, i) => i % 3 === 0), tiers: music.beats.map(() => tier) }
    }
    const shot = (bpm: number, tier: number): number => {
      const v = shotLengths(planCuts(inThree(bpm, tier), { fps: 30 }), 60_000).sort((a, b) => a - b)
      return v[v.length >> 1] / 1000
    }
    for (let bpm = 56; bpm <= 214; bpm += 2) {
      const bar = 180 / bpm
      // Never as much as half again the length that was asked for, or less than two thirds of it, but where one bar is more.
      expect(shot(bpm, 1), `${bpm}`).toBeLessThan(Math.max(2.2 * 1.5, bar + 0.01))
      expect(shot(bpm, 1), `${bpm}`).toBeGreaterThan(2.2 / 1.5)
      expect(shot(bpm, 0), `${bpm} quiet`).toBeGreaterThan(4.4 / 1.5)
      expect(shot(bpm, 0), `${bpm} quiet`).toBeLessThan(4.4 * 1.5)
      expect(shot(bpm, 3), `${bpm} at its peak`).toBeLessThanOrEqual(shot(bpm, 1))
      // What it says of its own steps is what it does.
      expect(gridStepSeconds(inThree(bpm, 1)), `${bpm}`).toBeCloseTo(shot(bpm, 1), 2)
    }
    expect([120, 140, 160].map((bpm) => Math.round(shot(bpm, 1) * 100) / 100)).toEqual([3, 2.57, 2.25])
    // In four it is the count of beats, as it was.
    expect(gridStepSeconds(analysis(120))).toBe(2)
    expect(gridStepSeconds({ ...analysis(120), bpm: 0 })).toBe(2)
  })
})

describe('before the first beat', () => {
  /** Pads for seven and a half seconds, a sound here and there, and then the beat. */
  const opening = (over: Partial<MusicAnalysis> = {}): MusicAnalysis => {
    const beats = Array.from({ length: 84 }, (_, i) => 7480 + i * 625)
    return {
      bpm: 96, beats, downbeats: beats.filter((_, i) => i % 4 === 1),
      tiers: beats.map((_, i) => (i < 20 ? 0 : i > 60 ? 3 : 1)),
      drops: [], buildups: [], sections: [beats[0], beats[33]], durationMs: 60_000, ...over
    }
  }
  const options = { fps: 30, transitionRate: 0.55, transitionsOn: 'all' as const }

  it('the pictures change on what is heard, about as often as later', () => {
    const attacks = [{ ms: 300, strength: 0.9 }, { ms: 2210, strength: 0.6 }, { ms: 2700, strength: 0.2 }, { ms: 4600, strength: 0.14 }, { ms: 5180, strength: 0.7 }]
    const cuts = planCuts(opening({ attacks }), options)
    expect(cuts.filter((c) => c.ms < 7480).map((c) => [c.ms, c.reason])).toEqual([[0, 'opening'], [2210, 'opening'], [5180, 'opening']])
  })

  it('and evenly where nothing is', () => {
    const cuts = planCuts(opening({ attacks: [{ ms: 7480, strength: 1 }] }), options)
    expect(cuts.filter((c) => c.ms < 7480).map((c) => c.ms)).toEqual([0, 2493, 4987])
    // What can hardly be heard is nothing.
    const faint = planCuts(opening({ attacks: [{ ms: 4900, strength: 0.14 }] }), options)
    expect(faint.filter((c) => c.ms < 7480).map((c) => c.ms)).toEqual([0, 2493, 4987])
  })

  it('a word that is sung there is cut on, and what lies beside it is divided', () => {
    const cuts = planCuts(opening({ attacks: [] }), { ...options, lyrics: [{ ms: 5000, punch: 0.9, text: 'light' }] })
    expect(cuts.filter((c) => c.ms < 7480).map((c) => [c.ms, c.reason])).toEqual([[0, 'opening'], [2500, 'opening'], [5000, 'lyric']])
    // And what comes after it as well, up to the first beat.
    const early = planCuts(opening({ attacks: [] }), { ...options, lyrics: [{ ms: 2480, punch: 0.9, text: 'light' }] })
    expect(early.filter((c) => c.ms < 7480).map((c) => [c.ms, c.reason])).toEqual([[0, 'opening'], [2480, 'lyric'], [4980, 'opening']])
  })

  it('a beat that comes at once leaves nothing to divide', () => {
    const cuts = planCuts({ ...analysis(120, 30), beats: analysis(120, 30).beats.map((ms) => ms + 900), downbeats: analysis(120, 30).downbeats.map((ms) => ms + 900), attacks: [] }, options)
    expect(cuts[0]).toMatchObject({ ms: 900, reason: 'grid' })
  })

  it('no transition is spent there as on a section or a drop', () => {
    const cuts = planCuts(opening({ attacks: [] }), { fps: 30, transitionRate: 0.6 })
    expect(cuts.filter((c) => c.reason === 'opening' && c.transitionTier !== null)).toEqual([])
    expect(planCuts(opening({ attacks: [] }), options).some((c) => c.reason === 'opening' && c.transitionTier !== null)).toBe(true)
  })

  it('the first picture on the beat is not held double for the quiet', () => {
    const second = (over: Partial<MusicAnalysis>): number => planCuts({ ...analysis(120, 30, over), tiers: analysis(120, 30).beats.map(() => 0) }, options)[1].ms
    expect(second({ attacks: [] })).toBe(2000)
    expect(second({})).toBe(4000)
  })

  it('changes no picture right before the end, where nobody would see the last one', () => {
    // A bar line every 2 s, and .4 s of the song after the last one.
    const cuts = planCuts(analysis(120, 20.4, { attacks: [] }), { fps: 30, transitionRate: 0 })
    expect(cuts.map((c) => c.ms).filter((ms) => ms > 16000)).toEqual([18000])
    // With enough of it left there is one, and so where a word is sung.
    expect(planCuts(analysis(120, 20.7, { attacks: [] }), { fps: 30, transitionRate: 0 }).at(-1)?.ms).toBe(20000)
    expect(planCuts(analysis(120, 20.4, { attacks: [] }), { fps: 30, transitionRate: 0, lyrics: [{ ms: 20000, punch: 0.9, text: 'light' }] }).at(-1)).toMatchObject({ ms: 20000, reason: 'lyric' })
  })

  it('an answer that tells no attacks is cut as it always was, to the letter', () => {
    // Written down from the planner as it was before it knew of attacks.
    const was = [
      [7480, 'section', 1], [8105, 'grid', 1], [13105, 'grid', null], [18105, 'grid', 1], [23105, 'grid', null], [25605, 'grid', 1], [28105, 'section', 1],
      [30605, 'grid', null], [33105, 'grid', 1], [35605, 'grid', null], [38105, 'grid', 1], [40605, 'grid', null], [43105, 'grid', 1], [45605, 'grid', null],
      [48105, 'grid', 3], [50605, 'grid', null], [53105, 'grid', 3], [55605, 'grid', null], [58105, 'grid', null]
    ]
    expect(planCuts(opening(), options).map((c) => [c.ms, c.reason, c.transitionTier])).toEqual(was)
  })
})

describe('a song that is played faster', () => {
  it('has every time of it sooner, and more beats a minute', () => {
    const music = analysis(96, 30, {
      drops: [{ ms: 5000, score: 0.9, hitMs: 4900 }, { ms: 10_000, score: 0.5 }], buildups: [{ startMs: 2500, endMs: 5000, towardsMs: 5000 }], sections: [2500], stopsMs: 25_000, loop: { fromMs: 5000, toMs: 20_000 },
      hits: [{ ms: 5000, strength: 0.8, sharp: true, quietMs: 1000 }], attacks: [{ ms: 625, strength: 0.4 }], loud: { stepMs: 100, of: [0, 1] }
    })
    const fast = atSpeed(music, 1.25)
    expect(fast).toMatchObject({
      bpm: 120, durationMs: 24_000, stopsMs: 20_000, sections: [2000], loop: { fromMs: 4000, toMs: 16_000 },
      drops: [{ ms: 4000, score: 0.9, hitMs: 3920 }, { ms: 8000, score: 0.5 }], buildups: [{ startMs: 2000, endMs: 4000, towardsMs: 4000 }],
      hits: [{ ms: 4000, strength: 0.8, sharp: true, quietMs: 800 }], attacks: [{ ms: 500, strength: 0.4 }], loud: { stepMs: 80, of: [0, 1] }
    })
    expect(fast.beats.slice(0, 3)).toEqual([0, 500, 1000])
    expect(fast.downbeats.slice(0, 3)).toEqual([0, 2000, 4000])
    expect('hitMs' in fast.drops[1]).toBe(false)
  })

  it('has its cuts with the energy of the beats they are on, not of those before them', () => {
    const music = analysis(120, 40, { drops: [{ ms: 21_000, score: 0.9 }], sections: [9500] })
    // Each beat another than the one before it.
    music.tiers = music.beats.map((_, i) => i % 4)
    for (const speed of [0.9, 1, 1.1, 1.25]) {
      const played = atSpeed(music, speed)
      for (const cut of planCuts(played, { fps: 30, beatsPerCut: 4 })) {
        const beat = played.beats.findIndex((ms) => Math.abs(ms - cut.ms) < 1)
        expect(cut.energyTier, `${speed}: ${cut.ms} ${cut.reason}`).toBe(played.tiers[beat])
      }
    }
  })

  it('and at its own speed is the very same', () => {
    const music = analysis(120)
    expect(atSpeed(music, 1)).toBe(music)
    // What an answer does not say is not made up.
    expect(Object.keys(atSpeed(music, 2)).sort()).toEqual(Object.keys(music).sort())
  })
})

describe('transitions are rare and earned', () => {
  const music = analysis(120, 60, {
    drops: [{ ms: 30_000, score: 0.8 }],
    sections: [15_000, 45_000],
    buildups: [{ startMs: 26_000, endMs: 30_000, towardsMs: 30_000 }]
  })

  it('leaves the overwhelming majority of cuts hard', () => {
    const cuts = planCuts(music, { fps: 30 })
    const withTransition = cuts.filter((c) => c.transitionTier !== null).length
    // Cycling through a transition library is the clearest tell of auto-editing.
    expect(withTransition / cuts.length).toBeLessThan(0.25)
  })

  it('never puts a transition on a plain grid cut', () => {
    for (const cut of planCuts(music, { fps: 30 })) {
      if (cut.reason === 'grid') expect(cut.transitionTier).toBeNull()
    }
  })

  it('gives the drop the most aggressive treatment', () => {
    const cuts = planCuts(music, { fps: 30 })
    const drop = cuts.find((c) => c.reason === 'drop')
    expect(drop?.transitionTier).toBe(3)
  })

  it('can be turned off entirely', () => {
    const cuts = planCuts(music, { fps: 30, transitionRate: 0 })
    expect(cuts.every((c) => c.transitionTier === null)).toBe(true)
  })
})

describe('helpers', () => {
  it('reads the energy tier at a moment', () => {
    const music = analysis(120, 10, { tiers: [] })
    music.tiers = music.beats.map((_, i) => (i < 5 ? 0 : 3))
    expect(tierAt(music, 0)).toBe(0)
    expect(tierAt(music, 5000)).toBe(3)
  })

  it('falls back sensibly with no tier data', () => {
    expect(tierAt({ ...analysis(120), tiers: [] }, 1000)).toBe(1)
  })

  it('reserves the aggressive tier for peaks and drops', () => {
    expect(transitionTierFor('drop', 0)).toBe(3)
    expect(transitionTierFor('grid', 3)).toBe(3)
    expect(transitionTierFor('section', 1)).toBe(1)
    expect(transitionTierFor('section', 2)).toBe(2)
  })
})

describe('transition eligibility', () => {
  const music = analysis(120, 60, { drops: [{ ms: 30_000, score: 0.9 }] })

  it('reserves transitions for structural moments by default', () => {
    const cuts = planCuts(music, { fps: 30, transitionRate: 0.6 })
    const treated = cuts.filter((c) => c.transitionTier !== null)
    expect(treated.every((c) => c.reason !== 'grid')).toBe(true)
  })

  it('lets grid cuts carry one when asked — stills need it', () => {
    const cuts = planCuts(music, { fps: 30, transitionRate: 0.6, transitionsOn: 'all' })
    const treated = cuts.filter((c) => c.transitionTier !== null)
    expect(treated.some((c) => c.reason === 'grid')).toBe(true)
    expect(treated.length / cuts.length).toBeGreaterThan(0.4)
  })

  it('spreads them rather than piling them into the loud part', () => {
    const cuts = planCuts(music, { fps: 30, transitionRate: 0.5, transitionsOn: 'all' })
    const half = Math.floor(cuts.length / 2)
    const early = cuts.slice(0, half).filter((c) => c.transitionTier !== null).length
    const late = cuts.slice(half).filter((c) => c.transitionTier !== null).length
    // Ranking alone left the first half empty; even spacing is the point.
    expect(early).toBeGreaterThan(0)
    expect(late).toBeGreaterThan(0)
  })

  it('still honours a rate of zero with everything eligible', () => {
    const cuts = planCuts(music, { fps: 30, transitionRate: 0, transitionsOn: 'all' })
    expect(cuts.every((c) => c.transitionTier === null)).toBe(true)
  })
})

describe('pickTransition', () => {
  const catalogue = [
    { id: 'dissolve', family: 'dissolve' },
    { id: 'smooth-1', family: 'smooth' },
    { id: 'slide-left', family: 'slide' },
    { id: 'wipe-1', family: 'wipe' },
    { id: 'zoom-in', family: 'zoom' },
    { id: 'glitch-1', family: 'glitch' }
  ]

  it('matches the family to the tier', () => {
    expect(['zoom-in', 'glitch-1']).toContain(pickTransition(3, 0, catalogue))
    expect(['dissolve', 'smooth-1']).toContain(pickTransition(1, 0, catalogue))
  })

  it('varies with the index so consecutive cuts differ', () => {
    const picks = new Set([0, 1, 2, 3].map((i) => pickTransition(2, i, catalogue)))
    expect(picks.size).toBeGreaterThan(1)
  })

  it('is deterministic — rebuilding does not reshuffle the edit', () => {
    expect(pickTransition(2, 5, catalogue)).toBe(pickTransition(2, 5, catalogue))
  })

  it('falls back down the tiers rather than giving up', () => {
    const soft = [{ id: 'dissolve', family: 'dissolve' }]
    // An install with no glitch masks should still get something on a drop.
    expect(pickTransition(3, 0, soft)).toBe('dissolve')
  })

  it('returns nothing when the catalogue is empty', () => {
    expect(pickTransition(2, 0, [])).toBeNull()
  })
})
