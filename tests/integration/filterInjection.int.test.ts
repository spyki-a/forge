import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { deserializeProject, serializeProject } from '@shared/project'
import { escapeFilterPath } from '@shared/captions/timeline'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { startRender } from '../../src/main/render/renderJob'
import { FFMPEG, makeClipWithTone, run } from './output'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'

/*
 * Security review B3, through the export a person runs, with the bundled
 * ffmpeg: a stranger's project whose clip turn and sample rate are text that,
 * pasted into the filtergraph, adds ffmpeg's `metadata`/`ametadata` filters
 * set to write a file the project names. The review measured, at 42fd5a4 on
 * the Mac's ffmpeg, that the export then finished normally and the named
 * file was written (truncated first) with the sender's line in it.
 *
 * Here the named files are made-up names inside this test's own temp folder
 * (a "startup file" and a "shell start-up file"); nothing outside it is
 * touched. The project goes the way a file does — written to disk, read back,
 * through the loader — and then, as a page could hand `render:start` a
 * project that never met the loader, straight into the export. Either way
 * the export is an ordinary video with its sound, and neither named file
 * exists; and the plan's arguments carry neither filter, which is what makes
 * the claim hold on the 2018 Windows build as well, whatever that build does
 * with the filters (the review ran the injection on the Mac's build only).
 */

const FFPROBE = ffprobeInstaller.path
let dir = ''
let source = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-b3-'))
  source = await makeClipWithTone(join(dir, 'source.mp4'), 'blue', 440, { width: 160, height: 90 }, 2)
}, 60_000)

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

function hostileProject(startup: string, shell: string): Project {
  const asset: MediaAsset = {
    id: 'a1', path: source, name: 'source.mp4', kind: 'video', durationFrames: 60,
    width: 160, height: 90, fps: 30, hasVideo: true, hasAudio: true, size: 1000
  }
  const clip: Clip = {
    id: 'c1', assetId: 'a1', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
    transform: {
      x: 0, y: 0, scale: 1, opacity: 1,
      rotation: `0,metadata=mode=add:key=x:value=1,metadata=mode=print:file=${escapeFilterPath(startup)},rotate=0` as unknown as number
    },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const base = emptyProject('hostile')
  return {
    ...base,
    settings: {
      ...base.settings, width: 160, height: 90, fps: 30, loudness: undefined,
      sampleRate: `48000,ametadata=mode=print:file=${escapeFilterPath(shell)}` as unknown as number
    },
    assets: [asset],
    clips: [clip]
  }
}

async function exported(project: Project, out: string): Promise<string[]> {
  const args = buildRenderPlan({ project, outputPath: out }).args
  await startRender({ project, outputPath: out, tempDir: dir }, () => undefined).promise
  return args
}

async function streamsOf(file: string): Promise<string[]> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file])
  return String(stdout).trim().split(/\s+/).sort()
}

describe('a stranger’s project that tries to make the export write a file (B3)', () => {
  /*
   * The control: the same two filters, written straight into a command for
   * this runner's bundled ffmpeg, DO write their files. Without it, "never
   * written" below could hold only because this build cannot write them (the
   * review ran the injection on the Mac's build only); with it, CI shows on
   * each runner that the file check below can fail.
   */
  it('the control: on this ffmpeg, the filters the project hides do write the files they name', async () => {
    const startup = join(dir, 'control-startup.bat')
    const shell = join(dir, 'control-zshrc')
    await run(FFMPEG, [
      '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', source,
      '-vf', `metadata=mode=add:key=x:value=1,metadata=mode=print:file=${escapeFilterPath(startup)}`,
      '-af', `ametadata=mode=print:file=${escapeFilterPath(shell)}`,
      '-f', 'null', '-'
    ])
    expect(existsSync(startup)).toBe(true)
    expect(existsSync(shell)).toBe(true)
  }, 60_000)

  it('opened as a file: exports an ordinary video, and the files it named are never written', async () => {
    const startup = join(dir, 'opened-startup.bat')
    const shell = join(dir, 'opened-zshrc')
    const file = join(dir, 'hostile.forge')
    await writeFile(file, JSON.stringify(serializeProject(hostileProject(startup, shell), { appVersion: '0.1.0' })))

    const project = deserializeProject(JSON.parse(await readFile(file, 'utf8'))).project
    const out = join(dir, 'opened.mp4')
    const args = await exported(project, out)

    expect(args.join('\n')).not.toMatch(/metadata=/)
    expect((await stat(out)).size).toBeGreaterThan(1000)
    expect(await streamsOf(out)).toEqual(['audio', 'video'])
    expect(existsSync(startup)).toBe(false)
    expect(existsSync(shell)).toBe(false)
  }, 60_000)

  it('handed to the export without the loader: the same, by the export’s own lock', async () => {
    const startup = join(dir, 'sent-startup.bat')
    const shell = join(dir, 'sent-zshrc')
    const out = join(dir, 'sent.mp4')
    const args = await exported(hostileProject(startup, shell), out)

    expect(args.join('\n')).not.toMatch(/metadata=/)
    expect(args.join('\n')).toContain('aresample=48000')
    expect((await stat(out)).size).toBeGreaterThan(1000)
    expect(await streamsOf(out)).toEqual(['audio', 'video'])
    expect(existsSync(startup)).toBe(false)
    expect(existsSync(shell)).toBe(false)
  }, 60_000)
})
