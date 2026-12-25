import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { locateAsset } from '../src/main/imports'
import { DEFAULT_CAPTION_STYLE } from '@shared/captions/style'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import * as splitWords from '@shared/edit/splitVocals'
import {
  OWN_SOUND_OFF,
  SPLIT_ALREADY,
  SPLIT_CLIP_CHANGED,
  SPLIT_FILE_MISSING,
  SPLIT_LABEL,
  SPLIT_LANDED,
  SPLIT_MUTED,
  SPLIT_NO_SOUND,
  SPLIT_TITLE,
  correctWord,
  isHalf,
  landSplit,
  ownSoundOff,
  playingTooLine,
  quietBySplit,
  splitOffer,
  splitWindow,
  type SplitAsk,
  type SplitFiles
} from '@shared/edit/splitVocals'
import { SPLIT_NOTE, clipToRange } from '@shared/edit/clipIt'
import { detachAudio, reattachAudio } from '@shared/edit/recipes'
import { songClip } from '@shared/edit/song'
import { deserializeProject, serializeProject } from '@shared/project'
import { convertFrameRate } from '@shared/project/frameRate'
import { clearDirector, trimMusic } from '@shared/director/apply'
import { offlineAssets } from '@shared/project/relink'
import { DEFAULT_ENCODE } from '@shared/render/encode'
import { buildRenderPlan } from '@shared/render/plan'
import * as channelWords from '@shared/splitModel'
import {
  SPLIT_BUSY,
  SPLIT_CHANNELS,
  STOP_SPLIT,
  splitCancelRequest,
  splitModelRequest,
  splitNote,
  splitProgressLine,
  splitRunRequest,
  splitSizeNote
} from '@shared/splitModel'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import { MAX_TRACKS, crossfadeAt, emptyProject, lastClipEnd, projectDuration, splitClip, type Clip, type HalfPart, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'

/*
 * Split vocals and music on the project (src/shared/edit/splitVocals.ts): what
 * the item says, what lands, and how missing halves come back. That the lanes
 * SOUND as the clip did is tests/integration/splitLanes.int.test.ts.
 */

const FPS = 30
const song: MediaAsset = {
  id: 'song', path: '/Users/x/Music/song.mp3', name: 'song.mp3', kind: 'audio', durationFrames: 4668,
  width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 5_000_000
}
const video: MediaAsset = {
  ...song, id: 'video', path: '/Users/x/Movies/vows.mp4', name: 'vows.mp4', kind: 'video', durationFrames: 900,
  width: 1920, height: 1080, fps: 30, hasVideo: true
}
const hour: MediaAsset = { ...video, id: 'hour', path: '/Users/x/Movies/ceremony.mov', name: 'ceremony.mov', durationFrames: 3600 * FPS }
const photo: MediaAsset = { ...video, id: 'photo', path: '/Users/x/a.jpg', name: 'a.jpg', kind: 'image', fps: null, hasAudio: false }

const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'song', trackId: 'a1', start: 60, duration: 600, inPoint: 90, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})

const project = (clips: Clip[], over: Partial<Project> = {}): Project => ({
  ...emptyProject(),
  settings: { width: 1920, height: 1080, fps: FPS, sampleRate: 48000 },
  assets: [song, video, hour, photo],
  clips,
  ...over
})

const withTracks = (p: Project, over: Record<string, Partial<Track>>): Project => ({
  ...p,
  tracks: p.tracks.map((t) => ({ ...t, ...(over[t.id] ?? {}) }))
})

/** What main answers for one run: `n` tells one run's files from another's. */
const files = (n = 1, dir = '/Users/x/Library/Application Support/3dit/stems/'): SplitFiles => ({
  vocals: { path: `${dir}${String(n).repeat(16)}.vocals.wav`, size: 1000 + n },
  music: { path: `${dir}${String(n).repeat(16)}.music.wav`, size: 2000 + n }
})

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(freeze)
  }
  return value
}

/** The item as a press, or the reason it is not one. */
function ask(p: Project, id = 'c'): SplitAsk {
  const offer = splitOffer(p, id)
  if (!offer?.ok) throw new Error(`not offered: ${offer ? offer.why : 'not drawn'}`)
  return offer.ask
}
const why = (p: Project, id = 'c'): string | null => {
  const offer = splitOffer(p, id)
  return offer === null || offer.ok ? null : offer.why
}

function land(p: Project, id = 'c', made = files(), asked = ask(p, id)): Project {
  const landed = landSplit(freeze(p), id, asked, made)
  if (!landed.ok) throw new Error(`refused: ${landed.why}`)
  return landed.project
}

const by = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!
const assetOf = (p: Project, c: Clip): MediaAsset => p.assets.find((a) => a.id === c.assetId)!
const laneOf = (p: Project, c: Clip): Track => p.tracks.find((t) => t.id === c.trackId)!
/** The clips that play halves of one kind, in the project's order. */
const halves = (p: Project, part: HalfPart): Clip[] => p.clips.filter((c) => assetOf(p, c).half?.part === part)
const pair = (p: Project): [Clip, Clip] => {
  const [vocals, music] = [halves(p, 'vocals'), halves(p, 'music')]
  expect([vocals.length, music.length]).toEqual([1, 1])
  return [vocals[0], music[0]]
}

describe('how much of the file is split', () => {
  it('all of it up to ten minutes, so a second clip of the song is there already', () => {
    expect(splitWindow(155_600, 3000, 20_000)).toEqual({ startMs: 0, endMs: 155_600 })
    expect(splitWindow(600_000, 3000, 20_000)).toEqual({ startMs: 0, endMs: 600_000 })
  })

  it('of a longer one, what the clip plays and ten seconds each side, in whole seconds, inside the file', () => {
    expect(splitWindow(600_001, 100_400, 130_200)).toEqual({ startMs: 90_000, endMs: 141_000 })
    expect(splitWindow(3_600_000, 4000, 6000)).toEqual({ startMs: 0, endMs: 16_000 })
    expect(splitWindow(3_600_000.5, 3_590_000, 3_600_000)).toEqual({ startMs: 3_580_000, endMs: 3_600_001 })
  })

  it('never ends before the clip’s last frame does: a half a fraction of a ms short would run out under it', () => {
    // 4,667 frames at 30 fps are 155,566.67 ms.
    const p = project([clip()], { assets: [{ ...song, durationFrames: 4667 }] })
    expect(ask(p)).toMatchObject({ startMs: 0, endMs: 155_567 })
    // And a whole number of ms that floating point put a hair above itself is not one more.
    expect(splitWindow(155_600.00000000003, 0, 1).endMs).toBe(155_600)
    expect(ask(project([clip()]))).toEqual({ sourceId: 'song', path: song.path, startMs: 0, endMs: 155_600, again: false })
  })

  it('an hour’s stretch follows the clip’s own speed', () => {
    // 100 s in, 10 s on the timeline at 2x: 20 s of the file.
    const p = project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS, duration: 10 * FPS, speed: 2 })])
    expect(ask(p)).toMatchObject({ sourceId: 'hour', startMs: 90_000, endMs: 130_000 })
  })
})

