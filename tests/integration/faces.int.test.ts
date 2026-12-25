import { afterAll, beforeAll, expect, it } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import { SidecarClient } from '../../src/main/sidecar/client'
import { plainHelperEnv } from '../../src/shared/sidecar/helperPython'
import {
  FACES_TRACK_VERSION,
  RPC_ERRORS,
  SIDECAR_METHODS,
  type FacesParams,
  type FacesResult,
  type FacesTrack,
  type HelloResult,
  type ModelStatus
} from '@shared/sidecar/protocol'
import type { FaceBox } from '@shared/reframe/types'
import { FFMPEG, OUTPUT_ROOT, outputDir, run, writeNote } from './output'
import { DeadlineError, alive, attachHelperLog, deadlineIn, oneLine, pythonStderr, reportFileToCi, withDeadline, type HelperLog } from './helperDiag'
import { HAS_VENV, PACK_UNDER_TEST, SIDECAR_DIR, VENV_PYTHON, describeWithVenv, launchFor } from './venv'

/*
 * The face finder through the real AI helper and its real worker
 * (docs/CLIPS.md §4.3, §4.9): sidecar/forge_sidecar/capabilities/faces.py
 * and workers/mp_faces.py.
 *
 * Three suites. The first proves everything but the detection: the start (the
 * worker loads numpy and onnxruntime, and no mediapipe), a worker's death
 * reported as the code it died with while the helper keeps answering, the
 * model gate, the cache, the cancel — and the pass itself, the track's
 * shape, the two largest faces first, source ms, the upright frame of a
 * turned clip, through the worker's stand-in detector
 * (FORGE_FACES_WORKER_FAKE=colour: each saturated colour's bounding box).
 *
 * The second is the real detector on faces drawn here, on a machine that has
 * its file (a download, so CI has none and no test makes it).
 * tests/sidecar/test_blaze_face.py runs all of it but Google's weights
 * anywhere the pack is, on a network written by hand.
 *
 * The third is the detection on the user's own face fixture (decision §16.5;
 * gitignored, never committed), and runs only when asked:
 *
 *     FORGE_FACES_REAL=1 npx vitest run tests/integration/faces.int.test.ts
 *
 * All need the helper's venv with requirements.txt installed.
 */

const FFPROBE: string = ffprobeInstaller.path
/** The model, as the user's Mac first fetched it (EFFECTS §37); seeds a models folder so no test downloads. */
const SEED = join(SIDECAR_DIR, '.venv-faces', 'models', 'blaze_face_full_range.tflite')
const FIXTURE = resolve(__dirname, '../../references/recordings/face-fixture-2026-10-05.mov')
const USER_COMMAND = 'FORGE_FACES_REAL=1 npx vitest run tests/integration/faces.int.test.ts'
const HAS_LIBRARY =
  HAS_VENV &&
  spawnSync(VENV_PYTHON, ['-c', 'import importlib.util, sys; sys.exit(0 if all(importlib.util.find_spec(n) for n in ("numpy", "onnxruntime")) else 1)'], {
    windowsHide: true
  }).status === 0
const NEEDS = { 'onnxruntime in the helper venv (sidecar/requirements.txt)': HAS_LIBRARY }

/* ----------------------------------------------------------------- helpers */

/**
 * The worker's stand-in switches. A test turns one on for ONE helper, through
 * its `env`; inherited from the shell they would reach the tests that need the
 * real import and the real detector too.
 * So each process here starts without them unless its own `env` sets them.
 */
const STAND_INS = ['FORGE_FACES_WORKER_FAKE', 'FORGE_FACES_WORKER_ABORT']

/** `process.env` without the stand-in switches, then `env` over it. */
function withoutStandIns(env: Record<string, string> = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...process.env }
  for (const name of STAND_INS) delete out[name]
  return { ...out, ...env }
}

/** Run Python on the helper's interpreter with the package importable, and parse what it prints. */
async function python<T>(code: string, env: Record<string, string> = {}): Promise<T> {
  const { stdout } = await run(VENV_PYTHON, ['-c', code], {
    cwd: SIDECAR_DIR,
    env: withoutStandIns(env),
    windowsHide: true,
    maxBuffer: 8 << 20
  })
  return JSON.parse(stdout) as T
}

const clients: SidecarClient[] = []
const logs = new Map<SidecarClient, string[]>()
/** Each helper's stderr, pid and exit, for a missed deadline's message (helperDiag.ts). */
const helperLogs = new Map<SidecarClient, HelperLog>()
/** Each helper's start to its hello, ms, in order. */
const hellos: number[] = []
/** This file's timings, one notice at its end (helperDiag.ts reportFileToCi). */
const timings: string[] = []
reportFileToCi('faces.int', () => {
  // Published from the pack's runs (FORGE_HELPER_PACK: CI's pack step), where they are measurements of the pack.
  if (!PACK_UNDER_TEST || (!hellos.length && !timings.length)) return []
  const s = (ms: number): string => (ms / 1000).toFixed(1)
  return [`hellos (${hellos.length}): first ${s(hellos[0])} s, slowest ${s(Math.max(...hellos))} s, all ${hellos.map(s).join(' ')}`, ...timings]
})

/**
 * What a missed deadline says for a face request: the workers the helper
 * logged and their ffmpegs (from the worker's notes the helper relays while
 * it is silent, faces.py SILENT_REPORT_S), each alive or gone, what is in the
 * faces cache (a partial, and how far it got), then the helper's own state
 * and log, newest last.
 */
function facesContext(client: SidecarClient, cache?: string): () => string {
  return () => {
    const log = helperLogs.get(client)
    const lines = log?.lines ?? []
    const pids = (re: RegExp): number[] => [...new Set(lines.flatMap((line) => [...line.matchAll(re)].map((m) => Number(m[1]))))]
    const state = (found: number[]): string => found.map((pid) => `${pid} ${alive(pid) ? 'alive' : 'gone'}`).join(', ') || 'none logged'
    let files = '-'
    if (cache) {
      try {
        const folder = join(cache, 'faces')
        files = readdirSync(folder).map((name) => `${name} ${statSync(join(folder, name)).size} B`).join(', ') || 'empty'
      } catch (err) {
        files = `not readable (${(err as NodeJS.ErrnoException).code})`
      }
    }
    return `workers ${state(pids(/faces: worker (\d+) started/g))}; their ffmpegs ${state(pids(/mp_faces: ffmpeg (\d+) started/g))}; the faces cache: ${files}. ${log?.describe(40) ?? 'no helper log'}`
  }
}

/**
 * A helper with its own folders and, for this one process, extra environment
 * (the worker inherits the helper's). Its launch copies process.env as it is
 * built, and start() spawns before its first await, so the variables are
 * back as they were before any other helper starts. With `within` (the
 * test's deadline), a hello that does not come says where the helper was.
 */
