import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOG_FOLDER, LOG_LINE_MAX, LOG_ROTATE_BYTES } from '@shared/logText'

/*
 * The log file's writer (docs/BETA.md R11, src/main/log.ts) against a temp
 * folder: what lands in it, how it turns over, that it never throws and
 * never holds the caller up, and what it never writes, the saved keys read
 * from main's own store over a temp userData seeded with made-up keys (never
 * the person's settings file).
 */

const made: string[] = []
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  made.push(dir)
  return dir
}

afterEach(() => {
  delete process.env.FORGE_TEST_USERDATA
  for (const dir of made.splice(0)) {
    try {
      chmodSync(dir, 0o755)
    } catch {
      // gone already
    }
    rmSync(dir, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
})

/** A fresh log module (its queue and size are module state). */
async function freshLog(): Promise<typeof import('../src/main/log')> {
  vi.resetModules()
  return import('../src/main/log')
}

const AT = new Date('2026-12-03T09:00:00.000Z')

describe('the writer', () => {
  it('queues without writing, then writes one line per event under logs/main.log', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '/Users/nobody', secrets: () => [], now: () => AT })
    log.writeLog('error', 'app', 'first\nsecond')
    log.writeLog('warn', 'page', 'third')
    // Queued, not written: the caller is not held up by a disk.
    expect(existsSync(join(dir, 'main.log'))).toBe(false)
    log.flushLog()
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).toBe(
      '2026-12-03T09:00:00.000Z error app first | second\n2026-12-03T09:00:00.000Z warn page third\n'
    )
    // The file sits straight in the folder given (index.ts's join, no separator at its end: logIpc.test.ts pins that).
    expect(dirname(log.logFilePath()!)).toBe(dir)
    expect(basename(log.logFilePath()!)).toBe('main.log')
  })

  it('writes on the next turn by itself', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '', secrets: () => [] })
    log.writeLog('info', 'app', 'by itself')
    await new Promise((resolve) => setImmediate(resolve))
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).toContain(' info app by itself')
  })

  it('turns over past about 1 MB and keeps at most three files', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '', secrets: () => [], now: () => AT })
    const big = 'z'.repeat(LOG_LINE_MAX - 10)
    const perBatch = 200 // ~400 KB a flush
    for (let round = 0; round < 12; round++) {
      for (let i = 0; i < perBatch; i++) log.writeLog('info', 'app', `${round} ${big}`)
      log.flushLog()
    }
    const names = readdirSync(dir).sort()
    expect(names).toEqual(['main.1.log', 'main.2.log', 'main.log'])
    for (const name of names) expect(statSync(join(dir, name)).size).toBeLessThanOrEqual(LOG_ROTATE_BYTES + 1)
    // The newest round is in main.log, older rounds in the older files.
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).toContain(' info app 11 ')
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).not.toContain(' info app 0 ')
  })

  it('drops a batch it cannot write, silently, and never throws (a folder that cannot be made)', async () => {
    const log = await freshLog()
    const root = tempDir('forge-log-')
    // A FILE where the folder should go: mkdir fails on every system.
    writeFileSync(join(root, 'logs'), 'not a folder')
    log.initLog({ dir: join(root, 'logs'), home: '', secrets: () => [] })
    expect(() => log.writeLog('error', 'app', 'lost')).not.toThrow()
    expect(() => log.flushLog()).not.toThrow()
    expect(log.lastLogLines(10)).toEqual([])
    expect(log.ensureLogFile()).toBeNull()
  })

  it('drops the batch when the saved keys cannot be read, rather than write a line without them taken out', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({
      dir,
      home: '',
      secrets: () => {
        throw new Error('the store could not be read')
      }
    })
    log.writeLog('error', 'app', 'carries plainkey-123456')
    expect(() => log.flushLog()).not.toThrow()
    expect(existsSync(join(dir, 'main.log'))).toBe(false)
  })

  it('reads nothing back when the saved keys cannot be read (what a report is sent from)', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    const later = 'typed-later-key-445566'
    let broken = false
    log.initLog({
      dir,
      home: '',
      secrets: () => {
        if (broken) throw new Error('the store could not be read')
        return []
      }
    })
    log.writeLog('error', 'ipc', `failed with ${later}`)
    log.flushLog()
    expect(readFileSync(join(dir, 'main.log'), 'utf8')).toContain(later)
    broken = true
    const read = log.lastLogLines(10)
    expect(read.join('\n')).not.toContain(later)
    expect(read).toEqual([])
  })

  it('bounds the queue, keeps the newest lines, and says how many it dropped', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '', secrets: () => [], now: () => AT })
    const total = log.LOG_MAX_PENDING + 100
    for (let i = 0; i < total; i++) log.writeLog('info', 'app', `line ${i}`)
    log.flushLog()
    const lines = readFileSync(join(dir, 'main.log'), 'utf8').trimEnd().split('\n')
    expect(lines.length).toBeLessThanOrEqual(log.LOG_MAX_PENDING + 1)
    expect(lines[lines.length - 1]).toMatch(/ info app line 5099$/)
    expect(lines.join('\n')).not.toMatch(/ line 99$/m)
    expect(lines).toContain('2026-12-03T09:00:00.000Z warn app 100 log lines were dropped (too many at once)')
    // Said once: the next write carries no drop line.
    log.writeLog('info', 'app', 'after')
    log.flushLog()
    expect(readFileSync(join(dir, 'main.log'), 'utf8').match(/were dropped/g)).toHaveLength(1)
  })

  it('does not turn the files over twice when another copy of the app turned them over first', async () => {
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    vi.resetModules()
    const a = await import('../src/main/log')
    vi.resetModules()
    const b = await import('../src/main/log')
    expect(a).not.toBe(b)
    a.initLog({ dir, home: '', secrets: () => [], now: () => AT })
    b.initLog({ dir, home: '', secrets: () => [], now: () => AT })
    const big = 'q'.repeat(LOG_LINE_MAX - 10)
    const fill = (log: typeof a, lines: number, tag: string): void => {
      for (let i = 0; i < lines; i++) log.writeLog('info', 'app', `${tag} ${big}`)
      log.flushLog()
    }
    fill(a, 450, 'first') // ~0.9 MB in main.log
    fill(b, 1, 'b-sees') // b now holds main.log's size as ~0.9 MB
    fill(a, 100, 'second') // a turns over: main.log -> main.1.log
    fill(b, 100, 'third') // b's held size says "turn over" again; the file it would turn is small
    expect(existsSync(join(dir, 'main.2.log'))).toBe(false)
    expect(readFileSync(join(dir, 'main.1.log'), 'utf8')).toContain(' first ')
  })

  it('writes nothing before it is started', async () => {
    const log = await freshLog()
    expect(() => log.writeLog('error', 'app', 'too early')).not.toThrow()
    expect(log.lastLogLines(5)).toEqual([])
    expect(log.logFilePath()).toBeNull()
    expect(log.ensureLogFile()).toBeNull()
  })

  it('makes the file Show Logs reveals when there is none, and keeps what is there', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '', secrets: () => [] })
    const file = log.ensureLogFile()
    expect(file).not.toBeNull()
    expect(basename(file!)).toBe('main.log')
    expect(readFileSync(file!, 'utf8')).toBe('')
    log.writeLog('info', 'app', 'kept')
    expect(log.ensureLogFile()).toBe(file)
    expect(readFileSync(file!, 'utf8')).toContain('kept')
  })
})

