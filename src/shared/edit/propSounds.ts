import { samePath } from '../assetPath'
import { appPropFile } from '../assets/catalog'
import { APP_SOUNDS_FOLDER, APP_SOUND_SECONDS, soundOfProp } from '../assets/propSounds'
import { SOUND_ROLES } from '../director/soundRoles'
import { baseNameOf, dirNameOf, joinPath } from '../project/relink'
import { isAudible } from '../render/audibility'
import { joined } from './joined'
import {
  PROP_SOUND_LANE_NAME,
  PROP_SOUND_RULE,
  addTrack,
  assetById,
  clipEnd,
  isPropSound,
  isPropSoundLane,
  overlapsOn,
  sourceFrameFor,
  type Clip,
  type Frames,
  type MediaAsset,
  type Project,
  type PropSoundWas,
  type Track
} from '../timeline'
import { shiftedSound, withoutUnusedBrought } from './followers'

/**
 * The sound one of the app's own props brings when it is placed.
 *
 * An ordinary sound clip that belongs to its prop as a graphic's belongs to its
 * graphic (`Clip.forGraphic`): it starts on the prop's first frame, moves with
 * it and goes with it, and can be moved, turned down or deleted by itself. The
 * doors a prop comes in by ask for it (`withPropSounds`); everything that then
 * happens to the prop is read from the edit itself (`settlePropSounds`), so an
 * edit that knows nothing of sounds cannot leave one behind.
 *
 * Pure: a sound's file is named from its prop's own path, so nothing asks main.
 */

/**
 * How loud, for every one of them as it lands: the files are levelled alike.
 * What it is heard with then says how loud (propSoundLevel.ts), and with
 * nothing else in the film to hear it stays so. A level the fader can never be
 * left at by hand, so a sound at it is one nobody has touched.
 */
export const PROP_SOUND_GAIN = 0.5

/** Of two props the app placed closer than this, only the first is heard. */
const APART_SECONDS = 1

/** A prop and a hit of the Director's this close are heard as one. */
const SAME_MOMENT_SECONDS = 0.1

/** Two props that land together are both heard. Of more than that, the rest are there without a sound: each would take a track of its own. It is the sounds' own number, whatever tracks the person has (`trackCount`). */
const MOST_LANES = 2

const id = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** The prop of the app's own a clip shows, or that its print was made from. Never by name alone: a person's own heart.png is their picture. */
function propShown(project: Project, clip: Clip): MediaAsset | null {
  const asset = assetById(project, clip.assetId)
  const shown = asset?.cutout ? assetById(project, asset.cutout.of) : asset
  return shown?.library && appPropFile(shown.path) ? shown : null
}

const soundFor = (prop: MediaAsset): keyof typeof APP_SOUND_SECONDS => soundOfProp(appPropFile(prop.path)!)

/** The sound's file as an asset of the project: the one it has already, or a new one, a Library file like the prop itself. */
function soundAsset(project: Project, prop: MediaAsset): MediaAsset {
  const sound = soundFor(prop)
  const path = joinPath(joinPath(dirNameOf(dirNameOf(prop.path)), APP_SOUNDS_FOLDER), `${sound}.wav`)
  const known = project.assets.find((a) => a.library === true && a.kind === 'audio' && samePath(a.path, path))
  return known ?? {
    id: id('prop-sound-file'),
    path,
    name: sound.replaceAll('_', ' '),
    kind: 'audio',
    // Up, so that the last of a sound is never left out.
    durationFrames: Math.ceil(APP_SOUND_SECONDS[sound] * project.settings.fps),
    width: null,
    height: null,
    fps: null,
    hasVideo: false,
    hasAudio: true,
    // Any positive size says it is a file, not a drawn card.
    size: 1,
    library: true,
    broughtBy: PROP_SOUND_RULE
  }
}

const withAsset = (project: Project, asset: MediaAsset): Project =>
  project.assets.includes(asset) ? project : { ...project, assets: [...project.assets, asset] }

