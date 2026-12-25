import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { BUSY_QUESTION, SAVE_QUESTION } from '@shared/leaveWords'

vi.mock('electron', () => ({
  Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: () => undefined },
  shell: { showItemInFolder: () => undefined },
  app: { getName: () => 'forge' }
}))

/*
 * src/main/index.ts hands the close, the quit, a window made again and a
 * second launch to src/main/leaving.ts (tests/leaving.test.ts drives every
 * decision). index.ts runs Electron at import, so its wiring is read as text
 * here, every anchor counted before it is trusted.
 */

const root = resolve(__dirname, '..')
const index = readFileSync(join(root, 'src/main/index.ts'), 'utf8')

function count(text: string, needle: string): number {
  return text.split(needle).length - 1
}

/** The text of the first `{ … }` block after an anchor that must match once. */
function blockAfter(text: string, anchor: string): string {
  expect(count(text, anchor), `anchor "${anchor}"`).toBe(1)
  const from = text.indexOf(anchor)
  const open = text.indexOf('{', from)
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth === 0) return text.slice(from, i + 1)
  }
  throw new Error(`unbalanced block after "${anchor}"`)
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

describe('the questions have one set of words', () => {
  it('the save and busy questions are written once, in src/shared/leaveWords.ts', () => {
    for (const words of [SAVE_QUESTION.message, SAVE_QUESTION.detail, BUSY_QUESTION.message, BUSY_QUESTION.detail]) {
      const files = sources(join(root, 'src')).filter((file) => readFileSync(file, 'utf8').includes(words))
      expect(files.map((f) => f.slice(root.length + 1).split('\\').join('/')), words).toEqual(['src/shared/leaveWords.ts'])
    }
  })

  it("the close guard's questions read them", () => {
    const save = blockAfter(index, 'askSave: async () => {')
    for (const field of ['message', 'detail', 'defaultId', 'cancelId']) expect(save).toContain(`${field}: SAVE_QUESTION.${field}`)
    expect(save).toContain('buttons: [...SAVE_QUESTION.buttons]')
    expect(save).toContain('return leaveAnswer(response)')
    const busy = blockAfter(index, 'async function askBusy(): Promise<boolean> {')
    for (const field of ['message', 'detail', 'defaultId', 'cancelId']) expect(busy).toContain(`${field}: BUSY_QUESTION.${field}`)
    expect(busy).toContain('buttons: [...BUSY_QUESTION.buttons]')
    // What ipc.ts busyWork counts, each by its name: the person is asked about the one that runs.
    for (const work of ['export', 'download', 'split']) expect(BUSY_QUESTION.message).toContain(work)
    // Over the window, or alone when a Mac has none.
    expect(busy).toContain('window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)')
    expect(busy).toContain('return response === 0')
    expect(BUSY_QUESTION.buttons).toEqual(['Quit', 'Cancel'])
    expect(BUSY_QUESTION.buttons[BUSY_QUESTION.defaultId]).toBe('Cancel')
    expect(BUSY_QUESTION.cancelId).toBe(BUSY_QUESTION.defaultId)
  })
})

