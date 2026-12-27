import type { TextSpec } from '../timeline'
import { BIG_FACES, faceFor, type Face, type Measure } from './letters'
import type { PlacedPart } from './place'
import type { PosterLook } from './types'

/**
 * A poster whose words were placed in one kind of letters and are set in the
 * other: not every design holds a line in both, and a poster that stands on
 * the timeline keeps its design when the letters change.
 */
export const inOtherLetters = (look: PosterLook): PosterLook => ({ ...look, letters: look.letters === 'typed' ? 'capitals' : 'typed' })

/** The big word's other letters on a text that was changed by hand, or whose poster cannot be placed anew: as large as stand where the old ones stood. */
export function refaced(text: TextSpec, from: PosterLook, to: PosterLook, measure: Measure, height: number): TextSpec {
  const [old, face] = [from, to].map((look) => faceFor(BIG_FACES[look.letters], text.content))
  const wears = (f: Face): boolean => text.font === f.font && text.weight === f.weight && text.uppercase === f.uppercase
  if (from.letters === to.letters || !wears(old)) return text
  const rows = text.content.split('\n').filter((row) => row.trim())
  if (rows.length === 0) return { ...text, ...face }
  const ink = (f: Face): { wide: number; up: number } => {
    const all = rows.map((row) => measure(row, f))
    return { wide: Math.max(...all.map((m) => m.right - m.left)), up: Math.max(...all.map((m) => m.up)) }
  }
  const [a, b] = [ink(old), ink(face)]
  const by = Math.min(a.wide / b.wide, a.up / b.up)
  // Its rows stay as far apart as they were, and its first one on its own baseline.
  const leading = text.leading === undefined ? undefined : Math.min(2, text.leading / by)
  return { ...text, ...face, size: Math.floor(text.size * by * height) / height, ...(leading ? { leading } : {}) }
}

/** The parts of a poster that was placed in the look `from`, its big words in the letters of `to`. */
export const resetIn = (parts: readonly PlacedPart[], from: PosterLook, to: PosterLook, measure: Measure, height: number): PlacedPart[] =>
  parts.map((part) => (part.text ? { ...part, text: refaced({ ...part.text, version: 1 }, from, to, measure, height) } : part))
