import type { TextSpec, WordColour } from '../timeline'
import { isSixDigitColour } from './cardColour'

/**
 * Words in a colour of their own: the one door the list passes, and the rules
 * that keep a colour on its word while the words around it change.
 *
 * A word is counted as `TextSpec.highlight.word` counts it: from nought over
 * the whole content, whatever the rows. That number is the only thing stored,
 * so it moves whenever the words before it do.
 */

/** Read of a list and drawn as chips; the rest is a file's own idea of a card. */
const ENTRIES = 1000
const LAST_WORD = 9999

/** The first colour a card's word is given: the yellow of a caption's lit word. */
const FIRST_COLOUR = '#ffd400'

/** The words as the painter counts them (textPaint.ts splits each paragraph at the same whitespace). */
const wordsOf = (content: string): string[] => content.split(/\s+/).filter(Boolean)

/** The list a value describes, in order and rebuilt from its two known keys, or undefined when it holds no word's colour. The first entry for a word wins. */
export function wordColours(value: unknown): WordColour[] | undefined {
  if (!Array.isArray(value)) return undefined
  const kept = new Map<number, string>()
  for (const entry of value.slice(0, ENTRIES)) {
    const { word, color } = (entry ?? {}) as Record<string, unknown>
    if (!Number.isInteger(word) || (word as number) < 0 || (word as number) > LAST_WORD || !isSixDigitColour(color)) continue
    if (!kept.has(word as number)) kept.set(word as number, color)
  }
  return listOf(kept)
}

const listOf = (colours: ReadonlyMap<number, string>): WordColour[] | undefined =>
  colours.size === 0 ? undefined : [...colours].sort(([a], [b]) => a - b).map(([word, color]) => ({ word, color }))

type Coloured = Pick<TextSpec, 'wordColors' | 'highlight'>

/**
 * The card's words in order, each with its colour when it has one: its own,
 * else the one the Director picked it out with. A picked colour comes from a
 * file as any text at all; one that a colour well could not show is the yellow.
 */
export function wordsOnCard(spec: Coloured & Pick<TextSpec, 'content'>): { text: string; color?: string }[] {
  const colours = new Map<number, string>()
  const { word: picked, color } = spec.highlight ?? { word: -1 }
  if (color !== undefined) colours.set(picked, isSixDigitColour(color) ? color : FIRST_COLOUR)
  for (const own of spec.wordColors ?? []) colours.set(own.word, own.color)
  return wordsOf(spec.content).map((text, word) => {
    const own = colours.get(word)
    return own === undefined ? { text } : { text, color: own }
  })
}

/** What to write to give a word a colour, or with null to take it off: the Director's picked word is then picked no more. */
export function withWordColour(spec: Coloured, word: number, color: string | null): Coloured {
  const colours = new Map((spec.wordColors ?? []).map((entry) => [entry.word, entry.color]))
  if (color === null) colours.delete(word)
  else colours.set(word, color)
  return {
    wordColors: listOf(colours),
    ...(color === null && spec.highlight?.word === word ? { highlight: undefined } : {})
  }
}

/** The colour the next word gets: the last one in use on the card, so three words are three clicks. */
export function newWordColour(spec: Coloured & Pick<TextSpec, 'content'>): string {
  return wordsOnCard(spec).findLast((word) => word.color !== undefined)?.color ?? FIRST_COLOUR
}

/* ------------------------------------------------ which word is which, after */

const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu

/** A word as it is compared: small letters and a comma after it change nothing. One with no letter in it (an emoji, a dash) is itself. */
const plain = (word: string): string => (/[\p{L}\p{N}]/u.test(word) ? word.normalize('NFC').toLowerCase().replace(EDGES, '') : word)

/** The stretch of the new words that was written in: before it and behind it they are the old ones, letter for letter. */
type Stretch = readonly [start: number, end: number]

