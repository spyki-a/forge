import { appPropFile } from '../assets/catalog'
import { drawsItself } from '../edit/recipes'
import { animationFrames, piecesOf, textAnimationById } from '../render/textAnimation'
import { addTrack, type Clip, type Frames, type MediaAsset, type Project } from '../timeline'
import { arrange, early, runsOn, slides, type Lane } from './arrange'
import { planPosters, songUnder, type PosterRow } from './build'
import type { PrintedFile } from '../cutoutCalls'
import type { Clock } from './clock'
import type { PlacedPart, PrintWant } from './place'
import { isFilm } from './types'
import { withItsSong } from './songAgain'
import { songsWhole } from './songWhole'
import { bigAt, tailAt } from './times'

/**
 * Posters to ordinary clips on the timeline, and the same again after a line
 * was changed. All of it is worked out on one project and handed back whole,
 * so the store has ONE update and the person one Undo.
 *
 * They move as in the film the owner saw: the new ground and its shapes slide
 * in over the old one with the picture and the small words on them, the big
 * word lands a moment later and what follows it after that, and the old words
 * and picture end on the cut. Each of these is a transition or an animation of
 * its clip, which the person already knows how to change.
 */

const framesAt = (n: number, fps: number): Frames => Math.max(1, Math.round((n * fps) / 30))
/** What comes another way than its ground settles this long after it. The picture and what hides its straight edge are one piece: a frame between them, and the edge is seen. */
const OWN_WAY_LATER = 1
/** This share of the frame may show on that one frame before the cut. */
const SEEN_EARLY = 0.02

/** The files the posters need, made before they are laid. */
export interface PosterFiles {
  /** Each print on disk, by `PrintWant.key`. Of a video there is none before it is laid (films.ts). */
  prints: ReadonlyMap<string, PrintedFile>
  /** For each prop that is printed, by its name, the asset the Library places it as. The project's own is used when it has that file. */
  props: ReadonlyMap<string, MediaAsset>
}

export interface Laid {
  project: Project
  /** The colour cards and the words the store draws next, as it does for every card. */
  solidClipIds: string[]
  textClipIds: string[]
  /** Said when it is done; or the reason nothing was, and then the project is the one that was handed in. */
  note: string
  done: boolean
}

export const NOT_PRINTED = 'The pictures are not printed yet.'
/** A Build that made no poster anew. */
const IN_STEP = { song: 'The posters are on the beats of the song.', voice: 'The posters are on your voice.', length: 'The posters are in step with your lines again.' }

let minted = 0
/** Letters, digits and hyphens, as every clip's id (sanitize.ts isClipKey). */
export const freshId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(minted++).toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** What the posters put among the project's assets, whose list this is. A file that is there already is not brought twice. */
export interface Bringing {
  list: MediaAsset[]
  /** A card the app draws: it has no file until it is drawn. */
  card(id: string, name: string, duration: Frames): string
  /** A print, and beside it the prop it was made from: the Trimmer's Photo goes back to it. Of a video its place, with no file, while none is made. */
  print(want: PrintWant, files: PosterFiles): string
  /** One of the app's props, as it is. */
  prop(name: string, files: PosterFiles): string
}

export function bringing({ assets, settings: { fps, width, height } }: Pick<Project, 'assets' | 'settings'>, newId: (prefix: string) => string): Bringing {
  const list = [...assets]
  const still = { kind: 'image', durationFrames: Math.round(fps * 10), width, height, fps: null, hasVideo: true, hasAudio: false, size: 0 } as const
  const bring = (path: string, made: () => MediaAsset): MediaAsset => {
    const known = list.find((a) => a.library === true && a.path === path)
    if (known) return known
    const asset = made()
    list.push(asset)
    return asset
  }
  return {
    list,
    card(id, name, duration) {
      list.push({ ...still, id, path: '', name, durationFrames: Math.max(duration, still.durationFrames) })
      return id
    },
    prop(name, files) {
      const asset = files.props.get(name)!
      return bring(asset.path, () => asset).id
    },
    print({ key, picture, cut, box, look, film, ...size }, files) {
      const prop = 'prop' in picture ? files.props.get(picture.prop) : undefined
      const source = 'asset' in picture ? list.find((a) => a.id === picture.asset) : prop && bring(prop.path, () => prop)
      const file = files.prints.get(key)
      const { path, width, height } = file ?? { path: '', ...size }
      const made = (): MediaAsset => ({
        ...still, ...(isFilm(picture) ? ({ kind: 'video', fps } as const) : {}), id: newId('print'), path, name: `${source?.name ?? ('prop' in picture ? picture.prop : 'Picture')} (printed dots)`, width, height, size: file?.size ?? 0,
        ...(file?.frames ? { durationFrames: file.frames } : {}),
        ...(file?.matte ? { matte: file.matte } : {}),
        ...(source?.credit ? { credit: source.credit } : {}),
        library: true,
        ...(source ? { cutout: { of: source.id, ...(film ? { film } : {}), cut, box, look } } : {})
      })
      if (file) return bring(path, made).id
      // Two that have no file yet are not one.
      const asset = made()
      list.push(asset)
      return asset.id
    }
  }
}

