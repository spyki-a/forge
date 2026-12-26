import { useRef, type ReactNode } from 'react'
import type { TextSpec } from '@shared/timeline'
import { newWordColour, withWordColour, wordAfter, wordsOnCard } from '@shared/render/wordColour'
import { inOneStep, useEditor } from '../store'
import { stepStarts, writeInStep } from '../oneStep'

/** A pasted script has thousands of words, and each is a button drawn again at every key. */
const SHOWN = 200

/**
 * The words of a text card, each a chip: a click gives the word a colour of
 * its own or takes it off, and a coloured one's dot is its colour well.
 *
 * The box is two rows high whatever the card says, and scrolls. A press here
 * takes the focus from the box on the picture, whose words land in the store
 * between that press and its release: a taller box would have moved every
 * button under it, and the click would have fallen on a neighbour. For the
 * same reason a press remembers the words it was made on, and its click goes
 * to the word that was pressed, wherever the new words have put it.
 */
export function WordColours({ clipId, spec }: { clipId: string; spec: TextSpec }): ReactNode {
  const setText = useEditor((s) => s.setText)
  const words = wordsOnCard(spec)
  /** The last press in the box: the words as they stood, and the word when it was on one's button. */
  const press = useRef<{ content: string; word: number | null } | null>(null)
  /** The word whose colours are open. They close when typing brings a plain word to its place; when it brings a coloured one they stay, at a dot that is that word's. */
  const well = useRef<{ content: string; word: number } | null>(null)

  const paint = (word: number, color: string | null): void => void setText(clipId, withWordColour(spec, word, color))
  /** The first of a click's own, and never the second of a double-click, which took the colour off again. A key's click has a detail of 0. */
  const once = (e: { detail: number }): boolean => e.detail < 2
  /** New words came in between this click's press and itself: what is under the pointer is not what was pressed. */
  const late = (e: { detail: number }): boolean => e.detail > 0 && press.current !== null && press.current.content !== spec.content
  const toggle = (word: number | null): void => {
    press.current = null
    // A step of its own: the words the press took out of the box on the picture landed a moment ago, and one undo took both.
    if (word !== null) inOneStep({}, () => paint(word, words[word].color === undefined ? newWordColour(spec) : null))
  }

  return (
    <div className="space-y-1">
      <p className="text-[10px] leading-snug text-ink-600">Click a word to give it a colour. Its dot changes the colour.</p>
      <div
        className="flex h-[46px] flex-wrap content-start gap-1 overflow-y-auto"
        onPointerDownCapture={() => (press.current = { content: spec.content, word: null })}
        // A late click falls on whatever stands there now, or on the box itself when that is another element than the pressed one.
        onClick={(e) => {
          const from = press.current
          if (once(e) && late(e) && from && from.word !== null) toggle(wordAfter(from.content, from.word, spec.content))
        }}
      >
        {words.slice(0, SHOWN).map(({ text, color }, word) => (
          <span
            key={word}
            className={`flex h-5 max-w-full items-center rounded text-[10.5px] ${color === undefined ? 'bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-ink-100' : 'bg-stage text-ink-950'}`}
          >
            <button
              onPointerDown={() => (press.current = { content: spec.content, word })}
              onClick={(e) => {
                if (once(e) && !late(e)) toggle(word)
              }}
              aria-pressed={color !== undefined}
              title={color === undefined ? 'Give this word a colour of its own' : "Take this word's own colour off"}
              className="flex h-full min-w-0 items-center gap-1 pl-1.5 pr-1"
            >
              <span className="truncate">{text}</span>
              {/* A plain word's ring takes the dot's room, or the word would slide and a double-click's second click open the colours. */}
              {color === undefined && <span className="mr-0.5 size-3 shrink-0 rounded-full border border-ink-500" />}
            </button>
            {color !== undefined && (
              <input
                type="color"
                value={color}
                title="Change this word's colour"
                {...stepStarts}
                onClick={(e) => {
                  if (!once(e) || late(e)) e.preventDefault()
                  else well.current = { content: spec.content, word }
                }}
                onChange={(e) => {
                  const from = well.current ?? { content: spec.content, word }
                  const at = from.content === spec.content ? word : wordAfter(from.content, from.word, spec.content)
                  if (at !== null) writeInStep(e, () => paint(at, e.target.value))
                }}
                className="mr-1.5 size-3 shrink-0 cursor-pointer [&::-webkit-color-swatch]:rounded-full"
              />
            )}
          </span>
        ))}
        {words.length > SHOWN && (
          <p className="w-full text-[10px] leading-snug text-ink-600">{`Only the first ${SHOWN} words can have a colour of their own.`}</p>
        )}
      </div>
    </div>
  )
}
