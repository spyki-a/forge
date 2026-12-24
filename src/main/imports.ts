import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { access, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import sharp from 'sharp'
import type { MediaAsset } from '@shared/timeline'
import { extOf, kindForExt } from '@shared/media'
import { appFolderRebased, candidatePaths, fileOf, type Relinked } from '@shared/project/relink'
import { isLocalAbsolutePath, NOT_A_LOCAL_FILE } from '@shared/localPath'
import { PLAIN_FILE_GONE } from '@shared/errorText'
import { mapLimit } from '@shared/mapLimit'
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
 * ship, so on a Mac the system's sips decodes it first, and elsewhere such a
 * file says so instead of importing: see HEIC_ON_MAC). So a still of these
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

/*
 * POLISH.md Round 6 item 2: an iPhone's HEIC. sharp reads its header (so the
 * EXIF turn is known) but has no HEVC decoder, so it cannot convert one. On a
 * Mac the system's own sips can: measured 2026-12-18 outside the agent
 * sandbox (tests/output/_session-keep/round6-verify/sips-probe.txt), `sips -s
 * format png` writes the STORED pixels unturned and carries the orientation
 * into the PNG, where sharp reads it; `rotate()` then gives exactly the
 * upright picture (orientations 1, 6, 8 and 3). A 60×30 picture took about
 * 106 ms, a 6016×6016 one 2.2 s with a 57 MB PNG in between. sips is started
 * by its absolute path, with no shell, after probeImports has checked the
 * path is this computer's (isLocalAbsolutePath). Windows has no such program:
 * a HEIC there says so. None of these sentences names the file: the notice
 * puts the name in front (shared/importFailed.ts), once.
 */
export const HEIC_ON_MAC = 'HEIC photos that will not convert on this Mac must be saved as JPEG first.'
export const HEIC_ELSEWHERE = 'HEIC photos cannot be opened on Windows. Save them as JPEG first.'
export const PICTURE_DAMAGED = 'This picture could not be converted. It may be damaged.'

/** The system's own image tool on a Mac, by its absolute path. */
export const SIPS = '/usr/bin/sips'
/** The longest a sips conversion may take before it is given up: a 48-megapixel HEIC is seconds, not minutes. */
export const SIPS_TIMEOUT_MS = 120_000
/** How many stills an import converts at once: each is a libvips (or sips) decode of up to 48 megapixels. */
export const STILL_LIMIT = 4

/**
 * What a still's conversion runs on: the platform, and how a program is
 * started. A test hands in its own; the app uses `systemConverter`.
 */
export interface StillConverter {
  platform: NodeJS.Platform
  run: (file: string, args: string[], options: { windowsHide: true; timeout: number }) => Promise<void>
}

export const systemConverter: StillConverter = {
  platform: process.platform,
  run: (file, args, options) =>
    new Promise((resolve, reject) => {
      execFile(file, args, options, (err) => (err ? reject(err) : resolve()))
    })
}

/**
 * A HEIC through sips into `sipsPart`, then through sharp's turn into
 * `partial`: the same turn and the same move into place as every other still.
 * `sipsPart` goes whatever happens. Throws the plain sentence for this
 * platform when it cannot.
 */
/*
 * Every sips conversion in main waits its turn, STILL_LIMIT at once, whoever
 * asked: an import's still step is limited already, but a project's open
 * remakes each lost cache copy through locateAsset all at once, and two
 * imports in flight each run their own four. A 36-megapixel HEIC is 2.2 s
 * and a 57 MB PNG in between.
 */
let sipsRunning = 0
const sipsWaiting: (() => void)[] = []

async function sipsTurn<T>(work: () => Promise<T>): Promise<T> {
  while (sipsRunning >= STILL_LIMIT) await new Promise<void>((next) => sipsWaiting.push(next))
  sipsRunning++
  try {
    return await work()
  } finally {
    sipsRunning--
    sipsWaiting.shift()?.()
  }
}

async function heicThroughSips(path: string, sipsPart: string, partial: string, convert: StillConverter): Promise<void> {
  if (convert.platform !== 'darwin') throw new Error(HEIC_ELSEWHERE)
  return sipsTurn(() => heicThroughSipsNow(path, sipsPart, partial, convert))
}

