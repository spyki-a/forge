import { isNeutralBalance } from './render/whiteBalance'
import type { ChromaKey } from './render/chromaKey'
import type { MediaKind } from './types'
import type { KeyframeTracks } from './render/keyframes'
import { isNeutralCurves, type Curves } from './render/colourCurve'
import { DEFAULT_LOUDNESS } from './render/loudness'
import type { PaperSpec } from './render/paper'
import type { CarouselClipSpec } from './render/carousel'
import type { Mask } from './render/mask'
import type { ClipShadow } from './render/shadow'
import type { Transcript } from './transcript'
import type { CaptionLooks } from './captions/looks'
import type { VoiceEffect } from './render/voice'
import type { AssetVision } from './director/eyes'
import type { SubjectTrack } from './reframe/types'
import type { HalfOffsets } from './reframe/path'
import type { GraphicSpec } from './graphics/template'
import type { Cutout } from './cutout'
import type { PosterList, PosterPart, TalkList } from './posters/types'
/*
 * A value import, unlike every other one above, and safe: `render/speed.ts`
 * takes only TYPES from this file, so the edge is one-way at runtime. It is
 * worth the asymmetry — the alternative is a second copy of "how much source
 * does a timeline frame eat", and the first copy of that already drifted.
 */
import { clipRamp, clipRateAt, clipSpeed, maxDurationAtSpeed, sourceFrameAt, sourceFramesFor } from './render/speed'

/**
 * Everything on the timeline is measured in whole frames at the project frame
 * rate. Seconds are a display concern only — floating-point positions drift and
 * make cuts land a frame off, which is exactly the bug you cannot debug later.
 */
export type Frames = number

export interface ProjectSettings {
  width: number
  height: number
  fps: number
  sampleRate: number
  /**
   * Integrated loudness target for the export, in LUFS. Absent means off.
   *
   * Absent rather than a number so a project saved before this existed keeps
   * sounding exactly as it did. New projects get `DEFAULT_LOUDNESS`; see
   * render/loudness.ts for how it is reached: the finished mix is heard first,
   * and one gain is laid on the whole of it.
   */
  loudness?: number
}

export interface CaptionSettings {
  enabled: boolean
  /** Id from CAPTION_STYLES. */
  styleId: string
  /** User edits layered over the preset; see resolveStyle. */
  overrides?: Record<string, unknown>
  /**
   * Where the lines sit (docs/CLIPS.md §5.4). Absent, or 'style', is the
   * style's own position, as every project before Smart placement had it.
   * 'smart' keeps them off the subject's face: one third per shot, chosen
   * from the clip's subject track (reframe/freeSpace.ts), the same on every
   * route — libass, the canvas bake and the preview (captions/smart.ts).
   */
  placement?: 'style' | 'smart'
  /**
   * Caption looks in turn (the clip maker's lane 3): absent is one look, the
   * style's, as every project before it had; 'smart2' or 'smart3' is two or
   * three looks made from the style, changing every 5 lines
   * (captions/looks.ts, the one reader that draws, asked by every route;
   * My look, shared/look.ts, saves and applies it with the caption style).
   */
  looks?: CaptionLooks
}

export interface MediaAsset {
  id: string
  path: string
  /**
   * The same file, expressed relative to the PROJECT's folder.
   *
   * Set when the asset sits under the folder the project was saved into, which
   * is the case worth handling: footage that travels with the project. On open,
   * an absolute path that no longer resolves is retried through this, so
   * moving the whole folder — or opening it on the other machine — simply
   * works. Absent when the asset lives elsewhere, where a relative path would
   * be `../../..` segments that stop meaning anything the moment either end
   * moves.
   */
  relativeTo?: string
  /**
   * The file the user imported, when `path` is a converted copy of it.
   *
   * An AVIF or HEIC still is converted to a PNG under the app's cache on
   * import (main/imports.ts), because the bundled ffmpeg cannot open it. The
   * PNG is what ffmpeg reads; THIS is the file the project travels with — the
   * relative path, relinking and "already imported" all follow it, and the
   * copy is remade from it when the cache is gone.
   */
  source?: string
  /**
   * The rule that brought this asset into the pool — the Director's sound
   * design, for a library sound it placed (director/sound.ts). Removed with
   * that rule's clips when nothing else uses it; an asset the user imported,
   * even of the same file, carries no rule and stays.
   */
  broughtBy?: string
  /**
   * The file is not where the project says it is. RUNTIME ONLY.
   *
   * Never written to a project file: it describes this machine at this moment,
   * and a saved `offline: true` would mark an asset missing on a machine where
   * it is present. Every surface reads it — a badge in the pool, a card in the
   * preview instead of black, a striped clip on the timeline — so a missing
   * file looks like a missing file rather than like the app being broken.
   */
  offline?: boolean
  name: string
  kind: MediaKind
  /** Source length in project frames. Stills get a nominal length. */
  durationFrames: Frames
  /**
   * The picture's size as its frames ARRIVE — upright. A phone clip stored
   * 1920×1080 with a 90° display matrix is 1080×1920 here, because both
   * bundled ffmpegs and the preview's `<video>` turn it as they decode
   * (src/main/ffmpeg/probe.ts, `uprightSize`; docs/CLIPS.md §3.1). A JPEG
   * tagged with an EXIF orientation is turned into the converted cache at
   * import, and this is the turned copy's size (src/main/imports.ts).
   */
  width: number | null
  height: number | null
  /**
   * The quarter turns the decoder gives the stored picture, clockwise: 90,
   * 180 or 270. Absent for an upright file (and for every asset imported
   * before 2026-10-08, whose size is the coded one). A record of the file,
   * not an instruction: `width`/`height` already account for it, and nothing
   * in the render applies it, because ffmpeg turns the frames itself.
   */
  rotation?: number
  /** Source frame rate; null for audio and stills. */
  fps: number | null
  hasVideo: boolean
  hasAudio: boolean
  size: number
  /**
   * Baked frames, when the editor DREW this asset moving.
   *
   * Animated text is the only producer today: the renderer paints the frames
   * that actually move and writes them numbered, and `path` stays the settled
   * still so anything wanting one picture still finds one. The export reads the
   * sequence and holds its last frame for the rest of the clip, so what it costs
   * is set by how long the movement lasts rather than by how long the words are
   * on screen.
   */
  frames?: {
    /** An ffmpeg image2 pattern, e.g. `…/clip.seq/%05d.png`, numbered from 0. */
    pattern: string
    count: number
    /**
     * The part of the output frame the export's bake drew, in its pixels: the
     * box route (docs/CLIPS.md §6.1 (box), §6.3). To be written only by the
     * export's own bake once that route is built, for a clip placed at the
     * identity; absent, the clip's own box.
     */
    box?: { x: number; y: number; width: number; height: number }
  }

  /**
   * A greyscale video holding this asset's alpha, beside `path`.
   *
   * Clip stickers only. H.264 4:2:0 cannot carry an alpha channel at all, so a
   * keyed cut-out ships as a PAIR — colour here, matte there — recombined with
   * `alphamerge` at render. The colour file still has the green background in
   * its RGB; the matte is what hides it.
   *
   * On the ASSET rather than the clip, because it is a property of the file and
   * travels with every copy of it. `clip.matte` is a different thing entirely:
   * that points at another clip on the timeline.
   */
  matte?: string

  /**
   * Where the file came from, credited — a clip from a link carries its
   * video's title, channel and page (docs/CLIPS.md §3b.4, §8.5). Written with
   * the asset in Clip it's one undo step, and saved with it like any field.
   */
  credit?: AssetCredit

  /** The Transcript tile's Speaker field: a lower third's `name`, a quote's speaker (docs/CLIPS.md §6.1, §6.6; §16.31). */
  speaker?: string

  /**
   * The Upload panel's folder this file is in, by name (`Project.folders`);
   * absent for none. Project data only: never a folder on disk, never joined
   * into a path (shared/edit/folders.ts).
   */
  folder?: string

  /**
   * The app brought this file, not the person: a Library sticker, prop or
   * picture, or a still the editor rendered (an adjustment layer, a colour
   * card, a title). Set by main's 'assets:place' on everything it places, and
   * on open for an older project's files that sit in the app's own folders
   * (main/assets/libraryMark.ts). Never one of the person's pictures: the
   * Director never casts it as a shot and the photo tools never take it
   * (director/menu.ts poolOf, edit/photos.ts isPhoto; docs/BETA.md R2 item 2).
   * Not `broughtBy`: the Clear sweeps delete an unused `broughtBy` asset.
   */
  library?: true

  /**
   * Left out of the Director's ad by the person, while staying in the project
   * (the switch on each row of the Director's pictures; docs/BETA.md R2 item
   * 3). Absent is in. The Director only: the photo tools are other tools, and
   * a switch in one panel quietly changing another would surprise.
   */
  leaveOut?: true

  /**
   * One half of another file's sound, made by Split vocals and music
   * (edit/splitVocals.ts). The one way a half is known: its path says nothing
   * once the project is on another computer, and its name is the person's.
   */
  half?: AssetHalf

  /** A printed picture, and what it was printed from (cutout.ts). Never one of the person's photos: it is `library` too. */
  cutout?: Cutout
}

/** Which half of a split sound. */
export type HalfPart = 'vocals' | 'music'

export interface AssetHalf {
  /** The id of the asset whose sound was split. It may have left the project since. */
  of: string
  part: HalfPart
  /** Where in that asset's file this half begins, in ms, on a whole second. It runs for its own asset's `durationFrames`. */
  fromMs: number
}

/**
 * Whether a file has sound to transcribe: not a picture, and ffprobe found an
 * audio stream in it (`hasAudio`, main/assets.ts). A silent screen recording
 * has none, so Transcribe is not offered for it (fine-tuning Round 6, item
 * 12). It says nothing of whether the stream is quiet: the probe cannot know.
 */
export function hasSound(asset: Pick<MediaAsset, 'kind' | 'hasAudio'>): boolean {
  return asset.kind !== 'image' && asset.hasAudio
}

/**
 * An asset's credit (docs/CLIPS.md §8.3). M0 brings the one a link's clip
 * always needs, source `'link'`; step 5 widens `source` and adds the licence
 * its outside pictures carry.
 */
export interface AssetCredit {
  source: 'link'
  /** The video's title, as the site gives it. */
  title: string
  /** The channel, or the uploader when there is no channel; null when neither printed. */
  author: string | null
  /** The video's own page (`webpage_url`). */
  pageUrl: string
  /** The credit line as shown: `<title> — <channel>, <url>`. */
  line: string
  /** A link's clip is credited by courtesy; step 5's licences set this. */
  attributionRequired: boolean
  /** When the details were read, ISO 8601. */
  fetchedAt: string
}

