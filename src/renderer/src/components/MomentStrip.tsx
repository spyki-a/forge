import { useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cutsKey } from '@shared/automation/reelItems'
import { canSlide, latestMoment } from '@shared/edit/slide'
import { clock } from '@shared/phoneWords'
import { sourceFramesFor } from '@shared/render/speed'
import { clipEnd, type Clip } from '@shared/timeline'
import { picturedFrames } from '@shared/videoCuts'
import { followPointer } from '../drag'
import { heldNudge, releaseFocusedField } from '../shortcutKeys'
import { inOneStep, useEditor } from '../store'

export const WHOLE_VIDEO = 'This piece shows the whole video.'
export const MOMENT_TITLE = 'Drag to choose the moment. Its place and length stay.'
/** Narrower than this, in pixels, the window cannot be taken hold of: a second of an hour is less than one. */
const LEAST_WIDE = 8

/**
 * Which moment of its video a clip shows, above the waveform in the Trimmer: a
 * bar that is the whole video, on it a bright window as wide as the clip, and a
 * mark where the video has a cut of its own, once those are known. Dragged, or
 * moved by the arrow keys, only the moment changes: the clip keeps its place
 * and its length, so a cut that lies on a beat stays there.
 *
 * It takes its height from the waveform's box (TrimmerDock.tsx), so whatever
 * stands under the two stays where it was in a small window.
 */
export function MomentStrip(): ReactNode {
  const project = useEditor((s) => s.project)
  const selectedClipId = useEditor((s) => s.selectedClipId)
  // Asked once for each project: the playhead moves sixty times a second.
  const clip = useMemo(() => project.clips.find((c) => c.id === selectedClipId && canSlide(project, c)), [project, selectedClipId])
  const asset = clip && project.assets.find((a) => a.id === clip.assetId)
  /** The video's own cuts and where its picture ends, once a reel's Build has found them (store.ts `videoCuts`). Nothing is started for them here. */
  const look = useEditor((s) => asset && s.videoCuts[cutsKey(asset)])
  const { fps } = project.settings
  return clip && asset ? <Strip key={clip.id} clip={clip} long={picturedFrames(asset, look?.ends, fps)} cuts={look?.cuts} last={latestMoment(project, clip, look?.ends)} fps={fps} /> : null
}

function Strip({ clip, long, cuts, last, fps }: { clip: Clip; long: number; cuts?: readonly number[]; last: number; fps: number }): ReactNode {
  const bar = useRef<HTMLDivElement | null>(null)
  const handle = useRef<HTMLDivElement | null>(null)

  const total = Math.max(1, long)
  const piece = Math.min(total, sourceFramesFor(clip))

  /** The big picture shows the moment: stopped, on the first frame of the clip that is seen whole. Under a transition that is the one after it. */
  const look = (): void => {
    const { setPlaying, setPlayhead } = useEditor.getState()
    setPlaying(false)
    setPlayhead(Math.min(clip.start + (clip.transitionIn?.durationFrames ?? 0), clipEnd(clip) - 1))
  }
  const slide = (to: number): void => useEditor.getState().slideMoment(clip.id, to)
  // A key held down is one undo step, as a held nudge is.
  const nudge = useRef<ReturnType<typeof heldNudge> | null>(null)
  nudge.current ??= heldNudge(inOneStep, (frames) => {
    const now = useEditor.getState().project.clips.find((c) => c.id === clip.id)
    if (now) slide(now.inPoint + frames)
  })

  const press = (event: PointerEvent<HTMLDivElement>): void => {
    const box = bar.current?.getBoundingClientRect()
    if (event.button !== 0 || !box?.width) return
    event.preventDefault()
    // And the window does not get the keys by a drag: the arrows are the playhead's, and moved the film after it.
    releaseFocusedField()
    // Nor does it keep them, where somebody was at it with the keys before.
    handle.current?.blur()
    const frames = total / box.width
    const at = (clientX: number): number => (clientX - box.left) * frames
    const wide = Math.max(LEAST_WIDE * frames, piece)
    const left = Math.min(clip.inPoint, total - wide)
    const under = at(event.clientX)
    // Taken hold of where it stands; pressed beside, it comes there with its middle.
    const grip = under >= left && under <= left + wide ? under - clip.inPoint : piece / 2
    look()
    const { begin, commit } = useEditor.getState()
    const opened = begin()
    slide(under - grip)
    followPointer(
      event.pointerId,
      (moved) => slide(at(moved.clientX) - grip),
      () => {
        if (opened) commit()
      }
    )
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (way === undefined) return
    // The playhead's keys everywhere else.
    event.stopPropagation()
    look()
    nudge.current!(event, way * (event.shiftKey ? Math.round(fps) : 1))
  }

  /** 0:06.2 */
  const time = (frames: number): string => {
    const tenths = Math.round((frames / fps) * 10)
    return `${clock(tenths / 10)}.${tenths % 10}`
  }
  const says = `${time(clip.inPoint)} to ${time(clip.inPoint + piece)} of ${time(total).replace(/\.0$/, '')}`
  const share = (frames: number): string => `${(frames / total) * 100}%`
  return (
    <div data-moment-strip="" className="shrink-0 border-b border-ink-800 px-2.5 py-1">
      <div className="flex items-baseline justify-between gap-2 text-[10.5px] leading-4">
        <span className="text-ink-400">Moment</span>
        <span className="truncate tabular-nums text-ink-200">{last === 0 ? WHOLE_VIDEO : says}</span>
      </div>
      {last > 0 && (
        <div
          ref={bar}
          title={MOMENT_TITLE}
          onPointerDown={press}
          className="relative h-3.5 cursor-pointer touch-none overflow-hidden rounded-sm bg-ink-700"
        >
          <div
            ref={handle}
            role="slider"
            tabIndex={0}
            aria-label="Moment"
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={clip.inPoint}
            aria-valuetext={says}
            onKeyDown={onKey}
            className="absolute inset-y-0 cursor-grab rounded-sm border border-accent-500 bg-ink-950 focus:border-2 focus:outline-none active:cursor-grabbing"
            style={{ left: `min(${share(clip.inPoint)}, 100% - ${LEAST_WIDE}px)`, width: share(piece), minWidth: LEAST_WIDE }}
          />
          {cuts?.map((ms) => (
            <span key={ms} data-video-cut="" className="pointer-events-none absolute inset-y-0 w-px bg-ink-300" style={{ left: share((ms / 1000) * fps) }} />
          ))}
        </div>
      )}
    </div>
  )
}
