import { framesToSeconds, secondsToFrames, type Clip, type Frames } from '../timeline'
import { clipRamp, isNormalSpeed, sourceFrameAt } from '../render/speed'
import type { Third } from '../reframe/freeSpace'
import type { Word } from '../transcript'
import { DEFAULT_CAPTION_STYLE, type CaptionStyle } from './style'

/**
 * Smart placement on the caption routes (docs/CLIPS.md §5.4): what a line
 * looks like in another third, and which frame says which third a line takes.
 *
 * A leaf on purpose: ass.ts and line.ts read it, and the thirds themselves
 * (reframe/freeSpace.ts) reach the export planner, which reads
 * captions/timeline.ts — so nothing here imports them at run time, and the
 * lookup arrives as a function (`ThirdLookup`, made by captions/smart.ts).
 */

export type { Third }

/** The third a line takes at a PROJECT frame — the shot's (§5.2) — or null where the style's own stands. */
export type ThirdLookup = (frame: number) => Third | null

/** The style position that sits in each third. */
const POSITION: Record<Third, CaptionStyle['position']> = { top: 'top', middle: 'center', bottom: 'bottom' }

/**
 * The edge distance, in reference pixels, of a CENTRED style moved to the top
 * or the bottom: the default style's own (`DEFAULT_CAPTION_STYLE`, 220 of
 * 1080). A centred caption has no edge distance of its own — its `marginV` is
 * neither drawn nor shown (OUTPUT hides the Margin slider at Middle), and the
 * Bold centre preset's is 0 — so keeping it would put the moved line on the
 * frame's very edge, under a phone's own buttons.
 */
export const CENTRE_MOVED_MARGIN_V = DEFAULT_CAPTION_STYLE.marginV

/**
 * The style a line takes in `third`: its position moved there, its distance
 * from the edge kept (a bottom caption 220 px up moves to 220 px down from
 * the top). The style itself, untouched, when there is no third or it is the
 * style's own — so a line Smart placement leaves alone is today's, byte for
 * byte.
 */
export function placedStyle(style: CaptionStyle, third: Third | null | undefined): CaptionStyle {
  if (!third) return style
  const position = POSITION[third]
  if (position === style.position) return style
  return {
    ...style,
    position,
    marginV: style.position === 'center' ? CENTRE_MOVED_MARGIN_V : style.marginV
  }
}

/**
 * A clip's window in source ms with no speed: [inPoint, inPoint + duration).
 * The caption routes' window at normal speed (`captionPlayedWindowMs` gives
 * exactly these numbers there, and the speed-aware ones on a retimed clip);
 * the Director (director/run.ts) and the graphics grounding (graphics/apply.ts
 * `firstShownWord`, graphics/beats.ts, which refuses a retimed clip) read this
 * one as it is.
 */
export function captionWindowMs(clip: Pick<Clip, 'inPoint' | 'duration'>, fps: number): { startMs: number; endMs: number } {
  const startMs = framesToSeconds(clip.inPoint, fps) * 1000
  return { startMs, endMs: startMs + framesToSeconds(clip.duration, fps) * 1000 }
}

/** The clip fields the caption clock reads: where it sits, what it plays, and how fast. */
type Timed = Pick<Clip, 'start' | 'inPoint' | 'duration' | 'speed' | 'ramp' | 'hold'>

/**
 * The clip as far as its captions go: `end` is where the next clip on the
 * caption track takes them over (captions/timeline.ts `captionEnds`), absent
 * for the clip's own end. The caption clock maps through the WHOLE clip and
 * stops here: a ramp's curve depends on the clip's full length
 * (render/speed.ts `sourceFrameAt`), and the footage plays the whole ramp
 * under a transition, so a shortened copy would light words on other frames.
 */
function captionPart<C extends Timed>(clip: C, end?: Frames): C {
  return end !== undefined && end < clip.start + clip.duration ? { ...clip, duration: Math.max(0, end - clip.start) } : clip
}

/**
 * Whether a clip plays its footage at anything but normal speed: a speed, a
 * ramp, or a hold (a freeze). Only such a clip's captions go through
 * `captionFrameAt` on the export routes and in Smart placement's lookups; a
 * clip at normal speed keeps the expressions it always had, so every 1x
 * caption file and layer is what it was (fine-tuning Round 5, item 2).
 */
