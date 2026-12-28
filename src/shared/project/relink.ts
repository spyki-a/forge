/**
 * Projects that survive being moved.
 *
 * Every asset was stored as one absolute path and nothing else, so a project
 * opened on another machine — or after the footage folder was renamed, or from
 * an external drive that mounted somewhere else — came back pointing at files
 * that are not there. And nothing said so: `project:open` checked only the
 * parallax bakes, the preview skipped a layer that would not load, and the
 * result was a timeline of black clips with no explanation and no way back.
 *
 * Three things fix that, and all three are decisions rather than I/O, so they
 * live here and the filesystem work stays in the main process:
 *
 * 1. **Where to look** — absolute, then relative to the project file, then the
 *    folders this project has found media in before.
 * 2. **What to say** when it is still not there: the asset is marked offline,
 *    which every surface can then show.
 * 3. **How to relink** — match by basename, then by basename and size, which
 *    is what makes "point me at the folder" work for a hundred files at once.
 */

import type { PrintedFile } from '../cutoutCalls'
import { isPropSound, type MediaAsset, type Project } from '../timeline'
import { isLocalAbsolutePath } from '../localPath'
import { appPropFile } from '../assets/catalog'
import { APP_SOUNDS_FOLDER, appSoundFile } from '../assets/propSounds'

/** Split a path on either separator, so one function reads both platforms. */
export function baseNameOf(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at < 0 ? path : path.slice(at + 1)
}

export function dirNameOf(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at <= 0 ? '' : path.slice(0, at)
}

/**
 * Join the way the platform the ROOT came from would.
 *
 * Decided from the shape of the root, not from the current platform: a project
 * written on Windows and opened on a Mac carries Windows roots, and a POSIX
 * filename is allowed to contain a backslash. The same rule `assetPath` uses.
 */
export function joinPath(root: string, relative: string): string {
  if (!root) return relative
  const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(root)
  const base = root.replace(/[\\/]+$/, '')
  return windows
    ? `${base}\\${relative.split('/').join('\\')}`
    : `${base}/${relative.split('\\').join('/')}`
}

/**
 * A path relative to the project file's folder, when one can be expressed.
 *
 * Only when the asset sits under the project's own folder — the common and
 * useful case, where footage travels with the project. Anything outside it
 * would need `../..` segments that stop meaning anything the moment either end
 * moves, so those keep their absolute path alone and rely on relinking.
 */
/** The file an asset stands for on disk: what the user imported, when `path` is a converted copy of it (imports.ts). */
export function fileOf(asset: Pick<MediaAsset, 'path' | 'source'>): string {
  return asset.source ?? asset.path
}

export function relativeToProject(assetPath: string, projectDir: string): string | null {
  if (!projectDir) return null
  // Trailing separators off by a loop, not /\/+$/: on a path of many separators that pattern takes time
  // that grows with the square of the length (a stranger's project froze a Save for a minute).
  const norm = (p: string): string => {
    const slashed = p.replace(/\\/g, '/')
    let end = slashed.length
    while (end > 0 && slashed[end - 1] === '/') end--
    return slashed.slice(0, end)
  }
  const dir = norm(projectDir)
  const file = norm(assetPath)
  // Case-sensitive: macOS and Linux are, and a case-insensitive match here
  // would produce a relative path that resolves on one platform and not the
  // other — which is the exact failure this whole module exists to prevent.
  if (!file.startsWith(`${dir}/`)) return null
  const rest = file.slice(dir.length + 1)
  return rest.length > 0 ? rest : null
}

