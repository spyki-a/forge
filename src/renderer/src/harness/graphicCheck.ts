/**
 * The graphics engine's forks, measured before anything relies on them
 * (docs/CLIPS.md §6.15, phase 0's piece 0.2; the options are §6.11's table).
 *
 *   await window.__forgeGraphicCheck({ encode: { frames: 120, region: ['canvas', 'box'], pool: [1, 2, 4] } })   M1
 *   await window.__forgeGraphicCheck({ encode: { frames: 120, workers: [1, 2, 4] } })                          M2
 *   await window.__forgeGraphicCheck({ segments: true })                                                       M3
 *   await window.__forgeGraphicCheck({ blur: { words: 10, px: 8 } })                                           M5
 *   await window.__forgeGraphicCheck({ parity: true })                                       M6, Indic and colour
 *   await window.__forgeGraphicCheck({ compositor: true })      phase 3 piece 1: M6 through paintDrawList3d, disposal, WebGL missing
 *   await window.__forgeGraphicCheck({ glow: ['unreal', 'quad'] })           M7, phase 3 piece 2: the glow's two routes
 *   await window.__forgeGraphicCheck({ focus: true })                  phase 3 piece 2: the focus blur at radius 0 and above
 *   await window.__forgeGraphicCheck({ depth: true })                  phase 3 piece 3: counter and ring in 2.5D against their flat twins, the hero's glow
 *   await window.__forgeGraphicCheck({ screenCard: true })        phase 3 pieces 4 and 5: both moves over a stand-in recording, the hand-off's own side, the edge sweep
 *   await window.__forgeGraphicCheck({ screenCard: '<path>' })      M20, the development app only: a real recording's card, its legibility sheets, bake cost and hand-off
 *       (a Windows path as String.raw`C:\Users\me\Videos\rec.mp4`, or with every backslash doubled: a plain '...' string eats them)
 *   await window.__forgeGraphicCheck({ readback: ['drawImage', 'readPixels', 'readRenderTargetPixelsAsync'], frames: 120 })   M12
 *   await window.__forgeGraphicCheck({ bake3d: true })          phase 3 piece 6: preview = export through the app's bake, M13's bakes, disposal
 *       (readback and bake3d each run for minutes, longer than a console tool waits: start one unawaited,
 *        window.__r = undefined; window.__forgeGraphicCheck({ bake3d: true }).then(r => window.__r = r, e => window.__r = String(e)),
 *        then read window.__r?.summary until it is there)
 *   await window.__forgeGraphicCheck({ indic: true })                M22's numeric halves, then phase 1's Indic render check
 *   await window.__forgeGraphicCheck({ primitives: true })                 phase 1's exit (§6.12) and M13's first half
 *   await window.__forgeGraphicCheck({ pathLength: true })                                                     M8
 *   await window.__forgeGraphicCheck({ strokes: { widths: [1, 2, 3] } })          M19's PNGs, for graphic.int's read
 *   await window.__forgeGraphicCheck({ templates: ['counter', 'bars'] })        phase 2's exit: each template's specs.json fixtures
 *   await window.__forgeGraphicCheck({ indic: true, templates: [...] })      and the Indic render check over their Hindi and Telugu
 *   await window.__forgeGraphicCheck({ parity: true, templates: ['timeline', 'before-after', 'versus'] })   step 6 (§9): flat at both shapes and with each depth
 *   const r = await window.__forgeGraphicCheck({ curves: { names: [...], clipId: '<id>' } })     M14, blind (§6.10)
 *   const r = await window.__forgeGraphicCheck({ look: { clipIds: ['<id>', ...] } })        the look rating, blind (§6.10)
 *   await window.__forgeGraphicCheck({ find: ['timeline', 'before-after', 'versus'] })   3D templates piece 2: Find with the stubbed answer
 *
 * Every option is independent; one not passed runs nothing. The result carries
 * the numbers, a bounded sample of the frames drawn (PNG data URLs, never all
 * of them), a `summary` to copy into EFFECTS.md §61, and `navigator.userAgent`,
 * so a result names the browser that made it. The same frames are put on the
 * page as a contact sheet.
 *
 * Installed in the harness and, behind `import.meta.env.DEV`, in the
 * development app (`src/renderer/src/main.tsx`). M3 and M22 depend on
 * Electron 44's Chromium, ICU and HarfBuzz, so they are run in `npm run dev`'s
 * DevTools console, never on the harness page, whose browser is whichever
 * opened it; the timings may fall back to the harness with its user agent
 * recorded (§6.11, "Where it runs").
 *
 * Phase 1's `primitives` and `indic` drive the app's own code: the graphic's
 * preview frames and bake (graphicCanvas.ts, through the drawer seam), a text
 * clip's `renderTextPng` and the captions' `bakeCaptions`. In the development
 * app they write: three title-frame sequences per primitives case, under clip
 * ids `graphic-check-primitives-<run>-<case>-{a,b,canvas}`, and the caption
 * frames, which `bakeCaptions` clears first, so the next export bakes its own.
 * The harness bridge counts those writes instead. The page has no file
 * system, so what is meant to be kept (the Indic sheet) is handed back in the
 * result for you to save.
 *
 * Phase 0 measures; it decides nothing. The verdicts are §6.15's outcome
 * table's, read by the phase's recorder. What this file throws on is only its
 * own failure: nothing drawn, a frame outside its box, a texture read back
 * blank, where a number would otherwise be reported that measured nothing.
 *
 * Run the timings (encode, blur) with the window visible, in front, and
 * untouched until the call returns. A main-thread `toBlob` encodes in the
 * renderer's idle time, so its pace follows the frame cadence: the same check
 * in the same page measured 16 ms a frame at 60 Hz and 882 ms once the page
 * was throttled to one frame a second. Each timing result carries the cadence,
 * the visibility and focus before and after, and a 2×2 canvas's `toBlob`, and
 * says THROTTLED when the cadence was not a display's.
 */

import { DEFAULT_TEXT, emptyProject, type Clip, type MediaAsset, type Project, type TextSpec } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { drawTextOnto } from '@shared/render/textPaint'
import { LINE_HEIGHT, layoutText } from '@shared/render/textLayout'
import { fontFamilies } from '@shared/assets/catalog'
import { mediaUrl } from '@shared/mediaUrl'
import type { GraphicSpec, GraphicTemplateId } from '@shared/graphics/template'
import { graphicStyleOf, resolveGraphicStyle, type GraphicStyle } from '@shared/graphics/style'
import { DRAWERS } from '@shared/graphics/templates/index'
import { graphicTargetsAt } from '@shared/graphics/targets'
import { textItems, textSpecOf, type DrawItem, type Drawer, type GraphicTargets, type TextItem, type TextLook, type TextMeasure } from '@shared/graphics/items'
import { drawListAt, graphicBox, onsetTargetsAt } from '@shared/graphics/drawList'
import { paintDrawList2d } from '@shared/graphics/paint'
import { beatFrame, graphicMovingFrames } from '@shared/graphics/frame'
import { entrance, type MotionEase } from '@shared/graphics/motion'
import { STROKE_TOLERANCE, flattenPath, headGrowAt, strokeAt, strokeWidth, type PathGeometry, type Point } from '@shared/graphics/stroke'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import { planBakeOf } from '@shared/captions/bake'
import { encodeFrames, setPoolCanvases, type PoolCanvas } from '../encodePool'
import { sharedRenderer } from '../threeShared'
import { GRAPHIC_POOL_DEPTH, bakeGraphicSequence, forgetGraphicPreview, graphicFrameCanvases, graphicMeasure, graphicPreviewCanvas } from '../graphicCanvas'
import { renderTextPng } from '../textCanvas'
import { bakeCaptions } from '../captionBake'
import { faceSettled, useCatalog } from '../catalog'
import { useEditor } from '../store'
import specsText from '../../../../tests/fixtures/graphics/specs.json?raw'
import { checkCompositor, type CompositorResult } from './compositorCheck'
import { checkFocus, checkGlow, type FocusResult, type GlowResult } from './glowCheck'
import { checkDepth, type DepthResult } from './depthCheck'
import { checkDepthTemplates } from './depthTemplatesCheck'
import { WEBGL_MISSING_NOTE } from '../graphicCompositor'
import { FLAT_PARITY_WIDE, depthTemplatesVerdict, isDepthTemplate, type DepthTemplateCase, type FlatParityRow } from './depthTemplatesMeasure'
import { checkScreenCard, type ScreenCardResult } from './screenCardCheck'
import { checkScreenCardRecording, type ScreenCardRecordingResult } from './screenCardRecordingCheck'
import { checkReadback, type ReadbackResult } from './readbackCheck'
import { checkBake3d, type Bake3dResult } from './bake3dCheck'
import { checkFind, type FindResult } from './findCheck'
import { HARNESS_STEP_SIX } from './graphicsStub'
import {
  BLIND_FPS,
  CURVE_QUESTIONS,
  LOOK_MIN_CLIPS,
  LOOK_QUESTIONS,
  LOOK_VARIANTS,
  M8_BAR,
  M19_BAR,
  SYNTHETIC,
  alphaAgainst,
  alphaOutside,
  contains,
  cropRgba,
  diffOverInk,
  diffRgba,
  folderOf,
  framePath,
  inkBox,
  largestGap,
  lengthPct,
  m13Line,
  padRect,
  pathLengthReadings,
  percentile,
  perFrameMs,
  preBaseLead,
  primitivesVerdict,
  siblingPath,
  spread,
  strokeBand,
  strokeLines,
  strokeWidthsError,
  syntheticBox,
  syntheticPanelAt,
  blindLines,
  blindPage,
  curvesError,
  fixtureTargets,
  framesAt,
  graphicClipOf,
  conjunctLetters,
  conjunctsNarrower,
  conjunctsOf,
  describeConjuncts,
  indicItemPass,
  type ConjunctReading,
  indicTemplateCases,
  letterBlind,
  lookError,
  parseTemplateFixtures,
  saveKeyLine,
  BLIND_KEY_FIELD,
  shapedText,
  tallyBy,
  templateCasesFor,
  templateVerdict,
  unionRect,
  type PathLengthRow,
  type PathLengthVerdict,
  type ToleranceReading,
  type PixelDiff,
  type PrimitivesReading,
  type PrimitivesVerdict,
  type Rect,
  type Spread,
  type BlindPage,
  type Lettered,
  type TemplateFixture,
  type TemplateReading,
  type TemplateVerdict
} from './graphicMeasure'

/* ---------------------------------------------------------------- options */

export interface GraphicCheckOptions {
  /**
   * M1 (`region`, `pool`) and M2 (`workers`): §6.15's synthetic graphic,
   * `frames` of it (120 when absent), encoded through `encodeFrames` per
   * region and pool depth, and in module workers. `pool` and `region` default
   * to [1, 2, 4] and ['canvas', 'box'] when neither `workers` nor either of
   * them is given; `workers` runs on `region` (['canvas'] when absent) beside
   * a four-deep pool on the same frames.
   */
  encode?: { frames?: number; region?: ('canvas' | 'box')[]; pool?: number[]; workers?: number[] }
  /** M3: the Indic words segmented into grapheme clusters and painted cluster by cluster. */
  segments?: boolean
  /** M5: a ten-word line, every word under `blur(px)` every frame (60 frames when absent). */
  blur?: { words?: number; px?: number; frames?: number }
  /**
   * M6's phase-0 parts: the §51 clusters through a `CanvasTexture`, and colour,
   * with colour management on and off. With `templates` too (docs/CLIPS.md
   * §9, "Measure in the harness"; the 3D templates' piece 3), its phase-3 half
   * over the named templates, after the `templates` row: each fixture's flat
   * preview against the export at 9:16 (the `templates` row's own cases) and
   * 16:9 (read here, 1920×1080), and with each depth at 540×960 and 960×540,
   * its settled frame against the flat one, its text items against the flat
   * ones, and WebGL missing (`depthTemplatesCheck.ts`, `result.parity.templates`).
   */
  parity?: boolean
  /**
   * Phase 3's piece 1 (§6.16): hand-made lists through each of the
   * compositor's three routes (`paintDrawList3d`) against painter A, per
   * channel, with §6.12's bars (`COMPOSITOR_BAR`); the shared renderer's
   * `info.memory` before a build and after `dispose`; and WebGL pretended
   * missing (the flat picture, `WEBGL_MISSING_NOTE` once, the Preview's mark).
   * `compositorCheck.ts`.
   */
  compositor?: boolean
  /**
   * M7 (§6.15, §6.16 "Glow"; phase 3's piece 2): a glowing shape over a
   * transparent frame through a compositor on each named glow route: alpha
   * beyond the glow's reach, the glow's alpha outside the shape, the base
   * under the glow against painter A, the time per frame, `info.memory`.
   * `true` is both routes; `'pmndrs'` is a scratch branch's and is only
   * named in the notes. `glowCheck.ts`.
   */
  glow?: ('unreal' | 'quad' | 'pmndrs')[] | true
  /** Phase 3's piece 2: the focus blur, a plane at radius 0 against painter A and one at 10 px, with the frame's border alpha. `glowCheck.ts`. */
  focus?: boolean
  /**
   * Phase 3's piece 3 (§6.16; §6.11's `parity` row, phase 3's half): specs.json's
   * English counter and ring under each depth (and as a hero under neon and energetic) through
   * `paintDrawList3d`, against the flat twin: the settled frame (0 by route
   * one), the last moving frame's camera (all 0), the first inked frame (not
   * the twin's), the hero's glow (0 beyond its reach, and present), with a
   * contact sheet of each entrance. `depthCheck.ts`.
   */
  depth?: boolean
  /**
   * Phase 3's piece 4 (§6.16, "The screen card"): Tilt in and Pull back under
   * `clean` and `energetic` through `paintDrawList3d` over a stand-in
   * recording the harness paints (this page has no preload to pull a file's
   * frames): the landing frame against a plain `drawImage` into the card's
   * box, the hole after it, frame 0's opacity, the camera at the landing,
   * and Pull back drawn flat; piece 5 adds the edge sweep under the glowing
   * style read (`energetic`): its frames, the frame after its loop against
   * the held card, its glow beyond its reach, a contact sheet of its loop and
   * its milliseconds a frame. `screenCardCheck.ts`. A path instead (piece 6,
   * §6.11's `screenCard: '<path>'`, M20): the development app's run over a
   * real recording (`screenCardRecordingCheck.ts`); the harness page has no
   * preload to probe or pull a file, and says so.
   */
  screenCard?: boolean | string
  /**
   * M12 (§6.15, §6.11's `readback` row; phase 3's piece 6): the three ways of
   * getting a compositor frame out, timed over `frames` frames (120 when
   * absent) on the hero counter at 1080×1920, each route's PNG read against
   * the frame it read for straight alpha (`readbackCheck.ts`). `true` is all
   * three. It measures; the bake keeps drawImage.
   */
  readback?: ('drawImage' | 'readPixels' | 'readRenderTargetPixelsAsync')[] | true
  /** The frames `readback` times (§6.15's row: `frames: 120`); read by `readback` alone. */
  frames?: number
  /**
   * Phase 3's piece 6 (§6.12's "Phase 3" exit): preview = export within 1/255
   * for the 2.5D counter and ring and the screen card, through the Preview's
   * canvas, the harness's frames and the app's bake; M13's bakes (a 2.5D
   * counter and the screen card, each baked twice); `info.memory` back after
   * the bakes and the clips' removal (`bake3dCheck.ts`).
   */
  bake3d?: boolean
  /**
   * M22's numeric halves: each §51 cluster drawn whole and one code point at
   * a time (phase 0, bare `drawTextOnto`); then phase 1's half of the Indic
   * render check (§6.11): a text clip's bake and a caption's bake in a Latin
   * face, read for the `INDIC_FONTS` face the site loads (§6.20), and the
   * clusters through a draw list's text item and `paintDrawList2d` against
   * `drawTextOnto` directly.
   */
  indic?: boolean
  /**
   * Phase 1's exit (§6.12) and M13's first half: `PRIMITIVES_SPEC` through
   * the drawer seam, each of `PRIMITIVE_CASES` drawn by the preview path
   * (`graphicFrameCanvases`) and baked twice by `bakeGraphicSequence` on the
   * export's box route, each PNG decoded and read against the preview.
   */
  primitives?: boolean
  /**
   * M8: each of `M8_PATHS` as an off-DOM `SVGPathElement`, its
   * `getTotalLength()` and `getPointAtLength()` against `flattenPath` and
   * `strokeAt` at each of `M8_TOLERANCES`; agreement in % and px, and ms.
   */
  pathLength?: boolean
  /**
   * M19's PNGs: a horizontal and a diagonal stroke per width (px at 1080
   * wide; [1, 2, 3] when absent, at most `STROKE_BANDS.max` of them, each at
   * most `STROKE_BANDS.maxWidth`: `strokeWidthsError`), baked by
   * `bakeGraphicSequence` into the app's title-frame folder, which the result
   * names for `FORGE_GRAPHIC_FRAMES` (graphic.int's M19 read).
   */
  strokes?: { widths?: number[] }
  /**
   * Phase 2's exit (§6.11's `templates` row, §6.12): each fixture of
   * `tests/fixtures/graphics/specs.json` whose template is named, through the
   * template's own drawer, read as `primitives` reads a case
   * (`readGraphicCase`) and judged by `templateVerdict` against
   * `TEMPLATES_BAR`, per shape and per template. An id no drawer draws, or a
   * template with no fixture, is named in the result. With `indic`, the Indic
   * render check also runs over the named templates' Hindi and Telugu
   * fixtures (`checkIndicTemplates`).
   */
  templates?: GraphicTemplateId[]
  /**
   * M14 (§6.10): the named graphic clip of the open project under each named
   * curve (`CurveName`s and `spring1`, M14's six in `M14_CURVES`), lettered
   * and shown blind on the page; the key in the result only.
   */
  curves?: { names: MotionEase[]; clipId: string }
  /**
   * 3D templates piece 2 (docs/CLIPS.md §9): Find graphics' own path for each
   * named one of step 6's three with the harness's stubbed answer
   * (findCheck.ts): offered, placed, beats, seconds, every string drawn at the
   * settled frame, sounds. Plain data; nothing on the page's timeline changes.
   */
  find?: GraphicTemplateId[]
  /** The look rating (§6.10): each named graphic clip under `LOOK_VARIANTS`, lettered per clip and shown blind with `LOOK_QUESTIONS`; the keys in the result only. */
  look?: { clipIds: string[] }
}

/** Every option, in the order `runGraphicCheck` runs them. */
export const GRAPHIC_CHECK_OPTIONS = ['encode', 'segments', 'blur', 'parity', 'compositor', 'glow', 'focus', 'depth', 'screenCard', 'readback', 'bake3d', 'indic', 'primitives', 'pathLength', 'strokes', 'templates', 'curves', 'look', 'find'] as const
export type GraphicCheckOption = (typeof GRAPHIC_CHECK_OPTIONS)[number]

/** The options a call asked for, in run order: each one by itself, so an option not passed runs nothing (the file's rule). */
export function askedOptions(options: GraphicCheckOptions): GraphicCheckOption[] {
  return GRAPHIC_CHECK_OPTIONS.filter((name) => Boolean(options[name]))
}

/* ------------------------------------------------------------- the result */

export interface CheckFrame {
  label: string
  /** A PNG data URL. */
  png: string
}

export interface EncodeRun {
  route: 'pool' | 'workers'
  region: 'canvas' | 'box'
  /** Pool depth, or workers. */
  depth: number
  frames: number
  width: number
  height: number
  /**
   * §6.15's "ms per frame at p50 and p95", M1's and M2's figure: at every
   * frame, the span of `depth` consecutive writes over `depth`
   * (`perFrameMs`), so a burst of writes from encodes that finished together
   * is counted once.
   */
  msPerFrame: Spread
  /** The run's wall time, first draw to last write, over its frames: one number, msPerFrame's mean in effect. */
  wallMsPerFrame: number
  wallMs: number
  /**
   * Each frame's own encode, from its start to its bytes: `toBlob`'s call to
   * its blob (the pool, timed on the pool's own canvases), or the
   * `postMessage` to the worker's reply (workers). Its floor is `toBlob2x2`
   * in the result's conditions.
   */
  encodeMs: Spread
  /** Workers only: `convertToBlob` inside the worker, as the worker timed it. */
  workerEncodeMs?: Spread
  /**
   * Secondary: between one frame's write and the next's. Deeper than 1 it is
   * bursty (writes back to back, then a wait), so neither its p50 nor its p95
   * is a frame's cost; msPerFrame is.
   */
  gapMs: Spread
  /** The draw callback's own time: the commands, not their rasterising, which the encode pays. */
  drawMs: Spread
  bytes: Spread
}

export interface PageConditions {
  visibility: string
  focused: boolean
  /** The median gap between animation frames over up to ten frames or 2 s; null when no frame came in that time. */
  rafMs: number | null
}

/**
 * What the renderer's scheduling was doing while a timing ran. A main-thread
 * `toBlob` encodes in idle time, so its pace has the frame cadence as a floor;
 * a throttled page (hidden, occluded, or slowed for another reason) drops the
 * cadence to about a frame a second and every pool figure with it, while a
 * worker's `convertToBlob` is unaffected.
 */
export interface RunConditions {
  before: PageConditions
  after: PageConditions
  /** A 2×2 canvas's `toBlob`, call to blob, one after another: the scheduling's floor under every encode here. */
  toBlob2x2: Spread
  /** The page was not visible, or an animation frame came slower than THROTTLE_FRAME_MS or not at all, before or after. */
  throttled: boolean
}

export interface WorkerRun {
  route: 'workers'
  region: 'canvas' | 'box'
  workers: number
  /** Why no worker ran: a refusal by the page's CSP reads here, never as a throw. */
  refused: string
}

export interface EncodeResult {
  synthetic: { width: number; height: number; panel: Rect; box: Rect; frames: number }
  conditions: RunConditions
  /**
   * The page's Content-Security-Policy, from its meta tag (a policy sent as a
   * header is not seen here); null when it has none. The harness page has
   * none, so only `npm run dev`'s renderer, whose index.html carries the app's
   * policy, answers whether that policy admits the module worker.
   */
  csp: string | null
  runs: EncodeRun[]
  workers: (EncodeRun | WorkerRun)[]
  /** The box route's frames against the canvas route's, cropped to the box: the same picture, or the box is wrong. */
  boxAgainstCanvas?: PixelDiff
  /** The workers' PNGs against the pool's, frame 0 and the last: byte-equal, or decoded and compared. */
  workersAgainstPool?: { frame: number; sameBytes: boolean; diff: PixelDiff | null }[]
  note: string
}

export interface SegmentRow {
  word: string
  /** Intl.Segmenter's grapheme clusters, in order. */
  clusters: string[]
  count: number
  /** The cumulative per-cluster paint's last frame against the word drawn whole, over the word's box. */
  diff: PixelDiff
  equal: boolean
}

export interface SegmentsResult {
  font: string
  locale: string
  rows: SegmentRow[]
}

export interface BlurResult {
  words: number
  px: number
  frames: number
  width: number
  height: number
  /** Per frame, every word under `blur(px)`, drawn and then encoded by `toBlob` as a bake pays for it: the draw's start to the blob. */
  blurMs: Spread
  /** The same frames without the filter, each timed just before its blurred twin, on the same canvas. */
  plainMs: Spread
  /** Frame by frame, blurMs less plainMs: what the filter adds to a frame's bake. M5's bar reads its p95. */
  addedMs: Spread
  /** The draw calls alone, with the filter and without: the commands, which the canvas rasterises when the encode reads it. */
  blurDrawMs: Spread
  plainDrawMs: Spread
  conditions: RunConditions
  note: string
}

export interface ColourSquare {
  name: string
  /** The canvas's pixel and three's, at the square's middle (straight RGBA). */
  canvas: number[]
  three: number[]
  /** Over the square's inside, three against the canvas. */
  diff: PixelDiff
}

export interface ParitySetting {
  setting: 'on' | 'off'
  /** What the setting is, in three's terms. */
  means: string
  /** The clusters through the texture at 1:1, against the canvas they were uploaded from: the whole frame, and the ink. */
  indic: { frame: PixelDiff; ink: PixelDiff }
  colour: ColourSquare[]
  /** The largest difference in levels of any colour square. */
  colourMax: number
}

export interface ParityResult {
  rig: string
  settings: ParitySetting[]
  /** With `templates` (§9's "Measure in the harness"; the 3D templates' piece 3): the named templates flat and with each depth (`checkParityTemplates`). */
  templates?: ParityTemplatesResult
}

export interface FontCandidate {
  font: string
  scripts: Script[]
  /** §6.15: installed only if a Latin probe in it differs from the same probe in a family that does not exist. */
  installed: boolean
  latinDiffers: boolean
  /** Its own drawing of a letter of each script differs from the fallback's: it has the script and is not the fallback. */
  scriptDiffers: Partial<Record<Script, boolean>>
}

