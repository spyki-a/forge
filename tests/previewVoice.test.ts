import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BAND_Q_DB, VOICES, pitchShiftLoop, voiceById, type VoiceId } from '@shared/render/voice'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * The voices as the preview plays them (fine-tuning Round 9): the numbers,
 * without a browser. tests/renderer/previewMixer.test.ts holds the wiring, and
 * tests/integration/voice.int.test.ts the export's own sound.
 */

const RATES = [48000, 44100]
const PITCHED = VOICES.filter((v) => !v.band)
const BANDED = VOICES.filter((v) => v.band)

it('every voice is a pitch or a band, never both: connectVoice wires one of the two', () => {
  expect(PITCHED.map((v) => v.id)).toEqual(expect.arrayContaining(['chipmunk', 'bright', 'deep', 'monster']))
  for (const v of VOICES) expect(v.band !== undefined, v.id).toBe(Math.abs(v.pitch - 1) < 0.001)
})

/** A sine through the four channels, the delays read between samples in a straight line as a DelayNode reads them. */
function shifted(pitch: number, rate: number, tone: number, seconds = 2): Float32Array {
  const { channels, length } = pitchShiftLoop(pitch, rate)
  const [delayA, gainA, delayB, gainB] = channels
  const input = Float32Array.from({ length: rate * seconds }, (_, n) => Math.sin((2 * Math.PI * tone * n) / rate))
  const read = (at: number): number => {
    if (at < 0) return 0
    const i = Math.floor(at)
    return input[i] * (1 - (at - i)) + (input[i + 1] ?? 0) * (at - i)
  }
  return input.map((_, n) => {
    const i = n % length
    return read(n - delayA[i] * rate) * gainA[i] + read(n - delayB[i] * rate) * gainB[i]
  })
}

/** The strongest frequency of the last second, looked for from 0.6 to 1.7 of `near`. */
function strongest(samples: Float32Array, rate: number, near: number): number {
  const from = samples.length - rate
  const power = (hz: number): number => {
    let [re, im] = [0, 0]
    for (let n = 0; n < rate; n++) {
      const w = samples[from + n] * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / rate))
      re += w * Math.cos((2 * Math.PI * hz * n) / rate)
      im += w * Math.sin((2 * Math.PI * hz * n) / rate)
    }
    return re * re + im * im
  }
  const best = (lo: number, hi: number, step: number): number => {
    let [at, top] = [lo, -1]
    for (let hz = lo; hz <= hi; hz += step) {
      const p = power(hz)
      if (p > top) [at, top] = [hz, p]
    }
    return at
  }
  // One second under a Hann window is 4 Hz wide, so steps of 2 cannot miss it.
  const rough = best(near * 0.6, near * 1.7, 2)
  return best(rough - 2, rough + 2, 0.5)
}

