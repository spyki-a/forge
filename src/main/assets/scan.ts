import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { join, relative, extname, basename, dirname, isAbsolute } from 'node:path'
import { app } from 'electron'
import {
  APP_FONT_FILES,
  APP_PROPS_FOLDER,
  APP_PROP_FILES,
  CATALOG_VERSION,
  KIND_DIRS,
  appPropGroup,
  charFromCodepoints,
  codepointsFromStickerFile,
  fontFamilyFromFilename,
  fontSourceFor,
  isAppProp,
  isRestrictedFontFile,
  type AssetCatalog,
  type CatalogEntry
} from '@shared/assets/catalog'
import { fontsDir } from '../fontsDir'
import { FONT_EXT as FONT_KINDS } from '@shared/media'

/** The folder names that mean a KIND, so a pack's folder is not mistaken for one. */
const KIND_DIR_NAMES = new Set(Object.values(KIND_DIRS).flat())

/**
 * The directories installed packs own, one level under the root.
 *
 * `installPack` writes each pack into `<root>/<pack.id>/`, so its fonts land in
 * `<root>/library/fonts` and not `<root>/fonts`. Scanning only the root found
 * none of them: the download succeeded, the files were on disk, the receipt was
 * written, and the Library said "Nothing here." — which is this project's
 * signature failure, everything green and nothing visible.
 *
 * Unioning them is also what makes categories work at all. Two sticker packs
 * both contain `stickers/`, and the catalog is meant to be both.
 */
async function packDirs(root: string): Promise<string[]> {
  let items
  try {
    items = await readdir(root, { withFileTypes: true })
  } catch {
    return []
  }
  return items
    .filter(
      (item) =>
        item.isDirectory() &&
        // `.packs` and any in-progress staging directory; the same rule `walk`
        // uses, which is why staging is named with a leading dot.
        !item.name.startsWith('.') &&
        // A hand-placed library's own `fonts/` is not a pack.
        !KIND_DIR_NAMES.has(item.name)
    )
    .map((item) => join(root, item.name))
}

/** Every existing directory for a kind; a library may split one across several. */
async function dirsFor(root: string, kind: string): Promise<string[]> {
  const aliases = KIND_DIRS[kind] ?? []
  const found: string[] = []
  // The root itself first — a hand-placed folder, or FORGE_ASSETS_DIR — then
  // each installed pack.
  for (const base of [root, ...(await packDirs(root))]) {
    for (const name of aliases) {
      const dir = join(base, name)
      try {
        if ((await stat(dir)).isDirectory()) found.push(dir)
      } catch {
        // Not present under this alias.
      }
    }
  }
  return found
}

async function walkKind(root: string, kind: string): Promise<string[]> {
  const files: string[] = []
  for (const dir of await dirsFor(root, kind)) await walk(dir, files)
  return files
}

/** One home for the font kinds: shared/media.ts (the media address serves the same list). */
const FONT_EXT = new Set(FONT_KINDS.map((ext) => `.${ext}`))
const AUDIO_EXT = new Set(['.wav', '.mp3', '.aac', '.m4a', '.ogg', '.flac'])
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  let items
  try {
    items = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const item of items) {
    if (item.name.startsWith('.')) continue
    const full = join(dir, item.name)
    if (item.isDirectory()) await walk(full, out)
    else out.push(full)
  }
  return out
}

async function titleMeta(file: string): Promise<{ width: number; height: number; textSlots: number }> {
  try {
    const svg = await readFile(file, 'utf8')
    return {
      width: Math.round(Number(svg.match(/\swidth="(\d+(?:\.\d+)?)"/)?.[1] ?? 0)),
      height: Math.round(Number(svg.match(/\sheight="(\d+(?:\.\d+)?)"/)?.[1] ?? 0)),
      textSlots: (svg.match(/<text[\s>]/g) ?? []).length
    }
  } catch {
    return { width: 0, height: 0, textSlots: 0 }
  }
}

