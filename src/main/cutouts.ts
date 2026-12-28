import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, open, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import sharp, { type Sharp } from 'sharp'
import { APP_PROPS_FOLDER } from '@shared/assets/catalog'
import type { Cutout, FilmStretch } from '@shared/cutout'
import {
  FILM_NOT_READ,
  NO_PRESS,
  PRINTING_FAILED,
  cellIn,
  cutoutCancelRequest,
  filmsRequest,
  findRequest,
  madeWithNoPress,
  printName,
  printRequest,
  type CutoutProgress,
  type FilmAsk,
  type FoundFilm,
  type FoundPicture,
  type PrintAsk,
  type PrintedFile,
  type PrintedPicture,
  type WholeBecause
} from '@shared/cutoutCalls'
import { factsOf, wholePicture } from '@shared/cutoutFacts'
import { factsOfFilm, factsOfFrame, momentsOf, onlySure, type FrameFacts } from '@shared/cutoutFilm'
import { PLAIN_DISK_FULL } from '@shared/errorText'
import { PRINT_LONGEST, cellOf, filmSize, printSize } from '@shared/render/dots'
import { SMALL } from '@shared/render/dotsFilm'
import { SIDECAR_METHODS, type ModelStatus, type PeopleParams, type PeopleResult, type SalientParams, type SalientResult } from '@shared/sidecar/protocol'
import type { MediaAsset } from '@shared/timeline'
import { fileKey } from './assets'
import { probePictures } from './ffmpeg/probe'
import { CancelledError } from './ffmpeg/run'
import { renameWithRetry } from './net/fetchFile'
import { countOf, hasMatte, pictureOf, planesOf, printFilm, smallFrames, type FilmStretch as FilmToPrint } from './render/dotsFilm'
import { printDots, uprightPicture } from './render/dotsPrint'
import type { SidecarClient } from './sidecar/client'

/**
 * Cutting out and printing pictures, main's half (the contract is
 * shared/cutoutCalls.ts).
 *
 * - **A matte is kept** (`cutouts/`), for a cut takes the AI helper seven
 *   seconds and 8 GB of memory: a colour or a dot is changed from it.
 * - **A print is a working file** (`prints/`), a third of a second from its
 *   matte: Clear may take it, and it is made again when a project opens.
 * - **Both are named by what is in the picture**, not by where it is or when
 *   it was written (two of the app's own props can share a size and a time),
 *   so nothing is ever drawn over, and the same print is made once.
 * - **Nothing is refused for want of the finder.** A picture it cannot cut is
 *   told so, and is printed whole.
 * - **A film is printed one at a time**, whoever asks: one takes the processor
 *   for six seconds. Its person is found anew for each print, for that is a
 *   third of a second, and what stands meanwhile stands in `prints/work/`,
 *   which every launch empties (cacheSweep.ts).
 *
 * No picture's name is in a log line or a failure: sharp's own words, and the
 * helper's, name the file, so neither goes on from here.
 */
export interface CutoutsDeps {
  /** The AI helper, asked for each time (main's is replaced after a restart). Throws its sentence when there is none to run. */
  sidecar: () => Pick<SidecarClient, 'request'>
  /** Electron's userData, whatever the page sends. */
  userData: string
  ffmpeg: string
  ffprobe: string
  onProgress: (update: CutoutProgress) => void
}

export interface Cutouts {
  /** `cutout:find`. */
  find(payload: unknown): Promise<FoundPicture[]>
  /** `cutout:films`. */
  films(payload: unknown): Promise<FoundFilm[]>
  /** `cutout:print`. */
  print(payload: unknown): Promise<PrintedPicture[]>
  /** `cutout:cancel`. */
  cancel(payload: unknown): void
  /** Stops whatever runs: a quit, or a page that is gone. */
  stop(): void
  /**
   * A project's print as it was made, for one that is not on this computer:
   * its new place, or null when its picture cannot be read. Without the matte
   * it is the picture printed whole (cutoutCalls.ts `isUncut`). `side` is the
   * shorter side of the project's canvas. Never a film: that takes seconds, and
   * a project does not wait for it (renderer printing.ts `makeFilmsAgain`).
   */
  again(print: Pick<MediaAsset, 'path' | 'width' | 'height'> & { cutout: Cutout }, picture: string, side: number): Promise<{ path: string; size: number } | null>
  /**
   * Many of them in a row, with no press of the window's (cutoutCalls.ts
   * NO_PRESS). `next` comes before each: once they have gone on for a second
   * the window is told which one it is, and after its Stop the answer is no.
   */
  row(of: number): { next(): boolean; done(): void }
  /** This print is of a project that is open, or was in this run: Clear leaves it, and a film's thirty days begin anew. */
  hold(path: string): void
  isHeld(path: string): boolean
}

