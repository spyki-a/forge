import { buildTimelineCaptions, captionEndOf, captionSourceClip } from '@shared/captions/timeline'
import { buildAss } from '@shared/captions/ass'
import { lineThird, type Third } from '@shared/captions/placement'
import { smartPlacement } from '@shared/captions/smart'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { buildCaptionLayers, captionRoute } from '@shared/graphics/fromTimeline'
import { SUBJECT_TRACK_VERSION, type SubjectTrack, type UnitRect } from '@shared/reframe/types'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type Project, type TextSpec } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { activeCaptionStyle, captionAt, captionLineStyle, previewCaptionSpec } from '../../src/renderer/src/captionPreview'

/*
 * The projects the caption looks' plain-path guard is built from
 * (tests/renderer/captionLooksPlain.test.ts): made-up words only, two files, a gap, a
 * trimmed clip, every preset, a text-style look, overrides, Smart placement.
 *
 * `plainOutputs` is what every caption route drew for them. Its output at
 * 880f9f9 — before caption looks existed — is the committed baseline
 * (tests/fixtures/captionLooksBaseline.json), written by running this file's
 * `plainOutputs` against that tree; the guard runs it again on today's code
 * and compares. So the baseline is the OLD code's answer, never a copy of
 * the new code's. Do not change these projects without regenerating the
 * baseline from a tree that predates caption looks.
 */

export const FPS = 30

const MADE_UP = [
  'Alpha', 'bravo', 'charlie', 'delta', 'echo.', 'Foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo.',
  'Lima', 'mike', 'november', 'oscar.', 'Papa', 'quebec', 'romeo', 'sierra', 'tango', 'uniform', 'victor.',
  'Whiskey', 'xray', 'yankee', 'zulu', 'amber', 'basil', 'cedar.', 'Dune', 'ember', 'fable', 'grove',
  'harbor', 'ivory', 'jasper.', 'Kestrel', 'lumen', 'maple', 'nectar', 'onyx', 'pebble', 'quill.'
]

/** Made-up words, 300 ms apart and 280 ms long, sentences on the full stops. */
export function madeUpWords(count: number, prefix = ''): Word[] {
  const out: Word[] = []
  for (let i = 0; i < count; i++) {
    out.push({ index: i, text: `${prefix}${MADE_UP[i % MADE_UP.length]}`, startMs: 200 + i * 300, endMs: 200 + i * 300 + 280, confidence: 1 })
  }
  return out
}

const LOW: UnitRect = { x: 0.4, y: 0.7, width: 0.2, height: 0.12 }
const HIGH: UnitRect = { x: 0.4, y: 0.1, width: 0.2, height: 0.12 }

function subjectTrack(durationMs: number): SubjectTrack {
  const samples = []
  for (let ms = 0; ms < durationMs; ms += 500) samples.push({ ms, faces: [{ ...(ms < 4000 ? LOW : HIGH), score: 0.9 }] })
  return {
    key: '123456:1700000000000',
    version: SUBJECT_TRACK_VERSION,
    width: 1080,
    height: 1920,
    durationMs,
    shots: [
      { startMs: 0, endMs: 4000, score: 0 },
      { startMs: 4000, endMs: durationMs, score: 0.9 }
    ],
    samples,
    perShot: [{}, {}],
    detector: 'synthetic',
    scene: { threshold: 0.3, minShotMs: 500, backend: 'ffmpeg-select-rgb24' },
    at: '2026-10-16T00:00:00.000Z'
  }
}

