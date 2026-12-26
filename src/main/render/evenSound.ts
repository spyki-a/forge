import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isLocalAbsolutePath } from '@shared/localPath'
import { extOf } from '@shared/media'
import type { MediaAsset, Project } from '@shared/timeline'
import { CancelledError, runFfmpeg, type RunHandle } from '../ffmpeg/run'
import { withFile, type ReadAt, type WithFile } from './stillFacts'

/*
 * A sound that changes part way, from mono to stereo or from one rate to
 * another: MP3s joined end to end, most of all. ffmpeg builds an export's
 * whole graph anew at such a change, and every clip's sound with it. A later
 * clip on another track was silent in the file, and three seconds of the
 * joined file itself went; no option of ffmpeg's keeps the graph as it is
 * ("Changing audio frame properties on the fly is not supported"). So before
 * the export such a file is written out in one shape, and the plan is made
 * with the copy. The planner reads no file, so it is found here.
 *
 * No Electron import, so a test can use it. Nothing here writes a name to the
 * log.
 */

/** Files whose every frame says its own shape. Any other kind says it once, for the whole sound. */
const SAY_IT_EACH = new Set(['mp3', 'aac'])

/** The sounds of the project's clips that can change part way, each once. */
export function soundsToLookAt(project: Project): MediaAsset[] {
  const used = new Set(project.clips.filter((clip) => !clip.muted).map((clip) => clip.assetId))
  return project.assets.filter((asset) => asset.hasAudio && used.has(asset.id) && SAY_IT_EACH.has(extOf(asset.path)))
}

const KBITS = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
]
const MP3_RATES = [44100, 48000, 32000]

/** The bytes a frame's head takes, of either kind; an ID3 tag's is the longest looked at. */
const HEAD_BYTES = 10

/**
 * The shape an MP3's or an AAC's frame says it has, and its length in bytes,
 * or an ID3 tag's length with no shape. Null where neither begins.
 */
function headAt(b: Uint8Array, i: number): { shape: string | null; bytes: number } | null {
  if (b[i] === 0x49 && b[i + 1] === 0x44 && b[i + 2] === 0x33) {
    return { shape: null, bytes: 10 + ((b[i + 6] << 21) | (b[i + 7] << 14) | (b[i + 8] << 7) | b[i + 9]) }
  }
  if (b[i] !== 0xff) return null
  if ((b[i + 1] & 0xf6) === 0xf0) {
    const rate = (b[i + 2] >> 2) & 15
    const bytes = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5)
    return rate > 12 || bytes < 7 ? null : { shape: `aac ${rate} ${((b[i + 2] & 1) << 2) | (b[i + 3] >> 6)}`, bytes }
  }
  // Layer III only. The version: 3 is MPEG-1, 2 and 0 are the half and the quarter rates.
  if ((b[i + 1] & 0xe6) !== 0xe2) return null
  const version = (b[i + 1] >> 3) & 3
  const kbits = KBITS[version === 3 ? 0 : 1][b[i + 2] >> 4]
  const base = MP3_RATES[(b[i + 2] >> 2) & 3]
  if (version === 1 || !kbits || !base) return null
  const rate = version === 3 ? base : version === 2 ? base / 2 : base / 4
  return {
    shape: `mp3 ${rate} ${b[i + 3] >> 6 === 3 ? 1 : 2}`,
    bytes: Math.floor(((version === 3 ? 144 : 72) * kbits * 1000) / rate) + ((b[i + 2] >> 1) & 1)
  }
}

/** Read in pieces of this: an hour of MP3 is some 60 MB, looked through in a tenth of a second. */
const PIECE = 1 << 20

/** Whether a file's frames come in more than one shape. A frame counts when another begins where it ends, which a stray pair of bytes in a tag does not have. */
export async function changesPartWay(read: ReadAt, stopped: () => boolean = () => false): Promise<boolean> {
  let shape: string | null = null
  for (let place = 0; !stopped(); ) {
    const bytes = await read(place, PIECE)
    let i = 0
    while (i + HEAD_BYTES <= bytes.length) {
      const head = headAt(bytes, i)
      if (head && head.shape !== null) {
        const next = i + head.bytes
        // Its end is in the next piece, which then begins with it.
        if (next + HEAD_BYTES > bytes.length && i > 0) break
        if (!headAt(bytes, next)) {
          i++
          continue
        }
        if (shape !== null && head.shape !== shape) return true
        shape = head.shape
      }
      i += head?.bytes ?? 1
    }
    if (bytes.length < PIECE) return false
    place += i
  }
  return false
}

/**
 * The project with each such sound's copy in its place, and the copies made,
 * for whoever exports to remove. In `tempDir`, under names the launch sweep
 * knows (renderJob.ts `TEMPORARY`), uncoded, at the project's rate and in
 * stereo, which is what the plan makes of every sound first.
 *
 * A file that cannot be read or copied is exported as it is: an export is
 * never lost to this. A cancel is answered at once, a file on a drive that has
 * stopped answering or not, and leaves no copy behind.
 */
export function evenSounds(
  project: Project,
  tempDir: string,
  using: WithFile = withFile
): { promise: Promise<{ project: Project; made: string[] }>; cancel: () => void } {
  let cancelled = false
  let running: RunHandle | null = null
  const copies = new Map<string, string>()

  const work = async (): Promise<{ project: Project; made: string[] }> => {
    for (const { id, path } of soundsToLookAt(project)) {
      if (!isLocalAbsolutePath(path)) continue
      const changes = await using(path, (read) => changesPartWay(read, () => cancelled)).catch(() => false)
      if (changes) await mkdir(tempDir, { recursive: true }).catch(() => undefined)
      if (cancelled) throw new CancelledError()
      if (!changes) continue
      const copy = join(tempDir, `sound-${randomUUID()}.wav`)
      running = runFfmpeg({
        // `rf64`: a WAV's own sizes end at 4 GB, three hours of this.
        args: ['-i', path, '-map', '0:a:0', '-ar', String(project.settings.sampleRate), '-ac', '2', '-c:a', 'pcm_f32le', '-rf64', 'auto', copy],
        durationMs: null,
        outputPath: copy,
        onProgress: () => undefined
      })
      try {
        await running.promise
        copies.set(id, copy)
      } catch (err) {
        if (cancelled || err instanceof CancelledError) throw new CancelledError()
        // Not the error: ffmpeg's lines name the file.
        console.warn('[forge] a sound that changes part way could not be written out in one shape; it is exported as it is')
      } finally {
        running = null
      }
    }
    if (cancelled) throw new CancelledError()
    if (copies.size === 0) return { project, made: [] }
    return {
      project: { ...project, assets: project.assets.map((a) => (copies.has(a.id) ? { ...a, path: copies.get(a.id)! } : a)) },
      made: [...copies.values()]
    }
  }

  let stop: (err: Error) => void = () => undefined
  const promise = new Promise<{ project: Project; made: string[] }>((resolve, reject) => {
    stop = reject
    work().then(resolve, async (err: unknown) => {
      await removeSounds([...copies.values()])
      reject(err)
    })
  })
  return {
    promise,
    cancel: () => {
      cancelled = true
      // ffmpeg's own end is waited for: it removes the copy it was writing.
      if (running) running.cancel()
      else stop(new CancelledError())
    }
  }
}

/** The copies an export is done with. */
export async function removeSounds(made: readonly string[]): Promise<void> {
  await Promise.all(made.map((file) => rm(file, { force: true }).catch(() => undefined)))
}
