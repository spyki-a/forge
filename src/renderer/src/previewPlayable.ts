import type { MediaAsset } from '@shared/timeline'

/**
 * A video the preview cannot show (fine-tuning Round 6, item 1).
 *
 * A file can import (ffprobe reads it) and still be one this computer's
 * Chromium cannot decode: a ProRes or DNxHD .mov, an MPEG-2 .mpg, a .wmv, a
 * 10-bit 4:2:2 camera file. Its `<video>` then errors, or plays its sound with
 * no picture (`videoWidth` 0, no error at all), and the preview was black and
 * the pool's thumbnail empty, with nothing saying why. Only the element knows,
 * so this reads only the element's own two signals: no codec list, no guess,
 * and nothing about whether the file will export (the bundled ffmpeg decodes
 * far more than Chromium does).
 *
 * The mark is the store's (`unplayable`), session only: it is this computer's
 * decoder, so it is never saved into the project or its undo history. It is
 * keyed by the asset's id AND path, so a relink (a new path) drops it, and it
 * is never set for an offline file, which says "Media offline" instead.
 * A file that went missing in the session errors like one the decoder
 * refuses, so the store marks only a file that is there and readable: it asks
 * the probe first, once per file per session, one probe at a time.
 *
 * No DOM types here: the tests have none, so the elements are anything
 * element-like (tests/renderer/previewPlayable.test.ts).
 */

/** The preview's card for a marked clip, drawn on the canvas like "Media offline" (not DOM text). */
export const CANNOT_PREVIEW = 'Cannot preview this video'
/** The pool thumbnail's badge for a marked file (also Choose from media's, which shows the same thumbnail). */
export const NO_PREVIEW = 'No preview'

/** What of a `<video>` the decision reads. */
export interface VideoLike {
  dataset: { forgePlain?: string }
  error: { code: number } | null
  videoWidth: number
}

/** What of a `<video>` the preview's card reads. */
export interface PictureLike {
  readyState: number
  videoWidth: number
}

/** What of a `<video>` the load needs: its events, and the attributes the plain retry changes. */
export interface LoadingVideo extends VideoLike {
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void
  removeAttribute(name: string): void
  src: string
}

/** The mark's key: a relink changes the path, and so drops the mark. */
export function unplayableKey(asset: Pick<MediaAsset, 'id' | 'path'>): string {
  return `${asset.id}|${asset.path}`
}

/** MediaError's codes for a file the decoder refused (3, DECODE) or a source it does not support (4, SRC_NOT_SUPPORTED). */
const REFUSED = new Set([3, 4])

/**
 * Whether this event marks the file as one the preview cannot show.
 *
 * - 'error': only once the plain retry is spent (`data-forge-plain="1"`; the
 *   first error may be the CORS load's, and the retry loads it plainly), and
 *   only for a refused decode or source (codes 3 and 4): an abort (1) or a
 *   network error (2) says nothing about the file.
 * - 'loadedmetadata': the element has the file's size, and there is no
 *   picture in it (`videoWidth` 0) though the probe saw one: the sound plays,
 *   the picture never will. Never on 'loadstart', before any size is known.
 *
 * Never for a file with no picture stream (a sound in an .mp4), and never for
 * an offline one.
 */
export function marksUnplayable(
  event: 'error' | 'loadedmetadata',
  element: VideoLike,
  asset: Pick<MediaAsset, 'hasVideo' | 'offline'>
): boolean {
  if (asset.offline || !asset.hasVideo) return false
  if (event === 'error') return element.dataset.forgePlain === '1' && element.error !== null && REFUSED.has(element.error.code)
  return element.videoWidth === 0
}

/** The element is showing a picture: decoded far enough to draw (HAVE_CURRENT_DATA) and with a size. */
export function showsPicture(element: PictureLike): boolean {
  return element.readyState >= 2 && element.videoWidth > 0
}

/** The preview's card covers a clip only while it is marked AND its element shows no picture: one that plays is never covered. */
export function coversClip(marked: boolean, element: PictureLike): boolean {
  return marked && !showsPicture(element)
}

/**
 * Load again without CORS if the CORS load fails.
 *
 * Asking for CORS is what lets the GPU grade read the picture, but if the
 * request is ever refused the element loads nothing at all — and a preview that
 * is entirely black while the audio plays is far worse than a preview that
 * cannot show a grade. So the picture always wins: on failure the element
 * re-loads plainly and the grade quietly stops previewing for that clip.
 *
 * (Moved here from Preview.tsx unchanged, so the order against `watchVideo`'s
 * own listener is one file's business and can be tested.)
 */
export function withoutCorsOnError(element: Pick<LoadingVideo, 'addEventListener' | 'removeAttribute' | 'dataset' | 'src'>, url: string): void {
  element.addEventListener(
    'error',
    () => {
      if (element.dataset.forgePlain === '1') return
      element.dataset.forgePlain = '1'
      element.removeAttribute('crossorigin')
      element.src = url
    },
    { once: true }
  )
}

/**
 * The preview's own `<video>` for a clip: the plain retry, and the two
 * signals watched. The watch is registered FIRST, so on the first error it
 * reads the element before the retry marks the retry as spent: that error
 * never marks. `mark` is called at most once per signal that marks.
 */
export function watchVideo(element: LoadingVideo, url: string, asset: Pick<MediaAsset, 'hasVideo' | 'offline'>, mark: () => void): void {
  element.addEventListener('error', () => {
    if (marksUnplayable('error', element, asset)) mark()
  })
  element.addEventListener('loadedmetadata', () => {
    if (marksUnplayable('loadedmetadata', element, asset)) mark()
  })
  withoutCorsOnError(element, url)
}
