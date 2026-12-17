import type { Project } from '../timeline'
import { wantsPlanes } from '../render/plan'

/*
 * Depth bakes are kept on the computer that made them (the AI helper's cache
 * in the app's folder), not in the project file. Opened where they are not,
 * project:open drops them (ipc.ts) and every clip that drew them plays as a
 * flat photo. This counts what that changed, and says it once after the open.
 */

export interface FlatDepth {
  /** Photos whose bake was dropped and that a clip draws as depth. */
  flatDepth: number
  /** One of those clips is the front half of "Put behind the subject" (sandwich.ts): with no planes it draws the whole photo over the text. */
  behindLost: boolean
}

/** What dropping the bakes of `dropped` (asset ids) did to `project`'s clips. A bake no clip draws as depth counts for nothing. */
export function countFlatDepth(project: Pick<Project, 'clips'>, dropped: readonly string[]): FlatDepth {
  const gone = new Set(dropped)
  const flat = new Set<string>()
  let behindLost = false
  for (const clip of project.clips) {
    if (!gone.has(clip.assetId) || !wantsPlanes(clip)) continue
    flat.add(clip.assetId)
    if (clip.planes === 'front') behindLost = true
  }
  return { flatDepth: flat.size, behindLost }
}

/** The notice after an Open, or null when no depth move turned flat. */
export function flatDepthNote(flatDepth: number | undefined, behindLost?: boolean): string | null {
  if (!flatDepth || flatDepth <= 0) return null
  const what =
    flatDepth === 1
      ? 'Depth layers for 1 photo are not on this computer, so its depth move plays flat. Build the reel again with Depth parallax on to bake it here.'
      : `Depth layers for ${flatDepth} photos are not on this computer, so their depth moves play flat. Build the reel again with Depth parallax on to bake them here.`
  return behindLost ? `${what} Until then, text put behind the subject is hidden by the photo.` : what
}