export interface Transform {
  /**
   * Offset from centre, as a fraction of HALF the canvas.
   *
   * So `1` is the full half-width — 960px at 1080p — and `0.5` is a quarter of
   * the canvas across. Not pixels, which is what this said until an exporter
   * was written against it: the units are three orders of magnitude apart at
   * 1080p, and every position it produced would have been wrong without being
   * obviously wrong.
   *
   * The unit is deliberate. It makes the value resolution-independent, which is
   * what lets a clip keep its position when the project is re-framed from 16:9
   * to 9:16 — and `clipBox` (render/plan.ts) is the single place it is turned
   * back into pixels: `(x * canvas.width) / 2`. `gridCells` relies on exactly
   * this when it derives `x: (2 * bx0 + boxW - canvas.width) / canvas.width`.
   */
  x: number
  /** As `x`, but a fraction of half the canvas HEIGHT. */
  y: number
  scale: number
  /**
   * Vertical scale, when it differs from `scale`.
   *
   * A filmstrip panel is a quarter of the frame wide and all of it tall, which
   * one uniform scale cannot say. Absent means square with `scale`, so every
   * existing clip is unaffected.
   */
  scaleY?: number
  /**
   * How the source fills its box.
   *
   * `contain` (the default, and what every clip did before) letterboxes to fit.
   * `cover` fills the box and crops the overflow — which is the only sensible
   * thing for a narrow panel, since a landscape photo letterboxed into a tall
   * strip is a thin band floating in black.
   */
  fit?: 'contain' | 'cover'
  rotation: number
  opacity: number
}

/**
 * The grade on a clip.
 *
 * The three sliders match ffmpeg's `eq` exactly — brightness is an offset around
 * 0, contrast and saturation are multipliers around 1 — so the neutral state is
 * also the identity and a clip that has never been graded costs no filter.
 */
export interface ColorAdjust {
  /** -1..1, an offset. */
  brightness: number
  /** 0..3, a multiplier. 1 is untouched. */
  contrast: number
  /** 0..3, a multiplier. 0 is greyscale. */
  saturation: number
  /**
   * White balance, −1..1 each, applied FIRST: correct the light, then grade.
   * Temperature + is warm, − cool; tint + magenta, − green. Absent is neutral.
   * See render/whiteBalance.ts — one set of gains for the preview and the file.
   */
  temperature?: number
  tint?: number
  /**
   * Per-channel curves — the grading tool, before any look.
   *
   * Lift the shadows, roll off the highlights, put a little blue in the blacks.
   * Applied after the three sliders and before the LUT, which is the order every
   * grading tool uses: correct, shape, then style.
   */
  curves?: Curves
  /**
   * A 3D LUT laid over the top, as every grading tool ships them.
   *
   * Applied after the three sliders, which is the order Resolve and CapCut both
   * use: correct the picture first, then put the look on it.
   */
  lut?: LutRef
}

export interface LutRef {
  /** Absolute path to a .cube file. */
  file: string
  /** For the UI — a filename is not always the name of the look. */
  name?: string
  /** 0..1. CapCut calls this Intensity; a look at full strength is rare. */
  intensity: number
}

/**
 * The reframe rectangle, in SOURCE pixels. This is what auto-reframe computes and
 * what the user drags in the NLE when the crop lands on the wrong person.
 * Undefined means "use the whole frame".
 */
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export type MomentKind = 'zoom-punch' | 'whip-blur' | 'light-burn' | 'depth-push' | 'kinetic-type'

/**
 * A moment's spec (render/moment.ts decides its frames and parameters; the
 * renderer's momentCanvas.ts draws it).
 */
export interface MomentSpec {
  kind: MomentKind
  /** The shot it bridges FROM — absent for a single-shot moment (a depth push). Clip ids, resolved by the Director from the engine's slots. */
  from?: { clipId: string }
  /** The shot it lands on: its picture is the moment's last frame. */
  to: { clipId: string }
  /** 0.3–0.7 s over a cut; 1.5–3 s for a depth push. */
  seconds: number
  /** The coherence dial, 0..1. */
  intensity: number
  /** For the procedural ones — stored, never Math.random at draw time. */
  seed: number
  /** Kinetic type only. */
  text?: string
  version: number
}

export const DEFAULT_TRANSFORM: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }
export const DEFAULT_COLOR: ColorAdjust = { brightness: 0, contrast: 1, saturation: 1 }

/**
 * What the Colour section's Reset writes: every field `isNeutralGrade` looks
 * at, set back to nothing.
 *
 * Reset used to spread DEFAULT_COLOR, which has only the three sliders — so a
 * clip with curves or a white balance kept them, the grade stayed on, and the
 * Reset button stayed on screen having done nothing.
 */
export const NEUTRAL_COLOR_PATCH: Partial<ColorAdjust> = {
  ...DEFAULT_COLOR,
  temperature: undefined,
  tint: undefined,
  curves: undefined,
  lut: undefined
}

/** True when a grade would change nothing, so the render can skip it entirely. */
export function isNeutralGrade(color: ColorAdjust | undefined): boolean {
  if (!color) return true
  if (color.lut?.file && color.lut.intensity > 0) return false
  if (!isNeutralCurves(color.curves)) return false
  if (!isNeutralBalance(color.temperature, color.tint)) return false
  return (
    Math.abs(color.brightness) < 0.001 &&
    Math.abs(color.contrast - 1) < 0.001 &&
    Math.abs(color.saturation - 1) < 0.001
  )
}

/** True when only the LUT is doing anything — the eq filter can be skipped. */
export function isNeutralEq(color: ColorAdjust | undefined): boolean {
  if (!color) return true
  return (
    Math.abs(color.brightness) < 0.001 &&
    Math.abs(color.contrast - 1) < 0.001 &&
    Math.abs(color.saturation - 1) < 0.001
  )
}

