import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject } from '@shared/timeline'
import { DEFAULT_DIRECTOR, publicConfig, type DirectorConfig, type LlmStatus } from '@shared/director/provider'

/*
 * The Director's "who answers" line follows main's own choice
 * (chooseProvider), not an order of its own (docs/BETA.md R10): with nothing
 * running on Auto it gives LM Studio's reason, never "install it from
 * ollama.com"; with both ready it names LM Studio, the server main would ask;
 * an explicit Ollama still shows Ollama's own line.
 *
 * The store mocked to a plain selector over the REAL store's state, as
 * directorLeaveOut.test.ts does, so the panel renders what the store holds.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { Director } = await import('../../src/renderer/src/components/Director')

const LM_REASON = 'No server answering at 127.0.0.1:1234 — in LM Studio, start the server from the Developer tab'
const OLLAMA_REASON = 'Ollama is not running. Start it, or install it from ollama.com'
const LM_LABEL = 'Local server (LM Studio, llama.cpp)'
const OLLAMA_LABEL = 'Ollama (on this machine)'

const ollama = (ready: boolean): LlmStatus => ({
  id: 'ollama', label: OLLAMA_LABEL, kind: 'local', ready, reason: ready ? null : OLLAMA_REASON
})
const openai = (ready: boolean): LlmStatus => ({
  id: 'openai', label: LM_LABEL, kind: 'local', ready, reason: ready ? null : LM_REASON
})
// main's openai row when its address is not on this computer (main/director.ts: label 'Hosted API', NO_ENDPOINT).
const HOSTED_REASON = 'Add the endpoint and your key in the Director settings'
const hosted = (ready: boolean): LlmStatus => ({
  id: 'openai', label: 'Hosted API', kind: 'hosted', ready, reason: ready ? null : HOSTED_REASON
})
const config = (provider: DirectorConfig['provider']): DirectorConfig => ({
  ...DEFAULT_DIRECTOR,
  provider,
  ollama: { ...DEFAULT_DIRECTOR.ollama, model: 'gemma4:e2b' },
  openai: { ...DEFAULT_DIRECTOR.openai, model: 'google/gemma-4-e2b' }
})

const text = (markup: string): string =>
  markup.replace(/<[^>]+>/g, '\n').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
const render = (status: LlmStatus[], provider: DirectorConfig['provider']): string => {
  // main's directorStatus() order, [ollama, openai], as the bridge gives it.
  useEditor.setState({ directorStatus: status, directorConfig: publicConfig(config(provider)) } as never)
  return text(renderToStaticMarkup(createElement(Director)))
}

beforeEach(() => {
  vi.stubGlobal('window', { forge: { builtInLooks: async () => [] } })
  useEditor.setState({ project: emptyProject() } as never)
})

describe('the Director’s “who answers” line (BETA.md R10)', () => {
  it('with nothing running on Auto, gives LM Studio’s reason, not Ollama’s', () => {
    const page = render([ollama(false), openai(false)], 'auto')
    expect(page).toContain(LM_REASON)
    expect(page).not.toContain('ollama.com')
  })

  it('with both ready on Auto, names LM Studio and its model, the server main asks', () => {
    const page = render([ollama(true), openai(true)], 'auto')
    expect(page).toContain(`${LM_LABEL}`)
    expect(page).toContain('google/gemma-4-e2b')
    expect(page).not.toContain(OLLAMA_LABEL)
  })

  it('an explicit Ollama still shows Ollama’s own line, ready or not', () => {
    expect(render([ollama(false), openai(true)], 'ollama')).toContain(OLLAMA_REASON)
    const ready = render([ollama(true), openai(true)], 'ollama')
    expect(ready).toContain(OLLAMA_LABEL)
    expect(ready).toContain('gemma4:e2b')
  })

  it('with nothing running on Auto and a hosted address set, gives the hosted row’s reason, not Ollama’s', () => {
    const page = render([ollama(false), hosted(false)], 'auto')
    expect(page).toContain(HOSTED_REASON)
    expect(page).not.toContain('ollama.com')
  })

  it('with a ready Ollama and a ready hosted address on Auto, still names Ollama: local before hosted', () => {
    const page = render([ollama(true), hosted(true)], 'auto')
    expect(page).toContain(OLLAMA_LABEL)
    expect(page).not.toContain('Hosted API')
  })

  it('Ollama alone ready on Auto is still the one named', () => {
    const page = render([ollama(true), openai(false)], 'auto')
    expect(page).toContain(OLLAMA_LABEL)
    expect(page).not.toContain(LM_REASON)
  })
})
