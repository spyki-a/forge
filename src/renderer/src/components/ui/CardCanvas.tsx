import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Draws a sample into a box of this size, in CSS pixels. */
export type DrawSample = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

/**
 * Draw a small sample into a canvas: sized from the element, never from a
 * constant (a fixed width once left every style tile showing two thirds of a
 * word), at the screen's own density up to 2, cleared first. A sample that
 * cannot draw stays empty rather than taking its whole panel down. An element
 * with no size yet is left as it is.
 */
export function paintSample(canvas: HTMLCanvasElement, draw: DrawSample): void {
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (w < 8 || h < 8) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  try {
    draw(ctx, w, h)
  } catch {
    // One sample that cannot draw must not take the panel with it.
  }
}

/**
 * The face of a card that is drawn (ui/CardGrid.tsx), by the function that
 * draws the real thing.
 *
 * Drawn once the card is on screen, or about to be, and again only when
 * `drawKey` changes or its box does: the left column can be dragged wider.
 * `drawKey` therefore names everything `draw` reads that can change (the
 * fonts that have loaded, say); a new `draw` with the same key draws nothing.
 *
 * It clears to nothing and paints no ground of its own: put it on `bg-stage`
 * for words made for video.
 */
export function CardCanvas({
  draw,
  drawKey,
  className = ''
}: {
  draw: DrawSample
  drawKey: string
  className?: string
}): ReactNode {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const latest = useRef(draw)
  latest.current = draw
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || seen) return
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((r) => r.isIntersecting)) setSeen(true)
      },
      // The panel's own scroller, or the margin would count for nothing: it widens the root's edge only.
      { root: canvas.closest('[data-card-scroll]'), rootMargin: '150px' }
    )
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [seen])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !seen) return
    const box = (): string => `${canvas.clientWidth}x${canvas.clientHeight}`
    let drawn = ''
    const paint = (): void => {
      drawn = box()
      paintSample(canvas, (ctx, w, h) => latest.current(ctx, w, h))
    }
    paint()
    // Its first call comes on observing, for the size just drawn; a drag's many are one drawing a frame.
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (drawn !== box()) paint()
      })
    })
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [seen, drawKey])

  return <canvas ref={ref} draggable={false} className={`pointer-events-none absolute inset-0 size-full ${className}`} />
}
