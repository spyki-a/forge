/**
 * Which edge of the frame a Library title belongs at (Round 5 item 8), from
 * where its template draws: the middle of its drawn rows in the top third of
 * the template is a header, in the bottom third a footer, and anything else
 * (a band across the middle, a full-frame card) stays centred.
 *
 * Read from the template's own picture rather than its name, so a title named
 * nothing like "Header" (a grey box, a ribbon, a rating badge) and a pack's
 * later titles take the same rule. `top` is the first drawn row, `bottom` one
 * past the last, `height` the template's; nothing drawn is centred.
 *
 * The edge is the TEMPLATE's, read before its words are filled in.
 */
export type TitleEdge = 'top' | 'centre' | 'bottom'

export function titleEdge(top: number, bottom: number, height: number): TitleEdge {
  if (!(height > 0) || !(bottom > top) || top < 0) return 'centre'
  const middle = (top + bottom) / 2
  if (middle < height / 3) return 'top'
  if (middle > (height * 2) / 3) return 'bottom'
  return 'centre'
}
