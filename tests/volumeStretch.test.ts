import { describe, expect, it } from 'vitest'
import { MAX_GAIN, clipLevelAt, dbToGain, faderPosition, formatDb, gainToDb } from '@shared/render/audibility'
import { valueAt, type Keyframe } from '@shared/render/keyframes'
import { withClipSpeed } from '@shared/render/speed'
import { emptyProject, splitClip, trimEnd, trimStart, type Clip, type MediaAsset } from '@shared/timeline'
import {
  VOLUME_EDGE_SECONDS,
  WHOLE_LINE,
  loudestIn,
  moveStretch,
  ownAfterLevel,
  partReading,
  sameStretchOfSound,
  stretchNow,
  stretchOnClip,
  volumeEdge,
  type VolumePart,
  type VolumeStretch
} from '@shared/render/volumeStretch'

/*
 * Which stretch of a clip the marks cover, and its volume points after that
 * stretch was pulled. What the points then sound like in the file is
 * tests/integration/volumeEnvelope.int.test.ts; the pull, the slider and the
 * part's life are tests/renderer/partLevel.test.tsx, and Level on a drawn line
 * tests/renderer/lineLevel.test.tsx.
 */

/** 0.2 s at 30 fps. */
const EDGE = 6

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'song', trackId: 'a1', start: 0, duration: 300, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})
const drawn = (points: Keyframe[], over: Partial<Clip> = {}): Clip => clip({ keyframes: { volume: points }, ...over })
/** So many decibels up or down, as a distance on the fader. */
const travel = (db: number): number => Math.sign(db) * (faderPosition(1) - faderPosition(dbToGain(-Math.abs(db))))
const pulled = (c: Clip, stretch: VolumeStretch, db: number, edge = EDGE): Clip => ({
  ...c,
  keyframes: { volume: moveStretch(c, stretch, travel(db), edge) }
})
/** The clip's level at a frame, by the rule the preview and the export share. */
const level = (c: Clip, frame: number): number => clipLevelAt(c, frame, (keys, f, d) => valueAt(keys, f, d, 1))
const db = (c: Clip, frame: number): number => gainToDb(level(c, frame))
/** "114 −6 dB, 120 −18 dB": the points as they read. */
const reads = (c: Clip): string => (c.keyframes?.volume ?? []).map((k) => `${k.frame} ${formatDb(k.value)}`).join(', ')

describe('the marks on a clip', () => {
  it('are the clip’s own frames, wherever it stands on the timeline', () => {
    expect(stretchOnClip(clip({ start: 100 }), 130, 200)).toEqual({ from: 30, to: 100 })
  })

  it('one alone runs to the clip’s end, or from its start', () => {
    expect(stretchOnClip(clip({ start: 100 }), 130, null)).toEqual({ from: 30, to: null })
    expect(stretchOnClip(clip({ start: 100 }), null, 200)).toEqual({ from: null, to: 100 })
  })

  it('at the clip’s own edges or past them are open: there is no edge to hear there', () => {
    for (const [a, b] of [[100, 400], [40, 900], [99, 401]]) expect(stretchOnClip(clip({ start: 100 }), a, b), `${a} to ${b}`).toEqual({ from: null, to: null })
    expect(stretchOnClip(clip({ start: 100 }), 101, 399)).toEqual({ from: 1, to: 299 })
  })

  it('that miss it, touch it, or are not there, are no stretch of it', () => {
    const c = clip({ start: 100 })
    for (const [a, b] of [[0, 50], [0, 100], [400, 500], [null, 100], [400, null], [null, null]] as const) {
      expect(stretchOnClip(c, a, b), `${a} to ${b}`).toBeNull()
    }
  })

  it('are not asked while there is a part, which is of one clip only; and a clip that is not heard has neither', () => {
    const part: VolumePart = { clipId: 'c', from: 10, to: 20, own: 1 }
    expect(stretchNow(clip(), null, 30, 60)).toEqual({ from: 30, to: 60 })
    expect(stretchNow(clip(), part, null, null)).toMatchObject({ from: 10, to: 20 })
    expect(stretchNow(clip({ id: 'd' }), part, null, null)).toBeNull()
    expect(stretchNow(clip(), null, null, null)).toBeNull()
    for (const quiet of [{ muted: true }, { audioDetached: true }, { ramp: { from: 1, to: 2 } }, { hold: true }] satisfies Partial<Clip>[]) {
      expect(stretchNow(clip(quiet), null, 30, 60)).toBeNull()
      expect(stretchNow(clip(quiet), part, null, null)).toBeNull()
    }
    // A sticker lands at a flat 0, which is not Mute: raising a part of it is how it is brought back.
    expect(stretchNow(clip({ volume: 0 }), null, 30, 60)).toEqual({ from: 30, to: 60 })
  })
})

