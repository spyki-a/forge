import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { captionRoute } from '@shared/graphics/fromTimeline'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Word } from '@shared/transcript'
import { prepareCaptions } from '../../src/main/captions'
import { ciNotice } from './helperDiag'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * AN INSTALLED LIBRARY PACK'S FACES REACH LIBASS (docs/BETA.md R6), on both
 * ffmpegs, into tests/output/libass-pack-fonts/.
 *
 * A stand-in userData holds what `installPack` leaves for the library pack:
 * its receipt (`assets/.packs/library.json`) and its fonts at the top of
 * `assets/library/fonts`. The one face put there is the tracked
 * NotoSansDevanagari-Regular.ttf, so this runs on a CI runner, which has no
 * library. FORGE_FONTS_DIR and FORGE_ASSETS_DIR are unset, so main's
 * `prepareCaptions` answers the folder the way an installed build does
 * (`libassFontsDir`), and the caption track's face is 'Noto Sans Devanagari'
 * with digit-only words: its cmap holds the digits and no Latin letters, and
 * digits are not a shaped script, so the route stays libass.
 *
 * Three burns of the same .ass file through the app's render plan, one frame
 * read from each:
 *   - fontsdir = what prepareCaptions answered (the pack's folder);
 *   - fontsdir = the app's own assets/fonts, which holds the same Noto file:
 *     the same face, so the same picture;
 *   - fontsdir = an empty folder: libass falls back (Helvetica on the Mac,
 *     measured 2026-12-08: 17,258 of 172,800 pixels differ;
 *     the test's own note, tests/output/libass-pack-fonts/README.txt, has the
 *     reading of each run), another picture.
 * So the pack folder's face is FOUND, not a fallback that happens to differ.
 *
 * On the Windows runner the pack folder is under D:\a\forge\forge\tests\output,
 * a path with a drive-letter colon, through `escapeFilterPath`: a pass there
 * says the 2018 Windows libass read a face from such a folder by its family
 * name.
 */

const FPS = 10
const SIZE = { width: 540, height: 960 }
const SECONDS = 2
const APP_FONTS = resolve(__dirname, '../../assets/fonts')
const FACE = 'NotoSansDevanagari-Regular.ttf'
const saved = {
  userData: process.env.FORGE_TEST_USERDATA,
  fonts: process.env.FORGE_FONTS_DIR,
  assets: process.env.FORGE_ASSETS_DIR
}

const WORDS: Word[] = ['2026', '1999', '42'].map((text, i) => ({
  index: i, text, startMs: 100 + i * 200, endMs: 300 + i * 200, confidence: 1
}))
/** 0.6 s at 10 fps: inside the last word (500-700 ms), a caption on screen. */
const FRAME = 6

let dir = ''
let source = ''
let userData = ''
const notes: string[] = []

function project(): Project {
  const asset: MediaAsset = {
    id: 'v', path: source, name: 'grey.mp4', kind: 'video', durationFrames: SECONDS * FPS,
    width: SIZE.width, height: SIZE.height, fps: FPS, hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: SECONDS * FPS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return {
    ...emptyProject(),
    settings: { width: SIZE.width, height: SIZE.height, fps: FPS, sampleRate: 48000 },
    tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }],
    assets: [asset],
    clips: [clip],
    transcripts: {
      v: {
        assetId: 'v', language: 'en', model: 'made-up', durationMs: SECONDS * 1000, words: WORDS,
        segments: [{ id: 's0', text: WORDS.map((w) => w.text).join(' '), startMs: WORDS[0].startMs, endMs: WORDS[WORDS.length - 1].endMs, wordStart: 0, wordEnd: WORDS.length - 1 }]
      }
    },
    captions: { enabled: true, styleId: 'pop', overrides: { fontFamily: 'Noto Sans Devanagari' } }
  }
}

/** Burn the captions file with this fonts folder through the app's plan; one frame as rgb24. */
async function burn(name: string, subtitlesPath: string, fontsDir: string): Promise<{ frame: Buffer; log: string }> {
  const out = join(dir, `${name}.mp4`)
  const plan = buildRenderPlan({ project: project(), outputPath: out, canvas: SIZE, subtitlesPath, fontsDir })
  expect(plan.args.join(' '), `${name}: the plan hands libass a fonts folder`).toContain(':fontsdir=')
  // The plan's own arguments, at -loglevel verbose so libass's fontselect line is kept.
  const args = [...plan.args]
  const level = args.indexOf('-loglevel')
  if (level >= 0) args[level + 1] = 'verbose'
  const { stderr } = await run(FFMPEG, args, { maxBuffer: 64 * 1024 * 1024 })
  await writeFile(join(dir, `${name}.log`), stderr, 'utf8')
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `select=eq(n\\,${FRAME})`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
  )
  return { frame: stdout as unknown as Buffer, log: stderr }
}