function asset(id: string, frames: number): MediaAsset {
  return {
    id, path: `/media/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: frames,
    width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1
  }
}

export interface LooksCase {
  name: string
  styleId: string
  overrides: StyleOverrides
  smart: boolean
}

export const CASES: LooksCase[] = [
  { name: 'pop', styleId: 'pop', overrides: {}, smart: false },
  { name: 'kinetic', styleId: 'kinetic', overrides: {}, smart: false },
  { name: 'clean', styleId: 'clean', overrides: {}, smart: false },
  { name: 'bold-center', styleId: 'bold-center', overrides: {}, smart: false },
  { name: 'pop + text style', styleId: 'pop', overrides: { textStyleId: 'chrome' }, smart: false },
  { name: 'clean + overrides', styleId: 'clean', overrides: { fontFamily: 'Georgia', fontSize: 70, primaryColor: '#22AAFF', position: 'top', marginV: 180 }, smart: false },
  { name: 'pop + smart', styleId: 'pop', overrides: {}, smart: true },
  { name: 'bold-center + smart', styleId: 'bold-center', overrides: {}, smart: true }
]

/**
 * Two files: `a` (43 made-up words, 13.1 s) on the timeline twice — from its
 * first frame, and again after a gap trimmed 2 s in — and `b` (20 words) after them.
 */
export function looksProject(c: LooksCase, extra: Partial<Project['captions']> = {}): Project {
  const base = emptyProject('looks')
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const clip = (id: string, assetId: string, start: number, inPoint: number, duration: number): Clip => ({
    id, assetId, trackId, start, duration, inPoint, volume: 1,
    transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
  })
  const a = madeUpWords(43)
  const b = madeUpWords(20, 'b')
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset('a', 420), asset('b', 240)],
    clips: [clip('c1', 'a', 0, 0, 240), clip('c2', 'a', 270, 60, 300), clip('c3', 'b', 600, 0, 210)],
    subjects: c.smart ? { a: subjectTrack(14000) } : {},
    transcripts: {
      a: { assetId: 'a', language: 'en', model: 'test', durationMs: 14000, words: a, segments: segmentIntoSentences(a) },
      b: { assetId: 'b', language: 'en', model: 'test', durationMs: 8000, words: b, segments: segmentIntoSentences(b) }
    },
    captions: { enabled: true, styleId: c.styleId, overrides: { ...c.overrides }, ...(c.smart ? { placement: 'smart' as const } : {}), ...extra }
  }
}

export const CANVASES = [
  { width: 1080, height: 1920 },
  { width: 1920, height: 1080 }
]

export interface PreviewSample {
  frame: number
  /** Not in the baseline (captionAt had no line number at 880f9f9): left out of its hash. */
  lineNumber?: number
  words: string[]
  activeIndex: number
  sinceStart: number
  spec: TextSpec
}

export interface PlainOutputs {
  ass: (string | null)[]
  assDirect: string[]
  layers: unknown[]
  preview: PreviewSample[]
}

/** What every caption route draws for one case: the libass file, the bake's layers and the preview's spec, frame by frame. */
export function plainOutputs(c: LooksCase, extra: Partial<Project['captions']> = {}, options: { lineNumbers?: boolean } = {}): PlainOutputs {
  const project = looksProject(c, extra)
  const style = resolveStyle(project.captions.styleId, project.captions.overrides as StyleOverrides)
  const ass = CANVASES.map((canvas) => buildTimelineCaptions(project, style, canvas, smartPlacement(project, style, canvas)))
  const words = project.transcripts.a.words
  const segments = project.transcripts.a.segments
  const ask = (ms: number): Third | null => (ms < 3000 ? 'top' : ms < 6000 ? 'middle' : null)
  const assDirect = [
    buildAss(segments, words, { width: 1080, height: 1920, style }),
    buildAss(segments, words, { width: 1080, height: 1920, style, offsetMs: 1000, rangeMs: { startMs: 2000, endMs: 9000 }, thirdAt: ask })
  ]
  const layers = CANVASES.map((canvas) => JSON.parse(JSON.stringify(buildCaptionLayers(project, canvas))))
  const preview: PreviewSample[] = []
  const placement = smartPlacement(project, activeCaptionStyle(project), CANVASES[0])
  const route = captionRoute(project).route
  for (let frame = 0; frame < 820; frame += 7) {
    const source = captionSourceClip(project, frame)
    if (!source) continue
    const previewStyle = activeCaptionStyle(project)
    // As Preview.tsx asks: held to where the clip's captions end.
    const end = captionEndOf(project, source)
    const caption = captionAt(project, source, frame, previewStyle, end)
    if (!caption) continue
    const third = lineThird(placement, source, FPS, caption.words, route, end)
    preview.push({
      frame,
      ...(options.lineNumbers ? { lineNumber: caption.lineNumber } : {}),
      words: caption.words.map((w) => w.text),
      activeIndex: caption.activeIndex,
      sinceStart: caption.sinceStart,
      // What Preview.tsx paints: the line's look (captionLineStyle), then the spec (previewCaptionSpec). At 880f9f9 this was
      // captionSpec(style, words, activeIndex, third) with the one style, which is what the baseline holds.
      spec: JSON.parse(JSON.stringify(previewCaptionSpec(captionLineStyle(project, previewStyle, caption), caption, third)))
    })
  }
  return { ass, assDirect, layers, preview }
}
