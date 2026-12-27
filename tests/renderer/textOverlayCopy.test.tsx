import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { DEFAULT_COLOR, DEFAULT_TEXT, DEFAULT_TRANSFORM, type Clip } from '@shared/timeline'
import { ASCENT, LINE_HEIGHT, layoutText } from '@shared/render/textLayout'
import { drawTextOnto } from '@shared/render/textPaint'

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

/** The pointer drag last started on the box or its handle, handed back so a case can move it by hand. */
const gesture = {
  onFrame: undefined as undefined | ((event: { clientX: number; clientY: number }) => void),
  onEnd: undefined as undefined | (() => void)
}
vi.mock('../../src/renderer/src/drag', () => ({
  startDrag: (_event: unknown, handle: { onFrame: typeof gesture.onFrame; onEnd: typeof gesture.onEnd }) => {
    gesture.onFrame = handle.onFrame
    gesture.onEnd = handle.onEnd
  }
}))

/** What the overlay measures the words with: a letter is `em` of its size wide, and at 0 nothing wraps. */
const ruler = { font: '10px sans-serif', letterSpacing: '0px', em: 0, measureText: (text: string) => ({ width: text.length * ruler.em * Number(/([\d.]+)px/.exec(ruler.font)![1]) }) }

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

/** The baselines the painter draws a card's rows on, its letters as wide as the ruler's. */
function painted(text: NonNullable<Clip['text']>): number[] {
  const rows = new Set<number>()
  const ctx = new Proxy({ ...ruler } as Record<string | symbol, unknown>, {
    get: (own, key) =>
      key === 'fillText' ? (_words: string, _x: number, y: number) => void rows.add(y)
      : key === 'measureText' ? (words: string) => ({ width: words.length * ruler.em * Number(/([\d.]+)px/.exec(String(own.font))![1]) })
      : key in own ? own[key]
      : () => undefined
  })
  drawTextOnto(ctx as unknown as CanvasRenderingContext2D, text, CANVAS.width, CANVAS.height)
  return [...rows]
}

/** Where the box stands on the picture, by its rows and what stands at its ends: its top, the middle of its first letters and its height. */
function standing(text: Partial<NonNullable<Clip['text']>>, editing = false): { top: number; letters: number; height: number } {
  const clip: Clip = { ...card, text: { ...card.text!, ...text } }
  const all = overlay(editing, clip.text!.content, clip)
  const top = Number(all[0].props.style!.top)
  const pixels = (value: unknown): number => Number(/^(-?[\d.]+)px/.exec(String(value ?? '0px'))![1])
  const box = all.find((h) => (editing ? h.type === 'textarea' : h.props.title === 'Click to edit, drag to move'))!
  const inner = editing ? box : all.find((h) => h.type === 'span' && h.props.style!.display === 'block')
  const ends = inner ? pixels(inner.props.style!.margin) + pixels(inner.props.style!.padding) : 0
  const row = pixels(box.props.style!.lineHeight)
  const words = String(inner && !editing ? inner.props.children : (box.props.children as unknown[] | undefined)?.[0])
  const rows = editing ? Number(box.props.rows) : words.split('\n').length
  return { top, letters: top + ends + row / 2, height: 2 * ends + rows * row }
}

/** The canvas's wrap width (two margins), in CSS pixels. */
function canvasWrap(clip: Clip = card): number {
  const layout = layoutText(clip.text!, CANVAS.width, CANVAS.height)
  return (CANVAS.width - 2 * layout.marginX) * (FRAME.width / CANVAS.width)
}

beforeEach(() => {
  ruler.em = 0
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ruler }) })
  useEditor.setState(useEditor.getInitialState())
  useEditor.setState({ project: { ...useEditor.getState().project, clips: [card] } })
})

