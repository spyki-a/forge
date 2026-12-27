import { describe, expect, it } from 'vitest'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { readingSeconds } from '@shared/graphics/beats'
import { beatFrame, beatsUnder, songSpan, songTimes, LANDS_SECONDS, type SongBeats } from '@shared/posters/songTimes'
import type { PosterSpan, TimedLine } from '@shared/posters/times'

/*
 * Posters on the beats of a song (songTimes.ts), over made-up songs of every
 * pace a tracker answers with, at every frame rate a project can have.
 */
const line = (text: string, more: Partial<TimedLine> = {}): TimedLine => ({ line: text, lead: text.split(' ').slice(0, -1).join(' '), alone: !text.includes(' '), ...more })
const LINES = [
  line('The light was perfect'), line('Wait'), line('We opened our cafe in March'), line('She said yes'), line('Every photo you take today is somebody’s favourite one tomorrow morning'),
  line('Our team never sleeps'), line('Come and see us')
]
/** A beat every `60 / bpm` s from `first` on, every fourth of them a downbeat beginning with the one at place `down`. */
const song = (bpm: number, seconds: number, { first = 80, down = 0, drop = [] as number[] } = {}): MusicAnalysis => {
  const step = 60_000 / bpm
  const beats = Array.from({ length: Math.floor((seconds * 1000 - first) / step) + 1 }, (_, i) => first + i * step)
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === down), tiers: beats.map(() => 2), drops: drop.map((ms) => ({ ms, score: 1 })), buildups: [], sections: [], durationMs: seconds * 1000 }
}
const clipOf = (seconds: number, fps: number, more: { start?: number; inPoint?: number; speed?: number } = {}): { start: number; inPoint: number; duration: number; speed?: number } => ({ start: 0, inPoint: 0, duration: Math.round(seconds * fps), ...more })
const under = (bpm: number, seconds: number, fps: number, more: Parameters<typeof song>[2] = {}, start = 0): SongBeats => beatsUnder(clipOf(seconds, fps, { start }), song(bpm, seconds, more), fps)!

const SPEEDS = Array.from({ length: 68 }, (_, i) => 62 + 2 * i)
const RATES = [24, 25, 30, 50, 60]
const PATHS: Parameters<typeof song>[2][] = [{}, { first: 700, down: 1 }, { first: 10, down: 3, drop: [7300] }]

/** What must be true of posters on any song. The first thing that is not, in words. `first` and `bpm` are the song's own, which began with the film. */
function wrongIn(spans: readonly PosterSpan[], lines: readonly TimedLine[], start: number, fps: number, bpm: number, first: number): string | null {
  const onBeat = (frame: number): boolean => {
    const beat = ((frame / fps) * 1000 - first) / (60_000 / bpm)
    return (Math.abs(beat - Math.round(beat)) * 60 * fps) / bpm <= 1.01
  }
  let from = start
  for (const [i, span] of spans.entries()) {
    if (span.start !== from) return `poster ${i} begins at ${span.start} and the one before it ends at ${from}`
    from += span.duration
    if (!onBeat(from)) return `poster ${i} ends at ${from}, on no beat`
    // The time a line takes to read, said here by itself: the eye finds it, reads twenty letters a second, and rests.
    const need = Math.max(1.5, 0.35 + readingSeconds(lines[i].line) + 0.5) + (i === lines.length - 1 ? 1 : 0)
    if (span.duration < need * fps - 1) return `poster ${i} is there ${span.duration / fps} s and takes ${need} s to read`
    if (lines[i].alone) {
      if (span.bigAt !== undefined) return `poster ${i} is empty until a beat`
      continue
    }
    if (span.bigAt === undefined) return `the big word of poster ${i} has no beat`
    const lands = span.start + span.bigAt + Math.round(LANDS_SECONDS * fps)
    if (!onBeat(lands)) return `the big word of poster ${i} lands at ${lands}, on no beat`
    if (span.bigAt < 0.2 * fps) return `the big word of poster ${i} comes with the slide`
    if (span.duration - span.bigAt < 0.7 * fps) return `the big word of poster ${i} is there ${(span.duration - span.bigAt) / fps} s`
  }
  return null
}

