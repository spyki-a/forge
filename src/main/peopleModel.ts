import type { PeopleModelProgress } from '@shared/peopleModel'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import type { SidecarClient } from './sidecar/client'

/**
 * The person finder's own press, main's half (the contract is
 * shared/peopleModel.ts): its status, or its fetch, which only the press that
 * showed the size sends. The page chooses nothing else. One fetch at a time:
 * two presses share it, and its X ends it for both.
 *
 * Electron-free: ipc.ts registers it.
 */
export interface PeopleModelDeps {
  /** The AI helper, asked for each time (main's is replaced after a restart). Throws its sentence when there is none to run. */
  sidecar: () => Pick<SidecarClient, 'request'>
  onProgress: (update: PeopleModelProgress) => void
}

/** Nothing, `{}`, or `{ download: boolean }`: any other key is refused, and not read as a question. */
export function peopleModelRequest(payload: unknown): { download: boolean } {
  if (payload === undefined || payload === null) return { download: false }
  const refused = new Error('Getting the person finder expects {download?}')
  if (typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some((key) => key !== 'download')) throw refused
  const { download } = payload as Record<string, unknown>
  if (download !== undefined && typeof download !== 'boolean') throw refused
  return { download: download === true }
}

export function createPeopleModel({ sidecar, onProgress }: PeopleModelDeps): { model: (payload: unknown) => Promise<ModelStatus>; cancel: () => void } {
  let fetching: { done: Promise<ModelStatus>; controller: AbortController } | null = null
  return {
    async model(payload) {
      const { download } = peopleModelRequest(payload)
      const helper = sidecar()
      if (!download) return helper.request<ModelStatus>(SIDECAR_METHODS.peopleModel, {}, { timeoutMs: 30_000 })
      if (!fetching) {
        const controller = new AbortController()
        const done = helper
          .request<ModelStatus>(SIDECAR_METHODS.peopleModel, { download: true }, {
            signal: controller.signal,
            onProgress: (progress, message) => onProgress({ progress, ...(message !== undefined ? { message } : {}) })
          })
          .finally(() => {
            fetching = null
          })
        fetching = { done, controller }
      }
      return fetching.done
    },
    cancel: () => fetching?.controller.abort()
  }
}
