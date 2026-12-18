import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { advanceReader } from '@shared/captions/fontMetrics'
import { madeUpFont } from './madeUpFont'

/*
 * THE FACE'S ADVANCE WIDTHS, READ FROM THE FILE (fine-tuning Round 5, the
 * wrap). main measures a caption line with these to decide its rows the way
 * the canvas does, so libass cannot wrap it one way with one word lit and
 * another with the next (captions/ass.ts `fontMeasure`).
 *
 * Every expected number on the two committed Noto files is computed here by
 * this file's own reader of cmap and hmtx (`ownAdvances`), never copied from
 * the function. NotoSansDevanagari's best Unicode cmap is (3,10) format 12,
 * NotoSansTelugu's is (3,1) format 4, so the two files cover both formats;
 * the made-up fonts below cover the choice between subtables, the marks, a
 * glyph past numberOfHMetrics, and the broken files.
 */

const FONTS = resolve(__dirname, '../assets/fonts')
const DEVANAGARI = join(FONTS, 'NotoSansDevanagari-Regular.ttf')
const TELUGU = join(FONTS, 'NotoSansTelugu-Regular.ttf')

/** This test's own reader: each character's advance from the (3,10) cmap if there is one, else (3,1), over unitsPerEm. */
function ownAdvances(bytes: Uint8Array, text: string): { em: number; format: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const t: Record<string, number> = {}
  for (let i = 0; i < v.getUint16(4); i++) t[String.fromCharCode(...bytes.slice(12 + i * 16, 16 + i * 16))] = v.getUint32(12 + i * 16 + 8)
  const upm = v.getUint16(t.head + 18)
  const hMetrics = v.getUint16(t.hhea + 34)
  const subs = new Map<string, number>()
  for (let i = 0; i < v.getUint16(t.cmap + 2); i++) {
    const rec = t.cmap + 4 + i * 8
    subs.set(`${v.getUint16(rec)},${v.getUint16(rec + 2)}`, t.cmap + v.getUint32(rec + 4))
  }
  const sub = subs.get('3,10') ?? subs.get('3,1')!
  const format = v.getUint16(sub)
  const glyph = (code: number): number => {
    if (format === 12) {
      for (let g = 0; g < v.getUint32(sub + 12); g++) {
        const at = sub + 16 + g * 12
        if (code >= v.getUint32(at) && code <= v.getUint32(at + 4)) return v.getUint32(at + 8) + code - v.getUint32(at)
      }
      return 0
    }
    const n = v.getUint16(sub + 6) / 2
    for (let s = 0; s < n; s++) {
      const end = v.getUint16(sub + 14 + 2 * s)
      if (code > end) continue
      const start = v.getUint16(sub + 16 + 2 * n + 2 * s)
      if (code < start) return 0
      const delta = v.getUint16(sub + 16 + 4 * n + 2 * s)
      const rangeAt = sub + 16 + 6 * n + 2 * s
      const range = v.getUint16(rangeAt)
      if (range === 0) return (code + delta) & 0xffff
      const g = v.getUint16(rangeAt + range + 2 * (code - start))
      return g === 0 ? 0 : (g + delta) & 0xffff
    }
    return 0
  }
  let sum = 0
  for (const ch of text) {
    const g = glyph(ch.codePointAt(0)!)
    if (g === 0) throw new Error(`no glyph for ${ch}`)
    sum += v.getUint16(t.hmtx + 4 * Math.min(g, hMetrics - 1))
  }
  return { em: sum / upm, format }
}

/** The table record's length field of one table, for a truncated copy. */
function withTableLength(font: Uint8Array, name: string, length: number): Uint8Array {
  const out = font.slice()
  const v = new DataView(out.buffer)
  for (let i = 0; i < v.getUint16(4); i++) {
    if (String.fromCharCode(...out.slice(12 + i * 16, 16 + i * 16)) === name) v.setUint32(12 + i * 16 + 12, length)
  }
  return out
}

const A = 0x41
const B = 0x42
const SPACE = 0x20