export const MATTES_FOLDER = 'cutouts'
export const PRINTS_FOLDER = 'prints'
/** In it, what stands for a moment while a film is looked at and printed. */
export const WORK_FOLDER = 'work'

/** A project with a few prints to make opens within this, and says nothing of them. */
const QUIET_MS = 1000

const isThere = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

/** One of the app's own props is a thing, whatever its outline looks like. */
const isProp = (path: string): boolean => basename(dirname(path)) === APP_PROPS_FOLDER

/** The longer side of a row's small picture of a film. */
const STILL_LONGEST = 480

/** The share of its pixels a picture has to leave clear for them to be a cut-out of its own, and not a stray soft corner. */
const CLEAR_LEAST = 0.01

const PIECE = 4 * 1024 * 1024
/**
 * Sixteen hex of what is in a film: its size and three pieces of 4 MB, the
 * first, the middle and the last. All of a wedding's 40 GB would be minutes
 * before anything was seen to happen.
 */
export async function filmKeyOf(path: string, signal: AbortSignal): Promise<string | null> {
  const file = await open(path, 'r').catch(() => null)
  if (!file) return null
  try {
    const { size } = await file.stat()
    const hash = createHash('sha1').update(String(size))
    const buffer = Buffer.allocUnsafe(Math.min(PIECE, size))
    for (const from of [0, Math.max(0, Math.floor((size - PIECE) / 2)), Math.max(0, size - PIECE)]) {
      if (signal.aborted) throw new CancelledError()
      const { bytesRead } = await file.read(buffer, 0, buffer.length, from)
      hash.update(buffer.subarray(0, bytesRead))
    }
    return hash.digest('hex').slice(0, 16)
  } catch (err) {
    if (err instanceof CancelledError) throw err
    return null
  } finally {
    await file.close().catch(() => undefined)
  }
}

/** A film's outline, by the name of its colours. */
const matteBeside = (name: string): string => name.replace(/\.mp4$/, '.matte.mp4')