describe('what the item says', () => {
  it('is not drawn on a picture, a silent file, a clip that is not there, or a picture whose sound is on a lane of its own', () => {
    expect(splitOffer(project([clip({ assetId: 'photo', trackId: 'v1' })]), 'c')).toBeNull()
    expect(splitOffer(project([clip()], { assets: [{ ...song, hasAudio: false }] }), 'c')).toBeNull()
    expect(splitOffer(project([clip()]), 'gone')).toBeNull()
    const lifted = detachAudio(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })]), 'c')
    if (!lifted.ok) throw new Error(lifted.reason)
    expect(splitOffer(lifted.project, 'c')).toBeNull()
    // It is on the lifted sound instead.
    expect(ask(lifted.project, lifted.audioClipId)).toMatchObject({ sourceId: 'video', again: false })
  })

  it('is not drawn on a half', () => {
    const p = land(project([clip()]))
    for (const c of pair(p)) {
      expect(splitOffer(p, c.id)).toBeNull()
      expect(isHalf(p, c)).toBe(true)
    }
    expect(isHalf(p, by(p, 'c'))).toBe(false)
  })

  it('says why it cannot, each reason its own', () => {
    expect(why(project([clip({ muted: true })]))).toBe(SPLIT_MUTED)
    // What the Mute button shows as Muted: a sticker as it lands.
    expect(why(project([clip({ volume: 0 })]))).toBe(SPLIT_MUTED)
    const onVideo = { assetId: 'video', trackId: 'v1' }
    expect(why(project([clip({ ...onVideo, ramp: { from: 1, to: 2 } })]))).toBe(SPLIT_NO_SOUND)
    // A held frame lands at volume 0: "unmute it" would send a person after a sound that is not there.
    expect(why(project([clip({ ...onVideo, hold: true, volume: 0 })]))).toBe(SPLIT_NO_SOUND)
    expect(why(project([clip()], { assets: [{ ...song, offline: true }] }))).toBe(SPLIT_FILE_MISSING)
  })

  it('refuses at the track limit before anything is split, and counts only the lanes it needs', () => {
    const full = (n: number): Project => {
      const p = project([clip()])
      const more = Array.from({ length: n - p.tracks.length }, (_, i): Track => ({ id: `x${i}`, kind: 'audio', name: `X${i}`, muted: false, hidden: false, locked: false }))
      return { ...p, tracks: [...p.tracks, ...more] }
    }
    expect(why(full(MAX_TRACKS))).toBe('There is no room for two more tracks (the most is 12). Remove one, then split again.')
    expect(why(full(MAX_TRACKS - 1))).toMatch(/two more tracks/)
    expect(why(full(MAX_TRACKS - 2))).toBeNull()
    // The lanes of the first clip have room for the second, so twelve tracks is no reason.
    const first = land(full(MAX_TRACKS - 2))
    expect(first.tracks).toHaveLength(MAX_TRACKS)
    const second = { ...first, clips: [...first.clips, clip({ id: 'd', start: 900 })] }
    expect(why(second, 'd')).toBeNull()
    // With one of the two taken, one is needed, and it says one.
    const taken = { ...second, clips: [...second.clips, clip({ id: 'sfx', start: 900, trackId: pair(first)[0].trackId })] }
    expect(why(taken, 'd')).toBe('There is no room for one more track (the most is 12). Remove one, then split again.')
    expect(landSplit(taken, 'd', ask(second, 'd'), files())).toEqual({ ok: false, why: why(taken, 'd') })
  })

  it('a clip whose halves already play is refused as split, muted or not: a second pair would double it', () => {
    const p = land(project([clip()]))
    expect(why(p)).toBe(SPLIT_ALREADY)
    const { muted: _, ...heard } = by(p, 'c')
    expect(why({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? heard : c)) })).toBe(SPLIT_ALREADY)
  })

  it('a song crossfaded into itself is not split because the piece before it is', () => {
    const loop = [clip({ id: 'a', start: 0, duration: 300, inPoint: 1200 }), clip({ id: 'b', start: 270, duration: 300, inPoint: 0 })]
    const p = land(project(loop), 'a')
    expect(why(p, 'b')).toBeNull()
    expect(ask(p, 'b').again).toBe(false)
    const both = land(p, 'b')
    // It overlaps the first's halves, so it has a pair of lanes of its own.
    expect(new Set([...halves(both, 'vocals'), ...halves(both, 'music')].map((c) => c.trackId)).size).toBe(4)
  })
})

