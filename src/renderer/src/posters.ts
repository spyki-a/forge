import { FILM_MOST } from '@shared/cutout'
import { cutoutProgressLine, type PrintedFile, type WholeBecause } from '@shared/cutoutCalls'
import { isPhoto } from '@shared/edit/photos'
import { filmSeconds } from '@shared/edit/print'
import { withPropSounds, withRemadeSounds } from '@shared/edit/propSounds'
import { withoutLooks } from '@shared/director/eyes'
import { readLook } from '@shared/director/look'
import type { CompletionRequest } from '@shared/director/provider'
import { caughtError, unwrapError } from '@shared/errorText'
import { matchPhotos, MOST_LOOKED, seenWords, type SeenPhoto, type Told } from '@shared/posters/ask'
import { givingWay, withBegin, withBig, withDesign, withLook, withoutDesign, withPictures, withSeconds } from '@shared/posters/change'
import { laidFrom, LOCKED, NOTHING_CHANGED, planPosters, postersLocked, readyRows, rowPlan, type PosterPlan, type RowPlan } from '@shared/posters/build'
import { dressPosters, dressPrints, type DressSetting } from '@shared/posters/dress'
import { filmsNeeded, typedUnder, withFilms, type FilmNeed } from '@shared/posters/films'
import { inputsOf, readInputs } from '@shared/posters/inputs'
import { clearPosters as withoutPosters, layPosters, posterCount, standsWhole, type Laid } from '@shared/posters/lay'
import { BIG_FACES, SMALL_FACE, measureWith, type Measure } from '@shared/posters/letters'
import { beingWritten, divideLine, followPicks } from '@shared/posters/lines'
import { designOf } from '@shared/posters/layouts'
import { FIRST_LOOK } from '@shared/posters/looks'
import { dealNewPhotos, fillPicks, matchLines, MOST_POSTERS, notShown, notShownNote, NOT_READY, notSeenNote, offersFor, onNoPosterNote, photoOn, placeRow, takeMatched, without, type Offer, type PosterSetting, type RowPoster } from '@shared/posters/pick'
import { photosToDeal, samePicture, stretchOf, withBegins } from '@shared/posters/pictures'
import type { KnownPicture, PrintWant } from '@shared/posters/place'
import { MOST_ADDED } from '@shared/posters/saved'
import { fromTypedView, typedView } from '@shared/posters/talk'
import { secondsOf } from '@shared/posters/times'
import { isFilm, type BigWords, type PosterList, type PosterLook, type PosterPick, type PosterPicture } from '@shared/posters/types'
import { linesOf, MOST_TYPED } from '@shared/posters/words'
import { facesFor } from '@shared/render/textPaint'
import { foundAgain } from '@shared/project/relink'
import type { ModelStatus } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import type { MediaAsset, Project } from '@shared/timeline'
import { faceSettled, useCatalog } from './catalog'
import type { DrawnPart } from './posterCanvas'
import { NotCut, PictureGone, propName, type PosterPictures, type Shown } from './posterPictures'
import type { PersonFinderState } from './personFinder'
import { createPosterTimes, type PosterTimesState } from './posterTimes'

/**
 * "My words, my photos" (the Narration tile), the store's half: the typed
 * lines, what is chosen for each, the pictures cut out and printed, and Build.
 * What a poster is, is shared/posters/'s; nothing about a design is here.
 *
 * WHAT IS TYPED is ahead of the project for a moment (`posterDraft`). Every
 * key writing the project would draw the timeline and the picture again, and
 * a press of Undo would take back one letter. It is written after a rest, on
 * leaving the box, and by everybody who reads or replaces the project (save,
 * autosave, undo, New, Open: `settlePosters`), one undo step a visit.
 *
 * WHAT 3DIT FINDS OUT BY ITSELF, a photo's outline and so its row's design,
 * lands without an undo step: it is no change of the person's.
 *
 * NOTHING IS PLACED HALF. A build, and a new look on posters that stand,
 * print everything first and then write the project once.
 */
export interface PosterWork {
  /** What it is doing, for the line at the foot. */
  line: string
  at: number
  of: number
}

export interface PosterPhotos {
  here: number
  used: number
  away: number
  /** The videos that were added here, when there are some. No line gets one by itself. */
  videos?: { here: number; used: number }
}

/** What is drawn of a poster that is read off its clips. */
export interface StandingPoster {
  parts: DrawnPart[]
}

export interface PostersState extends PosterTimesState {
  /** The list as it is typed, ahead of the project's; null when the project has all of it. */
  posterDraft: PosterList | null
  /** A look on its way to posters that stand, until all of them wear it: the tile shows it already. */
  posterLook: PosterLook | null
  /** Goes up when a picture's outline is known or a face is loaded: every row may be another one. */
  posterNews: number
  /** Goes up when small prints are here, for the rows' pictures. */
  posterPrints: number
  /** The row that is open, by its line. */
  posterOpen: string | null
  /** The photo whose person or thing is being found now, or the video whose person is (`film`), for the line under the photos. */
  posterCutting: { at: number; of: number; film?: true } | null
  /** The first page is on screen, with its three posters. */
  posterSamples: boolean
  postersBuilding: boolean
  /** What Build, or a new look, is doing now. */
  posterWork: PosterWork | null
  /** What the last Build did, said at the foot until something is changed. */
  posterNote: string | null
  /** What became of the last things dropped here that are no pictures. */
  posterDropNote: string | null
  /** The lines that are to be divided, the one the AI model is asked about now first. */
  posterDividing: readonly string[]
  /** What Match photos is doing now, or null. */
  posterMatching: string | null
  /** What came of the last Match photos (`posterMatchSaid` says it). */
  posterMatchNote: string | null

  /** The tile is on screen, or something it reads has changed: faces, outlines and small prints are asked for. `opened`: it has just come up, and what could not be read is tried once more. */
  refreshPosters: (opened?: boolean) => void
  typePosterWords: (words: string) => void
  /** What was typed goes into the project now. `leaving`: the visit to the box is over, and what is typed next is another undo step. */
  settlePosters: (leaving?: boolean) => void
  /** Files dropped on the tile, or picked with Add photos. */
  addPosterPhotos: (paths: string[]) => Promise<void>
  pickPosterPhotos: () => Promise<void>
  setPosterBig: (line: string, big: BigWords) => void
  /** Empty: words only. */
  setPosterPictures: (line: string, pictures: PosterPicture[]) => void
  /** Where in its video a line's poster begins to show it, in seconds: one undo step, and the person in it is looked for again. */
  setPosterBegins: (line: string, asset: string, from: number) => void
  setPosterDesign: (line: string, design: string) => void
  /** The design cannot hold the line: 3dit finds another one. */
  freePosterDesign: (line: string) => void
  /** Null: by the length of the line. */
  setPosterSeconds: (line: string, seconds: number | null) => void
  /** For all of them, and for the posters that stand: printed first, then changed in one step. */
  setPosterLook: (patch: Partial<Omit<PosterLook, 'id'>>) => void
  dividePosterLine: (line: string) => Promise<void>
  /** The AI model picks a photo for each line whose picture the person has not chosen: one undo step, or nothing at all. */
  matchPosterPhotos: () => Promise<void>
  /** Stops it at once: the list is as it was. */
  cancelMatch: () => void
  openPosterRow: (line: string | null) => void
  showPosterSamples: (on: boolean) => void
  /** The photos that could not be cut out for want of the finder or the helper, or that failed, once more. */
  cutPosterPhotosAgain: () => void
  /** The same of the videos alone: the person finder is here. */
  cutPosterVideosAgain: () => void

  buildPosters: () => Promise<void>
  /** This line's poster is made again, whatever was changed on it by hand. */
  remakePoster: (line: string) => Promise<void>
  /** Stops Build or a new look: nothing of it lands. */
  cancelPosters: () => void
  /** Undo or Redo was pressed while posters are printed: they stop, for landing later they would write over what it brings back. True: nothing was done after the press that began them, and that press is what the Undo takes back. */
  interruptPosters: () => boolean
  /** The posters off the timeline. The lines stay. */
  clearPosters: () => void
  /** A project is closed: nothing goes on for it. */
  stopPosters: () => void

