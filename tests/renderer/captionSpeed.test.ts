import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import {
  captionFrameAt,
  captionLineFrame,
  captionPlayedWindowMs,
  captionWindowMs,
  firstShownWord,
  libassLineFrame,
  lineThird,
  routeLineFrame
} from '@shared/captions/placement'
import { buildCaptionLayers, captionWords } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, freezeFrame, sourceFrameFor, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences } from '@shared/transcript'
import { captionAt } from '../../src/renderer/src/captionPreview'
import { madeUpWords } from './captionLooksProjects'
import { cues, previewAt, ROUTE_CANVAS as CANVAS, ROUTE_FPS as FPS, styleOf, threeRoutes, type Shown } from './captionRoutes'

/*
 * CAPTIONS ON A CLIP AT ANOTHER SPEED (fine-tuning Round 5, item 2): the
 * preview lit a word from the frame whose SOURCE time had reached it (speed,
 * ramp and hold aware), while both exports read the clip's timeline length as
 * source at 1x, so at 2x every word burned in late and half the words never
 * showed, and at 0.5x words the clip never plays were burned in. ONE mapping
 * now, the preview's (captions/placement.ts `captionFrameAt`,
 * `captionPlayedWindowMs`), on all three routes for a retimed clip; a clip at
 * normal speed keeps its numbers (tests/renderer/captionLooksPlain.test.ts).
 * A hold is a still frame with no speech: no line on any route.
 *
 * One made-up file: 43 words, 300 ms apart from 200 ms, 280 ms long, at 30 fps.
 */

const asset: MediaAsset = { id: 'a', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 420, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }

const clip = (id: string, start: number, inPoint: number, duration: number, extra: Partial<Clip> = {}): Clip => ({
  id, assetId: 'a', trackId: 'v1', start, duration, inPoint, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, ...extra
})

function project(clips: Clip[], styleId = 'pop'): Project {
  const base = emptyProject('speed')
  const words = madeUpWords(43)
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset],
    clips,
    transcripts: { a: { assetId: 'a', language: 'en', model: 'test', durationMs: 14000, words, segments: segmentIntoSentences(words) } },
    captions: { enabled: true, styleId, overrides: {} }
  }
}

/** The first frame each word is lit on, by its text. */
function firstLit(shown: Shown[]): Map<string, number> {
  const out = new Map<string, number>()
  shown.forEach((s, f) => {
    if (s && s.lit && !out.has(s.lit)) out.set(s.lit, f)
  })
  return out
}

const SPED = clip('s2', 0, 0, 90, { speed: 2 })
const SLOWED = clip('s05', 0, 0, 120, { speed: 0.5 })
const RAMPED = clip('r', 0, 0, 120, { ramp: { from: 1, to: 0.25 } })
const AFTER_GAP = clip('g', 45, 30, 60, { speed: 2 })

describe('captionPlayedWindowMs and captionFrameAt (pure)', () => {
  const plain = clip('p', 45, 30, 60)

  it('at normal speed the window is captionWindowMs’s own numbers, and a word lights on the first frame that has reached it', () => {
    expect(captionPlayedWindowMs(plain, FPS)).toEqual(captionWindowMs(plain, FPS))
    expect(captionPlayedWindowMs(plain, FPS)).toEqual({ startMs: 1000, endMs: 3000 })
    // Source 1500 ms is source frame 45, shown on timeline frame 45 + (45 - 30) = 60.
    expect(captionFrameAt(plain, 1500, FPS)).toBe(60)
    // 1510 ms has not been reached by frame 60 (1500 ms): the next frame.
    expect(captionFrameAt(plain, 1510, FPS)).toBe(61)
  })

  it('2x plays twice the footage, and a word lights at half its distance from the in-point', () => {
    expect(captionPlayedWindowMs(SPED, FPS)).toEqual({ startMs: 0, endMs: 6000 })
    expect(captionFrameAt(SPED, 1000, FPS)).toBe(15)
    expect(captionFrameAt(AFTER_GAP, 2000, FPS)).toBe(45 + 15)
  })

  it('0.5x plays half of it, and a word lights at twice its distance (the preview’s rounding: source frame 30 is first shown on frame 59)', () => {
    expect(captionPlayedWindowMs(SLOWED, FPS)).toEqual({ startMs: 0, endMs: 2000 })
    expect(captionFrameAt(SLOWED, 1000, FPS)).toBe(59)
    expect(sourceFrameFor(SLOWED, 59)).toBe(30)
    expect(sourceFrameFor(SLOWED, 58)).toBe(29)
  })

  it('a ramp maps through its curve: the frame is the first whose source has reached the word', () => {
    const window = captionPlayedWindowMs(RAMPED, FPS)
    expect(window.startMs).toBe(0)
    expect(window.endMs).toBe((sourceFrameFor(RAMPED, 120) * 1000) / FPS)
    for (const ms of [0, 400, 1000, 1700, 2100]) {
      const f = captionFrameAt(RAMPED, ms, FPS)!
      expect((sourceFrameFor(RAMPED, f) * 1000) / FPS, `${ms} ms`).toBeGreaterThanOrEqual(ms)
      if (f > RAMPED.start) expect((sourceFrameFor(RAMPED, f - 1) * 1000) / FPS, `${ms} ms`).toBeLessThan(ms)
    }
    // Slowing down: the same 300 ms of source takes more frames later in the clip.
    expect(captionFrameAt(RAMPED, 1800, FPS)! - captionFrameAt(RAMPED, 1500, FPS)!).toBeGreaterThan(captionFrameAt(RAMPED, 300, FPS)! - captionFrameAt(RAMPED, 0, FPS)!)
  })

  it('a hold has no frame for any word and an empty window', () => {
    const held = clip('h', 30, 60, 45, { hold: true })
    expect(captionFrameAt(held, 2000, FPS)).toBeNull()
    const w = captionPlayedWindowMs(held, FPS)
    expect(w.endMs).toBe(w.startMs)
  })

  it('a word before the in-point lights on the clip’s first frame, one past the footage at the clip’s end', () => {
    for (const c of [plain, SPED, SLOWED, RAMPED, AFTER_GAP]) {
      expect(captionFrameAt(c, 0, FPS), c.id).toBe(c.start)
      expect(captionFrameAt(c, 60_000, FPS), c.id).toBe(c.start + c.duration)
    }
  })
})