describe('a stretch pulled', () => {
  it('writes four points: the edges at the line’s own level, which is the fader’s and never full, and the marks at the new one', () => {
    const c = pulled(clip({ volume: dbToGain(-6) }), { from: 120, to: 210 }, -12)
    expect(reads(c)).toBe('114 −6 dB, 120 −18 dB, 210 −18 dB, 216 −6 dB')
    // Outside the edges the clip is as it was, and inside it is down all along.
    for (const frame of [0, 60, 114, 216, 299]) expect(db(c, frame), `frame ${frame}`).toBeCloseTo(-6, 6)
    for (const frame of [120, 121, 165, 209, 210]) expect(db(c, frame), `frame ${frame}`).toBeCloseTo(-18, 6)
  })

  it('has an edge of 0.2 s at every rate, and never less than a frame', () => {
    expect(VOLUME_EDGE_SECONDS).toBe(0.2)
    expect([24, 25, 30, 50, 60, 2].map(volumeEdge)).toEqual([5, 5, 6, 10, 12, 1])
  })

  it('writes nothing at an edge of the clip’s own, so a clip trimmed longer afterwards has no jump in it', () => {
    const to = pulled(clip(), { from: 120, to: null }, -12)
    expect(reads(to)).toBe('114 0 dB, 120 −12 dB')
    expect(db(trimEnd(to, 900, 900), 899)).toBeCloseTo(-12, 6)

    const from = pulled(clip({ inPoint: 100, start: 100 }), { from: null, to: 120 }, -12)
    expect(reads(from)).toBe('0 −12 dB, 120 −12 dB, 126 0 dB')
    const longer = trimStart(from, 0)
    expect(longer.duration).toBe(400)
    expect(db(longer, 0)).toBeCloseTo(-12, 6)
    expect(db(longer, 300)).toBeCloseTo(0, 6)

    const whole = pulled(clip(), { from: null, to: null }, -12)
    expect(reads(whole)).toBe('0 −12 dB')
    expect(db(whole, 299)).toBeCloseTo(-12, 6)
  })

  it('on a clip’s first frames keeps its edge where the mark put it, before the clip', () => {
    const c = pulled(clip(), { from: 2, to: 100 }, -12)
    expect(reads(c)).toBe('-4 0 dB, 2 −12 dB, 100 −12 dB, 106 0 dB')
    expect(level(c, 0)).toBeGreaterThan(level(c, 2))
  })

  it('pulled twice moves the same four points', () => {
    const once = pulled(clip(), { from: 120, to: 210 }, -6)
    const twice = pulled(once, { from: 120, to: 210 }, -6)
    expect(reads(twice)).toBe('114 0 dB, 120 −12 dB, 210 −12 dB, 216 0 dB')
    expect(reads(pulled(twice, { from: 120, to: 210 }, 12))).toBe('114 0 dB, 120 0 dB, 210 0 dB, 216 0 dB')
  })

  it('beside another part leaves that one down', () => {
    const first = pulled(clip(), { from: 60, to: 120 }, -12)
    // Eight frames on: the second's edge begins in the first's, and takes the place of the point inside it.
    const both = pulled(first, { from: 128, to: 200 }, -20)
    expect((both.keyframes?.volume ?? []).map((k) => k.frame)).toEqual([54, 60, 120, 122, 128, 200, 206])
    for (const frame of [60, 90, 120]) expect(db(both, frame), `frame ${frame}`).toBeCloseTo(-12, 6)
    // The edge starts from the line as it stands there, a third of the way back up.
    expect(level(both, 122)).toBeCloseTo(level(first, 122), 6)
    for (const frame of [128, 160, 200]) expect(db(both, frame), `frame ${frame}`).toBeCloseTo(-20, 6)
    for (const frame of [30, 54, 206, 280]) expect(db(both, frame), `frame ${frame}`).toBeCloseTo(0, 6)
  })

  describe('marked where another part ends or begins', () => {
    const first: VolumeStretch = { from: 100, to: 200 }
    const next: VolumeStretch = { from: 200, to: 290 }
    /** The points and the level, joined at frame 200 and level all the way. */
    const LEVEL = '94 0 dB, 100 −12 dB, 200 −12 dB, 206 −12 dB, 290 −12 dB, 296 0 dB'

    it('goes on from it with no hole at the join, whichever of the two is made first', () => {
      const after = pulled(pulled(clip(), first, -12), next, -12)
      expect(reads(after)).toBe(LEVEL)
      const before = pulled(pulled(clip(), next, -12), first, -12)
      expect(reads(before)).toBe('94 0 dB, 100 −12 dB, 194 −12 dB, 200 −12 dB, 290 −12 dB, 296 0 dB')
      for (const c of [after, before]) for (let frame = 100; frame <= 290; frame++) expect(db(c, frame), `frame ${frame}`).toBeCloseTo(-12, 6)
    })

    it('anywhere in the other one’s edge, and with an edge a change of frame rate made a frame longer', () => {
      for (const from of [201, 203, 205]) expect(reads(pulled(pulled(clip(), first, -12), { from, to: 290 }, -12)), `from ${from}`).toBe(LEVEL)
      const longer = drawn([{ frame: 100, value: 1 }, { frame: 200, value: 1, ease: 'linear' }, { frame: 207, value: 0.25 }])
      const c = pulled(longer, next, 6)
      for (const frame of [207, 250, 290]) expect(db(c, frame) - db(longer, frame), `frame ${frame}`).toBeCloseTo(6, 4)
      expect(level(c, 200)).toBe(1)
    })

    it('fills the gap between two parts, and one too short for two edges', () => {
      const gap = (from: number, to: number): Clip =>
        pulled(pulled(pulled(clip(), { from: 60, to: from }, -12), { from: to, to: 280 }, -12), { from, to }, -12)
      for (const [from, to] of [[120, 200], [120, 132]]) {
        const c = gap(from, to)
        for (let frame = 60; frame <= 280; frame++) expect(db(c, frame), `${from} to ${to}, frame ${frame}`).toBeCloseTo(-12, 6)
      }
    })

    it('can be raised beside one that is at the top, and reads its own change', () => {
      const top = pulled(clip(), first, 6)
      const own = loudestIn(top, next, EDGE)
      expect(own).toBe(1)
      const c = pulled(top, next, 3)
      expect(reads(c)).toBe('94 0 dB, 100 +6 dB, 200 +6 dB, 206 +3 dB, 290 +3 dB, 296 0 dB')
      expect(partReading(c, next, own, EDGE).text).toBe('+3 dB')
      // And from its other side.
      expect(reads(pulled(pulled(clip(), next, 6), first, 3))).toBe('94 0 dB, 100 +3 dB, 194 +3 dB, 200 +6 dB, 290 +6 dB, 296 0 dB')
    })

    it('each of the two is still pulled by itself afterwards', () => {
      const both = pulled(pulled(clip(), first, 6), next, 3)
      expect(reads(pulled(both, next, -6))).toBe('94 0 dB, 100 +6 dB, 200 +6 dB, 206 −3 dB, 290 −3 dB, 296 0 dB')
      expect(reads(pulled(both, first, -6))).toBe('94 0 dB, 100 0 dB, 200 0 dB, 206 +3 dB, 290 +3 dB, 296 0 dB')
    })
  })

  it('a part of a few frames, or with a steep shape drawn against its marks, is still moved from mark to mark', () => {
    const short = pulled(clip(), { from: 120, to: 122 }, -6)
    expect(reads(pulled(short, { from: 120, to: 122 }, -6))).toBe('114 0 dB, 120 −12 dB, 122 −12 dB, 128 0 dB')
    const steep = drawn([{ frame: 0, value: 1 }, { frame: 123, value: 0.5 }, { frame: 207, value: 0.5 }, { frame: 299, value: 1 }])
    const once = pulled(steep, { from: 120, to: 210 }, -6)
    const twice = pulled(once, { from: 120, to: 210 }, -6)
    for (const frame of [120, 123, 165, 207, 210]) expect(db(twice, frame) - db(once, frame), `frame ${frame}`).toBeCloseTo(-6, 6)
    // A held step is no edge, however short: the part begins at its mark.
    const step = drawn([{ frame: 0, value: 1, ease: 'hold' }, { frame: 118, value: 0.5, ease: 'hold' }, { frame: 121, value: 1 }])
    const c = pulled(step, { from: 119, to: 210 }, -12)
    for (const frame of [119, 120, 121, 210]) expect(db(c, frame) - db(step, frame), `frame ${frame}`).toBeCloseTo(-12, 6)
  })

  it('keeps a shape drawn inside it, moved down by the same distance all along, and the line outside it', () => {
    const shape = drawn([
      { frame: 0, value: 1, ease: 'hold' },
      { frame: 60, value: 0.7, ease: 'linear' },
      { frame: 150, value: 0.4, ease: 'smooth' },
      { frame: 180, value: 0.9, ease: 'linear' },
      { frame: 280, value: 0.5, ease: 'linear' }
    ])
    const c = pulled(shape, { from: 120, to: 210 }, -12)
    for (let frame = 120; frame <= 210; frame += 5) expect(db(c, frame) - db(shape, frame), `frame ${frame}`).toBeCloseTo(-12, 4)
    for (const frame of [0, 30, 59, 60, 100, 114, 216, 250, 280, 299]) expect(level(c, frame), `frame ${frame}`).toBeCloseTo(level(shape, frame), 6)
    // Every point of it is still there, with its ease.
    expect((c.keyframes?.volume ?? []).filter((k) => [0, 60, 150, 180, 280].includes(k.frame)).map((k) => k.ease)).toEqual(['hold', 'linear', 'smooth', 'linear', 'linear'])
  })

  it('leaves a held step a held step, on both sides of the part and inside it', () => {
    const steps = drawn([
      { frame: 0, value: 1, ease: 'hold' },
      { frame: 150, value: 0.5, ease: 'hold' },
      { frame: 280, value: 1, ease: 'linear' }
    ])
    const c = pulled(steps, { from: 120, to: 210 }, -12)
    for (const frame of [100, 114, 216, 279, 280]) expect(level(c, frame), `frame ${frame}`).toBeCloseTo(level(steps, frame), 6)
    for (const frame of [120, 149, 150, 209, 210]) expect(db(c, frame) - db(steps, frame), `frame ${frame}`).toBeCloseTo(-12, 6)
    // Its own edges are slopes all the same: half-way, the level is half-way.
    expect(level(c, 117)).toBeCloseTo((level(c, 114) + level(c, 120)) / 2, 6)
    expect(level(c, 213)).toBeCloseTo((level(c, 210) + level(c, 216)) / 2, 6)
    // And after a second pull, whose edge begins and ends on points of the first one's.
    const twice = pulled(c, { from: 120, to: 210 }, -6)
    for (const frame of [100, 114, 216, 250, 279, 280]) expect(level(twice, frame), `again, frame ${frame}`).toBeCloseTo(level(steps, frame), 6)
  })

  it('takes the place of a point standing in either of its edges', () => {
    const c = pulled(drawn([{ frame: 0, value: 1 }, { frame: 117, value: 0.2 }, { frame: 213, value: 0.2 }, { frame: 299, value: 1 }]), { from: 120, to: 210 }, -12)
    expect(c.keyframes!.volume!.map((k) => k.frame)).toEqual([0, 114, 120, 210, 216, 299])
  })

  it('down to the bottom is silence all along; from there it rises together', () => {
    const c = pulled(clip(), { from: 120, to: 210 }, -100)
    expect(reads(c)).toBe('114 0 dB, 120 −∞ dB, 210 −∞ dB, 216 0 dB')
    // A quarter of the fader's height, from the bottom.
    const up = { ...c, keyframes: { volume: moveStretch(c, { from: 120, to: 210 }, 0.25, EDGE) } }
    expect(reads(up)).toBe('114 0 dB, 120 −28.5 dB, 210 −28.5 dB, 216 0 dB')
    // Further down than silence there is nothing: the points stay, and none is added.
    expect(moveStretch(c, { from: 120, to: 210 }, -0.5, EDGE)).toEqual(c.keyframes!.volume)
  })

  it('leaves a point at silence silent while anything else in the part is heard', () => {
    const c = drawn([{ frame: 100, value: 1 }, { frame: 150, value: 0 }, { frame: 200, value: 0.5 }], { volume: 0.5 })
    for (const change of [6, -12]) {
      const after = pulled(c, { from: 110, to: 190 }, change)
      expect(level(after, 150), `${change} dB`).toBe(0)
      expect(db(after, 120) - db(c, 120), `${change} dB`).toBeCloseTo(change, 4)
    }
  })

  it('stops rising when its loudest place is at the top, so the shape is not squeezed against it', () => {
    const c = drawn([{ frame: 0, value: 1 }, { frame: 150, value: 0.25 }, { frame: 299, value: 1 }])
    const up = pulled(c, { from: null, to: null }, 40)
    expect(reads(up)).toBe('0 +6 dB, 150 −6 dB, 299 +6 dB')
    // Already there: nothing to do, and no points for nothing.
    expect(moveStretch(clip({ volume: 2 }), { from: 120, to: 210 }, 0.3, EDGE)).toEqual([])
  })

  it('back where it was pressed, writes the line as it was', () => {
    expect(moveStretch(clip(), { from: 120, to: 210 }, 0, EDGE)).toEqual([])
    const c = drawn([{ frame: 117, value: 0.5, ease: 'hold' }])
    expect(moveStretch(c, { from: 120, to: 210 }, 0, EDGE)).toEqual(c.keyframes!.volume)
  })

  it('counts a sped-up clip in its frames on the timeline, as its other points are', () => {
    const song: MediaAsset = { id: 'song', path: '/x/a.wav', name: 'a', kind: 'audio', durationFrames: 900, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1 }
    const project = { ...emptyProject(), assets: [song], clips: [clip({ start: 60 })] }
    const fast = withClipSpeed(project, 'c', 1.5).clips[0]
    expect(fast.duration).toBe(200)
    // Two seconds into the clip on the timeline, two seconds long.
    const stretch = stretchOnClip(fast, 120, 180)!
    expect(stretch).toEqual({ from: 60, to: 120 })
    expect(reads(pulled(fast, stretch, -12))).toBe('54 0 dB, 60 −12 dB, 120 −12 dB, 126 0 dB')
    // And the marks past its end on the timeline are past it, though its file has more.
    expect(stretchOnClip(fast, 120, 260)).toEqual({ from: 60, to: null })
  })

  it('moves the points past an open end too, so a line that ends outside the clip keeps its slope in it', () => {
    const c = drawn([{ frame: 100, value: 1, ease: 'linear' }, { frame: 500, value: 0.2, ease: 'linear' }])
    const after = pulled(c, { from: 200, to: null }, -12)
    for (const frame of [200, 250, 299]) expect(db(after, frame) - db(c, frame), `frame ${frame}`).toBeCloseTo(-12, 4)
    // Before an open start, where a split and a trimmed start leave them.
    const early = drawn([{ frame: -200, value: 0.2, ease: 'linear' }, { frame: 50, value: 1, ease: 'linear' }, { frame: 299, value: 0.5, ease: 'linear' }])
    const moved = pulled(early, { from: null, to: 100 }, -12)
    for (const frame of [0, 25, 50, 100]) expect(db(moved, frame) - db(early, frame), `open start, frame ${frame}`).toBeCloseTo(-12, 4)
  })
})