describe('what lands', () => {
  it('two files, two lanes at the foot of the audio tracks, two clips where the song was, and the song quiet', () => {
    const before = freeze(project([clip()]))
    const landed = landSplit(before, 'c', ask(before), files())
    if (!landed.ok) throw new Error(landed.why)
    const p = landed.project
    const [vocals, music] = pair(p)
    expect(landed.vocalsClipId).toBe(vocals.id)

    // A1 stays the first lane, where the next song lands.
    expect(p.tracks.map((t) => t.name)).toEqual(['V1', 'V2', 'A1', 'A2', 'Vocals', 'Music'])
    expect([laneOf(p, vocals).name, laneOf(p, music).name]).toEqual(['Vocals', 'Music'])
    for (const [c, part, size] of [[vocals, 'vocals', 1001], [music, 'music', 2001]] as const) {
      expect(c).toMatchObject({ start: 60, duration: 600, inPoint: 90, volume: 1 })
      expect(c.muted).toBeUndefined()
      expect(assetOf(p, c)).toEqual({
        id: c.assetId, path: files()[part].path, name: `song (${part})`, kind: 'audio', durationFrames: 4668,
        width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size,
        half: { of: 'song', part, fromMs: 0 }
      })
    }
    // An audio track's export never asks audioDetached (render/plan.ts): with it the song would play twice in the file.
    expect(by(p, 'c')).toEqual({ ...clip(), muted: true })
    expect(ownSoundOff(by(p, 'c'))).toBe(true)
    expect(ownSoundOff(vocals)).toBe(false)
  })

  it('the Music clip comes before the Vocals, and is the song from then on', () => {
    const p = land(project([clip()]))
    const [vocals, music] = pair(p)
    expect(p.clips.indexOf(music)).toBeLessThan(p.clips.indexOf(vocals))
    expect(songClip(p)?.id).toBe(music.id)
  })

  it('a video keeps its picture’s own flag, and both lanes are speech as its sound was', () => {
    const p = land(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })]))
    expect(by(p, 'c')).toEqual({ ...clip({ assetId: 'video', trackId: 'v1', inPoint: 0 }), audioDetached: true })
    for (const c of pair(p)) expect(laneOf(p, c)).toMatchObject({ dialogue: true, muted: false })
    for (const c of pair(p)) expect([laneOf(p, c).duck, laneOf(p, c).solo]).toEqual([undefined, undefined])
    // A sound file each, with nothing of the picture's.
    for (const c of pair(p)) expect(assetOf(p, c)).toMatchObject({ kind: 'audio', hasVideo: false, hasAudio: true, width: null, height: null, fps: null })
    // Soloed, its lanes are too, or the split would make the talk go silent.
    const alone = land(withTracks(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })]), { v1: { solo: true } }))
    for (const c of pair(alone)) expect(laneOf(alone, c).solo).toBe(true)
  })

  it('a video’s sound on an audio track, lifted or dropped there, is muted as a song is: the export never asks audioDetached there', () => {
    const lifted = clip({ assetId: 'video', trackId: 'a1', inPoint: 0 })
    expect(by(land(project([lifted])), 'c')).toEqual({ ...lifted, muted: true })
  })

  it('a clip that runs a few frames past its file’s end lands too', () => {
    const p = project([clip({ start: 0, inPoint: 0, duration: song.durationFrames + 3 })])
    expect(landSplit(p, 'c', ask(p), files()).ok).toBe(true)
  })

  it('a song Direct had shortened gives its length back on all three clips when Direct’s Clear is pressed', () => {
    const whole = clip({ start: 0, inPoint: 0, fadeOut: 45 })
    const p = land(project([trimMusic(whole, 200, FPS)]))
    for (const c of [by(p, 'c'), ...pair(p)]) expect([c.duration, c.fadeOut]).toEqual([200, 18])
    const cleared = clearDirector(p)
    for (const c of [by(cleared, 'c'), ...pair(cleared)]) expect([c.duration, c.fadeOut, c.directorTrim]).toEqual([600, 45, undefined])
  })

  it('everything that describes the sound is on both halves', () => {
    const sound = { speed: 1.5, volume: 0.6, fadeIn: 12, fadeOut: 0, voice: { id: 'deep' as const }, keyframes: { volume: [{ frame: 0, value: 1 }, { frame: 90, value: 0.2 }] } }
    const p = land(project([clip({ ...sound, assetId: 'video', trackId: 'v1', inPoint: 0, duration: 300, keyframes: { ...sound.keyframes, zoom: [{ frame: 0, value: 2 }] } })]))
    for (const c of pair(p)) {
      expect(c).toMatchObject(sound)
      expect(c.keyframes).toEqual(sound.keyframes)
    }
  })

  it('a crossfade with a neighbour is on the halves, though it is written on no clip', () => {
    const clips = [clip({ id: 'before', start: 0, duration: 90 }), clip(), clip({ id: 'after', start: 640, duration: 90 })]
    for (const c of pair(land(project(clips)))) expect([c.fadeIn, c.fadeOut]).toEqual([30, 20])
    // One drawn by hand still wins, as it does in the render.
    const drawn = [clips[0], clip({ fadeIn: 7 }), clips[2]]
    for (const c of pair(land(project(drawn)))) expect([c.fadeIn, c.fadeOut]).toEqual([7, 20])
    // And one made by the app's own crossfade.
    const made = crossfadeAt(project([clip({ id: 'before', start: 0, duration: 90 }), clip({ start: 90 })]), 'c', 15)
    for (const c of pair(land(made))) expect([c.start, c.fadeIn]).toEqual([75, 15])
  })

  it('a clip deep in a long recording plays the same instant of its own small file', () => {
    const p = land(project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS + 7, duration: 20 * FPS })]))
    for (const c of pair(p)) {
      expect(assetOf(p, c).half!.fromMs).toBe(90_000)
      expect(c.inPoint).toBe(10 * FPS + 7)
      // 90 s to 130.23 s and ten more, up to a whole second.
      expect(assetOf(p, c).durationFrames).toBe(41 * FPS)
    }
  })

  it('the lanes take the track’s place in the mix', () => {
    const every = { duck: true, solo: true, muted: true, dialogue: true }
    const all = land(withTracks(project([clip()]), { a1: every }))
    for (const c of pair(all)) expect(laneOf(all, c)).toMatchObject(every)
    const ducked = land(withTracks(project([clip()]), { a1: { duck: true, solo: true } }))
    for (const c of pair(ducked)) expect(laneOf(ducked, c)).toMatchObject({ duck: true, solo: true, muted: false })
    const speech = land(withTracks(project([clip()]), { a1: { dialogue: true } }))
    for (const c of pair(speech)) expect(laneOf(speech, c)).toMatchObject({ dialogue: true })
  })

  it('a silent thing stays silent: a muted or hidden track gives muted lanes', () => {
    const onVideo = project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })])
    for (const over of [{ muted: true }, { hidden: true }]) {
      const p = land(withTracks(onVideo, { v1: over }))
      for (const c of pair(p)) expect(laneOf(p, c).muted, JSON.stringify(over)).toBe(true)
    }
    const quiet = land(withTracks(project([clip()]), { a1: { muted: true } }))
    for (const c of pair(quiet)) expect(laneOf(quiet, c).muted).toBe(true)
  })

  it('takes the source’s folder and credit, never its Library mark, and its name without the ending', () => {
    const credit = { source: 'link' as const, title: 'T', author: null, pageUrl: 'https://x.test/', line: 'T', attributionRequired: false, fetchedAt: 'now' }
    const p = land(project([clip()], { assets: [{ ...song, name: 'Bride 5.30pm.mp3', folder: 'Ceremony', credit, library: true }], folders: ['Ceremony'] }))
    for (const c of pair(p)) {
      const { name, folder, credit: kept, library } = assetOf(p, c)
      expect([folder, kept, library]).toEqual(['Ceremony', credit, undefined])
      expect(name).toBe(`Bride 5.30pm (${assetOf(p, c).half!.part})`)
    }
    // A name with no media ending is left whole.
    const spoken = land(project([clip()], { assets: [{ ...song, name: 'Take at 5.30' }] }))
    expect(assetOf(spoken, pair(spoken)[0]).name).toBe('Take at 5.30 (vocals)')
  })
})

