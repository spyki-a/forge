import { describe, expect, it } from 'vitest'
import { linesAfter, linesBefore, reelCount, reelNotice, reelUses } from '@shared/automation/reelLines'
import { cutsKey, lookSeconds, reelFiles, reelItems, toLookThrough, withAllIn, withChoiceOf, withNoneIn, withPressed, withReelChoice } from '@shared/automation/reelItems'
import { fillPieces, longestPiece } from '@shared/automation/reelMoments'
import { planPieces } from '@shared/automation/beatCuts'
import { removeAssets } from '@shared/edit/removeAssets'
import { emptyProject, type Clip, type MediaAsset, type Project, type ReelPace } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { madeSong } from './madeReels'

/* Which files a beat-synced reel takes and in which order, and what its tile says of them. */

const video = (id: string, seconds = 10, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/v/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: Math.round(seconds * 30), width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10, ...over
})
const photo = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({ ...video(id), path: `/p/${id}.jpg`, kind: 'image', durationFrames: 150, fps: null, hasAudio: false, ...over })
const song: MediaAsset = { ...video('song', 30), path: '/m/song.wav', kind: 'audio', width: null, height: null, hasVideo: false }
const clip = (assetId: string, trackId: string): Clip => ({
  id: `c-${assetId}`, assetId, trackId, start: 0, duration: 900, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
})
const project = (assets: MediaAsset[], over: Partial<Project> = {}): Project => ({ ...emptyProject(), assets: [...assets, song], clips: [clip('song', 'a1')], ...over })
const on = (p: Project): string => reelFiles(p).on.map((a) => a.id).join('')
const words = (n: number): Transcript => ({ assetId: 'x', language: 'en', model: 'm', durationMs: 1, segments: [], words: Array.from({ length: n }, (_, index) => ({ index, text: 'a', startMs: 0, endMs: 1, confidence: 1 })) })

describe('what can be in it', () => {
  it('the person’s photos and videos, and nothing else', () => {
    const p = project([
      photo('a'), video('b'), video('c', 10, { library: true }), video('d', 10, { offline: true }), video('e', 10, { width: null }),
      video('f', 10, { cutout: { of: 'a' } as unknown as MediaAsset['cutout'] }), photo('g', { size: 0 }), photo('h', { library: true })
    ])
    expect(reelFiles(p).all.map((a) => a.id)).toEqual(['a', 'b'])
  })

  it('not the video whose sound is the song', () => {
    const p = project([video('a'), video('b')])
    expect(on({ ...p, clips: [clip('b', 'a1')] })).toBe('a')
  })
})

describe('the choice', () => {
  const p = project([photo('a'), video('b'), video('c'), photo('d')])

  it('nothing chosen: all of them, as they lie in Upload', () => expect(on(p)).toBe('abcd'))

  it('a press takes one out, and another puts it last', () => {
    const out = withPressed(p, 'b')
    expect(on(out)).toBe('acd')
    expect(on(withPressed(out, 'b'))).toBe('acdb')
    expect(withPressed(p, 'song')).toBe(p)
  })

  it('all out, then one after the other: that is the order', () => {
    const order = ['c', 'a', 'd', 'b'].reduce(withPressed, withNoneIn(p))
    expect(on(withNoneIn(p))).toBe('')
    expect(on(order)).toBe('cadb')
    expect(on(withAllIn(['c', 'a'].reduce(withPressed, withNoneIn(p))))).toBe('cabd')
  })

  it('a file uploaded later goes last', () => {
    const chosen = withPressed(p, 'a')
    expect(on({ ...chosen, assets: [video('e'), ...chosen.assets] })).toBe('bcde')
  })

  it('a file that leaves the project leaves the choice, and one in its place under the same name keeps it', () => {
    const chosen = ['d', 'c', 'b'].reduce(withPressed, withNoneIn(p))
    const less = removeAssets(chosen, ['c', 'a'])
    expect(less.beatReel).toEqual({ on: ['d', 'b'], off: [] })
    const other = { ...chosen, assets: chosen.assets.map((a) => (a.id === 'd' ? photo('d', { path: '/q/other.jpg', size: 99 }) : a)) }
    expect(on(other)).toBe('dcb')
  })

  it('pace and frame are kept beside it, and what is as it comes is not written', () => {
    const fast = withReelChoice(withPressed(p, 'a'), 'pace', 'fast')
    expect(fast.beatReel).toMatchObject({ pace: 'fast', off: ['a'] })
    expect(withReelChoice(p, 'whole', undefined)).toBe(p)
    expect('beatReel' in withReelChoice(withReelChoice(p, 'whole', true), 'whole', undefined)).toBe(false)
  })

  it('an undo of something else leaves it; a file the undo brings back takes its old place', () => {
    const before = withPressed(p, 'a')
    const now = withPressed(before, 'd')
    expect(on(now)).toBe('bc')
    expect(withChoiceOf(before, now).beatReel).toBe(now.beatReel)
    expect(withChoiceOf(p, before).beatReel).toEqual(before.beatReel)
    const gone = removeAssets(before, ['c'])
    expect(on(gone)).toBe('bd')
    expect(on(withChoiceOf(before, gone))).toBe('bcd')
    // Nothing was chosen at all by then.
    expect('beatReel' in withChoiceOf(before, p)).toBe(false)
  })
})

