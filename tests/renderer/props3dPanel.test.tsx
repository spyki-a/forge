import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Props3d } from '../../src/renderer/src/components/tools/Props3d'
import { useEditor } from '../../src/renderer/src/store'

/*
 * The 3D props tile with no switch (the owner, 2026-12-09; docs/PRODUCT.md
 * 4.14, 6.2). Its On/Off switch turned nothing on: it only revealed Frequency
 * and Place props. So those show at once, on a fresh project, and there is no
 * On or Off to press. What Place props does is unchanged (tests/toolPanels.test.ts
 * holds that its one run button calls the store's applyPropRule).
 *
 * Rendered to static markup with the real store, which answers every
 * selector from its initial state on the server: a fresh project.
 */

const html = (): string => renderToStaticMarkup(createElement(Props3d))
const texts = (markup: string): string[] =>
  markup
    .split(/<[^>]*>/)
    .map((t) => t.trim())
    .filter(Boolean)

describe('the 3D props tile', () => {
  it('shows Frequency and Place props at once, on a fresh project', () => {
    const shown = texts(html())
    expect(shown).toContain('Frequency')
    expect(shown).toContain('Place props')
    // The frequency slider itself, and the line that says why Place props waits.
    expect(html()).toMatch(/<input type="range" min="1" max="20" step="1"/)
    // Round 7, item 21: the clips the plan reads, on the timeline (tests/renderer/buildWaitsTiles.test.tsx holds the rest).
    expect(shown).toContain('Transcribe a clip on a video track that is showing: props fire on its spoken words.')
  })

  it('has no On/Off switch, and the store no field that switch held', () => {
    const shown = texts(html())
    expect(shown).not.toContain('On')
    expect(shown).not.toContain('Off')
    // Nothing saved it (a store field only), so it went with the switch.
    expect(Object.keys(useEditor.getState())).not.toContain('propsEnabled')
    expect(Object.keys(useEditor.getState())).not.toContain('setPropsEnabled')
  })
})
