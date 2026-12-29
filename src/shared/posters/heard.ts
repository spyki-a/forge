import { captionFrameAt, captionPlayedWindowMs } from '../captions/placement'
import { HEARD_MS, inPause, wordsBetween } from '../captions/quiet'
import { claimTokens, CLAUSE_BREAK, numberSpansHeld } from '../director/claims'
import { clipEnd, type Clip, type Frames } from '../timeline'
import { endsSentence, type Transcript } from '../transcript'
import type { Said } from './types'
import { joinsOthers, wordsOf } from './words'

/**
 * Where the typed lines are said in a recording.
 *
 * The recording is somebody talking: they say a line in other words, begin it
 * again, say it twice, leave one out, and talk between two of them; and the
 * transcriber writes 40 where forty was typed. So the lines are laid along the
 * recording as a whole, in their order, by the words that say something, and
 * where the same can be had twice the first is taken. The typed words are
 * never changed by it.
 */

/** A word of the recordings, where it is heard on the timeline. */
export interface HeardWord {
  text: string
  at: Frames
  to: Frames
  /** Which word of which file it is (`Word.index`): a line keeps its own by it. */
  asset: string
  index: number
  /** Where it is in that file, in milliseconds: a silence that was cut out of the timeline is still between two words here. */
  fromMs: number
  toMs: number
  /** The transcriber doubted it: marked where it is shown, and no big word while the line has another. */
  unsure?: true
}

/** Under this the transcript panel underlines a word too. */
const UNSURE = 0.5

