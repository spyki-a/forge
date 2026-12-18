import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { DEFAULT_COLOR, DEFAULT_TEXT, DEFAULT_TRANSFORM, type Clip } from '@shared/timeline'
import { layoutText } from '@shared/render/textLayout'

/*
 * Round 5 item 7: a selected text card used to show a flat copy of its words,
 * in the base colour with a shadow, over the gradient, glow or animation the
 * canvas paints underneath, and that copy wrapped at the frame less ONE margin
 * (the canvas wraps at TWO, textPaint.ts `safeWidth`) while the typing box
 * wrapped at half the frame.
 *
 * TextOverlay is called as a function (the walk of graphicsSection.test.tsx),
 * its three useState slots read from `hooks.values`, so both the resting box
 * and the typing box can be looked at, and the typing box's Enter reaches the
 * real store (mocked to a plain selector over its state).
 */

const hooks = { values: [] as unknown[], at: 0 }

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  return {
    ...real,
    useState: (initial: unknown) => {
      const slot = hooks.at++
      const value = hooks.values[slot] !== undefined ? hooks.values[slot] : typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [value, (next: unknown) => (hooks.values[slot] = next)]
    },
    useEffect: () => undefined,
    useRef: (value: unknown) => ({ current: value })
  }
})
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

const { useEditor } = await import('../../src/renderer/src/store')
const { TextOverlay } = await import('../../src/renderer/src/components/TextOverlay')

interface Host {
  type: string
  props: Record<string, unknown> & { style?: Record<string, unknown> }
}

function hosts(node: ReactNode, out: Host[] = []): Host[] {
  if (Array.isArray(node)) {
    for (const child of node) hosts(child as ReactNode, out)
    return out
  }
  if (!isValidElement(node)) return out
  const props = node.props as Host['props'] & { children?: ReactNode }
  if (typeof node.type === 'string') out.push({ type: node.type, props })
  return hosts(props.children, out)
}

const CANVAS = { width: 1080, height: 1920 }
const FRAME = { x: 10, y: 20, width: 540, height: 960 }

const card: Clip = {
  id: 'text-card',
  assetId: 'text-asset',
  trackId: 'v1',
  start: 0,
  duration: 90,
  inPoint: 0,
  volume: 1,
  transform: { ...DEFAULT_TRANSFORM },
  color: { ...DEFAULT_COLOR },
  text: { ...DEFAULT_TEXT, content: 'ONE TWO THREE', shadow: 0.55, version: 1 }
}

/** The overlay with its slots [editing, draft, live]. */
function overlay(editing: boolean, draft?: string, clip: Clip = card): Host[] {
  hooks.values = [editing, draft, undefined]
  hooks.at = 0
  return hosts(TextOverlay({ clip, frame: FRAME, canvas: CANVAS }))
}

/** The canvas's wrap width (two margins), in CSS pixels. */
function canvasWrap(clip: Clip = card): number {
  const layout = layoutText(clip.text!, CANVAS.width, CANVAS.height)
  return (CANVAS.width - 2 * layout.marginX) * (FRAME.width / CANVAS.width)
}

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState())
  useEditor.setState({ project: { ...useEditor.getState().project, clips: [card] } })
})

describe('a selected text card', () => {
  it('keeps the box, its outline and its handle, but its own copy of the words is not seen', () => {
    const all = overlay(false)
    const box = all.find((h) => h.props.title === 'Click to edit, drag to move')!
    expect(box).toBeTruthy()
    expect(box.props.style!.color).toBe('transparent')
    expect(box.props.style!.textShadow).toBe('none')
    expect(String(box.props.style!.outline)).toContain('dashed')
    expect(box.props.style!.cursor).toBe('move')
    expect(typeof box.props.onPointerDown).toBe('function')
    // The words are still in it, so the box is their size.
    expect(JSON.stringify(box.props.children)).toContain('ONE TWO THREE')
    const handle = all.find((h) => h.props.title === 'Drag to resize')!
    expect(handle).toBeTruthy()
    expect(handle.props.style!.background).toBe('rgb(37,99,235)')
    expect(typeof handle.props.onPointerDown).toBe('function')
  })

  it('wraps where the canvas wraps the words: the frame less a margin on EACH side', () => {
    const outer = overlay(false)[0]
    expect(outer.props.style!.maxWidth).toBeCloseTo(canvasWrap(), 6)
    expect(outer.props.style!.maxWidth).toBeLessThan(FRAME.width - layoutText(card.text!, 1080, 1920).marginX * 0.5)
    // A card with its own margin too.
    const wide: Clip = { ...card, text: { ...card.text!, margin: 0.2 } }
    expect(overlay(false, undefined, wide)[0].props.style!.maxWidth).toBeCloseTo(canvasWrap(wide), 6)
  })

  it('moves the box with the card’s own offset, as the canvas moves the words', () => {
    const left = (clip: Clip): number => Number(overlay(false, undefined, clip)[0].props.style!.left)
    const moved: Clip = { ...card, text: { ...card.text!, offsetX: 0.2 } }
    expect(left(moved) - left(card)).toBeCloseTo(0.2 * CANVAS.width * (FRAME.width / CANVAS.width), 4)
  })

  it('while typing, shows the typed words opaque and visible, at the canvas’s wrap width', () => {
    const area = overlay(true, 'NEW WORDS').find((h) => h.type === 'textarea')!
    expect(area).toBeTruthy()
    expect(area.props.value).toBe('NEW WORDS')
    expect(area.props.style!.color).toBe(card.text!.color)
    expect(area.props.style!.background).toBe('rgba(10,10,12,0.82)')
    expect(area.props.style!.width).toBe(`${Math.max(120, canvasWrap())}px`)
    expect(overlay(true, 'NEW WORDS').some((h) => h.props.title === 'Click to edit, drag to move')).toBe(false)
  })

  it('commits the typed words in one undo step', async () => {
    const before = useEditor.getState().past.length
    const area = overlay(true, 'NEW WORDS').find((h) => h.type === 'textarea')!
    let prevented = false
    ;(area.props.onKeyDown as (e: unknown) => void)({
      key: 'Enter',
      shiftKey: false,
      preventDefault: () => (prevented = true),
      stopPropagation: () => undefined
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(prevented).toBe(true)
    expect(useEditor.getState().project.clips[0].text!.content).toBe('NEW WORDS')
    expect(useEditor.getState().past.length).toBe(before + 1)
    // Editing closed.
    expect(hooks.values[0]).toBe(false)
  })
})