describe('a second clip of the same song', () => {
  const two = project([clip({ id: 'a', start: 0, duration: 300, inPoint: 0 }), clip({ id: 'b', start: 400, duration: 300, inPoint: 1200 })])

  it('plays the same two files on the same two lanes', () => {
    const p = land(land(two, 'a'), 'b')
    expect(p.assets).toHaveLength(two.assets.length + 2)
    expect(p.tracks).toHaveLength(two.tracks.length + 2)
    expect(halves(p, 'vocals').map((c) => [c.start, c.inPoint])).toEqual([[0, 0], [400, 1200]])
    expect(new Set(halves(p, 'music').map((c) => c.trackId)).size).toBe(1)
    expect(p.clips.filter((c) => c.muted).map((c) => c.id)).toEqual(['a', 'b'])
  })

  it('and so does a second clip of a video: five talking clips need two lanes, not ten', () => {
    const talk = [0, 300].map((start, i) => clip({ id: `t${i}`, assetId: 'video', trackId: 'v1', start, inPoint: start, duration: 300 }))
    expect(land(land(project(talk), 't0'), 't1').tracks.map((t) => t.name)).toEqual(['V1', 'V2', 'A1', 'A2', 'Vocals', 'Music'])
  })

  it('has lanes of its own when they are heard another way, are locked or the Director’s, or are taken', () => {
    const first = land(two, 'a')
    const lanes = pair(first).map((c) => c.trackId)
    const other = (p: Project): number => {
      const both = land(p, 'b')
      return [...halves(both, 'vocals'), ...halves(both, 'music')].filter((c) => c.start === 400 && !lanes.includes(c.trackId)).length
    }
    expect(other(first)).toBe(0)
    for (const over of [{ muted: true }, { solo: true }, { duck: true }, { dialogue: true }, { locked: true }, { director: true as const }]) {
      expect(other(withTracks(first, { [lanes[0]]: over, [lanes[1]]: over })), JSON.stringify(over)).toBe(2)
    }
    // The hidden switch means nothing on an audio track.
    expect(other(withTracks(first, { [lanes[0]]: { hidden: true } }))).toBe(0)
    expect(other({ ...first, clips: [...first.clips, clip({ id: 'x', trackId: lanes[1], start: 690, duration: 60 })] })).toBe(1)
  })

  it('never lands on a lane for its name: Best clips has one called Music', () => {
    const named = { ...two, tracks: [...two.tracks, { id: 'bed', kind: 'audio' as const, name: 'Music', muted: false, hidden: false, locked: false }, { id: 'v', kind: 'audio' as const, name: 'Vocals', muted: false, hidden: false, locked: false }] }
    for (const c of pair(land(named, 'a'))) expect(['bed', 'v']).not.toContain(c.trackId)
  })

  it('cut from a long recording, it uses the stretch that is split when that holds it, and else splits its own', () => {
    const whole = clip({ assetId: 'hour', trackId: 'v1', start: 0, inPoint: 100 * FPS, duration: 60 * FPS })
    const [left, right] = splitClip(whole, 30 * FPS)!
    const p = land(project([left, { ...right, id: 'r' }]))
    // The left half's stretch is 90 s to 140 s; the right plays 130 s to 160 s.
    expect(ask(p, 'r')).toMatchObject({ startMs: 120_000, endMs: 170_000 })
    const inside = { ...p, clips: p.clips.map((c) => (c.id === 'r' ? { ...c, duration: 5 * FPS } : c)) }
    expect(ask(inside, 'r')).toMatchObject({ startMs: 90_000, endMs: 140_000 })
    expect(land(inside, 'r').assets).toHaveLength(p.assets.length)
  })

  it('plays the files of the song as it is now: made again under another name, both clips follow', () => {
    const first = land(two, 'a')
    const p = land(first, 'b', files(2))
    expect(p.assets).toHaveLength(two.assets.length + 2)
    expect(p.assets.filter((a) => a.half).map((a) => [a.path, a.size])).toEqual([[files(2).vocals.path, 1002], [files(2).music.path, 2002]])
  })
})

describe('two sounds in one project', () => {
  const other: MediaAsset = { ...song, id: 'other', path: '/Users/x/Music/other.mp3', name: 'other.mp3' }

  it('two songs of one length, each split: four files, and each clip plays its own', () => {
    const p = land(land(project([clip(), clip({ id: 'd', assetId: 'other', start: 900 })], { assets: [song, other] })), 'd', files(2))
    expect(p.assets.filter((a) => a.half).map((a) => [a.half!.of, a.half!.part, a.path])).toEqual([
      ['song', 'vocals', files(1).vocals.path], ['song', 'music', files(1).music.path],
      ['other', 'vocals', files(2).vocals.path], ['other', 'music', files(2).music.path]
    ])
    for (const [start, of] of [[60, 'song'], [900, 'other']] as const) {
      expect(p.clips.filter((c) => c.start === start).flatMap((c) => assetOf(p, c).half?.of ?? []), of).toEqual([of, of])
    }
  })

  it('a talking video over a split song is not split already, and asks for its own file and stretch', () => {
    const p = land(project([clip({ start: 0, inPoint: 0, duration: 300 }), clip({ id: 't', assetId: 'video', trackId: 'v1', start: 0, inPoint: 0, duration: 300 })]))
    expect(ask(p, 't')).toEqual({ sourceId: 'video', path: video.path, startMs: 0, endMs: 30_000, again: false })
  })

  it('a song’s missing halves are not the video’s to make again', () => {
    const p = land(project([clip(), clip({ id: 't', assetId: 'video', trackId: 'v1', start: 2000, inPoint: 0, duration: 300 })]))
    const lost = { ...p, assets: p.assets.map((a) => (a.half ? { ...a, offline: true } : a)) }
    expect(ask(lost, 't')).toMatchObject({ sourceId: 'video', again: false })
  })

  it('two stretches of one recording that begin together and end apart are two pairs of files, each as long as its clip needs', () => {
    const at4 = { assetId: 'hour', trackId: 'v1', inPoint: 4 * FPS }
    const p = land(land(project([clip({ ...at4, id: 'a', start: 0, duration: 2 * FPS }), clip({ ...at4, id: 'b', start: 900, duration: 40 * FPS })]), 'a'), 'b', files(2))
    expect(p.assets.filter((a) => a.half?.part === 'vocals').map((a) => [a.path, a.durationFrames])).toEqual([[files(1).vocals.path, 16 * FPS], [files(2).vocals.path, 54 * FPS]])
    for (const c of p.clips) if (assetOf(p, c).half) expect(assetOf(p, c).durationFrames).toBeGreaterThanOrEqual(c.inPoint + c.duration)
  })
})

describe('how long the film is', () => {
  /** What the export is told to make, in seconds. */
  const exported = (p: Project): string => {
    const { args } = buildRenderPlan({ project: p, outputPath: '/out.mp4', encode: DEFAULT_ENCODE })
    return args[args.lastIndexOf('-t') + 1]
  }
  const trimmed = (p: Project, ids: string[], duration: number): Project => ({ ...p, clips: p.clips.map((c) => (ids.includes(c.id) ? { ...c, duration } : c)) })
  const split = land(project([clip({ id: 'pic', assetId: 'photo', trackId: 'v1', start: 0, inPoint: 0, duration: 60 }), clip({ start: 0, inPoint: 0, duration: 180 })]))
  const lanes = pair(split).map((c) => c.id)

  it('as long as what is seen and heard: the Vocals and the Music trimmed to the picture end it, not the quiet original', () => {
    expect([projectDuration(split), exported(split)]).toEqual([180, '6.000000'])
    const p = trimmed(split, lanes, 60)
    expect([projectDuration(p), exported(p)]).toEqual([60, '2.000000'])
    // One lane is heard longer: so is the film.
    expect(projectDuration(trimmed(split, [lanes[0]], 60))).toBe(180)
    // The timeline is still drawn to the end of the clip that is there.
    expect(lastClipEnd(p)).toBe(180)
  })

  it('the original counts again once it is heard, or its halves are gone', () => {
    const p = trimmed(split, lanes, 60)
    expect(projectDuration({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? clip({ start: 0, inPoint: 0, duration: 180 }) : c)) })).toBe(180)
    expect(projectDuration({ ...p, clips: p.clips.filter((c) => !lanes.includes(c.id)) })).toBe(180)
  })

  it('any other clip counts, muted or not: Mute does what it did', () => {
    expect(projectDuration(project([clip({ start: 0, muted: true })]))).toBe(600)
    // A picture whose sound was split is seen, muted or not.
    const talk = land(project([clip({ assetId: 'video', trackId: 'v1', start: 0, inPoint: 0, duration: 300 })]))
    const muted = { ...talk, clips: talk.clips.map((c) => (c.id === 'c' ? { ...c, muted: true } : { ...c, duration: 60 })) }
    expect(projectDuration(muted)).toBe(300)
  })
})

