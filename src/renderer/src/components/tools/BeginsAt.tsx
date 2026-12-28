import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { clock } from '@shared/phoneWords'
import type { MediaAsset } from '@shared/timeline'
import { followPointer } from '../../drag'
import { releaseFocusedField } from '../../shortcutKeys'
import { useEditor } from '../../store'
import { VideoFrame } from './VideoFrame'

/** What a press or an arrow key moves it by, and every place it can have is so many of these. */
const STEP = 0.5
const FAR = 5
/** The strip's height, and the most pictures on it: each is a player of its own. */
const HIGH = 36
const MOST_FRAMES = 8
/** Shorter than this the part a poster shows cannot be taken hold of. */
const LEAST_WIDE = 10

const label = 'text-[10px] uppercase tracking-wide text-ink-600'
const small = 'rounded bg-ink-800 px-1.5 py-1 text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
export const ENDS_TOO_SOON = 'This video ends before the poster does. Its last picture stays.'

/** 0:12, and 0:12.5 between two. */
export function beginText(seconds: number): string {
  const tenths = Math.round(seconds * 10)
  return `${clock(tenths / 10)}${tenths % 10 === 0 ? '' : `.${tenths % 10}`}`
}

/** The latest a poster can begin to show it without running out of video. */
const latest = (length: number, seconds: number): number => Math.max(0, Math.floor((length - seconds) / STEP) * STEP)

/**
 * Where in a video its poster begins to show it. The strip is the whole video
 * and the frame on it the part that is shown, as long as the poster stays:
 * dragged for far, pressed or by the keys for near, for on a strip this short
 * a pixel of a ten minute video is seconds. Nothing is written before the hand
 * or the key lets go, so that is one undo step and prints one poster.
 */
export function BeginsAt({ asset, from, seconds, onChange }: { asset: MediaAsset; from: number; seconds: number; onChange: (from: number) => void }): ReactNode {
  const fps = useEditor((s) => s.project.settings.fps)
  const length = Math.max(STEP, asset.durationFrames / fps)
  const last = latest(length, seconds)
  const strip = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(240)
  useEffect(() => {
    const node = strip.current
    if (!node) return
    const watch = new ResizeObserver(() => setWidth(node.clientWidth))
    watch.observe(node)
    return () => watch.disconnect()
  }, [])
  /** Where it would begin, while it is held: by the hand, or by a key. */
  const [held, setHeld] = useState<number | null>(null)
  const byKey = useRef(false)
  const now = held ?? from
  const near = (at: number, most = last): number => Math.min(most, Math.max(0, Math.round(at / STEP) * STEP))
  /** One that begins later than the last place already goes back step by step too. */
  const step = (to: number): number => near(to, Math.max(last, now))
  const go = (to: number): void => {
    if (step(to) !== from) onChange(step(to))
  }

  // A poster that was made longer since can want more than is left: then it is what is left.
  const wide = Math.min(width, Math.max(LEAST_WIDE, (Math.min(seconds, length - now) / length) * width))
  // Its whole way is the strip less itself, so the last place is at the strip's end however thin it is.
  const left = now >= last ? (now === 0 ? 0 : width - wide) : (now / last) * (width - wide)
  const shape = Math.min(2, Math.max(0.5, (asset.width ?? 9) / (asset.height ?? 16)))
  const frames = Math.min(MOST_FRAMES, Math.max(3, Math.round(width / (HIGH * shape))))

  const press = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || last === 0) return
    event.preventDefault()
    keyUp()
    releaseFocusedField()
    const box = strip.current!.getBoundingClientRect()
    const under = event.clientX - box.left
    // Taken hold of where it is; pressed beside, it comes there with its beginning.
    const taken = under >= left && under <= left + wide
    const grip = taken ? under - left : 0
    const placeAt = (clientX: number): number => near(((clientX - box.left - grip) / Math.max(1, width - wide)) * last)
    let to = taken ? now : placeAt(event.clientX)
    setHeld(to)
    followPointer(
      event.pointerId,
      (moved) => {
        to = placeAt(moved.clientX)
        setHeld(to)
      },
      () => {
        setHeld(null)
        if (to !== from) onChange(to)
      }
    )
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const by = event.shiftKey ? FAR : STEP
    const to = { ArrowLeft: now - by, ArrowDown: now - by, ArrowRight: now + by, ArrowUp: now + by, PageDown: now - FAR, PageUp: now + FAR, Home: 0, End: last }[event.key]
    if (to === undefined) return
    // The playhead's keys everywhere else.
    event.preventDefault()
    event.stopPropagation()
    byKey.current = true
    setHeld(step(to))
  }
  /** A key held down is one undo step too. */
  const keyUp = (): void => {
    if (!byKey.current) return
    byKey.current = false
    setHeld(null)
    go(now)
  }
  return (
    <div role="group" aria-label="Begins at" data-begins-at={asset.id} className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className={`mr-1 ${label}`}>Begins at</span>
        <button type="button" title="Half a second earlier" aria-label="Half a second earlier" disabled={now <= 0} onClick={() => go(now - STEP)} className={small}>
          <Minus size={11} />
        </button>
        <span data-begins="" className="min-w-10 text-center text-[11px] tabular-nums text-ink-200">
          {beginText(now)}
        </span>
        <button type="button" title="Half a second later" aria-label="Half a second later" disabled={now >= last} onClick={() => go(now + STEP)} className={small}>
          <Plus size={11} />
        </button>
      </div>
      <div className="relative">
        <div
          ref={strip}
          title={last === 0 ? undefined : 'Press or drag to where it begins'}
          onPointerDown={press}
          style={{ height: HIGH }}
          className={`relative flex touch-none overflow-hidden rounded bg-ink-850 ${last === 0 ? '' : 'cursor-pointer'}`}
        >
          {Array.from({ length: frames }, (_, i) => (
            <span key={i} className="relative min-w-0 flex-1 overflow-hidden">
              <VideoFrame asset={asset} at={((i + 0.5) / frames) * length} />
            </span>
          ))}
          <span className="pointer-events-none absolute inset-y-0 left-0 bg-ink-950/55" style={{ width: left }} />
          <span className="pointer-events-none absolute inset-y-0 right-0 bg-ink-950/55" style={{ left: left + wide }} />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Where the poster begins in the video"
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={now}
            aria-valuetext={beginText(now)}
            onKeyDown={onKey}
            onKeyUp={keyUp}
            onBlur={keyUp}
            className={`absolute inset-y-0 rounded border-2 border-accent-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-300 ${last === 0 ? '' : held === null ? 'cursor-grab' : 'cursor-grabbing'}`}
            style={{ left, width: wide }}
          />
        </div>
        {held !== null && (
          // The strip's own pictures are too small to find a face on. Above the time, which is read while it is held.
          <span
            data-begins-look=""
            className="pointer-events-none absolute bottom-full z-20 mb-9 block h-28 overflow-hidden rounded border border-ink-600 bg-ink-850 shadow-lg"
            style={{ aspectRatio: shape, left: Math.min(Math.max(0, left + wide / 2 - (112 * shape) / 2), Math.max(0, width - 112 * shape)) }}
          >
            <VideoFrame asset={asset} at={held} />
          </span>
        )}
      </div>
      {now + seconds > length + 0.05 && <p className="text-[10.5px] leading-snug text-ink-500">{ENDS_TOO_SOON}</p>}
    </div>
  )
}