/**
 * Where a sound goes: the first of our own tracks that is free there, else a
 * new one, heard as the ones there are: a person who muted these sounds has
 * muted the next one too. Null with two of ours and neither free. How many
 * tracks the person has is no matter: posters often fill the twelve there can
 * be, and a prop then had no sound, or two lay over each other on one track.
 *
 * `here` is the track a sound that moves is on already: one of the person's,
 * where they put it, is kept while it is free, and a locked one of ours is not
 * left. A third is made for one that is moved over two others, and goes again
 * once it is past them. Moved over three it waits with its prop until there is
 * room (`withKeptSound`): two sounds are never over each other on a track.
 */
function laneFor(project: Project, sound: Pick<Clip, 'id' | 'start' | 'duration'>, here?: string): { project: Project; trackId: string } | null {
  const free = (t: Track): boolean => overlapsOn(project, t.id, sound.start, sound.duration, sound.id).length === 0
  const home = project.tracks.find((t) => t.id === here && t.kind === 'audio')
  if (home && !isPropSoundLane(home) && free(home)) return { project, trackId: home.id }
  const lanes = project.tracks.filter(isPropSoundLane)
  const ours = lanes.find((t) => (!t.locked || t.id === here) && free(t))
  if (ours) return { project, trackId: ours.id }
  if (lanes.length >= MOST_LANES + (here === undefined ? 0 : 1)) return null
  // Made beside no other, or `addTrack` would refuse it with the person's twelve there.
  const [made] = addTrack({ ...project, tracks: [] }, 'audio').tracks
  const added = { ...made, name: PROP_SOUND_LANE_NAME, muted: lanes[0]?.muted ?? false, ...(lanes[0]?.solo ? { solo: true } : {}) }
  return { project: { ...project, tracks: [...project.tracks, added] }, trackId: added.id }
}

/**
 * The clip carries another on: the right part of a split prop has landed
 * already, wherever either was moved to since. To a frame, for a project whose
 * rate was changed after.
 */
const carriesOn = (project: Project, clip: Clip): boolean =>
  clip.inPoint > 0 && project.clips.some((c) => c.id !== clip.id && c.assetId === clip.assetId && Math.abs(sourceFrameFor(c, clipEnd(c)) - clip.inPoint) <= 1)

/**
 * A hit of the Director's is heard on this frame: the loudest moment of one of
 * its sounds, which is what it puts on a frame. Not all the way under one: a
 * boom rings on for seconds. And not a riser or a swell, which builds up to a
 * moment and is not one.
 */
const directorHits = (project: Project, frame: Frames): boolean => {
  const { fps } = project.settings
  const lanes = new Set(project.tracks.filter((t) => t.kind === 'audio' && t.director && isAudible(t, project.tracks)).map((t) => t.id))
  return project.clips.some((c) => {
    if (!lanes.has(c.trackId) || c.muted) return false
    const sound = SOUND_ROLES[baseNameOf(assetById(project, c.assetId)?.path ?? '')]
    if (!sound || sound.role === 'riser' || sound.role === 'swell') return false
    return Math.abs(c.start - c.inPoint + sound.peakSeconds * fps - frame) <= SAME_MOMENT_SECONDS * fps
  })
}

/** Another prop is heard less than a second before this frame, or on it. */
const heardJustBefore = (project: Project, frame: Frames): boolean => {
  const heard = new Set(project.clips.flatMap((c) => (isPropSound(c) ? [c.forGraphic!] : [])))
  return project.clips.some((c) => heard.has(c.id) && c.start <= frame && frame - c.start < APART_SECONDS * project.settings.fps)
}

/** The prop that is heard on this poster had its sound deleted by hand: the next prop on it does not take its turn. */
const silencedBeside = (project: Project, { poster, start }: Clip): boolean =>
  poster !== undefined && project.clips.some((c) => c.propSoundOff && c.poster?.line === poster.line && Math.abs(c.start - start) < APART_SECONDS * project.settings.fps)

