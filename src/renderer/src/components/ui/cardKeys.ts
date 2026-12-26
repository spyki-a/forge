import { useEffect, useState, type RefObject } from 'react'
import { isTextEntry } from '@shared/textEntry'

/*
 * The one rule for the keyboard while a card is over the editor: Settings, the
 * setup card, the Report card (N3 of UI Round 2) and the keyboard's own list.
 *
 * A key pressed INSIDE the card stops at its edge (`stopInside`), but Escape,
 * which is its way out (while a Telugu or a Hindi word is being put together it
 * is the keyboard's own, and the card stays). A key pressed ANYWHERE ELSE while the card is on top is
 * stopped on its way down, before the editor's shortcuts see it, and the card
 * takes the focus back (`guardWindow`). The focus leaves a card without any
 * press outside it: a press on plain words puts it on the page, and so does a
 * button that takes itself off the screen (measured in Chrome 156), and there
 * Backspace deletes the selected clip under the card. `holdFocus` puts it back
 * in the same step, before the next key.
 *
 * The focus given back is the whole card's, and Tab would start at its top
 * again: after Remove, the question it opened was four stops away (measured in
 * Chromium 149). So the card remembers where the person was (`keepPlace`), and
 * Tab goes on from there.
 *
 * A card that goes leaves the focus to the page, and whoever was typing when
 * they opened it from the menu, in a note or a caption, would go on typing into
 * the timeline. So it goes back to what had it.
 *
 * The page cannot stop the MENU's keys: Delete and Cmd+X are the Edit menu's
 * too, so main is told whose they are (`menuTextFocus`, App.tsx).
 */

type Card = RefObject<HTMLElement | null>

/**
 * Whether the window's capture listener stops a key: not while a card over
 * this one is open, never Escape (the card's way out), never a key pressed
 * inside the card (its own fields and presses keep their keys).
 */
export function setupStops(key: string, target: EventTarget | null, card: Pick<Node, 'contains'> | null, covered: boolean): boolean {
  if (covered || key === 'Escape') return false
  // A node (its nodeType) and inside the card; the window or the document as target is outside it.
  if (card && typeof (target as { nodeType?: unknown } | null)?.nodeType === 'number' && card.contains(target as Node)) return false
  return true
}

/**
 * The window's capture listener (setupStops says which keys): it runs
 * before the editor's shortcuts (tinykeys listens on the window, bubbling),
 * stops the key there and gives the card the focus back. Returns its removal.
 */
function guardWindow(card: Card, covered: RefObject<boolean>): () => void {
  const guard = (e: KeyboardEvent): void => {
    if (!setupStops(e.key, e.target, card.current, covered.current === true)) return
    e.stopPropagation()
    card.current?.focus()
    keepTabInside(e, card.current)
  }
  window.addEventListener('keydown', guard, true)
  return () => window.removeEventListener('keydown', guard, true)
}

/** The card takes the focus when the thing in it that had the focus has gone. Returns the way to stop. */
function holdFocus(card: Card, covered: RefObject<boolean>): () => void {
  const el = card.current
  if (!el) return () => undefined
  const seen = new MutationObserver(() => {
    const active = document.activeElement
    if (covered.current !== true && (active === null || active === document.body)) el.focus()
  })
  seen.observe(el, { childList: true, subtree: true })
  return () => seen.disconnect()
}

/** Where the person is in a card: what they last pressed or had the focus on, then what holds it, out to the card. */
const places = new WeakMap<Element, Element[]>()

/** The other rows of a list: those after this one, then those before it, the nearest first. */
function rowsBy(row: Element): Element[] {
  const rows = [...(row.parentElement?.children ?? [])]
  const at = rows.indexOf(row)
  return [...rows.slice(at + 1), ...rows.slice(0, at).reverse()]
}

/** Keeps the card's place. Returns the way to stop. */
function keepPlace(card: Card): () => void {
  const el = card.current
  if (!el) return () => undefined
  const note = (at: EventTarget | null): void => {
    // The card itself is where the rule puts the focus, not where the person was.
    if (at === el || !el.contains(at as Node | null)) return
    const place: Element[] = []
    for (let up = at as Element | null; up && up !== el; up = up.parentElement) {
      place.push(up)
      // A row that goes leaves the person at the next one: from the list, Tab began at its first.
      if (up.localName === 'li') place.push(...rowsBy(up))
    }
    places.set(el, place)
  }
  const here = (e: Event): void => note(e.target)
  note(document.activeElement)
  // The press too: one on plain words gives the focus to the card, and Tab goes on from those words.
  for (const type of ['focusin', 'mousedown']) el.addEventListener(type, here)
  return () => {
    for (const type of ['focusin', 'mousedown']) el.removeEventListener(type, here)
  }
}

/** All of it, for as long as the card is drawn. `covered` says a card over this one is open: the keys and the focus are that one's. */
export function useCardFocus(card: Card, covered: RefObject<boolean>): void {
  // Read as the card is first drawn: a box of its own with autoFocus has the focus before any effect runs.
  const [had] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)))
  useEffect(() => {
    const undo = [guardWindow(card, covered), holdFocus(card, covered), keepPlace(card)]
    return () => undo.forEach((stop) => stop())
  }, [card, covered])
  useEffect(
    () => () => {
      // Not from another card that has it by now.
      if (had && (document.activeElement === null || document.activeElement === document.body)) had.focus({ preventScroll: true })
    },
    [had]
  )
}

