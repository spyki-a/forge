import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  chooseProvider,
  keptAside,
  keptHere,
  modelRunsAt,
  ollamaIsHere,
  ollamaRunsAt,
  onSide,
  publicConfig,
  runsElsewhereLine,
  serverSide,
  type DirectorConfig,
  type LlmStatus
} from '@shared/director/provider'
import { keyOriginOf } from '@shared/director/keyBinding'

/*
 * LM Studio and Hosted as two servers, both kept (the settings file holds one
 * in use and one beside it), and an Ollama model that does not run here.
 *
 * The store and the clients run for real, over a settings file in a folder of
 * its own: every place that rebuilds the settings field by field can lose the
 * kept server, or its model, without a word, so each case reads the file back
 * from the disk. The key's own rules are tests/keyBinding.test.ts's and
 * directorMain.test.ts's; here it is that none of this moves it.
 */

const LM = 'http://127.0.0.1:1234/v1'
const HOSTED = 'https://api.example.com/v1'
const KEY = 'sk-proj-TWOSERVERS-0123456789abcdef'
const OLLAMA = 'http://127.0.0.1:11434'

let dir = ''
const file = (): string => join(dir, 'userData', 'settings.json')
type Main = typeof import('../src/main/director')
/** A fresh main process over the same folder: what quitting and opening again does. */
async function launch(seed?: unknown): Promise<Main> {
  if (!dir) {
    dir = await mkdtemp(join(tmpdir(), 'forge-servers-'))
    process.env.FORGE_TEST_USERDATA = dir
    await mkdir(join(dir, 'userData'), { recursive: true })
  }
  if (seed !== undefined) await writeFile(file(), JSON.stringify(seed))
  vi.resetModules()
  return import('../src/main/director')
}
const onDisk = async (): Promise<DirectorConfig> => (JSON.parse(await readFile(file(), 'utf8')) as { director: DirectorConfig }).director

/** Every request, and what each server lists; a server not named here does not answer. */
let seen: { url: string; auth: string | undefined; body: string }[] = []
function serve(lists: Record<string, unknown>): void {
  seen = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: ((init?.headers ?? {}) as Record<string, string>).authorization, body: String(init?.body ?? '') })
    if (url.endsWith('/chat/completions')) return Response.json({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }] })
    if (url.endsWith('/api/chat')) return Response.json({ message: { content: '{"a":1}' }, done_reason: 'stop' })
    if (!(url in lists)) throw new TypeError('fetch failed')
    return Response.json(lists[url])
  })
}
const models = (...ids: string[]): object => ({ data: ids.map((id) => ({ id })) })
const tags = (...names: (string | object)[]): object => ({ models: names.map((name) => (typeof name === 'string' ? { name } : name)) })
const asked = (): string[] => seen.map((s) => s.url)
const ASK = { system: 's', user: 'Brief: a serum.', schema: { type: 'object' } }

afterEach(async () => {
  vi.unstubAllGlobals()
  delete process.env.FORGE_TEST_USERDATA
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = ''
})

const saved = (provider: DirectorConfig['provider'], openai: Partial<DirectorConfig['openai']>, other?: DirectorConfig['other']): { director: DirectorConfig } => ({
  director: { provider, ollama: { baseUrl: OLLAMA, model: '' }, openai: { baseUrl: LM, model: '', apiKey: '', ...openai }, ...(other ? { other } : {}) }
})

