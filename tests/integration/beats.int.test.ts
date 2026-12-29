import { it, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { planPieces } from '@shared/automation/beatCuts'
import { SidecarClient } from '../../src/main/sidecar/client'
import { attachHelperLog, reportFileToCi, withDeadline, type HelperLog } from './helperDiag'
import { band, dholInSix, evenBeats, Made, noBeat, RATE, ROOTS, threeThreeTwo, trailer, type Band } from './madeSongs'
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
 *
 * Since 2026-12-29 the beats are read by beat.py, which compiles nothing, and
 * that second stage is gone: on the dev Mac's venv, while it was busy, 14.3 s
 * cold became 10.6 and 3.7 s warm became 3.3. What numba still compiles is for
 * the onsets, the notes and the parts.
 */
const MAC_REFERENCE = 'the dev Mac through pack 2 (2026-10-16): first call 7.2–7.8 s cold (onsets→beats 3.1 s, beats→downbeat 3.3 s, a stage that is gone since 2026-12-29), 1.8–2.1 s warm, later calls ~0.1 s, hello 0.3–0.5 s'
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
  beatIs: 'steady' | 'changes' | 'none'
  sure: number
  per: 3 | 4
  barSure: number
  hits: { ms: number; strength: number; sharp: boolean; quietMs: number }[]
  attacks: { ms: number; strength: number }[]
  loud: { stepMs: number; of: number[] }
}

/**
 * How far what was found lies from the nearest of what is true, in ms, between
 * the first of that and the last: the tenth and the ninetieth of a hundred, and
 * the farthest. `count`: how many there are.
 */