describe('posters on a song', () => {
  it('are on its beats, joined, long enough to read, each big word on a beat: 62 to 196 beats a minute, five frame rates, songs long and short, from its start and from the middle of it', () => {
    const told: string[] = []
    for (const fps of RATES) for (const bpm of SPEEDS) for (const seconds of [9, 60]) for (const path of PATHS) for (const start of [0, 131]) {
      const beats = under(bpm, seconds, fps, path)
      const wrong = wrongIn(songTimes(LINES, beats, start), LINES, start, fps, bpm, path!.first ?? 80)
      if (wrong) told.push(`${bpm} at ${fps}, ${seconds} s, from ${start}: ${wrong}`)
    }
    expect(told.slice(0, 5)).toEqual([])
  })

  it('the first poster is not cut short by the song’s own start, which is a beat of the grid and none of the song', () => {
    // The first beat 0.7 s in, in the middle of what would be a beat.
    const beats = under(120, 40, 30, { first: 300 })
    expect(beats.at[0]).toBe(9)
    const [first] = songTimes(LINES, beats, 0)
    expect(first.duration).toBe(9 + 4 * 15)
  })

  it('short lines cut at one pace, about two seconds, and always on a strong beat', () => {
    for (const down of [0, 1, 2, 3]) {
      const beats = under(120, 40, 30, { first: 500, down })
      const spans = songTimes(['One two', 'We came', 'It rained', 'She said yes'].map((l) => line(l)), beats, 0)
      const cuts = spans.map((s) => beats.at.indexOf(s.start + s.duration) % 2)
      expect(new Set(cuts)).toEqual(new Set([down % 2]))
      expect(spans.slice(1, 3).map((s) => s.duration)).toEqual([60, 60])
    }
  })

  it('a drop beside a cut takes it, and one that would leave a line unread does not', () => {
    // 1.85 s to read: four beats, and the drop may have it from there on, never before.
    const stays = (drop: number, last = false): number => songSpan(line('We opened our cafe then'), 15, last, under(120, 60, 30, { first: 500, drop: [500 + drop * 500] })).duration / 15
    expect([2, 3, 4, 5, 6, 7].map((drop) => stays(drop))).toEqual([4, 4, 4, 5, 6, 4])
    expect(stays(7, true)).toBe(6)
  })

  it('past the end of the song, and before it begins, the same beat goes on', () => {
    // 119 beats a minute: 15.126 frames, so a step that is rounded would be a frame out after eight of them.
    const beats = under(119, 5, 30, { first: 200 })
    const spans = songTimes(LINES, beats, 0)
    const step = (60 / 119) * 30
    for (const { start, duration } of spans) expect(Math.abs((((start + duration - 6) / step + 0.5) % 1) - 0.5) * step).toBeLessThan(1.1)
    // Posters first and the song ten seconds later.
    const late = under(119, 60, 30, { first: 200 }, 300)
    const early = songTimes(LINES, late, 0)
    expect(early[0].duration).toBeLessThan(100)
    for (const { start, duration } of early) expect(Math.abs((((start + duration - 306) / step + 100.5) % 1) - 0.5) * step).toBeLessThan(1.1)
  })

  it('a time that was set by hand goes to the nearest beat, whichever it is, and never under a second', () => {
    const beats = under(100, 60, 30, { first: 600 })
    // A beat is 18 frames; from the first on.
    const stays = (seconds: number): number => songSpan(line('She said yes', { pick: { seconds } }), 18, false, beats).duration
    expect([1, 1.1, 1.4, 1.6, 1.9, 2.4].map(stays)).toEqual([36, 36, 36, 54, 54, 72])
    // At 72 a beat is 25 frames: one of them is nearer to a second than two, and is shorter than one.
    expect(songSpan(line('She said yes', { pick: { seconds: 1 } }), 18, true, under(72, 60, 30, { first: 600 })).duration).toBe(50)
  })

  it('a song that is trimmed, moved and played faster is read where its clip stands', () => {
    const file = song(120, 100, { first: 0 })
    // From 10 s of the file on, at twice the speed: a beat every quarter second from frame 100.
    const beats = beatsUnder({ start: 100, inPoint: 300, duration: 300, speed: 2 }, file, 30)!
    expect(beats.at.slice(0, 5)).toEqual([108, 115, 123, 130, 138])
    expect(beats.at[beats.at.length - 1]).toBe(400)
    // The same, asked of the helper from 8 s of the file on.
    const asked = { ...file, beats: file.beats.filter((ms) => ms >= 8000).map((ms) => ms - 8000) }
    expect(beatsUnder({ start: 100, inPoint: 300, duration: 300, speed: 2 }, asked, 30, 8000)!.at).toEqual(beats.at)
  })

  it('a drop whose sound comes in beside its beat is cut on with the sound, whatever part of the song was read and however fast it plays', () => {
    const tracked = song(120, 60, { first: 500, down: 2, drop: [9500] })
    for (const hitMs of [9240, 9730]) for (const [clip, fromMs, frame] of [
      [clipOf(60, 30), 0, Math.round(hitMs * 0.03)],
      [{ ...clipOf(60, 30), start: 100, inPoint: 90, speed: 2 }, 0, 100 + Math.round(((hitMs - 3000) / 2) * 0.03)],
      [clipOf(60, 30), 4000, Math.round((hitMs + 4000) * 0.03)]
    ] as const) {
      const beats = beatsUnder(clip, { ...tracked, drops: [{ ms: 9500, score: 1, hitMs }] }, 30, fromMs)!
      expect(beats.drops).toEqual([frame])
      const at = beats.at.indexOf(frame)
      expect(beats.strong[at]).toBe(true)
      // In the place of the beat it was put on, and of no other.
      expect(beats.at).toHaveLength(beatsUnder(clip, tracked, 30, fromMs)!.at.length)
      expect(beats.at.toSpliced(at, 1)).toEqual(beatsUnder(clip, tracked, 30, fromMs)!.at.toSpliced(at, 1))
    }
    // A poster that ends beside it ends with it.
    const beats = beatsUnder(clipOf(60, 30), { ...tracked, drops: [{ ms: 9500, score: 1, hitMs: 9240 }] }, 30)!
    expect(songSpan(line('She said yes'), 195, false, beats).duration).toBe(277 - 195)
  })

  it('a break in which no beat was heard is counted through', () => {
    const whole = song(120, 40, { first: 500 })
    const torn = { ...whole, beats: whole.beats.filter((ms) => ms <= 6000 || ms >= 11_000) }
    expect(beatsUnder(clipOf(40, 30), torn, 30)!.at).toEqual(beatsUnder(clipOf(40, 30), whole, 30)!.at)
  })

  it('a beat that is off by the tracker’s own step does not pull the pace after the song with it', () => {
    const whole = song(120, 20, { first: 500 })
    const rough = { ...whole, beats: whole.beats.map((ms) => Math.round(ms / 23.2) * 23.2) }
    expect(beatsUnder(clipOf(20, 30), rough, 30)!.steps[0]).toBeCloseTo(15, 1)
  })

  it('there is nothing to cut on without a beat, with one, or with what is no number', () => {
    const none = song(120, 20)
    expect(beatsUnder(clipOf(20, 30), null, 30)).toBeNull()
    expect(beatsUnder(clipOf(20, 30), { ...none, beats: [] }, 30)).toBeNull()
    expect(beatsUnder(clipOf(20, 30), { ...none, beats: [500] }, 30)).toBeNull()
    expect(beatsUnder(clipOf(20, 30), { ...none, beats: [NaN, 500, NaN] }, 30)).toBeNull()
    expect(beatsUnder(clipOf(20, 30), { ...none, beats: [500, 500, 500] }, 30)).toBeNull()
    // All of them before the part that is played.
    expect(beatsUnder({ start: 0, inPoint: 900, duration: 300 }, none, 30)).toBeNull()
  })

  it('beats before the first and after the last are counted from the one next to them', () => {
    const beats = under(120, 10, 30, { first: 500 })
    expect([-2, -1, 0, 1].map((i) => beatFrame(beats, i))).toEqual([-15, 0, 15, 30])
    expect(beatFrame(beats, beats.at.length + 1)).toBe(beats.at[beats.at.length - 1] + 30)
  })
})
