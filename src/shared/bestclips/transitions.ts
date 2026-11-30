import { anchorTransition, clipBefore, clipEnd, maxTransitionFrames, type Clip, type MediaAsset, type Project } from '../timeline'
import { sourceFramesFor } from '../render/speed'
import { fileOfSourceKey } from '../tileSource'

/**
 * Transitions between the clips Clip it places (the clip maker's lane 4,
 * piece 2; the owner, 2026-11-27: "my thought of adding the transicion to the
 * video is not for the links but for the users own videos"). Pure, so a test
 * holds every rule: no `window`, no clock, no `node:`.
 *
 * THE CHOICE: Best clips' row has a Transitions chip, Off or On, session state
 * beside the Music choice (never in the project, no undo, not dirty, not part
 * of what Analyse asks). It is live for the owner's own video (the tile's
 * file) and greyed for a link, whose clip is one continuous shot: there it
 * counts as Off whatever it was set to. A card's record takes the choice as it
 * was at the press (`CardClipRecord.transitionsChoice`).
 *
 * THE STEP (`joinCard`), after the music: when the card's clip butts against
 * a clip before it on its track that a card placed in this project, the
 * built-in dissolve (`CARD_TRANSITION_ID`, needs no asset pack) is ANCHORED at
 * the join (timeline.ts `anchorTransition`: the clip before plays a little
 * longer and nothing moves — never `addTransition`, whose ripple drags every
 * later clip, EFFECTS.md §23), `cardTransitionFrames` long. Only when the
 * clip before has footage left past its out point for the whole length (the
 * Director's headroom guard, apply2.ts, its arithmetic: render/speed.ts
 * `sourceFramesFor`, speed included); with less, the join stays a cut,
 * said. A clip before with a speed RAMP is never lengthened: its ramp spans
 * its whole length (render/speed.ts `rampSourceAt`), so ten frames more would
 * re-time every frame of it, not add a tail ('ramped'; the Director's j-cut
 * refuses re-timed clips the same way). A hold is fine: one frame held longer. The sound across the overlap is the equal-power crossfade every
 * overlap already gets (render/audioFade.ts `fadesWithNeighbours`). The
 * captions over the overlap are the incoming clip's alone
 * (captions/timeline.ts `captionEnds`).
 *
 * WHICH CLIP BEFORE: only one a card placed (`placed`). A clip of the owner's
 * own edit is never lengthened: its tail past the out point is footage they
 * did not pick, and nothing in the card's press asked to touch it. The card
 * clip before has picked words to its last frame, and the lengthened tail is
 * a third of a second the captions rule hides and the crossfade fades.
 *
 * A LINK card's clip before passes `placed` too, and is kept from being
 * lengthened only by the headroom guard: Clip it downloads a link's window
 * exactly (store.ts `CLIP_IT_EXACT`), so the clip is its whole file and has
 * no footage past its out point ('no-footage'). Should a download ever take
 * padding, a link's tail would be blended: the step reaches a link's card
 * only when its clip before is one (transitionsApply reads the incoming card).
 */

/** The transition Clip it anchors: the built-in dissolve (transitions/registry.ts), in every install. */
export const CARD_TRANSITION_ID = 'dissolve'

/** Its length at 30 fps; `cardTransitionFrames` scales it to the project's rate. */
export const CARD_TRANSITION_FRAMES_AT_30 = 10

/** The dissolve's length in the project's frames: a third of a second, at least one frame. */
export function cardTransitionFrames(fps: number): number {
  return Math.max(1, Math.round((CARD_TRANSITION_FRAMES_AT_30 * fps) / 30))
}

/**
 * What the step did, for its line:
 *   - 'joined': the dissolve anchored at the join;
 *   - 'first': nothing before the clip on its track (the first clip of the project);
 *   - 'not-ours': the clip before is not one a card placed;
 *   - 'apart': the clip before does not end where this one starts (a gap, or already overlapping);
 *   - 'no-footage': the clip before has too little footage past its out point;
 *   - 'ramped': the clip before has a speed ramp, which lengthening would re-time;
 *   - 'already': the clip already has a transition in, left as it is;
 *   - 'no-picture': the card's clip or the clip before has no picture (a sound file);
 *   - 'nothing': the card's clip is not on the timeline.
 */
