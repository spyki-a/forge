import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyProject } from '@shared/timeline'
import { FILES_CHANNELS, type AppFilesSizes, type ClearAnswer } from '@shared/appFiles'
import { KEPT_FILES, WORKING, put, snapshot, touchAll } from './fixtures/appFolder'

/*
 * The files 3dit made, through main's real channels (ipc.ts registerIpc, as
 * tests/updateIpc.test.ts runs it): what a page sends with a Clear is not
 * read, and the real render:start and moments:frames hold a Clear off, with
 * the render and the pull stood in so that a case can stand in the middle of
 * one. What Clear takes: tests/appFiles.test.ts.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  revealed: [] as string[]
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
  shell: { showItemInFolder: (path: string) => electron.revealed.push(path) },
  systemPreferences: {},
  clipboard: { writeText: async () => undefined }
}))

/** Each render and each pull that began, ended by the test, and whether the working files were still there as it did. */
const work = vi.hoisted(() => ({ renders: [] as (() => void)[], pulls: [] as (() => void)[], met: [] as boolean[], files: (): boolean => false }))
vi.mock('../src/main/render/renderJob', async (original) => ({
  ...(await original<typeof import('../src/main/render/renderJob')>()),
  startRender: () => {
    let end = (): void => undefined
    const promise = new Promise<void>((done) => (end = done))
    work.renders.push(end)
    work.met.push(work.files())
    return { promise, cancel: () => undefined }
  }
}))
vi.mock('../src/main/render/momentFrames', () => ({
  extractMomentFrames: () =>
    new Promise((done) => {
      work.pulls.push(() => done({ dir: '', files: [], width: 0, height: 0 }))
      work.met.push(work.files())
    })
}))

const HOUR = 60 * 60 * 1000
const scratch: string[] = []
let person = ''
let lines = ''

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.revealed.length = 0
  work.renders.length = 0
  work.pulls.length = 0
  work.met.length = 0
  work.files = () => WORKING.some((name) => existsSync(join(electron.userData, name)))
  const dir = mkdtempSync(join(tmpdir(), 'forge-files-ipc-'))
  scratch.push(dir)
  // The masks' list goes to the helper's cache when it is named (maskTags.ts), never to this computer's own.
  vi.stubEnv('FORGE_CACHE_DIR', join(dir, 'cache'))
  electron.userData = join(dir, 'Bride 5.30pm')
  person = join(dir, 'person')
  mkdirSync(electron.userData)
  put(person, ['00001.png', '0123456789abcdef01234567.trf'])
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

type Call = (channel: string, ...args: unknown[]) => Promise<unknown>
/** Main's channels over a folder with one of everything in it, an hour old: the launch's own sweeps, which run beside these cases, take nothing under thirty days. */
async function channels(): Promise<Call> {
  put(electron.userData, [...KEPT_FILES, ...WORKING])
  symlinkSync(person, join(electron.userData, 'moments', 'aaaaaaaaaaaaaaaaaaaaaaaa'), process.platform === 'win32' ? 'junction' : 'dir')
  touchAll(electron.userData, HOUR)
  const log = await import('../src/main/log')
  log.initLog({ dir: join(scratch.at(-1)!, 'logs'), home: '/Users/nobody', secrets: () => [] })
  // As main's index.ts has them: a console line and a channel that fails each have their line.
  for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation((...words) => log.writeLog(level, 'app', words.map(String).join(' ')))
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const read = async (): Promise<void> => {
    log.flushLog()
    try {
      lines = readFileSync(join(scratch.at(-1)!, 'logs', 'main.log'), 'utf8')
    } catch {
      lines = ''
    }
  }
  return async (channel, ...args) => {
    try {
      return await log.wrapHandler(channel, electron.handlers.get(channel)! as never)({} as never, ...args)
    } finally {
      await read()
    }
  }
}
const clear = (call: Call, ...args: unknown[]): Promise<ClearAnswer> => call(FILES_CHANNELS.clear, ...args) as Promise<ClearAnswer>
const start = (call: Call): Promise<unknown> =>
  call('render:start', { project: emptyProject('Bride 5.30pm'), outputPath: join(person, 'out.mp4'), exportId: 'abcdef012345' })
const pull = (call: Call): Promise<unknown> =>
  call('moments:frames', { path: join(person, 'a.mp4'), inPoint: 0, duration: 30, first: 0, count: 4, fps: 30, size: { width: 160, height: 90 }, maxEdge: 960 })

