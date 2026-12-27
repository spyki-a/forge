import { describe, expect, it } from 'vitest'
import { levelPropSounds, levelsAsFound, recordedPeak, unlevelPropSounds } from '@shared/edit/propSoundLevel'
import { PROP_SOUND_GAIN, setPropSounds, withPropSounds } from '@shared/edit/propSounds'
import { gainAtPosition } from '@shared/render/audibility'
import { emptyProject, isPropSound, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'

/*
 * How loud a prop's sound is (src/shared/edit/propSoundLevel.ts): as far under
 * a voice recorded quietly as under a loud one. What comes out in a file is
 * tests/integration/propSounds.int.test.ts, when the reading lands
 * tests/renderer/propSoundsStore.test.ts.
 */

const APP = '/Applications/3dit.app/Contents/Resources/assets/app_props'
const asset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/v/${id}.mov`, name: id, kind: 'video', durationFrames: 3000, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10, ...over
})
const camera = asset('camera', { path: `${APP}/camera.png`, kind: 'image', fps: null, hasAudio: false, library: true })
const clip = (id: string, assetId: string, trackId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
/** A camera at frame 300 with its sound, over these clips. */
const scene = (clips: Clip[], assets: MediaAsset[], tracks: (t: Track) => Track = (t) => t): Project => {
  const empty = emptyProject()
  return withPropSounds({ ...empty, tracks: empty.tracks.map(tracks), assets: [camera, ...assets], clips: [...clips, clip('c', 'camera', 'v2', 300)] }, ['c'])
}
const levelOf = (p: Project, peaks: Record<string, number | null>): number => {
  const out = levelPropSounds(p, (a) => peaks[a.id])
  expect(out.unread).toEqual([])
  return out.project.clips.find(isPropSound)!.volume
}
const talk = clip('talk', 'talk', 'v1', 0, { duration: 3000 })

describe('how loud a file was recorded', () => {
  /** Twenty readings a second, each second at the peak given. */
  const file = (...seconds: number[]): Parameters<typeof recordedPeak>[0] => ({ values: seconds.flatMap((p) => Array.from({ length: 20 }, (_, i) => (i % 5 === 0 ? [-p, p * 0.6] : [-p / 9, p / 9])).flat()), buckets: seconds.length * 20, durationMs: seconds.length * 1000 })

  it('is the peak it mostly reaches: not its pauses, and not the one bump on the table', () => {
    expect(recordedPeak(file(...Array<number>(12).fill(0.06)))).toBeCloseTo(0.06, 9)
    expect(recordedPeak(file(...Array<number>(12).fill(0.06), ...Array<number>(30).fill(0.001)))).toBeCloseTo(0.06, 9)
    expect(recordedPeak(file(...Array<number>(12).fill(0.06), 0.9))).toBeCloseTo(0.06, 9)
    // A breath between two sentences is not a quieter voice.
    expect(recordedPeak(file(0.06, 0.01, 0.01, 0.06, 0.01, 0.01, 0.06, 0.01, 0.01))).toBeCloseTo(0.06, 9)
  })

  it('is read the same from a long file, whose readings are far apart', () => {
    const hours = Array.from({ length: 4000 }, (_, i) => (i % 3 === 0 ? [-0.2, 0.1] : [-0.15, 0.1])).flat()
    expect(recordedPeak({ values: hours, buckets: 4000, durationMs: 4 * 3600_000 })).toBeCloseTo(0.15, 9)
  })

  it('is nothing for a file in which nobody spoke, and for one with no sound', () => {
    expect(recordedPeak(file(0.001, 0.002, 0.001))).toBeNull()
    expect(recordedPeak({ values: [], buckets: 0, durationMs: 0 })).toBeNull()
  })
})

describe('the level of a prop’s sound', () => {
  it('is as far under a quiet voice as under a loud one, and under the voice as loud as the person set it', () => {
    const p = scene([talk], [asset('talk')])
    expect(p.clips.find(isPropSound)!.volume).toBe(PROP_SOUND_GAIN)
    const [loud, quiet] = [levelOf(p, { talk: 0.6 }), levelOf(p, { talk: 0.06 })]
    expect(loud / quiet).toBeCloseTo(10, 1)
    // The number measured in exports of a talk with that peak: 8 dB under it.
    expect(levelOf(p, { talk: 0.4192 })).toBeCloseTo(0.5869, 3)
    expect(levelOf(scene([{ ...talk, volume: 0.5 }], [asset('talk')]), { talk: 0.6 })).toBeCloseTo(loud / 2, 3)
    // Where the person has drawn a volume line, it is the line there.
    const line = [{ frame: 0, value: 1 }, { frame: 290, value: 1 }, { frame: 300, value: 0.25 }]
    expect(levelOf(scene([{ ...talk, keyframes: { volume: line } }], [asset('talk')]), { talk: 0.6 })).toBeCloseTo(loud / 4, 3)
  })

  it('is never past full level and never off the fader', () => {
    const p = scene([talk], [asset('talk')])
    expect([levelOf(p, { talk: 1 }), levelOf(p, { talk: 0.0051 })]).toEqual([1, 0.01])
  })

  it('goes by the loudest of what plays there, and by the nearest when nothing does', () => {
    const song = clip('song', 'song', 'a1', 0, { duration: 3000 })
    const both = [asset('talk'), asset('song')]
    const talkAlone = levelOf(scene([talk], both), { talk: 0.3 })
    expect(levelOf(scene([talk, song], both), { talk: 0.3, song: 0.1 })).toBe(talkAlone)
    expect(levelOf(scene([talk, song], both), { talk: 0.1, song: 0.3 })).toBe(talkAlone)
    // The talk is over at 200, the song begins long after the prop.
    const apart = scene([{ ...talk, duration: 200 }, { ...song, start: 1000 }], both)
    expect(levelOf(apart, { talk: 0.3, song: 0.9 })).toBe(talkAlone)
    // A silent shot is nothing to be heard with.
    expect(levelOf(scene([{ ...talk, duration: 200 }, clip('shot', 'shot', 'v1', 200, { duration: 900 })], [asset('talk'), asset('shot')]), { talk: 0.3, shot: null })).toBe(talkAlone)
  })

  it.each<[string, (p: { talk: Clip; other: Clip; asset: MediaAsset }) => { clip?: Partial<Clip>; asset?: Partial<MediaAsset>; track?: Partial<Track> }]>([
    ['muted', () => ({ clip: { muted: true } })],
    ['on a muted track', () => ({ track: { muted: true } })],
    ['turned all the way down', () => ({ clip: { volume: 0 } })],
    ['lifted off onto a track of its own', () => ({ clip: { audioDetached: true } })],
    ['the Library’s', () => ({ asset: { library: true } })],
    ['one the Director brought', () => ({ asset: { broughtBy: 'director.sound' } })],
    ['on a file that is missing', () => ({ asset: { offline: true } })],
    ['without a sound of its own', () => ({ asset: { hasAudio: false } })]
  ])('never by a sound that is %s', (_what, over) => {
    const o = over({ talk, other: talk, asset: asset('other') })
    const p = scene([talk, clip('other', 'other', 'a2', 0, { duration: 3000, ...o.clip })], [asset('talk'), asset('other', o.asset)], (t) => (t.id === 'a2' ? { ...t, ...o.track } : t))
    expect(levelOf(p, { talk: 0.1, other: 1 })).toBe(levelOf(scene([talk], [asset('talk')]), { talk: 0.1 }))
  })

  it('is given once: one the person has set is as they left it, in either direction', () => {
    // Told by its number: none of the fader's thousand places is the one it lands with.
    for (let place = 0; place <= 1000; place++) expect(gainAtPosition(place / 1000)).not.toBe(PROP_SOUND_GAIN)
    const p = levelPropSounds(scene([talk], [asset('talk')]), () => 0.06).project
    expect(levelPropSounds(p, () => 0.9).project).toBe(p)
    const theirs = { ...p, clips: p.clips.map((c) => (isPropSound(c) ? { ...c, volume: 0.8 } : c)) }
    expect(levelPropSounds(theirs, () => 0.06).project).toBe(theirs)
  })

  it('waits for a file that has not been read, and says which', () => {
    const p = scene([talk, clip('later', 'other', 'a1', 2000)], [asset('talk'), asset('other')])
    const out = levelPropSounds(p, () => undefined)
    expect([out.project === p, out.unread.map((a) => a.id)]).toEqual([true, ['talk']])
  })

  it('stays as it landed with nothing else to hear, until there is', () => {
    const p = scene([], [])
    expect(levelPropSounds(p, () => 0.06)).toEqual({ project: p, unread: [] })
    expect(levelOf({ ...p, assets: [...p.assets, asset('talk')], clips: [...p.clips, talk] }, { talk: 0.06 })).toBeCloseTo(0.084, 4)
  })

  it('and is no graphic’s sound’s, nor one that is a prop’s no more', () => {
    const p = scene([talk], [asset('talk')])
    const others = { ...p, clips: p.clips.map((c) => (isPropSound(c) ? { ...c, generatedBy: { rule: 'clips.graphic', reason: 'tick' } } : c)) }
    expect(levelPropSounds(others, () => 0.06).project).toBe(others)
  })
})

describe('once nothing is left to hear it with', () => {
  const peaks: Record<string, number | null> = { talk: 0.06, song: 0.3, hum: null }
  const recorded = (a: MediaAsset): number | null | undefined => peaks[a.id]
  const files = [asset('talk'), asset('song'), asset('hum'), asset('unread')]
  /** The scene with these clips, its sound at its level. */
  const levelled = (...clips: Clip[]): Project => levelPropSounds(scene(clips, files), recorded).project
  const without = (p: Project, ...ids: string[]): Project => ({ ...p, clips: p.clips.filter((c) => !ids.includes(c.id)) })
  const volume = (p: Project): number => p.clips.find(isPropSound)!.volume
  const after = (edited: Project): number => {
    const out = unlevelPropSounds(edited, recorded)
    expect(out.unread).toEqual([])
    return volume(out.project)
  }
  const at = (p: Project, id: string, over: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...over } : c)) })
  const set = (p: Project, volume: number): Project => at(p, p.clips.find(isPropSound)!.id, { volume })

  it.each<[string, (p: Project) => Project]>([
    ['deleted', (p) => without(p, 'talk')],
    ['muted', (p) => at(p, 'talk', { muted: true })],
    ['turned all the way down', (p) => at(p, 'talk', { volume: 0 })],
    ['with a line drawn at the bottom all along it', (p) => at(p, 'talk', { keyframes: { volume: [{ frame: 0, value: 0 }, { frame: 2000, value: 0 }] } })],
    ['on a track that is muted now', (p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === 'v1' ? { ...t, muted: true } : t)) })]
  ])('the talk %s: it is as it landed again, and gets that level again when the talk is back', (_what, edit) => {
    const p = levelled(talk)
    expect(volume(p)).toBe(0.084)
    const alone = unlevelPropSounds(edit(p), recorded).project
    expect('propSoundLevel' in alone.clips.find(isPropSound)!).toBe(false)
    // The other way it stays with them: the talk is heard, and it lands anew.
    expect(volume(levelPropSounds({ ...p, clips: [...without(p, 'talk').clips.map((c) => alone.clips.find((a) => a.id === c.id)!), talk] }, recorded).project)).toBe(0.084)
  })

  it('stays with something else to hear, near or far, and not for a file in which nobody spoke', () => {
    const beside = levelled(talk, clip('song', 'song', 'a1', 4000))
    expect(after(without(beside, 'talk'))).toBe(0.084)
    const hums = levelled(talk, clip('hum', 'hum', 'a1', 0, { duration: 3000 }))
    expect(after(without(hums, 'talk'))).toBe(PROP_SOUND_GAIN)
    // A line that is down somewhere and up elsewhere is something to hear.
    expect(after(at(hums, 'talk', { keyframes: { volume: [{ frame: 0, value: 0 }, { frame: 2000, value: 1 }] } }))).toBe(0.084)
  })

  it('one that waits with its prop too, for the switch or for a track, and one the person set waits as it was', () => {
    const p = levelled(talk)
    const later = (from: Project): Project => {
      const off = setPropSounds(from, false)
      const out = unlevelPropSounds(without(off, 'talk'), recorded)
      expect(out.unread).toEqual([])
      return out.project
    }
    const back = setPropSounds(later(p), true)
    expect([volume(back), back.clips.find(isPropSound)!.start]).toEqual([PROP_SOUND_GAIN, 300])
    const theirs = later(set(p, 0.3))
    expect(volume(setPropSounds(theirs, true))).toBe(0.3)
    // With the talk there it is no news, and the same project.
    const off = setPropSounds(p, false)
    expect(unlevelPropSounds(off, recorded).project).toBe(off)
  })

  it('one the person set stays, whatever goes', () => {
    const edited = without(set(levelled(talk), 0.3), 'talk')
    expect(unlevelPropSounds(edited, recorded).project).toBe(edited)
  })

  it('however many edits it takes: it knows the level the app gave it, whatever became of the talk since', () => {
    const p = levelled(talk, clip('song', 'song', 'a1', 4000))
    const steps: [string, (p: Project) => Project][] = [
      ['one after the other', (q) => without(q, 'song')],
      ['the talk moved, and cut short', (q) => at(q, 'talk', { start: 900, duration: 200 })],
      ['the talk turned up', (q) => at(q, 'talk', { volume: 1.5 })],
      ['a song put nearer to it than the talk', (q) => ({ ...q, clips: [...q.clips, clip('near', 'song', 'a1', 290)] })]
    ]
    for (const [what, step] of steps) {
      const between = unlevelPropSounds(step(p), recorded).project
      expect(volume(between), what).toBe(0.084)
      expect(after(without(between, 'talk', 'song', 'near')), what).toBe(PROP_SOUND_GAIN)
      expect(after(without(set(between, 0.3), 'talk', 'song', 'near')), what).toBe(0.3)
    }
  })

  it('a gesture goes on from the levels it found, and not from those of its last step', () => {
    const p = levelled(talk)
    const step = (from: Project, volume: number): Project => levelPropSounds(unlevelPropSounds(levelsAsFound(p, at(from, 'talk', { volume })), recorded).project, recorded).project
    const down = step(p, 0)
    expect(volume(down)).toBe(PROP_SOUND_GAIN)
    // On the way up the talk is first all but silent.
    expect(volume(step(down, 0.01))).toBe(0.084)
    expect(step(step(down, 0.01), 1)).toEqual(p)
    // One the person set in it is as they set it, and one that came in it has its own.
    expect(volume(levelsAsFound(p, set(p, 0.3)))).toBe(0.3)
    expect(levelsAsFound(p, p)).toBe(p)
    const quiet = { ...p, clips: p.clips.filter((c) => !isPropSound(c)) }
    expect(levelsAsFound(quiet, p)).toBe(p)
  })

  it('waits for a file that has not been read, which may be a voice', () => {
    const p = levelled(talk)
    const edited = { ...p, clips: [...without(p, 'talk').clips, clip('u', 'unread', 'a1', 0)] }
    const out = unlevelPropSounds(edited, recorded)
    expect([out.project === edited, out.unread.map((a) => a.id)]).toEqual([true, ['unread']])
  })

  it('is the same project when nothing changes, and is not looked for with no sound of a prop in it', () => {
    const p = levelled(talk)
    expect(unlevelPropSounds(p, recorded).project).toBe(p)
    const none = { ...p, clips: p.clips.filter((c) => !isPropSound(c)) }
    expect(unlevelPropSounds(without(none, 'talk'), () => { throw new Error('asked') }).project.clips).toHaveLength(1)
  })
})
