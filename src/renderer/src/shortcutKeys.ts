import { isTextEntry } from '@shared/textEntry'

/**
 * Which key presses the editor's shortcuts take (App.tsx's tinykeys), and
 * which they leave to the thing that has the focus. docs/POLISH.md, Round 3,
 * items 5, 6 and 10.
 *
 * tinykeys' own rule dropped every key whose target was any input or select,
 * and every repeat. So a slider, a checkbox or a colour well that had just
 * been CLICKED kept Space, S and the arrows until something else was clicked
 * (Space toggled the checkbox instead of playing; End sent the slider to its
 * maximum), and a held arrow moved the playhead one frame and stopped.
 *
 * The rule now, in one function passed to tinykeys as its `ignore`:
 *
 * - an input method's composition is the text's;
 * - a box text is typed in keeps every key (`shared/textEntry.ts`);
 * - a select keeps its keys however it was focused: on Windows its open list
 *   is steered by those same key events (App.tsx gives a select the pointer
 *   focused the focus back once its value changes, `selectGivesBackFocus`);
 * - a slider, checkbox, radio or colour well keeps its keys when the KEYBOARD
 *   brought the focus there (Tab), and gives them to the editor when the
 *   POINTER did: the binding runs, and `runShortcut` cancels the key's default
 *   so the control does not also move or toggle.
 *
 * `:focus-visible` cannot tell those two apart: measured in the page, a
 * clicked checkbox turns focus-visible on the first key press itself. So App
 * records how the focus arrived (`focusArrival`).
 *
 * A held key: only ArrowLeft and ArrowRight repeat (the playhead, the jumps,
 * the nudges, with any modifier). Any other repeat is dropped. Only a held
 * Space has its default cancelled, and only where its first press was the
 * editor's, so a held Space cannot press a button or tick a box on release
 * (and a held Home or End on a slider the pointer focused, whose first press
 * moved the playhead, cannot then jump the slider's value);
 * every other repeat keeps its default (a held Cmd/Ctrl+Z, a held Tab, a held
 * key scrolling a list behave as they always did).
 *
 * Pure: the events are plain objects in the tests (tests/renderer/shortcutKeys.test.ts).
 */

/** The parts of a keyboard event this module reads. */
export interface KeyLike {
  key: string
  code: string
  repeat: boolean
  isComposing: boolean
  target: unknown
  currentTarget?: unknown
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  preventDefault: () => void
}

/** What has the focus, as the shortcuts see it. */
export type FocusKind = 'text' | 'select' | 'control' | 'other'

/**
 * - `text`: a box text is typed in (isTextEntry).
 * - `select`: a SELECT.
 * - `control`: any other INPUT (a slider, a checkbox, a radio, a colour well),
 *   or a disabled textarea.
 * - `other`: anything else, buttons included (they are as they always were).
 */
export function focusKind(target: unknown): FocusKind {
  if (isTextEntry(target)) return 'text'
  const el = (target ?? {}) as { tagName?: unknown }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : ''
  if (tag === 'SELECT') return 'select'
  if (tag === 'INPUT' || tag === 'TEXTAREA') return 'control'
  return 'other'
}

/**
 * How the focus arrived, kept by App: a pointer press (capture) marks the next
 * focus as the pointer's, a key press (capture) as the keyboard's, and focusin
 * records the element when it was the pointer's.
 *
 * Two cases where no fresh focusin tells the story: a press on the element
 * that already has the focus (a slider reached with Tab, then dragged) makes
 * it the pointer's; and the same element focused again with nothing focused
 * in between (the window coming back from another app) stays as it was.
 */
export interface FocusArrival {
  /** `target`: what was pressed; `active`: what had the focus at the press. */
  pointerDown: (target?: unknown, active?: unknown) => void
  keyDown: () => void
  focusIn: (target: unknown) => void
  /** The element has the focus because the pointer put it there. */
  byPointer: (target: unknown) => boolean
}

