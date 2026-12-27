/**
 * The library's font families the libass export cannot find by their
 * catalog name (docs/CLIPS.md §16.131).
 *
 * The preview and the canvas bake load a face from its FILE, by the family
 * the catalog names from the file's name (assets/catalog.ts
 * `fontFamilyFromFilename`). libass, which burns a one-look caption track
 * into the export, finds a face in the fonts folder only by a name the
 * file's own name table holds — its family name, a TrueType face's full
 * name, a CFF face's PostScript name — and when it finds none it draws
 * another face (Helvetica on the Mac) and says nothing. So a caption track
 * in one of these families was exported in another face than the preview
 * showed; `captionRoute` (graphics/fromTimeline.ts) now sends such a track
 * to the canvas bake, as it does a track with looks in turn.
 *
 * Written out, not read at run time: the app does not parse font files.
 * tests/libassFaces.test.ts reads every font file in assets/fonts with its
 * own small name-table reader (tests/fontNames.ts) and compares both ways —
 * a family here that libass would find, or a family libass cannot find that
 * is missing here, fails — so a font added to the library later cannot fall
 * through silently. The rule the reader applies was measured against
 * libass's own `fontselect` log, family by family, with the bundled macOS
 * ffmpeg on 2026-12-03 (tests/integration/libassFaces.int.test.ts): 14 of
 * the library's 83 families.
 *
 * True of the app's OWN fonts folder as a development checkout holds it,
 * and of an installed library pack's: libass is handed one folder, only its
 * top level (main/libassFonts.ts `libassFontsDir`: the pack's `fonts` folder
 * once the library pack is installed, the app's otherwise, docs/BETA.md R6),
 * and a pack's fonts are files of the folder this table was measured on
 * (pack v1 all 88, the next pack the subset src/shared/assets/packFonts.ts
 * allows). "Found" means found
 * THERE. A machine with neither (a CI-built installer with no pack) has only
 * the app's own faces in libass's folder (assets/catalog.ts), so every other
 * family burns in a fallback face on libass; its catalogue is empty of them
 * too. Bricolage Grotesque is one of the app's own and is not found: the
 * catalogue has it, so a track in it is baked by the canvas.
 *
 * Compared without regard to case, as libass compares names.
 */
export const LIBASS_UNFOUND_FAMILIES: readonly string[] = [
  'Bricolage Grotesque',
  'Dunker',
  'ERFNeot',
  'First Encounter',
  'Fredoka',
  'Kanit',
  'League Spartan',
  'Montserrat',
  'Mooligat Demo',
  'Poppins',
  'Rubik',
  'Snasm Lt',
  'Snasm Lt It',
  'Teko'
]

const UNFOUND = new Set(LIBASS_UNFOUND_FAMILIES.map((f) => f.toLowerCase()))

/** Whether libass, given the app's fonts folder, would draw this catalog family in another face. */
export function libassMissesFamily(family: string): boolean {
  return UNFOUND.has(family.toLowerCase())
}
