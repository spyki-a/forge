import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cardOf, cardsOf, fire, mountTree, type El, type Mounted } from './cardRunner'

/*
 * The Shelf's card grid (ui/CardGrid.tsx) and the drawn face (ui/CardCanvas.tsx),
 * UI round 1. The components run for real over a small stand-in for React's
 * hooks (cardRunner.ts); what a card wears is read from static markup.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const { CardGrid, nextCard } = await import('../../src/renderer/src/components/ui/CardGrid')
const { CardCanvas, paintSample } = await import('../../src/renderer/src/components/ui/CardCanvas')
type CardGroup = import('../../src/renderer/src/components/ui/CardGrid').CardGroup

const LONG = 'A name far too long for a card a hundred pixels wide'
const FLAT: CardGroup = {
  heading: 'Colours',
  shape: 'swatch',
  // An <img> face, which a browser would drag by itself.
  cards: ['black', 'grey', 'navy'].map((id) => ({ id, name: `The ${id}`, face: <img src="data:," alt="" draggable={false} /> }))
}
const MIXED: CardGroup = {
  heading: 'Mixed shades',
  shape: 'picture',
  cards: [
    { id: 'dusk', name: 'Dusk', hint: 'Three colours', face: <span>face</span> },
    { id: 'long', name: LONG, face: <span>face</span> }
  ]
}

interface Heard {
  chose: string[]
  added: string[]
}
function grid(groups: readonly CardGroup[] = [FLAT, MIXED], chosen = 'black'): { m: Mounted; heard: Heard } {
  const heard: Heard = { chose: [], added: [] }
  const m = mountTree(
    <CardGrid id="t" label="The cards" groups={groups} chosen={chosen} onChoose={(id) => heard.chose.push(id)} onAdd={(id) => heard.added.push(id)} />
  )
  return { m, heard }
}
const markup = (groups: readonly CardGroup[] = [FLAT, MIXED], chosen = 'black'): string =>
  renderToStaticMarkup(<CardGrid id="t" label="The cards" groups={groups} chosen={chosen} onChoose={() => undefined} onAdd={() => undefined} />)

/** The buttons in the markup, each with its opening tag. */
const buttons = (html: string): { tag: string; html: string }[] =>
  [...html.matchAll(/(<button\b[^>]*>)[^]*?<\/button>/g)].map((m) => ({ tag: m[1], html: m[0] }))

/** What a key press on a card carries: the card's element among its neighbours, laid out three to a row. */
function key(m: Mounted, id: string, press: string, over: Record<string, unknown> = {}) {
  const ids = cardsOf(m).map((el) => el.props['data-card'] as string)
  const focused: string[] = []
  const els = ids.map((card, i) => ({
    dataset: { card },
    focus: () => focused.push(card),
    getBoundingClientRect: () => ({ left: (i % 3) * 40, top: Math.floor(i / 3) * 40, width: 34 }),
    closest: (selector: string) => (selector === '[data-card-grid]' ? { querySelectorAll: () => els } : null)
  }))
  const event = { key: press, repeat: false, preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: els[ids.indexOf(id)], ...over }
  fire(m, cardOf(m, id), 'onKeyDown', event)
  const took = [event.preventDefault.mock.calls.length, event.stopPropagation.mock.calls.length]
  return { focused, took }
}
const TAKEN = [1, 1]
const LEFT = [0, 0]

const root = (m: Mounted): El => m.all().find((el) => 'data-card-grid' in el.props)!
/** The focus leaves the card for `to`; `active` is what the document says has it by then. */
function blur(m: Mounted, to: 'a card' | 'outside', windowLeft = false): void {
  const target = { ownerDocument: { activeElement: null as unknown } }
  if (windowLeft) target.ownerDocument.activeElement = target
  fire(m, root(m), 'onBlur', { target, relatedTarget: {}, currentTarget: { contains: () => to === 'a card' } })
}

