import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, win32 } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { escapeFilterPath } from '@shared/captions/timeline'
import { needsShortPath, SHORT_PATH_ARGS, SHORT_PATH_TIMEOUT_MS, type ShortPathRunner, type ShortPathStat } from '../src/main/render/shortPath'

/** The real lookup: this file mocks the module's export for the job's tests below. */
const { windowsShortPath } = await vi.importActual<typeof import('../src/main/render/shortPath')>('../src/main/render/shortPath')

/*
 * The fonts folder by its Windows short (8.3) path (render/shortPath.ts): the
 * question, the lookup with its runner injected, and the export job that asks
 * it. The real cmd.exe is only on Windows; there the integration test
 * (tests/integration/nonLatinExport.int.test.ts) exports through it.
 */

/** Cyrillic and Greek, as the other tests of this fix use: outside Windows-1252. */
const NL = 'Женя Ωμέγα'

describe('needsShortPath: only on Windows, only for a folder with a character outside printable ASCII', () => {
  it('answers the truth table', () => {
    expect(needsShortPath(`C:\\Users\\${NL}\\AppData\\Roaming\\3dit\\assets\\library\\fonts`, 'win32')).toBe(true)
    expect(needsShortPath('C:\\Users\\café\\fonts', 'win32')).toBe(true)
    expect(needsShortPath('C:\\Users\\jane\\AppData\\Roaming\\3dit\\assets\\library\\fonts', 'win32')).toBe(false)
    // A space, a percent sign, a tilde, a bracket, an apostrophe: still printable ASCII.
    expect(needsShortPath("C:\\Users\\Jane O'Doe 100%\\RUNNER~1\\[fonts]", 'win32')).toBe(false)
    expect(needsShortPath(undefined, 'win32')).toBe(false)
    expect(needsShortPath('', 'win32')).toBe(false)
    for (const platform of ['darwin', 'linux'] as const) {
      expect(needsShortPath(`/Users/${NL}/Library/Application Support/3dit/assets/library/fonts`, platform), platform).toBe(false)
    }
  })
})

/** A runner that answers `stdout`, and keeps what it was called with. */
function answering(stdout: string): ShortPathRunner & { calls: { file: string; args: readonly string[]; options: unknown }[] } {
  const calls: { file: string; args: readonly string[]; options: unknown }[] = []
  const run = (async (file: string, args: readonly string[], options: unknown) => {
    calls.push({ file, args: [...args], options })
    return { stdout }
  }) as ShortPathRunner & { calls: typeof calls }
  run.calls = calls
  return run
}

