import type { ReactElement, ReactNode } from 'react'

/*
 * A small stand-in for React, for the tests of the Shelf's card panels: the
 * suite has no DOM, and static markup drops every handler. The components run
 * for real, each with its own hooks' state kept between renders; what comes out
 * is the tree of plain elements they draw, handlers and all.
 *
 *     vi.mock('react', async (original) =>
 *       (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
 *
 * then `const m = mountTree(createElement(TextPanel))`, and `cardOf(m, id)`,
 * `addButton(m)` and `fire(m, el, 'onClick')`. Outside `mountTree` the hooks are
 * React's own, so `renderToStaticMarkup` works in the same file. A component
 * that reads a store with a hook needs that store's hook mocked to a plain
 * selector as well (libraryRound8.test.tsx's `selectorOver`): zustand's own
 * hook is the real React's. `getState()` needs nothing.
 *
 * Only types are imported from React here: this file is loaded while React is
 * being mocked.
 */

interface Slot {
  deps?: readonly unknown[]
  value?: unknown
  /** useState's setter: the same one at every render, as React's is. */
  set?: (next: unknown) => void
  cleanup?: (() => void) | void
}
interface Instance {
  slots: Slot[]
  i: number
}
interface Root {
  instances: Map<string, Instance>
  dirty: boolean
  pending: (() => void)[]
}

let now: { root: Root; at: Instance } | null = null

const changed = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean =>
  !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]))

/** React with its hooks answered by the tree being mounted, or by the real ones when none is. */
export function standInReact<T extends object>(real: T): T {
  const hooks = real as unknown as Record<string, (...args: unknown[]) => unknown>
  const inTree =
    (name: string, stand: (...args: never[]) => unknown) =>
    (...args: unknown[]): unknown =>
      now ? (stand as (...a: unknown[]) => unknown)(...args) : hooks[name](...args)

  const memo = (make: () => unknown, deps?: readonly unknown[]): unknown => {
    const { at } = now!
    const slot = (at.slots[at.i++] ??= {})
    if (changed(slot.deps, deps)) {
      slot.value = make()
      slot.deps = deps
    }
    return slot.value
  }
  const effect = (run: () => (() => void) | void, deps?: readonly unknown[]): void => {
    const { at, root } = now!
    const slot = (at.slots[at.i++] ??= {})
    if (!changed(slot.deps, deps)) return
    slot.deps = deps
    root.pending.push(() => {
      if (typeof slot.cleanup === 'function') slot.cleanup()
      slot.cleanup = run()
    })
  }
  return {
    ...real,
    useState: inTree('useState', (initial: unknown) => {
      const { at, root } = now!
      const i = at.i++
      const slot = (at.slots[i] ??= { value: typeof initial === 'function' ? (initial as () => unknown)() : initial })
      slot.set ??= (next) => {
        slot.value = typeof next === 'function' ? (next as (v: unknown) => unknown)(slot.value) : next
        root.dirty = true
      }
      return [slot.value, slot.set]
    }),
    useRef: inTree('useRef', (current: unknown) => {
      const { at } = now!
      return (at.slots[at.i++] ??= { value: { current } }).value
    }),
    useMemo: inTree('useMemo', memo),
    useCallback: inTree('useCallback', (fn: unknown, deps?: readonly unknown[]) => memo(() => fn, deps)),
    useEffect: inTree('useEffect', effect),
    useLayoutEffect: inTree('useLayoutEffect', effect)
  }
}

export type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>
const isEl = (node: unknown): node is El =>
  typeof node === 'object' && node !== null && '$$typeof' in node && 'props' in node && 'type' in node

export interface Mounted {
  /** Every plain element drawn, in document order, a parent before its children. */
  all: () => El[]
  /**
   * The props each memo() component was given, by where it stands: the tree is
   * always drawn whole here, so what React would have skipped is read from these.
   */
  memoed: () => Map<string, Record<string, unknown>>
  /** Draw again, with new props when an element is given. */
  render: (element?: ReactNode) => void
  unmount: () => void
}

