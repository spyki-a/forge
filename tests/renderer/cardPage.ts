import { pageWindow } from './pageWindow'
import type { El, Mounted } from './cardRunner'

/*
 * A stand-in page for the cards that keep the keyboard (ui/cardKeys.ts), over
 * cardRunner.ts: one focus, the window's key listeners on their way down and
 * back up, the card's own onKeyDown between them, and MutationObserver, which
 * the page runs after what it drew. No layout: what a real press does only the
 * harness page shows.
 *
 * The focus is as the browser gives it (each measured in Chromium 149), or a
 * card that could never have it passed here: `focus()` does nothing on a thing
 * with no tabIndex that is no control, nor on a greyed one, and a thing that is
 * greyed or taken away while it has the focus leaves it to the page. The
 * selectors are answered from what each thing is.
 */

export interface Spot {
  name: string
  nodeType: 1
  tag: string
  localName: string
  type: string
  disabled: boolean
  checked: boolean
  /** As drawn; left out, only a control can have the focus. */
  tabIndex: number | undefined
  isConnected: boolean
  parentElement: Spot | null
  /** Those straight inside it, in the page's order. */
  children: Spot[]
  focus: () => void
  blur: () => void
  /** Itself or the nearest thing around it that keeps its own keys: the one selector asked for. */
  closest: (selector: '[data-own-keys]') => Spot | null
  /** Drawn with `data-own-keys`. */
  ownKeys: boolean
  contains: (other: unknown) => boolean
  /** Those inside it, in the page's order, however deep. */
  inside: Spot[]
  querySelector: (selector: string) => Spot | null
  querySelectorAll: (selector: string) => Spot[]
  compareDocumentPosition: (other: Spot) => number
  addEventListener: (type: string, listener: Listener) => void
  removeEventListener: (type: string, listener: Listener) => void
}

type Listener = (e: unknown) => void

const CONTROLS = ['button', 'input', 'select', 'textarea', 'a']

/** A selector's list, parted at its own commas and not at those inside a :not(). */
function list(selector: string): string[] {
  const parts = ['']
  let deep = 0
  for (const c of selector) {
    deep += Number(c === '(') - Number(c === ')')
    if (c === ',' && deep === 0) parts.push('')
    else parts[parts.length - 1] += c
  }
  return parts.map((part) => part.trim())
}

/** One of the selectors STOPS is made of: a tag, [type="x"], [href], [tabindex="-1"], :disabled, :checked and :not() of those. Another throws: teach it here. */
function matches(at: Spot, selector: string): boolean {
  return list(selector).some((part) => {
    let rest = part
    let all = true
    const take = (pattern: RegExp): RegExpExecArray | null => {
      const found = pattern.exec(rest)
      if (found) rest = rest.slice(found[0].length)
      return found
    }
    while (rest !== '') {
      const tag = take(/^[a-z]+/)
      const type = tag ? null : take(/^\[type="([a-z]+)"\]/)
      const href = tag || type ? null : take(/^\[href\]/)
      const passed = tag || type || href ? null : take(/^\[tabindex="-1"\]/)
      const state = tag || type || href || passed ? null : take(/^:(disabled|checked)/)
      const not = tag || type || href || passed || state ? null : take(/^:not\(((?:[^()]|\([^()]*\))*)\)/)
      if (tag) all &&= at.tag === tag[0]
      else if (type) all &&= at.type === type[1]
      else if (href) all &&= at.tag === 'a'
      else if (passed) all &&= at.tabIndex === -1
      else if (state) all &&= state[1] === 'disabled' ? at.disabled : at.checked
      else if (not) all &&= !matches(at, not[1])
      else throw new Error(`the stand-in page does not know "${rest}"`)
    }
    return all
  })
}

