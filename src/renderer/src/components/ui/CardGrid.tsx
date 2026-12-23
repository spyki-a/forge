import { memo, useCallback, useRef, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'

/**
 * A grid of preview cards to choose from: what the Shelf's small tiles open on
 * (UI round 1, 2026-12-23).
 *
 * ONE MODEL for every tile. A click CHOOSES a card and does nothing else; the
 * panel's one button adds the chosen card (shelf/CardPanel.tsx). A double-click
 * on a card, or Enter on it, adds that card at once. Looking through the cards
 * so leaves no clip behind, and no step to undo.
 *
 * The cards are one radio group, across every group of cards in it: one card is
 * chosen, and a heading only parts them for the eye.
 *
 * THE KEYS. One Tab stop, the chosen card. Enter adds however the focus came.
 * The arrows, Home and End choose only when the KEYBOARD brought the focus here
 * (shortcutKeys.ts's rule for a slider): after a click on a card they stay the
 * playhead's. With a modifier they are the editor's too. Space is never taken,
 * so it plays and pauses as it does everywhere. A key the grid takes is
 * cancelled and stopped, or the playhead (tinykeys, on window) would move as well.
 *
 * No store in here, like Tile.tsx. No transform and no filter, for Tile.tsx's
 * reason; the chosen card's ring is the only light on it.
 */

export interface Card {
  id: string
  /** Drawn under the card; on a swatch it is the tooltip and the accessible name. */
  name: string
  /** What the tooltip says after the name. */
  hint?: string
  /**
   * The card's picture, drawn by the app's own code. Anything that touches a
   * canvas, an image or an observer does it in an effect: a card has to render
   * with no window. It fills the box (`absolute inset-0 size-full`).
   */
  face: ReactNode
}

export type CardShape = 'wide' | 'picture' | 'swatch'

export interface CardGroup {
  /** Shown only when the grid holds more than one group. */
  heading?: string
  shape: CardShape
  cards: readonly Card[]
}

export interface CardGridProps {
  /** The tile's id, in `data-card-grid`. */
  id: string
  /** The radio group's name, for a screen reader. */
  label: string
  /** Held still by the caller (module level, or memoised), so a choice redraws two cards and not all of them. */
  groups: readonly CardGroup[]
  /** The chosen card's id. */
  chosen: string
  onChoose: (id: string) => void
  onAdd: (id: string) => void
}

/**
 * The shapes. A table rather than classes passed in, so a caller cannot pair
 * columns and a shape that do not fit. In the 240 px column there are 207 px
 * (12 px of padding a side, 9 px of scrollbar), with 6 px between cards: two
 * `wide` or `picture` cards of about 100 px. A `swatch` is six to a row at
 * every width, because the colours' order is by column, and too small for a
 * name (29 px there).
 */
const CARD_SHAPE = {
  wide: { columns: 'grid-cols-[repeat(auto-fill,minmax(6rem,1fr))]', face: 'aspect-[2/1]', named: true },
  picture: { columns: 'grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]', face: 'aspect-[4/3]', named: true },
  swatch: { columns: 'grid-cols-6', face: 'aspect-square', named: false }
} as const satisfies Record<CardShape, { columns: string; face: string; named: boolean }>

/** The part of a card's box the arrows read. */
export interface CardBox {
  left: number
  top: number
  width: number
}

/** Two cards within this of each other are in one row: a box is a fraction of a pixel out here and there. */
const SAME_ROW = 2

/**
 * Which card a key goes to from card `at`. Left and Right go by one, Home and
 * End to the ends, Up and Down to the nearest card of the next row, read from
 * the cards' own boxes: groups of different shapes and a short last row then
 * need no column count. Nothing wraps: at an end the answer is `at`.
 */
export function nextCard(key: string, boxes: readonly CardBox[], at: number): number {
  const from = boxes[at]
  if (!from) return at
  if (key === 'ArrowLeft') return Math.max(0, at - 1)
  if (key === 'ArrowRight') return Math.min(boxes.length - 1, at + 1)
  if (key === 'Home') return 0
  if (key === 'End') return boxes.length - 1
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return at

  const way = key === 'ArrowDown' ? 1 : -1
  let row = Infinity
  for (const box of boxes) {
    const away = (box.top - from.top) * way
    if (away > SAME_ROW && away < row) row = away
  }
  const middle = from.left + from.width / 2
  let best = at
  let nearest = Infinity
  boxes.forEach((box, i) => {
    if (Math.abs((box.top - from.top) * way - row) > SAME_ROW) return
    const off = Math.abs(box.left + box.width / 2 - middle)
    if (off < nearest) {
      nearest = off
      best = i
    }
  })
  return best
}

const MOVES: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']

export function CardGrid({ id, label, groups, chosen, onChoose, onAdd }: CardGridProps): ReactNode {
  /** The pointer put the focus on a card, so the arrows are the playhead's. `before`: what it was, should the press come to nothing. */
  const byPointer = useRef({ now: false, before: false })

  const onPointer = useCallback((down: boolean) => {
    const focus = byPointer.current
    if (down) focus.before = focus.now
    // A press the browser takes back (a finger that scrolls) moves no focus.
    focus.now = down || focus.before
  }, [])

  const onBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    // The window went to the back: the card keeps the focus, and gets it again as it was.
    if (event.target.ownerDocument.activeElement === event.target) return
    if (event.currentTarget.contains(event.relatedTarget)) return
    byPointer.current.now = false
  }, [])

  const onKey = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, card: string) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const moves = MOVES.includes(event.key) && !byPointer.current.now
      if (event.key !== 'Enter' && !moves) return
      event.preventDefault()
      event.stopPropagation()
      if (!moves) {
        if (!event.repeat) onAdd(card)
        return
      }
      const grid = event.currentTarget.closest('[data-card-grid]')
      if (!grid) return
      const cards = [...grid.querySelectorAll<HTMLButtonElement>('button[data-card]')]
      const at = cards.indexOf(event.currentTarget)
      const to = nextCard(event.key, cards.map((c) => c.getBoundingClientRect()), at)
      const next = cards[to]
      if (to === at || !next?.dataset.card) return
      next.focus()
      onChoose(next.dataset.card)
    },
    [onAdd, onChoose]
  )

  const shown = groups.filter((group) => group.cards.length > 0)
  // The Tab stop is the chosen card; were it not here, the first, or the keyboard could not get in.
  const stop = shown.some((group) => group.cards.some((card) => card.id === chosen)) ? chosen : shown[0]?.cards[0].id
  return (
    <div role="radiogroup" aria-label={label} data-card-grid={id} className="space-y-3" onBlur={onBlur}>
      {shown.map((group, i) => (
        <div key={i}>
          {group.heading && shown.length > 1 && (
            <div className="mb-1.5 text-[10px] uppercase tracking-wide text-ink-600">{group.heading}</div>
          )}
          <div className={`grid gap-1.5 ${CARD_SHAPE[group.shape].columns}`}>
            {group.cards.map((card) => (
              <CardButton
                key={card.id}
                card={card}
                shape={group.shape}
                chosen={card.id === chosen}
                tabStop={card.id === stop}
                onPointer={onPointer}
                onKey={onKey}
                onChoose={onChoose}
                onAdd={onAdd}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * One card. The picture's box has a thin edge (a cream or a white card has none
 * of its own on the cream panel), and the chosen one a blue ring a gap away
 * from it, so the ring reads round a blue card too; the gap and the ring are
 * the 4 px the cards' 6 px gaps leave.
 *
 * The picture takes no pointer events and cannot be dragged: cards do not drag
 * onto the timeline yet, and the browser would drag an `<img>` that nothing
 * there takes.
 */
const CardButton = memo(function CardButton({
  card,
  shape,
  chosen,
  tabStop,
  onPointer,
  onKey,
  onChoose,
  onAdd
}: {
  card: Card
  shape: CardShape
  chosen: boolean
  tabStop: boolean
  onPointer: (down: boolean) => void
  onKey: (event: KeyboardEvent<HTMLButtonElement>, card: string) => void
  onChoose: (id: string) => void
  onAdd: (id: string) => void
}): ReactNode {
  const { face, named } = CARD_SHAPE[shape]
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-label={named ? undefined : card.name}
      data-card={card.id}
      tabIndex={tabStop ? 0 : -1}
      title={card.hint ? `${card.name}: ${card.hint}` : card.name}
      // touch-manipulation: a double tap is a double-click here, not a zoom.
      className="group block w-full min-w-0 touch-manipulation rounded-md"
      onPointerDown={() => onPointer(true)}
      onPointerCancel={() => onPointer(false)}
      onClick={() => onChoose(card.id)}
      onDoubleClick={() => onAdd(card.id)}
      onKeyDown={(event) => onKey(event, card.id)}
    >
      <span
        data-card-face
        aria-hidden
        draggable={false}
        className={`pointer-events-none relative block w-full overflow-hidden rounded-md border ${face} ${
          chosen
            ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-2 ring-offset-ink-950'
            : 'border-ink-700 group-hover:border-ink-600'
        }`}
      >
        {card.face}
      </span>
      {named && (
        <span
          className={`mt-1.5 block truncate text-center text-[9.5px] leading-tight ${
            chosen ? 'text-ink-100' : 'text-ink-400 group-hover:text-ink-200'
          }`}
        >
          {card.name}
        </span>
      )}
    </button>
  )
})
