import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SAVE_QUESTION, leaveAnswer } from '@shared/leaveWords'

/*
 * 'project:askSave' (the polish audit's round 1, item 3): the close question,
 * asked by main before the page replaces a project with changes. Through
 * main's real handler (registerIpc, as tests/projectOpenPaths.test.ts runs
 * it), with the message box recorded: the close question's own words from
 * src/shared/leaveWords.ts, its window as the parent, nothing taken from the
 * page, and the button pressed returned as 'save' | 'discard' | 'cancel'.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  boxes: [] as { parent: unknown; options: Record<string, unknown> }[],
  response: 0
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0',
    addRecentDocument: () => undefined
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => electron.handlers.set(channel, handler),
    on: () => undefined,
    removeHandler: () => undefined
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {
    showMessageBox: async (parent: unknown, options: Record<string, unknown>) => {
      electron.boxes.push({ parent, options })
      return { response: electron.response, checkboxChecked: false }
    }
  },
  shell: {},
  systemPreferences: {}
}))

const scratch: string[] = []
const WINDOW = { webContents: { send: () => undefined } }

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.boxes.length = 0
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-asksave-'))
  scratch.push(electron.userData)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function askSave(window: unknown = WINDOW): Promise<(...args: unknown[]) => Promise<unknown>> {
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => window as never)
  const handle = electron.handlers.get('project:askSave')
  if (!handle) throw new Error('no handler for project:askSave')
  return async (...args: unknown[]) => handle({}, ...args)
}

describe('project:askSave', () => {
  it('asks the close question, in its words, over the window', async () => {
    const ask = await askSave()
    electron.response = 0
    expect(await ask()).toBe('save')
    expect(electron.boxes).toHaveLength(1)
    const { parent, options } = electron.boxes[0]
    expect(parent).toBe(WINDOW)
    expect(options).toMatchObject({
      message: 'Save this project before closing?',
      detail: 'Your changes since the last save will be lost otherwise.',
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2
    })
  })

  it("answers by the button: Don't Save is 'discard', Cancel and the box's own close are 'cancel'", async () => {
    const ask = await askSave()
    electron.response = 1
    expect(await ask()).toBe('discard')
    electron.response = 2
    expect(await ask()).toBe('cancel')
  })

  it('takes nothing from the page: whatever is sent, the question and the answer are the same', async () => {
    const ask = await askSave()
    electron.response = 1
    expect(await ask({ message: 'Delete everything?', buttons: ['Yes'] }, '/etc/passwd')).toBe('discard')
    expect(electron.boxes[0].options.message).toBe(SAVE_QUESTION.message)
    expect(electron.boxes[0].options.buttons).toEqual([...SAVE_QUESTION.buttons])
  })

  it('with no window, asks nothing and stays (cancel)', async () => {
    const ask = await askSave(null)
    expect(await ask()).toBe('cancel')
    expect(electron.boxes).toHaveLength(0)
  })
})

describe('the answer, by the button pressed', () => {
  it('0 Save, 1 Don’t Save, 2 and anything else Cancel', () => {
    expect([0, 1, 2, 3, -1].map(leaveAnswer)).toEqual(['save', 'discard', 'cancel', 'cancel', 'cancel'])
    expect(SAVE_QUESTION.buttons[SAVE_QUESTION.cancelId]).toBe('Cancel')
    expect(SAVE_QUESTION.buttons[SAVE_QUESTION.defaultId]).toBe('Save')
  })

  it('the page reaches it through the preload with no argument', () => {
    const preload = readFileSync(resolve(__dirname, '../src/preload/index.ts'), 'utf8')
    const calls = [...preload.matchAll(/ipcRenderer\.invoke\('project:askSave'([^)]*)\)/g)]
    expect(calls).toHaveLength(1)
    expect(calls[0][1]).toBe('')
  })
})
