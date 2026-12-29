import type { Clip, Project, Track, Transform } from '../timeline'
import { APP_NAME } from '../appName'
import { addTrack, clipsOnTrack, framesToSeconds, overlapsOn, projectDuration, secondsToFrames, trackLimitReached } from '../timeline'
import { withoutEmptiedLanes, withoutLostSounds } from '../edit/propSounds'
import { matchTriggers, type PropTrigger, type TriggerHit, type TriggerOptions } from './keywords'

/**
 * Turn rule output into ordinary timeline clips.
 *
 * Everything an automation rule produces is a normal clip the user can drag,
 * trim or delete — nothing is hidden or held in a private representation. That
 * is what stops automation being a black box. See docs/AUTOMATION.md §1.
 */

export const PROP_RULE = 'props.keyword'

export interface PlannedProp {
  /** The trigger's own `file`, exactly as the catalogue gave it (relative, or absolute for one of the app's own props). */
  file: string
  name: string
  /** Timeline position, in frames. */
  startFrame: number
  durationFrames: number
  reason: string
}

/**
 * A video track that is shown. A hidden one is in neither the preview nor the
 * export, picture or sound (render/plan.ts), and with one gap shared by every
 * track its words would take the place of a word the viewer does hear.
 */
const isReadForProps = (track: Track): boolean => track.kind === 'video' && !track.hidden

/** A clip on one whose words are heard: a muted one says none, as a reel's videos under their song. */
const isReadClip = (project: Project, clip: Clip): boolean => !clip.muted && Boolean(project.transcripts[clip.assetId])

/** Remove a rule's previous output, so re-running replaces rather than stacks. A prop's sound goes with its prop. */
export function clearGenerated(project: Project, rule: string): Project {
  return withoutLostSounds({ ...project, clips: project.clips.filter((c) => c.generatedBy?.rule !== rule) })
}

/** Clear in Place props: the props it placed, their sounds, and the track those stood on when nothing is left there. */
export const clearProps = (project: Project): Project => withoutEmptiedLanes(clearGenerated(project, PROP_RULE), project.clips)

export function generatedCount(project: Project, rule: string): number {
  return project.clips.filter((c) => c.generatedBy?.rule === rule).length
}

/**
 * How long a prop placed at `startFrame` stays: its whole length, or what is
 * left of a video that ends at `end`, so that it never makes the video longer
 * (UI round 1, decision U36). 0 when less than half a second of it would be
 * seen (or less than all of it, when it is shorter than that): it is not
 * placed. The store asks again when a full timeline moves one later.
 */
export function propLength(startFrame: number, durationFrames: number, end: number, fps: number): number {
  const length = Math.min(durationFrames, end - startFrame)
  return length < Math.min(durationFrames, Math.ceil(fps / 2)) ? 0 : length
}

/**
 * Every word a prop may be placed on, at its frame of the timeline, in time
 * order: the words of each shown video clip that is not muted, that one of the props answers to
 * and that the clip really plays.
 */
function propMatches(project: Project, triggers: PropTrigger[]): { hit: TriggerHit; startFrame: number }[] {
  const fps = project.settings.fps
  const matches: { hit: TriggerHit; startFrame: number }[] = []
  // Once for each file, however many clips it is cut into.
  const hitsOf = new Map<string, TriggerHit[]>()

  for (const track of project.tracks) {
    if (!isReadForProps(track)) continue
    for (const clip of clipsOnTrack(project, track.id)) {
      const transcript = isReadClip(project, clip) && project.transcripts[clip.assetId]
      if (!transcript) continue
      const hits = hitsOf.get(clip.assetId) ?? matchTriggers(transcript, triggers)
      hitsOf.set(clip.assetId, hits)

      const clipStartMs = framesToSeconds(clip.inPoint, fps) * 1000
      const clipEndMs = clipStartMs + framesToSeconds(clip.duration, fps) * 1000

      for (const hit of hits) {
        if (hit.startMs < clipStartMs || hit.startMs >= clipEndMs) continue
        // Rounded, a word in the clip's last half frame would be on the frame after it.
        const into = Math.min(secondsToFrames((hit.startMs - clipStartMs) / 1000, fps), clip.duration - 1)
        matches.push({ hit, startFrame: clip.start + into })
      }
    }
  }

  // The sort is stable: two on one frame stay in the order of the tracks, then of the words.
  matches.sort((a, b) => a.startFrame - b.startFrame)
  return matches
}

