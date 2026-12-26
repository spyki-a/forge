import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PHONE_CANCEL, PHONE_CHANGED, PHONE_CONNECT, PHONE_DIGITS, PHONE_DISCONNECT, PHONE_STATUS, PHONE_STAY, type PhoneStatus } from '../src/shared/phone'
import { PHONE_FAILED } from '../src/shared/phonePageWords'
import type { PhoneDesk } from '../src/main/ipc'

/*
 * The phone's channels (Settings > Telegram): what the page may hand main, what
 * comes back, and what a press that fails leaves in the log. The phone behind
 * them is a stand-in; the real one has its own tests.
 */

type Handler = (event: unknown, given?: unknown) => unknown
const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, given?: unknown) => unknown>(),
  exposed: {} as Record<string, (...args: unknown[]) => unknown>,
  invoked: [] as unknown[][],
  on: new Map<string, (event: unknown, given: unknown) => void>()
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => electron.userData, getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)), getVersion: () => '0.1.0', addRecentDocument: () => undefined },
  ipcMain: { handle: (channel: string, handler: Handler) => electron.handlers.set(channel, handler), on: () => undefined, removeHandler: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  clipboard: { writeText: async () => undefined },
  contextBridge: { exposeInMainWorld: (_name: string, api: typeof electron.exposed) => void (electron.exposed = api) },
  ipcRenderer: {
    invoke: (...args: unknown[]) => (electron.invoked.push(args), Promise.resolve(undefined)),
    on: (channel: string, listener: (event: unknown, given: unknown) => void) => electron.on.set(channel, listener),
    send: () => undefined,
    removeListener: (channel: string, listener: unknown) => void (electron.on.get(channel) === listener && electron.on.delete(channel))
  },
  webUtils: { getPathForFile: () => '' }
}))

const KEY = '8123456789:AAtestonlyMadeUpKeyForTheTests_12345678'
const PRESSES = [PHONE_CONNECT, PHONE_DIGITS, PHONE_CANCEL, PHONE_STAY, PHONE_DISCONNECT]
const DIGITS: PhoneStatus = { is: 'digits', bot: 'priya_3dit_bot', digits: '482913', wrong: false }

const scratch = mkdtempSync(join(tmpdir(), 'phone-ipc-'))
electron.userData = scratch
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

let calls: unknown[][] = []
const phone = (over: Partial<PhoneDesk> = {}): PhoneDesk => ({
  status: () => DIGITS,
  connect: (pasted) => void calls.push(['connect', pasted]),
  newDigits: () => void calls.push(['newDigits']),
  cancel: () => void calls.push(['cancel']),
  setStay: (on) => void calls.push(['setStay', on]),
  disconnect: () => void calls.push(['disconnect']),
  ...over
})
const register = async (given?: PhoneDesk): Promise<void> => {
  electron.handlers.clear()
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => null, given ? { phone: given } : {})
}
const call = async (channel: string, given?: unknown): Promise<unknown> => electron.handlers.get(channel)!({}, given)
beforeEach(() => {
  calls = []
  electron.invoked = []
})