describe('what the page sends', () => {
  it('a Clear takes the working files and nothing else, whatever is sent with it', async () => {
    const call = await channels()
    const before = snapshot(electron.userData)
    const other = snapshot(person)
    const answer = await clear(
      call,
      { userData: person, path: person, folder: '../person', folders: ['stems', 'voiceover'], maxAgeMs: 0, now: Date.now() + 1000 * HOUR, force: true },
      person,
      ['autosave']
    )
    expect(answer.kind).toBe('cleared')
    const gone = Object.keys(before).filter((name) => !(name in snapshot(electron.userData)))
    expect(gone.filter((name) => !name.endsWith('/')).sort()).toEqual([...WORKING].sort())
    for (const name of gone) delete before[name]
    expect(snapshot(electron.userData)).toEqual(before)
    expect(snapshot(person)).toEqual(other)
  })

  it('the sizes are of the app’s own folder, whatever is sent with the ask, and nothing is touched', async () => {
    const call = await channels()
    const before = snapshot(electron.userData)
    const sizes = (await call(FILES_CHANNELS.measure, { userData: person })) as AppFilesSizes
    expect(sizes.kept.downloads.folder).toBe(join(electron.userData, 'downloads'))
    expect(sizes.working.bytes).toBeGreaterThan(0)
    expect(sizes.working.free).toBe(sizes.working.bytes)
    expect(snapshot(electron.userData)).toEqual(before)
  })

  it('a row’s folder is one that Show in Finder opens', async () => {
    const call = await channels()
    const { kept } = (await call(FILES_CHANNELS.measure)) as AppFilesSizes
    await call('shell:reveal', kept.split.folder)
    expect(electron.revealed).toEqual([join(electron.userData, 'stems')])
  })

  it('writes no line in the log: not a path, not a size', async () => {
    const call = await channels()
    await call(FILES_CHANNELS.measure)
    await clear(call)
    expect(lines).not.toMatch(/files|clear|Bride|steady|moments/i)
    // The log was on: a refused preview has its line.
    await expect(call('moments:frames', { path: '//host/share/a.mp4' })).rejects.toThrow()
    expect(lines).toContain('moments:frames')
  })
})

describe('an export and a preview', () => {
  it('nothing goes from the moment an export is asked for until it has ended, one that waits behind another too', async () => {
    const call = await channels()
    // The two folders alone: an export writes for itself in others.
    const working = (): unknown => [snapshot(join(electron.userData, 'steady')), snapshot(join(electron.userData, 'moments'))]
    const before = working()
    const starting = start(call)
    // Not in the queue yet: its start still reads the catalogue, the captions and the folders.
    expect(work.renders).toHaveLength(0)
    expect(await clear(call)).toEqual({ kind: 'busy', with: 'export' })
    await starting
    expect(work.renders).toHaveLength(1)
    expect(await clear(call)).toEqual({ kind: 'busy', with: 'export' })
    const second = call('render:start', { project: emptyProject(), outputPath: join(person, 'out 2.mp4'), exportId: 'abcdef012346' })
    await second
    work.renders[0]()
    await vi.waitFor(() => expect(work.renders).toHaveLength(2))
    expect(await clear(call)).toEqual({ kind: 'busy', with: 'export' })
    expect(working()).toEqual(before)
    work.renders[1]()
    await vi.waitFor(async () => expect((await clear(call)).kind).toBe('cleared'))
  })

  it('an export that is refused holds nothing after it', async () => {
    const call = await channels()
    await expect(call('render:start', { project: emptyProject(), outputPath: '//host/share/out.mp4', exportId: 'abcdef012345' })).rejects.toThrow()
    await expect(call('moments:frames', { path: '//host/share/a.mp4' })).rejects.toThrow()
    expect((await clear(call)).kind).toBe('cleared')
  })

  it('nothing goes while a preview’s frames are on their way', async () => {
    const call = await channels()
    const before = snapshot(electron.userData)
    const pulling = pull(call)
    await vi.waitFor(() => expect([work.pulls.length, work.met]).toEqual([1, [true]]))
    expect(await clear(call)).toEqual({ kind: 'busy', with: 'preview' })
    expect(snapshot(electron.userData)).toEqual(before)
    work.pulls[0]()
    await pulling
    expect((await clear(call)).kind).toBe('cleared')
  })

  it('a preview and an export asked for during a Clear begin once it is through', async () => {
    const call = await channels()
    const clearing = clear(call)
    const pulling = pull(call)
    const starting = start(call)
    expect((await clearing).kind).toBe('cleared')
    await starting
    await vi.waitFor(() => expect([work.pulls.length, work.renders.length]).toEqual([1, 1]))
    // Each found them gone: neither began in the middle.
    expect(work.met).toEqual([false, false])
    for (const end of [...work.pulls, ...work.renders]) end()
    await pulling
  })
})
