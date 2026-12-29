import { PLAIN_FILE_UNREADABLE } from '@shared/errorText'
import { VIDEO_CUTS_LONGEST_SECONDS, cutsAmong, videoCutsCancelRequest, videoCutsRequest, type VideoCutsProgress, type VideoLook } from '@shared/videoCuts'
import { fileKey } from './assets'
import { probePictures } from './ffmpeg/probe'
import { CancelledError } from './ffmpeg/run'
import { findShots } from './ffmpeg/shots'

/**
 * Where a video has cuts of its own, and where its picture ends
 * (shared/videoCuts.ts is the contract, and what is a cut). ffmpeg alone, once
 * through the file, in this process: 27 s of 4K took 9 s. What was found is
 * kept for as long as the app is open, and nowhere on the disk; a file that
 * was written again is looked through again.
 */
export interface VideoCuts {
  /** `videoCuts:find`. */
  find(payload: unknown): Promise<VideoLook>
  /** `videoCuts:cancel`. */
  cancel(payload: unknown): void
  /** Stops them all: a quit, or a page that is gone. */
  stop(): void
}

/** In ms, or null: a file that does not say it is not refused for that. */
const pictureEnds = async (path: string): Promise<number | null> => {
  const ends = (await probePictures(path).catch(() => null))?.ends ?? null
  return ends === null ? null : ends * 1000
}

export function createVideoCuts({ onProgress, look = findShots, ends = pictureEnds }: { onProgress: (update: VideoCutsProgress) => void; look?: typeof findShots; ends?: typeof pictureEnds }): VideoCuts {
  const running = new Map<string, AbortController>()
  const found = new Map<string, VideoLook>()
  const end = (id: string): void => {
    running.get(id)?.abort()
    running.delete(id)
  }

  return {
    async find(payload) {
      const { id, path, durationMs, fps } = videoCutsRequest(payload)
      end(id)
      const job = new AbortController()
      running.set(id, job)
      try {
        const key = `${await fileKey(path)} ${path}`
        if (job.signal.aborted) throw new CancelledError()
        const had = found.get(key)
        if (had) return had
        const long = durationMs > VIDEO_CUTS_LONGEST_SECONDS * 1000
        const { cuts } = long ? { cuts: [] } : await look({ path, durationMs, fps, signal: job.signal, onProgress: (done) => onProgress({ id, done }) })
        const is = { cuts: cutsAmong(cuts.map((cut) => cut.ms)), ends: await ends(path) }
        if (job.signal.aborted) throw new CancelledError()
        found.set(key, is)
        return is
      } catch {
        // What ffmpeg says holds the file's name: nobody is told more than that it could not be read.
        throw job.signal.aborted ? new CancelledError() : new Error(PLAIN_FILE_UNREADABLE)
      } finally {
        if (running.get(id) === job) running.delete(id)
      }
    },
    cancel: (payload) => end(videoCutsCancelRequest(payload)),
    stop: () => [...running.keys()].forEach(end)
  }
}
