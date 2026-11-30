import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions, captionedPart, captionEnds, captionSourceClip } from '@shared/captions/timeline'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { buildCaptionLayers, captionWords } from '@shared/graphics/fromTimeline'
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
 * The rendered frames are tests/integration/clipTransitions.int.test.ts.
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

  it('only the CAPTION track counts: a picture on the track above, starting mid-talk, changes no route', () => {
    // The commonest overlap in an edit is not a transition: a sticker, title or photo on V2 over the talk on V1.
    // A rule that looked at every track would end the talk's line where that picture begins.
    const photo: MediaAsset = { id: 'p', path: '/media/p.jpg', name: 'p.jpg', kind: 'image', durationFrames: 300, width: 1080, height: 1920, fps: null, hasVideo: true, hasAudio: false, size: 1 }
    const upper: Clip = { ...clip('U', 60, 0, 120), assetId: 'p', trackId: 'v2' }
    const withUpper = (p: Project): Project => ({ ...p, assets: [...p.assets, photo], clips: [...p.clips, upper] })
    for (const looks of [undefined, 'smart2'] as const) {
      for (const base of [butted(looks), blended(looks)]) {
        const over = withUpper(base)
        expect(buildTimelineCaptions(over, style(over), CANVAS)).toBe(buildTimelineCaptions(base, style(base), CANVAS))
        expect(buildCaptionLayers(over, CANVAS)).toEqual(buildCaptionLayers(base, CANVAS))
        expect(captionThirds(over, style(over), CANVAS)).toEqual(captionThirds(base, style(base), CANVAS))
        for (let frame = 0; frame < CUT + 120; frame++) {
          const source = captionSourceClip(over, frame)
          expect(source?.id, `frame ${frame}`).toBe(captionSourceClip(base, frame)?.id)
          if (source) expect(captionAt(over, source, frame, style(over))).toEqual(captionAt(base, source, frame, style(base)))
        }
      }
    }
  })

  it('three clips of two files, two overlaps: the short middle clip is cut at its end and nothing else moves', () => {
    // A (file a) → B (file b, 60 frames) → C (file a), a dissolve anchored at each join.
    const fileB: MediaAsset = { ...asset, id: 'b', path: '/media/b.mp4', name: 'b.mp4' }
    const A3 = clip('A', 0, 0, CUT)
    const B3: Clip = { ...clip('B', CUT, 30, 60), assetId: 'b' }
    const C3 = clip('C', CUT + 60, 300, 90)
    const base = project([A3, B3, C3])
    const two: Project = { ...base, assets: [asset, fileB], transcripts: { ...base.transcripts, b: { ...base.transcripts.a, assetId: 'b' } } }
    const p = anchorTransition(anchorTransition(two, 'B', 'dissolve', BLEND), 'C', 'dissolve', BLEND)
    const byId = (id: string): Clip => p.clips.find((c) => c.id === id)!
    expect([byId('A').duration, byId('B').start, byId('B').duration, byId('C').start]).toEqual([CUT + BLEND, CUT, 60 + BLEND, CUT + 60])
    expect(captionEnds([byId('A'), byId('B'), byId('C')])).toEqual([CUT, CUT + 60, CUT + 150])
    // The preview: A to the first cut, B to the second, C after it.
    for (let frame = 0; frame < CUT + 150; frame++) {
      expect(captionSourceClip(p, frame)?.id, `frame ${frame}`).toBe(frame < CUT ? 'A' : frame < CUT + 60 ? 'B' : 'C')
    }
    // The canvas: every layer of a clip inside its own stretch.
    const layers = buildCaptionLayers(p, CANVAS)!.layers
    for (const [id, from, to] of [['A', 0, CUT], ['B', CUT, CUT + 60], ['C', CUT + 60, CUT + 150]] as const) {
      const own = layers.filter((l) => l.id.startsWith(`cap-${id}-`))
      expect(own.length, id).toBeGreaterThan(0)
      for (const l of own) {
        expect(l.startFrame, l.id).toBeGreaterThanOrEqual(from)
        expect(l.endFrame, l.id).toBeLessThanOrEqual(to)
      }
    }
    // libass: the events are those of the three clips butted, unlengthened (the lengthened tails add none), each
    // ending no later than it did butted: an outgoing clip's last line is held to its cut (butted, a word straddling
    // the clip's end still runs past it, as it always has; the rule clamps it only in an overlap).
    const lines = dialogue(buildTimelineCaptions(p, style(p), CANVAS)).map(times)
    const butt = dialogue(buildTimelineCaptions(two, style(two), CANVAS)).map(times)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.map((t) => t.start)).toEqual(butt.map((t) => t.start))
    for (const [i, t] of lines.entries()) expect(t.end).toBeLessThanOrEqual(butt[i].end)
    // (An incoming clip's word straddling its in point is still cued from that word's start, a little before the
    // clip, at a butt join and at a blend alike: the routes differ there, the canvas clamping it to the clip's start.)
  })

  it('the words a route is chosen by (captionWords) are the captioned words: an anchored tail adds none', () => {
    expect(captionWords(blended())).toBe(captionWords(butted()))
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
