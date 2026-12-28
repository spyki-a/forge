import { spawn, type ChildProcess } from 'node:child_process'
import { PLAIN_FILE_UNREADABLE } from '@shared/errorText'
import { levelMeter, levelsCancelRequest, levelsRequest } from '@shared/levels'
import { CancelledError } from './ffmpeg/run'
import { FFMPEG_PATH } from './ffmpeg/paths'

/**
 * How loud the sound of a file is all through it (shared/levels.ts is the
 * contract, and what is concluded from it). The waveform's peaks are too
 * coarse for this: at most 4000 for a whole file, 150 ms each in one of ten
 * minutes.
 *
 * Counted as it comes, so nothing of the sound is held. A talk of 96 s took a
 * quarter of a second.
 */
export interface Levels {
  /** `levels:read`. */
  read(payload: unknown): Promise<Uint8Array>
  /** `levels:cancel`. */
  cancel(payload: unknown): void
  /** Stops them all: a quit, or a page that is gone. */
  stop(): void
}

const RATE = 16000

export function createLevels(): Levels {
  const running = new Map<string, ChildProcess>()
  const end = (id: string): void => {
    running.get(id)?.kill('SIGKILL')
    running.delete(id)
  }

  return {
    async read(payload) {
      const { id, path } = levelsRequest(payload)
      end(id)
      return await new Promise((resolve, reject) => {
        const child = spawn(
          FFMPEG_PATH,
          [
            '-hide_banner', '-nostdin', '-loglevel', 'error',
            '-i', path,
            // The sound the export plays, or none.
            '-map', '0:a:0?',
            /*
             * On the file's own clock, as the export lays it (render/plan.ts):
             * a sound that starts late or has a hole would come early otherwise.
             * And without what is under a voice: a room's hum was as loud as the
             * end of a word.
             */
            '-af', `aresample=${RATE}:async=1:min_hard_comp=0.03:first_pts=0,highpass=f=120`,
            '-ac', '1', '-f', 's16le', 'pipe:1'
          ],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
        )
        running.set(id, child)
        const meter = levelMeter(RATE)
        /** A sample is two bytes, and a piece may end between them. */
        let left: Buffer = Buffer.alloc(0)
        child.stdout.on('data', (piece: Buffer) => {
          const bytes = left.length > 0 ? Buffer.concat([left, piece]) : piece
          const whole = bytes.length - (bytes.length % 2)
          meter.hear(new Int16Array(Uint8Array.prototype.slice.call(bytes, 0, whole).buffer))
          left = bytes.subarray(whole)
        })
        let words = ''
        child.stderr.setEncoding('utf8').on('data', (more: string) => { words = (words + more).slice(-2000) })
        // What ffmpeg says holds the file's name: nobody is told more than that it could not be read.
        child.on('error', () => reject(new Error(PLAIN_FILE_UNREADABLE)))
        child.on('close', (code) => {
          if (running.get(id) !== child) return reject(new CancelledError())
          running.delete(id)
          if (code === 0 || /does not contain any stream/i.test(words)) resolve(meter.levels())
          else reject(new Error(PLAIN_FILE_UNREADABLE))
        })
      })
    },
    cancel: (payload) => end(levelsCancelRequest(payload)),
    stop: () => [...running.keys()].forEach(end)
  }
}
