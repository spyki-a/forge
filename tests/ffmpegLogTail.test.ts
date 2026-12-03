import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { stderrTailOf } from '@shared/logText'

/*
 * A failed ffmpeg run carries the LAST 40 lines of its stderr for the log
 * (docs/BETA.md R11), while its message stays the 12-line tail it always was
 * (plainError and every match on the message read that). ffmpeg is faked: a
 * child that writes 60 lines to stderr and exits 1.
 */

const fake = vi.hoisted(() => ({ lines: 60, code: 1 as number | null }))

vi.mock('node:child_process', () => ({
  spawn: () => {
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter & { setEncoding: () => void }
      stderr: EventEmitter & { setEncoding: () => void }
      pid: number
      killed: boolean
      kill: () => void
    }
    child.stdout = Object.assign(new EventEmitter(), { setEncoding: () => undefined })
    child.stderr = Object.assign(new EventEmitter(), { setEncoding: () => undefined })
    child.pid = 4242
    child.killed = false
    child.kill = () => undefined
    setImmediate(() => {
      const text = Array.from({ length: fake.lines }, (_, i) => `line ${i + 1}`).join('\n') + '\n'
      // In pieces that do not end at a line, as a pipe hands them over.
      child.stderr.emit('data', text.slice(0, 7))
      child.stderr.emit('data', text.slice(7))
      child.emit('close', fake.code)
    })
    return child
  }
}))

describe("a failed run's stderr for the log", () => {
  it('carries the last 40 lines, and its message is the last 12 as before', async () => {
    fake.lines = 60
    fake.code = 1
    const { runFfmpeg, FFMPEG_LOG_TAIL_LINES } = await import('../src/main/ffmpeg/run')
    expect(FFMPEG_LOG_TAIL_LINES).toBe(40)
    const err = await runFfmpeg({ args: ['-i', 'x'], durationMs: null, outputPath: null, onProgress: () => undefined }).promise.then(
      () => null,
      (e: unknown) => e
    )
    expect(err).toBeInstanceOf(Error)
    const tail = stderrTailOf(err)
    expect(tail).toHaveLength(40)
    expect(tail[0]).toBe('line 21')
    expect(tail[39]).toBe('line 60')
    expect((err as Error).message).toBe(Array.from({ length: 12 }, (_, i) => `line ${i + 49}`).join('\n'))
    // Not enumerable: the error compares and prints as it did.
    expect(Object.keys(err as object)).not.toContain('stderrTail')
  })

  it('carries fewer when ffmpeg wrote fewer', async () => {
    fake.lines = 3
    const { runFfmpeg } = await import('../src/main/ffmpeg/run')
    const err = await runFfmpeg({ args: [], durationMs: null, outputPath: null, onProgress: () => undefined }).promise.catch((e: unknown) => e)
    expect(stderrTailOf(err)).toEqual(['line 1', 'line 2', 'line 3'])
  })
})
