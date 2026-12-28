import { clipEnd, type Project } from '../timeline'
import { arrange, blocksOf } from './arrange'
import { onClock, type Clock, type OnClock } from './clock'
import { alikeBut, inputsOf, shapeIn } from './inputs'
import { designOf, frameShape } from './layouts'
import { GONE, MOST_POSTERS, NO_WORDS, placeRow, type PosterSetting, type RowPoster } from './pick'
import { TOO_LONG, type PlacedPoster, type PrintWant } from './place'
import { lastUnder } from './songAgain'
import { SONG_ENDS, SONG_REPEATS, songEnded, type SongEnded } from './songEnd'
import { songsWhole } from './songWhole'
import { songsFor } from './sounds'
import type { PosterChoice, PosterPick } from './types'

/**
 * What a press on Build will do, known before it: which posters stay as they
 * are, which are made, which go, and the sentences that say so.
 */

/** A line that is ready to be a poster. */
export interface PosterRow {
  line: string
  pick: PosterPick
  /** Null: it cannot be placed now, for its picture is not here, and needs not be: `rowPlan` leaves it as it stands. */
  poster: PlacedPoster | null
  /** Its inputs as one string (`PosterPart.of`). */
  of: string
}
export type MadeRow = PosterRow & { poster: PlacedPoster }

/* ------------------------------------------------------------- the rows */

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * Every line as a poster, or the first thing in the way of Build, in words.
 * `prints`: the pictures to be printed before it, each once. `waits`: nothing
 * is wrong but that a picture is still being cut out, or could not be read and
 * is read once more, which a Build does; so what is wrong with another line is
 * said first. `place`: a caller that keeps its rows' posters answers with
 * those. `again` and `project`: as `planPosters` takes them. A line whose
 * poster stays as it is is ready whatever became of its picture: somebody whose
 * photos are on a drive that is not plugged in changed one line of six, and
 * could build nothing.
 */
export function readyRows(
  lines: readonly string[],
  picks: readonly PosterPick[],
  setting: PosterSetting,
  place: (line: string, pick: PosterPick) => RowPoster = (line, pick) => placeRow(line, pick, setting),
  { project, again }: { project?: Pick<Project, 'clips'>; again?: ReadonlySet<string> } = {}
): { rows: PosterRow[]; problem: string | null; prints: PrintWant[]; waits?: true } {
  const none = (problem: string): ReturnType<typeof readyRows> => ({ rows: [], problem, prints: [] })
  if (lines.length === 0) return none('Write a line first.')
  // A pasted book has a thousand lines, and nothing to press for any of them.
  // A label over a talk is no poster: it is a word on the person's own picture.
  const posters = lines.filter((_, i) => !designOf(picks[i]?.design ?? '')?.layout.live).length
  if (posters > MOST_POSTERS) return none(`That makes ${posters} posters. ${MOST_POSTERS} is the most.`)
  const rows: PosterRow[] = []
  let waiting: string | null = null
  const made = laidFrom(project ?? { clips: [] })
  for (const [i, line] of lines.entries()) {
    const got = place(line, picks[i])
    const of = inputsOf(line, picks[i], setting.canvas)
    if (!got.ok && rowPlan(made, picks[i], of, again) !== 'make') rows.push({ line, pick: picks[i], poster: null, of })
    else if ('waits' in got || 'again' in got) waiting ??= `Line ${i + 1}: ${got.why[0].toLowerCase()}${got.why.slice(1)}.`
    else if (got.ok) rows.push({ line, pick: picks[i], poster: got.poster, of })
    else if (got.why === TOO_LONG) return none(`Line ${i + 1} is too long for one poster.`)
    else if (got.why === NO_WORDS) return none(`Line ${i + 1} has no words in it.`)
    else return none(`Line ${i + 1}: ${got.why[0].toLowerCase()}${got.why.slice(1)}.`)
  }
  if (waiting) return { ...none(waiting), waits: true }
  return { rows, problem: null, prints: [...new Map(rows.flatMap((row) => row.poster?.prints ?? []).map((want) => [want.key, want])).values()] }
}

/* -------------------------------------------------------------- the plan */

/**
 * What becomes of a row's poster: it stays as it is; it stays and gets another
 * time; it is made; or it was deleted by hand and stays away.
 */
export type RowPlan = 'keep' | 'time' | 'make' | 'away'

export interface PosterPlan extends OnClock {
  /** How many posters go, because their lines are gone. */
  gone: number
  /** What will happen to the posters that are there. Said before the press. */
  notes: string[]
  /** Why there is nothing to press, or null. */
  problem: string | null
  /** The song by itself is over before the posters are: it is played again until they end, or is not, as the person wants it. */
  song?: { name: string; plays: 'again' | 'once' }
}