async function helper(o: { models: string; cache: string; env?: Record<string, string>; python?: string; within?: { left(): number } }): Promise<SidecarClient> {
  const saved: Record<string, string | undefined> = {}
  // A stand-in switch reaches a helper only through its own env (STAND_INS), never from the shell.
  for (const name of STAND_INS) {
    if (o.env && name in o.env) continue
    saved[name] = process.env[name]
    delete process.env[name]
  }
  for (const [name, value] of Object.entries(o.env ?? {})) {
    saved[name] = process.env[name]
    process.env[name] = value
  }
  // The launch copies process.env as it is built, inside this window: the variables reach this helper alone.
  const client = new SidecarClient({ cwd: SIDECAR_DIR, launch: launchFor(o.python ?? VENV_PYTHON, { modelsDir: o.models, cacheDir: o.cache }), maxRestarts: 0 })
  clients.push(client)
  const lines: string[] = []
  logs.set(client, lines)
  client.on('log', (text: string) => lines.push(...text.split('\n')))
  helperLogs.set(client, attachHelperLog(client, `faces-${clients.length}`))
  const began = performance.now()
  let started: Promise<HelloResult>
  try {
    started = client.start()
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  await (o.within ? withDeadline(started, o.within.left(), 'the helper’s hello', facesContext(client)) : started)
  hellos.push(performance.now() - began)
  return client
}

/** Poll `test` every 50 ms for up to `ms`; its last answer. */
async function until(test: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return test()
}

/** One layer of the stand-in pass, run alone (the bisect below; tests/integration/facesProbe.py). */
interface Layer {
  name: string
  argv: string[]
  env: NodeJS.ProcessEnv
  cwd?: string
  /** `held`: a pipe kept open (and written `input`) until `end` matches a stdout line, as the helper holds its worker's. */
  stdin: 'ignore' | 'held'
  input?: string
  /** The stdout line that means it finished. */
  end: RegExp
}

interface LayerRun {
  name: string
  ms: number
  code: number | null
  finished: boolean
  timedOut: boolean
  out: string[]
  err: string
}

/** Run one layer: its stdout lines stamped with the seconds they came at, its stderr, killed at `ms`. */
function runLayer(layer: Layer, ms: number): Promise<LayerRun> {
  return new Promise((done) => {
    const began = performance.now()
    const at = (): string => ((performance.now() - began) / 1000).toFixed(2)
    const child = spawn(layer.argv[0], layer.argv.slice(1), {
      cwd: layer.cwd ?? SIDECAR_DIR,
      env: layer.env,
      windowsHide: true,
      stdio: [layer.stdin === 'held' ? 'pipe' : 'ignore', 'pipe', 'pipe']
    })
    const out: string[] = []
    let err = ''
    let pending = ''
    let finished = false
    let timedOut = false
    let settled = false
    const settle = (code: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      done({ name: layer.name, ms: performance.now() - began, code, finished, timedOut, out, err })
    }
    child.stdout!.on('data', (chunk: Buffer) => {
      pending += chunk.toString()
      for (let i = pending.indexOf('\n'); i >= 0; i = pending.indexOf('\n')) {
        const line = pending.slice(0, i).trim()
        pending = pending.slice(i + 1)
        if (!line) continue
        out.push(`${line} @${at()}`)
        if (layer.end.test(line)) {
          finished = true
          child.stdin?.end()
        }
      }
    })
    child.stderr!.on('data', (chunk: Buffer) => (err += chunk.toString()))
    child.stdin?.on('error', () => undefined)
    child.on('error', (e) => (err += `could not start: ${e.message}`))
    if (layer.input !== undefined) child.stdin?.write(layer.input)
    const timer = setTimeout(() => {
      timedOut = true
      child.stdin?.end()
      child.kill('SIGKILL')
      // A grandchild holding a pipe would keep 'close' away: two seconds after the kill is the end either way.
      setTimeout(() => settle(child.exitCode), 2000)
    }, ms)
    child.on('close', (code) => settle(code))
  })
}

function describeLayer(r: LayerRun): string {
  const how = r.finished ? (r.timedOut ? 'finished but did not exit' : 'finished') : r.timedOut ? 'NO END' : 'ended early'
  const err = r.err.trim() ? `; stderr: ${pythonStderr(r.err, 1000)}` : ''
  return `${r.name}: ${how} in ${(r.ms / 1000).toFixed(2)} s, exit ${r.code}; stdout: ${r.out.join(' · ') || '(nothing)'}${err}`
}

/** The pids faces.py logged for its workers ("faces: worker <pid> started"). */
function workerPids(client: SidecarClient): number[] {
  return (logs.get(client) ?? []).flatMap((line) => {
    const found = /faces: worker (\d+) started/.exec(line)
    return found ? [Number(found[1])] : []
  })
}

/** The request's rejection, held to its code and message; a missed deadline is thrown as it is, its diagnosis whole. */
async function expectRejection(promise: Promise<unknown>, code: number, message: RegExp): Promise<void> {
  const outcome = await promise.then(
    (value) => ({ resolved: value }),
    (err: unknown) => ({ rejected: err })
  )
  if ('rejected' in outcome && outcome.rejected instanceof DeadlineError) throw outcome.rejected
  expect('rejected' in outcome, `the request answered instead: ${JSON.stringify(outcome)}`).toBe(true)
  expect((outcome as { rejected: unknown }).rejected).toMatchObject({ code, message: expect.stringMatching(message) })
}

/** A face request's wait, under the test's deadline, saying on a miss where the helper, its worker and their ffmpeg were. */
function inTime<T>(request: Promise<T>, within: { left(): number }, what: string, client: SidecarClient, cache?: string): Promise<T> {
  return withDeadline(request, within.left(), what, facesContext(client, cache))
}

const ff = (...args: string[]): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args])

/** Box drawn at (x, y, w, h) px on a 640×360 frame; the stand-in scores blue 0.7, green 0.8, red 0.9, yellow 0.3. */
type Px = [number, number, number, number]
const SCENES: { blue: Px; green: Px; red: Px; yellow: Px }[] = [
  { blue: [40, 40, 200, 160], green: [300, 60, 120, 100], red: [480, 220, 40, 40], yellow: [560, 40, 60, 60] },
  { blue: [360, 180, 200, 160], green: [40, 200, 120, 100], red: [300, 40, 40, 40], yellow: [100, 40, 60, 60] }
]
const HEX = { blue: '0x0000FF', green: '0x00FF00', red: '0xFF0000', yellow: '0xFFFF00' } as const

function drawn(scene: (typeof SCENES)[number]): string {
  return (Object.keys(HEX) as (keyof typeof HEX)[])
    .map((c) => `drawbox=x=${scene[c][0]}:y=${scene[c][1]}:w=${scene[c][2]}:h=${scene[c][3]}:color=${HEX[c]}:t=fill`)
    .join(',')
}

/** A px box as the track holds it, on a 640×360 frame. */
function unit([x, y, w, h]: Px): { x: number; y: number; width: number; height: number } {
  return { x: x / 640, y: y / 360, width: w / 640, height: h / 360 }
}

/**
 * The same box after the decoder turns the picture a quarter COUNTER-clockwise,
 * which is what a `rotate=90` remux gets (np.rot90's direction, measured in
 * tests/sidecar/test_media.py).
 */
function turned(b: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  return { x: b.y, y: 1 - b.x - b.width, width: b.height, height: b.width }
}

function near(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height))
}

/**
 * Intersection over union of two boxes, 0..1. The measure for two detections
 * of one face on two ENCODES of one picture: the real detector's edges jitter
 * by a few percent of the frame between a clip and its lossy copy (measured
 * on the user's Mac, 2026-10-13: up to 0.031 between the plain 640×360 copy
 * and the phone-shaped one, on the same frames), which `near` reads as a
 * failure, while a box in the wrong frame — normalised against the coded
 * sides, or not turned — lands on another part of the picture and overlaps
 * the right one by nothing. Overlap tells the two apart; an edge bar cannot.
 */
function overlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  const shared = w > 0 && h > 0 ? w * h : 0
  const union = a.width * a.height + b.width * b.height - shared
  return union > 0 ? shared / union : 0
}

async function readTrack(path: string): Promise<FacesTrack> {
  return JSON.parse(await readFile(path, 'utf8')) as FacesTrack
}

/* --------------------------------------- everything but the detection */