describe("main's wiring of leaving.ts", () => {
  it('a window made again starts fresh: the flags, the menu state, its autosaves', () => {
    const make = blockAfter(index, 'function createWindow(): void {')
    const before = make.slice(0, make.indexOf('new BrowserWindow('))
    expect(before).toContain('leaving.windowCreated()')
    expect(before).toMatch(/\bmenuState = EMPTY_MENU_STATE\b/)
    expect(before).toContain('allowAutosaves()')
  })

  it("the window's close and closed go to leaving.ts, and a closed window is let go of", () => {
    const close = blockAfter(index, "window.on('close', (event) =>")
    expect(close).toContain('if (!leaving.onClose()) event.preventDefault()')
    const closed = blockAfter(index, "window.on('closed', () =>")
    expect(closed).toContain('if (mainWindow === window) mainWindow = null')
    expect(closed).toMatch(/\bmenuState = EMPTY_MENU_STATE\b/)
    expect(closed).toContain('applyMenu(null, ')
    expect(closed).toContain('leaving.windowClosed()')
    expect(count(index, "window.webContents.on('destroyed', () => leaving.pageGone())")).toBe(1)
  })

  it('a page gone or not responding stops the wait for its save', () => {
    const at = index.indexOf("webContents.on('render-process-gone'")
    expect(count(index, "webContents.on('render-process-gone'")).toBe(1)
    const gone = index.slice(at, index.indexOf('\n  })', at))
    expect(gone).toContain('leaving.pageGone()')
    expect(gone).toMatch(/\bmenuState = EMPTY_MENU_STATE\b/)
    const unresponsive = blockAfter(index, "mainWindow.on('unresponsive', () =>")
    expect(unresponsive).toContain('leaving.pageGone()')
  })

  it("the wait for the page's save has no timer", () => {
    expect(count(index, 'requestSave: () => waitForSaveReply(ipcMain, ')).toBe(1)
    const leavingSource = readFileSync(join(root, 'src/main/leaving.ts'), 'utf8')
    expect(blockAfter(leavingSource, 'export function waitForSaveReply(')).not.toMatch(/setTimeout|setInterval/)
    expect(index).not.toMatch(/ipcMain\.once\('project:saved'/)
  })

  it('the quit goes through leaving.ts before its clean-up, and stops the exports and downloads', () => {
    const quit = blockAfter(index, "app.on('before-quit', (event) =>")
    const held = quit.indexOf('if (!leaving.onBeforeQuit()) {')
    expect(held).toBeGreaterThan(0)
    expect(quit.indexOf('stopRunningWork(')).toBeGreaterThan(held)
    const hands = blockAfter(index, 'const leaving = createLeaving({')
    for (const hand of ['stopWork: () => stopRunningWork()', 'busy: busyWork,', '\n  discardAutosave,\n', 'quit: () => app.quit()', 'platform: process.platform']) {
      expect(count(hands, hand), hand).toBe(1)
    }
  })

  it('the menu state is read through readMenuState', () => {
    const state = blockAfter(index, "ipcMain.on('menu:state', (_e, next: unknown) =>")
    expect(state).toContain('menuState = readMenuState(next)')
  })
})

describe('one copy of the installed app (item 10)', () => {
  it('takes the lock only when packaged, before the log, and a second copy starts nothing', () => {
    const locks = [...index.matchAll(/requestSingleInstanceLock\(\)/g)]
    expect(locks).toHaveLength(1)
    expect(count(index, 'const singleCopy = !app.isPackaged || app.requestSingleInstanceLock()\nif (!singleCopy) app.quit()')).toBe(1)
    expect(locks[0].index!).toBeLessThan(index.indexOf('initLog({'))
    expect(index).not.toMatch(/app\.exit\(/)
    // No start line in the first copy's log, and nothing of the ready handler.
    expect(count(index, "if (singleCopy) writeLog(\n  'info',\n  'app',\n  startMessage({")).toBe(1)
    expect(blockAfter(index, 'app.whenReady().then(() => {')).toMatch(/^app\.whenReady\(\)\.then\(\(\) => \{\s*\/\/[^\n]*\n\s*if \(!singleCopy\) return\n/)
  })

  it('a second launch brings the window forward or makes one, and never reads what it was started with', () => {
    const handlers = [...index.matchAll(/app\.on\('second-instance', \(([^)]*)\) =>/g)]
    expect(handlers).toHaveLength(1)
    expect(handlers[0][1]).toBe('')
    const second = blockAfter(index, "app.on('second-instance', () =>")
    expect(second).not.toMatch(/argv|commandLine|workingDirectory|writeLog|console\./)
    expect(second).toContain('secondLaunch(window ? { minimized: window.isMinimized() } : null)')
    expect(second).toMatch(/if \(action === 'create'\) \{\s*if \(app\.isReady\(\)\) createWindow\(\)/)
    expect(second).toContain("if (action === 'restore') window.restore()")
    expect(second).toContain('window.focus()')
  })

  it('the Dock makes a window when the editor has none, whatever hidden windows an export holds', () => {
    const handlers = [...index.matchAll(/app\.on\('activate'/g)]
    expect(handlers).toHaveLength(1)
    const activate = blockAfter(index, "app.on('activate', () =>")
    expect(activate).toContain('if (!mainWindow) createWindow()')
    expect(activate).not.toContain('getAllWindows')
  })
})

describe('readMenuState', () => {
  it('keeps a short project id, and nothing else as one', async () => {
    const { readMenuState, EMPTY_MENU_STATE, MENU_PROJECT_ID_MAX } = await import('../src/main/menu')
    expect(readMenuState({ dirty: true, projectId: 'p-1' })).toEqual({ ...EMPTY_MENU_STATE, dirty: true, projectId: 'p-1' })
    expect(readMenuState({ projectId: 'x'.repeat(MENU_PROJECT_ID_MAX) }).projectId).toBe('x'.repeat(128))
    for (const bad of ['x'.repeat(129), 'x'.repeat(10_000), '', 42, null, { id: 'p' }, ['p']]) {
      expect(readMenuState({ dirty: true, projectId: bad }).projectId, String(bad).slice(0, 20)).toBeNull()
    }
    expect(readMenuState(null)).toEqual(EMPTY_MENU_STATE)
    expect(readMenuState('dirty')).toEqual(EMPTY_MENU_STATE)
    expect(EMPTY_MENU_STATE.projectId).toBeNull()
  })

  it('the page reports its project id', () => {
    const app = readFileSync(join(root, 'src/renderer/src/App.tsx'), 'utf8')
    expect([...app.matchAll(/window\.forge\.reportMenuState\(\{/g)]).toHaveLength(1)
    const report = blockAfter(app, 'window.forge.reportMenuState({')
    expect(report).toContain('projectId: s.project.id ?? null')
  })
})
