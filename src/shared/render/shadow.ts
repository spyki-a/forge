import type { Clip, Frames, MediaAsset, Project, Track } from '../timeline'
import type { Size } from './crop'
import { LIVE_DRAWN_FIELDS } from '../edit/recipes'
import { previewAt, transitionById } from '../transitions/registry'
import { isSixDigitColour } from './cardColour'
import { cardShape } from './cardShape'
import { filterNumber } from './filterNumber'

/**
 * A shadow under a clip, or a glow round it.
 *
 * THE FORMULA, one for the preview (renderer/src/shadowPreview.ts) and the
 * file (plan.ts). `A` is the clip's own shape: its clear parts, key, cut-out,
 * word, mask, turn and punch-in, and NOT its opacity, its fade or its wipe.
 * `F` is what fades it: the slider, its keys, a transition's fade, and over a
 * wipe's length a straight 0 to 1. What is laid under the clip, its CAST, is
 *
 *     strength x curve(blur(A)) x F x share
 *
 * where a shadow's curve is `a` and a glow's `1 - (1 - a)^2` (one pass of
 * light is half strength at the clip's edge and reads as nothing; two read as
 * a glow), and `share` is `castShare` below.
 *
 * A clip that can be seen through (`fades`) also has its own shape taken OUT
 * of its cast, `x (1 - A^4)`, or the cast shows through it: half way through a
 * dissolve from one window to the next the default glow turned the picture
 * from 135,156,151 to 110,142,177. To the fourth and not once, because a soft
 * or turned edge is half shape: with A itself the cast is missing along it as
 * a thin line (32 levels for a glow on black), with A^4 about 2.
 */
export interface ClipShadow {
  kind: 'shadow' | 'glow'
  /** '#rrggbb'. */
  color: string
  /** The strength, 0 to 1. */
  opacity: number
  /**
   * The blur's sigma, and how far down it lies: shares of the canvas's SHORTER
   * side, 0 to 0.1, so an edit exported at another shape or size keeps them.
   * A glow lies where its clip does: 0.
   */
  blur: number
  y: number
}

export const SHADOW: ClipShadow = { kind: 'shadow', color: '#000000', opacity: 0.45, blur: 0.03, y: 0.02 }
export const GLOW: ClipShadow = { kind: 'glow', color: '#4f8cff', opacity: 0.9, blur: 0.05, y: 0 }

/** The far end of the softness and of the distance. */
export const SHADOW_REACH = 0.1

/** A shadow whatever the file or the page holds: its numbers in their bounds, its colour a colour. Null for what is not one at all. */
export function saneShadow(value: unknown): ClipShadow | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { kind, color, opacity, blur, y } = value as Record<string, unknown>
  const own = kind === 'glow' ? GLOW : SHADOW
  const within = (v: unknown, most: number, fallback: number): number => Math.min(most, Math.max(0, filterNumber(v, fallback)))
  return {
    kind: own.kind,
    color: isSixDigitColour(color) ? color : own.color,
    opacity: within(opacity, 1, own.opacity),
    blur: within(blur, SHADOW_REACH, own.blur),
    y: own.kind === 'glow' ? 0 : within(y, SHADOW_REACH, own.y)
  }
}

/**
 * A kind of clip that casts nothing, whatever its field says.
 *
 * What draws itself live has a shadow and a glow of its own (words) or draws
 * one already (clippings); a grade has no picture; a shape is drawn by nobody.
 * And the front half of "Put behind the subject" is the person alone, laid
 * over their own photo: a cast of it put a dark rim round them on their own
 * wall. This is the one place that says so.
 */
function castsNothing(clip: Clip): boolean {
  return LIVE_DRAWN_FIELDS.some((field) => Boolean(clip[field])) || Boolean(clip.adjustment || clip.matteOnly) || clip.planes === 'front'
}

