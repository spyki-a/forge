/// <reference lib="dom" />
//
// DOM types for this file alone. `src/shared` is compiled into the main process
// too, where a canvas does not exist and where a stray `document` would be a
// real bug — so the lib is asked for here rather than widened for everything.
import type { Clip, TextSpec } from '../timeline'
import { ASCENT, LINE_HEIGHT, fontPxOf, layoutText, rowStep, rowsHeight, spokenRoom, wrapRows, type TextLayout } from './textLayout'
import { piecesOf, stepAt, textAnimationById, type TextAnimation } from './textAnimation'
import {
  gradientVector,
  paintForLine,
  textStyleById,
  type Face,
  type Fill,
  type Paint,
  type TextStyle
} from './textStyle'

/**
 * Painting type onto a canvas.
 *
 * Pure: a context, a spec, a size, and optionally where the clip is. No store,
 * no window, no files — which is what lets the SAME code draw a text clip in the
 * preview, bake a frame for the export, fill a style tile, and render a caption
 * in the offscreen graphics window.
 *
 * That last one is the reason this lives in shared rather than in the renderer.
 * Captions used to be drawn by a second painter of their own, which is how they
 * ended up unable to use any of the styles: two painters means every look has to
 * be built twice, so in practice it is built once and the other one goes without.
 */

/**
 * Draw the type onto a context that is already the right size.
 *
 * Split out from the PNG bake so the preview can draw the same letters with the
 * same layout without going near a file. Typing used to cost a full-canvas PNG
 * encode, an IPC transfer, a disk write and a re-decode on every pause in
 * typing, and the picture on screen could not change until all of that had
 * finished. This is the drawing on its own — microseconds, no round trip.
 *
 * The fonts must already be loaded (`facesFor`); `renderTextPng` awaits them,
 * and the preview warms them when the clip is selected.
 */
