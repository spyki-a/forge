import { afterAll, beforeAll, expect, it } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { HALF_PARTIAL, MODEL_PARTIAL } from '../../src/main/cacheSweep'
import { SidecarClient } from '../../src/main/sidecar/client'
import { createSplit, type Split } from '../../src/main/split'
import { SPLIT_GET_AGAIN, SPLIT_NOT_FETCHED, type SplitProgress } from '@shared/splitModel'
import { FFMPEG, outputDir, run, writeNote } from './output'
import { alive, attachHelperLog, type HelperLog } from './helperDiag'
import { SIDECAR_DIR, VENV_PYTHON, describeWithVenv, launchFor } from './venv'

/*
 * Main's split job (src/main/split.ts, what ipc.ts registers on `split:*`)
 * through the real AI helper and its real worker, to two files.
 *
 * FORGE_SPLIT_WORKER_FAKE=left stands in for the network and calls the LEFT
 * side of a sound its music, so each half is known by which side it holds. What
 * the halves are, sample by sample, is tests/integration/splitVocals.int.test.ts;
 * the job's own rules, with a helper answered by hand, are tests/splitIpc.test.ts.
 */

/** No fetch from here ever leaves this computer: this file's helpers are started with it, and vitest gives each file its own process. */
for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) process.env[name] = 'http://127.0.0.1:9'
delete process.env.NO_PROXY
delete process.env.no_proxy

const FAKE = 'FORGE_SPLIT_WORKER_FAKE'
const RATE = 44_100
const NAME = 'Bride & Gröom ಕನ್ನಡ'
const ABSENT = { present: false, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }

interface Job {
  split: Split
  client: SidecarClient
  log: HelperLog
  stems: string
  seen: SplitProgress[]
  /** Called with each progress, before anything else hears of it. */
  onProgress: ((update: SplitProgress) => void) | null
}

const jobs: Job[] = []
let dir = ''
let song = ''
let long = ''

/** The model's place in a models folder, asked of the helper itself. */
async function modelPath(models: string): Promise<string> {
  const { stdout } = await run(VENV_PYTHON, ['-c', 'from forge_sidecar.capabilities import separate; print(separate.model_path())'], {
    cwd: SIDECAR_DIR,
    env: { ...process.env, FORGE_MODELS_DIR: models, PYTHONIOENCODING: 'utf-8' },
    windowsHide: true
  })
  return stdout.trim()
}

/** The job over a helper and a userData of its own. `model`: a file is where the model belongs, which only the stand-in never opens. */
async function job(name: string, o: { fake?: string; model: boolean }): Promise<Job> {
  const userData = join(dir, name)
  const models = join(userData, 'models')
  await mkdir(models, { recursive: true })
  if (o.model) {
    const at = await modelPath(models)
    await mkdir(dirname(at), { recursive: true })
    await writeFile(at, 'not the model')
  }
  if (o.fake) process.env[FAKE] = o.fake
  else delete process.env[FAKE]
  const client = new SidecarClient({ cwd: SIDECAR_DIR, launch: launchFor(VENV_PYTHON, { modelsDir: models, cacheDir: join(userData, 'helper-cache') }), maxRestarts: 0 })
  const made: Job = {
    client,
    log: attachHelperLog(client, `split-job-${name}`),
    stems: join(userData, 'stems'),
    seen: [],
    onProgress: null,
    split: createSplit({
      sidecar: () => client,
      userData,
      ffmpeg: FFMPEG,
      onProgress: (update) => {
        made.seen.push(update)
        made.onProgress?.(update)
      }
    })
  }
  jobs.push(made)
  await client.start()
  return made
}

const workers = (j: Job): number[] => j.log.lines.flatMap((line) => [...line.matchAll(/separate: worker (\d+) started/g)].map((m) => Number(m[1])))
const parts = (j: Job): string[] => readdirSync(j.stems).filter((name) => name.endsWith('.part'))

async function until(test: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
  return test()
}

/** The loudest sample on each side of a half. */
function peaks(path: string): [number, number] {
  const raw = readFileSync(path)
  const top: [number, number] = [0, 0]
  for (let at = 44; at + 3 < raw.length; at += 4) for (const side of [0, 1]) top[side] = Math.max(top[side], Math.abs(raw.readInt16LE(at + 2 * side)))
  return top
}

afterAll(async () => {
  for (const { client } of jobs) await client.stop()
})

