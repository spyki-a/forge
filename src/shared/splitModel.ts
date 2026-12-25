import { NOT_A_LOCAL_FILE, isLocalAbsolutePath } from './localPath'
import type { ModelStatus } from './sidecar/protocol'

/**
 * Split vocals and music, between the window and main: the voice splitter's
 * model and the split itself. What a split does to the project is
 * edit/splitVocals.ts; what the AI helper does is sidecar/protocol.ts
 * SplitParams.
 *
 * One press is one RUN, and the window names it: the fetch of the model, when
 * there is one, and the split after it carry the same `id`, and so does all the
 * progress, the answer and the Stop. New, Open and Stop leave a run behind, and
 * what it still sends must never move the next one's bar or land in the next
 * project (ruling M26).
 *
 * The page gives a file and two times. The folder, the key and ffmpeg are
 * main's.
 */
export const SPLIT_CHANNELS = {
  /** SplitModelRequest → ModelStatus. `download: true` only from the press that showed the size. */
  model: 'split:model',
  /** SplitRunRequest → SplitRunResult. Rejects with the failure's own words; `Cancelled` after a Stop. */
  run: 'split:run',
  /** SplitCancelRequest → nothing. Stops that run, whichever stage it is in; another run's id stops nothing. */
  cancel: 'split:cancel',
  /** SplitProgress, main to the window. */
  progress: 'split:progress'
} as const

export interface SplitModelRequest {
  download?: boolean
  /** The run the fetch is for. A status ask has none. */
  id?: string
}

export interface SplitRunRequest {
  id: string
  /** The media file whose sound is split. */
  path: string
  /** The stretch, in milliseconds of the file. */
  startMs: number
  endMs: number
}

export interface SplitCancelRequest {
  id: string
}

/** A file on disk. `size` is its real size: 0 would say the app drew it, and a missing one would never be marked so (main/imports.ts locateAsset). */
export interface SplitFile {
  path: string
  size: number
}

export interface SplitRunResult {
  id: string
  vocals: SplitFile
  music: SplitFile
}

export interface SplitProgress {
  id: string
  /** Fetching the model, or splitting. */
  stage: 'model' | 'split'
  /** 0–1, or null while there is no number yet. */
  progress: number | null
}

/* ------------------------------------------------------------- the words */

/** The item's second line with no AI helper; its press opens Settings there. */
export const SPLIT_NEEDS_HELPER = 'Needs the AI helper (Settings)'
/** The item's second line when it only makes missing files again (splitVocals.ts SplitAsk.again). */
export const SPLIT_MAKES_AGAIN = 'Makes its missing files again'
/** A second press while one runs, and the item's title then. */
export const SPLIT_BUSY = 'One clip is being split already'
/** The X beside the progress. */
export const STOP_SPLIT = 'Stop splitting'
export const SPLIT_GETTING = 'Getting the voice splitter…'
export const SPLIT_RUNNING = 'Splitting vocals and music…'

/**
 * What a run that failed says when nothing more useful is known (main/split.ts):
 * a full disk, a lost network, a file that is gone and the AI helper's own
 * troubles have their sentences in errorText.ts.
 */
export const SPLIT_NOT_FETCHED = 'The voice splitter could not be downloaded. Check the internet connection, then try again.'
/** Its file went, or was damaged and is removed: the next press shows the size again, gets it and splits. */
export const SPLIT_GET_AGAIN = "The voice splitter's file was missing or damaged. Press Split vocals and music again to get it."
export const SPLIT_FAILED = 'The sound could not be split. Try again; if it keeps happening, repair the AI helper in Settings.'

/** "First gets a 59 MB file, once": in millions of bytes, as the helper's own words for the same file count them (media.py `_megabytes`). */
export function splitSizeNote(model: Pick<ModelStatus, 'bytes'>): string {
  return `First gets a ${Math.round(model.bytes / 1_000_000)} MB file, once`
}

/**
 * The item's second line, or null for none. The size is in it whenever the
 * model is not on this computer, whatever else is said: only a press that
 * showed the size may fetch. `model` is null while its status is not known.
 */
export function splitNote(o: { helper: boolean; again: boolean; model: Pick<ModelStatus, 'present' | 'bytes'> | null }): string | null {
  if (!o.helper) return SPLIT_NEEDS_HELPER
  const size = o.model && !o.model.present ? splitSizeNote(o.model) : null
  if (!o.again) return size
  return size ? `${SPLIT_MAKES_AGAIN}. ${size}` : SPLIT_MAKES_AGAIN
}

/** "Splitting vocals and music… 42%", the percent once there is one. */
export function splitProgressLine(p: Pick<SplitProgress, 'stage' | 'progress'>): string {
  const words = p.stage === 'model' ? SPLIT_GETTING : SPLIT_RUNNING
  return p.progress === null ? words : `${words} ${Math.round(p.progress * 100)}%`
}

/* ------------------------------------------------- the page's own payloads */

/*
 * Checked where they cross into main. Only the fields named above come out, so
 * a folder or a key a page sends beside them is never read. No refusal repeats
 * what was sent: it would put a person's file name in the log.
 */

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 100

function fieldsOf(payload: unknown): Record<string, unknown> {
  return typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {}
}

/** `download` is true only when the page sent exactly `true`, with its run's id; nothing at all is a status ask. */
export function splitModelRequest(payload: unknown): { download: boolean; id: string | null } {
  if (payload === undefined || payload === null) return { download: false, id: null }
  const { download, id } = fieldsOf(payload)
  if (download !== undefined && typeof download !== 'boolean') throw new Error('Getting the voice splitter expects download to be true or false')
  if (download === true && !isId(id)) throw new Error('Getting the voice splitter expects the id of its run')
  return { download: download === true, id: isId(id) ? id : null }
}

export function splitRunRequest(payload: unknown): SplitRunRequest {
  const { id, path, startMs, endMs } = fieldsOf(payload)
  if (!isId(id)) throw new Error('Splitting a sound expects the id of its run')
  if (typeof path !== 'string') throw new Error('Splitting a sound expects a file')
  if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)
  if (typeof startMs !== 'number' || typeof endMs !== 'number' || !Number.isFinite(endMs) || !(startMs >= 0 && startMs < endMs)) {
    throw new Error('Splitting a sound expects startMs and endMs, in order')
  }
  return { id, path, startMs, endMs }
}

/** The id of the run to stop. */
export function splitCancelRequest(payload: unknown): string {
  const { id } = fieldsOf(payload)
  if (!isId(id)) throw new Error('Stopping a split expects the id of its run')
  return id
}
