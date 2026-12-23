/**
 * The Colour cards tile's colours (UI round 1, 2026-12-23). Data only: a card
 * added from one stores the colour itself, never its id or name, so a colour
 * changed here changes no project already made.
 */

export interface CardColour {
  /** The name in lower case, its spaces as hyphens. */
  id: string
  /** What the swatch is called on screen. */
  name: string
  /** '#rrggbb'. */
  color: string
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

const BY_ID = new Map(FLAT_COLOURS.map((colour) => [colour.id, colour]))

export const cardColourById = (id: string): CardColour | undefined => BY_ID.get(id)