export function layPosters(
  project: Project,
  rows: readonly PosterRow[],
  files: PosterFiles,
  { again, clock, newId = freshId }: { again?: ReadonlySet<string>; clock?: Clock; newId?: (prefix: string) => string } = {}
): Laid {
  const plan = planPosters(project, rows, { again, clock })
  const nothing = (note: string): Laid => ({ project, solidClipIds: [], textClipIds: [], note, done: false })
  if (plan.problem) return nothing(plan.problem)
  const talk = clock?.by === 'talk' ? clock : null
  const room = arrange(project, rows, plan.rows, { ...plan, ...(talk ? { live: true as const, shown: talk.shown } : {}) })
  if (room.blocks.some((b) => b.row?.poster.prints.some((want) => !isFilm(want.picture) && !files.prints.has(want.key)) || b.row?.poster.parts.some((part) => part.prop && !files.props.has(part.prop)))) return nothing(NOT_PRINTED)

  const { fps } = project.settings
  let next = project
  const made = new Map<Lane, string>()
  room.order.forEach((lane, i) => {
    if (typeof lane === 'string') return
    const above = room.order.slice(i + 1).find((other) => typeof other === 'string')
    const { tracks } = next
    next = addTrack(next, 'video', above === undefined ? 'top' : { below: above as string })
    made.set(lane, next.tracks.find((t) => !tracks.includes(t))!.id)
  })
  const fresh = new Set(made.values())
  if (fresh.size > 0) next = { ...next, tracks: next.tracks.map((t) => (fresh.has(t.id) ? { ...t, posters: true as const } : t)) }
  const trackOf = (lane: Lane): string => made.get(lane) ?? (lane as string)

  const assets = bringing(project, newId)
  const solidClipIds: string[] = []
  const textClipIds: string[] = []
  const clips = room.clips.map((c) => (room.moves.has(c.id) ? { ...c, trackId: trackOf(room.moves.get(c.id)!) } : c))
  room.blocks.forEach(({ line, row, from, to }, nth) => {
    if (!row) return
    const next = room.blocks[nth + 1]
    // Over a live video a poster slides in as over another one, but for one that shows the person themselves: beside the live face there would be a second.
    const over = room.over.has(line) || (talk !== null && !talk.shown.has(line))
    const under = room.over.has(next?.line ?? '')
    const lanes = room.lanes.get(line)!
    const { parts, design } = row.poster
    const sheet = sheetWay(parts, nth, project.settings)
    const alone = !parts.some((p) => p.when === 'first' && (p.text || p.print))
    const lead = parts.flatMap((p) => (p.part === 'lead' && p.text ? [p.text.content] : [])).join(' ')
    const big = room.spans.get(line)?.bigAt ?? bigAt(lead, alone, to - from, fps)
    parts.forEach((part, lane) => {
      const { start, comes } = arrival(part, { from, to, over, sheet, ground: parts[0].comes, big, fps })
      const duration = to - start + (part.part === 'ground' && under ? runsOn(fps) : 0)
      const id = newId('poster')
      const assetId = part.print ? assets.print(part.print, files) : part.prop ? assets.prop(part.prop, files) : assets.card(`${id}-asset`, part.text ? part.text.content.replace(/\n/g, ' ') : 'Colour', duration)
      if (part.text) textClipIds.push(id)
      if (part.card) solidClipIds.push(id)
      // What comes with the sheet lies on it already; of the rest the big words shrink onto their place and the others rise to it.
      // On a label each stands on a card as large as itself, and the live face is behind: a word that comes to it leaves the card empty first, and a larger one hangs over its edges.
      const animationId = part.when === 'first' || row.poster.layout.live ? undefined : part.when === 'big' ? 'zoom-out' : 'rise'
      clips.push({
        id, assetId, trackId: trackOf(lanes[lane]), start, duration, inPoint: 0, volume: 1, transform: { ...part.transform }, color: { brightness: 0, contrast: 1, saturation: 1 },
        ...(comes ? { transitionIn: comes } : {}),
        ...(part.text ? { text: { ...part.text, ...(animationId ? { animationId } : {}), version: 1 } } : {}),
        ...(part.card ? { solid: { color: part.card.color, opacity: 1, version: 1, ...(part.card.shape ? { shape: part.card.shape } : {}) } } : {}),
        poster: { line, part: part.part, design, of: row.of, ...(part.role ? { role: part.role } : {}), ...(part.edge ? { edge: part.edge } : {}), ...(talk ? { talk: true as const } : {}), ...(part.when === 'first' ? {} : { later: (start - from) / fps }) }
      })
    })
  })

  const built = new Map(room.blocks.flatMap((b) => (b.row ? [[b.line, b.row.of] as const] : [])))
  // One that only got another time was laid from those inputs too.
  rows.forEach((row, i) => plan.rows[i] === 'time' && built.set(row.pick.id, row.of))
  // Nothing is ever shorter than a frame, whatever stood here: one such clip and ffmpeg makes no film at all.
  next = { ...next, assets: assets.list, clips: clips.map((c) => (c.duration >= 1 ? c : { ...c, duration: 1 })) }
  const by = plan.spans && clock && clock.by !== 'length' ? (clock.by === 'talk' ? 'voice' : clock.by) : null
  const seconds = (frame: Frames): number => Math.round((frame / fps) * 1000) / 1000
  const at = new Map(room.blocks.map(({ line, from, to }) => {
    const asked = room.spans.get(line)?.asked
    return [line, by && { by, from: seconds(from), to: seconds(asked === undefined ? to : from + asked) }]
  }))
  if (next.posters) {
    const lines = next.posters.lines.map((pick) => {
      if (!built.has(pick.id)) return pick
      const { at: _, ...rest } = pick
      const now = { ...rest, built: built.get(pick.id)!, ...(at.get(pick.id) ? { at: at.get(pick.id)! } : {}) }
      return pick.built === now.built && !pick.at && !now.at ? pick : now
    })
    next = { ...next, posters: { ...next.posters, lines } }
  }
  next = withoutEmpty(sweep(next, project, room.removed))
  // What lies under a talk is the person's film, and it does not end with a poster.
  const ended = clock && !talk ? songUnder(next, room.blocks, clock) : null
  if (ended) next = ended.project
  const made2 = room.blocks.flatMap((b) => (b.row ? [b.row] : []))
  if (talk) {
    const labels = made2.filter((row) => row.poster.layout.live).length
    const count = (n: number, one: string): string[] => (n === 0 ? [] : [`${n} ${one}${n === 1 ? '' : 's'}`])
    const what = [...count(made2.length - labels, 'poster'), ...count(labels, 'label')].join(' and ')
    return { project: next, solidClipIds, textClipIds, note: what ? `${what} placed over your video, as ordinary clips.` : 'The posters are with your words again.', done: true }
  }
  const laid = made2.length
  const note = `${laid === 0 ? IN_STEP[by ?? 'length'] : `${laid} ${laid === 1 ? 'poster' : 'posters'} placed${room.after ? ' after your video' : ''}, as ordinary clips.`}${ended?.said ? ` ${ended.said}` : ''}`
  return { project: next, solidClipIds, textClipIds, note, done: true }
}