/**
 * A file the app made in its own folder on another computer, named in this
 * computer's same folder.
 *
 * A Library sticker, a voice-over, a download is saved by its absolute path
 * in the app's folder (`…/Application Support/3dit/assets/…` on a Mac,
 * `…\AppData\Roaming\3dit\assets\…` on Windows), so on the other computer it
 * names a folder that is not there. Each of `localRoots` is one of THIS
 * computer's app folders; its last two folder names (`3dit/assets`,
 * `resources/assets`, compared without case) are looked for in the file's
 * path, and what follows them is put under the root.
 *
 * The answer is always inside one of this computer's own app folders: a path
 * that is not this computer's shape (a share), names no app folder, ends at
 * the folder, or would climb out of it (`..`, `.`, an empty name, a `:` under
 * a Windows root) gives nothing.
 */
export function appFolderRebased(file: string, localRoots: readonly string[]): string[] {
  if (!isLocalAbsolutePath(file)) return []
  const parts = file.split(/[\\/]/)
  const folded = parts.map((p) => p.toLowerCase())
  const out: string[] = []
  for (const root of localRoots) {
    const anchor = root.split(/[\\/]/).filter((p) => p.length > 0).slice(-2).map((p) => p.toLowerCase())
    if (anchor.length < 2) continue
    let at = -1
    for (let i = 0; i + 1 < folded.length; i++) {
      if (folded[i] === anchor[0] && folded[i + 1] === anchor[1]) {
        at = i + 2
        break
      }
    }
    if (at < 0) continue
    const rest = parts.slice(at)
    if (rest.length === 0) continue
    const windowsRoot = /^[A-Za-z]:[\\/]/.test(root)
    if (rest.some((p) => p === '' || p === '.' || p === '..' || (windowsRoot && p.includes(':')))) continue
    const candidate = joinPath(root, rest.join('/'))
    if (candidate !== file && isLocalAbsolutePath(candidate) && !out.includes(candidate)) out.push(candidate)
  }
  return out
}

/** The app's folders of files that exist only on the computer that made them. */
const MADE_HERE = ['voiceover', 'downloads', 'stems']

/**
 * Is this the path of a voice-over, a download or half of a split song the app
 * made (its `voiceover`, `downloads` or `stems` folder, in a folder named
 * `3dit`, or `forge` for the development app)? Those exist only on the
 * computer that made them, so the offline bar says what brings them back.
 */
export function madeInAppFolder(path: string): boolean {
  const parts = path.split(/[\\/]/).map((p) => p.toLowerCase())
  for (let i = 0; i + 2 < parts.length; i++) {
    if ((parts[i] === '3dit' || parts[i] === 'forge') && MADE_HERE.includes(parts[i + 1])) return true
  }
  return false
}

/**
 * The offline bar's second line, when `count` of the missing files are kept in
 * the app's own folder (madeInAppFolder): made on another computer, or deleted
 * from this one's folder. `halves` of them are a split song's (MediaAsset.half),
 * which nobody has to copy: pressing Split makes them again (edit/splitVocals.ts
 * SplitAsk.again), and until then they stop the export. But `lost` of those are
 * of a sound that has left the project: Split is not offered on them.
 *
 * For the others, Help > Show Logs shows the log file in its folder, `logs`,
 * which sits beside `voiceover` and `downloads` in the app's folder; Relink's
 * folder search looks in the chosen folder and one level of folders in it
 * (ipc.ts 'project:relink').
 */
export function madeElsewhereNote(count: number, halves = 0, lost = 0): string | null {
  const copied = count - halves
  const again = halves - lost
  const lines: string[] = []
  if (copied > 0) {
    lines.push(
      copied === 1
        ? '1 of them is a voice-over or download, which 3dit keeps in its own folder. To bring it from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.'
        : `${copied} of them are voice-overs or downloads, which 3dit keeps in its own folder. To bring them from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.`
    )
  }
  if (again > 0) {
    lines.push(
      again === 1
        ? '1 of them is the Vocals or the Music of a sound that was split. To make it again, right-click it on the timeline and press Split vocals and music.'
        : `${again} of them are the Vocals and Music of a sound that was split. To make them again, right-click one on the timeline and press Split vocals and music.`
    )
  }
  if (lost > 0) {
    lines.push(
      lost === 1
        ? '1 of them is the Vocals or the Music of a sound that is no longer in this project, so it cannot be made again. Delete its clip from the timeline, or press Relink if you have the file.'
        : `${lost} of them are the Vocals and Music of a sound that is no longer in this project, so they cannot be made again. Delete their clips from the timeline, or press Relink if you have the files.`
    )
  }
  return lines.length > 0 ? lines.join(' ') : null
}