describe('a retimed clip lights each word on the same frame in the preview, the drawn export and the burned-in one', () => {
  for (const [name, c] of [
    ['2x', SPED],
    ['0.5x', SLOWED],
    ['a ramp 1x to 0.25x', RAMPED],
    ['2x after a gap, trimmed 1 s in', AFTER_GAP]
  ] as const) {
    it(name, () => {
      const p = project([c])
      const end = c.start + c.duration + 30
      const { preview, drawn, burned } = threeRoutes(p, end)
      const lit = firstLit(preview)
      // The words the clip plays, every one, and none it does not.
      const window = captionPlayedWindowMs(c, FPS)
      const played = p.transcripts.a.words.filter((w) => w.startMs >= window.startMs && w.startMs < window.endMs)
      expect(played.length).toBeGreaterThan(3)
      for (const w of played) {
        const word = w.text.toLowerCase()
        // The preview's own frame for it: the first frame whose source has reached the word.
        expect(lit.get(word), word).toBe(captionFrameAt(c, w.startMs, FPS))
      }
      expect(firstLit(drawn)).toEqual(lit)
      expect(firstLit(burned)).toEqual(lit)
      // And frame by frame: the same words on screen and the same one lit, nothing before the clip or after it.
      for (let f = 0; f < end; f++) {
        expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
        expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
        if (f < c.start || f >= c.start + c.duration) expect(preview[f], `frame ${f}`).toBeNull()
      }
    })
  }

  it('the line’s animation counts timeline frames since it appeared, as the drawn export’s layer does', () => {
    for (const c of [SPED, SLOWED, RAMPED, AFTER_GAP]) {
      const p = project([c], 'kinetic')
      const layers = buildCaptionLayers(p, CANVAS)!.layers as CaptionLayer[]
      let seen = 0
      for (let f = c.start; f < c.start + c.duration; f++) {
        const caption = captionAt(p, c, f, styleOf(p))
        const layer = [...layers].reverse().find((l) => f >= l.startFrame && f < l.endFrame)
        expect(Boolean(caption), `${c.id} frame ${f}`).toBe(Boolean(layer))
        if (!caption || !layer) continue
        seen++
        // captions/bake.ts planCaptionBake draws a layer's frame `frame - startFrame` into its animation.
        expect(caption.sinceStart, `${c.id} frame ${f}`).toBe(f - layer.startFrame)
      }
      expect(seen).toBeGreaterThan(20)
    }
  })

  it('Smart placement asks the frame the line appears on, on both routes', () => {
    for (const c of [SPED, SLOWED, RAMPED, AFTER_GAP]) {
      const p = project([c])
      const layers = buildCaptionLayers(p, CANVAS)!.layers as CaptionLayer[]
      const list = cues(buildTimelineCaptions(p, styleOf(p), CANVAS))
      for (const layer of layers) {
        const ms = p.transcripts.a.words.find((w) => w.text.toLowerCase() === layer.spec.content.toLowerCase().split(/\s+/)[0])!.startMs
        expect(captionLineFrame(c, FPS, ms), `${c.id} ${layer.id}`).toBe(layer.startFrame)
        expect(routeLineFrame('canvas', c, FPS, ms)).toBe(layer.startFrame)
        // libass first draws the line's first cue on the same frame.
        const first = list.find((q) => q.words === layer.spec.content.toLowerCase())!
        expect(libassLineFrame(c, FPS, ms), `${c.id} ${layer.id}`).toBe(first.from)
        expect(routeLineFrame('libass', c, FPS, ms)).toBe(first.from)
      }
      // And lineThird asks the lookup at that frame.
      const asked: number[] = []
      const window = captionPlayedWindowMs(c, FPS)
      const group = p.transcripts.a.words.filter((w) => w.startMs >= window.startMs && w.startMs < window.endMs).slice(1, 4)
      expect(group.length).toBe(3)
      lineThird((f) => (asked.push(f), 'top'), c, FPS, group, 'libass')
      expect(asked).toEqual([libassLineFrame(c, FPS, group[0].startMs)])
    }
    // A line only the played source holds (2x plays 3 s to 6 s of the file in its second half), and one only the
    // timeline length would hold (0.5x plays 2 s of it, never 2.5 s to 3.5 s): asked, and not asked.
    const later = project([SPED]).transcripts.a.words.filter((w) => w.startMs >= 3000 && w.startMs < 4000)
    const asked: number[] = []
    expect(lineThird((f) => (asked.push(f), 'top'), SPED, FPS, later, 'canvas')).toBe('top')
    expect(asked).toEqual([captionFrameAt(SPED, later[0].startMs, FPS)])
    const unplayed = project([SLOWED]).transcripts.a.words.filter((w) => w.startMs >= 2500 && w.startMs < 3500)
    expect(lineThird(() => 'top', SLOWED, FPS, unplayed, 'canvas')).toBeNull()
  })
})

