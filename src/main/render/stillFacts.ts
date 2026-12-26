import { constants as fsConstants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isLocalAbsolutePath } from '@shared/localPath'
import type { MediaAsset, Project } from '@shared/timeline'

/*
 * What the export has to know about a still before it is planned: is it a PNG
 * with a palette that has clear entries? Only such a picture has to be
 * converted ahead of a move or a hold (shared/render/plan.ts
 * `keepClearParts`), and its name does not say so: most PNGs have no palette,
 * and a palette PNG can be saved as logo.jpg, which ffmpeg reads by its
 * content all the same. The planner reads no file, so it is read here.
 *
 * No Electron import, so a test can use it. Nothing here writes to the log: a
 * line would carry the name of a person's file.
 */

/** Up to `length` bytes from `position`; fewer, or none, where the file ends. */
export type ReadAt = (position: number, length: number) => Promise<Uint8Array>

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The signature, then IHDR as far as its colour type, the byte at offset 25. */
const HEADER_BYTES = 26
const PALETTE = 3
/** IHDR's last byte: 8 of signature, 4 of length, 4 of type, 13 of data, 4 of crc. */
const IHDR_END = 32
/** How many chunks may stand between IHDR and the picture before the walk gives up. */
const MOST_CHUNKS = 64

/**
 * True for a PNG with a palette and a tRNS chunk (its clear entries) ahead of
 * the picture's data, false for any other file, null when the file is too
 * short to say.
 *
 * A palette PNG whose chunks cannot be followed to its data is true, the safe
 * side: converting an opaque picture costs time and nothing else.
 */
export async function clearPaletteOf(read: ReadAt): Promise<boolean | null> {
  const head = await read(0, HEADER_BYTES)
  if (head.length < HEADER_BYTES) return null
  if (SIGNATURE.some((byte, i) => head[i] !== byte)) return false
  if (head[HEADER_BYTES - 1] !== PALETTE) return false
  try {
    let end = IHDR_END
    // One more than may stand ahead of the data, so the data itself is seen after the last of them.
    for (let n = 0; n <= MOST_CHUNKS; n++) {
      // The last byte of the chunk before, then this one's length and type.
      const bytes = await read(end, 9)
      // The file ends exactly where a chunk does: no clear entries in it.
      if (bytes.length === 1) return false
      // It ends inside a chunk, or a chunk's length points past its end.
      if (bytes.length < 9) return true
      const type = String.fromCharCode(...bytes.subarray(5, 9))
      if (type === 'tRNS') return true
      if (type === 'IDAT' || type === 'IEND') return false
      end += 12 + new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1)
    }
  } catch {
    // The disk stopped answering part of the way: what is known is that it has a palette.
  }
  return true
}

/** Run `use` over a file's bytes, by position. A folder or a pipe is refused, and opening a pipe does not wait. */
export type WithFile = <T>(path: string, use: (read: ReadAt) => Promise<T>) => Promise<T>

export const withFile: WithFile = async (path, use) => {
  const handle = await open(path, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0))
  try {
    if (!(await handle.stat()).isFile()) throw new Error('not a file')
    return await use(async (position, length) => {
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(length), 0, length, position)
      return buffer.subarray(0, bytesRead)
    })
  } finally {
    await handle.close()
  }
}

/** The still pictures the project's clips use, each once. Drawn frames are not among them: the plan never converts those. */
export function stillsOf(project: Project): MediaAsset[] {
  const used = new Set(project.clips.map((clip) => clip.assetId))
  return project.assets.filter((asset) => asset.kind === 'image' && !asset.frames && used.has(asset.id))
}

/** How many files are open at once. */
const AT_ONCE = 8

/**
 * `clearPaletteOf` for each still, by asset id. One that could not be read has
 * no entry, and the planner then goes by its name; so has one whose path is
 * not a file of this computer (docs/SECURITY.md §13), which is never opened.
 * Once `stopped` says so, no further file is opened.
 */
export async function clearPalettes(
  stills: readonly Pick<MediaAsset, 'id' | 'path'>[],
  using: WithFile = withFile,
  stopped: () => boolean = () => false
): Promise<Record<string, boolean>> {
  const found: [string, boolean][] = []
  const waiting = stills.filter((still) => isLocalAbsolutePath(still.path))
  const worker = async (): Promise<void> => {
    for (let still = waiting.pop(); still && !stopped(); still = waiting.pop()) {
      const clear = await using(still.path, clearPaletteOf).catch(() => null)
      if (clear !== null) found.push([still.id, clear])
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, waiting.length) }, worker))
  return Object.fromEntries(found)
}
