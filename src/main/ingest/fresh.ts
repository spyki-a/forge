import { CancelledError } from '../ffmpeg/run'
import {
  YTDLP_FAILED_GETTING_NEWEST,
  YTDLP_GETTING_NEWEST,
  YTDLP_TRYING_AGAIN,
  fetchedAtMs,
  ytDlpIsStale
} from '@shared/ingest/fresh'
import type { YtDlpSource, YtDlpTool } from './binary'
import type { IngestTool } from './download'
import { YtDlpExitError } from './exitError'

/**
 * yt-dlp kept fresh by the link actions themselves (docs/PRODUCT.md §7, item 1).
 *
 * yt-dlp goes stale every few weeks, and then every link fails for everyone.
 * binary.ts can already fetch the current release over the app's own copy,
 * verified against its published checksum, into a temporary name renamed into
 * place (`ensureYtDlp(…, { refresh: true })`). This decides WHEN, and only
 * ever inside a link action: one the person pressed, or a link they sent from
 * their own phone (src/main/phone/video.ts; the owner's word, 2026-12-25).
 * Nothing at launch, nothing on a timer, nothing in the background.
 *
 *   STALE   The action is about to run the app's own (managed) copy and that
 *           copy was fetched more than YTDLP_STALE_DAYS ago, or its manifest
 *           cannot say when: it is fetched again first, once a run of the app
 *           whatever the result. A refresh that fails, for any reason but a
 *           cancel, leaves the copy that was there (the rename never
 *           happened), and the action carries on with it.
 *   FAILED  The action failed because yt-dlp itself ran and exited with an
 *           error (YtDlpExitError, not one the network being away explains),
 *           with a copy that was not fetched during this run and did not come
 *           from FORGE_YTDLP: fetched again once, and when the fresh copy is
 *           another version the action runs ONCE more, and that is the
 *           result. Same version, or a refresh that fails: the first failure,
 *           as it always read; `newestMissed` on it says that the newer copy
 *           was not to be had, which the phone has a sentence for.
 *
 * FORGE_YTDLP's copy is the person's explicit choice and is never refreshed,
 * replaced or retried around. A PATH copy is theirs too and is never touched:
 * a FAILED refresh makes a managed copy, which binary.ts already ranks above
 * PATH.
 *
 * WINDOWS: a running yt-dlp.exe cannot be renamed over. This does not skip a
 * refresh while another action runs the copy; the rename's failure is caught
 * where it always was (binary.ts removes its temporary file and throws), so
 * the refresh fails soft: the old copy stays, and this action carries on
 * with it (STALE) or shows its first failure (FAILED). Skipping instead would
 * still need the catch, for whatever else holds the file (a virus scanner).
 *
 * A copy that another action's refresh has already replaced during this run
 * is not fetched again: a failure on the old copy runs the newer one at once.
 * A stale refresh is one try (STALE_REFRESH_RETRY): offline, the action runs
 * the copy it has without a minute of waits first.
 *
 * The refresh is single-flight here: two actions failing together make one
 * fetch, and an action that starts while one is under way waits for it and
 * runs what it brings. Each waiter can stop waiting on its own cancel; the
 * fetch is stopped when the last one waiting has cancelled.
 */

/** A copy of yt-dlp as a link action runs it. */
export interface LinkToolChoice {
  tool: IngestTool
  source: YtDlpSource
  /** As `--version` says it; null when it would not. */
  version: string | null
}

/** binary.ts's tool as a link action runs it. */
export function choiceOf(tool: YtDlpTool): LinkToolChoice {
  return { tool: { command: tool.path }, source: tool.source, version: tool.version }
}

