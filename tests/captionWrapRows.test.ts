import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { buildAss } from '@shared/captions/ass'
import { advanceReader } from '@shared/captions/fontMetrics'
import { captionSpec } from '@shared/captions/line'
import { DEFAULT_CAPTION_STYLE, resolveStyle } from '@shared/captions/style'
import { drawTextOnto } from '@shared/render/textPaint'
import { fontPxOf, wrapRows } from '@shared/render/textLayout'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Segment, Word } from '@shared/transcript'
import { libassFontFaces, prepareCaptions } from '../src/main/captions'
import { madeUpFont } from './madeUpFont'

/*
 * A BURNED-IN LINE KEEPS ITS ROWS WHILE ITS WORDS LIGHT (fine-tuning Round 5,
 * the wrap). At the true size a line can reach the wrap width, and libass
 * lays the lit word out at its pop (\fscx/\fscy 118), so it wrapped one line
 * into one row with one word lit and two with the next (measured with the
 * bundled ffmpeg: Anton 'WE ARE DANCING' at 1080x1920, rows 1, 2, 2; Noto
 * digits '11 22 333333' at 540x960, 1, 1, 2). The canvas decides rows on the
 * unpopped words and never jumps. So buildAss, given the face's advance
 * widths, decides each line's rows ONCE with the canvas's own rule
 * (textLayout.ts `wrapRows`) and writes every event of the line with \q2 and
 * the same \N places. The render check is tests/integration/libassSize.int.test.ts.
 */

const W = 1080
const H = 1920