export function drawTextOnto(
  ctx: CanvasRenderingContext2D,
  spec: TextSpec,
  width: number,
  height: number,
  /**
   * Where the clip is, for an animation. Frames from the clip's first frame.
   *
   * Optional so every existing caller draws the settled text — a tile, a still
   * preview and the plain bake all want the finished state, not frame zero.
   */
  clock?: { frame: number; fps: number },
  /**
   * The word is another clip's shape (`Clip.matteOnly`), never seen itself.
   *
   * Drawn as its letters alone: the picture is seen wherever there is ink. A
   * shadow is ink round the letters, and every word has a soft one unless it is
   * turned off, so the picture stood in a haze round each; a style's box is ink
   * behind them, and filled whole there is no word left to read.
   */
  asShape = false
): void {
  if (asShape) spec = { ...spec, shadow: 0, glow: undefined, wordColors: undefined }
  const layout = layoutText(spec, width, height)
  const style = asShape ? lettersOnly(textStyleById(spec.styleId)) : textStyleById(spec.styleId)
  const animation = clock ? textAnimationById(spec.animationId) : null

  ctx.textAlign = layout.anchor === 'middle' ? 'center' : layout.anchor === 'end' ? 'right' : 'left'
  ctx.textBaseline = 'alphabetic'

  /*
   * Re-centre when a style changes a line's size.
   *
   * `layoutText` sizes the block from the clip's own font size, which is right
   * until a style makes the second line 1.6x or 0.4x of it. Then the real block
   * is taller or shorter than the layout assumed and the whole thing drifts off
   * its anchor — a "Hero" style, whose entire shape is a big middle line, would
   * sit visibly high. Measuring the styled heights first and shifting by the
   * difference keeps the block anchored where the layout promised.
   */
  const safeWidth = safeWidthOf(layout, width)
  const rows = wrappedRows(ctx, spec, layout, style, safeWidth)

  /*
   * Word accents are resolved after wrapping, not before.
   *
   * "the last word of the line" has no meaning until the line exists — a
   * paragraph that wraps into three rows has three last words, and highlighting
   * the last word of the PARAGRAPH would leave two rows plain and look like a
   * mistake rather than a style.
   */
  const scope = style?.accentScope
  if (style?.accent && (scope === 'lastWord' || scope === 'firstWord')) {
    const merged = { ...style.base, ...style.accent } as Paint & Face
    for (const row of rows) {
      const count = row.text.trim().split(/\s+/).length
      if (count > 1) row.accent = { paint: merged, word: scope === 'lastWord' ? count - 1 : 0 }
    }
  }

  /*
   * The word being spoken.
   *
   * This is what a caption is: the same line, held, with the highlight walking
   * along it. It is deliberately NOT a style — it rides on top of whichever
   * style the line already has, so a gradient caption keeps its gradient and
   * only the active word changes colour and size. A style could not express it
   * anyway: the index moves every few frames.
   *
   * Resolved after wrapping for the same reason as the accents above: which ROW
   * a word is in is not known until the rows exist.
   */
  const highlight = spec.highlight
  if (highlight && highlight.word >= 0) {
    for (const row of rows) {
      const count = row.text.trim() ? row.text.trim().split(/\s+/).length : 0
      const within = highlight.word - row.firstWord
      if (within < 0 || within >= count) continue
      const base = row.paint ?? plainPaint(spec)
      row.accent = {
        paint: {
          ...base,
          ...(highlight.color ? { fill: { kind: 'solid', color: highlight.color } } : {}),
          sizeScale: (base.sizeScale ?? 1) * (highlight.scale ?? 1)
        } as Paint & Face,
        word: within
      }
      // A row also carrying a style's own word accent would be two answers to
      // one question; the spoken word wins, because it is the one that moves.
      break
    }
  }

  // The words' own colours, by row, for the same reason again.
  const colours = new Map(spec.wordColors?.map(({ word, color }) => [word, color]))
  if (colours.size > 0) {
    for (const row of rows) {
      if (!row.text.trim()) continue
      const own = row.text.split(' ').map((_word, within) => colours.get(row.firstWord + within))
      // A row that mixes the two directions keeps the card's colour, or has one for all of it: its words do not stand in the order they are written.
      if (directionOf(row.text) === 'both' && own.some((color) => color !== own[0])) continue
      own.forEach((color, within) => {
        if (color) (row.inks ??= new Map()).set(within, color)
      })
    }
  }

  /*
   * One word wider than the frame still has to fit somehow.
   *
   * Scaled as a whole rather than per row, so the proportion between a heavy
   * first line and its accent — which in these styles IS the design — survives.
   */
  let fit = 1
  for (const row of rows) {
    ctx.font = fontString(row.paint, spec, row.px)
    ctx.letterSpacing = letterSpacingOf(row.paint, spec, row.px)
    let measured = ctx.measureText(row.text).width
    // One word that is too wide by itself grows when it is spoken, and ran off the frame: counted so while it is not, or it would change its size.
    if (spec.oneRow) measured += spokenRoom(row.text.split(' ').map((word) => ctx.measureText(word).width), spec.oneRow)
    if (measured > safeWidth) fit = Math.min(fit, safeWidth / measured)
  }

  const sizes = rows.map((row) => Math.max(6, Math.round(row.px * fit)))
  /*
   * Rows of different sizes.
   *
   * A row's line is LINE_HEIGHT of its size: ASCENT above the baseline for the
   * caps, the rest below for the descenders and the gap. Stepping from one
   * baseline to the next by the row ABOVE's line height put a big row one small
   * line under a small one — and its caps, ASCENT of a big size tall, climbed
   * straight over the small words (the Hero style's end card: "SHOP NOW" drawn
   * through the product's name). So the step is the row above's descent plus
   * the row below's ascent. For equal sizes that is the same LINE_HEIGHT, the
   * block is the same height either way, and the first baseline sits its own
   * row's ascent under the block's top rather than the clip's nominal size.
   *
   * Line spacing takes from the descent, or adds to it: the caps under a row
   * keep their height above their own baseline, however big they are.
   */
  const leading = spec.leading ?? LINE_HEIGHT
  const styledBlock = rowsHeight(sizes, leading)
  const drift = layout.blockHeight - styledBlock
  const shift =
    spec.position === 'top' ? 0 : spec.position === 'lower' ? drift : Math.round(drift / 2)

  const paintRows = (layer: Layer): void => {
    let y = Math.round(layout.top + shift + sizes[0] * ASCENT)
    rows.forEach((row, index) => {
      const paint = row.paint
      const fontPx = sizes[index]
      ctx.font = fontString(paint, spec, fontPx)
      const tracking = (paint?.tracking ?? spec.tracking) * fontPx
      ctx.letterSpacing = letterSpacingOf(paint, spec, fontPx)

      const text = row.text || ' '
      // The trailing letter-space shifts centred text; the nudge follows tracking,
      // which a per-row size may have just changed.
      const x = layout.x + (layout.anchor === 'middle' ? tracking / 2 : 0)

      if (animation && clock) {
        paintAnimated(ctx, text, paint, row.accent, row.inks, fontPx, x, y, layout.anchor, spec, layer, {
          animation,
          frame: clock.frame,
          fps: clock.fps,
          layout
        })
      } else if (!paint && !row.accent) {
        drawPlain(ctx, text, x, y, fontPx, layout, spec, runsOf(ctx, text, row.inks), layer)
      } else if (row.accent) {
        /*
         * One word painted differently from the rest of its line.
         *
         * "Smooth Ocean" colours the second WORD, which no amount of per-line
         * styling can express — and half the reference set does it. Segments are
         * measured and placed by hand, because two fonts on one line means the
         * canvas cannot centre it for us.
         */
        paintSegments(
          ctx,
          row.text,
          paint ?? plainPaint(spec),
          row.accent,
          row.inks,
          fontPx,
          x,
          y,
          layout.anchor,
          spec,
          layer
        )
      } else {
        paintLine(ctx, text, x, y, fontPx, paint ?? plainPaint(spec), spec, runsOf(ctx, text, row.inks), layer)
      }

      if (index + 1 < rows.length) y += rowStep(fontPx, sizes[index + 1], leading)
    })
  }
  /*
   * One after another, a word's glow falls on the words and the bars already
   * drawn. A style's own glow is the colour of its letters and always has. A
   * blue word's beside a white one shows, and so does any glow on a bar: with a
   * colour or a glow of the card's own, every glow goes under all the rest.
   */
  if (colours.size > 0 || (spec.glow ?? 0) > 0) {
    paintRows('glow')
    paintRows('rest')
  } else {
    paintRows('all')
  }
}

