import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { APP_FILES } from '../src/shared/appFiles'
import { PAD_CHANNELS, padFrom } from '../src/shared/notepad'

/*
 * What a person writes in the Notepad stays in its own file: never in the
 * project, the settings, the log, the report or anything an AI is sent. And the
 * places in src/main/index.ts that write its last words, read as text: Electron
 * runs at that file's import.
 */

const electron = vi.hoisted(() => ({ userData: '', handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(), exposed: {} as Record<string, (...args: unknown[]) => unknown>, invoked: [] as unknown[][] }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => electron.userData, getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)), getVersion: () => '0.1.0', addRecentDocument: () => undefined },
  ipcMain: { handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler), on: () => undefined, removeHandler: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  clipboard: { writeText: async () => undefined },
  contextBridge: { exposeInMainWorld: (_name: string, api: typeof electron.exposed) => void (electron.exposed = api) },
  ipcRenderer: { invoke: (...args: unknown[]) => (electron.invoked.push(args), Promise.resolve(undefined)), on: () => undefined, send: () => undefined, removeListener: () => undefined },
  webUtils: { getPathForFile: () => '' }
}))

const root = resolve(__dirname, '..')
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
  })
const posix = (path: string): string => relative(root, path).split(sep).join('/')
/** Comments out: this file's name in one reads nothing. */
const code = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*/gm, '')
const scratch = mkdtempSync(join(tmpdir(), 'notepad-privacy-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe('who may read it', () => {
  /** The file an import names, or null for a package. */
  const target = (from: string, specifier: string): string | null =>
    specifier.startsWith('@shared/') ? `src/shared/${specifier.slice(8)}` : specifier.startsWith('.') ? posix(resolve(dirname(from), specifier)) : null
  const readers = (module: string): string[] =>
    files(join(root, 'src'))
      .filter((path) => [...code(path).matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)].some((m) => target(path, m[1]) === module))
      .map(posix)
      .sort()

  it('its shape, its file and its store are read by these files and no other: not the Director, the report or the log', () => {
    expect(readers('src/shared/notepad')).toEqual([
      'src/main/ipc.ts',
      'src/main/notepad.ts',
      'src/main/reminderNudge.ts',
      'src/preload/index.ts',
      'src/renderer/src/components/Notepad.tsx',
      'src/renderer/src/components/ReminderCard.tsx',
      'src/renderer/src/harness/bridge.ts',
      'src/renderer/src/harness/census.ts',
      'src/renderer/src/notepad.ts'
    ])
    expect(readers('src/main/notepad')).toEqual(['src/main/index.ts', 'src/main/ipc.ts'])
    expect(readers('src/renderer/src/notepad')).toEqual(['src/renderer/src/components/Notepad.tsx', 'src/renderer/src/components/ReminderCard.tsx', 'src/renderer/src/harness/census.ts', 'src/renderer/src/harness/main.tsx'])
  })

  it('its file’s name and its calls are written nowhere else', () => {
    const naming = (words: RegExp): string[] => files(join(root, 'src')).filter((path) => words.test(code(path))).map(posix).sort()
    // And in the list of what 3dit keeps, as a thing that is neither counted nor cleared: nothing opens a file by it.
    expect(naming(/notepad\.(?:json|previous|damaged)/)).toEqual(['src/main/notepad.ts', 'src/shared/appFiles.ts'])
    expect(Object.entries(APP_FILES).filter(([name]) => /notepad/i.test(name))).toEqual([['notepad.json', null], ['notepad.previous.json', null]])
    const calls = naming(/\b(?:readPad|putPad)\b/).filter((file) => !file.includes('/harness/'))
    expect(calls).toEqual(['src/preload/index.ts', 'src/renderer/src/fallbackBridge.ts', 'src/renderer/src/notepad.ts'])
  })

  it('nothing in it writes a line in the page’s console, which the log keeps', () => {
    for (const file of ['src/shared/notepad.ts', 'src/main/notepad.ts', 'src/main/reminderNudge.ts', 'src/renderer/src/notepad.ts', 'src/renderer/src/components/Notepad.tsx', 'src/renderer/src/components/ReminderCard.tsx']) {
      expect(code(join(root, file)), file).not.toMatch(/console\./)
    }
  })

  it('src/shared/notepad.ts and month.ts import nothing', () => {
    for (const file of ['src/shared/notepad.ts', 'src/shared/month.ts']) expect(code(join(root, file)), file).not.toMatch(/^\s*(?:import|export\s[^\n]*\sfrom)\b/m)
  })
})

