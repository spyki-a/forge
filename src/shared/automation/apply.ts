import type { Clip, Project, Track } from '../timeline'
import { addTrack, clipsOnTrack, framesToSeconds, overlapsOn, secondsToFrames, trackLimitReached } from '../timeline'
import { findTriggerHits, type PropTrigger, type TriggerOptions } from './keywords'

/**
 * Turn rule output into ordinary timeline clips.
 *
 * Everything an automation rule produces is a normal clip the user can drag,
 * trim or delete — nothing is hidden or held in a private representation. That
 * is what stops automation being a black box. See docs/AUTOMATION.md §1.
 */

export const PROP_RULE = 'props.keyword'

export interface PlannedProp {
  /** Asset path relative to the assets root. */
  file: string
  name: string
  /** Timeline position, in frames. */
  startFrame: number
  durationFrames: number
  reason: string
}

/** Remove a rule's previous output, so re-running replaces rather than stacks. */
export function clearGenerated(project: Project, rule: string): Project {
  return { ...project, clips: project.clips.filter((c) => c.generatedBy?.rule !== rule) }
}

export function generatedCount(project: Project, rule: string): number {
  return project.clips.filter((c) => c.generatedBy?.rule === rule).length
}

/**
 * Where a prop should appear, in timeline frames.
 *
 * Hits are found in SOURCE time against an asset's transcript, so each one has
 * to be mapped through the clip that shows that source — a hit at 10s of source
 * is not at 10s of timeline unless the clip is untrimmed and starts at zero.
 */
export function planPropClips(
  project: Project,
  triggers: PropTrigger[],
  options: TriggerOptions,
  durationFrames: number
): PlannedProp[] {
  const fps = project.settings.fps
  const planned: PlannedProp[] = []

  const videoTracks = project.tracks.filter((t) => t.kind === 'video')
  if (videoTracks.length === 0) return planned

  for (const track of videoTracks) {
    for (const clip of clipsOnTrack(project, track.id)) {
      const transcript = project.transcripts[clip.assetId]
      if (!transcript) continue

      const clipStartMs = framesToSeconds(clip.inPoint, fps) * 1000
      const clipEndMs = clipStartMs + framesToSeconds(clip.duration, fps) * 1000

      for (const hit of findTriggerHits(transcript, triggers, options)) {
        if (hit.startMs < clipStartMs || hit.startMs >= clipEndMs) continue

        const intoClipMs = hit.startMs - clipStartMs
        const startFrame = clip.start + secondsToFrames(intoClipMs / 1000, fps)

        planned.push({
          file: hit.file,
          name: hit.name,
          startFrame,
          durationFrames,
          reason: `"${hit.matchedWord}" matched ${hit.tag}`
        })
      }
    }
  }

  return planned.sort((a, b) => a.startFrame - b.startFrame)
}

/**
 * Whether a clip on a video track has its asset transcribed: exactly the clips
 * `planPropClips` reads, so 3D props have spoken words to fire on (Round 7,
 * item 21). A transcript of a file that is not on the timeline, or that sits
 * only on an audio track, gives props nothing.
 */
export function hasTranscribedClip(project: Project): boolean {
  return project.tracks.some(
    (track) => track.kind === 'video' && clipsOnTrack(project, track.id).some((clip) => Boolean(project.transcripts[clip.assetId]))
  )
}

/** 3D props with no prop in the asset library: the tile's line and the store's notice (Round 7, item 21). */
export const PROPS_WITH_LIBRARY = '3D props come with the asset library. Get it in the Library tile.'

/** 3D props with no transcribed clip on the timeline: the tile's line and the store's notice (Round 7, item 21). */
export const PROPS_NEED_WORDS = 'Transcribe a clip on the timeline first: props fire on its spoken words.'

/**
 * The track automation writes onto.
 *
 * The topmost video track, so generated overlays land above the picture rather
 * than underneath it — and never the bottom track, which holds the footage.
 * Never a hidden track either: render/plan.ts leaves it out of the preview and
 * the export, so an overlay written there would never be seen (Round 7 follow-up).
 */
export function overlayTrackFor(project: Project): Track | null {
  const videoTracks = project.tracks.filter((t) => t.kind === 'video' && !t.locked && !t.hidden)
  if (videoTracks.length === 0) return null
  return videoTracks[videoTracks.length - 1]
}

/**
 * The video track a maker lays a block of shots on over [start, end) (POLISH.md Round 7, item 1).
 *
 * Beat sync, One photo and Film strip used to place on the build track and let
 * `findFreeSlot` walk each shot LATER past whatever the person had there, so one
 * clip under the song shifted the whole reel off the beat. So the time never
 * moves and the track climbs: from `from` (the build track) upward, the first
 * lane that is not locked, not hidden (render/plan.ts leaves a hidden track out
 * of the preview and the export), not the Director's own (`Track.director`) and
 * holds nothing overlapping the span. None free: one video track is added at the top,
 * as an overlay is (store.ts stackOverlay). At the track ceiling, null, for the
 * caller to say so. Call it on the project with the maker's own earlier output
 * cleared, so a rebuild lands on the same lane and adds nothing.
 */
export function freeVideoLane(
  project: Project,
  start: number,
  end: number,
  from: Track
): { project: Project; track: Track } | null {
  const lanes = project.tracks.filter((t) => t.kind === 'video')
  const at = lanes.findIndex((t) => t.id === from.id)
  if (at >= 0) {
    for (const lane of lanes.slice(at)) {
      if (lane.locked || lane.director || lane.hidden) continue
      if (overlapsOn(project, lane.id, start, Math.max(0, end - start)).length === 0) return { project, track: lane }
    }
  }
  if (trackLimitReached(project)) return null
  const grown = addTrack(project, 'video')
  const grownLanes = grown.tracks.filter((t) => t.kind === 'video')
  const added = grownLanes[grownLanes.length - 1]
  if (!added || project.tracks.some((t) => t.id === added.id)) return null
  return { project: grown, track: added }
}

export function makeGeneratedClip(options: {
  id: string
  assetId: string
  trackId: string
  startFrame: number
  durationFrames: number
  rule: string
  reason: string
}): Clip {
  return {
    id: options.id,
    assetId: options.assetId,
    trackId: options.trackId,
    start: Math.max(0, options.startFrame),
    duration: options.durationFrames,
    inPoint: 0,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    generatedBy: { rule: options.rule, reason: options.reason }
  }
}
