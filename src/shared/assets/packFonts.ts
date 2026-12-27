/**
 * The library pack's fonts: the only faces a pack may carry, each with the
 * licence text that must sit beside it (docs/BETA.md R6).
 *
 * Read from each file's own name table on 2026-12-08 (id 13, the licence
 * words; id 0, the copyright line the licence text opens with): the library's
 * 45 SIL Open Font License or Apache 2.0 faces, and the two Noto faces. The
 * app's own (catalog.ts `APP_FONT_FILES`) are among them. Everything else in a
 * development checkout's assets/fonts is left out of a pack: the system and
 * proprietary faces (Arial, Verdana, Impact, Georgia, Courier New, Tahoma,
 * Trebuchet MS, Comic Sans MS, Copperplate, Futura: the app draws the system
 * ones by name, never from a file), the personal-use and demo faces (Dunker,
 * First Encounter, Mooligat Demo, Faster Break, Blade Knight, Impact Label
 * SWL), and the commercial or unlabelled ones.
 *
 * The licence texts are committed under scripts/library-pack/licences/, one
 * per family stem (`OFL-<stem>.txt`, the rule tests/appFontFiles.test.ts
 * holds for the app's own faces; `Apache-<stem>.txt` for Permanent Marker),
 * each opening with the font's own copyright line.
 *
 * IMPORTS NOTHING: scripts/build-pack.mjs and scripts/stage-library.mjs load
 * this one file through esbuild from a data URL, so it can have no imports.
 * `PACK_FONT_EXTENSIONS` is therefore written out here; tests/packFonts.test.ts
 * holds it equal to `FONT_EXT` (src/shared/media.ts).
 */

export interface PackFont {
  /** The file name, exactly; it sits at the top of the pack's `fonts/`. */
  file: string
  licence: 'OFL-1.1' | 'Apache-2.0'
  /** The licence text's file name, beside the font in `fonts/`. */
  licenceFile: string
}

export const PACK_FONT_EXTENSIONS: readonly string[] = ['ttf', 'otf', 'ttc', 'woff', 'woff2']

export const PACK_FONTS: readonly PackFont[] = [
  { file: 'AbrilFatface-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-AbrilFatface.txt' },
  { file: 'AlfaSlabOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-AlfaSlabOne.txt' },
  { file: 'Anton-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Anton.txt' },
  { file: 'Bangers-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Bangers.txt' },
  { file: 'BebasNeue-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-BebasNeue.txt' },
  { file: 'BlackOpsOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-BlackOpsOne.txt' },
  { file: 'BricolageGrotesque-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-BricolageGrotesque.txt' },
  { file: 'Bungee-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Bungee.txt' },
  { file: 'BungeeInline-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-BungeeInline.txt' },
  { file: 'BungeeShade-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-BungeeShade.txt' },
  { file: 'ChangaOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-ChangaOne.txt' },
  { file: 'Cinzel-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Cinzel.txt' },
  { file: 'DelaGothicOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-DelaGothicOne.txt' },
  { file: 'Fredoka-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Fredoka.txt' },
  { file: 'FugazOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-FugazOne.txt' },
  { file: 'Kanit-Black.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Kanit.txt' },
  { file: 'Kanit-ExtraBold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Kanit.txt' },
  { file: 'Koulen-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Koulen.txt' },
  { file: 'LeagueSpartan-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-LeagueSpartan.txt' },
  { file: 'LilitaOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-LilitaOne.txt' },
  { file: 'Montserrat-ExtraBold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Montserrat.txt' },
  { file: 'NotoSansDevanagari-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-NotoSansDevanagari.txt' },
  { file: 'NotoSansTelugu-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-NotoSansTelugu.txt' },
  { file: 'Oswald-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Oswald.txt' },
  { file: 'Pacifico-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Pacifico.txt' },
  { file: 'PassionOne-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-PassionOne.txt' },
  { file: 'PaytoneOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-PaytoneOne.txt' },
  { file: 'PermanentMarker-Regular.ttf', licence: 'Apache-2.0', licenceFile: 'Apache-PermanentMarker.txt' },
  { file: 'PlayfairDisplay-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-PlayfairDisplay.txt' },
  { file: 'Poppins-Black.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Poppins.txt' },
  { file: 'Poppins-ExtraBold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Poppins.txt' },
  { file: 'Prata-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Prata.txt' },
  { file: 'Righteous-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Righteous.txt' },
  { file: 'Rowdies-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Rowdies.txt' },
  { file: 'Rubik-ExtraBold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Rubik.txt' },
  { file: 'RubikGlitch-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-RubikGlitch.txt' },
  { file: 'RubikWetPaint-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-RubikWetPaint.txt' },
  { file: 'RussoOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-RussoOne.txt' },
  { file: 'SecularOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-SecularOne.txt' },
  { file: 'Shrikhand-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Shrikhand.txt' },
  { file: 'SquadaOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-SquadaOne.txt' },
  { file: 'Staatliches-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Staatliches.txt' },
  { file: 'Syne-ExtraBold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Syne.txt' },
  { file: 'Teko-Bold.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Teko.txt' },
  { file: 'TitanOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-TitanOne.txt' },
  { file: 'Unbounded-Black.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-Unbounded.txt' },
  { file: 'YesevaOne-Regular.ttf', licence: 'OFL-1.1', licenceFile: 'OFL-YesevaOne.txt' },
]

