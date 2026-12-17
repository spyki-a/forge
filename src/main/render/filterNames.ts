import { createHash, randomBytes } from 'node:crypto'
import { copyFile, mkdir, rm, stat, utimes } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import type { Project } from '@shared/timeline'
import { isLocalAbsolutePath } from '@shared/localPath'
import { renameWithRetry } from '../net/fetchFile'

/*
 * The names the export graph's filters open files by (Round 2 item 4, the fix).
 *
 * Measured on the Windows build this app ships (ffmpeg master of 2018-12-17,
 * CI run 50044481872, docs/EFFECTS.md, Steady, "A folder with non-Latin
 * letters, measured in full"): with everything under a folder named in
 * letters outside the system's code page, as the app's data folder is for a
 * Windows account named in such letters, ffmpeg's own inputs, its output, the
 * graph's script and the concat list all open; a file a FILTER opens by name
 * does not (`lut3d=file=` "No such file or directory", `ass=filename=`
 * "Invalid argument"). The same filters, run from a working folder in the
 * same tree, opened the same files by a RELATIVE name with none of those
 * letters in it.
 *
 * So a path with a letter outside printable ASCII is given to its filter by
 * its name relative to the export's working folder, when that name has none;
 * a look with no such name is copied into the temporaries folder under a name
 * made of hex only, and named from there. A path of printable ASCII goes as
 * it always went, on every system: every plan that worked is byte for byte
 * what it was. Steady's transform is already named this way (its bare name,
 * the export run from the steady folder). The fonts folder is not: a
 * relative fontsdir did not help libass find its face (measured), so on
 * Windows, when its path has such letters, the job hands libass the folder's
 * short (8.3) path instead when it has an ASCII one (shortPath.ts, measured in
 * CI run 50069442597), and the folder as it always was when it has none.
 */

/** The parts of node:path the decision uses: `posix` or `win32`, so both shapes are tested on any machine. */
export type PathApi = Pick<typeof posix, 'relative' | 'isAbsolute' | 'sep'>

/** What a filter opens: a look (`lut3d`) or the caption file (`ass`). */
export type FilterFileKind = 'look' | 'captions'

/** A file a filter opens: given as it is, by this relative name, or (a look only) copied first. */
export type FilterNameFate = { kind: 'as-is' } | { kind: 'relative'; name: string } | { kind: 'copy' }

/** Every character a space to a tilde: the only names the 2018 build's filters are known to open from anywhere. */
export function isPrintableAscii(text: string): boolean {
  return /^[\x20-\x7e]*$/.test(text)
}

/**
 * One file's fate, decided from its path, the working folder and the path
 * shape alone (no disk). A printable-ASCII path, or one that is not absolute
 * in this shape, is left as it is. Otherwise its name relative to `cwd`, with
 * forward slashes, when that name is printable ASCII and not itself absolute
 * (on Windows a file on another drive has no relative name). Otherwise a look
 * is copied; a caption file is left as it is (the app always writes it in the
 * temporaries folder, so only a caller's own file gets here).
 */
export function filterNameFate(path: string, kind: FilterFileKind, cwd: string, api: PathApi): FilterNameFate {
  if (isPrintableAscii(path) || !api.isAbsolute(path) || !api.isAbsolute(cwd)) return { kind: 'as-is' }
  const relative = api.relative(cwd, path)
  if (relative.length > 0 && !api.isAbsolute(relative) && isPrintableAscii(relative)) {
    return { kind: 'relative', name: relative.split(api.sep).join('/') }
  }
  return kind === 'look' ? { kind: 'copy' } : { kind: 'as-is' }
}

/**
 * The files the export's filters open by name: every look a clip carries (a
 * clip's and an adjustment layer's alike) and the caption file. Only paths of
 * this computer's shape (shared/localPath.ts): a share is never read here,
 * and the plan refuses it anyway (`localInput`).
 */
export function filterFilesOf(project: Pick<Project, 'clips'>, subtitlesPath: string | undefined): { path: string; kind: FilterFileKind }[] {
  const files: { path: string; kind: FilterFileKind }[] = []
  const seen = new Set<string>()
  for (const clip of project.clips) {
    const look = clip.color?.lut
    if (!look || !(look.intensity > 0) || !isLocalAbsolutePath(look.file) || seen.has(look.file)) continue
    seen.add(look.file)
    files.push({ path: look.file, kind: 'look' })
  }
  if (subtitlesPath !== undefined && isLocalAbsolutePath(subtitlesPath)) files.push({ path: subtitlesPath, kind: 'captions' })
  return files
}

