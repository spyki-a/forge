import { FILM_MOST, type CutFacts, type Cutout, type FilmRun, type FilmStretch, type PrintLook } from './cutout'
import { NOT_A_LOCAL_FILE, isLocalAbsolutePath } from './localPath'
import { isSixDigitColour } from './render/cardColour'
import { DOT_LEAST, DOT_MOST, PRINT_LONGEST } from './render/dots'
import { MAX_SPEED, MIN_SPEED } from './render/speed'

/**
 * Cutting out and printing pictures, between the window and main
 * (src/main/cutouts.ts): what is in a picture, and the picture in printed dots.
 *
 * Whoever asks gives two names. `id` is one press: its finding and its printing
 * carry the same one, and so do the progress and the Stop. `for` is what the
 * press is about, a clip or the posters: a newer call for the same thing stops
 * the older one, and calls for other things wait their turn.
 *
 * The page gives pictures, parts, colours and sizes. Where a matte is kept and
 * what a print is called are main's.
 */
export const CUTOUT_CHANNELS = {
  /** FindRequest → FoundPicture[], in the order asked. Rejects only with "Cancelled". */
  find: 'cutout:find',
  /** FilmsRequest → FoundFilm[], in the order asked. Rejects only with "Cancelled". */
  films: 'cutout:films',
  /** PrintRequest → PrintedPicture[], in the order asked. */
  print: 'cutout:print',
  /** CutoutCancelRequest → nothing. Stops that press, whichever call it is in. */
  cancel: 'cutout:cancel',
  /** CutoutProgress, main to the window. */
  progress: 'cutout:progress'
} as const

export interface FindRequest {
  id: string
  for: string
  /** Whole paths of pictures. */
  pictures: string[]
}

/**
 * Why a picture is to be printed whole: `none`, there is no clear person or
 * thing in it; `finder`, the subject finder is not on this computer; `helper`,
 * the AI helper is not; `failed`, this picture could not be cut.
 */
export type WholeBecause = 'none' | 'finder' | 'helper' | 'failed'

/**
 * What is in one picture. `cut` is how it can be cut out: by the finder's
 * matte, which is then kept, by its own clear parts, or not at all, and
 * `because` says why not. A picture that cannot be read is `gone`.
 */
export type FoundPicture =
  | { path: string; cut: 'subject' | 'clear'; facts: CutFacts }
  | { path: string; cut: 'whole'; facts: CutFacts; because: WholeBecause }
  | { path: string; gone: true }

export interface FilmAsk {
  /** Whole path of a video. */
  path: string
  film: FilmStretch
}

export interface FilmsRequest {
  id: string
  for: string
  films: FilmAsk[]
}

/**
 * Who is in a stretch of a video. The facts are of all of it, not of one
 * frame. `still` are two small pictures of its middle for the rows, whole
 * paths: all of the frame, and the person alone with the rest clear.
 * `because` 'finder' is the person finder here. `ends`: the second its last
 * picture ends, when the file says it; its sound may go on, and a stretch past
 * it shows that picture. `gone`: the file is not there. `unread`: it is, and
 * could not be read now (`full`: for want of room on the disk).
 */
export type FoundFilm =
  | { cut: 'subject'; facts: CutFacts; still: { whole: string; cut: string }; ends?: number }
  | { cut: 'whole'; facts: CutFacts; still: { whole: string }; because: WholeBecause; ends?: number }
  | { gone: true }
  | { unread: true; full?: true }

/** One picture to print, and how large it will be seen: the dots are of the canvas, not of the picture. */
export interface PrintAsk extends Pick<Cutout, 'cut' | 'box' | 'look'> {
  picture: string
  /** Of a video: these frames of it, printed as a film. */
  film?: FilmStretch
  /** How wide that part of the picture stands on the canvas, in its pixels. */
  shown: number
  /** The canvas's shorter side, in pixels. */
  side: number
  /** Of a film that was printed before and is not here: the size it had, and the dot its name says (`cellIn`), in place of what `shown` and `side` give. The clip that shows it may have been drawn larger or smaller since. */
  as?: { width: number; height: number; cell: number | null }
}

export interface PrintRequest {
  id: string
  for: string
  prints: PrintAsk[]
  /** This request is one of several of the same press, each landing by itself: which, and of how many. Its progress says so. */
  row?: { at: number; of: number }
}

