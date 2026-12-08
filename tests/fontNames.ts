/*
 * A font file's own names, read from its `name` table: the small reader the
 * caption faces' table is checked with (src/shared/captions/libassFaces.ts,
 * tests/libassFaces.test.ts, tests/integration/libassFaces.int.test.ts). No
 * dependency: an sfnt file (.ttf, .otf) or a collection (.ttc) is a table
 * directory and a list of name records, and only those are read.
 *
 * libass matches a style's font name against names the file holds, never
 * the file's own name. Which names was MEASURED against its own `fontselect`
 * log on 2026-12-03, family by family over the whole library and then name
 * by name (tests/integration/libassFaces.int.test.ts holds the measurement
 * and checks it again wherever the files are): see `libassFindsByName`.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fontFamilyFromFilename } from '@shared/assets/catalog'
import { FONT_EXT } from '@shared/media'

/** The names one face in a file holds, each list without repeats. */
export interface FaceNames {
  /** The face's outlines are CFF (an 'OTTO' sfnt): libass then matches its PostScript name, not its full name. */
  cff: boolean
  /** Name id 1 (family), from the Windows platform's records (platform 3), every language. */
  family: string[]
  /** Name id 4 (full name), Windows platform, every language. */
  full: string[]
  /** Name id 6 (PostScript name), any platform. */
  postscript: string[]
  /** Name id 1 from the Mac (1) and Unicode (0) platforms' records: FreeType's family name when there is no Windows one. */
  otherFamily: string[]
}

function u16(b: Uint8Array, at: number): number {
  return (b[at] << 8) | b[at + 1]
}
function u32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3])
}
function tag(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
}

function utf16be(b: Uint8Array, at: number, length: number): string {
  let s = ''
  for (let i = 0; i + 1 < length; i += 2) s += String.fromCharCode(u16(b, at + i))
  return s
}
function latin1(b: Uint8Array, at: number, length: number): string {
  let s = ''
  for (let i = 0; i < length; i++) s += String.fromCharCode(b[at + i])
  return s
}

const add = (list: string[], value: string): void => {
  const v = value.replace(/\0/g, '').trim()
  if (v && !list.includes(v)) list.push(v)
}

/** The names of the face whose table directory starts at `at`. */
function faceAt(b: Uint8Array, at: number): FaceNames {
  const names: FaceNames = { cff: tag(b, at) === 'OTTO', family: [], full: [], postscript: [], otherFamily: [] }
  if (at + 12 > b.length) return names
  const tables = u16(b, at + 4)
  let nameAt = -1
  for (let i = 0; i < tables; i++) {
    const rec = at + 12 + i * 16
    if (rec + 16 > b.length) break
    if (tag(b, rec) === 'name') nameAt = u32(b, rec + 8)
  }
  if (nameAt < 0 || nameAt + 6 > b.length) return names
  const count = u16(b, nameAt + 2)
  const strings = nameAt + u16(b, nameAt + 4)
  for (let i = 0; i < count; i++) {
    const rec = nameAt + 6 + i * 12
    if (rec + 12 > b.length) break
    const platform = u16(b, rec)
    const id = u16(b, rec + 6)
    const length = u16(b, rec + 8)
    const offset = strings + u16(b, rec + 10)
    if (offset + length > b.length) continue
    const text = platform === 1 ? latin1(b, offset, length) : utf16be(b, offset, length)
    if (id === 6) add(names.postscript, text)
    if (platform === 3 && id === 1) add(names.family, text)
    else if (platform === 3 && id === 4) add(names.full, text)
    else if (platform !== 3 && id === 1) add(names.otherFamily, text)
  }
  return names
}

/**
 * A font file's own licence words (docs/BETA.md R6, tests/packFonts.test.ts):
 * name id 0 (the copyright line, which carries any Reserved Font Names) and
 * id 13 (the licence description), from the first face's Windows records,
 * else any platform's. Empty strings for a file with neither.
 */
export function fontLicenceWords(bytes: Uint8Array): { copyright: string; licence: string } {
  const out = { copyright: '', licence: '' }
  let at = 0
  if (bytes.length < 12) return out
  if (tag(bytes, 0) === 'ttcf') at = u32(bytes, 12)
  const tables = u16(bytes, at + 4)
  let nameAt = -1
  for (let i = 0; i < tables; i++) {
    const rec = at + 12 + i * 16
    if (rec + 16 > bytes.length) break
    if (tag(bytes, rec) === 'name') nameAt = u32(bytes, rec + 8)
  }
  if (nameAt < 0 || nameAt + 6 > bytes.length) return out
  const count = u16(bytes, nameAt + 2)
  const strings = nameAt + u16(bytes, nameAt + 4)
  const windows = { copyright: false, licence: false }
  for (let i = 0; i < count; i++) {
    const rec = nameAt + 6 + i * 12
    if (rec + 12 > bytes.length) break
    const platform = u16(bytes, rec)
    const id = u16(bytes, rec + 6)
    const length = u16(bytes, rec + 8)
    const offset = strings + u16(bytes, rec + 10)
    if (offset + length > bytes.length) continue
    const key = id === 0 ? 'copyright' : id === 13 ? 'licence' : null
    if (!key || windows[key]) continue
    out[key] = (platform === 1 ? latin1(bytes, offset, length) : utf16be(bytes, offset, length)).replace(/\0/g, '').trim()
    if (platform === 3) windows[key] = true
  }
  return out
}