let dir = ''
let models = ''
let modelPath = ''
const clips: Record<string, string> = {}
const notes: string[] = []

function params(path: string, extra: Partial<FacesParams> = {}): FacesParams {
  return { path, ffmpeg: FFMPEG, ffprobe: FFPROBE, width: 640, height: 360, key: '4000:1728912345678.5', ...extra }
}

afterAll(async () => {
  for (const client of clients) client.stop()
  if (dir) {
    await writeNote(dir, [
      '# vision.faces — the AI helper and its worker (docs/CLIPS.md §4.3)',
      '',
      'The detection on your own face fixture is a run of its own:',
      '',
      `    ${USER_COMMAND}`,
      '',
      'It writes what it found into tests/output/faces/real/README.txt.',
      '',
      ...notes
    ])
  }
})

describeWithVenv(
  'vision.faces — the helper, the worker and the stand-in detector',
  () => {
    beforeAll(async () => {
      dir = await outputDir('faces')
      models = join(dir, 'models')
      await mkdir(models, { recursive: true })
      modelPath = await python<string>('import json; from forge_sidecar.capabilities import faces; print(json.dumps(faces.model_path()))', {
        FORGE_MODELS_DIR: models
      })
      await mkdir(dirname(modelPath), { recursive: true })
      // The stand-in never reads it, so any file at its place will do.
      await writeFile(modelPath, 'placeholder: the stand-in detector never reads the model')

      // Two scenes of four coloured boxes, 2 s each, lossless 4:4:4 so the colours survive exactly.
      clips.boxes = join(dir, 'boxes.mp4')
      await ff(
        '-f', 'lavfi', '-i', `color=c=black:s=640x360:r=30:d=2,${drawn(SCENES[0])}`,
        '-f', 'lavfi', '-i', `color=c=black:s=640x360:r=30:d=2,${drawn(SCENES[1])}`,
        '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv444p', clips.boxes
      )
      // The plan's turned copy: coded 640×360, decoded 360×640 — the picture on its side.
      clips.turned = join(dir, 'turned.mp4')
      await ff('-i', clips.boxes, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', clips.turned)
      // A phone clip's shape: the picture stored on its side, coded 360×640, and the matrix turning it back upright.
      const sideways = join(dir, 'phone-coded.mp4')
      await ff('-i', clips.boxes, '-vf', 'transpose=clock', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv444p', sideways)
      clips.phone = join(dir, 'phone.mp4')
      await ff('-i', sideways, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', clips.phone)
      // Long enough to cancel in the middle of.
      clips.long = join(dir, 'long.mp4')
      await ff('-f', 'lavfi', '-i', `color=c=black:s=640x360:r=30:d=20,${drawn(SCENES[0])}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clips.long)
    }, 120_000)

    it('lists both methods as capabilities on the venv, and degrades both where nothing is installed', async () => {
      const hello = (await helper({ models, cache: join(dir, 'cache', 'hello') })).info!
      expect(hello.capabilities).toContain(SIDECAR_METHODS.faces)
      expect(hello.capabilities).toContain(SIDECAR_METHODS.facesModel)

      // An interpreter of the same Python with nothing installed: a venv made without pip.
      const bareDir = join(dir, 'bare-venv')
      await run(VENV_PYTHON, ['-m', 'venv', '--without-pip', bareDir], { windowsHide: true })
      const bare = join(bareDir, ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']))
      const client = await helper({ models, cache: join(dir, 'cache', 'bare'), python: bare })
      const without = client.info!
      for (const method of [SIDECAR_METHODS.faces, SIDECAR_METHODS.facesModel]) {
        expect(without.capabilities, method).not.toContain(method)
        expect(without.degraded[method], method).toMatch(/^faces unavailable: numpy is not installed \(pip install -r sidecar\/requirements\.txt\)$/)
      }
      await expectRejection(client.request(SIDECAR_METHODS.faces, params(clips.boxes)), RPC_ERRORS.unavailable, /numpy is not installed/)
      notes.push(`- hello: a capability on ${VENV_PYTHON}; degraded on a bare venv: "${without.degraded[SIDECAR_METHODS.faces]}"`)
    }, 120_000)

    /** Prints, as its last line, which of the libraries that must not be there a Python process ended with. */
    const REPORT = [
      'import atexit, json, os, runpy, sys',
      'def report():',
      '    print("PROBE " + json.dumps({"path": sys.path, "modules": sorted({m.split(".")[0] for m in sys.modules} & {"mediapipe", "cv2", "matplotlib", "absl", "onnxruntime"}),',
      '        "pythonpath": os.environ.get("PYTHONPATH")}), flush=True)',
      'atexit.register(report)'
    ].join('\n')
    const reported = (out: string): { path: string[]; modules: string[]; pythonpath: string | null } => {
      const line = out.split('\n').find((l) => l.startsWith('PROBE '))
      expect(line, out).toBeDefined()
      return JSON.parse(line!.slice('PROBE '.length))
    }

    it('the worker loads numpy and onnxruntime, and no mediapipe though the pack still has it', async () => {
      const command = await python<{ argv: string[]; cwd: string; env: Record<string, string> }>(
        'import json; from forge_sidecar.capabilities import faces; print(json.dumps(faces.worker_command()))'
      )
      expect(command.argv.slice(1, 5)).toEqual(['-E', '-s', '-B', '-c'])
      // Its own start, with a report of what it had loaded when it ended put before the line that runs it.
      const bootstrap = command.argv[command.argv.length - 1]
      expect(bootstrap.split('runpy.run_module(').length - 1, 'the worker is run once').toBe(1)
      const began = performance.now()
      const worker = spawnSync(command.argv[0], [...command.argv.slice(1, -1), bootstrap.replace('runpy.run_module(', `${REPORT}\nrunpy.run_module(`)], {
        cwd: command.cwd,
        env: command.env,
        input: '{"mode": "import"}\n',
        windowsHide: true,
        encoding: 'utf8'
      })
      expect(worker.status, worker.stdout + worker.stderr).toBe(0)
      expect(worker.stdout).toMatch(/^ready \d+\.\d+\.\d+ \d+\.\d{3}$/m)
      const { path, modules } = reported(worker.stdout)
      expect(modules).toEqual(['onnxruntime'])
      expect(resolve(path[0])).toBe(resolve(SIDECAR_DIR))
      notes.push(`- the worker, started and onnxruntime loaded: ${Math.round(performance.now() - began)} ms wall (${worker.stdout.split('\n')[0]})`)
    }, 60_000)

    it("the helper itself loads no mediapipe, and the worker's environment stays out of its own", async () => {
      // The helper's start, as __main__.py makes it: onnxruntime's reports off (quiet_ort.py), a Server, every capability registered.
      const seen = await python<{ capabilities: string[]; env: boolean }>(
        [
          'import json, os',
          'from forge_sidecar import quiet_ort',
          'quiet_ort.hush()',
          'from forge_sidecar.rpc import Server',
          'from forge_sidecar.capabilities import register_all, faces',
          'before = dict(os.environ)',
          'server = Server(); register_all(server)',
          'faces.worker_command()',
          'print(json.dumps({"capabilities": server.capabilities, "env": dict(os.environ) == before}))'
        ].join('\n')
      )
      expect(seen.capabilities).toContain(SIDECAR_METHODS.faces)
      expect(seen.env).toBe(true)

      /*
       * And the helper exactly as main starts it in development: the dev
       * rungs' environment (helperPython.ts plainHelperEnv), its cwd, and the
       * package's own __main__. stdin is closed, so it registers everything,
       * serves nothing and exits; the report is what its interpreter ended with.
       */
      const env = plainHelperEnv(process.env, { modelsDir: models, cacheDir: join(dir, 'cache', 'as-main') })
      const asMain = spawnSync(VENV_PYTHON, ['-c', `${REPORT}\nrunpy.run_module("forge_sidecar", run_name="__main__", alter_sys=True)`], {
        cwd: SIDECAR_DIR,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        encoding: 'utf8'
      })
      expect(asMain.status, asMain.stderr).toBe(0)
      const { modules } = reported(asMain.stdout)
      for (const name of ['mediapipe', 'cv2', 'matplotlib', 'absl']) expect(modules, `the helper loaded ${name}`).not.toContain(name)
      notes.push('- the helper as main starts it: no mediapipe, cv2 or matplotlib loaded')
    }, 60_000)

    it('the stand-in pass taken apart: the stream, the stream beside a held stdin read, the worker from Node, run_worker alone and in the helper’s shape — each finishes', async () => {
      /*
       * On Windows (CI run 38972858204) every stand-in pass through the
       * helper hung before its tenth frame, while media.iter_frames streams
       * there in `npm test` (test_media.py, on the bare interpreter). Each
       * layer between the two runs here in its own process with a deadline of
       * its own (tests/integration/facesProbe.py): the first that does not
       * finish is where the hang is, and its stderr — faulthandler's stacks
       * past 8 s, the worker's notes, faces.py's log — says on which line.
       * Run 38982628323 found it: every layer with a thread blocked in a read
       * of stdin stopped in the main thread's next native import. The
       * readers now go through stdio.LineReader (sidecar/forge_sidecar/stdio.py),
       * and the worker imports before it watches; these five must finish.
       *
       * Then the diagnostics, reported in the notice and never required:
       * the old shape (a thread in os.read(0), then numpy), and on win32 the
       * same with ctypes' ReadFile, which takes no C runtime lock, and
       * GetFileType beside that ReadFile. Which of them hang says what the
       * load waits on: the kernel's lock on the synchronous handle, or the
       * UCRT's lock on descriptor 0 (stdio.py).
       */
      const probe = resolve(__dirname, 'facesProbe.py')
      const scratch = join(dir, 'probe')
      await mkdir(scratch, { recursive: true })
      const { command } = await python<{ command: { argv: string[]; cwd: string; env: Record<string, string> } }>(
        'import json; from forge_sidecar.capabilities import faces; print(json.dumps({"command": faces.worker_command()}))'
      )
      const plain = withoutStandIns()
      const stand = withoutStandIns({ FORGE_FACES_WORKER_FAKE: 'colour' })
      const at = (mode: string, ...more: string[]): string[] => [VENV_PYTHON, '-E', '-s', '-B', probe, SIDECAR_DIR, mode, clips.boxes, FFMPEG, ...more]
      const spec = {
        mode: 'detect', path: clips.boxes, ffmpeg: FFMPEG, width: 640, height: 360, fps: 5, edge: 640, minScore: 0.5, startMs: 0, endMs: null,
        durationMs: 4000, model: 'unused by the stand-in', track: join(scratch, 'worker.json'), partial: join(scratch, 'worker.json.part')
      }
      const layers: Layer[] = [
        { name: 'the stream alone', argv: at('frames'), env: plain, stdin: 'ignore', end: /^frames 20 / },
        { name: 'the stream beside a held stdin read', argv: at('held'), env: plain, stdin: 'held', end: /^frames 20 / },
        { name: 'the worker from Node, stdin held', argv: command.argv, cwd: command.cwd, env: { ...command.env, FORGE_FACES_WORKER_FAKE: 'colour' }, stdin: 'held', input: `${JSON.stringify(spec)}\n`, end: /^done 20 20$/ },
        { name: 'run_worker alone', argv: at('helper', scratch), env: stand, stdin: 'ignore', end: /^done \d+ / },
        { name: 'run_worker beside a stdin loop', argv: at('helper-held', scratch), env: stand, stdin: 'held', end: /^(done|failed) / }
      ]
      const diagnostics: Layer[] = [
        { name: 'diag: os.read(0) then numpy (the old shape)', argv: at('raw-read'), env: plain, stdin: 'held', end: /^imported / },
        ...(process.platform === 'win32'
          ? [
              { name: 'diag: ReadFile without the CRT then numpy', argv: at('raw-readfile'), env: plain, stdin: 'held' as const, end: /^imported / },
              { name: 'diag: GetFileType beside ReadFile', argv: at('filetype'), env: plain, stdin: 'held' as const, end: /^filetype / }
            ]
          : [])
      ]
      const results: LayerRun[] = []
      for (const layer of layers) results.push(await runLayer(layer, 12_000))
      const diagnosed: LayerRun[] = []
      for (const layer of diagnostics) diagnosed.push(await runLayer(layer, 6_000))
      const said = results.map(describeLayer)
      notes.push('- the stand-in pass taken apart (tests/integration/facesProbe.py):', ...said.map((s) => `  - ${s}`))
      // A layer released only by its stdin ending at the deadline (runLayer ends it before the kill) may say its end line then: still NO END.
      const outcome = (r: LayerRun, limit: number): string =>
        `${r.name} ${
          r.timedOut
            ? `NO END in ${limit} s${r.finished ? ' (its end line came once its stdin was ended)' : ''}`
            : r.finished
              ? `${(r.ms / 1000).toFixed(2)} s`
              : `ended early, exit ${r.code}`
        }`
      timings.push(`the stand-in pass taken apart: ${results.map((r) => outcome(r, 12)).join(' · ')}`)
      // A diagnostic's whole stdout would be a line per native load: its outcome, how many loads it began and the last.
      const loads = (r: LayerRun): string => {
        const loading = r.out.map((line) => /^loading (\S+) ([\d.]+)/.exec(line)).filter((m) => m !== null)
        const last = loading[loading.length - 1]
        return last ? `, ${loading.length} native loads begun, the last ${last[1]} at ${Number(last[2]).toFixed(2)} s` : ''
      }
      const lastSaid = (r: LayerRun): string => r.out.filter((line) => !line.startsWith('loading ')).pop() ?? '(nothing)'
      const diagSaid = diagnosed.map((r) => `${outcome(r, 6)}${loads(r)}; last said: ${lastSaid(r)}`)
      notes.push('- diagnostics, not required (facesProbe.py):', ...diagSaid.map((s) => `  - ${s}`))
      timings.push(`diagnostics (not required): ${diagSaid.join(' · ')}`)
      const unfinished = results.filter((r) => !r.finished || r.timedOut || r.code !== 0).map((r) => r.name)
      expect(unfinished, oneLine(said.join('\n'), 3500)).toEqual([])

      // The worker imports everything, then watches stdin, then decodes (mp_faces.py main): its notes in that order.
      const worker = results.find((r) => r.name === 'the worker from Node, stdin held')!
      const workerNotes = worker.err
        .split(/\r?\n/)
        .filter((line) => line.startsWith('mp_faces: '))
        .map((line) => line.replace(/ \(\+[\d.]+ s\)$/, ''))
      const noteAt = (note: string): number => workerNotes.indexOf(note)
      const imported = noteAt('mp_faces: the stand-in detector made (numpy imported)')
      expect(imported, workerNotes.join(' ⏎ ')).toBeGreaterThanOrEqual(0)
      expect(imported, workerNotes.join(' ⏎ ')).toBeLessThan(noteAt('mp_faces: watching stdin'))
      expect(noteAt('mp_faces: watching stdin'), workerNotes.join(' ⏎ ')).toBeLessThan(noteAt('mp_faces: decoding'))
    }, 120_000)

    it('the stand-in pass: the track on disk, two largest first, source ms, progress relayed', async () => {
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'pass')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour' }, within })
      const progress: [number | null, string | undefined][] = []
      const began = performance.now()
      const result = await inTime(
        client.request<FacesResult>(SIDECAR_METHODS.faces, params(clips.boxes), { onProgress: (p, m) => progress.push([p, m]) }),
        within,
        'the stand-in pass (20 frames of boxes.mp4)',
        client,
        cache
      )
      timings.push(`the stand-in pass through the helper: 20 frames in ${((performance.now() - began) / 1000).toFixed(2)} s`)
      expect(result).toMatchObject({ width: 640, height: 360, durationMs: 4000, sampleFps: 5, frames: 20, withFace: 20, cached: false })
      expect(result.detector).toBe('test-stand-in/colour')
      expect(result.track.startsWith(join(dir, 'cache', 'pass', 'faces') + sep)).toBe(true)
      expect(result.track.split(sep).pop()).not.toContain(':')

      const track = await readTrack(result.track)
      // Version 2: each sample the frame on screen at its ms (media.frame_args' round=up), main's FACES_TRACK_VERSION.
      expect(track.version).toBe(FACES_TRACK_VERSION)
      expect(track.samples.map((s) => s.ms)).toEqual(Array.from({ length: 20 }, (_, i) => i * 200))
      for (const sample of track.samples) {
        const scene = SCENES[sample.ms < 2000 ? 0 : 1]
        // Two kept of the three over the floor: blue then green, by AREA (their scores are 0.7 and 0.8; red, 0.9, is smallest).
        expect(sample.faces.map((f) => f.score), String(sample.ms)).toEqual([0.7, 0.8])
        expect(near(sample.faces[0], unit(scene.blue)), `${sample.ms} blue`).toBeLessThan(0.01)
        expect(near(sample.faces[1], unit(scene.green)), `${sample.ms} green`).toBeLessThan(0.01)
      }
      // The worker's lines, relayed: fractions strictly inside the pass, in order, all "finding faces".
      const inside = progress.filter(([p]) => p !== null && p > 0 && p < 1)
      expect(inside.length, JSON.stringify(progress)).toBeGreaterThanOrEqual(2)
      expect(progress.every(([, m]) => m === 'finding faces')).toBe(true)
      const values = progress.map(([p]) => p ?? 0)
      expect(values).toEqual([...values].sort((a, b) => a - b))
      const size = (await stat(result.track)).size
      notes.push(`- the stand-in pass: ${result.frames} samples, ${size} B of track; progress ${JSON.stringify(values)}`)
    }, 60_000)

    it('a window: its samples carry SOURCE ms from startMs, and each box is the scene at that source time', async () => {
      /*
       * 1f analyses a clip's in/out window. Window-relative ms would put every
       * box at the wrong source time and still look plausible, so the boxes
       * are checked against the scene at each sample's ms — the second window
       * straddles the cut at 2 s.
       */
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'window')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour' }, within })
      for (const [startMs, endMs] of [
        [1000, 3000],
        [1900, 2900]
      ]) {
        const result = await inTime(
          client.request<FacesResult>(SIDECAR_METHODS.faces, params(clips.boxes, { startMs, endMs })),
          within,
          `the stand-in pass over ${startMs}–${endMs} ms`,
          client,
          cache
        )
        const expected = Array.from({ length: (endMs - startMs) / 200 }, (_, i) => startMs + i * 200)
        expect(result.frames, `${startMs}–${endMs}`).toBe(expected.length)
        const track = await readTrack(result.track)
        expect(track.samples.map((s) => s.ms)).toEqual(expected)
        expect(new Set(track.samples.map((s) => (s.ms < 2000 ? 0 : 1))).size, 'both scenes are in the window').toBe(2)
        for (const sample of track.samples) {
          const scene = SCENES[sample.ms < 2000 ? 0 : 1]
          expect(near(sample.faces[0], unit(scene.blue)), `${startMs}–${endMs} at ${sample.ms}`).toBeLessThan(0.01)
        }
        notes.push(`- the window ${startMs}–${endMs}: ms ${JSON.stringify(track.samples.map((s) => s.ms))}, each box its scene's`)
      }
    }, 60_000)

    it('a turned clip is answered in its UPRIGHT frame, and the wrong size is refused with both', async () => {
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'turned')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour' }, within })
      const ask = (path: string, extra: Partial<FacesParams>, what: string): Promise<FacesResult> =>
        inTime(client.request<FacesResult>(SIDECAR_METHODS.faces, params(path, extra)), within, what, client, cache)
      // Each clip its own key, as each file has its own size and mtime: one key would be one track.
      const plain = await readTrack((await ask(clips.boxes, { key: 'plain' }, 'the stand-in pass, plain')).track)

      // The plan's remux: the decoder delivers the picture on its side, 360×640, and the boxes go with it.
      const onSide = await ask(clips.turned, { width: 360, height: 640, key: 'turned' }, 'the stand-in pass, turned')
      expect([onSide.width, onSide.height]).toEqual([360, 640])
      const side = await readTrack(onSide.track)
      // A phone clip: stored on its side, turned back upright by its matrix — the same boxes as the plain clip.
      const upright = await ask(clips.phone, { width: 640, height: 360, key: 'phone' }, 'the stand-in pass, phone-shaped')
      expect(new Set([onSide.track, upright.track]).size).toBe(2)
      expect([onSide.cached, upright.cached]).toEqual([false, false])
      const phone = await readTrack(upright.track)
      expect(side.samples.length).toBe(plain.samples.length)
      expect(phone.samples.length).toBe(plain.samples.length)
      let worst = 0
      plain.samples.forEach((sample, i) => {
        expect(side.samples[i].faces.length).toBe(2)
        expect(phone.samples[i].faces.length).toBe(2)
        sample.faces.forEach((face, k) => {
          worst = Math.max(worst, near(side.samples[i].faces[k], turned(face)), near(phone.samples[i].faces[k], face))
        })
      })
      expect(worst).toBeLessThan(0.01)

      await expectRejection(
        inTime(client.request(SIDECAR_METHODS.faces, params(clips.turned, { width: 640, height: 360, key: 'turned' })), within, 'the wrong size refused', client, cache),
        RPC_ERRORS.internalError,
        /is 360×640 upright \(turned 270°\), but 640×360 was sent/
      )
      notes.push(`- turned and phone-shaped copies: every box within ${worst.toFixed(4)} of the plain clip's (turned, or as is)`)
    }, 60_000)

    it('a worker that aborts mid-pass is Unavailable with its code, its half-track removed, and the helper answers', async () => {
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'abort')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour', FORGE_FACES_WORKER_ABORT: '1' }, within })
      // Windows: CPython's docs say abort() exits 3; the UCRT may fast-fail with 0xC0000409 instead. Unmeasured, so either.
      const code = process.platform === 'win32' ? '(3|3221226505)' : '-6'
      await expectRejection(
        inTime(client.request(SIDECAR_METHODS.faces, params(clips.boxes)), within, 'the stand-in pass that aborts after its first frame', client, cache),
        RPC_ERRORS.unavailable,
        new RegExp(`^the face detector stopped \\(code ${code}\\)`)
      )
      expect(await readdir(join(cache, 'faces'))).toEqual([])
      expect((await client.request<{ pong: string }>(SIDECAR_METHODS.ping, { echo: 'after the abort' })).pong).toBe('after the abort')
    }, 60_000)

    it('a cancel mid-pass leaves no worker, no ffmpeg and no half-track', async () => {
      // An ffmpeg that writes down its own pid before becoming the real one (exec keeps the pid).
      let decoder = FFMPEG
      const pids = join(dir, 'ffmpeg-pids.txt')
      if (process.platform !== 'win32') {
        decoder = join(dir, 'ffmpeg-recording-its-pid.sh')
        await writeFile(decoder, `#!/bin/sh\necho $$ >> '${pids}'\nexec '${FFMPEG}' "$@"\n`)
        await chmod(decoder, 0o755)
      }
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'cancel')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour:80' }, within })
      const controller = new AbortController()
      const seen: number[] = []
      const request = client.request(SIDECAR_METHODS.faces, params(clips.long, { ffmpeg: decoder }), {
        signal: controller.signal,
        onProgress: (p) => {
          if (p !== null && p > 0 && p < 1) {
            seen.push(p)
            controller.abort()
          }
        }
      })
      await expectRejection(inTime(request, within, 'the first progress line (then the cancel)', client, cache), RPC_ERRORS.cancelled, /Cancelled/)
      expect(seen.length).toBeGreaterThan(0)
      expect(seen[0]).toBeLessThan(0.5)

      const workers = workerPids(client)
      expect(workers.length).toBe(1)
      /*
       * The client rejects a cancelled request at once; the helper stops its
       * worker after (stdin closed, then a kill past STOP_GRACE_S, 3 s). Left
       * running, the stand-in's pass is 100 frames at 80 ms, about 8 s: still
       * alive when this gives up.
       */
      expect(await until(() => !alive(workers[0]), 4000), `worker ${workers[0]}`).toBe(true)
      if (process.platform !== 'win32') {
        const decoders = (await readFile(pids, 'utf8')).trim().split('\n').map(Number)
        expect(decoders.length).toBe(1)
        expect(await until(() => !alive(decoders[0]), 2000), `ffmpeg ${decoders[0]}`).toBe(true)
      }
      // The half-track goes once the worker has (faces.py removes it after the wait).
      await until(async () => (await readdir(join(cache, 'faces'))).length === 0, 2000)
      expect(await readdir(join(cache, 'faces'))).toEqual([])
      expect((await client.request<{ pong: string }>(SIDECAR_METHODS.ping, { echo: 'after the cancel' })).pong).toBe('after the cancel')
      notes.push(`- cancel at ${seen[0]}: worker ${workers[0]} gone, its ffmpeg gone, the faces cache empty`)
    }, 60_000)

    it('a helper killed mid-pass leaves no worker, no ffmpeg and no half-track', async () => {
      /*
       * The helper's death reaches the worker only as the end of its stdin, and
       * then nobody else is left to remove the partial: before the worker
       * removed its own, `<track>.<pid>-<id>.part` stayed in the cache for
       * good (an app quit or a helper crash during any analysis), its name
       * carrying a pid no later helper has.
       */
      let decoder = FFMPEG
      const pids = join(dir, 'ffmpeg-pids-killed.txt')
      if (process.platform !== 'win32') {
        decoder = join(dir, 'ffmpeg-recording-its-pid-killed.sh')
        await writeFile(decoder, `#!/bin/sh\necho $$ >> '${pids}'\nexec '${FFMPEG}' "$@"\n`)
        await chmod(decoder, 0o755)
      }
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'killed')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour:80' }, within })
      const exited = new Promise<{ code: number | null; signal: string | null }>((done) => client.once('exit', done))
      let partial: string[] = []
      const request = client.request(SIDECAR_METHODS.faces, params(clips.long, { ffmpeg: decoder }), {
        onProgress: (p) => {
          if (p === null || p <= 0 || p >= 1 || partial.length) return
          partial = readdirSync(join(cache, 'faces'))
          ;(client as unknown as { child: { kill: (signal: string) => void } | null }).child?.kill('SIGKILL')
        }
      })
      await expectRejection(inTime(request, within, 'the first progress line (then the kill)', client, cache), RPC_ERRORS.internalError, /The AI helper stopped \(signal SIGKILL\)/)
      expect((await exited).signal).toBe('SIGKILL')
      // The half-track was there when the helper died: what is checked below is its removal.
      expect(partial.length, JSON.stringify(partial)).toBe(1)
      expect(partial[0]).toMatch(/\.json\.\d+-\d+\.part$/)

      const workers = workerPids(client)
      expect(workers.length).toBe(1)
      expect(await until(() => !alive(workers[0]), 4000), `worker ${workers[0]}`).toBe(true)
      if (process.platform !== 'win32') {
        const decoders = (await readFile(pids, 'utf8')).trim().split('\n').map(Number)
        expect(decoders.length).toBe(1)
        expect(await until(() => !alive(decoders[0]), 2000), `ffmpeg ${decoders[0]}`).toBe(true)
      }
      await until(async () => (await readdir(join(cache, 'faces'))).length === 0, 2000)
      expect(await readdir(join(cache, 'faces'))).toEqual([])
      notes.push(`- the helper SIGKILLed mid-pass: worker ${workers[0]} gone, its ffmpeg gone, ${partial[0]} removed by the worker`)
    }, 60_000)

    it('a stop mid-pass (an app quit) cancels the pass, and the helper exits by itself with no worker left', async () => {
      const within = deadlineIn(45_000)
      const cache = join(dir, 'cache', 'stopped')
      const client = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour:80' }, within })
      const exited = new Promise<{ code: number | null; signal: string | null }>((done) => client.once('exit', done))
      let began = 0
      const request = client.request(SIDECAR_METHODS.faces, params(clips.long), {
        onProgress: (p) => {
          if (p === null || p <= 0 || p >= 1 || began) return
          began = performance.now()
          client.stop()
        }
      })
      await expectRejection(inTime(request, within, 'the first progress line (then the stop)', client, cache), RPC_ERRORS.internalError, /shutting down/)
      // Not the SIGKILL client.stop() sends at 1.5 s: the cancel reached the pass, which stopped.
      expect(await exited).toMatchObject({ code: 0, signal: null })
      const took = performance.now() - began
      expect(took).toBeLessThan(1500)
      const workers = workerPids(client)
      expect(workers.length).toBe(1)
      expect(alive(workers[0]), `worker ${workers[0]}`).toBe(false)
      expect(await readdir(join(cache, 'faces'))).toEqual([])
      notes.push(`- a stop mid-pass: the helper exited by itself (code 0) ${Math.round(took)} ms after it, worker ${workers[0]} gone, the cache empty`)
    }, 60_000)

    it('without its model the work says so and the question answers, neither touching the network', async () => {
      const empty = join(dir, 'models-empty')
      await mkdir(empty, { recursive: true })
      // A dead proxy for every scheme: a fetch would fail loudly rather than quietly succeed.
      const dead = 'http://127.0.0.1:9'
      const client = await helper({
        models: empty,
        cache: join(dir, 'cache', 'no-model'),
        env: { HTTPS_PROXY: dead, https_proxy: dead, HTTP_PROXY: dead, http_proxy: dead, ALL_PROXY: dead, all_proxy: dead }
      })
      for (const ask of [{}, { download: false }]) {
        const status = await client.request<ModelStatus>(SIDECAR_METHODS.facesModel, ask)
        expect(status).toEqual({ present: false, bytes: 1_083_786, label: 'the face finder', host: 'storage.googleapis.com' })
      }
      await expectRejection(client.request(SIDECAR_METHODS.faces, params(clips.boxes)), RPC_ERRORS.unavailable, /^the face finder is not downloaded yet \(1,083,786 bytes from storage\.googleapis\.com\)/)
      expect(await readdir(empty)).toEqual([])
      expect(workerPids(client)).toEqual([])

      // And the models folder the other tests use answers present, by fetch_url's own name for the file.
      const seeded = await helper({ models, cache: join(dir, 'cache', 'no-model-2') })
      expect((await seeded.request<ModelStatus>(SIDECAR_METHODS.facesModel, {})).present).toBe(true)
      expect(modelPath.startsWith(join(models, 'files') + sep)).toBe(true)
    }, 60_000)

    it('the cache: the same key and settings answer from disk with no worker; any change runs one', async () => {
      const within = deadlineIn(100_000)
      const cache = join(dir, 'cache', 'cache')
      const first = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour' }, within })
      const made = await inTime(first.request<FacesResult>(SIDECAR_METHODS.faces, params(clips.boxes)), within, 'the stand-in pass that fills the cache', first, cache)
      expect(made.cached).toBe(false)
      const again = await inTime(first.request<FacesResult>(SIDECAR_METHODS.faces, params(clips.boxes)), within, 'the same request, from the cache', first, cache)
      expect(again).toEqual({ ...made, cached: true })

      // A helper whose every worker would abort: the same request still answers, so no worker ran…
      const aborting = await helper({ models, cache, env: { FORGE_FACES_WORKER_FAKE: 'colour', FORGE_FACES_WORKER_ABORT: '1' }, within })
      expect(await inTime(aborting.request<FacesResult>(SIDECAR_METHODS.faces, params(clips.boxes)), within, 'the cached answer beside an aborting worker', aborting, cache)).toEqual({ ...made, cached: true })
      expect(workerPids(aborting)).toEqual([])
      // …and each change to what the samples depend on misses the cache and runs one (which aborts).
      for (const change of [{ fps: 10 }, { edge: 480 }, { minScore: 0.75 }, { endMs: 3000 }, { key: '4000:1728912345679.5' }]) {
        await expectRejection(
          inTime(aborting.request(SIDECAR_METHODS.faces, params(clips.boxes, change)), within, `a cache miss (${JSON.stringify(change)}) that aborts`, aborting, cache),
          RPC_ERRORS.unavailable,
          /the face detector stopped/
        )
      }
      expect(workerPids(aborting).length).toBe(5)
    }, 120_000)
  },
  NEEDS
)

