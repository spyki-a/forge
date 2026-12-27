import type { CaptionStyle } from './style'

/**
 * Caption looks in turn (the clip maker's lane 3, "Caption sets"): two or
 * three looks, made from the project's own caption style, changing every
 * `LOOK_EVERY` lines. One project setting, `project.captions.looks`
 * (timeline.ts `CaptionSettings`), and this file is the only reader of it
 * that draws: every route asks `captionLookStyles` for the looks and
 * `lookOfLine` for a line's. (The project file's reader, project.ts, My look,
 * look.ts, and the OUTPUT strip's Looks row only check, copy or show the
 * value, with `isCaptionLooks`; none of them draws from it. The export's
 * router, graphics/fromTimeline.ts `captionRoute`, asks `isCaptionLooks` too:
 * a track with looks is the canvas bake's, whole.)
 *
 *   canvas bake   buildCaptionLayers: each layer's spec and highlight from
 *                 its line's look — what the export draws;
 *   libass        buildTimelineCaptions → buildAss: one Style line per look
 *                 (`LOOK_ASS_NAMES`), each event names its line's — what a
 *                 failed or empty bake's fallback burns;
 *   preview       captionAt says which line is on screen, Preview.tsx draws
 *                 it in that line's look, captionFaces lists every look's face.
 *
 * A leaf, as placement.ts is (captions/smart.ts's header: the thirds reach
 * the export planner, which reads captions/timeline.ts): it imports only the
 * caption styles.
 *
 * With the setting absent — every project before this — there is ONE look,
 * the style itself, the same object: every route then draws exactly what it
 * drew before (tests/captionLooksPlain.test.ts against the 880f9f9 baseline).
 */

/** The two choices; absent is one look. */
export type CaptionLooks = 'smart2' | 'smart3'

/** Every value `CaptionSettings.looks` may hold, for the readers of a file (project.ts, look.ts). */
export const CAPTION_LOOKS: readonly CaptionLooks[] = ['smart2', 'smart3']

export function isCaptionLooks(value: unknown): value is CaptionLooks {
  return value === 'smart2' || value === 'smart3'
}

/** The look changes every this many lines (sheet 9's "every 5"; the session set it). */
export const LOOK_EVERY = 5

/**
 * The families looks 2 and 3 walk through, in order, written out rather than
 * read from CAPTION_STYLES, so a preset added later never changes what looks
 * 2 and 3 are in the owner's existing projects without anyone deciding it. A
 * style whose family is none of them starts at the first.
 *
 * Every one of them must be a face BOTH export routes draw, and the libass
 * route finds a face in the fonts folder only by the family or full name its
 * file holds (its name table), never by the file's name. So the middle one is
 * NOT Montserrat, the Clean preset's family: measured 2026-11-29 on the Mac,
 * libass's own log says `fontselect: (Montserrat, 400, 0) ->
 * /System/Library/Fonts/Helvetica.ttc`, because the library's
 * Montserrat-ExtraBold.ttf names itself "Montserrat Thin" — the preview and
 * the canvas bake drew Montserrat while the libass export drew Helvetica.
 * Anton, Paytone One and Bebas Neue are each found by name
 * (tests/integration/captionLookFonts.int.test.ts reads the same log).
 */
export const LOOK_FAMILIES: readonly string[] = ['Anton', 'Paytone One', 'Bebas Neue']

/**
 * What looks 2 and 3 change from the project's style, and nothing else: the
 * family (the next in `LOOK_FAMILIES` after the look before), the size
 * (sized to fit, `lookSize`: `wide` and `most`), and the two colours. Small
 * and in one place, to be tuned by eye. Look 1 is the style, untouched.
 *
 *   look 2   no wider than look 1's line (`wide` 1) and at most 0.9 of its
 *            size (`most`: under 1, as look 3's is, so the size changes on
 *            every look even where the look's face would fit at look 1's own
 *            size — Clean's look 2 in Anton — and on a Hindi or Telugu line,
 *            whose face no look changes); the style's two colours swapped (the words in
 *            the spoken word's colour, the spoken word in the words'); when
 *            the two are one colour, the spoken word takes `sameSpoken`, or
 *            `sameSpokenElse` when that too is the words' colour.
 *   look 3   no wider than 0.9 of look 1's line and at most 0.92 of its size;
 *            the words in `words`, the spoken word in `spoken`, or
 *            `spokenElse` when the style's own spoken colour is `spoken`.
 */
