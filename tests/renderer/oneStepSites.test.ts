import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

/*
 * Every control that writes the project on each input event goes through the
 * one-step mechanism (docs/POLISH.md Round 3, item 1): each range input and
 * colour well among the editor's components (src/renderer/src/oneStep.ts's
 * `stepStarts` and `writeInStep`; the shared Slider is one of them and stands
 * for its 53 uses), and each pointer drag of its own that writes on every
 * move (`inOneStep` with a key made at the press). The behaviour is held by
 * tests/renderer/oneStepControls.test.ts; this holds that no site was missed
 * and that a new one cannot be added without it.
 *
 * components/tools/ is left out on purpose: its ranges write the tools'
 * settings with a plain set(), which is no undo history at all.
 */

const COMPONENTS = resolve(__dirname, '../../src/renderer/src/components')
const read = (file: string): string => readFileSync(join(COMPONENTS, file), 'utf8')

/** Each `<input …>` element whose type is range or color, as written (an element over several lines: a comment's `<input type=…>` is not one). */
function controls(source: string): string[] {
  const found: string[] = []
  for (const at of source.matchAll(/<input[ \t]*\r?\n/g)) {
    const end = source.indexOf('/>', at.index)
    const element = source.slice(at.index, end)
    if (/type="(range|color)"/.test(element)) found.push(element)
  }
  return found
}

describe('the controls that write on every move', () => {
  const files = readdirSync(COMPONENTS).filter((f) => f.endsWith('.tsx'))
  const all = files.flatMap((file) => controls(read(file)).map((element) => ({ file, element })))

  it('the census finds the sites the round covered (so a pass is not an empty list)', () => {
    const count = (file: string): number => all.filter((c) => c.file === file).length
    expect(count('Slider.tsx')).toBe(1)
    // The colour card's Middle and To are the last two; its Colour and From are one well.
    expect(count('Inspector.tsx')).toBe(8)
    expect(count('WordColours.tsx')).toBe(1)
    expect(count('Keyframes.tsx')).toBe(1)
    expect(count('OutputStrip.tsx')).toBe(3)
    expect(count('PaperPanel.tsx')).toBe(1)
    expect(count('ShadowPanel.tsx')).toBe(1)
    // Its Ink, Paper and Behind are one well.
    expect(count('PrintPanel.tsx')).toBe(1)
  })

  it('each range and colour well starts its step on a press and writes inside it', () => {
    const missing = all.filter(({ element }) => !element.includes('{...stepStarts}') || !/onChange=\{\(e\) =>[\s\S]*writeInStep\(e, /.test(element))
    expect(missing.map(({ file, element }) => `${file}: ${element.slice(0, 160)}`)).toEqual([])
  })

  it('each pointer drag of its own writes every move inside one run keyed at the press', () => {
    const drags: [file: string, write: RegExp][] = [
      ['VolumeEnvelope.tsx', /inOneStep\(drag, \(\) => (?:commit\(next\)|pullPart\(clip, stretch, up \/ usable\))\)/g],
      ['ColourCurve.tsx', /inOneStep\(drag, \(\) => write\(next\)\)/g],
      ['CurveEditor.tsx', /inOneStep\(drag, \(\) => onChange\(normaliseKeys\(next, durationFrames\)\)\)/g],
      ['TextOverlay.tsx', /inOneStep\(drag, \(\) => void setText\(clip\.id, next\)\)/g]
    ]
    for (const [file, write] of drags) {
      const source = read(file)
      const writes = [...source.matchAll(write)]
      // The text overlay has two drags (move and resize) and so has the volume line (a point, and the part between the marks); the others one.
      expect(new Set(writes.map((w) => w[0])).size, file).toBe(file === 'VolumeEnvelope.tsx' ? 2 : 1)
      expect(writes, file).toHaveLength(['TextOverlay.tsx', 'VolumeEnvelope.tsx'].includes(file) ? 2 : 1)
      // Each key is made fresh at its own press, never shared between gestures.
      expect([...source.matchAll(/const drag = \{\}/g)], file).toHaveLength(writes.length)
    }
  })

  it('the clippings panel leaves the clip’s length to the store: Pages and the length are one step, not two calls', () => {
    const source = read('PaperPanel.tsx')
    // The store’s setPaper retimes in the same step (tests/renderer/undoGroups.test.ts holds that); a second write here would be a second step.
    expect(source).not.toContain('setClipDuration')
    expect([...source.matchAll(/setPaper\(clip\.id, patch\)/g)]).toHaveLength(1)
  })

  it('the clippings panel’s three text boxes write under the visit’s key, made fresh when a box takes the focus', () => {
    const source = read('PaperPanel.tsx')
    // tests/renderer/paperPanelTyping.test.tsx holds what that does.
    for (const field of ['keyword', 'headline', 'masthead']) {
      const writes = [...source.matchAll(new RegExp(`setPaper\\(clip\\.id, \\{ ${field}\\b`, 'g'))]
      expect(writes, field).toHaveLength(1)
      expect(source.slice(0, writes[0].index).endsWith('inOneStep(visit.current, () => '), field).toBe(true)
    }
    expect([...source.matchAll(/onFocus=\{startVisit\}/g)]).toHaveLength(3)
    expect([...source.matchAll(/visit\.current = \{\}/g)]).toHaveLength(1)
  })

  it('the volume line’s drag ends on a pointercancel too', () => {
    const source = read('VolumeEnvelope.tsx')
    expect(source).toContain("window.addEventListener('pointercancel', up)")
    expect(source).toContain("window.removeEventListener('pointercancel', up)")
    // The pull of a part: a press that is taken away adds no point either (volumeEnvelope.test.tsx).
    expect(source).toContain("window.addEventListener('pointercancel', end)")
    expect(source).toContain("window.removeEventListener('pointercancel', end)")
  })
})