/** The largest look copied: a 65-point .cube is about 7 MB, so no real look comes near it. */
export const LOOK_COPY_MAX = 64 * 1024 * 1024

/** The name a look's copy goes under: `look-` and 32 hex, then the look's own extension (lut3d reads the format from it). */
export const LOOK_COPY = /^look-[0-9a-f]{32}\.[a-z0-9]{1,8}$/

/** The copy's name for one look as it is now: the same file, unchanged, gets the same name, so exporting it again reuses it. */
export function lookCopyName(path: string, size: number, mtimeMs: number, api: Pick<typeof posix, 'extname'> = process.platform === 'win32' ? win32 : posix): string {
  const hash = createHash('sha256').update(JSON.stringify([path, size, mtimeMs])).digest('hex').slice(0, 32)
  const ext = api.extname(path).toLowerCase()
  return `look-${hash}${/^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.cube'}`
}

/**
 * Copy each look into `dir` under its hex name; returns each look's copy by
 * its path as given. A copy already there (the same look, exported before) is
 * reused and its time set to now, so the launch sweep (renderJob.ts
 * `sweepTemporaries`, a week) never takes one an export is about to read. A
 * new copy is written beside its name and moved onto it, so a copy cut short
 * is never found under the real name. A look that cannot be read is left out:
 * the export names it as it always did, and ffmpeg says what is wrong.
 * Copies stay after the export, a failed one's too, so its logged command can
 * be run again. A file larger than any look (`LOOK_COPY_MAX`) is not copied:
 * it goes by its own path, as before. The move onto the name is tried again
 * on Windows while a scanner holds the new file (`renameWithRetry`); if it
 * still fails and the name is there (the same look, by its hash, copied by
 * another export meanwhile), that copy is used.
 */
export async function copyLooks(
  paths: readonly string[],
  dir: string,
  o: { rename?: (from: string, to: string) => Promise<void>; maxBytes?: number } = {}
): Promise<Record<string, string>> {
  const move = o.rename ?? ((from: string, to: string) => renameWithRetry(from, to))
  const maxBytes = o.maxBytes ?? LOOK_COPY_MAX
  const copies: Record<string, string> = {}
  if (paths.length > 0) await mkdir(dir, { recursive: true }).catch(() => undefined)
  for (const path of paths) {
    try {
      const info = await stat(path)
      if (!info.isFile() || info.size > maxBytes) continue
      const target = join(dir, lookCopyName(path, info.size, info.mtimeMs))
      const now = new Date()
      const there = await stat(target).then((s) => s.isFile(), () => false)
      if (there) {
        await utimes(target, now, now)
      } else {
        const part = `${target}.${randomBytes(4).toString('hex')}.part`
        try {
          await copyFile(path, part)
          await utimes(part, now, now)
          await move(part, target)
        } catch (err) {
          await rm(part, { force: true }).catch(() => undefined)
          if (!(await stat(target).then((s) => s.isFile(), () => false))) throw err
        }
      }
      copies[path] = target
    } catch {
      // Left out: named by its own path, as before.
    }
  }
  return copies
}

/**
 * The map the plan takes (RenderRequest `filterNames`): each file that needs a
 * name of its own, by its path as given, to that name. A look that needed a
 * copy is named by its copy's relative name when it has one; when even the
 * copy has none (the temporaries folder on another drive from the working
 * folder), by the copy's full path when that is printable ASCII, else it is
 * left out and goes as it always did.
 */
export function filterNamesOf(
  files: readonly { path: string; kind: FilterFileKind }[],
  cwd: string,
  api: PathApi,
  copies: Readonly<Record<string, string>> = {}
): Record<string, string> {
  const names: Record<string, string> = {}
  for (const { path, kind } of files) {
    const fate = filterNameFate(path, kind, cwd, api)
    if (fate.kind === 'relative') names[path] = fate.name
    else if (fate.kind === 'copy' && Object.prototype.hasOwnProperty.call(copies, path)) {
      const copy = copies[path]
      // The copy's name is hex, so only its folder can carry such letters; asked the same way.
      const relative = api.relative(cwd, copy)
      if (relative.length > 0 && !api.isAbsolute(relative) && isPrintableAscii(relative)) names[path] = relative.split(api.sep).join('/')
      else if (isPrintableAscii(copy)) names[path] = copy
    }
  }
  return names
}

/** The looks among `files` that need a copy before the export can name them. */
export function looksToCopy(files: readonly { path: string; kind: FilterFileKind }[], cwd: string, api: PathApi): string[] {
  return files.filter((f) => filterNameFate(f.path, f.kind, cwd, api).kind === 'copy').map((f) => f.path)
}
