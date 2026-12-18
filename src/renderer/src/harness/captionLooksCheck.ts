/**
 * Caption looks in turn (the clip maker's lane 3, piece 1): the preview and
 * the export agree about which look a line takes.
 *
 *   await window.__forgeCaptionLooksCheck()
 *     → { ok, lines: [{ line, look, preview, layers, file, pass }], summary }
 *
 * Stands up a made-up transcript long enough for three looks (48 words, one
 * segment: 16 lines of Pop's three words) on one clip, turns Smart 3 on
 * through the page's own store action (`setCaptionLooks`), and for lines 0, 5
 * and 10 reads:
 *
 *   preview  the look Preview.tsx draws the line in — captionSourceClip →
 *            captionAt → captionLineStyle → previewCaptionSpec at a frame
 *            inside the line, the same calls its draw makes;
 *   layers   the canvas bake's layer for the same line (buildCaptionLayers):
 *            what the export draws, since a track with looks is the bake's
 *            (graphics/fromTimeline.ts captionRoute);
 *   file     the FALLBACK's libass file — what a failed or empty bake burns
 *            instead (main's captionsForExport with no overlay →
 *            prepareCaptions, buildTimelineCaptions): the Style named by the
 *            line's events, and what the file draws the line in: that Style
 *            line's family and size, and the words' and spoken word's colour
 *            tags on the event where the second word is spoken.
 *
 * A line passes when the preview's font, size, words' colour and spoken
 * colour equal the layer's, the fallback's file names the look's Style, and the file's
 * family, size and two colours are the preview's (the size at the file's
 * scale, height / 1080, as buildAss writes it). It calls the captionPreview
 * helpers Preview.tsx calls, not Preview.tsx itself: that Preview draws the
 * line through captionLineStyle is held by tests/captionPlacement.test.ts. When all is
 * well it returns ok true and the summary
 *
 *   "lines 0, 5 and 10 drawn in looks 1, 2 and 3; the preview equals the export's layers and caption file for each"
 *
 * The page's project, undo and redo, unsaved mark and the URL tile's own
 * video (`tileFile`, which a store subscriber clears while the made-up
 * project lacks its asset) are put back before it returns, synchronously,
 * before React draws: the made-up project is never on screen. The made-up
 * project carries the page project's id, so nothing that watches for another
 * project opening (a voice-over in progress stops on one) sees one. It reads the spec the preview paints, not the canvas's pixels: the
 * pixels' font depends on what the machine has installed, the spec does not.
 */

import { groupWords } from '@shared/captions/ass'
import { LOOK_ASS_NAMES, LOOK_EVERY, lookIndexOf } from '@shared/captions/looks'
import { toAssColor } from '@shared/captions/ass'
import { buildTimelineCaptions, captionEndOf, captionSourceClip } from '@shared/captions/timeline'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, secondsToFrames, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { activeCaptionStyle, captionAt, captionLineStyle, previewCaptionSpec } from '../captionPreview'
import { useEditor } from '../store'

export interface CaptionLooksLine {
  line: number
  /** The look the preview drew it in, 1-based. */
  look: number
  preview: string
  layers: string
  /** The Style name the line's events give. */
  file: string
  /** What the file draws the line in, said as `preview` is: its Style line's family and size, the events' colours. */
  fileDraws: string
  pass: boolean
}

export interface CaptionLooksCheckResult {
  ok: boolean
  lines: CaptionLooksLine[]
  summary: string
}

/** The lines read: one in each look of three. */
export const CAPTION_LOOKS_CHECK_LINES = [0, LOOK_EVERY, 2 * LOOK_EVERY] as const

const FPS = 30
const CANVAS = { width: 1080, height: 1920 }

/** 48 made-up words, 300 ms apart, one segment. */
function madeUpProject(id: Project['id']): Project {
  const base = { ...emptyProject('caption looks check'), id }
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const words: Word[] = Array.from({ length: 48 }, (_, i) => ({ index: i, text: `word${i}`, startMs: 100 + i * 300, endMs: 100 + i * 300 + 280, confidence: 1 }))
  return {
    ...base,
    settings: { ...base.settings, ...CANVAS, fps: FPS },
    assets: [{ id: 'looks-a', path: '/made-up/looks.mp4', name: 'looks.mp4', kind: 'video', durationFrames: 600, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }],
    clips: [{ id: 'looks-c', assetId: 'looks-a', trackId, start: 0, duration: 480, inPoint: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR } }],
    transcripts: {
      'looks-a': { assetId: 'looks-a', language: 'en', model: 'made-up', durationMs: 15000, words, segments: [{ id: 's0', text: words.map((w) => w.text).join(' '), startMs: 100, endMs: words[47].endMs, wordStart: 0, wordEnd: 47 }] }
    },
    captions: { enabled: true, styleId: 'pop', overrides: {} }
  }
}

/** What a look is, in a few words: family, size, words' colour, spoken colour. */
const said = (font: string, size: number, color: string, spoken: string | undefined): string => `${font} ${Math.round(size * 1080)} ${color}/${spoken ?? '-'}`

