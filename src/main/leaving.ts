import type { LeaveAnswer } from '@shared/leaveWords'
import type { Job } from '@shared/types'

/*
 * Leaving the app: the window's close, a quit, and a second launch (the
 * polish audit's round 1, items 4, 5, 7, 8, 9, 10 and 15). Every decision is
 * here, with everything it touches handed in, so a test drives it with fake
 * functions; src/main/index.ts only wires Electron's events to it.
 *
 * The flags, one set per window (a window made again starts fresh):
 *
 *  - `approved`: this window's questions were answered and it may close.
 *  - `quitRequested`: a quit was held for a question (Cmd+Q, or File > Quit on
 *    Windows); once the window closes with the answer, the app quits. Cleared
 *    by every Cancel, so a later Cmd+W on a Mac does not quit.
 *  - `quitApproved`: this quit needs no more questions (the busy question was
 *    answered Quit, or none was owed); a second before-quit asks nothing.
 *  - `guarding`: a question is on screen, or a save is awaited.
 *  - `pendingSave`: the wait for the page's answer to Save. It has no timer:
 *    a Save dialog can stay open as long as the person likes. It is disarmed
 *    when the page is gone, and by a second close press, which asks again.
 */

/** What the page last reported that leaving reads (main/menu.ts MenuState). */
export interface LeaveState {
  recording: boolean
  dirty: boolean
  projectId: string | null
}

/** A wait for the page's 'project:saved' answer. */
export interface SaveWait {
  promise: Promise<boolean>
  /** Stop waiting: the promise answers false, and a late answer is ignored. */
  disarm: () => void
}

type SavedListener = (event: unknown, ok: unknown) => void

/** Where 'project:saved' arrives: ipcMain in the app, an EventEmitter in a test. */
export interface SaveBus {
  on(channel: 'project:saved', listener: SavedListener): unknown
  off(channel: 'project:saved', listener: SavedListener): unknown
}

/**
 * Ask the page to save, and wait for its answer: true only for a save that was
 * written. No timer: the 20 s one closed nothing when a Save dialog was left
 * open longer, and its listener stayed behind to catch a later answer.
 */
export function waitForSaveReply(bus: SaveBus, send: () => void): SaveWait {
  let settle: (ok: boolean) => void = () => undefined
  let done = false
  const promise = new Promise<boolean>((resolve) => {
    settle = resolve
  })
  const finish = (ok: boolean): void => {
    if (done) return
    done = true
    bus.off('project:saved', listener)
    settle(ok)
  }
  const listener: SavedListener = (_event, ok) => finish(ok === true)
  bus.on('project:saved', listener)
  send()
  return { promise, disarm: () => finish(false) }
}

/** The two queues a quit stops: the exports and the downloads (main/queue.ts JobQueue). */
export interface StoppableQueue {
  list(): Job[]
  cancelAll(): void
  on(event: 'changed', listener: () => void): unknown
  off(event: 'changed', listener: () => void): unknown
}

const unfinished = (queues: readonly StoppableQueue[]): boolean =>
  queues.some((q) => q.list().some((job) => job.status === 'queued' || job.status === 'running'))

/** An export or a download is queued or running. */
export function queuesBusy(queues: readonly StoppableQueue[]): boolean {
  return unfinished(queues)
}

/**
 * Cancel every job and wait until none is queued or running, at most `limitMs`.
 *
 * A cancelled job reaches 'cancelled' only after its clean-up ran (the
 * export's unfinished file unlinked, a download's partials removed: run.ts and
 * download.ts do it before they reject), so waiting for the status is waiting
 * for the clean-up. The cap is for a clean-up that never ends (Windows'
 * taskkill is a process of its own).
 */
export function stopQueues(queues: readonly StoppableQueue[], limitMs: number): Promise<void> {
  for (const q of queues) q.cancelAll()
  if (!unfinished(queues)) return Promise.resolve()
  return new Promise((resolve) => {
    const check = (): void => {
      if (!unfinished(queues)) done()
    }
    const done = (): void => {
      clearTimeout(timer)
      for (const q of queues) q.off('changed', check)
      resolve()
    }
    const timer = setTimeout(done, limitMs)
    for (const q of queues) q.on('changed', check)
  })
}

/** What a quit waits for its stopped work, at most. */
export const STOP_WORK_LIMIT_MS = 5_000

export interface LeavingDeps {
  platform: NodeJS.Platform
  hasWindow: () => boolean
  /** Close the window (it comes back through onClose, approved). */
  closeWindow: () => void
  state: () => LeaveState
  /** An export or a download is queued or running, or a clip is being split. */
  busy: () => boolean
  /** The take question: true for Stop and Keep. */
  askTake: () => Promise<boolean>
  /** Stop the take and wait until it is on the timeline: false if it did not land. */
  stopTake: () => Promise<boolean>
  /** The busy question (leaveWords.ts BUSY_QUESTION): true for Quit. */
  askBusy: () => Promise<boolean>
  /** The save question (leaveWords.ts SAVE_QUESTION). */
  askSave: () => Promise<LeaveAnswer>
  /** Ask the page to save, and wait for its answer. */
  requestSave: () => SaveWait
  /** Delete the autosave copy of the project left (Don't Save), and refuse its in-flight writes. */
  discardAutosave: (projectId: string) => Promise<void>
  /** Cancel the exports, the downloads and the split, and wait for their clean-up (capped). */
  stopWork: () => Promise<void>
  /** app.quit(). */
  quit: () => void
}

