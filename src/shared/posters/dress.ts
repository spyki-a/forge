import { scaleCrop } from '../render/crop'
import type { Clip, Project, TextSpec, Transform } from '../timeline'
import type { PrintLook } from '../cutout'
import { readInputs, shapeOf } from './build'
import { bringing, freshId, sweep, type PosterFiles } from './lay'
import { BIG_FACES, faceFor, type Face, type Measure } from './letters'
import { placeRow, type PosterSetting } from './pick'
import { colourOf, printWant, type PlacedPart, type PrintWant } from './place'
import type { PosterLook, PosterPick, PosterRole } from './types'

/**
 * Another look on the posters that are on the timeline: its colours, its dots,
 * the big word's letters. A press on Garden is one update and one Undo, and
 * what was changed by hand stays: every part is compared with what 3dit laid,
 * field by field, and only what is still as it was laid is changed.
 *
 * Two steps, because the pictures are printed in between: `dressPrints` says
 * which, `dressPosters` changes all of it at once.
 */
export type DressSetting = Omit<PosterSetting, 'look' | 'photos'>

export interface Dressed {
  project: Project
  /** To be drawn next, as after a Build. */
  solidClipIds: string[]
  textClipIds: string[]
}

/** The pictures to be printed before the posters can wear this look, each once. */
export function dressPrints(project: Project, to: PosterLook, setting: DressSetting): PrintWant[] {
  const wants = changesFor(project, to, setting).flatMap((c) => (c.print ? [[c.print.key, c.print] as const] : []))
  return [...new Map(wants).values()]
}

/** The project with its posters in this look; null while one of their pictures is not printed, which is so when the posters were changed meanwhile: ask `dressPrints` again. */
export function dressPosters(project: Project, to: PosterLook, setting: DressSetting, prints: PosterFiles['prints'], newId: (prefix: string) => string = freshId): Dressed | null {
  const changes = changesFor(project, to, setting)
  if (changes.some((c) => c.print && !prints.has(c.print.key))) return null
  const assets = bringing(project, newId)
  const by = new Map(changes.map(({ was, now, print }) => {
    if (!print) return [was, now] as const
    const [from, file] = [project.assets.find((a) => a.id === was.assetId)!, prints.get(print.key)!]
    const crop = now.crop && scaleCrop(now.crop, { width: from.width ?? 0, height: from.height ?? 0 }, file)
    return [was, { ...now, assetId: assets.print(print, { prints, props: new Map() }), ...(crop ? { crop } : {}) }] as const
  }))
  const clips = project.clips.map((c) => by.get(c) ?? c)
  const next: Project = { ...project, assets: assets.list, clips, ...(project.posters ? { posters: { ...project.posters, look: to } } : {}) }
  const redrawn = (field: 'solid' | 'text'): string[] => clips.flatMap((c, i) => (c[field] && c[field] !== project.clips[i][field] ? [c.id] : []))
  return { project: sweep(next, project, project.clips.filter((c, i) => clips[i].assetId !== c.assetId)), solidClipIds: redrawn('solid'), textClipIds: redrawn('text') }
}

/* -------------------------------------------------------- what changes on each */

interface Change {
  was: Clip
  now: Clip
  print?: PrintWant
}
/** What a clip was laid as, and what it would be laid as now. */
interface Pair {
  was: PlacedPart
  now: PlacedPart
}

function changesFor(project: Project, to: PosterLook, setting: DressSetting): Change[] {
  const from = project.posters?.look
  if (!from) return []
  const height = new Map(project.tracks.map((t, i) => [t.id, i]))
  const lines = new Map<string, Clip[]>()
  for (const c of project.clips) if (c.poster) lines.set(c.poster.line, [...(lines.get(c.poster.line) ?? []), c])
  return [...lines].flatMap(([line, clips]) => {
    const own = [...clips].sort((a, b) => (height.get(a.trackId) ?? 0) - (height.get(b.trackId) ?? 0))
    const pairs = pairsFor(own, project.posters!.lines.find((pick) => pick.id === line), from, to, setting)
    return own.flatMap((clip) => changeOf(project, clip, pairs.get(clip), from, to, setting) ?? [])
  })
}

/**
 * Each clip of a poster beside the part it was laid as, where the poster can
 * be placed anew from what it was laid from.
 *
 * Not every design holds a line in both kinds of letters, and a wall of words
 * may ask for other rows. Such a poster keeps the boxes it has and its words
 * are set in them (`refaced`); so it may stand on the timeline in either way,
 * and it goes back to its first one with its letters.
 */