describe('what is never written, end to end: the saved keys from main\'s own store, and the home folder', () => {
  // Made-up keys that are NOT key-shaped (no sk-, no Bearer, no AIza): only the exact-key rule can take them out.
  const KEY = 'madeup-director-key-5ac1e9f0'
  const VOICE = 'madeup.voice.key.77d2'

  function seededUserData(): string {
    const root = tempDir('forge-log-userdata-')
    process.env.FORGE_TEST_USERDATA = root
    mkdirSync(join(root, 'userData'), { recursive: true })
    writeFileSync(
      join(root, 'userData', 'settings.json'),
      JSON.stringify({
        director: { provider: 'openai', openai: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: KEY } },
        voiceHosted: { baseUrl: 'https://voice.example.com/v1', model: 'tts-1', voice: 'alloy', apiKey: VOICE }
      })
    )
    return join(root, 'userData')
  }

  it('takes out both saved keys and the home folder from every line written and read back', async () => {
    const userData = seededUserData()
    vi.resetModules()
    const store = await import('../src/main/store')
    const log = await import('../src/main/log')
    const home = '/Users/jane.doe'
    log.initLog({ dir: join(userData, LOG_FOLDER), home, secrets: store.savedKeys, now: () => AT })
    log.writeLog('error', 'ipc', `director:complete failed: refused ${KEY} at ${home}/Movies/a.mov`)
    log.writeLog('warn', 'page', `voice ${VOICE} from C:\\Users\\jane.doe\\x`)
    log.flushLog()
    const text = readFileSync(join(userData, LOG_FOLDER, 'main.log'), 'utf8')
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(VOICE)
    expect(text).not.toContain('jane.doe')
    // The key and the account go first; since 2026-12-08 the file's name and folders go too (withoutFileNames).
    expect(text).toContain('refused [key] at [file].mov')
    for (const line of log.lastLogLines(200)) {
      expect(line).not.toContain(KEY)
      expect(line).not.toContain(VOICE)
      expect(line).not.toContain('jane.doe')
    }
  })

  it('takes out a home under no account folder from every line written and read back, in both slash forms', async () => {
    for (const [home, written, name] of [
      // Inside the app's own code frame, which the file-name rule keeps (2026-12-08): only the home rule takes the account out.
      ['/Volumes/Work/jane doe', ['/Volumes/Work/jane doe/forge/out/main/index.js:1:2', '\\Volumes\\Work\\jane doe\\forge\\out\\main\\index.js:1:2'], 'jane doe'],
      ['D:\\Profiles\\Jana Q', ['D:\\Profiles\\Jana Q\\AppData\\Local\\Programs\\3dit\\resources\\app.asar\\out\\main\\index.js:3:4', 'd:/profiles/jana q/forge/out/main/index.js:5:6'], 'jana q']
    ] as const) {
      const log = await freshLog()
      const dir = join(tempDir('forge-log-'), LOG_FOLDER)
      log.initLog({ dir, home, secrets: () => [], now: () => AT })
      for (const path of written) log.writeLog('error', 'export', `could not read (${path})`)
      log.flushLog()
      const text = readFileSync(join(dir, 'main.log'), 'utf8')
      expect(text.toLowerCase()).not.toContain(name)
      expect(text).toContain('could not read (~')
      const read = log.lastLogLines(10)
      expect(read).toHaveLength(2)
      for (const line of read) {
        expect(line.toLowerCase()).not.toContain(name)
        expect(line).toContain('could not read (~')
      }
    }
  })

  it('takes out of the lines read back a key saved AFTER its line was written', async () => {
    const userData = seededUserData()
    vi.resetModules()
    const log = await import('../src/main/log')
    let keys: string[] = []
    log.initLog({ dir: join(userData, LOG_FOLDER), home: '', secrets: () => keys })
    const later = 'typed-later-key-998877'
    log.writeLog('error', 'ipc', `failed with ${later}`)
    log.flushLog()
    expect(readFileSync(join(userData, LOG_FOLDER, 'main.log'), 'utf8')).toContain(later)
    keys = [later]
    const read = log.lastLogLines(10)
    expect(read).toHaveLength(1)
    expect(read[0]).not.toContain(later)
    expect(read[0]).toContain('[key]')
  })
})