export const LOOK_CHANGES = {
  two: { wide: 1, most: 0.9, sameSpoken: '#FFD400', sameSpokenElse: '#FFFFFF' },
  three: { wide: 0.9, most: 0.92, words: '#FFFFFF', spoken: '#FF4D2E', spokenElse: '#35C2FF' }
} as const

/**
 * How wide each family draws a line against Anton at one size: the greatest
 * of four uppercase lines ("QUIET MOMENTS NOBODY", "EVERY WEDDING HAS", "WE
 * FILM THE SMALL", "CAN KEEP FOREVER"), measured 2026-11-29 in Chromium's
 * canvas, the painter both the preview and the bake use, for every family in
 * the owner's library. Looked up as `same` compares names (case and edge
 * spaces aside); a family not here is `OTHER_FAMILY_WIDTH`.
 *
 * Why a table: a look in a wide face at a larger size wrapped. Pop's look 2
 * at 1.15 times the size in Paytone One drew "QUIET MOMENTS NOBODY" on three
 * stacked lines at 1080x1920, 1.61 times as wide as look 1's line, where look
 * 1 held it on one.
 *
 * Bricolage Grotesque is 1.24 at 400 and, really bold since 2026-12-26
 * (assets/catalog.ts `faceWeights`), 1.27 in a bold style. The smaller number
 * stands: it is a style's own face and never look 2's or 3's, so it can only
 * make those a hair smaller, where 1.27 would let them pass look 1's line.
 */
export const FAMILY_WIDTH: Readonly<Record<string, number>> = Object.freeze({
  Teko: 0.81, Chalcker: 0.83, 'Emoria Brush': 0.84, 'Bebas Neue': 0.84, Bangers: 0.9, Staatliches: 0.95,
  'Squada One': 0.96, Koulen: 0.98, Anton: 1, Oswald: 1.05, Impact: 1.08, 'Kids Rainy': 1.11, Cinbrows: 1.11,
  'Super Bouncer': 1.14, 'Passion One': 1.15, 'Super Stamped': 1.22, 'Changa One': 1.23, 'League Spartan': 1.24,
  'Bricolage Grotesque': 1.24, 'Taste Bread': 1.27, 'Lilita One': 1.28, 'Impact Label SWL': 1.31,
  'Impact Label SWL Reversed': 1.31, 'Secular One': 1.34, Syne: 1.35, 'Trebuchet MS': 1.36, Righteous: 1.37,
  Kanit: 1.37, Rubik: 1.38, 'Playfair Display': 1.38, 'Fugaz One': 1.38, 'Faster Break': 1.38, 'Anak Cakep': 1.38,
  'Paytone One': 1.4, Fredoka: 1.4, 'Courier New': 1.41, 'Abril Fatface': 1.41, Poppins: 1.44, 'Yeseva One': 1.46,
  'Titan One': 1.46, Cinzel: 1.46, 'Brew Today': 1.46, 'Permanent Marker': 1.47, 'Russo One': 1.48,
  'Taste Bread HD': 1.49, Tahoma: 1.49, 'Bungee Inline': 1.49, Bungee: 1.49, 'Rubik Wet Paint': 1.5,
  'Rubik Glitch': 1.5, 'Fruity Kiwi': 1.51, Dunker: 1.51, 'Brew Today HW': 1.52, 'Black Ops One': 1.52,
  Shrikhand: 1.53, 'Salted Fries': 1.53, Montserrat: 1.53, 'Loop Line': 1.54, 'Comic Sans MS': 1.55,
  'Matcha Mint': 1.56, Prata: 1.59, Rowdies: 1.6, Georgia: 1.63, Verdana: 1.66, 'Snasm Lt': 1.66, 'Snasm Lt It': 1.66,
  Arial: 1.66, 'Alfa Slab One': 1.66, Pacifico: 1.69, ERFNeot: 1.72, 'Bungee Shade': 1.72, Unbounded: 1.77,
  Robocode: 1.78, Gridbox: 1.83, 'Dela Gothic One': 1.89, 'Mooligat Demo': 1.91, Blize: 1.91, 'First Encounter': 2.07,
  'Blade Knight': 2.66
})

/** The width of a family not in `FAMILY_WIDTH`: the library's middle. */
export const OTHER_FAMILY_WIDTH = 1.4

const same = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase()

const WIDTH_BY_NAME = new Map(Object.entries(FAMILY_WIDTH).map(([family, width]) => [family.trim().toUpperCase(), width]))

/** `family`'s line width against Anton's (`FAMILY_WIDTH`), or `OTHER_FAMILY_WIDTH`. */
export function familyWidth(family: string): number {
  return WIDTH_BY_NAME.get(family.trim().toUpperCase()) ?? OTHER_FAMILY_WIDTH
}