/**
 * Every place an asset might be, in the order to try them.
 *
 * Absolute first: on the machine that made the project it is simply right, and
 * trying anything else first would find a same-named file in the wrong folder.
 * Then relative to the project, then the same file in this computer's app
 * folders (`appFolders`, appFolderRebased), and only then by name in the
 * folders the project has found media in.
 *
 * One of the app's own props (`appPropFile`) is looked for in this copy's own
 * folder of them (`appPropsDir`) in place of that last step, never by name in
 * a folder of the person's: props are called heart.png and camera.png, and
 * theirs was drawn as the prop (UI round 1, decision U40). The app folders
 * alone do not find it when a project goes between an installed app and a
 * development checkout, whose folder has another name. The sound a prop
 * brought is looked for the same way, in the folder beside the props: they are
 * called dog.wav and rain.wav.
 */
export function candidatePaths(
  asset: Pick<MediaAsset, 'path' | 'relativeTo' | 'source'>,
  projectDir: string | null,
  searchFolders: string[] = [],
  appFolders: readonly string[] = [],
  appPropsDir?: string
): string[] {
  // A converted still is looked for as the file the user imported, not as its copy in the app's cache.
  const file = fileOf(asset)
  const out = [file]
  if (asset.relativeTo && projectDir) out.push(joinPath(projectDir, asset.relativeTo))
  out.push(...appFolderRebased(file, appFolders))
  const prop = appPropFile(file)
  const sound = appSoundFile(file)
  if (prop) {
    if (appPropsDir) out.push(joinPath(appPropsDir, prop))
  } else if (sound) {
    if (appPropsDir) out.push(joinPath(joinPath(dirNameOf(appPropsDir), APP_SOUNDS_FOLDER), sound))
  } else {
    const name = baseNameOf(file)
    for (const folder of searchFolders) out.push(joinPath(folder, name))
  }
  // Deduplicated, because a stat per candidate is the expensive part and the
  // same path arrives twice whenever a project sits beside its footage.
  return [...new Set(out)]
}

/**
 * Match assets to files by name, then by name and size.
 *
 * Name alone is what makes "point me at the folder" work at all: a hundred
 * clips relink in one gesture. Size is the tie-breaker, and it matters more
 * than it sounds — `IMG_0001.MOV` is the most common filename in the world,
 * and a folder of footage from two cameras has several.
 *
 * An asset whose name matches more than one candidate and whose size matches
 * none of them is left ALONE rather than pointed at a guess. A wrongly relinked
 * clip is worse than an offline one: it renders, it looks plausible, and
 * nothing says it is the wrong take.
 */
export function matchByName(
  assets: Pick<MediaAsset, 'id' | 'path' | 'size' | 'source'>[],
  files: { path: string; size: number }[]
): Record<string, string> {
  const byName = new Map<string, { path: string; size: number }[]>()
  for (const file of files) {
    const key = baseNameOf(file.path).toLowerCase()
    byName.set(key, [...(byName.get(key) ?? []), file])
  }

  const found: Record<string, string> = {}
  for (const asset of assets) {
    const candidates = byName.get(baseNameOf(fileOf(asset)).toLowerCase())
    if (!candidates || candidates.length === 0) continue
    if (candidates.length === 1) {
      found[asset.id] = candidates[0].path
      continue
    }
    /*
     * Several of the same name. Size decides, and only an exact match counts —
     * `size` is 0 for assets this app drew itself, so a zero-size asset must
     * not match the first zero-size file it meets.
     */
    const exact = asset.size > 0 ? candidates.filter((c) => c.size === asset.size) : []
    if (exact.length === 1) found[asset.id] = exact[0].path
  }
  return found
}