export interface IndicRow {
  cluster: string
  codePoints: string[]
  script: Script
  /** Has a virama: a conjunct, which shaping must draw narrower than its parts. */
  conjunct: boolean
  wholeWidth: number
  /** Each code point measured alone. A lone mark takes HarfBuzz's dotted circle, so its width here is mostly the circle's. */
  codePointWidths: number[]
  /** Their sum: inflated by a dotted circle per mark (`marks`, and the result's `dottedCircleWidth`), so not the reading. */
  sumWidth: number
  /** Combining marks (virama, vowel signs) among the code points: each one drawn alone carries a dotted circle. */
  marks: number
  /** The cluster's letters without its marks, each measured alone: no circle. A conjunct drawn unshaped is at least this wide. */
  baseWidth: number
  /** Conjuncts only (null otherwise): the whole advance narrower than `baseWidth`, which an unshaped drawing cannot be. */
  narrower: boolean | null
  /**
   * The whole drawing against the one drawn a code point at a time through
   * the same painter, over the two's ink. The per-code-point frame carries a
   * dotted circle on every lone mark, so this differs for any engine that
   * draws circles, shaped or not; it is the reading the plan's mutation needs
   * (an Array.from split in the painter makes the two frames equal), and
   * `narrower`, the eye check and `resolvedBy` are the readings for shaping.
   */
  diff: PixelDiff
  /** More than 1/255 mean (§6.11's proposal). */
  differs: boolean
  /** For a pre-base vowel sign (कि): the consonant drawn alone, found inside the whole drawing, sits right of where it was drawn (`preBaseLead`); null where there is none. */
  matraFirst: boolean | null
  /** That shift, in pixels: about the matra's width when shaped, 0 when drawn in logical order. */
  consonantShift: number | null
  /** The whole width equals the missing-glyph box's, once per code point. */
  likeMissingGlyph: boolean
  /** Installed candidates of the cluster's script whose drawing of it equals the painter's, pixel for pixel. */
  resolvedBy: string[]
  /** Every installed candidate of the script: its width and its drawing's mean difference from the painter's. */
  candidates: { font: string; width: number; mean: number }[]
}

export interface IndicResult {
  font: string
  px: number
  width: number
  missingGlyphWidth: number
  /** U+25CC, the dotted circle HarfBuzz draws under a lone mark, measured in the painter's font. */
  dottedCircleWidth: number
  candidates: FontCandidate[]
  rows: IndicRow[]
  note: string
  /** Phase 1's half (§6.11, "The Indic render check"), run after phase 0's. */
  phase1?: IndicPhase1Result
  /** Phase 2's half, with `templates`: every named template's Hindi and Telugu fixture, after phase 1's. */
  templates?: IndicTemplatesResult
}

export interface IndicPaintRow {
  cluster: string
  script: Script
  /** The face the text item's look names (`textItems` sets a shaped piece's `INDIC_FONTS` face), and the catalogue's state of it when it was drawn. */
  face: string
  faceState: string
  /** The item painted by `paintDrawList2d` (through `graphicFrameCanvases`) against one `drawTextOnto` call with `textSpecOf` of it: one function, one spec, expected equal. */
  paintAgainstDirect: PixelDiff
  equal: boolean
  /** The whole item against one item per code point through the same painter, over the two's ink: differs by more than 1/255 mean, or the painter splits. */
  wholeAgainstSplit: PixelDiff
  differs: boolean
  /** The item holds a conjunct (`conjunctsOf`), not merely a virama: a word-final virama makes none. */
  conjunct: boolean
  /** Each conjunct (`conjunctsOf`) measured alone in the item's look, against its letters (`conjunctLetters`), each alone; `narrower` is read from these. */
  conjuncts: ConjunctReading[]
  /**
   * The graphic measure's advance of the whole item, and of its code points without their marks: phase 1's
   * first reading, kept for its tables (for a cluster that is exactly one conjunct they are that conjunct's
   * two numbers). Over a phrase they are no verdict: a spacing vowel sign widens the whole and is left out of
   * the sum. The verdict is `conjuncts`'.
   */
  wholeWidth: number
  baseWidth: number
  /** `conjunctsNarrower(conjuncts)`: null with no conjunct, true when every conjunct is narrower than its letters. */
  narrower: boolean | null
  /** कि only: the consonant drawn alone found right of where it was drawn, inside the whole drawing (`preBaseLead`). */
  matraFirst: boolean | null
  consonantShift: number | null
}

export interface IndicSiteRow {
  site: 'text clip' | 'caption'
  /** The function that baked it. */
  call: string
  /** The site's own face, a Latin one, and the `INDIC_FONTS` face its words need. */
  font: string
  face: string
  /** The catalogue's state of `face` before the site ran and after. */
  before: string
  after: string
  /** The site's frame, decoded, against the same picture drawn by `drawTextOnto` just before it ran and just after; null where no frame could be read. */
  againstBefore: PixelDiff | null
  againstAfter: PixelDiff | null
  /** The face not loaded before, loaded after, the frame equal to the after drawing and different from the before one; null where this run cannot tell (`reason`). */
  seen: boolean | null
  reason: string
}

export interface IndicPhase1Result {
  /** The catalogue the faces load through, as this page has it. */
  catalog: string
  sites: IndicSiteRow[]
  paint: IndicPaintRow[]
  /** The whole-drawn clusters through the painter, for the eye check beside graphic.int's libass sheets; the page has no file system, so it is handed back. */
  sheet: { path: string; png: string }
  note: string
}

export interface PrimitiveCaseResult {
  name: PrimitiveCase
  /** The frames read, within the clip: the progress frames, the last moving frame and the held end. */
  frames: number[]
  /** `graphicBox` over the clip, and the box the bake returned: the same, or the bake's region is not the box's. */
  box: Rect | null
  bakeBox: Rect | null
  boxAgrees: boolean
  /** The frames read that the bake drew (those before `moving`), in the order of `reading.bakeAgainstPreview`. */
  bakeFrames: number[]
  reading: PrimitivesReading
  verdict: PrimitivesVerdict
  /** `paintDrawList2d` over each moving frame's list on a 1080×1920 canvas, one pixel of it copied to a 1x1 probe and read after each, so the rasterisation is in the figure. */
  drawMs: Spread
  /** The box route's first bake, its writes `GRAPHIC_POOL_DEPTH` at a time (`perFrameMs`, as M1 reads a pool): its frames drawn and encoded at `region`; null where the writes could not be watched. */
  encodeMsPerFrame: Spread | null
  /** The same of the canvas route's bake, at 1080×1920. */
  canvasEncodeMsPerFrame: Spread | null
  /** The box route's first bake and the canvas route's, call to answer: faces, lists, box, clear, draw, encode and write. */
  bakeWallMs: number
  canvasWallMs: number
  region: { width: number; height: number }
  /** The box route's two bakes' ffmpeg patterns, and the canvas route's: on disk in the development app, for M13's framemd5. */
  patterns: [string, string]
  canvasPattern: string
  /** Where the box route's PNGs were read from: the writes as they were made, the files the main process wrote, or nowhere. */
  bytesFrom: 'writes' | 'files' | 'none'
}

export interface PrimitivesResult {
  fps: number
  width: number
  height: number
  /** The clip's frames, the moving ones, and each progress with the frame it lands on. */
  total: number
  moving: number
  progress: { p: number; frame: number }[]
  catalog: string
  cases: PrimitiveCaseResult[]
  conditions: RunConditions
  note: string
}

export interface PathLengthPathRow {
  name: string
  d: string
  /** The browser's `getTotalLength()`, and for a circle its 2πr. */
  theirs: number
  exact?: number
  /** Ms for the element, its length and `M8_SAMPLES + 1` points, once. */
  theirsMs: number
  /** Per tolerance, coarsest first: our length, its agreement, the largest point gap, the pieces, and ms for `flattenPath` and the same points (the mean of `M8_REPEATS` runs). */
  at: { tolerance: number; ours: number; lengthPct: number; pointPx: number; pieces: number; oursMs: number }[]
}

export interface PathLengthResult {
  tolerances: number[]
  samples: number
  paths: PathLengthPathRow[]
  verdict: PathLengthVerdict
  /** Where `STROKE_TOLERANCE` stands in the verdict. */
  strokeTolerance: { value: number; pass: boolean | null }
  /** The paths marked `open` (the circles under `M8_OPEN_BELOW`, §6.3's open question), which the second verdict leaves out. */
  open: string[]
  /** The verdict over every path but `open`; beside `verdict`, so the readout answers the open question neither way. */
  verdictWithoutOpen: PathLengthVerdict
  strokeToleranceWithoutOpen: { value: number; pass: boolean | null }
  note: string
}

export interface StrokesWidthRow {
  /** The width asked for, in px at 1080 wide; what the painter would draw for it unscaled (`strokeWidth`, the floor), and what was drawn. */
  width: number
  floored: number
  /** The band's lines read back from the bake's first PNG (`strokeLines`): width across and slope, horizontal then diagonal. */
  read: { width: number; slope: number; centre: number }[]
  /** The painter's picture (graphicFrameCanvases) against the same lines drawn natively at `lineWidth` = width, over the band: alpha only. */
  againstNative: { max: number; coverage: [number, number] }
}

export interface StrokesResult {
  widths: number[]
  /** The scale each stroke is drawn under (`strokesScale`): 1 when no width is under the floor. */
  scale: number
  frames: { moving: number; baked: number; equal: number }
  rows: StrokesWidthRow[]
  pattern: string
  /** The folder the bake wrote, for `FORGE_GRAPHIC_FRAMES`; null on the harness page, whose bridge writes no file. */
  folder: string | null
  /** The first PNG as baked, where its bytes could be read: the file itself, for a folder of your own where the page has none. */
  png: string | null
  bytesFrom: 'writes' | 'files' | 'none'
  note: string
}

export interface GraphicCheckResult {
  userAgent: string
  page: string
  date: string
  encode?: EncodeResult
  segments?: SegmentsResult
  blur?: BlurResult
  parity?: ParityResult
  compositor?: CompositorResult
  glow?: GlowResult
  focus?: FocusResult
  depth?: DepthResult
  /** `screenCard: true`'s stand-in reading, or a path's M20 reading. */
  screenCard?: ScreenCardResult | ScreenCardRecordingResult
  readback?: ReadbackResult
  bake3d?: Bake3dResult
  indic?: IndicResult
  primitives?: PrimitivesResult
  pathLength?: PathLengthResult
  strokes?: StrokesResult
  templates?: TemplatesResult
  /** The key of each is in it, never in `summary`, `notes`, `frames` or on the page. */
  curves?: CurvesResult
  look?: LookResult
  find?: FindResult
  /** One line per figure, to copy. */
  summary: string[]
  notes: string[]
  frames: CheckFrame[]
}

/* -------------------------------------------------------------- constants */

/* The theme's own (styles.css @theme): accent-500, ink-950 (the page), ink-50. */
const BLUE = '#2563eb'
const CREAM = '#f6f2ea'
const NEAR_BLACK = '#100e0b'

type Script = 'deva' | 'telu'

/** EFFECTS §51's clusters (EFFECTS.md:4721): क्ष त्र ज्ञ श्र कि, క్ష త్ర శ్రీ కి స్త. */
export const INDIC_CLUSTERS: readonly string[] = [
  'क्ष',
  'त्र',
  'ज्ञ',
  'श्र',
  'कि',
  'క్ష',
  'త్ర',
  'శ్రీ',
  'కి',
  'స్త'
]

/** M3's words (§6.15): स्कूल, क्षत्रिय, स्त्री, తెలుగు, క్ష, స్త్ర; then the clusters not among them. */
const M3_WORDS: readonly string[] = [
  'स्कूल',
  'क्षत्रिय',
  'स्त्री',
  'తెలుగు',
  'క్ష',
  'స్త్ర'
]

const VIRAMA = /[्్]/
const PRE_BASE_I = 'ि'
/** A combining mark: a virama or a vowel sign, which HarfBuzz draws on a dotted circle when it stands alone. */
const MARK = /\p{M}/u
/** U+25CC DOTTED CIRCLE. */
const DOTTED_CIRCLE = String.fromCodePoint(0x25cc)

/**
 * Slower than this between animation frames, the page is throttled, not
 * showing a display's cadence (60 Hz is 16.7 ms, 120 Hz 8.3; 40 Hz is a floor
 * no display the app targets runs under). The check's own line, a proposal.
 */
const THROTTLE_FRAME_MS = 25

/*
 * Faces that may hold Devanagari or Telugu, named per script so a face is
 * only ever matched against a script it was made for: a Telugu face drawing a
 * Devanagari cluster falls back to the very face the painter fell back to,
 * and would read as a match. §6.20's two Noto faces first, then the Mac's,
 * then Windows', then two that either may have.
 */
const FONT_CANDIDATES: readonly { font: string; scripts: Script[] }[] = [
  { font: 'Noto Sans Devanagari', scripts: ['deva'] },
  { font: 'Noto Sans Telugu', scripts: ['telu'] },
  { font: 'Kohinoor Devanagari', scripts: ['deva'] },
  { font: 'Devanagari Sangam MN', scripts: ['deva'] },
  { font: 'Devanagari MT', scripts: ['deva'] },
  { font: 'ITF Devanagari', scripts: ['deva'] },
  { font: 'Shree Devanagari 714', scripts: ['deva'] },
  { font: 'Kohinoor Telugu', scripts: ['telu'] },
  { font: 'Telugu Sangam MN', scripts: ['telu'] },
  { font: 'Telugu MN', scripts: ['telu'] },
  { font: 'Nirmala UI', scripts: ['deva', 'telu'] },
  { font: 'Mangal', scripts: ['deva'] },
  { font: 'Aparajita', scripts: ['deva'] },
  { font: 'Kokila', scripts: ['deva'] },
  { font: 'Utsaah', scripts: ['deva'] },
  { font: 'Gautami', scripts: ['telu'] },
  { font: 'Vani', scripts: ['telu'] },
  { font: 'Arial Unicode MS', scripts: ['deva', 'telu'] },
  { font: 'Lohit Devanagari', scripts: ['deva'] },
  { font: 'Lohit Telugu', scripts: ['telu'] }
]
const NO_SUCH_FAMILY = 'Forge No Such Family 7f3a'
const SCRIPT_PROBE: Record<Script, string> = { deva: 'क', telu: 'క' }
const LATIN_PROBE = 'Hamburgefonstiv 0123'

/** At most this many frames ride in a result; each is a PNG data URL. */
const MAX_FRAMES = 48

/* ---------------------------------------------------------------- helpers */

/** A plain text spec: no shadow, outline, tracking or casing, so the letters are the only ink. */
function textSpec(content: string, patch: Partial<TextSpec> = {}): TextSpec {
  return { ...DEFAULT_TEXT, content, color: CREAM, uppercase: false, tracking: 0, shadow: 0, stroke: 0, version: 1, ...patch }
}

/*
 * A plain context, as the bake's and the preview's are: `willReadFrequently`
 * would put it on the CPU, and the timings and the pixels would then be a
 * different canvas's from the one that ships.
 */
function canvas2d(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('graphic check: no 2D context')
  return { canvas, ctx }
}

const pixels = (ctx: CanvasRenderingContext2D): Uint8ClampedArray => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data

/**
 * The font `drawTextOnto` set for a spec, read back from the context it drew
 * on: the painter's own string, not a copy of its rule (`fontString`,
 * textPaint.ts), so a measurement made with it measures what was drawn.
 */
function painterFont(spec: TextSpec, width: number, height: number): string {
  const { ctx } = canvas2d(width, height)
  drawTextOnto(ctx, spec, width, height)
  return ctx.font
}

function crop(source: HTMLCanvasElement, rect: Rect): HTMLCanvasElement {
  const { canvas, ctx } = canvas2d(Math.max(1, rect.width), Math.max(1, rect.height))
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height)
  return canvas
}

/** Pictures in a grid, each cell scaled to fit, on one canvas: a sheet for the eye. */
function sheet(rows: HTMLCanvasElement[][], cell: { width: number; height: number }): HTMLCanvasElement {
  const columns = Math.max(1, ...rows.map((r) => r.length))
  const { canvas, ctx } = canvas2d(columns * cell.width, Math.max(1, rows.length) * cell.height)
  ctx.fillStyle = NEAR_BLACK
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  rows.forEach((row, r) =>
    row.forEach((picture, c) => {
      const scale = Math.min(1, (cell.width - 8) / picture.width, (cell.height - 8) / picture.height)
      const w = picture.width * scale
      const h = picture.height * scale
      ctx.drawImage(picture, c * cell.width + (cell.width - w) / 2, r * cell.height + (cell.height - h) / 2, w, h)
    })
  )
  return canvas
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** A PNG's pixels as straight RGBA, decoded as the bundled ffmpeg would read the file: no colour conversion. */
async function decodePng(bytes: ArrayBuffer, width: number, height: number): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none'
  })
  // A PNG of another size would be drawn at 0,0 and read as a crop or a pad of itself: said instead.
  if (bitmap.width !== width || bitmap.height !== height) {
    const found = `${bitmap.width}x${bitmap.height}`
    bitmap.close()
    throw new Error(`graphic check: a PNG is ${found}, not the ${width}x${height} it was read as`)
  }
  const { ctx } = canvas2d(width, height)
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return pixels(ctx)
}

const ms = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : 'n/a')
const kb = (n: number): string => (Number.isFinite(n) ? `${(n / 1024).toFixed(1)} KB` : 'n/a')

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('graphic check: a canvas did not encode'))), 'image/png')
  )
}

/* ------------------------------------------------- the renderer's scheduling */

