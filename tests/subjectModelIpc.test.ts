import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { OPTIONAL_METHODS, SIDECAR_METHODS, type ModelStatus } from '../src/shared/sidecar/protocol'
import { HELPER_NOT_INSTALLED } from '../src/shared/sidecar/status'
import { SUBJECT_MODEL_CHANNELS, SUBJECT_MODEL_LABEL, subjectModelRequest } from '../src/shared/subjectModel'

/*
 * The subject finder's own press across the bridge (shared/subjectModel.ts,
 * the first-run setup card's fifth row): the preload's three calls on the
 * channels main registers, and main's 'depth:subjectModel' handler, shaped
 * exactly as the speech model's (tests/speechModelIpc.test.ts, whose electron
 * stand-in this copies): ipc.ts's registerIpc run against an ipcMain that
 * keeps each handler by channel, with getSidecar (and only it) stood in by a
 * recording client. The absent case is the real service in a packaged app
 * with no pack, where any spawn at all throws. The helper's own side is
 * sidecar/forge_sidecar/capabilities/salient.py `model` (its tests:
 * tests/sidecar/test_salient.py).
 *
 * The rules it holds (docs/SECURITY.md §13): the page chooses nothing but the
 * press (`{}` or `{ download: true }`, any other key refused before the helper
 * is asked); a download only on exactly true; one fetch at a time, shared;
 * the X cancels it; a status ask is never a download and never cancelled.
 */

const spawned = vi.hoisted(() => [] as string[])
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  return {
    ...real,
    spawn: (command: string) => {
      spawned.push(command)
      throw new Error(`spawn is not allowed in this test: ${command}`)
    }
  }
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

/** The client getSidecar hands out while set; the real service's answer while null. */
const STUB = vi.hoisted(() => ({ client: null as null | { request: (method: string, params: unknown, options?: Record<string, unknown>) => Promise<unknown> } }))
vi.mock('../src/main/sidecar/service', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/sidecar/service')>()
  return { ...real, getSidecar: () => (STUB.client ?? real.getSidecar()) as ReturnType<typeof real.getSidecar> }
})

/** A machine the pack is built for; elsewhere the absent case reads "Not available on this computer" instead. */
const MACHINE = (process.platform === 'darwin' && process.arch === 'arm64') || (process.platform === 'win32' && process.arch === 'x64')

/** What salient.py `model()` answers: MODEL_BYTES, LABEL and HOST. */
const STATUS: ModelStatus = { present: false, bytes: 114_538_221, label: SUBJECT_MODEL_LABEL, host: 'huggingface.co' }

interface Asked {
  method: string
  params: unknown
  options: Record<string, unknown>
}

/**
 * A client that records each request and answers it, reporting `progress`
 * first; `gated`, it answers only once `release` is called, so two presses
 * can be in flight together. Never gated by default: a request that should
 * not have been made then fails its assertion at once, not by timing out.
 */
function recording(o: { progress?: [number | null, string | undefined][]; gated?: boolean } = {}): { asked: Asked[]; release: () => void } {
  const asked: Asked[] = []
  let release: () => void = () => undefined
  const gate = o.gated ? new Promise<void>((r) => (release = r)) : Promise.resolve()
  STUB.client = {
    request: async (method, params, options = {}) => {
      asked.push({ method, params, options })
      const onProgress = options.onProgress as ((p: number | null, m?: string) => void) | undefined
      for (const [p, m] of o.progress ?? []) onProgress?.(p, m)
      // As the real client: an aborted signal sends the helper a cancel, and the request rejects "Cancelled".
      const signal = options.signal as AbortSignal | undefined
      await Promise.race([
        gate,
        new Promise<never>((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }))
      ])
      const sent = params as { download?: boolean }
      return { ...STATUS, present: sent.download === true }
    }
  }
  return { asked, release }
}

const scratch: string[] = []
let restoreProcess: () => void = () => undefined

beforeEach(() => {
  vi.resetModules()
  spawned.length = 0
  electron.handlers.clear()
  electron.sent.length = 0
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-subject-'))
  electron.appPath = mkdtempSync(join(tmpdir(), 'forge-subject-app-'))
  scratch.push(electron.userData, electron.appPath)
  STUB.client = null
  delete process.env.FORGE_PYTHON
  const p = process as unknown as { getSystemVersion?: () => string; resourcesPath?: string }
  const saved = { getSystemVersion: p.getSystemVersion, resourcesPath: p.resourcesPath }
  p.getSystemVersion = () => (process.platform === 'darwin' ? '15.0' : '10.0.22631')
  p.resourcesPath = join(electron.appPath, 'resources')
  restoreProcess = () => {
    p.getSystemVersion = saved.getSystemVersion
    p.resourcesPath = saved.resourcesPath
  }
})

