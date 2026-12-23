import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

/*
 * The Shelf, rendered (docs/WINDOW.md §3.2, §6 Steps 9 and 11). The source
 * half is tests/shelf.test.ts.
 *
 * Home: the sixteen shown tiles, in the registry's order, each with its label and
 * its tooltip, plain buttons that say nothing about being pressed; "soon"
 * under Narration; a busy badge on exactly the tiles whose tool has a run
 * under way. Pressing a tile opens its own tool. An open tool (step 11): the
 * grid folded into a strip over the tool's panel — the Home tile, then every
 * tool icon-only, named by its tooltip, the open one pressed and no other —
 * and no "← Tools" header. Pressing another strip tile opens it; pressing the
 * pressed one, or Home, goes back to the grid.
 *
 * Rendered to static markup, so no effect runs. The store is a plain selector
 * over a copy of its real initial state, as in stripsRender.test.ts: on the
 * server zustand answers every selector from the initial state, and could
 * never show a tool open.
 */

const fake = vi.hoisted(() => ({
  initial: {} as Record<string, unknown>,
  state: {} as Record<string, unknown>
}))

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  fake.initial = { ...(real.useEditor.getState() as unknown as Record<string, unknown>) }
  const useEditor = Object.assign((select: (s: Record<string, unknown>) => unknown) => select(fake.state), {
    getState: () => fake.state
  })
  return { ...real, useEditor }
})

const { Shelf, HOME_TITLE } = await import('../../src/renderer/src/components/shelf/Shelf')
const { SHELF_TOOLS } = await import('../../src/renderer/src/components/shelf/tools')
const { BUSY_TITLE } = await import('../../src/renderer/src/components/ui/Tile')

const render = (): string => renderToStaticMarkup(createElement(Shelf))

/** Each tile's button markup, by its data-shelf-tile id, in document order. */
function tiles(html: string): { id: string; markup: string }[] {
  return [...html.matchAll(/<button\b[^>]*data-shelf-tile="([^"]+)"[^>]*>[^]*?<\/button>/g)].map((m) => ({ id: m[1], markup: m[0] }))
}

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

beforeEach(() => {
  fake.state = { ...fake.initial, shelfTool: null }
})

describe('the Shelf’s home', () => {
  it('draws every tile, in the registry’s order, with its label and tooltip', () => {
    const html = render()
    expect(html).toContain('data-shelf-tool="home"')
    const drawn = tiles(html)
    expect(drawn.map((t) => t.id)).toEqual(SHELF_TOOLS.map((tool) => tool.id))
    for (const [i, tool] of SHELF_TOOLS.entries()) {
      expect(drawn[i].markup, tool.id).toContain(`title="${escape(tool.hint)}"`)
      expect(drawn[i].markup, tool.id).toContain(`>${escape(tool.label)}</span>`)
      // A home tile only goes somewhere (step 11, the step 9 nit): a plain
      // button, never a toggle announcing "not pressed".
      expect(drawn[i].markup, tool.id).not.toContain('aria-pressed')
    }
    // No tool open: no strip, no panel.
    expect(html).not.toContain('data-shelf-panel')
    expect(html).not.toContain('data-shelf-strip')
    expect(html).not.toContain(HOME_TITLE)
  })

  it('says "soon" under Narration, and under nothing else', () => {
    const drawn = tiles(render())
    const soon = drawn.filter((t) => t.markup.includes('>soon</span>')).map((t) => t.id)
    expect(soon).toEqual(['narration'])
  })

  it('wears a busy badge on exactly the tiles whose run is under way', () => {
    const badged = (): string[] => tiles(render()).filter((t) => t.markup.includes(`title="${BUSY_TITLE}"`)).map((t) => t.id)
    expect(badged()).toEqual([])
    fake.state.reelBuilding = true
    expect(badged()).toEqual(['beat-sync', 'one-photo'])
    fake.state.reelBuilding = false
    fake.state.gridBuilding = true
    expect(badged()).toEqual(['grid-split'])
    fake.state.gridBuilding = false
    fake.state.transcribing = { a: { progress: null } }
    expect(badged()).toEqual(['upload', 'transcript'])
  })

  it('draws the small tile in a grid of auto-filled columns, three to a 240 px row', () => {
    const html = render()
    const grid = /<div class="([^"]*\bgrid\b[^"]*)"/.exec(html)
    expect(grid, 'the grid').not.toBeNull()
    // minmax(3.5rem) with 12 px gaps in 14 px of padding: 3 × 56 + 2 × 12 = 192 ≤ 212 < 4 × 56 + 3 × 12.
    expect(grid![1]).toContain('grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))]')
    expect(grid![1]).toContain('gap-3')
    expect(html).toMatch(/data-shelf-tool="home" class="[^"]*\bp-3\.5\b/)
    const inner = 240 - 2 * 14
    expect(3 * 56 + 2 * 12).toBeLessThanOrEqual(inner)
    expect(4 * 56 + 3 * 12).toBeGreaterThan(inner)
  })
})