/** A print on disk. `frames` and `matte` are a film's: how long it is, and what of it is seen when the person is cut out. */
export interface PrintedFile {
  path: string
  width: number
  height: number
  size: number
  frames?: number
  matte?: string
}

/**
 * A print on disk, with the size an asset records; or what was not there to
 * make it from: `picture`, its file; `cut`, the matte of a photo's `subject`
 * (ask `find` for it); of a video, whose person is found anew for each print,
 * the person `finder`, or the `helper` it runs in.
 */
export type PrintedPicture = PrintedFile | { missing: 'picture' | 'cut' | 'finder' | 'helper' }

export interface CutoutCancelRequest {
  id: string
}

export interface CutoutProgress {
  id: string
  stage: 'find' | 'print'
  /** Which of how many, from 1. */
  at: number
  of: number
  /** It is of a video. */
  film?: true
  /** The finder, or the printing of another film, is still at work, and this one waits for it. */
  waiting?: boolean
}

/**
 * Prints made with no press of the window's: a project's, when it opens or its
 * photo is found (src/main/openPrints.ts). Their progress carries an id that
 * begins with this, `of` 0 when they are done; it can be stopped like any other.
 */
export const NO_PRESS = 'again:'
export const madeWithNoPress = (id: string): boolean => id.startsWith(NO_PRESS)

/* -------------------------------------------------------- the files' names */

/**
 * A print's name carries its cell, in hundredths of its own pixels: the one
 * thing about it that its record (Cutout) does not say, and without which it
 * could not be made again as it was. `uncut` is a stand-in: the picture printed
 * whole, because the matte its record asks for is not on this computer. A
 * film's `matte` stands beside its colours, under the same key and cell.
 */
const PRINT_NAME = /^[0-9a-f]{16}-(\d{2,6})(?:(\.uncut)?\.(?:png|mp4)|\.matte\.mp4)$/

const ENDINGS = { cut: '.png', uncut: '.uncut.png', film: '.mp4', 'uncut-film': '.uncut.mp4', matte: '.matte.mp4' } as const
export type PrintKind = keyof typeof ENDINGS

export const printName = (key: string, cell: number, kind: PrintKind): string => `${key}-${Math.round(cell * 100)}${ENDINGS[kind]}`

/** The cell in a print's file name, or null for a name 3dit does not make. Split on both separators: the project may be another computer's. */
export function cellIn(path: string): number | null {
  const cell = Number(PRINT_NAME.exec(path.split(/[\\/]/).pop() ?? '')?.[1] ?? 0) / 100
  return cell > 0 ? cell : null
}

/** Whether this print stands in for a cut-out that is not on this computer. */
export const isUncut = (path: string): boolean => PRINT_NAME.exec(path.split(/[\\/]/).pop() ?? '')?.[2] !== undefined

/* ------------------------------------------------------------- the words */

/** Under a photo that was printed whole though its person or thing was asked for (WholeBecause). With no AI helper the line has the button that opens Settings in its middle. */
export const NOTHING_FOUND = 'No clear person or thing was found in this photo, so the whole photo is printed.'
export const NEEDS_THE_FINDER = 'The subject finder cuts people and things out of their photos. Without it the whole photo is printed.'
export const WITHOUT_IT_WHOLE = 'Without it the whole photo is printed.'
export const CUTTING_FAILED = 'This photo could not be cut out.'
/** The same of a video, whose finder is the person finder. */
export const NO_PERSON_FOUND = 'No clear person was found in this part of the video, so all of it is printed.'
export const NEEDS_THE_PERSON_FINDER = 'The person finder cuts people out of a video. Without it all of the picture is printed.'
export const FILM_WITHOUT_IT_WHOLE = 'Without it all of the picture is printed.'
export const FILM_CUTTING_FAILED = 'This video could not be cut out.'
export const FILM_NOT_READ = 'This video could not be read.'
/** Where only a cut-out will do and there is none: a design that is for one, or a poster that stands with one. Without their full stop, for a row says them. */
export const TO_CUT_THEM = { finder: 'To cut the person out, 3dit needs the person finder', helper: 'To cut the person out, 3dit needs the AI helper', failed: 'The person in this video could not be cut out' } as const
export const TO_CUT_A_PHOTO = { finder: 'To cut a photo out, 3dit needs the subject finder', helper: 'To cut a photo out, 3dit needs the AI helper', failed: 'This photo could not be cut out' } as const
/** A project from another computer, whose cut-outs stand whole (isUncut); or a colour changed on a cut-out whose outline has gone and which cannot be cut again now: it stays as it is. */
export const CUT_NOT_HERE = 'The cut-outs are not on this computer.'
export const MAKE_THEM_AGAIN = 'Make them again'
/** While they are. `left` counts the clips. */
export const makingAgain = (left: number): string => `Making them again… ${left} left`
/** Said once when such a project opens. The button is in the Upload tile. */
export const CUTS_LEFT_BEHIND = 'The cut-outs are not on this computer, so their pictures are printed whole. Upload has a button that makes them again.'
/** Said once when a project opens without all of its printed pictures: its Stop was pressed, or there are more than MOST_PICTURES. */
export const PRINTS_LEFT = 'Not every printed picture was made. Upload has a button that makes the rest.'
/** On the Upload tile of a printed picture that is not here though its photo is (edit/print.ts isNotMade): one line of a tile, and what a pointer on it reads. */
export const NOT_MADE = 'Not made'
export const NOT_MADE_HINT = 'It is made when you put it on the timeline'
export const PRINTING_FAILED = 'The dots could not be printed. Try again.'

