import { afterAll, beforeAll, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { SidecarClient } from '../../src/main/sidecar/client'
import { RPC_ERRORS, SIDECAR_METHODS, type ModelStatus, type SplitParams, type SplitResult } from '@shared/sidecar/protocol'
import { FFMPEG, outputDir, run, writeNote } from './output'
import { alive, attachHelperLog, reportFileToCi, withDeadline, type HelperLog } from './helperDiag'
import { SIDECAR_DIR, VENV_PYTHON, describeWithVenv, launchFor } from './venv'

/*
 * audio.split through the real AI helper and its real worker
 * (sidecar/forge_sidecar/capabilities/separate.py, workers/mdx_split.py).
 *
 * The first suite needs no model: FORGE_SPLIT_WORKER_FAKE=left stands in for
 * the network and calls the LEFT side of a sound its music, so what belongs in
 * each file is known sample by sample. "The two add up" is asserted too, and
 * is not the proof: they would with the names swapped.
 *
 * The second is the real model, and runs when this names its file on disk:
 *
 *     FORGE_TEST_SPLIT_MODEL=<…>/UVR-MDX-NET-Inst_HQ_4.onnx npx vitest run tests/integration/splitVocals.int.test.ts
 *
 * No test here fetches it. The sounds are made here.
 */

const RATE = 44_100
/** Each window adds 251,590 samples (mdx_split.py): the joins a sound of 12 s has are here and at twice this. */
const STEP = 251_590
const MODEL: ModelStatus = { present: false, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }
const REAL_MODEL = process.env.FORGE_TEST_SPLIT_MODEL ?? ''
const FAKE = 'FORGE_SPLIT_WORKER_FAKE'

/** A person's own words, in every media file's name here: no line of the log and no error may hold them. */
const NAME = 'Bride & Gröom ಕನ್ನಡ'

/* ----------------------------------------------------------------- helpers */

const clients: SidecarClient[] = []
const logs = new Map<SidecarClient, HelperLog>()
const timings: string[] = []
reportFileToCi('splitVocals.int', () => timings)

/** No fetch from here ever leaves this computer, whatever a fault makes the helper ask for. */
const DEAD = 'http://127.0.0.1:9'
const NO_NETWORK = Object.fromEntries(['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].map((name) => [name, DEAD]))

/** A helper on `models`, with the stand-in only when asked: one set in the shell would reach the real model's suite. */
async function helper(models: string, fake?: string): Promise<SidecarClient> {
  const wanted: Record<string, string | undefined> = { ...NO_NETWORK, NO_PROXY: undefined, no_proxy: undefined, [FAKE]: fake }
  const saved = Object.fromEntries(Object.keys(wanted).map((name) => [name, process.env[name]]))
  const set = (env: Record<string, string | undefined>): void => {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  let started: Promise<unknown>
  set(wanted)
  let client: SidecarClient
  try {
    client = new SidecarClient({ cwd: SIDECAR_DIR, launch: launchFor(VENV_PYTHON, { modelsDir: models, cacheDir: join(models, 'cache') }), maxRestarts: 0 })
    clients.push(client)
    logs.set(client, attachHelperLog(client, `split-${clients.length}`))
    // Spawned before start()'s first await, so the variables are back before any other helper can take them.
    started = client.start()
  } finally {
    set(saved)
  }
  await started
  return client
}

/** A models folder with the model where the helper looks for it: its own `model_path`, asked. */
async function modelsWith(dir: string, model: string | null): Promise<string> {
  const { stdout } = await run(VENV_PYTHON, ['-c', 'from forge_sidecar.capabilities import separate; print(separate.model_path())'], {
    cwd: SIDECAR_DIR,
    env: { ...process.env, FORGE_MODELS_DIR: dir, PYTHONIOENCODING: 'utf-8' },
    windowsHide: true
  })
  const at = stdout.trim()
  await mkdir(dirname(at), { recursive: true })
  if (model) await copyFile(model, at)
  else await writeFile(at, 'a stand-in network never opens this')
  return dir
}

const ff = (...args: string[]): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args])

/** The two sides of a wav the helper wrote, and that it is what SplitResult says it is. */
function wav(path: string): { left: Int16Array; right: Int16Array; bytes: number } {
  const raw = readFileSync(path)
  expect([raw.toString('latin1', 0, 4), raw.toString('latin1', 8, 16), raw.toString('latin1', 36, 40)], path).toEqual(['RIFF', 'WAVEfmt ', 'data'])
  // PCM, two sides, 44.1 kHz, 16 bits, and a header that knows how long it is.
  expect([raw.readUInt16LE(20), raw.readUInt16LE(22), raw.readUInt32LE(24), raw.readUInt16LE(34), raw.readUInt32LE(40)], path).toEqual([1, 2, RATE, 16, raw.length - 44])
  return { ...sides(raw.subarray(44), (b, i) => b.readInt16LE(i), 2), bytes: raw.length }
}

function sides(raw: Buffer, read: (b: Buffer, i: number) => number, width: number): { left: Int16Array; right: Int16Array } {
  const n = Math.floor(raw.length / (2 * width))
  const left = new Int16Array(n)
  const right = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    left[i] = read(raw, 2 * i * width)
    right[i] = read(raw, (2 * i + 1) * width)
  }
  return { left, right }
}

/** A file's whole sound as ffmpeg gives it by itself, in 16 bits: what the halves are held against, none of the helper's own argv in it. */
async function sound(path: string): Promise<{ left: Int16Array; right: Int16Array }> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', path, '-vn', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], {
    encoding: 'buffer',
    maxBuffer: 1 << 28
  })
  const steps = (b: Buffer, i: number): number => Math.max(-32768, Math.min(32767, Math.round(b.readFloatLE(i) * 32768)))
  return sides(stdout as unknown as Buffer, steps, 4)
}

