import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { Clip, MediaAsset, Project } from '@shared/timeline'
import { LIVE_DRAWN_FIELDS, drawsItself, ownAssetFor } from '@shared/edit/recipes'
import { isLocalAbsolutePath } from '@shared/localPath'
import { lookKey } from '@shared/render/cardColour'
import { appFolderRebased } from '@shared/project/relink'
import { RASTER_FOLDER } from '@shared/assets/catalog'
import { preparePlaceableFile, rasterName } from './assets/place'
import { loadCatalog } from './assets/scan'
import { ensureLooks } from './looks'
import { renameWithRetry } from './net/fetchFile'
import { renderSolid, renderTitle, templateFile, titleFile } from './titles'

/**
 * What the app drew for a project, made on this computer when it opens
 * (docs/POLISH.md Round 10, items 10.6 to 10.8).
 *
 * A designed title, a colour card and an adjustment layer's clear square are
 * pictures the app drew into its own folder, named by the CLIP. Opened on
 * another computer they were not there, and Export refused the edit; and a
 * project copied with Save As has the same clip ids, so the copy's title
 * was the first project's picture too. Here each is put on a picture named by
 * its CONTENTS (`titles/kept/<hash>.png`), drawn only when that file is not
 * there. Nothing is ever drawn over: main reads a project before the person
 * has answered the save question, so the project still open may be standing on
 * any file that is there now.
 *
 * An emoji's picture (assets/place.ts) is made again the same way, from the
 * Library entry it is named after, and a built-in look is named here.
 *
 * Nothing of the project names a file: a hash does, in a folder no clip id
 * can name (an id holds no separator). A record that names a share is left as
 * it is, unread (docs/SECURITY.md §13). A picture that cannot be drawn leaves
 * its clip exactly as it came, which is the message; nothing is logged, since
 * a title's words would be in the line.
 */

/** Cards whose picture IS there are drawn again too (10.8); the session may switch this off alone if a first open measures badly on Windows. */
export const REDRAW_PRESENT_CARDS = true

/** How many different pictures one open draws for cards whose file is there; the rest keep today's until the next open. Missing ones are always drawn. */
export const PRESENT_CARDS_AT_ONCE = 300

/** In every kept name: raise it when titles.ts draws the same words or colours another way. 2: a colour card is exactly the canvas's size (renderSolid). */
const DRAWING_VERSION = 2

/** Drawn side by side; each is one picture in memory. */
const AT_ONCE = 4

/** No card is drawn past this many pixels: a project file sets the canvas, and this runs without a press. 8K is a third of it. */
const MAX_PIXELS = 100_000_000

const there = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

async function eachOf<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) await work(items[next++])
    })
  )
}

/** Each picture being drawn now, by its file: two templates of one text, or two opens at once, wait for one drawing. */
const making = new Map<string, Promise<string>>()

interface Kept {
  file: string
  /** Draws it, whole or not at all: under a name of its own, then renamed onto `file`. */
  make: () => Promise<string>
}

function kept(inputs: unknown[], draw: (clipId: string) => Promise<string>): Kept {
  const key = createHash('sha1').update(JSON.stringify([DRAWING_VERSION, ...inputs])).digest('hex')
  const file = join(app.getPath('userData'), 'titles', 'kept', `${key}.png`)
  const make = async (): Promise<string> => {
    if (await there(file)) return file
    const part = `kept-${key}-${randomUUID()}`
    try {
      await mkdir(dirname(file), { recursive: true })
      await renameWithRetry(await draw(part), file)
    } catch (err) {
      await rm(titleFile(part, '.png'), { force: true }).catch(() => undefined)
      // Another window or a held file: the picture is what matters, not who put it there.
      if (!(await there(file))) throw err
    }
    return file
  }
  return {
    file,
    make: () => {
      const running = making.get(file) ?? make().finally(() => making.delete(file))
      making.set(file, running)
      return running
    }
  }
}

/** A title or a colour card: the clips that draw themselves and are shown from the drawn FILE (the rest the editor draws live). */
const isCard = (c: Clip): boolean => drawsItself(c) && !LIVE_DRAWN_FIELDS.some((field) => Boolean(c[field]))

/** A title's or a colour card's picture, as titles.ts draws it for the editor (store.ts drawCardNow): the same words at the same size. */
async function cardPicture(clip: Clip, width: number, height: number): Promise<Kept> {
  if (clip.solid) {
    const { color, opacity, gradient, shape } = clip.solid
    return kept(['solid', color, opacity, width, height, ...lookKey(clip.solid)], (clipId) =>
      renderSolid({ color, opacity, gradient, shape, clipId, width, height })
    )
  }
  const { template, texts, pin } = clip.title!
  // The template's own text is in the name, so an updated Library draws its titles again.
  const svg = await readFile(templateFile(template), 'utf8')
  return kept(['title', svg, texts, pin === true, width, height], (clipId) =>
    renderTitle({ template, texts, clipId, width, height, pin: pin === true })
  )
}