/** Where these clips of one poster stand whole: each has come in, by its transition or word by word. In one that ends before that, its last frame. */
export function standsWhole(clips: readonly Clip[], fps: number): Frames {
  const still = clips.map(({ start, transitionIn, text }) => {
    const moves = textAnimationById(text?.animationId)
    return start + Math.max(transitionIn?.durationFrames ?? 0, moves ? animationFrames(moves, fps, piecesOf(text!.content, moves.scope).length) : 0)
  })
  return Math.min(Math.max(...still), Math.min(...clips.map((c) => c.start + c.duration)) - 1)
}

/**
 * Where a sheet comes from: every third one from below, as in the film, and the
 * others from the right. A turned block reaches past the frame to fill its
 * corners, and on the frame before the cut, when the sheet stands right beside
 * the picture, that much of it lay over the last poster (a third of its width,
 * seen in the first film made here): then it comes from the side where less does.
 */
function sheetWay(parts: readonly PlacedPart[], nth: number, { width, height }: { width: number; height: number }): 'slide-up' | 'slide-left' {
  const past = { 'slide-left': 0, 'slide-up': 0 }
  for (const { box, turn, when, comes } of parts) {
    if (when !== 'first' || comes !== 'sheet') continue
    const [cos, sin] = [Math.cos, Math.sin].map((of) => Math.abs(of((turn * Math.PI) / 180)))
    past['slide-left'] = Math.max(past['slide-left'], ((box.w * cos + box.h * sin - box.w) / 2 - box.x) / width)
    past['slide-up'] = Math.max(past['slide-up'], ((box.h * cos + box.w * sin - box.h) / 2 - box.y) / height)
  }
  const [way, other] = nth % 3 === 2 ? (['slide-up', 'slide-left'] as const) : (['slide-left', 'slide-up'] as const)
  return past[way] > SEEN_EARLY && past[other] < past[way] ? other : way
}