/** `host`: what a ref on a plain element is given, for the components that read theirs in an effect. */
export function mountTree(element: ReactNode, host: (el: El) => unknown = () => null): Mounted {
  const root: Root = { instances: new Map(), dirty: false, pending: [] }
  let drawn: El[] = []
  let memoed = new Map<string, Record<string, unknown>>()
  let current = element

  const walk = (node: ReactNode, at: string, live: Set<string>): void => {
    // A key counts on an only child too: another one is another component there.
    const path = isEl(node) && node.key !== null && !at.endsWith(`/#${node.key}`) ? `${at}/#${node.key}` : at
    if (Array.isArray(node)) {
      node.forEach((n, i) => walk(n as ReactNode, `${path}/${isEl(n) && n.key !== null ? `#${n.key}` : i}`, live))
      return
    }
    if (!isEl(node)) return
    const { props } = node
    let type = node.type as unknown
    // memo(): the component inside it. An icon (forwardRef) is a leaf.
    const wrapped = typeof type === 'object' && type !== null && 'type' in type
    if (wrapped) type = (type as { type: unknown }).type
    if (typeof type === 'function') {
      const key = `${path}<${type.name}>`
      live.add(key)
      if (wrapped) memoed.set(key, props)
      const at = root.instances.get(key) ?? { slots: [], i: 0 }
      root.instances.set(key, at)
      at.i = 0
      if ((type as { getDerivedStateFromError?: unknown }).getDerivedStateFromError) {
        // An error boundary (the one class here): its children, or what it draws once one of them has thrown, which it keeps while it stands.
        const Boundary = type as unknown as { new (p: unknown): { props: unknown; state: object; render: () => ReactNode }; getDerivedStateFromError: (err: unknown) => object }
        const slot = (at.slots[0] ??= { value: new Boundary(props) })
        const boundary = slot.value as InstanceType<typeof Boundary>
        boundary.props = props
        const before = [drawn.length, root.pending.length]
        try {
          walk(boundary.render(), key, live)
        } catch (err) {
          ;[drawn.length, root.pending.length] = before
          boundary.state = { ...boundary.state, ...Boundary.getDerivedStateFromError(err) }
          walk(boundary.render(), key, live)
        }
        return
      }
      const outer = now
      now = { root, at }
      let out: ReactNode
      try {
        out = (type as (p: unknown) => ReactNode)(props)
      } finally {
        now = outer
      }
      walk(out, key, live)
      return
    }
    if (typeof type === 'string') {
      drawn.push(node)
      const ref = props.ref as { current: unknown } | ((el: unknown) => void) | undefined
      if (typeof ref === 'function') ref(host(node))
      else if (ref) ref.current ??= host(node)
    }
    walk(props.children, `${path}/.`, live)
  }
  const drop = (instance: Instance): void => {
    for (const slot of instance.slots) if (typeof slot?.cleanup === 'function') slot.cleanup()
  }
  const render = (next?: ReactNode): void => {
    if (next !== undefined) current = next
    for (let n = 0; n < 20; n++) {
      root.dirty = false
      root.pending = []
      drawn = []
      memoed = new Map()
      const live = new Set<string>()
      walk(current, '', live)
      for (const [key, instance] of root.instances) {
        if (live.has(key)) continue
        drop(instance)
        root.instances.delete(key)
      }
      for (const run of root.pending) run()
      if (!root.dirty) return
    }
    throw new Error('the tree kept setting state')
  }
  render()
  return {
    all: () => drawn,
    memoed: () => memoed,
    render,
    unmount: () => {
      for (const instance of root.instances.values()) drop(instance)
      root.instances.clear()
    }
  }
}

/** The words a plain element holds, its children's included. */
export function wordsOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map((n) => wordsOf(n as ReactNode)).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return isEl(node) ? wordsOf(node.props.children) : ''
}

export const cardsOf = (m: Mounted): El[] => m.all().filter((el) => el.type === 'button' && 'data-card' in el.props)
export function cardOf(m: Mounted, id: string): El {
  const found = cardsOf(m).filter((el) => el.props['data-card'] === id)
  if (found.length !== 1) throw new Error(`${found.length} cards called ${id}`)
  return found[0]
}
/** The ids of the cards drawn as chosen. */
export const chosenIn = (m: Mounted): unknown[] => cardsOf(m).filter((el) => el.props['aria-checked'] === true).map((el) => el.props['data-card'])
/** A card panel's one other button. */
export function addButton(m: Mounted): El {
  const found = m.all().filter((el) => el.type === 'button' && !('data-card' in el.props))
  if (found.length !== 1) throw new Error(`${found.length} buttons beside the cards`)
  return found[0]
}
/** Call an element's handler, as the browser would, and draw again. */
export function fire(m: Mounted, el: El, handler: string, event: unknown = {}): void {
  const run = el.props[handler]
  if (typeof run !== 'function') throw new Error(`no ${handler}`)
  ;(run as (e: unknown) => void)(event)
  m.render()
}
