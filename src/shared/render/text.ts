import type { CardGradient, TextSpec } from '../timeline'
import { cardColour, cardGradient, glowColour, gradientEnds, hexOf } from './cardColour'
import { centreFix, layoutText } from './textLayout'

/**
 * Text as an SVG document.
 *
 * Pure and shared so it can be tested without a rasteriser — the interesting
 * part is the typography, not the PNG encoder. Verified against what librsvg
 * (which sharp uses) actually supports: `letter-spacing` widens the drawn span,
 * and `feDropShadow` produces a genuinely soft shadow rather than being ignored.
 */

/** XML-escape, or an ampersand in the user's copy produces invalid SVG. */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function buildTextSvg(spec: TextSpec, width: number, height: number): string {
  // Placement is shared with the canvas rasteriser and the on-picture editor,
  // so the box you drag cannot sit somewhere the export does not.
  const layout = layoutText(spec, width, height)
  const { lines, anchor, x, firstBaseline, lineHeight, tracking, strokeWidth } = layout
  const fontSize = layout.fontPx
  const strokeAttrs =
    strokeWidth > 0
      ? ` stroke="${escapeXml(spec.strokeColor)}" stroke-width="${strokeWidth.toFixed(2)}"` +
        ' stroke-linejoin="round" paint-order="stroke fill"'
      : ''

  const shadow = layout.shadow?.opacity ?? 0
  const filterId = 'forge-text-shadow'
  const defs =
    shadow > 0
      ? `<defs><filter id="${filterId}" x="-30%" y="-30%" width="160%" height="160%">` +
        `<feDropShadow dx="0" dy="${(fontSize * 0.05).toFixed(2)}"` +
        ` stdDeviation="${(fontSize * 0.07).toFixed(2)}"` +
        ` flood-color="#000000" flood-opacity="${shadow.toFixed(3)}"/></filter></defs>`
      : ''
  const filterAttr = shadow > 0 ? ` filter="url(#${filterId})"` : ''

  const nudge = centreFix(layout)
  const tspans = lines
    .map(
      (line, index) =>
        `<tspan x="${Math.round(x + nudge)}" y="${firstBaseline + index * lineHeight}">` +
        `${escapeXml(line) || ' '}</tspan>`
    )
    .join('')

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${defs}` +
    `<text font-family="${escapeXml(spec.font)}" font-size="${fontSize}"` +
    ` font-weight="${Math.round(spec.weight)}" fill="${escapeXml(spec.color)}"` +
    ` text-anchor="${anchor}" letter-spacing="${tracking.toFixed(2)}"` +
    `${strokeAttrs}${filterAttr}>${tspans}</text></svg>`
  )
}

const GLOW_STEPS = 16

/**
 * A colour card: one colour, or that colour running to `gradient.to`.
 *
 * The colours are checked HERE (cardColour.ts), whoever calls. A straight
 * gradient has no units written, so it is on the card's own box and stretched
 * with it: its first and last colours are in the same corners at every shape.
 * A round one is in pixels, a circle at every shape.
 */
export function buildSolidSvg(
  color: string,
  opacity: number,
  width: number,
  height: number,
  gradient?: CardGradient
): string {
  const alpha = Math.max(0, Math.min(1, opacity))
  const first = cardColour(color)
  const mix = cardGradient(gradient)
  let defs = ''
  if (mix?.round) {
    const { x, y, size } = mix.round
    const at = (pixels: number): number => Number(pixels.toFixed(2))
    // 16 steps of the curve: a level from it at most, and 6 in a thin ring where a middle colour turns. 8 were up to three.
    const stops = Array.from({ length: GLOW_STEPS + 1 }, (_, i) => i / GLOW_STEPS)
    defs =
      `<defs><radialGradient id="g" gradientUnits="userSpaceOnUse" cx="${at(x * width)}" cy="${at(y * height)}" r="${at(size * Math.sqrt(width * height))}">` +
      stops.map((t) => `<stop offset="${t}" stop-color="${hexOf(glowColour(first, mix, t))}"/>`).join('') +
      '</radialGradient></defs>'
  } else if (mix) {
    const { x1, y1, x2, y2 } = gradientEnds(mix.angle)
    const stops: [number, string][] = [[0, first], ...(mix.via ? [[0.5, mix.via] as [number, string]] : []), [1, mix.to]]
    defs =
      `<defs><linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
      stops.map(([offset, stop]) => `<stop offset="${offset}" stop-color="${stop}"/>`).join('') +
      '</linearGradient></defs>'
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${defs}` +
    `<rect width="100%" height="100%" fill="${mix ? 'url(#g)' : first}"` +
    ` fill-opacity="${alpha.toFixed(3)}"/></svg>`
  )
}
