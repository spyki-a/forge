import type { ReactNode } from 'react'
import type { FontMeta } from '@shared/assets/catalog'
import { LOOK_FONT_NEEDS_LIBRARY, needsLibraryFont } from '@shared/captions/libraryFonts'
import { fontFamilies, useCatalog } from '../catalog'

/**
 * The one line under a caption look's choice when its font comes with the
 * asset library and is not here (shared/captions/libraryFonts.ts): words only,
 * no button. `families` are the look's; what the page can draw is the
 * catalogue's font families, which a pack install rescans, so the line goes
 * as soon as the library is installed. Nothing while the catalogue is unread.
 *
 * Drawn under the OUTPUT strip's caption looks (OutputStrip.tsx) and under
 * Best clips' captions choice (tools/BestClips.tsx), the two places a caption
 * look is chosen.
 */
export function LibraryFontLine({ families, className }: { families: readonly string[]; className: string }): ReactNode {
  const catalog = useCatalog((s) => s.catalog)
  const available = catalog ? fontFamilies(catalog).map((entry) => (entry.meta as FontMeta).family) : null
  if (!needsLibraryFont(families, available)) return null
  return (
    <p data-library-font-line="" className={className}>
      {LOOK_FONT_NEEDS_LIBRARY}
    </p>
  )
}
