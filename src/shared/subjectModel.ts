import { formatBytes } from './assets/pack'
import type { ModelStatus } from './sidecar/protocol'

/**
 * The subject finder's own press (the first-run setup card's fifth row): the
 * background-removal model, BiRefNet_lite fp16, that the first depth bake
 * otherwise fetches unnamed (sidecar/forge_sidecar/capabilities/depth.py
 * `_matte_session`). The AI helper already answers its status and fetches it
 * only on `download: true` (`vision.salientModel`, salient.py `model`); this
 * is main's door to that method, shaped exactly as the speech model's
 * (shared/asr/speechModel.ts, ipc.ts 'asr:model'): a status ask, a fetch only
 * on the person's press, one at a time, cancelled by its X. Nothing is chosen
 * by the page but the press itself: the payload is `{}` or `{ download: true }`.
 *
 * The depth model (~27 MB) has no status method, so the first depth bake
 * still fetches that one itself; the row says only what it fetches.
 *
 * Never "the subject model": tests/renderer/censusHomes.test.ts pins that the
 * reframe offers no such press (docs/CLIPS.md §16.35).
 */

/** The IPC channels between the window and main. */
export const SUBJECT_MODEL_CHANNELS = {
  /** `{ download?: true }` → ModelStatus; `download: true` only from the press that showed the size. */
  model: 'depth:subjectModel',
  /** SubjectModelProgress while the fetch runs. */
  progress: 'depth:subjectModelProgress',
  /** The press's X: cancels the fetch in flight (the helper stops at its next chunk); nothing when none runs. */
  cancel: 'depth:subjectModelCancel'
} as const

/** The download's name on screen, as the helper's own label (salient.py LABEL). */
export const SUBJECT_MODEL_LABEL = 'the subject finder'

/** The X beside "Getting the subject finder… N%": its title. */
export const STOP_SUBJECT_MODEL = 'Stop getting the subject finder'

export interface SubjectModelProgress {
  /** 0–1, or null while the size is not yet known. */
  progress: number | null
  message?: string
}

/** The press's words before its size (whole, so the census finds them written). */
export const SUBJECT_MODEL_GET = 'Get the subject finder'
/** The fetch's words before its percent. */
export const SUBJECT_MODEL_GETTING = 'Getting the subject finder…'
/**
 * A press that ended without the model on disk: shown on the setup card's own
 * failure line (a toast would sit under the card's scrim), never a cause.
 */
export const SUBJECT_MODEL_NOT_DOWNLOADED = 'The subject finder could not be downloaded'

/** The press's label: "Get the subject finder · 109 MB", from the status's bytes. */
export function subjectModelLabel(status: Pick<ModelStatus, 'bytes'>): string {
  return `${SUBJECT_MODEL_GET} · ${formatBytes(status.bytes)}`
}

/** "Getting the subject finder… 42%": the fetch's words, the percent once the size is known. */
export function subjectFetchText(fetching: Pick<SubjectModelProgress, 'progress'>): string {
  return `${SUBJECT_MODEL_GETTING}${typeof fetching.progress === 'number' ? ` ${Math.round(fetching.progress * 100)}%` : ''}`
}

/**
 * The channel's payload, checked where the page's data crosses into main:
 * nothing, `{}`, or `{ download: boolean }`. `download` is true only when the
 * page sent exactly `true` (the press). Anything else, and any other key, is
 * refused rather than read as a status ask: the page chooses nothing here but
 * the press.
 */
export function subjectModelRequest(payload: unknown): { download: boolean } {
  if (payload === undefined || payload === null) return { download: false }
  if (typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Getting the subject finder expects {download?}')
  const keys = Object.keys(payload)
  if (keys.some((key) => key !== 'download')) throw new Error('Getting the subject finder expects {download?}')
  const { download } = payload as Record<string, unknown>
  if (download !== undefined && typeof download !== 'boolean') throw new Error('Getting the subject finder expects download to be true or false')
  return { download: download === true }
}
