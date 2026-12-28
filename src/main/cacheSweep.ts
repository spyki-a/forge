import { randomUUID } from 'node:crypto'
import { lstat, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/**
 * The caches that grew forever, swept at launch (fine-tuning Round 8, item 9).
 *
 * Written the way the export's own sweep is (render/exportPrep.ts): a name is
 * read from one of the folders named below under userData (readdir, never a path
 * from the page or a project), its whole shape is checked right before it is
 * removed, it must sit in that folder itself, and every operation is caught.
 * lstat, never stat: a link is neither followed nor removed as a folder, and
 * one of those folders that is itself a link is not read at all. It
 * logs nothing and never throws. Only these, each untouched for 30 days:
 *
 * - `steady/<24 hex>.trf`: a steadied clip's motion analysis
 *   (render/steady.ts). A project holds only `steady: true`; a missing file
 *   is analysed again at the next export, and a used one has its times
 *   touched, so 30 days means 30 days unused.
 * - `moments/<24 hex>/`: a moment's pulled footage frames
 *   (render/momentFrames.ts). No project field points at them; a missing
 *   folder is pulled again, and a hit touches the folder. Renamed first to a
 *   `.pulling-` name (which the pull ignores and clears), then removed: a
 *   folder that will not rename is skipped whole, never left half under its key.
 * - `converted/`: only the stray `.part` a quit left mid-write (imports.ts
 *   `readableStill`). A converted copy is pointed at by a project and is not
 *   always made again, so no copy is ever touched; neither is the sips
 *   leftover (`.sips.png`), whose name a copy of an oddly named file can share.
 *
 * And, untouched for a day (`sweepPartials`), what the AI helper was writing
 * when it was killed: in `stems/` a split's half-made halves, in
 * `models/files/` a model half fetched. The helper removes them itself however
 * else a job ends. A finished half is pointed at by a project, and a finished
 * model is a download with its own Remove: neither is ever touched.
 *
 * And two of `prints/` (`sweepFilms`): what stood there for a moment while a
 * film was printed (`prints/work/`), at every launch, whatever its age; and the
 * films themselves with their rows' small pictures, untouched for 30 days. One
 * is ten times a printed picture, and opening a project touches its own.
 *
 * Settings' Clear (appFiles.ts) runs the first two at a shorter age, and
 * `sweepLeftPulls` and `sweepPrints` with them. The printed pictures are
 * Clear's alone: a project does point at one, and a launch must not take what
 * an open would then have to make again.
 *
 * Every other folder (titles, raster, voice, voiceover, downloads, url, the
 * converted copies, helper-cache, the rest of models, python, assets, tools,
 * autosave) is never read here: a project or the person's own work points
 * into each, or it is a download with its own Remove.
 */

/** Thirty days: how long a cache file may go unused before the launch sweep takes it. */
export const IDLE_CACHE_MS = 30 * 24 * 60 * 60 * 1000

const STEADY = 'steady'
const MOMENTS = 'moments'
const CONVERTED = 'converted'
const PRINTS = 'prints'
const WORK = 'work'

/** A motion file's whole name (render/steady.ts `steadyFileName`). */
export const STEADY_FILE = /^[0-9a-f]{24}\.trf$/
/** A pulled moment's whole folder name (render/momentFrames.ts): never one holding `.pulling-`. */
export const MOMENTS_FOLDER = /^[0-9a-f]{24}$/
/** What a pull that died, or a sweep Windows would not let finish, leaves beside them. */
export const LEFT_PULL = /^[0-9a-f]{24}\.pulling-(?:sweep-)?[0-9a-f-]{36}$/
/** A moving print, its outline (cutoutCalls.ts `printName`), or a row's small picture of a video (cutouts.ts `stillsOf`). */
export const FILM_FILE = /^[0-9a-f]{16}(?:-\d{2,6}(?:\.uncut|\.matte)?\.mp4|\.still\.jpg|\.cut\.png)$/
/** Any of what is printed: those, and a printed picture, or one whose write was cut short. */
export const PRINT_FILE = new RegExp(`${FILM_FILE.source}|${/^[0-9a-f]{16}-\d{2,6}(?:\.uncut)?\.png(?:\.[0-9a-f-]{36}\.part)?$/.source}`)
/** A copy's write cut short: `<copy>.jpg|png.<pid>-<random>.part` (imports.ts). A copy itself ends in .jpg or .png, never .part. */
export const CONVERTED_PARTIAL = /\.(?:jpg|png)\.\d+-[0-9a-z]{1,6}\.part$/

/**
 * A day: a file being written is touched at least once a minute, and these are
 * the largest leftovers there are, 1.3 GB for an hour of sound.
 */
export const PARTIAL_LEFT_MS = 24 * 60 * 60 * 1000

/** A half being written (capabilities/separate.py `split`): `<16 hex>.vocals.wav.<pid>-<request>.part`. A half itself ends in .wav. */
export const HALF_PARTIAL = /^[0-9a-f]{16}\.(?:vocals|music)\.wav\.\d+-\d+\.part$/
/** A model being fetched (media.py `fetch_url`): `<16 hex>-<its name>.<pid>-<n>.part`, or `.<pid>.part` as 0.1.0-beta.1's helper wrote it. */
export const MODEL_PARTIAL = /^[0-9a-f]{16}-.+\.\d+(?:-\d+)?\.part$/

/** `dir/name`, only when it sits in `dir` itself. */
function inside(dir: string, name: string): string | null {
  const path = join(dir, name)
  return dirname(resolve(path)) === resolve(dir) ? path : null
}

type Kind = 'file' | 'folder'

/** The names in `folder` of `kind` whose whole name is `shape` and which were not modified for `maxAgeMs`, each with its path. */
async function idle(dir: string, shape: RegExp, kind: Kind, maxAgeMs: number, now: number): Promise<{ name: string; path: string }[]> {
  const found: { name: string; path: string }[] = []
  // The folder itself must be a real folder: one that is a link is not read at all, so nothing it points at is touched.
  const real = await lstat(dir).catch(() => null)
  if (!real || !real.isDirectory()) return found
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    if (typeof name !== 'string' || !shape.test(name)) continue
    const path = inside(dir, name)
    if (!path) continue
    const info = await lstat(path).catch(() => null)
    if (!info) continue
    if (kind === 'file' ? !info.isFile() : !info.isDirectory()) continue
    if (!(now - info.mtimeMs >= maxAgeMs)) continue
    found.push({ name, path })
  }
  return found
}