/** Gaps between animation frames: up to `count` of them, or as many as came in `limitMs`. */
function animationFrameGaps(count = 10, limitMs = 2000): Promise<number[]> {
  return new Promise((resolve) => {
    const times: number[] = []
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(times.slice(1).map((t, i) => t - times[i]))
    }
    const timer = setTimeout(finish, limitMs)
    const tick = (t: number): void => {
      if (done) return
      times.push(t)
      if (times.length > count) finish()
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

async function pageConditions(): Promise<PageConditions> {
  const visibility = document.visibilityState
  const focused = document.hasFocus()
  const gaps = await animationFrameGaps()
  return { visibility, focused, rafMs: gaps.length ? percentile(gaps, 50) : null }
}

/** A 2×2 canvas's `toBlob`, one after another: up to `count` of them, or as many as fit in `limitMs`. */
async function toBlobFloor(count = 8, limitMs = 3000): Promise<Spread> {
  const { canvas, ctx } = canvas2d(2, 2)
  ctx.fillStyle = BLUE
  ctx.fillRect(0, 0, 1, 1)
  const times: number[] = []
  const started = performance.now()
  while (times.length < count && performance.now() - started < limitMs) {
    const t0 = performance.now()
    await pngBlob(canvas)
    times.push(performance.now() - t0)
  }
  return spread(times)
}

const throttledPage = (c: PageConditions): boolean => c.visibility !== 'visible' || c.rafMs === null || c.rafMs > THROTTLE_FRAME_MS

const describePage = (c: PageConditions): string =>
  `${c.rafMs === null ? 'no animation frame in 2 s' : `animation frames ${ms(c.rafMs)} ms apart`}, ${c.visibility}, ${c.focused ? 'focused' : 'not focused'}`

/**
 * The timings' conditions as one summary line, and a note when they were
 * throttled: such a run's figures are the throttle's, not the encode's.
 */
function reportConditions(label: string, conditions: RunConditions, summary: string[], notes: string[]): string {
  const line =
    `${label} conditions: before ${describePage(conditions.before)}; after ${describePage(conditions.after)}; ` +
    `a 2x2 toBlob p50 ${ms(conditions.toBlob2x2.p50)}, p95 ${ms(conditions.toBlob2x2.p95)} ms`
  if (conditions.throttled) {
    notes.push(
      `${label} ran THROTTLED (${describePage(conditions.before)} before, ${describePage(conditions.after)} after): its timings are the throttle's, not the encode's. ` +
        'Run it again with the window visible, in front and untouched until it returns.'
    )
    return `${label} THROTTLED: ${line}`
  }
  return line
}

/**
 * The pool's canvases, each the document's own, with `toBlob` timed from its
 * call to its blob: `encodeFrames` itself runs unchanged around them, through
 * its canvas seam (`setPoolCanvases`), put back when the run ends.
 */
function timedPoolCanvases(encodes: number[]): (width: number, height: number) => PoolCanvas {
  return (width, height) => {
    const { canvas } = canvas2d(width, height)
    return {
      getContext: (contextId) => canvas.getContext(contextId),
      toBlob: (callback, type) => {
        const t0 = performance.now()
        canvas.toBlob((blob) => {
          encodes.push(performance.now() - t0)
          callback(blob)
        }, type)
      }
    }
  }
}

class Frames {
  readonly list: CheckFrame[] = []
  dropped = 0
  add(label: string, png: string): void {
    if (this.list.length < MAX_FRAMES) this.list.push({ label, png })
    else this.dropped++
  }
  canvas(label: string, canvas: HTMLCanvasElement): void {
    if (this.list.length < MAX_FRAMES) this.add(label, canvas.toDataURL('image/png'))
    else this.dropped++
  }
}

/* --------------------------------------------------- the synthetic graphic */

/** Two lines of type, centred on the panel at frame 0 (`layoutText`'s centre is the frame's, 960). */
const SYNTHETIC_TEXT = textSpec('Measured, not assumed\nevery frame through the pool', {
  size: 0.03,
  weight: 700,
  align: 'center',
  position: 'center',
  offsetY: (SYNTHETIC.panel.y + SYNTHETIC.panel.height / 2 - SYNTHETIC.height / 2) / SYNTHETIC.height
})

/** §6.15's synthetic graphic at a frame, in frame coordinates. */
function drawSynthetic(ctx: CanvasRenderingContext2D, frame: number, frames: number): void {
  const panel = syntheticPanelAt(frame)
  const lift = SYNTHETIC.panel.y - panel.y

  ctx.save()
  ctx.globalAlpha = SYNTHETIC.opacity
  ctx.fillStyle = NEAR_BLACK
  ctx.beginPath()
  ctx.roundRect(panel.x, panel.y, panel.width, panel.height, SYNTHETIC.panel.radius)
  ctx.fill()
  ctx.restore()

  ctx.save()
  ctx.translate(0, -lift)
  drawTextOnto(ctx, SYNTHETIC_TEXT, SYNTHETIC.width, SYNTHETIC.height)
  ctx.restore()

  // The stroke draws on along the panel's foot, left to right, over the run.
  const t = frames > 1 ? frame / (frames - 1) : 1
  const y = panel.y + panel.height - 56
  const from = panel.x + 60
  const to = panel.x + panel.width - 60
  ctx.save()
  ctx.lineWidth = SYNTHETIC.stroke
  ctx.lineCap = 'round'
  ctx.strokeStyle = BLUE
  ctx.beginPath()
  ctx.moveTo(from, y)
  ctx.lineTo(from + (to - from) * t, y)
  ctx.stroke()
  ctx.restore()
}

function regionRect(region: 'canvas' | 'box', frames: number): Rect {
  return region === 'box' ? syntheticBox(frames) : { x: 0, y: 0, width: SYNTHETIC.width, height: SYNTHETIC.height }
}

const sampleFrames = (frames: number): number[] => [...new Set([0, Math.floor((frames - 1) / 2), frames - 1])]

/* ----------------------------------------------------------------- M1: pool */

interface Timed {
  run: EncodeRun
  kept: Map<number, ArrayBuffer>
}

async function poolRun(region: 'canvas' | 'box', depth: number, frames: number): Promise<Timed> {
  const box = regionRect(region, frames)
  const keep = new Set(sampleFrames(frames))
  const kept = new Map<number, ArrayBuffer>()
  const draws: number[] = []
  const bytes: number[] = []
  const writtenAt: number[] = []
  const encodes: number[] = []
  setPoolCanvases(timedPoolCanvases(encodes))
  let path: string | null
  let wallMs: number
  try {
    const started = performance.now()
    path = await encodeFrames({
      count: frames,
      width: box.width,
      height: box.height,
      depth,
      // M1 is the pool's figure: with the workers taken (M2, 2026-10-27) `encodeFrames` would otherwise route through them.
      encoder: 'pool',
      draw: (ctx, index) => {
        const t0 = performance.now()
        // Frame coordinates into a box-sized canvas, as captionBake.ts paints its band.
        ctx.translate(-box.x, -box.y)
        drawSynthetic(ctx, index, frames)
        draws.push(performance.now() - t0)
      },
      // A recorder, not a file: M1 times the drawing and the encode, not the IPC and disk a bake adds.
      write: async (index, data) => {
        writtenAt.push(performance.now())
        bytes.push(data.byteLength)
        if (keep.has(index)) kept.set(index, data)
        return `graphic-check/${index}`
      },
      cancelled: () => false
    })
    wallMs = performance.now() - started
  } finally {
    setPoolCanvases(null)
  }
  if (path !== `graphic-check/${frames - 1}`) throw new Error(`graphic check: encodeFrames answered ${String(path)} for ${frames} frames`)
  return {
    run: {
      route: 'pool',
      region,
      depth,
      frames,
      width: box.width,
      height: box.height,
      // encodeFrames clamps its depth to the frames; the window is the depth it ran at.
      msPerFrame: spread(perFrameMs(writtenAt, Math.min(depth, frames))),
      wallMsPerFrame: wallMs / frames,
      wallMs,
      encodeMs: spread(encodes),
      gapMs: spread(writtenAt.slice(1).map((t, i) => t - writtenAt[i])),
      drawMs: spread(draws),
      bytes: spread(bytes)
    },
    kept
  }
}

/* -------------------------------------------------------------- M2: workers */

interface Reply {
  id: number
  ready?: boolean
  bytes?: ArrayBuffer
  /** The worker's own time for convertToBlob and the bytes. */
  ms?: number
  error?: string
}

interface Encoded {
  bytes: ArrayBuffer
  /** postMessage to the reply, on the main thread's clock. */
  ms: number
  /** The worker's own time. */
  workerMs: number
}

/** One module worker, started and answering, or the reason it is not. */
async function startWorker(): Promise<Worker | string> {
  let violation = ''
  const onViolation = (event: SecurityPolicyViolationEvent): void => {
    violation = `the page's CSP refused it (${event.effectiveDirective || event.violatedDirective}: ${event.blockedURI})`
  }
  document.addEventListener('securitypolicyviolation', onViolation)
  try {
    let worker: Worker
    try {
      // The bake's own worker file (encodePool.ts's back-end since lane C, 2026-11-01), so M2 times the one that ships.
      worker = new Worker(new URL('../graphicEncodeWorker.ts', import.meta.url), { type: 'module' })
    } catch (error) {
      return `the worker could not be made: ${error instanceof Error ? error.message : String(error)}`
    }
    return await new Promise<Worker | string>((resolve) => {
      // Generous: the development server transforms the worker's file on its first request.
      const timer = setTimeout(() => {
        worker.terminate()
        resolve(violation || 'the worker did not answer within 15 s')
      }, 15_000)
      worker.onerror = (event) => {
        clearTimeout(timer)
        worker.terminate()
        // A CSP refusal or a failed load arrives as an error event with no message.
        resolve(violation || `the worker failed to start: ${event.message || 'an error event with no message'}`)
      }
      worker.onmessage = (event: MessageEvent<Reply>) => {
        if (!event.data.ready) return
        clearTimeout(timer)
        worker.onerror = null
        worker.onmessage = null
        resolve(worker)
      }
      worker.postMessage('ping')
    })
  } finally {
    document.removeEventListener('securitypolicyviolation', onViolation)
  }
}

/** Jobs to one worker, one reply each, matched by id. */
function encoderOn(worker: Worker): (id: number, bitmap: ImageBitmap, width: number, height: number) => Promise<Encoded> {
  const waiting = new Map<number, { posted: number; resolve: (encoded: Encoded) => void; reject: (error: Error) => void }>()
  worker.onmessage = (event: MessageEvent<Reply>) => {
    const reply = event.data
    const job = waiting.get(reply.id)
    if (!job) return
    waiting.delete(reply.id)
    if (reply.bytes) job.resolve({ bytes: reply.bytes, ms: performance.now() - job.posted, workerMs: reply.ms ?? NaN })
    else job.reject(new Error(`graphic check: a worker could not encode frame ${reply.id}: ${reply.error ?? 'no bytes'}`))
  }
  worker.onerror = (event) => {
    for (const job of waiting.values()) job.reject(new Error(`graphic check: a worker failed: ${event.message}`))
    waiting.clear()
  }
  return (id, bitmap, width, height) =>
    new Promise<Encoded>((resolve, reject) => {
      waiting.set(id, { posted: performance.now(), resolve, reject })
      worker.postMessage({ id, bitmap, width, height }, [bitmap])
    })
}

/**
 * The same frames, drawn on the main thread (where `drawTextOnto` sees the
 * document's fonts), handed to `count` workers as `ImageBitmap`s and encoded
 * there with `convertToBlob`: §6.3's worker back-end as it would be built.
 * One frame in flight per worker; writes in frame order, as `encodeFrames`'s.
 */
async function workerRun(region: 'canvas' | 'box', count: number, frames: number): Promise<{ run: EncodeRun | WorkerRun; kept: Map<number, ArrayBuffer> }> {
  const kept = new Map<number, ArrayBuffer>()
  const workers: Worker[] = []
  try {
    for (let i = 0; i < count; i++) {
      const started = await startWorker()
      if (typeof started === 'string') return { run: { route: 'workers', region, workers: count, refused: started }, kept }
      workers.push(started)
    }
    const encoders = workers.map(encoderOn)
    const box = regionRect(region, frames)
    const { canvas, ctx } = canvas2d(box.width, box.height)
    const draw = (index: number): void => {
      ctx.save()
      ctx.clearRect(0, 0, box.width, box.height)
      ctx.translate(-box.x, -box.y)
      drawSynthetic(ctx, index, frames)
      ctx.restore()
    }

    // Each worker's first encode is not timed: it starts the worker's encoder.
    for (const [i, encode] of encoders.entries()) {
      draw(0)
      await encode(-2 - i, await createImageBitmap(canvas), box.width, box.height)
    }

    const keep = new Set(sampleFrames(frames))
    const draws: number[] = []
    const bytes: number[] = []
    const writtenAt: number[] = []
    const encodes: number[] = []
    const workerEncodes: number[] = []
    const busy: (Promise<void> | undefined)[] = new Array(count).fill(undefined)
    let previous: Promise<void> = Promise.resolve()
    const started = performance.now()
    for (let index = 0; index < frames; index++) {
      const slot = index % count
      const held = busy[slot]
      if (held) await held
      const t0 = performance.now()
      draw(index)
      draws.push(performance.now() - t0)
      const encoded = encoders[slot](index, await createImageBitmap(canvas), box.width, box.height)
      const before = previous
      const job = (async () => {
        const { bytes: data, ms: roundTrip, workerMs } = await encoded
        encodes.push(roundTrip)
        workerEncodes.push(workerMs)
        await before
        writtenAt.push(performance.now())
        bytes.push(data.byteLength)
        if (keep.has(index)) kept.set(index, data)
      })()
      job.catch(() => undefined)
      busy[slot] = job
      previous = job
    }
    await previous
    const wallMs = performance.now() - started
    return {
      run: {
        route: 'workers',
        region,
        depth: count,
        frames,
        width: box.width,
        height: box.height,
        // One frame in flight per worker: the pipeline is as deep as the workers.
        msPerFrame: spread(perFrameMs(writtenAt, Math.min(count, frames))),
        wallMsPerFrame: wallMs / frames,
        wallMs,
        encodeMs: spread(encodes),
        workerEncodeMs: spread(workerEncodes),
        gapMs: spread(writtenAt.slice(1).map((t, i) => t - writtenAt[i])),
        drawMs: spread(draws),
        bytes: spread(bytes)
      },
      kept
    }
  } finally {
    for (const worker of workers) worker.terminate()
  }
}

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

/** One line for a run: §6.15's ms per frame at p50 and p95 first, then each frame's own encode, then the rest. */
function describeRun(run: EncodeRun): string {
  return (
    `${ms(run.msPerFrame.p50)} ms/frame p50, ${ms(run.msPerFrame.p95)} p95 (wall ${ms(run.wallMsPerFrame)} over ${run.frames}); ` +
    `each frame's encode p50 ${ms(run.encodeMs.p50)}, p95 ${ms(run.encodeMs.p95)}` +
    (run.workerEncodeMs ? ` (in the worker p50 ${ms(run.workerEncodeMs.p50)}, p95 ${ms(run.workerEncodeMs.p95)})` : '') +
    `; ${kb(run.bytes.mean)}/frame at ${run.width}x${run.height}`
  )
}

function pageCsp(): string | null {
  return document.querySelector('meta[http-equiv="Content-Security-Policy" i]')?.getAttribute('content') ?? null
}

async function checkEncode(options: NonNullable<GraphicCheckOptions['encode']>, frames: Frames, summary: string[], notes: string[]): Promise<EncodeResult> {
  const count = Math.max(2, Math.floor(options.frames ?? 120))
  const poolAsked = options.pool !== undefined || options.region !== undefined || options.workers === undefined
  const depths = poolAsked ? (options.pool ?? [1, 2, 4]) : []
  const regions: ('canvas' | 'box')[] = options.region ?? (poolAsked ? ['canvas', 'box'] : ['canvas'])
  const box = syntheticBox(count)
  const csp = pageCsp()
  // The conditions' line goes first, filled in once the runs are done and the cadence after them is known.
  const conditionsAt = summary.length
  summary.push('')
  const before = await pageConditions()
  const toBlob2x2 = await toBlobFloor()

  // Warm: the first encode of a page pays for starting its encoder, and the first draw for the face.
  await poolRun('canvas', 4, 8)

  const runs: EncodeRun[] = []
  // The sampled frames per region, with the label of the run they came from.
  const kept = new Map<string, { label: string; frames: Map<number, ArrayBuffer> }>()
  for (const region of regions) {
    for (const depth of depths) {
      const timed = await poolRun(region, depth, count)
      runs.push(timed.run)
      if (!kept.has(region)) kept.set(region, { label: `M1 ${region} pool ${depth}`, frames: timed.kept })
      summary.push(`M1 ${region} pool ${depth}: ${describeRun(timed.run)}`)
    }
  }

  const workerRuns: (EncodeRun | WorkerRun)[] = []
  let workersAgainstPool: EncodeResult['workersAgainstPool']
  if (options.workers?.length) {
    for (const region of regions) {
      // M2's baseline: the four-deep pool, on the same frames, in the same call.
      const baseline = await poolRun(region, 4, count)
      workerRuns.push(baseline.run)
      if (!kept.has(region)) kept.set(region, { label: `M2 ${region} baseline pool 4`, frames: baseline.kept })
      summary.push(`M2 ${region} baseline pool 4: ${describeRun(baseline.run)}`)
      for (const n of options.workers) {
        const { run, kept: theirs } = await workerRun(region, Math.max(1, Math.floor(n)), count)
        workerRuns.push(run)
        if ('refused' in run) {
          summary.push(`M2 ${region} workers ${n}: not run, ${run.refused}`)
          continue
        }
        summary.push(`M2 ${region} workers ${n}: ${describeRun(run)}`)
        if (!workersAgainstPool) {
          workersAgainstPool = []
          const ours = kept.get(region)!.frames
          for (const frame of [0, count - 1]) {
            const a = ours.get(frame)
            const b = theirs.get(frame)
            if (!a || !b) continue
            const same = sameBytes(a, b)
            const diff = same ? null : diffRgba(await decodePng(a, run.width, run.height), await decodePng(b, run.width, run.height), run.width)
            workersAgainstPool.push({ frame, sameBytes: same, diff })
            // The workers' own frame beside the pool's: the last always, and any that differs.
            if (!same || frame === count - 1) {
              frames.add(`M2 ${region} workers ${run.depth} frame ${frame}${same ? ' (byte-equal to the pool\'s)' : ''}`, await blobToDataUrl(new Blob([b], { type: 'image/png' })))
            }
          }
        }
      }
    }
  }

  const after = await pageConditions()
  const conditions: RunConditions = { before, after, toBlob2x2, throttled: throttledPage(before) || throttledPage(after) }
  summary[conditionsAt] = reportConditions(options.workers?.length ? (depths.length ? 'M1/M2' : 'M2') : 'M1', conditions, summary, notes) + `; CSP ${csp === null ? 'none on this page' : `"${csp}"`}`

  // The frames themselves: a sample from each region, decoded, so the check can see what it timed.
  let boxAgainstCanvas: PixelDiff | undefined
  const canvasKept = kept.get('canvas')
  const boxKept = kept.get('box')
  if (canvasKept) {
    for (const [frame, bytes] of canvasKept.frames) {
      const data = await decodePng(bytes, SYNTHETIC.width, SYNTHETIC.height)
      const ink = inkBox(data, SYNTHETIC.width, SYNTHETIC.height)
      if (!ink) throw new Error(`graphic check: canvas frame ${frame} encoded blank`)
      if (!contains(box, ink)) throw new Error(`graphic check: frame ${frame}'s ink ${JSON.stringify(ink)} is outside the box ${JSON.stringify(box)}`)
      frames.add(`${canvasKept.label} frame ${frame}`, await blobToDataUrl(new Blob([bytes], { type: 'image/png' })))
    }
  }
  if (boxKept) {
    for (const [frame, bytes] of boxKept.frames) frames.add(`${boxKept.label} frame ${frame}`, await blobToDataUrl(new Blob([bytes], { type: 'image/png' })))
  }
  if (canvasKept && boxKept) {
    const frame = 0
    const whole = await decodePng(canvasKept.frames.get(frame)!, SYNTHETIC.width, SYNTHETIC.height)
    const part = await decodePng(boxKept.frames.get(frame)!, box.width, box.height)
    const cropped = new Uint8ClampedArray(box.width * box.height * 4)
    for (let y = 0; y < box.height; y++) {
      const from = ((box.y + y) * SYNTHETIC.width + box.x) * 4
      cropped.set(whole.subarray(from, from + box.width * 4), y * box.width * 4)
    }
    boxAgainstCanvas = diffRgba(cropped, part, box.width)
    // Not always bit-equal: the live run found one pixel on the stroke's moving tip 17 levels apart (GPU rasterisation).
    summary.push(
      `M1 box against canvas, frame 0: mean ${boxAgainstCanvas.mean.toFixed(6)}, max ${boxAgainstCanvas.max}, ${boxAgainstCanvas.differing} of ${boxAgainstCanvas.pixels} pixels differ`
    )
  }

  return {
    synthetic: { width: SYNTHETIC.width, height: SYNTHETIC.height, panel: syntheticPanelAt(0), box, frames: count },
    conditions,
    csp,
    runs,
    workers: workerRuns,
    boxAgainstCanvas,
    workersAgainstPool,
    note:
      'write is a recorder (bytes and time), not writeTitleFrame: these are the drawing and the encode, not the IPC and disk a bake adds. ' +
      'msPerFrame is §6.15\'s ms per frame at p50 and p95: at every frame, the span of depth consecutive writes over depth, since a pool deeper than 1 writes ' +
      'the frames whose encodes finished together back to back; gapMs, the raw gap between writes, is bursty there and is kept only beside it. ' +
      'encodeMs is each frame\'s own encode (toBlob\'s call to its blob; for workers, postMessage to the reply, with workerEncodeMs the worker\'s own convertToBlob). ' +
      'A main-thread toBlob encodes in the renderer\'s idle time, so its figures have the frame cadence as a floor: when encodeMs is close to conditions.toBlob2x2, ' +
      'a 2x2 canvas\'s, the figure is the scheduling and not the encode, and a region or depth that seems to cost nothing may be hidden under it. ' +
      'Run with the window visible, in front and untouched; a THROTTLED run is the throttle\'s. ' +
      'The workers\' times include createImageBitmap on the main thread. csp is this page\'s policy: the harness page has none, so only npm run dev\'s renderer ' +
      '(src/renderer/index.html\'s policy) answers whether the app admits the worker.'
  }
}

/* -------------------------------------------------------------- M3: segments */

function checkSegments(frames: Frames, summary: string[]): SegmentsResult {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const words = [...new Set([...M3_WORDS, ...INDIC_CLUSTERS])]
  // 120 px, in the painter's own font string (its family chain), as a keyword card would draw.
  const font = painterFont(textSpec(M3_WORDS[0], { size: 120 / 1920 }), 1080, 1920)
  const width = 1080
  const height = 260
  const x = 60
  const baseline = 180
  const rows: SegmentRow[] = []
  const pictures: HTMLCanvasElement[][] = []

  for (const word of words) {
    const clusters = [...segmenter.segment(word)].map((s) => s.segment)
    const whole = canvas2d(width, height)
    const parts = canvas2d(width, height)
    for (const { ctx } of [whole, parts]) {
      ctx.font = font
      ctx.letterSpacing = '0px'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = CREAM
    }
    whole.ctx.fillText(word, x, baseline)
    // The cumulative paint's last frame: every cluster drawn on its own, each
    // where the word's own layout puts it (the advance of the clusters before it).
    for (let k = 0; k < clusters.length; k++) {
      const before = parts.ctx.measureText(clusters.slice(0, k).join('')).width
      parts.ctx.fillText(clusters[k], x + before, baseline)
    }
    const a = pixels(whole.ctx)
    const b = pixels(parts.ctx)
    const ink = unionRect(inkBox(a, width, height), inkBox(b, width, height))
    if (!ink) throw new Error(`graphic check: ${word} drew nothing`)
    const area = padRect(ink, 2, width, height)
    const diff = diffRgba(a, b, width, area)
    rows.push({ word, clusters, count: clusters.length, diff, equal: diff.mean === 0 })
    pictures.push([crop(whole.canvas, area), crop(parts.canvas, area)])
    summary.push(`M3 ${word}: ${clusters.length} cluster${clusters.length === 1 ? '' : 's'} [${clusters.join(' | ')}], per-cluster paint against whole: mean ${diff.mean.toFixed(3)}, max ${diff.max}`)
  }
  frames.canvas('M3: each word whole (left) and painted cluster by cluster (right)', sheet(pictures, { width: 360, height: 150 }))
  return { font, locale: segmenter.resolvedOptions().locale, rows }
}

/* ----------------------------------------------------------------- M5: blur */

const BLUR_WORDS = ['every', 'word', 'lands', 'on', 'the', 'beat', 'it', 'was', 'said', 'at']

async function checkBlur(options: NonNullable<GraphicCheckOptions['blur']>, frames: Frames, summary: string[], notes: string[]): Promise<BlurResult> {
  const count = Math.max(1, Math.floor(options.words ?? 10))
  const px = Math.max(0, options.px ?? 8)
  const runFrames = Math.max(2, Math.floor(options.frames ?? 60))
  const width = SYNTHETIC.width
  const height = SYNTHETIC.height
  const words = Array.from({ length: count }, (_, i) => BLUR_WORDS[i % BLUR_WORDS.length])
  const base = textSpec('', { size: 0.035, weight: 700, align: 'left', position: 'lower' })
  const layout = layoutText({ ...base, content: 'x' }, width, height)

  // Where each word goes: one line, wrapped at the title-safe width, the last row where a one-line block sits.
  const { ctx: measure } = canvas2d(8, 8)
  measure.font = painterFont({ ...base, content: words[0] }, width, height)
  const space = measure.measureText(' ').width
  const safe = width - layout.marginX * 2
  const placed: { word: string; x: number; row: number }[] = []
  let pen = 0
  let row = 0
  for (const word of words) {
    const w = measure.measureText(word).width
    if (pen > 0 && pen + w > safe) {
      pen = 0
      row++
    }
    placed.push({ word, x: pen, row })
    pen += w + space
  }
  const rows = row + 1

  /*
   * The canvas a bake draws on, read only as a bake reads it: by toBlob. Never
   * by getImageData, which the first version did once a frame to make it
   * rasterise: after two readbacks Chrome moves a canvas to the CPU, where
   * blur(8px) cost the live run 120-140 ms a frame against about 8 ms added on
   * a canvas read only by toBlob. The encode makes it rasterise, and its time
   * is in both figures, so the difference is the filter's.
   */
  const { canvas, ctx } = canvas2d(width, height)
  const drawFrame = (frame: number, filter: string): void => {
    ctx.clearRect(0, 0, width, height)
    for (const p of placed) {
      ctx.save()
      ctx.filter = filter
      // Rising 2 px a frame, as the synthetic graphic does, so every frame differs.
      ctx.translate(p.x, (p.row - (rows - 1)) * layout.lineHeight - 2 * frame)
      drawTextOnto(ctx, { ...base, content: p.word }, width, height)
      ctx.restore()
    }
  }
  const bake = async (frame: number, filter: string): Promise<{ draw: number; total: number; blob: Blob }> => {
    const t0 = performance.now()
    drawFrame(frame, filter)
    const t1 = performance.now()
    const blob = await pngBlob(canvas)
    return { draw: t1 - t0, total: performance.now() - t0, blob }
  }

  const blurFilter = `blur(${px}px)`
  const conditionsBefore = await pageConditions()
  const toBlob2x2 = await toBlobFloor()
  // Warm both, then each frame plain and blurred in turn, so a drift in the machine's pace falls on both alike.
  for (let f = 0; f < 3; f++) {
    await bake(f, 'none')
    await bake(f, blurFilter)
  }
  const plain: { draw: number; total: number }[] = []
  const blurred: { draw: number; total: number }[] = []
  let last: Blob | null = null
  for (let f = 0; f < runFrames; f++) {
    const p = await bake(f, 'none')
    plain.push({ draw: p.draw, total: p.total })
    const b = await bake(f, blurFilter)
    blurred.push({ draw: b.draw, total: b.total })
    last = b.blob
  }
  const conditions: RunConditions = {
    before: conditionsBefore,
    after: await pageConditions(),
    toBlob2x2,
    throttled: false
  }
  conditions.throttled = throttledPage(conditions.before) || throttledPage(conditions.after)

  const blurMs = spread(blurred.map((t) => t.total))
  const plainMs = spread(plain.map((t) => t.total))
  const addedMs = spread(blurred.map((t, f) => t.total - plain[f].total))

  // The last blurred frame, decoded from its PNG on a canvas of its own: the timed one is never read back.
  const shown = canvas2d(width, height)
  const bitmap = await createImageBitmap(last!)
  shown.ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const ink = inkBox(pixels(shown.ctx), width, height)
  if (!ink) throw new Error('graphic check: the blur line drew nothing')
  frames.canvas(`M5 blur(${px}px), last frame`, crop(shown.canvas, padRect(ink, 8, width, height)))
  summary.push(reportConditions('M5', conditions, summary, notes))
  summary.push(
    `M5 ${count} words, blur(${px}px) at ${width}x${height}, drawn and encoded by toBlob: the filter adds p50 ${ms(addedMs.p50)}, p95 ${ms(addedMs.p95)} ms/frame ` +
      `(blurred p50 ${ms(blurMs.p50)}, p95 ${ms(blurMs.p95)}; plain p50 ${ms(plainMs.p50)}, p95 ${ms(plainMs.p95)})`
  )
  return {
    words: count,
    px,
    frames: runFrames,
    width,
    height,
    blurMs,
    plainMs,
    addedMs,
    blurDrawMs: spread(blurred.map((t) => t.draw)),
    plainDrawMs: spread(plain.map((t) => t.draw)),
    conditions,
    note:
      'Every word under the filter every frame, the worst case the row names, not a staggered entrance. Each frame is drawn and encoded by toBlob, as a bake pays for it, ' +
      'on a canvas never read back by getImageData (which would move it to the CPU, a canvas no bake uses); its plain twin is timed just before it. ' +
      'addedMs is what the filter adds to a frame, the figure M5\'s bar sets against M1\'s p50 encode. Both totals sit on toBlob\'s scheduling ' +
      '(conditions.toBlob2x2), so a filter cheaper than the slack under the frame cadence can read as nothing added. A THROTTLED run is the throttle\'s.'
  }
}

/* -------------------------------------------------------------- M6: parity */

/* The moments' identity quad (momentCanvas.ts:189-194) and the depth push's straight-in, premultiplied-out sampling (:309-317). */
const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const STRAIGHT_IN_PREMULTIPLIED_OUT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
void main() {
  vec4 c = texture2D(uTex, vec2(vUv.x, 1.0 - vUv.y));
  gl_FragColor = vec4(c.rgb * c.a, c.a);
}`

const SQUARE = 160
const SQUARES: { name: string; hex: string }[] = [
  { name: 'accent #2563eb', hex: BLUE },
  { name: 'page #f6f2ea', hex: CREAM },
  { name: 'ink #100e0b', hex: NEAR_BLACK },
  { name: 'mid grey #808080', hex: '#808080' }
]
const squareAt = (i: number, row: number): Rect => ({ x: 80 + i * 240, y: 200 + row * 300, width: SQUARE, height: SQUARE })
const inside = (r: Rect): Rect => ({ x: r.x + 8, y: r.y + 8, width: r.width - 16, height: r.height - 16 })

async function checkParity(frames: Frames, summary: string[]): Promise<ParityResult> {
  const width = SYNTHETIC.width
  const height = SYNTHETIC.height

  // The clusters, painted by drawTextOnto on a transparent frame.
  const flat = canvas2d(width, height)
  drawTextOnto(flat.ctx, textSpec(`${INDIC_CLUSTERS.slice(0, 5).join(' ')}\n${INDIC_CLUSTERS.slice(5).join(' ')}`, { size: 0.05, weight: 700, align: 'center', position: 'center' }), width, height)
  const flatPixels = pixels(flat.ctx)
  const textInk = inkBox(flatPixels, width, height)
  if (!textInk) throw new Error('graphic check: the clusters drew nothing')
  const textArea = padRect(textInk, 2, width, height)

  // The colours, by canvas 2D: four squares, then the accent at 50 % over the page, and over nothing.
  const swatch = canvas2d(width, height)
  SQUARES.forEach((s, i) => {
    const r = squareAt(i, 0)
    swatch.ctx.fillStyle = s.hex
    swatch.ctx.fillRect(r.x, r.y, r.width, r.height)
  })
  {
    const over = squareAt(0, 1)
    swatch.ctx.fillStyle = CREAM
    swatch.ctx.fillRect(over.x, over.y, over.width, over.height)
    swatch.ctx.globalAlpha = 0.5
    swatch.ctx.fillStyle = BLUE
    swatch.ctx.fillRect(over.x, over.y, over.width, over.height)
    const alone = squareAt(1, 1)
    swatch.ctx.fillRect(alone.x, alone.y, alone.width, alone.height)
    swatch.ctx.globalAlpha = 1
  }
  const swatchPixels = pixels(swatch.ctx)
  const regions: { name: string; rect: Rect }[] = [
    ...SQUARES.map((s, i) => ({ name: s.name, rect: squareAt(i, 0) })),
    { name: 'accent at 50 % over the page', rect: squareAt(0, 1) },
    { name: 'accent at 50 % over nothing', rect: squareAt(1, 1) }
  ]

  const { three, renderer, canvas: gl } = await sharedRenderer(width, height)
  const was = { enabled: three.ColorManagement.enabled, output: renderer.outputColorSpace }
  const disposables: { dispose: () => void }[] = []
  const readback = canvas2d(width, height)
  const render = (scene: import('three').Scene, camera: import('three').Camera): Uint8ClampedArray => {
    // The renderer is shared; another drawer may have resized it since.
    if (gl.width !== width || gl.height !== height) renderer.setSize(width, height, false)
    renderer.render(scene, camera)
    readback.ctx.clearRect(0, 0, width, height)
    readback.ctx.drawImage(gl, 0, 0)
    return pixels(readback.ctx)
  }

  const settings: ParitySetting[] = []
  try {
    for (const setting of ['on', 'off'] as const) {
      three.ColorManagement.enabled = setting === 'on'
      renderer.outputColorSpace = setting === 'on' ? three.SRGBColorSpace : three.LinearSRGBColorSpace

      // Indic: the frame as a CanvasTexture, uploaded as the moments upload theirs (momentCanvas.ts:321-335).
      const texture = new three.CanvasTexture(flat.canvas)
      texture.colorSpace = three.NoColorSpace
      texture.flipY = false
      texture.premultiplyAlpha = false
      texture.generateMipmaps = false
      texture.minFilter = three.LinearFilter
      texture.magFilter = three.LinearFilter
      texture.wrapS = three.ClampToEdgeWrapping
      texture.wrapT = three.ClampToEdgeWrapping
      texture.needsUpdate = true
      const quad = new three.PlaneGeometry(2, 2)
      const material = new three.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: STRAIGHT_IN_PREMULTIPLIED_OUT,
        uniforms: { uTex: { value: texture } },
        depthTest: false,
        depthWrite: false,
        blending: three.NoBlending
      })
      disposables.push(texture, quad, material)
      const textScene = new three.Scene()
      textScene.add(new three.Mesh(quad, material))
      const throughTexture = render(textScene, new three.OrthographicCamera(-1, 1, 1, -1, 0, 1))
      if (!inkBox(throughTexture, width, height)) throw new Error('graphic check: the texture read back blank (no WebGL?)')
      const indic = { frame: diffRgba(flatPixels, throughTexture, width), ink: diffRgba(flatPixels, throughTexture, width, textArea) }

      // Colour: the same squares as three meshes under an orthographic camera at 1:1, y down.
      const colourScene = new three.Scene()
      const camera = new three.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, -10, 10)
      const square = new three.PlaneGeometry(SQUARE, SQUARE)
      disposables.push(square)
      const mesh = (rect: Rect, hex: string, opacity: number, order: number): void => {
        const m = new three.MeshBasicMaterial({ color: hex, transparent: opacity < 1, opacity, depthTest: false, depthWrite: false })
        disposables.push(m)
        const object = new three.Mesh(square, m)
        object.position.set(rect.x + rect.width / 2 - width / 2, height / 2 - rect.y - rect.height / 2, order * 0.01)
        object.renderOrder = order
        colourScene.add(object)
      }
      SQUARES.forEach((s, i) => mesh(squareAt(i, 0), s.hex, 1, 0))
      mesh(squareAt(0, 1), CREAM, 1, 0)
      mesh(squareAt(0, 1), BLUE, 0.5, 1)
      mesh(squareAt(1, 1), BLUE, 0.5, 1)
      const throughThree = render(colourScene, camera)

      const colour: ColourSquare[] = regions.map(({ name, rect }) => {
        const mid = ((rect.y + rect.height / 2) * width + rect.x + rect.width / 2) * 4
        return {
          name,
          canvas: Array.from(swatchPixels.subarray(mid, mid + 4)),
          three: Array.from(throughThree.subarray(mid, mid + 4)),
          diff: diffRgba(swatchPixels, throughThree, width, inside(rect))
        }
      })
      const colourMax = Math.max(...colour.map((c) => c.diff.max))
      settings.push({
        setting,
        means:
          setting === 'on'
            ? 'ColorManagement.enabled = true, outputColorSpace = SRGBColorSpace (three\'s defaults)'
            : 'ColorManagement.enabled = false, outputColorSpace = LinearSRGBColorSpace (bytes through untouched)',
        indic,
        colour,
        colourMax
      })
      summary.push(
        `M6 colour management ${setting}: Indic through the texture, frame mean ${indic.frame.mean.toFixed(3)} max ${indic.frame.max}, ink mean ${indic.ink.mean.toFixed(3)}; colour max ${colourMax} levels (${colour.map((c) => `${c.name} ${c.diff.max}`).join(', ')})`
      )

      if (setting === 'on') {
        const readCanvas = (data: Uint8ClampedArray): HTMLCanvasElement => {
          const c = canvas2d(width, height)
          c.ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
          return c.canvas
        }
        frames.canvas('M6 clusters: the canvas (top), through the texture (bottom)', sheet([[crop(flat.canvas, textArea)], [crop(readCanvas(throughTexture), textArea)]], { width: textArea.width + 8, height: textArea.height + 8 }))
        const colourArea = { x: 72, y: 192, width: 4 * 240, height: 2 * 300 }
        frames.canvas('M6 colour: canvas 2D (top), three with colour management on (bottom)', sheet([[crop(swatch.canvas, colourArea)], [crop(readCanvas(throughThree), colourArea)]], { width: colourArea.width, height: colourArea.height }))
      }
    }
  } finally {
    three.ColorManagement.enabled = was.enabled
    renderer.outputColorSpace = was.output
    for (const d of disposables) d.dispose()
  }

  return {
    rig:
      'a CanvasTexture (NoColorSpace, flipY false, premultiplyAlpha false, no mipmaps, linear filters) on the shared renderer under the identity quad, ' +
      'sampled straight and written premultiplied with no blending, read back by drawImage into a 2D canvas; colour as MeshBasicMaterial squares under an orthographic camera at 1:1. ' +
      'The 1 px line is phase 3\'s.',
    settings
  }
}

/* --------------------------------------------------------------- M22: indic */

function scriptOf(text: string): Script {
  return /[ఀ-౿]/.test(text) ? 'telu' : 'deva'
}

/** Two drawings of a probe, in a face and in a family that does not exist: do they differ? */
function differsFromFallback(font: string, weight: number, probe: string): boolean {
  const width = 640
  const height = 120
  const draw = (family: string): { data: Uint8ClampedArray; advance: number } => {
    const { ctx } = canvas2d(width, height)
    ctx.font = `${weight} 64px "${family}"`
    ctx.fillStyle = '#ffffff'
    ctx.fillText(probe, 8, 88)
    return { data: pixels(ctx), advance: ctx.measureText(probe).width }
  }
  const a = draw(font)
  const b = draw(NO_SUCH_FAMILY)
  return a.advance !== b.advance || diffRgba(a.data, b.data, width).differing > 0
}

function checkIndic(frames: Frames, summary: string[]): IndicResult {
  // 120 px at 1080 wide (a keyword card's size: no graphic style exists in phase 0), drawTextOnto's own layout.
  const width = 1080
  const height = 480
  const base = textSpec('', { size: 0.25, weight: 700, align: 'left', position: 'center' })
  const font = painterFont({ ...base, content: INDIC_CLUSTERS[0] }, width, height)
  const px = layoutText({ ...base, content: 'x' }, width, height).fontPx
  const { ctx: measure } = canvas2d(8, 8)
  measure.font = font
  measure.letterSpacing = '0px'
  const advance = (text: string): number => measure.measureText(text).width
  const missingGlyphWidth = advance('\u{10FFFD}')
  const dottedCircleWidth = advance(DOTTED_CIRCLE)

  const candidates: FontCandidate[] = FONT_CANDIDATES.map(({ font: face, scripts }) => {
    const latinDiffers = differsFromFallback(face, base.weight, LATIN_PROBE)
    const scriptDiffers: Partial<Record<Script, boolean>> = {}
    for (const s of scripts) scriptDiffers[s] = differsFromFallback(face, base.weight, SCRIPT_PROBE[s])
    return { font: face, scripts, installed: latinDiffers, latinDiffers, scriptDiffers }
  })

  const draw = (spec: TextSpec): { canvas: HTMLCanvasElement; data: Uint8ClampedArray } => {
    const c = canvas2d(width, height)
    drawTextOnto(c.ctx, spec, width, height)
    return { canvas: c.canvas, data: pixels(c.ctx) }
  }

  const rows: IndicRow[] = []
  const pictures: HTMLCanvasElement[][] = [[], []]
  for (const cluster of INDIC_CLUSTERS) {
    const codePoints = Array.from(cluster)
    const script = scriptOf(cluster)
    const whole = draw({ ...base, content: cluster })

    // One code point at a time, each where the last one's advance left the pen
    // (Array.from, standing in for libass's shaping=simple), through the same painter.
    const split = canvas2d(width, height)
    let pen = 0
    for (const cp of codePoints) {
      split.ctx.save()
      split.ctx.translate(pen, 0)
      drawTextOnto(split.ctx, { ...base, content: cp }, width, height)
      split.ctx.restore()
      pen += advance(cp)
    }
    const splitData = pixels(split.ctx)

    const wholeInk = inkBox(whole.data, width, height)
    if (!wholeInk) throw new Error(`graphic check: ${cluster} drew nothing`)
    const area = padRect(unionRect(wholeInk, inkBox(splitData, width, height))!, 2, width, height)
    const diff = diffRgba(whole.data, splitData, width, area)

    // The consonant drawn alone from the same pen, found inside the whole drawing (preBaseLead says why not by edges).
    let matraFirst: boolean | null = null
    let consonantShift: number | null = null
    if (codePoints.includes(PRE_BASE_I)) {
      const consonant = draw({ ...base, content: codePoints.filter((cp) => cp !== PRE_BASE_I).join('') })
      const lead = preBaseLead(whole.data, consonant.data, width, height)
      matraFirst = lead ? lead.first : null
      consonantShift = lead ? lead.shift : null
    }

    const wholeWidth = advance(cluster)
    const codePointWidths = codePoints.map(advance)
    const sumWidth = codePointWidths.reduce((a, b) => a + b, 0)
    const marks = codePoints.filter((cp) => MARK.test(cp)).length
    // The letters alone, no mark, so no dotted circle: an unshaped conjunct is at least this wide, a shaped one narrower.
    const baseWidth = codePoints.filter((cp) => !MARK.test(cp)).reduce((sum, cp) => sum + advance(cp), 0)
    const conjunct = VIRAMA.test(cluster)

    const theirs = candidates
      .filter((c) => c.installed && c.scripts.includes(script))
      .map((c) => {
        const drawn = draw({ ...base, content: cluster, font: c.font })
        const { ctx } = canvas2d(8, 8)
        ctx.font = `${base.weight} ${px}px "${c.font}"`
        return { font: c.font, width: ctx.measureText(cluster).width, mean: diffRgba(whole.data, drawn.data, width, area).mean }
      })

    rows.push({
      cluster,
      codePoints,
      script,
      conjunct,
      wholeWidth,
      codePointWidths,
      sumWidth,
      marks,
      baseWidth,
      narrower: conjunct ? wholeWidth < baseWidth : null,
      diff,
      differs: diff.mean > 1,
      matraFirst,
      consonantShift,
      likeMissingGlyph: missingGlyphWidth > 0 && Math.abs(wholeWidth - codePoints.length * missingGlyphWidth) < 0.5,
      resolvedBy: theirs.filter((c) => c.mean === 0).map((c) => c.font),
      candidates: theirs
    })
    pictures[0].push(crop(whole.canvas, padRect(area, 6, width, height)))
    pictures[1].push(crop(split.canvas, padRect(area, 6, width, height)))
    const r = rows[rows.length - 1]
    summary.push(
      `M22 ${cluster}: whole ${wholeWidth.toFixed(1)} px` +
        (conjunct ? ` against its letters' ${baseWidth.toFixed(1)}${r.narrower ? ' (narrower)' : ' (NOT narrower)'}` : '') +
        ` (code points alone ${sumWidth.toFixed(1)}, ${marks} mark${marks === 1 ? '' : 's'} on a dotted circle); ` +
        `frames ${r.differs ? 'differ' : 'DO NOT differ'} from the per-code-point frame (mean ${diff.mean.toFixed(3)} over the ink)` +
        `${matraFirst === null ? '' : `; i-matra ${matraFirst ? 'first' : 'NOT first'} (the consonant ${consonantShift} px right of where it is drawn alone)`}` +
        `; resolved by ${r.resolvedBy.length ? r.resolvedBy.join(', ') : 'no installed candidate'}`
    )
  }
  frames.canvas('M22: each cluster whole (top row) and one code point at a time (bottom row)', sheet(pictures, { width: 220, height: 200 }))
  summary.push(`M22 installed candidates: ${candidates.filter((c) => c.installed).map((c) => c.font).join(', ') || 'none'}; a dotted circle is ${dottedCircleWidth.toFixed(1)} px`)

  return {
    font,
    px,
    width,
    missingGlyphWidth,
    dottedCircleWidth,
    candidates,
    rows,
    note:
      'Drawn by drawTextOnto, cream on transparent, left-aligned, no tracking. A lone combining mark drawn on its own takes HarfBuzz\'s dotted circle ' +
      '(dottedCircleWidth), which widens its advance and inks the per-code-point row; libass\'s simple shaper draws none. So two readings carry the circle and ' +
      'cannot alone tell shaped from unshaped: sumWidth, and differs, which reads true for any engine that draws circles, shaped or not (it is kept as the ' +
      'plan\'s reading because the plan\'s mutation, an Array.from split in the painter, makes the two frames equal and must turn it false). ' +
      'narrower is measured against the letters without their marks (baseWidth), which carry no circle: an unshaped conjunct is at least that wide. ' +
      'matraFirst finds the consonant drawn alone inside the whole drawing (consonantShift, about the matra\'s width when shaped, 0 in logical order); ' +
      'comparing left edges cannot, since a shaped pre-base matra starts at the pen as the consonant alone does. ' +
      'resolvedBy lists only installed faces named for the cluster\'s script whose drawing equals the painter\'s pixel for pixel; the eye check against graphic.int\'s libass sheets is yours.'
  }
}