/** The furthest any sample of `a` is from `b`'s, `b` read from `offset` on and silent after its end. */
function apart(a: Int16Array, b: Int16Array | null, offset = 0): number {
  let worst = 0
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - (b && i + offset < b.length ? b[i + offset] : 0)))
  return worst
}

function sum(a: Int16Array, b: Int16Array): Int16Array {
  return a.map((x, i) => x + b[i])
}

/** Two tones, one a side, faded at both ends: a tone cut off is every pitch at once, and those under 17 Hz go to the music. */
const tones = (seconds: number): string =>
  `aevalsrc='0.4*sin(2*PI*441*t)|0.4*sin(2*PI*1470*t)':s=${RATE}:d=${seconds},afade=t=in:d=0.3,afade=t=out:st=${seconds - 0.3}:d=0.3`

/** The phase of a tone that rises from 300 Hz by 800 Hz a second, and the same for ffmpeg. */
const rising = (t: number): number => 2 * Math.PI * (300 * t + 400 * t * t)
const RISING = `aevalsrc='0.4*sin(2*PI*441*t)|0.4*sin(2*PI*(300*t+400*t*t))':s=${RATE}:d=2,afade=t=in:d=0.1`

async function until(test: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (test()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return test()
}

/** What a split says and does, held to the time its test has. */
function split(client: SidecarClient, params: SplitParams, options: { signal?: AbortSignal; onProgress?: (p: number | null, message?: string) => void } = {}, ms = 60_000): Promise<SplitResult> {
  return withDeadline(client.request<SplitResult>(SIDECAR_METHODS.split, params, options), ms, 'the split', () => logs.get(client)!.describe())
}

const workers = (client: SidecarClient): number[] =>
  logs.get(client)!.lines.flatMap((line) => [...line.matchAll(/separate: worker (\d+) started/g)].map((m) => Number(m[1])))

afterAll(async () => {
  for (const client of clients) client.stop()
})

/* ------------------------------------------------------------ the stand-in */

describeWithVenv('the voice splitter, with a stand-in for its network', () => {
  let dir: string
  let models: string
  let client: SidecarClient
  const notes: string[] = []
  const file = (name: string): string => join(dir, `${NAME} ${name}`)
  let n = 0
  const params = (path: string, startMs: number, endMs: number, over: Partial<SplitParams> = {}): SplitParams => ({
    path, ffmpeg: FFMPEG, outDir: join(dir, 'out'), key: `k${++n}`, startMs, endMs, ...over
  })

  beforeAll(async () => {
    dir = await outputDir('split-vocals')
    models = await modelsWith(join(dir, 'models'), null)
    client = await helper(models, 'left')
    await Promise.all([
      ff('-f', 'lavfi', '-i', tones(12), '-c:a', 'pcm_s16le', file('song.wav')),
      ff('-f', 'lavfi', '-i', tones(12), '-b:a', '192k', file('song.mp3')),
      ff('-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=30:d=3', '-itsoffset', '0.5', '-f', 'lavfi', '-i', RISING, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', file('late.mp4')),
      ff('-f', 'lavfi', '-i', `sine=frequency=441:sample_rate=${RATE}:duration=2,afade=t=in:d=0.3,afade=t=out:st=1.7:d=0.3`, '-ac', '1', '-c:a', 'pcm_s16le', file('mono.wav')),
      ff('-f', 'lavfi', '-i', `anullsrc=r=${RATE}:cl=stereo`, '-t', '7', '-c:a', 'pcm_s16le', file('silence.wav')),
      ff('-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=30:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file('mute.mp4')),
      ff('-f', 'lavfi', '-i', tones(120), '-b:a', '64k', file('long.mp3')),
      writeFile(file('broken.mp4'), 'not a video')
    ])
  }, 120_000)

  afterAll(async () => {
    if (!dir) return
    await writeNote(dir, [
      'The voice splitter through the real helper, its network stood in: the LEFT side of each sound is its "music".',
      'out/<hash>.music.wav holds the left tone (441 Hz) and nothing on the right; <hash>.vocals.wav the right one (1470 Hz).',
      '',
      ...notes
    ])
  })

  it('puts each half under its own name, sample for sample, across the windows’ joins', async () => {
    const path = file('song.wav')
    const seen: [number | null, string | undefined][] = []
    const asked = params(path, 0, 12_000)
    const r = await split(client, asked, { onProgress: (p, message) => seen.push([p, message]) })
    expect(r).toMatchObject({ startMs: 0, durationMs: 12_000, backend: 'test-stand-in', cached: false })
    expect(basename(r.music)).toMatch(/^[0-9a-f]{16}\.music\.wav$/)
    expect(basename(r.vocals)).toBe(basename(r.music).replace('.music.', '.vocals.'))

    const [whole, music, vocals] = [await sound(path), wav(r.music), wav(r.vocals)]
    expect([whole.left.length, music.left.length, vocals.left.length]).toEqual([12 * RATE, 12 * RATE, 12 * RATE])
    expect(12 * RATE).toBeGreaterThan(2 * STEP)
    // A step or two of 16 bits: the transform's own rounding.
    expect({
      'music, left': apart(music.left, whole.left) <= 2,
      'music, right': apart(music.right, null) <= 2,
      'vocals, left': apart(vocals.left, null) <= 2,
      'vocals, right': apart(vocals.right, whole.right) <= 2
    }).toEqual({ 'music, left': true, 'music, right': true, 'vocals, left': true, 'vocals, right': true })
    expect([apart(sum(music.left, vocals.left), whole.left), apart(sum(music.right, vocals.right), whole.right)]).toEqual([0, 0])

    expect(seen).toEqual([
      [0, 'splitting vocals and music'],
      ...[0, 1, 2, 3].map((done) => [done / 3, `splitting vocals and music (${done} of 3)`])
    ])

    // Asked again it is answered from the two files, and no second worker starts.
    const before = workers(client).length
    expect(await split(client, asked)).toEqual({ ...r, backend: null, cached: true })
    expect(workers(client).length).toBe(before)
    notes.push(`- 12 s in three windows: ${basename(r.music)}, each side within 2 steps of 16 bits, the halves adding up exactly`)
  }, 90_000)

  it('a stretch of a file is that stretch of its whole sound', async () => {
    // An mp3, whose decoder starts a seek wrong (media.AUDIO_LEAD_MS). By way of 48 kHz it would differ in the last step.
    const path = file('song.mp3')
    const r = await split(client, params(path, 3_000, 9_500))
    const [whole, music, vocals] = [await sound(path), wav(r.music), wav(r.vocals)]
    expect(music.left.length).toBe(6.5 * RATE)
    expect(apart(sum(music.left, vocals.left), whole.left, 3 * RATE)).toBeLessThanOrEqual(1)
    expect(apart(sum(music.right, vocals.right), whole.right, 3 * RATE)).toBeLessThanOrEqual(1)
    // Past the sound's end there is silence, as long as was asked for.
    const past = wav((await split(client, params(path, 11_000, 14_000))).music)
    expect(past.left.length).toBe(3 * RATE)
    expect(apart(past.left.subarray(1.2 * RATE), null)).toBe(0)
    expect(apart(past.left.subarray(0, 0.5 * RATE), null)).toBeGreaterThan(5_000)
  }, 90_000)

  it('a sound that starts after its picture keeps its place', async () => {
    const r = await split(client, params(file('late.mp4'), 0, 3_000))
    const [music, vocals] = [wav(r.music), wav(r.vocals)]
    expect(music.left.length).toBe(3 * RATE)
    // A rising tone, so it fits its own place alone, and that place is known from the formula, not from another decode.
    const at = 1.5 * RATE
    let best = { off: 0, fit: -Infinity }
    for (let off = -200; off <= 200; off++) {
      let fit = 0
      for (let i = 0; i < 8820; i++) fit += vocals.right[at + i + off] * Math.sin(rising(1 + i / RATE))
      if (fit > best.fit) best = { off, fit }
    }
    expect(Math.abs(best.off), 'samples from its place: 44 is 1 ms').toBeLessThanOrEqual(44)
    expect(apart(vocals.right.subarray(0, 0.45 * RATE), null)).toBeLessThan(100)
    notes.push(`- a sound 0.5 s after its picture: ${best.off} samples from its place`)
  }, 60_000)

  it('one side, silence and a blink of sound come out whole', async () => {
    // One channel is both sides of the sound: the stand-in's music on the left, its voice on the right.
    const mono = await split(client, params(file('mono.wav'), 0, 2_000))
    const [whole, music, vocals] = [await sound(file('mono.wav')), wav(mono.music), wav(mono.vocals)]
    expect(apart(whole.left, whole.right)).toBe(0)
    expect(apart(whole.left, null)).toBeGreaterThan(2_000)
    expect([apart(music.left, whole.left) <= 2, apart(music.right, null) <= 2, apart(vocals.right, whole.right) <= 2]).toEqual([true, true, true])

    const quiet = await split(client, params(file('silence.wav'), 0, 7_000))
    for (const half of [wav(quiet.music), wav(quiet.vocals)]) {
      expect(half.left.length).toBe(7 * RATE)
      expect([apart(half.left, null), apart(half.right, null)]).toEqual([0, 0])
    }

    const blink = await split(client, params(file('song.wav'), 1_000, 1_400))
    expect([wav(blink.music).left.length, wav(blink.vocals).left.length]).toEqual([17_640, 17_640])
  }, 60_000)

  it('says what is wrong in words of its own, and leaves nothing behind', async () => {
    const outDir = join(dir, 'out-none')
    for (const [path, startMs, endMs, message] of [
      [file('mute.mp4'), 0, 1_000, 'There is no sound here to split.'],
      [file('song.wav'), 20_000, 21_000, 'There is no sound here to split.'],
      [file('broken.mp4'), 0, 1_000, 'The sound could not be read: Invalid data found when processing input'],
      [file('gone.mp4'), 0, 1_000, 'The file to split: no such file or directory']
    ] as const) {
      const said = await split(client, params(path, startMs, endMs, { outDir })).then(
        () => 'an answer',
        (err: Error) => err.message
      )
      expect(said).toBe(message)
    }
    expect(readdirSync(outDir)).toEqual([])
  }, 60_000)

  it('a cancel half way leaves no worker and no half-made file, and the helper goes on', async () => {
    const slow = await helper(models, 'left:300')
    const outDir = join(dir, 'out-cancel')
    const controller = new AbortController()
    let parts: string[] = []
    const request = split(slow, params(file('long.mp3'), 0, 120_000, { outDir }), {
      signal: controller.signal,
      onProgress: (_p, message) => {
        if (!message?.includes('(3 of 22)')) return
        parts = readdirSync(outDir)
        controller.abort()
      }
    })
    await expect(request).rejects.toMatchObject({ code: RPC_ERRORS.cancelled })
    expect(parts.length, 'nothing was being written, so its removal proves nothing').toBe(2)
    for (const part of parts) expect(part).toMatch(/^[0-9a-f]{16}\.(vocals|music)\.wav\.\d+-\d+\.part$/)
    const [worker] = workers(slow)
    // Left running it would go on for another 6 s.
    expect(await until(() => !alive(worker), 3_000), `worker ${worker}`).toBe(true)
    expect(await until(() => readdirSync(outDir).length === 0, 2_000), readdirSync(outDir).join(', ')).toBe(true)
    expect((await slow.request<{ pong: string }>(SIDECAR_METHODS.ping, { echo: 'after' })).pong).toBe('after')
  }, 60_000)

  it('a helper killed half way leaves neither', async () => {
    const slow = await helper(models, 'left:300')
    const outDir = join(dir, 'out-killed')
    const request = split(slow, params(file('long.mp3'), 0, 120_000, { outDir }), {
      onProgress: (_p, message) => {
        if (message?.includes('(3 of 22)')) process.kill(slow.pid!, 'SIGKILL')
      }
    })
    await expect(request).rejects.toMatchObject({ code: RPC_ERRORS.internalError })
    const [worker] = workers(slow)
    expect(await until(() => !alive(worker), 4_000), `worker ${worker}`).toBe(true)
    expect(readdirSync(outDir)).toEqual([])
  }, 60_000)

  it('without its model it says so, and the question answers; neither asks the network', async () => {
    const empty = join(dir, 'models-empty')
    await mkdir(empty, { recursive: true })
    const none = await helper(empty, 'left')
    for (const ask of [{}, { download: false }]) expect(await none.request<ModelStatus>(SIDECAR_METHODS.splitModel, ask)).toEqual(MODEL)
    await expect(split(none, params(file('song.wav'), 0, 1_000))).rejects.toMatchObject({
      code: RPC_ERRORS.unavailable,
      message: 'the voice splitter is not downloaded yet (59 MB from downloads.3dit.meme)'
    })
    expect(workers(none)).toEqual([])
    expect(await client.request<ModelStatus>(SIDECAR_METHODS.splitModel, {})).toEqual({ ...MODEL, present: true })
  }, 60_000)

  it('a model file that is not the model is taken away, so that it can be fetched again', async () => {
    // No stand-in here: only the real network opens the file, and what the stand-in's is given is a line of text.
    const damaged = await helper(await modelsWith(join(dir, 'models-damaged'), null))
    const ask = (): Promise<ModelStatus> => damaged.request<ModelStatus>(SIDECAR_METHODS.splitModel, {})
    expect(await ask()).toEqual({ ...MODEL, present: true })
    await expect(split(damaged, params(file('song.wav'), 0, 1_000))).rejects.toMatchObject({
      code: RPC_ERRORS.unavailable,
      message: "the voice splitter's file was damaged and has been removed; get it again"
    })
    expect(workers(damaged)).toEqual([])
    expect(await ask()).toEqual(MODEL)
  }, 60_000)

  it('no line of any helper’s log names a media file', () => {
    // Last: every request above, the ones that failed too, has written what it writes.
    const lines = clients.flatMap((c) => logs.get(c)!.lines)
    expect(lines.filter((line) => line.includes('separate: worker')).length).toBeGreaterThan(10)
    expect(lines.filter((line) => /Bride|song\.|long\.mp3|late\.mp4|broken|mute|gone\.mp4/.test(line))).toEqual([])
  })
})

/* ------------------------------------------------------------ the real model */

/** What the worker holds now, in millions of bytes; its highest so far on Windows. 0 where the system will not say. */
function held(pid: number): number {
  try {
    const out =
      process.platform === 'win32'
        ? execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).PeakWorkingSet64`], { encoding: 'utf8', windowsHide: true })
        : String(Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })) * 1024)
    return Math.round(Number(out) / 1e6) || 0
  } catch {
    return 0
  }
}

describeWithVenv(
  'the voice splitter’s real model',
  () => {
    it('gives a band its sound back as music, with next to nothing called a voice', async () => {
      const dir = await outputDir('split-vocals-real')
      const models = await modelsWith(join(dir, 'models'), REAL_MODEL)
      const client = await helper(models)
      const path = join(dir, `${NAME} band.wav`)
      // Chords, a bass and a beat, and no voice. Which half the network's answer goes in is what this can show.
      const chord = (t: string, notes: number[]): string => notes.map((hz) => `0.07*sin(2*PI*${hz}*t)*exp(-3*mod(t,0.5))*${t}`).join('+')
      const half = `(${chord('lt(mod(t,4),2)', [220, 277.2, 329.6, 440])}+${chord('gte(mod(t,4),2)', [196, 246.9, 293.7, 392])}+0.2*sin(2*PI*55*t)*exp(-4*mod(t,0.5))+0.25*(random(0)-0.5)*exp(-40*mod(t,0.25)))`
      await ff('-f', 'lavfi', '-i', `aevalsrc='${half}|${half}':s=${RATE}:d=24`, '-c:a', 'pcm_s16le', path)

      let memory = 0
      const began = performance.now()
      const r = await split(client, { path, ffmpeg: FFMPEG, outDir: join(dir, 'out'), key: 'k', startMs: 0, endMs: 24_000 }, {
        onProgress: () => {
          const [worker] = workers(client).slice(-1)
          if (worker) memory = Math.max(memory, held(worker))
        }
      }, 600_000)
      const seconds = (performance.now() - began) / 1000
      expect(['coreml', 'cpu']).toContain(r.backend)
      const [whole, music, vocals] = [await sound(path), wav(r.music), wav(r.vocals)]
      expect(music.left.length).toBe(24 * RATE)
      expect([apart(sum(music.left, vocals.left), whole.left), apart(sum(music.right, vocals.right), whole.right)]).toEqual([0, 0])
      const level = (x: Int16Array): number => 10 * Math.log10(x.reduce((all, v) => all + v * v, 0) / x.length + 1e-9)
      const under = level(music.left) - level(vocals.left)
      timings.push(`the real model: 24 s of sound in ${seconds.toFixed(1)} s (${(24 / seconds).toFixed(1)} times as fast as it plays) on ${r.backend}, ${memory || 'no figure for'} MB held at a window's end; the voice of a band with none ${under.toFixed(1)} dB under its music`)
      await writeNote(dir, ['The real voice splitter on a band with no voice in it.', '', ...timings])
      expect(under).toBeGreaterThan(15)
      expect((await stat(r.vocals)).size).toBe(44 + 24 * RATE * 4)
      // The model's own copy (59 MB) and a Mac's converted one go: CI keeps this folder.
      await rm(models, { recursive: true, force: true })
    }, 660_000)
  },
  { 'model file named by FORGE_TEST_SPLIT_MODEL': REAL_MODEL !== '' && existsSync(REAL_MODEL) }
)
