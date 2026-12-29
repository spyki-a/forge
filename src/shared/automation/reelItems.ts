import { isPhoto } from '../edit/photos'
import { songClip } from '../edit/song'
import { songsWhole } from '../posters/songWhole'
import { clipsHeard } from '../render/audibility'
import { REEL_RULE, clipEnd, framesToSeconds, type BeatReelChoice, type Clip, type Frames, type MediaAsset, type Project } from '../timeline'
import { VIDEO_CUTS_LONGEST_SECONDS, picturedFrames, type VideoLook } from '../videoCuts'
import { couldShow, ownStep, type FillOptions, type ReelItem } from './reelMoments'

/** Which files a beat-synced reel is made of, and in which order: the person's choice, or as they lie in Upload. */
export interface ReelFiles {
  /** Every file it could take, in Upload's order: a tile keeps its place whatever is pressed. */
  all: MediaAsset[]
  /** Those that are in, in the order of their numbers. */
  on: MediaAsset[]
  /** Videos somebody talks in, that were not pressed: a reel would cut their words in half. */
  talks: MediaAsset[]
  /** So many more there would be, but their files are missing. */
  missing: number
  /** The song is a video's own sound: that video is not among them. */
  sings: boolean
}

/** The person's own videos that can be cut. A printed one is a picture of the app's, and the song's own film would play beside itself. */
function isReelVideo(asset: MediaAsset, song: string | undefined): boolean {
  const seen = asset.kind === 'video' && !asset.library && !asset.cutout && (asset.width ?? 0) > 0 && (asset.height ?? 0) > 0
  return seen && asset.durationFrames > 1 && asset.id !== song
}

/** Its words were heard and there were some, or My video has lines of it. */
const isTalk = (project: Project, id: string): boolean =>
  (project.transcripts[id]?.words.length ?? 0) > 0 || (project.talk?.lines.some((line) => line.said.asset === id) ?? false)

/** Every file of the choice, those too whose file is missing for now, and in their order those that nobody took out. */
function inOrder(project: Project): { every: MediaAsset[]; row: MediaAsset[]; talks: ReadonlySet<MediaAsset> } {
  const song = songClip(project)?.assetId
  const every = project.assets.filter((asset) => isPhoto(asset) || isReelVideo(asset, song))
  const byId = new Map(every.map((asset) => [asset.id, asset]))
  const { on, off, pressed } = project.beatReel ?? {}
  const [chosen, out, put] = [new Set(on), new Set(off), new Set(pressed)]
  // In neither list: nothing was chosen yet, or it was uploaded after that. It goes last.
  const row = [...[...chosen].flatMap((id) => byId.get(id) ?? []), ...every.filter((asset) => !chosen.has(asset.id) && !out.has(asset.id))]
  return { every, row, talks: new Set(row.filter((asset) => asset.kind === 'video' && !put.has(asset.id) && isTalk(project, asset.id))) }
}

export function reelFiles(project: Project): ReelFiles {
  const { every, row, talks } = inOrder(project)
  const there = (asset: MediaAsset): boolean => !asset.offline
  const all = every.filter(there)
  const song = songClip(project)?.assetId
  return {
    all,
    on: row.filter((asset) => there(asset) && !talks.has(asset)),
    talks: row.filter((asset) => there(asset) && talks.has(asset)),
    missing: every.length - all.length,
    sings: project.assets.some((asset) => asset.id === song && isReelVideo(asset, undefined))
  }
}

/** `pressed`: those that a press put in, a talk among them. */
const chosen = (project: Project, on: readonly string[], off: readonly string[], pressed: readonly string[]): Project => {
  const { pressed: _, ...rest } = project.beatReel ?? {}
  return { ...project, beatReel: { ...rest, on: [...on], off: [...off], ...(pressed.length > 0 ? { pressed: [...pressed] } : {}) } }
}

