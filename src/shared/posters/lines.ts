import { designOf } from './layouts'
import { kindsOf, placeIn } from './kinds'
import { without } from './pick'
import { propsFor } from './pictures'
import type { BigWords, PosterPick } from './types'
import { bigWord, LINE_ROOM, splitWords, typedLines, wordsOf } from './words'

/**
 * What is typed in the box, and the pick each of its lines has. The box is the
 * one truth: a line break makes a poster, and nothing here changes a letter.
 */

/**
 * A line that is too long for one poster, divided: `parts` are the places the
 * AI model found, or without one the rule's (`splitWords`). Only spaces become
 * line breaks. The same text comes back only for a line of one word: a line
 * the rule would leave whole is cut smaller, or a press would do nothing.
 */
export function divideLine(words: string, index: number, parts?: readonly string[]): string {
  const line = typedLines(words)[index]
  if (!line) return words
  let cut = parts && parts.join('').replace(/\s+/g, '') === line.text.replace(/\s+/g, '') ? [...parts] : []
  for (let most = LINE_ROOM; cut.length < 2 && most >= 1; most /= 1.5) cut = splitWords(line.text, most).map((l) => l.text)
  return cut.length < 2 ? words : words.slice(0, line.at) + cut.map((part) => part.trim()).filter(Boolean).join('\n') + words.slice(line.end)
}

/* ------------------------------------------------- each line keeps its pick */

