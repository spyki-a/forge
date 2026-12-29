import { isSixDigitColour } from '../render/cardColour'
import { designOf } from './layouts'
import { DOT_LEAST, DOT_MOST, FIRST_LOOK } from './looks'
import { LEAST_SECONDS, MOST_SECONDS } from './times'
import type { BigWords, PosterChoice, PosterList, PosterLook, PosterPart, PosterPick, PosterPicture, Said, TalkList, TalkPick } from './types'
import { linesOf, MOST_TYPED, wordsOf } from './words'

/**
 * The posters of a project that came from a file, which anybody may have
 * written: each choice is one the tile could have made, or it is gone and the
 * line chooses anew. Called by project/sanitize.ts, the one door, which hands
 * in what an id may be. What a newer version put beside these is kept.
 */

const GETS = ['poster', 'label', 'nothing']
/** A line of a talk that somebody wrote into the file: longer than anything said in one breath. */
const MOST_SAID = 400
/** More people than anybody films talking. */
const MOST_HEADS = 12
/** More lines than three hours of talk have. */
const MOST_LINES = 5000

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
/** The name of an asset or a prop. */
const isName = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200

const CHOICES: readonly PosterChoice[] = ['big', 'pictures', 'design', 'seconds']
const TIMINGS = ['song', 'voice', 'length']
const PARTS = ['ground', 'shape', 'picture', 'over', 'lead', 'big', 'tail']
const ROLES = ['paper', 'accent', 'ink', 'light']
/** More photos than anybody adds for thirty posters. */
export const MOST_ADDED = 200
/** The inputs of any line a poster can hold are far shorter (inputs.ts). */
const MOST_INPUTS = 4000

const bigOf = (value: unknown, line: string): BigWords | undefined => {
  if (!isRecord(value)) return undefined
  const { from, count } = value
  if (!Number.isInteger(from) || !(count === 1 || count === 2 || count === 3)) return undefined
  return (from as number) >= 0 && (from as number) + count <= wordsOf(line).length ? { from: from as number, count } : undefined
}

function picturesOf(value: unknown): PosterPicture[] | undefined {
  if (!Array.isArray(value)) return undefined
  const all = value.slice(0, 3).flatMap((one): PosterPicture[] => {
    if (!isRecord(one)) return []
    // A video that does not say where it begins gets that from its line (pictures.ts `withBegins`).
    const from = isNumber(one.from) && one.from >= 0 && one.from <= MOST_TIME ? { from: one.from } : {}
    return isName(one.asset) ? [{ asset: one.asset, ...from }] : isName(one.prop) ? [{ prop: one.prop }] : []
  })
  // One that cannot be read is not a wish for words only.
  return all.length > 0 || value.length === 0 ? all : undefined
}

/** A day, in seconds: no film is longer. */
const MOST_TIME = 86_400

/** What was chosen for a line, by 3dit or by the person: each choice that is one, and the others gone. */
export function choicesOf(value: Record<string, unknown>, line: string): Omit<PosterPick, 'id'> {
  const { big: bigIs, pictures: picturesAre, design: designIs, seconds: secondsAre, own: ownIs, built: builtIs, at: atIs, ...rest } = value
  const big = bigOf(bigIs, line)
  const pictures = picturesOf(picturesAre)
  const design = typeof designIs === 'string' && designIs.length < 40 && designOf(designIs) ? designIs : undefined
  const seconds = isNumber(secondsAre) ? Math.min(MOST_SECONDS, Math.max(LEAST_SECONDS, secondsAre)) : undefined
  const made = { ...(big ? { big } : {}), ...(pictures ? { pictures } : {}), ...(design ? { design } : {}), ...(seconds !== undefined ? { seconds } : {}) }
  // Nobody chose what is not there. In the order they were chosen: the last wish counts (change.ts).
  const own = Array.isArray(ownIs) ? [...new Set(ownIs.slice(0, 50))].filter((what): what is PosterChoice => CHOICES.includes(what) && what in made) : []
  const at = placeOf(atIs)
  return { ...rest, ...made, ...(own.length > 0 ? { own } : {}), ...(typeof builtIs === 'string' && builtIs.length <= MOST_INPUTS ? { built: builtIs } : {}), ...(at ? { at } : {}) }
}

function placeOf(value: unknown): PosterPick['at'] {
  if (!isRecord(value)) return undefined
  const { by, from, to } = value
  if ((by !== 'song' && by !== 'voice') || !isNumber(from) || !isNumber(to)) return undefined
  return from >= 0 && to > from && to <= MOST_TIME ? { by, from, to } : undefined
}

function lookOf(value: unknown): PosterLook {
  if (!isRecord(value)) return FIRST_LOOK
  const colour = (key: 'paper' | 'accent' | 'ink'): string => (isSixDigitColour(value[key]) ? value[key] : FIRST_LOOK[key])
  const { light, ...rest } = value
  return {
    ...rest, id: 'dots', paper: colour('paper'), accent: colour('accent'), ink: colour('ink'), ...(isSixDigitColour(light) ? { light } : {}),
    dot: isNumber(value.dot) ? Math.min(DOT_MOST, Math.max(DOT_LEAST, value.dot)) : FIRST_LOOK.dot,
    letters: value.letters === 'typed' ? 'typed' : 'capitals'
  }
}