/** The card's own onKeyDown: what is pressed inside it stays inside it, but Escape. */
export function stopInside(e: { key: string; shiftKey: boolean; currentTarget: HTMLElement; preventDefault: () => void; stopPropagation: () => void }): void {
  if (e.key !== 'Escape') e.stopPropagation()
  keepTabInside(e, e.currentTarget)
}

/** What Tab stops at. The arrows reach the rest of a group: a radio that is not the chosen one, a tab or a day with -1. */
const STOPS = 'button:not(:disabled, [tabindex="-1"]), select:not(:disabled), textarea:not(:disabled), a[href], input:not(:disabled, [type="radio"]:not(:checked))'
/** Node.DOCUMENT_POSITION_FOLLOWING. */
const FOLLOWING = 4

/**
 * What Tab stops at in a card, and those of them it has not passed yet: from
 * what has the focus, or, with the focus on the card itself, from the place
 * kept: the thing last used, greyed or not, or, when that has gone, the nearest
 * part of the card that held it.
 */
function stopsFrom(card: HTMLElement, back: boolean): { stops: HTMLElement[]; left: HTMLElement[] } {
  const active = document.activeElement ?? card
  const at = active === card ? (places.get(card)?.find((el) => card.contains(el)) ?? card) : active
  const stops = [...card.querySelectorAll<HTMLElement>(STOPS)]
  const left = stops.filter((stop) => stop !== at && ((back ? stop.compareDocumentPosition(at) : at.compareDocumentPosition(stop)) & FOLLOWING) !== 0)
  return { stops, left }
}

type TabPress = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>

/** Tab goes round inside the card: past its last stop is its first, and back from its first is its last. */
export function keepTabInside(e: TabPress, card: HTMLElement | null): void {
  if (e.key !== 'Tab' || !card) return
  const { stops, left } = stopsFrom(card, e.shiftKey)
  // In between, the browser moves it itself.
  if (left.length > 0 && (document.activeElement ?? card) !== card) return
  e.preventDefault()
  const round = left.length > 0 ? left : stops
  round.at(e.shiftKey ? -1 : 0)?.focus()
}

/**
 * And in a panel that holds nobody (`usePanelFocus`) it goes on from the place
 * kept, and out: Done, Delete it and Save each take their own button away, and
 * from the panel's top the next reminder was up to 24 stops off (measured in
 * Chromium). Past the last stop, and back from the first, the browser's own Tab
 * goes on to what stands beside the panel.
 */
export function tabFromPlace(e: TabPress, panel: HTMLElement | null): void {
  if (e.key !== 'Tab' || !panel || document.activeElement !== panel) return
  const { stops, left } = stopsFrom(panel, e.shiftKey)
  const next = left.at(e.shiftKey ? -1 : 0)
  if (next) e.preventDefault()
  ;(next ?? (e.shiftKey ? undefined : stops.at(-1)))?.focus()
}

/**
 * Whether the Edit menu's keys are the page's own and not the timeline's
 * (main/menu.ts `editSubmenu`, sent as `textFocus`): in a text box, while a
 * card is over the editor, or with the focus in a panel that keeps its keys
 * (`data-own-keys`). With text boxes alone, Delete pressed on one of a card's
 * buttons took out the clip selected under the card.
 */
export function menuTextFocus(active: Element | null, cardOpen: boolean): boolean {
  return cardOpen || isTextEntry(active) || (active?.closest('[data-own-keys]') ?? null) !== null
}

/**
 * For a panel that stands open while the person goes on editing, the Notepad:
 * the editor keeps its keyboard, so none of `useCardFocus` but its other half,
 * and only while the person is IN the panel. A key pressed inside stops at the
 * panel's edge (its own onKeyDown); what would let the next one past is the
 * focus going to the page by itself, when a press takes its own button away or
 * greys it (measured in Chrome 156), and there Backspace takes out the selected
 * clip. Then the panel takes it, in the same step, and keeps the place, so that
 * Tab goes on from there (`tabFromPlace`, in its onKeyDown).
 *
 * A press outside lets go of whatever had the focus in here, or Space, S and
 * Delete would go on being the panel's after it: the timeline cancels its
 * presses, which leaves the focus where it was, and `releaseFieldFocus` lets go
 * of text boxes alone. Not a press on another thing that keeps its own keys: a
 * reminder is answered with the caret left in the note.
 */
export function usePanelFocus(panel: Card): void {
  useEffect(() => {
    const el = panel.current
    if (!el) return
    // An open note has taken it already.
    let inside = el.contains(document.activeElement)
    const focus = (e: Event): void => {
      inside = el.contains(e.target as Node | null)
    }
    const press = (e: Event): void => {
      if ((e.target as Element | null)?.closest?.('[data-own-keys]')) return
      const active = document.activeElement as HTMLElement | null
      if (active && el.contains(active)) active.blur()
      inside = false
    }
    const seen = new MutationObserver(() => {
      const active = document.activeElement
      if (inside && (active === null || active === document.body)) el.focus({ preventScroll: true })
    })
    window.addEventListener('focusin', focus, true)
    window.addEventListener('pointerdown', press, true)
    seen.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })
    const forget = keepPlace(panel)
    // Opened: a key pressed now is this one's, and Escape shuts it.
    if (!inside) el.focus({ preventScroll: true })
    return () => {
      forget()
      window.removeEventListener('focusin', focus, true)
      window.removeEventListener('pointerdown', press, true)
      seen.disconnect()
    }
  }, [panel])
}
