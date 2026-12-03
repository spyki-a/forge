import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import { PLAIN_FILE_NOT_LOCAL, plainError } from '@shared/errorText'

/*
 * Security review B5, the doors the person opens by pressing a button: the
 * AI helper's beats, depth, photo measures and transcription, the song split,
 * the subject finder and a placed file. A stranger's project can name a
 * network share or an address as a file; the loader marks it missing, but a
 * press (Direct, Transcribe, Split, a drop) still hands the asset's path to
 * main. On Windows the helper's ffmpeg opening `\\host\share\x.mp4` reaches
 * that host and offers it the person's sign-in hash; an address is fetched.
 *
 * Every handler is fired, through main's real registerIpc, with three made-up
 * spellings. Nothing is ever contacted: the helper, the song split, the probe
 * and the file system are stand-ins that RECORD what they are asked, and the
 * test asserts none of them was asked about the host at all.
 */

const HOST = 'attacker.example'
const HOSTILE = [`\\\\${HOST}\\share\\x.mp4`, `//${HOST}/share/x.mp4`, `https://${HOST}/x.mp4`]

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>()
}))

/** Every ask of a stand-in, as one line: what was asked, and with what. */
const asked = vi.hoisted(() => [] as string[])

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  const recorded = <F extends (...a: never[]) => unknown>(name: string, fn: F): F =>
    ((path: unknown, ...rest: unknown[]) => {
      asked.push(`${name} ${String(path)}`)
      if (String(path).includes('attacker.example')) return Promise.reject(new Error('ENOENT (not passed on)'))
      return (fn as unknown as (...a: unknown[]) => unknown)(path, ...rest)
    }) as unknown as F
  return {
    ...real,
    access: recorded('access', real.access),
    stat: recorded('stat', real.stat),
    lstat: recorded('lstat', real.lstat),
    open: recorded('open', real.open),
    readFile: recorded('readFile', real.readFile)
  }
})

vi.mock('../src/main/sidecar/service', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/sidecar/service')>()
  return {
    ...real,
    getSidecar: () => ({
      request: async (method: string, params: unknown) => {
        asked.push(`helper ${method} ${JSON.stringify(params)}`)
        return { measures: [], words: [], language: 'en', durationMs: 0, model: 'x' }
      }
    })
  }
})

vi.mock('../src/main/separate', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/separate')>()
  return {
    ...real,
    separateStems: async (path: string) => {
      asked.push(`separateStems ${path}`)
      return { voice: '', instrumental: '' }
    }
  }
})

vi.mock('../src/main/ffmpeg/probe', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/probe')>()
  return {
    ...real,
    probeMany: async (paths: string[]) => {
      asked.push(`probeMany ${paths.join(' ')}`)
      return { ok: [], failed: [{ path: paths[0], error: 'not probed here' }] }
    },
    probeWithClock: async (path: string) => {
      asked.push(`probeWithClock ${path}`)
      throw new Error('not probed here')
    }
  }
})

vi.mock('../src/main/assets/place', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/assets/place')>()
  return {
    ...real,
    preparePlaceableFile: async (file: string) => {
      asked.push(`preparePlaceableFile ${file}`)
      return file
    }
  }
})

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0',
    addRecentDocument: () => undefined
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler),
    on: () => undefined,
    removeHandler: () => undefined
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { showItemInFolder: () => undefined },
  systemPreferences: {}
}))

const scratch: string[] = []

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  asked.length = 0
  const dir = mkdtempSync(join(tmpdir(), 'forge-b5-helper-'))
  electron.userData = dir
  scratch.push(dir)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function handler(channel: string): Promise<(payload?: unknown) => Promise<unknown>> {
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const handle = electron.handlers.get(channel)
  if (!handle) throw new Error(`no handler for ${channel}`)
  return async (payload?: unknown) => handle({}, payload)
}

/*
 * An ask that would reach the host: the host's name straight after a share's
 * two separators (escaped or not, as in the helper's JSON) or an address's
 * `name://`. A made-up name that `assets:place` joined under the Library's
 * own folder (a relative path there) is a local file of an odd name, never a
 * contact, and does not match.
 */
