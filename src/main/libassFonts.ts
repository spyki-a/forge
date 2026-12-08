import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { installedVersion, packRoot } from './assets/packs'
import { fontsDir } from './fontsDir'
import { FONT_EXT } from '@shared/media'

/**
 * The one fonts folder libass is handed for an export (docs/BETA.md R6).
 *
 * libass finds a face only at the TOP of the folder it is given (the folder
 * is not walked, EFFECTS.md §66). Until R6 that was always the app's own
 * folder (`fontsDir()`), which in a CI-built installer holds only the two
 * Noto faces, while the catalogue, the preview and the canvas bake read the
 * library pack under userData once it is installed: so an installed build
 * burned Pop's Anton, Bold centre's Bebas Neue and Paytone One in a fallback
 * face. Now, in order:
 *
 * 1. `FORGE_FONTS_DIR`, exactly as `fontsDir()` reads it (the tests);
 * 2. the app's own folder when `FORGE_ASSETS_DIR` is set: the catalogue then
 *    reads that folder, not the pack, and libass keeps the folder it had;
 * 3. the library pack's `fonts` folder, `<userData>/assets/library/fonts`,
 *    when the pack's receipt says it is installed AND the folder is there
 *    with at least one face at its top (`installPack` unpacks the archive's
 *    `fonts/` there, at the top; a damaged, empty folder would make every
 *    face fall back, where the app's own folder still has Noto);
 * 4. else the app's own folder, as before.
 *
 * The path is main's own: `packRoot()` is userData, and the rest is fixed.
 * Nothing here comes from the page or from a project file, so it does not
 * pass through `isLocalAbsolutePath` (docs/SECURITY.md §13 rule 1 is about
 * paths main is handed). It reaches ffmpeg through the render plan's
 * `escapeFilterPath` like the app folder always did.
 *
 * `fontsDir()` itself is not changed: the scan uses it to list the app's own
 * Noto faces, which must stay the app's folder.
 *
 * A failed read falls through to the app folder and logs nothing.
 */
export async function libassFontsDir(): Promise<string | undefined> {
  const override = process.env.FORGE_FONTS_DIR
  if (override) return override
  if (process.env.FORGE_ASSETS_DIR) return fontsDir()
  if ((await installedVersion('library')) !== null) {
    const packFonts = join(packRoot(), 'library', 'fonts')
    try {
      const names = await readdir(packFonts)
      if (names.some((name) => FONT_EXT.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase()))) return packFonts
    } catch {
      // not there: the app's own folder below
    }
  }
  return fontsDir()
}
