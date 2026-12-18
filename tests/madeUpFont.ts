/*
 * A made-up font for the caption tests (fine-tuning Round 5, the wrap): an
 * sfnt with head, hhea, maxp, hmtx and cmap (formats 4 and 12), and OS/2 when
 * asked, enough for captions/fontMetrics.ts to read its advances, its size
 * factor and its weight. Not a test file: the tests import it.
 */

export interface MadeUp {
  upm?: number
  /** Advance of each glyph, glyph 0 (.notdef) first; numberOfHMetrics is this length unless `hMetrics` says fewer. */
  advances: number[]
  hMetrics?: number
  /** Subtables in the order their records are written: code point to glyph. */
  subtables: { platform: number; encoding: number; format: 4 | 12; map: [number, number][]; rangeDelta?: number }[]
  /** An OS/2 table with this weight and win ascent + descent, for main's choice of file and its size factor. */
  os2?: { weight: number; winAscent: number; winDescent: number }
}

function format4(map: [number, number][], rangeDelta?: number): Uint8Array {
  // One segment per code point (idDelta), then the closing 0xFFFF segment.
  // Sorted by code point, as the format requires (the reader stops at the first segment ending at or after the code).
  // With `rangeDelta`, each code point's segment reads its glyph from glyphIdArray (an idRangeOffset) holding glyph - rangeDelta, with idDelta rangeDelta.
  const sorted = [...map].sort((x, y) => x[0] - y[0])
  const segs = [...sorted.map(([c, g]) => ({ start: c, end: c, delta: (g - (rangeDelta === undefined ? c : 0)) & 0xffff })), { start: 0xffff, end: 0xffff, delta: 1 }]
  const n = segs.length
  const ranged = rangeDelta !== undefined
  const out = new Uint8Array(16 + n * 8 + (ranged ? sorted.length * 2 : 0))
  const v = new DataView(out.buffer)
  v.setUint16(0, 4)
  v.setUint16(2, out.length)
  v.setUint16(6, n * 2)
  segs.forEach((s, i) => {
    v.setUint16(14 + 2 * i, s.end)
    v.setUint16(16 + 2 * n + 2 * i, s.start)
    if (ranged && i < sorted.length) {
      v.setUint16(16 + 4 * n + 2 * i, rangeDelta & 0xffff)
      // From this idRangeOffset entry to glyphIdArray[i]: 2n bytes on.
      v.setUint16(16 + 6 * n + 2 * i, 2 * n)
      v.setUint16(16 + 8 * n + 2 * i, (sorted[i][1] - rangeDelta) & 0xffff)
      return
    }
    v.setUint16(16 + 4 * n + 2 * i, s.delta)
    v.setUint16(16 + 6 * n + 2 * i, 0)
  })
  return out
}

function format12(map: [number, number][]): Uint8Array {
  const out = new Uint8Array(16 + map.length * 12)
  const v = new DataView(out.buffer)
  v.setUint16(0, 12)
  v.setUint32(4, out.length)
  v.setUint32(12, map.length)
  map.forEach(([c, g], i) => {
    v.setUint32(16 + i * 12, c)
    v.setUint32(20 + i * 12, c)
    v.setUint32(24 + i * 12, g)
  })
  return out
}

/** A made-up sfnt with head, hhea, maxp, hmtx and cmap: enough for the reader. */
export function madeUpFont(o: MadeUp): Uint8Array {
  const head = new Uint8Array(54)
  new DataView(head.buffer).setUint16(18, o.upm ?? 1000)
  const hMetrics = o.hMetrics ?? o.advances.length
  const hhea = new Uint8Array(36)
  new DataView(hhea.buffer).setUint16(34, hMetrics)
  const maxp = new Uint8Array(6)
  new DataView(maxp.buffer).setUint16(4, o.advances.length)
  const hmtx = new Uint8Array(hMetrics * 4 + (o.advances.length - hMetrics) * 2)
  o.advances.slice(0, hMetrics).forEach((a, i) => new DataView(hmtx.buffer).setUint16(i * 4, a))
  const bodies = o.subtables.map((s) => (s.format === 4 ? format4(s.map, s.rangeDelta) : format12(s.map)))
  const cmap = new Uint8Array(4 + bodies.length * 8 + bodies.reduce((n, b) => n + b.length, 0))
  const cv = new DataView(cmap.buffer)
  cv.setUint16(2, bodies.length)
  let at = 4 + bodies.length * 8
  o.subtables.forEach((s, i) => {
    cv.setUint16(4 + i * 8, s.platform)
    cv.setUint16(6 + i * 8, s.encoding)
    cv.setUint32(8 + i * 8, at)
    cmap.set(bodies[i], at)
    at += bodies[i].length
  })
  const tables: [string, Uint8Array][] = [['cmap', cmap], ['head', head], ['hhea', hhea], ['hmtx', hmtx], ['maxp', maxp]]
  if (o.os2) {
    const os2 = new Uint8Array(96)
    const ov = new DataView(os2.buffer)
    ov.setUint16(4, o.os2.weight)
    ov.setUint16(74, o.os2.winAscent)
    ov.setUint16(76, o.os2.winDescent)
    tables.push(['OS/2', os2])
  }
  const dir = 12 + tables.length * 16
  const out = new Uint8Array(dir + tables.reduce((n, [, b]) => n + b.length, 0))
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x00010000)
  v.setUint16(4, tables.length)
  let data = dir
  tables.forEach(([name, bytes], i) => {
    out.set([...name].map((c) => c.charCodeAt(0)), 12 + i * 16)
    v.setUint32(12 + i * 16 + 8, data)
    v.setUint32(12 + i * 16 + 12, bytes.length)
    out.set(bytes, data)
    data += bytes.length
  })
  return out
}
