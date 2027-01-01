import { app, BrowserWindow, dialog, ipcMain, powerMonitor, powerSaveBlocker, protocol, screen, session, shell } from 'electron'
import { afterCrash, BINARIES_BODY, BINARIES_TITLE, crashWords, PRELOAD_BODY, PRELOAD_TITLE } from './crashWords'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { access } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { LOG_FOLDER, startMessage } from '@shared/logText'
import { captureConsole, fatalMessage, flushLog, initLog, logIpcFailures, pageConsoleLine, writeLog } from './log'
import { getSettings, savedKeys, setSettings } from './store'
import { appPages, devRendererUrl } from '@shared/windowGuard'
import { guardEveryWindow, guardPermissions } from './windowGuard'
import {
  abortLinkRuns,
  allowAutosaves,
  busyWork,
  cancelAnalyses,
  cancelSplit,
  discardAutosave,
  linkTool,
  quitHelperJobs,
  registerIpc,
  stopRunningWork,
  updateDeps,
  updateSettings
} from './ipc'
import { scheduleLaunchCheck } from './update'
import { UPDATE_CHANNELS } from '@shared/update'
import { applyMenu, EMPTY_MENU_STATE, installTextContextMenu, readMenuState, type MenuState } from './menu'
import { createLeaving, secondLaunch, waitForSaveReply } from './leaving'
import { BUSY_QUESTION, SAVE_QUESTION, leaveAnswer } from '@shared/leaveWords'
import { addRecent, cleanRecent, missingRecent } from '@shared/recentProjects'
import { registerMediaProtocol } from './mediaProtocol'
import { fitFirstWindow } from './windowFit'
import { SPELLCHECK, keepSpellCheckerHome } from './spellChecker'
import { assertBinaries } from './ffmpeg/paths'
import { runLaunchSweep, startSidecar, stopSidecar, type SidecarStatus } from './sidecar/service'
import { helperInstallOptions } from './sidecar/installDeps'
import { appUserModelId } from '@shared/appId'
import { createNotepad, firstWeekday } from './notepad'
import { createReminderNudge, wallMinute } from './reminderNudge'
import { PHONE_CHANGED } from '@shared/phone'
import { asksIn, bestParts } from '@shared/talkAsk'
import { createPhone, type Phone } from './phone'
import { createReader } from './phone/reader'
import { packFetch } from './sidecar/installDeps'

let mainWindow: BrowserWindow | null = null
/** Null until it is made, below: the log asks for its key at every line, and a failure before that is still written down. */
let phone: Phone | null = null

/*
 * One copy of the installed app at a time (the polish audit's round 1, item
 * 10): two copies would write over each other's settings and recent list. A
 * second launch hands over to the first (its 'second-instance' below) and
 * quits before anything of its own starts: no log line, no window. Only when
 * packaged: in development electron-vite starts the new copy before the old
 * one has gone, and a lock would end the dev server.
 */
const singleCopy = !app.isPackaged || app.requestSingleInstanceLock()
if (!singleCopy) app.quit()

/*
 * The log file (docs/BETA.md R11, src/main/log.ts), first of all, so every
 * line after this lands in it: userData/logs/main.log, the saved keys and the
 * home folder taken out of every line. Then everything main already prints
 * with console.error and console.warn (still printed to the terminal), every
 * failed channel of the page's (the wrap is on ipcMain.handle, so it covers
 * each handler registerIpc adds below), and an exception or a rejection
 * nobody caught. The monitor event and the warning event only listen: Node's
 * and Electron's own handling (the error dialog, the crash) is unchanged.
 */
initLog({ dir: join(app.getPath('userData'), LOG_FOLDER), home: homedir(), secrets: () => [...savedKeys(), ...(phone?.keys() ?? [])] })
captureConsole(console)
logIpcFailures(ipcMain)
process.on('uncaughtExceptionMonitor', (err, origin) => {
  writeLog('error', 'app', fatalMessage(err, origin))
  flushLog()
})
process.on('warning', (warning) => {
  if (warning.name === 'UnhandledPromiseRejectionWarning') writeLog('error', 'app', fatalMessage(warning, 'unhandledRejection'))
})
if (singleCopy) writeLog(
  'info',
  'app',
  startMessage({
    name: app.getName(),
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    systemVersion: process.getSystemVersion(),
    arch: process.arch,
    electron: process.versions.electron ?? '?',
    chrome: process.versions.chrome ?? '?'
  })
)