/** What one write changed: the old words from `start` to `oldEnd` are the new ones from `start` to `newEnd`. */
function changed(was: string, content: string): { start: number; oldEnd: number; newEnd: number } {
  let start = 0
  const shorter = Math.min(was.length, content.length)
  while (start < shorter && was[start] === content[start]) start++
  let same = 0
  while (same < shorter - start && was[was.length - 1 - same] === content[content.length - 1 - same]) same++
  const [oldEnd, newEnd] = [was.length - same, content.length - same]

  // A whole word put in or taken out in one go beside its like: it could have been either of the two, so both have changed.
  const length = Math.abs(newEnd - oldEnd)
  if (length > 1 && Math.min(oldEnd, newEnd) === start) {
    const longer = newEnd > oldEnd ? content : was
    let back = 0
    while (back < start && longer[start - 1 - back] === longer[start + length - 1 - back]) back++
    if (back >= length - 1) start -= back
  }
  return { start, oldEnd, newEnd }
}

const stretchOf = (before: string, after: string): Stretch => {
  const { start, newEnd } = changed(before, after)
  return [start, newEnd]
}

/**
 * The most pairs of words that are all compared. Past it what was written in
 * is another text, so that a book pasted over a book cannot hold up the next
 * key: 20,000 words take 11 ms.
 */
const PAIRS = 40_000

/**
 * Where marks on the words of `before` stand in `after`: each word of `after`
 * with the mark it now carries. `weighty` are the words that carry any mark.
 *
 * The words outside the stretch that was written in are the same words. Only
 * what lies in it is compared by its spelling: compared with the whole card,
 * the second NO of NO NO EXCUSES retyped as MORE gave its colour to the first.
 *
 * There the longest run of common words in order keeps its marks; of two
 * equally long, the one that keeps more of them. What was typed in place of a
 * marked word takes its mark: word for word when as many came as went, all of
 * them when the words that went were marked alike, and the first mark among
 * them when they were joined into one.
 */
function moveMarks(before: string, after: string, weighty: ReadonlySet<number>, stretch: Stretch): (marks: ReadonlyMap<number, string>) => Map<number, string> {
  const old = wordsOf(before)
  const now = wordsOf(after)
  const a = old.map(plain)
  const b = now.map(plain)
  /*
   * The words before the stretch and behind it, and one it only reaches into
   * when that is spelt as it was. Behind it first: GO typed in front of GO
   * begins with the old word's letter, and what is left of that word is its end.
   */
  let tail = wordsOf(after.slice(stretch[1])).length
  if (tail > 0 && a[a.length - tail] !== b[b.length - tail]) tail--
  let lead = Math.min(wordsOf(after.slice(0, stretch[0])).length, a.length - tail, b.length - tail)
  if (lead > 0 && a[lead - 1] !== b[lead - 1]) lead--
  const rows = a.length - lead - tail
  const cols = b.length - lead - tail
  /** Word of `after` to the same word of `before`. */
  const same = new Map<number, number>()
  for (let i = 0; i < lead; i++) same.set(i, i)
  for (let i = 1; i <= tail; i++) same.set(b.length - i, a.length - i)
  if (rows * cols <= PAIRS) {
    const wide = cols + 1
    const best = new Float64Array((rows + 1) * wide)
    // One a word, and a little more for a marked one, and less still for one spelt exactly alike: they only ever decide between equally long runs.
    const worth = (i: number, j: number): number =>
      a[lead + i] !== b[lead + j] ? 0 : 1 + (weighty.has(lead + i) ? 1e-3 : 0) + (old[lead + i] === now[lead + j] ? 1e-6 : 0)
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        const w = worth(i, j)
        best[i * wide + j] = Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1], w > 0 ? w + best[(i + 1) * wide + j + 1] : 0)
      }
    }
    for (let i = 0, j = 0; i < rows && j < cols; ) {
      const w = worth(i, j)
      const value = best[i * wide + j]
      if (w > 0 && value === w + best[(i + 1) * wide + j + 1]) same.set(lead + j++, lead + i++)
      else if (value === best[(i + 1) * wide + j]) i++
      else j++
    }
  }

  return (marks) => {
    const out = new Map<number, string>()
    /** Old words i0 up to i1 went and new words j0 up to j1 came in their place. */
    const replaced = (i0: number, i1: number, j0: number, j1: number): void => {
      const went = i1 - i0
      const came = j1 - j0
      if (went === 0 || came === 0) return
      const theirs = Array.from({ length: went }, (_, k) => marks.get(i0 + k))
      // With no word kept anywhere the text is another text, and only a card of one word is still that word.
      if (went === came && (went === 1 || same.size > 0)) {
        theirs.forEach((mark, k) => mark !== undefined && out.set(j0 + k, mark))
      } else if (theirs[0] !== undefined && theirs.every((mark) => mark === theirs[0])) {
        for (let j = j0; j < j1; j++) out.set(j, theirs[0])
      } else if (came === 1 && a.slice(i0, i1).join('') === b[j0]) {
        const mark = theirs.find((m) => m !== undefined)
        if (mark !== undefined) out.set(j0, mark)
      }
    }
    let i0 = 0
    let j0 = 0
    for (let j = 0; j <= b.length; j++) {
      const i = j === b.length ? a.length : same.get(j)
      if (i === undefined) continue
      replaced(i0, i, j0, j)
      const mark = j < b.length ? marks.get(i) : undefined
      if (mark !== undefined) out.set(j, mark)
      i0 = i + 1
      j0 = j + 1
    }
    return out
  }
}

