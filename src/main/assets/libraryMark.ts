import { isAbsolute, relative } from 'node:path'
import type { MediaAsset } from '../../shared/timeline'

type PathModule = { relative: typeof relative; isAbsolute: typeof isAbsolute }

/**
 * An older project's Library items, marked on open (docs/BETA.md R2 item 2).
 *
 * Main's 'assets:place' marks everything it places with `library` since the
 * beta's first day; a project saved before that has its stickers, props,
 * adjustment layers, colour cards and titles unmarked, with real sizes, and
 * the Director would cast them as shots. What they share is WHERE they are:
 * under the app's own folders — the asset library (`assetsRoot()`, and the
 * installed packs under userData/assets), the SVG rasters (userData/raster)
 * and the rendered stills (userData/titles). A clip sticker also carries a
 * `matte`, which only the catalogue sets. The person's own files are never
 * under those folders, so nothing of theirs is marked.
 *
 * `paths` is node's own module by default; a test passes `path.win32` to read
 * a Windows project on any machine (its `relative` ignores case, as Windows does).
 */
export function markLibraryAssets(
  assets: readonly MediaAsset[],
  roots: readonly string[],
  paths: PathModule = { relative, isAbsolute }
): MediaAsset[] {
  const under = (file: string): boolean =>
    roots.some((root) => {
      if (!root) return false
      const rel = paths.relative(root, file)
      return rel.length > 0 && !rel.startsWith('..') && !paths.isAbsolute(rel)
    })
  return assets.map((asset) =>
    asset.library === true || !(asset.matte || under(asset.path)) ? asset : { ...asset, library: true }
  )
}