/* ------------------------------------------- the real detector, on drawn faces */

/**
 * A face the detector takes for one, scoring 0.8 to 0.95: ten ellipses, each a
 * centre and two half axes in units of the head's half height, and a colour.
 * Nobody's picture: none may be in the repository.
 */
const FACE: [number, number, number, number, [number, number, number]][] = [
  [0, -0.12, 0.86, 1.12, [60, 40, 30]],
  [0, 0, 0.72, 1, [224, 172, 140]],
  [-0.3, -0.18, 0.15, 0.08, [250, 250, 250]],
  [0.3, -0.18, 0.15, 0.08, [250, 250, 250]],
  [-0.3, -0.18, 0.07, 0.08, [30, 20, 20]],
  [0.3, -0.18, 0.07, 0.08, [30, 20, 20]],
  [-0.3, -0.36, 0.19, 0.04, [60, 40, 30]],
  [0.3, -0.36, 0.19, 0.04, [60, 40, 30]],
  [0, 0.12, 0.09, 0.2, [196, 140, 112]],
  [0, 0.5, 0.27, 0.08, [170, 60, 60]]
]

/** A 640×360 picture with a face at each `[x, y, half height]`, as a PPM file's bytes. */
function pictureOf(faces: [number, number, number][]): Buffer {
  const pixels = Buffer.alloc(640 * 360 * 3, 110)
  for (const [cx, cy, r] of faces)
    for (const [px, py, a, b, colour] of FACE)
      for (let y = 0; y < 360; y++)
        for (let x = 0; x < 640; x++)
          if (((x - cx - px * r) / (a * r)) ** 2 + ((y - cy - py * r) / (b * r)) ** 2 <= 1) pixels.set(colour, (y * 640 + x) * 3)
  return Buffer.concat([Buffer.from('P6 640 360 255\n'), pixels])
}