function withItsSound(project: Project, clip: Clip): Project {
  const prop = propShown(project, clip)
  if (!prop || prop.offline || clip.propSoundOff || clip.propSoundWas || project.clips.some((c) => isPropSound(c) && c.forGraphic === clip.id)) return project
  if (carriesOn(project, clip) || directorHits(project, clip.start)) return project
  // One placed by hand is always heard.
  if ((clip.generatedBy || clip.poster) && (heardJustBefore(project, clip.start) || silencedBeside(project, clip))) return project
  const asset = soundAsset(project, prop)
  return laid(project, soundOn(clip, prop, asset), asset)
}

const soundOn = (clip: Clip, prop: MediaAsset, asset: MediaAsset): Omit<Clip, 'trackId'> => ({
  id: id('prop-sound'),
  assetId: asset.id,
  start: clip.start,
  duration: asset.durationFrames,
  inPoint: 0,
  volume: PROP_SOUND_GAIN,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  forGraphic: clip.id,
  generatedBy: { rule: PROP_SOUND_RULE, reason: `comes with the ${prop.name}` }
})

/** The sound on its track, with its file. With neither of ours free the prop is there without it. */
function laid(project: Project, sound: Omit<Clip, 'trackId'>, file: MediaAsset, here?: string): Project {
  const lane = laneFor(project, sound, here)
  return lane ? withAsset({ ...lane.project, clips: [...lane.project.clips, { ...sound, trackId: lane.trackId }] }, file) : project
}

/**
 * The sound a prop has, whole. One that was cut in pieces, as S cuts all there
 * is under the playhead, is the first of them and every one that plays on
 * where the one before it ends: kept with the prop it was heard for no longer
 * than that first piece. What was cut off it by hand stays off.
 */
function soundWhole(project: Project, prop: Clip): Clip | undefined {
  const pieces = project.clips.filter((c) => isPropSound(c) && c.forGraphic === prop.id).sort((a, b) => a.start - b.start)
  const playsOn = (a: Clip, b: Clip): boolean => a.assetId === b.assetId && (a.speed ?? 1) === (b.speed ?? 1) && b.start === clipEnd(a) && Math.abs(sourceFrameFor(a, clipEnd(a)) - b.inPoint) <= 1
  return pieces.length === 0 ? undefined : pieces.reduce((a, b) => (playsOn(a, b) ? { ...a, duration: a.duration + b.duration, fadeOut: b.fadeOut } : a))
}

/** What the switch keeps of a prop's sound as it takes it away. */
function kept(project: Project, sound: Clip, clip: Clip): PropSoundWas {
  const { trackId, duration, inPoint, volume, muted, fadeIn, fadeOut, speed, voice, keyframes, propSoundLevel } = sound
  return { file: baseNameOf(assetById(project, sound.assetId)?.path ?? ''), start: sound.start - clip.start, trackId, duration, inPoint, volume, muted, fadeIn, fadeOut, speed, voice, keyframes, propSoundLevel }
}

/** A prop that comes back within one gesture, with what it sounded like: it left its sound behind when it went, and `settlePropSounds` gives it back. */
export function withSoundOf(found: Project, clip: Clip): Clip {
  const sound = soundWhole(found, clip)
  return sound ? { ...clip, propSoundWas: kept(found, sound, clip) } : clip
}

/** The prop with the sound it had when the switch was turned off, as the person had left it, wherever the prop has gone since. While there is no room for that it waits. */
function withKeptSound(project: Project, clip: Clip): Project {
  const { propSoundWas: was, ...bare } = clip
  const prop = was ? propShown(project, clip) : null
  if (!was || prop?.offline) return project
  const next = { ...project, clips: project.clips.map((c) => (c === clip ? bare : c)) }
  if (!prop || carriesOn(next, clip)) return next
  const asset = soundAsset(next, prop)
  const { file, start: after, trackId, ...theirs } = was
  const sound = { ...soundOn(clip, prop, asset), ...theirs }
  // Another prop is shown there now: its own sound, whole.
  const whole = file === baseNameOf(asset.path) ? sound : { ...sound, inPoint: 0, duration: asset.durationFrames }
  const at = clip.start + after
  const there = at >= 0 ? { ...whole, start: at } : shiftedSound({ ...whole, start: 0, trackId }, at)
  if (!there) return next
  const back = laid(next, there, asset, trackId)
  return back === next ? project : back
}