export type TransitionOutcome = 'joined' | 'first' | 'not-ours' | 'apart' | 'no-footage' | 'ramped' | 'already' | 'no-picture' | 'nothing'

/** Whether the choice applies to a card of this source: never to a link's (`linkKey` is the record's source key). */
export function transitionsApply(linkKey: string): boolean {
  return fileOfSourceKey(linkKey) !== null
}

/**
 * Whether the clip before has the footage past its out point that lengthening
 * it by `frames` needs: what it would then consume (`sourceFramesFor`, speed
 * and ramp included) fits in its file.
 */
export function hasHeadroom(previous: Clip, asset: Pick<MediaAsset, 'durationFrames'>, frames: number): boolean {
  return previous.inPoint + sourceFramesFor({ ...previous, duration: previous.duration + frames }) <= asset.durationFrames
}

/**
 * The joins of this lane in the project, as the frames the song's beat is
 * fitted to (beatFit.ts): every clip that came in with Clip it's dissolve
 * (`CARD_TRANSITION_ID`) from a clip before it on its track, both of them
 * clips a card placed (`placed`). Each is the MIDDLE frame of the blend (the
 * incoming clip's start plus half its length: anchored, the blend is the
 * incoming clip's first frames), in time order. A join left a cut (no footage,
 * a ramp, Transitions Off) is not one: the owner asked for the beat on the
 * transitions.
 */
export function laneJoins(project: Project, placed: readonly string[]): number[] {
  const ours = new Set(placed)
  return project.clips
    .filter((c) => ours.has(c.id) && c.transitionIn?.id === CARD_TRANSITION_ID)
    .filter((c) => {
      const previous = clipBefore(project, c)
      return previous !== null && ours.has(previous.id)
    })
    .map((c) => c.start + Math.floor((c.transitionIn?.durationFrames ?? 0) / 2))
    .sort((a, b) => a - b)
}

/**
 * The transitions step's change for the card clip `clipId` (`placed`: every
 * clip a card placed in this project). The project comes back as the same
 * object unless the outcome is 'joined', so the caller makes one undo step or
 * none.
 */
export function joinCard(project: Project, o: { clipId: string; placed: readonly string[] }): { kind: TransitionOutcome; project: Project; frames: number } {
  const none = (kind: TransitionOutcome): { kind: TransitionOutcome; project: Project; frames: number } => ({ kind, project, frames: 0 })
  const clip = project.clips.find((c) => c.id === o.clipId)
  if (!clip) return none('nothing')
  const assetOf = (c: Clip): MediaAsset | undefined => project.assets.find((a) => a.id === c.assetId)
  const asset = assetOf(clip)
  const track = project.tracks.find((t) => t.id === clip.trackId)
  if (!asset || asset.kind !== 'video' || track?.kind !== 'video') return none('no-picture')
  const previous = clipBefore(project, clip)
  if (!previous) return none('first')
  if (clip.transitionIn) return none('already')
  if (!o.placed.includes(previous.id)) return none('not-ours')
  if (clipEnd(previous) !== clip.start) return none('apart')
  const before = assetOf(previous)
  if (!before || before.kind !== 'video') return none('no-picture')
  // A ramp spans the whole clip: a longer clip is a re-timed clip, not one with a tail.
  if (previous.ramp) return none('ramped')
  // anchorTransition's own clamp, so the footage asked for is the footage it takes.
  const frames = Math.max(1, Math.min(cardTransitionFrames(project.settings.fps), maxTransitionFrames(previous, clip)))
  if (!hasHeadroom(previous, before, frames)) return none('no-footage')
  return { kind: 'joined', project: anchorTransition(project, clip.id, CARD_TRANSITION_ID, frames), frames }
}
