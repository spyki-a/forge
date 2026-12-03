import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RELEASES_ADDRESS, RELEASE_PAGE_PREFIX, UPDATE_CHANNELS, UPDATE_NOT_CHECKED, type UpdateState } from '@shared/update'

/*
 * The update notice through main's real channels (src/main/ipc.ts
 * registerIpc), against an electron stand-in, with Node's fetch stood in (no
 * network) and settings.json in a temp userData. What it holds at the
 * channel: the page hands main a switch's on or off and nothing else; Later
 * keeps the version MAIN offered, whatever the page passes; only Check now
 * fetches, and only the fixed list; a failure reaches the page as the app's
 * own sentence. And the preload passes nothing of the page's but the switch.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  version: '0.1.0-beta.2',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => electron.version,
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

const scratch: string[] = []
const page = (tag: string): string => `${RELEASE_PAGE_PREFIX}tag/${tag}`
let fetched: string[] = []
let status = 200

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.version = '0.1.0-beta.2'
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-update-ipc-'))
  scratch.push(electron.userData)
  fetched = []
  status = 200
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(String(url))
    return new Response(JSON.stringify([{ draft: false, tag_name: 'v0.1.0-beta.3', html_url: page('v0.1.0-beta.3') }]), { status })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

const settingsFile = (): string => join(electron.userData, 'settings.json')
const saved = (): Record<string, unknown> => JSON.parse(readFileSync(settingsFile(), 'utf8')) as Record<string, unknown>

async function channels(): Promise<(channel: string, payload?: unknown) => Promise<unknown>> {
  const log = await import('../src/main/log')
  // The wrapper writes a channel's failure to the log: a temp folder.
  log.initLog({ dir: join(electron.userData, 'logs'), home: '/Users/nobody', secrets: () => [] })
  const { registerIpc } = await import('../src/main/ipc')
  log.logIpcFailures((await import('electron')).ipcMain as never)
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  return async (channel, payload) => {
    const handle = electron.handlers.get(channel)
    if (!handle) throw new Error(`no handler for ${channel}`)
    return handle({}, payload)
  }
}

describe("the update notice's channels", () => {
  it('the row reads the app’s version and the switch, on by default, and fetches nothing', async () => {
    const call = await channels()
    expect((await call(UPDATE_CHANNELS.state, { version: '9.9.9' })) as UpdateState).toEqual({ version: '0.1.0-beta.2', notice: true })
    expect(fetched).toEqual([])
  })

  it('the switch takes on or off and nothing else, and is kept in main’s settings', async () => {
    const call = await channels()
    for (const bad of ['false', 0, null, undefined, { on: false }]) {
      await expect(call(UPDATE_CHANNELS.notice, bad), String(bad)).rejects.toThrow()
    }
    expect(existsSync(settingsFile()) ? saved().updates : undefined).toBeUndefined()
    expect(await call(UPDATE_CHANNELS.notice, false)).toBe(false)
    expect(saved().updates).toEqual({ notice: false, later: '' })
    expect(((await call(UPDATE_CHANNELS.state)) as UpdateState).notice).toBe(false)
    expect(fetched).toEqual([])
  })

  it('Check now fetches the fixed list only', async () => {
    const call = await channels()
    expect(await call(UPDATE_CHANNELS.check, { address: 'https://elsewhere.example/' })).toEqual({
      kind: 'newer',
      version: '0.1.0-beta.3',
      page: page('v0.1.0-beta.3')
    })
    expect(fetched).toEqual([RELEASES_ADDRESS])
  })

  it('a failed check reaches the page as the app’s own sentence', async () => {
    status = 404
    const call = await channels()
    await expect(call(UPDATE_CHANNELS.check)).rejects.toThrow(UPDATE_NOT_CHECKED)
  })

  it('Later keeps the version main offered, never one the page names', async () => {
    const call = await channels()
    // Nothing offered yet: nothing put off, whatever the page says.
    await call(UPDATE_CHANNELS.later, '99.0.0')
    expect(existsSync(settingsFile()) ? (saved().updates as { later: string } | undefined)?.later ?? '' : '').toBe('')
    // Check now's result is no offer: the row has no Later.
    await call(UPDATE_CHANNELS.check)
    await call(UPDATE_CHANNELS.later, '99.0.0')
    expect(existsSync(settingsFile()) ? (saved().updates as { later: string } | undefined)?.later ?? '' : '').toBe('')
    // The bar's offer, made by the launch check: Later puts off that version.
    const update = await import('../src/main/update')
    const { updateDeps } = await import('../src/main/ipc')
    await update.launchCheck({ ...updateDeps(), packaged: true, notice: () => true, later: () => '', show: () => undefined, log: () => undefined })
    await call(UPDATE_CHANNELS.later, '99.0.0')
    expect(saved().updates).toEqual({ notice: true, later: '0.1.0-beta.3' })
    expect(fetched).toEqual([RELEASES_ADDRESS, RELEASES_ADDRESS])
  })

  it('the window’s own settings channel cannot write the notice’s settings', async () => {
    const call = await channels()
    await expect(call('settings:set', { key: 'updates', value: { notice: false, later: '99.0.0' } })).rejects.toThrow()
  })

  it('a settings file written before the notice existed reads as on, with nothing put off', async () => {
    writeFileSync(settingsFile(), JSON.stringify({ concurrency: 2 }))
    const { getSettings } = await import('../src/main/store')
    expect(getSettings().updates).toEqual({ notice: true, later: '' })
    const call = await channels()
    expect((await call(UPDATE_CHANNELS.state)) as UpdateState).toEqual({ version: '0.1.0-beta.2', notice: true })
  })

  it('a settings file’s notice settings are read as a stranger’s: a Later that is not a version is nothing', async () => {
    writeFileSync(settingsFile(), JSON.stringify({ updates: { notice: 'no', later: '<b>99</b>' } }))
    const { getSettings } = await import('../src/main/store')
    expect(getSettings().updates).toEqual({ notice: true, later: '' })
    writeFileSync(settingsFile(), JSON.stringify({ updates: { notice: false, later: '0.1.0-beta.3' } }))
    vi.resetModules()
    const again = await import('../src/main/store')
    expect(again.getSettings().updates).toEqual({ notice: false, later: '0.1.0-beta.3' })
  })
})

describe('the preload and main’s start', () => {
  const read = (...parts: string[]): string => readFileSync(join(__dirname, '..', ...parts), 'utf8')

  it('the preload hands main the switch and nothing else of the page’s', () => {
    const preload = read('src', 'preload', 'index.ts')
    const invokes = [...preload.matchAll(/ipcRenderer\.invoke\(UPDATE_CHANNELS\.(\w+)([^)]*)\)/g)].map((m) => `${m[1]}${m[2]}`)
    expect(invokes.sort()).toEqual(['check', 'later', 'notice, on', 'state'])
    expect([...preload.matchAll(/setUpdateNotice: \(on: boolean\)/g)]).toHaveLength(1)
  })

  it('main sets the launch check when the window is ready, packaged only, with the switch and the log', () => {
    const index = read('src', 'main', 'index.ts')
    const ready = index.indexOf("mainWindow.on('ready-to-show'")
    expect([...index.matchAll(/mainWindow\.on\('ready-to-show'/g)]).toHaveLength(1)
    expect([...index.matchAll(/scheduleLaunchCheck\(/g)]).toHaveLength(1)
    const at = index.indexOf('scheduleLaunchCheck(')
    expect(at).toBeGreaterThan(ready)
    const call = index.slice(at, index.indexOf('})', at))
    expect(call).toContain('packaged: app.isPackaged')
    expect(call).toContain('notice: () => updateSettings().notice')
    expect(call).toContain('later: () => updateSettings().later')
    expect(call).toContain("writeLog('warn', 'app', message)")
    expect(call).toContain('webContents.send(UPDATE_CHANNELS.available, found)')
  })
})