/** The clip's shadow or glow as both renderers draw it, or null. Always through `saneShadow`: its numbers go into ffmpeg's graph. */
export function shadowOf(clip: Clip): ClipShadow | null {
  if (!clip.shadow || castsNothing(clip)) return null
  const shadow = saneShadow(clip.shadow)
  return shadow && shadow.opacity > 0 && (shadow.blur > 0 || shadow.y > 0) ? shadow : null
}

/**
 * Whether the dock offers it on this clip. Narrower than `shadowOf`: a colour
 * card fills the frame when it lands and nothing round it could be seen, so
 * only one that is smaller, or cut to a shape or a mask, has the row. And one that has a
 * look already, at any size: moved or turned, a full size card shows it, and
 * nothing else in the app changes it or takes it off.
 */
export function canCast(clip: Clip, asset: Pick<MediaAsset, 'kind'> | null, track: Pick<Track, 'kind'> | null): boolean {
  if (!asset || asset.kind === 'audio' || track?.kind !== 'video' || castsNothing(clip)) return false
  if (!clip.solid) return true
  const { scale = 1, scaleY = scale } = clip.transform ?? {}
  return scale < 1 || scaleY < 1 || cardShape(clip.solid.shape) !== null || clip.mask?.mode === 'reveal' || Boolean(clip.shadow)
}

/**
 * Whether the clip can be seen through at any time: its cast then has the
 * clip's own shape taken out of it. The same on every frame, so nothing
 * changes at the end of a fade. A transition this does not know is a wipe from
 * the packs; one that only moves the clip (a slide) does not count.
 */
export function fades(clip: Clip): boolean {
  if ((clip.transform?.opacity ?? 1) < 1 || (clip.keyframes?.opacity?.length ?? 0) > 0) return true
  if (!clip.transitionIn) return false
  const transition = transitionById(clip.transitionIn.id)
  return !transition || previewAt(transition, 0, { duration: 1, canvasWidth: 1, canvasHeight: 1 }).alpha < 1
}

/** The frames over which the next clip on the track comes in over this one with a transition, or null. */
export function castLeaves(project: Project, clip: Clip): { from: Frames; frames: Frames } | null {
  let next: Clip | null = null
  for (const c of project.clips) {
    if (c.trackId === clip.trackId && !c.matteOnly && c.start > clip.start && (!next || c.start < next.start)) next = c
  }
  const frames = next?.transitionIn?.durationFrames ?? 0
  return next && frames > 0 && next.start < clip.start + clip.duration ? { from: next.start, frames } : null
}

/**
 * How much of its cast a clip still has at a frame: all, until the next clip
 * comes in over it, and then less as that one arrives. A clip stays whole under
 * the one that dissolves in over it until its last frame, so two windows that
 * both cast added up and then one cast was gone at once: below the window
 * 172, 129 on the last frame of the dissolve, 172 on the next.
 */
export function castShare(project: Project, clip: Clip, frame: Frames): number {
  const leaves = castLeaves(project, clip)
  return leaves ? Math.min(1, Math.max(0, 1 - (frame - leaves.from) / leaves.frames)) : 1
}

/** The blur's sigma and the way down, in pixels of a picture whose shorter side is `side`. */
export function shadowPixels(shadow: ClipShadow, side: number): { sigma: number; down: number } {
  return { sigma: shadow.blur * side, down: shadow.y * side }
}

/** BT.601 limited, as ffmpeg writes a PNG's colours: the same Y, U and V for 7 of 7 tried. */
function yuv(color: string): [number, number, number] {
  const n = parseInt(color.slice(1), 16)
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255]
  return [
    Math.round(16 + (65.481 * r + 128.553 * g + 24.966 * b) / 255),
    Math.round(128 + (-37.797 * r - 74.203 * g + 112 * b) / 255),
    Math.round(128 + (112 * r - 93.786 * g - 18.214 * b) / 255)
  ]
}

