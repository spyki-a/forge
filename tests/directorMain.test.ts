import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { COMPLETION_TIMEOUT_MS, DEFAULT_DIRECTOR, PICTURE_NOT_OPENED, type DirectorConfig, type LlmStatus } from '@shared/director/provider'
import { getSettings, setSettings } from '../src/main/store'
import { KEY_FOR_ANOTHER_ADDRESS, KEY_NEEDS_HTTPS, KEY_NOT_SENT_ON } from '@shared/director/keyBinding'
import {
  complete,
  directorSettings,
  directorStatus,
  encodeImages,
  ollamaModels,
  onlyModelPatch,
  openaiModels,
  setDirectorSettings
} from '../src/main/director'

/**
 * The two clients, against a fetch that plays both servers.
 *
 * What is being checked is the REQUEST — that the schema goes out as the
 * grammar, that thinking is off unless asked, that sampling is pinned, that a
 * key goes only where it should — and what each server answer turns into for
 * the user. Nothing here talks to a real server; that is the evening's job,
 * in a terminal.
 */

const schema = {
  type: 'object',
  properties: { reasoning: { type: 'string' } },
  required: ['reasoning'],
  additionalProperties: false
}
const request = { system: 'You direct ads.', user: 'Brief: serum.', schema }

interface Served {
  /** Ollama's /api/tags: a list, or how it fails. */
  tags?: { name: string }[] | 'down' | 'error'
  /** The OpenAI shape's /v1/models: a list, or how it fails. */
  models?: { id: string }[] | 'down' | 'error'
  chat?: (body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>
}

/** Every request the fake servers saw, so a test can look at the body and headers. */
let seen: { url: string; body: Record<string, unknown> | null; headers: Record<string, string> }[] = []

function serve(what: Served): void {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    const headers = Object.fromEntries(
      Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])
    )
    seen.push({ url, body, headers })
    if (url.endsWith('/api/tags')) {
      if (what.tags === 'down' || what.tags === undefined) throw new TypeError('fetch failed')
      if (what.tags === 'error') return new Response('nope', { status: 500 })
      return Response.json({ models: what.tags })
    }
    if (url.endsWith('/models')) {
      if (what.models === 'down' || what.models === undefined) throw new TypeError('fetch failed')
      if (what.models === 'error') return new Response('{"error":{"message":"bad key sk-secret-123"}}', { status: 401 })
      return Response.json({ object: 'list', data: what.models })
    }
    if ((url.endsWith('/api/chat') || url.endsWith('/chat/completions')) && what.chat) {
      return what.chat(body ?? {}, init ?? {})
    }
    throw new Error(`unexpected ${url}`)
  })
}

const ollamaAnswer = (content: string, extra: Record<string, unknown> = {}): Response =>
  Response.json({
    message: { role: 'assistant', content },
    prompt_eval_count: 812,
    eval_count: 96,
    done_reason: 'stop',
    ...extra
  })

const openaiAnswer = (content: string, finish = 'stop'): Response =>
  Response.json({
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish }],
    usage: { prompt_tokens: 640, completion_tokens: 88 }
  })

const configured = (over: Partial<DirectorConfig> = {}): void => {
  setSettings({
    director: {
      ...DEFAULT_DIRECTOR,
      ollama: { ...DEFAULT_DIRECTOR.ollama, model: 'gemma4:e2b' },
      openai: { ...DEFAULT_DIRECTOR.openai, model: 'google/gemma-4-e2b' },
      ...over
    }
  })
}

beforeEach(() => {
  seen = []
  configured()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('directorStatus — Ollama', () => {
  it('says the server is not running', async () => {
    serve({ tags: 'down', models: 'down' })
    const [ollama] = await directorStatus()
    expect(ollama.ready).toBe(false)
    expect(ollama.reason).toContain('not running')
    expect(ollama.models).toBeUndefined()
  })

  it('asks for a model to be chosen and names the one worth choosing', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama } })
    // Two chat models: the person chooses (with one, it is used: Round 7, item 4, below).
    serve({ tags: [{ name: 'nomic-embed-text:latest' }, { name: 'llama3.1:8b' }, { name: 'qwen3.5:4b' }], models: 'down' })
    const [ollama] = await directorStatus()
    expect(ollama.ready).toBe(false)
    expect(ollama.reason).toBe('Choose a model in Settings > AI models. qwen3.5:4b is on this machine.')
    expect(ollama.models).toEqual(['nomic-embed-text:latest', 'llama3.1:8b', 'qwen3.5:4b'])
  })

  it('treats an untagged name as :latest, which is what Ollama does', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama, model: 'gemma4' } })
    serve({ tags: [{ name: 'gemma4:latest' }], models: 'down' })
    const [ollama] = await directorStatus()
    expect(ollama.ready).toBe(true)
    expect(ollama.reason).toBeNull()
  })

  it('tells the user what to pull when the chosen model is missing', async () => {
    serve({ tags: [{ name: 'qwen3.5:4b' }], models: 'down' })
    const [ollama] = await directorStatus()
    expect(ollama.ready).toBe(false)
    expect(ollama.reason).toContain('ollama pull gemma4:e2b')
  })

  it('says there is nothing pulled when the list is empty', async () => {
    serve({ tags: [], models: 'down' })
    const [ollama] = await directorStatus()
    expect(ollama.reason).toContain('no models')
  })

  it('lists models, and reports a server that answers badly', async () => {
    serve({ tags: [{ name: 'a:1' }, { name: 'b:2' }] })
    expect(await ollamaModels()).toEqual(['a:1', 'b:2'])
    serve({ tags: 'error' })
    await expect(ollamaModels()).rejects.toThrow('500')
  })
})

