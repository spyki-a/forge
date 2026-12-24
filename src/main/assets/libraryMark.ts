import { isAbsolute, relative } from 'node:path'
import { dirNameOf, fileOf } from '../../shared/project/relink'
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
  return assets.map((asset) => (asset.library === true || !isTheApps(asset, roots, paths) ? asset : { ...asset, library: true }))
}

/** Is this one of the app's own files: marked so, or, in an older project, known by where it is? */
function isTheApps(asset: MediaAsset, roots: readonly string[], paths: PathModule): boolean {
  if (asset.library === true || asset.matte) return true
  return roots.some((root) => {
    if (!root) return false
    const rel = paths.relative(root, asset.path)
    return rel.length > 0 && !rel.startsWith('..') && !paths.isAbsolute(rel)
  })
}

/**
 * The folders to look in, by name, for a file of this project that is gone
 * (relink.ts `candidatePaths`): the folders its other files are in.
 *
 * For a person's own file, never the app's. The app's props are called
 * heart.png, camera.png and phone.png, so a project with one prop in it had a
 * person's missing heart.png "found" in the app's folder: the prop was drawn
 * in place of their photo, nothing said so, and the next Save wrote it over
 * the photo's path. One of the app's own files is looked for in all of them,
 * as before, but for the props it ships, which relink.ts looks for in this
 * copy's own folder only.
 */
export function searchFoldersOf(
  assets: readonly MediaAsset[],
  roots: readonly string[],
  paths: PathModule = { relative, isAbsolute }
): (asset: MediaAsset) => string[] {
  const foldersOf = (list: readonly MediaAsset[]): string[] => [
    // A converted still is known by the file it was made from, not by its copy in the cache.
    ...new Set(list.map((a) => dirNameOf(fileOf(a))).filter((d) => d.length > 0))
  ]
  const apps = new Set(assets.filter((a) => isTheApps(a, roots, paths)))
  const every = foldersOf(assets)
  const theirs = foldersOf(assets.filter((a) => !apps.has(a)))
  return (asset) => (apps.has(asset) ? every : theirs)
}
