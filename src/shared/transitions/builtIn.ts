import type { DragPayload } from '../dragPayload'
import type { Project } from '../timeline'
import { TRANSITIONS, type TransitionDef } from './registry'

/**
 * The built-in transitions as tiles at the head of the Library's Transitions
 * drawer (the owner, 2026-12-09; docs/PRODUCT.md 4.9, 6.1). They need nothing
 * installed, and before this a fresh install's drawer was empty until the
 * asset library was fetched, while they existed only in the Trimmer's
 * "Transition in".
 *
 * ONE source: `TRANSITIONS` (registry.ts), the table the Trimmer reads (its
 * catalogue's `transitions` starts as it, and the library's masks are added
 * after it). Imported, never copied. Using a tile gives what the Trimmer's
 * family button gives: the store's `setTransition` with the transition's id
 * and no length, so the store applies its `defaultFrames` — one undo step.
 */

/** The heading over the tiles, in the drawer's own small-caps style. */
export const BUILT_IN_HEADING = 'Built in'

/** A transition tile's tooltip, straight after its name: a built-in's and the library's own alike (Round 8 item 14). */
export const BUILT_IN_TILE_TITLE = ': click to apply it to the selected clip, or drag onto a clip'

/** What a click says with no clip selected. */
export const SELECT_A_CLIP_FIRST = 'Select a clip first, then click a transition to apply it.'

/**
 * What the drawer says when the asset library has no transitions in it, in
 * place of "Nothing here.", which the tiles above it would make untrue.
 */
export const MORE_WITH_LIBRARY = 'More transitions come with the asset library.'

/** The built-ins whose name holds the search, as the Graphics drawer searches its tiles. */
export function searchBuiltInTransitions(query: string): readonly TransitionDef[] {
  const q = query.trim().toLowerCase()
  return q === '' ? TRANSITIONS : TRANSITIONS.filter((t) => t.label.toLowerCase().includes(q))
}

/**
 * What a tile carries while dragged: the same shape as a library transition's
 * (Library.tsx), so the timeline's drop path (dropHandlers.ts `dropOnTrack`)
 * applies it to the nearest cut through the same `setTransition`. No file:
 * a built-in is drawn by the app, and that path reads only the id.
 */
export function builtInDragPayload(transition: TransitionDef): DragPayload {
  return { kind: 'transition', file: '', name: transition.label, transitionId: transition.id }
}

export interface BuiltInClickActions {
  project: Project
  selectedClipId: string | null
  setTransition: (clipId: string, transitionId: string) => void
  notify: (text: string, tone?: 'error' | 'info') => void
}

/**
 * A tile clicked: with a clip selected, its transition in becomes this one,
 * as the Trimmer's family button sets it; with none, one plain line says to
 * select a clip first. Only the id and the name are read, so a library
 * wipe's tile is applied the same way (Round 8 item 14).
 */
export function applyBuiltInTransition(transition: Pick<TransitionDef, 'id' | 'label'>, a: BuiltInClickActions): void {
  const clip = a.selectedClipId === null ? null : a.project.clips.find((c) => c.id === a.selectedClipId) ?? null
  if (!clip) {
    a.notify(SELECT_A_CLIP_FIRST, 'info')
    return
  }
  a.setTransition(clip.id, transition.id)
  a.notify(`${transition.label} applied`, 'info')
}
