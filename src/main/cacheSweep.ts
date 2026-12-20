import { randomUUID } from 'node:crypto'
import { lstat, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/**
 * The caches that grew forever, swept at launch (fine-tuning Round 8, item 9).
 *
 * Written the way the export's own sweep is (render/exportPrep.ts): a name is
 * read from one of three named folders under userData (readdir, never a path
 * from the page or a project), its whole shape is checked right before it is
 * removed, it must sit in that folder itself, and every operation is caught.
 * lstat, never stat: a link is neither followed nor removed as a folder, and
 * one of the three folders that is itself a link is not read at all. It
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
 * Every other folder (titles, raster, stems, voice, voiceover, downloads,
 * url, the converted copies, helper-cache, models, python, assets, tools,
 * autosave) is never read here: a project or the person's own work points
 * into each, or it is a download with its own Remove.
 */

/** Thirty days: how long a cache file may go unused before the launch sweep takes it. */
export const IDLE_CACHE_MS = 30 * 24 * 60 * 60 * 1000

const STEADY = 'steady'
const MOMENTS = 'moments'
const CONVERTED = 'converted'

/** A motion file's whole name (render/steady.ts `steadyFileName`). */
export const STEADY_FILE = /^[0-9a-f]{24}\.trf$/
/** A pulled moment's whole folder name (render/momentFrames.ts): never one holding `.pulling-`. */
export const MOMENTS_FOLDER = /^[0-9a-f]{24}$/
/** A copy's write cut short: `<copy>.jpg|png.<pid>-<random>.part` (imports.ts). A copy itself ends in .jpg or .png, never .part. */
export const CONVERTED_PARTIAL = /\.(?:jpg|png)\.\d+-[0-9a-z]{1,6}\.part$/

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

/** One sweep per folder, started together: the export waits for the steady one only, a moment's pull for the moments one only. */
export interface IdleCacheSweeps {
  steady: Promise<string[]>
  moments: Promise<string[]>
  converted: Promise<string[]>
}

/** Start the three sweeps; none of their promises rejects. */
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
    converted: never(() => sweepConverted(userData, maxAgeMs, now))
  }
}
