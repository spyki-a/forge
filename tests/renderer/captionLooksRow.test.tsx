import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type CaptionSettings, type Clip, type MediaAsset } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { LOOK_EVERY, captionLookStyles, lookOfLine } from '@shared/captions/looks'
import { captionSpec } from '@shared/captions/line'
import { CAPTION_STYLES, resolveStyle } from '@shared/captions/style'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { lookFromProject, lookIsApplied } from '@shared/look'
import { captionRoute } from '@shared/graphics/fromTimeline'
import { LIT, UNLIT } from '../../src/renderer/src/components/ui/lit'
import { INDIC_CLUSTERS } from '../../src/renderer/src/harness/graphicCheck'

/*
 * The caption block's Looks row (the clip maker's lane 3, piece 2): One
 * look, Smart 2, Smart 3, lit as the clip maker's choices are, calling the
 * store's setCaptionLooks; greyed with the presets while captions are off;
 * one line under it, true for the track. Rendered and pressed as
 * tests/renderer/lookSection.test.tsx does My look: the store mocked to a
 * plain selector over the REAL store's state, the row called as a function
 * and its presses reaching the real actions.
 *
 * The Hindi and Telugu track is the harness's own cluster fixture
 * (graphicCheck.ts INDIC_CLUSTERS); no new string in either script.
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
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const bridge = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }))
vi.stubGlobal('window', {
  forge: {
    getSettings: async () => ({ ...bridge.settings }),
    setSetting: async (key: string, value: unknown) => {
      bridge.settings[key] = value
      return { ...bridge.settings }
    }
  }
})

const { useEditor } = await import('../../src/renderer/src/store')
const {
  OutputStrip,
  CaptionLooksRow,
  LOOKS_LABEL,
  LOOKS_ONE,
  LOOKS_SMART2,
  LOOKS_SMART3,
  LOOKS_LINE_PLAIN,
  LOOKS_LINE_TEXT_STYLE,
  LOOKS_LINE_INDIC,
  LOOKS_LINE_INDIC_TEXT_STYLE,
  looksLine
} = await import('../../src/renderer/src/components/OutputStrip')

const TALK: MediaAsset = {
  id: 'talk', path: '/media/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 180,
  width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 1
}

function words(list: readonly string[]): Word[] {
  return list.map((text, index) => ({ index, text, startMs: index * 500, endMs: index * 500 + 450, confidence: 1 }))
}

/** The talk on the bottom video track, its transcript these words, the captions as given; OUTPUT open. */
function scene(said: readonly string[] | null, captions: Partial<CaptionSettings>): void {
  const base = emptyProject()
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const clip: Clip = {
    id: 'c-talk', assetId: TALK.id, trackId, start: 0, duration: 180, inPoint: 0, volume: 1,
    transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
  }
  const list = said ? words(said) : []
  useEditor.setState({
    ...useEditor.getInitialState(),
    outputOpen: true,
    project: {
      ...base,
      assets: said ? [TALK] : [],
      clips: said ? [clip] : [],
      transcripts: said
        ? { [TALK.id]: { assetId: TALK.id, language: 'en', model: 'test', durationMs: 6000, words: list, segments: segmentIntoSentences(list) } }
        : {},
      captions: { ...base.captions, enabled: true, ...captions }
    }
  })
}

/** The whole strip as markup, one space between words. */
const strip = (): string => renderToStaticMarkup(createElement(OutputStrip)).replace(/\s+/g, ' ')

/** Every element in a tree the row returned, depth first. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  const out: ReactElement<Record<string, unknown>>[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!isValidElement(n)) return
    const el = n as ReactElement<Record<string, unknown>>
    out.push(el)
    walk(el.props.children as ReactNode)
  }
  walk(node)
  return out
}

/** The row as the strip calls it, on the store's state now. */
const row = (indic = false, textStyle = false) => elements(CaptionLooksRow({ indic, textStyle }))
const choices = (indic = false, textStyle = false) => row(indic, textStyle).filter((el) => el.props['data-caption-looks-choice'] !== undefined)
const choice = (id: string) => choices().find((el) => el.props['data-caption-looks-choice'] === id)!
const press = (id: string): void => (choice(id).props.onClick as () => void)()
const lineOf = (indic = false, textStyle = false) => row(indic, textStyle).find((el) => el.props['data-caption-looks-line'] !== undefined)

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState())
})

