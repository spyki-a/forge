import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { format } from 'node:util'
import {
  PLAIN_DISK_FULL,
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_FILE_UNREADABLE,
  PLAIN_HELPER_DAMAGED,
  PLAIN_HELPER_NOT_INSTALLED,
  PLAIN_HELPER_PART_MISSING,
  PLAIN_HELPER_STOPPED,
  PLAIN_NO_NETWORK,
  plainError
} from '../src/shared/errorText'
import { NOT_A_LOCAL_FILE } from '../src/shared/localPath'
import { RPC_ERRORS, SIDECAR_METHODS, type ModelStatus } from '../src/shared/sidecar/protocol'
import { HELPER_BLOCKED_BY_POLICY } from '../src/shared/sidecar/status'
import { HELPER_PACK } from '../src/shared/sidecar/packManifest'
import { SPLIT_LABEL } from '../src/shared/edit/splitVocals'
import { SPLIT_BUSY, SPLIT_CHANNELS, SPLIT_FAILED, SPLIT_GET_AGAIN, SPLIT_NOT_FETCHED, type SplitRunResult } from '../src/shared/splitModel'

/*
 * Split vocals and music across the bridge (src/main/split.ts, the contract in
 * src/shared/splitModel.ts): ipc.ts's registerIpc run against an ipcMain that
 * keeps each handler by channel, as tests/subjectModelIpc.test.ts runs it, with
 * getSidecar handing out a client whose every answer a test gives by hand. It
 * lets a request go at its abort, as the real one does (client.ts `send`).
 * With no client set, the service is the real one in a packaged app, where any
 * spawn at all throws.
 *
 * The real helper through the same job is tests/integration/splitJob.int.test.ts.
 */

const spawned = vi.hoisted(() => [] as string[])
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const refuse = (command: string): never => {
    spawned.push(command)
    throw new Error(`spawn is not allowed in this test: ${command}`)
  }
  return { ...real, spawn: refuse, execFile: refuse }
})

const electron = vi.hoisted(() => ({
  userData: '',
  appPath: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  sent: [] as { channel: string; payload: unknown }[],
  exposed: null as Record<string, (...args: unknown[]) => unknown> | null,
  invoked: [] as { channel: string; args: unknown[] }[],
  listening: [] as { channel: string; on: boolean }[]
}))
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getAppPath: () => electron.appPath,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0',
    runningUnderARM64Translation: false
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
  contextBridge: {
    exposeInMainWorld: (_name: string, api: Record<string, (...args: unknown[]) => unknown>) => {
      electron.exposed = api
    }
  },
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => {
      electron.invoked.push({ channel, args })
      return Promise.resolve(undefined)
    },
    on: (channel: string) => electron.listening.push({ channel, on: true }),
    send: () => undefined,
    removeListener: (channel: string) => electron.listening.push({ channel, on: false })
  },
  webUtils: { getPathForFile: () => '' }
}))

type Client = { request: (method: string, params: unknown, options?: Record<string, unknown>) => Promise<unknown> }
const STUB = vi.hoisted(() => ({ client: null as null | Client, stop: null as null | (() => Promise<void>) }))
vi.mock('../src/main/sidecar/service', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/sidecar/service')>()
  return {
    ...real,
    getSidecar: () => (STUB.client ?? real.getSidecar()) as ReturnType<typeof real.getSidecar>,
    stopSidecar: () => (STUB.stop ? STUB.stop() : real.stopSidecar())
  }
})

/** The files main looked at, and any ask for the old quick split (which must never come). */
const LOOKED = vi.hoisted(() => ({ files: [] as string[], quick: [] as string[] }))
vi.mock('../src/main/assets', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/assets')>()
  return { ...real, fileKey: (path: string) => (LOOKED.files.push(path), real.fileKey(path)) }
})
vi.mock('../src/main/separate', () => ({
  separateStems: async (path: string) => {
    LOOKED.quick.push(path)
    return { voice: path, instrumental: path, backend: 'mid-side', quality: 'emphasised' }
  }
}))
vi.mock('../src/main/stems', () => ({
  splitStems: async (path: string) => {
    LOOKED.quick.push(path)
    return { voice: path, instrumental: path, backend: 'mid-side', quality: 'emphasised' }
  }
}))

