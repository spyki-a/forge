/**
 * Drawing the generated cards FOR ONE EXPORT, without touching the edit.
 *
 * Text, colour cards, titles, newspaper clippings and the photo ring are drawn
 * from their spec, and ffmpeg needs them as files. Export used to get those
 * files by calling the editor's own `rebakeGenerated`, which drew them at the
 * PROJECT's canvas and wrote the result back into the edit — and both halves of
 * that were wrong (found by the B2 review):
 *
 * - **The wrong shape.** A 16:9 project exported through the 9:16 preset drew
 *   its title at 1920×1080 and ffmpeg fitted it into a 1080×1920 frame: a small
 *   letterboxed band where a full-bleed card had been on screen. The size check
 *   compared pixel AREA, and 1920×1080 and 1080×1920 have the same area.
 * - **Into the edit.** Every card redrawn was an `update()`: one undo entry per
 *   card, the redo stack wiped, the project marked unsaved — by pressing Export.
 *   And a paper run redrawn for a portrait export was what the landscape
 *   preview then played.
 *
 * So an export draws its own copies, under keys of its own (`e-<export id>-<n>`,
 * render/exportId.ts: no file the edit points at is overwritten, and no file
 * another export is still reading), and gets back a COPY of the project
 * pointing at them. The edit is never written to.
 *
 * Pure apart from the drawing, which is passed in: the renderer supplies the
 * canvas bakers, and the tests supply fakes that record what was asked for.
 */

import type { Clip, MediaAsset, Project, SolidSpec } from '../timeline'
import type { GraphicSpec } from '../graphics/template'
import type { GraphicStyle } from '../graphics/style'
import type { GraphicTargets, Rect } from '../graphics/items'
import { graphicStyleOf } from '../graphics/style'
import { graphicTargetsAt } from '../graphics/targets'
import { momentTextures, type MomentTextures } from './momentTextures'
import type { FootageRequest } from './moment'
import { isScreenCard, screenCardFootage, screenCardPulledFrames, strikeScreenCardKeys } from '../graphics/screenCard'
import { cardShape, dotsAgain, shapeAsShown } from './cardShape'
import { followCanvas, identityPlaced } from './plan'
import { drawsItself } from '../edit/recipes'
import { ExportStopped, exportKey, isExportId, newExportId, type PrepControl } from './exportId'

export { exportKey } from './exportId'

type Size = { width: number; height: number }
type Sequence = { pattern: string; frames: number } | null
/** A graphic's, with the box when the bake took the box route (docs/CLIPS.md §6.3). */
type GraphicSequence = { pattern: string; frames: number; box?: Rect } | null