describe('what a part reads', () => {
  const stretch = { from: 120, to: 210 }

  it('is its change from the clip’s own line, in the fader’s own words, and its height is the part’s own level', () => {
    const before = clip({ volume: dbToGain(-6) })
    const own = loudestIn(before, stretch, EDGE)
    expect(partReading(before, stretch, own, EDGE)).toEqual({ height: faderPosition(dbToGain(-6)), text: '0 dB' })
    const after = pulled(before, stretch, -12)
    expect(partReading(after, stretch, own, EDGE).text).toBe('−12 dB')
    expect(partReading(after, stretch, own, EDGE).height).toBeCloseTo(faderPosition(dbToGain(-18)), 6)
    expect(partReading(pulled(after, stretch, 15), stretch, own, EDGE).text).toBe('+3 dB')
    expect(partReading(pulled(after, stretch, -100), stretch, own, EDGE)).toEqual({ height: 0, text: '−∞ dB' })
  })

  it('is exact on a drawn shape, read at its loudest place, and follows that place when a point is moved by hand', () => {
    const before = drawn([{ frame: 0, value: 0.1 }, { frame: 150, value: 0.8 }, { frame: 299, value: 0.1 }])
    const own = loudestIn(before, stretch, EDGE)
    expect(own).toBe(0.8)
    expect(partReading(before, stretch, own, EDGE).text).toBe('0 dB')
    const after = pulled(before, stretch, -9)
    expect(partReading(after, stretch, own, EDGE).text).toBe('−9 dB')
    // Its loudest point taken to silence: the rest of the part is still heard, and still what a pull moves.
    const dipped = { ...after, keyframes: { volume: after.keyframes!.volume!.map((k) => (k.frame === 150 ? { ...k, value: 0 } : k)) } }
    expect(partReading(dipped, stretch, own, EDGE).height).toBeCloseTo(faderPosition(level(dipped, 120)), 6)
  })

  it('of a silent part is the level itself: there is nothing to compare with', () => {
    const before = clip({ volume: 0 })
    const own = loudestIn(before, stretch, EDGE)
    expect(partReading(before, stretch, own, EDGE).text).toBe('−∞ dB')
    const up = { ...before, keyframes: { volume: moveStretch(before, stretch, faderPosition(dbToGain(-10)), EDGE) } }
    expect(partReading(up, stretch, own, EDGE).text).toBe('−10 dB')
    // The clip stays silent around it.
    expect(level(up, 50)).toBe(0)
  })

  it('goes on under the fader’s bottom, where Level takes a part and it is still played', () => {
    const low = (value: number): Clip => drawn([{ frame: 114, value }, { frame: 120, value: value / 10 }, { frame: 210, value: value / 10 }, { frame: 216, value }])
    for (const at of [-19, -21, -34]) {
      const own = dbToGain(at)
      expect(partReading(low(own), stretch, own, EDGE).text, `the clip at ${at} dB`).toBe('−20 dB')
      // And one that was raised, whose own level is what lies under it.
      expect(partReading(low(own), stretch, own / 20, EDGE).text, `raised, the clip at ${at} dB`).toBe('+6 dB')
    }
  })
})