/** The typed lines and their picks, a pick for every line and none more; null for what is no list of lines. Ids are the clips' own kind (`isKey`), and no two are the same: a poster is found by its line's. */
export function savedPosters(value: unknown, isKey: (id: unknown) => id is string): PosterList | null {
  if (!isRecord(value) || typeof value.words !== 'string') return null
  const words = value.words.slice(0, MOST_TYPED)
  const picks = Array.isArray(value.lines) ? value.lines : []
  const taken = new Set<string>()
  const idFor = (id: unknown, at: number): string => {
    let own = isKey(id) && id.length <= 100 ? id : `line-${at}`
    for (let n = 1; taken.has(own); n++) own = `line-${at}-${n}`
    taken.add(own)
    return own
  }
  const { timing, photos: photosAre, songs: songsAre, songOnce, ...rest } = value
  const photos = Array.isArray(photosAre) ? [...new Set(photosAre.filter(isName))].slice(0, MOST_ADDED) : []
  const songs = Array.isArray(songsAre) ? [...new Set(songsAre.filter(isName))].slice(0, MOST_ADDED) : []
  return {
    ...rest, words, look: lookOf(value.look),
    lines: linesOf(words).map((line, i) => {
      const pick = isRecord(picks[i]) ? picks[i] : {}
      return { ...choicesOf(pick, line), id: idFor(pick.id, i) }
    }),
    ...(photos.length > 0 ? { photos } : {}),
    ...(TIMINGS.includes(timing as string) ? { timing: timing as PosterList['timing'] } : {}),
    ...(songs.length > 0 ? { songs } : {}),
    ...(songOnce === true ? { songOnce } : {})
  }
}

/** Heads as the person finder sees them: near the picture, and few. */
function headsOf(value: unknown): NonNullable<TalkPick['heads']> {
  if (!Array.isArray(value)) return []
  return value.slice(0, MOST_HEADS).flatMap((one) => {
    if (!isRecord(one)) return []
    const { x, y, width, height } = one
    const near = (v: unknown): v is number => isNumber(v) && Math.abs(v) <= 2
    return near(x) && near(y) && near(width) && near(height) && width > 0 && height > 0 ? [{ x, y, width, height }] : []
  })
}

/** A stretch of a file. */
function saidOf(value: unknown): Said | null {
  if (!isRecord(value)) return null
  const { asset, from, to } = value
  return isName(asset) && isNumber(from) && isNumber(to) && from >= 0 && to > from && to <= MOST_TIME * 1000 ? { asset, from, to } : null
}

/** The lines of a talk (`Project.talk`); null for what is no list of them. One that does not say where it is said is none. */
export function savedTalk(value: unknown, isKey: (id: unknown) => id is string): TalkList | null {
  if (!isRecord(value) || !Array.isArray(value.lines)) return null
  const taken = new Set<string>()
  const lines = value.lines.slice(0, MOST_LINES).flatMap((one, i): TalkPick[] => {
    if (!isRecord(one)) return []
    const said = saidOf(one.said)
    if (!said) return []
    let id = isKey(one.id) && one.id.length <= 100 ? one.id : `said-${i}`
    for (let n = 1; taken.has(id); n++) id = `said-${i}-${n}`
    taken.add(id)
    const { gets: getsIs, words: wordsAre, getsOwn, sure, held, heads: headsAre, ...rest } = one
    const heads = headsOf(headsAre)
    const gets = GETS.includes(getsIs as string) ? (getsIs as TalkPick['gets']) : undefined
    const words = typeof wordsAre === 'string' && wordsAre.trim() !== '' && !/[\r\n]/.test(wordsAre) ? wordsAre.slice(0, MOST_SAID) : undefined
    // Its words are the transcript's, which is not here: its big words are held to its own when they are read (`bigOf`).
    const pick = choicesOf(rest, words ?? 'x '.repeat(200))
    return [{
      ...pick, id, said, ...(gets ? { gets } : {}), ...(gets && getsOwn === true ? { getsOwn } : {}), ...(words ? { words } : {}), ...(sure === true ? { sure } : {}), ...(held === true && gets === 'nothing' && getsOwn !== true ? { held } : {}),
      ...(heads.length > 0 ? { heads } : {})
    }]
  })
  // Nothing ticked is an answer too: then no line is read.
  const { of: ofIs, pauses: pausesAre, ...rest } = value
  const pauses = Array.isArray(pausesAre) ? pausesAre.slice(0, MOST_LINES).flatMap((one) => saidOf(one) ?? []) : []
  const of = Array.isArray(ofIs) ? [...new Set(ofIs.filter(isName))].slice(0, MOST_ADDED) : undefined
  return { ...rest, lines, ...(of ? { of } : {}), ...(pauses.length > 0 ? { pauses } : {}), look: lookOf(value.look) }
}

/** A clip's mark, or null: then it is a clip like any other, that no Build takes. */
export function savedPart(value: unknown, isKey: (id: unknown) => id is string): PosterPart | null {
  if (!isRecord(value) || !isKey(value.line) || value.line.length > 100 || !PARTS.includes(value.part as string)) return null
  const { role, edge, design, of, later, talk, ...rest } = value
  const known = (one: unknown): boolean => ROLES.includes(one as string)
  return {
    ...rest, line: value.line, part: value.part as PosterPart['part'], design: isName(design) ? design : '',
    of: typeof of === 'string' && of.length <= MOST_INPUTS ? of : '',
    ...(talk === true ? { talk } : {}),
    ...(known(role) ? { role: role as PosterPart['role'] } : {}), ...(known(edge) ? { edge: edge as PosterPart['edge'] } : {}),
    ...(isNumber(later) && later >= 0 && later <= MOST_TIME ? { later } : {})
  }
}