export function createCutouts(deps: CutoutsDeps): Cutouts {
  const mattes = join(deps.userData, MATTES_FOLDER)
  const prints = join(deps.userData, PRINTS_FOLDER)
  const work = join(prints, WORK_FOLDER)
  /** What runs, by what it is for. */
  const running = new Map<string, { id: string; controller: AbortController }>()
  /** The press stopped last. Its Stop may come between its finding and its printing, when nothing runs, and that printing must not start. */
  let stopped: string | null = null
  const held = new Set<string>()

  /** `work` as the one thing that runs for `about`: an older one is stopped, and however it ends after that, it was cancelled. */
  async function only<T>({ id, for: about }: { id: string; for: string }, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (id === stopped) throw new CancelledError()
    running.get(about)?.controller.abort()
    const mine = { id, controller: new AbortController() }
    running.set(about, mine)
    try {
      const answer = await work(mine.controller.signal)
      if (!mine.controller.signal.aborted) return answer
    } catch (err) {
      if (!mine.controller.signal.aborted) throw err
    } finally {
      if (running.get(about) === mine) running.delete(about)
    }
    throw new CancelledError()
  }
  const goesOn = (signal: AbortSignal) => (): void => {
    if (signal.aborted) throw new CancelledError()
  }

  /** Sixteen hex of what is in the file. Read once while its size and time stay, which one press asks for many times. */
  const known = new Map<string, { stamp: string; key: string }>()
  async function contentsOf(path: string): Promise<string | null> {
    const stamp = await fileKey(path)
    if (stamp === null) return null
    const before = known.get(path)
    if (before?.stamp === stamp) return before.key
    const hash = createHash('sha1')
    try {
      for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
    } catch {
      return null
    }
    const key = hash.digest('hex').slice(0, 16)
    known.set(path, { stamp, key })
    return key
  }
  const matteOf = (key: string): string => join(mattes, `${key}.matte.png`)

  /* ------------------------------------------------------------- finding */

  /** The finder's own answer for the call: asked once, and only for a picture that needs it. */
  type Finder = 'here' | 'finder' | 'helper'
  async function askFinder(signal: AbortSignal, method: string = SIDECAR_METHODS.salientModel): Promise<Finder> {
    try {
      const status = await deps.sidecar().request<ModelStatus>(method, {}, { timeoutMs: 30_000, signal })
      return status.present ? 'here' : 'finder'
    } catch {
      return 'helper'
    }
  }

  async function findOne(path: string, finder: () => Promise<Finder>, options: { signal: AbortSignal; onWait: (waiting: boolean) => void }): Promise<FoundPicture> {
    const key = await contentsOf(path)
    const picture = key === null ? null : await uprightPicture(path).catch(() => null)
    if (key === null || !picture) return { path, gone: true }
    const { width, height } = picture
    const whole = (because: 'none' | 'finder' | 'helper' | 'failed'): FoundPicture => ({ path, cut: 'whole', facts: wholePicture(width, height), because })

    const own = await ownShape(picture)
    if (own) {
      const facts = factsOf(own.data, own.width, own.height, width, height, true)
      return { path, cut: 'clear', facts: isProp(path) ? { ...facts, heads: [] } : facts }
    }

    const matte = matteOf(key)
    if (!(await isThere(matte))) {
      const state = await finder()
      if (state !== 'here') return whole(state)
      if (!(await cutWith(path, picture, matte, options))) return whole('failed')
    }
    const soft = await sharp(matte).extractChannel(0).raw().toBuffer({ resolveWithObject: true }).catch(() => null)
    if (!soft) return whole('failed')
    const facts = factsOf(soft.data, soft.info.width, soft.info.height, width, height)
    return facts.found ? { path, cut: 'subject', facts } : whole('none')
  }

  /** The finder's matte of this picture, at `matte`. The helper answers one picture a call: a call has one size for all of its items. */
  async function cutWith(path: string, picture: Upright, matte: string, { signal, onWait }: { signal: AbortSignal; onWait: (waiting: boolean) => void }): Promise<boolean> {
    // A picture that says it lies on its side is stood up first: ffmpeg, which the helper reads with, would not.
    const stood = picture.turned ? `${matte}.upright.png` : null
    try {
      await mkdir(mattes, { recursive: true })
      if (stood) await picture.open().png().toFile(stood)
      const params: SalientParams = {
        items: [{ path: stood ?? path, ms: 0, matte }],
        ffmpeg: deps.ffmpeg,
        ffprobe: deps.ffprobe,
        width: picture.width,
        height: picture.height
      }
      const { results } = await deps.sidecar().request<SalientResult>(SIDECAR_METHODS.salient, params, {
        signal,
        onProgress: (progress) => onWait(progress === null)
      })
      return results.length === 1 && !('error' in results[0])
    } catch {
      if (!signal.aborted) console.warn('[forge] a picture could not be cut out')
      return false
    } finally {
      if (stood) await rm(stood, { force: true }).catch(() => undefined)
    }
  }

  /* -------------------------------------------------------------- films */

  /** Films wait their turn here: `run` begins when the one before it has ended, however that ended. One that is stopped waits no longer. */
  let filmsBefore: Promise<unknown> = Promise.resolve()
  let filmsAtWork = 0
  async function alone<T>(signal: AbortSignal, onWait: () => void, run: () => Promise<T>): Promise<T> {
    goesOn(signal)()
    if (filmsAtWork++ > 0) onWait()
    const turn = new Promise<void>((go, stop) => {
      signal.addEventListener('abort', () => stop(new CancelledError()), { once: true })
      void filmsBefore.then(() => go())
    })
    const done = turn.then(run).finally(() => filmsAtWork--)
    filmsBefore = Promise.allSettled([filmsBefore, done])
    return done
  }

  /** A folder of its own for what stands meanwhile, gone again however it ends. */
  async function inWork<T>(run: (path: (name: string) => string) => Promise<T>): Promise<T> {
    const folder = join(work, randomUUID())
    await mkdir(folder, { recursive: true })
    try {
      return await run((name) => join(folder, name))
    } finally {
      // The helper may hold its half-made file for one frame more.
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined)
    }
  }

  interface OpenFilm extends FilmToPrint {
    /** Of what is in it (`filmKeyOf`). */
    key: string
    /** The seconds its last picture begins and ends, when the file says it. */
    last: number | null
    ends: number | null
  }
  /** Null: it is not there. Rejects with `NotRead` for one that is, and cannot be read. A run that begins after the last picture shows that one: a sound goes on after its pictures in many a file. */
  async function openedFilm(path: string, film: FilmStretch, signal: AbortSignal): Promise<OpenFilm | null> {
    const key = await filmKeyOf(path, signal)
    const pictures = key === null ? null : await probePictures(path).catch(() => null)
    if (key === null || !pictures) {
      if (await isThere(path)) throw new NotRead()
      return null
    }
    const { last } = pictures
    return { path, key, ...pictures, film: { ...film, runs: film.runs.map((run) => (last !== null && run.at > last ? { at: last, frames: run.frames } : run)) } }
  }

  /** The person in each of the frames at `rgb`, as masks, which the file at `person` then holds. `each` hears them one by one. */
  async function masksOf({ film }: OpenFilm, rgb: string, person: string, signal: AbortSignal, each?: (mask: Uint8Array) => void): Promise<Uint8Array[]> {
    const params: PeopleParams = { frames: rgb, out: person, runs: film.runs.map((run) => run.frames) }
    await deps.sidecar().request<PeopleResult>(SIDECAR_METHODS.people, params, { signal })
    const masks: Uint8Array[] = []
    for (const mask of await planesOf(person)) {
      masks.push(onlySure(mask, SMALL))
      each?.(masks[masks.length - 1])
      // A few thousandths of a second each: the rest of the app has its turn between.
      if (masks.length % 5 === 0) await new Promise((done) => setImmediate(done))
      goesOn(signal)()
    }
    await writeFile(person, Buffer.concat(masks))
    return masks
  }

  async function findFilm({ path, film }: FilmAsk, finder: () => Promise<Finder>, signal: AbortSignal): Promise<FoundFilm> {
    try {
      const opened = await openedFilm(path, film, signal)
      if (!opened) return { gone: true }
      const { width, height } = opened
      return await inWork(async (at) => {
        const [rgb, light, person] = [at('rgb'), at('light'), at('person')]
        await smallFrames(opened, { rgb, light }, signal)
        const state = await finder()
        let because: WholeBecause = state === 'here' ? 'none' : state
        let masks: Uint8Array[] = []
        const seen: FrameFacts[] = []
        if (state === 'here') {
          try {
            masks = await masksOf(opened, rgb, person, signal, (mask) => seen.push(factsOfFrame(mask, SMALL, width, height)))
          } catch {
            if (signal.aborted) throw new CancelledError()
            // A file of the finder's that is damaged is taken away by the helper: then it is to be got again.
            const now = await askFinder(signal, SIDECAR_METHODS.peopleModel)
            because = now === 'here' ? 'failed' : now
            console.warn('[forge] nobody could be cut out of a video')
          }
        }
        const facts = masks.length > 0 ? factsOfFilm(seen, width, height) : wholePicture(width, height)
        const middle = countOf(opened) >> 1
        const still = await stillsOf(opened, middle, facts.found ? masks[middle] : null, at('still.png'), signal)
        const ends = opened.ends === null ? {} : { ends: opened.ends }
        return facts.found && still.cut !== undefined ? { cut: 'subject', facts, still: { whole: still.whole, cut: still.cut }, ...ends } : { cut: 'whole', facts, still: { whole: still.whole }, because, ...ends }
      })
    } catch (err) {
      if (signal.aborted) throw new CancelledError()
      console.warn('[forge] a video could not be read')
      return { unread: true, ...(isFull(err) ? { full: true } : {}) }
    }
  }

  /** Two small pictures of a frame for the rows: all of it, and the person alone. */
  async function stillsOf(opened: OpenFilm, frame: number, mask: Uint8Array | null, frameFile: string, signal: AbortSignal): Promise<{ whole: string; cut?: string }> {
    const name = createHash('sha1').update(JSON.stringify([opened.key, opened.film])).digest('hex').slice(0, 16)
    const [whole, cut] = [join(prints, `${name}.still.jpg`), join(prints, `${name}.cut.png`)]
    held.add(basename(whole)).add(basename(cut))
    if (!(await isThere(whole)) || (mask && !(await isThere(cut)))) {
      const scale = Math.min(1, STILL_LONGEST / Math.max(opened.width, opened.height))
      const size = { width: Math.max(1, Math.round(opened.width * scale)), height: Math.max(1, Math.round(opened.height * scale)) }
      // The middle may be after the film's end, where its last picture stays.
      await pictureOf(opened, Math.min(momentsOf(opened.film)[frame], opened.last ?? Infinity), size, frameFile, signal)
      const put = async (made: Sharp, path: string): Promise<void> => {
        const part = `${frameFile}.${basename(path)}`
        await made.toFile(part)
        await renameWithRetry(part, path)
      }
      if (mask) {
        // As the print cuts them (render/dotsFilm.ts): three times as sharp, about its middle.
        const alpha = await sharp(Buffer.from(mask), { raw: { width: SMALL, height: SMALL, channels: 1 } }).resize(size.width, size.height, { fit: 'fill' }).linear(3, -255).extractChannel(0).raw().toBuffer()
        await put(sharp(frameFile).joinChannel(alpha, { raw: { ...size, channels: 1 } }).png(), cut)
      }
      await put(sharp(frameFile).jpeg({ quality: 88 }), whole)
    }
    return { whole, ...(mask ? { cut } : {}) }
  }

  /** A stretch of a film as a print. `asItCan`: with no finder it is printed whole in its place, as a project's own is that nobody asked for. */
  async function printFilmOf({ picture, film, cut, box, look, shown, side, as }: PrintAsk & { film: FilmStretch }, asItCan: boolean, finder: () => Promise<Finder>, onWait: () => void, signal: AbortSignal): Promise<PrintedPicture> {
    const opened = await openedFilm(picture, film, signal)
    if (!opened) return { missing: 'picture' }
    const size = as ?? filmSize({ width: box.width * opened.width, height: box.height * opened.height }, shown)
    const { width, height } = size
    const cell = as?.cell ?? cellOf(look.dot, side, width, shown)
    const of = [opened.key, film, cut, box.x, box.y, box.width, box.height, look.kind, look.dot, look.ink, look.paper, look.ground ?? null, width, height, Math.round(cell * 100)]
    const name = createHash('sha1').update(JSON.stringify(of)).digest('hex').slice(0, 16)

    const ready = async (person: boolean): Promise<PrintedFile | null> => {
      const file = printName(name, cell, person || cut === 'whole' ? 'film' : 'uncut-film')
      const [colour, matte] = [join(prints, file), hasMatte({ person: person ? '' : null, look }) ? join(prints, printName(name, cell, 'matte')) : null]
      if (!(await isThere(colour)) || (matte && !(await isThere(matte)))) return null
      hold(file)
      return { path: colour, width, height, size: (await stat(colour)).size, frames: countOf(opened), ...(matte ? { matte } : {}) }
    }
    const there = await ready(cut === 'subject')
    if (there) return there
    let person = cut === 'subject'
    const state = person ? await finder() : 'here'
    if (state !== 'here') {
      if (!asItCan) return { missing: state }
      person = false
      const whole = await ready(false)
      if (whole) return whole
    }
    return alone(signal, onWait, () =>
      inWork(async (at) => {
        const [rgb, light, masks] = [at('rgb'), at('light'), at('person')]
        await smallFrames(opened, { rgb, light }, signal)
        if (person) {
          try {
            await masksOf(opened, rgb, masks, signal)
          } catch (err) {
            if (signal.aborted) throw new CancelledError()
            // It was there a moment ago.
            const now = await askFinder(signal, SIDECAR_METHODS.peopleModel)
            if (now === 'here') throw err
            if (!asItCan) return { missing: now }
            person = false
          }
        }
        const file = printName(name, cell, person || cut === 'whole' ? 'film' : 'uncut-film')
        await printFilm(opened, { light, person: person ? masks : null, box, look, width, height, cell }, { colour: join(prints, file), matte: join(prints, printName(name, cell, 'matte')), work: at('') }, signal)
        const made = await ready(person)
        if (!made) throw new Error('A print is not where it was put')
        return made
      })
    )
  }

  /* ------------------------------------------------------------ printing */

  /** The print with this name, made only when it is not there. */
  async function printed(name: string, make: () => Promise<Buffer>): Promise<{ path: string; size: number }> {
    held.add(name)
    const path = join(prints, name)
    if (!(await isThere(path))) {
      const bytes = await make()
      // A name of its own, for two presses may print the same picture at once.
      const part = `${path}.${randomUUID()}.part`
      await mkdir(prints, { recursive: true })
      await writeFile(part, bytes)
      await renameWithRetry(part, path)
    }
    return { path, size: (await stat(path)).size }
  }

  interface Wanted extends Pick<Cutout, 'cut' | 'box' | 'look'> {
    width: number
    height: number
    cell: number
  }

  /** `uncut`: the picture printed whole, in place of a cut-out whose matte is not here. */
  async function printOne(picture: string, key: string, wanted: Wanted, uncut: boolean, goOn: () => void): Promise<{ path: string; size: number }> {
    const { cut, box, look, width, height, cell } = wanted
    const { kind, dot, ink, paper, ground } = look
    const prop = isProp(picture)
    const of = [key, prop, cut, box.x, box.y, box.width, box.height, kind, dot, ink, paper, ground ?? null, width, height, Math.round(cell * 100)]
    const name = printName(createHash('sha1').update(JSON.stringify(of)).digest('hex').slice(0, 16), cell, uncut ? 'uncut' : 'cut')
    const matte = cut === 'subject' && !uncut ? matteOf(key) : null
    return printed(name, () => printDots({ picture, matte, prop, cut: uncut ? 'whole' : cut, box, look, width, height, cell }, goOn))
  }

  function hold(path: string): void {
    const name = basename(path)
    held.add(name)
    if (!name.endsWith('.mp4')) return
    held.add(matteBeside(name))
    const now = new Date()
    for (const file of [name, matteBeside(name)]) void utimes(join(prints, file), now, now).catch(() => undefined)
  }

  return {
    async find(payload) {
      const { id, for: about, pictures } = findRequest(payload)
      return only({ id, for: about }, async (signal) => {
        const goOn = goesOn(signal)
        let finder: Promise<Finder> | null = null
        const found: FoundPicture[] = []
        for (const [index, path] of pictures.entries()) {
          goOn()
          const tell = (waiting: boolean): void => {
            if (!signal.aborted) deps.onProgress({ id, stage: 'find', at: index + 1, of: pictures.length, ...(waiting ? { waiting } : {}) })
          }
          tell(false)
          found.push(await findOne(path, () => (finder ??= askFinder(signal)), { signal, onWait: tell }))
        }
        return found
      })
    },

    async films(payload) {
      const { id, for: about, films: asked } = filmsRequest(payload)
      return only({ id, for: about }, async (signal) => {
        const goOn = goesOn(signal)
        let finder: Promise<Finder> | null = null
        const found: FoundFilm[] = []
        for (const [index, ask] of asked.entries()) {
          goOn()
          const tell = (waiting: boolean): void => {
            if (!signal.aborted) deps.onProgress({ id, stage: 'find', at: index + 1, of: asked.length, film: true, ...(waiting ? { waiting } : {}) })
          }
          tell(false)
          found.push(await alone(signal, () => tell(true), () => findFilm(ask, () => (finder ??= askFinder(signal, SIDECAR_METHODS.peopleModel)), signal)))
        }
        return found
      })
    },

    async print(payload) {
      const { id, for: about, prints: asked, row } = printRequest(payload)
      return only({ id, for: about }, async (signal) => {
        const goOn = goesOn(signal)
        let people: Promise<Finder> | null = null
        const films = asked.filter((ask) => ask.film).length
        const at = { film: 0, still: 0 }
        const made: PrintedPicture[] = []
        for (const { picture, shown, side, film, as, ...how } of asked) {
          goOn()
          let quiet = madeWithNoPress(id)
          const tell = (waiting: boolean): void => {
            if (quiet) return
            const where = row ?? (film ? { at: at.film, of: films } : { at: at.still, of: asked.length - films })
            if (!signal.aborted) deps.onProgress({ id, stage: 'print', ...where, ...(film ? { film: true } : {}), ...(waiting ? { waiting } : {}) })
          }
          at[film ? 'film' : 'still']++
          tell(false)
          if (film) {
            const ask = { picture, shown, side, film, as, ...how }
            const finder = (): Promise<Finder> => (people ??= askFinder(signal, SIDECAR_METHODS.peopleModel))
            // One that nobody pressed for says something only when it takes a while.
            const slow = quiet ? setTimeout(() => {
              quiet = false
              tell(false)
            }, QUIET_MS) : undefined
            made.push(await printFilmOf(ask, madeWithNoPress(id), finder, () => tell(true), signal).catch(inWords).finally(() => clearTimeout(slow)))
            continue
          }
          const key = await contentsOf(picture)
          const file = key === null ? null : await uprightPicture(picture).catch(() => null)
          if (key === null || !file) {
            made.push({ missing: 'picture' })
            continue
          }
          if (how.cut === 'subject' && !(await isThere(matteOf(key)))) {
            made.push({ missing: 'cut' })
            continue
          }
          const size = printSize({ width: how.box.width * file.width, height: how.box.height * file.height }, shown)
          const wanted = { ...how, ...size, cell: cellOf(how.look.dot, side, size.width, shown) }
          made.push({ ...size, ...(await printOne(picture, key, wanted, false, goOn).catch(inWords)) })
        }
        return made
      })
    },

    cancel(payload) {
      const id = cutoutCancelRequest(payload)
      stopped = id
      // Its line leaves the window's foot at once. Whoever asks for a project's films one by one says with this that there are no more.
      if (madeWithNoPress(id)) deps.onProgress({ id, stage: 'print', at: 0, of: 0 })
      for (const run of running.values()) if (run.id === id) run.controller.abort()
    },

    stop() {
      for (const run of running.values()) run.controller.abort()
    },

    async again({ path, width, height, cutout }, picture, side) {
      // The size is a project file's word, and is printed without a press: never more than 3dit makes itself.
      const made = (n: number | null): n is number => Number.isInteger(n) && n! > 0 && n! <= PRINT_LONGEST
      if (cutout.film || !made(width) || !made(height)) return null
      const key = await contentsOf(picture)
      if (key === null) return null
      const { cut, box, look } = cutout
      const cell = cellIn(path) ?? cellOf(look.dot, side, width, side)
      const uncut = cut === 'subject' && !(await isThere(matteOf(key)))
      return printOne(picture, key, { cut, box, look, width, height, cell }, uncut, () => undefined).catch(() => null)
    },

    row(of) {
      const id = `${NO_PRESS}${randomUUID()}`
      const from = Date.now() + QUIET_MS
      let at = 0
      let told = false
      return {
        next() {
          at++
          if (stopped === id) return false
          if (Date.now() >= from) {
            told = true
            deps.onProgress({ id, stage: 'print', at, of })
          }
          return true
        },
        done() {
          if (told && stopped !== id) deps.onProgress({ id, stage: 'print', at: 0, of: 0 })
        }
      }
    },

    hold,
    isHeld: (path) => held.has(basename(path))
  }
}

type Upright = Awaited<ReturnType<typeof uprightPicture>>

/** The picture's own clear parts as a matte, small; null for a picture that has none to speak of. */
async function ownShape(picture: Upright): Promise<{ data: Buffer; width: number; height: number } | null> {
  if (!picture.hasAlpha) return null
  const { data, info } = await picture.open().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  let clear = 0
  for (const v of data) if (v < 128) clear++
  return clear >= CLEAR_LEAST * data.length ? { data, width: info.width, height: info.height } : null
}

/** A film that is there, and that ffprobe finds no pictures in: damaged, or held by another program. */
class NotRead extends Error {}

/** ffmpeg says it in words, a write of main's own in a code. */
const isFull = (err: unknown): boolean => (err as { code?: unknown }).code === 'ENOSPC' || /no space left on device/i.test(String((err as Error).message))

/** What went wrong with a print, with no file in its words. */
function inWords(err: unknown): never {
  if (err instanceof CancelledError) throw err
  const full = isFull(err)
  console.warn(`[forge] a picture could not be printed${full ? ': the disk is full' : ''}`)
  throw new Error(full ? PLAIN_DISK_FULL : err instanceof NotRead ? FILM_NOT_READ : PRINTING_FAILED)
}