/** When a part begins, and the slide it comes with. */
function arrival(part: PlacedPart, at: { from: Frames; to: Frames; over: boolean; sheet: string; ground: PlacedPart['comes']; big: Frames; fps: number }): { start: Frames; comes?: Clip['transitionIn'] } {
  const { from, to, over, sheet, ground, big, fps } = at
  if (part.when !== 'first') {
    return { start: from + (part.when === 'after' ? tailAt(big, to - from, fps) : big) }
  }
  if (!over || part.comes === 'cut') return { start: from }
  const id = part.comes === 'sheet' ? sheet : part.comes === 'above' ? 'slide-down' : 'slide-up'
  const frames = slides(fps) + (part.comes === ground ? 0 : framesAt(OWN_WAY_LATER, fps))
  return { start: Math.max(0, from - early(fps)), comes: { id, durationFrames: Math.min(frames, to - from), anchored: true } }
}

/* --------------------------------------------------------- what leaves with it */

/** A prop the app brought for a picture. One the person has put into a folder is theirs: Upload shows it, and nothing here takes it away. */
const isBroughtProp = (a: MediaAsset): boolean => a.library === true && !a.cutout && a.folder === undefined

/** The assets of clips that are gone, when nothing shows them any more: what was drawn or printed for them, and a prop that only they or those prints were made from. Never a file of the person's. */
export function sweep(project: Project, before: Pick<Project, 'assets'>, removed: readonly Clip[]): Project {
  const used = new Set(project.clips.map((c) => c.assetId))
  const left = removed.filter((c) => !used.has(c.assetId))
  const ours = new Set(before.assets.filter((a) => a.cutout).map((a) => a.id))
  const gone = new Set(left.filter((c) => drawsItself(c) || ours.has(c.assetId)).map((c) => c.assetId))
  const rest = project.assets.filter((a) => !gone.has(a.id))
  // A picture that was made a photo again (the Trimmer's Photo) shows the prop itself.
  const from = new Set([...left.map((c) => c.assetId), ...before.assets.flatMap((a) => (gone.has(a.id) && a.cutout ? [a.cutout.of] : []))])
  const asked = new Set(rest.flatMap((a) => (a.cutout ? [a.cutout.of] : [])))
  const assets = rest.filter((a) => !(isBroughtProp(a) && from.has(a.id) && !asked.has(a.id) && !used.has(a.id)))
  return assets.length === project.assets.length ? project : { ...project, assets }
}

