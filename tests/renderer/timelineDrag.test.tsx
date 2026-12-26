import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * A clip dragged up over other tracks (2026-12-26, found in the built app).
 *
 * A clip that changes track is drawn anew in its new row. The drag was heard
 * on the clip's own element, so when a track on the way was taken and the clip
 * landed beside what stood there, away from the pointer, the drag was lost on
 * that track: footage dragged from under a colour card to a track above it
 * stopped behind the card. Its release was lost too, and with it the undo step
 * stayed open. Here the element that was pressed is never heard from again:
 * only the window is, as in a browser once that element is gone.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { Timeline } = await import('../../src/renderer/src/components/Timeline')

const media = (id: string): MediaAsset => ({
  id, path: `/media/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: 900, width: 1080, height: 1920,
  fps: 30, hasVideo: true, hasAudio: false, size: 1
})
const clip = (id: string, trackId: string, duration: number): Clip => ({
  id, assetId: id, trackId, start: 0, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

let page: EventTarget
/** What the window is listened to for, now. */
let heard: string[]

beforeEach(() => {
  page = new EventTarget()
  heard = []
  const { addEventListener, removeEventListener } = EventTarget.prototype
  page.addEventListener = function (this: EventTarget, type: string, ...rest: [EventListener, boolean]) {
    heard.push(type)
    addEventListener.call(this, type, ...rest)
  } as typeof page.addEventListener
  page.removeEventListener = function (this: EventTarget, type: string, ...rest: [EventListener, boolean]) {
    heard.splice(heard.indexOf(type), 1)
    removeEventListener.call(this, type, ...rest)
  } as typeof page.removeEventListener
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { activeElement: null })
  const base = emptyProject('Untitled')
  const video = base.tracks.filter((t) => t.kind === 'video')
  const project: Project = {
    ...base,
    // V1 at the bottom with the footage, V2 taken by a card, V3 empty: the rows from the top are V3, V2, V1.
    tracks: [...video, { ...video[1], id: 'v3', name: 'V3' }, ...base.tracks.filter((t) => t.kind === 'audio')],
    assets: [media('footage'), media('card')],
    clips: [clip('footage', 'v1', 120), clip('card', 'v2', 90)]
  }
  useEditor.setState({ ...useEditor.getInitialState(), project, playhead: 0 })
})
afterEach(() => vi.unstubAllGlobals())

type Props = Record<string, unknown> & { children?: ReactNode; className?: string }

/** Every element of the timeline as it is drawn now, and its lanes given a place on screen: 28 px of ruler, then rows of 62. */
function drawn(): ReactElement<Props>[] {
  let tree: ReactNode = null
  renderToStaticMarkup(createElement(function Capture(): ReactNode {
    return (tree = Timeline())
  }))
  const all: ReactElement<Props>[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!isValidElement<Props>(node)) return
    all.push(node)
    walk(node.props.children)
  }
  walk(tree)
  const lanes = all.filter((e) => 'data-timeline-lanes' in e.props)
  expect(lanes).toHaveLength(1)
  ;(lanes[0].props.ref as { current: unknown }).current = { getBoundingClientRect: () => ({ top: 0, left: 0 }), scrollTop: 0, scrollLeft: 0, clientWidth: 1000 }
  return all
}

const row = (fromTheTop: number): number => 28 + 62 * fromTheTop + 31

/** A press on the footage, or on one of its two edges. Its own element hears nothing after this. */
function pressFootage(part: 'clip' | 'end' = 'clip', pointerId = 1): Props {
  const all = drawn()
  const body = all.filter((e) => e.key === 'footage' && e.props.className?.includes('group/clip'))
  expect(body).toHaveLength(1)
  let props = body[0].props
  if (part === 'end') {
    const edges: Props[] = []
    const walk = (node: ReactNode): void => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!isValidElement<Props>(node)) return
      if (node.props.className?.includes('cursor-e-resize')) edges.push(node.props)
      walk(node.props.children)
    }
    walk(body[0])
    expect(edges).toHaveLength(1)
    props = edges[0]
  }
  const target = { setPointerCapture: () => undefined }
  ;(props.onPointerDown as (e: unknown) => void)({
    button: 0, buttons: 1, pointerId, clientX: 20, clientY: row(2), target, currentTarget: target,
    shiftKey: false, metaKey: false, ctrlKey: false, preventDefault: () => undefined, stopPropagation: () => undefined
  })
  return props
}

const say = (type: string, x: number, y: number, pointerId = 1): void =>
  void page.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, pointerId, buttons: type === 'pointerup' ? 0 : 1 }))
const footage = (): Clip => useEditor.getState().project.clips.find((c) => c.id === 'footage')!
const where = (): string => `${footage().trackId} at ${footage().start}`

describe('a clip dragged past a track that is taken', () => {
  it('goes on to the track the pointer is over, and keeps its place in time', () => {
    pressFootage()
    say('pointermove', 20, row(1))
    // Beside the card, 90 frames on: no longer under the pointer.
    expect(where()).toBe('v2 at 90')
    say('pointermove', 20, row(0))
    expect(where()).toBe('v3 at 0')
    say('pointerup', 20, row(0))
    expect(where()).toBe('v3 at 0')
  })

  it('is one undo step, closed by the release wherever that is', () => {
    pressFootage()
    say('pointermove', 20, row(1))
    say('pointermove', 20, row(0))
    say('pointerup', 900, 900)
    // The step is closed: what is done next is a step of its own.
    useEditor.getState().moveClip('footage', 300)
    useEditor.getState().undo()
    expect(where()).toBe('v3 at 0')
    useEditor.getState().undo()
    expect(where()).toBe('v1 at 0')
  })

  it('is let go at the release: a pointer that passes later moves nothing', () => {
    for (const end of ['pointerup', 'pointercancel']) {
      pressFootage()
      say('pointermove', 20, row(0))
      say(end, 20, row(0))
      const before = where()
      say('pointermove', 400, row(1))
      expect(where(), end).toBe(before)
      // And nothing goes on listening, or the next drag's every move would be done twice.
      expect(heard, end).toEqual([])
    }
  })

  it('follows the pointer that pressed it, and no other', () => {
    pressFootage('clip', 7)
    say('pointermove', 20, row(0), 8)
    expect(where()).toBe('v1 at 0')
    say('pointerup', 20, row(2), 8)
    say('pointermove', 20, row(0), 7)
    expect(where()).toBe('v3 at 0')
    say('pointerup', 20, row(0), 7)
  })

  it('a held edge is heard on the window too, once for each move', () => {
    const zoom = useEditor.getState().zoom
    const props = pressFootage('end')
    // Two hearers of one move would do its work twice.
    expect(Object.keys(props).filter((k) => /^onPointer(Move|Up|Cancel)$/.test(k))).toEqual([])
    say('pointermove', 20 - 30 * zoom, row(2))
    expect(footage().duration).toBe(90)
    say('pointerup', 20 - 30 * zoom, row(2))
    useEditor.getState().undo()
    expect(footage().duration).toBe(120)
  })
})