export interface Leaving {
  /** The window's 'close': true to let it close, false when it is held (the caller prevents it). */
  onClose: () => boolean
  /** 'before-quit': true to let the quit go on (the caller cleans up), false when it is held. */
  onBeforeQuit: () => boolean
  /** The page is gone, destroyed or not responding: a save it was asked for can never be answered. */
  pageGone: () => void
  /** A window was made: every flag starts fresh. */
  windowCreated: () => void
  /** The window closed: a quit that was waiting for it goes on (a Mac stays open otherwise). */
  windowClosed: () => void
}

export function createLeaving(deps: LeavingDeps): Leaving {
  let approved = false
  let quitRequested = false
  let quitApproved = false
  let guarding = false
  let pendingSave: SaveWait | null = null
  /** The guard run that owns the flags; an older run, overtaken, changes nothing. */
  let run = 0
  /** The busy question asked with no window (a Mac whose window was closed). */
  let askingAlone = false

  // On Windows closing the window quits the app (window-all-closed); on a Mac only a quit does.
  const willQuit = (): boolean => quitRequested || deps.platform !== 'darwin'
  const busyOwed = (): boolean => willQuit() && !quitApproved && deps.busy()
  const owed = (): boolean => {
    const s = deps.state()
    return s.recording || s.dirty || busyOwed()
  }

  const drop = (): void => {
    pendingSave?.disarm()
    pendingSave = null
    run++
    guarding = false
  }

  async function guard(mine: number): Promise<void> {
    const current = (): boolean => mine === run
    const stay = (): void => {
      if (!current()) return
      pendingSave = null
      guarding = false
      quitRequested = false
      quitApproved = false
    }
    try {
      // The take first: stopping it is what makes the project dirty, so the save question covers it.
      if (deps.state().recording) {
        if (!(await deps.askTake())) return stay()
        if (!current()) return
        if (!(await deps.stopTake())) return stay()
        if (!current()) return
      }
      // Before the save question, so a Cancel here has saved and deleted nothing.
      if (busyOwed()) {
        if (!(await deps.askBusy())) return stay()
        if (!current()) return
        quitApproved = true
      }
      let discard: string | null = null
      const s = deps.state()
      if (s.dirty) {
        const answer = await deps.askSave()
        if (!current()) return
        if (answer === 'cancel') return stay()
        if (answer === 'save') {
          pendingSave = deps.requestSave()
          const saved = await pendingSave.promise
          // Overtaken by a second press (which disarmed this wait and asks again), or the window is gone.
          if (!current()) return
          pendingSave = null
          if (!saved) return stay()
        } else if (s.projectId !== null) {
          discard = s.projectId
        }
      }
      // A quit asked for while a question was up (Cmd+Q over it) still owes the busy question.
      if (busyOwed()) {
        if (!(await deps.askBusy())) return stay()
        if (!current()) return
      }
      // Done only once leaving is certain: a Cancel above keeps the autosave copy.
      if (discard !== null) await deps.discardAutosave(discard)
      if (willQuit()) {
        quitApproved = true
        await deps.stopWork()
      }
      if (!current()) return
      approved = true
      guarding = false
      const quitting = willQuit()
      deps.closeWindow()
      // An approved quit quits on every platform: on Windows window-all-closed does not come while an export's hidden frame window lives.
      if (quitting) deps.quit()
    } catch {
      // A question that could not be shown is a reason to stay, never to close and hope.
      stay()
    }
  }

  return {
    onClose: () => {
      if (approved) return true
      // A second press while the page has not answered Save: stop waiting, and ask again.
      if (pendingSave) drop()
      // A question is on screen: it answers this close too.
      if (guarding) return false
      if (!owed()) return true
      guarding = true
      void guard(++run)
      return false
    },

    onBeforeQuit: () => {
      if (quitApproved) return true
      if (deps.hasWindow()) {
        if (approved) return true
        // This is a quit, so the busy question counts on a Mac too.
        const s = deps.state()
        if (!s.recording && !s.dirty && !deps.busy()) {
          quitApproved = true
          return true
        }
        quitRequested = true
        // Routed through the window's own guard: one question, one answer. A guard already running takes the quit with it.
        if (!guarding) deps.closeWindow()
        return false
      }
      // No window (a Mac after its window was closed): only the busy question can be owed.
      if (askingAlone) return false
      if (!deps.busy()) {
        quitApproved = true
        return true
      }
      askingAlone = true
      void (async () => {
        let go = false
        try {
          go = await deps.askBusy()
        } catch {
          go = false
        }
        askingAlone = false
        if (!go) return
        quitApproved = true
        await deps.stopWork()
        deps.quit()
      })()
      return false
    },

    pageGone: () => {
      // The run waiting on it answers false and stays: nothing in a dead page can be saved.
      pendingSave?.disarm()
    },

    windowCreated: () => {
      drop()
      approved = false
      quitRequested = false
      quitApproved = false
    },

    windowClosed: () => {
      drop()
      // On Windows window-all-closed quits already; a Mac would stay in the Dock.
      if (quitRequested && deps.platform === 'darwin') deps.quit()
    }
  }
}

/** A second launch of the app: what is done with the window the first one has. Its arguments are never read. */
export function secondLaunch(window: { minimized: boolean } | null): 'create' | 'restore' | 'focus' {
  if (!window) return 'create'
  return window.minimized ? 'restore' : 'focus'
}