function beside(found: readonly number[], true_: readonly number[]): { from: number; to: number; most: number; count: number } {
  const there = found.filter((ms) => ms > true_[0] * 1000 - 50 && ms < true_[true_.length - 1] * 1000 + 50)
  const of = there.map((ms) => true_.reduce((best, t) => (Math.abs(ms - t * 1000) < Math.abs(best) ? ms - t * 1000 : best), Infinity)).sort((a, b) => a - b)
  return { from: of[Math.floor(of.length * 0.1)], to: of[Math.ceil(of.length * 0.9) - 1], most: Math.max(...of.map(Math.abs)), count: of.length }
}
const middle = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const gapsOf = (ms: readonly number[]): number[] => ms.slice(1).map((b, i) => b - ms[i])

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
    // The first call: numba compiles librosa's onsets and notes unless its cache has them (see MAC_REFERENCE).
    const stages = trail()
    const result = await withDeadline(
      client.request<BeatResult>('audio.beats', { path: click, ffmpeg: FFMPEG }, { onProgress: stages.onProgress }),
      200_000,
      'the first audio.beats call (8 s click track)',
      () => `its stages so far: ${stages.said()}. ${helperLog?.describe(40) ?? 'no helper log'}`
    )
    timings.push(`first audio.beats call ${((performance.now() - stages.began) / 1000).toFixed(2)} s: ${stages.said()}`)
    // How exact the speed is, is asked of longer songs below: eight seconds of ticks are few.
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
      // The nearest of them, and not the one that begins a bar: the picture would change up to two beats beside the sound.
      expect(Math.abs(drop.ms - drop.hitMs!), `${enters}`).toBe(Math.min(...beats.map((ms) => Math.abs(ms - drop.hitMs!))))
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

  it('says so of a song that has a rest of its own too', async () => {
    await client.start()
    const path = join(dir, 'song-rests.wav')
    writeSong(path, 21.1, 'again')
    const file = readFileSync(path)
    writeFileSync(path, file.fill(0, 44 + 10 * 88_200, 44 + 10.4 * 88_200))
    expect(Math.abs((await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })).stopsMs! - 21_100)).toBeLessThanOrEqual(30)
  }, 300_000)

  it('does not take a rest in a song for its end, though the beginning comes again after it', async () => {
    await client.start()
    const path = join(dir, 'copied.wav')
    writeCopied(path)
    const { stopsMs, loop } = await client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG })
    expect(Math.abs(stopsMs! - 23_600)).toBeLessThanOrEqual(30)
    expect(loop!.toMs).toBeGreaterThan(16_000)
  }, 300_000)

  /* Nothing is heard between two claps, and a loop is its own beginning wherever it is. */
  it('does not say that a loop of dry drums is over while it plays on', async () => {
    const [claps, kit] = [new Made(30), new Made(30)]
    evenBeats(100, 30, 0.6).forEach((at) => claps.snare(at))
    evenBeats(124, 30, 0.1).forEach((at, i) => {
      if (i % 2 === 0) kit.kick(at)
      else kit.snare(at, 0.9)
    })
    for (const [name, song] of [['claps', claps], ['kit', kit]] as const) {
      const { beats, stopsMs } = await listen(song.write(join(dir, `${name}.wav`)))
      expect(beats.at(-1), name).toBeGreaterThan(29_000)
      expect(stopsMs ?? 30_000, name).toBeGreaterThan(29_000)
    }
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

  it('has nothing to compare when all of a song would be played again, and says nothing of that to the log', () => {
    const asked = [
      'import warnings',
      'import numpy as np',
      'from forge_sidecar import again',
      'song = np.sin(np.arange(22050 * 8) / 20).astype("float32") * 0.3',
      'warnings.filterwarnings("error", message="Mean of empty slice")',
      'print(again.song_loop(song, 22050, [i / 2 for i in range(17)], 0, 8.0, []) is not None)'
    ].join('\n')
    expect(execFileSync(VENV_PYTHON, ['-B', '-c', asked], { cwd: SIDECAR_DIR, env: { ...process.env, NUMBA_CACHE_DIR: dir }, encoding: 'utf8' }).trim()).toBe('True')
  }, 300_000)

  /*
   * A song of four minutes took the helper a gigabyte, most of it for what
   * librosa asks of the whole song at once. Counted is what numpy is given, which
   * is the same on every machine and grows as the song does: here for two minutes.
   */
  it('finds the tuning in pieces that librosa finds at once, and takes no more memory than it needs', () => {
    const asked = [
      'import json, sys, tracemalloc, wave',
      'import librosa, numpy as np',
      'from forge_sidecar import again',
      'from forge_sidecar.capabilities import beats',
      'song = np.frombuffer(wave.open(sys.argv[1]).readframes(10**9), "<i2").astype(np.float32) / 32768',
      // Longer than a piece of it, and most of it a little higher than its beginning.
      'higher = np.interp(np.arange(0, song.size, 1.005), np.arange(song.size), song).astype(np.float32)',
      'both = np.concatenate([song, higher, higher])',
      'heard = np.abs(librosa.stft(both, n_fft=2048, hop_length=512))',
      'tuned = [again.tuning(heard, 22050, 36), float(librosa.estimate_tuning(y=both, sr=22050, bins_per_octave=36))]',
      'kept = {}',
      'class Server:',
      '    def register(self, name, run): kept[name] = run',
      'class Context:',
      '    def progress(self, *said): pass',
      '    def raise_if_cancelled(self): pass',
      'beats.register(Server())',
      'asked = {"path": sys.argv[1], "ffmpeg": "ffmpeg"}',
      // Once without counting: numba compiles in the first call, and counted that takes half a minute.
      'beats._decode_mono = lambda *asked: song',
      'kept["audio.beats"](asked, Context())',
      'long = np.tile(song, 5)',
      'beats._decode_mono = lambda *asked: long',
      'tracemalloc.start()',
      'read = kept["audio.beats"](asked, Context())',
      'print(json.dumps({"tuned": tuned, "most": tracemalloc.get_traced_memory()[1] / 1e6, "beats": len(read["beats"]), "seconds": long.size / 22050}))'
    ].join('\n')
    const { song } = band(evenBeats(120, 24, 0), { seconds: 24 })
    song.chord(0, 113, 20, 2)
    const path = song.write(join(dir, 'long.wav'))
    const said = JSON.parse(execFileSync(VENV_PYTHON, ['-B', '-W', 'ignore', '-c', asked, path], { cwd: SIDECAR_DIR, env: { ...process.env, ...(PACK_UNDER_TEST ? { NUMBA_CACHE_DIR: dir } : {}) }, encoding: 'utf8' }))
    expect(said.seconds).toBeCloseTo(120, 0)
    expect(said.beats).toBeGreaterThan(230)
    expect(said.tuned[0]).toBe(said.tuned[1])
    expect(said.tuned[0]).not.toBe(0)
    // 128 MB as it is, 155 with the tuning found at once, 217 in the reader before this one.
    expect(said.most).toBeLessThan(141)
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

  /* The song was cut shorter than its clip, or the file has no more in it. Whoever reads the answer reads all of it. */
  it('answers in full for a part in which there is nothing', async () => {
    const [all, none] = [await client.request<BeatResult>('audio.beats', { path: click, ffmpeg: FFMPEG }), await client.request<BeatResult>('audio.beats', { path: click, ffmpeg: FFMPEG, startMs: 60_000, endMs: 70_000 })]
    expect(Object.keys(none).sort()).toEqual(Object.keys(all).filter((key) => key !== 'stopsMs' && key !== 'loop').sort())
    expect(none).toMatchObject({ durationMs: 0, beats: [], beatIs: 'none', tiers: [], drops: [], hits: [], loud: { of: [] } })
    for (const speed of [1, 1.25]) expect(planPieces(none, { fps: 30, frames: 90, pace: 'normal', speed }).pieces).toMatchObject([{ from: 0, frames: 90 }])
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

  /* From here on: songs made in the test, whose beats, bars and hits are known (madeSongs.ts). */

  const listen = async (path: string, part: { startMs?: number; endMs?: number } = {}): Promise<BeatResult> => {
    await client.start()
    return client.request<BeatResult>('audio.beats', { path, ffmpeg: FFMPEG, ...part })
  }
  const playedBy = (name: string, beats: number[], made: Band): { path: string; bars: number[] } => {
    const { song, bars } = band(beats, made)
    return { path: song.write(join(dir, `${name}.wav`)), bars }
  }

  it('reads the speed to a tenth of a beat a minute, and puts nine beats in ten within 5 ms of the sound', async () => {
    for (const [bpm, start, drums] of [[120, 0.37, 'rock'], [132, 0.11, 'rock'], [97.3, 0.52, 'rock'], [174, 0.2, 'breaks']] as const) {
      const beats = evenBeats(bpm, 26, start)
      const { path, bars } = playedBy(`steady-${bpm}`, beats, { seconds: 26, drums })
      const heard = await listen(path)
      expect(Math.abs(heard.bpm - bpm), `${bpm}: ${heard.bpm}`).toBeLessThan(0.1)
      const { from, to, count } = beside(heard.beats, beats)
      expect(from, `${bpm}`).toBeGreaterThanOrEqual(-5)
      expect(to, `${bpm}`).toBeLessThanOrEqual(5)
      expect(count, `${bpm}`).toBeGreaterThanOrEqual(beats.length - 2)
      expect([heard.beatIs, heard.per], `${bpm}`).toEqual(['steady', 4])
      expect(heard.sure, `${bpm}`).toBeGreaterThanOrEqual(0.35)
      expect(beside(heard.downbeats, bars).most, `${bpm}`).toBeLessThan(15)
    }
  }, 300_000)

  it('finds the beat after a silence, after a slow opening, and both speeds of a song that changes', async () => {
    const late = evenBeats(120, 30, 4.2)
    const pads = evenBeats(112, 36, 12.35)
    const { song } = band(pads, { seconds: 36 })
    for (let at = 0; at < 12; at += 2.3) song.chord(at, 110, 2.2, 1, 0.5, 0.5)
    const slow = Array.from({ length: 40 }, (_, i) => 0.3 + (i * 60) / 104)
    const both = [...slow, ...Array.from({ length: 50 }, (_, i) => slow[39] + 60 / 104 + (i * 60) / 138)]
    let turns: number[] = []
    for (const [name, path, true_, is] of [
      ['late', playedBy('late', late, { seconds: 30 }).path, late, 'steady'],
      ['pads', song.write(join(dir, 'pads-first.wav')), pads, 'steady'],
      ['both', playedBy('both', both, { seconds: 46 }).path, both, 'changes']
    ] as const) {
      const heard = await listen(path)
      const { from, to, count } = beside(heard.beats, true_)
      expect(from, name).toBeGreaterThanOrEqual(-5)
      expect(to, name).toBeLessThanOrEqual(5)
      expect(count, name).toBeGreaterThanOrEqual(true_.length - 3)
      expect(heard.beatIs, name).toBe(is)
      turns = heard.beats
    }
    // Both its speeds: the last of the three is the one that changes.
    const turn = slow[39] * 1000
    expect(Math.abs(middle(gapsOf(turns.filter((ms) => ms < turn))) - 60_000 / 104)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(middle(gapsOf(turns.filter((ms) => ms > turn + 1000))) - 60_000 / 138)).toBeLessThanOrEqual(1.5)
  }, 300_000)

  it('counts a waltz in three, with beat 1 right in every bar', async () => {
    for (const [bpm, first] of [[96, 0], [150, 1]] as const) {
      const { path, bars } = playedBy(`waltz-${bpm}`, evenBeats(bpm, 30, 0.25), { seconds: 30, drums: 'waltz', first })
      const heard = await listen(path)
      expect(heard.per, `${bpm}`).toBe(3)
      const { most, count } = beside(heard.downbeats, bars)
      expect(most, `${bpm}`).toBeLessThan(15)
      expect(count, `${bpm}`).toBeGreaterThanOrEqual(bars.length - 1)
    }
  }, 300_000)

  it('does not take a loud sound between two beats for the beat', async () => {
    const beats = evenBeats(124, 30, 0.3)
    const heard = await listen(playedBy('between', beats, { seconds: 30, drums: 'loud between' }).path)
    expect(Math.abs(heard.bpm - 124)).toBeLessThan(0.1)
    expect(beside(heard.beats, beats).most).toBeLessThan(10)
  }, 300_000)

  /*
   * These pull as hard at three halves of their speed as at their own: 88 was
   * read as 132, and a third of the cuts fell where nothing is played. The
   * kick, and not the louder snares beside it, is the beat.
   */
  it('reads a rhythm of three, three and two, and a dhol in six, at their own speed and on their own beat', async () => {
    for (const [bpm, { song, beats }] of [[88, threeThreeTwo(88, 28)], [100, threeThreeTwo(100, 28)], [84, dholInSix(84, 28)]] as const) {
      const heard = await listen(song.write(join(dir, `beside-${bpm}.wav`)))
      expect(Math.abs(heard.bpm - bpm), `${bpm}: ${heard.bpm}`).toBeLessThan(0.1)
      const { from, to } = beside(heard.beats, beats)
      expect(from, `${bpm}`).toBeGreaterThanOrEqual(-5)
      expect(to, `${bpm}`).toBeLessThanOrEqual(5)
      expect(heard.per, `${bpm}`).toBe(4)
    }
    // Two in which the drums are the beat though the deep comes in beside them: a bass that only swells, and a kick heard once in two beats.
    const [swells, once] = [new Made(24), new Made(28)]
    evenBeats(90, 24, 0.4).forEach((at) => {
      swells.snare(at, 0.8)
      swells.hat(at, 0.6)
      swells.chord(at + 1 / 6, 40, 0.35, 2, 0.2, 0.1)
    })
    evenBeats(84, 28, 0.4).forEach((at, i) => {
      once.snare(at, 0.9)
      once.hat(at, 0.8)
      if (i % 2 === 1) return
      once.kick(at + 45 / 84)
      once.bass(at + 45 / 84, i % 4 === 0 ? 55 : 65, 0.4, 0.8)
    })
    swells.write(join(dir, 'swells.wav'))
    once.write(join(dir, 'once.wav'))
    // Asked of the module itself: begun on another drum, a half, three quarters or two thirds of a beat late, it goes back to the beat, and begun on the beat it stays.
    const asked = [
      'import json, sys, wave',
      'import numpy as np',
      'from forge_sidecar import beat',
      'beside = []',
      'for path, bpm, start, part in json.loads(sys.argv[1]):',
      '    song = np.frombuffer(wave.open(path).readframes(10**9), "<i2").astype(np.float32) / 32768',
      '    ear, gap = beat.Ear(song), 60 / bpm',
      '    late = start + (np.arange(1, int((song.size / 22050 - start) / gap) - 1) + part) * gap',
      '    found = beat._on_the_beat(ear, beat._deep(ear), beat._pulse(ear), late)',
      '    beside.append(round(1000 * float(np.abs((found - start + gap / 2) % gap - gap / 2).max())))',
      'print(json.dumps(beside))'
    ].join('\n')
    const from = [[join(dir, 'beside-88.wav'), 88, 0.4, 1 / 2], [join(dir, 'beside-88.wav'), 88, 0.4, 3 / 4], [join(dir, 'beside-84.wav'), 84, 0.3, 2 / 3], [join(dir, 'beside-84.wav'), 84, 0.3, 0], [join(dir, 'swells.wav'), 90, 0.4, 0], [join(dir, 'once.wav'), 84, 0.4, 0]]
    expect(JSON.parse(execFileSync(VENV_PYTHON, ['-B', '-c', asked, JSON.stringify(from)], { cwd: SIDECAR_DIR, encoding: 'utf8' }))).toEqual([0, 0, 0, 0, 0, 0])
  }, 300_000)

  it('says when there is no beat', async () => {
    for (const [name, song] of [
      ['chords', noBeat(28, [], 3)],
      ['chords and blows', noBeat(28, [3.1, 6.2, 12.9, 15.8, 22.6], 5)],
      ['more of them', noBeat(28, [2.4, 6.8, 13, 16.9, 24.6], 12)]
    ] as const) {
      const heard = await listen(song.write(join(dir, `${name}.wav`)))
      expect(heard.sure, name).toBeLessThan(0.35)
      expect(heard.beatIs, name).toBe('none')
    }
  }, 300_000)

  /*
   * A person keeps ten seconds of a song. Here only a kick plays in them: which
   * one begins a bar is heard before them and after them alone.
   */
  it('counts the bars of a short part as the whole song has them, and tells only what lies in it', async () => {
    const beats = evenBeats(118, 58, 0.3)
    const bars = beats.filter((_, i) => i % 4 === 1)
    const song = new Made(58)
    beats.forEach((at, i) => {
      song.kick(at)
      song.hat(at + 30 / 118, 0.9)
      if (i % 4 !== 1 || (at > 22 && at < 35)) return
      const root = [110, 87.3, 130.8, 98][((i - 1) / 4) % 4]
      song.chord(at, root, 1.98)
      song.bass(at, root / 2, 1.98, 0.6)
    })
    song.voice(1, 57)
    const path = song.write(join(dir, 'part.wav'))
    for (const startMs of [23_000, 24_500]) {
      const heard = await listen(path, { startMs, endMs: startMs + 10_000 })
      expect([heard.durationMs, heard.windowStartMs]).toEqual([10_000, startMs])
      const inFile = heard.downbeats.map((ms) => ms + startMs)
      expect(beside(inFile, bars), `${startMs}`).toMatchObject({ count: bars.filter((at) => at * 1000 >= startMs && at * 1000 < startMs + 10_000).length })
      expect(beside(inFile, bars).most, `${startMs}`).toBeLessThan(30)
      expect(beside(heard.beats.map((ms) => ms + startMs), beats).most, `${startMs}`).toBeLessThan(30)
      const told = [heard.beats, heard.onsets, heard.hits.map((h) => h.ms), heard.attacks.map((a) => a.ms), heard.sections].flat()
      expect(Math.min(...told), `${startMs}`).toBeGreaterThanOrEqual(0)
      expect(Math.max(...told), `${startMs}`).toBeLessThanOrEqual(10_000)
      expect(heard.loud.of).toHaveLength(100)
      expect(heard.tiers).toHaveLength(heard.beats.length)
    }
    // Cut on a beat, and that a hair late: it begins with the beat all the same.
    const { beats: told } = await listen(path)
    for (const at of [told[50], told[77]]) {
      const heard = await listen(path, { startMs: at + 6, endMs: at + 10_006 })
      expect(heard.beats[0], `${at}`).toBeLessThan(5)
      expect(heard.beats[1], `${at}`).toBeGreaterThan(450)
    }
  }, 300_000)

  /*
   * The sound of a phone's film or of a screen recording often begins after its
   * picture, and a recorder loses pieces of it. Raw samples carry no clock: read
   * as they come, every beat after that is early by what is missing.
   */
  it('tells the times of the file, though its sound begins late or has holes, whole and in a part', async () => {
    const beats = evenBeats(109, 36, 0.3)
    const sound = playedBy('on-time', beats, { seconds: 36 }).path
    const film = (name: string, late: number, how: string[]): string => {
      const path = join(dir, name)
      execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=64x64:r=10:d=37', '-itsoffset', String(late), '-i', sound, '-map', '0:v', '-c:v', 'libx264', '-preset', 'ultrafast', ...how, path], { windowsHide: true })
      return path
    }
    // Four lost pieces of 60 ms: each less than the tenth of a second that ffmpeg writes by itself.
    const lost = [4.09, 7.93, 12.33, 15.63].map((t) => `not(between(t,${t},${t + 0.0599}))`).join('*')
    for (const [path, late] of [
      [film('late.mp4', 0.7, ['-map', '1:a', '-c:a', 'aac', '-b:a', '128k']), 0.7],
      [film('holes.mkv', 0, ['-filter_complex', `[1:a]asetnsamples=n=441,aselect='${lost}'[a]`, '-map', '[a]', '-c:a', 'pcm_s16le']), 0]
    ] as const) {
      for (const part of [{}, { startMs: 5000, endMs: 20_000 }, { startMs: 20_000.4, endMs: 35_000 }]) {
        const heard = await listen(path, part)
        const said = `${path.slice(dir.length + 1)} ${JSON.stringify(part)}`
        expect(Math.abs(heard.bpm - 109), said).toBeLessThan(0.1)
        expect(beside(heard.beats.map((ms) => ms + (part.startMs ?? 0)), beats.map((at) => at + late)).most, said).toBeLessThan(12)
        if (part.endMs) expect(heard.durationMs, said).toBe(Math.round(part.endMs - part.startMs))
      }
    }
  }, 300_000)

  it('finds where something big comes in, though that is beside the beat, and how long it was quiet before', async () => {
    const blows = [{ at: 9.13, quiet: 0.7 }, { at: 17.42, quiet: 0.8 }, { at: 26.06, quiet: 0.3 }, { at: 33.71, quiet: 1.2 }]
    const song = trailer(132, 37, blows)
    song.boom(0.05)
    const { hits, beats } = await listen(song.write(join(dir, 'trailer.wav')))
    for (const { at, quiet } of blows) {
      const hit = hits.reduce((best, h) => (Math.abs(h.ms - at * 1000) < Math.abs(best.ms - at * 1000) ? h : best))
      expect(Math.abs(hit.ms - at * 1000), `${at}`).toBeLessThanOrEqual(17)
      // Else a hit that was put on the beat would pass here.
      expect(Math.min(...beats.map((ms) => Math.abs(ms - at * 1000))), `${at}`).toBeGreaterThan(40)
      expect(hit.sharp, `${at}`).toBe(true)
      if (quiet >= 0.6) expect(hit.quietMs, `${at}`).toBeGreaterThanOrEqual(500)
    }
    const strongest = [...hits].sort((a, b) => b.strength - a.strength).slice(0, 4).map((h) => h.ms)
    expect(strongest.every((ms) => blows.some(({ at }) => Math.abs(ms - at * 1000) <= 17))).toBe(true)
    // What the file begins with, a blow here, has no moment before it to come in from; nor has what a part of it begins with.
    expect(Math.min(...hits.map((h) => h.ms))).toBeGreaterThan(100)
    const part = await listen(join(dir, 'trailer.wav'), { startMs: 9090, endMs: 19_090 })
    expect(part.hits[0].ms).toBeGreaterThan(100)
    expect(part.hits.some((h) => Math.abs(h.ms - (17_420 - 9090)) <= 17)).toBe(true)
    expect(hits.every((h) => h.strength > 0 && h.strength <= 1)).toBe(true)
  }, 300_000)

  /* What comes in is looked for a third of a second ahead, so a blow after a silence is seen from the silence too. */
  it('names no hit where nothing is heard, before a blow or between drums that stand alone', async () => {
    const blows = [{ at: 6.31, quiet: 0.7 }, { at: 13.02, quiet: 1.1 }, { at: 20.44, quiet: 1.6 }]
    const { hits } = await listen(trailer(118, 24, blows).write(join(dir, 'stops.wav')))
    for (const { at, quiet } of blows) {
      const near = hits.map((h) => h.ms - at * 1000).filter((late) => late > 50 - quiet * 1000 && late < 50)
      expect(near, `${at}`).toHaveLength(1)
      expect(Math.abs(near[0]), `${at}`).toBeLessThanOrEqual(17)
    }
    const alone = new Made(26)
    const drums = Array.from({ length: 11 }, (_, i) => 1.2 + 2 * i + 0.17 * (i % 3))
    drums.forEach((at) => alone.kick(at))
    // Nor before a short note that is no hit itself, but the one that comes after it.
    alone.kick(24.05, 0.6)
    alone.kick(24.34)
    const heard = (await listen(alone.write(join(dir, 'alone.wav')))).hits.map((h) => h.ms)
    expect(heard).toHaveLength(12)
    expect(beside(heard, [...drums, 24.34]).most).toBeLessThan(10)
    // A softer blow a third of a second before a loud one comes in by itself, and is one.
    const two = new Made(24)
    for (let at = 0; at < 24; at += 2) two.chord(at, 110, 2, 1, 0.02)
    const pairs = [6, 13, 19].map((at) => [at - 0.33, at])
    for (const [soft, loud] of pairs) {
      two.boom(soft, 0.5)
      two.boom(loud, 2)
    }
    const both = (await listen(two.write(join(dir, 'two-blows.wav')))).hits.map((h) => h.ms)
    for (const at of pairs.flat()) expect(both.filter((ms) => Math.abs(ms - at * 1000) < 10), `${at}`).toHaveLength(1)
  }, 300_000)

  /* A song stops for a second, plays one short note half a beat early, and then comes in: the note is the greater rise of the two. */
  it('takes a hit that does not stay for what it is, and names the one that comes after it', async () => {
    const beats = evenBeats(150, 28, 0.3)
    const comesIn = beats[32]
    // The farther one is found beside what comes after it, and both are that: one hit, not two.
    for (const early of [0.2, 0.29]) {
      const { song } = band(beats.filter((at) => at < comesIn - 1.1 || at >= comesIn), { seconds: 28 })
      const stops = Math.round((comesIn - 1) * 22050)
      song.x.fill(0, stops, Math.round((comesIn - 0.002) * 22050))
      song.drum(comesIn - early, 75, 0.025, 2)
      song.boom(comesIn)
      const { hits } = await listen(song.write(join(dir, `early-note-${early}.wav`)))
      const near = hits.filter((h) => Math.abs(h.ms - comesIn * 1000) < 300)
      expect(near, `${early}`).toHaveLength(1)
      expect(Math.abs(near[0].ms - comesIn * 1000), `${early}`).toBeLessThanOrEqual(17)
      // The quiet is the one before the note.
      expect(Math.abs(near[0].quietMs - (1 - early) * 1000), `${early}: ${near[0].quietMs}`).toBeLessThan(80)
    }
  }, 300_000)

  it('measures a waltz in bars of three when it looks for what leads into its drop', async () => {
    const comesIn = 21
    const song = new Made(32)
    evenBeats(120, 32, 0).forEach((at, i) => {
      const drops = at >= comesIn
      if (at < 9 || drops) {
        if (i % 3 === 0) song.kick(at)
        else song.snare(at, 0.35)
        song.bass(at, 55, 0.45, drops ? 1.4 : 0.5)
      }
      song.hat(at, at < 9 || drops ? 0.5 : 0.1 + (at - 9) / 24)
      if (i % 3 === 0) song.chord(at, 110 * [1, 1.189, 0.794][(i / 3) % 3], 1.45, at < 9 || drops ? 1 : 0.2 + (at - 9) / 20)
    })
    const { per, drops, buildups } = await listen(song.write(join(dir, 'waltz-drop.wav')))
    expect(per).toBe(3)
    expect(drops.some((d) => Math.abs(d.ms - comesIn * 1000) < 30)).toBe(true)
    // Four bars before it: twelve beats of half a second, not sixteen.
    const [towards] = buildups.filter((b) => Math.abs(b.towardsMs - comesIn * 1000) < 30)
    expect(Math.abs(towards.startMs - (comesIn - 6) * 1000)).toBeLessThan(30)
  }, 300_000)

  it('has one moment for a drop and for the hit that is heard there', async () => {
    const comesIn = 22
    // A quiet of eleven seconds, a snare, and the bang an eighth of a second after it: the level jumps the most at the bang.
    const stops = new Made(32)
    // And a bass that comes in under a band as loud as before: the level says nothing.
    const under = new Made(32)
    evenBeats(120, 32, 0).forEach((at, i) => {
      if (at < 11) {
        if (i % 2 === 0) stops.kick(at)
        else stops.snare(at, 0.6)
        stops.bass(at, 55, 0.45, 0.5)
      }
      if (at < 11 || at >= comesIn) stops.hat(at, 0.4)
      if (i % 4 === 0) stops.chord(at < comesIn ? at : at + 0.12, ROOTS[(i / 4) % 4] / (at < comesIn ? 1 : 2), 1.9, at < 11 ? 0.8 : at < comesIn ? 0.15 : 2, 0.02)
      under.snare(at, i % 2 === 1 ? 0.8 : 0.4)
      under.hat(at, 0.4)
      if (i % 4 === 0) under.chord(at, 2 * ROOTS[(i / 4) % 4], 1.95, 2, 0.02)
      if (at >= comesIn) under.bass(at, 55, 0.45, 1.5)
    })
    stops.snare(comesIn, 0.5)
    stops.boom(comesIn + 0.12, 1.5)
    under.kick(comesIn)
    for (const [name, song] of [['stops-first', stops], ['under', under]] as const) {
      const { drops, hits } = await listen(song.write(join(dir, `${name}.wav`)))
      const near = hits.filter((h) => Math.abs(h.ms - comesIn * 1000) < 200)
      expect(near, name).toHaveLength(1)
      expect(Math.abs(near[0].ms - comesIn * 1000), name).toBeLessThanOrEqual(17)
      expect(drops.filter((d) => Math.abs(d.ms - comesIn * 1000) < 200).map((d) => d.hitMs), name).toEqual([near[0].ms])
    }
  }, 300_000)

  it('ends a build-up on the drop it leads to, though that comes in a beat before the bar', async () => {
    const comesIn = 21.5
    const song = new Made(34)
    evenBeats(120, 34, 0).forEach((at, i) => {
      const drops = at >= comesIn
      const grows = at < 11 || drops ? 0 : (at - 11) / 11
      if (at < 11 || drops) {
        if (i % 2 === 0) song.kick(at, i % 4 === 0 ? 1 : 0.8)
        else song.snare(at, 0.6)
        song.bass(at, 55, 0.45, drops ? 1.5 : 0.4)
      }
      song.hat(at, grows ? 0.1 + 0.5 * grows : 0.5)
      if (i % 4 === 0) song.chord(at, ROOTS[(i / 4) % 4], 1.95, grows ? 0.2 + 0.7 * grows : 1)
    })
    const { downbeats, drops, buildups } = await listen(song.write(join(dir, 'beat-before.wav')))
    const [drop] = drops.filter((d) => Math.abs(d.ms - comesIn * 1000) < 30)
    expect(downbeats).not.toContain(drop.ms)
    expect(buildups.map((b) => [b.endMs, b.towardsMs])).toContainEqual([drop.ms, drop.ms])
    expect(buildups).toHaveLength(1)
  }, 300_000)

  it('says how loud a song is against itself, and where each sound begins', async () => {
    const beats = evenBeats(120, 24, 0.25)
    const make = (): Made => {
      const { song } = band(beats, { seconds: 24 })
      // Its first half is played softly.
      for (let i = 0; i < 12 * 22050; i++) song.x[i] *= 0.2
      return song
    }
    const [full, soft] = [await listen(make().write(join(dir, 'full.wav'))), await listen(make().write(join(dir, 'soft.wav'), 0.25))]
    expect(full.loud.stepMs).toBe(100)
    expect(full.loud.of).toHaveLength(240)
    // The same song 12 dB quieter is as loud to itself.
    expect(Math.max(...full.loud.of.map((v, i) => Math.abs(v - soft.loud.of[i])))).toBeLessThanOrEqual(0.02)
    expect(middle(full.loud.of.slice(0, 110))).toBeLessThan(0.35)
    expect(middle(full.loud.of.slice(130))).toBeGreaterThan(0.75)
    for (const { attacks } of [full, soft]) {
      expect(Math.min(...gapsOf(attacks.map((a) => a.ms)))).toBeGreaterThanOrEqual(60)
      expect(attacks.every((a) => a.strength > 0 && a.strength <= 1)).toBe(true)
      // Each beat has its drum: that is what tells a cut that something is heard there.
      const heard = beats.filter((at) => attacks.some((a) => Math.abs(a.ms - at * 1000) <= 10 && a.strength > 0.4))
      expect(heard.length).toBeGreaterThanOrEqual(beats.length * 0.95)
    }
  }, 300_000)

  it('says how loud it is at a moment, not a little before it or after it', async () => {
    const song = new Made(20)
    for (let i = 0; i < song.x.length; i++) song.x[i] = Math.sin(i / 12) * (i >= 10 * RATE && i < 15 * RATE ? 1 : 0.1)
    const { of } = (await listen(song.write(join(dir, 'steps.wav')))).loud
    // Over .4 s with the moment in its middle: a tenth of a second of the loud in it is heard, and it is over as soon.
    expect([98, 152].map((i) => of[i] < 0.1)).toEqual([true, true])
    expect([99, 151].map((i) => of[i] > 0.5 && of[i] < 0.9)).toEqual([true, true])
    expect(Math.min(...of.slice(102, 149))).toBeGreaterThan(0.95)
  }, 300_000)

  it('reports a missing file as an error rather than hanging', async () => {
    await client.start()
    await expect(
      client.request('audio.beats', { path: '/no/such.wav', ffmpeg: FFMPEG })
    ).rejects.toThrow()
  }, 120_000)
})
