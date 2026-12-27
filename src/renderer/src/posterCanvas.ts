import type { PlacedPart } from '@shared/posters/place'
import { shapeAsShown, shapePainter } from '@shared/render/cardShape'
import { clipBox } from '@shared/render/plan'
import type { CardShape, Clip } from '@shared/timeline'
import { mediaUrl } from './media'
import { drawTextOnto } from './textCanvas'

/**
 * A poster the size of a stamp, for its row in Narration and for a design's
 * card: the very poster `posters/place.ts` placed, its words and its shapes
 * drawn by the painters that draw the clips, so a row shows what Build lays.
 */

/* ------------------------------------------------------------- the pictures */

/** A print of a small canvas is under this; a photo is brought down to it, or thirty of 12 megapixels would stay decoded. */
const LONGEST = 480
/** Kept so many: thirty rows, and a row's designs twice over. */
const MOST_KEPT = 240

interface Kept {
  canvas: HTMLCanvasElement | null
  waiting: Set<() => void>
}
const pictures = new Map<string, Kept>()

/** One picture small, or null while it is read and when it cannot be. */
export const pictureAt = (path: string): HTMLCanvasElement | null => pictures.get(path)?.canvas ?? null

/** Has these pictures read, and says so each time one of them is there. Returns how to stop listening. */
export function wantPictures(paths: readonly string[], onReady: () => void): () => void {
  const listening: Kept[] = []
  for (const path of paths) {
    let kept = pictures.get(path)
    if (kept) {
      // The last one asked for is the last to be let go.
      pictures.delete(path)
      pictures.set(path, kept)
    } else {
      kept = { canvas: null, waiting: new Set() }
      pictures.set(path, kept)
      void read(path, kept)
    }
    if (!kept.canvas) {
      kept.waiting.add(onReady)
      listening.push(kept)
    }
  }
  for (const path of pictures.keys()) {
    if (pictures.size <= MOST_KEPT) break
    if (pictures.get(path)!.waiting.size === 0) pictures.delete(path)
  }
  return () => listening.forEach((kept) => kept.waiting.delete(onReady))
}

async function read(path: string, kept: Kept): Promise<void> {
  const image = new Image()
  image.src = mediaUrl(path)
  try {
    // Off the page's own thread, so nobody who types waits for a photo.
    await image.decode()
  } catch {
    // Not there, or no picture: asked for again when the row is drawn next.
    pictures.delete(path)
    return
  }
  const k = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight, 1))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * k))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * k))
  const context = canvas.getContext('2d')
  if (!context) return
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  kept.canvas = canvas
  for (const go of [...kept.waiting]) go()
  kept.waiting.clear()
}

/* --------------------------------------------------------------- the poster */

/** The shorter side a poster is drawn at before it is brought down to its place: letters set at the size of a stamp stand unevenly. */
const DRAWN_AT = 240

const blank = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  return context && [canvas, context]
}

const shapes = new Map<string, HTMLCanvasElement>()
/** A colour card cut to its shape, by the painter that writes the export's (render/cardShape.ts). */
function shapeOf(color: string, shape: CardShape, canvas: { width: number; height: number }, scale: number): HTMLCanvasElement | null {
  const key = JSON.stringify([color, shape, canvas.width, canvas.height, scale])
  const had = shapes.get(key)
  if (had) return had
  const { shape: cut, width, height } = shapeAsShown(shape, canvas, scale)
  const made = blank(width, height)
  if (!made) return null
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  const card = new Uint8Array(width * height * 4)
  for (let i = 0; i < card.length; i += 4) card.set([r, g, b, 255], i)
  const painter = shapePainter(cut, card, width, height)
  for (let y = 0; y < height; y++) painter.row(y)
  const pixels = made[1].createImageData(width, height)
  pixels.data.set(painter.pixels)
  made[1].putImageData(pixels, 0, 0)
  if (shapes.size > 400) shapes.clear()
  shapes.set(key, made[0])
  return made[0]
}

/** What is drawn of a part, back to front: one that is placed, or a clip of a poster that stands. */
export type DrawnPart = Pick<PlacedPart, 'transform' | 'card' | 'text'> & { print?: { key: string } }

/** The poster on a canvas of its own. `printOf`: a print that is here, small; a picture without one is left out. */
export function drawPoster({ parts }: { parts: readonly DrawnPart[] }, canvas: { width: number; height: number }, printOf: (want: { key: string }) => HTMLCanvasElement | null): HTMLCanvasElement | null {
  const k = DRAWN_AT / Math.min(canvas.width, canvas.height)
  const size = { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) }
  const made = blank(size.width, size.height)
  const words = parts.some((part) => part.text) ? blank(size.width, size.height) : null
  if (!made) return null
  const [out, on] = made
  on.imageSmoothingQuality = 'high'
  const lay = (part: DrawnPart, draw: (width: number, height: number) => void): void => {
    // The export's own reading of a clip's place, on the small canvas.
    const box = clipBox({ transform: part.transform } as Clip, size)
    on.save()
    on.translate(box.x + box.width / 2, box.y + box.height / 2)
    on.rotate((box.rotation * Math.PI) / 180)
    draw(box.width, box.height)
    on.restore()
  }
  const fitted = (picture: HTMLCanvasElement | null) => (width: number, height: number): void => {
    if (!picture) return
    const fit = Math.min(width / picture.width, height / picture.height)
    on.drawImage(picture, (-picture.width * fit) / 2, (-picture.height * fit) / 2, picture.width * fit, picture.height * fit)
  }
  for (const part of parts) {
    const { card, text, print } = part
    if (card && !card.shape) {
      lay(part, (width, height) => {
        on.fillStyle = card.color
        on.fillRect(-width / 2, -height / 2, width, height)
      })
    } else if (card?.shape) lay(part, fitted(shapeOf(card.color, card.shape, size, part.transform.scale)))
    else if (print) lay(part, fitted(printOf(print)))
    else if (text && words) {
      words[1].clearRect(0, 0, size.width, size.height)
      drawTextOnto(words[1], { ...text, version: 1 }, size.width, size.height)
      lay(part, fitted(words[0]))
    }
  }
  return out
}

/** A picture over a whole box, its sides cut off; or, for one with clear parts, all of it inside. */
export function drawPicture(context: CanvasRenderingContext2D, picture: HTMLCanvasElement, width: number, height: number, whole = false): void {
  const k = (whole ? Math.min : Math.max)(width / picture.width, height / picture.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, (width - picture.width * k) / 2, (height - picture.height * k) / 2, picture.width * k, picture.height * k)
}
