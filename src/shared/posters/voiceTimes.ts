import type { Frames } from '../timeline'
import { linesHeard, saidElsewhere, type HeardWord } from './heard'
import { LANDS_SECONDS } from './songTimes'
import { LAST_HOLDS, LEAST_SECONDS, lineSeconds, type PosterSpan, type TimedLine } from './times'

/**
 * Posters that change when each line is said: where the recording stands on
 * the timeline, wherever that is. A poster begins a moment before its first
 * word and is there until the next one's, and its big word lands as it is
 * heard. A line that is not in the recording is said to be missing, and has
 * its place between its neighbours by length.
 */

/** The eye needs a moment to follow the cut: on the word itself the poster comes late. */
const BEFORE_SECONDS = 0.1
/** A recording that begins this little before the first word has the poster from its beginning, and one that ends this little after the last poster has it to its end: a film that is black for a second is broken. */
const OPENS_SECONDS = 2
/** The big word is there at least this long, though it be the last one said before the next line. */
const SEEN_SECONDS = 0.5
/** With the poster already there it comes this many frames after the cut at the soonest, at 30 a second. */
const SOONEST = 3
/** A line that is not heard is there at least this long, where its neighbours leave room. */
const BESIDE_SECONDS = 0.8

export interface VoiceTimes {
  spans: PosterSpan[]
  /** Whether each line is in the recording. */
  heard: boolean[]
  /** Whether one that is not in its turn is said in another place of it. */
  elsewhere: boolean[]
}

/** When each line is said. `takes`: the clips of the recording. Null: not one line is in it. */
export function voiceTimes(lines: readonly TimedLine[], words: readonly HeardWord[], takes: readonly { start: Frames; end: Frames }[], fps: number): VoiceTimes | null {
  const typed = lines.map(({ line }) => line)
  const said = linesHeard(typed, lines.map(({ big }) => big ?? null), words, fps)
  const frames = (seconds: number): Frames => Math.round(seconds * fps)
  const first = said.findIndex((s) => s !== null)
  if (first < 0) return null
  const [least, before] = [frames(BESIDE_SECONDS), frames(BEFORE_SECONDS)]
  const begins = takes.map((take) => take.start)
  const wants = (i: number): Frames => frames(lineSeconds(lines[i].line))

  /** Where each poster begins, and at the last place where the last one ends. */
  const cuts: Frames[] = []
  /** Divides what lies between two cuts among the lines from `i` on, by how long each asks for. */
  const share = (i: number, n: number, from: Frames, to: Frames): void => {
    const all = Array.from({ length: n }, (_, k) => wants(i + k)).reduce((a, b) => a + b, 0)
    for (let k = 0, sum = 0; k < n; k++) {
      cuts[i + k] = from + Math.round(((to - from) * sum) / all)
      sum += wants(i + k)
    }
  }

  let last = -1
  said.forEach((s, i) => {
    if (!s) return
    const opens = Math.max(0, words[s.from].at - before)
    if (last < 0) {
      const from = Math.min(opens, ...begins.filter((at) => at <= opens && opens - at < frames(OPENS_SECONDS)))
      if (i === 0) cuts[0] = from
      else {
        // Lines before the first that is heard: right before it, but not before the recording. Without room there it waits for them.
        const room = Math.min(...begins, opens)
        const start = Math.max(room, opens - Array.from({ length: i }, (_, k) => wants(k)).reduce((a, b) => a + b, 0))
        cuts[i] = Math.max(opens, start + i * least)
        share(0, i, start, cuts[i])
      }
    } else {
      cuts[i] = Math.max(cuts[last] + least / 2, opens)
      missing(last, i)
    }
    last = i
  })

  const end = said[last]!
  const spoken = Math.max(words[end.to].to, words[end.big].at)
  if (last === lines.length - 1) cuts.push(Math.max(cuts[last] + frames(LEAST_SECONDS), spoken + frames(LAST_HOLDS)))
  else {
    let at = Math.max(cuts[last] + wants(last), spoken + before)
    for (let i = last + 1; i < lines.length; i++) {
      cuts[i] = at
      at += wants(i)
    }
    cuts.push(at + frames(LAST_HOLDS))
  }
  const ends = cuts[lines.length]
  cuts[lines.length] = Math.max(ends, ...takes.map((take) => take.end).filter((at) => at - ends < frames(OPENS_SECONDS)))

  const spans = lines.map((line, i): PosterSpan => {
    const start = Math.round(cuts[i])
    const duration = Math.max(1, Math.round(cuts[i + 1]) - start)
    const s = said[i]
    if (!s || line.alone) return { start, duration }
    const lands = words[s.big].at - start - frames(LANDS_SECONDS)
    return { start, duration, bigAt: Math.max(Math.min(frames(SOONEST / 30), Math.floor(duration / 3)), Math.min(lands, duration - frames(SEEN_SECONDS))) }
  })
  return { spans, heard: said.map((s) => s !== null), elsewhere: saidElsewhere(typed, said, words) }

  /** The lines between two that are heard: after the first is said, by length, and where that leaves no room it gives them some of its own. */
  function missing(a: number, b: number): void {
    const n = b - a - 1
    if (n === 0) return
    const [from, to] = [cuts[a], cuts[b]]
    const all = Array.from({ length: n + 1 }, (_, k) => wants(a + k)).reduce((x, y) => x + y, 0)
    // Counted from its first word: the first poster may be there two seconds before that, and was gone again when it was said.
    const opens = Math.max(from, words[said[a]!.from].at - before)
    const latest = Math.max(opens + (to - opens) / (n + 1), to - n * least)
    const at = Math.min(latest, Math.max(from + ((to - from) * wants(a)) / all, words[said[a]!.to].to))
    share(a + 1, n, Math.round(at), to)
  }
}
