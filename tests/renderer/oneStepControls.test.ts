import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { DEFAULT_TEXT, emptyProject, type Clip } from '@shared/timeline'
import { useEditor } from '../../src/renderer/src/store'
import { Slider } from '../../src/renderer/src/components/Slider'

/*
 * A control's gesture is ONE undo step (docs/POLISH.md Round 3, item 1, the
 * controls' half; src/renderer/src/oneStep.ts), through the shared Slider
 * (45 sliders), called as a function as React would, its range input's own
 * handlers pressed with plain events, writing to the REAL store.
 *
 * Before, every input event of a slider was an undo step: one drag across
 * Opacity pushed a step per pixel and, at the 100-step limit, wiped the
 * whole history.
 */

const clip = (id: string): Clip => ({
  id, assetId: `asset-${id}`, trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

interface RangeProps {
  onPointerDown: (e: { currentTarget: object }) => void
  onKeyDown: (e: { currentTarget: object; repeat: boolean }) => void
  onChange: (e: { currentTarget: object; target: { value: string } }) => void
}

/** The Slider's range input, as one render of it gives it. */
function range(onChange: (v: number) => void): RangeProps {
  const found: RangeProps[] = []
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode))
    if (!isValidElement(node)) return
    const props = node.props as Record<string, unknown> & { children?: ReactNode }
    if (node.type === 'input' && props.type === 'range') found.push(props as unknown as RangeProps)
    walk(props.children)
  }
  walk(Slider({ label: 'Opacity', value: 100, min: 0, max: 100, suffix: '%', onChange }))
  expect(found).toHaveLength(1)
  return found[0]
}

const state = useEditor.getState
const opacity = (id: string): number => state().project.clips.find((c) => c.id === id)!.transform.opacity
/** Writes the selected clip's opacity, as the Inspector's Opacity slider does. */
const toOpacity = (v: number): void => state().setTransform(state().selectedClipId!, { opacity: v / 100 })

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState({
    project: { ...emptyProject(), clips: [clip('a'), clip('b')] },
    selectedClipId: 'a',
    selectedClipIds: ['a'],
    past: [],
    future: [],
    dirty: false
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('the shared Slider: one gesture, one undo step', () => {
  it('a pointerdown then forty changes is one step, and one undo puts the value back', () => {
    const element = {}
    const input = range(toOpacity)
    input.onPointerDown({ currentTarget: element })
    for (let v = 99; v >= 60; v--) input.onChange({ currentTarget: element, target: { value: String(v) } })
    expect(opacity('a')).toBeCloseTo(0.6)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(opacity('a')).toBe(1)
  })

  it('a second pointerdown on the same slider starts a second step', () => {
    const element = {}
    const input = range(toOpacity)
    input.onPointerDown({ currentTarget: element })
    for (const v of [90, 80, 70]) input.onChange({ currentTarget: element, target: { value: String(v) } })
    input.onPointerDown({ currentTarget: element })
    for (const v of [60, 50]) input.onChange({ currentTarget: element, target: { value: String(v) } })
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(opacity('a')).toBeCloseTo(0.7)
  })

  it('a keydown that is not a repeat starts a step, and its repeats join it', () => {
    const element = {}
    const input = range(toOpacity)
    // One press of the arrow: one step.
    input.onKeyDown({ currentTarget: element, repeat: false })
    input.onChange({ currentTarget: element, target: { value: '99' } })
    // A second press, then held: ten repeats, one more step.
    input.onKeyDown({ currentTarget: element, repeat: false })
    input.onChange({ currentTarget: element, target: { value: '98' } })
    for (let v = 97; v >= 88; v--) {
      input.onKeyDown({ currentTarget: element, repeat: true })
      input.onChange({ currentTarget: element, target: { value: String(v) } })
    }
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(opacity('a')).toBeCloseTo(0.99)
  })

  it('the same slider writing to another clip (the selection changed mid-gesture) starts a new step', () => {
    const element = {}
    const input = range(toOpacity)
    input.onPointerDown({ currentTarget: element })
    input.onChange({ currentTarget: element, target: { value: '50' } })
    input.onChange({ currentTarget: element, target: { value: '40' } })
    // Selecting is not history: only the target can tell the run it changed.
    state().select('b')
    input.onChange({ currentTarget: element, target: { value: '30' } })
    input.onChange({ currentTarget: element, target: { value: '20' } })
    expect(opacity('a')).toBeCloseTo(0.4)
    expect(opacity('b')).toBeCloseTo(0.2)
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(opacity('b')).toBe(1)
    expect(opacity('a')).toBeCloseTo(0.4)
  })

  it('two sliders are two steps, even with no pointerdown between them', () => {
    const one = {}
    const two = {}
    const input = range(toOpacity)
    input.onChange({ currentTarget: one, target: { value: '50' } })
    input.onChange({ currentTarget: two, target: { value: '40' } })
    expect(state().past).toHaveLength(2)
  })

  it('a slow drag over a caption’s Size is one step: the slider’s run owns it, not setText’s 160ms burst', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const p = state().project
      useEditor.setState({ project: { ...p, clips: [...p.clips, { ...clip('t'), text: { ...DEFAULT_TEXT, version: 1 } }] } })
      const element = {}
      const input = range((v) => state().setText('t', { size: v / 100 }))
      input.onPointerDown({ currentTarget: element })
      for (const v of [10, 11, 12, 13]) {
        input.onChange({ currentTarget: element, target: { value: String(v) } })
        // Longer than a typing burst lives between two moves of the thumb.
        vi.advanceTimersByTime(500)
      }
      expect(state().project.clips.find((c) => c.id === 't')!.text!.size).toBeCloseTo(0.13)
      expect(state().past).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('an edit made elsewhere in the middle ends the run (the store’s rule): it keeps its own step', () => {
    const element = {}
    const input = range(toOpacity)
    input.onPointerDown({ currentTarget: element })
    input.onChange({ currentTarget: element, target: { value: '50' } })
    state().setClipVolume('b', 0.5)
    input.onChange({ currentTarget: element, target: { value: '40' } })
    expect(state().past).toHaveLength(3)
  })
})