describe('Cut to these words, on a part of a split sound', () => {
  const words = [10_000, 12_000] as const
  const cut = (p: Project, id: string): ReturnType<typeof clipToRange> => clipToRange(p, id, ...words)
  const song600 = land(project([clip({ start: 0 })]))
  const without = (p: Project, ...ids: string[]): Project => ({ ...p, clips: p.clips.filter((c) => !ids.includes(c.id)) })

  it('is refused with a note while another part plays with it: the voice alone would play seconds away from its music', () => {
    const [vocals, music] = pair(song600)
    for (const id of [vocals.id, music.id, 'c']) expect(cut(song600, id), id).toEqual({ project: song600, note: SPLIT_NOTE })
    // Its start pulled in, or nudged a few frames: still in step, still refused.
    const pulled = { ...song600, clips: song600.clips.map((c) => (c.id === music.id ? { ...c, start: 35, inPoint: 125, duration: 565 } : c)) }
    expect(cut(pulled, vocals.id).note).toBe(SPLIT_NOTE)
  })

  it('and over the picture it was split from, its other half deleted or not', () => {
    const talk = land(project([clip({ assetId: 'video', trackId: 'v1', start: 0, inPoint: 0, duration: 900 })]))
    const [vocals, music] = pair(talk)
    for (const p of [talk, without(talk, music.id)]) expect(cut(p, vocals.id)).toEqual({ project: p, note: SPLIT_NOTE })
    expect(cut(without(talk, music.id, 'c'), vocals.id).note).toBeNull()
  })

  it('a Vocals left alone cuts, the quiet original under it or not, and so does one moved elsewhere', () => {
    const [vocals, music] = pair(song600)
    for (const p of [without(song600, music.id), without(song600, music.id, 'c')]) {
      const { project: out, note } = cut(p, vocals.id)
      expect(note).toBeNull()
      expect(by(out, vocals.id)).toMatchObject({ start: 0, inPoint: 300, duration: 60 })
    }
    const apart = { ...song600, clips: song600.clips.map((c) => (c.id === vocals.id ? { ...c, start: 5000 } : c)) }
    expect(cut(apart, vocals.id).note).toBeNull()
  })

  it('a clip that was never split cuts as it did, over a split song too', () => {
    const p = land(project([clip({ start: 0 }), clip({ id: 't', assetId: 'video', trackId: 'v1', start: 0, inPoint: 0, duration: 600 })]))
    expect(by(cut(p, 't').project, 't')).toMatchObject({ inPoint: 300, duration: 60 })
  })
})

describe('landing minutes after the press', () => {
  const before = project([clip()])
  const asked = ask(before)
  const now = (over: Partial<Clip>, p = before): Project => ({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? { ...c, ...over } : c)) })

  it('the lanes follow the clip as it is then: moved, trimmed, sped up, turned down', () => {
    const over = { start: 300, duration: 200, inPoint: 500, speed: 2, volume: 0.5 }
    for (const c of pair(land(now(over), 'c', files(), asked))) expect(c).toMatchObject(over)
  })

  it('refuses, changing nothing, when the clip went, was given another file, was muted or its sound was lifted off', () => {
    const changed = { ok: false, why: SPLIT_CLIP_CHANGED }
    expect(landSplit({ ...before, clips: [] }, 'c', asked, files())).toEqual(changed)
    expect(landSplit(now({ assetId: 'video', trackId: 'v1' }), 'c', asked, files())).toEqual(changed)
    expect(landSplit(now({ muted: true }), 'c', asked, files())).toEqual({ ok: false, why: SPLIT_MUTED })
    const talk = project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })])
    const lifted = detachAudio(talk, 'c')
    if (!lifted.ok) throw new Error(lifted.reason)
    expect(landSplit(lifted.project, 'c', ask(talk), files())).toEqual(changed)
    // Landed already, by another way: never twice.
    expect(landSplit(land(before), 'c', asked, files())).toEqual({ ok: false, why: SPLIT_ALREADY })
  })

  it('refuses when the clip now plays a part of a long recording that was not split, and a step inside it lands', () => {
    const long = project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS, duration: 20 * FPS })])
    const stretch = ask(long)
    expect(stretch).toMatchObject({ startMs: 90_000, endMs: 130_000 })
    expect(landSplit(now({ inPoint: 200 * FPS }, long), 'c', stretch, files())).toEqual({ ok: false, why: SPLIT_CLIP_CHANGED })
    expect(landSplit(now({ duration: 31 * FPS }, long), 'c', stretch, files())).toEqual({ ok: false, why: SPLIT_CLIP_CHANGED })
    expect(landSplit(now({ inPoint: 90 * FPS, duration: 40 * FPS }, long), 'c', stretch, files()).ok).toBe(true)
  })

  it('lands on the right frames when the project’s frame rate changed meanwhile', () => {
    const long = project([clip({ assetId: 'hour', trackId: 'v1', start: 0, inPoint: 100 * FPS, duration: 20 * FPS })])
    const p = land(convertFrameRate(long, 24), 'c', files(), ask(long))
    for (const c of pair(p)) {
      expect(c).toMatchObject({ start: 0, duration: 20 * 24, inPoint: 10 * 24 })
      expect(assetOf(p, c).durationFrames).toBe(40 * 24)
    }
  })
})

describe('a change of frame rate after a split', () => {
  it('leaves the halves on the clip’s own instants, and the next clip of it still finds them', () => {
    const long = project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS + 1, duration: 20 * FPS })])
    const p = convertFrameRate(land(long), 24)
    const original = by(p, 'c')
    for (const c of pair(p)) {
      expect(assetOf(p, c).half!.fromMs).toBe(90_000)
      expect([c.start, c.duration, c.inPoint + 90 * 24]).toEqual([original.start, original.duration, original.inPoint])
    }
    const next = { ...p, clips: [...p.clips, { ...original, id: 'd', start: 2000, audioDetached: undefined }] }
    expect(ask(next, 'd')).toMatchObject({ startMs: 90_000, endMs: 131_000 })
    expect(land(next, 'd').assets).toHaveLength(p.assets.length)
  })
})