describeWithVenv('main’s split job, the real helper with a stand-in for its network', () => {
  beforeAll(async () => {
    dir = await outputDir('split-job')
    song = join(dir, `${NAME} song.wav`)
    long = join(dir, `${NAME} long.wav`)
    const tones = (seconds: number): string => `aevalsrc='0.4*sin(2*PI*441*t)|0.2*sin(2*PI*2205*t)':s=${RATE}:d=${seconds},afade=t=in:d=0.3,afade=t=out:st=${seconds - 0.3}:d=0.3`
    const ff = (seconds: number, to: string): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', tones(seconds), '-c:a', 'pcm_s16le', to])
    await Promise.all([ff(12, song), ff(120, long)])
  })

  it('puts a voice and a music file in the app’s own stems folder, and the next press for the same stretch has them already', async () => {
    const j = await job('files', { fake: 'left', model: true })
    expect(await j.split.model({})).toEqual({ ...ABSENT, present: true })
    const press = { path: song, startMs: 0, endMs: 12_000 }
    const made = await j.split.run({ id: 'a', ...press })

    expect(made.id).toBe('a')
    for (const [part, file] of Object.entries({ vocals: made.vocals, music: made.music })) {
      expect(dirname(file.path)).toBe(j.stems)
      expect(basename(file.path)).toMatch(new RegExp(`^[0-9a-f]{16}\\.${part}\\.wav$`))
      expect(file.size).toBe((await stat(file.path)).size)
      expect(file.size).toBe(44 + 12 * RATE * 4)
    }
    // The left side is 0.4 loud and is the music; the right one 0.2, the voice.
    const [music, vocals] = [peaks(made.music.path), peaks(made.vocals.path)]
    expect(Math.abs(music[0] - 0.4 * 32768)).toBeLessThan(5)
    expect(Math.abs(vocals[1] - 0.2 * 32768)).toBeLessThan(5)
    expect([music[1] <= 2, vocals[0] <= 2]).toEqual([true, true])
    expect(j.seen[0]).toEqual({ id: 'a', stage: 'split', progress: 0 })
    expect(j.seen.at(-1)).toEqual({ id: 'a', stage: 'split', progress: 1 })
    expect(j.split.busy()).toBe(false)

    expect(await j.split.run({ id: 'b', ...press })).toEqual({ ...made, id: 'b' })
    expect(workers(j)).toHaveLength(1)
    // The same song at another moment of its life is another song.
    await writeFile(song, Buffer.concat([readFileSync(song), Buffer.alloc(4)]))
    const again = await j.split.run({ id: 'c', ...press })
    expect(again.music.path).not.toBe(made.music.path)
    expect(workers(j)).toHaveLength(2)
    await writeNote(dir, [
      'Main’s split job through the real AI helper, its network stood in: the LEFT side of a sound is its "music".',
      'files/stems/<hash>.music.wav holds the left tone (441 Hz) alone, <hash>.vocals.wav the right one (2205 Hz).'
    ])
  })

  it('a Stop half way ends the worker and its half-made files, and the next press runs', async () => {
    const j = await job('stop', { fake: 'left:300', model: true })
    let writing: string[] = []
    j.onProgress = ({ progress }) => {
      if (writing.length > 0 || !progress || progress < 0.1) return
      writing = parts(j)
      j.split.cancel({ id: 'a' })
    }
    await expect(j.split.run({ id: 'a', path: long, startMs: 0, endMs: 120_000 })).rejects.toThrow(/^Cancelled$/)
    expect(writing.length, 'nothing was being written, so its removal proves nothing').toBe(2)
    // What the launch sweep looks for is what the helper really writes.
    for (const name of writing) expect(name).toMatch(HALF_PARTIAL)
    const next = await j.split.run({ id: 'b', path: long, startMs: 0, endMs: 1_000 })
    const [worker] = workers(j)
    expect(await until(() => !alive(worker), 3_000), `worker ${worker}`).toBe(true)
    expect(await until(() => parts(j).length === 0, 2_000), parts(j).join(', ')).toBe(true)
    expect(readdirSync(j.stems).sort()).toEqual([next.music.path, next.vocals.path].map((path) => basename(path)).sort())
  })

  it('a quit half way leaves no worker, no helper and no half-made file once the helper has gone', async () => {
    const j = await job('quit', { fake: 'left:300', model: true })
    const running = j.split.run({ id: 'a', path: long, startMs: 0, endMs: 120_000 }).catch((err: Error) => err.message)
    expect(await until(() => (j.seen.at(-1)?.progress ?? 0) > 0.1, 30_000)).toBe(true)
    expect(parts(j)).toHaveLength(2)
    const pid = j.client.pid!
    // ipc.ts `stopRunningWork`, in its order.
    j.split.stop()
    await j.client.stop()
    expect([alive(pid), ...workers(j).map(alive)]).toEqual([false, false])
    expect(readdirSync(j.stems)).toEqual([])
    expect(await running).toBe('Cancelled')
  })

  it('with no model it says what to press, and a fetch that finds no network leaves nothing', async () => {
    const j = await job('no-model', { fake: 'left', model: false })
    expect(await j.split.model({})).toEqual(ABSENT)
    const press = { path: song, startMs: 0, endMs: 1_000 }
    await expect(j.split.run({ id: 'a', ...press })).rejects.toThrow(SPLIT_GET_AGAIN)
    await expect(j.split.model({ download: true, id: 'b' })).rejects.toThrow(SPLIT_NOT_FETCHED)
    expect(await j.split.model({})).toEqual(ABSENT)
    expect(existsSync(j.stems)).toBe(false)
    const at = await modelPath(join(dir, 'no-model', 'models'))
    expect(readdirSync(dirname(at))).toEqual([])
    // The other half of the launch sweep's shapes: the helper's own name for the file, as media.py writes it beside.
    expect([...readFileSync(join(SIDECAR_DIR, 'forge_sidecar', 'media.py'), 'utf8').matchAll(/partial = f"\{target\}\.\{os\.getpid\(\)\}-\{next\(_FETCHES\)\}\.part"/g)]).toHaveLength(1)
    expect(`${basename(at)}.4242-1.part`).toMatch(MODEL_PARTIAL)
  })

  it('a model that is not the model is taken away, and the person is told to press again', async () => {
    const j = await job('damaged', { model: true })
    expect((await j.split.model({})).present).toBe(true)
    await expect(j.split.run({ id: 'a', path: song, startMs: 0, endMs: 1_000 })).rejects.toThrow(SPLIT_GET_AGAIN)
    expect(await j.split.model({})).toEqual(ABSENT)
  })

  it('no line of any helper’s log names a media file', async () => {
    // Last: every press above has written what it writes.
    const lines = jobs.flatMap((j) => j.log.lines)
    expect(lines.filter((line) => line.includes('separate: worker')).length).toBeGreaterThan(8)
    expect(lines.filter((line) => /Bride|Gröom|song\.|long\./.test(line))).toEqual([])
    await Promise.all([song, long].map((path) => rm(path)))
  })
})
