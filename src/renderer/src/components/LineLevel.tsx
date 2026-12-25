import { type ReactNode } from 'react'
import type { Clip } from '@shared/timeline'
import { faderPosition, formatDb } from '@shared/render/audibility'
import { WHOLE_LINE, loudestIn } from '@shared/render/volumeStretch'
import { useEditor } from '../store'
import { StretchSlider, onceButton } from './PartLevel'

/**
 * Level on a clip with a volume line.
 *
 * The line replaces the clip's fader, in the preview and in the file
 * (audibility.ts `clipLevelAt`), so the fader would move and change nothing.
 * Here the same slider moves the line instead, all of it by the same distance,
 * and reads the line's loudest place.
 */
export function LineLevel({ clip }: { clip: Clip }): ReactNode {
  const moveVolumeLine = useEditor((s) => s.moveVolumeLine)
  const clearKeyframes = useEditor((s) => s.clearKeyframes)
  const level = loudestIn(clip, WHOLE_LINE, 0)
  return (
    <>
      <StretchSlider
        label="Level"
        clip={clip}
        stretch={WHOLE_LINE}
        edge={0}
        height={faderPosition(level)}
        text={formatDb(level)}
        onMove={moveVolumeLine}
      />
      <div className="flex items-center justify-between gap-2 text-[10px] leading-snug text-ink-500">
        <p>Level moves the whole volume line.</p>
        {onceButton('Clear line', () => clearKeyframes(clip.id, 'volume'))}
      </div>
    </>
  )
}