describe('a talk (V14)', () => {
  const files = [video('a'), video('b')]
  it('starts out, by its words or by a line of it in My video', () => {
    expect(on(project(files, { transcripts: { b: words(3) } }))).toBe('a')
    expect(reelFiles(project(files, { transcripts: { b: words(3) } })).talks.map((t) => t.id)).toEqual(['b'])
    const lines = [{ said: { asset: 'b', from: 0, to: 1 } }]
    expect(on(project(files, { talk: { lines } as unknown as Project['talk'] }))).toBe('a')
  })
  it('one with no words in it starts in, and so does one that only stands on the timeline', () => {
    expect(on(project(files, { transcripts: { b: words(0) } }))).toBe('ab')
    expect(on(project(files, { clips: [clip('song', 'a1'), clip('b', 'v1')] }))).toBe('ab')
  })
  it('a press puts it in, and there it stays', () => {
    const p = withPressed(project(files, { transcripts: { b: words(3) } }), 'b')
    expect(on(p)).toBe('ab')
    expect(reelFiles(p).talks).toEqual([])
    expect(on(withAllIn(project(files, { transcripts: { a: words(1) } })))).toBe('ba')
  })
})

describe('what the videos are looked through for', () => {
  it('each file once: another file in its place is another one', () => {
    const files = [video('a'), photo('b'), video('c', 181), video('d')]
    expect(toLookThrough(files, {}, 30).map((a) => a.id)).toEqual(['a', 'd'])
    expect(toLookThrough(files, { [cutsKey(files[0])]: [] }, 30).map((a) => a.id)).toEqual(['d'])
    expect(toLookThrough([video('a', 10, { size: 11 })], { [cutsKey(files[0])]: [] }, 30)).toHaveLength(1)
  })
  it('the cuts come in ms and are used in frames of the film', () => {
    const a = video('a')
    expect(reelItems([a], { [cutsKey(a)]: [2500, 4010] }, 24)[0]).toMatchObject({ kind: 'video', frames: 300, cuts: [60, 96.24], step: 4 })
  })
  it('4K takes longer than 1080p', () => {
    expect(lookSeconds([video('a', 60)], 30)).toBeCloseTo(3, 1)
    expect(lookSeconds([video('a', 60, { width: 3840, height: 2160 })], 30)).toBeCloseTo(19.7, 1)
  })
})