/**
 * Each scene: its faces, and what the detector said of them on the user's Mac
 * on 2026-12-25 (x, y, width, height in pixels of the 640×360 frame, and the
 * score), the two largest first. That it is what mediapipe said was measured
 * on two films of real people (workers/blaze_face.py), not on these.
 */
const DRAWN: { what: string; faces: [number, number, number][]; found: [number, number, number, number, number][] }[] = [
  { what: 'one face in the middle', faces: [[320, 180, 60]], found: [[275, 141, 91, 91, 0.9468]] },
  { what: 'three faces, of which the two largest are kept', faces: [[130, 180, 90], [350, 180, 60], [540, 180, 30]], found: [[56, 115, 144, 144, 0.8446], [303, 140, 92, 92, 0.8894]] },
  { what: 'a face past the top edge', faces: [[320, 40, 90]], found: [[246, 0, 151, 151, 0.9454]] },
  { what: 'nobody', faces: [], found: [] }
]

describeWithVenv(
  'vision.faces — the real detector on drawn faces',
  () => {
    let folder = ''
    let client: SidecarClient
    let upright = ''
    const FRAMES = 5

    beforeAll(async () => {
      folder = await outputDir('faces-drawn')
      const drawnModels = join(folder, 'models')
      const path = await python<string>('import json; from forge_sidecar.capabilities import faces; print(json.dumps(faces.model_path()))', {
        FORGE_MODELS_DIR: drawnModels
      })
      await mkdir(dirname(path), { recursive: true })
      await copyFile(SEED, path)
      const inputs: string[] = []
      for (const [i, scene] of DRAWN.entries()) {
        const picture = join(folder, `scene-${i}.ppm`)
        await writeFile(picture, pictureOf(scene.faces))
        inputs.push('-loop', '1', '-framerate', '5', '-t', '1', '-i', picture)
      }
      upright = join(folder, 'drawn.mp4')
      await ff(
        ...inputs, '-filter_complex', `${DRAWN.map((_, i) => `[${i}:v]`).join('')}concat=n=${DRAWN.length}:v=1[v]`, '-map', '[v]',
        '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv444p', upright
      )
      client = await helper({ models: drawnModels, cache: join(folder, 'cache') })
    }, 120_000)

    it('reads the downloaded file into the same model on every computer', async () => {
      const made = await python<string>(
        `import hashlib, json; from forge_sidecar.workers.tflite_onnx import onnx_from_tflite; print(json.dumps(hashlib.sha256(onnx_from_tflite(open(${JSON.stringify(SEED)}, "rb").read())).hexdigest()))`
      )
      expect(createHash('sha256').update(await readFile(SEED)).digest('hex')).toBe('3698b18f063835bc609069ef052228fbe86d9c9a6dc8dcb7c7c2d69aed2b181b')
      expect(made).toBe('06b3ce3e56f923500825b1c8872c8cf0176771263a5025d1c2dd5aa2b46c61a3')
    }, 60_000)

    it('finds each drawn face where it is drawn, and nobody where nobody is', async () => {
      const result = await client.request<FacesResult>(SIDECAR_METHODS.faces, params(upright, { key: 'drawn' }))
      expect(result).toMatchObject({ frames: FRAMES * DRAWN.length, withFace: FRAMES * (DRAWN.length - 1), detector: 'onnxruntime/blaze_face_full_range@1', cached: false })
      const { samples } = await readTrack(result.track)
      DRAWN.forEach((scene, i) => {
        for (const sample of samples.slice(i * FRAMES, (i + 1) * FRAMES)) {
          const said = JSON.stringify(sample.faces.map((f) => [f.x * 640, f.y * 360, f.width * 640, f.height * 360, f.score].map((v) => Math.round(v * 1000) / 1000)))
          expect(sample.faces.length, `${scene.what}: ${said}`).toBe(scene.found.length)
          sample.faces.forEach((face, k) => {
            expect(near(face, unit(scene.found[k].slice(0, 4) as Px)), `${scene.what}: ${said}`).toBeLessThan(0.01)
            expect(Math.abs(face.score - scene.found[k][4]), `${scene.what}: ${said}`).toBeLessThan(0.02)
          })
        }
      })
    }, 60_000)

    it('finds them in a phone clip, stored on its side and turned upright by its matrix', async () => {
      const sideways = join(folder, 'sideways.mp4')
      await ff('-i', upright, '-vf', 'transpose=clock', '-c:v', 'libx264', '-qp', '0', '-pix_fmt', 'yuv444p', sideways)
      const phone = join(folder, 'phone.mp4')
      await ff('-i', sideways, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', phone)
      const plain = await readTrack((await client.request<FacesResult>(SIDECAR_METHODS.faces, params(upright, { key: 'drawn' }))).track)
      const turned = await readTrack((await client.request<FacesResult>(SIDECAR_METHODS.faces, params(phone, { key: 'phone' }))).track)
      expect(turned.samples.map((s) => s.faces.length)).toEqual(plain.samples.map((s) => s.faces.length))
      turned.samples.forEach((sample, i) => sample.faces.forEach((face, k) => expect(near(face, plain.samples[i].faces[k]), `sample ${i}`).toBeLessThan(0.01)))
    }, 60_000)
  },
  { ...NEEDS, [`the model at ${SEED}`]: existsSync(SEED) }
)

/* ---------------------------------------------------- the user's suite */

describeWithVenv(
  'vision.faces on the user’s face fixture — the real detection',
  () => {
    let realDir = ''
    let client: SidecarClient
    const lines: string[] = []

    beforeAll(async () => {
      realDir = join(OUTPUT_ROOT, 'faces', 'real')
      await mkdir(realDir, { recursive: true })
      const realModels = join(realDir, 'models')
      await mkdir(realModels, { recursive: true })
      client = await helper({ models: realModels, cache: join(realDir, 'cache') })
      // The model: the measured copy when this Mac has it, else the product's own fetch (the Get press).
      const path = await python<string>('import json; from forge_sidecar.capabilities import faces; print(json.dumps(faces.model_path()))', {
        FORGE_MODELS_DIR: realModels
      })
      if (existsSync(SEED) && !existsSync(path)) {
        await mkdir(dirname(path), { recursive: true })
        await copyFile(SEED, path)
      }
      const status = await client.request<ModelStatus>(SIDECAR_METHODS.facesModel, { download: true })
      expect(status.present).toBe(true)
    }, 300_000)

    afterAll(async () => {
      if (realDir) await writeNote(realDir, ['# vision.faces on the face fixture', '', `    ${USER_COMMAND}`, '', ...lines])
    })

    function check(track: FacesTrack, minScore: number): void {
      let previous = -1
      for (const sample of track.samples) {
        expect(sample.ms).toBeGreaterThan(previous)
        previous = sample.ms
        expect(sample.faces.length).toBeLessThanOrEqual(2)
        sample.faces.forEach((f: FaceBox, k) => {
          for (const v of [f.x, f.y, f.width, f.height]) {
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(1)
          }
          expect(f.x + f.width).toBeLessThanOrEqual(1 + 1e-9)
          expect(f.y + f.height).toBeLessThanOrEqual(1 + 1e-9)
          expect(f.score).toBeGreaterThanOrEqual(minScore)
          if (k === 1) expect(f.width * f.height).toBeLessThanOrEqual(sample.faces[0].width * sample.faces[0].height)
        })
      }
    }

    it('finds the face on at least half the frames of the 4K original, at 5 fps and a 640 edge', async () => {
      const probe = JSON.parse(
        (await run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', FIXTURE])).stdout
      ) as { streams: { width: number; height: number }[] }
      const { width, height } = probe.streams[0]
      const began = performance.now()
      const result = await client.request<FacesResult>(SIDECAR_METHODS.faces, {
        path: FIXTURE, ffmpeg: FFMPEG, ffprobe: FFPROBE, width, height, fps: 5, edge: 640, key: 'fixture:2026-10-05'
      })
      const seconds = (performance.now() - began) / 1000
      const track = await readTrack(result.track)
      check(track, 0.5)
      const size = (await stat(result.track)).size
      lines.push(
        `- the original (${width}×${height}): ${result.withFace} of ${result.frames} samples with a face, in ${seconds.toFixed(1)} s; track ${size} B at ${result.track}`
      )
      expect(result.detector).toBe('onnxruntime/blaze_face_full_range@1')
      expect(result.withFace / result.frames).toBeGreaterThanOrEqual(0.5)
    }, 300_000)

    it('a phone-shaped copy, stored on its side and turned upright by its matrix, gives the same boxes', async () => {
      // Ten seconds at 640×360, then the same picture stored sideways (coded 360×640) with a matrix that turns it back.
      const small = join(realDir, 'small.mp4')
      await ff('-t', '10', '-i', FIXTURE, '-an', '-vf', 'scale=640:360', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', small)
      const sideways = join(realDir, 'sideways-coded.mp4')
      await ff('-i', small, '-vf', 'transpose=clock', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', sideways)
      const phone = join(realDir, 'phone.mp4')
      await ff('-i', sideways, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', phone)

      const ask = (path: string, key: string): Promise<FacesResult> =>
        client.request<FacesResult>(SIDECAR_METHODS.faces, { path, ffmpeg: FFMPEG, ffprobe: FFPROBE, width: 640, height: 360, fps: 5, edge: 640, key })
      const plain = await readTrack((await ask(small, 'small')).track)
      const turned = await readTrack((await ask(phone, 'phone')).track)
      check(plain, 0.5)
      check(turned, 0.5)
      expect(turned.samples.length).toBe(plain.samples.length)
      const pairs = plain.samples
        .map((s, i) => [s.faces[0], turned.samples[i].faces[0]] as const)
        .filter(([a, b]) => a !== undefined && b !== undefined)
      const off = pairs.map(([a, b]) => near(a, b))
      const worst = off.length ? Math.max(...off) : NaN
      const overlaps = pairs.map(([a, b]) => overlap(a, b))
      const least = overlaps.length ? Math.min(...overlaps) : NaN
      lines.push(
        `- the phone-shaped copy: ${pairs.length} of ${plain.samples.length} samples with a face in both; the first faces differ by at most ${worst.toFixed(4)} on an edge, and overlap by at least ${least.toFixed(3)} (IoU)`
      )
      expect(pairs.length).toBeGreaterThanOrEqual(plain.samples.length / 2)
      /*
       * The same face, by overlap: the detector's own jitter between two
       * encodes keeps the boxes well over half shared (measured 2026-10-13:
       * edges within 0.031, so the overlap stays above 0.8 on a face a tenth
       * of the frame wide), while a box in the coded frame of a turned clip,
       * or one not turned at all, shares nothing with the plain clip's.
       */
      expect(least).toBeGreaterThanOrEqual(0.5)
    }, 300_000)
  },
  {
    ...NEEDS,
    [`FORGE_FACES_REAL=1 (the run is: ${USER_COMMAND})`]: process.env.FORGE_FACES_REAL === '1',
    [`face fixture at ${FIXTURE}`]: existsSync(FIXTURE)
  }
)
