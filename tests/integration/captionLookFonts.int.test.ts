import { beforeAll, describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fontFamilyFromFilename } from '@shared/assets/catalog'
import { LOOK_ASS_NAMES, LOOK_FAMILIES, lookStyles } from '@shared/captions/looks'
import { buildAss } from '@shared/captions/ass'
import { escapeFilterPath } from '@shared/captions/timeline'
import { CAPTION_STYLES, resolveStyle } from '@shared/captions/style'
import type { Word } from '@shared/transcript'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * THE FONT CHECK for caption looks in turn (the clip maker's lane 3): the
 * libass file must draw each look in the face the preview draws it in. A
 * track with looks is the canvas bake's since "looks that fit"
 * (graphics/fromTimeline.ts captionRoute), so the libass file is what a
 * failed or empty bake's fallback burns; this keeps that fallback's faces
 * true.
 *
 * The preview and the canvas bake load a face from its FILE (the catalog
 * names a family from the file's name, assets/catalog.ts
 * `fontFamilyFromFilename`). libass does not: it finds a face in the fonts
 * folder only by the family or full name the file's own name table holds,
 * and when it finds none it draws another face and says nothing. Measured
 * 2026-11-29 on the Mac with the bundled ffmpeg, at `-loglevel verbose`:
 *
 *   fontselect: (Anton, 400, 0) -> Anton-Regular, 0, Anton-Regular
 *   fontselect: (Montserrat, 400, 0) -> /System/Library/Fonts/Helvetica.ttc, -1, Helvetica
 *   fontselect: (Bebas Neue, 400, 0) -> BebasNeue-Regular, 0, BebasNeue-Regular
 *
 * The library's Montserrat-ExtraBold.ttf names itself "Montserrat Thin", so
 * look 2 — Montserrat, as first built — was Helvetica in every libass export
 * while the preview showed Montserrat. Look 2 is Paytone One since.
 *
 * So: for each family in `LOOK_FAMILIES` whose file is in assets/fonts, the
 * file the real route writes for Smart 3 (buildAss, a style in each of the
 * three families in turn) is burned by the bundled ffmpeg and libass's own
 * `fontselect` line is read: the face it chose must be that family's, not a
 * fallback. A family with no file here (the CI runners: git tracks only the
 * app's own faces, Anton among them) is recorded, not judged — there is nothing to find. So is
 * a libass that logs no `fontselect` line at all.
 */

const fontsDir = resolve(__dirname, '../../assets/fonts')
const letters = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The family's file in the fonts folder, as the catalog would name it, or null. */
function fileOf(family: string): string | null {
  if (!existsSync(fontsDir)) return null
  return readdirSync(fontsDir).find((f) => /\.(ttf|otf|ttc)$/i.test(f) && fontFamilyFromFilename(f) === family) ?? null
}

/** 33 made-up words, one segment: eleven lines of three, so Smart 3 reaches every look. */
const WORDS: Word[] = Array.from({ length: 33 }, (_, i) => ({
  index: i, text: ['go', 'up', 'on'][i % 3], startMs: 100 + i * 100, endMs: 200 + i * 100, confidence: 1
}))
const SEGMENTS = [{ id: 's0', text: WORDS.map((w) => w.text).join(' '), startMs: 100, endMs: 3400, wordStart: 0, wordEnd: 32 }]

/** libass's `fontselect: (Family, weight, italic) -> chosen` lines, by family. */
function chosen(log: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const m of log.replace(/\r/g, '\n').matchAll(/fontselect: \(([^,]+), \d+, \d+\) -> ([^\n]*)/g)) {
    if (!found.has(m[1])) found.set(m[1], m[2].trim())
  }
  return found
}

let dir = ''
let log = ''
const notes: string[] = []

beforeAll(async () => {
  dir = await outputDir('caption-look-fonts')
  // Pop is Anton: Smart 3's looks are then the three families, in LOOK_FAMILIES' order.
  const style = resolveStyle('pop', {})
  const looks = lookStyles(style, 'smart3')
  const ass = buildAss(SEGMENTS, WORDS, { width: 540, height: 960, style, looks })
  const assPath = join(dir, 'looks.ass')
  await writeFile(assPath, ass, 'utf8')
  const { stderr } = await run(
    FFMPEG,
    [
      '-hide_banner', '-loglevel', 'verbose', '-f', 'lavfi', '-i', 'color=c=0x303030:s=540x960:r=30:d=3.6',
      '-vf', `ass=filename=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)}`, '-f', 'null', '-'
    ],
    { maxBuffer: 32 * 1024 * 1024 }
  )
  log = stderr
  await writeFile(join(dir, 'ffmpeg.log'), log, 'utf8')
}, 120_000)

describe('caption looks: the libass export finds each look’s face', () => {
  it('Pop’s three looks are the three families, each with its own Style line', () => {
    const looks = lookStyles(resolveStyle('pop', {}), 'smart3')
    expect(looks.map((l) => l.fontFamily)).toEqual([...LOOK_FAMILIES])
    expect(LOOK_ASS_NAMES).toHaveLength(LOOK_FAMILIES.length)
  })

  it('every family a look can take is one libass finds by name in the fonts folder', async () => {
    const picks = chosen(log)
    const judged: string[] = []
    for (const family of LOOK_FAMILIES) {
      const file = fileOf(family)
      const pick = picks.get(family)
      if (!file) {
        notes.push(`${family}: no file in assets/fonts on this machine, not judged (libass chose: ${pick ?? 'nothing logged'})`)
        continue
      }
      if (picks.size === 0) {
        notes.push(`${family}: ${file} is here, but this libass logged no fontselect line, not judged`)
        continue
      }
      notes.push(`${family}: ${file} -> ${pick ?? 'no fontselect line for it'}`)
      judged.push(family)
      expect(pick, `${family} (${file}): libass drew no line in it`).toBeDefined()
      // The face libass chose is the family's own: its name, letters only, holds the family's.
      expect(letters(pick!), `${family} (${file}): libass chose ${pick}, another face`).toContain(letters(family))
    }
    await writeNote(dir, [
      'Caption looks in turn: which face the libass export chose for each look\'s family (libass\'s own fontselect log).',
      `${process.platform}; judged: ${judged.join(', ') || 'none'}.`,
      '',
      ...notes
    ])
    // On the development Mac the three files are in the library: there, all three are judged.
    if (process.platform === 'darwin' && LOOK_FAMILIES.every((f) => fileOf(f))) expect(judged).toEqual([...LOOK_FAMILIES])
  })

  /*
   * Recorded, not judged: the four presets' own families, the same way. The
   * Clean preset's Montserrat is the fault found on 2026-11-29 (above) and is
   * older than this lane: since beta piece 4 a one-look Clean track takes the
   * canvas route, so libass's Helvetica is only a failed bake's fallback
   * (captions/libassFaces.ts; tests/integration/libassFaces.int.test.ts reads
   * the same log for every family in the library).
   */
  it('records which face libass chooses for each preset’s own family', async () => {
    const families = [...new Set(CAPTION_STYLES.map((s) => s.fontFamily))]
    const lines: string[] = []
    for (const family of families) {
      const style = { ...resolveStyle('pop', {}), fontFamily: family }
      const assPath = join(dir, `preset-${letters(family)}.ass`)
      await writeFile(assPath, buildAss(SEGMENTS, WORDS.slice(0, 3), { width: 540, height: 960, style }), 'utf8')
      const { stderr } = await run(
        FFMPEG,
        [
          '-hide_banner', '-loglevel', 'verbose', '-f', 'lavfi', '-i', 'color=c=0x303030:s=540x960:r=30:d=0.5',
          '-vf', `ass=filename=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)}`, '-f', 'null', '-'
        ],
        { maxBuffer: 32 * 1024 * 1024 }
      )
      lines.push(`${family}: ${fileOf(family) ?? 'no file here'} -> ${chosen(stderr).get(family) ?? 'nothing logged'}`)
    }
    await writeFile(join(dir, 'presets.txt'), `${lines.join('\n')}\n`, 'utf8')
    expect(lines).toHaveLength(families.length)
  }, 120_000)
})
