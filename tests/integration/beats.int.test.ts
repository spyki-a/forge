import { it, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { SidecarClient } from '../../src/main/sidecar/client'
import { attachHelperLog, reportFileToCi, withDeadline, type HelperLog } from './helperDiag'
import { PACK_UNDER_TEST, SIDECAR_DIR, VENV_PYTHON, describeWithVenv, launchFor } from './venv'

const FFMPEG = ffmpegInstaller.path

let dir = ''
let click = ''
let offsetBars = ''
let dropTrack = ''
let client: SidecarClient
let helperLog: HelperLog | null = null

/*
 * The first audio.beats call is numba's first compile of librosa's beat
 * tracker (cache=True: NUMBA_CACHE_DIR, under the cache folder). Measured
 * through the pack on the dev Mac, 2026-10-16 (FORGE_HELPER_PACK, pack 2,
 * this file's own calls, three cold runs and three warm): 7.2–7.8 s cold
 * (helper-cache/numba emptied first; by its stages, onsets to beat tracking
 * 3.1 s and beat tracking to the downbeat 3.3 s, both numba's compiles), 1.8–2.1 s
 * warm (the cache filled by the run before), about 0.1 s for every call after
 * the first in one helper; the hello 0.3–0.5 s. CI's Windows runner timed the
 * first call out at 240 s (run 38972858204) and passed the twelve calls after
 * it — thirty times the Mac's cold figure — so the call is now timed stage by
 * stage, from its own progress messages, and published.
 */
const MAC_REFERENCE = 'the dev Mac through pack 2 (2026-10-16): first call 7.2–7.8 s cold (onsets→beats 3.1 s, beats→downbeat 3.3 s), 1.8–2.1 s warm, later calls ~0.1 s, hello 0.3–0.5 s'
const timings: string[] = []
reportFileToCi('beats.int', () => (timings.length && PACK_UNDER_TEST ? [...timings, `for comparison, ${MAC_REFERENCE}`] : []))

/** Each progress message of one call with the seconds it came at, e.g. "tracking beats +0.84 s". */
function trail(): { onProgress: (p: number | null, message?: string) => void; said: () => string; began: number } {
  const began = performance.now()
  const seen: string[] = []
  return {
    began,
    onProgress: (_p, message) => seen.push(`${message ?? '?'} +${((performance.now() - began) / 1000).toFixed(2)} s`),
    said: () => seen.join(', ') || 'no progress yet'
  }
}

/**
 * A bar pattern with a loud kick on a known beat of every bar.
 *
 * `kickOn` is the grid index the kick falls on, so the downbeat phase can be
 * made deliberately non-zero — which is the case a naive `beats[::4]` gets
 * wrong, and the whole reason phase estimation exists.
 */
function writeBarPattern(path: string, bpm: number, seconds: number, kickOn: number): void {
  const sr = 44100
  const beat = 60 / bpm
  const total = Math.floor(sr * seconds)
  const data = Buffer.alloc(44 + total * 2)

  data.write('RIFF', 0)
  data.writeUInt32LE(36 + total * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sr, 24)
  data.writeUInt32LE(sr * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(total * 2, 40)

  for (let i = 0; i < total; i++) {
    const t = i / sr
    const index = Math.floor(t / beat)
    const phase = t % beat
    let value = 0
    if (phase < 0.05) {
      const envelope = 1 - phase / 0.05
      value =
        index % 4 === kickOn
          ? Math.sin(2 * Math.PI * 55 * t) * envelope * 0.95
          : Math.sin(2 * Math.PI * 2200 * t) * envelope * 0.22
    }
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2)
  }
  writeFileSync(path, data)
}

/**
 * A track with a deliberate structure: loud intro, quiet break, rising
 * build-up, then a heavy drop at a known time.
 */
function writeDropTrack(path: string, bpm: number, dropAtSeconds: number, seconds: number): void {
  const sr = 44100
  const beat = 60 / bpm
  const bar = beat * 4
  const total = Math.floor(sr * seconds)
  const data = Buffer.alloc(44 + total * 2)

  data.write('RIFF', 0)
  data.writeUInt32LE(36 + total * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sr, 24)
  data.writeUInt32LE(sr * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(total * 2, 40)

  const breakAt = dropAtSeconds - bar * 4
  const buildAt = dropAtSeconds - bar * 2

  for (let i = 0; i < total; i++) {
    const t = i / sr
    const index = Math.floor(t / beat)
    const phase = t % beat
    let gain = 0.55
    let bass = 0.5
    if (t >= breakAt && t < buildAt) {
      gain = 0.12
      bass = 0
    } else if (t >= buildAt && t < dropAtSeconds) {
      gain = 0.15 + ((t - buildAt) / (dropAtSeconds - buildAt)) * 0.5
      bass = 0
    } else if (t >= dropAtSeconds) {
      gain = 0.95
      bass = 1
    }

    let value = 0
    if (phase < 0.06) {
      const envelope = 1 - phase / 0.06
      if (index % 4 === 0 && bass > 0) {
        value += Math.sin(2 * Math.PI * 50 * t) * envelope * bass * 0.95
      }
      value += Math.sin(2 * Math.PI * 2000 * t) * envelope * gain * 0.3
    }
    // A riser sweeping upward through the build-up.
    if (t >= buildAt && t < dropAtSeconds) {
      const progress = (t - buildAt) / (dropAtSeconds - buildAt)
      value += Math.sin(2 * Math.PI * (400 + 2600 * progress) * t) * 0.28 * progress
    }
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2)
  }
  writeFileSync(path, data)
}

/** Ticks on every beat of 120, soft, and from this second on a bass and a chord that stay: they come in between two beats. */
function writeLateEntry(path: string, enters: number, seconds: number): void {
  const sr = 44100
  const total = sr * seconds
  const data = Buffer.alloc(44 + total * 2)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + total * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sr, 24)
  data.writeUInt32LE(sr * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(total * 2, 40)
  const tone = (hz: number, t: number): number => Math.sin(2 * Math.PI * hz * t)
  for (let i = 0; i < total; i++) {
    const t = i / sr
    const phase = t % 0.5
    let value = phase < 0.03 ? tone(1800, t) * (1 - phase / 0.03) * (Math.round((t - phase) * 2) % 4 === 0 ? 0.3 : 0.12) : 0
    if (t >= enters) value += tone(60, t) * 0.4 + (tone(220, t) + tone(277, t) + tone(330, t)) * 0.08
    data.writeInt16LE(Math.round(value * 32767), 44 + i * 2)
  }
  writeFileSync(path, data)
}

/** A click track at an exactly known tempo, so the result is checkable. */
function writeClickTrack(path: string, bpm: number, seconds: number): void {
  const sr = 44100
  const interval = 60 / bpm
  const total = Math.floor(sr * seconds)
  const data = Buffer.alloc(44 + total * 2)

  data.write('RIFF', 0)
  data.writeUInt32LE(36 + total * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sr, 24)
  data.writeUInt32LE(sr * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(total * 2, 40)

  for (let i = 0; i < total; i++) {
    const t = i / sr
    const phase = t % interval
    let value = 0
    if (phase < 0.02) {
      const envelope = 1 - phase / 0.02
      value = Math.sin(2 * Math.PI * 1800 * t) * envelope * 0.9
    }
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2)
  }
  writeFileSync(path, data)
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-beats-'))
  click = join(dir, 'click120.wav')
  writeClickTrack(click, 120, 8)
  offsetBars = join(dir, 'offset.wav')
  // Kick on grid beat 2 of each bar: the downbeat is deliberately not at index 0.
  writeBarPattern(offsetBars, 120, 12, 2)
  dropTrack = join(dir, 'drop.wav')
  writeDropTrack(dropTrack, 120, 16, 24)
  client = new SidecarClient({ cwd: SIDECAR_DIR, launch: launchFor(VENV_PYTHON), maxRestarts: 0 })
  helperLog = attachHelperLog(client, 'beats')
}, 120_000)

