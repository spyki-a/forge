import { app, Menu, shell, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { APP_NAME } from '@shared/appName'
import { ensureLogFile } from './log'

/**
 * The application menu.
 *
 * There was none — not a stub, not a default: no `Menu` anywhere in the main
 * process, so on Windows the app had no menu bar at all and on macOS it had
 * Electron's placeholder. Save and Open were bare hotkeys in the renderer, so
 * the only way to learn that either existed was to be told.
 *
 * A menu is the cheapest documentation an app has. Every item here already
 * worked; what was missing was any way to find it.
 *
 * **Everything routes through one channel.** Items send `menu:command` with a
 * name and the renderer dispatches to the store, rather than each item reaching
 * into the main process for a different piece of the editor. The renderer is
 * where the project lives; the menu is a remote control, and a remote control
 * with its own copy of the state is a remote control that disagrees with the
 * screen.
 */

export type MenuCommand =
  | 'new'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'export'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'selectAll'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomFit'
  | 'shortcuts'
  /** Help > Report a Problem…: the page's card (components/ReportProblem.tsx); nothing is sent until its Send. */
  | 'report'
  /** Help > Set Up…: the page's first-run setup card again (components/SetupScreen.tsx); nothing is fetched until a press on it. */
  | 'setup'
  /** Not a menu item: the close guard sends it to keep a take in progress. */
  | 'stopRecording'

/** What the renderer tells us, so items can enable and disable correctly. */
export interface MenuState {
  canUndo: boolean
  canRedo: boolean
  hasSelection: boolean
  dirty: boolean
  /** A voice-over is counting in, recording, or being saved. */
  recording: boolean
  /** The keyboard is in a text box (`shared/textEntry.ts`): Cut, Copy, Paste and Select All are the text's. */
  textFocus: boolean
  /**
   * The project's id, for the close question's Don't Save to delete its
   * autosave copy (src/main/leaving.ts). It reaches a file name only through
   * autosaveName; null when there is none, or when it is not a short string.
   */
  projectId: string | null
}

export const EMPTY_MENU_STATE: MenuState = {
  canUndo: false,
  canRedo: false,
  hasSelection: false,
  dirty: false,
  recording: false,
  textFocus: false,
  projectId: null
}

/** The longest project id kept from the page's report. */
export const MENU_PROJECT_ID_MAX = 128

/** The page's report as main keeps it: over the empty state, the project id only a string of at most 128 characters. */
export function readMenuState(next: unknown): MenuState {
  const raw = (typeof next === 'object' && next !== null ? next : {}) as Partial<Record<keyof MenuState, unknown>>
  const id = raw.projectId
  return {
    ...EMPTY_MENU_STATE,
    ...(raw as Partial<MenuState>),
    projectId: typeof id === 'string' && id.length > 0 && id.length <= MENU_PROJECT_ID_MAX ? id : null
  }
}

/**
 * The Edit menu's items.
 *
 * Cut, Copy, Paste, Delete and Select All have TWO meanings, and the keyboard's
 * owner decides which:
 *
 * - the timeline (`textFocus` false): the store's. Pressing Copy with a clip
 *   selected has to copy the CLIP, and only the store knows what is selected,
 *   so these are plain items that send a command.
 * - a text box (`textFocus` true): the text's, by Electron's ROLES, which act
 *   on the focused field and enable themselves from it.
 *
 * They used to be the first kind always, on the reasoning that "the store
 * decides which is meant". The store never did: it has no idea a text box
 * exists. So Cmd+V in the URL box asked the timeline to paste its clips, and
 * the link on the clipboard went nowhere; on macOS that was every paste,
 * because an editing key reaches a text box only through this menu. The same
 * for Cmd+A (it selected every clip while a link was half typed) and for the
 * forward Delete key (it deleted the selected clips from inside a text box).
 *
 * Undo and Redo too (Round 3, item 7): in a text box they are the text's, by
 * role, so Cmd+Z takes back the typing and leaves the timeline alone. They
 * used to stay the project's, for a number box in the Trimmer that kept the
 * keyboard after a drag; no number box is dragged any more, and the
 * timeline's own presses give a text box's focus up (shortcutKeys.ts
 * releaseFieldFocus), so after a clip drag Cmd+Z is the project's again.
 * Redo's role names CmdOrCtrl+Shift+Z itself: its own on Windows is Ctrl+Y.
 *
 * Duplicate keeps its click and loses its key in a text box (item 8's fault:
 * Cmd+D while typing duplicated the selected clips).
 *
 * Pure (no `Menu`), so a test can read it.
 */
export function editSubmenu(
  state: MenuState,
  send: (command: MenuCommand) => () => void
): MenuItemConstructorOptions[] {
  const text = state.textFocus
  return [
    text
      ? { role: 'undo' }
      : {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          enabled: state.canUndo,
          click: send('undo')
        },
    text
      ? { role: 'redo', accelerator: 'CmdOrCtrl+Shift+Z' }
      : {
          label: 'Redo',
          accelerator: 'CmdOrCtrl+Shift+Z',
          enabled: state.canRedo,
          click: send('redo')
        },
    { type: 'separator' },
    text
      ? { role: 'cut' }
      : {
          label: 'Cut',
          accelerator: 'CmdOrCtrl+X',
          enabled: state.hasSelection,
          click: send('cut')
        },
    text
      ? { role: 'copy' }
      : {
          label: 'Copy',
          accelerator: 'CmdOrCtrl+C',
          enabled: state.hasSelection,
          click: send('copy')
        },
    text ? { role: 'paste' } : { label: 'Paste', accelerator: 'CmdOrCtrl+V', click: send('paste') },
    text
      ? { label: 'Duplicate', enabled: state.hasSelection, click: send('duplicate') }
      : {
          label: 'Duplicate',
          accelerator: 'CmdOrCtrl+D',
          enabled: state.hasSelection,
          click: send('duplicate')
        },
    // No accelerator on the text's: the key itself already deletes in a text box.
    text
      ? { role: 'delete' }
      : {
          label: 'Delete',
          accelerator: 'Delete',
          enabled: state.hasSelection,
          click: send('delete')
        },
    { type: 'separator' },
    text ? { role: 'selectAll' } : { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: send('selectAll') }
  ]
}

/**
 * The View menu's items.
 *
 * Zoom to Fit's key is a bare Shift+Z, a capital Z. In a text box it has no
 * key (label and click kept), so a capital Z is a letter and the timeline's
 * zoom stays as it was (Round 3, item 8).
 *
 * Pure (no `Menu`), so a test can read it.
 */
export function viewSubmenu(
  state: MenuState,
  send: (command: MenuCommand) => () => void,
  developer = false
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: send('zoomIn') },
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: send('zoomOut') },
    state.textFocus
      ? { label: 'Zoom to Fit', click: send('zoomFit') }
      : { label: 'Zoom to Fit', accelerator: 'Shift+Z', click: send('zoomFit') },
    { type: 'separator' },
    { role: 'togglefullscreen' }
  ]
  // In development only (Round 8, item 13): this app's hardest bugs are in the renderer and the console is where they are
  // read, but an installed app's View menu is the person's, and the page's errors are in the log (Help > Show Logs).
  if (developer) items.push({ role: 'toggleDevTools' })
  return items
}