export interface Clip {
  id: string
  assetId: string
  trackId: string
  /** Position of the clip's first frame on the timeline. */
  start: Frames
  /** Length on the timeline. */
  duration: Frames
  /** Offset into the source media of the clip's first frame. */
  inPoint: Frames
  volume: number
  transform: Transform
  color: ColorAdjust
  /**
   * Static reframe rectangle. Keyframed crop paths arrive with the NLE.
   *
   * On a clip that FOLLOWS its subject (`follow`), this is the followed
   * crop's one size at the position on the clip's first frame — what a
   * consumer that knows nothing of following gets. The export and the
   * preview read the followed crop itself, compiled every time from the
   * file's subject track (reframe/keys.ts `followKeys`).
   */
  crop?: CropRect
  /**
   * The crop follows the subject (docs/CLIPS.md §4.7): this marks a clip
   * whose crop is derived from `Project.subjects[assetId]` every time it is
   * read, never stored as keys, so a speed change, a ramp, a frame-rate
   * change, a trim or a split cannot leave it stale. Footage only. Both
   * halves of a split keep it.
   */
  follow?: ClipFollow
  /**
   * Playback rate. 1 is untouched; below 1 is slow motion.
   *
   * The source range stays where it is and `duration` changes instead, which is
   * what makes half speed show the same footage over twice the time. See
   * render/speed.ts — the frames consumed are always `duration × speed`.
   */
  speed?: number
  /**
   * A speed ramp across the whole clip: the rate goes from `from` to `to`,
   * linearly over the footage it plays (0.25–4). Footage only, and exclusive
   * with `speed`. One `setpts` with a `log` in it, not a stack of clips
   * (docs/EFFECTS.md §18); the frames consumed are `duration × rampRate` —
   * render/speed.ts. A ramped clip's own sound is not played: atempo cannot
   * follow a curve, and the music carries the moment.
   */
  ramp?: { from: number; to: number }
  /**
   * A held frame — a freeze. The clip shows its in-point frame for its whole
   * length: one frame decoded, held with `tpad` (render/plan.ts), no sound.
   * A freeze in a shot is three clips, the shot up to the frame, the hold, and
   * the shot resuming (`freezeFrame`), because `tpad` can only pad a stream's
   * start or end, never hold its middle and go on.
   */
  hold?: true
  /**
   * A voice effect on this clip's sound — chipmunk, monster, phone call.
   *
   * Pitch WITHOUT tempo, so the clip is exactly as long as it was and nothing
   * after it on the timeline moves. See render/voice.ts. Absent means the
   * sound is untouched, which is every clip made before this existed.
   */
  voice?: VoiceEffect
  /**
   * Frames of fade at the head and the tail of the clip's sound.
   *
   * Deliberately NOT the same thing as the `volume` envelope, and multiplied
   * with it rather than replacing it: the envelope says *quiet it here*, a
   * fade says *do not start or stop abruptly*. See render/audioFade.ts.
   *
   * In frames like everything else on the timeline, so a fade survives being
   * re-timed the same way a cut does. Absent means no fade, which is what
   * every clip made before this had.
   */
  fadeIn?: Frames
  fadeOut?: Frames
  /**
   * Invent the in-between frames rather than repeating them.
   *
   * Only meaningful below 1× — speeding up discards frames and has nothing to
   * interpolate. Measured at 41× the render cost, so it is never the default.
   */
  smoothSlow?: boolean
  /**
   * Take a handheld shake out (render/steady.ts). Footage only; applied in the
   * export — the preview shows the clip as it was shot.
   */
  steady?: boolean
  /**
   * A shape on the picture, and something that happens only inside it.
   *
   * Distinct from `matte`, which takes its shape from another clip on the
   * timeline: this one is a drawn region belonging to this clip alone, and it
   * carries a verb — blur inside, colour inside, or show only inside. See
   * render/mask.ts for why a video editor's toolbox is a mask toolbox and not a
   * paint toolbox.
   */
  mask?: Mask
  /** A shadow under the clip, or a glow round it (render/shadow.ts). One of the two; absent when neither. */
  shadow?: ClipShadow
  /**
   * Transition into this clip. The clip genuinely overlaps the one before it by
   * `durationFrames` — that overlap IS the transition, and the compositor draws
   * this clip over the previous one for its duration.
   */
  transitionIn?: {
    id: string
    durationFrames: Frames
    /**
     * Made by hand with the overlap taken from the clip before's tail
     * (`handTransition`): Cut shortens that clip back and moves nothing.
     * Absent on a transition that closed the track up, and on every
     * automation's and older project's, whose Cut behaves as it always did.
     */
    anchored?: boolean
  }
  /**
   * A title card generated from an SVG template.
   *
   * The clip's asset points at a PNG rendered from this; `version` increments on
   * every edit so the preview knows the bytes changed even though the path did
   * not.
   *
   * `pin`: drawn at the edge its template draws at in a taller frame (a header
   * at the top, a footer at the bottom; main/titles.ts `templateEdge`) rather
   * than centred. Written only when a title is placed (Round 5 item 8), so a
   * title already in a saved project is drawn where it always was.
   */
  title?: { template: string; texts: string[]; version: number; pin?: true }
  /**
   * Plain text, with no template behind it.
   *
   * The title system needs an SVG file with placeholders in it, which meant
   * there was no way to simply write a word — and so nothing to put behind a
   * subject, which is what the whole sandwich exists for. `version` increments
   * on every edit so the preview knows the PNG changed although its path did
   * not.
   */
  text?: TextSpec
  /**
   * A card of colour, flat or mixed.
   *
   * Text needs something to sit on when there is no footage under it, and a
   * matte or a colour wash between shots is an ordinary editing move. Cheaper
   * and clearer as a real clip than as a special case in the renderer.
   */
  solid?: SolidSpec
  /**
   * A run of newspaper clippings with a word highlighted across them.
   *
   * Like `text`, this is a clip that DRAWS itself rather than one that shows a
   * file: the pages are baked to a numbered PNG sequence with alpha and held
   * by `tpad`, so it composites over footage with no green screen. See
   * render/paper.ts for the layout and docs/PAPER.md for why this look and not
   * the other three on the reference site.
   */
  paper?: PaperSpec
  /**
   * Photographs on a ring, in 3D.
   *
   * Like `text` and `paper`, a clip that DRAWS itself: the ring is rendered
   * with three.js and baked to a numbered PNG sequence with alpha, so nothing
   * in the export knows three.js exists. See render/carousel.ts for the
   * geometry, which imports none of it.
   */
  carousel?: CarouselClipSpec
  /**
   * A moment (docs/PLAN.md §7): a short three.js-drawn bridge over a cut — a
   * zoom punch, a whip blur, a light burn — or a depth push into one photo.
   * Drawn live in the preview and baked to frames for the export, exactly as
   * the card ring is, so preview and export cannot disagree. Its last frame
   * is the incoming shot's picture, so the hand-off beneath it is invisible.
   */
  moment?: MomentSpec
  /** A graphic clip's spec: what it draws, when and where (docs/CLIPS.md §6.1). */
  graphic?: GraphicSpec
  /**
   * A sound clip's graphic clip id: the sound the app placed for that graphic
   * (docs/CLIPS.md §6.1, §6.14). Or its prop's: the one a prop of the app's own
   * brought (edit/propSounds.ts), told apart by its rule (`isPropSound`).
   */
  forGraphic?: string
  /** A prop whose sound was deleted by hand: turning Prop sounds off and on again does not bring it back. */
  propSoundOff?: true
  /** The sound this prop had when Prop sounds was turned off, for when it is on again; or while there is no track for it. */
  propSoundWas?: PropSoundWas
  /** The level the app gave this sound of a prop, for what it is heard with (edit/propSoundLevel.ts). While its fader still stands there, nobody has touched it. */
  propSoundLevel?: number
  /**
   * Set when an automation rule created this clip.
   *
   * Re-running a rule replaces its previous output rather than stacking a second
   * copy on top, and it lets the UI show *why* something appeared — which is
   * what keeps an automated edit auditable rather than mysterious.
   */
  generatedBy?: { rule: string; reason: string }
  /**
   * What this clip's length and fade were BEFORE the director shortened it.
   *
   * The director trims the music to the ad it built. That is an edit to a
   * clip the user placed, not a clip the director made, so `clearGenerated`
   * cannot undo it by removing clips — and without a record, Clear leaves the
   * song cut short and every later run builds its menu from the shorter clip,
   * so the ad can only ever shrink. Stamped once, on the first trim, and
   * restored and removed by `clearDirector`. See shared/director/apply.ts.
   */
  directorTrim?: {
    duration: Frames
    fadeOut?: Frames
    /** The volume envelope on this clip is the Director's silence (sound.ts), and goes with the ad. */
    silenced?: true
  }
  /**
   * The posters ended this song with the last of them (posters/songWhole.ts).
   * Both in seconds of its file, so a head that is trimmed or another speed
   * leaves them what they are: where it stops now, and where it stopped when
   * the person had it. One that stops anywhere else was given that end by hand.
   */
  postersEnd?: {
    at: number
    was: number
    /** How long it faded there. */
    fade?: number
    /** The pieces of the song that came after that end, back on Clear: each `start` is counted from where this clip ended when it was whole. */
    rest?: Clip[]
  }
  /**
   * Camera move across a still.
   *
   * Without it a photo reel is a slideshow: a static image held for two seconds
   * reads as dead air however well the cut lands on the beat. Two moves are not
   * enough either — alternating push/pull down a reel is itself a pattern the
   * eye picks up within four shots, which is why the repertoire is wide.
   */
  motion?: Motion
  /**
   * Animated position, as points the clip travels between.
   *
   * Position only, deliberately. Overlay `x`/`y` take expressions in `t` and
   * the transition system already relies on that, so this is proven ground.
   * Animated SIZE is not here: `scale` with `eval=frame` re-evaluates but does
   * not follow its own expression — measured, a width that should have grown
   * from 192px to 495px shrank to 138px instead. That is the same trap as
   * `crop` resolving w/h once, and it is not something to build on.
   *
   * `frame` is relative to the clip's own start, so moving a clip does not
   * rewrite its path.
   */
  path?: PathPoint[]
  /**
   * Values that change over the clip — zoom, rotation, opacity.
   *
   * Position is not here: the motion path already animates it and has presets,
   * and two mechanisms for one property would be two things to disagree.
   */
  keyframes?: KeyframeTracks
  /**
   * Take this clip's alpha from another clip's brightness.
   *
   * Text as a window onto footage — the trailer look where a photograph moves
   * inside block letters. The mechanism is `alphamerge`, the same filter the
   * mask transitions already use; what is new is that the mask is a clip on the
   * timeline rather than a file in the library, so it can be typed and moved.
   */
  matte?: { clipId: string }
  /**
   * This clip is only a shape for another clip's matte, never drawn itself.
   *
   * It stays an ordinary clip on the timeline — visible, selectable, editable —
   * because the whole point is being able to retype the word and see the fill
   * follow.
   */
  matteOnly?: boolean
  /**
   * A grade applied to everything on the tracks BELOW it.
   *
   * Resolve's adjustment clip, and the shape of it is the elegant part: the
   * track position decides which layers are included, the horizontal duration
   * decides when. One object carrying two different meanings on two axes.
   *
   * It is never drawn itself — it has no picture — so the clip's own colour is
   * the grade, and its media is a transparent card that exists only to make it
   * an ordinary, draggable, trimmable clip like everything else.
   */
  adjustment?: boolean
  /**
   * A chroma key — green or blue screen — and its despill. Keyed on the
   * ungraded picture and multiplied into the clip's own alpha; one set of
   * numbers for the preview and the file (render/chromaKey.ts).
   */
  key?: ChromaKey
  /**
   * This clip's sound has been lifted onto an audio track of its own.
   *
   * The picture stays; the render and the preview skip this clip's audio
   * entirely, and the audio clip beside it carries the level, the envelope and
   * the fades. A FLAG rather than `volume: 0`, deliberately: the render keeps a
   * zero-volume clip that has a volume envelope — `volume === 0 && !hasEnvelope`
   * is the guard — so zeroing the fader would have left a drawn envelope still
   * speaking in the file.
   */
  audioDetached?: boolean
  /**
   * The Mute button's flag: the clip's own sound is not played, in the preview
   * or the file, whatever the fader or a drawn volume line says. A FLAG rather
   * than `volume: 0` for the reason `audioDetached` is one: a line drawn over a
   * zero fader is heard (a sticker is brought back that way), so a mute that
   * wrote 0 said "Muted" over a clip that still played. True or absent.
   */
  muted?: boolean
  /**
   * Which depth planes this clip draws.
   *
   * Text behind a person needs the background and the subject to sit on either
   * side of the text in the compositing order, and a clip is one stream — so
   * the photo becomes TWO ordinary clips: one drawing `background`, one drawing
   * `front`, with the text on a track between them.
   *
   * Ordinary, visible, deletable clips rather than a hidden mode: you can see
   * why the text is behind the subject by looking at the timeline, and you undo
   * it by deleting a clip. See docs/AUTOMATION.md §6.
   */
  planes?: 'background' | 'front'
  /** One of a poster's clips (posters/types.ts). A pasted copy has none, so Build again and Clear never take it. */
  poster?: PosterPart
}

/** `Clip.follow` — what the user asked of a followed crop, on top of the file's measured track. */
export interface ClipFollow {
  /** What to look for in a shot no face leads (Florence-2's grounding, §4.5). */
  phrase?: string
  /**
   * The user's drags: by a shot's `startMs` as the track writes it, a share
   * of the crop's free-axis length, added after the solve (§4.6 rule 8), so
   * a change of aspect keeps the drag's intent rather than its pixels.
   */
  offsets?: Record<number, number>
  /** A two-up shot's drags, the same way: each half's own, shares of the half on each axis. */
  halfOffsets?: Record<number, HalfOffsets>
  /** Stack two people (§4.8). Absent means on. */
  twoUp?: boolean
  /** Bumped on every change to the above, so whatever is keyed on it re-reads. */
  version: number
}

/** One word of a card in a colour of its own; checked in one place, render/wordColour.ts. */
export interface WordColour {
  /** Which word, counted as `TextSpec.highlight.word` is. */
  word: number
  /** '#rrggbb'. */
  color: string
}