export function focusArrival(): FocusArrival {
  let pointer = false
  let focused: unknown = null
  return {
    pointerDown: (target, active) => {
      pointer = true
      if (target !== null && target !== undefined && target === active) focused = target
    },
    keyDown: () => {
      pointer = false
    },
    focusIn: (target) => {
      if (pointer) focused = target
      else if (target !== focused) focused = null
    },
    byPointer: (target) => target !== null && target !== undefined && target === focused
  }
}

/** The target keeps this key: text entry, a select, or a control the keyboard reached. */
function targetKeeps(event: KeyLike, byPointer: (target: unknown) => boolean): boolean {
  if (event.target === event.currentTarget) return false
  const kind = focusKind(event.target)
  if (kind === 'text' || kind === 'select') return true
  if (kind === 'control') return !byPointer(event.target)
  return false
}

const noModifier = (e: KeyLike): boolean => !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey

/** True when the shortcuts leave this key alone. Cancels the default of a held Space, Home or End the editor had (see above). */
export function shortcutIgnored(event: KeyLike, byPointer: (target: unknown) => boolean): boolean {
  if (event.isComposing) return true
  if (targetKeeps(event, byPointer)) return true
  if (event.repeat && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
    if (event.code === 'Space' && noModifier(event)) event.preventDefault()
    // Home and End are the editor's on a control the pointer focused (its first press ran them): a range's own default would jump on the repeats.
    else if ((event.key === 'Home' || event.key === 'End') && noModifier(event) && focusKind(event.target) === 'control') event.preventDefault()
    return true
  }
  return false
}

/**
 * Run a binding. A binding that runs with a control as its target (one the
 * pointer focused: `shortcutIgnored` let it through) cancels the key's
 * default, so the slider does not also move and the checkbox does not also
 * toggle.
 */
export function runShortcut<E extends KeyLike>(event: E, run: (event: E) => void): void {
  run(event)
  if (event.target !== event.currentTarget && focusKind(event.target) === 'control') event.preventDefault()
}

/** A select the pointer focused gives the focus back once its value changes, so the keys are the editor's again. */
export function selectGivesBackFocus(target: unknown, byPointer: (target: unknown) => boolean): boolean {
  return focusKind(target) === 'select' && byPointer(target)
}

/**
 * A held nudge (Alt+arrow, Alt+Shift+arrow) is one undo step: a press that is
 * not a repeat starts a new run, and every nudge writes inside it (the store's
 * `inOneStep`). Nothing waits for a keyup, so nothing is left open.
 */
export function heldNudge(
  inStep: (key: object, write: () => void) => void,
  nudge: (frames: number) => void
): (event: Pick<KeyLike, 'repeat' | 'preventDefault'>, frames: number) => void {
  let run: object = {}
  return (event, frames) => {
    event.preventDefault()
    if (!event.repeat) run = {}
    inStep(run, () => nudge(frames))
  }
}

/**
 * The timeline's pointer-downs that cancel the press (the ruler, a clip, the
 * playhead) do not move the focus: measured in the page, a text box keeps it.
 * They give it up here first, so a key pressed next (Cmd+Z, Space) is the
 * editor's, and a box that keeps its words on blur keeps them, as a click on an
 * empty lane already did. True when something was blurred.
 */
export function releaseFieldFocus(active: unknown): boolean {
  const kind = focusKind(active)
  if (kind === 'other') return false
  const el = active as { blur?: unknown }
  if (typeof el.blur !== 'function') return false
  ;(el.blur as () => void).call(active)
  return true
}

/**
 * `releaseFieldFocus` for the focused element, from the other pointer-downs
 * that cancel their press outside the timeline (a Preview drag, a crop, a
 * fade, the volume line, a curve, a range handle): without it, Cmd+Z after
 * such a drag was the text box's, not the drag's. Nothing where there is no
 * document (the node tests that press these handlers).
 */
export function releaseFocusedField(): boolean {
  return typeof document === 'undefined' ? false : releaseFieldFocus(document.activeElement)
}
