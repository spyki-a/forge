import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ImageOff } from 'lucide-react'
import type { PosterPick, PosterPicture } from '@shared/posters/types'
import { drawPicture, drawPoster, pictureAt, wantPictures } from '../../posterCanvas'
import { useEditor } from '../../store'
import { CardCanvas } from '../ui/CardCanvas'

/** Drawn again when one of these pictures has been read. */
function usePictures(paths: readonly string[]): void {
  const [, again] = useState(0)
  const key = paths.join('\n')
  useEffect(() => (key === '' ? undefined : wantPictures(key.split('\n'), () => again((n) => n + 1))), [key])
}

/** Each poster once, however often its row is drawn, for as long as its prints are the same files. */
const drawn = new WeakMap<object, { files: string; canvas: HTMLCanvasElement }>()
let named = 0
const names = new WeakMap<object, number>()
const nameOf = (value: object): number => names.get(value) ?? (names.set(value, ++named), named)

/**
 * A line as its poster, small: in the design it has, or in `design` for that
 * design's card. Until its picture is cut out and printed it shows the picture
 * as it is, or the poster it was a moment ago while that has the same picture:
 * at each letter typed it would else blink. A design's card shows the poster
 * without its picture meanwhile. Where the picture cannot be read any more and
 * its poster stands on the timeline, that one is shown.
 */
export function PosterFace({ line, pick, design }: { line: string; pick: PosterPick; design?: string }): ReactNode {
  const got = useEditor((s) => (design ? s.posterIn(line, pick, design) : s.posterRow(line, pick)))
  // Read again when a small print has come.
  useEditor((s) => s.posterPrints)
  const width = useEditor((s) => s.project.settings.width)
  const height = useEditor((s) => s.project.settings.height)
  const standing = useEditor((s) => (got.ok || design ? null : s.posterStanding(line, pick)))
  const { posterPrint, posterPicturePath } = useEditor.getState()
  const shown = got.ok ? got.poster : standing
  // A clip on the timeline names the very file it shows.
  const files = new Map(got.ok ? got.poster.prints.map((want) => [want.key, posterPrint(want)]) : (standing?.parts ?? []).flatMap(({ print }) => (print?.key ? [[print.key, print.key] as const] : [])))
  const own = pick.pictures?.[0]
  const plain = own && !design && !standing ? posterPicturePath(own) : null
  const printed = shown !== null && [...files.values()].every((file) => file !== null && pictureAt(file) !== null)
  usePictures([...[...files.values()].filter((file) => file !== null), ...(plain && !printed ? [plain] : [])])

  const before = useRef<{ of: string; canvas: HTMLCanvasElement } | null>(null)
  const of = JSON.stringify(pick.pictures ?? null)
  const seen = [...files].map(([key, file]) => (file && pictureAt(file) ? key : '')).join()
  return (
    <CardCanvas
      drawKey={`${shown ? nameOf(shown) : got.ok || got.why}|${seen}|${plain && pictureAt(plain) ? plain : ''}`}
      draw={(context, w, h) => {
        let poster: HTMLCanvasElement | null = null
        if (shown && (printed || design || standing)) {
          const had = drawn.get(shown)
          if (had?.files === seen) poster = had.canvas
          else {
            poster = drawPoster(shown, { width, height }, (want) => pictureAt(files.get(want.key) ?? ''))
            if (poster) drawn.set(shown, { files: seen, canvas: poster })
          }
          if (poster) before.current = { of, canvas: poster }
        } else if (before.current?.of === of) poster = before.current.canvas
        context.imageSmoothingQuality = 'high'
        if (poster) context.drawImage(poster, 0, 0, w, h)
        else if (plain && pictureAt(plain)) drawPicture(context, pictureAt(plain)!, w, h, 'prop' in own!)
      }}
    />
  )
}

/** A picture to choose, as it is. */
export function PictureFace({ picture }: { picture: PosterPicture }): ReactNode {
  const path = useEditor((s) => s.posterPicturePath(picture))
  const away = useEditor((s) => 'asset' in picture && s.project.assets.some((a) => a.id === picture.asset && a.offline))
  usePictures(path && !away ? [path] : [])
  // The app's own pictures are not listed for a moment, and never missing.
  if (!path && 'prop' in picture) return null
  if (!path || away) return <ImageOff size={14} className="absolute inset-0 m-auto text-red-800" />
  return <CardCanvas drawKey={`${path}|${pictureAt(path) ? 'here' : ''}`} draw={(context, w, h) => pictureAt(path) && drawPicture(context, pictureAt(path)!, w, h, 'prop' in picture)} />
}
