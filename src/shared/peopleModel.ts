import type { ModelStatus } from './sidecar/protocol'

/**
 * The person finder's own press: the small model that finds the person in each
 * frame of a video (sidecar/forge_sidecar/capabilities/people.py). Shaped as
 * the subject finder's (subjectModel.ts): a status, a fetch only on
 * `download: true` from the press that says its size, one at a time, an X.
 */
export const PEOPLE_MODEL_CHANNELS = {
  /** `{ download?: true }` → ModelStatus. */
  model: 'vision:peopleModel',
  /** PeopleModelProgress while the fetch runs. */
  progress: 'vision:peopleModelProgress',
  /** The press's X. */
  cancel: 'vision:peopleModelCancel'
} as const

export interface PeopleModelRequest {
  download?: boolean
}
export interface PeopleModelProgress {
  /** 0 to 1, or null while the size is not known. */
  progress: number | null
  message?: string
}

/** The helper's own label for it (people.py MODEL_LABEL). */
export const PEOPLE_MODEL_LABEL = 'the person finder'
export const PEOPLE_MODEL_GET = 'Get the person finder'
export const PEOPLE_MODEL_GETTING = 'Getting the person finder…'
export const STOP_PEOPLE_MODEL = 'Stop getting the person finder'
export const PEOPLE_MODEL_NOT_DOWNLOADED = 'The person finder could not be downloaded'
export type PeopleModelStatus = ModelStatus
