import type { CompletionRequest, CompletionResult } from '@shared/director/provider'
import { answerOf, askStructured } from '@shared/director/ask'
import { LOOK_MAX_TOKENS, lookPrompt, lookSchema, readLook } from '@shared/director/look'
import { matchPhotos, readTold, seenWords, tellAsk, type SeenPhoto } from '@shared/posters/ask'
import { fillPicks, matchLines, takeMatched, type PosterSetting } from '@shared/posters/pick'
import type { PosterPick } from '@shared/posters/types'
import { PICTURES, settingOf } from '../fixtures/posters'
import type { MarkedLine, MatchProject } from './matchSet'

/*
 * How Match photos is scored (match.eval.test.ts runs it on a real model). The
 * list is dealt, asked about and filled by the app's own code; what a photo is
 * cut out to is left out, and each stands whole.
 */

/** `bare`: no photo, where one would have suited. */
export interface Score {
  right: number
  fine: number
  bare: number
  wrong: number
}
export const NOTHING: Score = { right: 0, fine: 0, bare: 0, wrong: 0 }
export const plus = (a: Score, b: Score): Score => ({ right: a.right + b.right, fine: a.fine + b.fine, bare: a.bare + b.bare, wrong: a.wrong + b.wrong })
export const meanOf = (all: readonly Score[]): Score =>
  all.map(({ right, fine, bare, wrong }): Score => ({ right: right / all.length, fine: fine / all.length, bare: bare / all.length, wrong: wrong / all.length })).reduce(plus, NOTHING)
/** Right, or nobody would stumble over it. */
export const suits = (score: Score): number => score.right + score.fine

export function verdictOf({ right, ok = [] }: MarkedLine, photo: string | null): keyof Score {
  const name = photo ?? 'none'
  return right.includes(name) ? 'right' : ok.includes(name) ? 'fine' : photo === null ? 'bare' : 'wrong'
}
/** `of`: the lines that are counted. */
type Counted = readonly boolean[]
export const scoreOf = (project: MatchProject, photos: readonly (string | null)[], of?: Counted): Score =>
  project.lines.reduce((sum, line, i) => (of && !of[i] ? sum : plus(sum, { ...NOTHING, [verdictOf(line, photos[i])]: 1 })), NOTHING)

/** What a photo picked by a throw of a die for each line gets, on average. */
export const coinToss = ({ photos, lines }: MatchProject, of?: Counted): Score =>
  lines.filter((_, i) => !of || of[i]).flatMap((line) => photos.map((photo) => ({ ...NOTHING, [verdictOf(line, photo)]: 1 / photos.length }))).reduce(plus, NOTHING)

/** How often a coin thrown for each line that changed would make as many of them better, or more. */
export function byLuck(better: number, worse: number): number {
  const n = better + worse
  let [ways, sum] = [1, 0]
  for (let k = 0; k <= n; k++) {
    if (k >= better) sum += ways
    ways = (ways * (n - k)) / (k + 1)
  }
  return sum / 2 ** n
}

const linesIn = (project: MatchProject): string[] => project.lines.map(({ line }) => line)
function settingFor(photos: readonly string[]): PosterSetting {
  const props = settingOf()
  return { ...props, photos, known: (picture) => ('asset' in picture ? { picture, facts: PICTURES.wholeWide, clear: false } : props.known(picture)) }
}
const dealt = (project: MatchProject, photos: readonly string[]): readonly PosterPick[] => fillPicks(linesIn(project), project.lines.map((_, i) => ({ id: `l${i}` })), settingFor(photos))
/** The photo each line's poster shows, or null. */
const shown = (project: MatchProject, picks: readonly PosterPick[]): (string | null)[] =>
  matchLines(linesIn(project), picks).map(({ pictures }) => pictures.flatMap((p) => ('asset' in p ? [p.asset] : []))[0] ?? null)

/** Which lines the model is asked about: not those with a design made for their words. */
export const askedAbout = (project: MatchProject): boolean[] => matchLines(linesIn(project), dealt(project, project.photos)).map(({ stays }) => !stays)

/** What the lines have today, without a press: the photos in the order they were dropped. */
export const byOrder = (project: MatchProject, order: readonly string[] = project.photos): (string | null)[] => shown(project, dealt(project, order))

/** Every order of up to four photos, or 200 by chance of more: the one they were dropped in may be a lucky one. */
export function ordersOf(photos: readonly string[], chance: () => number = Math.random): string[][] {
  const all = (rest: readonly string[]): string[][] => (rest.length === 0 ? [[]] : rest.flatMap((one, i) => all(rest.toSpliced(i, 1)).map((more) => [one, ...more])))
  if (photos.length <= 4) return all(photos)
  const shuffled = (): string[] => photos.map((photo) => ({ photo, at: chance() })).sort((a, b) => a.at - b.at).map(({ photo }) => photo)
  return Array.from({ length: 200 }, shuffled)
}

export type Ask = (request: CompletionRequest) => Promise<CompletionResult>

/** What the model writes of a photo, asked as the store does (`seeSlots`); null when it cannot be read. */
export async function lookAt(path: string, ask: Ask): Promise<string | null> {
  const asked = await askStructured(ask, { ...lookPrompt({ product: 'not named', language: 'English' }), schema: lookSchema(), images: [path], maxTokens: LOOK_MAX_TOKENS })
  const look = 'error' in asked.parsed ? null : readLook(asked.parsed.value)?.words
  if (!look) return null
  const told = answerOf(await askStructured(ask, tellAsk(path)))
  return seenWords(look, 'value' in told ? readTold(told.value) : null)
}

/** One press of Match photos, the photos known by these words: the photo each line's poster shows after it, and how many answers could not be read. */
export async function byModel(project: MatchProject, words: Record<string, string | null>, ask: Ask): Promise<{ photos: (string | null)[]; unread: number }> {
  const picks = dealt(project, project.photos)
  const lines = linesIn(project)
  const seen = project.photos.flatMap((asset): SeenPhoto[] => (words[asset] ? [{ asset, words: words[asset] }] : []))
  const unseen = new Set(project.photos.filter((name) => !words[name]))
  const about = matchLines(lines, picks, unseen)
  const got = await matchPhotos(about, seen, async (request) => {
    const answer = answerOf(await askStructured(ask, request))
    return 'value' in answer ? answer.value : null
  }, undefined, unseen.size > 0)
  const found = new Map(got.flatMap((one, i) => (one ? [[picks[i].id, { ...one, line: lines[i] }] as const] : [])))
  return { photos: shown(project, takeMatched(lines, picks, found, settingFor(project.photos), unseen)), unread: got.filter((one, i) => one === null && !about[i].stays).length }
}