/** One row of the words, as the painter sets it. */
interface Row {
  text: string
  paint: (Paint & Face) | null
  /** Set only for the word-accent modes, where one word differs. */
  accent?: { paint: Paint & Face; word: number }
  /** Index of this row's first word within the whole text. */
  firstWord: number
  /** The words of this row with a colour of their own, by their place in it. */
  inks?: Inks
  px: number
}

const safeWidthOf = (layout: TextLayout, width: number): number => Math.max(1, width - layout.marginX * 2)

/**
 * Long text wraps; it does not shrink away.
 *
 * The first version scaled the whole block down until it fitted, which meant
 * a long headline became a small headline — and the on-picture editing box,
 * which is HTML and wraps by itself, showed something different from the
 * render. Two answers to the same question is the bug, whichever is prettier.
 *
 * So the canvas wraps at the same safe margin the editing box uses, and only
 * falls back to shrinking when a single unbreakable word is still too wide —
 * because there is nowhere for that word to go, and clipping it would hide
 * part of what was written.
 */
function wrappedRows(ctx: CanvasRenderingContext2D, spec: TextSpec, layout: TextLayout, style: TextStyle | null, safeWidth: number): Row[] {
  const rows: Row[] = []
  let wordsSoFar = 0
  layout.lines.forEach((paragraph, index) => {
    const paint = style ? paintForLine(style, index) : null
    const px = scaledPx(layout.fontPx, paint)
    ctx.font = fontString(paint, spec, px)
    ctx.letterSpacing = letterSpacingOf(paint, spec, px)
    const cased = paint?.uppercase ? paragraph.toUpperCase() : paragraph

    if (!cased.trim()) {
      rows.push({ text: ' ', paint, px, firstWord: wordsSoFar })
      return
    }

    // Greedy wrapping (textLayout.ts `wrapRows`, the one rule the burned-in captions call too).
    const words = cased.split(/\s+/).filter(Boolean)
    for (const row of spec.oneRow ? [words] : wrapRows(words, (text) => ctx.measureText(text).width, safeWidth)) {
      rows.push({ text: row.join(' '), paint, px, firstWord: wordsSoFar })
      wordsSoFar += row.length
    }
  })
  return rows
}

/**
 * The rows a card's words are drawn in, for the box that stands on them on the
 * picture (TextOverlay.tsx): the painter's own, for a card can be typed as one
 * line and drawn as three. In the card's face and size, without its style's:
 * the box has not got those either.
 */
export function drawnRows(ctx: CanvasRenderingContext2D, spec: TextSpec, width: number, height: number): string[] {
  const layout = layoutText(spec, width, height)
  return wrappedRows(ctx, spec, layout, null, safeWidthOf(layout, width)).map((row) => row.text)
}

/** Which part of the words a pass draws: their glow, everything else, or both at once. */
type Layer = 'glow' | 'rest' | 'all'

/** A row's words with a colour of their own, by their place in it. */
type Inks = Map<number, string>

/** Neighbouring words of one colour: where they begin along their row, and the colour when it is their own. */
interface Run {
  text: string
  dx: number
  color?: string
}

/**
 * What stands in its turn in a right-to-left row: its letters, and of the rest
 * the stretch, the Arabic semicolon, question mark, digits and decimal sign,
 * the Urdu full stop, the maqaf, the geresh and the gershayim.
 */
const RIGHT_TO_LEFT =
  /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]|[\u0640\u061b\u061f\u0660-\u0669\u066b\u06d4\u05be\u05f3\u05f4]/gu

/**
 * Which way the words of a row run. One sign more in a right-to-left row, and
 * it runs both: the canvas lays a '!' or a '.' that ends the row at the other
 * end of it, and cut into runs there the letters left their own outline.
 * Marks and joiners go with their letters.
 */
function directionOf(text: string): 'right' | 'left' | 'both' {
  const others = text.replace(RIGHT_TO_LEFT, '')
  return others === text ? 'right' : /[^\s\p{M}\u200c\u200d]/u.test(others) ? 'both' : 'left'
}

/**
 * A row cut where the colour changes, or undefined when it is all one colour,
 * and then every pass below makes one call for the row.
 *
 * Only the fill and the glow are drawn in runs. Taken word by word through
 * `paintSegments`, a coloured word changed the shadow of its whole row, laid
 * a see-through bar twice where two words' bars meet, and broke an underline.
 *
 * A run begins where the canvas would have set it: the row up to its end, less
 * itself. A right-to-left row is the same from its other side.
 */
