import { readdir, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { EXPORT_CARD_NAME, EXPORT_ID, isExportId } from '@shared/render/exportId'
import type { Job } from '@shared/types'

/**
 * Removing what an export's preparation wrote (Round 2, items 2 and 16).
 *
 * Before an export is queued the page draws its cards into the title cache
 * as `titles/e-<id>-<n>.png` or `.seq/`, and its caption pictures into
 * `caption-bake/<id>/` (shared/render/exportId.ts). Nothing removed them, and
 * they piled up a set per export. Three removals now, all here:
 *
 * - `removePreparation`: one export's, when its job ends in any way (done,
 *   failed or cancelled, ipc.ts), or when render:start refuses it.
 * - `removeOtherPreparations`: at render:start, those of every id that is
 *   neither this export's nor a queued or running one's: a preparation the
 *   person stopped, or one whose render:start failed. The page prepares one
 *   export at a time (ExportStrip.tsx), so none of those is being written.
 * - `sweepPreparations`: at launch, those older than a week (a quit during a
 *   preparation or an export), and the plain files beta.1 left at the top of
 *   `caption-bake/`.
 *
 * What may be removed: only a name read from one of those two folders
 * (readdir, never a path from the page or a project), whose shape is checked
 * against the export's own shapes right before the rm, and which sits in that
 * folder itself. An edit's own cards (`titles/<clip id>.png`) never match
 * `e-<12 hex>-<n>`; neither do beta.1's `<clip>-export` cards, which are left
 * alone: a clip id could end in `-export`.
 */

const CAPTION_BAKE = 'caption-bake'
const TITLES = 'titles'
/** What beta.1 wrote at the top of `caption-bake/`, one shared folder then. */
const BETA1_CAPTION_FILE = /^(\d{5,}\.png|captions\.txt)$/

/** `dir/name`, only when it sits in `dir` itself. */
function inside(dir: string, name: string): string | null {
  const path = join(dir, name)
  return dirname(resolve(path)) === resolve(dir) ? path : null
}

/** The export id a name in either folder belongs to, or null when the name is not one an export's preparation writes. */
function preparationOf(folder: typeof CAPTION_BAKE | typeof TITLES, name: string): string | null {
  if (folder === CAPTION_BAKE) return EXPORT_ID.test(name) ? name : null
  return EXPORT_CARD_NAME.exec(name)?.[1] ?? null
}

/**
 * Remove every preparation name in both folders for which `remove(id, path)`
 * says yes; returns the names removed. The shape is checked by
 * `preparationOf` and the folder by `inside` for each name, right before its rm.
 */
async function removeWhere(
  userData: string,
  remove: (id: string, path: string) => Promise<boolean> | boolean
): Promise<string[]> {
  const removed: string[] = []
  for (const folder of [CAPTION_BAKE, TITLES] as const) {
    const dir = join(userData, folder)
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const id = preparationOf(folder, name)
      const path = id ? inside(dir, name) : null
      if (!id || !path || !(await remove(id, path))) continue
      await rm(path, { recursive: true, force: true }).catch(() => undefined)
      removed.push(`${folder}/${name}`)
    }
  }
  return removed
}

/** One export's cards and caption pictures. An id not of the export's shape removes nothing. */
export async function removePreparation(userData: string, exportId: unknown): Promise<string[]> {
  if (!isExportId(exportId)) return []
  return removeWhere(userData, (id) => id === exportId)
}

/** Every preparation whose id is not in `keep`: this export's own and those of the exports queued or running. */
export async function removeOtherPreparations(userData: string, keep: ReadonlySet<string>): Promise<string[]> {
  return removeWhere(userData, (id) => !keep.has(id))
}

/**
 * At launch: preparations older than `maxAgeMs` (by their own time, so a
 * launch while another instance is preparing takes nothing from under it),
 * and beta.1's shared caption files, which no version writes any more.
 */
export async function sweepPreparations(userData: string, maxAgeMs: number, now = Date.now()): Promise<string[]> {
  const removed = await removeWhere(userData, async (_id, path) => {
    const info = await stat(path).catch(() => null)
    return info !== null && now - info.mtimeMs >= maxAgeMs
  })
  const bake = join(userData, CAPTION_BAKE)
  for (const name of await readdir(bake).catch(() => [] as string[])) {
    const path = BETA1_CAPTION_FILE.test(name) ? inside(bake, name) : null
    if (!path || !(await stat(path).catch(() => null))?.isFile()) continue
    await rm(path, { force: true }).catch(() => undefined)
    removed.push(`${CAPTION_BAKE}/${name}`)
  }
  return removed
}

/**
 * The export ids whose jobs ended, in any way (done, failed or cancelled; a
 * queued export cancelled with its X too), taken out of `byJob` (job id to
 * export id), so each is removed once. ipc.ts's queue listener removes them.
 */
export function takeEnded(jobs: readonly Pick<Job, 'id' | 'status'>[], byJob: Map<string, string>): string[] {
  const ended: string[] = []
  for (const job of jobs) {
    if (job.status !== 'done' && job.status !== 'failed' && job.status !== 'cancelled') continue
    const exportId = byJob.get(job.id)
    if (exportId === undefined) continue
    byJob.delete(job.id)
    ended.push(exportId)
  }
  return ended
}

/** What render:start keeps: its own export's id and those of the exports queued or running. */
export function heldPreparations(own: string, jobs: readonly Pick<Job, 'id' | 'status'>[], byJob: ReadonlyMap<string, string>): Set<string> {
  const held = new Set([own])
  for (const job of jobs) {
    const exportId = byJob.get(job.id)
    if (exportId !== undefined && (job.status === 'queued' || job.status === 'running')) held.add(exportId)
  }
  return held
}
