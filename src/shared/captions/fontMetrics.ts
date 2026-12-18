/**
 * What libass's Fontsize means for one font file, read from the file
 * (fine-tuning Round 5, item 3).
 *
 * The canvas painter draws a caption at its size as the font's em: a glyph
 * `h` font units tall is `h x size / unitsPerEm` pixels (shared/captions/line.ts,
 * render/textPaint.ts). libass does not: it sizes a face so that its line
 * height, OS/2 `usWinAscent + usWinDescent` (hhea's ascender minus descender
 * when that sum is 0, libass's `set_font_metrics`), equals the Fontsize. So
 * the same number burns smaller by `unitsPerEm / (usWinAscent + usWinDescent)`,
 * a ratio each face has its own of (Anton 0.577, Bebas Neue 0.769, Paytone
 * One 0.613, Noto Sans Devanagari 0.525, the library's faces from 0.389 to
 * 0.989). Measured with the bundled ffmpeg on the Mac on 2026-12-18: at the
 * Fontsize times this factor libass's ink is the painter's em-sized height
 * within half a pixel for all four (tests/integration/libassSize.int.test.ts
 * measures it again on both CI runners).
 *
 * `libassSizeFactor` is that inverse ratio, the number the Fontsize is
 * multiplied by (main's `prepareCaptions`, captions/ass.ts `fontScale`).
 * A collection ('ttcf') is read by its first face. Clamped to [0.25, 4];
 * anything that is not a readable sfnt, or has no usable metrics, gives 1:
 * the file as it was written before this.
 *
 * Pure: bytes in, a number out. No dependency.
 */

const MIN_FACTOR = 0.25
const MAX_FACTOR = 4

function u16(b: Uint8Array, at: number): number {
  return (b[at] << 8) | b[at + 1]
}
function i16(b: Uint8Array, at: number): number {
  const v = u16(b, at)
  return v & 0x8000 ? v - 0x10000 : v
}
function u32(b: Uint8Array, at: number): number {
  return ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3])
}
function tag(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
}

/** The tables of the face whose directory starts at `at`: tag to [offset, length], or null when it is not an sfnt. */
function tablesAt(b: Uint8Array, at: number): Map<string, [number, number]> | null {
  if (at < 0 || at + 12 > b.length) return null
  const version = tag(b, at)
  if (version !== '\u0000\u0001\u0000\u0000' && version !== 'OTTO' && version !== 'true') return null
  const count = u16(b, at + 4)
  const tables = new Map<string, [number, number]>()
  for (let i = 0; i < count; i++) {
    const rec = at + 12 + i * 16
    if (rec + 16 > b.length) return null
    const offset = u32(b, rec + 8)
    const length = u32(b, rec + 12)
    if (offset + length > b.length) continue
    tables.set(tag(b, rec), [offset, length])
  }
  return tables
}

/** The tables of the file's face: a collection's first. */
function faceTables(b: Uint8Array): Map<string, [number, number]> | null {
  if (b.length < 12) return null
  if (tag(b, 0) === 'ttcf') {
    if (b.length < 16 || u32(b, 8) < 1) return null
    return tablesAt(b, u32(b, 12))
  }
  return tablesAt(b, 0)
}

/**
 * The number a style's Fontsize is multiplied by so that libass draws this
 * face at the em size the canvas draws it: (OS/2 usWinAscent + usWinDescent)
 * / head.unitsPerEm, or hhea's ascender minus descender over it when the win
 * sum is 0; clamped to [0.25, 4]; 1 for anything unreadable.
 */
export function libassSizeFactor(bytes: Uint8Array): number {
  const tables = faceTables(bytes)
  if (!tables) return 1
  const head = tables.get('head')
  if (!head || head[1] < 20) return 1
  const unitsPerEm = u16(bytes, head[0] + 18)
  if (!(unitsPerEm > 0)) return 1

  let height = 0
  const os2 = tables.get('OS/2')
  // Read as libass does: (short)usWinAscent + (short)usWinDescent.
  if (os2 && os2[1] >= 78) height = i16(bytes, os2[0] + 74) + i16(bytes, os2[0] + 76)
  if (!(height > 0)) {
    const hhea = tables.get('hhea')
    height = hhea && hhea[1] >= 8 ? i16(bytes, hhea[0] + 4) - i16(bytes, hhea[0] + 6) : 0
  }
  if (!(height > 0)) return 1

  const factor = height / unitsPerEm
  if (!Number.isFinite(factor)) return 1
  return Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, factor))
}

/** The face's OS/2 usWeightClass (400 regular, 700 bold), or null when the file has none: how main picks one file of a family with several. */
export function fontWeightClass(bytes: Uint8Array): number | null {
  const os2 = faceTables(bytes)?.get('OS/2')
  if (!os2 || os2[1] < 6) return null
  return u16(bytes, os2[0] + 4)
}

/**
 * Where libass and a shaper part ways from a plain sum of advances: a mark
 * (it sits on the letter before it) and the scripts whose letters a shaper
 * reorders, joins or stacks. Text holding one is not measured.
 */
