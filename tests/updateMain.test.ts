import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOWNLOAD_PAGE, DOWNLOAD_PAGE_PREFIX, UPDATE_FILE_ADDRESS, UPDATE_LAUNCH_DELAY_MS, UPDATE_NOT_CHECKED, UPDATE_ANSWER_MAX_BYTES, UPDATE_TIMEOUT_MS } from '@shared/update'
import { PLAIN_NO_NETWORK, PLAIN_TOO_SLOW } from '@shared/errorText'
import { checkForUpdate, forgetUpdate, laterUpdate, launchCheck, scheduleLaunchCheck, type LaunchDeps, type UpdateDeps } from '../src/main/update'

/*
 * The update notice, main's half (src/main/update.ts), with Node's fetch
 * stood in: no network. What it holds: one request, to the owner's update
 * file, with nothing of the person's or the app's version in it and no
 * redirect followed; nothing else fetched (never an installer, never the
 * page); a failure is one of the app's sentences, with nothing of the answer
 * in it; the launch check runs in a packaged app only, once, with the switch
 * on, and its failure is a line in the log and nothing more.
 */

const PAGE = `${DOWNLOAD_PAGE_PREFIX}download`
/** The owner's update file as the publish script writes it. */
const FILE = { version: '0.1.0-beta.3', page: PAGE }

let fetched: { url: string; init: RequestInit }[] = []
let answer: () => Response | Promise<Response> = () => new Response(JSON.stringify(FILE), { status: 200 })

const deps = (version = '0.1.0-beta.2'): UpdateDeps => ({
  version: () => version,
  fetch: async (url, init) => {
    fetched.push({ url, init })
    return answer()
  }
})

beforeEach(() => {
  forgetUpdate()
  fetched = []
  answer = () => new Response(JSON.stringify(FILE), { status: 200 })
})

afterEach(() => forgetUpdate())