const defaultId = (): string => `line-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** How much of two lines is the same, 0 to 1: the words they share, in any order. */
function alike(a: string, b: string): number {
  const [x, y] = [a, b].map((line) => wordsOf(line.toLowerCase()))
  const left = [...y]
  let same = 0
  for (const word of x) {
    const at = left.indexOf(word)
    if (at >= 0) {
      left.splice(at, 1)
      same++
    }
  }
  return same / Math.max(1, Math.min(x.length, y.length))
}

/** Big words that were chosen, found again in the line as it is now. */
function moved(big: BigWords, before: string, now: string): BigWords | undefined {
  const said = wordsOf(before).slice(big.from, big.from + big.count).join(' ')
  const words = wordsOf(now)
  const places = words.map((_, i) => i).filter((i) => words.slice(i, i + big.count).join(' ') === said)
  if (places.length === 0) return undefined
  return { from: places.reduce((a, b) => (Math.abs(b - big.from) < Math.abs(a - big.from) ? b : a)), count: big.count }
}

const hasPhoto = (pick: PosterPick): boolean => !!pick.pictures?.some((p) => 'asset' in p)
/** Nothing on it was chosen by hand, and no poster was made from it. */
const isOurs = (pick: PosterPick): boolean => !pick.own?.length && pick.built === undefined

/**
 * The pick of a line that is being written for the first time, at every letter
 * of it: it gets what it would get pasted. With what its first letters bring,
 * "Come and see the ring she chose" kept the eyes and a question never had a
 * question's design: of 116 lines typed, 62 had another picture than pasted
 * (2026-12-27).
 */
export const beingWritten = (pick: PosterPick): PosterPick => without(pick, 'big', 'pictures', 'design')

/** What a line's picture is chosen by, and what its design is. */
const propsOf = (line: string): string[] => propsFor(line, bigWord(line) ?? { from: 0, count: 1 }).map((p) => p.prop)
const kindOf = (line: string): string => JSON.stringify([kindsOf(line), placeIn(line)])

/** A line's pick when its words have changed: what the person chose stays, and 3dit's own suggestion for as long as it still says what the line says. */
function edited(pick: PosterPick, before: string, now: string): PosterPick {
  const own = (what: 'big' | 'pictures' | 'design'): boolean => !!pick.own?.includes(what)
  let next = pick
  if (pick.big) {
    const big = own('big') ? moved(pick.big, before, now) : undefined
    const left = pick.own?.filter((what) => what !== 'big')
    next = big ? { ...next, big } : without(next, 'big')
    if (!big && own('big')) {
      const { own: _, ...rest } = next
      next = left!.length > 0 ? { ...rest, own: left } : rest
    }
  }
  // A question's design shows no picture, whatever its words would bring.
  const byProp = !hasPhoto(pick) && !(pick.pictures?.length === 0 && kindsOf(now).length > 0)
  if (isOurs(pick) && (kindOf(now) !== kindOf(before) || (byProp && propsOf(now).join() !== propsOf(before).join()))) return hasPhoto(pick) ? without(next, 'design') : without(next, 'pictures', 'design')
  if (pick.pictures && !own('pictures') && !hasPhoto(pick)) {
    const props = propsOf(now)
    const layout = pick.design ? designOf(pick.design)?.layout : undefined
    const kinds = kindsOf(now)
    const still = pick.pictures.length > 0 ? pick.pictures.every((p) => 'prop' in p && props.includes(p.prop)) : props.length === 0 || [...(layout?.kinds ?? []), ...(layout?.suits ?? [])].some((k) => kinds.includes(k))
    if (!still) next = own('design') ? without(next, 'pictures') : without(next, 'pictures', 'design')
  }
  return next
}

/** The longest run of the same lines in both, by their places in each. */
function common(a: readonly string[], b: readonly string[]): [number, number][] {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) out.push([i++, j++])
    else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  return out
}

/** More pairs than this are not compared one by one: the lines are then told apart by what they say alone. */
const MOST_COMPARED = 2_000_000

/**
 * Each line's pick after the text has changed. A line that says the same keeps
 * the very same pick, wherever it has moved to; one that was changed, cut in
 * two or joined with the next keeps it with what no longer fits taken off
 * (`edited`); a new one gets an empty pick. Two lines that say the same are
 * told apart by their order.
 */
export function followPicks(before: readonly string[], now: readonly string[], picks: readonly PosterPick[], newId: () => string = defaultId): PosterPick[] {
  const out: (PosterPick | undefined)[] = now.map(() => undefined)
  /** Which old line each new one was. */
  const was = now.map(() => -1)
  const free = new Set(before.flatMap((_, i) => (picks[i] ? [i] : [])))
  const give = (old: number, at: number): void => {
    if (!free.delete(old)) return
    out[at] = before[old] === now[at] ? picks[old] : edited(picks[old], before[old], now[at])
    was[at] = old
  }
  const [m, n] = [before.length, now.length]
  let head = 0
  while (head < m && head < n && before[head] === now[head]) head++
  let tail = 0
  while (tail < m - head && tail < n - head && before[m - 1 - tail] === now[n - 1 - tail]) tail++
  for (let i = 0; i < head; i++) give(i, i)
  for (let i = 1; i <= tail; i++) give(m - i, n - i)
  const [a, b] = [before.slice(head, m - tail), now.slice(head, n - tail)]
  if (a.length * b.length <= MOST_COMPARED) for (const [i, j] of common(a, b)) give(head + i, head + j)
  // A line that was moved past another one.
  const said = new Map<string, number[]>()
  for (const i of free) said.set(before[i], [...(said.get(before[i]) ?? []), i])
  for (let j = head; j < n - tail; j++) if (was[j] < 0) for (const old of said.get(now[j])?.splice(0, 1) ?? []) give(old, j)

  // What is left between two lines that are known: the lines most alike first, and then one after the other.
  for (let j = head; j < n - tail; j++) {
    if (was[j] >= 0) continue
    const run = [j]
    while (run[run.length - 1] + 1 < n && was[run[run.length - 1] + 1] < 0) run.push(run[run.length - 1] + 1)
    const [from, to] = [j > 0 ? was[j - 1] : -1, was[run[run.length - 1] + 1] ?? m]
    const old = [...free].filter((i) => i > from && i < to)
    if (old.length * run.length <= 10_000) {
      const pairs = old.flatMap((i) => run.map((k) => ({ i, k, like: alike(before[i], now[k]) }))).filter((p) => p.like >= 0.5)
      for (const { i, k } of pairs.sort((x, y) => y.like - x.like)) if (was[k] < 0) give(i, k)
    }
    const left = old.filter((i) => free.has(i))
    for (const k of run) if (was[k] < 0 && left.length > 0) give(left.shift()!, k)
    j = run[run.length - 1]
  }
  const taken = new Set(out.flatMap((pick) => (pick ? [pick.id] : [])))
  return out.map((pick) => {
    if (pick) return pick
    let id = newId()
    while (taken.has(id)) id = newId()
    taken.add(id)
    return { id }
  })
}