async function heicThroughSipsNow(path: string, sipsPart: string, partial: string, convert: StillConverter): Promise<void> {
  try {
    await convert.run(SIPS, ['-s', 'format', 'png', path, '--out', sipsPart], { windowsHide: true, timeout: SIPS_TIMEOUT_MS })
    await sharp(sipsPart).rotate().png().toFile(partial)
  } catch {
    // Nothing of sips's output or the path is kept: the person needs only what to do.
    throw new Error(HEIC_ON_MAC)
  } finally {
    await rm(sipsPart, { force: true }).catch(() => undefined)
  }
}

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
export async function readableStill(path: string, dir = convertedDir(), convert: StillConverter = systemConverter): Promise<Readable> {
  const name = basename(path)
  const info = await stat(path).catch(() => null)
  if (!info) throw new Error(PLAIN_FILE_GONE)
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
    const unique = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`
    const partial = `${out}.${unique}.part`
    try {
      try {
        const turned = sharp(path).rotate()
        await (jpeg ? turned.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }) : turned.png()).toFile(partial)
      } catch (err) {
        await rm(partial, { force: true }).catch(() => undefined)
        // sharp's own words for a HEIC are "bad seek" and "unable to write", which read as a broken file or a full disk.
        if (!/^hei[cf]$/.test(extOf(path))) throw err
        await heicThroughSips(path, `${out}.${unique}.sips.png`, partial, convert)
      }
      await rename(partial, out)
    } catch (err) {
      await rm(partial, { force: true }).catch(() => undefined)
      // The disk's own refusal (full, locked, read-only) is the disk's, not the picture's: its code alone goes on, for plainError's sentence.
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (typeof code === 'string' && DISK_REFUSALS.has(code)) throw new Error(code)
      // Only the app's own sentences reach the person; sharp's text carries folders and lines.
      const why = err instanceof Error ? err.message : ''
      throw new Error([HEIC_ON_MAC, HEIC_ELSEWHERE].includes(why) ? why : PICTURE_DAMAGED)
    }
  }
  return { path: out, name, size: info.size, source: path }
}

/** A write the disk refused while a copy was made: said by plainError as the disk's (full) or the folder's (locked), never as a damaged picture. */
const DISK_REFUSALS = new Set(['ENOSPC', 'EACCES', 'EPERM', 'EBUSY', 'EROFS', 'EISDIR', 'ENOTDIR', 'EMFILE'])

/** A file the probe answered nothing for (a stand-in's gap): said as a file that would not read. */
const NOT_PROBED = 'ffprobe returned output that could not be parsed'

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
  probe: typeof probeMany = probeMany,
  convert: StillConverter = systemConverter
): Promise<{ assets: MediaAsset[]; failed: { path: string; error: string }[] }> {
  /*
   * Each file's still step, STILL_LIMIT at a time (Round 6 item 5): a drop of
   * 300 portrait phone photos used to turn them one after another. What each
   * slot holds stays at its file's place, so the assets and the failures come
   * back in the order the files were given.
   */
  const steps = await mapLimit(paths, STILL_LIMIT, async (source): Promise<Readable | { error: string }> => {
    /*
     * A file on a network share or at an address is refused here, with its own
     * words (security review B5): the export, a waveform and the next open all
     * refuse one, so taking it in would lead into an edit that cannot export.
     * Nothing is asked of the path: it is never probed, looked at or handed to sips.
     */
    if (!isLocalAbsolutePath(source)) return { error: NOT_A_LOCAL_FILE }
    try {
      return await readableStill(source, dir, convert)
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })
  const slots = steps.map((step) => (step.status === 'fulfilled' ? step.value : { error: String(step.reason) }))
  const readable = slots.filter((slot): slot is Readable => !('error' in slot))
  const probed = await probe(readable.map((r) => r.path))
  const okByPath = new Map(probed.ok.map((info) => [info.path, info]))
  const failedByPath = new Map(probed.failed.map((f) => [f.path, f.error]))
  const assets: MediaAsset[] = []
  const failed: { path: string; error: string }[] = []
  slots.forEach((slot, i) => {
    if ('error' in slot) {
      failed.push({ path: paths[i], error: slot.error })
      return
    }
    const info = okByPath.get(slot.path)
    if (info) {
      const asset = toAsset({ ...info, name: slot.name, size: slot.size }, projectFps)
      assets.push(slot.source ? { ...asset, source: slot.source } : asset)
      return
    }
    // Reported against the file the user chose, not its copy.
    failed.push({ path: slot.source ?? slot.path, error: failedByPath.get(slot.path) ?? NOT_PROBED })
  })
  return { assets, failed }
}

/**
 * Where an asset's file is now, for `project:open`: the first place it can be
 * (relink.ts `candidatePaths` — absolute, relative to the project, the folders
 * the project knows), and for a converted still the copy remade when the
 * cache has lost it. Marked offline when it is nowhere; a self-drawn asset has
 * no file to find. `appFolders` are this computer's app folders, where a file
 * the app made on another computer is looked for (relink.ts appFolderRebased),
 * and `appPropsDir` is where this copy keeps the props it ships.
 */
export async function locateAsset(
  asset: MediaAsset,
  projectDir: string,
  searchFolders: string[],
  dir = convertedDir(),
  appFolders: readonly string[] = [],
  appPropsDir?: string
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
  for (const candidate of candidatePaths(asset, projectDir, searchFolders, appFolders, appPropsDir).filter(isLocalAbsolutePath)) {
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