/**
 * The project with the sound of each of these clips that shows a prop of the
 * app's own: in time order, at its first frame. A clip that shows anything
 * else, one that has its sound already, and one that carries another clip on
 * bring nothing; nor does any while the switch is off.
 */
export function withPropSounds(project: Project, ids: Iterable<string>): Project {
  if (project.propSounds === false) return project
  const wanted = new Set(ids)
  const clips = project.clips.filter((c) => wanted.has(c.id)).sort((a, b) => a.start - b.start)
  return clips.reduce(withItsSound, project)
}

function without(project: Project, sounds: readonly Clip[]): Project {
  if (sounds.length === 0) return project
  const gone = new Set(sounds.map((c) => c.id))
  return withoutUnusedBrought({ ...project, clips: project.clips.filter((c) => !gone.has(c.id)) }, sounds)
}

/** Without the sounds whose prop is not on the timeline. */
export function withoutLostSounds(project: Project): Project {
  const ids = new Set(project.clips.map((c) => c.id))
  return without(project, project.clips.filter((c) => isPropSound(c) && !ids.has(c.forGraphic!)))
}

/** Without the tracks of ours that the clips `left` stood on and nothing stands on now, but for `kept`. One audio track always stays. */
export function withoutEmptiedLanes(project: Project, left: readonly Clip[], kept?: Track): Project {
  const stood = new Set(left.map((c) => c.trackId))
  const full = new Set(project.clips.map((c) => c.trackId))
  const tracks = project.tracks.filter((t) => t === kept || !isPropSoundLane(t) || !stood.has(t.id) || full.has(t.id))
  return tracks.length === project.tracks.length || !tracks.some((t) => t.kind === 'audio') ? project : { ...project, tracks }
}

/**
 * What an export draws from: a prop's sound whose file is not `there` (the
 * project came from a copy of the app that has more of them) is left out of
 * it, because ffmpeg stops at the first file it cannot open, and the film
 * with it. The project keeps the sound.
 */
export function withoutMissingSounds(project: Project, there: (path: string) => boolean): Project {
  const missing = new Set(project.clips.filter((c) => isPropSound(c) && !there(assetById(project, c.assetId)?.path ?? '')))
  return missing.size > 0 ? { ...project, clips: project.clips.filter((c) => !missing.has(c)) } : project
}

/**
 * The "Prop sounds" switch. Off takes every prop's sound away, and keeps with
 * the prop where it was, how loud and how long: pressed twice to compare, it
 * is as it was. On gives each prop on the timeline that has none its sound,
 * but for those whose sound was deleted by hand.
 */
export function setPropSounds(project: Project, on: boolean): Project {
  if (on === (project.propSounds !== false)) return project
  if (!on) {
    const sounds = project.clips.filter(isPropSound)
    const clips = project.clips.map((c) => {
      const sound = soundWhole(project, c)
      return sound ? { ...c, propSoundWas: kept(project, sound, c) } : c
    })
    return { ...without({ ...project, clips }, sounds), propSounds: false }
  }
  const { propSounds: _off, ...rest } = project
  const back = rest.clips.reduce(withKeptSound, rest)
  return withPropSounds(back, back.clips.map((c) => c.id))
}

/** The sound of the copied prop `was`, for its copy `clip`: as far from it and as loud as the person left it. None while the switch is off. */
export function withCopiedSound(project: Project, sound: Clip, file: MediaAsset, was: Clip, clip: Clip): Project {
  const copy = project.propSounds === false ? null : shiftedSound({ ...sound, id: id('prop-sound'), forGraphic: clip.id }, clip.start - was.start)
  return copy ? laid(project, copy, file) : project
}