function runsOf(ctx: CanvasRenderingContext2D, text: string, inks: Inks | undefined): Run[] | undefined {
  if (!inks) return undefined
  const widthOf = (part: string): number => ctx.measureText(part).width
  const leftwards = directionOf(text) === 'left'
  const words = text.split(' ')
  const runs: Run[] = []
  let from = 0
  for (let i = 1; i <= words.length; i++) {
    if (i < words.length && inks.get(i) === inks.get(from)) continue
    const run = words.slice(from, i).join(' ')
    const end = widthOf(words.slice(0, i).join(' '))
    runs.push({ text: run, dx: leftwards ? widthOf(text) - end : end - widthOf(run), color: inks.get(from) })
    from = i
  }
  return runs
}

/** One word, or some letters of one, in the colour it has, if it has one. */
const pieceRun = (text: string, color: string | undefined): Run[] | undefined => (color === undefined ? undefined : [{ text, dx: 0, color }])

/** Draws a row in one call, or each of its runs at its own place and with its own colour. */
function eachRun(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  runs: Run[] | undefined,
  draw: (text: string, x: number, own: string | undefined) => void
): void {
  if (!runs) return draw(text, x, undefined)
  const align = ctx.textAlign
  const w = align === 'left' ? 0 : ctx.measureText(text).width
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
  ctx.textAlign = 'left'
  for (const run of runs) draw(run.text, left + run.dx, run.color)
  ctx.textAlign = align
}

/**
 * The glow a paint has on this card: its own, or as strong as the card's Glow
 * says. The canvas multiplies a shadow's opacity by its fill's, so what is
 * asked for is laid on twice: the square root is what makes a quarter look
 * like a quarter (unrooted, the lower third of the slider showed nothing).
 */
function glowOf(paint: Paint, spec: TextSpec): Paint['glow'] {
  if (spec.glow === undefined) return paint.glow
  if (!(spec.glow > 0)) return undefined
  return {
    blur: paint.glow?.blur ?? 0.5,
    passes: paint.glow?.passes ?? 3,
    opacity: Math.sqrt(Math.min(1, spec.glow)),
    color: paint.glow?.color ?? letterColour(paint, spec)
  }
}

/** The one colour that stands for a paint's letters: a ramp's second stop, and the outline of hollow ones. */
function letterColour(paint: Paint, spec: TextSpec): string {
  if (paint.fill.kind === 'solid') return paint.fill.color
  if (paint.fill.kind === 'gradient') return (paint.fill.stops[1] ?? paint.fill.stops[0]).color
  return paint.stroke?.color ?? spec.strokeColor
}

/** The colour a card's glow has round a word with no colour of its own: what the dock's well shows. */
export function glowColour(spec: TextSpec): string {
  const style = textStyleById(spec.styleId)
  const paint = style?.base ?? plainPaint(spec)
  return spec.glowColor ?? (paint.glow ?? style?.accent?.glow)?.color ?? letterColour(paint, spec)
}

/**
 * Glow: several blurred passes, not one.
 *
 * A single canvas shadow at a large blur is far too faint to read as a glow —
 * the energy is spread over the whole radius. Redrawing the same blurred
 * shape two or three times accumulates it, which is how a compositor builds
 * one.
 *
 * Each pass draws the letters too, for the paint to cover. Hollow ones have
 * nothing to cover them with, so theirs is the glow of their outline: a filled
 * one turned them into solid letters.
 */
function drawGlow(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontPx: number,
  paint: Paint,
  spec: TextSpec,
  runs: Run[] | undefined
): void {
  const glow = glowOf(paint, spec)
  if (!glow || !(glow.opacity > 0)) return
  const { blur, color, opacity } = glow
  const hollow = paint.fill.kind === 'none'
  ctx.save()
  ctx.shadowBlur = blur * fontPx
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  if (hollow) {
    ctx.lineWidth = (paint.stroke?.width ?? spec.stroke) * fontPx
    ctx.lineJoin = 'round'
  }
  eachRun(ctx, text, x, runs, (part, at, own) => {
    const lit = spec.glowColor ?? own ?? color
    ctx.shadowColor = withAlpha(lit, opacity)
    ctx[hollow ? 'strokeStyle' : 'fillStyle'] = withAlpha(lit, Math.min(1, opacity))
    for (let pass = 0; pass < (glow.passes ?? 2); pass++) ctx[hollow ? 'strokeText' : 'fillText'](part, at, y)
  })
  ctx.restore()
}

/** A style's letters, with their outline, their depth and a rule through them, and nothing it paints round or behind them. */
function lettersOnly(style: TextStyle | null): TextStyle | null {
  if (!style) return null
  const bare = <T extends Partial<Paint>>({ shadow: _shadow, glow: _glow, box: _box, split: _split, ...letters }: T): Omit<T, 'shadow' | 'glow' | 'box' | 'split'> => letters
  return { ...style, base: bare(style.base), ...(style.accent ? { accent: bare(style.accent) } : {}) }
}

/**
 * The bare spec, as a Paint.
 *
 * A caption with no style chosen still has to be able to highlight one word, and
 * the segment painter speaks only Paint. This says what the styleless drawing
 * has always done — fill, outline, soft shadow — in the vocabulary the rest of
 * the painter uses, so "no style" is one more style rather than a special case.
 */
