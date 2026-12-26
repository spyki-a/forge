import { inspect } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { POLL_BYTES, telegram, type Answer } from '../src/main/phone/telegram'
import { KEY } from './fixtures/pretendTelegram'

/*
 * The one function that writes the key into an address: what it asks, what it
 * makes of each answer, and that nothing it hands on, whatever went wrong, has
 * the key or a word of Telegram's in it.
 */

const SECRET = KEY.split(':')[1]
type Fetch = typeof globalThis.fetch
const answering = (body: unknown, init: ResponseInit = {}): Fetch => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), init)
const refusing = (error_code: number, description = 'made up', parameters?: object): Fetch => answering({ ok: false, error_code, description, parameters }, { status: error_code })
/** At its worst: Node writes the address into the message, and either may hang it on the error. Chromium's message is its code alone. */
const failing = (message: string): Fetch => async (url) => {
  throw Object.assign(new TypeError(message.startsWith('net::') ? message : `${message} ${String(url)}`), { cause: new Error(String(url)), url, code: 'ERR_INVALID_URL' })
}
const ask = (fetch: Fetch, key = KEY): Promise<Answer> => telegram(key, { fetch })('getMe')
afterEach(() => vi.useRealTimers())

describe('a request', () => {
  it('is a POST with its words in the body, no cookie, no redirect followed, nothing kept', async () => {
    const seen: [string, RequestInit][] = []
    const got = await telegram(KEY, { fetch: async (url, init) => (seen.push([String(url), init!]), new Response('{"ok":true,"result":{"x":1}}', { headers: { date: 'Mon, 28 Dec 2026 09:00:00 GMT' } })) })('sendMessage', { chat_id: 5, text: 'नमस्ते' })
    expect(got).toEqual({ ok: true, result: { x: 1 }, now: Date.UTC(2026, 11, 28, 9) / 1000 })
    const [url, init] = seen[0]
    expect(url).toBe(`https://api.telegram.org/bot${KEY}/sendMessage`)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json' } })
    expect(JSON.parse(String(init.body))).toEqual({ chat_id: 5, text: 'नमस्ते' })
  })

  it('no address is ever made of what is not a key', async () => {
    const asked = vi.fn()
    for (const bad of ['', `${KEY}/../x`, `${KEY}\n`, `${KEY} `, 'x']) expect(await ask(asked, bad)).toEqual({ ok: false, why: 'key' })
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('what each answer means', () => {
  it.each<[string, Fetch, Answer]>([
    ['401', refusing(401, 'Unauthorized'), { ok: false, why: 'key' }],
    ['404', refusing(404, 'Not Found'), { ok: false, why: 'key' }],
    ['421', refusing(421, 'Misdirected Request'), { ok: false, why: 'key' }],
    ['409', refusing(409, 'Conflict: terminated by other getUpdates request'), { ok: false, why: 'taken' }],
    ['403', refusing(403, 'Forbidden: bot was blocked by the user'), { ok: false, why: 'shut' }],
    ['400', refusing(400, 'Bad Request: can’t parse entities'), { ok: false, why: 'refused' }],
    ['400 to the same edit', refusing(400, 'Bad Request: message is not modified: specified new message content'), { ok: false, why: 'same' }],
    ['429', refusing(429, 'Too Many Requests', { retry_after: 7 }), { ok: false, why: 'wait', waitS: 7 }],
    ['429 with no number', refusing(429), { ok: false, why: 'wait', waitS: 5 }],
    ['500', refusing(500), { ok: false, why: 'lost' }],
    ['a code of next year', refusing(499), { ok: false, why: 'lost' }],
    ['a page of somebody else’s, with a good status', answering('<html>Sign in to this Wi-Fi</html>'), { ok: false, why: 'lost' }],
    ['a list cut in half', answering('{"ok":true,"result":[{"update_id":1},'), { ok: false, why: 'lost' }],
    ['null', answering('null'), { ok: false, why: 'lost' }],
    ['no internet', failing('net::ERR_INTERNET_DISCONNECTED'), { ok: false, why: 'unreached' }],
    ['no such name', failing('net::ERR_NAME_NOT_RESOLVED'), { ok: false, why: 'unreached' }],
    ['a certificate that is not Telegram’s', failing('net::ERR_CERT_AUTHORITY_INVALID'), { ok: false, why: 'unreached' }],
    // It may have come after the request: Telegram may have the message.
    ['a line that broke', failing('net::ERR_CONNECTION_RESET'), { ok: false, why: 'lost' }],
    ['the network changed under it', failing('net::ERR_NETWORK_CHANGED'), { ok: false, why: 'lost' }],
    ['anything else', failing('Failed to parse URL from'), { ok: false, why: 'lost' }]
  ])('%s', async (_, fetch, is) => {
    const got = await ask(fetch)
    expect(got).toEqual(is)
    // Printed as deep as it goes.
    expect(inspect(got, { depth: 20, showHidden: true })).not.toContain(SECRET)
    expect(inspect(got, { depth: 20, showHidden: true })).not.toMatch(/telegram|Bad Request|blocked/)
  })

  it('a day of messages, 4 MiB, is read whole; 6 MiB is refused whole and nothing of it counts', async () => {
    const list = (mib: number): unknown => ({ ok: true, result: Array.from({ length: mib * 64 }, (_, i) => ({ update_id: i, x: 'y'.repeat(16 * 1024 - 60) })) })
    const poll = (fetch: Fetch): Promise<Answer> => telegram(KEY, { fetch })('getUpdates', {}, { maxBytes: POLL_BYTES })
    const four = await poll(answering(list(4)))
    expect(four.ok && (four.result as unknown[]).length).toBe(256)
    expect(await poll(answering(list(6)))).toEqual({ ok: false, why: 'lost' })
  })
})

describe('a request that takes too long, or is not wanted any more', () => {
  const never: Fetch = (_, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error(`aborted ${KEY}`))))
  /** One that does not hear that it was stopped. */
  const deaf: Fetch = () => new Promise(() => undefined)

  it.each([['one that stops', never], ['one that would not', deaf]])('%s: ended at its limit, and at once when it is stopped', async (_, fetch) => {
    vi.useFakeTimers()
    const slow = telegram(KEY, { fetch })('getUpdates', {}, { limitMs: 45_000 })
    let got: Answer | null = null
    void slow.then((a) => (got = a))
    await vi.advanceTimersByTimeAsync(44_999)
    expect(got).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(got).toEqual({ ok: false, why: 'lost' })

    const stop = new AbortController()
    const dropped = telegram(KEY, { fetch })('getUpdates', {}, { signal: stop.signal })
    stop.abort()
    expect(await dropped).toEqual({ ok: false, why: 'stopped' })
    // Nothing of it is left behind: no clock, and no ear on the signal.
    expect(vi.getTimerCount()).toBe(0)
    expect(await telegram(KEY, { fetch })('getMe', {}, { signal: stop.signal })).toEqual({ ok: false, why: 'stopped' })
  })

  it('with no limit named: half a minute, and 256 KB', async () => {
    vi.useFakeTimers()
    let got: Answer | null = null
    void telegram(KEY, { fetch: deaf })('sendMessage').then((a) => (got = a))
    await vi.advanceTimersByTimeAsync(29_999)
    expect(got).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(got).toEqual({ ok: false, why: 'lost' })
    expect(await ask(answering({ ok: true, result: 'x'.repeat(250 * 1024) }))).toMatchObject({ ok: true })
    expect(await ask(answering({ ok: true, result: 'x'.repeat(260 * 1024) }))).toEqual({ ok: false, why: 'lost' })
  })

  it('an answer that stops in the middle is ended too', async () => {
    vi.useFakeTimers()
    const half: Fetch = async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"ok":true,')) }))
    const got = telegram(KEY, { fetch: half })('getMe', {}, { limitMs: 1000 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await got).toEqual({ ok: false, why: 'lost' })
  })
})
