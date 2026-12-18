import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { captionSpec } from '@shared/captions/line'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { layoutText, fontPxOf, wrapRows } from '@shared/render/textLayout'
import { advanceReader, libassSizeFactor } from '@shared/captions/fontMetrics'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { prepareCaptions } from '../../src/main/captions'
import { ciNotice } from './helperDiag'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * BURNED-IN CAPTIONS ARE AS TALL AS THE PREVIEW'S (fine-tuning Round 5,
 * item 3), on both ffmpegs, into tests/output/libass-size/.
 *
 * libass sizes a face so that its OS/2 win line height equals the Fontsize;
 * the canvas draws the Fontsize as the em. main's prepareCaptions now
 * multiplies each Style's Fontsize by the face's own (usWinAscent +
 * usWinDescent) / unitsPerEm (captions/fontMetrics.ts). Measured first with
 * the bundled ffmpeg on the Mac (2026-12-18, 800x800, Fontsize 200 and 200 x
 * the factor): Anton 'H' 99 rows, then 172 against the em's 171.9; Bebas Neue
 * 108, then 140 against 140.0; Paytone One 84, then 138 against 137.6; Noto
 * Sans Devanagari '1' 74, then 143 against 142.8.
 *
 * The face here is the committed Noto Sans Devanagari, which both CI runners
 * have, burning digits only (its cmap holds 0-9 and no Latin letters, and
 * digits are not a shaped script, so libass draws them on both builds). So
 * this measures the 2018 Windows libass too. The words are '1's: the ink
 * height of the line is the glyph '1''s box, read from the font's own glyf
 * table here, times the painter's px over unitsPerEm.
 *
 * The readings go out as ONE notice BEFORE the size is asserted, so a failure
 * on Windows still leaves its numbers in the run's annotations.
 *
 * The near-wrap Pop line (Round 5, the wrap): at the true size a three-word
 * line can reach the wrap width, and the lit word's \fscx/\fscy pop is part
 * of libass's layout, so libass wrapping by itself made the line jump between
 * one and two rows as its words lit (measured on the Mac before the fix:
 * digits '11 22 333333' at 540x960 in Noto, 1, 1, 2 rows; with the library,
 * 'WE ARE DANCING' in Anton at 1080x1920, 1, 2, 2). buildAss now decides the
 * line's rows once from the face's advance widths, as the canvas does, and
 * writes \q2 and the same \N places on every event: each event must burn the
 * same number of rows, and that number is the canvas rule's (`wrapRows` on the
 * unpopped words, which the Noto digits keep on one row). A second Noto line,
 * '1111 2222 333333', the canvas rule wraps into two rows, so a \N inside \q2
 * reaches both libass builds too: every event must burn two rows, and the
 * first row's ink, with the last word lit, must be the decided row's advance
 * plus the outline (a break at another word is ~200 px off). Its readings go out
 * in their own notice before that is asserted. Anton needs the library and is
 * skipped without it, with a note.
 *
 * One reading is a notice only, never asserted:
 *   - Clean with no library: Montserrat is a family libass does not find
 *     (LIBASS_UNFOUND), so its factor stays 1 and libass draws its fallback
 *     face (Helvetica on the Mac, ArialMT on Windows) at the Fontsize; the
 *     rows are reported against a sans face's cap height at the painter's px.
 */

const FPS = 10
const SECONDS = 2
const APP_FONTS = resolve(__dirname, '../../assets/fonts')
const NOTO = 'NotoSansDevanagari-Regular.ttf'
const NOTO_FAMILY = 'Noto Sans Devanagari'
const saved = { fonts: process.env.FORGE_FONTS_DIR, assets: process.env.FORGE_ASSETS_DIR, userData: process.env.FORGE_TEST_USERDATA }

let dir = ''
const notes: string[] = []

