import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_BEATS_NOTE } from '@shared/director/run'
import { BRAND_SCRIPT_NOTE } from '@shared/director/validate2'

/*
 * The Director's result, rendered (docs/BETA.md R1, R2 item 4): an ad cut
 * without its song's beats says so on its own line, not folded among the
 * notes; and the hint under Recipe says the brief's words come first.
 *
 * The store mocked to a plain selector over the REAL store's state, as
 * settingsPanel.test.tsx does it, so the panel reads what a run leaves.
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
const { Director, RECIPE_AUTO_HINT } = await import('../../src/renderer/src/components/Director')

const html = (): string => renderToStaticMarkup(createElement(Director))
const text = (markup: string): string => markup.replace(/<[^>]+>/g, '\n').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
const lines = (markup: string): string[] => text(markup).split('\n').map((l) => l.trim()).filter(Boolean)

afterEach(() => useEditor.setState({ lastDirection: null, directRecipe: 'auto' }))

describe('the Director’s result', () => {
  it('shows the no-beats note on its own line, and counts the other notes without it', () => {
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [NO_BEATS_NOTE, BRAND_SCRIPT_NOTE], baseline: true } })
    const markup = html()
    expect(lines(markup).filter((l) => l === NO_BEATS_NOTE)).toHaveLength(1)
    expect(markup).toContain('data-no-beats-note')
    // The fold holds the one other note; the no-beats note is not counted in it.
    expect(lines(markup)).toContain('1 note')
  })

  it('no such line when the ad was cut on its beats', () => {
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [BRAND_SCRIPT_NOTE], baseline: true } })
    const markup = html()
    expect(markup).not.toContain('data-no-beats-note')
    expect(lines(markup)).not.toContain(NO_BEATS_NOTE)
  })

  it('says under Recipe, on Auto, that the brief’s words come before the tone', () => {
    const markup = html()
    expect(lines(markup)).toContain(RECIPE_AUTO_HINT)
    expect(RECIPE_AUTO_HINT).toMatch(/brief's words, then the tone/)
  })
})
