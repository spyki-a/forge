import { describe, expect, it } from 'vitest'
import { linesAfter, linesBefore, muteUnder, reelCount, reelNotice, reelUses, underLine } from '@shared/automation/reelLines'
import { cutsKey, heardUnder, lookSeconds, reelFiles, reelItems, toLookThrough, withAllIn, withChoiceOf, withNoneIn, withPressed, withReelChoice, withRoom, withUnderMuted, type KnownCuts } from '@shared/automation/reelItems'
import { fillPieces, longestPiece } from '@shared/automation/reelMoments'
import { planPieces } from '@shared/automation/beatCuts'
import { removeAssets } from '@shared/edit/removeAssets'
import { REEL_RULE, emptyProject, type Clip, type MediaAsset, type Project, type ReelPace, type Track } from '@shared/timeline'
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
      video('f', 10, { cutout: { of: 'a' } as unknown as MediaAsset['cutout'] }), photo('g', { size: 0 }), photo('h', { library: true }), photo('i', { offline: true })
    ])
    expect(reelFiles(p)).toMatchObject({ all: [{ id: 'a' }, { id: 'b' }], missing: 2 })
    expect(on(p)).toBe('ab')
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
    expect(less.beatReel).toEqual({ on: ['d', 'b'], off: [], pressed: ['d', 'b'] })
    const other = { ...chosen, assets: chosen.assets.map((a) => (a.id === 'd' ? photo('d', { path: '/q/other.jpg', size: 99 }) : a)) }
    expect(on(other)).toBe('dcb')
  })

  it('a file that is missing for now keeps its place, whatever is pressed meanwhile', () => {
    const lost = (project: Project, id: string, offline: boolean): Project => ({ ...project, assets: project.assets.map((a) => (a.id === id ? { ...a, offline } : a)) })
    const back = (project: Project): string => on(lost(project, 'c', false))
    const chosen = ['d', 'c', 'b'].reduce(withPressed, withNoneIn(p))
    for (const kind of [p, chosen]) {
      const away = lost(kind, 'c', true)
      expect(on(away)).not.toContain('c')
      expect(back(withPressed(away, 'b'))).toBe(on(kind).replace('b', ''))
      expect(back(withPressed(withPressed(away, 'b'), 'b'))).toBe(`${on(kind).replace('b', '')}b`)
      expect(back(withAllIn(away))).toBe(kind === p ? 'abcd' : 'dcba')
    }
    // Taken out before it went, it stays out; and with all of them out, so is it.
    expect(back(withPressed(lost(withPressed(p, 'c'), 'c', true), 'a'))).toBe('bd')
    expect(back(withNoneIn(lost(p, 'c', true)))).toBe('')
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
    // One that was out before it went is out when it is back.
    const out = withPressed(before, 'c')
    expect(on(withChoiceOf(out, removeAssets(out, ['c'])))).toBe('bd')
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
  it('that another file was pressed says nothing of it: its words are heard later, and it is out', () => {
    const files = [photo('p'), video('a'), video('b')]
    const talks = { transcripts: { b: words(3) } }
    const one = withPressed(project(files), 'p')
    expect(on(one)).toBe('ab')
    expect(on({ ...one, ...talks })).toBe('a')
    expect(reelFiles({ ...one, ...talks }).talks.map((t) => t.id)).toEqual(['b'])
    // The person's own press counts, before its words were heard too, and an undo leaves it.
    const own = withPressed(withPressed(one, 'b'), 'b')
    expect(on({ ...own, ...talks })).toBe('ab')
    expect(on({ ...withAllIn(one), ...talks })).toBe('abp')
    expect(on(withChoiceOf({ ...one, ...talks }, { ...own, ...talks }))).toBe('ab')
    expect(on(withPressed({ ...own, ...talks }, 'b'))).toBe('a')
    const gone = removeAssets({ ...own, ...talks }, ['b'])
    expect(gone.beatReel).toEqual({ on: ['a'], off: ['p'], pressed: [] })
    expect(on(withChoiceOf({ ...own, ...talks }, gone))).toBe('ab')
  })
})