afterAll(async () => {
  client?.stop()
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

interface BeatResult {
  bpm: number
  beats: number[]
  downbeats: number[]
  onsets: number[]
  durationMs: number
  windowStartMs: number
  backend: string
  downbeatsInferred: boolean
  downbeatPhase: number
  energy: number[]
  tiers: number[]
  drops: { ms: number; score: number; hitMs?: number }[]
  buildups: { startMs: number; endMs: number; towardsMs: number }[]
  sections: number[]
  stopsMs?: number
  loop?: { fromMs: number; toMs: number }
}

/**
 * A song of `seconds`, 120 a minute from .5 s on: four bars of soft ticks and a
 * chord, and from 8.5 s the same four bars over and over with a kick and a
 * bass, no two of them alike. `ends`: what comes after it, as a phone records
 * the end of a reel: a sixth of a second of nothing, and its beginning again.
 * `alike`: the first four bars are the others, only quiet.
 */
function writeSong(path: string, seconds: number, ends: 'again' | 'silence' | 'nothing', alike = false): number {
  const sr = 44100
  const roots = [220, 174.6, 261.6, 196]
  const tone = (hz: number, t: number): number => Math.sin(2 * Math.PI * hz * t)
  const at = (t: number): number => {
    if (t < 0.5) return 0
    const beat = Math.floor((t - 0.5) * 2)
    const phase = (t - 0.5) % 0.5
    const root = roots[Math.floor(beat / 4) % 4]
    const chord = (tone(root, t) + tone(root * 1.26, t) + tone(root * 1.5, t)) * 0.05
    const tick = phase < 0.03 ? tone(1800, t) * (1 - phase / 0.03) * 0.15 : 0
    if (t < 8.5 && !alike) return chord + tick
    const kick = phase < 0.09 ? tone(55, phase) * (1 - phase / 0.09) * (beat % 4 === 0 ? 0.5 : 0.25) : 0
    return (chord * 1.6 + tick + kick + tone(root / 4, t) * 0.2) * (t < 8.5 ? 0.12 : 1)
  }
  const more = ends === 'again' ? 0.16 + 0.63 : ends === 'silence' ? 3 : 0
  const total = Math.floor(sr * (seconds + more))
  const data = Buffer.alloc(44 + total * 2)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + total * 2, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(sr, 24)
  data.writeUInt32LE(sr * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(total * 2, 40)
  for (let i = 0; i < total; i++) {
    const t = i / sr
    const value = t < seconds ? at(t) : ends === 'again' && t >= seconds + 0.16 ? at(t - seconds - 0.16 + 0.9) : 0
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2)
  }
  writeFileSync(path, data)
  return (total / sr) * 1000
}

/** A chorus made by copying: eight seconds of the loud of `writeSong` three times over, each with .4 s of nothing at its end. */
function writeCopied(path: string): void {
  writeSong(path, 24, 'nothing')
  const file = readFileSync(path)
  const second = 44100 * 2
  const round = Buffer.from(file.subarray(44 + 8.5 * second, 44 + 16.5 * second)).fill(0, 7.6 * second)
  for (const at of [0, 8, 16]) round.copy(file, 44 + at * second)
  writeFileSync(path, file)
}

describeWithVenv('audio.beats', () => {
  it('advertises the capability', async () => {
    const hello = await client.start()
    timings.push(`hello ${((helperLog?.helloMs ?? 0) / 1000).toFixed(2)} s`)
    expect(hello.capabilities).toContain('audio.beats')
  }, 120_000)

  it('finds the tempo of a known click track', async () => {
    await client.start()
    // The first call: numba compiles librosa's beat tracker unless its cache has it (see MAC_REFERENCE).
    const stages = trail()
    const result = await withDeadline(
      client.request<BeatResult>('audio.beats', { path: click, ffmpeg: FFMPEG }, { onProgress: stages.onProgress }),
      200_000,
      'the first audio.beats call (8 s click track)',
      () => `its stages so far: ${stages.said()}. ${helperLog?.describe(40) ?? 'no helper log'}`
    )
    timings.push(`first audio.beats call ${((performance.now() - stages.began) / 1000).toFixed(2)} s: ${stages.said()}`)
    // librosa's tempo estimate is within a few percent, not exact.
    expect(result.bpm).toBeGreaterThan(112)
    expect(result.bpm).toBeLessThan(128)
    expect(result.backend).toBe('librosa')
  }, 240_000)

  /*
   * A reel is built from the part of the song the user kept.
   *
   * Analysing the whole file spread a thirty-second selection of photos across
   * four minutes of audio the render would never reach — the bug this window
   * exists to close.
   */
  it('analyses only the requested window', async () => {
    await client.start()
    const stages = trail()
    const whole = await client.request<BeatResult>('audio.beats', {
      path: click,
      ffmpeg: FFMPEG
    }, { onProgress: stages.onProgress })
    timings.push(`the next call ${((performance.now() - stages.began) / 1000).toFixed(2)} s: ${stages.said()}`)
    const window = await client.request<BeatResult>('audio.beats', {
      path: click,
      ffmpeg: FFMPEG,
      startMs: 4000,
      endMs: 8000
    })

    expect(window.durationMs).toBeLessThan(whole.durationMs)
    expect(Math.abs(window.durationMs - 4000)).toBeLessThan(400)
    // Times are relative to the window, not the file — the caller owns where
    // the window sits on the timeline.
    expect(window.windowStartMs).toBe(4000)
    expect(Math.max(...window.beats)).toBeLessThanOrEqual(window.durationMs + 50)
  }, 240_000)

  it('places beats at the real interval, within visual-sync tolerance', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: click,
      ffmpeg: FFMPEG
    })

    expect(result.beats.length).toBeGreaterThan(10)
    const gaps = result.beats.slice(1).map((b, i) => b - result.beats[i])
    const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]
    // 120 BPM is a beat every 500ms; 30ms is well inside what reads as on-beat.
    expect(Math.abs(median - 500)).toBeLessThan(30)
  }, 240_000)

  it('returns beats in order and inside the media', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: click,
      ffmpeg: FFMPEG
    })
    for (let i = 1; i < result.beats.length; i++) {
      expect(result.beats[i]).toBeGreaterThan(result.beats[i - 1])
    }
    expect(Math.max(...result.beats)).toBeLessThanOrEqual(result.durationMs + 50)
  }, 240_000)

  it('flags downbeats as inferred, since librosa does not track metre', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: click,
      ffmpeg: FFMPEG
    })
    // Being honest about this matters: a caller must not treat guessed
    // downbeats as if they were detected.
    expect(result.downbeatsInferred).toBe(true)
    expect(result.downbeats.length).toBeLessThan(result.beats.length)
  }, 240_000)

  it('finds the downbeat phase when it is not at grid index 0', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: offsetBars,
      ffmpeg: FFMPEG
    })

    // Kicks land at 1000, 3000, 5000ms. A naive beats[::4] would put every
    // downbeat on a tick instead, and every structural cut with it.
    expect(result.downbeats.length).toBeGreaterThan(3)
    for (const downbeat of result.downbeats.slice(0, 4)) {
      const nearestKick = Math.round((downbeat - 1000) / 2000) * 2000 + 1000
      expect(Math.abs(downbeat - nearestKick)).toBeLessThan(60)
    }
  }, 240_000)

  it('spaces downbeats one bar apart', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: offsetBars,
      ffmpeg: FFMPEG
    })
    const gaps = result.downbeats.slice(1).map((d, i) => d - result.downbeats[i])
    const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]
    // A bar at 120 BPM is 2000ms.
    expect(Math.abs(median - 2000)).toBeLessThan(80)
  }, 240_000)

  it('finds a drop where the music actually drops', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: dropTrack,
      ffmpeg: FFMPEG
    })

    expect(result.drops.length).toBeGreaterThan(0)
    const nearest = result.drops.reduce((best, d) =>
      Math.abs(d.ms - 16_000) < Math.abs(best.ms - 16_000) ? d : best
    )
    // Landing on the wrong bar is worse than not finding it at all.
    expect(Math.abs(nearest.ms - 16_000)).toBeLessThan(600)
  }, 300_000)

  it('says when the sound of a drop comes in, though that is between two beats', async () => {
    await client.start()
    for (const enters of [15.73, 16.18]) {
      const path = join(dir, `late-${enters}.wav`)
      writeLateEntry(path, enters, 24)
      const { drops, beats } = await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })
      const [drop] = drops.filter((d) => Math.abs(d.ms - 16_000) < 600)
      // The beat it is put on is one of the beats, and far enough from the sound to be seen.
      expect(beats).toContain(drop.ms)
      expect(Math.abs(drop.ms - enters * 1000)).toBeGreaterThan(100)
      expect(Math.abs(drop.hitMs! - enters * 1000), `${enters}`).toBeLessThanOrEqual(15)
    }
  }, 300_000)

  it('says where a song is over that a phone recorded with its beginning after it, or silence, and where it can be played again', async () => {
    await client.start()
    for (const [ends, over, alike] of [['again', 21_100], ['silence', 21_100], ['nothing', undefined], ['silence', 21_100, true]] as const) {
      const path = join(dir, `song-${ends}.wav`)
      writeSong(path, 21.1, ends, alike)
      const { beats, downbeats, stopsMs, loop } = await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })
      if (over === undefined) expect(stopsMs, ends).toBeUndefined()
      else expect(Math.abs(stopsMs! - over), ends).toBeLessThanOrEqual(30)
      const { fromMs, toMs } = loop!
      // Left on a beat and taken up beside one that begins a bar, in the loud of it, and not past its end.
      expect(beats, ends).toContain(toMs)
      expect(Math.min(...downbeats.map((ms) => Math.abs(ms - fromMs))), ends).toBeLessThanOrEqual(80)
      expect(fromMs, ends).toBeGreaterThanOrEqual(8400)
      expect(toMs, ends).toBeLessThanOrEqual(21_120)
      // Four bars are one round of its chords: any other number of them changes the chord in the middle of one. To 10 ms, for a beat of the tracker's alone is up to 60 ms beside its sound.
      expect(Math.abs(toMs - fromMs - 8000), ends).toBeLessThanOrEqual(10)
    }
  }, 300_000)

  it('does not take a rest in a song for its end, though the beginning comes again after it', async () => {
    await client.start()
    const path = join(dir, 'copied.wav')
    writeCopied(path)
    const { stopsMs, loop } = await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })
    expect(Math.abs(stopsMs! - 23_600)).toBeLessThanOrEqual(30)
    expect(loop!.toMs).toBeGreaterThan(16_000)
  }, 300_000)

  it('leaves a song that fades out before it does', async () => {
    await client.start()
    const path = join(dir, 'fades.wav')
    writeSong(path, 24.5, 'nothing')
    const file = readFileSync(path)
    // Its last five seconds.
    for (let at = 19.5 * 44100; 46 + at * 2 <= file.length; at++) file.writeInt16LE(Math.round(file.readInt16LE(44 + at * 2) * (1 - (at / 44100 - 19.5) / 5) ** 1.5), 44 + at * 2)
    writeFileSync(path, file)
    const { loop } = await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })
    expect(loop!.toMs).toBeGreaterThan(16_300)
    // At 21 s it is half as loud.
    expect(loop!.toMs).toBeLessThan(21_000)
  }, 300_000)

  it('leaves the place on its beat where the sound says nothing clear: in hiss any place is a little liker by chance', () => {
    // Asked of the module itself: what the tracker makes of hiss would be no beat to hold it to.
    const asked = [
      'import numpy as np',
      'from forge_sidecar import again',
      'print([again._in_step((np.random.default_rng(seed).standard_normal(22050 * 20) * 0.1).astype("float32"), 22050, 20.0, 15.0, 5.0, 0.5) for seed in range(6)])'
    ].join('\n')
    const out = execFileSync(VENV_PYTHON, ['-B', '-c', asked], { cwd: SIDECAR_DIR, env: { ...process.env, NUMBA_CACHE_DIR: dir }, encoding: 'utf8' })
    expect(JSON.parse(out)).toEqual(Array(6).fill(5))
  }, 300_000)

  it('says nothing of it for what is too short, or silent', async () => {
    await client.start()
    const [brief, still] = [join(dir, 'brief.wav'), join(dir, 'still.wav')]
    writeClickTrack(brief, 120, 3)
    writeClickTrack(still, 120, 6)
    const file = readFileSync(still)
    writeFileSync(still, file.fill(0, 44))
    for (const path of [brief, still]) expect((await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })).loop).toBeUndefined()
  }, 300_000)

  it('finds the build-up leading into the drop', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: dropTrack,
      ffmpeg: FFMPEG
    })
    expect(result.buildups.length).toBeGreaterThan(0)
    // A riser has to END on the drop to work, so that edge is the one that matters.
    expect(Math.abs(result.buildups[0].endMs - 16_000)).toBeLessThan(600)
    expect(result.buildups[0].startMs).toBeLessThan(result.buildups[0].endMs)
  }, 300_000)

  it('finds no drop in music that has no structure', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: offsetBars,
      ffmpeg: FFMPEG
    })
    // A uniform bar pattern has nothing to find; inventing one would place
    // transitions and SFX at meaningless moments.
    expect(result.drops).toEqual([])
  }, 300_000)

  it('returns an energy tier per beat', async () => {
    await client.start()
    const result = await client.request<BeatResult>('audio.beats', {
      path: dropTrack,
      ffmpeg: FFMPEG
    })
    expect(result.tiers).toHaveLength(result.beats.length)
    expect(Math.max(...result.tiers)).toBeGreaterThan(Math.min(...result.tiers))
  }, 300_000)

  it('reports a missing file as an error rather than hanging', async () => {
    await client.start()
    await expect(
      client.request('audio.beats', { path: '/no/such.wav', ffmpeg: FFMPEG })
    ).rejects.toThrow()
  }, 120_000)
})