export interface TextSpec {
  content: string
  /** Font family name, resolved against the catalogue's fonts. */
  font: string
  /** Cap height as a fraction of canvas height, so it scales with the canvas. */
  size: number
  color: string
  align: 'left' | 'center' | 'right'
  /** Where the block sits vertically. `lower` is the lower-third convention. */
  position: 'top' | 'center' | 'lower'
  weight: number
  /**
   * Letter spacing, as a fraction of the font size.
   *
   * The single biggest lever on whether type reads as cinematic. Wide tracking
   * with capitals is the film-title look; tight tracking builds tension. A
   * default of zero is what makes text look like a caption rather than a title.
   */
  tracking: number
  /** Capitals pressurise; lowercase is approachable. */
  uppercase: boolean
  /**
   * Soft drop shadow opacity, 0..1.
   *
   * Preferred over an outline: the craft guidance is that thick shadows and
   * harsh strokes both look poor, and that a soft semi-transparent shadow is
   * what lifts letters off a busy background.
   */
  shadow: number
  /** Outline width as a fraction of the font size; 0 for none. */
  stroke: number
  strokeColor: string
  /**
   * A look from the style library: gradient fill, glow, outline, metallic.
   *
   * Separate from `font` on purpose — a style is a recipe and a font is a face,
   * and keeping them independent is what turns two dozen styles across fifty
   * faces into twelve hundred looks instead of twelve hundred presets. See
   * render/textStyle.ts.
   */
  styleId?: string
  /**
   * How the words arrive, from the animation library.
   *
   * Independent of the style and the font, like everything else here: any
   * animation works with any look. See render/textAnimation.ts — only the
   * moving frames are baked for the export, and the last of them is held.
   */
  animationId?: string
  /**
   * The word being spoken, for captions.
   *
   * Deliberately not part of a style: the index moves every few frames, and it
   * rides ON TOP of whatever style the line has, so a gradient caption keeps its
   * gradient and only the active word changes colour and size. `word` counts
   * from zero across the whole content; -1 highlights nothing.
   */
  highlight?: { word: number; color?: string; scale?: number }
  /** A caption's whose words were divided to fit on one row (captions/cards.ts), and how large the spoken one gets: a painter that measures them a hair wider makes them that much smaller, and never two rows. */
  oneRow?: number
  /**
   * The words with a colour of their own: in order, one entry a word, and
   * absent when there is none, never []. The colour takes the place of the
   * letters' own and of their glow; everything else in the look stays.
   */
  wordColors?: WordColour[]
  /** Glow round the letters, 0..1. Absent: the style's own, or none. 0: none, the style's own included. */
  glow?: number
  /** The glow's colour, '#rrggbb'. Absent: each word's own, or the style's. */
  glowColor?: string
  /**
   * Side margin as a fraction of the width, when it is not the title-safe one.
   *
   * Captions hold a wider boundary than titles do — a subtitle at the very edge
   * of a phone frame sits under the interface.
   */
  margin?: number
  /**
   * Nudge away from the anchored position, as a fraction of the canvas.
   *
   * `position` and `align` put the block somewhere sensible; these let it be
   * dragged anywhere from there. Optional so projects saved before free
   * positioning existed still open.
   */
  offsetX?: number
  offsetY?: number
  /** From one row to the next, as a part of the size. Absent: LINE_HEIGHT (render/textLayout.ts). */
  leading?: number
  /** Bumped on every edit — the path stays the same, the bytes do not. */
  version: number
}

/** What a colour card runs to from its own `color`; checked in one place, render/cardColour.ts. */
export interface CardGradient {
  /** The last colour, '#rrggbb'. */
  to: string
  /** A colour half way, '#rrggbb'. */
  via?: string
  /** 0 left to right, 90 top to bottom, 45 top left to bottom right; on a square, stretched with the card. */
  angle: number
  /** The colours run from a point out to a circle and not along a line; `angle` is then kept and not drawn. */
  round?: CardRound
}

/** A glow: where its middle is, how far it reaches, and which end of the mix stands there. */
export interface CardRound {
  /** The middle, as parts of the card's width and height. */
  x: number
  y: number
  /** The radius, as a part of the square root of width x height. */
  size: number
  /** 'to': the mix's last colour is in the middle and the card's own around it. 'from': the other way. */
  centre: 'from' | 'to'
}

export interface SolidSpec {
  /** The card's colour, and a gradient's first. */
  color: string
  /** 0..1; a translucent card is a wash over what is underneath. */
  opacity: number
  version: number
  /** Absent on a flat card, never null: a build that does not know it draws the flat colour. */
  gradient?: CardGradient
  /** Absent on a card that fills its frame. */
  shape?: CardShape
}

/**
 * A colour card that is not the whole card: the largest one of this shape the
 * canvas holds, in the middle, clear round it, so `transform.scale` is its size
 * and it stays itself when the video's shape changes.
 */
export type CardShape =
  | { kind: 'circle' }
  /** A bar with round ends. `ratio`: width by height. `radius`: a share of the height, .5 at most. */
  | { kind: 'round'; ratio: number; radius: number }
  /** A star with many points. `deep`: how far in the notches come, as a share of the radius. */
  | { kind: 'burst'; points: number; deep: number }
  /** One stroke of a dry brush, left to right. The same `seed` is the same stroke. */
  | { kind: 'brush'; ratio: number; seed: number }
  /** Printed dots that grow from none to the full colour. `cell`: their step, as a share of the canvas's shorter side. */
  | { kind: 'fade'; ratio: number; cell: number; from: number; to: number; way: 'down' | 'up' | 'right' | 'left' }

export const DEFAULT_TEXT: Omit<TextSpec, 'version'> = {
  content: 'YOUR TEXT',
  font: 'sans-serif',
  size: 0.1,
  // Not pure white: #fff on a bright frame clips and loses its edges. A touch
  // off it keeps the contrast without the glare.
  color: '#f5f2ec',
  align: 'center',
  position: 'center',
  weight: 700,
  tracking: 0.14,
  uppercase: true,
  shadow: 0.55,
  stroke: 0,
  strokeColor: '#000000',
  offsetX: 0,
  offsetY: 0
}

/**
 * The margin type must stay inside, as a fraction of each edge.
 *
 * SMPTE ST 2046-1 puts the title-safe area at 90% of width and height — a 5%
 * margin — and has done since 2009. Text outside it risks being cropped by a
 * player, and more immediately just looks wrong jammed against the edge.
 */
export const TITLE_SAFE = 0.05

/** One waypoint. x and y are fractions of a half-canvas, as in Transform. */
export interface PathPoint {
  frame: Frames
  x: number
  y: number
}

/**
 * Named camera moves.
 *
 * `in`/`out` are centred; `in*`/`out*` drift while zooming; `pan*` holds the
 * zoom and translates. Kept as names rather than raw numbers so a saved project
 * stays readable and the renderer owns the expressions.
 */
export type MotionMove =
  | 'in'
  | 'out'
  | 'inLeft'
  | 'inRight'
  | 'inUp'
  | 'inDown'
  | 'outLeft'
  | 'outRight'
  | 'panLeft'
  | 'panRight'
  | 'panUp'
  | 'panDown'

/**
 * Which stretch of its move a clip shows, when the move is shared.
 *
 * A move runs across the clip it is on — progress 0 at the first frame, 1 at
 * the last — which is what lets a photo's Ken Burns fit whatever length the
 * photo is trimmed to. Split that clip and each half ran the WHOLE move: the
 * slow push-in started again from wide on the far side of the cut, and a shake
 * hit twice. A split now gives each half a window onto the one move instead —
 * `length` frames long, this clip showing it from `from` — so the right half
 * carries on where the left stopped. Absent means the whole move is this
 * clip's, as it always was.
 */
export interface MotionWindow {
  from: Frames
  length: Frames
}

export type Motion = MotionKind & { window?: MotionWindow }

type MotionKind =
  | { kind: 'kenburns'; direction: MotionMove; amount: number }
  /**
   * Oscillating offset at a held zoom — for impacts, not for whole shots.
   *
   * `decay` is the seconds the wobble takes to die away. A drop is an impact:
   * it should hit hard and settle. Without this the shake ran for the whole
   * shot — 2.23 seconds of continuous rattle on a rendered reel, which reads as
   * a fault rather than a hit.
   *
   * `anchor: 'subject'` shakes the world and holds the subject still, using the
   * depth planes. It reads as force applied to the scene rather than to the
   * camera.
   */
  | {
      kind: 'shake'
      amount: number
      hz?: number
      decay?: number
      anchor?: 'camera' | 'subject'
    }
  /**
   * The same move, but run on baked depth planes so near things travel faster
   * than far ones. Falls back to `kenburns` at render time when the photo has
   * no bake — see docs/PARALLAX.md.
   */
  | { kind: 'parallax'; direction: MotionMove; amount: number }

/**
 * One photograph cut into depth planes, keyed by asset id on the project.
 *
 * Per-asset rather than per-clip: two clips of the same photo share one bake,
 * and a cleared cache invalidates one map instead of N clips.
 */
export interface ParallaxBake {
  width: number
  height: number
  /** False when the photo is too flat to separate; render falls back. */
  separated: boolean
  /** Distance between the nearest and farthest plane, 0..1. */
  spread: number
  /**
   * True when the front plane is a real subject cutout rather than a depth band.
   *
   * It is what makes an anchored shake hold a person perfectly still, and it is
   * the same cutout text-behind-subject needs.
   */
  subject?: boolean
  /**
   * Where the subject is, normalised 0..1 against the photograph.
   *
   * Knowing that there IS a person is enough to hold them still in a shake.
   * Knowing WHERE they are is what lets a crop be a close-up rather than a
   * guess — framed on the middle of the picture, a close-up on a standing
   * figure lands on their waist. Absent on bakes made before it was recorded.
   */
  subjectBox?: { x: number; y: number; width: number; height: number }
  /** Ordered far to near. */
  layers: { file: string; index: number; depth: number; coverage: number }[]
}

export const MOTION_MOVES: MotionMove[] = [
  'in',
  'out',
  'inLeft',
  'inRight',
  'inUp',
  'inDown',
  'outLeft',
  'outRight',
  'panLeft',
  'panRight',
  'panUp',
  'panDown'
]

export interface Track {
  id: string
  kind: 'video' | 'audio'
  name: string
  muted: boolean
  hidden: boolean
  locked: boolean
  /**
   * Made by the Director for what it puts UNDER the ad — the blurred backdrops
   * (director/apply2.ts). Goes with the ad's clips when `clearDirector` empties
   * it, and is never the track the next ad is built on.
   */
  director?: true
  /**
   * Duck this track under dialogue.
   *
   * Audio tracks only. The render sidechains it against the picture's own audio,
   * so music drops while someone is speaking and recovers when they stop.
   */
  duck?: boolean
  /**
   * Only soloed tracks are heard while any track is soloed.
   *
   * A mixing aid, not an edit: it changes what reaches the speakers and the
   * export, and nothing about the clips. Video tracks' own sound obeys it too,
   * or a solo would let the dialogue through and isolate nothing. The rule
   * lives in render/audibility.ts, which both the preview and the export call.
   */
  solo?: boolean
  /**
   * This audio track is SPEECH — the thing music ducks under.
   *
   * A video clip's own sound always counts as dialogue; an audio track did
   * not, which left a voice-over recorded into the app mixed at full level
   * against a bed that did not move for it. Set by default on a track a
   * voice-over is recorded into. See `audioRole`.
   */
  dialogue?: boolean
  /** Made for posters; goes with the last of them. */
  posters?: true
}

