import { DEFAULT_TEXT, TITLE_SAFE, type TextSpec } from '../timeline'
import { textStyleById } from './textStyle'

/**
 * The Text tile's cards (UI round 1, 2026-12-23): what a card of a text style
 * draws, and the clip it makes. One rule for both, so a card shows the words
 * that will land.
 *
 * Two kinds of style need more than `+ Text`'s own words to show at all. One
 * paints the SECOND LINE differently, and the default words are one line. The
 * other paints ONE WORD of a row differently, and on a tall canvas the default
 * words wrap to a word a row, where no word is picked out (textPaint.ts).
 */

/** The first card: what `+ Text` has always made. Not a style; an id the styles do not use. */
export const PLAIN_TEXT_CARD = 'plain'

/** 'YOUR TEXT' with its tracking, in ems: 7.76 in Arial Black, which Windows may use for the heavy weights, rounded up. */
const WORDS_EMS = 8

/** The largest size (a fraction of the height, in hundredths) that keeps the default words on one row. */
function wordFit(width: number, height: number): number {
  return Math.floor((100 * width * (1 - 2 * TITLE_SAFE)) / (WORDS_EMS * height)) / 100
}

/** Whether a style changes nothing, the lines after the first, or one word of a row. */
function changes(styleId: string | undefined): 'nothing' | 'line' | 'word' {
  const style = textStyleById(styleId)
  if (!style?.accent) return 'nothing'
  return style.accentScope === 'lastWord' || style.accentScope === 'firstWord' ? 'word' : 'line'
}

/**
 * What a clip added from a style's card has over `DEFAULT_TEXT`, on a canvas of
 * this size. No style, Plain's id or one nobody knows is today's `+ Text`,
 * with no `styleId` key at all.
 */
export function textForStyle(
  styleId: string | undefined,
  width: number,
  height: number
): Pick<TextSpec, 'content' | 'size' | 'styleId'> {
  const { content, size } = DEFAULT_TEXT
  const style = textStyleById(styleId)
  if (!style) return { content, size }
  const kind = changes(style.id)
  return {
    content: kind === 'line' ? content.replace(' ', '\n') : content,
    size: kind === 'word' ? Math.min(size, wordFit(width, height)) : size,
    styleId: style.id
  }
}

/**
 * What a style's card draws in a box of this size: the clip's own words and
 * style, larger, to be read at 50 px tall. Plain's 0.36 and a two-line style's
 * 0.3 are ceilings, the painter wraps and fits them; a one-word style is as
 * large as one row allows.
 */
export function textCardSpec(styleId: string | undefined, width: number, height: number): TextSpec {
  const kind = changes(styleId)
  return {
    ...DEFAULT_TEXT,
    version: 1,
    ...textForStyle(styleId, width, height),
    size: kind === 'word' ? wordFit(width, height) : kind === 'line' ? 0.3 : 0.36
  }
}