describe('LM Studio and Hosted, pressed in turn', () => {
  it('each finds its own address and model again, on disk and after a relaunch, and the key stays where it was saved for', async () => {
    let main = await launch(saved('auto', { model: 'gemma' }))
    main.setDirectorSettings({ side: 'hosted' })
    expect(await onDisk()).toMatchObject({ provider: 'openai', openai: { baseUrl: '', model: '' }, other: { side: 'lmstudio', baseUrl: LM, model: 'gemma' } })
    main.setDirectorSettings({ openai: { baseUrl: HOSTED } })
    main.setDirectorSettings({ openai: { apiKey: KEY } })
    main.setDirectorSettings({ openai: { model: 'big' } })

    main = await launch()
    main.setDirectorSettings({ side: 'lmstudio' })
    const there = await onDisk()
    expect(there.openai).toEqual({ baseUrl: LM, model: 'gemma', apiKey: KEY, keyOrigin: 'https://api.example.com' })
    expect(there.other).toEqual({ side: 'hosted', baseUrl: HOSTED, model: 'big' })
    // The key is not sent to LM Studio, and is still the hosted server's when it comes back.
    serve({ [`${LM}/models`]: models('gemma') })
    await main.directorStatus()
    expect(seen.filter((s) => s.auth)).toEqual([])

    main = await launch()
    main.setDirectorSettings({ side: 'hosted' })
    const back = await onDisk()
    expect(back.openai).toEqual({ baseUrl: HOSTED, model: 'big', apiKey: KEY, keyOrigin: 'https://api.example.com' })
    expect(back.other).toEqual({ side: 'lmstudio', baseUrl: LM, model: 'gemma' })
    serve({ [`${HOSTED}/models`]: models('big') })
    await main.directorStatus()
    expect(seen.filter((s) => s.auth).map((s) => s.url)).toEqual([`${HOSTED}/models`])
  })

  /*
   * Three places write the settings out again field by field, and each lost
   * the kept server in a way no swap-and-back alone shows: a save of something
   * else, a one-model server's model chosen for the person, and the file read
   * at the next start. So all three come between the swap and the swap back.
   */
  it('the kept server lives through a save of only a model, a model adopted by itself, and the file read again', async () => {
    let main = await launch(saved('auto', { model: 'gemma' }))
    main.setDirectorSettings({ side: 'hosted' })
    main.setDirectorSettings({ openai: { baseUrl: HOSTED } })
    main.setDirectorSettings({ openai: { apiKey: KEY } })
    main.setDirectorSettings({ ollama: { model: 'x' } })
    serve({ [`${HOSTED}/models`]: models('only-one') })
    expect((await main.directorStatus())[1].ready).toBe(true)
    main.setDirectorSettings({ provider: 'auto' })
    expect((await onDisk()).other).toEqual({ side: 'lmstudio', baseUrl: LM, model: 'gemma' })

    main = await launch()
    expect(main.directorSettings().other).toEqual({ side: 'lmstudio', baseUrl: LM, model: 'gemma' })
    main.setDirectorSettings({ side: 'lmstudio' })
    expect((await onDisk()).openai).toMatchObject({ baseUrl: LM, model: 'gemma' })
    expect((await onDisk()).other).toEqual({ side: 'hosted', baseUrl: HOSTED, model: 'only-one' })
  })

  it('the side that is on already changes nothing but the choice; a side never used starts as the app does', async () => {
    const main = await launch(saved('ollama', { model: 'gemma' }))
    main.setDirectorSettings({ side: 'lmstudio' })
    expect(await onDisk()).toEqual({ provider: 'openai', ollama: { baseUrl: OLLAMA, model: '' }, openai: { baseUrl: LM, model: 'gemma', apiKey: '', keyOrigin: '' } })
    const hosted = await launch(saved('openai', { baseUrl: HOSTED, model: 'big' }))
    hosted.setDirectorSettings({ side: 'lmstudio' })
    expect((await onDisk()).openai).toMatchObject({ baseUrl: LM, model: '' })
  })

  it('an address typed across keeps the server it was typed over, and an emptied box keeps its side', async () => {
    const main = await launch(saved('openai', { model: 'gemma' }))
    const typed = main.setDirectorSettings({ openai: { baseUrl: HOSTED } })
    expect(serverSide(typed)).toBe('hosted')
    expect((await onDisk()).other).toEqual({ side: 'lmstudio', baseUrl: LM, model: 'gemma' })
    // Emptied: still Hosted's own box, and the kept one is untouched.
    const emptied = main.setDirectorSettings({ openai: { baseUrl: '' } })
    expect([serverSide(emptied), emptied.other]).toEqual(['hosted', { side: 'lmstudio', baseUrl: LM, model: 'gemma' }])

    const local = await launch(saved('openai', { model: 'gemma' }))
    expect(serverSide(local.setDirectorSettings({ openai: { baseUrl: '' } }))).toBe('lmstudio')
    expect(serverSide((await launch()).directorSettings())).toBe('lmstudio')
  })

  it('two addresses on one side leave the kept one alone', () => {
    const config = saved('openai', { baseUrl: HOSTED, model: 'm' }, { side: 'lmstudio', baseUrl: LM, model: 'gemma' }).director
    expect(keptAside(config, 'https://other.example.org/v1')).toEqual(config.other)
    expect(onSide(config, 'hosted')).toBe(config)
    expect(keptAside(saved('openai', {}).director, 'http://localhost:8080/v1')).toBeUndefined()
  })
})