export function plainPaint(spec: TextSpec): Paint & Face {
  return {
    fill: { kind: 'solid', color: spec.color },
    ...(spec.stroke > 0
      ? { stroke: { width: spec.stroke, color: spec.strokeColor } }
      : {}),
    ...(spec.shadow > 0
      ? { shadow: { blur: 0.08, dy: 0.05, color: '#000000', opacity: spec.shadow } }
      : {})
  }
}

/**
 * The faces the app ships for Hindi and Telugu (docs/CLIPS.md §6.20, D10):
 * Noto Sans Devanagari and Noto Sans Telugu, committed under `assets/fonts`
 * and listed by every catalogue (`APP_FONT_FILES`, assets/catalog.ts), so both
 * systems draw the same letters instead of whatever each resolves.
 *
 * In every line's font chain after the clip's own faces and before
 * `sans-serif` (`fontString`). A family in the chain resolves only once its
 * `FontFace` is registered, and neither is installed on macOS or Windows by
 * default, so every site that loads a text face loads these too, for text
 * that holds their script (`indicFontsFor`).
 */
export const INDIC_FONTS = ['Noto Sans Devanagari', 'Noto Sans Telugu'] as const

/** The script each of `INDIC_FONTS` is there for, as `\p{Script=…}` names it. */
const INDIC_SCRIPT: Record<(typeof INDIC_FONTS)[number], RegExp> = {
  'Noto Sans Devanagari': /\p{Script=Devanagari}/u,
  'Noto Sans Telugu': /\p{Script=Telugu}/u
}

/**
 * The `INDIC_FONTS` faces whose script this text holds: a letter, a mark or a
 * digit of it alike, one being enough. Empty for a Latin line, so a site that
 * loads these for every text loads nothing more for Latin.
 */
export function indicFontsFor(text: string): string[] {
  return INDIC_FONTS.filter((face) => INDIC_SCRIPT[face].test(text))
}

/**
 * Every face a site has to load before drawing this text: the clip's own, then
 * the `INDIC_FONTS` faces its text needs (`indicFontsFor`). Each is ensured,
 * and counted wherever readiness is checked (textCanvas.ts, captionBake.ts,
 * the preview's font effects).
 */
export function facesFor(font: string, text: string): string[] {
  return [...new Set([font, ...indicFontsFor(text)])]
}

/**
 * The faces every text clip needs (`facesFor` each), deduplicated, sorted and
 * joined with `|`: the Preview's text-clip font effect is keyed on this, so it
 * re-runs, ensures and repaints only when a face or a script comes or goes,
 * and typing within one script does not move it.
 */
export function textClipFaceKey(clips: readonly Pick<Clip, 'text'>[]): string {
  return [...new Set(clips.flatMap((c) => (c.text?.font ? facesFor(c.text.font, c.text.content) : [])))]
    .sort()
    .join('|')
}

/**
 * The canvas font shorthand for a line: the paint's face, the clip's own face
 * as fallback, then `INDIC_FONTS` for the Hindi or Telugu letters neither
 * carries, then the system's.
 */
function fontString(paint: (Paint & Face) | null, spec: TextSpec, px: number): string {
  const italic = paint?.italic ? 'italic ' : ''
  const weight = Math.round(paint?.weight ?? spec.weight)
  const family = paint?.font ?? spec.font
  const indic = INDIC_FONTS.map((face) => `"${face}"`).join(', ')
  return `${italic}${weight} ${px}px "${family}", "${spec.font}", ${indic}, sans-serif`
}

/** A row's drawn size: the layout's, scaled by the face (`hero` draws its base at 0.42), never under 6 px. */
function scaledPx(fontPx: number, paint: (Paint & Face) | null): number {
  return Math.max(6, Math.round(fontPx * (paint?.sizeScale ?? 1)))
}

/** The context's `letterSpacing` for a row: the face's tracking, else the clip's, in pixels of the row's size. */
function letterSpacingOf(paint: (Paint & Face) | null, spec: TextSpec, px: number): string {
  return `${((paint?.tracking ?? spec.tracking) * px).toFixed(2)}px`
}

/**
 * The font shorthand and letter spacing `drawTextOnto` sets before it draws
 * `line` of a spec on a canvas `height` tall (docs/CLIPS.md §6.3, "The
 * measure"): the layout's size (`fontPxOf`, textLayout.ts) scaled by the
 * face, the face's weight, italic and family chain, and its tracking, as the
 * painter's own `fontString` and `letterSpacingOf` build them. The graphic
 * measure (renderer/src/graphicCanvas.ts) sets a scratch context with these
 * before `measureText`, so measure and paint cannot read two fonts. Not the
 * shrink `drawTextOnto` applies to a row wider than its canvas: a graphic's
 * item is boxed at its own measured width, so that fit is 1 by construction.
 */
