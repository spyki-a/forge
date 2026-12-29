import { describe, expect, it } from 'vitest'
import { detachAudio } from '../src/shared/edit/recipes'
import { filesToHear, goneBefore, pausesLocked, pausesOf, SECOND_LOCKED, SECOND_RAMP, TALK_LOCKED, withoutPauses, type Goes } from '../src/shared/posters/pauses'
import { wordsHeard } from '../src/shared/posters/heard'
import { talkClips } from '../src/shared/posters/talk'
import { sourceFrameAt, withClipSpeed } from '../src/shared/render/speed'
import { addTrack, clipEnd, crossfadeAt, freezeFrame, projectDuration, splitClip, type Clip, type MediaAsset, type Project } from '../src/shared/timeline'
import { clip, frozen, photo } from './fixtures/posters/laid'
import { filmedWithPauses, laidOnEachOther, pausedAt, plays, saidWithPauses, WITH_PAUSES, wordsLost, type Said } from './fixtures/posters/pauses'

/*
 * The long pauses of a talk on the timeline, and the project without them
 * (src/shared/posters/pauses.ts), on a made-up talk whose transcript is wrong
 * about the words round every pause. Where a file is quiet: levels.test.ts.
 */

const FPS = 30
/** The pauses of the script that are worth a cut: at its start, six in it, and at its end. After "now." one of .8 s is hardly longer than the rest that is left at the end of a sentence. */
const LONG = [1.8, 1.2, 0.9, 1.6, 1.4, 1.1, 1.3, 1.0]
/** What is left of each: more where a sentence ends. */
const LEFT = [0.35, 0.55, 0.35, 0.55, 0.55, 0.35, 0.55, 0.35]
const film = (): ReturnType<typeof filmedWithPauses> => filmedWithPauses()
/** How loud a song is: its notes die away, two a second. */
const SONG = Uint8Array.from({ length: 300_000 }, (_, i) => 60 + (i % 50))
/** As the press does it. */
function cut(p: Project, heard: ReadonlyMap<string, Uint8Array>): { goes: readonly Goes[]; after: Project; stayed: number; playsOn: boolean } {
  const levels = new Map([['tune', SONG], ...heard])
  const is = pausesOf(p, levels)
  const { project: after, stayed, playsOn } = withoutPauses(frozen(p), is)
  return { goes: is.goes, after, stayed, playsOn }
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
    expect(Math.abs(seconds(goes) - LONG.reduce((a, b, i) => a + b - LEFT[i] - 0.02, 0))).toBeLessThan(0.3)
    // Word for word: about a third of a second between each of them and the next, over half a one where a sentence ends.
    for (const [i, { from, to }] of goes.entries()) {
      const [before, next] = [said.voice.findLast((w) => w.to / 1000 <= from / FPS + 0.01), said.voice.find((w) => w.from / 1000 >= to / FPS - 0.01)]
      const [after, ahead] = [before ? from / FPS - before.to / 1000 : 0, next ? next.from / 1000 - to / FPS : 0]
      expect(after + ahead).toBeGreaterThanOrEqual(LEFT[i] - 0.02)
      expect(after + ahead).toBeLessThan(LEFT[i] + 0.09)
      if (before && next) expect(Math.abs(ahead - 0.22)).toBeLessThan(0.04)
    }
  })

  it('are none after they are cut', () => {
    for (const fps of [30, 29.97, 25, 23.976, 60]) {
      const { p, levels } = filmedWithPauses({ fps })
      const { goes, after } = cut(p, levels)
      expect(goes).toHaveLength(LONG.length)
      expect(pausesOf(after, levels).goes).toEqual([])
      expect(withoutPauses(after, { goes: [] }).project).toBe(after)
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
    expect(at(2)).toBe(LONG.filter((s, i) => s / 2 >= 0.7 && s / 2 - LEFT[i] >= 0.3).length)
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

  it('and every word is heard where it is said: one before a pause is not what the transcript has of it behind the cut', () => {
    let seed = 11
    const r = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 8) / 0x7fffff
    for (let n = 0; n < 8; n++) {
      const { p, said, levels } = filmedWithPauses(n === 0 ? {} : { script: pausedAt(WITH_PAUSES.replace(/\|\S+ ?/g, '').trim(), r) })
      const { after } = cut(p, levels)
      const [clips, words] = [plays(after), wordsHeard(talkClips(after), after.transcripts, FPS, after.talk?.pauses)]
      expect(words.map((w) => w.text)).toEqual(said.voice.map((v) => v.text))
      said.voice.forEach(({ text, from, to }, i) => {
        const c = clips.find((one) => sourceFrameAt(one, one.start) <= (from / 1000) * FPS + 1 && sourceFrameAt(one, clipEnd(one)) > (from / 1000) * FPS)!
        const [begins, ends] = [from, to].map((ms) => c.start + (ms / 1000) * FPS - c.inPoint)
        expect(words[i].at < ends && words[i].to > begins, `${n}: ${text}`).toBe(true)
      })
    }
  })

  it('at another speed too, and a cut puts no picture off', () => {
    const { p, said, levels } = film()
    for (const [name, one] of [['twice', withClipSpeed(p, 'talk', 2)], ['a half', withClipSpeed(p, 'talk', 0.5)], ['1.3', withClipSpeed(p, 'talk', 1.3)]] as const) {
      const { goes, after } = cut(one, levels)
      expect(goes.length, name).toBeGreaterThanOrEqual(name === 'twice' ? 1 : 3)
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

  it('keeps what is drawn at its end at its end, and what is drawn in the middle on its word', () => {
    const { p, said, levels } = film()
    const [from, second, until] = [8, 16, 24].map((n) => says(p, said, n))
    const long = until - from
    const keys = [{ frame: 0, value: 0 }, { frame: 10, value: 1 }, { frame: second - from, value: 0.5 }, { frame: long - 10, value: 1 }, { frame: long - 1, value: 0 }]
    const { p: one } = over(p, [{ id: 'title', start: from, duration: long, keyframes: { opacity: keys }, path: [{ frame: 0, x: 0, y: 0 }, { frame: long - 1, x: 0.2, y: 0 }] as Clip['path'] }])
    const title = cut(one, levels).after.clips.find((c) => c.id === 'title')!
    expect(title.duration).toBeLessThan(long - 20)
    expect(title.keyframes!.opacity!.map((k) => [k.frame, k.value])).toEqual([[0, 0], [10, 1], [says(cut(one, levels).after, said, 16) - title.start, 0.5], [title.duration - 10, 1], [title.duration - 1, 0]])
    expect(title.path!.map((k) => k.frame)).toEqual([0, title.duration - 1])
  })

  it('has the sound that was lifted off it with it', () => {
    const { p, said, levels } = film()
    const { p: one } = over(p, [{ id: 'guests', assetId: 'guests', start: says(p, said, 20), duration: 90 }], { assets: [video('guests')] })
    const lifted = detachAudio(one, 'guests')
    if (!lifted.ok) throw new Error('no sound lifted')
    const { after, stayed } = cut(lifted.project, new Map([...levels, ['guests', SONG]]))
    const [picture, sound] = ['guests', lifted.audioClipId].map((id) => after.clips.find((c) => c.id === id)!)
    expect(picture.start).toBe(says(after, said, 20))
    expect([sound.start, sound.duration, sound.inPoint, stayed]).toEqual([picture.start, picture.duration, picture.inPoint, 0])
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

  it('one that would only begin after the picture goes with it, whole', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const alone = cut(under(p, [{ start: end - 40, duration: 30 }]).p, levels)
    expect([clipEnd(songs(alone.after)[0]), songs(alone.after)[0].duration, alone.stayed]).toEqual([projectDuration(alone.after), 30, 0])
    expect(projectDuration(alone.after)).toBe(clipEnd(plays(alone.after).at(-1)!))
    // With a song before it on its track that one makes room.
    const behind = cut(under(p, [{ start: 0, duration: end - 60 }, { start: end - 40, duration: 30 }]).p, levels)
    const picture = clipEnd(plays(behind.after).at(-1)!)
    expect([songs(behind.after).map((c) => [c.start, clipEnd(c)]), behind.stayed, projectDuration(behind.after)]).toEqual([[[0, picture - 30], [picture - 30, picture]], 0, picture])
  })

  it('that began with what follows the talk goes with that, at its whole length', () => {
    const { p, levels } = film()
    const [end, v1] = [clipEnd(p.clips[0]), p.clips[0].trackId]
    const photos = { ...p, clips: [...p.clips, ...Array.from({ length: 12 }, (_, i) => clip(`photo-${i}`, v1, end + i * 45, 45, { assetId: 'bust' }))] }
    for (const [name, more] of [['by itself', []], ['behind one under the talk', [{ start: 0, duration: end }]], ['behind one that was over before', [{ start: 0, duration: end - 60 }]]] as const) {
      const { after, stayed } = cut(under(photos, [...more, { start: end, duration: 540, fadeOut: 30 }]).p, levels)
      const all = songs(after)
      const last = all.at(-1)!
      expect([last.start, last.duration, last.fadeOut], name).toEqual([after.clips.find((c) => c.id === 'photo-0')!.start, 540, 30])
      expect([projectDuration(after), stayed, laidOnEachOther(p, after)], name).toEqual([clipEnd(last), 0, []])
      if (more.length > 0) expect(clipEnd(all[0]), name).toBe(last.start)
    }
  })

  it('a second one that goes on from the first begins with its words and ends the first: no hole, and none over black', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const two = under(p, [{ start: 0, duration: end - 100 }]).p
    // On the track of the first one, and on one of its own.
    const track = two.clips.find((c) => c.id === 'song-0')!.trackId
    for (const q of [{ ...two, clips: [...two.clips, clip('next', track, end - 100, 100, { assetId: 'tune' })] }, over(two, [{ id: 'next', assetId: 'tune', start: end - 100, duration: 100 }], { kind: 'audio' }).p]) {
      const { goes, after, stayed } = cut(q, levels)
      const [first, next] = songs(after)
      const picture = clipEnd(plays(after).at(-1)!)
      expect([first.start, clipEnd(first), next.start, clipEnd(next)]).toEqual([0, next.start, goneBefore(goes, end - 100), picture])
      expect([first.fadeOut, stayed, projectDuration(after)]).toEqual([18, 0, picture])
    }
  })

  it('and one that begins earlier stays, and so does the first: it goes only with one that went', () => {
    const { p, said, levels } = film()
    const end = clipEnd(p.clips[0])
    const two = under(p, [{ start: 0, duration: 400 }, { start: 400, duration: end - 400 }]).p
    const { after, stayed } = cut(two, levels)
    expect([songs(after).map((c) => [c.start, clipEnd(c)]), stayed]).toEqual([[[0, 400], [400, clipEnd(plays(after).at(-1)!)]], 1])
    // The first one begins with a photo between two halves of the talk, and goes with it.
    const [first, second] = splitClip(p.clips[0], Math.round((said.voice[24].from / 1000) * FPS))!
    const between = { ...p, clips: [first, clip('photo', first.trackId, clipEnd(first), 60, { assetId: 'bust' }), { ...second, start: second.start + 60 }] }
    const photo = clipEnd(first)
    const { goes, after: went } = cut(under(between, [{ start: photo, duration: 150 }, { start: photo + 150, duration: 200 }]).p, levels)
    const start = goneBefore(goes, photo)
    expect(start).toBeLessThan(photo)
    expect(songs(went).map((c) => c.start)).toEqual([start, goneBefore(goes, photo + 150)])
    expect(clipEnd(songs(went)[0])).toBe(songs(went)[1].start)
  })

  it('on a locked track is left, and that it plays on after the picture is said', () => {
    const { p, levels } = film()
    const end = clipEnd(p.clips[0])
    const { p: one } = under(p, [{ start: 0, duration: end }], true)
    const { after, playsOn, stayed } = cut(one, levels)
    expect([songs(after), playsOn, stayed]).toEqual([songs(one), true, 0])
    const short = cut(under(p, [{ start: 0, duration: 200 }], true).p, levels)
    expect([short.playsOn, short.stayed]).toEqual([false, 0])
    // One that nobody hears is on nobody's ears.
    expect(cut(under(p, [{ start: 0, duration: end, muted: true }], true).p, levels).playsOn).toBe(false)
  })

  it('and wherever sounds lay, none is over black that was not, none lies on another, and none is lost', () => {
    let seed = 3
    const r = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 8) / 0x7fffff
    const { p, levels } = film()
    const [end, v1] = [clipEnd(p.clips[0]), p.clips[0].trackId]
    for (let n = 0; n < 200; n++) {
      let q: Project = r() < 0.5 ? p : { ...p, clips: [...p.clips, clip('photo', v1, end, 200, { assetId: 'bust' })] }
      for (let track = 0; track < 2; track++) {
        const own: Partial<Clip>[] = []
        for (let at = Math.floor(r() * 300); at < end + 200; ) {
          const duration = r() < 0.4 ? 8 + Math.floor(r() * 30) : 60 + Math.floor(r() * 700)
          own.push({ id: `${track}-${own.length}`, assetId: 'tune', start: at, duration })
          at += duration + (r() < 0.6 ? 0 : Math.floor(r() * 200))
        }
        q = over(q, own, { kind: 'audio', assets: track === 0 ? [song('tune')] : [] }).p
      }
      const { after } = cut(q, levels)
      const over_ = (one: Project): number => {
        const picture = Math.max(...one.clips.filter((c) => c.trackId === v1).map(clipEnd))
        return Math.max(0, ...songs(one).map(clipEnd)) - picture
      }
      expect(Math.max(0, over_(after)), `${n}`).toBeLessThanOrEqual(Math.max(0, over_(q)))
      expect([laidOnEachOther(q, after), songs(after).length], `${n}`).toEqual([[], songs(q).length])
      // Whole where it is short, and heard at all where it is long.
      for (const c of songs(after)) expect(c.duration, `${n} ${c.id}`).toBeGreaterThanOrEqual(Math.min(30, q.clips.find((o) => o.id === c.id)!.duration))
    }
  })
})

describe('another recording of the talk', () => {
  /** The same moment heard by something else: later, quieter, in a louder room, and with a noise of its own. */
  const heardBy = (levels: Uint8Array, later: number, more: (i: number) => number = () => 255): Uint8Array =>
    Uint8Array.from({ length: levels.length + 200 }, (_, i) => Math.min(more(i), 118 + (i % 3), (levels[i - later] ?? 132) + 14 + ((i * 7) % 5)))
  const mic = song('mic')
  const beside = (p: Project, more: Partial<Clip> = {}, how: Parameters<typeof over>[2] = {}): Project => over(p, [{ id: 'mic', assetId: 'mic', start: 0, duration: clipEnd(p.clips[0]), ...more }], { kind: 'audio', assets: [mic], ...how }).p
  /** By how many frames of its file it is off the picture, on each frame where both are. */
  const off = (p: Project, asset: string): number[] => {
    const [talk, other] = [plays(p), plays(p, asset)]
    return [...new Set(other.flatMap((c) => Array.from({ length: c.duration }, (_, i) => c.start + i).flatMap((at) => {
      const under = talk.find((t) => at >= t.start && at < clipEnd(t))
      return under ? [sourceFrameAt(c, at) - sourceFrameAt(under, at)] : []
    })))]
  }

  it('is cut with it, so that voice and lips stay together to the end', () => {
    const { p, said, levels } = film()
    const mics = (later: number): Map<string, Uint8Array> => new Map([...levels, ['mic', heardBy(levels.get('film')!, later)]])
    for (const [name, one, both = mics(12)] of [['heard', beside(p)], ['put there four frames in', beside(p, { start: 4 })], ['its sound off', beside(p, { muted: true })], ['on a picture track', beside(p, {}, { kind: 'video', assets: [video('mic')] })], ['switched on three seconds before', beside(p, { inPoint: 90 }), mics(312)]] as [string, Project, Map<string, Uint8Array>?][]) {
      const { goes, after, stayed } = cut(one, both)
      // Four frames later its pauses are, and only what is quiet in both goes.
      expect(goes.length, name).toBe(one.clips.find((c) => c.id === 'mic')!.start === 0 ? LONG.length : 6)
      expect([off(after, 'mic'), stayed], name).toEqual([off(one, 'mic'), 0])
      expect(plays(after, 'mic').length, name).toBeGreaterThan(4)
      // Not a word of it either: it says each .12 s later.
      const later = one.clips.find((c) => c.id === 'mic')!.inPoint > 0 ? 3120 : 120
      expect(wordsLost(one, after, { ...said, voice: said.voice.map((w) => ({ ...w, from: w.from + later, to: w.to + later })) }, 'mic'), name).toEqual([])
    }
  })

  it('a second camera that is seen for two stretches says there what is heard', () => {
    const { p, levels } = film()
    const both = new Map([...levels, ['cam', heardBy(levels.get('film')!, 0)]])
    const { p: one } = over(p, [{ id: 'b1', assetId: 'cam', start: 150, duration: 330, inPoint: 150, muted: true }, { id: 'b2', assetId: 'cam', start: 700, duration: 300, inPoint: 700, muted: true }], { assets: [video('cam')] })
    const { after, stayed } = cut(one, both)
    expect([off(one, 'cam'), off(after, 'cam'), stayed]).toEqual([[0], [0], 0])
  })

  it('of a sentence somebody beside it whispers in a pause nothing is cut while it is heard', () => {
    const { p, levels } = film()
    const { goes } = pausesOf(p, levels)
    const middle = Math.round(((goes[3].from + goes[3].to) / 2 / FPS) * 100)
    const both = new Map([...levels, ['mic', heardBy(levels.get('film')!, 0, (i) => (Math.abs(i - middle) < 25 ? 104 : 255))]])
    const at = (more: Partial<Clip>): number => cut(beside(p, more), both).goes.filter((g) => g.from < goes[3].to && g.to > goes[3].from).length
    expect([at({}), at({ muted: true })]).toEqual([0, 1])
  })

  it('is no song, no voice in one, no other talk, and not the music that was in the room', () => {
    const { p, levels } = film()
    const talk = levels.get('film')!
    const other = saidWithPauses('other', '|0.9 The light was gone before we had the ring. |0.6 We drove for four hours |1.4 and nobody said a word. We made it. |1.1 Then the rain came and we danced in it until two.').levels
    const louder = (a: number, b: number): number => -Math.round(20 * Math.log10(10 ** (-a / 20) + 10 ** (-b / 20)))
    const things: [string, Uint8Array, Uint8Array][] = [
      ['a song', talk, SONG], ['another talk', talk, Uint8Array.from({ length: 6000 }, (_, i) => other[i % other.length])], ['a voice in a song', talk, SONG.map((v, i) => louder(v, other[i % other.length]))],
      // The song is 8 dB under the voice.
      ['the song of the room', talk.map((v, i) => louder(v, 90 + (i % 50))), SONG.map((v) => v + 30)]
    ]
    for (const [name, film_, heard] of things) {
      const one = beside(p)
      const is = pausesOf(one, new Map([['film', film_], ['mic', heard]]))
      expect([is.along, is.unsure, is.stuck], name).toEqual([undefined, undefined, undefined])
      const after = withoutPauses(one, { ...is, goes: pausesOf(p, levels).goes })
      expect([plays(after.project, 'mic').map((c) => c.start), after.stayed], name).toEqual([[0], 0])
    }
  })

  it('that cannot be cut stops the press, with the reason', () => {
    const { p, levels } = film()
    const both = new Map([...levels, ['mic', heardBy(levels.get('film')!, 0)]])
    const why = (one: Project): string | undefined => pausesOf(one, both).stuck
    expect(why(beside(p))).toBeUndefined()
    expect(why(beside(p, {}, { locked: true }))).toBe(SECOND_LOCKED)
    // It is over before the first cut: nothing changes under the lock.
    const late = filmedWithPauses({ script: '|0.2 I shot a wedding in Goa last year and |1.4 everything was perfect until the very end.' })
    const heard = new Map([...late.levels, ['mic', heardBy(late.levels.get('film')!, 0)]])
    expect([80, 130].map((duration) => pausesOf(beside(late.p, { duration }, { locked: true }), heard).stuck)).toEqual([undefined, SECOND_LOCKED])
    expect(why(beside(p, { ramp: { from: 1, to: 1.5 } }, { kind: 'video', assets: [video('mic')] }))).toBe(SECOND_RAMP)
    // One frame of it has no lips: it goes with its words like any other picture.
    const held = beside(p, { hold: true, start: 200, duration: 200, inPoint: 200 }, { kind: 'video', assets: [video('mic')] })
    expect([why(held), pausesOf(held, both).along]).toEqual([undefined, undefined])
    expect(cut(held, both).after.clips.find((c) => c.id === 'mic')!.start).toBeLessThan(200)
  })

  it('that cannot be heard is told of, and so is one that goes with the talk only here and there', () => {
    const { p, levels } = film()
    expect(cut(beside(p), levels).stayed).toBe(1)
    // Not where no cut goes through it.
    expect(cut(beside(p, { start: 60, duration: 30, inPoint: 60 }), levels).stayed).toBe(1)
    // Two pieces of the talk were taken out by hand, and the recorder was left as it was.
    const [first, rest] = splitClip(p.clips[0], 200)!
    const [, second] = splitClip(rest, 330)!
    const [third, last] = splitClip(second, 700)!
    const cuts = { ...p, clips: [first, { ...third, id: 'two', start: 200 }, { ...splitClip(last, 790)![1], id: 'three', start: 200 + third.duration }] }
    const both = new Map([...levels, ['mic', heardBy(levels.get('film')!, 0)]])
    const one = beside(cuts, { duration: 900 })
    const is = pausesOf(one, both)
    expect([is.along, is.unsure]).toEqual([undefined, new Set(['mic'])])
    const { after, stayed } = cut(one, both)
    expect([plays(after, 'mic').length, stayed]).toEqual([1, 1])
  })

  it('is looked for in what is long enough to be one, and nowhere else', () => {
    const { p } = film()
    expect(filesToHear(p)).toEqual({ talk: ['film'], beside: [] })
    expect(filesToHear(beside(p))).toEqual({ talk: ['film'], beside: ['mic'] })
    const ding = { ...song('ding'), durationFrames: 40 }
    expect(filesToHear(over(p, [{ assetId: 'ding' }, { start: 60 }], { kind: 'audio', assets: [ding] }).p).beside).toEqual([])
    expect(filesToHear(beside(p, { start: clipEnd(p.clips[0]) })).beside).toEqual([])
    expect(filesToHear(beside(p, {}, { assets: [{ ...mic, library: true }] })).beside).toEqual([])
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
    const again = withoutPauses(after, { goes: [{ from: 30, to: 40 }] }).project.talk!.pauses!
    expect([again.length, again.every((one, i) => i === 0 || one.from > again[i - 1].to)]).toEqual([goes.length + 1, true])
    // Beside an end that is there it is made longer.
    const { from } = pauses![1]
    const longer = withoutPauses(after, { goes: [{ from: plays(after)[1].start - 5, to: plays(after)[1].start }] }).project.talk!.pauses!
    expect([longer.length, longer[1].from < from - 100]).toEqual([goes.length, true])
  })
})