/**
 * The buttons a tree of elements comes to, with their props — the handlers
 * included, which static markup drops.
 *
 * Each function component is called as the renderer would call it. That is
 * safe here only because the store is mocked to a plain selector, so the
 * Shelf's components have no hook of their own; the walk stops at a button,
 * and never expands a class (the panel's error boundary) or an icon.
 */
function buttons(node: ReactNode, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(node)) {
    for (const child of node) buttons(child as ReactNode, out)
    return out
  }
  if (!isValidElement(node)) return out
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  if (node.type === 'button') {
    out.push(props)
    return out
  }
  const type = node.type as unknown
  if (typeof type === 'function') {
    if ((type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) return out
    return buttons((type as (p: unknown) => ReactNode)(props), out)
  }
  // A host element, a fragment — or an icon (forwardRef), which has no children.
  return buttons(props.children, out)
}

describe('pressing a tile', () => {
  it('opens that tile’s tool, for every tile on the home grid', () => {
    // Pinned from the source too (tests/shelf.test.ts), but each link there is
    // pinned on its own: a tile that drew fine and did nothing — ShelfHome
    // handing its tiles a dead `onOpen` — passed every test. This presses each.
    const opened: unknown[] = []
    fake.state.setShelfTool = (tool: unknown): void => {
      opened.push(tool)
    }
    const tiles = buttons(createElement(Shelf)).filter((b) => b['data-shelf-tile'] !== undefined)
    expect(tiles.map((b) => b['data-shelf-tile'])).toEqual(SHELF_TOOLS.map((tool) => tool.id))
    for (const [i, tool] of SHELF_TOOLS.entries()) {
      const click = tiles[i].onClick
      expect(typeof click, tool.id).toBe('function')
      ;(click as () => void)()
      expect(opened, tool.id).toEqual([tool.id])
      opened.length = 0
      // And what the store then holds is the face the Shelf shows.
      fake.state.shelfTool = tool.id
      expect(render(), tool.id).toContain(`data-shelf-tool="${tool.id}"`)
      fake.state.shelfTool = null
    }
  })

  it('in the strip: another tool’s tile opens it, the pressed one goes home, and so does Home', () => {
    // Pressed from every open tool, so a tile that only works from one place —
    // or a Home that opens the first tool — cannot pass.
    const opened: unknown[] = []
    fake.state.setShelfTool = (tool: unknown): void => {
      opened.push(tool)
    }
    for (const open of SHELF_TOOLS) {
      fake.state.shelfTool = open.id
      const pressable = buttons(createElement(Shelf))
      const homes = pressable.filter((b) => b['data-shelf-home'] !== undefined)
      expect(homes, open.id).toHaveLength(1)
      ;(homes[0].onClick as () => void)()
      expect(opened, `${open.id}: Home`).toEqual([null])
      opened.length = 0
      const strip = pressable.filter((b) => b['data-shelf-tile'] !== undefined)
      expect(strip.map((b) => b['data-shelf-tile']), open.id).toEqual(SHELF_TOOLS.map((tool) => tool.id))
      for (const [i, tool] of SHELF_TOOLS.entries()) {
        ;(strip[i].onClick as () => void)()
        expect(opened, `${open.id} open, pressing ${tool.id}`).toEqual([tool.id === open.id ? null : tool.id])
        opened.length = 0
      }
    }
  })
})