describe('wrapRows: the canvas’s greedy rule', () => {
  // Each letter 10 wide, a space 10: a row's width is its characters x 10.
  const width = (text: string): number => text.length * 10

  it('one row, a break after the first word, after the second, three rows, and a word wider than the limit', () => {
    expect(wrapRows(['ab', 'cd', 'ef'], width, 80)).toEqual([['ab', 'cd', 'ef']])
    // Exactly the limit still fits: only wider breaks.
    expect(wrapRows(['ab', 'cd', 'ef'], width, 79)).toEqual([['ab', 'cd'], ['ef']])
    expect(wrapRows(['abcdef', 'gh', 'ij'], width, 80)).toEqual([['abcdef'], ['gh', 'ij']])
    expect(wrapRows(['abc', 'def', 'ghijkl'], width, 80)).toEqual([['abc', 'def'], ['ghijkl']])
    expect(wrapRows(['abcdef', 'ghijkl', 'mnopqr'], width, 80)).toEqual([['abcdef'], ['ghijkl'], ['mnopqr']])
    // A word wider than the limit takes a row of its own, before and after.
    expect(wrapRows(['ab', 'abcdefghijkl', 'cd'], width, 80)).toEqual([['ab'], ['abcdefghijkl'], ['cd']])
    expect(wrapRows([], width, 80)).toEqual([])
  })

  it('is the one rule: the painter and buildAss each call it once, and neither keeps a loop of its own', () => {
    const paint = readFileSync(resolve(__dirname, '../src/shared/render/textPaint.ts'), 'utf8')
    const ass = readFileSync(resolve(__dirname, '../src/shared/captions/ass.ts'), 'utf8')
    expect([...paint.matchAll(/wrapRows\(/g)]).toHaveLength(1)
    expect([...ass.matchAll(/wrapRows\(/g)]).toHaveLength(1)
    expect(paint).not.toMatch(/const candidate = current/)
  })
})

/** A 2D context measuring each character as 0.6 of the font's px, recording each fillText's row and px. */
function fakeContext(): { ctx: CanvasRenderingContext2D; filled: { text: string; y: number; px: number }[] } {
  const filled: { text: string; y: number; px: number }[] = []
  const state: Record<string | symbol, unknown> = { font: '10px sans-serif' }
  const pxOf = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  const stub: unknown = new Proxy(function stub() {}, { get: () => stub, apply: () => stub })
  const ctx = new Proxy(
    {},
    {
      get(_t, key) {
        if (key === 'measureText') return (text: string) => ({ width: text.length * pxOf() * 0.6 })
        if (key === 'fillText') return (text: string, _x: number, y: number) => filled.push({ text, y, px: pxOf() })
        if (key in state) return state[key]
        return () => stub
      },
      set(_t, key, value) {
        state[key] = value
        return true
      }
    }
  ) as unknown as CanvasRenderingContext2D
  return { ctx, filled }
}

/** The same widths for buildAss: 0.6 em a character. */
const fakeMeasure = (text: string): number | null => (text.includes('X') ? null : text.length * 0.6)

function wordsOf(texts: string[], from = 0, startMs = 0): Word[] {
  return texts.map((text, i) => ({ index: from + i, text, startMs: startMs + i * 400, endMs: startMs + i * 400 + 350, confidence: 1 }))
}

function oneLine(texts: string[]): { segments: Segment[]; words: Word[] } {
  const words = wordsOf(texts)
  return { segments: [{ id: 's0', text: texts.join(' '), startMs: 0, endMs: words[words.length - 1].endMs, wordStart: 0, wordEnd: words.length - 1 }], words }
}

/** Each Dialogue line's text field. */
function eventTexts(ass: string): string[] {
  return ass.split('\n').filter((l) => l.startsWith('Dialogue:')).map((l) => l.split(',').slice(9).join(','))
}

/** The words of each row of one event's text, tags taken out. */
function rowsOfEvent(text: string): string[][] {
  return text.replace(/\{[^}]*\}/g, '').split('\\N').map((row) => row.split(' '))
}

describe('the canvas and buildAss decide the same rows from the same widths', () => {
  const style = resolveStyle('pop', { fontFamily: 'Fake' })
  const cases: [string, string[], number[]][] = [
    ['one row', ['ab', 'cd', 'efg'], [3]],
    ['a break after the first word', ['abcdefg', 'hij', 'k'], [1, 2]],
    ['a break after the second word', ['abc', 'def', 'ghijklm'], [2, 1]],
    ['three rows', ['abcdefg', 'hijklmn', 'opqrstu'], [1, 1, 1]],
    ['a word wider than the wrap width', ['ab', 'abcdefghijklmno'], [1, 1]]
  ]
  for (const [name, texts, counts] of cases) {
    it(name, () => {
      const { ctx, filled } = fakeContext()
      const list = wordsOf(texts)
      drawTextOnto(ctx, captionSpec(style, list, -1), W, H)
      const canvasRows = [...new Map(filled.map((f) => [`${f.text}@${f.y}`, f])).values()].sort((a, b) => a.y - b.y).map((f) => f.text.split(' '))
      expect(canvasRows.map((r) => r.length), 'the canvas').toEqual(counts)

      const { segments, words } = oneLine(texts)
      const events = eventTexts(buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => fakeMeasure }))
      expect(events).toHaveLength(texts.length)
      for (const text of events) {
        expect(text.startsWith('{\\q2}'), text).toBe(true)
        expect(rowsOfEvent(text), text).toEqual(canvasRows)
      }
    })
  }

  it('a word wider than the wrap width: the line shrinks as the painter shrinks the block, the lit word popped from there', () => {
    const { ctx, filled } = fakeContext()
    const texts = ['ab', 'abcdefghijklmno']
    drawTextOnto(ctx, captionSpec(style, wordsOf(texts), -1), W, H)
    const px = fontPxOf({ size: style.fontSize / 1080 }, H)
    const drawn = filled[filled.length - 1].px
    expect(drawn).toBeLessThan(px)
    const fit = Math.floor((drawn / px) * 100)
    const { segments, words } = oneLine(texts)
    const events = eventTexts(buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => fakeMeasure }))
    const pop = Math.round(style.highlightScale * fit)
    expect(events[0]).toContain(`\\fscx${pop}\\fscy${pop}}AB\\N`)
    expect(events[0]).toContain(`\\fscx${fit}\\fscy${fit}}ABCDEFGHIJKLMNO`)
    expect(events[1]).toContain(`\\fscx${fit}\\fscy${fit}}AB\\N`)
    // And a line with no such word keeps 100, the pop as it always was.
    const fits = eventTexts(buildAss(oneLine(['ab', 'cd']).segments, oneLine(['ab', 'cd']).words, { width: W, height: H, style, fontMeasure: () => fakeMeasure }))
    expect(fits[0]).toContain(`\\fscx${Math.round(style.highlightScale * 100)}\\fscy`)
    expect(fits[0]).toContain('\\fscx100\\fscy100}CD')
  })
})