const reachesHost = (line: string): boolean => /(^|[\s"])(\\{2,}|\/\/|[a-z]+:\/\/)attacker\.example/i.test(line)
const reachedHost = (): string[] => asked.filter(reachesHost)

/** The door that refuses a path that is not a full one with its own words first ("needs the file's full path"). */
const OWN_RELATIVE = new Set(['reframe:analyse'])

/** Each door, and the payload a press sends it with the path in it. */
const DOORS: [string, (path: string) => unknown][] = [
  ['audio:beats', (path) => ({ path, startMs: 0, endMs: 1000 })],
  ['audio:stems', (path) => ({ path })],
  ['asr:transcribe', (path) => ({ assetId: 'asset-1', path })],
  ['depth:layers', (path) => ({ assetId: 'asset-1', path })],
  ['assets:place', (path) => ({ file: path, fps: 30 })],
  ['reframe:analyse', (path) => ({ assetId: 'asset-1', path, width: 1920, height: 1080, clipIds: ['c1'] })]
]

describe('a press on a stranger’s file that is on a share or online (B5)', () => {
  for (const [channel, payload] of DOORS) {
    it(`${channel}: hands it to nothing, and says the file is not on this computer`, async () => {
      const handle = await handler(channel)
      for (const path of HOSTILE) {
        let error: unknown = null
        try {
          await handle(payload(path))
        } catch (err) {
          error = err
        }
        // A share's spelling this system reads as a full path is what reaches a host: that one is refused, plainly.
        if (!OWN_RELATIVE.has(channel) || isAbsolute(path)) {
          expect(error, `${channel} ${path}`).toBeInstanceOf(Error)
          expect((error as Error).message, `${channel} ${path}`).toBe(NOT_A_LOCAL_FILE)
          expect(plainError(error)).toBe(PLAIN_FILE_NOT_LOCAL)
        }
      }
      expect(reachedHost()).toEqual([])
      // On every system at least one spelling is a full path there, so each door's refusal is exercised.
      expect(HOSTILE.some((p) => !OWN_RELATIVE.has(channel) || isAbsolute(p))).toBe(true)
    })
  }

  it('vision:measure: measures the photos on this computer, and answers each other one as not here, unasked', async () => {
    const handle = await handler('vision:measure')
    const local = join(electron.userData, 'bride.jpg')
    const out = (await handle({ paths: [local, ...HOSTILE] })) as { measures: { path: string; error?: string }[]; keys: Record<string, unknown> }
    expect(reachedHost()).toEqual([])
    // The local photo still went to the helper: nothing the person owns is lost.
    expect(asked.some((a) => a.startsWith('helper ') && a.includes(JSON.stringify(local).slice(1, -1)))).toBe(true)
    for (const path of HOSTILE) {
      expect(out.measures).toContainEqual({ path, error: NOT_A_LOCAL_FILE })
      expect(Object.keys(out.keys)).not.toContain(path)
    }
  })

  it('vision:measure: with only such photos, the helper is not asked at all', async () => {
    const handle = await handler('vision:measure')
    const out = (await handle({ paths: HOSTILE })) as { measures: { path: string; error?: string }[] }
    expect(asked.filter((a) => a.startsWith('helper '))).toEqual([])
    expect(out.measures.map((m) => m.error)).toEqual(HOSTILE.map(() => NOT_A_LOCAL_FILE))
  })

  it('the share test itself catches a contact', () => {
    expect(reachesHost(`preparePlaceableFile //${HOST}/share/x.mp4`)).toBe(true)
    expect(reachesHost(`helper beats ${JSON.stringify({ path: HOSTILE[0] })}`)).toBe(true)
    expect(reachesHost(`probeMany https://${HOST}/x.mp4`)).toBe(true)
    expect(reachesHost(`probeMany /lib/assets/https:/${HOST}/x.mp4`)).toBe(false)
  })

  it('a file on this computer still goes through every door (nothing is lost)', async () => {
    const local = join(electron.userData, 'song.mp3')
    // reframe:analyse queues its job and reads the file later, off this call; its door is the request check.
    for (const [channel, payload] of DOORS.filter(([c]) => c !== 'reframe:analyse')) {
      asked.length = 0
      const handle = await handler(channel)
      try {
        await handle(payload(local))
      } catch {
        // The stand-ins answer with failures past the door; reaching them is the point.
      }
      expect(asked.some((a) => a.includes('song.mp3')), channel).toBe(true)
    }
    const { reframeRequest } = await import('../src/main/reframe/analyse')
    expect(reframeRequest({ assetId: 'a', path: local, width: 2, height: 2, clipIds: [] }).path).toBe(local)
  })
})
