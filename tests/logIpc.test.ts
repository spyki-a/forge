import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STDERR_TAIL } from '@shared/logText'
import { logIpcFailures, wrapHandler } from '../src/main/log'

/*
 * Every failed channel of the page's lands in the log (docs/BETA.md R11), and
 * the wrapper that writes it changes nothing the page sees: the same answer,
 * the same thrown value, a sync throw still sync. Then the wiring: main wraps
 * ipcMain.handle before registerIpc registers a single handler. And a job's
 * end, with a failed ffmpeg run's last stderr lines.
 */

const root = join(__dirname, '..')

/**
 * What Electron 44 does with a handler's result (lib/browser/ipc-main-impl:
 * `await Promise.resolve(fn(event, ...args))` inside a try, the reply or the
 * thrown value sent to the page): the page's invoke() settles with this.
 */
async function invoke(listener: (event: unknown, ...args: unknown[]) => unknown, ...args: unknown[]): Promise<{ ok: true; value: unknown } | { ok: false; thrown: unknown }> {
  try {
    return { ok: true, value: await Promise.resolve(listener({ sender: null }, ...args)) }
  } catch (thrown) {
    return { ok: false, thrown }
  }
}

describe('the logging wrapper changes no answer and no thrown error', () => {
  const answer = { files: ['a.mp4'] }
  const error = new Error('That is not a link this app read')
  class NotAProject extends Error {
    code = 'E_NOT_A_PROJECT'
    constructor() {
      super('That is not a project')
      this.name = 'NotAProject'
    }
  }
  const coded = new NotAProject()
  const handlers: Record<string, (event: unknown, ...args: unknown[]) => unknown> = {
    returns: (_e, x) => ({ ...answer, x }),
    returnsSame: () => answer,
    resolves: async () => answer,
    throwsError: () => {
      throw error
    },
    throwsString: () => {
      throw 'a plain string'
    },
    rejects: () => Promise.reject(error),
    throwsCodedError: () => {
      throw coded
    },
    throwsBeforeAwait: async () => {
      throw error
    }
  }

  for (const [name, handler] of Object.entries(handlers)) {
    it(`${name}: the page gets exactly what it got before`, async () => {
      const lines: string[] = []
      const wrapped = wrapHandler(`test:${name}`, handler, (level, source, message) => void lines.push(`${level} ${source} ${message}`))
      const before = await invoke(handler, 7)
      const after = await invoke(wrapped, 7)
      expect(after).toEqual(before)
      if (before.ok && after.ok && name === 'returnsSame') expect(after.value).toBe(answer)
      if (!before.ok && !after.ok) {
        // The very same value thrown: not a copy, not a wrapped Error.
        expect(after.thrown).toBe(before.thrown)
        expect(lines).toHaveLength(1)
        expect(lines[0]).toBe(`error ipc test:${name} failed: ${name === 'throwsString' ? 'a plain string' : name === 'throwsCodedError' ? coded.message : error.message}`)
      } else {
        expect(lines).toEqual([])
      }
    })
  }

  it('keeps a sync throw sync and a sync answer sync', () => {
    const write = vi.fn()
    expect(() => wrapHandler('c', handlers.throwsError, write)({})).toThrow(error)
    expect(wrapHandler('c', handlers.returnsSame, write)({})).toBe(answer)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('still answers the page when the log itself throws', async () => {
    const wrapped = wrapHandler('c', handlers.rejects, () => {
      throw new Error('disk on fire')
    })
    const out = await invoke(wrapped)
    expect(out).toEqual({ ok: false, thrown: error })
  })

  it('wraps every handler registered after logIpcFailures, under its own channel, once', async () => {
    const registered = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
    const ipc = {
      handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void {
        registered.set(channel, listener)
      }
    }
    const lines: string[] = []
    const write = (_l: string, _s: string, m: string): void => void lines.push(m)
    logIpcFailures(ipc, write)
    logIpcFailures(ipc, write)
    ipc.handle('project:open', handlers.throwsError)
    ipc.handle('jobs:list', handlers.returnsSame)
    expect([...registered.keys()]).toEqual(['project:open', 'jobs:list'])
    expect(await invoke(registered.get('jobs:list')!)).toEqual({ ok: true, value: answer })
    expect(await invoke(registered.get('project:open')!)).toEqual({ ok: false, thrown: error })
    // Once: a second wrap would write the line twice.
    expect(lines).toEqual([`project:open failed: ${error.message}`])
  })
})

describe("main's wiring of the log", () => {
  const index = readFileSync(join(root, 'src/main/index.ts'), 'utf8')
  const ipc = readFileSync(join(root, 'src/main/ipc.ts'), 'utf8')

  it('wraps ipcMain.handle at module level, before registerIpc registers any handler', () => {
    const wraps = [...index.matchAll(/logIpcFailures\(ipcMain\)/g)]
    expect(wraps).toHaveLength(1)
    const ready = index.indexOf('app.whenReady().then(() => {')
    const registers = [...index.matchAll(/registerIpc\(/g)]
    expect(registers).toHaveLength(1)
    expect(wraps[0].index!).toBeLessThan(ready)
    expect(registers[0].index!).toBeGreaterThan(ready)
  })

  it('every handler of the page is registered inside registerIpc, through ipcMain.handle (counted)', () => {
    const files = (function list(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? list(path) : /\.ts$/.test(name) ? [path] : []
      })
    })(join(root, 'src/main'))
    // Comments blanked to their length (positions kept): a comment that names ipcMain.handle registers nothing.
    const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length)).replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length))
    const sites = files.flatMap((file) =>
      [...code(readFileSync(file, 'utf8')).matchAll(/ipcMain\.handle(?:Once)?\b/g)].map((m) => ({ file: file.slice(root.length + 1).split('\\').join('/'), index: m.index! }))
    )
    // 81 on 2026-12-03; more is fine, they are covered alike. None at all would mean the scan matched nothing.
    expect(sites.length).toBeGreaterThanOrEqual(81)
    const start = ipc.indexOf('export function registerIpc(')
    expect(start).toBeGreaterThan(0)
    for (const site of sites) {
      expect(site.file, `${site.file} at ${site.index}`).toBe('src/main/ipc.ts')
      expect(site.index, `ipc.ts at ${site.index}`).toBeGreaterThan(start)
    }
    // handleOnce is not wrapped; none is used.
    expect(ipc).not.toMatch(/ipcMain\.handleOnce/)
  })

  it("starts the log first, catches main's console and the fatal events by listening only, and flushes on quit", () => {
    const init = index.indexOf('initLog({ dir: join(app.getPath(\'userData\'), LOG_FOLDER), home: homedir(), secrets: () => [...savedKeys(), ...(phone?.keys() ?? [])] })')
    expect(init).toBeGreaterThan(0)
    // Asked at every line, from the first: a `const` made further down would throw in there, and a throw drops the lines.
    const phone = index.indexOf('let phone: Phone | null = null')
    expect(phone).toBeGreaterThan(0)
    expect(phone).toBeLessThan(init)
    for (const call of ['captureConsole(console)', 'logIpcFailures(ipcMain)', "process.on('uncaughtExceptionMonitor'", "process.on('warning'", "app.on('will-quit', () => flushLog())"]) {
      const at = index.indexOf(call)
      expect(at, call).toBeGreaterThan(init)
    }
    // Listening only: a handler of its own would turn off Electron's dialog and Node's crash.
    expect(index).not.toMatch(/process\.on\('uncaughtException'/)
    expect(index).not.toMatch(/process\.on\('unhandledRejection'/)
    expect(index).toMatch(/webContents\.on\('console-message', \(details\) => pageConsoleLine\(details\)\)/)
  })

  it("writes the line now, before each error dialog blocks main (every showErrorBox, counted)", () => {
    const boxes = [...index.matchAll(/dialog\.showErrorBox\(/g)]
    expect(boxes).toHaveLength(3)
    for (const box of boxes) {
      const before = index.slice(0, box.index!).trimEnd()
      expect(before.endsWith('flushLog()'), `showErrorBox at ${box.index}`).toBe(true)
    }
  })

  it("main's console.error and console.warn sites start with the app's own words (counted: a new one is a conscious change)", () => {
    const files = (function list(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? list(path) : /\.ts$/.test(name) ? [path] : []
      })
    })(join(root, 'src/main'))
    const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length)).replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length))
    const sites = files.flatMap((file) =>
      [...code(readFileSync(file, 'utf8')).matchAll(/console\.(?:error|warn)\(([^\n]{0,24})/g)].map((m) => ({ file: file.slice(root.length + 1).split('\\').join('/'), first: m[1] }))
    )
    // 16 on 2026-12-03. Each is read for the person's words in the R11 record; a new site must be read too, then counted here.
    // 17 on 2026-12-17: render/renderJob.ts's warning that the fonts folder has no plain short name (no path, nothing of the project).
    // 18 on 2026-12-25: split.ts's cause of a failed split, in the AI helper's words, which name no media file (tests/splitIpc.test.ts).
    // 19 on 2026-12-25: render/mixLoudness.ts's loudness that could not be measured (one fixed sentence: ffmpeg's own words name the person's files).
    // 20 on 2026-12-25: render/evenSound.ts's sound that could not be written out in one shape (one fixed sentence, for the same reason).
    // 22 on 2026-12-26: cutouts.ts's picture that could not be cut out, and one that could not be printed (fixed sentences: the helper's words, and sharp's, name the file).
    // 23 on 2026-12-27: render/renderJob.ts's count of the props' sounds this copy of the app does not have (a number; no file is named).
    // 25 on 2026-12-27: cutouts.ts's video that could not be read, and one that nobody could be cut out of (fixed sentences, for the reason of 2026-12-26).
    expect(sites, JSON.stringify(sites)).toHaveLength(25)
    for (const site of sites) {
      // The first argument is the app's own literal words (a quote, or a template that does not open with a value).
      expect(site.first, site.file).toMatch(/^(?:'[^']|`(?!\$\{))/)
    }
  })

  it('Help > Show Logs reveals the file through main itself, and is not a channel', () => {
    const menu = readFileSync(join(root, 'src/main/menu.ts'), 'utf8')
    expect(menu).toMatch(/\{ label: 'Show Logs', click: showLogs \}/)
    expect(menu).toMatch(/const file = ensureLogFile\(\)\n\s+if \(file\) shell\.showItemInFolder\(file\)/)
    const preload = readFileSync(join(root, 'src/preload/index.ts'), 'utf8')
    expect(preload).not.toMatch(/showLogs|ensureLogFile|'logs:/)
  })
})

describe("a job's end in the log", () => {
  const made: string[] = []
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  async function queueWithLog(): Promise<{ queue: typeof import('../src/main/queue'); read: () => string }> {
    vi.resetModules()
    const log = await import('../src/main/log')
    const dir = mkdtempSync(join(tmpdir(), 'forge-joblog-'))
    made.push(dir)
    log.initLog({ dir, home: '', secrets: () => [] })
    const queue = await import('../src/main/queue')
    return {
      queue,
      read: () => {
        log.flushLog()
        try {
          return readFileSync(join(dir, 'main.log'), 'utf8')
        } catch {
          return ''
        }
      }
    }
  }

  function settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 20))
  }

  it("writes a failed render's kind and ffmpeg's last lines, each on a line", async () => {
    const { queue, read } = await queueWithLog()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const tail = Array.from({ length: 40 }, (_, i) => `stderr line ${i + 1}`)
    const failure = new Error('short message')
    Object.defineProperty(failure, STDERR_TAIL, { value: tail, enumerable: false })
    const q = new queue.JobQueue(() => ({ promise: Promise.reject(failure), cancel: () => undefined }), 1)
    q.add({ presetId: 'render', input: '/Users/jane/a.mov', inputName: 'Bride 5:30pm', output: '/x', params: {} })
    await settle()
    const text = read()
    expect(text).toMatch(/ error export render job failed after \d+\.\d s; ffmpeg's last 40 lines follow\n/)
    expect(text).toContain(' error export ffmpeg: stderr line 1\n')
    expect(text).toContain(' error export ffmpeg: stderr line 40\n')
    // Never the job's input or its name.
    expect(text).not.toContain('Bride')
    expect(text).not.toContain('/Users/jane/a.mov')
  })

  it('writes one line for a job done, and nothing of its own for a cancel', async () => {
    const { queue, read } = await queueWithLog()
    const q = new queue.JobQueue(() => ({ promise: Promise.resolve(), cancel: () => undefined }), 1)
    q.add({ presetId: 'render', input: '', inputName: '', output: '', params: {} })
    await settle()
    const cancelling = new queue.JobQueue(() => {
      const e = new Error('Cancelled')
      e.name = 'CancelledError'
      return { promise: Promise.reject(e), cancel: () => undefined }
    }, 1)
    cancelling.add({ presetId: 'ingest', input: '', inputName: '', output: '', params: {} })
    await settle()
    const lines = read().trim().split('\n')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/ info export render job done in \d+\.\d s$/)
  })
})

describe('who writes to the log, and what', () => {
  it('only the known places call writeLog, so a new caller is a conscious change (and none hands it the work\'s words)', () => {
    const files = (function list(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? list(path) : /\.tsx?$/.test(name) ? [path] : []
      })
    })(join(root, 'src'))
    const callers = new Set(
      files.filter((file) => /\bwriteLog\(/.test(readFileSync(file, 'utf8'))).map((file) => file.slice(root.length + 1).split('\\').join('/'))
    )
    // renderJob's one line is numbers only: tests/exportInParts.test.ts reads it whole.
    const allowed = new Set(['src/main/log.ts', 'src/main/index.ts', 'src/main/queue.ts', 'src/main/render/renderJob.ts', 'src/main/sidecar/service.ts'])
    for (const caller of callers) expect(allowed.has(caller), caller).toBe(true)
    // The renderer never writes the file: its lines arrive only through the console-message event.
    for (const caller of callers) expect(caller.startsWith('src/renderer/')).toBe(false)
    expect(readFileSync(join(root, 'src/main/render/renderJob.ts'), 'utf8').match(/\bwriteLog\(/g)).toHaveLength(1)
  })

  it("writes the AI helper's start, ready, stop, giving up and a stop asked for, naming no folder", () => {
    const service = readFileSync(join(root, 'src/main/sidecar/service.ts'), 'utf8')
    const calls = [...service.matchAll(/writeLog\(([^\n]*)\)\n/g)].map((m) => m[1])
    for (const words of ['the AI helper started', 'the AI helper is ready', 'the AI helper stopped (', 'the AI helper kept stopping', 'stopping the AI helper']) {
      expect(calls.some((c) => c.includes(words)), words).toBe(true)
    }
    for (const call of calls) expect(call).not.toMatch(/\.python\b|\.root\b|cwd|sidecarDir/)
  })
})
