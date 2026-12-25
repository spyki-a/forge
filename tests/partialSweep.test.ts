import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { HALF_PARTIAL, MODEL_PARTIAL, PARTIAL_LEFT_MS, sweepPartials } from '../src/main/cacheSweep'

/*
 * What the AI helper was writing when it was killed (main/cacheSweep.ts
 * `sweepPartials`): the halves of a split in `stems/`, a model half fetched in
 * `models/files/`. On the real file system, in this test's own folder. That the
 * shapes are the names the helper writes is asked of the real one in
 * tests/integration/splitJob.int.test.ts; the caches' own sweep is
 * tests/cacheSweep.test.ts.
 */

const HOUR = 60 * 60 * 1000
const now = Date.now()
const OLD = 25 * HOUR
const HALF = 'stems/0123456789abcdef.vocals.wav'
const MUSIC = 'stems/0123456789abcdef.music.wav'
const MODEL = 'models/files/3c4b5b9b05090fdf-UVR-MDX-NET-Inst_HQ_4.onnx'
const FACES = 'models/files/3698b18f063835bc-blaze_face_full_range.tflite'

let root = ''
let n = 0
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-partials-'))
})
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

function userData(files: Record<string, number>): { dir: string; left: () => string[] } {
  const dir = join(root, `u${n++}`)
  mkdirSync(dir)
  for (const [name, ms] of Object.entries(files)) {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, name)
    utimesSync(path, (now - ms) / 1000, (now - ms) / 1000)
  }
  const walk = (at: string, rel: string): string[] =>
    readdirSync(at).flatMap((name) => (statSync(join(at, name)).isDirectory() ? walk(join(at, name), `${rel}${name}/`) : [`${rel}${name}`]))
  return { dir, left: () => walk(dir, '').sort() }
}

describe('the AI helper’s half-written files', () => {
  it('go after a day, in both folders, and one that may still be written stays', async () => {
    expect(PARTIAL_LEFT_MS).toBe(24 * HOUR)
    const old = [`${HALF}.4242-7.part`, `${MUSIC}.4242-7.part`, `${MODEL}.4242-1.part`, `${FACES}.4242.part`]
    const young = [`${HALF}.4243-8.part`, `${MODEL}.4243-2.part`]
    const u = userData({ ...Object.fromEntries(old.map((name) => [name, OLD])), ...Object.fromEntries(young.map((name) => [name, 23 * HOUR])) })
    expect((await sweepPartials(u.dir, undefined, now)).sort()).toEqual([...old].sort())
    expect(u.left()).toEqual([...young].sort())
  })

  it('a finished file never goes, however old, nor anything the helper did not name', async () => {
    const keep = [
      // Finished: a project points at the halves, and the models are the person's download.
      HALF,
      MUSIC,
      MODEL,
      FACES,
      // Lyrics on the beat's and the URL tile's halves (main/stems.ts).
      'stems/0123456789abcdef.voice.wav',
      'stems/0123456789abcdef.instrumental.wav',
      'stems/0123456789abcdef.vocals.wav.part',
      'stems/0123456789abcdef.other.wav.4242-7.part',
      'stems/Bride.vocals.wav.4242-7.part',
      'stems/x.0123456789abcdef.vocals.wav.4242-7.part',
      'stems/0123456789abcdef.vocals.wav.4242-7.part.wav',
      // One folder's shape in another, and beside or below the two folders.
      'stems/3c4b5b9b05090fdf-model.onnx.4242-1.part',
      'models/files/0123456789abcdef.vocals.wav.4242-7.part',
      'models/3c4b5b9b05090fdf-model.onnx.4242-1.part',
      'models/files/deep/3c4b5b9b05090fdf-model.onnx.4242-1.part',
      'models/models--Systran--faster-whisper-small/blobs/3c4b5b9b05090fdf-a.4242-1.part',
      'voice/0123456789abcdef.vocals.wav.4242-7.part',
      '0123456789abcdef.vocals.wav.4242-7.part'
    ]
    const u = userData(Object.fromEntries(keep.map((name) => [name, OLD * 100])))
    // A folder of a half's name is not a file.
    mkdirSync(join(u.dir, `${MUSIC}.4242-7.part`))
    expect(await sweepPartials(u.dir, 0, now + HOUR)).toEqual([])
    expect(u.left()).toEqual([...keep].sort())
    expect(existsSync(join(u.dir, `${MUSIC}.4242-7.part`))).toBe(true)
  })

  it('no finished name has either shape', () => {
    for (const name of [HALF, MUSIC, MODEL, FACES].map((path) => path.split('/').pop()!)) {
      expect([HALF_PARTIAL.test(name), MODEL_PARTIAL.test(name)], name).toEqual([false, false])
    }
  })

  it('a stems folder that is a link is not read, and folders that are not there are no trouble', async () => {
    const elsewhere = userData({ [`${HALF}.4242-7.part`]: OLD })
    const u = userData({})
    symlinkSync(join(elsewhere.dir, 'stems'), join(u.dir, 'stems'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(await sweepPartials(u.dir, undefined, now)).toEqual([])
    expect(elsewhere.left()).toEqual([`${HALF}.4242-7.part`])
    expect(await sweepPartials(join(root, 'nothing-here'), undefined, now)).toEqual([])
  })

  it('says nothing: a name is nobody’s business', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    expect(await sweepPartials(userData({ [`${HALF}.4242-7.part`]: OLD }).dir, undefined, now)).toHaveLength(1)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('runs once at launch, and nothing waits for it', () => {
    const ipc = readFileSync(resolve(__dirname, '../src/main/ipc.ts'), 'utf8')
    expect([...ipc.matchAll(/sweepPartials\(/g)]).toHaveLength(1)
    expect(ipc).toContain("  void sweepPartials(app.getPath('userData'))\n")
  })
})