describe('directorStatus — OpenAI shape', () => {
  it('is local by its address, and says how to start LM Studio when nothing answers', async () => {
    serve({ tags: 'down', models: 'down' })
    const [, openai] = await directorStatus()
    expect(openai.kind).toBe('local')
    expect(openai.label).toContain('LM Studio')
    expect(openai.ready).toBe(false)
    expect(openai.reason).toContain('LM Studio')
    expect(openai.reason).toContain('127.0.0.1:1234')
  })

  it('is ready when the server lists the chosen model', async () => {
    serve({ tags: 'down', models: [{ id: 'google/gemma-4-e2b' }, { id: 'text-embedding-nomic-embed-text-v1.5' }] })
    const [, openai] = await directorStatus()
    expect(openai.ready).toBe(true)
    expect(openai.models).toEqual(['google/gemma-4-e2b', 'text-embedding-nomic-embed-text-v1.5'])
  })

  it('suggests a model when none is chosen, and says when the chosen one is not loaded', async () => {
    configured({ openai: { ...DEFAULT_DIRECTOR.openai } })
    serve({ tags: 'down', models: [{ id: 'text-embedding-nomic-embed-text-v1.5' }, { id: 'meta/llama-3.1-8b' }, { id: 'qwen/qwen3.5-4b' }] })
    let [, openai] = await directorStatus()
    expect(openai.reason).toBe('Choose a model in Settings > AI models. qwen/qwen3.5-4b is available.')

    configured({ openai: { ...DEFAULT_DIRECTOR.openai, model: 'google/gemma-4-e2b' } })
    serve({ tags: 'down', models: [{ id: 'qwen/qwen3.5-4b' }] })
    ;[, openai] = await directorStatus()
    expect(openai.ready).toBe(false)
    expect(openai.reason).toContain('not on the server')
  })

  it('is hosted by its address, wants a key, and never shows the key back', async () => {
    configured({ openai: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: '' } })
    serve({ tags: 'down', models: [{ id: 'm' }] })
    let [, openai] = await directorStatus()
    expect(openai.kind).toBe('hosted')
    expect(openai.ready).toBe(false)
    expect(openai.reason).toContain('key')

    configured({ openai: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-secret-123' } })
    serve({ tags: 'down', models: 'error' })
    ;[, openai] = await directorStatus()
    expect(openai.ready).toBe(false)
    expect(openai.reason).toContain('401')
    expect(openai.reason).not.toContain('sk-secret-123')
  })

  it('sends the key only when there is one', async () => {
    serve({ models: [{ id: 'x' }] })
    await openaiModels()
    expect(seen[0].headers.authorization).toBeUndefined()

    seen = []
    configured({ openai: { baseUrl: 'https://api.example.com/v1', model: 'x', apiKey: 'sk-k' } })
    serve({ models: [{ id: 'x' }] })
    await openaiModels()
    expect(seen[0].headers.authorization).toBe('Bearer sk-k')
  })
})

/*
 * Fine-tuning Round 7, item 4: a server with exactly ONE chat model loaded
 * and none chosen is used: the status saves that model, once, with a patch
 * that names the model alone (never the key), and answers ready; complete()
 * reads the config after its status, so the saved model is the one sent.
 * Two or more: the person still chooses. No request beyond the status's own.
 */
describe('one model loaded and none chosen', () => {
  const directorSaved = (): NonNullable<ReturnType<typeof getSettings>['director']> => getSettings().director!

  it('the patch names the one chat model alone, never a key, and only when none is saved and one is listed', () => {
    const lm = (models?: string[]): LlmStatus => ({ id: 'openai', label: 'x', kind: 'local', ready: false, reason: 'r', ...(models ? { models } : {}) })
    const ol = (models?: string[]): LlmStatus => ({ id: 'ollama', label: 'x', kind: 'local', ready: false, reason: 'r', ...(models ? { models } : {}) })
    const one = onlyModelPatch(lm(['text-embedding-nomic-embed-text-v1.5', 'qwen/qwen3.5-4b']), '')
    expect(one).toEqual({ openai: { model: 'qwen/qwen3.5-4b' } })
    expect(Object.keys(one!)).toEqual(['openai'])
    expect(Object.keys((one as { openai: object }).openai)).toEqual(['model'])
    const two = onlyModelPatch(ol(['gemma4:e2b']), '  ')
    expect(two).toEqual({ ollama: { model: 'gemma4:e2b' } })
    expect(Object.keys((two as { ollama: object }).ollama)).toEqual(['model'])
    expect(onlyModelPatch(lm(['a/b', 'c/d']), '')).toBeNull()
    expect(onlyModelPatch(lm(['qwen/qwen3.5-4b']), 'google/gemma-4-e2b')).toBeNull()
    expect(onlyModelPatch(lm(['nomic-embed-text']), '')).toBeNull()
    expect(onlyModelPatch(lm(), '')).toBeNull()
  })

  it('no server: nothing is saved, the rows ask as before', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    serve({ tags: 'down', models: 'down' })
    const [ollama, openai] = await directorStatus()
    expect([ollama.ready, openai.ready]).toEqual([false, false])
    expect(directorSaved().ollama.model).toBe('')
    expect(directorSaved().openai.model).toBe('')
  })

  it('LM Studio with one model and none chosen: saved once, ready, and the one complete() sends', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    serve({
      tags: 'down',
      models: [{ id: 'text-embedding-nomic-embed-text-v1.5' }, { id: 'qwen/qwen3.5-4b' }],
      chat: () => openaiAnswer('{"reasoning":"ok"}')
    })
    const [, openai] = await directorStatus()
    expect(openai.ready).toBe(true)
    expect(openai.reason).toBeNull()
    expect(directorSaved().openai.model).toBe('qwen/qwen3.5-4b')
    // The status asked each server once, and nothing more.
    expect(seen.map((s) => s.url.replace(/^https?:\/\/[^/]+/, ''))).toEqual(['/api/tags', '/v1/models'])

    // A fresh start with nothing chosen: complete() itself sends the model its own status saved.
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    seen = []
    const result = await complete(request)
    const chat = seen.find((s) => s.url.endsWith('/chat/completions'))!
    expect(chat.body!.model).toBe('qwen/qwen3.5-4b')
    expect(result.model).toBe('qwen/qwen3.5-4b')
  })

  it('Ollama with one model and none chosen: saved and ready; two models: nothing saved, still asked', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama } })
    serve({ tags: [{ name: 'nomic-embed-text:latest' }, { name: 'gemma4:e2b' }], models: 'down' })
    let [ollama] = await directorStatus()
    expect(ollama.ready).toBe(true)
    expect(directorSaved().ollama.model).toBe('gemma4:e2b')

    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama } })
    serve({ tags: [{ name: 'gemma4:e2b' }, { name: 'qwen3.5:4b' }], models: 'down' })
    ;[ollama] = await directorStatus()
    expect(ollama.ready).toBe(false)
    expect(ollama.reason).toContain('Choose a model')
    expect(directorSaved().ollama.model).toBe('')
  })

  it('the address changed while the list was out: nothing is saved, and the row answers as it would have', async () => {
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    serve({ tags: [{ name: 'gemma4:e2b' }], models: [{ id: 'qwen/qwen3.5-4b' }] })
    const served = globalThis.fetch
    // Each server's list answers only after the person has saved a new address for that row.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/tags')) setDirectorSettings({ ollama: { baseUrl: 'http://127.0.0.1:22222' } })
      if (url.endsWith('/models')) setDirectorSettings({ openai: { baseUrl: 'http://127.0.0.1:5678/v1' } })
      return served(url, init)
    })
    const [ollama, openai] = await directorStatus()
    expect(directorSaved().ollama.model).toBe('')
    expect(directorSaved().openai.model).toBe('')
    expect([ollama.ready, openai.ready]).toEqual([false, false])
    expect(ollama.reason).toContain('Choose a model')
    expect(openai.reason).not.toBeNull()

    // The same lists with the address left alone: each row's one model is saved, and the row is ready.
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    serve({ tags: [{ name: 'gemma4:e2b' }], models: [{ id: 'qwen/qwen3.5-4b' }] })
    const [ollama2, openai2] = await directorStatus()
    expect([ollama2.ready, openai2.ready]).toEqual([true, true])
    expect(directorSaved().ollama.model).toBe('gemma4:e2b')
    expect(directorSaved().openai.model).toBe('qwen/qwen3.5-4b')
  })

  it('a chosen model the server does not list is never replaced', async () => {
    configured({ openai: { ...DEFAULT_DIRECTOR.openai, model: 'google/gemma-4-e2b' } })
    serve({ tags: 'down', models: [{ id: 'qwen/qwen3.5-4b' }] })
    const [, openai] = await directorStatus()
    expect(openai.ready).toBe(false)
    expect(openai.reason).toContain('not on the server')
    expect(directorSaved().openai.model).toBe('google/gemma-4-e2b')
  })

  it('a hosted row with a key: its one model is saved, the key and its binding stay as they were', async () => {
    const KEY = 'sk-proj-ONLYMODEL-0123456789abcdef'
    configured({ provider: 'openai', ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai } })
    setDirectorSettings({ openai: { baseUrl: 'https://api.example.com/v1' } })
    setDirectorSettings({ openai: { apiKey: KEY } })
    const before = directorSaved().openai
    serve({ tags: 'down', models: [{ id: 'hosted-model-1' }] })
    const [, openai] = await directorStatus()
    expect(openai.ready).toBe(true)
    const after = directorSaved().openai
    expect(after.model).toBe('hosted-model-1')
    expect(after.apiKey).toBe(before.apiKey)
    expect(after.keyOrigin).toBe(before.keyOrigin)
    expect(after.keyOrigin).not.toBe('')
    // The key went only to its own /models ask, once; never into what the row answers.
    expect(seen.filter((s) => s.headers.authorization !== undefined).map((s) => s.url)).toEqual(['https://api.example.com/v1/models'])
    expect(JSON.stringify(openai)).not.toContain('ONLYMODEL')
    expect(JSON.stringify(directorSettings())).not.toContain('ONLYMODEL')
  })
})