function pairsFor(clips: readonly Clip[], pick: PosterPick | undefined, from: PosterLook, to: PosterLook, setting: DressSetting): Map<Clip, Pair> {
  const inputs = readInputs(clips[0].poster!.of)
  if (!inputs?.pick.design || inputs.shape !== shapeOf(setting.canvas)) return new Map()
  const placed = (look: PosterLook): PlacedPart[] | null => {
    const got = placeRow(inputs.line, { ...inputs.pick, id: '', ...(pick?.own ? { own: pick.own } : {}) }, { ...setting, look, photos: [] })
    return got.ok ? got.poster.parts : null
  }
  const others = { capitals: 'typed', typed: 'capitals' } as const
  /** As it is placed in the other letters, and then set in these. */
  const reset = (look: PosterLook): PlacedPart[] | null => {
    const other = { ...look, letters: others[look.letters] }
    return placed(other)?.map((part) => (part.text ? { ...part, text: refaced({ ...part.text, version: 1 }, other, look, setting.measure, setting.canvas.height) } : part)) ?? null
  }
  const matched = [placed(from), reset(from)].map((parts) => ({ parts, ...match(clips, parts ?? []) }))
  const own = matched[0].exact >= matched[1].exact
  const was = matched[own ? 0 : 1]
  if (!was.parts) return new Map()
  const alike = (parts: PlacedPart[] | null): PlacedPart[] | null => (parts?.length === was.parts!.length && parts.every((part, i) => part.part === was.parts![i].part) ? parts : null)
  const now = own ? (alike(placed(to)) ?? alike(reset(to))) : alike(to.letters === from.letters ? reset(to) : placed(to))
  return new Map(now ? [...was.at].map(([clip, i]) => [clip, { was: was.parts![i], now: now[i] }] as const) : [])
}

/** Which part each clip is, by its place and its words first: a shape that was deleted by hand must not hand its place to the next one. */
function match(clips: readonly Clip[], parts: readonly PlacedPart[]): { at: Map<Clip, number>; exact: number } {
  const at = new Map<Clip, number>()
  const free = new Set(parts.keys())
  const take = (clip: Clip, fits: (part: PlacedPart) => boolean): void => {
    const i = at.has(clip) ? undefined : [...free].find((k) => parts[k].part === clip.poster!.part && fits(parts[k]))
    if (i === undefined) return
    free.delete(i)
    at.set(clip, i)
  }
  for (const clip of clips) take(clip, (part) => samePlace(clip.transform, part.transform) && (!part.text || (!!clip.text && sameSetting(clip.text, part.text))))
  const exact = at.size
  for (const clip of clips) take(clip, () => true)
  return { at, exact }
}

const PLACE: readonly (keyof Transform)[] = ['x', 'y', 'scale', 'scaleY', 'rotation', 'fit']
const samePlace = (a: Transform, b: Transform): boolean => PLACE.every((key) => a[key] === b[key])
const SET: readonly (keyof Omit<TextSpec, 'version'>)[] = ['content', 'font', 'weight', 'tracking', 'uppercase', 'size', 'align', 'position', 'margin', 'offsetX', 'offsetY', 'leading', 'stroke']
const sameSetting = (a: Omit<TextSpec, 'version'>, b: Omit<TextSpec, 'version'>): boolean => SET.every((key) => a[key] === b[key])
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function changeOf(project: Project, clip: Clip, pair: Pair | undefined, from: PosterLook, to: PosterLook, setting: DressSetting): Change | null {
  const { role, edge } = clip.poster!
  /** A colour that is still the one its role had, in the role's new one. */
  const recoloured = (color: string, was: PosterRole | undefined, now = was): string => (was && now && color.toLowerCase() === colourOf(from, was) ? colourOf(to, now) : color)
  let now = clip
  if (pair && samePlace(clip.transform, pair.was.transform) && !samePlace(clip.transform, pair.now.transform)) now = { ...now, transform: { ...pair.now.transform, opacity: clip.transform.opacity } }
  if (pair && role !== pair.now.role && role === pair.was.role && pair.now.role) now = { ...now, poster: { ...now.poster!, role: pair.now.role } }

  if (clip.solid) {
    const color = recoloured(clip.solid.color, role, pair?.now.role)
    const shape = pair && same(clip.solid.shape, pair.was.card?.shape) ? pair.now.card?.shape : clip.solid.shape
    if (color !== clip.solid.color || !same(shape, clip.solid.shape)) now = { ...now, solid: { ...clip.solid, color, ...(shape ? { shape } : {}), version: clip.solid.version + 1 } }
  }
  if (clip.text) {
    const { text } = clip
    const laid = pair?.was.text
    const { leading: _, ...rest } = text
    const asLaid = !!laid && sameSetting(text, laid)
    const set = asLaid ? { ...rest, ...pair.now.text! } : refaced(text, from, to, setting.measure, setting.canvas.height)
    // In one look a word needs a line round it that it has not in another (`WIDE_EDGE`): that line comes and goes with its width.
    const line = asLaid && edge === pair.was.edge ? pair.now.edge : edge
    const next: TextSpec = { ...set, color: recoloured(text.color, role, pair?.now.role), strokeColor: recoloured(text.strokeColor, edge ?? role, line ?? pair?.now.role) }
    if (line !== edge) {
      const { edge: __, ...mark } = now.poster!
      now = { ...now, poster: { ...mark, ...(line ? { edge: line } : {}) } }
    }
    if (!same(next, text)) now = { ...now, text: { ...next, version: text.version + 1 } }
  }
  const print = printFor(project, clip, now, pair, from, to, setting)
  return now === clip && !print ? null : { was: clip, now, ...(print ? { print } : {}) }
}

