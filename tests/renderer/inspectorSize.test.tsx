import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Transform } from '@shared/timeline'
import { clipBox } from '@shared/render/plan'

/*
 * The Trimmer's Size slider and Reset to full frame, on a clip with its own
 * height (fine-tuning Round 9). A corner or an edge pulled in the preview
 * writes `scaleY`; after it the slider changed the width alone, and Reset
 * left the height behind. A sticker that lands with its box showing makes
 * that pull the first thing a person does.
 *
 * The real Inspector, called inside a render so its hooks run, over the real
 * store read by a plain selector (as trimLimits.test.tsx has it); its Slider
 * and its button are pressed through the props it gave them.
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
const { Inspector } = await import('../../src/renderer/src/components/Inspector')
const { Slider } = await import('../../src/renderer/src/components/Slider')

const photo: MediaAsset = {
  id: 'p', path: '/media/p.png', name: 'p', kind: 'image', durationFrames: 150, width: 256, height: 256, fps: null, hasVideo: true, hasAudio: false, size: 1
}
const PLAIN: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }

function start(transform: Transform): void {
  const clip: Clip = {
    id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, transform, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject('size'), assets: [photo], clips: [clip] }, selectedClipId: 'c', selectedClipIds: ['c'] })
}
const now = (): Transform => useEditor.getState().project.clips[0].transform

/** Every element of one render of the Inspector, its own only (no child component is opened). */
function elements(): { type: unknown; props: Record<string, unknown> }[] {
  let tree: ReactNode = null
  function Probe(): ReactNode {
    tree = Inspector()
    return null
  }
  renderToStaticMarkup(<Probe />)
  const found: { type: unknown; props: Record<string, unknown> }[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    found.push({ type: node.type, props })
    walk(props.children)
  }
  walk(tree)
  return found
}

function toSize(percent: number): void {
  const size = elements().filter((e) => e.type === Slider && e.props.label === 'Size')
  expect(size).toHaveLength(1)
  ;(size[0].props.onChange as (v: number) => void)(percent)
}

const resetButtons = (): ReturnType<typeof elements> => elements().filter((e) => e.type === 'button' && e.props.children === 'Reset to full frame')

function reset(): void {
  const button = resetButtons()
  expect(button).toHaveLength(1)
  ;(button[0].props.onClick as () => void)()
}

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
})

describe('the Trimmer’s Size on a clip with its own height', () => {
  it('scales the height by the same ratio, so the box keeps the shape it was pulled to', () => {
    start({ ...PLAIN, scale: 0.4, scaleY: 0.2 })
    toSize(80)
    expect(now().scale).toBeCloseTo(0.8)
    expect(now().scaleY).toBeCloseTo(0.4)
    // Down and up again from where it now stands: still the same shape.
    toSize(20)
    expect(now().scaleY).toBeCloseTo(0.1)
    toSize(40)
    expect(now().scale).toBeCloseTo(0.4)
    expect(now().scaleY).toBeCloseTo(0.2)
  })

  it('leaves a clip with no height of its own as it was: the width alone is written', () => {
    start(PLAIN)
    toSize(50)
    expect(now()).toEqual({ ...PLAIN, scale: 0.5 })
  })

  it('Reset to full frame gives the height back too', () => {
    start({ x: 0.2, y: 0.1, scale: 0.4, scaleY: 0.2, rotation: 15, opacity: 0.5 })
    reset()
    const canvas = { width: 1080, height: 1920 }
    expect(clipBox(useEditor.getState().project.clips[0], canvas)).toMatchObject({ x: 0, y: 0, ...canvas, rotation: 0, opacity: 1 })
    expect(now().scaleY).toBe(1)
    // And the slider after it still moves both sides.
    toSize(50)
    expect(clipBox(useEditor.getState().project.clips[0], canvas)).toMatchObject({ width: 540, height: 960 })
  })

  // Round 10, 10.14: the button's showing rule read every value but this one.
  it('Reset to full frame is there after the height alone was pulled, and gone once it is pressed', () => {
    start({ ...PLAIN, scaleY: 0.5 })
    reset()
    expect(now().scaleY).toBe(1)
    expect(clipBox(useEditor.getState().project.clips[0], { width: 1080, height: 1920 })).toMatchObject({ x: 0, y: 0, width: 1080, height: 1920 })
    expect(resetButtons()).toHaveLength(0)
  })

  it('no Reset on an untouched clip, with or without a height written', () => {
    start(PLAIN)
    expect(resetButtons()).toHaveLength(0)
    start({ ...PLAIN, scaleY: 1 })
    expect(resetButtons()).toHaveLength(0)
  })
})
