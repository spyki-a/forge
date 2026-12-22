/*
 * A title line's box (components/TitleLine.tsx, docs/POLISH.md Round 3,
 * item 12): what it shows and when it writes, as a pure step so the rule can
 * be held by a test with no page.
 *
 * The box used to show the store's words, and the store took them only after
 * the picture was drawn: every key was put back, a letter lost and the caret
 * sent to the end. Now it shows its own draft. It writes on each key, but
 * never in the middle of an input method's composition (that would make
 * half-composed letters into undo steps and the store's echo would cut the
 * composition); the composition's end writes once. It takes the store's
 * words only when they are not the echo of its own last write and no
 * composition is open — an undo, a redo, a change made elsewhere.
 */

export interface TitleLineBox {
  /** What the box shows. */
  draft: string
  /** What the box last wrote to the store (or took from it). */
  lastWritten: string
  /** An input method's composition is open in the box. */
  composing: boolean
}

export type TitleLineEvent =
  | { kind: 'input'; value: string; composing: boolean }
  | { kind: 'compositionstart' }
  | { kind: 'compositionend'; value: string }
  | { kind: 'store'; text: string }

/**
 * The box after `event`, and the words to write to the store (null: write
 * nothing). `toStore` is the form the store keeps them in: what is written
 * and echoed back is that, while the draft stays as it was typed.
 */
export function titleLineStep(
  box: TitleLineBox,
  event: TitleLineEvent,
  toStore: (typed: string) => string = (typed) => typed
): { box: TitleLineBox; write: string | null } {
  switch (event.kind) {
    case 'input': {
      if (event.composing || box.composing) return { box: { ...box, draft: event.value }, write: null }
      return written(box, event.value, toStore(event.value))
    }
    case 'compositionstart':
      return { box: { ...box, composing: true }, write: null }
    case 'compositionend':
      return written({ ...box, composing: false }, event.value, toStore(event.value))
    case 'store': {
      // Its own echo, or anything at all while a composition is open: the draft stays.
      if (box.composing || event.text === box.lastWritten) return { box, write: null }
      return { box: { ...box, draft: event.text, lastWritten: event.text }, write: null }
    }
  }
}

/** The draft is `typed`, and `words` are written unless they are what was written last. */
function written(box: TitleLineBox, typed: string, words: string): { box: TitleLineBox; write: string | null } {
  if (words === box.lastWritten) return { box: { ...box, draft: typed }, write: null }
  return { box: { ...box, draft: typed, lastWritten: words }, write: words }
}