/** The drawing functions, as the renderer has them. */
export interface Bakers {
  /** A moment's frames, from the pictures of the shots it bridges (render/momentTextures.ts). */
  moment: (
    spec: NonNullable<Clip['moment']>,
    key: string,
    textures: MomentTextures,
    width: number,
    height: number,
    frames: number,
    fps: number
  ) => Promise<Sequence>
  /** `asShape`: the clip is another's shape (`matteOnly`), so its letters alone are drawn (textPaint.ts). */
  text: (spec: NonNullable<Clip['text']>, key: string, width: number, height: number, asShape: boolean) => Promise<string>
  textSequence: (
    spec: NonNullable<Clip['text']>,
    key: string,
    width: number,
    height: number,
    fps: number,
    maxFrames: number,
    asShape: boolean
  ) => Promise<Sequence>
  solid: (spec: NonNullable<Clip['solid']>, key: string, width: number, height: number) => Promise<string>
  title: (spec: NonNullable<Clip['title']>, key: string, width: number, height: number) => Promise<string>
  paper: (spec: NonNullable<Clip['paper']>, key: string, width: number, height: number, frames: number) => Promise<Sequence>
  carousel: (
    spec: NonNullable<Clip['carousel']>,
    key: string,
    photos: string[],
    width: number,
    height: number,
    frames: number,
    fps: number
  ) => Promise<Sequence>
  /**
   * A graphic's moving frames (docs/CLIPS.md §6.3; the renderer's
   * graphicCanvas.ts `bakeGraphicSequence`), returning as it does: the
   * pattern with the count, the box when `boxAllowed` and the bake took the
   * box route, null when nothing could be drawn. `targetsAt(f)` is the
   * targets for frame `f` of the clip. `footage`, a screen card's only
   * (§6.16, phase 3's piece 4), is the pre-pass request for its moving
   * frames (graphics/screenCard.ts `screenCardFootage` on the export's
   * project): the renderer pulls it (`screenTargetsAt`) and fills each
   * frame's `screen.file` before it bakes; a pull that fails throws, and the
   * card is dropped with its keys struck.
   */
  graphic: (
    spec: GraphicSpec,
    style: GraphicStyle,
    key: string,
    width: number,
    height: number,
    frames: number,
    fps: number,
    targetsAt: (frame: number) => GraphicTargets,
    boxAllowed: boolean,
    footage?: FootageRequest
  ) => Promise<GraphicSequence>
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

/**
 * The sizes an export draws its cards at.
 *
 * **Stills** — text, colour cards, titles, and a text animation's frames — at
 * the export canvas exactly: the shape it will be shown in, and at 4K, 4K words
 * rather than 1080 words blown up by two.
 *
 * **Picture runs** — paper clippings and the photo ring, a picture per frame —
 * in the export's SHAPE, but never with more pixels than the project's own
 * canvas. At 4K a run of photographs per frame is gigabytes of PNG, for detail
 * that was the photographs' to begin with.
 */
export function exportBakeSizes(canvas: Size, exportCanvas: Size): { stills: Size; runs: Size } {
  const projectPixels = Math.max(1, canvas.width * canvas.height)
  const exportPixels = Math.max(1, exportCanvas.width * exportCanvas.height)
  const shrink = Math.min(1, Math.sqrt(projectPixels / exportPixels))
  return {
    stills: { width: even(exportCanvas.width), height: even(exportCanvas.height) },
    runs: { width: even(exportCanvas.width * shrink), height: even(exportCanvas.height * shrink) }
  }
}

/**
 * The project as this export should render it: every generated card drawn for
 * the export's canvas, into files of its own. The edit is not touched.
 *
 * A card that will not draw keeps the asset the edit already had — the last
 * picture of it — rather than failing the export; `onError` hears about it.
 *
 * `exportId` names this export's files (render/exportId.ts); a fresh one when
 * not given. `control` reports each card drawn (`progress(done, total)`, the
 * total being the clips that draw themselves) and is asked before each one
 * whether the person stopped the preparation: then `ExportStopped` is thrown.
 * A card already being drawn finishes first.
 */
export async function bakeForExport(
  project: Project,
  exportCanvas: Size,
  bakers: Bakers,
  onError: (clip: Clip, err: unknown) => void = () => undefined,
  exportId: string = newExportId(),
  control: PrepControl = {}
): Promise<Project> {
  // It becomes part of file names: the shape main checks too (SECURITY.md §13 rule 3).
  if (!isExportId(exportId)) throw new Error('An export needs an id of its own')
  project = inFrame(project, exportCanvas)
  const { fps } = project.settings
  const { stills, runs } = exportBakeSizes(project.settings, exportCanvas)
  /** Each drawn clip's export asset, by CLIP id: two clips over one record are two drawings (see the end). */
  const baked = new Map<string, MediaAsset>()
  /** Moments that could not be drawn: left out of the export, so the shots beneath cut. */
  const dropped = new Set<string>()
  const drawn = (clip: Clip): boolean => drawsItself(clip) && project.assets.some((a) => a.id === clip.assetId)
  const total = project.clips.filter(drawn).length
  let done = 0
  control.progress?.(0, total)

  for (const [index, clip] of project.clips.entries()) {
    // Asked here, outside the try below, whose catch would take the stop for a card that failed.
    if (control.stopped?.()) throw new ExportStopped()
    const asset = project.assets.find((a) => a.id === clip.assetId)
    if (!asset) continue
    const key = exportKey(exportId, index)
    try {
      if (clip.carousel) {
        const photos = clip.carousel.assetIds
          .map((id) => project.assets.find((a) => a.id === id)?.path)
          .filter((path): path is string => typeof path === 'string' && path.length > 0)
        const run = await bakers.carousel(clip.carousel, key, photos, runs.width, runs.height, clip.duration, fps)
        if (run) baked.set(clip.id, sequenceAsset(asset, run, runs))
      } else if (clip.paper) {
        const run = await bakers.paper(clip.paper, key, runs.width, runs.height, clip.duration)
        if (run) baked.set(clip.id, sequenceAsset(asset, run, runs))
      } else if (clip.moment) {
        // At the STILLS' size: a moment is the whole frame, and its edges are the picture's.
        // A followed shot's pull at the EXPORT's shape, as the render compiles its crop (plan.ts `followCanvas`).
        const textures = momentTextures(followCanvas(project, exportCanvas), clip.moment, clip.start)
        const run = textures ? await bakers.moment(clip.moment, key, textures, stills.width, stills.height, clip.duration, fps) : null
        if (run) baked.set(clip.id, sequenceAsset(asset, run, stills))
        else {
          /*
           * Not drawable — a shot it bridged is gone, or its picture would not
           * decode: the shots beneath simply cut. Never the edit's asset: it is
           * either empty (the store's bake has not landed, and `-i ''` fails
           * the whole export) or frames of a picture that is no longer there.
           */
          dropped.add(clip.id)
          onError(clip, new Error(textures ? 'the moment could not be drawn' : 'a shot the moment bridges is gone or is footage'))
        }
      } else if (clip.graphic) {
        /*
         * At the STILLS' size, the canvas exactly, so lines and type are crisp
         * at 4K (docs/CLIPS.md §6.3). The targets as a moment's textures are
         * read: the project under the export's canvas (`followCanvas`), the
         * subject taken at the clip's first frame for every frame of it (the
         * onset rule, graphics/targets.ts); phases 3 and 4's per-frame targets
         * read project frame `clip.start + f`. The box route only for a clip
         * placed at the identity (`identityPlaced`, render/plan.ts): the
         * export's copy of the asset then takes the box's size and carries
         * `frames.box`, so the plan overlays it at the box's own even x and y
         * and scales nothing.
         */
        const spec = clip.graphic
        // `sourceToFrame` (reframe/frameMap.ts) follows the canvas it is handed itself, so this is the moment's shape, not a difference a case can tell.
        const followed = followCanvas(project, exportCanvas)
        const targetsAt = (f: number): GraphicTargets => graphicTargetsAt(followed, clip, spec, clip.start + f, stills)
        /*
         * A screen card's frames come from the moments' pre-pass (§6.16),
         * asked for on the export's project as a moment's shots are. A card
         * whose request cannot be built (its recording gone, steadied, not
         * footage) is not drawable: dropped below with its keys struck.
         */
        const card = spec.data.template === 'screen-card'
        const footage = card ? screenCardFootage(followed, spec, clip.start, screenCardPulledFrames(fps), fps) : undefined
        const run =
          footage === null
            ? null
            : await bakers.graphic(spec, graphicStyleOf(project, spec), key, stills.width, stills.height, clip.duration, fps, targetsAt, identityPlaced(clip), footage)
        if (run) baked.set(clip.id, sequenceAsset(asset, run, run.box ? { width: run.box.width, height: run.box.height } : stills, run.box))
        else {
          // Never the edit's asset: empty until the store's bake lands (`-i ''` fails the whole export), or the frames of another spec.
          dropped.add(clip.id)
          onError(clip, new Error(footage === null ? "the screen card's recording cannot be read" : 'the graphic could not be drawn'))
        }
      } else if (clip.text) {
        const path = await bakers.text(clip.text, key, stills.width, stills.height, clip.matteOnly === true)
        // An animated caption's frames are what the export reads; a still one
        // has none, and must not inherit the edit's.
        const run = await bakers.textSequence(clip.text, key, stills.width, stills.height, fps, clip.duration, clip.matteOnly === true)
        baked.set(clip.id, {
          ...asset,
          path,
          ...stills,
          frames: run ? { pattern: run.pattern, count: run.frames } : undefined
        })
      } else if (clip.solid) {
        const { spec, width, height } = solidAsShown(clip, clip.solid, stills)
        const path = await bakers.solid(spec, key, width, height)
        baked.set(clip.id, { ...asset, path, width, height })
      } else if (clip.title) {
        const path = await bakers.title(clip.title, key, stills.width, stills.height)
        baked.set(clip.id, { ...asset, path, ...stills })
      }
    } catch (err) {
      // A moment's asset is empty until it is drawn: a bake that threw (no WebGL, a picture that would not
      // decode) leaves nothing an export could read, so the moment is left out and the shots beneath cut.
      if (clip.moment) dropped.add(clip.id)
      // A graphic's asset is empty the same way; its own line, since §6.4's regex refuses two self-drawn fields joined on one receiver.
      if (clip.graphic) dropped.add(clip.id)
      onError(clip, err)
    }
    if (drawn(clip)) control.progress?.(++done, total)
  }

  if (baked.size === 0 && dropped.size === 0) return project
  /*
   * Each drawn clip gets its OWN asset in the export's copy. A record only
   * one clip uses is replaced where it is, under its own id, as it always
   * was. A record several clips share (the two halves of a split card from
   * before splits gave the right half its own, a caption cut in two) gets a
   * clone per drawn clip under an id of its own, and that clip points at it:
   * repointing the shared record gave every clip over it the drawing of
   * whichever came LAST. The id is the record's with `-e<the clip's index>`,
   * characters asset ids already use, made unique against every id there.
   * Asset ids name no file and no ffmpeg label (render/plan.ts reads a
   * clip's asset through `clip.assetId` only; a depth bake, keyed by asset
   * id, is a photo's, never a drawn clip's).
   */
  const users = new Map<string, number>()
  for (const clip of project.clips) users.set(clip.assetId, (users.get(clip.assetId) ?? 0) + 1)
  const taken = new Set(project.assets.map((a) => a.id))
  const repointed = new Map<string, MediaAsset>()
  const clones: MediaAsset[] = []
  const ownAsset = new Map<string, string>()
  for (const [index, clip] of project.clips.entries()) {
    const mine = baked.get(clip.id)
    if (!mine) continue
    if ((users.get(clip.assetId) ?? 0) <= 1) {
      repointed.set(clip.assetId, mine)
      continue
    }
    let id = `${clip.assetId}-e${index}`
    while (taken.has(id)) id = `${id}e`
    taken.add(id)
    clones.push({ ...mine, id })
    ownAsset.set(clip.id, id)
  }
  /*
   * A dropped screen card's two keys are struck from the export's copy of its
   * recording in the same step (§6.16, "The export"), or the recording would
   * play hidden for the move's length; a key of the user's own stays.
   */
  const struck = strikeScreenCardKeys(project, project.clips.filter((c) => dropped.has(c.id) && isScreenCard(c)))
  return {
    ...struck,
    assets: [...project.assets.map((a) => repointed.get(a.id) ?? a), ...clones],
    clips: withOwnAssets(dropped.size > 0 ? struck.clips.filter((c) => !dropped.has(c.id)) : struck.clips, ownAsset)
  }
}

/** The edit as a frame of another shape has it: dots keep their part of the frame, as every whole card does. The very project when no clip changes. */
function inFrame(project: Project, frame: Size): Project {
  const { settings } = project
  if (settings.width * frame.height === settings.height * frame.width) return project
  const clips = project.clips.map((clip) => dotsAgain(clip, settings, frame))
  return clips.some((clip, i) => clip !== project.clips[i]) ? { ...project, clips } : project
}

/**
 * The card this export draws, and its size: the canvas's, and for a card cut
 * to a shape the shape's own box, as large as the clip shows it (cardShape.ts
 * `shapeAsShown`). What is measured in the canvas-sized picture keeps that
 * picture: a crop, a camera move, keys that zoom, a box that is filled, a box
 * of another shape than the canvas (one pulled by its side: a smaller picture
 * would be enlarged until it filled that), a blur, which takes in the colour
 * far outside the shape, and a card that is another clip's shape, which is
 * stretched whole over that clip.
 */
function solidAsShown(clip: Clip, spec: SolidSpec, canvas: Size): { spec: SolidSpec } & Size {
  const shape = cardShape(spec.shape)
  const { scale = 1, scaleY = scale, fit } = clip.transform ?? {}
  const byCanvas = clip.crop || clip.matteOnly || clip.motion || clip.keyframes?.zoom?.length || fit === 'cover' || Math.abs(scaleY / scale - 1) > 1e-6 || clip.mask?.mode === 'blur'
  if (!shape || byCanvas) return { spec, ...canvas }
  const shown = shapeAsShown(shape, canvas, scale)
  return { spec: { ...spec, shape: shown.shape }, width: shown.width, height: shown.height }
}

/** The clips, each one in `ownAsset` pointed at its own clone; the very array when there is none. */
function withOwnAssets(clips: Clip[], ownAsset: ReadonlyMap<string, string>): Clip[] {
  if (ownAsset.size === 0) return clips
  return clips.map((c) => {
    const id = ownAsset.get(c.id)
    return id === undefined ? c : { ...c, assetId: id }
  })
}

function sequenceAsset(asset: MediaAsset, run: NonNullable<Sequence>, size: Size, box?: Rect): MediaAsset {
  return {
    ...asset,
    path: run.pattern.replace('%05d', '00000'),
    ...size,
    frames: box ? { pattern: run.pattern, count: run.frames, box } : { pattern: run.pattern, count: run.frames }
  }
}
