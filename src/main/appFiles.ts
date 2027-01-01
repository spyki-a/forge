import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_FILES, KEPT_ROWS, type AppFilesSizes, type ClearAnswer, type KeptRow, type KeptSize } from '@shared/appFiles'
import { idleWorking, sweepLeftPulls, sweepMoments, sweepPrints, sweepSteady } from './cacheSweep'

/**
 * The files 3dit made, main's half (shared/appFiles.ts): the sizes, and Clear.
 *
 * CLEAR DELETES NOTHING BY ITSELF. It is the launch's own sweeps of `steady`
 * and `moments` (cacheSweep.ts) at ten minutes in place of thirty days, so what
 * those refuse it refuses: a name the app does not make, a link, a folder that
 * is one, every other folder. Of the printed pictures (`prints`) it leaves
 * those of a project that is open, or was in this run: they are on screen, and
 * an Undo brings one back.
 *
 * It must not take a motion file an export has named or frames a preview is
 * about to read, so it and they take turns. Nothing goes while an export is
 * starting (`render:start`, which is not in the queue until it ends), waiting
 * or running, or while frames are being pulled; and one that starts during a
 * Clear waits for it (`exporting` and `pulling`, round their handlers in
 * ipc.ts). An export the page is still preparing is known to the page alone,
 * which keeps Clear greyed: the frames it reads then are protected here by the
 * ten minutes, because each use of a folder sets its time.
 */
export const IN_USE_MS = 10 * 60 * 1000

/**
 * How many files are looked at together. Node has four threads for the disk:
 * more in line than this and whatever else main reads waits behind them.
 */
const AT_ONCE = 8

/** What is under `path`, in bytes, as `duBytes` counts an installed pack. A link is not followed and counts nothing, and what cannot be read counts nothing. */
export async function sizeUnder(path: string): Promise<number> {
  const top = await lstat(path).catch(() => null)
  if (top === null) return 0
  if (top.isFile()) return top.size
  if (!top.isDirectory()) return 0
  let bytes = 0
  const folders = [path]
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    const here = folder
    const entries = await readdir(here, { withFileTypes: true }).catch(() => [])
    folders.push(...entries.filter((e) => e.isDirectory()).map((e) => join(here, e.name)))
    const files = entries.filter((e) => e.isFile())
    for (let i = 0; i < files.length; i += AT_ONCE) {
      const sizes = await Promise.all(files.slice(i, i + AT_ONCE).map((e) => lstat(join(here, e.name)).then((s) => s.size, () => 0)))
      bytes += sizes.reduce((sum, size) => sum + size, 0)
    }
  }
  return bytes
}

/** One after the other, never all at once (`AT_ONCE`). */
async function sizeOfAll(paths: readonly string[]): Promise<number> {
  let bytes = 0
  for (const path of paths) bytes += await sizeUnder(path)
  return bytes
}

type Handler<A extends unknown[], R> = (...args: A) => Promise<R>

export interface AppFiles {
  measure: () => Promise<AppFilesSizes>
  clear: () => Promise<ClearAnswer>
  /** `render:start`'s handler, held apart from a Clear. */
  exporting: <A extends unknown[], R>(run: Handler<A, R>) => Handler<A, R>
  /** The handler of `moments:frames`, or of anything that prints pictures, held apart from a Clear. */
  pulling: <A extends unknown[], R>(run: Handler<A, R>) => Handler<A, R>
}

export function createAppFiles(deps: {
  /** Electron's userData, never a path from the page. */
  userData: string
  /** An export is waiting or running. */
  exportBusy: () => boolean
  /** A printed picture the app has made or opened in this run (cutouts.ts `isHeld`). */
  printInUse: (path: string) => boolean
  now?: () => number
}): AppFiles {
  const { userData } = deps
  const now = deps.now ?? Date.now
  /** The working files the app makes, whatever their age: a file of another name in those folders is not counted, as it is not taken. */
  const working = (): Promise<string[]> => idleWorking(userData, -Infinity, now(), () => false)

  const under = { export: 0, preview: 0 }
  let removing: Promise<number> | null = null

  const apart =
    (kind: 'export' | 'preview') =>
    <A extends unknown[], R>(run: Handler<A, R>): Handler<A, R> =>
    async (...args) => {
      under[kind]++
      try {
        await removing?.catch(() => undefined)
        return await run(...args)
      } finally {
        under[kind]--
      }
    }

  const remove = async (): Promise<number> => {
    const before = await sizeOfAll(await working())
    await sweepSteady(userData, IN_USE_MS, now())
    await sweepMoments(userData, IN_USE_MS, now())
    await sweepLeftPulls(userData, IN_USE_MS, now())
    await sweepPrints(userData, IN_USE_MS, now(), deps.printInUse)
    return Math.max(0, before - (await sizeOfAll(await working())))
  }

  const measure = async (): Promise<AppFilesSizes> => {
    await removing?.catch(() => undefined)
    const made = { bytes: await sizeOfAll(await working()), free: await sizeOfAll(await idleWorking(userData, IN_USE_MS, now(), deps.printInUse)) }
    const kept = {} as Record<KeptRow, KeptSize>
    for (const row of KEPT_ROWS) {
      const places = Object.keys(APP_FILES).filter((name) => APP_FILES[name] === row).map((name) => join(userData, name))
      const bytes = await sizeOfAll(places)
      kept[row] = { bytes, folder: bytes > 0 && places.length === 1 ? places[0] : null }
    }
    return { working: made, kept }
  }

  const clear = async (): Promise<ClearAnswer> => {
    while (removing) await removing.catch(() => undefined)
    // No await from here until `removing` is set: an export or a pull that starts after this waits for it.
    if (under.export > 0 || deps.exportBusy()) return { kind: 'busy', with: 'export' }
    if (under.preview > 0) return { kind: 'busy', with: 'preview' }
    removing = remove()
    const freed = await removing.finally(() => {
      removing = null
    })
    return { kind: 'cleared', freed, sizes: await measure() }
  }

  return { measure, clear, exporting: apart('export'), pulling: apart('preview') }
}
