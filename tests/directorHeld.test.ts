import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lmStudioRoom, ollamaMost, ollamaRoom, type CompletionRequest, type DirectorConfig } from '@shared/director/provider'
import { keyOriginOf } from '@shared/director/keyBinding'

/*
 * The AI of a phone's job (`holdAi`), beside the window's own asks (`complete`).
 *
 * With nobody at the computer a video's words must not reach a paid server by
 * themselves, a message from a phone must change no setting, and what the
 * window sends must stay what it was, to the byte. The store and the clients
 * run for real over a settings file of the test's own.
 */

const LM = 'http://127.0.0.1:1234/v1'
const OLLAMA = 'http://127.0.0.1:11434'
const HOSTED = 'https://api.example.com/v1'
const KEY = 'sk-proj-HELDJOB-0123456789abcdef'

let dir = ''
const file = (): string => join(dir, 'userData', 'settings.json')
type Main = typeof import('../src/main/director')
async function launch(director: Partial<DirectorConfig>): Promise<Main> {
  dir = await mkdtemp(join(tmpdir(), 'forge-held-'))
  process.env.FORGE_TEST_USERDATA = dir
  await mkdir(join(dir, 'userData'), { recursive: true })
  await writeFile(file(), JSON.stringify({ director: { provider: 'auto', ollama: { baseUrl: OLLAMA, model: '' }, openai: { baseUrl: LM, model: '', apiKey: '' }, ...director } }))
  vi.resetModules()
  return import('../src/main/director')
}
const hosted = (patch: object = {}): Partial<DirectorConfig> => ({
  openai: { baseUrl: HOSTED, model: 'big', apiKey: KEY, keyOrigin: keyOriginOf(HOSTED), ...patch } as DirectorConfig['openai']
})

interface Seen {
  url: string
  body: string
  auth?: string
  signal: AbortSignal
}
let seen: Seen[] = []
/** Servers by address: what each answers, or nothing at all (not running). */
let up: Record<string, unknown> = {}
/** What an ask waits for before it is answered. */
let hold: ((asked: Seen) => Promise<unknown>) | null = null
function serve(lists: Record<string, unknown>): void {
  seen = []
  up = lists
  hold = null
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const asked: Seen = { url, body: String(init.body ?? ''), auth: ((init.headers ?? {}) as Record<string, string>).authorization, signal: init.signal as AbortSignal }
    seen.push(asked)
    if (!Object.keys(up).some((known) => new URL(known).host === new URL(url).host)) throw new TypeError('fetch failed')
    if (/\/chat(?:\/completions)?$/.test(url)) {
      await hold?.(asked)
      return url.endsWith('/api/chat')
        ? Response.json({ message: { content: 'ok' }, done_reason: 'stop', prompt_eval_count: 11 })
        : Response.json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 11 } })
    }
    return url in up ? Response.json(up[url]) : new Response('', { status: 404 })
  })
}
const models = (...ids: string[]): object => ({ data: ids.map((id) => ({ id })) })
const lmStudio = (id: string, room?: number, most = 131_072): Record<string, unknown> => ({
  [`${LM}/models`]: models(id),
  'http://127.0.0.1:1234/api/v0/models': { data: [{ id, max_context_length: most, ...(room ? { loaded_context_length: room } : {}) }] }
})
const ollama = (name: string, room?: number): Record<string, unknown> => ({
  [`${OLLAMA}/api/tags`]: { models: [{ name }] },
  [`${OLLAMA}/api/show`]: { model_info: room ? { 'general.architecture': 'gemma3', 'gemma3.context_length': room } : {} }
})
const hosts = (): string[] => [...new Set(seen.map((s) => new URL(s.url).host))]

afterEach(async () => {
  vi.unstubAllGlobals()
  delete process.env.FORGE_TEST_USERDATA
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = ''
})

const PLAIN: CompletionRequest = { system: 's', user: 'u', maxTokens: 200 }