/**
 * Where the asset library lives.
 *
 * Placement is still an open decision, so this resolves by preference and the
 * app degrades gracefully when nothing is found — an empty catalog means fewer
 * choices in the UI, never a failure to start.
 */
/**
 * Where the library is, in order of preference.
 *
 * `FORGE_ASSETS_DIR` first: someone who pointed it at their own folder meant
 * it, and nothing should override that.
 *
 * Then INSTALLED PACKS, under `userData`. They have to live there rather than
 * beside the app because the install directory is inside the bundle on macOS
 * and under `%LOCALAPPDATA%\Programs` on Windows — writing there means an
 * update silently deletes everything the user downloaded.
 *
 * Then whatever shipped with the build, which from CI is only the two Noto
 * faces with their licences in `assets/fonts` and the app's own props in
 * `assets/app_props`: the rest of the library under `assets/` is gitignored
 * (docs/PACKAGING.md, docs/CLIPS.md §6.20). This branch is what a development
 * checkout uses.
 *
 * Resolved synchronously from a flag, because it is read on nearly every
 * catalog call and an await on each would be silly. `refreshPacksInstalled()`
 * in `./packs` is what does the disk check and sets it — at startup, and after
 * every install and removal.
 */
let packsInstalled = false

export function setPacksInstalled(value: boolean): void {
  packsInstalled = value
}

export function assetsRoot(): string {
  if (process.env.FORGE_ASSETS_DIR) return process.env.FORGE_ASSETS_DIR
  if (packsInstalled) return join(app.getPath('userData'), 'assets')
  return bundledAssetsRoot()
}

/** The library that ships with the app: in its resources when packaged, the repo's `assets/` in development. */
export function bundledAssetsRoot(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'assets')
    : join(app.getAppPath(), 'assets')
}

/**
 * The folder of the props the app ships, or undefined when it cannot be named
 * (the tests' electron stand-in has no `app.getAppPath`): the scan then lists
 * none of them rather than failing.
 */
export function appPropsDir(): string | undefined {
  try {
    return join(bundledAssetsRoot(), APP_PROPS_FOLDER)
  } catch {
    return undefined
  }
}

