import { describe, it, expect } from 'vitest'
import { buildRenderPlan, RenderError } from '@shared/render/plan'
import { DEFAULT_SETTINGS, emptyProject, framesToSeconds, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { FRAME_RATES } from '@shared/project/frameRate'
import { GLOW } from '@shared/render/shadow'

function asset(over: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'a1',
    path: '/media/talk.mp4',
    name: 'talk.mp4',
    kind: 'video',
    durationFrames: 3000,
    width: 1920,
    height: 1080,
    fps: 30,
    hasVideo: true,
    hasAudio: true,
    size: 1024,
    ...over
  }
}

function clip(over: Partial<Clip> = {}): Clip {
  return {
    id: 'c1',
    assetId: 'a1',
    trackId: 'v1',
    start: 0,
    duration: 90,
    inPoint: 300,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

/**
 * A project with loudness normalisation OFF.
 *
 * New projects have it on, which is the right default — but it appends two
 * filters to the finished mix and renames the mix's own output from `[aout]`
 * to `[amixed]`. Every assertion below is about the MIXER: whether two streams
 * reach it, whether a muted clip is dropped before it, whether a single source
 * skips it. Leaving normalisation on would make each of those read the label
 * of a filter it is not testing, and the next change to the tail of the chain
 * would break all of them again for no reason.
 *
 * Normalisation has its own tests, including that the mix feeds it and that a
 * single audio source still reaches it. Pass `{ settings: … }` to put it back.
 */
function project(over: Partial<Project> = {}): Project {
  const empty = emptyProject()
  const { loudness: _off, ...settings } = empty.settings
  return { ...empty, settings, assets: [asset()], clips: [clip()], ...over }
}

const argString = (args: string[]): string => args.join(' ')

describe('buildRenderPlan', () => {
  it('seeks the source with -ss before -i, a tenth of a second before the clip in-point', () => {
    const plan = buildRenderPlan({ project: project(), outputPath: '/out.mp4' })
    // 300 frames at 30fps = 10s in.
    expect(plan.args.slice(5, 9)).toEqual(['-ss', '9.900000', '-i', asset().path])
  })

  it('opens every film early for its sound, and gives its picture the clock and the length it has at the cut (lateSound.int)', () => {
    const film = (over: Partial<Clip> = {}, file: Partial<MediaAsset> = {}): { input: string[]; picture: string; sound?: string; soundInput?: string[] } => {
      const { args } = buildRenderPlan({ project: project({ assets: [asset(file)], clips: [clip(over)] }), outputPath: '/out.mp4' })
      const chains = args[args.indexOf('-filter_complex') + 1].split(';')
      const first = args.indexOf('-i')
      const sound = chains.find((f) => f.startsWith('[1:a]'))
      // The sound is an input of its own, opened as the picture is.
      return { input: args.slice(5, first), picture: chains.find((f) => f.startsWith('[0:v]'))!, ...(sound ? { sound, soundInput: args.slice(first + 2, args.lastIndexOf('-i')) } : {}) }
    }
    const opened = 'setpts=PTS-floor(10.000000/TB+0.500001)+floor(9.900000/TB+0.500001),trim=start=0:duration=3.000000,'
    // Three seconds from 10 s. No `-t`: it counts from the first frame there is, and in a film of few frames ended before the next one.
    const heard = film()
    expect(heard.input).toEqual(['-ss', '9.900000'])
    expect(heard.soundInput).toEqual(heard.input)
    expect(heard.picture.startsWith(`[0:v]${opened}scale=`)).toBe(true)
    expect(heard.sound).toContain(',atrim=start=0.100000:end=3.100000,asetpts=PTS-4800[')
    // Read the same way when nobody hears it: one film, one set of pictures, whoever reads it.
    expect(film({ muted: true })).toEqual({ input: heard.input, picture: heard.picture })
    // From its own start there is nothing earlier to read, and nothing to give back.
    const start = film({ inPoint: 0 })
    expect(start.input).toEqual(['-t', '3.000000'])
    expect(start.picture).toMatch(/^\[0:v\]scale=1920:/)
    expect(start.sound).toContain(',atrim=end=3.000000[')
    // No index to its key frames: from earlier, a seek lands on another picture.
    for (const path of ['/media/camera.ts', '/media/old.MPG', '/media/old.mpeg']) {
      const bare = film({}, { path })
      expect(bare.input, path).toEqual(['-ss', '10.000000', '-t', '3.000000'])
      expect(bare.picture, path).toMatch(/^\[0:v\]scale=1920:/)
      expect(bare.sound, path).toContain(',atrim=end=3.000000[')
    }
    // A film that is another clip's shape is read there with the same head.
    const cut = clip({ id: 'c2', assetId: 'still', trackId: 'v2', matte: { clipId: 'c1' } })
    const shaped = buildRenderPlan({ project: project({ assets: [asset(), asset({ id: 'still', path: '/media/still.png', kind: 'image', hasAudio: false })], clips: [clip({ id: 'c1', matteOnly: true }), cut] }), outputPath: '/out.mp4' })
    expect(shaped.args.slice(5, 7)).toEqual(heard.input)
    expect(argString(shaped.args)).toContain(`[0:v]${opened}format=gray,`)
  })

  it('keeps the graph through a change of size in what a browser recorded, and spares every other film the words for it (lateSound.int)', () => {
    const of = (path: string, over: Partial<Clip> = {}): [string[], string] => {
      const { args } = buildRenderPlan({ project: project({ assets: [asset({ path })], clips: [clip(over)] }), outputPath: '/out.mp4' })
      return [args.slice(5, args.indexOf('-i')), args[args.indexOf('-filter_complex') + 1]]
    }
    for (const path of ['/media/call.webm', '/media/screen.MKV']) {
      const [input, graph] = of(path)
      // The picture's only: refused for a sound that changes, ffmpeg ends the export.
      expect(input, path).toEqual(['-reinit_filter:v', '0', '-ss', '9.900000'])
      // And first of all `scale`, which gives every frame the first one's size.
      expect(graph, path).toContain('[0:v]scale,setpts=PTS-floor(')
      expect(of(path, { inPoint: 0 })[0], path).toEqual(['-reinit_filter:v', '0', '-t', '3.000000'])
      expect(of(path, { inPoint: 0 })[1], path).toContain('[0:v]scale,scale=1920:')
    }
    // Twenty characters a cut, on a line that Windows ends at 32,767.
    for (const path of ['/media/a.mp4', '/media/a.mov', '/media/a.ts']) expect(of(path).flat().join(' '), path).not.toMatch(/reinit|\]scale,/)
  })

  it('lays every sound out on its own clock, and gives each one in a mix its count of samples (lateSound.int)', () => {
    const { args } = buildRenderPlan({
      project: project({
        assets: [asset(), asset({ id: 'm', path: '/media/a.wav', kind: 'audio', hasVideo: false })],
        clips: [clip(), clip({ id: 'c2', assetId: 'm', trackId: 'a1' }), clip({ id: 'c3', assetId: 'm', trackId: 'a2' })]
      }),
      outputPath: '/out.mp4'
    })
    const graph = args[args.indexOf('-filter_complex') + 1]
    expect(graph.split(',aresample=48000:async=1:min_hard_comp=0.03:first_pts=0,')).toHaveLength(4)
    const mixed = [...graph.matchAll(/amix=inputs=(\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0)
    expect(mixed).toBeGreaterThan(2)
    expect(graph.split('apad,asetpts=N,atrim=end=')).toHaveLength(mixed + 1)
  })

  it('hears its mix, to set the loudness of it, through the inputs it is exported from', () => {
    const p = project({ assets: [asset(), asset({ id: 'm', path: '/media/a.mp3', kind: 'audio', hasVideo: false })], clips: [clip(), clip({ id: 'c2', assetId: 'm', trackId: 'a1' })] })
    const { args, measure } = buildRenderPlan({ project: { ...p, settings: { ...p.settings, loudness: -14 } }, outputPath: '/out.mp4', mixGain: null })
    // But for the film's picture, which stands in front of them.
    expect(args.slice(5, 9)).toEqual(['-ss', '9.900000', '-i', '/media/talk.mp4'])
    expect(measure!.slice(4, measure!.indexOf('-filter_complex'))).toEqual(args.slice(9, args.indexOf('-filter_complex')))
  })

  it('opens a sound file a little before its in-point, and takes that off again (cutSound.int)', () => {
    const song = asset({ id: 'm', path: '/media/song.mp3', kind: 'audio', hasVideo: false })
    const heard = (over: Partial<Clip>): { input: string[]; chain: string } => {
      const { args } = buildRenderPlan({
        project: project({ assets: [asset({ hasAudio: false }), song], clips: [clip(), clip({ id: 'c2', assetId: 'm', trackId: 'a1', ...over })] }),
        outputPath: '/out.mp4'
      })
      const i = args.indexOf('/media/song.mp3')
      return { input: args.slice(args.lastIndexOf('-i', i - 2) + 2, i - 1), chain: args[args.indexOf('-filter_complex') + 1].split(';').find((f) => f.startsWith('[1:a]'))! }
    }
    const later = heard({ inPoint: 47, speed: 1.5 })
    // 47 frames is 1.566667 s; 90 frames at 1.5× is 4.5 s of source.
    expect(later.input).toEqual(['-ss', '1.366667', '-t', '4.700000'])
    // In the project's samples, and before the tempo: the run-up is the file's own time.
    expect(later.chain).toMatch(/aresample=48000[^,]*,atrim=start=0\.200000:end=4\.700000,asetpts=PTS-9600,atempo=/)
    const early = heard({ inPoint: 3 })
    expect(early.input).toEqual(['-t', '3.100000'])
    // Opened without a seek, `-t` counts from the first sound and not from the file's start: the chain ends it.
    expect(early.chain).toContain('atrim=start=0.100000:end=3.100000,asetpts=PTS-4800')
    const first = heard({ inPoint: 0 })
    expect(first.input).toEqual(['-t', '3.000000'])
    expect(first.chain).toMatch(/aresample=48000[^,]*,atrim=end=3\.000000(,|\[)/)
    expect(heard({ inPoint: 0, speed: 2 }).chain).toMatch(/atrim=end=6\.000000,atempo=/)
  })

  it("never asks to be put at a file's own start: that loses an AAC sound's first 10 to 21 ms (cutSound.int)", () => {
    const cutOut = asset({ id: 'k', path: '/media/cutout.mp4', matte: '/media/cutout.matte.mp4' })
    const opened = (inPoint: number): string[] => {
      const { args } = buildRenderPlan({
        project: project({ assets: [asset(), cutOut], clips: [clip({ inPoint }), clip({ id: 'c2', assetId: 'k', trackId: 'v2', inPoint })] }),
        outputPath: '/out.mp4'
      })
      const inputs = args.slice(0, args.indexOf('-filter_complex'))
      expect(inputs.filter((a) => a.startsWith('/media/'))).toEqual([asset().path, cutOut.path, cutOut.matte, asset().path, cutOut.path])
      return inputs.filter((_, i) => inputs[i - 1] === '-ss')
    }
    expect(opened(0)).toEqual([])
    // From the start as well, being less than the tenth of a second into the file that it is opened early by.
    expect(opened(1)).toEqual([])
    expect(opened(6)).toEqual(Array(5).fill('0.100000'))
  })

  it('reports the output duration in frames', () => {
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ id: 'a', start: 0, duration: 90 }), clip({ id: 'b', start: 90, duration: 60 })] }),
      outputPath: '/out.mp4'
    })
    expect(plan.durationFrames).toBe(150)
  })

  it('emits the crop filter before the scale, in source pixels', () => {
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ crop: { x: 420, y: 0, width: 1080, height: 1080 } })] }),
      outputPath: '/out.mp4'
    })
    const filters = argString(plan.args)
    expect(filters).toContain("crop=w='min(1080,in_w)'")
    expect(filters).toContain("x='max(0,min(420,in_w-out_w))'")
    // Cropping after scaling would crop the wrong region entirely.
    expect(filters.indexOf('crop=')).toBeLessThan(filters.indexOf('scale='))
  })

  /*
   * The crop is emitted as EXPRESSIONS, not numbers.
   *
   * It used to be numbers, and a user's export died on
   *   Invalid too big or non positive size for width '3210' or height '1808'
   * because the dimensions were rounded to the NEAREST even number, which
   * rounds an odd number up — so a 3209-wide source was asked for 3210 pixels.
   * Swept over every realistic source size and all three aspects, HALF of them
   * produced a crop reaching outside the frame.
   *
   * Rounding down fixed that arithmetic, but not the other ways the app's idea
   * of a source's size can be wrong: rotation metadata the probe never reads, a
   * parallax plane composite that has already been scaled, a file re-exported
   * at a different resolution under the same path. `in_w`/`in_h` are measured
   * from what actually arrives, so the filter now clamps itself.
   */
  it('rounds crop dimensions DOWN to even, never up', () => {
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ crop: { x: 0, y: 0, width: 1081, height: 607 } })] }),
      outputPath: '/out.mp4'
    })
    const args = argString(plan.args)
    expect(args).toContain('min(1080,in_w)')
    expect(args).toContain('min(606,in_h)')
    expect(args).not.toContain('1082')
    expect(args).not.toContain('608')
  })

  it('clamps itself against the real stream, not the believed size', () => {
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ crop: { x: 0, y: 0, width: 1919, height: 1079 } })] }),
      outputPath: '/out.mp4'
    })
    const args = argString(plan.args)
    // Whatever number is asked for, in_w/in_h bound it at render time.
    expect(args).toMatch(/crop=w='min\(\d+,in_w\)':h='min\(\d+,in_h\)'/)
  })

  it('keeps an off-edge crop its size and slides it inside', () => {
    // Shrinking it instead would change the shape the user framed: a 400x400
    // square at x=1800 became a 120x80 sliver in the first version of this.
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ crop: { x: 1800, y: 1000, width: 400, height: 400 } })] }),
      outputPath: '/out.mp4'
    })
    const args = argString(plan.args)
    expect(args).toContain('min(400,in_w)')
    expect(args).toContain('min(400,in_h)')
    // 1920-400 and 1080-400: the origin moved, the size did not.
    expect(args).toContain('min(1520,in_w-out_w)')
    expect(args).toContain('min(680,in_h-out_h)')
  })

  it('renders to an overridden canvas, so one edit exports at several aspects', () => {
    const plan = buildRenderPlan({
      project: project(),
      outputPath: '/out.mp4',
      canvas: { width: 1080, height: 1920 }
    })
    expect(argString(plan.args)).toContain('scale=1080:1920:force_original_aspect_ratio=decrease')
    expect(argString(plan.args)).toContain('pad=1080:1920')
  })

  it('substitutes silence when nothing in the timeline has audio', () => {
    const plan = buildRenderPlan({
      project: project({
        assets: [asset({ id: 'img', kind: 'image', hasAudio: false, path: '/media/p.jpg' })],
        clips: [clip({ assetId: 'img' })]
      }),
      outputPath: '/out.mp4'
    })
    // The output shape stays the same whether or not anything has audio, so
    // downstream tools never get a video-only file by surprise.
    expect(argString(plan.args)).toContain('anullsrc')
  })

  it('loops stills for their clip duration instead of emitting one frame', () => {
    const plan = buildRenderPlan({
      project: project({
        assets: [asset({ id: 'img', kind: 'image', hasAudio: false })],
        clips: [clip({ assetId: 'img', duration: 60 })]
      }),
      outputPath: '/out.mp4'
    })
    const args = argString(plan.args)
    expect(args).toContain('-loop 1')
    expect(args).toContain('-t 2.000000')
  })

  it('orders clips by timeline position, not array order', () => {
    const plan = buildRenderPlan({
      project: project({
        clips: [
          clip({ id: 'second', start: 90, duration: 30, inPoint: 0 }),
          clip({ id: 'first', start: 0, duration: 90, inPoint: 300 })
        ]
      }),
      outputPath: '/out.mp4'
    })
    expect(plan.clips.map((c) => c.clip.id)).toEqual(['first', 'second'])
  })

  it('offsets each clip to its timeline position with setpts', () => {
    const filters = argString(
      buildRenderPlan({
        project: project({ clips: [clip({ start: 90, duration: 30 })] }),
        outputPath: '/o.mp4'
      }).args
    )
    // 90 frames at 30fps = 3s. Without this every clip starts at zero. Rounded to the nearest tick:
    // setpts truncates, and a start that is not an exact decimal landed a frame early (placement.int).
    expect(filters).toContain('setpts=PTS-STARTPTS+floor(3.000000/TB+0.5)')
  })

  it('enables each overlay only for the clip\'s own window', () => {
    const filters = argString(
      buildRenderPlan({
        project: project({ clips: [clip({ start: 30, duration: 60 })] }),
        outputPath: '/o.mp4'
      }).args
    )
    // Frames 30 to 89: half a frame of room at each edge, so no rounding of the times
    // can drop the first frame or show one past the last (placement.int).
    expect(filters).toContain("enable='between(t,0.983333,2.983333)'")
    // Its last picture may be held (below), and never past its cut: the window is on every overlay there is.
    const overlays = filters.split(';').filter((f) => f.includes('overlay='))
    expect(overlays.length).toBeGreaterThan(0)
    expect(overlays.every((f) => f.includes("enable='between(t,"))).toBe(true)
  })

  it('holds the last picture only of a film that runs out before its clip does', () => {
    const p = project({ clips: [clip({ start: 30, duration: 60 })] })
    const { assetId, inPoint } = p.clips[0]
    const overlay = (filmEnds?: Record<string, { last: number }>): string =>
      argString(buildRenderPlan({ project: p, outputPath: '/o.mp4', filmEnds }).args).split(';').find((f) => f.includes('overlay='))!
    const cut = (inPoint + 60) / 30
    // Forty held pictures of 1080x1920 take 700 MB, so not every clip holds one.
    expect(overlay({ [assetId]: { last: cut } })).toContain('eof_action=pass:repeatlast=0')
    expect(overlay({ [assetId]: { last: cut - 1 / 30 } })).toContain('eof_action=repeat:repeatlast=1')
    // Its shadow or its glow with it.
    const glowing = { ...p, clips: p.clips.map((c) => ({ ...c, shadow: GLOW, transform: { ...c.transform, scale: 0.6 } })) }
    const both = argString(buildRenderPlan({ project: glowing, outputPath: '/o.mp4', filmEnds: { [assetId]: { last: cut - 1 / 30 } } }).args)
    expect([...both.matchAll(/overlay=[^;]*?eof_action=(\w+):repeatlast=(\d)/g)].map((m) => m.slice(1))).toEqual([['repeat', '1'], ['repeat', '1']])
    // An AVI's too, whose clock is coarse; a photo's never.
    const of = (more: Partial<MediaAsset>): string => {
      const q = project({ assets: [asset(more)], clips: [clip({ duration: 60 })] })
      return argString(buildRenderPlan({ project: q, outputPath: '/o.mp4', filmEnds: more.kind === 'image' ? {} : { [q.assets[0].id]: { last: 1000 } } }).args)
    }
    expect(of({ path: '/media/old.AVI' })).toContain('eof_action=repeat')
    expect(of({ path: '/media/photo.jpg', kind: 'image', hasAudio: false })).not.toContain('eof_action=repeat')
    // Main could not read it.
    expect(overlay()).toContain('eof_action=repeat:repeatlast=1')
    expect(overlay({})).toContain('eof_action=repeat:repeatlast=1')
  })

  it('opens the sound of a clip that runs on behind its film’s last picture as if nothing were known of that', () => {
    for (const more of [{ inPoint: 900 }, { inPoint: 4, speed: 2, duration: 40 }]) {
      const p = project({ clips: [clip(more)] })
      const opened = (filmEnds?: Record<string, { last: number }>): { sound: string[]; all: string[] } => {
        const request = { project: p, outputPath: '/o.mp4', filmEnds }
        return { sound: buildRenderPlan({ ...request, only: 'sound' }).args, all: buildRenderPlan(request).args }
      }
      const [as, known] = [opened(), opened({ [p.clips[0].assetId]: { last: 2.2 } })]
      const inputs = (args: string[]): string[] => args.slice(0, args.indexOf('-filter_complex'))
      expect(inputs(known.sound)).toEqual(inputs(as.sound))
      // In one go it is the input behind the picture's, and only that one is opened elsewhere.
      const [first, second] = [as.all, known.all].map((args) => args.join(' ').split(/(?<=\.mp4) /).slice(0, 2))
      expect(second[1]).toBe(first[1])
      expect(second[0]).not.toBe(first[0])
      expect(known.all[known.all.indexOf('-filter_complex') + 1]).toMatch(/\[1:a\]/)
    }
  })

  it('generates a base canvas so gaps render black instead of shifting clips', () => {
    const filters = argString(
      buildRenderPlan({
        project: project({ clips: [clip({ start: 300, duration: 30 })] }),
        outputPath: '/o.mp4'
      }).args
    )
    expect(filters).toContain('color=c=black:s=1920x1080')
    expect(filters).toContain('[base]')
  })

  it('applies per-clip volume', () => {
    const plan = buildRenderPlan({
      project: project({ clips: [clip({ volume: 0.5 })] }),
      outputPath: '/out.mp4'
    })
    expect(argString(plan.args)).toContain('volume=0.5')
  })

  it('rejects a timeline with no clips', () => {
    expect(() => buildRenderPlan({ project: project({ clips: [] }), outputPath: '/o.mp4' })).toThrow(RenderError)
  })

  it('rejects a clip pointing at a missing asset', () => {
    expect(() =>
      buildRenderPlan({ project: project({ clips: [clip({ assetId: 'ghost' })] }), outputPath: '/o.mp4' })
    ).toThrow(/missing asset/)
  })
})