/**
 * What an edit did to the posters, done to what was made for them: the store's
 * `update` runs it after every one. A clip of a poster that is gone, by any
 * press, takes with it what no other clip shows. Until it did, ten posters
 * deleted by hand came back into Upload as fifty tiles, and the cards and words
 * among them could only be taken out one by one.
 */
export function sweepPosters(before: Project, edited: Project): Project {
  const after = withItsSong(before, edited)
  if (before.clips === after.clips || !before.clips.some((c) => c.poster)) return after
  const now = new Set(after.clips.map((c) => c.id))
  const gone = before.clips.filter((c) => c.poster && !now.has(c.id))
  if (gone.length === 0) return after
  const swept = sweep(after, before, gone)
  // With the last of them the song has nothing left to end with, and no Clear is there to give it back. Those of a talk never ended one.
  return after.clips.some((c) => c.poster && !c.poster.talk) ? swept : songsWhole(swept, true)
}

/** The tracks made for posters, when nothing is on them any more. One video track always stays. */
export function withoutEmpty(project: Project): Project {
  const full = new Set(project.clips.map((c) => c.trackId))
  const tracks = project.tracks.filter((t) => !t.posters || full.has(t.id))
  return tracks.length === project.tracks.length || !tracks.some((t) => t.kind === 'video') ? project : { ...project, tracks }
}

/** Every poster off the timeline, with what was drawn for them and the tracks they brought, and a song that was ended with them whole again. The lines and what was chosen for them stay, and the next Build makes them all. */
export function clearPosters(project: Project): Project {
  const removed = project.clips.filter((c) => c.poster)
  const { posters } = project
  if (removed.length === 0 && !posters?.lines.some((pick) => pick.built !== undefined)) return project
  const lines = posters?.lines.map((pick) => {
    const { built, at, ...rest } = pick
    return built === undefined && at === undefined ? pick : rest
  })
  const next: Project = { ...project, clips: project.clips.filter((c) => !c.poster), ...(posters && lines ? { posters: { ...posters, lines } } : {}) }
  const left = withoutEmpty(withoutPrints(sweep(next, project, removed)))
  return removed.length > 0 && removed.every((c) => c.poster!.talk) ? left : songsWhole(left, true)
}

/** Without the prints and the app's own props that no clip shows: a copy of a poster's picture is the person's own clip, and leaves them there when it goes. */
function withoutPrints(project: Project): Project {
  const used = new Set(project.clips.map((c) => c.assetId))
  const shown = project.assets.filter((a) => !(a.cutout && a.library) || used.has(a.id))
  const asked = new Set(shown.flatMap((a) => (a.cutout ? [a.cutout.of] : [])))
  const assets = shown.filter((a) => !(isBroughtProp(a) && appPropFile(a.path)) || used.has(a.id) || asked.has(a.id))
  return assets.length === project.assets.length ? project : { ...project, assets }
}

/**
 * What the app made for the posters, by its asset: their cards and words, their
 * prints, and the app's props those were printed from. Upload does not show
 * them: ten posters are sixty tiles, and between them the person's own photos
 * are not found. One that is used for anything else as well is the person's,
 * and so is a prop they have put into a folder.
 */
export function madeForPosters({ assets, clips }: Pick<Project, 'assets' | 'clips'>): Set<string> {
  const theirs = new Set([...clips.flatMap((c) => (c.poster ? [] : [c.assetId])), ...assets.flatMap((a) => (a.folder !== undefined && !a.cutout ? [a.id] : []))])
  const library = new Set(assets.flatMap((a) => (a.library ? [a.id] : [])))
  const made = new Set(clips.flatMap((c) => (c.poster && !theirs.has(c.assetId) && (drawsItself(c) || library.has(c.assetId)) ? [c.assetId] : [])))
  const from = new Set(assets.flatMap((a) => (made.has(a.id) && a.cutout ? [a.cutout.of] : [])))
  for (const a of assets) if (from.has(a.id) && !theirs.has(a.id) && library.has(a.id) && appPropFile(a.path)) made.add(a.id)
  return made
}

/** How many posters stand on the timeline. */
export const posterCount = (project: Pick<Project, 'clips'>): number => new Set(project.clips.flatMap((c) => (c.poster ? [c.poster.line] : []))).size
