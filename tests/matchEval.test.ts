import { expect, it } from 'vitest'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'
import { askedAbout, byLuck, byModel, byOrder, coinToss, meanOf, NOTHING, ordersOf, scoreOf, suits, verdictOf } from './eval/matchEval'
import { IN_WORDS, PROJECTS, type MatchProject } from './eval/matchSet'

/*
 * What Match photos is measured with (tests/eval/match.eval.test.ts, run by
 * hand): the set is whole, and the counting is right. No model is asked here.
 */
const LINES = PROJECTS.flatMap((p) => p.lines)
/** A model that picks what a table says for a line, with the list it is shown. */
const played = (wants: (line: string, names: string[]) => string) => async ({ user }: CompletionRequest): Promise<CompletionResult> => {
  const names = user.slice(0, user.indexOf('\n\n')).split('\n').slice(1).map((row) => row.replace(/^\d+: /, ''))
  const photo = names.indexOf(wants(user.split('THE LINE:\n')[1].replace(/\[\d+\]/g, ''), names)) + 1
  return { text: JSON.stringify({ word: 1, photo }), model: 'm', provider: 'ollama', truncated: false, promptTokens: 0, outputTokens: 0, durationMs: 0 }
}
const byName = (project: MatchProject): Record<string, string> => Object.fromEntries(project.photos.map((name) => [name, name]))

it('the set: enough lines and photos, each marked with photos that are there, and every photo wanted by some line', () => {
  expect(LINES.length).toBeGreaterThanOrEqual(24)
  expect(Object.keys(IN_WORDS).length).toBeGreaterThanOrEqual(12)
  expect(PROJECTS.flatMap((p) => p.photos).sort()).toEqual(Object.keys(IN_WORDS).sort())
  for (const { name, photos, lines } of PROJECTS) {
    for (const { line, right, ok = [] } of lines) {
      expect(right.length, line).toBeGreaterThan(0)
      for (const photo of [...right, ...ok]) expect([...photos, 'none'], `${name}: ${line}`).toContain(photo)
      expect(right.some((photo) => ok.includes(photo)), line).toBe(false)
    }
    for (const photo of photos) expect(lines.some(({ right }) => right.includes(photo)), photo).toBe(true)
  }
  expect(new Set(LINES.map(({ line }) => line)).size).toBe(LINES.length)
  // Not only what is easy: photos of one person in one room, more photos than four, and lines that are not in English.
  const words = PROJECTS.map(({ photos }) => photos.map((photo) => IN_WORDS[photo]))
  expect(words.some((all) => all.every((of) => of.startsWith('man at a desk')))).toBe(true)
  expect(PROJECTS.some(({ photos }) => photos.length >= 8)).toBe(true)
  for (const script of [/\p{Script=Devanagari}/u, /\p{Script=Telugu}/u]) expect(LINES.filter(({ line }) => script.test(line)).length).toBeGreaterThan(3)
})

it('lines are counted in two lots, each with its own coin; and what luck alone would do', () => {
  const project: MatchProject = { name: 'x', photos: ['a', 'b'], lines: [{ line: 'x', right: ['a'], ok: ['b'] }, { line: 'y', right: ['a'] }, { line: 'z', right: ['none'] }] }
  const photos = ['b', 'b', null]
  expect(scoreOf(project, photos)).toEqual({ right: 1, fine: 1, bare: 0, wrong: 1 })
  expect(scoreOf(project, photos, [false, true, true])).toEqual({ right: 1, fine: 0, bare: 0, wrong: 1 })
  expect(coinToss(project, [false, true, false])).toEqual({ right: 0.5, fine: 0, bare: 0, wrong: 0.5 })
  expect(meanOf([{ right: 1, fine: 0, bare: 0, wrong: 2 }, { right: 2, fine: 0, bare: 1, wrong: 0 }])).toEqual({ right: 1.5, fine: 0, bare: 0.5, wrong: 1 })
  // Of ten coins all ten; at least five; of none, none.
  expect([byLuck(10, 0), byLuck(5, 5), byLuck(0, 0)]).toEqual([1 / 1024, 638 / 1024, 1])
})

it('a photo is right, fine, wrong, or not there', () => {
  const line = { line: 'x', right: ['a'], ok: ['b'] }
  expect(['a', 'b', 'c', null].map((photo) => verdictOf(line, photo))).toEqual(['right', 'fine', 'wrong', 'bare'])
  expect(verdictOf({ line: 'x', right: ['none'] }, null)).toBe('right')
  expect(verdictOf({ line: 'x', right: ['a'], ok: ['none'] }, null)).toBe('fine')
})

it('a model that knows gets every line it is asked about, through the app’s own code; one that always takes the first does not', async () => {
  let [knows, first, asked] = [0, 0, 0]
  for (const project of PROJECTS) {
    const right = new Map(project.lines.map(({ line, right }) => [line, right]))
    const best = await byModel(project, byName(project), played((line, names) => right.get(line)!.find((name) => names.includes(name)) ?? 'none'))
    expect(best.unread).toBe(0)
    const about = askedAbout(project)
    asked += about.filter(Boolean).length
    knows += project.lines.filter((line, i) => about[i] && suits({ ...NOTHING, [verdictOf(line, best.photos[i])]: 1 })).length
    // The others have a design made for their words, and keep it.
    expect(best.photos.filter((photo, i) => !about[i] && photo !== null)).toEqual([])
    first += suits(scoreOf(project, (await byModel(project, byName(project), played((_, names) => names[0]))).photos))
  }
  expect(asked).toBeGreaterThan(20)
  expect(knows).toBe(asked)
  expect(first).toBeLessThan(LINES.length / 2)
})

it('a photo the model wrote nothing of stays on its lines, as in the app', async () => {
  const [wedding] = PROJECTS
  const today = byOrder(wedding)
  const { photos, unread } = await byModel(wedding, { ...byName(wedding), garden: null }, played((_, names) => names[0]))
  expect(unread).toBe(0)
  expect(today).toContain('garden')
  for (const [i, photo] of today.entries()) expect(photos[i] === 'garden').toBe(photo === 'garden')
})

it('today’s rule gives the photos in the order they were dropped; the coin and the orders are averages', () => {
  const [wedding] = PROJECTS
  // A line with a design of its own (a number, a question) gets none, and past the last photo it begins again.
  const order = (photos: readonly string[]): (string | null)[] => byOrder(wedding, photos).filter((photo) => photo !== null).slice(0, 4)
  expect(order(wedding.photos)).toEqual(wedding.photos)
  expect(order(wedding.photos.toReversed())).toEqual(wedding.photos.toReversed())
  expect(ordersOf(['a', 'b', 'c'])).toHaveLength(6)
  expect(ordersOf(['a', 'b', 'c', 'd', 'e'])).toHaveLength(200)
  for (const project of PROJECTS) {
    const { right, fine, bare, wrong } = coinToss(project)
    expect(right + fine + bare + wrong).toBeCloseTo(project.lines.length)
    expect(bare).toBe(0)
  }
  expect(coinToss({ name: 'x', photos: ['a', 'b'], lines: [{ line: 'x', right: ['a'], ok: ['b'] }, { line: 'y', right: ['a'] }] })).toEqual({ right: 1, fine: 0.5, bare: 0, wrong: 0.5 })
})
