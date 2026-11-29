import type { CaptionStyle } from './style'

/**
 * Caption looks in turn (the clip maker's lane 3, "Caption sets"): two or
 * three looks, made from the project's own caption style, changing every
 * `LOOK_EVERY` lines. One project setting, `project.captions.looks`
 * (timeline.ts `CaptionSettings`), and this file is the only reader of it
 * that draws: every route asks `captionLookStyles` for the looks and
 * `lookOfLine` for a line's. (The project file's reader, project.ts, My look,
 * look.ts, and the OUTPUT strip's Looks row only check, copy or show the
 * value, with `isCaptionLooks`; none of them draws from it.)
 *
 *   libass        buildTimelineCaptions → buildAss: one Style line per look
 *                 (`LOOK_ASS_NAMES`), each event names its line's;
 *   canvas bake   buildCaptionLayers: each layer's spec and highlight from
 *                 its line's look;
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
 * family (the next in `LOOK_FAMILIES` after the look before), the size (times
 * `size`, rounded), and the two colours. Small and in one place, to be tuned
 * by eye. Look 1 is the style, untouched.
 *
 *   look 2   the style's two colours swapped (the words in the spoken word's
 *            colour, the spoken word in the words'); when the two are one
 *            colour, the spoken word takes `sameSpoken`, or `sameSpokenElse`
 *            when that too is the words' colour.
 *   look 3   the words in `words`, the spoken word in `spoken`, or
 *            `spokenElse` when the style's own spoken colour is `spoken`.
 */
export const LOOK_CHANGES = {
  two: { size: 1.15, sameSpoken: '#FFD400', sameSpokenElse: '#FFFFFF' },
  three: { size: 0.9, words: '#FFFFFF', spoken: '#FF4D2E', spokenElse: '#35C2FF' }
} as const

/** resolveStyle's own floor for a size. */
const MIN_SIZE = 8

const same = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase()

function nextFamily(family: string): string {
  const at = LOOK_FAMILIES.findIndex((f) => same(f, family))
  return at < 0 ? LOOK_FAMILIES[0] : LOOK_FAMILIES[(at + 1) % LOOK_FAMILIES.length]
}

/**
 * The size times `by`, rounded as worked by hand: 90 x 1.15 is 103.5 and
 * rounds to 104, though the float product is 103.49999999999999. The product
 * is cut to six decimals before rounding, so the float's last bit never
 * decides a point of size.
 */
function sized(style: CaptionStyle, by: number): number {
  return Math.max(MIN_SIZE, Math.round(Number((style.fontSize * by).toFixed(6))))
}

/** Look 2 of `style` (`LOOK_CHANGES.two`). */
export function secondLook(style: CaptionStyle): CaptionStyle {
  const t = LOOK_CHANGES.two
  const swapped = !same(style.primaryColor, style.highlightColor)
  const spoken = swapped ? style.primaryColor : same(t.sameSpoken, style.primaryColor) ? t.sameSpokenElse : t.sameSpoken
  return {
    ...style,
    fontFamily: nextFamily(style.fontFamily),
    fontSize: sized(style, t.size),
    primaryColor: swapped ? style.highlightColor : style.primaryColor,
    highlightColor: spoken
  }
}

/** Look 3 of `style` (`LOOK_CHANGES.three`): its family follows look 2's. */
export function thirdLook(style: CaptionStyle): CaptionStyle {
  const t = LOOK_CHANGES.three
  return {
    ...style,
    fontFamily: nextFamily(nextFamily(style.fontFamily)),
    fontSize: sized(style, t.size),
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
 * other way.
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
