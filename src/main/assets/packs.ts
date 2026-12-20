import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { chmod, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import {
  BUILT_IN_MANIFEST,
  HELD_PACK_IDS,
  isValidPackId,
  PACK_HELD,
  PACK_RELEASE_ADDRESS,
  packNotDownloaded,
  packNotNow,
  packProgress,
  packStalled,
  packTooSlow,
  packState,
  releasedPacks,
  safeMemberPath,
  type Pack,
  type PackListing
} from '@shared/assets/pack'
import { readTar } from '@shared/assets/tar'
import { setPacksInstalled } from './scan'
import { CancelledError } from '../ffmpeg/run'

/**
 * Installing an asset pack.
 *
 * Packs go under `userData`, never beside the app. The install directory is
 * `%LOCALAPPDATA%\Programs\3dit` on Windows and inside the bundle on macOS,
 * and writing there means an update silently deletes everything the user
 * downloaded. `userData` survives updates, is writable without elevation, and
 * is already where the app keeps stems, downloads and the fetched yt-dlp.
 *
 * Archives are `.tar.gz` so this needs no native dependency — see
 * `@shared/assets/tar` for why that mattered. Everything is verified before a
 * single file is written: this downloads and unpacks an archive from the
 * network, and "we published it" is not the same as "it arrived intact".
 */

/** The release file's one time limit, the body's read included. */
export const RELEASE_TIMEOUT_MS = 10_000
/** The release file is a short list of ids: an answer longer than this, in bytes, releases nothing. */
export const RELEASE_MAX_BYTES = 64 * 1024
/** The whole download's limit (30 minutes: 54.6 MB at about 0.24 Mbit/s). */
export const DOWNLOAD_TIMEOUT_MS = 30 * 60_000
/** A stall: this long with no bytes, before the answer or between two pieces of it, ends the download (Round 8, item 16). */
export const PACK_STALL_MS = 60_000

/*
 * Every request here: no credentials, and no redirect followed.
 *
 * The packs and the release file are on the owner's own storage,
 * downloads.3dit.meme, which answers 200 itself. Until 2026-12-08 they were
 * GitHub release assets, which answer with a redirect to GitHub's own
 * asset host, so a redirect was followed to any
 * host; with nothing left that redirects, a redirect is now refused (Node's
 * fetch throws, which the screen reads as no answer), as main's other
 * requests refuse one (docs/SECURITY.md §13 rule 12). The checksum still
 * decides what is unpacked; this decides only where the bytes may come from.
 */
const PACK_REQUEST = { redirect: 'error', credentials: 'omit' } as const satisfies RequestInit

/**
 * The held packs the owner's release file last released, in memory only:
 * nothing is written to disk or to settings, so a fresh start holds them
 * again until the next press reads the file.
 */
let released: ReadonlySet<string> = new Set()

/** A held pack (`HELD_PACK_IDS`) the release file has not released: listed as Coming soon, never installed. */
export function isHeld(id: string): boolean {
  return HELD_PACK_IDS.has(id) && !released.has(id)
}

/** For tests only: forget the last release answer, as a fresh start does. */
export function resetReleasedForTests(): void {
  released = new Set()
}

/**
 * Read the owner's release file (`PACK_RELEASE_ADDRESS`), only after a press.
 *
 * A 2xx releases what `releasedPacks` takes from it; an answer over
 * `RELEASE_MAX_BYTES`, or not JSON, releases nothing. Any other status (404
 * while there is no file) releases nothing, so deleting the file holds the
 * packs again. A request that throws (offline, a redirect, the time limit)
 * keeps the last answer. One time limit covers the request and the body's
 * read. Nothing of the file is ever logged.
 */
async function readReleaseFile(): Promise<void> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('the release file stopped responding'))
    }, RELEASE_TIMEOUT_MS)
  })
  try {
    released = await Promise.race([askReleaseFile(controller.signal), deadline])
  } catch {
    // Offline, a redirect, or no answer in time: the last answer stands.
  } finally {
    clearTimeout(timer)
  }
}

