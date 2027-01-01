import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PublicDirectorConfig } from '@shared/director/provider'
import { KEY_FOR_ANOTHER_ADDRESS, KEY_NEEDS_HTTPS, KEY_NOT_SENT_ON } from '@shared/director/keyBinding'
import type { SettingsPageId } from '@shared/settingsPages'
import { dotClass } from '../../src/renderer/src/components/SettingsPanel'
import { SettingsWindow } from '../../src/renderer/src/components/SettingsWindow'

/*
 * Settings, rendered: its sections on their pages (docs/WINDOW.md §3.9, step 6; the window since UI Round 2).
 *
 * The source half is tests/settingsPanel.test.ts: the panel reads nothing
 * key-shaped but `hasKey`. This is what it actually draws: a key handed to it
 * anyway — the main process strips it in publicConfig, so this is the second
 * wall — never reaches the markup, and the password field holds only what is
 * being typed. Rendered to static markup, so effects (the refresh on open, the
 * Escape listener) do not run and no bridge is needed.
 *
 * The store is replaced by a plain selector over a plain object: rendered on
 * the server, zustand answers every selector from its INITIAL state (its
 * getServerSnapshot), so the real store could never show the panel open.
 */

const fake = vi.hoisted(() => ({ state: {} as Record<string, unknown> }))
vi.mock('../../src/renderer/src/store', () => ({
  useEditor: (select: (s: Record<string, unknown>) => unknown) => select(fake.state)
}))

/*
 * A config that carries a key where none should be — at the top, where a
 * careless `{config.apiKey}` would read it, and inside openai, as the main
 * process's own DirectorConfig has it. publicConfig strips both; this is the
 * panel's half: even handed one, it must not show it.
 */
const SECRET = 'sk-census-SECRET-0123456789'
const smuggled = (hasKey: boolean, provider: PublicDirectorConfig['provider'] = 'auto'): PublicDirectorConfig =>
  ({
    apiKey: SECRET,
    provider,
    ollama: { baseUrl: 'http://127.0.0.1:11434', model: '' },
    openai: { baseUrl: 'https://api.example.com/v1', model: 'm', hasKey, apiKey: SECRET }
  }) as unknown as PublicDirectorConfig

/** Settings on a page: AI models, unless a test says another. */
const render = (page: SettingsPageId = 'ai'): string => {
  fake.state.settingsPage = page
  return renderToStaticMarkup(createElement(SettingsWindow, { onReport: () => undefined }))
}

beforeEach(() => {
  fake.state = {
    settingsOpen: true,
    setSettingsOpen: () => undefined,
    directorStatus: [],
    directorConfig: null,
    refreshDirector: async () => undefined,
    setDirectorProvider: async () => undefined,
    splitModel: null,
    refreshSplitModel: async () => undefined,
    reframe: { model: null },
    refreshReframeModel: async () => undefined,
    setSettingsPage: () => undefined,
    openSettingsAt: () => undefined,
    helperStatus: null,
    phoneStatus: null,
    helperJob: null,
    helperUi: { busy: null, error: null, removing: null },
    pressHelper: async () => undefined,
    setRemoveModels: () => undefined,
    cancelRemove: () => undefined,
    confirmRemove: async () => undefined,
    speechModel: null,
    speechChoice: null,
    speechModels: {},
    speechFetch: null,
    refreshSpeechModel: async () => undefined,
    refreshSpeechModels: async () => undefined,
    chooseSpeechModel: async () => undefined,
    getSpeechModel: async () => undefined,
    updateInfo: null,
    refreshUpdateInfo: async () => undefined,
    setUpdateNotice: async () => undefined,
    updateCheck: { kind: 'idle' },
    checkForUpdate: async () => undefined
  }
})

