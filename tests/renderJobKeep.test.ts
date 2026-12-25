import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { rename as fsRename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Job } from '@shared/types'

/*
 * An export replaces the chosen file only when it ended well (Round 2 item 3).
 *
 * ffmpeg's `-y` truncated the chosen file the moment the export started, and
 * a failure or a cancel then removed it: replacing Final.mp4 and cancelling
 * left neither the old Final.mp4 nor a new one. Now ffmpeg writes a temporary
 * beside it, moved over the chosen name at the end; when the chosen file
 * cannot be replaced (on Windows, open in a player), the finished export is
 * kept beside it as "Final (new).mp4" and the job names that file.
 */

const spawned = vi.hoisted(() => ({
  calls: [] as { args: string[]; outputPath: string | null; cwd?: string }[],
  outcome: 'ok' as 'ok' | 'fail'
}))

vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (options: { args: string[]; outputPath: string | null; cwd?: string }) => {
      spawned.calls.push({ args: options.args, outputPath: options.outputPath, cwd: options.cwd })
      const out = options.args[options.args.length - 1]
      // ffmpeg's `-y`: whatever it was handed is written from the start.
      write(out, spawned.outcome === 'ok' ? 'NEW EXPORT' : 'HALF')
      const promise = spawned.outcome === 'ok' ? Promise.resolve() : Promise.reject(new Error('ffmpeg exited with code 1'))
      return { promise, cancel: () => undefined }
    }
  }
})

