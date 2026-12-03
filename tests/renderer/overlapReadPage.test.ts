import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * The overlap check's page-reading half (harness/overlapCheck.ts `readPage`,
 * the clip maker's layout, piece 4), over a small made-up page. The box
 * arithmetic has its own tests (overlapGeometry.test.ts); this is what reads
 * the page and hands boxes to it: which controls are looked at, what answers
 * at a control's centre, which ancestor clips it — the part a geometry test
 * cannot see, and where a mutation (`elementFromPoint` never asked, no
 * clipper ever found, a scroll box grown past its Panel let through) passed
 * every test before this one.
 *
 * No jsdom here, and none needed: a page is a few elements with fixed boxes,
 * a computed style each, and `elementFromPoint` answering with the LAST
 * element in document order whose box holds the point — paint order for
 * these layouts, where later siblings and children are drawn over earlier
 * ones. On the page itself the same faults are planted for real
 * (`__forgeOverlapCheck({ plant: true })`, `judgePlant`), tested at the foot.
 */

interface Style {
  overflowX: string
  overflowY: string
  position: string
  textOverflow: string
}

class FakeEl {
  parentElement: FakeEl | null = null
  children: FakeEl[] = []
  scrollWidth: number
  clientWidth: number
  constructor(
    readonly tagName: string,
    readonly attrs: Record<string, string>,
    readonly box: { left: number; top: number; right: number; bottom: number },
    readonly style: Partial<Style> = {},
    readonly text = ''
  ) {
    this.clientWidth = box.right - box.left
    this.scrollWidth = this.clientWidth
  }
  add(...kids: FakeEl[]): this {
    for (const kid of kids) {
      kid.parentElement = this
      this.children.push(kid)
    }
    return this
  }
  getBoundingClientRect(): DOMRect {
    const { left, top, right, bottom } = this.box
    return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top } as DOMRect
  }
  getClientRects(): unknown[] {
    return this.box.right > this.box.left && this.box.bottom > this.box.top ? [this.box] : []
  }
  get attributes(): { name: string; value: string }[] {
    return Object.entries(this.attrs).map(([name, value]) => ({ name, value }))
  }
  getAttribute(name: string): string | null {
    return name in this.attrs ? this.attrs[name] : null
  }
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('')
  }
  /** Its own words as a text node (nodeType 3), then its children: what the window-buttons read asks of an element. */
  get childNodes(): unknown[] {
    return [...(this.text ? [{ nodeType: 3, textContent: this.text }] : []), ...this.children]
  }
  contains(other: FakeEl): boolean {
    for (let at: FakeEl | null = other; at; at = at.parentElement) if (at === this) return true
    return false
  }
  /** Every descendant, in document order. */
  descendants(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.descendants()])
  }
  querySelectorAll(selector: string): FakeEl[] {
    return this.descendants().filter((el) => el.matches(selector))
  }
  /** The selectors the check uses: a list of `tag`, `tag[attr]`, `[attr]`, `[attr="v"]`, `*`, each with an optional `:not(...)`. */
  matches(selector: string): boolean {
    return selector.split(/,\s*/).some((part) => {
      const not = /:not\((.+)\)$/.exec(part)
      const base = not ? part.slice(0, not.index) : part
      if (not && this.matches(not[1])) return false
      const m = /^([a-z*]*)((?:\[[^\]]+\])*)$/.exec(base)
      if (!m) throw new Error(`fake page: selector ${part} not understood`)
      if (m[1] && m[1] !== '*' && m[1] !== this.tagName.toLowerCase()) return false
      return [...m[2].matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)].every(([, name, value]) => name in this.attrs && (value === undefined || this.attrs[name] === value))
    })
  }
  closest(selector: string): FakeEl | null {
    for (let at: FakeEl | null = this; at; at = at.parentElement) if (at.matches(selector)) return at
    return null
  }
}

let body: FakeEl

const el = (tag: string, box: [number, number, number, number], attrs: Record<string, string> = {}, style: Partial<Style> = {}, text = ''): FakeEl =>
  new FakeEl(tag.toUpperCase(), attrs, { left: box[0], top: box[1], right: box[2], bottom: box[3] }, style, text)

