import type { LeaveAnswer } from '@shared/leaveWords'
import type { NewProjectChoice } from '@shared/project/newProject'
import { flatDepthNote } from '@shared/project/flatDepth'

/*
 * Every way the page replaces the project in the window, and the one question
 * before each: File > Open, Open Recent and Cmd/Ctrl+O (`openFromFile`), New
 * Project's Start (`startNew`), and the recovery bar's Recover (`recover`).
 * Best clips' "Start a new project" is its own flow and saves first without
 * asking (store.ts answerBestClipsQuestion).
 *
 * A plain module with everything it touches handed in, so a test drives it
 * without a window: App.tsx only wires it (the bridge, the store, saveNow).
 *
 * The rules:
 * - The question is asked only when the project has changes (`dirty`), never
 *   for an untouched Untitled. A take being recorded is stopped first, so it
 *   lands in the project being left, and the question then covers it.
 * - Open and Open Recent choose and read the file FIRST, then ask: cancelling
 *   the Open dialog asks nothing. When the answer was Save the file is read
 *   again before it is loaded, so opening the project that is open (and just
 *   saved) loads what was saved, not what was read before the save.
 * - A Save that fails, or whose Save dialog is cancelled, goes no further.
 * - Cancel leaves everything as it was; Don't Save deletes the autosave copy
 *   of the project being left, so it is not offered again at the next launch.
 * - One at a time: a second press for one action (a menu accelerator and the
 *   page's own hotkey both firing) shows no second dialog or question.
 */

/** What `openProject` and `recoverProject` read: the bridge's own type, so a field main adds reaches the caller. */
export type OpenedFile = NonNullable<Awaited<ReturnType<Window['forge']['openProject']>>>

export interface ProjectRouteDeps {
  /** The project in the window, as it is now. */
  current: () => { dirty: boolean; recording: boolean; projectId: string | null }
  /** Stop a take being recorded and wait for it to land (recorder.ts stopVoiceOver). */
  stopRecording: () => Promise<void>
  /** The close question (main's 'project:askSave'). */
  askSave: () => Promise<LeaveAnswer>
  /** Save the project in the window: false when not saved (a refused dialog, a failed write, said by saveNow itself). */
  save: () => Promise<boolean>
  clearAutosave: (projectId: string) => Promise<void>
  openProject: (path?: string) => Promise<OpenedFile | null>
  recoverProject: (file: string) => Promise<OpenedFile | null>
  /** The store's loadProject; `unsaved` for a recovered autosave. */
  load: (opened: OpenedFile, opts?: { unsaved?: boolean }) => void
  newProject: (choice: NewProjectChoice) => void
  rememberRecent: (path: string) => void
  /** An information notice (the store's notify with 'info'). */
  notify: (text: string) => void
}

/** How the project in the window was left: kept as it was ('stay'), or free to replace. */
export type Left = 'clean' | 'saved' | 'discarded' | 'stay'

/** The question, when there is something to lose; nothing is replaced here. */
export async function leaveCurrent(deps: ProjectRouteDeps): Promise<Left> {
  if (deps.current().recording) await deps.stopRecording()
  const { dirty, projectId } = deps.current()
  if (!dirty) return 'clean'
  const answer = await deps.askSave()
  if (answer === 'cancel') return 'stay'
  if (answer === 'save') return (await deps.save()) ? 'saved' : 'stay'
  if (projectId) await deps.clearAutosave(projectId).catch(() => undefined)
  return 'discarded'
}

/**
 * The recovery bar's Discard: the autosave copy to delete, or null for none.
 * Never the copy of the project open in the window now: that file is this
 * session's own crash copy.
 */
export function discardedAutosave(offered: string | null, open: string | null | undefined): string | null {
  if (!offered || offered === open) return null
  return offered
}

export interface ProjectRoutes {
  /**
   * File > Open (no path: main's Open dialog), Open Recent and Cmd/Ctrl+O.
   * The project loaded, or null when nothing was (the dialog cancelled, the
   * question answered Cancel, a Save not made, or a press while another is
   * running). The place for anything shown after a project is opened from a file.
   */
  openFromFile: (path?: string) => Promise<OpenedFile | null>
  /** New Project's Start: true when the new project is in the window (the card closes), false to leave the card open. */
  startNew: (choice: NewProjectChoice) => Promise<boolean>
  /** The recovery bar's Recover: true when the autosave is in the window (the bar goes), false to leave the bar. */
  recover: (file: string) => Promise<boolean>
}

export function makeProjectRoutes(deps: ProjectRouteDeps): ProjectRoutes {
  let running = false
  const once = async <T>(busy: T, run: () => Promise<T>): Promise<T> => {
    if (running) return busy
    running = true
    try {
      return await run()
    } finally {
      running = false
    }
  }

  return {
    openFromFile: (path) =>
      once(null, async () => {
        let opened = await deps.openProject(path)
        if (!opened) return null
        const left = await leaveCurrent(deps)
        if (left === 'stay') return null
        if (left === 'saved') {
          // The save may have written the very file chosen: load it as it is now.
          opened = await deps.openProject(opened.path)
          if (!opened) return null
        }
        deps.load(opened)
        if (opened.path) deps.rememberRecent(opened.path)
        // Depth layers left on the other computer: said once, after the load, on Open only (Recover drops no bake).
        const note = flatDepthNote(opened.flatDepth, opened.behindLost)
        if (note) deps.notify(note)
        return opened
      }),

    startNew: (choice) =>
      once(false, async () => {
        if ((await leaveCurrent(deps)) === 'stay') return false
        deps.newProject(choice)
        return true
      }),

    recover: (file) =>
      once(false, async () => {
        const opened = await deps.recoverProject(file)
        if (!opened) return false
        if ((await leaveCurrent(deps)) === 'stay') return false
        deps.load(opened, { unsaved: true })
        return true
      })
  }
}
