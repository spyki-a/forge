import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { transitionsFromMasks, TRANSITIONS } from '@shared/transitions/registry'
import type { MaskTag } from '@shared/transitions/classify'

/*
 * Round 4 of the fine-tuning, items 16 and 11 (docs/POLISH.md 4.16, 4.11), in
 * the Trimmer's Transition in: a tag chip only narrows the list (it used to
 * apply the tag's first wipe and move the track), the narrowed list says
 * "Pick one" when what is applied is not in it, and the sentence under the
 * buttons says which way a transition here goes.
 *
 * As tests/renderer/libraryPacksRefresh.test.tsx does it: React's hooks
 * stood in for (the panel's first useState(null), its tag filter, starts as
 * `stand.tag`; a setter only records), the store and the catalogue mocked to
 * plain selectors over their REAL state, rendered to static markup for what
 * is on screen, and called as a function for a press.
 */

const stand = vi.hoisted(() => ({
  tag: null as MaskTag | null,
  nullSeen: false,
  setters: [] as unknown[]
}))

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  return {
    ...real,
    useState: (initial: unknown) => {
      let value = typeof initial === 'function' ? (initial as () => unknown)() : initial
      if (value === null && !stand.nullSeen) {
        stand.nullSeen = true
        value = stand.tag
      }
      return [value, (next: unknown) => void stand.setters.push(next)]
    },
    useEffect: () => undefined,
    useLayoutEffect: () => undefined,
    useMemo: (make: () => unknown) => make(),
    useCallback: (fn: unknown) => fn,
    useRef: (current: unknown) => ({ current })
  }
})

function selectorOver<S>(store: { getState: () => S; setState: unknown; getInitialState: unknown; subscribe: unknown }) {
  return Object.assign((select: (s: S) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
}

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: selectorOver(real.useEditor) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  return { ...real, useCatalog: selectorOver(real.useCatalog) }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')

const state = useEditor.getState
const MASK = transitionsFromMasks([{ id: 'mask:grid', name: 'test grid', file: 'masks/grid.png', tags: ['grid'] }])[0]

const ANCHORED = 'The clip before plays a little longer, so nothing else moves.'
const RIPPLED = 'This clip and the clips after it on this track move earlier to overlap the clip before.'
const FIRST = 'Nothing moves: there is no clip before this one to overlap, so this costs no time.'

const asset = (id: string, kind: MediaAsset['kind'], durationFrames: number): MediaAsset => ({
  id, path: `/media/${id}`, name: id, kind, durationFrames, width: 1920, height: 1080,
  fps: 30, hasVideo: true, hasAudio: kind === 'video', size: 1
})
const clip = (id: string, assetId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'v1', start, duration: 100, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

/** A then B on V1, B selected; `first` over A, `second` over B. */
function open(first: Partial<Clip> = {}, second: Partial<Clip> = {}, tag: MaskTag | null = null, selected = 'B'): Project {
  const project: Project = {
    ...emptyProject('panel'),
    assets: [asset('photo', 'image', 150), asset('film', 'video', 100)],
    clips: [clip('A', 'photo', 0, first), clip('B', 'photo', 100, second)]
  }
  useEditor.setState({ ...useEditor.getInitialState(), project, selectedClipId: selected, selectedClipIds: [selected], past: [], future: [], notices: [] })
  stand.tag = tag
  return project
}

function markup(): string {
  stand.nullSeen = false
  return renderToStaticMarkup(createElement(Inspector))
}

interface Host {
  type: string
  props: Record<string, unknown>
}

/** The panel's own host elements, without going into the components it draws. */
function hosts(node: ReactNode, out: Host[] = []): Host[] {
  if (Array.isArray(node)) {
    for (const child of node) hosts(child as ReactNode, out)
    return out
  }
  if (!isValidElement(node)) return out
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  if (typeof node.type === 'string') out.push({ type: node.type, props })
  else if (typeof node.type === 'function') return out
  return hosts(props.children, out)
}

beforeEach(() => {
  useCatalog.setState({ transitions: [...TRANSITIONS, MASK], transitionsError: null })
  stand.setters = []
  open()
})

describe('a tag chip in Transition in', () => {
  it('only narrows the list: no clip changes, no undo step', () => {
    const before = open()
    stand.nullSeen = false
    const tree = (Inspector as () => ReactNode)()
    const chips = hosts(tree).filter((h) => h.type === 'button' && /^\d+ masks$/.test(String(h.props.title)))
    expect(chips).toHaveLength(1)
    ;(chips[0].props.onClick as () => void)()
    expect(stand.setters).toEqual(['grid'])
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(0)
  })

  it('with nothing applied, shows the narrowed list with a disabled "Pick one" first', () => {
    open({}, {}, 'grid')
    const html = markup()
    expect(html).toContain('<option value="" disabled="" selected="">Pick one</option>')
    const options = [...html.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1])
    expect(options).toEqual(['', MASK.id])
    // The Length waits for a transition.
    expect(html).not.toContain('>Length<')
  })

  it('says "Pick one" while what is applied is not in the narrowed list, and shows the applied one when it is', () => {
    open({}, { transitionIn: { id: 'dissolve', durationFrames: 10, anchored: true } }, 'grid')
    expect(markup()).toContain('<option value="" disabled="" selected="">Pick one</option>')
    open({}, { transitionIn: { id: MASK.id, durationFrames: 10, anchored: true } }, 'grid')
    const html = markup()
    expect(html).not.toContain('Pick one')
    expect(html).toContain(`<option value="${MASK.id}" selected="">`)
  })

  it('with no tag and nothing applied, shows no list at all', () => {
    open()
    const html = markup()
    expect(html).not.toContain('<select')
    expect(html).not.toContain('Pick one')
  })
})

describe('the sentence under Transition in', () => {
  it('follows the way a transition here goes', () => {
    // Two photos: the clip before has the room.
    open()
    expect(markup()).toContain(ANCHORED)
    // A video that plays to its file's end before it: the track closes up.
    open({ assetId: 'film' })
    expect(markup()).toContain(RIPPLED)
    // Once there is one, its mark says which.
    open({}, { transitionIn: { id: 'dissolve', durationFrames: 10, anchored: true } })
    expect(markup()).toContain(ANCHORED)
    open({}, { transitionIn: { id: 'dissolve', durationFrames: 10 } })
    expect(markup()).toContain(RIPPLED)
    // The first clip on its track, as before.
    open({}, {}, null, 'A')
    const first = markup()
    expect(first).toContain(FIRST)
    expect(first).not.toContain(ANCHORED)
    expect(first).not.toContain(RIPPLED)
  })
})
