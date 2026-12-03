import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RELEASES_ADDRESS, RELEASE_PAGE_PREFIX, UPDATE_LAUNCH_DELAY_MS, UPDATE_NOT_CHECKED, UPDATE_ANSWER_MAX_BYTES, UPDATE_TIMEOUT_MS } from '@shared/update'
import { PLAIN_NO_NETWORK, PLAIN_TOO_SLOW } from '@shared/errorText'
import { checkForUpdate, forgetUpdate, laterUpdate, launchCheck, scheduleLaunchCheck, type LaunchDeps, type UpdateDeps } from '../src/main/update'

/*
 * The update notice, main's half (src/main/update.ts), with Node's fetch
 * stood in: no network. What it holds: one request, to the fixed list, with
 * nothing of the person's or the app's version in it and no redirect
 * followed; nothing else fetched (never a release's files); a failure is one
 * of the app's sentences; the launch check runs in a packaged app only, once,
 * with the switch on, and its failure is a line in the log and nothing more.
 */

const page = (tag: string): string => `${RELEASE_PAGE_PREFIX}tag/${tag}`
const LIST = [
  {
    draft: false,
    prerelease: true,
    tag_name: 'v0.1.0-beta.3',
    html_url: page('v0.1.0-beta.3'),
    assets: [{ browser_download_url: 'https://github.com/spyki-a/forge/releases/download/v0.1.0-beta.3/3dit.exe' }]
  },
  { draft: false, prerelease: true, tag_name: 'v0.1.0-beta.2', html_url: page('v0.1.0-beta.2'), assets: [] }
]

let fetched: { url: string; init: RequestInit }[] = []
let answer: () => Response | Promise<Response> = () => new Response(JSON.stringify(LIST), { status: 200 })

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
  answer = () => new Response(JSON.stringify(LIST), { status: 200 })
})

afterEach(() => forgetUpdate())

describe('Check now: the one request', () => {
  it('asks the fixed list once, with no key, no cookie, nothing of the app’s version, and no redirect followed', async () => {
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.1.0-beta.3', page: page('v0.1.0-beta.3') })
    expect(fetched.map((f) => f.url)).toEqual([RELEASES_ADDRESS])
    const init = fetched[0].init
    expect(init.method).toBe('GET')
    expect(init.redirect).toBe('error')
    expect(init.credentials).toBe('omit')
    expect(init.body).toBeUndefined()
    expect(init.signal).toBeInstanceOf(AbortSignal)
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
    expect(headers['user-agent']).toBe('3dit')
    expect(Object.keys(headers).sort()).toEqual(['accept', 'user-agent'])
    // Nothing about the app or the person rides on the request.
    expect(JSON.stringify(fetched)).not.toContain('0.1.0-beta.2')
  })

  it('fetches nothing else: not a release’s files, not its page', async () => {
    await checkForUpdate(deps())
    expect(fetched).toHaveLength(1)
    expect(fetched.some((f) => f.url.includes('/download/'))).toBe(false)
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
    ['a 404 (no such list)', () => new Response('Not Found', { status: 404 })],
    ['a 403 (GitHub’s rate limit)', () => new Response('{"message":"API rate limit exceeded"}', { status: 403 })],
    ['a 200 that is not a list', () => new Response('{"message":"odd"}', { status: 200 })],
    ['a 200 that is not JSON', () => new Response('<html>', { status: 200 })],
    // A list that would read as newer, padded past the cap: refused because of its size, not its form.
    ['an answer past the cap', () => new Response(JSON.stringify(LIST) + ' '.repeat(UPDATE_ANSWER_MAX_BYTES), { status: 200 })],
    // A list that would read as newer, under a status that is not 200.
    ['a list under a 404', () => new Response(JSON.stringify(LIST), { status: 404 })],
    ['a list under a 203', () => new Response(JSON.stringify(LIST), { status: 203 })],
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
            controller.enqueue(new TextEncoder().encode('[{"draft":false,'))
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
    expect(shown).toEqual([{ version: '0.1.0-beta.3', page: page('v0.1.0-beta.3') }])
    expect(logged).toEqual([])
  })

  it('Later puts off the version the bar showed, even after Check now found a newer one', async () => {
    await launchCheck(launch())
    expect(laterUpdate()).toBe('0.1.0-beta.3')
    answer = () =>
      new Response(JSON.stringify([{ draft: false, tag_name: 'v0.2.0', html_url: page('v0.2.0') }, ...LIST]), { status: 200 })
    expect(await checkForUpdate(deps())).toEqual({ kind: 'newer', version: '0.2.0', page: page('v0.2.0') })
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

  it('a newer release whose page is not the project’s is shown with no page', async () => {
    answer = () => new Response(JSON.stringify([{ draft: false, tag_name: 'v0.2.0', html_url: 'https://evil.example/x' }]), { status: 200 })
    await launchCheck(launch())
    expect(shown).toEqual([{ version: '0.2.0', page: null }])
  })
})
