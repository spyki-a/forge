import { describe, it, expect } from 'vitest'
import { captionSpec } from '@shared/captions/line'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { lookStyles } from '@shared/captions/looks'
import { captionNeedsCanvas, captionRoute, captionStyleIsAnimated } from '@shared/graphics/fromTimeline'
import { sanitizedProject } from '@shared/project/sanitize'
import { emptyProject, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { useEditor } from '../../src/renderer/src/store'

/*
 * KINETIC CAN BE MADE STILL (fine-tuning Round 5, item 9).
 *
 * Kinetic is `animated: true` with no animationId, and line.ts gives it the
 * word pop; the Animation picker's None reports undefined, and
 * setCaptionOverride removed the key, which changed nothing. Now None on a
 * preset that moves by itself writes `animated: false`; on a still preset it
 * writes nothing new; a picked animation removes that key; setCaptionStyle
 * does not carry it, so Kinetic picked again moves again. Against the real
 * store, as tests/renderer/graphicStyleStore.test.ts is. Every comparison of
 * what the store wrote is toStrictEqual, which sees a present-but-empty key.
 */

const WORDS: Word[] = ['go', 'big', 'now'].map((text, index) => ({ index, text, startMs: index * 300, endMs: index * 300 + 300, confidence: 1 }))

const captions = (): Project['captions'] => useEditor.getState().project.captions
const overrides = (): Record<string, unknown> => (captions().overrides ?? {}) as Record<string, unknown>
const resolved = (): ReturnType<typeof resolveStyle> => resolveStyle(captions().styleId, overrides() as StyleOverrides)
const history = (): number => useEditor.getState().past.length

function start(styleId: string, over: Record<string, unknown> = {}): void {
  useEditor.setState({ project: { ...emptyProject(), captions: { enabled: true, styleId, overrides: over } }, past: [], future: [] })
}

describe('the Animation picker’s None on Kinetic', () => {
  it('an older project with no override keeps Kinetic’s motion', () => {
    start('kinetic')
    expect(captionSpec(resolved(), WORDS, 0).animationId).toBe('pop')
    expect(captionNeedsCanvas(resolved())).toBe(true)
  })

  it('None writes animated false in one undo step: the words still, None lit, the burned-in route, Reset lit', () => {
    start('kinetic')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    expect(overrides()).toStrictEqual({ animated: false })
    expect(history()).toBe(1)
    const spec = captionSpec(resolved(), WORDS, 1)
    // The picker lights the chip whose id is the sample's animationId: undefined is None.
    expect(spec.animationId).toBeUndefined()
    expect(captionNeedsCanvas(resolved())).toBe(false)
    expect(captionStyleIsAnimated(resolved())).toBe(false)
    // The words and the lit word are still there, only still.
    expect(spec.content).toBe('go big now')
    expect(spec.highlight?.word).toBe(1)
    // OutputStrip's Reset is lit by any override.
    expect(Object.keys(overrides()).length).toBeGreaterThan(0)
    // Looks 2 and 3 are made from look 1's resolved style, so they are still too.
    for (const look of lookStyles(resolved(), 'smart3')) expect(captionSpec(look, WORDS, 0).animationId).toBeUndefined()
    useEditor.getState().undo()
    expect(overrides()).toStrictEqual({})
  })

  it('a still Kinetic goes to libass by the route (Anton, a family libass finds, Latin words)', () => {
    start('kinetic')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    const project: Project = {
      ...useEditor.getState().project,
      clips: [],
      transcripts: {}
    }
    expect(captionRoute(project).route).toBe('libass')
    start('kinetic')
    expect(captionRoute({ ...useEditor.getState().project, clips: [], transcripts: {} }).route).toBe('canvas')
  })

  it('the saved override survives the project loader', () => {
    start('kinetic')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    expect(sanitizedProject(useEditor.getState().project).captions.overrides).toStrictEqual({ animated: false })
  })

  it('an animation picked after None removes the key, so the pick is what moves', () => {
    start('kinetic')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    useEditor.getState().setCaptionOverride('animationId', 'wave')
    expect(overrides()).toStrictEqual({ animationId: 'wave' })
    expect(captionSpec(resolved(), WORDS, 0).animationId).toBe('wave')
    // And None again goes back to still, not to Kinetic's pop.
    useEditor.getState().setCaptionOverride('animationId', undefined)
    expect(overrides()).toStrictEqual({ animated: false })
    expect(captionSpec(resolved(), WORDS, 0).animationId).toBeUndefined()
  })

  it('Pop after None leaves no override; Kinetic again moves again', () => {
    start('kinetic')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    useEditor.getState().setCaptionStyle('pop')
    expect(captions().styleId).toBe('pop')
    expect(overrides()).toStrictEqual({})
    useEditor.getState().setCaptionStyle('kinetic')
    expect(overrides()).toStrictEqual({})
    expect(captionSpec(resolved(), WORDS, 0).animationId).toBe('pop')
  })
})

describe('None on a still preset, and the other keys', () => {
  it('None on Pop writes no override: Reset not lit by it', () => {
    start('pop')
    useEditor.getState().setCaptionOverride('animationId', undefined)
    expect(overrides()).toStrictEqual({})
    start('pop', { animationId: 'wave' })
    useEditor.getState().setCaptionOverride('animationId', undefined)
    expect(overrides()).toStrictEqual({})
    expect(captionSpec(resolved(), WORDS, 0).animationId).toBeUndefined()
  })

  it('fontFamily undefined still removes its override, on Kinetic and on Pop', () => {
    for (const id of ['kinetic', 'pop']) {
      start(id, { fontFamily: 'Bebas Neue' })
      useEditor.getState().setCaptionOverride('fontFamily', undefined)
      expect(overrides(), id).toStrictEqual({})
    }
  })
})