/**
 * What a relink found for an asset: the file itself, or — for a still the
 * bundled ffmpeg cannot read — the converted copy to read and the file it was
 * made from (main/imports.ts converts it before answering). Or a moving print
 * that was made again (`PrintingState.makeFilmsAgain`), which is two files.
 */
export type Relinked = string | { path: string; source: string } | (PrintedFile & { print: true })

/** Repoint assets at the files found for them. Ids not present are untouched. */
export function applyRelink(project: Project, found: Record<string, Relinked>): Project {
  if (Object.keys(found).length === 0) return project
  return {
    ...project,
    assets: project.assets.map((asset) => {
      const to = found[asset.id]
      if (!to) return asset
      // `offline` is runtime-only, so it is cleared rather than set false —
      // a false that reached the project file would be serialised noise. An old
      // `source` goes too: the asset now stands for whatever was found.
      const { offline: _gone, source: _old, ...rest } = asset
      if (typeof to === 'string') return { ...rest, path: to }
      if ('source' in to) return { ...rest, path: to.path, source: to.source }
      // With no matte it is printed whole for now: the old one would cut it out by a file that is not here.
      const { matte: _was, ...print } = rest
      const { path, width, height, size, matte } = to
      return { ...print, path, width, height, size, ...(matte ? { matte } : {}) }
    })
  }
}

/**
 * The project with its missing files put right by those just brought in
 * (`fresh`), which leave it again: somebody whose photos were moved drops them
 * where they were shown, and got every one a second time while the old one
 * stayed missing. The same name and the same size is the same file; where two
 * of either are alike, neither is taken for the other. `dropped`: the files
 * that were dropped, by their paths. One that is there again under its old one
 * is no new file to anybody.
 */
export function foundAgain(project: Project, fresh: ReadonlySet<string>, dropped: ReadonlySet<string>): Project {
  const key = (a: MediaAsset): string => `${baseNameOf(fileOf(a)).toLowerCase()}|${a.size}`
  const only = (list: MediaAsset[]): Map<string, MediaAsset> => {
    const by = new Map(list.map((a) => [key(a), a]))
    for (const a of list) if (by.get(key(a)) !== a) by.delete(key(a))
    return by
  }
  const lost = only(project.assets.filter((a) => a.offline && !a.cutout && a.size > 0))
  const found = only(project.assets.filter((a) => fresh.has(a.id) && !a.offline && a.size > 0))
  const pairs = [...lost].flatMap(([is, a]) => (found.has(is) ? [[a, found.get(is)!] as const] : []))
  const back = project.assets.filter((a) => a.offline && !a.source && dropped.has(a.path))
  if (pairs.length + back.length === 0) return project
  const next = applyRelink(project, Object.fromEntries([...back.map((a) => [a, a] as const), ...pairs].map(([a, { path, source }]) => [a.id, source ? { path, source } : path])))
  const gone = new Set(pairs.map(([, b]) => b.id))
  return { ...next, assets: next.assets.filter((a) => !gone.has(a.id)) }
}

/** The assets an export would be missing, by name, for a refusal that helps. */
export function offlineAssets(project: Project): MediaAsset[] {
  /*
   * Assets nothing uses are not a reason to refuse an export.
   *
   * A pool with an offline file in it that no clip references does not affect
   * the render at all, and refusing over it would be an export blocked by
   * something invisible in the output. Nor is a prop's own sound, which this
   * copy of the app does not have: the film is whole without it
   * (`withoutMissingSounds`).
   */
  const used = new Set(project.clips.filter((c) => !isPropSound(c)).map((c) => c.assetId))
  return project.assets.filter((a) => a.offline && used.has(a.id))
}