describe('the channels', () => {
  it('say what the phone says of itself, and "closed" when there is none: every press then does nothing', async () => {
    await register(phone())
    expect(await call(PHONE_STATUS)).toEqual(DIGITS)
    await register()
    expect(await call(PHONE_STATUS)).toEqual({ is: 'closed' })
    for (const channel of PRESSES) expect(await call(channel, KEY), channel).toBeUndefined()
    expect(calls).toEqual([])
  })

  it('hand the phone what was pressed and answer nothing, whatever it answers', async () => {
    const answered = phone()
    // As a phone might by mistake: its answer is not the page's to have.
    answered.connect = (pasted) => (calls.push(['connect', pasted]), { key: pasted })
    await register(answered)
    for (const [channel, given] of [[PHONE_CONNECT, KEY], [PHONE_DIGITS, KEY], [PHONE_CANCEL, KEY], [PHONE_STAY, true], [PHONE_STAY, false], [PHONE_DISCONNECT, KEY]] as const) {
      expect(await call(channel, given), channel).toBeUndefined()
    }
    expect(calls).toEqual([['connect', KEY], ['newDigits'], ['cancel'], ['setStay', true], ['setStay', false], ['disconnect']])
  })

  it('read what the page hands over as a stranger’s: words of a message’s length, and a yes that is one', async () => {
    await register(phone())
    for (const bad of [undefined, null, 7, { key: KEY }, [KEY]]) await call(PHONE_CONNECT, bad)
    await call(PHONE_CONNECT, 'x'.repeat(100_000))
    for (const bad of [undefined, 'true', 1, {}]) await call(PHONE_STAY, bad)
    expect(calls.slice(0, 5)).toEqual(Array.from({ length: 5 }, () => ['connect', '']))
    expect(String(calls[5][1])).toHaveLength(4096)
    expect(calls.slice(6)).toEqual(Array.from({ length: 4 }, () => ['setStay', false]))
  })

  it('wait for a press to be done before they answer', async () => {
    let done = (): void => undefined
    await register(phone({ disconnect: () => new Promise<void>((resolve) => (done = resolve)) }))
    let answered = false
    const waiting = call(PHONE_DISCONNECT).then(() => (answered = true))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(answered).toBe(false)
    done()
    await waiting
    expect(answered).toBe(true)
  })

  it('a press that fails, at once or later, is one fixed sentence: neither the page nor the log has the key or the cause', async () => {
    const log = await import('../src/main/log')
    log.initLog({ dir: join(scratch, 'logs'), home: '/Users/nobody', secrets: () => [] })
    const { ipcMain } = await import('electron')
    log.logIpcFailures(ipcMain as never)
    const cause = `request to https://api.telegram.org/bot${KEY}/getMe failed, reason: Priya`
    const later = (): Promise<never> => Promise.reject(new Error(cause))
    const now = (): never => {
      throw new Error(cause)
    }
    for (const fail of [later, now]) {
      await register(phone({ connect: fail, newDigits: fail, cancel: fail, setStay: fail, disconnect: fail }))
      for (const channel of PRESSES) {
        const said = await call(channel, KEY).then(
          () => 'nothing',
          (err: Error) => `${err.message} ${String(err.cause ?? '')}`
        )
        expect(said.trim(), channel).toBe(PHONE_FAILED)
      }
    }
    log.flushLog()
    const lines = readdirSync(join(scratch, 'logs')).map((name) => readFileSync(join(scratch, 'logs', name), 'utf8')).join('\n')
    expect(lines.split(PHONE_FAILED)).toHaveLength(2 * PRESSES.length + 1)
    for (const secret of ['AAtestonly', '8123456789', 'telegram.org', 'Priya']) expect(lines).not.toContain(secret)
  })
})

describe('the preload', () => {
  it('sends each press on its own channel with what it needs and no more, and hears every change until it is told to stop', async () => {
    await import('../src/preload/index')
    const { exposed } = electron
    await exposed.phoneStatus()
    await exposed.phoneConnect(KEY)
    // An event or a leftover handed along by a careless onClick stays here.
    await exposed.phoneDigits('x')
    await exposed.phoneCancel('x')
    await exposed.phoneStay(true)
    await exposed.phoneDisconnect('x')
    expect(electron.invoked).toEqual([[PHONE_STATUS], [PHONE_CONNECT, KEY], [PHONE_DIGITS], [PHONE_CANCEL], [PHONE_STAY, true], [PHONE_DISCONNECT]])
    const heard: unknown[] = []
    const stop = exposed.onPhoneChanged((status: unknown) => heard.push(status)) as () => void
    electron.on.get(PHONE_CHANGED)!({ sender: 'the event' }, DIGITS)
    expect(heard).toEqual([DIGITS])
    stop()
    expect(electron.on.has(PHONE_CHANGED)).toBe(false)
  })
})
