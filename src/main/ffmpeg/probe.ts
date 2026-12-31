import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { stat } from 'node:fs/promises'
import type { MediaInfo } from '@shared/types'
import { extOf, kindForExt, uprightSize, type ProbedPicture } from '@shared/media'
import { mapLimit } from '@shared/mapLimit'
import type { FilmEnd } from '@shared/render/plan'
import { FFPROBE_PATH } from './paths'

interface FfprobeStream extends ProbedPicture {
  codec_type?: string
  codec_name?: string
  avg_frame_rate?: string
  duration?: string
  start_time?: string
  tags?: Record<string, string>
  /** `-show_streams` prints it: "1/15360" for ffmpeg's own mp4s, "1/90000" for MPEG-TS, "1/1000" for webm. */
  time_base?: string
  /** How its pictures come out of the decoder: "yuv420p", "yuv420p10le". */
  pix_fmt?: string
}

interface FfprobeOutput {
  streams?: FfprobeStream[]
  format?: { duration?: string; start_time?: string }
}

function parseFps(rate: string | undefined): number | null {
  if (!rate) return null
  const [num, den] = rate.split('/').map(Number)
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null
  const fps = num / den
  return fps > 0 ? Math.round(fps * 100) / 100 : null
}

function runProbe(path: string, timeout = 0, signal?: AbortSignal): Promise<FfprobeOutput> {
  return new Promise((resolve, reject) => {
    execFile(
      FFPROBE_PATH,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
      { maxBuffer: 8 * 1024 * 1024, windowsHide: true, timeout, killSignal: 'SIGKILL', signal },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr.trim() || err.message))
        try {
          resolve(JSON.parse(stdout) as FfprobeOutput)
        } catch {
          reject(new Error('ffprobe returned output that could not be parsed'))
        }
      }
    )
  })
}

/**
 * A stream's `time_base` as a fraction of positive whole numbers, or null when
 * it is missing or anything else. The unit the scene pass's `pts:` counts in
 * (shared/reframe/shots.ts), which keys.ts needs to put a cut on the export's
 * own frame (docs/EFFECTS.md §55).
 */
export function parseTimeBase(text: string | undefined): { num: number; den: number } | null {
  const m = /^(\d+)\/(\d+)$/.exec(text ?? '')
  if (!m) return null
  const num = Number(m[1])
  const den = Number(m[2])
  return Number.isSafeInteger(num) && Number.isSafeInteger(den) && num > 0 && den > 0 ? { num, den } : null
}

export async function probeFile(path: string): Promise<MediaInfo> {
  return (await probeWithClock(path)).info
}

/**
 * `probeFile`, and the video stream's time base beside it — what the reframe's
 * analysis records as `SubjectTrack.timeBase` (main/reframe/analyse.ts). One
 * ffprobe run: `-show_streams` already prints `time_base`.
 */
export async function probeWithClock(path: string): Promise<{ info: MediaInfo; timeBase: { num: number; den: number } | null }> {
  const ext = extOf(path)
  const kindFromExt = kindForExt(ext)
  if (!kindFromExt) throw new Error(`Unsupported file type: .${ext || '(none)'}`)

  const [fileStat, probe] = await Promise.all([stat(path), runProbe(path)])

  const streams = probe.streams ?? []
  const video = streams.find((s) => s.codec_type === 'video')
  const audio = streams.find((s) => s.codec_type === 'audio')

  const durationSeconds = Number(probe.format?.duration ?? video?.duration ?? audio?.duration)
  const durationMs =
    Number.isFinite(durationSeconds) && durationSeconds > 0 ? Math.round(durationSeconds * 1000) : null

  /*
   * The size the frames ARRIVE at, not the coded size: a phone clip's display
   * matrix turns it on decode, so a 640×360 stream with a 90° matrix is
   * 360×640 to the render, the preview and every layout decision
   * (`uprightSize`, docs/CLIPS.md §3.1). A JPEG's EXIF orientation is not
   * here — ffmpeg ignores it — and is turned at import instead (imports.ts).
   */
  const upright = uprightSize(video)

  // A still image probes as a single video stream; trust the extension for kind.
  const info: MediaInfo = {
    path,
    name: basename(path),
    size: fileStat.size,
    kind: kindFromExt,
    durationMs: kindFromExt === 'image' ? null : durationMs,
    width: upright.width,
    height: upright.height,
    rotation: upright.rotation,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    fps: kindFromExt === 'image' ? null : parseFps(video?.avg_frame_rate)
  }
  return { info, timeBase: parseTimeBase(video?.time_base) }
}

/**
 * A film's pictures: how large they arrive, and the seconds the last of them
 * begins and ends, counted as `-ss` counts. A file is as long as its longest
 * stream, and the bundled ffmpeg does not fail when it is opened past the last
 * picture for a frame that is to stay: it crashes. Null where the file does not
 * say (a Matroska file says it in a tag). Null altogether: no pictures in it.
 */