/** A press on a file's tile: out, and pressed again in, as the last one. A file that is missing for now keeps its place meanwhile. */
export function withPressed(project: Project, id: string): Project {
  const { all, on } = reelFiles(project)
  if (!all.some((asset) => asset.id === id)) return project
  const ids = inOrder(project).row.map((asset) => asset.id).filter((other) => other !== id)
  const { off = [], pressed = [] } = project.beatReel ?? {}
  const [without, put] = [off.filter((other) => other !== id), pressed.filter((other) => other !== id)]
  return on.some((asset) => asset.id === id) ? chosen(project, ids, [...without, id], put) : chosen(project, [...ids, id], without, [...put, id])
}

export const withNoneIn = (project: Project): Project => chosen(project, [], inOrder(project).every.map((asset) => asset.id), [])

/** Those that are in keep their numbers, and the others come behind them as they lie in Upload. */
export function withAllIn(project: Project): Project {
  const { every, row, talks } = inOrder(project)
  const has = row.filter((asset) => !talks.has(asset))
  const ids = [...has, ...every.filter((asset) => !has.includes(asset))].map((asset) => asset.id)
  return chosen(project, ids, [], ids)
}

/** One of the other choices; undefined takes it back to what it is when nothing was chosen. */
export function withReelChoice<K extends 'pace' | 'whole'>(project: Project, key: K, value: BeatReelChoice[K]): Project {
  const { [key]: had, ...rest } = project.beatReel ?? {}
  if (had === value) return project
  const next: BeatReelChoice = value === undefined ? rest : { ...rest, [key]: value }
  const { beatReel: _, ...bare } = project
  return Object.keys(next).length > 0 ? { ...bare, beatReel: next } : bare
}

/** A file that left the project leaves the choice. */
export function withoutChosen(choice: BeatReelChoice, gone: ReadonlySet<string>): BeatReelChoice {
  const kept = (ids: string[] | undefined): string[] | undefined => ids?.filter((id) => !gone.has(id))
  return { ...choice, ...(choice.on ? { on: kept(choice.on) } : {}), ...(choice.off ? { off: kept(choice.off) } : {}), ...(choice.pressed ? { pressed: kept(choice.pressed) } : {}) }
}

/**
 * A choice is no edit: an Undo of something else leaves it as it is now. Only a
 * file that this Undo brings back takes its old place in it again.
 */
export function withChoiceOf(restored: Project, now: Project): Project {
  if (restored.beatReel === now.beatReel) return restored
  const there = new Set(now.assets.map((asset) => asset.id))
  const back = new Set(restored.assets.filter((asset) => !there.has(asset.id)).map((asset) => asset.id))
  const { beatReel, ...bare } = restored
  if (!now.beatReel) return bare
  if (back.size === 0) return { ...bare, beatReel: now.beatReel }
  const again = (had: string[] | undefined, own: string[] | undefined): string[] | undefined =>
    own && (had ?? []).reduce((list, id, at) => (back.has(id) && !list.includes(id) ? [...list.slice(0, at), id, ...list.slice(at)] : list), own)
  const [on, off, pressed] = [again(beatReel?.on, now.beatReel.on), again(beatReel?.off, now.beatReel.off), again(beatReel?.pressed, now.beatReel.pressed)]
  return { ...bare, beatReel: { ...now.beatReel, ...(on ? { on } : {}), ...(off ? { off } : {}), ...(pressed ? { pressed } : {}) } }
}

/**
 * The clips of videos that are heard while the song plays: a reel is laid over
 * them, and their sound goes on under it. One whose sound stands on a track of
 * its own is heard there, and that is the clip, or both where it was split into
 * Vocals and Music. Not the reel's own pieces: who turned one on wants to hear
 * it. Nor the song, though it is a video's.
 */