const MACHINE = (process.platform === 'darwin' && process.arch === 'arm64') || (process.platform === 'win32' && process.arch === 'x64')
const STATUS: ModelStatus = { present: false, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }
/** A person's own words, in the media file's name: no line for the log and no answer may hold any of them. */
const NAME = 'Bride & Gröom 5.30pm ಕನ್ನಡ'

/* ------------------------------------------------------------ the stand-in */

interface Asked {
  method: string
  params: Record<string, unknown>
  options: { signal?: AbortSignal; onProgress?: (p: number | null, message?: string) => void; timeoutMs?: number }
  answer: (value: unknown) => void
  fail: (err: unknown) => void
}
let asked: Asked[] = []

/** The AI helper, each request waiting for the test's answer. */
function helper(): void {
  STUB.client = {
    request: (method, params, options = {}) =>
      new Promise((answer, fail) => {
        const { signal } = options as Asked['options']
        const cancelled = (): void => fail(new Error('Cancelled'))
        if (signal?.aborted) return cancelled()
        signal?.addEventListener('abort', cancelled, { once: true })
        asked.push({ method, params: params as Asked['params'], options: options as Asked['options'], answer, fail })
      })
  }
}

const splits = (): Asked[] => asked.filter((a) => a.method === SIDECAR_METHODS.split)
const downloads = (): Asked[] => asked.filter((a) => a.method === SIDECAR_METHODS.splitModel && a.params.download === true)
const nth = async (list: () => Asked[], n: number): Promise<Asked> => vi.waitFor(() => list()[n - 1] ?? Promise.reject(new Error(`no request ${n}`)))

/** An answer of the helper's: two files of 100 and 200 bytes where main told it to put them. */
function halves(request: Asked): { vocals: string; music: string } {
  const dir = String(request.params.outDir)
  mkdirSync(dir, { recursive: true })
  const made = { vocals: join(dir, '0123456789abcdef.vocals.wav'), music: join(dir, '0123456789abcdef.music.wav') }
  writeFileSync(made.vocals, Buffer.alloc(100))
  writeFileSync(made.music, Buffer.alloc(200))
  request.answer({ ...made, startMs: request.params.startMs, durationMs: 1000, backend: 'cpu', cached: false })
  return made
}

const scratch: string[] = []
/** Every line that would reach the log, as it is before the log's own cleaner takes names out. */
const lines: string[] = []
let song = ''
let restoreProcess: () => void = () => undefined

beforeEach(() => {
  vi.resetModules()
  spawned.length = LOOKED.files.length = LOOKED.quick.length = electron.sent.length = lines.length = 0
  asked = []
  electron.handlers.clear()
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-split-'))
  electron.appPath = mkdtempSync(join(tmpdir(), 'forge-split-app-'))
  const media = mkdtempSync(join(tmpdir(), 'forge-split-media-'))
  scratch.push(electron.userData, electron.appPath, media)
  song = join(media, `${NAME}.mp3`)
  writeFileSync(song, 'a song')
  STUB.client = STUB.stop = null
  delete process.env.FORGE_PYTHON
  for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation((...args) => void lines.push(format(...args)))
  const p = process as unknown as { getSystemVersion?: () => string; resourcesPath?: string }
  const saved = { getSystemVersion: p.getSystemVersion, resourcesPath: p.resourcesPath }
  p.getSystemVersion = () => (process.platform === 'darwin' ? '15.0' : '10.0.22631')
  p.resourcesPath = join(electron.appPath, 'resources')
  restoreProcess = () => {
    p.getSystemVersion = saved.getSystemVersion
    p.resourcesPath = saved.resourcesPath
  }
})

afterEach(() => {
  restoreProcess()
  vi.restoreAllMocks()
  expect(LOOKED.quick, 'the old quick split was asked').toEqual([])
  expect(spawned).toEqual([])
})

afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

interface Main {
  model: (payload?: unknown) => Promise<ModelStatus>
  run: (payload?: unknown) => Promise<SplitRunResult>
  cancel: (payload?: unknown) => Promise<void>
  ipc: typeof import('../src/main/ipc')
}

/** Main as the page meets it, every channel's failure written down as the log would get it (log.ts `logIpcFailures`). */
async function main(): Promise<Main> {
  const ipc = await import('../src/main/ipc')
  const { wrapHandler } = await import('../src/main/log')
  const window = { webContents: { send: (channel: string, payload: unknown) => electron.sent.push({ channel, payload }) } }
  ipc.registerIpc(() => window as never)
  const call = (channel: string) => {
    const handle = electron.handlers.get(channel)
    if (!handle) throw new Error(`no handler for ${channel}`)
    const wrapped = wrapHandler(channel, handle, (_level, _source, line) => void lines.push(line))
    return async (payload?: unknown) => wrapped({}, payload)
  }
  return { model: call(SPLIT_CHANNELS.model), run: call(SPLIT_CHANNELS.run), cancel: call(SPLIT_CHANNELS.cancel), ipc } as Main
}

const press = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, path: song, startMs: 0, endMs: 1000, ...over })
/** What a rejection carries, and what the window shows for it. */
const said = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'an answer',
    (err: Error) => err.message
  )

/* --------------------------------------------------------------- the model */

describe('split:model', () => {
  it('a status ask downloads nothing, whatever is sent beside it', async () => {
    helper()
    const { model } = await main()
    const answers = [model(), model({}), model({ download: false }), model({ id: 'a' }), model({ download: false, id: 'a', path: song })]
    expect(asked.map((a) => [a.method, a.params])).toEqual(answers.map(() => [SIDECAR_METHODS.splitModel, {}]))
    expect(asked.every((a) => a.options.timeoutMs === 30_000 && a.options.onProgress === undefined)).toBe(true)
    for (const a of asked) a.answer(STATUS)
    expect(await Promise.all(answers)).toEqual(answers.map(() => STATUS))
    expect(electron.sent).toEqual([])
  })

  it('downloads on exactly true and a run’s id, and asks the helper nothing for anything else', async () => {
    helper()
    const { model } = await main()
    for (const bad of [{ download: 'true', id: 'a' }, { download: 1, id: 'a' }, { download: true }, { download: true, id: '' }, { download: true, id: 7 }]) {
      await expect(model(bad), JSON.stringify(bad)).rejects.toThrow(/^Getting the voice splitter expects/)
    }
    expect(asked).toEqual([])
    const press = model({ download: true, id: 'a', url: 'https://example.com', outDir: '/elsewhere' })
    expect(asked.map((a) => [a.method, a.params])).toEqual([[SIDECAR_METHODS.splitModel, { download: true }]])
    // A slow line may need longer than any limit: the Stop is what ends it.
    expect(asked[0].options.timeoutMs).toBeUndefined()
    asked[0].answer({ ...STATUS, present: true })
    expect(await press).toEqual({ ...STATUS, present: true })
  })
})

/* ----------------------------------------------------------------- the run */

