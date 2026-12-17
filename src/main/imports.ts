import { existsSync } from 'node:fs'
import { access, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import sharp from 'sharp'
import type { MediaAsset } from '@shared/timeline'
import { extOf, kindForExt } from '@shared/media'
import { appFolderRebased, candidatePaths, fileOf, type Relinked } from '@shared/project/relink'
import { isLocalAbsolutePath, NOT_A_LOCAL_FILE } from '@shared/localPath'
import { toAsset } from './assets'
import { probeMany } from './ffmpeg/probe'

/**
 * Stills the bundled ffmpeg cannot read, made readable on import.
 *
 * AVIF and HEIC are what a web page and a phone hand over today, and both
 * bundled ffmpegs refuse them — measured 2026-09-26 on the first real Director
 * run, four product photos saved from a shop page: "moov atom not found" from
 * the macOS build; the Windows build is from December 2018, before either
 * format had a decoder anywhere. `IMAGE_EXT` has listed both all along, so the
 * open dialog offered them and the import then failed.
 *
 * sharp's libvips reads them (libheif 1.23 with an AVIF decoder on every
 * platform sharp ships prebuilt; HEIC needs an HEVC decoder sharp does not
 * ship, so such a file says so instead of importing). So a still of these
 * kinds is converted to a PNG under userData/converted — keyed by the file's
 * size and mtime like every other cache here, so a replaced file is converted
 * again and an untouched one never twice — and the asset reads the PNG while
 * standing for the file the user imported: `path` is the copy, `source` the
 * file, and the project travels by the file (relink.ts, `locateAsset` below).
 * `rotate()` with no argument bakes the EXIF orientation in, which a phone's
 * HEIC nearly always carries and ffmpeg would never see.
 *
 * A JPEG (or any still) whose EXIF says to turn it goes the same way, for the
 * same reason: both bundled ffmpegs ignore the tag — measured, an
 * orientation-6 640×360 JPEG probes and decodes 640×360 on the Mac's 4.4, and
 * the 2018 build's mjpeg decoder only copies EXIF into frame metadata, which
 * nothing turns (libavcodec/mjpegdec.c at f22fcd4) — while the preview's
 * `<img>` shows it upright. So a portrait phone photo exported on its side.
 * Turned at import, the asset's size is the upright one and every reader
 * agrees (docs/CLIPS.md §3.1, BETA.md R5, EFFECTS.md §49). A JPEG's copy is a
 * JPEG (quality 95, 4:4:4): a 12-megapixel PNG was 28 MB and 635 ms against
 * 3.5 MB and 193 ms, and at 47 dB from the lossless turn it is closer to it
 * than ffmpeg's own decode of the original is to sharp's (40 dB).
 */
/*
 * A GIF too (Round 2 item 1): both builds read one, but a still on the
 * timeline is held with image2's `-loop 1`, which the gif demuxer refuses
 * ("Option loop not found."), so an export holding a GIF failed. As a PNG it
 * is an ordinary still: sharp reads the first picture only, its transparency
 * kept (measured). A project that already holds a .gif keeps it, and the
 * render reads it through image2 (shared/render/plan.ts `stillInputArgs`).
 */
export const CONVERT_EXT: ReadonlySet<string> = new Set(['avif', 'heic', 'heif', 'gif'])

/**
 * The most of the original's name the cache file carries. A name legal on its
 * own can push the cache path past a limit: measured, a 241-character name
 * became a 258-character one and sharp could not open it for writing; on
 * Windows the whole path must stay under 260.
 */
export const STEM_MAX = 48

export function needsConversion(path: string): boolean {
  return CONVERT_EXT.has(extOf(path))
}

/**
 * A still's EXIF orientation as sharp reads it (1–8), or 1 when it has none,
 * is not a still, or cannot be read. Reading it is the header alone: 1 ms on
 * a 12-megapixel JPEG.
 */
export async function exifOrientation(path: string): Promise<number> {
  if (kindForExt(extOf(path)) !== 'image') return 1
  try {
    const orientation = (await sharp(path).metadata()).orientation
    return typeof orientation === 'number' && orientation >= 1 && orientation <= 8 ? orientation : 1
  } catch {
    return 1
  }
}

/** Does ffmpeg need a copy of this file: a format it cannot open, or a still it would show turned? */
export async function needsReadableCopy(path: string): Promise<boolean> {
  return needsConversion(path) || (await exifOrientation(path)) > 1
}

export function convertedDir(): string {
  return join(app.getPath('userData'), 'converted')
}

export interface Readable {
  /** The file ffmpeg reads: the converted or turned copy, or the file itself. */
  path: string
  /** The file's own name, for the pool. */
  name: string
  /** The imported file's size: what a relink compares, and what says "not drawn" (`size > 0`). */
  size: number
  /** The imported file, when `path` is a converted copy of it. */
  source?: string
}

/** Is the cached copy a picture that opens? One cut short by a quit mid-write is not. */
async function usable(copy: string): Promise<boolean> {
  try {
    const meta = await sharp(copy).metadata()
    return (meta.width ?? 0) > 0 && (meta.height ?? 0) > 0
  } catch {
    return false
  }
}

/** The file ffmpeg can read for a still, converting it when it cannot. Throws when the file cannot be read or will not convert. */
export async function readableStill(path: string, dir = convertedDir()): Promise<Readable> {
  const name = basename(path)
  const info = await stat(path).catch(() => null)
  if (!info) throw new Error(`${name} could not be read`)
  if (!(await needsReadableCopy(path))) return { path, name, size: info.size }
  await mkdir(dir, { recursive: true })
  // `size:mtime` would carry a colon, which Windows forbids in a file name.
  const stem = name.slice(0, name.length - extOf(path).length - 1).slice(0, STEM_MAX)
  // A turned JPEG stays a JPEG; anything else (AVIF, HEIC, a tagged PNG) becomes a PNG, alpha and all.
  const jpeg = /^jpe?g$/.test(extOf(path))
  const out = join(dir, `${info.size}-${Math.round(info.mtimeMs)}-${stem}.${jpeg ? 'jpg' : 'png'}`)
  if (!existsSync(out) || !(await usable(out))) {
    /*
     * Written under a name of its own and moved into place whole: a quit
     * mid-write leaves a stray `.part`, never a half copy under the real name
     * that every later import would trust. Two imports of one file at once
     * each write their own and the last move wins with a whole picture.
     */
    const partial = `${out}.${process.pid}-${Math.random().toString(36).slice(2, 8)}.part`
    try {
      const turned = sharp(path).rotate()
      await (jpeg ? turned.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }) : turned.png()).toFile(partial)
      await rename(partial, out)
    } catch (err) {
      await rm(partial, { force: true }).catch(() => undefined)
      const why = err instanceof Error ? err.message : String(err)
      // sharp's own words for a HEIC are "bad seek" and "unable to write", which read as a broken file or a full disk.
      if (/^hei[cf]$/.test(extOf(path))) {
        throw new Error(`${name} could not be converted — HEIC needs an HEVC decoder this build does not have; save it as JPEG or PNG first`)
      }
      throw new Error(`${name} could not be converted: ${why}`)
    }
  }
  return { path: out, name, size: info.size, source: path }
}