async function askReleaseFile(signal: AbortSignal): Promise<ReadonlySet<string>> {
  const response = await fetch(PACK_RELEASE_ADDRESS, { signal, ...PACK_REQUEST })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return new Set()
  }
  const bytes = await bytesUpTo(response, RELEASE_MAX_BYTES, signal)
  if (bytes === null) return new Set()
  try {
    return releasedPacks(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return new Set()
  }
}

/** The whole body when it is at most `max` BYTES, else null; the read stops at the cap and when `signal` aborts. */
async function bytesUpTo(response: Response, max: number, signal: AbortSignal): Promise<Uint8Array | null> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array(0)
  const stop = (): void => void reader.cancel().catch(() => undefined)
  signal.addEventListener('abort', stop, { once: true })
  const chunks: Uint8Array[] = []
  let received = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (signal.aborted) throw new Error('the release file stopped responding')
      received += value.byteLength
      if (received > max) return null
      chunks.push(value)
    }
  } finally {
    signal.removeEventListener('abort', stop)
    await reader.cancel().catch(() => undefined)
  }
  const all = new Uint8Array(received)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.byteLength
  }
  return all
}

/** Where installed packs live. `assetsRoot()` prefers this when it has content. */
export function packRoot(): string {
  return join(app.getPath('userData'), 'assets')
}

function receiptPath(id: string): string {
  return join(packRoot(), '.packs', `${id}.json`)
}

interface Receipt {
  id: string
  version: number
  installedAt: string
  files: number
}

/** The version of a pack on disk, or null if it is not installed. */
export async function installedVersion(id: string): Promise<number | null> {
  try {
    const receipt = JSON.parse(await readFile(receiptPath(id), 'utf8')) as Receipt
    return Number.isInteger(receipt.version) ? receipt.version : null
  } catch {
    return null
  }
}

/**
 * Has anything at all been installed?
 *
 * `assetsRoot()` uses this to decide whether to prefer the pack root over a
 * bundled or development `assets/` folder. Cheap on purpose — it runs at
 * startup, before the first catalog scan.
 */
export async function packRootHasContent(): Promise<boolean> {
  try {
    const entries = await readdir(packRoot())
    return entries.some((name) => name !== '.packs')
  } catch {
    return false
  }
}

/**
 * Point the catalog at the pack root, or away from it.
 *
 * `assetsRoot()` resolves synchronously because it is read on nearly every
 * catalog call, so the disk check that decides it lives here and sets a flag.
 * Called once at startup and again after every install and removal — a pack
 * that arrived and a root that still points at the empty bundled folder is the
 * same to the user as a download that did nothing.
 */
export async function refreshPacksInstalled(): Promise<boolean> {
  const has = await packRootHasContent()
  setPacksInstalled(has)
  return has
}

export type { PackListing }

/**
 * Every pack this build knows about, with what is installed.
 *
 * Always the built-in list: since 2026-12-16 a refresh no longer reads a
 * newer pack list (`manifest.json`), only the owner's release file, which can
 * release a held pack and nothing more. A failed refresh is not an error worth
 * showing: the built-in list is a complete, working answer, and the panel must
 * open whether or not a server is up.
 */
export async function listPacks(options: { refresh?: boolean } = {}): Promise<PackListing[]> {
  if (options.refresh) await readReleaseFile()

  return Promise.all(
    BUILT_IN_MANIFEST.packs.map(async (pack) => ({
      ...pack,
      state: packState(pack, await installedVersion(pack.id), isHeld(pack.id))
    }))
  )
}

export interface InstallOptions {
  signal?: AbortSignal
  onProgress?: (progress: number | null, message: string) => void
}

