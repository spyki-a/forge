import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROP_SOUND_RULE, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { RenderOptions } from '../src/main/render/renderJob'

/*
 * An export hears its finished mix before it writes it (main/render/mixLoudness.ts).
 *
 * One pass of `loudnorm` rode its gain over what the person had drawn, so the
 * mix is measured first and one gain laid on the whole of it. Here ffmpeg is a
 * stand-in that prints what a case says it heard: how many runs there are,
 * what each is given, the bar, a cancel in either of them and the fallback.
 * The same through the real ffmpeg is tests/integration/loudness.int.test.ts.
 *
 * The steady analysis, which comes before it in the job, is a stand-in too:
 * its own tests are tests/steadyAnalysis.test.ts.
 */

type Heard = { lufs: number; peak: number } | 'fails' | 'prints nothing' | 'waits'

const ffmpeg = vi.hoisted(() => ({
  runs: [] as { kind: 'measure' | 'export'; script: string; scriptPath: string; args: string[]; outputPath: string | null; durationMs: number | null }[],
  heard: [] as unknown[],
  exportFails: false,
  cancelled: 0,
  /** Called once a measuring run has ended, while the job is putting its graph's file away. */
  ended: null as (() => void) | null
}))

/** The steady analysis: how many there were, and what a case does once it has its answer. */
const steady = vi.hoisted(() => ({ analyses: 0, answered: null as (() => void) | null }))
vi.mock('../src/main/render/steady', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/main/render/steady')>()),
  analyseSteady: (p: { clips: { id: string }[] }, _dir: string, onProgress: (f: number) => void) => {
    steady.analyses++
    return {
      promise: (async () => {
        for (const f of [0.4, 1]) {
          onProgress(f)
          await Promise.resolve()
        }
        steady.answered?.()
        return Object.fromEntries(p.clips.map((c) => [c.id, { kind: 'deshake' as const }]))
      })(),
      cancel: () => undefined
    }
  }
}))

vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { readFileSync: read, writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (o: { args: string[]; outputPath: string | null; durationMs: number | null; onProgress: (p: number, s: string | null) => void; onStderrLine?: (line: string) => void }) => {
      const scriptPath = o.args[o.args.indexOf('-filter_complex_script') + 1]
      const script = read(scriptPath, 'utf8')
      const measuring = script.includes('ebur128')
      ffmpeg.runs.push({ kind: measuring ? 'measure' : 'export', script, scriptPath, args: o.args, outputPath: o.outputPath, durationMs: o.durationMs })
      let stop: (err: Error) => void = () => undefined
      const stopped = new Promise<never>((_, reject) => (stop = reject))
      stopped.catch(() => undefined)
      const work = async (): Promise<void> => {
        o.onProgress(0.1, '9x')
        await Promise.resolve()
        o.onProgress(0.7, '9x')
        if (!measuring) {
          if (ffmpeg.exportFails) throw new Error('ffmpeg exited with code 1')
          write(o.args[o.args.length - 1], 'NEW')
        } else {
          const heard = ffmpeg.heard.shift() as Heard | undefined
          if (heard === undefined) throw new Error('a run nobody expected')
          if (heard === 'waits') return stopped
          if (heard === 'fails') throw new Error("/Users/me/Bride's day.mp4: No such file or directory")
          if (heard !== 'prints nothing') {
            for (const line of ['[Parsed_ebur128_5 @ 0x1] Summary:', '', `    I:         ${heard.lufs.toFixed(1)} LUFS`, `    Peak:      ${Number.isFinite(heard.peak) ? heard.peak.toFixed(1) : '-inf'} dBFS`]) o.onStderrLine?.(line)
          }
        }
        o.onProgress(1, '9x')
      }
      const promise = Promise.race([work(), stopped])
      const { ended } = ffmpeg
      if (measuring && ended) {
        void promise.then(async () => {
          for (let i = 0; i < 5; i++) await null
          ended()
        })
      }
      return {
        promise,
        cancel: () => {
          ffmpeg.cancelled++
          stop(new real.CancelledError())
        }
      }
    }
  }
})

