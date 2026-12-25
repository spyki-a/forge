import { useRef, type ReactNode } from 'react'
import { formatTimecode, type Clip } from '@shared/timeline'
import { faderPosition, playsOwnSound } from '@shared/render/audibility'
import { loudestIn, partReading, stretchNow, volumeEdge, type VolumeStretch } from '@shared/render/volumeStretch'
import { useEditor } from '../store'
import { Slider } from './Slider'
import { onePress } from './tools/shared'

/**
 * Only a part of the clip's sound quieter or louder, under Level in the dock:
 * the same change as a pull on the volume line between the marks, for a hand
 * that wants it exact and for a person who knows neither key nor gesture.
 */

const BUTTON = 'shrink-0 rounded bg-ink-800 px-2 py-1 text-[10px] text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-100'

/** A button that changes what stands under the pointer: the rest of a double-click must not land there. */
export const onceButton = (label: string, press: () => void, title?: string): ReactNode => (
  <button
    onClick={(e) => {
      if (e.detail === 1) onePress()
      press()
    }}
    title={title}
    className={BUTTON}
  >
    {label}
  </button>
)

/**
 * A slider that moves a stretch of the clip's volume line: this part's, and
 * Level's on a clip that has a line. The thumb stands at the stretch's own
 * level, on the fader's scale.
 *
 * Every step is worked out from the clip as the slide found it: from the last
 * step's, a drawn shape would be lost the moment it touched silence.
 */
export function StretchSlider({
  label,
  clip,
  stretch,
  edge,
  height,
  text,
  onMove
}: {
  label: string
  clip: Clip
  stretch: VolumeStretch
  edge: number
  /** How high on the fader the stretch's loudest place is, and what to read beside it. */
  height: number
  text: string
  onMove: (was: Clip, travel: number) => void
}): ReactNode {
  /** The slide under way: the clip as it found it, and as its last step left it. */
  const slide = useRef<{ was: Clip; left: Clip | undefined } | null>(null)
  const start = (): void => {
    slide.current = null
  }
  const onChange = (thumb: number): void => {
    // A step no press began (a screen reader's), or one after another edit, starts from the clip as it is.
    const was = slide.current?.left === clip ? slide.current.was : clip
    const began = faderPosition(loudestIn(was, stretch, edge))
    // The thumb stands on a whole thousandth and the level it began at does not: back there, nothing has moved.
    onMove(was, thumb === Math.round(began * 1000) ? 0 : thumb / 1000 - began)
    slide.current = { was, left: useEditor.getState().project.clips.find((c) => c.id === clip.id) }
  }
  return (
    <div onPointerDownCapture={start} onKeyDownCapture={(e) => !e.repeat && start()}>
      <Slider label={label} value={Math.round(height * 1000)} min={0} max={1000} suffix="" display={text} onChange={onChange} />
    </div>
  )
}

export function PartLevel({ clip }: { clip: Clip }): ReactNode {
  const fps = useEditor((s) => s.project.settings.fps)
  const rangeIn = useEditor((s) => s.rangeIn)
  const rangeOut = useEditor((s) => s.rangeOut)
  const volumePart = useEditor((s) => s.volumePart)
  const setRangeIn = useEditor((s) => s.setRangeIn)
  const setRangeOut = useEditor((s) => s.setRangeOut)
  const clearRange = useEditor((s) => s.clearRange)
  const pullPart = useEditor((s) => s.pullPart)
  const endPart = useEditor((s) => s.endPart)

  const edge = volumeEdge(fps)
  const stretch = stretchNow(clip, volumePart, rangeIn, rangeOut)

  const markIn = onceButton('Mark in', () => setRangeIn(useEditor.getState().playhead), 'Mark in at the playhead (I)')
  const markOut = onceButton('Mark out', () => setRangeOut(useEditor.getState().playhead), 'Mark out at the playhead (O)')

  const body = (): ReactNode => {
    if (!playsOwnSound(clip)) return <p>This clip&apos;s sound is off.</p>
    if (!stretch) {
      return (
        <>
          {rangeIn !== null || rangeOut !== null ? (
            <p>The marks are not on this clip.</p>
          ) : (
            <p>
              To lower only a part: put the playhead where it starts and press Mark in, then where it ends and press Mark
              out.
            </p>
          )}
          <div className="flex gap-1">
            {markIn}
            {markOut}
          </div>
        </>
      )
    }

    const own = volumePart?.own ?? loudestIn(clip, stretch, edge)
    return (
      <>
        <div className="font-mono tabular-nums">
          {formatTimecode(clip.start + (stretch.from ?? 0), fps)} → {formatTimecode(clip.start + (stretch.to ?? clip.duration), fps)}
        </div>
        {/* What it reads is the change, not the level it stands at. */}
        <StretchSlider
          label="This part"
          clip={clip}
          stretch={stretch}
          edge={edge}
          {...partReading(clip, stretch, own, edge)}
          onMove={(was, travel) => pullPart(was, stretch, travel)}
        />
        {volumePart ? (
          <>
            <p>The marks are cleared, so Play and Export use the whole film.</p>
            {onceButton('Done', endPart)}
          </>
        ) : (
          <>
            <p>Or pull the volume line on the clip.</p>
            <div className="flex gap-1">
              {/* One mark covers the clip to its end already, or from its start, and so does one that stands past it: the other is still wanted here. */}
              {stretch.from === null && markIn}
              {stretch.to === null && markOut}
              {onceButton('Clear marks', clearRange)}
            </div>
          </>
        )}
      </>
    )
  }

  return (
    <div data-part-of-sound="" className="space-y-1.5 text-[10px] leading-snug text-ink-500">
      <div className="text-[10.5px] text-ink-400">Only a part</div>
      {body()}
    </div>
  )
}
