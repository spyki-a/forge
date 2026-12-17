import { beforeAll, describe, expect, it, vi } from 'vitest'
import { access, copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { concatPath } from '@shared/captions/bake'
import { escapeFilterPath } from '@shared/captions/timeline'
import { startRender, type RenderOptions } from '../../src/main/render/renderJob'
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
 * Round 2's first CI run read one note: on the 2018 Windows build `lut3d`
 * cannot open a look by its full path under such a folder. This file measures
 * the rest, each through the export job itself (`startRender`), and the idea
 * for the fix (a working folder, and names relative to it that carry none of
 * the person's letters) with the same filters run by hand.
 *
 * On the Mac every one must work, and is asserted. On Windows the readings
 * are the point: they go out in ONE annotation, a warning (`ciWarning`: a
 * step keeps ten notices and the suite's own readings already use them,
 * which is how three of Round 2's four notes were lost), to be turned into
 * assertions once the fix is built.
 */

/** Cyrillic and Greek: outside Windows-1252, and not the scripts the app's own users write. */
const FOLDER = 'Женя Ωμέγα'
const onWindows = process.platform === 'win32'
const W = 320
const H = 200
const FPS = 30
const ID = '0123456789ab'
const FONT = 'NotoSansDevanagari-Regular.ttf'

let dir = ''
let root = ''
let userData = ''
let clip = ''
let photo = ''
let cube = ''
let ass = ''
let fonts = ''
let list = ''
let hasFont = false
const readings: string[] = []

const exists = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

beforeAll(async () => {
  dir = await outputDir('nonLatinExport')
  root = join(dir, FOLDER)
  userData = join(root, 'userData')
  for (const sub of ['media', 'out', 'userData/tmp', 'userData/steady', 'userData/looks/v1', 'userData/fonts', `userData/caption-bake/${ID}`]) {
    await mkdir(join(root, sub), { recursive: true })
  }
  clip = join(root, 'media', 'shaky.mp4')
  photo = join(root, 'media', 'photo.png')
  cube = join(userData, 'looks', 'v1', 'look.cube')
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
  ])
  await copyFile(made, clip)
  const madePhoto = join(dir, 'photo.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x336699:size=${W}x${H}:rate=1:duration=1`, '-frames:v', '1', madePhoto])
  await copyFile(madePhoto, photo)
  const madeBand = join(dir, 'band.png')
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=white@0.8:size=${W}x40,format=rgba`, '-frames:v', '1', madeBand])
  const band = join(userData, 'caption-bake', ID, '00000.png')
  await copyFile(madeBand, band)
  await writeFile(list, [`file ${concatPath(band)}`, 'duration 1.000000', `file ${concatPath(band)}`, ''].join('\n'), 'utf8')

  await writeFile(
    ass,
    [
      '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Default,Noto Sans Devanagari,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1', '',
      '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,Hello', ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(cube, ['LUT_3D_SIZE 2', '0 0 0', '1 0 0', '0 1 0', '1 1 0', '0 0 1', '1 0 1', '0 1 1', '1 1 1', ''].join('\n'), 'utf8')
  // One of the app's own committed faces, so libass has something to find in the folder.
  const face = resolve(__dirname, '..', '..', 'assets', 'fonts', FONT)
  hasFont = await exists(face)
  if (hasFont) await copyFile(face, join(fonts, FONT))
}, 180_000)

function project(over: Partial<Clip> = {}, image = false): Project {
  const asset: MediaAsset = image
    ? { id: 'a', path: photo, name: 'photo', kind: 'image', durationFrames: 30, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: false, size: 0 }
    : { id: 'a', path: clip, name: 'shaky', kind: 'video', durationFrames: 45, width: W, height: H, fps: FPS, hasVideo: true, hasAudio: true, size: 0 }
  const c: Clip = {
    id: 'c', assetId: 'a', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
  return { ...emptyProject(), settings: { width: W, height: H, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [c] }
}

/** The failure's last line, without the long folder in front of every name. */
const said = (err: unknown): string => {
  const text = String((err as { stderr?: unknown }).stderr ?? (err as Error)?.message ?? err).trim().split(/\r?\n/)
  return (text[text.length - 1] || 'failed').split(root).join('<root>').split(root.replace(/\\/g, '/')).join('<root>').slice(0, 150)
}

/** One export through the export job, everything it touches under the folder. 'ok' or what it said. */
async function exported(name: string, p: Project, extra: Partial<RenderOptions> = {}): Promise<string> {
  const out = join(root, 'out', `${name}.mp4`)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    await startRender({ project: p, outputPath: out, crf: 30, preset: 'ultrafast', tempDir: join(userData, 'tmp'), ...extra }, () => undefined).promise
    return (await exists(out)) ? 'ok' : 'ended well but wrote no file'
  } catch (err) {
    return said(err)
  } finally {
    quiet.mockRestore()
  }
}

/** A graph run by hand from a script in the plain folder, from `cwd`. '' or what it said; `log` at verbose when asked. */
async function byHand(name: string, text: string, cwd: string, verbose = false): Promise<{ said: string; log: string }> {
  const script = join(dir, `${name}.txt`)
  await writeFile(script, text, 'utf8')
  try {
    const { stderr } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', verbose ? 'verbose' : 'error', '-i', join(dir, 'shaky.mp4'), '-filter_complex_script', script, '-map', '[v]', '-f', 'null', '-'],
      { maxBuffer: 64 * 1024 * 1024, cwd }
    )
    return { said: '', log: String(stderr) }
  } catch (err) {
    return { said: said(err), log: String((err as { stderr?: unknown }).stderr ?? '') }
  }
}

/** libass's own word on the face it chose for the style, when this build logs one. */
const chose = (log: string): string => /fontselect: \(Noto Sans Devanagari[^)]*\) -> ([^\n]*)/.exec(log.replace(/\r/g, '\n'))?.[1]?.trim().split(root).join('<root>').slice(0, 80) ?? 'no fontselect line'

describe('an export with every file under a folder outside Windows-1252', () => {
  it('each kind of export, through the export job', async () => {
    const results: [string, string][] = []
    results.push(['plain', await exported('plain', project())])
    results.push(['a photo', await exported('photo', project({}, true))])
    results.push(['a look', await exported('look', project({ color: { brightness: 0, contrast: 1, saturation: 1, lut: { file: cube, intensity: 1 } } }))])
    results.push(['captions by libass', await exported('libass', project(), { subtitlesPath: ass })])
    results.push(['captions by libass with the fonts folder', await exported('libass-fonts', project(), { subtitlesPath: ass, fontsDir: fonts })])
    results.push(['drawn captions', await exported('overlay', project(), { captionOverlay: { listPath: list, y: 140, height: 40 } })])
    if (await probeVidstab()) {
      results.push(['Steady', await exported('steady', project({ steady: true }), { steadyDir: join(userData, 'steady') })])
    }
    for (const [what, result] of results) readings.push(`${what}: ${result}`)
    if (!onWindows) for (const [what, result] of results) expect(result, what).toBe('ok')
  }, 600_000)

  it('the fix’s idea, by hand: names relative to a working folder carry none of the letters', async () => {
    const cwd = join(userData, 'steady')
    const assFull = await byHand('ass-full', `[0:v]ass=filename=${escapeFilterPath(ass)}:shaping=complex[v]`, dir)
    const assRel = await byHand('ass-rel', '[0:v]ass=filename=../tmp/captions.ass:shaping=complex[v]', cwd)
    const lutFull = await byHand('lut-full', `[0:v]format=rgb24,lut3d=file=${escapeFilterPath(cube)}:interp=tetrahedral[v]`, dir)
    const lutRel = await byHand('lut-rel', '[0:v]format=rgb24,lut3d=file=../looks/v1/look.cube:interp=tetrahedral[v]', cwd)
    const fontsFull = await byHand('fonts-full', `[0:v]ass=filename=../tmp/captions.ass:fontsdir=${escapeFilterPath(fonts)}:shaping=complex[v]`, cwd, true)
    const fontsRel = await byHand('fonts-rel', '[0:v]ass=filename=../tmp/captions.ass:fontsdir=../fonts:shaping=complex[v]', cwd, true)
    const lines: [string, string][] = [
      ['ass= full path', assFull.said || 'opened'],
      ['ass= relative', assRel.said || 'opened'],
      ['lut3d full path', lutFull.said || 'opened'],
      ['lut3d relative', lutRel.said || 'opened'],
      ['fontsdir full path', fontsFull.said || (hasFont ? `chose ${chose(fontsFull.log)}` : 'opened, no face to find here')],
      ['fontsdir relative', fontsRel.said || (hasFont ? `chose ${chose(fontsRel.log)}` : 'opened, no face to find here')]
    ]
    for (const [what, result] of lines) readings.push(`${what}: ${result}`)
    // Asserted on the Mac. On Windows this is the measurement the fix will be built on, so it is read, not required, for now.
    if (!onWindows) {
      expect(assRel.said, 'ass= by a relative name from the working folder').toBe('')
      expect(lutRel.said, 'lut3d by a relative name from the working folder').toBe('')
      expect(fontsRel.said, 'fontsdir by a relative name from the working folder').toBe('')
      expect(assFull.said).toBe('')
      expect(lutFull.said).toBe('')
      expect(fontsFull.said).toBe('')
      if (hasFont) expect(chose(fontsRel.log), 'libass finds the face in the relative fonts folder').toContain('NotoSansDevanagari')
    }
  }, 300_000)

  it('writes its readings down', async () => {
    await writeNote(dir, ['# nonLatinExport', '', `folder: ${FOLDER}`, ...readings])
    // One annotation, a warning, on Windows only: the readings there are the point (see the top of this file).
    if (onWindows) ciWarning('nonLatinExport: the readings', readings.join(' | '))
    expect(readings.length).toBeGreaterThan(8)
  })
})
