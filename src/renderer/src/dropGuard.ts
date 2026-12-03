/**
 * A drop outside the three drop areas does nothing (security review
 * 2026-12-01, B1).
 *
 * Chromium's own answer to a file or a link let go where no page code took it
 * is to OPEN it in the window: a photo dropped on the Shelf replaced the
 * editor with the photo, and a stranger's .html or .svg ran with the app's
 * bridge. The Upload panel, the picture and the timeline take their drops in
 * their own handlers, which run first (React listens on the root, below the
 * document); this runs after them, on the document, and only for a drag or a
 * drop none of them took: nothing is dropped, and the pointer shows so.
 *
 * Main refuses the navigation too (main/windowGuard.ts): this is the half
 * that keeps the drop from starting one.
 */

/** The part of a drag event the guard reads and changes. */
export interface StrayDrag {
  defaultPrevented: boolean
  preventDefault: () => void
  dataTransfer?: { dropEffect: string; types?: ArrayLike<string> | readonly string[] } | null
  target?: unknown
}

/** The kinds of input the browser types dragged words into (an input with no type is a text box). */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set(['', 'text', 'search', 'url', 'email', 'number', 'password', 'tel'])

/**
 * A text box someone can type in (a text input, a text area, an editable
 * block): where the browser's own drop puts the dragged words in, and opens
 * nothing. A slider, a check box, a colour well or a button is not one, and
 * neither is a box that is read-only or switched off: a link dropped there
 * would be opened, so it is refused like anywhere else.
 */
function isTextBox(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false
  const el = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown; readOnly?: unknown; disabled?: unknown }
  if (el.isContentEditable === true) return true
  if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false
  if (el.readOnly === true || el.disabled === true) return false
  if (el.tagName === 'TEXTAREA') return true
  const type = typeof el.type === 'string' ? el.type.toLowerCase() : ''
  return TEXT_INPUT_TYPES.has(type)
}

/** Files are being dragged (from the disk), as against words or a link. */
function carriesFiles(event: StrayDrag): boolean {
  const types = event.dataTransfer?.types
  return types !== undefined && Array.from(types).includes('Files')
}

/**
 * A dragover or a drop no drop area took: refused, so the browser does not
 * open what was dropped. One a drop area took is left exactly as it set it,
 * and words or a link dragged into a text box still go in (the browser types
 * them; it opens nothing). Files are refused even over a text box.
 */
export function refuseStrayDrag(event: StrayDrag): void {
  if (event.defaultPrevented) return
  if (isTextBox(event.target) && !carriesFiles(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
}

/** On the editor's document, after the drop areas (bubble phase): returns the way to take it off. */
export function installDropGuard(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void {
  const listener = (event: Event): void => refuseStrayDrag(event as unknown as StrayDrag)
  target.addEventListener('dragover', listener)
  target.addEventListener('drop', listener)
  return () => {
    target.removeEventListener('dragover', listener)
    target.removeEventListener('drop', listener)
  }
}
