import { mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import type { Project } from '@shared/timeline'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { underTheChin } from '@shared/captions/chin'
import { smartPlacement } from '@shared/captions/smart'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import type { CaptionStyle } from '@shared/captions/style'
import { captionLookStyles } from '@shared/captions/looks'
import { libassMissesFamily } from '@shared/captions/libassFaces'
import { advanceReader, fontWeightClass, libassSizeFactor } from '@shared/captions/fontMetrics'
import { fontFamilyFromFilename } from '@shared/assets/catalog'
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

  // Of a talk so low that no caption lies on the face, as the window and the canvas bake have it.
  const style = underTheChin(project, resolveStyle(project.captions.styleId, project.captions.overrides as StyleOverrides | undefined))
  const fontsDir = await libassFontsDir()
  // Each face's libass size and advance widths, read from the file libass will draw it from (Round 5, item 3 and the wrap).
  const { fontScale, fontMeasure } = await libassFontFaces(fontsDir, captionLookStyles(project.captions, style))
  // Smart placement's lookup, the same one the canvas bake and the preview ask (docs/CLIPS.md §5.4).
  const ass = buildTimelineCaptions(project, style, canvas, smartPlacement(project, style, canvas), fontScale, fontMeasure)
  if (!ass) return null

  const dir = join(app.getPath('userData'), 'tmp')
  await mkdir(dir, { recursive: true })
  const subtitlesPath = join(dir, `captions-${randomUUID()}.ass`)
  await writeFile(subtitlesPath, ass, 'utf8')

  return {
    subtitlesPath,
    fontsDir,
    cleanup: () => rm(subtitlesPath, { force: true }).catch(() => undefined)
  }
}

/** The font files libass reads: an sfnt or a collection (FreeType's WOFF is not counted on). */
const LIBASS_FILE = /\.(ttf|otf|ttc)$/i

/**
 * Each caption face's libass size factor (fine-tuning Round 5, item 3): the
 * Fontsize libass is given is multiplied by it so the burned-in words are as
 * tall as the preview's (captions/fontMetrics.ts `libassSizeFactor`, read
 * from the file's own OS/2 and head tables).
 *
 * The file is the one libass will use: at the TOP of the fonts folder it is
 * handed (`libassFontsDir`; libass does not walk it, EFFECTS.md §66), named
 * for the family the way the catalogue names it (`fontFamilyFromFilename`,
 * case ignored). A family with several files takes the one whose OS/2
 * weight is nearest the style's (700 bold, else 400; measured: libass draws
 * "Arial" from Arial Bold.ttf, not Arial Black.ttf, either way), ties by name.
 * A family libass does not find by that name (`libassMissesFamily`), one with
 * no file there, a file that cannot be read, or no folder: 1, today's size,
 * because libass draws a face this never read.
 *
 * main's own folder through node's fs (no path from the page), nothing
 * logged, nothing cached (an installed pack changes the folder).
 */
export async function libassFontScale(
  fontsDir: string | undefined,
  looks: readonly CaptionStyle[]
): Promise<(family: string, bold: boolean) => number> {
  return (await libassFontFaces(fontsDir, looks)).fontScale
}

/** A face's advance-width measurer (captions/fontMetrics.ts `advanceReader`): a string's advance in ems, or null. */
type FontMeasure = (text: string) => number | null

/**
 * `libassFontScale`'s factor and, from the SAME file, the face's advance
 * widths (Round 5, the wrap: buildAss decides a line's rows with them as the
 * canvas does). A family gets a measure exactly when it gets a factor read
 * from a file; one with no file, unfound by libass, or no folder gets 1 and
 * no measure, and libass wraps its lines itself as it always did.
 */
export async function libassFontFaces(
  fontsDir: string | undefined,
  looks: readonly CaptionStyle[]
): Promise<{
  fontScale: (family: string, bold: boolean) => number
  fontMeasure: (family: string, bold: boolean) => FontMeasure | undefined
}> {
  const factors = new Map<string, number>()
  const measures = new Map<string, FontMeasure>()
  const key = (family: string, bold: boolean): string => `${family.trim().toLowerCase()}\u0000${bold ? 1 : 0}`
  if (fontsDir) {
    const names = (await readdir(fontsDir).catch(() => [] as string[])).filter((n) => LIBASS_FILE.test(n)).sort()
    const asked = new Map<string, { family: string; bold: boolean }>()
    for (const look of looks) {
      for (const family of [look.fontFamily, looks[0]?.fontFamily, 'Arial']) {
        if (typeof family !== 'string' || family.trim() === '') continue
        asked.set(key(family, look.bold), { family: family.trim(), bold: look.bold })
      }
    }
    for (const [k, { family, bold }] of asked) {
      if (libassMissesFamily(family)) continue
      const want = bold ? 700 : 400
      let best: { factor: number; distance: number; bytes: Uint8Array } | null = null
      for (const name of names) {
        if (fontFamilyFromFilename(name).toLowerCase() !== family.toLowerCase()) continue
        const bytes = await readFile(join(fontsDir, name)).catch(() => null)
        if (!bytes) continue
        const weight = fontWeightClass(bytes)
        const distance = weight === null ? 1000 : Math.abs(weight - want)
        if (!best || distance < best.distance) best = { factor: libassSizeFactor(bytes), distance, bytes }
      }
      if (best) {
        factors.set(k, best.factor)
        measures.set(k, advanceReader(best.bytes))
      }
    }
  }
  return {
    fontScale: (family, bold) => factors.get(key(family, bold)) ?? 1,
    fontMeasure: (family, bold) => measures.get(key(family, bold))
  }
}
