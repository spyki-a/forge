import type { Project } from '../timeline'
import { arrange } from './arrange'
import { frameShape } from './layouts'
import { bigOf, MOST_POSTERS, NO_WORDS, placeRow, type PosterSetting } from './pick'
import { TOO_LONG, type PlacedPoster, type PrintWant } from './place'
import { choicesOf } from './saved'
import type { PosterSpan } from './times'
import type { PosterChoice, PosterPick } from './types'

/**
 * What a press on Build will do, known before it: which posters stay as they
 * are, which are made, which go, and the sentences that say so.
 */

/** A line that is ready to be a poster. */
export interface PosterRow {
  line: string
  pick: PosterPick
  poster: PlacedPoster
  /** Its inputs as one string (`PosterPart.of`). */
  of: string
}

/* -------------------------------------------------------------- its inputs */

export interface PosterInputs {
  line: string
  pick: Omit<PosterPick, 'id' | 'own' | 'built'>
  /** Width by height of the video it was laid in. */
  shape: number
}

/** A video's shape: its size alone changes nothing on a poster, whose places are shares of the frame. */
export const shapeOf = ({ width, height }: { width: number; height: number }): number => Math.round((width / height) * 1000) / 1000

/** A line's inputs as one string: the same string, the same poster. The look is none of them: it is changed on the clips themselves (dress.ts). */
export function inputsOf(line: string, pick: PosterPick, canvas: PosterSetting['canvas']): string {
  const { pictures, design, seconds } = pick
  return JSON.stringify([line, bigOf(line, pick), pictures ?? null, design ?? null, seconds ?? null, shapeOf(canvas)])
}

const AT = { line: 0, big: 1, pictures: 2, design: 3, seconds: 4, shape: 5 } as const

function listOf(of: string | undefined): unknown[] | null {
  try {
    const list: unknown = JSON.parse(of ?? '')
    return Array.isArray(list) && list.length === 6 ? list : null
  } catch {
    return null
  }
}

/** The inputs a poster was laid from, read back off its clips; null for a string that is none of ours. */
export function readInputs(of: string | undefined): PosterInputs | null {
  const list = listOf(of)
  if (!list || typeof list[AT.line] !== 'string' || typeof list[AT.shape] !== 'number') return null
  const [line, big, pictures, design, seconds, shape] = list as [string, unknown, unknown, unknown, unknown, number]
  // It came with a project, so its choices are read as a project's are.
  return { line, pick: choicesOf({ big, pictures, design, seconds }, line), shape }
}

/** Whether two sets of inputs are alike but for those named. */
function alikeBut(a: string | undefined, b: string | undefined, ...but: (keyof typeof AT)[]): boolean {
  const [x, y] = [listOf(a), listOf(b)]
  const rest = (list: unknown[]): string => JSON.stringify(list.map((v, i) => (but.some((name) => AT[name] === i) ? null : v)))
  return !!x && !!y && rest(x) === rest(y)
}

/* ------------------------------------------------------------- the rows */

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** Every line as a poster, or the first thing in the way of Build, in words. `prints`: the pictures to be printed before it, each once. */
export function readyRows(lines: readonly string[], picks: readonly PosterPick[], setting: PosterSetting): { rows: PosterRow[]; problem: string | null; prints: PrintWant[] } {
  const none = (problem: string): ReturnType<typeof readyRows> => ({ rows: [], problem, prints: [] })
  if (lines.length === 0) return none('Write a line first.')
  // A pasted book has a thousand lines, and nothing to press for any of them.
  if (lines.length > MOST_POSTERS) return none(`That makes ${lines.length} posters. ${MOST_POSTERS} is the most.`)
  const rows: PosterRow[] = []
  for (const [i, line] of lines.entries()) {
    const got = placeRow(line, picks[i], setting)
    if (got.ok) rows.push({ line, pick: picks[i], poster: got.poster, of: inputsOf(line, picks[i], setting.canvas) })
    else if (got.why === TOO_LONG) return none(`Line ${i + 1} is too long for one poster.`)
    else if (got.why === NO_WORDS) return none(`Line ${i + 1} has no words in it.`)
    else return none(`Line ${i + 1}: ${got.why[0].toLowerCase()}${got.why.slice(1)}.`)
  }
  return { rows, problem: null, prints: [...new Map(rows.flatMap((row) => row.poster.prints).map((want) => [want.key, want])).values()] }
}

/* -------------------------------------------------------------- the plan */

/**
 * What becomes of a row's poster: it stays as it is; it stays and gets another
 * time; it is made; or it was deleted by hand and stays away.
 */
export type RowPlan = 'keep' | 'time' | 'make' | 'away'

export interface PosterPlan {
  rows: RowPlan[]
  /** How many posters go, because their lines are gone. */
  gone: number
  /** What will happen to the posters that are there. Said before the press. */
  notes: string[]
  /** Why there is nothing to press, or null. */
  problem: string | null
}

export const NOTHING_CHANGED = 'Nothing has changed since the last Build.'
export const STAYS = 'What you changed on the timeline stays.'
export const LOCKED = 'The posters are on a locked track. Unlock it first.'
const TRACKS = 'Remove a track, or start a new project.'

