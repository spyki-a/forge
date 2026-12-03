import { describe, expect, it } from 'vitest'
import {
  LOG_FILES,
  LOG_FOLDER,
  LOG_LINE_MAX,
  LOG_ROTATE_BYTES,
  STDERR_TAIL,
  cleanMessage,
  formatLine,
  jobEntries,
  lastLines,
  mustRotate,
  oneLine,
  rotationSteps,
  sourceOfConsoleLine,
  sourceOfJob,
  startMessage,
  stderrTailOf,
  withoutHome,
  withoutParseSnippet,
  withoutSecrets
} from '@shared/logText'

/*
 * The log file's pure half (docs/BETA.md R11): the line's form, what is taken
 * out of it, the rotation's arithmetic and the last lines. The writer's own
 * tests (a temp folder, the real store) are tests/logWriter.test.ts.
 */

const none = { home: '', secrets: [] as string[] }

describe("a line's form", () => {
  it('is the ISO time, the level, the source and the message, on one line', () => {
    const line = formatLine(new Date('2026-12-03T10:11:12.345Z'), 'error', 'ipc', cleanMessage('first\nsecond\r\nthird\rfourth', none))
    expect(line).toBe('2026-12-03T10:11:12.345Z error ipc first | second | third | fourth')
    expect(oneLine('a\n\nb')).toBe('a |  | b')
  })

  it('is cut at 2,000 characters', () => {
    const long = cleanMessage('x'.repeat(5000), none)
    expect(long.length).toBe(LOG_LINE_MAX)
    expect(cleanMessage('y'.repeat(LOG_LINE_MAX), none)).toBe('y'.repeat(LOG_LINE_MAX))
  })

  it('is cut AFTER the key is taken out, so no half of a key survives the cut', () => {
    const key = 'plainkey-made-up-ABCDEFGHIJ'
    // The key straddles the cut: cut first, its first half would stay.
    const message = 'x'.repeat(LOG_LINE_MAX - 10) + key + 'tail'
    const out = cleanMessage(message, { home: '', secrets: [key] })
    expect(out).not.toContain(key.slice(0, 10))
    expect(out).toContain('[key]')
  })
})

describe('what is never written: a key', () => {
  it('takes out every key-shaped run (withoutKeys) and the exact saved keys, whatever their shape', () => {
    const saved = 'made-up-saved-key-7f3a9c'
    const voice = 'another.voice.key.0042'
    const out = cleanMessage(`asked with ${saved} and ${voice}; header Bearer abc.def and sk-proj-ABCDEFGH`, { home: '', secrets: [saved, voice] })
    expect(out).not.toContain(saved)
    expect(out).not.toContain(voice)
    expect(out).not.toContain('abc.def')
    expect(out).not.toContain('sk-proj-ABCDEFGH')
    expect(out.match(/\[key\]/g)?.length).toBe(4)
  })

  it('looks for a saved key with its spaces trimmed, and not for an empty or tiny one', () => {
    expect(withoutSecrets('the key is zzz-made-up-1', ['  zzz-made-up-1  '])).toBe('the key is [key]')
    expect(withoutSecrets('a b c', ['', ' ', 'a'])).toBe('a b c')
  })
})

describe('what is never written: the home folder', () => {
  it('becomes "~" on macOS', () => {
    expect(withoutHome('could not open /Users/jane/Movies/Bride 5:30pm.mov', '/Users/jane')).toBe('could not open ~/Movies/Bride 5:30pm.mov')
    expect(withoutHome('file:///Users/jane/a.png', '/Users/jane/')).toBe('file://~/a.png')
  })

  it('becomes "~" on Windows in either slash form, doubled backslashes, and either case of the drive letter', () => {
    const home = 'C:\\Users\\Jane Doe'
    for (const written of [
      'C:\\Users\\Jane Doe\\Videos\\a.mp4',
      'c:\\Users\\Jane Doe\\Videos\\a.mp4',
      'C:/Users/Jane Doe/Videos/a.mp4',
      'c:/Users/Jane Doe/Videos/a.mp4',
      'C:\\\\Users\\\\Jane Doe\\\\Videos\\\\a.mp4',
      'file:///C:/Users/Jane Doe/Videos/a.mp4'
    ]) {
      const out = withoutHome(`failed: ${written}`, home)
      expect(out, written).not.toContain('Jane')
      expect(out, written).toContain('~')
    }
    // The home as the system wrote it with a lower-case letter is found in upper case too.
    expect(withoutHome('C:\\Users\\Jane\\x', 'c:\\Users\\Jane')).toBe('~\\x')
  })

  it('leaves a text alone when the home is empty or the root', () => {
    expect(withoutHome('/Users/jane/x', '')).toBe('/Users/jane/x')
    expect(withoutHome('/Users/jane/x', '/')).toBe('/Users/jane/x')
  })

  it('is taken out by cleanMessage itself', () => {
    expect(cleanMessage('at /Users/jane/Desktop/x.ts:1', { home: '/Users/jane', secrets: [] })).toBe('at ~/Desktop/x.ts:1')
  })
})