const SHAPED = /[\p{M}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}]/u

/** The (platform, encoding) pairs a shaper takes a Unicode cmap from, best first (HarfBuzz's `find_best_subtable`). */
const CMAP_ORDER: [number, number][] = [[3, 10], [0, 6], [0, 4], [3, 1], [0, 3], [0, 2], [0, 1], [0, 0]]

/** The glyph of a code point in one cmap subtable (formats 4 and 12), 0 for none; null when the subtable cannot be read. */
function glyphOf(b: Uint8Array, sub: number, end: number, code: number): number | null {
  if (sub + 4 > end) return null
  const format = u16(b, sub)
  if (format === 4) {
    if (sub + 14 > end) return null
    const segX2 = u16(b, sub + 6)
    if (segX2 % 2 !== 0) return null
    const ends = sub + 14
    const starts = ends + segX2 + 2
    const deltas = starts + segX2
    const ranges = deltas + segX2
    if (ranges + segX2 > end) return null
    if (code > 0xffff) return 0
    for (let s = 0; s < segX2 / 2; s++) {
      if (code > u16(b, ends + 2 * s)) continue
      const start = u16(b, starts + 2 * s)
      if (code < start) return 0
      const delta = u16(b, deltas + 2 * s)
      const range = u16(b, ranges + 2 * s)
      if (range === 0) return (code + delta) & 0xffff
      const at = ranges + 2 * s + range + 2 * (code - start)
      if (at + 2 > end) return null
      const g = u16(b, at)
      return g === 0 ? 0 : (g + delta) & 0xffff
    }
    return 0
  }
  if (format === 12) {
    if (sub + 16 > end) return null
    const groups = u32(b, sub + 12)
    if (sub + 16 + groups * 12 > end) return null
    for (let i = 0; i < groups; i++) {
      const at = sub + 16 + i * 12
      const first = u32(b, at)
      const last = u32(b, at + 4)
      if (code >= first && code <= last) return u32(b, at + 8) + (code - first)
    }
    return 0
  }
  return null
}

/**
 * A measurer of the face's advance widths (fine-tuning Round 5, the wrap):
 * the advance of a string in ems, the sum of each character's horizontal
 * advance (hmtx, through hhea's numberOfHMetrics) of the glyph the face's
 * Unicode cmap gives it, over head.unitsPerEm. Read from the same bytes as
 * `libassSizeFactor` (a collection by its first face). No kerning, no GPOS,
 * no ligatures: a plain sum, which is what lets main measure a caption line
 * the way the canvas wraps it without a canvas.
 *
 * Null for a string it cannot measure: a character the face has no glyph
 * for (libass would draw it from another face), a mark or a shaped script's
 * letter (`SHAPED`: a shaper changes those widths), or tables it cannot
 * read (only cmap formats 4 and 12 are read). Bounds-checked: never throws.
 */
export function advanceReader(bytes: Uint8Array): (text: string) => number | null {
  const none = (): null => null
  const tables = faceTables(bytes)
  if (!tables) return none
  const head = tables.get('head')
  const hhea = tables.get('hhea')
  const hmtx = tables.get('hmtx')
  const maxp = tables.get('maxp')
  const cmap = tables.get('cmap')
  if (!head || head[1] < 20 || !hhea || hhea[1] < 36 || !hmtx || !maxp || maxp[1] < 6 || !cmap || cmap[1] < 4) return none
  const unitsPerEm = u16(bytes, head[0] + 18)
  const metrics = u16(bytes, hhea[0] + 34)
  const glyphs = u16(bytes, maxp[0] + 4)
  if (!(unitsPerEm > 0) || metrics < 1 || hmtx[1] < metrics * 4) return none

  const cmapEnd = cmap[0] + cmap[1]
  const count = u16(bytes, cmap[0] + 2)
  if (cmap[0] + 4 + count * 8 > cmapEnd) return none
  let sub = -1
  for (const [platform, encoding] of CMAP_ORDER) {
    for (let i = 0; i < count && sub < 0; i++) {
      const rec = cmap[0] + 4 + i * 8
      if (u16(bytes, rec) === platform && u16(bytes, rec + 2) === encoding) sub = cmap[0] + u32(bytes, rec + 4)
    }
    if (sub >= 0) break
  }
  if (sub < 0 || sub >= cmapEnd) return none

  const cache = new Map<number, number | null>()
  const advanceOf = (code: number): number | null => {
    if (cache.has(code)) return cache.get(code)!
    const glyph = glyphOf(bytes, sub, cmapEnd, code)
    const advance = glyph === null || glyph === 0 || glyph >= glyphs ? null : u16(bytes, hmtx[0] + 4 * Math.min(glyph, metrics - 1))
    cache.set(code, advance)
    return advance
  }
  return (text) => {
    if (SHAPED.test(text)) return null
    let sum = 0
    for (const char of text) {
      const advance = advanceOf(char.codePointAt(0)!)
      if (advance === null) return null
      sum += advance
    }
    return sum / unitsPerEm
  }
}