describe('the window, rendered', () => {
  it('draws nothing while closed', () => {
    fake.state.settingsOpen = false
    expect(render()).toBe('')
  })

  it('says a key is saved, offers to clear it, and never shows it', () => {
    fake.state.directorConfig = smuggled(true)
    const html = render()
    expect(html).toContain('•••••••• (saved)')
    expect(html).toContain('>Clear</button>')
    expect(html).not.toContain(SECRET)
    expect(html).not.toContain('sk-census')
    // The field itself is empty: it holds only what is being typed.
    const fields = [...html.matchAll(/<input[^>]*type="password"[^>]*>/g)]
    expect(fields).toHaveLength(1)
    expect(fields[0][0]).toContain('value=""')
  })

  /*
   * R2 item 5, the critics' fix: main puts a hosted server's refusal into the
   * status's reason as it came ("The server returned 401 … {json body}"); the
   * panel drew it raw. Now through plainError: the status, never the body.
   * The app's own reasons come back as written.
   */
  it('shows a model server’s reason in plain words, in sight or on a title: never a hosted server’s raw answer', () => {
    fake.state.directorStatus = [
      { id: 'ollama', label: 'Ollama', kind: 'local', ready: false, reason: 'Ollama is not running. Start it, or install it from ollama.com' },
      {
        id: 'openai',
        label: 'Hosted',
        kind: 'hosted',
        ready: false,
        reason: 'The server returned 401 when asked for its models. {"error":{"message":"Incorrect API key provided: sk-ab***cd"}}'
      }
    ]
    // Without the way to this page (Round 7, item 22): this is that page.
    const plain = { ollama: 'Ollama is not running. Start it, or install it from ollama.com', openai: 'The server did not accept the key. Check the key, then try again.' }
    const drawn = (provider: PublicDirectorConfig['provider']): string => {
      fake.state.directorConfig = smuggled(true, provider)
      const html = render()
      for (const raw of ['returned 401', 'Incorrect API key', 'sk-ab', '{&quot;error']) expect(html, raw).not.toContain(raw)
      return html
    }
    // Chosen by name: under that server's boxes. On Auto: on the title of its state.
    expect(drawn('openai')).toContain(`>${plain.openai}</div>`)
    expect(drawn('ollama')).toContain(`>${plain.ollama}</div>`)
    const auto = drawn('auto')
    for (const reason of Object.values(plain)) expect([auto.includes(`title="${reason}"`), auto.includes(`>${reason}<`)], reason).toEqual([true, false])
  })

  /* Security review B7: a key kept for another address, or for plain http elsewhere, says so in plain words, and never shows the key. */
  it('says plainly when the saved key must be entered again, or needs an https address', () => {
    for (const reason of [KEY_FOR_ANOTHER_ADDRESS, KEY_NEEDS_HTTPS, KEY_NOT_SENT_ON]) {
      fake.state.directorConfig = smuggled(true, 'openai')
      fake.state.directorStatus = [{ id: 'openai', label: 'Hosted API', kind: 'hosted', ready: false, reason }]
      const html = render()
      expect(html, reason).toContain(`>${reason}</div>`)
      expect(html, reason).toContain('•••••••• (saved)')
      expect(html, reason).not.toContain(SECRET)
    }
  })

  /* The main way a person's words and photos leave the computer: its heading is one word, so the press says it. */
  it('says on the Hosted press what a server elsewhere is sent, and on Auto which goes first: on the titles, not in sight', () => {
    fake.state.directorConfig = smuggled(false)
    const html = render()
    const titleOf = (id: string): string | undefined => html.match(new RegExp(`<button data-ai-choice="${id}" title="([^"]*)"`))?.[1]
    expect(titleOf('hosted')).toMatch(/^A server elsewhere, .*your words and small copies of your photos\.$/)
    expect(titleOf('auto')).toMatch(/on this computer first\.$/)
    // The other two send nothing away by themselves, and have none.
    expect(html.match(/<button data-ai-choice="(?:ollama|lmstudio)" aria-pressed/g)).toHaveLength(2)
    expect(html.replace(/<[^>]+>/g, '\n')).not.toMatch(/server elsewhere|whichever is ready/)
  })

  it('asks for a key on a hosted server without one, and has no Clear', () => {
    fake.state.directorConfig = smuggled(false)
    const html = render()
    expect(html).toContain('placeholder="paste your key"')
    expect(html).not.toContain('>Clear</button>')
    expect(html).not.toContain(SECRET)
  })

  it('shows the AI helper in plain words, with the reason when there is one', () => {
    fake.state.helperStatus = { state: 'failed', error: 'Could not start the AI helper: spawn python3 ENOENT', source: { kind: 'path', python: 'python3' } }
    const html = render('helper')
    expect(html).toContain('>Not running<')
    // The reason, in plain words (R2 item 5): never the spawn's own text.
    expect(html).toContain('The AI helper could not start.')
    expect(html).not.toContain('ENOENT')
    expect(html).toContain(dotClass('red'))
  })

  it('reads Starting, grey, before the helper has answered', () => {
    const html = render('helper')
    expect(html).toContain('>Starting<')
    expect(html).toContain(dotClass('grey'))
    expect(html).not.toContain(dotClass('red'))
  })
})

describe('the dot', () => {
  it('has one colour per reading, and they differ', () => {
    const colours = (['grey', 'green', 'red'] as const).map(dotClass)
    expect(new Set(colours).size).toBe(3)
    expect(dotClass('green')).toBe('bg-emerald-500')
    expect(dotClass('red')).toBe('bg-red-500')
  })
})
