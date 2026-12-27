import { basename } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_PROP_FILES } from '@shared/assets/catalog'
import { APP_SOUND_SECONDS, soundOfProp } from '@shared/assets/propSounds'
import { PROP_RULE, clearGenerated, clearProps } from '@shared/automation/apply'
import {
  PROP_SOUND_GAIN,
  setPropSounds,
  settlePropSounds,
  withPropSounds,
  withRemadeSounds,
  withoutMissingSounds
} from '@shared/edit/propSounds'
import { copySelection, detachAudio, duplicateSelection, moveMany, pasteClipboard, rippleDelete } from '@shared/edit/recipes'
import { removeWithFollowers, silenceGraphics } from '@shared/graphics/apply'
import { deserializeProject, serializeProject } from '@shared/project'
import { convertFrameRate } from '@shared/project/frameRate'
import { buildRenderPlan } from '@shared/render/plan'
import {
  MAX_TRACKS,
  PROP_SOUND_LANE_NAME,
  PROP_SOUND_RULE,
  addTrack,
  clipEnd,
  crossfadeAt,
  emptyProject,
  isPropSound,
  lastClipEnd,
  projectDuration,
  splitClip,
  trackCount,
  trackLimitReached,
  trimEnd,
  trimStart,
  type Clip,
  type MediaAsset,
  type Project,
  type Track
} from '@shared/timeline'

/*
 * The sound a prop of the app's own brings (src/shared/edit/propSounds.ts):
 * which, when, on which track, and what becomes of it when its prop is moved,
 * trimmed, split, copied, changed for another or deleted. The store's doors
 * are tests/renderer/propSoundsStore.test.ts, the files propSoundFiles.test.ts,
 * the export tests/integration/propSounds.int.test.ts.
 */

const FPS = 30
const MAC = '/Applications/3dit.app/Contents/Resources/assets'
const picture = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `${MAC}/app_props/${id}.png`, name: id, kind: 'image', durationFrames: 300, width: 768, height: 768, fps: null, hasVideo: true, hasAudio: false, size: 10, library: true, ...over
})
const talk: MediaAsset = { ...picture('talk'), path: '/v/talk.mov', kind: 'video', durationFrames: 3000, fps: 30, hasAudio: true, library: undefined }
const clip = (id: string, assetId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'v2', start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const ruled = (id: string, assetId: string, start: number): Clip => clip(id, assetId, start, { generatedBy: { rule: PROP_RULE, reason: 'said' } })

const PROPS = ['camera', 'dog', 'rain_cloud', 'fire', 'umbrella', 'airplane'].map((id) => picture(id))
const scene = (clips: Clip[], over: Partial<Project> = {}): Project => ({
  ...emptyProject(), assets: [talk, ...PROPS], clips: [clip('talk', 'talk', 0, { trackId: 'v1', duration: 3000 }), ...clips], ...over
})
/** The clips placed as the store's doors place them. */
const placed = (...clips: Clip[]): Project => withPropSounds(scene(clips), clips.map((c) => c.id))

const sounds = (p: Project): Clip[] => p.clips.filter(isPropSound)
const soundOf = (p: Project, prop: string): Clip => {
  const [sound, ...more] = sounds(p).filter((c) => c.forGraphic === prop)
  expect([prop, sound !== undefined, more.length]).toEqual([prop, true, 0])
  return sound
}
const fileOf = (p: Project, c: Clip): string => basename(p.assets.find((a) => a.id === c.assetId)!.path)
const lanes = (p: Project): Track[] => p.tracks.filter((t) => t.name === PROP_SOUND_LANE_NAME)
/** [prop, file, start] of every sound there is, in time. */
const heard = (p: Project): [string, string, number][] => sounds(p).sort((a, b) => a.start - b.start).map((c) => [c.forGraphic!, fileOf(p, c), c.start])
/** No two sounds of ours over each other on one track. */
const apart = (p: Project): boolean => sounds(p).every((a) => sounds(p).every((b) => a === b || a.trackId !== b.trackId || clipEnd(a) <= b.start || clipEnd(b) <= a.start))
/** The edit `recipe`, as the store's update makes it. */
const edit = (p: Project, recipe: (p: Project) => Project): Project => settlePropSounds(p, recipe(p))
const move = (p: Project, id: string, start: number, over: Partial<Clip> = {}): Project => edit(p, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === id ? { ...c, start, ...over } : c)) }))
const remove = (p: Project, ...ids: string[]): Project => edit(p, (q) => removeWithFollowers(q, ids))
/** Every clip there `of` which is cut in two at that frame, as S cuts it: the second halves are `half-<frame>` and, of a sound, `sound-<frame>`. */
const cutAt = (p: Project, at: number, of: (c: Clip) => boolean): Project =>
  edit(p, (q) => ({ ...q, clips: q.clips.flatMap((c) => {
    const halves = of(c) ? splitClip(c, at) : null
    return halves ? [halves[0], { ...halves[1], id: `${isPropSound(c) ? 'sound' : 'half'}-${at}` }] : [c]
  }) }))
const full = (p: Project): Project => {
  while (p.tracks.length < MAX_TRACKS) p = addTrack(p, 'video')
  return p
}