/** The words of these clips in the order they are heard, however a take was cut, moved or sped up. `pauses`: what the press cut out of the files (`TalkList.pauses`). */
export function wordsHeard(clips: readonly Clip[], transcripts: Readonly<Record<string, Transcript>>, fps: number, pauses?: readonly Said[]): HeardWord[] {
  const out: HeardWord[] = []
  const plays = clips.map((clip) => ({ of: clip.assetId, ...captionPlayedWindowMs(clip, fps) }))
  for (const [i, clip] of clips.entries()) {
    const { startMs, endMs } = plays[i]
    const transcript = transcripts[clip.assetId]
    if (!transcript) continue
    for (const { text, index, startMs: from, endMs: to, confidence } of wordsBetween(transcript, startMs, endMs)) {
      // By its middle: a take cut inside a word has that word in two pieces, and it is said once.
      const middle = (from + to) / 2
      if (middle < startMs || middle >= endMs) {
        if (plays.some((p) => p.of === clip.assetId && middle >= p.startMs && middle < p.endMs)) continue
        if (inPause(pauses, clip.assetId, middle)) {
          /*
           * A transcriber lets the last word before a silence last into it, and
           * the first one after it begin in it. Where that was cut out neither
           * has a middle, and it is said, once, in the piece with the most of
           * it: the other has only what was left of the pause. In the last one
           * with enough of it a third of the words before a pause came up to
           * .8 s late.
           */
          const part = (p: { startMs: number; endMs: number }): number => Math.min(to, p.endMs) - Math.max(from, p.startMs)
          const own = part(plays[i])
          if (own < HEARD_MS || plays.some((p) => p.of === clip.assetId && (part(p) > own || (part(p) === own && p.startMs > startMs)))) continue
          // At any other cut only the first one: a recording begun a breath before the voice (head.ts) had lost it. Where a pause then went out of what is left of that word it is still said once.
        } else if (middle >= startMs || to - startMs < HEARD_MS || (inPause(pauses, clip.assetId, startMs - 1) && plays.some((p) => p.of === clip.assetId && p.startMs > middle && p.startMs < startMs))) continue
      }
      const at = captionFrameAt(clip, Math.max(from, startMs), fps)
      if (at !== null && at < clipEnd(clip)) out.push({ text, asset: clip.assetId, index, fromMs: from, toMs: to, at, to: Math.max(at + 1, captionFrameAt(clip, to, fps) ?? at), ...(confidence !== null && confidence < UNSURE ? { unsure: true as const } : {}) })
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/** A line's place among the heard words. */
export interface LineHeard {
  /** The word it begins with, and the last one of it. */
  from: number
  to: number
  /** The first of its big words. */
  big: number
}

/* ------------------------------------------------------- words as they are compared */

interface Token {
  key: string
  /** The word it is of by its place, and the last one of a number said in several. */
  word: number
  end: number
}

/** Accents over Latin letters, the dot under a Hindi one, and the joiners nobody sees: one speaker's café is another's cafe. */
const MARKS = /[\u0300-\u036f\u093c\u200c\u200d]/g
/** हूँ and हूं are one word. */
const NASAL = /\u0901/g
/** 2am, 10x: the number and what is counted, but not 4k, which is one number. */
const COUNTED = /(\p{Nd})(?=\p{L})(?!(?:k|m|mn|b|bn)(?!\p{L}))/giu
const HUN = '\u0939\u0942\u0902'
const keyOf = (token: string): string => token.normalize('NFD').replace(MARKS, '').replace(NASAL, '\u0902').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]/gu, '')

/** Longer than any word somebody says. */
const LONGEST = 60

/** Words as they are compared: small, without marks, and a number by what it counts, said or written. */
function tokensOf(words: readonly string[]): Token[] {
  const raw = words.flatMap((text, word) =>
    text.slice(0, LONGEST).replace(COUNTED, '$1 ').split(/[\s\u2013\u2014/]+|(?<=\p{L})-(?=\p{L})/u).filter(Boolean).flatMap((part) => claimTokens(part).map((token) => ({ token, word })))
  )
  const numbers = new Map(numberSpansHeld(raw.map(({ token }) => token)).map((n) => [n.from, n]))
  const out: Token[] = []
  for (let i = 0; i < raw.length; i++) {
    const number = numbers.get(i)
    if (number) {
      out.push({ key: `#${number.value.n}`, word: raw[number.at].word, end: raw[number.end - 1].word })
      i = number.end - 1
      continue
    }
    const key = raw[i].token === CLAUSE_BREAK ? '' : keyOf(raw[i].token)
    if (key) out.push({ key, word: raw[i].word, end: raw[i].word })
  }
  return out
}

/** Two that the others write as one, made one: "book shop" where bookshop was typed. */
function joinedAs(tokens: readonly Token[], others: ReadonlySet<string>): Token[] {
  const out: Token[] = []
  for (let i = 0; i < tokens.length; i++) {
    const [a, b] = [tokens[i], tokens[i + 1]]
    if (b && others.has(a.key + b.key) && !others.has(a.key)) {
      out.push({ key: a.key + b.key, word: a.word, end: b.word })
      i++
    } else out.push(a)
  }
  return out
}

/* ------------------------------------------------------------ the lines along the words */

/** What a word that is found is worth, in hundredths: one that says something, one that only joins others, and one in another form. */
const SAYS = 100
const JOINS = 25
const OTHER_FORM = 0.7
/** Less for each word that was said between two of a line: "the light" is that light, and not any "the". */
const APART = 6

/** Another form of a word: "opened" for "opening", a Telugu verb with another ending. */
function alike(a: string, b: string): boolean {
  const most = Math.max(a.length, b.length)
  let n = 0
  while (n < a.length && a[n] === b[n]) n++
  return n >= 4 && n >= most * 0.6 && !a.startsWith('#')
}

/** "One" is said everywhere too: this one, no one. */
const worth = (key: string): number => (joinsOthers(key) || key === HUN || key === '#1' ? JOINS : SAYS)

/** The table holds this many places: a talk of three hours and thirty lines. */
const MOST_PLACES = 12_000_000
const MOST_IN_LINE = 60

/** Which heard token each typed one is, or -1: together as many as there can be, in order, and the first of two that are as good. */
function matched(typed: readonly (Token & { line: number })[], heard: readonly Token[]): Int32Array {
  const [n, m] = [typed.length, Math.min(heard.length, Math.floor(MOST_PLACES / Math.max(1, typed.length)))]
  const found = new Int32Array(n).fill(-1)
  if (n === 0 || m === 0) return found
  // Compared once for each two words there are, and not at each place.
  const kinds = new Map<string, number>()
  const kind = heard.slice(0, m).map(({ key }) => kinds.get(key) ?? (kinds.set(key, kinds.size), kinds.size - 1))
  const rows = new Map<string, Int32Array>()
  const rowOf = (key: string): Int32Array => {
    const had = rows.get(key)
    if (had) return had
    const row = new Int32Array(kinds.size)
    for (const [other, at] of kinds) row[at] = other === key ? worth(key) : alike(key, other) ? Math.round(worth(key) * OTHER_FORM) : 0
    rows.set(key, row)
    return row
  }
  const wide = m + 1
  /** What is lost by a heard word that is passed over, with this many typed ones behind it: nothing between two lines. */
  const apart = (i: number): number => (i > 0 && i < n && typed[i].line === typed[i - 1].line ? APART : 0)
  const best = new Int32Array((n + 1) * wide)
  for (let i = 1; i <= n; i++) {
    const row = rowOf(typed[i - 1].key)
    const less = apart(i)
    for (let j = 1, at = i * wide + 1; j <= m; j++, at++) {
      const is = row[kind[j - 1]]
      best[at] = Math.max(best[at - wide], best[at - 1] - less, is > 0 ? best[at - wide - 1] + is : 0)
    }
  }
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const at = i * wide + j
    if (best[at] === best[at - 1] - apart(i)) j--
    else if (best[at] === best[at - wide]) i--
    else found[--i] = --j
  }
  return found
}

