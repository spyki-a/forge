import { faceOf, seenBox } from '../posters/label'
import { frameShape, LABELS } from '../posters/layouts'
import type { UnitRect } from '../reframe/types'
import { followKeys } from '../reframe/keys'
import { shapedScript } from '../render/textAnimation'
import { ASCENT, LINE_HEIGHT } from '../render/textLayout'
import { textInkReach, textStyleById } from '../render/textStyle'
import { clipEnd, type Clip, type Frames, type Project } from '../timeline'
import { CAPTION_MARGIN, REFERENCE_HEIGHT } from './ass'
import { captionLookStyles } from './looks'
import { captionClips } from './quiet'
import type { CaptionStyle } from './style'
import { captionTrack } from './timeline'

/**
 * How low the captions of a talk stand: under the chin of whoever talks (R93).
 * A card of one row has its place in the look, and where a face reaches further
 * down than that it lay on the mouth. So all of them go as much lower as the
 * lowest chin asks for, and no lower than a label may stand: a caption that
 * goes up and down with a head is looked at and not read.
 *
 * The faces are those the person finder saw where a line has a poster or a
 * label (`TalkPick.heads`); between them it is the same person in the same
 * place. With none the look's own place stands.
 *
 * Handed to the routes as the style they draw, and by its callers: the way to a
 * face goes through the export's planner, which reads captions/timeline.ts.
 */

/** Air between a chin and the letters, as a share of the frame's height. */
const AIR = 0.008
/** A tall face's capitals above their baseline, in ems (Anton's), and the marks over Hindi and Telugu letters. */
const CAPITALS = 0.86
const MARKS = 1
/** A picture that moves is looked at so often, in seconds. */
const LOOKS = 0.5

/** How far a card's letters reach above the foot of its row, as a share of the frame's height: the painter's own sum, with the spoken word at its size. */
function rise(look: CaptionStyle, capitals: number): number {
  const paint = textStyleById(look.textStyleId)?.base
  const px = (look.fontSize / REFERENCE_HEIGHT) * (paint?.sizeScale ?? 1)
  const round = look.textStyleId ? textInkReach(look.textStyleId, 1).user.top : look.outlineWidth / look.fontSize
  return px * (LINE_HEIGHT - ASCENT + capitals * Math.max(1, look.highlightScale) + round)
}

const moves = (project: Project, clip: Clip): boolean => !!clip.path?.length || clip.keyframes !== undefined || followKeys(project, clip, project.settings.fps) !== null

/** How far down the frame a chin comes while captions are there, as a share of its height; 0 where no face is known. */
function lowestChin(project: Project, clips: readonly Clip[]): number {
  const { width, height, fps } = project.settings
  const rooms = new Map<string, UnitRect>()
  for (const { said, heads } of project.talk?.lines ?? []) {
    for (const head of heads ?? []) {
      const [face, had] = [faceOf(head), rooms.get(said.asset)]
      const [x, y] = [Math.min(face.x, had?.x ?? 1), Math.min(face.y, had?.y ?? 1)]
      const ends = (one: UnitRect | undefined): [number, number] => (one ? [one.x + one.width, one.y + one.height] : [0, 0])
      const [[right, foot], [r, f]] = [ends(face), ends(had)]
      rooms.set(said.asset, { x, y, width: Math.max(right, r) - x, height: Math.max(foot, f) - y })
    }
  }
  let lowest = 0
  for (const clip of rooms.size > 0 ? clips : []) {
    const room = rooms.get(clip.assetId)
    const asset = room && project.assets.find((a) => a.id === clip.assetId)
    if (!room || !asset) continue
    const last = clipEnd(clip) - 1
    const step = moves(project, clip) ? Math.max(1, Math.round(LOOKS * fps)) : clip.duration
    for (let frame: Frames = clip.start; frame <= last; frame = frame === last ? last + 1 : Math.min(last, frame + step)) {
      const seen = seenBox(project, clip, asset, { width, height }, frame, room)
      if (seen && seen.x < 1 - CAPTION_MARGIN && seen.x + seen.width > CAPTION_MARGIN) lowest = Math.max(lowest, seen.y + seen.height)
    }
  }
  return lowest
}

/** The style with its captions under the chin of a talk, or the very same one: at the top, in the middle and at a margin of their own a person put them there. */
export function underTheChin(project: Project, style: CaptionStyle): CaptionStyle {
  if (style.position !== 'bottom' || project.captions?.overrides?.marginV !== undefined || !project.talk?.lines.some((pick) => pick.heads?.length)) return style
  const by = [project.tracks, project.transcripts, project.talk, project.assets, project.subjects, project.settings, project.captions?.looks, JSON.stringify(style)]
  const known = found.get(project.clips)
  if (known && by.every((one, i) => one === known.by[i])) return known.style
  const lower = lowered(project, style)
  found.set(project.clips, { by, style: lower })
  return lower
}
const found = new WeakMap<Project['clips'], { by: readonly unknown[]; style: CaptionStyle }>()

function lowered(project: Project, style: CaptionStyle): CaptionStyle {
  const track = captionTrack(project)
  const chin = track ? lowestChin(project, captionClips(project, track.id)) : 0
  if (chin === 0) return style
  const said = new Set(project.talk!.lines.map((pick) => pick.said.asset))
  const joined = project.talk!.lines.some((pick) => shapedScript(pick.words ?? '')) || [...said].some((asset) => project.transcripts[asset]?.words.some((w) => shapedScript(w.text)))
  const highest = Math.max(...captionLookStyles(project.captions, style).map((look) => rise(look, joined ? MARKS : CAPITALS)))
  const under = LABELS.find((l) => l.id === 'label-foot')!
  const { words } = under[frameShape(project.settings)]
  const foot = 'foot' in words ? words.foot : 1
  const marginV = Math.max(1 - foot, 1 - (chin + AIR + highest)) * REFERENCE_HEIGHT
  return marginV < style.marginV ? { ...style, marginV } : style
}
