import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip } from '@shared/timeline'
import { defaultMask, type MaskShape } from '@shared/render/mask'
import { ASPECTS } from '@shared/render/aspect'

/*
 * The mask's ring and handles on the picture (MaskOverlay.tsx) stand where the
 * mask is: on the clip's own window, turned with it. The preview and the file
 * both cut the mask there (maskShape.test.ts), and handles anywhere else pull
 * a shape that is not under them.
 */

let onFrame: ((e: { clientX: number; clientY: number }) => void) | null = null
vi.mock('../../src/renderer/src/drag', () => ({
  startDrag: (_e: unknown, handle: { onFrame: typeof onFrame }) => void (onFrame = handle.onFrame)
}))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  return { ...real, useEditor: Object.assign((select: (s: unknown) => unknown) => select(store.getState()), { getState: store.getState, setState: store.setState, getInitialState: store.getInitialState }) }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { MaskOverlay } = await import('../../src/renderer/src/components/MaskOverlay')

/** The finished picture on screen, a quarter of 1080 by 1920. */
const FRAME = { x: 10, y: 20, width: 270, height: 480 }
/** A square window up and to the right: 648 by 648 of the canvas from 378,252, so 162 on screen round 185.5,164. */
const WINDOW = { x: 0.3, y: -0.4, scale: 0.6, scaleY: 0.3375 }

const now = (): Clip => useEditor.getState().project.clips[0]
function put(place: Partial<Clip['transform']>, shape: Partial<MaskShape> = {}): void {
  const clip: Clip = {
    id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...place },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    mask: { ...defaultMask('reveal'), shape: { ...defaultMask().shape, ...shape } }
  }
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject('mask'), clips: [clip] }, past: [] })
}

type Element = { props: Record<string, unknown> & { children?: ReactNode } }
/** Every element the overlay draws, and the ring's centre, turn and half sizes. */
function drawn(): { all: Element[]; ring: number[] } {
  let tree: ReactNode = null
  const Probe = (): ReactNode => (tree = MaskOverlay({ clip: now(), mask: now().mask!, frame: FRAME, canvas: ASPECTS['9:16'] }))
  const html = renderToStaticMarkup(<Probe />)
  const all: Element[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    all.push(node as Element)
    walk((node as Element).props.children)
  }
  walk(tree)
  const at = [...new Set([...html.matchAll(/translate\(([\d.-]+) ([\d.-]+)\) rotate\(([\d.-]+)\)/g)].map((m) => m.slice(1).join()))]
  expect(at, 'the ring and the hole in the veil are one').toHaveLength(1)
  const size = /<ellipse[^>]* rx="([\d.]+)" ry="([\d.]+)"/.exec(html)!
  return { all, ring: [...at[0].split(','), size[1], size[2]].map((v) => Number(Number(v).toFixed(3))) }
}
/** Pulls the element that has this handler, and is `which` of them, from one place on the page to another. */
function pull(handler: 'onPointerDown' | 'onDown', which: number, from: [number, number], to: [number, number]): void {
  const held = drawn().all.filter((e) => typeof e.props[handler] === 'function')
  ;(held[which].props[handler] as (e: unknown) => void)({ clientX: from[0], clientY: from[1] })
  onFrame!({ clientX: to[0], clientY: to[1] })
}
const MOVE = ['onPointerDown', 0] as const
const [WIDER, TALLER, TURN] = [['onDown', 0], ['onDown', 1], ['onDown', 2]] as const
const close = (got: number, want: number): void => expect(got).toBeCloseTo(want, 6)

beforeEach(() => {
  onFrame = null
})

describe('the mask’s ring on the picture', () => {
  it('stands on a clip that fills the frame as it always did', () => {
    put({}, { x: 0.25, width: 0.2, height: 0.1, rotation: 15 })
    expect(drawn().ring).toEqual([10 + 67.5, 20 + 240, 15, 54, 48])
  })

  it('stands on the clip’s own window, and turns with it', () => {
    put(WINDOW)
    expect(drawn().ring).toEqual([185.5, 164, 0, 40.5, 40.5])
    put(WINDOW, { x: 0.75, rotation: 15 })
    expect(drawn().ring).toEqual([226, 164, 15, 40.5, 40.5])
    // A quarter turn puts what was to the right of the middle under it.
    put({ ...WINDOW, rotation: 90 }, { x: 0.75, rotation: 15 })
    expect(drawn().ring).toEqual([185.5, 204.5, 105, 40.5, 40.5])
  })
})

describe('a pull on it', () => {
  it('moves the shape as far as the pointer, in the clip’s window', () => {
    put(WINDOW)
    pull(...MOVE, [500, 300], [500 + 16.2, 300 - 32.4])
    close(now().mask!.shape.x, 0.6)
    close(now().mask!.shape.y, 0.3)
    // On a quarter turn, down the screen is along the clip.
    put({ ...WINDOW, rotation: 90 })
    pull(...MOVE, [500, 300], [500, 300 + 16.2])
    close(now().mask!.shape.x, 0.6)
    close(now().mask!.shape.y, 0.5)
  })

  it('makes it as much bigger as the pointer went, along its own side', () => {
    put(WINDOW)
    pull(...WIDER, [226, 164], [226 + 16.2, 164 + 9])
    close(now().mask!.shape.width, 0.35)
    close(now().mask!.shape.height, 0.25)
    put({ ...WINDOW, rotation: 90 })
    pull(...TALLER, [145, 164], [145 - 16.2, 164])
    close(now().mask!.shape.height, 0.35)
  })

  it('turns it by as much as the pointer, whatever the clip is turned by', () => {
    put({ ...WINDOW, rotation: 90 }, { rotation: 10 })
    const { ring } = drawn()
    const on = (degrees: number): [number, number] => [ring[0] + 60 * Math.cos((degrees * Math.PI) / 180), ring[1] + 60 * Math.sin((degrees * Math.PI) / 180)]
    pull(...TURN, on(0), on(20))
    expect(now().mask!.shape.rotation).toBe(30)
  })
})
