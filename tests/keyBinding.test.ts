import { describe, expect, it } from 'vitest'
import {
  KEY_BINDING_SENTENCES,
  KEY_FOR_ANOTHER_ADDRESS,
  KEY_NEEDS_HTTPS,
  keyOriginOf,
  keyRule,
  keyStateLine,
  withAddressScheme
} from '@shared/director/keyBinding'
import { plainError } from '@shared/errorText'
import { DEFAULT_OPENAI, openaiChatUrl, openaiConfigured, openaiModelsUrl } from '@shared/director/provider'

/*
 * The hosted key's binding rule (security review B7), pure: the saved
 * address, the saved key and where it was bound, and the URL being asked in;
 * whether the key is sent, and the Settings row's state, out.
 *
 * Written from the side of whoever wants the key: a half-typed address, the
 * same host over plain http, a host one letter short, another host the page
 * pointed the box at, a request the server sends on elsewhere. None of them
 * may get it. The tests in tests/directorMain.test.ts run the same attacks
 * through main's real requests against a fake fetch.
 */

const KEY = 'sk-proj-BINDING-0123456789abcdef'
const HOME = 'https://api.example.com'
const bound = (address: string, askUrl?: string) =>
  keyRule({ address, apiKey: KEY, keyOrigin: HOME, ...(askUrl !== undefined ? { askUrl } : {}) })

describe('the key goes only to the address it was saved for', () => {
  it('is sent to its own address, its path changed or not', () => {
    for (const address of ['https://api.example.com/v1', 'https://api.example.com/v2', 'https://API.example.com/v1/', 'api.example.com/v1', 'https://api.example.com:443/v1']) {
      expect(bound(address), address).toEqual({ send: true, state: 'ready' })
      expect(bound(address, openaiModelsUrl(address)).send, address).toBe(true)
      expect(bound(address, openaiChatUrl(address)).send, address).toBe(true)
    }
  })

  it('is never sent while the box holds a half-typed or another address', () => {
    for (const address of ['h', 'ht', 'htt', 'http', 'https:', 'api', 'api.example.co', 'api.example.com.evil.example', 'https://evil.example/v1', 'https://api.example.com:8443/v1', 'https://evil.example#@api.example.com', 'https://api.example.com@evil.example/v1', '']) {
      const rule = bound(address)
      expect(rule.send, address).toBe(false)
      expect(rule.state, address).toBe('otherAddress')
    }
  })

  it('is never sent over plain http to the same host, or to any host that is not this computer', () => {
    // The same host over http is another address: the key was saved for https.
    expect(bound('http://api.example.com/v1')).toEqual({ send: false, state: 'otherAddress' })
    // A key saved FOR a plain http address elsewhere (an old settings file) is kept and never sent.
    for (const address of ['http://api.example.com/v1', 'http://192.168.1.20:1234/v1', 'http://0.0.0.0:1234/v1', 'http://studio.local:1234/v1']) {
      const rule = keyRule({ address, apiKey: KEY, keyOrigin: keyOriginOf(address) })
      expect(rule, address).toEqual({ send: false, state: 'notSecure' })
    }
  })

  it('goes over plain http to this computer only when it was saved for that very address', () => {
    for (const address of ['http://127.0.0.1:1234/v1', 'http://localhost:1234/v1', 'http://[::1]:1234/v1', 'localhost:1234/v1']) {
      expect(keyRule({ address, apiKey: KEY, keyOrigin: keyOriginOf(address) }), address).toEqual({ send: true, state: 'ready' })
    }
    // A hosted key never reaches LM Studio's port, where any program of this computer may be listening.
    expect(bound('http://127.0.0.1:1234/v1')).toEqual({ send: false, state: 'otherAddress' })
  })

  it('is never sent to a URL on another address, even with the box unchanged', () => {
    for (const askUrl of ['https://evil.example/v1/models', 'http://api.example.com/v1/models', 'https://api.example.com:8443/v1/models', 'not a url']) {
      expect(bound('https://api.example.com/v1', askUrl).send, askUrl).toBe(false)
    }
  })

  it('is bound to nothing when it has no address beside it', () => {
    for (const keyOrigin of [undefined, '']) {
      expect(keyRule({ address: 'https://api.example.com/v1', apiKey: KEY, keyOrigin })).toEqual({ send: false, state: 'otherAddress' })
    }
  })

  it('has nothing to send with no key', () => {
    expect(keyRule({ address: 'https://api.example.com/v1', apiKey: '  ', keyOrigin: HOME })).toEqual({ send: false, state: 'none' })
  })
})

