import { NOT_A_LOCAL_FILE, isLocalAbsolutePath } from './localPath'

/**
 * Where a video has cuts of its own, so that no piece of a reel holds one. A
 * cut in the middle of a piece is seen as one that missed the beat. And where
 * its picture ends, so that no piece shows what is behind it. It is looked for
 * in main (main/videoCuts.ts), with ffmpeg alone.
 */
export const VIDEO_CUTS_CHANNELS = {
  /** VideoCutsRequest → VideoLook. Rejects with `Cancelled` after its stop. */
  find: 'videoCuts:find',
  /** { id } → nothing. */
  cancel: 'videoCuts:cancel',
  /** VideoCutsProgress, while one is looked through. */
  progress: 'videoCuts:progress'
} as const

/** A longer video counts as one take and is not looked through: it would take minutes. */
export const VIDEO_CUTS_LONGEST_SECONDS = 180

/** What is known of a video once it was looked through, in ms of the file. */
export interface VideoLook {
  /** Where another shot of it begins. */
  cuts: number[]
  /**
   * Where its picture ends, when the file says so. A file is as long as its
   * longest stream, and in a short clip that is often the sound: behind the
   * picture's end an export shows black.
   */
  ends: number | null
}

/** So many frames of a video there is a picture for, by what is known of it: all of them where nothing is. */
export const picturedFrames = ({ durationFrames }: { durationFrames: number }, ends: number | null | undefined, fps: number): number =>
  ends === null || ends === undefined ? durationFrames : Math.min(durationFrames, Math.floor((ends / 1000) * fps + 1e-6))

export interface VideoCutsRequest {
  id: string
  path: string
  durationMs: number
  fps: number
}

export interface VideoCutsProgress {
  id: string
  /** 0 to 1. */
  done: number
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 100
const isAbove = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

/** Checked where it crosses into main. No refusal repeats what was sent: it would put a person's file name in the log. */
export function videoCutsRequest(payload: unknown): VideoCutsRequest {
  const { id, path, durationMs, fps } = (payload ?? {}) as Record<string, unknown>
  if (!isId(id)) throw new Error('Looking through a video expects an id')
  if (typeof path !== 'string') throw new Error('Looking through a video expects a file')
  if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)
  if (!isAbove(durationMs) || !isAbove(fps)) throw new Error('Looking through a video expects its length and its rate')
  return { id, path, durationMs, fps }
}

export function videoCutsCancelRequest(payload: unknown): string {
  const { id } = (payload ?? {}) as { id?: unknown }
  if (!isId(id)) throw new Error('Stopping to look through a video expects its id')
  return id
}

/** Two marks as near as this, in ms, are light that comes and goes: a flash is one where it begins and one where it ends. */
const LIGHT_MS = 200
/** More marks than this in one video are a dance floor, and no edit: none of them is trusted. */
const MOST_CUTS = 120

/**
 * The cuts among the marks ffmpeg makes where a picture is another than the
 * one before it. A flash makes two of them, so marks close together are all
 * light. A cut in the middle of flashes is lost with them: one piece that
 * holds a cut is seen less than a video chopped up by its light.
 */
export function cutsAmong(marks: readonly number[]): number[] {
  const all = [...marks].sort((a, b) => a - b)
  // ffmpeg tells a time to six places: at 30 frames a second six frames are 200.001 ms now and then.
  const near = (a: number | undefined, b: number | undefined): boolean => a !== undefined && b !== undefined && b - a <= LIGHT_MS + 0.5
  const alone = all.filter((ms, i) => !near(all[i - 1], ms) && !near(ms, all[i + 1]))
  return alone.length > MOST_CUTS ? [] : alone
}