describe('split:run', () => {
  it('hands the helper main’s own folder, key and ffmpeg, and answers each half with its real size', async () => {
    helper()
    const { run } = await main()
    const result = run(press('a', { startMs: 500, endMs: 2500, outDir: '/elsewhere', out: '/elsewhere', key: 'mine', ffmpeg: '/bin/sh', dir: '..' }))
    const request = await nth(splits, 1)
    const { FFMPEG_PATH } = await import('../src/main/ffmpeg/paths')
    const at = statSync(song)
    expect(request.params).toEqual({
      path: song,
      ffmpeg: FFMPEG_PATH,
      outDir: join(electron.userData, 'stems'),
      key: `${at.size}:${Math.round(at.mtimeMs)}`,
      startMs: 500,
      endMs: 2500
    })
    expect(request.options.timeoutMs).toBeUndefined()
    const made = halves(request)
    expect(await result).toEqual({ id: 'a', vocals: { path: made.vocals, size: 100 }, music: { path: made.music, size: 200 } })
  })

  it('refuses a share or an address before anything looks at it', async () => {
    helper()
    const { run } = await main()
    for (const path of ['\\\\server\\share\\a.mp3', '//server/share/a.mp3', '\\\\?\\UNC\\server\\a.mp3', 'https://example.com/a.mp3', 'file:///a.mp3', 'smb://server/a.mp3', 'a.mp3', '']) {
      expect(await said(run(press('a', { path }))), path).toBe(NOT_A_LOCAL_FILE)
    }
    await expect(run(press('a', { path: 7 }))).rejects.toThrow('Splitting a sound expects a file')
    for (const bad of [{ startMs: 5, endMs: 5 }, { startMs: -1 }, { endMs: Infinity }, { endMs: '9' }, { id: '' }]) await expect(run(press('a', bad)), JSON.stringify(bad)).rejects.toThrow(/^Splitting a sound expects/)
    expect(LOOKED.files).toEqual([])
    expect(asked).toEqual([])
  })

  it('a file that is gone is said, and the helper is not asked', async () => {
    helper()
    const { run } = await main()
    expect(await said(run(press('a', { path: join(electron.userData, 'gone.mp3') })))).toBe(PLAIN_FILE_GONE)
    expect(asked).toEqual([])
  })
})

/* ------------------------------------------------------------------ one run */

describe('one press is one run', () => {
  it('its fetch and its split say how far they are under its id', async () => {
    helper()
    const { model, run } = await main()
    const fetched = model({ download: true, id: 'a' })
    asked[0].options.onProgress!(null)
    asked[0].options.onProgress!(0.5, 'downloading the voice splitter (59 MB, first run only)')
    asked[0].answer({ ...STATUS, present: true })
    await fetched
    const result = run(press('a'))
    const request = await nth(splits, 1)
    request.options.onProgress!(1 / 3, 'splitting vocals and music (1 of 3)')
    halves(request)
    await result
    expect(electron.sent).toEqual(
      [
        { id: 'a', stage: 'model', progress: null },
        { id: 'a', stage: 'model', progress: 0.5 },
        { id: 'a', stage: 'split', progress: 1 / 3 }
      ].map((payload) => ({ channel: SPLIT_CHANNELS.progress, payload }))
    )
  })

  it('a second one is refused in either stage, and the first goes on; a status ask is still answered', async () => {
    helper()
    const { model, run } = await main()
    const refused = async (): Promise<void> => {
      for (const id of ['a', 'b']) {
        expect(await said(model({ download: true, id }))).toBe(SPLIT_BUSY)
        expect(await said(run(press(id)))).toBe(SPLIT_BUSY)
      }
    }
    const fetched = model({ download: true, id: 'a' })
    await refused()
    const status = model({})
    expect(asked.map((a) => a.params)).toEqual([{ download: true }, {}])
    asked[1].answer(STATUS)
    expect(await status).toEqual(STATUS)
    asked[0].answer({ ...STATUS, present: true })
    await fetched

    const first = run(press('a'))
    // At once: the first is still only looking at its file.
    await refused()
    const request = await nth(splits, 1)
    await refused()
    halves(request)
    expect((await first).id).toBe('a')
    expect(splits()).toHaveLength(1)

    // Ended well or badly, the next may start.
    const second = run(press('b'))
    ;(await nth(splits, 2)).fail(new Error('There is no sound here to split.'))
    await expect(second).rejects.toThrow('no sound')
    const third = run(press('c'))
    halves(await nth(splits, 3))
    expect((await third).id).toBe('c')
  })
})

/* ----------------------------------------------------------------- a Stop */

