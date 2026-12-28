import type { MediaAsset } from '../timeline'
import { APP_PROPS_FOLDER, KIND_DIRS, RASTER_FOLDER } from './catalog'

/** Every folder name that says what a Library file is, and whether that is a sticker or a prop. */
const STICKER_BY_FOLDER = new Map<string, boolean>([
  [RASTER_FOLDER, true],
  [APP_PROPS_FOLDER, true],
  ...Object.entries(KIND_DIRS).flatMap(([kind, names]) =>
    names.map((name): [string, boolean] => [name, kind === 'sticker' || kind === 'prop'])
  )
])

/**
 * Whether a pool item is a sticker or a prop from the Library (fine-tuning
 * Round 10, 10.1 and 10.11): the things that are placed small and WHOLE.
 *
 * `library` alone does not say it: everything the app placed carries it, a
 * title's and a colour card's picture and a sound as well. A cut-out does
 * (its `matte`), and otherwise the folder does. Not a print, though one of a
 * film has a matte too: that is a person's own picture (cutout.ts). The
 * folder NEAREST the file decides, because a person's account may be called
 * `stickers` and the app's own folders are under it. Pictures and videos are
 * asked alike. Split on both separators: a project's path may be Windows's.
 */
export function isLibrarySticker(asset: Pick<MediaAsset, 'library' | 'kind' | 'matte' | 'path' | 'cutout'>): boolean {
  if (asset.library !== true || asset.kind === 'audio' || asset.cutout) return false
  if (asset.matte) return true
  const folders = asset.path.split(/[\\/]/).slice(0, -1)
  for (const folder of folders.reverse()) {
    const sticker = STICKER_BY_FOLDER.get(folder.toLowerCase())
    if (sticker !== undefined) return sticker
  }
  return false
}
