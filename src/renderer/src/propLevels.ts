import { bucketsForSource } from '@shared/render/waveBars'
import { levelPropSounds, levelsAsFound, recordedPeak, unlevelPropSounds, type Recorded } from '@shared/edit/propSoundLevel'
import type { MediaAsset, Project } from '@shared/timeline'
import { cachedPeaks, loadPeaks } from './peaks'

/**
 * The props' sounds at their level (shared/edit/propSoundLevel.ts), from the
 * peaks the timeline reads for its waveforms: the same reading, so a voice that
 * is drawn already costs nothing and the sound is right as it lands.
 */

/** Files that could not be read: asked once and not at every edit, and taken as nothing to hear. */
const unreadable = new Set<string>()

const readingOf = (project: Project, asset: MediaAsset): [path: string, buckets: number] => [asset.path, bucketsForSource(asset.durationFrames, project.settings.fps)]

/**
 * The project with them, and `later` once more of it is known. Those whose
 * voice has gone are first put back as they landed. `found`: the project before
 * the edit, or before the gesture it is a step of.
 */
export function atTheirLevel(project: Project, later: () => void, found?: Project): Project {
  const recorded: Recorded = (asset) => {
    if (unreadable.has(asset.path)) return null
    const peaks = cachedPeaks(...readingOf(project, asset))
    return peaks && recordedPeak(peaks)
  }
  const back = unlevelPropSounds(found ? levelsAsFound(found, project) : project, recorded)
  const { project: levelled, unread } = levelPropSounds(back.project, recorded)
  const ask = [...new Set([...back.unread, ...unread])]
  if (ask.length > 0) void Promise.all(ask.map((asset) => loadPeaks(...readingOf(project, asset)).catch(() => unreadable.add(asset.path)))).then(later)
  return levelled
}
