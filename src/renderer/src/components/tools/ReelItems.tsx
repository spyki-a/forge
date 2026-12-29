import { memo, type ReactNode } from 'react'
import { clockOf } from '@shared/automation/reelLines'
import type { ReelFiles } from '@shared/automation/reelItems'
import { framesToSeconds, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../../store'
import { Thumbnail } from '../MediaPool'
import { once } from './shared'
import { VideoFrame } from './VideoFrame'

export const PRESS_FILE = 'Press one to take it out. Press it again and it goes last.'
const link = 'rounded px-1 py-0.5 text-[10.5px] text-ink-500 underline decoration-dotted underline-offset-2 hover:text-ink-200 disabled:no-underline disabled:opacity-40'

/** Why a video that somebody talks in is not in the reel though nobody took it out. */
const talksLine = (n: number): string =>
  n === 1 ? 'Somebody talks in 1 of your videos, so it starts out. Press it to put it in.' : `Somebody talks in ${n} of your videos, so they start out. Press one to put it in.`

/**
 * What a beat-synced reel is made of: every photo and video of the project in
 * its place in Upload, with its number in the film. A press takes one out and
 * another puts it last, so the whole order is made by taking all out and
 * pressing them one after the other.
 */
export function ReelItems({ files: { all, on, talks } }: { files: ReelFiles }): ReactNode {
  const { takeReelFilesOut, putReelFilesIn } = useEditor.getState()
  const numbers = new Map(on.map((asset, i) => [asset.id, i + 1]))
  return (
    <div data-reel-files="" className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-[10px] uppercase tracking-wide text-ink-600">In your reel</span>
        <span className="flex gap-1">
          <button type="button" disabled={on.length === 0} onClick={once(takeReelFilesOut)} className={link}>
            Take all out
          </button>
          <button type="button" disabled={on.length === all.length} onClick={once(putReelFilesIn)} className={link}>
            Put all in
          </button>
        </span>
      </div>
      {/* Four in a row where the panel is narrowest, with room for a scroll bar; three rows, and the top of the next says that there are more. */}
      <div data-card-scroll="" className="grid max-h-[176px] grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1.5 overflow-y-auto p-0.5">
        {all.map((asset) => (
          <ReelFile key={asset.id} asset={asset} number={numbers.get(asset.id) ?? null} />
        ))}
      </div>
      <p className="text-[10.5px] leading-snug text-ink-600">{PRESS_FILE}</p>
      {talks.length > 0 && (
        <p data-reel-talks="" className="text-[10.5px] leading-snug text-ink-600">
          {talksLine(talks.length)}
        </p>
      )}
    </div>
  )
}

/** One of them. Only those whose number changed are drawn again. */
const ReelFile = memo(function ReelFile({ asset, number }: { asset: MediaAsset; number: number | null }): ReactNode {
  const press = useEditor((s) => s.pressReelFile)
  const seconds = useEditor((s) => framesToSeconds(asset.durationFrames, s.project.settings.fps))
  const isIn = number !== null
  return (
    <button
      type="button"
      data-reel-file={asset.id}
      aria-pressed={isIn}
      aria-label={isIn ? `${asset.name}, number ${number}` : `${asset.name}, not in your reel`}
      title={isIn ? `${asset.name}: press to take it out` : `${asset.name}: press to put it in, as the last one`}
      onClick={once(() => press(asset.id))}
      className={`group relative aspect-square overflow-hidden rounded border bg-ink-850 ${isIn ? 'border-ink-600' : 'border-ink-700 hover:border-ink-600'}`}
    >
      <span className={`absolute inset-0 ${isIn ? '' : 'opacity-30 grayscale group-hover:opacity-60'}`}>
        {asset.kind === 'video' ? <VideoFrame asset={asset} at={Math.min(1, seconds / 3)} /> : <Thumbnail asset={asset} />}
      </span>
      {isIn && (
        <span data-reel-number="" className="absolute left-0.5 top-0.5 min-w-3.5 rounded-full bg-accent-500 px-1 text-center text-[9px] font-medium leading-[14px] tabular-nums text-ink-950">
          {number}
        </span>
      )}
      {asset.kind === 'video' && (
        <span className="absolute bottom-0.5 right-0.5 rounded-sm bg-black/60 px-0.5 text-[8.5px] leading-[1.35] tabular-nums text-white">{clockOf(seconds)}</span>
      )}
    </button>
  )
})
