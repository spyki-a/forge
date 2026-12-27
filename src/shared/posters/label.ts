import { cropAt } from '../render/crop'
import { sourceToFrame } from '../reframe/frameMap'
import type { UnitRect } from '../reframe/types'
import { loneKey, valueAt } from '../render/keyframes'
import { pathAt } from '../render/path'
import type { Clip, Frames, MediaAsset, Project } from '../timeline'
import { LABELS } from './layouts'
import type { PlacedPart } from './place'
import type { Box } from './setWords'

/**
 * Where a label may stand: words never lie on a face, for all the time they
 * are there. The face is looked for where it is SEEN: after the clip's crop,
 * its following of the speaker, its size and place, its zoom and its turn.
 */

/**
 * A head in a video, by what found it (the small person finder, or Reframe's
 * faces), in shares of the upright picture: `head` from the hair to the chin.
 * `sourceMs` is of the file, so a cut, a move and another speed change nothing.
 */
export type HeadsAt = (asset: string, sourceMs: number) => readonly UnitRect[]

/**
 * The person finder gives a head from the top of the hair to where it is
 * narrowest, and that is the mouth: the chin is a quarter lower. Its upper half
 * is hair and brow, and words may lie on that. Measured on two people.
 */
const BROWS = 0.42
const CHIN = 1
/** And air round the face, as a share of its size. */
const AIR = 0.05
/** Looked at this often, in seconds. */
const LOOKS = 0.2

/** The face of a head: from the brows down. */
export const faceOf = (head: UnitRect): UnitRect => ({
  x: head.x - AIR * head.width, y: head.y + BROWS * head.height, width: head.width * (1 + 2 * AIR), height: head.height * (CHIN - BROWS)
})

const WHOLE: UnitRect = { x: 0, y: 0, width: 1, height: 1 }

/** A box of the source on the frame as it is seen on one frame, in shares of the frame. `sourceToFrame` knows the crop, the fit and the place; a drawn zoom, a path and a turn come on top here. Null: not on screen. */
export function seenBox(project: Project, clip: Clip, asset: MediaAsset, canvas: { width: number; height: number }, frame: Frames, box: UnitRect): UnitRect | null {
  const into = frame - clip.start
  const moved = clip.path && clip.path.length > 0 ? pathAt(clip.path, into, clip.duration) : null
  const placed = moved ? { ...clip, transform: { ...clip.transform, x: moved.x, y: moved.y } } : clip
  const at = sourceToFrame(project, placed, asset, canvas, frame, box)
  const zoom = clip.keyframes?.zoom ? (loneKey(clip.keyframes, 'zoom') ?? valueAt(clip.keyframes.zoom, into, clip.duration, 1)) : 1
  const turn = clip.keyframes?.rotation?.length ? valueAt(clip.keyframes.rotation, into, clip.duration, clip.transform.rotation) : clip.transform.rotation
  if (!at || (zoom === 1 && !turn)) return at
  const crop = asset.width && asset.height ? cropAt(project, clip, { width: asset.width, height: asset.height }, into).crop : null
  const part = crop ? { x: crop.x / asset.width!, y: crop.y / asset.height!, width: crop.width / asset.width!, height: crop.height / asset.height! } : WHOLE
  const picture = sourceToFrame(project, placed, asset, canvas, frame, part)
  if (!picture) return at
  const [cx, cy] = [picture.x + picture.width / 2, picture.y + picture.height / 2]
  const grown = { x: cx + (at.x - cx) * zoom, y: cy + (at.y - cy) * zoom, width: at.width * zoom, height: at.height * zoom }
  if (!turn) return grown
  // The box round the turned box, in pixels: a share across is not as long as one down.
  const [w, h] = [canvas.width, canvas.height]
  const a = (turn * Math.PI) / 180
  const [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))]
  const [dx, dy] = [(grown.x + grown.width / 2 - cx) * w, (grown.y + grown.height / 2 - cy) * h]
  const [mx, my] = [cx * w + dx * Math.cos(a) - dy * Math.sin(a), cy * h + dx * Math.sin(a) + dy * Math.cos(a)]
  const [bw, bh] = [grown.width * w * cos + grown.height * h * sin, grown.width * w * sin + grown.height * h * cos]
  return { x: (mx - bw / 2) / w, y: (my - bh / 2) / h, width: bw / w, height: bh / h }
}

/** Every face on the frame while a line is said, in canvas pixels: one box for each time it was looked for. */
export function facesDuring(project: Project, clips: readonly Clip[], { from, to }: { from: Frames; to: Frames }, canvas: { width: number; height: number }, headsAt: HeadsAt, msAt: (clip: Clip, frame: Frames) => number | null): Box[] {
  const step = Math.max(1, Math.round(LOOKS * project.settings.fps))
  const out: Box[] = []
  for (const clip of clips) {
    const asset = project.assets.find((a) => a.id === clip.assetId)
    if (!asset) continue
    const [first, last] = [Math.max(from, clip.start), Math.min(to, clip.start + clip.duration) - 1]
    // The last frame too: a head that turns away at the end is found there.
    for (let frame = first; frame <= last; frame = frame === last ? last + 1 : Math.min(last, frame + step)) {
      const ms = msAt(clip, frame)
      if (ms === null) continue
      for (const head of headsAt(asset.id, ms)) {
        const seen = seenBox(project, clip, asset, canvas, frame, faceOf(head))
        if (seen) out.push({ x: seen.x * canvas.width, y: seen.y * canvas.height, w: seen.width * canvas.width, h: seen.height * canvas.height })
      }
    }
  }
  return out
}

const meets = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** Whether a part of a label lies on a face at any time. */
export const onAFace = (parts: readonly PlacedPart[], faces: readonly Box[]): boolean => parts.some((p) => faces.some((face) => meets(p.box, face)))

export interface LabelAt {
  design: string
  /** Its prop has no place there. */
  bare: boolean
}
/** Under this share of the frame's height a face is small: then its hair is no place for words, and there is room under it. */
const SMALL = 0.24

/** The places where no word of a label lies on the face, in the order they are to be tried: over the hair, under the chin, beside it; and under the chin first where the face is small. A prop that would lie on it stays away and the words stand. */
export function labelPlaces(place: (design: string) => readonly PlacedPart[] | null, faces: readonly Box[], height: number, colouring = 0): LabelAt[] {
  const small = faces.length > 0 && Math.max(...faces.map((f) => f.h)) < SMALL * height
  const [top, foot, ...beside] = LABELS.map((l) => l.id)
  return (small ? [foot, top, ...beside] : [top, foot, ...beside]).flatMap((id): LabelAt[] => {
    const design = `${id}.${colouring}`
    const parts = place(design)
    if (!parts || onAFace(parts.filter((p) => !p.prop), faces)) return []
    return [{ design, bare: onAFace(parts.filter((p) => p.prop), faces) }]
  })
}

/** One place for the labels of a talk, the first that holds half of them: a label that jumps from the hair to the chest and back is looked for each time. A line it does not hold takes its own first; one that has none (null) stays bare. */
export function labelsFor(places: readonly (readonly LabelAt[])[]): (LabelAt | null)[] {
  const layoutOf = (at: LabelAt): string => at.design.split('.')[0]
  const count = new Map<string, number>()
  for (const own of places) own.forEach((at) => count.set(layoutOf(at), (count.get(layoutOf(at)) ?? 0) + 1))
  // The order is the first line's own: over the hair before under the chin, or the other way round where the face is small.
  const best = [...count].find(([, n]) => 2 * n >= places.length)?.[0]
  return places.map((own) => own.find((at) => layoutOf(at) === best) ?? own[0] ?? null)
}