describe("what is never written, end to end: a file's name (the owner's answer of 2026-12-08)", () => {
  it('writes no file name, and reads back clean a line an earlier build wrote with one', async () => {
    const log = await freshLog()
    const dir = join(tempDir('forge-log-'), LOG_FOLDER)
    log.initLog({ dir, home: '/Users/nobody', secrets: () => [], now: () => AT })
    log.writeLog('error', 'ipc', "media:probe failed: ENOENT: no such file or directory, open '/Volumes/Work/Wedding 2026/Bride's 5.30pm.mp4'")
    log.writeLog('error', 'export', 'ffmpeg: D:\\Weddings\\Bride and Groom (take 2).mov: Invalid data found when processing input')
    log.flushLog()
    const file = join(dir, 'main.log')
    const written = readFileSync(file, 'utf8')
    expect(written).not.toMatch(/Bride|Groom|Wedding|take 2/)
    expect(written).toContain("open '[file].mp4'")
    expect(written).toContain('ffmpeg: [file].mov: Invalid data found when processing input')
    // A line as an earlier build wrote it, name and all, straight into the file: the report's read-back cleans it.
    writeFileSync(file, written + '2026-12-03T09:00:00.000Z error export ffmpeg: ~/Movies/Wedding 2026/Bride first look.mov: No such file or directory\n')
    const read = log.lastLogLines(10)
    expect(read).toHaveLength(3)
    for (const line of read) expect(line).not.toMatch(/Bride|Groom|Wedding|take 2/)
    expect(read[2]).toBe('2026-12-03T09:00:00.000Z error export ffmpeg: [file].mov: No such file or directory')
  })
})