/** What a right-click told us about the spot (Electron's `context-menu` params, the part read here). */
export interface TextContextParams {
  isEditable: boolean
  selectionText: string
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean }
}

/**
 * The right-click menu for text: Cut, Copy, Paste and Select All in a text
 * box, Copy alone on selected text elsewhere, and null (no menu) anywhere
 * else. There was none at all: Electron shows no menu of its own, so a
 * right-click in the URL box did nothing and a link could not be pasted with
 * the mouse.
 *
 * The app's own right-click menus (a tile in the Upload tile, a clip on the
 * timeline) are drawn by the page and cancel the event, so this is never
 * asked about them.
 *
 * Pure, so a test can read it.
 */
export function textContextMenu(params: TextContextParams): MenuItemConstructorOptions[] | null {
  const flags = params.editFlags
  if (params.isEditable) {
    return [
      { role: 'cut', enabled: flags.canCut },
      { role: 'copy', enabled: flags.canCopy },
      { role: 'paste', enabled: flags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', enabled: flags.canSelectAll }
    ]
  }
  if (params.selectionText.trim().length > 0) return [{ role: 'copy', enabled: flags.canCopy }]
  return null
}

/** Show `textContextMenu` on a right-click in `window`. */
export function installTextContextMenu(window: BrowserWindow): void {
  window.webContents.on('context-menu', (_event, params) => {
    const items = textContextMenu(params)
    if (items) Menu.buildFromTemplate(items).popup({ window })
  })
}

/** Help > Show Logs: the log file, selected in the system's file manager. */
export function showLogs(): void {
  const file = ensureLogFile()
  if (file) shell.showItemInFolder(file)
}

export function buildMenu(
  window: BrowserWindow | null,
  state: MenuState,
  recents: string[] = []
): Menu {
  // A closed window's items do nothing: its webContents are gone, and touching them throws.
  const live = (): BrowserWindow | null => (window && !window.isDestroyed() ? window : null)
  const send = (command: MenuCommand) => (): void => {
    live()?.webContents.send('menu:command', command)
  }

  const isMac = process.platform === 'darwin'

  /*
   * Recent projects, from our own list rather than the OS's.
   *
   * macOS has a native recent-documents menu and Windows has a jump list;
   * neither is readable back as a list to build a submenu from, so the app
   * keeps its own. `app.addRecentDocument` is still called on save and open, so
   * the OS lists work too.
   */
  const recentItems: MenuItemConstructorOptions[] =
    recents.length === 0
      ? [{ label: 'Nothing yet', enabled: false }]
      : recents.slice(0, 10).map((path) => ({
          label: path.split(/[\\/]/).pop() ?? path,
          toolTip: path,
          click: () => live()?.webContents.send('menu:open', path)
        }))

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([
          {
            // The name the person reads (src/shared/appName.ts), not the
            // package's: in development app.getName() answers "forge".
            // Development only: the role items below (About, Hide, Quit)
            // still say app.name, "forge", and macOS titles this menu from
            // the bundle, not this label. Packaged, app.name is "3dit"
            // (electron-builder.yml extraMetadata), so all of it agrees.
            label: APP_NAME,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ] as MenuItemConstructorOptions[])
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Project…', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: 'Open Recent', submenu: recentItems },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
        { type: 'separator' },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { label: 'Edit', submenu: editSubmenu(state, send) },
    { label: 'View', submenu: viewSubmenu(state, send, !app.isPackaged) },
    {
      label: 'Help',
      submenu: [
        { label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: send('shortcuts') },
        // The first-run setup card again: what can be downloaded, each on its own press (src/shared/setup.ts).
        { label: 'Set Up…', click: send('setup') },
        // The log file in Finder or Explorer (docs/BETA.md R11): main's own, made first if there is none; not a channel the page can call.
        { label: 'Show Logs', click: showLogs },
        // The page's own card: the report shown whole, sent only on its Send (src/main/report.ts). The ONE report
        // item (the owner's answer of 2026-12-08); it opens no link, and main hands the system a link only in the
        // window guard.
        { label: 'Report a Problem…', click: send('report') }
      ]
    }
  ]

  return Menu.buildFromTemplate(template)
}

export function applyMenu(
  window: BrowserWindow | null,
  state: MenuState,
  recents: string[] = []
): void {
  Menu.setApplicationMenu(buildMenu(window, state, recents))
}