afterEach(async () => {
  STUB.client = null
  await (await import('../src/main/sidecar/service')).stopSidecar()
  restoreProcess()
})

afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

async function handler(): Promise<(payload?: unknown) => Promise<unknown>> {
  const { registerIpc } = await import('../src/main/ipc')
  const window = { webContents: { send: (channel: string, payload: unknown) => electron.sent.push({ channel, payload }) } }
  registerIpc(() => window as never)
  const handle = electron.handlers.get(SUBJECT_MODEL_CHANNELS.model)
  if (!handle) throw new Error(`no handler for ${SUBJECT_MODEL_CHANNELS.model}`)
  return async (payload?: unknown) => handle({}, payload)
}

describe('one name for one method', () => {
  it('the helper method is vision.salientModel, an optional method, and its label and bytes are salient.py’s', () => {
    expect(SIDECAR_METHODS.salientModel).toBe('vision.salientModel')
    expect(OPTIONAL_METHODS.filter((m) => m === SIDECAR_METHODS.salientModel)).toHaveLength(1)
    const salient = readFileSync(resolve(__dirname, '..', 'sidecar', 'forge_sidecar', 'capabilities', 'salient.py'), 'utf8')
    const one = (pattern: RegExp): string => {
      const hits = [...salient.matchAll(pattern)]
      expect(hits, String(pattern)).toHaveLength(1)
      return hits[0][1]
    }
    expect(one(/^LABEL = "([^"]+)"$/gm)).toBe(SUBJECT_MODEL_LABEL)
    expect(Number(one(/^MODEL_BYTES = ([\d_]+)$/gm).replace(/_/g, ''))).toBe(STATUS.bytes)
    // The fetch happens only on download: true (the helper's half of the press rule).
    expect([...salient.matchAll(/if params\.get\("download"\) is True and _model_path\(\) is None:/g)]).toHaveLength(1)
  })
})

describe('the payload main accepts', () => {
  it('nothing, {} or {download: boolean}; download only when exactly true', () => {
    expect(subjectModelRequest(undefined)).toEqual({ download: false })
    expect(subjectModelRequest(null)).toEqual({ download: false })
    expect(subjectModelRequest({})).toEqual({ download: false })
    expect(subjectModelRequest({ download: false })).toEqual({ download: false })
    expect(subjectModelRequest({ download: true })).toEqual({ download: true })
  })

  it('refuses anything else, and any key the page might choose, rather than reading it as a status ask', () => {
    for (const bad of ['yes', 1, true, [], { download: 'true' }, { download: 1 }, { download: true, path: '/tmp/x' }, { url: 'https://example.com' }, { model: 'large' }]) {
      expect(() => subjectModelRequest(bad), JSON.stringify(bad)).toThrow(/Getting the subject finder expects/)
    }
  })
})

