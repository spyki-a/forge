import { describe, expect, it } from 'vitest'
import type { PieceOn } from '@shared/automation/beatCuts'
import { MAX_UPSCALE } from '@shared/automation/framing'
import { ON_THE_BIGGEST_HIT, pieceCrop, planReel, videoReelClips } from '@shared/automation/reel'
import type { ReelMoment } from '@shared/automation/reelMoments'
import { solveCrop } from '@shared/render/crop'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { madeSong } from './madeReels'

/* The clips of a reel with videos in it: how each fills the frame, moves, sounds and says why it is there. */

const file = (id: string, kind: 'video' | 'image', width = 1920, height = 1080): MediaAsset => ({
  id, path: `/v/${id}`, name: id, kind, durationFrames: 900, width, height, fps: kind === 'video' ? 30 : null, hasVideo: true, hasAudio: kind === 'video', size: 10
})
const ASSETS = [file('wide', 'video'), file('big', 'video', 3840, 2160), file('tall', 'video', 1080, 1920), file('photo', 'image', 1600, 1067), file('other', 'image', 1000, 1500)]
const project = (width = 1080, height = 1920): Project => ({ ...emptyProject(), assets: ASSETS, settings: { ...emptyProject().settings, width, height, fps: 30 } })
const moment = (assetId: string, over: Partial<ReelMoment> = {}): ReelMoment => ({ assetId, from: 0, frames: 40, inPoint: assetId === 'photo' || assetId === 'other' ? 0 : 60, on: 'beat', loud: 0.5, reframed: false, again: false, ...over })
const row = (...list: ReelMoment[]): ReelMoment[] => list.map((m, i) => ({ ...m, from: i * 40 }))
const lay = (moments: ReelMoment[], over: Partial<Parameters<typeof videoReelClips>[3]> = {}, p = project()) =>
  videoReelClips(p, moments, 'v2', { offset: 90, whole: false, motionAmount: 0.14, transitionRate: 0.55, ...over })
const OUT = { width: 1080, height: 1920 }

describe('where they lie', () => {
  it('from the song’s first frame, each at its moment of the file, under one rule', () => {
    const { clips } = lay(row(moment('wide'), moment('photo'), moment('tall', { inPoint: 200 })))
    expect(clips.map((c) => [c.start, c.duration, c.inPoint, c.trackId, c.generatedBy?.rule])).toEqual([[90, 40, 60, 'v2', 'reel.beatsync'], [130, 40, 0, 'v2', 'reel.beatsync'], [170, 40, 200, 'v2', 'reel.beatsync']])
    expect(new Set(clips.map((c) => c.id)).size).toBe(3)
  })

  it('a video plays without its sound, by the flag and not the volume', () => {
    const { clips } = lay(row(moment('wide'), moment('photo')))
    expect(clips.map((c) => [c.muted, c.volume])).toEqual([[true, 1], [undefined, 1]])
  })
})

describe('the frame is filled (V16)', () => {
  it('videos and photos alike are cut to the film’s shape, and leave no black line', () => {
    const { clips } = lay(row(moment('wide'), moment('photo')))
    for (const [i, c] of clips.entries()) {
      expect(c.crop).toEqual(solveCrop(ASSETS.find((a) => a.id === c.assetId)!, OUT))
      expect(c.crop!.width / c.crop!.height, String(i)).toBeCloseTo(9 / 16, 1)
      expect(c.transform.fit).toBe('cover')
    }
    expect(lay(row(moment('tall'))).clips[0].crop).toBeUndefined()
  })
  it('switched off, the whole picture is there', () => {
    for (const c of lay(row(moment('wide'), moment('photo')), { whole: true }).clips) expect([c.crop, c.transform.fit]).toEqual([undefined, undefined])
  })
})

describe('a picture that would look like the one before it (V17)', () => {
  const crop = (id: string, over: Partial<Parameters<typeof pieceCrop>[2]>, canvas = OUT) => pieceCrop(ASSETS.find((a) => a.id === id)!, canvas, { whole: false, reframed: true, ...over })
  const blown = (c: { width: number; height: number }, canvas = OUT): number => Math.max(canvas.width / c.width, canvas.height / c.height)

  it('comes 1.4 times closer where there are pixels for it, in the middle', () => {
    const [plain, close] = [crop('big', { reframed: false })!, crop('big', {})!]
    expect(plain.width / close.width).toBeCloseTo(1.4, 1)
    expect(blown(close)).toBeLessThan(MAX_UPSCALE)
    expect(close.x + close.width / 2).toBeCloseTo(plain.x + plain.width / 2, -1)
  })

  it('and where it would be soft it is moved to one side, then to the other, as large as it was', () => {
    const [plain, left, right] = [crop('wide', { reframed: false })!, crop('wide', { turn: 0 })!, crop('wide', { turn: 1 })!]
    expect([left.width, right.width]).toEqual([plain.width, plain.width])
    // Far enough to be seen as another picture.
    expect(plain.x - left.x).toBeGreaterThan(plain.width * 0.15)
    expect(right.x - plain.x).toBeGreaterThan(plain.width * 0.15)
  })

  it('and whoever stands in the middle stays whole: a face of a sixth of the picture, with air beside it', () => {
    for (const [id, canvas] of [['wide', OUT], ['tall', { width: 1920, height: 1080 }]] as const) {
      const size = ASSETS.find((a) => a.id === id)!
      for (const turn of [0, 1]) {
        const c = crop(id, { turn }, canvas)!
        const [from, long, all] = id === 'wide' ? [c.x, c.width, size.width!] : [c.y, c.height, size.height!]
        expect(from, `${id} ${turn}`).toBeLessThan(all / 2 - all / 12 - long * 0.02)
        expect(from + long, `${id} ${turn}`).toBeGreaterThan(all / 2 + all / 12 + long * 0.02)
      }
    }
  })

  it('what is sharp enough now and would be soft when it is closer goes aside too', () => {
    const between = { width: 2704, height: 1520 }
    const plain = pieceCrop(between, OUT, { whole: false, reframed: false })!
    const [blownNow, aside] = [blown(plain), pieceCrop(between, OUT, { whole: false, reframed: true })!]
    expect(blownNow).toBeLessThan(MAX_UPSCALE)
    expect([aside.width, aside.height]).toEqual([plain.width, plain.height])
    expect(aside.x).toBeLessThan(plain.x)
  })

  it('with no side to go to it comes closer all the same, or the cut would not be seen', () => {
    const close = crop('tall', {})!
    expect(1080 / close.width).toBeCloseTo(1.4, 1)
  })

  it('a tall one in a wide film goes up and down', () => {
    const [up, down] = [crop('tall', { turn: 0 }, { width: 1920, height: 1080 })!, crop('tall', { turn: 1 }, { width: 1920, height: 1080 })!]
    expect(up.y).toBeLessThan(down.y)
    expect([up.width, down.width]).toEqual([1080, 1080])
  })

  it('the pieces of a reel take the two sides in turns', () => {
    const { clips } = lay(row(moment('wide'), moment('wide', { reframed: true }), moment('wide'), moment('wide', { reframed: true })))
    expect(clips[1].crop!.x).toBeLessThan(clips[0].crop!.x)
    expect(clips[3].crop!.x).toBeGreaterThan(clips[2].crop!.x)
  })
})

