import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, access, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { JobQueue } from '../../src/main/queue'
import { startRender } from '../../src/main/render/renderJob'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Job } from '@shared/types'
import { ciWarning } from './helperDiag'

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path

let dir = ''
let source = ''

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-queue-'))
  source = join(dir, 'src.mp4')
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=20',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', source
  ])
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

function project(durationFrames: number): Project {
  const asset: MediaAsset = {
    id: 'a1', path: source, name: 'src.mp4', kind: 'video',
    durationFrames: 600, width: 1280, height: 720, fps: 30,
    hasVideo: true, hasAudio: true, size: 0
  }
  const clip: Clip = {
    id: 'c1', assetId: 'a1', trackId: 'v1', start: 0, duration: durationFrames, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  return { ...emptyProject(), assets: [asset], clips: [clip] }
}

function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false)
}

/** Resolve once the named job reaches a terminal state. */
function waitForStatus(queue: JobQueue, id: string, statuses: Job['status'][]): Promise<Job> {
  return new Promise((resolve) => {
    const check = (jobs: Job[]): void => {
      const job = jobs.find((j) => j.id === id)
      if (job && statuses.includes(job.status)) {
        queue.off('changed', check)
        resolve(job)
      }
    }
    queue.on('changed', check)
    check(queue.list())
  })
}