describe('the words', () => {
  const said = (texts: [string, number, number][]): Transcript => {
    const words: Word[] = texts.map(([text, startMs, endMs], index) => ({ index, text, startMs, endMs, confidence: 0.9 }))
    return { assetId: 'video', language: 'en', model: 'm', durationMs: 30_000, words, segments: segmentIntoSentences(words) }
  }
  const talk = project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })], { transcripts: { video: said([['I', 0, 300], ['do.', 400, 900], ['Yes.', 5000, 5600]]) } })

  it('are on the Vocals too, and the captions stay as they were, drawn once', () => {
    const p = land(talk)
    const [vocals, music] = pair(p)
    expect(p.transcripts[vocals.assetId]).toEqual({ ...talk.transcripts.video, assetId: vocals.assetId })
    expect(p.transcripts[music.assetId]).toBeUndefined()
    expect(p.transcripts.video).toBe(talk.transcripts.video)
    const captions = (q: Project): string | null => buildTimelineCaptions(q, DEFAULT_CAPTION_STYLE, { width: 1920, height: 1080 })
    expect(captions(talk)).toMatch(/YES/)
    expect(captions(p)).toBe(captions(talk))
  })

  it('are moved by where the split begins, and only the ones in it', () => {
    const words = said([['Early.', 1000, 1500], ['Vows', 100_000, 100_400], ['here.', 100_500, 101_000], ['Late.', 900_000, 900_500]])
    const p = land(project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS, duration: 10 * FPS })], { transcripts: { hour: { ...words, assetId: 'hour' } } }))
    const copy = p.transcripts[pair(p)[0].assetId]
    expect(copy.words.map((w) => [w.index, w.text, w.startMs, w.endMs])).toEqual([[0, 'Vows', 10_000, 10_400], [1, 'here.', 10_500, 11_000]])
    expect(copy.segments).toMatchObject([{ text: 'Vows here.', startMs: 10_000, endMs: 11_000, wordStart: 0, wordEnd: 1 }])
    expect(copy.durationMs).toBe(30_000)
  })

  it('never go over words the Vocals has already, and none are made up when there are none', () => {
    const once = land(talk)
    const id = pair(once)[0].assetId
    const corrected = { ...once.transcripts[id], language: 'te' }
    const p = { ...once, transcripts: { ...once.transcripts, [id]: corrected }, clips: [...once.clips, clip({ id: 'd', assetId: 'video', trackId: 'v1', start: 900, inPoint: 0, duration: 90 })] }
    expect(land(p, 'd').transcripts[id]).toBe(corrected)
    expect(land(project([clip()])).transcripts).toEqual({})
    // Nor an empty copy of a stretch nobody speaks in.
    const late = { ...said([['Late.', 900_000, 900_500]]), assetId: 'hour' }
    const silent = land(project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS })], { transcripts: { hour: late } }))
    expect(Object.keys(silent.transcripts)).toEqual(['hour'])
  })

  describe('one put right', () => {
    const captions = (p: Project): string => buildTimelineCaptions(p, DEFAULT_CAPTION_STYLE, { width: 1920, height: 1080 })!
    const texts = (p: Project, id: string): string[] => p.transcripts[id].words.map((w) => w.text)

    it('on the Vocals is right in the captions, which are drawn from the video’s own words; and the other way round', () => {
      const p = land(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })], { transcripts: { video: said([['Yess', 0, 300], ['please.', 400, 900]]) } }))
      const id = pair(p)[0].assetId
      expect(captions(p)).toMatch(/YESS/)
      const fixed = correctWord(p, id, 0, 'Yes')
      expect([texts(fixed, id), texts(fixed, 'video')]).toEqual([['Yes', 'please.'], ['Yes', 'please.']])
      expect(captions(fixed)).toMatch(/YES/)
      expect(captions(fixed)).not.toMatch(/YESS/)
      expect(texts(correctWord(p, 'video', 1, 'pleased.'), id)).toEqual(['Yess', 'pleased.'])
      // An emptied word is taken out of both.
      expect(texts(correctWord(p, id, 0, ''), 'video')).toEqual(['please.'])
    })

    /** Two overlapping stretches of an hour: 90 s to 130 s, and 100 s to 141 s, whose edge a word is spoken over. */
    const hourOf = said([['Early.', 1000, 1500], ['Dear', 99_700, 100_200], ['Priyaa', 110_000, 110_400], ['Priyaa', 120_000, 120_400]])
    const two = (() => {
      const at = (id: string, start: number, seconds: number, length: number): Clip => clip({ id, assetId: 'hour', trackId: 'v1', start, inPoint: seconds * FPS, duration: length * FPS })
      return land(land(project([at('a', 0, 100, 20), at('b', 900, 110, 21)], { transcripts: { hour: { ...hourOf, assetId: 'hour' } } }), 'a'), 'b', files(2))
    })()
    const [first, second] = two.assets.filter((a) => a.half?.part === 'vocals').map((a) => a.id)

    it('is the word of that moment on every copy, wherever its stretch begins, and no other word like it', () => {
      expect(two.assets.filter((a) => a.half?.part === 'vocals').map((a) => a.half!.fromMs)).toEqual([90_000, 100_000])
      const all = (p: Project): string[][] => ['hour', first, second].map((id) => texts(p, id))
      expect(all(correctWord(two, second, 2, 'Priya'))).toEqual([['Early.', 'Dear', 'Priyaa', 'Priya'], ['Dear', 'Priyaa', 'Priya'], ['Dear', 'Priyaa', 'Priya']])
      // The word the second stretch begins inside is on it from there on, and is the same word.
      for (const [id, index] of [['hour', 1], [first, 0], [second, 0]] as const) {
        expect(all(correctWord(two, id, index, 'Dearest')).map((t) => t.includes('Dearest')), id).toEqual([true, true, true])
      }
    })

    it('leaves words heard again on the other alone, and other sounds; a word left as it was changes nothing', () => {
      const again = { ...two, transcripts: { ...two.transcripts, [first]: { ...said([['Priyaa', 20_040, 20_400], ['Priyaa', 20_000, 20_390]]), assetId: first }, video: said([['Priyaa', 110_000, 110_400]]) } }
      const fixed = correctWord(again, 'hour', 2, 'Priya')
      expect([texts(fixed, first), texts(fixed, 'video'), texts(fixed, second)]).toEqual([['Priyaa', 'Priyaa'], ['Priyaa'], ['Dear', 'Priya', 'Priyaa']])
      expect(correctWord(two, first, 1, ' Priyaa ')).toBe(two)
      expect(correctWord(two, first, 9, 'x')).toBe(two)
      expect(correctWord(two, 'nobody', 0, 'x')).toBe(two)
    })
  })
})