/** The glyph box (yMin, yMax) of one character, from cmap format 4, loca and glyf. */
function glyphBox(bytes: Buffer, char: string): { yMin: number; yMax: number; upm: number } {
  const tables: Record<string, number> = {}
  for (let i = 0; i < bytes.readUInt16BE(4); i++) tables[bytes.toString('latin1', 12 + i * 16, 16 + i * 16)] = bytes.readUInt32BE(12 + i * 16 + 8)
  const upm = bytes.readUInt16BE(tables.head + 18)
  const longLoca = bytes.readInt16BE(tables.head + 50) === 1
  const cmap = tables.cmap
  let sub = -1
  for (let i = 0; i < bytes.readUInt16BE(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8
    if (bytes.readUInt16BE(rec) === 3 && bytes.readUInt16BE(rec + 2) === 1) sub = cmap + bytes.readUInt32BE(rec + 4)
  }
  if (sub < 0 || bytes.readUInt16BE(sub) !== 4) throw new Error('no format 4 cmap')
  const segX2 = bytes.readUInt16BE(sub + 6)
  const ends = sub + 14
  const starts = ends + segX2 + 2
  const deltas = starts + segX2
  const ranges = deltas + segX2
  const code = char.codePointAt(0)!
  let glyph = 0
  for (let s = 0; s < segX2 / 2; s++) {
    if (code > bytes.readUInt16BE(ends + 2 * s)) continue
    const start = bytes.readUInt16BE(starts + 2 * s)
    if (code < start) break
    const delta = bytes.readInt16BE(deltas + 2 * s)
    const range = bytes.readUInt16BE(ranges + 2 * s)
    if (range === 0) glyph = (code + delta) & 0xffff
    else {
      const g = bytes.readUInt16BE(ranges + 2 * s + range + 2 * (code - start))
      glyph = g === 0 ? 0 : (g + delta) & 0xffff
    }
    break
  }
  if (glyph === 0) throw new Error(`no glyph for ${char}`)
  const offset = longLoca ? bytes.readUInt32BE(tables.loca + 4 * glyph) : bytes.readUInt16BE(tables.loca + 2 * glyph) * 2
  const at = tables.glyf + offset
  return { yMin: bytes.readInt16BE(at + 4), yMax: bytes.readInt16BE(at + 8), upm }
}

function words(texts: string[]): Word[] {
  return texts.map((text, i) => ({ index: i, text, startMs: 100 + i * 500, endMs: 550 + i * 500, confidence: 1 }))
}

function project(size: { width: number; height: number }, styleId: string, overrides: StyleOverrides, list: Word[]): Project {
  const asset: MediaAsset = {
    id: 'v', path: join(dir, 'media', `grey-${size.width}x${size.height}.mp4`), name: 'grey.mp4', kind: 'video', durationFrames: SECONDS * FPS,
    width: size.width, height: size.height, fps: FPS, hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: SECONDS * FPS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return {
    ...emptyProject(),
    settings: { width: size.width, height: size.height, fps: FPS, sampleRate: 48000 },
    tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
    assets: [asset],
    clips: [clip],
    transcripts: {
      v: {
        assetId: 'v', language: 'en', model: 'made-up', durationMs: SECONDS * 1000, words: list,
        segments: [{ id: 's0', text: list.map((w) => w.text).join(' '), startMs: list[0].startMs, endMs: list[list.length - 1].endMs, wordStart: 0, wordEnd: list.length - 1 }]
      }
    },
    captions: { enabled: true, styleId, overrides }
  }
}

async function grey(size: { width: number; height: number }): Promise<void> {
  const file = join(dir, 'media', `grey-${size.width}x${size.height}.mp4`)
  if (existsSync(file)) return
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=0x303030:s=${size.width}x${size.height}:r=${FPS}:d=${SECONDS}`,
    '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', file
  ])
}

/** Burn a captions file through the app's render plan; the lit row bands of each asked frame. */
async function burn(
  name: string,
  p: Project,
  subtitlesPath: string,
  fontsDir: string,
  frames: number[]
): Promise<{ bands: [number, number][][]; across: [number, number][][]; log: string }> {
  const size = { width: p.settings.width, height: p.settings.height }
  const out = join(dir, `${name}.mp4`)
  const plan = buildRenderPlan({ project: p, outputPath: out, canvas: size, subtitlesPath, fontsDir })
  const args = [...plan.args]
  const level = args.indexOf('-loglevel')
  if (level >= 0) args[level + 1] = 'verbose'
  const { stderr } = await run(FFMPEG, args, { maxBuffer: 64 * 1024 * 1024 })
  await writeFile(join(dir, `${name}.log`), stderr, 'utf8')
  const bands: [number, number][][] = []
  // Each band's leftmost and rightmost lit column, band for band.
  const across: [number, number][][] = []
  for (const frame of frames) {
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `select=eq(n\\,${frame})`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    )
    // Luma only: yuv420p's half-height chroma spreads a coloured word's edge into the row beyond it.
    const px = stdout as unknown as Buffer
    const bg = px[0]
    const lit: number[] = []
    const xs = new Map<number, [number, number]>()
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        if (Math.abs(px[y * size.width + x] - bg) > 40) {
          const row = xs.get(y)
          if (row) row[1] = x
          else {
            lit.push(y)
            xs.set(y, [x, x])
          }
        }
      }
    }
    const found: [number, number][] = []
    const wide: [number, number][] = []
    for (const y of lit) {
      const last = found[found.length - 1]
      const [x0, x1] = xs.get(y)!
      if (last && y - last[1] <= 3) {
        last[1] = y
        const w = wide[wide.length - 1]
        w[0] = Math.min(w[0], x0)
        w[1] = Math.max(w[1], x1)
      } else {
        found.push([y, y])
        wide.push([x0, x1])
      }
    }
    bands.push(found)
    across.push(wide)
  }
  return { bands, across, log: stderr }
}

const chose = (log: string, family: string): string =>
  new RegExp(`fontselect: \\(${family}[^)]*\\) -> ([^\\n]*)`).exec(log.replace(/\r/g, '\n'))?.[1]?.trim() ?? 'no fontselect line'

/** The frame inside word i of `words` (500 ms a word from 100 ms). */
const frameOf = (i: number): number => Math.round(((100 + i * 500 + 300) / 1000) * FPS)

beforeAll(async () => {
  dir = await outputDir('libass-size')
  await mkdir(join(dir, 'media'), { recursive: true })
  await mkdir(join(dir, 'noto-only'), { recursive: true })
  await copyFile(join(APP_FONTS, NOTO), join(dir, 'noto-only', NOTO))
  await copyFile(join(APP_FONTS, 'NotoSansTelugu-Regular.ttf'), join(dir, 'noto-only', 'NotoSansTelugu-Regular.ttf'))
  process.env.FORGE_TEST_USERDATA = join(dir, 'user')
  delete process.env.FORGE_ASSETS_DIR
}, 120_000)

afterAll(async () => {
  for (const [key, value] of [['FORGE_FONTS_DIR', saved.fonts], ['FORGE_ASSETS_DIR', saved.assets], ['FORGE_TEST_USERDATA', saved.userData]] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (dir) await writeNote(dir, ['Burned-in captions as tall as the preview (fine-tuning Round 5, item 3).', `${process.platform}.`, '', ...notes])
})

describe('libass draws a caption face at the size the canvas does', () => {
  it('near the wrap width, Pop: every event of one line burns the same rows, the canvas rule’s', async () => {
    const size = { width: 540, height: 960 }
    await grey(size)
    process.env.FORGE_FONTS_DIR = join(dir, 'noto-only')
    const list = words(['11', '22', '333333'])
    const p = project(size, 'pop', { fontFamily: NOTO_FAMILY }, list)
    const prepared = await prepareCaptions(p, size)
    if (!prepared) throw new Error('prepareCaptions burned nothing')
    const { bands } = await burn('wrap-digits', p, prepared.subtitlesPath, prepared.fontsDir!, list.map((_, i) => frameOf(i)))
    await prepared.cleanup()
    const style = resolveStyle('pop', { fontFamily: NOTO_FAMILY })
    const canvasRows = (file: string, shown: string[], s: typeof style, at: { width: number; height: number }): string[][] => {
      const measure = advanceReader(readFileSync(file))
      const px = fontPxOf({ size: s.fontSize / 1080 }, at.height)
      return wrapRows(shown, (t) => (measure(t) ?? NaN) * px, at.width - 2 * Math.round(at.width * 0.06))
    }
    const expected = canvasRows(join(APP_FONTS, NOTO), list.map((w) => w.text), style, size).length
    const rows = bands.map((b) => b.length)
    notes.push(`near-wrap Pop, Noto digits '11 22 333333' at 540x960: rows per event ${rows.join(', ')}, the canvas rule's ${expected} (bands ${bands.map((b) => b.map(([a, z]) => `${a}-${z}`).join('+')).join(' / ')})`)

    // A line the canvas wraps into two rows: the \N inside \q2 in front of each libass, and the break at the canvas's word.
    const two = words(['1111', '2222', '333333'])
    const p2 = project(size, 'pop', { fontFamily: NOTO_FAMILY }, two)
    const prepared2 = await prepareCaptions(p2, size)
    if (!prepared2) throw new Error('prepareCaptions burned nothing')
    const twoBurn = await burn('wrap-digits-two', p2, prepared2.subtitlesPath, prepared2.fontsDir!, two.map((_, i) => frameOf(i)))
    await prepared2.cleanup()
    const twoDecided = canvasRows(join(APP_FONTS, NOTO), two.map((w) => w.text), style, size)
    const twoRows = twoBurn.bands.map((b) => b.length)
    // The first row's ink while the LAST word (on the second row) is lit: unpopped, so its width is the decided row's plus the outline each side.
    const firstRowInk = twoBurn.across[two.length - 1][0]
    const firstRowInkWidth = firstRowInk ? firstRowInk[1] - firstRowInk[0] + 1 : 0
    const notoMeasure = advanceReader(readFileSync(join(APP_FONTS, NOTO)))
    const notoPx = fontPxOf({ size: style.fontSize / 1080 }, size.height)
    const firstRowWidth = (notoMeasure(twoDecided[0].join(' ')) ?? NaN) * notoPx
    const outlinePx = Math.round(style.outlineWidth * (size.height / 1080))
    notes.push(
      `two-row Pop, Noto digits '1111 2222 333333' at 540x960: rows per event ${twoRows.join(', ')}, the canvas rule's ${twoDecided.length} ` +
        `(${twoDecided.map((r) => r.join(' ')).join(' / ')}); the first row's ink ${firstRowInkWidth} px wide with the last word lit, ` +
        `its advance ${firstRowWidth.toFixed(1)} px + outline ${outlinePx} each side (bands ${twoBurn.bands.map((b) => b.map(([a, z]) => `${a}-${z}`).join('+')).join(' / ')})`
    )
    const assertTwo = (): void => {
      expect(twoDecided.length, 'the canvas rule wraps the line into two rows').toBe(2)
      expect(twoRows, 'every event of the two-row line burns the canvas rule\'s rows').toEqual(two.map(() => 2))
      expect(
        Math.abs(firstRowInkWidth - (firstRowWidth + 2 * outlinePx)),
        `the first row's ink ${firstRowInkWidth} px against the decided row's ${firstRowWidth.toFixed(1)} + outline`
      ).toBeLessThanOrEqual(30)
    }

    const anton = join(APP_FONTS, 'Anton-Regular.ttf')
    if (!existsSync(anton)) {
      notes.push('near-wrap Pop in Anton: skipped, no asset library here')
      // Published before anything is asserted, so a failing runner still leaves its readings.
      ciNotice('libass size: the wrap', notes.join(' | '))
      expect(rows, 'every event of the line burns the canvas rule\'s rows').toEqual(list.map(() => expected))
      assertTwo()
      return
    }
    const tall = { width: 1080, height: 1920 }
    await grey(tall)
    process.env.FORGE_FONTS_DIR = APP_FONTS
    const latin = words(['we', 'are', 'dancing'])
    const q = project(tall, 'pop', {}, latin)
    const preparedQ = await prepareCaptions(q, tall)
    if (!preparedQ) throw new Error('prepareCaptions burned nothing')
    const anto = await burn('wrap-anton', q, preparedQ.subtitlesPath, preparedQ.fontsDir!, latin.map((_, i) => frameOf(i)))
    await preparedQ.cleanup()
    const antonRows = anto.bands.map((b) => b.length)
    const antonExpected = canvasRows(anton, latin.map((w) => w.text.toUpperCase()), resolveStyle('pop', {}), tall).length
    notes.push(`near-wrap Pop, Anton 'WE ARE DANCING' at 1080x1920: rows per event ${antonRows.join(', ')}, the canvas rule's ${antonExpected}`)
    ciNotice('libass size: the wrap', notes.join(' | '))
    expect(rows, 'every event of the Noto line burns the canvas rule\'s rows').toEqual(list.map(() => expected))
    assertTwo()
    expect(antonRows, 'every event of the Anton line burns the canvas rule\'s rows').toEqual(latin.map(() => antonExpected))
  }, 240_000)

  it('Clean with no library: libass’s fallback face at factor 1 (a notice, not asserted)', async () => {
    const size = { width: 540, height: 960 }
    await grey(size)
    process.env.FORGE_FONTS_DIR = join(dir, 'noto-only')
    const list = words(['HHH', 'HH'])
    const p = project(size, 'clean', { outlineWidth: 0, shadowDepth: 0 }, list)
    const prepared = await prepareCaptions(p, size)
    if (!prepared) throw new Error('prepareCaptions burned nothing')
    const fontsize = (await readFile(prepared.subtitlesPath, 'utf8')).split('\n').find((l) => l.startsWith('Style: Default'))!.split(',')[2]
    const { bands, log } = await burn('clean-fallback', p, prepared.subtitlesPath, prepared.fontsDir!, [frameOf(0)])
    await prepared.cleanup()
    const style = resolveStyle('clean', { outlineWidth: 0, shadowDepth: 0 })
    const px = fontPxOf({ size: style.fontSize / 1080 }, size.height)
    const rows = bands[0].length ? bands[0][bands[0].length - 1][1] - bands[0][0][0] + 1 : 0
    notes.push(
      `Clean, no library (fonts folder: the two Noto faces): libass chose ${chose(log, 'Montserrat')}, Fontsize ${fontsize} (factor 1), 'H' ${rows} rows; ` +
        `the painter's px ${px}, a sans cap height (0.716 em, Helvetica and Arial) ${(0.716 * px).toFixed(1)} rows: ${(rows / (0.716 * px)).toFixed(3)} of it`
    )
  }, 240_000)

  it('Noto Sans Devanagari digits: the burned ink is the em-sized height the canvas draws', async () => {
    const size = { width: 540, height: 960 }
    await grey(size)
    process.env.FORGE_FONTS_DIR = APP_FONTS
    const list = words(['11', '111'])
    const overrides: StyleOverrides = { fontFamily: NOTO_FAMILY, outlineWidth: 0, shadowDepth: 0, highlightScale: 1 }
    const p = project(size, 'pop', overrides, list)
    const style = resolveStyle('pop', overrides)
    const bytes = readFileSync(join(APP_FONTS, NOTO))
    const box = glyphBox(bytes, '1')
    const px = fontPxOf({ size: style.fontSize / 1080 }, size.height)
    const em = ((box.yMax - box.yMin) * px) / box.upm

    const prepared = await prepareCaptions(p, size)
    if (!prepared) throw new Error('prepareCaptions burned nothing')
    const ass = await readFile(prepared.subtitlesPath, 'utf8')
    const fontsize = Number(ass.split('\n').find((l) => l.startsWith('Style: Default'))!.split(',')[2])
    const scaled = await burn('noto-scaled', p, prepared.subtitlesPath, prepared.fontsDir!, [frameOf(1)])
    await prepared.cleanup()
    // Today's file, no factor: the control the test must tell apart.
    const plainPath = join(dir, 'noto-plain.ass')
    await writeFile(plainPath, buildTimelineCaptions(p, style, size)!, 'utf8')
    const plain = await burn('noto-plain', p, plainPath, APP_FONTS, [frameOf(1)])

    const span = (b: [number, number][]): [number, number] | null => (b.length ? [b[0][0], b[b.length - 1][1]] : null)
    const s = span(scaled.bands[0])
    const c = span(plain.bands[0])
    const height = (r: [number, number] | null): number => (r ? r[1] - r[0] + 1 : 0)
    const baseline = layoutText(captionSpec(style, list, 1), size.width, size.height).firstBaseline
    notes.push(
      `Noto Sans Devanagari '1' at 540x960, Pop at the painter's ${px} px: em-sized ${em.toFixed(1)} rows; ` +
        `factor ${libassSizeFactor(bytes).toFixed(4)}, Fontsize ${fontsize}: rows ${s?.join('-')} (${height(s)}), libass chose ${chose(scaled.log, NOTO_FAMILY)}; ` +
        `without it, Fontsize ${Math.round(style.fontSize * (size.height / 1080))}: rows ${c?.join('-')} (${height(c)}); ` +
        `the canvas's baseline row ${baseline}; the bottom row moved ${s && c ? s[1] - c[1] : 'n/a'} against today's burn`
    )
    // Published before anything is asserted, so a failing runner still leaves its readings.
    ciNotice('libass size: the readings', notes.join(' | '))

    expect(chose(scaled.log, NOTO_FAMILY), 'libass drew the Noto file, not a fallback').not.toMatch(/Helvetica|Arial/i)
    expect(fontsize).toBeGreaterThan(Math.round(style.fontSize * (size.height / 1080)))
    expect(Math.abs(height(s) - em), `burned ${height(s)} rows against the em-sized ${em.toFixed(1)}`).toBeLessThanOrEqual(2)
    // The control: today's file is far off, so the measurement can tell the two apart.
    expect(Math.abs(height(c) - em)).toBeGreaterThan(10)
  }, 240_000)
})