/*
 * One taskbar button on Windows (docs/BETA.md R8): the installer's shortcuts
 * carry the app id as their Application User Model ID, so the running app
 * says the same id before any window exists (src/shared/appId.ts says why,
 * and why only in an installed build on Windows).
 */
const modelId = appUserModelId(process.platform, app.isPackaged)
if (modelId) app.setAppUserModelId(modelId)

/*
 * Where the app's pages are, and the guard on every window (security review
 * 2026-12-01, B1 and B2; the rules are src/shared/windowGuard.ts).
 *
 * The development server's address is read through devRendererUrl, which
 * answers null in a packaged app, at every site that reads it (here and
 * graphics/frameServer.ts). The guard is registered before any window exists,
 * so it is on the editor's window and the hidden graphics window alike: no
 * navigation away from these pages, and a link opens in the browser only when
 * it is https.
 */
const devUrl = devRendererUrl(app.isPackaged, process.env.ELECTRON_RENDERER_URL)
const pages = appPages(
  pathToFileURL(join(__dirname, '../renderer/index.html')).href,
  pathToFileURL(join(__dirname, '../renderer/graphics.html')).href,
  devUrl
)
guardEveryWindow(app, pages, (url) => shell.openExternal(url))

/**
 * Local media cannot be loaded as file:// from the renderer's origin. A privileged
 * scheme fixes that — and `stream: true` is what gives us HTTP range requests,
 * without which seeking in a <video> element does not work at all.
 */
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'forge-media',
    /*
     * corsEnabled, or the GPU grade cannot see the picture.
     *
     * WebGL refuses a texture from an element that was not fetched with CORS
     * approval, so the preview elements ask for it — and without this flag
     * Chromium fails that request outright rather than consulting the
     * Access-Control-Allow-Origin header the handler already sends. The result
     * was every image failing to load at all: a black preview with the audio
     * still playing.
     */
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
])

/*
 * The Notepad, one for the whole app (src/main/notepad.ts): its file is read
 * once the app knows it is the only copy (`nudge.start`, or the page's first
 * ask), so a second copy never touches it. What is waiting to be written is
 * written now at each place below that may be the last: the window gone, the
 * page gone, the computer asleep, Windows shutting down, the quit.
 */
const notepad = createNotepad({
  dir: app.getPath('userData'),
  firstDay: () => firstWeekday(app.getSystemLocale()),
  log: (line) => writeLog('warn', 'app', line)
})
const nudge = createReminderNudge({
  reminders: () => notepad.reminders(),
  minute: wallMinute,
  mac: process.platform === 'darwin',
  window: () => mainWindow,
  isActive: () => app.isActive(),
  bounce: () => void app.dock?.bounce('critical'),
  openWindow: () => createWindow()
})

/*
 * The phone (Settings > Telegram, src/main/phone/). Not in an installed app yet:
 * there it answers "closed" and Telegram is never asked, whatever is on the
 * disk. "Stay reachable" is not offered on Windows, where nobody has seen it
 * hold with the screen dark.
 */
phone = createPhone({
  dir: join(app.getPath('userData'), 'phone'),
  open: !app.isPackaged,
  fetch: (address, options) => packFetch()(address, options),
  reader: createReader({ linkTool }),
  asksIn,
  bestParts,
  power:
    process.platform === 'darwin'
      ? { onBattery: () => powerMonitor.isOnBatteryPower(), hold: () => powerSaveBlocker.start('prevent-app-suspension'), letGo: (id) => void powerSaveBlocker.stop(id) }
      : null,
  changed: (status) => mainWindow?.webContents.send(PHONE_CHANGED, status),
  log: (line) => writeLog('info', 'app', line)
})

