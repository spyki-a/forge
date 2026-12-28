import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { buildAss } from '@shared/captions/ass'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { madeUpWords } from './captionLooksProjects'
import { cues, ROUTE_CANVAS as CANVAS, ROUTE_FPS as FPS, styleOf, threeRoutes } from './captionRoutes'

/*
 * A LINE A TRIM CUTS (fine-tuning Round 5, item 11): the drawn export showed
 * only the words the clip plays, while the preview and the burned-in file
 * showed the whole line, words trimmed away included; and the burned-in file
 * cued a word the in-point cuts through from before the clip (inside the clip
 * before it), and held a line the out-point cuts past the clip's end. One rule
 * now: a line shows the words the clip plays, lit among those, and no cue of a
 * clip starts before it or runs past it.
 *
 * Made-up words every 300 ms from 200 ms, each lasting to the next (so every
 * word's start and end is a whole frame at 30 fps, and the drawn route's
 * rounding and the preview's are the same frame: the comparison is then exact
 * on every frame). Pop: three words a line.
 *
 * Clip A from frame 30 plays source 2200 to 4000 ms: its in-point cuts word 6
 * (2000-2300), so the line of words 5, 6, 7 loses word 5; its out-point cuts
 * word 12 (3800-4100), so the line of words 11, 12, 13 loses word 13. Clip B,
 * butted at frame 84, opens inside word 16 (5000-5300).
 */

const asset: MediaAsset = { id: 'a', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 420, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }

const clip = (id: string, start: number, inPoint: number, duration: number): Clip => ({
  id, assetId: 'a', trackId: 'v1', start, duration, inPoint, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
})

const WORDS: Word[] = madeUpWords(43).map((w) => ({ ...w, endMs: w.startMs + 300 }))

function project(clips: Clip[], words: Word[] = WORDS): Project {
  const base = emptyProject('cut')
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset],
    clips,
    transcripts: { a: { assetId: 'a', language: 'en', model: 'test', durationMs: 14000, words, segments: segmentIntoSentences(words) } },
    captions: { enabled: true, styleId: 'pop', overrides: {} }
  }
}

const A = clip('A', 30, 66, 54)
const B = clip('B', 84, 153, 60)
const text = (i: number): string => WORDS[i].text.toLowerCase()