describe('buildAss with a measure: every event of a line the same rows, and only where it could measure', () => {
  const style = resolveStyle('pop', { fontFamily: 'Fake' })
  // Three lines: two the measure reads, one with a word it cannot (an 'X').
  const texts = [['abcdefg', 'hij', 'k'], ['xyz', 'ab', 'cd'], ['abc', 'def', 'ghijklm']]
  const segments: Segment[] = []
  const words: Word[] = []
  texts.forEach((line, s) => {
    const list = wordsOf(line, s * 3, s * 2000)
    words.push(...list)
    segments.push({ id: `s${s}`, text: line.join(' '), startMs: list[0].startMs, endMs: list[list.length - 1].endMs, wordStart: s * 3, wordEnd: s * 3 + 2 })
  })
  const plain = buildAss(segments, words, { width: W, height: H, style })
  const asked: [string, boolean][] = []
  const measured = buildAss(segments, words, { width: W, height: H, style, fontMeasure: (family, bold) => (asked.push([family, bold]), fakeMeasure) })

  it('writes \\q2 and the same \\N places on every event of a measured line', () => {
    const events = eventTexts(measured)
    expect(events).toHaveLength(9)
    for (const line of [events.slice(0, 3), events.slice(6, 9)]) {
      const shapes = line.map((t) => t.replace(/\{[^}]*\}/g, ''))
      expect(new Set(shapes).size, shapes.join(' | ')).toBe(1)
      for (const t of line) expect(t.startsWith('{\\q2}')).toBe(true)
    }
    expect(rowsOfEvent(events[0])).toEqual([['ABCDEFG'], ['HIJ', 'K']])
    expect(rowsOfEvent(events[6])).toEqual([['ABC', 'DEF'], ['GHIJKLM']])
    expect(asked.every(([family, bold]) => family === 'Fake' && bold === style.bold)).toBe(true)
  })

  it('a line with a word that does not measure is written exactly as today', () => {
    const today = plain.split('\n').filter((l) => l.startsWith('Dialogue:'))
    const now = measured.split('\n').filter((l) => l.startsWith('Dialogue:'))
    expect(now.slice(3, 6)).toEqual(today.slice(3, 6))
    expect(now.slice(3, 6).some((l) => l.includes('\\q2') || l.includes('\\N'))).toBe(false)
    // And the header is today's.
    expect(measured.split('[Events]')[0]).toBe(plain.split('[Events]')[0])
  })

  it('no measure for the face, or none at all: today’s bytes', () => {
    expect(buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => undefined })).toBe(plain)
    expect(buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => () => null })).toBe(plain)
    expect(buildAss(segments, words, { width: W, height: H, style: DEFAULT_CAPTION_STYLE })).toBe(
      buildAss(segments, words, { width: W, height: H, style: DEFAULT_CAPTION_STYLE, fontMeasure: undefined })
    )
  })

  it('the committed Noto digits near the wrap width at 540x960: one row on every event, as the canvas keeps it', () => {
    const noto = advanceReader(readFileSync(resolve(__dirname, '../assets/fonts/NotoSansDevanagari-Regular.ttf')))
    const digits = resolveStyle('pop', { fontFamily: 'Noto Sans Devanagari' })
    const { segments: s, words: w } = oneLine(['11', '22', '333333'])
    const px = fontPxOf({ size: digits.fontSize / 1080 }, 960)
    const safe = 540 - 2 * Math.round(540 * 0.06)
    // Near the limit: within 5% of it, unpopped.
    expect(noto('11 22 333333')! * px).toBeLessThanOrEqual(safe)
    expect(noto('11 22 333333')! * px).toBeGreaterThan(safe * 0.95)
    // With the face's size factor too, as main hands both: the rows are still decided at the canvas's px, not the Fontsize's.
    const events = eventTexts(buildAss(s, w, { width: 540, height: 960, style: digits, fontMeasure: () => noto, fontScale: () => 1.9 }))
    expect(events.map((t) => rowsOfEvent(t).length)).toEqual([1, 1, 1])
    for (const t of events) expect(t.startsWith('{\\q2}')).toBe(true)
  })
})

