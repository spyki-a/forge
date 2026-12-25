import type { Project } from './timeline'
import { emptyProject, newProjectId } from './timeline'
import { relativeToProject } from './project/relink'
import { checkSubjectTrack } from './reframe/reduce'
import { repairFolders } from './edit/folders'
import { isCaptionLooks } from './captions/looks'
import { sanitizeProject } from './project/sanitize'
import { APP_NAME } from './appName'

/**
 * The on-disk project format.
 *
 * Serialization is pure and lives here so it can be tested without touching the
 * filesystem, and so the main process and any future CLI share one definition.
 */

export const SCHEMA_VERSION = 1

/**
 * One recorded director decision.
 *
 * These are persisted as first-class data rather than re-derived by re-running the
 * model. Inference is only reproducible for the same binary on the same hardware
 * with the same backend, so "reopening a project shows the same edit" has to be a
 * property of this file, not of floating-point arithmetic. See docs/DIRECTOR.md §10.3.
 */
export interface DecisionRecord {
  id: string
  /** Which director pass produced this — select | refine | annotate | style. */
  pass: string
  /** The validated op list. Opaque here; the director owns its shape. */
  ops: unknown[]
  /** Stamped so a later model upgrade is visible rather than silent. */
  model: {
    id: string
    quantHash?: string
    runtime?: string
  }
  createdAt: string
  /** Set when the user overrode this decision in the NLE; kept for audit, not applied. */
  reverted?: boolean
}

export interface ProjectFile {
  schemaVersion: number
  app: { name: string; version: string }
  savedAt: string
  project: Project
  decisions: DecisionRecord[]
}

export class ProjectFormatError extends Error {}

export function serializeProject(
  project: Project,
  options: {
    appVersion: string
    decisions?: DecisionRecord[]
    now?: Date
    /**
     * The folder the project file is going into.
     *
     * Given it, each asset underneath it also records where it sits relative
     * to the project — which is what lets the whole folder be moved, or opened
     * on the other machine, and still find its footage.
     */
    projectDir?: string
  } = { appVersion: '0.0.0' }
): ProjectFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    app: { name: APP_NAME, version: options.appVersion },
    savedAt: (options.now ?? new Date()).toISOString(),
    project: {
      ...project,
      assets: project.assets.map((asset) => {
        /*
         * `offline` describes THIS machine right now and is never written.
         *
         * A saved `offline: true` would mark an asset missing on a machine
         * where it is present — and the project would open showing red cards
         * for footage that is sitting right there.
         */
        const { offline: _runtime, ...rest } = asset
        /*
         * Only ADD a relative path; never take one away.
         *
         * `rest` already carries whatever `relativeTo` the asset had, so an
         * autosave — which does not know where the project will end up —
         * simply keeps it. The earlier version fell back to `asset.relativeTo`
         * here, which read as a safeguard and was dead code: the mutation run
         * deleted it and nothing changed, because the spread had already done
         * the job.
         */
        if (!options.projectDir) return rest
        // A converted still travels as the file the user imported, not as its copy in the app's cache.
        const relative = relativeToProject(asset.source ?? asset.path, options.projectDir)
        return relative ? { ...rest, relativeTo: relative } : rest
      })
    },
    decisions: options.decisions ?? []
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The subject tracks a file carries that the follow path can read; undefined
 * for none. Each is held to `checkSubjectTrack` — the same whole check main
 * gives a track it reads back from userData/subjects — so a track a hand, a
 * crash or another build left malformed (a null shot, a box past the frame,
 * shots that do not tile the file) is dropped here rather than throwing at the
 * first draw: `cropAt` read `shots[i].startMs` of a null and threw. It also
 * drops another version's, which followKeys ignores anyway: the clip then
 * reads its stored crop.
 */
function subjectsOf(value: unknown): Project['subjects'] {
  if (!isRecord(value)) return undefined
  const kept = Object.entries(value).filter(([, track]) => checkSubjectTrack(track) !== null)
  return kept.length > 0 ? (Object.fromEntries(kept) as Project['subjects']) : undefined
}

/**
 * Migrate an older file forward. Each step is version-to-version so the chain stays
 * readable as the format grows; today there is only one version.
 */
function migrate(file: Record<string, unknown>): Record<string, unknown> {
  const version = file.schemaVersion

  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ProjectFormatError(`This file is missing a usable schema version — it may not be a ${APP_NAME} project`)
  }
  if (version > SCHEMA_VERSION) {
    throw new ProjectFormatError(
      `This project was saved by a newer version of ${APP_NAME} (format ${version}, this build reads ${SCHEMA_VERSION})`
    )
  }
  // Future: while (version < SCHEMA_VERSION) apply the next step.
  return file
}

/**
 * Parse and validate. Deliberately strict about structure and lenient about
 * unknown extra fields, so a file written by a newer minor build still opens.
 */