/* --------------------------------------------- phase 1: what both options share */

const NO_TARGETS = (): GraphicTargets => ({})

const sleep = (msWait: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, msWait))

/**
 * The catalogue the faces load through, settled: `ensureFont` answers false
 * and records nothing while it is null (catalog.ts), so a check run before
 * the app shell's load lands would read every face as the fallback's. Asked
 * for here if nobody has, then waited on, up to `limitMs`.
 */
async function catalogSettled(limitMs = 10_000): Promise<string> {
  const first = useCatalog.getState()
  if (first.catalog === null && !first.loading) void first.load()
  const started = performance.now()
  while (useCatalog.getState().catalog === null && performance.now() - started < limitMs) await sleep(50)
  const { catalog, exists, error } = useCatalog.getState()
  if (catalog === null) return `no catalogue after ${limitMs / 1000} s${error ? ` (${error})` : ''}: every face draws as its fallback`
  return `${exists ? 'a catalogue' : 'no asset library, an empty catalogue'} of ${fontFamilies(catalog).length} font families`
}

/** Whether the catalogue has landed, so `ensureFont` records what it is asked for. */
const catalogReady = (): boolean => useCatalog.getState().catalog !== null

/** The catalogue's state of a face, in words. */
function faceState(family: string): string {
  const { loadedFonts, failedFonts } = useCatalog.getState()
  if (loadedFonts.has(family)) return 'loaded'
  const why = failedFonts.get(family)
  if (why !== undefined) return `failed (${why})`
  return faceSettled(family) ? 'a system face' : 'not loaded'
}

/**
 * Calls `run` with `window.forge[method]` replaced by a recorder that keeps
 * each frame's bytes, by its index, and the time it was written, then hands
 * on to the bridge's own; put back after. Where the bridge cannot be written
 * (an object Electron's `contextBridge` exposes may be frozen: not measured
 * here, since Electron cannot start in this sandbox) `writes` is null and the
 * caller reads the files the main process wrote instead. For
 * `writeTitleFrame`, `clipId` keeps only that clip's writes: in the
 * development app a store bake (a text clip's rebake once the catalogue
 * lands, a title's) can write while the check's runs, and its frames would
 * otherwise sit under the check's indices. `writeCaptionFrame` names no clip
 * (its first argument is the export's id).
 */
export async function recordingWrites<T>(
  method: 'writeTitleFrame' | 'writeCaptionFrame',
  run: () => Promise<T>,
  clipId?: string
): Promise<{ value: T; writes: Map<number, { bytes: ArrayBuffer; at: number }> | null }> {
  const forge = window.forge as unknown as Record<string, unknown>
  const original = forge[method] as (...args: unknown[]) => Promise<string>
  const writes = new Map<number, { bytes: ArrayBuffer; at: number }>()
  // writeTitleFrame(clipId, frame, bytes); writeCaptionFrame(exportId, index, bytes).
  const at = 1
  const recorder = (...args: unknown[]): Promise<string> => {
    if (clipId === undefined || method !== 'writeTitleFrame' || args[0] === clipId) {
      writes.set(args[at] as number, { bytes: args[at + 1] as ArrayBuffer, at: performance.now() })
    }
    return original.apply(window.forge, args)
  }
  let installed = false
  try {
    forge[method] = recorder
    installed = forge[method] === recorder
  } catch {
    installed = false
  }
  try {
    return { value: await run(), writes: installed ? writes : null }
  } finally {
    if (installed) forge[method] = original
  }
}

/** A file the main process wrote, through the media scheme the renderer reads local files by; null where it is not a file (the harness's `harness://` answers) or will not come. */
async function readFile(path: string): Promise<ArrayBuffer | null> {
  if (/^harness:/.test(path)) return null
  try {
    const response = await fetch(mediaUrl(path))
    return response.ok ? await response.arrayBuffer() : null
  } catch {
    return null
  }
}

/** A canvas's picture, as straight RGBA. */
const canvasPixels = (canvas: HTMLCanvasElement): Uint8ClampedArray => {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('graphic check: a preview canvas has no 2D context')
  return pixels(ctx)
}

/** A canvas's picture read from a copy of it, so the canvas itself is never read back (which can move it off the GPU and change how it paints next). */
function copiedPixels(source: HTMLCanvasElement): Uint8ClampedArray {
  const { ctx } = canvas2d(source.width, source.height)
  ctx.drawImage(source, 0, 0)
  return pixels(ctx)
}

/** RGBA pixels on a canvas of their own, at `at` on a `width`×`height` one (a box's picture put back where it sits in the frame). */
function rgbaCanvas(data: Uint8ClampedArray, w: number, h: number, frame?: { width: number; height: number; at: { x: number; y: number } }): HTMLCanvasElement {
  const { canvas, ctx } = canvas2d(frame?.width ?? w, frame?.height ?? h)
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), frame?.at.x ?? 0, frame?.at.y ?? 0)
  return canvas
}

const describeDiff = (d: PixelDiff): string => `mean ${d.mean.toFixed(3)}, max ${d.max}, ${d.differing} of ${d.pixels} pixels differ`

/* ------------------------------------------------- phase 1: the primitives */

export type PrimitiveCase = 'stroke' | 'text-latin' | 'text-indic' | 'dim-hard' | 'dim-feather' | 'group'

/** §6.11's `primitives` row: a cubic stroke with an end head, a text entrance in Latin and in the §51 clusters, a dim with a hard and a 24 px feathered hole, a rotated, scaled group. */
export const PRIMITIVE_CASES: readonly PrimitiveCase[] = Object.freeze(['stroke', 'text-latin', 'text-indic', 'dim-hard', 'dim-feather', 'group'])

/** The progress values §6.11 reads each case at. */
export const PRIMITIVE_PROGRESS: readonly number[] = Object.freeze([0, 0.5, 1])

export const PRIMITIVES_FPS = 30
export const PRIMITIVES_SIZE: { readonly width: number; readonly height: number } = Object.freeze({ width: 1080, height: 1920 })

/**
 * The primitives' spec (§6.3, "The drawer seam"): a `counter` with beats at
 * 0.5 and 1.0 s, `seconds` 2, seed 1, drawn only through `primitivesDrawer`,
 * since phase 1 has no template. Its data is never drawn: the drawer's lists
 * are fixed.
 */
export const PRIMITIVES_SPEC: GraphicSpec = Object.freeze<GraphicSpec>({
  data: Object.freeze({ template: 'counter' as const, value: '0', label: 'primitives' }),
  seconds: 2,
  // Frozen with the rest, so no drawer or caller can move a beat under the next run.
  beats: Object.freeze([0.5, 1.0]) as number[],
  place: Object.freeze({ auto: true as const, third: 'middle' as const }),
  seed: 1,
  version: 0
})

/** The last finite beat, 0 with none. */
function lastBeat(spec: GraphicSpec): number {
  let last = 0
  for (const beat of spec.beats) if (Number.isFinite(beat) && beat > last) last = beat
  return last
}

/**
 * The primitives' progress at `t`: linear from the clip's start to its last
 * beat, so 0.5 on the first beat and 1 on the second, then held (each
 * element arrives on a beat, as §6.3 has a template's do). `t / last`
 * clamped, not motion.ts's `progress`: that adds its 1e-6 s allowance, so
 * frame 0 would read 1e-6 and not §6.11's "to 0"; at 30 fps `beatFrame`'s
 * frames 0, 15 and 30 give t = 0, 0.5 and 1 exactly, and so exactly 0, 0.5
 * and 1 here. A spec with no beat past 0 is settled from its start.
 */
export function primitivesProgress(spec: GraphicSpec, t: number): number {
  const last = lastBeat(spec)
  if (!(last > 0)) return 1
  const p = t / last
  return p > 0 ? (p < 1 ? p : 1) : 0
}

export interface PrimitiveFrames {
  /** The clip's frames: `seconds` at the rate. */
  total: number
  /** `graphicMovingFrames`: the frames the bake draws. */
  moving: number
  /** Each of `PRIMITIVE_PROGRESS` and the frame it lands on (`beatFrame` of its share of the last beat). */
  progress: { p: number; frame: number }[]
  lastMoving: number
  /** The clip's last frame, held by `tpad` in the export. */
  heldEnd: number
  /** Every frame the check reads, ascending, once each. */
  read: number[]
}

export function primitiveFrames(spec: GraphicSpec, style: GraphicStyle, fps: number): PrimitiveFrames {
  const total = Math.max(1, Math.round(spec.seconds * fps))
  const moving = graphicMovingFrames(spec, style, fps, total)
  const last = lastBeat(spec)
  const at = PRIMITIVE_PROGRESS.map((p) => ({ p, frame: Math.min(total - 1, beatFrame(p * last, fps)) }))
  const lastMoving = Math.max(0, moving - 1)
  const heldEnd = total - 1
  const read = [...new Set([...at.map((x) => x.frame), lastMoving, heldEnd])].sort((a, b) => a - b)
  return { total, moving, progress: at, lastMoving, heldEnd, read }
}

/** The stroke's cubic, in 1080×1920 frame pixels: one subpath, as `flattenPath` takes. */
export const PRIMITIVE_STROKE_D = 'M 180 1500 C 260 1080, 820 1640, 900 1180'
/** The dims' hole, fixed at onset as §6.3's dim's is. */
export const PRIMITIVE_HOLE: Rect = Object.freeze({ x: 240, y: 700, width: 600, height: 520 })
const PRIMITIVE_TEXT_PX = 96
const PRIMITIVE_LATIN = 'Measured, not assumed'
/**
 * The §51 clusters as two words, the Devanagari run and the Telugu run, so the
 * `cluster` unit (M3's, for both scripts) is what cuts them: by word they would
 * be two items, not ten. No cluster ends in a virama, so no conjunct forms
 * across a joint.
 */
