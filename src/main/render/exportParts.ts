import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join, posix, win32 } from 'node:path'
import { framesToSeconds } from '@shared/timeline'
import { INDEX_FIRST, bitrateForCrf, containerFor, encoderInfo, type EncodeSpec } from '@shared/render/encode'
import type { FrameRange } from '@shared/render/exportShape'
import { GLOBALS } from '@shared/render/plan'
import { CancelledError, runFfmpeg, type RunHandle } from '../ffmpeg/run'

/*
 * An export made in parts (shared/render/parts.ts says when, and where each
 * ends): the sound once and whole, the picture part by part, and then all of
 * it put into one file with nothing encoded again.
 *
 * The file is the one a single go makes, but for the encoder, which begins
 * anew at each part: every picture at the same time to the tick, the sound's
 * packets the same bytes, and what a player is told of the two the same
 * (measured for H.264, H.265 and ProRes, tests/integration/exportParts.int.test.ts).
 *
 * The sound comes first. It is the short run, and the one that needs every
 * clip that is heard on its command line: where that is too long for Windows,
 * the person knows in a second and not after the last part.
 *
 * No Electron import, so a test can use it.
 */

/** One run of the export's own: a half of it (`RenderRequest.only`), of a stretch or of all, into a file. */
export type PartRun = (
  half: { only: 'picture' | 'sound'; range?: FrameRange },
  to: string,
  onProgress: (progress: number, speed: string | null) => void
) => RunHandle

export interface InParts {
  parts: readonly FrameRange[]
  fps: number
  spec: EncodeSpec
  /** The picture's size, for what the disk must hold. */
  pixels: number
  /** The file it becomes: the export's own temporary. */
  target: string
  /** Where the halves and the parts stand while it is made; made here, and gone when this ends, however it does. */
  folder: string
  run: PartRun
  onProgress: (progress: number, speed: string | null) => void
  freeBytes?: (dir: string) => Promise<number | null>
}

/** A folder of parts in the temporaries folder, for the launch sweep (renderJob.ts `sweepTemporaries`). */
export const PARTS_FOLDER = /^parts-[0-9a-f-]{36}$/

/** The longest name of a file in it, with what stands in front. */
const LONGEST_NAME = '/0000.mov'.length

/**
 * Where the parts stand: beside the export's own temporary, on the disk that
 * holds the film in the end and under its name. In the temporaries folder when
 * that name is longer than a disk or the 2018 build on Windows takes, or when
 * the export has no temporary and writes the chosen file itself.
 */
export function partsFolder(part: string | null, tempDir: string, platform: NodeJS.Platform = process.platform): string {
  const beside = part === null ? null : `${part}s`
  const name = beside === null ? '' : (platform === 'win32' ? win32 : posix).basename(beside)
  if (beside !== null && name.length <= 255 && (platform !== 'win32' || beside.length + LONGEST_NAME <= 259)) return beside
  return join(tempDir, `parts-${randomUUID()}`)
}

/** What a disk has left for this person, in bytes, or null when it does not say. */
async function bytesFree(dir: string): Promise<number | null> {
  const disk = await statfs(dir).catch(() => null)
  return disk === null ? null : Number(disk.bavail) * Number(disk.bsize)
}

/** The disk's own refusal, asked for before it comes: the person reads what they would read then (errorText.ts PLAIN_DISK_FULL). */
const diskFull = (): Error => Object.assign(new Error('ENOSPC: no space left on device for the parts of an export'), { code: 'ENOSPC' })

/**
 * The least an export's file can be taken to be: an eighth of its usual size.
 * How large it comes out is the encoder's own affair, and a film of cards on a
 * still ground is small, so only an export that could not end well is refused
 * before it begins. ProRes takes about two bits for each pixel.
 */
export function leastBytes(spec: EncodeSpec, pixels: number, frames: number, fps: number): number {
  const kbps =
    encoderInfo(spec.encoder).family === 'prores' ? (pixels * 2 * fps) / 1000
    : spec.quality.mode === 'bitrate' ? spec.quality.kbps
    : bitrateForCrf(spec.quality.crf, pixels)
  return (kbps * 1000 * framesToSeconds(frames, fps)) / 8 / 8
}

/** The list's own name, and the sound's before its ending. */
const LIST = 'list.txt'
const SOUND = 'sound'

/**
 * The list ffmpeg's `concat` joins the parts by.
 *
 * `duration` is what makes the join exact. Without it a part is as long as its
 * file says it is, which is rounded up to a thousandth of a second: at eight
 * parts the last picture was 3.6 ms late and the film no longer 30 frames a
 * second. Counted from the edit's start, so the millionths do not add up.
 */
