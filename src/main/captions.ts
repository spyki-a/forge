import { mkdir, writeFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import type { Project } from '@shared/timeline'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { smartPlacement } from '@shared/captions/smart'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { libassFontsDir } from './libassFonts'
import { isExportId } from '@shared/render/exportId'
import { SOMETHING_WENT_WRONG } from '@shared/errorText'

export interface PreparedCaptions {
  subtitlesPath: string
  fontsDir: string | undefined
  /**
   * Remove the temp file once the render is done or cancelled. A failed render
   * keeps it with its graph's script, for the command it logged, until the
   * launch sweep (render/renderJob.ts, `releasesTemporaries`).
   */
  cleanup: () => Promise<void>
}

/**
 * Write the timeline's captions to a temporary .ass file for the render.
 * Returns null when there is nothing to burn, which leaves the render plan
 * without a subtitles filter at all.
 */
/**
 * Where one export's caption pictures and its concat list live:
 * `caption-bake/<export id>/`, and nowhere else.
 *
 * A folder per export (Round 2, item 2): one shared folder was emptied by the
 * next export's bake while the last one's ffmpeg was still reading it. It is
 * emptied before its own bake, so a bake run again cannot leave pictures
 * behind for ffmpeg to find, and removed when its export ends
 * (render/exportPrep.ts). The id comes from the page, so it is checked here,
 * where it becomes a folder's name (SECURITY.md §13 rule 3).
 */
export function captionBakeDir(exportId: unknown): string {
  if (!isExportId(exportId)) throw new Error(SOMETHING_WENT_WRONG)
  const root = join(app.getPath('userData'), 'caption-bake')
  const dir = join(root, exportId)
  if (dirname(resolve(dir)) !== resolve(root)) throw new Error(SOMETHING_WENT_WRONG)
  return dir
}

/** The concat list's path for one export: the only list render:start accepts for it. */
export function captionListPath(exportId: unknown): string {
  return join(captionBakeDir(exportId), 'captions.txt')
}

/** One distinct caption picture. Returns the path the concat list will name. */
export async function writeCaptionFrame(exportId: string, index: number, bytes: Buffer): Promise<string> {
  const dir = captionBakeDir(exportId)
  await mkdir(dir, { recursive: true })
  const target = join(dir, `${String(index).padStart(5, '0')}.png`)
  await writeFile(target, bytes)
  return target
}

/**
 * The concat list ffmpeg reads.
 *
 * Written last, after every picture it names exists, so a cancelled bake leaves
 * no list pointing at files that were never finished.
 */
export async function writeCaptionList(exportId: string, text: string): Promise<string> {
  const target = captionListPath(exportId)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, text, 'utf8')
  return target
}

export async function clearCaptionFrames(exportId: string): Promise<void> {
  await rm(captionBakeDir(exportId), { recursive: true, force: true }).catch(() => undefined)
}

/**
 * main's half of the caption route: an overlay means the renderer baked the
 * track (`captionRoute` sent it to the canvas), so libass burns nothing, or
 * every caption would be drawn twice, on top of itself; no overlay means
 * libass. That second half is also the failed or empty bake's fallback: the
 * export strip sends no overlay then, having said so (`captionBakeOrFallback`,
 * graphics/fromTimeline.ts), and the track is burned in plain. So this does not
 * ask the route itself: returning null for a canvas-routed track would turn a
 * failed bake into an export with no captions (docs/CLIPS.md §6.20).
 */
export async function captionsForExport(
  project: Project,
  canvas: { width: number; height: number },
  overlay: { listPath: string; y: number; height: number } | undefined
): Promise<PreparedCaptions | null> {
  return overlay ? null : prepareCaptions(project, canvas)
}

export async function prepareCaptions(
  project: Project,
  canvas: { width: number; height: number }
): Promise<PreparedCaptions | null> {
  if (!project.captions?.enabled) return null

  const style = resolveStyle(
    project.captions.styleId,
    project.captions.overrides as StyleOverrides | undefined
  )
  // Smart placement's lookup, the same one the canvas bake and the preview ask (docs/CLIPS.md §5.4).
  const ass = buildTimelineCaptions(project, style, canvas, smartPlacement(project, style, canvas))
  if (!ass) return null

  const dir = join(app.getPath('userData'), 'tmp')
  await mkdir(dir, { recursive: true })
  const subtitlesPath = join(dir, `captions-${randomUUID()}.ass`)
  await writeFile(subtitlesPath, ass, 'utf8')

  return {
    subtitlesPath,
    fontsDir: await libassFontsDir(),
    cleanup: () => rm(subtitlesPath, { force: true }).catch(() => undefined)
  }
}