describe('the whole of a line, which Level moves', () => {
  /** A part of 12 dB down in a clip at -3 dB. */
  const lowered = pulled(clip({ volume: dbToGain(-3) }), { from: 120, to: 210 }, -12)

  it('goes by the same distance all along and adds no point; its loudest place is what Level reads', () => {
    expect(formatDb(loudestIn(lowered, WHOLE_LINE, EDGE))).toBe('−3 dB')
    expect(reads(pulled(lowered, WHOLE_LINE, -6))).toBe('114 −9 dB, 120 −21 dB, 210 −21 dB, 216 −9 dB')
    expect(reads(pulled(lowered, WHOLE_LINE, 40))).toBe('114 +6 dB, 120 −6 dB, 210 −6 dB, 216 +6 dB')
  })

  it('of a muted clip is the line itself and not silence, so its shape is still there when it moves', () => {
    const muted = { ...lowered, muted: true }
    expect(loudestIn(muted, WHOLE_LINE, EDGE)).toBe(loudestIn(lowered, WHOLE_LINE, EDGE))
    expect(moveStretch(muted, WHOLE_LINE, travel(-6), EDGE)).toEqual(moveStretch(lowered, WHOLE_LINE, travel(-6), EDGE))
  })

  it('takes with it what a part in it is read against, past the top too, and not further than the line itself went', () => {
    const stretch = { from: 120, to: 210 }
    const own = dbToGain(-3)
    const after = (change: number): string => {
      const c = pulled(lowered, WHOLE_LINE, change)
      return partReading(c, stretch, ownAfterLevel(lowered, travel(change), own), EDGE).text
    }
    for (const change of [-6, 0, 3, 9, 40]) expect(after(change), `${change} dB`).toBe('−12 dB')
    // A part of the whole clip: its own level is above the line all along, and goes over the top.
    const all = pulled(clip(), WHOLE_LINE, -20)
    const up = pulled(all, WHOLE_LINE, 40)
    expect(gainToDb(ownAfterLevel(all, travel(40), 1))).toBeCloseTo(26.02, 2)
    expect(partReading(up, WHOLE_LINE, ownAfterLevel(all, travel(40), 1), EDGE).text).toBe('−20 dB')
  })

  it('silent all over, rises as one, and a part in it is then no quieter than the rest', () => {
    const silent = pulled(lowered, WHOLE_LINE, -100)
    expect(reads(silent)).toBe('114 −∞ dB, 120 −∞ dB, 210 −∞ dB, 216 −∞ dB')
    const up = { ...silent, keyframes: { volume: moveStretch(silent, WHOLE_LINE, 0.5, EDGE) } }
    expect(reads(up)).toBe('114 −17 dB, 120 −17 dB, 210 −17 dB, 216 −17 dB')
    expect(partReading(up, { from: 120, to: 210 }, ownAfterLevel(silent, 0.5, 0), EDGE).text).toBe('0 dB')
  })
})