const PRIMITIVE_INDIC = [INDIC_CLUSTERS.filter((c) => /\p{Script=Devanagari}/u.test(c)).join(''), INDIC_CLUSTERS.filter((c) => /\p{Script=Telugu}/u.test(c)).join('')].join(' ')

/**
 * The hand-built drawer of one case (§6.11's `primitives` row), its lists a
 * function of `primitivesProgress` alone:
 * - `stroke`: the cubic drawn on from 0 to p (`to`), its end head riding the
 *   tip and growing over its first 0.1 s (`headGrowAt`);
 * - `text-latin`, `text-indic`: `textItems` of a Latin line by word, and of
 *   the ten §51 clusters, a word per script, by cluster (each a shaped piece
 *   in its script's `INDIC_FONTS` face), entering by the `rise` entrance at p (opacity p,
 *   up from half the text's height);
 * - `dim-hard`, `dim-feather`: a dim at 0.6 over the frame at opacity p, its
 *   hole hard and feathered 24 px;
 * - `group`: a rounded panel with a word on it, as one group at full
 *   opacity, scaled from 0.8 to 1.2 and turned to −12° by p.
 * Pure, as a template's drawer: no clock, no random, measure only through
 * `measure`.
 */
export function primitivesDrawer(name: PrimitiveCase): Drawer {
  return (spec, style, clock, size, measure) => {
    const p = primitivesProgress(spec, clock.t)
    switch (name) {
      case 'stroke':
        return {
          items: [
            {
              kind: 'stroke',
              id: 'stroke',
              opacity: 1,
              d: PRIMITIVE_STROKE_D,
              from: 0,
              to: p,
              width: 10,
              color: BLUE,
              cap: 'round',
              join: 'round',
              heads: { end: { size: 44, grow: headGrowAt(clock.t, 0) } }
            }
          ]
        }
      case 'text-latin':
      case 'text-indic': {
        const look: TextLook = { textStyleId: style.textStyleId, font: style.font, px: PRIMITIVE_TEXT_PX, align: 'center' }
        const latin = name === 'text-latin'
        const items = textItems(
          { id: name, text: latin ? PRIMITIVE_LATIN : PRIMITIVE_INDIC, look, at: { x: 90, y: 800, width: size.width - 180 }, unit: latin ? 'word' : 'cluster' },
          measure
        )
        const move = entrance('rise', p)
        return { items: items.map((item) => ({ ...item, opacity: move.opacity, transform: { x: 0, y: move.dy * PRIMITIVE_TEXT_PX, scale: move.scale, rotate: 0 } })) }
      }
      case 'dim-hard':
      case 'dim-feather':
        return {
          items: [
            { kind: 'dim', id: 'dim', opacity: p, color: '#000000', alpha: 0.6, hole: { box: { ...PRIMITIVE_HOLE }, radius: 32, feather: name === 'dim-feather' ? 24 : 0 } }
          ]
        }
      case 'group': {
        const panel: Rect = { x: 240, y: 820, width: 600, height: 280 }
        const px = 80
        const word = textItems(
          {
            id: 'group-word',
            text: 'Grouped',
            look: { textStyleId: style.textStyleId, font: style.font, px, align: 'center' },
            at: { x: panel.x, y: panel.y + Math.round((panel.height - Math.round(px * LINE_HEIGHT)) / 2), width: panel.width },
            unit: 'line'
          },
          measure
        )
        const children: DrawItem[] = [{ kind: 'shape', id: 'group-panel', opacity: 1, shape: 'rounded', box: panel, radius: 28, fill: NEAR_BLACK, stroke: { color: BLUE, width: 6 } }, ...word]
        return { items: [{ kind: 'group', id: 'group', opacity: 1, transform: { x: 0, y: 0, scale: 0.8 + 0.4 * p, rotate: -12 * p }, children }] }
      }
    }
  }
}

/** The bake's PNGs by frame, from the writes as they were made or else the files the main process wrote; null where neither can be had. */
async function bakedBytes(
  baked: { pattern: string; frames: number },
  writes: Map<number, { bytes: ArrayBuffer; at: number }> | null
): Promise<{ bytes: Map<number, ArrayBuffer>; from: 'writes' | 'files' } | null> {
  const out = new Map<number, ArrayBuffer>()
  if (writes) {
    for (const [index, { bytes }] of writes) out.set(index, bytes)
    return out.size === baked.frames ? { bytes: out, from: 'writes' } : null
  }
  for (let index = 0; index < baked.frames; index++) {
    const bytes = await readFile(framePath(baked.pattern, index))
    if (!bytes) return null
    out.set(index, bytes)
  }
  return { bytes: out, from: 'files' }
}

let primitivesRun = 0

interface PrimitiveBake {
  value: { pattern: string; frames: number; box?: Rect }
  wallMs: number
  /** The writes' times in frame order, where the recorder watched them. */
  writtenAt: number[] | null
  bytes: { bytes: Map<number, ArrayBuffer>; from: 'writes' | 'files' } | null
}

/** One `bakeGraphicSequence` of a case under its own clip id, its writes watched and its PNGs gathered. */
async function bakeCase(c: GraphicCase, id: string, boxAllowed: boolean): Promise<PrimitiveBake> {
  const { width, height } = c.size
  const t0 = performance.now()
  const { value, writes } = await recordingWrites(
    'writeTitleFrame',
    () => bakeGraphicSequence(c.spec, c.style, id, width, height, c.layout.total, c.fps, c.targetsAt, boxAllowed, c.drawer),
    id
  )
  const wallMs = performance.now() - t0
  if (!value) throw new Error(`graphic check: the ${c.label} bake (${boxAllowed ? 'box' : 'canvas'} route) answered nothing`)
  const writtenAt = writes ? [...writes.entries()].sort((a, b) => a[0] - b[0]).map(([, w]) => w.at) : null
  return { value, wallMs, writtenAt, bytes: await bakedBytes(value, writes) }
}

/** A bake's per-frame time: its writes `GRAPHIC_POOL_DEPTH` at a time (`perFrameMs`, as M1 reads a pool); null where the writes could not be watched. */
const bakeSpread = (bake: PrimitiveBake): Spread | null =>
  bake.writtenAt ? spread(perFrameMs(bake.writtenAt, Math.min(GRAPHIC_POOL_DEPTH, bake.writtenAt.length))) : null

/** What a graphic case is read with: a spec, its style and frames, its drawer (the template's own when absent), its targets, its size and rate, and what its ids and lines are called. */
interface GraphicCase {
  /** `primitives text-latin`, `templates counter-en`: the head of its notes and the sheet's label, and the bake's error. */
  label: string
  /** The live Preview's clip id. */
  liveId: string
  /** A bake's clip id, by route (`a`, `b`, `canvas`). */
  bakeId: (route: string) => string
  spec: GraphicSpec
  style: GraphicStyle
  layout: { total: number; moving: number; lastMoving: number; heldEnd: number; read: number[] }
  fps: number
  size: { width: number; height: number }
  targetsAt: (frame: number) => GraphicTargets
  drawer?: Drawer
}

/** A case read: the primitives' parts, and its preview's frames for the template's own readings. */
interface CaseRead extends Omit<PrimitiveCaseResult, 'name' | 'verdict'> {
  /** The preview's picture at a frame read. */
  at: (frame: number) => Uint8ClampedArray
}

/**
 * One case, read as §6.11's `primitives` row reads it (and the `templates`
 * row, which asks the same of a template's own drawer): the preview drawn
 * twice, the live Preview's canvas, `graphicBox` and the alpha outside it,
 * the paint timed, three bakes (the box route twice, the canvas route once)
 * each PNG decoded against the preview over the ink, and a sheet of the
 * preview over the box route's bake.
 */
async function readGraphicCase(c: GraphicCase, frames: Frames, notes: string[]): Promise<CaseRead> {
  const { spec, style, layout, fps, drawer, targetsAt } = c
  const { width, height } = c.size
  const size = { width, height }
  const read = layout.read
  const onset = onsetTargetsAt(targetsAt)

  // The preview path, twice: the same spec drawn twice must be the same picture.
  const preview = (await graphicFrameCanvases(spec, style, width, height, layout.total, fps, read, targetsAt, drawer)).map(canvasPixels)
  const again = (await graphicFrameCanvases(spec, style, width, height, layout.total, fps, read, targetsAt, drawer)).map(canvasPixels)
  const drawnTwice = read.map((_, i) => diffRgba(preview[i], again[i], width))
  const at = (frame: number): Uint8ClampedArray => preview[read.indexOf(frame)]
  const heldAgainstLast = diffRgba(at(layout.lastMoving), at(layout.heldEnd), width)

  // The Preview's own canvas, as the user sees it (graphicCanvas.ts): its settled frame, signature cache and
  // per-clip dim layer, after graphicFrameCanvases has landed the faces. Past the moving frames it shows the last one.
  // Read through a copy, never by getImageData on the canvas itself: read back twice, Chrome 152 paints that canvas's
  // third picture differently (a stroke's edges up to 255 levels, text up to 15, from frame 30 on), where through a copy
  // all six cases are equal at every frame read (the harness page, 2026-11-02); the Preview never reads its canvas back.
  forgetGraphicPreview(c.liveId)
  const live: PixelDiff[] = []
  for (const frame of read) {
    const canvas = graphicPreviewCanvas(c.liveId, spec, style, width, height, { frame, total: layout.total, fps }, onset(frame), undefined, drawer)
    const shown = at(Math.min(frame, layout.lastMoving))
    live.push(canvas ? diffRgba(copiedPixels(canvas), shown, width) : { mean: 0, max: 0, differing: 0, pixels: 0 })
  }
  forgetGraphicPreview(c.liveId)

  const measure = graphicMeasure()
  const box = graphicBox(spec, style, fps, layout.total, size, measure, targetsAt, drawer)
  const outside = preview.map((data) => alphaOutside(data, width, height, box))

  // The paint's time over the moving frames' lists on a frame-sized canvas, one pixel of it copied to a 1x1 probe
  // and read there after each, so the rasterisation is in the figure and not only the recording of the commands; the
  // timed canvas itself is never read back, which would move it off the GPU (see the live reading above).
  const timing = canvas2d(width, height)
  const probe = canvas2d(1, 1)
  const layer = (w: number, h: number): CanvasRenderingContext2D => canvas2d(w, h).ctx
  const draws: number[] = []
  for (let frame = 0; frame < layout.moving; frame++) {
    const list = drawListAt(spec, style, frame, fps, size, measure, onset(frame), drawer)
    const t0 = performance.now()
    timing.ctx.clearRect(0, 0, width, height)
    paintDrawList2d(timing.ctx, list, { layer })
    probe.ctx.drawImage(timing.canvas, 0, 0, 1, 1, 0, 0, 1, 1)
    probe.ctx.getImageData(0, 0, 1, 1)
    draws.push(performance.now() - t0)
  }

  // The bake on the export's box route (boxAllowed, as an identity-placed clip is) twice, and once on the
  // canvas route (the store's bake, and the export's for any other clip), each under its own clip id so every sequence stays.
  const first = await bakeCase(c, c.bakeId('a'), true)
  const second = await bakeCase(c, c.bakeId('b'), true)
  const whole = await bakeCase(c, c.bakeId('canvas'), false)
  const bakeBox = first.value.box ?? null
  const region = bakeBox ?? { x: 0, y: 0, width, height }
  if (!first.bytes || !whole.bytes) {
    notes.push(`${c.label}: a bake's PNGs could not be read (neither the writes nor ${(!first.bytes ? first : whole).value.pattern}); its readings against the preview are missing.`)
  }

  let equal = 0
  if (first.bytes && second.bytes) {
    for (const [index, bytes] of first.bytes.bytes) if (second.bytes.bytes.has(index) && sameBytes(bytes, second.bytes.bytes.get(index)!)) equal++
  }

  const bakeFrames = read.filter((frame) => frame < first.value.frames)
  const decoded = new Map<number, Uint8ClampedArray>()
  const bakeAgainstPreview: PixelDiff[] = []
  const canvasAgainstPreview: PixelDiff[] = []
  const canvasOutside: { max: number; pixels: number }[] = []
  for (const frame of bakeFrames) {
    const boxBytes = first.bytes?.bytes.get(frame)
    if (boxBytes) {
      const data = await decodePng(boxBytes, region.width, region.height)
      decoded.set(frame, data)
      bakeAgainstPreview.push(diffOverInk(cropRgba(at(frame), width, region), data, region.width, region.height))
    }
    const canvasBytes = whole.bytes?.bytes.get(frame)
    if (canvasBytes) {
      const data = await decodePng(canvasBytes, width, height)
      canvasAgainstPreview.push(diffOverInk(at(frame), data, width, height))
      canvasOutside.push(alphaOutside(data, width, height, box))
    }
  }
  const reading: PrimitivesReading = {
    bakeAgainstPreview,
    canvasAgainstPreview,
    heldAgainstLast,
    outside: [...outside, ...canvasOutside],
    drawnTwice,
    bakedTwice: { equal, of: first.bytes ? first.bytes.bytes.size : 0 },
    live,
    boxes: { check: box, bake: bakeBox },
    frames: { baked: first.value.frames, canvas: whole.value.frames, moving: layout.moving }
  }

  // One sheet per case: the preview's frames over the box route's, each bake frame put back where its box sits.
  const cell = { width: 180, height: 320 }
  frames.canvas(
    `${c.label}: preview (top) and box-route bake (bottom) at frames ${read.join(', ')}`,
    sheet(
      [
        read.map((frame) => rgbaCanvas(at(frame), width, height)),
        read.map((frame) => {
          const data = decoded.get(frame)
          return data ? rgbaCanvas(data, region.width, region.height, { width, height, at: region }) : canvas2d(width, height).canvas
        })
      ],
      cell
    )
  )

  return {
    frames: read,
    box,
    bakeBox,
    boxAgrees: JSON.stringify(box) === JSON.stringify(bakeBox),
    bakeFrames,
    reading,
    drawMs: spread(draws),
    encodeMsPerFrame: bakeSpread(first),
    canvasEncodeMsPerFrame: bakeSpread(whole),
    bakeWallMs: first.wallMs,
    canvasWallMs: whole.wallMs,
    region: { width: region.width, height: region.height },
    patterns: [first.value.pattern, second.value.pattern],
    canvasPattern: whole.value.pattern,
    bytesFrom: first.bytes ? first.bytes.from : 'none',
    at
  }
}

async function checkPrimitive(
  name: PrimitiveCase,
  style: GraphicStyle,
  layout: PrimitiveFrames,
  frames: Frames,
  notes: string[]
): Promise<PrimitiveCaseResult> {
  const run = ++primitivesRun
  const { at: _at, ...read } = await readGraphicCase(
    {
      label: `primitives ${name}`,
      liveId: `graphic-check-preview-${name}`,
      bakeId: (route) => `graphic-check-primitives-${run}-${name}-${route}`,
      spec: PRIMITIVES_SPEC,
      style,
      layout,
      fps: PRIMITIVES_FPS,
      size: { width: PRIMITIVES_SIZE.width, height: PRIMITIVES_SIZE.height },
      targetsAt: NO_TARGETS,
      drawer: primitivesDrawer(name)
    },
    frames,
    notes
  )
  return { name, ...read, verdict: primitivesVerdict(read.reading) }
}