export async function scanAssets(root = assetsRoot()): Promise<AssetCatalog> {
  const entries: CatalogEntry[] = []
  const rel = (file: string): string => relative(root, file).split('\\').join('/')

  const fontEntry = (file: string, path: string): CatalogEntry => {
    const filename = basename(file)
    const family = fontFamilyFromFilename(filename)
    const source = fontSourceFor(family)
    const restricted = isRestrictedFontFile(filename)
    return {
      id: `font:${slugify(filename)}`,
      kind: 'font',
      name: family,
      file: path,
      tags: [family, source, ...(restricted ? ['restricted'] : [])],
      meta: { family, source, ...(restricted ? { restricted: true } : {}) }
    }
  }

  for (const file of await walkKind(root, 'font')) {
    if (!FONT_EXT.has(extname(file).toLowerCase())) continue
    entries.push(fontEntry(file, rel(file)))
  }

  /*
   * The app's own Hindi and Telugu faces, wherever the catalogue is scanning
   * (docs/CLIPS.md §6.20, D10).
   *
   * They ship in the app's `assets/fonts` (`fontsDir()`, libass's folder), but
   * once a pack is installed the root is the pack root under userData, which
   * never holds them — and the canvas loads a face only from the catalogue
   * (`ensureFont`), so every machine with a pack, the beta's case, would draw
   * Hindi and Telugu in the system's face. So each is listed from that folder
   * when the scan above has not already listed a file of that name (a
   * development checkout, or a packaged app with no pack, scans the folder
   * itself), as an absolute path: `resolveAssetFile` takes one as it is, so
   * `assets:fontData` reads it with no change.
   *
   * A folder that cannot be named lists nothing rather than failing the scan:
   * the tests' electron stand-in has no `app.getAppPath`, and an empty Library
   * would be a worse failure than two missing faces.
   */
  let appFonts: string | undefined
  try {
    appFonts = fontsDir()
  } catch {
    appFonts = undefined
  }
  if (appFonts) {
    const listed = new Set(entries.map((entry) => entry.id))
    for (const name of APP_FONT_FILES) {
      const file = join(appFonts, name)
      const entry = fontEntry(file, file)
      if (listed.has(entry.id)) continue
      try {
        if (!(await stat(file)).isFile()) continue
      } catch {
        continue
      }
      entries.push(entry)
    }
  }

  const sfxFiles = await walkKind(root, 'sfx')

  /*
   * Names and durations a pack already knows, rather than ones guessed from a
   * filename.
   *
   * The meme sounds are keyed `001-collect-item.m4a` because the source is
   * numbered, and deriving the name from that gives "001 collect item" 105
   * times over. The pack's own index has "Collect Item".
   *
   * Stripping a leading number in the fallback would be wrong: the library's
   * own `808 boom` would become `boom`. There is no telling an index prefix
   * from a name by looking at it, so the answer is to use the title when the
   * pack states one and leave every other library alone.
   */
  const sfxIndex = new Map<string, { title: string; durationMs: number | null }>()
  for (const indexFile of sfxFiles.filter((file) => basename(file) === 'index.json')) {
    try {
      const parsed = JSON.parse(await readFile(indexFile, 'utf8')) as { sfx?: unknown[] }
      for (const raw of Array.isArray(parsed.sfx) ? parsed.sfx : []) {
        const item = raw as Record<string, unknown>
        if (typeof item.file !== 'string' || item.file.includes('/')) continue
        const duration = Number(item.durationMs)
        sfxIndex.set(join(dirname(indexFile), item.file), {
          title: typeof item.title === 'string' ? item.title : '',
          durationMs: Number.isFinite(duration) && duration > 0 ? duration : null
        })
      }
    } catch {
      // A corrupt index costs its pack's names, not the catalog.
    }
  }

  for (const file of sfxFiles) {
    if (!AUDIO_EXT.has(extname(file).toLowerCase())) continue
    const filename = basename(file)
    const known = sfxIndex.get(file)
    const name = known?.title || filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    entries.push({
      id: `sfx:${slugify(rel(file))}`,
      kind: 'sfx',
      name,
      file: rel(file),
      tags: name.split(/\s+/).filter(Boolean),
      meta: { durationMs: known?.durationMs ?? null }
    })
  }

  const stickerFiles = await walkKind(root, 'sticker')

  /*
   * Clip stickers, described by an `index.json` the pack ships beside them.
   *
   * They cannot be read from their filenames the way emoji can: a keyed cut-out
   * is a PAIR of files, and its title, duration and whether it loops are
   * decisions made once when the pack was built (docs/STICKERS.md). Probing 646
   * of them on every scan to rediscover that would cost more than the whole rest
   * of the walk.
   */
  for (const indexFile of stickerFiles.filter((file) => basename(file) === 'index.json')) {
    const dir = dirname(indexFile)
    let parsed: { stickers?: unknown[]; category?: string }
    try {
      parsed = JSON.parse(await readFile(indexFile, 'utf8'))
    } catch {
      // A corrupt index costs its pack's stickers, not the whole catalog.
      continue
    }
    const category = typeof parsed.category === 'string' ? parsed.category : ''
    for (const raw of Array.isArray(parsed.stickers) ? parsed.stickers : []) {
      const sticker = raw as Record<string, unknown>
      if (typeof sticker.colour !== 'string' || typeof sticker.matte !== 'string') continue
      // Never let an index name a file outside its own directory.
      if (sticker.colour.includes('/') || sticker.matte.includes('/')) continue
      const colourPath = rel(join(dir, sticker.colour))
      const title = typeof sticker.title === 'string' && sticker.title ? sticker.title : sticker.colour
      entries.push({
        id: `sticker:${slugify(colourPath)}`,
        kind: 'sticker',
        name: title,
        file: colourPath,
        tags: [...title.split(/\s+/), ...category.replace(/^\d+_/, '').split('_')].filter(Boolean),
        meta: {
          form: 'clip',
          matte: rel(join(dir, sticker.matte)),
          ...(typeof sticker.thumb === 'string' && !sticker.thumb.includes('/')
            ? { thumb: rel(join(dir, sticker.thumb)) }
            : {}),
          ...(category ? { category } : {}),
          width: Number(sticker.width) || 0,
          height: Number(sticker.height) || 0,
          durationMs: Number(sticker.durationMs) || 0,
          loops: sticker.loops === true,
          hasAudio: sticker.hasAudio === true
        }
      })
    }
  }

  for (const file of stickerFiles) {
    if (extname(file).toLowerCase() !== '.svg') continue
    const filename = basename(file)
    const codepoints = codepointsFromStickerFile(filename)
    if (codepoints.length === 0) continue
    const char = charFromCodepoints(codepoints)
    entries.push({
      id: `sticker:${codepoints.join('-').toLowerCase()}`,
      kind: 'sticker',
      name: char || codepoints.join('-'),
      file: rel(file),
      tags: [char, ...codepoints].filter(Boolean),
      meta: { form: 'emoji', codepoints, char }
    })
  }

  const propEntry = (path: string): CatalogEntry => {
    const filename = basename(path)
    const name = filename.replace(/\.[^.]+$/, '').replace(/_3d$/i, '').replace(/[_-]+/g, ' ')
    // The drawer's heading over it, so that "tech" in the search finds the Tech props.
    const group = appPropGroup(path)
    return {
      id: `prop:${slugify(filename)}`,
      kind: 'prop',
      name,
      file: path,
      tags: [...name.split(' '), '3d', ...(group ? [group.toLowerCase()] : [])],
      meta: {}
    }
  }

  /*
   * The app's own props first, wherever the catalogue is scanning: by absolute
   * path, as its two faces are above, since the root is a pack's once one is
   * installed. This is the only way they are listed: their folder is not one
   * of KIND_DIRS, so no walk finds it.
   *
   * Then the library's, but for one that shows the same name as a picture just
   * listed: the pack's `fire_3d.png` beside the app's `fire.png` would be two
   * tiles called fire. Compared with what was FOUND, not with the list of
   * names, so a copy of the app that lacks one still shows the pack's.
   */
  const appProps = appPropsDir()
  const appPropNames = new Set<string>()
  for (const name of appProps ? APP_PROP_FILES : []) {
    const file = join(appProps!, name)
    try {
      if (!(await stat(file)).isFile()) continue
    } catch {
      continue
    }
    const entry = propEntry(file)
    appPropNames.add(entry.name.toLowerCase())
    entries.push(entry)
  }

  for (const file of await walkKind(root, 'prop')) {
    if (!IMAGE_EXT.has(extname(file).toLowerCase())) continue
    const entry = propEntry(rel(file))
    if (appPropNames.has(entry.name.toLowerCase())) continue
    entries.push(entry)
  }

  for (const file of await walkKind(root, 'title')) {
    if (extname(file).toLowerCase() !== '.svg') continue
    const filename = basename(file)
    const name = filename.replace(/\.svg$/i, '').replace(/[_-]+/g, ' ')
    entries.push({
      id: `title:${slugify(filename)}`,
      kind: 'title',
      name,
      file: rel(file),
      tags: name.split(' '),
      meta: await titleMeta(file)
    })
  }

  for (const file of await walkKind(root, 'transition')) {
    const ext = extname(file).toLowerCase()
    const isSvg = ext === '.svg'
    if (!isSvg && !IMAGE_EXT.has(ext)) continue
    const filename = basename(file)
    const group = basename(dirname(file))
    const name = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    entries.push({
      id: `transition:${slugify(`${group}-${filename}`)}`,
      kind: 'transition',
      name,
      file: rel(file),
      tags: [...name.split(' '), group],
      meta: { maskType: isSvg ? 'svg' : 'image', group }
    })
  }

  return {
    version: CATALOG_VERSION,
    generatedAt: new Date().toISOString(),
    scannedFrom: root,
    appFilesFrom: appProps,
    entries
  }
}