export function heardUnder(project: Project): Clip[] {
  const song = songClip(songsWhole(project))
  if (!song) return []
  const videos = new Set(project.assets.flatMap((asset) => (asset.kind === 'video' ? [asset.id] : [])))
  // Vocals and Music are files of their own, and still the sound of the one that was split.
  const halves = new Map(project.assets.flatMap((asset) => (asset.half ? [[asset.id, asset.half.of] as const] : [])))
  const soundOf = (clip: Clip): string => halves.get(clip.assetId) ?? clip.assetId
  const sounds = new Set(project.tracks.flatMap((track) => (track.kind === 'audio' ? [track.id] : [])))
  const isSong = (clip: Clip): boolean => soundOf(clip) === soundOf(song) && sounds.has(clip.trackId)
  return clipsHeard(project).filter((clip) => videos.has(soundOf(clip)) && clip.generatedBy?.rule !== REEL_RULE && !isSong(clip) && clip.start < clipEnd(song) && clipEnd(clip) > song.start)
}

/** Those, and nothing else, are muted: the Mute of each of them in the Trimmer brings it back. */
export function withUnderMuted(project: Project): Project {
  const under = new Set(heardUnder(project).map((clip) => clip.id))
  return under.size === 0 ? project : { ...project, clips: project.clips.map((clip) => (under.has(clip.id) ? { ...clip, muted: true } : clip)) }
}

/* ------------------------------------------------------ what is known of a file */

/** Where the videos have cuts of their own and where their pictures end, by `cutsKey`: looked for once while the app is open. */
export type KnownCuts = Readonly<Record<string, VideoLook>>

/** The file and not the asset: another file in its place is looked through again. */
export const cutsKey = (asset: Pick<MediaAsset, 'path' | 'size'>): string => `${asset.size}:${asset.path}`

/** A longer one is one take, whatever is in it (videoCuts.ts). */
export const isLongVideo = (asset: MediaAsset, fps: number): boolean => framesToSeconds(asset.durationFrames, fps) > VIDEO_CUTS_LONGEST_SECONDS

/** The videos of which nothing is known yet. A long one is asked only where its picture ends, which takes no time. */
export const toLookThrough = (files: readonly MediaAsset[], known: KnownCuts): MediaAsset[] =>
  files.filter((asset) => asset.kind === 'video' && known[cutsKey(asset)] === undefined)

/** Those of them a song of so many frames has room for, so that nobody waits for a video that cannot be in it; all of them while there is no song. */
export function withRoom(files: readonly MediaAsset[], known: KnownCuts, song: Frames | null, o: FillOptions): MediaAsset[] {
  if (song === null) return [...files]
  const could = new Set(couldShow(reelItems(files, known, o.fps), framesToSeconds(song, o.fps), o))
  return files.filter((asset) => could.has(asset.id))
}

/** How long that takes, in seconds: by how much picture there is. Measured at 3 s for a minute of 1080p and 20 for one of 4K, on a Mac that does nothing else. */
export function lookSeconds(files: readonly MediaAsset[], fps: number): number {
  const each = (asset: MediaAsset): number => {
    const megapixels = ((asset.width ?? 0) * (asset.height ?? 0)) / 1e6
    return framesToSeconds(asset.durationFrames, fps) * (megapixels <= 2.1 ? 0.05 : 0.05 + 0.045 * (megapixels - 2.1))
  }
  return files.reduce((sum, asset) => sum + each(asset), 0)
}

/** The files as the pieces are filled from them. */
export const reelItems = (files: readonly MediaAsset[], known: KnownCuts, fps: number): ReelItem[] =>
  files.map((asset) => {
    const { cuts = [], ends = null } = known[cutsKey(asset)] ?? {}
    return {
      assetId: asset.id,
      kind: asset.kind === 'video' ? 'video' : 'photo',
      // Its sound often runs on behind its picture, and there is nothing to see there.
      frames: picturedFrames(asset, ends, fps),
      cuts: cuts.map((ms) => (ms / 1000) * fps),
      step: ownStep(asset.fps, fps)
    }
  })