export function textSpecFont(spec: TextSpec, height: number, line = 0): { font: string; letterSpacing: string; px: number } {
  const style = textStyleById(spec.styleId)
  const paint = style ? paintForLine(style, line) : null
  const px = scaledPx(fontPxOf(spec, height), paint)
  return { font: fontString(paint, spec, px), letterSpacing: letterSpacingOf(paint, spec, px), px }
}

/** The original, styleless drawing. Kept exactly as it was for untouched clips. */
function drawPlain(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontPx: number,
  layout: ReturnType<typeof layoutText>,
  spec: TextSpec,
  runs: Run[] | undefined,
  layer: Layer
): void {
  // At the row's own size: the shadow below is the card's, and a word shrunk to fit had a glow far too wide for it.
  if (layer !== 'rest') drawGlow(ctx, text, x, y, fontPx, plainPaint(spec), spec, runs)
  if (layer === 'glow') return

  const fill = (): void =>
    eachRun(ctx, text, x, runs, (part, at, own) => {
      ctx.fillStyle = own ?? spec.color
      ctx.fillText(part, at, y)
    })

  /*
   * Shadow first, on its own pass.
   *
   * Canvas applies the shadow to the stroke as well as the fill, so drawing
   * both in one pass with a shadow set doubles it up round the outline and
   * reads as a smear rather than a lift.
   */
  if (layout.shadow) {
    ctx.save()
    ctx.shadowColor = `rgba(0,0,0,${layout.shadow.opacity})`
    ctx.shadowBlur = layout.shadow.blur
    ctx.shadowOffsetY = layout.shadow.dy
    fill()
    ctx.restore()
  }

  if (layout.strokeWidth > 0) {
    ctx.lineWidth = layout.strokeWidth
    ctx.lineJoin = 'round'
    ctx.strokeStyle = spec.strokeColor
    ctx.strokeText(text, x, y)
  }

  fill()
}

/**
 * One styled line.
 *
 * Order: glow, box, extrude, split, shadow, outline, fill, rule. Each of the
 * soft ones is its own pass with the others switched off, because canvas
 * applies a shadow to everything drawn in that pass — set a shadow and stroke
 * in one go and the outline grows its own smeared copy, which is exactly what
 * makes a hand-rolled version of these looks read as cheap.
 */
function paintLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontPx: number,
  paint: Paint & Face,
  spec: TextSpec,
  runs: Run[] | undefined,
  layer: Layer
): void {
  if (layer !== 'rest') drawGlow(ctx, text, x, y, fontPx, paint, spec, runs)
  if (layer === 'glow') return

  const w = ctx.measureText(text).width
  const left =
    ctx.textAlign === 'center' ? x - w / 2 : ctx.textAlign === 'right' ? x - w : x

  drawBox(ctx, left, y, w, fontPx, paint)

  /*
   * Extrude: the same glyph stepped, not blurred.
   *
   * Drawn back to front so the nearest step covers the ones behind it and the
   * side reads as solid. A blurred shadow can never do this — the hard edge IS
   * the effect.
   */
  if (paint.extrude && paint.extrude.steps > 0) {
    const { dx, dy, steps, color } = paint.extrude
    ctx.save()
    ctx.fillStyle = color
    for (let step = steps; step >= 1; step--) {
      ctx.fillText(text, x + dx * fontPx * step, y + dy * fontPx * step)
    }
    ctx.restore()
  }

  // Chromatic split, behind the fill so the fill stays legible on top of it.
  if (paint.split) {
    const { dx, dy = 0, colorA, colorB, opacity = 1 } = paint.split
    ctx.save()
    // Multiplied, never assigned: a caller's alpha going in (a graphic item's
    // opacity, graphics/paint.ts) has to reach every pass, or a fade would
    // leave this one at full while the fill went. Same at the box and the step.
    ctx.globalAlpha *= opacity
    ctx.fillStyle = colorA
    ctx.fillText(text, x - dx * fontPx, y - dy * fontPx)
    ctx.fillStyle = colorB
    ctx.fillText(text, x + dx * fontPx, y + dy * fontPx)
    ctx.restore()
  }

  if (paint.shadow && paint.shadow.opacity > 0) {
    const { dy, blur, color, opacity } = paint.shadow
    ctx.save()
    ctx.shadowColor = withAlpha(color, opacity)
    ctx.shadowBlur = blur * fontPx
    ctx.shadowOffsetY = dy * fontPx
    ctx.fillStyle = '#000000'
    ctx.fillText(text, x, y)
    ctx.restore()
  }

  if (paint.stroke && paint.stroke.width > 0) {
    ctx.save()
    ctx.lineWidth = paint.stroke.width * fontPx
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    // The outline is one colour under words of several, but it is all there is of hollow ones.
    eachRun(ctx, text, x, paint.fill.kind === 'none' ? runs : undefined, (part, at, own) => {
      ctx.strokeStyle = own ?? paint.stroke!.color
      ctx.strokeText(part, at, y)
    })
    ctx.restore()
  }

  // Hollow type has no fill at all; its outline is carrying the whole look.
  if (paint.fill.kind !== 'none') {
    ctx.save()
    const ramp = fillStyleFor(ctx, paint.fill, text, x, y, fontPx)
    eachRun(ctx, text, x, runs, (part, at, own) => {
      ctx.fillStyle = own ?? ramp
      ctx.fillText(part, at, y)
    })
    ctx.restore()
  }

  // A style with no stroke of its own still honours the clip's outline control,
  // so the manual slider is not silently disabled by picking a style.
  if (!paint.stroke && spec.stroke > 0) {
    ctx.save()
    ctx.lineWidth = spec.stroke * fontPx
    ctx.lineJoin = 'round'
    ctx.strokeStyle = spec.strokeColor
    ctx.strokeText(text, x, y)
    ctx.restore()
  }

  drawRule(ctx, left, y, w, fontPx, paint)
}

