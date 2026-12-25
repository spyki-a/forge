import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { FFMPEG, outputDir } from './output'
import { HELPER_PYTHON as PYTHON, PYTHON_CASES, SIDECAR_DIR as SIDECAR } from './venv'
import { reportFileToCi } from './helperDiag'

// Every failure named in one warning: a step keeps only its first ten error annotations (helperDiag.ts).
reportFileToCi('sidecarMedia.int')

/*
 * The helper's shared media code, through its own Python tests
 * (tests/sidecar/test_media.py; sidecar/forge_sidecar/media.py,
 * docs/CLIPS.md §3.6).
 *
 * Run with the helper's interpreter when this machine has one — the venv,
 * which has numpy, so every test runs — and otherwise with the one the
 * sidecar tests use, `FORGE_PYTHON` or `python` (win32) / `python3` on PATH
 * (venv.ts helperPythonFor, the app's development order): on CI a bare 3.12 with
 * nothing installed. There the tests that need numpy skip, and ONLY those: a
 * skip for any other reason is a failure here, so a bare interpreter still
 * runs the probe, the decodes and the frame stream read as bytes (the helper's
 * own argv through the bundled ffmpeg — on CI the 2018 Windows build — and
 * `iter_frames` with a stand-in numpy, cancel → kill included), the folders,
 * the downloads' guards and the registration.
 */

const ROOT = resolve(__dirname, '../..')

interface Outcome {
  code: number
  text: string
}

function unittest(out: string): Promise<Outcome> {
  return new Promise((done) => {
    execFile(
      PYTHON,
      ['-m', 'unittest', 'discover', '-s', join(ROOT, 'tests', 'sidecar'), '-p', 'test_*.py', '-v'],
      {
        cwd: ROOT,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          PYTHONPATH: SIDECAR,
          PYTHONDONTWRITEBYTECODE: '1',
          PYTHONIOENCODING: 'utf-8',
          FORGE_TEST_FFMPEG: FFMPEG,
          FORGE_TEST_FFPROBE: ffprobeInstaller.path,
          FORGE_TEST_OUT: out
        }
      },
      (err, stdout, stderr) => {
        const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0
        done({ code, text: `${stdout}${stderr}` })
      }
    )
  })
}

describe('the helper’s media module', () => {
  it('passes its own tests on this interpreter', async () => {
    // A pack asked for (FORGE_HELPER_PACK, CI's pack steps) that does not run here fails, never runs lenient (venv.ts pythonCasesGate).
    if ('fail' in PYTHON_CASES) throw new Error(PYTHON_CASES.fail)
    const dir = await outputDir('sidecar-media')
    const { code, text } = await unittest(dir)
    await writeFile(join(dir, 'unittest.txt'), `${PYTHON}\n\n${text}`, 'utf8')

    expect(code, text).toBe(0)
    const ran = Number(/Ran (\d+) tests?/.exec(text)?.[1] ?? 0)
    /*
     * 292 on 2026-12-25: test_separate 55, test_faces 54, test_media 50,
     * test_salient 26, test_asr 25, test_selftest 25, test_stdio 19,
     * test_blaze_face 18, test_tflite_onnx 12, test_quiet_ort 5, test_rpc 3.
     * Losing one of the six largest would leave at most 267, under this floor;
     * and each file in the folder must have run tests of its own, by name.
     */
    expect(ran, text).toBeGreaterThanOrEqual(268)
    for (const file of readdirSync(join(ROOT, 'tests', 'sidecar')).filter((f) => /^test_.*\.py$/.test(f))) {
      expect(text, `${file} ran no tests`).toContain(`(${file.replace(/\.py$/, '')}.`)
    }
    const skipped = [...text.matchAll(/\.\.\. skipped '([^']*)'/g)].map((m) => m[1])
    for (const reason of skipped) expect(reason, 'only numpy may be missing').toBe('numpy is not installed')
    // The venv and the pack have numpy: there, nothing may skip.
    if (PYTHON_CASES.strict) expect(skipped, text).toEqual([])
  }, 300_000)
})