describe('audio track mixing', () => {
  const withMusic = (over: Partial<Clip> = {}): Project =>
    project({
      assets: [asset(), asset({ id: 'music', path: '/m/bgm.mp3', kind: 'audio', hasVideo: false })],
      clips: [
        clip({ id: 'v', trackId: 'v1', start: 0, duration: 90 }),
        clip({ id: 'm', trackId: 'a1', assetId: 'music', start: 30, duration: 60, inPoint: 0, ...over })
      ]
    })

  it('mixes an audio-track clip over the picture audio at full level', () => {
    const filters = argString(buildRenderPlan({ project: withMusic(), outputPath: '/o.mp4' }).args)

    /*
     * Both streams reach the output, and neither is halved on the way.
     *
     * This used to assert `normalize=0`, which is the one-word way to say the
     * second half and is an ffmpeg 4.2 option the Windows build does not have.
     * So the test did not merely miss the bug — it required it. Asserting the
     * compensation rather than the spelling leaves the graph free to change
     * shape again when it has to.
     */
    expect(filters).toContain('amix=inputs=2:')
    expect(filters).toMatch(/amix=inputs=2:[^;]*\bvolume=2\[aout\]/)
    expect(filters).not.toMatch(/\bnormalize=/)
  })

  /** Every `adelay=` in the filter graph, each as its list of per-channel delays. */
  const delaysOf = (p: Project): string[][] => {
    const args = buildRenderPlan({ project: p, outputPath: '/o.mp4' }).args
    const at = args.indexOf('-filter_complex')
    expect(at).toBeGreaterThan(-1)
    return [...args[at + 1].matchAll(/adelay=([^,;[\]]*)/g)].map((m) => m[1].split('|'))
  }

  it('delays the clip to its timeline position, in samples, on every channel', () => {
    // 30 frames at 30fps = 1 s = 48000 samples at the project's 48 kHz.
    // Without adelay every clip stacks at zero.
    const delays = delaysOf(withMusic())
    // One clip off zero, so one delay — the entries below are that clip's.
    expect(delays).toHaveLength(1)
    // Repeated per channel rather than `:all=1`, which the Windows ffmpeg does
    // not have. A bare `adelay=…` would delay only the left channel.
    expect(delays[0].length).toBeGreaterThanOrEqual(2)
    // In samples (the `S` suffix), not ms: a frame is not a whole ms.
    for (const d of delays[0]) expect(d).toBe('48000S')
  })

  it('puts a clip that starts off a whole millisecond on its exact sample', () => {
    /*
     * Frame 47 at 30 fps is 1566.667 ms. Rounded to whole ms it was 1567,
     * 16 samples late, and every split there clicked (docs/CLIPS.md §3.3,
     * tests/integration/audioSplit.int.test.ts). In samples it is 75200.
     */
    const at30 = delaysOf(withMusic({ start: 47 }))
    expect(at30).toHaveLength(1)
    for (const d of at30[0]) expect(d).toBe('75200S')
  })

  it('rounds the delay to the NEAREST sample, never down or up', () => {
    /*
     * start/fps × rate is floating point, and at an offered rate it lands a
     * hair either side of the whole sample: at 30 fps frame 62 is
     * 99200.00000000001 and frame 73 is 116799.99999999999. Floor (or `| 0`)
     * would put 73 a sample early and ceil would put 62 a sample late — each
     * a one-sample overlap or hole at a split, measured as a spike of 0.32
     * (tests/integration/audioSplit.int.test.ts, EFFECTS.md §39).
     */
    expect(framesToSeconds(62, 30) * 48000).toBeGreaterThan(99200)
    expect(framesToSeconds(73, 30) * 48000).toBeLessThan(116800)
    const cases: [number, string][] = [[62, '99200S'], [73, '116800S']]
    for (const [start, want] of cases) {
      const delays = delaysOf(withMusic({ start }))
      expect(delays, `start ${start}`).toHaveLength(1)
      for (const d of delays[0]) expect(d, `start ${start}`).toBe(want)
    }
    /*
     * And a frame that is not a whole number of samples, at 29.97 (1601.6):
     * 75275.2 → 75275 and 76876.8 → 76877, the second the one floor misses.
     * 29.97 is NOT an offered rate and NOT exact: the input's `-ss`/`-t` are
     * rounded separately and can disagree with this by a sample (EFFECTS.md
     * §39). This pins the rounding only.
     */
    const ntsc: [number, string][] = [[47, '75275S'], [48, '76877S']]
    for (const [start, want] of ntsc) {
      const p = withMusic({ start })
      const delays = delaysOf({ ...p, settings: { ...p.settings, fps: 30000 / 1001 } })
      expect(delays, `start ${start} at 29.97`).toHaveLength(1)
      for (const d of delays[0]) expect(d, `start ${start} at 29.97`).toBe(want)
    }
  })

  it("counts the delay at the project's own sample rate", () => {
    // Frame 47 at 30 fps is 1.5667 s: 69090 samples at 44.1 kHz, 75200 at 48.
    const p = withMusic({ start: 47 })
    const delays = delaysOf({ ...p, settings: { ...p.settings, sampleRate: 44100 } })
    expect(delays).toHaveLength(1)
    for (const d of delays[0]) expect(d).toBe('69090S')
  })

  it('offers only frame rates that are a whole number of samples per frame', () => {
    /*
     * The delay is exact only then: it, the input's `-ss` and its `-t` all
     * fall on whole samples and the halves of a split meet. At 29.97 a frame
     * is 1601.6 samples and a split there was measured leaving a one-sample
     * hole (spike 0.21), and 24 fps at 44.1 kHz (1837.5) put a moved clip a
     * sample late (EFFECTS.md §39). Adding such a rate to the picker, or
     * changing the default rate under it, fails here rather than clicking.
     */
    const rate = DEFAULT_SETTINGS.sampleRate
    for (const fps of FRAME_RATES) {
      expect(rate % fps, `${fps} fps at ${rate} Hz is ${rate / fps} samples a frame`).toBe(0)
    }
  })

  it('omits adelay for a clip that starts at zero', () => {
    const filters = argString(
      buildRenderPlan({ project: withMusic({ start: 0 }), outputPath: '/o.mp4' }).args
    )
    expect(filters).not.toContain('adelay')
  })

  it('applies volume to the music clip', () => {
    const filters = argString(
      buildRenderPlan({ project: withMusic({ volume: 0.3 }), outputPath: '/o.mp4' }).args
    )
    expect(filters).toContain('volume=0.3')
  })

  it('passes a single audio source straight through without a mixer', () => {
    const filters = argString(buildRenderPlan({ project: project(), outputPath: '/o.mp4' }).args)
    expect(filters).toContain('anull[aout]')
    expect(filters).not.toContain('amix')
  })

  it('skips muted audio tracks entirely', () => {
    const base = withMusic()
    const muted = {
      ...base,
      tracks: base.tracks.map((t) => (t.id === 'a1' ? { ...t, muted: true } : t))
    }
    const filters = argString(buildRenderPlan({ project: muted, outputPath: '/o.mp4' }).args)
    expect(filters).not.toContain('amix')
  })

  /*
   * A clip muted to zero is not an input.
   *
   * Mixing it is not WRONG — padding plus `volume=N` cancels amix's
   * renormalisation exactly, so silence in is silence out — which is why this
   * went unnoticed. The cost is that it decodes a stream and drags the audio
   * tail off the single-source `anull` path onto the full apad/atrim/amix
   * workaround, the branch carrying every 2018-ffmpeg compromise.
   *
   * Not a hypothetical: stickers land muted, and their `.colour.mp4` files DO
   * carry an aac stream (the `.matte.mp4` does not), so a timeline of stickers
   * made this the normal case rather than an edge one.
   */
  it('drops an audio-track clip muted to zero rather than mixing silence', () => {
    const filters = argString(
      buildRenderPlan({ project: withMusic({ volume: 0 }), outputPath: '/o.mp4' }).args
    )
    // Only the picture's audio is left, so no mixer at all.
    expect(filters).not.toContain('amix')
    expect(filters).toContain('anull[aout]')
  })

  it('drops the picture’s own audio when the clip is muted to zero', () => {
    const base = withMusic()
    const muted = {
      ...base,
      clips: base.clips.map((c) => (c.id === 'v' ? { ...c, volume: 0 } : c))
    }
    const filters = argString(buildRenderPlan({ project: muted, outputPath: '/o.mp4' }).args)
    // The guard sits inside addAudio, so picture audio and audio-track clips
    // cannot drift apart — this is the same rule as the test above, other side.
    expect(filters).not.toContain('[va0]')
    expect(filters).not.toContain('amix')
  })

  /*
   * A drawn envelope outranks the flat level, including when the flat level is
   * zero.
   *
   * Stickers land at `volume: 0` on purpose (store.ts — six of them at once is
   * six people talking), and the design is that you turn them back up. Through
   * the Sound row that works, because `setClipVolume` lifts the scalar off
   * zero. Through the envelope it did not: the keyframes were written without
   * touching `clip.volume`, so the mute guard threw the clip away before the
   * expression it had just built was ever used. Drawn curve on screen, silence
   * in the file.
   */
  it('keeps a clip muted flat but drawn back up by an envelope', () => {
    const filters = argString(
      buildRenderPlan({
        project: withMusic({
          volume: 0,
          keyframes: { volume: [{ frame: 0, value: 0 }, { frame: 30, value: 1 }] }
        }),
        outputPath: '/o.mp4'
      }).args
    )
    expect(filters).toContain('eval=frame')
    expect(filters).toContain('amix=inputs=2:')
  })

  it('still drops a flat-muted clip that has no envelope at all', () => {
    // The other side of the same rule: an empty track must not resurrect it.
    const filters = argString(
      buildRenderPlan({
        project: withMusic({ volume: 0, keyframes: { volume: [] } }),
        outputPath: '/o.mp4'
      }).args
    )
    expect(filters).not.toContain('amix')
    expect(filters).toContain('anull[aout]')
  })

  it('still mixes a clip that is merely quiet', () => {
    // The boundary the guard must not overshoot: 0.0001 is audible work.
    const filters = argString(
      buildRenderPlan({ project: withMusic({ volume: 0.0001 }), outputPath: '/o.mp4' }).args
    )
    expect(filters).toContain('volume=0.0001')
    expect(filters).toContain('amix=inputs=2:')
  })
})


