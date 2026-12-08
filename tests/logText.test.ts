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
  redactText,
  withoutHome,
  withoutLogKeys,
  withoutParseSnippet,
  withoutSecrets,
  withoutUserFolders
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

  it('takes the WHOLE saved key out even when it starts in a key shape (saved keys go first)', () => {
    const key = 'sk-abcd.efgh1234'
    const out = redactText('Incorrect API key provided: sk-abcd.efgh1234', { home: '', secrets: [key] })
    expect(out).toBe('Incorrect API key provided: [key]')
    expect(out).not.toContain('efgh1234')
  })

  it('takes out a saved key percent-encoded or JSON-escaped too', () => {
    const key = 'zq9-LOCALKEY.part2/x+y='
    const out = withoutSecrets(`?key=${encodeURIComponent(key)} and ${JSON.stringify({ k: key })} and ${encodeURI(key)}`, [key])
    expect(out).not.toContain('LOCALKEY')
  })

  it("takes out the log's wider key shapes, and leaves the word basic alone", () => {
    for (const shape of [
      'Authorization: Basic dXNlcjpwYXNz',
      'Basic dXNlcjpwYXNzd29yZA==',
      '"x-api-key": "0123456789abcdef0123"',
      'gsk_ABCDEFGHIJKLMNOPQRST1234',
      'ghp_ABCDEFGHIJKLMNOPQRST1234',
      'hf_ABCDEFGHIJKLMNOPQRST1234'
    ]) {
      const out = withoutLogKeys(`sent ${shape} today`)
      expect(out, shape).toContain('[key]')
      expect(out, shape).not.toMatch(/dXNlcj|0123456789abcdef|ABCDEFGHIJKLMNOP/)
    }
    expect(withoutLogKeys('Basic settings were restored')).toBe('Basic settings were restored')
    expect(withoutLogKeys('Incorrect API key provided')).toBe('Incorrect API key provided')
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
      // A real file: address is percent-encoded: every stack frame of the page on a per-user Windows install.
      'file:///C:/Users/Jane%20Doe/AppData/Local/Programs/forge/resources/app.asar/out/renderer/index.js:1:2',
      // Windows folders ignore case.
      'c:/users/jane doe/a.mp4',
      'C:\\\\USERS\\\\JANE DOE\\\\a.mp4',
      // The media address and a percent-encoded backslash path.
      'forge-media://local/?p=C%3A%2FUsers%2FJane%20Doe%2Fa.mp4',
      'C%3A%5CUsers%5CJane%20Doe%5Ca.mp4'
    ]) {
      const out = withoutHome(`failed: ${written}`, home)
      expect(out, written).not.toContain('Jane')
      expect(out, written).toContain('~')
    }
    // The home as the system wrote it with a lower-case letter is found in upper case too.
    expect(withoutHome('C:\\Users\\Jane\\x', 'c:\\Users\\Jane')).toBe('~\\x')
  })

  it('leaves a text alone when the home is empty or the root', () => {
    expect(withoutHome('/Volumes/Work/jane/x', '')).toBe('/Volumes/Work/jane/x')
    expect(withoutHome('/Volumes/Work/jane/x', '/')).toBe('/Volumes/Work/jane/x')
  })

  it('finds a home that is not under a Users folder in its encoded and JSON forms, whole names only', () => {
    const home = '/Volumes/Work/jane doe'
    expect(withoutHome('a /Volumes/Work/jane doe/x', home)).toBe('a ~/x')
    expect(withoutHome('file:///Volumes/Work/jane%20doe/x', home)).toBe('file://~/x')
    expect(withoutHome('?p=%2FVolumes%2FWork%2Fjane%20doe%2Fx', home)).toBe('?p=~%2Fx')
    expect(withoutHome('{"p":"\\/Volumes\\/Work\\/jane doe\\/x"}', home)).toBe('{"p":"~\\/x"}')
    expect(withoutHome('a /VOLUMES/work/Jane Doe/x', home)).toBe('a ~/x')
    // A longer name is another folder: not cut to "~t".
    expect(withoutHome('/Volumes/Work/jane doet/a', home)).toBe('/Volumes/Work/jane doet/a')
  })

  it('turns ANY account folder into "~", in every form Windows and macOS write it', () => {
    for (const [written, expected] of [
      ['at C:\\Users\\JANEDO~1\\AppData\\Local\\Temp\\x.wav', 'at ~\\AppData\\Local\\Temp\\x.wav'],
      ['forge-media://local/?p=%2FUsers%2Fjane%2FMovies%2Fa.mov', 'forge-media://local/?p=~%2FMovies%2Fa.mov'],
      ['{"path":"\\/Users\\/jane\\/a"}', '{"path":"~\\/a"}'],
      ['file:///C:/Users/Jane%20Doe/AppData/x.js:1:2', 'file:///~/AppData/x.js:1:2'],
      ['c:/users/jane doe/a.mp4', '~/a.mp4'],
      ['/home/jane/x', '~/x'],
      ['/Users/janet/a', '~/a'],
      ['open C:\\Users\\Jane Doe: refused', 'open ~: refused']
    ] as const) {
      expect(withoutUserFolders(written), written).toBe(expected)
    }
    // A text with no account folder is left alone.
    expect(withoutUserFolders('/tmp/x and /Library/Fonts/a.ttf')).toBe('/tmp/x and /Library/Fonts/a.ttf')
  })

  it('takes every account folder out in redactText, whatever the home given', () => {
    const out = redactText('a C:\\Users\\JANEDO~1\\x and file:///C:/Users/Jane%20Doe/y', { home: 'C:\\Users\\Jane Doe', secrets: [] })
    expect(out).not.toMatch(/JANEDO|Jane/i)
  })

  it('is taken out by cleanMessage itself', () => {
    // An app code frame: the file-name rule keeps it, so only the home rule can take the account out.
    expect(cleanMessage('at f (/Users/jane/forge/out/main/index.js:1:2)', { home: '/Users/jane', secrets: [] })).toBe('at f (~/forge/out/main/index.js:1:2)')
  })

  // A home outside any Users/home folder (a moved Windows profile, a Mac home on another disk): only withoutHome can
  // take it out, so these fail if redactText stops calling it (withoutUserFolders alone leaves them whole). Since
  // 2026-12-08 the file-name rule takes a person's path out whole, so the home is shown here inside the app's OWN
  // code frame (a development checkout, a per-user install), which that rule keeps: only withoutHome reaches it.
  it('takes out, in redactText and cleanMessage, a home that is under no account folder, in both slash forms', () => {
    for (const [home, written, name] of [
      ['/Volumes/Work/jane doe', '/Volumes/Work/jane doe/forge/out/main/index.js:1:2', 'jane doe'],
      ['/Volumes/Work/jane doe', '\\Volumes\\Work\\jane doe\\forge\\out\\main\\index.js:1:2', 'jane doe'],
      ['D:\\Profiles\\Jana Q', 'D:\\Profiles\\Jana Q\\AppData\\Local\\Programs\\3dit\\resources\\app.asar\\out\\main\\index.js:3:4', 'Jana Q'],
      ['D:\\Profiles\\Jana Q', 'd:/profiles/jana q/AppData/Local/Programs/3dit/resources/app.asar/out/main/index.js:3:4', 'jana q']
    ] as const) {
      // The account folder rule does not reach these: the guard under test is withoutHome.
      expect(withoutUserFolders(written)).toContain(name)
      for (const out of [redactText(`at f (${written})`, { home, secrets: [] }), cleanMessage(`at f (${written})`, { home, secrets: [] })]) {
        expect(out, written).not.toContain(name)
        expect(out, written).toMatch(/^at f \(~[\\/]/)
      }
    }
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
