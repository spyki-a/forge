import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CancelledError } from '../ffmpeg/run'
import { linkCacheKey } from '@shared/ingest/url'
import {
  LISTEN_BUSY,
  LISTEN_STAGING_PREFIX,
  heardTranscript,
  listenCancelRequest,
  listenRequest,
  listenSoundRequest,
  type HeardWords,
  type ListenProgress
} from '@shared/ingest/listen'
import type { Transcript } from '@shared/transcript'
import { downloadMedia } from './download'
import { urlCacheDir, withTool, type LinkRuns, type ToolSource } from './meta'

/**
 * "Transcribe with Whisper" for a link (the clip maker's lane 2, piece 3;
 * shared/ingest/listen.ts says what and why).
 *
 * One press, in order, each step only after the one before it:
 *
 *   1. THE GATE, before anything is fetched: the AI helper able to transcribe
 *      and the chosen speech model on this computer (`ready`). Nothing is
 *      downloaded for a press that could not be transcribed.
 *   2. THE SOUND: `downloadMedia` with the Audio kind's request (m4a, the
 *      whole video), into a staging folder of this press's own inside the
 *      link's cache folder (`userData/url/<linkKey>/.listen-XXXXXX`), so no
 *      file of the Audio kind's own downloads, and no caption track, is ever
 *      touched. Named by `outputStem`: the link's key, never its title.
 *   3. THE WORDS: the AI helper's transcription of that file (`transcribe`),
 *      with the project's Listen for words.
 *   4. The staging folder removed, sound and all, BEFORE the promise settles:
 *      when the words are made, when a step fails, and when it is cancelled.
 *
 * Cancel (`cancel`, or a quit through `LinkRuns.abortAll`) reaches whichever
 * step is running: the download's process group is killed and its partials
 * removed (download.ts), the transcription's signal is aborted (the helper
 * stops it). Either rejects as CancelledError, after the cleanup.
 *
 * One press at a time: a press for the SAME link supersedes the one running
 * (LinkRuns, as a second Get transcript does); a press for ANOTHER link while
 * one runs is refused with LISTEN_BUSY — two hours of sound downloading and
 * two transcriptions on one helper at once is never what was meant.
 */

export interface ListenDeps {
  /** yt-dlp: the link tool that keeps it fresh in the app (fresh.ts), the fake in a test. */
  findTool: ToolSource
  /** Rejects with the reason when the press could not be transcribed: run before anything is downloaded. */
  ready: (signal: AbortSignal) => Promise<void>
  /** The AI helper's transcription of one file. */
  transcribe: (
    request: { path: string; initialPrompt?: string },
    signal: AbortSignal,
    onProgress: (progress: number | null) => void
  ) => Promise<HeardWords>
  /** Each stage's progress, for the window. */
  onProgress: (update: ListenProgress) => void
  /** Where a link's cache folder is: `urlCacheDir` in the app. */
  dirFor?: (linkKey: string) => string
}

/** Remove what an earlier press of this link left (a quit mid-press): a live press of it is never running now (LinkRuns waited). */
async function sweepListen(dir: string): Promise<void> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return
  }
  await Promise.all(
    names
      .filter((name) => name.startsWith(LISTEN_STAGING_PREFIX))
      .map((name) => rm(join(dir, name), { recursive: true, force: true }).catch(() => undefined))
  )
}

/**
 * Remove every press's staging folder under every link's cache folder
 * (`root` is `userData/url`): run once when the app starts, before any press
 * can run, so the sound a quit mid-press left (or one Windows would not let go
 * of) does not sit there until that same link is pressed again. Only
 * `.listen-*` folders one level inside a link's folder are touched: caption
 * tracks and anything else stay.
 */
export async function sweepAllListen(root: string): Promise<void> {
  let links: string[]
  try {
    links = await readdir(root)
  } catch {
    return
  }
  await Promise.all(links.map((name) => sweepListen(join(root, name))))
}

export interface ListenHandler {
  /** The body of `ingest:listen`. */
  listen: (payload: unknown) => Promise<Transcript>
  /** The body of `ingest:listenCancel`. */
  cancel: (payload: unknown) => void
}

export function listenHandler(runs: LinkRuns, deps: ListenDeps): ListenHandler {
  const dirFor = deps.dirFor ?? urlCacheDir
  /** The link a press is running for, and which press it is. */
  let active: { linkKey: string; press: number } | null = null
  let presses = 0

  const listen = (payload: unknown): Promise<Transcript> => {
    const { link, initialPrompt } = listenRequest(payload)
    const linkKey = linkCacheKey(link)
    if (active && active.linkKey !== linkKey) return Promise.reject(new Error(LISTEN_BUSY))
    const press = ++presses
    active = { linkKey, press }
    const tell = (stage: ListenProgress['stage'], progress: number | null): void => deps.onProgress({ linkKey, stage, progress })

    const done = runs.run(`listen:${linkKey}`, async (signal) => {
      const stopped = (): void => {
        if (signal.aborted) throw new CancelledError()
      }
      // 1. The gate: nothing is fetched for a press that could not be transcribed.
      // A Stop while it is asked (the helper starting, the model's status) is a stop, not a failure.
      try {
        await deps.ready(signal)
      } catch (err) {
        stopped()
        throw err
      }
      stopped()
      // 2. The sound.
      tell('sound', null)
      let staging: string | null = null
      try {
        // The download is the yt-dlp run: with the app's link tool (fresh.ts) it may run once more with a newer copy,
        // into the same staging folder, which the failed run left empty (download.ts removes its partials).
        const sound = await withTool(deps.findTool, signal, async (tool) => {
          stopped()
          if (staging === null) {
            const dir = dirFor(linkKey)
            await mkdir(dir, { recursive: true })
            await sweepListen(dir)
            staging = await mkdtemp(join(dir, LISTEN_STAGING_PREFIX))
          }
          stopped()
          const download = downloadMedia(listenSoundRequest(link), tool, (progress) => tell('sound', progress), { destDir: staging })
          const onAbort = (): void => download.cancel()
          signal.addEventListener('abort', onAbort, { once: true })
          try {
            return (await download.promise).path
          } catch (err) {
            stopped()
            throw err
          } finally {
            signal.removeEventListener('abort', onAbort)
          }
        })
        stopped()
        // 3. The words.
        tell('words', null)
        let heard: HeardWords
        try {
          heard = await deps.transcribe({ path: sound, ...(initialPrompt ? { initialPrompt } : {}) }, signal, (progress) => tell('words', progress))
        } catch (err) {
          stopped()
          throw err
        }
        stopped()
        return heardTranscript(heard, linkKey)
      } finally {
        // 4. The sound goes, whatever the ending, before the press settles.
        // Retried: on Windows the helper may still hold the file open for a
        // moment after a Stop during the words (EBUSY/EPERM until it lets go);
        // whatever still stays is swept at the next start (sweepAllListen).
        if (staging !== null) await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => undefined)
      }
    })
    const release = (): void => {
      if (active?.press === press) active = null
    }
    done.then(release, release)
    return done
  }

  const cancel = (payload: unknown): void => {
    const asked = listenCancelRequest(payload)
    if (asked) runs.abort(`listen:${linkCacheKey(asked.link)}`)
  }

  return { listen, cancel }
}