describe("what is never written: a model's answer quoted by a parse error", () => {
  it("takes V8's quote of the text out, as Node writes it today", () => {
    const messages: string[] = []
    for (const text of ['hello wedding words here and more and more', '{"a": tru wedding words}']) {
      try {
        JSON.parse(text)
      } catch (err) {
        messages.push((err as Error).message)
      }
    }
    expect(messages).toHaveLength(2)
    for (const message of messages) {
      // The measured shape: the quote is there before cleaning.
      expect(message).toMatch(/wedd/)
      const out = cleanMessage(`[forge] Direct failed: SyntaxError: ${message}`, none)
      expect(out).not.toMatch(/wedd/)
      expect(out).toContain('"…" is not valid JSON')
    }
    expect(withoutParseSnippet("Unexpected token 'x', ...\"ab\"cd\"... is not valid JSON")).toBe("Unexpected token 'x', \"…\" is not valid JSON")
  })
})

describe("the rotation's arithmetic", () => {
  it('turns over only a file with something in it that the write would take past the limit', () => {
    expect(mustRotate(0, LOG_ROTATE_BYTES * 2)).toBe(false)
    expect(mustRotate(LOG_ROTATE_BYTES - 10, 10)).toBe(false)
    expect(mustRotate(LOG_ROTATE_BYTES - 10, 11)).toBe(true)
    expect(LOG_ROTATE_BYTES).toBe(1024 * 1024)
  })

  it('renames the older file first, so nothing newer is overwritten, and keeps three files', () => {
    expect(LOG_FILES).toEqual(['main.log', 'main.1.log', 'main.2.log'])
    expect(rotationSteps()).toEqual([
      { from: 'main.1.log', to: 'main.2.log' },
      { from: 'main.log', to: 'main.1.log' }
    ])
    // The names are Windows-legal and the folder is one name, no separator at its end.
    for (const name of [...LOG_FILES, LOG_FOLDER]) {
      expect(name).not.toMatch(/[<>:"|?*\\/]|[. ]$/)
    }
  })
})

describe('the last lines', () => {
  it('takes the last N, oldest first, reaching into the older file when the newest holds fewer', () => {
    const newest = 'n1\nn2\n'
    const older = 'o1\no2\no3\n'
    expect(lastLines([newest, older, ''], 2)).toEqual(['n1', 'n2'])
    expect(lastLines([newest, older, ''], 4)).toEqual(['o2', 'o3', 'n1', 'n2'])
    expect(lastLines([newest, older, 'p1\n'], 10)).toEqual(['p1', 'o1', 'o2', 'o3', 'n1', 'n2'])
    expect(lastLines(['a\r\n\r\nb\r\n'], 5)).toEqual(['a', 'b'])
    expect(lastLines(['a\nb'], 0)).toEqual([])
  })
})

describe("the sources and a job's lines", () => {
  it("reads main's prefixes", () => {
    expect(sourceOfConsoleLine('[sidecar] could not write')).toBe('helper')
    expect(sourceOfConsoleLine('[helper] the launch sweep did not run')).toBe('helper')
    expect(sourceOfConsoleLine('[forge] export failed — its graph is in x')).toBe('export')
    expect(sourceOfConsoleLine('[forge] renderer gone: crashed')).toBe('app')
    expect(sourceOfJob('render')).toBe('export')
    expect(sourceOfJob('helper')).toBe('helper')
    expect(sourceOfJob('ingest')).toBe('app')
  })

  it("writes a done job's kind and time, a failure's last ffmpeg lines each on a line, and nothing for a cancel", () => {
    expect(jobEntries('render', 12_345, 'done')).toEqual([{ level: 'info', source: 'export', message: 'render job done in 12.3 s' }])
    const failed = jobEntries('render', 2000, 'failed', ['a', 'b'])
    expect(failed[0]).toEqual({ level: 'error', source: 'export', message: "render job failed after 2.0 s; ffmpeg's last 2 lines follow" })
    expect(failed.slice(1).map((e) => e.message)).toEqual(['ffmpeg: a', 'ffmpeg: b'])
    expect(jobEntries('ingest', 1, 'failed')).toEqual([{ level: 'error', source: 'app', message: 'ingest job failed after 0.0 s' }])
    expect(jobEntries('render', 1, 'cancelled', ['a'])).toEqual([])
  })

  it("reads a failed run's tail only from the property the run sets", () => {
    const err = new Error('x')
    Object.defineProperty(err, STDERR_TAIL, { value: ['one', 2, 'three'], enumerable: false })
    expect(stderrTailOf(err)).toEqual(['one', 'three'])
    expect(stderrTailOf(new Error('y'))).toEqual([])
    expect(stderrTailOf('z')).toEqual([])
  })

  it('says at start what the app is and where it runs', () => {
    expect(
      startMessage({ name: 'Forge', version: '1.0.0', packaged: false, platform: 'darwin', systemVersion: '15.5', arch: 'arm64', electron: '44.12.1', chrome: '140.0' })
    ).toBe('Forge 1.0.0 started (development); darwin 15.5, arm64; Electron 44.12.1, Chrome 140.0')
  })
})
