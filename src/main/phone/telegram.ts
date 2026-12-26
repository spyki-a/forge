import { isBotKey } from '@shared/telegramKey'
import { CHROMIUM_PROXY_ERRORS, chromiumCode } from '../net/chromiumFetch'
import { answerHead } from '../report'

/**
 * The only file that knows Telegram, and the one function in the app that puts
 * the key into an address.
 *
 * IT NEVER THROWS AND HANDS ON NOTHING IT CAUGHT. The address holds the key, so
 * an error may (Node prints the whole address of one it cannot parse, measured
 * with a made-up key), and so does a Response's own `url`. What comes out is
 * Telegram's result or one short code. Its `description` can quote a piece of
 * our message, so it is looked at here for one fixed phrase and goes no further.
 *
 * What the codes mean is read from Telegram's published server (Client.cpp,
 * ClientManager.cpp), since its page explains only 429; the live one may differ,
 * so anything not known here is 'lost', which is tried again, and nothing ends
 * the listening.
 */

/** What Telegram allows a long poll to wait, well inside its own 50 s. */
export const POLL_S = 30
/** Telegram stops at 4 MiB. A smaller cap would jam the door: an answer that is not read is never confirmed, and comes again. */
export const POLL_BYTES = 5 * 1024 * 1024

export type Why =
  /** Not accepted, or not a key at all. */
  | 'key'
  /** Another reader has the bot, or a webhook. */
  | 'taken'
  /** Too many at once: again after `waitS`. */
  | 'wait'
  /** The person blocked the bot. */
  | 'shut'
  /** An edit that changes nothing: the words are there already. */
  | 'same'
  /** This message, as it is, never. */
  | 'refused'
  /** It never left for Telegram: no internet, or the way there is blocked. */
  | 'unreached'
  /** It left, and no answer came that can be read: Telegram may have it, or not. */
  | 'lost'
  /** Dropped here, on purpose. */
  | 'stopped'

export type Answer =
  /** `now`: Telegram's own clock, in seconds, since this computer's may be wrong; null when it gave none. */
  { ok: true; result: unknown; now: number | null } | { ok: false; why: Why; waitS?: number }

export interface AskOptions {
  limitMs?: number
  maxBytes?: number
  signal?: AbortSignal
}
export type Ask = (method: string, params?: Record<string, unknown>, o?: AskOptions) => Promise<Answer>

/** Chromium's codes for a connection that was never made. Any other failure may have come after the request. */
const NEVER_LEFT = new Set([
  ...CHROMIUM_PROXY_ERRORS,
  'ERR_INTERNET_DISCONNECTED',
  'ERR_NAME_NOT_RESOLVED',
  'ERR_NAME_RESOLUTION_FAILED',
  'ERR_DNS_TIMED_OUT',
  'ERR_ADDRESS_UNREACHABLE',
  'ERR_CONNECTION_REFUSED',
  'ERR_CONNECTION_TIMED_OUT',
  'ERR_SSL_PROTOCOL_ERROR'
])

function neverLeft(err: unknown): boolean {
  const code = chromiumCode((err as { message?: unknown } | null)?.message)
  return code !== null && (NEVER_LEFT.has(code) || code.startsWith('ERR_CERT_'))
}

function answerFrom(text: string, date: string | null): Answer {
  let body: { ok?: unknown; result?: unknown; error_code?: unknown; description?: unknown; parameters?: { retry_after?: unknown } } | null
  try {
    body = JSON.parse(text) as typeof body
  } catch {
    // A page of somebody else's, or an answer cut at the cap: never a list read half.
    return { ok: false, why: 'lost' }
  }
  if (body?.ok === true) {
    const now = Date.parse(date ?? '')
    return { ok: true, result: body.result, now: Number.isNaN(now) ? null : now / 1000 }
  }
  switch (body?.error_code) {
    case 401:
    case 404:
    case 421:
      return { ok: false, why: 'key' }
    case 403:
      return { ok: false, why: 'shut' }
    case 409:
      return { ok: false, why: 'taken' }
    case 429: {
      const s = Number(body.parameters?.retry_after)
      return { ok: false, why: 'wait', waitS: s > 0 ? s : 5 }
    }
    case 400:
      return { ok: false, why: /\bis not modified\b/.test(String(body.description)) ? 'same' : 'refused' }
    default:
      return { ok: false, why: 'lost' }
  }
}

export function telegram(key: string, o: { fetch: typeof globalThis.fetch }): Ask {
  return async (method, params = {}, { limitMs = 30_000, maxBytes = 256 * 1024, signal } = {}) => {
    // Before any address is made: what cannot be parsed as one is printed whole by whoever tries.
    if (!isBotKey(key)) return { ok: false, why: 'key' }
    if (signal?.aborted) return { ok: false, why: 'stopped' }
    const stop = new AbortController()
    let end = (): void => undefined
    // Beside the signal: a request that would not be stopped must not leave the phone unheard, with "Listening" on the page.
    const over = new Promise<never>((_, reject) => {
      end = () => {
        stop.abort()
        reject(new Error('over'))
      }
    })
    const timer = setTimeout(end, limitMs)
    signal?.addEventListener('abort', end, { once: true })
    const request = async (): Promise<Answer> => {
      const response = await o.fetch(`https://api.telegram.org/bot${key}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': '3dit' },
        body: JSON.stringify(params),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: stop.signal
      })
      return answerFrom(await answerHead(response, maxBytes), response.headers.get('date'))
    }
    try {
      return await Promise.race([request(), over])
    } catch (err) {
      return { ok: false, why: signal?.aborted ? 'stopped' : neverLeft(err) ? 'unreached' : 'lost' }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', end)
    }
  }
}