export function captionRetimed(clip: Pick<Clip, 'speed' | 'ramp' | 'hold'>): boolean {
  return clip.hold === true || clipRamp(clip) !== null || !isNormalSpeed(clip)
}

/**
 * The source a clip really PLAYS, in source ms, on the caption clock of every
 * route (the preview, the drawn export, the burned-in one): at normal speed
 * `captionWindowMs`'s own numbers; at another speed or along a ramp, from the
 * source frame the clip opens on to the one `sourceFrameAt` gives at its end
 * (edit/clipIt.ts `clipSourceWindow`'s rule), so 2x plays twice the footage
 * and 0.5x half of it. A hold plays no speech: its window is empty (start =
 * end), and every route skips a held clip before asking (a word straddling
 * the frame would otherwise pass the shown test). `end`: where the clip's
 * captions end under a transition (`captionPart`), mapped through the whole clip.
 */
export function captionPlayedWindowMs(clip: Timed, fps: number, end?: Frames): { startMs: number; endMs: number } {
  if (clip.hold) {
    const at = framesToSeconds(clip.inPoint, fps) * 1000
    return { startMs: at, endMs: at }
  }
  const part = captionPart(clip, end)
  if (!captionRetimed(clip)) return captionWindowMs(part, fps)
  const from = sourceFrameAt(clip, clip.start)
  // The WHOLE clip's mapping (a ramp's curve is laid over its whole length), read up to where its captions end.
  const to = sourceFrameAt(clip, part.start + part.duration)
  return { startMs: framesToSeconds(from, fps) * 1000, endMs: framesToSeconds(Math.max(from, to), fps) * 1000 }
}

/**
 * The first timeline frame of `clip` that shows source `ms` or later: the
 * preview's own test (captionPreview.ts lights a word from the first frame
 * whose source time, `sourceFrameFor` in ms, is at or after the word's start;
 * line.ts `activeWordAt`), so every route lights a word on the frame the
 * preview does, through a speed, a ramp, or neither. Rounded UP where
 * timeline.ts `timelineFrameAt` floors (that one is the frame a moment falls
 * in; this one is the first frame that has reached it). Clamped to the clip:
 * a source before its first frame is `clip.start`, one past the last frame it
 * shows is `clip.start + clip.duration`, the exclusive end. Null for a hold,
 * which shows one frame of footage and no speech. With `end` (`captionPart`)
 * the clip's own mapping is held to its caption end instead of its own.
 */