describe('missing halves come back (M21)', () => {
  const at = (p: Project, dir: string): Project => ({ ...p, assets: p.assets.map((a) => (a.half ? { ...a, path: a.path.replace('/Users/x/Library/Application Support/3dit/stems/', dir), offline: true } : a)) })
  /** The project saved, opened, and its halves not found. */
  const reopened = (p: Project, dir = '/Users/x/Library/Application Support/3dit/stems/'): Project =>
    at(deserializeProject(JSON.parse(JSON.stringify(serializeProject(p, { appVersion: '0.1.0' })))).project, dir)
  /** Everything but the assets, which is all a landing here may touch. */
  const rest = ({ assets: _, ...p }: Project): Omit<Project, 'assets'> => p

  it('the stems folder emptied: offered on the quiet original, with the same stretch, and only the two files change', () => {
    const p = freeze(reopened(land(project([clip()]))))
    expect(offlineAssets(p)).toHaveLength(2)
    expect(by(p, 'c').muted).toBe(true)
    expect(ask(p)).toEqual({ sourceId: 'song', path: song.path, startMs: 0, endMs: 155_600, again: true })
    const landed = landSplit(p, 'c', ask(p), files(1))
    if (!landed.ok) throw new Error(landed.why)
    expect(landed.vocalsClipId).toBeNull()
    expect(rest(landed.project)).toEqual(rest(p))
    // The path is the one it had, so only the mark going shows it: with it the export is refused until the project is reopened.
    expect(offlineAssets(landed.project)).toEqual([])
    expect(landed.project.assets).toEqual(p.assets.map(({ offline: _, ...a }) => a))
  })

  it('asks for the very stretch that was split, whatever the length in frames comes to in ms: another one is another file', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (let frames = 4660; frames < 4720; frames++) {
        const p = { ...project([clip()], { assets: [{ ...song, durationFrames: frames }] }), settings: { ...emptyProject().settings, fps } }
        const { startMs, endMs } = ask(p)
        expect(ask(reopened(land(p))), `${frames} at ${fps}`).toMatchObject({ startMs, endMs, again: true })
      }
    }
    // And the end of a long recording, which is no whole second.
    const end = project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 3590 * FPS, duration: 150 })], { assets: [{ ...hour, durationFrames: 3600 * FPS + 7 }] })
    expect(ask(end)).toMatchObject({ startMs: 3_580_000, endMs: 3_600_234 })
    expect(ask(reopened(land(end)))).toMatchObject({ startMs: 3_580_000, endMs: 3_600_234 })
  })

  it('on another computer, where the song has another path: the same two entries at their new files', () => {
    const moved = reopened(land(project([clip()])), 'C:\\Users\\y\\AppData\\Roaming\\3dit\\stems\\')
    const p = { ...moved, assets: moved.assets.map((a) => (a.id === 'song' ? { ...a, path: 'D:\\wedding\\song.mp3' } : a)) }
    expect(ask(p)).toMatchObject({ path: 'D:\\wedding\\song.mp3', again: true })
    const here = land(p, 'c', files(7, 'C:\\Users\\y\\AppData\\Roaming\\3dit\\stems\\'))
    expect(here.assets.filter((a) => a.half).map((a) => [a.id, a.path, a.size, a.half!.part])).toEqual(
      p.assets.filter((a) => a.half).map((a) => [a.id, files(7, 'C:\\Users\\y\\AppData\\Roaming\\3dit\\stems\\')[a.half!.part].path, a.half!.part === 'vocals' ? 1007 : 2007, a.half!.part])
    )
    expect([here.assets.length, here.tracks.length, here.clips.length]).toEqual([p.assets.length, p.tracks.length, p.clips.length])
    expect(offlineAssets(here)).toEqual([])
  })

  it('on a video, and on the missing halves themselves when the original was deleted', () => {
    const p = reopened(land(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })])))
    expect(ask(p)).toMatchObject({ sourceId: 'video', again: true })
    const without = { ...p, clips: p.clips.filter((c) => c.id !== 'c') }
    for (const c of pair(without)) {
      expect(ask(without, c.id)).toEqual(ask(p))
      expect(offlineAssets(land(without, c.id))).toEqual([])
    }
  })

  it('one file of the two gone is enough, and asks for the stretch the halves say, not a new one', () => {
    const long = project([clip({ assetId: 'hour', trackId: 'v1', inPoint: 100 * FPS, duration: 20 * FPS })])
    const p = land(long)
    const one = { ...p, assets: p.assets.map((a) => (a.half?.part === 'music' ? { ...a, offline: true } : a)) }
    // Trimmed since: its own stretch would be another one now, and another file.
    const trimmed = { ...one, clips: one.clips.map((c) => (c.id === 'c' ? { ...c, duration: 90 } : c)) }
    expect(ask(trimmed)).toMatchObject({ startMs: 90_000, endMs: 130_000, again: true })
    expect(offlineAssets(land(trimmed))).toEqual([])
    // With the original deleted, it is on the half that is still there too.
    const left = { ...one, clips: one.clips.filter((c) => c.id !== 'c') }
    for (const c of pair(left)) expect(ask(left, c.id), assetOf(left, c).name).toEqual(ask(one))
  })

  it('of two stretches missing, a clip brings back its own', () => {
    const clips = [10, 1000].map((s, i) => clip({ id: `h${i}`, assetId: 'hour', trackId: 'v1', start: i * 900, inPoint: s * FPS, duration: 300 }))
    const p = reopened(land(land(project(clips), 'h0'), 'h1', files(2)))
    expect(ask(p, 'h1').startMs).toBe(990_000)
    const one = land(p, 'h1', files(2))
    expect(offlineAssets(one).map((a) => a.half!.fromMs)).toEqual([0, 0])
    expect(ask(one, 'h1')).toMatchObject({ startMs: 0, again: true })
    expect(offlineAssets(land(one, 'h1'))).toEqual([])
  })

  it('a half whose file is gone is marked missing when the project opens, which a file of no size never is', async () => {
    const p = land(project([clip()]))
    for (const c of pair(p)) {
      const opened = await locateAsset(assetOf(p, c), '/nowhere', [])
      expect(opened).toEqual({ ...assetOf(p, c), offline: true })
    }
  })

  it('needs the song itself, and says how to find it', () => {
    const p = reopened(land(project([clip()])))
    const lost = { ...p, assets: p.assets.map((a) => (a.id === 'song' ? { ...a, offline: true } : a)) }
    expect(why(lost)).toBe(SPLIT_FILE_MISSING)
    // Taken out of the project, there is nothing to make them from: not drawn.
    const none = { ...p, assets: p.assets.filter((a) => a.id !== 'song'), clips: p.clips.filter((c) => c.id !== 'c') }
    expect(splitOffer(none, pair(none)[0].id)).toBeNull()
  })

  it('missing halves no clip plays stop nothing: the press splits, and its files are no longer missing', () => {
    const p = reopened(land(project([clip()])))
    const alone = { ...p, clips: [clip()] }
    expect(ask(alone).again).toBe(false)
    const again = land(alone)
    expect(again.assets).toHaveLength(p.assets.length)
    expect(offlineAssets(again)).toEqual([])
    expect(pair(again)).toHaveLength(2)
  })

  it('refuses when the halves left the project while their files were made', () => {
    const p = reopened(land(project([clip()])))
    expect(landSplit(project([clip()]), 'c', ask(p), files())).toEqual({ ok: false, why: SPLIT_CLIP_CHANGED })
  })
})

