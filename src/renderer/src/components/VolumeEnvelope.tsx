import { faderPosition, gainAtPosition } from '@shared/render/audibility'
import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { Clip } from '@shared/timeline'
import { normaliseKeys, valueAt, type Keyframe } from '@shared/render/keyframes'
import { loudestIn, partReading, stretchNow, volumeEdge } from '@shared/render/volumeStretch'
import { inOneStep, useEditor } from '../store'
import { isMenuPress } from '../menuPress'
import { releaseFocusedField } from '../shortcutKeys'

/**
 * The volume line, drawn on the clip itself.
 *
 * The same shape a DAW gives you: grab the line, drag a point, and the sound
 * follows. It is deliberately ON the clip rather than in a panel, because the
 * gesture is "quiet it HERE" — and a panel two columns away cannot say where
 * here is. A DJ dropping a clip into a set reaches for the line, not a menu.
 *
 * The points are ordinary `volume` keyframes, the same ones the inspector's
 * curve editor writes and the same ones the render compiles into a
 * `volume=…:eval=frame` expression. Nothing here is a second source of truth.
 *
 * Between the in and out marks the line is pulled as a whole: up or down, and
 * only that part changes (shared/render/volumeStretch.ts).
 */

/** A point's grab radius, and how far the line sits inside the clip. */
const DOT = 7
const PADDING = 4

/** How far either side of the line counts as grabbing it, in pixels. */
const REACH = 5

/** A press that moved no further than this, in pixels, is a click: the marquee's own limit. */
const CLICK = 3

