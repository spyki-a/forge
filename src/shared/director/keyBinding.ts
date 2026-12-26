/**
 * The hosted model's key, bound to the address it was saved for (security
 * review B7).
 *
 * Before this, the key belonged to whatever the Server box said. The box
 * saved on every keystroke and each save asked the half-typed address for its
 * models with the key; an address typed with no `https://` was asked over
 * plain http; and anything that could change the address took the key with
 * it. Now the key is saved together with the address it was entered for (its
 * scheme, host and port: an "origin", a word that never reaches the screen),
 * and it goes out only to that address:
 *
 * - another address keeps the key saved but never sends it, and the Settings
 *   row says to enter it again for the new one;
 * - an address with no scheme is taken as https, unless it names this
 *   computer, where LM Studio and Ollama serve plain http;
 * - plain http carries the key only to this computer (localhost, 127.0.0.1,
 *   ::1), never across a network;
 * - a request that the server sends on to another address is not followed
 *   with the key (main/director.ts `askServer`).
 *
 * A key saved before this existed is bound once, to the address saved beside
 * it (main/store.ts `director`), so it keeps working with no step by the
 * person.
 *
 * Pure: no network, no file, so the rule is tested on its own
 * (tests/keyBinding.test.ts) and main only applies it.
 */

/** Whether the row has a key, and whether it goes to the address in the box. */
export type KeyState = 'none' | 'ready' | 'otherAddress' | 'notSecure'

/** The Settings row's line when the saved key belongs to another address. */
export const KEY_FOR_ANOTHER_ADDRESS = 'Your key was saved for another server address. Enter it again for this one.'
/** The Settings row's line when the address is plain http and not this computer. */
export const KEY_NEEDS_HTTPS =
  'Your key is sent only to an address that starts with https, or to a server on this computer. Change the address to use it.'
/** A keyed request the server tried to send on to another address: not followed. */
export const KEY_NOT_SENT_ON =
  'The server tried to send the request on to another address. Your key goes only to the address it was saved for, so it was not sent.'

/** Under a key being typed for a server on this computer, while the saved one belongs to another. */
export const KEY_REPLACES = 'A key is already saved, and 3dit keeps only one. Saving this one replaces it.'
/** Under a key being typed with no address saved: it would be saved for nowhere, and never sent. */
export const KEY_WAITS_FOR_ADDRESS = 'Type the server’s address first. Your key is saved for that address alone.'

/** The on-screen sentences of this rule, for the census and the plain-words check. */
export const KEY_BINDING_SENTENCES = [KEY_FOR_ANOTHER_ADDRESS, KEY_NEEDS_HTTPS, KEY_NOT_SENT_ON, KEY_REPLACES, KEY_WAITS_FOR_ADDRESS] as const

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i

/** This computer by the names it is reached by over plain http (the only http the key may travel). */
const THIS_COMPUTER = new Set(['localhost', '127.0.0.1', '::1'])

const hostName = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '').toLowerCase()

/**
 * Names that mean this computer for the default scheme, as the provider's
 * `isLoopback` reads them (0.0.0.0 among them: it never leaves the machine).
 * Only the default: the key's own rule is the stricter `THIS_COMPUTER`.
 */
function localForScheme(address: string): boolean {
  try {
    const host = hostName(new URL(`http://${address}`))
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0'
  } catch {
    return false
  }
}

/**
 * The OpenAI-shaped address with its scheme: as typed when it has one;
 * otherwise http for this computer and https for anywhere else. (It was http
 * for everything, so `api.openai.com/v1` went over plain http, key and all.)
 */
export function withAddressScheme(address: string): string {
  const trimmed = address.trim()
  if (HAS_SCHEME.test(trimmed)) return trimmed
  return `${localForScheme(trimmed) ? 'http' : 'https'}://${trimmed}`
}

/** An address's scheme, host and port, as the key is bound to them; '' when it is not an address. */
export function keyOriginOf(address: string): string {
  if (address.trim() === '') return ''
  try {
    const url = new URL(withAddressScheme(address))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.origin === 'null' ? '' : url.origin
  } catch {
    return ''
  }
}

/** What the rule is asked: the saved address, the saved key and where it was bound, and (for a request) its URL. */
export interface KeyAsk {
  /** The address in the Server box, as saved. */
  address: string
  /** The saved key ('' when none). */
  apiKey: string
  /** Where the key was saved for (`keyOriginOf` of the address then); absent or '' is nowhere. */
  keyOrigin: string | undefined
  /** The URL about to be asked, when it is a request: the key goes only where it was bound. */
  askUrl?: string
}

/**
 * Send the key or not, and the row's state.
 *
 * `send` is true only when there is a key, the address in the box is the one
 * it was saved for, that address is https or plain http to this computer, and
 * (for a request) the URL asked is on that same address.
 */
export function keyRule(ask: KeyAsk): { send: boolean; state: KeyState } {
  if (ask.apiKey.trim() === '') return { send: false, state: 'none' }
  const here = keyOriginOf(ask.address)
  if (!ask.keyOrigin || here === '' || here !== ask.keyOrigin) return { send: false, state: 'otherAddress' }
  const url = new URL(here)
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && THIS_COMPUTER.has(hostName(url)))
  if (!secure) return { send: false, state: 'notSecure' }
  if (ask.askUrl !== undefined && originOfUrl(ask.askUrl) !== ask.keyOrigin) return { send: false, state: 'ready' }
  return { send: true, state: 'ready' }
}

/** A full URL's origin, '' when it is not one. Never adds a scheme: a request's URL always has one. */
export function originOfUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.origin === 'null' ? '' : parsed.origin
  } catch {
    return ''
  }
}

/** The row's line for a key that is saved but not sent here, or null. */
export function keyStateLine(state: KeyState): string | null {
  if (state === 'otherAddress') return KEY_FOR_ANOTHER_ADDRESS
  if (state === 'notSecure') return KEY_NEEDS_HTTPS
  return null
}
