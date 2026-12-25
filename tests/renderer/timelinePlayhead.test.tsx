import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, formatTimecode, type Clip, type MediaAsset } from '@shared/timeline'

/*
 * Fine-tuning Round 9, item 1: playing must not redraw the timeline.
 *
 * `Timeline` read the playhead, so every lane and every clip was redrawn on
 * every frame played. Only `Playhead` reads it now. No test here counts real
 * redraws (there is no browser); these ask the question a redraw hangs on:
 * does any selector the timeline handed the store answer differently when only
 * the playhead or `playing` moves? zustand redraws a component exactly then.
 *
 * The store is the real one behind a plain selector (as playSelectName does),
 * which also writes down every selector it is handed.
 */

type Selector = (state: unknown) => unknown
const seen = vi.hoisted(() => ({ selectors: [] as ((state: unknown) => unknown)[] }))

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign(
    (select: Selector) => {
      seen.selectors.push(select)
      return select(store.getState())
    },
    { getState: store.getState, setState: store.setState, getInitialState: store.getInitialState, subscribe: store.subscribe }
  )
  return { ...real, useEditor }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { Timeline } = await import('../../src/renderer/src/components/Timeline')
const state = useEditor.getState

const video: MediaAsset = {
  id: 'a1', path: '/media/walk.mp4', name: 'walk.mp4', kind: 'video', durationFrames: 900, width: 1080, height: 1920,
  fps: 30, hasVideo: true, hasAudio: true, size: 1
}
const clip = (id: string, start: number): Clip => ({
  id, assetId: 'a1', trackId: 'v1', start, duration: 100, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

beforeEach(() => {
  const base = emptyProject('Untitled')
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: { ...base, assets: [video], clips: [clip('c1', 0), clip('c2', 100), clip('c3', 200)] },
    playhead: 0,
    playing: false,
    rangeIn: null,
    rangeOut: null
  })
  seen.selectors = []
})

/** The timeline drawn once: what its own body asked the store, what everything below it asked, and the tree it returned. */
function drawn(): { body: Selector[]; below: Selector[]; tree: ReactNode; markup: string } {
  seen.selectors = []
  let body: Selector[] = []
  let tree: ReactNode = null
  const markup = renderToStaticMarkup(
    createElement(function Capture(): ReactNode {
      tree = Timeline()
      body = [...seen.selectors]
      return tree
    })
  )
  return { body, below: seen.selectors.slice(body.length), tree, markup }
}

/** Every element of a tree, without opening the components in it. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Record<string, unknown>>(node)) return []
  return [node, ...elements(node.props.children as ReactNode)]
}

const moves = (selectors: Selector[], change: Record<string, unknown>): Selector[] => {
  const before = state()
  const after = { ...before, ...change }
  return selectors.filter((select) => !Object.is(select(before), select(after)))
}

describe('playing redraws the playhead, not the timeline', () => {
  it('nothing the timeline itself asks the store changes with the playhead or with playing', () => {
    const { body, below } = drawn()
    // An empty recording would pass everything below.
    expect(body.length).toBeGreaterThan(20)
    expect(below.length).toBeGreaterThan(0)
    expect(moves(body, { playhead: state().playhead + 1 })).toEqual([])
    expect(moves(body, { playing: true })).toEqual([])
  })

  it('nor with how far a split has come (Split vocals and music): its line is drawn by itself', () => {
    const { body, below } = drawn()
    const further = { splitting: { stage: 'split', progress: 0.5 } }
    expect(moves(body, further)).toEqual([])
    expect(moves(below, further)).toHaveLength(1)
  })

  it('in the whole drawn tree exactly one selector follows the playhead and one follows playing', () => {
    const { body, below } = drawn()
    const all = [...body, ...below]
    expect(moves(all, { playhead: state().playhead + 1 })).toHaveLength(1)
    expect(moves(all, { playing: true })).toHaveLength(1)
  })

  it('no selector answers with a new object each time it is asked (that would redraw on every store change)', () => {
    const { body, below } = drawn()
    const same = state()
    expect([...body, ...below].filter((select) => !Object.is(select(same), select(same)))).toEqual([])
  })
})

describe('the playhead still does its work', () => {
  it('its line stands at the frame times the zoom, and its head says the time', () => {
    useEditor.setState({ playhead: 45, zoom: 2 })
    const { markup } = drawn()
    expect(markup).toContain('style="left:90px;height:')
    expect(markup).toContain(`title="${formatTimecode(45, state().project.settings.fps)} — drag to scrub"`)
  })

  it('Mark in and Mark out take the frame of the click, not the frame the timeline was last drawn at', () => {
    const { tree } = drawn()
    const button = (title: string): (() => void) => {
      const found = elements(tree).filter((e) => e.type === 'button' && e.props.title === title)
      expect(found, title).toHaveLength(1)
      return found[0].props.onClick as () => void
    }
    const markIn = button('Mark in at the playhead (I)')
    const markOut = button('Mark out at the playhead (O)')
    // Played on since that drawing: nothing redrew the buttons.
    useEditor.setState({ playhead: 60 })
    markIn()
    useEditor.setState({ playhead: 140 })
    markOut()
    expect(state().rangeIn).toBe(60)
    expect(state().rangeOut).toBe(140)
  })

  it('the page-turning scroll moved with it, and still runs on the playhead, on playing and on the zoom', () => {
    const source = readFileSync(resolve(__dirname, '..', '..', 'src/renderer/src/components/Timeline.tsx'), 'utf8')
    expect([...source.matchAll(/^export function Timeline\(\)/gm)]).toHaveLength(1)
    expect([...source.matchAll(/^function Playhead\(/gm)]).toHaveLength(1)
    const own = source.slice(source.indexOf('function Playhead('))
    expect([...source.matchAll(/followScroll\(\{/g)]).toHaveLength(1)
    expect(own).toMatch(/followScroll\(\{[\s\S]*?if \(next !== null\) lane\.scrollLeft = next\n {2}\}, \[playhead, playing, zoom\]\)/)
  })
})