/**
 * One row, in motion.
 *
 * The row is cut into the pieces the animation moves — words, characters, or
 * the whole line — and each is drawn at its own offset, size and opacity. The
 * pieces are laid out at their RESTING positions first and then displaced, so
 * an animation never changes where the text ends up: the settled frame is
 * identical to the unanimated one, which is what lets the export bake a handful
 * of moving frames and hold the last one for the rest of the clip.
 *
 * Each piece is painted by the ordinary single-paint path, so an animated word
 * still gets its glow, its extrude and its outline.
 */
function paintAnimated(
  ctx: CanvasRenderingContext2D,
  text: string,
  paint: (Paint & Face) | null,
  accent: { paint: Paint & Face; word: number } | undefined,
  inks: Inks | undefined,
  fontPx: number,
  x: number,
  baseline: number,
  anchor: 'start' | 'middle' | 'end',
  spec: TextSpec,
  layer: Layer,
  motion: { animation: TextAnimation; frame: number; fps: number; layout: TextLayout }
): void {
  const { animation, frame, fps } = motion
  const parts = piecesOf(text, animation.scope)

  // Whitespace keeps its width but is never a piece in its own right: a gap
  // that pops in would read as a stutter.
  const movable = parts.map((part) => part.trim().length > 0)
  const count = Math.max(1, movable.filter(Boolean).length)

  const widths = parts.map((part) => ctx.measureText(part).width)
  const total = widths.reduce((sum, w) => sum + w, 0)
  const left = anchor === 'middle' ? x - total / 2 : anchor === 'end' ? x - total : x

  /*
   * Which word each piece belongs to.
   *
   * The accent and the words' own colours are indexed by WORD, but a
   * character-scope animation counts LETTERS — so an accent on word two has to
   * become "every letter of word two", or it would land on the second letter
   * of word one. A word ends at the gap after it, whatever the scope: a shaped
   * script's line under character scope is cut into words already (`piecesOf`).
   */
  const wordAt: number[] = []
  let words = 0
  let started = false
  movable.forEach((isPiece, index) => {
    if (started && !isPiece) words += 1
    started = isPiece
    wordAt[index] = words
  })
  /*
   * Under a move of the whole line the row is one piece, and one paint for a
   * piece lost the word: plain on every word but the first, and the whole line
   * in the accent when it was the first. There the row is drawn below as it is
   * at rest, word by word (`paintSegments`), inside the one move.
   */
  const wholeLine = animation.scope === 'block'

  const previousAlign = ctx.textAlign
  ctx.textAlign = 'left'

  let cursor = left
  let moving = -1
  parts.forEach((part, index) => {
    const width = widths[index]
    if (!movable[index]) {
      cursor += width
      return
    }
    moving += 1

    const step = stepAt(animation, frame, fps, moving, count)
    if (step.alpha > 0.002) {
      const piecePaint = accent?.word === wordAt[index] ? accent.paint : (paint ?? null)
      const runs = wholeLine ? runsOf(ctx, part, inks) : pieceRun(part, inks?.get(wordAt[index]))

      ctx.save()
      ctx.globalAlpha *= Math.max(0, Math.min(1, step.alpha))
      /*
       * Scaled about the piece's own centre, not the canvas origin.
       *
       * Scaling about the origin would fling every word off toward the corner —
       * the classic version of this bug, where a "pop" turns into a slide.
       */
      const cx = cursor + width / 2
      const cy = baseline - fontPx * 0.37
      ctx.translate(cx + step.dx * fontPx, cy + step.dy * fontPx)
      ctx.scale(step.scale, step.scale)
      ctx.translate(-cx, -cy)

      if (accent && wholeLine) {
        paintSegments(ctx, text, paint ?? plainPaint(spec), accent, inks, fontPx, x, baseline, anchor, spec, layer)
      } else if (piecePaint) {
        paintLine(ctx, part, cursor, baseline, fontPx, piecePaint, spec, runs, layer)
      } else {
        drawPlain(ctx, part, cursor, baseline, fontPx, motion.layout, spec, runs, layer)
      }
      ctx.restore()
    }

    cursor += width
  })

  ctx.textAlign = previousAlign
}

