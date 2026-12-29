import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type React from 'react'
import { X } from 'lucide-react'
import type { Clip, CropRect, MediaAsset, Project } from '@shared/timeline'
import {
  clipCoversFrame,
  clipEnd,
  framesToSeconds,
  sourceFrameFor,
  projectDuration
} from '@shared/timeline'
import { ASPECTS, useEditor } from '../store'
import { assetUrl, mediaUrl } from '../media'
import { CANNOT_PREVIEW, coversClip, unplayableKey, watchVideo, withoutCorsOnError } from '../previewPlayable'
import {
  previewAt,
  type TransitionDef,
  type TransitionPreview
} from '@shared/transitions/registry'
import { forgetWipe, wipedSource } from '../wipe'
import { PreviewMixer } from '../audioGraph'
import { publishLevels } from '../levels'
import { fadeGainAt, fadesWithNeighbours } from '@shared/render/audioFade'
import { audioRole, clampGain, clipLevelAt, isAudible, playsOwnSound } from '@shared/render/audibility'
import { NO_SCRUB, SCRUB_BURST_MS, leftToScrubBurst, scrubStep, type ScrubState } from '@shared/render/scrub'
import { motionSourceRect, moveAt } from '@shared/render/motion'
import { cropAt, type CropOnFrame } from '@shared/render/crop'
import { previewClipFrame } from '@shared/reframe/playback'
import { forgetStacks, stackedCrop, stackedPlanes } from '../stackedCrop'
import { pickRegion, pickedColor, saneKey } from '@shared/render/chromaKey'
import { maskAt } from '@shared/render/mask'
import { clipBox, parallaxBakeFor, planeShare } from '@shared/render/plan'
import { pathAt } from '@shared/render/path'
import { clockStep, needsReanchor, type ClockAnchor } from '@shared/render/clock'
import { valueAt } from '@shared/render/keyframes'
import {
  PLAYERS_AHEAD_MAX,
  PLAYERS_KEPT_AUDIO,
  PLAYERS_KEPT_VIDEO,
  filmsSeen,
  heldPlayers,
  playerStale,
  playerWeight,
  playersAhead,
  type MadeFrom
} from '@shared/render/players'
import { CropOverlay, FollowedOutputDrag } from './CropOverlay'
import { TextOverlay } from './TextOverlay'
import { TransformOverlay } from './TransformOverlay'
import { MaskOverlay } from './MaskOverlay'
import { forgetGrade, gradeRegion, gradedSource } from '../grade'
import { forgetMatte, lumaMattedSource, mattedSource } from '../matte'
import { forgetMask, maskedSource } from '../maskPreview'
import { castShadow } from '../shadowPreview'
import { castShare, fades, shadowOf } from '@shared/render/shadow'
import { forgetTextPreview, textPreviewCanvas } from '../textCanvas'
import { paperPreviewCanvas } from '../paperCanvas'
import { carouselPreviewCanvas } from '../carouselCanvas'
import { forgetMomentPreview, momentPreviewCanvas } from '../momentCanvas'
import { forgetGraphicPreview, graphicPreviewCanvas, screenPreviewTargets } from '../graphicCanvas'
import { screenCardFootage, screenCardPulledFrames } from '@shared/graphics/screenCard'
import { graphicStyleOf } from '@shared/graphics/style'
import { graphicTargetsAt } from '@shared/graphics/targets'
import { momentTextures } from '@shared/render/momentTextures'
import { clipRateAt, clipSpeed, frameInFile } from '@shared/render/speed'
import { activeCaptionStyle, captionAt, captionFaces, captionLineStyle, drawCaptions } from '../captionPreview'
import { captionedAt, captionsTold } from '@shared/captions/timeline'
import { captionMeasure } from '../captionMeasure'
import { underTheChin } from '@shared/captions/chin'
import { smartPlacement } from '@shared/captions/smart'
import { lineThird } from '@shared/captions/placement'
import { captionRoute } from '@shared/graphics/fromTimeline'
import { textClipFaceKey } from '@shared/render/textPaint'
import { LIVE_DRAWN_FIELDS } from '@shared/edit/recipes'
import { catalogFamilies, useCatalog } from '../catalog'
import { isAssetDrag, readDragPayload, type DragPayload } from '../dragPayload'
import { dropOnCanvas } from '../dropHandlers'
import { playersInStep } from '../playersInStep'
import { stoppedSeeks } from '../stoppedSeeks'
import { DROP_CHOICES, dropPlace, type DropIntent, type DropPlace } from '@shared/render/dropIntent'

export interface ViewTransform {
  scale: number
  offsetX: number
  offsetY: number
}

/**
 * Where the finished frame sits inside the preview box.
 *
 * Duplicated deliberately from the draw loop's own arithmetic so overlays can be
 * positioned without reaching into canvas state — and kept in one exported
 * function so the two cannot drift.
 */
export function outputFrame(
  box: { width: number; height: number },
  target: { width: number; height: number },
  splitRatio: number
): { x: number; y: number; width: number; height: number } | null {
  const splitX = Math.round(box.width * splitRatio)
  const gutter = splitX > 0 && splitX < box.width ? 1 : 0
  const right = {
    x: splitX + gutter,
    y: 0,
    width: box.width - splitX - gutter,
    height: box.height
  }
  if (right.width <= 8) return null
  const fit = fitTransform(target.width, target.height, right.width, right.height)
  return {
    x: right.x + fit.offsetX,
    y: right.y + fit.offsetY,
    width: target.width * fit.scale,
    height: target.height * fit.scale
  }
}

function fitTransform(sourceW: number, sourceH: number, boxW: number, boxH: number): ViewTransform {
  const scale = Math.min(boxW / sourceW, boxH / sourceH)
  return {
    scale,
    offsetX: (boxW - sourceW * scale) / 2,
    offsetY: (boxH - sourceH * scale) / 2
  }
}

/** Fill the box and let the overflow spill — the caller clips it. */
function coverTransform(sourceW: number, sourceH: number, boxW: number, boxH: number): ViewTransform {
  const scale = Math.max(boxW / sourceW, boxH / sourceH)
  return {
    scale,
    offsetX: (boxW - sourceW * scale) / 2,
    offsetY: (boxH - sourceH * scale) / 2
  }
}


/**
 * How far playing audio may drift before it is worth a glitch to correct.
 *
 * Deliberately large. Seeking audio mid-playback is audible, so this should only
 * ever fire after a real jump — a scrub or a loop — never for the millisecond
 * wander between a wall clock and an audio device.
 */
const AUDIO_RESYNC = 0.75

/**
 * The media time of the frame each playing `<video>` last PRESENTED, from
 * `requestVideoFrameCallback` — what a followed crop is read at while playing
 * (docs/CLIPS.md §4.7; shared/reframe/playback.ts). `currentTime` is the
 * playback position, which runs ahead of the frame on screen by up to a frame;
 * the callback's `mediaTime` is that frame's own time. Per element, so it
 * goes with the element.
 */
const presented = new WeakMap<HTMLVideoElement, number>()

/** What each pooled player was made from, so one whose file was found again is let go (`playerStale`). */
const madeFrom = new WeakMap<HTMLMediaElement | HTMLImageElement, MadeFrom>()

function watchPresentedFrames(video: HTMLVideoElement): void {
  if (typeof video.requestVideoFrameCallback !== 'function') return
  const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
    presented.set(video, metadata.mediaTime)
    video.requestVideoFrameCallback(onFrame)
  }
  video.requestVideoFrameCallback(onFrame)
}

/**
 * Take a player down so that its decoder and its open file go now.
 *
 * In this order. The source is taken away with `removeAttribute` and `load()`,
 * never with an empty `src`: that raises an 'error', and `withoutCorsOnError`
 * (previewPlayable.ts) answers an error by setting the source again.
 */
function closePlayer(element: HTMLMediaElement): void {
  element.pause()
  element.removeAttribute('src')
  element.load()
  element.remove()
}

type MediaElement = HTMLVideoElement | HTMLImageElement

interface Layer {
  clip: Clip
  asset: MediaAsset
  element: MediaElement
  /**
   * What this clip's incoming transition is doing at this frame — the same
   * fade, offset and punch-in the render compiles into its filters, evaluated
   * here from the same factory so the two cannot drift.
   */
  transition: TransitionPreview
  /**
   * A luma wipe's mask and how far the reveal has swept, when this clip is
   * being wiped on. Separate from `transition` because a wipe is a stencil
   * rather than a number: the draw loop builds it, the formula does not.
   */
  wipe?: { mask: HTMLImageElement; progress: number; softness?: number }
  /** 0..1 across the clip, for the camera move. */
  progress: number
  /** Elapsed seconds into the clip; only shake needs it. */
  elapsed: number
  /**
   * Animated values at this frame — the same curve the renderer compiles into
   * an expression, evaluated here so the two cannot drift.
   */
  keyed: { zoom: number; rotation: number; opacity: number }
  /** The shape this clip is shown through, when it has one. */
  matteElement?: MediaElement
  /**
   * The shape's clip, kept so the draw loop can use its LIVE picture.
   *
   * A text shape has no file while it is being edited — the whole point of
   * drawing text live — so resolving the matte from the element alone made
   * "fill with the picture below" quietly stop working in the preview while the
   * export, which bakes on its way out, still applied it. The two must agree.
   */
  matteClip?: Clip
  /**
   * A clip sticker's own alpha, as a greyscale video beside its colour.
   *
   * Nothing to do with `matteElement`, which is another CLIP being used as a
   * stencil. This one is a property of the file: H.264 cannot carry alpha, so a
   * keyed cut-out ships as a pair and the colour half still has the green it
   * was keyed from sitting in its RGB.
   */
  stickerMatte?: HTMLVideoElement
  /**
   * Depth planes, far to near, when this clip renders as parallax.
   *
   * Drawn instead of the flat image, each with its own move amount — the same
   * arithmetic the renderer compiles into zoompan, from the same table.
   */
  planes?: { element: HTMLImageElement; depth: number; width: number; height: number }[]
}

interface SourceRect {
  sx: number
  sy: number
  sw: number
  sh: number
}

/**
 * A centred sub-rectangle — what any punch-in narrows the view to.
 *
 * Centred, matching the renderer's zoompan, which takes `iw/2-(iw/zoom/2)`,
 * and its transitions' `crop=iw/f:ih/f`, which crops about the middle too.
 */
/** A clear picture, for a layer that has nothing to show this frame. */
let blank: HTMLCanvasElement | null = null
function nothing(): HTMLCanvasElement {
  if (!blank) {
    blank = document.createElement('canvas')
    blank.width = 2
    blank.height = 2
  }
  return blank
}

function insetRect(rect: SourceRect, zoom: number): SourceRect {
  const z = Math.max(1, zoom)
  const sw = rect.sw / z
  const sh = rect.sh / z
  return { sx: rect.sx + (rect.sw - sw) / 2, sy: rect.sy + (rect.sh - sh) / 2, sw, sh }
}

/** The source rectangle a keyframed zoom shows. */
function zoomedRect(width: number, height: number, zoom: number): SourceRect {
  return insetRect({ sx: 0, sy: 0, sw: width, sh: height }, zoom)
}

/**
 * Composition guides, over the finished frame.
 *
 * Thirds for framing; title-safe and action-safe for anything that must survive
 * a crop or an overscan. The safe percentages are SMPTE ST 2046-1: action at
 * 93%, titles at 90% — the same numbers the text layout already uses, so what
 * the guide promises and what the renderer does are the same promise.
 */
function drawGuides(
  ctx: CanvasRenderingContext2D,
  frame: { x: number; y: number; width: number; height: number },
  thirds: boolean,
  safe: boolean
): void {
  if (!thirds && !safe) return
  ctx.save()
  ctx.lineWidth = 1

  if (thirds) {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'
    ctx.beginPath()
    for (let i = 1; i < 3; i++) {
      const x = Math.round(frame.x + (frame.width * i) / 3) + 0.5
      const y = Math.round(frame.y + (frame.height * i) / 3) + 0.5
      ctx.moveTo(x, frame.y)
      ctx.lineTo(x, frame.y + frame.height)
      ctx.moveTo(frame.x, y)
      ctx.lineTo(frame.x + frame.width, y)
    }
    ctx.stroke()
  }

  if (safe) {
    const box = (fraction: number, colour: string): void => {
      const inset = (1 - fraction) / 2
      ctx.strokeStyle = colour
      ctx.strokeRect(
        Math.round(frame.x + frame.width * inset) + 0.5,
        Math.round(frame.y + frame.height * inset) + 0.5,
        Math.round(frame.width * fraction),
        Math.round(frame.height * fraction)
      )
    }
    box(0.93, 'rgba(255,255,255,0.2)')
    box(0.9, 'rgba(37,99,235,0.7)')
  }

  ctx.restore()
}

