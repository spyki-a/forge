import { REFERENCE_HEIGHT } from '../captions/ass'
import { isCaptionLooks, type CaptionLooks } from '../captions/looks'
import type { CaptionPosition, StyleOverrides } from '../captions/style'
import type { CaptionSettings } from '../timeline'
import { FONT_FAMILY_OK } from '../look'

/**
 * The captions choice in Best clips' row (the clip maker's lane 3, piece 3;
 * the owner's sheet 30: "smart - 2", "smat - 3", "custom" with font, size,
 * placement under it): how the captions look when Clip it's step 4 turns
 * them on. Pure, so a test holds every rule. No `window`, no clock.
 *
 *   - One look: what step 4 has always written, byte for byte.
 *   - Smart 2 / Smart 3: the project's looks in turn (captions/looks.ts),
 *     written in the same single update that turns captions on.
 *   - Custom: ONE look of the owner's own: the looks in turn cleared, and
 *     only what the owner changed of the font, the size and the place written
 *     into the caption overrides (the OUTPUT strip's own keys: fontFamily,
 *     fontSize, position). A place chosen means Smart placement is not
 *     switched on by step 4: the owner said where the captions go. Custom
 *     with nothing changed writes exactly what One look writes.
 *
 * Session state beside the Size chosen (the store's `bestClipsCaptions`):
 * never in the project, never undone, never saved, and not part of what
 * Analyse asks. Step 4 reads the choice the card's record took at the press
 * (`CardClipRecord.captionChoice`), so a chip changed while a card is being
 * clipped does not change that card.
 */

export type CardCaptionChoice = 'one' | 'smart2' | 'smart3' | 'custom'

/** The chip's list, in its order. */
export const CARD_CAPTION_CHOICES: readonly CardCaptionChoice[] = ['one', 'smart2', 'smart3', 'custom']

export const isCardCaptionChoice = (value: unknown): value is CardCaptionChoice => typeof value === 'string' && (CARD_CAPTION_CHOICES as readonly string[]).includes(value)

/** Custom's three values: each absent until the owner changes it (shown, until then, as the project's style has it). */
export interface CardCaptionCustom {
  fontFamily?: string
  /** Points at the 1080-tall reference, the caption overrides' own unit. */
  fontSize?: number
  position?: CaptionPosition
}

export interface CardCaptions {
  choice: CardCaptionChoice
  custom: CardCaptionCustom
}

/** The chip's first reading: one look, nothing of Custom's changed. */
export const ONE_LOOK: CardCaptions = Object.freeze({ choice: 'one', custom: Object.freeze({}) }) as CardCaptions

/** The OUTPUT strip's caption Size control: per cent of the frame's height, 2 to 30, whole numbers. Custom's "-" and "+" step the same way. */
export const CAPTION_SIZE_PERCENT = { min: 2, max: 30, step: 1 } as const

/** A size in points (at the 1080-tall reference) as the per cent the Size controls show. */
export const sizePercentOf = (fontSize: number): number => Math.round((fontSize / REFERENCE_HEIGHT) * 100)

/** A per cent the Size controls show, as the points the caption overrides keep. */
export const fontSizeOfPercent = (percent: number): number => Math.round((percent / 100) * REFERENCE_HEIGHT)

/** The three places, in the OUTPUT strip's order. */
export const CAPTION_POSITIONS: readonly CaptionPosition[] = ['top', 'center', 'bottom']

const clampPercent = (percent: number): number => Math.min(CAPTION_SIZE_PERCENT.max, Math.max(CAPTION_SIZE_PERCENT.min, Math.round(percent)))

/** One of Custom's values changed (`null` takes it back to the style's): what is not one of the allowed values is dropped, never thrown on. */
export type CardCaptionCustomPatch = { [K in keyof CardCaptionCustom]?: CardCaptionCustom[K] | null }