export function partsList(names: readonly string[], parts: readonly FrameRange[], fps: number): string {
  const at = (frame: number): number => Math.round(framesToSeconds(frame - parts[0].start, fps) * 1e6)
  return ['ffconcat version 1.0', ...names.flatMap((name, i) => [`file '${name}'`, `duration ${((at(parts[i].end) - at(parts[i].start)) / 1e6).toFixed(6)}`]), ''].join('\n')
}

/**
 * The run that puts it together, in the parts' own folder: the list and all it
 * names are bare names there. By a whole path `concat` looks for the parts
 * where the path's last `/` is, which a path of Windows' has none of, and drops
 * what follows a `?`, which a film's name on a Mac may have.
 *
 * `auto_convert` would put an H.264's headers in front of each key frame as
 * well as in the file's own place for them. libx264 writes the same headers
 * for every part, so its film is left as one go writes it; a computer's own
 * encoder is not known to, and keeps them.
 */
export function joinArgs(spec: EncodeSpec, target: string): string[] {
  const { family, hardware } = encoderInfo(spec.encoder)
  const ext = containerFor(spec.encoder, spec.container)
  return [
    ...GLOBALS,
    ...(hardware ? [] : ['-auto_convert', '0']), '-f', 'concat', '-i', LIST,
    '-i', `${SOUND}.${ext}`,
    '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy',
    ...(family === 'hevc' ? ['-tag:v', 'hvc1'] : []),
    ...INDEX_FIRST,
    '-f', ext,
    target
  ]
}

/** The bar's share of the sound and of the join: a hundredth or two of the time each, on a reel of a minute and on a talk of an hour. */
const SOUND_SHARE = 0.02
const JOIN_SHARE = 0.02

/**
 * Make it. The promise settles when the folder is gone, so an export that has
 * ended, in any way, leaves nothing of it: a cancel, a failure and a quit wait
 * for that (leaving.ts). A failure is the run's own, in ffmpeg's words, as in
 * one go.
 */
export function renderInParts(o: InParts): { promise: Promise<void>; cancel: () => void } {
  const { parts, fps, spec, folder, target } = o
  const free = o.freeBytes ?? bytesFree
  let cancelled = false
  let current: RunHandle | null = null
  const total = parts.reduce((sum, part) => sum + part.end - part.start, 0)

  /** One run, on its own stretch of the bar. */
  const make = async (start: (progress: InParts['onProgress']) => RunHandle, from: number, share: number): Promise<void> => {
    if (cancelled) throw new CancelledError()
    current = start((p, speed) => o.onProgress(from + p * share, speed))
    try {
      await current.promise
    } finally {
      current = null
    }
    if (cancelled) throw new CancelledError()
  }
  /** The disk is asked before each part: it has to hold what is written so far once more, for the join. */
  const roomFor = async (bytes: number): Promise<void> => {
    const left = await free(dirname(folder))
    if (cancelled) throw new CancelledError()
    if (left !== null && left < bytes) throw diskFull()
  }

  const work = async (): Promise<void> => {
    await mkdir(dirname(folder), { recursive: true })
    await roomFor(2 * leastBytes(spec, o.pixels, total, fps))
    await mkdir(folder)
    const ext = containerFor(spec.encoder, spec.container)
    const sound = join(folder, `${SOUND}.${ext}`)
    await make((progress) => o.run({ only: 'sound' }, sound, progress), 0, SOUND_SHARE)

    const names = parts.map((_, i) => `${String(i + 1).padStart(4, '0')}.${ext}`)
    let done = 0
    let written = (await stat(sound)).size
    for (const [i, range] of parts.entries()) {
      const file = join(folder, names[i])
      const share = (frames: number): number => (frames / total) * (1 - SOUND_SHARE - JOIN_SHARE)
      await make((progress) => o.run({ only: 'picture', range }, file, progress), SOUND_SHARE + share(done), share(range.end - range.start))
      done += range.end - range.start
      written += (await stat(file)).size
      await roomFor(written)
    }

    await writeFile(join(folder, LIST), partsList(names, parts, fps), 'utf8')
    const args = joinArgs(spec, target)
    const durationMs = Math.round(framesToSeconds(total, fps) * 1000)
    await make((progress) => runFfmpeg({ args, complete: true, durationMs, outputPath: target, cwd: folder, onProgress: progress }), 1 - JOIN_SHARE, JOIN_SHARE)
  }

  return {
    // A scanner that reads a part just as it goes holds it for a moment on Windows.
    promise: work().finally(() => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)),
    cancel: () => {
      cancelled = true
      current?.cancel()
    }
  }
}
