import { appPropFile, entriesOfKind, isAppProp, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { assetPath } from '@shared/assetPath'
import { cutoutProgressLine, type FoundPicture, type PrintAsk, type WholeBecause } from '@shared/cutoutCalls'
import { wholePicture } from '@shared/cutoutFacts'
import { isPhoto } from '@shared/edit/photos'
import { withPropSounds, withRemadeSounds } from '@shared/edit/propSounds'
import { withoutLooks } from '@shared/director/eyes'
import { readLook } from '@shared/director/look'
import type { CompletionRequest } from '@shared/director/provider'
import { freshId } from '@shared/edit/recipes'
import { caughtError, unwrapError } from '@shared/errorText'
import { matchPhotos, MOST_LOOKED, seenWords, type SeenPhoto, type Told } from '@shared/posters/ask'
import { givingWay, withBig, withDesign, withLook, withoutDesign, withPictures, withSeconds } from '@shared/posters/change'
import { laidFrom, LOCKED, planPosters, postersLocked, readyRows, rowPlan, type PosterPlan, type RowPlan } from '@shared/posters/build'
import { dressPosters, dressPrints, type DressSetting } from '@shared/posters/dress'
import { inputsOf, readInputs } from '@shared/posters/inputs'
import { clearPosters as withoutPosters, layPosters, posterCount, standsWhole, type PosterFiles } from '@shared/posters/lay'
import { BIG_FACES, SMALL_FACE, measureWith, type Measure } from '@shared/posters/letters'
import { beingWritten, divideLine, followPicks } from '@shared/posters/lines'
import { designOf } from '@shared/posters/layouts'
import { FIRST_LOOK } from '@shared/posters/looks'
import { dealNewPhotos, fillPicks, matchLines, MOST_POSTERS, notShown, notShownNote, NOT_READY, notSeenNote, offersFor, onNoPosterNote, photoOn, placeRow, takeMatched, without, type Offer, type PosterSetting, type RowPoster } from '@shared/posters/pick'
import { photosToDeal } from '@shared/posters/pictures'
import type { KnownPicture, PrintWant } from '@shared/posters/place'
import { MOST_ADDED } from '@shared/posters/saved'
import type { BigWords, PosterList, PosterLook, PosterPick, PosterPicture } from '@shared/posters/types'
import { linesOf, MOST_TYPED } from '@shared/posters/words'
import { facesFor } from '@shared/render/textPaint'
import { foundAgain } from '@shared/project/relink'
import type { ModelStatus } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import type { MediaAsset, Project } from '@shared/timeline'
import { faceSettled, useCatalog } from './catalog'
import type { DrawnPart } from './posterCanvas'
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
  /** The photo whose person or thing is being found now, for the line under the photos. */
  posterCutting: { at: number; of: number } | null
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
  /** Why a photo is printed whole, or null for one that is cut out or not known yet. */
  posterWhole: (picture: PosterPicture) => WholeBecause | null
  /** What is missing on this computer to cut the photos out, or null. */
  posterLacks: () => 'finder' | 'helper' | null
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

interface Host extends PostersState {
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
/** The rows' pictures and the designs' cards are printed on a canvas this many pixels on its shorter side: they are the size of a stamp, and a whole print of each design would be a megabyte. */
const FACE_SIDE = 360
const FACES_AT_ONCE = 4

export const VIDEOS_LATER = 'Videos in posters come later. What you dropped is in Upload.'
export const NO_PICTURE = 'Only pictures go on posters. What you dropped is in Upload.'
export const PICTURE_GONE = 'A picture is missing. Press it and choose another one.'
export const LINES_TAKEN_BACK = 'Undo took back your lines in Narration. Redo brings them back.'
export const BUILD_STOPPED = 'The posters were stopped. Nothing was placed.'
export const LOOK_STOPPED = 'The new look was stopped. The posters are as they were.'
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

/** What main said of a picture. */
type Known = { facts: KnownPicture['facts']; cut: FoundPicture extends infer F ? (F extends { cut: infer C } ? C : never) : never; because?: WholeBecause } | 'gone'

/** The app's own pictures, by the name a pick calls them. */
export const propName = (file: string): string => file.replace(/\.png$/, '').replace(/_/g, ' ')

export function createPosters(store: PostersStore): PostersState {
  const { get, set } = store
  /** By path. A photo cut out once stays so for as long as the app is open. */
  const known = new Map<string, Known>()
  /** The same object for a picture as long as what is known of it is the same: pick.ts asks by it. */
  const kept = new Map<string, KnownPicture>()
  const faces = new Map<string, string>()
  /** Prints that could not be made: not asked for again before something changes. */
  const faceless = new Set<string>()
  /** Photos whose outline was found once more because it had left the disk: a disk that keeps none would have it found for ever. */
  const soughtTwice = new Set<string>()
  let visit: object = {}
  /** The line that is being written for the first time, until the hand goes to another one or leaves the box. */
  let writing: string | null = null
  let typed: ReturnType<typeof setTimeout> | undefined
  let rested: ReturnType<typeof setTimeout> | undefined
  /** The one that finds a photo's person or thing now. */
  let looking: { id: string; path: string } | null = null
  let waiters: (() => void)[] = []
  let run: { stop: AbortController; id: string; past: readonly Project[] } | null = null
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

  let listed: { catalog: AssetCatalog; props: Map<string, CatalogEntry> } | null = null
  /** Null: there is no such picture. Undefined: they are not listed yet. */
  function propEntry(name: string): CatalogEntry | null | undefined {
    const { catalog } = useCatalog.getState()
    if (!catalog) return undefined
    if (listed?.catalog !== catalog) {
      const props = entriesOfKind(catalog, 'prop').filter(isAppProp).flatMap((entry) => {
        const file = appPropFile(entry.file)
        return file ? [[propName(file), entry] as const] : []
      })
      listed = { catalog, props: new Map(props) }
    }
    return listed.props.get(name) ?? null
  }
  const assetOf = (project: Project, picture: PosterPicture): MediaAsset | undefined => ('asset' in picture ? project.assets.find((a) => a.id === picture.asset) : undefined)
  /** Null: not there. Undefined: the app's pictures are not listed yet. */
  function pathOf(project: Project, picture: PosterPicture): string | null | undefined {
    if ('asset' in picture) return assetOf(project, picture)?.path || null
    const entry = propEntry(picture.prop)
    return entry ? assetPath(useCatalog.getState().root, entry.file) : entry
  }

  /** `filling`: a photo whose disk is not here now is not one that has left: its line keeps it. */
  function knownIn(project: Project, picture: PosterPicture, filling: boolean): KnownPicture | null | 'gone' {
    const path = pathOf(project, picture)
    if (path === null) return 'gone'
    if (path === undefined) return null
    if (assetOf(project, picture)?.offline) return filling ? null : 'gone'
    const found = known.get(path)
    if (!found) return null
    if (found === 'gone') {
      // A drive that was pulled out while the app is open: what was printed from the photo stands, so its line keeps it. One that never could be read is replaced.
      const printed = 'asset' in picture && project.assets.some((a) => a.cutout?.of === picture.asset)
      return filling && printed ? null : 'gone'
    }
    const name = 'asset' in picture ? `a:${picture.asset}` : `p:${picture.prop}`
    const same = kept.get(name)
    if (same?.facts === found.facts) return same
    const value: KnownPicture = { picture, facts: found.facts, clear: found.cut === 'clear' }
    kept.set(name, value)
    return value
  }

  /** The photos added here that are still in the project. */
  const added = (project: Project, { photos = [] }: PosterList): string[] => photos.filter((id) => project.assets.some((a) => a.id === id && !a.offline))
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
    const setting: PosterSetting = { look: of.look, canvas: { width, height }, measure, known: (picture) => knownIn(project, picture, filling), photos: photosToDeal(added(project, of), inProject(project)) }
    lastSetting[kind] = { project, words: of.words, photos: of.photos, setting }
    return setting
  }

  /** Every line's pick with what it lacks filled in: the same list when it lacks nothing. */
  function filled(project: Project, of: PosterList, all = false): PosterList {
    const setting = settingOf(project, of, true)
    if (!setting) return of
    const lines = linesOf(of.words)
    const picks = fillPicks(lines, givingWay(lines, of.lines, setting, all), setting)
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
  const laidIn = (project: Project): PosterPicture[] => project.clips.flatMap((c) => (c.poster?.part === 'ground' ? (readInputs(c.poster.of)?.pick.pictures ?? []) : []))
  /** Of these, the paths of which nothing is known yet. */
  function unknown(project: Project, pictures: readonly PosterPicture[], props: boolean): string[] {
    const paths = pictures.flatMap((picture) => {
      if ('prop' in picture !== props || assetOf(project, picture)?.offline) return []
      const path = pathOf(project, picture)
      return path && !known.has(path) ? [path] : []
    })
    return [...new Set(paths)]
  }

  async function find(paths: readonly string[], about: string, id: string): Promise<void> {
    let answers: FoundPicture[]
    try {
      answers = await window.forge.findCutouts({ id, for: about, pictures: [...paths] })
    } catch {
      if (looking?.id !== id && about !== PROPS) return
      // Nothing said may leave a line waiting for ever: the photo is used as it is.
      answers = paths.map((path) => {
        const asset = get().project.assets.find((a) => a.path === path)
        return { path, cut: 'whole', facts: wholePicture(asset?.width ?? 1080, asset?.height ?? 1080), because: 'failed' }
      })
    }
    for (const found of answers) known.set(found.path, 'gone' in found ? 'gone' : { facts: found.facts, cut: found.cut, ...('because' in found ? { because: found.because } : {}) })
  }
  const PROPS = 'posters-props'
  let propsAsked = false
  /** The app's own pictures have clear parts: they are read at once and wait for no photo. */
  async function lookAtProps(): Promise<void> {
    if (propsAsked) return
    propsAsked = true
    try {
      for (let paths = propsWanted(); paths.length > 0; paths = propsWanted()) {
        await find(paths, PROPS, freshId('posters'))
        landed()
        facesSoon()
      }
    } finally {
      propsAsked = false
    }
  }
  const propsWanted = (): string[] =>
    unknown(get().project, [...shownIn(list()), ...(get().posterSamples ? SAMPLES.flatMap(({ pick }) => pick.pictures!) : []), ...(dressing ? laidIn(get().project) : [])], true)
  /** First those the lines show, then the others that were added here. */
  function photosWanted(): string[] {
    const { project } = get()
    const now = list()
    return unknown(project, [...shownIn(now), ...(dressing ? laidIn(project) : []), ...added(project, now).map((asset) => ({ asset }))], false)
  }

  /** One photo at a time: each is seconds of the whole computer. */
  async function lookAtPhotos(): Promise<void> {
    if (looking) return
    for (let done = 0, wanted = photosWanted(); wanted.length > 0; done++, wanted = photosWanted()) {
      const [path] = wanted
      const mine = { id: freshId('posters'), path }
      looking = mine
      set({ posterCutting: { at: done + 1, of: done + wanted.length } })
      await find([path], 'posters-photos', mine.id)
      // It was not wanted any more, or its project is closed: whoever took its place goes on.
      if (looking !== mine) return
      looking = null
      landed()
      facesSoon()
    }
    if (get().posterCutting) set({ posterCutting: null })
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
    return [...new Map(wants.map((want) => [want.key, want])).values()].filter(({ key }) => !faces.has(key) && !faceless.has(key))
  }
  /** How main is asked for a print, at its own size or as small as a card. */
  function askFor(project: Project, want: PrintWant, small: boolean): PrintAsk | null {
    const picture = pathOf(project, want.picture)
    const k = small ? Math.min(1, FACE_SIDE / want.side) : 1
    return picture ? { picture, cut: want.cut, box: want.box, look: want.look, shown: want.shown * k, side: want.side * k } : null
  }
  let printing: string | null = null
  const facesSoon = (): void => {
    clearTimeout(rested)
    rested = setTimeout(() => void printFaces(), FACE_REST_MS)
  }
  async function printFaces(): Promise<void> {
    if (printing) return
    try {
      // While a build or a new look prints, the computer is theirs.
      for (let wants = facesWanted(); wants.length > 0 && !run; wants = facesWanted()) {
        const { project } = get()
        const some = wants.slice(0, FACES_AT_ONCE).flatMap((want) => {
          const ask = askFor(project, want, true)
          if (!ask) faceless.add(want.key)
          return ask ? [{ want, ask }] : []
        })
        if (some.length === 0) continue
        printing = freshId('posters')
        const made = await window.forge.printCutouts({ id: printing, for: 'posters-rows', prints: some.map(({ ask }) => ask) })
        const cutLost: string[] = []
        made.forEach((file, i) => {
          if ('path' in file) faces.set(some[i].want.key, file.path)
          else if (file.missing === 'cut' && !soughtTwice.has(some[i].ask.picture)) cutLost.push(some[i].ask.picture)
          else {
            faceless.add(some[i].want.key)
            if (file.missing === 'picture') known.set(some[i].ask.picture, 'gone')
          }
        })
        // Their outlines were taken off the disk meanwhile: they are found again, and then printed.
        for (const path of cutLost) {
          soughtTwice.add(path)
          known.delete(path)
        }
        news('posterPrints')
        if (made.some((file) => 'missing' in file)) {
          landed()
          lookOn()
        }
      }
    } catch {
      // A small picture less. The row shows the photo itself.
    } finally {
      printing = null
    }
  }

  /** The project the tile was opened in. Nobody pays for the outlines of a project whose posters they do not look at. */
  let openIn = -1

  /** Whatever is still to be found out, in three queues that do not wait for one another. */
  function lookOn(): void {
    if (get().projectGeneration !== openIn) return
    if (looking && !photosWanted().includes(looking.path)) {
      const { id } = looking
      looking = null
      set({ posterCutting: null })
      void window.forge.cancelCutouts({ id }).catch(() => undefined)
    }
    void lookAtProps()
    void lookAtPhotos()
    facesSoon()
  }

  function refreshPosters(opened = false): void {
    openIn = get().projectGeneration
    // Its photos are gone, a drive pulled out or taken from the project, and the line with the X with them.
    if (matching && posterPhotos().here === 0) cancelMatch()
    if (opened) {
      faceless.clear()
      soughtTwice.clear()
      // A photo whose file could not be read may be there again, and so may what cuts them out.
      for (const [path, found] of known) if (found === 'gone') known.delete(path)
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
  function cutAgain(because: readonly WholeBecause[]): boolean {
    const again = new Set<string>()
    for (const [path, found] of known) if (found !== 'gone' && found.because && because.includes(found.because)) again.add(path)
    if (again.size === 0) return false
    for (const path of again) known.delete(path)
    // A design was found for the whole photo. Where nobody chose it and no poster stands, the line gets the one it would have had.
    const { project } = get()
    const shows = (pick: PosterPick): boolean => !!pick.pictures?.some((p) => again.has(pathOf(project, p) ?? ''))
    const now = list()
    const lines = now.lines.map((pick) => (!pick.built && !pick.own?.includes('design') && shows(pick) ? without(pick, 'design') : pick))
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
      for (const { path } of healed.assets) if (known.get(path) === 'gone') known.delete(path)
      store.land(() => healed)
    }
    const now = get()
    const from = (a: MediaAsset): number => paths.findIndex((path) => [a.source, a.path].some((own) => own !== undefined && (own === path || own.startsWith(`${path}/`) || own.startsWith(`${path}\\`))))
    // In the order dropped; a folder's own in the order it was read.
    const dropped = now.project.assets.map((asset) => ({ asset, at: from(asset) })).filter(({ asset, at }) => at >= 0 && (!had.has(asset.id) || paths.includes(asset.source ?? asset.path))).sort((a, b) => a.at - b.at).map(({ asset }) => asset)
    const photos = dropped.filter(isPhoto).map((a) => a.id)
    if (photos.length < dropped.length) set({ posterDropNote: dropped.some((a) => a.kind === 'video') ? VIDEOS_LATER : NO_PICTURE })
    if (photos.length === 0) return

    settlePosters(true)
    const list0 = list()
    // Those that are missing keep their place: they may be the next that are dropped.
    const stay = (list0.photos ?? []).filter((id) => now.project.assets.some((a) => a.id === id))
    const next: PosterList = { ...list0, photos: [...new Set([...stay, ...photos])].slice(0, MOST_ADDED) }
    const setting = settingOf(now.project, next, true)
    const lines = linesOf(next.words)
    const fresh = photos.filter((id) => !list0.photos?.includes(id))
    const dealt = setting ? dealNewPhotos(lines, next.lines, fresh, setting) : next.lines
    const with_ = filled(now.project, { ...next, lines: dealt as PosterPick[] })
    // The drop is one thing: where the files brought an undo step, this is in it.
    if (get().past !== before.past) store.land((p) => ({ ...p, posters: with_ }))
    else keep(with_, {})
    set({ posterNote: null })
    refreshPosters()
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
    const facts = (pick.pictures ?? []).map(setting.known)
    const had = placed.get(pick)
    if (had && had.line === line && had.look === look && had.measure === measure && had.width === canvas.width && had.height === canvas.height && had.known.length === facts.length && had.known.every((one, i) => one === facts[i])) return { of: had, setting }
    const of: Placed = { line, look, measure, ...canvas, known: facts, in: new Map() }
    placed.set(pick, of)
    return { of, setting }
  }
  function posterIn(line: string, pick: PosterPick, design: string | undefined): RowPoster {
    const got = placedFor(line, pick)
    if (!got) return NOT_KNOWN
    const name = design ?? ''
    const had = got.of.in.get(name)
    if (had) return had
    const made = placeRow(line, pick, got.setting, design)
    got.of.in.set(name, made)
    return made
  }
  const posterRow = (line: string, pick: PosterPick): RowPoster => posterIn(line, pick, pick.design)
  function posterOffers(line: string, pick: PosterPick): Offer[] {
    const got = placedFor(line, pick)
    return got ? (got.of.offers ??= offersFor(line, pick, got.setting)) : NO_OFFERS
  }

  /* -------------------------------------------------------------------- build */

  /** Waits until the photos of these pictures are known. False: stopped. */
  async function untilKnown(pictures: () => PosterPicture[], signal: AbortSignal): Promise<boolean> {
    const all = (): string[] => [...unknown(get().project, pictures(), false), ...unknown(get().project, pictures(), true)]
    const start = all().length
    for (let left = all().length; left > 0 && !signal.aborted; left = all().length) {
      const of = Math.max(start, left)
      const at = of - left + 1
      set({ posterWork: { line: cutoutProgressLine({ stage: 'find', at, of }), at: at - 1, of } })
      lookOn()
      await nextNews(signal)
    }
    return !signal.aborted
  }

  /** The pictures a Build has to know: a poster that stays as it stands needs none. */
  function neededBy(again?: ReadonlySet<string>): PosterPicture[] {
    const { project } = get()
    const now = list()
    const lines = linesOf(now.words).slice(0, MOST_POSTERS)
    const made = laidFrom(project)
    return lines.flatMap((line, i) => (rowPlan(made, now.lines[i], inputsOf(line, now.lines[i], project.settings), again) === 'make' ? (now.lines[i].pictures ?? []) : []))
  }

  /** Every one of these pictures printed at its own size; null when it was stopped or one is not there. */
  async function printAll(wants: readonly PrintWant[], mine: NonNullable<typeof run>): Promise<PosterFiles['prints'] | null> {
    if (wants.length === 0) return new Map()
    set({ posterWork: { line: cutoutProgressLine({ stage: 'print', at: 1, of: wants.length }), at: 0, of: wants.length } })
    const { project } = get()
    const asks = wants.map((want) => askFor(project, want, false))
    if (asks.some((ask) => !ask)) throw new GoneError()
    const stopListening = window.forge.onCutoutProgress((update) => {
      if (update.id === mine.id && update.stage === 'print' && run === mine) set({ posterWork: { line: cutoutProgressLine(update), at: update.at - 1, of: update.of } })
    })
    try {
      const made = await window.forge.printCutouts({ id: mine.id, for: 'posters', prints: asks as PrintAsk[] })
      if (mine.stop.signal.aborted) return null
      const out = new Map<string, { path: string; width: number; height: number; size: number }>()
      let again = false
      made.forEach((file, i) => {
        if ('path' in file) out.set(wants[i].key, file)
        else {
          again = true
          if (file.missing === 'cut') known.delete(asks[i]!.picture)
          else known.set(asks[i]!.picture, 'gone')
        }
      })
      if (!again) return out
      landed()
      if (made.some((file) => 'missing' in file && file.missing === 'picture')) throw new GoneError()
      return null
    } finally {
      stopListening()
    }
  }
  class GoneError extends Error {}

  /** Runs `work` as the one thing the tile is doing. Whatever happens, the timeline has all of it or none. */
  async function working(work: (mine: NonNullable<typeof run>, still: () => boolean) => Promise<void>, building: boolean): Promise<void> {
    const mine = { stop: new AbortController(), id: freshId('posters'), past: get().past }
    const generation = get().projectGeneration
    run = mine
    if (building) set({ postersBuilding: true })
    set({ posterNote: null })
    if (printing) void window.forge.cancelCutouts({ id: printing }).catch(() => undefined)
    try {
      await work(mine, () => run === mine && !mine.stop.signal.aborted && get().projectGeneration === generation)
    } catch (err) {
      if (run === mine && !mine.stop.signal.aborted) get().notify(err instanceof GoneError ? PICTURE_GONE : caughtError(err, 'posters'))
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
      for (let tries = 0; tries < 6; tries++) {
        if (!(await untilKnown(() => neededBy(again), signal)) || !still()) return
        settlePosters(true)
        const now = list()
        const setting = settingOf(get().project, now)
        if (!setting) {
          await nextNews(signal)
          continue
        }
        const lines = linesOf(now.words)
        const { rows, problem } = readyRows(lines, now.lines, setting, undefined, { project: get().project, again })
        const plan = problem ? null : planPosters(get().project, rows, { again, clock: times.clock() })
        if (!plan || plan.problem) {
          get().notify(problem ?? plan!.problem!, 'info')
          return
        }
        const wants = [...new Map(rows.flatMap((row, i) => (plan.rows[i] === 'make' ? row.poster!.prints : [])).map((want) => [want.key, want])).values()]
        const prints = await printAll(wants, mine)
        if (!still()) return
        if (!prints) continue
        const props = new Map<string, MediaAsset>()
        for (const { picture } of wants) {
          if ('asset' in picture || props.has(picture.prop)) continue
          props.set(picture.prop, await window.forge.placeAsset(propEntry(picture.prop)!.file, get().project.settings.fps))
        }
        await store.whenFree()
        if (!still()) return
        // Typed while it printed: written first, or what each line was built from would be lost with the next letter.
        settlePosters(true)
        // The video's shape or the look became another one meanwhile: they are placed again.
        const { project } = get()
        if (!same(project.settings, { ...project.settings, ...setting.canvas }) || !same(list().look, now.look)) continue
        const laid = layPosters(project, rows, { prints, props }, { again, clock: times.clock() })
        if (!laid.done) continue
        const had = new Set(project.clips.map((c) => c.id))
        store.inOneStep({}, () => {
          get().update(() => withRemadeSounds(project, laid.project))
          // The new sounds are asked for once those that stay stand where their props went: beside one that is still to move there was no room for one.
          get().update((p) => withPropSounds(p, laid.project.clips.flatMap((c) => (had.has(c.id) ? [] : [c.id]))))
        })
        set({ posterNote: laid.note })
        saidAt = get().past
        // At 0 the first poster is a bare background, and there was nothing else to look at.
        if (project.clips.length === 0) get().setPlayhead(standsWhole(laid.project.clips.filter((c) => c.poster?.line === now.lines[0].id), project.settings.fps))
        store.draw(laid.solidClipIds, laid.textClipIds)
        return
      }
    }, true)
  }

  /* --------------------------------------------------------- a look on what stands */

  function setPosterLook(patch: Partial<Omit<PosterLook, 'id'>>): void {
    if (get().postersBuilding) return
    settlePosters(true)
    const now = list()
    const to = withLook(dressing?.to ?? now.look, patch)
    if (same(to, dressing?.to ?? now.look)) return
    const key = store.stepNow() ?? {}
    if (posterCount(get().project) === 0) {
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
    const locked = postersLocked(get().project)
    if (locked) get().notify(LOCKED, 'info')
    return locked
  }

  async function dress(mine: NonNullable<typeof run>, still: () => boolean): Promise<void> {
    const before = get().project.posters?.look
    try {
      while (dressing) {
        const { version, to, key } = dressing
        const changed = (): boolean => dressing?.version !== version
        await new Promise((go) => setTimeout(go, LOOK_REST_MS))
        if (!still()) return
        if (changed()) continue
        if (!(await untilKnown(() => laidIn(get().project), mine.stop.signal)) || !still()) return
        const setting = (): DressSetting | null => settingOf(get().project, { ...list(), look: to })
        const asked = setting()
        if (!asked) {
          await nextNews(mine.stop.signal)
          continue
        }
        const prints = await printAll(dressPrints(get().project, to, asked), mine)
        await store.whenFree()
        // Another look was written meanwhile, with no poster there for a moment: what was on its way is not wanted either.
        if (!still() || get().project.posters?.look !== before) return
        if (changed() || !prints) continue
        if (saysLocked()) return
        settlePosters(true)
        const got = dressPosters(get().project, to, setting()!, prints)
        // The posters were changed meanwhile, and one of them needs another print.
        if (!got) continue
        store.inOneStep(key, () => get().update(() => ({ ...got.project, posters: filled(got.project, { ...got.project.posters!, look: to }, true) })))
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
    const { id, stop } = run
    run = null
    dressing = null
    endedAt = Date.now()
    stop.abort()
    set({ postersBuilding: false, posterWork: null, posterLook: null })
    void window.forge.cancelCutouts({ id }).catch(() => undefined)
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
    if (laidOn?.project.clips !== project.clips || laidOn.project.assets !== project.assets || laidOn.project.tracks !== project.tracks) laidOn = { project, made: laidFrom(project), standing: new Map() }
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
    const got = { here: here.length, used: here.filter((id) => shown.has(id)).length, away: project.assets.filter((a) => a.offline && asked.has(a.id)).length }
    counted = { assets: project.assets, list: now, got }
    return got
  }

  const wholeFor = (picture: PosterPicture): WholeBecause | null => {
    const found = known.get(pathOf(get().project, picture) ?? '')
    return !found || found === 'gone' ? null : (found.because ?? null)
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
    setPosterPictures: (line, pictures) => changePick(line, (pick) => withPictures(pick, pictures)),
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
      get().update(withoutPosters)
      set({ posterNote: null })
    },
    stopPosters: () => {
      clearTimeout(typed)
      clearTimeout(rested)
      cancelMatch()
      cancelPosters()
      if (looking) void window.forge.cancelCutouts({ id: looking.id }).catch(() => undefined)
      looking = null
      if (get().posterCutting) set({ posterCutting: null })
      visit = {}
    },

    posterRefilled,
    posterList: list,
    posterRow,
    posterOffers,
    posterIn,
    posterPrint: ({ key }) => faces.get(key) ?? null,
    posterPicturePath: (picture) => pathOf(get().project, picture) ?? null,
    posterWhole: wholeFor,
    posterLacks: () => {
      const { project } = get()
      const now = list()
      const why = [...shownIn(now), ...added(project, now).map((asset) => ({ asset }))].map(wholeFor)
      return why.includes('helper') ? 'helper' : why.includes('finder') ? 'finder' : null
    },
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
      const { rows, problem, waits } = readyRows(lines, now.lines, setting, posterRow, { project })
      planned = { setting, lines: now.lines, news, clock, plan: { count: lines.length, problem: waits ? null : problem, plan: problem || !clock ? null : planPosters(project, rows, { clock }) } }
      return planned.plan
    },
    posterPhotos,
    posterStanding,
    posterAway: (line, pick) => planOf(line, pick) === 'away',
    posterLocked: () => postersLocked(get().project),
    posterMatchSaid: () => (get().past === matchSaid?.past && list().words === matchSaid.words ? get().posterMatchNote : null),
    posterSaid: () => (get().past === saidAt ? get().posterNote : null),
    posterNotShown: () => {
      const { project } = get()
      const setting = settingOf(project, list())
      return setting && notShownNote(notShown(setting).flatMap((id) => project.assets.find((a) => a.id === id)?.name ?? []))
    }
  }
}
