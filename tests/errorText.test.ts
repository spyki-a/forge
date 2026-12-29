import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  PLAIN_HELPER_DAMAGED,
  PLAIN_HELPER_INSTALL_FAILED,
  PLAIN_FILE_UNREADABLE,
  PLAIN_KEY_REFUSED,
  PLAIN_SERVER_NOT_FOUND,
  PLAIN_SERVER_BUSY,
  PLAIN_SERVER_REFUSED,
  PLAIN_NOT_A_PROJECT,
  PLAIN_LINK_BUSY,
  PLAIN_LINK_UNREADABLE,
  PLAIN_ENGINE_FAILED,
  PLAIN_MODEL_CUT_OFF,
  PLAIN_MODEL_UNREADABLE,
  PLAIN_NO_ANSWER,
  PLAIN_NO_NETWORK,
  PLAIN_OUT_OF_MEMORY,
  PLAIN_TOO_SLOW,
  SOMETHING_WENT_WRONG,
  caughtError,
  plainError,
  unwrapError,
  withoutFolders,
  withoutKeys
} from '@shared/errorText'
import { HELPER_PYTHON_MISSING, HELPER_RECEIPT_UNREADABLE } from '@shared/sidecar/helperPython'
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

  it('a folder with an apostrophe between two letters is still a folder (the critics: "O\'Brien", "Jane\'s Passport")', () => {
    expect(withoutFolders("Could not read C:\\Users\\O'Brien\\Videos\\a.mov")).toBe('Could not read a.mov')
    expect(withoutFolders("/Volumes/Jane's Passport/a.mov is gone")).toBe('a.mov is gone')
    // A quote that closes a path is not one of its letters: two quoted paths stay two names.
    expect(withoutFolders("'/Users/someone/b.mov' and '/Users/someone/d.mov'")).toBe("'b.mov' and 'd.mov'")
  })

  it('a path that ends at a folder keeps the folder’s name; a scheme’s path loses its folders and its scheme', () => {
    expect(withoutFolders('Could not write to /Users/someone/Movies/')).toBe('Could not write to Movies')
    expect(withoutFolders('Could not write to /Users/someone/Movies/.')).toBe('Could not write to Movies.')
    // A dot file's leading dot is its name's, not a full stop.
    expect(withoutFolders('/Users/someone/.venv/bin/python3 is gone')).toBe('python3 is gone')
    expect(withoutFolders('forge-media:///Users/someone/a.mov is gone')).toBe('a.mov is gone')
    expect(withoutFolders('path:/Users/someone/a.mov')).toBe('a.mov')
  })

  it('two paths in one line stay two names, and a link or a fraction is not a path', () => {
    expect(withoutFolders('copy /Users/someone/a.mov to /Users/someone/b.mov')).toBe('copy a.mov to b.mov')
    expect(withoutFolders('see https://example.com/a/b')).toBe('see https://example.com/a/b')
    expect(withoutFolders('1/2 of it, and/or')).toBe('1/2 of it, and/or')
    expect(withoutFolders('LM Studio uses http://127.0.0.1:1234/v1')).toBe('LM Studio uses http://127.0.0.1:1234/v1')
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

  it('a file whose name holds 9009 is not the helper’s 9009 (a camera numbers its files up to 9999)', () => {
    for (const text of ["Rendering 'IMG 9009.jpg' failed", 'Cannot import DSC-9009.mov', 'Wedding-9009.jpg could not be read']) {
      expect(plainError(text), text).not.toBe(PLAIN_HELPER_NO_START)
      expect(plainError(text), text).toBe(text)
    }
  })

  it('a damaged pack and an install that failed say Repair or Install, not "restart the app"', () => {
    expect(plainError(wrapped('asr:transcribe', 'SidecarError', HELPER_RECEIPT_UNREADABLE))).toBe(PLAIN_HELPER_DAMAGED)
    expect(plainError(HELPER_PYTHON_MISSING)).toBe(PLAIN_HELPER_DAMAGED)
    expect(plainError('The AI helper did not start from its new folder: The AI helper stopped (code 1)')).toBe(PLAIN_HELPER_INSTALL_FAILED)
    expect(plainError('The AI helper did not start from its new folder: The AI helper stopped (code 9009)')).toBe(PLAIN_HELPER_INSTALL_FAILED)
    expect(plainError('pip could not install the libraries (exit 1): ERROR: No matching distribution found for torch')).toBe(PLAIN_HELPER_INSTALL_FAILED)
  })

  it('a project file that does not read as one says so (shared/project.ts’s ProjectFormatError)', () => {
    for (const text of [
      'Project file is not a JSON object',
      'Project file has no project data',
      'Project is missing its tracks',
      'Project setting "fps" is missing or invalid',
      'This file is missing a usable schema version — it may not be a 3dit project',
      '2 clip(s) refer to media that is not in the project: c1, c2'
    ]) {
      expect(plainError(wrapped('project:open', 'Error', text)), text).toBe(PLAIN_NOT_A_PROJECT)
    }
  })

  it('a model server’s refusal by its status, never its body (main/director.ts)', () => {
    const body = '{"error":{"message":"Incorrect API key provided: sk-ab***cd"}}'
    expect(plainError(`The server returned 401 when asked for its models. ${body}`)).toBe(PLAIN_KEY_REFUSED)
    expect(plainError(`The server returned 403. ${body}`)).toBe(PLAIN_KEY_REFUSED)
    expect(plainError('The server returned 404. model not found')).toBe(PLAIN_SERVER_NOT_FOUND)
    expect(plainError('The server returned 429. Rate limit reached')).toBe(PLAIN_SERVER_BUSY)
    expect(plainError('The server returned 503.')).toBe(PLAIN_SERVER_BUSY)
    expect(plainError(`The server returned 400. ${body}`)).toBe(PLAIN_SERVER_REFUSED)
    // A key's shape never reaches the screen, whatever sentence it is in.
    expect(plainError('Incorrect API key provided: sk-proj-abcdef1234')).toBe(SOMETHING_WENT_WRONG)
  })

  it('Ollama’s and the voice endpoint’s refusal whose body says "Too Many Requests" keeps the sentence it had, never a link’s (Round 6 follow-up)', () => {
    // main/director.ts completeOllama and main/voice.ts put the server's own body after their status; before Round 6 these were kept as written.
    for (const line of ['Ollama returned 429. Too Many Requests', 'The voice endpoint returned 429. Too Many Requests', 'Ollama returned 503. rate-limited by YouTube']) {
      expect(plainError(line), line).toBe(line)
      expect(plainError(`Error invoking remote method 'director:complete': Error: ${line}`), line).toBe(line)
    }
    // Nor is their 403 a site turning a download away (Round 10, 10.18).
    for (const line of ['Ollama returned 403. HTTP Error 403: Forbidden', 'The voice endpoint returned 403. HTTP Error 403: Forbidden']) {
      expect(plainError(line), line).not.toBe(PLAIN_LINK_BUSY)
    }
    // yt-dlp's own 429 is still the link's.
    expect(plainError('Unable to download API page: HTTP Error 429: Too Many Requests')).not.toBe('Unable to download API page: HTTP Error 429: Too Many Requests')
  })

  it('the model servers’ own reasons come back as written (SettingsPanel and the Director draw them through plainError)', () => {
    for (const reason of [
      // Round 7, item 22: the screen is named as it is, Settings > AI models, and an address is an address.
      'Add the server address in Settings > AI models. LM Studio uses http://127.0.0.1:1234/v1',
      'Add the address and your key in Settings > AI models.',
      'No server answering at 127.0.0.1:1235 — in LM Studio, start the server from the Developer tab',
      'The server has no model — load one in LM Studio',
      'The endpoint lists no models',
      'google/gemma-3-4b is not on the server — load it in LM Studio',
      'Choose a model in Settings > AI models. qwen2.5:7b is on this machine.',
      'Choose a model in Settings > AI models. qwen/qwen3.5-4b is available.',
      'Choose a model in Settings > AI models.',
      'Ollama is not running. Start it, or install it from ollama.com',
      'Ollama has no models yet — pull one, for example `ollama pull gemma4:e2b`',
      'gemma4:e2b is not pulled — run `ollama pull gemma4:e2b`'
    ]) {
      expect(plainError(reason)).toBe(reason)
    }
  })

  it('no plain line and no model server reason names "the Director settings", a screen that is not there (Round 7, item 22)', () => {
    const director = readFileSync(resolve(__dirname, '../src/main/director.ts'), 'utf8')
    expect([...director.matchAll(/Director settings/g)]).toHaveLength(0)
    for (const sentence of PLAIN_ERROR_SENTENCES) expect(sentence, sentence).not.toMatch(/Director settings/)
    expect(PLAIN_KEY_REFUSED).toBe('The server did not accept the key. Check the key in Settings > AI models, then try again.')
    expect(PLAIN_SERVER_NOT_FOUND).toBe('The server has no such address or model. Check the address and the model in Settings > AI models.')
    expect(PLAIN_SERVER_REFUSED).toBe('The server refused the request. Check the address, the model and the key in Settings > AI models.')
    for (const line of [PLAIN_KEY_REFUSED, PLAIN_SERVER_NOT_FOUND, PLAIN_SERVER_REFUSED]) expect(plainError(line)).toBe(line)
  })

  it('ffprobe’s and ffmpeg’s words for a file they cannot read, yt-dlp’s for a link, and ffmpeg’s own failure', () => {
    for (const text of [
      '/Users/someone/odd.mov: Invalid data found when processing input',
      'C:\\Users\\someone\\odd.mp4: moov atom not found',
      'ffprobe returned output that could not be parsed',
      '[in#0 @ 0x1] Error opening input: Invalid data found when processing input\nConversion failed!\n/Users/someone/out.mp4'
    ]) {
      expect(plainError(text), text).toBe(PLAIN_FILE_UNREADABLE)
    }
    // The import notice is "<name>: <sentence>": ffprobe's stderr began with the path, so the name came twice ("odd.mov: odd.mov: Invalid data…").
    const notice = `odd.mov: ${plainError('/Users/someone/Movies/odd.mov: Invalid data found when processing input')}`
    expect(notice.split('odd.mov').length - 1).toBe(1)
    expect(notice).not.toMatch(/someone|Invalid data|ffprobe/)
    expect(plainError('Unable to download webpage: HTTP Error 404: Not Found')).toBe(PLAIN_LINK_UNREADABLE)
    expect(plainError('Unsupported URL: https://example.com/x')).toBe(PLAIN_LINK_UNREADABLE)
    expect(plainError('ffmpeg exited with code 1')).toBe(PLAIN_ENGINE_FAILED)
    expect(plainError('[libx264 @ 0x7f8] width not divisible by 2 (1081x1920)\nConversion failed!')).toBe(PLAIN_ENGINE_FAILED)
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
    for (const raw of ['ENOMEM: not enough memory, read', 'spawn ENOMEM', 'x264 [error]: malloc of size 12441600 failed', 'Final.mp4: Cannot allocate memory']) expect(plainError(raw), raw).toBe(PLAIN_OUT_OF_MEMORY)
    // Of a model that does not fit, and of a folder by that name, it says nothing.
    for (const raw of ['Ollama returned 500: llama runner: out of memory', '/Users/me/cannot allocate memory/a.mov: No such file or directory']) expect(plainError(raw), raw).not.toBe(PLAIN_OUT_OF_MEMORY)
    expect(plainError('getaddrinfo ENOTFOUND huggingface.co')).toBe(PLAIN_NO_NETWORK)
    expect(plainError('net::ERR_INTERNET_DISCONNECTED')).toBe(PLAIN_NO_NETWORK)
    // yt-dlp offline (humanError's line): the name did not resolve, so the internet, not the link.
    expect(plainError("Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided, or not known> (caused by URLError(gaierror(8, 'nodename nor servname provided, or not known')))")).toBe(PLAIN_NO_NETWORK)
    expect(plainError('Unable to download webpage: <urlopen error [Errno -3] Temporary failure in name resolution>')).toBe(PLAIN_NO_NETWORK)
    // The network lost mid-download (the whole-group review): yt-dlp's "Unable to download video data" line with
    // Python's or Windows' own words for it is the internet, not a link to check in a browser.
    for (const text of [
      'Unable to download video data: <urlopen error [Errno 51] Network is unreachable>',
      'Unable to download video data: <urlopen error [Errno 65] No route to host>',
      'Unable to download video data: <urlopen error [WinError 10051] A socket operation was attempted to an unreachable network>',
      'Unable to download video data: <urlopen error [WinError 10065] A socket operation was attempted to an unreachable host>'
    ]) {
      expect(plainError(text), text).toBe(PLAIN_NO_NETWORK)
    }
    // yt-dlp giving up on a download that kept dropping: nothing answered, never shown as written.
    for (const text of ['Giving up after 10 retries', 'fragment 1 not found, unable to continue']) {
      expect(plainError(text), text).toBe(PLAIN_NO_ANSWER)
    }
    expect(plainError('connect ECONNREFUSED 127.0.0.1:1235')).toBe(PLAIN_NO_ANSWER)
    // Node's bare "fetch failed", a reset, a browser's refusal: a local model server that is not running gives these too, so not "the internet".
    for (const text of ['fetch failed', new TypeError('Failed to fetch'), 'net::ERR_CONNECTION_REFUSED', 'net::ERR_CONNECTION_RESET', 'read ECONNRESET', 'socket hang up']) {
      expect(plainError(text), String(text)).toBe(PLAIN_NO_ANSWER)
    }
    // Undici's words for a body that broke off, as the WHOLE message only (Round 8, item 16): the bare word was shown before.
    for (const text of ['terminated', 'other side closed', new TypeError('terminated'), "Error invoking remote method 'director:run': TypeError: terminated", "Error invoking remote method 'x': Error: other side closed"]) {
      expect(plainError(text), String(text)).toBe(PLAIN_NO_ANSWER)
    }
    // Never a sentence or a file that merely holds the word.
    for (const text of ['terminated.mov could not be read', 'The export was terminated by the user', 'other side closed.mov']) {
      expect(plainError(text), text).not.toBe(PLAIN_NO_ANSWER)
    }
    expect(plainError('connect ETIMEDOUT 1.2.3.4:443')).toBe(PLAIN_TOO_SLOW)
    expect(plainError('spawn /Applications/3dit.app/Contents/Resources/ffmpeg ENOENT')).toBe(PLAIN_APP_PART_MISSING)
    expect(plainError('spawn C:\\Program Files\\3dit\\resources\\ffprobe.exe ENOENT')).toBe(PLAIN_APP_PART_MISSING)
    // yt-dlp is fetched on first use, not installed with the app: never "reinstall", and never "a file was moved".
    expect(plainError('spawn yt-dlp ENOENT')).toBe(SOMETHING_WENT_WRONG)
    // A folder's words are not the failure's: a folder named "timeout" is not a timeout.
    expect(plainError('Cannot find the shots of /Users/someone/timeout/talk.mov at 30 fps')).toBe('Cannot find the shots of talk.mov at 30 fps')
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
      new Error('flattenPath: the number 3 has no command before it'),
      'Removing the AI helper expects {models: true or false}',
      `Error: boom\n    at f (/Users/someone/app.js:1:2)`,
      '',
      null,
      undefined,
      { nothing: true },
      'x'.repeat(300),
      // No word in it: a thrown number is not a sentence.
      42,
      { message: '7' }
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

  it('PLAIN_NO_ANSWER is the longest sentence it writes, and the harness’s link-failed state is driven to it', () => {
    const longest = Math.max(...PLAIN_ERROR_SENTENCES.map((t) => t.length))
    expect(PLAIN_NO_ANSWER.length).toBe(longest)
    const census = readFileSync(resolve(__dirname, '../src/renderer/src/harness/census.ts'), 'utf8')
    const raw = [...census.matchAll(/export const HARNESS_LONGEST_FAILURE = "([^"]+)"/g)]
    expect(raw).toHaveLength(1)
    expect(plainError(raw[0][1])).toBe(PLAIN_NO_ANSWER)
    expect([...census.matchAll(/linkAt\('failed', plainError\(HARNESS_LONGEST_FAILURE\)\)/g)]).toHaveLength(1)
  })

  it('caughtError logs the raw text and returns the plain sentence', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const err = wrapped('sidecar:transcribe', 'SidecarError', 'The AI helper stopped (code 9009)')
    expect(caughtError(err, 'transcribe')).toBe(PLAIN_HELPER_NO_START)
    expect(log).toHaveBeenCalledTimes(1)
    // The raw text, Electron's wrapping and the code included, is in the log line (the stack starts with the message).
    expect(log.mock.calls[0].join(' ')).toContain(err.message)
    log.mockRestore()
  })

  it('caughtError takes a key-shaped run out of what it logs (main redacts only the configured key)', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    caughtError(new Error('The server returned 401. Incorrect API key provided: sk-proj-abcdef1234567890'), 'director')
    caughtError('Authorization: Bearer abc.def.ghi', 'director')
    const written = log.mock.calls.map((c) => c.join(' ')).join('\n')
    expect(written).toContain('The server returned 401')
    for (const secret of ['sk-proj-abcdef', 'abc.def.ghi']) expect(written, secret).not.toContain(secret)
    expect(withoutKeys('key AIzaSyA1234567890abcdefXYZ here')).toBe('key [key] here')
    log.mockRestore()
  })
})