/** How many of each kind the scan found — for the UI and for diagnosing an empty library. */
export function catalogSummary(catalog: AssetCatalog): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const entry of catalog.entries) counts[entry.kind] = (counts[entry.kind] ?? 0) + 1
  return counts
}

/* ------------------------------------------------------------- caching */

let cached: AssetCatalog | null = null

function cachePath(): string {
  return join(app.getPath('userData'), 'asset-catalog.json')
}

/**
 * Whether the catalogue kept in userData can be used as it is: the same
 * format, the same root, the app's own props still in the folder their
 * absolute paths name, and all of them listed. The last because a copy of the
 * app that lacked some, installed again in the same place, would otherwise go
 * on without them.
 */
function stillTrue(kept: AssetCatalog, root: string): boolean {
  const appProps = appPropsDir()
  return (
    kept.version === CATALOG_VERSION &&
    kept.scannedFrom === root &&
    kept.appFilesFrom === appProps &&
    (appProps === undefined || kept.entries.filter(isAppProp).length >= APP_PROP_FILES.length)
  )
}

/**
 * Whether every one of the app's own props that a kept catalogue lists is
 * still a file: a cleaner or an antivirus can take them while the app stays
 * where it is, and each was then a tile with no picture at every start (UI
 * round 1, decision U45). What it LISTS is asked, not APP_PROP_FILES.
 */