/**
 * The assets for an import — what `media:probe` answers: every file probed
 * through a copy ffmpeg can read, each asset under the file's own name and
 * size, and every failure reported against the file the user chose, not the
 * copy. `probe` is what runs ffprobe; a test can hand in one that fails.
 */
export async function probeImports(
  paths: string[],
  projectFps: number,
  dir = convertedDir(),
  probe: typeof probeMany = probeMany
): Promise<{ assets: MediaAsset[]; failed: { path: string; error: string }[] }> {
  const failed: { path: string; error: string }[] = []
  const readable: Readable[] = []
  for (const source of paths) {
    /*
     * A file on a network share or at an address is refused here, with its own
     * words (security review B5): the export, a waveform and the next open all
     * refuse one, so taking it in would lead into an edit that cannot export.
     * Nothing is asked of the path: it is never probed or looked at.
     */
    if (!isLocalAbsolutePath(source)) {
      failed.push({ path: source, error: NOT_A_LOCAL_FILE })
      continue
    }
    try {
      readable.push(await readableStill(source, dir))
    } catch (err) {
      failed.push({ path: source, error: err instanceof Error ? err.message : String(err) })
    }
  }
  const probed = await probe(readable.map((r) => r.path))
  const byPath = new Map(readable.map((r) => [r.path, r]))
  const assets = probed.ok.map((info) => {
    const r = byPath.get(info.path)
    const asset = toAsset({ ...info, name: r?.name ?? info.name, size: r?.size ?? info.size }, projectFps)
    return r?.source ? { ...asset, source: r.source } : asset
  })
  for (const f of probed.failed) failed.push({ path: byPath.get(f.path)?.source ?? f.path, error: f.error })
  return { assets, failed }
}

