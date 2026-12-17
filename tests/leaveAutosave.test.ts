import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { autosaveName } from '@shared/project/recovery'
import { emptyProject } from '@shared/timeline'

/*
 * The close question's Don't Save (the polish audit's round 1, item 7), main's
 * half, through main's real handlers (registerIpc, as tests/askSave.test.ts
 * runs it): the project's autosave copy is deleted, so the next launch does
 * not offer back what the person said not to keep, and an autosave of it
 * still on its way from the closing page is not written back, until a window
 * is made again.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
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
  dialog: {},
  shell: {},
  systemPreferences: {}
}))

const scratch: string[] = []

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-leave-autosave-'))
  scratch.push(electron.userData)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function main(): Promise<{
  ipc: typeof import('../src/main/ipc')
  autosave: (id: string) => Promise<unknown>
  copy: (id: string) => string
}> {
  const ipc = await import('../src/main/ipc')
  ipc.registerIpc(() => null)
  const handle = electron.handlers.get('project:autosave')
  if (!handle) throw new Error('no handler for project:autosave')
  return {
    ipc,
    autosave: async (id) => handle({}, { project: { ...emptyProject('Bride'), id }, path: null, decisions: [] }),
    copy: (id) => join(electron.userData, 'autosave', autosaveName(id))
  }
}

describe("Don't Save on the close question", () => {
  it("deletes that project's autosave copy, and only that one", async () => {
    const { ipc, autosave, copy } = await main()
    await autosave('p1')
    await autosave('p2')
    expect(existsSync(copy('p1'))).toBe(true)
    await ipc.discardAutosave('p1')
    expect(existsSync(copy('p1'))).toBe(false)
    expect(existsSync(copy('p2'))).toBe(true)
  })

  it('refuses a later autosave of it until a window is made again, and writes others', async () => {
    const { ipc, autosave, copy } = await main()
    await ipc.discardAutosave('p1')
    expect(await autosave('p1')).toBeNull()
    expect(existsSync(copy('p1'))).toBe(false)
    // Refused before anything is written: not even the autosave folder is made.
    expect(existsSync(join(electron.userData, 'autosave'))).toBe(false)
    expect(await autosave('p2')).toBe(copy('p2'))
    ipc.allowAutosaves()
    expect(await autosave('p1')).toBe(copy('p1'))
    expect(existsSync(copy('p1'))).toBe(true)
  })

  it('an autosave already being written when Don\'t Save came is deleted again', async () => {
    const { ipc, autosave, copy } = await main()
    const inFlight = autosave('p1')
    await ipc.discardAutosave('p1')
    expect(await inFlight).toBeNull()
    expect(existsSync(copy('p1'))).toBe(false)
  })

  it('reaches the file name only through autosaveName: a path as an id deletes nothing outside the folder', async () => {
    const { ipc } = await main()
    const outside = join(electron.userData, 'keep.forge.json')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(outside, '{}')
    await ipc.discardAutosave('../keep')
    expect(existsSync(outside)).toBe(true)
  })
})