/** The big word's other letters on a text that was changed by hand, or whose poster cannot be placed anew: as large as stand where the old ones stood. */
function refaced(text: TextSpec, from: PosterLook, to: PosterLook, measure: Measure, height: number): TextSpec {
  const [old, face] = [from, to].map((look) => faceFor(BIG_FACES[look.letters], text.content))
  const wears = (f: Face): boolean => text.font === f.font && text.weight === f.weight && text.uppercase === f.uppercase
  if (from.letters === to.letters || !wears(old)) return text
  const rows = text.content.split('\n').filter((row) => row.trim())
  if (rows.length === 0) return { ...text, ...face }
  const ink = (f: Face): { wide: number; up: number } => {
    const all = rows.map((row) => measure(row, f))
    return { wide: Math.max(...all.map((m) => m.right - m.left)), up: Math.max(...all.map((m) => m.up)) }
  }
  const [a, b] = [ink(old), ink(face)]
  const by = Math.min(a.wide / b.wide, a.up / b.up)
  // Its rows stay as far apart as they were, and its first one on its own baseline.
  const leading = text.leading === undefined ? undefined : Math.min(2, text.leading / by)
  return { ...text, ...face, size: Math.floor(text.size * by * height) / height, ...(leading ? { leading } : {}) }
}

/** The picture printed anew, or null where nothing on it changes. */
function printFor(project: Project, clip: Clip, now: Clip, pair: Pair | undefined, from: PosterLook, to: PosterLook, setting: DressSetting): PrintWant | null {
  const asset = project.assets.find((a) => a.id === clip.assetId)
  const cutout = asset?.cutout
  // Shown as a photo again, or printed from one that has left the project: neither can be printed.
  if (clip.poster!.part !== 'picture' || !cutout || !project.assets.some((a) => a.id === cutout.of)) return null
  const role = clip.poster!.role
  const swap = (color: string, was: PosterRole, becomes = was): string => (color.toLowerCase() === colourOf(from, was) ? colourOf(to, becomes) : color)
  const laid = pair?.was.print
  const look: PrintLook = {
    ...cutout.look,
    dot: laid ? (cutout.look.dot === laid.look.dot ? pair.now.print!.look.dot : cutout.look.dot) : cutout.look.dot === from.dot ? to.dot : cutout.look.dot,
    ink: swap(cutout.look.ink, 'ink'),
    paper: swap(cutout.look.paper, 'light'),
    ...(cutout.look.ground && role ? { ground: swap(cutout.look.ground, role, pair?.now.role) } : {})
  }
  const box = laid && same(cutout.box, laid.box) ? pair.now.print!.box : cutout.box
  if (same(look, cutout.look) && same(box, cutout.box)) return null
  const { width, height } = setting.canvas
  const size = { w: Math.abs(now.transform.scale) * width, h: Math.abs(now.transform.scaleY ?? now.transform.scale) * height }
  return printWant({ picture: { asset: cutout.of }, cut: cutout.cut, box, look }, size, setting.canvas)
}