export function withCustom(custom: CardCaptionCustom, patch: CardCaptionCustomPatch): CardCaptionCustom {
  const next: CardCaptionCustom = { ...custom }
  if ('fontFamily' in patch) {
    const family = typeof patch.fontFamily === 'string' ? patch.fontFamily.trim() : ''
    // The caption file's Style line writes the family raw: a family a look file would refuse (a comma, braces, a backslash) is dropped here too.
    if (patch.fontFamily === null) delete next.fontFamily
    else if (family && FONT_FAMILY_OK.test(family)) next.fontFamily = family
  }
  if ('fontSize' in patch) {
    if (patch.fontSize === null) delete next.fontSize
    else if (typeof patch.fontSize === 'number' && Number.isFinite(patch.fontSize)) next.fontSize = fontSizeOfPercent(clampPercent(sizePercentOf(patch.fontSize)))
  }
  if ('position' in patch) {
    if (patch.position === null) delete next.position
    else if (patch.position && CAPTION_POSITIONS.includes(patch.position)) next.position = patch.position
  }
  return next
}

/** What Custom writes into the caption overrides: only the values the owner changed, each one checked again. */
export function customOverrides(custom: CardCaptionCustom): Pick<StyleOverrides, 'fontFamily' | 'fontSize' | 'position'> {
  const out: Pick<StyleOverrides, 'fontFamily' | 'fontSize' | 'position'> = {}
  const clean = withCustom({}, { fontFamily: custom.fontFamily, fontSize: custom.fontSize, position: custom.position })
  if (clean.fontFamily !== undefined) out.fontFamily = clean.fontFamily
  if (clean.fontSize !== undefined) out.fontSize = clean.fontSize
  if (clean.position !== undefined) out.position = clean.position
  return out
}

/** The choice as a card's record keeps it: a copy, so a later change to the chip is never seen through it. */
export function frozenChoice(choice: CardCaptions | undefined): CardCaptions {
  if (!choice || !isCardCaptionChoice(choice.choice)) return ONE_LOOK
  return { choice: choice.choice, custom: { ...choice.custom } }
}

/**
 * What the choice comes to at step 4: One look (Custom with nothing changed
 * is One look), two or three looks in turn, or the owner's own look with the
 * overrides it writes.
 */
export type ChoiceEffect = { kind: 'one' } | { kind: 'looks'; looks: CaptionLooks } | { kind: 'custom'; overrides: Pick<StyleOverrides, 'fontFamily' | 'fontSize' | 'position'> }

export function choiceEffect(choice: CardCaptions): ChoiceEffect {
  if (choice.choice === 'smart2' || choice.choice === 'smart3') return isCaptionLooks(choice.choice) ? { kind: 'looks', looks: choice.choice } : { kind: 'one' }
  if (choice.choice === 'custom') {
    const overrides = customOverrides(choice.custom)
    return Object.keys(overrides).length > 0 ? { kind: 'custom', overrides } : { kind: 'one' }
  }
  return { kind: 'one' }
}

/**
 * Step 4's change to the project's captions, as `captionsStep` returns it:
 * captions on, and with it, for the choice, the place, the looks in turn
 * (`null` clears them) and the overrides to merge. One look's change is only
 * ever `{ enabled: true }` or `{ enabled: true, placement: 'smart' }`, the
 * objects step 4 wrote before this choice existed.
 */
export interface CaptionsChange {
  enabled: true
  placement?: 'smart' | 'style'
  looks?: CaptionLooks | null
  overrides?: Pick<StyleOverrides, 'fontFamily' | 'fontSize' | 'position'>
}

/**
 * The captions with step 4's change made: in ONE update (the store's), one
 * undo step. For One look's change this is exactly `{ ...captions, ...change
 * }`, key for key and in the same order (a test holds it, JSON for JSON).
 */
export function applyCaptionsChange(captions: CaptionSettings, change: CaptionsChange): CaptionSettings {
  const { looks: _was, ...withoutLooks } = captions
  const base: CaptionSettings = change.looks === undefined ? captions : change.looks === null ? withoutLooks : { ...captions, looks: change.looks }
  return {
    ...base,
    enabled: true,
    ...(change.placement !== undefined ? { placement: change.placement } : {}),
    ...(change.overrides !== undefined ? { overrides: { ...(captions.overrides ?? {}), ...change.overrides } } : {})
  }
}
