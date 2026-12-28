import type { Clip, Project, TextSpec } from '@shared/timeline'
import { framesToSeconds, secondsToFrames, sourceFrameFor } from '@shared/timeline'
import { groupWords } from '@shared/captions/ass'
import { activeWordAt, captionSpec } from '@shared/captions/line'
import { captionFrameAt, captionPlayedWindowMs, captionRetimed, type Third } from '@shared/captions/placement'
import { resolveStyle, type CaptionStyle, type StyleOverrides } from '@shared/captions/style'
import { captionLookStyles, lookOfLine } from '@shared/captions/looks'
import { drawTextOnto, indicFontsFor } from '@shared/render/textPaint'
import { captionWords } from '@shared/graphics/fromTimeline'
import type { Transcript, Word } from '@shared/transcript'

/**
 * Draw captions onto the preview canvas.
 *
 * This used to be a painter of its own, mirroring what libass would burn in.
 * Two painters for one thing is why captions could never have a gradient or a
 * glow: every look would have had to be built twice, so in practice it was built
 * once for text clips and captions went without.
 *
 * Now the line is built by the shared caption builder and drawn by the shared
 * text painter — the same two functions the export calls. Whatever the preview
 * shows, the render draws, because there is only one answer to give.
 */
export interface CaptionPreviewTarget {
  /** Where the output frame is drawn, in canvas pixels. */
  x: number
  y: number
  width: number
  height: number
}

export function activeCaptionStyle(project: Project): CaptionStyle {
  return resolveStyle(
    project.captions.styleId,
    project.captions.overrides as StyleOverrides | undefined
  )
}

/**
 * Every face the preview's captions draw in: each caption look's face (one
 * look, the style's, unless the project has looks in turn: captions/looks.ts),
 * then the Hindi or Telugu one the track's words need (`facesFor`'s rule over
 * `captionWords`, docs/CLIPS.md §6.20). Empty with captions off. The
 * Preview's caption font effect ensures each and repaints when they land, so
 * a line drawn before its look's face arrived is drawn again in it.
 */
export function captionFaces(project: Project): string[] {
  if (!project.captions.enabled) return []
  const looks = captionLookStyles(project.captions, activeCaptionStyle(project))
  return [...new Set([...looks.map((look) => look.fontFamily), ...indicFontsFor(captionWords(project))])]
}

/**
 * The style the line on screen is drawn in: its look (captions/looks.ts), by
 * its number among every line of its file's transcript (`captionAt`'s
 * `lineNumber`) — the look the export's routes give the same line. `style` is
 * the project's resolved style; one look returns it.
 */
export function captionLineStyle(project: Project, style: CaptionStyle, caption: Pick<PreviewCaption, 'lineNumber'>): CaptionStyle {
  return lookOfLine(captionLookStyles(project.captions, style), caption.lineNumber)
}

export interface PreviewCaption {
  words: Word[]
  activeIndex: number
  /** Frames since this line appeared, so its animation plays as it arrives. */
  sinceStart: number
  /** The line's number among every line groupWords makes of its file's whole transcript: which look it takes (captions/looks.ts). */
  lineNumber: number
}

const grouped = new WeakMap<Transcript, { most: number; groups: Word[][] }>()
/** `groupWords`, once for a transcript and not at every frame: the cards of a talk of 25 minutes are two thousand, each looked for among all its words. */
function groupsOf(transcript: Transcript, most: number): Word[][] {
  const known = grouped.get(transcript)
  if (known?.most === most) return known.groups
  const groups = groupWords(transcript.segments, transcript.words, most)
  grouped.set(transcript, { most, groups })
  return groups
}

/**
 * The words on screen at a playhead frame, and which of them is being spoken.
 *
 * Only the words the clip plays (placement.ts `captionPlayedWindowMs`): a line
 * a trim cuts shows the words left, lit among those, as both export routes
 * draw it (fine-tuning Round 5, item 11). A hold (a freeze) plays no speech
 * and shows no line (item 2). On a clip at another speed or on a ramp the
 * line's animation counts timeline frames since the line appeared, as the
 * drawn export's layer does; at normal speed, source frames, as it always did.
 */
export function captionAt(
  project: Project,
  clip: Clip,
  frame: number,
  style: CaptionStyle,
  end?: number
): PreviewCaption | null {
  const transcript = project.transcripts[clip.assetId]
  if (!transcript || clip.hold) return null

  const fps = project.settings.fps
  const sourceMs = framesToSeconds(sourceFrameFor(clip, frame), fps) * 1000
  const groups = groupsOf(transcript, style.wordsPerLine)
  // Held to where the clip's captions end (`end`, captions/timeline.ts `captionEndOf`), as both exports hold them.
  const played = captionPlayedWindowMs(clip, fps, end)
  const retimed = captionRetimed(clip)

  for (const [lineNumber, group] of groups.entries()) {
    const words = group.filter((w) => w.endMs > played.startMs && w.startMs < played.endMs)
    const activeIndex = activeWordAt(words, sourceMs)
    if (activeIndex < 0) continue
    return {
      words,
      activeIndex,
      sinceStart: retimed
        ? frame - (captionFrameAt(clip, words[0].startMs, fps, end) ?? clip.start)
        : secondsToFrames((sourceMs - words[0].startMs) / 1000, fps),
      lineNumber
    }
  }
  return null
}

/** The spec the preview paints for a line: `style` is the line's look (`captionLineStyle`), `oneRow` whether it is a card of a talk (captions/cards.ts). */
export function previewCaptionSpec(style: CaptionStyle, caption: PreviewCaption, third?: Third | null, oneRow = false): TextSpec {
  return captionSpec(style, caption.words, caption.activeIndex, third, oneRow)
}

/**
 * `style` is the line's look (`captionLineStyle`). `third` is Smart placement's for this line (docs/CLIPS.md §5.4), from the
 * lookup the export uses (captions/smart.ts) asked the way the export asks it
 * (placement.ts `lineThird`): Preview.tsx works it out, so the line sits
 * where the export puts it. Null or absent: where the style puts it.
 */
export function drawCaptions(
  ctx: CanvasRenderingContext2D,
  target: CaptionPreviewTarget,
  style: CaptionStyle,
  caption: PreviewCaption,
  fps: number,
  third?: Third | null,
  oneRow = false
): void {
  const spec = previewCaptionSpec(style, caption, third, oneRow)

  /*
   * Drawn into the target box directly, rather than at output size and scaled.
   *
   * Every dimension in the spec is a fraction — of the height for the type, of
   * the width for the margin — so painting into a 400px preview box and into a
   * 1920px frame produce the same picture at two sizes. That is what makes this
   * a preview of the export rather than an impression of it.
   */
  ctx.save()
  ctx.translate(target.x, target.y)
  drawTextOnto(
    ctx,
    spec,
    target.width,
    target.height,
    spec.animationId ? { frame: caption.sinceStart, fps } : undefined
  )
  ctx.restore()
}