/** Old motion files in `steady/`; returns the names removed. */
export async function sweepSteady(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  try {
    const removed: string[] = []
    for (const { name, path } of await idle(join(userData, STEADY), STEADY_FILE, 'file', maxAgeMs, now)) {
      if (await rm(path, { force: true }).then(() => true, () => false)) removed.push(`${STEADY}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/** Old pulled moments in `moments/`, each renamed out of its key before it goes; returns the names removed. */
export async function sweepMoments(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  try {
    const dir = join(userData, MOMENTS)
    const removed: string[] = []
    for (const { name, path } of await idle(dir, MOMENTS_FOLDER, 'folder', maxAgeMs, now)) {
      const aside = inside(dir, `${name}.pulling-sweep-${randomUUID()}`)
      if (!aside) continue
      // A folder that will not move (Windows holding a file in it) is left whole under its key, for the next launch.
      if (!(await rename(path, aside).then(() => true, () => false))) continue
      // What will not go stays under a `.pulling-` name, which the pull never reads and clears after an hour.
      await rm(aside, { recursive: true, force: true }).catch(() => undefined)
      removed.push(`${MOMENTS}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/**
 * Old leftovers of pulls in `moments/`; returns the names removed. The pull
 * clears them itself (momentFrames.ts), but only at the first one of a run:
 * till then they are counted in Settings, and Clear would say they are in use.
 * Never while a pull runs.
 */
export async function sweepLeftPulls(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  try {
    const removed: string[] = []
    for (const { name, path } of await idle(join(userData, MOMENTS), LEFT_PULL, 'folder', maxAgeMs, now)) {
      if (await rm(path, { recursive: true, force: true }).then(() => true, () => false)) removed.push(`${MOMENTS}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/** Old printed pictures in `prints/`, but for those `inUse`: of a project that is open, or was in this run. Returns the names removed. */
export async function sweepPrints(userData: string, maxAgeMs: number, now: number, inUse: (path: string) => boolean): Promise<string[]> {
  try {
    const removed: string[] = []
    for (const { name, path } of await idle(join(userData, PRINTS), PRINT_FILE, 'file', maxAgeMs, now)) {
      if (!inUse(path) && (await rm(path, { force: true }).then(() => true, () => false))) removed.push(`${PRINTS}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/** At launch, before a project opens: `prints/work/` emptied, and old films in `prints/`. Returns the names removed. */
export async function sweepFilms(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  try {
    const dir = join(userData, PRINTS)
    const removed: string[] = []
    const work = join(dir, WORK)
    const real = async (path: string): Promise<boolean> => (await lstat(path).catch(() => null))?.isDirectory() ?? false
    if ((await real(dir)) && (await real(work))) {
      for (const name of await readdir(work).catch(() => [] as string[])) {
        const path = inside(work, name)
        if (path && (await rm(path, { recursive: true, force: true }).then(() => true, () => false))) removed.push(`${PRINTS}/${WORK}/${name}`)
      }
    }
    for (const { name, path } of await idle(dir, FILM_FILE, 'file', maxAgeMs, now)) {
      if (await rm(path, { force: true }).then(() => true, () => false)) removed.push(`${PRINTS}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/** What `sweepSteady`, `sweepMoments`, `sweepLeftPulls` and `sweepPrints` would take at this age, by the same rule, each one's path. Removes nothing. */
export async function idleWorking(userData: string, maxAgeMs: number, now: number, inUse: (path: string) => boolean): Promise<string[]> {
  const moments = join(userData, MOMENTS)
  return [
    ...(await idle(join(userData, STEADY), STEADY_FILE, 'file', maxAgeMs, now)),
    ...(await idle(moments, MOMENTS_FOLDER, 'folder', maxAgeMs, now)),
    ...(await idle(moments, LEFT_PULL, 'folder', maxAgeMs, now)),
    ...(await idle(join(userData, PRINTS), PRINT_FILE, 'file', maxAgeMs, now)).filter(({ path }) => !inUse(path))
  ].map(({ path }) => path)
}

/** Old stray `.part` files in `converted/`, never a converted copy; returns the names removed. */
export async function sweepConverted(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  try {
    const removed: string[] = []
    for (const { name, path } of await idle(join(userData, CONVERTED), CONVERTED_PARTIAL, 'file', maxAgeMs, now)) {
      if (await rm(path, { force: true }).then(() => true, () => false)) removed.push(`${CONVERTED}/${name}`)
    }
    return removed
  } catch {
    return []
  }
}

/** Old half-written files of the AI helper's, never a finished one; returns the names removed. Nothing waits for it, and it never throws. */
export async function sweepPartials(userData: string, maxAgeMs = PARTIAL_LEFT_MS, now = Date.now()): Promise<string[]> {
  try {
    const removed: string[] = []
    for (const [folder, shape] of [['stems', HALF_PARTIAL], ['models/files', MODEL_PARTIAL]] as const) {
      for (const { name, path } of await idle(join(userData, folder), shape, 'file', maxAgeMs, now)) {
        if (await rm(path, { force: true }).then(() => true, () => false)) removed.push(`${folder}/${name}`)
      }
    }
    return removed
  } catch {
    return []
  }
}

/** One sweep per folder, started together: the export waits for the steady one only, a moment's pull for the moments one only, and the opening of a project for the films' only. */
export interface IdleCacheSweeps {
  steady: Promise<string[]>
  moments: Promise<string[]>
  converted: Promise<string[]>
  films: Promise<string[]>
}

/** Start the four sweeps; none of their promises rejects. */
export function sweepIdleCaches(userData: string, maxAgeMs: number, now = Date.now()): IdleCacheSweeps {
  const never = (work: () => Promise<string[]>): Promise<string[]> => {
    try {
      return work().catch(() => [])
    } catch {
      return Promise.resolve([])
    }
  }
  return {
    steady: never(() => sweepSteady(userData, maxAgeMs, now)),
    moments: never(() => sweepMoments(userData, maxAgeMs, now)),
    converted: never(() => sweepConverted(userData, maxAgeMs, now)),
    films: never(() => sweepFilms(userData, maxAgeMs, now))
  }
}
