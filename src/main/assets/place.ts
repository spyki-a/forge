import { mkdir, access, writeFile } from 'node:fs/promises'
import { join, extname, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { app } from 'electron'
import sharp from 'sharp'
import { RASTER_FOLDER } from '@shared/assets/catalog'
import { resolveAssetFile } from './scan'

/**
 * Prepare a library asset for the timeline.
 *
 * SVG is the reason this exists: browsers render it natively, ffmpeg does not
 * decode it at all. Stickers and titles are therefore rasterised once to PNG and
 * cached, so the same file works in both the preview and the render. Raster
 * formats pass through untouched.
 */

/** Rasterised at this height; wide enough to scale up a little without softening. */
const RASTER_HEIGHT = 1024

function cacheDir(): string {
  return join(app.getPath('userData'), RASTER_FOLDER)
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/**
 * The file a library picture is rasterised to, by its path in the library
 * (forward slashes on both systems). The same name on every computer with the
 * same pack, which is how an open finds which emoji a missing one was
 * (openCards.ts).
 */
export function rasterName(relativePath: string): string {
  return `${createHash('sha1').update(relativePath).digest('hex').slice(0, 16)}.png`
}

export async function preparePlaceableFile(relativePath: string): Promise<string> {
  const absolute = resolveAssetFile(relativePath)
  if (extname(absolute).toLowerCase() !== '.svg') return absolute

  // Keyed by path so a library file that changes on disk produces a new cache
  // entry rather than serving a stale raster forever.
  const target = join(cacheDir(), rasterName(relativePath))
  if (await exists(target)) return target

  await mkdir(cacheDir(), { recursive: true })
  const png = await sharp(absolute, { density: 300 })
    .resize({
      height: RASTER_HEIGHT,
      fit: 'contain',
      // Transparent, not white: these are overlays, and a white box behind a
      // sticker defeats the entire point of placing it over video.
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png()
    .toBuffer()

  await writeFile(target, png)
  return target
}

export function placeableName(relativePath: string): string {
  return basename(relativePath).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
}

/**
 * A placed file's name in the Media pool: the catalogue entry's own name, as
 * the Library shows it (an emoji's character, a prop's word, a sound's
 * title), and the file's name only for a file with no entry (a voice-over, a
 * still the editor rendered). Fine-tuning Round 8 item 5: an emoji used to
 * land as its code ('1F525'), so the pool and the Library named one thing two
 * ways.
 */
export function placedName(entry: { name: string } | undefined, file: string): string {
  return entry?.name || placeableName(file)
}