describe('render through the job queue', () => {
  it('reports advancing progress and completes', async () => {
    const out = join(dir, 'done.mp4')
    const seen: number[] = []

    const queue = new JobQueue((job, onProgress) =>
      startRender(
        { project: project(120), outputPath: job.output, crf: 28, preset: 'veryfast' },
        (progress, speed) => {
          seen.push(progress)
          onProgress(progress, speed)
        }
      )
    , 1)

    const job = queue.add({
      presetId: 'render', input: source, inputName: 'src.mp4', output: out, params: {}
    })

    const finished = await waitForStatus(queue, job.id, ['done', 'failed'])

    expect(finished.status).toBe('done')
    expect(finished.error).toBeNull()
    expect(finished.progress).toBe(1)
    expect(await exists(out)).toBe(true)

    // Progress must actually move, and never go backwards.
    expect(seen.length).toBeGreaterThan(0)
    expect(Math.max(...seen)).toBe(1)
    const sorted = [...seen].sort((a, b) => a - b)
    expect(seen).toEqual(sorted)
  }, 180_000)

  it('cancels mid-render and removes the half-written file', async () => {
    const out = join(dir, 'cancelled.mp4')

    const queue = new JobQueue((job, onProgress) =>
      startRender(
        // Long + slow preset so there is real work to interrupt.
        { project: project(600), outputPath: job.output, crf: 18, preset: 'veryslow' },
        onProgress
      )
    , 1)

    const job = queue.add({
      presetId: 'render', input: source, inputName: 'src.mp4', output: out, params: {}
    })

    // Wait until ffmpeg is genuinely running before cancelling.
    await waitForStatus(queue, job.id, ['running'])
    await new Promise((r) => setTimeout(r, 700))
    queue.cancel(job.id)

    const finished = await waitForStatus(queue, job.id, ['cancelled', 'done', 'failed'])

    expect(finished.status).toBe('cancelled')
    expect(finished.error).toBeNull()
    // A truncated render must never be left behind looking like a success.
    expect(await exists(out)).toBe(false)
  }, 180_000)

  it('runs queued jobs to completion at concurrency 1', async () => {
    const outs = [join(dir, 'q1.mp4'), join(dir, 'q2.mp4')]

    const queue = new JobQueue((job, onProgress) =>
      startRender(
        { project: project(60), outputPath: job.output, crf: 30, preset: 'ultrafast' },
        onProgress
      )
    , 1)

    const jobs = outs.map((out) =>
      queue.add({ presetId: 'render', input: source, inputName: 'src.mp4', output: out, params: {} })
    )

    const results = await Promise.all(jobs.map((j) => waitForStatus(queue, j.id, ['done', 'failed'])))

    expect(results.map((r) => r.status)).toEqual(['done', 'done'])
    expect(await exists(outs[0])).toBe(true)
    expect(await exists(outs[1])).toBe(true)
  }, 180_000)

  /*
   * Replacing a file that is already there (Round 2 item 3). ffmpeg's `-y`
   * used to truncate the chosen file at the start, and a cancel or a failure
   * then removed it: neither the old export nor a new one was left. ffmpeg
   * writes a temporary beside it now, moved over the chosen name only at the
   * end. Each case has a folder of its own, and reads the whole folder after.
   */
  const OLD = Buffer.from('the export that was already there')

  async function caseFolder(name: string): Promise<string> {
    const folder = join(dir, name)
    await mkdir(folder, { recursive: true })
    return folder
  }

  function exportOver(out: string, p: Project, preset: string): { queue: JobQueue; job: Job } {
    const queue = new JobQueue((job, onProgress) => startRender({ project: p, outputPath: job.output, crf: 18, preset, tempDir: dir }, onProgress), 1)
    const job = queue.add({ presetId: 'render', input: source, inputName: basename(out), output: out, params: {} })
    return { queue, job }
  }

  it('a cancel while replacing a file leaves the old file as it was, and nothing else in the folder', async () => {
    const folder = await caseFolder('replace-cancel')
    const out = join(folder, 'Final.mp4')
    await writeFile(out, OLD)
    const { queue, job } = exportOver(out, project(600), 'veryslow')
    await waitForStatus(queue, job.id, ['running'])
    // The temporary is being written beside it, under its own name. Waited for, not timed: a loaded runner opens its output late.
    const partThere = async (): Promise<boolean> => (await readdir(folder)).some((f) => /^Final\.mp4\.[0-9a-f]{8}\.part$/.test(f))
    for (let waited = 0; waited < 20_000 && !(await partThere()); waited += 100) await new Promise((r) => setTimeout(r, 100))
    expect(await partThere()).toBe(true)
    queue.cancel(job.id)
    const finished = await waitForStatus(queue, job.id, ['cancelled', 'done', 'failed'])
    expect(finished.status).toBe('cancelled')
    expect((await readFile(out)).equals(OLD), 'the old file, byte for byte').toBe(true)
    expect(await readdir(folder)).toEqual(['Final.mp4'])
  }, 180_000)

  it('a failure while replacing a file leaves the old file as it was, and nothing else in the folder', async () => {
    const folder = await caseFolder('replace-fail')
    const out = join(folder, 'Final.mp4')
    await writeFile(out, OLD)
    const broken = project(60)
    broken.assets[0] = { ...broken.assets[0], path: join(folder, 'gone.mp4') }
    const { queue, job } = exportOver(out, broken, 'ultrafast')
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const finished = await waitForStatus(queue, job.id, ['cancelled', 'done', 'failed'])
      expect(finished.status).toBe('failed')
    } finally {
      quiet.mockRestore()
    }
    expect((await readFile(out)).equals(OLD)).toBe(true)
    expect(await readdir(folder)).toEqual(['Final.mp4'])
  }, 180_000)

  it('a finished export replaces the old file, and leaves no temporary', async () => {
    const folder = await caseFolder('replace-done')
    const out = join(folder, 'Final.mp4')
    await writeFile(out, OLD)
    const { queue, job } = exportOver(out, project(30), 'ultrafast')
    const finished = await waitForStatus(queue, job.id, ['cancelled', 'done', 'failed'])
    expect(finished.status).toBe('done')
    expect(finished.output).toBe(out)
    const made = await readFile(out)
    expect(made.equals(OLD)).toBe(false)
    expect(made.subarray(4, 8).toString('latin1'), 'an MP4 (ftyp first)').toBe('ftyp')
    expect(await readdir(folder)).toEqual(['Final.mp4'])
  }, 180_000)

  /*
   * Windows only: a file another app holds open with no sharing cannot be
   * replaced. The export is kept beside it as "Final (new).mp4", the held
   * file is unchanged, and the job names the new file. A hidden PowerShell
   * holds it, as a player would; the code the rename gets is noted for the
   * record (ciWarning: a reading, not an assertion), since only this runner
   * can say it.
   */
  it.runIf(process.platform === 'win32')('a file held open by another app is left as it is, and the export is kept beside it (Windows)', async () => {
    const folder = await caseFolder('replace-held')
    const out = join(folder, 'Final.mp4')
    await writeFile(out, OLD)
    const holder = spawn(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${out.replace(/'/g, "''")}', 'Open', 'Read', 'None'); Write-Output held; Start-Sleep -Seconds 120`],
      { windowsHide: true }
    )
    try {
      await new Promise<void>((resolve, reject) => {
        holder.stdout.on('data', (d: Buffer) => { if (String(d).includes('held')) resolve() })
        holder.on('error', reject)
        holder.on('exit', () => reject(new Error('the holder ended before it held the file')))
      })
      const { queue, job } = exportOver(out, project(30), 'ultrafast')
      const finished = await waitForStatus(queue, job.id, ['cancelled', 'done', 'failed'])
      expect(finished.status, finished.error ?? '').toBe('done')
      expect(basename(finished.output)).toBe('Final (new).mp4')
      expect(finished.inputName).toBe('Final (new).mp4')
      // What the move met: one plain rename onto the held file, its code for the record.
      const probe = join(folder, 'probe.bin')
      await writeFile(probe, 'x')
      const code = await rename(probe, out).then(() => 'none, it replaced the held file', (e: NodeJS.ErrnoException) => e.code ?? 'no code')
      ciWarning('queue: export-held-file-rename', `rename onto a file held with no sharing on ${process.platform}: ${code}`)
      await rm(probe, { force: true })
    } finally {
      holder.kill()
    }
    await new Promise((r) => setTimeout(r, 500))
    expect((await readFile(out)).equals(OLD), 'the held file is unchanged').toBe(true)
    expect((await readdir(folder)).sort()).toEqual(['Final (new).mp4', 'Final.mp4'])
  }, 180_000)
})
