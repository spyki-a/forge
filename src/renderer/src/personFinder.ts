import { caughtError, unwrapError } from '@shared/errorText'
import { PEOPLE_MODEL_GET, PEOPLE_MODEL_GETTING, PEOPLE_MODEL_NOT_DOWNLOADED, type PeopleModelProgress } from '@shared/peopleModel'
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

/** Its press, with its size in millions of bytes, as Settings gives it. */
export const personFinderLabel = ({ bytes }: Pick<ModelStatus, 'bytes'>): string => `${PEOPLE_MODEL_GET} · ${(bytes / 1_000_000).toFixed(1)} MB`
/** While it is fetched; the share once the size is known. */
export const personFetchText = ({ progress }: Pick<PeopleModelProgress, 'progress'>): string => `${PEOPLE_MODEL_GETTING}${progress === null ? '' : ` ${Math.round(progress * 100)}%`}`

export function createPersonFinder(store: {
  get: () => PersonFinderState & { shelfTool: string | null; notify: (message: string, tone?: 'info' | 'error', now?: (s: PersonFinderState) => string | null) => void }
  set: (patch: Partial<PersonFinderState>) => void
  /** Its fetch is over, and it is here or not. */
  ended: (here: boolean) => void
}): PersonFinderState {
  const { get, set } = store
  return {
    personModel: null,
    personFetch: null,
    personFailed: false,
    askPersonFinder: async () => {
      try {
        set({ personModel: await window.forge.peopleModel({}) })
      } catch {
        // Unknown stays unknown: no press without main's size.
        set({ personModel: null })
      }
    },
    getPersonFinder: async () => {
      if (get().personFetch) return
      set({ personFetch: { progress: 0 }, personFailed: false })
      const stop = window.forge.onPeopleModelProgress((update) => set({ personFetch: update }))
      let failed: string | null = null
      try {
        const status = await window.forge.peopleModel({ download: true })
        set({ personModel: status })
        if (!status.present) failed = PEOPLE_MODEL_NOT_DOWNLOADED
      } catch (err) {
        // Its own X: nothing to tell (matched on main's words, shown only through caughtError).
        if (!/cancel/i.test(unwrapError(err))) failed = caughtError(err, 'person finder')
      } finally {
        stop()
        set({ personFetch: null, personFailed: failed !== null })
      }
      // The page says that it did not come; why, or that at all when the page is closed, is said here.
      if (failed !== null && (failed !== PEOPLE_MODEL_NOT_DOWNLOADED || get().shelfTool !== 'narration')) {
        const why = failed
        // Until it is fetched again: beside what a second press brought it stayed, and said that it was not there.
        get().notify(why, 'error', (s) => (s.personFailed ? why : null))
      }
      store.ended(get().personModel?.present === true)
    },
    stopPersonFinder: () => {
      if (get().personFetch) void window.forge.cancelPeopleModel().catch(() => undefined)
    }
  }
}