const BY_FILE = new Map(PACK_FONTS.map((font) => [font.file, font]))

function isFontName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot >= 0 && PACK_FONT_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase())
}

/**
 * Whether a file's first bytes are a font's, whatever its name says: TrueType
 * (00 01 00 00, `true`), OpenType (`OTTO`), a collection (`ttcf`), WOFF and
 * WOFF2, PostScript Type 1 (`typ1`, `%!PS` text, 0x80 0x01 binary). So a face
 * renamed to an extension the list does not know is still judged as a font.
 */
export function looksLikeFontBytes(head: Uint8Array): boolean {
  if (head.length < 4) return false
  if (head[0] === 0x80 && head[1] === 0x01) return true
  if (head[0] === 0x00 && head[1] === 0x01 && head[2] === 0x00 && head[3] === 0x00) return true
  const tag = String.fromCharCode(head[0], head[1], head[2], head[3])
  return ['OTTO', 'true', 'typ1', 'ttcf', 'wOFF', 'wOF2', '%!PS'].includes(tag)
}

/** What scripts/build-pack.mjs and stage-library.mjs know of the members' bytes. */
export interface PackFontBytes {
  /** The member's first bytes (four are enough). */
  head(member: string): Uint8Array
  /** Whether the member's bytes are exactly scripts/library-pack/licences/<licenceFile>. */
  isCommittedLicence(member: string, licenceFile: string): boolean
}

/**
 * Why these pack members may not be published, one sentence each; empty when
 * they may.
 *
 * `members` are the pack's file names relative to its root, with forward
 * slashes (scripts/build-pack.mjs's `walk`). A pack with no font at all
 * (a sticker or sound pack) has nothing to answer for. For a font:
 * - it must sit directly in `fonts/` (libass reads only the top of its
 *   folder, docs/EFFECTS.md §66, and `installPack` keeps the layout);
 * - its file name must be on `PACK_FONTS`, exactly;
 * - its licence text must be a member beside it.
 * Given the members' bytes as well (the scripts always give them), a file is
 * a font by its first bytes as well as by its name, and the licence text
 * beside a face must be the committed one, byte for byte, not an empty or
 * stand-in file.
 */
export function packFontProblems(members: readonly string[], bytes?: PackFontBytes): string[] {
  const present = new Set(members)
  const problems: string[] = []
  for (const name of members) {
    if (!isFontName(name) && !(bytes && looksLikeFontBytes(bytes.head(name)))) continue
    const parts = name.split('/')
    if (parts.length !== 2 || parts[0] !== 'fonts') {
      problems.push(`${name}: a font must sit directly in fonts/`)
      continue
    }
    const font = BY_FILE.get(parts[1])
    if (!font) {
      problems.push(`${name}: not on the pack's font list (src/shared/assets/packFonts.ts)`)
      continue
    }
    if (!present.has(`fonts/${font.licenceFile}`)) {
      problems.push(`${name}: its licence text fonts/${font.licenceFile} is not in the pack`)
    } else if (bytes && !bytes.isCommittedLicence(`fonts/${font.licenceFile}`, font.licenceFile)) {
      problems.push(`${name}: fonts/${font.licenceFile} is not the committed text in scripts/library-pack/licences/`)
    }
  }
  return problems
}