/** "Finding the person or thing in photo 2 of 4", "Printing 3 of 12"; of videos "Finding the person in video 1 of 2", "Printing moving picture 3 of 9". */
export function cutoutProgressLine({ stage, at, of, film, waiting }: Omit<CutoutProgress, 'id'>): string {
  if (waiting) return 'Waiting for the last picture to finish…'
  if (film && stage === 'print') return of > 1 ? `Printing moving picture ${at} of ${of}` : 'Printing the moving picture…'
  if (film) return of > 1 ? `Finding the person in video ${at} of ${of}` : 'Finding the person…'
  if (stage === 'print') return of > 1 ? `Printing ${at} of ${of}` : 'Printing…'
  return of > 1 ? `Finding the person or thing in photo ${at} of ${of}` : 'Finding the person or thing…'
}

/**
 * A video that is looked at for its person: one after the other, or stretch
 * after stretch of the `talk`. Without the person finder nobody is found, and
 * the page says so: then it is only looked at.
 */
export function lookingLine({ at, of }: Pick<CutoutProgress, 'at' | 'of'>, finder: boolean, talk = false): string {
  if (!finder && of === 1) return 'Looking at your video'
  if (talk && of === 1) return 'Finding you in your video'
  if (talk) return finder ? `Finding you in part ${at} of ${of}` : `Looking at your video, part ${at} of ${of}`
  return finder ? cutoutProgressLine({ stage: 'find', at, of, film: true }) : `Looking at video ${at} of ${of}`
}

/** At the window's foot while a project's own are made (NO_PRESS). */
export const ofTheProjectLine = ({ at, of }: Pick<CutoutProgress, 'at' | 'of'>): string => `Printing the pictures of this project, ${at} of ${of}`

/** To an Export while they are: `left` of those a press has printed all at once. */
export const stillPrinting = (how: Pick<CutoutProgress, 'at' | 'of'> | { left: number }): string =>
  `The pictures of this project are still being printed, ${'left' in how ? `${how.left} left` : `${how.at} of ${how.of}`}. Export when they are there.`

/* ------------------------------------------------------- what is let in */

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 100
const between = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && value >= least && value <= most
const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

function lookOf(value: unknown): PrintLook | null {
  const { kind, dot, ink, paper, ground } = fieldsOf(value)
  if (kind !== 'dots' || !between(dot, DOT_LEAST, DOT_MOST) || !isSixDigitColour(ink) || !isSixDigitColour(paper)) return null
  if (ground !== undefined && !isSixDigitColour(ground)) return null
  return { kind, dot, ink, paper, ...(ground === undefined ? {} : { ground }) }
}

/**
 * How a picture is cut and printed, all of it or nothing, for a record in a
 * project file and for a page's request alike.
 */
export function printOf(value: unknown): Pick<Cutout, 'cut' | 'box' | 'look'> | null {
  const { cut, box, look } = fieldsOf(value)
  const { x, y, width, height } = fieldsOf(box)
  const checked = lookOf(look)
  if ((cut !== 'subject' && cut !== 'clear' && cut !== 'whole') || !checked) return null
  if (!between(x, 0, 1) || !between(y, 0, 1) || !between(width, 0.001, 1) || !between(height, 0.001, 1)) return null
  // A hair over the edge is a rounding; more is not a part of the picture.
  if (x + width > 1.0001 || y + height > 1.0001) return null
  return { cut, box: { x, y, width, height }, look: checked }
}