describe('a ramped clip the next clip overlaps (a transition) maps through its WHOLE ramp on every route', () => {
  // A ramp's curve is laid over the clip's whole length (render/speed.ts sourceFrameAt) and the footage plays all of
  // it under the transition; the captions stop where the next clip takes them over (captions/timeline.ts captionEnds).
  // Mapped through a copy cut to the overlap, both exports lit words on other frames than the preview.
  const UNDER = clip('ru', 0, 0, 150, { ramp: { from: 1, to: 0.25 } })
  const NEXT = clip('n', 90, 300, 60)

  it('frame by frame the three agree, and each word lights on the whole ramp’s frame for it', () => {
    const p = project([UNDER, NEXT])
    const { preview, drawn, burned } = threeRoutes(p, 160)
    // The ramped clip's frames (the next one is at normal speed, where the drawn route's rounding is its own: D2).
    for (let f = 0; f < NEXT.start; f++) {
      expect(drawn[f], `drawn, frame ${f}`).toEqual(preview[f])
      expect(burned[f], `burned in, frame ${f}`).toEqual(preview[f])
    }
    const lit = firstLit(preview.slice(0, NEXT.start))
    const window = captionPlayedWindowMs(UNDER, FPS, NEXT.start)
    const played = p.transcripts.a.words.filter((w) => w.startMs >= window.startMs && w.startMs < window.endMs)
    expect(played.length).toBeGreaterThan(5)
    for (const w of played) expect(lit.get(w.text.toLowerCase()), w.text).toBe(captionFrameAt(UNDER, w.startMs, FPS, NEXT.start))
    // And that is not the frame a ramp only 90 frames long would give (the old mapping): the case tests something.
    const cut = { ...UNDER, duration: NEXT.start }
    expect(played.some((w) => captionFrameAt(cut, w.startMs, FPS) !== captionFrameAt(UNDER, w.startMs, FPS, NEXT.start))).toBe(true)
  })

  it('captionWords takes the words the whole ramp plays up to the overlap', () => {
    const p = project([UNDER, NEXT])
    const words = p.transcripts.a.words
    const within = (w: { startMs: number; endMs: number }, win: { startMs: number; endMs: number }): boolean => w.endMs > win.startMs && w.startMs < win.endMs
    const under = captionPlayedWindowMs(UNDER, FPS, NEXT.start)
    const expected = [...words.filter((w) => within(w, under)), ...words.filter((w) => within(w, captionPlayedWindowMs(NEXT, FPS)))]
    expect(captionWords(p)).toBe(expected.map((w) => w.text).join(' '))
    // A ramp only 90 frames long plays another stretch of source: the case tells the two apart.
    expect(captionPlayedWindowMs({ ...UNDER, duration: NEXT.start }, FPS)).not.toEqual(under)
  })

  it('Smart placement asks the same frames, through the whole ramp, held to the overlap', () => {
    const p = project([UNDER, NEXT])
    const layers = (buildCaptionLayers(p, CANVAS)!.layers as CaptionLayer[]).filter((l) => l.startFrame < NEXT.start)
    expect(layers.length).toBeGreaterThan(2)
    for (const layer of layers) {
      const ms = p.transcripts.a.words.find((w) => w.text.toLowerCase() === layer.spec.content.toLowerCase().split(/\s+/)[0])!.startMs
      expect(captionLineFrame(UNDER, FPS, ms, NEXT.start), layer.id).toBe(layer.startFrame)
      expect(libassLineFrame(UNDER, FPS, ms, NEXT.start), layer.id).toBe(layer.startFrame)
    }
  })
})