const temp = mkdtempSync(join(tmpdir(), 'forge-keep-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

function project(): Project {
  const asset: MediaAsset = {
    id: 'v', path: '/media/a.mp4', name: 'a.mp4', kind: 'video',
    durationFrames: 300, width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: true, size: 0
  }
  const clip: Clip = {
    id: 'a', assetId: 'v', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  // Loudness off, so the export is the job's one ffmpeg: the runs that measure the mix are tests/mixLoudness.test.ts's.
  return { ...emptyProject(), settings: { ...emptyProject().settings, loudness: undefined }, assets: [asset], clips: [clip] }
}

/** A fresh folder of its own for one case. */
function folder(name: string): string {
  return mkdtempSync(join(temp, `${name}-`))
}

describe('the temporary name', () => {
  it('is the chosen name, a token and .part, in the same folder', async () => {
    const { partialOutputPath } = await import('../src/main/render/renderJob')
    const part = partialOutputPath('/Users/me/Movies/Final.mp4', 'darwin')!
    expect(basename(part)).toMatch(/^Final\.mp4\.[0-9a-f]{8}\.part$/)
    expect(part.startsWith('/Users/me/Movies/Final.mp4.')).toBe(true)
    expect(partialOutputPath('/a/Final.mp4', 'darwin')).not.toBe(partialOutputPath('/a/Final.mp4', 'darwin'))
    // Legal on Windows: nothing illegal, no trailing dot or space (asserted on the name, never the path).
    expect(basename(partialOutputPath('C:\\Users\\me\\Final.mp4', 'win32', 'ab12cd34')!.replace(/\\/g, '/'))).toBe('Final.mp4.ab12cd34.part')
  })

  it('on Windows, a temporary past 259 characters is not made: the export goes to the chosen name as it always did', async () => {
    const { partialOutputPath } = await import('../src/main/render/renderJob')
    // In a folder, so the name of its own stays under 255 and only the whole path's length is in question.
    const fits = `C:\\${'d'.repeat(100)}\\${'a'.repeat(259 - 'C:\\'.length - 101 - '.ab12cd34.part'.length)}`
    expect(partialOutputPath(fits, 'win32', 'ab12cd34')).toHaveLength(259)
    expect(partialOutputPath(`${fits}x`, 'win32', 'ab12cd34')).toBeNull()
    // Elsewhere the limit is not the 2018 build's.
    expect(partialOutputPath(`/${'d'.repeat(200)}/${'d'.repeat(200)}/Final.mp4`, 'darwin', 'ab12cd34')).not.toBeNull()
  })

  it('a temporary whose own name would pass 255 characters is not made, on any system: the export goes to the chosen name as today', async () => {
    const { partialOutputPath } = await import('../src/main/render/renderJob')
    const tail = '.ab12cd34.part'.length
    const fits = `${'a'.repeat(255 - tail - 4)}.mp4`
    for (const [dir, platform] of [['/Users/me/Movies/', 'darwin'], ['C:\\', 'win32']] as const) {
      const part = partialOutputPath(`${dir}${fits}`, platform, 'ab12cd34')!
      expect(basename(part.replace(/\\/g, '/'))).toHaveLength(255)
      expect(partialOutputPath(`${dir}b${fits}`, platform, 'ab12cd34'), platform).toBeNull()
    }
  })
})

describe('keeping the finished file', () => {
  const busy = (): Promise<void> => Promise.reject(Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }))

  it('moves it over the chosen name', async () => {
    const { keepRender } = await import('../src/main/render/renderJob')
    const dir = folder('over')
    writeFileSync(join(dir, 'Final.mp4'), 'OLD')
    writeFileSync(join(dir, 'Final.mp4.ab12cd34.part'), 'NEW')
    expect(await keepRender(join(dir, 'Final.mp4.ab12cd34.part'), join(dir, 'Final.mp4'))).toBe(join(dir, 'Final.mp4'))
    expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('NEW')
    expect(readdirSync(dir)).toEqual(['Final.mp4'])
  })

  it('when the chosen file cannot be replaced, keeps it beside it as "Name (new).ext", the old file untouched, after about a second on Windows', async () => {
    const { keepRender } = await import('../src/main/render/renderJob')
    const dir = folder('held')
    const chosen = join(dir, 'Final.mp4')
    const part = join(dir, 'Final.mp4.ab12cd34.part')
    writeFileSync(chosen, 'OLD')
    writeFileSync(part, 'NEW')
    const tried: string[] = []
    const waits: number[] = []
    const kept = await keepRender(part, chosen, {
      platform: 'win32',
      sleep: async (ms) => void waits.push(ms),
      rename: (from, to) => {
        tried.push(basename(to))
        return to === chosen ? busy() : fsRename(from, to)
      }
    })
    expect(basename(kept)).toBe('Final (new).mp4')
    expect(readFileSync(chosen, 'utf8'), 'the held file is untouched').toBe('OLD')
    expect(readFileSync(kept, 'utf8')).toBe('NEW')
    expect(existsSync(part)).toBe(false)
    expect(tried.filter((t) => t === 'Final.mp4')).toHaveLength(5)
    expect(waits.reduce((a, b) => a + b, 0), 'about a second, not the downloads’ nine').toBeLessThan(1_000)
  })

  it('when the finished file itself is held (a scanner reading it), the sibling move waits as long as the downloads’ before giving up', async () => {
    const { keepRender } = await import('../src/main/render/renderJob')
    const dir = folder('scanned')
    const chosen = join(dir, 'Final.mp4')
    const part = join(dir, 'Final.mp4.ab12cd34.part')
    writeFileSync(chosen, 'OLD')
    writeFileSync(part, 'NEW')
    // Every move of the temporary is refused for its first twelve tries: five over the chosen name, then seven toward the sibling.
    let refusals = 12
    const kept = await keepRender(part, chosen, {
      platform: 'win32',
      sleep: async () => undefined,
      rename: (from, to) => (refusals-- > 0 ? busy() : fsRename(from, to))
    })
    expect(basename(kept)).toBe('Final (new).mp4')
    expect(readFileSync(kept, 'utf8')).toBe('NEW')
    expect(readFileSync(chosen, 'utf8')).toBe('OLD')
    expect(existsSync(part)).toBe(false)
  })

  it('takes the next free sibling, and a name with no extension', async () => {
    const { freeSibling } = await import('../src/main/render/renderJob')
    const dir = folder('siblings')
    writeFileSync(join(dir, 'Final (new).mp4'), 'x')
    writeFileSync(join(dir, 'Final (new 2).mp4'), 'x')
    expect(basename(await freeSibling(join(dir, 'Final.mp4')))).toBe('Final (new 3).mp4')
    expect(basename(await freeSibling(join(dir, 'Reel')))).toBe('Reel (new)')
  })

  it('when even the sibling cannot be written, fails with the move’s own error, the temporary and the old file left as they are', async () => {
    const { keepRender } = await import('../src/main/render/renderJob')
    const dir = folder('stuck')
    const chosen = join(dir, 'Final.mp4')
    const part = join(dir, 'Final.mp4.ab12cd34.part')
    writeFileSync(chosen, 'OLD')
    writeFileSync(part, 'NEW')
    const refused = await keepRender(part, chosen, { platform: 'darwin', rename: () => busy() }).then(
      () => null,
      (e: unknown) => e
    )
    expect((refused as { code?: string }).code).toBe('EPERM')
    expect(readFileSync(chosen, 'utf8')).toBe('OLD')
    expect(readFileSync(part, 'utf8')).toBe('NEW')
  })
})

describe('the export job', () => {
  beforeEach(() => {
    spawned.calls.length = 0
    spawned.outcome = 'ok'
  })

  async function exportTo(chosen: string, cancelAtOnce = false): Promise<{ result: unknown; err: unknown }> {
    const { startRender } = await import('../src/main/render/renderJob')
    const handle = startRender({ project: project(), outputPath: chosen, tempDir: temp }, () => undefined)
    // ffmpeg's promise is already settled; this lands after it ended and before the move.
    if (cancelAtOnce) handle.cancel()
    return handle.promise.then(
      (result) => ({ result, err: null }),
      (err: unknown) => ({ result: null, err })
    )
  }

  it('hands ffmpeg the temporary, never the chosen name, and moves it over the chosen name when done', async () => {
    const dir = folder('job-done')
    const chosen = join(dir, 'Final.mp4')
    writeFileSync(chosen, 'OLD')
    const said = await exportTo(chosen)
    expect(said.err).toBeNull()
    expect(said.result, 'the chosen name: nothing for the queue to change').toBeUndefined()
    const [call] = spawned.calls
    expect(basename(call.outputPath!)).toMatch(/^Final\.mp4\.[0-9a-f]{8}\.part$/)
    expect(call.args[call.args.length - 1]).toBe(call.outputPath)
    expect(call.args.filter((a) => a === chosen), 'the chosen name is nowhere in the argv').toEqual([])
    expect(readFileSync(chosen, 'utf8')).toBe('NEW EXPORT')
    expect(readdirSync(dir)).toEqual(['Final.mp4'])
  })

  it('a failure leaves the chosen file as it was', async () => {
    const dir = folder('job-failed')
    const chosen = join(dir, 'Final.mp4')
    writeFileSync(chosen, 'OLD')
    spawned.outcome = 'fail'
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const said = await exportTo(chosen)
      expect(said.err).toBeInstanceOf(Error)
    } finally {
      quiet.mockRestore()
    }
    expect(readFileSync(chosen, 'utf8')).toBe('OLD')
  })

  it('a cancel that lands after ffmpeg ended and before the move: cancelled, the temporary gone, the chosen file as it was', async () => {
    const dir = folder('job-late-cancel')
    const chosen = join(dir, 'Final.mp4')
    writeFileSync(chosen, 'OLD')
    const said = await exportTo(chosen, true)
    expect((said.err as Error)?.name).toBe('CancelledError')
    expect(readFileSync(chosen, 'utf8')).toBe('OLD')
    expect(readdirSync(dir)).toEqual(['Final.mp4'])
  })

  it('the queue takes the kept file as the job’s output and shown name', async () => {
    const { JobQueue } = await import('../src/main/queue')
    const queue = new JobQueue(() => ({ promise: Promise.resolve({ output: '/o/Final (new).mp4' }), cancel: () => undefined }), 1)
    const job = queue.add({ presetId: 'render', input: 'p', inputName: 'Final.mp4', output: '/o/Final.mp4', params: {} })
    for (let i = 0; i < 50 && queue.list()[0].status !== 'done'; i++) await new Promise((r) => setTimeout(r, 5))
    const done = queue.list().find((j) => j.id === job.id)!
    expect(done.status).toBe('done')
    expect(done.output).toBe('/o/Final (new).mp4')
    expect(done.inputName).toBe('Final (new).mp4')
    // A job that wrote its own name keeps it.
    const plain = new JobQueue(() => ({ promise: Promise.resolve(), cancel: () => undefined }), 1)
    const same = plain.add({ presetId: 'render', input: 'p', inputName: 'A.mp4', output: '/o/A.mp4', params: {} })
    for (let i = 0; i < 50 && plain.list()[0].status !== 'done'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(plain.list().find((j) => j.id === same.id)!.output).toBe('/o/A.mp4')
  })
})

describe('where the render runs', () => {
  it('from the steady folder only when a clip is steadied by vidstab', async () => {
    const { renderCwd } = await import('../src/main/render/renderJob')
    expect(renderCwd({ a: { kind: 'vidstab', transforms: '/s/x.trf' } }, '/s')).toBe('/s')
    expect(renderCwd({ a: { kind: 'deshake' }, b: { kind: 'vidstab', transforms: '/s/y.trf' } }, '/s')).toBe('/s')
    expect(renderCwd({ a: { kind: 'deshake' } }, '/s')).toBeUndefined()
    expect(renderCwd(undefined, '/s')).toBeUndefined()
    expect(renderCwd({ a: { kind: 'vidstab', transforms: '/s/x.trf' } }, undefined)).toBeUndefined()
  })
})

describe('a second export under a name already being written', () => {
  const job = (output: string, status: Job['status'], presetId = 'render'): Job => ({
    id: output, presetId, input: 'p', inputName: basename(output), output, params: {},
    status, progress: 0, speed: null, error: null, startedAt: null, finishedAt: null
  })

  it('is refused while that export is queued or running, by case too on Windows and the Mac', async () => {
    const { outputInUse } = await import('../src/main/render/renderJob')
    const running = [job('/o/Final.mp4', 'running')]
    expect(outputInUse('/o/Final.mp4', running, 'darwin')).toBe(true)
    expect(outputInUse('/o/final.MP4', running, 'darwin')).toBe(true)
    expect(outputInUse('/o/final.MP4', running, 'linux')).toBe(false)
    expect(outputInUse('/o/Final.mp4', [job('/o/Final.mp4', 'queued')], 'linux')).toBe(true)
    expect(outputInUse('c:/o/final.mp4', [job('C:\\o\\Final.mp4', 'running')], 'win32')).toBe(true)
    expect(outputInUse('/o/Other.mp4', running, 'darwin')).toBe(false)
  })

  it('but not once it ended, nor for another kind of job', async () => {
    const { outputInUse } = await import('../src/main/render/renderJob')
    for (const status of ['done', 'failed', 'cancelled'] as const) expect(outputInUse('/o/Final.mp4', [job('/o/Final.mp4', status)], 'darwin'), status).toBe(false)
    expect(outputInUse('/o/Final.mp4', [job('/o/Final.mp4', 'running', 'download')], 'darwin')).toBe(false)
  })

  it('render:start asks it right before queueing, and refuses a path that is not a file of this computer first', async () => {
    const ipc = readFileSync(join(__dirname, '..', 'src/main/ipc.ts'), 'utf8')
    const start = ipc.slice(ipc.indexOf("ipcMain.handle('render:start'"), ipc.indexOf("ipcMain.handle('render:encoders'"))
    expect([...start.matchAll(/isLocalAbsolutePath\(request\.outputPath\)/g)]).toHaveLength(1)
    expect(start.indexOf('if (!isLocalAbsolutePath(request.outputPath)) throw new Error(NOT_A_LOCAL_FILE)')).toBeLessThan(start.indexOf('captionsForExport('))
    expect([...start.matchAll(/outputInUse\(request\.outputPath, queue\.list\(\)\)/g)]).toHaveLength(1)
    // Nothing awaited between the question and the queueing.
    const between = start.slice(start.indexOf('if (outputInUse('), start.indexOf('return queue.add('))
    expect(between).toContain('throw new Error(PLAIN_EXPORT_NAME_IN_USE)')
    expect(between.replace(/if \(outputInUse[\s\S]*?\n {4}\}\n/, '')).not.toContain('await')
  })
})

describe('with the steady folder as the working directory, nothing else in the render is relative', () => {
  it('lists every path the plan hands ffmpeg: all absolute but the steady transform’s bare name', async () => {
    const { buildRenderPlan } = await import('@shared/render/plan')
    const { isLocalAbsolutePath } = await import('@shared/localPath')
    const base = project()
    const video = base.assets[0]
    const still: MediaAsset = { ...video, id: 'p', path: '/media/photo.gif', name: 'photo.gif', kind: 'image', hasAudio: false }
    const sound: MediaAsset = { ...video, id: 'm', path: '/media/song.m4a', name: 'song.m4a', kind: 'audio', hasVideo: false }
    const clips: Clip[] = [
      { ...base.clips[0], steady: true, color: { brightness: 0, contrast: 1, saturation: 1, lut: { file: '/looks/warm.cube', intensity: 1 } } },
      { ...base.clips[0], id: 'b', assetId: 'p', start: 60 },
      { ...base.clips[0], id: 'c', assetId: 'm', trackId: 'a1', start: 0 }
    ]
    const p: Project = { ...base, assets: [video, still, sound], clips }
    const plan = buildRenderPlan({
      project: p,
      outputPath: '/Movies/Final.mp4.ab12cd34.part',
      steady: { a: { kind: 'vidstab', transforms: '/userData/steady/0123456789abcdef01234567.trf' } },
      subtitlesPath: '/userData/tmp/captions-x.ass',
      fontsDir: '/userData/fonts',
      captionOverlay: { listPath: '/userData/caption-bake/list.txt', y: 0, height: 100 }
    }).args
    const inputs = plan.flatMap((a, k) => (plan[k - 1] === '-i' ? [a] : []))
    expect(inputs.length, 'the inputs: footage, the GIF, the song, the caption list').toBeGreaterThanOrEqual(4)
    for (const input of inputs) expect(isLocalAbsolutePath(input), input).toBe(true)
    expect(plan[plan.length - 1]).toBe('/Movies/Final.mp4.ab12cd34.part')
    const graph = plan[plan.indexOf('-filter_complex') + 1]
    // Every file a filter opens: ass's file and fonts, the look's cube, and the transform.
    const named = [...graph.matchAll(/\b(filename|fontsdir|file|input)=([^:,;[\]]+)/g)].map((m) => [m[1], m[2]] as const)
    expect(named.map(([k]) => k).sort()).toEqual(['file', 'filename', 'fontsdir', 'input'])
    for (const [key, value] of named) {
      if (key === 'input') expect(value, 'the transform, by its bare name').toBe('0123456789abcdef01234567.trf')
      else expect(isLocalAbsolutePath(value), `${key}=${value}`).toBe(true)
    }
  })
})