describe('an address with no scheme', () => {
  it('is https, unless it names this computer', () => {
    expect(withAddressScheme('api.openai.com/v1')).toBe('https://api.openai.com/v1')
    expect(withAddressScheme(' generativelanguage.googleapis.com/v1beta/openai ')).toBe('https://generativelanguage.googleapis.com/v1beta/openai')
    expect(withAddressScheme('localhost:1234/v1')).toBe('http://localhost:1234/v1')
    expect(withAddressScheme('127.0.0.1:1234')).toBe('http://127.0.0.1:1234')
    expect(withAddressScheme('[::1]:1234')).toBe('http://[::1]:1234')
    expect(withAddressScheme('http://api.example.com')).toBe('http://api.example.com')
    expect(keyOriginOf('api.example.com/v1')).toBe(HOME)
    expect(keyOriginOf('ftp://api.example.com')).toBe('')
  })

  it('is asked over https by the OpenAI-shaped urls, and this computer still over http', () => {
    expect(openaiModelsUrl('api.example.com/v1')).toBe('https://api.example.com/v1/models')
    expect(openaiChatUrl('api.example.com')).toBe('https://api.example.com/v1/chat/completions')
    expect(openaiChatUrl('localhost:1234/')).toBe('http://localhost:1234/v1/chat/completions')
  })
})

describe('configured enough to ask', () => {
  it('needs a key that goes to this address, unless the address is this computer', () => {
    expect(openaiConfigured(DEFAULT_OPENAI)).toBe(true)
    expect(openaiConfigured({ baseUrl: 'https://api.example.com/v1', model: '', apiKey: KEY, keyOrigin: HOME })).toBe(true)
    // A key with nowhere bound, bound elsewhere, or for plain http elsewhere: nothing to ask with.
    expect(openaiConfigured({ baseUrl: 'https://api.example.com/v1', model: '', apiKey: KEY })).toBe(false)
    expect(openaiConfigured({ baseUrl: 'https://evil.example/v1', model: '', apiKey: KEY, keyOrigin: HOME })).toBe(false)
    expect(openaiConfigured({ baseUrl: 'http://192.168.1.20/v1', model: '', apiKey: KEY, keyOrigin: 'http://192.168.1.20' })).toBe(false)
  })
})

describe('the row says it plainly', () => {
  it('has a line for a key saved elsewhere and for plain http, and none otherwise', () => {
    expect(keyStateLine('otherAddress')).toBe(KEY_FOR_ANOTHER_ADDRESS)
    expect(keyStateLine('notSecure')).toBe(KEY_NEEDS_HTTPS)
    expect(keyStateLine('ready')).toBeNull()
    expect(keyStateLine('none')).toBeNull()
  })

  it('in words the screen allows, unchanged by plainError, with no key in them', () => {
    for (const line of KEY_BINDING_SENTENCES) {
      expect(plainError(line), line).toBe(line)
      expect(plainError(new Error(`Error invoking remote method 'director:complete': Error: ${line}`)), line).toBe(line)
      expect(line, line).not.toMatch(/\b(?:origin|scheme|redirect|token|cors|ipc|unc)\b/i)
      expect(line).not.toContain('sk-')
    }
  })
})
