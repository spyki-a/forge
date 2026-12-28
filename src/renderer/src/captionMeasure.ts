import type { FontMeasure } from '@shared/captions/cards'
import { advanceReader } from '@shared/captions/fontMetrics'
import { measureWith, type Measure } from '@shared/posters/letters'
import { shapedScript } from '@shared/render/textAnimation'

/**
 * The widths a talk's words are divided into cards by, in the window: read
 * from the bytes of the faces the page has loaded, as the export reads them
 * from the file (main/captions.ts). The canvas would measure with kerning, and
 * a card that just fits there would be another one in the file.
 *
 * Hindi, Telugu and the other scripts whose letters join are the canvas's own:
 * no sum of letters is their width, and the export's captions of them are
 * drawn on this page too.
 */
const readers = new Map<string, (text: string) => number | null>()
let now: FontMeasure | null = null

/** A face the page has loaded. What was divided before it came is divided anew: `captionMeasure` is another one from here on. */
export function faceRead(family: string, bytes: ArrayBuffer): void {
  readers.set(family.toLowerCase(), advanceReader(new Uint8Array(bytes)))
  now = null
}

function made(): FontMeasure {
  let canvas: Measure | null = null
  const joined = (text: string, font: string, bold: boolean): number | null => {
    const context = canvas ? null : document.createElement('canvas').getContext('2d')
    canvas ??= context && measureWith(context)
    return canvas?.(text, { font, weight: bold ? 700 : 400, tracking: 0, uppercase: false }).width ?? null
  }
  return (family, bold) => {
    const read = readers.get(family.toLowerCase())
    return (text) => (shapedScript(text) ? joined(text, family, bold) : (read?.(text) ?? null))
  }
}

/** The same one while no face comes. */
export const captionMeasure = (): FontMeasure => (now ??= made())
