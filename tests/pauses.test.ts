import { describe, expect, it } from 'vitest'
import { detachAudio } from '../src/shared/edit/recipes'
import { goneBefore, pausesLocked, pausesOf, TALK_LOCKED, withoutPauses, type Goes } from '../src/shared/posters/pauses'
import { wordsHeard } from '../src/shared/posters/heard'
import { talkClips } from '../src/shared/posters/talk'
import { sourceFrameAt, withClipSpeed } from '../src/shared/render/speed'
import { addTrack, clipEnd, crossfadeAt, freezeFrame, projectDuration, splitClip, type Clip, type MediaAsset, type Project } from '../src/shared/timeline'
import { clip, frozen, photo } from './fixtures/posters/laid'
import { filmedWithPauses, laidOnEachOther, plays, saidWithPauses, wordsLost, type Said } from './fixtures/posters/pauses'

/*
 * The long pauses of a talk on the timeline, and the project without them
 * (src/shared/posters/pauses.ts), on a made-up talk whose transcript is wrong
 * about the words round every pause. Where a file is quiet: levels.test.ts.
 */

const FPS = 30
/** The pauses of the script that are long: at its start, seven in it, and at its end. */
const LONG = [1.8, 1.2, 0.9, 1.6, 0.8, 1.4, 1.1, 1.3, 1.0]
const film = (): ReturnType<typeof filmedWithPauses> => filmedWithPauses()
/** As the press does it. */
function cut(p: Project, levels: ReadonlyMap<string, Uint8Array>): { goes: readonly Goes[]; after: Project; stayed: number } {
  const { goes } = pausesOf(p, levels)
  const { project: after, stayed } = withoutPauses(frozen(p), goes)
  return { goes, after, stayed }
}
const seconds = (goes: readonly Goes[], fps = FPS): number => goes.reduce((n, g) => n + g.to - g.from, 0) / fps
const texts = (p: Project): string => wordsHeard(talkClips(p), p.transcripts, p.settings.fps, p.talk?.pauses).map((w) => w.text).join(' ')
const video = (id: string, name = id): MediaAsset => ({ ...photo(id), path: `/films/${id}.mp4`, name, kind: 'video', durationFrames: 9000, fps: 30, hasAudio: true })
const song = (id: string): MediaAsset => ({ ...photo(id), path: `/songs/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: 90_000, width: null, height: null, hasVideo: false, hasAudio: true })
/** With this on a track of its own: a picture on the highest, a sound on the lowest. */
function over(p: Project, clips: Partial<Clip>[], { kind = 'video' as 'video' | 'audio', assets = [] as MediaAsset[], locked = false } = {}): { p: Project; track: string } {
  const grown = addTrack(p, kind)
  const track = grown.tracks.find((t) => !p.tracks.includes(t))!.id
  return {
    p: { ...grown, tracks: grown.tracks.map((t) => (t.id === track ? { ...t, locked } : t)), assets: [...grown.assets, ...assets], clips: [...grown.clips, ...clips.map((c, i) => clip(c.id ?? `over-${i}`, track, c.start ?? 0, c.duration ?? 30, { assetId: 'bust', ...c }))] },
    track
  }
}
/** The pieces lie one behind the other from the first to the last. */
const inOneRow = (clips: readonly Clip[]): boolean => clips.every((c, i) => i === 0 || c.start === clipEnd(clips[i - 1]))

describe('the long pauses of a talk', () => {
  it('are those of the sound, at its start and its end too, and not what the transcript says', () => {
    const { p, said, levels } = film()
    const { goes, loud } = pausesOf(p, levels)
    expect(loud).toBe(false)
    expect(goes).toHaveLength(LONG.length)
    // The half second and the quarter ones stay.
    expect(Math.abs(seconds(goes) - LONG.reduce((a, b) => a + b - 0.37, 0))).toBeLessThan(0.3)
    // Word for word: about a third of a second between each of them and the next, and most of that before the next.
    for (const { from, to } of goes) {
      const [before, next] = [said.voice.findLast((w) => w.to / 1000 <= from / FPS + 0.01), said.voice.find((w) => w.from / 1000 >= to / FPS - 0.01)]
      const [after, ahead] = [before ? from / FPS - before.to / 1000 : 0, next ? next.from / 1000 - to / FPS : 0]
      expect(after + ahead).toBeGreaterThanOrEqual(0.33)
      expect(after + ahead).toBeLessThan(0.44)
      if (before && next) expect(ahead).toBeGreaterThan(after - 0.01)
    }
  })

  it('are none after they are cut', () => {
    for (const fps of [30, 29.97, 25, 23.976, 60]) {
      const { p, levels } = filmedWithPauses({ fps })
      const { goes, after } = cut(p, levels)
      expect(goes).toHaveLength(LONG.length)
      expect(pausesOf(after, levels).goes).toEqual([])
      expect(withoutPauses(after, []).project).toBe(after)
    }
  })

  it('are none where nothing of the talk is heard, where nobody has listened, and where the room is too loud to tell', () => {
    const { p, levels } = film()
    expect(pausesOf({ ...p, clips: p.clips.map((c) => ({ ...c, muted: true })) }, levels)).toEqual({ goes: [], loud: false })
    expect(pausesOf(p, new Map())).toEqual({ goes: [], loud: false })
    expect(pausesOf(p, new Map([['film', levels.get('film')!.map((v) => Math.min(v, 90))]]))).toEqual({ goes: [], loud: true })
  })

  it('are as long as they are heard: at twice the speed fewer, at half of it more', () => {
    const { p, levels } = film()
    const at = (speed: number): number => pausesOf(withClipSpeed(p, 'talk', speed), levels).goes.length
    expect(at(2)).toBe(LONG.filter((s) => s >= 1.4).length)
    expect(at(0.5)).toBeGreaterThan(LONG.length)
  })

  it('are none in a stretch that is not heard: one that was muted, and one on a ramp, which has no sound', () => {
    const { p, levels } = film()
    const { goes } = pausesOf(p, levels)
    const [left, right] = splitClip(p.clips[0], goes[2].to + 15)!
    for (const quiet of [{ muted: true }, { ramp: { from: 0.8, to: 1.2 } }] as Partial<Clip>[]) {
      const one = { ...p, clips: [left, { ...right, id: 'right', ...quiet }] }
      expect(pausesOf(one, levels).goes).toEqual(goes.slice(0, 3))
      // And it is as long as it was, behind what was cut.
      const after = cut(one, levels).after.clips.find((c) => c.id === 'right')!
      expect([after.duration, after.inPoint, after.start]).toEqual([right.duration, right.inPoint, goneBefore(goes.slice(0, 3), right.start)])
    }
  })

  it('that somebody laid something into are left alone, for that is there', () => {
    const { p, said, levels } = film()
    const { goes } = pausesOf(p, levels)
    const [, one] = goes
    // A sticker of a third of a second in the middle of it, and one that is there for the words round it.
    const stick = (start: number, duration: number): number => pausesOf(over(p, [{ start, duration }]).p, levels).goes.length
    expect(stick(one.from + 2, 10)).toBe(goes.length - 1)
    expect(stick(one.from - 3, one.to - one.from + 6)).toBe(goes.length - 1)
    expect(stick(one.from - 30, one.to - one.from + 60)).toBe(goes.length)
    // Nor is one picture's change into another cut.
    const two = over(p, [{ start: 0, duration: one.from + 12 }, { start: one.from + 4, duration: 200, transitionIn: { id: 'dissolve', durationFrames: 8 } }]).p
    expect(pausesOf(two, levels).goes).toHaveLength(goes.length - 1)
    expect(said.voice.length).toBeGreaterThan(50)
  })
})

describe('the talk without them', () => {
  it('has every word whole, in one row of pieces, and is as much shorter as was said', () => {
    for (const fps of [30, 29.97, 25, 23.976, 60]) {
      const { p, said, levels } = filmedWithPauses({ fps })
      const { goes, after } = cut(p, levels)
      expect(wordsLost(p, after, said), `${fps}`).toEqual([])
      const pieces = plays(after)
      expect([pieces.length, pieces[0].start, inOneRow(pieces)]).toEqual([goes.length - 1, 0, true])
      expect(projectDuration(p) - projectDuration(after)).toBe(goes.reduce((n, g) => n + g.to - g.from, 0))
      // Each piece shows on its first frame what was seen there, and the first of them is the clip that was there.
      for (const c of pieces) expect(goneBefore(goes, sourceFrameAt(c, c.start))).toBe(c.start)
      expect(pieces[0].id).toBe('talk')
      expect(new Set(after.clips.map((c) => c.id)).size).toBe(after.clips.length)
      expect(texts(after)).toBe(texts(p))
    }
  })

  it('at another speed too, and a cut puts no picture off', () => {
    const { p, said, levels } = film()
    for (const [name, one] of [['twice', withClipSpeed(p, 'talk', 2)], ['a half', withClipSpeed(p, 'talk', 0.5)], ['1.3', withClipSpeed(p, 'talk', 1.3)]] as const) {
      const { goes, after } = cut(one, levels)
      expect(goes.length, name).toBeGreaterThanOrEqual(3)
      expect(wordsLost(one, after, said), name).toEqual([])
      expect(inOneRow(plays(after)), name).toBe(true)
      expect(texts(after), name).toBe(texts(one))
      const back = (frame: number): number => goes.reduce((at, g) => (at >= g.from ? at + g.to - g.from : at), frame)
      const [was] = plays(one)
      for (const c of plays(after)) for (const at of [c.start, clipEnd(c) - 1]) expect(Math.abs(sourceFrameAt(c, at) - sourceFrameAt(was, back(at))), `${name} at ${at}`).toBeLessThanOrEqual(2)
      expect(pausesOf(after, levels).goes, name).toEqual([])
    }
  })

  it('keeps its lifted sound with its lips, piece for piece', () => {
    const { p, levels } = film()
    const lifted = detachAudio(p, 'talk')
    if (!lifted.ok) throw new Error('no sound lifted')
    const { after, goes, stayed } = cut(lifted.project, levels)
    const track = after.clips.find((c) => c.id === lifted.audioClipId)!.trackId
    const [picture, sound] = [plays(after, 'film', p.clips[0].trackId), plays(after, 'film', track)]
    expect(goes).toHaveLength(LONG.length)
    expect(sound.map((c) => [c.start, c.duration, c.inPoint])).toEqual(picture.map((c) => [c.start, c.duration, c.inPoint]))
    expect([stayed, picture.every((c) => c.audioDetached)]).toEqual([0, true])
  })

  it('has the halves its sound was split into with its lips as well', () => {
    const { p, levels } = film()
    const half = (part: 'vocals' | 'music'): MediaAsset => ({ ...song(part), durationFrames: p.clips[0].duration - 30, half: { of: 'film', part, fromMs: 1000 } })
    const split = { ...p, clips: p.clips.map((c) => ({ ...c, audioDetached: true })) }
    const one = over(split, [{ id: 'v', assetId: 'vocals', start: 30, duration: p.clips[0].duration - 30 }], { kind: 'audio', assets: [half('vocals')] })
    const two = over(one.p, [{ id: 'm', assetId: 'music', start: 30, duration: p.clips[0].duration - 30 }], { kind: 'audio', assets: [half('music')] })
    const { after, goes } = cut(two.p, levels)
    expect(goes).toHaveLength(LONG.length)
    const [picture, vocals, music] = [plays(after), plays(after, 'vocals'), plays(after, 'music')]
    expect(vocals.map((c) => [c.start, c.duration, c.inPoint])).toEqual(music.map((c) => [c.start, c.duration, c.inPoint]))
    for (const c of vocals) for (const at of [c.start, clipEnd(c) - 1]) {
      const seen = picture.find((o) => at >= o.start && at < clipEnd(o))!
      expect(sourceFrameAt(seen, at)).toBe(sourceFrameAt(c, at) + 30)
    }
  })

  it('with a sound that was moved against its lips loses nothing that is heard', () => {
    const { p, said, levels } = film()
    const lifted = detachAudio(p, 'talk')
    if (!lifted.ok) throw new Error('no sound lifted')
    const track = lifted.project.clips.find((c) => c.id === lifted.audioClipId)!.trackId
    const late = { ...lifted.project, clips: lifted.project.clips.map((c) => (c.id === lifted.audioClipId ? { ...c, start: 9 } : c)) }
    const { after, goes } = cut(late, levels)
    expect(goes.length).toBeGreaterThan(4)
    const sound = (q: Project): Project => ({ ...q, clips: plays(q, 'film', track) })
    expect(wordsLost(sound(late), sound(after), said)).toEqual([])
  })

  it('cut by hand before, in a pause and in a word, it is the same film', () => {
    const { p, said, levels } = film()
    const whole = cut(p, levels)
    let clips = p.clips
    // In the middle of a pause, a hair into the next one, and inside a word.
    for (const frame of [whole.goes[1].from + 8, whole.goes[3].from + 1, Math.round((said.voice[20].from / 1000) * FPS) + 3]) clips = clips.flatMap((c) => splitClip(c, frame)?.map((half, i) => (i === 0 ? half : { ...half, id: `hand-${frame}` })) ?? [c])
    const { goes, after } = cut({ ...p, clips }, levels)
    expect(goes).toEqual(whole.goes)
    const shows = (q: Project): number[] => plays(q).flatMap((c) => Array.from({ length: c.duration }, (_, i) => sourceFrameAt(c, c.start + i)))
    expect(shows(after)).toEqual(shows(whole.after))
  })

  it('two halves of a pause that a cut brought together are one, and what was cut out between them stays out', () => {
    const script = '|0.2 One two three four five six. |0.5 Seven eight nine ten. |0.5 Eleven twelve thirteen fourteen.'
    const { p, said, levels } = filmedWithPauses({ script })
    expect(pausesOf(p, levels).goes).toEqual([])
    // The four words in the middle are taken out by hand: now a rest of a second and more is heard.
    const [from, to] = [said.voice[5].to / 1000 + 0.45, said.voice[9].to / 1000 + 0.05].map((s) => Math.round(s * FPS))
    const [left, rest] = splitClip(p.clips[0], from)!
    const right = splitClip(rest, to)![1]
    const one = { ...p, clips: [left, { ...right, id: 'right', start: from }] }
    const { goes, after } = cut(one, levels)
    expect(goes).toHaveLength(1)
    expect(goes[0].from < from && goes[0].to > from).toBe(true)
    expect([texts(after), wordsLost(one, after, said), inOneRow(plays(after))]).toEqual([texts(one), [], true])
  })

  it('a crossfade and a fade of the person’s are as they were made, and a held picture stands as long', () => {
    const { p, said, levels } = film()
    const { goes } = pausesOf(p, levels)
    const middle = goes[1].from + 12
    const [left, right] = splitClip(p.clips[0], middle)!
    const faded = crossfadeAt({ ...p, clips: [left, { ...right, id: 'right' }] }, 'right', 10)
    const one = cut(faded, levels)
    // That pause is left, for the picture and the sound change in it, and all the others go.
    expect(one.goes).toHaveLength(goes.length - 1)
    const [before, after] = [faded, one.after].map((q) => {
      const next = plays(q).find((c) => c.fadeIn === 10)!
      const had = plays(q).find((c) => c !== next && clipEnd(c) > next.start && c.start < next.start)!
      return { shared: clipEnd(had) - next.start, fades: [had.fadeOut, next.fadeIn], at: [sourceFrameAt(had, next.start), sourceFrameAt(next, next.start)] }
    })
    expect(after).toEqual(before)
    expect(wordsLost(faded, one.after, said)).toEqual([])

    const held = freezeFrame(p, 'talk', goes[1].from + 12, 45)!
    const two = cut(held, levels)
    const [was, is] = [held, two.after].map((q) => q.clips.find((c) => c.hold)!)
    expect([is.duration, is.inPoint]).toEqual([was.duration, was.inPoint])
    expect(inOneRow([...plays(two.after), is].sort((a, b) => a.start - b.start))).toBe(true)
    expect(wordsLost(held, two.after, said)).toEqual([])

    const opens = cut({ ...p, clips: p.clips.map((c) => ({ ...c, fadeIn: 20, fadeOut: 15 })) }, levels).after
    expect([plays(opens)[0].fadeIn, plays(opens).at(-1)!.fadeOut, plays(opens).slice(1).some((c) => c.fadeIn), plays(opens).slice(0, -1).some((c) => c.fadeOut)]).toEqual([20, 15, false, false])
  })

  it('of two files each has the pauses of its own room, and a third one nobody talks in is not cut', () => {
    const { p, said, levels } = film()
    const other = saidWithPauses('second', '|1.5 Now to the second part of it. |1.2 It is louder there.')
    const v1 = p.clips[0].trackId
    const end = clipEnd(p.clips[0])
    const two: Project = {
      ...p, assets: [...p.assets, video('second'), video('beach')], transcripts: { ...p.transcripts, second: other.transcript },
      clips: [...p.clips, clip('sea', v1, end, 90, { assetId: 'beach', muted: true }), clip('b', v1, end + 90, Math.floor(other.seconds * FPS), { assetId: 'second' })],
      talk: { of: ['film', 'second'], look: p.posters!.look, lines: [] }
    }
    // Its room is as loud as the end of a word of the first one.
    const both = new Map([...levels, ['second', other.levels.map((v) => (v > 100 ? 90 : 40))]])
    const { goes, after } = cut(two, both)
    expect(goes).toHaveLength(LONG.length + 2)
    expect([wordsLost(two, after, said), wordsLost(two, after, other, 'second')]).toEqual([[], []])
    expect(after.clips.find((c) => c.id === 'sea')!.duration).toBe(90)
    expect(inOneRow(after.clips.filter((c) => c.trackId === v1).sort((a, b) => a.start - b.start))).toBe(true)
  })

  it('on a locked track, or with its sound on one, it is said and nothing is half done', () => {
    const { p } = film()
    const lock = (q: Project, id: string): Project => ({ ...q, tracks: q.tracks.map((t) => (t.id === id ? { ...t, locked: true } : t)) })
    expect(pausesLocked(p)).toBeNull()
    expect(pausesLocked(lock(p, p.clips[0].trackId))).toBe(TALK_LOCKED)
    const lifted = detachAudio(p, 'talk')
    if (!lifted.ok) throw new Error('no sound lifted')
    expect(pausesLocked(lock(lifted.project, lifted.project.clips.find((c) => c.id === lifted.audioClipId)!.trackId))).toBe(TALK_LOCKED)
    const song = over(p, [{}], { kind: 'audio', assets: [], locked: true })
    expect(pausesLocked(song.p)).toBeNull()
  })
})

describe('what somebody laid over the talk', () => {
  /** The frame on which this word begins to be heard. */
  const says = (p: Project, said: Said, n: number): number => {
    const ms = said.voice[n].from
    const c = plays(p).find((o) => sourceFrameAt(o, o.start) / FPS <= ms / 1000 && sourceFrameAt(o, clipEnd(o) - 1) / FPS >= ms / 1000 - 0.04)!
    return c.start + Math.round((ms / 1000) * FPS) - c.inPoint
  }

  it('begins and ends with the words it began and ended with', () => {
    const { p, said, levels } = film()
    const from = says(p, said, 8)
    const until = says(p, said, 20)
    const { p: one } = over(p, [{ id: 'cover', start: from, duration: until - from }, { id: 'last', start: says(p, said, 40), duration: 12 }])
    const { after, stayed } = cut(one, levels)
    const [cover, last] = ['cover', 'last'].map((id) => after.clips.find((c) => c.id === id)!)
    expect([cover.start, clipEnd(cover)]).toEqual([says(after, said, 8), says(after, said, 20)])
    expect([last.start, last.duration, stayed]).toEqual([says(after, said, 40), 12, 0])
    expect(cover.duration).toBeLessThan(until - from)
  })

  it('and one with its own beats has each of them on its word', () => {
    const { p, said, levels } = film()
    const [from, second, until] = [8, 16, 24].map((n) => says(p, said, n))
    const graphic = { templateId: 'list', styleId: 'clean', data: {}, seconds: (until - from) / FPS, beats: [0, (second - from) / FPS], seed: 1, version: 3 } as unknown as Clip['graphic']
    const { p: one, track } = over(over(p, [{ id: 'card', start: from, duration: until - from, graphic }]).p, [{ id: 'comes', start: from - 4, duration: 8, assetId: 'tune', forGraphic: 'card' }, { id: 'tick', start: second, duration: 5, assetId: 'tune', forGraphic: 'card' }], { kind: 'audio', assets: [song('tune')] })
    const { after, stayed } = cut(one, levels)
    const card = after.clips.find((c) => c.id === 'card')!
    expect(card.start + Math.round(card.graphic!.beats[1] * FPS)).toBe(says(after, said, 16))
    // So do its sounds.
    expect(after.clips.filter((c) => c.trackId === track).map((c) => c.start)).toEqual([card.start - 4, says(after, said, 16)])
    expect(stayed).toBe(0)
    expect([card.graphic!.version, Math.round(card.graphic!.seconds * FPS)]).toEqual([4, card.duration])
    expect(card.keyframes?.opacity?.at(-1)).toMatchObject({ frame: card.duration - 1, value: 0 })
  })

  it('on a locked track stays, and is told of', () => {
    const { p, said, levels } = film()
    const { p: one, track } = over(p, [{ id: 'early', start: 0, duration: 200 }, { id: 'late', start: says(p, said, 20), duration: 25 }], { locked: true })
    const { after, stayed } = cut(one, levels)
    expect(after.clips.filter((c) => c.trackId === track)).toEqual(one.clips.filter((c) => c.trackId === track))
    // The first one would have been shorter, the second one sooner.
    expect(stayed).toBe(2)
  })
})

describe('a song under the talk', () => {
  const under = (p: Project, more: Partial<Clip>[], locked = false): ReturnType<typeof over> => over(p, more.map((c, i) => ({ id: `song-${i}`, assetId: 'tune', ...c })), { kind: 'audio', assets: [song('tune')], locked })
  const songs = (p: Project): Clip[] => p.clips.filter((c) => c.assetId === 'tune').sort((a, b) => a.start - b.start)

  it('is not cut and does not move, and ends with the picture as it did, faded', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const { after, stayed } = cut(under(p, [{ start: 0, duration: end }]).p, levels)
    const [one, ...more] = songs(after)
    const picture = Math.max(...plays(after).map(clipEnd))
    expect([one.start, one.inPoint, clipEnd(one), one.fadeOut, more.length, stayed]).toEqual([0, 0, picture, 18, 0, 0])
    expect(projectDuration(after)).toBe(picture)
  })

  it('that played on after the picture plays on as long, one that was over before it is not touched, and its own fade stays', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const long = cut(under(p, [{ start: 0, duration: end + 60, fadeOut: 40 }]).p, levels).after
    expect(clipEnd(songs(long)[0]) - Math.max(...plays(long).map(clipEnd))).toBe(60)
    expect(songs(long)[0].fadeOut).toBe(40)
    const short = under(p, [{ start: 0, duration: 200 }]).p
    expect(songs(cut(short, levels).after)).toEqual(songs(short))
  })

  it('a sound that began among the words is told of, one before them is not', () => {
    const { p, levels } = film()
    const stayed = (start: number, more: Partial<Clip> = {}): number => cut(under(p, [{ start, duration: 30, ...more }]).p, levels).stayed
    expect([stayed(0), stayed(300), stayed(300, { muted: true })]).toEqual([0, 1, 0])
  })

  it('one that would only begin after the picture goes with it, unless something is there', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const alone = cut(under(p, [{ start: end - 40, duration: 30 }]).p, levels)
    expect([clipEnd(songs(alone.after)[0]), songs(alone.after)[0].duration, alone.stayed]).toEqual([projectDuration(alone.after), 30, 0])
    expect(projectDuration(alone.after)).toBe(clipEnd(plays(alone.after).at(-1)!))
    const behind = cut(under(p, [{ start: 0, duration: end - 60 }, { start: end - 40, duration: 30 }]).p, levels)
    expect([songs(behind.after)[1].start, behind.stayed]).toEqual([end - 40, 1])
    expect(laidOnEachOther(p, behind.after)).toEqual([])
  })
})

describe('what the press leaves in the project', () => {
  it('is where it cut the file, and more presses are one list', () => {
    const { p, levels } = film()
    const { goes, after } = cut(p, levels)
    const { pauses } = after.talk!
    expect(pauses).toHaveLength(goes.length)
    goes.forEach((g, i) => {
      expect(Math.abs(pauses![i].from - (g.from / FPS) * 1000)).toBeLessThanOrEqual(1)
      expect(Math.abs(pauses![i].to - (g.to / FPS) * 1000)).toBeLessThanOrEqual(1)
    })
    const again = withoutPauses(after, [{ from: 30, to: 40 }]).project.talk!.pauses!
    expect([again.length, again.every((one, i) => i === 0 || one.from > again[i - 1].to)]).toEqual([goes.length + 1, true])
    // Beside an end that is there it is made longer.
    const { from } = pauses![1]
    const longer = withoutPauses(after, [{ from: plays(after)[1].start - 5, to: plays(after)[1].start }]).project.talk!.pauses!
    expect([longer.length, longer[1].from < from - 100]).toEqual([goes.length, true])
  })
})
