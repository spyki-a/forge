import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { groupWords } from '@shared/captions/ass'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences, withWordText, type Transcript, type Word } from '@shared/transcript'
import { captionAt, previewCaptionSpec } from '../../src/renderer/src/captionPreview'
import { madeUpWords } from './captionLooksProjects'
import { cues, ROUTE_CANVAS as CANVAS, ROUTE_FPS as FPS, styleOf, threeRoutes } from './captionRoutes'

/*
 * A WORD CORRECTED INTO TWO (fine-tuning Round 5, item 6): the Transcript
 * panel keeps "going to" one stored Word (transcript.ts `withWordText`, and
 * tests/transcriptEdit.test.ts holds that, rightly), but the painter lights
 * whitespace TOKENS, so in the preview and the drawn export every word after
 * it lit one token early. The captions now take such a word as its tokens
 * (captions/ass.ts `groupWords`), each an even share of its time, on all three
 * routes; the stored transcript is not changed.
 *
 * Made-up words every 600 ms from 200 ms, each lasting to the next, so a word
 * split in two halves on a whole frame at 30 fps and every route's frame is
 * the same one.
 */

const asset: MediaAsset = { id: 'a', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 900, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }
const C: Clip = { id: 'c', assetId: 'a', trackId: 'v1', start: 0, duration: 600, inPoint: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR } }

const SLOW: Word[] = madeUpWords(30).map((w, i) => ({ ...w, startMs: 200 + i * 600, endMs: 800 + i * 600 }))

function transcriptOf(words: Word[]): Transcript {
  return { assetId: 'a', language: 'en', model: 'test', durationMs: 20000, words, segments: segmentIntoSentences(words) }
}

function project(t: Transcript, styleId = 'pop'): Project {
  const base = emptyProject('tokens')
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset],
    clips: [C],
    transcripts: { a: t },
    captions: { enabled: true, styleId, overrides: {} }
  }
}

/** Word 2 ('charlie', 1400-2000 ms, the last of Pop's first line) corrected into two words. */
const corrected = withWordText(transcriptOf(SLOW), 2, 'going to')

describe('a word corrected into two lights each word for half its time, on all three routes', () => {
  it('the stored transcript still holds one word (the Transcript panel’s)', () => {
    expect(corrected.words).toHaveLength(SLOW.length)
    expect(corrected.words[2]).toMatchObject({ index: 2, text: 'going to', startMs: 1400, endMs: 2000 })
  })

  // Looks whose lit word is scaled (Clean's is not: libass's lit word cannot be read back from its file there).
  for (const styleId of ['pop', 'kinetic', 'bold-center']) {
    it(`${styleId}: frame by frame the three agree, and the lit word follows the voice`, () => {
      const p = project(corrected, styleId)
      const { preview, drawn, burned } = threeRoutes(p, 330)
      for (let f = 0; f < 330; f++) {
        expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
        expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
      }
      // 'going' from 1400 ms (frame 42), 'to' from 1700 ms (frame 51), 'delta' from 2000 ms (frame 60).
      expect(preview[42]?.lit).toBe('going')
      expect(preview[50]?.lit).toBe('going')
      expect(preview[51]?.lit).toBe('to')
      expect(preview[59]?.lit).toBe('to')
      expect(preview[60]?.lit).toBe(SLOW[3].text.toLowerCase())
      // And what the painter lights is that word: it counts whitespace tokens of the line's content.
      for (const f of [42, 51, 60, 75]) {
        const caption = captionAt(p, C, f, styleOf(p))!
        const spec = previewCaptionSpec(styleOf(p), caption)
        expect(spec.content.split(/\s+/)[spec.highlight!.word].toLowerCase(), `frame ${f}`).toBe(preview[f]!.lit)
      }
    })
  }

  it('the burned-in file gives each token its own cue, at the even split', () => {
    const p = project(corrected)
    const list = cues(buildTimelineCaptions(p, styleOf(p), CANVAS))
    expect(list.filter((c) => c.lit === 'going').map((c) => [c.from, c.to])).toEqual([[42, 51]])
    expect(list.filter((c) => c.lit === 'to').map((c) => [c.from, c.to])).toEqual([[51, 60]])
  })

  it('a line starting on the second token has an id of its own: derived indices and layer ids are unique', () => {
    // Pop's first line is words 0, 1 and 'going'; the next starts on 'to'.
    const groups = groupWords(corrected.segments, corrected.words, 3)
    expect(groups[0].map((w) => w.text)).toEqual([SLOW[0].text, SLOW[1].text, 'going'])
    expect(groups[1][0]).toMatchObject({ text: 'to', index: 2.5, startMs: 1700, endMs: 2000 })
    const indices = groups.flat().map((w) => w.index)
    expect(new Set(indices).size).toBe(indices.length)
    const ids = buildCaptionLayers(project(corrected), CANVAS)!.layers.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('cap-c-2.5')
    // Three tokens share the time in thirds (whole ms).
    const three = groupWords(transcriptOf(SLOW).segments, withWordText(transcriptOf(SLOW), 2, 'one two three').words, 9)
    expect(three.flat().filter((w) => w.index >= 2 && w.index < 3).map((w) => [w.text, w.index, w.startMs, w.endMs])).toEqual([
      ['one', 2, 1400, 1600],
      ['two', 2 + 1 / 3, 1600, 1800],
      ['three', 2 + 2 / 3, 1800, 2000]
    ])
  })

  it('the last word of a sentence corrected into two keeps both in its line', () => {
    // Word 4 ('echo.') ends the first sentence: its second token's index (4.5) is past the segment's wordEnd (4).
    const t = withWordText(transcriptOf(SLOW), 4, 'echo again.')
    expect(t.segments[0]).toMatchObject({ wordStart: 0, wordEnd: 4 })
    const groups = groupWords(t.segments, t.words, 3)
    expect(groups.slice(0, 2).map((g) => g.map((w) => w.text))).toEqual([
      [SLOW[0].text, SLOW[1].text, SLOW[2].text],
      [SLOW[3].text, 'echo', 'again.']
    ])
  })

  it('a word with no space inside is the SAME object, and so is one whose only space leads or trails', () => {
    const padded = SLOW.map((w, i) => (i === 4 ? { ...w, text: ' echo.' } : i === 5 ? { ...w, text: 'Foxtrot ' } : w))
    const t = transcriptOf(padded)
    const groups = groupWords(t.segments, t.words, 3)
    const flat = groups.flat()
    expect(flat).toHaveLength(padded.length)
    for (const [i, w] of flat.entries()) expect(w, `word ${i}`).toBe(padded[i])
  })
})
