import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { FontMeasure } from '@shared/captions/cards'
import { advanceReader } from '@shared/captions/fontMetrics'
import { buildTimelineCaptions, captionsTold } from '@shared/captions/timeline'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { clipEnd, type Project } from '@shared/timeline'
import { captionMeasure, faceRead } from '../../src/renderer/src/captionMeasure'
import { builtTalk, cutAt, filmed, SAID, takeOut } from '../fixtures/posters/talk'
import { burnedAt, cues, drawnAt, previewAt, styleOf } from './captionRoutes'

/*
 * A card of a talk is the same one on the three caption routes (R93): in the
 * window, in the drawn export and in the burned-in one, on every frame, with
 * the same word lit. A talk nobody gave.
 */
const MORE = `${SAID} So we carried fourteen heavy lenses over the mountain twice. Nobody remembered to bring any water. The bride laughed and we laughed too, and by the evening every single photograph was sharp.`
const bytes = readFileSync(join(resolve(__dirname, '../../assets/fonts'), 'Anton-Regular.ttf'))
/** As main reads it from the file. */
const read = advanceReader(new Uint8Array(bytes))
const measure: FontMeasure = (family) => (family === 'Anton' ? read : undefined)

const SHAPES = { tall: { width: 1080, height: 1920 }, square: { width: 1080, height: 1080 }, wide: { width: 1920, height: 1080 } }
const pop = (p: Project, shape: keyof typeof SHAPES): Project => ({ ...p, settings: { ...p.settings, ...SHAPES[shape] }, captions: { ...p.captions, enabled: true, styleId: 'pop', overrides: {} } })
const whole = builtTalk(filmed('', MORE))

describe('the same card with the same word lit on every frame', () => {
  it.each(['tall', 'square', 'wide'] as const)('%s, cut, with a piece taken out, and played faster', (shape) => {
    for (const talk of [whole, cutAt(whole, [140, 141, 600]), takeOut(whole, 60, 75), builtTalk(filmed('', MORE, { speed: 1.5 })), builtTalk(filmed('', MORE, { speed: 0.7 }))]) {
      const p = pop(talk, shape)
      const told = captionsTold(p, styleOf(p), measure)
      const layers = (buildCaptionLayers(p, { ...SHAPES[shape], fontMeasure: measure })?.layers ?? []) as CaptionLayer[]
      const list = cues(buildTimelineCaptions(p, styleOf(p), SHAPES[shape], null, undefined, measure)!.replaceAll('{\\q2}', ''))
      let seen = 0
      const lit = new Set<string>()
      for (let f = 0; f < Math.max(...p.clips.map(clipEnd)); f++) {
        const shown = previewAt(told.project, f)
        if (shown) seen++
        if (shown) lit.add(shown.lit)
        expect(drawnAt(layers, f), `drawn, frame ${f}`).toEqual(shown)
        expect(burnedAt(list, f), `burned in, frame ${f}`).toEqual(shown)
      }
      expect(seen).toBeGreaterThan(250)
      expect(lit.size).toBeGreaterThan(20)
    }
  })

  it('the window measures by the bytes of the face it has loaded, and divides anew when one comes', () => {
    const p = pop(whole, 'tall')
    const before = captionMeasure()
    expect(captionMeasure()).toBe(before)
    expect(before('Anton', false)?.('THAT CHANGES')).toBeNull()
    faceRead('Anton', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    const after = captionMeasure()
    expect(after).not.toBe(before)
    expect(after('Anton', false)?.('THAT CHANGES')).toBe(read('THAT CHANGES'))
    const words = (by: FontMeasure): string[] => Object.values(captionsTold(p, styleOf(p), by).project.transcripts)[0].segments.map((s) => s.text)
    expect(words(after)).toEqual(words(measure))
  })
})
