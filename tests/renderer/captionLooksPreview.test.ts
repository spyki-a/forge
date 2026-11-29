import { describe, expect, it, vi } from 'vitest'
import { lookIndexOf, lookStyles } from '@shared/captions/looks'
import { captionSourceClip } from '@shared/captions/timeline'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { facesFor } from '@shared/render/textPaint'
import { captionWords } from '@shared/graphics/fromTimeline'
import { emptyProject, type Project } from '@shared/timeline'
import { activeCaptionStyle, captionAt, captionFaces, captionLineStyle, previewCaptionSpec } from '../../src/renderer/src/captionPreview'
import { useEditor } from '../../src/renderer/src/store'
import { CASES, FPS, looksProject, plainOutputs } from './captionLooksProjects'

/*
 * Caption looks in turn on the PREVIEW (captions/looks.ts): captionAt says
 * which line is on screen (its number among every line of its file's
 * transcript), the line is drawn in that line's look, and every look's face
 * is listed for the font effect to load. And the store's setter, the twin
 * of Smart placement's. The libass and bake halves are tests/captionLooks.test.ts.
 */

const CANVAS = { width: 1080, height: 1920 }

describe('the preview draws each line in its look, as the export does', () => {
  for (const looks of ['smart2', 'smart3'] as const) {
    it(`${looks}: every sampled line's spec is the bake's layer spec for that line, highlight aside`, () => {
      const project = looksProject(CASES[0], { looks })
      const layers = buildCaptionLayers(project, CANVAS)!.layers.filter((l): l is CaptionLayer => l.kind === 'caption')
      const style = activeCaptionStyle(project)
      const count = looks === 'smart2' ? 2 : 3
      const seen = new Set<number>()
      let compared = 0
      for (let frame = 0; frame < 820; frame += 3) {
        const source = captionSourceClip(project, frame)
        if (!source) continue
        const caption = captionAt(project, source, frame, style)
        if (!caption) continue
        const lineStyle = captionLineStyle(project, style, caption)
        expect(lineStyle).toEqual(lookStyles(style, looks)[lookIndexOf(caption.lineNumber, count)])
        const layer = layers.find((l) => frame >= l.startFrame && frame < l.endFrame)
        if (!layer || layer.spec.content !== caption.words.map((w) => w.text).join(' ')) continue
        const spec = previewCaptionSpec(lineStyle, caption, null)
        const { highlight, ...rest } = spec
        const { highlight: _layerHighlight, ...layerRest } = layer.spec
        expect(rest, `frame ${frame}`).toEqual(layerRest)
        expect(highlight?.color, `frame ${frame}`).toBe(layer.highlight?.color)
        seen.add(lookIndexOf(caption.lineNumber, count))
        compared++
      }
      expect(compared).toBeGreaterThan(40)
      expect([...seen].sort()).toEqual(count === 2 ? [0, 1] : [0, 1, 2])
    })
  }

  it("captionAt's line number is the line's index among every line of its file, not of the clip", () => {
    const project = looksProject(CASES[0], { looks: 'smart3' })
    const style = activeCaptionStyle(project)
    // c2 is file a from 2 s: its first line on screen is not line 0.
    const c2 = project.clips.find((c) => c.id === 'c2')!
    const first = captionAt(project, c2, c2.start + 5, style)!
    const again = captionAt(project, project.clips[0], 0, style)
    expect(first.lineNumber).toBeGreaterThan(0)
    // The same words in clip c1 have the same number.
    const c1Frame = Math.round((first.words[0].startMs / 1000) * FPS) + 1
    expect(captionAt(project, project.clips[0], c1Frame, style)!.lineNumber).toBe(first.lineNumber)
    expect(again === null || again.lineNumber === 0).toBe(true)
    // File b starts at line 0.
    const c3 = project.clips.find((c) => c.id === 'c3')!
    const b = captionAt(project, c3, c3.start + 10, style)!
    expect(b.lineNumber).toBe(0)
    expect(captionLineStyle(project, style, b)).toBe(style)
  })

  it('with Smart 3 on, the preview samples differ from the plain ones (the looks reach the spec)', () => {
    const plain = plainOutputs(CASES[0])
    const set = plainOutputs(CASES[0], { looks: 'smart3' }, { lineNumbers: true })
    expect(set.preview.map((p) => p.frame)).toEqual(plain.preview.map((p) => p.frame))
    const fonts = new Set(set.preview.map((p) => p.spec.font))
    expect(fonts).toEqual(new Set(['Anton', 'Paytone One', 'Bebas Neue']))
    for (const p of set.preview) expect(p.spec.font).toBe(['Anton', 'Paytone One', 'Bebas Neue'][lookIndexOf(p.lineNumber!, 3)])
  })
})

