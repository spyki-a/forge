import { talkClips } from '../posters/talk'
import { sourceFramesFor } from '../render/speed'
import type { Clip, Frames, Project } from '../timeline'
import { picturedFrames } from '../videoCuts'

/**
 * Another moment of a video in the same place (the Trimmer's Moment strip): the
 * clip begins where it began, lasts as long and goes as fast, and shows another
 * part of its file. The waveform's two handles make a clip longer or shorter;
 * this never does, so a cut on a beat stays on it.
 */

/**
 * The videos whose moment is chosen by hand. Not a frozen picture, which has no
 * length of its own in its file; not one whose sound stands on a track of its
 * own, or is a file's sound alone, for the two would part; not a moving print,
 * which holds only the stretch it was made of; and not the talk of My video,
 * whose posters and captions stand on what is said.
 */
export function canSlide(project: Project, clip: Clip): boolean {
  const asset = project.assets.find((a) => a.id === clip.assetId)
  if (asset?.kind !== 'video' || asset.cutout || clip.hold || clip.audioDetached) return false
  if (project.tracks.find((t) => t.id === clip.trackId)?.kind !== 'video') return false
  return !project.talk?.lines.length || !talkClips(project).some((c) => c.id === clip.id)
}

/**
 * The last frame of its file the clip can begin on. What it plays on under a
 * transition into the next clip is part of its length (`Clip.transitionIn`), so
 * that much is kept for it too. `ends`: where the file's picture ends, in ms,
 * where a reel's Build has found it: its sound often goes on for a little, and
 * a clip that is moved there is black at its end in the export.
 */
export function latestMoment(project: Pick<Project, 'assets' | 'settings'>, clip: Clip, ends?: number | null): Frames {
  const asset = project.assets.find((a) => a.id === clip.assetId)
  return asset ? Math.max(0, picturedFrames(asset, ends, project.settings.fps) - sourceFramesFor(clip)) : clip.inPoint
}

/** The clip with its first frame at `inPoint` of its file, or as near to it as the file allows. Nothing else changes. */
export function slideMoment(project: Project, clipId: string, inPoint: number, ends?: number | null): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip || !Number.isFinite(inPoint) || !canSlide(project, clip)) return project
  const to = Math.max(0, Math.min(Math.round(inPoint), latestMoment(project, clip, ends)))
  return to === clip.inPoint ? project : { ...project, clips: project.clips.map((c) => (c === clip ? { ...c, inPoint: to } : c)) }
}
