import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  exportFailure,
  plainError,
  PLAIN_DISK_FULL,
  PLAIN_ENGINE_FAILED,
  PLAIN_ERROR_SENTENCES,
  PLAIN_EXPORT_FAILED,
  PLAIN_EXPORT_NAME_IN_USE,
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_FILE_NOT_LOCAL,
  PLAIN_FILE_UNREADABLE,
  PLAIN_OUT_OF_MEMORY,
  PLAIN_TOO_MANY_PIECES,
  SOMETHING_WENT_WRONG
} from '@shared/errorText'
import { STDERR_TAIL, stderrTailOf } from '@shared/logText'
import type { Job } from '@shared/types'

/*
 * What a failed export says (Round 2, items 5 and 10).
 *
 * Every ffmpeg failure used to read "The video engine could not finish this.
 * Check that the files it uses are still in place", whatever the cause; a
 * raw line that slipped through ("Option loop not found.") was shown as it
 * was; and a timeline too long for Windows' command line read "Something went
 * wrong". `exportFailure` keeps a sentence that names a real cause, turns the
 * system's too-long refusal into its own sentence, and everything else into
 * the export's sentence, keeping ffmpeg's last lines for the log.
 */

const spawnMode = vi.hoisted(() => ({ mode: 'throw' as 'throw' | 'error' }))

vi.mock('node:child_process', () => ({
  spawn: () => {
    // Node puts the whole argv on an emitted spawn error as `spawnargs` (the person's media paths among it).
    const refusal = Object.assign(new Error('spawn ENAMETOOLONG'), { code: 'ENAMETOOLONG', errno: -4064, syscall: 'spawn', spawnargs: ['-i', '/Users/me/Bride 5pm.mp4'] })
    // CI run 37668502747 measured Windows throwing synchronously; the 'error' event is the other way Node can say it.
    if (spawnMode.mode === 'throw') throw refusal
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter & { setEncoding: () => void }; stderr: EventEmitter & { setEncoding: () => void } }
    child.stdout = Object.assign(new EventEmitter(), { setEncoding: () => undefined })
    child.stderr = Object.assign(new EventEmitter(), { setEncoding: () => undefined })
    setImmediate(() => child.emit('error', refusal))
    return child
  }
}))

function ffmpegFailure(message: string, tail: string[] = ['a', 'b']): Error {
  const err = new Error(message)
  Object.defineProperty(err, STDERR_TAIL, { value: tail, enumerable: false })
  return err
}

class CancelledError extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'CancelledError'
  }
}

describe('exportFailure', () => {
  it('turns a failure with no cause it can name into the export’s own sentence', () => {
    for (const raw of [
      'ffmpeg exited with code 1',
      'Conversion failed!',
      '[libx264 @ 0x7f8a1c] broken ffmpeg default settings detected',
      'Option loop not found.',
      'spawn EINVAL',
      PLAIN_ENGINE_FAILED,
      'This export is missing its render settings'
    ]) {
      const out = exportFailure(new Error(raw)) as Error
      expect(out.message, raw).toBe(PLAIN_EXPORT_FAILED)
      expect(plainError(out), raw).toBe(PLAIN_EXPORT_FAILED)
      expect((out as Error & { cause?: unknown }).cause, 'the original kept for the log').toBeInstanceOf(Error)
    }
    expect((exportFailure('a string thrown') as Error).message).toBe(PLAIN_EXPORT_FAILED)
  })

  it('keeps a failure whose plain sentence names a real cause, as it was', () => {
    const cases: [string, string][] = [
      ["[concat @ 0x1] Impossible to open '/Users/me/a.mp4': No such file or directory", PLAIN_FILE_GONE],
      ['/Users/me/Final.mp4: Permission denied', PLAIN_FILE_LOCKED],
      ['moov atom not found', PLAIN_FILE_UNREADABLE],
      ['ENOSPC: no space left on device, write', PLAIN_DISK_FULL],
      // ffmpeg with no memory left, as it said so (tests/integration/exportParts.int.test.ts), among the lines around it.
      ['Error while filtering: Cannot allocate memory\nFailed to inject frame into filter network: Cannot allocate memory\nError while processing the decoded data for stream #1:0', PLAIN_OUT_OF_MEMORY],
      ['/Users/me/a.mp4: Cannot allocate memory', PLAIN_OUT_OF_MEMORY],
      [PLAIN_FILE_NOT_LOCAL, PLAIN_FILE_NOT_LOCAL],
      [PLAIN_TOO_MANY_PIECES, PLAIN_TOO_MANY_PIECES]
    ]
    for (const [raw, plain] of cases) {
      const err = ffmpegFailure(raw)
      expect(exportFailure(err), raw).toBe(err)
      expect(plainError(exportFailure(err)), raw).toBe(plain)
    }
  })

  it('a cancel comes back as it is', () => {
    const cancel = new CancelledError()
    expect(exportFailure(cancel)).toBe(cancel)
  })

  it('a command line the system would not start reads as too many pieces, on the error or its cause', () => {
    const thrown = Object.assign(new Error('spawn ENAMETOOLONG'), { code: 'ENAMETOOLONG' })
    expect((exportFailure(thrown) as Error).message).toBe(PLAIN_TOO_MANY_PIECES)
    const posix = Object.assign(new Error('spawn E2BIG'), { code: 'E2BIG' })
    expect((exportFailure(posix) as Error).message).toBe(PLAIN_TOO_MANY_PIECES)
    const wrapped = new Error('Could not start ffmpeg: spawn ENAMETOOLONG', { cause: thrown })
    expect((exportFailure(wrapped) as Error).message).toBe(PLAIN_TOO_MANY_PIECES)
    // Without this, plainError alone gives the general sentence.
    expect(plainError(thrown)).toBe(SOMETHING_WENT_WRONG)
  })

  it('keeps ffmpeg’s last lines for the log, not enumerable, as run.ts left them', () => {
    const tail = Array.from({ length: 40 }, (_, i) => `line ${i}`)
    const out = exportFailure(ffmpegFailure('Conversion failed!', tail)) as Error
    expect(out.message).toBe(PLAIN_EXPORT_FAILED)
    expect(stderrTailOf(out)).toEqual(tail)
    expect(Object.keys(out)).not.toContain(STDERR_TAIL)
  })

  it('its sentences are plain sentences of the list, no longer than the longest', () => {
    for (const s of [PLAIN_EXPORT_FAILED, PLAIN_TOO_MANY_PIECES, PLAIN_EXPORT_NAME_IN_USE]) {
      expect(PLAIN_ERROR_SENTENCES as readonly string[]).toContain(s)
      expect(plainError(s)).toBe(s)
      expect(s.length).toBeLessThanOrEqual(147)
      expect(s).not.toMatch(/—|Forge/)
    }
  })
})