export interface FreshDeps {
  /** The copy there is, fetching one if there is none: `ensureYtDlp(onMessage, { signal })`. */
  find: (onMessage: ((message: string) => void) | undefined, signal: AbortSignal) => Promise<LinkToolChoice>
  /**
   * Fetch the current release over the managed copy: `ensureYtDlp(onMessage, { refresh: true, signal })`.
   * `why` is 'stale' when a copy that works is only old (tried once, with no waits between tries:
   * STALE_REFRESH_RETRY), 'failed' when yt-dlp itself failed (the full FETCH_RETRY).
   */
  refresh: (onMessage: (message: string) => void, signal: AbortSignal, why: RefreshWhy) => Promise<LinkToolChoice>
  /** What the last fetch recorded (`ytDlpManifest`), or null. */
  manifest: () => Promise<unknown>
  /** The clock, passed in. */
  now: () => number
}

export type RefreshWhy = 'stale' | 'failed'

/**
 * The stale refresh's fetch: one try. The copy there works, so a network that
 * is away costs this action a failed try, not a minute of waits before it runs
 * the copy it had (FETCH_RETRY: waits of 8, 16 and 32 s). A failure in yt-dlp
 * itself still gets the full retry: there the fetch is the only way on.
 */
export const STALE_REFRESH_RETRY = { attempts: 1 } as const

export interface LinkToolUse {
  signal: AbortSignal
  /** The action's row, when it has one (the downloads' speed column). */
  onMessage?: (message: string) => void
}

export interface LinkTool {
  use<T>(work: (tool: IngestTool) => Promise<T>, options: LinkToolUse): Promise<T>
}

interface Flight {
  promise: Promise<LinkToolChoice>
  controller: AbortController
  waiters: number
  listeners: Set<(message: string) => void>
}