describe('a click chooses, a double-click or Enter adds', () => {
  it('a click chooses that card and adds nothing', () => {
    const { m, heard } = grid()
    fire(m, cardOf(m, 'navy'), 'onClick')
    fire(m, cardOf(m, 'dusk'), 'onClick')
    expect(heard).toEqual({ chose: ['navy', 'dusk'], added: [] })
  })

  it('a double-click adds the card pressed, not the one chosen', () => {
    const { m, heard } = grid()
    fire(m, cardOf(m, 'navy'), 'onDoubleClick')
    expect(heard.added).toEqual(['navy'])
  })

  it('the whole of a double-click, its two clicks first, adds once', () => {
    const { m, heard } = grid()
    for (const detail of [1, 2]) {
      fire(m, cardOf(m, 'navy'), 'onPointerDown', { detail: 0 })
      fire(m, cardOf(m, 'navy'), 'onClick', { detail })
    }
    fire(m, cardOf(m, 'navy'), 'onDoubleClick', { detail: 2 })
    expect(heard).toEqual({ chose: ['navy', 'navy'], added: ['navy'] })
  })

  it('Enter adds the card it is on, however the focus came; held, it adds once', () => {
    const { m, heard } = grid()
    expect(key(m, 'grey', 'Enter').took).toEqual(TAKEN)
    fire(m, cardOf(m, 'navy'), 'onPointerDown')
    expect(key(m, 'navy', 'Enter').took).toEqual(TAKEN)
    // Taken still: left alone, a held Enter would press the button again and again.
    expect(key(m, 'navy', 'Enter', { repeat: true }).took).toEqual(TAKEN)
    expect(heard).toEqual({ chose: [], added: ['grey', 'navy'] })
  })
})

describe('the keys', () => {
  it('the arrows choose when the keyboard brought the focus, and the key goes no further', () => {
    const { m, heard } = grid()
    expect(key(m, 'black', 'ArrowRight')).toEqual({ focused: ['grey'], took: TAKEN })
    expect(key(m, 'black', 'End')).toEqual({ focused: ['long'], took: TAKEN })
    // Across the groups, by the boxes.
    expect(key(m, 'grey', 'ArrowDown')).toEqual({ focused: ['long'], took: TAKEN })
    expect(heard.chose).toEqual(['grey', 'long', 'long'])
    // At an end nothing moves, and the playhead does not either.
    expect(key(m, 'black', 'ArrowLeft')).toEqual({ focused: [], took: TAKEN })
    expect(heard).toEqual({ chose: ['grey', 'long', 'long'], added: [] })
  })

  it('after a click on a card the arrows, Home and End are the playhead’s', () => {
    const { m, heard } = grid()
    fire(m, cardOf(m, 'black'), 'onPointerDown')
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) expect(key(m, 'black', k), k).toEqual({ focused: [], took: LEFT })
    expect(heard.chose).toEqual([])
    // The focus moves within the grid: still the pointer's.
    blur(m, 'a card')
    expect(key(m, 'black', 'ArrowRight').took).toEqual(LEFT)
    // The window goes to the back and comes again: the same card, the same way.
    blur(m, 'outside', true)
    expect(key(m, 'black', 'ArrowRight').took).toEqual(LEFT)
    // It leaves, and Tab brings it back: the keyboard's.
    blur(m, 'outside')
    expect(key(m, 'black', 'ArrowRight').took).toEqual(TAKEN)
  })

  it('a press the browser takes back (a finger that scrolls) changes nothing', () => {
    const { m } = grid()
    fire(m, cardOf(m, 'black'), 'onPointerDown')
    fire(m, cardOf(m, 'black'), 'onPointerCancel')
    expect(key(m, 'black', 'ArrowRight').took).toEqual(TAKEN)
    fire(m, cardOf(m, 'black'), 'onPointerDown')
    fire(m, cardOf(m, 'navy'), 'onPointerDown')
    fire(m, cardOf(m, 'navy'), 'onPointerCancel')
    expect(key(m, 'black', 'ArrowRight').took).toEqual(LEFT)
  })

  it('never takes Space, nor a key with a modifier', () => {
    const { m, heard } = grid()
    for (const byPointer of [false, true]) {
      if (byPointer) fire(m, cardOf(m, 'black'), 'onPointerDown')
      expect(key(m, 'black', ' ').took).toEqual(LEFT)
      for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) expect(key(m, 'black', 'ArrowRight', { [mod]: true }).took, mod).toEqual(LEFT)
    }
    expect(heard).toEqual({ chose: [], added: [] })
  })
})

