/*
 * The window's own press listeners, for the panel tests that run over
 * cardRunner.ts: they hear a press before anything in the page does, and may
 * drop it there (tools/shared.ts onePress). Spread `window` into the stubbed
 * global.
 */

type Listener = (e: MouseEvent) => void

export function pageWindow() {
  const held = new Map<string, Set<Listener>>()
  const on = (type: string): Set<Listener> => held.get(type) ?? held.set(type, new Set()).get(type)!
  // Only a listener for the way down (capture) hears a press before the page's own controls.
  const capture = (way: unknown): void => {
    if (way !== true) throw new Error('not a capture listener')
  }
  /** One event through the window: whether the page's controls get to hear it, and whether it keeps its own effect. */
  const send = (type: string, detail: number): boolean => {
    let stopped = false
    let prevented = false
    const e = { detail, stopPropagation: () => (stopped = true), preventDefault: () => (prevented = true) }
    for (const listener of [...on(type)]) listener(e as unknown as MouseEvent)
    // A slider moves on a mousedown that is merely stopped: dropped means both.
    if (stopped !== prevented) throw new Error(`a ${type} half dropped`)
    return !stopped
  }
  return {
    window: {
      addEventListener: (type: string, listener: Listener, way: unknown): void => (capture(way), void on(type).add(listener)),
      removeEventListener: (type: string, listener: Listener, way: unknown): void => (capture(way), void on(type).delete(listener))
    },
    /** A whole press, `detail` the click of the burst it is, 0 for a key (which sends no mousedown). True when the page hears all of it. */
    press: (detail: number): boolean => {
      const down = detail === 0 || send('mousedown', detail)
      const click = send('click', detail)
      if (down !== click) throw new Error('a press heard by half')
      return click
    },
    listening: (): number => [...held.values()].reduce((n, set) => n + set.size, 0)
  }
}