describe('the pitch shifter’s lap', () => {
  /*
   * 440 and 1000 Hz, within 3 percent. Not lower: the joins are blind, so a
   * steady tone below 300 Hz reads up to 6 percent off on correct numbers.
   */
  for (const rate of RATES) {
    it.each(PITCHED)(`$id moves a tone by its ratio, at its own level (${rate})`, ({ pitch }) => {
      for (const tone of [440, 1000]) {
        const out = shifted(pitch, rate, tone)
        const heard = strongest(out, rate, tone * pitch)
        expect(Math.abs(heard / (tone * pitch) - 1), `${tone} read ${heard}`).toBeLessThan(0.03)

        const window = Math.round(rate * 0.025)
        for (let at = rate; at + window <= out.length; at += window) {
          let sum = 0
          for (let n = at; n < at + window; n++) sum += out[n] ** 2
          const db = 10 * Math.log10((2 * sum) / window)
          expect(Math.abs(db), `${tone} at ${at}`).toBeLessThan(1.5)
        }

        // No click: nowhere is the wave bent more sharply than a few times what its own pitch bends it.
        const own = ((2 * Math.PI * tone * pitch) / rate) ** 2
        let sharpest = 0
        for (let n = rate; n < out.length - 1; n++) {
          sharpest = Math.max(sharpest, Math.abs(out[n + 1] - 2 * out[n] + out[n - 1]))
        }
        expect(sharpest / own, `${tone}`).toBeLessThan(3)
      }
    })

    it.each(PITCHED)(`$id’s two taps always make one, and each jumps only while it is silent (${rate})`, ({ pitch }) => {
      const { channels, length, maxDelay } = pitchShiftLoop(pitch, rate)
      const [delayA, gainA, delayB, gainB] = channels
      for (const c of channels) expect(c).toHaveLength(length)
      let worst = 0
      for (let i = 0; i < length; i++) worst = Math.max(worst, Math.abs(gainA[i] ** 2 + gainB[i] ** 2 - 1))
      // Squares, not a sum: this is equal power.
      expect(worst).toBeLessThan(0.001)

      const step = Math.abs(1 - pitch) / rate
      for (const [delay, gain] of [[delayA, gainA], [delayB, gainB]]) {
        let jumps = 0
        for (let i = 0; i < length; i++) {
          const next = (i + 1) % length // the lap's own end included
          expect(delay[i] >= 0 && delay[i] <= maxDelay * (1 + 1e-6)).toBe(true)
          // In a heard stretch the delay moves by exactly the ratio, sample by sample.
          if (gain[i] > 0 && gain[next] > 0) {
            const moved = (delay[next] - delay[i]) * Math.sign(1 - pitch)
            expect(Math.abs(moved - step)).toBeLessThan(1e-8)
          } else if (Math.abs(delay[next] - delay[i]) > step * 1.5) {
            jumps++
            // One side is shut and the other all but (the fade's first or last half step).
            expect(Math.min(gain[i], gain[next])).toBe(0)
            expect(Math.max(gain[i], gain[next])).toBeLessThan(0.005)
          }
        }
        expect(jumps).toBe(1)
      }
    })
  }

  it('is never more than a twenty-fifth of a second late', () => {
    for (const rate of RATES) for (const { pitch } of PITCHED) {
      expect(pitchShiftLoop(pitch, rate).maxDelay).toBeLessThan(0.04)
    }
  })
})

describe('the two band voices', () => {
  /** A BiquadFilterNode's own response in dB, from the Web Audio text: Q is decibels for these two types. */
  const response = (type: 'highpass' | 'lowpass', corner: number, q: number, hz: number, rate: number): number => {
    const w0 = (2 * Math.PI * corner) / rate
    const alpha = Math.sin(w0) / (2 * 10 ** (q / 20))
    const c = Math.cos(w0)
    const b = type === 'highpass' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [(1 - c) / 2, 1 - c, (1 - c) / 2]
    const a = [1 + alpha, -2 * c, 1 - alpha]
    const w = (2 * Math.PI * hz) / rate
    const size = (k: number[]): number =>
      Math.hypot(k[0] + k[1] * Math.cos(w) + k[2] * Math.cos(2 * w), k[1] * Math.sin(w) + k[2] * Math.sin(2 * w))
    return 20 * Math.log10(size(b) / size(a))
  }

  it('fall 3 dB at each corner, as ffmpeg’s q of 0.707 does', () => {
    for (const rate of RATES) for (const { id, band } of BANDED) {
      for (const [type, corner] of [['highpass', band!.low], ['lowpass', band!.high]] as const) {
        expect(response(type, corner, BAND_Q_DB, corner, rate), `${id} ${type}`).toBeCloseTo(-3.01, 2)
        // The two mistakes that sound plausible are nowhere near it.
        for (const wrong of [0.707, 1]) expect(response(type, corner, wrong, corner, rate)).toBeGreaterThan(0.5)
      }
    }
  })
})