/**
 * Where an asset's file is now, for `project:open`: the first place it can be
 * (relink.ts `candidatePaths` — absolute, relative to the project, the folders
 * the project knows), and for a converted still the copy remade when the
 * cache has lost it. Marked offline when it is nowhere; a self-drawn asset has
 * no file to find. `appFolders` are this computer's app folders, where a file
 * the app made on another computer is looked for (relink.ts appFolderRebased).
 */
export async function locateAsset(
  asset: MediaAsset,
  projectDir: string,
  searchFolders: string[],
  dir = convertedDir(),
  appFolders: readonly string[] = []
): Promise<MediaAsset> {
  /*
   * Whether the loader marked it missing or not, it is looked for afresh
   * here; the mark is this computer's and is set again below if it is due.
   */
  const { offline: _marked, ...found } = asset
  const missing: MediaAsset = { ...found, offline: true }
  // A clip sticker's matte and a drawn animation's frames are read beside the file: neither is looked for, so either one elsewhere leaves it missing.
  const beside = [asset.matte, asset.frames?.pattern].filter((p): p is string => typeof p === 'string' && p.length > 0)
  if (!beside.every(isLocalAbsolutePath)) return missing
  /*
   * A self-drawn asset (size 0) has no file to find, and it used to be handed
   * back untouched whatever it named — so a project could name an address as
   * one and the export fetched it (security review B5). Its path is empty or
   * a file of this computer; anything else is missing, unlooked-for.
   */
  if (asset.size === 0) return asset.path === '' || isLocalAbsolutePath(asset.path) ? found : missing
  const exists = (p: string): Promise<boolean> => access(p).then(() => true, () => false)
  /*
   * Only places on this computer are looked in (B5): `access()` on a
   * `\\host\share` path reaches out to that host on Windows. A project kept
   * on a share is no exception: footage found beside it would be a share's
   * file, which the export refuses, so it is missing here, and the person
   * maps the share to a drive letter (a path of this computer) or copies it.
   */
  const rebased = appFolderRebased(fileOf(asset), appFolders)
  /*
   * A clip sticker found in this computer's app folder: its matte, saved
   * beside it on the other computer, is looked for there too. Not found, it
   * keeps the path it had, as before.
   */
  const matteHere = async (matte: string): Promise<string | undefined> => {
    if (await exists(matte)) return undefined
    for (const other of appFolderRebased(matte, appFolders)) if (await exists(other)) return other
    return undefined
  }
  for (const candidate of candidatePaths(asset, projectDir, searchFolders, appFolders).filter(isLocalAbsolutePath)) {
    if (!(await exists(candidate))) continue
    if (asset.source === undefined) {
      if (candidate === asset.path) return found
      const matte = asset.matte && rebased.includes(candidate) ? await matteHere(asset.matte) : undefined
      return matte ? { ...found, path: candidate, matte } : { ...found, path: candidate }
    }
    // A converted still: the file it was made from, wherever it is now — and its copy, remade if the cache lost it.
    if (candidate === asset.source && isLocalAbsolutePath(asset.path) && (await exists(asset.path))) return found
    try {
      const made = await readableStill(candidate, dir)
      return { ...found, path: made.path, source: candidate }
    } catch {
      return missing
    }
  }
  return missing
}

/**
 * What a relink found, with every still ffmpeg cannot read — or would show
 * turned — converted first, as on import; one that will not convert is not
 * relinked.
 */
export async function relinkable(found: Record<string, string>, dir = convertedDir()): Promise<Record<string, Relinked>> {
  const out: Record<string, Relinked> = {}
  for (const [id, file] of Object.entries(found)) {
    if (!(await needsReadableCopy(file))) {
      out[id] = file
      continue
    }
    try {
      out[id] = { path: (await readableStill(file, dir)).path, source: file }
    } catch {
      // Left out: the pool keeps showing it offline, which is the truth.
    }
  }
  return out
}