describe('the rows are decided from the words shown, in the line’s own face and weight', () => {
  const px = fontPxOf({ size: resolveStyle('pop').fontSize / 1080 }, H)
  const safe = W - 2 * Math.round(W * 0.06)
  const wide = (text: string): number | null => {
    const m = fakeMeasure(text)
    return m === null ? null : m * 2
  }
  const decided = (texts: string[], measure: (t: string) => number | null): string[][] =>
    wrapRows(texts, (t) => (measure(t) ?? NaN) * px, safe)

  it('a line a trim cuts: its rows over the shown words only, never a hidden one', () => {
    const style = resolveStyle('pop', { fontFamily: 'Fake' })
    const { segments, words } = oneLine(['abcdefg', 'hij', 'k'])
    // All three words would break after the first; the two shown fit one row.
    expect(decided(['ABCDEFG', 'HIJ', 'K'], fakeMeasure)).toHaveLength(2)
    expect(decided(['HIJ', 'K'], fakeMeasure)).toEqual([['HIJ', 'K']])
    const events = eventTexts(buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => fakeMeasure, rangeMs: { startMs: 360, endMs: 5000 } }))
    expect(events).toHaveLength(2)
    for (const t of events) {
      expect(t.startsWith('{\\q2}'), t).toBe(true)
      expect(t.includes('\\N'), t).toBe(false)
      expect(rowsOfEvent(t)).toEqual([['HIJ', 'K']])
    }
  })

  it('a bold look: its rows from the bold face’s widths', () => {
    const style = resolveStyle('pop', { fontFamily: 'Fake', bold: true })
    expect(style.bold).toBe(true)
    const texts = ['ab', 'cd', 'efg']
    const shown = texts.map((t) => t.toUpperCase())
    // The premise: the regular widths keep one row, the bold (twice as wide) break it.
    expect(decided(shown, fakeMeasure)).toHaveLength(1)
    const bold = decided(shown, wide)
    expect(bold.length).toBeGreaterThan(1)
    const asked: [string, boolean][] = []
    const { segments, words } = oneLine(texts)
    const events = eventTexts(
      buildAss(segments, words, { width: W, height: H, style, fontMeasure: (family, b) => (asked.push([family, b]), b ? wide : fakeMeasure) })
    )
    for (const t of events) expect(rowsOfEvent(t), t).toEqual(bold)
    expect(asked).toContainEqual(['Fake', true])
  })

  it('caption looks in turn: each line’s rows from its own look’s family', () => {
    const lookA = resolveStyle('pop', { fontFamily: 'Wide' })
    const lookB = resolveStyle('pop', { fontFamily: 'Narrow' })
    const texts = ['ab', 'cd', 'efg']
    const shown = texts.map((t) => t.toUpperCase())
    const segments: Segment[] = []
    const words: Word[] = []
    // Lines 0 to 4 take the first look, line 5 the second (looks.ts LOOK_EVERY).
    for (let s = 0; s < 6; s++) {
      const list = wordsOf(texts, s * 3, s * 2000)
      words.push(...list)
      segments.push({ id: `s${s}`, text: texts.join(' '), startMs: list[0].startMs, endMs: list[2].endMs, wordStart: s * 3, wordEnd: s * 3 + 2 })
    }
    const asked: string[] = []
    const ass = buildAss(segments, words, {
      width: W, height: H, style: lookA, looks: [lookA, lookB],
      fontMeasure: (family) => (asked.push(family), family === 'Wide' ? wide : fakeMeasure)
    })
    const events = eventTexts(ass)
    expect(events).toHaveLength(18)
    const wideRows = decided(shown, wide)
    expect(wideRows.length).toBeGreaterThan(1)
    for (const t of events.slice(0, 15)) expect(rowsOfEvent(t), t).toEqual(wideRows)
    for (const t of events.slice(15)) expect(rowsOfEvent(t), t).toEqual([shown])
    expect(asked).toContain('Wide')
    expect(asked).toContain('Narrow')
  })

  it('no space glyph, a word with a space at its edge, or a backslash in a word: the line as libass wraps it, today’s bytes', () => {
    const style = resolveStyle('pop', { fontFamily: 'Fake' })
    const today = (segments: Segment[], words: Word[]): string => buildAss(segments, words, { width: W, height: H, style })
    const measured = (segments: Segment[], words: Word[], measure: (t: string) => number | null): string =>
      buildAss(segments, words, { width: W, height: H, style, fontMeasure: () => measure })
    const plain = oneLine(['abcdefg', 'hij', 'k'])
    expect(measured(plain.segments, plain.words, (t) => (t === ' ' ? null : fakeMeasure(t)))).toBe(today(plain.segments, plain.words))
    const edged = oneLine(['abcdefg', 'hij', 'k'])
    edged.words[1] = { ...edged.words[1], text: ' hij' }
    expect(measured(edged.segments, edged.words, fakeMeasure)).toBe(today(edged.segments, edged.words))
    // Under \q2 a backslash and n is a hard break libass makes, and the canvas never does.
    const slash = oneLine(['go\\nnow', 'ok'])
    expect(measured(slash.segments, slash.words, fakeMeasure)).toBe(today(slash.segments, slash.words))
  })
})