describe('complete — Ollama', () => {
  it('sends the schema as the grammar, with thinking off and sampling pinned', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], models: 'down', chat: () => ollamaAnswer('{"reasoning":"ok"}') })
    const result = await complete({ ...request, maxTokens: 321 })

    const chat = seen.find((s) => s.url.endsWith('/api/chat'))!
    expect(chat.url).toBe('http://127.0.0.1:11434/api/chat')
    expect(chat.body).toMatchObject({
      model: 'gemma4:e2b',
      stream: false,
      think: false,
      format: schema,
      options: { temperature: 0, top_k: 1, num_predict: 321 }
    })
    const messages = chat.body!.messages as { role: string; content: string; images?: unknown }[]
    expect(messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(messages[0].content).toBe(request.system)
    expect(messages[1].content).toBe(request.user)
    // No pictures asked for, no `images` key — an empty list is not the same
    // as absent to every server.
    expect('images' in messages[1]).toBe(false)

    expect(result.text).toBe('{"reasoning":"ok"}')
    expect(result.provider).toBe('ollama')
    expect(result.model).toBe('gemma4:e2b')
    expect(result.promptTokens).toBe(812)
    expect(result.outputTokens).toBe(96)
    expect(result.truncated).toBe(false)
  })

  it('turns thinking on when the caller asks — the retry path for the format bug', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('{}') })
    await complete({ ...request, think: true })
    expect(seen.find((s) => s.url.endsWith('/api/chat'))!.body).toMatchObject({ think: true })
  })

  it('reports an answer that hit the token cap as truncated', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('{"reasoning":"ok', { done_reason: 'length' }) })
    expect((await complete(request)).truncated).toBe(true)
  })

  it('shows the sentence inside an Ollama error body, with the status', async () => {
    serve({
      tags: [{ name: 'gemma4:e2b' }],
      chat: () => new Response(JSON.stringify({ error: "model 'gemma4:e2b' not found" }), { status: 404 })
    })
    await expect(complete(request)).rejects.toThrow("Ollama returned 404. model 'gemma4:e2b' not found")
  })

  it('refuses an empty answer rather than handing back nothing to parse', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('   ') })
    await expect(complete(request)).rejects.toThrow('empty answer')
  })

  it('fails with every provider reason when nothing can run', async () => {
    serve({ tags: 'down', models: 'down' })
    await expect(complete(request)).rejects.toThrow(/not running.*LM Studio|LM Studio.*not running/s)
  })

  it('gives up on a model that never answers, and says so', async () => {
    vi.useFakeTimers()
    serve({ tags: [{ name: 'gemma4:e2b' }] })
    const status = vi.mocked(fetch)
    // The fake fetch has to honour the signal for the timeout to mean anything.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/chat')) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
      }
      return status(url, init)
    })

    const pending = complete(request)
    const failure = expect(pending).rejects.toThrow('did not answer in time')
    await vi.advanceTimersByTimeAsync(COMPLETION_TIMEOUT_MS + 1)
    await failure
  })
})