describe('multi-track compositing', () => {
  const twoTracks = (over: Partial<Clip> = {}): Project => {
    const base = project()
    return {
      ...base,
      tracks: [
        { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
        { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
        { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false }
      ],
      assets: [asset(), asset({ id: 'b', path: '/media/over.mp4' })],
      clips: [
        clip({ id: 'bottom', trackId: 'v1', start: 0, duration: 90 }),
        clip({ id: 'top', trackId: 'v2', assetId: 'b', start: 0, duration: 90, ...over })
      ]
    }
  }

  it('composites lower tracks first, so higher tracks land on top', () => {
    const plan = buildRenderPlan({ project: twoTracks(), outputPath: '/o.mp4' })
    // Render order is track order: v1 then v2.
    expect(plan.clips.map((c) => c.clip.id)).toEqual(['bottom', 'top'])

    const filters = argString(plan.args)
    // The chain runs base -> bottom -> top.
    expect(filters.indexOf('[v0]overlay')).toBeLessThan(filters.indexOf('[v1]overlay'))
  })

  it('chains an overlay per clip rather than concatenating', () => {
    const filters = argString(buildRenderPlan({ project: twoTracks(), outputPath: '/o.mp4' }).args)
    expect(filters.match(/overlay=/g)).toHaveLength(2)
    expect(filters).not.toContain('concat=')
  })

  it('skips hidden video tracks', () => {
    const base = twoTracks()
    const hidden = {
      ...base,
      tracks: base.tracks.map((t) => (t.id === 'v2' ? { ...t, hidden: true } : t))
    }
    const plan = buildRenderPlan({ project: hidden, outputPath: '/o.mp4' })
    expect(plan.clips.map((c) => c.clip.id)).toEqual(['bottom'])
  })

  it('mixes audio from clips on every video track', () => {
    const filters = argString(buildRenderPlan({ project: twoTracks(), outputPath: '/o.mp4' }).args)
    expect(filters).toContain('amix=inputs=2')
  })

  it('bounds the output to the timeline length', () => {
    const plan = buildRenderPlan({
      project: twoTracks({ duration: 150 }),
      outputPath: '/o.mp4'
    })
    // Longest clip ends at 150 frames = 5s.
    expect(plan.durationFrames).toBe(150)
    expect(plan.args).toContain('5.000000')
  })
})

describe('ken burns motion', () => {
  const withMotion = (direction: 'in' | 'out'): Project =>
    project({
      assets: [asset({ id: 'img', kind: 'image', hasAudio: false, path: '/m/p.jpg' })],
      clips: [clip({ assetId: 'img', duration: 60, motion: { kind: 'kenburns', direction, amount: 0.12 } })]
    })

  it('uses zoompan, since crop cannot animate its dimensions', () => {
    const args = argString(buildRenderPlan({ project: withMotion('in'), outputPath: '/o.mp4' }).args)
    // crop evaluates w/h once at configuration; only zoompan animates per frame.
    expect(args).toContain('zoompan=')
    expect(args).toContain('d=60')
  })

  it('drives the move from the output frame index', () => {
    const args = argString(buildRenderPlan({ project: withMotion('in'), outputPath: '/o.mp4' }).args)
    expect(args).toContain('on/59')
  })

  it('pushes in and pulls out differently', () => {
    const push = argString(buildRenderPlan({ project: withMotion('in'), outputPath: '/o.mp4' }).args)
    const pull = argString(buildRenderPlan({ project: withMotion('out'), outputPath: '/o.mp4' }).args)
    expect(push).not.toBe(pull)
    expect(pull).toContain('*(1-on/')
  })

  it('runs motion before the fit, so the move is in source pixels', () => {
    const args = argString(buildRenderPlan({ project: withMotion('in'), outputPath: '/o.mp4' }).args)
    expect(args.indexOf('zoompan=')).toBeLessThan(args.indexOf('scale='))
  })

  it('adds nothing for a clip without motion', () => {
    const args = argString(buildRenderPlan({ project: project(), outputPath: '/o.mp4' }).args)
    expect(args).not.toContain('zoompan=')
  })
})

/*
 * Animated text.
 *
 * The editor draws the frames that MOVE and nothing else — a third of a second
 * of a three-second caption — so the render has to read a numbered sequence and
 * then hold its last frame for the rest of the clip. Everything downstream in
 * the graph assumes a stream of exactly `duration` frames, so the hold is not a
 * nicety; without it the caption would vanish part-way through.
 */
describe('a drawn animation', () => {
  const animated = (over: Partial<Clip> = {}): Project =>
    project({
      assets: [
        asset({
          id: 'txt',
          kind: 'image',
          hasAudio: false,
          path: '/titles/c.png',
          frames: { pattern: '/titles/c.seq/%05d.png', count: 12 }
        })
      ],
      clips: [clip({ assetId: 'txt', duration: 90, inPoint: 0, text: undefined, ...over })]
    })

  it('reads the sequence rather than the still', () => {
    const args = buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args
    expect(args).toContain('/titles/c.seq/%05d.png')
    expect(args).not.toContain('/titles/c.png')
  })

  it('numbers the sequence from zero', () => {
    // image2 starts looking at 1 by default. A build that did not guess would
    // silently drop the first frame of every animation — the one that matters.
    const args = buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args
    const i = args.indexOf('/titles/c.seq/%05d.png')
    expect(args.slice(0, i)).toContain('-start_number')
    expect(args[args.indexOf('-start_number') + 1]).toBe('0')
  })

  it('reads the frames at the project rate', () => {
    const args = buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args
    const i = args.indexOf('/titles/c.seq/%05d.png')
    expect(args[i - 1]).toBe('-i')
    expect(args[i - 3]).toBe('-framerate')
    expect(args[i - 2]).toBe('30')
  })

  it('never loops a sequence — it is held, not repeated', () => {
    // -loop 1 would replay the movement over and over for the whole caption.
    const args = buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args
    expect(args).not.toContain('-loop')
  })

  it('holds the last frame across the rest of the clip', () => {
    const args = argString(buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args)
    expect(args).toContain('tpad=stop_mode=clone:stop_duration=3.000000')
    expect(args).toContain('trim=duration=3.000000')
  })

  it('holds before anything else reads the stream', () => {
    // Speed, motion, the fit and every transition read clip-relative time and
    // assume a full-length stream.
    const args = argString(buildRenderPlan({ project: animated(), outputPath: '/o.mp4' }).args)
    expect(args.indexOf('tpad=')).toBeLessThan(args.indexOf('scale='))
  })

  it('holds a matte shape too, or the hole closes part-way through', () => {
    // Footage seen through animated words: the shape is the sequence, and a
    // shape that ran out would leave the footage with no alpha at all.
    const shaped = project({
      assets: [
        asset({ id: 'a1' }),
        asset({
          id: 'txt',
          kind: 'image',
          hasAudio: false,
          path: '/titles/c.png',
          frames: { pattern: '/titles/c.seq/%05d.png', count: 12 }
        })
      ],
      clips: [
        clip({ id: 'shape', assetId: 'txt', duration: 90, inPoint: 0, matteOnly: true }),
        clip({ id: 'shot', duration: 90, matte: { clipId: 'shape' } })
      ]
    })
    const args = argString(buildRenderPlan({ project: shaped, outputPath: '/o.mp4' }).args)
    expect(args).toContain('tpad=stop_mode=clone:stop_duration=3.000000,trim')
    expect(args).toContain('format=gray')
  })

  it('leaves an ordinary still looping as it always did', () => {
    const still = project({
      assets: [asset({ id: 'img', kind: 'image', hasAudio: false, path: '/m/p.jpg' })],
      clips: [clip({ assetId: 'img', duration: 60 })]
    })
    const args = argString(buildRenderPlan({ project: still, outputPath: '/o.mp4' }).args)
    expect(args).toContain('-loop 1')
    expect(args).not.toContain('tpad=')
    expect(args).not.toContain('-start_number')
  })
})