describe('the words of the tile', () => {
  const files = (p: Project) => reelFiles(p)
  it('what there is, and what it uses', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => photo(`p${i}`))
    expect(reelUses(files(project([])))).toBe('no photos or videos yet — upload some')
    expect(reelUses(files(project(twelve)))).toBe('all 12 photos in Upload')
    expect(reelUses(files(project([photo('a')])))).toBe('the one photo in Upload')
    expect(reelUses(files(project([video('a')])))).toBe('the one video in Upload')
    expect(reelUses(files(project([photo('a'), video('b')])))).toBe('the photo and the video in Upload')
    const all = project([...twelve, video('a'), video('b'), video('c')])
    expect(reelUses(files(all))).toBe('all 12 photos and 3 videos in Upload')
    expect(reelUses(files(project([photo('a'), video('b'), video('c')])))).toBe('1 photo and 2 videos in Upload')
    expect(reelCount(files(all))).toBe('12 photos, 3 videos')
    expect(reelCount(files(project([])))).toBe('0 photos')
    expect(reelUses(files(withPressed(all, 'p0')))).toBe('11 photos and 3 videos, in the order of their numbers')
    expect(reelUses(files(withPressed(withPressed(all, 'p0'), 'p0')))).toBe('12 photos and 3 videos, in the order of their numbers')
    expect(reelUses(files(withPressed(withNoneIn(all), 'b')))).toBe('1 video')
    expect(reelUses(files(withNoneIn(all)))).toBe('nothing yet — every picture is taken out')
  })

  const before = (assets: MediaAsset[], pace: ReelPace = 'normal', over: Partial<Parameters<typeof linesBefore>[1]> = {}): string[] =>
    linesBefore({ on: assets }, { known: {}, fps: 30, pace, song: 48 * 30, ...over })

  it('too little footage, with the numbers', () => {
    expect(before([video('a', 9), video('b', 6)])).toEqual(['Your videos give 0:13 and the song is 0:48, so some pictures come again. Add more, or take a shorter part of the song.'])
    expect(before([video('a', 9), photo('b'), photo('c'), photo('d')])[0]).toMatch(/^Your videos give 0:08, your photos about 0:05, and the song is 0:48/)
    expect(before([video('a', 60)])).toEqual([])
    expect(before([video('a', 9)], 'normal', { song: null })).toEqual([])
    expect(before([photo('b')])).toEqual([])
  })

  it('a video too short carries the true number of the pace (V24), and one that long is not too short', () => {
    const with60 = (seconds: number, pace: ReelPace): string | undefined => before([video('a', 60), video('b', seconds)], pace)[0]
    expect(with60(1, 'calm')).toBe('1 video is too short to use: it needs at least 1.6 seconds.')
    expect(with60(0.6, 'normal')).toBe('1 video is too short to use: it needs at least 0.9 seconds.')
    expect(with60(0.3, 'fast')).toBe('1 video is too short to use: it needs at least 0.5 seconds.')
    expect([with60(1.6, 'calm'), with60(0.9, 'normal'), with60(0.5, 'fast')]).toEqual([undefined, undefined, undefined])
    expect(before([video('a', 60), video('b', 0.5), video('c', 0.5)])[0]).toBe('2 videos are too short to use: they need at least 0.9 seconds.')
  })

  it('an edited film with no shot long enough is not called too short', () => {
    const b = video('b', 20)
    const known = { [cutsKey(b)]: Array.from({ length: 19 }, (_, i) => (i + 1) * 1000) }
    expect(before([video('a', 60), b], 'calm', { known })[0]).toBe('1 video cannot be used: nowhere in it are 1.6 seconds without a cut.')
  })

  it('one over three minutes (V23), and how long the first look takes when that is long (V18)', () => {
    expect(before([video('a', 200)])).toEqual(['1 video is longer than 3 minutes, so a piece may hold a cut of its own.'])
    const big = (id: string): MediaAsset => video(id, 60, { width: 3840, height: 2160 })
    expect(before([big('a'), big('b')])).toEqual(['Looking through your 2 videos takes about 40 seconds the first time.'])
    expect(before('abcdefghi'.split('').map(big))).toEqual(['Looking through your 9 videos takes about 3 minutes the first time.'])
    expect(before([big('a')])).toEqual([])
    expect(before([big('a'), big('b')], 'normal', { known: { [cutsKey(big('a'))]: [], [cutsKey(big('b'))]: [] } })).toEqual([])
  })

  const build = (assets: MediaAsset[], pace: ReelPace, asked: Parameters<typeof madeSong>[0]) => {
    const items = reelItems(assets, {}, 30)
    const plan = planPieces(madeSong(asked), { fps: 30, frames: asked.seconds * 30, pace, speed: 1, longest: longestPiece(items, { fps: 30, pace }) })
    return { plan, filled: fillPieces(items, plan, { fps: 30, pace }), files: assets, pace, unread: 0 }
  }

  it('after the build: how many of them are in it', () => {
    const many = [...Array.from({ length: 100 }, (_, i) => photo(`p${i}`)), video('a', 20), video('b', 20), video('c', 20)]
    const built = build(many, 'normal', { seconds: 60 })
    const photos = built.filled.used.length - 3
    expect(linesAfter(built)).toEqual([`3 of 3 videos and ${photos} of 100 photos are in it. Choose Fast to fit more.`])
    expect(linesAfter(build(many, 'fast', { seconds: 60 }))[0]).toMatch(/Take a longer part of the song to fit more\.$/)
    expect(reelNotice(built, { where: ' on V2', seconds: 60, transitions: 3, bpm: 120 })).toBe(
      `Built ${built.filled.moments.length} shots on V2 over 60.0s, 3 of 3 videos and ${photos} of 100 photos used, 3 with transitions, 120 BPM`
    )
  })

  it('no steady beat is said, and no speed is named', () => {
    const built = { ...build([video('a', 60)], 'normal', { seconds: 30, sure: 0.1 }), unread: 1 }
    expect(linesAfter(built)).toEqual([
      'This song has no steady beat, so the cuts fall on its hits.',
      '1 video could not be looked through, so a piece may hold a cut of its own.'
    ])
    const said = reelNotice(built, { where: '', seconds: 30, transitions: 0, bpm: 97 })
    expect(said).toMatch(/^Built \d+ shots over 30\.0s, 1 of 1 video used\. This song has no steady beat, so the cuts fall on its hits\.$/)
  })
})