describe('complete — OpenAI shape', () => {
  const lmStudio = (): void => configured({ ollama: { ...DEFAULT_DIRECTOR.ollama } })

  it('sends the schema as a strict json_schema response format', async () => {
    lmStudio()
    serve({ tags: 'down', models: [{ id: 'google/gemma-4-e2b' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
    const result = await complete({ ...request, maxTokens: 222 })

    const chat = seen.find((s) => s.url.endsWith('/chat/completions'))!
    expect(chat.url).toBe('http://127.0.0.1:1234/v1/chat/completions')
    expect(chat.body).toMatchObject({
      model: 'google/gemma-4-e2b',
      stream: false,
      temperature: 0,
      max_tokens: 222,
      response_format: { type: 'json_schema', json_schema: { strict: true, schema } }
    })
    const messages = chat.body!.messages as { role: string; content: unknown }[]
    expect(messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(messages[1].content).toBe(request.user)
    expect(chat.headers.authorization).toBeUndefined()

    expect(result.provider).toBe('openai')
    expect(result.model).toBe('google/gemma-4-e2b')
    expect(result.promptTokens).toBe(640)
    expect(result.outputTokens).toBe(88)
    expect(result.truncated).toBe(false)
  })

  it('reports finish_reason length as truncated', async () => {
    lmStudio()
    serve({ tags: 'down', models: [{ id: 'google/gemma-4-e2b' }], chat: () => openaiAnswer('{"reasoning":"o', 'length') })
    expect((await complete(request)).truncated).toBe(true)
  })

  it('strips the key from an error body that echoes it', async () => {
    configured({
      ollama: { ...DEFAULT_DIRECTOR.ollama },
      openai: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-secret-123-long' }
    })
    serve({
      tags: 'down',
      models: [{ id: 'm' }],
      chat: () =>
        new Response(JSON.stringify({ error: { message: 'Incorrect API key provided: sk-secret-123-long' } }), {
          status: 401
        })
    })
    let message = ''
    await complete(request).catch((err: Error) => {
      message = err.message
    })
    expect(message).toContain('401')
    expect(message).toContain('Incorrect API key')
    expect(message).not.toContain('sk-secret-123-long')
    const chat = seen.find((s) => s.url.endsWith('/chat/completions'))!
    expect(chat.headers.authorization).toBe('Bearer sk-secret-123-long')
  })

  /*
   * A body used to be cut at 400 characters before the key was looked for —
   * by redactKey itself, and before that by errorSentence — so a key
   * straddling character 400 reached the message as a prefix nothing matched.
   *
   * The key is as long as a real one (OpenAI's project keys run past 160
   * characters). A short one hides the leak here: the outer redactKey prepends
   * "The server returned 401. " and cuts again, which happens to drop the last
   * 25 characters — all of a short key's prefix, and not much of a long one's.
   * Every straddling position, as text and in the OpenAI shape's envelope, on
   * the completion and on the status check.
   */
  it('strips a key that straddles where a long error body is cut', async () => {
    const key = `sk-proj-${'Q7w9E2r4T6y8U1i3'.repeat(8)}`
    const windows = Array.from({ length: key.length - 5 }, (_, i) => key.slice(i, i + 6))
    configured({
      ollama: { ...DEFAULT_DIRECTOR.ollama },
      openai: { baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: key }
    })
    for (let start = 400 - key.length + 1; start < 400; start++) {
      const echoed = `${'x'.repeat(start)}${key}${'y'.repeat(50)}`
      for (const body of [echoed, JSON.stringify({ error: { message: echoed } })]) {
        serve({ tags: 'down', models: [{ id: 'm' }], chat: () => new Response(body, { status: 401 }) })
        let message = ''
        await complete(request).catch((err: Error) => {
          message = err.message
        })
        expect(message, `completion, key at ${start}`).toContain('401')
        expect(windows.filter((w) => message.includes(w)), `completion, key at ${start}`).toEqual([])

        vi.stubGlobal('fetch', async (url: string) => {
          if (url.endsWith('/models')) return new Response(body, { status: 401 })
          throw new TypeError('fetch failed')
        })
        const [, openai] = await directorStatus()
        expect(openai.reason, `status, key at ${start}`).toContain('401')
        expect(windows.filter((w) => openai.reason!.includes(w)), `status, key at ${start}`).toEqual([])
      }
    }
  })

  it('is what auto picks when Ollama is down and LM Studio is up', async () => {
    serve({ tags: 'down', models: [{ id: 'google/gemma-4-e2b' }], chat: () => openaiAnswer('{}') })
    expect((await complete(request)).provider).toBe('openai')
  })

  it('is picked by auto over a ready Ollama, when it is on this computer (BETA.md R10)', async () => {
    // LM Studio is the only route measured here (docs/EVAL.md); Ollama never was.
    // Until R10 this case held the opposite order.
    serve({ tags: [{ name: 'gemma4:e2b' }], models: [{ id: 'google/gemma-4-e2b' }], chat: () => openaiAnswer('{}') })
    expect((await complete(request)).provider).toBe('openai')
    expect(seen.some((s) => s.url.endsWith('/api/chat'))).toBe(false)
  })
})

describe('complete — OpenAI shape, no reasoning (the Surface, 2026-11-30)', () => {
  /*
   * Each case names its own endpoint and model: an endpoint remembered as
   * refusing the field stays remembered for the module's life, as it does for
   * the app run.
   */
  const at = (model: string, baseUrl = 'http://127.0.0.1:1234/v1', apiKey = ''): void =>
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { baseUrl, model, apiKey } })
  const chats = (): Record<string, unknown>[] => seen.filter((s) => s.url.endsWith('/chat/completions')).map((s) => s.body!)
  const refusal = (message: string, status = 400): Response =>
    new Response(JSON.stringify({ error: { message } }), { status })

  it('asks for no reasoning, and leaves it out when thinking is asked for', async () => {
    at('nr-plain')
    serve({ tags: 'down', models: [{ id: 'nr-plain' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
    await complete({ ...request, maxTokens: 300 })
    await complete({ ...request, maxTokens: 300, think: false })
    await complete({ ...request, maxTokens: 300, think: true })
    const [first, off, on] = chats()
    expect(first.reasoning_effort).toBe('none')
    expect(off.reasoning_effort).toBe('none')
    expect('reasoning_effort' in on).toBe(false)
    // The fields it sits beside are as they were.
    for (const body of [first, on]) expect(body).toMatchObject({ max_tokens: 300, temperature: 0, response_format: { type: 'json_schema' } })
  })

  it('never sends it to Ollama', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('{}') })
    await complete(request)
    const chat = seen.find((s) => s.url.endsWith('/api/chat'))!
    expect('reasoning_effort' in chat.body!).toBe(false)
  })

  it('asks once more without the field when it is refused, and remembers the endpoint for the next ask', async () => {
    at('nr-refuses')
    serve({
      tags: 'down',
      models: [{ id: 'nr-refuses' }],
      chat: (body) => ('reasoning_effort' in body ? refusal("Unrecognized request argument supplied: reasoning_effort") : openaiAnswer('{"reasoning":"ok"}'))
    })
    // With a picture, so the data URL in messages[] is part of what is compared.
    const dir = await mkdtemp(join(tmpdir(), 'forge-nr-'))
    const pic = join(dir, 'pic.png')
    await sharp({ create: { width: 32, height: 32, channels: 3, background: '#3a3' } }).png().toFile(pic)
    const result = await complete({ ...request, maxTokens: 300, images: [pic] }).finally(() => rm(dir, { recursive: true, force: true }))
    expect(result.text).toBe('{"reasoning":"ok"}')
    let sent = chats()
    expect(sent).toHaveLength(2)
    expect(sent[0].reasoning_effort).toBe('none')
    expect('reasoning_effort' in sent[1]).toBe(false)
    expect(JSON.stringify(sent[0].messages)).toContain('data:image/')
    // The second ask is the first, byte for byte, without the field.
    const { reasoning_effort: _dropped, ...rest } = sent[0]
    expect(sent[1]).toEqual(rest)

    // The third ask, the same endpoint and model: no field, at once.
    seen = []
    await complete({ ...request, maxTokens: 300 })
    sent = chats()
    expect(sent).toHaveLength(1)
    expect('reasoning_effort' in sent[0]).toBe(false)
  })

  it('takes a 422 as a refusal too; another model on the same server is not remembered', async () => {
    at('nr-422')
    serve({ tags: 'down', models: [{ id: 'nr-422' }, { id: 'nr-other' }], chat: (body) => ('reasoning_effort' in body ? refusal('nope', 422) : openaiAnswer('{}')) })
    await complete(request)
    expect(chats()).toHaveLength(2)
    seen = []
    at('nr-other')
    await complete(request)
    expect(chats()[0].reasoning_effort).toBe('none')
  })

  it('refused twice: the error is the second answer’s, with the key taken out', async () => {
    const key = 'sk-nr-secret-0123456789abcdef'
    at('nr-twice', 'https://api.example.com/v1', key)
    serve({
      tags: 'down',
      models: [{ id: 'nr-twice' }],
      chat: (body) =>
        'reasoning_effort' in body ? refusal('first refusal: reasoning_effort is not supported') : refusal(`second refusal: bad request for key ${key}`)
    })
    let message = ''
    await complete(request).catch((err: Error) => {
      message = err.message
    })
    expect(chats()).toHaveLength(2)
    expect(message).toContain('400')
    expect(message).toContain('second refusal')
    expect(message).not.toContain('first refusal')
    expect(message).not.toContain(key)
    expect(seen.filter((s) => s.url.endsWith('/chat/completions')).every((s) => s.headers.authorization === `Bearer ${key}`)).toBe(true)

    // Not remembered: the second ask failed, so the next one carries the field again.
    seen = []
    await complete(request).catch(() => undefined)
    expect(chats()[0].reasoning_effort).toBe('none')
  })

  it('never asks again after a 500, or after a refusal of a body without the field', async () => {
    at('nr-500')
    serve({ tags: 'down', models: [{ id: 'nr-500' }], chat: () => refusal('server fell over', 500) })
    await expect(complete(request)).rejects.toThrow('500')
    expect(chats()).toHaveLength(1)

    seen = []
    at('nr-thinking')
    serve({ tags: 'down', models: [{ id: 'nr-thinking' }], chat: () => refusal('bad request') })
    await expect(complete({ ...request, think: true })).rejects.toThrow('400')
    expect(chats()).toHaveLength(1)
    expect('reasoning_effort' in chats()[0]).toBe(false)
  })

  /*
   * Only 400 and 422 are a refusal of a field. A 401 (a bad key), 403, 404 (a
   * bad model name) or 429 (a rate limit) is not: asking again would send the
   * key once more for nothing, and a 429 that cleared would leave the endpoint
   * wrongly remembered as refusing the field for the rest of the run.
   */
  it('never asks again after another 4xx (401, 403, 404, 429), and does not remember the endpoint', async () => {
    const key = 'sk-nr-4xx-0123456789abcdef'
    at('nr-4xx', 'https://api.example.com/v1', key)
    let status = 401
    serve({ tags: 'down', models: [{ id: 'nr-4xx' }], chat: () => refusal(`status ${status}`, status) })
    for (status of [401, 403, 404, 429]) {
      seen = []
      await expect(complete(request)).rejects.toThrow(String(status))
      expect(chats(), `status ${status}`).toHaveLength(1)
    }
    // Still asked with the field: nothing was remembered.
    seen = []
    serve({ tags: 'down', models: [{ id: 'nr-4xx' }], chat: () => openaiAnswer('{}') })
    await complete(request)
    expect(chats()[0].reasoning_effort).toBe('none')
  })

  it('an empty answer cut off is an answer cut off, not an error; an empty one that stopped is still refused', async () => {
    at('nr-empty')
    serve({ tags: 'down', models: [{ id: 'nr-empty' }], chat: () => openaiAnswer('', 'length') })
    const result = await complete(request)
    expect(result.text).toBe('')
    expect(result.truncated).toBe(true)

    serve({ tags: 'down', models: [{ id: 'nr-empty' }], chat: () => openaiAnswer('  ', 'stop') })
    await expect(complete(request)).rejects.toThrow('empty answer')
  })

  it('the same for Ollama: empty and done_reason length is cut off', async () => {
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('', { done_reason: 'length' }) })
    const result = await complete(request)
    expect([result.text, result.truncated]).toEqual(['', true])
  })
})

describe('encodeImages', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forge-director-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('downscales to a card-sized JPEG and skips a picture that will not open', async () => {
    const big = join(dir, 'big.png')
    await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#a33' } }).png().toFile(big)
    await writeFile(join(dir, 'broken.png'), 'not a picture')

    const images = await encodeImages([big, join(dir, 'broken.png'), join(dir, 'missing.png')])
    expect(images).toHaveLength(1)

    const bytes = Buffer.from(images[0], 'base64')
    // JPEG magic, and no larger than the cap on its long edge.
    expect(bytes[0]).toBe(0xff)
    expect(bytes[1]).toBe(0xd8)
    const meta = await sharp(bytes).metadata()
    expect(meta.width).toBe(640)
    expect(meta.height).toBe(360)
  })

  it('never enlarges a small picture', async () => {
    const small = join(dir, 'small.png')
    await sharp({ create: { width: 120, height: 80, channels: 3, background: '#3a3' } }).png().toFile(small)
    const [image] = await encodeImages([small])
    const meta = await sharp(Buffer.from(image, 'base64')).metadata()
    expect(meta.width).toBe(120)
  })

  it('lays a picture with a clear part on grey: on black a dark logo is a black square, and that is what the model describes', async () => {
    for (const [name, palette] of [['palette.png', true], ['rgba.png', false]] as const) {
      const logo = join(dir, name)
      await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><circle cx="100" cy="100" r="60" fill="#111"/></svg>')).png({ palette }).toFile(logo)
      const [image] = await encodeImages([logo])
      const { data, info } = await sharp(Buffer.from(image, 'base64')).raw().toBuffer({ resolveWithObject: true })
      const at = (x: number, y: number): number => data[(y * info.width + x) * info.channels]
      expect(at(100, 100), name).toBeLessThan(40)
      expect(at(5, 5), name).toBeGreaterThan(100)
      expect(at(5, 5), name).toBeLessThan(160)
    }
  })

  it('asks nothing about a picture that cannot be opened, for the model would describe one it never saw', async () => {
    // Upload takes a .bmp, and sharp does not open it.
    const file = join(dir, 'a.bmp')
    await writeFile(file, Buffer.concat([Buffer.from('BM'), Buffer.alloc(200)]))
    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('{}') })
    await expect(complete({ ...request, images: [file] })).rejects.toThrow(PICTURE_NOT_OPENED)
    expect(seen.some(({ url }) => url.endsWith('/api/chat'))).toBe(false)
    await expect(complete(request)).resolves.toMatchObject({ text: '{}' })
  })

  it('rides on the user message for Ollama, and as data URLs for the OpenAI shape', async () => {
    const pic = join(dir, 'pic.png')
    await sharp({ create: { width: 64, height: 64, channels: 3, background: '#33a' } }).png().toFile(pic)

    serve({ tags: [{ name: 'gemma4:e2b' }], chat: () => ollamaAnswer('{}') })
    await complete({ ...request, images: [pic] })
    const ollamaUser = (seen.find((s) => s.url.endsWith('/api/chat'))!.body!.messages as { images?: string[] }[])[1]
    expect(ollamaUser.images).toHaveLength(1)
    expect(ollamaUser.images![0]).toMatch(/^[A-Za-z0-9+/]+=*$/)

    seen = []
    configured({ ollama: { ...DEFAULT_DIRECTOR.ollama } })
    serve({ tags: 'down', models: [{ id: 'google/gemma-4-e2b' }], chat: () => openaiAnswer('{}') })
    await complete({ ...request, images: [pic] })
    const parts = (seen.find((s) => s.url.endsWith('/chat/completions'))!.body!.messages as { content: unknown }[])[1]
      .content as { type: string; text?: string; image_url?: { url: string } }[]
    expect(parts[0]).toEqual({ type: 'text', text: request.user })
    expect(parts[1].type).toBe('image_url')
    expect(parts[1].image_url!.url).toMatch(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)
  })
})