/** The reading itself, pure: lines 0, 5 and 10 of a project with Smart 3 on, as the preview, the bake and the file draw them. */
export function readCaptionLooks(project: Project): CaptionLooksLine[] {
  const transcript = project.transcripts['looks-a']
  const style = activeCaptionStyle(project)
  const groups = groupWords(transcript.segments, transcript.words, style.wordsPerLine)
  const layers = (buildCaptionLayers(project, CANVAS)?.layers ?? []).filter((l): l is CaptionLayer => l.kind === 'caption')
  const file = buildTimelineCaptions(project, style, CANVAS) ?? ''
  const events = file.split('\n').filter((l) => l.startsWith('Dialogue:'))
  return CAPTION_LOOKS_CHECK_LINES.map((line) => {
    const group = groups[line]
    // A frame inside the line, with its second word spoken.
    const frame = secondsToFrames((group[1].startMs + 50) / 1000, FPS)
    const source = captionSourceClip(project, frame)
    const caption = source ? captionAt(project, source, frame, style, captionEndOf(project, source)) : null
    const lineStyle = caption ? captionLineStyle(project, style, caption) : null
    const spec = caption && lineStyle ? previewCaptionSpec(lineStyle, caption, null) : null
    const layer = layers.find((l) => frame >= l.startFrame && frame < l.endFrame)
    const preview = spec ? said(spec.font, spec.size, spec.color, spec.highlight?.color) : 'nothing drawn'
    const exported = layer ? said(layer.spec.font, layer.spec.size, layer.spec.color, layer.highlight?.color) : 'no layer'
    const text = group[0].text.toUpperCase()
    const lineEvents = events.filter((e) => e.includes(`}${text} `))
    const named = lineEvents.map((e) => e.split(',')[3])
    const want = LOOK_ASS_NAMES[lookIndexOf(line, 3)]
    // The file's own drawing of the line: the named Style line's family and size, and the colour tags of the
    // event where the second word is spoken (the first word's tag is the words' colour, the second's the spoken).
    const styleFields = file.split('\n').find((l) => l.startsWith(`Style: ${named[0] ?? ''},`))?.split(',')
    const tags = [...(lineEvents[1] ?? '').matchAll(/\\c(&H[0-9A-F]{8})/g)].map((m) => m[1])
    const fileDraws = styleFields && tags.length >= 2 ? `${styleFields[1]} ${styleFields[2]} ${tags[0]}/${tags[1]}` : 'no style or tags'
    const fileWants =
      spec && lineStyle
        ? `${spec.font} ${Math.round(lineStyle.fontSize * (CANVAS.height / 1080))} ${toAssColor(spec.color)}/${spec.highlight?.color ? toAssColor(spec.highlight.color) : '-'}`
        : 'nothing drawn'
    const look = lineStyle && caption ? lookIndexOf(caption.lineNumber, 3) + 1 : 0
    const fileSaid = named.length === 0 ? 'no events' : [...new Set(named)].join('/')
    return {
      line,
      look,
      preview,
      layers: exported,
      file: fileSaid,
      fileDraws,
      pass: caption?.lineNumber === line && preview === exported && fileSaid === want && fileDraws === fileWants && look === lookIndexOf(line, 3) + 1
    }
  })
}

export function runCaptionLooksCheck(): CaptionLooksCheckResult {
  const page = useEditor.getState()
  const kept = { project: page.project, past: page.past, future: page.future, dirty: page.dirty, tileFile: page.tileFile }
  let lines: CaptionLooksLine[]
  try {
    useEditor.setState({ project: madeUpProject(page.project.id), past: [], future: [] })
    // Smart 3 through the store's own action, as the OUTPUT strip and Clip it will press it.
    useEditor.getState().setCaptionLooks('smart3')
    const project = useEditor.getState().project
    lines = project.captions.looks === 'smart3' ? readCaptionLooks(project) : []
  } finally {
    useEditor.setState(kept)
  }
  const ok = lines.length === CAPTION_LOOKS_CHECK_LINES.length && lines.every((l) => l.pass)
  const summary = ok
    ? `lines ${CAPTION_LOOKS_CHECK_LINES.slice(0, -1).join(', ')} and ${CAPTION_LOOKS_CHECK_LINES[CAPTION_LOOKS_CHECK_LINES.length - 1]} drawn in looks ${lines
        .slice(0, -1)
        .map((l) => l.look)
        .join(', ')} and ${lines[lines.length - 1].look}; the preview equals the export's layers and caption file for each`
    : lines.length === 0
      ? 'the store did not write Smart 3'
      : `failed: ${lines
          .filter((l) => !l.pass)
          .map((l) => `line ${l.line} preview ${l.preview}, layers ${l.layers}, file ${l.file}`)
          .join('; ')}`
  return { ok, lines, summary }
}

export function installCaptionLooksCheck(): void {
  ;(window as unknown as { __forgeCaptionLooksCheck: () => CaptionLooksCheckResult }).__forgeCaptionLooksCheck = runCaptionLooksCheck
}