export function cardPage() {
  const presses = pageWindow()
  const order: Spot[] = []
  const heard = new Map<Spot, { type: string; listener: Listener }[]>()
  /** What listens on the window, on the way down, for a press or for the focus moving. */
  const down = new Map<string, Set<Listener>>()
  const onWindow = (type: string, target: Spot): void => [...(down.get(type) ?? [])].forEach((l) => l({ target }))
  /** An event on its way up from a thing, to whatever holds it and listens. */
  const send = (type: string, target: Spot): void => {
    for (const [at, listeners] of heard) if (at.contains(target)) for (const l of [...listeners]) if (l.type === type) l.listener({ target })
  }
  /** A thing on the page, in the order they are made; those `inside` it are made first. A button unless `is` says otherwise. */
  const spot = (name: string, inside: Spot[] = [], is: Partial<Pick<Spot, 'tag' | 'type' | 'disabled' | 'checked' | 'tabIndex' | 'ownKeys'>> = {}): Spot => {
    const at: Spot = {
      name,
      nodeType: 1,
      tag: 'button',
      type: '',
      disabled: false,
      checked: false,
      tabIndex: undefined,
      ownKeys: false,
      ...is,
      localName: is.tag ?? 'button',
      isConnected: true,
      parentElement: null,
      focus: () => {
        if (!at.isConnected || at.disabled || (at.tabIndex === undefined && !CONTROLS.includes(at.tag))) return
        document.activeElement = at
        onWindow('focusin', at)
        send('focusin', at)
      },
      blur: () => {
        if (document.activeElement === at) document.activeElement = document.body
      },
      closest: () => {
        for (let up: Spot | null = at; up; up = up.parentElement) if (up.ownKeys) return up
        return null
      },
      get children() {
        return order.filter((other) => other.parentElement === at && at.inside.includes(other))
      },
      contains: (other) => other === at || at.inside.includes(other as Spot),
      inside,
      querySelector: () => null,
      querySelectorAll: (selector) => order.filter((other) => at.inside.includes(other) && matches(other, selector)),
      // Node's bits: 4 following (and 16 contained by), 2 preceding (and 8 contains).
      compareDocumentPosition: (other) => (at.inside.includes(other) ? 20 : other.inside.includes(at) ? 10 : order.indexOf(other) > order.indexOf(at) ? 4 : 2),
      addEventListener: (type, listener) => void heard.set(at, [...(heard.get(at) ?? []), { type, listener }]),
      removeEventListener: (type, listener) => void heard.set(at, (heard.get(at) ?? []).filter((l) => !(l.type === type && l.listener === listener)))
    }
    for (const child of inside) child.parentElement ??= at
    order.push(at)
    return at
  }
  const document = { activeElement: null as Spot | null, body: null as unknown as Spot }
  document.body = spot('the page', [], { tag: 'body', tabIndex: 0 })
  document.activeElement = document.body

  let keys: { fn: Listener; capture: boolean }[] = []
  const watching = new Set<() => void>()
  class MutationObserver {
    run: () => void
    constructor(run: () => void) {
      this.run = run
    }
    observe(): void {
      watching.add(this.run)
    }
    disconnect(): void {
      watching.delete(this.run)
    }
  }

  const window = {
    addEventListener: (type: string, fn: Listener, capture?: boolean): void => {
      if (type === 'keydown') keys.push({ fn, capture: capture === true })
      else if (type === 'focusin' || type === 'pointerdown') down.set(type, (down.get(type) ?? new Set()).add(fn))
      else presses.window.addEventListener(type, fn, capture)
    },
    removeEventListener: (type: string, fn: Listener, capture?: boolean): void => {
      if (type === 'focusin' || type === 'pointerdown') down.get(type)?.delete(fn)
      else if (type === 'keydown') keys = keys.filter((l) => !(l.fn === fn && l.capture === (capture === true)))
      else presses.window.removeEventListener(type, fn, capture)
    }
  }

  return {
    window,
    document,
    MutationObserver,
    spot,
    /** A press that greys the thing it is on. */
    greyed: (at: Spot): void => {
      at.disabled = true
      if (document.activeElement === at) document.activeElement = document.body
    },
    /** Something taken off the page, with what is in it. */
    gone: (at: Spot): void => {
      for (const one of [at, ...at.inside]) {
        one.isConnected = false
        if (document.activeElement === one) document.activeElement = document.body
        for (const other of order) if (other !== at && !at.inside.includes(other)) other.inside = other.inside.filter((i) => i !== one)
      }
    },
    /** A mouse press on a thing: the focus goes to it, or to the nearest thing around it that can have it. `cancelled`: by the thing itself, as the timeline does, and the focus stays where it was. */
    mouse: (at: Spot, cancelled = false): void => {
      onWindow('pointerdown', at)
      send('mousedown', at)
      if (cancelled) return
      for (let up: Spot | null = at; up; up = up.parentElement) {
        up.focus()
        if (document.activeElement === up) return
      }
      document.activeElement = document.body
    },
    /** pageWindow.ts: a mouse press of a burst, and whether the page hears it. */
    press: presses.press,
    /** What listens on the window for keys, and on the page's things. */
    keyListeners: (): number => keys.length + [...heard.values()].reduce((n, l) => n + l.length, 0),
    watching: (): number => watching.size,
    /** Something in the card came or went, and React has drawn it. */
    changed: (): void => watching.forEach((run) => run()),
    /**
     * A key on whatever has the focus, through the page: the window on its way
     * down, the card's own handler when the focus is in it, the window on its
     * way up. `heard`: the editor's shortcuts got it (they listen there).
     * `isComposing`: in the middle of a word being put together (Telugu, Hindi).
     */
    key: (key: string, m: Mounted, card: Spot, shiftKey = false, isComposing = false): { heard: boolean; prevented: boolean } => {
      const target = document.activeElement
      const inside = card.contains(target)
      let stopped = false
      const e = {
        key,
        shiftKey,
        isComposing,
        nativeEvent: { isComposing },
        target,
        currentTarget: card,
        defaultPrevented: false,
        stopPropagation: () => void (stopped = true),
        preventDefault: () => void (e.defaultPrevented = true)
      }
      const listeners = [...keys]
      for (const l of listeners.filter((l) => l.capture)) l.fn(e)
      if (!stopped && inside) {
        const drawn = m.all().filter((el: El) => 'data-own-keys' in el.props && (el.props.ref as { current: unknown } | undefined)?.current === card)
        if (drawn.length !== 1) throw new Error(`${drawn.length} cards that keep their keys drawn as ${card.name}`)
        ;(drawn[0].props.onKeyDown as Listener)(e)
      }
      if (!stopped) for (const l of listeners.filter((l) => !l.capture)) l.fn(e)
      m.render()
      return { heard: !stopped, prevented: e.defaultPrevented }
    }
  }
}
