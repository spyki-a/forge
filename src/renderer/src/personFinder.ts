import type { PeopleModelProgress } from '@shared/peopleModel'
import type { ModelStatus } from '@shared/sidecar/protocol'

/** The person finder on this computer (shared/peopleModel.ts), as both pages of Narration show it. */
export interface PersonFinderState {
  /** Null until the AI helper has answered, and while there is no helper. */
  personModel: Pick<ModelStatus, 'present' | 'bytes'> | null
  /** Its fetch, or null while none runs. */
  personFetch: PeopleModelProgress | null
  /** Its last fetch ended without it. */
  personFailed: boolean
  askPersonFinder: () => Promise<void>
  /** A press that said its size: fetches it, and what was printed whole for want of it is looked at again. */
  getPersonFinder: () => Promise<void>
  stopPersonFinder: () => void
}

/** Nothing there yet: Build 1 puts `createPersonFinder` in its place. */
export const NO_PERSON_FINDER: PersonFinderState = {
  personModel: null, personFetch: null, personFailed: false,
  askPersonFinder: async () => undefined, getPersonFinder: async () => undefined, stopPersonFinder: () => undefined
}