describe('the export did not move', () => {
  const project = (voice?: VoiceId): Project => {
    const p = emptyProject()
    const asset = (over: Partial<MediaAsset>): MediaAsset => ({
      id: 'a', path: '/a.mp4', name: 'a', kind: 'video', durationFrames: 900,
      width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 1, ...over
    })
    const clip = (over: Partial<Clip>): Clip => ({
      id: 'c1', assetId: 'a', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 0.8,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      speed: 1.5, fadeIn: 5, fadeOut: 9, ...(voice ? { voice: { id: voice } } : {}), ...over
    })
    p.settings = { ...p.settings, fps: 30, sampleRate: 48000 }
    p.assets = [asset({}), asset({ id: 's', path: '/s.wav', kind: 'audio', hasVideo: false })]
    p.clips = [clip({}), clip({ id: 'c2', assetId: 's', trackId: 'a1', start: 30 })]
    return p
  }
  const chains = (voice?: VoiceId): string[] => {
    const args = buildRenderPlan({ project: project(voice), outputPath: '/o.mp4' }).args
    return args[args.indexOf('-filter_complex') + 1].split(';').filter((c) => /\[(va|aa)0\]$/.test(c) && c.includes('aformat'))
  }

  /** What stood between the speed and the level before the preview had a voice, written out by hand. */
  const VOICE_TEXT: Array<[VoiceId | undefined, string]> = [
    [undefined, ''],
    ['chipmunk', 'asetrate=74400,atempo=0.6452,aresample=48000,'],
    ['bright', 'asetrate=56640,atempo=0.8475,aresample=48000,'],
    ['deep', 'asetrate=40320,atempo=1.1905,aresample=48000,'],
    ['monster', 'asetrate=31680,atempo=1.5152,aresample=48000,'],
    ['phone', 'highpass=f=400,lowpass=f=3400,'],
    ['radio', 'highpass=f=200,lowpass=f=6000,']
  ]
  it.each(VOICE_TEXT)('%s, on a sped clip with fades, is the text it was', (voice, text) => {
    const chain =
      // Laid out on the film's own clock (plan.ts `addAudio`). Its 60 frames at 1.5x are three seconds of the file, and it plays from the file's start (`trimOpened`).
      'aformat=sample_fmts=fltp:channel_layouts=stereo,aresample=48000:async=1:min_hard_comp=0.03:first_pts=0,atrim=end=3.000000,atempo=1.5,' + text +
      'volume=0.8,afade=t=in:st=0:d=0.1667:curve=qsin,afade=t=out:st=1.7000:d=0.3000:curve=qsin'
    // Counted in samples, so the rate they are at is said behind it (loudness.int.test.ts hears why).
    const delay = `,adelay=${Array(8).fill('48000S').join('|')},aformat=sample_rates=48000`
    const found = chains(voice).map((c) => c.replace(/^\[\d+:a\]/, ''))
    expect(found).toEqual([`${chain}[va0]`, `${chain}${delay}[aa0]`])
  })

  it('and no voice is left out of that list', () => {
    expect(VOICE_TEXT.flatMap(([v]) => v ?? []).sort()).toEqual(VOICES.map((v) => v.id).sort())
  })
})

describe('the words of the Voice menu', () => {
  it('one line says the pitch voices are cleaner in the export, under None and above the first voice', () => {
    const menu = readFileSync(resolve(__dirname, '..', 'src/renderer/src/components/ClipMenu.tsx'), 'utf8')
    const line = 'Pitch sounds cleaner in the export'
    expect(menu.split(line)).toHaveLength(2)
    const at = menu.indexOf(line)
    const none = menu.indexOf('setVoice(target.clipId, null)')
    const first = menu.indexOf('{VOICES.map((voice)')
    expect(none).toBeGreaterThan(-1)
    expect(at).toBeGreaterThan(none)
    expect(first).toBeGreaterThan(at)
  })

  it('no hint carries a dash', () => {
    for (const v of VOICES) expect(v.hint, v.id).not.toMatch(/[\u2013\u2014]/)
    expect(voiceById('chipmunk')!.hint).toBe('Way up, the meme one')
    expect(voiceById('radio')!.hint).toBe('Broadcast, no deep bass, no air')
  })
})
