import { useRef, useState, type ReactNode } from 'react'
import { titleLineStep, type TitleLineBox, type TitleLineEvent } from '../titleLine'

/**
 * One line of a title's text (docs/POLISH.md Round 3, item 12), and the
 * Clippings panel's highlighted word (Round 10, item 10.22).
 *
 * The box shows its OWN draft, not the store's words: it writes them on each
 * key (never in the middle of an input method's composition, and once when
 * the composition ends), and takes the store's words only when they differ
 * from what it last wrote (an undo, a redo) and no composition is open
 * (`titleLineStep`). So the box's value is never rewritten under the person
 * typing: the caret stays where it is, the box keeps its own Undo, and a
 * composition is never cut. `toStore` is for a box whose words are kept in
 * another form (capitals): the draft stays as it was typed.
 */
export function TitleLine({
  text,
  placeholder,
  className,
  toStore,
  onFocus,
  onWrite
}: {
  text: string
  placeholder: string
  className: string
  toStore?: (typed: string) => string
  onFocus?: () => void
  onWrite: (text: string) => void
}): ReactNode {
  const box = useRef<TitleLineBox>({ draft: text, lastWritten: text, composing: false })
  const [, shown] = useState(0)
  // The store's words for this line, taken in only as titleLineStep allows; the same answer however often it is asked.
  box.current = titleLineStep(box.current, { kind: 'store', text }).box
  const apply = (event: TitleLineEvent): void => {
    const next = titleLineStep(box.current, event, toStore)
    box.current = next.box
    if (next.write !== null) onWrite(next.write)
    shown((n) => n + 1)
  }
  return (
    <input
      value={box.current.draft}
      onFocus={onFocus}
      onChange={(e) =>
        apply({ kind: 'input', value: e.target.value, composing: (e.nativeEvent as { isComposing?: boolean }).isComposing === true })
      }
      onCompositionStart={() => apply({ kind: 'compositionstart' })}
      onCompositionEnd={(e) => apply({ kind: 'compositionend', value: e.currentTarget.value })}
      placeholder={placeholder}
      className={className}
    />
  )
}
