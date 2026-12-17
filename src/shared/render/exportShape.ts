/**
 * The shape of an export beyond its codec: how big, how much of the edit, and
 * how long is left.
 *
 * Pure, so the Output panel, the render plan and the tests all ask the same
 * questions of the same functions.
 */

import { ASPECTS, type AspectKey } from './aspect'
import type { Container } from './encode'
import type { Project } from '../timeline'
import { safeTakeBase } from './voiceover'
import { NEAR_SHAPE } from './plan'
import { drawsItself } from '../edit/recipes'

/* ------------------------------------------------------------ resolution */

export type Resolution = '720p' | '1080p' | '4k'

/**
 * Sizes as a MULTIPLIER on the aspect's own canvas, not as more aspects.
 *
 * `ASPECTS` is matched by ratio (`aspectOf`), so a 3840×2160 entry would be
 * indistinguishable from 1920×1080 and one of them would never be found. And a
 * project is cut for a SHAPE; the size is a delivery decision made at export,
 * which is where Premiere and Resolve both put it.
 */
export const RESOLUTIONS: { id: Resolution; label: string; scale: number; hint: string }[] = [
  { id: '720p', label: '720p', scale: 2 / 3, hint: 'Quicker to make, about half the pixels — fine for a phone screen or checking the edit' },
  { id: '1080p', label: '1080p', scale: 1, hint: 'What every platform plays' },
  { id: '4k', label: '4K', scale: 2, hint: 'Four times the pixels, and about four times the render' }
]

export function isResolution(value: unknown): value is Resolution {
  return RESOLUTIONS.some((r) => r.id === value)
}

/** Even, because 4:2:0 chroma is sampled in pairs and an odd size is refused. */
function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

/**
 * The canvas an export renders at: the aspect's own canvas, times the size.
 *
 * The render is pixel-bound (measured: 29.5 s at 1080×1920 against 8.0 s at
 * 540×960), so 720p is the quick one — there is no separate half-size draft.
 */
export function exportCanvas(aspect: AspectKey, resolution: Resolution): { width: number; height: number } {
  const base = ASPECTS[aspect] ?? ASPECTS['16:9']
  const scale = RESOLUTIONS.find((r) => r.id === resolution)?.scale ?? 1
  return { width: even(base.width * scale), height: even(base.height * scale) }
}

/* ----------------------------------------------------------------- range */

/** Frames `[start, end)` — the out point is a boundary, as on the timeline. */
export interface FrameRange {
  start: number
  end: number
}

/**
 * The stretch to export from the in and out points, or null for all of it.
 *
 * Null when neither is set, and when the marks cover the whole edit anyway —
 * a range that changes nothing should not add a trim to the graph. Clamped
 * into the edit, because an out point left past the end after a delete is an
 * ordinary thing to have. An empty range is `'empty'` rather than null, so the
 * caller can refuse it: exporting the whole edit when someone marked nothing
 * would be a surprise of ten minutes.
 */
export function exportRange(
  rangeIn: number | null,
  rangeOut: number | null,
  total: number
): FrameRange | null | 'empty' {
  if (rangeIn === null && rangeOut === null) return null
  const length = Math.max(0, Math.round(total))
  const clamp = (n: number): number => Math.max(0, Math.min(length, Math.round(n)))
  const start = clamp(rangeIn ?? 0)
  const end = clamp(rangeOut ?? length)
  if (end - start < 1) return 'empty'
  if (start === 0 && end === length) return null
  return { start, end }
}

/* ------------------------------------------------------------ the file */

/**
 * The name the save dialog suggests: the project's name, then the ending (a
 * saved setting's own suffix, or `-9x16` for the shape), `-range` when only
 * the marks are exported, then the container.
 *
 * The project's name is held to the Windows filename rules first, because
 * `Bride 5:30pm` is an ordinary title and Windows refuses the colon: `/` and
 * `\` become `-` (so `Bride 5/30` keeps both parts), then `safeTakeBase`
 * takes out the rest of the illegal set, the dots and spaces at the ends and
 * a reserved device name (`CON`), with `Untitled` when nothing is left.
 *
 * Only the SUGGESTION is built here. Whatever the person then chooses in the
 * dialog is the path the export writes, exactly (Round 2, item 6): renaming
 * it afterwards wrote a file the dialog never asked about.
 */
export function exportFileName(projectName: string, ending: string, marked: boolean, container: Container): string {
  const base = safeTakeBase(`${projectName ?? ''}`.replace(/[/\\]/g, '-'), 'Untitled')
  return `${base}${ending}${marked ? '-range' : ''}.${container}`
}

/* ------------------------------------------------------------ the bars */

/**
 * The note shown after the save dialog when a saved setting exports at a
 * shape other than the edit's, and some footage or photo will not fill that
 * frame, so it gets bars (Round 2, item 12). Null when nothing gets bars.
 *
 * The export redraws the clips that draw themselves (cards, titles) at its
 * own shape, and only the shape switch over the preview (CanvasBar.tsx)
 * re-solves each clip's crop; a saved setting changes only the canvas. So:
 * a picture on a shown video track, not drawn by the app, not set to fill
 * (`cover`), whose shape (its crop's, else the file's) is not the frame's
 * (`NEAR_SHAPE`, as the plan's own `fitFor` reads it). Kept small on
 * purpose: a clip moved or scaled by hand is not followed here.
 */
export function barsNotice(
  project: Pick<Project, 'clips' | 'assets' | 'tracks'>,
  editAspect: AspectKey,
  exportAspect: AspectKey
): string | null {
  if (editAspect === exportAspect) return null
  const frame = ASPECTS[exportAspect]
  if (!frame) return null
  const want = frame.width / frame.height
  const bars = project.clips.some((clip) => {
    if (drawsItself(clip)) return false
    const track = project.tracks.find((t) => t.id === clip.trackId)
    if (!track || track.kind !== 'video' || track.hidden) return false
    const asset = project.assets.find((a) => a.id === clip.assetId)
    if (!asset || (asset.kind !== 'video' && asset.kind !== 'image')) return false
    if (clip.transform?.fit === 'cover') return false
    const width = clip.crop ? clip.crop.width : asset.width
    const height = clip.crop ? clip.crop.height : asset.height
    if (!width || !height || width <= 0 || height <= 0) return false
    return Math.abs(width / height / want - 1) >= NEAR_SHAPE
  })
  if (!bars) return null
  return `This edit is ${editAspect}, so clips that do not fill a ${exportAspect} frame get bars. To fill it, pick ${exportAspect} above the preview first.`
}

/* ----------------------------------------------------------- time left */

/**
 * Time left, from how far along the job is and how long it has taken.
 *
 * Null until the number means something: the first seconds of an export are
 * spent opening inputs and building the graph, so an estimate from them swings
 * wildly — Premiere also waits before it shows one.
 */
export function timeRemainingMs(progress: number, startedAt: number | null, now: number): number | null {
  if (startedAt === null || !Number.isFinite(progress)) return null
  if (progress < 0.02 || progress >= 1) return null
  const elapsed = now - startedAt
  if (!(elapsed >= 3000)) return null
  return Math.max(0, (elapsed * (1 - progress)) / progress)
}

/** "about 4 min left", "40 s left" — rounded the way anyone waiting reads it. */
export function formatRemaining(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${Math.max(5, Math.ceil(seconds / 5) * 5)} s left`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `about ${minutes} min left`
  const hours = Math.floor(minutes / 60)
  return `about ${hours} h ${minutes % 60} min left`
}