describe('a prop that lands', () => {
  it('brings its own sound, from its first frame, whole, on a track of its own', () => {
    const p = placed(clip('c', 'camera', 100))
    const sound = soundOf(p, 'c')
    expect(sound).toMatchObject({
      start: 100, inPoint: 0, duration: Math.ceil(APP_SOUND_SECONDS.shutter * FPS), volume: PROP_SOUND_GAIN, forGraphic: 'c',
      generatedBy: { rule: PROP_SOUND_RULE, reason: 'comes with the camera' }
    })
    expect(sound.duration / FPS).toBeGreaterThanOrEqual(APP_SOUND_SECONDS.shutter)
    expect(p.assets.at(-1)).toMatchObject({ path: `${MAC}/app_sounds/shutter.wav`, name: 'shutter', kind: 'audio', hasAudio: true, hasVideo: false, library: true, broughtBy: PROP_SOUND_RULE, durationFrames: sound.duration })
    expect(lanes(p)).toEqual([expect.objectContaining({ kind: 'audio', id: sound.trackId, muted: false, locked: false })])
    // Nothing else of the project is another object.
    expect(p.clips.slice(0, 2)).toEqual(scene([clip('c', 'camera', 100)]).clips)
    expect(p.tracks.slice(0, 4)).toEqual(emptyProject().tracks)
  })

  it('every prop the app ships has one to bring, beside it in the same copy of the app, on both systems', () => {
    for (const root of [MAC, 'C:\\3dit\\resources\\assets']) {
      const sep = root.includes('\\') ? '\\' : '/'
      for (const file of APP_PROP_FILES) {
        const prop = picture('p', { path: [root, 'app_props', file].join(sep) })
        const p = withPropSounds({ ...scene([clip('c', 'p', 0)]), assets: [talk, prop] }, ['c'])
        expect(p.assets.at(-1)!.path).toBe([root, 'app_sounds', `${soundOfProp(file)}.wav`].join(sep))
      }
    }
  })

  it('one file in the project, however often it is heard', () => {
    const p = placed(clip('a', 'camera', 0), clip('b', 'camera', 200))
    expect(new Set(sounds(p).map((c) => c.assetId)).size).toBe(1)
    expect(p.assets).toHaveLength(1 + PROPS.length + 1)
    // One found again from this computer's own copy is the same file, whoever put it there, and however its folders are written.
    const known: MediaAsset = { ...p.assets.at(-1)!, id: 'known', broughtBy: undefined }
    const using = (over: Partial<MediaAsset>, prop: Partial<MediaAsset> = {}): string =>
      soundOf(withPropSounds({ ...scene([clip('c', 'camera', 0)]), assets: [talk, picture('camera', prop), { ...known, ...over }] }, ['c']), 'c').assetId
    expect(using({})).toBe('known')
    expect(using({ path: 'C:/3dit/assets/app_sounds/shutter.wav' }, { path: 'C:\\3dit\\assets\\app_props\\camera.png' })).toBe('known')
    // One the person took from there themselves is theirs, and stays theirs: Clear would take ours, and leaves it.
    expect(using({ library: undefined })).not.toBe('known')
  })

  it.each<[string, Partial<MediaAsset>]>([
    ['a person’s own camera.png, though it stands at that very path', { library: undefined }],
    ['a person’s camera.png in the Library’s own folder', { path: '/Users/me/pack/props/camera.png' }],
    ['an old pack’s camera', { path: '/Users/me/pack/library/props_3d/camera_3d.png' }],
    ['a sticker', { path: '/Users/me/pack/library/raster/1f4f7.png' }],
    ['a prop whose file is not on this computer', { offline: true }]
  ])('%s brings nothing', (_what, over) => {
    const before = { ...scene([clip('c', 'camera', 0)]), assets: [talk, picture('camera', over)] }
    expect(withPropSounds(before, ['c'])).toBe(before)
  })

  it('nor does a clip nobody asked about: props placed before there were sounds stay as they were', () => {
    const old = scene([clip('old', 'dog', 0), clip('new', 'camera', 300)])
    expect(heard(withPropSounds(old, ['new']))).toEqual([['new', 'shutter.wav', 300]])
    // And an edit of an old project adds nothing.
    expect(move(old, 'old', 40).clips).toEqual(scene([clip('old', 'dog', 40), clip('new', 'camera', 300)]).clips)
  })

  it('a print of a prop has the prop’s sound', () => {
    const print = picture('print', { path: '/data/prints/x.png', cutout: { of: 'dog', cut: 'clear', box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots', dot: 0.01, ink: '#000000', paper: '#ffffff' } } })
    const p = withPropSounds({ ...scene([clip('c', 'print', 0)]), assets: [talk, ...PROPS, print] }, ['c'])
    expect(heard(p)).toEqual([['c', 'dog.wav', 0]])
  })

  it('asked twice, it has one sound', () => {
    const p = placed(clip('c', 'camera', 0))
    expect(withPropSounds(p, ['c'])).toBe(p)
  })
})

describe('the track', () => {
  it('two at once are on two tracks, and the first is used again as soon as it is free', () => {
    const p = placed(clip('a', 'rain_cloud', 0), clip('b', 'dog', 10, { trackId: 'v1' }), clip('c', 'camera', 200))
    expect(lanes(p)).toHaveLength(2)
    expect([soundOf(p, 'a').trackId, soundOf(p, 'b').trackId, soundOf(p, 'c').trackId]).toEqual([lanes(p)[0].id, lanes(p)[1].id, lanes(p)[0].id])
    expect(apart(p)).toBe(true)
  })

  it('never one of the person’s, the Director’s, the graphics’, or a locked one', () => {
    const track = (id: string, over: Partial<Track>): Track => ({ id, kind: 'audio', name: PROP_SOUND_LANE_NAME, muted: false, hidden: false, locked: false, ...over })
    const base = scene([clip('c', 'camera', 0)])
    const others = [track('mine', { name: 'A3' }), track('graphics', { name: 'Graphic sounds' }), track('ad', { director: true }), track('shut', { locked: true }), track('film', { kind: 'video' })]
    const p = withPropSounds({ ...base, tracks: [...base.tracks, ...others] }, ['c'])
    expect(p.tracks).toHaveLength(base.tracks.length + others.length + 1)
    expect(soundOf(p, 'c').trackId).toBe(p.tracks.at(-1)!.id)
    // One of ours that is muted is still ours: the person muted these sounds.
    const muted = withPropSounds({ ...base, tracks: [...base.tracks, track('quiet', { muted: true })] }, ['c'])
    expect(soundOf(muted, 'c').trackId).toBe('quiet')
  })

  it('with the most tracks a person can have, a prop is heard as in any film: the sounds have tracks of their own number', () => {
    const before = full(scene([clip('a', 'rain_cloud', 0), clip('b', 'dog', 10, { trackId: 'v1' }), clip('c', 'fire', 12, { trackId: 'v3' })]))
    const p = withPropSounds(before, ['a', 'b', 'c'])
    expect(heard(p)).toEqual([['a', 'rain.wav', 0], ['b', 'dog.wav', 10]])
    // None of the person's was taken or named for them.
    expect(p.tracks.slice(0, MAX_TRACKS)).toEqual(before.tracks)
    expect(p.tracks.slice(MAX_TRACKS).map((t) => [t.kind, t.name])).toEqual([1, 2].map(() => ['audio', PROP_SOUND_LANE_NAME]))
    expect(new Set(p.tracks.map((t) => t.id)).size).toBe(MAX_TRACKS + 2)
    expect(apart(p)).toBe(true)
    // And nobody's next track is refused for them, or let in: the person has twelve.
    expect([trackCount(p), trackLimitReached(p)]).toEqual([MAX_TRACKS, true])
  })

  it('and never is it the person’s that is counted full for them: two of ours at the most, beside as many of theirs as there were ever room for', () => {
    const p = placed(...['camera', 'dog', 'rain_cloud', 'fire'].map((asset, i) => clip(asset, asset, 300, { trackId: `v${i + 2}` })))
    // Two together are heard, and the others are there without a sound.
    expect(heard(p).map(([id]) => id)).toEqual(['camera', 'dog'])
    expect(lanes(p)).toHaveLength(2)
    expect(trackLimitReached(p)).toBe(false)
    let most = p
    while (!trackLimitReached(most)) most = addTrack(most, 'video')
    expect(most.tracks.filter((t) => !lanes(p).includes(t))).toHaveLength(MAX_TRACKS)
    expect(addTrack(most, 'video')).toBe(most)
    // A track of the Director's of that name, or a picture's, is theirs.
    const named: Track = { ...lanes(p)[0], id: 'x', director: true }
    expect(trackCount({ tracks: [named, { ...named, director: undefined, kind: 'video' }, lanes(p)[0]] })).toBe(2)
  })

  it('a second one is heard as the first is: muted by the person, or alone', () => {
    const base = placed(clip('a', 'umbrella', 300))
    for (const set of [{ muted: true }, { solo: true }] as const) {
      const as = { ...base, tracks: base.tracks.map((t) => (t === lanes(base)[0] ? { ...t, ...set } : t)) }
      const p = withPropSounds({ ...as, clips: [...as.clips, clip('b', 'dog', 305, { trackId: 'v1' })] }, ['b'])
      expect(lanes(p).map((t) => ({ muted: t.muted, solo: t.solo }))).toEqual([1, 2].map(() => ({ muted: 'muted' in set, solo: 'solo' in set ? true : undefined })))
      // And one moved over it, which needs the second then.
      const far = { ...as, clips: [...as.clips, clip('b', 'dog', 900, { trackId: 'v1' })] }
      const moved = move(withPropSounds(far, ['b']), 'b', 305)
      expect(lanes(moved)).toHaveLength(2)
      expect(new Set(lanes(moved).map((t) => `${t.muted} ${t.solo}`)).size).toBe(1)
    }
  })

  it('goes with the last sound on it, so that nothing else lands on it, but one the person muted waits for the next', () => {
    const p = placed(clip('a', 'camera', 300), clip('b', 'dog', 300, { trackId: 'v1' }))
    expect(lanes(p)).toHaveLength(2)
    const one = remove(p, 'b')
    expect(lanes(one)).toEqual([lanes(p)[0]])
    expect(remove(p, 'a', 'b').tracks).toEqual(emptyProject().tracks)
    expect(remove(one, soundOf(one, 'a').id).tracks).toEqual(emptyProject().tracks)
    expect(edit(p, (q) => setPropSounds(q, false)).tracks).toEqual(emptyProject().tracks)
    const muted = { ...p, tracks: p.tracks.map((t) => (lanes(p).includes(t) ? { ...t, muted: true } : t)) }
    const quiet = remove(muted, 'a', 'b')
    expect(lanes(quiet)).toEqual([lanes(muted)[0]])
    const next = withPropSounds({ ...quiet, clips: [...quiet.clips, clip('c', 'fire', 50)] }, ['c'])
    expect([soundOf(next, 'c').trackId, lanes(next).length]).toEqual([lanes(muted)[0].id, 1])
    // One a person's own sound stands on is theirs too.
    const shared = { ...one, clips: [...one.clips, clip('mine', 'talk', 900, { trackId: lanes(one)[0].id })] }
    expect(lanes(remove(shared, 'a'))).toHaveLength(1)
  })

  it('and Detach audio never puts a voice on it', () => {
    const base = placed(clip('a', 'camera', 300))
    const [lane] = lanes(base)
    // Emptied by hand: its sound dragged off to a track of theirs.
    const p = { ...base, tracks: base.tracks.filter((t) => t.kind === 'video' || t === lane), clips: base.clips.filter((c) => !isPropSound(c)) }
    const out = detachAudio(p, 'talk')
    expect(out.ok && out.project.clips.find((c) => c.id === out.audioClipId)!.trackId).not.toBe(lane.id)
    expect(out.ok && out.project.tracks.find((t) => t.id === lane.id)).toEqual(lane)
  })
})

describe('two close together', () => {
  it('of those the app placed less than a second apart only the first is heard', () => {
    const p = placed(ruled('a', 'camera', 0), ruled('b', 'dog', 29), ruled('c', 'fire', 30), ruled('d', 'dog', 40))
    expect(heard(p).map(([id]) => id)).toEqual(['a', 'c'])
    // The first in time, and not the first that was made.
    expect(heard(placed(ruled('later', 'dog', 115), ruled('sooner', 'camera', 100))).map(([id]) => id)).toEqual(['sooner'])
  })

  it('at the same moment one, and it is the first of them', () => {
    expect(heard(placed(ruled('a', 'camera', 0), { ...ruled('b', 'dog', 0), trackId: 'v3' })).map(([id]) => id)).toEqual(['a'])
    // A poster's props land together.
    const onPoster = (id: string, asset: string, start: number): Clip => clip(id, asset, start, { poster: { line: 'l', part: id } as unknown as Clip['poster'] })
    expect(heard(placed(onPoster('a', 'camera', 0), onPoster('b', 'dog', 12))).map(([id]) => id)).toEqual(['a'])
  })

  it('one placed by hand is always heard', () => {
    expect(heard(placed(ruled('a', 'camera', 0), clip('b', 'dog', 10))).map(([id]) => id)).toEqual(['a', 'b'])
  })

  it('and a prop nobody hears holds no other back', () => {
    const p = withPropSounds(scene([clip('old', 'dog', 0), ruled('b', 'camera', 10)]), ['b'])
    expect(heard(p).map(([id]) => id)).toEqual(['b'])
  })
})

describe('where the Director already has a hit', () => {
  const LANE: Track = { id: 'ad', kind: 'audio', name: 'Sound design', muted: false, hidden: false, locked: false, director: true }
  /** The frames of these at which a camera placed there is heard, under this file of the Director's from frame 200. */
  const soundsAt = (file: string, frames: number[], over: { lane?: Partial<Track>; clip?: Partial<Clip>; path?: string } = {}): number[] => {
    const sfx: MediaAsset = { ...talk, id: 'sfx', path: over.path ?? `/Users/me/pack/sfxx/${file}`, kind: 'audio', hasVideo: false }
    return frames.filter((at) => {
      const base = scene([clip('c', 'camera', at), clip('hit', 'sfx', 200, { trackId: 'ad', duration: 112, ...over.clip })], { assets: [talk, ...PROPS, sfx] })
      return sounds(withPropSounds({ ...base, tracks: [...base.tracks, { ...LANE, ...over.lane }] }, ['c'])).length === 1
    })
  }

  it('on the frame a prop lands, or a few beside it, the prop brings none: nobody hears two on one hit', () => {
    // Loudest in its first frame, and it rings on for 1.8 s.
    expect(soundsAt('cinematic_boom.wav', [196, 197, 198, 200, 203, 204, 230])).toEqual([196, 197, 204, 230])
    // A braam whose blow is 0.555 s into it, begun a few frames in as one near the start of the film is.
    expect(soundsAt('unfa-braam-10s.mp3', [200, 212, 217, 219, 221, 300])).toEqual([200, 212, 221, 300])
    expect(soundsAt('unfa-braam-10s.mp3', [205, 209, 211, 217], { clip: { inPoint: 8 } })).toEqual([205, 217])
    expect(soundsAt('cinematic_boom.wav', [200], { path: 'C:\\pack\\sfxx\\cinematic_boom.wav' })).toEqual([])
  })

  it('but a riser or a swell only builds up to one: a prop placed under it is heard, at its peak too', () => {
    const frames = [199, 200, 205, 260, 289, 297, 311]
    expect(soundsAt('syntheffects-riser-long-3.75s.mp3', frames)).toEqual(frames)
    expect(soundsAt('fester-guitar-swell-3s.mp3', frames)).toEqual(frames)
  })

  it('and one that is muted is no hit', () => {
    expect(soundsAt('cinematic_boom.wav', [200], { lane: { muted: true } })).toEqual([200])
    expect(soundsAt('cinematic_boom.wav', [200], { clip: { muted: true } })).toEqual([200])
    // Nor is a file of the person's own on that track, whatever it is.
    expect(soundsAt('vows.wav', [200])).toEqual([200])
  })
})

describe('a file that is not in this copy of the app', () => {
  it('is left out of what an export draws from, and nothing else is; the project keeps it', () => {
    const p = { ...placed(clip('a', 'camera', 0), clip('b', 'dog', 300)), transcripts: {} }
    const at = (path: string): boolean => !path.endsWith('/shutter.wav')
    const drawn = withoutMissingSounds(p, at)
    expect(heard(drawn)).toEqual([['b', 'dog.wav', 300]])
    expect(drawn).toEqual({ ...p, clips: p.clips.filter((c) => c !== soundOf(p, 'a')) })
    // Its own footage gone is for the person to hear of, as it was.
    expect(withoutMissingSounds(p, (path) => !path.endsWith('.mov') && !path.endsWith('.png'))).toBe(p)
  })
})

describe('the end of the video', () => {
  it('is where its pictures end: a sound that rings on past it makes the video no longer', () => {
    const p = placed(clip('c', 'umbrella', 2990, { duration: 15 }))
    expect(clipEnd(soundOf(p, 'c'))).toBe(2990 + 51)
    expect([projectDuration(p), lastClipEnd(p)]).toEqual([3005, 3041])
    // Pasted alone it is an ordinary sound, and counts as one.
    const alone = { ...p, clips: p.clips.map((c) => (isPropSound(c) ? { ...c, forGraphic: undefined } : c)) }
    expect(projectDuration(alone)).toBe(3041)
  })
})

describe('what happens to the prop happens to its sound', () => {
  it('moved: it goes along, and a move of something else leaves it', () => {
    const p = placed(clip('a', 'camera', 100), clip('b', 'dog', 400))
    expect(heard(move(p, 'a', 40))).toEqual([['a', 'shutter.wav', 40], ['b', 'dog.wav', 400]])
    const other = move(p, 'talk', 20)
    expect(sounds(other)).toEqual(sounds(p))
  })

  it('a hundred steps of one drag are the one move', () => {
    let p = placed(clip('a', 'camera', 100))
    const whole = move(p, 'a', 0)
    for (let at = 99; at >= 0; at--) p = move(p, 'a', at)
    expect(sounds(p)).toEqual(sounds(whole))
  })

  it('a sound the person moved keeps its distance, and gets its head back when the start of the timeline cut it', () => {
    const p = placed(clip('a', 'umbrella', 100))
    const early = move(p, soundOf(p, 'a').id, 90, { volume: 0.2 })
    expect(soundOf(move(early, 'a', 130), 'a')).toMatchObject({ start: 120, volume: 0.2 })
    const cut = move(early, 'a', 4)
    expect(soundOf(cut, 'a')).toMatchObject({ start: 0, inPoint: 6, duration: 51 - 6 })
    expect(soundOf(move(cut, 'a', 60), 'a')).toMatchObject({ start: 50, inPoint: 0, duration: 51 })
  })

  it('moved with its sound selected too, or closed up with others by another length, it is as far from it as it was', () => {
    const p = placed(clip('a', 'camera', 100), clip('b', 'dog', 400))
    const both = edit(p, (q) => moveMany(q, ['a', soundOf(p, 'a').id], 25))
    expect(soundOf(both, 'a').start).toBe(125)
    // An edit that takes the sound's own track back by 5 and its prop by 60.
    const closed = edit(p, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === 'b' ? { ...c, start: 340 } : c.forGraphic === 'b' ? { ...c, start: 395 } : c)) }))
    expect(soundOf(closed, 'b').start).toBe(340)
  })

  it('Ripple delete of a prop closes its own track, and the sounds after it stay with their props', () => {
    const base = placed(clip('a', 'camera', 100), clip('b', 'dog', 400), clip('c', 'fire', 600, { trackId: 'v1' }))
    for (const picked of [['a'], ['a', soundOf(base, 'a').id]]) {
      const p = edit(base, (q) => removeWithFollowers(q, picked, rippleDelete))
      expect(heard(p)).toEqual([['b', 'dog.wav', 310], ['c', 'match.wav', 600]])
      expect(p.clips.find((c) => c.id === 'b')!.start).toBe(310)
    }
  })

  it('a clip that is pushed onto a sound that stays: the sound goes to another track, and a crossfade of the two is left', () => {
    // A copy of the camera's shutter, pasted alone, is a clip like any other and stands on the sounds' track.
    const p = placed(clip('a', 'umbrella', 100), clip('b', 'camera', 200))
    const [rain, shutter] = [soundOf(p, 'a'), soundOf(p, 'b')]
    const copy = { ...shutter, id: 'copy', start: 300, forGraphic: undefined }
    const with_ = { ...p, clips: [...p.clips, copy] }
    const pushed = edit(with_, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === 'copy' ? { ...c, start: 140 } : c)) }))
    expect(heard(pushed)).toEqual(heard(p))
    expect([soundOf(pushed, 'a').trackId === rain.trackId, soundOf(pushed, 'b').trackId, lanes(pushed).length]).toEqual([false, rain.trackId, 2])
    expect(pushed.clips.find((c) => c.id === 'copy')).toEqual({ ...copy, start: 140 })
    // And the other way round: moved onto the copy with others, it is where it was put, on another track.
    const nudged = edit(with_, (q) => moveMany(q, [shutter.id], 95))
    expect([soundOf(nudged, 'b').start, soundOf(nudged, 'b').trackId === rain.trackId, lanes(nudged).length]).toEqual([295, false, 2])
    // Joined by a crossfade they share their frames because somebody asked for it.
    const beside = { ...with_, clips: with_.clips.map((c) => (c.id === 'copy' ? { ...c, start: clipEnd(shutter) } : c)) }
    const faded = edit(beside, (q) => crossfadeAt(q, 'copy', 5))
    expect([faded.clips.find((c) => c.id === 'copy')!.start, soundOf(faded, 'b').trackId, lanes(faded).length]).toEqual([clipEnd(shutter) - 5, shutter.trackId, 1])
    // Until the one covers the other whole: that is no crossfade any more.
    const covered = edit(faded, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === shutter.id ? { ...c, duration: 90 } : c)) }))
    expect([soundOf(covered, 'b').start, soundOf(covered, 'b').trackId === shutter.trackId, lanes(covered).length]).toEqual([200, false, 2])
    // What lay over it before the edit is no news.
    const lay = edit(pushed, (q) => q)
    const over = { ...with_, clips: with_.clips.map((c) => (c.id === 'copy' ? { ...c, start: 140 } : c)) }
    expect([lay, soundOf(edit(over, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === 'copy' ? { ...c, volume: 1 } : c)) })), 'a')]).toEqual([pushed, rain])
  })

  it('trimmed at its start it is heard where the prop now starts; trimmed at its end it rings on', () => {
    const p = placed(clip('a', 'umbrella', 100))
    const trim = (fn: (c: Clip) => Clip): Project => edit(p, (q) => ({ ...q, clips: q.clips.map((c) => (c.id === 'a' ? fn(c) : c)) }))
    expect(soundOf(trim((c) => trimStart(c, 130, true)), 'a')).toMatchObject({ start: 130, inPoint: 0, duration: 51 })
    expect(soundOf(trim((c) => trimEnd(c, 110, 9999)), 'a')).toEqual(soundOf(p, 'a'))
  })

  it('split, the sound is the first part’s alone, and the switch gives the second none', () => {
    const p = placed(clip('a', 'camera', 100))
    const cut = edit(p, (q) => ({ ...q, clips: q.clips.flatMap((c) => (c.id === 'a' ? splitClip(c, 140)! : [c])) }))
    expect(heard(cut)).toEqual([['a', 'shutter.wav', 100]])
    expect(heard(setPropSounds(setPropSounds(cut, false), true))).toEqual([['a', 'shutter.wav', 100]])
    // Nor with the first part moved away from it.
    const alone = move(cut, 'a', 600)
    expect(heard(setPropSounds(setPropSounds(alone, false), true))).toEqual([['a', 'shutter.wav', 600]])
    // The first part deleted takes the sound with it. The second lands by itself then.
    const left = remove(cut, 'a')
    expect(sounds(left)).toEqual([])
    expect(heard(setPropSounds(setPropSounds(left, false), true)).map(([, file, at]) => [file, at])).toEqual([['shutter.wav', 140]])
    // The rate changed after, a part can be a frame off where the first ends, and is its later part still.
    for (let at = 101; at < 190; at++) {
      const parts = scene(splitClip(clip('a', 'camera', 100, { inPoint: 1 }), at)!)
      expect(heard(withPropSounds(convertFrameRate(parts, 24), parts.clips.map((c) => c.id))), `split at ${at}`).toEqual([['a', 'shutter.wav', 80]])
    }
    // And the same prop placed twice is no split one, one of them a single frame long.
    expect(heard(placed(clip('a', 'camera', 100, { duration: 1 }), clip('b', 'camera', 200)))).toHaveLength(2)
    // Split while the switch is off, it is the same.
    const off = edit(setPropSounds(p, false), (q) => ({ ...q, clips: q.clips.flatMap((c) => (c.id === 'a' ? splitClip(c, 140)! : [c])) }))
    expect(heard(setPropSounds(move(off, 'a', 600), true))).toEqual([['a', 'shutter.wav', 600]])
    // And of one placed while it was off.
    const silent = withPropSounds({ ...scene([clip('a', 'camera', 100)]), propSounds: false }, ['a'])
    const two = edit(silent, (q) => ({ ...q, clips: q.clips.flatMap((c) => (c.id === 'a' ? splitClip(c, 140)! : [c])) }))
    expect(heard(setPropSounds(move(two, 'a', 600), true))).toEqual([['a', 'shutter.wav', 600]])
  })

  it('deleted, by any edit: its sound goes, and the file nothing plays any more', () => {
    const p = placed(clip('a', 'camera', 100), clip('b', 'dog', 400), clip('c', 'camera', 600))
    const gone = remove(p, 'a')
    expect(heard(gone)).toEqual([['b', 'dog.wav', 400], ['c', 'shutter.wav', 600]])
    expect(gone.assets).toEqual(p.assets)
    const unaware = edit(p, (q) => ({ ...q, clips: q.clips.filter((c) => c.id !== 'b') }))
    expect(heard(unaware).map(([id]) => id)).toEqual(['a', 'c'])
    expect(unaware.assets).toEqual(p.assets.filter((a) => a.kind !== 'audio' || a.name !== 'dog'))
  })

  it('shown as another prop, it has that prop’s sound on the same frame and as loud; as a picture of the person’s, none', () => {
    const own = { ...picture('own', { path: '/Users/me/dog.png', library: undefined }) }
    const base = placed(clip('a', 'camera', 100))
    const p = move({ ...base, assets: [...base.assets, own] }, soundOf(base, 'a').id, 104, { volume: 0.3 })
    const other = move(p, 'a', 100, { assetId: 'dog' })
    expect(heard(other)).toEqual([['a', 'dog.wav', 104]])
    expect(soundOf(other, 'a')).toMatchObject({ volume: 0.3, inPoint: 0, duration: Math.ceil(APP_SOUND_SECONDS.dog * FPS), generatedBy: { reason: 'comes with the dog' } })
    expect(other.assets.some((a) => a.name === 'shutter')).toBe(false)
    expect(sounds(move(p, 'a', 100, { assetId: 'own' }))).toEqual([])
    // Another prop of the same sound: nothing changes.
    const rain = placed(clip('a', 'umbrella', 100))
    expect(sounds(move(rain, 'a', 100, { assetId: 'rain_cloud' }))).toEqual(sounds(rain))
  })

  it('printed, or printed again in another colour, it keeps the sound it has, trimmed as the person trimmed it', () => {
    const print = (id: string): MediaAsset => picture(id, { path: `/data/prints/${id}.png`, cutout: { of: 'camera', cut: 'clear', box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots', dot: 0.01, ink: '#000000', paper: '#ffffff' } } })
    const base = placed(clip('a', 'camera', 100))
    const p = move({ ...base, assets: [...base.assets, print('red'), print('blue')] }, soundOf(base, 'a').id, 100, { volume: 0.1, inPoint: 2, duration: 4 })
    const red = move(p, 'a', 100, { assetId: 'red' })
    expect(sounds(red)).toEqual(sounds(p))
    expect(sounds(move(red, 'a', 100, { assetId: 'blue' }))).toEqual(sounds(p))
  })
})

describe('dragged past another prop', () => {
  it('no two sounds are over each other on one track on the way, and the second track goes again after', () => {
    let p = placed(clip('a', 'umbrella', 100), clip('b', 'rain_cloud', 200, { trackId: 'v1' }))
    const most: number[] = []
    for (let at = 200; at >= 0; at -= 5) {
      p = move(p, 'b', at)
      expect(soundOf(p, 'b').start).toBe(at)
      expect(apart(p), `at ${at}`).toBe(true)
      most.push(lanes(p).length)
    }
    expect([Math.max(...most), lanes(p).length]).toEqual([2, 1])
  })

  it('over two at once, it is on a third, which goes again', () => {
    const p = placed(clip('a', 'umbrella', 100), clip('b', 'dog', 110, { trackId: 'v1' }), clip('c', 'fire', 400))
    const over = move(p, 'c', 112)
    expect([lanes(over).length, apart(over)]).toEqual([3, true])
    expect(lanes(move(over, 'c', 500))).toHaveLength(2)
  })

  it('with the most tracks a person can have it still goes with its prop, and lies over no other', () => {
    const base = placed(clip('a', 'umbrella', 100), clip('b', 'rain_cloud', 200, { trackId: 'v1' }))
    const p = move(full(base), 'b', 110)
    expect([soundOf(p, 'b').start, trackCount(p), lanes(p).length, apart(p)]).toEqual([110, trackCount(full(base)), 2, true])
  })

  it('over three at once there is no fourth track: it waits with its prop, as the person had it, and is back as soon as there is room', () => {
    const base = placed(clip('a', 'umbrella', 100), clip('b', 'rain_cloud', 110, { trackId: 'v1' }), clip('c', 'airplane', 300), clip('d', 'dog', 500))
    const third = move(base, 'c', 112)
    const p = move(third, soundOf(third, 'd').id, 504, { volume: 0.2 })
    const over = move(p, 'd', 120)
    expect([lanes(over).length, apart(over), heard(over).map(([id]) => id)]).toEqual([3, true, ['a', 'b', 'c']])
    // It was not deleted by hand.
    expect(over.clips.find((c) => c.id === 'd')).toMatchObject({ propSoundWas: { start: 4, volume: 0.2 } })
    expect(over.clips.some((c) => c.propSoundOff)).toBe(false)
    // One that stands far from its prop waits as well, and no new one comes on the prop's own frame meanwhile.
    const far = move(move(third, soundOf(third, 'd').id, 560), 'd', 58)
    expect(far.clips.find((c) => c.id === 'd')!.propSoundWas).toMatchObject({ start: 60 })
    expect(withPropSounds(far, ['d'])).toBe(far)
    const kept = over.clips.find((c) => c.id === 'd')!.propSoundWas
    expect(edit(edit(over, (q) => setPropSounds(q, false)), (q) => setPropSounds(q, true)).clips.find((c) => c.id === 'd')!.propSoundWas).toEqual(kept)
    // Its prop goes on; or one that was in its way goes.
    for (const free of [move(over, 'd', 500), remove(over, 'a')]) {
      const prop = free.clips.find((c) => c.id === 'd')!
      expect(soundOf(free, 'd')).toMatchObject({ start: prop.start + 4, volume: 0.2, inPoint: 0, duration: Math.ceil(APP_SOUND_SECONDS.dog * FPS) })
      expect([apart(free), free.clips.some((c) => 'propSoundWas' in c)]).toEqual([true, false])
    }
  })

  it('a sound put on a track of the person’s stays there, until something of theirs is in its way', () => {
    const base = placed(clip('a', 'camera', 100))
    const p = move({ ...base, clips: [...base.clips, clip('song', 'talk', 500, { trackId: 'a1' })] }, soundOf(base, 'a').id, 100, { trackId: 'a1' })
    expect(soundOf(move(p, 'a', 300), 'a')).toMatchObject({ start: 300, trackId: 'a1' })
    const met = move(p, 'a', 520)
    expect(soundOf(met, 'a')).toMatchObject({ start: 520, trackId: lanes(met)[0].id })
    expect(met.clips.find((c) => c.id === 'song')).toMatchObject({ start: 500, trackId: 'a1' })
  })

  it('a locked track of ours is not left by the sound that is on it', () => {
    const base = placed(clip('a', 'camera', 100))
    const p = move({ ...base, tracks: base.tracks.map((t) => (t.name === PROP_SOUND_LANE_NAME ? { ...t, locked: true } : t)) }, 'a', 300)
    expect([soundOf(p, 'a').start, lanes(p).map((t) => [t.id, t.locked])]).toEqual([300, [[soundOf(base, 'a').trackId, true]]])
  })
})

describe('a sound deleted by hand', () => {
  it('stays deleted: moving the prop does not bring it back, nor does the switch', () => {
    const p = placed(clip('a', 'camera', 100), clip('b', 'dog', 400))
    const quiet = remove(p, soundOf(p, 'a').id)
    expect(quiet.clips.find((c) => c.id === 'a')!.propSoundOff).toBe(true)
    expect(quiet.assets.some((a) => a.name === 'shutter')).toBe(false)
    const after = setPropSounds(setPropSounds(move(quiet, 'a', 200), false), true)
    expect(heard(after)).toEqual([['b', 'dog.wav', 400]])
  })

  it('but one that went with its whole track, or by the switch, comes back with the switch', () => {
    const p = placed(clip('a', 'camera', 100))
    const lane = soundOf(p, 'a').trackId
    const noTrack = edit(p, (q) => ({ ...q, tracks: q.tracks.filter((t) => t.id !== lane), clips: q.clips.filter((c) => c.trackId !== lane) }))
    const off = edit(p, (q) => setPropSounds(q, false))
    for (const without of [noTrack, off]) {
      expect(without.clips.some((c) => c.propSoundOff)).toBe(false)
      expect(heard(setPropSounds(setPropSounds(without, false), true))).toEqual([['a', 'shutter.wav', 100]])
    }
  })
})

describe('copied', () => {
  it('each copy has a sound of its own, as far from it and as loud as the original’s', () => {
    const base = placed(clip('a', 'camera', 100), clip('b', 'dog', 130, { trackId: 'v1' }))
    const p = move(base, soundOf(base, 'a').id, 104, { volume: 0.2 })
    const { project, ids } = duplicateSelection(p, ['a', 'b'])
    expect(ids).toHaveLength(2)
    const [a, b] = ids.map((id) => project.clips.find((c) => c.id === id)!)
    expect(soundOf(project, a.id)).toMatchObject({ start: a.start + 4, volume: 0.2 })
    expect(soundOf(project, b.id)).toMatchObject({ start: b.start, volume: PROP_SOUND_GAIN })
    // The originals keep theirs, and each goes with its own.
    expect(sounds(project).slice(0, 2)).toEqual(sounds(p))
    expect(sounds(remove(project, a.id)).map((c) => c.forGraphic)).toEqual(['a', 'b', b.id])
  })

  it('with its sound selected too it has one, not two', () => {
    const p = placed(clip('a', 'camera', 100))
    const { project, ids } = duplicateSelection(p, ['a', soundOf(p, 'a').id])
    expect(ids).toHaveLength(1)
    expect(sounds(project)).toHaveLength(2)
    expect(sounds(project).map((c) => c.forGraphic)).toEqual(['a', ids[0]])
  })

  it('a silent one has a silent copy, and so has one pasted with the switch off', () => {
    const p = placed(clip('a', 'camera', 100))
    const quiet = remove(p, soundOf(p, 'a').id)
    expect(sounds(duplicateSelection(quiet, ['a']).project)).toEqual([])
    const board = copySelection(p, ['a'])!
    expect(sounds(pasteClipboard(setPropSounds(p, false), board, 900).project)).toEqual([])
  })

  it('pasted after it was cut, its sound and the sound’s file come back with it', () => {
    const p = placed(clip('a', 'camera', 100))
    const board = copySelection(p, ['a'])!
    const cut = remove(p, 'a')
    expect(cut.assets.some((a) => a.kind === 'audio')).toBe(false)
    const { project, ids } = pasteClipboard(cut, board, 700)
    expect(heard(project)).toEqual([[ids[0], 'shutter.wav', 700]])
  })

  it('a sound pasted without its prop is an ordinary sound: it follows nothing and the switch leaves it', () => {
    const p = placed(clip('a', 'camera', 100))
    const { project, ids } = duplicateSelection(p, [soundOf(p, 'a').id])
    const copy = project.clips.find((c) => c.id === ids[0])!
    expect([copy.forGraphic, isPropSound(copy), sounds(project).length]).toEqual([undefined, false, 1])
    expect(setPropSounds(project, false).clips.some((c) => c.id === ids[0])).toBe(true)
    // The last there is, deleted, takes the file nobody plays and the emptied track with it.
    const last = edit(project, (q) => removeWithFollowers(q, ['a']))
    expect([lanes(last).length, last.assets.some((a) => a.broughtBy)]).toEqual([1, true])
    const none = remove(last, ids[0])
    expect([lanes(none).length, none.assets.some((a) => a.broughtBy)]).toEqual([0, false])
  })
})

describe('the switch', () => {
  it('off takes the props’ sounds and no other clip, and brings none until it is on', () => {
    const p = placed(clip('a', 'camera', 100), clip('mine', 'talk', 0, { trackId: 'a1' }))
    const off = setPropSounds(p, false)
    expect(off.propSounds).toBe(false)
    expect(off.clips.map(({ propSoundWas: _was, ...c }) => c)).toEqual(p.clips.filter((c) => !isPropSound(c)))
    expect(off.assets.some((a) => a.name === 'shutter')).toBe(false)
    expect(withPropSounds(off, ['a'])).toBe(off)
    expect(setPropSounds(off, false)).toBe(off)
    const on = setPropSounds(off, true)
    expect('propSounds' in on).toBe(false)
    expect(heard(on)).toEqual([['a', 'shutter.wav', 100]])
    expect(lanes(on)).toHaveLength(1)
    expect(setPropSounds(on, true)).toBe(on)
  })

  /** The props' sounds as they are, but for the ids they are made with. */
  const asTheyAre = (p: Project): unknown[] => sounds(p).map(({ id: _id, assetId: _file, trackId, ...c }) => ({ ...c, file: fileOf(p, { assetId: _file } as Clip), on: p.tracks.find((t) => t.id === trackId)!.name }))
  const offAndOn = (p: Project, meanwhile: (p: Project) => Project = (q) => q): Project => edit(meanwhile(edit(p, (q) => setPropSounds(q, false))), (q) => setPropSounds(q, true))

  it('off and on again is as it was: how loud the person had each, where, how long and on which track', () => {
    const base = placed(clip('a', 'camera', 100), clip('b', 'dog', 400), clip('c', 'umbrella', 700), clip('d', 'fire', 900))
    const line = [{ frame: 0, value: 1 }, { frame: 12, value: 0.2 }]
    const p = [
      ['a', { start: 90, volume: 0.1 }], ['b', { start: 400, trackId: 'a2', inPoint: 2, duration: 9, fadeOut: 4, muted: true as const }], ['c', { start: 730, keyframes: { volume: line }, speed: 1.5, fadeIn: 3, voice: { id: 'phone' as const } }]
    ].reduce((q, [id, over]) => move(q, soundOf(q, id as string).id, (over as Clip).start, over as Partial<Clip>), base)
    const back = offAndOn(p)
    expect(asTheyAre(back)).toEqual(asTheyAre(p))
    expect(back.clips.some((c) => 'propSoundWas' in c)).toBe(false)
    expect('propSounds' in back).toBe(false)
  })

  it('and wherever its prop has gone meanwhile it is as far from it, with the head the start of the timeline took', () => {
    const base = placed(clip('a', 'umbrella', 100))
    const p = move(base, soundOf(base, 'a').id, 90, { volume: 0.2 })
    expect(soundOf(offAndOn(p, (q) => move(q, 'a', 300)), 'a')).toMatchObject({ start: 290, inPoint: 0, duration: 51, volume: 0.2 })
    expect(soundOf(offAndOn(p, (q) => move(q, 'a', 4)), 'a')).toMatchObject({ start: 0, inPoint: 6, duration: 45, volume: 0.2 })
    // One that was cut in pieces is heard for as long as they all were; of what was cut off it nothing comes back.
    const fading = edit(p, (q) => ({ ...q, clips: q.clips.map((c) => (isPropSound(c) ? { ...c, fadeOut: 6 } : c)) }))
    const pieces = [100, 120].reduce((q, at) => cutAt(q, at, isPropSound), fading)
    expect(sounds(pieces).map((c) => [c.start, c.duration])).toEqual([[90, 10], [100, 20], [120, 21]])
    expect(sounds(offAndOn(pieces)).map((c) => [c.start, c.duration, c.fadeOut, c.volume])).toEqual([[90, 51, 6, 0.2]])
    expect(sounds(offAndOn(remove(pieces, 'sound-120'))).map((c) => [c.start, c.duration])).toEqual([[90, 30]])
    expect(sounds(offAndOn(remove(pieces, 'sound-100'))).map((c) => [c.start, c.duration])).toEqual([[90, 10]])
    // One at the very start whose sound the person had trimmed there stays trimmed.
    const first = placed(clip('a', 'umbrella', 0))
    const cut = move(first, soundOf(first, 'a').id, 8, { inPoint: 8, duration: 43 })
    expect(soundOf(offAndOn(cut), 'a')).toMatchObject({ start: 8, inPoint: 8, duration: 43 })
  })

  it('shown as another prop meanwhile it has that one’s, whole and as loud; as a picture of the person’s, none', () => {
    const own = { ...picture('own', { path: '/Users/me/dog.png', library: undefined }) }
    const base = placed(clip('a', 'camera', 100))
    const p = move({ ...base, assets: [...base.assets, own] }, soundOf(base, 'a').id, 104, { volume: 0.3, inPoint: 2, duration: 4 })
    const other = offAndOn(p, (q) => move(q, 'a', 100, { assetId: 'dog' }))
    expect([heard(other), soundOf(other, 'a').volume, soundOf(other, 'a').inPoint, soundOf(other, 'a').duration]).toEqual([[['a', 'dog.wav', 104]], 0.3, 0, 18])
    const theirs = offAndOn(p, (q) => move(q, 'a', 100, { assetId: 'own' }))
    expect([sounds(theirs), theirs.clips.some((c) => c.propSoundWas)]).toEqual([[], false])
  })

  it('a copy made while it is off has the sound of its original as soon as there are sounds again', () => {
    const base = placed(clip('a', 'camera', 100))
    const off = edit(move(base, soundOf(base, 'a').id, 100, { volume: 0.2 }), (q) => setPropSounds(q, false))
    const board = copySelection(off, ['a'])!
    const both = edit(edit(off, (q) => pasteClipboard(q, board, 500).project), (q) => setPropSounds(q, true))
    expect([heard(both).map(([, , at]) => at), sounds(both).map((c) => c.volume)]).toEqual([[100, 500], [0.2, 0.2]])
    // Pasted once it is on.
    const later = edit(edit(off, (q) => setPropSounds(q, true)), (q) => pasteClipboard(q, board, 500).project)
    expect([heard(later).map(([, , at]) => at), sounds(later).map((c) => c.volume), later.clips.some((c) => c.propSoundWas)]).toEqual([[100, 500], [0.2, 0.2], false])
  })

  it('the frame rate changed meanwhile, it is at the same moment of the prop', () => {
    const base = placed(clip('a', 'umbrella', 100))
    const p = move(base, soundOf(base, 'a').id, 110, { inPoint: 20, duration: 30, fadeOut: 10 })
    expect(soundOf(offAndOn(p, (q) => convertFrameRate(q, 60)), 'a')).toMatchObject({ start: 220, inPoint: 40, duration: 60, fadeOut: 20 })
    // And changed while it is on: moved once, by the new rate, and not again by its prop.
    expect(soundOf(edit(p, (q) => convertFrameRate(q, 60)), 'a')).toMatchObject({ start: 220, inPoint: 40, duration: 60 })
  })

  it('on gives the props of an older project theirs, two too close together one', () => {
    const old = scene([ruled('a', 'camera', 0), ruled('b', 'dog', 20), clip('c', 'fire', 25, { trackId: 'v1' })])
    expect(heard(setPropSounds(setPropSounds(old, false), true)).map(([id]) => id)).toEqual(['a', 'c'])
  })

  it('and "Graphic sounds" is another switch: neither takes the other’s', () => {
    const base = placed(clip('a', 'camera', 100))
    const tick = clip('tick', 'talk', 300, { trackId: 'a2', forGraphic: 'chart', generatedBy: { rule: 'clips.graphic', reason: 'tick' } })
    const p = { ...base, clips: [...base.clips, tick] }
    expect(silenceGraphics(p).clips.filter((c) => c.forGraphic).map((c) => c.forGraphic)).toEqual(['a'])
    expect(setPropSounds(p, false).clips.filter((c) => c.forGraphic).map((c) => c.forGraphic)).toEqual(['chart'])
    // A graphic's sound is its graphic's affair, whatever this module sees.
    const orphan = settlePropSounds(p, { ...p, clips: p.clips.filter((c) => c.id !== 'a') })
    expect(orphan.clips.map((c) => c.id)).toEqual(['talk', 'tick'])
  })
})

describe('cleared', () => {
  it('Clear takes the props it placed, their sounds and the emptied track; what is by hand stays, and its sound with it', () => {
    const p = placed(ruled('a', 'camera', 0), ruled('b', 'dog', 300))
    const cleared = clearProps(p)
    expect([cleared.clips.map((c) => c.id), lanes(cleared).length, cleared.assets.some((a) => a.kind === 'audio')]).toEqual([['talk'], 0, false])
    const mixed = clearProps(placed(ruled('a', 'camera', 0), clip('b', 'dog', 300)))
    expect(heard(mixed)).toEqual([['b', 'dog.wav', 300]])
    expect(lanes(mixed)).toHaveLength(1)
    // Something of the person's on it: the track is theirs too.
    const shared = { ...p, clips: [...p.clips, clip('mine', 'talk', 900, { trackId: lanes(p)[0].id })] }
    expect(lanes(clearProps(shared))).toHaveLength(1)
    // A new press clears first, and finds the track it had.
    expect(lanes(clearGenerated(p, PROP_RULE))).toEqual(lanes(p))
  })

  it('never the last audio track there is', () => {
    const base = scene([ruled('a', 'camera', 0)])
    const p = withPropSounds({ ...base, tracks: base.tracks.filter((t) => t.kind === 'video') }, ['a'])
    expect(clearProps(p).tracks.filter((t) => t.kind === 'audio')).toHaveLength(1)
  })
})

describe('a poster made again', () => {
  const on = (line: string, part = 'picture'): Partial<Clip> => ({ poster: { line, part, design: 'x', of: 'y' } as unknown as Clip['poster'] })
  /** What a Build does with a poster: other clips for it, `to` there. */
  const again = (p: Project, to: Clip[]): Project => {
    const lines = new Set(to.map((c) => c.poster!.line))
    const made = edit(p, (q) => withRemadeSounds(q, { ...q, clips: [...q.clips.filter((c) => !c.poster || !lines.has(c.poster.line)), ...to] }))
    return edit(made, (q) => withPropSounds(q, to.map((c) => c.id)))
  }

  it('keeps what the person did to its sound: how loud, muted, how far from its prop, how long', () => {
    const base = placed(clip('a', 'umbrella', 100, on('l')), clip('b', 'dog', 400, on('m')))
    const p = move(base, soundOf(base, 'a').id, 90, { volume: 0.1, muted: true, duration: 30 })
    const q = again(p, [clip('new', 'umbrella', 160, on('l'))])
    expect(soundOf(q, 'new')).toMatchObject({ start: 150, volume: 0.1, muted: true, duration: 30 })
    // The other poster's is the very same, and on the one track there was.
    expect([soundOf(q, 'b') === soundOf(p, 'b'), q.tracks]).toEqual([true, p.tracks])
    expect(q.clips.some((c) => 'propSoundWas' in c)).toBe(false)
    // So it is with the only sound there is: its track is the one it was on, as the person set it.
    const alone = placed(clip('a', 'umbrella', 100, on('l')))
    const ducked = { ...alone, tracks: alone.tracks.map((t) => (t === lanes(alone)[0] ? { ...t, duck: true } : t)) }
    expect(again(ducked, [clip('new', 'umbrella', 160, on('l'))]).tracks).toEqual(ducked.tracks)
  })

  it('of a poster that was cut with S, the sound is whole again, and as loud as its first piece; one that was trimmed stays so', () => {
    const base = placed(clip('a', 'umbrella', 100, on('l')))
    const quiet = move(base, soundOf(base, 'a').id, 100, { volume: 0.11 })
    const remade = (p: Project): Pick<Clip, 'start' | 'duration' | 'volume'>[] => sounds(again(p, [clip('new', 'umbrella', 160, on('l'))])).map(({ start, duration, volume }) => ({ start, duration, volume }))
    // Everything under the playhead: the prop, and its sound with it.
    const both = cutAt(quiet, 110, (c) => c.id === 'a' || isPropSound(c))
    expect([sounds(both).map((c) => [c.start, c.duration]), both.clips.filter((c) => c.poster).length]).toEqual([[[100, 10], [110, 41]], 2])
    expect(remade(both)).toEqual([{ start: 160, duration: 51, volume: 0.11 }])
    // The prop alone: its first part has the sound. The sound alone, its second piece louder: the first one says it.
    expect(remade(cutAt(quiet, 110, (c) => c.id === 'a'))).toEqual([{ start: 160, duration: 51, volume: 0.11 }])
    const louder = cutAt(quiet, 110, isPropSound)
    expect(remade(move(louder, 'sound-110', 110, { volume: 0.33 }))).toEqual([{ start: 160, duration: 51, volume: 0.11 }])
    // What the person took off the end of it is off, though the rest was cut in two since; and so is a piece they moved away.
    const trimmed = move(quiet, soundOf(quiet, 'a').id, 100, { duration: 30 })
    expect(remade(cutAt(trimmed, 110, (c) => c.id === 'a' || isPropSound(c)))).toEqual([{ start: 160, duration: 30, volume: 0.11 }])
    expect(remade(remove(both, 'sound-110'))).toEqual([{ start: 160, duration: 10, volume: 0.11 }])
    expect(remade(move(both, 'sound-110', 140))).toEqual([{ start: 160, duration: 10, volume: 0.11 }])
  })

  it('one that was deleted by hand stays deleted, and no other prop on that poster is heard in its place', () => {
    const base = placed(clip('a', 'umbrella', 100, on('l')), clip('b', 'dog', 104, on('l', 'over')))
    expect(heard(base).map(([id]) => id)).toEqual(['a'])
    const quiet = remove(base, soundOf(base, 'a').id)
    const q = again(quiet, [clip('new', 'umbrella', 100, on('l')), clip('next', 'dog', 104, on('l', 'over'))])
    expect(sounds(q)).toEqual([])
    // And again.
    expect(sounds(again(q, [clip('third', 'umbrella', 100, on('l')), clip('more', 'dog', 104, on('l', 'over'))]))).toEqual([])
    // The silent one's picture gone, the other is a prop like any.
    expect(heard(again(q, [clip('only', 'dog', 100, on('l'))]))).toEqual([['only', 'dog.wav', 100]])
  })

  it('another prop has a sound of its own, as new; and so has the same prop on another line', () => {
    const base = placed(clip('a', 'umbrella', 100, on('l')), clip('b', 'dog', 400, on('m')))
    const p = remove(move(base, soundOf(base, 'a').id, 90, { volume: 0.1 }), soundOf(base, 'b').id)
    const q = again(p, [clip('new', 'dog', 100, on('l')), clip('next', 'umbrella', 400, on('m'))])
    expect(heard(q)).toEqual([['new', 'dog.wav', 100], ['next', 'rain.wav', 400]])
    expect(sounds(q).map((c) => c.volume)).toEqual([PROP_SOUND_GAIN, PROP_SOUND_GAIN])
  })

  it('while the switch is off it is kept too, and comes back with the switch', () => {
    const base = placed(clip('a', 'umbrella', 100, on('l')))
    const off = edit(move(base, soundOf(base, 'a').id, 104, { volume: 0.1 }), (q) => setPropSounds(q, false))
    const q = again(off, [clip('new', 'umbrella', 300, on('l'))])
    expect(sounds(q)).toEqual([])
    expect(soundOf(edit(q, (r) => setPropSounds(r, true)), 'new')).toMatchObject({ start: 304, volume: 0.1 })
  })

  it('and nothing else is touched: with no poster made again it is the very project', () => {
    const p = placed(clip('a', 'umbrella', 100, on('l')))
    const other = { ...p, clips: [...p.clips, clip('new', 'dog', 300, on('m'))] }
    expect(withRemadeSounds(p, other)).toBe(other)
  })
})

describe('kept in the project file', () => {
  const file = (p: Project): Project => deserializeProject(JSON.parse(JSON.stringify(serializeProject(p, { appVersion: '0.1.0' })))).project

  it('twelve tracks of the person’s and three of the sounds’, one waiting: opened, it is the same, and the export hears each', () => {
    const base = placed(clip('a', 'umbrella', 100), clip('b', 'rain_cloud', 110, { trackId: 'v1' }), clip('c', 'airplane', 300), clip('d', 'dog', 500))
    let p = move(move(full(base), 'c', 112), 'd', 120)
    while (!trackLimitReached(p)) p = addTrack(p, 'audio')
    expect([trackCount(p), lanes(p).length, p.clips.filter((c) => c.propSoundWas).length]).toEqual([MAX_TRACKS, 3, 1])
    const read = file(p)
    // Without the lines of a sound that nobody changed: `undefined` is no word of a file.
    expect(read).toEqual(JSON.parse(JSON.stringify(p)))
    expect(read.tracks.map((t) => t.id)).toEqual(p.tracks.map((t) => t.id))
    const { args } = buildRenderPlan({ project: read, outputPath: '/x.mp4' })
    for (const sound of ['rain.wav', 'plane.wav']) expect(args.some((a) => a.endsWith(`/app_sounds/${sound}`)), sound).toBe(true)
    expect(soundOf(move(read, 'd', 500), 'd').start).toBe(500)
  })

  it('the sounds, whose they are, the switch and the mark of one deleted by hand', () => {
    const base = placed(clip('a', 'camera', 100), clip('b', 'dog', 400))
    const p = remove(base, soundOf(base, 'b').id)
    const read = file(p)
    expect(heard(read)).toEqual([['a', 'shutter.wav', 100]])
    expect(read.clips.find((c) => c.id === 'b')!.propSoundOff).toBe(true)
    expect(read.assets.at(-1)).toMatchObject({ library: true, broughtBy: PROP_SOUND_RULE })
    expect('propSounds' in read).toBe(false)
    expect(file(setPropSounds(p, false)).propSounds).toBe(false)
  })

  it('and what the switch keeps while it is off', () => {
    const base = placed(clip('a', 'camera', 100))
    const off = setPropSounds(move(base, soundOf(base, 'a').id, 90, { volume: 0.2, fadeOut: 2 }), false)
    expect(soundOf(setPropSounds(file(off), true), 'a')).toMatchObject({ start: 90, volume: 0.2, fadeOut: 2 })
    /** What the prop has when it is on again, of a file that says `was` of it. */
    const from = (was: unknown): Clip => soundOf(setPropSounds(file({ ...off, clips: off.clips.map((c) => (c.id === 'a' ? { ...c, propSoundWas: was } : c)) } as unknown as Project), true), 'a')
    const was = off.clips.find((c) => c.id === 'a')!.propSoundWas!
    // Nothing a file says beside these comes onto the timeline, and a voice, a fade or a line that is none is not said.
    const out = from({ ...was, id: '../x', assetId: 'talk', forGraphic: 'talk', text: { content: 'x' }, start: 400, trackId: 'v2', fadeOut: {}, voice: { id: 'none' }, keyframes: { volume: 'x' }, inPoint: -4 })
    expect(out).toEqual({ ...out, start: 500, volume: 0.2, inPoint: 0, forGraphic: 'a' })
    expect([out.id.startsWith('prop-sound-'), out.trackId === 'v2', 'text' in out, out.voice?.id, out.fadeOut, out.keyframes]).toEqual([true, false, false, undefined, undefined, {}])
    // One that says too little, or is no sound at all, is none: the prop lands with a new one.
    for (const bad of [{ ...was, start: 'x' }, { ...was, duration: null }, { ...was, volume: 'loud' }, { start: 3 }, 'x', 7, []]) expect(from(bad)).toMatchObject({ start: 100, inPoint: 0, duration: 9, volume: PROP_SOUND_GAIN })
  })

  it.each([true, null, 'no', 0, {}])('a switch that says %j is as if nothing was said', (propSounds) => {
    expect('propSounds' in file({ ...scene([]), propSounds } as unknown as Project)).toBe(false)
  })

  it('a mark that is anything but true is none', () => {
    const p = file(scene([clip('a', 'camera', 0, { propSoundOff: 'yes' as unknown as true })]))
    expect('propSoundOff' in p.clips.find((c) => c.id === 'a')!).toBe(false)
  })

  it('the level the app gave a sound, where it is one', () => {
    const base = placed(clip('a', 'camera', 100))
    const read = (propSoundLevel: unknown): unknown => soundOf(file(move(base, soundOf(base, 'a').id, 100, { volume: 0.2, propSoundLevel } as Partial<Clip>)), 'a').propSoundLevel
    expect([0.2, 'loud', -1, null].map(read)).toEqual([0.2, undefined, 0, undefined])
  })
})