/**
 * What the renderer last told us about itself.
 *
 * The menu's enabled states and the close guard both read it. Held here rather
 * than asked for on demand because a menu is rebuilt on every change and an IPC
 * round-trip per rebuild would make the menu bar lag behind the editor.
 */
let menuState: MenuState = EMPTY_MENU_STATE
/** File > Open Recent, kept in the settings (src/shared/recentProjects.ts): never logged, it is the person's folders. */
let recentProjects: readonly string[] = []

/**
 * Ask the renderer to stop the take, and wait until it is on the timeline.
 *
 * Waits on the renderer's own state report rather than a reply to the
 * command: `recording` clears only after the take has been saved AND placed,
 * so by the time it does, the project is dirty and the save question sees it.
 * Stopping during the count-in keeps nothing, and clears it at once.
 *
 * A take that has not landed in a minute is a reason to stay open — the same
 * rule as a save that has not finished — never a reason to close and hope.
 */
function stopRecording(window: BrowserWindow): Promise<boolean> {
  return new Promise((resolve) => {
    if (!menuState.recording) {
      resolve(true)
      return
    }
    const onState = (_e: unknown, next: Partial<MenuState>): void => {
      if (next?.recording !== true) done(true)
    }
    const done = (stopped: boolean): void => {
      clearTimeout(timer)
      ipcMain.off('menu:state', onState)
      resolve(stopped)
    }
    const timer = setTimeout(() => done(false), 60_000)
    ipcMain.on('menu:state', onState)
    window.webContents.send('menu:command', 'stopRecording')
  })
}

/** The take question: true for Stop and Keep. */
async function askTake(window: BrowserWindow): Promise<boolean> {
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    buttons: ['Stop and Keep', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: 'A voice-over is recording.',
    detail: 'Stop it to keep the take — it goes on the timeline where it began. Closing without stopping would lose it.'
  })
  return response === 0
}

/** The busy question (shared/leaveWords.ts), over the window, or alone when there is none (a Mac whose window was closed). */
async function askBusy(): Promise<boolean> {
  const options = {
    type: 'warning' as const,
    buttons: [...BUSY_QUESTION.buttons],
    defaultId: BUSY_QUESTION.defaultId,
    cancelId: BUSY_QUESTION.cancelId,
    message: BUSY_QUESTION.message,
    detail: BUSY_QUESTION.detail
  }
  const window = mainWindow
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
  return response === 0
}

/*
 * Do not let the window, or a quit, take an hour of work with it: every
 * decision is src/main/leaving.ts's (the take, an export or a download still
 * running, the unsaved project, a save the page has not answered yet, and a
 * Mac's quit that has to wait for the window), and these are its hands.
 */
const leaving = createLeaving({
  platform: process.platform,
  hasWindow: () => mainWindow !== null,
  closeWindow: () => mainWindow?.close(),
  state: () => menuState,
  busy: busyWork,
  askTake: async () => (mainWindow ? askTake(mainWindow) : false),
  stopTake: async () => (mainWindow ? stopRecording(mainWindow) : false),
  askBusy,
  askSave: async () => {
    const window = mainWindow
    if (!window) return 'cancel'
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      buttons: [...SAVE_QUESTION.buttons],
      defaultId: SAVE_QUESTION.defaultId,
      cancelId: SAVE_QUESTION.cancelId,
      message: SAVE_QUESTION.message,
      detail: SAVE_QUESTION.detail
    })
    return leaveAnswer(response)
  },
  /*
   * Wait for the save to finish before closing: the renderer owns the project
   * and the save is asynchronous, so closing on the reply alone would race the
   * write. No timer: a Save dialog may stay open as long as the person likes.
   */
  requestSave: () => waitForSaveReply(ipcMain, () => mainWindow?.webContents.send('menu:command', 'save')),
  discardAutosave,
  stopWork: () => stopRunningWork(),
  quit: () => app.quit()
})