/** The block behind the words. */
function drawBox(
  ctx: CanvasRenderingContext2D,
  left: number,
  baseline: number,
  width: number,
  fontPx: number,
  paint: Paint
): void {
  if (!paint.box) return
  const { color, padX, padY, radius, opacity = 1 } = paint.box
  // Cap height rather than the em box: a bar sized to the em floats away from
  // the letters it is supposed to be holding.
  const capHeight = fontPx * 0.74
  const x = left - padX * fontPx
  const y = baseline - capHeight - padY * fontPx
  const w = width + padX * fontPx * 2
  const h = capHeight + padY * fontPx * 2
  ctx.save()
  // Multiplied into the caller's alpha (see the split pass): under a graphic
  // item at opacity 0.5 the bar draws at 0.5 × its own, as the glyphs do.
  ctx.globalAlpha *= opacity
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius * fontPx)
  ctx.fill()
  ctx.restore()
}

/** A rule through the words, or under them. */
function drawRule(
  ctx: CanvasRenderingContext2D,
  left: number,
  baseline: number,
  width: number,
  fontPx: number,
  paint: Paint
): void {
  if (!paint.line) return
  const { kind, color, width: thickness } = paint.line
  const y = kind === 'strike' ? baseline - fontPx * 0.26 : baseline + fontPx * 0.14
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = thickness * fontPx
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(left - fontPx * 0.04, y)
  ctx.lineTo(left + width + fontPx * 0.04, y)
  ctx.stroke()
  ctx.restore()
}

/**
 * A line where one word is painted differently from the rest.
 *
 * Two paints on one line means the canvas cannot centre it for us, so the
 * pieces are measured and placed by hand from a computed left edge. Each piece
 * is then drawn by the ordinary single-paint path, so a highlighted word gets
 * the same glow, extrude and outline treatment as anything else.
 */
function paintSegments(
  ctx: CanvasRenderingContext2D,
  text: string,
  base: Paint & Face,
  accent: { paint: Paint & Face; word: number },
  inks: Inks | undefined,
  fontPx: number,
  x: number,
  baseline: number,
  anchor: 'start' | 'middle' | 'end',
  spec: TextSpec,
  layer: Layer
): void {
  const words = text.trim().split(/\s+/)
  const pieces = words.map((word, index) => {
    const paint = index === accent.word ? accent.paint : base
    /*
     * Each word gets its own size.
     *
     * The spoken word in a caption is bigger than the rest of its line — that
     * pop IS the trending look, and one shared size for the whole row could not
     * express it. The sizes are relative to the row's, so the accent's scale
     * multiplies rather than replaces.
     */
    const scale = (paint.sizeScale ?? 1) / (base.sizeScale ?? 1)
    return { text: word, paint, px: Math.max(6, Math.round(fontPx * scale)) }
  })

  ctx.font = fontString(base, spec, fontPx)
  const space = ctx.measureText(' ').width
  const widths = pieces.map((piece) => {
    ctx.font = fontString(piece.paint, spec, piece.px)
    return ctx.measureText(piece.text).width
  })
  const total = widths.reduce((sum, w) => sum + w, 0) + space * (pieces.length - 1)

  const left = anchor === 'middle' ? x - total / 2 : anchor === 'end' ? x - total : x

  const previousAlign = ctx.textAlign
  ctx.textAlign = 'left'
  let cursor = left
  pieces.forEach((piece, index) => {
    ctx.font = fontString(piece.paint, spec, piece.px)
    paintLine(ctx, piece.text, cursor, baseline, piece.px, piece.paint, spec, pieceRun(piece.text, inks?.get(index)), layer)
    cursor += widths[index] + space
  })
  ctx.textAlign = previousAlign
}

/**
 * A fill, measured against the line it is filling.
 *
 * A gradient has to be built around THIS line's box — its measured width and
 * its own cap height — or a two-line style ramps across the wrong distance and
 * the second line comes out a flat slab of the end colour.
 */
function fillStyleFor(
  ctx: CanvasRenderingContext2D,
  fill: Fill,
  text: string,
  x: number,
  y: number,
  fontPx: number
): string | CanvasGradient {
  if (fill.kind === 'solid') return fill.color
  // Hollow type never reaches here, but the narrowing has to be explicit.
  if (fill.kind === 'none') return 'transparent'

  const measured = ctx.measureText(text)
  const w = Math.max(1, measured.width)
  // Cap height, roughly: the ramp should span the letters, not the em box with
  // its empty shoulders, or the bright and dark bands land off the glyphs.
  const h = Math.max(1, fontPx * 0.74)
  const cx = ctx.textAlign === 'center' ? x : ctx.textAlign === 'right' ? x - w / 2 : x + w / 2
  const cy = y - h / 2

  const v = gradientVector(fill.angle, w, h)
  const gradient = ctx.createLinearGradient(cx + v.x0, cy + v.y0, cx + v.x1, cy + v.y1)
  for (const stop of fill.stops) {
    gradient.addColorStop(Math.max(0, Math.min(1, stop.at)), stop.color)
  }
  return gradient
}

/** #rrggbb plus an opacity, as the only colour form these styles use. */
function withAlpha(color: string, alpha: number): string {
  const hex = color.replace('#', '')
  if (hex.length !== 6) return color
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`
}