export function captionFrameAt(clip: Timed, ms: number, fps: number, end?: Frames): Frames | null {
  if (clip.hold) return null
  const part = captionPart(clip, end)
  let lo = clip.start
  let hi = clip.start + Math.max(0, part.duration)
  // sourceFrameAt never goes backwards, so the frames that have reached `ms` are a tail of the clip's.
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (framesToSeconds(sourceFrameAt(clip, mid), fps) * 1000 >= ms) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** A line's first word inside `captionWindowMs` (no speed), or null when it holds none: graphics/apply.ts's grounding. */
export function firstShownWord(group: readonly Word[], clip: Pick<Clip, 'inPoint' | 'duration'>, fps: number): Word | null {
  const { startMs, endMs } = captionWindowMs(clip, fps)
  return group.find((w) => w.endMs > startMs && w.startMs < endMs) ?? null
}

/**
 * The project frame the CANVAS BAKE shows a line starting at source `ms` on:
 * at normal speed `clip.start` plus (ms − in-point) in frames, rounded, as
 * buildTimelineCaptions shifts its cues; on a retimed clip `captionFrameAt`'s
 * frame — held to the clip's own frames. buildCaptionLayers's layer
 * `startFrame` for the same line.
 */
export function captionLineFrame(whole: Timed, fps: number, ms: number, end?: Frames): number {
  const clip = captionPart(whole, end)
  // A retimed clip (Round 5, item 2): the frame the preview lights the word on, as buildCaptionLayers maps it.
  if (captionRetimed(clip)) return onClip(clip, captionFrameAt(whole, ms, fps, end))
  const { startMs } = captionWindowMs(clip, fps)
  const at = clip.start + secondsToFrames((ms - startMs) / 1000, fps)
  return Math.min(Math.max(at, clip.start), clip.start + clip.duration - 1)
}

/**
 * The time an ASS timestamp written for `ms` stands for, in ms: whole
 * centiseconds of the rounded ms, the rest dropped (2975 → 0:00:02.97, 2970).
 * ass.ts `toAssTime` formats exactly this.
 */
export function assTimeMs(ms: number): number {
  return Math.floor(Math.max(0, Math.round(ms)) / 10) * 10
}

/**
 * The project frame LIBASS first draws a line on whose first word starts at
 * source `ms`: buildTimelineCaptions shifts the cue by (in-point −
 * clip.start), toAssTime writes it in whole centiseconds, and the `ass`
 * filter draws a cue from the first frame whose time is at or after its
 * start — so the frame is the cue's time rounded UP, where the canvas bake
 * (`captionLineFrame`) rounds to nearest. Held to the clip's own frames.
 *
 * Measured on the bundled ffmpeg (macOS 4.1.5) through buildRenderPlan's
 * `ass=` burn, 2026-10-16: 80 cues at 24, 25, 30 and 60 fps, each first
 * drawn on ceil(cue ms × fps / 1000) and none elsewhere — a cue at 2.97 s
 * first shows on frame 90 (3.000 s) at 30 fps, where rounding says 89; one
 * exactly on a frame's time (3.00 s and 4.00 s at every rate) shows on that
 * frame. So a line starting between half a frame and a frame before a cut
 * is drawn first in the shot AFTER it on this route, and §5.2 rule 4 asks
 * that shot.
 */
export function libassLineFrame(whole: Timed, fps: number, ms: number, end?: Frames): number {
  const clip = captionPart(whole, end)
  /*
   * A retimed clip (Round 5, item 2): buildTimelineCaptions cues its words at
   * `captionFrameAt`'s frame, written as that frame's own time, which libass
   * draws on that frame (the ceil rule below, for any rate under 100 fps).
   */
  if (captionRetimed(clip)) return onClip(clip, captionFrameAt(whole, ms, fps, end))
  // buildTimelineCaptions' own offset, the same expression, so the cue's ms is the one buildAss writes.
  const offsetMs = captionWindowMs(clip, fps).startMs - framesToSeconds(clip.start, fps) * 1000
  const at = Math.ceil((assTimeMs(ms - offsetMs) * fps) / 1000 - 1e-6)
  return Math.min(Math.max(at, clip.start), clip.start + clip.duration - 1)
}

/** A frame held to the clip's own frames; a hold's (null) is its first. */
function onClip(clip: Pick<Clip, 'start' | 'duration'>, frame: Frames | null): number {
  return Math.min(Math.max(frame ?? clip.start, clip.start), clip.start + clip.duration - 1)
}

/**
 * The export route that draws the captions, the whole track's: the canvas
 * bake for a look libass cannot express, for caption looks in turn or for
 * words in a shaped script, libass for the rest (graphics/fromTimeline.ts `captionRoute`). The two show
 * a line from different frames when it starts part-way through one
 * (`libassLineFrame`, `captionLineFrame`).
 */
export type CaptionRoute = 'libass' | 'canvas'

/** The project frame `route` first shows a line starting at source `ms` on. */
export function routeLineFrame(route: CaptionRoute, clip: Timed, fps: number, ms: number, end?: Frames): number {
  return route === 'libass' ? libassLineFrame(clip, fps, ms, end) : captionLineFrame(clip, fps, ms, end)
}

/**
 * Rule 4 of §5.2 on the caption clock: a line takes the shot where it STARTS
 * — the third at the frame `route` first shows its first shown word on, so
 * the preview asks as the export's route will draw it. Null with no lookup
 * (Smart placement off) or no word shown: the style's own.
 */
export function lineThird(
  lookup: ThirdLookup | null | undefined,
  clip: Timed,
  fps: number,
  group: readonly Word[],
  route: CaptionRoute,
  end?: Frames
): Third | null {
  if (!lookup || clip.hold) return null
  // The words the clip plays (`captionPlayedWindowMs`: today's window at normal speed), as the routes show them.
  const { startMs, endMs } = captionPlayedWindowMs(clip, fps, end)
  const first = group.find((w) => w.endMs > startMs && w.startMs < endMs) ?? null
  return first ? lookup(routeLineFrame(route, clip, fps, first.startMs, end)) : null
}