describe('what the window\'s own asks send', () => {
  const ASK = { system: 's', user: 'Brief: a serum.', schema: { type: 'object', properties: { a: { type: 'integer' } } } }
  const SCHEMA = '{"type":"object","properties":{"a":{"type":"integer"}}}'
  const TALK = '"messages":[{"role":"system","content":"s"},{"role":"user","content":"Brief: a serum."}]}'

  // Printed by the code as it was before the phone (1a7cc5a), and compared to the byte.
  it('is what it was, to the byte, to a server of LM Studio\'s shape', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    await main.complete(ASK)
    await main.complete({ ...ASK, think: true, maxTokens: 300 })
    const sent = seen.filter((s) => s.url.endsWith('/chat/completions')).map((s) => s.body)
    const shape = `"response_format":{"type":"json_schema","json_schema":{"name":"plan","strict":true,"schema":${SCHEMA}}},${TALK}`
    expect(sent).toEqual([
      `{"model":"gemma","stream":false,"temperature":0,"seed":7,"max_tokens":1350,"reasoning_effort":"none",${shape}`,
      `{"model":"gemma","stream":false,"temperature":0,"seed":7,"max_tokens":300,${shape}`
    ])
  })

  it('is what it was, to the byte, to Ollama', async () => {
    const main = await launch({ provider: 'ollama', ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve(ollama('gemma3:4b'))
    await main.complete(ASK)
    await main.complete({ ...ASK, think: true, maxTokens: 300 })
    const sent = seen.filter((s) => s.url.endsWith('/api/chat')).map((s) => s.body)
    const rest = (think: boolean, most: number): string =>
      `{"model":"gemma3:4b","stream":false,"format":${SCHEMA},"think":${think},"keep_alive":"10m","options":{"temperature":0,"seed":7,"top_k":1,"num_ctx":8192,"num_predict":${most}},${TALK}`
    expect(sent).toEqual([rest(false, 1350), rest(true, 300)])
  })
})

describe('who answers the phone on Auto', () => {
  it('never a server elsewhere: it is not asked for its list, and never gets the key', async () => {
    const main = await launch(hosted())
    serve({ [`${HOSTED}/models`]: models('big') })
    expect(await main.holdAi()).toBe(null)
    expect(hosts()).toEqual(['127.0.0.1:11434'])
    expect(seen.some((s) => s.auth)).toBe(false)
  })

  it('the one on this computer, though the hosted server answers too', async () => {
    const main = await launch({ ...hosted(), ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve({ ...ollama('gemma3:4b'), [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    expect(ai?.who).toEqual({ label: 'Ollama on this computer', here: true })
    await ai?.ask(PLAIN)
    expect(hosts()).toEqual(['127.0.0.1:11434'])
  })

  it('the LM Studio kept beside the hosted one', async () => {
    const main = await launch({ ...hosted(), other: { side: 'lmstudio', baseUrl: LM, model: 'gemma' } })
    serve({ ...lmStudio('gemma', 40_000), [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    expect(ai?.who).toEqual({ label: 'LM Studio on this computer', here: true })
    await ai?.ask(PLAIN)
    expect(hosts()).not.toContain('api.example.com')
    expect(JSON.parse(seen.at(-1)?.body ?? '')).toMatchObject({ model: 'gemma' })
  })

  it('not an Ollama model that runs elsewhere, nor a server on another machine', async () => {
    const main = await launch({ ollama: { baseUrl: OLLAMA, model: 'big:cloud' } })
    serve({ [`${OLLAMA}/api/tags`]: { models: [{ name: 'big:cloud', remote_host: 'https://ollama.com:443', remote_model: 'big' }] } })
    expect(await main.holdAi()).toBe(null)
    const other = await launch({ openai: { baseUrl: 'http://192.168.1.9:1234/v1', model: 'gemma', apiKey: '' } })
    serve({ 'http://192.168.1.9:1234/v1/models': models('gemma') })
    expect(await other.holdAi()).toBe(null)
    expect(hosts()).toEqual(['127.0.0.1:11434'])
  })
})

describe('who answers the phone by the person\'s own choice', () => {
  it('a hosted server, named by its host and said to be elsewhere', async () => {
    const main = await launch({ provider: 'openai', ...hosted() })
    serve({ [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    expect(ai?.who).toEqual({ label: 'api.example.com', here: false })
    await ai?.ask(PLAIN)
    expect(seen.at(-1)).toMatchObject({ url: `${HOSTED}/chat/completions`, auth: `Bearer ${KEY}` })
  })

  it('no other server is asked for anything, the hosted one with its key least of all', async () => {
    const main = await launch({ provider: 'ollama', ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' }, ...hosted() })
    serve({ ...ollama('gemma3:4b'), [`${HOSTED}/models`]: models('big') })
    expect((await main.holdAi())?.who).toEqual({ label: 'Ollama on this computer', here: true })
    expect(hosts()).toEqual(['127.0.0.1:11434'])
  })

  it('nobody when the one chosen does not answer, though another would', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' }, ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve(ollama('gemma3:4b'))
    expect(await main.holdAi()).toBe(null)
  })

  it('one elsewhere that does not answer is still known by its host; one here, or none chosen, is no name to give', async () => {
    const chosen = async (director: Partial<DirectorConfig>): Promise<unknown> => (await launch(director)).chosenElsewhere()
    expect(await chosen({ provider: 'openai', ...hosted() })).toEqual({ label: 'api.example.com', here: false })
    expect(await chosen({ provider: 'ollama', ollama: { baseUrl: 'http://192.168.1.9:11434', model: 'x' }, ...hosted() })).toEqual({ label: '192.168.1.9', here: false })
    // On Auto the phone never goes there, so it is not the one that did not answer.
    for (const none of [hosted(), { provider: 'openai' }, { provider: 'ollama', ...hosted() }, { provider: 'openai', openai: { baseUrl: '', model: '', apiKey: '' } }] as Partial<DirectorConfig>[]) expect(await chosen(none), JSON.stringify(none)).toBe(null)
  })

  it('a server here that is not LM Studio is called just that, with the usual room', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve({ [`${LM}/models`]: models('gemma') })
    const ai = await main.holdAi()
    expect(ai?.who).toEqual({ label: 'The AI server on this computer', here: true })
    expect(ai?.room()).toBe(8192)
  })
})

describe('held for the whole job', () => {
  it('LM Studio closed in the middle: the job fails, and nothing goes to the hosted server with the saved key', async () => {
    const main = await launch({ ...hosted(), other: { side: 'lmstudio', baseUrl: LM, model: 'gemma' } })
    serve({ ...lmStudio('gemma'), [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    await ai?.ask(PLAIN)
    up = { [`${HOSTED}/models`]: models('big') }
    await expect(ai?.ask(PLAIN)).rejects.toThrow()
    expect(hosts()).not.toContain('api.example.com')
  })

  it('a press in Settings moves the next job, not this one', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' }, ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve({ ...lmStudio('gemma'), ...ollama('gemma3:4b') })
    const ai = await main.holdAi()
    main.setDirectorSettings({ provider: 'ollama' })
    main.setDirectorSettings({ openai: { model: 'other' } })
    await ai?.ask(PLAIN)
    expect(seen.at(-1)?.url).toBe(`${LM}/chat/completions`)
    expect(JSON.parse(seen.at(-1)?.body ?? '').model).toBe('gemma')
    expect((await main.holdAi())?.who.label).toBe('Ollama on this computer')
  })

  it.each<[string, (main: Main) => void]>([
    ['Auto is pressed', (main) => main.setDirectorSettings({ provider: 'auto' })],
    ['LM Studio is pressed', (main) => main.setDirectorSettings({ side: 'lmstudio' })],
    ['Ollama is pressed', (main) => main.setDirectorSettings({ provider: 'ollama' })],
    ['the key is emptied', (main) => main.setDirectorSettings({ openai: { apiKey: '' } })],
    ['another address is typed', (main) => main.setDirectorSettings({ openai: { baseUrl: 'https://api.other.example/v1' } })],
    ['another model is chosen', (main) => main.setDirectorSettings({ openai: { model: 'bigger' } })]
  ])('%s in the middle of a job at a hosted server: it gets nothing more, and the job goes nowhere else', async (_name, press) => {
    const main = await launch({ provider: 'openai', ...hosted(), other: { side: 'lmstudio', baseUrl: LM, model: 'gemma' }, ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve({ ...lmStudio('gemma'), ...ollama('gemma3:4b'), [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    await ai?.ask(PLAIN)
    press(main)
    const before = seen.length
    await expect(ai?.ask(PLAIN)).rejects.toThrow()
    await expect(ai?.ask(PLAIN)).rejects.toThrow()
    expect(seen).toHaveLength(before)
  })

  it('a hosted server\'s one model is saved as chosen by the window meanwhile: the job goes on', async () => {
    const main = await launch({ provider: 'openai', ...hosted({ model: '' }) })
    serve({ [`${HOSTED}/models`]: models('big') })
    const ai = await main.holdAi()
    await ai?.ask(PLAIN)
    main.setDirectorSettings({ openai: { model: 'big' } })
    expect((await ai?.ask(PLAIN))?.text).toBe('ok')
  })

  it('the one model of a server is used, and no setting is saved', async () => {
    const main = await launch({})
    serve(lmStudio('only-one'))
    const before = await readFile(file(), 'utf8')
    const ai = await main.holdAi()
    await ai?.ask(PLAIN)
    expect(JSON.parse(seen.at(-1)?.body ?? '').model).toBe('only-one')
    expect(await readFile(file(), 'utf8')).toBe(before)
    // The window's own way does save it: this is the difference held here.
    await main.directorStatus('auto')
    expect(await readFile(file(), 'utf8')).not.toBe(before)
  })
})

describe('the room', () => {
  it('is what LM Studio loaded the model with', async () => {
    const main = await launch({ openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma', 40_000))
    expect((await main.holdAi())?.room()).toBe(40_000)
    // Not loaded yet: the usual, never more than it can hold.
    serve(lmStudio('gemma'))
    expect((await main.holdAi())?.room()).toBe(8192)
    expect(lmStudioRoom({ data: [{ id: 'gemma', max_context_length: 4096 }] }, 'gemma')).toBe(4096)
    expect(lmStudioRoom({ data: [{ id: 'other' }] }, 'gemma')).toBe(null)
    for (const odd of [null, {}, { data: 'x' }, { data: [null] }]) expect(lmStudioRoom(odd, 'gemma')).toBe(null)
  })

  it('is what an ask of Ollama needs, in steps, up to 32,768 and never over the model\'s own', async () => {
    const main = await launch({ ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve(ollama('gemma3:4b', 131_072))
    const ai = await main.holdAi()
    expect(ai?.room()).toBe(32_768)
    expect([100, 8192, 8193, 20_000, 90_000].map((need) => ai?.room(need))).toEqual([8192, 8192, 16_384, 32_768, 32_768])
    await ai?.ask({ ...PLAIN, room: ai.room(20_000) })
    expect(JSON.parse(seen.at(-1)?.body ?? '').options.num_ctx).toBe(32_768)
    expect(JSON.parse(seen.at(-1)?.body ?? '')).not.toHaveProperty('format')

    expect([ollamaRoom(20_000, 10_000), ollamaRoom(100, 2048)]).toEqual([10_000, 2048])
    serve(ollama('gemma3:4b'))
    expect((await main.holdAi())?.room()).toBe(8192)
    expect([ollamaMost({ model_info: { 'llama.context_length': 4096 } }), ollamaMost({}), ollamaMost(null)]).toEqual([4096, null, null])
  })

  it('an ask with no shape to answer in sends none', async () => {
    const main = await launch({ openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    await (await main.holdAi())?.ask(PLAIN)
    expect(seen.at(-1)?.body).toBe(
      '{"model":"gemma","stream":false,"temperature":0,"seed":7,"max_tokens":200,"reasoning_effort":"none","messages":[{"role":"system","content":"s"},{"role":"user","content":"u"}]}'
    )
  })
})

describe('beside the person at the computer', () => {
  const asks = (): string[] => seen.filter((s) => s.url.endsWith('/chat/completions')).map((s) => JSON.parse(s.body).messages[1].content)

  it('the window\'s ask goes first, the phone\'s waits for it and the next one, and neither is cut', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    const ai = await main.holdAi()
    let release = (): void => undefined
    hold = (asked) => (asked.body.includes('window one') ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve())
    const window = main.complete({ ...PLAIN, user: 'window one', schema: {} })
    await vi.waitFor(() => expect(asks()).toEqual(['window one']))
    const phone = ai?.ask({ ...PLAIN, user: 'phone' })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(asks()).toEqual(['window one'])
    release()
    await window
    // Direct asks several times in a row, with its own work in between: its second goes before the phone's too.
    await new Promise((resolve) => setTimeout(resolve, 250))
    await main.complete({ ...PLAIN, user: 'window two', schema: {} })
    expect(asks()).toEqual(['window one', 'window two'])
    expect((await phone)?.text).toBe('ok')
    expect(asks()).toEqual(['window one', 'window two', 'phone'])
    expect(seen.some((s) => s.signal.aborted)).toBe(false)
  })

  it.each([
    ['LM Studio', { provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } }, lmStudio('gemma')],
    ['Ollama', { provider: 'ollama', ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } }, ollama('gemma3:4b')]
  ] as const)('an ask with a limit of its own ends there, and its wait for the window is not counted: %s', async (_name, director, lists) => {
    const main = await launch(director as Partial<DirectorConfig>)
    serve(lists)
    const ai = await main.holdAi()
    let release = (): void => undefined
    hold = (asked) => (asked.body.includes('window') ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve())
    const window = main.complete({ ...PLAIN, user: 'window', schema: {} })
    await vi.waitFor(() => expect(seen.at(-1)?.body).toContain('window'))
    const phone = ai?.ask({ ...PLAIN, limitMs: 200 })
    await new Promise((resolve) => setTimeout(resolve, 400))
    release()
    await window
    expect((await phone)?.text).toBe('ok')

    hold = (asked) => new Promise((_, reject) => asked.signal.addEventListener('abort', () => reject(asked.signal.reason)))
    await expect(ai?.ask({ ...PLAIN, limitMs: 200 })).rejects.toThrow(main.NOT_IN_TIME)
  }, 10_000)

  it('the window does not wait for the phone, and does not end its ask', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    const ai = await main.holdAi()
    let release = (): void => undefined
    hold = (asked) => (asked.body.includes('phone') ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve())
    const phone = ai?.ask({ ...PLAIN, user: 'phone' })
    await vi.waitFor(() => expect(asks()).toEqual(['phone']))
    await main.complete({ ...PLAIN, user: 'window', schema: {} })
    release()
    expect((await phone)?.text).toBe('ok')
  })

  it('an ask of the window\'s that fails lets the phone go on, and soon', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    const ai = await main.holdAi()
    hold = (asked) => (asked.body.includes('window') ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve())
    await expect(main.complete({ ...PLAIN, user: 'window', schema: {} })).rejects.toThrow()
    const began = performance.now()
    expect((await ai?.ask({ ...PLAIN, user: 'phone' }))?.text).toBe('ok')
    expect(performance.now() - began).toBeLessThan(3000)
  }, 10_000)

  it('"stop" ends an ask of Ollama too', async () => {
    const main = await launch({ provider: 'ollama', ollama: { baseUrl: OLLAMA, model: 'gemma3:4b' } })
    serve(ollama('gemma3:4b'))
    const ai = await main.holdAi()
    hold = (asked) => new Promise((_, reject) => asked.signal.addEventListener('abort', () => reject(asked.signal.reason)))
    const stop = new AbortController()
    const phone = ai?.ask(PLAIN, stop.signal)
    await vi.waitFor(() => expect(seen.at(-1)?.url).toBe(`${OLLAMA}/api/chat`))
    stop.abort()
    await expect(phone).rejects.toThrow('aborted')
    expect(seen.at(-1)?.signal.aborted).toBe(true)
  }, 10_000)

  it('"stop" ends the request itself, and a wait for the window too', async () => {
    const main = await launch({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: '' } })
    serve(lmStudio('gemma'))
    const ai = await main.holdAi()
    hold = (asked) => new Promise((_, reject) => asked.signal.addEventListener('abort', () => reject(asked.signal.reason)))
    const stop = new AbortController()
    const phone = ai?.ask({ ...PLAIN, user: 'phone' }, stop.signal)
    await vi.waitFor(() => expect(asks()).toEqual(['phone']))
    stop.abort()
    await expect(phone).rejects.toThrow('aborted')
    expect(seen.at(-1)?.signal.aborted).toBe(true)

    let release = (): void => undefined
    hold = () => new Promise<void>((resolve) => (release = resolve))
    const window = main.complete({ ...PLAIN, user: 'window', schema: {} })
    await vi.waitFor(() => expect(asks()).toEqual(['phone', 'window']))
    const second = new AbortController()
    const waiting = ai?.ask({ ...PLAIN, user: 'never sent' }, second.signal)
    second.abort()
    await expect(waiting).rejects.toThrow('aborted')
    release()
    await window
    expect(asks()).toEqual(['phone', 'window'])
  })
})
