import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import type { Clip, TextSpec } from '@shared/timeline'
import { centreFix, layoutText } from '@shared/render/textLayout'
import { clipBox } from '@shared/render/plan'
import { inOneStep, useEditor } from '../store'
import { textRows } from '../textCanvas'
import { releaseFocusedField } from '../shortcutKeys'
import { startDrag as beginGesture } from '../drag'

/**
 * Editing text on the picture, where it lives.
 *
 * Selecting a text clip and hunting for a field in a side panel is how you get
 * a black card you cannot work out how to change. Click the words and type, drag
 * them where you want them, pull the corner to size them.
 *
 * It draws over the preview canvas rather than inside it, so the canvas stays a
 * pure render of the timeline and the caret is a real caret.
 */

/** Below this, a press is a click; above it, the user meant to drag. */
const DRAG_SLOP = 3

export function TextOverlay({
  clip,
  frame,
  canvas
}: {
  clip: Clip
  /** The finished frame's rectangle inside the preview box, in CSS pixels. */
  frame: { x: number; y: number; width: number; height: number }
  /** The project canvas, in project pixels. */
  canvas: { width: number; height: number }
}): ReactNode {
  const setText = useEditor((s) => s.setText)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(clip.text?.content ?? '')
  /*
   * What the user is currently dragging, held locally so the box tracks the
   * mouse at screen rate. The words seen are the preview's own drawing of the
   * spec (the box's copy is invisible at rest, Round 5 item 7).
   */
  const [live, setLive] = useState<Partial<TextSpec> | null>(null)
  const areaRef = useRef<HTMLTextAreaElement | null>(null)

  const stored = clip.text

  // Only when the selection moves to a different clip. Resyncing on every
  // content change would throw the user out of the box mid-edit, because the
  // commit that saves their typing is itself a content change.
  useEffect(() => {
    setDraft(stored?.content ?? '')
    setEditing(false)
    setLive(null)
  }, [clip.id])

  useEffect(() => {
    if (!editing) return
    const area = areaRef.current
    if (!area) return
    area.focus()
    area.select()
  }, [editing])

  if (!stored) return null
  const spec: TextSpec = live ? { ...stored, ...live } : stored

  /*
   * Placement comes from the shared layout, the same one the baked PNG uses.
   *
   * This used to work the position out for itself in CSS. Two copies of a
   * placement rule is two chances for the box you drag to sit somewhere the
   * export does not — and they did drift.
   *
   * By the rows the words are DRAWN in, not the ones typed: a card that wraps
   * by itself stands higher, and the box was left below its words, a line
   * spacing of 200 % taking it off the picture. While typing, by what is typed.
   */
  const scale = frame.width / canvas.width
  const rows = textRows(editing ? { ...spec, content: draft } : spec, canvas.width, canvas.height)
  const layout = layoutText({ ...spec, content: rows.join('\n') }, canvas.width, canvas.height)
  /*
   * The card's Size, X, Y and Rotate, by the sums that place its words: the
   * words are a picture the size of the canvas, fitted into the clip's box
   * and turned about its middle. `shrink` is that fit, and `origin` where the
   * picture's corner lands on the canvas; 1 and 0 on a card left alone.
   */
  const box = clipBox(clip, canvas)
  const fitX = box.width / canvas.width
  const fitY = box.height / canvas.height
  const shrink = box.fit === 'cover' ? Math.max(fitX, fitY) : Math.min(fitX, fitY)
  const originX = box.x + (box.width - canvas.width * shrink) / 2
  const originY = box.y + (box.height - canvas.height * shrink) / 2
  /** Canvas pixels of the words' own picture to CSS pixels: what sizes the box's insides. */
  const unit = scale * shrink
  const left = frame.x + (originX + (layout.x + centreFix(layout)) * shrink) * scale
  const top = frame.y + (originY + layout.top * shrink) * scale
  const anchored =
    layout.anchor === 'middle' ? 'translateX(-50%)' : layout.anchor === 'end' ? 'translateX(-100%)' : undefined
  /** A pointer's move along the card's own sides: turned back by its rotation. */
  const alongCard = (dx: number, dy: number): { x: number; y: number } => {
    if (!box.rotation) return { x: dx, y: dy }
    const angle = (box.rotation * Math.PI) / 180
    return { x: dx * Math.cos(angle) + dy * Math.sin(angle), y: dy * Math.cos(angle) - dx * Math.sin(angle) }
  }
  const fontPx = layout.fontPx * unit
  /*
   * A CSS row has its spacing half above its letters and half below, and the
   * card has none above its first row or below its last: what a row of the
   * card's own height is more, or less, is made up at both ends, or the box
   * leaves the words as they come closer. Nothing without a spacing.
   */
  const ends = ((layout.blockHeight - layout.lines.length * layout.lineHeight) / 2) * unit
  /*
   * The width the canvas wraps the words at (textPaint.ts `safeWidth`: a margin
   * each side), in CSS pixels. The box used one margin and the typing box half
   * the frame, so either could break the lines where the card does not.
   */
  const wrapWidth = Math.max(1, canvas.width - 2 * layout.marginX) * unit

  const commit = (): void => {
    setEditing(false)
    if (draft !== spec.content) void setText(clip.id, { content: draft })
  }

  /**
   * Press-and-move drags; press-and-release edits.
   *
   * One gesture doing both is why this needs pointer capture rather than a
   * double-click: a hidden affordance is the same as no affordance.
   */
  const startDrag = (e: ReactPointerEvent): void => {
    if (editing) return
    e.preventDefault()
    e.stopPropagation()
    releaseFocusedField()
    const startX = e.clientX
    const startY = e.clientY
    const baseX = spec.offsetX ?? 0
    const baseY = spec.offsetY ?? 0
    let moved = false
    // The whole move is one undo step (the store's run), however slow: setText's own burst ends at every pause.
    const drag = {}

    beginGesture(e, {
      onFrame: (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        if (!moved && Math.hypot(dx, dy) < DRAG_SLOP) return
        moved = true
        // Clamped to roughly half the canvas either way, so text cannot be
        // dragged somewhere it can never be found again.
        const by = alongCard(dx, dy)
        const next = {
          offsetX: clamp(baseX + by.x / (frame.width * shrink), -0.5, 0.5),
          offsetY: clamp(baseY + by.y / (frame.height * shrink), -0.5, 0.5)
        }
        setLive(next)
        inOneStep(drag, () => void setText(clip.id, next))
      },
      onEnd: () => {
        setLive(null)
        // A press that never moved was a click, and a click opens the editor,
        // with the words as they are now: they may have been typed in the dock
        // since the selection set the draft, and the box writes its draft back.
        if (!moved) {
          setDraft(useEditor.getState().project.clips.find((c) => c.id === clip.id)?.text?.content ?? '')
          setEditing(true)
        }
      }
    })
  }

  /** Corner handle: a drag down the card is size, because type scales on one axis. */
  const startResize = (e: ReactPointerEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const baseSize = spec.size
    // One undo step for the whole resize, as for the move.
    const drag = {}

    beginGesture(e, {
      onFrame: (ev: PointerEvent) => {
        const by = alongCard(ev.clientX - startX, ev.clientY - startY)
        const next = { size: clamp(baseSize + by.y / (frame.height * shrink), 0.02, 0.4) }
        setLive(next)
        inOneStep(drag, () => void setText(clip.id, next))
      },
      onEnd: () => setLive(null)
    })
  }

  const shared = {
    fontFamily: spec.font,
    fontSize: `${fontPx}px`,
    fontWeight: spec.weight,
    letterSpacing: `${layout.tracking * unit}px`,
    lineHeight: `${layout.lineHeight * unit}px`,
    color: spec.color,
    textAlign: spec.align,
    textTransform: (spec.uppercase ? 'uppercase' : 'none') as 'uppercase' | 'none',
    textShadow:
      spec.shadow > 0 ? `0 ${fontPx * 0.05}px ${fontPx * 0.14}px rgba(0,0,0,${spec.shadow})` : 'none'
  }

  return (
    <div
      className="absolute"
      style={{
        // Anchored exactly where the layout puts the type, then pulled back by
        // however much of the block sits left of that anchor.
        left,
        top,
        // Pulled back first, then turned about the middle of the clip's box, as the words are.
        ...(box.rotation
          ? {
              transform: `rotate(${box.rotation}deg)${anchored ? ` ${anchored}` : ''}`,
              transformOrigin: `${frame.x + (box.x + box.width / 2) * scale - left}px ${frame.y + (box.y + box.height / 2) * scale - top}px`
            }
          : { transform: anchored }),
        maxWidth: wrapWidth,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent:
          spec.align === 'left' ? 'flex-start' : spec.align === 'right' ? 'flex-end' : 'center',
        pointerEvents: 'none'
      }}
    >
      {editing ? (
        <textarea
          ref={areaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Enter commits, shift+enter is a new line — a title is usually one
            // line and having to reach for the mouse to finish is worse.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              commit()
            }
            if (e.key === 'Escape') {
              setDraft(spec.content)
              setEditing(false)
            }
            e.stopPropagation()
          }}
          rows={rows.length}
          style={{
            ...shared,
            pointerEvents: 'auto',
            width: `${Math.max(120, wrapWidth)}px`,
            // Opaque enough to hide the rendered words underneath, which are
            // still the old ones until the redraw lands.
            background: 'rgba(10,10,12,0.82)',
            border: '1px solid rgba(37,99,235,0.9)',
            borderRadius: 2,
            outline: 'none',
            resize: 'none',
            padding: `${Math.max(0, ends)}px 0`,
            margin: `${Math.min(0, ends)}px 0`,
            overflow: 'hidden'
          }}
        />
      ) : (
        <div
          onPointerDown={startDrag}
          title="Click to edit, drag to move"
          style={{
            ...shared,
            position: 'relative',
            pointerEvents: 'auto',
            cursor: 'move',
            /*
             * A dashed box on the words themselves, so it is obvious they are
             * editable without hiding what they look like. Its own copy of the
             * words only sizes the box and is not seen (Round 5 item 7): drawn,
             * it was a flat copy in the base colour over the gradient, glow or
             * animation the canvas paints underneath.
             */
            color: 'transparent',
            textShadow: 'none',
            outline: '1px dashed rgba(37,99,235,0.75)',
            outlineOffset: `${Math.max(2, fontPx * 0.08)}px`,
            // The rows are the painter's: the browser breaks none of its own.
            whiteSpace: 'pre',
            maxWidth: '100%'
          }}
        >
          {ends ? <span style={{ display: 'block', margin: `${ends}px 0` }}>{rows.join('\n')}</span> : rows.join('\n')}
          <span
            onPointerDown={startResize}
            title="Drag to resize"
            style={{
              position: 'absolute',
              right: -6,
              bottom: -6,
              width: 12,
              height: 12,
              borderRadius: 2,
              background: 'rgb(37,99,235)',
              cursor: 'ns-resize',
              pointerEvents: 'auto'
            }}
          />
        </div>
      )}
    </div>
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