export async function probePictures(path: string): Promise<{ width: number; height: number; last: number | null; ends: number | null } | null> {
  const { streams, format } = await runProbe(path)
  const video = streams?.find((s) => s.codec_type === 'video')
  const { width, height } = uprightSize(video)
  if (!width || !height) return null
  const [h, m, s] = (video?.tags?.DURATION ?? '').split(':').map(Number)
  const long = Number(video?.duration ?? h * 3600 + m * 60 + s)
  const late = Number(video?.start_time ?? 0) - Number(format?.start_time ?? 0)
  const ends = long + (Number.isFinite(late) ? late : 0)
  if (!Number.isFinite(ends) || ends <= 0) return { width, height, last: null, ends: null }
  return { width, height, last: Math.max(0, ends - 1 / (parseFps(video?.avg_frame_rate) ?? 25)), ends }
}

/** Seconds before a film's end from which its packets are read. ffprobe goes back to the key frame before, but in a file with no index on to the next. */
const END_SECONDS = 1
const END_SECONDS_UNINDEXED = 15
/** How far before the last picture the key frame lies that a film with no index is opened on: opened nearer, a decoder may hand on none. */
const KEY_BEFORE_SECONDS = 0.2
/** A file on a drive that does not answer is let go, and the export is made as if nothing had been asked. */
const END_TIMEOUT_MS = 15_000

/** The times of a film's packets from a place on, in its own clock, and whether each is a key frame's. Those the file says are never shown are left out. */
function packetsFrom(path: string, place: string, limit: number, signal?: AbortSignal): Promise<{ pts: number; dts: number; key: boolean }[]> {
  // Not as JSON: an hour of a film with no index is asked for whole, and that is 22 MB of it, where this is 3.
  const asked = ['-v', 'error', '-select_streams', 'V:0', '-show_entries', 'packet=pts_time,dts_time,size,flags', '-of', 'csv=p=0', '-read_intervals', place, path]
  // An AVI has one of a few bytes for each picture that was dropped: there is none in it.
  const least = extOf(path) === 'avi' ? 9 : 0
  return new Promise((resolve, reject) => {
    execFile(FFPROBE_PATH, asked, { maxBuffer: 32 * 1024 * 1024, windowsHide: true, timeout: limit, killSignal: 'SIGKILL', signal }, (err, stdout) => {
      if (err) return reject(new Error('ffprobe could not read the packets'))
      resolve(
        stdout.split(/\r?\n/).flatMap((line) => {
          const [pts, dts, size, flags = ''] = line.split(',')
          const [shown, decoded] = [parseFloat(pts), parseFloat(dts)]
          // An old AVI has only the time its packets are decoded at.
          const at = Number.isFinite(shown) ? shown : decoded
          return !Number.isFinite(at) || Number(size) < least || flags.includes('D') ? [] : [{ pts: at, dts: Number.isFinite(decoded) ? decoded : at, key: flags.startsWith('K') }]
        })
      )
    })
  })
}

/**
 * When a film's last picture begins, in the seconds `-ss` counts in, by the
 * packets themselves: what a file says of its length takes in how long that
 * one stays, and is not always there. For a film with no index also the key
 * frame to open it on, by the time it is decoded at: that is what a seek goes
 * by. Null when there is no picture to read.
 *
 * `signal` lets go of the file: what it stopped is over at once, also when the
 * app is quit, where the limit's own timer goes with the app.
 */
export async function probeFilmEnd(path: string, unindexed = false, signal?: AbortSignal, limit = END_TIMEOUT_MS): Promise<FilmEnd | null> {
  const { format } = await runProbe(path, limit, signal)
  const starts = Number(format?.start_time ?? 0) || 0
  const from = starts + (Number(format?.duration ?? 0) || 0) - (unindexed ? END_SECONDS_UNINDEXED : END_SECONDS)
  // From the front when the end says nothing: a length can be wrong, and a key frame far back.
  for (const place of from > starts ? [`${from.toFixed(3)}%`, '0%'] : ['0%']) {
    const packets = await packetsFrom(path, place, limit, signal)
    if (packets.length === 0) continue
    const last = packets.reduce((most, { pts }) => Math.max(most, pts), -Infinity)
    const key = packets.reduce((most, { key, dts }) => (key && dts < last - KEY_BEFORE_SECONDS ? Math.max(most, dts) : most), -Infinity)
    if (!unindexed) return { last: Math.max(0, last - starts) }
    // None in the whole film: it is opened at its front.
    if (key > -Infinity || place === '0%') return { last: Math.max(0, last - starts), key: Math.max(0, key - starts) }
  }
  return null
}

/** The name of a film's pixel format, or undefined when the file does not say one. */
export async function probePixelFormat(path: string, signal?: AbortSignal): Promise<string | undefined> {
  return (await runProbe(path, END_TIMEOUT_MS, signal)).streams?.find((s) => s.codec_type === 'video')?.pix_fmt
}

/** How many ffprobes an import runs at once (POLISH.md Round 6 item 5): a drop of 300 files started 300 together. */
export const PROBE_LIMIT = 8

/** Every path probed, PROBE_LIMIT at a time, the answers in the paths' order. `probeOne` is what a test hands in. */
export async function probeMany(
  paths: string[],
  probeOne: (path: string) => Promise<MediaInfo> = probeFile
): Promise<{ ok: MediaInfo[]; failed: { path: string; error: string }[] }> {
  const results = await mapLimit(paths, PROBE_LIMIT, (path) => probeOne(path))
  const ok: MediaInfo[] = []
  const failed: { path: string; error: string }[] = []
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') ok.push(result.value)
    else failed.push({ path: paths[i], error: String(result.reason?.message ?? result.reason) })
  })
  return { ok, failed }
}