describe('a clip cut through a slope of its line', () => {
  /** From silence at the clip's start to 0 dB at frame 300, of which the clip plays half. */
  const rising = drawn([{ frame: 0, value: 0, ease: 'linear' }, { frame: 300, value: 1, ease: 'linear' }], { duration: 150 })
  /** Its other way round: what is left of a fade away after its first half is cut off. */
  const falling = drawn([{ frame: -150, value: 1, ease: 'linear' }, { frame: 150, value: 0, ease: 'linear' }], { duration: 150 })
  const values = (c: Clip): number[] => c.keyframes!.volume!.map((k) => k.value)

  it('is read at its edge, and goes by the same distance all along right up to the top', () => {
    for (const c of [rising, falling]) {
      expect(formatDb(loudestIn(c, WHOLE_LINE, EDGE))).toBe('−6 dB')
      for (const change of [-30, 3, 6, 9]) {
        const after = pulled(c, WHOLE_LINE, change)
        for (const frame of [1, 40, 75, 149]) expect(db(after, frame) - db(c, frame), `${change} dB, frame ${frame}`).toBeCloseTo(change, 4)
        expect(Math.max(...values(after)), `${change} dB`).toBeLessThanOrEqual(MAX_GAIN)
      }
      const top = pulled(c, WHOLE_LINE, 40)
      expect(formatDb(loudestIn(top, WHOLE_LINE, EDGE))).toBe('+6 dB')
      expect(formatDb(loudestIn(pulled(top, WHOLE_LINE, -12), WHOLE_LINE, EDGE))).toBe('−6 dB')
    }
  })

  it('and so does a part that runs to that edge', () => {
    for (const [c, stretch] of [[rising, { from: 60, to: null }], [falling, { from: null, to: 90 }]] satisfies [Clip, VolumeStretch][]) {
      const after = pulled(c, stretch, 9)
      for (const frame of [60, 75, 90]) expect(db(after, frame) - db(c, frame), `frame ${frame}`).toBeCloseTo(9, 4)
      // Beside it the line is as it was, to its far end.
      for (const frame of stretch.from ? [0, 30, 54] : [96, 120, 149]) expect(level(after, frame), `frame ${frame}`).toBeCloseTo(level(c, frame), 6)
    }
  })

  it('keeps the points outside it while the top does not stop them, for the day it is pulled long again', () => {
    for (const change of [-12, 3, 6]) {
      const after = pulled(rising, WHOLE_LINE, change)
      expect(after.keyframes!.volume!.map((k) => k.frame), `${change} dB`).toEqual([0, 300])
      expect(formatDb(level({ ...after, duration: 300 }, 300))).toBe(formatDb(dbToGain(change)))
    }
    // A flat line runs out of the clip on both sides, as loud there as in it.
    const flat = drawn([{ frame: -30, value: 0.613 }, { frame: 500, value: 0.613 }])
    expect(reads(pulled(flat, WHOLE_LINE, 40))).toBe('-30 +6 dB, 500 +6 dB')
    // The far side of a held step has no say in the clip: it stays a step, held to the top.
    const step = drawn([{ frame: 0, value: 0.25, ease: 'hold' }, { frame: 200, value: 1 }], { duration: 150 })
    expect(reads(pulled(step, WHOLE_LINE, 12))).toBe('0 0 dB, 200 +6 dB')
  })

  it('silent inside, rises alone: what is louder beyond its end stays as it was', () => {
    const c = drawn([{ frame: 0, value: 0 }, { frame: 200, value: 0 }, { frame: 300, value: 1 }], { duration: 150 })
    expect(loudestIn(c, WHOLE_LINE, EDGE)).toBe(0)
    const up = { ...c, keyframes: { volume: moveStretch(c, WHOLE_LINE, 0.5, EDGE) } }
    expect(reads(up)).toBe('0 −17 dB, 200 −17 dB, 300 0 dB')
  })
})

describe('the same stretch of sound', () => {
  it('is kept by a move and a change of level, and lost by a trim, a slip, a split and a speed', () => {
    const c = clip({ inPoint: 50, start: 60 })
    expect(sameStretchOfSound(c, { ...c, start: 400, trackId: 'a2', volume: 0.2 } as Clip)).toBe(true)
    // A speed of 1 and none are the same.
    expect(sameStretchOfSound(c, { ...c, speed: 1 })).toBe(true)
    for (const [what, other] of Object.entries({
      'its end trimmed': trimEnd(c, 200, 900),
      'its start trimmed': trimStart(c, 100),
      slipped: { ...c, inPoint: 20 },
      split: splitClip(c, 200)![0],
      'another speed': { ...c, speed: 2 }
    })) expect(sameStretchOfSound(c, other), what).toBe(false)
  })
})
