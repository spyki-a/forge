import { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } from 'electron'
import { BINARIES_BODY, BINARIES_TITLE, CRASH_BODY, CRASH_TITLE, PRELOAD_BODY, PRELOAD_TITLE } from './crashWords'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { LOG_FOLDER, startMessage } from '@shared/logText'
import { captureConsole, fatalMessage, flushLog, initLog, logIpcFailures, pageConsoleLine, writeLog } from './log'
import { savedKeys } from './store'
import { appPages, devRendererUrl } from '@shared/windowGuard'
import { guardEveryWindow, guardPermissions } from './windowGuard'
import { abortLinkRuns, cancelAnalyses, quitHelperJobs, registerIpc, updateDeps, updateSettings } from './ipc'
import { scheduleLaunchCheck } from './update'
import { UPDATE_CHANNELS } from '@shared/update'
import { applyMenu, EMPTY_MENU_STATE, installTextContextMenu, mustAskBeforeClosing, type MenuState } from './menu'
import { registerMediaProtocol } from './mediaProtocol'
import { assertBinaries } from './ffmpeg/paths'
import { runLaunchSweep, startSidecar, stopSidecar, type SidecarStatus } from './sidecar/service'
import { helperInstallOptions } from './sidecar/installDeps'
import { appUserModelId } from '@shared/appId'

let mainWindow: BrowserWindow | null = null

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
initLog({ dir: join(app.getPath('userData'), LOG_FOLDER), home: homedir(), secrets: savedKeys })
captureConsole(console)
logIpcFailures(ipcMain)
process.on('uncaughtExceptionMonitor', (err, origin) => {
  writeLog('error', 'app', fatalMessage(err, origin))
  flushLog()
})
process.on('warning', (warning) => {
  if (warning.name === 'UnhandledPromiseRejectionWarning') writeLog('error', 'app', fatalMessage(warning, 'unhandledRejection'))
})
writeLog(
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

/**
 * What the renderer last told us about itself.
 *
 * The menu's enabled states and the close guard both read it. Held here rather
 * than asked for on demand because a menu is rebuilt on every change and an IPC
 * round-trip per rebuild would make the menu bar lag behind the editor.
 */
let menuState: MenuState = EMPTY_MENU_STATE
let recentProjects: string[] = []
/** True once the close guard has had its answer, so it does not ask twice. */
let closing = false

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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // The cream page (ink-950 in styles.css), so the window never flashes dark before the first paint.
    backgroundColor: '#f6f2ea',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => {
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
   * Do not let the window take an hour of work with it.
   *
   * There was no `close` handler at all, so closing the window discarded
   * everything since the last manual save with no prompt of any kind. This
   * asks the renderer whether there is anything to lose, and only then asks
   * the person.
   *
   * `closing` guards the second pass: answering "Save" or "Don't save" ends in
   * `close()` being called again, and without the flag that would ask a second
   * time — forever.
   */
  mainWindow.on('close', (event) => {
    if (closing || !mustAskBeforeClosing(menuState)) return
    event.preventDefault()
    void (async () => {
      const window = mainWindow
      if (!window) return
      if (menuState.recording) {
        const { response } = await dialog.showMessageBox(window, {
          type: 'warning',
          buttons: ['Stop and Keep', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
          message: 'A voice-over is recording.',
          detail: 'Stop it to keep the take — it goes on the timeline where it began. Closing without stopping would lose it.'
        })
        if (response === 1) return
        // The take on the timeline makes the project dirty, so the question
        // below is asked about the edit WITH the take in it.
        if (!(await stopRecording(window))) return
      }
      if (!menuState.dirty) {
        closing = true
        window.close()
        return
      }
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: ['Save', "Don't Save", 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        message: 'Save this project before closing?',
        detail: 'Your changes since the last save will be lost otherwise.'
      })
      if (response === 2) return
      if (response === 0) {
        /*
         * Wait for the save to finish before closing.
         *
         * The renderer owns the project and the save is asynchronous, so
         * closing on the reply alone would race the write — and the one time
         * that race is lost is the one time it matters.
         */
        const saved = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => resolve(false), 20_000)
          ipcMain.once('project:saved', (_e, ok: boolean) => {
            clearTimeout(timer)
            resolve(ok)
          })
          window.webContents.send('menu:command', 'save')
        })
        // A refused dialog or a failed write is a reason to stay open, not a
        // reason to close and hope.
        if (!saved) return
      }
      closing = true
      window.close()
    })()
  })

  /*
   * Say something when the renderer dies or stops responding.
   *
   * Without these a crashed or wedged renderer is just a window that stopped
   * repainting: no error, no log, nothing to report — which is indistinguishable
   * from the app working slowly, and impossible to debug from a description.
   */
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[forge] renderer gone: ${details.reason} (exit ${details.exitCode})`)
    // The reason and the exit code are in the log line above; the dialog says what is true and what to do (R2 item 5).
    // The line above is only queued, and the dialog blocks main until it is closed: write it now.
    flushLog()
    dialog.showErrorBox(CRASH_TITLE, CRASH_BODY)
    // Nothing in a dead window can be saved or stopped: closing it must not ask "Save?" (which waits on the dead renderer and
    // never closes). The autosave holds the work, and the next launch offers it, as the dialog says.
    menuState = EMPTY_MENU_STATE
  })

  mainWindow.on('unresponsive', () => {
    console.error('[forge] renderer is unresponsive — still working, or stuck')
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

  // A page's request to open a link: guardEveryWindow's handler (https only, to the browser; the window never opens).

  if (devUrl !== null) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  // The microphone for a voice-over, from the editor's page; every other web permission refused (the session exists once ready).
  guardPermissions(session.defaultSession, pages)
  registerMediaProtocol(pages)
  // The AI helper's install job with its real workers: the fetcher, the unpacker, pip and the check (docs/CLIPS.md §3a.3).
  registerIpc(() => mainWindow, helperInstallOptions())
  createWindow()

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
  ipcMain.on('menu:state', (_e, next: MenuState) => {
    menuState = { ...EMPTY_MENU_STATE, ...next }
    applyMenu(mainWindow, menuState, recentProjects)
  })

  ipcMain.on('window:exitFullScreen', () => mainWindow?.setFullScreen(false))

  ipcMain.on('menu:recent', (_e, path: string) => {
    if (typeof path !== 'string' || path.length === 0) return
    recentProjects = [path, ...recentProjects.filter((p) => p !== path)].slice(0, 10)
    applyMenu(mainWindow, menuState, recentProjects)
  })

  applyMenu(mainWindow, menuState, recentProjects)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Whatever the log still holds, written before the process goes.
app.on('will-quit', () => flushLog())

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
   * work. Routed through the window's own guard so there is one dialog and one
   * answer.
   */
  if (!closing && mustAskBeforeClosing(menuState) && mainWindow) {
    event.preventDefault()
    mainWindow.close()
    return
  }
  // Closing stdin lets Python finish in-flight work and exit cleanly. Not
  // awaited: the quit goes on, and the helper is killed if it lingers.
  void stopSidecar()
  // A link read's yt-dlp is a process group of its own; it would outlive us.
  abortLinkRuns()
  // A reframe's scene pass is main's own ffmpeg: it would read on after we are gone.
  cancelAnalyses()
  // The AI helper's install: cancelled, and its lock released now, not when the job's clean-up would have run.
  quitHelperJobs()
})
