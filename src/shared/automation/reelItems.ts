import { isPhoto } from '../edit/photos'
import { songClip } from '../edit/song'
import { framesToSeconds, type BeatReelChoice, type MediaAsset, type Project } from '../timeline'
import { VIDEO_CUTS_LONGEST_SECONDS } from '../videoCuts'
import { ownStep, type ReelItem } from './reelMoments'

/** Which files a beat-synced reel is made of, and in which order: the person's choice, or as they lie in Upload. */
export interface ReelFiles {
  /** Every file it could take, in Upload's order: a tile keeps its place whatever is pressed. */
  all: MediaAsset[]
  /** Those that are in, in the order of their numbers. */
  on: MediaAsset[]
  /** Videos somebody talks in, that were not chosen: a reel would cut their words in half. */
  talks: MediaAsset[]
}

/** The person's own videos that can be cut. A printed one is a picture of the app's, and the song's own film would play beside itself. */
function isReelVideo(asset: MediaAsset, song: string | undefined): boolean {
  const seen = asset.kind === 'video' && !asset.offline && !asset.library && !asset.cutout && (asset.width ?? 0) > 0 && (asset.height ?? 0) > 0
  return seen && asset.durationFrames > 1 && asset.id !== song
}

/** Its words were heard and there were some, or My video has lines of it. */
const isTalk = (project: Project, id: string): boolean =>
  (project.transcripts[id]?.words.length ?? 0) > 0 || (project.talk?.lines.some((line) => line.said.asset === id) ?? false)

export function reelFiles(project: Project): ReelFiles {
  const song = songClip(project)?.assetId
  const all = project.assets.filter((asset) => isPhoto(asset) || isReelVideo(asset, song))
  const byId = new Map(all.map((asset) => [asset.id, asset]))
  const [on, off] = [new Set(project.beatReel?.on), new Set(project.beatReel?.off)]
  const chosen = [...on].flatMap((id) => byId.get(id) ?? [])
  // In neither list: nothing was chosen yet, or it was uploaded after that. It goes last.
  const rest = all.filter((asset) => !on.has(asset.id) && !off.has(asset.id))
  const talks = new Set(rest.filter((asset) => asset.kind === 'video' && isTalk(project, asset.id)))
  return { all, on: [...chosen, ...rest.filter((asset) => !talks.has(asset))], talks: [...talks] }
}

const chosen = (project: Project, on: readonly string[], off: readonly string[]): Project => ({ ...project, beatReel: { ...project.beatReel, on: [...on], off: [...off] } })

/** A press on a file's tile: out, and pressed again in, as the last one. */
export function withPressed(project: Project, id: string): Project {
  const { all, on } = reelFiles(project)
  if (!all.some((asset) => asset.id === id)) return project
  const ids = on.map((asset) => asset.id)
  const off = (project.beatReel?.off ?? []).filter((other) => other !== id)
  return ids.includes(id) ? chosen(project, ids.filter((other) => other !== id), [...off, id]) : chosen(project, [...ids, id], off)
}

export const withNoneIn = (project: Project): Project => chosen(project, [], reelFiles(project).all.map((asset) => asset.id))

/** Those that are in keep their numbers, and the others come behind them as they lie in Upload. */
export function withAllIn(project: Project): Project {
  const { all, on } = reelFiles(project)
  return chosen(project, [...on, ...all.filter((asset) => !on.includes(asset))].map((asset) => asset.id), [])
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
  return { ...choice, ...(choice.on ? { on: kept(choice.on) } : {}), ...(choice.off ? { off: kept(choice.off) } : {}) }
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
  const [on, off] = [again(beatReel?.on, now.beatReel.on), again(beatReel?.off, now.beatReel.off)]
  return { ...bare, beatReel: { ...now.beatReel, ...(on ? { on } : {}), ...(off ? { off } : {}) } }
}

/* ------------------------------------------------------ what is known of a file */

/** Where the videos have cuts of their own, in ms, by `cutsKey`: looked for once while the app is open. */
export type KnownCuts = Readonly<Record<string, readonly number[]>>

/** The file and not the asset: another file in its place is looked through again. */
export const cutsKey = (asset: Pick<MediaAsset, 'path' | 'size'>): string => `${asset.size}:${asset.path}`

/** A longer one is one take, whatever is in it (videoCuts.ts). */
export const isLongVideo = (asset: MediaAsset, fps: number): boolean => framesToSeconds(asset.durationFrames, fps) > VIDEO_CUTS_LONGEST_SECONDS

/** The videos that have to be looked through before the reel can be cut. */
export const toLookThrough = (files: readonly MediaAsset[], known: KnownCuts, fps: number): MediaAsset[] =>
  files.filter((asset) => asset.kind === 'video' && !isLongVideo(asset, fps) && known[cutsKey(asset)] === undefined)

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
  files.map((asset) => ({
    assetId: asset.id,
    kind: asset.kind === 'video' ? 'video' : 'photo',
    frames: asset.durationFrames,
    cuts: (known[cutsKey(asset)] ?? []).map((ms) => (ms / 1000) * fps),
    step: ownStep(asset.fps, fps)
  }))