/** Every video clip live at a frame, bottom track first. */
function activeVideoClips(project: Project, frame: number): { clip: Clip; asset: MediaAsset }[] {
  const order = new Map(project.tracks.map((t, i) => [t.id, i]))
  return project.clips
    .filter((clip) => {
      const track = project.tracks.find((t) => t.id === clip.trackId)
      if (!track || track.kind !== 'video' || track.hidden) return false
      // A matte shape is a stencil for another clip, not a picture of its own,
      // and an adjustment layer is a grade rather than anything to draw.
      if (clip.matteOnly || clip.adjustment) return false
      return frame >= clip.start && frame < clipEnd(clip)
    })
    .sort((a, b) => (order.get(a.trackId) ?? 0) - (order.get(b.trackId) ?? 0) || a.start - b.start)
    .map((clip) => ({ clip, asset: project.assets.find((a) => a.id === clip.assetId)! }))
    .filter((l) => Boolean(l.asset))
}

export function Preview(): ReactNode {
  const project = useEditor((s) => s.project)
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const aspect = useEditor((s) => s.aspect)
  const splitRatio = useEditor((s) => s.splitRatio)
  const setSplitRatio = useEditor((s) => s.setSplitRatio)
  const selectedClipId = useEditor((s) => s.selectedClipId)
  const setPlayhead = useEditor((s) => s.setPlayhead)
  const notify = useEditor((s) => s.notify)
  const placePoolAsset = useEditor((s) => s.placePoolAsset)
  const placeTitle = useEditor((s) => s.placeTitle)
  const placeLibraryAsset = useEditor((s) => s.placeLibraryAsset)
  const placeLibraryGraphic = useEditor((s) => s.placeLibraryGraphic)
  const applyDropIntent = useEditor((s) => s.applyDropIntent)
  const setPlaying = useEditor((s) => s.setPlaying)
  const loop = useEditor((s) => s.loop)
  const scrubAudio = useEditor((s) => s.scrubAudio)
  const dropExternal = useEditor((s) => s.dropExternal)
  const rangeIn = useEditor((s) => s.rangeIn)
  const rangeOut = useEditor((s) => s.rangeOut)
  const showThirds = useEditor((s) => s.showThirds)
  const showSafe = useEditor((s) => s.showSafe)
  const previewTool = useEditor((s) => s.previewTool)
  const setPreviewTool = useEditor((s) => s.setPreviewTool)
  const setKey = useEditor((s) => s.setKey)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const holderRef = useRef<HTMLDivElement | null>(null)
  /**
   * One media element per clip, created lazily and reused.
   *
   * A single element cannot show a transition: both clips are on screen at once
   * and they are different files. The pool also gives multi-track preview for
   * free, since layering has the same requirement.
   */
  const pool = useRef(new Map<string, MediaElement>())
  const audioRefs = useRef(new Map<string, HTMLAudioElement>())
  /*
   * The mix, as a graph rather than as one number per element.
   *
   * A ref and not state: nothing about it renders, and rebuilding an
   * AudioContext on a re-render would cut the sound every time a panel moved.
   */
  const mixer = useRef(new PreviewMixer())
  /** Where the players are sent while nothing plays. */
  const stopped = useRef(stoppedSeeks<HTMLVideoElement>())
  const inStep = useRef(playersInStep<HTMLVideoElement>())
  /** The scrub throttle's state, and the timer that ends the current burst. */
  const scrubRef = useRef<ScrubState>(NO_SCRUB)
  const burstStop = useRef<number>(0)
  /**
   * The timeline's clock: when playback was anchored, and the last frame the
   * clock itself wrote. `wrote` is what tells a scrub apart from our own
   * advance — see `needsReanchor`.
   */
  const clockRef = useRef<{ anchor: ClockAnchor; wrote: number } | null>(null)

  /**
   * The chip offered after something is dropped on the picture.
   *
   * Dropping a photo has no single right answer — it might be the shot, a
   * corner inset over the shot, or a soft backdrop behind it — and picking one
   * silently is wrong two times in three. So the commonest is applied at once
   * and the others are offered, the way pasting into a slide asks what kind of
   * paste it was.
   */
  const [dropChip, setDropChip] = useState<{ clipId: string; intent: DropIntent } | null>(null)
  /** Report a blocked play() once, not sixty times a second. */
  const audioWarned = useRef(false)

  /*
   * Bumped when a LUT finishes loading.
   *
   * The grade is applied on the GPU from a file read asynchronously, so the
   * first frame drawn after a look is chosen has nothing to apply yet. Without
   * this the picture stays ungraded until something else happens to repaint.
   */
  const [, setGradeTick] = useState(0)
  /*
   * Set whenever the picture could have changed.
   *
   * A ref rather than state: marking the canvas dirty must not itself cause a
   * React render, or the flag becomes the very churn it exists to prevent.
   */
  const dirty = useRef(true)
  /*
   * Repaint marks the canvas dirty ITSELF rather than relying on a re-render.
   *
   * `draw` is memoised over the project, the playhead and the view settings,
   * and none of those move when a LUT finishes loading or an image finishes
   * decoding — so bumping state alone re-rendered the component and left the
   * canvas exactly as it was. The old always-on loop covered for that; a loop
   * that only paints on a change cannot.
   */
  const repaint = useCallback(() => {
    dirty.current = true
    setGradeTick((n) => n + 1)
  }, [])

  const [box, setBox] = useState({ width: 0, height: 0 })
  /**
   * Where the source viewport puts the source's pixels — or null while there is
   * no source viewport (the Output view, split 0). The reframe rectangle is
   * drawn in source pixels through this, so with no viewport there is nothing
   * honest to draw it on.
   */
  const [transform, setTransform] = useState<ViewTransform | null>(null)

  const fps = project.settings.fps
  const ensureFont = useCatalog((s) => s.ensureFont)
  /*
   * An ask before the catalogue lands is answered false and not recorded
   * (catalog.ts), so the font effects run again when it lands: App.tsx re-asks
   * the caption face alone, and a Hindi track's Noto face would otherwise wait
   * for the next edit.
   */
  const catalogReady = useCatalog((s) => s.catalog !== null)
  /*
   * And again when a new catalogue forgets the faces that failed (catalog.ts
   * `load`, the asset library installed with no restart): the two font
   * effects below ask for them once more and repaint when they land.
   */
  const fontsEpoch = useCatalog((s) => s.fontsEpoch)
  /*
   * The catalogue's font families (`catalogFamilies`), for the caption route:
   * the export asks with the same list, so the preview places the line as the
   * export's route draws it.
   */
  const catalog = useCatalog((s) => s.catalog)
  // Wipes live in the asset library, so the preview needs both the table of
  // transitions and the root their mask files are relative to.
  const transitions = useCatalog((s) => s.transitions)
  const assetsRoot = useCatalog((s) => s.root)

  // Canvas silently falls back to a default face for a font it does not have.
  // Every caption look's face (captions/looks.ts) and the Hindi or Telugu face
  // the track's words need (`captionFaces`: `facesFor` over `captionWords`,
  // docs/CLIPS.md §6.20), and a repaint when they land: looks 2 and 3's faces
  // are first asked for when looks in turn are turned on, and a paused
  // preview would keep drawing their lines in the fallback face until
  // something else repainted. Keyed on the faces, worked out once per edit.
  const captionFonts = useMemo(() => captionFaces(project).join('|'), [project])
  useEffect(() => {
    if (!captionFonts) return
    let alive = true
    void Promise.all(captionFonts.split('|').map((f) => ensureFont(f))).then(() => {
      if (alive) repaint()
    })
    return () => {
      alive = false
    }
  }, [captionFonts, ensureFont, repaint, catalogReady, fontsEpoch])

  /*
   * Smart placement's thirds (docs/CLIPS.md §5.4), worked out once per edit
   * and canvas rather than per painted frame — the export's own lookup
   * (captions/smart.ts), so the preview puts each line where the export
   * will. Null when captions are off or placement is the style's.
   */
  const captionPlacement = useMemo(
    () => (project.captions.enabled ? smartPlacement(project, activeCaptionStyle(project), ASPECTS[aspect]) : null),
    [project, aspect]
  )

  /*
   * The route the export will take for the captions (`captionRoute`: the
   * style's half, caption looks in turn, or a shaped script in the track's words, docs/CLIPS.md
   * §16.66 (a)), worked out once per edit as the thirds are: a transcript's
   * words are not joined on every painted frame. The whole track's, never the
   * line at the playhead's, as the export's is.
   */
  const captionRouting = useMemo(() => captionRoute(project, catalogFamilies(catalog)), [project, catalog])

  /*
   * The faces the live text needs, and a repaint when they land.
   *
   * Text is drawn straight onto the canvas now, so a font that arrives after
   * the first frame changes the picture without changing any state — and the
   * draw loop only repaints on a change it can see. Keyed on the set of font
   * names rather than on the project, so typing does not re-run it on every
   * keystroke. Each clip's Hindi or Telugu face with its own
   * (`textClipFaceKey`, docs/CLIPS.md §6.20), so the set moves only when a
   * script comes or goes.
   */
  const textFonts = textClipFaceKey(project.clips)
  useEffect(() => {
    if (!textFonts) return
    let alive = true
    void Promise.all(textFonts.split('|').map((f) => ensureFont(f))).then(() => {
      if (alive) repaint()
    })
    return () => {
      alive = false
    }
  }, [textFonts, ensureFont, repaint, catalogReady, fontsEpoch])

  useLayoutEffect(() => {
    const element = boxRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  /* --------------------------------------------------------- media pool */

  /**
   * Depth planes, pooled by file path rather than by clip.
   *
   * Two clips of the same photo share one bake, so they should share the decoded
   * images too — a reel that cycles twelve photos across thirty shots would
   * otherwise decode each plane three times over.
   */
  const planePool = useRef(new Map<string, HTMLImageElement>())
  const planeFor = useCallback((file: string): HTMLImageElement => {
    const existing = planePool.current.get(file)
    if (existing) return existing
    const image = new Image()
    // Same as elementFor: a decode finishing is invisible to React.
    image.addEventListener('load', repaint)
    // See elementFor: without this the GPU grade silently refuses the texture.
    image.crossOrigin = 'anonymous'
    withoutCorsOnError(image, mediaUrl(file))
    image.src = mediaUrl(file)
    image.style.display = 'none'
    holderRef.current?.appendChild(image)
    planePool.current.set(file, image)
    return image
  }, [repaint])

  /**
   * A wipe's mask, pooled by file.
   *
   * Keyed by the library-relative path rather than by clip, because one mask
   * commonly reveals every cut in a reel — and there are 405 of them, so
   * decoding one per cut is exactly the waste the plane pool exists to avoid.
   */
  const maskPool = useRef(new Map<string, HTMLImageElement>())
  const wipeMaskFor = useCallback(
    (file: string): HTMLImageElement => {
      const existing = maskPool.current.get(file)
      if (existing) return existing
      const image = new Image()
      const url = assetUrl(assetsRoot, file)
      image.addEventListener('load', repaint)
      image.crossOrigin = 'anonymous'
      withoutCorsOnError(image, url)
      image.src = url
      image.style.display = 'none'
      holderRef.current?.appendChild(image)
      maskPool.current.set(file, image)
      return image
    },
    [repaint, assetsRoot]
  )

  /**
   * Every transition by id, masks included.
   *
   * `transitionById` knows only the eight built-ins; the other 405 arrive from
   * the asset library at startup, and looking a wipe up in the built-in table
   * would find nothing and quietly draw a hard cut.
   */
  const transitionsById = useMemo(
    () => new Map<string, TransitionDef>(transitions.map((t) => [t.id, t])),
    [transitions]
  )

  /**
   * Let go of one pooled element and of everything kept for its clip.
   *
   * The one place that does, for a clip that is gone, for a player released
   * far from the playhead and for one whose file was found again alike.
   */
  const dropPooled = useCallback((clipId: string, element: MediaElement): void => {
    if (element instanceof HTMLVideoElement) {
      stopped.current.leave(element)
      closePlayer(element)
    } else element.remove()
    pool.current.delete(clipId)
    // The graded copy is keyed by clip too, and is a full-size canvas.
    forgetGrade(clipId)
    forgetMatte(clipId)
    // Three more full-size canvases: the mask keeps an output, an inner copy
    // and a stencil, and none of them should outlive the clip.
    forgetMask(clipId)
    forgetTextPreview(clipId)
    // A moment's scene holds two full-size textures on the one WebGL context; a re-directed ad makes new ids.
    forgetMomentPreview(clipId)
    // A graphic's canvas, its dim layers and the faces it was waiting on (graphicCanvas.ts).
    forgetGraphicPreview(clipId)
    // And the wipe's, which is keyed `<clip>#wipe` for the same reason a
    // sticker's matte is: it belongs to the clip, not to the mask file.
    forgetWipe(`${clipId}#wipe`)
    // And the mixer's nodes: a clip that comes back has a new element, which has to join the mix again.
    mixer.current.forget(clipId)
  }, [])

  /**
   * The greyscale half of a clip sticker, pooled beside the colour it belongs to.
   *
   * Keyed `<clip>#matte` so the ordinary pool machinery — cleanup, pausing what
   * is off screen — can find it from the clip id, and so two copies of the same
   * sticker at different moments each get their own playhead rather than
   * fighting over one element's currentTime.
   */
  const stickerMatteFor = useCallback(
    (clip: Clip, asset: MediaAsset): HTMLVideoElement | undefined => {
      if (!asset.matte) return undefined
      const key = `${clip.id}#matte`
      const existing = pool.current.get(key)
      if (existing instanceof HTMLVideoElement && !playerStale(madeFrom.get(existing), asset.matte, asset.offline)) return existing
      if (existing) dropPooled(key, existing)

      const url = mediaUrl(asset.matte)
      const video = document.createElement('video')
      // Same reason as the colour half: without CORS approval the grade pass
      // cannot texture from anything drawn off this element.
      video.crossOrigin = 'anonymous'
      withoutCorsOnError(video, url)
      video.src = url
      video.preload = 'auto'
      video.playsInline = true
      // It is a stencil. Whatever audio the pair carries belongs to the colour.
      video.muted = true
      video.addEventListener('loadeddata', repaint)
      video.addEventListener('seeked', repaint)
      video.addEventListener('canplay', repaint)
      video.style.display = 'none'
      holderRef.current?.appendChild(video)
      pool.current.set(key, video)
      madeFrom.set(video, { path: asset.matte, offline: asset.offline === true })
      return video
    },
    [repaint, dropPooled]
  )

  const elementFor = useCallback((clip: Clip, asset: MediaAsset): MediaElement => {
    // Generated artwork is overwritten in place, so the path alone cannot tell
    // the pool that the image changed. Keying by version does — and the version
    // has to reach the URL too, or the fresh element just re-reads Chromium's
    // cached copy of the old bytes.
    const version = clip.title?.version ?? clip.text?.version ?? clip.solid?.version
    const key = version === undefined ? clip.id : `${clip.id}:${version}`
    const existing = pool.current.get(key)
    /*
     * The kinds drawn live never look at their file, which changes on every
     * bake; a drop there would throw their canvas away. A title and a colour
     * card are shown from their file, so theirs counts.
     */
    const live = LIVE_DRAWN_FIELDS.some((field) => Boolean(clip[field]))
    if (existing && (live || !playerStale(madeFrom.get(existing), asset.path, asset.offline))) return existing
    if (existing) dropPooled(key, existing)

    /*
     * A generated card whose file has not been written yet.
     *
     * Text clips exist on the timeline before their PNG does — deliberately, so
     * adding text is instant — and pointing an <img> at an empty path would
     * fail to load, trip the no-CORS retry, and fail again on every frame. The
     * element stays empty and unattached; the preview draws the type live and
     * does not consult it.
     */
    const url = asset.path ? mediaUrl(asset.path, version) : ''
    let element: MediaElement
    if (!url) {
      const blank = new Image()
      // Not pooled: the next call must build a real one once the path arrives.
      return blank
    }
    /*
     * CORS, or the grade does nothing.
     *
     * forge-media:// is a different origin from the app, so without an explicit
     * crossOrigin the element is "cross-origin clean but not CORS-approved".
     * Canvas 2D happily draws it, which is why everything looked fine — but
     * WebGL's texImage2D refuses it outright, the grade pass caught the error
     * and fell back to the ungraded element, and the brightness slider moved
     * nothing with no error anywhere. The protocol already sends
     * Access-Control-Allow-Origin; this is the half that asks for it.
     */
    if (asset.kind === 'image') {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      withoutCorsOnError(image, url)
      image.src = url
      element = image
    } else {
      const video = document.createElement('video')
      video.crossOrigin = 'anonymous'
      // The plain retry, and a file this computer cannot show marked once it is spent and the probe has read the file
      // (Round 6, item 1): the canvas then says so in the clip's frame, and the pool's thumbnail says "No preview".
      watchVideo(video, url, asset, () => {
        void useEditor.getState().markUnplayable(asset).then((marked) => {
          if (marked) repaint()
        })
      })
      video.src = url
      video.preload = 'auto'
      video.playsInline = true
      element = video
    }
    /*
     * Wake the canvas when the picture arrives.
     *
     * The draw loop only repaints when something changed, and a decode
     * finishing is a change nothing else can see: React does not re-render
     * because an <img> loaded, so the frame would stay blank until the user
     * happened to touch something. The old loop repainted sixty times a second
     * regardless and hid this entirely — which is exactly how a cost like that
     * survives, by covering for the wiring it makes unnecessary.
     *
     * `seeked` matters just as much: scrubbing a paused video changes the
     * picture with no state change at all behind it.
     */
    if (element instanceof HTMLVideoElement) {
      element.addEventListener('loadeddata', repaint)
      element.addEventListener('seeked', repaint)
      element.addEventListener('canplay', repaint)
      watchPresentedFrames(element)
    } else {
      element.addEventListener('load', repaint)
    }

    // Kept in the DOM (hidden) because some browsers throttle decoding for
    // elements that were never attached.
    element.style.display = 'none'
    holderRef.current?.appendChild(element)
    pool.current.set(key, element)
    madeFrom.set(element, { path: asset.path, offline: asset.offline === true })
    return element
  }, [repaint, dropPooled])

  // Discard elements for clips that no longer exist, or the pool grows forever.
  useEffect(() => {
    const live = new Set(
      project.clips.map((c) => {
        const version = c.title?.version ?? c.text?.version ?? c.solid?.version
        return version === undefined ? c.id : `${c.id}:${version}`
      })
    )
    for (const [clipId, element] of pool.current) {
      // A sticker's matte is pooled as `<clip>#matte`; it lives and dies with
      // the clip it belongs to rather than having an entry of its own.
      if (live.has(clipId.split('#')[0])) continue
      dropPooled(clipId, element)
    }
    // A two-up's stacked frames and a depth photo's stacked planes, keyed `<clip>#…` (stackedCrop.ts).
    forgetStacks(new Set(project.clips.map((c) => c.id)))

    // Plane images outlive individual clips, so they are evicted against the
    // bakes the project still holds rather than against the clip list.
    const liveFiles = new Set(
      Object.values(project.parallax ?? {}).flatMap((bake) => bake.layers.map((l) => l.file))
    )
    for (const [file, element] of planePool.current) {
      if (liveFiles.has(file)) continue
      element.remove()
      planePool.current.delete(file)
    }
  }, [project.clips, project.parallax, dropPooled])

  /*
   * Which clips keep their player (shared/render/players.ts), asked twice a
   * second rather than on every frame: `near` is the playhead held to a
   * half-second step, and the window ahead is far longer than one step, so a
   * clip under the playhead is always held.
   *
   * A video track's pictures have no player, and so take none of the places
   * kept; but one of them can be shaped by a video far away on the timeline,
   * so those needed now are asked too (with none kept beyond them).
   */
  const nearStep = Math.max(1, Math.round(fps / 2))
  const near = Math.floor(playhead / nearStep) * nearStep
  const loopStart = loop ? rangeIn ?? 0 : null
  const [heldVideo, heldAudio] = useMemo(() => {
    const tracks = new Map(project.tracks.map((t) => [t.id, t]))
    const assets = new Map(project.assets.map((a) => [a.id, a]))
    const videos: Clip[] = []
    const pictures: Clip[] = []
    const sounds: Clip[] = []
    for (const clip of project.clips) {
      const track = tracks.get(clip.trackId)
      const asset = assets.get(clip.assetId)
      if (!track || !asset) continue
      if (track.kind === 'video') (asset.kind === 'image' ? pictures : videos).push(clip)
      // A muted track's sounds are not mounted at all: see the audio tracks effect.
      else if (!track.muted && asset.hasAudio) sounds.push(clip)
    }
    return [
      new Set([
        ...heldPlayers(videos, near, fps, loopStart, PLAYERS_KEPT_VIDEO, (clip) => playerWeight(assets.get(clip.assetId))),
        ...heldPlayers(pictures, near, fps, loopStart, 0)
      ]),
      heldPlayers(sounds, near, fps, loopStart, PLAYERS_KEPT_AUDIO)
    ]
  }, [project.clips, project.tracks, project.assets, near, fps, loopStart])

  /*
   * Release the videos far from the playhead. Videos only: a picture is a
   * cheap handle, and nothing here is drawn live. The render that asked for
   * this has already made any player its own frame needs, and the paused sync
   * below seeks it, so a jump to a released clip makes, seeks, then draws.
   */
  useEffect(() => {
    for (const [clipId, element] of pool.current) {
      if (!(element instanceof HTMLVideoElement)) continue
      // `<clip>#matte` goes with its clip, as above.
      if (heldVideo.has(clipId.split('#')[0])) continue
      dropPooled(clipId, element)
    }
  }, [heldVideo, dropPooled])

  // Sends the next videos that are open already back to their start, too.
  // Opens the next videos early while playing. May be removed alone if it is measured to cost frames: each then opens at its cut.
  useEffect(() => {
    if (!playing) return
    // From the playhead itself: `near` is up to half a second before it, and a clip that began in between is on screen.
    const next = playersAhead(project.clips, useEditor.getState().playhead, fps).flatMap((clip) => {
      const track = project.tracks.find((t) => t.id === clip.trackId)
      if (track?.kind !== 'video' || track.hidden || clip.matteOnly || clip.adjustment || clip.hold) return []
      const asset = project.assets.find((a) => a.id === clip.assetId)
      return asset?.kind === 'video' ? [{ clip, asset }] : []
    })
    for (const { clip, asset } of next.slice(0, PLAYERS_AHEAD_MAX)) {
      // At its in-point already, so the cut has a picture to show. One that is kept from before stands where it stopped,
      // at the end of its piece: played a second time, an edit was black after each cut until its player had gone back.
      const inPoint = framesToSeconds(frameInFile(asset, sourceFrameFor(clip, clip.start)), fps)
      for (const made of [elementFor(clip, asset), stickerMatteFor(clip, asset)]) {
        // Not one that plays: the edit may have been changed while it is on screen.
        if (made instanceof HTMLVideoElement && made.paused && Math.abs(made.currentTime - inPoint) > 0.02) made.currentTime = inPoint
      }
    }
  }, [playing, near, fps, project, elementFor, stickerMatteFor])

  useEffect(() => {
    const elements = pool.current
    const audio = audioRefs.current
    const graph = mixer.current
    return () => {
      for (const [, element] of elements) {
        if (element instanceof HTMLVideoElement) element.pause()
        element.remove()
      }
      elements.clear()
      for (const [, element] of audio) element.pause()
      audio.clear()
      // An AudioContext is a real device handle; browsers allow only a handful,
      // so leaking one per mount is a preview that eventually falls silent.
      graph.close()
    }
  }, [])

  /* ------------------------------------------------------- audio tracks */

  useEffect(() => {
    const elements = audioRefs.current
    const wanted = new Set<string>()

    for (const clip of project.clips) {
      const track = project.tracks.find((t) => t.id === clip.trackId)
      if (!track || track.kind !== 'audio' || track.muted) continue
      const asset = project.assets.find((a) => a.id === clip.assetId)
      if (!asset?.hasAudio) continue
      // Far from the playhead: not mounted yet, or released by the loop below.
      if (!heldAudio.has(clip.id)) continue

      wanted.add(clip.id)
      let element = elements.get(clip.id)
      // Made while its file was missing, or on another path: a new one, which joins the mix below.
      if (element && playerStale(madeFrom.get(element), asset.path, asset.offline)) {
        closePlayer(element)
        elements.delete(clip.id)
        mixer.current.forget(clip.id)
        element = undefined
      }
      if (!element) {
        element = new Audio(mediaUrl(asset.path))
        element.preload = 'auto'
        // Needed before `createMediaElementSource`: a graph that reads from a
        // tainted element is refused, and the refusal is silent.
        element.crossOrigin = 'anonymous'
        /*
         * Attach it, hidden.
         *
         * The video pool already does this, with a comment saying detached
         * elements get their decoding throttled — and the audio pool did not,
         * which is why a reel played silently except for a blip at each clip
         * boundary while video played fine.
         */
        element.style.display = 'none'
        holderRef.current?.appendChild(element)
        elements.set(clip.id, element)
        madeFrom.set(element, { path: asset.path, offline: asset.offline === true })
      }
      /*
       * Through the graph if it will take it, and at its own volume if not.
       *
       * The fallback is not decoration: `createMediaElementSource` refuses a
       * cross-origin element, and a refusal that silently left the gain at its
       * default would mute the whole timeline. Losing the envelope is a much
       * smaller loss than losing the sound.
       */
      if (!mixer.current.attach(clip.id, element, clip.trackId)) {
        // element.volume cannot exceed 1; the graph is what gives +6 dB. And
        // with no graph there is no track gain, so solo is applied here or not
        // at all.
        element.volume = isAudible(track, project.tracks) && playsOwnSound(clip)
          ? Math.min(1, clampGain(clip.volume ?? 1))
          : 0
      }
    }

    for (const [id, element] of elements) {
      if (wanted.has(id)) continue
      closePlayer(element)
      elements.delete(id)
      mixer.current.forget(id)
    }
  }, [project.clips, project.tracks, project.assets, heldAudio])

  /*
   * Which bus each track feeds, and whether it is heard at all.
   *
   * Both answers come from render/audibility.ts, which the export calls too —
   * so a muted video track, a soloed voice-over and a dialogue-marked audio
   * track sound the same here as they do in the file. Mute and solo are track
   * GAINS rather than skipped elements, so toggling either is instant and
   * re-decodes nothing.
   */
  useEffect(() => {
    for (const track of project.tracks) {
      mixer.current.routeTrack(track.id, audioRole(track))
      mixer.current.setTrackGain(track.id, isAudible(track, project.tracks) ? 1 : 0)
    }
  }, [project.tracks])

  /**
   * What one clip's sound should be worth at this frame.
   *
   * Three things multiplied, each from the function the EXPORT uses:
   * `clip.volume` is the fader, `valueAt` reads the drawn envelope — the same
   * curve the renderer compiles into an expression — and `fadeGainAt` walks the
   * same `qsin` that `afade` walks, over the same fades `fadesWithNeighbours`
   * derives. An overlap on one track is a crossfade in both, without either
   * side being told about it.
   */
  const clipGainAt = useCallback(
    (clip: Clip, frame: number): number => {
      const into = frame - clip.start
      // Detached, ramped, held or muted: the export's own rule (audibility.ts playsOwnSound).
      if (!playsOwnSound(clip)) return 0
      // The envelope REPLACES the fader when one is drawn — the export's rule,
      // asked of the same function. See `clipLevelAt`.
      const level = clipLevelAt(clip, into, (keys, f, d) => valueAt(keys, f, d, 1))

      // Neighbours on the SAME track, because an overlap is only a crossfade
      // between clips that are actually fighting for the same moment.
      const lane = project.clips
        .filter((c) => c.trackId === clip.trackId)
        .sort((a, b) => a.start - b.start)
      const at = lane.findIndex((c) => c.id === clip.id)
      const fades = fadesWithNeighbours(clip, lane[at - 1] ?? null, lane[at + 1] ?? null)

      return level * fadeGainAt(fades, into)
    },
    [project.clips]
  )

  /** Keep every live media element at the right time, playing or paused. */
  const syncMedia = useCallback(
    (frame: number, isPlaying: boolean) => {
      const activeIds = new Set<string>()

      /*
       * Scrubbing: let each audible element sound for a moment, then stop it.
       *
       * Deciding WHETHER once, here, rather than per element — otherwise ten
       * clips under the playhead would each run their own throttle and the
       * bursts would interleave into a continuous smear. The decision is a pure
       * function so the throttle is testable without dragging anything;
       * `shared/render/scrub.ts` has why the numbers are what they are.
       */
      const scrubbing = !isPlaying && scrubAudio
      const decision = scrubbing
        ? scrubStep(scrubRef.current, frame, performance.now())
        : { burst: false, next: NO_SCRUB }
      scrubRef.current = decision.next

      const burst = (element: HTMLMediaElement): void => {
        if (!decision.burst) return
        mixer.current.resume()
        void element.play().then(
          () => {
            // One timer per burst, cleared if another lands first, so a fast
            // drag does not leave a dozen pending stops racing each other.
            window.clearTimeout(burstStop.current)
            burstStop.current = window.setTimeout(() => {
              for (const [, media] of pool.current) {
                if (media instanceof HTMLVideoElement && !media.paused) media.pause()
              }
              for (const [, media] of audioRefs.current) if (!media.paused) media.pause()
            }, SCRUB_BURST_MS)
          },
          () => undefined
        )
      }

      /**
       * Stopped, a player is led by the rules of stoppedSeeks.ts; one that is about to sound for a moment is heard from
       * where the playhead is. Playing, by those of playersInStep.ts. What comes back is the speed it is to have.
       */
      const seek = (video: HTMLVideoElement, target: number, rate: number, sounds: boolean): number => {
        if (!isPlaying) {
          stopped.current.aim(video, target, performance.now(), decision.burst && sounds)
          return rate
        }
        stopped.current.leave(video)
        return inStep.current.lead(video, target, rate, sounds, performance.now())
      }

      for (const { clip, asset } of activeVideoClips(project, frame)) {
        activeIds.add(clip.id)
        if (asset.kind === 'image') continue
        const video = pool.current.get(clip.id)
        if (!(video instanceof HTMLVideoElement)) continue

        const wanted = sourceFrameFor(clip, frame)
        const shown = frameInFile(asset, wanted)
        const target = framesToSeconds(shown, fps)
        // One that stands behind the end of its film is held on the last picture: played there, a video begins again.
        const held = clip.hold || shown < wanted
        const sounds = asset.hasAudio && playsOwnSound(clip)
        // A held frame (a freeze) plays at no rate at all: it is paused on its in-point below.
        const rate = clipRateAt(clip, frame)
        const speed = seek(video, target, held ? 0 : rate, sounds)

        /*
         * The sticker's matte, driven to the same instant.
         *
         * Not left to play on its own: two video elements started separately
         * drift, and a matte a few frames off its colour is a cut-out sliding
         * around its subject — which reads as a broken key rather than as a
         * sync problem. Led to the SAME place as the colour, by the same rules;
         * each jumps and catches up by itself, so where one of the two films
         * takes far longer to jump they are apart until both are in step.
         */
        const matte = pool.current.get(`${clip.id}#matte`)
        if (matte instanceof HTMLVideoElement) {
          activeIds.add(`${clip.id}#matte`)
          const matteSpeed = seek(matte, target, held ? 0 : rate, sounds)
          if (matteSpeed > 0 && Math.abs(matte.playbackRate - matteSpeed) > 0.001) matte.playbackRate = matteSpeed
          if (isPlaying && !held && matte.paused) void matte.play().catch(() => undefined)
          if ((!isPlaying || held) && !matte.paused) matte.pause()
        }
        /*
         * Play at the clip's own rate.
         *
         * Without this a slowed clip would seek correctly and then run away at
         * full speed between seeks, so the picture and the playhead would
         * disagree until the drift grew large enough to force a correction —
         * which reads as stuttering, not as slow motion. A ramp plays at the
         * rate under this frame, so between seeks it decelerates as the export does.
         */
        if (speed > 0 && Math.abs(video.playbackRate - speed) > 0.001) video.playbackRate = speed
        /*
         * A video clip's own sound, at the level the clip says.
         *
         * Only the AUDIO pool honoured `clip.volume`, so a video track's audio
         * played at full volume here whatever the clip asked for — and the
         * export, which has always applied it, disagreed. Clip stickers made
         * that visible: they land muted and would have talked anyway.
         */
        if (asset.hasAudio && mixer.current.attach(clip.id, video, clip.trackId)) {
          mixer.current.setClipVoice(clip.id, clip.voice)
          mixer.current.setClipGain(clip.id, clipGainAt(clip, frame))
        } else {
          const heard = project.tracks.find((t) => t.id === clip.trackId)
          video.volume =
            !playsOwnSound(clip) || !heard || !isAudible(heard, project.tracks)
              ? 0
              : Math.min(1, clampGain(clip.volume ?? 1))
        }
        if (isPlaying && !held && video.paused) void video.play().catch(() => undefined)
        // A silent clip gets no burst to stop it, so it is paused here, Scrub or not (scrub.ts leftToScrubBurst).
        if ((!isPlaying || held) && !video.paused && !leftToScrubBurst(scrubbing, asset.hasAudio)) video.pause()
        if (!isPlaying && scrubbing && asset.hasAudio) burst(video)
      }

      for (const [clipId, element] of pool.current) {
        if (activeIds.has(clipId)) continue
        if (element instanceof HTMLVideoElement && !element.paused) element.pause()
      }

      for (const [clipId, element] of audioRefs.current) {
        const clip = project.clips.find((c) => c.id === clipId)
        if (!clip) continue
        const live = frame >= clip.start && frame < clipEnd(clip)
        if (!live) {
          if (!element.paused) element.pause()
          continue
        }
        mixer.current.setClipVoice(clip.id, clip.voice)
        if (mixer.current.has(clip.id)) mixer.current.setClipGain(clip.id, clipGainAt(clip, frame))

        const target = framesToSeconds(sourceFrameFor(clip, frame), fps)
        // The sound is stretched to match, the same way the export stretches it.
        const audioRate = clipSpeed(clip)
        if (Math.abs(element.playbackRate - audioRate) > 0.001) {
          element.playbackRate = audioRate
        }

        if (!isPlaying) {
          /*
           * Land exactly, then sound for a moment if this is a scrub.
           *
           * The seek comes first either way: an 80 ms burst played from
           * wherever the element happened to be is worse than silence, because
           * it is confidently the wrong audio.
           */
          if (!element.paused && !scrubbing) element.pause()
          if (Math.abs(element.currentTime - target) > 0.02) element.currentTime = target
          if (scrubbing) burst(element)
          continue
        }

        /*
         * Never seek audio that is already playing.
         *
         * This used to assign currentTime on every drifted frame — sixty times a
         * second — and each assignment restarts the decoder. The result was a
         * continuous crackle, like a fan, while the exported file was clean.
         *
         * So seek once, when starting, and afterwards leave it alone. The wall
         * clock and the audio device wander apart by tens of milliseconds over a
         * reel, which is neither audible nor visible; only a real jump — a scrub
         * or a loop — is worth the glitch of correcting.
         *
         * Driving the playhead FROM the audio instead was tried and deadlocked:
         * `paused` flips false the instant play() is called, while currentTime
         * is still the value the seek just wrote, so the clock pinned itself to
         * a frame it had supplied and playback froze at zero.
         */
        if (element.paused) {
          element.currentTime = target
          void element.play().catch((err: unknown) => {
            if (audioWarned.current) return
            audioWarned.current = true
            console.error('[forge] preview audio refused to play:', err)
          })
        } else if (Math.abs(element.currentTime - target) > AUDIO_RESYNC) {
          element.currentTime = target
        }
      }

      mixer.current.restVoices()
    },
    [project, fps, clipGainAt, scrubAudio]
  )

  useEffect(() => {
    if (!playing) syncMedia(playhead, false)
  }, [playhead, playing, syncMedia])

  useEffect(() => {
    clockRef.current = playing
      ? { anchor: { at: performance.now(), frame: playhead }, wrote: playhead }
      : null
    // A browser keeps an AudioContext suspended until a gesture, and pressing
    // play is the gesture. Asked on every play rather than once, because the
    // context can be suspended again by the tab going to the background.
    if (playing) mixer.current.resume()
    if (!playing) syncMedia(playhead, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  /** Something dropped on the picture: dropOnCanvas (../dropHandlers.ts) says what lands where, and when the chip is offered. */
  const onCanvasDrop = useCallback(
    (payload: DragPayload | null, at: DropPlace | null): Promise<void> =>
      dropOnCanvas(payload, {
        project: () => useEditor.getState().project,
        playhead,
        notify,
        placePoolAsset,
        placeTitle,
        placeLibraryGraphic,
        placeLibraryAsset,
        applyDropIntent,
        setDropChip
      }, at),
    [notify, placePoolAsset, placeTitle, placeLibraryAsset, placeLibraryGraphic, applyDropIntent, playhead]
  )

  // A chip for a clip that has since been deleted has nothing to act on.
  useEffect(() => {
    if (dropChip && !project.clips.some((c) => c.id === dropChip.clipId)) setDropChip(null)
  }, [project.clips, dropChip])

  /* ------------------------------------------------------------- layers */

  const layersAtFrame = useCallback(
    (frame: number): Layer[] => {
      return activeVideoClips(project, frame).map(({ clip, asset }) => {
        const element = elementFor(clip, asset)
        const into = frame - clip.start
        // Where in its camera move — a split clip is a window onto one move.
        const { progress, seconds: elapsed } = moveAt(clip.motion ?? {}, clip.duration, into, project.settings.fps)

        const bake = parallaxBakeFor(project, clip)
        const planes = bake?.layers.map((layer) => ({
          element: planeFor(layer.file),
          depth: layer.depth,
          width: bake.width,
          height: bake.height
        }))

        /*
         * The transition, played rather than approximated.
         *
         * Every transition used to fade in here, whatever it actually was: a
         * slide dissolved instead of sliding, a punch-in dissolved instead of
         * punching in, and each of the 405 wipes dissolved instead of wiping.
         * The preview was not showing the edit, it was showing the one effect
         * the preview knew how to draw — so a cut was judged on timing that
         * only a dissolve would have.
         */
        const transitionFrames = clip.transitionIn?.durationFrames ?? 0
        const def = clip.transitionIn ? transitionsById.get(clip.transitionIn.id) : undefined
        const swept =
          transitionFrames > 0 ? Math.max(0, Math.min(1, into / transitionFrames)) : 1
        const canvas = ASPECTS[aspect]
        const transition = previewAt(def, swept, {
          duration: transitionFrames / project.settings.fps,
          canvasWidth: canvas.width,
          canvasHeight: canvas.height
        })
        /*
         * A wipe only exists while it is sweeping. Past the transition the
         * render's geq has saturated to fully opaque, which is the same picture
         * as no stencil at all — and cheaper to draw that way.
         */
        const wipe =
          def?.mask && transitionFrames > 0 && into < transitionFrames
            ? {
                mask: wipeMaskFor(def.mask),
                progress: swept,
                ...(def.softness === undefined ? {} : { softness: def.softness })
              }
            : undefined
        const keyed = {
          zoom: valueAt(clip.keyframes?.zoom ?? [], into, clip.duration, 1),
          rotation: valueAt(clip.keyframes?.rotation ?? [], into, clip.duration, 0),
          opacity: valueAt(clip.keyframes?.opacity ?? [], into, clip.duration, 1)
        }
        const shapeClip = clip.matte
          ? project.clips.find((c) => c.id === clip.matte!.clipId)
          : undefined
        const shapeAsset = shapeClip
          ? project.assets.find((a) => a.id === shapeClip.assetId)
          : undefined
        const matteElement =
          shapeClip && shapeAsset ? elementFor(shapeClip, shapeAsset) : undefined

        return {
          clip, asset, element, transition, progress, elapsed, planes, keyed,
          matteElement, matteClip: shapeClip,
          stickerMatte: stickerMatteFor(clip, asset),
          ...(wipe ? { wipe } : {})
        }
      })
    },
    [project, aspect, elementFor, planeFor, stickerMatteFor, transitionsById, wipeMaskFor]
  )

  /* ---------------------------------------------------------- draw loop */

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // The files this computer cannot show (session only, Round 6 item 1): read here, so a mark needs no re-render, only the repaint it calls.
    const unplayable = useEditor.getState().unplayable

    const dpr = window.devicePixelRatio || 1
    const target = ASPECTS[aspect]
    const layers = layersAtFrame(playhead)

    canvas.width = Math.round(box.width * dpr)
    canvas.height = Math.round(box.height * dpr)
    canvas.style.width = `${box.width}px`
    canvas.style.height = `${box.height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#0b0d10'
    ctx.fillRect(0, 0, box.width, box.height)

    // Two independent viewports, not one image wiped across. Comparing a 16:9
    // source with a 9:16 output needs both framings whole — a swipe shows half
    // of each and tells you nothing.
    const splitX = Math.round(box.width * splitRatio)
    const gutter = splitX > 0 && splitX < box.width ? 1 : 0
    const leftBox = { x: 0, y: 0, width: splitX - gutter, height: box.height }
    const rightBox = {
      x: splitX + gutter,
      y: 0,
      width: box.width - splitX - gutter,
      height: box.height
    }

    /*
     * Picking a key colour: the clip alone, as it arrived.
     *
     * No key, no grade, no mask, nothing over it and nothing faded — the pick
     * reads the pixel under the click off this canvas, so what is drawn here
     * has to be the colour ffmpeg's key will actually be measuring. A key
     * picked through its own key would be picking from the hole it made.
     */
    const pickLayer =
      previewTool === 'key'
        ? layers.find((l) => l.clip.id === selectedClipId && l.clip.key) ?? null
        : null
    const raw = pickLayer !== null
    const drawn = pickLayer ? [pickLayer] : layers

    const top = drawn[drawn.length - 1] ?? null
    const naturalW = top?.asset.width ?? 16
    const naturalH = top?.asset.height ?? 9

    /*
     * Text never waits on a file.
     *
     * Its picture is drawn live, so a text clip is showable the instant it
     * exists — gating it on the baked PNG having loaded is what made a new text
     * clip appear a beat after it was asked for, and made every edit to the
     * words wait for a disk write nobody was watching.
     */
    const elementReady = (element: MediaElement): boolean =>
      element instanceof HTMLVideoElement
        ? element.readyState >= 2
        : element.complete && element.naturalWidth > 0

    /*
     * A clip that DRAWS itself is always ready.
     *
     * Text and clippings both paint from their spec on a canvas here, so
     * neither has anything to wait for — and both exist on the timeline
     * before their file does, deliberately, so adding one is instant.
     * Gating them on an `<img>` that has not been written yet leaves the
     * layer permanently unready and the preview permanently black, which is
     * exactly what clippings did until this said `paper` as well as `text`.
     * The kinds drawn live are `LIVE_DRAWN_FIELDS` (edit/recipes.ts): solid
     * and title are not among them, since they show their baked file and
     * must wait for it.
     */
    const drawsItself = (layer: Layer): boolean =>
      LIVE_DRAWN_FIELDS.some((field) => Boolean(layer.clip[field]))

    const ready = (layer: Layer): boolean =>
      drawsItself(layer) ? true : elementReady(layer.element)

    /*
     * Graded on the GPU before it is drawn.
     *
     * Returns the element itself when the clip has no grade, so an ungraded
     * timeline — the overwhelming majority of clips — costs nothing.
     */
    /*
     * Text is drawn live, never fetched.
     *
     * A text clip's asset is a PNG the app bakes for the export, and the
     * preview used to wait for that file: every pause in typing cost a
     * full-canvas PNG encode, an IPC hop, a disk write and a re-decode before a
     * single letter changed on screen. The letters are drawn here instead, from
     * the same shared layout the bake uses, so typing is immediate and the file
     * is written in the background where nobody is waiting for it.
     */
    const sourceFor = (layer: Layer): MediaElement | HTMLCanvasElement => {
      /*
       * Clippings are drawn live too, and they have to be.
       *
       * Unlike a caption this never settles — the effect IS the cut from page
       * to page — so waiting on a baked file would show one frozen page while
       * the run played in the export. The preview draws the same pages the
       * bake does, from the same spec.
       */
      if (layer.clip.moment) {
        /*
         * A moment is drawn live from the two shots' pictures, exactly as it
         * bakes (momentCanvas.ts): the whole point is the movement over the
         * cut, and its frames are the export's, not the preview's.
         */
        const textures = momentTextures(project, layer.clip.moment, layer.clip.start)
        const live = textures
          ? momentPreviewCanvas(
              layer.clip.id,
              layer.clip.moment,
              textures,
              ASPECTS[aspect].width,
              ASPECTS[aspect].height,
              { frame: playhead - layer.clip.start, total: layer.clip.duration, fps },
              repaint
            )
          : null
        // Not drawable yet (the pictures loading) or not at all (a shot it bridged is gone): nothing,
        // never the baked file — those frames are of a picture that may no longer be beneath it.
        return live ?? nothing()
      }

      if (layer.clip.graphic) {
        /*
         * A graphic is drawn live from its spec through the one engine its
         * bake draws with (graphicCanvas.ts, docs/CLIPS.md §6.3), under the
         * style the export resolves (`graphicStyleOf`) and the targets the
         * export reads (graphics/targets.ts): the subject fixed at the clip's
         * first frame, whatever frame is asked; phases 3 and 4's per-frame
         * targets read the frame's own. Nothing rather than the baked file:
         * its frames may be of a spec, a canvas or a subject no longer there.
         */
        const graphicSize = { width: ASPECTS[aspect].width, height: ASPECTS[aspect].height }
        const given = graphicTargetsAt(project, layer.clip, layer.clip.graphic, playhead, graphicSize)
        /*
         * A screen card (docs/CLIPS.md §6.16) draws the recording's own frames
         * up to its landing, pulled by the moments' pre-pass: nothing while
         * the pull is on its way, as a moment still loading draws nothing.
         */
        const targets =
          layer.clip.graphic.data.template === 'screen-card'
            ? screenPreviewTargets(
                layer.clip.id,
                screenCardFootage(project, layer.clip.graphic, layer.clip.start, screenCardPulledFrames(fps), fps),
                given,
                playhead - layer.clip.start,
                repaint
              )
            : given
        if (!targets) return nothing()
        const live = graphicPreviewCanvas(
          layer.clip.id,
          layer.clip.graphic,
          graphicStyleOf(project, layer.clip.graphic),
          graphicSize.width,
          graphicSize.height,
          { frame: playhead - layer.clip.start, total: layer.clip.duration, fps },
          targets,
          repaint
        )
        return live ?? nothing()
      }

      if (layer.clip.carousel) {
        /*
         * Drawn live like the others, and it must be: the ring's whole point
         * is that it TURNS, so a frozen baked frame would show one angle
         * while the export played the move.
         */
        const live = carouselPreviewCanvas(
          layer.clip.id,
          layer.clip.carousel,
          layer.clip.carousel.assetIds
            .map((id) => project.assets.find((a) => a.id === id)?.path)
            .filter((path): path is string => Boolean(path)),
          ASPECTS[aspect].width,
          ASPECTS[aspect].height,
          { frame: playhead - layer.clip.start, fps },
          repaint
        )
        if (live) return live
      }

      if (layer.clip.paper) {
        const live = paperPreviewCanvas(
          layer.clip.id,
          layer.clip.paper,
          ASPECTS[aspect].width,
          ASPECTS[aspect].height,
          { frame: playhead - layer.clip.start, fps }
        )
        if (live) return live
      }

      if (layer.clip.text) {
        const live = textPreviewCanvas(
          layer.clip.id,
          layer.clip.text,
          ASPECTS[aspect].width,
          ASPECTS[aspect].height,
          // Frames from the clip's own first frame, so an animation plays when
          // the playhead reaches it rather than when the timeline starts.
          { frame: playhead - layer.clip.start, fps }
        )
        if (live) return live
      }

      /*
       * A clip sticker, cut out by the matte that travels with it.
       *
       * Applied to the SOURCE rather than alongside the other stencils, because
       * this alpha belongs to the file and not to anything on the timeline: the
       * colour half still has green in its RGB, and every path from here — the
       * grade, the mask, both viewports — has to see the cut-out version or the
       * sticker is a green rectangle in one of them.
       */
      if (
        layer.stickerMatte &&
        elementReady(layer.stickerMatte) &&
        elementReady(layer.element) &&
        layer.asset.width &&
        layer.asset.height
      ) {
        const cut = lumaMattedSource(
          `${layer.clip.id}#sticker`,
          layer.element,
          layer.stickerMatte,
          layer.asset.width,
          layer.asset.height
        )
        if (cut) return cut
      }
      return layer.element
    }

    const picture = (layer: Layer): CanvasImageSource =>
      raw
        ? sourceFor(layer)
        : gradedSource(sourceFor(layer), layer.clip.color, layer.clip.id, repaint, layer.clip.key)

    /*
     * The crop a layer is cut with on THIS frame: `cropAt`, the one reader
     * (shared/render/crop.ts) — the rectangle the export really cuts, and on
     * a clip that follows its subject the followed crop — at the clip's own
     * frame (`previewClipFrame`). Paused, that is the playhead's frame of the
     * clip; playing, the frame the element is SHOWING (its presented media
     * time through the export's own mapping), so a cut in the crop lands on
     * the cut in the picture however far the element has drifted from the
     * playhead. Never `sourceFrameFor`: at 0.5× its rounding is a frame ahead
     * of the export's (docs/CLIPS.md §4.7).
     */
    const cutOf = (layer: Layer, size: { width: number; height: number }): CropOnFrame => {
      const video = playing && layer.clip.follow && layer.element instanceof HTMLVideoElement ? layer.element : null
      const mediaTime = video ? (presented.get(video) ?? video.currentTime) : null
      return cropAt(project, layer.clip, size, previewClipFrame(layer.clip, fps, playhead, mediaTime))
    }

    /*
     * Null unless the left viewport is drawn.
     *
     * It defaulted to scale 1 at the origin, so in the Output view — the
     * default, and the canvas bar's own default — the reframe rectangle was
     * laid out in raw source pixels: a 1600×900 crop came out 1600×900 CSS px
     * from the box's corner, about four and a half times too big, over a
     * picture that showed none of the source it was outlining.
     */
    let sourceFit: ViewTransform | null = null

    /* ----- left viewport: the whole source frame, reframe outlined ----- */
    if (leftBox.width > 8) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(leftBox.x, leftBox.y, leftBox.width, leftBox.height)
      ctx.clip()

      const fit = fitTransform(naturalW, naturalH, leftBox.width, leftBox.height)
      sourceFit = { ...fit, offsetX: fit.offsetX + leftBox.x, offsetY: fit.offsetY + leftBox.y }

      for (const layer of drawn) {
        if (!ready(layer)) continue
        const w = layer.asset.width ?? naturalW
        const h = layer.asset.height ?? naturalH
        const layerFit = fitTransform(w, h, leftBox.width, leftBox.height)
        // The source viewport shows the whole frame as it is being blended in;
        // where it lands and how tight it is are the output's business.
        ctx.globalAlpha = raw ? 1 : layer.transition.alpha
        ctx.drawImage(
          picture(layer),
          leftBox.x + layerFit.offsetX,
          leftBox.y + layerFit.offsetY,
          w * layerFit.scale,
          h * layerFit.scale
        )
      }
      ctx.globalAlpha = 1

      // The rectangle the export really cuts, not the raw one — they differ for
      // a crop hanging off an edge (shared/render/crop.ts effectiveCrop) — and
      // for a clip that follows its subject, where it is on this frame.
      const cut = top && (top.clip.crop || top.clip.follow) ? cutOf(top, { width: naturalW, height: naturalH }) : null
      if (cut) {
        const fit = sourceFit
        const whole = (): void => ctx.rect(fit.offsetX, fit.offsetY, naturalW * fit.scale, naturalH * fit.scale)
        const hole = (r: CropRect): void =>
          ctx.rect(fit.offsetX + r.x * fit.scale, fit.offsetY + r.y * fit.scale, r.width * fit.scale, r.height * fit.scale)
        ctx.fillStyle = 'rgba(8,10,13,0.66)'
        if (!cut.halves) {
          ctx.beginPath()
          whole()
          hole(cut.crop)
          ctx.fill('evenodd')
        } else {
          /*
           * A stacked two-up: BOTH rectangles, each the half it cuts. They can
           * overlap — two people just too far apart for one crop — so the dim
           * is clipped to outside the top one and filled outside the bottom
           * one: an even-odd fill of both at once would dim their overlap again.
           */
          const { top: upper, bottom: lower } = cut.halves
          ctx.save()
          ctx.beginPath()
          whole()
          hole(upper)
          ctx.clip('evenodd')
          ctx.beginPath()
          whole()
          hole(lower)
          ctx.fill('evenodd')
          ctx.restore()
          ctx.strokeStyle = 'rgba(255,255,255,0.7)'
          ctx.lineWidth = 1
          for (const r of [upper, lower]) {
            ctx.strokeRect(fit.offsetX + r.x * fit.scale + 0.5, fit.offsetY + r.y * fit.scale + 0.5, r.width * fit.scale - 1, r.height * fit.scale - 1)
          }
        }
      }
      ctx.restore()
    }

    /* ----- right viewport: the finished frame, captions included ----- */
    if (rightBox.width > 8) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(rightBox.x, rightBox.y, rightBox.width, rightBox.height)
      ctx.clip()

      const frame = outputFrame(box, target, splitRatio)!

      ctx.fillStyle = '#000'
      ctx.fillRect(frame.x, frame.y, frame.width, frame.height)

      /*
       * Adjustment layers, flushed in track order.
       *
       * One grades everything BELOW it, so it has to run after the layers under
       * it are drawn and before any layer above it — grading the finished frame
       * at the end would wrongly catch a title sitting on top of it, which is
       * exactly where titles usually sit.
       */
      const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]))
      const pendingGrades = project.clips
        .filter(
          (c) =>
            !raw &&
            c.adjustment &&
            playhead >= c.start &&
            playhead < clipEnd(c) &&
            !project.tracks.find((t) => t.id === c.trackId)?.hidden
        )
        .sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0))

      const flushGradesBelow = (limit: number): void => {
        while (pendingGrades.length > 0 && (trackOrder.get(pendingGrades[0].trackId) ?? 0) < limit) {
          const grade = pendingGrades.shift()!
          gradeRegion(ctx, frame, grade.color, grade.id, repaint)
        }
      }

      for (const layer of drawn) {
        flushGradesBelow(trackOrder.get(layer.clip.trackId) ?? 0)
        // The file ends at the frame. Only the clip that is selected is seen past it, by whoever moves it.
        const seen = layer.clip.id === selectedClipId ? rightBox : frame
        ctx.restore()
        ctx.save()
        ctx.beginPath()
        ctx.rect(seen.x, seen.y, seen.width, seen.height)
        ctx.clip()
        const w = layer.asset.width ?? naturalW
        const h = layer.asset.height ?? naturalH
        /*
         * Exactly what the export crops to, so the finished frame on screen is
         * the finished frame in the file (`cutOf`, above). On a stacked two-up
         * frame the picture becomes the two halves stacked into one canvas the
         * followed crop's size, and the crop is all of that canvas: from here
         * on the move, the punch-in, the fit and the mask treat it as the
         * cropped picture, as the export's chain takes the `vstack`'s output.
         */
        const cut = cutOf(layer, { width: w, height: h })
        const twoUp = cut.halves
        const crop: CropRect = twoUp
          ? { x: 0, y: 0, width: twoUp.top.width, height: twoUp.top.height + twoUp.bottom.height }
          : cut.crop
        let stack: HTMLCanvasElement | null = null
        // A depth photo's planes as one picture, when they do not go straight onto the frame (below).
        let depth: { width: number; height: number; picture: (plain: boolean) => HTMLCanvasElement } | null = null
        const shown = (): CanvasImageSource =>
          depth ? depth.picture(false) : twoUp ? (stack ??= stackedCrop(`${layer.clip.id}#stack`, picture(layer), twoUp)) : picture(layer)
        // A grade mask's plain picture underneath, stacked the same way.
        const plain = (): CanvasImageSource =>
          depth ? depth.picture(true) : twoUp ? stackedCrop(`${layer.clip.id}#stack-plain`, layer.element, twoUp) : layer.element
        const motion = layer.clip.motion

        /*
         * The clip's own box, not the whole canvas.
         *
         * Scale, position and opacity live on Clip.transform and were rendered
         * by nothing, in either path — which is why a prop dropped on a track
         * covered the entire frame with no way to shrink it. The box comes from
         * the same function the renderer uses.
         */
        const target = ASPECTS[aspect]
        const boxOf = clipBox(layer.clip, { width: target.width, height: target.height })
        const px = frame.width / target.width
        const py = frame.height / target.height

        // A path moves the clip relative to its resting box — the same offset
        // the renderer compiles into the overlay expression.
        const travel = layer.clip.path
          ? pathAt(layer.clip.path, playhead - layer.clip.start, layer.clip.duration)
          : null
        const driftX = travel ? (travel.x * target.width) / 2 : 0
        const driftY = travel ? (travel.y * target.height) / 2 : 0
        const inner =
          boxOf.fit === 'cover'
            ? coverTransform(crop.width, crop.height, boxOf.width * px, boxOf.height * py)
            : fitTransform(crop.width, crop.height, boxOf.width * px, boxOf.height * py)

        /*
         * A wipe whose mask has not decoded yet falls back to the fade.
         *
         * Without this the clip would pop to fully visible for the frame or two
         * a first decode takes — louder and more wrong than the approximation
         * it replaces, and it would happen exactly when the user drops a new
         * wipe on a cut and looks straight at it.
         */
        const pending = layer.wipe !== undefined && !elementReady(layer.wipe.mask)
        const blend = pending ? layer.wipe!.progress : layer.transition.alpha
        ctx.globalAlpha = raw ? 1 : blend * boxOf.opacity * layer.keyed.opacity

        // A transition offsets the clip from where it rests — the same number
        // the renderer adds to the box inside its overlay expression.
        const slideX = layer.transition.dx
        const slideY = layer.transition.dy

        const destination = [
          frame.x + (boxOf.x + driftX + slideX) * px + inner.offsetX,
          frame.y + (boxOf.y + driftY + slideY) * py + inner.offsetY,
          crop.width * inner.scale,
          crop.height * inner.scale
        ] as const

        const turn = layer.clip.keyframes?.rotation ? layer.keyed.rotation : boxOf.rotation
        const turned = Math.abs(turn) > 0.01
        const cast = raw ? null : shadowOf(layer.clip)

        /*
         * Parallax: draw the planes, back to front, each at its own rate.
         *
         * Planes are baked at a capped working size, so the crop — which is in
         * asset pixels — has to be scaled into plane space before the move is
         * applied inside it.
         */
        const planes = layer.planes
        if (planes && motion) {
          const paintPlanes = (to: CanvasRenderingContext2D, at: readonly [number, number, number, number], raw: boolean): void => {
            for (const [index, plane] of planes.entries()) {
              if (!plane.element.complete || plane.element.naturalWidth === 0) continue
              const scale = plane.width / Math.max(1, w)
              const region = {
                x: crop.x * scale,
                y: crop.y * scale,
                width: crop.width * scale,
                height: crop.height * scale
              }
              const rect = motionSourceRect(
                motion,
                layer.progress,
                layer.elapsed,
                region.width,
                region.height,
                planeShare(motion, motion.amount, plane.depth)
              )
              to.drawImage(
                raw
                  ? plane.element
                  : gradedSource(plane.element, layer.clip.color, `${layer.clip.id}:p${index}`, repaint, layer.clip.key),
                region.x + rect.sx, region.y + rect.sy, rect.sw, rect.sh,
                ...at
              )
            }
          }
          /*
           * With nothing but the move to them, straight onto the frame. With a
           * turn, a window, a mask, a word, a wipe, a punch-in or a shadow of
           * their own they are one picture first, in the frame's own pixels,
           * and that picture goes down the path every other clip takes: the
           * export does all of those to its stack of planes, and drawn plane by
           * plane the photo stood here upright, square and past its window.
           */
          const { mask, matte } = layer.clip
          if (raw || !(turned || boxOf.fit === 'cover' || mask || matte || layer.wipe || layer.transition.scale !== 1 || cast)) {
            paintPlanes(ctx, destination, raw)
            continue
          }
          const width = Math.max(1, Math.round(destination[2] * dpr))
          const height = Math.max(1, Math.round(destination[3] * dpr))
          depth = {
            width,
            height,
            picture: (plain) =>
              stackedPlanes(`${layer.clip.id}#planes${plain ? '-plain' : ''}`, width, height, (to) => paintPlanes(to, [0, 0, width, height], plain))
          }
        }

        /*
         * Media that is not there says so, in the frame.
         *
         * A missing file leaves `ready()` false forever, so the layer was
         * skipped and the preview showed black — indistinguishable from a clip
         * that is genuinely black, and from the app failing to draw at all.
         */
        if (!depth && layer.asset.offline) {
          ctx.save()
          ctx.globalAlpha = 1
          ctx.fillStyle = 'rgba(69,10,10,0.92)'
          ctx.fillRect(destination[0], destination[1], destination[2], destination[3])
          ctx.strokeStyle = 'rgba(248,113,113,0.9)'
          ctx.lineWidth = 2
          ctx.strokeRect(
            destination[0] + 1,
            destination[1] + 1,
            destination[2] - 2,
            destination[3] - 2
          )
          ctx.fillStyle = 'rgb(252,165,165)'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          const cx = destination[0] + destination[2] / 2
          const cy = destination[1] + destination[3] / 2
          ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif'
          ctx.fillText('Media offline', cx, cy - 9)
          ctx.font = '12px ui-sans-serif, system-ui, sans-serif'
          ctx.fillStyle = 'rgba(252,165,165,0.8)'
          ctx.fillText(layer.asset.name, cx, cy + 9)
          ctx.restore()
          continue
        }

        /*
         * A video this computer cannot show says so too, in the ink's own
         * colours rather than offline's red (the file is there): only while its
         * element shows no picture, so a clip that does play is never covered
         * (Round 6, item 1). Drawn on this canvas only: nothing that makes a
         * still, a thumbnail or an export reads it.
         */
        if (layer.element instanceof HTMLVideoElement && coversClip(unplayable[unplayableKey(layer.asset)] === true, layer.element)) {
          ctx.save()
          ctx.globalAlpha = 1
          ctx.fillStyle = 'rgba(236,230,220,0.94)'
          ctx.fillRect(destination[0], destination[1], destination[2], destination[3])
          ctx.strokeStyle = 'rgba(93,87,81,0.9)'
          ctx.lineWidth = 2
          ctx.strokeRect(destination[0] + 1, destination[1] + 1, destination[2] - 2, destination[3] - 2)
          ctx.fillStyle = 'rgb(57,52,47)'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          const cx = destination[0] + destination[2] / 2
          const cy = destination[1] + destination[3] / 2
          ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif'
          ctx.fillText(CANNOT_PREVIEW, cx, cy - 9)
          ctx.font = '12px ui-sans-serif, system-ui, sans-serif'
          ctx.fillStyle = 'rgba(84,78,72,0.9)'
          ctx.fillText(layer.asset.name, cx, cy + 9)
          ctx.restore()
          continue
        }

        if (!depth && !ready(layer)) continue

        // A flat move: the same rectangle the renderer's zoompan would show,
        // narrowed again by a transition that punches in. A depth photo's planes
        // are cropped and moved already: of their picture, it is the whole.
        const moved = depth
          ? { sx: 0, sy: 0, sw: depth.width, sh: depth.height }
          : motion
            ? motionSourceRect(motion, layer.progress, layer.elapsed, crop.width, crop.height)
            : zoomedRect(crop.width, crop.height, layer.keyed.zoom)
        const rect =
          layer.transition.scale === 1 ? moved : insetRect(moved, layer.transition.scale)
        const from = depth ? rect : { sx: crop.x + rect.sx, sy: crop.y + rect.sy, sw: rect.sw, sh: rect.sh }

        /*
         * The shape, live.
         *
         * A text shape is drawn from its spec like any other text, so retyping
         * the word changes the hole in the picture immediately — which is the
         * entire point of the feature — rather than after a file is written.
         */
        const matteShape = raw
          ? null
          : layer.matteClip?.text
          ? textPreviewCanvas(
              layer.matteClip.id,
              layer.matteClip.text,
              ASPECTS[aspect].width,
              ASPECTS[aspect].height,
              // The shape animates too — words that fly in carry the footage
              // they are cut from with them.
              { frame: playhead - layer.matteClip.start, fps },
              true
            )
          : layer.matteElement && elementReady(layer.matteElement)
            ? layer.matteElement
            : null

        const shaped =
          matteShape
            ? mattedSource(
                layer.clip.id,
                shown(),
                matteShape,
                from,
                destination[2],
                destination[3],
                { x: -inner.offsetX, y: -inner.offsetY, width: boxOf.width * px, height: boxOf.height * py }
              )
            : null

        // The clip's box on the fitted picture's scratch canvas, for the mask and the wipe, as the shape above is handed it.
        const boxHere = { x: -inner.offsetX, y: -inner.offsetY, width: boxOf.width * px, height: boxOf.height * py }

        /*
         * The mask, applied here and not inside the grade pass.
         *
         * This is the one point where the clip has been fitted to its box, and
         * the box is the space a mask's fractions are measured in — the same
         * space ffmpeg applies them in, after its own fit. Doing it earlier, on
         * the source element, would put the shape in the wrong place for every
         * clip that is cropped or scaled.
         */
        // The mask as it stands at this frame — a moving one is keyed.
        const mask = raw ? undefined : maskAt(layer.clip, playhead - layer.clip.start)
        // Grade mode needs the PLAIN picture underneath; if `picture` were the
        // background, everything would already be graded and "only inside"
        // would show nothing at all.
        const overMatte = shaped !== null && mask?.mode !== 'grade'
        const masked = mask
          ? maskedSource(
              layer.clip.id,
              mask.mode === 'grade' ? plain() : (overMatte ? shaped! : shown()),
              mask,
              overMatte ? null : from,
              destination[2],
              destination[3],
              mask.mode === 'grade' ? shown() : undefined,
              boxHere
            )
          : null

        /*
         * The wipe, last, over whatever the clip had already become.
         *
         * It is a stencil on the finished layer, so it composes with a matte, a
         * mask and a grade instead of competing with them — the same order the
         * render uses, where the wipe's alpha is multiplied into the one
         * stencil every other shape has already contributed to.
         *
         * A masked or matted layer arrives as a canvas already cut to the
         * destination, so it is wiped whole; a plain picture is wiped straight
         * from its source rectangle.
         */
        const finished = masked ?? shaped
        const whole = finished ?? shown()
        const wiped =
          layer.wipe && !pending && !raw
            ? wipedSource(
                `${layer.clip.id}#wipe`,
                whole,
                layer.wipe.mask,
                finished ? { sx: 0, sy: 0, sw: destination[2], sh: destination[3] } : from,
                destination[2],
                destination[3],
                layer.wipe.progress,
                layer.wipe.softness,
                boxHere
              )
            : null

        /** The clip's picture at its place, turned and cut to its window: one drawing for the clip and for its shadow, so the two cannot differ. */
        const paint = (to: CanvasRenderingContext2D, image: CanvasImageSource, cut: boolean): void => {
          to.save()
          /*
           * Rotation, around the middle of where the clip lands.
           *
           * The preview never drew rotation at all — not even the static kind —
           * so a turned prop looked upright on screen and turned in the export.
           */
          if (turned) {
            const cx = destination[0] + destination[2] / 2
            const cy = destination[1] + destination[3] / 2
            to.translate(cx, cy)
            to.rotate((turn * Math.PI) / 180)
            to.translate(-cx, -cy)
          }
          if (boxOf.fit === 'cover') {
            to.beginPath()
            to.rect(
              frame.x + (boxOf.x + driftX + slideX) * px,
              frame.y + (boxOf.y + driftY + slideY) * py,
              boxOf.width * px,
              boxOf.height * py
            )
            to.clip()
          }
          // Already cut to size by a scratch canvas, it draws whole.
          if (cut) to.drawImage(image, ...destination)
          else to.drawImage(image, from.sx, from.sy, from.sw, from.sh, ...destination)
          to.restore()
        }
        if (cast) {
          // From the clip as it is before a wipe; while one brings it in, the shadow comes up with it (render/shadow.ts).
          const strength = ctx.globalAlpha * (wiped ? layer.wipe!.progress : 1) * castShare(project, layer.clip, playhead)
          castShadow(ctx, (to) => paint(to, whole, finished !== null), cast, { frame, dpr, strength, cut: fades(layer.clip) })
        }
        if (wiped) paint(ctx, wiped, true)
        else paint(ctx, whole, finished !== null)
      }
      // Anything above every picture still applies.
      flushGradesBelow(Number.POSITIVE_INFINITY)
      ctx.globalAlpha = 1

      /*
       * An empty project says what to do with itself.
       *
       * A black rectangle is indistinguishable from a broken preview, from a
       * clip that is genuinely black, and from an app that has not finished
       * loading. Two sentences here are the difference between someone
       * starting and someone closing the window.
       */
      if (project.clips.length === 0) {
        ctx.save()
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const cx = frame.x + frame.width / 2
        const cy = frame.y + frame.height / 2
        ctx.fillStyle = 'rgba(226,232,240,0.72)'
        ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif'
        ctx.fillText('Drop pictures or a clip here', cx, cy - 10)
        ctx.font = '12px ui-sans-serif, system-ui, sans-serif'
        ctx.fillStyle = 'rgba(148,163,184,0.7)'
        ctx.fillText('or open Director and press Direct', cx, cy + 10)
        ctx.restore()
      }

      drawGuides(ctx, frame, showThirds, showSafe)

      // Captions are drawn here rather than only at export: judging a style by
      // rendering a video first is an unusable feedback loop.
      if (project.captions.enabled && !raw) {
        /*
         * The caption's source clip, chosen the way the EXPORT chooses it.
         *
         * This used to read `top` — the highest layer at the playhead — so
         * putting a text card or a sticker over the picture made the captions
         * disappear from the preview while they still burned into the exported
         * file. Both sides ask the same shared function now.
         */
        const style = underTheChin(project, activeCaptionStyle(project))
        // Of a talk My video has heard the exports draw cards of one row, divided once for all of them (captions/cards.ts).
        const told = captionsTold(project, style, captionMeasure())
        const captioned = captionedAt(told.project, playhead)
        if (captioned) {
          // Where its captions end: under a transition the next clip takes them over there, on both exports too.
          const { clip: source, end } = captioned
          const caption = captionAt(told.project, source, playhead, style, end)
          // Smart placement: the line's third as the export's route for these captions asks it (§5.4) — libass and the
          // bake first show a line that starts part-way through a frame on different frames (placement.ts).
          const route = captionRouting.route
          // The line's look (captions/looks.ts: one look unless the project has looks in turn), as the export draws the same line.
          if (caption) drawCaptions(ctx, frame, captionLineStyle(project, style, caption), caption, fps, lineThird(captionPlacement, source, fps, caption.words, route, end), told.oneRow)
        }
      }
      ctx.restore()
    }

    if (gutter) {
      ctx.save()
      ctx.strokeStyle = 'rgba(37,99,235,0.9)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(splitX + 0.5, 0)
      ctx.lineTo(splitX + 0.5, box.height)
      ctx.stroke()
      ctx.restore()
    }

    const fitNow = sourceFit
    setTransform((prev) =>
      prev === fitNow ||
      (prev !== null &&
        fitNow !== null &&
        prev.scale === fitNow.scale &&
        prev.offsetX === fitNow.offsetX &&
        prev.offsetY === fitNow.offsetY)
        ? prev
        : fitNow
    )
    // showThirds/showSafe/previewTool belong here: without them the memoised
    // draw closes over their opening values, the toolbox button lights up, and
    // the picture never changes.
  }, [
    aspect,
    splitRatio,
    box.width,
    box.height,
    playhead,
    layersAtFrame,
    project,
    showThirds,
    showSafe,
    previewTool,
    // Picking draws the selected clip alone, so which clip that is matters.
    selectedClipId,
    repaint,
    // Smart placement's lookup: a new one is a new edit's thirds.
    captionPlacement,
    // The captions' route: a new one moves the frame a line is first shown on.
    captionRouting,
    // A followed crop is read at the element's frame while playing, the playhead's while paused.
    playing
  ])

  // Any change `draw` can see — a new project, a moved playhead, a toggled
  // guide — gives it a new identity, and that is the signal to repaint.
  useEffect(() => {
    dirty.current = true
  }, [draw])

  useEffect(() => {
    let raf = 0
    /** The players a frame is made of. */
    const playersAt = (frame: number): HTMLVideoElement[] =>
      activeVideoClips(project, frame)
        .flatMap(({ clip }) => [pool.current.get(clip.id), pool.current.get(`${clip.id}#matte`)])
        .filter((element) => element instanceof HTMLVideoElement)
    /** The players a frame is black without, while it plays: where none of a group has a picture. A photo hides what is below it once it is there. */
    const playersSeen = (frame: number): HTMLVideoElement[][] => {
      const on = activeVideoClips(project, frame).filter(({ clip, asset }) => {
        const element = pool.current.get(clip.solid ? `${clip.id}:${clip.solid.version}` : clip.id)
        return asset.kind === 'video' || (element !== undefined && !(element instanceof HTMLVideoElement) && element.complete && element.naturalWidth > 0)
      })
      return filmsSeen(on, frame, ASPECTS[aspect])
        .map((films) => films.map(({ clip }) => pool.current.get(clip.id)).filter((element) => element instanceof HTMLVideoElement))
        .filter((players) => players.length > 0)
    }
    const tick = (): void => {
      /*
       * Repaint when something changed, or when it is moving. Not otherwise.
       *
       * This loop used to call draw() on every animation frame regardless —
       * sixty full composites a second of every layer, every grade and every
       * mask, forever, while the app sat idle on a still frame. That is a core
       * of a laptop spent painting a picture identical to the one already on
       * screen, and it is why everything ELSE felt heavy: each real interaction
       * had to compete with it for the same main thread.
       *
       * `draw` is a useCallback over the project, the playhead and the view
       * settings, so its identity changing IS the signal that the picture is
       * stale. Playback is its own reason to keep going.
       *
       * Stopped, a player on its way to another place has no picture: the one
       * before stays on the canvas until there is one.
       */
      const asked = performance.now()
      // Every one is asked: for each it is counted by itself how long it has had none.
      const waits = playing
        ? playersSeen(playhead).map((players) => players.map((player) => inStep.current.waits(player, asked))).some((group) => !group.includes(false))
        : stopped.current.onTheWay(playersAt(playhead), asked)
      if ((playing || dirty.current) && !waits) {
        dirty.current = false
        draw()
      }
      if (!playing) stopped.current.goOn(asked)

      if (playing) {
        // Read when the drawing is over, which can take a third of a second. The players are asked right after this what time it
        // is: to them a clock from before the drawing was one that somebody had moved back, and they jumped to and fro.
        const now = performance.now()
        /*
         * The ducker, advanced once per frame.
         *
         * Here rather than on a timer of its own so it steps with the clock it
         * is mixing against — and only while playing, because a compressor
         * following silence is a compressor doing nothing sixty times a second.
         */
        const levels = mixer.current.step(now)
        // Published, not stored: meters read this in their own loop so nothing
        // in React re-renders sixty times a second to move a bar.
        publishLevels(levels.peak, levels.tracks, now)

        /*
         * Re-anchor whenever something else moved the playhead.
         *
         * A scrub, Home, or clicking the ruler during playback changes the
         * playhead without touching the clock, and computing from the stale
         * anchor would drag it straight back. The old code never hit this
         * because a media element rewrote the playhead every tick anyway,
         * which hid the problem rather than solving it.
         */
        if (!clockRef.current || needsReanchor(clockRef.current.wrote, playhead)) {
          clockRef.current = { anchor: { at: now, frame: playhead }, wrote: playhead }
        }

        /*
         * Playback obeys the marked range.
         *
         * The point of marking one is to watch two seconds of a ninety-second
         * reel without watching the other eighty-eight, so the out point stops
         * playback and the in point is where a loop returns to.
         */
        const step = clockStep(
          clockRef.current.anchor,
          now,
          fps,
          rangeOut ?? projectDuration(project),
          loop,
          rangeIn ?? 0
        )

        if (step.kind === 'loop') {
          clockRef.current = { anchor: { at: now, frame: step.frame }, wrote: step.frame }
          setPlayhead(step.frame)
          syncMedia(step.frame, true)
        } else if (step.kind === 'stop') {
          setPlaying(false)
          setPlayhead(step.frame)
          clockRef.current = null
        } else {
          clockRef.current.wrote = step.frame
          setPlayhead(step.frame)
          syncMedia(step.frame, true)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [draw, playing, playhead, fps, project, aspect, layersAtFrame, setPlayhead, setPlaying, syncMedia, loop, rangeIn, rangeOut])

  /*
   * The selected text clip, when the playhead is actually over it.
   *
   * Editing words that are not on screen would type into nothing.
   */
  const selectedClip = (() => {
    const found = project.clips.find((c) => c.id === selectedClipId)
    if (!found) return null
    return clipCoversFrame(found, playhead) ? found : null
  })()
  const selectedTextClip = selectedClip?.text ? selectedClip : null
  /*
   * Handles go on everything except text.
   *
   * A text clip is a full-canvas transparent PNG, so scaling its transform would
   * scale the whole frame rather than the words. TextOverlay moves and sizes the
   * type itself, which is what the user is actually reaching for.
   */
  const selectedBoxClip = selectedClip && !selectedClip.text ? selectedClip : null
  const outputRect = outputFrame(box, ASPECTS[aspect], splitRatio)

  const topLayer = layersAtFrame(playhead).at(-1) ?? null
  /*
   * The reframe rectangle follows the TOOL now, not the split view.
   *
   * It used to appear only when the source/output comparison was open, which is
   * an odd home for it: comparing has nothing to do with choosing a crop, and
   * anyone who never opened the split never found the tool at all.
   */
  /*
   * A clip that is selected but not under the playhead.
   *
   * It is not being drawn, so it has no box and no handles — there is nothing
   * on screen to grab. Meanwhile the Inspector's colour controls keep working,
   * because they read the selection directly rather than the frame. That
   * combination is genuinely confusing: it looks precisely like sizing and
   * moving are broken while brightness is fine, which is how it was reported.
   *
   * Saying so, with one click to get there, is the difference between a tool
   * that appears broken and a tool that is merely showing a different moment.
   */
  const offScreenClip = (() => {
    if (!selectedClipId || selectedClip) return null
    return project.clips.find((c) => c.id === selectedClipId) ?? null
  })()

  // The mask tool needs no layer under the pointer and no split view — the
  // shape belongs to the selected clip wherever its pixels happen to be.
  const showMask = previewTool === 'mask' && selectedClip?.mask !== undefined
  // Picking a key colour: the click samples the picture, so nothing else may take it.
  const pickingKey = previewTool === 'key' && selectedClip?.key !== undefined

  /*
   * The reframe rectangle needs the SOURCE on screen, and nothing else about
   * the view.
   *
   * The Reframe BUTTON was lifted out of the split view and into the tool
   * strip, and a `splitRatio` gate left behind here made pressing it with the
   * split closed do nothing at all. Dropping the gate outright swung the other
   * way: in the Output view there is no source viewport, so the rectangle —
   * which is in source pixels — was drawn at scale 1 from the corner, several
   * times too big, over a picture of something else. So the gate is the
   * viewport itself (`transform`, null while there is none), and pressing
   * Reframe with the split shut opens it (Toolbox `startCrop`). Choosing Output
   * mid-reframe takes the rectangle away until the source is back.
   */
  const showCrop =
    previewTool === 'crop' &&
    topLayer !== null &&
    topLayer.clip.id === selectedClipId &&
    topLayer.clip.crop !== undefined &&
    transform !== null

  return (
    <div className="flex h-full flex-col bg-ink-950">
      <div
        ref={boxRef}
        // `select-none` for the same reason the timeline has it: every gesture
        // on the picture — moving a clip, dragging a corner, pulling a crop
        // edge — is a drag of an object, and the browser's default is to paint
        // the labels it passes over in selection blue and leave them that way.
        className="relative flex-1 select-none overflow-hidden"
        onDragOver={(e) => {
          // `types` includes 'Files' during a desktop drag; the files
          // themselves are only readable on drop.
          if (!isAssetDrag(e) && !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={(e) => {
          /*
           * Files from the desktop, imported and placed.
           *
           * Only the Media grid took an external drop, so dropping a photo on
           * the PICTURE — the obvious target, and the one every editor accepts
           * — did nothing at all. It lands at the playhead on the top lane,
           * which is what dropping something on the frame means.
           */
          const files = Array.from(e.dataTransfer.files)
          if (files.length > 0) {
            e.preventDefault()
            const paths = files
              .map((file) => window.forge.getPathForFile(file))
              .filter((path) => path.length > 0)
            if (paths.length === 0) {
              notify('Those items have no file on disk — use Upload instead', 'info')
              return
            }
            const tracks = useEditor.getState().project.tracks.filter((t) => t.kind === 'video')
            void dropExternal(paths, tracks[tracks.length - 1]?.id ?? null, playhead)
            return
          }
          if (!isAssetDrag(e)) return
          e.preventDefault()
          // Where on the finished picture, for a sticker. The split view's source half is another picture: no place there.
          const rect = e.currentTarget.getBoundingClientRect()
          const point = { x: e.clientX - rect.left, y: e.clientY - rect.top }
          const onSource = point.x < Math.round(box.width * splitRatio)
          void onCanvasDrop(readDragPayload(e), outputRect && !onSource ? dropPlace(point, outputRect) : null)
        }}
      >
        {/* Tagged so the style gallery can show a look over the real frame
            rather than over an invented background. */}
        <canvas ref={canvasRef} data-forge-preview="1" className="absolute inset-0" />
        <div ref={holderRef} className="hidden" />

        {showCrop && topLayer && transform && (
          <CropOverlay clip={topLayer.clip} asset={topLayer.asset} transform={transform} />
        )}
        {/* A followed clip's crop is corrected on the Output too: the shot under the playhead, or the half under the pointer. */}
        {showCrop && topLayer?.clip.follow && outputRect && (
          <FollowedOutputDrag clip={topLayer.clip} asset={topLayer.asset} frame={outputRect} />
        )}

        {/* Edit the words on the picture, not in a panel two columns away. */}
        {selectedTextClip && outputRect && (
          <TextOverlay
            clip={selectedTextClip}
            frame={outputRect}
            canvas={ASPECTS[aspect]}
          />
        )}

        {/* Move, scale and rotate anything else where you can see it. */}
        {selectedBoxClip && outputRect && !showCrop && !showMask && !pickingKey && (
          <TransformOverlay
            clip={selectedBoxClip}
            frame={outputRect}
            canvas={ASPECTS[aspect]}
          />
        )}

        {/*
         * The mask, on top of everything and instead of the transform box: two
         * sets of drag handles over one picture is a coin toss about which one
         * a drag will land on.
         */}
        {showMask && selectedClip?.mask && outputRect && (
          <MaskOverlay
            clip={selectedClip}
            // Where the shape is NOW, so a drag starts from what is on screen.
            mask={maskAt(selectedClip, playhead - selectedClip.start) ?? selectedClip.mask}
            frame={outputRect}
            canvas={ASPECTS[aspect]}
          />
        )}

        {pickingKey && selectedClip && (
          <KeyPickOverlay
            canvasRef={canvasRef}
            onPick={(color) => {
              if (!color) {
                notify('Click on the screen itself', 'info')
                return
              }
              setKey(selectedClip.id, { ...saneKey(selectedClip.key), color })
              setPreviewTool('select')
            }}
            onCancel={() => setPreviewTool('select')}
          />
        )}

        {/*
          What the thing you just dropped should BE.

          Sits at the top rather than under the pointer: it would otherwise
          cover the very change it is describing, and every option here is a
          visible one you want to see happen. It goes away on the first choice,
          because a chooser that lingers stops being an answer and becomes
          furniture.
        */}
        {dropChip && (
          <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-ink-700 bg-ink-900/95 p-1 shadow-lg backdrop-blur">
            {DROP_CHOICES.map((choice) => (
              <button
                key={choice.id}
                title={choice.hint}
                onClick={() => {
                  applyDropIntent(dropChip.clipId, choice.id)
                  setDropChip({ ...dropChip, intent: choice.id })
                }}
                className={`rounded-full px-2.5 py-1 text-[10.5px] transition-colors ${
                  dropChip.intent === choice.id
                    ? 'bg-accent-500 font-medium text-ink-950'
                    : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100'
                }`}
              >
                {choice.label}
              </button>
            ))}
            <button
              onClick={() => setDropChip(null)}
              title="Keep it as it is"
              className="rounded-full px-1.5 py-1 text-ink-500 hover:bg-ink-800 hover:text-ink-200"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {offScreenClip && (
          <button
            onClick={() => setPlayhead(offScreenClip.start)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-ink-700 bg-ink-900/95 px-3 py-1.5 text-[11px] text-ink-300 shadow-lg backdrop-blur transition-colors hover:border-ink-600 hover:text-ink-100"
          >
            The selected clip is not at this moment —{' '}
            <span className="text-accent-400">go to it</span>
          </button>
        )}

        {splitRatio > 0.02 && splitRatio < 0.98 && (
          <SplitDivider ratio={splitRatio} onChange={setSplitRatio} containerRef={boxRef} />
        )}

        {splitRatio > 0.02 && splitRatio < 0.98 && (
          <>
            <span className="pointer-events-none absolute left-2 top-2 rounded bg-ink-950/80 px-1.5 py-0.5 text-[10px] text-ink-400">
              Source
            </span>
            <span className="pointer-events-none absolute right-2 top-2 rounded bg-ink-950/80 px-1.5 py-0.5 text-[10px] text-ink-400">
              Output
            </span>
          </>
        )}

        {/*
          Only when there IS an edit and the playhead is off it. An empty
          project draws its own two lines on the canvas — "drop pictures here" —
          and this line on top of those was two messages printed over each
          other, which is what A9's empty state first shipped as.
        */}
        {topLayer === null && project.clips.length > 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-ink-600">
            No clip under the playhead
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * The screen-colour pick: a click on the picture, read off the canvas.
 *
 * The canvas is drawing the clip raw while this is up (see `pickLayer` in the
 * draw loop), so the pixels under the pointer are the clip's own. A few of them
 * are averaged — a screen is never one colour, and a key taken from one pixel
 * is a key taken from that pixel's noise.
 */
function KeyPickOverlay({
  canvasRef,
  onPick,
  onCancel
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  onPick: (color: string | null) => void
  onCancel: () => void
}): ReactNode {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // Handled here: the shortcut layer would otherwise deselect the clip too.
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])

  return (
    <div
      className="absolute inset-0 z-20 cursor-crosshair"
      title="Click the screen colour · Esc to cancel"
      onPointerDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const canvas = canvasRef.current
        const ctx = canvas?.getContext('2d')
        if (!canvas || !ctx) return
        const bounds = canvas.getBoundingClientRect()
        if (bounds.width === 0 || bounds.height === 0) return
        const region = pickRegion(
          ((e.clientX - bounds.left) / bounds.width) * canvas.width,
          ((e.clientY - bounds.top) / bounds.height) * canvas.height,
          canvas.width,
          canvas.height
        )
        if (!region) return
        const { data } = ctx.getImageData(region.x, region.y, region.width, region.height)
        onPick(pickedColor(data))
      }}
    >
      <span className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-ink-700 bg-ink-900/95 px-3 py-1 text-[11px] text-ink-200 shadow-lg">
        Click the screen colour — <span className="text-ink-500">Esc to cancel</span>
      </span>
    </div>
  )
}

function SplitDivider({
  ratio,
  onChange,
  containerRef
}: {
  ratio: number
  onChange: (ratio: number) => void
  containerRef: React.RefObject<HTMLDivElement | null>
}): ReactNode {
  const [dragging, setDragging] = useState(false)

  const move = useCallback(
    (clientX: number) => {
      const box = containerRef.current?.getBoundingClientRect()
      if (!box || box.width === 0) return
      onChange((clientX - box.left) / box.width)
    },
    [containerRef, onChange]
  )

  /**
   * Drag is tracked on the window, not the handle. The handle is 16px wide and
   * the pointer leaves it almost immediately, so the handle's own pointermove
   * drops the drag.
   */
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: PointerEvent): void => {
      e.preventDefault()
      move(e.clientX)
    }
    const onUp = (): void => setDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [dragging, move])

  return (
    <div
      className="absolute top-0 z-30 h-full w-4 -translate-x-1/2 cursor-col-resize"
      style={{ left: `${ratio * 100}%` }}
      onPointerDown={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDoubleClick={() => onChange(0.5)}
      title="Drag to compare · double-click for an even split"
    >
      <div className={`mx-auto h-full w-0.5 ${dragging ? 'bg-accent-400' : 'bg-accent-500/90'}`} />
      <div
        className={`absolute left-1/2 top-1/2 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-ink-950 shadow-lg ${
          dragging ? 'bg-accent-400' : 'bg-accent-500'
        }`}
      >
        <span className="text-[9px] font-bold leading-none text-ink-950">||</span>
      </div>
    </div>
  )
}
