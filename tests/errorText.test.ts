import { describe, expect, it, vi } from 'vitest'
import {
  PLAIN_APP_PART_MISSING,
  PLAIN_DISK_FULL,
  PLAIN_ERROR_SENTENCES,
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_HELPER_NEEDS_UPDATE,
  PLAIN_HELPER_NOT_INSTALLED,
  PLAIN_HELPER_NO_START,
  PLAIN_HELPER_PART_MISSING,
  PLAIN_HELPER_STOPPED,
  PLAIN_HELPER_TOO_SLOW,
  PLAIN_MODEL_CUT_OFF,
  PLAIN_MODEL_UNREADABLE,
  PLAIN_NO_ANSWER,
  PLAIN_NO_NETWORK,
  PLAIN_TOO_SLOW,
  SOMETHING_WENT_WRONG,
  caughtError,
  plainError,
  unwrapError,
  withoutFolders
} from '@shared/errorText'
import { HELPER_BLOCKED_BY_POLICY, HELPER_NEEDS_UPDATE, HELPER_NOT_INSTALLED } from '@shared/sidecar/status'
import { HELPER_IN_USE_ELSEWHERE, HELPER_REPAIRED_ELSEWHERE, HELPER_WORKING } from '@shared/sidecar/install'
import { SPEECH_MODEL_NOT_DOWNLOADED } from '@shared/asr/speechModel'

/** Electron's invoke, as it wraps a rejection from main. */
const wrapped = (channel: string, cls: string, message: string): Error => new Error(`Error invoking remote method '${channel}': ${cls}: ${message}`)

/** What the screen may never hold (docs/BETA.md R2 item 5 and rule B). */
const INTERNALS = [/invok/i, /remote method/i, /\bError:/, /\bcode\b/i, /9009/, /sidecar/i, /\s{4}at\s/, /\bnull\b/, /\bundefined\b/i, /json/i, /ENOENT|EACCES|ENOSPC|ECONN/]

function expectPlain(text: string): void {
  for (const mark of INTERNALS) expect(text, `${JSON.stringify(text)} holds ${mark}`).not.toMatch(mark)
}

describe('unwrapError: main’s sentence for matching, never shown', () => {
  it('drops Electron’s wrapping and the class name, as helperErrorText did', () => {
    expect(unwrapError(wrapped('helper:remove', 'Error', HELPER_WORKING))).toBe(HELPER_WORKING)
    expect(unwrapError(wrapped('asr:model', 'SidecarError', 'Cancelled'))).toBe('Cancelled')
    expect(unwrapError(new Error(HELPER_IN_USE_ELSEWHERE))).toBe(HELPER_IN_USE_ELSEWHERE)
    expect(unwrapError('plain')).toBe('plain')
    expect(unwrapError(new TypeError('Error: TypeError: nested'))).toBe('nested')
    expect(unwrapError({ message: 'an object' })).toBe('an object')
    expect(unwrapError(42)).toBe('42')
  })
})

describe('withoutFolders: a path keeps only its file’s name', () => {
  it('on macOS, with spaces in the folders and in the name', () => {
    expect(withoutFolders('Cannot find the shots of /Users/someone/my claude/a b.mov at 30 fps')).toBe('Cannot find the shots of a b.mov at 30 fps')
    expect(withoutFolders("'/Users/someone/Movies/talk.mov' could not be read")).toBe("'talk.mov' could not be read")
    expect(withoutFolders('~/Movies/x.mov')).toBe('x.mov')
    expect(withoutFolders('file:///Users/someone/x.png')).toBe('x.png')
  })

  it('on Windows: a drive letter, either slash, and a UNC share', () => {
    expect(withoutFolders('C:\\Users\\someone\\Videos\\Bride 5.mov is gone')).toBe('Bride 5.mov is gone')
    expect(withoutFolders('D:/a/forge/forge/out.mp4')).toBe('out.mp4')
    expect(withoutFolders('\\\\nas\\someone\\clip.mov')).toBe('clip.mov')
  })

  it('two paths in one line stay two names, and a link or a fraction is not a path', () => {
    expect(withoutFolders('copy /Users/someone/a.mov to /Users/someone/b.mov')).toBe('copy a.mov to b.mov')
    expect(withoutFolders('see https://example.com/a/b')).toBe('see https://example.com/a/b')
    expect(withoutFolders('1/2 of it, and/or')).toBe('1/2 of it, and/or')
  })
})