/** A day of film: more than any file here has. */
const LATEST = 86_400

function runOf(value: unknown): FilmRun | null {
  const { at, frames, speed, to } = fieldsOf(value)
  const isSpeed = (v: unknown): v is number | undefined => v === undefined || between(v, MIN_SPEED, MAX_SPEED)
  if (!between(at, 0, LATEST) || !Number.isInteger(frames) || (frames as number) < 1 || !isSpeed(speed) || !isSpeed(to)) return null
  return { at, frames: frames as number, ...(speed === undefined ? {} : { speed }), ...(to === undefined ? {} : { to }) }
}

/**
 * Which frames of a film are meant, all of it or nothing, for a record in a
 * project file and for a page's request alike: a print of it is made without a
 * press when a project opens, so its length is held here.
 */
export function filmOf(value: unknown): FilmStretch | null {
  const { fps, runs } = fieldsOf(value)
  if (!between(fps, 0, 240) || fps === 0 || !Array.isArray(runs) || runs.length === 0 || runs.length > FILM_MOST.runs) return null
  const checked = runs.map(runOf)
  if (checked.some((run) => run === null)) return null
  const all = checked as FilmRun[]
  return all.reduce((sum, run) => sum + run.frames, 0) <= Math.round(FILM_MOST.seconds * fps) ? { fps, runs: all } : null
}

/** More than any press asks for: thirty posters of three pictures. And no more than this many prints are made for a project with nobody pressing. */
export const MOST_PICTURES = 200

/*
 * No refusal repeats what was sent: it would put a person's file name in the log.
 */
function pressOf(payload: unknown): { id: string; for: string } {
  const { id, for: about } = fieldsOf(payload)
  if (!isId(id) || !isId(about)) throw new Error('Cutting out expects the id of its press and what it is for')
  return { id, for: about }
}
function listOf(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.length > MOST_PICTURES) throw new Error('Cutting out expects a list of pictures')
  return value
}
function pictureOf(value: unknown): string {
  if (typeof value !== 'string' || !isLocalAbsolutePath(value)) throw new Error(NOT_A_LOCAL_FILE)
  return value
}

export function findRequest(payload: unknown): FindRequest {
  return { ...pressOf(payload), pictures: listOf(fieldsOf(payload).pictures).map(pictureOf) }
}

export function filmsRequest(payload: unknown): FilmsRequest {
  const films = listOf(fieldsOf(payload).films).map((value): FilmAsk => {
    const { path, film } = fieldsOf(value)
    const checked = filmOf(film)
    if (!checked) throw new Error('Cutting out of a video expects which of its frames')
    return { path: pictureOf(path), film: checked }
  })
  return { ...pressOf(payload), films }
}

/** Even, and no larger than 3dit makes one: the size is a project file's word. */
function madeAs(value: unknown): PrintAsk['as'] | null {
  if (value === undefined) return undefined
  const { width, height, cell } = fieldsOf(value)
  const side = (v: unknown): v is number => between(v, 2, PRINT_LONGEST) && v % 2 === 0
  return side(width) && side(height) && (cell === null || between(cell, 0.1, 10_000)) ? { width, height, cell } : null
}

export function printRequest(payload: unknown): PrintRequest {
  const { prints: asked, row } = fieldsOf(payload)
  const prints = listOf(asked).map((value): PrintAsk => {
    const { picture, shown, side, film, as } = fieldsOf(value)
    const print = printOf(value)
    const frames = film === undefined ? undefined : filmOf(film)
    const was = madeAs(as)
    // A video has no clear parts of its own that could cut it out.
    if (!print || frames === null || was === null || (frames && print.cut === 'clear') || (was && !frames) || !between(shown, 1, 100_000) || !between(side, 1, 100_000))
      throw new Error('Printing expects a part of a picture, its colours and its size')
    return { ...print, picture: pictureOf(picture), ...(frames ? { film: frames } : {}), shown, side, ...(was ? { as: was } : {}) }
  })
  const { at, of } = fieldsOf(row)
  return { ...pressOf(payload), prints, ...(between(at, 1, MOST_PICTURES) && between(of, 1, MOST_PICTURES) ? { row: { at, of } } : {}) }
}

/** The id of the press to stop. */
export function cutoutCancelRequest(payload: unknown): string {
  const { id } = fieldsOf(payload)
  if (!isId(id)) throw new Error('Stopping a cut-out expects the id of its press')
  return id
}