/**
 * Fetch, verify and unpack one pack.
 *
 * Order matters and is the whole design: the archive is fully downloaded and
 * its checksum checked BEFORE anything is written into the library. A pack that
 * arrives truncated or altered leaves the existing library untouched rather
 * than half-replacing it, which is the difference between "try again" and
 * "reinstall the app".
 */
export async function installPack(pack: Pack, options: InstallOptions = {}): Promise<PackListing> {
  const { signal, onProgress } = options
  if (!isValidPackId(pack.id)) throw new Error(`Refusing a pack with an unusable id: ${pack.id}`)
  // The one door: whoever asks, a held pack is refused before any request.
  if (isHeld(pack.id)) throw new Error(PACK_HELD)
  const stop = (): void => {
    if (signal?.aborted) throw new CancelledError()
  }
  stop()

  onProgress?.(0, `fetching ${pack.name}`)
  const archive = await download(pack, signal, onProgress)
  stop()

  onProgress?.(null, 'checking what arrived')
  const actual = createHash('sha256').update(archive).digest('hex')
  if (actual !== pack.sha256) {
    throw new Error(
      `${pack.name} did not match its published checksum (${actual.slice(0, 12)}… vs ${pack.sha256.slice(0, 12)}…). Nothing was installed.`
    )
  }

  onProgress?.(null, 'unpacking')
  const tar = gunzipSync(archive)
  const entries = readTar(tar, safeMemberPath)
  stop()

  /*
   * Into a staging directory, then swapped in.
   *
   * Writing straight into the live folder means a cancel halfway leaves a
   * half-installed pack that looks installed — the receipt is what marks it
   * complete, and it is written last for exactly that reason.
   */
  const target = join(packRoot(), pack.id)
  /*
   * Dotted, so the catalog scanner skips it.
   *
   * `scanAssets` treats every non-dot directory under the root as an installed
   * pack and scans it. A staging folder left behind by a crash — the one case
   * the `catch` below cannot clean up — would otherwise be catalogued as a
   * second copy of everything in it. One naming rule, already enforced by the
   * dotfile skip in `walk`, rather than a second exclusion to keep in step.
   */
  const staging = join(packRoot(), `.${pack.id}.installing`)
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })

  try {
    let written = 0
    for (const entry of entries) {
      stop()
      const out = join(staging, entry.name)
      await mkdir(dirname(out), { recursive: true })
      await writeFile(out, tar.subarray(entry.offset, entry.offset + entry.size))
      // Only the executable bit, and only where it was set. Packs contain data,
      // but restoring the mode wholesale would be a way to smuggle one in.
      if (process.platform !== 'win32' && (entry.mode & 0o111) !== 0) {
        await chmod(out, 0o755)
      }
      written++
      if (written % 25 === 0) onProgress?.(null, `unpacking ${written} of ${entries.length}`)
    }

    await rm(target, { recursive: true, force: true })
    // `rename` across the same volume is atomic; both paths are under userData.
    const { rename } = await import('node:fs/promises')
    await rename(staging, target)

    await mkdir(dirname(receiptPath(pack.id)), { recursive: true })
    const receipt: Receipt = {
      id: pack.id,
      version: pack.version,
      installedAt: new Date().toISOString(),
      files: entries.length
    }
    await writeFile(receiptPath(pack.id), JSON.stringify(receipt, null, 2))
  } catch (err) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
    throw err
  }

  onProgress?.(1, `${pack.name} installed`)
  return { ...pack, state: packState(pack, pack.version, isHeld(pack.id)) }
}

/** Remove a pack and its receipt. The library simply has fewer choices after. */
export async function removePack(id: string): Promise<void> {
  if (!isValidPackId(id)) throw new Error(`Refusing to remove an unusable id: ${id}`)
  await rm(join(packRoot(), id), { recursive: true, force: true })
  await rm(receiptPath(id), { force: true }).catch(() => undefined)
}