describe('a line a trim cuts shows the same words, lit the same, on all three routes', () => {
  it('the lines of the fixture are what the note says', () => {
    expect(A.start + A.duration).toBe(B.start)
    // Sentences end on 'echo.' (4), 'kilo.' (10), 'oscar.' (14), 'victor.' (21): Pop's lines of three within them.
    expect(segmentIntoSentences(WORDS).map((s) => [s.wordStart, s.wordEnd]).slice(0, 4)).toEqual([[0, 4], [5, 10], [11, 14], [15, 21]])
  })

  it('frame by frame: the preview, the drawn export and the burned-in file agree, the cut words gone', () => {
    const p = project([A, B])
    const end = B.start + B.duration + 15
    const { preview, drawn, burned } = threeRoutes(p, end)
    for (let f = 0; f < end; f++) {
      expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
      expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
    }
    // A's first frame: the cut line, without the word its in-point trims away, the word it cuts through lit.
    expect(preview[A.start]).toEqual({ words: `${text(6)} ${text(7)}`, lit: text(6) })
    // A's last frame: the line its out-point cuts, without the word after the cut.
    expect(preview[A.start + A.duration - 1]).toEqual({ words: `${text(11)} ${text(12)}`, lit: text(12) })
    // B's first frame: the word its in-point cuts through, lit at once, the line without the words before it.
    expect(preview[B.start]?.lit).toBe(text(16))
    expect(preview[B.start]?.words.split(' ')).not.toContain(text(15))
  })

  it('an out-point in the pause after a line’s word: the line ends with that word on all three, not at the cut', () => {
    // Words of 200 ms with 100 ms pauses (every edge still a whole frame). A plays source 2200 to 4066.7 ms: word 12
    // ends at 4000, word 13 (4100) is cut away, so its line shows words 11 and 12 and goes when word 12 ends.
    const short = madeUpWords(43).map((w) => ({ ...w, endMs: w.startMs + 200 }))
    const cutInPause = clip('A', 30, 66, 56)
    const p = project([cutInPause], short)
    const { preview, drawn, burned } = threeRoutes(p, 100)
    for (let f = 0; f < 100; f++) {
      expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
      expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
    }
    // Word 12 ends on frame 30 + (4000 - 2200) / 1000 * 30 = 84; the clip runs to 86.
    expect(preview[83]).toEqual({ words: `${text(11)} ${text(12)}`, lit: text(12) })
    expect(preview[84]).toBeNull()
    expect(preview[85]).toBeNull()
  })

  it('under a transition (the next clip overlaps this one) the preview shows only the words before the overlap, as both exports do', () => {
    // A runs to frame 84, but A2 starts over it at frame 70: from there the captions are A2's (captions/timeline.ts
    // `captionEnds`), so A's line that the overlap cuts (words 11, 12, 13: 3800 ms on) keeps only what plays before it.
    const A2 = clip('A2', 70, 300, 45)
    const p = project([A, A2])
    const { preview, drawn, burned } = threeRoutes(p, 120)
    for (let f = 0; f < 120; f++) {
      expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
      expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
    }
    // Frame 69 is source 2200 + 39 / 30 s = 3500 ms: word 11 (3500-3800) lit, alone, the words after the overlap gone.
    expect(preview[69]).toEqual({ words: text(11), lit: text(11) })
  })

  it('Preview.tsx asks the preview’s line and its third held to where the clip’s captions end', () => {
    const src = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Preview.tsx'), 'utf8')
    expect([...src.matchAll(/const captioned = captionedAt\(told\.project, playhead\)/g)].length).toBe(1)
    expect([...src.matchAll(/const \{ clip: source, end \} = captioned\n/g)].length).toBe(1)
    expect([...src.matchAll(/captionAt\(told\.project, source, playhead, style, end\)/g)].length).toBe(1)
    expect([...src.matchAll(/lineThird\(captionPlacement, source, fps, caption\.words, route, end\)/g)].length).toBe(1)
    // And no other captionAt or lineThird call there.
    expect([...src.matchAll(/captionAt\(/g)].length).toBe(1)
    expect([...src.matchAll(/lineThird\(/g)].length).toBe(1)
  })

  it('no cue of a clip starts before it or runs past it', () => {
    const p = project([A, B])
    const list = cues(buildTimelineCaptions(p, styleOf(p), CANVAS))
    expect(list.length).toBeGreaterThan(5)
    for (const c of list) {
      const own = c.from < B.start ? A : B
      expect(c.from, c.words).toBeGreaterThanOrEqual(own.start)
      expect(c.to, c.words).toBeLessThanOrEqual(own.start + own.duration)
    }
    // A's last cue ends at the cut exactly; B's first starts on it.
    expect(Math.max(...list.filter((c) => c.from < B.start).map((c) => c.to))).toBe(B.start)
    expect(Math.min(...list.filter((c) => c.from >= B.start).map((c) => c.from))).toBe(B.start)
  })

  it('buildAss itself, with a range: only the words inside it, every cue inside it', () => {
    const style = styleOf(project([A]))
    // Source 2200-4000 ms shown from 1000 ms: the clip A of the project, as buildTimelineCaptions hands it.
    const file = buildAss(segmentIntoSentences(WORDS), WORDS, { width: 1080, height: 1920, style, offsetMs: 1200, rangeMs: { startMs: 2200, endMs: 4000 } })
    const list = cues(file)
    for (const c of list) {
      expect(c.from).toBeGreaterThanOrEqual(30)
      expect(c.to).toBeLessThanOrEqual(84)
      expect(c.words.split(' '), c.words).not.toContain(text(5))
      expect(c.words.split(' '), c.words).not.toContain(text(13))
    }
    // Without a range nothing is cut: the whole transcript, as the file always was.
    const whole = cues(buildAss(segmentIntoSentences(WORDS), WORDS, { width: 1080, height: 1920, style }))
    expect(whole.length).toBe(WORDS.length)
    expect(whole.some((c) => c.words.split(' ').includes(text(5)))).toBe(true)
  })
})