describe('the original, while its halves play (M23)', () => {
  const unmuted = (p: Project): Project => ({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? { ...clip() } : c)) })

  it('is known as quiet by the split, until its halves are gone or stand elsewhere', () => {
    const p = land(project([clip()]))
    expect(quietBySplit(p, 'c')).toBe(true)
    expect(quietBySplit(unmuted(p), 'c')).toBe(false)
    expect(quietBySplit({ ...p, clips: p.clips.filter((c) => c.id === 'c') }, 'c')).toBe(false)
    const [vocals, music] = pair(p)
    const left = { ...p, clips: p.clips.filter((c) => c !== music) }
    expect(quietBySplit(left, 'c')).toBe(true)
    expect(quietBySplit({ ...left, clips: left.clips.map((c) => (c === vocals ? { ...c, start: 5000 } : c)) }, 'c')).toBe(false)
    // Muted by hand, nothing split: its fader brings it back, as today.
    expect(quietBySplit(project([clip({ muted: true })]), 'c')).toBe(false)
    const talk = land(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })]))
    expect(quietBySplit(talk, 'c')).toBe(true)
    // Its halves nudged by a few frames are still its halves.
    const nudged = { ...p, clips: p.clips.map((c) => (c.id === 'c' ? c : { ...c, start: c.start + 5 })) }
    expect([quietBySplit(nudged, 'c'), why(nudged)]).toEqual([true, SPLIT_ALREADY])
    // A half the person muted is theirs to unmute, whatever plays beside it.
    const hushed = { ...p, clips: p.clips.map((c) => (c === vocals ? { ...c, muted: true } : c)) }
    expect(quietBySplit(hushed, vocals.id)).toBe(false)
    expect(playingTooLine(p, vocals.id)).toBeNull()
  })

  it('unmuted or restored, one line says what else plays it, and only what does', () => {
    const p = land(project([clip()]))
    expect(playingTooLine(p, 'c')).toBeNull()
    expect(playingTooLine(unmuted(p), 'c')).toBe('Vocals and Music are playing this sound too.')
    const [vocals, music] = pair(p)
    const without = (gone: Clip): Project => ({ ...unmuted(p), clips: unmuted(p).clips.filter((c) => c.id !== gone.id) })
    expect(playingTooLine(without(music), 'c')).toBe('Vocals is playing this sound too.')
    expect(playingTooLine(without(vocals), 'c')).toBe('Music is playing this sound too.')
    const mutedLane = withTracks(unmuted(p), { [vocals.trackId]: { muted: true } })
    expect(playingTooLine(mutedLane, 'c')).toBe('Music is playing this sound too.')
    // As the mix hears it: a solo silences the lanes without one, and a clip on a muted track plays nothing.
    expect(playingTooLine(withTracks(unmuted(p), { a1: { solo: true }, [music.trackId]: { solo: true } }), 'c')).toBe('Music is playing this sound too.')
    expect(playingTooLine(withTracks(unmuted(p), { a1: { muted: true } }), 'c')).toBeNull()
    expect(playingTooLine(project([clip()]), 'c')).toBeNull()
    const talk = land(project([clip({ assetId: 'video', trackId: 'v1', inPoint: 0 })]))
    expect(playingTooLine(reattachAudio(talk, 'c'), 'c')).toBe('Vocals and Music are playing this sound too.')
  })
})

describe('between the window and main (src/shared/splitModel.ts)', () => {
  it('has four channels', () => {
    expect(Object.values(SPLIT_CHANNELS).sort()).toEqual(['split:cancel', 'split:model', 'split:progress', 'split:run'])
  })

  it('a fetch is asked for by exactly true, with the id of its run', () => {
    for (const status of [undefined, null, {}, { download: false }]) expect(splitModelRequest(status)).toEqual({ download: false, id: null })
    expect(splitModelRequest({ download: true, id: 'r1' })).toEqual({ download: true, id: 'r1' })
    for (const bad of [{ download: 1, id: 'r' }, { download: 'true', id: 'r' }, { download: true }, { download: true, id: '' }]) expect(() => splitModelRequest(bad), JSON.stringify(bad)).toThrow(/voice splitter/)
  })

  it('a run is a file of this computer and a stretch in order; a folder or a key the page sends is not read', () => {
    const run = { id: 'r1', path: '/Users/x/Bride & Gröom.mp4', startMs: 0, endMs: 1000 }
    expect(splitRunRequest({ ...run, outDir: '/tmp/theirs', key: 'k', ffmpeg: '/tmp/ff' })).toEqual(run)
    expect(splitRunRequest({ ...run, path: 'C:\\w\\a.mp3' }).path).toBe('C:\\w\\a.mp3')
    for (const path of ['\\\\host\\s\\a.mp3', '//host/a.mp3', 'https://x.test/a.mp3', 'a.mp3', '']) expect(() => splitRunRequest({ ...run, path }), path).toThrow(NOT_A_LOCAL_FILE)
    for (const bad of [null, [], { ...run, id: 3 }, { ...run, path: 4 }, { ...run, startMs: -1 }, { ...run, startMs: 1000 }, { ...run, startMs: NaN }, { ...run, startMs: -Infinity }, { ...run, endMs: NaN }, { ...run, endMs: Infinity }, { ...run, startMs: '0' }, { ...run, id: 'r'.repeat(101) }]) {
      expect(() => splitRunRequest(bad), JSON.stringify(bad)).toThrow(/^Splitting a sound expects/)
      // A person's file name goes from an error to the log.
      try { splitRunRequest(bad) } catch (err) { expect(String(err)).not.toMatch(/Gröom/) }
    }
    expect(splitCancelRequest({ id: 'r1' })).toBe('r1')
    expect(() => splitCancelRequest({})).toThrow(/id of its run/)
  })

  it('the size is the status’s own, in the helper’s millions, and is there whenever a press would fetch', () => {
    // The file the helper pins today, read from it: the sentence is worked out, never typed.
    const helper = readFileSync(join(__dirname, '../sidecar/forge_sidecar/capabilities/separate.py'), 'utf8')
    const bytes = Number(/^MODEL_BYTES = ([\d_]+)$/m.exec(helper)![1].replaceAll('_', ''))
    expect(splitSizeNote({ bytes })).toBe('First gets a 59 MB file, once')
    expect(splitSizeNote({ bytes: 114_538_221 })).toBe('First gets a 115 MB file, once')
    const absent = { present: false, bytes }
    const present = { present: true, bytes }
    expect(splitNote({ helper: false, again: true, model: absent })).toBe('Needs the AI helper (Settings)')
    expect(splitNote({ helper: true, again: false, model: absent })).toBe('First gets a 59 MB file, once')
    expect(splitNote({ helper: true, again: true, model: absent })).toBe('Makes its missing files again. First gets a 59 MB file, once')
    expect(splitNote({ helper: true, again: true, model: present })).toBe('Makes its missing files again')
    expect(splitNote({ helper: true, again: false, model: present })).toBeNull()
    expect(splitNote({ helper: true, again: false, model: null })).toBeNull()
  })

  it('the progress says which of the two it is doing', () => {
    expect(splitProgressLine({ stage: 'model', progress: 0.424 })).toBe('Getting the voice splitter… 42%')
    expect(splitProgressLine({ stage: 'split', progress: 1 })).toBe('Splitting vocals and music… 100%')
    expect(splitProgressLine({ stage: 'split', progress: null })).toBe('Splitting vocals and music…')
  })
})

describe('the words on screen', () => {
  it('are the plan’s', () => {
    expect([SPLIT_LABEL, SPLIT_TITLE, OWN_SOUND_OFF, SPLIT_BUSY, STOP_SPLIT]).toEqual([
      'Split vocals and music',
      "Makes a Vocals lane and a Music lane, and turns the original's sound off",
      "This clip's own sound is off",
      'One clip is being split already',
      'Stop splitting'
    ])
    expect(SPLIT_MUTED).toBe('This clip is muted. Unmute it first, then split it.')
    expect(SPLIT_NO_SOUND).toBe('A held frame, or a clip with a changing speed, plays no sound to split.')
    expect(SPLIT_FILE_MISSING).toBe('This file is missing. Use Relink in Upload first.')
    expect(SPLIT_LANDED).toBe("Vocals and Music now have their own lanes, and the original's sound is off. Undo puts it all back.")
    expect(SPLIT_CLIP_CHANGED).toBe('The clip changed while it was being split. Press Split again: the work done so far is kept.')
  })

  it('never name the app’s own business (M30)', () => {
    const said = Object.entries({ ...splitWords, ...channelWords, SPLIT_NOTE }).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value] as const] : []))
    expect(said.length).toBeGreaterThan(15)
    for (const [name, words] of said) expect(words, name).not.toMatch(/sidecar|stem|\bmodel\b|onnx|core ?ml/i)
  })
})