describe('nextCard', () => {
  // Six 30 px swatches, a short row of two, then two wide cards under a heading. The tops are a fraction out, as boxes are.
  const boxes = [
    ...[0, 1, 2, 3, 4, 5].map((c) => ({ left: c * 36, top: c % 2 ? 0.4 : 0, width: 30 })),
    ...[0, 1].map((c) => ({ left: c * 36, top: 36, width: 30 })),
    ...[0, 1].map((c) => ({ left: c * 107, top: 100, width: 100 }))
  ]

  it('Left and Right by one, Home and End to the ends, no wrap', () => {
    expect(nextCard('ArrowRight', boxes, 5)).toBe(6)
    expect(nextCard('ArrowLeft', boxes, 6)).toBe(5)
    expect(nextCard('ArrowLeft', boxes, 0)).toBe(0)
    expect(nextCard('ArrowRight', boxes, 9)).toBe(9)
    expect(nextCard('Home', boxes, 7)).toBe(0)
    expect(nextCard('End', boxes, 2)).toBe(9)
  })

  it('Up and Down to the nearest card of the next row, whatever its columns', () => {
    expect(nextCard('ArrowDown', boxes, 0)).toBe(6)
    // A short row: from the sixth column to its last card.
    expect(nextCard('ArrowDown', boxes, 5)).toBe(7)
    expect(nextCard('ArrowDown', boxes, 7)).toBe(8)
    expect(nextCard('ArrowUp', boxes, 9)).toBe(7)
    expect(nextCard('ArrowUp', boxes, 7)).toBe(1)
    expect(nextCard('ArrowUp', boxes, 3)).toBe(3)
    expect(nextCard('ArrowDown', boxes, 8)).toBe(8)
  })

  it('goes nowhere on any other key, or from no card', () => {
    expect(nextCard('a', boxes, 7)).toBe(7)
    expect(nextCard('ArrowRight', [], 0)).toBe(0)
    expect(nextCard('ArrowRight', boxes, -1)).toBe(-1)
  })
})