export function VolumeEnvelope({
  clip,
  zoom,
  height
}: {
  clip: Clip
  /** Pixels per frame, so the line follows the timeline's scale. */
  zoom: number
  height: number
}): ReactNode {
  const setKeyframes = useEditor((s) => s.setKeyframes)
  const select = useEditor((s) => s.select)
  const rangeIn = useEditor((s) => s.rangeIn)
  const rangeOut = useEditor((s) => s.rangeOut)
  const volumePart = useEditor((s) => s.volumePart)
  const pullPart = useEditor((s) => s.pullPart)
  const edge = useEditor((s) => volumeEdge(s.project.settings.fps))
  /** Where the pointer is while the part is pulled, for the level beside it. */
  const [pulling, setPulling] = useState<{ x: number; y: number } | null>(null)
  const dragging = useRef<number | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)

  const keys = normaliseKeys(clip.keyframes?.volume ?? [], clip.duration)
  const flat = clip.volume ?? 1

  const usable = Math.max(1, height - PADDING * 2)
  /*
   * A level's height, on the SAME dB curve as the Inspector's fader.
   *
   * It was linear in gain from 0 to 1. With a ceiling of +6 dB a linear line
   * would put unity half-way up and make every existing envelope look turned
   * down by half — so it is drawn the way it is heard, in decibels.
   */
  const yOf = (value: number): number => PADDING + (1 - faderPosition(value)) * usable
  /** Where in the clip, and how loud, a pointer is. */
  const at = useCallback(
    (event: { clientX: number; clientY: number }): { frame: number; value: number } | null => {
      const box = boxRef.current?.getBoundingClientRect()
      if (!box) return null
      return {
        frame: Math.max(0, Math.min(clip.duration, Math.round((event.clientX - box.left) / zoom))),
        value: gainAtPosition(1 - (event.clientY - box.top - PADDING) / usable)
      }
    },
    [clip.duration, zoom, usable]
  )

  const commit = (next: Keyframe[]): void => setKeyframes(clip.id, 'volume', next)

  /** What a pull on the line changes: the part, or what the marks cover of this clip. */
  const stretch = stretchNow(clip, volumePart, rangeIn, rangeOut)

  /**
   * Dragging a point moves it in BOTH axes.
   *
   * Time as well as level, because "make it quiet a moment earlier" is the
   * commonest correction and re-drawing the point is a poor way to ask for it.
   */
  const grab = (index: number) => (event: ReactPointerEvent): void => {
    if (isMenuPress(event)) return
    // The clip underneath is draggable; without this, touching the line slides
    // the whole clip down the timeline instead.
    event.stopPropagation()
    event.preventDefault()
    releaseFocusedField()
    dragging.current = index
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    // The whole drag is one undo step (the store's run): its own key, made at the press.
    const drag = {}

    const move = (ev: PointerEvent): void => {
      const point = at(ev)
      if (point === null || dragging.current === null) return
      const next = keys.map((k, i) =>
        i === dragging.current ? { ...k, frame: point.frame, value: point.value } : k
      )
      inOneStep(drag, () => commit(next))
    }
    const up = (): void => {
      dragging.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    // A drag the system takes away (a gesture, the window losing the pointer) ends here too.
    window.addEventListener('pointercancel', up)
  }

  /**
   * A click ON THE LINE adds a point there.
   *
   * On the line, not anywhere on the clip. The first version of this took the
   * whole clip body — and since it stops propagation, that quietly made every
   * clip with sound in it immovable: no dragging along the timeline, no
   * dragging to another track, no trimming, not even selecting. One control
   * ate every other gesture the clip had.
   *
   * The first point on an un-drawn clip starts from the clip's flat level
   * rather than from wherever the pointer landed vertically — otherwise the
   * first touch silently changes the volume of the whole clip, which is not
   * what "add a point" should mean.
   */
  const addPoint = (event: ReactPointerEvent): void => {
    if (isMenuPress(event)) return
    event.stopPropagation()
    const point = at(event)
    if (!point) return
    // Touching a clip selects it everywhere else in the editor; the line is
    // not an exception just because it also does something.
    select(clip.id)
    putPoint(point)
  }

  const putPoint = (point: { frame: number; value: number }): void =>
    commit([...keys, { frame: point.frame, value: keys.length === 0 ? flat : point.value, ease: 'linear' }])

  /**
   * A press on the line between the marks: pulled, the part goes with the
   * hand; let go where it was pressed, it is the click that adds a point. So
   * the point waits for the release, where outside the marks it does not:
   * added at the press, every pull would leave one behind.
   *
   * Up and down only. Each move is worked out from the clip as it was at the
   * press, which is the one this closure holds.
   */
  const pressPart = (event: ReactPointerEvent): void => {
    if (isMenuPress(event) || !stretch) return
    event.stopPropagation()
    event.preventDefault()
    releaseFocusedField()
    select(clip.id)
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    const point = at(event)
    const pressed = event.clientY
    // The whole pull is one undo step, as a point's drag is.
    const drag = {}
    let pulled = false

    const move = (ev: PointerEvent): void => {
      const up = pressed - ev.clientY
      if (!pulled && Math.abs(up) <= CLICK) return
      pulled = true
      inOneStep(drag, () => pullPart(clip, stretch, up / usable))
      setPulling({ x: ev.clientX, y: ev.clientY })
    }
    const end = (): void => {
      setPulling(null)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', end)
    }
    const release = (): void => {
      end()
      if (!pulled && point) putPoint(point)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', end)
  }

  const removePoint = (index: number) => (event: { stopPropagation: () => void; preventDefault: () => void }): void => {
    event.stopPropagation()
    event.preventDefault()
    releaseFocusedField()
    commit(keys.filter((_, i) => i !== index))
  }

  const width = Math.max(1, clip.duration * zoom)
  /*
   * With no points the line is flat at the clip's own level, so the control is
   * visible before it has been used. A lane that shows nothing until you find
   * the right invisible place to click is a lane nobody finds.
   */
  const path =
    keys.length === 0
      ? `M 0 ${yOf(flat)} L ${width} ${yOf(flat)}`
      : [
          `M 0 ${yOf(valueAt(keys, 0, clip.duration, flat))}`,
          // Only the keys INSIDE the clip: one past a trimmed edge still shapes
          // the curve — which is what the two edge samples above and below
          // capture — but drawing to it would run the line backwards off the
          // clip's left edge or forwards past its right.
          ...keys
            .filter((k) => k.frame > 0 && k.frame < clip.duration)
            .map((k) => `L ${k.frame * zoom} ${yOf(k.value)}`),
          `L ${width} ${yOf(valueAt(keys, clip.duration, clip.duration, flat))}`
        ].join(' ')

  /** The stretch's own piece of that line, and its ends on the clip. */
  const from = stretch?.from ?? 0
  const to = stretch?.to ?? clip.duration
  const partPath = stretch && [
    `M ${from * zoom} ${yOf(valueAt(keys, from, clip.duration, flat))}`,
    ...keys.filter((k) => k.frame > from && k.frame < to).map((k) => `L ${k.frame * zoom} ${yOf(k.value)}`),
    `L ${to * zoom} ${yOf(valueAt(keys, to, clip.duration, flat))}`
  ].join(' ')
  /*
   * Zoomed far out a part is narrower than the points a pull leaves on it, and
   * they would take every press on it from then on: a point would move, and the
   * part could not be pulled again. So there they let the press through.
   */
  const under = (frame: number): boolean =>
    stretch !== null && (to - from) * zoom < DOT * 3 && frame >= from - edge && frame <= to + edge

  /*
   * The container passes pointers straight through, and only the line and its
   * points take them back. That is what keeps the clip underneath draggable.
   */
  return (
    <>
      <div ref={boxRef} className="pointer-events-none absolute inset-0 z-10">
        <svg
          width={width}
          height={height}
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          {partPath && (
            <rect
              data-volume-part=""
              x={from * zoom}
              y={0}
              width={(to - from) * zoom}
              height={height}
              fill="rgba(27,76,213,0.14)"
              className="pointer-events-none"
            />
          )}
          {/*
            An invisible fat copy of the line, purely to be hit. `stroke` hit
            testing follows the stroke geometry rather than what it is painted
            with, so a transparent one ten pixels wide is a grabbable line
            without being a visible one.
          */}
          <path
            d={path}
            fill="none"
            stroke="rgba(0,0,0,0)"
            strokeWidth={REACH * 2}
            style={{ pointerEvents: 'stroke', cursor: 'crosshair' }}
            onPointerDown={addPoint}
          >
            <title>Click the line to add a point · drag a point to shape it · double-click to remove</title>
          </path>
          <path
            d={path}
            fill="none"
            stroke="#1B4CD5"
            strokeWidth={1.5}
            className="pointer-events-none"
          />
          {/* The same pair for the part, over the line's own: thicker, and pulled instead of clicked. */}
          {partPath && (
            <>
              <path
                d={partPath}
                fill="none"
                stroke="rgba(0,0,0,0)"
                strokeWidth={REACH * 2}
                style={{ pointerEvents: 'stroke', cursor: 'ns-resize' }}
                onPointerDown={pressPart}
              >
                <title>Pull up or down to change only this part. Click to add a point</title>
              </path>
              <path
                d={partPath}
                fill="none"
                stroke="#1B4CD5"
                strokeWidth={3.5}
                className="pointer-events-none"
              />
            </>
          )}
        </svg>
        {/* Handles for the keys that are on the clip; `index` stays the real one,
            because every drag and delete handler indexes the full list. */}
        {keys.map((key, index) => ({ key, index }))
          .filter(({ key }) => key.frame >= 0 && key.frame <= clip.duration)
          .map(({ key, index }) => (
          <span
            key={`${key.frame}-${index}`}
            onPointerDown={grab(index)}
            onDoubleClick={removePoint(index)}
            className="pointer-events-auto absolute rounded-full border border-ink-950 bg-accent-400 hover:bg-accent-300"
            style={{
              width: DOT,
              height: DOT,
              left: key.frame * zoom - DOT / 2,
              top: yOf(key.value) - DOT / 2,
              cursor: 'grab',
              ...(under(key.frame) ? { pointerEvents: 'none' } : {})
            }}
          />
        ))}
      </div>
      {/*
        The part's change, beside the hand. Placed on the page and not in the
        clip, which cuts off what leaves it: a short clip is narrower than the
        words. On the side of the pointer that has the room.
      */}
      {pulling && stretch && (
        <span
          data-part-level=""
          className="pointer-events-none fixed z-40 whitespace-nowrap rounded border border-ink-700 bg-ink-800 px-1 py-0.5 font-mono text-[10px] tabular-nums text-ink-100"
          style={{
            top: pulling.y - 10,
            ...(pulling.x > window.innerWidth / 2 ? { right: window.innerWidth - pulling.x + 12 } : { left: pulling.x + 12 })
          }}
        >
          {partReading(clip, stretch, volumePart?.own ?? loudestIn(clip, stretch, edge), edge).text}
        </span>
      )}
    </>
  )
}