/**
 * `after`, where posters of `before` were made again, with what the person did
 * to their props' sounds: where the new one shows the same prop, a sound that
 * was deleted by hand stays deleted, and any other is kept with the prop as the
 * switch keeps it, how loud and how far from it, for `settlePropSounds` to lay.
 * Another prop has nothing here, and gets a sound of its own.
 */
export function withRemadeSounds(before: Project, after: Project): Project {
  const [had, stay] = [before, after].map(({ clips }) => new Set(clips.map((c) => c.id)))
  // Of a prop that was split, its first part: that is the one with the sound.
  const gone = before.clips.filter((c) => c.poster && !stay.has(c.id)).sort((a, b) => a.start - b.start)
  const fileOf = (project: Project, clip: Clip): string | undefined => appPropFile(propShown(project, clip)?.path ?? '')
  const clips = after.clips.map((clip) => {
    const file = clip.poster && !had.has(clip.id) ? fileOf(after, clip) : undefined
    const old = file && gone.find((c) => c.poster!.line === clip.poster!.line && fileOf(before, c) === file)
    if (!old) return clip
    if (old.propSoundOff) return { ...clip, propSoundOff: true as const }
    const sound = soundWhole(before, old)
    const propSoundWas = sound ? kept(before, sound, old) : old.propSoundWas
    return propSoundWas ? { ...clip, propSoundWas } : clip
  })
  return clips.some((c, i) => c !== after.clips[i]) ? { ...after, clips } : after
}

/**
 * `after` an edit that closes or opens a gap along a track (the store's
 * `push`), with the props' sounds on it where they stood: each goes with its
 * prop and with nothing else (`settlePropSounds`), as Ripple delete has always
 * left them. One of them slowed down took every sound after it seconds away
 * from its prop. `about`: the clip the edit is asked for, a sound that is
 * crossfaded.
 */
export function withSoundsLeft(before: Project, after: Project, about?: string): Project {
  const was = new Map(before.clips.flatMap((c) => (isPropSound(c) && c.id !== about ? [[c.id, c.start]] : [])))
  const clips = after.clips.map((c) => (was.has(c.id) && was.get(c.id) !== c.start ? { ...c, start: was.get(c.id)! } : c))
  return clips.some((c, i) => c !== after.clips[i]) ? { ...after, clips } : after
}

/** The sounds of props that this edit laid something on: a clip pushed along their track, or several moved together. Two that somebody crossfades are not that, and what lay so before is no news. */
function laidOver(was: ReadonlyMap<string, Clip>, project: Project): Clip[] {
  const went = project.clips.filter((c) => was.get(c.id) !== c)
  const over = (a: Clip, b: Clip): boolean => a.id !== b.id && a.trackId === b.trackId && a.start < clipEnd(b) && b.start < clipEnd(a) && !joined(a, b) && !joined(b, a)
  return project.clips.filter((sound) => {
    const before = isPropSound(sound) ? was.get(sound.id) : undefined
    return before && (before === sound ? went : project.clips).some((c) => over(c, sound) && !(was.has(c.id) && over(was.get(c.id)!, before)))
  })
}

/**
 * What an edit did to the props, done to their sounds: the store's `update`
 * runs it after every one.
 *
 * A prop that is gone takes its sound with it. One that starts elsewhere,
 * whether it was moved, trimmed at its head or closed up with others, has its
 * sound as far from it as before, wherever the edit left the sound: the
 * distance is the person's to change, by moving the sound alone. One that
 * shows another prop now has that prop's sound. And a prop left without the
 * sound it had is marked, so that the switch does not bring back what was
 * deleted by hand; a sound that went with its whole track is not that. And one
 * that something was laid over is heard on another track.
 */
