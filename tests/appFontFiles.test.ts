import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { APP_FONT_FILES, faceWeights, fontFamilyFromFilename } from '@shared/assets/catalog'

/*
 * The app's own faces are files in the repository, not only names in a list
 * (docs/CLIPS.md §6.20, D10).
 *
 * APP_FONT_FILES names what the scan lists from the app's folder and what the
 * Library leaves out of "empty"; .gitignore's negations are what put the
 * files in that folder on a clean checkout. Every other case builds its own
 * temporary folders, so a renamed face, or a negation with a typo that leaves
 * one untracked, would pass the suite — and on CI's libass, and on a machine
 * with a pack, the face would quietly be missing. On CI the folder holds only
 * what git tracks, so a file missing there is a file not committed.
 *
 * Membership of each name, not a snapshot of the folder: the Mac's
 * assets/fonts also holds the library's 88 fonts.
 */
const APP_FONTS_DIR = resolve(__dirname, '../assets/fonts')

describe("the app's own faces are committed beside their licences", () => {
  it.each([...APP_FONT_FILES])('%s is a file in assets/fonts, with its OFL text beside it', (name) => {
    const face = resolve(APP_FONTS_DIR, name)
    expect(existsSync(face) && statSync(face).isFile(), `${name} is not in assets/fonts`).toBe(true)
    // R6: a licence file beside every family — OFL-<family stem>.txt.
    const stem = name.replace(/-[A-Za-z]+\.(ttf|otf)$/i, '')
    expect(stem, `${name} has no family stem`).not.toBe(name)
    const licence = resolve(APP_FONTS_DIR, `OFL-${stem}.txt`)
    expect(existsSync(licence) && statSync(licence).isFile(), `OFL-${stem}.txt is not beside ${name}`).toBe(true)
  })
})

/** The weights a font file holds: its `fvar` table's `wght` axis, or null for a file of one weight. */
function weightsIn(file: string): [number, number] | null {
  const bytes = readFileSync(file)
  for (let i = 0; i < bytes.readUInt16BE(4); i++) {
    const record = 12 + i * 16
    if (bytes.toString('latin1', record, record + 4) !== 'fvar') continue
    const table = bytes.readUInt32BE(record + 8)
    const axes = table + bytes.readUInt16BE(table + 4)
    for (let a = 0; a < bytes.readUInt16BE(table + 8); a++) {
      const axis = axes + a * bytes.readUInt16BE(table + 10)
      if (bytes.toString('latin1', axis, axis + 4) === 'wght') return [bytes.readInt32BE(axis + 4) / 65536, bytes.readInt32BE(axis + 12) / 65536]
    }
  }
  return null
}

/** Every `new FontFace(...)` under a folder, to its last bracket. */
function facesMade(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return facesMade(path)
    if (!/\.tsx?$/.test(entry.name)) return []
    return [...readFileSync(path, 'utf8').matchAll(/new FontFace\(.*\)/g)].map((m) => m[0])
  })
}

describe('a face of the app that holds more than one weight is registered with them', () => {
  // From 400 and not from its lightest: what was drawn at 400 because that was all there was stays as it is.
  it.each([...APP_FONT_FILES])('%s', (name) => {
    const held = weightsIn(resolve(APP_FONTS_DIR, name))
    if (held) expect([held[0] <= 400, held[1] > 400], `${held}`).toEqual([true, true])
    expect(faceWeights(fontFamilyFromFilename(name))).toEqual(held ? { weight: `400 ${held[1]}` } : undefined)
  })

  it('by the window and by the page that draws the captions alike', () => {
    const made = facesMade(resolve(__dirname, '../src'))
    expect(made).toHaveLength(2)
    for (const call of made) expect(call).toMatch(/, faceWeights\((font\.)?family\)\)$/)
  })
})