describe("captionFaces lists every look's face", () => {
  it('one look: what facesFor gave before', () => {
    const project = looksProject(CASES[0])
    expect(captionFaces(project)).toEqual(facesFor('Anton', captionWords(project)))
  })

  it("Smart 2 and Smart 3: each look's family, once", () => {
    expect(captionFaces(looksProject(CASES[0], { looks: 'smart2' }))).toEqual(['Anton', 'Paytone One'])
    expect(captionFaces(looksProject(CASES[0], { looks: 'smart3' }))).toEqual(['Anton', 'Paytone One', 'Bebas Neue'])
    expect(captionFaces(looksProject(CASES[0], { looks: 'smart3', enabled: false }))).toEqual([])
  })

  // A Hindi track with Smart 3 keeps its Noto face beside every look's family, stays on the canvas route and
  // draws line 5 in look 2: tests/renderer/indicFontSites.test.ts, beside the shaped-script fixtures it uses.
})

const start = (captions?: Partial<Project['captions']>): void => {
  const base = emptyProject()
  useEditor.setState({ project: { ...base, captions: { ...base.captions, ...captions } }, past: [], future: [], dirty: false })
}

describe('setCaptionLooks, the store setter', () => {
  const captions = (): Project['captions'] => useEditor.getState().project.captions

  it('writes the set in one undo step and marks the project changed; undo takes it back off', () => {
    start()
    useEditor.getState().setCaptionLooks('smart3')
    expect(captions().looks).toBe('smart3')
    expect(useEditor.getState().past).toHaveLength(1)
    expect(useEditor.getState().dirty).toBe(true)
    useEditor.getState().undo()
    expect('looks' in captions()).toBe(false)
    useEditor.getState().redo()
    expect(captions().looks).toBe('smart3')
  })

  it('an unchanged choice on a changed project leaves it marked changed', () => {
    start({ looks: 'smart3' })
    useEditor.setState({ dirty: true })
    useEditor.getState().setCaptionLooks('smart3')
    expect(useEditor.getState().past).toHaveLength(0)
    expect(useEditor.getState().dirty).toBe(true)
  })

  it('one look is no key at all, and an unchanged choice writes nothing', () => {
    start({ looks: 'smart2' })
    useEditor.getState().setCaptionLooks('smart2')
    expect(useEditor.getState().past).toHaveLength(0)
    expect(useEditor.getState().dirty).toBe(false)
    useEditor.getState().setCaptionLooks(null)
    expect('looks' in captions()).toBe(false)
    expect(useEditor.getState().past).toHaveLength(1)
    useEditor.getState().setCaptionLooks('nope' as 'smart2')
    expect(useEditor.getState().past).toHaveLength(1)
  })

  it('keeps every other caption setting', () => {
    start({ enabled: true, styleId: 'clean', overrides: { fontSize: 70 }, placement: 'smart' })
    useEditor.getState().setCaptionLooks('smart2')
    expect(captions()).toStrictEqual({ ...emptyProject().captions, enabled: true, styleId: 'clean', overrides: { fontSize: 70 }, placement: 'smart', looks: 'smart2' })
  })
})

describe('the harness check (captionLooksCheck.ts), in node on the real store', () => {
  it('reads lines 0, 5 and 10 in looks 1, 2 and 3, the preview equal to the export, and puts the page back', async () => {
    vi.stubGlobal('window', {})
    const run = await import('../../src/renderer/src/harness/captionLooksCheck')
    start()
    // The URL tile holding the owner's own video (lane 2's file source): a store subscriber clears it while
    // the made-up project lacks its asset, and the check must put it back.
    const base = useEditor.getState().project
    const own = { id: 'own-a', path: '/made-up/own.mp4', name: 'own.mp4', kind: 'video' as const, durationFrames: 300, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
    const tileFile = { assetId: 'own-a', words: null, run: null, anchorRow: null, clipped: false, clipId: null, failed: false }
    useEditor.setState({ project: { ...base, assets: [own] }, tileFile })
    const ids: (string | undefined)[] = []
    const stop = useEditor.subscribe((s) => ids.push(s.project.id))
    const before = useEditor.getState()
    const result = run.runCaptionLooksCheck()
    stop()
    expect(result.lines.map((l) => [l.line, l.look, l.file, l.pass])).toEqual([
      [0, 1, 'Default', true],
      [5, 2, 'Look2', true],
      [10, 3, 'Look3', true]
    ])
    expect(result.ok).toBe(true)
    expect(result.summary).toBe("lines 0, 5 and 10 drawn in looks 1, 2 and 3; the preview equals the export's layers and caption file for each")
    expect(useEditor.getState().project).toBe(before.project)
    expect(useEditor.getState().past).toBe(before.past)
    expect(useEditor.getState().dirty).toBe(before.dirty)
    expect(useEditor.getState().tileFile).toBe(tileFile)
    // No subscriber saw another project open (a voice-over in progress stops on one).
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids)).toEqual(new Set([before.project.id]))
    // The file's own drawing of each line was read and matched, not only its Style name.
    expect(result.lines.map((l) => l.fileDraws)).toEqual([
      expect.stringMatching(/^Anton 149 &H00FFFFFF\/&H0000D4FF$/),
      expect.stringMatching(/^Paytone One \d+ /),
      expect.stringMatching(/^Bebas Neue \d+ &H00FFFFFF\//)
    ])
    useEditor.setState({ tileFile: null })
    vi.unstubAllGlobals()
  })
})
