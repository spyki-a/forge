import { describe, expect, it } from 'vitest'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { MUSIC_LEVEL } from '@shared/bestclips/music'
import { MUSIC_FADE_SECONDS } from '@shared/director/apply'
import { early } from '@shared/posters/arrange'
import { NOTHING_CHANGED, planPosters, STAYS, type PosterPlan } from '@shared/posters/build'
import { clockOf } from '@shared/posters/clock'
import { clearPosters, sweepPosters, type Laid } from '@shared/posters/lay'
import { SONG_ENDS, SONG_ENDS_LATER } from '@shared/posters/songEnd'
import { LANDS_SECONDS } from '@shared/posters/songTimes'
import { songFor, timingOf, unnamed, voicesOf, withNamed, withPicked, withSound } from '@shared/posters/sounds'
import type { PosterList } from '@shared/posters/types'
import { deserializeProject, serializeProject } from '@shared/project'
import { convertFrameRate } from '@shared/project/frameRate'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { clipEnd, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { build, clip, filled, IDS, LINES, of, part, project, rowsOf, WORDS } from './fixtures/posters/laid'

/*
 * Posters on a song and on a voice, laid on a timeline and laid again
 * (clock.ts, arrange.ts, lay.ts, songEnd.ts): each stands where the sound says,
 * no sound of the person's is moved for it, and what a hand did stays.
 */
const FPS = 30
const audio = (id: string, seconds: number, fps = FPS): MediaAsset => ({ id, path: `/sound/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: seconds * fps, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 9 })
/** 120 beats a minute from half a second on: a beat every 15 frames of 30. */
const analysis = (seconds: number, bpm = 120, first = 500): MusicAnalysis => {
  const beats = Array.from({ length: Math.floor((seconds * 1000 - first) / (60_000 / bpm)) + 1 }, (_, i) => first + (i * 60_000) / bpm)
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: seconds * 1000 }
}
const SONG_SECONDS = 60
const HEARD = analysis(SONG_SECONDS)

/** Each line said once, a word every .3 s, with a second between two lines, from `from` seconds of the file on. */
const talk = (lines: readonly string[], from = 0.6): Word[] => {
  let at = from * 1000
  return lines.flatMap((line) => {
    const words = line.split(' ').map((text): Word => ({ index: 0, text, startMs: (at += 300) - 300, endMs: at - 20, confidence: 0.9 }))
    at += 1000
    return words
  }).map((w, index) => ({ ...w, index }))
}

/** What a song or a recording brings: its file, and its clip on a track of its own. */
const withSong = (p: Project, more: Partial<Clip> = {}): Project => ({
  ...p, posters: { ...p.posters!, songs: ['song'] }, assets: [...p.assets, audio('song', SONG_SECONDS)], clips: [...p.clips, clip('song-1', 'a1', 0, SONG_SECONDS * FPS, { assetId: 'song', ...more })]
})
const SPEECH: Track = { id: 'speech', kind: 'audio', name: 'Voice', muted: false, hidden: false, locked: false, dialogue: true } as Track
const withVoice = (p: Project, more: Partial<Clip> = {}, words = talk(LINES)): Project => ({
  ...p, assets: [...p.assets, audio('take', 40)], tracks: [...p.tracks, SPEECH], clips: [...p.clips, clip('take-1', 'speech', 0, 40 * FPS, { assetId: 'take', ...more })],
  transcripts: { ...p.transcripts, take: { assetId: 'take', language: 'en', model: 'made up', durationMs: 40_000, words, segments: segmentIntoSentences(words) } }
})
/** The first so many of its lines. */
const withLines = (p: Project, n: number): Project => ({ ...p, posters: { ...p.posters!, words: LINES.slice(0, n).join('\n'), lines: p.posters!.lines.slice(0, n) } })
const by = (p: Project, timing: PosterList['timing']): Project => {
  const { timing: _, ...posters } = p.posters!
  return { ...p, posters: { ...posters, ...(timing ? { timing } : {}) } }
}
/** The lines as they are now, each with the pick it had. */
const retyped = (p: Project, words: string[], ids: string[]): Project => ({ ...p, posters: { ...p.posters!, words: words.join('\n'), lines: ids.map((id) => p.posters!.lines.find((pick) => pick.id === id) ?? { id }) } })

/** One press on Build, as the store makes it. */
const press = (p: Project, heard: MusicAnalysis | null = HEARD): Laid => build(p, { clock: clockOf(p, () => ({ of: heard, fromMs: 0 })) })
const planned = (p: Project, heard: MusicAnalysis | null = HEARD): PosterPlan => {
  const ready = { ...p, posters: { ...p.posters!, lines: filled(p) } }
  return planPosters(ready, rowsOf(ready), { clock: clockOf(ready, () => ({ of: heard, fromMs: 0 })) })
}
const pressed = (p: Project, heard: MusicAnalysis | null = HEARD): Project => {
  const got = press(p, heard)
  expect(got.done, got.note).toBe(true)
  expect(wrongIn(got.project), 'what a Build left').toEqual([])
  return got.project
}

const cutOf = (p: Project, line: string): number => {
  const ground = part(p, line, 'ground')
  return ground.start + (ground.transitionIn ? early(p.settings.fps) : 0)
}
const endOf = (p: Project, line: string): number => Math.max(...of(p, line).filter((c) => c.poster!.part !== 'ground').map(clipEnd))
const cuts = (p: Project): number[] => p.posters!.lines.map((l) => l.id).filter((id) => of(p, id).length > 0).flatMap((id) => [cutOf(p, id), endOf(p, id)])
/** The frame the big word stands whole on. */
const lands = (p: Project, line: string): number => part(p, line, 'big').start + Math.round(LANDS_SECONDS * p.settings.fps)
const posters = (p: Project): Clip[] => p.clips.filter((c) => c.poster)
const height = (p: Project, c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
const change = (p: Project, id: string, to: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...to } : c)) })

const opened = (p: unknown): Project => deserializeProject(JSON.parse(JSON.stringify(serializeProject(p as Project)))).project

/** Two clips on one track at once, but for one that slides in over the last one. */
function wrongIn(p: Project): string[] {
  const wrong: string[] = []
  for (const t of p.tracks) {
    const own = p.clips.filter((c) => c.trackId === t.id).sort((a, b) => a.start - b.start)
    own.slice(1).forEach((c, i) => clipEnd(own[i]) - c.start > (c.transitionIn?.durationFrames ?? 0) && wrong.push(`${c.id} lies on ${own[i].id}`))
  }
  for (const c of p.clips) if (c.start < 0 || c.duration < 1 || !Number.isInteger(c.start) || !Number.isInteger(c.duration)) wrong.push(`${c.id} ${c.start} for ${c.duration}`)
  return wrong
}
const onBeats = (frames: readonly number[], first = 15, step = 15): number[] => frames.filter((f) => Math.abs(((f - first + step * 1000) / step) % 1 - 0.5) < 0.5 - 1.01 / step)

describe('what sets the times', () => {
  it('a voice that is heard, else a song, else the lines; and what was chosen before any of it', () => {
    const p = project(WORDS)
    expect(timingOf(p)).toBe('length')
    expect(timingOf(withSong(p))).toBe('song')
    const both = withVoice(withSong(p))
    expect(timingOf(both)).toBe('voice')
    expect(timingOf({ ...both, tracks: both.tracks.map((t) => (t.id === 'speech' ? { ...t, muted: true } : t)) })).toBe('song')
    expect(timingOf(change(both, 'take-1', { muted: true }))).toBe('song')
    for (const timing of ['length', 'song', 'voice'] as const) expect(timingOf(by(both, timing))).toBe(timing)
  })

  it('somebody speaking is never the song, and the tick of a graphic is no voice', () => {
    const p = withVoice(project(WORDS))
    expect(songFor(p)).toBeUndefined()
    expect(songFor(withSong(p))?.id).toBe('song-1')
    expect(voicesOf(p).map((c) => c.id)).toEqual(['take-1'])
    expect(voicesOf(change(p, 'take-1', { forGraphic: 'chart' }))).toEqual([])
  })

  it('by length for want of a beat or of the words, a song and a voice in pieces stay where they are; chosen, they move as they always did', () => {
    const p = withVoice(withSong(project(WORDS), { start: 200 }), { start: 150, duration: 300 })
    const pieces = { ...p, transcripts: {}, clips: [...p.clips, clip('take-2', 'speech', 500, 400, { assetId: 'take', inPoint: 400 })] }
    const longer = (q: Project): Project => retyped(pressed(q), ['The light was perfect that whole long afternoon by the river', ...LINES.slice(1)], IDS)
    const heard = (q: Project): number[] => ['song-1', 'take-1', 'take-2'].map((id) => q.clips.find((c) => c.id === id)!.start)
    for (const timing of ['voice', 'song'] as const) expect(heard(pressed(longer(by(pieces, timing)), null)), timing).toEqual([200, 150, 500])
    expect(heard(pressed(longer(by(pieces, 'length'))))).not.toEqual([200, 150, 500])
  })

  it('without a beat, or without one line heard, the posters go by length', () => {
    const p = project(WORDS)
    const length = posters(press(p).project).map((c) => [c.start, c.duration])
    expect(posters(press(withSong(p), null).project).map((c) => [c.start, c.duration])).toEqual(length)
    const deaf = withVoice(p, {}, talk(['Somebody talks of other matters']))
    expect(planned(deaf).heard).toEqual(IDS.map(() => false))
    expect(posters(press(deaf).project).map((c) => [c.start, c.duration])).toEqual(length)
  })
})

describe('on a song', () => {
  it('every poster ends on a beat and its big word lands on one, from where posters begin', () => {
    const p = pressed(withSong(project(WORDS)))
    expect(cuts(p)[0]).toBe(0)
    expect(onBeats(cuts(p).slice(1))).toEqual([])
    expect(onBeats(IDS.map((id) => lands(p, id)))).toEqual([])
    // After the person's own video, where they begin by length too.
    const after = press(withSong(project(WORDS, { clips: [clip('film-1', 'v1', 0, 200)] })))
    expect(cuts(after.project)[0]).toBe(200)
    expect(onBeats(cuts(after.project).slice(1))).toEqual([])
    expect(after.note).toMatch(/^6 posters placed after your video, as ordinary clips\./)
  })

  it('a second press finds nothing to do, and Build says what the first one would do to posters that stood by length', () => {
    const length = pressed(project(WORDS))
    const song = withSong(length)
    expect(planned(song)).toMatchObject({ rows: IDS.map(() => 'time'), notes: ['Build again to put them on the song.', STAYS], problem: null })
    const on = pressed(song)
    expect(onBeats([...cuts(on).slice(1), ...IDS.map((id) => lands(on, id))])).toEqual([])
    expect(planned(on)).toMatchObject({ rows: IDS.map(() => 'keep'), problem: NOTHING_CHANGED })
    // Chosen or found by itself is the same.
    expect(planned(by(on, 'song')).problem).toBe(NOTHING_CHANGED)
    expect(planned(by(on, 'length')).notes[0]).toBe('Build again to give each its own length.')
    expect(planned(withVoice(on)).notes[0]).toBe('Build again to put them on your voice.')
  })

  it('from length to the song, to the voice and back every poster is what it was, with all a hand did to it', () => {
    const start = pressed(withVoice(withSong(by(project(WORDS), 'length'))))
    // A colour, a word moved to come sooner, one that ends sooner, a shape that is gone.
    const [big, tail, ground] = [part(start, 'l1', 'big'), part(start, 'l3', 'tail'), part(start, 'l2', 'ground')]
    let mine = change(start, big.id, { start: big.start - 6, duration: big.duration + 6 })
    mine = change(mine, tail.id, { duration: tail.duration - 10 })
    mine = change(mine, ground.id, { solid: { ...ground.solid!, color: '#123456' } })
    const lead = part(mine, 'l4', 'lead').id
    mine = { ...mine, clips: mine.clips.filter((c) => c.id !== lead) }

    const song = pressed(by(mine, 'song'))
    const voice = pressed(by(song, 'voice'))
    const back = pressed(by(voice, 'length'))
    for (const p of [song, voice, back]) {
      expect(posters(p).map((c) => c.id)).toEqual(posters(mine).map((c) => c.id))
      expect(part(p, 'l2', 'ground').solid!.color).toBe('#123456')
      // As far after its poster's beginning as the hand had put it.
      expect(part(p, 'l1', 'big').start - cutOf(p, 'l1')).toBe(big.start - 6 - cutOf(start, 'l1'))
      expect(clipEnd(part(p, 'l3', 'tail'))).toBeLessThan(endOf(p, 'l3'))
    }
    expect(cuts(song)).not.toEqual(cuts(mine))
    expect(cuts(voice)).not.toEqual(cuts(song))
    const { fps } = back.settings
    const times = (p: Project): unknown[] => posters(p).map((c) => [c.poster!.line, c.poster!.part, c.start, c.duration, c.transitionIn, Math.round((c.poster!.later ?? 0) * fps)])
    expect(times(back)).toEqual(times(mine))
    expect(back.posters!.lines.some((l) => l.at)).toBe(false)
  })

  it('a cut that was moved by hand stays, though everything round it is made again; another song puts it on a beat', () => {
    const on = pressed(withSong(project(WORDS)))
    // The third poster ends 5 frames sooner, and all after it closes up.
    const end = endOf(on, 'l2')
    const mine = { ...on, clips: on.clips.map((c) => (!c.poster ? c : c.poster.line === 'l2' ? { ...c, duration: c.duration - 5 } : c.start >= end - 1 ? { ...c, start: c.start - 5 } : c)) }
    expect(planned(mine).rows).toEqual(['keep', 'keep', 'keep', 'time', 'keep', 'keep'].map((r, i) => (i > 3 ? expect.any(String) : r)))
    const again = pressed(mine)
    expect(endOf(again, 'l2')).toBe(end - 5)
    expect(onBeats(cuts(again).slice(6).filter((_, i) => i > 0))).toEqual([])
    expect(planned(again).problem).toBe(NOTHING_CHANGED)
    // Moved with what stands before it, it keeps the length it was given.
    const longer = retyped(again, ['The light was perfect that whole long afternoon by the river', ...LINES.slice(1)], IDS)
    const shifted = pressed(longer)
    expect(cutOf(shifted, 'l2')).toBeGreaterThan(cutOf(again, 'l2'))
    expect(endOf(shifted, 'l2') - cutOf(shifted, 'l2')).toBe(endOf(again, 'l2') - cutOf(again, 'l2'))
    expect(planned(shifted).problem).toBe(NOTHING_CHANGED)
    // Moved again, saved and opened, it has it still.
    const third = pressed(opened(retyped(shifted, LINES, IDS)))
    expect([cutOf(third, 'l2'), endOf(third, 'l2'), planned(third).problem]).toEqual([cutOf(again, 'l2'), endOf(again, 'l2'), NOTHING_CHANGED])
    const other = analysis(SONG_SECONDS, 100, 200)
    const moved = pressed(again, other)
    expect(onBeats(cuts(moved).slice(1), 6, 18)).toEqual([])
  })

  it('a song that was moved, or sped up, moves the cuts and is not moved itself', () => {
    const on = pressed(withSong(project(WORDS)))
    const later = change(on, 'song-1', { start: 7 })
    const again = pressed(later)
    expect(onBeats(cuts(again).slice(1), 22)).toEqual([])
    expect(again.clips.find((c) => c.id === 'song-1')!.start).toBe(7)
    const fast = pressed(change(on, 'song-1', { speed: 1.25 }))
    expect(onBeats(cuts(fast).slice(1), 12, 12)).toEqual([])
  })

  it('a time that was set by hand goes to the nearest beat', () => {
    const p = withSong(project(WORDS))
    const set = pressed({ ...p, posters: { ...p.posters!, lines: p.posters!.lines.map((l) => (l.id === 'l1' ? { ...l, seconds: 4.2, own: ['seconds'] } : l)) } })
    expect(Math.abs(endOf(set, 'l1') - cutOf(set, 'l1') - 126)).toBeLessThanOrEqual(8)
    expect(onBeats(cuts(set).slice(1))).toEqual([])
    const more = pressed({ ...set, posters: { ...set.posters!, lines: set.posters!.lines.map((l) => (l.id === 'l1' ? { ...l, seconds: 6 } : l)) } })
    expect(endOf(more, 'l1') - cutOf(more, 'l1')).toBeGreaterThan(170)
    expect(onBeats(cuts(more).slice(1))).toEqual([])
  })

  it('a line that is put in, taken out, moved or said otherwise leaves every cut on a beat, and what stands on one already is not touched', () => {
    const on = pressed(withSong(project(WORDS)))
    const more = pressed(retyped(on, [...LINES.slice(0, 3), 'Nobody slept that night', ...LINES.slice(3)], ['l0', 'l1', 'l2', 'new', 'l3', 'l4', 'l5']))
    expect(onBeats(cuts(more).slice(1))).toEqual([])
    for (const id of ['l0', 'l1']) for (const c of of(on, id)) expect(more.clips).toContain(c)
    const less = pressed(retyped(on, LINES.filter((_, i) => i !== 1), IDS.filter((_, i) => i !== 1)))
    expect(onBeats(cuts(less).slice(1))).toEqual([])
    expect(cutOf(less, 'l2')).toBe(cutOf(on, 'l1'))
    const order = [2, 0, 1, 3, 4, 5]
    const turned = pressed(retyped(on, order.map((i) => LINES[i]), order.map((i) => `l${i}`)))
    expect(onBeats(cuts(turned).slice(1))).toEqual([])
    expect(cuts(turned)[0]).toBe(0)
    expect(cutOf(turned, 'l0')).toBe(endOf(turned, 'l2'))
  })

  it('a poster that was deleted by hand stays away and leaves its hole', () => {
    const on = pressed(withSong(project(WORDS)))
    const less = { ...on, clips: on.clips.filter((c) => c.poster?.line !== 'l2') }
    expect(planned(less)).toMatchObject({ rows: ['keep', 'keep', 'away', 'keep', 'keep', 'keep'], problem: NOTHING_CHANGED })
    const then = pressed(retyped(less, ['Look at this', ...LINES.slice(1)], IDS))
    expect(of(then, 'l2')).toEqual([])
    expect(onBeats(cuts(then).slice(1))).toEqual([])
    expect(cutOf(then, 'l3') - endOf(then, 'l1')).toBe(cutOf(on, 'l3') - endOf(on, 'l1'))
  })

  it('with its last line gone and the others deleted by hand nothing is left, and the song is whole', () => {
    const on = pressed(withSong(project(LINES.slice(0, 2).join('\n'))))
    const less = retyped({ ...on, clips: on.clips.filter((c) => c.poster?.line !== 'l1') }, [LINES[1]], ['l1'])
    const none = pressed(less)
    expect(posters(none)).toEqual([])
    expect(none.clips[0].duration).toBe(SONG_SECONDS * FPS)
  })

  it('at another frame rate, and after it was saved and opened, there is nothing to do', () => {
    const on = pressed(withSong(project(WORDS)))
    expect(planned(opened(on)).problem).toBe(NOTHING_CHANGED)
    for (const fps of [24, 25, 50, 60] as const) expect(planned(convertFrameRate(on, fps)).problem, `${fps}`).toBe(NOTHING_CHANGED)
  })
})

describe('what a project file says of it', () => {
  const p = pressed(withSong(project(WORDS)))

  it('is read as it was written, and a place that is none is gone', () => {
    const at = (value: unknown): unknown => opened({ ...p, posters: { ...p.posters!, lines: p.posters!.lines.map((l) => ({ ...l, at: value })) } }).posters!.lines[0].at
    expect(at(p.posters!.lines[0].at)).toEqual(p.posters!.lines[0].at)
    expect(p.posters!.lines[0].at).toEqual({ by: 'song', from: 0, to: expect.any(Number) })
    for (const wrong of [null, 'song', {}, { by: 'moon', from: 0, to: 2 }, { by: 'song', from: -1, to: 2 }, { by: 'song', from: 2, to: 2 }, { by: 'voice', from: 0, to: 1e12 }, { by: 'song', from: '0', to: 2 }]) expect(at(wrong), JSON.stringify(wrong)).toBeUndefined()
  })

  it('and so is the moment a part came after its poster, and the length a song was given', () => {
    const later = (value: unknown): unknown => opened({ ...p, clips: p.clips.map((c) => (c.poster ? { ...c, poster: { ...c.poster, later: value } } : c)) }).clips.find((c) => c.poster)!.poster!.later
    expect([0.4, -1, 'x', null, 1e12].map(later)).toEqual([0.4, undefined, undefined, undefined, undefined])
    const was = p.clips.find((c) => c.id === 'song-1')!
    const kept = (value: unknown): Clip['postersEnd'] => opened(change(p, 'song-1', { postersEnd: value as Clip['postersEnd'] })).clips.find((c) => c.id === 'song-1')!.postersEnd
    expect(was.postersEnd).toEqual({ at: expect.any(Number), was: SONG_SECONDS })
    expect(kept(was.postersEnd)).toEqual(was.postersEnd)
    expect(kept({ at: 'x', was: -4, fade: 'long' })).toEqual({ at: 0, was: 0 })
    // What waits in it is a clip, with a name a file may have, and holds nothing itself.
    const piece = { ...clip('song-2', 'a1', 0, 90, { assetId: 'song' }) }
    expect(kept({ ...was.postersEnd, rest: [piece, { ...piece, id: '../x' }, 'x', { ...piece, id: 'song-3', postersEnd: { at: 1, was: 2, rest: [piece] } }] })!.rest).toEqual([piece, { ...piece, id: 'song-3' }])
  })
})

describe('the end of the song', () => {
  const song = (p: Project): Clip => p.clips.find((c) => c.id === 'song-1')!
  const lastEnd = (p: Project): number => endOf(p, p.posters!.lines[p.posters!.lines.length - 1].id)

  it('is with the last poster, faded, by length too, and Clear gives it back', () => {
    const p = withSong(project(WORDS))
    const got = press(p)
    expect(got.note).toBe(`6 posters placed, as ordinary clips. ${SONG_ENDS}`)
    expect(clipEnd(song(got.project))).toBe(lastEnd(got.project))
    expect(song(got.project).fadeOut).toBe(Math.round(MUSIC_FADE_SECONDS * FPS))
    expect(song(clearPosters(got.project))).toEqual(song(p))
    expect(clearPosters(got.project).posters!.lines.some((l) => l.at || l.built)).toBe(false)
    const length = pressed(by(got.project, 'length'))
    expect([clipEnd(song(length)), song(length).fadeOut]).toEqual([lastEnd(length), song(got.project).fadeOut])
    expect(song(clearPosters(length))).toEqual(song(p))
    // The beats past that end are the song's still: a poster more is on them, and the song goes on with it.
    const wish = retyped(got.project, [...LINES, 'Come and see us'], [...IDS, 'new'])
    expect(planned(wish).short).toBeUndefined()
    const more = pressed(wish)
    expect(onBeats(cuts(more).slice(1))).toEqual([])
    expect(clipEnd(song(more))).toBe(lastEnd(more))
    expect(song(clearPosters(more))).toEqual(song(p))
  })

  it('is the very same clip when nothing about it is another, and is found again when the song was moved', () => {
    const on = pressed(withSong(project(WORDS)))
    const again = pressed({ ...on, posters: { ...on.posters!, words: on.posters!.words.replace('perfect', 'lovely') } })
    expect(song(again)).toBe(song(on))
    const moved = change(on, 'song-1', { start: 30 })
    expect(clearPosters(moved).clips.find((c) => c.id === 'song-1')).toMatchObject({ start: 30, duration: SONG_SECONDS * FPS })
  })

  it('that a hand has set is left alone, and so is one with something after the posters', () => {
    const p = withSong(project(WORDS))
    for (const mine of [change(p, 'song-1', { fadeOut: 60 }), change(p, 'song-1', { duration: 1500 })]) expect(song(pressed(mine))).toBe(song(mine))
    // Cut shorter by hand after the posters ended it.
    const on = pressed(p)
    const shorter = change(on, 'song-1', { duration: song(on).duration - 40 })
    const { postersEnd: _, ...left } = song(shorter)
    expect(song(clearPosters(shorter))).toEqual(left)
    // A picture after them, and then not any more.
    const after = pressed(retyped({ ...on, clips: [...on.clips, clip('film-9', 'v1', lastEnd(on) + 10, 90)] }, ['Look at this', ...LINES.slice(1)], IDS))
    expect(song(after)).toEqual(song(p))
    // One that lies under them all ends sooner than they do.
    expect(song(pressed(withSong(project(WORDS, { clips: [clip('film-1', 'v1', 0, 40)] })))).duration).toBeLessThan(SONG_SECONDS * FPS)
  })

  it('is with them though the sound of a prop rings on, and not where a sound of the person’s begins there', () => {
    const on = pressed(withSong(project(WORDS)))
    const more = retyped(on, ['Look at this', ...LINES.slice(1)], IDS)
    const lane = { ...SPEECH, id: 'a8', dialogue: undefined } as unknown as Track
    const rings = (forGraphic?: string): Project => ({ ...more, tracks: [...more.tracks, lane], assets: [...more.assets, audio('bell', 3)], clips: [...more.clips, clip('bell-1', 'a8', lastEnd(on) + 20, 60, { assetId: 'bell', ...(forGraphic ? { forGraphic } : {}) })] })
    const bell = pressed(rings(part(on, 'l5', 'ground').id))
    expect(clipEnd(song(bell))).toBe(lastEnd(bell))
    expect(song(pressed(rings())).duration).toBe(SONG_SECONDS * FPS)
  })

  it('that begins after the last poster, or a moment before its end, is for what comes there', () => {
    const p = withSong(project(WORDS))
    const end = lastEnd(pressed(p))
    for (const start of [end - 10, end + 200]) {
      const later = pressed(change(p, 'song-1', { start }))
      expect(song(later)).toMatchObject({ start, duration: SONG_SECONDS * FPS })
      expect(song(later).postersEnd).toBeUndefined()
    }
  })

  it('all the parts of a split song end together', () => {
    const p = withSong(project(WORDS))
    const halves: Project = {
      ...p, assets: [...p.assets, ...(['vocals', 'music'] as const).map((one) => ({ ...audio(one, SONG_SECONDS), half: { of: 'song', part: one, fromMs: 0 } }) as unknown as MediaAsset)],
      tracks: [...p.tracks, ...['va', 'ma'].map((id) => ({ ...SPEECH, id, dialogue: undefined }) as unknown as Track)],
      clips: [...p.clips.map((c) => (c.id === 'song-1' ? { ...c, muted: true } : c)), clip('song-v', 'va', 0, SONG_SECONDS * FPS, { assetId: 'vocals' }), clip('song-m', 'ma', 0, SONG_SECONDS * FPS, { assetId: 'music' })]
    }
    const on = pressed(halves)
    expect(['song-1', 'song-v', 'song-m'].map((id) => clipEnd(on.clips.find((c) => c.id === id)!))).toEqual([lastEnd(on), lastEnd(on), lastEnd(on)])
  })

  it('before the last posters is said where it has no room to be played again, and they go on at the same beat', () => {
    const base = withSong(project(WORDS), { duration: 240 })
    const p = { ...base, clips: [...base.clips, clip('jingle', 'a1', 240, 30, { assetId: 'bell' })], assets: [...base.assets, audio('bell', 3)] }
    const plan = planned(p, analysis(8))
    expect(plan.notes).toEqual([`The song ends before the last ${plan.short} posters.`])
    expect(plan.short).toBeGreaterThan(1)
    const on = pressed(p, analysis(8))
    expect(cuts(on).filter((f, i) => i % 2 === 1 && f > 255)).toHaveLength(plan.short!)
    expect(onBeats(cuts(on).slice(1))).toEqual([])
    expect(song(on)).toBe(song(p))
  })
})

describe('a song that a hand has changed after its end was set', () => {
  const song = (p: Project): Clip => p.clips.find((c) => c.id === 'song-1')!
  const lastEnd = (p: Project): number => Math.max(...posters(p).map(clipEnd))
  const p = withSong(project(WORDS))
  const on = pressed(p)
  const WHOLE = SONG_SECONDS * FPS

  it('has its end back when its head was trimmed, its speed is another or it was cut in two', () => {
    const { start, duration } = song(on)
    const trimmed = change(on, 'song-1', { start: 60, inPoint: 60, duration: duration - 60 })
    expect(song(clearPosters(trimmed))).toEqual({ ...song(p), start: 60, inPoint: 60, duration: WHOLE - 60 })
    const fast = change(on, 'song-1', { speed: 1.25, duration: Math.round(duration / 1.25) })
    expect(song(clearPosters(fast))).toEqual({ ...song(p), speed: 1.25, duration: WHOLE / 1.25 })
    const cut: Project = { ...on, clips: on.clips.flatMap((c) => (c.id === 'song-1' ? [{ ...c, duration: 200, fadeOut: undefined }, { ...c, id: 'song-2', start: start + 200, inPoint: 200, duration: duration - 200 }] : [c])) }
    const back = clearPosters(cut).clips
    expect(back.map(({ id, duration: long }) => [id, long])).toEqual([['song-1', 200], ['song-2', WHOLE - 200]])
    expect(back.some((c) => c.postersEnd)).toBe(false)
    for (const again of [trimmed, fast, cut].map((q) => pressed(retyped(q, ['Look at this', ...LINES.slice(1)], IDS)))) expect(Math.max(...again.clips.filter((c) => c.assetId === 'song').map(clipEnd))).toBe(lastEnd(again))
  })

  it('goes on as far as there is room when something was put behind it, and all the way at a Build when that is gone', () => {
    const jingle = clip('jingle', 'a1', clipEnd(song(on)) + 90, 120, { assetId: 'song' })
    const back = clearPosters({ ...on, clips: [...on.clips, jingle] })
    expect(clipEnd(song(back))).toBe(jingle.start)
    const again = pressed({ ...back, clips: back.clips.filter((c) => c.id !== 'jingle') })
    expect(clipEnd(song(again))).toBe(lastEnd(again))
    expect(song(clearPosters(again))).toEqual(song(p))
  })

  it('keeps the fade a hand gave its end, or none, and only the end moves', () => {
    for (const fadeOut of [90, undefined]) {
      const mine = change(on, 'song-1', { fadeOut })
      const again = pressed(retyped(mine, [...LINES, 'Come and see us'], [...IDS, 'new']))
      expect([clipEnd(song(again)), song(again).fadeOut]).toEqual([lastEnd(again), fadeOut])
      expect(song(clearPosters(again)).duration).toBe(WHOLE)
    }
  })

  it('on a locked track is left as it is, and nothing is said of it', () => {
    const locked = { ...p, tracks: p.tracks.map((t) => (t.id === 'a1' ? { ...t, locked: true } : t)) }
    const got = press(locked)
    expect(song(got.project)).toBe(song(locked))
    expect(got.note).not.toContain('song')
  })

  it('in pieces has the beats of each where it stands, ends with the last poster, and is whole again after Clear', () => {
    // A verse was taken out: the second piece is 187 frames on, so its beats are not where the first one's go on.
    const pieces = [clip('song-1', 'a1', 0, 200, { assetId: 'song' }), clip('song-2', 'a1', 200, 300, { assetId: 'song', inPoint: 387 }), clip('song-3', 'a1', 500, 900, { assetId: 'song', inPoint: 900 })]
    const cut: Project = { ...p, clips: pieces }
    const got = pressed(cut)
    const at = (frame: number): boolean => pieces.some((c) => frame >= c.start - 1 && frame <= clipEnd(c) && Math.min((frame - c.start + c.inPoint) % 15, 15 - ((frame - c.start + c.inPoint) % 15)) <= 1)
    expect(cuts(got).slice(1).filter((frame) => !at(frame))).toEqual([])
    expect(lastEnd(got)).toBeGreaterThan(500)
    const short = pressed(withLines(cut, 3))
    expect([lastEnd(short) > 215, lastEnd(short) < 480]).toEqual([true, true])
    expect(short.clips.filter((c) => c.assetId === 'song').map((c) => c.id)).toEqual(['song-1', 'song-2'])
    expect(Math.max(...short.clips.map(clipEnd))).toBe(lastEnd(short))
    const back = (q: Project): Clip[] => clearPosters(q).clips.filter((c) => c.assetId === 'song').sort((a, b) => a.start - b.start)
    expect(back(short)).toEqual(pieces)
    // The first part of them all moved on, saved, opened and at another rate: they come back behind it.
    expect(back(opened(short))).toEqual(pieces)
    const at60 = back(convertFrameRate(short, 60))
    expect(at60.map(({ start, duration }) => [start, duration])).toEqual(pieces.map(({ start, duration }) => [start * 2, duration * 2]))
    // All the lines typed again: the piece that waited is heard again, and ends with them.
    const again = pressed({ ...short, posters: { ...short.posters!, words: WORDS, lines: IDS.map((id) => short.posters!.lines.find((l) => l.id === id) ?? { id }) } })
    expect(again.clips.filter((c) => c.assetId === 'song').map((c) => c.id).sort()).toEqual(['song-1', 'song-2', 'song-3'])
    expect(cuts(again).slice(1).filter((frame) => !at(frame))).toEqual([])
    expect(back(again)).toEqual(pieces)
  })

  it('loses no piece that waits: not one that was cut after its end was set, nor those behind an end that a hand gave it', () => {
    const ids = (q: Project): string[] => q.clips.flatMap((c) => (c.assetId === 'song' ? [c, ...(c.postersEnd?.rest ?? [])] : [])).map((c) => c.id).sort()
    const { start, duration } = song(on)
    // Cut with S after a Build: both halves have the mark, and only the second has that end.
    const cut: Project = { ...on, clips: on.clips.flatMap((c) => (c.id === 'song-1' ? [{ ...c, duration: duration - 30, fadeOut: undefined }, { ...c, id: 'song-2', start: start + duration - 30, inPoint: duration - 30, duration: 20 }, { ...c, id: 'song-3', start: clipEnd(c) - 10, inPoint: duration - 10, duration: 10 }] : [c])) }
    const short = pressed(withLines(cut, 3))
    expect(ids(short)).toEqual(['song-1', 'song-2', 'song-3'])
    expect(opened(short).clips).toEqual(short.clips)
    expect(clearPosters(short).clips.map(({ id, duration: long }) => [id, long])).toEqual([['song-1', duration - 30], ['song-2', 20], ['song-3', WHOLE - duration + 10]])
    // Two pieces wait, its end is pulled in, and another song is put behind it.
    const pieces = [clip('song-1', 'a1', 0, 500, { assetId: 'song' }), clip('song-2', 'a1', 500, 900, { assetId: 'song', inPoint: 900 })]
    const mine = change(pressed(withLines({ ...p, clips: pieces }, 3)), 'song-1', { duration: 150, fadeOut: undefined })
    expect([mine.clips.some((c) => c.id === 'song-2'), ids(mine)]).toEqual([false, ['song-1', 'song-2']])
    const again = press(withLines({ ...mine, clips: [...mine.clips, clip('song-9', 'a1', 150, 1000, { assetId: 'song', inPoint: 800 })] }, 1)).project
    expect(ids(again)).toEqual(['song-1', 'song-2', 'song-9'])
  })

  it('that had no room to come back in has its whole length once there is some, though it was ended again meanwhile', () => {
    const tick = clip('tick', 'a1', clipEnd(song(on)) + 60, 10, { assetId: 'song', forGraphic: 'chart' })
    const shorter = pressed(withLines({ ...on, clips: [...on.clips, tick] }, 4))
    expect(clipEnd(song(shorter))).toBe(lastEnd(shorter))
    expect(song(clearPosters({ ...shorter, clips: shorter.clips.filter((c) => c.id !== 'tick') }))).toEqual(song(p))
  })

  it('that ends at another place than it is to is something to do, and Build says what', () => {
    expect(planned(on)).toMatchObject({ problem: NOTHING_CHANGED, notes: [] })
    const logo = { ...on, clips: [...on.clips, clip('film-9', 'v1', lastEnd(on), 90)] }
    expect(planned(logo)).toMatchObject({ problem: null, notes: ['The song will go on after the last poster.'] })
    const after = pressed(logo)
    expect(song(after)).toEqual(song(p))
    expect(planned(after).problem).toBe(NOTHING_CHANGED)
    const whole = { ...on, clips: on.clips.map((c) => (c.id === 'song-1' ? song(p) : c)) }
    expect(planned(whole)).toMatchObject({ problem: null, notes: ['The song will end with the last poster.'] })
    expect(clipEnd(song(pressed(whole)))).toBe(lastEnd(on))
  })

  it('has it back in the edit that takes the last poster away, and in no other', () => {
    const without = (q: Project, line: (id: string) => boolean): Project => sweepPosters(q, { ...q, clips: q.clips.filter((c) => !c.poster || !line(c.poster.line)) })
    expect(song(without(on, (id) => id !== 'l5'))).toBe(song(on))
    expect(song(without(on, () => true))).toEqual(song(p))
  })
})

describe('a sound that nobody has said the name of', () => {
  const lay = (p: Project): Project => ({ ...withSong(p), posters: p.posters })
  const read = (p: Project, id: string): Project => ({ ...p, transcripts: { ...p.transcripts, [id]: { assetId: id, language: 'en', model: 'made up', durationMs: 60_000, words: talk(LINES), segments: [] } } })
  const p = lay(project(WORDS))
  const sound = (q: Project): Clip[] => q.clips.filter((c) => c.assetId === 'song')

  it('gives its beats, is asked about, and no Build ends it before somebody has said that it is a song', () => {
    expect([timingOf(p), unnamed(p)]).toEqual(['song', 'song'])
    const got = press(p)
    expect(sound(got.project)[0]).toBe(sound(p)[0])
    expect(got.note).not.toContain('song')
    expect(onBeats(cuts(got.project).slice(1))).toEqual([])
    const named = withNamed(got.project, 'song', 'song')!
    expect(unnamed(named)).toBeNull()
    expect(planned(named)).toMatchObject({ problem: null, notes: ['The song will end with the last poster.'] })
    expect(clipEnd(sound(pressed(named))[0])).toBe(Math.max(...posters(got.project).map(clipEnd)))
  })

  it('whose words were read is no song by itself, and with a song beside it that one is ended and it is not', () => {
    const spoken = read(p, 'song')
    expect([timingOf(spoken), songFor(spoken), unnamed(by(spoken, 'voice'))]).toEqual(['length', undefined, 'song'])
    const second = { ...SPEECH, id: 'a9', dialogue: undefined } as unknown as Track
    const both: Project = { ...spoken, tracks: [...spoken.tracks, second], assets: [...spoken.assets, audio('tune', 50)], clips: [...spoken.clips, clip('tune-1', 'a9', 0, 50 * FPS, { assetId: 'tune' })], posters: { ...spoken.posters!, songs: ['tune'] } }
    expect(songFor(both)!.id).toBe('tune-1')
    const got = pressed(both)
    expect(sound(got)[0]).toBe(sound(both)[0])
    // It is heard to its last word, and the song with it.
    const lastWord = Math.round((talk(LINES).at(-1)!.endMs / 1000) * FPS)
    expect(clipEnd(got.clips.find((c) => c.id === 'tune-1')!)).toBe(Math.max(...posters(got).map(clipEnd), lastWord + FPS))
  })

  it('is the voice where it lies when it is said to be one, and what lies on its track stays a song', () => {
    const voice = withNamed(p, 'song', 'voice')!
    expect(sound(voice)).toEqual(sound(p))
    expect([voicesOf(voice).map((c) => c.id), timingOf(voice), songFor(voice)]).toEqual([['song-1'], 'voice', undefined])
    const two: Project = { ...p, assets: [...p.assets, audio('tune', 50)], clips: [...p.clips, clip('tune-1', 'a1', SONG_SECONDS * FPS, 900, { assetId: 'tune' })] }
    const apart = withNamed(two, 'song', 'voice')!
    expect(voicesOf(apart)).toEqual([{ ...sound(p)[0], trackId: expect.any(String) }])
    expect(songFor(apart)).toBe(two.clips[1])
    expect(withNamed(apart, 'song', 'song')!.tracks.filter((t) => t.dialogue)).toEqual([])
    // As a project that nobody has named one in, and said again it is the same one.
    expect(withNamed(withNamed(p, 'song', 'song')!, 'song', 'voice')!.posters).toEqual(p.posters)
    expect(withNamed(voice, 'song', 'voice')).toBe(voice)
  })

  it('a song is background to a voice, whichever comes first: its track steps back, and at full volume it comes down', () => {
    const voiced = withVoice(project(WORDS))
    const tune = audio('tune', 50)
    const under = (q: Project): unknown[] => {
      const c = q.clips.find((one) => one.assetId === 'tune')!
      return [c.volume, q.tracks.find((t) => t.id === c.trackId)!.duck]
    }
    const after = withSound({ ...voiced, assets: [...voiced.assets, tune] }, tune, 'song', 0)!
    expect(under(after)).toEqual([MUSIC_LEVEL, true])
    // The voice is as it was, and with nobody speaking the song is too.
    expect(voicesOf(after)).toEqual(voicesOf(voiced))
    const alone = withSound({ ...p, assets: [...p.assets, tune, audio('mine', 40)] }, tune, 'song', 0)!
    expect(under(alone)).toEqual([1, true])
    expect(under(withSound(alone, audio('mine', 40), 'voice', 0)!)).toEqual([MUSIC_LEVEL, true])
    // A level that a hand has set stays, drawn or not.
    for (const hand of [{ volume: 0.8 }, { keyframes: { volume: [{ frame: 0, value: 1, easing: 'linear' as const }] } }]) {
      const set = { ...alone, clips: alone.clips.map((c) => (c.assetId === 'tune' ? { ...c, ...hand } : c)) }
      expect(under(withSound(set, audio('mine', 40), 'voice', 0)!)[0]).toBe('volume' in hand ? 0.8 : 1)
    }
    // Something else on its track does not step back with it.
    const shared: Project = { ...p, assets: [...p.assets, audio('bell', 2)], clips: [...p.clips, clip('bell-1', 'a1', SONG_SECONDS * FPS, 60, { assetId: 'bell' })] }
    expect(withNamed(shared, 'song', 'song')!.tracks).toEqual(shared.tracks)
    // Called a voice after all, it steps back for nobody.
    expect(withNamed(withNamed(p, 'song', 'song')!, 'song', 'voice')!.tracks.some((t) => t.duck)).toBe(false)
  })

  it('that is picked for the voice is not laid a second time, and a video’s own sound is lifted off it', () => {
    const file = p.assets.find((a) => a.id === 'song')!
    expect(sound(withPicked(p, file, 'voice', 0, 0)!)).toHaveLength(1)
    const film = project(WORDS, { clips: [clip('film-1', 'v1', 30, 400)] })
    const spoken = { ...film, assets: film.assets.map((a) => (a.id === 'film' ? { ...a, hasAudio: true } : a)) }
    const lifted = withPicked(spoken, spoken.assets.find((a) => a.id === 'film')!, 'voice', 0, 0)!
    expect(voicesOf(lifted)).toMatchObject([{ assetId: 'film', start: 30, duration: 400 }])
    expect(lifted.clips.find((c) => c.id === 'film-1')!.audioDetached).toBe(true)
  })

  it('is a song on a track that steps back for voices, or as the Music of a split; a hit and a sound of the Library are none', () => {
    expect(unnamed({ ...p, tracks: p.tracks.map((t) => (t.id === 'a1' ? { ...t, duck: true } : t)) })).toBeNull()
    const as = (more: Partial<MediaAsset>): Project => ({ ...p, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, ...more } : a)) })
    expect(unnamed(as({ half: { of: 'x', part: 'music', fromMs: 0 } } as Partial<MediaAsset>))).toBeNull()
    for (const q of [as({ library: true }), as({ durationFrames: 3 * FPS })]) expect([timingOf(q), unnamed(q)]).toEqual(['length', null])
    expect(unnamed(by(p, 'length'))).toBeNull()
  })
})

describe('on a voice', () => {
  /** The frame a word of the talk is heard on. */
  const said = (nth: number, start = 0, words = talk(LINES)): number => start + Math.ceil((words[nth].startMs * FPS) / 1000 - 1e-6)
  const firsts = LINES.map((_, i) => LINES.slice(0, i).join(' ').split(' ').filter(Boolean).length)

  it('each poster is there as its first word is said, wherever the recording stands, and nobody moves the recording', () => {
    for (const start of [0, 100]) {
      const p = withVoice(project(WORDS), { start })
      const on = pressed(p)
      expect(IDS.map((id) => cutOf(on, id)).slice(1)).toEqual(firsts.slice(1).map((nth) => said(nth, start) - 3))
      // From the recording's beginning on, .6 s before its first word.
      expect(cutOf(on, 'l0')).toBe(start)
      expect(on.clips.find((c) => c.id === 'take-1')).toBe(p.clips.find((c) => c.id === 'take-1'))
      expect(planned(on).problem).toBe(NOTHING_CHANGED)
    }
  })

  it('a big word that a hand moved stays where it was put, in posters laid before 3dit wrote down when it comes too', () => {
    const p = pressed(project(WORDS))
    const old: Project = { ...p, clips: p.clips.map((c) => (c.poster ? { ...c, poster: { ...c.poster, later: undefined } } : c)) }
    const mine = change(old, part(old, 'l1', 'big').id, { start: part(old, 'l1', 'big').start + 9 })
    const on = pressed(withVoice(mine))
    expect(part(on, 'l1', 'big').start - cutOf(on, 'l1')).toBe(part(mine, 'l1', 'big').start - cutOf(mine, 'l1'))
    expect(lands(on, 'l4')).toBe(lands(pressed(withVoice(p)), 'l4'))
    expect(lands(on, 'l4') - cutOf(on, 'l4')).not.toBe(lands(old, 'l4') - cutOf(old, 'l4'))
  })

  it('a poster that a hand moved stays where it was put, and the others where they are said', () => {
    const on = pressed(withVoice(project(WORDS)))
    const mine = { ...on, clips: on.clips.map((c) => (c.poster?.line === 'l3' ? { ...c, start: c.start + 8, duration: c.duration - 8 } : c)) }
    expect(planned(mine).problem).toBe(NOTHING_CHANGED)
    const other = pressed(retyped(mine, ['Look at this', ...LINES.slice(1)], IDS))
    for (const c of of(mine, 'l3').filter((one) => !one.transitionIn)) expect(other.clips.find((o) => o.id === c.id)!.start).toBe(c.start)
    // The recording is moved: then it goes with it.
    const moved = pressed(change(other, 'take-1', { start: 60 }))
    expect(cutOf(moved, 'l3')).toBe(said(firsts[3], 60) - 3)
  })

  it('a take in pieces, a piece of it moved and all of it faster: each poster is where its line is heard', () => {
    const p = withVoice(project(WORDS))
    const on = pressed(p)
    const at = said(firsts[2]) - 10
    const take = p.clips.find((c) => c.id === 'take-1')!
    const pieces = { ...on, clips: on.clips.flatMap((c) => (c.id === 'take-1' ? [{ ...take, duration: at }, { ...take, id: 'take-2', start: at + 45, inPoint: at, duration: take.duration - at }] : [c])) }
    const again = pressed(pieces)
    expect(IDS.map((id) => cutOf(again, id)).slice(1)).toEqual(firsts.slice(1).map((nth, i) => said(nth) - 3 + (i >= 1 ? 45 : 0)))
    for (const id of ['take-1', 'take-2']) expect(again.clips.find((c) => c.id === id)).toBe(pieces.clips.find((c) => c.id === id))
    const fast = pressed(change(on, 'take-1', { speed: 1.5, duration: 800 }))
    IDS.slice(1).forEach((id, i) => expect(Math.abs(cutOf(fast, id) + 3 - said(firsts[i + 1]) / 1.5)).toBeLessThanOrEqual(1.5))
  })

  it('a line that is left out has its place between the others, and the plan says which', () => {
    const p = withVoice(project(WORDS), {}, talk(LINES.filter((_, i) => i !== 3)))
    expect(planned(p).heard).toEqual([true, true, true, false, true, true])
    const on = pressed(p)
    expect(cutOf(on, 'l3')).toBeGreaterThan(cutOf(on, 'l2') + 20)
    expect(cutOf(on, 'l4')).toBeGreaterThan(cutOf(on, 'l3') + 20)
    expect(endOf(on, 'l3')).toBe(cutOf(on, 'l4'))
  })

  it('a line that turns in the middle: its second half comes when that is begun, and not with the big word at its end', () => {
    const lines = [LINES[0], 'The bus came late again but nobody minded', LINES[2]]
    const turning = withVoice(project(lines.join('\n')), {}, talk(lines))
    const p = pressed({ ...turning, posters: { ...turning.posters!, lines: turning.posters!.lines.map((l, i) => (i === 1 ? { ...l, pictures: [], design: 'halves.0' } : l)) } })
    expect(part(p, 'l1', 'big').text!.content.replace(/\n/g, ' ')).toBe('but nobody minded')
    // "but" is the tenth word, a second after the first four and .3 s for each.
    expect(lands(p, 'l1')).toBe(Math.round((0.6 + 9 * 0.3 + 1) * FPS))
  })

  it('the song under a voice ends with the last poster too, and not before the last word', () => {
    const on = pressed(withSong(withVoice(project(WORDS), { duration: 700 })))
    expect(clipEnd(on.clips.find((c) => c.id === 'song-1')!)).toBe(endOf(on, 'l5'))
    // Fifteen seconds more are said, with no line for them.
    const more = talk([...LINES, ...Array.from({ length: 6 }, () => 'and there is a lot more to say')])
    const got = press(withSong(withVoice(project(WORDS), {}, more)))
    expect(got.note).toContain(SONG_ENDS_LATER)
    const last = Math.round((more.at(-1)!.endMs / 1000) * FPS)
    expect(last).toBeGreaterThan(endOf(got.project, 'l5') + 300)
    expect(Math.abs(clipEnd(got.project.clips.find((c) => c.id === 'song-1')!) - last - FPS)).toBeLessThanOrEqual(1)
  })

  it('when it is taken away the posters begin where the first ones would, with all that stands on them, and what is there before them stays', () => {
    const late = withVoice(project(WORDS), {}, talk(LINES, 4.5))
    const on = pressed(late)
    expect(cutOf(on, 'l0')).toBeGreaterThan(120)
    const sticker = clip('sticker', 'v9', cutOf(on, 'l2') + 10, 30)
    const mine = { ...on, tracks: [{ ...SPEECH, id: 'v9', kind: 'video' } as Track, ...on.tracks], clips: [...on.clips, sticker] }
    const without = (q: Project): Project => ({ ...q, clips: q.clips.filter((c) => c.id !== 'take-1') })
    const again = pressed(without(mine))
    expect(cuts(again)).toEqual(cuts(pressed(project(WORDS))))
    expect(again.clips.find((c) => c.id === 'sticker')!.start - cutOf(again, 'l2')).toBe(10)
    expect(cuts(pressed(by(on, 'length')))).toEqual(cuts(again))
    // On a video of the person's they begin after what of it is there before them.
    const over = without({ ...on, clips: [...on.clips, clip('film-1', 'v1', 0, 50)] })
    expect(cutOf(pressed(over), 'l0')).toBe(50)
    // Moved by hand: that is where the person has them.
    const moved = { ...on, clips: on.clips.flatMap((c) => (c.id === 'take-1' ? [] : [c.poster ? { ...c, start: c.start + 60 } : c])) }
    expect(cutOf(pressed(moved), 'l0')).toBe(cutOf(on, 'l0') + 60)
  })

  it('stands over the person’s own video, whose sound the voice is, and under a logo that lies over the posters', () => {
    const talking = clip('film-1', 'v1', 0, 1200, { audioDetached: true } as Partial<Clip>)
    const on = pressed(withVoice(project(WORDS, { clips: [talking] })))
    const film = on.clips.find((c) => c.id === 'film-1')!
    expect(film).toBe(on.clips[0])
    expect(film.start).toBe(0)
    for (const c of posters(on)) expect(height(on, c)).toBeGreaterThan(height(on, film))
    // The recording is put somewhere else: the picture it was lifted off is the person's to move.
    expect(pressed(change(on, 'take-1', { start: 60 })).clips.find((c) => c.id === 'film-1')).toBe(film)

    // Built by length they stand after that video, on its own track. With the voice they come to stand over it.
    const length = pressed(by(withVoice(project(WORDS, { clips: [talking] })), 'length'))
    expect(part(length, 'l0', 'ground').trackId).toBe('v1')
    const top = { ...SPEECH, id: 'top', kind: 'video' } as Track
    const logo = { ...length, tracks: [...length.tracks.filter((t) => t.kind === 'video'), top, ...length.tracks.filter((t) => t.kind !== 'video')], clips: [...length.clips, clip('logo', 'top', 1200, 900)] }
    const over = pressed(by(logo, 'voice'))
    for (const c of posters(over)) expect(height(over, c)).toBeGreaterThan(height(over, talking))
    for (const id of IDS) {
      const tracks = of(over, id).map((c) => height(over, c))
      expect(tracks, id).toEqual([...tracks].sort((a, b) => a - b))
      expect(new Set(tracks).size).toBe(tracks.length)
    }
    const above = over.clips.find((c) => c.id === 'logo')!
    for (const c of posters(over)) expect(height(over, c)).toBeLessThan(height(over, above))
    expect(over.clips.find((c) => c.id === 'film-1')!.start).toBe(0)
  })
})

describe('what the person put with the posters', () => {
  const withStickers = (p: Project): Project => {
    const top = { ...SPEECH, id: 'top', kind: 'video' } as Track
    const [second, last] = [cutOf(p, 'l2'), endOf(p, 'l5')]
    return {
      ...p, tracks: [...p.tracks.filter((t) => t.kind === 'video'), top, ...p.tracks.filter((t) => t.kind !== 'video')],
      clips: [...p.clips, clip('sticker', 'top', second + 12, 20), clip('after', 'top', last + 30, 90), clip('tick', 'a2', second + 12, 10, { assetId: 'song', forGraphic: 'sticker' } as Partial<Clip>)]
    }
  }

  it('goes with its poster, and what stands after them with the last one’s end; a graphic’s sound with its graphic', () => {
    const length = withStickers(pressed(withVoice(withSong(by(project(WORDS), 'length')))))
    for (const timing of ['song', 'voice'] as const) {
      const on = pressed(by(length, timing))
      const start = (id: string): number => on.clips.find((c) => c.id === id)!.start
      expect(start('sticker')).toBe(cutOf(on, 'l2') + 12)
      expect(start('tick')).toBe(start('sticker'))
      expect(start('after')).toBe(endOf(on, 'l5') + 30)
      expect(on.clips.find((c) => c.id === 'song-1')).toMatchObject({ start: 0, duration: SONG_SECONDS * FPS })
      expect(on.clips.find((c) => c.id === 'take-1')).toBe(length.clips.find((c) => c.id === 'take-1'))
    }
  })

  it('stays where it is on a locked track, and where two of theirs would come to lie on one another', () => {
    const p = withStickers(pressed(withVoice(withSong(by(project(WORDS), 'length')))))
    const locked = pressed(by({ ...p, tracks: p.tracks.map((t) => (t.id === 'top' ? { ...t, locked: true } : t)) }, 'voice'))
    for (const id of ['sticker', 'after', 'tick']) expect(locked.clips.find((c) => c.id === id)).toBe(p.clips.find((c) => c.id === id))
  })
})