export function createLinkTool(deps: FreshDeps): LinkTool {
  /** When this run of the app began: a copy whose manifest is newer was fetched during it. */
  const startedAt = deps.now()
  /** The one stale refresh a run may try. */
  let staleTried = false
  let flight: Flight | null = null

  const readManifest = (): Promise<unknown> => deps.manifest().catch(() => null)

  /** Join the refresh under way, or start it; this caller's cancel ends only its own wait. */
  function refreshShared(signal: AbortSignal, why: RefreshWhy, onMessage?: (message: string) => void): Promise<LinkToolChoice> {
    if (!flight) {
      const controller = new AbortController()
      const listeners = new Set<(message: string) => void>()
      const started: Flight = {
        controller,
        waiters: 0,
        listeners,
        promise: deps
          .refresh(
            (message) => {
              for (const listen of listeners) listen(message)
            },
            controller.signal,
            why
          )
          .finally(() => {
            if (flight === started) flight = null
          })
      }
      // Handled either way, so a refresh whose waiters have all left is not an unhandled rejection.
      started.promise.catch(() => undefined)
      flight = started
    }
    const joined = flight
    joined.waiters++
    if (onMessage) joined.listeners.add(onMessage)
    return new Promise<LinkToolChoice>((resolve, reject) => {
      let left = false
      const leave = (): void => {
        if (left) return
        left = true
        signal.removeEventListener('abort', cancel)
        if (onMessage) joined.listeners.delete(onMessage)
        joined.waiters--
      }
      const cancel = (): void => {
        leave()
        if (joined.waiters === 0) joined.controller.abort()
        reject(new CancelledError())
      }
      if (signal.aborted) return cancel()
      signal.addEventListener('abort', cancel, { once: true })
      joined.promise.then(
        (value) => {
          leave()
          resolve(value)
        },
        (err: unknown) => {
          leave()
          reject(err)
        }
      )
    })
  }

  /** A refresh whose failure is not this action's failure: the copy it had, unless it was cancelled. */
  async function softly(signal: AbortSignal, had: LinkToolChoice, onMessage?: (message: string) => void): Promise<LinkToolChoice> {
    try {
      return await refreshShared(signal, 'stale', onMessage)
    } catch (err) {
      if (signal.aborted || err instanceof CancelledError) throw new CancelledError()
      return had
    }
  }

  /**
   * The copy this action ran was fetched during this run of the app: the
   * managed copy, with the manifest saying it was written since this run began
   * AND that it is this very version. Without the version, an action that
   * started on the old copy just before another action's refresh replaced it
   * would read the new copy's date as its own and never be retried.
   */
  async function fetchedThisRun(choice: LinkToolChoice): Promise<boolean> {
    if (choice.source !== 'managed') return false
    const manifest = await readManifest()
    const at = fetchedAtMs(manifest, deps.now())
    const version = manifest && typeof manifest === 'object' ? (manifest as { version?: unknown }).version : undefined
    return at !== null && at >= startedAt && version === choice.version
  }

  /**
   * Another action's refresh has already put another copy in place since this
   * action found its own (the manifest names another version, and it is the
   * managed copy found now): the copy to try again with, fetching nothing.
   * Null otherwise. Only a refresh during this run can have done that: the
   * copy this action found was the managed one, or one PATH holds only while
   * there is no managed copy.
   */
  async function newerThisRun(choice: LinkToolChoice, signal: AbortSignal): Promise<LinkToolChoice | null> {
    const manifest = await readManifest()
    const version = manifest && typeof manifest === 'object' ? (manifest as { version?: unknown }).version : undefined
    if (typeof version !== 'string' || version === choice.version) return null
    const found = await deps.find(undefined, signal)
    return found.source === 'managed' && found.version === version ? found : null
  }

  return {
    async use<T>(work: (tool: IngestTool) => Promise<T>, { signal, onMessage }: LinkToolUse): Promise<T> {
      const say = (message: string): void => onMessage?.(message)
      const stopped = (): void => {
        if (signal.aborted) throw new CancelledError()
      }
      stopped()
      let choice = await deps.find(onMessage, signal)
      stopped()
      /** This action already went through a refresh: it is not fetched again on a failure. */
      let refreshed = false
      /** That refresh failed, and the copy there was runs instead. */
      let missed = false
      const refreshSoftly = async (): Promise<void> => {
        refreshed = true
        const had = choice
        choice = await softly(signal, had, onMessage)
        missed = choice === had
      }

      if (choice.source !== 'env') {
        if (!flight && choice.source === 'managed' && !staleTried) {
          const stale = ytDlpIsStale(await readManifest(), deps.now())
          stopped()
          // Asked again after the wait: two actions may both have read the manifest.
          if (stale && !staleTried && !flight) {
            staleTried = true
            say(YTDLP_GETTING_NEWEST)
            await refreshSoftly()
          }
        }
        if (!refreshed && flight) {
          // A refresh is under way, over the very copy found: wait for it, and run what it brings.
          say('waiting for yt-dlp to finish downloading')
          await refreshSoftly()
        }
      }

      try {
        return await work(choice.tool)
      } catch (first) {
        if (signal.aborted || first instanceof CancelledError) throw first
        if (!(first instanceof YtDlpExitError) || first.offline) throw first
        first.newestMissed = missed
        if (choice.source === 'env' || refreshed) throw first
        if (await fetchedThisRun(choice)) throw first
        stopped()

        const newer = await newerThisRun(choice, signal)
        stopped()
        if (newer) {
          say(YTDLP_TRYING_AGAIN)
          return work(newer.tool)
        }

        say(YTDLP_FAILED_GETTING_NEWEST)
        let fresh: LinkToolChoice
        try {
          fresh = await refreshShared(signal, 'failed', onMessage)
        } catch (err) {
          if (signal.aborted || err instanceof CancelledError) throw new CancelledError()
          first.newestMissed = true
          throw first
        }
        if (fresh.version === choice.version) throw first
        // No cancel check here: nothing from outside (a cancel arrives as an event) can land between
        // the refresh resolving and this line, and the work checks its own signal first.
        say(YTDLP_TRYING_AGAIN)
        return work(fresh.tool)
      }
    }
  }
}