/**
 * The archive, with progress.
 *
 * Streamed rather than `arrayBuffer()`d so a 150MB pack reports a moving bar
 * instead of sitting at zero and then finishing — which for a download this
 * size reads as the app having hung.
 *
 * Two limits (fine-tuning Round 8, item 16): the whole download's own
 * (`DOWNLOAD_TIMEOUT_MS`), and a stall: `PACK_STALL_MS` with no bytes, before
 * the answer or between two pieces, restarted by each piece, so a slow
 * download that keeps moving is never stopped by it. Nothing retries: the
 * download is the person's press. Each failure is said in main's own words
 * (`packNotDownloaded`, `packNotNow`, `packStalled`, `packTooSlow`), the
 * cause kept on the Error and never logged.
 */
async function download(
  pack: Pack,
  signal: AbortSignal | undefined,
  onProgress: InstallOptions['onProgress']
): Promise<Buffer> {
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), DOWNLOAD_TIMEOUT_MS)
  const quiet = new AbortController()
  let stall = setTimeout(() => quiet.abort(), PACK_STALL_MS)
  const restartStall = (): void => {
    clearTimeout(stall)
    stall = setTimeout(() => quiet.abort(), PACK_STALL_MS)
  }
  const combined = AbortSignal.any(signal ? [signal, timeout.signal, quiet.signal] : [timeout.signal, quiet.signal])

  try {
    const response = await fetch(pack.url, { signal: combined, ...PACK_REQUEST })
    restartStall()
    if (!response.ok) throw new PackRefused(packNotNow(pack.name))

    const declared = Number(response.headers.get('content-length'))
    const total = Number.isFinite(declared) && declared > 0 ? declared : pack.bytes
    const chunks: Uint8Array[] = []
    let received = 0

    /*
     * No body to stream is no pack. Not read some other way: `arrayBuffer()`
     * would take an answer of any length into memory, past the cap below.
     */
    const reader = response.body?.getReader()
    if (!reader) throw new PackRefused(packNotNow(pack.name))

    // A limit that fires mid-read ends the read here too, whatever the body does with the abort.
    const end = (): void => void reader.cancel().catch(() => undefined)
    combined.addEventListener('abort', end, { once: true })
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (combined.aborted) {
          await reader.cancel().catch(() => undefined)
          throw new Error('the download was stopped')
        }
        if (done) break
        restartStall()
        chunks.push(value)
        received += value.byteLength
        /*
         * Never more than the manifest's size, read. An answer longer than
         * `pack.bytes` cannot be the published file, so the rest is not
         * fetched into memory; what was read already fails the checksum below,
         * with its own sentence, and nothing is unpacked.
         */
        if (received > pack.bytes) {
          await reader.cancel().catch(() => undefined)
          break
        }
        /*
         * Never exactly 1 from here: 1 is installPack's own last word ("installed"), and the pack list reads it as
         * "nothing left to cancel" (shared/assets/pack.ts `packButton`). The last piece, or an answer longer than its
         * content-length, shows a bar with no fraction instead, as the checksum and the unpack after it do.
         */
        onProgress?.(received >= total ? null : packProgress(received, total), `fetching ${pack.name}`)
      }
    } finally {
      combined.removeEventListener('abort', end)
    }
    return Buffer.concat(chunks)
  } catch (err) {
    // In this order: the person's own cancel, the stall, the whole limit, a refusal, anything else.
    if (signal?.aborted) throw new CancelledError()
    if (quiet.signal.aborted) throw new Error(packStalled(pack.name), { cause: err })
    if (timeout.signal.aborted) throw new Error(packTooSlow(pack.name), { cause: err })
    if (err instanceof PackRefused) throw new Error(err.message)
    throw new Error(packNotDownloaded(pack.name), { cause: err })
  } finally {
    clearTimeout(timer)
    clearTimeout(stall)
  }
}

/** The storage's refusal (a status, or no body), told apart from a network failure in `download`'s catch. */
class PackRefused extends Error {}