describe('the settings file, older and newer', () => {
  it('one from before the two were kept apart opens with its server in use and nothing kept', async () => {
    const main = await launch({ director: { provider: 'openai', ollama: { baseUrl: OLLAMA, model: 'g' }, openai: { baseUrl: HOSTED, model: 'm', apiKey: KEY } } })
    expect(main.directorSettings()).toEqual({
      provider: 'openai',
      ollama: { baseUrl: OLLAMA, model: 'g' },
      openai: { baseUrl: HOSTED, model: 'm', hasKey: true, keyGoes: true }
    })
  })

  /**
   * `director()` of src/main/store.ts at the tag v0.1.0-beta.1, the version on
   * people's computers, as it stands there: what it makes of a file.
   */
  function published(raw: unknown): object {
    const base = { provider: 'auto', ollama: { baseUrl: OLLAMA, model: '' }, openai: { baseUrl: LM, model: '', apiKey: '' } }
    if (typeof raw !== 'object' || raw === null) return base
    const input = raw as Record<string, unknown>
    const str = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback)
    const ollama = typeof input.ollama === 'object' && input.ollama !== null ? (input.ollama as Record<string, unknown>) : {}
    const openai = typeof input.openai === 'object' && input.openai !== null ? (input.openai as Record<string, unknown>) : {}
    const apiKey = str(openai.apiKey, base.openai.apiKey)
    const baseUrl = str(openai.baseUrl, base.openai.baseUrl)
    return {
      provider: input.provider === 'ollama' || input.provider === 'openai' || input.provider === 'auto' ? input.provider : base.provider,
      ollama: { baseUrl: str(ollama.baseUrl, base.ollama.baseUrl), model: str(ollama.model, base.ollama.model) },
      openai: {
        baseUrl,
        model: str(openai.model, base.openai.model),
        apiKey,
        keyOrigin: typeof openai.keyOrigin === 'string' ? openai.keyOrigin : apiKey.trim() ? keyOriginOf(baseUrl) : ''
      }
    }
  }

  it('one written here opens in the published 0.1.0-beta.1 with the server in use whole, whichever side it is on', async () => {
    const main = await launch(saved('auto', { model: 'gemma' }))
    main.setDirectorSettings({ side: 'hosted' })
    main.setDirectorSettings({ openai: { baseUrl: HOSTED, model: 'big' } })
    main.setDirectorSettings({ openai: { apiKey: KEY } })
    expect(published(await onDisk())).toEqual({
      provider: 'openai',
      ollama: { baseUrl: OLLAMA, model: '' },
      openai: { baseUrl: HOSTED, model: 'big', apiKey: KEY, keyOrigin: 'https://api.example.com' }
    })
    main.setDirectorSettings({ side: 'lmstudio' })
    // LM Studio in use, and the hosted key still bound to its own address there, so it is not sent to this one.
    expect(published(await onDisk())).toMatchObject({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', apiKey: KEY, keyOrigin: 'https://api.example.com' } })
    // What the published one keeps opens here again.
    const again = await launch({ director: published(await onDisk()) })
    expect(again.directorSettings()).toMatchObject({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma', hasKey: true } })
  })

  it.each([
    ['not an object', 'x'],
    ['a side it does not know', { side: 'elsewhere', baseUrl: HOSTED, model: 'm' }],
    ['no address', { side: 'hosted', model: 'm' }],
    ['a model that is no word', { side: 'hosted', baseUrl: HOSTED, model: 4 }],
    ['the side already in use, by its address', { side: 'hosted', baseUrl: 'http://localhost:8080/v1', model: 'm' }]
  ])('a kept server in the file with %s is dropped, and the one in use opens', async (_what, other) => {
    const main = await launch(saved('openai', { model: 'gemma' }, other as never))
    expect(main.directorSettings()).toMatchObject({ provider: 'openai', openai: { baseUrl: LM, model: 'gemma' } })
    expect('other' in main.directorSettings()).toBe(false)
  })

  it('a kept address decides its side, not the word beside it: a hosted one called LM Studio is never asked as a local one', async () => {
    const main = await launch(saved('auto', { model: 'gemma' }, { side: 'lmstudio', baseUrl: HOSTED, model: 'm' }))
    expect(main.directorSettings().other).toEqual({ side: 'hosted', baseUrl: HOSTED, model: 'm' })
    expect(keptHere(main.directorSettings())).toBeNull()
  })
})

describe('Auto, with LM Studio kept while Hosted is in use', () => {
  const bothKept = saved('auto', { baseUrl: HOSTED, model: 'big', apiKey: KEY, keyOrigin: 'https://api.example.com' }, { side: 'lmstudio', baseUrl: LM, model: 'gemma' })

  it('a ready LM Studio on this computer is used, and nothing of the brief goes to the hosted server', async () => {
    const main = await launch(bothKept)
    serve({ [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('big') })
    const rows = await main.directorStatus()
    expect(rows.map((r) => [r.id, r.aside === true, r.kind, r.ready])).toEqual([['ollama', false, 'local', false], ['openai', false, 'hosted', true], ['openai', true, 'local', true]])
    expect(chooseProvider('auto', rows)).toEqual({ id: 'openai', aside: true })
    const answer = await main.complete(ASK)
    expect(answer.model).toBe('gemma')
    const told = seen.filter((s) => s.body !== '')
    expect(told.map((s) => [s.url, s.auth])).toEqual([[`${LM}/chat/completions`, undefined]])
  })

  it('a kept LM Studio that is off falls back to the hosted one, with its model and its key', async () => {
    const main = await launch(bothKept)
    serve({ [`${HOSTED}/models`]: models('big') })
    const answer = await main.complete(ASK)
    expect(answer.model).toBe('big')
    expect(seen.filter((s) => s.body !== '').map((s) => [s.url, s.auth])).toEqual([[`${HOSTED}/chat/completions`, `Bearer ${KEY}`]])
  })

  it('its one model is chosen for the kept server, not for the one in use', async () => {
    const main = await launch(saved('auto', { baseUrl: HOSTED, model: '', apiKey: KEY, keyOrigin: 'https://api.example.com' }, { side: 'lmstudio', baseUrl: LM, model: '' }))
    serve({ [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('a', 'b') })
    const rows = await main.directorStatus()
    expect(rows[2]).toMatchObject({ aside: true, ready: true })
    expect((await onDisk()).other).toEqual({ side: 'lmstudio', baseUrl: LM, model: 'gemma' })
    expect((await onDisk()).openai.model).toBe('')
  })

  it('a hosted server that is only kept is never asked, and an explicit choice asks no kept one', async () => {
    let main = await launch(saved('auto', { model: 'gemma', apiKey: KEY, keyOrigin: 'https://api.example.com' }, { side: 'hosted', baseUrl: HOSTED, model: 'big' }))
    serve({ [`${HOSTED}/models`]: models('big') })
    expect(await main.directorStatus()).toHaveLength(2)
    expect(asked().filter((url) => url.includes('api.example.com'))).toEqual([])

    main = await launch({ director: { ...bothKept.director, provider: 'openai' } })
    serve({ [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('big') })
    expect((await main.complete(ASK)).model).toBe('big')
    expect(asked().filter((url) => url.startsWith(LM))).toEqual([])
  })

  const CHANGED = 'The AI model was changed while it was being asked. Try again.'
  /** The models a server lists are asked for while the person presses: what the ask then does, and where its words went. */
  const askedWhile = async (seed: { director: DirectorConfig }, lists: Record<string, unknown>, patches: readonly object[]): Promise<[error: string | null, to: string[]]> => {
    const main = await launch(seed)
    serve(lists)
    const answers = globalThis.fetch
    let left = [...patches]
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const now = left
      left = []
      for (const patch of now) main.setDirectorSettings(patch)
      return answers(url, init)
    })
    const error = await main.complete(ASK).then(
      () => null,
      (err: Error) => err.message
    )
    return [error, seen.filter((s) => s.body !== '').map((s) => s.url)]
  }

  it.each([
    ['LM Studio pressed', [{ side: 'lmstudio' }], `${LM}/chat/completions`],
    ['LM Studio pressed and its address cleared', [{ side: 'lmstudio' }, { openai: { baseUrl: '' } }], null]
  ] as const)('%s while the kept server was being asked: the brief goes to it or nowhere, never to the hosted one', async (_what, patches, to) => {
    const answered = await askedWhile(bothKept, { [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('big') }, patches)
    expect(answered).toEqual(to ? [null, [to]] : [CHANGED, []])
  })

  /*
   * The same for a server in use: on Auto or on LM Studio alone, Hosted pressed
   * while its models were being asked for sent the brief there, with the key.
   */
  it.each([
    ['Hosted pressed, on Auto', 'auto', [{ side: 'hosted' }], `${LM}/chat/completions`],
    ['Hosted pressed, on LM Studio', 'openai', [{ side: 'hosted' }], `${LM}/chat/completions`],
    ['a hosted address typed over it', 'openai', [{ openai: { baseUrl: HOSTED } }], `${LM}/chat/completions`],
    ['Hosted pressed and the kept address gone', 'openai', [{ side: 'lmstudio' }, { openai: { baseUrl: '' } }, { openai: { baseUrl: HOSTED } }], null]
  ] as const)('%s while LM Studio, in use, was being asked: the brief stays on this computer', async (_what, provider, patches, to) => {
    const lmInUse = saved(provider, { model: 'gemma', apiKey: KEY, keyOrigin: 'https://api.example.com' }, { side: 'hosted', baseUrl: HOSTED, model: 'big' })
    const answered = await askedWhile(lmInUse, { [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('big') }, patches)
    expect(answered).toEqual(to ? [null, [to]] : [CHANGED, []])
  })

  it.each([
    ['an address elsewhere', { ollama: { baseUrl: 'http://192.168.1.50:11434' } }, CHANGED],
    ['a model that runs on Ollama’s own servers', { ollama: { model: 'big' } }, CHANGED],
    ['another model of this computer’s', { ollama: { model: 'llama3.2:3b' } }, null]
  ] as const)('%s chosen while Ollama here was being asked: only what is on this computer is asked', async (_what, patch, error) => {
    const local = { director: { ...saved('ollama', {}).director, ollama: { baseUrl: OLLAMA, model: 'gemma4:e2b' } } }
    const lists = { [`${OLLAMA}/api/tags`]: tags('gemma4:e2b', 'llama3.2:3b', { name: 'big', remote_model: 'big', remote_host: 'https://ollama.com:443' }) }
    expect(await askedWhile(local, lists, [patch])).toEqual([error, error ? [] : [`${OLLAMA}/api/chat`]])
  })

  it('an Ollama here is asked with a hosted server in use beside it, and a choice made in the ask reads what is asked, not what is chosen', async () => {
    const main = await launch({ director: { ...bothKept.director, provider: 'auto', ollama: { baseUrl: OLLAMA, model: 'gemma4:e2b' }, other: undefined } })
    serve({ [`${OLLAMA}/api/tags`]: tags('gemma4:e2b'), [`${HOSTED}/models`]: models('big') })
    expect((await main.complete(ASK)).provider).toBe('ollama')
    // The choice an ask carries is the one its status is made for: Auto asks the kept server, whatever is saved.
    const other = await launch({ director: { ...bothKept.director, provider: 'openai' } })
    serve({ [`${LM}/models`]: models('gemma'), [`${HOSTED}/models`]: models('big') })
    expect((await other.complete({ ...ASK, provider: 'auto' })).model).toBe('gemma')
  })

  it('with nothing ready, the kept server’s reason is said with the others', async () => {
    const main = await launch({ director: { ...bothKept.director, openai: { ...bothKept.director.openai, model: 'gone' } } })
    serve({ [`${HOSTED}/models`]: models('big') })
    await expect(main.complete(ASK)).rejects.toThrow(/No model available\..*Hosted API: gone is not on the server\..*Local server \(LM Studio, llama\.cpp\): No server answering at 127\.0\.0\.1:1234.*Ollama is not running/)
  })
})

describe('chooseProvider with a kept row', () => {
  const row = (id: 'ollama' | 'openai', over: Partial<LlmStatus> = {}): LlmStatus => ({ id, label: id, kind: 'local', ready: true, reason: null, ...over })

  it('on this computer first: the server in use, the kept one, Ollama; then what is elsewhere', () => {
    const kept = row('openai', { aside: true })
    const hosted = row('openai', { kind: 'hosted' })
    expect(chooseProvider('auto', [row('ollama'), hosted, kept])).toEqual({ id: 'openai', aside: true })
    expect(chooseProvider('auto', [row('ollama'), hosted, { ...kept, ready: false }])).toEqual({ id: 'ollama' })
    // Ollama whose model runs on Ollama's own servers is not on this computer.
    expect(chooseProvider('auto', [row('ollama', { kind: 'hosted' }), hosted, kept])).toEqual({ id: 'openai', aside: true })
    // With nothing here ready, it still comes before the hosted one: the person's own Ollama, not their key.
    expect(chooseProvider('auto', [row('ollama', { kind: 'hosted' }), hosted])).toEqual({ id: 'ollama' })
    expect(chooseProvider('openai', [row('ollama'), hosted, kept])).toEqual({ id: 'openai' })
  })
})

describe('an Ollama model that does not run on this computer (N23)', () => {
  it('is known by what the server says, else by its tag', () => {
    expect(ollamaRunsAt({ name: 'big', remote_model: 'big', remote_host: 'https://ollama.com:443' })).toBe('ollama.com')
    expect(ollamaRunsAt({ name: 'big', remote_model: 'big' })).toBe('ollama.com')
    expect(ollamaRunsAt({ name: 'gpt-oss:120b-cloud' })).toBe('ollama.com')
    expect(ollamaRunsAt({ name: 'glm-4.6:cloud' })).toBe('ollama.com')
    // An older list: no remote fields, and a word in the name is not a tag.
    for (const name of ['gemma4:e2b', 'cloudy', 'my-cloud', 'llama3.2:latest']) expect(ollamaRunsAt({ name }), name).toBeNull()
    expect(ollamaRunsAt({ name: 'x', remote_model: '', remote_host: '' })).toBeNull()
  })

  it('the chosen one is read from the list, an untagged name as :latest', () => {
    expect(modelRunsAt('big', [{ model: 'big:latest', host: 'ollama.com' }])).toBe('ollama.com')
    expect(modelRunsAt('gemma4:e2b', [{ model: 'big:latest', host: 'ollama.com' }])).toBeNull()
    expect(modelRunsAt('', undefined)).toBeNull()
  })

  it('says where it goes, in one sentence', () => {
    expect(runsElsewhereLine('ollama.com')).toBe("This model runs on Ollama's own servers, so what it is asked goes there.")
    expect(runsElsewhereLine('gpu.example.org')).toBe('This model runs at gpu.example.org, so what it is asked goes there.')
  })

  const withModel = (model: string, baseUrl = OLLAMA): { director: DirectorConfig } => ({ director: { ...saved('auto', { baseUrl: '' }).director, ollama: { baseUrl, model } } })

  it('its row is not local and says where it runs; Auto takes one that is on this computer before it', async () => {
    const main = await launch(withModel('gpt-oss:120b-cloud'))
    serve({ [`${OLLAMA}/api/tags`]: tags('gpt-oss:120b-cloud', 'gemma4:e2b') })
    expect((await main.directorStatus())[0]).toMatchObject({ kind: 'hosted', ready: true, label: 'Ollama (runs at ollama.com)', elsewhere: [{ model: 'gpt-oss:120b-cloud', host: 'ollama.com' }] })
    const local = await launch(withModel('gemma4:e2b'))
    expect((await local.directorStatus())[0]).toMatchObject({ kind: 'local', ready: true, label: 'Ollama (on this machine)' })
  })

  it('is never chosen for the person, and never offered as being on this machine', async () => {
    const main = await launch(withModel(''))
    serve({ [`${OLLAMA}/api/tags`]: tags({ name: 'big', remote_model: 'big', remote_host: 'https://ollama.com:443' }) })
    let [row] = await main.directorStatus()
    expect([row.ready, row.reason]).toEqual([false, 'Choose a model in Settings > AI models. big is available.'])
    expect((await onDisk()).ollama.model).toBe('')
    // One of each: the one that runs here is the one named.
    serve({ [`${OLLAMA}/api/tags`]: tags('gemma4:31b-cloud', 'llama3.2:3b', 'qwen2.5:7b') })
    ;[row] = await main.directorStatus()
    expect(row.reason).toBe('Choose a model in Settings > AI models. llama3.2:3b is on this machine.')
  })

  it('an Ollama at another address is not on this machine either', async () => {
    const main = await launch(withModel('gemma4:e2b', 'http://192.168.1.50:11434'))
    serve({ 'http://192.168.1.50:11434/api/tags': tags('gemma4:e2b') })
    expect((await main.directorStatus())[0]).toMatchObject({ kind: 'hosted', ready: true, label: 'Ollama (at 192.168.1.50)' })
    expect([ollamaIsHere(''), ollamaIsHere('localhost:11434'), ollamaIsHere('192.168.1.50')]).toEqual([true, true, false])
  })
})

describe('what the page may know of the key', () => {
  it('whether there is one and whether it goes to this address: never the key, nor where it belongs', () => {
    const config = saved('openai', { baseUrl: HOSTED, model: 'm', apiKey: KEY, keyOrigin: 'https://api.example.com' }, { side: 'lmstudio', baseUrl: LM, model: 'gemma' }).director
    expect(publicConfig(config)).toEqual({
      provider: 'openai',
      ollama: { baseUrl: OLLAMA, model: '' },
      openai: { baseUrl: HOSTED, model: 'm', hasKey: true, keyGoes: true },
      other: { side: 'lmstudio', baseUrl: LM, model: 'gemma' }
    })
    expect(publicConfig({ ...config, openai: { ...config.openai, baseUrl: 'https://evil.example/v1' } }).openai).toMatchObject({ hasKey: true, keyGoes: false })
    for (const at of [config, onSide(config, 'lmstudio')]) expect(JSON.stringify(publicConfig(at))).not.toMatch(/TWOSERVERS|keyOrigin|apiKey/)
  })
})