/** An adjustment layer's picture is never seen, only opened: one clear square serves them all. */
const clearSquare = (): Kept =>
  kept(['solid', '#000000', 0, 16, 16], (clipId) => renderSolid({ color: '#000000', opacity: 0, clipId, width: 16, height: 16 }))

/** Every file the record names is on this computer, or not named. */
const namesOnlyLocal = (a: MediaAsset): boolean =>
  [a.path, a.source, a.matte, a.frames?.pattern].every((p) => p === undefined || p === '' || isLocalAbsolutePath(p))

/** The clip's look is not read, or its file is here. On a picture found again without it, Export would start and die on the look, where a missing one is refused in words. */
const lookIsHere = async (c: Clip): Promise<boolean> => {
  const look = c.color?.lut
  return !look || !(look.intensity > 0) || (isLocalAbsolutePath(look.file) && (await there(look.file)))
}

const isMissing = async (a: MediaAsset): Promise<boolean> => a.offline === true || a.path === '' || !(await there(a.path))

/** The record on another picture. What described the old file goes; its id, name, size and length stay. */
function pointedAt(a: MediaAsset, path: string, size: { width?: number; height?: number } = {}): MediaAsset {
  const { offline: _o, source: _s, matte: _m, frames: _f, relativeTo: _r, ...rest } = a
  return { ...rest, path, ...size }
}

/** The picture a title or colour card's file was named after its clip: `…/titles/<clip id>.png`, in either system's shape. */
const namedAfter = (a: MediaAsset, clip: Clip): boolean => a.path.split(/[\\/]/).pop() === `${clip.id}.png`

type Users = Map<string, Clip[]>

function usersOf(project: Project): Users {
  const users: Users = new Map()
  for (const c of project.clips) {
    const over = users.get(c.assetId)
    if (over) over.push(c)
    else users.set(c.assetId, [c])
  }
  return users
}

/**
 * Each built-in look a clip names in the other computer's app folder, named
 * here instead: the looks are the app's own files (looks.ts), the same on
 * every computer. A person's own look is not one, and is left.
 */
async function withLooksHere(project: Project): Promise<Project> {
  const root = join(app.getPath('userData'), 'looks')
  const here = new Map<string, string>()
  for (const c of project.clips) {
    const file = c.color?.lut?.file
    if (!file || here.has(file) || !isLocalAbsolutePath(file)) continue
    const [candidate] = appFolderRebased(file, [root])
    if (candidate === undefined || (await there(file))) continue
    await ensureLooks().catch(() => [])
    if (await there(candidate)) here.set(file, candidate)
  }
  if (here.size === 0) return project
  return {
    ...project,
    clips: project.clips.map((c) => {
      const file = c.color?.lut ? here.get(c.color.lut.file) : undefined
      return file === undefined ? c : { ...c, color: { ...c.color, lut: { ...c.color.lut!, file } } }
    })
  }
}

/** Every title and colour card on the picture of its own words. A missing one whose look is not here stays missing (lookIsHere). */
async function withCardsHere(project: Project): Promise<Project> {
  const { width, height } = project.settings
  if (!(width * height <= MAX_PIXELS)) return project
  const byId = new Map(project.assets.map((a) => [a.id, a]))
  const users = usersOf(project)

  const missing = new Set<string>()
  await eachOf(
    [...users].filter(([id, over]) => byId.has(id) && namesOnlyLocal(byId.get(id)!) && over.some(isCard)),
    async ([id]) => {
      if (await isMissing(byId.get(id)!)) missing.add(id)
    }
  )

  const lookless = new Set<Clip>()
  for (const id of missing) for (const c of users.get(id)!) if (!(await lookIsHere(c))) lookless.add(c)

  // One drawing for one spec, however many clips have it.
  const groups = new Map<string, Clip[]>()
  for (const c of project.clips) {
    const a = byId.get(c.assetId)
    if (!isCard(c) || !a || !namesOnlyLocal(a) || lookless.has(c)) continue
    if (!REDRAW_PRESENT_CARDS && !missing.has(a.id)) continue
    const spec = JSON.stringify(c.solid ? [c.solid.color, c.solid.opacity, ...lookKey(c.solid)] : [c.title!.template, c.title!.texts, c.title!.pin === true])
    const same = groups.get(spec)
    if (same) same.push(c)
    else groups.set(spec, [c])
  }
  // By the clip itself, not its id: nothing holds a project file to one clip per id.
  const files = new Map<Clip, string>()
  let left = PRESENT_CARDS_AT_ONCE
  await eachOf([...groups.values()], async (same) => {
    try {
      const picture = await cardPicture(same[0], width, height)
      if (!same.some((c) => missing.has(c.assetId)) && !(await there(picture.file)) && left-- <= 0) return
      const file = await picture.make()
      for (const c of same) files.set(c, file)
    } catch {
      // This one stays as it came; the others are drawn.
    }
  })

  const records = new Map<string, MediaAsset>()
  const own: MediaAsset[] = []
  const movedTo = new Map<Clip, string>()
  for (const [assetId, over] of users) {
    const drawn = over.filter((c) => files.has(c))
    if (drawn.length === 0) continue
    const record = byId.get(assetId)!
    const rest = over.filter((c) => !files.has(c))
    /*
     * What the shared record itself becomes. One already on a card's own
     * picture stays. One every user was drawn for, or whose file is gone and
     * whose other users only show it (the card dragged from Upload a second
     * time), becomes the picture of the clip it was named after. Any other
     * keeps its file, for the user that still needs it.
     */
    let base = !missing.has(assetId) && drawn.some((c) => files.get(c) === record.path) ? record.path : null
    if (base === null && (rest.length === 0 || (missing.has(assetId) && rest.every((c) => !drawsItself(c) && !c.adjustment && !lookless.has(c))))) {
      base = files.get(drawn.find((c) => namedAfter(record, c)) ?? drawn[0])!
      records.set(assetId, pointedAt(record, base, { width, height }))
    }
    for (const c of drawn) {
      const file = files.get(c)!
      if (file === base) continue
      const copy = ownAssetFor(project, c)
      if (!copy) continue
      own.push(pointedAt(copy, file, { width, height }))
      movedTo.set(c, copy.id)
    }
  }
  if (records.size === 0 && own.length === 0) return project
  return {
    ...project,
    assets: [...project.assets.map((a) => records.get(a.id) ?? a), ...own],
    clips: movedTo.size === 0 ? project.clips : project.clips.map((c) => (movedTo.has(c) ? { ...c, assetId: movedTo.get(c)! } : c))
  }
}