describe('advanceReader: a string’s advance in ems, from the face’s own cmap and hmtx', () => {
  it('the two committed Noto faces: the digits and the space as their tables hold them, through both cmap formats', () => {
    const formats = new Set<number>()
    for (const file of [DEVANAGARI, TELUGU]) {
      const bytes = readFileSync(file)
      const measure = advanceReader(bytes)
      for (const text of ['1', '0123456789', ' ', '11 22 333333', '111 22 33333']) {
        const own = ownAdvances(bytes, text)
        formats.add(own.format)
        expect(measure(text), `${file} '${text}'`).toBeCloseTo(own.em, 10)
      }
      // Not all one width, so a reader of the wrong glyph cannot pass by chance.
      expect(measure('1')).not.toBeCloseTo(measure(' ')!, 3)
    }
    expect([...formats].sort((x, y) => x - y)).toEqual([4, 12])
  })

  it('a character the face has no glyph for: null (libass would draw it from another face)', () => {
    for (const file of [DEVANAGARI, TELUGU]) {
      const measure = advanceReader(readFileSync(file))
      expect(measure('A'), file).toBeNull()
      expect(measure('11 A'), file).toBeNull()
      expect(measure('1'), file).not.toBeNull()
    }
  })

  it('cmap format 4 and format 12, and the Unicode subtable a shaper picks, not the first one written', () => {
    const four = madeUpFont({ advances: [0, 500, 300, 250], subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 1], [B, 2], [SPACE, 3]] }] })
    expect(advanceReader(four)('AB A')).toBeCloseTo((500 + 300 + 250 + 500) / 1000, 10)
    const twelve = madeUpFont({ upm: 2048, advances: [0, 500, 300, 250], subtables: [{ platform: 3, encoding: 10, format: 12, map: [[A, 1], [B, 2], [SPACE, 3]] }] })
    expect(advanceReader(twelve)('BA')).toBeCloseTo(800 / 2048, 10)
    // (3,1) written first maps A to glyph 1; (3,10), the full-repertoire one a shaper prefers, maps it to glyph 2.
    const both = madeUpFont({
      advances: [0, 500, 300],
      subtables: [
        { platform: 3, encoding: 1, format: 4, map: [[A, 1]] },
        { platform: 3, encoding: 10, format: 12, map: [[A, 2]] }
      ]
    })
    expect(advanceReader(both)('A')).toBeCloseTo(0.3, 10)
  })

  it('cmap format 4 through glyphIdArray: the idDelta is added to the array’s glyph', () => {
    // A's segment reads glyph 1 from the array and adds idDelta 2: glyph 3 (250), not 1 (500).
    const font = madeUpFont({ advances: [0, 500, 300, 250, 100], subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 3], [B, 4]], rangeDelta: 2 }] })
    expect(advanceReader(font)('A')).toBeCloseTo(0.25, 10)
    expect(advanceReader(font)('AB')).toBeCloseTo(0.35, 10)
  })

  it('a glyph past numberOfHMetrics takes the last metric’s advance', () => {
    const font = madeUpFont({ advances: [0, 400, 600, 999], hMetrics: 2, subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 1], [B, 3]] }] })
    expect(advanceReader(font)('B')).toBeCloseTo(0.4, 10)
  })

  it('a mark, or a letter of a script a shaper reorders or joins: null', () => {
    const font = madeUpFont({ advances: [0, 500, 0, 600], subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 1], [0x0301, 2], [0x0e01, 3]] }] })
    const measure = advanceReader(font)
    expect(measure('A')).toBeCloseTo(0.5, 10)
    expect(measure('A\u0301')).toBeNull()
    expect(measure('\u0e01')).toBeNull()
  })

  it('garbage, an empty buffer, a cut-off file and a table shorter than it says: null, never a throw', () => {
    const good = madeUpFont({ advances: [0, 500, 300], subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 1], [B, 2]] }] })
    expect(advanceReader(good)('AB')).toBeCloseTo(0.8, 10)
    const noto = readFileSync(DEVANAGARI)
    const broken: Uint8Array[] = [
      new Uint8Array(0),
      new Uint8Array(64).fill(0xff),
      Uint8Array.from({ length: 4096 }, (_, i) => (i * 7919) & 0xff),
      noto.subarray(0, 2000),
      good.subarray(0, good.length - 10),
      withTableLength(good, 'cmap', 10),
      // The cmap's records and the subtable's header inside it, its segment arrays past its end.
      withTableLength(good, 'cmap', 4 + 8 + 16),
      withTableLength(good, 'hmtx', 4),
      withTableLength(good, 'hhea', 20),
      withTableLength(good, 'maxp', 2)
    ]
    for (const [i, bytes] of broken.entries()) {
      let answer: number | null = 0
      expect(() => (answer = advanceReader(bytes)('AB')), `case ${i}`).not.toThrow()
      expect(answer, `case ${i}`).toBeNull()
    }
  })
})