describe('what is drawn', () => {
  it('is one radio group across the groups, with one card chosen and one Tab stop', () => {
    const html = markup([FLAT, MIXED], 'dusk')
    expect([...html.matchAll(/role="radiogroup"/g)]).toHaveLength(1)
    expect(html).toContain('aria-label="The cards"')
    const cards = buttons(html)
    expect(cards).toHaveLength(5)
    for (const { tag } of cards) {
      const on = tag.includes('data-card="dusk"')
      expect(tag).toContain('type="button"')
      expect(tag).toContain('role="radio"')
      expect(tag).toContain(`aria-checked="${on}"`)
      expect(tag).toContain(`tabindex="${on ? 0 : -1}"`)
    }
  })

  it('lets the keyboard in even when the chosen card is not among them', () => {
    const cards = buttons(markup([FLAT, MIXED], 'gone'))
    expect(cards.map(({ tag }) => tag.includes('tabindex="0"'))).toEqual([true, false, false, false, false])
    // The way in is not the choice.
    for (const { tag } of cards) expect(tag).toContain('aria-checked="false"')
  })

  it('names a swatch in its tooltip and to a screen reader, and writes nothing under it; the others wear their names', () => {
    const [black, , , dusk, long] = buttons(markup())
    expect(black.tag).toContain('aria-label="The black"')
    expect(black.tag).toContain('title="The black"')
    expect(black.html).not.toContain('>The black<')
    expect(dusk.tag).toContain('title="Dusk: Three colours"')
    expect(dusk.tag).not.toContain('aria-label')
    expect(dusk.html).toContain('>Dusk</span>')
    expect(long.tag).toContain(`title="${LONG}"`)
  })

  it('draws a heading only when there is more than one group with cards in it', () => {
    expect(markup()).toContain('>Colours</div>')
    expect(markup()).toContain('>Mixed shades</div>')
    expect(markup([FLAT])).not.toContain('Colours')
    expect(markup([FLAT, { ...MIXED, cards: [] }])).not.toMatch(/Colours|Mixed shades/)
  })

  it('gives each group its own columns and shape', () => {
    const wide: CardGroup = { shape: 'wide', cards: MIXED.cards.map((c) => ({ ...c, id: `w-${c.id}` })) }
    const html = markup([FLAT, MIXED, wide])
    const columns = [...html.matchAll(/class="grid gap-1\.5 ([^"]+)"/g)].map((m) => m[1])
    expect(columns).toEqual(['grid-cols-6', 'grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]', 'grid-cols-[repeat(auto-fill,minmax(6rem,1fr))]'])
    const faces = [...html.matchAll(/data-card-face="true"[^>]*class="[^"]*\b(aspect-\S+)/g)].map((m) => m[1])
    expect(faces).toEqual(['aspect-square', 'aspect-square', 'aspect-square', 'aspect-[4/3]', 'aspect-[4/3]', 'aspect-[2/1]', 'aspect-[2/1]'])
  })

  it('no face can be dragged or takes the pointer', () => {
    const html = markup()
    const faces = [...html.matchAll(/<span data-card-face="true"[^>]*>/g)].map((m) => m[0])
    expect(faces).toHaveLength(5)
    for (const face of faces) {
      expect(face).toContain('draggable="false"')
      expect(face).toMatch(/class="pointer-events-none /)
    }
    expect(html).not.toContain('cursor-grab')
  })

  it('the chosen card has a ring and darker words, and nothing traps the app’s fixed overlays', () => {
    const traps = /(?:^|[\s":])-?(?:transform|filter|backdrop-|scale-|translate-|rotate-|skew-|blur|drop-shadow|perspective-|shadow-)/
    const on = buttons(markup(undefined, 'dusk'))[3].html
    const off = buttons(markup())[3].html
    expect(on).toContain('ring-accent-500')
    // The gap: without it the ring is lost against a blue card, whose own colour is nearly the ring's.
    expect(on).toMatch(/\bring-offset-2 ring-offset-ink-950\b/)
    expect(on).toContain('text-ink-100')
    expect(off).not.toContain('ring-')
    // Every card has an edge of its own: a cream one has none on the cream panel.
    for (const html of [on, off]) {
      expect(html).toMatch(/data-card-face="true"[^>]*class="[^"]*\bborder [^"]*(?<!:)border-ink-/)
      for (const [, classes] of html.matchAll(/class="([^"]*)"/g)) expect(classes).not.toMatch(traps)
    }
  })

  it('fits the left column: two cards or six swatches in 240 px, with the scrollbar allowed for', () => {
    // The least width and the columns from the classes drawn, the scrollbar from styles.css; 12 px of padding a side is CardPanel's px-3, 6 px a gap is gap-1.5.
    const styles = readFileSync(resolve(__dirname, '../../src/renderer/src/styles.css'), 'utf8')
    const bar = Number(/^::-webkit-scrollbar \{\s*width: (\d+)px;/m.exec(styles)![1])
    const room = (column: number): number => column - 2 * 12 - bar
    const across = (shape: CardGroup['shape'], column: number): number => {
      const html = markup([{ ...MIXED, shape }])
      const fixed = /grid-cols-(\d+)/.exec(html)
      if (fixed) return Number(fixed[1])
      const least = Number(/minmax\(([\d.]+)rem,1fr\)/.exec(html)![1]) * 16
      return Math.floor((room(column) + 6) / (least + 6))
    }
    const width = (shape: CardGroup['shape'], column: number): number => {
      const n = across(shape, column)
      return Math.round(((room(column) - (n - 1) * 6) / n) * 10) / 10
    }
    const at = [240, 290, 326]
    expect(at.map(room)).toEqual([207, 257, 293])
    expect(at.map((w) => [across('wide', w), width('wide', w)])).toEqual([[2, 100.5], [2, 125.5], [2, 143.5]])
    expect(at.map((w) => [across('picture', w), width('picture', w)])).toEqual([[2, 100.5], [2, 125.5], [3, 93.7]])
    expect(at.map((w) => [across('swatch', w), width('swatch', w)])).toEqual([[6, 29.5], [6, 37.8], [6, 43.8]])
  })
})

/* ------------------------------------------------------- the drawn face */

describe('CardCanvas', () => {
  interface Watch {
    fire: (hit?: boolean) => void
    root?: unknown
    on: boolean
  }
  let seen: Watch[] = []
  let sizes: Watch[] = []
  let frames: (() => void)[] = []
  const calls: string[] = []
  const ctx = {
    setTransform: (a: number) => calls.push(`scale ${a}`),
    clearRect: (_x: number, _y: number, w: number, h: number) => calls.push(`clear ${w}x${h}`)
  }
  const scroller = { name: 'the scroller' }
  const canvas = {
    clientWidth: 100,
    clientHeight: 50,
    width: 0,
    height: 0,
    getContext: () => ctx,
    closest: (s: string) => (s === '[data-card-scroll]' ? scroller : null)
  }

  function open(dpr = 1): { m: Mounted; draw: (key: string, words?: string) => ReactElement } {
    seen = []
    sizes = []
    frames = []
    calls.length = 0
    Object.assign(canvas, { clientWidth: 100, clientHeight: 50, width: 0, height: 0 })
    const watcher = (list: Watch[]) =>
      class {
        watch: Watch
        constructor(run: (records: { isIntersecting: boolean }[]) => void, options?: { root?: unknown }) {
          this.watch = { fire: (hit = true) => run([{ isIntersecting: hit }]), root: options?.root, on: false }
          list.push(this.watch)
        }
        observe(): void {
          this.watch.on = true
        }
        disconnect(): void {
          this.watch.on = false
        }
      }
    vi.stubGlobal('window', { devicePixelRatio: dpr })
    vi.stubGlobal('IntersectionObserver', watcher(seen))
    vi.stubGlobal('ResizeObserver', watcher(sizes))
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', (n: number) => (frames[n - 1] = () => undefined))
    const draw = (key: string, words = key): ReactElement => <CardCanvas drawKey={key} draw={(_c, w, h) => calls.push(`${words} ${w}x${h}`)} />
    return { m: mountTree(draw('a'), () => canvas), draw }
  }
  const drawings = (): string[] => calls.filter((c) => !/^(scale|clear) /.test(c))
  const flush = (): void => {
    for (const run of frames.splice(0)) run()
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders with no window, takes no pointer and cannot be dragged', () => {
    const html = renderToStaticMarkup(<CardCanvas drawKey="a" className="extra" draw={() => calls.push('drawn')} />)
    expect(html).toBe('<canvas draggable="false" class="pointer-events-none absolute inset-0 size-full extra"></canvas>')
  })

  it('draws nothing until the card is on screen, watching inside the panel’s own scroller', () => {
    const { m } = open()
    expect(drawings()).toEqual([])
    expect(seen).toHaveLength(1)
    expect(seen[0].root).toBe(scroller)
    seen[0].fire(false)
    m.render()
    expect(drawings()).toEqual([])
    seen[0].fire()
    m.render()
    expect(drawings()).toEqual(['a 100x50'])
    expect(seen[0].on).toBe(false)
  })

  it('draws again on another key, with the newest drawing, and not on a plain render', () => {
    const { m, draw } = open()
    seen[0].fire()
    m.render()
    m.render(draw('a', 'other words'))
    expect(drawings()).toEqual(['a 100x50'])
    m.render(draw('b'))
    expect(drawings()).toEqual(['a 100x50', 'b 100x50'])
  })

  it('draws again when its box changes: once a frame, and not for the size it already has', () => {
    const { m } = open()
    seen[0].fire()
    m.render()
    // The watcher's first word is about the size just drawn.
    sizes[0].fire()
    flush()
    expect(drawings()).toEqual(['a 100x50'])
    canvas.clientWidth = 120
    sizes[0].fire()
    canvas.clientWidth = 143
    sizes[0].fire()
    expect(frames).toHaveLength(1)
    flush()
    expect(drawings()).toEqual(['a 100x50', 'a 143x50'])
    // Back to the first size: that is a change too.
    canvas.clientWidth = 100
    sizes[0].fire()
    flush()
    expect(drawings()).toEqual(['a 100x50', 'a 143x50', 'a 100x50'])
    // Gone with a frame still to come: that one draws nothing.
    canvas.clientWidth = 150
    sizes[0].fire()
    m.unmount()
    expect(sizes.every((w) => !w.on)).toBe(true)
    flush()
    expect(drawings()).toHaveLength(3)
  })

  it('a card with no size yet is drawn when it gets one', () => {
    const { m, draw } = open()
    seen[0].fire()
    m.render()
    canvas.clientWidth = 0
    m.render(draw('b'))
    expect(drawings()).toEqual(['a 100x50'])
    canvas.clientWidth = 100
    sizes.at(-1)!.fire()
    flush()
    expect(drawings()).toEqual(['a 100x50', 'b 100x50'])
  })

  it('paintSample: the element’s size at the screen’s density up to 2, cleared first; a throw is kept in', () => {
    open(3)
    const target = canvas as unknown as HTMLCanvasElement
    paintSample(target, (_c, w, h) => calls.push(`draw ${w}x${h}`))
    expect([canvas.width, canvas.height]).toEqual([200, 100])
    expect(calls).toEqual(['scale 2', 'clear 100x50', 'draw 100x50'])
    expect(() =>
      paintSample(target, () => {
        throw new Error('this style cannot draw')
      })
    ).not.toThrow()
    canvas.clientHeight = 7
    calls.length = 0
    paintSample(target, () => calls.push('drawn'))
    expect(calls).toEqual([])
  })
})
