import type { CardGradient, SolidSpec } from '../timeline'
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
 */

const STOP = /^#[0-9a-f]{6}$/i
const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Strictly '#rrggbb': a gradient's stops, and a word's colour and its glow's (render/wordColour.ts). */
export const isSixDigitColour = (value: unknown): value is string => typeof value === 'string' && STOP.test(value)

/** '#rgb', '#rrggbb' or '#rrggbbaa'. The app writes only the second; the others are a hand-made file's, and draw as they say. */
export const isCardColour = (value: unknown): value is string => typeof value === 'string' && COLOUR.test(value)

/** A card's own colour, which is also its gradient's first; anything that is not one is black. */
export const cardColour = (value: unknown): string => (isCardColour(value) ? value : '#000000')

/**
 * The gradient a value describes, as a new object of its known keys, or null.
 * The stops are strict '#rrggbb': a bad last one means no gradient, a bad
 * middle one is left out. The angle is wrapped into 0 up to 360; what is not a
 * number is 90.
 */
export function cardGradient(value: unknown): CardGradient | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { to, via, angle } = value as Record<string, unknown>
  if (!isSixDigitColour(to)) return null
  const turned = typeof angle === 'number' && Number.isFinite(angle) ? ((angle % 360) + 360) % 360 : 90
  return { to, ...(isSixDigitColour(via) ? { via } : {}), angle: turned }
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

type Look = Pick<SolidSpec, 'color' | 'gradient'>

/** What a gradient adds to the name of a card's picture (main/openCards.ts): nothing for a flat card. */
export function lookKey(solid: Pick<SolidSpec, 'gradient'>): (string | number | null)[] {
  const gradient = cardGradient(solid.gradient)
  return gradient ? [gradient.to, gradient.via ?? null, gradient.angle] : []
}

/** The two draw the same colours: compared by contents, since an equal gradient is usually another object. */
export function sameLook(a: Look, b: Look): boolean {
  const said = (look: Look): string => JSON.stringify([look.color, ...lookKey(look)]).toLowerCase()
  return said(a) === said(b)
}

/** A last colour for a card that has only one: half way to white from a dark colour, half way to black from a light one. */
export function secondColour(color: string): string {
  const hex = cardColour(color).slice(1)
  const parts = hex.length === 3 ? [...hex].map((c) => c + c) : [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)]
  const [r, g, b] = parts.map((part) => parseInt(part, 16))
  const end = 0.299 * r + 0.587 * g + 0.114 * b < 128 ? 255 : 0
  return `#${[r, g, b].map((v) => Math.round((v + end) / 2).toString(16).padStart(2, '0')).join('')}`
}
