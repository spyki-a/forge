import { beforeAll, describe, expect, it } from 'vitest'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { escapeFilterPath } from '@shared/captions/timeline'
import { STEADY_SMOOTHING, steadyDetectFilter, steadyFilter } from '@shared/render/steady'
import { probeVidstab } from '../../src/main/render/steady'
import { FFMPEG, outputDir, run, writeNote } from './output'
import { ciWarning } from './helperDiag'

/*
 * A folder whose name has letters outside Windows-1252 (Round 2 item 4), as
 * the app's data folder has under a Windows user whose name is written in
 * such letters.
 *
 * The 2018 Windows build may open a file a FILTER names with the system's
 * narrow (ANSI) open, which cannot take those letters; ffmpeg's own inputs
 * and outputs are opened as UTF-8 and are not the question. So the Steady
 * transform is named by its bare file name and the export runs from the
 * steady folder (renderJob.ts `renderCwd`): that MUST work on both builds,
 * and is asserted. Whether the transform's full path, a caption file through
 * `ass=` and a look through `lut3d` open under that folder's full path is
 * asserted on the Mac only, and on Windows read for the record in ONE
 * warning annotation (`ciWarning`, tests/integration/helperDiag.ts). They
 * stay readings, not assertions: they describe the 2018 binary by full
 * path, and an upgrade of ffmpeg must not turn them red. The export itself
 * names such files relative to its working folder now
 * (main/render/filterNames.ts); tests/integration/nonLatinExport.int.test.ts
 * asserts that on both runners.
 */

/** Cyrillic and Greek: outside Windows-1252, and not the scripts the app's own users write. */
const FOLDER = 'Женя Ωμέγα'
const TRANSFORM = '0123456789abcdef01234567.trf'
const onWindows = process.platform === 'win32'

let dir = ''
let folder = ''
let clip = ''
const notes: string[] = []

beforeAll(async () => {
  dir = await outputDir('nonLatinPath')
  folder = join(dir, FOLDER)
  await mkdir(folder, { recursive: true })
  // The inputs stay in a plain folder: only the files a filter opens are the question.
  clip = join(dir, 'shaky.mp4')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=s=360x240:r=30:d=1.5',
    '-vf', "crop=320:200:'20+8*sin(n*0.9)':'20+6*cos(n*0.7)'",
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', clip
  ])
  // A caption file and a look, in the folder.
  await writeFile(
    join(folder, 'captions.ass'),
    [
      '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 320', 'PlayResY: 200', '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Default,Arial,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1', '',
      '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,Hello', ''
    ].join('\n'),
    'utf8'
  )
  await writeFile(
    join(folder, 'look.cube'),
    ['LUT_3D_SIZE 2', '0 0 0', '1 0 0', '0 1 0', '1 1 0', '0 0 1', '1 0 1', '0 1 1', '1 1 1', ''].join('\n'),
    'utf8'
  )
}, 120_000)

/** Run a graph from a script file (as the export does), from `cwd`; returns '' or the first line of the failure. */
async function graph(name: string, text: string, cwd?: string): Promise<string> {
  const script = join(dir, `${name}.txt`)
  await writeFile(script, text, 'utf8')
  try {
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', clip, '-filter_complex_script', script, '-map', '[v]', '-f', 'null', '-'], {
      maxBuffer: 16 * 1024 * 1024,
      ...(cwd ? { cwd } : {})
    })
    return ''
  } catch (err) {
    const said = String((err as { stderr?: unknown }).stderr ?? err).trim().split('\n')
    return said[said.length - 1] || 'failed'
  }
}

describe('a folder whose name is outside Windows-1252', () => {
  it('Steady: the analysis and the transform by their bare names, run from the folder, work here', async () => {
    // Both bundled builds carry vidstab (docs/EFFECTS.md, Steady): without it this case would prove nothing, so it says so.
    expect(await probeVidstab(), 'this build has vidstab').toBe(true)
    // The analysis, as main/render/steady.ts runs it: cwd the folder, the bare name.
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', clip, '-vf', steadyDetectFilter(TRANSFORM), '-f', 'null', '-'], { cwd: folder })
    // The export's step, as the app writes it now: the bare name, run from the folder.
    const filter = steadyFilter({ kind: 'vidstab', transforms: join(folder, TRANSFORM) })
    expect(filter).toContain(`input=${TRANSFORM}:smoothing=${STEADY_SMOOTHING}`)
    const bare = await graph('steady-bare', `[0:v]${filter}[v]`, folder)
    notes.push(`vidstab, bare name from the folder: ${bare || 'opened'}`)
    expect(bare, 'the bare transform name from the folder').toBe('')

    // The old way, the full path in the graph: noted on Windows, asserted here.
    const full = await graph('steady-full', `[0:v]vidstabtransform=input=${escapeFilterPath(join(folder, TRANSFORM))}:smoothing=${STEADY_SMOOTHING}[v]`)
    notes.push(`vidstab, full path: ${full || 'opened'}`)
    if (!onWindows) expect(full).toBe('')
  }, 120_000)

  it('a caption file through ass= and a look through lut3d, by their full paths (read on Windows, asserted here)', async () => {
    const ass = await graph('ass-full', `[0:v]ass=filename=${escapeFilterPath(join(folder, 'captions.ass'))}:shaping=complex[v]`)
    const lut = await graph('lut-full', `[0:v]format=rgb24,lut3d=file=${escapeFilterPath(join(folder, 'look.cube'))}:interp=tetrahedral[v]`)
    notes.push(`ass=, full path: ${ass || 'opened'}`, `lut3d, full path: ${lut || 'opened'}`)
    await writeNote(dir, ['# nonLatinPath', '', `folder: ${FOLDER}`, ...notes])
    // The file's readings, the vidstab one above included, in ONE warning: a step keeps ten of each kind.
    if (onWindows) {
      ciWarning('nonLatinPath: the readings by full path', notes.join(' | '))
      return
    }
    expect(ass).toBe('')
    expect(lut).toBe('')
  }, 120_000)
})