/** A pause this long, in seconds, and somebody begins anew. */
const PAUSE = 0.35
/** A line that was begun, broken off and said again: no longer before than this. */
const BEGUN_BEFORE = 8
/** What is said on from the first or the last word that was found, and is of that line still. */
const RUNS_ON = 3

/**
 * Where each line is said, or null for one that is not: under a third of its
 * words that say something were heard, or in a line of nothing but small words
 * under half of them. `bigs`: each line's big words.
 */
export function linesHeard(lines: readonly string[], bigs: readonly ({ from: number; count: number } | null)[], words: readonly HeardWord[], fps: number): (LineHeard | null)[] {
  const said = tokensOf(words.map((w) => w.text))
  const own = lines.map((line) => tokensOf(wordsOf(line).slice(0, MOST_IN_LINE)))
  const heard = joinedAs(said, new Set(own.flat().map((t) => t.key)))
  const keys = new Set(heard.map((t) => t.key))
  const typed = own.flatMap((tokens, line) => joinedAs(tokens, keys).map((t) => ({ ...t, line })))
  const found = matched(typed, heard)

  const out: (LineHeard | null)[] = lines.map(() => null)
  /** The last word of the lines before. */
  let before = -1
  for (let line = 0, at = 0; line < lines.length; line++) {
    const from = at
    while (at < typed.length && typed[at].line === line) at++
    const mine = typed.slice(from, at)
    const places = [...found.slice(from, at)]
    const says = mine.map((t) => worth(t.key) === SAYS)
    const some = says.includes(true)
    const share = places.filter((p, i) => p >= 0 && (says[i] || !some)).length / Math.max(1, some ? says.filter(Boolean).length : 1.5 * mine.length)
    if (share < 1 / 3 - 1e-9 || !places.some((p) => p >= 0)) continue
    const first = places.findIndex((p) => p >= 0)
    const last = places.findLastIndex((p) => p >= 0)
    const begins = begun(mine, places[first], first, new Set(mine.flatMap((t, i) => (says[i] && places[i] < 0 ? [t.key] : []))))
    const big = bigs[line]
    const bigAt = big ? sayingOf(mine, places, big, begins) : places[first]
    out[line] = { from: heard[begins].word, to: heard[places[last]].end, big: heard[bigAt].word }
    before = places[last]
  }
  return out

  /** Two heard words with a pause between them, or the end of a sentence. */
  function apart(a: number, b: number): boolean {
    const [x, y] = [words[heard[a].word], words[heard[b].word]]
    return x !== y && (y.at - x.to >= PAUSE * fps || endsSentence(x.text))
  }

  /** The place a line begins at, when its word `nth` is the first that was found, at `place`. `left`: its words that were not. */
  function begun(mine: readonly Token[], place: number, nth: number, left: ReadonlySet<string>): number {
    const near = (p: number, seconds: number): boolean => words[heard[place].word].at - words[heard[p].word].at <= seconds * fps
    /** Where the sentence began that it was found in. */
    let p = place
    while (p - 1 > before && !apart(p - 1, p) && near(p - 1, RUNS_ON)) p--
    // It was said otherwise at its beginning, or in another order. Where the last line ends in that same sentence nothing says, so only as many words as were typed.
    const turned = heard.findIndex((t, at) => at >= p && at < place && left.has(t.key))
    let from = place
    if (nth > 0 || turned >= 0) from = p === 0 || apart(p - 1, p) ? p : Math.max(p, Math.min(place - nth, turned < 0 ? place : turned))
    // Begun, broken off and said again: it is there from the first of these on. Told by its first words up to one that says something, two at least.
    const saying = mine.findIndex((t) => worth(t.key) === SAYS)
    const opens = mine.slice(0, saying < 0 ? 3 : 1 + Math.min(3, Math.max(1, saying))).map((t) => t.key)
    for (let p = before + 1; p < from; p++) if (near(p, BEGUN_BEFORE) && opens.every((key, i) => heard[p + i]?.key === key)) return p
    return from
  }

  /** The place where a line's big words are said. */
  function sayingOf(mine: readonly Token[], places: readonly number[], big: { from: number; count: number }, begins: number): number {
    const at = Math.max(0, mine.findIndex((t) => t.word >= big.from))
    const till = mine.findLastIndex((t) => t.word < big.from + big.count)
    const [first, last] = [places.find((p) => p >= 0)!, places.findLast((p) => p >= 0)!]
    const saidIn = (from: number, to: number): number => heard.findIndex((t, p) => p >= from && p < to && t.key === mine[at].key)
    // Said already in the beginning that was broken off.
    const early = worth(mine[at].key) === SAYS ? saidIn(begins, first) : -1
    if (early >= 0) return early
    for (let i = at; i <= till; i++) if (places[i] >= 0) return places[i]
    // Said in another order than it was typed, in this sentence.
    let ends = last
    while (ends - last < 3 && ends + 1 < heard.length && !apart(ends, ends + 1)) ends++
    const moved = saidIn(begins, ends + 1)
    if (moved >= 0) return moved
    // In other words: as far between the found ones round it as it stands in the line.
    const left = places.findLastIndex((p, i) => p >= 0 && i < at)
    const right = places.findIndex((p, i) => p >= 0 && i > at)
    if (left < 0) return Math.max(begins, places[right] - (right - at))
    if (right < 0) return Math.min(ends, places[left] + 1)
    const between = places[right] - places[left] - 1
    return between === 0 ? places[right] : places[left] + 1 + Math.min(between - 1, Math.floor(((at - left - 1) * between) / (right - left - 1)))
  }
}

