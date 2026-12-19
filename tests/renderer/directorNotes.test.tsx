import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BEATS_NEED_HELPER_NOTE, BEATS_UNREAD_NOTE, NO_BEATS_NOTE, fallbackRecipe } from '@shared/director/run'
import { DEFAULT_DIRECTOR, publicConfig } from '@shared/director/provider'
import { BRAND_SCRIPT_NOTE } from '@shared/director/validate2'
import { buildSlots } from '@shared/director/menu'
import { SPINE_RULE } from '@shared/director/apply'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'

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

/** A project holding one clip of the Director's ad: the result is shown only while its ad is in the project. */
function withAd(): ReturnType<typeof emptyProject> {
  const empty = emptyProject()
  const shot: Clip = {
    id: 'ad-shot', assetId: 'ad-photo', trackId: empty.tracks[0].id, start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    generatedBy: { rule: SPINE_RULE, reason: 'test' }
  }
  return { ...empty, clips: [shot] }
}

describe('the Director’s result', () => {
  const before = useEditor.getState().project
  beforeEach(() => useEditor.setState({ project: withAd() }))
  afterEach(() => useEditor.setState({ project: before }))

  it('is not shown when the project holds none of the ad (an Undo of the run, New, Open)', () => {
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [NO_BEATS_NOTE, BRAND_SCRIPT_NOTE], baseline: true } })
    // With the ad in the project the result is there: the check below is not passing on an empty panel.
    expect(lines(html())).toContain('standard cut')
    useEditor.setState({ project: emptyProject() })
    const markup = html()
    expect(lines(markup)).not.toContain('standard cut')
    expect(markup).not.toContain('data-no-beats-note')
    expect(lines(markup)).not.toContain('1 note')
  })

  it('shows the no-beats note on its own line, and counts the other notes without it', () => {
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [NO_BEATS_NOTE, BRAND_SCRIPT_NOTE], baseline: true } })
    const markup = html()
    expect(lines(markup).filter((l) => l === NO_BEATS_NOTE)).toHaveLength(1)
    expect(markup).toContain('data-no-beats-note')
    // The fold holds the one other note; the no-beats note is not counted in it.
    expect(lines(markup)).toContain('1 note')
  })

  it('the unread and install lines are shown the same way, on their own line and out of the fold', () => {
    for (const note of [BEATS_UNREAD_NOTE, BEATS_NEED_HELPER_NOTE]) {
      useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [note, BRAND_SCRIPT_NOTE], baseline: true } })
      const markup = html()
      expect(lines(markup).filter((l) => l === note), note).toHaveLength(1)
      expect(markup).toContain('data-no-beats-note')
      expect(lines(markup), note).toContain('1 note')
    }
  })

  it('no such line when the ad was cut on its beats', () => {
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [BRAND_SCRIPT_NOTE], baseline: true } })
    const markup = html()
    expect(markup).not.toContain('data-no-beats-note')
    expect(lines(markup)).not.toContain(NO_BEATS_NOTE)
  })

  it('says under Recipe, on Auto, that the brief’s words come before the tone (the line’s title since Round 7, item 5)', () => {
    const markup = html()
    // The hint is the Auto line's tooltip now; the line itself names the recipe.
    const auto = /<p data-recipe-auto="" [^>]*title="([^"]*)"[^>]*>([^<]*)<\/p>/.exec(markup)
    expect(auto).not.toBeNull()
    expect(auto![1].replace(/&#x27;|&#39;/g, "'")).toBe(RECIPE_AUTO_HINT)
    expect(lines(markup)).not.toContain(RECIPE_AUTO_HINT)
    expect(RECIPE_AUTO_HINT).toMatch(/brief's words, then the tone/)
    // recipeForTone keeps Energy for an urgent tone whatever the words: the hint says so (the whole-group review).
    expect(RECIPE_AUTO_HINT).toMatch(/urgent tone is always Energy/)
  })
})

/*
 * Fine-tuning Round 7, item 5: on Auto the panel names the recipe the
 * standard cut would use, from the ONE function Direct's own fallback uses
 * (run.ts fallbackRecipe, which menu2For calls), people seen included.
 */
