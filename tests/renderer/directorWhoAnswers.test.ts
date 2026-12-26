import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
const { Director, FOCUS_ASK_EVERY_MS, shouldAskOnFocus } = await import('../../src/renderer/src/components/Director')
const { STOP_DIRECTING } = await import('../../src/renderer/src/store')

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
const HOSTED_REASON = 'Add the address and your key in Settings > AI models.'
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
  markup.replace(/<[^>]+>/g, '\n').replace(/&#x27;|&#39;/g, "'").replace(/&gt;/g, '>').replace(/&amp;/g, '&')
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

  it('LM Studio kept while Hosted is in use: named with its own model when it answers, and never when it does not', () => {
    const other = { side: 'lmstudio' as const, baseUrl: 'http://127.0.0.1:1234/v1', model: 'kept-model' }
    const page = (kept: boolean): string => {
      useEditor.setState({
        directorStatus: [ollama(false), hosted(true), { ...openai(kept), aside: true }],
        directorConfig: publicConfig({ ...config('auto'), openai: { ...DEFAULT_DIRECTOR.openai, baseUrl: 'https://api.example.com/v1', model: 'hosted-model' }, other })
      } as never)
      return text(renderToStaticMarkup(createElement(Director)))
    }
    expect(page(true)).toContain('kept-model')
    expect(page(true)).not.toContain('hosted-model')
    expect(page(false)).toContain('hosted-model')
    expect(page(false)).not.toContain('kept-model')
    // Hosted chosen by name: the kept row answers for nothing.
    useEditor.setState({ directorConfig: publicConfig({ ...config('openai'), openai: { ...DEFAULT_DIRECTOR.openai, model: 'hosted-model' }, other }) } as never)
    expect(text(renderToStaticMarkup(createElement(Director)))).toContain('hosted-model')
  })

  it('Ollama alone ready on Auto is still the one named', () => {
    const page = render([ollama(true), openai(false)], 'auto')
    expect(page).toContain(OLLAMA_LABEL)
    expect(page).not.toContain(LM_REASON)
  })
})

/*
 * Fine-tuning Round 7: the line's title is its own words (item 4), so a
 * reason too long for the panel can be read whole; it is asked again on the
 * window's focus only while not ready, and at most once every ten seconds;
 * the running Direct has its Stop beside it (item 11).
 */
describe('the who-answers line and the Direct button (Round 7)', () => {
  const unescape = (s: string): string => s.replace(/&#x27;|&#39;/g, "'").replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const who = (markup: string): { title: string; shown: string } => {
    const m = /<span data-who-answers="" [^>]*title="([^"]*)"[^>]*>([\s\S]*?)<\/span><button data-settings-gear/.exec(markup)
    expect(m).not.toBeNull()
    return { title: unescape(m![1]), shown: unescape(m![2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() }
  }
  const html = (status: LlmStatus[] | null, provider: DirectorConfig['provider'] = 'auto'): string => {
    useEditor.setState({ directorStatus: status, directorConfig: publicConfig(config(provider)) } as never)
    return renderToStaticMarkup(createElement(Director))
  }

  it('the title is the line’s own visible words, ready, not ready, hosted, and still looking', () => {
    for (const [status, provider] of [
      [[ollama(false), openai(false)], 'auto'],
      [[ollama(true), openai(true)], 'auto'],
      [[ollama(false), hosted(false)], 'auto'],
      [[ollama(true), openai(false)], 'ollama'],
      [null, 'auto']
    ] as [LlmStatus[] | null, DirectorConfig['provider']][]) {
      const { title, shown } = who(html(status, provider))
      expect(title).toBe(shown)
      expect(title.length).toBeGreaterThan(0)
    }
    expect(who(html([ollama(false), openai(false)])).title).toBe(`● ${LM_REASON}`)
    expect(who(html([ollama(true), openai(true)])).title).toBe(`● ${LM_LABEL} · google/gemma-4-e2b`)
  })

  it('asks again on focus only while not ready, at most once every ten seconds', () => {
    expect(FOCUS_ASK_EVERY_MS).toBe(10_000)
    expect(shouldAskOnFocus(true, 1_000_000, -Infinity)).toBe(false)
    expect(shouldAskOnFocus(false, 1_000_000, -Infinity)).toBe(true)
    expect(shouldAskOnFocus(false, 1_000_000, 1_000_000 - 9_999)).toBe(false)
    expect(shouldAskOnFocus(false, 1_000_000, 1_000_000 - 10_000)).toBe(true)
    // The effect: one focus listener, added only while not ready, removed on unmount; through the pure rule above.
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Director.tsx'), 'utf8')
    expect([...source.matchAll(/window\.addEventListener\('focus', onFocus\)/g)]).toHaveLength(1)
    expect([...source.matchAll(/return \(\) => window\.removeEventListener\('focus', onFocus\)/g)]).toHaveLength(1)
    expect(source).toMatch(/useEffect\(\(\) => \{\s*if \(chosenReady\) return\s*const onFocus = \(\): void => \{\s*const now = performance\.now\(\)\s*if \(!shouldAskOnFocus\(chosenReady, now, focusAskedAt\)\) return\s*focusAskedAt = now\s*void refresh\(\)/)
    // No new timer loop.
    expect(source).not.toMatch(/setInterval\(/)
  })

  it('the Stop beside Direct shows only while it directs, titled and labelled', () => {
    useEditor.setState({ project: { ...emptyProject(), assets: [{ id: 'p', path: '/p/p.jpg', name: 'p.jpg', kind: 'image', durationFrames: 150, width: 10, height: 10, fps: null, hasVideo: true, hasAudio: false, size: 1 }] }, directBrief: { ...useEditor.getState().directBrief, product: 'x' } } as never)
    useEditor.setState({ directing: false } as never)
    expect(html([ollama(false), openai(false)])).not.toContain('data-direct-stop')
    useEditor.setState({ directing: true, directStage: 'asking the model' } as never)
    const running = html([ollama(false), openai(false)])
    expect(STOP_DIRECTING).toBe('Stop directing')
    expect(running).toMatch(new RegExp(`<button type="button" data-direct-stop="" title="${STOP_DIRECTING}" aria-label="${STOP_DIRECTING}"`))
    expect(running).toContain('asking the model')
    useEditor.setState({ directing: false, directStage: null } as never)
  })
})