describe('depth:subjectModel in main', () => {
  it('a status ask forwards {} with a timeout and no progress, and answers the helper’s status', async () => {
    const { asked } = recording()
    const call = await handler()
    expect(await call({})).toEqual(STATUS)
    expect(await call()).toEqual(STATUS)
    expect(await call({ download: false })).toEqual(STATUS)
    expect(asked.map((a) => [a.method, a.params])).toEqual([
      [SIDECAR_METHODS.salientModel, {}],
      [SIDECAR_METHODS.salientModel, {}],
      [SIDECAR_METHODS.salientModel, {}]
    ])
    expect(asked.every((a) => a.options.onProgress === undefined && a.options.timeoutMs === 30_000)).toBe(true)
    expect(electron.sent).toEqual([])
  })

  it('the press forwards download: true, and its progress reaches the window on the progress channel', async () => {
    const { asked } = recording({ progress: [[null, 'downloading the subject finder (first run only)'], [0.5, 'downloading the subject finder'], [1, undefined]] })
    const call = await handler()
    expect(await call({ download: true })).toEqual({ ...STATUS, present: true })
    expect(asked.map((a) => [a.method, a.params])).toEqual([[SIDECAR_METHODS.salientModel, { download: true }]])
    expect(asked[0].options.timeoutMs).toBeUndefined()
    expect(electron.sent).toEqual([
      { channel: SUBJECT_MODEL_CHANNELS.progress, payload: { progress: null, message: 'downloading the subject finder (first run only)' } },
      { channel: SUBJECT_MODEL_CHANNELS.progress, payload: { progress: 0.5, message: 'downloading the subject finder' } },
      { channel: SUBJECT_MODEL_CHANNELS.progress, payload: { progress: 1 } }
    ])
  })

  it('two presses at once are one fetch; a press after it ends is a new one; a status ask is answered meanwhile', async () => {
    const { asked, release } = recording({ gated: true })
    const call = await handler()
    const first = call({ download: true })
    const second = call({ download: true })
    const status = call({})
    expect(asked.map((a) => a.params)).toEqual([{ download: true }, {}])
    release()
    expect(await Promise.all([first, second])).toEqual([{ ...STATUS, present: true }, { ...STATUS, present: true }])
    await status
    await call({ download: true })
    expect(asked.map((a) => a.params)).toEqual([{ download: true }, {}, { download: true }])
  })

  it('the press’s X cancels the fetch every waiting press shares; a press after it is a new fetch; an X with none running does nothing', async () => {
    const { asked } = recording({ gated: true })
    const call = await handler()
    const cancel = electron.handlers.get(SUBJECT_MODEL_CHANNELS.cancel)
    expect(cancel, `no handler for ${SUBJECT_MODEL_CHANNELS.cancel}`).toBeTruthy()
    expect(() => cancel!({})).not.toThrow()
    const first = call({ download: true })
    const second = call({ download: true })
    await Promise.resolve()
    expect(asked).toHaveLength(1)
    const signal = asked[0].options.signal as AbortSignal
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal.aborted).toBe(false)
    cancel!({})
    expect(signal.aborted).toBe(true)
    await expect(first).rejects.toThrow('Cancelled')
    await expect(second).rejects.toThrow('Cancelled')
    const third = call({ download: true })
    await Promise.resolve()
    expect(asked).toHaveLength(2)
    expect((asked[1].options.signal as AbortSignal).aborted).toBe(false)
    cancel!({})
    await expect(third).rejects.toThrow('Cancelled')
    // A status ask carries no signal: the X never reaches it.
    const status = call({})
    await Promise.resolve()
    expect(asked[2].options.signal).toBeUndefined()
    cancel!({})
    expect(asked.filter((a) => (a.params as { download?: boolean }).download !== true).map((a) => a.params)).toEqual([{}])
    void status.catch(() => undefined)
  })

  it('a payload it refuses asks the helper nothing', async () => {
    const { asked } = recording()
    const call = await handler()
    await expect(call({ download: 'true' })).rejects.toThrow(/Getting the subject finder expects/)
    await expect(call({ download: true, path: '/Users/a/model.onnx' })).rejects.toThrow(/Getting the subject finder expects/)
    expect(asked).toEqual([])
  })

  it.skipIf(!MACHINE)('with no helper (a packaged app, no pack) it rejects with the sentence, and nothing is spawned', async () => {
    STUB.client = null
    const call = await handler()
    await expect(call({})).rejects.toThrow(HELPER_NOT_INSTALLED)
    await expect(call({ download: true })).rejects.toThrow(HELPER_NOT_INSTALLED)
    expect(spawned).toEqual([])
  })
})

describe('the preload', () => {
  it('invokes depth:subjectModel with the payload, {} by default, cancels on its own channel, and listens on the progress channel', async () => {
    electron.invoked.length = 0
    electron.listening.length = 0
    await import('../src/preload/index')
    const api = electron.exposed!
    expect(api).toBeTruthy()
    await api.subjectModel()
    await api.subjectModel({ download: true })
    await api.cancelSubjectModel()
    expect(electron.invoked).toEqual([
      { channel: SUBJECT_MODEL_CHANNELS.model, args: [{}] },
      { channel: SUBJECT_MODEL_CHANNELS.model, args: [{ download: true }] },
      { channel: SUBJECT_MODEL_CHANNELS.cancel, args: [] }
    ])
    const stop = api.onSubjectModelProgress(() => undefined) as () => void
    stop()
    expect(electron.listening).toEqual([
      { channel: SUBJECT_MODEL_CHANNELS.progress, on: true },
      { channel: SUBJECT_MODEL_CHANNELS.progress, on: false }
    ])
  })
})
