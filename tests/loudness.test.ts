import { describe, it, expect } from 'vitest'
import {
  DEFAULT_LOUDNESS,
  LOUDNESS_TARGETS,
  MIX_METER,
  TRUE_PEAK_CEILING,
  gainGivenBack,
  gainToTarget,
  gainUnsquashed,
  isLoudnessTarget,
  limiterMayMiss,
  loudnessFilters,
  mixReader,
  type MixReading
} from '@shared/render/loudness'
import { buildRenderPlan } from '@shared/render/plan'
import { filterGraphOf } from '@shared/render/graphFile'
import { DEFAULT_SETTINGS, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

const FPS = 30

function project(over: { loudness?: number; withAudio?: boolean } = {}): Project {
  const { loudness, withAudio = true } = over
  const still: MediaAsset = {
    id: 'p', path: '/tmp/p.png', name: 'p.png', kind: 'image', durationFrames: FPS * 4,
    width: 160, height: 120, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  const sound: MediaAsset = {
    id: 'a', path: '/tmp/a.wav', name: 'a.wav', kind: 'audio', durationFrames: FPS * 4,
    width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 0
  }
  const base = {
    start: 0, duration: FPS * 4, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const clips: Clip[] = [{ id: 'pic', assetId: 'p', trackId: 'v1', ...base }]
  if (withAudio) clips.push({ id: 'snd', assetId: 'a', trackId: 'a1', ...base })
  const settings = { width: 160, height: 120, fps: FPS, sampleRate: 48000 }
  return {
    ...emptyProject(),
    settings: loudness === undefined ? settings : { ...settings, loudness },
    assets: [still, sound],
    clips
  }
}

describe('loudnessFilters', () => {
  it('emits nothing when normalisation is off', () => {
    expect(loudnessFilters(undefined, 48000)).toEqual([])
  })

  it('aims at the target and leaves a decibel of true-peak headroom', () => {
    const [filter] = loudnessFilters(-14, 48000)
    expect(filter).toContain('loudnorm=I=-14')
    expect(filter).toContain(`TP=${TRUE_PEAK_CEILING}`)
    expect(TRUE_PEAK_CEILING).toBeLessThan(0)
  })

  it('always pins the sample rate back afterwards', () => {
    /*
     * Not cosmetic. `loudnorm` resamples internally and emits 192 kHz —
     * measured on this build, every time, whatever went in. Without this every
     * export's audio would be 192 kHz instead of the project's own rate, four
     * times the samples into the AAC encoder, and disagreeing with
     * `settings.sampleRate` everywhere else in the app that reads it.
     */
    const filters = loudnessFilters(-14, 44100)
    expect(filters).toHaveLength(2)
    expect(filters[1]).toContain('sample_rates=44100')
  })

  it('pins the channel layout in the same breath', () => {
    /*
     * `loudnorm` followed by a bare `aresample` fails outright — "Cannot
     * select channel layout for the link between filters" — because nothing
     * downstream can work out what came out of it. Measured; it is a render
     * failure, not a warning.
     */
    expect(loudnessFilters(-14, 48000)[1]).toContain('channel_layouts=stereo')
  })

  it('refuses a target that is not a loudness', () => {
    for (const bad of [0, -100, 5, Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
      expect(loudnessFilters(bad as number | undefined, 48000)).toEqual([])
      expect(isLoudnessTarget(bad)).toBe(false)
    }
    expect(isLoudnessTarget(-14)).toBe(true)
    expect(isLoudnessTarget(-23)).toBe(true)
  })

  it('refuses a nonsense sample rate rather than emitting one', () => {
    expect(loudnessFilters(-14, 0)).toEqual([])
    expect(loudnessFilters(-14, Number.NaN)).toEqual([])
  })

  it('offers targets that are all valid targets', () => {
    for (const target of LOUDNESS_TARGETS) expect(isLoudnessTarget(target.lufs)).toBe(true)
    expect(LOUDNESS_TARGETS.some((t) => t.lufs === DEFAULT_LOUDNESS)).toBe(true)
  })
})

describe('the measured gain', () => {
  it('is one gain, then a limiter, and nothing that rides', () => {
    const filters = loudnessFilters(-14, 48000, 3.456)
    expect(filters[0]).toBe('volume=3.46dB')
    expect(filters.filter((f) => f.startsWith('volume='))).toHaveLength(1)
    expect(filters.join(',')).not.toMatch(/loudnorm|eval=frame|dynaudnorm|acompressor/)
    expect(filters.filter((f) => f.startsWith('alimiter='))).toHaveLength(1)
    // After the gain: before it, there is nothing over the ceiling to hold.
    expect(filters.findIndex((f) => f.startsWith('alimiter='))).toBeGreaterThan(0)
  })

  it('has the limiter hold under the ceiling, and never turn anything up by itself', () => {
    const limiter = loudnessFilters(-14, 48000, 3).find((f) => f.startsWith('alimiter='))!
    const limit = Number(/limit=([\d.]+)/.exec(limiter)![1])
    expect(20 * Math.log10(limit)).toBeLessThan(TRUE_PEAK_CEILING)
    expect(20 * Math.log10(limit)).toBeGreaterThan(TRUE_PEAK_CEILING - 1)
    expect(limiter).toContain('level=disabled')
  })

  it('takes off the clock what the limiter added to it and no more: a sound can begin after its picture', () => {
    const filters = loudnessFilters(-14, 48000, 3)
    const late = Number(/^atrim=start_sample=(\d+)$/.exec(filters.find((f) => f.startsWith('atrim='))!)![1])
    expect(filters.filter((f) => f.startsWith('asetpts='))).toEqual([`asetpts=PTS-${late}/SR/TB`])
  })

  it('puts the project’s rate and the layout back after it', () => {
    const last = loudnessFilters(-14, 44100, 3).at(-1)!
    expect(last).toContain('sample_rates=44100')
    expect(last).toContain('channel_layouts=stereo')
  })

  it('is nothing at all when there was nothing to measure, or no loudness is asked for', () => {
    expect(loudnessFilters(-14, 48000, null)).toEqual([])
    expect(loudnessFilters(undefined, 48000, 3)).toEqual([])
  })

  it('is the single pass when the mix was not measured', () => {
    expect(loudnessFilters(-14, 48000, undefined)).toEqual(loudnessFilters(-14, 48000))
    expect(loudnessFilters(-14, 48000, Number.NaN)[0]).toMatch(/^loudnorm=/)
    // A gain is a number and never text of its own.
    expect(loudnessFilters(-14, 48000, '3dB,amovie=x' as unknown as number).join(',')).not.toContain('amovie')
  })
})

/** What ffmpeg 4.4 printed for a measuring run of two clips, cut to its two summaries: the first is of the graph it built only to look at. */
const PRINTED = `[Parsed_ebur128_15 @ 0x11ff08c20] Summary:

  Integrated loudness:
    I:         -70.0 LUFS
    Threshold:   0.0 LUFS

  Loudness range:
    LRA:         0.0 LU
    Threshold:   0.0 LUFS
    LRA low:     0.0 LUFS
    LRA high:    0.0 LUFS

  True peak:
    Peak:       -inf dBFS
Stream mapping:
  Stream #0:0 (pcm_s16le) -> aformat
  ebur128 -> Stream #0:0 (pcm_s16le)
size=N/A time=00:00:02.90 bitrate=N/A speed= 165x
[Parsed_ebur128_15 @ 0x11ff0cf70] Summary:

  Integrated loudness:
    I:         -24.2 LUFS
    Threshold: -34.2 LUFS

  Loudness range:
    LRA:        20.0 LU
    Threshold: -44.2 LUFS
    LRA low:   -44.2 LUFS
    LRA high:  -24.2 LUFS

  True peak:
    Peak:       -5.9 dBFS
`

function read(text: string): MixReading | null {
  const reader = mixReader()
  for (const line of text.split('\n')) reader.line(line)
  return reader.reading()
}

/** One more graph's summary after those: ffmpeg builds the graph again when a sound changes part way (mono to stereo, another rate). */
const andThen = (lufs: string, peak: string): string => `[Parsed_ebur128_15 @ 0x11ff0d000] Summary:\n\n  Integrated loudness:\n    I:         ${lufs} LUFS\n\n  True peak:\n    Peak:       ${peak} dBFS\n`

describe('reading the measuring run', () => {
  it('takes the summary that heard something: the first is of a graph nothing was played through', () => {
    expect(read(PRINTED)).toEqual({ lufs: -24.2, peak: -5.9 })
  })

  it('has no reading of a mix heard in two pieces: neither piece says how loud the whole is', () => {
    // A joined MP3, as printed: ten loud seconds, then five quiet ones. The gain from the last alone put the file 5.6 LU over.
    expect(read(PRINTED + andThen('-47.2', '-46.5'))).toBeNull()
    expect(read(PRINTED + andThen('-24.2', '-5.9'))).toBeNull()
  })

  it('and reads it when only one of the pieces had a sound in it, with the highest peak of them all', () => {
    expect(read(PRINTED + andThen('-70.0', '-inf'))).toEqual({ lufs: -24.2, peak: -5.9 })
    // A last piece shorter than the meter's 0.4 s: no loudness of its own, and a peak that counts.
    expect(read(PRINTED + andThen('-70.0', '-0.3'))).toEqual({ lufs: -24.2, peak: -0.3 })
  })

  it('has no reading of a number it cannot read, which is not silence', () => {
    expect(read(PRINTED.replace('-24.2 LUFS\n    Threshold: -34.2', '-24,2 LUFS\n    Threshold: -34.2'))).toBeNull()
    expect(read(PRINTED.replace('-5.9', 'nan'))).toBeNull()
  })

  it('reads silence as silence, however the system writes minus infinity', () => {
    const silence = PRINTED.slice(0, PRINTED.indexOf('Stream mapping'))
    expect(read(silence)).toEqual({ lufs: -70, peak: -Infinity })
    expect(read(silence.replace('-inf', '-1.#J'))).toEqual({ lufs: -70, peak: -Infinity })
  })

  it('has no reading when a summary is missing or cut short', () => {
    expect(read('Stream mapping:\n  ebur128 -> Stream #0:0')).toBeNull()
    expect(read(PRINTED.slice(0, PRINTED.lastIndexOf('  True peak:')))).toBeNull()
  })

  it('is not taken in by a line that only holds the same words', () => {
    // A file's name is printed too, and the filter's own per-frame line has an `I:` in it.
    expect(read(`${PRINTED}Input #0, mov, from '/m/I: -3.0 LUFS'\n[Parsed_ebur128_5 @ 0x1] t: 0.4 M: -9.0 S:-120.7 I: -9.0 LUFS LRA: 0.0 LU`)).toEqual({ lufs: -24.2, peak: -5.9 })
  })
})

describe('the gain', () => {
  it('is the distance to the target', () => {
    expect(gainToTarget(-14, { lufs: -24.2, peak: -5.9 })).toBeCloseTo(10.2, 6)
    expect(gainToTarget(-14, { lufs: -9.5, peak: 0.2 })).toBeCloseTo(-4.5, 6)
  })

  it('is none for silence, and for a mix too short or too quiet to be measured', () => {
    expect(gainToTarget(-14, { lufs: -70, peak: -Infinity })).toBeNull()
    expect(gainToTarget(-14, { lufs: -70, peak: -20 })).toBeNull()
  })

  it('one that may not be squashed stops where the limiter would begin to hold it, and it too has none for silence', () => {
    // -1.7 is where it holds: 0.7 under the ceiling.
    expect(gainUnsquashed(-14, { lufs: -30, peak: -9.7 })).toBeCloseTo(8, 6)
    expect(gainUnsquashed(-14, { lufs: -20, peak: -30 })).toBeCloseTo(6, 6)
    // Too loud already: down to the target, as anything is.
    expect(gainUnsquashed(-23, { lufs: -18, peak: -4 })).toBeCloseTo(-5, 6)
    expect(gainUnsquashed(-14, { lufs: -70, peak: -Infinity })).toBeNull()
  })

  it('is asked about again only when the limiter could take more than half a unit', () => {
    // The song: turned down, its peaks nowhere near the ceiling.
    expect(limiterMayMiss({ lufs: -9.5, peak: 0.2 }, -4.5)).toBe(false)
    // Speech at -30 with peaks at -8: 16 dB up, the peaks 9 dB past the ceiling.
    expect(limiterMayMiss({ lufs: -30, peak: -8 }, 16)).toBe(true)
    // Half a decibel over can cost half a unit at the most.
    expect(limiterMayMiss({ lufs: -20, peak: -7.3 }, 6)).toBe(false)
  })

  it('gives back what the limiter took, and what it will take of that', () => {
    // Speech, measured: the limiter left it 0.6 short, and 0.65 dB more put it on the target.
    const speech = { lufs: -30, peak: -8 }
    const more = gainGivenBack(-14, speech, 16, { lufs: -14.6, peak: -1.7 }) - 16
    expect(more).toBeGreaterThan(0.6)
    expect(more).toBeLessThan(0.75)
    // Nothing was taken: nothing is given.
    expect(gainGivenBack(-14, speech, 16, { lufs: -14, peak: -1.7 })).toBe(16)
    expect(gainGivenBack(-14, speech, 16, { lufs: -13.9, peak: -1.7 })).toBe(16)
  })

  it('gives back no more than 3 dB ahead of time: a mix the limiter holds everywhere is not chased', () => {
    const drums = { lufs: -21.2, peak: -0.6 }
    expect(gainGivenBack(-14, drums, 7.2, { lufs: -16.5, peak: -1.7 })).toBeCloseTo(10.2, 6)
  })

  it('gives back all of what was lost, however much: a few hits had made the whole of a talk read loud', () => {
    // Talk at -30 with three loud hits in it, measured: 5.9 LU gone with the hits held. With 3 dB back the file was at -17.6, with all of it at -15.2.
    expect(gainGivenBack(-14, { lufs: -22.4, peak: 0.3 }, 8.4, { lufs: -19.9, peak: -1.7 })).toBeCloseTo(14.3, 6)
    // More lost than the peaks were over (talk at -44 with one hit): the same.
    expect(gainGivenBack(-14, { lufs: -14, peak: 0.2 }, 0, { lufs: -18.7, peak: -1.7 })).toBeCloseTo(4.7, 6)
  })
})

describe('the run that measures', () => {
  const BASE = {
    duration: FPS * 2, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }

  /** A graded picture with sound of its own, captions over it, music ducking under it and a voice, one muted clip among them. */
  function busy(loudness: number | undefined): Project {
    const p = project({ loudness })
    const film: MediaAsset = { ...p.assets[0], id: 'f', path: '/tmp/f.mp4', name: 'f.mp4', kind: 'video', fps: FPS, hasAudio: true }
    const lane = (id: string, duck: boolean): Project['tracks'][number] => ({ id, kind: 'audio', name: id, muted: false, hidden: false, locked: false, duck })
    return {
      ...p,
      tracks: [...p.tracks.filter((t) => t.kind === 'video'), lane('m1', true), lane('m2', false)],
      assets: [...p.assets, film],
      clips: [
        { id: 'still', assetId: 'p', trackId: 'v1', start: 0, ...BASE },
        { id: 'film', assetId: 'f', trackId: 'v1', start: FPS * 2, ...BASE, inPoint: 7, color: { brightness: 0.1, contrast: 1, saturation: 1 } },
        { id: 'quiet', assetId: 'a', trackId: 'm2', start: 0, ...BASE, muted: true },
        { id: 'music', assetId: 'a', trackId: 'm1', start: 0, ...BASE, duration: FPS * 4, keyframes: { volume: [{ frame: 0, value: 1 }, { frame: 30, value: 0.25 }] } },
        // Begins inside its file, at twice the speed: what is read of it is neither its place nor its length on the timeline.
        { id: 'other', assetId: 'a', trackId: 'm2', start: FPS, ...BASE, inPoint: 24, duration: 40, speed: 2, fadeIn: 6 }
      ]
    }
  }

  const REQUEST = { outputPath: '/tmp/x.mp4', captionOverlay: { listPath: '/tmp/list.txt', y: 0, height: 40 } }
  /** A graph's own sound: every chain that starts from a sound, with the input's number out of it. */
  const soundOf = (graph: string): string[] => graph.split(';').slice(graph.split(';').findIndex((c) => /^\[\d+:a\]/.test(c))).map((c) => c.replace(/^\[\d+:a\]/, '[in]'))

  it('hears the export’s own mix: chain for chain the same, range and gain too, with the meter at the end', () => {
    for (const range of [undefined, { start: 20, end: 100 }]) {
      for (const mixGain of [undefined, null, 4.5]) {
        const plan = buildRenderPlan({ project: busy(-14), range, mixGain, ...REQUEST })
        const exported = soundOf(filterGraphOf(plan.args))
        const heard = soundOf(filterGraphOf(plan.measure!))
        expect(exported.length).toBeGreaterThan(8)
        // The last chain is the finish: what the export lays on its mix, after the same trim, and then the meter.
        const finish = exported.at(-1)!.replace(/^\[amixed\]/, '').replace(/\[aout\]$/, '')
        const end = `atrim=end=${range ? '2.666667' : '4.000000'}`
        const last = heard.at(-1)!
        expect(last.endsWith(`${MIX_METER}[aout]`)).toBe(true)
        const laid = last.slice(0, -`${MIX_METER}[aout]`.length).split(',').filter((f) => f !== '' && !f.endsWith(end))
        if (range || mixGain !== null) {
          expect(heard.slice(0, -1)).toEqual(exported.slice(0, -1))
          expect(laid.join(',').replace(/^\[amixed\]/, '')).toBe(finish)
        } else {
          // Nothing laid on and nothing trimmed: the export's mix IS its output.
          expect(heard.slice(0, -1).map((c) => c.replace(/amixed/g, 'aout'))).toEqual(exported)
        }
      }
    }
  })

  it('hears nothing past the out point, where the file stops', () => {
    // One clip alone is not cut to the length of the edit, as a mix of several is.
    const graph = filterGraphOf(buildRenderPlan({ project: project({ loudness: -14 }), range: { start: 30, end: 60 }, outputPath: '/tmp/x.mp4', mixGain: null }).measure!)
    expect(graph.split(';').at(-1)).toBe(`[amixed]atrim=start=1.000000,asetpts=PTS-STARTPTS,atrim=end=1.000000,${MIX_METER}[aout]`)
  })

  it('opens the heard clips and nothing else, each from where the export reads it', () => {
    const plan = buildRenderPlan({ project: busy(-14), ...REQUEST, mixGain: null })
    const measure = plan.measure!
    /** Each input as it is opened: its `-ss`, unless it plays from its file's start, its `-t` and the file. */
    const opened = (args: string[]): string[] => args.flatMap((a, i) => (a === '-i' ? [args.slice(args[i - 4] === '-ss' ? i - 4 : i - 2, i + 2).join(' ')] : []))
    const heard = opened(measure)
    // Three, and not a word between them that is not theirs.
    expect(heard).toHaveLength(3)
    expect(measure.slice(4, measure.indexOf('-filter_complex')).join(' ')).toBe(heard.join(' '))
    // The input behind each chain is the one behind the same chain in the export, to the digit.
    const chains = (args: string[]): [string, string][] => [...filterGraphOf(args).matchAll(/\[(\d+):a\]([^;]+)/g)].map((m) => [m[2], opened(args)[Number(m[1])]])
    expect(chains(measure).map(([, input]) => input)).toEqual(heard)
    expect(chains(plan.args)).toEqual(chains(measure))
    // The cut one with its run-up, which its chain takes off, and all of the sound it plays at its speed.
    expect(heard[2]).toBe('-ss 0.600000 -t 2.866667 -i /tmp/a.wav')
    // The graph reads each of them once, and no picture at all.
    const graph = filterGraphOf(measure)
    expect([...graph.matchAll(/\[(\d+):([av])\]/g)].map((m) => m[1] + m[2])).toEqual(['0a', '1a', '2a'])
    expect(graph).not.toMatch(/scale=|overlay|format=(rgba|yuv)|color=/)
  })

  it('writes no file, and prints what the meter says', () => {
    const measure = buildRenderPlan({ project: busy(-14), ...REQUEST, mixGain: null }).measure!
    expect(measure.slice(-5)).toEqual(['-map', '[aout]', '-f', 'null', '-'])
    // The meter speaks at `info`; the export's own `error` would leave it silent.
    expect(measure[measure.indexOf('-loglevel') + 1]).toBe('info')
    expect(measure).not.toContain('-y')
  })

  it('is not there with loudness off, or with nothing to hear', () => {
    expect(buildRenderPlan({ project: busy(undefined), ...REQUEST }).measure).toBeNull()
    expect(buildRenderPlan({ project: project({ loudness: -14, withAudio: false }), outputPath: '/tmp/x.mp4' }).measure).toBeNull()
    const muted = project({ loudness: -14 })
    muted.clips[1] = { ...muted.clips[1], muted: true }
    expect(buildRenderPlan({ project: muted, outputPath: '/tmp/x.mp4' }).measure).toBeNull()
  })

  it('with loudness off a gain changes nothing: the graph is the one it always was', () => {
    for (const range of [undefined, { start: 20, end: 100 }]) {
      const off = buildRenderPlan({ project: busy(undefined), range, ...REQUEST }).args
      expect(buildRenderPlan({ project: busy(undefined), range, ...REQUEST, mixGain: 4.5 }).args).toEqual(off)
      expect(off.join(' ')).not.toMatch(/alimiter|ebur128|loudnorm/)
    }
  })
})

describe('loudness in the render plan', () => {
  it('normalises the finished mix, not each clip', () => {
    /*
     * The measurement is of everything together. Normalising a clip before the
     * music joins it would target a number that stops being true the moment
     * anything else is added.
     */
    const graph = buildRenderPlan({ project: project({ loudness: -14 }), outputPath: '/tmp/x.mp4' })
      .args.join(' ')
    expect(graph).toContain('loudnorm=I=-14')
    // Exactly once, at the end, on the mix — not once per clip.
    expect(graph.match(/loudnorm/g)).toHaveLength(1)
    expect(graph.indexOf('loudnorm')).toBeGreaterThan(graph.indexOf('[amixed]'))
    expect(graph).toContain('[aout]')
  })

  it('leaves the graph untouched when it is off', () => {
    const graph = buildRenderPlan({ project: project(), outputPath: '/tmp/x.mp4' }).args.join(' ')
    expect(graph).not.toContain('loudnorm')
    expect(graph).not.toContain('[amixed]')
  })

  it('never normalises silence', () => {
    /*
     * `loudnorm` measures silence at -inf LUFS, so asking it for a finite
     * target is a request to amplify nothing by an unbounded amount. A project
     * with no audio at all takes the `anullsrc` branch and must stay on it.
     */
    const graph = buildRenderPlan({
      project: project({ loudness: -14, withAudio: false }),
      outputPath: '/tmp/x.mp4'
    }).args.join(' ')
    expect(graph).toContain('anullsrc')
    expect(graph).not.toContain('loudnorm')
  })

  it('normalises a single audio clip too, not just a mix', () => {
    // One clip takes `mixFilters`' `anull` shortcut, which is a different
    // branch and the one a simple project actually uses.
    const graph = buildRenderPlan({ project: project({ loudness: -23 }), outputPath: '/tmp/x.mp4' })
      .args.join(' ')
    expect(graph).toContain('loudnorm=I=-23')
  })
})

describe('the default', () => {
  it('is on for a new project', () => {
    expect(DEFAULT_SETTINGS.loudness).toBe(DEFAULT_LOUDNESS)
    expect(emptyProject().settings.loudness).toBe(DEFAULT_LOUDNESS)
  })

  it('stays off for a project saved before it existed', () => {
    /*
     * The asymmetry is the point. Two exports landing at different levels is
     * the thing being fixed, so the default has to be on — but switching it on
     * for a project someone has already finished would change how it sounds
     * with nothing on screen to say why.
     */
    const old = project()
    expect(old.settings.loudness).toBeUndefined()
    expect(buildRenderPlan({ project: old, outputPath: '/tmp/x.mp4' }).args.join(' '))
      .not.toContain('loudnorm')
  })
})