/** An open tool's markup cut where the census cuts it: the strip above the panel's box, the panel from it. */
function openFace(id: string): { html: string; strip: string; panel: string } {
  fake.state.shelfTool = id
  const html = render()
  // From the `<` of the box's own tag, so the strip's half is whole tags only.
  const at = html.lastIndexOf('<', html.indexOf('data-shelf-panel'))
  expect(html.indexOf('data-shelf-panel'), `${id}: the panel's box`).toBeGreaterThan(-1)
  expect(html.slice(at)).toMatch(/^<div data-shelf-panel/)
  expect(html.indexOf('data-shelf-strip'), `${id}: the strip, above the panel`).toBeGreaterThan(-1)
  expect(html.indexOf('data-shelf-strip')).toBeLessThan(at)
  return { html, strip: html.slice(0, at), panel: html.slice(at) }
}

describe('an open tool', () => {
  it('folds the grid into the strip — Home, then every tool, only the open one pressed — over its panel', () => {
    for (const open of SHELF_TOOLS) {
      const { html, strip, panel } = openFace(open.id)
      expect(html, open.id).toContain(`data-shelf-tool="${open.id}"`)
      // The strip's buttons: Home first, then one per registry entry — counted
      // from the registry, never a literal — and nothing else.
      const pressable = [...strip.matchAll(/<button\b[^>]*>/g)].map((m) => m[0])
      expect(pressable, open.id).toHaveLength(SHELF_TOOLS.length + 1)
      expect(pressable[0], `${open.id}: Home first`).toContain('data-shelf-home')
      expect(pressable[0]).toContain(`title="${HOME_TITLE}"`)
      expect(pressable[0]).toContain(`aria-label="${HOME_TITLE}"`)
      // Home is never the open tool, so it is no toggle.
      expect(pressable[0]).not.toContain('aria-pressed')
      const drawn = tiles(strip)
      expect(drawn.map((t) => t.id), open.id).toEqual(SHELF_TOOLS.map((tool) => tool.id))
      // Exactly one pressed, and it is the open tool; every other says it is not.
      expect(drawn.filter((t) => t.markup.includes('aria-pressed="true"')).map((t) => t.id), open.id).toEqual([open.id])
      expect(drawn.filter((t) => t.markup.includes('aria-pressed="false"')), open.id).toHaveLength(SHELF_TOOLS.length - 1)
      // And it LOOKS pressed — the pale blue, inset (the step 3 look) — while the others are raised.
      for (const t of drawn) {
        const button = /^<button\b[^>]*class="([^"]*)"/.exec(t.markup)![1].split(/\s+/)
        const down = t.id === open.id
        expect(button.includes('bg-accent-900'), `${open.id}: ${t.id} blue`).toBe(down)
        expect(button.includes('shadow-pressed'), `${open.id}: ${t.id} inset`).toBe(down)
        expect(button.includes('shadow-raised-xs'), `${open.id}: ${t.id} raised`).toBe(!down)
      }
      // Icon-only: each tool's name is its tooltip and its name, and no text is drawn —
      // but a tool not built yet warns in its tooltip, as its home tile does (2026-12-09).
      for (const [i, tool] of SHELF_TOOLS.entries()) {
        expect(drawn[i].markup, tool.id).toContain(`title="${escape(tool.soon ? tool.hint : tool.label)}"`)
        if (tool.soon) expect(tool.hint, tool.id).toMatch(/^Coming soon: /)
        expect(drawn[i].markup, tool.id).toContain(`aria-label="${escape(tool.label)}"`)
        expect(drawn[i].markup.replace(/<[^>]*>/g, ''), tool.id).toBe('')
      }
      // Narration, the one not built, says so in the folded strip too: never its bare name.
      const narration = drawn.find((t) => t.id === 'narration')!
      expect(narration.markup, open.id).toMatch(/title="Coming soon: give a topic;/)
      expect(narration.markup, open.id).not.toContain('title="Narration"')
      // The ← header is gone: no way back but the tiles, no "Tools" text.
      expect(html, open.id).not.toContain('Back to all the tools')
      expect(strip.replace(/<[^>]*>/g, ''), open.id).toBe('')
      expect(html, open.id).not.toMatch(/>\s*Tools\s*</)
      // The tiles are all in the strip; the panel holds the tool, not tiles.
      expect(panel, open.id).not.toContain('data-shelf-tile')
      expect(panel, open.id).not.toContain('data-shelf-strip')
    }
  })

  it('shows the panel of the tool that is open, under the strip', () => {
    const { strip, panel } = openFace('grade')
    expect(panel).toContain('<span>+ Look</span>')
    expect(strip).not.toContain('+ Look')
  })

  it('keeps the busy badges on the strip, so a run shows while another tool is open', () => {
    const badged = (): string[] =>
      tiles(openFace('upload').strip)
        .filter((t) => t.markup.includes(`title="${BUSY_TITLE}"`))
        .map((t) => t.id)
    expect(badged()).toEqual([])
    fake.state.reelBuilding = true
    expect(badged()).toEqual(['beat-sync', 'one-photo'])
    fake.state.reelBuilding = false
    fake.state.gridBuilding = true
    expect(badged()).toEqual(['grid-split'])
  })

  it('Narration says what it will do and that it is not built', () => {
    fake.state.shelfTool = 'narration'
    const html = render()
    expect(html).toContain('Topic and length in, narration and a cut out.')
    expect(html).toContain('>not built yet</span>')
  })

  it('an id the registry does not have shows the tiles, not an empty column', () => {
    fake.state.shelfTool = 'no-such-tool'
    expect(render()).toContain('data-shelf-tool="home"')
  })

  /*
   * The hidden tools: Strip flashes (the owner, 2026-12-09; docs/PRODUCT.md
   * 6.3), Depth / Parallax and 3D props (2026-12-23). Written out here by id,
   * label and tooltip, never through HIDDEN_TOOLS or the shown list, so a tool
   * that comes back into the list by accident fails.
   */
  const HIDDEN = [
    { id: 'strip-flashes', label: 'Strip flashes', hint: 'Slices of a shot that flash on the beat', panel: 'Add flashes' },
    { id: 'depth-parallax', label: 'Depth / Parallax', hint: 'Photos cut into depth planes that move apart as the camera drifts', panel: 'This tile builds nothing by itself.' },
    { id: 'props-3d', label: '3D props', hint: '3D props that pop up on the words they are named by', panel: 'Place props' }
  ]

  it('draws no hidden tool’s tile, name or tooltip, on the home grid or in any open tool’s strip', () => {
    const home = render()
    for (const tool of HIDDEN) {
      expect(tiles(home).map((t) => t.id), tool.id).not.toContain(tool.id)
      expect(home, tool.id).not.toContain(tool.label)
      expect(home, tool.id).not.toContain(tool.hint)
    }
    for (const open of SHELF_TOOLS) {
      const { strip } = openFace(open.id)
      for (const tool of HIDDEN) {
        expect(tiles(strip).map((t) => t.id), `${open.id} open: ${tool.id}`).not.toContain(tool.id)
        expect(strip, `${open.id} open: ${tool.id}`).not.toContain(tool.label)
        expect(strip, `${open.id} open: ${tool.id}`).not.toContain(tool.hint)
      }
    }
  })

  it('falls back to the home grid, with no error, when a hidden tool is the open one', () => {
    for (const tool of HIDDEN) {
      fake.state.shelfTool = tool.id
      const html = render()
      expect(html, tool.id).toContain('data-shelf-tool="home"')
      expect(html, tool.id).not.toContain('data-shelf-panel')
      expect(html, tool.id).not.toContain(tool.panel)
    }
  })

  /*
   * A depth bake runs only inside the two reel builds (fiveLinesTrue.test.ts
   * holds that), and the Depth / Parallax tile, which wore a badge for any
   * bake, is hidden: these two badges are all that shows one from elsewhere.
   */
  it('shows a depth bake inside a reel build on Beat sync and One photo, on the grid and on the strip', () => {
    fake.state.reelBuilding = true
    fake.state.baking = { a: { progress: 0.4 } }
    const badged = (html: string): string[] =>
      tiles(html)
        .filter((t) => t.markup.includes(`title="${BUSY_TITLE}"`))
        .map((t) => t.id)
    expect(badged(render())).toEqual(['beat-sync', 'one-photo'])
    expect(badged(openFace('upload').strip)).toEqual(['beat-sync', 'one-photo'])
  })
})