describe('Check now: the one request', () => {
  it('asks the owner’s update file once, with no key, no cookie, nothing of the app’s version, and no redirect followed', async () => {
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: PAGE })
    expect(fetched.map((f) => f.url)).toEqual([UPDATE_FILE_ADDRESS])
    expect(UPDATE_FILE_ADDRESS).toBe('https://downloads.3dit.meme/latest.json')
    const init = fetched[0].init
    expect(init.method).toBe('GET')
    expect(init.redirect).toBe('error')
    expect(init.credentials).toBe('omit')
    expect(init.body).toBeUndefined()
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
    expect(headers['user-agent']).toBe('3dit')
    expect(Object.keys(headers).sort()).toEqual(['accept', 'user-agent'])
    expect(headers.accept).toBe('application/json')
    expect(init.cache).toBe('no-store')
    // Nothing about the app or the person rides on the request.
    expect(JSON.stringify(fetched)).not.toContain('0.1.0-beta.2')
  })

  it('fetches nothing else: not an installer, not the page', async () => {
    await checkForUpdate(deps())
    expect(fetched).toHaveLength(1)
    expect(fetched.some((f) => f.url.includes('download') && f.url !== UPDATE_FILE_ADDRESS)).toBe(false)
  })

  it('reads only the version and the page: other fields are ignored, a missing or foreign page becomes the fixed one', async () => {
    answer = () => new Response(JSON.stringify({ ...FILE, notes: 'x', installers: ['https://evil.example/x.exe'] }), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: PAGE })
    answer = () => new Response(JSON.stringify({ version: '0.1.0-beta.3' }), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: DOWNLOAD_PAGE })
    answer = () => new Response(JSON.stringify({ version: '0.1.0-beta.3', page: 'https://evil.example/download' }), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: DOWNLOAD_PAGE })
  })

  it('a file just under the cap is read; the cap is what one small object needs', async () => {
    const padded = JSON.stringify(FILE)
    answer = () => new Response(padded + ' '.repeat(UPDATE_ANSWER_MAX_BYTES - padded.length), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: PAGE })
    answer = () => new Response(padded + ' '.repeat(UPDATE_ANSWER_MAX_BYTES - padded.length + 1), { status: 200 })
    await expect(checkForUpdate(deps())).rejects.toThrow(UPDATE_NOT_CHECKED)
  })

  it('answers "newest" when nothing newer is out', async () => {
    expect(await checkForUpdate(deps('0.1.0-beta.3'))).toEqual({ kind: 'newest' })
    expect(await checkForUpdate(deps('0.2.0'))).toEqual({ kind: 'newest' })
  })

  it('the app’s own version unreadable: no request, and a plain sentence', async () => {
    await expect(checkForUpdate(deps('dev'))).rejects.toThrow(UPDATE_NOT_CHECKED)
    expect(fetched).toHaveLength(0)
  })

  it.each([
    ['a 404 (no such file)', () => new Response('Not Found', { status: 404 })],
    ['a 403', () => new Response('{"message":"forbidden"}', { status: 403 })],
    ['a 200 that is an object with no version', () => new Response('{"message":"odd"}', { status: 200 })],
    ['a 200 that is a list (GitHub’s old answer)', () => new Response(JSON.stringify([{ draft: false, tag_name: 'v9.0.0' }]), { status: 200 })],
    ['a 200 that is a string', () => new Response('"0.1.0-beta.3"', { status: 200 })],
    ['a 200 that is a number', () => new Response('3', { status: 200 })],
    ['a 200 that is null', () => new Response('null', { status: 200 })],
    ['a 200 whose version is a tag', () => new Response(JSON.stringify({ version: 'v0.1.0-beta.3', page: PAGE }), { status: 200 })],
    ['a 200 that is not JSON', () => new Response('<html>', { status: 200 })],
    ['an empty 200', () => new Response(null, { status: 200 })],
    // A file that would read as newer, padded past the cap: refused because of its size, not its form.
    ['an answer past the cap', () => new Response(JSON.stringify(FILE) + ' '.repeat(UPDATE_ANSWER_MAX_BYTES), { status: 200 })],
    // A file that would read as newer, under a status that is not 200.
    ['a file under a 404', () => new Response(JSON.stringify(FILE), { status: 404 })],
    ['a file under a 203', () => new Response(JSON.stringify(FILE), { status: 203 })],
    ['a redirect refused', () => Promise.reject(new TypeError('fetch failed', { cause: new Error('unexpected redirect') }))]
  ])('%s is "could not check", with no address or status on it', async (_what, make) => {
    answer = make
    const err = await checkForUpdate(deps()).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe(UPDATE_NOT_CHECKED)
  })

  it('too slow and no network are the app’s own sentences', async () => {
    answer = () => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
    await expect(checkForUpdate(deps())).rejects.toThrow(PLAIN_TOO_SLOW)
    answer = () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }))
    await expect(checkForUpdate(deps())).rejects.toThrow(PLAIN_NO_NETWORK)
  })

  it('the request carries the 10-second limit, and no other', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    try {
      await checkForUpdate(deps())
      expect(timeout.mock.calls).toEqual([[UPDATE_TIMEOUT_MS]])
      expect(fetched[0].init.signal).toBe(timeout.mock.results[0].value)
    } finally {
      timeout.mockRestore()
    }
  })

  /** A network that never answers: it gives up only when the request's own signal does. */
  const hangs = (body: boolean): UpdateDeps => ({
    version: () => '0.1.0-beta.2',
    timeoutMs: 30,
    fetch: (url, init) =>
      new Promise<Response>((resolve, reject) => {
        fetched.push({ url, init })
        const signal = init.signal as AbortSignal
        if (!body) {
          signal.addEventListener('abort', () => reject(signal.reason))
          return
        }
        // One piece of the list, then nothing more and never an end, until the signal gives up.
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"version":'))
            signal.addEventListener('abort', () => controller.error(signal.reason))
          }
        })
        resolve(new Response(stream, { status: 200 }))
      })
  })

  it('a list that never comes is "too slow" once the limit passes', async () => {
    await expect(checkForUpdate(hangs(false))).rejects.toThrow(PLAIN_TOO_SLOW)
  })

  it('a list that starts and never ends is "too slow" too: the limit holds over the reading', async () => {
    await expect(checkForUpdate(hangs(true))).rejects.toThrow(PLAIN_TOO_SLOW)
  })

  it('Check now offers nothing for Later: the row has no Later, and the bar’s Later puts off only what the bar showed', async () => {
    expect(laterUpdate()).toBeNull()
    await checkForUpdate(deps('0.1.0-beta.3'))
    expect(laterUpdate()).toBeNull()
    await checkForUpdate(deps())
    expect(laterUpdate()).toBeNull()
  })
})

