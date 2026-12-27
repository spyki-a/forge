import { DEFAULT_TEXT, type TextSpec } from '../timeline'
import { textSpecFont } from '../render/textPaint'
import type { PosterLook } from './types'

/**
 * The faces a poster is set in, and how a word is measured with them. A
 * poster's sizes are worked out from the ink of its words, so every word is
 * measured with the very font string the painter draws it with
 * (`textSpecFont`), Hindi and Telugu in the app's own Noto faces included.
 */
export type Face = Pick<TextSpec, 'font' | 'weight' | 'tracking' | 'uppercase'>

/** The small words of every poster. */
export const SMALL_FACE: Face = { font: 'Bricolage Grotesque', weight: 400, tracking: -0.02, uppercase: false }

/** The big words, by the look's choice. It sets the card's fields only: what is stored is what was typed. */
export const BIG_FACES: Record<PosterLook['letters'], Face> = {
  capitals: { font: 'Anton', weight: 400, tracking: -0.005, uppercase: true },
  typed: { font: 'Bricolage Grotesque', weight: 700, tracking: -0.028, uppercase: false }
}

const INDIC = /[\u0900-\u097f\u0c00-\u0c7f]/

/** Hindi and Telugu letters: joined, so never spaced out or closed up, and with marks above and below. */
export const isIndic = (text: string): boolean => INDIC.test(text)

/** The face a text is really set in: letters that join are never tracked. */
export const faceFor = (face: Face, text: string): Face => (isIndic(text) && face.tracking !== 0 ? { ...face, tracking: 0 } : face)

/** The ink of a text, in ems, from where its first letter is set and from its baseline. */
export interface Ink {
  left: number
  right: number
  up: number
  /** Below the baseline; under 0 for a text that ends above it (a quote mark). */
  down: number
  /** How far the next letter would stand. */
  width: number
}

/**
 * `px`: how large the text will be drawn on a frame whose shorter side is
 * 1080, which is how the window draws it; absent, as large as `OPTICAL`. Large
 * type and small are not the same letters: Bricolage Grotesque draws itself
 * wider the smaller it is, by 5 % at 60 px and by 10 % at 24. Measured large
 * and drawn small, the words ran out of their labels (2026-12-26).
 */
export type Measure = (text: string, face: Face, px?: number) => Ink
/** From this size on its letters are the same. */
export const OPTICAL = 96

/** What is asked of a canvas's context, so a test can stand in for one. */
export interface LetterContext {
  font: string
  letterSpacing: string
  measureText(text: string): {
    width: number
    actualBoundingBoxLeft: number
    actualBoundingBoxRight: number
    actualBoundingBoxAscent: number
    actualBoundingBoxDescent: number
  }
}

/** Measured large, so nothing is lost to a pixel. */
const AT = 1000

/**
 * The page's measure. The three poster faces, and the Noto ones for a text
 * that needs them (`facesFor`), have to be loaded before the first call: what
 * is measured with a stand-in is kept.
 */
export function measureWith(context: LetterContext): Measure {
  const kept = new Map<string, Ink>()
  return (text, face, px = OPTICAL) => {
    const at = px < OPTICAL ? Math.max(8, Math.round(px)) : AT
    const key = `${face.font}|${face.weight}|${face.tracking}|${face.uppercase}|${at}|${text}`
    const known = kept.get(key)
    if (known) return known
    const { font, letterSpacing } = textSpecFont({ ...DEFAULT_TEXT, ...face, content: '', size: 1, version: 1 }, at)
    context.font = font
    context.letterSpacing = letterSpacing
    const m = context.measureText(face.uppercase ? text.toUpperCase() : text)
    const ink: Ink = {
      left: -m.actualBoundingBoxLeft / at,
      right: m.actualBoundingBoxRight / at,
      up: m.actualBoundingBoxAscent / at,
      down: m.actualBoundingBoxDescent / at,
      width: m.width / at
    }
    // A list of 30 lines asks for some hundreds; a person who types for an hour asks for many more.
    if (kept.size > 20_000) kept.clear()
    kept.set(key, ink)
    return ink
  }
}