describe('plainError: the sentence the person needs', () => {
  it('Electron’s wrapping and the helper’s exit code never reach the screen (the bug as written: "code 9009")', () => {
    const text = plainError(wrapped('sidecar:transcribe', 'SidecarError', 'The AI helper stopped (code 9009)'))
    expect(text).toBe(PLAIN_HELPER_NO_START)
    expectPlain(text)
    expect(plainError(wrapped('asr:model', 'Error', 'The AI helper stopped (code 1)'))).toBe(PLAIN_HELPER_STOPPED)
    expect(plainError('The AI helper stopped (signal SIGKILL)')).toBe(PLAIN_HELPER_STOPPED)
  })

  it('the AI helper: not installed, an update, a start that failed, a missing part, too slow', () => {
    expect(plainError(wrapped('audio:beats', 'SidecarError', HELPER_NOT_INSTALLED))).toBe(PLAIN_HELPER_NOT_INSTALLED)
    expect(plainError(HELPER_NEEDS_UPDATE)).toBe(PLAIN_HELPER_NEEDS_UPDATE)
    const spawn = plainError('Could not start the AI helper: spawn /Users/someone/.venv/bin/python3 ENOENT')
    expect(spawn).toBe(PLAIN_HELPER_NO_START)
    expect(spawn).not.toContain('someone')
    expect(plainError("beats unavailable: No module named 'librosa'")).toBe(PLAIN_HELPER_PART_MISSING)
    expect(plainError('Unknown method: audio.beats')).toBe(PLAIN_HELPER_PART_MISSING)
    expect(plainError('audio.beats timed out')).toBe(PLAIN_HELPER_TOO_SLOW)
    expect(plainError('The AI helper did not answer within 90 s')).toBe(PLAIN_HELPER_TOO_SLOW)
    expect(plainError("Could not send audio.beats: write EPIPE")).toBe(PLAIN_HELPER_STOPPED)
  })

  it('a file gone, a file that will not open, a full disk, no network, nothing answering, a timeout', () => {
    expect(plainError("ENOENT: no such file or directory, open '/Users/someone/a.mov'")).toBe(PLAIN_FILE_GONE)
    expect(plainError('/Users/someone/Movies/a.mov: No such file or directory')).toBe(PLAIN_FILE_GONE)
    expect(plainError("EACCES: permission denied, open 'C:\\Users\\someone\\a.mov'")).toBe(PLAIN_FILE_LOCKED)
    expect(plainError('EPERM: operation not permitted, rename')).toBe(PLAIN_FILE_LOCKED)
    expect(plainError('ENOSPC: no space left on device, write')).toBe(PLAIN_DISK_FULL)
    expect(plainError('getaddrinfo ENOTFOUND huggingface.co')).toBe(PLAIN_NO_NETWORK)
    expect(plainError(new TypeError('Failed to fetch'))).toBe(PLAIN_NO_NETWORK)
    expect(plainError('connect ECONNREFUSED 127.0.0.1:1235')).toBe(PLAIN_NO_ANSWER)
    expect(plainError('connect ETIMEDOUT 1.2.3.4:443')).toBe(PLAIN_TOO_SLOW)
    expect(plainError('spawn yt-dlp ENOENT')).toBe(PLAIN_APP_PART_MISSING)
  })

  it('a model answer that would not parse: cut off, or not readable (provider.ts’s own words)', () => {
    expect(plainError('The model returned JSON that does not parse — the answer has no closing brace, so it was probably cut off: Unexpected end of JSON input')).toBe(PLAIN_MODEL_CUT_OFF)
    expect(plainError("The model returned JSON that does not parse: Unexpected token } in JSON at position 5")).toBe(PLAIN_MODEL_UNREADABLE)
    expect(plainError('The model returned no JSON object')).toBe(PLAIN_MODEL_UNREADABLE)
    expect(plainError('The plan is not the shape asked for — shots[3].slot must be a string')).toBe(PLAIN_MODEL_UNREADABLE)
    expect(plainError('The graphics are not the shape asked for — $.graphics[0] is missing')).toBe(PLAIN_MODEL_UNREADABLE)
  })

  it('main’s own plain sentences are kept as written, their folders gone', () => {
    for (const sentence of [
      HELPER_WORKING,
      HELPER_IN_USE_ELSEWHERE,
      HELPER_REPAIRED_ELSEWHERE,
      HELPER_BLOCKED_BY_POLICY,
      SPEECH_MODEL_NOT_DOWNLOADED,
      'That is not a link this app read',
      'There is no speech model "medium"',
      'Cancelled',
      'Directing needs at least one picture or clip'
    ]) {
      expect(plainError(wrapped('x:y', 'Error', sentence))).toBe(sentence)
    }
    expect(plainError('Cannot find the shots of /Users/someone/Movies/talk.mov at 30 fps')).toBe('Cannot find the shots of talk.mov at 30 fps')
  })

  it('anything else is the plain catch-all, never the raw text', () => {
    const cases: unknown[] = [
      new TypeError("Cannot read properties of undefined (reading 'x')"),
      'ffmpeg exited with code 1',
      '[in#0 @ 0x1] Error opening input: Invalid data found\nConversion failed!\n/Users/someone/out.mp4',
      new Error('flattenPath: the number 3 has no command before it'),
      'Project file is not a JSON object',
      'Removing the AI helper expects {models: true or false}',
      `Error: boom\n    at f (/Users/someone/app.js:1:2)`,
      '',
      null,
      undefined,
      { nothing: true },
      'x'.repeat(300)
    ]
    for (const err of cases) {
      const text = plainError(err)
      expect(text, String(err)).toBe(SOMETHING_WENT_WRONG)
    }
  })

  it('every sentence it writes is plain, and comes back unchanged (idempotent)', () => {
    for (const sentence of PLAIN_ERROR_SENTENCES) {
      expectPlain(sentence)
      expect(plainError(sentence)).toBe(sentence)
      expect(plainError(plainError(sentence))).toBe(sentence)
    }
  })

  it('caughtError logs the raw text and returns the plain sentence', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const err = wrapped('sidecar:transcribe', 'SidecarError', 'The AI helper stopped (code 9009)')
    expect(caughtError(err, 'transcribe')).toBe(PLAIN_HELPER_NO_START)
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0]).toContain(err)
    log.mockRestore()
  })
})