afterAll(() => vi.unstubAllGlobals())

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

  /*
   * A CSS row centres its letters in the row, so a closer row pulls the first
   * one up out of its place on the picture. Seen laid over the canvas's own
   * words, at 75 % and at 170 %, for one row and three (2026-12-26).
   */
  it('stands on the words at every line spacing: its first letters where the card’s are, and as tall as they are', () => {
    for (const content of ['ONE', 'ONE\nTWO', 'ONE\nTWO\nTHREE']) {
      for (const position of ['top', 'center', 'lower'] as const) {
        for (const leading of [undefined, 0.75, 1.18, 1.7]) {
          const text = { ...card.text!, content, position, ...(leading ? { leading } : {}) }
          const layout = layoutText(text, CANVAS.width, CANVAS.height)
          const natural = Math.round(layout.fontPx * LINE_HEIGHT)
          for (const editing of [false, true]) {
            const said = `${content.split('\n').length} rows, ${position}, ${leading}, ${editing ? 'typing' : 'resting'}`
            const got = standing(text, editing)
            expect(got.letters, said).toBeCloseTo(FRAME.y + (layout.top + natural / 2) / 2, 6)
            expect(got.height, said).toBeCloseTo(layout.blockHeight / 2, 6)
          }
        }
      }
    }
  })

  /*
   * The box stood where the rows TYPED would be, and the words where the rows
   * DRAWN are: the app's own first card, YOUR TEXT at a tenth of the height,
   * wraps to two on a tall video, and its words began 114 pixels above the box,
   * 192 at a line spacing of 200 %.
   */
  it('stands on words that wrap by themselves: from the first row the painter draws to the foot of the last', () => {
    ruler.em = 0.6
    const wrapped = { ...card.text!, tracking: 0 }
    for (const [content, rows] of [['ONE', 1], ['YOUR TEXT', 2], ['Wrapped by itself on a narrow frame', 6], ['TYPED\nand wrapped by itself', 5]] as const) {
      for (const position of ['top', 'center', 'lower'] as const) {
        for (const leading of [undefined, 0.75, 2]) {
          const text = { ...wrapped, content, position, ...(leading ? { leading } : {}) }
          const baselines = painted(text)
          expect(baselines, content).toHaveLength(rows)
          const { fontPx } = layoutText(text, CANVAS.width, CANVAS.height)
          const first = baselines[0] - ASCENT * fontPx
          const last = baselines.at(-1)! + (LINE_HEIGHT - ASCENT) * fontPx
          for (const editing of [false, true]) {
            const said = `${content}, ${position}, ${leading}, ${editing ? 'typing' : 'resting'}`
            const got = standing(text, editing)
            // To the pixel the painter rounds a row to, of a preview half as large.
            expect(Math.abs(got.top - (FRAME.y + first / 2)), said).toBeLessThanOrEqual(1)
            expect(Math.abs(got.top + got.height - (FRAME.y + last / 2)), said).toBeLessThanOrEqual(1.5)
          }
        }
      }
    }
  })

  it('has the painter’s own rows, whatever room the page gives it, and while typing the rows of what is typed', () => {
    ruler.em = 0.6
    const clip: Clip = { ...card, text: { ...card.text!, tracking: 0, uppercase: false, content: 'We went  to\nthe sea' } }
    const box = overlay(false, clip.text!.content, clip).find((h) => h.props.title === 'Click to edit, drag to move')!
    expect((box.props.children as unknown[])[0]).toBe('We went\nto\nthe sea')
    expect(box.props.style!.whiteSpace).toBe('pre')
    // Two more rows typed: the box has them before the card does, and in the middle of the frame it grows both ways.
    const typing = (draft: string): { rows: unknown; top: number } => {
      const all = overlay(true, draft, clip)
      return { rows: all.find((h) => h.type === 'textarea')!.props.rows, top: Number(all[0].props.style!.top) }
    }
    const [before, after] = [typing(clip.text!.content), typing(`${clip.text!.content} and more pie`)]
    expect([before.rows, after.rows]).toEqual([3, 5])
    expect(before.top - after.top).toBeCloseTo((layoutText(clip.text!, CANVAS.width, CANVAS.height).lineHeight * 2) / 2 / 2, 0)
  })

  it('without a line spacing is built as it always was', () => {
    const box = overlay(false).find((h) => h.props.title === 'Click to edit, drag to move')!
    expect((box.props.children as unknown[])[0]).toBe('ONE TWO THREE')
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

/*
 * The box took the words only when another clip was selected. Words typed in
 * the dock since then were not in it: it opened with the old ones, and a click
 * away wrote those over the new.
 */
describe('the typing box opens with the words as they are now', () => {
  /** The store's own card, drawn with the slots kept between renders, as React keeps them. */
  const again = (): Host[] => {
    hooks.at = 0
    return hosts(TextOverlay({ clip: useEditor.getState().project.clips[0], frame: FRAME, canvas: CANVAS }))
  }
  const press = { clientX: 100, clientY: 200, preventDefault: () => undefined, stopPropagation: () => undefined }

  it('words typed in the dock are in it, and closing it untouched changes nothing', async () => {
    hooks.values = [false, card.text!.content, undefined]
    await useEditor.getState().setText(card.id, { content: 'TYPED IN THE DOCK' })
    const steps = useEditor.getState().past.length
    ;(again().find((h) => h.props.title === 'Click to edit, drag to move')!.props.onPointerDown as (e: unknown) => void)(press)
    gesture.onEnd!()
    const area = again().find((h) => h.type === 'textarea')!
    expect(area.props.value).toBe('TYPED IN THE DOCK')
    ;(area.props.onBlur as () => void)()
    await new Promise((r) => setTimeout(r, 0))
    expect(useEditor.getState().project.clips[0].text!.content).toBe('TYPED IN THE DOCK')
    expect(useEditor.getState().past.length).toBe(steps)
    expect(hooks.values[0]).toBe(false)
  })

  it('a drag of the words opens nothing', () => {
    hooks.values = [false, card.text!.content, undefined]
    ;(again().find((h) => h.props.title === 'Click to edit, drag to move')!.props.onPointerDown as (e: unknown) => void)(press)
    gesture.onFrame!({ clientX: 160, clientY: 200 })
    gesture.onEnd!()
    expect(hooks.values[0]).toBe(false)
  })
})

/*
 * Round 10, item 10.13: the Trimmer's Size, X, Y and Rotate move the drawn
 * words, and the box stayed where it was. The numbers are written by hand (the
 * canvas is 1080 by 1920, shown at half size from 10,20), never taken from the
 * functions the box uses.
 */
describe('the box follows the card’s Size, X, Y and Rotate (Round 10, item 10.13)', () => {
  /** Letters 192 px high, no spacing, one 227 px line in the middle: its top is at 846.56. A margin of 108 px. */
  const plain: Clip = {
    ...card,
    text: { ...DEFAULT_TEXT, content: 'WORDS', size: 0.1, tracking: 0, margin: 0.1, position: 'center', align: 'center', shadow: 0, version: 1 }
  }
  const placed = (transform: Partial<Clip['transform']>, align: 'left' | 'center' | 'right' = 'center'): Clip => ({
    ...plain,
    text: { ...plain.text!, align },
    transform: { ...DEFAULT_TRANSFORM, ...transform }
  })
  const styles = (clip: Clip): { outer: Record<string, unknown>; words: Record<string, unknown> } => {
    const all = overlay(false, undefined, clip)
    return { outer: all[0].props.style!, words: all.find((h) => h.props.title === 'Click to edit, drag to move')!.props.style! }
  }

  it.each([
    ['left', 280],
    ['center', 388],
    ['right', 496]
  ] as const)('Size 50, X 40, Y -20, %s aligned: the box, its letters and its wrap are at the words', (align, left) => {
    // The words' picture is 540 by 960 at 486,288 on the canvas.
    const { outer, words } = styles(placed({ scale: 0.5, x: 0.4, y: -0.2 }, align))
    expect(outer.left).toBeCloseTo(left, 6)
    expect(outer.top).toBeCloseTo(375.64, 6)
    expect(outer.maxWidth).toBeCloseTo(216, 6)
    expect(words.fontSize).toBe('48px')
    expect(words.lineHeight).toBe('56.75px')
  })

  it('pulled out of shape, the words keep theirs in the middle of the card’s box, as they are drawn', () => {
    const { outer, words } = styles(placed({ scale: 0.5, scaleY: 1 }))
    expect(outer.left).toBeCloseTo(280, 6)
    expect(outer.top).toBeCloseTo(471.64, 6)
    expect(words.fontSize).toBe('48px')
    // Wider than tall: the words' picture is 270 wide, in the middle of a 540 box at 270.
    expect(styles(placed({ scale: 0.5, scaleY: 0.25 }, 'left')).outer.left).toBeCloseTo(226, 6)
    // Filling its box instead of fitting in it: as large as the taller side asks.
    expect(styles(placed({ scale: 0.5, scaleY: 1, fit: 'cover' })).words.fontSize).toBe('96px')
  })

  it('turned: about the middle of the card’s box, before the pull back to the alignment', () => {
    const { outer } = styles(placed({ scale: 0.5, x: 0.4, y: -0.2, rotation: 90 }))
    expect(outer.transform).toBe('rotate(90deg) translateX(-50%)')
    const [x, y] = String(outer.transformOrigin).split(' ').map(parseFloat)
    // The middle of the box is 756,768 on the canvas: 388,404 in the preview.
    expect(Number(outer.left) + x).toBeCloseTo(388, 6)
    expect(Number(outer.top) + y).toBeCloseTo(404, 6)
    // Left aligned there is nothing to pull back.
    expect(styles(placed({ rotation: 90 }, 'left')).outer.transform).toBe('rotate(90deg)')
  })

  it('an untouched card is exactly as it was, to the last digit', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const clip: Clip = { ...card, text: { ...card.text!, align, offsetX: 0.123, offsetY: -0.077 } }
      const layout = layoutText(clip.text!, CANVAS.width, CANVAS.height)
      const { outer, words } = styles(clip)
      const nudge = align === 'center' ? layout.tracking / 2 : 0
      expect(outer.left).toBe(10 + (layout.x + nudge) * 0.5)
      expect(outer.top).toBe(20 + layout.top * 0.5)
      expect(outer.maxWidth).toBe((1080 - 2 * layout.marginX) * 0.5)
      expect(outer.transform).toBe({ left: undefined, center: 'translateX(-50%)', right: 'translateX(-100%)' }[align])
      expect('transformOrigin' in outer).toBe(false)
      expect(words.fontSize).toBe(`${layout.fontPx * 0.5}px`)
      expect(words.lineHeight).toBe(`${layout.lineHeight * 0.5}px`)
      expect(words.letterSpacing).toBe(`${layout.tracking * 0.5}px`)
    }
  })

  /** Presses the box or its handle, moves the pointer by dx,dy, and gives the words' spec back. */
  const dragged = (clip: Clip, title: string, dx: number, dy: number): NonNullable<Clip['text']> => {
    useEditor.setState({ project: { ...useEditor.getState().project, clips: [clip] } })
    const press = overlay(false, undefined, clip).find((h) => h.props.title === title)!.props.onPointerDown as (e: unknown) => void
    press({ clientX: 100, clientY: 200, preventDefault: () => undefined, stopPropagation: () => undefined })
    gesture.onFrame!({ clientX: 100 + dx, clientY: 200 + dy })
    return useEditor.getState().project.clips[0].text!
  }
  const MOVE = 'Click to edit, drag to move'
  const RESIZE = 'Drag to resize'

  it('a drag moves the words as far as the pointer went, on a small card and on a turned one', () => {
    const half = dragged(placed({ scale: 0.5 }), MOVE, 54, 48)
    expect(half.offsetX).toBeCloseTo(0.2, 9)
    expect(half.offsetY).toBeCloseTo(0.1, 9)
    // Turned a quarter to the right, the card's own "up" is to the right on screen.
    const turned = dragged(placed({ scale: 0.5, rotation: 90 }), MOVE, 48, 0)
    expect(turned.offsetX).toBeCloseTo(0, 9)
    expect(turned.offsetY).toBeCloseTo(-0.1, 9)
    // Untouched: a tenth of the frame is a tenth of the frame, exactly.
    const whole = dragged(plain, MOVE, 54, 96)
    expect(whole.offsetX).toBe(0.1)
    expect(whole.offsetY).toBe(0.1)
  })

  it('and the corner grows them by what it was pulled, along the card’s own height', () => {
    expect(dragged(placed({ scale: 0.5 }), RESIZE, 0, 48).size).toBeCloseTo(0.2, 9)
    expect(dragged(placed({ scale: 0.5, rotation: 90 }), RESIZE, -48, 0).size).toBeCloseTo(0.2, 9)
    expect(dragged(plain, RESIZE, 0, 96).size).toBe(0.2)
  })
})