describe('the export queue stores the plain sentence', () => {
  async function failedJob(execute: () => { promise: Promise<void>; cancel: () => void }): Promise<Job> {
    const { JobQueue, withExportFailure } = await import('../src/main/queue')
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const queue = new JobQueue(withExportFailure(() => execute()), 1)
      const job = queue.add({ presetId: 'render', input: 'p', inputName: 'Final.mp4', output: '/o/Final.mp4', params: {} })
      for (let i = 0; i < 50 && !['failed', 'cancelled', 'done'].includes(queue.list()[0].status); i++) await new Promise((r) => setTimeout(r, 5))
      return queue.list().find((j) => j.id === job.id)!
    } finally {
      said.mockRestore()
    }
  }

  it('for a rejection and for a synchronous throw', async () => {
    const rejected = await failedJob(() => ({ promise: Promise.reject(ffmpegFailure('ffmpeg exited with code 1')), cancel: () => undefined }))
    expect(rejected.status).toBe('failed')
    expect(rejected.error).toBe(PLAIN_EXPORT_FAILED)
    const thrown = await failedJob(() => {
      throw new Error('Conversion failed!')
    })
    expect(thrown.status).toBe('failed')
    expect(thrown.error).toBe(PLAIN_EXPORT_FAILED)
    const gone = await failedJob(() => ({ promise: Promise.reject(new Error('/m/a.mp4: No such file or directory')), cancel: () => undefined }))
    expect(plainError(gone.error)).toBe(PLAIN_FILE_GONE)
    const cancelled = await failedJob(() => ({ promise: Promise.reject(new CancelledError()), cancel: () => undefined }))
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.error).toBeNull()
  })

  it('a too-long command line from the real runFfmpeg, thrown by spawn or emitted, reads as too many pieces', async () => {
    const { runFfmpeg } = await import('../src/main/ffmpeg/run')
    for (const mode of ['throw', 'error'] as const) {
      spawnMode.mode = mode
      const job = await failedJob(() => runFfmpeg({ args: ['-i', 'x'], durationMs: null, outputPath: null, onProgress: () => undefined }))
      expect(job.error, mode).toBe(PLAIN_TOO_MANY_PIECES)
      expect(plainError(job.error), mode).toBe(PLAIN_TOO_MANY_PIECES)
    }
  })

  it('a start that failed keeps only the system’s code, never the argv Node put on its error, so the log gets no path from it', async () => {
    const { runFfmpeg } = await import('../src/main/ffmpeg/run')
    const { inspect } = await import('node:util')
    spawnMode.mode = 'error'
    const err = await runFfmpeg({ args: ['-i', 'x'], durationMs: null, outputPath: null, onProgress: () => undefined }).promise.then(
      () => null,
      (e: unknown) => e
    )
    expect((err as { cause?: { code?: unknown } }).cause?.code).toBe('ENAMETOOLONG')
    // What log.ts writes is util.format of the error: the same as inspect.
    const logged = inspect(err, { depth: 10 })
    expect(logged).not.toContain('spawnargs')
    expect(logged).not.toContain('Bride 5pm')
  })

  it('the export queue in ipc.ts is the wrapped one', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const ipc = readFileSync(resolve(__dirname, '..', 'src/main/ipc.ts'), 'utf8')
    expect([...ipc.matchAll(/new JobQueue\(/g)].length).toBeGreaterThanOrEqual(1)
    expect([...ipc.matchAll(/withExportFailure\(/g)]).toHaveLength(1)
    const at = ipc.indexOf('const queue = new JobQueue(')
    expect(at).toBeGreaterThan(-1)
    const head = ipc.slice(at, ipc.indexOf('exportQueue = queue', at))
    expect(head).toMatch(/new JobQueue\(\s*\/\/[^\n]*\n\s*withExportFailure\(\(job, onProgress\) => \{/)
    expect(head).toContain('return startRender(options, onProgress)')
  })
})