describe("main's console lines", () => {
  it('land in the log and still reach the terminal with the same arguments, wrapped once', async () => {
    const log = await freshLog()
    const lines: string[] = []
    const errorSeen: unknown[][] = []
    const warnSeen: unknown[][] = []
    const target = {
      error: (...args: unknown[]) => void errorSeen.push(args),
      warn: (...args: unknown[]) => void warnSeen.push(args)
    } as unknown as Pick<Console, 'error' | 'warn'>
    const write = (level: string, source: string, message: string): void => void lines.push(`${level} ${source} ${message}`)
    log.captureConsole(target, write)
    log.captureConsole(target, write)
    const err = new Error('boom')
    target.error('[forge] job 1 failed:', err)
    target.warn('[helper] the launch sweep did not run', 'x')
    expect(errorSeen).toEqual([['[forge] job 1 failed:', err]])
    expect(errorSeen[0][1]).toBe(err)
    expect(warnSeen).toEqual([['[helper] the launch sweep did not run', 'x']])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/^error app \[forge\] job 1 failed: Error: boom/)
    expect(lines[1]).toBe('warn helper [helper] the launch sweep did not run x')
  })

  it('still reaches the terminal when the log throws', async () => {
    const log = await freshLog()
    const seen: unknown[][] = []
    const target = { error: (...a: unknown[]) => void seen.push(a), warn: () => undefined } as unknown as Pick<Console, 'error' | 'warn'>
    log.captureConsole(target, () => {
      throw new Error('disk on fire')
    })
    expect(() => target.error('still shown')).not.toThrow()
    expect(seen).toEqual([['still shown']])
  })
})

describe("the page's errors and warnings", () => {
  it('writes the error and warning levels of Electron 44\'s console-message details, and nothing else', async () => {
    const log = await freshLog()
    const lines: string[] = []
    const write = (level: string, source: string, message: string): void => void lines.push(`${level} ${source} ${message}`)
    log.pageConsoleLine({ level: 'error', message: '[forge] Direct failed: Error: x' }, write)
    log.pageConsoleLine({ level: 'warning', message: 'A moment did not bake' }, write)
    log.pageConsoleLine({ level: 'info', message: 'not written' }, write)
    log.pageConsoleLine({ level: 'debug', message: 'not written' }, write)
    expect(lines).toEqual(['error page [forge] Direct failed: Error: x', 'warn page A moment did not bake'])
  })
})

describe('an uncaught exception or rejection', () => {
  it('says which, with the stack', async () => {
    const log = await freshLog()
    const err = new Error('nobody caught me')
    expect(log.fatalMessage(err, 'uncaughtException')).toMatch(/^uncaught exception: Error: nobody caught me\n\s+at /)
    expect(log.fatalMessage('plain', 'unhandledRejection')).toBe('unhandled rejection: plain')
  })
})