describe('cuts and transitions (V15)', () => {
  it('beside a video every cut is plain, and between two photos the slider counts', () => {
    const list = row(moment('photo'), moment('other'), moment('wide'), moment('photo'), moment('other'), moment('photo'), moment('wide'), moment('big'))
    const at = (rate: number): number[] => lay(list, { transitionRate: rate }).tiers.flatMap((t, i) => (t === null ? [] : [i]))
    expect(at(1)).toEqual([1, 4, 5])
    expect(at(0)).toEqual([])
    expect(at(0.55)).toHaveLength(2)
    expect(at(0.1)).toHaveLength(1)
    expect(lay(row(moment('wide'), moment('photo'), moment('big')), { transitionRate: 1 }).tiers).toEqual([null, null, null])
  })
})

describe('how a photo moves among videos', () => {
  it('by the slider and by how loud it is, and it shakes on a great hit; a video does not move', () => {
    const of = (m: Partial<ReelMoment>, amount = 0.14): Clip => lay(row(moment('photo', m)), { motionAmount: amount }).clips[0]
    expect(of({ on: 'great' }).motion?.kind).toBe('shake')
    expect(of({ on: 'biggest' }).motion?.kind).toBe('shake')
    expect(of({ loud: 0.1 }).motion).toMatchObject({ kind: 'kenburns', amount: 0.14 * 0.8 })
    expect(of({ loud: 0.6 }).motion).toMatchObject({ kind: 'kenburns', amount: 0.14 })
    expect(of({ loud: 0.9 }).motion).toMatchObject({ kind: 'kenburns', amount: 0.14 * 1.45 })
    expect(of({}, 0).motion).toBeUndefined()
    expect(lay(row(moment('wide', { on: 'great' }))).clips[0].motion).toBeUndefined()
  })
})

describe('why it is there (R32)', () => {
  it('each kind has its word, and only a clear hit is called the biggest (V22)', () => {
    const said = (on: PieceOn, strength?: number): string => lay(row(moment('wide', { on, ...(strength === undefined ? {} : { strength }) }))).clips[0].generatedBy!.reason
    expect((['great', 'hit', 'bar', 'beat', 'attack', 'start', 'even'] as const).map((on) => said(on))).toEqual(['on a big hit', 'on a hit', 'on beat 1', 'on the beat', 'on an attack', 'the song begins', 'between'])
    expect(said('biggest', 0.45)).toBe(ON_THE_BIGGEST_HIT)
    expect(said('biggest', 0.44)).toBe('on a big hit')
    expect(said('biggest')).toBe('on a big hit')
  })
})

describe('a reel of photos only', () => {
  it('keeps the plan it had, shot by shot: written down before a video could be in one', () => {
    const images = ['a', 'b', 'c'].map((id) => file(id, 'image'))
    const song = madeSong({ seconds: 20, bpm: 100, seed: 7 })
    song.drops.push({ ms: song.beats[16], score: 1, hitMs: song.beats[16] + 40 })
    const shots = planReel(images, song, { fps: 30, motionAmount: 0.14, transitionRate: 0.55, parallaxAssets: new Set(['b']) })
    expect(shots.map((s) => [s.assetId, s.startFrame, s.durationFrames, s.motion && 'direction' in s.motion ? `${s.motion.kind} ${s.motion.direction}` : s.motion?.kind, s.motion && 'amount' in s.motion ? Math.round(s.motion.amount * 1000) : null, s.transitionTier])).toMatchInlineSnapshot(`
      [
        [
          "a",
          6,
          72,
          "kenburns panRight",
          112,
          1,
        ],
        [
          "b",
          78,
          144,
          "parallax inRight",
          112,
          null,
        ],
        [
          "c",
          222,
          73,
          "kenburns panUp",
          112,
          1,
        ],
        [
          "a",
          295,
          71,
          "shake",
          84,
          3,
        ],
        [
          "b",
          366,
          72,
          "parallax inLeft",
          112,
          null,
        ],
        [
          "c",
          438,
          144,
          "kenburns out",
          112,
          1,
        ],
        [
          "a",
          582,
          18,
          "kenburns panRight",
          112,
          null,
        ],
      ]
    `)
  })
})