/**
 * What to write when a card's words become `content`: them, and each colour on
 * the word it was on, the Director's picked word included. A word that is gone
 * takes its colour with it. `touched` is where they were typed in; left out,
 * the words came in one write, and it is where the two differ.
 */
export function retyped(from: TextSpec, content: string, touched: Stretch = stretchOf(from.content, content)): Pick<TextSpec, 'content'> & Coloured {
  const { wordColors, highlight } = from
  if (!wordColors && !highlight) return { content }
  const colours = new Map((wordColors ?? []).map((entry) => [entry.word, entry.color]))
  const weighty = new Set(colours.keys())
  if (highlight) weighty.add(highlight.word)
  const move = moveMarks(from.content, content, weighty, touched)
  const picked = highlight ? firstOf(move(new Map([[highlight.word, 'picked']]))) : null
  return {
    content,
    ...(wordColors ? { wordColors: listOf(move(colours)) } : {}),
    ...(highlight ? { highlight: picked === null ? undefined : { ...highlight, word: picked } } : {})
  }
}

/** Where word `word` of `before` is in `after`, or null when it is gone. */
export function wordAfter(before: string, word: number, after: string): number | null {
  return firstOf(moveMarks(before, after, new Set([word]), stretchOf(before, after))(new Map([[word, 'it']])))
}

/** One word may have become several; the first of them stands for it. */
const firstOf = (marks: ReadonlyMap<number, string>): number | null => (marks.size === 0 ? null : Math.min(...marks.keys()))

/* ------------------------------------------------------------ a run of typing */

/** A key this long after the last one begins a new run. */
const PAUSE_MS = 2000

/**
 * Keys that belong together. What they make is compared with the words as they
 * were when the run began and not with the last letter: VERY typed letter by
 * letter in front of a coloured LONG colours only LONG, and LONG deleted and
 * typed again has its colour back.
 */
export interface TypingRun {
  /** The card as the run found it. */
  from: TextSpec
  /** When its last key came, and the stretch of the content its keys have touched. */
  at: number
  touched: Stretch
}

/**
 * The run a key belongs to: the one before it, or a new one after a pause or
 * when it falls outside the words that run has touched. A run that went on for
 * ever lost colours and spread them: LONG retyped as SHORT, and VIDEOS as
 * CLIPS FAST a minute later, are not one change of four words.
 */
export function typeOn(run: TypingRun | null, spec: TextSpec, content: string, at: number): TypingRun {
  const was = spec.content
  const { start, oldEnd, newEnd } = changed(was, content)
  if (run && at - run.at < PAUSE_MS) {
    // Out to the ends of the words it touched, as they are now.
    let [a, b] = run.touched
    while (a > 0 && !/\s/.test(was[a - 1])) a--
    while (b < was.length && !/\s/.test(was[b])) b++
    if (oldEnd >= a && start <= b) {
      return { from: run.from, at, touched: [Math.min(run.touched[0], start), Math.max(run.touched[1] + newEnd - oldEnd, newEnd)] }
    }
  }
  return { from: spec, at, touched: [start, newEnd] }
}