const temp = mkdtempSync(join(tmpdir(), 'forge-mix-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

const FILM: MediaAsset = {
  id: 'v', path: "/media/Bride's day.mp4", name: "Bride's day.mp4", kind: 'video',
  durationFrames: 300, width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: true, size: 0
}
function project(loudness: number | undefined, over: Partial<Clip> = {}): Project {
  const clip: Clip = {
    id: 'a', assetId: 'v', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
  return { ...emptyProject(), settings: { ...emptyProject().settings, loudness }, assets: [FILM], clips: [clip] }
}

let n = 0
let warned: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  ffmpeg.runs.length = 0
  ffmpeg.heard.length = 0
  ffmpeg.exportFails = false
  ffmpeg.cancelled = 0
  ffmpeg.ended = null
  steady.analyses = 0
  steady.answered = null
  warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

/** An export into a folder of its own, over a file that was already there. */
async function start(p: Project, heard: Heard[], more: Partial<RenderOptions> & { mixGain?: number } = {}): Promise<{ handle: { promise: Promise<unknown>; cancel: () => void }; dir: string; tempDir: string; bar: number[]; speeds: (string | null)[] }> {
  const { startRender } = await import('../src/main/render/renderJob')
  ffmpeg.heard.push(...heard)
  const dir = join(temp, `out-${++n}`)
  const tempDir = join(temp, `tmp-${n}`)
  mkdirSync(dir)
  writeFileSync(join(dir, 'Final.mp4'), 'OLD')
  const bar: number[] = []
  const speeds: (string | null)[] = []
  const handle = startRender({ project: p, outputPath: join(dir, 'Final.mp4'), tempDir, ...more } as RenderOptions, (f, speed) => {
    bar.push(f)
    speeds.push(speed)
  })
  return { handle, dir, tempDir, bar, speeds }
}
const kinds = (): string[] => ffmpeg.runs.map((r) => r.kind)
const finish = (script: string): string => script.split(';').at(-1)!
const failure = (p: Promise<unknown>): Promise<Error | null> => p.then(() => null, (e: Error) => e)

describe('an export with a loudness', () => {
  it('hears the mix once when the gain keeps its peaks down, and lays that one gain on it', async () => {
    const { handle, dir, tempDir } = await start(project(-14), [{ lufs: -9.5, peak: 0.2 }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(finish(ffmpeg.runs[0].script)).not.toMatch(/volume=|alimiter|loudnorm/)
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=-4.50dB,')
    expect(ffmpeg.runs[1].script).toContain('alimiter=')
    expect(ffmpeg.runs[1].script).not.toMatch(/loudnorm|ebur128/)
    expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('NEW')
    expect(readdirSync(tempDir), 'both graphs’ files are gone').toEqual([])
    expect(warned).not.toHaveBeenCalled()
  })

  it('hears it again with the gain and the limiter on it when the peaks go past the ceiling, and gives back what that took', async () => {
    const { handle } = await start(project(-14), [{ lufs: -30, peak: -8 }, { lufs: -14.6, peak: -1.7 }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).toMatch(/volume=16\.00dB,.*alimiter=.*,ebur128=/)
    const gain = Number(/volume=([\d.]+)dB/.exec(finish(ffmpeg.runs[2].script))![1])
    expect(gain).toBeGreaterThan(16.55)
    expect(gain).toBeLessThan(16.8)
  })

  it('never hears it a third time, however far short it stays', async () => {
    const { handle } = await start(project(-14), [{ lufs: -21, peak: -0.6 }, { lufs: -18, peak: -1.7 }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'measure', 'export'])
    expect(finish(ffmpeg.runs[2].script)).toContain('volume=11.00dB,')
  })

  it('goes to the project’s own loudness, in one hearing and in two', async () => {
    const once = await start(project(-23), [{ lufs: -20, peak: -10 }])
    await once.handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=-3.00dB,')
    ffmpeg.runs.length = 0
    // 13 dB up puts its peaks 8.7 dB past where they are held; that took 1 LU, and 1 / (1 - 1/8.7) gives it back.
    const twice = await start(project(-23), [{ lufs: -36, peak: -6 }, { lufs: -24, peak: -1.7 }])
    await twice.handle.promise
    expect(kinds()).toEqual(['measure', 'measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=13.00dB,')
    expect(finish(ffmpeg.runs[2].script)).toContain('volume=14.13dB,')
  })

  it('has the bar’s clock in the project’s own frames', async () => {
    const slow = project(-14)
    const { handle } = await start({ ...slow, settings: { ...slow.settings, fps: 25 } }, [{ lufs: -20, peak: -10 }])
    await handle.promise
    // Ninety of them.
    expect(ffmpeg.runs.map((r) => r.durationMs)).toEqual([3600, 3600])
  })

  it('hands ffmpeg the sound alone, its graph in a file, with no file to write', async () => {
    const { handle, tempDir } = await start(project(-14), [{ lufs: -20, peak: -10 }], { range: { start: 30, end: 90 }, subtitlesPath: '/tmp/captions.ass', fontsDir: '/tmp/fonts' })
    await handle.promise
    const [measure, exported] = ffmpeg.runs
    expect(measure.args).not.toContain('-filter_complex')
    expect(measure.scriptPath.startsWith(join(tempDir, 'graph-'))).toBe(true)
    expect(measure.outputPath, 'nothing for the runner to remove').toBeNull()
    expect(measure.args.slice(-3)).toEqual(['-f', 'null', '-'])
    // Two seconds between the marks: the bar's clock.
    expect(measure.durationMs).toBe(2000)
    expect(measure.script).toContain('atrim=start=1.000000')
    expect(measure.script).not.toContain('captions')
    expect(exported.script).toContain('captions')
  })

  it('leaves a silent mix alone: no gain, no limiter, no loudnorm, and no word about it', async () => {
    const { handle } = await start(project(-14), [{ lufs: -70, peak: -Infinity }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(ffmpeg.runs[1].script).not.toMatch(/dB,|alimiter|loudnorm/)
    expect(warned).not.toHaveBeenCalled()
  })

  it('has its part of the bar: from the start, never back, and the speed is the export’s', async () => {
    const { handle, bar, speeds } = await start(project(-14), [{ lufs: -30, peak: -8 }, { lufs: -14.6, peak: -1.7 }])
    await handle.promise
    expect(bar[0]).toBeGreaterThan(0)
    expect(bar).toEqual([...bar].sort((a, b) => a - b))
    expect(bar.at(-1)).toBe(1)
    // Three marks from each of the two runs, all in the first twentieth; then the render's own.
    expect(bar.slice(0, 6).every((f) => f <= 0.05)).toBe(true)
    expect(bar[3]).toBeGreaterThan(bar[2])
    expect(bar[6]).toBeGreaterThan(0.05)
    expect(speeds.slice(0, 6)).toEqual([null, null, null, null, null, null])
    expect(speeds.at(-1)).toBe('9x')
  })
})

describe('an export with a steady clip in it', () => {
  const STEADY = { steadyDir: join(temp, 'steady') }

  it('is analysed, then heard, then written with the gain, and the bar goes on through all three', async () => {
    const { handle, bar } = await start(project(-14, { steady: true }), [{ lufs: -30, peak: -8 }, { lufs: -14.6, peak: -1.7 }], STEADY)
    await handle.promise
    expect(steady.analyses).toBe(1)
    expect(kinds()).toEqual(['measure', 'measure', 'export'])
    const { script } = ffmpeg.runs[2]
    expect(script).toContain('deshake')
    expect(Number(/volume=([\d.]+)dB/.exec(finish(script))![1])).toBeCloseTo(16.64, 1)
    // Two marks of the analysis, six of the two hearings, then the render's three.
    expect(bar).toHaveLength(11)
    expect(bar).toEqual([...bar].sort((a, b) => a - b))
    expect(bar.slice(0, 2)).toEqual([0.1, 0.25])
    expect(bar.slice(2, 8).every((f) => f > 0.25 && f <= 0.3)).toBe(true)
    expect(bar[8]).toBeGreaterThan(0.3)
    expect(bar.at(-1)).toBe(1)
  })

  it('cancelled as the analysis ends, is not listened to', async () => {
    let cancel = (): void => undefined
    steady.answered = () => cancel()
    const { handle, dir } = await start(project(-14, { steady: true }), [], STEADY)
    cancel = handle.cancel
    expect((await failure(handle.promise))?.name).toBe('CancelledError')
    expect(steady.analyses).toBe(1)
    expect(kinds(), 'no ffmpeg').toEqual([])
    expect(warned).not.toHaveBeenCalled()
    expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('OLD')
  })

  it('cancelled while it is listened to, stops that ffmpeg', async () => {
    const { handle } = await start(project(-14, { steady: true }), ['waits'], STEADY)
    await vi.waitFor(() => expect(kinds()).toEqual(['measure']))
    handle.cancel()
    expect(ffmpeg.cancelled).toBe(1)
    expect((await failure(handle.promise))?.name).toBe('CancelledError')
    expect(kinds()).toEqual(['measure'])
  })

  it('is not listened to with loudness off, and says nothing about it', async () => {
    const { handle, bar } = await start(project(undefined, { steady: true }), [], STEADY)
    await handle.promise
    expect(kinds()).toEqual(['export'])
    expect(ffmpeg.runs[0].script).not.toMatch(/loudnorm|alimiter|ebur128/)
    expect(warned).not.toHaveBeenCalled()
    // The render has all that the analysis left.
    expect(bar[2]).toBeCloseTo(0.25 + 0.75 * 0.1, 6)
  })
})

describe('an export with nothing but the sounds of props in it', () => {
  const PROP: MediaAsset = { ...FILM, id: 'prop', path: '/app/app_props/dog.png', name: 'dog', kind: 'image', fps: null, hasAudio: false }
  const BARK: MediaAsset = { ...FILM, id: 'bark', path: '/app/app_sounds/dog.wav', name: 'dog', kind: 'audio', hasVideo: false }
  /** The dog at 120 and its bark, after a talk of three seconds, or with no talk. */
  const barks = (talk: boolean): Project => {
    const p = project(-14)
    const dog = { ...p.clips[0], id: 'dog', assetId: 'prop', start: 120, duration: 60 }
    const bark = { ...dog, id: 'bark', assetId: 'bark', trackId: 'a1', duration: 30, forGraphic: 'dog', generatedBy: { rule: PROP_SOUND_RULE, reason: 'comes with the dog' } }
    return { ...p, assets: [FILM, PROP, BARK], clips: [...(talk ? p.clips : []), dog, bark] }
  }
  // The job looks for the props' own files, and leaves out a sound that is not there.
  beforeEach(() => {
    mkdirSync(join(temp, 'app_sounds'), { recursive: true })
    BARK.path = join(temp, 'app_sounds', 'dog.wav')
    writeFileSync(BARK.path, '')
  })

  it('is made louder until its highest peak is where the limiter would begin to hold it, and is heard once: 21 dB to the target, and room for 8.3', async () => {
    const { handle } = await start(barks(false), [{ lufs: -35, peak: -10 }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(ffmpeg.runs[1].args).toContain(BARK.path)
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=8.30dB,')
    expect(warned).not.toHaveBeenCalled()
  })

  it('and never past the target, however much room there is', async () => {
    const { handle } = await start(barks(false), [{ lufs: -20, peak: -30 }])
    await handle.promise
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=6.00dB,')
  })

  it('a part of it is as loud as it is in the whole', async () => {
    const { handle } = await start(barks(false), [{ lufs: -35, peak: -10 }], { range: { start: 100, end: 130 } })
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect([ffmpeg.runs[0].durationMs, ffmpeg.runs[1].durationMs]).toEqual([6000, 1000])
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=8.30dB,')
  })

  it('one that could not be heard is left as it is: a single pass would flatten it', async () => {
    const { handle } = await start(barks(false), ['fails'])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).not.toMatch(/loudnorm|alimiter|dB/)
  })

  it('with a talk in the film is, as ever', async () => {
    const { handle } = await start(barks(true), [{ lufs: -20, peak: -10 }])
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).toContain('volume=6.00dB,')
  })

  it('a part of that film where only the prop is heard is as loud as it is in the whole: the whole is what is listened to', async () => {
    const { handle } = await start(barks(true), [{ lufs: -20, peak: -10 }], { range: { start: 100, end: 180 } })
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    const [measure, exported] = ffmpeg.runs
    // The talk, which is over before the part begins, is heard for it and is not in it.
    expect([measure.args.includes(FILM.path), exported.args.includes(FILM.path)]).toEqual([true, false])
    // Six seconds of film, and eighty frames of it.
    expect([measure.durationMs, exported.durationMs]).toEqual([6000, 2667])
    expect(finish(exported.script)).toContain('volume=6.00dB,')
  })

  it('and when the whole could not be heard, the part is left as it is: a single pass would lift the bark alone', async () => {
    const { handle } = await start(barks(true), ['fails'], { range: { start: 100, end: 180 } })
    await handle.promise
    expect(kinds()).toEqual(['measure', 'export'])
    expect(finish(ffmpeg.runs[1].script)).not.toMatch(/loudnorm|alimiter|dB/)
  })
})

describe('an export that has nothing to measure', () => {
  it('starts its one ffmpeg at once: loudness off, or no sound to hear', async () => {
    for (const p of [project(undefined), project(-14, { muted: true })]) {
      ffmpeg.runs.length = 0
      const { handle } = await start(p, [])
      // Before any await of the job's: the synchronous start the queue relies on.
      expect(kinds()).toEqual(['export'])
      await handle.promise
      expect(kinds()).toEqual(['export'])
    }
  })

  it('takes no gain from the options a caller hands it: only what was heard', async () => {
    const off = await start(project(undefined), [], { mixGain: 40 })
    await off.handle.promise
    expect(ffmpeg.runs[0].script).not.toContain('dB')
    const on = await start(project(-14), [{ lufs: -20, peak: -12 }], { mixGain: 40 })
    await on.handle.promise
    expect(ffmpeg.runs.at(-1)!.script).toContain('volume=6.00dB,')
    // And nothing the caller sent was on the mix that was heard.
    expect(ffmpeg.runs.at(-2)!.script).not.toContain('40.00dB')
    const unheard = await start(project(-14), ['fails'], { mixGain: 40 })
    await unheard.handle.promise
    expect(ffmpeg.runs.at(-1)!.script).toContain('loudnorm=')
    expect(ffmpeg.runs.at(-1)!.script).not.toContain('dB')
  })

  it('refuses an edit it cannot plan at once, before its sound is listened to', async () => {
    const lost = { ...project(-14), assets: [] }
    await expect(start(lost, [])).rejects.toThrow(/missing asset/)
    expect(ffmpeg.runs).toEqual([])
  })
})

describe('when the mix cannot be measured', () => {
  for (const [what, heard, why] of [
    ['the run fails', ['fails'], 'the run failed'],
    ['it prints no loudness', ['prints nothing'], 'no one reading came out'],
    ['the second run fails, the first to use the limiter', [{ lufs: -30, peak: -8 }, 'fails'], 'the run failed']
  ] as [string, Heard[], string][]) {
    it(`${what}: the export is made in a single pass, with one line that names no file`, async () => {
      const { handle, dir, tempDir } = await start(project(-14), heard)
      await handle.promise
      expect(kinds()).toEqual([...heard.map(() => 'measure'), 'export'])
      expect(ffmpeg.runs.at(-1)!.script).toContain('loudnorm=I=-14:TP=-1:LRA=11')
      expect(ffmpeg.runs.at(-1)!.script).not.toContain('alimiter')
      expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('NEW')
      expect(warned).toHaveBeenCalledTimes(1)
      const line = warned.mock.calls[0].map(String).join(' ')
      expect(line).toMatch(/^\[forge\] the loudness of an export/)
      expect(line).toContain(`(${why})`)
      for (const part of ['Bride', '/', '.mp4', 'No such']) expect(line, part).not.toContain(part)
      expect(readdirSync(tempDir), 'the graphs’ files are gone').toEqual([])
    })
  }

  it('and a failed export is still a failed export', async () => {
    ffmpeg.exportFails = true
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { handle, dir } = await start(project(-14), [{ lufs: -20, peak: -10 }])
    expect((await failure(handle.promise))?.message).toBe('ffmpeg exited with code 1')
    expect(said).toHaveBeenCalledTimes(1)
    expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('OLD')
  })
})

describe('a cancel while the mix is measured', () => {
  for (const [what, heard] of [
    ['the first time', ['waits']],
    ['the second time', [{ lufs: -30, peak: -8 }, 'waits']]
  ] as [string, Heard[]][]) {
    it(`${what}: that ffmpeg is stopped, no export starts, and nothing is left behind`, async () => {
      const { handle, dir, tempDir } = await start(project(-14), heard)
      await vi.waitFor(() => expect(ffmpeg.runs).toHaveLength(heard.length))
      expect(existsSync(ffmpeg.runs.at(-1)!.scriptPath)).toBe(true)
      handle.cancel()
      expect((await failure(handle.promise))?.name).toBe('CancelledError')
      expect(ffmpeg.cancelled).toBe(1)
      expect(kinds()).toEqual(heard.map(() => 'measure'))
      expect(warned, 'a cancel is not a failure').not.toHaveBeenCalled()
      expect(readdirSync(dir)).toEqual(['Final.mp4'])
      expect(readFileSync(join(dir, 'Final.mp4'), 'utf8')).toBe('OLD')
      expect(readdirSync(tempDir)).toEqual([])
    })
  }

  it('between two runs, with no ffmpeg to stop: the next never starts', async () => {
    for (const heard of [[{ lufs: -30, peak: -8 }, { lufs: -14.6, peak: -1.7 }], [{ lufs: -20, peak: -10 }]] as Heard[][]) {
      ffmpeg.runs.length = 0
      ffmpeg.heard.length = 0
      ffmpeg.cancelled = 0
      let cancel = (): void => undefined
      ffmpeg.ended = () => cancel()
      const { handle, dir } = await start(project(-14), heard)
      cancel = handle.cancel
      expect((await failure(handle.promise))?.name).toBe('CancelledError')
      expect(ffmpeg.cancelled, 'it landed between them').toBe(0)
      expect(kinds()).toEqual(['measure'])
      expect(readdirSync(dir)).toEqual(['Final.mp4'])
      expect(warned).not.toHaveBeenCalled()
    }
  })
})
