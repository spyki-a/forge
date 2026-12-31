import type { Project, Clip, CropRect, MediaAsset, ParallaxBake, Track } from '../timeline'
import {
  assetById,
  clipsOnTrack,
  clipEnd,
  framesToSeconds,
  isNeutralEq,
  projectDuration
} from '../timeline'
import { escapeFilterPath } from '../captions/timeline'
import { CONCAT_RATE } from '../captions/bake'
import { canSteady, steadyFilter, type SteadyPlan } from './steady'
import { lumaAlphaExpression, transitionById, type TransitionDef } from '../transitions/registry'
// Geometry shared with the preview, so what is on screen and what is exported
// cannot drift apart.
import { hasPath, pathExpression } from './path'
import { hasKeys, keyframeExpression, loneKey } from './keyframes'
import { curvesFilter } from './colourCurve'
import { whiteBalanceFilter } from './whiteBalance'
import { chromakeyFilter, despillFilter, saneKey } from './chromaKey'
import { isFullFrameMask, isMaskAnimated, isWholeFrameShape, maskExpression } from './mask'
import { effectiveCrop, evenDown, safeCrop, scaleCrop, type Size } from './crop'
import { flatSumExpression, type FlatSum } from '../reframe/expression'
import { followKeys } from '../reframe/keys'
import { atempoChain, clipRamp, clipSpeed, frameInFile, rampRate, rampVideoFilter, sourceFramesFor, speedVideoFilter } from './speed'
import { audioFadeFilters, fadesWithNeighbours, jumpFadeFilters } from './audioFade'
import { duckFilter } from './duck'
import { voiceFilters } from './voice'
import { audioRole, clampGain, clipsHeard, isAudible, onlyPropsHeard, type AudioRole } from './audibility'
import { isLoudnessTarget, loudnessFilters, MIX_METER } from './loudness'
import { filterNumber } from './filterNumber'
import { castLeaves, fades, shadowFilters, shadowOf } from './shadow'
import { extOf } from '../media'
import { drawsItself } from '../edit/recipes'
import { isLocalAbsolutePath, NOT_A_LOCAL_FILE } from '../localPath'
import {
  DEFAULT_SHAKE_DECAY,
  DEFAULT_SHAKE_HZ,
  MOVES,
  anchoredAmount,
  clampAmount,
  moveExpressions,
  planeAmount
} from './motion'

import {
  DEFAULT_ENCODE,
  containerFor,
  encoderArgs,
  type EncodeSpec,
  type SpeedPreset
} from './encode'
import type { FrameRange } from './exportShape'

export { DEFAULT_SHAKE_DECAY, DEFAULT_SHAKE_HZ, PARALLAX_FLOOR, anchoredAmount, planeAmount } from './motion'

const SPEED_PRESETS: SpeedPreset[] = ['veryfast', 'faster', 'fast', 'medium', 'slow']

/**
 * The encode a request asks for. The old `crf`/`preset` pair is the spec this
 * app always used, so a request without `encode` renders byte-for-byte the
 * arguments it did before.
 */
export function encodeSpecFor(request: Pick<RenderRequest, 'encode' | 'crf' | 'preset'>): EncodeSpec {
  if (request.encode) return request.encode
  const preset = SPEED_PRESETS.includes(request.preset as SpeedPreset)
    ? (request.preset as SpeedPreset)
    : DEFAULT_ENCODE.preset
  return {
    ...DEFAULT_ENCODE,
    quality: { mode: 'crf', crf: request.crf ?? 20 },
    preset
  }
}

/**
 * Compiles a Timeline IR into an ffmpeg invocation.
 *
 * Pure: no fs, no spawn, no electron. Everything here is unit-testable by
 * asserting on the argv, which matters because a wrong filter graph is otherwise
 * only discoverable by rendering and watching the result.
 *
 * Composition strategy: every clip is laid onto a generated base canvas at its
 * own timeline offset, rather than concatenated. Concat is cheaper for a single
 * contiguous track but cannot express gaps, overlaps or layering — and all three
 * are ordinary once there is more than one track. One mechanism handles the lot.
 */

/** Where a film's pictures end, in the seconds `-ss` counts in. */
export interface FilmEnd {
  /** When its last picture begins. A recording of a still screen shows that one for seconds. */
  last: number
  /** Where to open the film for its last pictures, when that is earlier: a trimmed one goes on in the file behind them, and a seek may land there. */
  open?: number
  /** For a film with no index: where to open it for a clip near its end. It is on a key frame a little before the last picture. */
  key?: number
  /** The stretches in which nothing new came, where a clip of this export begins or may be begun again by a part of it. */
  stills?: readonly Still[]
}

/** A stretch of a film with no new picture in it, in the seconds `-ss` counts in. */
export interface Still {
  /** When the picture that is on in it began. */
  on: number
  /** When the next one begins. */
  next: number
  /** Where the film is opened at the latest to have it: a seek may land on the key frame behind the stretch already (`stillsAt`, main/ffmpeg/probe.ts). */
  open: number
}

export interface RenderRequest {
  project: Project
  outputPath: string
  /** Overrides the project canvas, e.g. to render a 9:16 version of a 16:9 edit. */
  canvas?: { width: number; height: number }
  /** Burned-in captions: an .ass file written before the render starts. */
  subtitlesPath?: string
  /**
   * Styled captions, baked to pictures before the render starts.
   *
   * Only the band of the frame the captions touch, replayed through the concat
   * demuxer: a still caption is one file held for as long as it is on screen.
   * This is the alternative to `subtitlesPath` for looks libass cannot draw,
   * caption looks in turn, or a track whose words hold a shaped script (`captionRoute`, docs/CLIPS.md
   * §16.66 (a)) — and it stays inside the single pass, which the frame server
   * did not.
   */
  captionOverlay?: { listPath: string; y: number; height: number }
  /** Directory libass searches for the fonts a style names. */
  fontsDir?: string
  /** Resolves a transition's mask path, relative to the assets root. */
  resolveAsset?: (relativePath: string) => string
  /** Extra transitions beyond the built-ins, e.g. mask wipes from the catalog. */
  extraTransitions?: TransitionDef[]
  /**
   * Codec, quality, audio bitrate and container — see render/encode.ts.
   *
   * Absent means the export this app always made: H.264 at `crf`/`preset`
   * (CRF 20, medium), AAC 192k, MP4. `crf` and `preset` stay for exactly that
   * case and are ignored when `encode` is given.
   */
  encode?: EncodeSpec
  /**
   * How much larger the running ffmpeg measures a chroma-key distance than the
   * model does — 1 on the macOS build, √2 on the Windows one. Probed by the
   * main process (render/keyScale.ts); render/chromaKey.ts has the finding.
   */
  keyScale?: number
  /**
   * How each steady clip is steadied, by clip id: vidstab with the motion file
   * the main process analysed (render/steady.ts), or deshake. A steady clip
   * missing from this is steadied with deshake, which needs nothing.
   */
  steady?: Record<string, SteadyPlan>
  crf?: number
  preset?: string
  /**
   * Only frames `[start, end)` of the edit. The graph runs to `end` with every
   * clip wholly outside dropped, then the output is trimmed from `start` — so
   * what comes out is exactly that slice of the full render, not a re-edit.
   */
  range?: FrameRange
  /**
   * The name a filter opens a file by, keyed by the file's absolute path as
   * given: a look's (`lut3d`) or the caption file's (`ass`). Made by the main
   * process only (main/render/filterNames.ts), for a path with a letter
   * outside printable ASCII, which the 2018 Windows build's filters cannot
   * open: a name relative to the export's working folder. The path is still
   * checked first (`localInput`); a path missing from the map goes as it is.
   */
  filterNames?: Readonly<Record<string, string>>
  /**
   * Whether a still is a PNG with a palette that has clear entries, by asset
   * id. Read from the file's header by the main process only
   * (main/render/stillFacts.ts), whatever the file is called. A still missing
   * from this is judged by its name (`keepClearParts`).
   */
  clearPalette?: Readonly<Record<string, boolean>>
  /**
   * Where each film's pictures end, by asset id. Read from the files by the
   * main process only (main/render/filmFacts.ts). A film missing from this is
   * taken to have a picture where every clip of it begins, and none it can be
   * sure of where one ends.
   */
  filmEnds?: Readonly<Record<string, FilmEnd>>
  /**
   * The one gain, in dB, that puts the finished mix on the project's loudness,
   * or null when there was nothing in it to measure. Found by the main process
   * only (main/render/mixLoudness.ts). Left out, the mix was not measured and
   * `loudnorm` does it in a single pass (`loudnessFilters`), but for one in
   * which only props' sounds are heard (`RenderPlan.onlyProps`), which is then
   * left as it is.
   */
  mixGain?: number | null
  /**
   * Half of an export that main makes in parts (render/parts.ts,
   * main/render/exportParts.ts), and nothing the page asks for: the picture of
   * `range` with no sound, or the whole export's sound with no picture. Each
   * is what the export in one go has, to the pixel and to the sample; left
   * out, nothing here is any different.
   */
  only?: 'picture' | 'sound'
}

/** What main read of this still, or undefined when it has no answer. */
function clearPaletteFact(request: Pick<RenderRequest, 'clearPalette'>, assetId: string): boolean | undefined {
  const facts = request.clearPalette
  return facts && Object.prototype.hasOwnProperty.call(facts, assetId) ? facts[assetId] : undefined
}

/** The name a filter opens `path` by: its entry in the request's map, or the path itself. */
function filterName(request: Pick<RenderRequest, 'filterNames'>, path: string): string {
  const names = request.filterNames
  return names && Object.prototype.hasOwnProperty.call(names, path) ? names[path] : path
}

export interface RenderPlan {
  args: string[]
  durationFrames: number
  clips: { clip: Clip; asset: MediaAsset; inputIndex: number }[]
  /** All that is heard in it are props' sounds (audibility.ts `onlyPropsHeard`): made louder only as far as nothing squashes them. */
  onlyProps: boolean
  /**
   * The run that hears this export's finished mix and prints how loud it is
   * (`MIX_METER`), writing no file; null when loudness is off or nothing is
   * heard. Its graph IS this plan's sound: the same lines, the marked range's
   * trim and `mixGain` with them, so the two cannot come apart. Its inputs are
   * the heard clips' alone, and nothing of the picture is in it.
   */
  measure: string[] | null
}

export class RenderError extends Error {}

/**
 * A file the export reads, checked where it is handed to ffmpeg: a local path
 * of this computer's shape, never a share or an address (security review B5;
 * shared/localPath.ts). The loader already marks such a file missing, and an
 * export with a missing file is refused before it starts; this is the second
 * lock, for a project that did not come through the loader.
 */
export function localInput(path: unknown): string {
  if (!isLocalAbsolutePath(path)) throw new RenderError(NOT_A_LOCAL_FILE)
  return path
}

/**
 * A still's input: its own options (`-loop 1`, its length, its rate), then
 * the file. A GIF goes through image2 with the gif decoder named (Round 2
 * item 1): the gif demuxer has no `-loop` and refuses the export with
 * "Option loop not found.", while image2 hands the decoder the whole file and
 * the decoder gives its FIRST picture, held for the clip as any still is
 * (measured on the Mac's build: a pink-then-blue GIF gives 60 pink frames for
 * 2 s at 30). Never the animation: no `ignore_loop`, no `stream_loop`. A
 * frame rate is added when the site gives none, so the held frames are the
 * export's own rate, not image2's 25. `-pattern_type none`: image2 reads a
 * path as a numbered pattern, so a GIF under '100% wedding' was refused
 * ("Could find no file with path ...", measured); png, jpeg and webp stills
 * are probed to their *_pipe demuxers and never met it. Every other still gets exactly today's
 * arguments. `-f image2`, input `-c:v` and image2's `-loop` all long predate
 * the 2018-12-17 Windows floor; tests/integration/importGif.int.test.ts runs
 * it on that build.
 */
export function stillInputArgs(path: string, options: readonly string[], fps: number): string[] {
  if (extOf(path) !== 'gif') return [...options, '-i', path]
  const rate = options.includes('-framerate') ? [] : ['-framerate', String(fps)]
  return ['-f', 'image2', '-pattern_type', 'none', '-c:v', 'gif', ...options, ...rate, '-i', path]
}

/** Even dimensions — H.264 chroma subsampling requires it. */
function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

/**
 * How a picture within 1 % of its box's shape is fitted: filled, not padded.
 *
 * A crop to the frame's shape is never exactly that shape — it is rounded to
 * even pixels, so a 4:5 photo reframed for 9:16 is 758 × 1350 (0.5615 against
 * 0.5625) — and `contain` padded the difference: a two-pixel black column down
 * the right of every such shot, measured on the spine@2 render check. Filling
 * loses under 1 % of the picture at its edges instead of drawing a line. A real
 * mismatch (a landscape clip in a portrait frame) is still letterboxed.
 */
export const NEAR_SHAPE = 0.01

export function fitFor(box: { width: number; height: number; fit: 'contain' | 'cover' }, stream: Size | null): 'contain' | 'cover' {
  if (box.fit === 'cover' || !stream || stream.width <= 0 || stream.height <= 0) return box.fit
  const off = Math.abs(stream.width / stream.height / (box.width / box.height) - 1)
  return off > 0 && off < NEAR_SHAPE ? 'cover' : 'contain'
}

/**
 * One clone of a clip's last source frame, ahead of a retime that slows it
 * (`retimeFilter`), so the retime's `fps=` shows that frame on every slot it
 * covers on both builds.
 *
 * The 2018 build's `setpts` has no activate callback (it gained one, with
 * `eval_pts` on the EOF's own pts, by n4.4: setpts.c, read at f22fcd4 and
 * n4.4). So its EOF goes on through avfilter.c's default forwarding
 * (`guess_status_pts`) with the pts it came in with: the source's time, not
 * the re-timed one. The retime's `fps=` drops its last buffered frame once
 * the EOF's pts is at or before its next slot (vf_fps.c `write_frame`, the
 * same at both). On a slowed clip the EOF arrived early, so the last source
 * frame never came out, and its slots (about 1/speed of them) showed the
 * canvas. Windows CI run 38919769393 had the last two frames black on a 0.5×
 * clip and on a 1 → 0.5 ramp (reframe.int's p0-half and ramp rows).
 *
 * The clone is `tpad`'s, at the EOF's own pts on the source's clock
 * (vf_tpad.c: `s->pts += pts`). `setpts` re-times it as a frame, so it lands
 * where n4.4's re-timed EOF does, and the last real frame fills every slot
 * up to it on both builds. The clone itself goes at 2018's early EOF, and on
 * n4.4 it fills a few slots past the clip's end. reframe.int's 2018-EOF rows
 * measured all of this on the Mac, with the 2018 EOF emulated by a setpts
 * that does not re-time it:
 * - without the clone, the same two frames were black;
 * - with it, every frame was the plain render's;
 * - the clone in the plain render was framemd5-identical to the render
 *   without it.
 *
 * A speed-up needs nothing: there the 2018 EOF comes later than the re-timed
 * end, and `fps=` already holds the last frame past it. Smooth slow motion's
 * `minterpolate` has no `fps=`, and is not measured with the clone.
 */
export const RETIME_TAIL = 'tpad=stop_mode=clone:stop=1'

/**
 * The same behind a ramp's `setpts`. Of a slide show or a recorded still screen
 * one picture may fall inside a clip, and the ramp's clock ends where it
 * begins: `fps` then hands on nothing, and a two-up of it ended the export.
 * Two, because one is not always enough for a two-up.
 */
const RAMP_TAIL = 'tpad=stop_mode=clone:stop=2'

/**
 * A clip's picture, re-timed: its ramp when it has one (one `setpts` over the
 * footage it plays, render/speed.ts), otherwise its constant speed — behind
 * `RETIME_TAIL` when it slows (its average rate under 1) and ends in `fps=`.
 *
 * `pictured`: whether the clip is sure to have a picture, because the export
 * knows where its film's end (`openFilm`). When it is not, nothing repeats one
 * here: `tpad` with nothing to repeat ends the whole export, and the overlay
 * holds the last frame (`holdsLast`).
 */
export function retimeFilter(clip: Pick<Clip, 'ramp' | 'speed' | 'duration' | 'smoothSlow'>, fps: number, pictured?: boolean): string | null {
  const ramp = clipRamp(clip)
  const rate = ramp ? rampRate(ramp.from, ramp.to) : clipSpeed(clip)
  const retime = ramp
    ? rampVideoFilter(ramp.from, ramp.to, (clip.duration * rate) / fps, fps)
    : speedVideoFilter(rate, fps, clip.smoothSlow)
  // speedVideoFilter's own test for minterpolate, which takes the place of fps=.
  const smooth = !ramp && Boolean(clip.smoothSlow) && rate < 1
  if (!retime || smooth || pictured === false) return retime
  const end = `,fps=${fps}`
  const held = pictured && retime.includes('STARTT') && retime.endsWith(end) ? `${retime.slice(0, -end.length)},${RAMP_TAIL}${end}` : retime
  return rate < 1 ? `${RETIME_TAIL},${held}` : held
}

/**
 * A FOLLOWED clip's retime — the render's and the moments' pull's: a ramp's
 * `setpts` on the seek's clock, `T`, not `T-STARTT`; anything else as
 * `retimeFilter` writes it.
 *
 * `rampVideoFilter` measures source time from STARTT, the first frame kept
 * after the `-ss` seek, which is up to a source frame past the in-point when
 * the seek falls between frames. The followed crop's keys put each cut where
 * the ramp maps its time from the IN-POINT (reframe/keys.ts `exportFrameAt`,
 * as the preview's `rampSourceAt` does), so from STARTT every cut's frame
 * moved: measured through this chain's head with every source frame a cut,
 * a VFR file at in-point 7 had 721 of 721 cuts off (ramp 1→0.5) and 662 of
 * 1012 (0.25→4), by up to 5 frames, and 29.97 footage 5–10 of about a
 * thousand. After `-ss`, T is already seek-relative, and on it the same rows
 * were 0 off on VFR, 29.97, 30 and 60 fps sources, at in-points 0 and 7. The
 * first frame then maps past 0 when the seek missed a frame, and the
 * followed clock after it (`followClock`) starts the grid at slot 0 anyway.
 * An unfollowed ramp keeps `T-STARTT` (speed.ts, its own render checks).
 */
export function followedRetime(
  clip: Pick<Clip, 'ramp' | 'speed' | 'duration' | 'smoothSlow'>,
  fps: number,
  follow: CropFollow | null | undefined,
  pictured?: boolean
): string | null {
  const retime = retimeFilter(clip, fps, pictured)
  if (!retime || !clipRamp(clip) || !followMoves(follow)) return retime
  // One site, or the ramp's shape changed under this: say so rather than leave a crop on the wrong clock.
  const anchor = '*(T-STARTT)/'
  const sites = retime.split(anchor).length - 1
  if (sites === 0 && !retime.includes('STARTT')) return retime // a flat ramp is a constant speed
  if (sites !== 1) throw new Error(`A followed ramp's setpts is not the shape it is rewritten from: ${retime}`)
  return retime.replace(anchor, '*T/')
}