export interface Project {
  /**
   * This project's own identity, independent of where it is saved.
   *
   * Autosaves are keyed on it: a project saved under a new name is the same
   * work, and keying on the path instead would orphan the old autosave and
   * offer it back later as though it were a different project.
   *
   * Optional, because every project file written before it existed has none.
   * `deserializeProject` mints one on the way in, so a project in memory
   * always has one — it is the FILES that can be without.
   */
  id?: string
  name: string
  settings: ProjectSettings
  assets: MediaAsset[]
  /** Index 0 renders bottom-most; later video tracks composite on top. */
  tracks: Track[]
  clips: Clip[]
  /**
   * Transcripts keyed by asset id. They live with the project so they survive
   * save/load and so director decisions can reference their segment ids without
   * re-running ASR.
   */
  transcripts: Record<string, Transcript>
  /**
   * Names and words for the transcriber to listen for — the couple's names,
   * the venue, a product. Sent as Whisper's prompt (transcript.ts
   * vocabularyPrompt). Optional, so every older project opens unchanged.
   */
  vocabulary?: string
  /**
   * Depth-plane bakes keyed by asset id.
   *
   * Optional so that every project written before parallax existed still loads.
   */
  parallax?: Record<string, ParallaxBake>
  /**
   * What the Director's eyes saw in each photo, by asset id — the sidecar's
   * measurement and the VLM's look, each tied to the file's `size:mtime`
   * (shared/director/eyes.ts). Facts about the photos, not the Director's
   * work: `clearDirector` leaves them. Optional, so older projects open unchanged.
   */
  vision?: Record<string, AssetVision>
  /**
   * Each video file's subject track, by asset id — its shots, the faces in
   * them, the salient subject where there is no face (docs/CLIPS.md §4.6).
   * A fact about the FILE, like `vision` and `parallax`, not about any clip: a
   * followed clip's crop is compiled from it (reframe/keys.ts), and Clear
   * leaves it alone. Optional, and the store's project migration must
   * tolerate its absence: every project written before it has none.
   */
  subjects?: Record<string, SubjectTrack>
  captions: CaptionSettings
  /** The project's graphic style and its sounds (docs/CLIPS.md §6.1); absent, the style is `'clean'` (§6.5) and sounds are on (§6.14). */
  graphics?: GraphicsSettings
  /** Graphics waiting for the user's Keep before they are placed (docs/CLIPS.md §6.1, §6.6). */
  graphicProposals?: GraphicProposal[]
  /**
   * The Upload panel's folders, in the order it shows them, so a folder with
   * no file in it still exists (shared/edit/folders.ts). One level; names
   * unique without regard to case. Absent when there are none, so every older
   * project opens unchanged, and a build without folders keeps it as an
   * unknown field.
   */
  folders?: string[]
  /** The lines typed in Narration and what was chosen for each. Absent until something is typed. */
  posters?: PosterList
  /** "My video": the lines said in it, and what each gets. Beside the typed ones, never among them. */
  talk?: TalkList
  /** The switch in Library > Props: a prop brings no sound while it is false. Absent is on. */
  propSounds?: false
  /** What was chosen in Beat sync for a reel with videos in it. Absent until something is. */
  beatReel?: BeatReelChoice
}

/** How long a picture of a beat-synced reel stays; the song makes it longer or shorter. */
export const REEL_PACES = ['calm', 'normal', 'fast'] as const
export type ReelPace = (typeof REEL_PACES)[number]

/** Beat sync's choices. Each is absent as it comes, and none of them counts frames. */
export interface BeatReelChoice {
  /** The files that are in, by asset id, in the person's order. Absent: all of them, in Upload's order. */
  on?: string[]
  /** Those that were taken out: a file in neither list was uploaded later, and goes last. */
  off?: string[]
  /** Those that a press put in. A video somebody talks in is in only then: that another file was pressed says nothing of it. */
  pressed?: string[]
  /** Absent: normal. */
  pace?: ReelPace
  /** The whole picture, with black beside it. Absent: the frame is filled. */
  whole?: true
}

/** A project's graphics settings (docs/CLIPS.md §6.1); `sound` is §6.14's switch. */
export interface GraphicsSettings {
  /** A GRAPHIC_STYLES id (§6.5). */
  styleId: string
  overrides?: Record<string, unknown>
  sound: boolean
}

/** A graphic set aside for the user to Keep or Drop (docs/CLIPS.md §6.1, §6.6). */
export interface GraphicProposal {
  id: string
  clipId: string
  spec: GraphicSpec
  /** `GRAPHIC_RULE` or `CLIPS_GRAPHIC_RULE` (§6.6): which Clear takes it. */
  rule: string
  note: string
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  width: 1920,
  height: 1080,
  fps: 30,
  sampleRate: 48000,
  /*
   * New projects normalise; saved ones are left as they were.
   *
   * That asymmetry is the point. Two exports landing at different levels is
   * the thing being fixed, so the default has to be on — but turning it on
   * for a project someone has already finished would change how it sounds
   * with nothing to show why.
   */
  loudness: DEFAULT_LOUDNESS
}

export function framesToSeconds(frames: Frames, fps: number): number {
  return frames / fps
}

export function secondsToFrames(seconds: number, fps: number): Frames {
  return Math.round(seconds * fps)
}