/** resolveStyle's own floor for a size. */
const MIN_SIZE = 8

function nextFamily(family: string): string {
  const at = LOOK_FAMILIES.findIndex((f) => same(f, family))
  return at < 0 ? LOOK_FAMILIES[0] : LOOK_FAMILIES[(at + 1) % LOOK_FAMILIES.length]
}

/**
 * A look's size, sized to fit as look 1 fits: the style's size times the
 * lesser of `wide` x W(the style's family) / W(the look's family) — so the
 * look's line, by the table, is never wider than `wide` times look 1's — and
 * `most`, under 1, so every look is smaller than look 1 (a Hindi or Telugu line,
 * drawn in the Noto face whatever the family, never grows and never wraps
 * more than look 1's). Rounded as worked by hand: the product is cut to six
 * decimals before rounding, so the float's last bit never decides a point of
 * size; then resolveStyle's floor. The floor wins over "never wider": a
 * style at 8 in a narrow face gives a look of 8 where the rule asks less (no
 * preset comes near it: the smallest look over every family of the table is
 * about 32), and "never larger" still holds there.
 */
export function lookSize(style: CaptionStyle, family: string, change: { wide: number; most: number }): number {
  const by = Math.min((change.wide * familyWidth(style.fontFamily)) / familyWidth(family), change.most)
  return Math.max(MIN_SIZE, Math.round(Number((style.fontSize * by).toFixed(6))))
}

/** Look 2 of `style` (`LOOK_CHANGES.two`). */
export function secondLook(style: CaptionStyle): CaptionStyle {
  const t = LOOK_CHANGES.two
  const swapped = !same(style.primaryColor, style.highlightColor)
  const spoken = swapped ? style.primaryColor : same(t.sameSpoken, style.primaryColor) ? t.sameSpokenElse : t.sameSpoken
  const family = nextFamily(style.fontFamily)
  return {
    ...style,
    fontFamily: family,
    fontSize: lookSize(style, family, t),
    primaryColor: swapped ? style.highlightColor : style.primaryColor,
    highlightColor: spoken
  }
}

/** Look 3 of `style` (`LOOK_CHANGES.three`): its family follows look 2's. */
export function thirdLook(style: CaptionStyle): CaptionStyle {
  const t = LOOK_CHANGES.three
  const family = nextFamily(nextFamily(style.fontFamily))
  return {
    ...style,
    fontFamily: family,
    fontSize: lookSize(style, family, t),
    primaryColor: t.words,
    highlightColor: same(style.highlightColor, t.spoken) ? t.spokenElse : t.spoken
  }
}

/** The looks of `looks` made from `style`: [style] when absent (or not one of the two), else two or three. */
export function lookStyles(style: CaptionStyle, looks: unknown): CaptionStyle[] {
  if (looks === 'smart2') return [style, secondLook(style)]
  if (looks === 'smart3') return [style, secondLook(style), thirdLook(style)]
  return [style]
}

/**
 * THE reader of the setting: the looks a project's captions take, from its
 * resolved style. Every route calls this, and no route reads `looks` any
 * other way; the router (graphics/fromTimeline.ts captionRoute) asks
 * isCaptionLooks only to pick the route.
 */
export function captionLookStyles(captions: { looks?: unknown } | null | undefined, style: CaptionStyle): CaptionStyle[] {
  return lookStyles(style, captions?.looks)
}

/**
 * Which look a line takes: its number is its index among the lines
 * groupWords makes from the WHOLE transcript of its file (so a trim, a move
 * or a cut never changes it, and two clips of one file agree), and the look
 * changes every `LOOK_EVERY` lines, in turn.
 */
export function lookIndexOf(lineNumber: number, count: number): number {
  if (count <= 1 || !(lineNumber >= 0)) return 0
  return Math.floor(lineNumber / LOOK_EVERY) % count
}

/** The style a line is drawn in: `looks[lookIndexOf(lineNumber, looks.length)]`. */
export function lookOfLine(looks: readonly CaptionStyle[], lineNumber: number): CaptionStyle {
  return looks[lookIndexOf(lineNumber, looks.length)]
}

/**
 * The ASS style names, by look: look 1 keeps "Default", so the file with one
 * look is the file it always was. Fixed ASCII letters and digits, written by
 * this app alone (no user text reaches a style name): nothing to escape — no
 * comma, the field separator — and no two the same.
 */
export const LOOK_ASS_NAMES: readonly string[] = ['Default', 'Look2', 'Look3']