function fitFilter(width: number, height: number, mode: 'contain' | 'cover' = 'contain'): string {
  if (mode === 'cover') {
    // Fill the box and cut the overflow. `increase` then crop is the standard
    // pair; scaling to the box directly would squash the picture instead.
    return (
      `scale=${width}:${height}:force_original_aspect_ratio=increase,` +
      `crop=${width}:${height}`
    )
  }
  return (
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black@0`
  )
}


/** Does this clip draw its photo's depth planes when they are there (a depth move, an anchored shake, half of a text-behind pair)? */
export function wantsPlanes(clip: Clip): boolean {
  const motion = clip.motion
  return (
    motion?.kind === 'parallax' ||
    (motion?.kind === 'shake' && motion.anchor === 'subject') ||
    // A clip drawing only part of its bake needs the planes whatever it is doing.
    clip.planes !== undefined
  )
}

/**
 * Is this clip actually going to render as parallax?
 *
 * A bake that failed to separate, or that never happened, is not an error — the
 * clip falls back to the same move as an ordinary still. Keeping that decision
 * in one predicate means the input loop and the filter loop cannot disagree
 * about how many inputs a clip consumes, which would corrupt every index after
 * it.
 */
export function parallaxBakeFor(project: Project, clip: Clip): ParallaxBake | null {
  if (!wantsPlanes(clip)) return null
  const bake = project.parallax?.[clip.assetId]
  if (!bake || !bake.separated || bake.layers.length < 2) return null
  return bake
}

/**
 * The planes a clip actually draws.
 *
 * `front` is the subject cutout — the last plane, and only when the bake has a
 * real matte rather than a depth band, because half a depth gradient is not a
 * person and putting text behind it would look like a mistake.
 */
export function planesFor(clip: Clip, bake: ParallaxBake): ParallaxBake['layers'] {
  if (clip.planes === 'front') return bake.layers.slice(-1)
  if (clip.planes === 'background') return bake.layers.slice(0, -1)
  return bake.layers
}

/**
 * How much of the move a given plane gets.
 *
 * Parallax drives the near plane hardest, so the world separates as the camera
 * travels. An anchored shake is the exact inverse: the subject is nailed down
 * and the scene takes the hit, which reads as force applied to the world rather
 * than to the camera.
 */
export function planeShare(motion: Clip['motion'], amount: number, depth: number): number {
  return motion?.kind === 'shake' ? anchoredAmount(amount, depth) : planeAmount(amount, depth)
}

/**
 * Where an input is opened, in seconds. The file's own start is not asked for:
 * it is where ffmpeg starts anyway.
 *
 * Asked for, a seek to 0 lands on an AAC sound's second packet and loses the
 * silent one the encoder put before the sound. Measured on an M4A and on a
 * video with no B-frames, as many phones write them: the export began with
 * 10 ms of silence on the Mac, and the 2018 Windows build threw the first
 * 21 ms away and played all the rest that much early. Not asked for, both have
 * the sound from its first sample, and the pictures are the same to the byte.
 *
 * What the seek also did is count `-t` from the file's start. Without one it
 * counts from the stream's first frame, so a sound that begins half a second
 * into its film ran half a second past its clip: `trimOpened` ends it. The
 * picture needs nothing, a clip is shown for its own frames only.
 */
function openedAt(at: number): string[] {
  return Number(at.toFixed(6)) > 0 ? ['-ss', at.toFixed(6)] : []
}

/**
 * A sound clip's input: `duration × speed` of its file from its in-point,
 * opened `runUp` seconds early (`soundRunUp`). A film's is `openFilm`.
 */
export function soundInputArgs(clip: Clip, asset: Pick<MediaAsset, 'path'>, fps: number, runUp = 0): string[] {
  return [
    ...openedAt(framesToSeconds(clip.inPoint, fps) - runUp),
    '-t', (framesToSeconds(sourceFramesFor(clip), fps) + runUp).toFixed(6),
    '-i', localInput(asset.path)
  ]
}

/**
 * How much earlier than its in-point a sound file is opened, in seconds, for
 * a clip that starts inside it. Its chain takes it off again (`atrim`).
 *
 * A compressed sound's packets lean on the ones before them, and a seek in a
 * sound file lands on the very packet asked for: the decoder starts with
 * nothing to lean on. Measured on both routes of a cut: an MP3's first 25 to
 * 40 ms were silent (74 ms wrong at 64 kbit/s, 106 at 32), an AAC file's first
 * 12 to 26 ms faded in, and a WAV's or a FLAC's were right. So a song split in
 * two had a hole at the split, in the export and not in the preview. With 0.1 s
 * all but the 32 kbit/s MP3 came out as the whole file has them, with 0.2 s
 * every one. And 0.2 s is a whole number of samples at every rate a file or a
 * project has: 0.05 s is not at 22,050 Hz, and put the clip a sample off.
 *
 * A film's own sound has half of it: `openFilm`.
 */
const SOUND_RUN_UP_SECONDS = 0.2

function soundRunUp(clip: Pick<Clip, 'inPoint'>, fps: number): number {
  return Math.min(SOUND_RUN_UP_SECONDS, framesToSeconds(clip.inPoint, fps))
}

/** How much earlier than its in-point a film is opened (`openFilm`). */
const FILM_RUN_UP_SECONDS = 0.1

/** Films with no index of their key frames. */
export const NO_KEY_FRAME_INDEX: ReadonlySet<string> = new Set(['ts', 'mpg', 'mpeg'])

/** What a browser records a window or a call to: its picture changes size when the window does. */
export const MAY_CHANGE_SIZE: ReadonlySet<string> = new Set(['webm', 'mkv'])

/**
 * A film opened for a clip: its input, and what the chain of its picture
 * begins with. For everything that reads a clip's frames: the export, the
 * analysis of a steady clip (main/render/steady.ts), the frames under a moment
 * (momentFrames.ts) and the reframe check's (reframe/exit.ts). Read two ways,
 * the motion found is for other pictures than the ones it is applied to.
 *
 * It is opened a tenth of a second before its in-point, for its sound. That is
 * read from the picture's key frame, which is nearly always further back than
 * this; from a cut on the key frame itself an AAC's first 12 ms came in soft
 * and an MP3's first 40 not at all, in a phone's film at one cut in thirty, in
 * one that is all key frames at every cut. In an MKV or a WebM it was 15 ms of
 * even an uncoded sound, 40 of an MP3 and more than 60 of an Opus, from a cut
 * on the key frame or the frame after it.
 *
 * `picture` gives the picture back the clock it had, as ffmpeg makes it after
 * a seek: each time less the cut's, in whole ticks (the two places are rounded
 * each by itself, or a time came out a tick away and one export in 25 had
 * another frame somewhere), then a `trim` from 0 for the clip's length,
 * counted from the first frame that is left. That ends the input, whose own
 * `-t` is left out: it counts from the first frame there was. In a film of few
 * frames, a slideshow or a recording of a still screen, it ended before the
 * next one came, the clip's last frames were black, and a slowed clip with no
 * frame at all ended the export. ffmpeg stops reading at the `trim` as it does
 * at a `-t`: 30 cuts of a 1080p film took the same time and memory with both
 * (measured on the Mac).
 *
 * The frames are the ones of a film opened at the cut, but for one coded with
 * open groups of pictures (x265's own default): opened up to four frames ahead
 * of a key frame, that one began on the key frame, its picture early by as
 * many for the whole clip. From here it does so at 2 cuts in 90, not at 8.
 *
 * Not a film with no index: a seek in one lands on the next key frame, and
 * from an earlier place that was another picture.
 *
 * And a film whose picture may change size part way: ffmpeg builds the whole
 * graph anew at such a change, every clip's sound with it. What had been
 * played by then was written a second time as silence, and the picture went
 * black or came two frames late. `-reinit_filter:v 0` keeps the graph as it
 * is, and `scale` brings every later frame to the size of the first: without
 * it a crop or Steady read past the smaller frame's edge, and smooth slow
 * motion ended the export. One that also changed its SHAPE is stretched to the
 * old one. A film of any other kind is left as it was: 20 characters more on
 * the command line for every cut, which Windows ends at 32,767.
 *
 * `end` is where its pictures end, when main has read it. A clip that runs on
 * behind the last one goes on with it to its cut, as in the preview: a file is
 * as long as its longest stream, which is often the sound, and a recorded
 * screen has no new picture for seconds. Such a clip was black from there on;
 * cut behind it altogether it had no picture, and slowed or held it ended the
 * export (`tpad` with nothing to repeat crashes). The picture is repeated HERE,
 * in front of all that is made of it, so a dissolve, a key and a speed run on.
 *
 * It is the last one that COMES, not the last there is: in a film of open
 * groups of pictures the decoder keeps back a few when it is opened near the
 * end. So every picture from the key frame on is handed on
 * (`-noaccurate_seek`), which leaves one to repeat, and the `trim` takes off
 * what lies before the cut. A clip's sound is opened by itself, as if nothing
 * were known of that (`filmSounds`).
 *
 * A clip cut in the middle of a still stretch (a recorded screen on which
 * nothing moved) has the picture that is on at its cut too (`fromStill`).
 * Without it, it began with the next one, seconds early.
 *
 * A film with no index is opened on a key frame a little before its last
 * picture (`FilmEnd.key`) by a clip cut after that one: there is none to land on.
 *
 * The 2018 build's `setpts` leaves the end of a stream where it was
 * (`RETIME_TAIL`): there a clip whose film's end is not known holds its last
 * frame longer, by the run-up. Emulated, not run.
 */
export function openFilm(
  clip: Pick<Clip, 'inPoint' | 'speed' | 'duration' | 'ramp' | 'hold' | 'smoothSlow'>,
  asset: Pick<MediaAsset, 'path'>,
  fps: number,
  sourceFrames = sourceFramesFor(clip),
  end?: FilmEnd
): { input: string[]; picture: string[]; runUp: number } {
  const kind = extOf(asset.path)
  const resizes = MAY_CHANGE_SIZE.has(kind)
  const cut = framesToSeconds(clip.inPoint, fps)
  const length = framesToSeconds(sourceFrames, fps)
  const runsOut = end !== undefined && runsPast(end, cut + length)
  // The picture that is on at the cut. A millisecond early for the last one: its time is rounded in the file, and once more here.
  const shown = runsOut ? Math.min(cut, Math.max(0, end.last - 0.001)) : cut
  const unindexed = NO_KEY_FRAME_INDEX.has(kind)
  const onKey = unindexed && end?.key !== undefined && shown > end.key ? Math.max(0, end.key - 0.001) : null
  const still = stillAt(cut, end)
  const from = onKey ?? (unindexed ? cut : Math.max(0, Math.min(still?.open ?? shown, end?.open ?? shown) - FILM_RUN_UP_SECONDS))
  const runUp = cut - from
  return {
    input: [
      ...(resizes ? ['-reinit_filter:v', '0'] : []),
      ...(runsOut && from > 0 && !unindexed ? ['-noaccurate_seek'] : []),
      ...openedAt(from),
      ...(runUp > 0 ? [] : ['-t', length.toFixed(6)]),
      '-i', localInput(asset.path)
    ],
    picture: [
      ...(resizes ? ['scale'] : []),
      ...(runUp > 0 ? [`setpts=PTS-${ticks(shown)}+${ticks(from)}`] : []),
      ...(still ? fromStill(still, cut) : []),
      // Smoothing draws nothing at all out of a single picture, and there may be no other in the whole clip.
      ...(still && clip.smoothSlow ? [`fps=${fps}`] : []),
      ...(runsOut ? goOn(end.last - shown, length) : []),
      ...(runUp > 0 || runsOut ? [`trim=start=0:duration=${length.toFixed(6)}`] : [])
    ],
    runUp
  }
}

/** Whether what a film is asked for, to this second of it, goes past the beginning of its last picture. */
const runsPast = (end: FilmEnd, to: number): boolean => to > end.last + 0.001

/** The still stretch a clip cut here begins in. In that behind the last picture there is no next one, and `openFilm` does it by itself. */
const stillAt = (cut: number, end: FilmEnd | undefined): Still | undefined => end?.stills?.find(({ on, next }) => on <= cut && cut < next)

/** The picture that was on at the cut, come at the cut; those before it are left out. Behind the `setpts` that counts from the cut. */
const fromStill = ({ on }: Still, cut: number): string[] => [`select='gte(t,${(on - cut - 0.001).toFixed(6)})'`, `setpts='max(PTS,0)'`]

/**
 * A stream's last picture, which comes at `last`, repeated to `to`, and half a
 * second more for those a decoder keeps back. The `trim` behind it has the last
 * word. `tpad` repeats at the stream's own rate, and a browser's recording says
 * a thousand a second: 15 s of one took 101 s to draw. So of the repeated ones
 * it is one in 15 ms, which took 9.5 s; every picture of the film's own passes.
 *
 * A tenth more than is asked for: at 30 a second an MKV's clock of thousandths
 * puts each repeated one 33 ms behind the one before and not 33.3, and a fade at
 * the end of two minutes of it stopped half way.
 */
const goOn = (last: number, to: number): string[] => [
  `tpad=stop_mode=clone:stop_duration=${((to - last) * 1.1 + 0.5).toFixed(6)}`,
  `select='lte(t,${(last + 0.002).toFixed(6)})+gte(t-prev_selected_t,0.015)'`
]

/** Where a film's pictures end, for whoever opens it with `openFilm`. A printed one holds its last by itself (`buildRenderPlan`). */
export const endOf = (asset: MediaAsset, ends: RenderRequest['filmEnds']): FilmEnd | undefined =>
  asset.kind === 'video' && !asset.cutout?.film ? ends?.[asset.id] : undefined

/** Whether a clip runs on behind its film's last picture, or may do so because main could not say. */
export const usesUp = (clip: Clip, fps: number, end: FilmEnd | undefined): boolean =>
  end === undefined || runsPast(end, framesToSeconds(clip.inPoint + sourceFramesFor(clip), fps))

/**
 * Whether the last picture of a film's clip is held to its cut (`atItsEnd`).
 * That of one that is re-timed too: its last frame or its last few can go
 * missing where the end of a stream is not (the 2018 build). And of an AVI's:
 * its clock ticks once a picture, and at another rate than the project's one
 * clip in three lost its last frame or two.
 */
export const holdsLast = (clip: Clip, asset: Pick<MediaAsset, 'path'>, fps: number, end: FilmEnd | undefined): boolean =>
  usesUp(clip, fps, end) || Boolean(clipRamp(clip)) || clipSpeed(clip) !== 1 || extOf(asset.path) === 'avi'

/**
 * For a film with no index, used from its first frame, whose picture and sound
 * are both in the export: each is an input of its own. Of such a file ffmpeg
 * takes the beginning to be where the first stream begins that is READ, so the
 * two would have two beginnings: with a sound that comes in 0.4 s late, every
 * beep was heard 0.4 s early. Told any other place on the clock it leaves the
 * file's own beginning, and a millionth of a second is less than a tick.
 */
const ownBeginning = (path: string, input: readonly string[]): string[] =>
  NO_KEY_FRAME_INDEX.has(extOf(path)) && !input.includes('-ss') ? ['-itsoffset', '0.000001'] : []

/** A time in whole ticks of the stream's own clock. The millionth more is for a half: ffmpeg rounds one up, and 2.3 s in an AVI's 25ths came out here as 57.49999999999999. */
const ticks = (at: number): string => `floor(${at.toFixed(6)}/TB+0.500001)`

/**
 * How many of a clip's first frames a part of an export that begins at `from`
 * need not make (`RenderRequest.only`).
 *
 * A marked range draws a clip it begins inside from the clip's own first
 * frame, and throws away what lies before it: a third of an exported frame's
 * work for each of 4K, an eighth for 1080p. For one range that is little. A
 * talk under posters is begun again by every part, and twenty parts read a 4K
 * one for longer than the export itself takes.
 *
 * So of a clip that only plays, a film as it was shot or a picture that stands
 * still, the front is left out, and the clock goes on as if it had not been.
 * Whole seconds: a second is a whole number of frames and of a file's own
 * ticks, so each picture keeps the time it had, to the tick, and falls on the
 * frame it fell on. Never inside its transition, which is made whole, and with
 * half a second to spare. Whatever counts from the clip's first frame, or
 * draws each frame out of the one before, is made whole as it always was: a
 * move, keys, a path, a ramp, another speed, Steady, a followed crop, a shape
 * of another clip's.
 */
export function leftOut(clip: Clip, asset: MediaAsset, from: number, fps: number): number {
  if (!Number.isInteger(fps)) return 0
  if (clip.motion || clip.keyframes || clip.path || clip.ramp || clip.hold || clip.steady || clip.follow || clipSpeed(clip) !== 1) return 0
  if (clip.matte || clip.matteOnly || clip.adjustment || clip.planes || asset.frames || asset.matte || asset.cutout) return 0
  if (asset.kind !== 'image' && (NO_KEY_FRAME_INDEX.has(extOf(asset.path)) || MAY_CHANGE_SIZE.has(extOf(asset.path)))) return 0
  // A wipe is a picture of its own, read beside the clip frame by frame.
  if (clip.transitionIn && !transitionById(clip.transitionIn.id)) return 0
  const into = from - clip.start - (clip.transitionIn?.durationFrames ?? 0) - fps / 2
  return Math.max(0, Math.floor(into / fps)) * fps
}

/**
 * A film opened for a clip whose first `left` frames are left out (`leftOut`),
 * on the clock `openFilm` gives it.
 *
 * `-noaccurate_seek` keeps what lies between the key frame and the place asked
 * for: in a film of few frames, a recording of a still screen, the picture
 * that is up there may have come seconds before, and the chain's `fps` holds
 * it; also one from before the clip's own first frame, where main found that
 * it is on (`fromStill`). The end is a little late, and not counted from the
 * first picture left as `openFilm`'s is: what is read past the clip is not
 * shown.
 */
function openLate(clip: Clip, asset: MediaAsset, fps: number, left: number, end?: FilmEnd): ReturnType<typeof openFilm> {
  const cut = framesToSeconds(clip.inPoint, fps)
  const to = cut + framesToSeconds(clip.duration, fps)
  const runUp = Math.min(FILM_RUN_UP_SECONDS, cut)
  const still = stillAt(cut, end)
  const place = cut - runUp + left / fps
  // At a place in a still stretch no later than the picture that is on there asks for.
  const waits = stillAt(cut + left / fps, end)
  // And of a film that runs out where `openFilm` opens it at the latest: of one of open groups another picture is the last one that comes, and the still picture changes where the part begins.
  const from = Math.max(0, Math.min(place, ...(waits ? [waits.open - FILM_RUN_UP_SECONDS] : []), ...(end?.open !== undefined ? [end.open - FILM_RUN_UP_SECONDS] : []), ...(end && runsPast(end, to) ? [end.last - 0.001 - FILM_RUN_UP_SECONDS] : [])))
  return {
    input: ['-itsoffset', String(Number((left / fps - (place - from)).toFixed(6))), '-noaccurate_seek', ...openedAt(from), '-i', localInput(asset.path)],
    picture: [`setpts=PTS-${ticks(cut)}+${ticks(cut - runUp)}`, ...(still ? fromStill(still, cut) : []), ...(end && runsPast(end, to) ? goOn(end.last - cut, to - cut) : []), `trim=start=0:end=${(framesToSeconds(clip.duration, fps) + 0.1).toFixed(6)}`],
    runUp
  }
}

/**
 * How long a photo is read for: its clip, and one picture more. ffmpeg reads a
 * still 25 times a second, and in a project of 60 the last of those was over
 * before the clip was: one photo in four ended in a black frame. Read at the
 * project's own rate a photo of 24 million pixels took twice as long.
 */
const stillFor = (frames: number, fps: number): string => (framesToSeconds(frames, fps) + 1 / 25).toFixed(6)

/**
 * Opens a clip whose front is left out on the time it is up. Told to the input
 * and not to `setpts`: that one, in the 2018 build, leaves the end of a stream
 * where it was, before its last picture, and `fps` then drops the last one or
 * two (emulated: a photo that ended inside a part went black there).
 */
const later = (left: number, fps: number): string[] => (left > 0 ? ['-itsoffset', String(left / fps)] : [])

/**
 * What a sound's opening left on it, taken off by the file's own clock: the
 * run-up in front, and what was read past the clip's end, by an input opened
 * without a seek (`openedAt`) or for a picture (`openFilm`). For a stream that
 * counts in the project's samples already.
 */
function trimOpened(clip: Clip, fps: number, runUp: number, sampleRate: number): string {
  const end = `end=${(runUp + framesToSeconds(sourceFramesFor(clip), fps)).toFixed(6)}`
  return runUp > 0 ? `atrim=start=${runUp.toFixed(6)}:${end},asetpts=PTS-${Math.round(runUp * sampleRate)}` : `atrim=${end}`
}

/**
 * What a PNG needs in front of a filter that would lose its clear parts:
 * `format=rgba`, or null when nothing in this clip's chain would.
 *
 * A PNG can be saved with a palette (pal8): 256 colours, one of them clear.
 * All of the app's own props are, and so are many logos. zoompan (Shake,
 * the camera moves, zoom keyframes) and tpad (a held frame) do not take pal8,
 * so ffmpeg converts in front of them by itself, and it picks a format with
 * no alpha: gbrp for zoompan, rgb24 for tpad. The clear part then comes out
 * as the colour hidden under it. Measured 2026-12-24 on lock.png over a blue
 * that reads 28,61,189: its clear corner exported as 75,104,112 with each of
 * them, an opaque square the preview does not show, and as 28,61,189 with
 * this in front (tests/integration/palettePng.int.test.ts).
 *
 * A held photo is held with `loop` since 2026-12-29, which keeps it (25,60,187
 * in the same corner). It is converted all the same, once, for its one picture.
 *
 * Only in front of those filters: every other step keeps the clear part, and
 * at the head of every PNG's chain this cost 12 % on a 4000x3000 opaque one
 * that does not move.
 *
 * And only for a picture that has such a palette. That is `clear`, which main
 * reads from the file's header (main/render/stillFacts.ts), because the name
 * does not say. ffmpeg goes by the content, so a palette PNG saved as logo.jpg
 * needs this too; and an opaque PNG that moves would pay for nothing. Timed
 * the same day on the Mac's ffmpeg, output 1080x1920: a 4000x3000 colour one
 * took about 30 % longer (7 to 9 ms a frame), a 1920x1080 grey one 7 to 8
 * times as long (18 to 25 ms a frame: 10 s with Shake went from 1.0 s to
 * 8.4 s), and a JPEG's Shake went from 2.6 s to 11.5 s.
 *
 * With no answer (a file main could not read, a plan built without main) it
 * goes by the name: a .png is converted, which is right for its clear part
 * and may only cost that time.
 */
function keepClearParts(asset: MediaAsset, converting: (string | null)[], clear: boolean | undefined): string | null {
  if (asset.kind !== 'image' || asset.frames || converting.every((filter) => filter === null)) return null
  // `extOf` reads the file's name, not its path, and ignores case.
  return (clear ?? extOf(asset.path) === 'png') ? 'format=rgba' : null
}

/**
 * Camera move across a still.
 *
 * zoompan, not an animated crop: crop evaluates its `w`/`h` expressions ONCE at
 * filter configuration, so only `x`/`y` can animate — a crop-based zoom fails
 * outright with "Error when evaluating the expression". zoompan is the filter
 * built for this and evaluates per output frame.
 *
 * A pan needs something to pan *into*, so `pan*` holds a constant zoom rather
 * than sitting at 1: at zoom 1 the margin `iw-iw/zoom` is zero and the move is
 * silently a no-op.
 */
function motionFilter(
  clip: Clip,
  asset: MediaAsset,
  durationFrames: number,
  fps: number,
  /** Set per plane when compositing parallax; otherwise the clip's own. */
  overrideAmount?: number,
  /** Plane dimensions differ from the source asset's working size. */
  overrideSize?: { width: number; height: number },
  canvas: { width: number; height: number } = { width: 1920, height: 1080 },
  /**
   * The amount the working size is chosen for, when it is not this move's
   * own: parallax planes each move by their own share but have to come out
   * the SAME size, or they stack misaligned — so every plane's size is chosen
   * for the clip's full amount, the most any plane needs.
   */
  sizeAmount?: number
): string | null {
  const motion = clip.motion
  if (!motion) return null

  const amount = clampAmount(overrideAmount ?? motion.amount)
  const frames = Math.max(2, Math.round(durationFrames))
  // `on` is the output frame index, which is what makes the move linear in time.
  // A split clip is a window onto one move, so it starts part-way in.
  const { progress, seconds } = moveExpressions(motion, durationFrames, fps)
  const a = amount.toFixed(4)

  /*
   * Run the move at the resolution the canvas will actually use, not the
   * source's.
   *
   * zoompan costs output area per frame, and this used to run at up to
   * 2560x1440 only for the very next filter to throw most of it away scaling to
   * the canvas. Measured on one 3s still to a 1080x1920 canvas: 6.0s at source
   * size, 4.0s at canvas-matched size. The encoder preset made no measurable
   * difference at all, so the filter graph was the whole cost.
   *
   * The factor is what `fitFilter` will apply, times the zoom headroom, so the
   * most zoomed-in frame still has a full canvas of real pixels behind it. It
   * never upscales.
   */
  const rawW = Math.max(2, overrideSize?.width ?? asset.width ?? 1920)
  const rawH = Math.max(2, overrideSize?.height ?? asset.height ?? 1080)
  const fit = Math.min(canvas.width / rawW, canvas.height / rawH)
  const headroom = (1 + clampAmount(sizeAmount ?? amount)) * 1.05
  const factor = Math.min(1, fit * headroom)
  /*
   * ONE factor for both sides, and no fixed ceiling.
   *
   * There was a cap of 2560 wide by 1440 tall, applied to each side on its own.
   * It assumed a landscape picture: a portrait phone photo in a vertical reel
   * wants to be taller than 1440, so its height was cut and its width was not,
   * and a 3024×4032 photo went into the move at 1304×1440 — 21 % too wide. Every
   * Ken Burns on a tall photo in a 9:16 reel exported stretched, while the
   * preview showed it right (tests/integration/motionAspect.int.test.ts). The
   * cap also starved a 4K move, feeding a 2160-wide canvas from at most 1440.
   *
   * It was never what bounded the cost anyway: `factor` already limits the
   * working picture to the canvas plus the zoom's headroom, which is exactly
   * what the most zoomed-in frame needs and no more.
   */
  const sourceW = even(rawW * factor)
  const sourceH = even(rawH * factor)
  // Pre-scale as well: feeding zoompan the full-size frame costs the same
  // per-frame resampling whatever `s` says.
  const pre = factor < 1 ? `scale=${sourceW}:${sourceH}:flags=bicubic,` : ''
  const size = `s=${sourceW}x${sourceH}:fps=${fps}`

  if (motion.kind === 'shake') {
    // Held zoom gives the margin the oscillation moves within, so the shake
    // never exposes an edge.
    const hz = Math.max(1, Math.min(30, motion.hz ?? DEFAULT_SHAKE_HZ))
    const decay = Math.max(0, motion.decay ?? DEFAULT_SHAKE_DECAY)
    // The same exponential settle the preview applies, written as an expression.
    const envelope = decay > 0 ? `exp(-(${seconds})/${decay.toFixed(4)})` : '1'
    const wobble = (phase: number): string =>
      `0.5+0.5*${envelope}*sin(2*PI*${hz.toFixed(2)}*${seconds}+${phase.toFixed(3)})`
    return (
      `${pre}zoompan=z='1+${a}':d=${frames}:` +
      `x='(iw-iw/zoom)*(${wobble(0)})':` +
      // A quarter-cycle apart, or the two axes move as one diagonal line.
      `y='(ih-ih/zoom)*(${wobble(Math.PI / 2)})':` +
      `${size}`
    )
  }

  const move = MOVES[motion.direction] ?? MOVES.in
  const zoom =
    move.zoom === 'in'
      ? `1+${a}*${progress}`
      : move.zoom === 'out'
        ? `1+${a}*(1-${progress})`
        : `1+${a}`

  /** Fraction of the pannable margin at this frame. */
  const track = ([from, to]: [number, number]): string =>
    from === to ? from.toFixed(4) : `${from.toFixed(4)}+${(to - from).toFixed(4)}*${progress}`

  return (
    `${pre}zoompan=z='${zoom}':d=${frames}:` +
    `x='(iw-iw/zoom)*(${track(move.fx)})':` +
    `y='(ih-ih/zoom)*(${track(move.fy)})':` +
    `${size}`
  )
}

/**
 * The box a clip is drawn into, and where that box sits on the canvas.
 *
 * `Clip.transform` existed from the first commit and was rendered by nothing:
 * every clip was fitted to the whole canvas, so a 3D prop dropped on a track
 * covered the entire frame and no control could shrink it. Defined here once so
 * the renderer and the preview cannot disagree.
 *
 * scale 1 fills the canvas (what every existing project already does), x and y
 * are fractions of a half-canvas from centre, so 0 is centred and 1 is hard
 * against the right or bottom edge.
 */
export function clipBox(
  clip: Clip,
  canvas: { width: number; height: number }
): {
  width: number
  height: number
  x: number
  y: number
  opacity: number
  rotation: number
  fit: 'contain' | 'cover'
} {
  const t = clip.transform
  const scale = Math.max(0.02, Math.min(4, t?.scale ?? 1))
  const scaleY = Math.max(0.02, Math.min(4, t?.scaleY ?? scale))
  const width = Math.max(2, Math.round((canvas.width * scale) / 2) * 2)
  const height = Math.max(2, Math.round((canvas.height * scaleY) / 2) * 2)
  return {
    width,
    height,
    fit: t?.fit ?? 'contain',
    x: Math.round((canvas.width - width) / 2 + ((t?.x ?? 0) * canvas.width) / 2),
    y: Math.round((canvas.height - height) / 2 + ((t?.y ?? 0) * canvas.height) / 2),
    opacity: Math.max(0, Math.min(1, t?.opacity ?? 1)),
    rotation: t?.rotation ?? 0
  }
}

/**
 * Whether a clip sits at the identity placement (docs/CLIPS.md §6.3, "The
 * bake region (M1) and the box route"): transform x 0, y 0, scale 1, no
 * `scaleY` (or 1, which `clipBox` reads as the same geometry), rotation 0,
 * no motion `path`, no keyframes but `opacity` (a graphic's exit fade), and
 * nothing that is sized against the clip's STREAM: no `crop` (cut from the
 * stream's pixels), no mask that masks anything (`isFullFrameMask`: a geq
 * sized by the stream's W and H), no track `matte` and no `transitionIn` (a
 * wipe's pattern and a punch-in are scaled to the stream, as the clip's own
 * chain says). Nor a clip that is only another's shape (`matteOnly`): its
 * whole canvas is scaled onto the clip it cuts, and a box would be stretched
 * over it. Only a clip at the identity may have its bake take the box: a rotated
 * clip turns about its stream's middle, which for a box is not the canvas's,
 * and each of the others was measured to land on the 840×300 box where the
 * preview draws it against the canvas-sized clip, so the box would part from
 * the preview. A fade or a slide would come out the same either way; they
 * take the canvas route with the rest, since one pure predicate needs no
 * transition lookup. Read by the export's bake (exportBake.ts, `boxAllowed`)
 * and by the per-clip box below, so the bake and the plan cannot disagree
 * about which clips the box applies to.
 */
export function identityPlaced(clip: Pick<Clip, 'transform' | 'path' | 'keyframes' | 'crop' | 'mask' | 'matte' | 'matteOnly' | 'transitionIn'>): boolean {
  const t = clip.transform
  if (t) {
    if ((t.x ?? 0) !== 0 || (t.y ?? 0) !== 0 || (t.scale ?? 1) !== 1 || (t.rotation ?? 0) !== 0) return false
    if (t.scaleY !== undefined && t.scaleY !== 1) return false
  }
  if (clip.path && clip.path.length > 0) return false
  if (clip.crop) return false
  if (clip.mask && !isFullFrameMask(clip.mask)) return false
  if (clip.matte || clip.matteOnly) return false
  if (clip.transitionIn) return false
  const keys = clip.keyframes
  if (!keys) return true
  return (Object.keys(keys) as (keyof typeof keys)[]).every((property) => property === 'opacity' || (keys[property]?.length ?? 0) === 0)
}

/**
 * Brightness, contrast and saturation.
 *
 * The slider ranges were chosen to BE ffmpeg's, so this is a straight handover
 * with no conversion to get wrong. Omitted entirely when neutral — every filter
 * in the chain is paid for on every frame of every clip.
 */
/**
 * Rotation, animated or not.
 *
 * `rotate` takes an expression in `t` — verified against the binary, where a
 * frame at t=0 and one at t=0.9 came back genuinely turned.
 */
/**
 * A hand-placed zoom curve, for a clip with no preset camera move.
 *
 * zoompan counts output frames in `on` rather than exposing `t`, so the curve is
 * compiled against a converted time expression rather than written twice. A
 * clip that already has a `motion` keeps it: they drive the same filter, and the
 * preset is the one the user picked most recently in the UI.
 *
 * One key is the same filter at a fixed zoom; one key of 1 is no zoom.
 */
function zoomKeyframeFilter(
  clip: Clip,
  stream: { width: number; height: number } | null,
  fps: number,
  canvas: { width: number; height: number },
  /**
   * The input brings its own frames — footage, or a moment's numbered PNGs —
   * rather than one picture to hold.
   */
  moving: boolean
): string | null {
  const keys = clip.keyframes?.zoom
  const lone = loneKey(clip.keyframes, 'zoom')
  if (!hasKeys(clip.keyframes, 'zoom') && (lone === null || lone === 1)) return null

  /*
   * zoompan's `d` is output frames PER INPUT FRAME.
   *
   * A photograph arrives as frames of one picture, and the first of them is
   * held for the whole clip: `d=<the clip's length>`. Footage given that held
   * its own first frame too — the export froze on frame 0 while the same clip
   * unkeyed moved (docs/CLIPS.md §3.4, EFFECTS.md §46), and so did a moment's
   * drawn frames. So anything that brings its own frames gets
   * `d=1`, and an `fps=` in front of it: zoompan stamps each frame it writes
   * as its own output count over `fps` (vf_zoompan.c at the Windows build's
   * f22fcd4), so it has to meet the project's frames, one in for one out —
   * and at speed 1 nothing earlier in the chain resamples the source
   * (speedVideoFilter is null there). Without it a 60 fps source played at
   * half speed and a 29.97 one ran ahead of its sound, measured through the
   * render (tests/integration/zoomVideo.int.test.ts). With it, `on` counts the
   * clip's own frames, which is what the curve below is written against.
   */
  const frames = moving ? 1 : Math.max(2, Math.round(clip.duration))
  const lead = moving ? `fps=${fps},` : ''
  // zoompan counts output frames from zero in `on`, and like the others it runs
  // before setpts — so the curve is clip-relative throughout.
  const z = keyframeExpression(keys!, {
    durationFrames: clip.duration,
    fps,
    startSeconds: 0,
    fallback: 1,
    precision: 5,
    timeVar: `(on/${fps})`
  })

  /*
   * Sized from the stream that actually arrives, not from the photograph.
   *
   * zoompan is handed a fixed output size, and whatever comes in is scaled to
   * fill it — so telling it the size of the whole file when the stream has
   * already been cropped down to a slice does not merely waste pixels, it
   * SQUASHES the slice into the file's aspect. A grid piece one twentieth of a
   * 4000x3000 photograph came out stretched into 4:3 and then centre-cropped to
   * fit its box, showing about 40% of itself at nearly two and a half times the
   * right size. It is the resting state, not the animation: `pre` and `s=` are
   * fixed for the whole clip.
   *
   * Every caller reaches this after `cropFilter`, so the crop is the stream.
   */
  const rawW = Math.max(2, stream?.width ?? canvas.width)
  const rawH = Math.max(2, stream?.height ?? canvas.height)
  const peak = Math.max(...keys!.map((k) => k.value), 1)
  const factor = Math.min(1, Math.min(canvas.width / rawW, canvas.height / rawH) * peak * 1.05)
  const sourceW = Math.min(2560, even(rawW * factor))
  const sourceH = Math.min(1440, even(rawH * factor))
  const pre = factor < 1 ? `scale=${sourceW}:${sourceH}:flags=bicubic,` : ''

  return (
    `${lead}${pre}zoompan=z='${z}':d=${frames}:` +
    // Centred: the frame grows around the middle rather than drifting.
    `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':` +
    `s=${sourceW}x${sourceH}:fps=${fps}`
  )
}

/**
 * The widest angle a clip is ever turned through, in degrees.
 *
 * A keyframed rotation has to be sized for its extreme, not for the value it
 * happens to hold at the first frame: `rotate` fixes its output size when the
 * graph is configured and never revisits it, so an expression there would be
 * evaluated once and quietly describe the wrong frame for the rest of the clip.
 */
function widestTurn(clip: Clip, staticDegrees: number): number {
  const keys = clip.keyframes?.rotation
  if (hasKeys(clip.keyframes, 'rotation') && keys) {
    return keys.reduce((widest, key) => Math.max(widest, Math.abs(key.value)), 0)
  }
  return Math.abs(loneKey(clip.keyframes, 'rotation') ?? staticDegrees)
}

/**
 * The frame a turned clip needs, so its corners are not cut off.
 *
 * `rotate` keeps the input's dimensions unless told otherwise, which means a
 * square turned by any angle at all loses four triangles — the diagonal of the
 * picture is longer than its side, and there is nowhere for the overhang to go.
 * At 45° a square loses 29% of its area. The preview never had this problem,
 * because a canvas rotation carries the whole rectangle with it, so the two have
 * always disagreed about what a turned clip looks like; growing the frame here
 * is what makes them agree.
 *
 * Measured against the bundled binary rather than assumed: a 200x200 red square
 * turned 20° with `ow=rotw(a):oh=roth(a)` came back 256x256, against a predicted
 * 200·(cos20°+sin20°) = 256.3. A 200x100 input given a flat `ow=300:oh=300` came
 * back centred — opaque from row 99 to 200 and column 49 to 250, against the
 * predicted 100 and 50 — so the padding is symmetrical and the offset is simply
 * half the growth.
 */
export function rotatedExtent(
  degrees: number,
  width: number,
  height: number
): { width: number; height: number } {
  const radians = (Math.abs(degrees) * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  return {
    width: even(width * cos + height * sin),
    height: even(width * sin + height * cos)
  }
}

/**
 * What `rotate` lays where the turned picture is not. `none` leaves there what
 * the memory held before, which on a clip turned by keys was itself, a few
 * frames ago: pieces of it stood round it in the export.
 */
const CLEAR = 'fillcolor=black@0'

function rotationFilter(clip: Clip, staticDegrees: number, fps: number, grown: string): string | null {
  const keys = clip.keyframes?.rotation
  if (hasKeys(clip.keyframes, 'rotation')) {
    const expression = keyframeExpression(keys!, {
      durationFrames: clip.duration,
      fps,
      // Zero, not the clip's timeline position: this runs BEFORE setpts, so the
      // frames still carry source timestamps starting at zero. Offsetting by the
      // start would have worked perfectly for the first clip on a timeline and
      // silently frozen every clip after it.
      startSeconds: 0,
      fallback: staticDegrees,
      // rotate wants radians; the user thinks in degrees.
      transform: (degrees) => (degrees * Math.PI) / 180,
      precision: 5
    })
    return `rotate='${expression}':${grown}${CLEAR}`
  }
  // One key is an angle, in place of the slider's, as the preview draws it.
  const degrees = loneKey(clip.keyframes, 'rotation') ?? staticDegrees
  return degrees !== 0 ? `rotate=${filterNumber(degrees, 0)}*PI/180:${grown}${CLEAR}` : null
}

/**
 * Opacity, animated or not.
 *
 * A constant is a cheap channel mixer. An animated one has to go through `geq`,
 * which is the only filter here that exposes time to a per-pixel expression —
 * `colorchannelmixer` takes numbers, not expressions. geq is genuinely
 * expensive, so it is emitted only when the clip actually animates.
 */
function opacityFilter(clip: Clip, staticOpacity: number, fps: number): string | null {
  const keys = clip.keyframes?.opacity
  if (hasKeys(clip.keyframes, 'opacity')) {
    const expression = keyframeExpression(keys!, {
      durationFrames: clip.duration,
      fps,
      // As rotation: before setpts, so clip-relative.
      startSeconds: 0,
      fallback: staticOpacity,
      // geq's alpha plane is 0..255; the user thinks 0..1.
      transform: (value) => Math.max(0, Math.min(1, value)) * 255,
      precision: 2,
      /*
       * geq calls it `T`, not `t`.
       *
       * With a lowercase t the parser reported "Unknown function in
       * 't,2.0000)..." — it was reading `t(` as a call to an undefined
       * function rather than a variable, and the whole graph refused to build.
       */
      timeVar: 'T'
    })
    // The colour planes are passed straight through; only alpha is rewritten.
    /*
     * Multiplied into the alpha that is there, not written over it.
     *
     * `a='value'` REPLACED the clip's alpha with the opacity, so a keyframed
     * fade on a clip with see-through parts — the bars round a letterboxed
     * picture, a sticker, a keyed screen — made them solid for its whole
     * length. Measured: a 4:3 clip over red with an opacity keyframe had
     * black bars.
     */
    /*
     * And the Opacity slider multiplied in, as the preview draws it
     * (`blend * boxOf.opacity * layer.keyed.opacity`). The keys used to
     * REPLACE it here, so a clip at 50% with keys showed at half in the editor
     * and whole in the file. Every graphic carries exit-fade keys, so the
     * slider would have done nothing on any of them. At 100% the text is what
     * it always was.
     */
    const scaled = staticOpacity < 1 ? `${Math.max(0, staticOpacity).toFixed(3)}*(${expression})` : expression
    return `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${scaled})/255'`
  }
  // One key is a value: multiplied into the slider's, as the keys are above, and still the cheap mixer.
  const lone = loneKey(clip.keyframes, 'opacity')
  const shown = staticOpacity * Math.max(0, Math.min(1, filterNumber(lone, 1)))
  // Planar, like every mixer here: packed rgba costs the colours two levels.
  return shown < 1 ? inRgb([`colorchannelmixer=aa=${shown.toFixed(3)}`]) : null
}

/**
 * RGB-only filters, run on PLANAR RGB and handed back.
 *
 * `colorchannelmixer`, `curves`, `lut3d` and `despill` work in RGB, and given a
 * yuva420p stream ffmpeg converts for them — to packed `rgba`, and back. That
 * route loses about two levels: a mid grey through a mixer set to change
 * nothing came out 124 from 126 on the macOS build, and every balance on the
 * Windows build 3–4 levels darker than its gains. Through planar `gbrap` the
 * same round trip is exact (126 in, 126 out, for the mixer, curves, lut3d and
 * despill alike), and the balance lands on its gains. The preview never lost
 * those levels, so the file was quietly darker than the screen.
 *
 * `back` is what the stream was: a clip's chain carries alpha; the composited
 * canvas an adjustment layer grades does not.
 */
function inRgb(steps: (string | null)[], back: 'yuva420p' | 'yuv420p' = 'yuva420p'): string | null {
  const real = steps.filter((s): s is string => s !== null)
  if (real.length === 0) return null
  return `format=${back === 'yuva420p' ? 'gbrap' : 'gbrp'},${real.join(',')},format=${back}`
}

function eqFilter(clip: Clip): string | null {
  const color = clip.color
  if (isNeutralEq(color) || !color) return null
  return (
    `eq=brightness=${clamp(color.brightness, -1, 1).toFixed(3)}` +
    `:contrast=${clamp(color.contrast, 0, 3).toFixed(3)}` +
    `:saturation=${clamp(color.saturation, 0, 3).toFixed(3)}`
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * The crop, clamped to the pixels that actually exist.
 *
 * `source` is the size of the stream AT THIS POINT in the chain, which is not
 * always the asset's: a parallax clip has already been composited from its
 * depth planes and carries the bake's dimensions instead. Cropping a plane
 * composite against the original photograph's size was a second way to ask for
 * pixels that were not there.
 *
 * `follow` is a followed clip's crop (`CropFollow`, below): the size is its,
 * and x (and y) the flat sums of its keys at `fps`; on a clip whose path
 * holds a stacked two-up, the split, two crops and `vstack` in place of the
 * one, its labels numbered by `index`, the clip's place in the graph. Footage
 * only: the parallax call site passes none.
 */
export function cropFilter(
  clip: Pick<Clip, 'crop'>,
  source: Size | null,
  follow?: CropFollow | null,
  fps = 30,
  index = 0
): string | null {
  const rect = follow?.crop ?? clip.crop
  if (!rect) return null
  const crop = safeCrop(rect, source) ?? safeCrop(rect, { width: 1e6, height: 1e6 })
  if (!crop) return null
  if (follow?.halves) return stackedCrop(crop, follow.halves, fps, index)

  /*
   * Expressions, not numbers — so the filter clamps itself.
   *
   * `safeCrop` above can only bound the rectangle against the size the app
   * BELIEVES the stream has, and there are several ways for that belief to be
   * wrong: a phone video carrying a rotation matrix decodes with its sides
   * swapped (the probe reads the coded size and never looks at side_data_list);
   * a parallax clip reaches here as a plane composite that has already been
   * scaled; a source re-exported at a different resolution under the same path
   * keeps the dimensions the project recorded. Any of those is a dead render,
   * because `crop` is the one filter that refuses rather than clamps.
   *
   * `in_w`/`in_h` are evaluated against what actually arrives, so the crop
   * shrinks to fit whatever that turns out to be. Measured: asking for
   * 3210x1808 of a 1280x720 stream yields 1280x720 instead of killing the
   * export, and an off-edge origin slides in with its size intact — both inside
   * a filter_complex with filters either side, which is where the commas in
   * these expressions could have gone wrong and do not.
   */
  return cropOf(crop, followed(follow?.cropX, crop.x, fps), followed(follow?.cropY, crop.y, fps))
}

/**
 * A followed clip's crop, as `cropFilter` compiles it (docs/CLIPS.md §4.7):
 * `followKeys`' answer, by shape — one size for the clip, and the free axis's
 * position over the clip as a flat sum (reframe/expression.ts), on each half
 * of a stacked two-up when the clip's path holds one. Derived every time it is
 * read, never stored: `Clip.follow` and `Project.subjects` are the facts.
 */
export interface CropFollow {
  crop: CropRect
  cropX?: FlatSum
  cropY?: FlatSum
  /** Both halves' x and y, the top's cut from `crop.y` and the bottom's below it on a single shot (§4.6 rule 3). */
  halves?: { top: { x: FlatSum; y: FlatSum }; bottom: { x: FlatSum; y: FlatSum } }
}

/** Does this follow move the crop at all — anything for `fps=` to put on the grid first? */
export function followMoves(follow: CropFollow | null | undefined): boolean {
  const moves = (sum: FlatSum | undefined): boolean => sum !== undefined && sum.terms.length > 0
  if (!follow) return false
  if (follow.halves) return true
  return moves(follow.cropX) || moves(follow.cropY)
}

/**
 * The clock a followed crop runs on: `fps=${fps}:start_time=0`, right ahead
 * of it at EVERY speed — the render's chain and the moments' pull alike —
 * or null when the crop does not move.
 *
 * `fps=` puts the crop on the project's frame grid (at speed 1 it would
 * otherwise see each source frame at its own time, and pans drifted up to
 * 12 px off the grid on 29.97, 8 px on VFR; a retime's own `fps=` does the
 * same at other speeds). `start_time=0` makes the grid start at slot 0.
 * Without it `fps=` starts at the slot the FIRST frame after the seek rounds
 * to (vf_fps.c:220–222 at f22fcd4), and that is slot 1 whenever the first
 * frame is half a slot or more past the in-point — VFR at in-point 1, a
 * 29.97 file past 16.7 s about half the time, 24 fps at three in-points of
 * five. The chain's `setpts=PTS-STARTPTS` then puts slot 1 on the clip's
 * frame 0, so clip frame k was slot k + 1 and its crop ran at t = (k+1)/fps
 * while every model of it (`exportFrameAt`'s cut frames, `followAt`,
 * `cropAt`, the preview) reads frame k at k/fps: one frame late at every cut
 * and up to about 24 px mid-pan. With it, `fps=` outputs slot 0 from the
 * first frame (vf_fps.c:171, :239–254 — a copy of it, when it rounded to 1)
 * and clip frame k IS slot k at t = k/fps, so the keys, the readers and the
 * export agree by construction. When the first frame is on slot 0 the
 * output is the same as without it. Measured in reframe.int's p0 rows.
 */
export function followClock(follow: CropFollow | null | undefined, fps: number): string | null {
  return followMoves(follow) ? `fps=${fps}:start_time=0` : null
}

/**
 * One axis of a followed crop: the flat sum, never `keyframeExpression`.
 *
 * A nested `if()` per key is refused by ffmpeg's expression parser past a
 * hundred levels — as the crop's x inside its `max(0,min(…))`, 96 held keys
 * render and 97 are refused, 91 smooth keys and 92 (EFFECTS.md §48, measured
 * again for this slice) — and a podcast has more shots than that. The sum is
 * one level deep at any length: 2,998 terms rendered frame-exact (§52).
 *
 * `startSeconds` 0: after the input seek (and a speed's `setpts`, and the
 * `fps=` a followed clip gets ahead of its crop), the crop's `t` is the
 * clip's own time from its first frame (§4.7, measured with an in-point).
 */
function followed(sum: FlatSum | undefined, at: number, fps: number): string {
  if (!sum) return String(at)
  return flatSumExpression(sum, { fps, startSeconds: 0 })
}

/** One crop, its size literal and its position clamped by the filter itself. */
function cropOf(size: { width: number; height: number }, x: string, y: string): string {
  /*
   * w and h stay literal: they cannot animate (`w='608+100*t'` fails, §4.6
   * rule 1), and `streamSize` reads the size the filter outputs. Only x and y
   * move, clamped inside the picture by the filter's own `max(0,min(…))`.
   */
  const w = `min(${size.width},in_w)`
  const h = `min(${size.height},in_h)`
  return `crop=w='${w}':h='${h}':x='max(0,min(${x},in_w-out_w))':y='max(0,min(${y},in_h-out_h))'`
}

/**
 * The stacked two-up (docs/CLIPS.md §4.6 rule 3, §4.7): the one input split
 * into two crops, each `half` of the clip's size with its own keyed x AND y,
 * stacked top over bottom. The stack is the clip's size, so `streamSize` and
 * everything after the crop are unchanged.
 *
 * On a single shot the halves are keyed at (x, 0) and (x, half.height), which
 * reassembles the one crop exactly — measured bit-identical to it, frame by
 * frame, at 30, 29.97 and 60 fps, in -vf and in buildRenderPlan's own chain
 * (EFFECTS.md §38 in -vf, §55 in the chain, given the tpad below) — so one
 * graph serves both layouts and a cut switches them with the same held keys.
 *
 * `tpad=stop_mode=clone:stop=1` is not decoration. Without it the chain's
 * trailing `fps=` drops the clip's LAST frame and the black canvas shows
 * through on it (measured at 30 and 29.97, and at 60 with `fps=` first):
 * vstack's framesync sends its EOF with no timestamp (framesync.c:98 at
 * f22fcd4) and fps then discards the frame it was holding (vf_fps.c:239).
 * One cloned frame past the end gives fps the timestamp it needs; with it the
 * halves equal the single crop on 60 of 60 frames, captions and the baked
 * band included, at a cost of 3–6 %. The labels carry the clip's index, as
 * the chroma key's split does.
 */
function stackedCrop(crop: CropRect, halves: NonNullable<CropFollow['halves']>, fps: number, i: number): string {
  // A two-up clip's height is a multiple of 4 (path.ts), so its halves are even and add up to it.
  const half = { width: crop.width, height: evenDown(crop.height / 2) }
  const top = cropOf(half, followed(halves.top.x, crop.x, fps), followed(halves.top.y, crop.y, fps))
  const bottom = cropOf(half, followed(halves.bottom.x, crop.x, fps), followed(halves.bottom.y, crop.y + half.height, fps))
  return (
    `split=2[r${i}a][r${i}b];[r${i}a]${top}[r${i}t];[r${i}b]${bottom}[r${i}u];` +
    `[r${i}t][r${i}u]vstack,tpad=stop_mode=clone:stop=1`
  )
}

const seconds = (frames: number, fps: number): string => framesToSeconds(frames, fps).toFixed(6)

/**
 * Stretch a drawn animation across its clip.
 *
 * The baked sequence only holds the frames that move — a third of a second of
 * it for a three-second caption. `tpad` clones the last frame onward and `trim`
 * cuts the result to the clip's own length, so the words arrive and then simply
 * stay, at the cost of the movement alone.
 *
 * Measured against the bundled binary: four frames at 30fps held with
 * `stop_duration=2` and trimmed produce exactly 60 frames of 2.000s, with the
 * source alpha intact (rgba 7f stayed 7f) — which matters, since text is
 * nothing but alpha.
 */
function holdFilter(clip: Clip, fps: number): string {
  const length = seconds(clip.duration, fps)
  return `tpad=stop_mode=clone:stop_duration=${length},trim=duration=${length},setpts=PTS-STARTPTS`
}

/**
 * What puts a shape on the clock of the clip it cuts.
 *
 * The two are clips of their own, so they need not start together: a word laid
 * over the middle of a shot, or the right half of a shot that was split. A
 * shape that began earlier is entered part-way, one that begins later waits on
 * its first frame, and past its end it holds its last (`blend` repeats it). The
 * preview reads a word the same way (`playhead - matteClip.start`).
 *
 * And no more of it than the clip shows. A still is one frame, held: read
 * whole by every piece, a ten-second shot split in ten held over 6 GB of the
 * same picture (EFFECTS.md §72). A drawn word stands still after its last
 * drawn frame, so nothing past that is stepped through to be thrown away.
 */
function shapeClock(shape: Clip, asset: MediaAsset | null, clip: Clip): string {
  if (asset?.kind === 'image' && !asset.frames) return ',trim=end_frame=1'
  const into = Math.min(clip.start - shape.start, shape.duration, asset?.frames?.count ?? Infinity)
  if (into > 0) {
    return `,tpad=stop_mode=clone:stop=${into},trim=start_frame=${into}:end_frame=${into + clip.duration},setpts=PTS-STARTPTS`
  }
  const wait = Math.min(-into, clip.duration)
  return (
    (wait > 0 ? `,tpad=start_mode=clone:start=${wait}` : '') +
    (wait + shape.duration > clip.duration ? `,trim=end_frame=${clip.duration}` : '')
  )
}

/**
 * Sum audio streams without amix quietly dividing every level by the count.
 *
 * `amix` normalises by default: two clips and each is halved, three and each is
 * a third. `normalize=0` turns that off in one word — and was added in ffmpeg
 * **4.2**, so it is present on the macOS build and missing on the Windows one.
 * It is the same trap as `anullsrc:d` above, and it only fired on the two-clip
 * tests, because a graph with one audio stream never reaches amix at all.
 *
 * The workaround every forum gives is `dropout_transition=0` plus a
 * compensating `volume`. It is wrong, and the measurement says so. Against a
 * 3s tone mixed with a 1s one:
 *
 *     normalize=0                       -21.1  -24.1  -24.1 dB   (correct)
 *     dropout_transition=0, volume=2    -21.1  -18.1  -18.1 dB   (6dB HOT)
 *     amix with nothing                 -27.1  -28.8  -25.8 dB   (and ramping)
 *
 * The moment the short input ends, amix renormalises to one active stream and
 * the compensating volume doubles what is already correct. So the inputs are
 * padded to the full timeline first: nothing ever drops out, the divisor stays
 * at N for the whole render, and multiplying by N undoes it exactly. Measured
 * against the `normalize=0` output, the residual is -91.0 dB — the 16-bit
 * quantisation floor, i.e. the same samples.
 *
 * `apad`, `atrim` and `volume` all predate 4.0 by years, so this form works on
 * both builds and there is no version branch to keep in step.
 *
 * `asetpts=N` gives each input its count of samples for a clock. A clip with no
 * sound at all in its stretch of the film has none, and the silence `apad`
 * makes of nothing has no times on it. First of the inputs, whose times `amix`
 * puts on the whole mix, it put every other sound 21 ms late.
 */
function mixFilters(labels: string[], out: string, totalSeconds: string): string[] {
  if (labels.length === 1) return [`${labels[0]}anull${out}`]

  // The tag comes off the output label, so the intermediates cannot collide
  // between the dialogue, music, other and final mixes.
  const tag = out.replace(/[[\]]/g, '')
  const padded = labels.map((_, i) => `[${tag}p${i}]`)
  return [
    ...labels.map((label, i) => `${label}apad,asetpts=N,atrim=end=${totalSeconds}${padded[i]}`),
    `${padded.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0,` +
      `volume=${labels.length}${out}`
  ]
}

/**
 * The project as a followed crop is compiled for an export at `canvas`: the
 * same project when the canvas is its own, otherwise its settings carrying
 * the export's size — what `followKeys` reads the target shape from. Also
 * what the export's moments pull their footage with (exportBake.ts), so a
 * moment's frames are the render's frames beneath at that shape too.
 */
export function followCanvas(project: Project, canvas: { width: number; height: number }): Project {
  const { width, height } = project.settings
  return canvas.width === width && canvas.height === height ? project : { ...project, settings: { ...project.settings, width: canvas.width, height: canvas.height } }
}

/**
 * The clips a range export keeps: every one that overlaps `[start, end)`, and
 * every one those use as their matte.
 *
 * A matte is a shape clip that another clip is cut out through
 * (`clip.matte.clipId`), and it has a span of its own that need not overlap the
 * range. Dropped by time alone, the picture it shapes would find no matte and be
 * composited as a plain rectangle — silently, because a missing matte label is
 * simply skipped. Found by the B2 review.
 */
export function clipsForRange(clips: readonly Clip[], range: { start: number; end: number }): Clip[] {
  const kept = new Set(clips.filter((c) => c.start < range.end && clipEnd(c) > range.start).map((c) => c.id))
  for (const c of clips) if (kept.has(c.id) && c.matte) kept.add(c.matte.clipId)
  return clips.filter((c) => kept.has(c.id))
}

/** What every run of an export begins with. */
export const GLOBALS = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y'] as const

export function buildRenderPlan(request: RenderRequest): RenderPlan {
  const { outputPath } = request
  const spec = encodeSpecFor(request)
  const fullFrames = projectDuration(request.project)
  if (fullFrames <= 0) throw new RenderError('The timeline has no clips to render')

  /*
   * A range renders the edit up to its OUT point, with every clip wholly
   * outside it dropped, and trims the front off at the very end.
   *
   * Dropping first is what makes a five-second range of a ten-minute edit cost
   * five seconds of decoding, not ten minutes. Trimming at the end, rather
   * than re-cutting the clips to fit, is what makes the result exactly that
   * slice of the full render: a clip straddling the in point keeps its fades,
   * its transition, its keyframes and its motion exactly where they were.
   */
  // A range over the whole edit needs no special case: it drops no clip and
  // trims nothing, so it renders exactly the plain export.
  const range =
    request.range && request.range.end > request.range.start
      ? {
          start: Math.max(0, Math.round(request.range.start)),
          end: Math.min(fullFrames, Math.round(request.range.end))
        }
      : null
  const project: Project = range ? { ...request.project, clips: clipsForRange(request.project.clips, range) } : request.project
  /*
   * The project's sample rate and frame rate, written into filters all
   * through the graph below — through the one number writer, so each can
   * only ever be a number there (security review B3: a string in either was
   * a filter of the sender's own). The loader holds a file's to numbers
   * already; this holds a project that did not come through it.
   */
  const sampleRate = filterNumber(project.settings.sampleRate, 48000)
  const canvas = request.canvas ?? { width: project.settings.width, height: project.settings.height }
  const width = even(canvas.width)
  const height = even(canvas.height)
  const fps = filterNumber(project.settings.fps, 30)
  /*
   * A followed clip follows on the EXPORT's canvas (docs/CLIPS.md §4.7,
   * decided in slice B): its crop's size and its path come from the canvas's
   * shape. Compiled against the project's, a 9:16 export of a 16:9 edit (a
   * preset's own aspect, ExportStrip `exportCanvas`) found "nothing to
   * follow" on a 16:9 source and letterboxed the whole frame — measured:
   * `crop=w='min(1920,in_w)'…`, then `scale…decrease,pad`. The same shape at
   * another resolution compiles the same keys: the path reads the shape only.
   */
  const followProject = followCanvas(project, canvas)

  const videoTracks = project.tracks.filter((t) => t.kind === 'video' && !t.hidden)
  if (videoTracks.length === 0) throw new RenderError('The project has no visible video track')

  /** How far the graph runs — to the out point of a range. */
  const totalFrames = range ? range.end : fullFrames
  /** How long the file is. */
  const outputFrames = range ? range.end - range.start : fullFrames
  /** The front trimmed off, in the graph's own seconds, or null for none. */
  const trimFrom = range && range.start > 0 ? seconds(range.start, fps) : null

  // Tracks composite bottom-up: index 0 is the backmost layer.
  const videoClips: { clip: Clip; track: Track }[] = []
  for (const track of videoTracks) {
    for (const clip of clipsOnTrack(project, track.id)) videoClips.push({ clip, track })
  }
  if (videoClips.length === 0) {
    throw new RenderError(
      range
        ? 'There is no picture between the in and out points — move them over a clip'
        : 'The timeline has no clips to render'
    )
  }

  // Mute, solo and hidden all decide who is heard, in one place both the
  // preview and this file ask — see render/audibility.ts.
  const audioTracks = project.tracks.filter(
    (t) => t.kind === 'audio' && isAudible(t, project.tracks)
  )
  const audioClips = request.only === 'picture' ? [] : audioTracks.flatMap((t) => clipsOnTrack(project, t.id))

  const args: string[] = [...GLOBALS]
  const filters: string[] = []
  const entries: RenderPlan['clips'] = []

  /* ------------------------------------------------------------- inputs */

  let inputIndex = 0
  /** `film`: how a film is opened (`openFilm`); null for a still or the app's own frames, which have no sound. */
  const videoInputs: { clip: Clip; index: number; film: ReturnType<typeof openFilm> | null }[] = []
  /** The clips whose last picture is held to their cut (`atItsEnd`). */
  const held = new Set<string>()
  /** Extra input indices for a parallax clip's planes, in far-to-near order. */
  const planeInputs = new Map<string, number[]>()
  /** The first frames a part does not make, of the clips it begins inside of (`leftOut`). */
  const lateBy = new Map<string, number>()
  /** The clips that are heard: a film among them is opened twice (`filmSounds`). */
  const heardClips = new Set(clipsHeard(project).map((clip) => clip.id))
  /** Where a part's picture begins: nothing before it is drawn. */
  const drawnFrom = request.only === 'picture' && range ? range.start : 0

  for (const { clip } of videoClips) {
    const asset = assetById(project, clip.assetId)
    if (!asset) throw new RenderError(`Clip ${clip.id} refers to a missing asset`)
    const end = endOf(asset, request.filmEnds)
    if (asset.kind === 'video' && holdsLast(clip, asset, fps, end)) held.add(clip.id)
    const left = drawnFrom > 0 ? leftOut(clip, asset, drawnFrom, fps) : 0
    if (left > 0) lateBy.set(clip.id, left)

    const bake = parallaxBakeFor(project, clip)
    if (bake) {
      // One input per depth plane, and none for the flat original — the planes
      // together *are* the photograph.
      const indices: number[] = []
      for (const layer of planesFor(clip, bake)) {
        args.push('-loop', '1', '-t', stillFor(clip.duration, fps), '-i', localInput(layer.file))
        indices.push(inputIndex)
        inputIndex++
      }
      planeInputs.set(clip.id, indices)
      // The clip's own stream is the composite, built below from the back plane.
      videoInputs.push({ clip, index: indices[0], film: null })
      entries.push({ clip, asset, inputIndex: indices[0] })
      continue
    }

    let film: ReturnType<typeof openFilm> | null = null
    if (asset.kind === 'image') {
      if (asset.frames) {
        /*
         * A drawn animation arrives as numbered PNGs.
         *
         * `-start_number 0` because the frames count from zero and image2
         * otherwise starts looking at 1 — this build happens to find them
         * anyway, but a build that did not would silently drop the first frame
         * of every animation, which is the one that matters most.
         *
         * The input ends when the movement does; `holdFilter` below extends the
         * last frame across the rest of the clip.
         */
        args.push('-start_number', '0', '-framerate', String(fps), '-i', localInput(asset.frames.pattern))
      } else {
        // A still needs an explicit length or it produces a single frame. Speed
        // means nothing to a photograph, so it takes its timeline length.
        args.push(...stillInputArgs(localInput(asset.path), [...later(left, fps), '-loop', '1', '-t', stillFor(clip.duration - left, fps)], fps))
      }
    } else {
      /*
       * Take `duration × speed` of source, not `duration`.
       *
       * Half speed covers four timeline seconds with two seconds of footage,
       * and asking for four here would both waste a decode and run past the
       * end of the shot.
       */
      // -ss before -i seeks on the input, far faster on long sources.
      film = left > 0 ? openLate(clip, asset, fps, left, end) : openFilm({ ...clip, inPoint: frameInFile(asset, clip.inPoint) }, asset, fps, sourceFramesFor(clip), end)
      // A printed film that was pulled longer holds its last picture. With an outline the two are held together, further down.
      const missing = asset.cutout?.film && !asset.matte ? Math.ceil(clip.inPoint + sourceFramesFor(clip)) - asset.durationFrames : 0
      if (missing > 0) film.picture.push(`tpad=stop_mode=clone:stop=${missing}`)
      if (heardClips.has(clip.id)) film.input.unshift(...ownBeginning(asset.path, film.input))
      args.push(...film.input)
    }
    videoInputs.push({ clip, index: inputIndex, film })
    entries.push({ clip, asset, inputIndex })
    inputIndex++
  }

  /*
   * A clip sticker's matte, as an input.
   *
   * Opened exactly like the colour stream it belongs to, so the two
   * stay in step — a matte running at its own pace is a cut-out that slides off
   * its subject, which looks like a broken key rather than a timing bug.
   */
  const assetMatteInputs = new Map<string, { index: number; picture: string[] }>()
  for (const { clip, asset } of entries) {
    if (!asset.matte) continue
    const { input, picture } = openFilm({ ...clip, inPoint: frameInFile(asset, clip.inPoint) }, { path: asset.matte }, fps, sourceFramesFor(clip), endOf(asset, request.filmEnds))
    args.push(...input)
    assetMatteInputs.set(clip.id, { index: inputIndex, picture })
    inputIndex++
  }

  /* Mask inputs come before audio so video input indices stay contiguous. */
  const lookupTransition = (id: string): TransitionDef | null =>
    request.extraTransitions?.find((t) => t.id === id) ?? transitionById(id)

  const maskInputs = new Map<string, number>()
  for (const { clip } of videoClips) {
    if (!clip.transitionIn) continue
    const definition = lookupTransition(clip.transitionIn.id)
    if (!definition?.mask || !request.resolveAsset) continue

    // The mask outlives the wipe on purpose: alphamerge needs a frame for every
    // frame of the clip, and the expression saturates once the wipe is done.
    args.push(
      ...stillInputArgs(
        request.resolveAsset(definition.mask),
        ['-loop', '1', '-framerate', String(fps), '-t', seconds(clip.duration, fps)],
        fps
      )
    )
    maskInputs.set(clip.id, inputIndex)
    inputIndex++
  }

  /*
   * The caption bake, as an input.
   *
   * Before audio so the video input indices stay contiguous, for the same reason
   * the mask inputs are.
   */
  let captionInput: number | null = null
  if (request.captionOverlay) {
    args.push('-f', 'concat', '-safe', '0', '-i', request.captionOverlay.listPath)
    captionInput = inputIndex
    inputIndex++
  }

  /*
   * The films' own sound, each an input of its own beside its picture's.
   *
   * The mix wants the sound of every clip from the first moment. Read from the
   * one input, it made ffmpeg read on in each file, and what came of the
   * picture on the way was decoded and held for as long as nothing asked for
   * it: twenty heard pieces of 1080x1920 took 5.7 GB, and the same with their
   * sound off 2.3. Opened twice they take 2.5, in the same time. And a clip
   * that runs on behind its film's last picture is opened at that one, which
   * can be minutes before its sound (`openFilm`).
   */
  const filmSounds: { clip: Clip; index: number; input: string[]; runUp: number; label: string }[] = []
  videoInputs.forEach(({ clip, film }, i) => {
    if (!film || request.only === 'picture' || !heardClips.has(clip.id)) return
    const asset = assetById(project, clip.assetId)!
    const { input, runUp } = openFilm(clip, asset, fps)
    input.unshift(...ownBeginning(asset.path, input))
    args.push(...input)
    filmSounds.push({ clip, index: inputIndex, input, runUp, label: `[va${i}]` })
    inputIndex++
  })

  const audioInputs: { clip: Clip; index: number; input: string[]; runUp: number }[] = []
  for (const clip of audioClips) {
    const asset = assetById(project, clip.assetId)
    if (!asset) throw new RenderError(`Clip ${clip.id} refers to a missing asset`)
    if (!asset.hasAudio) continue
    const runUp = soundRunUp(clip, fps)
    const input = soundInputArgs(clip, asset, fps, runUp)
    args.push(...input)
    audioInputs.push({ clip, index: inputIndex, input, runUp })
    inputIndex++
  }

  /* -------------------------------------------------------------- video */

  // A generated canvas is the bottom layer, so a timeline with gaps renders
  // black rather than stalling or shifting later clips earlier.
  // In a part it begins where the part does, on the same clock: what lies before is then laid on nothing, by no overlay, no caption and no layer of colour.
  filters.push(
    `color=c=black:s=${width}x${height}:r=${fps}:d=${seconds(totalFrames, fps)},${drawnFrom > 0 ? `trim=start_frame=${drawnFrom},` : ''}format=yuv420p[base]`
  )

  /*
   * Matte shapes: clips that are never composited, only another clip's alpha.
   *
   * Nothing is built from one here. Its mask is made where a clip is cut by it
   * (`shapeInputs` read below), once for each clip, at that clip's size. Built
   * here, one per shape at the canvas's size, it failed the WHOLE export three
   * ways: a clip smaller or larger than the frame met a mask of another size;
   * a shot split after it was filled asked for the one label twice; and a
   * shape whose picture was deleted, hidden or outside the range left a label
   * nobody read (EFFECTS.md §72).
   */
  const shapeInputs = new Map(videoInputs.filter(({ clip }) => clip.matteOnly).map((input) => [input.clip.id, input]))

  /*
   * Which clips actually reach the canvas.
   *
   * The chain hands its output to the next stage and the LAST one must produce
   * [vmix]. Skipping matte shapes means "last" is no longer simply the last
   * index, and getting that wrong silently drops every clip after the skip.
   */
  const composited = videoInputs
    .map(({ clip }, i) => (clip.matteOnly ? -1 : i))
    .filter((i) => i >= 0)
  const lastComposited = composited[composited.length - 1]
  if (lastComposited === undefined) {
    throw new RenderError('Every clip on the timeline is a matte shape — there is nothing to draw')
  }

  let current = '[base]'
  videoInputs.forEach(({ clip }, i) => {
    // A shape is not a picture: it is read where a clip is cut by it, and drawn by nobody.
    if (clip.matteOnly) return
    const transition = clip.transitionIn ? lookupTransition(clip.transitionIn.id) : null
    const transitionSeconds = clip.transitionIn
      ? framesToSeconds(clip.transitionIn.durationFrames, fps)
      : 0
    const context = { duration: transitionSeconds, canvasWidth: width, canvasHeight: height }

    const asset = assetById(project, clip.assetId)!
    const left = lateBy.get(clip.id) ?? 0
    const bake = parallaxBakeFor(project, clip)
    const planes = planeInputs.get(clip.id)
    /*
     * A graphic the export baked by the box route carries the box on its
     * asset (`frames.box`, written only by exportBake.ts, never by the edit):
     * the stream is the box's size, so the fit scales nothing and the overlay
     * lands at the box's even x and y (docs/CLIPS.md §6.3). Only at the
     * identity placement, the same test the bake made before drawing it, and
     * only a box with area: `graphicBox` never writes one under 2×2, but a
     * saved project is a second writer, and `scale=0:0` fails the render.
     */
    const drawnBox = asset.frames?.box
    const box =
      drawnBox && drawnBox.width >= 2 && drawnBox.height >= 2 && identityPlaced(clip)
        ? { ...clipBox(clip, { width, height }), ...drawnBox }
        : clipBox(clip, { width, height })

    /*
     * Room for the corners, when the clip is turned.
     *
     * The stream grows around its own middle, so the overlay has to start half
     * the growth earlier to leave the picture where it was — and the motion
     * path, which is written as an offset from the resting box, has to be given
     * the same shifted origin or a turned clip would fly off on a different
     * trajectory from an upright one.
     */
    /*
     * The stream, before and after the crop.
     *
     * A parallax clip arrives as its baked planes, which are the bake's size
     * rather than the photograph's, so the crop — stored in the PHOTOGRAPH's
     * pixels — is first scaled into the bake's (`scaleCrop`, as the preview
     * does before it draws the planes and as a moment composes the shot), and
     * then measured against the size the pixels actually came from. `safeCrop`
     * is used rather than the crop directly so this agrees with the clamped
     * rectangle `cropFilter` really emits.
     */
    const preCrop: Size | null = bake
      ? { width: bake.width, height: bake.height }
      : asset.width && asset.height
        ? { width: asset.width, height: asset.height }
        : null
    /*
     * A followed clip's crop (docs/CLIPS.md §4.7): compiled from the subject
     * track every time, never read from stored keys, so a speed change, a
     * trim or a frame-rate conversion cannot leave it stale. Its size is the
     * clip's crop from here on — `streamSize` below and everything after the
     * crop read it — so a stored `crop` of another size cannot disagree with
     * the one the filter cuts. Footage only.
     */
    const follow = !bake && asset.kind === 'video' ? followKeys(followProject, clip, fps) : null
    const ownCrop = follow?.crop ?? clip.crop
    const streamCrop =
      ownCrop && bake && asset.width && asset.height
        ? scaleCrop(ownCrop, { width: asset.width, height: asset.height }, { width: bake.width, height: bake.height })
        : ownCrop
    const cropped: Clip = streamCrop === clip.crop ? clip : { ...clip, crop: streamCrop }
    // What the crop filter will really output — see `effectiveCrop`. With no
    // known source size the loose rectangle is the best guess there is.
    const streamSize: Size | null = !streamCrop
      ? preCrop
      : preCrop
        ? effectiveCrop(streamCrop, preCrop)
        : safeCrop(streamCrop, { width: 1e6, height: 1e6 })

    const turn = widestTurn(clip, box.rotation)
    const extent = turn > 0.01 ? rotatedExtent(turn, box.width, box.height) : null
    const growX = extent ? Math.round((extent.width - box.width) / 2) : 0
    const growY = extent ? Math.round((extent.height - box.height) / 2) : 0
    const grownArgs = extent ? `ow=${extent.width}:oh=${extent.height}:` : ''

    /*
     * Parallax: each plane is cropped, moves at its own rate, then they stack
     * back up.
     *
     * The crop comes FIRST, on each plane, in the bake's pixels — as it does
     * for a flat clip (`cropFilter` then `motionFilter` in `prepare` below):
     * the move runs on the cut, and the planes are the same size when they
     * stack. Cropping the stacked composite instead met a stream that was no
     * longer the bake's size (each move pre-scales to its working size), so a
     * Director crop of a big photo slid the whole composite in and the export
     * showed it letterboxed (tests/integration/parallaxCrop.int.test.ts).
     *
     * And the same working size for every plane, chosen for the clip's full
     * amount: a size chosen per plane from its own share came out different
     * for each, and `overlay=0:0` stacked a 346-wide front plane on a 324-wide
     * back one — the subject drawn 7 % too big and off its ground.
     */
    let source = `[${videoInputs[i].index}:v]`
    if (bake && planes) {
      const bakeSize = { width: bake.width, height: bake.height }
      const size = streamSize ?? bakeSize
      const drawn = planesFor(clip, bake)
      const cut = cropFilter(cropped, bakeSize)
      drawn.forEach((layer, p) => {
        const move = motionFilter(
          clip,
          asset,
          clip.duration,
          fps,
          planeShare(clip.motion, clip.motion?.amount ?? 0, layer.depth),
          size,
          { width, height },
          clip.motion?.amount ?? 0
        )
        filters.push(`[${planes[p]}:v]format=yuva420p${cut ? `,${cut}` : ''}${move ? `,${move}` : ''}[pl${i}_${p}]`)
      })

      let stack = `[pl${i}_0]`
      for (let p = 1; p < drawn.length; p++) {
        const out = p === drawn.length - 1 ? `[px${i}]` : `[ps${i}_${p}]`
        filters.push(`${stack}[pl${i}_${p}]overlay=0:0:format=yuv420${out}`)
        stack = out
      }
      // A single plane is already the stream; there is nothing to stack.
      source = drawn.length > 1 ? `[px${i}]` : `[pl${i}_0]`
    }

    /*
     * A mask splits this chain in two.
     *
     * `alphamerge` REPLACES a stream's alpha rather than multiplying into it,
     * so anything that has already written alpha — the opacity control, a
     * transition's fade — would be wiped out by the shape landing on top of it.
     * Those steps move to a tail that runs after the mask instead. With no mask
     * only the turn ever waits, and only when another shape cuts the clip.
     */
    const mask = clip.mask && !isFullFrameMask(clip.mask) ? clip.mask : null
    // A grade mask means the colour belongs to the masked copy alone, so it has
    // to come out of the main chain entirely.
    const gradeInline = mask?.mode !== 'grade'
    // The shapes that arrive as inputs of their own, each scaled to the clip's box further down.
    const wipeIndex = transition?.mask ? maskInputs.get(clip.id) : undefined
    const ownMatte = assetMatteInputs.get(clip.id)
    const steady = clip.steady && canSteady(clip, asset) ? (request.steady?.[clip.id] ?? { kind: 'deshake' as const }) : null
    // `deshake` takes no picture with clear parts, and ffmpeg drops them in front of it: with an outline of its own the film is steadied first, and the outline stays where it is.
    const steadyFirst = ownMatte && steady?.kind === 'deshake'
    if (ownMatte) {
      // A clip sticker, a moving print: its cut-out goes on the frames as they are read, so the crop, the move, the speed and the fit are done to both at once, as the window draws them. Held to the clip's end: `alphamerge` lets the last frame go.
      filters.push(
        `${source}${[...(videoInputs[i].film?.picture ?? []), ...(steadyFirst ? [steadyFilter(steady)] : []), 'format=yuva420p'].join(',')}[sc${i}]`,
        `[${ownMatte.index}:v]${[...ownMatte.picture, 'format=gray'].join(',')}[sm${i}]`,
        `[sc${i}][sm${i}]alphamerge,tpad=stop_mode=clone:stop=${Math.max(1, Math.ceil(sourceFramesFor(clip)))}[so${i}]`
      )
      source = `[so${i}]`
    }
    const shape = clip.matte ? shapeInputs.get(clip.matte.clipId) : undefined
    const stencilled = wipeIndex !== undefined || shape !== undefined
    /*
     * Rotation belongs on the far side of every stencil, not before one.
     *
     * Every stencil in this renderer — a mask's `geq`, a luma wipe's scaled
     * pattern, a clip sticker's cut-out, a track matte — is sized against the
     * clip's BOX, and `alphamerge` refuses two streams of different sizes.
     * Turning the clip first grows the frame past the box, so a rotated clip
     * with any shape on it failed outright; and where it did not fail, `geq`'s
     * `W` and `H` were the grown frame rather than the box, so the shape came
     * out the wrong size and in the wrong place. Masks are documented as
     * fractions of the box in render/mask.ts, and that is what the preview
     * draws them against.
     *
     * Rotating afterwards also gets the picture right: `rotate` runs on a
     * stream that already carries the shape's alpha, so the shape turns WITH
     * the photograph, which is what a canvas rotation does in the
     * preview. Rotating first and masking after would have held the shape
     * still while the picture spun underneath it.
     *
     * This held for a mask alone until 2026-12-25: a turned clip sticker, and
     * a turned clip with a wipe, still failed the whole export (EFFECTS.md §72).
     */
    const turned = rotationFilter(clip, box.rotation, fps, grownArgs)
    const incoming = transition?.incoming ? transition.incoming(context) : []
    const settle = [
      opacityFilter(clip, box.opacity, fps),
      // Transition effects run before setpts, so their times are relative to
      // the clip's own start rather than the timeline's.
      ...incoming
    ]
    /*
     * A punch-in scales up and crops back, and its rounding lands a pixel or
     * two off the box at most sizes (538x958 for 540x960). Alone that is
     * nothing; in front of a shape the size of the box it is a refused export.
     */
    if (stencilled && incoming.some((f) => /^(scale|crop)=/.test(f))) settle.push(`scale=${box.width}:${box.height}`)
    const present = (s: string | null): s is string => s !== null
    /*
     * A shadow or a glow is made from the clip's own shape (render/shadow.ts).
     *
     * On a clip that is never seen through, that is its finished stream, read
     * a second time at the very end. On one that fades or wipes the shape is
     * the picture BEFORE any of that, so it leaves the picture's chain in
     * front of `settle` and goes the rest of the way by itself (`shapeAlone`,
     * further down): the punch-in, the shapes still to come, the turn. The
     * picture's own chain is not touched, so what stands inside the clip is
     * the picture of the same clip without the look, to the byte.
     */
    const settling = settle.filter(present)
    const punch = settling.filter((f) => /^(scale|crop)=/.test(f))
    const shadow = shadowOf(clip)
    // What fades the picture fades its shadow, by the same filters; while a wipe brings it in, a fade of that length does.
    const fading = [
      ...settling.filter((f) => !punch.includes(f)),
      ...(wipeIndex !== undefined && transitionSeconds > 0 ? [`fade=t=in:st=0:d=${transitionSeconds.toFixed(4)}:alpha=1`] : [])
    ]
    const cast = shadow && shadowFilters(shadow, { width, height }, extent ?? box, fades(clip) ? fading : null)
    const apart = Boolean(cast?.cut)
    const leave = apart ? [`split[cp${i}][cq${i}];[cp${i}]${settling.join(',') || 'null'}`] : settling
    // A masked clip's shape is whole once the mask is on. Not when a wipe goes on with it: then it leaves before both.
    const leavesFirst = apart && mask !== null && wipeIndex !== undefined
    const leavesLast = apart && mask !== null && !leavesFirst
    /** What stays in the main chain, and what waits until the shapes are on. A mask holds all of it back. */
    const inline = (mask ? [] : stencilled ? leave : [turned, ...leave]).filter(present)
    const tail = (mask ? [turned, ...(leavesFirst ? settling : leave)] : stencilled ? [turned] : []).filter(present)

    /*
     * The chain comes in halves, split where a key is taken.
     *
     * Everything up to the fitted, yuva420p picture is `prepare`; the grade
     * and what follows come after it. A chroma key has to be measured on the
     * UNGRADED picture — grading the greens would move the key — so a keyed
     * clip splits between them (see the key below). Unkeyed and ungraded, the
     * halves join into the one chain they always were.
     */
    // An adjustment layer grades what is below it and has no picture to key.
    const key = clip.key && !clip.adjustment ? saneKey(clip.key) : null
    // A followed clip ramps on the seek's clock, where its keys put the cuts (`followedRetime`).
    // A printed film is opened at a picture whatever is asked of it (`frameInFile`).
    const pictured = request.filmEnds && (endOf(asset, request.filmEnds) !== undefined || Boolean(asset.cutout?.film))
    const retime = asset.kind === 'image' || clip.hold ? null : followedRetime(clip, fps, follow, pictured)
    const hold = asset.frames
      ? holdFilter(clip, fps)
      : clip.hold
        ? `trim=end_frame=1,loop=loop=${Math.ceil(filterNumber(clip.duration, 1))}:size=1,settb=AVTB,setpts=N/${fps}/TB`
        : null
    const move = bake
      ? null
      : motionFilter(clip, asset, clip.duration, fps, undefined, streamSize ?? undefined, {
          width,
          height
        }) ??
        // Footage, and a moment's drawn frames: each brings its own frames (EFFECTS.md §46).
        zoomKeyframeFilter(clip, streamSize, fps, { width, height }, asset.kind === 'video' || asset.frames !== undefined)
    const prepare = [
      ...(ownMatte ? [] : (videoInputs[i].film?.picture ?? [])),
      /*
       * Steadied first, on the frames exactly as decoded — before speed, crop
       * or fit. vidstab's motion file is indexed by the frames its analysis saw,
       * which were these (openFilm), and a stabiliser wants the camera's
       * own frames, not a crop of them.
       */
      steady && !steadyFirst ? steadyFilter(steady) : null,
      // Ahead of the hold and the move, the two that lose it. Baked planes carry their own format.
      bake ? null : keepClearParts(asset, [hold, move], clearPaletteFact(request, asset.id)),
      // Before anything else: a drawn animation is only as long as its movement,
      // and every step below assumes a stream of exactly `duration` frames.
      /*
       * A held frame: exactly the first frame decoded, held for the clip's length.
       * `-t` of one frame can still yield two, so the trim is what makes it one.
       * Counted by frames of the project, and on a clock of its own, not on
       * the film's as a drawn caption's hold is: in thousandths of a second (an
       * MKV) thirty frames a second fell short, by 1 to 3 at the end of a long
       * freeze, and on a clock that ticks once a picture (an AVI) by one or two
       * of a short one. `settb` is safe here because one picture is left.
       */
      hold,
      /*
       * Speed first, and self-contained.
       *
       * `setpts` re-times and `fps` immediately restores the frame count, so
       * everything after this point sees a perfectly ordinary clip of exactly
       * `duration` frames at the project rate. That is deliberate: motion,
       * rotation, opacity keyframes and the transitions all read clip-relative
       * time, and any of them seeing a half-rate stream would have drifted.
       * Stills are untouched — a photograph has no rate to change.
       */
      retime,
      /*
       * A followed crop runs on the project's frame grid, not the source's,
       * and the grid starts at the clip's frame 0 (`followClock`).
       *
       * At speed 1 nothing above re-times, so without this the crop would see
       * each SOURCE frame at its own time, and only the chain's `fps=` further
       * down decides which of them becomes timeline frame n — rounding the
       * source's time to the nearest slot, ties away from zero (vf_fps.c:81 at
       * f22fcd4). A held key's half-frame boundary then has to fall between
       * the frames fps keeps, and on 29.97 and VFR sources it does not
       * always: a VFR frame stamped on a half output frame took the old crop
       * where fps showed it in the new shot's slot (a 6-dp boundary rounding
       * above its time), and pans drifted from the frame grid by up to 12 px
       * on 29.97 and 8 px on VFR. With `fps=` first the crop's `t` is n/fps on
       * every frame, so the export is the keys' value at frame n — 0 frames off
       * at 30, 29.97, 60 and VFR (this slice's measure, docs/CLIPS.md §4.9) —
       * which is also what the moments' pre-pass sees (it runs the same
       * clock). A static crop is framemd5-identical either way, video and
       * audio, and 60 fps footage is 14–18 % faster with it. A retime already
       * ends in `fps=` (speed.ts) but not at slot 0, so the clock follows it
       * there too: `start_time=0` is what makes clip frame k the keys' frame k.
       */
      followClock(follow, fps),
      /*
       * The stream this crop actually applies to.
       *
       * A parallax clip reaches here as its stacked depth planes, each already
       * cropped (above) and moved, so there is nothing left to cut; anything
       * else is cropped here, against the size its pixels came from.
       */
      bake ? null : cropFilter(cropped, preCrop, follow, fps, i),
      /*
       * Motion runs before the fit so the move happens in source pixels and the
       * result is still letterboxed to the canvas exactly once. Parallax has
       * already applied it, per plane.
       *
       * Both of these are told the POST-CROP size. They hand zoompan a fixed
       * output size and whatever arrives is stretched to fill it, so a stream
       * that has already been cut down to a slice and a filter that believes it
       * is still the whole photograph do not merely waste pixels — they squash
       * the slice into the file's aspect.
       */
      move,
      fitFilter(box.width, box.height, fitFor(box, streamSize)),
      /*
       * On the clip's own clock, as a followed crop is (`followClock`). A phone
       * leaves pictures out in the dark, and a clip that was cut where one is
       * missing began with the next one: all of it was seen up to a tenth of a
       * second before it was heard. With `start_time=0` that picture is there
       * from the cut on, and each one after it at its own time.
       */
      `fps=${fps}${left > 0 ? `:start_time=${left / fps}` : asset.kind === 'video' && !asset.frames && !clip.hold && !followMoves(follow) ? ':start_time=0' : ''}`,
      'setsar=1',
      // yuva420p, not rgba.
      //
      // Every overlay stage takes the canvas as its main input and a clip as its
      // overlay. With the clip in rgba and the canvas in YUV, ffmpeg inserted a
      // full-frame colour conversion at EVERY stage, and the cost was paid for
      // the whole timeline once per clip. Measured on 8 clips over a 12s
      // 1080x1920 output: 59.1s in rgba, 29.5s in yuva420p. Same picture, half
      // the time, one word changed.
      'format=yuva420p'
    ].filter((s): s is string => s !== null)
    /*
     * The grade, in three parts, because the middle one drops alpha.
     *
     * `eq` takes no pixel format with an alpha plane, so ffmpeg converts in
     * front of it and every transparent pixel comes out opaque — measured,
     * alpha 0 in and 255 out. Brightness on a clip that does not fill its box
     * turned the see-through bars black, and a sticker became its rectangle.
     * White balance, curves, despill and the look all keep alpha (measured the
     * same way); only `eq` does not, so only `eq` is wrapped (see below). The
     * RGB ones run on planar RGB (`inRgb`), where they lose no levels.
     */
    const beforeEq = [
      inRgb([
        // A key's fringe comes out first, before anything grades what is left.
        key ? despillFilter(key) : null,
        // Grade after the fit, so it runs at canvas size rather than over every
        // pixel of a 6000px photograph.
        // White balance first: correct the light, then grade it.
        gradeInline ? whiteBalanceFilter(clip.color?.temperature, clip.color?.tint) : null
      ])
    ].filter((s): s is string => s !== null)
    // An adjustment layer's grade runs on the tracks below, further down; its
    // own chain is never drawn, so nothing may be split off it here.
    const eq = gradeInline && !clip.adjustment ? eqFilter(clip) : null
    const afterEq = [
      // Curves after the sliders, before the look: correct, shape, then style.
      gradeInline ? inRgb([curvesFilter(clip.color?.curves)]) : null,
      // What a shape displaces waits in `tail`, until the shape has been applied.
      ...inline
    ].filter((s): s is string => s !== null)

    /*
     * The LUT cannot live in that chain.
     *
     * `lut3d` has no mix or intensity option — verified against the bundled
     * binary, not assumed — so anything short of full strength needs the graded
     * and ungraded pictures blended, and a blend takes two inputs. That makes it
     * a sub-graph rather than another link in a single chain.
     *
     * Alpha is held at full through the blend (c3_opacity=1): without it a
     * half-strength look would also make a sticker half-transparent. Measured on
     * a 40%-alpha source, the alpha comes out 0x66 either way.
     */
    let head = source
    let body = [...prepare, ...beforeEq].join(',')

    /*
     * The key, taken from the ungraded picture and put on straight away.
     *
     * `chromakey` REPLACES alpha, so it runs on a copy and only its alpha is
     * kept — multiplied into the clip's own transparency, never put on in place
     * of it. And it goes on HERE, on the fitted picture, rather than with the
     * shapes further down: everything after this point — the grade, a turn, an
     * opacity, a transition's punch-in — then acts on a picture that is already
     * keyed. As a late shape it met the picture after the rotation had turned it,
     * and a rotated keyed clip failed the whole export: the stencil was the
     * box's size and the turned picture was not.
     */
    if (key) {
      filters.push(`${source}${prepare.join(',')},split=3[kp${i}][ko${i}][kc${i}]`)
      filters.push(`[kc${i}]${chromakeyFilter(key, request.keyScale)},alphaextract[kk${i}]`)
      filters.push(`[ko${i}]alphaextract[kn${i}]`)
      filters.push(`[kn${i}][kk${i}]blend=all_mode=multiply[ka${i}]`)
      filters.push(`[kp${i}][ka${i}]alphamerge[kd${i}]`)
      head = `[kd${i}]`
      body = beforeEq.join(',')
    }

    /*
     * `eq`, with the alpha it would drop handed back.
     *
     * The alpha is lifted off before it and merged on after, so the colour is
     * exactly what `eq` has always produced and only the transparency changes.
     * Measured at 1080x1920: about 0.03s per second of graded footage, paid
     * only by a clip whose brightness, contrast or saturation is set.
     */
    if (eq) {
      filters.push(`${head}${body ? `${body},` : ''}split[qa${i}][qb${i}]`)
      filters.push(`[qa${i}]format=yuva420p,alphaextract[ql${i}]`)
      filters.push(`[qb${i}]${eq}[qe${i}]`)
      filters.push(`[qe${i}][ql${i}]alphamerge[qm${i}]`)
      head = `[qm${i}]`
      body = ''
    }
    body = [body, ...afterEq].filter((s) => s.length > 0).join(',')
    const lut = clip.color?.lut
    const hasLook = Boolean(lut?.file && lut.intensity > 0)

    /*
     * The look, applied to whichever stream is asked for.
     *
     * A closure rather than inline code because a grade mask needs the same
     * sub-graph run on the masked copy instead of on the whole picture, and two
     * hand-written copies of a split-and-blend is two chances to get the alpha
     * handling subtly different. `prefix` keeps the labels unique between them.
     */
    const applyLook = (input: string, prefix: string): string => {
      const file = escapeFilterPath(filterName(request, localInput(lut!.file)))
      if (lut!.intensity >= 0.999) {
        filters.push(`${input}${inRgb([`lut3d=file=${file}:interp=tetrahedral`])}[${prefix}r${i}]`)
      } else {
        // `blend`'s opacity weights its FIRST input, which is the ungraded copy (measured:
        // red over blue at 0.8 comes out 80 % red). So the ungraded copy gets 1 − intensity.
        // Every render check used 0.5, where the inverted mix and the right one agree.
        const mix = (1 - lut!.intensity).toFixed(3)
        filters.push(`${input}split[${prefix}a${i}][${prefix}b${i}]`)
        filters.push(`[${prefix}b${i}]${inRgb([`lut3d=file=${file}:interp=tetrahedral`])}[${prefix}l${i}]`)
        filters.push(
          `[${prefix}a${i}][${prefix}l${i}]blend=all_mode=normal:` +
            `c0_opacity=${mix}:c1_opacity=${mix}:c2_opacity=${mix}:c3_opacity=1[${prefix}r${i}]`
        )
      }
      return `[${prefix}r${i}]`
    }

    // Not on an adjustment layer: its look runs on the tracks below (further
    // down), and one built here too was left unconnected — ffmpeg refused the
    // whole graph, so a Grade layer with a look could not export at all.
    if (hasLook && gradeInline && !clip.adjustment) {
      filters.push(`${head}${body || 'null'}[gs${i}]`)
      head = applyLook(`[gs${i}]`, 'g')
      body = ''
    }

    // The clip's start, exactly as a transition's position expressions read it (S).
    const start = framesToSeconds(clip.start, fps).toFixed(6)
    /*
     * The frames the clip is drawn on: its first to its last, with half a frame
     * of room at each edge. The window was the clip's start and end in seconds
     * to six places — and 20 frames at 30 fps is 0.6666667 s, written
     * 0.666667, so frame 20 fell a hair before its own clip's window and was
     * not drawn: black, on every cut whose time rounded up. Half a frame is
     * far past any rounding and short of the next frame.
     */
    const shown = `between(t,${((clip.start - 0.5) / fps).toFixed(6)},${((clipEnd(clip) - 0.5) / fps).toFixed(6)})`

    /*
     * An adjustment layer grades what is underneath it instead of drawing.
     *
     * `current` already holds every lower track composited together, so this is
     * simply a filter on that stream — which is exactly why the track position
     * decides the scope. `enable` limits it to the frames the clip covers, so
     * the horizontal position decides the when.
     */
    if (clip.adjustment) {
      const target = i === lastComposited ? '[vmix]' : `[o${i}]`
      const gate = `enable='${shown}'`
      let stream = current
      let stage = 0
      const nextLabel = (): string => `[aj${i}_${stage++}]`

      // `colorchannelmixer` takes `enable` like `eq` does (measured).
      const balance = whiteBalanceFilter(clip.color?.temperature, clip.color?.tint)
      if (balance) {
        const out = nextLabel()
        // The composite has no alpha; `enable` stays on the mixer itself.
        filters.push(`${stream}${inRgb([`${balance}:${gate}`], 'yuv420p')}${out}`)
        stream = out
      }

      const eq = eqFilter(clip)
      if (eq) {
        const out = nextLabel()
        filters.push(`${stream}${eq}:${gate}${out}`)
        stream = out
      }

      const shaped = curvesFilter(clip.color?.curves)
      if (shaped) {
        const out = nextLabel()
        filters.push(`${stream}${inRgb([`${shaped}:${gate}`], 'yuv420p')}${out}`)
        stream = out
      }

      const look = clip.color?.lut
      if (look?.file && look.intensity > 0) {
        const file = escapeFilterPath(filterName(request, localInput(look.file)))
        if (look.intensity >= 0.999) {
          const out = nextLabel()
          filters.push(`${stream}${inRgb([`lut3d=file=${file}:interp=tetrahedral:${gate}`], 'yuv420p')}${out}`)
          stream = out
        } else {
          // The first input — the ungraded copy — is the one `blend`'s opacity weights (see applyLook).
          const mix = (1 - look.intensity).toFixed(3)
          const a = nextLabel()
          const b = nextLabel()
          const graded = nextLabel()
          const out = nextLabel()
          filters.push(`${stream}split${a}${b}`)
          filters.push(`${b}${inRgb([`lut3d=file=${file}:interp=tetrahedral`], 'yuv420p')}${graded}`)
          // Disabled, blend passes the first input through untouched — which is
          // the ungraded copy, so the layer simply stops outside its own span.
          filters.push(
            `${a}${graded}blend=all_mode=normal:` +
              `c0_opacity=${mix}:c1_opacity=${mix}:c2_opacity=${mix}:c3_opacity=1:${gate}${out}`
          )
          stream = out
        }
      }

      // A layer with nothing set on it yet still has to hand the chain along.
      filters.push(`${stream}null${target}`)
      current = target
      return
    }

    const offset = seconds(clip.start + left, fps)

    /*
     * The mask's shape, as a greyscale stream at canvas size.
     *
     * Written in plane-relative coordinates rather than absolute pixels — see
     * render/mask.ts for the measurement that forced it.
     */
    let shapeLabel: string | null = null
    // A blur of the whole picture needs no shape drawn — see the fast path below.
    const wholeFrameBlur = mask !== null && mask.mode === 'blur' && isWholeFrameShape(mask.shape) && !isMaskAnimated(clip.keyframes)
    if (mask && !wholeFrameBlur) {
      /*
       * Drawn onto a copy of the clip's OWN stream rather than a fresh canvas.
       *
       * A generated `color` source would have to be told a size, and the only
       * size available here is the canvas — but the clip has already been
       * fitted to its box by this point, and a picture-in-picture's box is
       * smaller than the canvas. Splitting the stream means the shape is always
       * exactly the size of the thing it is masking, whatever that turns out to
       * be, and alphamerge never sees a mismatch.
       */
      filters.push(`${head}${body ? `${body},` : ''}split[mv${i}][mg${i}]`)
      // A moving mask's centre and size are curves of the clip's own time.
      const motion = { keyframes: clip.keyframes, fps, durationFrames: clip.duration }
      filters.push(`[mg${i}]format=gray,geq=lum='${maskExpression(mask.shape, motion, box)}'[ms${i}]`)
      head = `[mv${i}]`
      body = ''
      shapeLabel = `[ms${i}]`
    }

    /*
     * A luma wipe's shape, on the same footing as every other shape.
     *
     * The file's brightness decides the order pixels flip, and geq sweeps a
     * threshold across it over the transition's length.
     */
    let wipeLabel: string | null = null
    if (wipeIndex !== undefined && transition?.mask) {
      const expression = lumaAlphaExpression(transitionSeconds, transition.softness)
      filters.push(
        // Scaled to the clip's box, not the canvas: alphamerge needs the two
        // streams the same size, and a clip that has been fitted to a smaller
        // box is no longer canvas-sized.
        `[${wipeIndex}:v]format=gray,scale=${Math.round(box.width)}:${Math.round(box.height)},` +
          `setsar=1,geq=lum='${expression}'[mk${i}]`
      )
      wipeLabel = `[mk${i}]`
    }

    /*
     * Everything that shapes alpha, multiplied into a single stencil.
     *
     * One alphamerge, never two. alphamerge REPLACES alpha, so a second one
     * silently throws the first away — which is what used to happen to a matted
     * clip that was also revealed by a wipe, despite the comment here promising
     * otherwise. A clip cut to the shape of a word, windowed by a mask, and
     * wiped on, has three shapes; multiplying them is what makes all three
     * survive rather than the last one winning.
     */
    /*
     * The clip it is filled into, on the same footing again: scaled to this
     * clip's box, so the shape sits on the picture and follows it, as the
     * preview draws it. An input can be read by any number of chains where a
     * label can be read by one, so two clips cut by one shape each make their
     * own.
     *
     * What the app draws itself — a word, above all — is read by its ALPHA, as
     * the preview reads it: by brightness a red word let 29 % of the picture
     * through and a black one none of it (EFFECTS.md §73). A file is read by
     * its brightness, the only shape a photo or a black and white picture has.
     */
    let matteLabel: string | null = null
    if (shape) {
      const from = assetById(project, shape.clip.assetId)
      // A drawn animation is short by construction, and a matte that runs out
      // part-way through leaves the clip it cuts with no alpha at all.
      const held = from?.frames ? [holdFilter(shape.clip, fps)] : []
      filters.push(
        `[${shape.index}:v]${[...(shape.film?.picture ?? []), ...held, drawsItself(shape.clip) ? 'format=yuva420p,alphaextract' : 'format=gray'].join(',')},` +
          `scale=${Math.round(box.width)}:${Math.round(box.height)},setsar=1,fps=${fps}${shape.film ? ':start_time=0' : ''}${shapeClock(shape.clip, from, clip)}[sh${i}]`
      )
      matteLabel = `[sh${i}]`
    }

    /** The picture at the end of `chain`, cut to `shapes`; `n` numbers its labels. */
    const cutTo = (chain: string, shapes: string[], n: string): string => {
      /*
       * The clip's OWN alpha is the first shape, and the rest multiply into it.
       *
       * `alphamerge` REPLACES alpha. With only the shapes in the stencil, a
       * clip's own transparency was thrown away the moment it had one: the
       * see-through bars a fit leaves around a picture that does not fill its
       * box came back solid black, and a transparent PNG went opaque inside its
       * mask. Measured: a 4:3 clip over red with a reveal mask — the side bars
       * were 0,0,0 where they should have been the red below.
       */
      filters.push(`${chain},split[mb${n}][mo${n}]`)
      filters.push(`[mo${n}]format=yuva420p,alphaextract[ma${n}]`)
      let stencil = `[ma${n}]`
      for (let s = 0; s < shapes.length; s++) {
        filters.push(`${stencil}${shapes[s]}blend=all_mode=multiply[cs${n}_${s}]`)
        stencil = `[cs${n}_${s}]`
      }
      filters.push(`[mb${n}]${stencil}alphamerge[mm${n}]`)
      return `[mm${n}]`
    }

    /** The shapes the clip keeps for good: all but a wipe, which only brings it on. */
    let lasting = [matteLabel, mask?.mode === 'reveal' ? shapeLabel : null].filter(present)
    /** The clip's own shape, on its way to its cast: where it is now, and what it still goes through. */
    let shapeAlone = `[cq${i}]`
    let still: (string | null)[] = punch
    if (apart && !leavesLast) {
      if (leavesFirst) {
        filters.push(`${head}${body || 'null'},split[cp${i}][cq${i}]`)
        head = `[cp${i}]`
        body = ''
      }
      // In the order of the picture's own chain: the punch-in, the shapes, and the turn once they are on.
      const late = stencilled ? turned : null
      still = [...punch, late]
      if (lasting.length > 0) {
        // A label is read once, so a shape that cuts the picture and its cast is handed to each.
        const both = lasting.map((label) => [label.replace(']', 'a]'), label.replace(']', 'b]')])
        lasting.forEach((label, s) => filters.push(`${label}split${both[s].join('')}`))
        lasting = both.map(([picture]) => picture)
        shapeAlone = cutTo(`${shapeAlone}${punch.join(',') || 'null'}`, both.map(([, copy]) => copy), `${i}c`)
        still = [late]
      }
    }
    const shapes = wipeLabel ? [...lasting, wipeLabel] : lasting
    if (shapes.length > 0) {
      head = cutTo(`${head}${body || 'null'}`, shapes, `${i}`)
      body = ''
    }

    /*
     * An effect confined to the shape — blur inside it, or colour inside it.
     *
     * The picture's own alpha is lifted out first, the merge happens between
     * two fully opaque copies, and the alpha goes back on at the end. The
     * obvious route, overlaying the effected copy straight onto the original,
     * was measured and is WRONG: with a half-transparent source the region
     * under the overlay came back fully opaque, so a sticker with a blurred
     * patch would have grown a solid rectangle nobody asked for. `maskedmerge`
     * was measured too and mangles chroma on subsampled input. This route came
     * back exact to the byte on both sides of the edge.
     */
    if (mask && wholeFrameBlur) {
      /*
       * A blur over the WHOLE picture — the Director's backdrop, the "Blurred
       * background" drop. The shape would be a `geq` over every pixel of every
       * frame: measured at ten times the blur itself (3.9 s against 0.4 s for
       * 90 frames at 540×960), and CI #98 timed out on four of them. So no
       * shape, no overlay: the alpha comes off, the colour is blurred whole,
       * and the alpha goes back on, so a picture that does not fill its box
       * keeps its see-through bars exactly as the shaped route keeps them.
       */
      filters.push(`${head}${body || 'null'}[xs${i}]`)
      filters.push(`[xs${i}]split[xa${i}][xb${i}]`)
      filters.push(`[xa${i}]format=yuva420p,alphaextract[xl${i}]`)
      filters.push(`[xb${i}]format=yuv420p,gblur=sigma=${Math.max(0.1, mask.blur / 2).toFixed(2)}[xe${i}]`)
      filters.push(`[xe${i}][xl${i}]alphamerge[xo${i}]`)
      head = `[xo${i}]`
      body = ''
    } else if (mask && shapeLabel && mask.mode !== 'reveal') {
      const inner =
        mask.mode === 'blur'
          ? // gblur wants a sigma; people think in radius, and half is the
            // usual correspondence between the two.
            [`gblur=sigma=${Math.max(0.1, mask.blur / 2).toFixed(2)}`]
          : [
              // The copy is opaque (format=yuv420p just below), so back to that.
              inRgb([whiteBalanceFilter(clip.color?.temperature, clip.color?.tint)], 'yuv420p'),
              eqFilter(clip),
              inRgb([curvesFilter(clip.color?.curves)], 'yuv420p')
            ].filter(
              (s): s is string => s !== null
            )

      filters.push(`${head}${body || 'null'}[xs${i}]`)
      filters.push(`[xs${i}]split[xa${i}][xb${i}]`)
      filters.push(`[xa${i}]format=yuva420p,alphaextract[xl${i}]`)
      filters.push(`[xb${i}]format=yuv420p,split[xc${i}][xd${i}]`)
      filters.push(`[xd${i}]${inner.length > 0 ? inner.join(',') : 'null'}[xe${i}]`)

      let effected = `[xe${i}]`
      if (mask.mode === 'grade' && hasLook) effected = applyLook(effected, 'k')

      filters.push(`${effected}${shapeLabel}alphamerge[xm${i}]`)
      filters.push(`[xc${i}]format=yuva420p[xg${i}]`)
      filters.push(`[xg${i}][xm${i}]overlay=0:0:format=auto,format=yuv420p[xn${i}]`)
      filters.push(`[xn${i}][xl${i}]alphamerge[xo${i}]`)
      head = `[xo${i}]`
      body = ''
    }

    // What the shapes displaced. With none these are already in the chain.
    if (tail.length > 0) body = [body, ...tail].filter((part) => part.length > 0).join(',')

    // setpts moves the clip to its timeline position; without it every clip
    // would start at zero regardless of where it sits.
    // Rounded to the nearest tick, not truncated: setpts truncates, and 10 frames at 30 fps is
    // 0.333333 s, 9.99999 ticks — the whole clip landed a frame early.
    const onTimeline = `setpts=PTS-STARTPTS+floor(${offset}/TB+0.5)`
    filters.push(`${head}${body ? `${body},` : ''}${onTimeline}${cast && !apart ? `,split[v${i}][ua${i}]` : `[v${i}]`}`)

    const next = i === lastComposited ? '[vmix]' : `[o${i}]`

    // Position expressions are written against S, the clip's timeline start.
    const place = transition?.position
      ? (() => {
          const p = transition.position(context)
          /*
           * An OFFSET from where the clip rests, added to its box.
           *
           * This used to replace the box outright, and the transition's own
           * expressions rest at 0 — so a slide onto a picture-in-picture, a
           * corner logo or anything else not filling the frame flew it to the
           * top-left of the canvas and left it there for the rest of the shot.
           * The box carries the same `-grow` shift it does without a
           * transition: a turned clip's frame is grown to keep its corners, and
           * the picture no longer starts at the stream's corner.
           */
          const from = (rest: number, expression: string): string =>
            `(${rest})+(${expression.replace(/\bS\b/g, start)})`
          return {
            x: from(box.x - growX, p.x),
            y: from(box.y - growY, p.y)
          }
        })()
      : hasPath(clip)
        ? {
            // A path moves the clip relative to its resting box, so a clip with
            // both a position and a path still starts where the box puts it.
            x: pathExpression(clip.path!, 'x', {
              durationFrames: clip.duration,
              fps,
              startSeconds: framesToSeconds(clip.start, fps),
              scale: width / 2,
              offset: box.x - growX
            }),
            y: pathExpression(clip.path!, 'y', {
              durationFrames: clip.duration,
              fps,
              startSeconds: framesToSeconds(clip.start, fps),
              scale: height / 2,
              offset: box.y - growY
            })
          }
        : { x: `${box.x - growX}`, y: `${box.y - growY}` }

    const atItsEnd = held.has(clip.id) ? 'eof_action=repeat:repeatlast=1' : 'eof_action=pass:repeatlast=0'

    /*
     * The shadow or the glow, laid just under its clip (render/shadow.ts): in
     * the clip's own place, so it slides and travels with it, by a fixed step.
     */
    if (cast) {
      // In a part, asked of the whole edit: the clip that takes the cast away may lie outside it.
      const leaves = castLeaves(request.only ? request.project : project, clip)
      const out = leaves ? `,fade=t=out:st=${seconds(leaves.from, fps)}:d=${seconds(leaves.frames, fps)}:alpha=1` : ''
      if (cast.cut) {
        filters.push(`${shapeAlone}${[...still.filter(present), 'split'].join(',')}[ua${i}][uk${i}]`)
        filters.push(`[uk${i}]${cast.cut}[ud${i}]`)
        filters.push(`[ua${i}]${cast.cast}[ue${i}]`)
        // `blend` leaves a plane it is told nothing of as the first input has it: the colour stays, the alphas multiply.
        filters.push(`[ue${i}][ud${i}]blend=c3_mode=multiply,${onTimeline}${out}[ub${i}]`)
      } else {
        filters.push(`[ua${i}]${cast.cast}${out}[ub${i}]`)
      }
      /*
       * A clip on the move is between two pixels most of the time, and the
       * overlay cuts such a place off towards nought and then down to an even
       * one: the other way for a cast that starts left of the frame than for
       * its clip, which stood 2 pixels off it now and then (3 frames of 24
       * on a path). So a moving place is made whole first, as the clip's own is. One level more
       * of ffmpeg's hundred, so not on a path near that many points: there the
       * 2 pixels are left (EFFECTS.md §48).
       */
      const moves = Boolean(transition?.position) || ((clip.path?.length ?? 0) > 1 && clip.path!.length < 80)
      const step = (at: string, by: number): string =>
        `${moves ? `st(0,${at});2*floor(trunc(ld(0))/2)` : at}${by < 0 ? by : `+${by}`}`
      filters.push(
        `${current}[ub${i}]overlay=x='${step(place.x, cast.x)}':y='${step(place.y, cast.y)}':format=yuv420:` +
          `${atItsEnd}:enable='${shown}'[uc${i}]`
      )
      current = `[uc${i}]`
    }

    /*
     * The last picture that is laid stays until the clip's cut; `enable` is
     * what ends it. `openFilm` already goes on to the cut with a film that runs
     * out, so this is for a frame lost on the way: at an end that is rounded
     * into the slot before, and in a film whose end is not known. Only for the
     * clips that may need it (`held`): what is held is held to the end of the
     * export, and forty of 1080x1920 took 700 MB.
     */
    filters.push(
      `${current}[v${i}]overlay=x='${place.x}':y='${place.y}':format=yuv420:` +
        `${atItsEnd}:enable='${shown}'${next}`
    )
    current = next
  })

  let videoOut = '[vmix]'
  if (request.subtitlesPath) {
    const file = escapeFilterPath(filterName(request, request.subtitlesPath))
    const fonts = request.fontsDir ? `:fontsdir=${escapeFilterPath(request.fontsDir)}` : ''
    /*
     * `ass`, with `shaping=complex` — not `subtitles`, which burnt Hindi and
     * Telugu unshaped (EFFECTS.md §51). The `subtitles` filter has no
     * `shaping` option, so its context's field stays 0 and its init calls
     * `ass_set_shaper(…, 0)`: libass's SIMPLE shaper, which draws a conjunct
     * as its consonants with a visible virama and puts the i-matra after its
     * consonant. Measured: `subtitles=` is framemd5-identical to
     * `ass=…:shaping=simple` on six of the exit check's exports, Latin
     * included, so swapping the filter changes the shaping and nothing else.
     * `ass` and its `shaping` are in ffmpeg 4.1's source (`vf_subtitles.c`
     * at `n4.1`), older than the 2018-12-17 Windows build. A libass built
     * without HarfBuzz ignores the call and draws as before.
     */
    filters.push(`[vmix]ass=filename=${file}${fonts}:shaping=complex[vsub]`)
    videoOut = '[vsub]'
  }
  if (captionInput !== null) {
    /*
     * Baked captions, over everything, in the same pass.
     *
     * The list is on the bake's own clock, one frame per 1/25 s tick
     * (`CONCAT_RATE`, captions/bake.ts): the only clock the concat demuxer
     * can time a PNG on, so frame N of the bake arrives at exactly tick N.
     * `setpts` scales that clock to the project's, so frame N lands at N/fps.
     * `settb=AVTB` first, or the scaled times are rounded to 1/25 s ticks
     * again (§44: 15 of 30 frames wrong at 30 fps without it). Both are
     * 2010 filters. On the 2018 Windows build `setpts` passes the end of
     * the stream on UNscaled (its `activate`, which scales it, is
     * 2a546fb7d5, 2019-10-02); `fps` reads that time only once a single
     * picture is left — the list's repeat, after the edit's end — and the
     * overlay ignores it, so it moves no frame of the edit (§44).
     *
     * `fps` then puts the pictures on the project's frames — they arrive
     * with whatever durations they are held for. `shortest=1` means a bake
     * longer than the video cannot extend it, but it CAN truncate it: the
     * export stops the moment the bake does. So the bake must cover the
     * whole edit, and it does — `buildCaptionLayers` plans it to
     * `projectDuration`, the end this graph runs to, never to the last
     * caption (EFFECTS.md §43). That also puts the concat list's repeated
     * last entry, which holds its picture for one tick, at the edit's end:
     * one frame on the Mac's build, none or several on the 2018 one (by its
     * source, §44), and past the video's last frame where this cuts it off
     * either way.
     *
     * Measured at 1080x1920, on ten seconds: a full-frame overlay costs 3.4s and
     * a band 0.86s, which is why the y offset exists at all.
     */
    const overlay = request.captionOverlay!
    filters.push(`[${captionInput}:v]settb=AVTB,setpts=PTS*${CONCAT_RATE}/${fps},fps=${fps},format=rgba[cap]`)
    filters.push(
      `${videoOut}[cap]overlay=0:${Math.round(overlay.y)}:shortest=1:format=auto[vcap]`
    )
    videoOut = '[vcap]'
  }
  // A range's front comes off last, so everything before it was composed on
  // the full edit's own clock. `trim` and `setpts` are both ancient.
  const videoTrim = trimFrom === null ? '' : `trim=start=${trimFrom},setpts=PTS-STARTPTS,`
  filters.push(`${videoOut}${videoTrim}format=yuv420p[vout]`)

  /* -------------------------------------------------------------- audio */

  /* Dialogue and music are kept apart so one can duck the other. */
  const dialogueLabels: string[] = []
  const musicLabels: string[] = []
  const otherLabels: string[] = []
  /** Each heard clip, its input, and its chain without the number of it: the measuring run counts its own (`RenderPlan.measure`). */
  const heard: { clip: Clip; input: string[]; chain: string }[] = []
  const soundFrom = filters.length

  /*
   * A clip's fades, including the ones its neighbours imply.
   *
   * Sorted per track once rather than per clip, because `addAudio` runs for
   * every clip and a timeline of a few hundred would otherwise sort inside the
   * loop. The neighbours are on the clip's OWN track — an overlap with
   * something on another track is a layer, not an edit point, and two tracks
   * playing at once is the whole purpose of having two.
   */
  const byTrack = new Map<string, Clip[]>()
  for (const c of project.clips) {
    const list = byTrack.get(c.trackId)
    if (list) list.push(c)
    else byTrack.set(c.trackId, [c])
  }
  for (const list of byTrack.values()) list.sort((a, b) => a.start - b.start)

  const fadeFilters = (clip: Clip): string[] => {
    const lane = byTrack.get(clip.trackId) ?? []
    const i = lane.findIndex((c) => c.id === clip.id)
    const [previous, next] = [i > 0 ? lane[i - 1] : null, lane[i + 1] ?? null]
    const { fadeIn, fadeOut } = fadesWithNeighbours(clip, previous, next)
    const faded = { ...clip, fadeIn, fadeOut }
    return [...audioFadeFilters(faded, fps), ...jumpFadeFilters(faded, previous, next, fps)]
  }

  const addAudio = (index: number, input: string[], clip: Clip, label: string, into: string[], runUp: number): void => {
    // Clamped to the same +6 dB ceiling the fader stops at: a hand-edited
    // project asking for 50x would otherwise reach the speakers as asked.
    const volume = clampGain(clip.volume ?? 1)
    /*
     * A drawn envelope beats the flat level.
     *
     * `volume` takes an expression with `eval=frame`, and — unlike `scale`,
     * which accepts `eval=frame` and then silently ignores what it is given
     * (EFFECTS.md §1) — it genuinely follows it. Measured on a 4s tone with
     * `if(lt(t,2),1,0.25)`: the second half came back 12.0 dB down, which is
     * 0.25x to within rounding.
     *
     * `t` here is time since the clip's own first frame, because `adelay`
     * comes AFTER this in the chain — so the envelope is authored in clip time
     * and needs no timeline offset.
     */
    const envelope = clip.keyframes?.volume
    const hasEnvelope = envelope !== undefined && envelope.length > 0
    const volumeFilter =
      hasEnvelope
        ? `volume=volume='${keyframeExpression(envelope!, {
            durationFrames: clip.duration,
            fps,
            startSeconds: 0,
            fallback: volume,
            // The sound's clock runs between frames: its segments end on the
            // key's own instant, not the picture's half frame (keyframes.ts;
            // heard in volumeEnvelope.int's held keys).
            boundary: 'instant'
          })}':eval=frame`
        : volume === 1
          ? null
          : `volume=${volume}`
    /*
     * A muted clip is not a quiet input, it is not an input.
     *
     * Mixing it changes nothing in the output — padding plus `volume=N` cancels
     * amix's renormalisation exactly, so silence in is silence out — but it
     * decodes a stream, builds a filter chain, and pushes the audio tail off the
     * single-source `anull` path onto the full apad/atrim/amix workaround, which
     * is the branch carrying every 2018-ffmpeg compromise. Stickers land muted
     * and their colour files DO carry an aac stream, so on a timeline of them
     * this was the normal case rather than an edge one.
     *
     * The guard lives here rather than at the two call sites so picture audio
     * and audio-track clips cannot drift apart.
     *
     * It must test the FLAT level AND the absence of an envelope, not the flat
     * level alone. When this was written `volume` was a plain scalar and the
     * reasoning was that nothing could raise it mid-clip; the envelope made
     * that false the same day. A sticker lands at `volume: 0` by design and is
     * meant to be turned back up: through the Sound row that lifts the scalar
     * and is fine, but through the envelope the keyframes are written WITHOUT
     * touching `clip.volume`, so a flat-only guard discarded the clip before
     * the expression above was ever used. Drawn curve on screen, silence in
     * the file: the shape this project keeps meeting.
     *
     * Before it, Mute (Clip.muted, one part of audibility.ts playsOwnSound,
     * which the preview's mixer asks): a muted clip is dropped whatever its
     * line says, which is what the flag is for. Only that part here, so an
     * audio-track clip is planned exactly as it was; a picture's own sound
     * asks the whole rule below, before it gets here.
     */
    if (clip.muted) return
    if (volume === 0 && !hasEnvelope) return
    /*
     * The clip's place on the timeline, in SAMPLES at the project's rate.
     *
     * This was whole milliseconds, `Math.round(start × 1000)`, and a frame is
     * not a whole number of them: at 30 fps frame 47 is 1566.667 ms, rounded
     * to 1567, which is 16 samples late at 48 kHz. The left half of a split
     * ended on sample 75200 and the right began on 75216, so every split had
     * 16 samples of silence in the middle of its sound — a click, measured at
     * a second-difference spike of 0.172 against 0.0013 unsplit
     * (`tests/integration/audioSplit.int.test.ts`, EFFECTS.md §39).
     *
     * EXACT ONLY WHILE A FRAME IS A WHOLE NUMBER OF SAMPLES. Every rate in
     * FRAME_RATES is, at 48 kHz (2000, 1920, 1600, 960, 800 — pinned in
     * tests/render.test.ts), so this delay, the input's `-ss` and its `-t`
     * all fall on whole samples and the halves of a split meet. At 29.97 a
     * frame is 1601.6 samples, the three are rounded separately, and at some
     * cuts they disagree by one: measured, a split at frames 47 and 96 left a
     * one-sample hole at 96 (spike 0.21), and at 24 fps / 44.1 kHz (1837.5) the
     * right half of a split at 47 came out a sample late. Neither can be chosen
     * today, but a hand-edited project with fps 29.97 still loads (EFFECTS.md
     * §39).
     *
     * ROUNDED, not floored: start/fps × rate is floating point and lands a
     * hair either side of the whole sample — at 30 fps frame 73 is
     * 116799.99999999999 and frame 62 is 99200.00000000001 — so floor or trunc
     * would put about 7 frames in 100 a sample early at 25/30/50/60 fps, and
     * ceil as many a sample late. The render check cuts at both (measured).
     *
     * In the project's rate because the chain below is resampled to it before
     * the delay (`aresample` first, and the voice effect ends on one again).
     *
     * Not fractional ms (`1566.667`): the 2018 Windows build reads that with
     * `%f` into a float and truncates `delay * sample_rate / 1000.0`, the
     * product in float too — derived, not measured: about 6 samples off from
     * the float holding an hour's 3,600,000.333 ms, and up to about 8 more
     * from the product. `S` is read with `%d` into an int, so it holds to
     * 2^31 samples, about 12.4 h at 48 kHz; past that the graph fails or the
     * delay wraps (measured on the Mac). Dated in tests/oldestFfmpeg.test.ts.
     */
    const delaySamples = Math.round(framesToSeconds(clip.start, fps) * sampleRate)
    const chain = [
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      /*
       * And laid out on the file's own clock: the silence before its first
       * sample is written (`first_pts`), and so is a hole in it (`async=1`).
       *
       * What comes after (`atempo`, `adelay`, `amix`) counts samples and does
       * not look at the times on them, and the whole mix takes its clock from
       * its first input alone. So a film whose sound begins 0.5 s after its
       * picture came out 0.5 s early beside another sound or anywhere but at
       * the timeline's start, and right when it was first in the mix; but then
       * every LATER cut on the timeline was 0.5 s late, and a marked range that
       * began before the sound did brought it forward. A WebM's Opus, whose
       * clock begins 7 ms in, was that much early up to its first cut. Measured
       * through exports, to the sample (tests/integration/lateSound.int.test.ts).
       *
       * Whatever is not written puts all that follows it early, so
       * `min_hard_comp`: a hole goes in once the sound is 0.03 s off its clock,
       * where ffmpeg's own is 0.1. Five dropped buffers of 50 ms, as a
       * recorder leaves them, put the rest of a film up to 0.1 s ahead of its
       * picture with that one, and with this it is on it at every beep. A sound
       * within 0.03 s of its clock is not touched: in files whose clock is in
       * whole milliseconds and wanders by up to 7 samples, every sample is the
       * one it was. A recording whose clock and samples run 50 parts in a
       * million apart is 0.36 s out at the end of two hours; it is never more
       * than 0.03 out now, by twelve steps of so much silence or so much sound
       * left out.
       */
      `aresample=${sampleRate}:async=1:min_hard_comp=0.03:first_pts=0`,
      trimOpened(clip, fps, runUp, sampleRate),
      /*
       * Tempo before delay: the stretch belongs to the clip, the delay places
       * the stretched result on the timeline. The other order would scale the
       * offset too and slide every slowed clip out of sync.
       */
      ...atempoChain(clipSpeed(clip)),
      /*
       * The voice effect after the speed stretch, before the level.
       *
       * After, because both reach for `atempo` and the two are different
       * intentions: speed changes how long the clip is, and a voice effect
       * changes its pitch while deliberately keeping the length. Running them
       * in one chain rather than combining the ratios keeps that readable —
       * and keeps a slowed clip with a chipmunk voice honest about being both.
       *
       * Before the level, so the fader and the envelope apply to the finished
       * sound rather than being re-scaled by a band filter afterwards.
       */
      ...voiceFilters(clip.voice, sampleRate),
      /*
       * A drawn line is read once per audio frame, and a frame is as long as
       * the file's own packets: 21 ms from a WAV or an AAC file, 96 ms from a
       * FLAC. The 0.2 s edge of a lowered part (volumeStretch.ts) came out in
       * jumps of 1.9 and 7.2 dB; in frames of 256 samples the largest is 0.7,
       * and every sample away from the edges is the one it was (measured
       * through this plan on the Mac). `p=0`: the last frame is not padded.
       */
      hasEnvelope ? 'asetnsamples=n=256:p=0' : null,
      volumeFilter,
      /*
       * Fades after the level, before the delay.
       *
       * After the level so a fade multiplies whatever the envelope drew rather
       * than arguing with it — the two are separate controls and both apply.
       * Before the delay because `afade` is told a time, and until `adelay`
       * runs the clip's stream still begins at zero however far along the
       * timeline the clip sits. Putting these after the delay would need every
       * fade offset by the clip's position, and getting it wrong would push a
       * fade-out past the end of the stream, where it silently does nothing.
       */
      ...fadeFilters(clip),
      /*
       * One delay per channel, repeated — not `:all=1`.
       *
       * `all` arrived in ffmpeg 4.2, and `@ffmpeg-installer` ships an older
       * build on Windows (docs/EFFECTS.md §25), where it is "Option not found"
       * and the whole graph fails to initialise.
       *
       * Simply dropping it would be worse than the error it replaces: a bare
       * `adelay=500` delays only the FIRST channel, so every clip with a
       * timeline offset would play its left channel late and its right on time.
       * Measured — L came back silent for the first 400ms and R still running
       * at −24dB. Eight repeats cover 5.1 and are harmless on stereo, where the
       * extras are ignored.
       */
      delaySamples > 0 ? `adelay=${Array(8).fill(`${delaySamples}S`).join('|')}` : null,
      /*
       * And its samples are the project's, said again behind a change of
       * tempo. One sped-up song alone in the export goes straight into the
       * limiter, which works at 192 kHz, and ffmpeg put the change of rate
       * ahead of the delay: that was counted in samples a quarter as long, and
       * a song due at 3 s was heard at 0.75.
       */
      delaySamples > 0 && clipSpeed(clip) !== 1 ? `aformat=sample_rates=${sampleRate}` : null
    ]
      .filter((x): x is string => x !== null)
      .join(',')
    filters.push(`[${index}:a]${chain}${label}`)
    heard.push({ clip, input, chain: `${chain}${label}` })
    into.push(label)
  }

  /*
   * Every clip's sound, onto the bus its TRACK plays in.
   *
   * A video clip's own sound used to go into the dialogue mix on `hasAudio`
   * alone — no mute check — so muting a video track silenced it in the editor
   * and left it talking in the file. And an audio track could only ever be
   * music or accompaniment, never speech, so a voice-over had nothing ducking
   * for it. Both questions are `isAudible` and `audioRole` now, the same two
   * the preview's mixer asks.
   *
   * A detached clip's sound is skipped outright rather than zeroed: its audio
   * lives on the clip that was lifted off it, and a zero fader would still let
   * a drawn envelope through the `volume === 0 && !hasEnvelope` guard.
   */
  const busFor = (role: AudioRole): string[] =>
    role === 'dialogue' ? dialogueLabels : role === 'music' ? musicLabels : otherLabels

  filmSounds.forEach(({ clip, index, input, runUp, label }) => {
    const track = project.tracks.find((t) => t.id === clip.trackId)
    if (track) addAudio(index, input, clip, label, busFor(audioRole(track)), runUp)
  })
  audioInputs.forEach(({ clip, index, input, runUp }, i) => {
    const track = project.tracks.find((t) => t.id === clip.trackId)
    if (!track) return
    addAudio(index, input, clip, `[aa${i}]`, busFor(audioRole(track)), runUp)
  })

  /** Combine a set of labels into one stream, or null when there are none. */
  const mixInto = (labels: string[], out: string): string | null => {
    if (labels.length === 0) return null
    filters.push(...mixFilters(labels, out, seconds(totalFrames, fps)))
    return out
  }

  const dialogue = mixInto(dialogueLabels, '[dia]')
  const music = mixInto(musicLabels, '[mus]')
  const other = mixInto(otherLabels, '[oth]')

  const finalLabels: string[] = []

  if (music && dialogue) {
    // sidechaincompress rather than a hand-built volume expression: it gives
    // natural attack and release, and a piecewise expression over hundreds of
    // speech spans becomes unreadable and slow.
    filters.push(`${dialogue}asplit=2[dia_out][dia_key]`)
    /*
     * Both inputs pinned to one format, immediately before the filter.
     *
     * `sidechaincompress` will not negotiate its two inputs on its own, and
     * without this it does not merely sound wrong — the graph refuses to
     * initialise and the ENTIRE EXPORT fails:
     *
     *     The following filters could not choose their formats:
     *     Parsed_sidechaincompress_18
     *     Error reinitializing filters!
     *
     * Every clip chain already ends in `aformat=sample_fmts=fltp:
     * channel_layouts=stereo` followed by `aresample=48000`, which looks like
     * enough and is not: `aresample` converts the samples without pinning the
     * rate for the negotiation, so the two branches arrive with rates the
     * filter cannot reconcile. Naming `sample_rates` here is what fixes it.
     *
     * This shipped. Ducking is set by the Director on every ad it builds
     * (`director/apply.ts`), so every one of those exports died at the
     * filtergraph — and no test caught it because the duck was only ever
     * checked as a STRING. It is rendered now: tests/integration/mix.int.test.ts.
     */
    const pinned =
      `aformat=sample_fmts=fltp:channel_layouts=stereo:` +
      `sample_rates=${sampleRate}`
    /*
     * And the key runs to the END, not to the last word.
     *
     * `sidechaincompress` stops when its sidechain stops, so a voiceover that
     * finishes before the music did took the music with it: rendered and
     * measured, the mix held -23.4 dB while the voice ran and dropped to -91 —
     * digital silence — for every second after it. A thirty-second ad with a
     * twenty-second read came out with ten seconds of nothing.
     *
     * Padding the key with silence keeps the compressor running, and silence
     * is below the threshold, so the music simply comes back up. `apad` bounded
     * by `atrim` rather than `apad:whole_dur`, which is 4.2 and dies on the
     * Windows build (docs/EFFECTS.md §25).
     */
    const full = seconds(totalFrames, fps)
    filters.push(`[dia_key]${pinned},apad,atrim=end=${full}[dia_keyf]`)
    filters.push(`${music}${pinned}[musf]`)
    // The settings live in render/duck.ts, because the preview's own ducker
    // reads the same ones — two sets of numbers is how a preview comes to teach
    // a balance the export does not deliver.
    filters.push(`[musf][dia_keyf]${duckFilter()}[ducked]`)
    finalLabels.push('[dia_out]', '[ducked]')
  } else {
    if (dialogue) finalLabels.push(dialogue)
    if (music) finalLabels.push(music)
  }
  if (other) finalLabels.push(other)

  const audioLabels = finalLabels
  const onlyProps = onlyPropsHeard(heard.map(({ clip }) => clip))
  let measure: RenderPlan['measure'] = null

  if (request.only === 'picture') {
    // Its sound is a file of its own.
  } else if (audioLabels.length === 0) {
    /*
     * Silence keeps the output shape identical whether or not anything has
     * audio, so downstream tools never see a video-only file by surprise.
     *
     * No `d=` on it, deliberately. `anullsrc` gained a duration option in
     * ffmpeg 4.2, and `@ffmpeg-installer` ships a DIFFERENT ffmpeg per
     * platform — 4.4 on macOS arm64, older on Windows. So the option is
     * present on the machine this was written on and missing on the one it
     * shipped to, where every single render died with "Option 'd' not found"
     * before a frame was encoded.
     *
     * It was never needed anyway: the output already carries `-t`, which is
     * what actually bounds the stream. Measured both ways on the same graph —
     * 4.00s with the option and 4.00s without it.
     *
     * The wider lesson is in docs/EFFECTS.md §25: anything reached for here has
     * to exist in the OLDEST bundled build, not the newest.
     */
    filters.push(
      `anullsrc=channel_layout=stereo:sample_rate=${sampleRate}[aout]`
    )
  } else {
    /*
     * Loudness goes last, on the finished mix, or it is not loudness.
     *
     * The measurement is of everything together — normalising a clip before
     * the music joins it would target a number that stops being true the
     * moment anything else is added.
     *
     * The silence branch above is deliberately left alone. `loudnorm` on
     * silence measures `-inf` LUFS, and asking for a finite target from that
     * is a request to amplify nothing by an unbounded amount.
     *
     * And props' sounds alone are never given to the single pass, which would
     * flatten them (`onlyPropsHeard`): with no gain from main they are left as
     * they are.
     */
    const loudness = loudnessFilters(project.settings.loudness, sampleRate, onlyProps && request.mixGain === undefined ? null : request.mixGain)
    /*
     * A range's front comes off the MIX, before loudness.
     *
     * After it, `loudnorm` would have spent the whole stretch before the in
     * point listening to silence — its dynamic mode rides the gain up through
     * it — and the range would open on a lurch. Trimmed first, it measures only
     * what is actually in the file. The silence branch needs no trim: silence
     * from zero is the same silence, and `-t` bounds it.
     */
    const trim = trimFrom === null ? [] : [`atrim=start=${trimFrom}`, 'asetpts=PTS-STARTPTS']
    const after = [...trim, ...loudness]
    if (isLoudnessTarget(project.settings.loudness)) {
      const sound = [
        ...heard.map(({ chain }, i) => `[${i}:a]${chain}`),
        ...filters.slice(soundFrom + heard.length),
        ...mixFilters(audioLabels, '[amixed]', seconds(totalFrames, fps)),
        // The end too: the file stops at its `-t`, but one clip alone runs on past an out point, and the meter would hear it.
        `[amixed]${[...trim, `atrim=end=${seconds(outputFrames, fps)}`, ...loudness, MIX_METER].join(',')}[aout]`
      ]
      measure = [
        '-hide_banner', '-nostdin', '-loglevel', 'info',
        // The export's own inputs: the chain takes the run-up off again, and an input opened without one lost its first 0.2 s to that.
        ...heard.flatMap(({ input }) => input),
        '-filter_complex', sound.join(';'),
        '-map', '[aout]', '-f', 'null', '-'
      ]
    }
    if (after.length === 0) {
      filters.push(...mixFilters(audioLabels, '[aout]', seconds(totalFrames, fps)))
    } else {
      filters.push(...mixFilters(audioLabels, '[amixed]', seconds(totalFrames, fps)))
      filters.push(`[amixed]${after.join(',')}[aout]`)
    }
  }

  const { only } = request
  if (only === 'sound') {
    // The graph's own sound with its inputs counted anew, as the measuring run has it. After the globals, which are all that stands in front of the inputs.
    args.splice(GLOBALS.length, Infinity, ...heard.flatMap(({ input }) => input))
    filters.splice(0, Infinity, ...heard.map(({ chain }, i) => `[${i}:a]${chain}`), ...filters.slice(soundFrom + heard.length))
  }
  args.push(
    '-filter_complex', filters.join(';'),
    ...(only === 'sound' ? [] : ['-map', '[vout]']),
    ...(only === 'picture' ? [] : ['-map', '[aout]']),
    // The graph's own duration is authoritative; without this a held audio
    // stream can run past the picture.
    '-t', seconds(outputFrames, fps),
    ...encoderArgs(spec, width * height, only),
    /*
     * The container named outright, not left to the file's extension: ProRes
     * cannot go in an MP4, and a name typed as `.mp4` before switching codec
     * must not be what decides. The renderer fixes the name to match as well.
     */
    '-f', containerFor(spec.encoder, spec.container),
    outputPath
  )

  return { args, durationFrames: outputFrames, clips: entries, onlyProps, measure }
}
