import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { CancelledError } from '../src/main/ffmpeg/run'
import type { FindShotsOptions } from '../src/main/ffmpeg/shots'
import { PLAIN_FILE_UNREADABLE } from '../src/shared/errorText'
import { VIDEO_CUTS_CHANNELS } from '../src/shared/videoCuts'

/*
 * A video's own cuts across the bridge: ipc.ts's registerIpc run against an
 * ipcMain that keeps each handler by channel, as tests/splitIpc.test.ts runs
 * it, and the page's side of it. The work itself is tests/videoCuts.test.ts.
 */

const electron = vi.hoisted(() => ({
  dir: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  sent: [] as { channel: string; payload: unknown }[],
  invoked: [] as { channel: string; args: unknown[] }[],
  exposed: null as Record<string, (...args: unknown[]) => unknown> | null
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => electron.dir, getPath: (name: string) => join(electron.dir, name), getVersion: () => '0.1.0', runningUnderARM64Translation: false },
  ipcMain: { handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler), on: () => undefined, removeHandler: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  contextBridge: { exposeInMainWorld: (_name: string, api: Record<string, (...args: unknown[]) => unknown>) => void (electron.exposed = api) },
  ipcRenderer: { invoke: (channel: string, ...args: unknown[]) => (electron.invoked.push({ channel, args }), Promise.resolve([])), on: () => undefined, send: () => undefined, removeListener: () => undefined },
  webUtils: { getPathForFile: () => '' }
}))

const looks = vi.hoisted(() => [] as { o: FindShotsOptions; done: (marks: number[]) => void; failed: (error: Error) => void }[])
vi.mock('../src/main/ffmpeg/shots', async (original) => ({
  ...(await original<typeof import('../src/main/ffmpeg/shots')>()),
  findShots: (o: FindShotsOptions) =>
    new Promise((resolve, reject) => {
      o.signal!.addEventListener('abort', () => reject(new CancelledError()))
      looks.push({ o, done: (marks) => resolve({ shots: [], cuts: marks.map((ms) => ({ ms, score: 1 })), scene: {} }), failed: reject })
    })
}))

electron.dir = mkdtempSync(join(tmpdir(), 'forge cuts ipc '))
afterAll(() => rmSync(electron.dir, { recursive: true, force: true }))
/** A person's own words, in the file's name: no line for the log and no answer may hold any of them. */
const path = join(electron.dir, 'Bride and Gröom.mp4')
writeFileSync(path, 'made up')
const ask = { id: 'a', path, durationMs: 9000, fps: 30 }

const { registerIpc, cancelSplit } = await import('../src/main/ipc')
const { wrapHandler } = await import('../src/main/log')
registerIpc(() => ({ webContents: { send: (channel: string, payload: unknown) => electron.sent.push({ channel, payload }) } }) as never)
const lines: string[] = []
const call = (channel: string, payload: unknown): Promise<unknown> => Promise.resolve(wrapHandler(channel, electron.handlers.get(channel)!, (_level, _source, line) => void lines.push(line))({}, payload) as Promise<unknown>)
const begun = async (n: number): Promise<void> => {
  for (let i = 0; i < 400 && looks.length < n; i++) await new Promise((r) => setTimeout(r, 5))
  expect(looks).toHaveLength(n)
}
beforeEach(() => {
  looks.length = lines.length = electron.sent.length = 0
})

it('how far it is goes to the page under its id, and the cuts are the answer', async () => {
  const answer = call(VIDEO_CUTS_CHANNELS.find, ask)
  await begun(1)
  looks[0].o.onProgress!(0.4)
  looks[0].done([1000, 4000, 4100])
  // The file is made up: where its picture ends nobody can say.
  expect(await answer).toEqual({ cuts: [1000], ends: null })
  expect(electron.sent).toEqual([{ channel: VIDEO_CUTS_CHANNELS.progress, payload: { id: 'a', done: 0.4 } }])
})

it('it stops by its id, and with the page that asked', async () => {
  const other = { ...ask, path: join(electron.dir, 'other.mp4') }
  const one = expect(call(VIDEO_CUTS_CHANNELS.find, other)).rejects.toThrow('Cancelled')
  await begun(1)
  await call(VIDEO_CUTS_CHANNELS.cancel, { id: 'a' })
  await one
  const two = expect(call(VIDEO_CUTS_CHANNELS.find, other)).rejects.toThrow('Cancelled')
  await begun(2)
  cancelSplit()
  await two
})

it('a file that cannot be read is told, and written down, without its name; so is one that is refused', async () => {
  const other = { ...ask, id: 'b', path: join(electron.dir, 'Gröom again.mp4') }
  const refused = expect(call(VIDEO_CUTS_CHANNELS.find, other)).rejects.toThrow(new Error(PLAIN_FILE_UNREADABLE))
  await begun(1)
  looks[0].failed(new Error(`${other.path}: Invalid data found when processing input`))
  await refused
  await expect(call(VIDEO_CUTS_CHANNELS.find, { ...ask, path: 'https://example.com/Gröom.mp4' })).rejects.toThrow()
  expect(looks).toHaveLength(1)
  expect(lines.length).toBeGreaterThan(0)
  expect(lines.join('\n')).not.toMatch(/Gr|Bride|example\.com/)
})

it('the page asks through its own two calls', async () => {
  await import('../src/preload/index')
  await electron.exposed!.findVideoCuts(ask)
  await electron.exposed!.cancelVideoCuts('a')
  expect(electron.invoked).toEqual([{ channel: VIDEO_CUTS_CHANNELS.find, args: [ask] }, { channel: VIDEO_CUTS_CHANNELS.cancel, args: [{ id: 'a' }] }])
})
