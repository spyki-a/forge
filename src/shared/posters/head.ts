/**
 * What stands before the first sound of a song or a recording that is brought
 * in for the posters: a screen recording of a song began with 1.4 s of nothing,
 * a phone's with two and a half of a quiet room, and the first poster stood
 * there with neither.
 */

/** Main reads the sound for its waveform at this many samples a second (main/waveform.ts). */
const RATE = 8000
/** The finest waveform main gives. */
export const FINEST = 4000
/** Looked at a twentieth of a second at a time: the press on the record button is a click in it, and no sound. */
const LOOK = 0.05
/** As little as this is left where it is. */
const LEAVES = 0.3
/** A voice is heard this long before its first word is. */
const BREATH = 0.2
/** In decibels: a song begins where there is anything at all; a voice where it is this much over the room it is in, whose level is what the quiet third of the file has, and no further than this under the loudest of it. */
const NOTHING = -50
const OVER_ROOM = 9
const UNDER_LOUD = 15

/** From how many seconds of the file on there is something to hear. `values`: the waveform, the lowest and the highest of each piece of it. */
export function soundBegins({ values, durationMs }: { values: readonly number[]; durationMs: number }, kind: 'song' | 'voice'): number {
  const pieces = values.length / 2
  // As main cuts it: whole samples a piece, and what is left over is at the end.
  const each = Math.max(1, Math.floor((durationMs * RATE) / 1000 / FINEST)) / RATE
  const loud = Array.from({ length: pieces }, (_, i) => 20 * Math.log10(Math.max(1e-6, -values[2 * i], values[2 * i + 1])))
  const wide = Math.max(1, Math.round(LOOK / each))
  const looks = Array.from({ length: Math.ceil(pieces / wide) }, (_, i) => middleOf(loud.slice(i * wide, (i + 1) * wide)))
  if (looks.length === 0) return 0
  const [room, top] = [share(looks, 0.3), share(looks, 0.95)]
  const from = kind === 'song' ? NOTHING : Math.min(room + OVER_ROOM, top - UNDER_LOUD)
  const first = looks.findIndex((level) => level > from)
  if (first < 0) return 0
  // It may have begun in the half of the look before that was the smaller one.
  let piece = Math.max(0, (first - 1) * wide)
  while (piece < first * wide && Math.min(...loud.slice(piece, piece + 3)) <= from) piece++
  const begins = piece * each - (kind === 'voice' ? BREATH : 0)
  return begins > LEAVES ? begins : 0
}

/** How many seconds of nothing there are at the end of a song's file. */
export const silentTail = ({ values, durationMs }: { values: readonly number[]; durationMs: number }): number => soundBegins({ values: values.map((v) => -v).reverse(), durationMs }, 'song')

function share(all: readonly number[], of: number): number {
  return [...all].sort((a, b) => a - b)[Math.floor(of * (all.length - 1))]
}
const middleOf = (all: readonly number[]): number => share(all, 0.5)
