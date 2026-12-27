import type { Bakers } from '@shared/render/exportBake'
import { bakeText, bakeTextSequence } from './textCanvas'
import { bakePaperSequence } from './paperCanvas'
import { bakeCarouselSequence } from './carouselCanvas'
import { bakeMomentSequence } from './momentCanvas'
import { bakeGraphicSequence, screenTargetsAt } from './graphicCanvas'

/**
 * The canvas drawing an export's cards go through — the same functions the
 * editor's own rebake uses, handed to `bakeForExport` so that one draws into
 * files of the export's own and never writes to the edit. See
 * src/shared/render/exportBake.ts.
 */
export const liveBakers: Bakers = {
  moment: (spec, key, textures, width, height, frames, fps) =>
    bakeMomentSequence(spec, key, textures, width, height, frames, fps),
  text: (spec, key, width, height, asShape) => bakeText(spec, key, width, height, asShape),
  textSequence: (spec, key, width, height, fps, maxFrames, asShape) =>
    bakeTextSequence(spec, key, width, height, fps, maxFrames, asShape),
  solid: (spec, key, width, height) =>
    window.forge.renderSolid({ color: spec.color, opacity: spec.opacity, gradient: spec.gradient, shape: spec.shape, clipId: key, width, height }),
  title: (spec, key, width, height) =>
    window.forge.renderTitle({ template: spec.template, texts: spec.texts, clipId: key, width, height, pin: spec.pin === true }),
  paper: (spec, key, width, height, frames) => bakePaperSequence(spec, key, width, height, frames),
  carousel: (spec, key, photos, width, height, frames, fps) =>
    bakeCarouselSequence(spec, key, photos, width, height, frames, fps),
  // The box route only here, where the export says the clip is placed at the identity (docs/CLIPS.md §6.3).
  // A screen card's frames are pulled first (§6.16): a pull that fails rejects, and the export drops the card and strikes its keys.
  graphic: async (spec, style, key, width, height, frames, fps, targetsAt, boxAllowed, footage) =>
    bakeGraphicSequence(spec, style, key, width, height, frames, fps, footage ? await screenTargetsAt(footage, targetsAt) : targetsAt, boxAllowed)
}