/** "00:01:23:07" — hours:minutes:seconds:frames. */
export function formatTimecode(frames: Frames, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps))
  const total = Math.max(0, Math.floor(frames))
  const f = total % safeFps
  const totalSeconds = Math.floor(total / safeFps)
  const s = totalSeconds % 60
  const m = Math.floor(totalSeconds / 60) % 60
  const h = Math.floor(totalSeconds / 3600)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`
}

export function clipEnd(clip: Clip): Frames {
  return clip.start + clip.duration
}

/**
 * Is this clip on screen at this frame?
 *
 * Half-open, so a clip ending at 90 and one starting at 90 never both claim
 * frame 90 — the cut belongs to the incoming clip, which is what makes butted
 * clips render as one continuous picture instead of flickering at every join.
 *
 * Worth having as a named rule rather than an inequality written out wherever
 * it is needed: the preview draws a clip by it, and its on-picture handles only
 * exist over a frame that is actually drawn. When a sticker was added away from
 * the playhead it was selected but not covered, so it had no box and nothing to
 * drag — while the Inspector's colour controls kept working, because those read
 * the selection rather than the frame. The two had to agree, and now they read
 * from the same function.
 */
export function clipCoversFrame(clip: Clip, frame: Frames): boolean {
  return frame >= clip.start && frame < clipEnd(clip)
}

/** The rule of every clip Beat sync places. Here, for who only asks whether a clip is one of them. */
export const REEL_RULE = 'reel.beatsync'

/**
 * A video in such a reel plays under its song without its own sound: nobody is
 * heard to say its words, so it is no talk and has no captions. Switched on
 * again it is footage like any other.
 */
export const isSilentPiece = (clip: Pick<Clip, 'generatedBy' | 'muted'>): boolean => clip.muted === true && clip.generatedBy?.rule === REEL_RULE

/** The clips of a track whose words may be said on the screen, first to last. */
export const spokenOnTrack = (project: Project, trackId: string): Clip[] => clipsOnTrack(project, trackId).filter((clip) => !isSilentPiece(clip))

/** The rule of the sound one of the app's own props brings (edit/propSounds.ts). */
export const PROP_SOUND_RULE = 'prop.sound'

/** What a person can change on a prop's sound, kept with its prop while Prop sounds is off: `start` is counted from the prop's own, and `file` is the sound it was. */
export interface PropSoundWas extends Pick<Clip, 'trackId' | 'start' | 'duration' | 'inPoint' | 'volume' | 'muted' | 'fadeIn' | 'fadeOut' | 'speed' | 'voice' | 'keyframes' | 'propSoundLevel'> {
  file: string
}

/** The sound a prop brought. Pasted alone it follows no prop, and is an ordinary sound. */
export const isPropSound = (clip: Pick<Clip, 'forGraphic' | 'generatedBy'>): boolean =>
  clip.forGraphic !== undefined && clip.generatedBy?.rule === PROP_SOUND_RULE

/** The audio tracks those sounds go on: made when needed, and never one of the person's or of the Director's. */
export const PROP_SOUND_LANE_NAME = 'Prop sounds'

export const isPropSoundLane = (track: Track): boolean => track.kind === 'audio' && !track.director && track.name === PROP_SOUND_LANE_NAME

/**
 * The tracks counted against MAX_TRACKS: all but the props' sounds'. A press
 * that asks for a picture brought those with it, and with them counted a few
 * props on one word left no track for the next picture, which then landed
 * seconds after the frame it was aimed at.
 */
export const trackCount = (project: Pick<Project, 'tracks'>): number => project.tracks.filter((t) => !isPropSoundLane(t)).length

/**
 * How long the film is: what the export makes, Play stops at and the timecode
 * counts to.
 *
 * Where its last clip ends, but for the song Split vocals and music made quiet
 * (edit/splitVocals.ts) while a half of it is on the timeline. The halves play
 * instead of it, and nobody sees or hears it: with the Vocals and the Music
 * trimmed to a 2 s picture, a 6 s song still gave a 6 s file, black and silent
 * to its end. A clip the person muted counts, as it always did.
 *
 * And but for a prop's sound, which may ring on after its prop: at the end of
 * the video the rain of an umbrella held the film on over a second of black.
 */
export function projectDuration(project: Project): Frames {
  const played = new Set(project.clips.map((c) => c.assetId))
  const split = new Set(project.assets.flatMap((a) => (a.half && played.has(a.id) ? [a.half.of] : [])))
  const quiet = (clip: Clip): boolean =>
    clip.muted === true && split.has(clip.assetId) && project.tracks.find((t) => t.id === clip.trackId)?.kind === 'audio'
  return project.clips.reduce((max, clip) => (quiet(clip) || isPropSound(clip) ? max : Math.max(max, clipEnd(clip))), 0)
}

/** Where the last clip on the timeline ends, quiet ones too: how far the timeline is drawn. */
export function lastClipEnd(project: Pick<Project, 'clips'>): Frames {
  return project.clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0)
}

export function clipsOnTrack(project: Project, trackId: string): Clip[] {
  return project.clips
    .filter((c) => c.trackId === trackId)
    .sort((a, b) => a.start - b.start)
}

/**
 * Tracks in the order a timeline should DISPLAY them, top row first.
 *
 * Both the renderer and the preview composite in `tracks` order, so the first
 * video track is the BOTTOM layer. Listing them in that same order put V1 at the
 * top of the screen while it sat underneath everything in the picture — a
 * sticker dropped on the track visibly above the video rendered behind it.
 *
 * Video therefore displays reversed, highest layer first, exactly as Resolve,
 * Premiere and CapCut all show it. Audio follows underneath in its own order.
 * This is presentation only: nothing about the composite changes.
 */
export function laneOrder(tracks: Track[]): Track[] {
  return [
    ...tracks.filter((t) => t.kind === 'video').reverse(),
    ...tracks.filter((t) => t.kind !== 'video')
  ]
}

/** The clip covering `frame` on a track, if any. */
export function clipAt(project: Project, trackId: string, frame: Frames): Clip | null {
  return (
    project.clips.find(
      (c) => c.trackId === trackId && frame >= c.start && frame < clipEnd(c)
    ) ?? null
  )
}

/** Every clip covering `frame`, ordered bottom track first (render order). */
export function clipsAtFrame(project: Project, frame: Frames): Clip[] {
  const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]))
  return project.clips
    .filter((c) => frame >= c.start && frame < clipEnd(c))
    .sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0))
}

/**
 * Source frame the clip is showing when the playhead is at `frame`.
 *
 * Speed is part of this mapping, not a separate concern. The preview seeks with
 * this, the caption timing reads from it, and `splitClip` and `trimStart` below
 * now cut with it, so a slowed clip whose seek ignored speed would show the
 * wrong frame, say the wrong word, and split in the wrong place — drifting
 * further the deeper into the clip you went.
 *
 * It delegates rather than repeating the multiplication, because it used to
 * repeat it and the two copies had already diverged: this one took `clip.speed`
 * at face value while every render path clamps it to [MIN_SPEED, MAX_SPEED].
 * A project file carrying `speed: 100` therefore previewed one frame and
 * exported another. One formula cannot disagree with itself.
 */
export function sourceFrameFor(clip: Clip, frame: Frames): Frames {
  return sourceFrameAt(clip, frame)
}

/**
 * The inverse of `sourceFrameFor`: the first timeline frame at which the clip
 * shows the source frame holding `sourceMs`, or a later one (docs/CLIPS.md
 * §3b.6, §4.7). Transcript words are in SOURCE ms, so this is how a word finds
 * its frame on the timeline — a cut to words, a row's time, a seek.
 *
 * A binary search over the clip's own frames, because `sourceFrameFor` never
 * goes backwards — at a constant speed, and through a ramp, whose curve has no
 * tidy inverse once it is rounded to frames. Searching the forward mapping
 * means the two cannot disagree: whatever speed or curve the one honours, the
 * other does. At 0.5× two timeline frames show one source frame and the first
 * is returned; at 2× a source frame no timeline frame shows gives the frame
 * after it.
 *
 * Clamped to the clip: a source before its in-point is its first frame, and
 * one past the last it shows is `clipEnd` — one past its last frame, which is
 * what an exclusive end wants. A hold shows one frame for its whole length and
 * has no inverse: null.
 *
 * `sourceMs` to its source frame by flooring — the frame a moment falls in —
 * with a millionth of a frame's grace, so `s × 1000 / fps` comes back as `s`.
 */
export function timelineFrameAt(
  clip: Pick<Clip, 'speed' | 'start' | 'inPoint' | 'ramp' | 'duration' | 'hold'>,
  sourceMs: number,
  fps: number
): Frames | null {
  if (clip.hold) return null
  const target = Math.floor((sourceMs * fps) / 1000 + 1e-6)
  let lo = clip.start
  let hi = clip.start + Math.max(0, clip.duration)
  if (sourceFrameAt(clip, hi) < target) return hi
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (sourceFrameAt(clip, mid) < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function assetById(project: Project, id: string): MediaAsset | null {
  return project.assets.find((a) => a.id === id) ?? null
}

/**
 * Two clips may not occupy the same frames on one track. Returns the clips that
 * `candidate` would collide with, ignoring the clip being moved.
 */
export function overlapsOn(
  project: Project,
  trackId: string,
  start: Frames,
  duration: Frames,
  ignoreClipId?: string
): Clip[] {
  const end = start + duration
  return project.clips.filter(
    (c) =>
      c.trackId === trackId &&
      c.id !== ignoreClipId &&
      start < clipEnd(c) &&
      end > c.start
  )
}

/**
 * How far the clips `ids` can grow or move on their own tracks before they
 * meet a clip that is not one of them (Round 4 item 4): `before` frames
 * earlier (down to the timeline's frame 0), `after` frames later (Infinity
 * when nothing is in the way). The least over every member, so a group keeps
 * its shape and stops as one.
 *
 * Only a neighbour wholly before or wholly after a member counts. A clip the
 * member ALREADY overlaps (a transition's partner, a deliberate stack) blocks
 * nothing, so an overlap that exists stays editable, and can grow across
 * that partner up to the next clip wholly clear of it; a hand step makes no
 * overlap with a clip it was clear of. Read for hand actions only: the
 * automations place what they place.
 */
export function roomAround(project: Project, ids: readonly string[]): { before: Frames; after: Frames } {
  const members = new Set(ids)
  let before = Infinity
  let after = Infinity
  for (const m of project.clips) {
    if (!members.has(m.id)) continue
    let room = m.start
    for (const n of project.clips) {
      if (members.has(n.id) || n.trackId !== m.trackId) continue
      if (n.start >= clipEnd(m)) after = Math.min(after, n.start - clipEnd(m))
      else if (clipEnd(n) <= m.start) room = Math.min(room, m.start - clipEnd(n))
    }
    before = Math.min(before, room)
  }
  return { before: before === Infinity ? 0 : Math.max(0, before), after: Math.max(0, after) }
}

/** First frame >= `desired` where the clip fits on the track without overlapping. */
export function findFreeSlot(
  project: Project,
  trackId: string,
  desired: Frames,
  duration: Frames,
  ignoreClipId?: string
): Frames {
  let start = Math.max(0, desired)
  // Walk past each collision; tracks hold few enough clips that this is fine.
  for (let guard = 0; guard < 10000; guard++) {
    const hits = overlapsOn(project, trackId, start, duration, ignoreClipId)
    if (hits.length === 0) return start
    start = Math.max(...hits.map(clipEnd))
  }
  return start
}

/**
 * Where an overlay should land: the same moment, one track higher.
 *
 * `findFreeSlot` slides a clip LATER until it fits, which is right for a cut —
 * two shots on one track are a sequence. It is wrong for anything that is meant
 * to sit ON something: a second line of text, a sticker over a face, a colour
 * wash. Reported as "it adds on the side of it of the same track, but the actual
 * layers work different, its on top of each other be it any N layers", which is
 * exactly the distinction.
 *
 * So this climbs instead. The asked-for track first, then each video track above
 * it in compositing order, and null when they are all busy — which the caller
 * answers by making a new one. The time never moves: an overlay dropped at a
 * moment belongs at that moment.
 */
export function stackedSlot(
  project: Project,
  trackId: string,
  desired: Frames,
  duration: Frames
): { trackId: string; start: Frames } | null {
  const start = Math.max(0, desired)
  const from = project.tracks.find((t) => t.id === trackId)
  if (!from) return null

  // Within the track's own kind: pictures stack for compositing order, sounds
  // stack because two pieces of music at once is a mix, not a queue.
  const lanes = project.tracks.filter((t) => t.kind === from.kind)
  const at = lanes.findIndex((t) => t.id === trackId)
  if (at < 0) return null

  for (let i = at; i < lanes.length; i++) {
    const track = lanes[i]
    if (track.locked) continue
    // Climbing never lands on a hidden track, which the preview and the export leave out;
    // the asked-for track itself is the caller's choice (Round 7 follow-up).
    if (i > at && track.hidden) continue
    // Nor on the props' sounds' own, but for one of those.
    if (isPropSoundLane(track) && !isPropSoundLane(from)) continue
    if (overlapsOn(project, track.id, start, duration).length === 0) {
      return { trackId: track.id, start }
    }
  }
  return null
}

/** True when the project cannot hold another track. */
export function trackLimitReached(project: Project): boolean {
  return trackCount(project) >= MAX_TRACKS
}

/**
 * The track something new is built onto: the first of its kind that is not
 * locked and not the Director's own (`Track.director` — the lane under an ad
 * that holds its backdrops, which sits first in the stack and would otherwise
 * be where a double-clicked photo, a reel or an ad landed, under the ad), nor
 * the props' sounds' own.
 * Undefined when there is none, for the caller to say so.
 */
export function buildTrack(project: Project, kind: Track['kind']): Track | undefined {
  return project.tracks.find((t) => t.kind === kind && !t.locked && !t.director && !isPropSoundLane(t))
}

/**
 * Split a clip at an absolute timeline frame.
 * Returns the two halves, or null when the frame is not strictly inside the clip.
 */
/**
 * Move everything a clip animates by `delta` frames of its own time.
 *
 * Keyframes and the motion path are measured from the clip's own first frame,
 * so when that first frame moves — a head trim, the right half of a split — they
 * have to move the other way to stay on the same PICTURE. The same lesson A1
 * applied to the source in-point, one layer up: what is anchored to the content
 * must not slide when the edit's edges do.
 *
 * Absent stays absent, so a clip that never animated serialises unchanged.
 */
export function rebaseAnimation(clip: Clip, delta: Frames): Pick<Clip, 'keyframes' | 'path'> {
  const out: Pick<Clip, 'keyframes' | 'path'> = {}
  if (clip.keyframes) {
    out.keyframes =
      delta === 0
        ? clip.keyframes
        : (Object.fromEntries(
            Object.entries(clip.keyframes).map(([property, keys]) => [
              property,
              keys?.map((k) => ({ ...k, frame: k.frame + delta }))
            ])
          ) as KeyframeTracks)
  }
  if (clip.path) {
    out.path = delta === 0 ? clip.path : clip.path.map((p) => ({ ...p, frame: p.frame + delta }))
  }
  return out
}

/** The stretch of its move a clip shows — all of it unless a split said otherwise. */
export function moveWindow(clip: Pick<Clip, 'motion' | 'duration'>): MotionWindow {
  return clip.motion?.window ?? { from: 0, length: clip.duration }
}

export function splitClip(clip: Clip, frame: Frames): [Clip, Clip] | null {
  if (frame <= clip.start || frame >= clipEnd(clip)) return null
  const leftDuration = frame - clip.start

  /*
   * What belongs to an EDGE goes with that edge.
   *
   * A fade-in and an incoming transition describe the clip's head, and a
   * fade-out its tail. Both halves used to get all three, so splitting a
   * clip that dissolved in put a second dissolve at the cut — against nothing,
   * which renders as a fade from black in the middle of the shot — and a clip
   * with a fade-out faded out at the cut as well as at its end.
   */
  const { fadeOut: _tail, ...leftBase } = clip
  const { fadeIn: _head, transitionIn: _incoming, ...rightBase } = clip

  const left: Clip = {
    ...leftBase,
    duration: leftDuration,
    ...(clip.motion ? { motion: { ...clip.motion, window: moveWindow(clip) } } : {})
  }
  const right: Clip = {
    ...rightBase,
    /*
     * Everything the clip animates, moved to the right half's own clock.
     *
     * Keyframes and the motion path are measured from a clip's first frame, so
     * the right half used to replay the whole animation from its own start: a
     * slow zoom split half-way began again at 1x on the far side of the cut.
     * The left half keeps them unchanged — keys past its new end still shape
     * the curve inside it, now that they are no longer squashed onto the last
     * frame (keyframes.ts normaliseKeys).
     */
    ...rebaseAnimation(clip, -leftDuration),
    // One move across both halves, the right half carrying on (MotionWindow).
    ...(clip.motion ? { motion: { ...clip.motion, window: { from: moveWindow(clip).from + leftDuration, length: moveWindow(clip).length } } } : {}),
    id: `${clip.id}-b`,
    start: frame,
    duration: clip.duration - leftDuration,
    /*
     * The right half opens on the frame the playhead was showing — which is
     * the definition of an invisible cut, and at 2× is two source frames per
     * timeline frame, not one.
     *
     * This was `inPoint + leftDuration`, which is the same number only at
     * speed 1. Split a 2× clip two seconds in and the right half replayed the
     * second second; at 0.5× it skipped one. Both halves then rendered the
     * wrong footage, silently, from a gesture whose whole promise is that
     * nothing moves.
     */
    inPoint: sourceFrameFor(clip, frame)
  }
  /*
   * A ramp is linear in the footage it plays, so each half is the part of it
   * on its side: from the start's rate to the rate under the cut, and on from
   * there. Both halves keeping the whole ramp replayed its curve twice.
   */
  const ramp = clipRamp(clip)
  if (ramp) {
    const under = clipRateAt(clip, frame)
    left.ramp = { from: ramp.from, to: under }
    right.ramp = { from: under, to: ramp.to }
  }
  return [left, right]
}

/**
 * Freeze a clip on the frame the playhead shows, for `holdFrames`.
 *
 * Three clips where there was one: the shot up to the frame; a hold clip on
 * that frame (`hold`, its in-point the frame); and the shot resuming with the
 * NEXT frame, so the held one is not shown twice. What follows on the track
 * moves by the time added. A still has nothing to freeze, and a ramp is not
 * frozen mid-curve (split it first). Null when there is nothing to do.
 */
export function freezeFrame(project: Project, clipId: string, frame: Frames, holdFrames: Frames): Project | null {
  const clip = project.clips.find((c) => c.id === clipId)
  const asset = clip ? project.assets.find((a) => a.id === clip.assetId) : undefined
  if (!clip || !asset || asset.kind !== 'video' || clip.hold || clipRamp(clip) || holdFrames < 1) return null
  if (frame < clip.start || frame >= clipEnd(clip)) return null
  const held = sourceFrameFor(clip, frame)
  const pieces: Clip[] = []
  if (frame > clip.start) {
    const split = splitClip(clip, frame)
    if (!split) return null
    pieces.push(split[0])
  }
  const { fadeIn: _i, fadeOut: _o, transitionIn: _t, speed: _s, smoothSlow: _m, motion: _mo, keyframes: _k, ...plain } = clip
  pieces.push({ ...plain, id: `${clip.id}-hold`, start: frame, duration: holdFrames, inPoint: held, hold: true, volume: 0 })
  const rest = clipEnd(clip) - (frame + 1)
  if (rest > 0) {
    const split = splitClip(clip, frame + 1)
    if (split) pieces.push({ ...split[1], id: `${clip.id}-resume`, start: frame + holdFrames })
  }
  const added = pieces.reduce((end, c) => Math.max(end, clipEnd(c)), 0) - clipEnd(clip)
  const end = clipEnd(clip)
  return {
    ...project,
    clips: project.clips.flatMap((c) => {
      if (c.id === clipId) return pieces
      if (c.trackId !== clip.trackId || c.start < end) return [c]
      return [{ ...c, start: Math.max(0, c.start + added) }]
    })
  }
}

/**
 * Drag the left edge. The clip's content stays put on the timeline: moving the
 * head in also moves the source in-point, so the visible frames do not slide.
 *
 * `still` (the store passes it for an asset of kind 'image': a photo, and every
 * clip that draws itself) has no footage before its first frame to run out of:
 * its head can be pulled as early as the timeline's frame 0, and its in-point
 * is left as it is (Round 4 item 1). A frame run of kind 'image' holds its last
 * frame in the export (render/plan.ts `holdFilter`), so nothing runs out there either.
 */
export function trimStart(clip: Clip, newStart: Frames, still = false): Clip {
  const rate = clipSpeed(clip)
  const maxStart = clipEnd(clip) - 1
  const delta = Math.min(newStart, maxStart) - clip.start
  /*
   * Cannot pull the head earlier than the start of the source media — and at
   * 2× the footage before `inPoint` buys only half as many timeline frames of
   * reach, because each one of them eats two source frames.
   *
   * Floored, so the head lands on a frame. Flooring the reach can only ever
   * stop short, never overshoot: `floor(inPoint / rate) × rate ≤ inPoint`, and
   * rounding an integer-bounded value cannot cross the integer, so the new
   * in-point is never negative.
   */
  const limited = still ? Math.max(delta, -clip.start) : Math.max(delta, -Math.floor(clip.inPoint / rate))
  return {
    ...clip,
    // The animation stays on the picture it was drawn against, the same way
    // the in-point keeps the source frame still. See `rebaseAnimation`.
    ...rebaseAnimation(clip, -limited),
    /*
     * A shared move keeps its place on the picture, like the keyframes: the
     * head coming in means this clip starts further into it. An unshared move
     * still fits the clip, whatever length it is trimmed to.
     */
    ...(clip.motion?.window
      ? { motion: { ...clip.motion, window: { ...clip.motion.window, from: Math.max(0, clip.motion.window.from + limited) } } }
      : {}),
    start: clip.start + limited,
    duration: clip.duration - limited,
    inPoint: still ? clip.inPoint : clip.inPoint + Math.round(limited * rate)
  }
}

/** Drag the right edge. Cannot run past the end of the source media. */
export function trimEnd(clip: Clip, newEnd: Frames, sourceDuration: Frames): Clip {
  const minEnd = clip.start + 1
  /*
   * At 2× the tail runs out of footage twice as fast, so the ceiling is the
   * source that is left divided by the rate — which is exactly
   * `maxDurationAtSpeed`, rather than a second copy of it here.
   *
   * It is handed a video-shaped asset because the caller has already decided
   * there is a real source length to respect: the image branch returns
   * "as long as you like" and would throw the caller's own limit away.
   */
  const room = maxDurationAtSpeed(
    clip,
    { kind: 'video', durationFrames: sourceDuration },
    clipSpeed(clip)
  )
  const end = Math.max(minEnd, Math.min(newEnd, clip.start + room))
  return { ...clip, duration: end - clip.start }
}

/** Beyond this the timeline stops being readable and ffmpeg graphs get slow. */
export const MAX_TRACKS = 12

/** Next free name for a kind: V1, V2, V3... */
export function nextTrackName(tracks: Track[], kind: Track['kind']): string {
  const prefix = kind === 'video' ? 'V' : 'A'
  const used = tracks.filter((t) => t.kind === kind).length
  return `${prefix}${used + 1}`
}

/**
 * Insert a track, keeping video tracks above audio in the array.
 * Render order depends on this ordering, so it is not cosmetic.
 */
/**
 * `where` decides which END of the stack it joins.
 *
 * Index 0 is the BOTTOM layer, so appending makes a track that composites over
 * everything. That is right for an overlay and exactly wrong for a backdrop,
 * which has to sit under the shot it is behind — a blurred copy drawn on top
 * hides the very thing it was meant to set off.
 *
 * `{ below: trackId }` puts it in the middle instead, directly under that track
 * of the same kind (a colour card slid under the words already there, Round 5
 * item 4; `cardSlot`). A track that is not there, or of the other kind, adds
 * nothing.
 */
export function addTrack(
  project: Project,
  kind: Track['kind'],
  where: 'top' | 'bottom' | { below: string } = 'top'
): Project {
  if (trackLimitReached(project)) return project
  if (typeof where === 'object' && !project.tracks.some((t) => t.id === where.below && t.kind === kind)) return project

  /*
   * A random suffix, like every clip id.
   *
   * This was a bare millisecond timestamp, which was fine while the only way
   * to make a track was clicking `+ Video`. Overlays now add one themselves
   * when every layer is busy, and several can be added inside a single tick —
   * at which point two tracks share an id, and clips land on whichever the
   * lookup happens to find first. Four random letters alone do not keep them
   * apart: two tracks of one poster Build were seen with the same ones, and
   * every poster's photo lay on its own ground.
   */
  let id = `${kind === 'video' ? 'v' : 'a'}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  while (project.tracks.some((t) => t.id === id)) id += 'x'

  const track: Track = {
    id,
    kind,
    name: nextTrackName(project.tracks, kind),
    muted: false,
    hidden: false,
    locked: false
  }

  if (typeof where === 'object') {
    const at = project.tracks.findIndex((t) => t.id === where.below)
    return { ...project, tracks: [...project.tracks.slice(0, at), track, ...project.tracks.slice(at)] }
  }

  const video = project.tracks.filter((t) => t.kind === 'video')
  const audio = project.tracks.filter((t) => t.kind === 'audio')
  return {
    ...project,
    tracks:
      kind === 'video'
        ? where === 'bottom'
          ? [track, ...video, ...audio]
          : [...video, track, ...audio]
        : where === 'bottom'
          ? [...video, track, ...audio]
          : [...video, ...audio, track]
  }
}