beforeEach(() => {
  body = el('body', [0, 0, 800, 600])
  vi.stubGlobal('HTMLElement', FakeEl)
  vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 })
  vi.stubGlobal('getComputedStyle', (e: FakeEl) => ({ overflowX: 'visible', overflowY: 'visible', position: 'static', textOverflow: 'clip', ...e.style }))
  vi.stubGlobal('document', {
    body,
    elementFromPoint: (x: number, y: number) => {
      const under = [body, ...body.descendants()].filter((e) => e.box.left <= x && x < e.box.right && e.box.top <= y && y < e.box.bottom)
      return under.at(-1) ?? null
    }
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const { readPage, judgePlant, PLANT_FAULTS, PLANT_CLEAN, WINDOW_BUTTONS_NAMED } = await import('../../src/renderer/src/harness/overlapCheck')

/** The left column: a Panel that clips, as react-resizable-panels draws one, holding the layout under test. */
function page(...kids: FakeEl[]): ReturnType<typeof readPage> {
  const left = el('div', [0, 0, 300, 300], { 'data-panel': '' }, { overflowX: 'hidden', overflowY: 'hidden' }).add(...kids)
  body.add(left)
  return readPage('made-up', { left: [left as unknown as Element], panel: [] })
}

const count = (r: ReturnType<typeof readPage>): number[] => [r.overlaps.length, r.covered.length, r.cutOff.length, r.sideways.length]
const plantOf = (n: { data: Record<string, string> }): string | undefined => n.data['data-plant']

describe('the page read: each fault found', () => {
  it('two buttons sharing 10 px each way are one overlap, both named', () => {
    const r = page(el('button', [0, 0, 60, 24], { 'data-plant': 'a' }), el('button', [50, 6, 110, 30], { 'data-plant': 'b' }))
    expect(r.overlaps).toHaveLength(1)
    expect(r.overlaps[0].how).toBe('overlap')
    expect([plantOf(r.overlaps[0].a), plantOf(r.overlaps[0].b)]).toEqual(['a', 'b'])
    expect(r.overlaps[0].shared).toEqual({ x: 50, y: 6, w: 10, h: 18 })
  })

  it('a button whose centre a later sibling is drawn over is covered, by that sibling', () => {
    const r = page(el('button', [120, 0, 180, 24], { 'data-plant': 'covered' }), el('div', [112, 0, 188, 24], { 'data-cover': '' }))
    expect(r.covered).toHaveLength(1)
    expect(plantOf(r.covered[0].control)).toBe('covered')
    expect(r.covered[0].by.data).toEqual({ 'data-cover': '' })
    // Where to look: the element around it that has data- attributes.
    expect(r.covered[0].control.within).toEqual({ 'data-panel': '' })
  })

  it('a button 20 px wider than a box that clips without scrolling is cut off on the right, by that box', () => {
    const r = page(
      el('div', [0, 40, 100, 64], { 'data-clip': '' }, { overflowX: 'hidden', overflowY: 'hidden' }).add(el('button', [0, 40, 120, 64], { 'data-plant': 'cut' }))
    )
    expect(r.cutOff).toHaveLength(1)
    expect(plantOf(r.cutOff[0].control)).toBe('cut')
    expect(r.cutOff[0].clip.data).toEqual({ 'data-clip': '' })
    expect(r.cutOff[0].past).toEqual({ right: 20 })
  })

  it('a button wholly past a box that clips without scrolling is cut off, though no part of it can be seen', () => {
    const r = page(
      el('div', [0, 0, 200, 40], {}, { overflowX: 'hidden', overflowY: 'hidden' }).add(el('button', [0, 60, 100, 84], { 'data-plant': 'gone' }))
    )
    expect(r.cutOff.map((c) => plantOf(c.control))).toEqual(['gone'])
    expect(r.cutOff[0].past).toEqual({ bottom: 44 })
  })

  it('a scroll box grown taller than the Panel that clips it is cut off at its foot — the button there can never be scrolled to', () => {
    const scroller = el('div', [0, 0, 300, 400], { 'data-plant': 'grown' }, { overflowX: 'auto', overflowY: 'auto' }).add(
      el('button', [0, 290, 100, 320], { 'data-plant': 'foot' })
    )
    const r = page(scroller)
    expect(r.cutOff.map((c) => plantOf(c.control))).toEqual(['grown'])
    expect(r.cutOff[0].clip.data).toEqual({ 'data-panel': '' })
    expect(r.cutOff[0].past).toEqual({ bottom: 100 })
    // The button itself is inside a box that scrolls: never measured past it.
    expect(r.overlaps).toEqual([])
    expect(r.covered).toEqual([])
  })

  it('an element of the left column wider inside than out scrolls sideways', () => {
    const wide = el('div', [0, 0, 200, 20], { 'data-row': '' })
    wide.scrollWidth = 240
    const r = page(wide)
    expect(r.sideways.map((s) => [s.element.data, s.scrollWidth, s.clientWidth])).toEqual([[{ 'data-row': '' }, 240, 200]])
  })

  it('a word wider than its button is sideways, though it stays inside the column (the Export strip’s "Standard", 55 px in 50)', () => {
    const button = el('button', [66, 0, 116, 29], {}, {}, 'Standard')
    button.scrollWidth = 55
    const r = page(button)
    expect(r.sideways.map((s) => [s.element.text, s.scrollWidth, s.clientWidth])).toEqual([['Standard', 55, 50]])
  })

  it('the waveform box’s handle with NO gutter is found on the box that holds it, though the waveform box itself is excused', () => {
    const wave = el('div', [0, 0, 236, 82], { 'data-wave-box': '' })
    wave.scrollWidth = 242
    const dock = el('div', [0, 0, 236, 200], { 'data-dock': 'true' }, { overflowX: 'auto', overflowY: 'auto' }).add(wave)
    dock.scrollWidth = 242
    const r = page(dock)
    expect(r.sideways.map((s) => [s.element.data, s.scrollWidth, s.clientWidth])).toEqual([[{ 'data-dock': 'true' }, 242, 236]])
  })
})

describe('the page read: nothing found where nothing is wrong', () => {
  it('two buttons that touch along an edge', () => {
    expect(count(page(el('button', [110, 40, 150, 64]), el('button', [150, 40, 190, 64])))).toEqual([0, 0, 0, 0])
  })

  it('a button scrolled out of a box that scrolls: not looked at, not cut off', () => {
    const r = page(
      el('div', [0, 80, 100, 120], {}, { overflowX: 'auto', overflowY: 'auto' }).add(el('div', [0, 80, 100, 280]), el('button', [0, 280, 100, 300], { 'data-plant': 'scrolled' }))
    )
    expect(count(r)).toEqual([0, 0, 0, 0])
  })

  it('a button holding an icon: the icon answers at its centre, and is part of it', () => {
    const button = el('button', [110, 80, 150, 104]).add(el('svg', [122, 84, 138, 100]))
    expect(count(page(button))).toEqual([0, 0, 0, 0])
  })

  it('a control inside another in the DOM (a tab in a tab list that is a control too)', () => {
    const list = el('div', [0, 0, 200, 30], { tabindex: '0' }).add(el('button', [4, 4, 60, 26]))
    expect(count(page(list))).toEqual([0, 0, 0, 0])
  })

  it('a control in a full-window picker, and one focusable by script only', () => {
    const picker = el('div', [0, 0, 300, 300], {}, { position: 'fixed' }).add(el('button', [0, 0, 100, 30]))
    const r = page(el('button', [0, 0, 100, 30]), picker, el('span', [150, 0, 250, 30], { tabindex: '-1' }))
    expect(r.overlaps).toEqual([])
  })

  /*
   * The one-pixel rule for what can be seen of a control. Found in every
   * state by the first runs on the page (2026-11-27): the transport's Loop and
   * Scrub checkboxes (1 px, beside their drawn box) and every panel divider (a
   * line 1 px thick). A control with more of it showing is still covered: the
   * twins below, and 'a button whose centre a later sibling is drawn over'.
   */
  it('a 1 px checkbox with its drawn box over it', () => {
    const label = el('label', [0, 0, 80, 22]).add(el('input', [14, 10, 15, 11], { type: 'checkbox' }), el('span', [8, 4, 22, 18], { 'data-box': '' }))
    expect(page(label).covered).toEqual([])
  })

  it('the same checkbox at 6 px under its drawn box is covered', () => {
    const r = page(el('label', [0, 0, 80, 22]).add(el('input', [12, 8, 18, 14], { type: 'checkbox' }), el('span', [8, 4, 22, 18], { 'data-box': '' })))
    expect(r.covered).toHaveLength(1)
    expect(r.covered[0].by.data).toEqual({ 'data-box': '' })
  })

  it('a panel divider one pixel thick, the next panel answering at its centre', () => {
    const r = page(el('div', [0, 99, 300, 100], { 'data-separator': 'inactive', tabindex: '0' }), el('div', [0, 99.4, 300, 300], { 'data-next': '' }))
    expect(r.covered).toEqual([])
  })

  it('a divider 4 px thick with the next panel drawn over its middle is covered', () => {
    const r = page(el('div', [0, 96, 300, 100], { 'data-separator': 'inactive', tabindex: '0' }), el('div', [0, 97, 300, 300], { 'data-next': '' }))
    expect(r.covered).toHaveLength(1)
    expect(r.covered[0].by.data).toEqual({ 'data-next': '' })
  })

  it('the waveform box’s end handle hanging into the gutter kept for it, the dock around it not scrolling', () => {
    const wave = el('div', [6, 0, 230, 82], { 'data-wave-box': '' })
    wave.scrollWidth = 230
    const dock = el('div', [0, 0, 236, 200], { 'data-dock': 'true' }, { overflowX: 'auto', overflowY: 'auto' }).add(wave)
    expect(page(dock).sideways).toEqual([])
  })

  it('a long link typed in the link box: a box for typing scrolls its own text', () => {
    const box = el('input', [12, 0, 111, 31], { placeholder: 'Paste a video link' })
    box.scrollWidth = 272
    expect(page(box).sideways).toEqual([])
  })

  /*
   * Found at 1100×680 (2026-11-27): a dock slider and a transcript row's time,
   * each scrolled so that a pixel or so of it showed at the foot of its list —
   * the strip below the list answered at that sliver's centre.
   */
  it('a row scrolled until 1.3 px of it shows at the foot of its list: the next thing answers there, and nothing is covered', () => {
    const list = el('div', [0, 0, 300, 100], { 'data-list': '' }, { overflowX: 'hidden', overflowY: 'auto' }).add(el('button', [0, 98.7, 100, 123], { 'data-plant': 'sliver' }))
    const r = page(list, el('div', [0, 99.3, 300, 130], { 'data-strip': '' }))
    expect(r.covered).toEqual([])
  })

  it('the same row with 10 px showing and something drawn over that part is covered', () => {
    const list = el('div', [0, 0, 300, 100], { 'data-list': '' }, { overflowX: 'hidden', overflowY: 'auto' }).add(el('button', [0, 90, 100, 114], { 'data-plant': 'part' }))
    const r = page(list, el('div', [0, 85, 300, 130], { 'data-strip': '' }))
    expect(r.covered).toHaveLength(1)
    expect(plantOf(r.covered[0].control)).toBe('part')
    expect(r.covered[0].by.data).toEqual({ 'data-strip': '' })
  })
})

describe('the planted run’s verdict (judgePlant)', () => {
  const named = (plant: string): { tag: string; text: string; data: Record<string, string>; box: { x: number; y: number; w: number; h: number }; within: null } => ({
    tag: 'button',
    text: plant,
    data: { 'data-plant': plant },
    box: { x: 0, y: 0, w: 1, h: 1 },
    within: null
  })
  const all = () => ({
    state: 'planted',
    overlaps: [{ how: 'overlap' as const, a: named('overlap-a'), b: named('overlap-b'), shared: { x: 0, y: 0, w: 1, h: 1 } }],
    covered: [{ control: named('covered'), by: named('cover') }],
    cutOff: [
      { control: named('cut'), clip: named('clip'), past: { right: 20 } },
      { control: named('grown'), clip: named('clip'), past: { bottom: 30 } }
    ],
    sideways: []
  })

  it('is ok when every fault is found and nothing clean is named', () => {
    const verdict = judgePlant(all())
    expect(verdict.ok).toBe(true)
    expect(Object.keys(verdict.found).sort()).toEqual(Object.keys(PLANT_FAULTS).sort())
    expect(Object.keys(verdict.clean).sort()).toEqual(Object.keys(PLANT_CLEAN).sort())
  })

  it('is not ok when a fault goes unfound — each one', () => {
    for (const drop of ['overlaps', 'covered', 'cut', 'grown'] as const) {
      const r = all()
      if (drop === 'overlaps') r.overlaps = []
      else if (drop === 'covered') r.covered = []
      else r.cutOff = r.cutOff.filter((c) => c.control.data['data-plant'] !== drop)
      expect(judgePlant(r).ok, drop).toBe(false)
    }
  })

  it('is not ok when a clean layout is named — touching, scrolled away or an icon', () => {
    for (const plant of ['touch-a', 'scrolled', 'icon']) {
      const r = all()
      r.covered.push({ control: named(plant), by: named('x') })
      expect(judgePlant(r).ok, plant).toBe(false)
    }
  })
})

describe('a card drawn over the window (OverlapState.card: Help > Report a Problem…)', () => {
  /** A fixed backdrop over the window, holding the card: the card is the one region read. */
  function card(...kids: FakeEl[]): { backdrop: FakeEl; card: FakeEl } {
    const c = el('div', [200, 100, 600, 500], { 'data-report-card': 'idle' }, { overflowX: 'visible', overflowY: 'auto' }).add(...kids)
    const backdrop = el('div', [0, 0, 800, 600], {}, { position: 'fixed' }).add(c)
    body.add(backdrop)
    return { backdrop, card: c }
  }

  it('reads the controls inside the card though it sits in a fixed layer, and finds an overlap there', () => {
    const { card: c } = card(el('button', [220, 120, 300, 144], { 'data-plant': 'a' }), el('button', [290, 126, 370, 150], { 'data-plant': 'b' }))
    const r = readPage('card', { card: [c as unknown as Element] }, c as unknown as Element)
    expect(r.overlaps.map((o) => [plantOf(o.a), plantOf(o.b)])).toEqual([['a', 'b']])
    // Read as the window's regions are (no card named), the same buttons are in a fixed layer and are not looked at.
    expect(count(readPage('window', { card: [c as unknown as Element] }))).toEqual([0, 0, 0, 0])
  })

  it('still leaves out a fixed layer INSIDE the card (a picker opened over it), and reads a sideways element in it', () => {
    const picker = el('div', [220, 200, 400, 300], {}, { position: 'fixed' }).add(
      el('button', [220, 200, 300, 224], { 'data-plant': 'p1' }),
      el('button', [290, 206, 370, 230], { 'data-plant': 'p2' })
    )
    const wide = el('div', [220, 320, 420, 340], { 'data-row': '' })
    wide.scrollWidth = 260
    const { card: c } = card(picker, wide)
    const r = readPage('card', { card: [c as unknown as Element] }, c as unknown as Element)
    expect(r.overlaps).toEqual([])
    expect(r.sideways.map((s) => s.element.data)).toEqual([{ 'data-row': '' }])
  })
})

describe('the bars at the window’s top and the Mac’s window buttons (OverlapState.bars: the update notice)', () => {
  /** The buttons' corner, as shared/windowButtons.ts windowButtonsBox gives it on a Mac. */
  const KEEP = { left: 0, top: 0, right: 72, bottom: 32 }

  function bars(...kids: FakeEl[]): Element[] {
    body.add(...kids)
    return kids as unknown as Element[]
  }

  it('words drawn where the buttons are are an overlap with them', () => {
    const header = bars(el('div', [0, 0, 800, 34], { 'data-update-bar': '' }).add(el('span', [16, 8, 200, 26], { 'data-plant': 'words' }, {}, '3dit 0.1.0-beta.3 is out.')))
    const r = readPage('bars', { header }, null, KEEP)
    expect(r.overlaps.map((o) => [plantOf(o.a), o.b.tag])).toEqual([['words', WINDOW_BUTTONS_NAMED]])
  })

  it('a button there is an overlap too', () => {
    const header = bars(el('div', [0, 0, 800, 34], { 'data-update-bar': '' }).add(el('button', [40, 6, 110, 28], { 'data-plant': 'later' }, {}, 'Later')))
    const r = readPage('bars', { header }, null, KEEP)
    expect(r.overlaps.map((o) => plantOf(o.a))).toEqual(['later'])
  })

  it('two bars with their room kept, the second under the buttons’ corner: nothing found', () => {
    const header = bars(
      el('div', [0, 0, 800, 34], { 'data-recovery-bar': '' }).add(el('span', [84, 8, 400, 26], {}, {}, 'Forge has unsaved work from'), el('button', [410, 6, 480, 28], {}, {}, 'Recover')),
      el('div', [0, 34, 800, 68], { 'data-update-bar': '' }).add(el('span', [84, 42, 300, 60], {}, {}, 'is out.'), el('button', [310, 40, 380, 62], {}, {}, 'Download'))
    )
    expect(count(readPage('bars', { header }, null, KEEP))).toEqual([0, 0, 0, 0])
  })

  it('a bar with no words of its own under the buttons (its background) is not an overlap, and nothing is read without the corner', () => {
    const header = bars(el('div', [0, 0, 800, 34], { 'data-update-bar': '' }).add(el('span', [84, 8, 300, 26], {}, {}, 'is out.')))
    expect(count(readPage('bars', { header }, null, KEEP))).toEqual([0, 0, 0, 0])
    const under = bars(el('div', [0, 40, 800, 74], {}).add(el('span', [16, 4, 200, 26], {}, {}, 'words')))
    expect(readPage('bars', { header: under }).overlaps).toEqual([])
  })
})
