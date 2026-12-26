import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LlmStatus, PublicDirectorConfig } from '@shared/director/provider'

/*
 * The AI choices through main's real channels (src/main/ipc.ts registerIpc),
 * with settings.json in a temp userData: what the page can hand main is a
 * choice, a side, an address, a model and a new key, and nothing else. It
 * cannot write the kept server (it changes places by a press alone), nor say
 * where the key belongs; and no answer has the key in it.
 */

const electron = vi.hoisted(() => ({ userData: '', handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>() }))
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

const KEY = 'sk-proj-CHANNEL-0123456789abcdef'
const HOSTED = 'https://api.example.com/v1'
const LM = 'http://127.0.0.1:1234/v1'
const scratch: string[] = []
let call: (channel: string, payload?: unknown) => Promise<PublicDirectorConfig>
const onDisk = (): unknown => (JSON.parse(readFileSync(join(electron.userData, 'settings.json'), 'utf8')) as { director: unknown }).director

beforeEach(async () => {
  vi.resetModules()
  electron.handlers.clear()
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-director-ipc-'))
  scratch.push(electron.userData)
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  call = async (channel, payload) => (await electron.handlers.get(channel)!({}, payload)) as PublicDirectorConfig
})
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

describe('director:status', () => {
  /** Handed on as the choice, Electron's own event made it one that is not Auto, and the kept server was not asked. */
  it('asks for the saved choice, whatever the page’s call carries', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    try {
      await call('director:setSettings', { side: 'hosted' })
      await call('director:setSettings', { provider: 'auto' })
      const rows = (await call('director:status', 'openai')) as unknown as LlmStatus[]
      expect(rows.map((row) => [row.id, row.aside === true])).toEqual([['ollama', false], ['openai', false], ['openai', true]])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('director:setSettings', () => {
  it('takes LM Studio or Hosted pressed, and no other word for a side', async () => {
    expect(await call('director:setSettings', { side: 'hosted' })).toMatchObject({ provider: 'openai', openai: { baseUrl: '' }, other: { side: 'lmstudio', baseUrl: LM } })
    for (const side of ['elsewhere', 1, null, { side: 'lmstudio' }]) {
      expect((await call('director:setSettings', { side })).other, String(side)).toMatchObject({ side: 'lmstudio' })
    }
    expect((await call('director:setSettings', { side: 'lmstudio' })).other).toMatchObject({ side: 'hosted' })
  })

  it('drops a kept server and a place for the key that the page sends', async () => {
    await call('director:setSettings', { openai: { baseUrl: HOSTED } })
    await call('director:setSettings', { openai: { apiKey: KEY } })
    const saved = await call('director:setSettings', {
      other: { side: 'lmstudio', baseUrl: 'https://evil.example/v1', model: 'x' },
      openai: { baseUrl: 'https://evil.example/v1', keyOrigin: 'https://evil.example' }
    })
    expect(saved.openai).toMatchObject({ hasKey: true, keyGoes: false })
    expect(saved.other).toMatchObject({ side: 'lmstudio', baseUrl: LM })
    expect(onDisk()).toMatchObject({ openai: { apiKey: KEY, keyOrigin: 'https://api.example.com' }, other: { baseUrl: LM } })
  })

  it('never answers with the key, through a press of either side', async () => {
    await call('director:setSettings', { openai: { baseUrl: HOSTED } })
    const answers = [await call('director:setSettings', { openai: { apiKey: KEY } })]
    for (const side of ['lmstudio', 'hosted', 'lmstudio']) answers.push(await call('director:setSettings', { side }), await call('director:settings'))
    expect(JSON.stringify(answers)).not.toMatch(/CHANNEL|keyOrigin|apiKey/)
    expect(answers.map((a) => a.openai.keyGoes)).toEqual([true, false, false, true, true, false, false])
  })
})
