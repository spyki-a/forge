import { appPropFile, entriesOfKind, isAppProp, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { assetPath } from '@shared/assetPath'
import type { FilmStretch } from '@shared/cutout'
import { cutoutProgressLine, TO_CUT_A_PHOTO, TO_CUT_THEM, type FoundFilm, type FoundPicture, type PrintAsk, type PrintedFile, type WholeBecause } from '@shared/cutoutCalls'
import { wholePicture } from '@shared/cutoutFacts'
import { freshId } from '@shared/edit/recipes'
import type { PosterFiles } from '@shared/posters/lay'
import type { KnownPicture, PrintWant } from '@shared/posters/place'
import { isFilm, type PosterPicture } from '@shared/posters/types'
import type { MediaAsset, Project } from '@shared/timeline'
import { useCatalog } from './catalog'

/** A picture a line shows. `film`: the frames of a video that are looked at. */
export interface Shown {
  picture: PosterPicture
  film?: FilmStretch
}

/** A Build that lacks one of its pictures: said in words of its own, and nothing is placed. */
export class PictureGone extends Error {}
/** Somebody stands cut out on a poster and has to be cut out once more, and what does that is not here. */
export class NotCut extends Error {
  /** For the person. */
  readonly says: string
  constructor(because: WholeBecause, film: boolean) {
    const says = `${(film ? TO_CUT_THEM : TO_CUT_A_PHOTO)[because === 'none' ? 'failed' : because]}.`
    super(says)
    this.says = says
  }
}

/**
 * What is known of the pictures of posters, their small prints and their large
 * ones: one for the app, so what was found for one page of Narration is there
 * for the other. A value handed out is the same object while nothing changed.
 */
export interface PosterPictures {
  /** Null: not known yet. `filling`: a photo whose disk is not here now is not one that has left. */
  known(project: Project, shown: Shown, filling?: boolean): KnownPicture | null | 'gone'
  /** Null: not there. Undefined: the app's pictures are not listed yet. */
  path(project: Project, picture: PosterPicture): string | null | undefined
  /** The small picture of a video's stretch, all of its frame; null until it is found. */
  still(project: Project, shown: Shown): string | null
  /** Why it is printed whole, or null. */
  whole(project: Project, picture: Shown): WholeBecause | null
  /** Of a video `known` calls 'gone': its file is there, and could not be read when it was looked at (`full`: for want of room on the disk). Null: it is not there. It is looked at again after `retry`. */
  unread(project: Project, shown: Shown): 'failed' | 'full' | null
  /** The second a video's last picture ends, once it was looked at: its sound may go on. */
  seconds(project: Project, asset: string): number | null
  /**
   * Looks for what is not known yet: the app's own pictures at once, photos one
   * at a time, then videos one at a time. `about` is who asks: its newer call
   * takes the place of its older one, which then resolves. Resolves when all of
   * it is known, or on the signal.
   */
  find(project: Project, wanted: readonly Shown[], about: Page, said: (at: number, of: number, film: boolean) => void, signal: AbortSignal): Promise<void>
  /** Those that lacked a finder, or failed, are not known any more: both pages hear it. True when there were some. `of`: only photos, whose finder is the subject finder, or only videos, whose is the person finder. */
  forget(because: readonly WholeBecause[], of?: 'photos' | 'videos'): boolean
  /** A file that could not be read may be there again, and what could not be printed small may be now. With `paths` only of those files. */
  retry(paths?: ReadonlySet<string>): void
  /** The person finder's fetch is over: the videos waited for it. */
  resume(): void
  /** The small print of a row or a card, or null while there is none. A video's is a still one. */
  face(want: PrintWant): string | null
  /** Makes those that are not there, four at a time, and waits while a Build prints. A newer call of the same page takes the place of its older one. */
  faces(project: Project, wants: readonly PrintWant[], about: Page): void
  /** The large prints of a Build, each once; null when it was stopped, or when one was not known any more and has to be found again. Rejects when one could not be made (`PictureGone`: its file is not there; `NotCut`: it cannot be cut out now). */
  print(project: Project, wants: readonly PrintWant[], said: (line: string, at: number, of: number) => void, signal: AbortSignal): Promise<PosterFiles | null>
  /** Called after each thing that was found out or printed small, and when something is to be found out once more (`forget`). Hands back the way out. */
  onNews(run: (what: News) => void): () => void
}
/** The page of Narration that asks: the typed lines, or the person's video. */
export type Page = 'words' | 'talk'
export type News = 'found' | 'forgotten' | 'printed'

type Seen = { facts: KnownPicture['facts']; cut: Extract<FoundPicture, { cut: unknown }>['cut']; because?: WholeBecause; still?: { whole: string; cut?: string } }
/** What main said of a picture; or that it is not there, or could not be read (`unread`). */
type Known = Seen | 'gone' | 'failed' | 'full'
const isSeen = (found: Known | undefined): found is Seen => typeof found === 'object'

/** The app's own pictures, by the name a pick calls them. */
export const propName = (file: string): string => file.replace(/\.png$/, '').replace(/_/g, ' ')

/** The rows' pictures and the designs' cards are printed on a canvas this many pixels on its shorter side: they are the size of a stamp, and a whole print of each design would be a megabyte. */
const FACE_SIDE = 360
const FACES_AT_ONCE = 4

export function createPictures(store: { get: () => { project: Project; personFetch: unknown } }): PosterPictures {
  /** By path, and of a video by the frames too. A photo cut out once stays so for as long as the app is open. */
  const known = new Map<string, Known>()
  /** The same object for a picture as long as what is known of it is the same: pick.ts asks by it. */
  const kept = new Map<string, KnownPicture>()
  /** The small pictures of a video, by its file and where its picture begins: a row asks by that. A talk is looked at from a little before its line. */
  const stills = new Map<string, { whole: string; cut?: string }>()
  /** The second the pictures of a video end, by its file. */
  const ends = new Map<string, number>()
  const faces = new Map<string, string>()
  /** Prints that could not be made: not asked for again before something changes. */
  const faceless = new Set<string>()
  /** Photos whose outline was found once more because it had left the disk: a disk that keeps none would have it found for ever. */
  const soughtTwice = new Set<string>()
  const hears = new Set<(what: News) => void>()
  const news = (what: News): void => [...hears].forEach((hear) => hear(what))

  /* ------------------------------------------------------- where a picture is */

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
  function path(project: Project, picture: PosterPicture): string | null | undefined {
    if ('asset' in picture) return assetOf(project, picture)?.path || null
    const entry = propEntry(picture.prop)
    return entry ? assetPath(useCatalog.getState().root, entry.file) : entry
  }
  const keyOf = (file: string, film?: FilmStretch): string => (film ? `${file}|${JSON.stringify(film)}` : file)
  /** What was said of it, or undefined. */
  function said(project: Project, { picture, film }: Shown): Known | undefined {
    const file = path(project, picture)
    return file ? known.get(keyOf(file, film)) : undefined
  }

  function knownOf(project: Project, shown: Shown, filling = false): KnownPicture | null | 'gone' {
    const { picture, film } = shown
    const file = path(project, picture)
    if (file === null) return 'gone'
    if (file === undefined) return null
    const asset = assetOf(project, picture)
    if (asset?.offline) return filling ? null : 'gone'
    // A video of which nobody has said where it begins: its line gets that first (posters/pictures.ts `withBegins`).
    if (asset?.kind === 'video' && !film) return null
    const found = known.get(keyOf(file, film))
    if (!found) return null
    // Its line keeps what it has: it is read again at the next Build.
    if (found === 'failed' || found === 'full') return filling ? null : 'gone'
    if (found === 'gone') {
      // A drive that was pulled out while the app is open: what was printed from the photo stands, so its line keeps it. One that never could be read is replaced.
      const printed = asset !== undefined && project.assets.some((a) => a.cutout?.of === asset.id)
      return filling && printed ? null : 'gone'
    }
    const name = 'asset' in picture ? keyOf(`a:${picture.asset}`, film) : `p:${picture.prop}`
    const same = kept.get(name)
    if (same?.facts === found.facts) return same
    const lacks = film && found.because !== 'none' ? found.because : undefined
    const value: KnownPicture = { picture, facts: found.facts, clear: found.cut === 'clear', ...(lacks ? { lacks } : {}) }
    kept.set(name, value)
    return value
  }

  /* --------------------------------------------------------------- finding out */

  interface Asked {
    project: Project
    wanted: readonly Shown[]
    said: (at: number, of: number, film: boolean) => void
    /** How many of each kind were found since it had nothing left to ask for. */
    done: { photo: number; film: number }
    resolve: () => void
  }
  const asked = new Map<Page, Asked>()
  type One = { file: string; film?: FilmStretch; from?: number; asset?: MediaAsset }
  /** What of it is to be found out, each once. */
  function unknownOf({ project, wanted }: Asked, kind: 'prop' | 'photo' | 'film'): One[] {
    const all = wanted.flatMap(({ picture, film }): One[] => {
      const asset = assetOf(project, picture)
      if (('prop' in picture ? 'prop' : asset?.kind === 'video' ? 'film' : 'photo') !== kind || asset?.offline || (kind === 'film' && !film)) return []
      const file = path(project, picture)
      return file && !known.has(keyOf(file, film)) ? [{ file, film, asset, ...(isFilm(picture) ? { from: picture.from } : {}) }] : []
    })
    return [...new Map(all.map((one) => [keyOf(one.file, one.film), one])).values()]
  }
  /** The one that finds a photo's person or thing, or the person in a video, now. */
  let looking: { id: string; key: string; film: boolean } | null = null

  /** Says to each who waits for it which of how many is being looked at. */
  function tell(): void {
    if (!looking) return
    const { key, film } = looking
    for (const ask of asked.values()) {
      const left = unknownOf(ask, film ? 'film' : 'photo')
      const done = ask.done[film ? 'film' : 'photo']
      if (left.some((one) => keyOf(one.file, one.film) === key)) ask.said(done + 1, done + left.length, film)
    }
  }
  function settle(): void {
    for (const [about, ask] of [...asked]) {
      if (unknownOf(ask, 'prop').length + unknownOf(ask, 'photo').length + unknownOf(ask, 'film').length > 0) continue
      asked.delete(about)
      ask.resolve()
    }
  }

  async function pictures(paths: readonly string[], about: string, id: string): Promise<void> {
    let answers: FoundPicture[]
    try {
      answers = await window.forge.findCutouts({ id, for: about, pictures: [...paths] })
    } catch {
      if (looking?.id !== id && about !== PROPS) return
      // Nothing said may leave a line waiting for ever: the photo is used as it is.
      answers = paths.map((file) => {
        const asset = store.get().project.assets.find((a) => a.path === file)
        return { path: file, cut: 'whole', facts: wholePicture(asset?.width ?? 1080, asset?.height ?? 1080), because: 'failed' }
      })
    }
    for (const found of answers) known.set(found.path, 'gone' in found ? 'gone' : { facts: found.facts, cut: found.cut, ...('because' in found ? { because: found.because } : {}) })
  }
  async function film({ file, film: stretch, from = stretch.runs[0].at, asset }: One & { film: FilmStretch }, id: string): Promise<void> {
    let found: FoundFilm
    try {
      ;[found] = await window.forge.findFilms({ id, for: 'posters-films', films: [{ path: file, film: stretch }] })
    } catch {
      if (looking?.id !== id) return
      found = { cut: 'whole', facts: wholePicture(asset?.width ?? 1080, asset?.height ?? 1920), still: { whole: '' }, because: 'failed' }
    }
    if ('still' in found) stills.set(`${file}|${from}`, found.still)
    if ('ends' in found && found.ends !== undefined) ends.set(file, found.ends)
    known.set(keyOf(file, stretch), 'gone' in found ? 'gone' : 'unread' in found ? (found.full ? 'full' : 'failed') : { facts: found.facts, cut: found.cut, still: found.still, ...('because' in found ? { because: found.because } : {}) })
  }

  const PROPS = 'posters-props'
  let propsAsked = false
  /** The app's own pictures have clear parts: they are read at once and wait for no photo. */
  async function props(): Promise<void> {
    if (propsAsked) return
    propsAsked = true
    const wanted = (): string[] => [...new Set([...asked.values()].flatMap((ask) => unknownOf(ask, 'prop').map((one) => one.file)))]
    try {
      for (let paths = wanted(); paths.length > 0; paths = wanted()) {
        await pictures(paths, PROPS, freshId('posters'))
        news('found')
        settle()
      }
    } finally {
      propsAsked = false
    }
  }

  /** The next one, a photo before a video. The person finder that is on its way is waited for: without it a video would be taken whole, and looked at twice. */
  function nextOne(): One | null {
    const all = [...asked.values()].reverse()
    const photo = all.flatMap((ask) => unknownOf(ask, 'photo'))[0]
    return photo ?? (store.get().personFetch ? null : (all.flatMap((ask) => unknownOf(ask, 'film'))[0] ?? null))
  }
  /** One at a time: each is seconds of the whole computer. */
  async function inTurn(): Promise<void> {
    for (let next = looking ? null : nextOne(); next; next = looking ? null : nextOne()) {
      const mine = { id: freshId('posters'), key: keyOf(next.file, next.film), film: next.film !== undefined }
      looking = mine
      tell()
      const waiting = [...asked.values()].filter((ask) => unknownOf(ask, mine.film ? 'film' : 'photo').some((one) => keyOf(one.file, one.film) === mine.key))
      if (next.film) await film({ ...next, film: next.film }, mine.id)
      else await pictures([next.file], 'posters-photos', mine.id)
      // It was not wanted any more, or its project is closed: whoever took its place goes on.
      if (looking !== mine) return
      looking = null
      for (const ask of waiting) ask.done[mine.film ? 'film' : 'photo']++
      news('found')
      settle()
    }
  }

  function find(project: Project, wanted: readonly Shown[], about: Page, saying: Asked['said'], signal: AbortSignal): Promise<void> {
    const older = asked.get(about)
    return new Promise((resolve) => {
      const stop = (): void => {
        asked.delete(about)
        mine.resolve()
        drop()
      }
      const mine: Asked = {
        project, wanted: signal.aborted ? [] : wanted, said: saying, done: older?.done ?? { photo: 0, film: 0 },
        // The signal is there for as long as its project is open, and this is asked at each letter.
        resolve: () => (signal.removeEventListener('abort', stop), resolve())
      }
      asked.set(about, mine)
      older?.resolve()
      signal.addEventListener('abort', stop)
      drop()
      settle()
      tell()
      void props()
      void inTurn()
    })
  }
  /** The one that is looked at is stopped when nobody waits for it any more. */
  function drop(): void {
    if (!looking) return
    const { id, key, film: isVideo } = looking
    if ([...asked.values()].some((ask) => unknownOf(ask, isVideo ? 'film' : 'photo').some((one) => keyOf(one.file, one.film) === key))) return
    looking = null
    void window.forge.cancelCutouts({ id }).catch(() => undefined)
    void inTurn()
  }

  /* ----------------------------------------------------------- the small prints */

  /** How main is asked for a print, at its own size or as small as a card. A video's small one is of the still picture of its middle. */
  function askFor(project: Project, want: PrintWant, small: boolean): PrintAsk | null {
    const file = path(project, want.picture)
    const k = small ? Math.min(1, FACE_SIDE / want.side) : 1
    const { cut, box, look, film: frames } = want
    const size = { shown: want.shown * k, side: want.side * k }
    if (!file) return null
    if (!small || !isFilm(want.picture)) return { picture: file, ...(frames ? { film: frames } : {}), cut, box, look, ...size }
    const still = stills.get(`${file}|${want.picture.from}`)
    const picture = cut === 'subject' ? still?.cut : still?.whole
    return picture ? { picture, cut: cut === 'subject' ? 'clear' : 'whole', box, look, ...size } : null
  }
  /** Of each page; the one that asked last goes first. */
  const wants = new Map<Page, { project: Project; list: readonly PrintWant[] }>()
  /** The press that prints small now. */
  let printing: string | null = null
  /** How many Builds print. */
  let large = 0
  async function printFaces(): Promise<void> {
    if (printing) return
    const wanted = (): { project: Project; want: PrintWant }[] => {
      const all = [...wants.values()].reverse().flatMap(({ project, list }) => list.map((want) => ({ project, want })))
      return [...new Map(all.map((one) => [one.want.key, one])).values()].filter(({ want: { key } }) => !faces.has(key) && !faceless.has(key))
    }
    try {
      // While a build or a new look prints, the computer is theirs.
      for (let left = wanted(); left.length > 0 && large === 0; left = wanted()) {
        const some = left.slice(0, FACES_AT_ONCE).flatMap(({ project, want }) => {
          const ask = askFor(project, want, true)
          if (!ask) faceless.add(want.key)
          return ask ? [{ want, ask }] : []
        })
        if (some.length === 0) continue
        printing = freshId('posters')
        const made = await window.forge.printCutouts({ id: printing, for: 'posters-rows', prints: some.map(({ ask }) => ask) })
        let lost = false
        made.forEach((file, i) => {
          const { want, ask } = some[i]
          if ('path' in file) faces.set(want.key, file.path)
          else {
            lost = true
            if (isFilm(want.picture)) faceless.add(want.key)
            else if (file.missing === 'cut' && !soughtTwice.has(ask.picture)) {
              // Its outline was taken off the disk meanwhile: it is found again, and then printed.
              soughtTwice.add(ask.picture)
              known.delete(ask.picture)
            } else {
              faceless.add(want.key)
              if (file.missing === 'picture') known.set(ask.picture, 'gone')
            }
          }
        })
        news('printed')
        if (lost) news('found')
      }
    } catch {
      // A small picture less. The row shows the photo itself.
    } finally {
      printing = null
    }
  }

  /* ----------------------------------------------------------- the large prints */

  async function print(project: Project, list: readonly PrintWant[], saying: (line: string, at: number, of: number) => void, signal: AbortSignal): Promise<PosterFiles | null> {
    const prints = new Map<string, PrintedFile>()
    const own = new Map<string, MediaAsset>()
    if (signal.aborted) return null
    if (list.length === 0) return { prints, props: own }
    const id = freshId('posters')
    const isVideo = list[0].film !== undefined
    const asks = list.map((want) => askFor(project, want, false))
    if (asks.some((ask) => !ask)) throw new PictureGone()
    saying(cutoutProgressLine({ stage: 'print', at: 1, of: list.filter((want) => (want.film !== undefined) === isVideo).length, ...(isVideo ? { film: true } : {}) }), 0, list.length)
    const stop = (): void => void window.forge.cancelCutouts({ id }).catch(() => undefined)
    signal.addEventListener('abort', stop, { once: true })
    const stopListening = window.forge.onCutoutProgress((update) => {
      if (update.id === id && update.stage === 'print' && !signal.aborted) saying(cutoutProgressLine(update), update.at - 1, update.of)
    })
    large++
    if (printing) void window.forge.cancelCutouts({ id: printing }).catch(() => undefined)
    try {
      const made = await window.forge.printCutouts({ id, for: 'posters', prints: asks as PrintAsk[] })
      if (signal.aborted) return null
      let gone = false
      let again = false
      let cannot: NotCut | null = null
      made.forEach((file, i) => {
        if ('path' in file) return void prints.set(list[i].key, file)
        const { missing } = file
        const { picture, film: frames } = asks[i]!
        // Of a video whatever was found before: its file, or its finder, is not there for any part of it.
        const keys = frames ? [...known.keys()].filter((key) => key.startsWith(`${picture}|`)) : [picture]
        if (missing === 'picture') {
          gone = true
          for (const key of keys) known.set(key, 'gone')
          return
        }
        // Whoever is known as cut out is looked for once more: a poster that is new stands whole then. One that stands cut out would be asked for like this for ever.
        const whole = (key: string): WholeBecause | undefined => {
          const found = known.get(key)
          return isSeen(found) ? found.because : undefined
        }
        const cut = keys.filter((key) => !whole(key))
        for (const key of cut) known.delete(key)
        if (cut.length > 0) again = true
        else cannot ??= new NotCut(missing === 'cut' ? whole(picture)! : missing, frames !== undefined)
      })
      if (again || gone) news('found')
      if (gone) throw new PictureGone()
      if (cannot) throw cannot
      if (again) return null
      for (const { picture } of list) {
        if ('asset' in picture || own.has(picture.prop)) continue
        own.set(picture.prop, await window.forge.placeAsset(propEntry(picture.prop)!.file, project.settings.fps))
      }
      return signal.aborted ? null : { prints, props: own }
    } catch (err) {
      if (signal.aborted) return null
      throw err
    } finally {
      large--
      stopListening()
      signal.removeEventListener('abort', stop)
    }
  }

  return {
    known: knownOf,
    path,
    still: (project, shown) => {
      const found = said(project, shown)
      return (isSeen(found) && found.still?.whole) || null
    },
    whole: (project, shown) => {
      const found = said(project, shown)
      return (isSeen(found) && found.because) || null
    },
    unread: (project, shown) => {
      const found = said(project, shown)
      return found === 'failed' || found === 'full' ? found : null
    },
    seconds: (project, asset) => ends.get(path(project, { asset }) ?? '') ?? null,
    find,
    forget: (because, only) => {
      const isVideo = (found: Seen): boolean => found.still !== undefined
      const again = [...known].filter(([, found]) => isSeen(found) && found.because && because.includes(found.because) && (!only || isVideo(found) === (only === 'videos'))).map(([key]) => key)
      for (const key of again) known.delete(key)
      if (again.length > 0) news('forgotten')
      return again.length > 0
    },
    retry: (paths) => {
      if (!paths) {
        faceless.clear()
        soughtTwice.clear()
      }
      for (const [key, found] of known) if (!isSeen(found) && (!paths || [...paths].some((file) => key === file || key.startsWith(`${file}|`)))) known.delete(key)
    },
    resume: () => void inTurn(),
    face: ({ key }) => faces.get(key) ?? null,
    faces: (project, list, about) => {
      wants.delete(about)
      wants.set(about, { project, list })
      void printFaces()
    },
    print,
    onNews: (run) => {
      hears.add(run)
      return () => hears.delete(run)
    }
  }
}
