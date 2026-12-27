import type { HeardWord } from './heard'
import { endsSentence, MOST_TYPED, splitWords } from './words'

/**
 * What was said in a recording, as lines for the box: somebody who has spoken
 * their words does not type them again. A spoken sentence is a line, a long
 * one is cut as `Divide it` cuts it without an AI model, and not one word is
 * another than was heard.
 *
 * A pause cuts nothing: in the first recording this was made for "I ... spent"
 * was two and a half seconds, and from one sentence to the next there was one.
 * Only where the words came without a mark at their end is there nothing else
 * to go by.
 */

/** Longer than a sentence: these many words with no end among them came without marks. */
const NO_SENTENCE = 24
/** A pause, in seconds, that is one there. */
const PAUSE = 0.7

export function linesSaid(words: readonly HeardWord[], fps: number): string[] {
  const sentences: HeardWord[][] = [[]]
  words.forEach((word, i) => {
    const now = sentences[sentences.length - 1]
    now.push(word)
    if (i < words.length - 1 && endsSentence(word.text, words[i + 1].text, now.length === 1)) sentences.push([])
  })
  const spoken = sentences.flatMap((sentence) => {
    if (sentence.length <= NO_SENTENCE) return [sentence]
    const runs: HeardWord[][] = [[]]
    sentence.forEach((word, i) => {
      if (i > 0 && word.at - sentence[i - 1].to >= PAUSE * fps) runs.push([])
      runs[runs.length - 1].push(word)
    })
    return runs
  })
  return spoken.flatMap((run) => splitWords(run.map((word) => word.text.trim()).join(' ')).map((line) => line.text))
}

/** As much of them as the box holds, whole lines. */
export function boxOf(lines: readonly string[]): string {
  let text = ''
  for (const line of lines) {
    if (text.length + line.length + 1 > MOST_TYPED) break
    text += text === '' ? line : `\n${line}`
  }
  return text
}