/** Removing a track removes its clips; there is nowhere for them to go. */
export function removeTrack(project: Project, trackId: string): Project {
  const remaining = project.tracks.filter((t) => t.id !== trackId)
  if (remaining.length === project.tracks.length) return project
  // Never leave a project with no video track — the renderer requires one.
  if (!remaining.some((t) => t.kind === 'video')) return project
  return {
    ...project,
    tracks: remaining,
    clips: project.clips.filter((c) => c.trackId !== trackId)
  }
}

/** Longest transition that still leaves a frame of each clip un-blended. */
export function maxTransitionFrames(previous: Clip | null, next: Clip): Frames {
  /*
   * A layered clip has no previous clip to borrow frames from.
   *
   * It blends against whatever is already on the canvas underneath it, and that
   * layer runs its own length regardless — so the only limit is how long this
   * clip is on screen. Treating a missing previous clip as "no room" is what
   * made a slow grid reveal over a photograph impossible to set.
   */
  if (!previous) return Math.max(0, next.duration - 1)
  return Math.max(0, Math.min(previous.duration - 1, next.duration - 1))
}

/**
 * What a transition on this clip blends in FROM.
 *
 * Two different things can be underneath. The ordinary case is the clip before
 * it on the same track — an edit point, where a dissolve eats into both. The
 * other is a layer: a clip on a lower track that is on screen at the same time,
 * which is how a grid reveal of one photograph over another is built.
 *
 * Returning null means there is genuinely nothing underneath and a transition
 * would blend in from black.
 */
export function transitionBase(
  project: Project,
  clip: Clip
): { clip: Clip; kind: 'cut' | 'layer' } | null {
  const previous = clipBefore(project, clip)
  if (previous) return { clip: previous, kind: 'cut' }

  const trackIndex = project.tracks.findIndex((t) => t.id === clip.trackId)
  if (trackIndex < 0) return null

  // Lower index composites first, so those are the layers beneath this one.
  for (let i = trackIndex - 1; i >= 0; i--) {
    const track = project.tracks[i]
    if (track.kind !== 'video' || track.hidden) continue
    const under = clipsOnTrack(project, track.id).find(
      (c) => c.start < clipEnd(clip) && clipEnd(c) > clip.start
    )
    if (under) return { clip: under, kind: 'layer' }
  }
  return null
}