  /** The project with its lines' choices made to fit the video's shape as it is in it. */
  posterRefilled: (project: Project) => Project
  /** The list as the tile shows it. */
  posterList: () => PosterList
  /** One line as a poster, or why it is none. */
  posterRow: (line: string, pick: PosterPick) => RowPoster
  posterOffers: (line: string, pick: PosterPick) => Offer[]
  /** A line in another design, for its card. */
  posterIn: (line: string, pick: PosterPick, design: string) => RowPoster
  /** The small print of one of its pictures, or null while there is none. */
  posterPrint: (want: PrintWant) => string | null
  /** Where a picture stands on the disk. */
  posterPicturePath: (picture: PosterPicture) => string | null
  /** Of a video that a line shows: a small picture of the middle of what its poster shows. Null until it is found, and for a photo. */
  posterStill: (picture: PosterPicture) => string | null
  /** Why a photo or a video is printed whole, or null for one that is cut out or not known yet. */
  posterWhole: (picture: PosterPicture) => WholeBecause | null
  /** What is missing on this computer to cut the photos out, or null. */
  posterLacks: () => 'finder' | 'helper' | null
  /** The same for the people in the videos: `finder` is the person finder. */
  posterFilmsLack: () => 'finder' | 'helper' | null
  /** What Build will do and what is in its way. While a picture is still being cut out there is no plan and nothing in the way: Build waits for it. */
  posterPlan: () => { count: number; problem: string | null; plan: PosterPlan | null }
  /** The sentence for photos that no design can show. */
  posterNotShown: () => string | null
  /** How the photos stand: `here` are those that are dealt, `used` of them on the lines' posters, `away` are those added here or shown by a line whose files are not where they were. */
  posterPhotos: () => PosterPhotos
  /** A poster as it stands on the timeline, for a line it is still what the line asks for while its picture cannot be read. */
  posterStanding: (line: string, pick: PosterPick) => StandingPoster | null
  /** This line's poster was deleted on the timeline, and stays away until somebody asks for it. */
  posterAway: (line: string, pick: PosterPick) => boolean
  /** The posters stand on a locked track. */
  posterLocked: () => boolean
  /** What came of the last Match photos, for as long as nothing was done after it. */
  posterMatchSaid: () => string | null
  /** What the last Build did, for as long as nothing was done after it: an Undo of it must not leave the sentence standing. */
  posterSaid: () => string | null
}

interface Host extends PostersState, Pick<PersonFinderState, 'personModel' | 'personFetch' | 'askPersonFinder' | 'getPersonFinder'> {
  project: Project
  shelfTool: string | null
  projectGeneration: number
  dirty: boolean
  past: Project[]
  setPlayhead: (frame: number) => void
  update: (recipe: (project: Project) => Project) => void
  notify: (message: string, kind?: 'info' | 'error') => void
  importDropped: (paths: string[]) => Promise<void>
  helperStatus: SidecarStatus | null
  speechModel: Pick<ModelStatus, 'present'> | null
  transcribing: Record<string, { progress: number | null }>
  transcribeAsset: (assetId: string) => Promise<'done' | 'cancelled' | 'failed' | 'refused'>
  cancelTranscribe: (assetId: string) => void
}

export interface PostersStore {
  /** What is known of the pictures, and their prints: one for the app (posterPictures.ts). */
  pictures: PosterPictures
  get: () => Host
  set: (patch: Partial<PostersState> & { dirty?: boolean }) => void
  inOneStep: (key: object, write: () => void) => void
  /** The key the change is being made under (oneStep.ts `writeInStep`), or null. */
  stepNow: () => object | null
  /** Now, or after a drag that is held. */
  whenFree: () => Promise<void>
  /** Writes the project with no undo step. */
  land: (write: (project: Project) => Project) => void
  /** The same for a clip that is heard: the other sounds get the level they have beside it. */
  landSound: (write: (project: Project) => Project) => void
  /** Another build is running: its name's sentence, or null. */
  waits: () => string | null
  /** Draws the colour cards and the words that were just laid, one after the other. */
  draw: (solidClipIds: readonly string[], textClipIds: readonly string[]) => void
  /** Where the AI model finds the places to cut a line, or null: then the rule does it. */
  askDivision: (line: string) => Promise<readonly string[] | null>
  /** The AI model looks at those of these photos it has not seen yet: what it wrote of each stays in the project (`Project.vision`), and what it told in `told`. Rejects when it could not look. */
  lookAtPhotos: (photos: readonly string[], told: Told, looking: (at: number, of: number) => void, signal: AbortSignal) => Promise<void>
  /** The AI model's answer, or null for one that cannot be read. Rejects when there is none. */
  askModel: (request: CompletionRequest, signal: AbortSignal) => Promise<unknown>
}

export { propName }

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The posters on the first page's card: made as anybody's are, with the app's own pictures. */
export const SAMPLES: readonly { line: string; pick: PosterPick }[] = [
  { line: 'We said yes', pick: { id: 'sample-1', pictures: [{ prop: 'rings' }], design: 'foot.1' } },
  { line: 'She forgot her umbrella', pick: { id: 'sample-2', pictures: [{ prop: 'umbrella' }], design: 'red.0' } },
  { line: 'Best day ever', pick: { id: 'sample-3', pictures: [{ prop: 'camera' }], design: 'night.0' } }
]

/** The same objects each time they are answered: the rows ask in a selector, and a new one each time would draw them for ever. */
const NOT_KNOWN: RowPoster = { ok: false, why: NOT_READY, waits: true }
const NO_OFFERS: Offer[] = []
/** The faces are not loaded yet: nothing can be measured, and Build waits. */
const NO_PLAN = { count: 0, problem: null, plan: null }

const EMPTY: PosterList = { words: '', lines: [], look: FIRST_LOOK }
/** What is typed is written after this long a rest. */
export const TYPED_REST_MS = 400
/** The small prints wait for the hand to rest, or half a word would be printed. */
const FACE_REST_MS = 250
/** A colour that may still be moving under the pointer. */
const LOOK_REST_MS = 200
/** Stop stood where Clear comes in. */
export const CLEAR_WAITS_MS = 500
/** A Build, or a new look, that finds something new each time it has printed ends after this many rounds. */
const MOST_ROUNDS = 6

export const NO_PICTURE = 'Only photos and videos go on posters. What you dropped is in Upload.'
export const PICTURE_GONE = 'A picture is missing. Press it and choose another one.'
export const LINES_TAKEN_BACK = 'Undo took back your lines in Narration. Redo brings them back.'
const printedAgain = (lines: readonly number[]): string =>
  lines.length === 1 ? `Line ${lines[0]} has its moving picture printed again.` : `Lines ${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]} have their moving pictures printed again.`
const PRINTED_AGAIN = 'The moving pictures are printed again.'
const NOTHING_PLACED = 'Nothing was placed.'
const STAYS_AS_IT_WAS = 'The moving picture that was there stays as it is.'
const LOOK_AS_IT_WAS = 'The posters are as they were.'
export const BUILD_STOPPED = `The posters were stopped. ${NOTHING_PLACED}`
export const LOOK_STOPPED = `The new look was stopped. ${LOOK_AS_IT_WAS}`
export const MATCH_STOPPED = 'Match photos was stopped. Your list is as it was.'
export const MATCH_NOT_ANSWERED = 'The AI did not answer. Your list is as it was.'
export const MATCH_CANNOT_SEE = 'This AI could not look at your photos. Choose one that sees pictures in Settings > AI models.'
export const MATCH_ALL_ALIKE = 'The AI sees the same thing in all of these photos, so your list is as it was.'
export const MATCH_ALL_YOURS = 'You chose the picture of every line yourself, so nothing was changed.'
export const MATCH_NO_LINE = 'There is no line left to pick a photo for.'
export const MATCH_AS_IT_WAS = 'The AI picked the photos that were there already.'
export const MATCH_KEPT = 'Your list is as it was.'
export const MATCH_SAW_NONE = `The AI could not look at your photos. ${MATCH_KEPT}`
export const MATCH_NO_USE = `The answers of this AI could not be used. ${MATCH_KEPT}`

/**
 * A server's refusal of pictures, when it was asked to look at one. Each says
 * it in words of its own, and they name it: but not inside a longer name, for
 * "llama3.2-vision" sees and may be out of memory, and not of a picture it
 * calls unsupported, which is none that every model takes.
 */
function cannotSee(err: unknown): boolean {
  const raw = unwrapError(err)
  const said = raw.slice(0, 2000)
  return /returned (?:400|404|415|422|500)\b/.test(said) && /(?<![\w./:-])(?:images?|image_url|vision|multi-?modal)(?![\w/:-])/i.test(said) && !/unsupported image/i.test(said)
}

