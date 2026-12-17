import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { access, copyFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { concatPath } from '@shared/captions/bake'
import { escapeFilterPath } from '@shared/captions/timeline'
import { startRender, type RenderOptions } from '../../src/main/render/renderJob'
import { LOOK_COPY } from '../../src/main/render/filterNames'
import { probeVidstab } from '../../src/main/render/steady'
import { FFMPEG, outputDir, run, writeNote } from './output'
import { ciWarning } from './helperDiag'

/*
 * Whole exports with EVERY file under a folder whose name has letters outside
 * Windows-1252 (Round 2 item 4, the follow-up): the media, the output, and
 * the app's data folder with its graph script, caption file, fonts, looks,
 * caption pictures and Steady cache. That is where they all are for a Windows
 * user whose account name is written in such letters.
 *
 * Measured first (CI run 50044481872, docs/EFFECTS.md, Steady): on the 2018
 * Windows build a look (`lut3d=file=`) and captions by libass
 * (`ass=filename=`) failed the export by their full paths, and opened by a
 * name relative to a working folder in the same tree. The export names them
 * that way now (main/render/filterNames.ts), so every export here must end
 * well on BOTH runners, and is asserted, with render checks: a look that
 * zeroes red is seen in a frame's pixel, and a libass caption is seen burned
 * in while it shows and gone after it ends.
 *
 * The fonts folder: a full path or a relative fontsdir did not help libass
 * find its face there (CI run 50069442597); its Windows short (8.3) path
 * did, so on Windows the export job hands libass that short path when the
 * folder's own path has such letters (main/render/shortPath.ts). Three
 * exports that differ only in their fonts folder check it: a plain folder,
 * one under such letters in the system's temp folder (on C:, where short
 * names are kept), and an empty one; the second must draw what the first
 * draws, whenever this test's own probe finds a short path for it. The
 * by-hand section stays as its measurement, with a probe of the Windows
 * short path for it. On Windows those
 * readings go out in ONE annotation, a warning (`ciWarning`: a step keeps ten
 * notices and the suite's own readings already use them); on the Mac the
 * by-hand cases are asserted, as before.
 */

/** Cyrillic and Greek: outside Windows-1252, and not the scripts the app's own users write. */
const FOLDER = 'Женя Ωμέγα'
/** Another such folder, outside the app's tree: a look the person keeps there has no relative name with none of the letters. */
const AWAY = 'Δίσκος Ψ'
const onWindows = process.platform === 'win32'
const W = 320
const H = 200
const FPS = 30
const ID = '0123456789ab'
const FONT = 'NotoSansDevanagari-Regular.ttf'
/** The same style as the caption file below, with the face's own digits, shown for the first half second. */
const DIGITS_ASS = [
  '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Noto Sans Devanagari,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1', '',
  '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:00.00,0:00:00.50,Default,,0,0,0,,2026 1999 42', ''
].join('\n')
/** The photo's colour, 0x336699. */
const PHOTO = [0x33, 0x66, 0x99] as const

let dir = ''
let root = ''
let userData = ''
let clip = ''
let photo = ''
let cube = ''
let awayCube = ''
let ass = ''
let fonts = ''
let list = ''
let hasFont = false
const readings: string[] = []

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

/** A cube that keeps green and blue and zeroes red: a look anyone can see in one pixel. */
const NO_RED = ['LUT_3D_SIZE 2', '0 0 0', '0 0 0', '0 1 0', '0 1 0', '0 0 1', '0 0 1', '0 1 1', '0 1 1', ''].join('\n')

beforeAll(async () => {
  dir = await outputDir('nonLatinExport')
  root = join(dir, FOLDER)
  userData = join(root, 'userData')
  for (const sub of ['media', 'out', 'userData/tmp', 'userData/steady', 'userData/looks/v1', 'userData/fonts', `userData/caption-bake/${ID}`]) {
    await mkdir(join(root, sub), { recursive: true })
  }
  await mkdir(join(dir, AWAY), { recursive: true })
  clip = join(root, 'media', 'shaky.mp4')
  photo = join(root, 'media', 'photo.png')
  cube = join(userData, 'looks', 'v1', 'look.cube')
  awayCube = join(dir, AWAY, 'look.cube')
  ass = join(userData, 'tmp', 'captions.ass')
  fonts = join(userData, 'fonts')
  list = join(userData, 'caption-bake', ID, 'captions.txt')

  // Made in the plain folder and copied in: whether ffmpeg can WRITE there is one of the readings, not a setup step.
  const made = join(dir, 'shaky.mp4')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=s=360x240:r=30:d=1.5',
    '-f', 'lavfi', '-i', 'sine=f=440:d=1.5',
    '-vf', "crop=320:200:'20+8*sin(n*0.9)':'20+6*cos(n*0.7)'",
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', made
  ], { windowsHide: true })
  await copyFile(made, clip)
  const madePhoto = join(dir, 'photo.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x336699:size=${W}x${H}:rate=1:duration=1`, '-frames:v', '1', madePhoto], { windowsHide: true })
  await copyFile(madePhoto, photo)
  const madeBand = join(dir, 'band.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=white@0.8:size=${W}x40,format=rgba`, '-frames:v', '1', madeBand], { windowsHide: true })
  const band = join(userData, 'caption-bake', ID, '00000.png')
  await copyFile(madeBand, band)
  await writeFile(list, [`file ${concatPath(band)}`, 'duration 1.000000', `file ${concatPath(band)}`, ''].join('\n'), 'utf8')

  // One line, shown for the first half second only: seen at 0.2 s, gone at 1.2 s.
  await writeFile(
    ass,
    [
      '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Default,Noto Sans Devanagari,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1', '',
      '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:00.00,0:00:00.50,Default,,0,0,0,,HELLO HELLO', ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(cube, NO_RED, 'utf8')
  await writeFile(awayCube, NO_RED, 'utf8')
  // One of the app's own committed faces, so libass has something to find in the folder.
  const face = resolve(__dirname, '..', '..', 'assets', 'fonts', FONT)
  hasFont = await exists(face)
  if (hasFont) await copyFile(face, join(fonts, FONT))
}, 180_000)

const NO_COLOR = { brightness: 0, contrast: 1, saturation: 1 }
const lookOf = (file: string): Partial<Clip> => ({ color: { ...NO_COLOR, lut: { file, intensity: 1 } } })

function project(over: Partial<Clip> = {}, image = false): Project {
  const asset: MediaAsset = image
    ? { id: 'a', path: photo, name: 'photo', kind: 'image', durationFrames: 45, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: false, size: 0 }
    : { id: 'a', path: clip, name: 'shaky', kind: 'video', durationFrames: 45, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: true, size: 0 }
  const c: Clip = {
    id: 'c', assetId: 'a', trackId: 'v1', start: 0, duration: 45, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: NO_COLOR,
    ...over
  }
  return { ...emptyProject(), settings: { width: W, height: H, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [c] }
}

/** The failure's last line, without the long folder in front of every name. */
const said = (err: unknown): string => {
  const text = String((err as { stderr?: unknown }).stderr ?? (err as Error)?.message ?? err).trim().split(/\r?\n/)
  return (text[text.length - 1] || 'failed').split(root).join('<root>').split(root.replace(/\\/g, '/')).join('<root>').slice(0, 150)
}

const outOf = (name: string): string => join(root, 'out', `${name}.mp4`)

/** One export through the export job, everything it touches under the folder. 'ok' or what it said, kept as a reading. */
async function exported(what: string, name: string, p: Project, extra: Partial<RenderOptions> = {}): Promise<string> {
  const out = outOf(name)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  let result: string
  try {
    await startRender({ project: p, outputPath: out, crf: 18, preset: 'ultrafast', tempDir: join(userData, 'tmp'), ...extra }, () => undefined).promise
    result = (await exists(out)) ? 'ok' : 'ended well but wrote no file'
  } catch (err) {
    result = said(err)
  } finally {
    quiet.mockRestore()
  }
  readings.push(`${what}: ${result}`)
  return result
}

/** One frame as RGB, read by ffmpeg's own input (which takes the folder's letters). */
async function frameAt(file: string, seconds: number): Promise<Buffer> {
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  )
  const frame = stdout as unknown as Buffer
  expect(frame.length, 'one whole frame').toBe(W * H * 3)
  return frame
}

const pixel = (frame: Buffer, x: number, y: number): [number, number, number] => {
  const i = (y * W + x) * 3
  return [frame[i], frame[i + 1], frame[i + 2]]
}

/** Light pixels (all three channels over 180) in the caption's band, the bottom 50 rows. */
function lightInBand(frame: Buffer): number {
  let n = 0
  for (let y = H - 50; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = pixel(frame, x, y)
      if (r > 180 && g > 180 && b > 180) n++
    }
  }
  return n
}

/** Mean red over the frame above the caption's band. */
function meanRedAbove(frame: Buffer): number {
  let sum = 0
  for (let y = 0; y < H - 50; y++) for (let x = 0; x < W; x++) sum += frame[(y * W + x) * 3]
  return sum / (W * (H - 50))
}

/** The look zeroed red and kept the rest: the photo's 0x336699 comes out about 0x006699. */
async function expectNoRedPhoto(out: string, what: string): Promise<void> {
  const [r, g, b] = pixel(await frameAt(out, 0.5), W / 2, H / 2)
  expect(r, `${what}: red, zeroed by the look`).toBeLessThan(20)
  expect(Math.abs(g - PHOTO[1]), `${what}: green kept (${g})`).toBeLessThan(25)
  expect(Math.abs(b - PHOTO[2]), `${what}: blue kept (${b})`).toBeLessThan(25)
}

/** The caption burned in at 0.2 s, and gone at 1.2 s. */
async function expectCaption(out: string, what: string): Promise<void> {
  const shown = lightInBand(await frameAt(out, 0.2))
  const after = lightInBand(await frameAt(out, 1.2))
  readings.push(`${what}: ${shown} light pixels in the band at 0.2 s, ${after} at 1.2 s`)
  expect(shown, `${what}: the caption is burned in while it shows`).toBeGreaterThan(20)
  expect(after, `${what}: and gone after it ends`).toBe(0)
}

/** A graph run by hand from a script in the plain folder, from `cwd`. '' or what it said; `log` at verbose when asked. */
async function byHand(name: string, text: string, cwd: string, verbose = false): Promise<{ said: string; log: string }> {
  const script = join(dir, `${name}.txt`)
  await writeFile(script, text, 'utf8')
  try {
    const { stderr } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', verbose ? 'verbose' : 'error', '-i', join(dir, 'shaky.mp4'), '-filter_complex_script', script, '-map', '[v]', '-f', 'null', '-'],
      { maxBuffer: 64 * 1024 * 1024, cwd, windowsHide: true }
    )
    return { said: '', log: String(stderr) }
  } catch (err) {
    return { said: said(err), log: String((err as { stderr?: unknown }).stderr ?? '') }
  }
}

/** libass's own word on the face it chose for the style, when this build logs one. */
const chose = (log: string): string => /fontselect: \(Noto Sans Devanagari[^)]*\) -> ([^\n]*)/.exec(log.replace(/\r/g, '\n'))?.[1]?.trim().split(root).join('<root>').slice(0, 80) ?? 'no fontselect line'