describe('windowsShortPath: the lookup', () => {
  let temp = ''
  let folder = ''
  let link = ''
  let other = ''
  let file = ''
  beforeAll(() => {
    temp = mkdtempSync(join(tmpdir(), 'forge-short-'))
    folder = join(temp, NL, 'fonts')
    mkdirSync(folder, { recursive: true })
    // Another name for the SAME folder, ASCII: a symlink on the Mac, a junction on Windows (no privilege needed).
    link = join(temp, 'short')
    symlinkSync(folder, link, process.platform === 'win32' ? 'junction' : 'dir')
    other = join(temp, 'other')
    mkdirSync(other)
    file = join(temp, 'a-file')
    writeFileSync(file, 'x')
  })
  afterAll(() => rmSync(temp, { recursive: true, force: true }))

  it('runs cmd.exe by its absolute path under the system root, with exactly the measured arguments, in the folder', async () => {
    const cases: [NodeJS.ProcessEnv, string][] = [
      [{ SystemRoot: 'C:\\WINDOWS', windir: 'D:\\Other' }, 'C:\\WINDOWS\\System32\\cmd.exe'],
      [{ windir: 'D:\\Win' }, 'D:\\Win\\System32\\cmd.exe'],
      [{}, 'C:\\Windows\\System32\\cmd.exe']
    ]
    for (const [env, cmd] of cases) {
      const run = answering(`${link}\r\n`)
      await windowsShortPath(folder, { run, env })
      expect(run.calls, JSON.stringify(env)).toEqual([
        { file: cmd, args: ['/d', '/s', '/c', 'for %I in (.) do @echo %~sI'], options: { cwd: folder, windowsHide: true, timeout: 5000 } }
      ])
      // The folder is only the working folder: nowhere in the command or its arguments.
      expect(run.calls[0].file.includes(NL)).toBe(false)
      for (const arg of run.calls[0].args) expect(arg.includes(NL) || arg.includes(folder), arg).toBe(false)
    }
    expect(SHORT_PATH_ARGS).toEqual(['/d', '/s', '/c', 'for %I in (.) do @echo %~sI'])
    expect(SHORT_PATH_TIMEOUT_MS).toBe(5000)
  })

  it('accepts an ASCII absolute answer that is the same folder', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${link}\r\n`) })).toBe(link)
  })

  it('several lines of output: the last non-empty one is the answer', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${other}\r\n${link}\r\n\r\n  \r\n`) })).toBe(link)
    // And the other way round: the last line is another folder, refused.
    expect(await windowsShortPath(folder, { run: answering(`${link}\r\n${other}\r\n\r\n`) })).toBeNull()
  })

  it('refuses empty output', async () => {
    expect(await windowsShortPath(folder, { run: answering('') })).toBeNull()
    expect(await windowsShortPath(folder, { run: answering('\r\n  \r\n') })).toBeNull()
  })

  it('refuses an answer with a question mark (a letter the console could not write), even one that names the folder', async () => {
    if (process.platform === 'win32') {
      // '?' cannot be in a name here: the shape CI read on the D: drive.
      expect(await windowsShortPath(folder, { run: answering(`${temp}\\????? ?????\\fonts\r\n`) })).toBeNull()
      return
    }
    // On the Mac a name may hold '?': another name for the same folder, so only the '?' refuses it.
    const questioned = join(temp, 'sh?rt')
    symlinkSync(folder, questioned, 'dir')
    expect(await windowsShortPath(folder, { run: answering(`${questioned}\n`) })).toBeNull()
  })

  it('refuses an answer with a letter outside ASCII, even the folder itself', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${folder}\r\n`) })).toBeNull()
  })

  it('refuses a relative answer, even one that leads to the folder', async () => {
    const rel = relative(process.cwd(), link)
    // Across drives on Windows relative() answers an absolute path: a plain relative name then.
    const answer = win32.isAbsolute(rel) ? 'short' : rel
    expect(await windowsShortPath(folder, { run: answering(`${answer}\r\n`) })).toBeNull()
  })

  it('refuses another folder that exists (cmd.exe in the Windows folder after refusing a share)', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${other}\r\n`) })).toBeNull()
  })

  it('refuses a file', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${file}\r\n`) })).toBeNull()
  })

  it('refuses a path that is not there', async () => {
    expect(await windowsShortPath(folder, { run: answering(`${join(temp, 'gone')}\r\n`) })).toBeNull()
  })

  it('refuses a share or a path with no drive, and never stats it (a stat of a share reaches its host)', async () => {
    const statted: string[] = []
    // A stat that calls everything the same folder: only the path's shape can refuse here.
    const sameAlways: ShortPathStat = async (path) => {
      statted.push(path)
      return { isDirectory: () => true, dev: 1n, ino: 7n }
    }
    expect(await windowsShortPath(folder, { run: answering('C:\\Users\\JANEDO~1\\fonts\r\n'), stat: sameAlways })).toBe('C:\\Users\\JANEDO~1\\fonts')
    statted.length = 0
    for (const answer of ['\\\\host\\share\\fonts', '\\\\?\\UNC\\host\\share', '//host/share/fonts', '\\fonts']) {
      expect(await windowsShortPath(folder, { run: answering(`${answer}\r\n`), stat: sameAlways }), answer).toBeNull()
    }
    expect(statted, 'no stat of a share').toEqual([])
  })

  it('the identity check: one volume AND one file id, not zero, both folders', async () => {
    const SHORT = 'C:\\Users\\JANEDO~1\\fonts'
    const statOf =
      (answer: { dir?: boolean; dev: bigint; ino: bigint }, given: { dev: bigint; ino: bigint } = { dev: 1n, ino: 7n }): ShortPathStat =>
      async (path) =>
        path === SHORT ? { isDirectory: () => answer.dir ?? true, dev: answer.dev, ino: answer.ino } : { isDirectory: () => true, ...given }
    const ask = (s: ShortPathStat): Promise<string | null> => windowsShortPath(folder, { run: answering(`${SHORT}\r\n`), stat: s })
    // The control: the same volume and file id is accepted.
    expect(await ask(statOf({ dev: 1n, ino: 7n }))).toBe(SHORT)
    expect(await ask(statOf({ dev: 2n, ino: 7n })), 'the same file id on another volume').toBeNull()
    expect(await ask(statOf({ dev: 1n, ino: 8n })), 'another file id on the same volume').toBeNull()
    expect(await ask(statOf({ dev: 1n, ino: 0n }, { dev: 1n, ino: 0n })), 'a file id of zero on both').toBeNull()
    expect(await ask(statOf({ dir: false, dev: 1n, ino: 7n })), 'the answer is not a folder').toBeNull()
  })

  it('never throws: the runner failing is null', async () => {
    const throwing: ShortPathRunner = async () => {
      throw new Error('spawn C:\\Windows\\System32\\cmd.exe ENOENT')
    }
    expect(await windowsShortPath(folder, { run: throwing })).toBeNull()
    const syncThrow: ShortPathRunner = () => {
      throw new Error('EINVAL')
    }
    expect(await windowsShortPath(folder, { run: syncThrow })).toBeNull()
  })

  it('never throws: the runner timing out is null', async () => {
    // What execFile hands over when its timeout kills the child.
    const timedOut: ShortPathRunner = () => Promise.reject(Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGTERM', code: null }))
    expect(await windowsShortPath(folder, { run: timedOut })).toBeNull()
  })
})

/* -------------------------------------------------------------------- the job */

const spawned = vi.hoisted(() => ({
  calls: [] as { script: string }[],
  lookups: [] as string[],
  answer: null as string | null,
  /** When set, the lookup waits for this before it answers. */
  gate: null as Promise<void> | null
}))

vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { readFileSync: read, writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (options: { args: string[] }) => {
      const script = options.args[options.args.indexOf('-filter_complex_script') + 1]
      spawned.calls.push({ script: read(script, 'utf8') })
      write(options.args[options.args.length - 1], 'NEW')
      return { promise: Promise.resolve(), cancel: () => undefined }
    }
  }
})

vi.mock('../src/main/render/shortPath', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/render/shortPath')>()
  return {
    ...real,
    windowsShortPath: async (folder: string) => {
      spawned.lookups.push(folder)
      if (spawned.gate) await spawned.gate
      return spawned.answer
    }
  }
})

describe('the export job hands libass the short path on Windows', () => {
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const temp = mkdtempSync(join(tmpdir(), 'forge-short-job-'))
  const fonts = join(temp, NL, 'fonts')
  const plainFonts = join(temp, 'plain-fonts')
  const SHORT = 'C:\\Users\\JANEDO~1\\AppData\\Roaming\\3dit\\assets\\library\\fonts'
  const subtitles = join(temp, 'tmp', 'captions-x.ass')
  let n = 0
  beforeAll(() => {
    mkdirSync(fonts, { recursive: true })
    mkdirSync(plainFonts, { recursive: true })
    mkdirSync(join(temp, 'tmp'), { recursive: true })
    mkdirSync(join(temp, 'out'), { recursive: true })
    writeFileSync(subtitles, '[Script Info]\n')
  })
  afterAll(() => rmSync(temp, { recursive: true, force: true }))
  beforeEach(() => {
    spawned.calls.length = 0
    spawned.lookups.length = 0
    spawned.answer = null
    spawned.gate = null
  })
  afterEach(() => {
    Object.defineProperty(process, 'platform', realPlatform)
    vi.restoreAllMocks()
  })
  const onWindows = (): void => {
    Object.defineProperty(process, 'platform', { ...realPlatform, value: 'win32' })
  }

  const asset: MediaAsset = { id: 'v', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 300, width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: true, size: 0 }
  const clip: Clip = { id: 'a', assetId: 'v', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  // Loudness off, so the export is the job's one ffmpeg: the runs that measure the mix are tests/mixLoudness.test.ts's.
  const project: Project = { ...emptyProject(), settings: { ...emptyProject().settings, loudness: undefined }, assets: [asset], clips: [clip] }
  const out = (): string => join(temp, 'out', `Final-${++n}.mp4`)
  const fontsdirs = (script: string): string[] => [...script.matchAll(/fontsdir=/g)].map((m) => script.slice(m.index! + 'fontsdir='.length).split(':shaping')[0])

  it('a short path found: the graph names it, once, and not the folder as given; no line', async () => {
    onWindows()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    spawned.answer = SHORT
    const { startRender } = await import('../src/main/render/renderJob')
    await startRender({ project, outputPath: out(), tempDir: join(temp, 'tmp'), subtitlesPath: subtitles, fontsDir: fonts }, () => undefined).promise
    expect(spawned.lookups).toEqual([fonts])
    expect(spawned.calls).toHaveLength(1)
    const script = spawned.calls[0].script
    expect(fontsdirs(script)).toEqual([escapeFilterPath(SHORT)])
    expect(script).not.toContain(NL)
    expect(warned).not.toHaveBeenCalled()
  })

  it('no short path: the folder as given, and ONE line with none of the folder in it', async () => {
    onWindows()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    spawned.answer = null
    const { startRender } = await import('../src/main/render/renderJob')
    await startRender({ project, outputPath: out(), tempDir: join(temp, 'tmp'), subtitlesPath: subtitles, fontsDir: fonts }, () => undefined).promise
    expect(spawned.calls).toHaveLength(1)
    expect(fontsdirs(spawned.calls[0].script)).toEqual([escapeFilterPath(fonts)])
    expect(warned).toHaveBeenCalledTimes(1)
    const line = warned.mock.calls[0].join(' ')
    expect(line).toBe('[forge] the fonts folder has no plain short name on this disk; burned-in captions may use a fallback face')
    for (const part of [NL, ...NL.split(' '), temp]) expect(line.includes(part), part).toBe(false)
  })

  it('a cancel during the lookup: cancelled, no ffmpeg, the chosen file untouched, nothing beside it', async () => {
    onWindows()
    let open = (): void => undefined
    spawned.gate = new Promise<void>((resolve) => (open = resolve))
    spawned.answer = SHORT
    const dir = join(temp, 'cancel')
    mkdirSync(dir, { recursive: true })
    const chosen = join(dir, 'Final.mp4')
    writeFileSync(chosen, 'OLD')
    const { startRender } = await import('../src/main/render/renderJob')
    const handle = startRender({ project, outputPath: chosen, tempDir: join(temp, 'tmp'), subtitlesPath: subtitles, fontsDir: fonts }, () => undefined)
    // Wait until the lookup is under way, then cancel, then let it answer.
    for (let i = 0; i < 100 && spawned.lookups.length === 0; i++) await new Promise((r) => setTimeout(r, 1))
    expect(spawned.lookups).toEqual([fonts])
    handle.cancel()
    open()
    const err = await handle.promise.then(() => null, (e: unknown) => e)
    expect((err as Error)?.name).toBe('CancelledError')
    expect(spawned.calls, 'no ffmpeg started').toHaveLength(0)
    const { readFileSync, readdirSync } = await import('node:fs')
    expect(readFileSync(chosen, 'utf8')).toBe('OLD')
    expect(readdirSync(dir)).toEqual(['Final.mp4'])
  })

  it('no lookup, and ffmpeg started at once inside startRender, for an ASCII folder, no captions, or not Windows', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const cases: [string, () => void, { subtitlesPath?: string; fontsDir?: string }][] = [
      ['an ASCII folder on Windows', onWindows, { subtitlesPath: subtitles, fontsDir: plainFonts }],
      ['no captions by libass on Windows', onWindows, { fontsDir: fonts }],
      // Set, not left as it is: on a Windows runner the real platform IS win32.
      ['not Windows (macOS)', () => Object.defineProperty(process, 'platform', { ...realPlatform, value: 'darwin' }), { subtitlesPath: subtitles, fontsDir: fonts }],
      ['not Windows (Linux)', () => Object.defineProperty(process, 'platform', { ...realPlatform, value: 'linux' }), { subtitlesPath: subtitles, fontsDir: fonts }]
    ]
    for (const [what, platform, extra] of cases) {
      spawned.calls.length = 0
      platform()
      const handle = startRender({ project, outputPath: out(), tempDir: join(temp, 'tmp'), ...extra }, () => undefined)
      // Before any await: the synchronous start the queue relies on.
      expect(spawned.calls, `${what}: ffmpeg started inside startRender`).toHaveLength(1)
      // Back to the real system before the job ends: the move onto the chosen name is then tried again on Windows as it is in the app.
      Object.defineProperty(process, 'platform', realPlatform)
      await handle.promise
      expect(spawned.lookups, `${what}: no lookup`).toEqual([])
      if (extra.subtitlesPath) expect(fontsdirs(spawned.calls[0].script), what).toEqual([escapeFilterPath(extra.fontsDir!)])
    }
  })
})