export const NOTHING_CHANGED = 'Nothing has changed since the last Build.'
export const STAYS = 'What you changed on the timeline stays.'
export const LOCKED = 'The posters are on a locked track. Unlock it first.'
const TRACKS = 'Remove a track, or start a new project.'
const SONG_WILL_END = 'The song will end with the last poster.'
const SONG_GOES_ON = 'The song will go on after the last poster.'
const SONG_WILL_REPEAT = 'The song will repeat to the end.'
const SONG_PLAYS_ONCE = 'The song will play once.'
const AGAIN_ON = { song: 'Build again to put them on the song.', voice: 'Build again to put them on your voice.', talk: 'Build again to put them on your words.', length: 'Build again to give each its own length.' }

/** Whether a poster stands on a locked track: then nothing here moves, changes or takes one. */
export function postersLocked(project: Pick<Project, 'clips' | 'tracks'>): boolean {
  const locked = new Set(project.tracks.filter((t) => t.locked).map((t) => t.id))
  return project.clips.some((c) => c.poster && locked.has(c.trackId))
}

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

/** What becomes of one line's poster. `made`: what each poster on the timeline was laid from. */
export function rowPlan(made: ReadonlyMap<string, string>, pick: PosterPick, of: string, again?: ReadonlySet<string>): RowPlan {
  const was = made.get(pick.id)
  if (again?.has(pick.id)) return 'make'
  if (was !== undefined) return was === of ? 'keep' : alikeBut(was, of, 'seconds') ? 'time' : 'make'
  // A line of a talk is another one after a cut in it, and its poster was not asked for again by that: what is pressed on its row takes `built` off (talk.ts).
  return made.size > 0 && pick.built !== undefined && ('said' in pick || sameWish(pick, of)) ? 'away' : 'make'
}

/**
 * What Build will do. `again`: lines whose posters are made again whatever they
 * were laid from (Make this poster again). `clock`: what sets the times; absent,
 * the length of the lines. With not one poster left on the timeline everything
 * is made: a Build that lays nothing there is no answer to somebody who took
 * them all away.
 */
