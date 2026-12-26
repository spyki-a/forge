import { looksOffline } from '@shared/ingest/fresh'

/**
 * yt-dlp started, ran, and exited with an error: the one kind of failure a
 * newer yt-dlp may cure (src/main/ingest/fresh.ts). Thrown where a run's
 * exit code is not 0 (download.ts, meta.ts), with the same message those
 * places always threw, so the screen shows the same words.
 *
 * Its `name` stays "Error" on purpose: an error crossing the IPC is shown as
 * `<name>: <message>`, and a new name would change what the person reads.
 * Not this: a cancel (CancelledError), a run that could not start ("Could not
 * start yt-dlp"), a time bound (LinkTimeoutError), a run that exited 0 but
 * left no file, or a refusal the app makes before starting it.
 */
export class YtDlpExitError extends Error {
  /** The network was away, as yt-dlp said: a newer yt-dlp would fail the same way. */
  readonly offline: boolean
  /** A newer copy was wanted and could not be had (fresh.ts): the one that failed may only be too old. */
  newestMissed = false

  constructor(message: string, stderr: readonly string[]) {
    super(message)
    this.offline = looksOffline(stderr)
  }
}
