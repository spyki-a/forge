import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ImageOff, Play } from 'lucide-react'
import type { PosterPick, PosterPicture } from '@shared/posters/types'
import type { MediaAsset } from '@shared/timeline'
import { drawPicture, drawPoster, pictureAt, wantPictures, type DrawnPart } from '../../posterCanvas'
import { useEditor } from '../../store'
import { CardCanvas } from '../ui/CardCanvas'
import { VideoFrame } from './VideoFrame'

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
 * its poster stands on the timeline, that one is shown. `talk`: the line is one
 * of the person's video, which is a list of its own.
 */
export function PosterFace({ line, pick, design, talk }: { line: string; pick: PosterPick; design?: string; talk?: true }): ReactNode {
  const got = useEditor((s) => (talk ? (design ? s.talkIn(pick.id, design) : s.talkPoster(pick.id)) : design ? s.posterIn(line, pick, design) : s.posterRow(line, pick)))
  // Read again when a small print has come.
  useEditor((s) => s.posterPrints)
  useEditor((s) => s.talkNews)
  const width = useEditor((s) => s.project.settings.width)
  const height = useEditor((s) => s.project.settings.height)
  const standing = useEditor((s) => (got.ok || design ? null : talk ? s.talkStanding(pick.id) : s.posterStanding(line, pick)))
  const { posterPrint, posterPicturePath } = useEditor.getState()
  const shown = got.ok ? got.poster : standing
  // A clip on the timeline names the very file it shows.
  const files = new Map(got.ok ? got.poster.prints.map((want) => [want.key, posterPrint(want)]) : (standing?.parts ?? []).flatMap(({ print }) => (print?.key ? [[print.key, print.key] as const] : [])))
  const own = pick.pictures?.[0]
  const film = useEditor((s) => (own && !design && !standing ? filmAsset(s.project.assets, own) : null))
  const plain = own && !design && !standing && !film ? posterPicturePath(own) : null
  const printed = shown !== null && [...files.values()].every((file) => file !== null && pictureAt(file) !== null)
  usePictures([...[...files.values()].filter((file) => file !== null), ...(plain && !printed ? [plain] : [])])

  const before = useRef<{ of: string; canvas: HTMLCanvasElement } | null>(null)
  const of = JSON.stringify(pick.pictures ?? null)
  const seen = [...files].map(([key, file]) => (file && pictureAt(file) ? key : '')).join()
  const canvas = (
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
  // A video is no picture a canvas can read by its path: until its print is here the video itself lies under the poster's place.
  return film && !printed ? (
    <>
      <VideoFrame asset={film} at={('asset' in own! && own.from) || 0} />
      {canvas}
    </>
  ) : (
    canvas
  )
}

/** The video a picture is of, or null: for a photo and for the app's own. */
export const filmAsset = (assets: readonly MediaAsset[], picture: PosterPicture): MediaAsset | null =>
  ('asset' in picture && assets.find((a) => a.id === picture.asset && a.kind === 'video')) || null

/** A label as it will stand, over nothing: what is live behind it is drawn by whoever asks. */
export function LabelFace({ line }: { line: string }): ReactNode {
  const got = useEditor((s) => s.talkLabel(line))
  const width = useEditor((s) => s.project.settings.width)
  const height = useEditor((s) => s.project.settings.height)
  // The letters' faces, and the app's own pictures.
  const faces = useEditor((s) => s.posterNews)
  const { posterPicturePath } = useEditor.getState()
  // One of the app's own as it is stands there like a print: by the file it shows.
  const parts = got.ok ? got.parts.map((part): DrawnPart => (part.prop ? { transform: part.transform, print: { key: posterPicturePath({ prop: part.prop }) ?? '' } } : part)) : []
  const props = parts.flatMap(({ print }) => (print?.key ? [print.key] : []))
  usePictures(props)
  if (!got.ok) return null
  return (
    <CardCanvas
      drawKey={`${nameOf(got)}|${faces}|${props.filter((path) => pictureAt(path)).join()}`}
      draw={(context, w, h) => {
        const label = drawPoster({ parts }, { width, height }, ({ key }) => pictureAt(key))
        context.imageSmoothingQuality = 'high'
        if (label) context.drawImage(label, 0, 0, w, h)
      }}
    />
  )
}

/** A picture to choose, as it is. */
export function PictureFace({ picture, plain = false }: { picture: PosterPicture; plain?: boolean }): ReactNode {
  const path = useEditor((s) => s.posterPicturePath(picture))
  const away = useEditor((s) => 'asset' in picture && s.project.assets.some((a) => a.id === picture.asset && a.offline))
  const film = useEditor((s) => filmAsset(s.project.assets, picture))
  usePictures(path && !away && !film ? [path] : [])
  // The app's own pictures are not listed for a moment, and never missing.
  if (!path && 'prop' in picture) return null
  if (!path || away) return <ImageOff size={14} className="absolute inset-0 m-auto text-red-800" />
  if (film)
    return (
      <>
        <VideoFrame asset={film} at={('asset' in picture && picture.from) || 0} />
        {!plain && (
          <span data-film="" className="absolute bottom-0.5 left-0.5 flex size-3 items-center justify-center rounded-full bg-black/60 text-white">
            <Play size={7} fill="currentColor" strokeWidth={0} />
          </span>
        )}
      </>
    )
  return <CardCanvas drawKey={`${path}|${pictureAt(path) ? 'here' : ''}`} draw={(context, w, h) => pictureAt(path) && drawPicture(context, pictureAt(path)!, w, h, 'prop' in picture)} />
}
