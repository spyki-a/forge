import type { WordRun } from './ingest/captions'
import type { MediaAsset } from './timeline'
import type { Transcript } from './transcript'

/**
 * The URL tile's source when it is the person's OWN video (the clip maker's
 * lane 2, piece 2; the user, 2026-11-27: "add the upolad button too beside the
 * get download wection for the user video"): a file chosen with Choose and
 * imported into the project as the Upload tile imports one, so it is an
 * ordinary asset of the project, saved with it.
 *
 * Pure: no `window`, no clock, no `node:`. The store holds the record
 * (`TileFile`, session state like the link's `urlSource`: not in the project,
 * no undo, never dirty); this file holds what a test can check without it.
 *
 * THE KEY. Best clips' answers and a card's record are keyed on the source
 * (`BestClipsAsked.linkKey`, `cardKey`). A link's key is `linkCacheKey`'s,
 * kept exactly as it was; a file's is `file:<assetId>`. A link's key is only
 * ever letters, digits, `-` and `_` (`linkCacheKey` cleans everything else to
 * `-`), so the colon keeps the two apart and no file's key can be a link's.
 */

const FILE_KEY_PREFIX = 'file:'

/** The source key of a file of the project. */
export function fileSourceKey(assetId: string): string {
  return `${FILE_KEY_PREFIX}${assetId}`
}

/** The asset a file's source key names, or null for a link's key. */
export function fileOfSourceKey(key: string): string | null {
  return key.startsWith(FILE_KEY_PREFIX) ? key.slice(FILE_KEY_PREFIX.length) : null
}

/**
 * Why a file cannot be the tile's source, or null when it can: a picture has
 * no words to clip, and nor has a video with no sound (the probe found no
 * audio stream). Choose refuses either with the words said, and imports
 * nothing for it.
 */
export function tileSourceRefusal(asset: Pick<MediaAsset, 'kind' | 'hasAudio'>): string | null {
  if (asset.kind === 'image') return CHOOSE_NOT_A_PICTURE
  if (asset.kind === 'video' && asset.hasAudio === false) return CHOOSE_NO_SOUND
  return null
}

/** Whether a file of the project can be the tile's source: a video with sound, or a sound. */
export function canBeTileSource(asset: Pick<MediaAsset, 'kind' | 'hasAudio'>): boolean {
  return tileSourceRefusal(asset) === null
}

/**
 * A run of the file's words as a stretch of the file, in ms on the file's own
 * clock: the run's first word's start to its last word's end, exactly as the
 * Transcript tile's Cut to these words reads a run (nothing is added either
 * side: nothing is downloaded, so there is no head to pad). Null for a run
 * outside the words.
 */
export function fileRunStretch(t: Pick<Transcript, 'words'>, run: WordRun): { startMs: number; endMs: number } | null {
  const first = t.words[run.from]
  const last = t.words[run.to]
  if (!first || !last || run.to < run.from || last.endMs <= first.startMs) return null
  return { startMs: first.startMs, endMs: last.endMs }
}

/** Choose refused a picture (or a file already in the project that is one): nothing was imported for it. */
export const CHOOSE_NOT_A_PICTURE = 'Choose a video or a sound file: a picture has no words to clip.'

/** Choose refused a video with no sound in it: nothing was imported for it. */
export const CHOOSE_NO_SOUND = 'That video has no sound, so it has no words to clip.'

/** Clip it on a file's words found the run outside the file (its words made over a longer file): nothing placed. */
export const FILE_STRETCH_OUTSIDE = 'Those words are not in this file, so nothing was placed.'
