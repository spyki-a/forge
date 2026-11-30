import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions, captionedPart, captionEnds, captionSourceClip } from '@shared/captions/timeline'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import { captionThirds } from '@shared/reframe/freeSpace'
import { anchorTransition, DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences } from '@shared/transcript'
import { captionAt } from '../../src/renderer/src/captionPreview'
import { madeUpWords } from './captionLooksProjects'

/*
 * CAPTIONS NEVER DOUBLE IN A TRANSITION (the clip maker's lane 4, piece 2;
 * captions/timeline.ts `captionEnds`): in an overlap on the caption track the
 * incoming clip owns the captions — a clip's captions end where the next clip
 * on its track begins — on every route: libass (`buildTimelineCaptions`),
 * the canvas bake (`buildCaptionLayers`), the preview (`captionSourceClip` →
 * `captionAt`) and Smart placement's thirds (`captionThirds`). With no
 * overlap every route draws what it drew before: tests/renderer/
 * captionLooksPlain.test.ts holds that against the old code's own output.
 * The rendered frames are tests/integration/captionOverlap.int.test.ts.
 *
 * One made-up file: 43 words, 300 ms apart from 200 ms. Clip A shows its
 * first 4 s from frame 0; clip B its 7 s to 11 s from frame 120. The Clip it
 * dissolve, anchored at the join, lengthens A by 10 frames (to 4.33 s of the
 * file: words nobody picked) and moves nothing.
 */

const FPS = 30
const CUT = 120
const BLEND = 10

const asset: MediaAsset = { id: 'a', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 420, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }

function project(clips: Clip[], looks?: 'smart2'): Project {
  const base = emptyProject('overlap')
  const words = madeUpWords(43)
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset],
    clips,
    transcripts: { a: { assetId: 'a', language: 'en', model: 'test', durationMs: 14000, words, segments: segmentIntoSentences(words) } },
    captions: { enabled: true, styleId: 'pop', overrides: {}, ...(looks ? { looks } : {}) }
  }
}

const clip = (id: string, start: number, inPoint: number, duration: number): Clip => ({
  id, assetId: 'a', trackId: 'v1', start, duration, inPoint, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
})

const A = clip('A', 0, 0, CUT)
const B = clip('B', CUT, 210, 120)
/** The two clips butted, then with the dissolve anchored at the join. */
const butted = (looks?: 'smart2'): Project => project([A, B], looks)
const blended = (looks?: 'smart2'): Project => anchorTransition(butted(looks), 'B', 'dissolve', BLEND)
/** B alone, where it sits: what B's captions are with nothing before it. */
const onlyB = (looks?: 'smart2'): Project => project([B], looks)

const style = (p: Project) => resolveStyle(p.captions.styleId, p.captions.overrides as StyleOverrides)
const CANVAS = { width: 1080, height: 1920 }

/** A Dialogue line's start and end, in ms. */
function times(line: string): { start: number; end: number } {
  const [, start, end] = line.split(',')
  const ms = (t: string): number => {
    const [h, m, s] = t.split(':')
    return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000
  }
  return { start: Math.round(ms(start)), end: Math.round(ms(end)) }
}
const dialogue = (ass: string | null): string[] => (ass ?? '').split('\n').filter((l) => l.startsWith('Dialogue:'))

describe('the rule (captionEnds)', () => {
  it('a clip’s captions end where the next clip on its track begins, when that is sooner than its own end', () => {
    const p = blended()
    const [a, b] = [p.clips.find((c) => c.id === 'A')!, p.clips.find((c) => c.id === 'B')!]
    expect(a.duration).toBe(CUT + BLEND)
    expect(captionEnds([a, b])).toEqual([CUT, CUT + 120])
    expect(captionedPart(a, CUT)).toEqual({ ...a, duration: CUT })
  })

  it('with no overlap every end is the clip’s own and the clip is passed on AS IT IS: butted, apart, alone', () => {
    expect(captionEnds([A, B])).toEqual([CUT, CUT + 120])
    const apart = clip('C', 400, 0, 50)
    expect(captionEnds([A, B, apart])).toEqual([CUT, CUT + 120, 450])
    expect(captionEnds([])).toEqual([])
    for (const c of [A, B, apart]) expect(captionedPart(c, c.start + c.duration)).toBe(c)
  })
})

describe('in the overlap only the incoming clip’s line is cued, on every route', () => {
  it('libass: every line of the outgoing clip ends by the cut, and the incoming clip’s lines are exactly its own', () => {
    for (const looks of [undefined, 'smart2'] as const) {
      const p = blended(looks)
      const cutMs = (CUT / FPS) * 1000
      const lines = dialogue(buildTimelineCaptions(p, style(p), CANVAS))
      // B's lines are B's alone: the same events, the same looks (lane 3's line numbers did not move). (A word of B's
      // straddling its in point is cued from that word's start, a little before B: that was so before, butted or alone.)
      const ofB = dialogue(buildTimelineCaptions(onlyB(looks), style(p), CANVAS))
      expect(lines.slice(lines.length - ofB.length)).toEqual(ofB)
      const outgoing = lines.slice(0, lines.length - ofB.length)
      expect(outgoing.length).toBeGreaterThan(0)
      for (const l of outgoing) expect(times(l).end, l).toBeLessThanOrEqual(cutMs)
      // And the outgoing clip's are what it gave butted, each cut at the join: none of the words nobody picked.
      const butt = dialogue(buildTimelineCaptions(butted(looks), style(p), CANVAS))
      const before = butt.slice(0, butt.length - ofB.length)
      expect(outgoing.map((l) => times(l).start)).toEqual(before.map((l) => times(l).start))
    }
  })

  it('the canvas bake: the outgoing clip’s layers end by the cut, none starts in the overlap, and the incoming clip’s are its own', () => {
    for (const looks of [undefined, 'smart2'] as const) {
      const spec = buildCaptionLayers(blended(looks), CANVAS)!
      const ofA = spec.layers.filter((l) => l.id.startsWith('cap-A-'))
      const ofB = spec.layers.filter((l) => l.id.startsWith('cap-B-'))
      expect(ofA.length).toBeGreaterThan(0)
      for (const l of ofA) {
        expect(l.startFrame).toBeLessThan(CUT)
        expect(l.endFrame).toBeLessThanOrEqual(CUT)
      }
      expect(ofB).toEqual(buildCaptionLayers(onlyB(looks), CANVAS)!.layers)
    }
  })

  it('the preview: over the overlap the line is the incoming clip’s, as it is with nothing before it', () => {
    for (const looks of [undefined, 'smart2'] as const) {
      const p = blended(looks)
      expect(captionSourceClip(p, CUT - 1)?.id).toBe('A')
      for (let frame = CUT; frame < CUT + BLEND; frame++) {
        const source = captionSourceClip(p, frame)
        expect(source?.id, `frame ${frame}`).toBe('B')
        expect(captionAt(p, source!, frame, style(p))).toEqual(captionAt(onlyB(looks), B, frame, style(p)))
      }
    }
  })

  it('Smart placement’s thirds: the outgoing clip’s span ends at the cut, so a line starting in the overlap takes the incoming clip’s shot', () => {
    const thirds = captionThirds(blended(), style(blended()), CANVAS)
    expect(thirds.map((t) => [t.startFrame, t.endFrame])).toEqual([
      [0, CUT],
      [CUT, CUT + 120]
    ])
  })
})
