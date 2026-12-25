import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { filterGraphOf } from '@shared/render/graphFile'

/**
 * The plan's filtergraph, written to a file for `-filter_complex_script`.
 *
 * The whole graph used to be one argument, and Windows caps a command line at
 * 32,767 characters: a talk cut into 55 pieces was past that, and ffmpeg
 * would not start — on Windows only (docs/CLIPS.md §3.7, EFFECTS.md §47).
 * Written synchronously because the queue needs its handle at once; it is
 * one small text file, UTF-8, which is what ffmpeg makes of its own argv on
 * Windows anyway.
 */
export function writeGraph(args: readonly string[], dir: string): string {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `graph-${randomUUID()}.txt`)
  writeFileSync(file, filterGraphOf(args), 'utf8')
  return file
}