describe('what the videos are looked through for', () => {
  const one = (...cuts: number[]): KnownCuts[string] => ({ cuts, ends: null })
  it('each file once: another file in its place is another one', () => {
    const files = [video('a'), photo('b'), video('c', 181), video('d')]
    // A long one too: where its picture ends is asked of it.
    expect(toLookThrough(files, {}).map((a) => a.id)).toEqual(['a', 'c', 'd'])
    expect(toLookThrough(files, { [cutsKey(files[0])]: one() }).map((a) => a.id)).toEqual(['c', 'd'])
    expect(toLookThrough([video('a', 10, { size: 11 })], { [cutsKey(files[0])]: one() })).toHaveLength(1)
  })
  it('the cuts come in ms and are used in frames of the film', () => {
    const a = video('a')
    expect(reelItems([a], { [cutsKey(a)]: one(2500, 4010) }, 24)[0]).toMatchObject({ kind: 'video', frames: 300, cuts: [60, 96.24], step: 4 })
  })
  it('a video is as long as its picture, though its sound goes on: behind it an export is black', () => {
    const a = video('a', 2)
    const frames = (ends: number | null, fps = 30): number => reelItems([a], { [cutsKey(a)]: { cuts: [], ends } }, fps)[0].frames
    expect([frames(1800), frames(1799.9), frames(null), frames(2500)]).toEqual([54, 53, 60, 60])
    expect(frames(0)).toBe(0)
    expect(reelItems([a], {}, 30)[0].frames).toBe(60)
    // No piece of a reel goes behind it, at any pace.
    const files = reelItems([a, video('b', 20)], { [cutsKey(a)]: { cuts: [], ends: 1800 } }, 30)
    for (const pace of ['normal', 'fast'] as const) {
      const plan = planPieces(madeSong({ seconds: 30 }), { fps: 30, frames: 900, pace, speed: 1, longest: longestPiece(files, { fps: 30, pace }) })
      const own = fillPieces(files, plan, { fps: 30, pace }).moments.filter((m) => m.assetId === 'a')
      expect(own.length).toBeGreaterThan(0)
      for (const m of own) expect(m.inPoint + m.frames).toBeLessThan(54)
    }
  })

  it('of forty videos only those a short song has room for, spread over all of them, the first and the last among them', () => {
    const forty = Array.from({ length: 40 }, (_, i) => video(`v${i}`, i % 10 === 3 ? 0.2 : 8))
    const o = { fps: 30, pace: 'normal' as const }
    const some = withRoom(forty, {}, 20 * 30, o)
    // 20 s at 1.3 s a piece, where the song is loud all through.
    expect(some).toHaveLength(16)
    expect([some[0].id, some.at(-1)!.id]).toEqual(['v0', 'v39'])
    expect(some.some((a) => a.durationFrames < 30)).toBe(false)
    expect(withRoom(forty, {}, 120 * 30, o)).toHaveLength(36)
    expect(withRoom(forty, {}, 20 * 30, { ...o, pace: 'fast' }).length).toBeGreaterThan(some.length)
    expect(withRoom(forty, {}, null, o)).toHaveLength(40)
    // There are never more pieces than that.
    for (const pace of ['calm', 'normal', 'fast'] as const) {
      const items = reelItems(forty, {}, 30)
      const pieces = planPieces(madeSong({ seconds: 20, seed: 3 }), { ...o, pace, frames: 600, speed: 1, longest: longestPiece(items, { ...o, pace }) }).pieces.length
      expect(withRoom(forty, {}, 600, { ...o, pace }).length, pace).toBeGreaterThanOrEqual(Math.min(36, pieces))
    }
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
    expect(reelUses(files(project([video('a', 10, { offline: true })])))).toBe('nothing yet — the file is missing')
    expect(reelUses(files(project([video('a', 10, { offline: true }), photo('b', { offline: true })])))).toBe('nothing yet — 2 files are missing')
    expect(reelUses(files(project([video('a')], { transcripts: { a: words(3) } })))).toBe('nothing yet — somebody talks in your video')
    expect(reelUses(files(project([video('a')], { clips: [clip('a', 'a1')] })))).toBe('nothing yet — the one video is the song’s own')
    expect(reelUses(files(project(twelve)))).toBe('all 12 photos in Upload')
    expect(reelUses(files(project([photo('a')])))).toBe('the one photo in Upload')
    expect(reelUses(files(project([video('a')])))).toBe('the one video in Upload')
    expect(reelUses(files(project([photo('a'), video('b')])))).toBe('the photo and the video in Upload')
    expect(reelUses(files(project([video('a'), video('b')])))).toBe('both videos in Upload')
    expect(reelUses(files(project([photo('a'), photo('b')])))).toBe('both photos in Upload')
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

  it('clips of videos that are heard under the reel, and what to do', () => {
    const music = { ...clip('song', 'a1'), start: 100, duration: 300 }
    const p = (over: Partial<Clip>, more: Partial<Track> = {}, a: Partial<MediaAsset> = {}): Project =>
      project([video('a', 20, a)], { clips: [music, { ...clip('a', 'v1'), start: 0, duration: 200, ...over }], tracks: emptyProject().tracks.map((t) => (t.id === 'v1' ? { ...t, ...more } : t)) })
    const under = (...asked: Parameters<typeof p>): number => heardUnder(p(...asked)).length
    expect(under({})).toBe(1)
    expect([under({ duration: 100 }), under({ start: 400 }), under({ start: 399 })]).toEqual([0, 0, 1])
    // Only what is in the mix: by the export's own rule (audibility.ts), and not by the two mutes alone.
    const silent: Record<string, number> = {
      muted: under({ muted: true }), 'at no volume': under({ volume: 0 }), 'its track muted': under({}, { muted: true }), 'its track hidden': under({}, { hidden: true }),
      'a frozen picture': under({ hold: true }), 'a speed ramp': under({ ramp: { from: 1, to: 2 } }), 'a video without a sound': under({}, {}, { hasAudio: false })
    }
    for (const [what, count] of Object.entries(silent)) expect(count, what).toBe(0)
    expect(under({ volume: 0, keyframes: { volume: [{ frame: 0, value: 1 }] } })).toBe(1)
    const solo = p({})
    expect(heardUnder({ ...solo, tracks: solo.tracks.map((t) => (t.id === 'a1' ? { ...t, solo: true } : t)) })).toEqual([])
    // The reel's own pieces are not heard, though somebody turned one on: that was meant.
    expect(under({ generatedBy: { rule: REEL_RULE, reason: '' } })).toBe(0)
    expect(heardUnder({ ...solo, clips: solo.clips.slice(1) })).toEqual([])
    expect([underLine(1), muteUnder(1)]).toEqual(['A clip on your timeline is heard under the reel. Mute it to hear only the song.', 'Mute it'])
    expect([underLine(3), muteUnder(3)]).toEqual(['3 clips on your timeline are heard under the reel. Mute them to hear only the song.', 'Mute them'])
  })

  it('a sound that was lifted off its video is heard on its own track; the song is not, though it is a video’s', () => {
    const at = { start: 0, duration: 200 }
    const lifted = project([video('a'), video('film')], { clips: [{ ...clip('film', 'a1'), start: 0, duration: 300 }, { ...clip('film', 'v1'), id: 'its picture', ...at, audioDetached: true }, { ...clip('a', 'v1'), id: 'picture', ...at, audioDetached: true }, { ...clip('a', 'a2'), id: 'sound', ...at }, { ...clip('song', 'a2'), id: 'a voice of the person’s, or another song', ...at, start: 200 }] })
    expect(heardUnder(lifted).map((c) => c.id)).toEqual(['sound'])
    const muted = withUnderMuted(lifted)
    expect(muted.clips.filter((c) => c.muted).map((c) => c.id)).toEqual(['sound'])
    expect(heardUnder(muted)).toEqual([])
    expect(withUnderMuted(muted)).toBe(muted)
    // The song's own video, with its sound on, is heard a second time under it.
    const twice = { ...lifted, clips: lifted.clips.map((c) => (c.id === 'its picture' ? { ...c, audioDetached: false } : c)) }
    expect(heardUnder(twice).map((c) => c.id)).toEqual(['its picture', 'sound'])
  })

  it('a song that posters ended is as long as it was before them: the reel is, too (V19)', () => {
    const ended = { ...clip('song', 'a1'), duration: 300, postersEnd: { at: 10, was: 30 } }
    const late = project([video('a')], { clips: [ended, { ...clip('a', 'v1'), start: 600, duration: 60 }] })
    expect(heardUnder(late)).toHaveLength(1)
    expect(heardUnder({ ...late, clips: [{ ...ended, postersEnd: undefined }, late.clips[1]] })).toEqual([])
  })

  it('a talk whose sound was split is heard as its Vocals and its Music; the halves of the song are the song', () => {
    const half = (of: string, part: 'vocals' | 'music'): MediaAsset => ({ ...song, id: `${of} ${part}`, path: `/split/${of}-${part}.wav`, half: { of, part, fromMs: 0 } })
    const lanes = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id): Track => ({ ...emptyProject().tracks.find((t) => t.kind === 'audio')!, id }))
    const split = (of: string, [vocals, music]: [string, string], more: Partial<Clip> = {}): Clip[] => [{ ...clip(`${of} vocals`, vocals), ...more }, { ...clip(`${of} music`, music), ...more }]
    const assets = [video('talk'), video('film'), half('talk', 'vocals'), half('talk', 'music'), half('film', 'vocals'), half('film', 'music'), half('song', 'vocals'), half('song', 'music')]
    const p = project(assets, { tracks: [...emptyProject().tracks.filter((t) => t.kind === 'video'), ...lanes] })
    const talk = [{ ...clip('talk', 'v1'), audioDetached: true, duration: 300 }, ...split('talk', ['a2', 'a3'], { duration: 300 })]
    const under = { ...p, clips: [clip('song', 'a1'), ...talk] }
    expect(heardUnder(under).map((c) => c.assetId)).toEqual(['talk vocals', 'talk music'])
    const muted = withUnderMuted(under)
    expect(muted.clips.filter((c) => c.muted).map((c) => c.assetId)).toEqual(['talk vocals', 'talk music'])
    expect(heardUnder(muted)).toEqual([])
    // The song was split, a sound file or a video's own sound: its two halves are what the reel is cut to.
    for (const of of ['song', 'film']) {
      const sung = { ...p, clips: [{ ...clip(of, 'a1'), muted: true }, ...split(of, ['a4', 'a5']), ...talk] }
      expect(heardUnder(sung).map((c) => c.assetId), of).toEqual(['talk vocals', 'talk music'])
    }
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
    const known = { [cutsKey(b)]: { cuts: Array.from({ length: 19 }, (_, i) => (i + 1) * 1000), ends: null } }
    expect(before([video('a', 60), b], 'calm', { known })[0]).toBe('1 video cannot be used: nowhere in it are 1.6 seconds without a cut.')
  })

  it('one over three minutes (V23), and how long the first look takes when that is long (V18)', () => {
    expect(before([video('a', 200)])).toEqual(['1 video is longer than 3 minutes, so a piece may hold a cut of its own.'])
    const big = (id: string): MediaAsset => video(id, 60, { width: 3840, height: 2160 })
    expect(before([big('a'), big('b')])).toEqual(['Looking through your 2 videos takes about 40 seconds, once each time you open 3dit.'])
    expect(before('abcdefghi'.split('').map(big))).toEqual(['Looking through your 9 videos takes about 3 minutes, once each time you open 3dit.'])
    // Only those the song has room for are looked through, and a long one is not.
    const many = Array.from({ length: 20 }, (_, i) => big(`v${i}`))
    expect(before(many, 'calm', { song: 24 * 30 })).toEqual(['Looking through 10 of your 20 videos takes about 3 minutes, once each time you open 3dit.'])
    expect(before([big('a'), big('b'), video('long', 200, { width: 3840, height: 2160 })])[1]).toBe('Looking through 2 of your 3 videos takes about 40 seconds, once each time you open 3dit.')
    expect(before([big('a')])).toEqual([])
    expect(before([big('a'), big('b')], 'normal', { known: { [cutsKey(big('a'))]: { cuts: [], ends: null }, [cutsKey(big('b'))]: { cuts: [], ends: null } } })).toEqual([])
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

  it('one of two is, and two of three are', () => {
    const [a, b, c] = [video('a', 20), video('b', 20), video('c', 20)]
    const said = (used: string[], files: MediaAsset[]): string => linesAfter({ ...build([a], 'normal', { seconds: 30 }), files, filled: { moments: [], again: 0, used, tooShort: [] } })[0]
    expect(said(['a'], [a, b])).toMatch(/^1 of 2 videos is in it\./)
    expect(said(['a', 'b'], [a, b, c])).toMatch(/^2 of 3 videos are in it\./)
    expect(said(['a', 'p'], [a, b, photo('p')])).toMatch(/^1 of 2 videos and 1 of 1 photo are in it\./)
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
