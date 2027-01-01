import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTACT_COPY } from '@shared/contact'
import { REPORT_ADDRESS, REPORT_CHANNELS, type ReportBody, type ReportPreview } from '@shared/report'

/*
 * Help > Report a Problem through main's real channels (src/main/ipc.ts
 * registerIpc), against an electron stand-in as tests/lookIpc.test.ts runs
 * main, with Node's fetch stood in (no network) and the log on a temp folder
 * with a made-up saved key. What it holds at the channel: opening the card
 * fetches nothing; Send fetches once, the fixed address; the log lines are
 * the ones main read back clean, whatever the page hands over; Copy goes
 * through main's clipboard. And the preload hands main only those three
 * calls, the preview with nothing of the page's at all.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  clipboard: [] as string[]
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '1.0.0',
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
  clipboard: {
    writeText: async (text: string) => {
      electron.clipboard.push(text)
    }
  }
}))

const scratch: string[] = []
const KEY = 'made-up-saved-key-zz91'
const HOME = '/Users/jana'
let fetched: { url: string; init: RequestInit }[] = []

beforeEach(async () => {
  vi.resetModules()
  electron.handlers.clear()
  electron.clipboard.length = 0
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-report-ipc-'))
  scratch.push(electron.userData)
  fetched = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    fetched.push({ url: String(url), init })
    return new Response('{"ok":true}', { status: 200 })
  })
  // The log main reads: a temp folder, a made-up saved key, a made-up home; a raw line written straight to the file.
  const logs = join(electron.userData, 'logs')
  mkdirSync(logs, { recursive: true })
  appendFileSync(join(logs, 'main.log'), `2026-12-03T10:00:00.000Z error app the key ${KEY} under ${HOME}/Movies/clip.mov\n`)
  const log = await import('../src/main/log')
  log.initLog({ dir: logs, home: HOME, secrets: () => [KEY] })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function channels(): Promise<(channel: string, payload?: unknown) => Promise<unknown>> {
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  return async (channel, payload) => {
    const handle = electron.handlers.get(channel)
    if (!handle) throw new Error(`no handler for ${channel}`)
    return handle({}, payload)
  }
}

describe("the report's channels", () => {
  it('opening the card fetches nothing, and shows the log read back clean', async () => {
    const call = await channels()
    const preview = (await call(REPORT_CHANNELS.preview, { lines: ['made up by a page'] })) as ReportPreview
    expect(fetched).toHaveLength(0)
    expect(preview.version).toBe('1.0.0')
    expect(preview.lines.length).toBeGreaterThanOrEqual(1)
    const shown = preview.lines.join('\n')
    // The line is shown (read back clean); since 2026-12-08 its file's name and folders are out of it too.
    expect(shown).toContain('the key [key] under [file].mov')
    expect(shown).not.toContain('clip')
    expect(shown).not.toContain(KEY)
    expect(shown).not.toMatch(/\/Users\/jana/)
    expect(shown).not.toContain('made up by a page')
  })

  it('Send fetches once, at the fixed address, with main’s lines and not the page’s', async () => {
    const call = await channels()
    const preview = (await call(REPORT_CHANNELS.preview)) as ReportPreview
    await call(REPORT_CHANNELS.send, { message: 'It froze.', email: '', includeLog: true, log: ['made up by a page'], address: 'https://elsewhere.example/' })
    expect(fetched.map((f) => f.url)).toEqual([REPORT_ADDRESS])
    const body = JSON.parse(String(fetched[0].init.body)) as ReportBody
    expect(body.log).toEqual(preview.lines)
    expect(String(fetched[0].init.body)).not.toMatch(/made up|elsewhere/)
    expect(String(fetched[0].init.body)).not.toContain(KEY)
    expect(fetched[0].init.redirect).toBe('error')
  })

  it('Copy goes through main’s clipboard and fetches nothing', async () => {
    const call = await channels()
    await call(REPORT_CHANNELS.preview)
    await call(REPORT_CHANNELS.copy, { message: 'It froze.', email: '', includeLog: true })
    expect(fetched).toHaveLength(0)
    expect(electron.clipboard).toHaveLength(1)
    expect(electron.clipboard[0]).toMatch(/^What happened\?\nIt froze\./)
    expect(electron.clipboard[0]).not.toContain(KEY)
  })
})

describe("the contact card's Copy", () => {
  it('puts the one address on the clipboard, whatever a page hands over, and fetches nothing', async () => {
    const call = await channels()
    await call(CONTACT_COPY, 'made up by a page')
    expect(electron.clipboard).toEqual(['hello@3dit.meme'])
    expect(fetched).toHaveLength(0)
  })
})

describe('the preload', () => {
  it('hands main the preview with nothing of the page’s, and Send and Copy with the page’s one object', () => {
    const preload = readFileSync(join(__dirname, '..', 'src', 'preload', 'index.ts'), 'utf8')
    expect([...preload.matchAll(/reportPreview: \(\): Promise<ReportPreview> => ipcRenderer\.invoke\(REPORT_CHANNELS\.preview\),/g)]).toHaveLength(1)
    expect([...preload.matchAll(/ipcRenderer\.invoke\(REPORT_CHANNELS\.send, input\)/g)]).toHaveLength(1)
    expect([...preload.matchAll(/ipcRenderer\.invoke\(REPORT_CHANNELS\.copy, input\)/g)]).toHaveLength(1)
    // No other mention of the report's channels: no address or log text can be passed another way.
    expect([...preload.matchAll(/REPORT_CHANNELS\./g)]).toHaveLength(3)
    expect([...preload.matchAll(/copyContact: \(\): Promise<void> => ipcRenderer\.invoke\(CONTACT_COPY\),/g)]).toHaveLength(1)
  })
})
