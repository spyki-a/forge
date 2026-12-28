import { plain } from '../posters/words'
import { secondsToFrames, type Frames } from '../timeline'

/**
 * The words somebody typed for a line of the talk, with the time each is said:
 * a line with more words or fewer than were heard keeps its own
 * (`TalkPick.words`), for nobody knows when each of those was said. Its poster
 * says them, and the captions said the misheard ones beside it (R108). So those
 * that were heard as well keep their time, and the ones between them share the
 * time that lies between, the longer word the more of it.
 */

/** A word, the frames it is said on, and the stretch of the timeline without a gap it is in. */
export interface SaidAt {
  text: string
  at: Frames
  to: Frames
  run: number
}

/** Less time than this for each word and they take a part of the word beside them, in seconds. */
const LEAST = 0.1
/** A rest that is no longer than this is part of the talking. */
const BREATH = 0.1

/** The heard word each typed one is, or -1: as many as there can be, in order, whatever their capitals and marks. */
function heardAs(typed: readonly string[], heard: readonly string[]): number[] {
  const [mine, theirs] = [typed, heard].map((words) => words.map(plain))
  const most = Array.from({ length: mine.length + 1 }, () => new Array<number>(theirs.length + 1).fill(0))
  const same = (i: number, k: number): boolean => mine[i] !== '' && mine[i] === theirs[k]
  for (let i = mine.length - 1; i >= 0; i--) for (let k = theirs.length - 1; k >= 0; k--) most[i][k] = same(i, k) ? most[i + 1][k + 1] + 1 : Math.max(most[i + 1][k], most[i][k + 1])
  let k = 0
  return mine.map((_, i) => {
    while (k < theirs.length && !same(i, k) && most[i][k + 1] === most[i][k]) k++
    return k < theirs.length && same(i, k) ? k++ : -1
  })
}

/** These words over that time by their lengths. None lies over a rest: it is where the most of it would be. */
function shared(texts: readonly string[], over: readonly SaidAt[], breath: Frames): SaidAt[] {
  const parts: { at: Frames; to: Frames; run: number }[] = []
  for (const { at, to, run } of over) {
    const last = parts[parts.length - 1]
    if (last && last.run === run && at - last.to <= breath) last.to = Math.max(last.to, to)
    else parts.push({ at, to, run })
  }
  const time = parts.reduce((sum, p) => sum + p.to - p.at, 0)
  const letters = texts.reduce((sum, text) => sum + text.length, 0)
  let said = 0
  return texts.map((text) => {
    const [from, to] = [(said * time) / letters, ((said += text.length) * time) / letters]
    let best = { much: -1, at: 0, to: 0, run: 0 }
    let before = 0
    for (const part of parts) {
      const [a, b] = [Math.max(from, before), Math.min(to, before + part.to - part.at)]
      if (b - a > best.much) best = { much: b - a, at: part.at + a - before, to: part.at + b - before, run: part.run }
      before += part.to - part.at
    }
    return { text, at: Math.round(best.at), to: Math.round(best.to), run: best.run }
  })
}

/** A line as it was typed. `heard`: its words as they are heard on the timeline, one at the least. */
export function saidTyped(typed: readonly string[], heard: readonly SaidAt[], fps: number): SaidAt[] {
  const [least, breath] = [LEAST, BREATH].map((seconds) => secondsToFrames(seconds, fps))
  const as = heardAs(typed, heard.map((w) => w.text))
  /** Words that are said together, and the time they have. */
  const groups: { texts: string[]; over: SaidAt[]; found: boolean }[] = []
  let k = 0
  for (let i = 0; i <= typed.length; ) {
    let next = i
    while (next < typed.length && as[next] < 0) next++
    const until = next < typed.length ? as[next] : heard.length
    if (next > i) {
      const [before, after] = [heard[k - 1], heard[until]]
      const none = k === until && before && after && before.run === after.run && after.at > before.to
      groups.push({ texts: typed.slice(i, next), over: none ? [{ text: '', at: before.to, to: after.at, run: before.run }] : heard.slice(k, until), found: false })
    }
    if (next < typed.length) groups.push({ texts: [typed[next]], over: [heard[until]], found: true })
    k = until + 1
    i = next + 1
  }
  const out: typeof groups = []
  /** Typed at the front with no time of their own: the first that was heard gives them of its. */
  let front: (typeof groups)[number] | null = null
  for (const group of groups) {
    const time = group.over.reduce((sum, w) => sum + w.to - w.at, 0)
    const last = out[out.length - 1]
    if (!group.found && time < group.texts.length * least && groups.length > 1) {
      if (last) Object.assign(last, { texts: [...last.texts, ...group.texts], over: [...last.over, ...group.over] })
      else front = group
    } else {
      out.push(front ? { ...group, texts: [...front.texts, ...group.texts], over: [...front.over, ...group.over] } : { ...group })
      front = null
    }
  }
  return out.flatMap(({ texts, over }) => shared(texts, over, breath))
}