/**
 * Whether any word on the timeline answers to one of the props, placed or not.
 * With a plan that came back empty, this tells "no keyword was spoken" from
 * "one was, with no room left to show its prop" (PROPS_NO_ROOM).
 */
export function hasPropWord(project: Project, triggers: PropTrigger[]): boolean {
  return propMatches(project, triggers).length > 0
}

/**
 * Where a prop should appear, in timeline frames.
 *
 * Hits are found in SOURCE time against an asset's transcript, so each one has
 * to be mapped through the clip that shows that source — a hit at 10s of source
 * is not at 10s of timeline unless the clip is untrimmed and starts at zero.
 *
 * "N a minute" is one even gap between props (UI round 1, decision U29), so no
 * minute of the timeline holds more than N, and never less than a prop's own
 * length, so two are never on screen together. It is measured on the TIMELINE,
 * once every clip's words are on it: spent on the words of the whole file
 * instead, the limit was used up at the start, and a clip cut from late in a
 * long file got nothing. The same prop also waits `cooldownMs`. A word that
 * comes too soon is passed over and holds nothing back.
 *
 * A prop starts inside the clip its word is in, and ends no later than the
 * video does (`propLength`); one with no room left is passed over too. So
 * `project` is the project without the rule's own earlier clips, whose end
 * would count as the video's.
 */
export function planPropClips(
  project: Project,
  triggers: PropTrigger[],
  options: TriggerOptions,
  durationFrames: number
): PlannedProp[] {
  const fps = project.settings.fps
  if (!(options.perMinute > 0)) return []

  const matches = propMatches(project, triggers)
  const gapFrames = Math.max(durationFrames, Math.ceil((60 * fps) / options.perMinute))
  const cooldownFrames = Math.ceil((options.cooldownMs / 1000) * fps)
  const end = projectDuration(project)
  const planned: PlannedProp[] = []
  let last = -Infinity
  const lastOf = new Map<string, number>()

  for (const { hit, startFrame } of matches) {
    const length = propLength(startFrame, durationFrames, end, fps)
    if (length === 0) continue
    if (startFrame - last < gapFrames) continue
    if (startFrame - (lastOf.get(hit.assetId) ?? -Infinity) < cooldownFrames) continue
    last = startFrame
    lastOf.set(hit.assetId, startFrame)
    planned.push({
      file: hit.file,
      name: hit.name,
      startFrame,
      durationFrames: length,
      reason: `"${hit.matchedWord}" matched ${hit.tag}`
    })
  }

  return planned
}

/**
 * Whether a clip on a shown video track is heard and has its asset transcribed: exactly the clips
 * `planPropClips` reads, so 3D props have spoken words to fire on (Round 7,
 * item 21). A transcript of a file that is not on the timeline, or that sits
 * only on an audio track, gives props nothing.
 */
export function hasTranscribedClip(project: Project): boolean {
  return project.tracks.some(
    (track) => isReadForProps(track) && clipsOnTrack(project, track.id).some((clip) => isReadClip(project, clip))
  )
}

/**
 * No prop in the catalogue at all: the Props drawer's line and the store's
 * notice. The app ships its own (APP_PROP_FILES), so this is a copy of the app
 * that lost them, and installing it again is what brings them back.
 */
export const PROPS_MISSING = `The props that come with ${APP_NAME} are missing from this copy. Install ${APP_NAME} again to bring them back.`

/**
 * A keyword was spoken, and every one of them too close to the end of the
 * video for a prop to show (planPropClips passes over a prop with less than
 * half a second left). 'No keywords matched' was untrue there.
 */
export const PROPS_NO_ROOM = 'A keyword was spoken, but too close to the end of the video: a prop needs half a second to show.'

/**
 * Place props with no clip it could read (`hasTranscribedClip`): the block's
 * line and the store's notice (Round 7, item 21). True with nothing
 * transcribed, and with the transcribed clip only on an audio or a hidden track.
 */
export const PROPS_NEED_WORDS = 'Transcribe a clip on a video track that is showing: props fire on its spoken words.'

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
  /** Where it lands and how big; the whole frame, in the middle, unless given. */
  transform?: Readonly<Transform>
}): Clip {
  return {
    id: options.id,
    assetId: options.assetId,
    trackId: options.trackId,
    start: Math.max(0, options.startFrame),
    duration: options.durationFrames,
    inPoint: 0,
    volume: 1,
    transform: options.transform ? { ...options.transform } : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    generatedBy: { rule: options.rule, reason: options.reason }
  }
}
