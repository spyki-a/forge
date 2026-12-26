import type { CardGradient } from '../timeline'

/**
 * The Colour cards tile's colours (UI round 1, 2026-12-23). Data only: a card
 * added from one stores the colours themselves, never its id or name, so a
 * colour changed here changes no project already made.
 */

export interface CardColour {
  /** The name in lower case, its spaces as hyphens. */
  id: string
  /** What the swatch is called on screen. */
  name: string
  /** '#rrggbb'. */
  color: string
}

/** A colour that runs into another: `color` is the first of them. */
export interface MixedColour extends CardColour {
  gradient: CardGradient
}

/**
 * The flat colours, six to a row in the tile (ui/CardGrid.tsx's 'swatch'), so
 * their order is by row and by column: neutrals from dark to light, then
 * pastels, strong, muted and deep colours, each of those running from red to
 * purple. Keep the count a multiple of six. Black is first: it is the card
 * `+ Colour` has always made.
 */
export const FLAT_COLOURS: readonly CardColour[] = [
  { id: 'black', name: 'Black', color: '#000000' },
  { id: 'grey', name: 'Grey', color: '#5b5e65' },
  { id: 'silver', name: 'Silver', color: '#c9ccd1' },
  { id: 'beige', name: 'Beige', color: '#cbb293' },
  { id: 'cream', name: 'Cream', color: '#f3e9d2' },
  { id: 'white', name: 'White', color: '#ffffff' },

  { id: 'blush', name: 'Blush', color: '#f7c9d2' },
  { id: 'peach', name: 'Peach', color: '#ffd3b5' },
  { id: 'butter', name: 'Butter', color: '#fdeeb0' },
  { id: 'mint', name: 'Mint', color: '#c2ecd5' },
  { id: 'sky', name: 'Sky', color: '#bfdff8' },
  { id: 'lilac', name: 'Lilac', color: '#d9ccf5' },

  { id: 'red', name: 'Red', color: '#e3342f' },
  { id: 'orange', name: 'Orange', color: '#ff7a1a' },
  { id: 'yellow', name: 'Yellow', color: '#ffd21f' },
  { id: 'green', name: 'Green', color: '#1fae5b' },
  { id: 'blue', name: 'Blue', color: '#2663e9' },
  { id: 'purple', name: 'Purple', color: '#7b3ff2' },

  { id: 'hot-pink', name: 'Hot pink', color: '#f0388c' },
  { id: 'terracotta', name: 'Terracotta', color: '#c4623f' },
  { id: 'mustard', name: 'Mustard', color: '#c9971c' },
  { id: 'sage', name: 'Sage', color: '#7f9a78' },
  { id: 'teal', name: 'Teal', color: '#1d8a8f' },
  { id: 'mauve', name: 'Mauve', color: '#9b6b9e' },

  { id: 'wine', name: 'Wine', color: '#5c1227' },
  { id: 'brown', name: 'Brown', color: '#5a2e18' },
  { id: 'olive', name: 'Olive', color: '#4e4a17' },
  { id: 'forest', name: 'Forest', color: '#12402b' },
  { id: 'navy', name: 'Navy', color: '#0f1f47' },
  { id: 'plum', name: 'Plum', color: '#3a1550' }
]

/**
 * The mixed shades, light ones first. The angle is render/cardColour.ts's: 0
 * is left to right, 90 top to bottom, 45 from the top left corner to the
 * bottom right.
 */
export const MIXED_COLOURS: readonly MixedColour[] = [
  { id: 'candlelight', name: 'Candlelight', color: '#fbf6ea', gradient: { to: '#e6cfae', angle: 90 } },
  { id: 'soft-rose', name: 'Soft rose', color: '#fde6ea', gradient: { to: '#eeaebf', angle: 90 } },
  { id: 'morning-sky', name: 'Morning sky', color: '#ffd3ae', gradient: { via: '#f6c9d8', to: '#b3c8f7', angle: 90 } },
  { id: 'cotton-candy', name: 'Cotton candy', color: '#ffb8dc', gradient: { to: '#a9d2ff', angle: 45 } },
  { id: 'amber', name: 'Amber', color: '#ffd46b', gradient: { to: '#ee6a34', angle: 90 } },
  { id: 'dusk', name: 'Dusk', color: '#3b1d6e', gradient: { via: '#d6457a', to: '#ffb35c', angle: 90 } },
  { id: 'nightclub', name: 'Nightclub', color: '#ff2e93', gradient: { to: '#6a2cff', angle: 45 } },
  { id: 'electric', name: 'Electric', color: '#00d4ff', gradient: { to: '#3a2bff', angle: 45 } },
  { id: 'lime-pop', name: 'Lime pop', color: '#d7f53a', gradient: { to: '#0fb587', angle: 45 } },
  { id: 'deep-sea', name: 'Deep sea', color: '#1aa6a6', gradient: { to: '#0e2f5e', angle: 90 } },
  { id: 'night-blue', name: 'Night blue', color: '#0b1026', gradient: { to: '#2a478f', angle: 90 } },
  { id: 'dark-stage', name: 'Dark stage', color: '#08080a', gradient: { via: '#3f434e', to: '#08080a', angle: 0 } }
]

/**
 * The glows: `color` is around, `to` is the centre, so a build that knows only
 * flat cards draws a quiet dark one. White words read on the first seven, dark
 * words on the last.
 */
export const GLOW_COLOURS: readonly MixedColour[] = [
  { id: 'blue-glow', name: 'Blue glow', color: '#07080d', gradient: { to: '#1f49d8', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'purple-glow', name: 'Purple glow', color: '#0a0711', gradient: { to: '#6a2bd9', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'pink-glow', name: 'Pink glow', color: '#0e070b', gradient: { to: '#b92c74', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'red-glow', name: 'Red glow', color: '#0d0707', gradient: { to: '#b02424', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'amber-glow', name: 'Amber glow', color: '#0e0a06', gradient: { to: '#a05a18', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'green-glow', name: 'Green glow', color: '#060c09', gradient: { to: '#13774c', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } } },
  { id: 'light-from-above', name: 'Light from above', color: '#08090c', gradient: { to: '#46566f', angle: 90, round: { x: 0.5, y: 0, size: 1, centre: 'to' } } },
  { id: 'warm-light', name: 'Warm light', color: '#e8cfae', gradient: { to: '#fff8ea', angle: 90, round: { x: 0.5, y: 0.5, size: 1, centre: 'to' } } }
]

const BY_ID = new Map<string, CardColour | MixedColour>([...FLAT_COLOURS, ...MIXED_COLOURS, ...GLOW_COLOURS].map((colour) => [colour.id, colour]))

/** A card's colours by its id: flat, mixed or a glow. */
export const cardColourById = (id: string): CardColour | MixedColour | undefined => BY_ID.get(id)
