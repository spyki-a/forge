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
 * True of the app's OWN fonts folder as a development checkout holds it
 * (main/fontsDir.ts, the only folder libass is given, and only its top
 * level): "found" means found THERE. A face from an installed asset pack is
 * outside this table: libass's fonts folder is never the pack's, so libass
 * finds a pack's face only if the system has a face of that name, and the
 * route for it is unchanged (libass). A CI-built installer ships only the
 * Noto faces in that folder, so on a machine whose library comes as a pack
 * the families NOT listed here may export in a fallback face too: an open
 * question for the owner, broader than this table.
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