/**
 * Every adjustment layer whose clear square is not here, on this computer's.
 * One whose look is not here stays missing, as it came (lookIsHere).
 */
async function withAdjustmentsHere(project: Project): Promise<Project> {
  const byId = new Map(project.assets.map((a) => [a.id, a]))
  const records = new Map<string, MediaAsset>()
  for (const [assetId, over] of usersOf(project)) {
    const a = byId.get(assetId)
    // The layer's square placed again from Upload is a plain picture over the same record, and follows it; a photo is never the app's.
    const itsOwn = (c: Clip): boolean => c.adjustment === true || (a?.library === true && !drawsItself(c))
    if (!a || !over.some((c) => c.adjustment) || !over.every(itsOwn) || !namesOnlyLocal(a) || !(await isMissing(a))) continue
    let graded = true
    for (const c of over) if (!(await lookIsHere(c))) graded = false
    if (!graded) continue
    const file = await clearSquare().make().catch(() => null)
    if (file !== null) records.set(assetId, pointedAt(a, file, { width: 16, height: 16 }))
  }
  return records.size === 0 ? project : { ...project, assets: project.assets.map((a) => records.get(a.id) ?? a) }
}

/** The raster a missing emoji's record names (`…/raster/<16 hex>.png`, assets/place.ts), or null for any other file: only such a name is ever looked up. */
function rasterAsked(a: MediaAsset): string | null {
  if (!a.offline || a.kind !== 'image' || a.source !== undefined || !namesOnlyLocal(a)) return null
  const [folder, name] = a.path.split(/[\\/]/).slice(-2)
  return folder === RASTER_FOLDER && /^[0-9a-f]{16}\.png$/.test(name ?? '') ? name : null
}

/**
 * Every missing emoji, made again from this computer's Library: the entry
 * whose raster has that name is the file it was made from. What is drawn is
 * always the catalogue's own entry, never a path of the project's.
 */
async function withRastersHere(project: Project): Promise<Project> {
  const lost = project.assets.filter((a) => rasterAsked(a) !== null)
  if (lost.length === 0) return project
  const entries = new Map<string, string>()
  for (const e of (await loadCatalog()).entries) if (/\.svg$/i.test(e.file)) entries.set(rasterName(e.file), e.file)
  const records = new Map<string, MediaAsset>()
  await eachOf(lost, async (a) => {
    const entry = entries.get(rasterAsked(a)!)
    const file = entry === undefined ? null : await preparePlaceableFile(entry).catch(() => null)
    if (file !== null) records.set(a.id, pointedAt(a, file))
  })
  return records.size === 0 ? project : { ...project, assets: project.assets.map((a) => records.get(a.id) ?? a) }
}

/**
 * The project with everything the app drew for it standing on this computer
 * (see the top of this file). Never throws, and hands back the SAME object
 * when nothing changed. Called where main reads a project, after the open has
 * looked for its files and before the Library mark (ipc.ts project:open,
 * project:recover).
 */
export async function drawOwnPictures(project: Project): Promise<Project> {
  let out = project
  for (const step of [withLooksHere, withCardsHere, withAdjustmentsHere, withRastersHere]) {
    try {
      out = await step(out)
    } catch {
      // The step is skipped; the project opens as it was found.
    }
  }
  return out
}