/** What each poster on the timeline was laid from, by its line. */
export function laidFrom(project: Pick<Project, 'clips'>): Map<string, string> {
  const made = new Map<string, string>()
  for (const { poster } of project.clips) if (poster) made.set(poster.line, poster.of)
  return made
}

/** Whether a poster that was deleted by hand is wanted no more than it was: the same line, and the same choices of the person's. What 3dit suggests for it meanwhile brings nothing back. */
function sameWish(pick: PosterPick, of: string): boolean {
  const own = pick.own ?? []
  const suggested = (['big', 'pictures', 'design', 'seconds'] as PosterChoice[]).filter((what) => !own.includes(what))
  return alikeBut(pick.built, of, 'shape', ...suggested)
}

/**
 * What Build will do. `again`: lines whose posters are made again whatever they
 * were laid from (Make this poster again). `spans`: the times of a song or a
 * voice. With not one poster left on the timeline everything is made: a Build
 * that lays nothing there is no answer to somebody who took them all away.
 */
export function planPosters(project: Project, rows: readonly PosterRow[], { again, spans }: { again?: ReadonlySet<string>; spans?: readonly PosterSpan[] } = {}): PosterPlan {
  const made = laidFrom(project)
  const plan = rows.map(({ pick, of }): RowPlan => {
    const was = made.get(pick.id)
    if (again?.has(pick.id)) return 'make'
    if (was !== undefined) return was === of ? 'keep' : alikeBut(was, of, 'seconds') ? 'time' : 'make'
    return made.size > 0 && pick.built !== undefined && sameWish(pick, of) ? 'away' : 'make'
  })
  const here = new Set(rows.map((row) => row.pick.id))
  const gone = [...made.keys()].filter((line) => !here.has(line)).length

  const numbers = (test: (plan: RowPlan, there: boolean) => boolean): number[] => rows.flatMap((row, i) => (test(plan[i], made.has(row.pick.id)) ? [i + 1] : []))
  const say = (at: readonly number[], one: string, many: string): string =>
    at.length === 1 ? `Line ${at[0]} ${one}` : `Lines ${at.slice(0, -1).join(', ')} and ${at[at.length - 1]} ${many}`
  const changed = numbers((p, there) => p === 'make' && there)
  const fresh = numbers((p, there) => p === 'make' && !there)
  const timed = numbers((p) => p === 'time')
  const away = numbers((p) => p === 'away')
  const stays = plan.includes('keep')
  const notes: string[] = []
  const shape = (of: string | undefined): unknown => listOf(of)?.[AT.shape]
  if (changed.length > 0 && changed.every((n) => shape(made.get(rows[n - 1].pick.id)) !== shape(rows[n - 1].of))) {
    notes.push(`The video is ${shapeName(project.settings)} now, so every poster is made again. Undo brings these back.`)
  } else if (changed.length > 0) {
    notes.push(`${say(changed, 'is made again.', 'are made again.')}${stays ? ' The other posters stay as you left them.' : ''}`)
  }
  if (made.size > 0 && fresh.length > 0) notes.push(say(fresh, 'gets a poster.', 'get posters.'))
  if (timed.length > 0) notes.push(say(timed, 'gets its new time.', 'get their new times.'))
  if (gone > 0) notes.push(gone === 1 ? 'A line is gone, so its poster goes too.' : `${gone} lines are gone, so their posters go too.`)
  if (away.length > 0) notes.push(say(away, 'has no poster: it was deleted on the timeline.', 'have no posters: they were deleted on the timeline.'))
  const work = plan.some((p) => p === 'make' || p === 'time') || gone > 0 || moved(project, rows)
  if (work && (stays || timed.length > 0)) notes.push(STAYS)

  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  if (!work) return { rows: plan, gone, notes, problem: NOTHING_CHANGED }
  if (project.clips.some((c) => c.poster && locked.has(c.trackId))) return { rows: plan, gone, notes, problem: LOCKED }
  const { full } = arrange(project, rows, plan, spans)
  return {
    rows: plan, gone, notes,
    problem: full && `There is no room for the posters: the timeline already has ${count(full.has, 'track', 'tracks')} and they need ${full.needs} more. ${TRACKS}`
  }
}

/** Whether the posters stand in another order than their lines. */
function moved(project: Project, rows: readonly PosterRow[]): boolean {
  const from = new Map<string, number>()
  for (const c of project.clips) if (c.poster) from.set(c.poster.line, Math.min(c.start, from.get(c.poster.line) ?? c.start))
  const starts = rows.flatMap((row) => from.get(row.pick.id) ?? [])
  return starts.some((at, i) => i > 0 && at < starts[i - 1])
}

/** 9:16, 1:1, 16:9: as the video's shape is called where it is chosen. */
function shapeName({ width, height }: { width: number; height: number }): string {
  for (const [w, h] of [[9, 16], [1, 1], [16, 9], [4, 5], [5, 4], [3, 4], [4, 3], [21, 9]]) if (Math.abs((width / height) * (h / w) - 1) < 0.01) return `${w}:${h}`
  return { tall: 'upright', square: 'square', wide: 'wide' }[frameShape({ width, height })]
}
