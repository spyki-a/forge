import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import { APP_PROPS_FOLDER } from '@shared/assets/catalog'
import type { Cutout } from '@shared/cutout'
import {
  NO_PRESS,
  PRINTING_FAILED,
  cellIn,
  cutoutCancelRequest,
  findRequest,
  printName,
  printRequest,
  type CutoutProgress,
  type FoundPicture,
  type PrintedPicture
} from '@shared/cutoutCalls'
import { factsOf, wholePicture } from '@shared/cutoutFacts'
import { PLAIN_DISK_FULL } from '@shared/errorText'
import { PRINT_LONGEST, cellOf, printSize } from '@shared/render/dots'
import { SIDECAR_METHODS, type ModelStatus, type SalientParams, type SalientResult } from '@shared/sidecar/protocol'
import type { MediaAsset } from '@shared/timeline'
import { fileKey } from './assets'
import { CancelledError } from './ffmpeg/run'
import { renameWithRetry } from './net/fetchFile'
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
   * shorter side of the project's canvas.
   */
  again(print: Pick<MediaAsset, 'path' | 'width' | 'height'> & { cutout: Cutout }, picture: string, side: number): Promise<{ path: string; size: number } | null>
  /**
   * Many of them in a row, with no press of the window's (cutoutCalls.ts
   * NO_PRESS). `next` comes before each: once they have gone on for a second
   * the window is told which one it is, and after its Stop the answer is no.
   */
  row(of: number): { next(): boolean; done(): void }
  /** This print is of a project that is open, or was in this run: Clear leaves it. */
  hold(path: string): void
  isHeld(path: string): boolean
}

export const MATTES_FOLDER = 'cutouts'
export const PRINTS_FOLDER = 'prints'

/** A project with a few prints to make opens within this, and says nothing of them. */
const QUIET_MS = 1000

const isThere = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

/** One of the app's own props is a thing, whatever its outline looks like. */
const isProp = (path: string): boolean => basename(dirname(path)) === APP_PROPS_FOLDER

/** The share of its pixels a picture has to leave clear for them to be a cut-out of its own, and not a stray soft corner. */
const CLEAR_LEAST = 0.01

export function createCutouts(deps: CutoutsDeps): Cutouts {
  const mattes = join(deps.userData, MATTES_FOLDER)
  const prints = join(deps.userData, PRINTS_FOLDER)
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
  async function askFinder(signal: AbortSignal): Promise<Finder> {
    try {
      const status = await deps.sidecar().request<ModelStatus>(SIDECAR_METHODS.salientModel, {}, { timeoutMs: 30_000, signal })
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
    const name = printName(createHash('sha1').update(JSON.stringify(of)).digest('hex').slice(0, 16), cell, uncut)
    const matte = cut === 'subject' && !uncut ? matteOf(key) : null
    return printed(name, () => printDots({ picture, matte, prop, cut: uncut ? 'whole' : cut, box, look, width, height, cell }, goOn))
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

    async print(payload) {
      const { id, for: about, prints: asked } = printRequest(payload)
      return only({ id, for: about }, async (signal) => {
        const goOn = goesOn(signal)
        const made: PrintedPicture[] = []
        for (const [index, { picture, shown, side, ...how }] of asked.entries()) {
          goOn()
          deps.onProgress({ id, stage: 'print', at: index + 1, of: asked.length })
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
      for (const run of running.values()) if (run.id === id) run.controller.abort()
    },

    stop() {
      for (const run of running.values()) run.controller.abort()
    },

    async again({ path, width, height, cutout }, picture, side) {
      // The size is a project file's word, and is printed without a press: never more than 3dit makes itself.
      const made = (n: number | null): n is number => Number.isInteger(n) && n! > 0 && n! <= PRINT_LONGEST
      if (!made(width) || !made(height)) return null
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
          if (told) deps.onProgress({ id, stage: 'print', at: 0, of: 0 })
        }
      }
    },

    hold: (path) => void held.add(basename(path)),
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

/** What went wrong with a print, with no file in its words. */
function inWords(err: unknown): never {
  if (err instanceof CancelledError) throw err
  const full = (err as { code?: unknown }).code === 'ENOSPC'
  console.warn(`[forge] a picture could not be printed${full ? ': the disk is full' : ''}`)
  throw new Error(full ? PLAIN_DISK_FULL : PRINTING_FAILED)
}