/** How many pixels differ by more than a little in any channel (an encode's noise is not a face). */
function differing(a: Buffer, b: Buffer): number {
  expect(a.length, 'frames of the same size').toBe(b.length)
  let n = 0
  for (let i = 0; i < a.length; i += 3) {
    if (Math.abs(a[i] - b[i]) > 24 || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24) n++
  }
  return n
}

/** libass's own word on the face it chose, when this build logs one. */
const chose = (log: string): string => /fontselect: \(Noto Sans Devanagari[^)]*\) -> ([^\n]*)/.exec(log.replace(/\r/g, '\n'))?.[1]?.trim() ?? 'no fontselect line'

beforeAll(async () => {
  dir = await outputDir('libass-pack-fonts')
  await mkdir(join(dir, 'media'), { recursive: true })
  await mkdir(join(dir, 'empty-fonts'), { recursive: true })
  source = join(dir, 'media', 'grey.mp4')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
    '-i', `color=c=0x303030:s=${SIZE.width}x${SIZE.height}:r=${FPS}:d=${SECONDS}`,
    '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', source
  ])
  // What installPack leaves: the receipt, and the fonts at the top of library/fonts.
  // The stand-in answers getPath('userData') as <FORGE_TEST_USERDATA>/userData.
  // "O'Brien user data": a space and an apostrophe, as a Windows account's
  // folder can have, so the runner reads escapeFilterPath's three-backslash
  // case for the subtitles filter's fontsdir too (it was measured only for
  // lut3d's file before, tests/integration/filterPath.int.test.ts).
  userData = join(dir, "O'Brien user data", 'userData')
  await mkdir(join(userData, 'assets', '.packs'), { recursive: true })
  await mkdir(join(userData, 'assets', 'library', 'fonts'), { recursive: true })
  await copyFile(join(APP_FONTS, FACE), join(userData, 'assets', 'library', 'fonts', FACE))
  await writeFile(
    join(userData, 'assets', '.packs', 'library.json'),
    JSON.stringify({ id: 'library', version: 2, installedAt: '2026-12-08T00:00:00.000Z', files: 1 })
  )
  process.env.FORGE_TEST_USERDATA = join(dir, "O'Brien user data")
  delete process.env.FORGE_FONTS_DIR
  delete process.env.FORGE_ASSETS_DIR
}, 120_000)

afterAll(async () => {
  for (const [key, value] of [
    ['FORGE_TEST_USERDATA', saved.userData],
    ['FORGE_FONTS_DIR', saved.fonts],
    ['FORGE_ASSETS_DIR', saved.assets]
  ] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (!dir) return
  await writeNote(dir, ['An installed library pack’s faces reach libass (docs/BETA.md R6).', `${process.platform}.`, '', ...notes])
  ciNotice('libass pack fonts: the readings', notes.join(' | '))
})

describe('an installed library pack’s fonts folder is the one libass is handed', () => {
  it('prepareCaptions answers the pack’s folder, and libass draws the face from it, not a fallback', async () => {
    const p = project()
    expect(captionRoute(p), 'digits in a Noto face: the libass route').toMatchObject({ route: 'libass', face: false, shaped: false })
    const prepared = await prepareCaptions(p, SIZE)
    if (!prepared) throw new Error('prepareCaptions burned nothing')
    const packFonts = join(userData, 'assets', 'library', 'fonts')
    expect(prepared.fontsDir, 'the pack’s fonts folder, not the app’s').toBe(packFonts)
    expect((await readFile(prepared.subtitlesPath, 'utf8')).includes('Noto Sans Devanagari'), 'the style names the face').toBe(true)

    const pack = await burn('pack-folder', prepared.subtitlesPath, prepared.fontsDir!)
    const app = await burn('app-folder', prepared.subtitlesPath, APP_FONTS)
    const none = await burn('empty-folder', prepared.subtitlesPath, join(dir, 'empty-fonts'))
    await prepared.cleanup()

    const sameFace = differing(pack.frame, app.frame)
    const fallback = differing(pack.frame, none.frame)
    notes.push(
      `pack folder chose ${chose(pack.log)}; app folder chose ${chose(app.log)}; empty folder chose ${chose(none.log)}`,
      `pixels differing: pack vs app folder ${sameFace}, pack vs empty folder ${fallback}`
    )
    expect(differing(none.frame, Buffer.alloc(none.frame.length, 0x30)), 'the captions are drawn at all').toBeGreaterThan(500)
    expect(sameFace, 'the same face from either folder').toBeLessThan(50)
    expect(fallback, 'the pack folder’s face is not the fallback').toBeGreaterThan(1000)
  }, 180_000)
})