describe('the launch check', () => {
  let shown: unknown[] = []
  let logged: string[] = []
  let timers: { run: () => void; ms: number }[] = []

  const launch = (o: Partial<LaunchDeps> = {}): LaunchDeps => ({
    ...deps(),
    packaged: true,
    notice: () => true,
    later: () => '',
    show: (found) => shown.push(found),
    log: (message) => logged.push(message),
    setTimer: (run, ms) => timers.push({ run, ms }),
    ...o
  })

  beforeEach(() => {
    shown = []
    logged = []
    timers = []
  })

  it('never runs while the app is not packaged', () => {
    expect(scheduleLaunchCheck(launch({ packaged: false }))).toBe(false)
    expect(timers).toHaveLength(0)
  })

  it('runs once, 15 seconds after the window is ready, however often the window is ready', () => {
    expect(scheduleLaunchCheck(launch())).toBe(true)
    expect(scheduleLaunchCheck(launch())).toBe(false)
    expect(timers.map((t) => t.ms)).toEqual([UPDATE_LAUNCH_DELAY_MS])
    // Set, not run: nothing is asked until the timer fires.
    expect(fetched).toHaveLength(0)
  })

  it('with the switch off (read when it runs), asks nothing', async () => {
    await launchCheck(launch({ notice: () => false }))
    expect(fetched).toHaveLength(0)
    expect(shown).toEqual([])
  })

  it('hands the window a newer version with its page', async () => {
    await launchCheck(launch())
    expect(shown).toEqual([{ version: '0.1.0-beta.3', page: PAGE }])
    expect(logged).toEqual([])
  })

  it('Later puts off the version the bar showed, even after Check now found a newer one', async () => {
    await launchCheck(launch())
    expect(laterUpdate()).toBe('0.1.0-beta.3')
    answer = () => new Response(JSON.stringify({ version: '0.2.0', page: PAGE }), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.2.0', page: PAGE })
    expect(laterUpdate()).toBe('0.1.0-beta.3')
  })

  it('shows nothing for the version put off with Later, and shows a still newer one', async () => {
    await launchCheck(launch({ later: () => '0.1.0-beta.3' }))
    expect(shown).toEqual([])
    await launchCheck(launch({ later: () => '0.1.0-beta.2' }))
    expect(shown).toHaveLength(1)
  })

  it('a failure is one line in the log and nothing on screen, and never throws', async () => {
    answer = () => new Response('Not Found', { status: 404 })
    await expect(launchCheck(launch())).resolves.toBeUndefined()
    expect(shown).toEqual([])
    expect(logged).toEqual([`the update check failed: ${UPDATE_NOT_CHECKED}`])
    // A log that throws is not the app's end either.
    await expect(
      launchCheck(
        launch({
          log: () => {
            throw new Error('disk full')
          }
        })
      )
    ).resolves.toBeUndefined()
  })

  it('the app’s own version unreadable: no request, one line', async () => {
    await launchCheck(launch({ version: () => '' }))
    expect(fetched).toHaveLength(0)
    expect(shown).toEqual([])
    expect(logged).toHaveLength(1)
  })

  it('a newer version whose page is not the owner’s is shown with the fixed download page', async () => {
    answer = () => new Response(JSON.stringify({ version: '0.2.0', page: 'https://evil.example/x' }), { status: 200 })
    await launchCheck(launch())
    expect(shown).toEqual([{ version: '0.2.0', page: DOWNLOAD_PAGE }])
  })

  it('a file naming the app’s own version, or an older one, shows nothing', async () => {
    for (const version of ['0.1.0-beta.2', '0.1.0-beta.1']) {
      answer = () => new Response(JSON.stringify({ version, page: PAGE }), { status: 200 })
      await launchCheck(launch())
    }
    expect(shown).toEqual([])
    expect(logged).toEqual([])
  })

  it('nothing of the answer reaches the log: not its status, its headers or its text', async () => {
    const secret = 'cf-ray-SECRET-7f3a'
    for (const make of [
      () => new Response(`<html>${secret}</html>`, { status: 500, headers: { 'cf-ray': secret, 'set-cookie': `a=${secret}` } }),
      () => new Response(`{"version":"${secret}"}`, { status: 200, headers: { 'cf-ray': secret } }),
      () => new Response(`not json ${secret}`, { status: 200, headers: { 'cf-ray': secret } })
    ]) {
      answer = make
      await launchCheck(launch())
    }
    expect(logged).toEqual(Array(3).fill(`the update check failed: ${UPDATE_NOT_CHECKED}`))
    expect(logged.join('\n')).not.toContain(secret)
    expect(logged.join('\n')).not.toMatch(/500/)
  })
})
