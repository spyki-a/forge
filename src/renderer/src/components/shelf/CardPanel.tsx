import { useCallback, useRef, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useEditor, type ShelfToolId } from '../../store'
import { CardGrid, type CardGroup } from '../ui/CardGrid'
import { BigButton } from '../ui/Tile'

/** How the cards work, over them. Only where there is something to choose between. */
export const CARDS_HINT = 'Click a card to choose it, then press the button. Double-click adds it at once.'

export interface CardPanelProps {
  id: ShelfToolId
  icon: LucideIcon
  /** The button's words: '+ Text'. */
  button: string
  /** The cards' name, for a screen reader. */
  label: string
  /**
   * The first card is what the button made before there were cards, and it is
   * the one chosen when the tile opens. Hold it still (module level, or
   * useMemo): a new list redraws every card.
   */
  groups: readonly CardGroup[]
  /** Makes card `cardId`'s clip, with the store's own action. Its promise is waited for: see `running`. Held still, as `groups` is. */
  add: (cardId: string, trackId: string, startFrame: number) => Promise<unknown>
  /** The line under the cards. */
  foot?: string
  /** A line over the cards, in the hint's place, for when some that belong here are missing. */
  note?: string
  /** What comes before the button: Card ring's source line. */
  top?: ReactNode
}

/**
 * A Shelf panel of one button and the cards it adds (ui/CardGrid.tsx has the
 * model: a click chooses, the button adds, a double-click or Enter adds at once).
 *
 * The choice is this panel's own: not in the store, not in the project, so it
 * is neither saved nor undone, and leaving the tile forgets it. A click never
 * touches a clip, a selected one included; the Trimmer dock restyles those.
 *
 * The button is in a head of its own over the cards' scroller, so it is in view
 * however far they scroll: adding a clip opens the dock under the Shelf, which
 * can leave this about 120 px. With `top` the panel is a plain block that the
 * Shelf's own box scrolls, or that line would take most of a short panel.
 *
 * The track and the playhead are read at the press. Nothing here is subscribed
 * to the playhead, so playing does not redraw the cards.
 */
export function CardPanel({ id, icon, button, label, groups, add, foot, note, top }: CardPanelProps): ReactNode {
  const [picked, setPicked] = useState<string | null>(null)
  const cards = groups.flatMap((group) => group.cards)
  // A card that has left the list (the looks load a moment later) gives way to the first.
  const chosen = cards.find((card) => card.id === picked) ?? cards[0]
  /**
   * A tile with swatches has the chosen card's name under the button, for a
   * swatch wears none. By the TILE, not by the card chosen: a line that came and
   * went would move the cards between the two clicks of a double-click.
   */
  const nameLine = groups.some((group) => group.shape === 'swatch' && group.cards.length > 0)

  /** One add at a time: a colour waits for its picture before its clip appears, and a second press meanwhile would make a second clip. */
  const running = useRef(false)
  const addCard = useCallback(
    async (cardId: string): Promise<void> => {
      if (running.current) return
      running.current = true
      try {
        const { project, playhead } = useEditor.getState()
        // The highest unlocked video track: text and cards belong on top of the picture. With none, '' and the store says so.
        const video = project.tracks.filter((t) => t.kind === 'video' && !t.locked)
        await add(cardId, video[video.length - 1]?.id ?? '', playhead)
      } finally {
        running.current = false
      }
    },
    [add]
  )
  const onAdd = useCallback((cardId: string): void => void addCard(cardId), [addCard])

  if (!chosen) return null
  const head = (
    <>
      <BigButton
        icon={icon}
        // The second click of a double-click adds nothing: the first add is over by then (`running` is open
        // again), and one look over the same look is a stronger one than its card. A key press has detail 0.
        onClick={(e) => {
          if (e.detail > 1) return
          onAdd(chosen.id)
        }}
        className="w-full"
      >
        {button}
      </BigButton>
      {nameLine && (
        <p data-card-chosen className="truncate text-center text-[10.5px] leading-snug text-ink-300">
          {chosen.name}
        </p>
      )}
    </>
  )
  const body = (
    <>
      {cards.length > 1 && <p className="text-[10.5px] leading-snug text-ink-500">{CARDS_HINT}</p>}
      {note && <p className="text-[10.5px] leading-snug text-ink-300">{note}</p>}
      <CardGrid id={id} label={label} groups={groups} chosen={chosen.id} onChoose={setPicked} onAdd={onAdd} />
      {foot && <p className="text-[10.5px] leading-snug text-ink-500">{foot}</p>}
    </>
  )

  if (top) {
    return (
      <div data-card-panel={id} className="space-y-2.5 p-3">
        {top}
        {head}
        {body}
      </div>
    )
  }
  return (
    <div data-card-panel={id} className="flex h-full flex-col">
      {/* p-3 but underneath, where the scroller brings 4 px of its own: the button stands 12 px over the words. */}
      <div className="shrink-0 space-y-1.5 px-3 pb-2 pt-3">{head}</div>
      {/* Those 4 px are the reach of the chosen card's ring, which this box would cut off a first row. */}
      <div data-card-scroll className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 pb-3 pt-1">
        {body}
      </div>
    </div>
  )
}