describe('main hands buildAss a measure exactly for the families it reads a factor for', () => {
  let dir = ''
  const saved = { fonts: process.env.FORGE_FONTS_DIR, userData: process.env.FORGE_TEST_USERDATA }
  const A = 0x41

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forge-caption-wrap-'))
    await mkdir(join(dir, 'fonts', 'nested'), { recursive: true })
    await copyFile(resolve(__dirname, '../assets/fonts/NotoSansDevanagari-Regular.ttf'), join(dir, 'fonts', 'NotoSansDevanagari-Regular.ttf'))
    const face = (advance: number, weight: number, win: number): Uint8Array =>
      madeUpFont({ advances: [0, advance], subtables: [{ platform: 3, encoding: 1, format: 4, map: [[A, 1]] }], os2: { weight, winAscent: win, winDescent: 0 } })
    await writeFile(join(dir, 'fonts', 'Madeup-Regular.ttf'), face(500, 400, 1200))
    await writeFile(join(dir, 'fonts', 'Madeup-Bold.ttf'), face(700, 700, 1500))
    // Unfound by libass under its catalogue name, with a file all the same.
    await writeFile(join(dir, 'fonts', 'Montserrat-ExtraBold.ttf'), face(600, 800, 1400))
    // Only in a subfolder: libass does not walk it.
    await writeFile(join(dir, 'fonts', 'nested', 'Deep-Regular.ttf'), face(600, 400, 1400))
    process.env.FORGE_FONTS_DIR = join(dir, 'fonts')
    process.env.FORGE_TEST_USERDATA = dir
  })

  afterAll(async () => {
    for (const [key, value] of [['FORGE_FONTS_DIR', saved.fonts], ['FORGE_TEST_USERDATA', saved.userData]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('a measure where a file gave the factor, from that same file; none for a family with no file, unfound, or no folder', async () => {
    const looks = [
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Madeup', bold: false },
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Madeup', bold: true },
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Noto Sans Devanagari', bold: false },
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Anton', bold: false },
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Montserrat', bold: false },
      { ...DEFAULT_CAPTION_STYLE, fontFamily: 'Deep', bold: false }
    ]
    const { fontScale, fontMeasure } = await libassFontFaces(join(dir, 'fonts'), looks)
    // The same file for both answers: the regular's factor 1.2 and advance 0.5, the bold's 1.5 and 0.7.
    expect(fontScale('Madeup', false)).toBeCloseTo(1.2, 10)
    expect(fontMeasure('Madeup', false)?.('A')).toBeCloseTo(0.5, 10)
    expect(fontScale('Madeup', true)).toBeCloseTo(1.5, 10)
    expect(fontMeasure('Madeup', true)?.('A')).toBeCloseTo(0.7, 10)
    expect(fontMeasure('Noto Sans Devanagari', false)?.('1')).toBeGreaterThan(0)
    for (const family of ['Anton', 'Montserrat', 'Deep']) {
      expect(fontScale(family, false), family).toBe(1)
      expect(fontMeasure(family, false), family).toBeUndefined()
    }
    const none = await libassFontFaces(undefined, looks)
    expect(none.fontMeasure('Madeup', false)).toBeUndefined()
    expect(none.fontScale('Madeup', false)).toBe(1)
  })

  function project(fontFamily: string, texts: string[]): Project {
    const asset: MediaAsset = {
      id: 'v', path: '/media/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 90,
      width: 540, height: 960, fps: 30, hasVideo: true, hasAudio: true, size: 0
    }
    const clip: Clip = {
      id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
    }
    const { segments, words } = oneLine(texts)
    return {
      ...emptyProject(),
      settings: { width: 540, height: 960, fps: 30, sampleRate: 48000 },
      tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
      assets: [asset],
      clips: [clip],
      transcripts: { v: { assetId: 'v', language: 'en', model: 'made-up', durationMs: 3000, words, segments } },
      captions: { enabled: true, styleId: 'pop', overrides: { fontFamily } }
    }
  }

  it('prepareCaptions: the Noto digits get decided rows; a family with no file is written as libass wraps it', async () => {
    const read = async (family: string, texts: string[]): Promise<string[]> => {
      const prepared = await prepareCaptions(project(family, texts), { width: 540, height: 960 })
      if (!prepared) throw new Error('nothing prepared')
      const ass = await readFile(prepared.subtitlesPath, 'utf8')
      await prepared.cleanup()
      return eventTexts(ass)
    }
    const noto = await read('Noto Sans Devanagari', ['11', '22', '333333'])
    expect(noto.length).toBe(3)
    for (const t of noto) expect(t.startsWith('{\\q2}'), t).toBe(true)
    const anton = await read('Anton', ['we', 'are', 'dancing'])
    expect(anton.length).toBe(3)
    for (const t of anton) expect(t.includes('\\q2') || t.includes('\\N'), t).toBe(false)
  })
})
