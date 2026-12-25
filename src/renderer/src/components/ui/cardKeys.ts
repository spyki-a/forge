import { useEffect, type RefObject } from 'react'
import { isTextEntry } from '@shared/textEntry'

/*
 * The one rule for the keyboard while a card is over the editor: Settings, the
 * setup card, the Report card (N3 of UI Round 2) and the keyboard's own list.
 *
 * A key pressed INSIDE the card stops at its edge (`stopInside`), but Escape,
 * which is its way out. A key pressed ANYWHERE ELSE while the card is on top is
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

/** Keeps the card's place. Returns the way to stop. */
function keepPlace(card: Card): () => void {
  const el = card.current
  if (!el) return () => undefined
  const note = (at: EventTarget | null): void => {
    // The card itself is where the rule puts the focus, not where the person was.
    if (at === el || !el.contains(at as Node | null)) return
    const place: Element[] = []
    for (let up = at as Element | null; up && up !== el; up = up.parentElement) place.push(up)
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
  useEffect(() => {
    const undo = [guardWindow(card, covered), holdFocus(card, covered), keepPlace(card)]
    return () => undo.forEach((stop) => stop())
  }, [card, covered])
}

/** The card's own onKeyDown: what is pressed inside it stays inside it, but Escape. */
export function stopInside(e: { key: string; shiftKey: boolean; currentTarget: HTMLElement; preventDefault: () => void; stopPropagation: () => void }): void {
  if (e.key !== 'Escape') e.stopPropagation()
  keepTabInside(e, e.currentTarget)
}

/** What Tab stops at. A radio that is not the chosen one of its group is not a stop: the arrows reach it. */
const STOPS = 'button:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], input:not(:disabled, [type="radio"]:not(:checked))'
/** Node.DOCUMENT_POSITION_FOLLOWING. */
const FOLLOWING = 4

/**
 * Tab goes round inside the card: past its last stop is its first, and back
 * from its first is its last. With the focus on the card itself it goes on from
 * the place kept: the thing last used, greyed or not, or, when that has gone,
 * the nearest part of the card that held it.
 */
export function keepTabInside(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>, card: HTMLElement | null): void {
  if (e.key !== 'Tab' || !card) return
  const active = document.activeElement ?? card
  const at = active === card ? (places.get(card)?.find((el) => card.contains(el)) ?? card) : active
  const stops = [...card.querySelectorAll<HTMLElement>(STOPS)]
  const left = stops.filter((stop) => stop !== at && ((e.shiftKey ? stop.compareDocumentPosition(at) : at.compareDocumentPosition(stop)) & FOLLOWING) !== 0)
  // In between, the browser moves it itself.
  if (left.length > 0 && active !== card) return
  e.preventDefault()
  const round = left.length > 0 ? left : stops
  round.at(e.shiftKey ? -1 : 0)?.focus()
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
