import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { PLAIN_DISK_FULL, PLAIN_ENGINE_FAILED, PLAIN_FILE_GONE, PLAIN_NO_NETWORK, SOMETHING_WENT_WRONG, plainError, unwrapError } from '@shared/errorText'
import { HELPER_BLOCKED_BY_POLICY } from '@shared/sidecar/status'
import { RPC_ERRORS, SIDECAR_METHODS, type ModelParams, type ModelStatus, type SplitParams, type SplitResult } from '@shared/sidecar/protocol'
import {
  SPLIT_BUSY,
  SPLIT_FAILED,
  SPLIT_GET_AGAIN,
  SPLIT_NOT_FETCHED,
  splitCancelRequest,
  splitModelRequest,
  splitRunRequest,
  type SplitFile,
  type SplitProgress,
  type SplitRunResult
} from '@shared/splitModel'
import { fileKey } from './assets'
import { CancelledError } from './ffmpeg/run'
import { SidecarError, type RequestOptions, type SidecarClient } from './sidecar/client'

/**
 * Split vocals and music, main's half (the contract is shared/splitModel.ts):
 * the voice splitter's file, fetched only by the press that showed its size,
 * and the split, both the AI helper's work (capabilities/separate.py).
 *
 * - **One run at a time**, a fetch or a split: the model takes about 1.2 GB
 *   and every core.
 * - **Never the quick split** (stems.ts, separate.ts) when this one fails: its
 *   voice is a 16 kHz mono file for speech recognition, not a lane to listen to.
 * - **No timeout.** A long recording on a slow computer takes as long as it
 *   takes, with its progress on screen and a Stop beside it; the helper gives
 *   up by itself on a worker that will not start and on a line gone silent.
 * - **The half-written files are the helper's to remove**, after its worker has
 *   gone (Windows will not remove an open one). What a killed helper leaves is
 *   the launch sweep's (cacheSweep.ts `sweepPartials`).
 *
 * Electron-free but for ffmpeg/run.ts's CancelledError: ipc.ts registers it.
 */

export interface SplitDeps {
  /** The AI helper, asked for each time (main's is replaced after a restart). Throws its sentence when there is none to run. */
  sidecar: () => Pick<SidecarClient, 'request'>
  /** Electron's userData: the halves go in its `stems/`, whatever the page sends. */
  userData: string
  ffmpeg: string
  onProgress: (update: SplitProgress) => void
}

export interface Split {
  /** `split:model`. */
  model(payload: unknown): Promise<ModelStatus>
  /** `split:run`. */
  run(payload: unknown): Promise<SplitRunResult>
  /** `split:cancel`. */
  cancel(payload: unknown): void
  /** Stops whatever runs: a quit, or a page that is gone and with it the only one who knew the run's id. */
  stop(): void
  busy(): boolean
}

type Stage = SplitProgress['stage']

/** Its size read from the disk: 0 would say the app drew the file (shared/splitModel.ts SplitFile). */
const fileAt = async (path: string): Promise<SplitFile> => ({ path, size: (await stat(path)).size })

export function createSplit(deps: SplitDeps): Split {
  let running: { id: string; controller: AbortController } | null = null
  /** The run stopped last. Its Stop may come between its fetch and its split, when nothing runs, and that split must not start. */
  let stopped: string | null = null

  const askModel = async (params: ModelParams, options: RequestOptions): Promise<ModelStatus> =>
    deps.sidecar().request<ModelStatus>(SIDECAR_METHODS.splitModel, params, options)

  /**
   * A failure as the person will read it, once the window has put it through
   * `plainError`. The helper's words for this work are its log's ("does not
   * match its sha256", "stopped (code 1): …"), so only a cause the person can
   * act on goes on as it came; the rest becomes one of three sentences, and is
   * written to the log here. The helper names no media file in any of them.
   */
  async function inWords(err: unknown, stage: Stage, signal: AbortSignal): Promise<unknown> {
    const plain = plainError(err)
    if (/\bAI helper\b/.test(plain) || plain === HELPER_BLOCKED_BY_POLICY || plain === PLAIN_DISK_FULL) return err
    let words = SPLIT_FAILED
    if (stage === 'model') {
      if (plain === PLAIN_NO_NETWORK) return err
      words = SPLIT_NOT_FETCHED
    } else if (err instanceof SidecarError && err.code === RPC_ERRORS.unavailable) {
      // The model's file gone or removed as damaged, or the worker's death: the model's own answer tells which, never the message.
      const now = await askModel({}, { signal, timeoutMs: 30_000 }).catch(() => null)
      if (now?.present === false) words = SPLIT_GET_AGAIN
    } else if (plain !== SOMETHING_WENT_WRONG && plain !== PLAIN_ENGINE_FAILED && /^[A-Z].*\.$/.test(plain)) {
      // A whole sentence is one the helper wrote to be read ("There is no sound here to split.") or a cause the app knows.
      return err
    }
    console.warn(`[forge] the split failed (${stage}):`, unwrapError(err))
    return new Error(words)
  }

  /** `work` as the one run there is, its progress under its id; however it ends after its Stop, it was cancelled. */
  async function only<T>(id: string, stage: Stage, work: (options: RequestOptions & { signal: AbortSignal }) => Promise<T>): Promise<T> {
    if (id === stopped) throw new CancelledError()
    if (running) throw new Error(SPLIT_BUSY)
    const mine = { id, controller: new AbortController() }
    const { signal } = mine.controller
    running = mine
    try {
      const answer = await work({
        signal,
        onProgress: (progress) => {
          if (!signal.aborted) deps.onProgress({ id, stage, progress })
        }
      })
      if (!signal.aborted) return answer
    } catch (err) {
      const told = signal.aborted ? null : await inWords(err, stage, signal)
      if (!signal.aborted) throw told
    } finally {
      if (running === mine) running = null
    }
    throw new CancelledError()
  }

  function stopRun(id: string): void {
    stopped = id
    if (running?.id !== id) return
    running.controller.abort()
    // Free at once: the next press need not wait for the helper to have cleared up.
    running = null
  }

  return {
    async model(payload) {
      const { download, id } = splitModelRequest(payload)
      if (!download || id === null) return askModel({}, { timeoutMs: 30_000 })
      return only(id, 'model', (options) => askModel({ download: true }, options))
    },

    async run(payload) {
      const { id, path, startMs, endMs } = splitRunRequest(payload)
      return only(id, 'split', async (options) => {
        const key = await fileKey(path)
        if (!key) throw new Error(PLAIN_FILE_GONE)
        const params: SplitParams = { path, ffmpeg: deps.ffmpeg, outDir: join(deps.userData, 'stems'), key, startMs, endMs }
        const made = await deps.sidecar().request<SplitResult>(SIDECAR_METHODS.split, params, options)
        const [vocals, music] = await Promise.all([fileAt(made.vocals), fileAt(made.music)])
        return { id, vocals, music }
      })
    },

    cancel(payload) {
      stopRun(splitCancelRequest(payload))
    },

    stop() {
      if (running) stopRun(running.id)
    },

    busy: () => running !== null
  }
}
