import { PACK_FONTS } from '../assets/packFonts'
import { fontFamilyFromFilename } from '../assets/catalog'
import { choiceEffect, type CardCaptions } from '../bestclips/captionChoice'
import { lookStyles } from './looks'
import { resolveStyle, type StyleOverrides } from './style'

/**
 * One line when a caption look's font comes with the asset library and is not
 * here (the owner, 2026-12-09; docs/PRODUCT.md 4.21, §7 item 8).
 *
 * The presets' families (Pop's and Kinetic's Anton, Clean's Montserrat, Bold
 * centre's Bebas Neue) and the families looks 2 and 3 walk through (Anton,
 * Paytone One, Bebas Neue: looks.ts LOOK_FAMILIES) are files of the asset
 * library pack (assets/packFonts.ts), not of the installer, whose only fonts are
 * the app's own (assets/catalog.ts `APP_FONT_FILES`, Anton among them;
 * docs/PACKAGING.md, "The asset library is NOT in a CI-built installer").
 * Without the pack the preview and the canvas bake find no file for the family
 * (the catalogue has none) and libass is handed the app's own folder
 * (main/libassFonts.ts), so every route draws some other face, and until now
 * nothing said so.
 *
 * WHICH other face is not named: the preview and the canvas fall back to the
 * page's own sans-serif, and libass to whatever its font provider picks
 * (Helvetica on the development Mac, measured: looks.ts LOOK_FAMILIES' note);
 * no document records the same face on Windows, so the line says "another font".
 *
 * "MAY use": a computer that has the face installed as a system font draws it
 * anyway. The page registers faces only for the catalogue's files (renderer
 * catalog.ts), so CSS and the canvas find a family by name among the system's
 * fonts, and libass's provider is the system's too; the page cannot tell
 * (document.fonts.check answers true for any name: catalog.ts). So the line
 * does not promise the other font, only warns of it (the critics, 2026-12-09).
 *
 * Read from the state the page already has: the catalogue's font families
 * (renderer catalog.ts `useCatalog`), which a pack install rescans
 * (renderer packs.ts `rescanCatalog`), so the line goes as soon as the library
 * is in. No channel of its own.
 */
export const LOOK_FONT_NEEDS_LIBRARY = 'This look’s font comes with the asset library. Until you get it, captions may use another font.'

/**
 * The font picker's line when the catalogue holds no font but the app's own
 * few (renderer FontPicker.tsx, fine-tuning Round 5, item 5): the picker then
 * lists only those and the default face, and nothing said why. Worded as the
 * transitions' own line (transitions/builtIn.ts, "More transitions come with
 * the asset library.").
 */
export const FONTS_WITH_LIBRARY = 'More fonts come with the asset library.'

const key = (family: string): string => family.trim().toLowerCase()

/** The families the asset library pack carries, by the name the catalogue gives each file (catalog.ts `fontFamilyFromFilename`). */
export const LIBRARY_PACK_FAMILIES: readonly string[] = Object.freeze([...new Set(PACK_FONTS.map((font) => fontFamilyFromFilename(font.file)))])

const IN_PACK = new Set(LIBRARY_PACK_FAMILIES.map(key))

/** Every family a caption track in `style` with `looks` (absent, 'smart2' or 'smart3') draws its words in, each once. */
export function lookFamilies(style: Parameters<typeof lookStyles>[0], looks: unknown): string[] {
  return [...new Set(lookStyles(style, looks).map((look) => look.fontFamily))]
}

/**
 * Whether the line is true: some family of the look comes with the asset
 * library and is not among the families the page can draw (`available`, the
 * catalogue's). Null `available` is a catalogue not read yet (or not readable):
 * nothing is known, so nothing is said. A family the library does not carry
 * is not this line's (getting the library would not bring it): that includes
 * every family the system draws by name (Arial and the rest, catalog.ts
 * SYSTEM_FONT_FAMILIES), which no pack carries (packFonts.ts).
 */
export function needsLibraryFont(families: readonly string[], available: readonly string[] | null): boolean {
  if (available === null) return false
  const have = new Set(available.map(key))
  return families.some((family) => IN_PACK.has(key(family)) && !have.has(key(family)))
}

/**
 * The families Best clips' captions choice would draw, as Clip it's step 4
 * would write it (bestclips/captionChoice.ts `choiceEffect`): One look keeps
 * the project's own looks in turn; Smart 2 and 3 are those looks; Custom is
 * one look with its own font.
 */
export function choiceFamilies(
  captions: { styleId: string; overrides?: unknown; looks?: unknown },
  choice: CardCaptions
): string[] {
  const style = resolveStyle(captions.styleId, captions.overrides as StyleOverrides | undefined)
  const effect = choiceEffect(choice)
  if (effect.kind === 'looks') return lookFamilies(style, effect.looks)
  if (effect.kind === 'custom') return lookFamilies({ ...style, ...effect.overrides }, undefined)
  return lookFamilies(style, captions.looks)
}
