import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Film } from 'lucide-react'
import type { MediaAsset } from '@shared/timeline'
import { mediaUrl } from '../../media'
import { marksUnplayable, unplayableKey } from '../../previewPlayable'
import { useEditor } from '../../store'

/**
 * A video as it is at one moment, filling its place: a line of a talk, a video
 * to choose. A long talk asks for hundreds of them, and each is a player of its
 * own that has decoded a whole frame of the camera's, so one is there only
 * while its place is on screen or about to be. Another moment of the same one
 * is a seek and no new player.
 */
export function VideoFrame({ asset, at, className = '' }: { asset: MediaAsset; at: number; className?: string }): ReactNode {
  const unplayable = useEditor((s) => asset.offline === true || s.unplayable[unplayableKey(asset)] === true)
  const markUnplayable = useEditor((s) => s.markUnplayable)
  const place = useRef<HTMLSpanElement | null>(null)
  const video = useRef<HTMLVideoElement | null>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const node = place.current
    if (!node || unplayable) return
    const watch = new IntersectionObserver((records) => setSeen(records.at(-1)!.isIntersecting), { root: node.closest('[data-card-scroll]'), rootMargin: '120px' })
    watch.observe(node)
    return () => watch.disconnect()
  }, [unplayable])
  // What it was opened at stays in its address: another address is another reading of the file.
  const opened = useRef(at)
  if (!seen) opened.current = at
  useEffect(() => {
    // Before its first frame is here `#t` is not reached yet, and onLoadedMetadata sees to it.
    if (video.current && video.current.readyState > 0) video.current.currentTime = at
  }, [at])
  return (
    <span ref={place} className={`absolute inset-0 block ${className}`}>
      {unplayable ? (
        <Film size={14} data-no-frame="" className="absolute inset-0 m-auto text-ink-500" />
      ) : (
        seen && (
          <video
            ref={video}
            src={`${mediaUrl(asset.path)}#t=${Math.max(0.001, opened.current)}`}
            preload="metadata"
            muted
            playsInline
            draggable={false}
            data-forge-plain="1"
            onError={(e) => {
              if (marksUnplayable('error', e.currentTarget, asset)) void markUnplayable(asset)
            }}
            onLoadedMetadata={(e) => {
              if (marksUnplayable('loadedmetadata', e.currentTarget, asset)) void markUnplayable(asset)
              else if (at !== opened.current) e.currentTarget.currentTime = at
            }}
            className="pointer-events-none size-full object-cover"
          />
        )
      )}
    </span>
  )
}