describe('split:cancel', () => {
  it('stops a fetch, whose split then never starts, and leaves the next press free at once', async () => {
    helper()
    const { model, run, cancel } = await main()
    const fetched = said(model({ download: true, id: 'a' }))
    expect(asked[0].options.signal!.aborted).toBe(false)
    await cancel({ id: 'a' })
    expect(asked[0].options.signal!.aborted).toBe(true)
    const next = model({ download: true, id: 'b' })
    expect(await fetched).toBe('Cancelled')
    expect(await said(run(press('a')))).toBe('Cancelled')
    expect(downloads()).toHaveLength(2)
    asked[1].answer({ ...STATUS, present: true })
    await next
    expect(splits()).toEqual([])
  })

  it('stops a press between its fetch and its split', async () => {
    helper()
    const { model, run, cancel } = await main()
    const fetched = model({ download: true, id: 'a' })
    asked[0].answer({ ...STATUS, present: true })
    await fetched
    await cancel({ id: 'a' })
    expect(await said(run(press('a')))).toBe('Cancelled')
    expect(LOOKED.files).toEqual([])
    expect(splits()).toEqual([])
  })

  it('stops one that is still looking at its file: the helper is never asked', async () => {
    helper()
    const { run, cancel } = await main()
    const first = said(run(press('a')))
    expect(LOOKED.files).toEqual([song])
    expect(asked).toEqual([])
    await cancel({ id: 'a' })
    expect(await first).toBe('Cancelled')
    expect(asked).toEqual([])
  })

  it('stops a split, and nothing it sends afterwards arrives', async () => {
    helper()
    const { run, cancel } = await main()
    const first = said(run(press('a')))
    const request = await nth(splits, 1)
    await cancel({ id: 'a' })
    expect(request.options.signal!.aborted).toBe(true)
    request.options.onProgress!(0.9)
    halves(request)
    expect(await first).toBe('Cancelled')
    expect(electron.sent).toEqual([])
  })

  it('stops one whose files were just made: it does not land', async () => {
    helper()
    const { run, cancel } = await main()
    const first = said(run(press('a')))
    halves(await nth(splits, 1))
    void cancel({ id: 'a' })
    expect(await first).toBe('Cancelled')
  })

  it('stops one whose failure is being looked into', async () => {
    helper()
    const { run, cancel } = await main()
    const first = said(run(press('a')))
    const { SidecarError } = await import('../src/main/sidecar/client')
    ;(await nth(splits, 1)).fail(new SidecarError('the voice splitter stopped (code 1)', RPC_ERRORS.unavailable))
    await nth(() => asked, 2)
    await cancel({ id: 'a' })
    expect(await first).toBe('Cancelled')
  })

  it('another run’s id, and one that names none, stop nothing', async () => {
    helper()
    const { run, cancel } = await main()
    const first = run(press('a'))
    const request = await nth(splits, 1)
    await cancel({ id: 'b' })
    for (const bad of [undefined, {}, { id: 7 }, 'a']) await expect(cancel(bad)).rejects.toThrow('Stopping a split expects the id of its run')
    expect(request.options.signal!.aborted).toBe(false)
    halves(request)
    expect((await first).id).toBe('a')
  })
})

/* --------------------------------------------------- a page gone, a quit */