export function planPosters(project: Project, rows: readonly PosterRow[], { again, clock = { by: 'length' } }: { again?: ReadonlySet<string>; clock?: Clock } = {}): PosterPlan {
  const made = laidFrom(project)
  const asked = rows.map(({ pick, of }) => rowPlan(made, pick, of, again))
  const on = onClock(project, rows, asked, clock)
  const plan = on.rows
  const here = new Set(rows.map((row) => row.pick.id))
  const left = [...made.keys()].filter((line) => !here.has(line))
  const gone = left.length

  const numbers = (test: (plan: RowPlan, there: boolean) => boolean): number[] => rows.flatMap((row, i) => (test(plan[i], made.has(row.pick.id)) ? [i + 1] : []))
  const talk = clock.by === 'talk'
  const isLabel = (design: string | undefined): boolean => !!designOf(design ?? '')?.layout.live
  /** The rows of a talk have times and no numbers, so there it is said of how many. */
  const some = (labels: readonly boolean[]): string => {
    const n = labels.filter(Boolean).length
    return n === 0 ? count(labels.length, 'poster', 'posters') : n === labels.length ? count(n, 'label', 'labels') : `${labels.length} posters and labels`
  }
  const say = (at: readonly number[], one: string, many: string): string =>
    talk ? `${some(at.map((n) => isLabel(rows[n - 1].pick.design)))} ${at.length === 1 ? one : many}` : at.length === 1 ? `Line ${at[0]} ${one}` : `Lines ${at.slice(0, -1).join(', ')} and ${at[at.length - 1]} ${many}`
  const changed = numbers((p, there) => p === 'make' && there)
  const fresh = numbers((p, there) => p === 'make' && !there)
  const timed = rows.flatMap((_, i) => (asked[i] === 'time' ? [i + 1] : []))
  const away = numbers((p) => p === 'away')
  const stays = plan.includes('keep')
  const notes: string[] = []
  /** It was said that what was changed by hand stays. */
  let said = false
  if (changed.length > 0 && changed.every((n) => shapeIn(made.get(rows[n - 1].pick.id)) !== shapeIn(rows[n - 1].of))) {
    notes.push(`The video is ${shapeName(project.settings)} now, so every poster is made again. Undo brings these back.`)
  } else if (changed.length > 0) {
    said = stays
    notes.push(`${say(changed, 'is made again.', 'are made again.')}${stays ? ' The other posters stay as you left them.' : ''}`)
  }
  if (made.size > 0 && fresh.length > 0) notes.push(talk ? say(fresh, 'is new.', 'are new.') : say(fresh, 'gets a poster.', 'get posters.'))
  if (timed.length > 0) notes.push(say(timed, 'gets its new time.', 'get their new times.'))
  if (plan.some((p, i) => p === 'time' && asked[i] === 'keep')) notes.push(AGAIN_ON[on.spans ? clock.by : 'length'])
  if (gone > 0 && talk) {
    const designs = new Map(project.clips.flatMap((c) => (c.poster ? [[c.poster.line, c.poster.design] as const] : [])))
    notes.push(`${some(left.map((line) => isLabel(designs.get(line))))} ${gone === 1 ? 'is' : 'are'} taken off.`)
  } else if (gone > 0) notes.push(gone === 1 ? 'A line is gone, so its poster goes too.' : `${gone} lines are gone, so their posters go too.`)
  if (away.length > 0) notes.push(talk ? say(away, 'was deleted on the timeline and stays away.', 'were deleted on the timeline and stay away.') : say(away, 'has no poster: it was deleted on the timeline.', 'have no posters: they were deleted on the timeline.'))
  let work = plan.some((p) => p === 'make' || p === 'time') || gone > 0 || moved(project, rows)
  if (work && ((stays && !said) || plan.includes('time'))) notes.push(STAYS)
  const locked = postersLocked(project)
  // It stood when the rows were made ready, and was deleted since.
  const unplaced = rows.findIndex((row, i) => plan[i] === 'make' && !row.poster)
  const room = work && !locked && unplaced < 0 ? arrange(project, rows, plan, { ...on, live: clock.by === 'talk' }) : null
  const under = clock.by === 'talk' ? null : songUnder(project, room?.blocks ?? blocksOf(project.clips, project.settings.fps), clock)
  if (!work && stays && !locked && under) {
    // The posters stand as they are to, and the song under them does not: a logo was put behind them, or somebody has said that it is one.
    work = under.project.clips !== project.clips
    if (work) notes.push(...songNote(under))
  }
  const song = under?.lacks && clock.again && clock.again !== 'unread' ? { name: songName(project, clock.again.clip), plays: clock.again.once ? ('once' as const) : ('again' as const) } : undefined
  const { short, ...times } = on
  // Where it is played again, or the person wants it once, that is said by itself.
  if (short && !song) notes.push(short === 1 ? 'The song ends before the last poster.' : `The song ends before the last ${short} posters.`)
  const all = { ...times, ...(short && !song ? { short } : {}), gone, notes, ...(song ? { song } : {}) }

  if (!work) return { ...all, problem: NOTHING_CHANGED }
  if (locked) return { ...all, problem: LOCKED }
  if (unplaced >= 0) return { ...all, problem: `Line ${unplaced + 1}: ${GONE[0].toLowerCase()}${GONE.slice(1)}.` }
  // Null where only the song under them is another one.
  const full = room?.full
  return {
    ...all,
    problem: full ? `There is no room for the posters: the timeline already has ${count(full.has, 'track', 'tracks')} and they need ${full.needs} more. ${TRACKS}` : null
  }
}

/** What becomes of the song under posters that stand like this. Null: there is nobody to say, for its beats are still being found. */
export function songUnder(project: Project, blocks: readonly { from: number; to: number }[], { again }: Clock): SongEnded | null {
  const posters = blocks.length > 0 ? { from: blocks[0].from, to: blocks[blocks.length - 1].to } : null
  if (again !== 'unread') return songEnded(project, posters, again)
  // Nobody listens to a song that is there for as long as they are: it ends with them all the same.
  const song = lastUnder(project, songsFor(songsWhole(project)))
  return posters && song && clipEnd(song) >= posters.to ? songEnded(project, posters) : null
}
/** What will become of the song, where nothing but that is new. Of one that is muted nothing is said. */
function songNote({ project, said, lacks }: SongEnded): string[] {
  if (said === SONG_REPEATS) return [SONG_WILL_REPEAT]
  if (said === SONG_ENDS) return [SONG_WILL_END]
  const song = lastUnder(project, songsFor(project))
  if (!song) return []
  // Faded out by hand, or with another sound behind it, it is over before they are and is not repeated.
  return [lacks || clipEnd(song) <= blocksOf(project.clips, project.settings.fps).at(-1)!.to ? SONG_PLAYS_ONCE : SONG_GOES_ON]
}
const songName = (project: Project, clipId: string): string => {
  const { assetId } = project.clips.find((c) => c.id === clipId) ?? {}
  return project.assets.find((a) => a.id === assetId)?.name ?? ''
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
