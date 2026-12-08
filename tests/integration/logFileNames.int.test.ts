import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { escapeFilterPath } from '@shared/captions/timeline'
import { FILE_WORD, redactText } from '@shared/logText'

/*
 * The log's file-name rule (src/shared/logText.ts, withoutFileNames) against
 * what the bundled ffmpeg REALLY prints on this machine, so the Windows
 * runner proves it on the 2018 build's own words and its own
 * `C:\Users\RUNNER~1\AppData\Local\Temp\…` paths, which this Mac cannot
 * measure. The names are legal on Windows (an apostrophe, brackets, an
 * accent; no colon).
 */

const FFMPEG = ffmpegInstaller.path
let root = ''
let folder = ''

function stderrOf(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], { windowsHide: true }, (_err, _out, err) => resolve(String(err)))
  })
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'forge-lognames-'))
  folder = join(root, 'Wedding 2026')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'bad (take 2).mov'), 'not a video')
})

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

describe("ffmpeg's own lines, as the log writes them", () => {
  it('hold no file name and no folder of the person\'s, and keep what went wrong', async () => {
    const lines = [
      ...(await stderrOf(['-i', join(folder, "Bride's 5.30pm (camera B) é.mp4"), '-f', 'null', '-'])).split(/\r?\n/),
      ...(await stderrOf(['-i', join(folder, 'bad (take 2).mov'), '-f', 'null', '-'])).split(/\r?\n/),
      ...(await stderrOf(['-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.1', '-vf', `subtitles='${escapeFilterPath(join(folder, 'Bride missing.ass'))}'`, '-f', 'null', '-'])).split(
        /\r?\n/
      ),
      ...(await stderrOf(['-filter_complex_script', join(folder, 'Bride graph.txt'), '-f', 'null', '-'])).split(/\r?\n/)
    ].filter((line) => line.trim() !== '')
    // The measured shapes are there before cleaning: the names are in ffmpeg's lines.
    expect(lines.join('\n')).toMatch(/Bride/)
    expect(lines.join('\n')).toMatch(/take 2/)
    const out = lines.map((line) => redactText(line, { home: homedir(), secrets: [] }))
    for (const line of out) {
      expect(line).not.toMatch(/Bride|take 2|Wedding|é/)
      expect(line).not.toContain(basename(root))
    }
    expect(out.join('\n')).toContain(FILE_WORD)
    expect(out.join('\n')).toMatch(/No such file or directory|Invalid data found/)
  })
})