/** Every face in a font file: one for .ttf/.otf, each of a collection's for .ttc. Empty for a file that is neither. */
export function fontFaceNames(bytes: Uint8Array): FaceNames[] {
  if (bytes.length < 12) return []
  if (tag(bytes, 0) === 'ttcf') {
    const n = u32(bytes, 8)
    return Array.from({ length: n }, (_, i) => faceAt(bytes, u32(bytes, 12 + i * 4)))
  }
  const version = u32(bytes, 0)
  if (version !== 0x00010000 && tag(bytes, 0) !== 'OTTO' && tag(bytes, 0) !== 'true') return []
  return [faceAt(bytes, 0)]
}

/**
 * Whether libass finds a face in this file when a style asks for `family`,
 * case-insensitively, by the rule measured on 2026-12-03 with the bundled
 * macOS ffmpeg (4.4), each name asked for in an .ass Style line:
 *
 *   - the face's family name (name id 1) from the Windows records, any
 *     language; a face with none is known by FreeType's family name, the Mac
 *     or Unicode record's (Futura.ttc and Copperplate.ttc were found so);
 *     "ALFA SLAB ONE" found Alfa Slab One;
 *   - a TrueType face's full name (name id 4), any language: "Impact Label
 *     SWL Reversed", "Arial Black Normal" and the Catalan "Arial Negreta"
 *     were found; its PostScript name was not ("Anton-Regular",
 *     "Kanit-Black" went to Helvetica);
 *   - a CFF face's PostScript name ("DunkerPERSONALUSE-Regular",
 *     "Snasm-LightItalic" found), and NOT its full name ("Dunker PERSONAL USE
 *     Regular", "Snasm Light Italic" went to Helvetica).
 *
 * Name id 16 (the typographic family) is never read: "Montserrat" is the
 * Montserrat file's id 16 and went to Helvetica.
 */
export function libassFindsByName(faces: FaceNames[], family: string): boolean {
  const want = family.toLowerCase()
  const is = (n: string): boolean => n.toLowerCase() === want
  return faces.some(
    (f) =>
      (f.family.length > 0 ? f.family : f.otherFamily).some(is) ||
      (f.cff ? f.postscript : f.full).some(is)
  )
}

/** The folders the catalog takes fonts from in a library root (main/assets/scan.ts KIND_DIRS.font). */
export const CATALOG_FONT_DIRS = ['fonts', 'font'] as const
/** The one folder libass is given (main/fontsDir.ts: `<assets>/fonts`); it does not look into subfolders. */
export const LIBASS_FONT_DIR = 'fonts'
const SFNT = /\.(ttf|otf|ttc)$/i

/**
 * Every family the catalog lists from a library root, the way scanAssets
 * walks it (the 'fonts' and 'font' folders, every subfolder, every FONT_EXT,
 * names starting with a dot skipped), each with the faces libass can SEE:
 * only an .ttf/.otf/.ttc file sitting directly in `<root>/fonts` (libass's
 * fontsdir, which it does not walk, measured 2026-12-03: Anton in a
 * subfolder gave Helvetica). A family whose files are all elsewhere (a
 * subfolder, the 'font' alias, .woff or .woff2, unreadable) has no faces, so
 * `libassFindsByName` says no and the table must hold it.
 */
export function libraryFamilies(root: string): Map<string, FaceNames[]> {
  const families = new Map<string, FaceNames[]>()
  const exts = new Set(FONT_EXT.map((e) => `.${e}`))
  const walk = (dir: string, top: boolean): void => {
    let items: string[]
    try {
      items = readdirSync(dir)
    } catch {
      return
    }
    for (const name of items) {
      if (name.startsWith('.')) continue
      const full = join(dir, name)
      let isDir = false
      try {
        isDir = statSync(full).isDirectory()
      } catch {
        continue
      }
      if (isDir) {
        walk(full, false)
        continue
      }
      const dot = name.lastIndexOf('.')
      if (dot < 0 || !exts.has(name.slice(dot).toLowerCase())) continue
      const family = fontFamilyFromFilename(name)
      let faces: FaceNames[] = []
      if (top && SFNT.test(name)) {
        try {
          faces = fontFaceNames(readFileSync(full))
        } catch {
          faces = []
        }
      }
      families.set(family, [...(families.get(family) ?? []), ...faces])
    }
  }
  for (const alias of CATALOG_FONT_DIRS) walk(join(root, alias), alias === LIBASS_FONT_DIR)
  return families
}