describe('the page that asked is gone, or the app quits', () => {
  it('cancelSplit stops the run whatever its id, so the next page’s press is not refused', async () => {
    helper()
    const { run, ipc } = await main()
    expect(() => ipc.cancelSplit()).not.toThrow()
    const first = said(run(press('a')))
    await nth(splits, 1)
    ipc.cancelSplit()
    const next = run(press('b'))
    expect(await first).toBe('Cancelled')
    halves(await nth(splits, 2))
    expect((await next).id).toBe('b')
  })

  it('main calls it for a window closed and for a page loaded again', () => {
    const index = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')
    // A whole line each, so one commented out is not one.
    for (const event of ['destroyed', 'did-navigate']) {
      expect(index.match(new RegExp(`^ *window\\.webContents\\.on\\('${event}', cancelSplit\\)$`, 'gm')), event).toHaveLength(1)
    }
  })

  it('a quit asks while one runs, in either stage, and not after', async () => {
    helper()
    const { model, run, ipc } = await main()
    expect(ipc.busyWork()).toBe(false)
    const fetched = model({ download: true, id: 'a' })
    expect(ipc.busyWork()).toBe(true)
    asked[0].answer({ ...STATUS, present: true })
    await fetched
    expect(ipc.busyWork()).toBe(false)
    const first = run(press('a'))
    expect(ipc.busyWork()).toBe(true)
    halves(await nth(splits, 1))
    await first
    expect(ipc.busyWork()).toBe(false)
  })

  it('a quit that goes ahead stops it and waits for the helper to have gone, but not for ever', async () => {
    helper()
    const { run, ipc } = await main()
    let gone: () => void = () => undefined
    let stops = 0
    STUB.stop = () => {
      stops++
      return new Promise((resolve) => (gone = resolve))
    }
    // With nothing being split a quit has no reason to stop the helper here.
    await ipc.stopRunningWork()
    expect(stops).toBe(0)

    const first = said(run(press('a')))
    const request = await nth(splits, 1)
    let ended = false
    const quit = ipc.stopRunningWork().then(() => (ended = true))
    expect(request.options.signal!.aborted).toBe(true)
    expect(stops).toBe(1)
    expect(await first).toBe('Cancelled')
    await new Promise((r) => setTimeout(r, 30))
    expect(ended, 'the quit went on with the helper still clearing up').toBe(false)
    gone()
    await quit

    const second = said(run(press('b')))
    await nth(splits, 2)
    await ipc.stopRunningWork(20)
    expect(stops).toBe(2)
    expect(await second).toBe('Cancelled')
  })
})

/* ------------------------------------------------------- what a failure says */