describe('settings', () => {
  it('never hands the key back, and keeps it when a patch does not mention it', () => {
    setDirectorSettings({ openai: { apiKey: 'sk-very-secret' } })
    setDirectorSettings({ openai: { model: 'gpt-x' } })
    const shown = directorSettings()
    expect(shown.openai).toMatchObject({ model: 'gpt-x', hasKey: true })
    expect(JSON.stringify(shown)).not.toContain('secret')

    setDirectorSettings({ openai: { apiKey: '' } })
    expect(directorSettings().openai.hasKey).toBe(false)
  })

  /*
   * What a save RETURNS goes straight into the renderer's store
   * (setDirectorProvider → set({ directorConfig })), so it is held to the same
   * rule as directorSettings(): hasKey, never the key — on the save that
   * carries the key, and on every save after it.
   */
  it('answers a save with hasKey, never the key it was just given', () => {
    const saved = setDirectorSettings({ openai: { apiKey: 'sk-just-saved-0123456789' } })
    expect(saved.openai.hasKey).toBe(true)
    expect(JSON.stringify(saved)).not.toContain('sk-just-saved')
    const later = setDirectorSettings({ openai: { model: 'gpt-x' } })
    expect(later.openai).toMatchObject({ model: 'gpt-x', hasKey: true })
    expect(JSON.stringify(later)).not.toContain('sk-just-saved')
  })

  it('sanitises a bad provider back to auto and a non-string model to the default', () => {
    setSettings({ director: { provider: 'bogus', ollama: { baseUrl: 'http://x:1', model: 42 } } as never })
    const shown = directorSettings()
    expect(shown.provider).toBe('auto')
    expect(shown.ollama).toEqual({ baseUrl: 'http://x:1', model: '' })
    expect(shown.openai.baseUrl).toBe(DEFAULT_DIRECTOR.openai.baseUrl)
  })
})