async function checkPrimitives(frames: Frames, summary: string[], notes: string[]): Promise<PrimitivesResult> {
  const style = resolveGraphicStyle('clean')
  const layout = primitiveFrames(PRIMITIVES_SPEC, style, PRIMITIVES_FPS)
  const catalog = await catalogSettled()
  const conditionsAt = summary.length
  summary.push('')
  const before = await pageConditions()
  const toBlob2x2 = await toBlobFloor()

  const cases: PrimitiveCaseResult[] = []
  for (const name of PRIMITIVE_CASES) {
    const r = await checkPrimitive(name, style, layout, frames, notes)
    cases.push(r)
    const label = (frame: number): string => {
      const p = layout.progress.find((x) => x.frame === frame)
      return p ? `p=${p.p}` : frame === layout.lastMoving ? 'last moving' : `frame ${frame}`
    }
    const v = r.verdict
    const perFrame = (timed: Spread | null, wallMs: number): string =>
      timed ? `p50 ${ms(timed.p50)}, p95 ${ms(timed.p95)} ms/frame` : `${ms(wallMs / layout.moving)} ms/frame by its wall`
    const diffs = (list: PixelDiff[]): string =>
      list.length ? r.bakeFrames.map((frame, i) => `${label(frame)} ${describeDiff(list[i])}`).join('; ') : 'not read'
    summary.push(
      `primitives ${name}: ${v.pass ? 'PASS' : 'FAIL'}; over their ink, the box route's PNG against the preview cut to the box ${r.bakeBox ? `${r.bakeBox.width}x${r.bakeBox.height} at ${r.bakeBox.x},${r.bakeBox.y}` : 'none'}` +
        `${r.boxAgrees ? '' : ` (graphicBox says ${JSON.stringify(r.box)}: NOT the bake's)`}: ${diffs(r.reading.bakeAgainstPreview)}` +
        `; the canvas route's: ${diffs(r.reading.canvasAgainstPreview)}${v.bake ? '' : ' (OVER 1/255)'}` +
        `; last moving against the held end ${describeDiff(r.reading.heldAgainstLast)}${v.held ? '' : ' (NOT EQUAL)'}` +
        `; alpha outside graphicBox (preview and canvas PNGs) max ${Math.max(...r.reading.outside.map((o) => o.max))} (${r.reading.outside.reduce((sum, o) => sum + o.pixels, 0)} pixels)` +
        `; drawn twice max ${Math.max(...r.reading.drawnTwice.map((d) => d.max))}; baked twice ${r.reading.bakedTwice.equal} of ${r.reading.bakedTwice.of} PNGs byte-equal` +
        `; the Preview's own canvas against these frames max ${Math.max(0, ...r.reading.live.map((d) => d.max))}${v.live ? '' : ' (NOT EQUAL)'}` +
        `; box ${v.box ? 'even and the bake\'s' : 'ODD or NOT the bake\'s'}; frames baked ${r.reading.frames.baked} (box route) and ${r.reading.frames.canvas} (canvas route) of ${r.reading.frames.moving} moving${v.count ? '' : ' (NOT THE MOVING FRAMES)'}` +
        `; paint mean ${ms(r.drawMs.mean)}, p95 ${ms(r.drawMs.p95)} ms at ${PRIMITIVES_SIZE.width}x${PRIMITIVES_SIZE.height} (rasterised: a pixel copied out and read after each)` +
        `; bake ${perFrame(r.encodeMsPerFrame, r.bakeWallMs)} at ${r.region.width}x${r.region.height} (wall ${ms(r.bakeWallMs)} ms)` +
        `, ${perFrame(r.canvasEncodeMsPerFrame, r.canvasWallMs)} at ${PRIMITIVES_SIZE.width}x${PRIMITIVES_SIZE.height} (wall ${ms(r.canvasWallMs)} ms), ${layout.moving} frames each; PNGs read from ${r.bytesFrom}`
    )
  }

  const after = await pageConditions()
  const conditions: RunConditions = { before, after, toBlob2x2, throttled: throttledPage(before) || throttledPage(after) }
  summary[conditionsAt] = reportConditions('primitives', conditions, summary, notes) + `; ${catalog}`
  // Whenever the sequences are files, however the bytes were read: the recorder installing on the app's bridge must not hide them.
  const m13 = m13Line(cases)
  if (m13) summary.push(m13)
  return {
    fps: PRIMITIVES_FPS,
    width: PRIMITIVES_SIZE.width,
    height: PRIMITIVES_SIZE.height,
    total: layout.total,
    moving: layout.moving,
    progress: layout.progress,
    catalog,
    cases,
    conditions,
    note:
      'Each case is PRIMITIVES_SPEC through its own hand-built drawer (primitivesDrawer), at 1080x1920 and 30 fps. The preview is graphicFrameCanvases (the canvas region, drawn ' +
      'twice); the bake is bakeGraphicSequence through encodeFrames (its default route: the workers where the page has them), on the export\'s box route ' +
      '(boxAllowed) twice under two clip ids and once on the canvas route, each PNG decoded with premultiplyAlpha and colorSpaceConversion "none" and read ' +
      'against the preview (cut to the box for the box route) over the two pictures\' ink, padded 2 px (diffOverInk). The bar (§6.12) is PRIMITIVES_BAR: within 1/255 mean on both routes, the held end equal to the last ' +
      'moving frame, alpha 0 outside graphicBox (on the preview and the canvas route\'s PNGs), the same spec twice identical; and, beside the bar, the Preview\'s own ' +
      'canvas (graphicPreviewCanvas) equal to these frames, the bake\'s box even and graphicBox\'s, and each bake writing exactly the moving frames. paint times the ' +
      'commands and one pixel copied to a 1x1 probe and read, so the rasterisation is in it and the timed canvas stays on the GPU; each bake\'s figure is its writes GRAPHIC_POOL_DEPTH at a time, through the IPC and disk in the development ' +
      'app and the harness bridge\'s recorder here. ' +
      'Two bakes byte-equal on one page is M13\'s first half as the page can read it; the framemd5 of the files on disk, and the Mac against the Surface, are yours.'
  }
}

/* ---------------------------------------------- phase 1: the Indic render check */

/** The clusters of a script, in §51's order. */
const clustersOf = (script: Script): string[] => INDIC_CLUSTERS.filter((c) => scriptOf(c) === script)

/** Where the page hands the whole-drawn sheet back for: beside graphic.int's libass sheets (tests/output/graphic/indic-libass/). */
export const INDIC_PAINT_SHEET = 'tests/output/graphic/indic-paint/whole.png'

/** The site's frame against the drawings before and after it ran, and what that says of the face the site loads. */
export function siteReading(
  base: Omit<IndicSiteRow, 'againstBefore' | 'againstAfter' | 'seen' | 'reason'>,
  frame: Uint8ClampedArray | null,
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  width: number,
  catalogReady: boolean
): IndicSiteRow {
  const againstBefore = frame ? diffRgba(frame, before, width) : null
  const againstAfter = frame ? diffRgba(frame, after, width) : null
  let seen: boolean | null = null
  let reason: string
  if (!frame || !againstBefore || !againstAfter) reason = 'the site\'s frame could not be read'
  else if (base.before === 'loaded') reason = 'the face was loaded before the site ran (an earlier check, or the Preview, loaded it), so this run cannot see the site load it: reload the page and run { indic: true } first'
  else if (base.after === 'not loaded' && catalogReady) {
    // `ensureFont` records a failure for every face a catalogue it has cannot load, so a face neither loaded nor failed was never asked for.
    seen = false
    reason = 'the site never asked for the face: neither loaded nor failed after it ran, with the catalogue there to ask'
  } else if (base.after !== 'loaded') reason = `the face did not load on this page (${base.after}), so the site drew the system's letters; the development app's run is yours`
  else {
    seen = againstAfter.max === 0 && againstBefore.differing > 0
    reason = seen
      ? 'the site loaded the face and drew in it: its frame equals the drawing after it ran and differs from the one before'
      : againstAfter.max !== 0
        ? 'the site\'s frame differs from the drawing after the face landed'
        : 'the face landed but the drawing did not change with it'
  }
  return { ...base, againstBefore, againstAfter, seen, reason }
}

/** A text clip's bake (`renderTextPng`, what `bakeText` writes) of the Devanagari clusters in the style's Latin face. */
async function textClipSite(style: GraphicStyle): Promise<IndicSiteRow> {
  const width = 1080
  const height = 480
  const face = 'Noto Sans Devanagari'
  const spec = textSpec(clustersOf('deva').join(' '), { font: style.font, size: 0.2, weight: 700, align: 'center', position: 'center' })
  const draw = (): Uint8ClampedArray => {
    const { ctx } = canvas2d(width, height)
    drawTextOnto(ctx, spec, width, height)
    return pixels(ctx)
  }
  const before = faceState(face)
  const drawnBefore = draw()
  const bytes = await renderTextPng(spec, width, height)
  const after = faceState(face)
  const frame = await decodePng(bytes, width, height)
  return siteReading({ site: 'text clip', call: 'renderTextPng', font: spec.font, face, before, after }, frame, drawnBefore, draw(), width, catalogReady())
}

/** A caption's bake (`bakeCaptions`) of a track whose words are the Telugu clusters, in the caption style's Latin face; its first line's settled picture read. */
async function captionSite(): Promise<{ row: IndicSiteRow; frame: HTMLCanvasElement | null }> {
  const width = 1080
  const height = 1920
  const face = 'Noto Sans Telugu'
  const words: Word[] = clustersOf('telu').map((text, index) => ({ index, text, startMs: index * 500, endMs: (index + 1) * 500, confidence: 0.9 }))
  const asset: MediaAsset = {
    id: 'graphic-check-caption-asset', path: '/graphic-check/caption.mp4', name: 'caption.mp4', kind: 'video', durationFrames: 900,
    width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 0
  }
  const clip: Clip = {
    id: 'graphic-check-caption-clip', assetId: asset.id, trackId: 'v1', start: 0, duration: 120, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const project: Project = {
    ...emptyProject('graphic check'),
    assets: [asset],
    clips: [clip],
    transcripts: { [asset.id]: { assetId: asset.id, language: 'te', model: 'graphic-check', durationMs: 30_000, words, segments: segmentIntoSentences(words) } },
    captions: { enabled: true, styleId: 'kinetic' }
  }
  const layers = buildCaptionLayers(project, { width, height })
  const bake = layers ? planBakeOf(layers) : null
  // The first line's settled picture, the last of its pictures to move: the kinetic style pops each word in from nothing,
  // so its first picture (since 0) has no ink in any face and would read the same before and after (measured, Chrome 152).
  let index = -1
  bake?.plan.pictures.forEach((p, i) => {
    if (p.layer === 0 && (index < 0 || p.since >= bake.plan.pictures[index].since)) index = i
  })
  if (!bake || index < 0) throw new Error('graphic check: the caption track gave no picture to bake')
  const picture = bake.plan.pictures[index]
  const layer = bake.layers[picture.layer]
  const fps = project.settings.fps
  // The picture as captionBake.ts draws it (its loop's drawTextOnto call), at frame size: its band is cut out once the bake has measured it.
  const draw = (): Uint8ClampedArray => {
    const { ctx } = canvas2d(width, height)
    drawTextOnto(
      ctx,
      { ...layer.spec, highlight: layer.highlight && picture.word >= 0 ? { word: picture.word, ...layer.highlight } : undefined },
      width,
      height,
      layer.spec.animationId ? { frame: picture.since, fps } : undefined
    )
    return pixels(ctx)
  }
  const before = faceState(face)
  const drawnBefore = draw()
  const { value: baked, writes } = await recordingWrites('writeCaptionFrame', () => bakeCaptions(project, { width, height }))
  const after = faceState(face)
  const drawnAfter = draw()
  const base = { site: 'caption' as const, call: 'bakeCaptions', font: layer.spec.font, face, before, after }
  if (!baked) return { row: siteReading(base, null, drawnBefore, drawnAfter, width, catalogReady()), frame: null }
  const band: Rect = { x: 0, y: baked.y, width, height: baked.height }
  const bytes = writes ? (writes.get(index)?.bytes ?? null) : await readFile(siblingPath(baked.listPath, `${String(index).padStart(5, '0')}.png`))
  const frame = bytes ? await decodePng(bytes, width, band.height) : null
  return {
    row: siteReading(base, frame, cropRgba(drawnBefore, width, band), cropRgba(drawnAfter, width, band), width, catalogReady()),
    frame: frame ? rgbaCanvas(frame, width, band.height) : null
  }
}

/**
 * One text item through painter A, read as the Indic render check reads a
 * cluster (§6.11): the item `build` makes (again after the faces land, with
 * the same measure) painted whole by `paintDrawList2d` (through
 * `graphicFrameCanvases`) on a `width`×`height` canvas, against one
 * `drawTextOnto` call of the same item (expected equal) and against one item
 * per code point through the same painter; each conjunct's advance, measured
 * alone, against its letters' (`conjunctsOf`, `conjunctsNarrower`: per
 * conjunct, never the whole item, which a spacing vowel sign rightly widens),
 * and an i-matra's place (the item built again with `text`, its
 * text without the i-matra). Phase 1's clusters and phase 2's
 * template items are both read here: one reader.
 */
async function readIndicItem(
  build: (measure: TextMeasure, text?: string) => TextItem,
  style: GraphicStyle,
  width: number,
  height: number
): Promise<{ row: IndicPaintRow; whole: HTMLCanvasElement; split: HTMLCanvasElement; area: Rect }> {
  const paint = async (items: (measure: TextMeasure) => DrawItem[]): Promise<HTMLCanvasElement> => {
    const drawer: Drawer = (_spec, _style, _clock, _size, measure) => ({ items: items(measure) })
    const [canvas] = await graphicFrameCanvases(PRIMITIVES_SPEC, style, width, height, 1, PRIMITIVES_FPS, [0], NO_TARGETS, drawer)
    return canvas
  }
  /**
   * One text item per code point (`Array.from`, libass's `shaping=simple`), each in the whole item's look and box moved right
   * by the advances of the ones before it, drawn whole by the same painter. The box keeps the whole item's width: one cut
   * to the code point's own advance draws a mark (advance 0) into a box of no width, and the per-code-point painter of the
   * plan's mutation, which only moves its pen, then matched it in 3 of the 10 clusters (Chrome 152, 2026-11-02).
   */
  const perCodePoint = (measure: TextMeasure): DrawItem[] => {
    const whole = build(measure)
    let pen = 0
    return Array.from(whole.text).map((cp, i) => {
      const item: TextItem = { kind: 'text', id: `cp-${i}`, opacity: 1, text: cp, look: whole.look, box: { ...whole.box, x: whole.box.x + pen } }
      pen += measure(cp, whole.look).width
      return item
    })
  }

  const wholeCanvas = await paint((m) => [build(m)])
  const splitCanvas = await paint(perCodePoint)
  // After the faces have landed (graphicFrameCanvases awaited them): the item the painter drew, built again with the same measure.
  const measure = graphicMeasure()
  const item = build(measure)
  const text = item.text
  const direct = canvas2d(width, height)
  direct.ctx.save()
  direct.ctx.translate(item.box.x, item.box.y)
  drawTextOnto(direct.ctx, textSpecOf(item.text, item.look, item.box), item.box.width, item.box.height)
  direct.ctx.restore()

  const whole = canvasPixels(wholeCanvas)
  const split = canvasPixels(splitCanvas)
  const paintAgainstDirect = diffRgba(whole, pixels(direct.ctx), width)
  const ink = unionRect(inkBox(whole, width, height), inkBox(split, width, height))
  if (!ink) throw new Error(`graphic check: ${text} drew nothing through the painter`)
  const area = padRect(ink, 2, width, height)
  const wholeAgainstSplit = diffRgba(whole, split, width, area)

  let matraFirst: boolean | null = null
  let consonantShift: number | null = null
  const codePoints = Array.from(text)
  if (codePoints.includes(PRE_BASE_I)) {
    const without = codePoints.filter((cp) => cp !== PRE_BASE_I).join('')
    const consonant = canvasPixels(await paint((m) => [build(m, without)]))
    const lead = preBaseLead(whole, consonant, width, height)
    matraFirst = lead ? lead.first : null
    consonantShift = lead ? lead.shift : null
  }
  // Each conjunct alone, with the same measure and look, against its own letters: §6.11's "each conjunct", not the whole item.
  const conjuncts: ConjunctReading[] = conjunctsOf(text).map((c) => ({
    text: c,
    width: measure(c, item.look).width,
    letters: conjunctLetters(c).reduce((sum, cp) => sum + measure(cp, item.look).width, 0)
  }))
  const wholeWidth = measure(text, item.look).width
  const baseWidth = codePoints.filter((cp) => !MARK.test(cp)).reduce((sum, cp) => sum + measure(cp, item.look).width, 0)
  return {
    row: {
      cluster: text,
      script: scriptOf(text),
      face: item.look.font,
      faceState: faceState(item.look.font),
      paintAgainstDirect,
      equal: paintAgainstDirect.max === 0,
      wholeAgainstSplit,
      differs: wholeAgainstSplit.mean > 1,
      conjunct: conjuncts.length > 0,
      conjuncts,
      wholeWidth,
      baseWidth,
      narrower: conjunctsNarrower(conjuncts),
      matraFirst,
      consonantShift
    },
    whole: wholeCanvas,
    split: splitCanvas,
    area
  }
}

/** The §51 clusters through a draw list's text item and painter A, against `drawTextOnto` directly and against one item per code point. */
async function paintClusters(style: GraphicStyle, frames: Frames): Promise<{ rows: IndicPaintRow[]; sheetPng: string }> {
  const width = 1080
  const height = 480
  const px = 120
  const lineHeight = Math.round(px * LINE_HEIGHT)
  const look: TextLook = { textStyleId: style.textStyleId, font: style.font, px, align: 'left' }
  const field = (text: string, measure: TextMeasure): TextItem[] =>
    textItems({ id: 'cluster', text, look, at: { x: 60, y: Math.round((height - lineHeight) / 2), width: width - 120 }, unit: 'line' }, measure)

  const rows: IndicPaintRow[] = []
  const pictures: HTMLCanvasElement[][] = [[], []]
  for (const cluster of INDIC_CLUSTERS) {
    const { row, whole, split, area } = await readIndicItem((m, text) => field(text ?? cluster, m)[0], style, width, height)
    rows.push(row)
    pictures[0].push(crop(whole, padRect(area, 6, width, height)))
    pictures[1].push(crop(split, padRect(area, 6, width, height)))
  }
  const cell = { width: 220, height: 200 }
  frames.canvas('Indic phase 1: each cluster through paintDrawList2d whole (top row) and one item per code point (bottom row)', sheet(pictures, cell))
  return { rows, sheetPng: sheet([pictures[0]], cell).toDataURL('image/png') }
}

async function checkIndicPhase1(frames: Frames, summary: string[]): Promise<IndicPhase1Result> {
  const style = resolveGraphicStyle('clean')
  const catalog = await catalogSettled()
  // The sites first, each on a script of its own, before the painter's half loads both faces: a site whose face is already loaded cannot be seen loading it.
  const sites: IndicSiteRow[] = [await textClipSite(style)]
  const caption = await captionSite()
  sites.push(caption.row)
  if (caption.frame) frames.canvas('Indic phase 1: the caption bake\'s first line, settled (Telugu, the caption style\'s face)', caption.frame)
  for (const s of sites) {
    summary.push(
      `Indic site ${s.site} (${s.call}, ${s.font}, ${s.face} ${s.before} before, ${s.after} after): ` +
        (s.againstAfter && s.againstBefore ? `the frame against the drawing after ${describeDiff(s.againstAfter)}, against the one before ${describeDiff(s.againstBefore)}; ` : '') +
        `${s.seen === null ? 'cannot tell' : s.seen ? 'SEEN' : 'NOT SEEN'}: ${s.reason}`
    )
  }

  const { rows, sheetPng } = await paintClusters(style, frames)
  for (const r of rows) {
    summary.push(
      `Indic paint ${r.cluster} (${r.faceState === 'loaded' || r.faceState === 'a system face' ? `${r.face}, ${r.faceState}` : `${r.face} ${r.faceState}, so drawn in the system's fallback: phase 0's resolvedBy rows name it`}): text item through paintDrawList2d against drawTextOnto ${describeDiff(r.paintAgainstDirect)}${r.equal ? ' (equal)' : ' (NOT EQUAL)'}; ` +
        `whole against per code point ${r.differs ? 'differ' : 'DO NOT differ'} (mean ${r.wholeAgainstSplit.mean.toFixed(3)} over the ink)` +
        (r.conjunct ? `; ${describeConjuncts(r.conjuncts)}` : '') +
        (r.matraFirst === null ? '' : `; i-matra ${r.matraFirst ? 'first' : 'NOT first'} (the consonant ${r.consonantShift} px right of where it is drawn alone)`)
    )
  }
  summary.push(`Indic phase 1 sheet: save result.indic.phase1.sheet.png as ${INDIC_PAINT_SHEET}, beside graphic.int's indic-libass sheets, for the eye check (the page has no file system; graphic.int clears tests/output/graphic/ when it starts, so save it after a graphic.int run)`)
  return {
    catalog,
    sites,
    paint: rows,
    sheet: { path: INDIC_PAINT_SHEET, png: sheetPng },
    note:
      'Sites: a text clip\'s bake (renderTextPng, what bakeText writes) of the Devanagari clusters and a caption track\'s bake (bakeCaptions, the kinetic style, its first line\'s ' +
      'settled picture) of the Telugu ones, each in a Latin face, so the INDIC_FONTS face is there only if the site loaded it (§6.20). Each frame is read against the same picture drawn by ' +
      'drawTextOnto just before the site ran and just after: seen when the face was not loaded before, was after, and the frame equals the after drawing and differs from ' +
      'the before one. The harness bridge serves no fonts (its catalogue is empty), so on the harness page neither face loads and only the development app can see it. ' +
      'The caption bake clears and rewrites the app\'s caption frames. Paint: each cluster as a text item (textItems, unit line, the style\'s Latin face, so the ' +
      'item takes its script\'s face) through graphicFrameCanvases and paintDrawList2d, against one drawTextOnto call with textSpecOf of the same item (expected equal), ' +
      'and against one item per code point through the same painter (the plan\'s mutation, an Array.from split in the painter, makes them equal). narrower and the ' +
      'i-matra are read with the graphic measure; narrower reads each conjunct alone against its letters (so the Telugu cluster with a vowel sign reads its conjunct ' +
      'without the sign), where phase 0 read the whole cluster with its own measure.'
  }
}

/* ------------------------------------------------------------ the sheet */

/* -------------------------------------------------------- phase 1: M8, the path's length */

/** The circle's control-point ratio, 4/3 (√2 − 1): the plan's κ = 0.5523 (§6.3). */
const KAPPA = (4 / 3) * (Math.SQRT2 - 1)

/** A circle as four cubics, clockwise on the frame from its rightmost point, as a template draws a ring through `flattenPath` (tests/graphicStroke.test.ts's `circlePath`). */
export function m8Circle(cx: number, cy: number, r: number): string {
  const c = KAPPA * r
  return [
    `M${cx + r} ${cy}`,
    `C${cx + r} ${cy + c} ${cx + c} ${cy + r} ${cx} ${cy + r}`,
    `C${cx - c} ${cy + r} ${cx - r} ${cy + c} ${cx - r} ${cy}`,
    `C${cx - r} ${cy - c} ${cx - c} ${cy - r} ${cx} ${cy - r}`,
    `C${cx + c} ${cy - r} ${cx + r} ${cy - c} ${cx + r} ${cy}`,
    'Z'
  ].join(' ')
}

/**
 * The circle's radii: under r = 40, where the stroke's Built note (§6.3,
 * 2026-10-28) found the flattening furthest from the curve at 0.25 px
 * (−0.1468 % against 2πr at r = 20 and 30), its open question; and the radii
 * that note read, up to the frame's half width.
 */
export const M8_RADII: readonly number[] = Object.freeze([20, 30, 38, 39, 40, 45, 50, 100, 200, 400, 540])

/**
 * The circles under this radius are the stroke note's open question (§6.3,
 * "Open, yours": whether M8's paths include a four-cubic circle under
 * r = 40). They are read, marked `open`, and the verdict is given with them
 * and without them: the owner's to choose, not the readout's.
 */
export const M8_OPEN_BELOW = 40

/**
 * M8's paths, in 1080-wide frame pixels: the four-cubic circle at each of
 * `M8_RADII`; a line; an S-curve and the two cubics lane A's flattening test
 * reads (tests/graphicStroke.test.ts); its quadratic; the mixed path of its
 * span test; the primitives' stroke; and the arrow paths of its head tests
 * and tests/graphicPaint.test.ts (straight runs and corners, where a length
 * is exact and a point is only as good as the walk along it).
 */
export const M8_PATHS: readonly { name: string; d: string; exact?: number; open?: true }[] = Object.freeze([
  ...M8_RADII.map((r) => ({ name: `circle r=${r}`, d: m8Circle(540, 960, r), exact: 2 * Math.PI * r, ...(r < M8_OPEN_BELOW ? { open: true as const } : {}) })),
  { name: 'line', d: 'M100 200 L980 1700', exact: Math.hypot(880, 1500) },
  { name: 'S-curve', d: 'M0 0 C540 0 540 960 1080 960' },
  { name: 'cubic', d: 'M100 1500 C300 900 700 1300 900 600' },
  { name: 'quadratic', d: 'M100 800 Q540 100 980 800' },
  { name: 'mixed', d: 'M100 1500 C300 900 700 1300 900 600 S500 200 300 300 Q100 400 150 150 L800 100' },
  { name: 'primitives stroke', d: PRIMITIVE_STROKE_D },
  { name: 'arrow down', d: 'M500 100 V900', exact: 800 },
  { name: 'arrow corner', d: 'M0 0 L100 0 L100 100', exact: 200 },
  { name: 'arrow L', d: 'M0 0 L0 500 L500 500', exact: 1000 },
  { name: 'arrow big', d: 'M100 900 L700 900 L700 300', exact: 1200 },
  { name: 'arrow small', d: 'M25 225 L175 225 L175 75', exact: 300 },
  { name: 'arrow head', d: 'M100 100 L500 100', exact: 400 }
])

/** The tolerances read, coarsest first: four times `STROKE_TOLERANCE` down to a quarter of it. */
export const M8_TOLERANCES: readonly number[] = Object.freeze([1, 0.5, 0.25, 0.125, 0.0625])
/** Points compared per path, at fractions k / M8_SAMPLES of each length, k = 0 to M8_SAMPLES. */
export const M8_SAMPLES = 64
/** Our side is timed over this many runs, since one `flattenPath` is under the clock's grain. */
const M8_REPEATS = 20

/** Fractions 0 to 1 in `n` equal steps, both ends included. */
export function pathFractions(n: number): number[] {
  const steps = Math.max(1, Math.floor(n))
  return Array.from({ length: steps + 1 }, (_, k) => k / steps)
}

/**
 * Our point at each fraction of the path's length, as a draw-on's tip sits
 * there (`strokeAt(path, 0, f).tip`); the path's start at 0, where the span
 * is empty and has no tip; null for an empty path.
 */
export function oursAlong(path: PathGeometry, fractions: readonly number[]): (Point | null)[] {
  return fractions.map((f) => (f > 0 ? strokeAt(path, 0, f).tip : (path.points[0] ?? null)))
}

function checkPathLength(summary: string[]): PathLengthResult {
  const fractions = pathFractions(M8_SAMPLES)
  const rows: PathLengthRow[] = []
  const paths: PathLengthPathRow[] = []
  for (const { name, d, exact } of M8_PATHS) {
    // The browser's: an off-DOM element, never attached, as §6.15's M8 row has it; timed from its creation.
    const t0 = performance.now()
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    element.setAttribute('d', d)
    const theirs = element.getTotalLength()
    const theirPoints = fractions.map((f) => {
      const p = element.getPointAtLength(f * theirs)
      return { x: p.x, y: p.y }
    })
    const theirsMs = performance.now() - t0
    const at = M8_TOLERANCES.map((tolerance) => {
      const t1 = performance.now()
      let geometry = flattenPath(d, tolerance)
      let ours = oursAlong(geometry, fractions)
      for (let i = 1; i < M8_REPEATS; i++) {
        geometry = flattenPath(d, tolerance)
        ours = oursAlong(geometry, fractions)
      }
      const oursMs = (performance.now() - t1) / M8_REPEATS
      const row: PathLengthRow = { path: name, tolerance, ours: geometry.total, theirs, lengthPct: lengthPct(geometry.total, theirs), pointPx: largestGap(ours, theirPoints) }
      rows.push(row)
      return { tolerance, ours: geometry.total, lengthPct: row.lengthPct, pointPx: row.pointPx, pieces: geometry.points.length - 1, oursMs }
    })
    paths.push({ name, d, theirs, ...(exact !== undefined ? { exact } : {}), theirsMs, at })
  }
  const open = M8_PATHS.filter((p) => p.open).map((p) => p.name)
  const { all: verdict, withoutOpen } = pathLengthReadings(rows, new Set(open))
  const standingIn = (v: PathLengthVerdict): ToleranceReading | undefined => v.tolerances.find((t) => t.tolerance === STROKE_TOLERANCE)
  const standing = standingIn(verdict)
  const standingWithoutOpen = standingIn(withoutOpen)
  const pct = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(4)} %`
  const readings: [string, PathLengthVerdict, ToleranceReading | undefined][] = [
    ['every path', verdict, standing],
    [`without the circles under r = ${M8_OPEN_BELOW} (${open.join(', ')}: §6.3's open question, yours)`, withoutOpen, standingWithoutOpen]
  ]
  for (const [over, v, here] of readings) {
    for (const t of v.tolerances) {
      summary.push(
        `pathLength M8, ${over}, at tolerance ${t.tolerance} px: ${t.pass ? 'PASS' : 'FAIL'} over ${t.paths} paths; worst length ${pct(t.worstLengthPct)} (${t.worstLengthPath}), ` +
          `worst point ${t.worstPointPx.toFixed(3)} px (${t.worstPointPath}); bar ${M8_BAR.lengthPct} % and ${M8_BAR.pointPx} px`
      )
    }
    summary.push(
      `pathLength M8, ${over}: the coarsest tolerance within the bar is ${v.coarsest ?? 'none'}${v.coarsest !== null ? (v.finerAllPass ? ', every finer one passing too' : ', but a finer one FAILS') : ''}; ` +
        `STROKE_TOLERANCE is ${STROKE_TOLERANCE} (${here ? (here.pass ? 'passes' : 'FAILS') : 'not read'})`
    )
  }
  for (const p of paths) {
    const here = p.at.find((a) => a.tolerance === STROKE_TOLERANCE)
    if (!here) continue
    summary.push(
      `pathLength ${p.name} at ${STROKE_TOLERANCE}: ours ${here.ours.toFixed(4)} over ${here.pieces} pieces, the browser's ${p.theirs.toFixed(4)} (${pct(here.lengthPct)})` +
        `${p.exact !== undefined ? `, exact ${p.exact.toFixed(4)} (ours ${pct(lengthPct(here.ours, p.exact))}, the browser's ${pct(lengthPct(p.theirs, p.exact))})` : ''}` +
        `; largest point gap ${here.pointPx.toFixed(3)} px; ms: ours ${here.oursMs.toFixed(4)}, the browser's ${p.theirsMs.toFixed(4)} (${M8_SAMPLES + 1} points each)`
    )
  }
  return {
    tolerances: [...M8_TOLERANCES],
    samples: M8_SAMPLES,
    paths,
    verdict,
    strokeTolerance: { value: STROKE_TOLERANCE, pass: standing ? standing.pass : null },
    open,
    verdictWithoutOpen: withoutOpen,
    strokeToleranceWithoutOpen: { value: STROKE_TOLERANCE, pass: standingWithoutOpen ? standingWithoutOpen.pass : null },
    note:
      'Each path once as an off-DOM SVGPathElement (getTotalLength, then getPointAtLength at k/64 of its own length), and at each tolerance through flattenPath, ' +
      'its points at the same fractions of our length through strokeAt(path, 0, f).tip, as a draw-on tip sits: so a point gap is where the two draw-ons\' tips part, ' +
      'not a distance to the curve. The bar (M8, §6.15, proposal) is 0.1 % on length and 0.5 px on points at 1080 wide, the coarsest passing tolerance being the reading; ' +
      'it measures, it sets nothing. The verdict is given twice, over every path and without the circles under r = 40 (`open`), whose place in M8 ' +
      'is §6.3\'s open question and yours. The browser is this page\'s: the reading for the plan is yours, in the development app on the Mac (Electron 44).'
  }
}

/* ------------------------------------------------------- phase 1: M19, the strokes' PNGs */

export const STROKES_FPS = 30
export const STROKES_SIZE: { readonly width: number; readonly height: number } = Object.freeze({ width: 1080, height: 1920 })
export const STROKES_WIDTHS: readonly number[] = Object.freeze([1, 2, 3])

/**
 * The strokes' spec: a `counter`, one second, no beats, drawn only through
 * `strokesDrawer`, whose lines stand still, so every moving frame the bake
 * writes is the same picture.
 */
export const STROKES_SPEC: GraphicSpec = Object.freeze<GraphicSpec>({
  data: Object.freeze({ template: 'counter' as const, value: '0', label: 'strokes' }),
  seconds: 1,
  beats: Object.freeze([]) as unknown as number[],
  place: Object.freeze({ auto: true as const, third: 'middle' as const }),
  seed: 1,
  version: 0
})

/**
 * The scale each stroke is drawn under: 1 when no width is under the
 * painter's floor on this frame (`strokeWidth`, `STROKE_MIN_PX` of a 1080
 * side), else the narrowest width over the floor. M19 sets that floor, so it
 * cannot be the floor that draws its narrowest line: a 1 px stroke would be
 * painted 2 px. Each stroke is laid out 1 / scale times as long and as wide
 * about its own centre (`itemOrigin`) and drawn under its item's transform at
 * the scale, which the painter applies about that centre, so on the frame it
 * is the line and the width asked for, through the same painter.
 */
export function strokesScale(widths: readonly number[], size: { width: number; height: number }): number {
  const floor = strokeWidth(0, size)
  const narrowest = Math.min(...widths)
  return narrowest >= floor ? 1 : narrowest / floor
}

/** The drawer of `widths`: in band i (`strokeBand`), a horizontal and a diagonal stroke `widths[i]` px wide, butt-capped, in the theme's blue, standing still. */
export function strokesDrawer(widths: readonly number[]): Drawer {
  return (_spec, _style, _clock, size) => {
    const scale = strokesScale(widths, size)
    const items: DrawItem[] = widths.flatMap((w, i) => {
      const band = strokeBand(i, w, size.width)
      return (['horizontal', 'diagonal'] as const).map((which): DrawItem => {
        const [a, b] = band[which]
        const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const far = (p: { x: number; y: number }): { x: number; y: number } => ({ x: c.x + (p.x - c.x) / scale, y: c.y + (p.y - c.y) / scale })
        const from = far(a)
        const to = far(b)
        return {
          kind: 'stroke',
          id: `stroke-${i}-${which}`,
          opacity: 1,
          d: `M ${from.x} ${from.y} L ${to.x} ${to.y}`,
          from: 0,
          to: 1,
          width: w / scale,
          color: BLUE,
          cap: 'butt',
          join: 'miter',
          ...(scale !== 1 ? { transform: { x: 0, y: 0, scale, rotate: 0 } } : {})
        }
      })
    })
    return { items }
  }
}

let strokesRun = 0

async function checkStrokes(options: NonNullable<GraphicCheckOptions['strokes']>, frames: Frames, summary: string[], notes: string[]): Promise<StrokesResult> {
  if (Array.isArray(options)) throw new Error("graphic check: strokes takes { widths }; the ['freehand'] form is phase 2's M10 (§6.11)")
  const widths = [...(options.widths ?? STROKES_WIDTHS)]
  const wrong = strokeWidthsError(widths)
  if (wrong) throw new Error(`graphic check: ${wrong}`)
  const { width, height } = STROKES_SIZE
  const size = { width, height }
  const fps = STROKES_FPS
  const style = resolveGraphicStyle('clean')
  const total = Math.max(1, Math.round(STROKES_SPEC.seconds * fps))
  const moving = graphicMovingFrames(STROKES_SPEC, style, fps, total)
  const drawer = strokesDrawer(widths)
  const scale = strokesScale(widths, size)

  // The painter's picture against the same lines drawn natively at lineWidth = width, alpha only: the scale must not
  // be what is measured (a colour channel of a pixel whose alpha is 0 or 1 can read 0 or 255 and means nothing).
  const [painted] = await graphicFrameCanvases(STROKES_SPEC, style, width, height, total, fps, [0], NO_TARGETS, drawer)
  const paintedPx = canvasPixels(painted)
  const native = canvas2d(width, height)
  native.ctx.strokeStyle = BLUE
  native.ctx.lineCap = 'butt'
  widths.forEach((w, i) => {
    const band = strokeBand(i, w, width)
    native.ctx.lineWidth = w
    for (const [a, b] of [band.horizontal, band.diagonal]) {
      native.ctx.beginPath()
      native.ctx.moveTo(a.x, a.y)
      native.ctx.lineTo(b.x, b.y)
      native.ctx.stroke()
    }
  })
  const nativePx = pixels(native.ctx)

  // The bake: the canvas route (boxAllowed false), so each PNG is the whole frame and the overlay sits at 0,0.
  const id = `graphic-check-strokes-${++strokesRun}`
  const t0 = performance.now()
  const { value, writes } = await recordingWrites(
    'writeTitleFrame',
    () => bakeGraphicSequence(STROKES_SPEC, style, id, width, height, total, fps, NO_TARGETS, false, drawer),
    id
  )
  const wallMs = performance.now() - t0
  if (!value) throw new Error('graphic check: the strokes\' bake answered nothing')
  const bytes = await bakedBytes(value, writes)
  const folder = folderOf(value.pattern)
  let equal = 0
  let png: string | null = null
  let lines: ReturnType<typeof strokeLines> = []
  if (bytes) {
    const firstBytes = bytes.bytes.get(0)!
    for (const [, b] of bytes.bytes) if (sameBytes(b, firstBytes)) equal++
    lines = strokeLines(await decodePng(firstBytes, width, height), width, height)
    png = await blobToDataUrl(new Blob([firstBytes], { type: 'image/png' }))
    frames.add(`strokes: the bake's first PNG, widths ${widths.join(', ')} px from the top`, png)
  } else {
    notes.push(`strokes: the bake's PNGs could not be read (neither the writes nor ${value.pattern}); the lines were not read back.`)
  }

  const rows: StrokesWidthRow[] = widths.map((w, i) => {
    const band = strokeBand(i, w, width)
    const inBand = lines.filter((l) => l.box.y >= band.box.y && l.box.y + l.box.height <= band.box.y + band.box.height)
    return {
      width: w,
      floored: strokeWidth(w, size),
      read: inBand.map((l) => ({ width: l.width, slope: l.slope, centre: l.centre.length })),
      againstNative: alphaAgainst(paintedPx, nativePx, width, band.box)
    }
  })
  for (const r of rows) {
    summary.push(
      `strokes ${r.width} px (the painter's floor alone would draw ${r.floored}): read from the PNG ${r.read.length ? r.read.map((l) => `${l.width.toFixed(3)} px at slope ${l.slope.toFixed(3)}, ${l.centre} centre pixels`).join('; ') : 'nothing'}` +
        `; the painter against a native lineWidth ${r.width}: alpha max ${r.againstNative.max}, coverage ${r.againstNative.coverage.map((c) => c.toFixed(2)).join(' and ')}`
    )
  }
  summary.push(
    `strokes: ${value.frames} PNGs of ${moving} moving frames, ${equal} byte-equal to the first, at ${width}x${height} (canvas route, wall ${ms(wallMs)} ms), drawn under scale ${scale.toFixed(4)}; ` +
      (folder
        ? `folder ${folder}: FORGE_GRAPHIC_FRAMES="${folder}" npx vitest run tests/integration/graphic.int.test.ts reads each line's centre-line U and V after the plan's format=yuva420p overlay against the PNG's own (M19, bar ${M19_BAR.chromaLevels} levels)`
        : `no folder (${value.pattern}): the page wrote no file; the first PNG is in the result's strokes.png, which M19's read takes in a folder of its own as 00000.png`)
  )
  return {
    widths,
    scale,
    frames: { moving, baked: value.frames, equal },
    rows,
    pattern: value.pattern,
    folder,
    png,
    bytesFrom: bytes ? bytes.from : 'none',
    note:
      'M19\'s PNGs (§6.15): STROKES_SPEC through strokesDrawer, one band per width (strokeBand: a horizontal stroke whose top edge sits on an even row, and a ' +
      'diagonal at slope 191/320), baked by bakeGraphicSequence on the canvas route into the app\'s title-frame folder. Each stroke is drawn under its own transform ' +
      'at strokesScale, so the painter\'s floor (STROKE_MIN_PX, the value M19 sets) does not widen the narrowest; againstNative says whether that changed the picture. ' +
      'The overlay and the chroma read are node\'s: graphic.int\'s M19 case over FORGE_GRAPHIC_FRAMES, on the Mac and the Surface, yours.'
  }
}

/* -------------------------------------------------- phase 2: the templates */

/**
 * The 27 drawing fixtures (§6.2, §6.10), `tests/fixtures/graphics/specs.json`,
 * read through Vite's `?raw` as the census reads its rows (census.ts): the
 * page has no file system, and the file is the one the node tests read, so
 * the page draws exactly what they hold.
 */
export const TEMPLATE_FIXTURES: readonly TemplateFixture[] = Object.freeze(parseTemplateFixtures(specsText))

/** The templates a drawer draws (`DRAWERS`' rows): the ids `templates` reads; any other is named, never skipped. */
export const DRAWN_TEMPLATES: readonly string[] = Object.freeze(Object.keys(DRAWERS))

export const TEMPLATES_FPS = 30
export const TEMPLATES_SIZE: { readonly width: number; readonly height: number } = Object.freeze({ width: 1080, height: 1920 })

export interface TemplateFrames {
  /** The clip's frames: `seconds` at the rate. */
  total: number
  /** `graphicMovingFrames`: the frames the bake draws. */
  moving: number
  /** The first beat's frame (`beatFrame`), within the clip. */
  beat: number
  lastMoving: number
  /** The clip's last frame, held by `tpad` in the export. */
  heldEnd: number
  /** Every frame the check reads, ascending, once each: 0, the beat, the last moving frame and the end. */
  read: number[]
}

/** §6.11's frames of a template case: 0, a beat (the first), the last moving frame and the held end. */
export function templateFrames(spec: GraphicSpec, style: GraphicStyle, fps: number): TemplateFrames {
  const total = Math.max(1, Math.round(spec.seconds * fps))
  const moving = graphicMovingFrames(spec, style, fps, total)
  const beats = spec.beats.filter((b) => Number.isFinite(b))
  const beat = Math.min(total - 1, beatFrame(beats.length > 0 ? Math.min(...beats) : 0, fps))
  const lastMoving = Math.max(0, moving - 1)
  const heldEnd = total - 1
  const read = [...new Set([0, beat, lastMoving, heldEnd])].sort((a, b) => a - b)
  return { total, moving, beat, lastMoving, heldEnd, read }
}

/** A template case's reading against the preview's frames: frame 0 against the beat and against the last moving frame (null where there is no such frame after 0). */
export function startReadings(
  layout: Pick<TemplateFrames, 'beat' | 'moving' | 'lastMoving'>,
  at: (frame: number) => Uint8ClampedArray,
  width: number
): Pick<TemplateReading, 'startAgainstBeat' | 'startAgainstEnd'> {
  return {
    startAgainstBeat: layout.beat > 0 && layout.beat < layout.moving ? diffRgba(at(0), at(layout.beat), width) : null,
    startAgainstEnd: layout.lastMoving > 0 ? diffRgba(at(0), at(layout.lastMoving), width) : null
  }
}

export interface TemplateCaseResult extends Omit<PrimitiveCaseResult, 'name' | 'reading' | 'verdict'> {
  /** The fixture's id, shape, template and language (specs.json). */
  id: string
  shape: string
  template: string
  language: string
  beat: number
  reading: TemplateReading
  verdict: TemplateVerdict
}

export interface TemplatesResult {
  /** The ids asked for, as given. */
  asked: string[]
  fps: number
  width: number
  height: number
  cases: TemplateCaseResult[]
  /** Per shape and per template: PASS only when it had a case and every case of it passed. A template with no fixture, and an id no drawer draws, is false in byTemplate. */
  byShape: Record<string, boolean>
  byTemplate: Record<string, boolean>
  /** Asked for, and not a template any drawer draws; and drawn, with no fixture in specs.json. Named, never skipped. */
  unknown: string[]
  noSpec: string[]
  catalog: string
  conditions: RunConditions
  note: string
}

let templatesRun = 0

/** The ids a `templates` option names: a list, or a throw saying what it takes. */
function templateIds(asked: unknown): string[] {
  if (!Array.isArray(asked)) throw new Error(`graphic check: templates takes a list of template ids (§6.11), of ${DRAWN_TEMPLATES.join(', ')}`)
  return asked.map((id) => String(id))
}

/**
 * One specs.json fixture read as the `templates` row reads it (`readGraphicCase`
 * judged by `templateVerdict`), at `size`: the `templates` option's 9:16 case,
 * and the `parity` option's phase-3 half's 16:9 one (3D templates piece 3).
 * `run` names the bakes' clip ids apart.
 */
async function readTemplateFixture(
  f: TemplateFixture,
  style: GraphicStyle,
  fps: number,
  size: { width: number; height: number },
  run: string,
  frames: Frames,
  notes: string[]
): Promise<{ layout: TemplateFrames; read: Omit<CaseRead, 'at'>; reading: TemplateReading; verdict: TemplateVerdict }> {
  const layout = templateFrames(f.spec, style, fps)
  const targets = fixtureTargets(f.spec, size)
  const { at, ...read } = await readGraphicCase(
    {
      label: `templates ${f.id}`,
      liveId: `graphic-check-template-${f.id}`,
      bakeId: (route) => `graphic-check-templates-${run}-${f.id}-${route}`,
      spec: f.spec,
      style,
      layout,
      fps,
      size,
      targetsAt: () => targets
    },
    frames,
    notes
  )
  const reading: TemplateReading = { ...read.reading, ...startReadings(layout, at, size.width), total: layout.total }
  return { layout, read, reading, verdict: templateVerdict(reading) }
}

async function checkTemplates(option: GraphicTemplateId[], frames: Frames, summary: string[], notes: string[]): Promise<TemplatesResult> {
  const asked = templateIds(option)
  const style = resolveGraphicStyle('clean')
  const fps = TEMPLATES_FPS
  const size = { width: TEMPLATES_SIZE.width, height: TEMPLATES_SIZE.height }
  const { cases: fixtures, unknown, noSpec } = templateCasesFor(asked, TEMPLATE_FIXTURES, DRAWN_TEMPLATES)
  const catalog = await catalogSettled()
  const conditionsAt = summary.length
  summary.push('')
  const before = await pageConditions()
  const toBlob2x2 = await toBlobFloor()
  const run = ++templatesRun

  const cases: TemplateCaseResult[] = []
  for (const f of fixtures) {
    const { layout, read, reading, verdict } = await readTemplateFixture(f, style, fps, size, `${run}`, frames, notes)
    cases.push({ id: f.id, shape: f.shape, template: f.spec.data.template, language: f.language, beat: layout.beat, ...read, reading, verdict })
    const failed = (Object.keys(verdict) as (keyof TemplateVerdict)[]).filter((k) => k !== 'pass' && !verdict[k])
    const worst = (list: PixelDiff[]): string => (list.length ? `mean ${Math.max(...list.map((d) => d.mean)).toFixed(3)}, max ${Math.max(...list.map((d) => d.max))}` : 'not read')
    summary.push(
      `templates ${f.id}: ${verdict.pass ? 'PASS' : `FAIL (${failed.join(', ')})`}; frames ${layout.read.join(', ')} of ${layout.total} (${layout.moving} moving, the beat at ${layout.beat})` +
        `; frame 0 against the beat ${reading.startAgainstBeat ? describeDiff(reading.startAgainstBeat) : 'not read'}, against the last moving ${reading.startAgainstEnd ? describeDiff(reading.startAgainstEnd) : 'not read'}` +
        `; last moving against the held end ${describeDiff(reading.heldAgainstLast)}` +
        `; alpha outside graphicBox max ${Math.max(0, ...reading.outside.map((o) => o.max))}; drawn twice max ${Math.max(0, ...reading.drawnTwice.map((d) => d.max))}; baked twice ${reading.bakedTwice.equal} of ${reading.bakedTwice.of} PNGs byte-equal` +
        `; over the ink, the box route's PNG against the preview ${worst(reading.bakeAgainstPreview)}, the canvas route's ${worst(reading.canvasAgainstPreview)}; the live Preview max ${Math.max(0, ...reading.live.map((d) => d.max))}` +
        `; box ${read.bakeBox ? `${read.bakeBox.width}x${read.bakeBox.height} at ${read.bakeBox.x},${read.bakeBox.y}` : 'none'}; paint mean ${ms(read.drawMs.mean)}, p95 ${ms(read.drawMs.p95)} ms` +
        `; bake ${read.encodeMsPerFrame ? `p50 ${ms(read.encodeMsPerFrame.p50)}, p95 ${ms(read.encodeMsPerFrame.p95)} ms/frame` : `${ms(read.bakeWallMs / Math.max(1, layout.moving))} ms/frame by its wall`} (box route)` +
        `, ${read.canvasEncodeMsPerFrame ? `p50 ${ms(read.canvasEncodeMsPerFrame.p50)}, p95 ${ms(read.canvasEncodeMsPerFrame.p95)} ms/frame` : `${ms(read.canvasWallMs / Math.max(1, layout.moving))} ms/frame by its wall`} (canvas route); PNGs read from ${read.bytesFrom}`
    )
  }

  const byShape = tallyBy(cases, (c) => c.shape, (c) => c.verdict.pass)
  const byTemplate = tallyBy(cases, (c) => c.template, (c) => c.verdict.pass)
  for (const id of noSpec) byTemplate[id] = false
  // An id no drawer draws is FAIL on the same line, so the line carries the whole verdict.
  for (const id of unknown) byTemplate[id] = false
  const verdicts = (r: Record<string, boolean>): string => Object.entries(r).map(([k, v]) => `${k} ${v ? 'PASS' : 'FAIL'}`).join(', ')
  if (cases.length > 0) summary.push(`templates by shape: ${verdicts(byShape)}`)
  if (Object.keys(byTemplate).length > 0) summary.push(`templates by template: ${verdicts(byTemplate)}`)
  if (unknown.length > 0) notes.push(`templates: NOT READ, no drawer draws ${unknown.map((id) => JSON.stringify(id)).join(', ')} (the drawn templates are ${DRAWN_TEMPLATES.join(', ')}).`)
  if (noSpec.length > 0) notes.push(`templates: NOT READ, no fixture in specs.json for ${noSpec.join(', ')}: FAIL, since nothing was read.`)
  if (asked.length === 0) notes.push(`templates: no template named; name some of ${DRAWN_TEMPLATES.join(', ')}.`)

  const after = await pageConditions()
  const conditions: RunConditions = { before, after, toBlob2x2, throttled: throttledPage(before) || throttledPage(after) }
  summary[conditionsAt] = reportConditions('templates', conditions, summary, notes) + `; ${catalog}`
  const m13 = m13Line(cases.map((c) => ({ name: c.id, patterns: c.patterns, canvasPattern: c.canvasPattern })))
  if (m13) summary.push(m13.replace(/^primitives M13/, 'templates M13'))
  return {
    asked,
    fps,
    width: size.width,
    height: size.height,
    cases,
    byShape,
    byTemplate,
    unknown,
    noSpec,
    catalog,
    conditions,
    note:
      'Each case is a specs.json fixture of a template asked for, through its own drawer (DRAWERS), under clean at 1080x1920 and 30 fps, a callout\'s subject its fixture box as if the footage filled the frame (fixtureTargets). ' +
      'It is read as primitives reads a case (readGraphicCase): the preview drawn twice, the live Preview, graphicBox and the alpha outside it, the paint timed, the box route baked twice and the canvas route once, every PNG decoded against the preview over the ink. ' +
      'The bar is TEMPLATES_BAR (§6.12\'s phase 2 exit, "preview = export within 1/255"): frame 0 differs from the first beat\'s frame and from the last moving frame, the last moving frame equals the held end (mean 0), no alpha outside the box, the same spec twice identical, both routes within 1 level over the ink; ' +
      'beside it, as for primitives, the live Preview equal, the box even and the bake\'s, and each bake writing exactly the moving frames. A part with nothing read passes nothing; a template with no fixture and an id no drawer draws are each FAIL and named. ' +
      'Yours: the run on the Mac and the Surface in the development app (§6.12).'
  }
}

/* ------------------------------- §9: parity's phase-3 half over the named templates */

export interface ParityTemplatesResult {
  /** The ids asked for, as given; those read in depth; those asked with no depth, no fixture or no drawer, named. */
  asked: string[]
  depth: string[]
  notDepth: string[]
  noSpec: string[]
  unknown: string[]
  /** The flat preview against the export, per fixture and shape (`TEMPLATES_BAR`). */
  flat: FlatParityRow[]
  /** Each fixture at each shape with its four depths. */
  cases: DepthTemplateCase[]
  byTemplate: Record<string, boolean>
  verdict: { pass: boolean; failures: string[] }
  /** `verdict.pass`, for the session's one look. */
  ok: boolean
  ms: number
  /** The page before and after this half: a hidden or throttled page does not change its pixel figures, but stretches `ms`. */
  conditions: { before: PageConditions; after: PageConditions; throttled: boolean }
  note: string
}

let parityTemplatesRun = 0

/** The `templates` row's worst mean over either bake route against the preview (levels), from its reading. */
const worstBakeMean = (r: TemplateReading): number => Math.max(0, ...[...r.bakeAgainstPreview, ...r.canvasAgainstPreview].map((d) => d.mean))

async function checkParityTemplates(option: GraphicTemplateId[], templates: TemplatesResult, frames: Frames, summary: string[], notes: string[]): Promise<ParityTemplatesResult> {
  const began = performance.now()
  const conditionsBefore = await pageConditions()
  const asked = templateIds(option)
  const { cases: fixtures, unknown, noSpec } = templateCasesFor(asked, TEMPLATE_FIXTURES, DRAWN_TEMPLATES)
  const named = [...new Set(asked)].filter((id) => !unknown.includes(id) && !noSpec.includes(id))
  const depth = named.filter(isDepthTemplate)
  const notDepth = named.filter((id) => !isDepthTemplate(id))
  const ours = fixtures.filter((f) => depth.includes(f.spec.data.template))

  // Flat, 9:16: the templates row's own cases. 16:9: read here at the export's 1920×1080, as that row reads.
  const style = resolveGraphicStyle('clean')
  const run = `${++parityTemplatesRun}-wide`
  const flat: FlatParityRow[] = []
  for (const f of ours) {
    const tall = templates.cases.find((c) => c.id === f.id)
    if (tall) {
      const failed = (Object.keys(tall.verdict) as (keyof TemplateVerdict)[]).filter((k) => k !== 'pass' && !tall.verdict[k])
      flat.push({ fixture: f.id, template: f.spec.data.template, shape: '9:16', width: templates.width, height: templates.height, pass: tall.verdict.pass, failed, worstMean: worstBakeMean(tall.reading) })
    }
    const { reading, verdict } = await readTemplateFixture(f, style, TEMPLATES_FPS, FLAT_PARITY_WIDE, `parity-${run}`, frames, notes)
    const failed = (Object.keys(verdict) as (keyof TemplateVerdict)[]).filter((k) => k !== 'pass' && !verdict[k])
    flat.push({ fixture: f.id, template: f.spec.data.template, shape: '16:9', width: FLAT_PARITY_WIDE.width, height: FLAT_PARITY_WIDE.height, pass: verdict.pass, failed, worstMean: worstBakeMean(reading) })
  }
  for (const row of flat) summary.push(`parity templates ${row.fixture} flat at ${row.shape} (${row.width}x${row.height}): preview against export ${row.pass ? 'PASS' : `FAIL (${row.failed.join(', ')})`}, worst mean ${row.worstMean.toFixed(3)} levels`)

  const cases = ours.length > 0 ? await checkDepthTemplates(ours, frames, summary) : []
  const verdict = depthTemplatesVerdict({ depth, notDepth, noSpec, unknown }, flat, cases, WEBGL_MISSING_NOTE)
  const verdicts = Object.entries(verdict.byTemplate).map(([k, v]) => `${k} ${v ? 'PASS' : 'FAIL'}`).join(', ')
  const conditionsAfter = await pageConditions()
  const conditions = { before: conditionsBefore, after: conditionsAfter, throttled: throttledPage(conditionsBefore) || throttledPage(conditionsAfter) }
  const ms = Math.round(performance.now() - began)
  summary.push(`parity templates: ${ms} ms, the page ${conditions.throttled ? 'THROTTLED (hidden, or animation frames slow), so the time is the throttle\'s; the figures stand' : 'visible and not throttled'}`)
  summary.push(`parity templates by template: ${verdicts}`)
  summary.push(`parity templates verdict: ${verdict.pass ? 'PASS' : `FAIL: ${verdict.failures.join('; ')}`}`)
  if (!verdict.pass) notes.push(...verdict.failures.map((f) => `parity templates: ${f}`))
  return {
    asked,
    depth,
    notDepth,
    noSpec,
    unknown,
    flat,
    cases,
    byTemplate: verdict.byTemplate,
    verdict: { pass: verdict.pass, failures: verdict.failures },
    ok: verdict.pass,
    ms,
    conditions,
    note:
      'Parity\'s phase-3 half over the named templates (docs/CLIPS.md §9, "Measure in the harness"; the 3D templates\' piece 3), under clean. ' +
      'Flat: the preview against the export at 9:16 is the templates row\'s own case (1080x1920), at 16:9 the same reading at 1920x1080 (TEMPLATES_BAR, within 1/255). ' +
      'Depth, at 540x960 and 960x540 for each of tilt, parallax, dolly and focus: the last moving frame\'s camera exactly flat, a frame off flat and not all, none from the last beat on, on the first frame with ink at least half of the move still to make, every text item of every moving frame the flat twin\'s, the settled list the twin\'s and inked; ' +
      'the settled frame through paintDrawList3d against the twin by painter A max 0; the first inked frame at least DEPTH_BAR.firstMinMax from the twin; ' +
      'WebGL pretended missing: createCompositor null, the one note, the first inked frame (off flat) painter A\'s own picture and inked, the settled one the twin\'s (max 0), and the Preview marking its clip drawn flat at that frame. ' +
      'No hero is read: these templates are never a hero.'
  }
}

/* ---------------------------------------- phase 2: the Indic render check over the templates */

/** Where the page hands the templates' whole-drawn Indic sheet back for: beside phase 1's and graphic.int's libass sheets. */
export const INDIC_TEMPLATES_SHEET = 'tests/output/graphic/indic-paint/templates.png'

const INDIC_TEXT = /[ऀ-ॿఀ-౿]/

/** Every text item of a list, inside groups too, in paint order. */
export function textItemsOf(items: readonly DrawItem[]): TextItem[] {
  return items.flatMap((item) => (item.kind === 'text' ? [item] : item.kind === 'group' ? textItemsOf(item.children) : []))
}

/** The Hindi and Telugu text items of a fixture's settled frame (its last moving frame), each by its id: what the Indic reading reads. */
export function indicItemsOf(list: { items: DrawItem[] }): TextItem[] {
  return textItemsOf(list.items).filter((item) => INDIC_TEXT.test(item.text))
}

export interface IndicTemplateRow extends IndicPaintRow {
  fixture: string
  template: string
  language: string
  /** The text item's id in the template's list. */
  item: string
  /** `indicItemPass`: equal to drawTextOnto, a shaped item apart from its per-code-point drawing, every conjunct narrower, an i-matra first. */
  pass: boolean
}

export interface IndicTemplatesResult {
  asked: string[]
  rows: IndicTemplateRow[]
  /** Per fixture: PASS only when it had a Hindi or Telugu item and every one passed. */
  byFixture: Record<string, boolean>
  unknown: string[]
  noSpec: string[]
  /** Asked for, with fixtures, none of them in Hindi or Telugu. */
  noIndic: string[]
  /** The whole-drawn items for the eye check; the page has no file system, so it is handed back. */
  sheet: { path: string; png: string } | null
  note: string
}

/** Above and below a template item on the canvas it is read on. */
const INDIC_ITEM_PAD = 60

async function checkIndicTemplates(option: GraphicTemplateId[], frames: Frames, summary: string[]): Promise<IndicTemplatesResult> {
  const asked = templateIds(option)
  const style = resolveGraphicStyle('clean')
  const fps = TEMPLATES_FPS
  const size = { width: TEMPLATES_SIZE.width, height: TEMPLATES_SIZE.height }
  const { cases: indicCases, unknown, noSpec, noIndic } = indicTemplateCases(asked, TEMPLATE_FIXTURES, DRAWN_TEMPLATES)
  const rows: IndicTemplateRow[] = []
  const pictures: HTMLCanvasElement[] = []
  for (const f of indicCases) {
    const layout = templateFrames(f.spec, style, fps)
    const targets = fixtureTargets(f.spec, size)
    const listWith = (measure: TextMeasure): TextItem[] => indicItemsOf(drawListAt(f.spec, style, layout.lastMoving, fps, size, measure, targets))
    for (const first of listWith(graphicMeasure())) {
      // The item as the template's drawer gives it at rest (built again after the faces land, as a bake builds its lists),
      // drawn alone at its own x and size, at full opacity and untransformed, on a band as tall as it with a pad.
      const height = Math.ceil(first.box.height) + 2 * INDIC_ITEM_PAD
      const build = (measure: TextMeasure, text?: string): TextItem => {
        const item = listWith(measure).find((i) => i.id === first.id) ?? first
        const placed: TextItem = { ...item, opacity: 1, transform: undefined, box: { ...item.box, y: INDIC_ITEM_PAD } }
        return text === undefined ? placed : { ...placed, text }
      }
      const { row, whole, area } = await readIndicItem(build, style, size.width, height)
      const pass = indicItemPass({ text: row.cluster, equal: row.equal, differs: row.differs, narrower: row.narrower, matraFirst: row.matraFirst })
      rows.push({ ...row, fixture: f.id, template: f.spec.data.template, language: f.language, item: first.id, pass })
      pictures.push(crop(whole, padRect(area, 6, size.width, height)))
    }
  }
  const byFixture = tallyBy(rows, (r) => r.fixture, (r) => r.pass)
  for (const f of indicCases) if (!(f.id in byFixture)) byFixture[f.id] = false
  for (const r of rows) {
    summary.push(
      `Indic templates ${r.fixture} ${r.item} "${r.cluster}" (${r.face}, ${r.faceState}): ${r.pass ? 'PASS' : 'FAIL'}; through paintDrawList2d against drawTextOnto ${describeDiff(r.paintAgainstDirect)}${r.equal ? ' (equal)' : ' (NOT EQUAL)'}` +
        `; whole against per code point ${r.differs ? 'differ' : 'do not differ'} (mean ${r.wholeAgainstSplit.mean.toFixed(3)} over the ink${shapedText(r.cluster) ? '' : '; no mark, so not required to differ'})` +
        (r.conjunct ? `; ${describeConjuncts(r.conjuncts)}` : '') +
        (r.matraFirst === null ? '' : `; i-matra ${r.matraFirst ? 'first' : 'NOT first'} (shift ${r.consonantShift} px)`)
    )
  }
  if (Object.keys(byFixture).length > 0) summary.push(`Indic templates by fixture: ${Object.entries(byFixture).map(([k, v]) => `${k} ${v ? 'PASS' : 'FAIL'}`).join(', ')}`)
  if (unknown.length > 0) summary.push(`Indic templates: NOT READ, no drawer draws ${unknown.map((id) => JSON.stringify(id)).join(', ')}`)
  if (noSpec.length > 0) summary.push(`Indic templates: NOT READ, no fixture in specs.json for ${noSpec.join(', ')}`)
  if (noIndic.length > 0) summary.push(`Indic templates: NOT READ, no Hindi or Telugu fixture for ${noIndic.join(', ')}`)
  let sheetOut: { path: string; png: string } | null = null
  if (pictures.length > 0) {
    // One row per fixture's items would be ragged; the items in order, ten to a row.
    const perRow = 10
    const grid: HTMLCanvasElement[][] = []
    for (let i = 0; i < pictures.length; i += perRow) grid.push(pictures.slice(i, i + perRow))
    const cell = { width: 320, height: 120 }
    const png = sheet(grid, cell).toDataURL('image/png')
    frames.add('Indic phase 2: each Hindi and Telugu template item through paintDrawList2d, whole', png)
    sheetOut = { path: INDIC_TEMPLATES_SHEET, png }
    summary.push(`Indic templates sheet: save result.indic.templates.sheet.png as ${INDIC_TEMPLATES_SHEET}, beside the phase-1 sheet and graphic.int's indic-libass sheets, for the eye check (after a graphic.int run, which clears tests/output/graphic/)`)
  }
  return {
    asked,
    rows,
    byFixture,
    unknown,
    noSpec,
    noIndic,
    sheet: sheetOut,
    note:
      'Phase 2\'s Indic render check (§6.11): every Hindi and Telugu fixture of the templates asked for, through the template\'s own drawer at its last moving frame (clean, 1080x1920, 30 fps); each text item ' +
      'with Devanagari or Telugu in it drawn alone at its own x, size and look, at full opacity and untransformed, by readIndicItem, the reader phase 1\'s clusters go through: through paintDrawList2d against one ' +
      'drawTextOnto call (equal), whole against one item per code point (differ, where the item carries a mark), each conjunct (conjunctsOf; a word-final virama makes none) measured alone narrower than its letters\' sum, an i-matra first; the face each item drew in and its state recorded. ' +
      'The whole-drawn sheet is the eye check\'s, beside the libass sheets. The plan\'s mutation (a per-code-point painter) makes every shaped item equal to its per-code-point drawing.'
  }
}

/* ------------------------------------------------ phase 2: the blind ratings */

/** A rating's key, for the file §6.10 names (`keyPath`): which render each letter was. Returned, never shown or printed. */
export interface BlindKey {
  option: 'curves' | 'look'
  date: string
  clipId: string
  template: string
  letters: Record<string, string>
}

export interface CurvesResult {
  clipId: string
  /** A plain line when the clip was refused (none of that id, or not a graphic clip); then nothing else was drawn. */
  refused: string | null
  template: string | null
  fps: number
  total: number
  /** The letters on the page, A first. */
  letters: string[]
  /** For `keyPath('curves', date)`: save it with `saveKeyLine`'s route before you watch. */
  key: BlindKey | null
  howToSave: string
  note: string
}

/** `saveKeyLine` names `BLIND_KEY_FIELD`'s field of each result: held to the two types here, so a renamed field fails the typecheck. */
const _blindKeyFields: { readonly curves: keyof CurvesResult; readonly look: keyof LookResult } = BLIND_KEY_FIELD
void _blindKeyFields

export interface LookResult {
  clips: { clipId: string; template: string; letters: string[] }[]
  /** One per clip rendered, in the clips' order. */
  keys: BlindKey[]
  refused: string[]
  questions: readonly string[]
  howToSave: string
  note: string
}

/** A render on the blind page: its letter, and its picture at a frame (the Preview's own canvas, `graphicPreviewCanvas`). */
interface BlindPlayer {
  letter: string
  liveId: string
  total: number
  fps: number
  width: number
  height: number
  draw: (frame: number) => HTMLCanvasElement | null
}

interface BlindShown {
  page: BlindPage
  rows: BlindPlayer[][]
}

/** A style under another curve, and nothing else changed: §6.10's "one variable at a time" (the durations are the template's, the beats the clip's). */
export function curveStyle(base: GraphicStyle, ease: MotionEase): GraphicStyle {
  const style: GraphicStyle = { ...base, palette: { ...base.palette }, motion: { ...base.motion, ease } }
  if (base.glow) style.glow = { ...base.glow }
  return style
}

/** The look rating's style for a variant (`LOOK_VARIANTS`): the preset as it stands, no project override, `clean` with the dim on through the `dim` override. */
export function lookStyle(variant: (typeof LOOK_VARIANTS)[number]): GraphicStyle {
  return resolveGraphicStyle(variant.styleId, variant.overrides)
}

let blindRun = 0

/** The players of one graphic clip of the open project under each style, in letter order, after each style's faces have landed. */
async function blindPlayers(
  project: Project,
  clip: Clip & { graphic: GraphicSpec },
  lettered: Lettered<string>,
  styleOf: (name: string) => GraphicStyle
): Promise<BlindPlayer[]> {
  const spec = clip.graphic
  const { width, height } = project.settings
  const total = framesAt(clip.duration, project.settings.fps)
  // The subject at the clip's first frame, as the store's bake and the Preview take it (graphics/targets.ts).
  const targets = graphicTargetsAt(project, clip, spec, clip.start, { width, height })
  const run = ++blindRun
  const players: BlindPlayer[] = []
  for (const [letter, name] of Object.entries(lettered.key).sort(([a], [b]) => a.localeCompare(b))) {
    const style = styleOf(name)
    const moving = graphicMovingFrames(spec, style, BLIND_FPS, total)
    // The faces land before the page plays it: graphicFrameCanvases awaits them, as the bake does.
    await graphicFrameCanvases(spec, style, width, height, total, BLIND_FPS, [Math.max(0, moving - 1)], () => targets)
    const liveId = `graphic-check-blind-${run}-${letter}`
    players.push({
      letter,
      liveId,
      total,
      fps: BLIND_FPS,
      width,
      height,
      draw: (frame) => graphicPreviewCanvas(liveId, spec, style, width, height, { frame, total, fps: BLIND_FPS }, targets)
    })
  }
  return players
}

const clipLabel = (clip: Clip & { graphic: GraphicSpec }): string => `clip ${clip.id} (${clip.graphic.data.template})`

async function checkCurves(option: NonNullable<GraphicCheckOptions['curves']>, date: string, summary: string[], notes: string[], shown: BlindShown[]): Promise<CurvesResult> {
  const wrong = curvesError(option)
  if (wrong) throw new Error(`graphic check: ${wrong}`)
  const howToSave = saveKeyLine('curves', date)
  const note =
    'M14 (§6.10): the named graphic clip of the open project, its spec, beats and durations as they are, under each named curve as its style\'s motion.ease (curveStyle: nothing else changed), ' +
    'at 30 fps through the Preview\'s own canvas, looped on the page beside its letter. The letters are shuffled per run (letterBlind, Math.random); the key is result.curves.key only.'
  const project = useEditor.getState().project
  const got = graphicClipOf(project, option.clipId)
  if ('refused' in got) {
    notes.push(`curves: ${got.refused}`)
    return { clipId: option.clipId, refused: got.refused, template: null, fps: BLIND_FPS, total: 0, letters: [], key: null, howToSave, note }
  }
  const { clip } = got
  const lettered = letterBlind(option.names, Math.random)
  const base = graphicStyleOf(project, clip.graphic)
  const players = await blindPlayers(project, clip, lettered, (name) => curveStyle(base, name as MotionEase))
  const page = blindPage(`M14, curves blind: ${clipLabel(clip)}, ${option.names.length} renders at 30 fps`, [{ label: clipLabel(clip), lettered }], CURVE_QUESTIONS, howToSave)
  shown.push({ page, rows: [players] })
  summary.push(...blindLines(page))
  return {
    clipId: clip.id,
    refused: null,
    template: clip.graphic.data.template,
    fps: BLIND_FPS,
    total: framesAt(clip.duration, project.settings.fps),
    letters: page.rows[0].letters,
    key: { option: 'curves', date, clipId: clip.id, template: clip.graphic.data.template, letters: { ...lettered.key } },
    howToSave,
    note
  }
}

async function checkLook(option: NonNullable<GraphicCheckOptions['look']>, date: string, summary: string[], notes: string[], shown: BlindShown[]): Promise<LookResult> {
  const wrong = lookError(option)
  if (wrong) throw new Error(`graphic check: ${wrong}`)
  const howToSave = saveKeyLine('look', date)
  const project = useEditor.getState().project
  const refused: string[] = []
  const clips: LookResult['clips'] = []
  const keys: BlindKey[] = []
  const rows: { label: string; lettered: Lettered<string> }[] = []
  const players: BlindPlayer[][] = []
  for (const clipId of option.clipIds) {
    const got = graphicClipOf(project, clipId)
    if ('refused' in got) {
      refused.push(got.refused)
      notes.push(`look: ${got.refused}`)
      continue
    }
    const { clip } = got
    const lettered = letterBlind(LOOK_VARIANTS.map((v) => v.name), Math.random)
    players.push(await blindPlayers(project, clip, lettered, (name) => lookStyle(LOOK_VARIANTS.find((v) => v.name === name)!)))
    rows.push({ label: clipLabel(clip), lettered })
    keys.push({ option: 'look', date, clipId: clip.id, template: clip.graphic.data.template, letters: { ...lettered.key } })
  }
  const page = blindPage(`The look rating, blind: ${rows.length} graphic clips, ${LOOK_VARIANTS.length} renders each at 30 fps`, rows, LOOK_QUESTIONS, howToSave)
  page.rows.forEach((r, i) => clips.push({ clipId: keys[i].clipId, template: keys[i].template, letters: r.letters }))
  if (rows.length > 0) {
    shown.push({ page, rows: players })
    summary.push(...blindLines(page))
  }
  if (rows.length < LOOK_MIN_CLIPS) notes.push(`look: ${rows.length} graphic clips rendered; the rating wants at least ${LOOK_MIN_CLIPS}, covering the eight templates, on three of your clips (§6.10).`)
  return {
    clips,
    keys,
    refused,
    questions: LOOK_QUESTIONS,
    howToSave,
    note:
      'The look rating (§6.10): each named graphic clip of the open project under clean, bold, editorial and energetic as the presets stand (no project override), and clean again with dim on, ' +
      'at 30 fps through the Preview\'s own canvas, looped on the page beside its letter, with the questions. Letters shuffled per clip (letterBlind, Math.random); the keys are result.look.keys only.'
  }
}

const BLIND_ID = 'forge-graphic-check-blind'
/** Blank frames between two loops of a render. */
const BLIND_PAUSE_FRAMES = 15
const BLIND_CELL_WIDTH = 200

/** The blind renders on the page, looping, beside their letters, with the questions and how to save the key: the page holds letters only. Replaced by each run. */
function showBlind(shown: readonly BlindShown[]): void {
  document.getElementById(BLIND_ID)?.remove()
  const panel = document.createElement('div')
  panel.id = BLIND_ID
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    left: '8px',
    width: 'min(1100px, calc(100vw - 16px))',
    maxHeight: 'calc(100vh - 16px)',
    overflow: 'auto',
    zIndex: '2147483647',
    background: NEAR_BLACK,
    color: CREAM,
    font: '13px system-ui, sans-serif',
    padding: '8px',
    border: `1px solid ${BLUE}`,
    borderRadius: '6px'
  })
  const all: { player: BlindPlayer; ctx: CanvasRenderingContext2D; w: number; h: number }[] = []
  const close = document.createElement('button')
  close.textContent = 'Close'
  close.onclick = () => panel.remove()
  panel.append(close)
  for (const { page, rows } of shown) {
    const heading = document.createElement('h3')
    heading.textContent = page.heading
    panel.append(heading)
    page.rows.forEach((row, i) => {
      const label = document.createElement('div')
      label.textContent = row.label
      Object.assign(label.style, { margin: '8px 0 4px', fontWeight: '600' })
      const grid = document.createElement('div')
      Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' })
      for (const player of rows[i]) {
        const figure = document.createElement('figure')
        Object.assign(figure.style, { margin: '0' })
        const canvas = document.createElement('canvas')
        const w = BLIND_CELL_WIDTH
        const h = Math.round((BLIND_CELL_WIDTH * player.height) / player.width)
        canvas.width = w
        canvas.height = h
        canvas.style.background = 'repeating-conic-gradient(#808080 0 25%, #b0b0b0 0 50%) 0 0 / 16px 16px'
        const caption = document.createElement('figcaption')
        caption.textContent = player.letter
        Object.assign(caption.style, { textAlign: 'center', fontSize: '18px', fontWeight: '700' })
        figure.append(canvas, caption)
        grid.append(figure)
        const ctx = canvas.getContext('2d')
        if (ctx) all.push({ player, ctx, w, h })
      }
      panel.append(label, grid)
    })
    const questions = document.createElement('ol')
    for (const q of page.questions) {
      const li = document.createElement('li')
      li.textContent = q
      questions.append(li)
    }
    const save = document.createElement('p')
    save.textContent = page.howToSave
    panel.append(questions, save)
  }
  document.body.append(panel)
  const started = performance.now()
  const tick = (): void => {
    if (!panel.isConnected) {
      for (const { player } of all) forgetGraphicPreview(player.liveId)
      return
    }
    const elapsed = performance.now() - started
    for (const { player, ctx, w, h } of all) {
      const frame = Math.floor((elapsed * player.fps) / 1000) % (player.total + BLIND_PAUSE_FRAMES)
      ctx.clearRect(0, 0, w, h)
      const picture = frame < player.total ? player.draw(frame) : null
      if (picture) ctx.drawImage(picture, 0, 0, w, h)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const SHEET_ID = 'forge-graphic-check-sheet'

/** The frames on the page, over everything, on a checkerboard so transparency shows. Replaced by each run. */
function showSheet(result: GraphicCheckResult): void {
  document.getElementById(SHEET_ID)?.remove()
  const panel = document.createElement('div')
  panel.id = SHEET_ID
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    right: '8px',
    width: 'min(760px, calc(100vw - 16px))',
    maxHeight: 'calc(100vh - 16px)',
    overflow: 'auto',
    zIndex: '2147483647',
    background: NEAR_BLACK,
    color: CREAM,
    font: '12px system-ui, sans-serif',
    padding: '8px',
    border: `1px solid ${BLUE}`,
    borderRadius: '6px'
  })
  const head = document.createElement('div')
  Object.assign(head.style, { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' })
  const title = document.createElement('strong')
  title.textContent = `Graphic check · ${result.frames.length} frames · ${result.date}`
  const close = document.createElement('button')
  close.textContent = 'Close'
  close.onclick = () => panel.remove()
  head.append(title, close)
  panel.append(head)
  const summary = document.createElement('pre')
  Object.assign(summary.style, { whiteSpace: 'pre-wrap', margin: '0 0 8px' })
  summary.textContent = [...result.summary, ...result.notes].join('\n')
  panel.append(summary)
  const grid = document.createElement('div')
  Object.assign(grid.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' })
  for (const frame of result.frames) {
    const figure = document.createElement('figure')
    Object.assign(figure.style, { margin: '0', maxWidth: '360px' })
    const img = document.createElement('img')
    img.src = frame.png
    img.alt = frame.label
    img.title = 'Click for its natural size; click again to shrink it'
    Object.assign(img.style, {
      display: 'block',
      maxWidth: '360px',
      maxHeight: '320px',
      cursor: 'zoom-in',
      background: 'repeating-conic-gradient(#808080 0 25%, #b0b0b0 0 50%) 0 0 / 16px 16px'
    })
    // The M22 sheet is 2200 px wide: shown at 360 it is too small for the eye check of a loose virama or matra.
    img.onclick = () => {
      const natural = img.style.maxWidth !== 'none'
      Object.assign(img.style, natural ? { maxWidth: 'none', maxHeight: 'none', cursor: 'zoom-out' } : { maxWidth: '360px', maxHeight: '320px', cursor: 'zoom-in' })
      Object.assign(figure.style, { maxWidth: natural ? 'none' : '360px', flexBasis: natural ? '100%' : 'auto', overflowX: natural ? 'auto' : 'visible' })
    }
    const caption = document.createElement('figcaption')
    caption.textContent = frame.label
    figure.append(img, caption)
    grid.append(figure)
  }
  panel.append(grid)
  document.body.append(panel)
}

/* ------------------------------------------------------------- the check */

export async function runGraphicCheck(options: GraphicCheckOptions = {}): Promise<GraphicCheckResult> {
  // An empty path is falsy, so its guard would run nothing and say nothing: refused here, plainly.
  if (options.screenCard === '') throw new Error("graphic check: screenCard: '' names no recording: pass true for the stand-in, or a recording's path in the development app")
  const frames = new Frames()
  const summary: string[] = []
  const notes: string[] = []
  const result: GraphicCheckResult = {
    userAgent: navigator.userAgent,
    page: location.href,
    date: new Date().toISOString(),
    summary,
    notes,
    frames: frames.list
  }
  await document.fonts.ready
  const asked = askedOptions(options)
  if (options.encode) result.encode = await checkEncode(options.encode, frames, summary, notes)
  if (options.segments) result.segments = checkSegments(frames, summary)
  if (options.blur) result.blur = await checkBlur(options.blur, frames, summary, notes)
  if (options.parity) result.parity = await checkParity(frames, summary)
  if (options.compositor) result.compositor = await checkCompositor(INDIC_CLUSTERS, frames, summary, notes)
  if (options.glow) result.glow = await checkGlow(options.glow, frames, summary, notes)
  if (options.focus) result.focus = await checkFocus(frames, summary, notes)
  if (options.depth) result.depth = await checkDepth(TEMPLATE_FIXTURES, frames, summary, notes)
  if (options.screenCard) result.screenCard = typeof options.screenCard === 'string' ? await checkScreenCardRecording(options.screenCard, frames, summary, notes) : await checkScreenCard(frames, summary, notes)
  if (options.readback) result.readback = await checkReadback(TEMPLATE_FIXTURES, options.readback, options.frames, frames, summary, notes)
  if (options.bake3d) result.bake3d = await checkBake3d(TEMPLATE_FIXTURES, frames, summary, notes)
  if (options.indic) {
    // Phase 0's bare drawTextOnto first, as it was measured, before phase 1's half loads the Noto faces.
    result.indic = checkIndic(frames, summary)
    result.indic.phase1 = await checkIndicPhase1(frames, summary)
    // Phase 2's half, after the sites (which want the faces unloaded), over the named templates' Hindi and Telugu fixtures.
    if (options.templates !== undefined) result.indic.templates = await checkIndicTemplates(options.templates, frames, summary)
  }
  if (options.primitives) result.primitives = await checkPrimitives(frames, summary, notes)
  if (options.pathLength) result.pathLength = checkPathLength(summary)
  if (options.strokes) result.strokes = await checkStrokes(options.strokes, frames, summary, notes)
  if (options.templates) {
    result.templates = await checkTemplates(options.templates, frames, summary, notes)
    // Parity's phase-3 half over the named templates (§9), when parity ran: after the templates row, whose 9:16 cases are its flat 9:16 reading.
    if (result.parity) result.parity.templates = await checkParityTemplates(options.templates, result.templates, frames, summary, notes)
  }
  const blind: BlindShown[] = []
  if (options.curves) result.curves = await checkCurves(options.curves, result.date, summary, notes, blind)
  if (options.look) result.look = await checkLook(options.look, result.date, summary, notes, blind)
  if (options.find) {
    if (!Array.isArray(options.find)) throw new Error(`graphic check: find takes a list of template ids, of ${HARNESS_STEP_SIX.join(', ')}`)
    result.find = checkFind(options.find, graphicMeasure(), summary, notes)
  }
  if (asked.length === 0) {
    notes.push(`No option was passed, so nothing ran: ${GRAPHIC_CHECK_OPTIONS.join(', ')} (docs/CLIPS.md §6.11).`)
  }
  if (frames.dropped > 0) notes.push(`${frames.dropped} more frames were drawn than a result carries (${MAX_FRAMES}).`)
  showSheet(result)
  if (blind.length > 0) showBlind(blind)
  return result
}

export function installGraphicCheck(): void {
  ;(window as unknown as { __forgeGraphicCheck: typeof runGraphicCheck }).__forgeGraphicCheck = runGraphicCheck
}