function createWindow(): void {
  // A window made again (a Mac's Dock, a second launch) starts with fresh flags, an empty menu state and its autosaves allowed.
  leaving.windowCreated()
  menuState = EMPTY_MENU_STATE
  allowAutosaves()
  /*
   * The window's design, cut to the primary screen's work area when it does
   * not fit (Round 8, item 4: a Windows laptop at 125% or 150% scaling put the
   * EXPORT strip under the taskbar). A screen that fits gets these unchanged,
   * with no place set (windowFit.ts).
   */
  const fit = fitFirstWindow(
    {
      width: 1400,
      height: 900,
      minWidth: 1100,
      minHeight: 680,
    },
    screen.getPrimaryDisplay().workArea
  )
  mainWindow = new BrowserWindow({
    width: fit.width,
    height: fit.height,
    minWidth: fit.minWidth,
    minHeight: fit.minHeight,
    ...(fit.x !== undefined && fit.y !== undefined ? { x: fit.x, y: fit.y } : {}),
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // The cream page (ink-950 in styles.css), so the window never flashes dark before the first paint.
    backgroundColor: '#f6f2ea',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: SPELLCHECK
    }
  })

  mainWindow.on('ready-to-show', () => {
    // A work area smaller than the window's floor: the whole of it, before the window is shown.
    if (fit.maximize) mainWindow?.maximize()
    mainWindow?.show()
    /*
     * The update notice's launch check (src/main/update.ts): a packaged app
     * only, once per run, UPDATE_LAUNCH_DELAY_MS from now, with the switch on.
     * A failure is a line in the log and nothing on screen; a newer version
     * goes to the window, which draws the bar.
     */
    scheduleLaunchCheck({
      ...updateDeps(),
      packaged: app.isPackaged,
      notice: () => updateSettings().notice,
      later: () => updateSettings().later,
      show: (found) => mainWindow?.webContents.send(UPDATE_CHANNELS.available, found),
      log: (message) => writeLog('warn', 'app', message)
    })
  })

  // The page's own errors and warnings in the log (caughtError's lines among them): log.ts pageConsoleLine.
  mainWindow.webContents.on('console-message', (details) => pageConsoleLine(details))

  /*
   * Full screen, told to the renderer so it can offer the way out.
   *
   * View → Toggle Full Screen went in and nothing came out: Escape reached
   * nothing, and on Windows full screen hides the very menu the toggle is in.
   * The renderer shows an Exit button while this is true, and asks to leave
   * on an Escape nothing else wanted — see src/shared/fullScreen.ts.
   */
  mainWindow.on('enter-full-screen', () => mainWindow?.webContents.send('window:fullscreen', true))
  mainWindow.on('leave-full-screen', () => mainWindow?.webContents.send('window:fullscreen', false))

  /*
   * The close guard: leaving.ts asks what has to be asked (a take, an export
   * still running on a quit, the unsaved project) and closes the window again
   * once it may. There was no `close` handler at all once, and closing the
   * window discarded everything since the last save with no prompt.
   */
  const window = mainWindow
  window.on('close', (event) => {
    if (!leaving.onClose()) event.preventDefault()
  })

  // A closed window is let go of: nothing is sent to it again, and the menu is built with none.
  window.on('closed', () => {
    notepad.flush()
    if (mainWindow === window) mainWindow = null
    menuState = EMPTY_MENU_STATE
    applyMenu(null, menuState, [...recentProjects])
    leaving.windowClosed()
  })
  // Windows shutting down ends the app with no quit (electron.d.ts, 'will-quit').
  window.on('session-end', () => notepad.flush())
  window.on('session-end', () => phone?.stop())
  window.webContents.on('destroyed', () => leaving.pageGone())
  // A split lands in the page that asked for it: one closed (a Mac's app stays), or loaded again after a crash, waits for none.
  window.webContents.on('destroyed', cancelSplit)
  window.webContents.on('did-navigate', cancelSplit)

  /*
   * Say something when the renderer dies or stops responding.
   *
   * Without these a crashed or wedged renderer is just a window that stopped
   * repainting: no error, no log, nothing to report — which is indistinguishable
   * from the app working slowly, and impossible to debug from a description.
   */
  /*
   * After the process is gone the window is opened again on OK (Round 8,
   * item 19): the fresh page lists the exports main still runs, reports its
   * own menu state, and offers the autosave back in its recovery bar. Not for
   * a clean exit (a window closing), and not again within a minute of the
   * last reload, per window: a page that dies at once would loop.
   */
  let reloadedAt: number | null = null
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[forge] renderer gone: ${details.reason} (exit ${details.exitCode})`)
    // The reason and the exit code are in the log line above; the dialog says what is true and what to do (R2 item 5).
    const action = afterCrash(reloadedAt, Date.now(), details.reason)
    const words = crashWords(action)
    // The line above is only queued, and the dialog blocks main until it is closed: write it now, and the Notepad's last words.
    notepad.flush()
    flushLog()
    dialog.showErrorBox(words.title, words.body)
    // Nothing in a dead window can be saved or stopped: closing it must not ask "Save?" (which waits on the dead renderer and
    // never closes). The autosave holds the work, and the reloaded page (or the next launch) offers it, as the dialog says.
    menuState = EMPTY_MENU_STATE
    leaving.pageGone()
    if (action === 'reload' && !window.isDestroyed()) {
      // The fresh page hears of full screen only from the leave/enter events: leave it, so no one is left without its way out.
      if (window.isFullScreen()) window.setFullScreen(false)
      reloadedAt = Date.now()
      window.webContents.reload()
    }
  })

  mainWindow.on('unresponsive', () => {
    console.error('[forge] renderer is unresponsive — still working, or stuck')
    // A save it was asked for may never be answered: the close press after this asks again.
    leaving.pageGone()
  })
  mainWindow.on('responsive', () => {
    console.error('[forge] renderer responsive again')
  })

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    // A preload that throws leaves window.forge undefined, so every IPC call in
    // the UI fails at once and the app looks frozen rather than broken.
    console.error(`[forge] preload failed (${preloadPath}):`, error)
    // The line above is only queued, and the dialog blocks main until it is closed: write it now.
    flushLog()
    dialog.showErrorBox(PRELOAD_TITLE, PRELOAD_BODY)
  })

  // In dev, open the inspector: an exception in the renderer is otherwise
  // invisible from outside the window.
  if (devUrl !== null) {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  // Right-click in a text box: Cut, Copy, Paste, Select All (there was no menu at all).
  installTextContextMenu(mainWindow)

  // A page's request to open a link: guardEveryWindow's handler (https to the browser, and the one mail link; the window never opens).

  if (devUrl !== null) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  // A second copy hands over to the first and starts nothing of its own.
  if (!singleCopy) return
  // The list as it was left, local paths only, with no check of the disk before the window: that is below, once it shows.
  recentProjects = cleanRecent(getSettings().recentProjects)
  // The microphone for a voice-over, from the editor's page; every other web permission refused (the session exists once ready).
  guardPermissions(session.defaultSession, pages)
  keepSpellCheckerHome(session.defaultSession)
  registerMediaProtocol(pages)
  // The AI helper's install job with its real workers: the fetcher, the unpacker, pip and the check (docs/CLIPS.md §3a.3).
  registerIpc(() => mainWindow, { ...helperInstallOptions(), notepad, phone: phone ?? undefined })
  createWindow()
  mainWindow?.once('ready-to-show', () => void dropMissingRecent())

  const binaries = assertBinaries()
  if (!binaries.ok) {
    // Which binary and where are in the log, never the dialog: the path holds the user's folder.
    console.error(`[forge] ${binaries.message}`)
    // The line above is only queued, and the dialog blocks main until it is closed: write it now.
    flushLog()
    dialog.showErrorBox(BINARIES_TITLE, BINARIES_BODY)
  }

  /*
   * The AI helper's launch sweep (docs/CLIPS.md §3a.3): partial version
   * folders, an older pack beside a complete one, another pack's downloads —
   * in this build's root only, under the lock, nothing while another window
   * holds it. Not awaited: it never touches the pack the order picks (that one
   * is complete, and the sweep keeps a complete pack), so the helper can start
   * beside it.
   */
  void runLaunchSweep()

  nudge.start()
  powerMonitor.on('suspend', () => notepad.flush())
  powerMonitor.on('resume', () => nudge.check())
  phone?.start()
  powerMonitor.on('suspend', () => phone?.sleep())
  powerMonitor.on('resume', () => phone?.wake())

  // Deliberately not awaited: the editor must be fully usable whether or not
  // the AI sidecar ever comes up.
  startSidecar((status: SidecarStatus) => {
    mainWindow?.webContents.send('sidecar:status', status)
  })

  /*
   * The renderer tells us what it can do; the menu reflects it.
   *
   * Rebuilt rather than mutated: Electron's menu items are immutable once
   * built, and rebuilding a menu of this size is cheap next to anything else
   * that happens when a selection changes.
   */
  ipcMain.on('menu:state', (_e, next: unknown) => {
    menuState = readMenuState(next)
    applyMenu(mainWindow, menuState, [...recentProjects])
  })

  ipcMain.on('window:exitFullScreen', () => mainWindow?.setFullScreen(false))

  // A project the page has really saved or loaded; kept for the next launch.
  ipcMain.on('menu:recent', (_e, path: unknown) => {
    const next = addRecent(recentProjects, path)
    if (next === recentProjects) return
    recentProjects = next
    setSettings({ recentProjects: [...next] })
    applyMenu(mainWindow, menuState, [...recentProjects])
  })

  applyMenu(mainWindow, menuState, [...recentProjects])

  app.on('activate', () => {
    // The editor's own window: an export's hidden frame window is a window too.
    if (!mainWindow) createWindow()
  })
})

// Before the log's, which takes its line if it fails.
app.on('will-quit', () => notepad.flush())
// Whatever the log still holds, written before the process goes.
app.on('will-quit', () => flushLog())

/**
 * File > Open Recent without the projects that are gone, checked once the
 * window shows and without blocking (an unplugged drive can take long to
 * answer). An entry added meanwhile stays.
 */
async function dropMissingRecent(): Promise<void> {
  const missing = await missingRecent(recentProjects, (path) =>
    access(path).then(
      () => true,
      () => false
    )
  )
  if (missing.size === 0) return
  recentProjects = recentProjects.filter((path) => !missing.has(path))
  setSettings({ recentProjects: [...recentProjects] })
  applyMenu(mainWindow, menuState, [...recentProjects])
}

/*
 * A second launch of the installed app (the lock at the top): the window this
 * copy has comes to the front, restored if it was minimised, or one is made
 * if a Mac has none open. What the second launch was started with is never
 * read: no route opens a project from it, and it holds the person's folders.
 */
app.on('second-instance', () => {
  const window = mainWindow
  const action = secondLaunch(window ? { minimized: window.isMinimized() } : null)
  if (action === 'create') {
    if (app.isReady()) createWindow()
    return
  }
  if (!window) return
  if (action === 'restore') window.restore()
  window.show()
  window.focus()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  /*
   * Quitting is the same question as closing, asked from somewhere else.
   *
   * Without this, Cmd+Q walked straight past the close guard — the window's
   * `close` handler does not run for a quit that has already been accepted —
   * so the one gesture people use to leave an app was the one that lost their
   * work. leaving.ts routes it through the window's own guard (one dialog, one
   * answer), asks about an export still running, and quits once the answer
   * allows it, on a Mac too.
   */
  if (!leaving.onBeforeQuit()) {
    event.preventDefault()
    return
  }
  // Closing stdin lets Python finish in-flight work and exit cleanly. Not
  // awaited: the quit goes on, and the helper is killed if it lingers.
  void stopSidecar()
  // A link read's yt-dlp is a process group of its own; it would outlive us.
  abortLinkRuns()
  // The phone: what it was answering is begun again next time, and its lock is let go of for the copy that opens next.
  phone?.stop()
  // A reframe's scene pass is main's own ffmpeg: it would read on after we are gone.
  cancelAnalyses()
  // The AI helper's install: cancelled, and its lock released now, not when the job's clean-up would have run.
  quitHelperJobs()
  // The exports and downloads: stopped already when a question was answered; cancelled again here, as a belt.
  void stopRunningWork(0)
})