/**
 * A line in the words somebody typed for it, after the talk was cut: without
 * those that were typed for a word that is gone, and with what is said again as
 * it was heard. What was typed for no word of its own is there while one beside
 * it is.
 */
export function typedNow(line: string, was: readonly HeardWord[], now: readonly HeardWord[]): string {
  const typed = wordsOf(line)
  const own = tokensOf(typed)
  const heard = joinedAs(tokensOf(was.map((w) => w.text)), new Set(own.map((t) => t.key)))
  const mine = joinedAs(own, new Set(heard.map((t) => t.key)))
  /** Typed words, by their places, and those that were heard as them. */
  const groups: { typed: number[]; heard: number[] }[] = []
  let [t, h] = [0, 0]
  const together = (toTyped: number, toHeard: number): void => {
    const group = { typed: [] as number[], heard: [] as number[] }
    while (t < toTyped) group.typed.push(t++)
    while (h < toHeard) group.heard.push(h++)
    if (group.typed.length + group.heard.length > 0) groups.push(group)
  }
  /** Between two that were found one for one, as far as they go. */
  const between = (toTyped: number, toHeard: number): void => {
    while (t < toTyped - 1 && h < toHeard) together(t + 1, h + 1)
    together(h < toHeard ? toTyped : t, toHeard)
    together(toTyped, toHeard)
  }
  matched(mine.map((token) => ({ ...token, line: 0 })), heard).forEach((at, i) => {
    if (at < 0) return
    between(mine[i].word, heard[at].word)
    together(mine[i].end + 1, heard[at].end + 1)
  })
  between(typed.length, was.length)

  const keyOf = (w: HeardWord): string => `${w.asset} ${w.index}`
  const [had, here] = [was, now].map((words) => new Set(words.map(keyOf)))
  const out: { at: number; text: string }[] = now.flatMap((w) => (had.has(keyOf(w)) ? [] : [{ at: w.fromMs, text: w.text.trim() }]))
  const said = groups.map((g) => (g.heard.length > 0 ? g.heard.some((k) => here.has(keyOf(was[k]))) : null))
  let at = -1
  groups.forEach((group, i) => {
    // Just before the next one: what is said again between two of them comes first.
    if (group.heard.length > 0) at = was[group.heard[0]].fromMs
    else if (groups[i + 1]) at = was[groups[i + 1].heard[0]].fromMs - 0.5
    if (said[i] ?? (said[i - 1] || said[i + 1])) for (const k of group.typed) out.push({ at, text: typed[k] })
  })
  return (out.length > 0 ? out.sort((a, b) => a.at - b.at).map((w) => w.text) : now.map((w) => w.text.trim())).join(' ')
}

/** So much of what a line says has to be there for it to be that line. */
const MOST_OF_IT = 0.6

/** Which of the lines that are not heard in their turn (`linesHeard`) are said in another place, where no other line is: somebody typed them in another order than they spoke. */
export function saidElsewhere(lines: readonly string[], said: readonly (LineHeard | null)[], words: readonly HeardWord[]): boolean[] {
  if (said.every((s) => s !== null)) return lines.map(() => false)
  const free = tokensOf(words.map((w) => w.text)).filter((t) => !said.some((s) => s && t.word >= s.from && t.word <= s.to))
  return lines.map((line, i) => {
    if (said[i]) return false
    const mine = tokensOf(wordsOf(line).slice(0, MOST_IN_LINE)).filter((t) => worth(t.key) === SAYS)
    const places = [...matched(mine.map((t) => ({ ...t, line: 0 })), free)].filter((p) => p >= 0).map((p) => free[p].word)
    return places.length > 0 && places.length >= mine.length * MOST_OF_IT && places[places.length - 1] - places[0] < 2 * wordsOf(line).length
  })
}