async function propsStillThere(kept: AssetCatalog): Promise<boolean> {
  const there = await Promise.all(
    kept.entries.filter(isAppProp).map((entry) => stat(resolveAssetFile(entry.file)).then((s) => s.isFile(), () => false))
  )
  return there.every(Boolean)
}

/**
 * Scanning ~1,800 files takes about a second, which is too long to repeat on
 * every launch. The result is cached to userData and thrown away when it is no
 * longer true (`stillTrue`, `propsStillThere`: looked at once a start, so files
 * that go while the app runs need a Rescan).
 */
export async function loadCatalog(force = false): Promise<AssetCatalog> {
  if (cached && !force) return cached
  const root = assetsRoot()

  if (!force) {
    try {
      const raw = JSON.parse(await readFile(cachePath(), 'utf8')) as AssetCatalog
      if (stillTrue(raw, root) && (await propsStillThere(raw))) {
        cached = raw
        return cached
      }
    } catch {
      // No cache, corrupt cache, or a stale format — rescan.
    }
  }

  cached = await scanAssets(root)
  try {
    await mkdir(dirname(cachePath()), { recursive: true })
    await writeFile(cachePath(), JSON.stringify(cached), 'utf8')
  } catch {
    // An unwritable cache is not worth failing over; the scan still worked.
  }
  return cached
}

/** Absolute path for a catalog entry's file. */
export function resolveAssetFile(relativePath: string): string {
  /*
   * An absolute path is already resolved.
   *
   * `join` does NOT treat an absolute second argument as absolute — it
   * concatenates — so a generated PNG at /Users/x/titles/a.png became
   * /assets/root/Users/x/titles/a.png and every attempt to place text, a colour
   * card or a title died with ENOENT. Generated artwork lives in the app's own
   * cache, not under the assets root, so it arrives here absolute.
   */
  if (isAbsolute(relativePath)) return relativePath
  return join(assetsRoot(), relativePath)
}

export async function assetsRootExists(): Promise<boolean> {
  try {
    return (await stat(assetsRoot())).isDirectory()
  } catch {
    return false
  }
}