describe('a failure in the person’s words', () => {
  /** Words that are the app's own business (ruling M30), and a program's. */
  const INSIDE = /sidecar|stem|\bmodel\b|onnx|core ml|https?:|sha256|python|numpy|\bcode\b/i

  /** What the window shows when the helper fails so; `status` answers the question that may follow. */
  async function shown(stage: 'model' | 'split', message: string, code: number, status?: ModelStatus | Error): Promise<string> {
    helper()
    asked = []
    const { model, run } = await main()
    const { SidecarError } = await import('../src/main/sidecar/client')
    const work = said(stage === 'model' ? model({ download: true, id: 'a' }) : run(press('a')))
    ;(await nth(() => asked, 1)).fail(new SidecarError(message, code))
    if (status) {
      const question = await nth(() => asked, 2)
      // With a limit of its own: a helper that hangs on it would hold the one slot there is.
      expect([question.method, question.params, question.options.timeoutMs]).toEqual([SIDECAR_METHODS.splitModel, {}, 30_000])
      if (status instanceof Error) question.fail(status)
      else question.answer(status)
    }
    const words = plainError(new Error(await work))
    expect(asked).toHaveLength(status ? 2 : 1)
    return words
  }
  const { internalError, unavailable } = RPC_ERRORS

  it('main’s three sentences reach the screen as they are written', () => {
    for (const words of [SPLIT_NOT_FETCHED, SPLIT_GET_AGAIN, SPLIT_FAILED, SPLIT_BUSY]) {
      expect(plainError(new Error(words))).toBe(words)
      expect(words).not.toMatch(INSIDE)
    }
    expect(SPLIT_GET_AGAIN).toContain(`Press ${SPLIT_LABEL} again`)
  })

  it('of a fetch', async () => {
    const url = 'https://downloads.3dit.meme/models/UVR-MDX-NET-Inst_HQ_4.onnx'
    for (const [message, words] of [
      [`the voice splitter: the download from ${url} was cut short (1,000 of 59,074,342 bytes); try again`, SPLIT_NOT_FETCHED],
      [`the voice splitter: the file from ${url} does not match its sha256 (got 0123456789abcdef…, expected 3c4b5b9b05090fdf…)`, SPLIT_NOT_FETCHED],
      ['HTTP Error 404: Not Found', SPLIT_NOT_FETCHED],
      ['HTTP Error 403: Forbidden', SPLIT_NOT_FETCHED],
      ['<urlopen error [Errno 61] Connection refused>', SPLIT_NOT_FETCHED],
      ['<urlopen error timed out>', SPLIT_NOT_FETCHED],
      ['<urlopen error [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: unable to get local issuer certificate (_ssl.c:1081)>', SPLIT_NOT_FETCHED],
      ['<urlopen error [Errno 8] nodename nor servname provided, or not known>', PLAIN_NO_NETWORK],
      ['[Errno 28] No space left on device', PLAIN_DISK_FULL],
      ['The AI helper stopped (signal SIGKILL)', PLAIN_HELPER_STOPPED],
      [HELPER_BLOCKED_BY_POLICY, HELPER_BLOCKED_BY_POLICY]
    ]) {
      expect(await shown('model', message, internalError), message).toBe(words)
      if (words === SPLIT_NOT_FETCHED) expect(lines.join('\n'), 'the cause is in the log').toContain(message)
    }
  })

  it('of a split', async () => {
    for (const [message, words] of [
      ['There is no sound here to split.', 'There is no sound here to split.'],
      ['This stretch is too long to split in one go. Split a shorter clip.', 'This stretch is too long to split in one go. Split a shorter clip.'],
      ['The file to split: no such file or directory', PLAIN_FILE_GONE],
      ['The sound could not be read: Invalid data found when processing input', PLAIN_FILE_UNREADABLE],
      ['The sound could not be read: Permission denied', PLAIN_FILE_LOCKED],
      ['The sound could not be read: ffmpeg exited with code 1', SPLIT_FAILED],
      ['not enough free disk space', PLAIN_DISK_FULL],
      ['list index out of range', SPLIT_FAILED],
      // The helper dies half way.
      ['The AI helper stopped (code 1)', PLAIN_HELPER_STOPPED],
      ['The AI helper is shutting down', 'The AI helper is shutting down']
    ]) {
      expect(await shown('split', message, internalError), message).toBe(words)
    }
    // Withdrawn when it started: a part of it is missing, which is no question for the model.
    expect(await shown('split', 'separate unavailable: numpy is not installed (pip install -r sidecar/requirements.txt)', unavailable)).toBe(PLAIN_HELPER_PART_MISSING)
  })

  it('“not available” is the model’s file or the worker: the model’s own status tells which', async () => {
    const damaged = "the voice splitter's file was damaged and has been removed; get it again"
    const absent = 'the voice splitter is not downloaded yet (59 MB from downloads.3dit.meme)'
    const present = { ...STATUS, present: true }
    expect(await shown('split', damaged, unavailable, STATUS)).toBe(SPLIT_GET_AGAIN)
    expect(await shown('split', absent, unavailable, STATUS)).toBe(SPLIT_GET_AGAIN)
    for (const message of [
      'the voice splitter stopped (code 3): RuntimeError: no backend',
      'the voice splitter did not start within 60 s',
      'the voice splitter could not start: ModuleNotFoundError: No module named onnxruntime'
    ]) {
      expect(await shown('split', message, unavailable, present), message).toBe(SPLIT_FAILED)
      expect(lines.join('\n'), 'the cause is in the log').toContain(message)
    }
    expect(await shown('split', 'the voice splitter stopped (code 3)', unavailable, new Error('The AI helper stopped (code 1)'))).toBe(SPLIT_FAILED)
  })

  it('a damaged one: the same press again gets it, then splits', async () => {
    helper()
    const { model, run } = await main()
    const { SidecarError } = await import('../src/main/sidecar/client')
    const first = said(run(press('a')))
    ;(await nth(splits, 1)).fail(new SidecarError("the voice splitter's file was damaged and has been removed; get it again", unavailable))
    ;(await nth(() => asked, 2)).answer(STATUS)
    expect(await first).toBe(SPLIT_GET_AGAIN)
    const fetched = model({ download: true, id: 'b' })
    downloads()[0].answer({ ...STATUS, present: true })
    await fetched
    const second = run(press('b'))
    halves(await nth(splits, 2))
    expect((await second).id).toBe('b')
  })

  it.skipIf(!MACHINE)('no AI helper, or a damaged one: its own sentence, nothing started', async () => {
    const { model, run } = await main()
    for (const work of [() => model({}), () => model({ download: true, id: 'a' }), () => run(press('b'))]) {
      expect(plainError(new Error(await said(work())))).toBe(PLAIN_HELPER_NOT_INSTALLED)
    }
    const pack = join(electron.userData, 'python', String(HELPER_PACK.pack))
    mkdirSync(pack, { recursive: true })
    writeFileSync(join(pack, 'pack.json'), 'not a receipt')
    for (const work of [() => model({}), () => model({ download: true, id: 'c' }), () => run(press('d'))]) {
      expect(plainError(new Error(await said(work())))).toBe(PLAIN_HELPER_DAMAGED)
    }
    expect(existsSync(join(electron.userData, 'stems'))).toBe(false)
  })
})