describe('the channels', () => {
  const SECRET = 'the safe is 4471'

  it('the page hands over a change, gets the pad and a code, and a bad one is one fixed line in the log', async () => {
    electron.userData = scratch
    writeFileSync(join(scratch, 'notepad.json'), `{"notepad":1,"notes":[{"id":"a","text":"${SECRET}"`)
    const log = await import('../src/main/log')
    log.initLog({ dir: join(scratch, 'logs'), home: '/Users/nobody', secrets: () => [] })
    const { registerIpc } = await import('../src/main/ipc')
    const { createNotepad } = await import('../src/main/notepad')
    log.logIpcFailures((await import('electron')).ipcMain as never)
    const notepad = createNotepad({ dir: scratch, log: (line) => log.writeLog('warn', 'app', line) })
    registerIpc(() => null, { notepad })
    const call = async (channel: string, payload?: unknown): Promise<unknown> => electron.handlers.get(channel)!({}, payload)

    expect(await call(PAD_CHANNELS.read)).toMatchObject({ pad: { notes: [] }, problem: 'recovered' })
    const landed = call(PAD_CHANNELS.put, { list: 'notes', item: { id: 'a', text: SECRET, changedAt: 1 } })
    notepad.flush()
    expect(await landed).toBeNull()
    for (const bad of [SECRET, { list: SECRET }, { list: 'notes', item: { id: SECRET, text: SECRET, changedAt: 1 } }]) await expect(call(PAD_CHANNELS.put, bad)).rejects.toThrow('That is not a change to the Notepad')
    log.flushLog()
    const lines = readdirSync(join(scratch, 'logs')).map((name) => readFileSync(join(scratch, 'logs', name), 'utf8')).join('\n')
    expect(lines).toContain('That is not a change to the Notepad')
    expect(lines).toContain('damaged')
    expect(lines).not.toContain('4471')
    expect(lines).not.toContain('notepad.json')
    // Its own file, and no other in the app's folder.
    const holding = files(scratch).concat(readdirSync(scratch).filter((n) => n.endsWith('.json')).map((n) => join(scratch, n)))
    expect(holding.filter((path) => readFileSync(path, 'utf8').includes('4471')).map((path) => path.slice(scratch.length + 1).replace(/\d{14}/, '')).sort()).toEqual(['notepad.damaged-.json', 'notepad.json'])
  })

  it('with no Notepad behind them the page is told it could not be opened', async () => {
    electron.handlers.clear()
    const { registerIpc } = await import('../src/main/ipc')
    registerIpc(() => null)
    expect(await electron.handlers.get(PAD_CHANNELS.read)!({})).toEqual({ pad: { notes: [], reminders: [], drafts: [] }, problem: 'unread', firstDay: 1 })
    expect(await electron.handlers.get(PAD_CHANNELS.put)!({}, { list: 'notes', gone: 'a' })).toBe('unread')
  })

  it('the preload passes the change and nothing else', async () => {
    await import('../src/preload/index')
    const change = { list: 'notes', gone: 'a' }
    await electron.exposed.readPad()
    await electron.exposed.putPad(change)
    expect(electron.invoked).toEqual([[PAD_CHANNELS.read], [PAD_CHANNELS.put, change]])
  })

  it('what JSON.parse says of a file, which quotes it, goes nowhere', () => {
    expect(padFrom(`{"notes": ${SECRET}`, () => 'x', 0)).toBeNull()
  })
})

/** What the two are given: their own rules are notepadFile.test.ts's and reminderDue.test.ts's, and hold for whatever is handed to them. */
describe('the two that src/main/index.ts makes', () => {
  const index = code(join(root, 'src/main/index.ts'))
  /** The call's one object, a line for each thing in it. */
  const given = (call: string): string[] => {
    const parts = index.split(`${call}({\n`)
    expect(parts, call).toHaveLength(2)
    return parts[1].split('\n})')[0].split('\n').map((line) => line.trim().replace(/,$/, ''))
  }

  it('the Notepad: its file in the app’s own folder, and the week as the computer’s region has it, not the app’s language', () => {
    expect(given('const notepad = createNotepad')).toEqual(["dir: app.getPath('userData')", 'firstDay: () => firstWeekday(app.getSystemLocale())', "log: (line) => writeLog('warn', 'app', line)"])
  })

  it('the bounce: the wall’s clock, which system it is, the editor’s window, whether 3dit is in front, and a window opened where there is none', () => {
    const lines = given('const nudge = createReminderNudge')
    for (const line of ['reminders: () => notepad.reminders()', 'minute: wallMinute', "mac: process.platform === 'darwin'", 'window: () => mainWindow', 'isActive: () => app.isActive()', 'openWindow: () => createWindow()']) {
      expect(lines, line).toContain(line)
    }
  })
})

describe('the last words (src/main/index.ts)', () => {
  const index = readFileSync(join(root, 'src/main/index.ts'), 'utf8')
  const FLUSH = 'notepad.flush()'

  it('are written where the app may be about to go: the window, the page, sleep, Windows shutting down, the quit', () => {
    expect(index.split(FLUSH)).toHaveLength(6)
    const once = (text: string): number => {
      expect(index.split(text), text).toHaveLength(2)
      return index.indexOf(text)
    }
    once(`window.on('closed', () => {\n    ${FLUSH}`)
    once(`window.on('session-end', () => ${FLUSH})`)
    once(`powerMonitor.on('suspend', () => ${FLUSH})`)
    // Before the log's, or the line of a failure would be written by nobody.
    expect(once(`app.on('will-quit', () => ${FLUSH})`)).toBeLessThan(once("app.on('will-quit', () => flushLog())"))
    // Before the dialog, which stops main until it is answered.
    const crash = index.slice(once("mainWindow.webContents.on('render-process-gone'"))
    expect(crash.indexOf(FLUSH)).toBeGreaterThan(0)
    expect(crash.indexOf(FLUSH)).toBeLessThan(crash.indexOf('dialog.showErrorBox('))
  })

  it('the clock is looked at from the start, and the moment the computer wakes', () => {
    const ready = index.slice(index.indexOf('app.whenReady().then('))
    for (const text of ['nudge.start()', "powerMonitor.on('resume', () => nudge.check())"]) expect(ready.split(text), text).toHaveLength(2)
    expect(index).toContain("bounce: () => void app.dock?.bounce('critical')")
  })

  it('only the first copy of the app has the Notepad: nothing reads it before that is known', () => {
    const first = index.indexOf('if (!singleCopy) return')
    expect(first).toBeGreaterThan(0)
    for (const m of index.matchAll(/notepad\.read\(|nudge\.(?:start|check)\(/g)) expect(m.index).toBeGreaterThan(first)
  })
})