/**
 * Attach a transition to a clip, creating the overlap it needs.
 *
 * The clip and everything after it on the track move earlier by the transition
 * length, so the timeline shortens — which is what actually happens in an edit:
 * a dissolve consumes time from both sides rather than adding any.
 */
export function addTransition(
  project: Project,
  clipId: string,
  transitionId: string,
  durationFrames: Frames
): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip) return project

  const onTrack = clipsOnTrack(project, clip.trackId)
  const index = onTrack.findIndex((c) => c.id === clipId)
  const previous = index > 0 ? onTrack[index - 1] : null

  const already = clip.transitionIn?.durationFrames ?? 0
  const frames = Math.max(1, Math.min(durationFrames, maxTransitionFrames(previous, clip)))

  /*
   * A layered clip has nothing before it on its own track, and does not need
   * anything: it blends against whatever is composited underneath, which runs
   * its own length regardless. So nothing overlaps and nothing shifts — the
   * clip simply gains a transition where it already sits.
   *
   * This used to `return project` unchanged. The panel offered the transition,
   * the click did nothing, and no error was raised anywhere — which read as the
   * whole transition feature being broken for text.
   */
  if (!previous) {
    if (clip.transitionIn?.id === transitionId && already === frames) return project
    return {
      ...project,
      clips: project.clips.map((c) =>
        c.id === clipId ? { ...c, transitionIn: { id: transitionId, durationFrames: frames } } : c
      )
    }
  }
  // Shift by the delta so changing an existing transition does not stack.
  const shift = frames - already
  if (frames === already && clip.transitionIn?.id === transitionId) return project

  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.trackId !== clip.trackId) return c
      if (c.id === clipId) {
        return {
          ...c,
          start: Math.max(0, c.start - shift),
          transitionIn: { id: transitionId, durationFrames: frames }
        }
      }
      // Everything later on the track moves with it.
      return c.start > clip.start ? { ...c, start: Math.max(0, c.start - shift) } : c
    })
  }
}

/**
 * A transition that moves nothing.
 *
 * `addTransition` closes the timeline up around the overlap: the incoming clip
 * slides back to meet the outgoing one, and everything after it follows. That
 * is right for a hand-cut timeline, where a transition consumes time and the
 * rest of the edit closes up behind it.
 *
 * It is wrong for anything cut to music, and quietly so. Every shot in a reel
 * has a start that was computed against a beat, a drop or a sung word — and
 * rippling drags all of them off it, by more and more as the reel goes on. With
 * a majority of cuts carrying a treatment at seven frames each, a thirty-shot
 * reel finishes nearly four seconds adrift of the track it was cut to. Nothing
 * reports it, because each individual transition is doing exactly what it says.
 *
 * So the overlap is taken from the OUTGOING clip's tail instead: the previous
 * clip plays a few frames longer and the incoming one stays exactly where the
 * music put it. The two clips overlap by the same amount over the same frames
 * of the incoming clip, so the renderer sees no difference at all — the
 * transition simply begins on the beat rather than finishing near it.
 */
export function anchorTransition(
  project: Project,
  clipId: string,
  transitionId: string,
  durationFrames: Frames
): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip) return project

  const onTrack = clipsOnTrack(project, clip.trackId)
  const index = onTrack.findIndex((c) => c.id === clipId)
  const previous = index > 0 ? onTrack[index - 1] : null

  const frames = Math.max(1, Math.min(durationFrames, maxTransitionFrames(previous, clip)))
  if (clip.transitionIn?.id === transitionId && clip.transitionIn.durationFrames === frames) {
    return project
  }

  // Layered: nothing to borrow from and nothing to lengthen — it blends against
  // whatever is composited underneath, which runs its own length regardless.
  const already = clip.transitionIn?.durationFrames ?? 0
  const grow = previous ? frames - already : 0

  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.id === clipId) {
        return { ...c, transitionIn: { id: transitionId, durationFrames: frames } }
      }
      if (previous && c.id === previous.id) {
        return { ...c, duration: Math.max(1, c.duration + grow) }
      }
      return c
    })
  }
}

/**
 * Whether the clip before has the footage past its out point that lengthening
 * it by `frames` needs: what it would then consume (`sourceFramesFor`, speed
 * and ramp included) fits in its file. (Moved here from Best clips' transitions
 * so the hand transition reads the same rule.)
 */
export function hasHeadroom(previous: Clip, asset: Pick<MediaAsset, 'durationFrames'>, frames: number): boolean {
  return previous.inPoint + sourceFramesFor({ ...previous, duration: previous.duration + frames }) <= asset.durationFrames
}

/** Remove a transition and restore the time it consumed. */
export function removeTransition(project: Project, clipId: string): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip?.transitionIn) return project

  // A layered transition consumed no time, so removing it must give none back.
  const onTrack = clipsOnTrack(project, clip.trackId)
  if (onTrack.findIndex((c) => c.id === clipId) === 0) {
    return {
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c
        const { transitionIn: _removed, ...rest } = c
        return rest
      })
    }
  }

  const shift = clip.transitionIn.durationFrames

  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.trackId !== clip.trackId) return c
      if (c.id === clipId) {
        const { transitionIn: _removed, ...rest } = c
        return { ...rest, start: c.start + shift }
      }
      return c.start > clip.start ? { ...c, start: c.start + shift } : c
    })
  }
}

/**
 * The clip whose incoming edge is nearest a frame, for dropping a transition.
 *
 * "Between two clips" is ambiguous by a pixel: landing just left of a boundary
 * targets the outgoing clip, just right targets the incoming one. Snapping to
 * the nearest cut — and only cuts that can actually take a transition — makes
 * the gesture mean what it looks like.
 */
export function nearestTransitionTarget(
  project: Project,
  trackId: string,
  frame: Frames,
  toleranceFrames: number
): { clip: Clip; reason?: undefined } | { clip: null; reason: string } {
  const onTrack = clipsOnTrack(project, trackId)
  if (onTrack.length === 0) return { clip: null, reason: 'There are no clips on this track' }

  // Cuts are the starts of every clip that has something before it.
  const cuts = onTrack.slice(1)
  if (cuts.length === 0) {
    return {
      clip: null,
      reason: 'A transition needs a clip before it — this track has only one clip'
    }
  }

  let best: Clip | null = null
  let bestDistance = Infinity
  for (const candidate of cuts) {
    const distance = Math.abs(candidate.start - frame)
    if (distance < bestDistance) {
      bestDistance = distance
      best = candidate
    }
  }

  if (best && bestDistance <= toleranceFrames) return { clip: best }

  // Nothing close enough: fall back to whatever sits under the cursor, so a
  // deliberate drop onto a clip body still works.
  const under = onTrack.find((c) => frame >= c.start && frame < clipEnd(c))
  if (under && cuts.some((c) => c.id === under.id)) return { clip: under }
  if (under) {
    return {
      clip: null,
      reason: 'This is the first clip on its track, so there is nothing to transition from'
    }
  }
  return { clip: null, reason: 'Drop a transition on or near a cut between two clips' }
}

/**
 * How many frames two clips on the same track share. Zero when they do not.
 *
 * Lives here rather than beside the fades that use it so the dependency runs
 * one way: `render/audioFade.ts` reaches into the timeline for geometry, and
 * the timeline never reaches back into the renderer.
 */
export function overlapFrames(
  outgoing: Pick<Clip, 'start' | 'duration'>,
  incoming: Pick<Clip, 'start' | 'duration'>
): Frames {
  const end = outgoing.start + outgoing.duration
  return Math.max(0, Math.min(end, incoming.start + incoming.duration) - incoming.start)
}

/**
 * Slide a clip back onto the one before it, so their sound crosses over.
 *
 * The overlap IS the crossfade — `fadesWithNeighbours` derives an equal-power
 * pair from it at render, and the explicit fades written here make it visible
 * on the clip and adjustable by its grips afterwards.
 *
 * The overlap is taken by moving the INCOMING clip back, not by lengthening
 * the outgoing one. That matters: lengthening a clip needs source material
 * past its out point, and a music clip trimmed to the end of the file has
 * none — the "extra" would be silence, so the outgoing half would cross-fade
 * into nothing and the join would gap instead of blending. Moving the incoming
 * clip back uses frames both clips already have.
 *
 * Everything later on the track follows, which closes the timeline up around
 * the join. That is the opposite of `anchorTransition`'s choice, and
 * deliberately: a crossfade is a statement about two pieces of MUSIC meeting,
 * and the thing that must not move is the join, not the grid. A reel cut to
 * beats uses `anchorTransition`; a DJ dropping one track over another uses
 * this.
 */
export function crossfadeAt(project: Project, clipId: string, durationFrames: Frames): Project {
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip) return project
  const previous = clipBefore(project, clip)
  if (!previous) return project

  // Already overlapping: change the overlap by the difference rather than
  // stacking a second one on top of the first.
  const already = overlapFrames(previous, clip)
  const room = Math.max(0, Math.min(previous.duration - 1, clip.duration - 1))
  const frames = Math.max(1, Math.min(Math.round(durationFrames), room))
  const shift = frames - already
  if (shift === 0 && clip.fadeIn === frames && previous.fadeOut === frames) return project

  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.trackId !== clip.trackId) {
        return c
      }
      if (c.id === previous.id) {
        return { ...c, fadeOut: frames }
      }
      if (c.id === clipId) {
        return { ...c, start: Math.max(0, c.start - shift), fadeIn: frames }
      }
      return c.start > clip.start ? { ...c, start: Math.max(0, c.start - shift) } : c
    })
  }
}

/** How much of a crossfade this clip could take with the one before it. */
export function maxCrossfadeFrames(project: Project, clip: Clip): Frames {
  const previous = clipBefore(project, clip)
  if (!previous) return 0
  return Math.max(0, Math.min(previous.duration - 1, clip.duration - 1))
}

/** The clip a transition blends from, if any. */
export function clipBefore(project: Project, clip: Clip): Clip | null {
  const onTrack = clipsOnTrack(project, clip.trackId)
  const index = onTrack.findIndex((c) => c.id === clip.id)
  return index > 0 ? onTrack[index - 1] : null
}

/** A fresh project id, in the shape everything else here makes them. */
export function newProjectId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function emptyProject(name = 'Untitled'): Project {
  return {
    id: newProjectId(),
    name,
    settings: { ...DEFAULT_SETTINGS },
    assets: [],
    // Two of each by default: enough to show that layering exists without
    // presenting an empty stack of tracks nobody asked for.
    tracks: [
      { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
      { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false },
      { id: 'a2', kind: 'audio', name: 'A2', muted: false, hidden: false, locked: false }
    ],
    clips: [],
    transcripts: {},
    captions: { enabled: true, styleId: 'pop' }
  }
}