describe('the Looks row in the caption block', () => {
  it('is in the open strip with its heading and its three choices, under the presets and before the Font control', () => {
    scene(null, {})
    const html = strip()
    for (const label of [LOOKS_LABEL, LOOKS_ONE, LOOKS_SMART2, LOOKS_SMART3]) expect(html).toContain(`>${label}<`)
    // Under the caption presets (Bold centre is the last), above the controls that edit look 1.
    const at = html.indexOf(`>${LOOKS_LABEL}<`)
    expect(at).toBeGreaterThan(html.indexOf('>Bold centre<'))
    expect(at).toBeLessThan(html.indexOf('>Font<'))
    expect([LOOKS_ONE, LOOKS_SMART2, LOOKS_SMART3].map((l) => html.indexOf(`>${l}<`))).toEqual(
      [...[LOOKS_ONE, LOOKS_SMART2, LOOKS_SMART3].map((l) => html.indexOf(`>${l}<`))].sort((a, b) => a - b)
    )
  })

  it('is a group named by its heading, so a screen reader says Looks before each choice', () => {
    scene(null, {})
    const group = row().find((el) => el.props['data-caption-looks'] !== undefined)!
    expect(group.props.role).toBe('group')
    const heading = row().find((el) => el.props.children === LOOKS_LABEL)!
    expect(heading.props.id).toBeTruthy()
    expect(group.props['aria-labelledby']).toBe(heading.props.id)
  })

  it('lights the chosen choice only, with the clip maker’s lit look, and says so with aria-pressed', () => {
    scene(null, {})
    const lit = (id: string): boolean => String(choice(id).props.className).includes(LIT)
    expect(['one', 'smart2', 'smart3'].map(lit)).toEqual([true, false, false])
    expect(choice('one').props['aria-pressed']).toBe(true)
    expect(String(choice('smart2').props.className)).toContain(UNLIT)
    scene(null, { looks: 'smart3' })
    expect(['one', 'smart2', 'smart3'].map(lit)).toEqual([false, false, true])
    expect(['one', 'smart2', 'smart3'].map((id) => choice(id).props['aria-pressed'])).toEqual([false, false, true])
  })

  it('a press writes the choice in one undo step, marks the project changed, and One look takes the key away', () => {
    scene(null, {})
    useEditor.setState({ past: [], future: [], dirty: false })
    press('smart2')
    expect(useEditor.getState().project.captions.looks).toBe('smart2')
    expect(useEditor.getState().past).toHaveLength(1)
    expect(useEditor.getState().dirty).toBe(true)
    // The same choice again writes nothing.
    press('smart2')
    expect(useEditor.getState().past).toHaveLength(1)
    press('smart3')
    expect(useEditor.getState().project.captions.looks).toBe('smart3')
    press('one')
    expect('looks' in useEditor.getState().project.captions).toBe(false)
    expect(useEditor.getState().past).toHaveLength(3)
    useEditor.getState().undo()
    expect(useEditor.getState().project.captions.looks).toBe('smart3')
  })

  it('is greyed with the presets while captions are off, and its line is not shown then', () => {
    scene(null, { enabled: false, looks: 'smart2' })
    expect(choices().map((el) => el.props.disabled)).toEqual([true, true, true])
    expect(lineOf()).toBeUndefined()
    // Still drawn in the strip, so a project saved with looks in turn can be set back once captions are on.
    expect(strip()).toContain(`>${LOOKS_SMART2}<`)
    scene(null, { enabled: true, looks: 'smart2' })
    expect(choices().map((el) => el.props.disabled)).toEqual([false, false, false])
  })

  it('shows its line only while two or three looks are chosen', () => {
    scene(null, {})
    expect(lineOf()).toBeUndefined()
    expect(strip()).not.toContain(LOOKS_LINE_PLAIN)
    scene(null, { looks: 'smart2' })
    expect(lineOf()!.props.children).toBe(LOOKS_LINE_PLAIN)
    scene(null, { looks: 'smart3' })
    expect(lineOf()!.props.children).toBe(LOOKS_LINE_PLAIN)
  })

  it('the four lines say the number of lines the looks change at', () => {
    for (const line of [LOOKS_LINE_PLAIN, LOOKS_LINE_TEXT_STYLE, LOOKS_LINE_INDIC, LOOKS_LINE_INDIC_TEXT_STYLE]) {
      expect(line).toContain(`every ${LOOK_EVERY} lines`)
      expect(line).not.toMatch(/\b(set|rotation|override|foldout|JSON|sidecar)\b/i)
    }
  })

  it('the text-style lines say what a text-style look draws: the spoken word’s colour changes, the other words keep the text style', () => {
    /*
     * Tied to the drawing, not to the constants: under a text style the other
     * words take the text style's fill (spec.styleId), but the spoken word is
     * painted in spec.highlight.color on top of it (render/textPaint.ts), and
     * looks 2 and 3 change that colour and the family on every preset, and the
     * size in at least one look of Smart 3 on every preset (sized to fit,
     * looks.ts lookSize: never larger than look 1, and Clean's look 2 in Anton
     * fits at look 1's own size, so there only look 3's size differs). So the
     * two text-style lines must name the spoken word's colour and must not say
     * the text style keeps its colours.
     */
    const said = words(['Shop', 'the', 'sale', 'today.'])
    for (const preset of CAPTION_STYLES) {
      const style = resolveStyle(preset.id, { textStyleId: TEXT_STYLES[0].id })
      for (const looks of ['smart2', 'smart3'] as const) {
        const set = captionLookStyles({ looks }, style)
        const first = captionSpec(lookOfLine(set, 0), said, 1)
        const sizes = new Set<number>()
        for (const line of [LOOK_EVERY, 2 * LOOK_EVERY].filter((n) => lookOfLine(set, n) !== set[0])) {
          const later = captionSpec(lookOfLine(set, line), said, 1)
          expect(later.styleId, `${preset.id} ${looks} line ${line}`).toBe(first.styleId)
          expect(first.styleId).toBe(TEXT_STYLES[0].id)
          expect(later.highlight!.color, `${preset.id} ${looks} line ${line}`).not.toBe(first.highlight!.color)
          expect(later.size, `${preset.id} ${looks} line ${line}: never larger than look 1`).toBeLessThanOrEqual(first.size)
          if (later.size !== first.size) sizes.add(later.size)
          expect(later.font).not.toBe(first.font)
        }
        if (looks === 'smart3') expect(sizes.size, `${preset.id}: some look of Smart 3 changes the size`).toBeGreaterThan(0)
      }
    }
    for (const line of [LOOKS_LINE_TEXT_STYLE, LOOKS_LINE_INDIC_TEXT_STYLE]) {
      expect(line).toMatch(/spoken word’s colour/)
      expect(line).toMatch(/\bsize\b/)
      expect(line).not.toMatch(/keeps? its own colours/)
    }
    // Font is named on the Latin text-style line only: no text style names a face of its own, so the look's family draws.
    expect(LOOKS_LINE_TEXT_STYLE).toMatch(/\bfont\b/)
  })

  it('picks the line from the route’s answer and the text style', () => {
    expect(looksLine(false, false)).toBe(LOOKS_LINE_PLAIN)
    expect(looksLine(false, true)).toBe(LOOKS_LINE_TEXT_STYLE)
    expect(looksLine(true, false)).toBe(LOOKS_LINE_INDIC)
    expect(looksLine(true, true)).toBe(LOOKS_LINE_INDIC_TEXT_STYLE)
  })

  it('in the strip: a Latin track, a text style, a Hindi and Telugu track, and both, each say their own line', () => {
    scene(['Shop', 'the', 'sale.'], { styleId: 'pop', looks: 'smart2' })
    expect(strip()).toContain(LOOKS_LINE_PLAIN)
    scene(['Shop', 'the', 'sale.'], { styleId: 'pop', looks: 'smart2', overrides: { textStyleId: TEXT_STYLES[0].id } })
    expect(strip()).toContain(LOOKS_LINE_TEXT_STYLE)
    expect(strip()).not.toContain(LOOKS_LINE_PLAIN)
    scene(INDIC_CLUSTERS, { styleId: 'pop', looks: 'smart3' })
    expect(strip()).toContain(LOOKS_LINE_INDIC)
    expect(strip()).not.toContain(LOOKS_LINE_PLAIN)
    scene(INDIC_CLUSTERS, { styleId: 'pop', looks: 'smart3', overrides: { textStyleId: TEXT_STYLES[0].id } })
    expect(strip()).toContain(LOOKS_LINE_INDIC_TEXT_STYLE)
  })

  it('a shaped script that is not Hindi or Telugu says the plain line: the row asks indic, not shaped', () => {
    // The Arabic words tests/graphicDrawList.test.ts already uses (ARABIC): shaped, drawn on the canvas, but in the look's family.
    scene(['مرحبا', 'بالعالم'], { styleId: 'pop', looks: 'smart2' })
    const route = captionRoute(useEditor.getState().project)
    expect(route.shaped).toBe(true)
    expect(route.indic).toBe(false)
    expect(strip()).toContain(LOOKS_LINE_PLAIN)
    expect(strip()).not.toContain(LOOKS_LINE_INDIC)
  })

  it('with nothing transcribed the row still works and says the plain line', () => {
    scene(null, {})
    press('smart2')
    expect(useEditor.getState().project.captions.looks).toBe('smart2')
    expect(strip()).toContain(LOOKS_LINE_PLAIN)
  })
})

describe('My look through the store carries the looks in turn', () => {
  it('saved with Smart 3, applied to a project of one look in one undo step, the row then lights Smart 3', async () => {
    scene(null, { styleId: 'pop', looks: 'smart3' })
    expect(await useEditor.getState().saveLook({ name: 'Turning' })).toBe(true)
    expect(useEditor.getState().savedLooks[0].captions.looks).toBe('smart3')
    useEditor.getState().setCaptionLooks(null)
    useEditor.setState({ past: [], future: [] })
    useEditor.getState().applySavedLook('Turning')
    expect(useEditor.getState().project.captions.looks).toBe('smart3')
    expect(useEditor.getState().past).toHaveLength(1)
    expect(choice('smart3').props['aria-pressed']).toBe(true)
    // And the saved row is marked only while the project's looks are the look's.
    const look = useEditor.getState().savedLooks[0]
    expect(lookFromProject(useEditor.getState().project, { name: 'x' }).captions.looks).toBe(look.captions.looks)
    expect(lookIsApplied(useEditor.getState().project, look)).toBe(true)
    useEditor.getState().setCaptionLooks('smart2')
    expect(lookIsApplied(useEditor.getState().project, look)).toBe(false)
  })
})
