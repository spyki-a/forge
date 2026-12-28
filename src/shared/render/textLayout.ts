import type { TextSpec } from '../timeline'
import { TITLE_SAFE } from '../timeline'

/**
 * Where the words go.
 *
 * Extracted because three places need the same answer and were each working it
 * out separately: the rasteriser that bakes the PNG, the on-picture editor that
 * draws a box round the type, and the SVG builder. Three copies of a placement
 * rule is three chances for the box you drag to sit somewhere the export does
 * not.
 *
 * Everything is in canvas pixels.
 */

export interface TextLayout {
  fontPx: number
  /** From one row's baseline to the next: the card's line spacing. */
  lineHeight: number
  /** Letter spacing in pixels — per-em in the spec, absolute here. */
  tracking: number
  lines: string[]
  /** Horizontal anchor. What it means depends on `anchor`. */
  x: number
  /** Baseline of the first line. */
  firstBaseline: number
  /** The rows, and under the last one the room a row always has. */
  blockHeight: number
  /** Title-safe inset, both sides. */
  marginX: number
  anchor: 'start' | 'middle' | 'end'
  /** Top of the block — what a CSS box needs, rather than a baseline. */
  top: number
  shadow: { dy: number; blur: number; opacity: number } | null
  strokeWidth: number
}

/** Cap height sits a little above the em box; this is the usual approximation. */
export const ASCENT = 0.82
export const LINE_HEIGHT = 1.18

/**
 * From the baseline of a row of `above` pixels to that of the row of `below`
 * pixels under it, at a spacing of `leading`: what hangs under the one, and
 * what stands above the other. The painter (textPaint.ts) steps by it and this
 * file counts by it, one sum, so that the two never round apart.
 */
export function rowStep(above: number, below: number, leading: number): number {
  return Math.round(above * (leading - ASCENT) + below * ASCENT)
}

/**
 * How tall rows of these sizes stand. The spacing is BETWEEN rows: the last one
 * keeps its own LINE_HEIGHT whatever the spacing, so a card of one row does not
 * move, and neither does the row a card is hung from, the first at the top of
 * the frame and the last at its foot.
 */
export function rowsHeight(sizes: readonly number[], leading: number): number {
  return sizes.reduce((sum, px, i) => sum + (i + 1 < sizes.length ? rowStep(px, px, leading) : Math.round(px * LINE_HEIGHT)), 0)
}

/**
 * The clip's own size in pixels: `size` is a fraction of the canvas's height,
 * floored at 8 px. The one rule `layoutText` and the graphic measure's
 * `textSpecFont` (textPaint.ts) both read, so a text item is measured at the
 * size it is drawn at.
 */
export function fontPxOf(spec: Pick<TextSpec, 'size'>, height: number): number {
  return Math.max(8, Math.round(spec.size * height))
}

export function layoutText(spec: TextSpec, width: number, height: number): TextLayout {
  const fontPx = fontPxOf(spec, height)
  const leading = spec.leading ?? LINE_HEIGHT
  const lineHeight = rowStep(fontPx, fontPx, leading)
  const lines = (spec.uppercase ? spec.content.toUpperCase() : spec.content).split('\n')

  const anchor = spec.align === 'left' ? 'start' : spec.align === 'right' ? 'end' : 'middle'
  // Captions keep a wider boundary than a title does; everything else takes the
  // SMPTE title-safe inset.
  const marginX = Math.round(width * (spec.margin ?? TITLE_SAFE))
  const anchorX =
    spec.align === 'left' ? marginX : spec.align === 'right' ? width - marginX : Math.round(width / 2)

  const blockHeight = rowsHeight(lines.map(() => fontPx), leading)
  const ascent = fontPx * ASCENT
  const anchorBaseline =
    spec.position === 'top'
      ? Math.round(height * TITLE_SAFE + ascent)
      : spec.position === 'lower'
        ? // The lower-third convention: the block sits in the bottom third,
          // clear of the title-safe edge.
          Math.round(height * (1 - TITLE_SAFE) - blockHeight + ascent)
        : Math.round((height - blockHeight) / 2 + ascent)

  // Dragged on the picture. The anchored spot is where it starts, not where it
  // has to stay.
  const x = Math.round(anchorX + (spec.offsetX ?? 0) * width)
  const firstBaseline = Math.round(anchorBaseline + (spec.offsetY ?? 0) * height)

  const shadowOpacity = Math.max(0, Math.min(1, spec.shadow))
  return {
    fontPx,
    lineHeight,
    tracking: spec.tracking * fontPx,
    lines,
    x,
    firstBaseline,
    blockHeight,
    marginX,
    anchor,
    top: firstBaseline - ascent,
    shadow:
      shadowOpacity > 0
        ? { dy: fontPx * 0.05, blur: fontPx * 0.14, opacity: shadowOpacity }
        : null,
    strokeWidth: Math.max(0, spec.stroke) * fontPx
  }
}

/**
 * Letter spacing adds a trailing gap after the LAST glyph as well, which shifts
 * centred text left by half of it. Both the SVG and the canvas do this, so both
 * need the same nudge.
 */
export function centreFix(layout: TextLayout): number {
  return layout.anchor === 'middle' ? layout.tracking / 2 : 0
}

/** How much wider a row gets for the word that is spoken, whichever of its words that is. */
export function spokenRoom(widths: readonly number[], scale = 1): number {
  return Math.max(0, scale - 1) * Math.max(0, ...widths)
}

/**
 * Greedy wrapping, the canvas's rule for one paragraph's words: a word joins
 * the row while the row with it measures no more than `maxWidth`, else it
 * starts the next row; a word wider than `maxWidth` on its own still takes a
 * row of its own (the painter shrinks the block for it after). `width` is the
 * width of a row's text, its words joined by one space.
 *
 * One function so the two places that decide rows cannot drift: the painter
 * (textPaint.ts `drawTextOnto`, measuring with its canvas) and the burned-in
 * captions (captions/ass.ts, measuring with the face's own advance widths,
 * Round 5) both call it.
 */
export function wrapRows(words: readonly string[], width: (text: string) => number, maxWidth: number): string[][] {
  const rows: string[][] = []
  let current: string[] = []
  for (const word of words) {
    if (current.length > 0 && width([...current, word].join(' ')) > maxWidth) {
      rows.push(current)
      current = [word]
    } else {
      current.push(word)
    }
  }
  if (current.length > 0) rows.push(current)
  return rows
}
