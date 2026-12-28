import type { Frames } from '../timeline'
import type { HeardWord } from './heard'
import { endsSentence, splitWords, wordsOf } from './words'

/** A line that was said, by its place among the heard words: the first of it, and the last. */
export interface SpokenLine {
  text: string
  from: number
  to: number
}

/** A few letters more than a typed line has (LINE_ROOM): nobody sees the line whole before its poster, and a short opening was a line by itself for five letters. */
const SPOKEN_ROOM = 64

/** About how long a word is said. A number is said in several: "$2,500" in four, and its noughts in fewer than the rest of it. */
export const usualSeconds = (text: string): number => {
  const count = (what: RegExp): number => text.match(what)?.length ?? 0
  return /\p{N}/u.test(text) ? 0.3 * count(/[1-9]/g) + 0.12 * count(/0/g) + 0.35 * count(/[₹$€£%]/g) + 0.1 : 0.16 + 0.075 * count(/[\p{L}\p{N}]/gu)
}

/** How long somebody was silent before this word, in seconds of the recording: on the timeline the silence may have been cut out. Where the words came without marks a transcriber has no silence between them: it lets each begin where the last one ended, and "last" is a second long. */
export function restBefore(words: readonly HeardWord[], i: number): number {
  if (i === 0) return 0
  const [before, word] = [words[i - 1], words[i]]
  return Math.max(0, (word.fromMs - before.toMs) / 1000, (word.toMs - word.fromMs) / 1000 - usualSeconds(word.text))
}
/** Whether the recording goes on from one word to the next: not into another file, nor back to what was said before (a second take). */
const goesOn = (before: HeardWord, word: HeardWord): boolean => word.asset === before.asset && word.fromMs >= before.fromMs && restBefore([before, word], 1) < LONG_REST
/** After so many seconds of silence, or that much cut away, something else begins. */
const LONG_REST = 4
/** Somebody who rests this long in the middle of a sentence has ended something. */
const A_BREATH = 0.5

/** Where a word itself is heard, without that silence. */
export const opensAt = (word: HeardWord, fps: number): Frames => Math.max(word.at, Math.round(word.to - usualSeconds(word.text) * fps))

/** Whether something ends between a word and the next one: by its mark, by a rest, or because the recording is another. */
const parted = (words: readonly HeardWord[], i: number): boolean =>
  i < 0 || i + 1 >= words.length || !goesOn(words[i], words[i + 1]) || restBefore(words, i + 1) >= A_BREATH || endsSentence(words[i].text, words[i + 1].text, false)
/** What people say before they begin. "So" and "well" are that before a comma or another of these, and else a word of the sentence: "So here is what I do." */
const AHEM = /^(?:u+h*m+|u+h+|e+r+m*|h+m+|ah|okay|ok)[,.…]*$|^(?:so|well|like|yeah|right|now|and|but),$/iu
const MAYBE_AHEM = /^(?:so|well|like|yeah|right|now|and|but)$/iu
/** How many of the words from here on are only that. */
function ahems(words: readonly HeardWord[], from: number, to: number): number {
  let at = from
  while (at <= to && (AHEM.test(words[at].text.trim()) || (MAYBE_AHEM.test(words[at].text.trim()) && (at > from || (at < to && AHEM.test(words[at + 1].text.trim())))))) at++
  return at - from
}
/** Whether a line begins a sentence, and whether it ends one. What came before it and was not worth a word is no beginning. */
export function wholeOf(words: readonly HeardWord[], from: number, to: number): { opens: boolean; ends: boolean } {
  let begins = from
  for (let at = from; at > 0 && from - at < 4 && !parted(words, at - 1); ) if (ahems(words, --at, from - 1) === from - at) begins = at
  return { opens: parted(words, begins - 1), ends: parted(words, to) }
}

/** What was said, a line for each thing that was: a sentence, and a long one cut where somebody took a breath or before its small words. No line goes from one recording into another. */
export function spokenLines(words: readonly HeardWord[]): SpokenLine[] {
  const out: SpokenLine[] = []
  const say = (from: number, to: number): void => {
    // A word of the transcriber's may hold a space, and it is one word of the recording all the same.
    const own = words.slice(from, to + 1)
    const nth = own.flatMap((word, i) => wordsOf(word.text).map(() => from + i))
    const rests = own.flatMap((word, i) => wordsOf(word.text).map((_, k) => (k === 0 && i > 0 ? restBefore(words, from + i) : 0)))
    let at = 0
    for (const { text } of splitWords(own.map((w) => w.text.trim()).join(' '), SPOKEN_ROOM, rests)) {
      const count = wordsOf(text).length
      const [first, last] = [nth[at], nth[at + count - 1]]
      at += count
      // A poster that opens with "um" is one nobody would post, and one of nothing else is no line. Not one word of the transcriber's is halved by it.
      const lead = ahems(words, first, last)
      if (lead === 0) out.push({ text, from: first, to: last })
      else if (first + lead <= last) out.push({ text: words.slice(first + lead, last + 1).map((w) => w.text.trim()).join(' '), from: first + lead, to: last })
    }
  }
  let from = 0
  words.forEach((word, i) => {
    const next = words[i + 1]
    if (next && goesOn(word, next) && !endsSentence(word.text, next.text, i === from)) return
    if (words.slice(from, i + 1).some((w) => /[\p{L}\p{N}]/u.test(w.text))) say(from, i)
    from = i + 1
  })
  return out
}