export function deserializeProject(raw: unknown): ProjectFile {
  if (!isRecord(raw)) throw new ProjectFormatError('Project file is not a JSON object')

  const file = migrate(raw)
  const project = file.project

  if (!isRecord(project)) throw new ProjectFormatError('Project file has no project data')
  if (!isRecord(project.settings)) throw new ProjectFormatError('Project is missing its settings')
  if (!Array.isArray(project.tracks)) throw new ProjectFormatError('Project is missing its tracks')
  if (!Array.isArray(project.clips)) throw new ProjectFormatError('Project is missing its clips')
  if (!Array.isArray(project.assets)) throw new ProjectFormatError('Project is missing its media list')

  /*
   * An id for a file that predates them.
   *
   * Minted here rather than left undefined so everything downstream — the
   * autosave key above all — can rely on a project in memory having one. It is
   * written back on the next save, so a file only ever lacks an id once.
   */
  if (typeof project.id !== 'string' || project.id.length === 0) {
    project.id = newProjectId()
  }

  for (const key of ['width', 'height', 'fps'] as const) {
    const value = project.settings[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new ProjectFormatError(`Project setting "${key}" is missing or invalid`)
    }
  }

  /*
   * Made safe before anything reads it (security review B3, B4, B5): numbers
   * that are numbers, choices that are among their values, clip ids of the
   * app's own shape, and every file that is not a local path marked missing.
   * A project this app saved comes out exactly as it went in (project/sanitize.ts).
   */
  const safe = sanitizeProject(project)
  const settings = safe.settings as Record<string, unknown>

  const defaults = emptyProject()
  const merged: Project = {
    ...defaults,
    ...(safe as unknown as Project),
    settings: { ...defaults.settings, ...(settings as unknown as Project['settings']) },
    // Backfilled: projects written before transcripts existed have no such key.
    transcripts:
      typeof safe.transcripts === 'object' && safe.transcripts !== null
        ? (safe.transcripts as Project['transcripts'])
        : {},
    captions:
      typeof safe.captions === 'object' && safe.captions !== null
        ? { ...defaults.captions, ...(safe.captions as Project['captions']) }
        : defaults.captions
  }

  /*
   * No loudness in the file means Off (timeline.ts `ProjectSettings`): it is
   * how the Off button leaves a project, and how one saved before the setting
   * is. The new project's default was laid under it here, so Off came back
   * as -14 the next time the project was opened.
   */
  if (settings.loudness === undefined) delete merged.settings.loudness

  /*
   * Each video file's subject track (docs/CLIPS.md §4.6). Every file written
   * before it has none, which needs nothing: a followed clip without its
   * track reads its stored crop. But a track the follow path cannot walk —
   * no list of shots, of samples or of per-shot facts — would throw from the
   * first frame the preview draws, so such an entry is dropped here, and a
   * `subjects` that is not a table at all goes whole. The analysis makes it
   * again.
   */
  const subjects = subjectsOf(safe.subjects)
  if (subjects) merged.subjects = subjects
  else delete merged.subjects

  /*
   * Where the captions sit (docs/CLIPS.md §5.4): 'style' or 'smart', or
   * absent, which is 'style'. Every reader asks for 'smart' and nothing else,
   * so another value already reads as the style's; it is dropped here so a
   * save does not carry it on.
   */
  const placement: unknown = merged.captions.placement
  if (placement !== undefined && placement !== 'style' && placement !== 'smart') {
    const { placement: _dropped, ...captions } = merged.captions
    merged.captions = captions
  }

  /*
   * Caption looks in turn (captions/looks.ts): 'smart2' or 'smart3', or
   * absent, which is one look. Another value is dropped here, never thrown
   * on, as a placement is, so a save does not carry it on.
   */
  if ('looks' in merged.captions && !isCaptionLooks(merged.captions.looks)) {
    const { looks: _dropped, ...captions } = merged.captions
    merged.captions = captions
  }

  // A clip pointing at a missing asset renders as a hard error later; catching it
  // at load time lets the UI offer a relink instead of failing mid-export.
  const assetIds = new Set(merged.assets.map((a) => a.id))
  const orphans = merged.clips.filter((c) => !assetIds.has(c.assetId))
  if (orphans.length > 0) {
    throw new ProjectFormatError(
      `${orphans.length} clip(s) refer to media that is not in the project: ${orphans
        .map((c) => c.id)
        .slice(0, 5)
        .join(', ')}`
    )
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    app: isRecord(file.app)
      ? { name: String(file.app.name ?? APP_NAME), version: String(file.app.version ?? '0.0.0') }
      : { name: APP_NAME, version: '0.0.0' },
    savedAt: typeof file.savedAt === 'string' ? file.savedAt : new Date(0).toISOString(),
    /*
     * The Upload panel's folders (edit/folders.ts): data a hand, a crash or
     * another build left unsound (a file naming a folder the list lacks, a
     * name twice, a name that is no string) is repaired rather than refused.
     * A project with no folder data is the same object, as before folders.
     */
    project: repairFolders(merged),
    decisions: Array.isArray(file.decisions) ? (file.decisions as DecisionRecord[]) : []
  }
}