/** What the export runs on a copy of the clip's shape to make its cast. */
export interface CastFilters {
  /** From the shape to the cast, with `fade` in it. */
  cast: string
  /** From the shape to what is left of the cast where the clip is not; null when the clip is never seen through. */
  cut: string | null
  /** Where the cast begins, measured from the clip's own corner. Even, or the overlay's rounding puts it a pixel off its clip. */
  x: number
  y: number
}

/**
 * `stream` is the size of the shape handed in, `fade` the filters that fade the
 * clip (null when nothing does: then there is nothing to cut out either).
 *
 * The blur is made on a small copy, 1/2 to 1/16 of the size, and enlarged: a
 * full size `gblur` of six steps cost 17 ms a frame at 1080x1920 for one
 * window, this 2.5, and it comes out within 5 levels of 255 of the true curve.
 * Six steps, because one (the default) is not a gaussian: 16 levels off.
 * Nothing drifts, since the last scale goes back to the exact size. The colour goes on
 * AFTER the blur and over the whole plane: put on before, the clear margin's
 * black is blurred into it and a coloured glow is dark at its rim. What is cut
 * out is cut at full size, or the gap round the clip is as wide as the small
 * copy's pixels.
 *
 * Null when the shape and its margin are more than ffmpeg takes as one picture
 * (a clip four times a 4K frame, turned): it refuses the whole export, and the
 * edge that would cast is far outside the frame.
 */
export function shadowFilters(shadow: ClipShadow, canvas: Size, stream: Size, fade: string[] | null): CastFilters | null {
  const { sigma, down } = shadowPixels(shadow, Math.min(canvas.width, canvas.height))
  const whole = (v: number): number => filterNumber(Math.round(v), 0)
  const even = (v: number): number => 2 * whole(v / 2)
  const dy = even(down)
  const soft = sigma >= 0.5
  // Room for the blur on every side; and for the way down, where the shape is laid back over its own cast.
  const pad = 2 * whole(Math.ceil(Math.max(soft ? 3 * sigma : 0, fade ? dy : 0) / 2))
  const width = whole(stream.width) + 2 * pad
  const height = whole(stream.height) + 2 * pad
  if ((width + 128) * (height + 128) >= 2 ** 28) return null
  const margin = (top: number): string => `pad=${width}:${height}:${pad}:${top}:color=black@0`

  let small = 1
  if (sigma >= 3) small = 2
  while (small > 1 && small < 16 && sigma / (small * 2) >= 3) small *= 2
  // The two scalings blur by a quarter of a pixel squared themselves, and six steps of `gblur` come out 5 % narrower than asked.
  const step = 1.054 * (small === 1 ? sigma : Math.sqrt((sigma / small) ** 2 - 0.25))
  const [y, u, v] = yuv(shadow.color)
  const strength = filterNumber(shadow.opacity, 0).toFixed(3)
  // The half gives back what cutting down to whole numbers takes, 1 level of a shadow and 2 of a glow. Nought stays nought.
  const curve = shadow.kind === 'glow' ? `255*${strength}*(1-pow(1-(val+0.5)/255,2))` : `(val+0.5)*${strength}`

  const cast = [
    pad > 0 ? margin(pad) : null,
    small > 1 ? `scale=${Math.max(2, even(width / small))}:${Math.max(2, even(height / small))}:flags=area` : null,
    soft ? `gblur=sigma=${filterNumber(step, 0).toFixed(3)}:steps=6:planes=8` : null,
    `lutyuv=y=${y}:u=${u}:v=${v}:a='${curve}'`,
    ...(fade ?? []),
    small > 1 ? `scale=${width}:${height}:flags=bilinear` : null
  ].filter((f): f is string => f !== null)
  const cut = fade ? `${pad > 0 ? `${margin(pad - dy)},` : ''}lutyuv=a='255*(1-pow(val/255,4))'` : null
  return { cast: cast.join(','), cut, x: -pad, y: dy - pad }
}