describe('an export with every file under a folder outside Windows-1252, on both runners', () => {
  it('a plain export, a photo and drawn captions', async () => {
    expect(await exported('plain', 'plain', project())).toBe('ok')
    expect(await exported('a photo', 'photo', project({}, true))).toBe('ok')
    // The check below can tell: without the look, the photo keeps its red.
    const [r] = pixel(await frameAt(outOf('photo'), 0.5), W / 2, H / 2)
    expect(Math.abs(r - PHOTO[0]), `the photo's own red (${r})`).toBeLessThan(20)
    expect(await exported('drawn captions', 'overlay', project(), { captionOverlay: { listPath: list, y: 140, height: 40 } })).toBe('ok')
  }, 300_000)

  it('a look kept in the app’s folder, named from the temporaries folder', async () => {
    expect(await exported('a look', 'look', project(lookOf(cube), true))).toBe('ok')
    await expectNoRedPhoto(outOf('look'), 'a look')
  }, 300_000)

  it('a look kept outside the app’s folder, under another such folder: copied, and named from there', async () => {
    const before = (await readdir(join(userData, 'tmp'))).filter((n) => LOOK_COPY.test(n))
    expect(await exported('a look outside the app’s folder', 'look-away', project(lookOf(awayCube), true))).toBe('ok')
    await expectNoRedPhoto(outOf('look-away'), 'a look outside the app’s folder')
    // It went through the copy: one copy of it in the temporaries folder, named in hex.
    const after = (await readdir(join(userData, 'tmp'))).filter((n) => LOOK_COPY.test(n))
    expect(after.length - before.length, after.join(' ')).toBe(1)
  }, 300_000)

  it('captions by libass, without and with the fonts folder', async () => {
    expect(await exported('captions by libass', 'libass', project({}, true), { subtitlesPath: ass })).toBe('ok')
    await expectCaption(outOf('libass'), 'captions by libass')
    expect(await exported('captions by libass with the fonts folder', 'libass-fonts', project({}, true), { subtitlesPath: ass, fontsDir: fonts })).toBe('ok')
    await expectCaption(outOf('libass-fonts'), 'captions by libass with the fonts folder')
  }, 300_000)

  it('Steady alone, and Steady with a look and libass captions in one export (the working folder is the steady folder)', async () => {
    // Both bundled builds carry vidstab (tests/integration/nonLatinPath.int.test.ts asserts it).
    expect(await probeVidstab(), 'this build has vidstab').toBe(true)
    expect(await exported('Steady', 'steady', project({ steady: true }), { steadyDir: join(userData, 'steady') })).toBe('ok')
    // The plain clip's red, for the comparison below: the test pattern has plenty.
    const plainRed = meanRedAbove(await frameAt(outOf('steady'), 1.2))
    expect(
      await exported('Steady with a look and libass captions', 'steady-all', project({ steady: true, ...lookOf(cube) }), { steadyDir: join(userData, 'steady'), subtitlesPath: ass, fontsDir: fonts })
    ).toBe('ok')
    const red = meanRedAbove(await frameAt(outOf('steady-all'), 1.2))
    readings.push(`Steady with a look: mean red ${red.toFixed(1)} against ${plainRed.toFixed(1)} without`)
    expect(plainRed, 'the pattern has red to zero').toBeGreaterThan(40)
    expect(red, 'the look zeroed red under Steady').toBeLessThan(10)
    // The look zeroes red under the caption too, so the band's only light pixels are the caption, drawn after the look.
    await expectCaption(outOf('steady-all'), 'Steady with a look and libass captions')
  }, 600_000)

  it('the fonts folder through the export: a plain folder, one under such letters in the temp folder, and an empty one', async () => {
    /*
     * Three exports that differ only in fontsDir. The face's own digits: the
     * Noto Devanagari face has no Latin letters (libassPackFonts.int.test.ts),
     * so a Latin caption would be drawn by a fallback from every folder alike
     * and could not tell them apart.
     */
    const digits = join(userData, 'tmp', 'digits.ass')
    await writeFile(digits, DIGITS_ASS, 'utf8')
    const plain = join(dir, 'fonts-plain')
    const empty = join(dir, 'fonts-empty')
    await mkdir(plain, { recursive: true })
    await mkdir(empty, { recursive: true })
    // In the system's temp folder: the runner's workspace is on D:, where short names are off; the temp folder is on C:.
    const temp = await mkdtemp(join(tmpdir(), 'forge-fonts-'))
    const nonLatin = join(temp, FOLDER, 'fonts')
    try {
      await mkdir(nonLatin, { recursive: true })
      if (hasFont) {
        await copyFile(join(fonts, FONT), join(plain, FONT))
        await copyFile(join(fonts, FONT), join(nonLatin, FONT))
      }
      const photo = project({}, true)
      expect(await exported('fonts folder P (plain path)', 'fonts-p', photo, { subtitlesPath: digits, fontsDir: plain })).toBe('ok')
      expect(await exported('fonts folder E (empty)', 'fonts-e', photo, { subtitlesPath: digits, fontsDir: empty })).toBe('ok')
      // The app's own lookup runs for N on Windows (render/shortPath.ts); its one line says when it found nothing.
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      let appSaid: string
      try {
        expect(await exported('fonts folder N (under such letters, in the temp folder)', 'fonts-n', photo, { subtitlesPath: digits, fontsDir: nonLatin })).toBe('ok')
      } finally {
        appSaid = warned.mock.calls.some((c) => String(c[0]).includes('no plain short name')) ? 'the app found no short path' : 'the app said nothing'
        warned.mockRestore()
      }
      const [p, n, e] = await Promise.all(['fonts-p', 'fonts-n', 'fonts-e'].map((name) => frameAt(outOf(name), 0.2)))
      const pe = differingInBand(p, e)
      const np = differingInBand(n, p)
      expect(differingInBand(p, Buffer.alloc(p.length, 0)), 'a caption is drawn at all').toBeGreaterThan(0)
      expect(lightInBand(p), 'the caption is burned in (P)').toBeGreaterThan(20)
      if (!hasFont) {
        readings.push(`fonts folder through the export: the face ${FONT} is not on this machine, P against E and N against P not asserted (${pe}, ${np} differing pixels)`)
        return
      }
      // When the test's own probe says N has an ASCII short path on Windows, the app must have used it.
      const probe = onWindows ? await testShortPath(nonLatin) : 'not Windows'
      const asserted = !onWindows || probe === 'ascii'
      readings.push(
        `fonts folder through the export: P against E ${pe} differing pixels in the band, N against P ${np}; ${onWindows ? `the test's probe of N: ${probe}; ${appSaid}; ` : ''}${
          asserted ? 'asserted' : 'short names are off for the temp folder here: not asserted'
        }`
      )
      expect(pe, 'the control: the face from the folder is not the fallback').toBeGreaterThan(100)
      if (asserted) expect(np, 'N draws the face from its folder, as P does').toBe(0)
    } finally {
      await rm(temp, { recursive: true, force: true }).catch(() => undefined)
    }
  }, 300_000)

  it('the fonts folder, by hand: full path, relative name, and the Windows short path (a measurement)', async () => {
    const cwd = join(userData, 'steady')
    const assFull = await byHand('ass-full', `[0:v]ass=filename=${escapeFilterPath(ass)}:shaping=complex[v]`, dir)
    const assRel = await byHand('ass-rel', '[0:v]ass=filename=../tmp/captions.ass:shaping=complex[v]', cwd)
    const lutFull = await byHand('lut-full', `[0:v]format=rgb24,lut3d=file=${escapeFilterPath(cube)}:interp=tetrahedral[v]`, dir)
    const lutRel = await byHand('lut-rel', '[0:v]format=rgb24,lut3d=file=../looks/v1/look.cube:interp=tetrahedral[v]', cwd)
    const fontsFull = await byHand('fonts-full', `[0:v]ass=filename=../tmp/captions.ass:fontsdir=${escapeFilterPath(fonts)}:shaping=complex[v]`, cwd, true)
    const fontsRel = await byHand('fonts-rel', '[0:v]ass=filename=../tmp/captions.ass:fontsdir=../fonts:shaping=complex[v]', cwd, true)
    const lines: [string, string][] = [
      ['by hand, ass= full path', assFull.said || 'opened'],
      ['by hand, ass= relative', assRel.said || 'opened'],
      ['by hand, lut3d full path', lutFull.said || 'opened'],
      ['by hand, lut3d relative', lutRel.said || 'opened'],
      ['by hand, fontsdir full path', fontsFull.said || (hasFont ? `chose ${chose(fontsFull.log)}` : 'opened, no face to find here')],
      ['by hand, fontsdir relative', fontsRel.said || (hasFont ? `chose ${chose(fontsRel.log)}` : 'opened, no face to find here')]
    ]
    for (const [what, result] of lines) readings.push(`${what}: ${result}`)
    if (onWindows) {
      // Read, never asserted: nothing here may fail the test.
      for (const reading of await shortPathReadings(cwd)) readings.push(reading)
    } else {
      expect(assRel.said, 'ass= by a relative name from the working folder').toBe('')
      expect(lutRel.said, 'lut3d by a relative name from the working folder').toBe('')
      expect(fontsRel.said, 'fontsdir by a relative name from the working folder').toBe('')
      expect(assFull.said).toBe('')
      expect(lutFull.said).toBe('')
      expect(fontsFull.said).toBe('')
      if (hasFont) expect(chose(fontsRel.log), 'libass finds the face in the relative fonts folder').toContain('NotoSansDevanagari')
    }
  }, 300_000)
})

/** Pixels in the caption's band (the bottom 50 rows) that differ by more than a little in any channel (an encode's noise is not a face). */
function differingInBand(a: Buffer, b: Buffer): number {
  expect(a.length, 'frames of the same size').toBe(b.length)
  let n = 0
  for (let i = (H - 50) * W * 3; i < a.length; i += 3) {
    if (Math.abs(a[i] - b[i]) > 24 || Math.abs(a[i + 1] - b[i + 1]) > 24 || Math.abs(a[i + 2] - b[i + 2]) > 24) n++
  }
  return n
}

/**
 * Windows only: the test's own probe of a folder's short path, apart from the
 * app's module. 'ascii' when cmd.exe answers a printable-ASCII path with no
 * '?' that stats as the very same folder (the same volume and file id, as
 * the app's module checks: cmd.exe refusing a working folder answers the
 * Windows folder); otherwise a reading of what it answered, cut to 120
 * characters (a letter outside ASCII arrives there as '?' or a replacement
 * character). Never throws.
 */
async function testShortPath(folder: string): Promise<string> {
  try {
    const { stdout } = await run('cmd.exe', ['/d', '/s', '/c', 'for %I in (.) do @echo %~sI'], { cwd: folder, windowsHide: true, timeout: 10_000 })
    const short = String(stdout).trim().split(/\r?\n/).pop()?.trim() ?? ''
    const ascii = short.length > 0 && /^[\x20-\x7e]*$/.test(short) && !short.includes('?')
    if (!ascii) return `not ASCII (${short.slice(0, 120)})`
    const same = await Promise.all([stat(short, { bigint: true }), stat(folder, { bigint: true })]).then(
      ([a, b]) => (a.isDirectory() && b.isDirectory() && a.ino !== 0n && a.dev === b.dev && a.ino === b.ino ? 'same' : 'other'),
      () => 'gone'
    )
    return same === 'same' ? 'ascii' : same === 'other' ? 'ASCII but another folder' : 'ASCII but not a folder'
  } catch (err) {
    return `the probe failed: ${said(err)}`
  }
}

/**
 * Windows only, a measurement: the fonts folder's short (8.3) path, asked of
 * cmd.exe from inside the folder, for the folder under the test's tree (the
 * runner's workspace is on D:, where short names may be off) and for a copy
 * under such a folder in the system's temp folder (usually on C:). When the
 * answer is printable ASCII and names the folder, libass is given it as
 * fontsdir, and the face it chose is read. Everything is caught: this never
 * fails the test.
 */
async function shortPathReadings(cwd: string): Promise<string[]> {
  const out: string[] = []
  let temp = ''
  try {
    temp = await mkdtemp(join(tmpdir(), 'forge-short-'))
    const tempFonts = join(temp, FOLDER, 'fonts')
    await mkdir(tempFonts, { recursive: true })
    if (hasFont) await copyFile(join(fonts, FONT), join(tempFonts, FONT))
    for (const [where, folder] of [['the test tree', fonts], ['the temp folder', tempFonts]] as const) {
      try {
        const { stdout } = await run('cmd.exe', ['/d', '/s', '/c', 'for %I in (.) do @echo %~sI'], { cwd: folder, windowsHide: true })
        const short = String(stdout).trim().split(/\r?\n/).pop()?.trim() ?? ''
        // A '?' is a letter the console's code page could not write: never part of a real path.
        const ascii = short.length > 0 && /^[\x20-\x7e]*$/.test(short) && !short.includes('?')
        const there = ascii && (await stat(short).then((s) => s.isDirectory(), () => false))
        const shown = short.split(root).join('<root>').slice(0, 120)
        if (!there) {
          out.push(`short path (${where}): ${ascii ? `${shown}, not found as a folder` : `not ASCII (${shown})`}`)
          continue
        }
        const probe = await byHand(`fonts-short-${where === 'the test tree' ? 'tree' : 'temp'}`, `[0:v]ass=filename=../tmp/captions.ass:fontsdir=${escapeFilterPath(short)}:shaping=complex[v]`, cwd, true)
        out.push(`short path (${where}): ${shown}, ASCII; fontsdir by it: ${probe.said || (hasFont ? `chose ${chose(probe.log)}` : 'opened, no face to find here')}`)
      } catch (err) {
        out.push(`short path (${where}): the probe failed: ${said(err)}`)
      }
    }
  } catch (err) {
    out.push(`short path: could not set up: ${said(err)}`)
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined)
  }
  return out
}

afterAll(async () => {
  await writeNote(dir, ['# nonLatinExport', '', `folder: ${FOLDER}`, ...readings]).catch(() => undefined)
  // ONE annotation for the whole file, a warning, on Windows only (see the top of this file).
  if (onWindows) ciWarning('nonLatinExport: the readings', readings.join(' | '))
})