/*
 * The Transcript tile and the panel beside the picture (the clip maker's
 * layout, 2026-11-27): the tile is one line and a toggle, and the clip's words
 * are the fold-out's Transcript tab. Opening the tile opens that tab on them,
 * so the words stay one click away — on the way IN only: a panel the person
 * closes while the tile stays open is never opened again by the Shelf.
 */
describe('the Transcript tile opens the panel beside the picture', () => {
  function pressing(): { opened: unknown[]; folded: unknown[][] } {
    const opened: unknown[] = []
    const folded: unknown[][] = []
    fake.state.setShelfTool = (tool: unknown): void => void opened.push(tool)
    fake.state.openFoldout = (...args: unknown[]): void => void folded.push(args)
    return { opened, folded }
  }

  it('from the home grid: the tile, and the panel on the selected clip’s words; no other tile touches the panel', () => {
    const { opened, folded } = pressing()
    const tiles = buttons(createElement(Shelf)).filter((b) => b['data-shelf-tile'] !== undefined)
    for (const [i, tool] of SHELF_TOOLS.entries()) {
      ;(tiles[i].onClick as () => void)()
      expect(opened, tool.id).toEqual([tool.id])
      expect(folded, tool.id).toEqual(tool.id === 'transcript' ? [['transcript', 'clip']] : [])
      opened.length = 0
      folded.length = 0
    }
  })

  it('from the strip: into the tile opens the panel; the tile pressed again, or Home, does not', () => {
    const { opened, folded } = pressing()
    for (const open of SHELF_TOOLS) {
      fake.state.shelfTool = open.id
      const pressable = buttons(createElement(Shelf))
      ;(pressable.find((b) => b['data-shelf-home'] !== undefined)!.onClick as () => void)()
      expect(folded, `${open.id}: Home`).toEqual([])
      const strip = pressable.filter((b) => b['data-shelf-tile'] !== undefined)
      ;(strip.find((b) => b['data-shelf-tile'] === 'transcript')!.onClick as () => void)()
      // Pressed while it is the open tool, the tile goes home and leaves the panel alone.
      expect(folded, `${open.id} open, pressing transcript`).toEqual(open.id === 'transcript' ? [] : [['transcript', 'clip']])
      opened.length = 0
      folded.length = 0
    }
  })

  it('never opens it while drawing: a panel closed with the tile open stays closed', () => {
    const { folded } = pressing()
    fake.state.shelfTool = 'transcript'
    fake.state.foldout = { open: false, tab: 'transcript', words: 'clip' }
    render()
    buttons(createElement(Shelf))
    expect(folded).toEqual([])
  })
})
