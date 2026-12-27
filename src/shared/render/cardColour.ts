import type { CardGradient, CardRound, SolidSpec } from '../timeline'
import { cardShape } from './cardShape'
import { gradientVector } from './textStyle'

/**
 * A colour card's colours, checked and compared (UI round 1, build 2).
 *
 * The ONE door they pass: the project reader (project/sanitize.ts), main's
 * 'titles:solid' and `buildSolidSvg` itself all ask here, so nothing a project
 * file or the page holds reaches a drawing as it was written. What is not a
 * gradient is no gradient, and the card is flat; it is never refused.
 *
 * THE ANGLE is the text styles' own (textStyle.ts `Fill`): 0 runs left to
 * right, 90 top to bottom, and it turns clockwise, so 45 runs from the top
 * left corner to the bottom right. It is an angle on a SQUARE: the gradient
 * lives on the unit square and is stretched with the card, so a card keeps
 * its colours in the same corners at every shape, and on a wide or tall one
 * 45 is not 45 degrees.
 *
 * A ROUND mix is not on that square: it would be an ellipse on every card but
 * a square one. Its radius is in pixels, a part of the square root of width x
 * height, so it is a circle at every shape and lights about the same share of
 * each. On the shorter side instead, it filled a square card to its corners.
 */

const STOP = /^#[0-9a-f]{6}$/i
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Strictly '#rrggbb': a gradient's stops, a word's colour and its glow's (render/wordColour.ts), a clip's shadow (render/shadow.ts). */
export const isSixDigitColour = (value: unknown): value is string => typeof value === 'string' && STOP.test(value)

/** '#rgb', '#rrggbb' or '#rrggbbaa'. The app writes only the second; the others are a hand-made file's, and draw as they say. */
export const isCardColour = (value: unknown): value is string => typeof value === 'string' && COLOUR.test(value)

/** A card's own colour, which is also its gradient's first; anything that is not one is black. */
export const cardColour = (value: unknown): string => (isCardColour(value) ? value : '#000000')

const held = (value: unknown, min: number, max: number, otherwise: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : otherwise

/** The round glow a value describes, or null for what is no object: the card is then a straight mix. */
function cardRound(value: unknown): CardRound | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { x, y, size, centre } = value as Record<string, unknown>
  return { x: held(x, 0, 1, 0.5), y: held(y, 0, 1, 0.5), size: held(size, 0.1, 2, 0.8), centre: centre === 'from' ? 'from' : 'to' }
}

/**
 * The gradient a value describes, as a new object of its known keys, or null.
 * The stops are strict '#rrggbb': a bad last one means no gradient, a bad
 * middle one is left out. The angle is wrapped into 0 up to 360; what is not a
 * number is 90. A `round` keeps its own numbers inside their bounds.
 */
export function cardGradient(value: unknown): CardGradient | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { to, via, angle, round } = value as Record<string, unknown>
  if (!isSixDigitColour(to)) return null
  const turned = typeof angle === 'number' && Number.isFinite(angle) ? ((angle % 360) + 360) % 360 : 90
  const glow = cardRound(round)
  return { to, ...(isSixDigitColour(via) ? { via } : {}), angle: turned, ...(glow ? { round: glow } : {}) }
}

/**
 * The gradient's line on the unit square. `gradientVector` stops short of the
 * corners on a diagonal; widened by |cos| + |sin| it meets them, so the first
 * and the last colour are exactly in opposite corners. The text styles depend
 * on it as it is, so the widening is here.
 */
export function gradientEnds(angle: number): { x1: number; y1: number; x2: number; y2: number } {
  const radians = (angle * Math.PI) / 180
  const reach = Math.abs(Math.cos(radians)) + Math.abs(Math.sin(radians))
  const v = gradientVector(angle, 1, 1)
  // + 0: a rounded-off negative is -0.
  const at = (part: number): number => Number((part * reach + 0.5).toFixed(6)) + 0
  return { x1: at(v.x0), y1: at(v.y0), x2: at(v.x1), y2: at(v.y1) }
}

/** A card's colour as red, green and blue, 0 to 255. */
function partsOf(color: string): [number, number, number] {
  const hex = cardColour(color).slice(1)
  const parts = hex.length === 3 ? [...hex].map((c) => c + c) : [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)]
  return parts.map((part) => parseInt(part, 16)) as [number, number, number]
}

/** Parts as '#rrggbb', each to the nearest whole. */
export const hexOf = (parts: readonly number[]): string => `#${parts.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

const lightness = ([r, g, b]: [number, number, number]): number => 0.299 * r + 0.587 * g + 0.114 * b

/**
 * A glow in the middle of a card of these two colours, the lighter of them its
 * centre: with the last one always there, ten of the twelve ready mixes were a
 * dark or an off-colour spot. The colours are only pointed at, never swapped,
 * so a straight mix made round and straight again is the mix it was.
 */
export function glowFrom(color: string, to: string): CardRound {
  return { x: 0.5, y: 0.5, size: 0.8, centre: lightness(partsOf(color)) > lightness(partsOf(to)) ? 'from' : 'to' }
}

/**
 * The exact colour of a round card, `t` of the way from the middle (0) to
 * where the glow ends (1), in parts that are not whole. An even run has a hot
 * point in the middle that the eye finds at once; (1 - t²)³ starts and ends
 * flat. The middle colour of three is half way in the COLOURS, not in `t`.
 */
export function glowColour(color: string, mix: CardGradient, t: number): [number, number, number] {
  const [from, to] = [partsOf(color), partsOf(mix.to)]
  const [middle, around] = mix.round?.centre === 'from' ? [from, to] : [to, from]
  const share = (1 - Math.min(1, t) ** 2) ** 3
  const via = mix.via ? partsOf(mix.via) : null
  const run = (a: number, b: number, k: number): number => a + (b - a) * k
  return around.map((edge, i) => {
    if (!via) return run(edge, middle[i], share)
    return share < 0.5 ? run(edge, via[i], share * 2) : run(via[i], middle[i], share * 2 - 1)
  }) as [number, number, number]
}

type Look = Pick<SolidSpec, 'color' | 'gradient' | 'shape'>

/**
 * What a gradient and a shape add to the name of a card's picture
 * (main/openCards.ts), and to the key that groups the cards of one picture:
 * nothing for a flat whole card, and for a mix what it always was. The shape
 * stands here and not in the name alone, or a red ground and a red circle are
 * one group on opening, and both clips get the picture of the first.
 */
export function lookKey(solid: Pick<SolidSpec, 'gradient' | 'shape'>): (string | number | null)[] {
  const gradient = cardGradient(solid.gradient)
  const shape = cardShape(solid.shape)
  const cut = shape ? ['shape', ...Object.values(shape)] : []
  if (!gradient) return cut
  const { to, via, angle, round } = gradient
  return [to, via ?? null, angle, ...(round ? ['round', round.x, round.y, round.size, round.centre] : []), ...cut]
}

/** The two draw the same picture: compared by contents, since an equal gradient is usually another object. */
export function sameLook(a: Look, b: Look): boolean {
  const said = (look: Look): string => JSON.stringify([look.color, ...lookKey(look)]).toLowerCase()
  return said(a) === said(b)
}

/** A last colour for a card that has only one: half way to white from a dark colour, half way to black from a light one. */
export function secondColour(color: string): string {
  const parts = partsOf(color)
  const end = lightness(parts) < 128 ? 255 : 0
  return hexOf(parts.map((v) => (v + end) / 2))
}