describe('the Recipe line on Auto names the recipe', () => {
  const before = useEditor.getState()
  afterEach(() =>
    useEditor.setState({ project: before.project, directBrief: before.directBrief, directorStatus: null, directorConfig: null, directRecipe: 'auto' })
  )
  const autoLine = (): string => {
    const m = /<p data-recipe-auto="" [^>]*>([^<]*)<\/p>/.exec(html())
    return (m?.[1] ?? '').replace(/&#x27;|&#39;/g, "'")
  }
  const look = (people: 'none' | 'two') => ({
    key: 'k', model: 'm', at: '2026-12-18T00:00:00.000Z', people, shot: 'medium' as const, mood: 'warm' as const, product_visible: 'no' as const, hero: 'usable' as const, words: ''
  })
  const withPhoto = (people: 'none' | 'two'): ReturnType<typeof emptyProject> => {
    const photo: MediaAsset = { id: 'ph', path: '/p/couple.jpg', name: 'couple.jpg', kind: 'image', durationFrames: 0, width: 800, height: 600, fps: null, hasVideo: true, hasAudio: false, size: 10 }
    return { ...emptyProject(), assets: [photo], vision: { ph: { key: 'k', look: look(people) } } } as never
  }

  it('an empty energetic brief, no model: Energy, from the words and the tone', () => {
    useEditor.setState({ project: emptyProject(), directBrief: { ...before.directBrief, product: '', tone: 'energetic' } })
    expect(autoLine()).toBe("Auto: Energy, from the brief's words and the tone.")
  })

  it('a couple who weds: Wedding highlight', () => {
    useEditor.setState({ project: emptyProject(), directBrief: { ...before.directBrief, product: 'Priya weds Arjun', tone: 'energetic' } })
    expect(autoLine()).toBe("Auto: Wedding highlight, from the brief's words and the tone.")
  })

  it('a calm brief: Wedding highlight when the eyes saw people, Fashion when they saw none, as Direct’s own fallback', () => {
    const brief = { ...before.directBrief, product: 'Priya and Arjun', tone: 'calm' as const }
    useEditor.setState({ project: withPhoto('two'), directBrief: brief })
    expect(autoLine()).toBe("Auto: Wedding highlight, from the brief's words and the tone.")
    // The same function Direct's standard cut takes its recipe from (menu2For → fallbackRecipe).
    expect(fallbackRecipe(brief, true, null).name).toBe('Wedding highlight')
    useEditor.setState({ project: withPhoto('none'), directBrief: brief })
    expect(autoLine()).toBe("Auto: Fashion / perfume, from the brief's words and the tone.")
  })

  it('with a model ready: the model chooses, and the line still says what lands without one', () => {
    useEditor.setState({
      project: emptyProject(),
      directBrief: { ...before.directBrief, product: 'Glow serum', tone: 'energetic' },
      directorStatus: [{ id: 'openai', label: 'Local server (LM Studio, llama.cpp)', kind: 'local', ready: true, reason: null }],
      directorConfig: publicConfig({ ...DEFAULT_DIRECTOR, openai: { ...DEFAULT_DIRECTOR.openai, model: 'm' } })
    })
    expect(autoLine()).toBe('Auto: the model chooses. Without a model, Product reveal.')
  })

  it('a pinned recipe shows its own intent, not the Auto line', () => {
    useEditor.setState({ project: emptyProject(), directRecipe: 'energy' })
    expect(html()).not.toContain('data-recipe-auto')
  })
})

describe('the Director’s pictures', () => {
  // The whole-group review: the row's length is the one the Director is told (buildSlots' tenth of a second),
  // not a second rounding: 3 frames at 20 fps is 0.15 s, which toFixed(1) alone writes as 0.1.
  it('a video’s length reads as buildSlots rounds it', () => {
    const clip: MediaAsset = {
      id: 'v', path: '/p/v.mov', name: 'v.mov', kind: 'video', durationFrames: 3, width: 1920, height: 1080, fps: 20, hasVideo: true, hasAudio: false, size: 10
    }
    const empty = emptyProject()
    const project = { ...empty, settings: { ...empty.settings, fps: 20 }, assets: [clip] }
    const before = useEditor.getState().project
    useEditor.setState({ project })
    try {
      expect(buildSlots(project)[0].seconds).toBe(0.2)
      expect(text(html())).toContain('▶ 0.2s')
    } finally {
      useEditor.setState({ project: before })
    }
  })
})