/* ----------------------------------------------------------------- the log */

describe('the log', () => {
  it('gets no part of the media file’s name or folder, whatever goes wrong', async () => {
    helper()
    const { model, run, cancel } = await main()
    const { SidecarError } = await import('../src/main/sidecar/client')
    const end = async (id: string, message: string, code: number): Promise<void> => {
      const work = said(run(press(id)))
      const before = asked.length
      ;(await nth(() => asked, before + 1)).fail(new SidecarError(message, code))
      if (code === RPC_ERRORS.unavailable) (await nth(() => asked, before + 2)).answer(STATUS)
      await work
    }
    await end('a', 'the voice splitter stopped (code 1)', RPC_ERRORS.unavailable)
    await end('b', 'list index out of range', RPC_ERRORS.internalError)
    await end('c', 'There is no sound here to split.', RPC_ERRORS.internalError)
    const stopped = said(run(press('d')))
    await said(run(press('e')))
    await said(model({ download: true, id: 'e' }))
    await cancel({ id: 'd' })
    await stopped
    for (const bad of [{ path: `\\\\${NAME}\\share\\${NAME}.mp3` }, { path: `${song}.gone` }, { endMs: NAME }, { startMs: 9000 }]) await said(run(press('f', bad)))
    await said(cancel(song))

    expect(lines.length).toBeGreaterThan(8)
    const words = [...NAME.split(' ').filter((w) => w !== '&'), song, resolve(song, '..')]
    for (const line of lines) for (const word of words) expect(line).not.toContain(word)
  })
})

/* ----------------------------------------------------------------- at launch */

describe('at launch', () => {
  it('what a killed helper left half-written goes, and a finished half stays', async () => {
    const stems = join(electron.userData, 'stems')
    mkdirSync(stems)
    const half = '0123456789abcdef.vocals.wav'
    const long = Date.now() / 1000 - 3 * 24 * 60 * 60
    for (const name of [half, `${half}.4242-7.part`]) {
      writeFileSync(join(stems, name), 'x')
      utimesSync(join(stems, name), long, long)
    }
    await main()
    await vi.waitFor(() => expect(readdirSync(stems)).toEqual([half]))
  })
})

/* -------------------------------------------------------------- the preload */

describe('the preload', () => {
  it('has the four calls, each on its own channel', async () => {
    electron.invoked.length = electron.listening.length = 0
    await import('../src/preload/index')
    const api = electron.exposed!
    await api.splitModel()
    await api.splitModel({ download: true, id: 'a' })
    await api.splitVocals(press('a'))
    await api.cancelSplit({ id: 'a' })
    expect(electron.invoked).toEqual([
      { channel: SPLIT_CHANNELS.model, args: [{}] },
      { channel: SPLIT_CHANNELS.model, args: [{ download: true, id: 'a' }] },
      { channel: SPLIT_CHANNELS.run, args: [press('a')] },
      { channel: SPLIT_CHANNELS.cancel, args: [{ id: 'a' }] }
    ])
    ;(api.onSplitProgress(() => undefined) as () => void)()
    expect(electron.listening).toEqual([
      { channel: SPLIT_CHANNELS.progress, on: true },
      { channel: SPLIT_CHANNELS.progress, on: false }
    ])
  })
})