export function createPosters(store: PostersStore): PostersState {
  const { get, set, pictures } = store
  /** What a film's poster knew of it while it is looked at for longer: half a word more is no other picture. */
  const lastKnown = new Map<string, KnownPicture>()
  /** Films whose poster stood longer than its line's own time: a song or a voice says how long. By the asset and where it begins. */
  const stood = new Map<string, number>()
  let visit: object = {}
  /** The line that is being written for the first time, until the hand goes to another one or leaves the box. */
  let writing: string | null = null
  let typed: ReturnType<typeof setTimeout> | undefined
  let rested: ReturnType<typeof setTimeout> | undefined
  /** What was asked of the pictures ends with the project it was asked for. */
  let looks = new AbortController()
  let lookedOn = 0
  let waiters: (() => void)[] = []
  let run: { stop: AbortController; past: readonly Project[] } | null = null
  /** The undo steps there were when `posterNote` was said. */
  let saidAt: readonly Project[] | null = null
  let dressing: { to: PosterLook; key: object; version: number } | null = null
  let endedAt = -CLEAR_WAITS_MS
  let matching: { stop: AbortController; past: readonly Project[] } | null = null
  let matchEndedAt = -CLEAR_WAITS_MS
  /** What there was when `posterMatchNote` was said. */
  let matchSaid: { past: readonly Project[]; words: string } | null = null

  const news = (what: 'posterNews' | 'posterPrints'): void => {
    set({ [what]: get()[what] + 1 })
    for (const go of waiters.splice(0)) go()
  }
  /** The next thing that is found out, or a Stop. */
  const nextNews = (signal: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve()
      waiters.push(resolve)
      signal.addEventListener('abort', () => resolve(), { once: true })
    })

  const listOf = ({ posterDraft, project }: Pick<Host, 'posterDraft' | 'project'>): PosterList => posterDraft ?? project.posters ?? EMPTY
  const list = (): PosterList => listOf(get())

  /* ------------------------------------------------------ what is known of a picture */

  const assetOf = (project: Project, picture: PosterPicture): MediaAsset | undefined => ('asset' in picture ? project.assets.find((a) => a.id === picture.asset) : undefined)
  const filmKey = ({ asset, from }: { asset: string; from: number }): string => `${asset}|${from}`
  /** How long a video is looked at: as long as its poster will stand, in whole seconds, or each letter typed would have it looked at anew. The next poster slides in over its end. */
  const looked = (seconds: number): number => Math.min(FILM_MOST.seconds, Math.ceil(seconds + 0.3))
  let lasting: { list: PosterList; clips: Project['clips']; of: Map<string, number> } | null = null
  /** How long the posters are that show a video, by its asset and where it begins: those the lines ask for, and those that stand. */
  function lengths(): Map<string, number> {
    const { project } = get()
    const now = list()
    if (lasting?.list === now && lasting.clips === project.clips) return lasting.of
    const of = new Map<string, number>()
    const add = (line: string, pick: Pick<PosterPick, 'pictures' | 'seconds'>, last: boolean): void => {
      for (const picture of pick.pictures ?? []) if (isFilm(picture)) of.set(filmKey(picture), Math.max(of.get(filmKey(picture)) ?? 0, looked(secondsOf(line, pick, last))))
    }
    const lines = linesOf(now.words)
    now.lines.forEach((pick, i) => i < lines.length && add(lines[i], pick, i === lines.length - 1))
    for (const { poster } of project.clips) {
      const inputs = poster?.part === 'ground' && !poster.talk ? readInputs(poster.of) : null
      if (inputs) add(inputs.line, inputs.pick, false)
    }
    lasting = { list: now, clips: project.clips, of }
    return of
  }
  /** What is looked at of a picture. */
  function shownOf(picture: PosterPicture): Shown {
    if (!isFilm(picture)) return { picture }
    const seconds = Math.max(lengths().get(filmKey(picture)) ?? looked(0), stood.get(filmKey(picture)) ?? 0)
    return { picture, film: stretchOf(picture, get().project.settings.fps, seconds) }
  }
  function knownIn(project: Project, picture: PosterPicture, filling: boolean): KnownPicture | null | 'gone' {
    const known = pictures.known(project, shownOf(picture), filling)
    if (!isFilm(picture)) return known
    if (known !== null && known !== 'gone') lastKnown.set(filmKey(picture), known)
    return known ?? lastKnown.get(filmKey(picture)) ?? null
  }

  const isVideo = (project: Project, asset: string): boolean => project.assets.some((a) => a.id === asset && a.kind === 'video')
  /** The picks with each video begun somewhere (posters/pictures.ts `withBegins`). */
  const begun = (project: Project, lines: readonly string[], picks: readonly PosterPick[]): readonly PosterPick[] =>
    withBegins(
      picks,
      (id) => {
        const asset = project.assets.find((a) => a.id === id)
        // A file is as long as its sound: until it was looked at nobody knows where its pictures end.
        return asset?.kind === 'video' ? (pictures.seconds(project, id) ?? asset.durationFrames / project.settings.fps) : null
      },
      (at) => secondsOf(lines[at] ?? '', picks[at], at === lines.length - 1)
    )

  /** The photos added here that are still in the project. Videos are added beside them, and no line gets one by itself. */
  const added = (project: Project, { photos = [] }: PosterList): string[] => photos.filter((id) => project.assets.some((a) => a.id === id && !a.offline && a.kind !== 'video'))
  const inProject = (project: Project): string[] => project.assets.filter((a) => isPhoto(a) && !a.offline).map((a) => a.id)

  let measured: { faces: string; measure: Measure } | null = null
  /** The faces that are being loaded. */
  let asked = ''
  /** The page's measure once every face the words need is there; until then what is measured would be another letter's. */
  function measureFor(words: string): Measure | null {
    const needed = [...new Set([BIG_FACES.capitals.font, SMALL_FACE.font].flatMap((font) => facesFor(font, words)))]
    const waiting = needed.filter((face) => !faceSettled(face))
    if (waiting.length > 0) {
      if (asked === waiting.join()) return null
      asked = waiting.join()
      void Promise.all(waiting.map((face) => useCatalog.getState().ensureFont(face))).then(() => {
        asked = ''
        // Before the app's files are listed no face is found, and the tile asks again when they are.
        if (waiting.every((face) => faceSettled(face))) refreshPosters()
      })
      return null
    }
    const key = `${useCatalog.getState().fontsEpoch}|${needed.join('|')}`
    if (measured?.faces !== key) {
      const context = document.createElement('canvas').getContext('2d')
      if (!context) return null
      measured = { faces: key, measure: measureWith(context) }
    }
    return measured.measure
  }

  /** The last one asked for of each kind: thirty rows ask for the same one. */
  const lastSetting: Partial<Record<'filling' | 'shown' | 'wished', { project: Project; words: string; photos: unknown; setting: PosterSetting }>> = {}
  function settingOf(project: Project, of: PosterList, filling = false): PosterSetting | null {
    // While a new look prints, the rows show it and the plan is still made in the old one: the page asks for both, one after the other.
    const kind = filling ? 'filling' : of.look === get().posterLook ? 'wished' : 'shown'
    const last = lastSetting[kind]
    const measure = last && last.project === project && last.words === of.words ? last.setting.measure : measureFor(of.words)
    if (!measure) return null
    if (last && last.project === project && last.words === of.words && last.photos === of.photos && last.setting.look === of.look) return last.setting
    const { width, height } = project.settings
    const setting: PosterSetting = { look: of.look, canvas: { width, height }, measure, known: (picture) => knownIn(project, picture, filling), unread: (picture) => pictures.unread(project, shownOf(picture)), photos: photosToDeal(added(project, of), inProject(project)) }
    lastSetting[kind] = { project, words: of.words, photos: of.photos, setting }
    return setting
  }

  /** Every line's pick with what it lacks filled in: the same list when it lacks nothing. */
  function filled(project: Project, of: PosterList, all = false): PosterList {
    const setting = settingOf(project, of, true)
    if (!setting) return of
    const lines = linesOf(of.words)
    const picks = fillPicks(lines, givingWay(lines, begun(project, lines, of.lines), setting, all), setting)
    return picks === of.lines ? of : { ...of, lines: picks as PosterPick[] }
  }

  /* ------------------------------------------------------------------- writing */

  function keep(next: PosterList, key: object): void {
    clearTimeout(typed)
    if (get().posterDraft) set({ posterDraft: null })
    store.inOneStep(key, () => get().update((p) => (same(p.posters ?? EMPTY, next) ? p : { ...p, posters: next })))
  }

  function settlePosters(leaving = false): void {
    const { posterDraft } = get()
    if (posterDraft) keep(posterDraft, visit)
    if (!leaving) return
    visit = {}
    writing = null
  }

  /** What the person chose, one undo step: what follows from it for the lines is in the same one. */
  function change(recipe: (now: PosterList) => PosterList, key: object = {}, all = false): void {
    settlePosters(true)
    const before = list()
    const next = recipe(before)
    if (next === before) return
    keep(filled(get().project, next, all), key)
    set({ posterNote: null })
    refreshPosters()
  }
  const changePick = (line: string, to: (pick: PosterPick) => PosterPick): void =>
    change((now) => {
      const lines = now.lines.map((pick) => (pick.id === line ? to(pick) : pick))
      return lines.every((pick, i) => pick === now.lines[i]) ? now : { ...now, lines }
    })

  function typePosterWords(words: string): void {
    const now = list()
    const next = words.slice(0, MOST_TYPED)
    if (next === now.words) return
    const [before, after] = [linesOf(now.words), linesOf(next)]
    const had = new Map(now.lines.map((pick, i) => [pick.id, before[i]]))
    let lines = followPicks(before, after, now.lines)
    const changed = lines.filter((pick, i) => had.get(pick.id) !== after[i])
    // One line, and the one that was begun just now. Several at once are pasted, and an older one keeps what it has.
    if (changed.length > 0) writing = changed.length === 1 && (changed[0].id === writing || !had.has(changed[0].id)) ? changed[0].id : null
    if (changed.length > 0 && writing !== null) lines = lines.map((pick) => (pick.id === writing ? beingWritten(pick) : pick))
    // Unsaved from the first letter on: closing the window asks.
    set({ posterDraft: filled(get().project, { ...now, words: next, lines }), dirty: true, posterNote: null })
    clearTimeout(typed)
    typed = setTimeout(() => settlePosters(), TYPED_REST_MS)
    lookOn()
  }

  /** For a change of the video's shape: the picks that fit there, in the same undo step. */
  const posterRefilled = (project: Project): Project => {
    if (!project.posters || get().projectGeneration !== openIn) return project
    const posters = filled(project, project.posters, true)
    return posters === project.posters ? project : { ...project, posters }
  }

  const times = createPosterTimes({ get, set, change, settle: () => settlePosters(true), landSound: store.landSound })

  /** What was found out by itself: the lines that waited for it get their design. */
  function landed(): void {
    const { posterDraft, project } = get()
    if (project.posters || posterDraft) {
      const now = list()
      const next = filled(project, now)
      if (next !== now) {
        if (posterDraft) set({ posterDraft: next })
        else store.land((p) => ({ ...p, posters: next }))
      }
    }
    news('posterNews')
  }

  /* ------------------------------------------------------ outlines and small prints */

  /** The pictures the lines show; of more lines than a Build makes, the first. */
  const shownIn = (of: PosterList): PosterPicture[] => of.lines.slice(0, MOST_POSTERS).flatMap((pick) => pick.pictures ?? [])
  /** Those the posters on the timeline were laid from: a new look places them again. */
  const laidIn = (project: Project): PosterPicture[] => project.clips.flatMap((c) => (c.poster?.part === 'ground' && !c.poster.talk ? (readInputs(c.poster.of)?.pick.pictures ?? []) : []))
  /** Of these, those of which nothing is known yet and something can be. */
  const unknown = (project: Project, some: readonly PosterPicture[]): Shown[] =>
    some.filter((picture) => !assetOf(project, picture)?.offline && pictures.path(project, picture)).map(shownOf).filter((shown) => pictures.known(project, shown) === null)
  /** First those the lines show, then the others that were added here. */
  function wanted(): Shown[] {
    const { project } = get()
    const now = list()
    return [
      ...shownIn(now), ...(get().posterSamples ? SAMPLES.flatMap(({ pick }) => pick.pictures!) : []), ...(dressing ? laidIn(project) : []), ...added(project, now).map((asset) => ({ asset }))
    ].map(shownOf)
  }

  /** Everything the rows show and the open row's cards. */
  function facesWanted(): PrintWant[] {
    const now = list()
    const lines = linesOf(now.words)
    const shown = [...(get().posterSamples ? SAMPLES : []), ...lines.slice(0, MOST_POSTERS).map((line, i) => ({ line, pick: now.lines[i] }))]
    const wants = shown.flatMap(({ line, pick }) => {
      const got = posterRow(line, pick)
      return got.ok ? got.poster.prints : []
    })
    const at = now.lines.findIndex((pick) => pick.id === get().posterOpen)
    if (at >= 0 && at < lines.length) {
      for (const { ok, design } of posterOffers(lines[at], now.lines[at])) {
        const got = ok && posterIn(lines[at], now.lines[at], design)
        if (got && got.ok) wants.push(...got.poster.prints)
      }
    }
    return [...new Map(wants.map((want) => [want.key, want])).values()]
  }
  const facesSoon = (): void => {
    clearTimeout(rested)
    // While a build or a new look prints, the computer is theirs.
    rested = setTimeout(() => !run && pictures.faces(get().project, facesWanted()), FACE_REST_MS)
  }

  /** The project the tile was opened in. Nobody pays for the outlines of a project whose posters they do not look at. */
  let openIn = -1

  /** Whatever is still to be found out: what is not wanted any more is stopped. */
  function lookOn(): void {
    if (get().projectGeneration !== openIn) return
    const mine = ++lookedOn
    const cutting = (at: number, of: number, film: boolean): void => {
      const next = { at, of, ...(film ? { film: true as const } : {}) }
      if (mine === lookedOn && !same(get().posterCutting, next)) set({ posterCutting: next })
    }
    let quiet = true
    void pictures.find(get().project, wanted(), 'words', (at, of, film) => ((quiet = false), cutting(at, of, film)), looks.signal).then(() => {
      if (mine === lookedOn && get().posterCutting) set({ posterCutting: null })
    })
    // One that waits for the person finder says nothing of its own.
    if (quiet && get().posterCutting) set({ posterCutting: null })
    facesSoon()
  }
  pictures.onNews((what) => {
    if (what === 'printed') return news('posterPrints')
    if (get().projectGeneration !== openIn) return
    landed()
    lookOn()
  })

  function refreshPosters(opened = false): void {
    openIn = get().projectGeneration
    // Its photos are gone, a drive pulled out or taken from the project, and the line with the X with them.
    if (matching && posterPhotos().here === 0) cancelMatch()
    if (opened) {
      // A photo whose file could not be read may be there again, and so may what cuts them out.
      pictures.retry()
      if (cutAgain(['finder', 'helper'])) return
    }
    dealUploaded()
    landed()
    lookOn()
    times.ask(opened)
  }

  /** The project's photos when the tile last looked, and while more are being added in it. */
  let met: { generation: number; photos: ReadonlySet<string> } | null = null
  let adding = false
  /** Photos that came in through Upload after the lines were typed. While none was added here they are dealt as those are. */
  function dealUploaded(): void {
    const { project, projectGeneration, posterDraft } = get()
    const now = list()
    if (adding || !settingOf(project, now, true)) return
    const photos = inProject(project)
    const fresh = met?.generation === projectGeneration ? photos.filter((id) => !met!.photos.has(id)) : []
    met = { generation: projectGeneration, photos: new Set(photos) }
    if (fresh.length === 0 || added(project, now).length > 0) return
    const lines = dealNewPhotos(linesOf(now.words), now.lines, fresh, settingOf(project, now, true)!) as PosterPick[]
    if (lines === now.lines) return
    if (posterDraft) set({ posterDraft: { ...now, lines } })
    else store.land((p) => ({ ...p, posters: { ...now, lines } }))
  }

  const LACKS: readonly WholeBecause[] = ['finder', 'helper', 'failed']
  /** True when there was something to do. */
  function cutAgain(because: readonly WholeBecause[], only?: 'videos'): boolean {
    const { project } = get()
    const again = (picture: PosterPicture): boolean => (!only || isFilm(picture)) && because.includes(pictures.whole(project, shownOf(picture)) ?? 'none')
    // A design was found for the whole photo. Where nobody chose it and no poster stands, the line gets the one it would have had.
    const now = list()
    const shows = new Set(now.lines.filter((pick) => pick.pictures?.some(again)))
    if (!pictures.forget(because, only)) return false
    lastKnown.clear()
    const lines = now.lines.map((pick) => (!pick.built && !pick.own?.includes('design') && shows.has(pick) ? without(pick, 'design') : pick))
    if (lines.some((pick, i) => pick !== now.lines[i])) {
      if (get().posterDraft) set({ posterDraft: { ...now, lines } })
      else store.land((p) => ({ ...p, posters: { ...now, lines } }))
    }
    landed()
    lookOn()
    return true
  }

  /* ------------------------------------------------------------------- photos */

  async function addPosterPhotos(paths: string[]): Promise<void> {
    if (paths.length === 0) return
    settlePosters(true)
    const before = get()
    set({ posterDropNote: null })
    adding = true
    await before.importDropped(paths).finally(() => (adding = false))
    if (get().projectGeneration !== before.projectGeneration) return
    const had = new Set(before.project.assets.map((a) => a.id))
    const brought = new Set(get().project.assets.filter((a) => !had.has(a.id)).map((a) => a.id))
    const healed = foundAgain(get().project, brought, new Set(paths))
    if (healed !== get().project) {
      // What was found out while a file was away.
      pictures.retry(new Set(healed.assets.map((a) => a.path)))
      store.land(() => healed)
    }
    const now = get()
    const from = (a: MediaAsset): number => paths.findIndex((path) => [a.source, a.path].some((own) => own !== undefined && (own === path || own.startsWith(`${path}/`) || own.startsWith(`${path}\\`))))
    // In the order dropped; a folder's own in the order it was read.
    const dropped = now.project.assets.map((asset) => ({ asset, at: from(asset) })).filter(({ asset, at }) => at >= 0 && (!had.has(asset.id) || paths.includes(asset.source ?? asset.path))).sort((a, b) => a.at - b.at).map(({ asset }) => asset)
    const photos = dropped.filter((a) => isPhoto(a) || a.kind === 'video').map((a) => a.id)
    if (photos.length < dropped.length) set({ posterDropNote: NO_PICTURE })
    if (photos.length === 0) return

    settlePosters(true)
    const list0 = list()
    // Those that are missing keep their place: they may be the next that are dropped.
    const stay = (list0.photos ?? []).filter((id) => now.project.assets.some((a) => a.id === id))
    const next: PosterList = { ...list0, photos: [...new Set([...stay, ...photos])].slice(0, MOST_ADDED) }
    const setting = settingOf(now.project, next, true)
    const lines = linesOf(next.words)
    const fresh = photos.filter((id) => !list0.photos?.includes(id) && !isVideo(now.project, id))
    const dealt = setting ? dealNewPhotos(lines, next.lines, fresh, setting) : next.lines
    const with_ = filled(now.project, { ...next, lines: dealt as PosterPick[] })
    // The drop is one thing: where the files brought an undo step, this is in it.
    if (get().past !== before.past) store.land((p) => ({ ...p, posters: with_ }))
    else keep(with_, {})
    set({ posterNote: null })
    void finderFor(photos)
    refreshPosters()
  }
  let broughtIn = -1
  /** The person finder comes with the first video of a project (shared/peopleModel.ts): a quarter of a megabyte, once. Stopped, or not to be had, it waits for its own press. */
  async function finderFor(assets: readonly string[]): Promise<void> {
    const { project, projectGeneration } = get()
    if (broughtIn === projectGeneration || !assets.some((id) => isVideo(project, id))) return
    broughtIn = projectGeneration
    if (!get().personModel) await get().askPersonFinder()
    if (get().personModel?.present === false) void get().getPersonFinder()
  }

  /* --------------------------------------------------------------------- rows */

  interface Placed {
    line: string
    look: PosterLook
    width: number
    height: number
    measure: Measure
    known: readonly unknown[]
    in: Map<string, RowPoster>
    offers?: Offer[]
  }
  const placed = new WeakMap<PosterPick, Placed>()
  /** What was worked out for this pick, while all it was worked out from is the same. */
  function placedFor(line: string, pick: PosterPick): { of: Placed; setting: PosterSetting } | null {
    const { project, posterLook } = get()
    const now = list()
    const setting = settingOf(project, posterLook ? { ...now, look: posterLook } : now)
    if (!setting) return null
    const { look, measure, canvas } = setting
    const facts = (begins(pick).pictures ?? []).map((picture) => setting.unread?.(picture) ?? setting.known(picture))
    const had = placed.get(pick)
    if (had && had.line === line && had.look === look && had.measure === measure && had.width === canvas.width && had.height === canvas.height && had.known.length === facts.length && had.known.every((one, i) => one === facts[i])) return { of: had, setting }
    const of: Placed = { line, look, measure, ...canvas, known: facts, in: new Map() }
    placed.set(pick, of)
    return { of, setting }
  }
  /** A pick the row asks about before anything is chosen: a video in it begins where the line has it, or at its first picture. */
  function begins(pick: PosterPick): PosterPick {
    const { project } = get()
    const lacks = (picture: PosterPicture): picture is { asset: string } => 'asset' in picture && picture.from === undefined && isVideo(project, picture.asset)
    if (!pick.pictures?.some(lacks)) return pick
    const had = list().lines.find((one) => one.id === pick.id)?.pictures ?? []
    return { ...pick, pictures: pick.pictures.map((picture) => (lacks(picture) ? (had.find((one) => samePicture(one, picture) && isFilm(one)) ?? { ...picture, from: 0 }) : picture)) }
  }
  function posterIn(line: string, pick: PosterPick, design: string | undefined): RowPoster {
    const got = placedFor(line, pick)
    if (!got) return NOT_KNOWN
    const name = design ?? ''
    const had = got.of.in.get(name)
    if (had) return had
    const made = placeRow(line, begins(pick), got.setting, design)
    got.of.in.set(name, made)
    return made
  }
  const posterRow = (line: string, pick: PosterPick): RowPoster => posterIn(line, pick, pick.design)
  function posterOffers(line: string, pick: PosterPick): Offer[] {
    const got = placedFor(line, pick)
    return got ? (got.of.offers ??= offersFor(line, begins(pick), got.setting)) : NO_OFFERS
  }

  /* -------------------------------------------------------------------- build */

  /** Waits until these pictures are known, the photos first. False: stopped. */
  async function untilKnown(needed: () => PosterPicture[], signal: AbortSignal): Promise<boolean> {
    const most = { photo: 0, film: 0 }
    for (;;) {
      const all = unknown(get().project, needed())
      if (all.length === 0 || signal.aborted) return !signal.aborted
      const photos = all.filter(({ film }) => !film)
      const [kind, left] = photos.length > 0 ? (['photo', photos.length] as const) : (['film', all.length] as const)
      const of = (most[kind] = Math.max(most[kind], left))
      const at = of - left + 1
      set({ posterWork: { line: cutoutProgressLine({ stage: 'find', at, of, ...(kind === 'film' ? { film: true } : {}) }), at: at - 1, of } })
      lookOn()
      await nextNews(signal)
    }
  }

  /** The project as this page sees it: the posters of a talk are clips like any other to it, and none of them is its to change or to take away. */
  const here = (): Project => typedView(get().project)

  /** The pictures a Build has to know: a poster that stays as it stands needs none. */
  function neededBy(again?: ReadonlySet<string>): PosterPicture[] {
    const project = here()
    const now = list()
    const lines = linesOf(now.words).slice(0, MOST_POSTERS)
    const made = laidFrom(project)
    return lines.flatMap((line, i) => (rowPlan(made, now.lines[i], inputsOf(line, now.lines[i], project.settings), again) === 'make' ? (now.lines[i].pictures ?? []) : []))
  }

  /** Every one of these pictures printed at its own size, into `files`. False when it was stopped, or one is to be found again first. */
  async function printAll(wants: readonly PrintWant[], files: Files, mine: NonNullable<typeof run>): Promise<boolean> {
    const missing = [...new Map(wants.map((want) => [want.key, want])).values()].filter(({ key }) => !files.prints.has(key))
    const got = await pictures.print(get().project, missing, (line, at, of) => run === mine && set({ posterWork: { line, at, of } }), mine.stop.signal)
    if (!got) return false
    for (const [key, file] of got.prints) files.prints.set(key, file)
    for (const [name, prop] of got.props) files.props.set(name, prop)
    return true
  }
  interface Files {
    prints: Map<string, PrintedFile>
    props: Map<string, MediaAsset>
  }

  /** Runs `work` as the one thing the tile is doing. Whatever happens, the timeline has all of it or none. */
  async function working(work: (mine: NonNullable<typeof run>, still: () => boolean) => Promise<void>, building: boolean): Promise<void> {
    const mine = { stop: new AbortController(), past: get().past }
    const generation = get().projectGeneration
    run = mine
    if (building) set({ postersBuilding: true })
    set({ posterNote: null })
    try {
      await work(mine, () => run === mine && !mine.stop.signal.aborted && get().projectGeneration === generation)
    } catch (err) {
      if (run === mine && !mine.stop.signal.aborted) get().notify(err instanceof PictureGone ? PICTURE_GONE : err instanceof NotCut ? `${err.says} ${building ? NOTHING_PLACED : LOOK_AS_IT_WAS}` : caughtError(err, 'posters'))
    } finally {
      if (run === mine) {
        run = null
        endedAt = Date.now()
        set({ postersBuilding: false, posterWork: null })
        lookOn()
      }
    }
  }

  async function build(again?: ReadonlySet<string>): Promise<void> {
    if (run || matching) return
    const waits = store.waits()
    if (waits !== null) {
      get().notify(waits, 'info')
      return
    }
    settlePosters(true)
    await working(async (mine, still) => {
      const { signal } = mine.stop
      const { past } = get()
      if (!(await times.ready(signal, (line, share) => set({ posterWork: { line, at: share * 100, of: 100 } }))) || !still()) return
      // The words it read of a recording are an undo step, and no press of the person's: an Undo from now on still means Build.
      if (get().past.length === past.length + 1 && get().past[past.length - 1] === past[past.length - 1]) mine.past = get().past
      const files: Files = { prints: new Map(), props: new Map() }
      // What could not be read before may be read now.
      pictures.retry(new Set(neededBy(again).flatMap((picture) => pictures.path(get().project, picture) ?? [])))
      /** Pictures that stand with somebody cut out and cannot be printed again now: they stay as they are, and the rest is built. */
      const left = new Set<string>()
      let lacks: NotCut | null = null
      for (let tries = 0; tries < MOST_ROUNDS; tries++) {
        if (!(await untilKnown(() => neededBy(again), signal)) || !still()) return
        settlePosters(true)
        const now = list()
        const setting = settingOf(get().project, now)
        if (!setting) {
          await nextNews(signal)
          continue
        }
        const lines = linesOf(now.words)
        const { rows, problem } = readyRows(lines, now.lines, setting, undefined, { project: here(), again })
        const plan = problem ? null : planPosters(here(), rows, { again, clock: times.clock() })
        // Every poster stays: only the moving pictures a hand has made longer are printed.
        const pulled = plan?.problem === NOTHING_CHANGED && filmsPulled(here()).length > 0
        if (!plan || (plan.problem && !pulled)) {
          get().notify(problem ?? plan!.problem!, 'info')
          return
        }
        const lay = (project: Project, clock: ReturnType<typeof times.clock>): Laid =>
          pulled ? { project, solidClipIds: [], textClipIds: [], note: PRINTED_AGAIN, done: true } : layPosters(project, rows, files, { again, clock })
        // A video's are printed once they are laid: which of its frames are seen is known then.
        const wants = rows.flatMap((row, i) => (plan.rows[i] === 'make' ? row.poster!.prints : [])).filter((want) => !isFilm(want.picture))
        if (!(await printAll(wants, files, mine))) {
          if (!still()) return
          continue
        }
        const standing = new Set(get().project.clips.map((c) => c.id))
        const trial = lay(here(), times.clock())
        const films = trial.done ? filmsNeeded(trial.project, typedUnder(trial.project)).filter(({ clip }) => !left.has(clip)) : []
        try {
          if (!(await filmsFor(films, files, mine))) {
            if (!still()) return
            continue
          }
        } catch (err) {
          const stay = films.filter(({ clip, want }) => standing.has(clip) && want.cut === 'subject')
          // With nothing else to build there is only that to be said.
          if (!(err instanceof NotCut) || pulled || stay.length === 0) throw err
          for (const { clip } of stay) left.add(clip)
          lacks = err
          continue
        }
        await store.whenFree()
        if (!still()) return
        // Typed while it printed: written first, or what each line was built from would be lost with the next letter.
        settlePosters(true)
        // The video's shape or the look became another one meanwhile: they are placed again.
        const { project } = get()
        if (!same(project.settings, { ...project.settings, ...setting.canvas }) || !same(list().look, now.look)) continue
        const laid = lay(typedView(project), times.clock())
        if (!laid.done) continue
        const needs = filmsNeeded(laid.project, typedUnder(laid.project)).filter(({ clip }) => !left.has(clip))
        // It stands somewhere else by now than when its films were printed.
        if (needs.some(({ want }) => !files.prints.has(want.key))) continue
        const placed = fromTypedView(withFilms(laid.project, needs, files.prints), project)
        const had = new Set(project.clips.map((c) => c.id))
        store.inOneStep({}, () => {
          get().update(() => withRemadeSounds(project, placed))
          // The new sounds are asked for once those that stay stand where their props went: beside one that is still to move there was no room for one.
          get().update((p) => withPropSounds(p, placed.clips.flatMap((c) => (had.has(c.id) ? [] : [c.id]))))
        })
        set({ posterNote: laid.note })
        if (lacks) get().notify(`${lacks.says} ${STAYS_AS_IT_WAS}`, 'info')
        saidAt = get().past
        // At 0 the first poster is a bare background, and there was nothing else to look at.
        if (project.clips.length === 0) get().setPlayhead(standsWhole(placed.clips.filter((c) => c.poster?.line === now.lines[0].id), project.settings.fps))
        store.draw(laid.solidClipIds, laid.textClipIds)
        return
      }
      if (still()) get().notify(BUILD_STOPPED, 'info')
    }, true)
  }

  /** The lines, counted from 1, whose moving picture is not the one that belongs there: a hand pulled it longer, or the video has another frame rate now. */
  function filmsPulled(project: Project): number[] {
    if (postersLocked(project)) return []
    const { lines } = list()
    const clips = new Map(project.clips.map((c) => [c.id, c]))
    const of = filmsNeeded(project, typedUnder(project)).map(({ clip }) => lines.findIndex((pick) => pick.id === clips.get(clip)!.poster!.line) + 1)
    return [...new Set(of)].filter((n) => n > 0).sort((a, b) => a - b)
  }

  /** These films, printed into `files`. False: one stands longer than it was looked at, and is looked at again; or it was stopped. */
  async function filmsFor(needs: readonly FilmNeed[], files: Files, mine: NonNullable<typeof run>): Promise<boolean> {
    let longer = false
    for (const { want: { picture, film } } of needs) {
      if (!isFilm(picture)) continue
      const seconds = looked(filmSeconds(film) - 0.3)
      const { runs } = shownOf(picture).film!
      if (seconds * film.fps <= runs[0].frames) continue
      stood.set(filmKey(picture), seconds)
      longer = true
    }
    return !longer && printAll(needs.map(({ want }) => want), files, mine)
  }

  /* --------------------------------------------------------- a look on what stands */

  function setPosterLook(patch: Partial<Omit<PosterLook, 'id'>>): void {
    if (get().postersBuilding) return
    settlePosters(true)
    const now = list()
    const to = withLook(dressing?.to ?? now.look, patch)
    if (same(to, dressing?.to ?? now.look)) return
    const key = store.stepNow() ?? {}
    if (posterCount(here()) === 0) {
      change((l) => ({ ...l, look: to }), key, true)
      return
    }
    if (saysLocked()) return
    if (dressing) Object.assign(dressing, { to, key, version: dressing.version + 1 })
    else dressing = { to, key, version: 0 }
    set({ posterLook: to, posterNote: null })
    news('posterNews')
    if (!run) void working(dress, false)
  }

  /** Says it, when a poster stands on a locked track: no press here changes it, or takes it away. */
  const saysLocked = (): boolean => {
    const locked = postersLocked(here())
    if (locked) get().notify(LOCKED, 'info')
    return locked
  }

  async function dress(mine: NonNullable<typeof run>, still: () => boolean): Promise<void> {
    const before = get().project.posters?.look
    let [rounds, of] = [0, -1]
    try {
      while (dressing) {
        const { version, to, key } = dressing
        if (version !== of) [rounds, of] = [0, version]
        const changed = (): boolean => dressing?.version !== version
        await new Promise((go) => setTimeout(go, LOOK_REST_MS))
        if (!still()) return
        if (changed()) continue
        if (!(await untilKnown(() => laidIn(here()), mine.stop.signal)) || !still()) return
        const setting = (): DressSetting | null => settingOf(get().project, { ...list(), look: to })
        const asked = setting()
        if (!asked) {
          await nextNews(mine.stop.signal)
          continue
        }
        if (++rounds > MOST_ROUNDS) return get().notify(LOOK_STOPPED, 'info')
        const files: Files = { prints: new Map(), props: new Map() }
        const printed = await printAll(dressPrints(here(), to, asked), files, mine)
        await store.whenFree()
        // Another look was written meanwhile, with no poster there for a moment: what was on its way is not wanted either.
        if (!still() || get().project.posters?.look !== before) return
        if (changed() || !printed) continue
        if (saysLocked()) return
        settlePosters(true)
        const { project } = get()
        const got = dressPosters(typedView(project), to, setting()!, files.prints)
        // The posters were changed meanwhile, and one of them needs another print.
        if (!got) continue
        const made = fromTypedView(got.project, project)
        store.inOneStep(key, () => get().update(() => ({ ...made, posters: filled(made, { ...made.posters!, look: to }, true) })))
        store.draw(got.solidClipIds, got.textClipIds)
        return
      }
    } finally {
      // Stopped, it took its wish with it, and the one there is now is another run's.
      if (run === mine) {
        dressing = null
        set({ posterLook: null })
        news('posterNews')
      }
    }
  }

  function cancelPosters(): void {
    if (!run) return
    const { stop } = run
    run = null
    dressing = null
    endedAt = Date.now()
    stop.abort()
    set({ postersBuilding: false, posterWork: null, posterLook: null })
    lookOn()
  }

  async function divide(line: string, still: () => boolean): Promise<void> {
    settlePosters(true)
    const textOf = (): { at: number; text: string } | null => {
      const now = list()
      const at = now.lines.findIndex((pick) => pick.id === line)
      const text = linesOf(now.words)[at]
      return text === undefined ? null : { at, text }
    }
    const asked = textOf()
    if (!asked) return
    const parts = await store.askDivision(asked.text).catch(() => null)
    if (!still()) return
    const now = textOf()
    // Typed on meanwhile: the answer is about words that are not there any more.
    if (!now || now.text !== asked.text) return
    change((l) => {
      const words = divideLine(l.words, now.at, parts ?? undefined)
      return words === l.words ? l : { ...l, words, lines: followPicks(linesOf(l.words), linesOf(words), l.lines) }
    })
  }

  /* ------------------------------------------------------------- match photos */

  /** Null once it is not wanted any more. */
  async function settingSoon(signal: AbortSignal): Promise<PosterSetting | null> {
    for (;;) {
      if (signal.aborted) return null
      const setting = settingOf(get().project, list(), true)
      if (setting) return setting
      await nextNews(signal)
    }
  }

  async function matchPosterPhotos(): Promise<void> {
    // The X stood where the button comes back. Either way: a computer's clock may be put back.
    if (matching || run || Math.abs(Date.now() - matchEndedAt) < CLEAR_WAITS_MS) return
    settlePosters(true)
    const mine = { stop: new AbortController(), past: get().past }
    matching = mine
    set({ posterMatching: 'Looking at your photos', posterMatchNote: null })
    let note: string | null
    try {
      note = await match(mine.stop.signal)
    } catch {
      // Never the error's own words: a server may say back what it was asked.
      note = MATCH_NOT_ANSWERED
    }
    if (matching !== mine) return
    matching = null
    matchEndedAt = Date.now()
    matchSaid = { past: get().past, words: list().words }
    set({ posterMatching: null, posterMatchNote: note })
    if (note && get().shelfTool !== 'narration') get().notify(note, 'info')
  }

  /** What there is to say of it at its end. Whatever it says, the list has all of it or none. */
  async function match(signal: AbortSignal): Promise<string | null> {
    const before = await settingSoon(signal)
    if (!before) return null
    const { words, lines: picks } = list()
    const lines = linesOf(words)
    const open = matchLines(lines, picks)
    if (open.every(({ stays, last }) => stays && !last)) return picks.slice(0, open.length).every(({ own }) => own?.includes('pictures')) ? MATCH_ALL_YOURS : MATCH_NO_LINE

    // Those on the lines are looked at in any case, and the next ones after them.
    const [all, onLines] = [canStand(before), shownPhotos(list())]
    const looked = new Set([...all.filter((asset) => onLines.has(asset)), ...all.filter((asset) => !onLines.has(asset))].slice(0, MOST_LOOKED))
    const photos = all.filter((asset) => looked.has(asset))
    try {
      await store.lookAtPhotos(photos, told, (at, of) => void (!signal.aborted && set({ posterMatching: of > 1 ? `Looking at photo ${at} of ${of}` : 'Looking at your photo' })), signal)
    } catch (err) {
      // With what another model wrote of each of them it can choose all the same.
      if (seenOf(photos).length < photos.length) return cannotSee(err) ? MATCH_CANNOT_SEE : MATCH_NOT_ANSWERED
    }
    if (signal.aborted) return null
    const seen = seenOf(photos)
    if (seen.length === 0) return MATCH_SAW_NONE
    // A server may leave out a picture its model cannot take, and say nothing: the model is then asked the same thing each time, and gives the same answer.
    if (seen.length > 1 && seen.every(({ asset }) => lookOf(asset) === lookOf(seen[0].asset))) {
      store.land((p) => withoutLooks(p, photos))
      for (const asset of photos) told.delete(asset)
      return MATCH_ALL_ALIKE
    }

    const namesOf = (assets: readonly string[]): string[] => assets.flatMap((asset) => get().project.assets.find((a) => a.id === asset)?.name ?? [])
    const notSeen = (of: readonly string[]): string[] => of.filter((asset) => !seen.some((photo) => photo.asset === asset))
    const blind = notSeen(photos)
    const said = (...notes: (string | null)[]): string | null => [notSeenNote(namesOf(blind)), ...notes].filter(Boolean).join(' ') || null
    const asked = matchLines(lines, picks, new Set(notSeen(all)))
    if (asked.every(({ stays, last }) => stays && !last)) return said(MATCH_KEPT)

    const got = await matchPhotos(asked, seen, (request) => store.askModel(request, signal), (at, of) => void (!signal.aborted && set({ posterMatching: `Choosing photos, ${at} of ${of}` })), all.length > seen.length)
    await store.whenFree()
    const now = await settingSoon(signal)
    if (!now) return null
    const found = new Map(got.flatMap((one, i) => (one ? [[picks[i].id, { ...one, line: lines[i] }] as const] : [])))
    // Those with a design for their words keep it when no photo is worth more.
    if (found.size === 0) return asked.every(({ stays }) => stays) ? said(MATCH_KEPT) : MATCH_NO_USE
    let changed = false
    change((l) => {
      const next = takeMatched(linesOf(l.words), l.lines, found, now, new Set(notSeen(now.photos)))
      changed = next !== l.lines
      return changed ? { ...l, lines: next as PosterPick[] } : l
    })
    const after = list()
    if (!changed) return after.words !== words ? null : said(after.lines.every((pick) => !found.has(pick.id) || photoOn(pick) === found.get(pick.id)!.photo) ? MATCH_AS_IT_WAS : MATCH_KEPT)
    if (all.length > photos.length) return said(`The AI looked at ${photos.length} of your ${all.length} photos.`)
    const shown = shownPhotos(after)
    // Those that are there now: one may have been dropped while it chose.
    return said(onNoPosterNote(namesOf(canStand(now).filter((asset) => !shown.has(asset) && !blind.includes(asset)))))
  }
  const told: Told = new Map()
  const lookOf = (asset: string): string | undefined => readLook(get().project.vision?.[asset]?.look)?.words
  /** Those of these photos that an AI model has looked at, with what it wrote. */
  const seenOf = (photos: readonly string[]): SeenPhoto[] =>
    photos.flatMap((asset) => {
      const [look, more] = [lookOf(asset), told.get(asset)]
      return look ? [{ asset, words: seenWords(look, more?.key === get().project.vision?.[asset]?.key ? more?.words : null) }] : []
    })
  /** The photos that can be on a poster: not one whose file cannot be read, nor one no design shows. */
  const canStand = (setting: PosterSetting): string[] => setting.photos.filter((asset) => setting.known({ asset }) !== 'gone' && !notShown(setting).includes(asset))

  function cancelMatch(): void {
    if (!matching) return
    matching.stop.abort()
    matching = null
    matchEndedAt = Date.now()
    set({ posterMatching: null })
  }

  let laidOn: { project: Project; made: Map<string, string>; standing: Map<string, StandingPoster> } | null = null
  /** What the posters on the timeline were laid from, read once of each project. */
  function laidNow(): NonNullable<typeof laidOn> {
    const { project } = get()
    if (laidOn?.project.clips !== project.clips || laidOn.project.assets !== project.assets || laidOn.project.tracks !== project.tracks) laidOn = { project, made: laidFrom(typedView(project)), standing: new Map() }
    return laidOn!
  }
  const plans = new WeakMap<PosterPick, { line: string; made: Map<string, string>; width: number; height: number; plan: RowPlan }>()
  /** Asked by each row at each change of anything, the playhead's too. */
  function planOf(line: string, pick: PosterPick): RowPlan {
    const { made } = laidNow()
    const { width, height } = get().project.settings
    const had = plans.get(pick)
    if (had && had.line === line && had.made === made && had.width === width && had.height === height) return had.plan
    const plan = rowPlan(made, pick, inputsOf(line, pick, { width, height }))
    plans.set(pick, { line, made, width, height, plan })
    return plan
  }

  function posterStanding(line: string, pick: PosterPick): StandingPoster | null {
    if (!['keep', 'time'].includes(planOf(line, pick))) return null
    const { standing, project } = laidNow()
    const had = standing.get(pick.id)
    if (had) return had
    const height = new Map(project.tracks.map((t, i) => [t.id, i]))
    const parts = project.clips
      .filter((c) => c.poster?.line === pick.id)
      .sort((a, b) => height.get(a.trackId)! - height.get(b.trackId)!)
      .map(({ transform, text, solid, assetId }): DrawnPart => {
        if (text) return { transform, text }
        if (solid) return { transform, card: { color: solid.color, ...(solid.shape ? { shape: solid.shape } : {}) } }
        return { transform, print: { key: project.assets.find((a) => a.id === assetId)?.path ?? '' } }
      })
    const made = { parts }
    standing.set(pick.id, made)
    return made
  }

  /** The photos on the posters the lines ask for. */
  const shownPhotos = (of: PosterList): Set<string> =>
    new Set(of.lines.slice(0, MOST_POSTERS).flatMap(({ pictures = [], design }) => pictures.slice(0, design ? designOf(design)?.layout.pictures : 3).flatMap((p) => ('asset' in p ? [p.asset] : []))))
  let counted: { assets: Project['assets']; list: PosterList; got: PosterPhotos } | null = null
  function posterPhotos(): PosterPhotos {
    const { project } = get()
    const now = list()
    if (counted?.assets === project.assets && counted.list === now) return counted.got
    const shown = shownPhotos(now)
    const here = photosToDeal(added(project, now), inProject(project))
    const asked = new Set([...(now.photos ?? []), ...shown])
    const videos = (now.photos ?? []).filter((id) => project.assets.some((a) => a.id === id && !a.offline && a.kind === 'video'))
    const got = {
      here: here.length, used: here.filter((id) => shown.has(id)).length, away: project.assets.filter((a) => a.offline && asked.has(a.id)).length,
      ...(videos.length > 0 ? { videos: { here: videos.length, used: videos.filter((id) => shown.has(id)).length } } : {})
    }
    counted = { assets: project.assets, list: now, got }
    return got
  }

  const wholeFor = (picture: PosterPicture): WholeBecause | null => pictures.whole(get().project, shownOf(picture))
  /** What is missing to cut these out. */
  const lacking = (some: readonly PosterPicture[]): 'finder' | 'helper' | null => {
    const why = some.map(wholeFor)
    return why.includes('helper') ? 'helper' : why.includes('finder') ? 'finder' : null
  }
  let planned: { setting: PosterSetting; lines: PosterList['lines']; news: number; clock: unknown; plan: ReturnType<PostersState['posterPlan']> } | null = null

  return {
    ...times.state,
    posterDraft: null,
    posterLook: null,
    posterNews: 0,
    posterPrints: 0,
    posterOpen: null,
    posterCutting: null,
    posterSamples: false,
    postersBuilding: false,
    posterWork: null,
    posterNote: null,
    posterDropNote: null,
    posterDividing: [],
    posterMatching: null,
    posterMatchNote: null,

    refreshPosters,
    typePosterWords,
    settlePosters,
    addPosterPhotos,
    pickPosterPhotos: async () => {
      const generation = get().projectGeneration
      const paths = await window.forge.pickMedia()
      if (get().projectGeneration === generation) await addPosterPhotos(paths)
    },
    setPosterBig: (line, big) => changePick(line, (pick) => withBig(pick, big)),
    setPosterPictures: (line, some) => {
      void finderFor(some.flatMap((picture) => ('asset' in picture ? [picture.asset] : [])))
      changePick(line, (pick) => withPictures(pick, some))
    },
    setPosterBegins: (line, asset, from) => changePick(line, (pick) => withBegin(pick, asset, from)),
    setPosterDesign: (line, design) => changePick(line, (pick) => withDesign(pick, design)),
    freePosterDesign: (line) => changePick(line, withoutDesign),
    setPosterSeconds: (line, seconds) => changePick(line, (pick) => withSeconds(pick, seconds)),
    setPosterLook,
    dividePosterLine: async (line) => {
      const waiting = get().posterDividing
      if (waiting.includes(line)) return
      set({ posterDividing: [...waiting, line] })
      // One after the other: the model answers one at a time, and whoever asks for the first goes on with these.
      if (waiting.length > 0) return
      const generation = get().projectGeneration
      for (let next: string | undefined = line; next !== undefined; next = get().posterDividing[0]) {
        await divide(next, () => get().projectGeneration === generation)
        if (get().projectGeneration !== generation) return
        set({ posterDividing: get().posterDividing.slice(1) })
      }
    },
    matchPosterPhotos,
    cancelMatch,
    openPosterRow: (line) => {
      set({ posterOpen: line })
      lookOn()
    },
    showPosterSamples: (on) => {
      if (get().posterSamples === on) return
      set({ posterSamples: on })
      if (on) refreshPosters()
    },
    cutPosterPhotosAgain: () => void cutAgain(LACKS),
    cutPosterVideosAgain: () => void cutAgain(LACKS, 'videos'),

    buildPosters: () => build(),
    remakePoster: (line) => build(new Set([line])),
    cancelPosters,
    interruptPosters: () => {
      if (!run && !matching) return false
      const alone = (run ?? matching)!.past === get().past
      // With the tile closed nobody sees it stop.
      if (get().shelfTool !== 'narration') get().notify(!run ? MATCH_STOPPED : get().postersBuilding ? BUILD_STOPPED : LOOK_STOPPED, 'info')
      cancelMatch()
      cancelPosters()
      return alone
    },
    clearPosters: () => {
      if (run || Date.now() - endedAt < CLEAR_WAITS_MS || saysLocked()) return
      settlePosters(true)
      get().update((p) => {
        const view = typedView(p)
        const cleared = withoutPosters(view)
        return cleared === view ? p : fromTypedView(cleared, p)
      })
      set({ posterNote: null })
    },
    stopPosters: () => {
      clearTimeout(typed)
      clearTimeout(rested)
      cancelMatch()
      cancelPosters()
      looks.abort()
      looks = new AbortController()
      stood.clear()
      lastKnown.clear()
      if (get().posterCutting) set({ posterCutting: null })
      visit = {}
    },

    posterRefilled,
    posterList: list,
    posterRow,
    posterOffers,
    posterIn,
    posterPrint: (want) => pictures.face(want),
    posterPicturePath: (picture) => pictures.path(get().project, picture) ?? null,
    posterStill: (picture) => pictures.still(get().project, shownOf(picture)),
    posterWhole: wholeFor,
    posterLacks: () => {
      const { project } = get()
      const now = list()
      return lacking([...shownIn(now).filter((picture) => !isFilm(picture)), ...added(project, now).map((asset) => ({ asset }))])
    },
    posterFilmsLack: () => lacking(shownIn(list()).filter(isFilm)),
    // The same answer while nothing it is made from has changed: the page asks in a selector.
    posterPlan: () => {
      const { project, posterNews: news } = get()
      const now = list()
      const setting = settingOf(project, now)
      if (!setting) return NO_PLAN
      // Until the beats or the words are here nobody knows what a Build will do, and it waits for them.
      const clock = times.waits() ? null : times.clock()
      if (planned?.setting === setting && planned.lines === now.lines && planned.news === news && planned.clock === clock) return planned.plan
      const lines = linesOf(now.words)
      const view = typedView(project)
      const { rows, problem, waits } = readyRows(lines, now.lines, setting, posterRow, { project: view })
      const plan = problem || !clock ? null : planPosters(view, rows, { clock })
      const pulled = plan?.problem === NOTHING_CHANGED ? filmsPulled(view) : []
      planned = {
        setting, lines: now.lines, news, clock,
        plan: { count: lines.length, problem: waits ? null : problem, plan: plan && pulled.length > 0 ? { ...plan, problem: null, notes: [...plan.notes, printedAgain(pulled)] } : plan }
      }
      return planned.plan
    },
    posterPhotos,
    posterStanding,
    posterAway: (line, pick) => planOf(line, pick) === 'away',
    posterLocked: () => postersLocked(here()),
    posterMatchSaid: () => (get().past === matchSaid?.past && list().words === matchSaid.words ? get().posterMatchNote : null),
    posterSaid: () => (get().past === saidAt ? get().posterNote : null),
    posterNotShown: () => {
      const { project } = get()
      const setting = settingOf(project, list())
      return setting && notShownNote(notShown(setting).flatMap((id) => project.assets.find((a) => a.id === id)?.name ?? []))
    }
  }
}