export function settlePropSounds(before: Project, after: Project): Project {
  const had = before.clips.filter(isPropSound)
  const clipNow = new Map(after.clips.map((c) => [c.id, c]))
  // With those that were copied alone: nobody else takes their file and their track away.
  const gone = before.clips.filter((c) => c.generatedBy?.rule === PROP_SOUND_RULE && !clipNow.has(c.id))
  // A new frame rate moves every clip there is, and has moved these.
  if (before.settings.fps !== after.settings.fps || (had.length + gone.length === 0 && !after.clips.some((c) => isPropSound(c) || c.propSoundWas))) return after
  const was = new Map(before.clips.map((c) => [c.id, c]))
  let next = withoutUnusedBrought(withoutLostSounds(after), gone)
  const dropped: Clip[] = []
  const changed: string[] = []
  const clips = next.clips.flatMap((sound) => {
    const [soundWas, clip, clipWas] = [was.get(sound.id), clipNow.get(sound.forGraphic!), was.get(sound.forGraphic!)]
    if (!isPropSound(sound) || !soundWas || !clip || !clipWas) return [sound]
    let now: Clip | null = sound
    if (clip.start !== clipWas.start) now = shiftedSound({ ...sound, start: soundWas.start }, clip.start - clipWas.start)
    if (now && clip.assetId !== clipWas.assetId) now = asShown(now, clip, clipWas)
    if (now === sound || (now && now.assetId === sound.assetId && now.start === sound.start && now.duration === sound.duration)) return [sound]
    if (now) changed.push(now.id)
    else dropped.push(sound)
    return now ? [now] : []
  })
  if (changed.length > 0 || dropped.length > 0) next = withoutUnusedBrought({ ...next, clips }, dropped)

  /** Another prop in the clip: its own sound, on the same frame and as loud. A picture of the person's has none. */
  function asShown(sound: Clip, clip: Clip, clipWas: Clip): Clip | null {
    const [prop, propWas] = [propShown(after, clip), propShown(before, clipWas)]
    if (!prop) return null
    if (!propWas || soundFor(prop) === soundFor(propWas)) return sound
    const asset = soundAsset(next, prop)
    next = withAsset(next, asset)
    dropped.push(sound)
    return { ...sound, assetId: asset.id, inPoint: 0, duration: asset.durationFrames, generatedBy: { rule: PROP_SOUND_RULE, reason: `comes with the ${prop.name}` } }
  }

  // All of them stand where they go before any looks for room: two that move together are not in each other's way.
  const left = [...gone, ...had.filter((c) => !next.clips.some((n) => n.id === c.id))]
  for (const soundId of new Set([...changed, ...laidOver(was, next).map((c) => c.id)])) {
    const sound = next.clips.find((c) => c.id === soundId)!
    const lane = laneFor(next, sound, sound.trackId)
    if (lane?.trackId === sound.trackId) continue
    left.push(sound)
    if (lane) {
      next = { ...lane.project, clips: next.clips.map((c) => (c === sound ? { ...c, trackId: lane.trackId } : c)) }
      continue
    }
    const clips = next.clips.map((c) => (c.id === sound.forGraphic ? { ...c, propSoundWas: kept(next, sound, c) } : c))
    next = without({ ...next, clips }, [sound])
  }
  // Those that wait with their props: from the switch, from a poster made again, or for want of room.
  if (after.propSounds !== false) next = next.clips.reduce(withKeptSound, next)
  // Each track these leave empty goes, for the next picture's sake and so that nothing else lands on it: but one the person muted, soloed or locked says how the next sound is to be heard.
  const theirs = next.tracks.find((t) => isPropSoundLane(t) && (t.muted || t.solo || t.locked))
  if (left.length > 0) next = withoutEmptiedLanes(next, left, theirs)
  if (before.propSounds === false || after.propSounds === false) return next
  const sounds = new Set(next.clips.flatMap((c) => (isPropSound(c) ? [c.forGraphic!] : [])))
  const byHand = new Set(
    had.filter((s) => !clipNow.has(s.id) && !sounds.has(s.forGraphic!) && after.tracks.some((t) => t.id === s.trackId)).map((s) => s.forGraphic!)
  )
  return next.clips.some((c) => byHand.has(c.id)) ? { ...next, clips: next.clips.map((c) => (byHand.has(c.id) ? { ...c, propSoundOff: true } : c)) } : next
}