describe('captionWindowMs keeps its meaning (no speed) for the Director and the graphics grounding', () => {
  it('on a 2x, a 0.5x and a ramped clip it is the in-point plus the timeline length, not the played source', () => {
    for (const c of [SPED, SLOWED, RAMPED, AFTER_GAP]) {
      const inMs = (c.inPoint * 1000) / FPS
      expect(captionWindowMs(c, FPS), c.id).toEqual({ startMs: inMs, endMs: inMs + (c.duration * 1000) / FPS })
      expect(captionWindowMs(c, FPS), c.id).not.toEqual(captionPlayedWindowMs(c, FPS))
    }
  })

  it('firstShownWord on a 0.5x clip picks from that window, not from the played one', () => {
    // SLOWED plays 0-2000 ms of source; its no-speed window is 0-4000 ms. A group of words from 2.5 s on is shown
    // by no route, but graphics/apply.ts's grounding still reads it by the timeline length.
    const group = project([]).transcripts.a.words.filter((w) => w.startMs >= 2500 && w.startMs < 3500)
    expect(firstShownWord(group, SLOWED, FPS)).toBe(group[0])
  })
})

describe('the words the route is chosen by (captionWords) are the words the clip plays', () => {
  it('2x: the second half of the footage it plays is in; 0.5x: what it never plays is out', () => {
    const words = project([]).transcripts.a.words
    const inWindow = (c: Clip): string =>
      words
        .filter((w) => w.endMs > captionPlayedWindowMs(c, FPS).startMs && w.startMs < captionPlayedWindowMs(c, FPS).endMs)
        .map((w) => w.text)
        .join(' ')
    for (const c of [SPED, SLOWED, RAMPED, AFTER_GAP]) expect(captionWords(project([c])), c.id).toBe(inWindow(c))
    expect(captionWords(project([SPED]))).toContain(words.find((w) => w.startMs > 4000)!.text)
    expect(captionWords(project([SLOWED]))).not.toContain(words.find((w) => w.startMs > 2500)!.text)
  })
})

describe('a hold (a freeze) shows no captions on any route', () => {
  it('a held clip alone: no line in the preview, no layer, no Dialogue', () => {
    const p = project([clip('h', 0, 90, 60, { hold: true })])
    for (let f = 0; f < 60; f++) expect(previewAt(p, f), `frame ${f}`).toBeNull()
    expect(buildCaptionLayers(p, CANVAS)).toBeNull()
    expect(buildTimelineCaptions(p, styleOf(p), CANVAS)).toBeNull()
    // Its in-point (3000 ms) falls inside a word: still nothing, nor among the words the route is chosen by.
    expect(lineThird(() => 'top', p.clips[0], FPS, p.transcripts.a.words.slice(9, 12), 'canvas')).toBeNull()
    expect(captionWords(p)).toBe('')
  })

  it('a freeze in a talking clip: the shot before and after it captioned, the held frames bare, on all three', () => {
    const frozen = freezeFrame(project([clip('t', 0, 0, 180)]), 't', 60, 45)!
    expect(frozen.clips.map((c) => [c.start, c.duration, c.hold === true])).toEqual([
      [0, 60, false],
      [60, 45, true],
      // The shot resumes on the NEXT frame, so it is one frame shorter.
      [105, 119, false]
    ])
    const { preview, drawn, burned } = threeRoutes(frozen, 224)
    for (let f = 60; f < 105; f++) {
      expect(preview[f], `preview, frame ${f}`).toBeNull()
      expect(drawn[f], `drawn, frame ${f}`).toBeNull()
      expect(burned[f], `burned in, frame ${f}`).toBeNull()
    }
    // Words are said either side of it.
    expect(preview.slice(0, 60).some((s) => s !== null)).toBe(true)
    expect(preview.slice(105).some((s) => s !== null)).toBe(true)
  })
})
