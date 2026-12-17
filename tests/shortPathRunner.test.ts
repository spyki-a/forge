import { describe, expect, it, vi } from 'vitest'

/*
 * The fonts folder's short path (render/shortPath.ts): the REAL runner, with
 * execFile mocked, so the options cmd.exe is started with are pinned as they
 * reach node:child_process, not only as they are handed to an injected
 * runner (tests/shortPath.test.ts). Its own file: the mock of
 * node:child_process covers the whole file.
 */

const execs = vi.hoisted(() => ({ calls: [] as { file: string; args: string[]; options: Record<string, unknown> }[] }))

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const execFile = (file: string, args: string[], options: Record<string, unknown>, cb: (err: Error | null, stdout: string) => void): void => {
    execs.calls.push({ file, args, options })
    cb(new Error('not run here'), '')
  }
  return { ...real, default: { ...real, execFile }, execFile }
})

describe('windowsShortPath: the real runner starts cmd.exe hidden, bounded, in the folder', () => {
  it('passes cwd, windowsHide, the timeout and latin1 to execFile, and the folder nowhere else', async () => {
    const { windowsShortPath } = await import('../src/main/render/shortPath')
    const folder = '/no/such/Женя/fonts'
    expect(await windowsShortPath(folder, { env: { SystemRoot: 'C:\\WINDOWS' } })).toBeNull()
    expect(execs.calls).toEqual([
      {
        file: 'C:\\WINDOWS\\System32\\cmd.exe',
        args: ['/d', '/s', '/c', 'for %I in (.) do @echo %~sI'],
        options: { cwd: folder, windowsHide: true, timeout: 5000, encoding: 'latin1' }
      }
    ])
  })
})
