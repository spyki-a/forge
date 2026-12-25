/**
 * The question asked before a project with changes is left: closing the
 * window (src/main/index.ts's close guard) and replacing the project in the
 * window (File > Open, Open Recent, New Project's Start, Recover, through
 * main's 'project:askSave'). One set of words, read by both, so the two can
 * never ask differently.
 */
export const SAVE_QUESTION = {
  message: 'Save this project before closing?',
  detail: 'Your changes since the last save will be lost otherwise.',
  buttons: ['Save', "Don't Save", 'Cancel'],
  defaultId: 0,
  cancelId: 2
} as const

/**
 * The question asked before the app quits while an export, a download or a
 * split is still running (src/main/leaving.ts): asked only when the app is really
 * going to quit, never for a Mac window closed on its own. Cancel is the
 * default: the work goes on.
 */
export const BUSY_QUESTION = {
  message: 'An export, a download or a split is still running. Quit anyway?',
  detail: 'Quitting stops it and removes the unfinished file.',
  buttons: ['Quit', 'Cancel'],
  defaultId: 1,
  cancelId: 1
} as const

/** What the person answered: the button pressed, by its place in SAVE_QUESTION.buttons. */
export type LeaveAnswer = 'save' | 'discard' | 'cancel'

/** A message box's response for SAVE_QUESTION, as an answer. Anything unknown is Cancel: nothing is lost by staying. */
export function leaveAnswer(response: number): LeaveAnswer {
  if (response === 0) return 'save'
  if (response === 1) return 'discard'
  return 'cancel'
}
