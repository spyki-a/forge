import { describe, expect, it } from 'vitest'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { NOTHING_CHANGED, planPosters, type PosterPlan } from '@shared/posters/build'
import { clockOf, type Clock } from '@shared/posters/clock'
import { copySelection, pasteClipboard } from '@shared/edit/recipes'
import { landSplit } from '@shared/edit/splitVocals'
import { clearPosters, sweepPosters, type Laid } from '@shared/posters/lay'
import { songAgain, timesAgain, type SongAgain } from '@shared/posters/songAgain'
import { SONG_ENDS, SONG_REPEATS } from '@shared/posters/songEnd'
import { isAgain } from '@shared/posters/songWhole'
import { withNamed } from '@shared/posters/sounds'
import type { PosterList } from '@shared/posters/types'
import { deserializeProject, serializeProject } from '@shared/project'
import { convertFrameRate } from '@shared/project/frameRate'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { clipEnd, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { build, clip, filled, IDS, LINES, project, rowsOf, WORDS } from './fixtures/posters/laid'

/*
 * A song that is over before the posters are, played again until they end
 * (songAgain.ts, songEnd.ts, clock.ts): on its bars, never back to its quiet
 * beginning, by clips that are the app's and go when the posters do.
 */
const FPS = 30
/** The song: a beat every half second from .5 s on, a quiet first five seconds, over at 9.4 s of a file of 10. */
const SECONDS = 10
const beats = Array.from({ length: 19 }, (_, i) => 500 + i * 500)
const heard = (more: Partial<MusicAnalysis> = {}): MusicAnalysis => ({
  bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: SECONDS * 1000, stopsMs: 9400, loop: { fromMs: 4500, toMs: 8500 }, ...more
})
const audio = (id: string, seconds: number): MediaAsset => ({ id, path: `/sound/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: seconds * FPS, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 9 })
const withSong = (p: Project, more: Partial<Clip> = {}): Project => ({
  ...p, posters: { ...p.posters!, songs: ['song'] }, assets: [...p.assets, audio('song', SECONDS)], clips: [...p.clips, clip('song-1', 'a1', 0, SECONDS * FPS, { assetId: 'song', ...more })]
})
const SPEECH = { id: 'speech', kind: 'audio', name: 'Voice', muted: false, hidden: false, locked: false, dialogue: true } as Track
/** Each line said once, a word every .3 s and a second between two. */
const talk = (lines: readonly string[]): Word[] => {
  let at = 600
  return lines.flatMap((line) => {
    const words = line.split(' ').map((text): Word => ({ index: 0, text, startMs: (at += 300) - 300, endMs: at - 20, confidence: 0.9 }))
    at += 1000
    return words
  }).map((w, index) => ({ ...w, index }))
}
const withVoice = (p: Project): Project => {
  const words = talk(LINES)
  return {
    ...p, assets: [...p.assets, audio('take', 40)], tracks: [...p.tracks, SPEECH], clips: [...p.clips, clip('take-1', 'speech', 0, 26 * FPS, { assetId: 'take' })],
    transcripts: { take: { assetId: 'take', language: 'en', model: 'made up', durationMs: 40_000, words, segments: segmentIntoSentences(words) } }
  }
}
const by = (p: Project, timing: PosterList['timing']): Project => ({ ...p, posters: { ...p.posters!, timing } })
const once = (p: Project, on = true): Project => {
  const { songOnce: _, ...posters } = p.posters!
  return { ...p, posters: { ...posters, ...(on ? { songOnce: true as const } : {}) } }
}

const press = (p: Project, of: MusicAnalysis | null = heard()): Laid => build(p, { clock: clockOf(p, () => ({ of, fromMs: 0 })) })
const planned = (p: Project, of: MusicAnalysis | null = heard()): PosterPlan => {
  const ready = { ...p, posters: { ...p.posters!, lines: filled(p) } }
  return planPosters(ready, rowsOf(ready), { clock: clockOf(ready, () => ({ of, fromMs: 0 })) })
}
const pressed = (p: Project, of: MusicAnalysis | null = heard()): Project => {
  const got = press(p, of)
  expect(got.done, got.note).toBe(true)
  return got.project
}
const change = (p: Project, id: string, to: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...to } : c)) })
const song = (p: Project): Clip => p.clips.find((c) => c.id === 'song-1')!
const times = (p: Project): Clip[] => p.clips.filter(isAgain).sort((a, b) => a.start - b.start)
const lastEnd = (p: Project): number => Math.max(...p.clips.filter((c) => c.poster).map(clipEnd))
/** The second of the file that is heard at a frame, by the clip that began last. */
const plays = (p: Project, frame: number): number => {
  const c = [song(p), ...times(p)].filter((one) => one.start <= frame && frame < clipEnd(one)).at(-1)!
  return (c.inPoint + (frame - c.start) * (c.speed ?? 1)) / FPS
}

describe('a song that is over before the posters are', () => {
  it('is played again until they end, on its bars, from where it is loud, and fades there; by a song, a voice and by length', () => {
    for (const p of [withSong(project(WORDS)), withVoice(withSong(project(WORDS))), by(withSong(project(WORDS)), 'length')]) {
      const got = press(p)
      expect(got.note).toContain(SONG_REPEATS)
      const on = got.project
      const all = times(on)
      expect(all.length).toBeGreaterThan(1)
      // Left at 8.5 s of itself, and taken up at 4.5 s each time.
      expect(clipEnd(song(on))).toBe(255)
      all.forEach((c, i) => {
        const seam = 255 + i * 120
        expect([c.start, c.inPoint]).toEqual([seam - 3, 135 - 3])
        expect(plays(on, seam)).toBeCloseTo(4.5)
        expect(clipEnd(c)).toBe(i === all.length - 1 ? Math.max(lastEnd(on), clipEnd(c)) : seam + 120)
        expect(c).toMatchObject({ assetId: 'song', trackId: 'a1', volume: 1 })
      })
      expect(all.map((c) => c.fadeOut)).toEqual([...all.slice(1).map(() => undefined), 18])
      expect(planned(on)).toMatchObject({ problem: NOTHING_CHANGED, notes: [], song: { name: 'song.wav', plays: 'again' } })
      // As the person had it.
      const cleared = clearPosters(on)
      expect(cleared.clips).toEqual(p.clips)
    }
  })

  it('ends with the last word when somebody speaks on after the posters, and with the last poster else', () => {
    const p = withVoice(withSong(project(WORDS)))
    const words = talk([...LINES, 'and there is a lot more to say', 'and more'])
    const longer = pressed({ ...p, transcripts: { take: { ...p.transcripts.take, words, segments: segmentIntoSentences(words) } } })
    expect(Math.abs(clipEnd(times(longer).at(-1)!) - Math.round((words.at(-1)!.endMs / 1000) * FPS) - FPS)).toBeLessThanOrEqual(1)
    const on = pressed(withSong(project(WORDS)))
    expect(clipEnd(times(on).at(-1)!)).toBe(lastEnd(on))
  })

  it('has posters on its beats when it is heard the second time too', () => {
    // The loop is 3.8 s: beats that went on as they were would be a fifth of a second beside what is heard.
    const odd = heard({ loop: { fromMs: 4700, toMs: 8500 } })
    const on = pressed(withSong(project(WORDS)), odd)
    const ends = on.posters!.lines.map(({ at }) => Math.round(at!.to * FPS)).slice(0, -1).filter((f) => f > 270)
    expect(ends.length).toBeGreaterThan(1)
    for (const f of ends) {
      const off = (plays(on, f) * 2) % 1
      expect(Math.min(off, 1 - off) * 15, `${f}`).toBeLessThanOrEqual(1.1)
    }
    expect(planned(on, odd).problem).toBe(NOTHING_CHANGED)
  })

  it('is played on to its own end the last time, and is not taken up for the little that is left', () => {
    const again: SongAgain = { clip: 'song-1', leaves: 255, back: 120, rest: 27, crosses: 3 }
    const one = clip('song-1', 'a1', 0, 300, { assetId: 'song' })
    expect(timesAgain(one, again, 255 + 120 + 20)).toEqual([{ start: 252, inPoint: 132, duration: 143 }])
    expect(timesAgain(one, again, 255 + 120 + 28)).toHaveLength(2)
    // Twice as fast, each time is half as long and begins at the same place.
    const fast = timesAgain({ ...one, speed: 2, duration: 150 }, { ...again, leaves: 127 }, 300)
    expect(fast.map((t) => t.start)).toEqual([124, 184, 244])
    expect(fast[0].inPoint).toBe((127 - 3) * 2 - 120)
  })

  it('with no beat to join it on begins again at its first sound, and the two cross for a second', () => {
    const on = pressed(withSong(project(WORDS), { inPoint: 30, duration: 270 }), null)
    const [first] = times(on)
    expect(clipEnd(song(on))).toBe(270)
    expect([first.start, first.inPoint]).toEqual([240, 30])
    expect(clipEnd(times(on).at(-1)!)).toBe(lastEnd(on))
  })

  it('and from its first sound to its last where its file begins or ends with nothing', () => {
    const p = withSong(project(WORDS))
    const on = build(p, { clock: clockOf(p, () => ({ of: null, fromMs: 0, sounds: { from: 2, to: 9 } })) }).project
    const [first] = times(on)
    expect(clipEnd(song(on))).toBe(270)
    expect([first.start, first.inPoint]).toEqual([240, 60])
    // The person had cut more off it than that.
    expect(songAgain(withSong(project(WORDS), { inPoint: 90, duration: 150 }), () => ({ of: null, fromMs: 0, sounds: { from: 2, to: 9 } }))).toMatchObject({ leaves: 150, back: 120 })
  })

  it('within the part the person kept, between its first and its last bar there', () => {
    const on = pressed(withSong(project(WORDS), { inPoint: 60, duration: 180 }))
    // Bars at 2.5, 4.5 and 6.5 s; it was cut to 2 s to 8.
    expect(clipEnd(song(on))).toBe(135)
    expect(times(on)[0].inPoint).toBe(75 - 3)
    expect(clearPosters(on).clips).toEqual([clip('song-1', 'a1', 0, 180, { assetId: 'song', inPoint: 60 })])
  })

  it('cut in two it is one song still, but not where something was taken out or is faster', () => {
    const cut = (more: Partial<Clip> = {}): Project => {
      const p = withSong(project(WORDS), { duration: 200 })
      return { ...p, clips: [...p.clips, clip('song-2', 'a1', 200, 100, { assetId: 'song', inPoint: 200, ...more })] }
    }
    const on = pressed(cut())
    expect(clipEnd(on.clips.find((c) => c.id === 'song-2')!)).toBe(255)
    expect(times(on)[0]).toMatchObject({ start: 252, inPoint: 132 })
    expect(clearPosters(on).clips).toEqual(cut().clips)
    // Then the second piece is a song of its own, and nothing from before it is played again.
    for (const more of [{ inPoint: 202 }, { inPoint: 190 }, { start: 210 }, { speed: 1.5 }]) expect(times(pressed(cut(more))).filter((c) => c.inPoint < (more.inPoint ?? 200)), JSON.stringify(more)).toEqual([])
  })

  it('and by length it is not torn apart when a poster before the cut goes or another one comes', () => {
    const built = (at: number): Project => {
      const cut = by(withSong(project(WORDS), { duration: at }), 'length')
      return pressed({ ...cut, clips: [...cut.clips, clip('song-2', 'a1', at, 300 - at, { assetId: 'song', inPoint: at })] })
    }
    const on = built(100)
    const pieces = (p: Project): number[][] => ['song-1', 'song-2'].map((id) => p.clips.find((c) => c.id === id)!).map((c) => [c.start, c.inPoint])
    expect(pieces(on)).toEqual([[0, 0], [100, 100]])
    const typed = (lines: readonly string[]): Project => ({ ...on, posters: { ...on.posters!, words: lines.join('\n'), lines: on.posters!.lines.slice(LINES.length - lines.length) } })
    expect(pieces(pressed(typed(LINES.slice(1))))).toEqual([[0, 0], [100, 100]])
    // A line that is there for longer moves what is after it, but not half of a song.
    const longer = pressed({ ...on, posters: { ...on.posters!, lines: on.posters!.lines.map((l, i) => (i === 0 ? { ...l, seconds: 8 } : l)) } })
    expect(lastEnd(longer)).toBeGreaterThan(lastEnd(on) + 60)
    expect(pieces(longer)).toEqual([[0, 0], [100, 100]])
    // One that begins with the first of them and lasts longer is there for all, though its first piece is over sooner.
    const early = built(20)
    const before = { ...early, posters: { ...early.posters!, words: ['Come in', ...LINES].join('\n'), lines: [{ id: 'new' }, ...early.posters!.lines] } }
    expect(pieces(pressed(before))).toEqual([[0, 0], [20, 20]])
  })

  it('cut so late that its last piece has no bar in it, or nothing of the song at all, it is left at that piece’s own end', () => {
    for (const [at, of] of [[260, heard()], [285, heard()], [140, heard({ stopsMs: 4600, loop: undefined })]] as const) {
      const p = withSong(project(WORDS), { duration: at })
      const on = pressed({ ...p, clips: [...p.clips, clip('song-2', 'a1', at, 6, { assetId: 'song', inPoint: at })] }, of)
      const last = on.clips.find((c) => c.id === 'song-2')!
      expect([last.start, last.duration], String(at)).toEqual([at, 6])
      // It comes in from that piece alone, and not from the one before it.
      expect(times(on)[0].start, String(at)).toBeGreaterThanOrEqual(at)
      expect(times(on)[0].start, String(at)).toBeLessThanOrEqual(at + 6)
    }
    // And no longer than the person left it, though a bar is a moment later.
    const short = withSong(project(WORDS), { duration: 134 })
    expect(clipEnd(song(pressed(short, heard({ loop: undefined }))))).toBe(134)
  })

  it('goes back to no quiet beginning when its last seconds were cut off, where that leaves enough of it', () => {
    // Quiet for five seconds: the helper leaves it at 9.3 s and takes it up at 4.55, beside the bar line at 4.5.
    const goes = (seconds: number): SongAgain => songAgain(withSong(project(WORDS), { duration: seconds * FPS }), () => ({ of: heard({ loop: { fromMs: 4550, toMs: 9300 } }), fromMs: 0 })) as SongAgain
    expect(goes(9)).toMatchObject({ leaves: 255, back: 120 })
    // Two seconds are not played over and over.
    expect(goes(7)).toMatchObject({ leaves: 195, back: 180 })
  })

  it('is over where the helper says it is, though its file goes on', () => {
    const goes = (more: Partial<MusicAnalysis>): SongAgain => songAgain(withSong(project(WORDS)), () => ({ of: heard(more), fromMs: 0 })) as SongAgain
    expect(goes({})).toMatchObject({ leaves: 255, back: 120, rest: 27 })
    expect(goes({ stopsMs: undefined })).toMatchObject({ rest: 45 })
    // What was read is a part of a longer file.
    expect(songAgain(withSong(project(WORDS)), () => ({ of: heard({ stopsMs: 7400, loop: { fromMs: 2500, toMs: 6500 } }), fromMs: 2000 }))).toMatchObject({ leaves: 255, back: 120, rest: 27 })
  })
})

describe('is not played again', () => {
  const p = withSong(project(WORDS))
  it.each([
    ['one that nobody has called a song', { ...p, posters: project(WORDS).posters }],
    ['one that a hand has faded out', change(p, 'song-1', { fadeOut: 40 })],
    ['one whose line a hand has drawn down to nothing at its end', change(p, 'song-1', { keyframes: { volume: [{ frame: 0, value: 0.8 }, { frame: 240, value: 0.8 }, { frame: 299, value: 0.02 }] } })],
    ['on a locked track', { ...p, tracks: p.tracks.map((t) => (t.id === 'a1' ? { ...t, locked: true } : t)) }],
    ['one with something behind it on its track', { ...p, assets: [...p.assets, audio('bell', 2)], clips: [...p.clips, clip('bell-1', 'a1', 320, 40, { assetId: 'bell' })] }],
    ['one that was over before the posters begin', withSong(project(WORDS, { clips: [clip('film-1', 'v1', 0, 400)] }))],
    ['one of two seconds', change(p, 'song-1', { duration: 60 })]
  ])('%s', (_, q: Project) => {
    const on = pressed(q)
    expect(times(on)).toEqual([])
    expect(song(on)).toBe(song(q))
  })

  it('and where it is over before they begin they are not cut on beats of a time that never comes', () => {
    const after = (film: number): Clock => clockOf(withSong(project(WORDS, { clips: [clip('film-1', 'v1', 0, film)] })), () => ({ of: heard(), fromMs: 0 }))
    expect(after(400)).toMatchObject({ by: 'song', ends: 282 })
    expect('longer' in after(400)).toBe(false)
    expect('longer' in after(200)).toBe(true)
  })

  it('nor are they cut on beats of a time that another sound is in the way of', () => {
    const p = withSong(project(WORDS))
    const blocked = (start: number): Project => ({ ...p, assets: [...p.assets, audio('bell', 2)], clips: [...p.clips, clip('bell-1', 'a1', start, 40, { assetId: 'bell' })] })
    // Between two bars of the first time the second one comes in, by itself on another pace.
    const of = heard({ loop: { fromMs: 4500, toMs: 8250 } })
    const ends = (q: Project): number[] => pressed(q, of).clips.filter((c) => c.poster?.part === 'ground').map(clipEnd).sort((a, b) => a - b)
    const free = ends(p)
    expect(ends(blocked(320))).not.toEqual(free)
    expect(times(pressed(blocked(320), of))).toEqual([])
    // One that is out of their way, after them or over the first time, changes nothing.
    for (const start of [3000, 100]) {
      expect(ends(blocked(start)), String(start)).toEqual(free)
      expect(times(pressed(blocked(start), of)).length, String(start)).toBeGreaterThan(0)
    }
  })

  it('when the person wants it once, which Build does and undoes, and says so', () => {
    const on = pressed(p)
    const wish = once(on)
    expect(planned(wish)).toMatchObject({ problem: null, notes: ['The song will play once.'], song: { plays: 'once' } })
    const quiet = pressed(wish)
    expect(quiet.clips.filter((c) => c.assetId === 'song')).toEqual(p.clips)
    expect(planned(quiet)).toMatchObject({ problem: NOTHING_CHANGED, notes: [], song: { plays: 'once' } })
    expect(planned(once(quiet, false)).notes).toEqual(['The song will repeat to the end.'])
    expect(times(pressed(once(quiet, false))).length).toBe(times(on).length)
  })

  it('of one that was played again and is not to be any more it is not said that it goes on after the posters, and of one that is muted nothing', () => {
    const length = by(p, 'length')
    const on = pressed(length)
    expect(planned(change(on, 'song-1', { fadeOut: 40 }))).toMatchObject({ problem: null, notes: ['The song will play once.'] })
    expect(planned(sweepPosters(on, change(on, 'song-1', { muted: true })))).toMatchObject({ problem: null, notes: [] })
    const ended = pressed({ ...change(length, 'song-1', { duration: 9000 }), assets: p.assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 9000 } : a)) }, null)
    expect(planned({ ...ended, clips: [...ended.clips, clip('logo-1', 'v1', 8000, 90)] }, null)).toMatchObject({ problem: null, notes: ['The song will go on after the last poster.'] })
  })

  it('while its beats are still being found nothing is said of it, and what is there stays', () => {
    const on = pressed(p)
    const wait = (q: Project): PosterPlan => {
      const ready = { ...q, posters: { ...q.posters!, lines: filled(q) } }
      return planPosters(ready, rowsOf(ready), { clock: clockOf(ready, () => null) })
    }
    const length = by(p, 'length')
    expect(songAgain(length, () => null)).toBe('unread')
    expect(wait(length).song).toBeUndefined()
    // The helper is gone since: the bars it was laid on are read off the clips.
    for (const q of [on, pressed(length)]) expect(songAgain(q, () => null)).toMatchObject({ clip: 'song-1', leaves: 255, back: 120, crosses: 3 })
    expect(wait(pressed(length)).problem).toBe(NOTHING_CHANGED)
  })
})

describe('what a hand does to it', () => {
  const p = withSong(project(WORDS))
  const on = pressed(p)

  it('all of it is louder, muted, or gone with the song, in the same edit', () => {
    const after = (q: Project): Project => sweepPosters(on, q)
    expect(times(after(change(on, 'song-1', { volume: 0.4 }))).map((c) => c.volume)).toEqual(times(on).map(() => 0.4))
    expect(times(after(change(on, 'song-1', { muted: true }))).every((c) => c.muted)).toBe(true)
    expect(times(after({ ...on, clips: on.clips.filter((c) => c.id !== 'song-1') }))).toEqual([])
    // Moved, or on another track.
    expect(times(after(change(on, 'song-1', { start: 40, trackId: 'a2' }))).map((c) => [c.start, c.trackId])).toEqual(times(on).map((c) => [c.start + 40, 'a2']))
    // Its head trimmed they stay.
    expect(times(after(change(on, 'song-1', { start: 20, inPoint: 20, duration: song(on).duration - 20 })))).toEqual(times(on))
    // One of them alone.
    const [first] = times(on)
    const one = after(change(on, first.id, { volume: 0.2 }))
    expect(times(one).map((c) => c.volume)).toEqual([0.2, ...times(on).slice(1).map(() => 1)])
    // And it is still so when only a word was changed.
    expect(planned(one).problem).toBe(NOTHING_CHANGED)
  })

  it('a line more or less moves its end, and enough of them gone leaves the song itself, faded', () => {
    const retyped = (words: string[], ids: string[]): Project => ({ ...on, posters: { ...on.posters!, words: words.join('\n'), lines: ids.map((id) => on.posters!.lines.find((l) => l.id === id) ?? { id }) } })
    const more = pressed(retyped([...LINES, 'Come and see us', 'We are open every day'], [...IDS, 'n1', 'n2']))
    expect(clipEnd(times(more).at(-1)!)).toBe(lastEnd(more))
    expect(lastEnd(more)).toBeGreaterThan(lastEnd(on))
    const got = press(retyped(LINES.slice(0, 2), IDS.slice(0, 2)))
    expect(got.note).toContain(SONG_ENDS)
    expect(times(got.project)).toEqual([])
    expect([clipEnd(song(got.project)), song(got.project).fadeOut]).toEqual([lastEnd(got.project), 18])
    expect(clearPosters(got.project).clips).toEqual(p.clips)
  })

  it('cut shorter, it is played again up to there, and stays so', () => {
    const cut = change(on, 'song-1', { duration: 230 })
    const again = pressed(cut)
    // Its bars up to 7.66 s: .5, 2.5, 4.5 and 6.5.
    expect(clipEnd(song(again))).toBe(195)
    expect(planned(again).problem).toBe(NOTHING_CHANGED)
    expect(clearPosters(again).clips).toEqual([{ ...song(p), duration: 230 }])
  })

  it('cut with S and left where it was, it is one song still, and as it was; with a second of it taken out it is not', () => {
    for (const at of [40, 170, 220]) {
      const { duration } = song(on)
      const cut = (inPoint: number): Project => ({ ...on, clips: [...on.clips.map((c) => (c.id === 'song-1' ? { ...c, duration: at } : c)), { ...song(on), id: 'song-2', start: at, inPoint, duration: duration - inPoint }] })
      expect(times(press(cut(at)).project), `${at}`).toEqual(times(on))
      expect(planned(cut(at)), `${at}`).toMatchObject({ problem: NOTHING_CHANGED, song: { plays: 'again' } })
    }
    const { duration } = song(on)
    const without = { ...on, clips: [...on.clips.map((c) => (c.id === 'song-1' ? { ...c, duration: 180 } : c)), { ...song(on), id: 'song-2', start: 180, inPoint: 215, duration: duration - 215 }] }
    expect(times(pressed(without))).toEqual([])
  })

  it('a sound that is laid where the posters end takes nothing from it, short or long; one under them does', () => {
    for (const [at, seconds, stays] of [[lastEnd(on), 2, true], [lastEnd(on), 30, true], [lastEnd(on) - 40, 30, false]] as const) {
      const more = { ...on, assets: [...on.assets, audio('outro', seconds)], clips: [...on.clips, clip('outro-1', 'a1', at, seconds * FPS, { assetId: 'outro' })] }
      for (const timing of ['song', 'length', 'ducked'] as const) {
        // On a track that steps back for voices everything has been called a song.
        const got = press(timing === 'ducked' ? { ...more, tracks: more.tracks.map((t) => (t.id === 'a1' ? { ...t, duck: true } : t)) } : by(more, timing)).project
        expect(times(got).length > 0, `${at} ${seconds} ${timing}`).toBe(stays)
        expect(planned(got).problem).toBe(NOTHING_CHANGED)
      }
    }
  })

  it('is played again under posters that come to it from before it, at the first Build', () => {
    const early = withVoice(withSong(pressed(by(project(WORDS), 'length'))))
    // They are over before 16 s; the voice they are to go by begins at 18, and the song at 20.
    const late = by({ ...early, clips: early.clips.map((c) => (c.poster ? c : { ...c, start: c.assetId === 'song' ? 600 : 540 })) }, 'voice')
    expect(lastEnd(late)).toBeLessThan(540)
    const got = pressed(late)
    expect(clipEnd(times(got).at(-1)!)).toBe(lastEnd(got))
    expect(planned(got).problem).toBe(NOTHING_CHANGED)
  })

  it('a copy of one of them is the person’s own', () => {
    const [first] = times(on)
    const { project: more, ids } = pasteClipboard(on, copySelection(on, [first.id])!, lastEnd(on) + 100)
    const copy = more.clips.find((c) => c.id === ids[0])!
    expect([isAgain(copy), copy.assetId]).toEqual([false, 'song'])
    expect(sweepPosters(on, more).clips).toContain(copy)
    expect(clearPosters(more).clips.map((c) => c.id)).toEqual(['song-1', copy.id])
  })

  it('the voice of a split song is played again with its music', () => {
    const vocals = { ...SPEECH, id: 'va', dialogue: undefined } as unknown as Track
    const half = (part: 'vocals' | 'music'): MediaAsset => ({ ...audio(part, SECONDS), half: { of: 'song', part, fromMs: 0, toMs: SECONDS * 1000 } }) as MediaAsset
    const split: Project = { ...p, tracks: [...p.tracks, vocals], assets: [...p.assets, half('vocals'), half('music')], clips: [clip('song-m', 'a1', 0, 300, { assetId: 'music' }), clip('song-v', 'va', 0, 300, { assetId: 'vocals' })] }
    const all = pressed(split).clips.filter(isAgain)
    const [music, voice] = ['music', 'vocals'].map((id) => all.filter((c) => c.assetId === id).map(({ start, duration, inPoint }) => [start, duration, inPoint]))
    expect(music.length).toBeGreaterThan(0)
    expect(voice).toEqual(music)
  })
})

describe('split into vocals and music', () => {
  const p = withSong(project(WORDS))
  const files = { vocals: { path: '/halves/v.wav', size: 1 }, music: { path: '/halves/m.wav', size: 1 } }
  const split = (q: Project, seconds = SECONDS): Project => {
    const got = landSplit(q, 'song-1', { sourceId: 'song', path: '/sound/song.wav', again: false, startMs: 0, endMs: seconds * 1000 }, files)
    if (!got.ok) throw new Error(got.why)
    return sweepPosters(q, got.project)
  }
  const half = (q: Project, part: 'vocals' | 'music'): Clip[] => q.clips.filter((c) => q.assets.find((a) => a.id === c.assetId)?.half?.part === part).sort((a, b) => a.start - b.start)
  const places = (all: readonly Clip[]): number[][] => all.map(({ start, duration, inPoint }) => [start, duration, inPoint])

  it('it is played again as it was, and there is nothing to build', () => {
    const on = pressed(p)
    const both = split(on)
    for (const part of ['vocals', 'music'] as const) {
      expect(places(half(both, part)), part).toEqual(places([song(on), ...times(on)]))
      expect(half(both, part).map((c) => c.fadeOut), part).toEqual([undefined, ...times(on).map((c) => c.fadeOut)])
      expect(half(both, part).some((c) => c.muted), part).toBe(false)
    }
    expect(both.clips.filter((c) => c.assetId === 'song').every((c) => c.muted)).toBe(true)
    expect(planned(both)).toMatchObject({ problem: NOTHING_CHANGED, song: { plays: 'again' } })
    const cleared = clearPosters(both)
    expect([half(cleared, 'music'), half(cleared, 'vocals')].map(places)).toEqual([[[0, 300, 0]], [[0, 300, 0]]])
  })

  it('it is played again though something lies behind the original, which nobody hears', () => {
    const both = split(p)
    const got = pressed({ ...both, assets: [...both.assets, audio('bell', 2)], clips: [...both.clips, clip('bell-1', 'a1', 310, 60, { assetId: 'bell' })] })
    expect(clipEnd(half(got, 'music').at(-1)!)).toBe(lastEnd(got))
    expect(places(half(got, 'vocals'))).toEqual(places(half(got, 'music')))
    expect(places(got.clips.filter((c) => c.assetId === 'song'))).toEqual([[0, 300, 0]])
  })

  it('one that was ended with the posters goes on with them when there are more', () => {
    const long = { ...change(p, 'song-1', { duration: 1800 }), assets: p.assets.map((a) => (a.id === 'song' ? { ...a, durationFrames: 1800 } : a)) }
    const few = pressed({ ...long, posters: { ...long.posters!, words: LINES.slice(0, 2).join('\n'), lines: long.posters!.lines.slice(0, 2) } }, null)
    const both = split(few, 60)
    const more = pressed({ ...both, posters: { ...both.posters!, words: WORDS, lines: IDS.map((id) => both.posters!.lines.find((l) => l.id === id) ?? { id }) } }, null)
    expect(lastEnd(more)).toBeGreaterThan(lastEnd(few))
    for (const part of ['vocals', 'music'] as const) expect(places(half(more, part)), part).toEqual([[0, lastEnd(more), 0]])
    expect(half(clearPosters(more), 'music').map((c) => [c.duration, c.fadeOut])).toEqual([[1800, undefined]])
  })
})

describe('in a project’s file', () => {
  it('it is what it was, at another frame rate too, and a wish that is none is gone', () => {
    const on = pressed(withSong(project(WORDS)))
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(on)))).project
    expect(back.clips.filter(isAgain)).toEqual(times(on))
    for (const fps of [24, 60, 25]) expect(planned(convertFrameRate(on, fps)).problem, `${fps}`).toBe(NOTHING_CHANGED)
    const wish = (songOnce: unknown): unknown => deserializeProject(JSON.parse(JSON.stringify(serializeProject({ ...on, posters: { ...on.posters!, songOnce } } as Project)))).project.posters!.songOnce
    expect([true, 'yes', 1, null].map(wish)).toEqual([true, undefined, undefined, undefined])
  })

  it('called a voice, it is no song any more: the next Build takes its times away', () => {
    const on = pressed(withSong(project(WORDS)))
    expect(times(pressed(withNamed(on, 'song', 'voice')!))).toEqual([])
  })
})
