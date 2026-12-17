import { inOneStep, useEditor } from './store'

/*
 * One undo step per gesture on a control (docs/POLISH.md Round 3, item 1).
 *
 * A slider, a raw range or a colour well writes the project on EVERY input
 * event, and each write used to be an undo step of its own: one drag across a
 * slider pushed a hundred and wiped the whole history. Its writes now go
 * through the store's run (`inOneStep`), under a key that is the control's
 * own and is made fresh when a gesture starts — a pointerdown, a keydown that
 * is not a repeat — and whenever what the control writes to changes (the
 * selected clip: a well whose picker stays open while another clip is
 * selected must not fold the second clip's colour into the first's step).
 *
 * Nothing is held open, so a release that never arrives, an unmount or a
 * window blur loses nothing; an unrelated edit, a shortcut or an undo ends
 * the run (the store's rule). The key is kept per ELEMENT rather than in a
 * React hook, so the controls that use it can still be called as plain
 * functions (the walks in tests/renderer) and a row drawn in a loop needs no
 * component of its own: the element is the control's identity.
 */

interface ControlRun {
  key: object
  /** What the run's writes went to when it began: the selected clip. */
  target: unknown
}

const runs = new WeakMap<object, ControlRun>()

/** What a control on the page writes to: the clip it edits is the selected one. */
const writingTo = (): unknown => useEditor.getState().selectedClipId

function startRun(control: object): ControlRun {
  const run = { key: {}, target: writingTo() }
  runs.set(control, run)
  return run
}

/** The handlers that start a gesture: spread them onto the control. */
export const stepStarts = {
  onPointerDown: (e: { currentTarget: object }): void => {
    startRun(e.currentTarget)
  },
  onKeyDown: (e: { currentTarget: object; repeat: boolean }): void => {
    // A held key's repeats are one gesture with the press that started them.
    if (!e.repeat) startRun(e.currentTarget)
  }
}

/** Runs a control's write (from its onChange) inside the control's current step. */
export function writeInStep(e: { currentTarget?: object | null }, write: () => void): void {
  // An event with no element (a caller that is not React's): a step of its own, as before.
  if (typeof e.currentTarget !== 'object' || e.currentTarget === null) {
    write()
    return
  }
  const run = runs.get(e.currentTarget)
  inOneStep((run && run.target === writingTo() ? run : startRun(e.currentTarget)).key, write)
}