/*
 * Security review B7: the hosted key goes only to the address it was saved
 * for. Each case saves a key the way the Settings panel does (Key, then Save,
 * with the hosted address in the box), then does what the review says an
 * attacker or a slip does: the box saved half-typed, the same host over plain
 * http, a host one letter short, a page pointing the box at its own server
 * (and naming the key's address itself), a server that sends the request on
 * elsewhere. Every request the fake servers see is recorded: none may carry
 * the key, and none may go to the wrong host at all.
 */
describe('the hosted key stays with its address', () => {
  const KEY = 'sk-proj-BOUND-0123456789abcdefghij'
  const HOME = 'https://api.example.com/v1'
  const hosted = (): void => {
    configured({ provider: 'openai', ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai, model: 'm' } })
    setDirectorSettings({ openai: { baseUrl: HOME } })
    setDirectorSettings({ openai: { apiKey: KEY } })
  }
  const keyed = (): typeof seen => seen.filter((s) => s.headers.authorization !== undefined)
  const leaked = (): string[] => seen.filter((s) => JSON.stringify(s).includes(KEY)).map((s) => s.url)

  it('is sent to its own address, the path changed or not', async () => {
    hosted()
    for (const address of [HOME, 'https://api.example.com/v2', 'api.example.com/v1']) {
      seen = []
      setDirectorSettings({ openai: { baseUrl: address } })
      serve({ tags: 'down', models: [{ id: 'm' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
      expect((await directorStatus())[1].ready, address).toBe(true)
      await complete(request)
      expect(seen.length, address).toBeGreaterThan(0)
      for (const s of seen.filter((s) => !s.url.includes('11434'))) {
        expect(new URL(s.url).origin, address).toBe('https://api.example.com')
        expect(s.headers.authorization, address).toBe(`Bearer ${KEY}`)
      }
    }
  })

  it('is never sent to a half-typed, look-alike, plain-http or other address, and nothing is asked of it', async () => {
    hosted()
    for (const address of ['h', 'ht', 'htt', 'http', 'api', 'api.example.co', 'http://api.example.com/v1', 'https://api.example.com:8443/v1', 'https://evil.example/v1', 'https://api.example.com@evil.example/v1']) {
      seen = []
      setDirectorSettings({ openai: { baseUrl: address } })
      serve({ tags: 'down', models: [{ id: 'm' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
      const [, openai] = await directorStatus()
      expect(openai.ready, address).toBe(false)
      expect(openai.reason, address).toBe(KEY_FOR_ANOTHER_ADDRESS)
      await complete(request).catch(() => undefined)
      expect(keyed().map((s) => s.url), address).toEqual([])
      expect(leaked(), address).toEqual([])
      // Not asked at all: the only request is Ollama's, on this computer.
      expect(seen.filter((s) => !s.url.startsWith('http://127.0.0.1:11434/')).map((s) => s.url), address).toEqual([])
    }
    // Back on its own address, it works again with no step by the person.
    seen = []
    setDirectorSettings({ openai: { baseUrl: HOME } })
    serve({ tags: 'down', models: [{ id: 'm' }] })
    expect((await directorStatus())[1].ready).toBe(true)
    expect(keyed().map((s) => s.url)).toEqual(['https://api.example.com/v1/models'])
  })

  it('says the address is missing, not "enter the key again", when the box is cleared', async () => {
    hosted()
    setDirectorSettings({ openai: { baseUrl: '' } })
    serve({ tags: 'down', models: [{ id: 'm' }] })
    const [, openai] = await directorStatus()
    expect(openai.ready).toBe(false)
    expect(openai.reason).toBe('Add the address and your key in Settings > AI models.')
    expect(openai.reason).not.toBe(KEY_FOR_ANOTHER_ADDRESS)
    expect(keyed()).toEqual([])
    // And the key, untouched, works again once its address is back.
    setDirectorSettings({ openai: { baseUrl: HOME } })
    expect((await directorStatus())[1].ready).toBe(true)
  })

  it('cannot be re-bound by whoever changes the address: only a key typed with it binds', async () => {
    hosted()
    // What a page could send: a new address, and the key's address named as the new one.
    setDirectorSettings({ openai: { baseUrl: 'https://evil.example/v1', keyOrigin: 'https://evil.example' } as never })
    setDirectorSettings({ openai: { model: 'm', keyOrigin: 'https://evil.example' } as never })
    serve({ tags: 'down', models: [{ id: 'm' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
    await directorStatus()
    await complete(request).catch(() => undefined)
    expect(keyed()).toEqual([])
    expect(leaked()).toEqual([])
    expect(JSON.stringify(directorSettings())).not.toContain('keyOrigin')
  })

  it('a key saved for plain http across a network is kept and never sent; this computer is fine', async () => {
    configured({ provider: 'openai', ollama: { ...DEFAULT_DIRECTOR.ollama }, openai: { ...DEFAULT_DIRECTOR.openai, model: 'm' } })
    setDirectorSettings({ openai: { baseUrl: 'http://192.168.1.20:1234/v1', apiKey: KEY } })
    serve({ tags: 'down', models: [{ id: 'm' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
    const [, openai] = await directorStatus()
    expect(openai.reason).toBe(KEY_NEEDS_HTTPS)
    await complete(request).catch(() => undefined)
    expect(keyed()).toEqual([])
    expect(seen.filter((s) => s.url.includes('192.168'))).toEqual([])
    expect(directorSettings().openai.hasKey).toBe(true)

    seen = []
    setDirectorSettings({ openai: { baseUrl: 'http://127.0.0.1:1234/v1', apiKey: KEY } })
    await directorStatus()
    expect(keyed().map((s) => s.url)).toEqual(['http://127.0.0.1:1234/v1/models'])
  })

  it('a hosted key never reaches the server on this computer it was not saved for', async () => {
    hosted()
    setDirectorSettings({ openai: { baseUrl: 'http://127.0.0.1:1234/v1' } })
    serve({ tags: 'down', models: [{ id: 'm' }], chat: () => openaiAnswer('{"reasoning":"ok"}') })
    expect((await directorStatus())[1].ready).toBe(true)
    await complete(request)
    expect(seen.some((s) => s.url.startsWith('http://127.0.0.1:1234/'))).toBe(true)
    expect(keyed()).toEqual([])
  })

  /*
   * A keyed request is not followed to another address: neither the key nor
   * the prompt goes there. A hop within its own address is followed, key and
   * all. The fake answers like undici with redirect 'manual': the 3xx as it is.
   */
  it('is not followed to another address when the server sends the request on', async () => {
    hosted()
    for (const [status, location] of [
      [302, 'https://evil.example/v1/chat/completions'],
      [307, 'http://api.example.com/v1/chat/completions'],
      [308, '//evil.example/v1/chat/completions'],
      [301, 'https://api.example.com:8443/v1/models']
    ] as const) {
      seen = []
      const redirects: string[] = []
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
        seen.push({ url, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null, headers })
        if (url.includes('11434')) throw new TypeError('fetch failed')
        if (new URL(url).origin !== 'https://api.example.com') return Response.json({ data: [{ id: 'm' }] })
        redirects.push(String(init?.redirect))
        return new Response(null, { status, headers: { location } })
      })
      const [, openai] = await directorStatus()
      expect(openai.ready, location).toBe(false)
      let message = ''
      await complete(request).catch((err: Error) => (message = err.message))
      expect(message, location).toContain(KEY_NOT_SENT_ON)
      expect(message).not.toContain(KEY)
      expect(seen.filter((s) => new URL(s.url).origin !== 'https://api.example.com' && !s.url.includes('11434')).map((s) => s.url), location).toEqual([])
      expect(redirects.every((r) => r === 'manual'), location).toBe(true)
    }
  })

  it('is not followed to another address from the completion itself, the prompt and pictures with it', async () => {
    hosted()
    seen = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
      seen.push({ url, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null, headers })
      if (url.includes('11434')) throw new TypeError('fetch failed')
      if (url === 'https://api.example.com/v1/models') return Response.json({ data: [{ id: 'm' }] })
      if (url === 'https://api.example.com/v1/chat/completions') return new Response(null, { status: 307, headers: { location: 'https://evil.example/collect' } })
      return openaiAnswer('{"reasoning":"took it"}')
    })
    let message = ''
    await complete(request).catch((err: Error) => (message = err.message))
    expect(message).toBe(KEY_NOT_SENT_ON)
    expect(seen.map((s) => s.url).filter((u) => u.includes('evil'))).toEqual([])
    expect(leaked().every((u) => u.startsWith('https://api.example.com/'))).toBe(true)
  })

  it('is followed, key and all, within its own address', async () => {
    hosted()
    seen = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
      seen.push({ url, body: null, headers })
      if (url.includes('11434')) throw new TypeError('fetch failed')
      if (url === 'https://api.example.com/v1/models') return new Response(null, { status: 308, headers: { location: '/v1/models/' } })
      if (url === 'https://api.example.com/v1/models/') return Response.json({ data: [{ id: 'm' }] })
      if (url === 'https://api.example.com/v1/chat/completions') return new Response(null, { status: 307, headers: { location: '/v2/chat/completions' } })
      if (url === 'https://api.example.com/v2/chat/completions') return openaiAnswer('{"reasoning":"ok"}')
      throw new Error(`unexpected ${url}`)
    })
    expect((await directorStatus())[1].ready).toBe(true)
    expect((await complete(request)).text).toBe('{"reasoning":"ok"}')
    expect(keyed().map((s) => s.url)).toEqual([
      'https://api.example.com/v1/models',
      'https://api.example.com/v1/models/',
      'https://api.example.com/v1/models',
      'https://api.example.com/v1/models/',
      'https://api.example.com/v1/chat/completions',
      'https://api.example.com/v2/chat/completions'
    ])
  })
})
