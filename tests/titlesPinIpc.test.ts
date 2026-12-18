import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/*
 * Round 5 item 8 at main's channel: 'titles:render' (src/main/ipc.ts) takes
 * one more field, `pin`, and hands renderTitle a pin only when the page sent
 * exactly true (docs/SECURITY.md §13: no new channel; a field the page sends
 * is read for what it must be). renderTitle itself is stood in, recording
 * what it was asked; the electron stand-in is updateIpc.test.ts's.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  asked: [] as Record<string, unknown>[]
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0-beta.2',
    addRecentDocument: () => undefined
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler),
    on: () => undefined,
    removeHandler: () => undefined
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  clipboard: { writeText: async () => undefined }
}))

vi.mock('../src/main/titles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/titles')>()
  return {
    ...real,
    renderTitle: async (options: Record<string, unknown>) => {
      electron.asked.push(options)
      return '/drawn/title.png'
    }
  }
})

const scratch: string[] = []

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.asked = []
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-title-ipc-'))
  scratch.push(electron.userData)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function channel(): Promise<(payload: unknown) => Promise<unknown>> {
  const log = await import('../src/main/log')
  log.initLog({ dir: join(electron.userData, 'logs'), home: '/Users/nobody', secrets: () => [] })
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const handle = electron.handlers.get('titles:render')
  if (!handle) throw new Error('no titles:render')
  return async (payload) => handle({}, payload)
}

describe("'titles:render' and a title's pin", () => {
  it('passes pin true only when the page sent exactly true', async () => {
    const call = await channel()
    const base = { template: 'titles/t.svg', texts: ['A'], clipId: 'clip-1', width: 1080, height: 1920 }
    await call({ ...base, pin: true })
    for (const other of [false, 'true', 1, {}, null]) await call({ ...base, pin: other })
    await call(base)
    expect(electron.asked.map((o) => o.pin)).toEqual([true, false, false, false, false, false, false])
    expect(electron.asked[0]).toEqual({ ...base, pin: true })
  })
})
