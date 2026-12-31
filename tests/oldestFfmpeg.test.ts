import { describe, it, expect } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { buildRenderPlan, openFilm, type RenderPlan, type RenderRequest } from '@shared/render/plan'
import { filterGraphOf, withGraphFile } from '@shared/render/graphFile'
import { keyProbeArgs } from '@shared/render/chromaKey'
import { DEFAULT_ENCODE, ENCODERS, probeArgs } from '@shared/render/encode'
import { followedFootage, momentFrameArgs } from '@shared/render/momentFrames'
import { fourShotTrack, printedMs } from './fixtures/reframe/track'
import { SCENE_DEFAULTS, sceneArgs } from '@shared/reframe/shots'
import { EXIT_COLOURS, exitPullArgs, exitSheetArgs } from '@shared/reframe/exit'
import { followKeys } from '@shared/reframe/keys'
import { steadyDetectFilter } from '@shared/render/steady'
import { defaultMask, maskExpression, type MaskKind, type MaskShape } from '@shared/render/mask'
import { GLOW, SHADOW } from '@shared/render/shadow'
import { voiceOverArgs } from '@shared/render/voiceover'
import { PRESETS, defaultParams } from '@shared/presets'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { layMusic, musicClips } from '@shared/bestclips/music'
import { joinCard } from '@shared/bestclips/transitions'
import { graphicExitKeys } from '@shared/graphics/frame'
import { HELPER_PYTHON, SIDECAR_DIR as SIDECAR } from './integration/venv'
import { FFMPEG } from './integration/output'
import { ciNotice } from './integration/helperDiag'
import { joinArgs } from '../src/main/render/exportParts'

/*
 * Nothing in a filter graph may be newer than the OLDEST bundled ffmpeg.
 *
 * `@ffmpeg-installer` ships a different build per platform, and the Windows one
 * is not a release at all. `@ffmpeg-installer/win32-x64@4.1.0` declares
 * `"ffmpeg": "20181217-f22fcd4"` — a static nightly of ffmpeg MASTER taken on
 * **17 December 2018**, a week after the 4.1 branch point. (macOS arm64 is
 * `92718-g092cb17983`, which reports itself as 4.4.)
 *
 * So the real floor is a DATE, not a version: whatever was merged to master by
 * 2018-12-17. That distinction is not pedantry, and `tpad` is the proof —
 * it first appears in the 4.2 release, so "added in 4.2" says it cannot be
 * used, but it was merged on 30 October 2018 and is therefore present in the
 * Windows build. `holdFilter` has emitted it all along and Windows CI renders
 * fine. Judging by release number alone would have sent us rewriting working
 * code.
 *
 * It nearly did. `amix`'s `weights` was blocked here as "4.2 — no pre-4.2
 * equivalent", and both halves were wrong: the Windows build lists it
 * (`weights <string> ... (default "1 1")`) and renders it at equal and unequal
 * weights, and it IS the pre-4.2 equivalent the note said did not exist. It was
 * blocked by reading a release number; it was unblocked by running the binary.
 * If you reach for it to mix at unequal levels, it works — measure before
 * adding it back here.
 *
 * The rule that actually holds: an option works on Windows if it was MERGED
 * before 2018-12-17, whatever release first carried it. Three have not been:
 *
 *     anullsrc  d=          4.2   every render died before a frame
 *     adelay    all=        4.2   and the naive fix was worse than the bug
 *     amix      normalize=  4.2   and the forum workaround is 6dB hot
 *
 * Each was found by a Windows CI run, which is a slow and expensive way to
 * learn it. This test fails on a Mac instead. It is a blocklist, so it cannot
 * catch something nobody has thought of — but each entry is a thing that has
 * either bitten us or is one autocomplete away from it, and the version beside
 * it is why. The real rule is in docs/EFFECTS.md §25.
 *
 * If ffmpeg is ever unified across platforms, delete this file rather than
 * maintaining it — the whole class of bug goes with it.
 */

/** Option or filter, the release it first shipped in, and what to use instead. */
const TOO_NEW: { pattern: RegExp; since: string; why: string }[] = [
  { pattern: /\bnormalize=/, since: '4.2', why: 'amix — pad the inputs and scale by N instead' },
  { pattern: /anullsrc[^;,]*\bd(uration)?=/, since: '4.2', why: 'bound the stream with -t' },
  { pattern: /\badelay=[^;,]*\ball=/, since: '4.2', why: 'repeat the delay once per channel' },
  { pattern: /\b(pad_dur|whole_dur)=/, since: '4.2', why: 'apad — follow it with atrim=end=' },
  { pattern: /\bxfade\b/, since: '4.3', why: 'the transition registry builds these by hand' },
  { pattern: /\bspeechnorm\b/, since: '4.3', why: 'dynaudnorm is the old one' },
  { pattern: /\b(colorize|exposure|dblur|shufflepixels|thistogram)\b/, since: '4.3', why: 'no' },
  { pattern: /\b(colorcorrect|colorcontrast|monochrome|estdif|adenorm)\b/, since: '4.4', why: 'no' },
  /*
   * Temperature and tint are the obvious reach for a white-balance slider,
   * and the macOS build HAS `colortemperature` — measured 2026-09-22 — which
   * is exactly how it would ship broken. It merged in January 2021. The
   * same slider is a 3×3 matrix on `colorchannelmixer` (2013), and the
   * preview's WebGL grade can apply the identical matrix. docs/FIX.md B3.
   */
  { pattern: /\bcolortemperature\b/, since: '4.4', why: 'colorchannelmixer with a temperature/tint matrix' },
  { pattern: /\b(asupercut|asubcut|asuperpass|asuperstop)\b/, since: '4.4', why: 'highpass/lowpass' },
  /*
   * `afade` itself is from 2013 and is safe. Its CURVE list is not uniformly
   * safe, and it is an unusually easy thing to reach for: the names sit in one
   * dropdown-looking list in `-h filter=afade`, and nothing about `losi`
   * announces that it is fifteen years newer than `tri`.
   *
   * The list is an append-only enum, so the index IS the age ordering. The
   * curves we use are `tri` (0) and `qsin` (1) — both from the filter's first
   * commit. These four are the top of the list on the 4.4 build here and are
   * not verified against the 2018-12-17 Windows snapshot; `sinc`/`isinc` are
   * plainly newer than it. If one of them is genuinely wanted, run it on
   * Windows CI first and move it out of this list with the measurement.
   */
  {
    pattern: /curve=(losi|nofade|sinc|isinc)\b/,
    since: 'unverified on the 2018 build',
    why: 'afade — tri and qsin are curve 0 and 1, from the original commit'
  },
  /*
   * Scene detection is the obvious reach for step 1's shot pass
   * (docs/CLIPS.md §4.2), and the macOS build HAS it — it ran, giving
   * `lavfi.scd.score: 15.625` — which is how it would ship broken, the
   * `colortemperature` story again. It merged 2020-05-14 and is in 4.3's
   * Changelog ("scdet filter", read at n4.3). `select`'s `scene` score
   * (2012) is the old way to the same number.
   */
  { pattern: /\bscdet\b/, since: '4.3', why: "select='gt(scene,…)' with showinfo, or the scene score from metadata" },
  /*
   * The expression evaluator's own functions (libavutil/eval.c). Step 1f is
   * the first code to write long per-frame expressions (the followed crop's
   * flat sum, docs/CLIPS.md §4.7), and `sgn` is the obvious reach for a step —
   * `(1+sgn(t-b))/2` — and the Mac's 4.4 build accepts it (run). Read in
   * eval.c's function table at each tag: absent at f22fcd4 and n4.2, present
   * from n4.3; `randomi` absent through n6.1, present from n7.0 (the Mac
   * build refuses it: "Unknown function"). Nothing else in that table is
   * newer than the floor (the names diffed, f22fcd4 against n7.1).
   */
  { pattern: /\bsgn\(/, since: '4.3', why: 'gte/lt for a step, or gt(x,0)-lt(x,0)' },
  { pattern: /\brandomi\(/, since: '7.0', why: 'random(), scaled and floored' },
  /*
   * geq's `interpolation` (and its short `i`): the obvious reach when the
   * exit fade's geq copies a stream's last column and row (it samples
   * bilinearly with x clamped to w − 2 and y to h − 2), and the Mac's 4.4
   * build has it (`-h filter=geq`: nearest/bilinear, run 2026-11-03), the
   * `colortemperature` story again. Read in libavfilter/vf_geq.c at f22fcd4,
   * the Windows build's master: the option table has the expressions only,
   * and `getpix` clamps on every call (:91-92). Nor would it be enough
   * (measured on the Mac, appended to plan.ts's exit geq: Y equal, U and V
   * still apart in the box's last column and row).
   */
  {
    pattern: /\bgeq=[^;[]*?:(interpolation|i)=/,
    since: 'after 2018-12-17 (not in vf_geq.c at f22fcd4)',
    why: "geq always samples bilinearly there, clamped to w − 2 / h − 2; keep two transparent columns and rows at a stream's far edge instead (graphicBox)"
  }
]

const W = 640
const H = 360

function asset(id: string): MediaAsset {
  return {
    id, path: `/tmp/${id}.mp4`, name: `${id}.mp4`, kind: 'video',
    durationFrames: 300, width: W, height: H, fps: 30,
    hasVideo: true, hasAudio: true, size: 0
  }
}

function clip(over: Partial<Clip>): Clip {
  return {
    id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

function project(over: Partial<Project>): Project {
  return {
    ...emptyProject(),
    settings: { width: W, height: H, fps: 30, sampleRate: 48000 },
    tracks: [
      { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, duck: true }
    ],
    assets: [asset('v'), asset('m')],
    ...over
  }
}

type Overlay = RenderRequest['captionOverlay']

/** Every filter graph the plan builds for a project, as one string. */
function graphOf(p: Project, range?: { start: number; end: number }, captionOverlay?: Overlay, filmEnds?: RenderRequest['filmEnds']): string {
  const args = buildRenderPlan({ project: p, outputPath: '/tmp/out.mp4', range, captionOverlay, filmEnds }).args
  const at = args.indexOf('-filter_complex')
  expect(at).toBeGreaterThan(-1)
  return args[at + 1]
}

/** The shape with the canvas bake's captions overlaid. */
const BAKED = 'a canvas caption bake, replayed through the concat demuxer'
const BAKE: Overlay = { listPath: '/tmp/caption-bake/captions.txt', y: 280, height: 60 }

/** The shape with more than one clip off zero, so more than one delay. */
const SEVERAL = 'music and a second clip both off zero, so two clips are delayed'

/** The shape with zoom keys on footage. */
const ZOOMED = 'zoom keys on a video clip, at speed 1'

/** The shape with one key each: a value, not an animation, and in the graph all the same (Round 10, item 10.20). */
const LONE_KEYS = 'one Zoom, one Rotate and one Opacity key on a video clip'

/**
 * The clip maker's music (lane 4, piece 1, bestclips/music.ts `layMusic`):
 * one song repeated as three clips of one file crossing on a lane marked to
 * duck, the first faded in, the last faded out, every join's fade derived from
 * the overlap, under a card's clip. The same filters as the music-under-
 * dialogue shape, more of them: no aloop, no -stream_loop. clipMusic.int is
 * the render, in Windows CI.
 */
const SONG_UNDER_CARD = 'the clip maker’s song under a card’s clip: one song repeated, crossing, ducked, faded at both ends'

function songUnderCard(): Project {
  const p = project({
    assets: [asset('v'), { ...asset('m'), kind: 'audio', hasVideo: false, width: null, height: null, durationFrames: 120 }],
    clips: [clip({ id: 'card', duration: 300 })]
  })
  return layMusic(p, { asset: p.assets[1], placed: ['card'], newId: (() => { let n = 0; return () => `song-${++n}` })() }).project
}

/**
 * The clip maker's dissolve (lane 4, piece 2, bestclips/transitions.ts
 * `joinCard`): two cards' clips of one file, butted, the built-in dissolve
 * anchored at the join — the first clip lengthened under the second, the
 * second's alpha `fade` (registry.ts, 2011), its sound crossing the first's
 * by the overlap's derived qsin afades. No xfade (TOO_NEW). clipTransitions.int
 * is the render, in Windows CI.
 */
const CARDS_BLENDED = 'the clip maker’s dissolve between two cards’ clips of one file, anchored at the join'

function cardsBlended(): Project {
  const p = project({ clips: [clip({ id: 'a', start: 0, inPoint: 0, duration: 60 }), clip({ id: 'b', start: 60, inPoint: 150, duration: 60 })] })
  const out = joinCard(p, { clipId: 'b', placed: ['a', 'b'] })
  if (out.kind !== 'joined') throw new Error(`the blend was not laid: ${out.kind}`)
  return out.project
}

/**
 * A graphic as the export hands it to the plan (docs/CLIPS.md §6.3, §6.11
 * "Existing tests that change"): its moving frames as numbered PNGs cut to
 * the box (`frames.box`, the box route M1 chose), the hold left to `tpad`,
 * the exit as `graphicExitKeys`' opacity keys.
 */
const GRAPHIC = 'a graphic’s frames on the box route, held, with its opacity exit'
const GRAPHIC_PATTERN = '/tmp/g-export.seq/%05d.png'
/**
 * Written as the export would write it, not derived from this clip's own
 * place (the plan only reads `frames.box`): graphic.int's phase-1 spec's 16:9
 * box as `graphicBox` gives it, snapped outward to even with two more columns
 * and rows on the far sides for the exit geq's copy.
 */
const GRAPHIC_BOX = { x: 126, y: 108, width: 324, height: 94 }

/** The shape with a PNG still that is held and shaken, so the plan converts it itself (plan.ts `keepClearParts`). */
const CLEAR_PNG = 'a PNG still, held and shaken, converted ahead of both'

/** A picture seen through two drawn words, one that starts after it and one before (plan.ts `shapeClock`): `tpad` at both ends, then a trim. */
const FILLED = 'two clips filled into drawn shapes on other clocks, one of them turned'

/** The shape whose film ends before its clips do: `tpad`, and `select` with `prev_selected_t`, which is of 2011 (plan.ts `goOn`). */
const RUNS_OUT = 'clips that run on behind their film’s last picture, one of them slowed'

/** The shape with a drawn volume line: the sound cut into short frames ahead of it. */
const DRAWN_LINE = 'a volume line drawn on a clip'

/** The shape with a clip's shadow and its glow. */
const CAST = 'a shadow on a turned rounded clip, and a glow on one that dissolves in over it, on a path'

/** The shapes with a followed crop (docs/CLIPS.md §4.7): one crop, and the stacked two-up. */
const FOLLOWED = 'a followed clip at speed 1: fps=, then a crop keyed by a flat sum'
const TWO_UP = 'a followed clip with a stacked two-up: split, two keyed crops, vstack, tpad'

/**
 * A 640×360 file's hand-built subject track on a 360×640 canvas: a jump at
 * each cut, a pan in shot 3, and shot 4 either one face or two too far apart
 * for one crop (tests/fixtures/reframe/track.ts).
 */
function followed(twoUp: boolean): Project {
  const track = fourShotTrack({ cutMs: [29, 61, 165].map((f) => printedMs(f / 30)), durationMs: 10_000, twoUp, size: { width: W, height: H } })
  return project({
    settings: { width: H, height: W, fps: 30, sampleRate: 48000 },
    clips: [clip({ id: 'a', duration: 200, follow: { version: 1 } })],
    subjects: { v: track }
  })
}

/*
 * The shapes that between them reach every branch of the audio tail — which is
 * where all three bugs were, because it is the part that only appears once a
 * project has more than one of something.
 */
const SHAPES: { name: string; project: Project; range?: { start: number; end: number }; captionOverlay?: Overlay; filmEnds?: RenderRequest['filmEnds'] }[] = [
  {
    name: 'one clip, no mixing at all',
    project: project({ clips: [clip({ id: 'a' })] })
  },
  {
    name: 'two clips, so the dialogue mix appears',
    project: project({
      clips: [clip({ id: 'a' }), clip({ id: 'b', start: 60, duration: 30, inPoint: 150 })]
    })
  },
  {
    name: 'music under dialogue, so the duck and the final mix appear',
    project: project({
      clips: [
        clip({ id: 'a' }),
        clip({ id: 'b', start: 60, duration: 30, inPoint: 150 }),
        clip({ id: 'm', assetId: 'm', trackId: 'a1', start: 0, duration: 90 })
      ]
    })
  },
  {
    name: 'silent picture, which takes the anullsrc branch',
    project: project({
      assets: [{ ...asset('v'), hasAudio: false }],
      clips: [clip({ id: 'a' })]
    })
  },
  {
    // B3's white balance: must stay colorchannelmixer (2013), never become
    // colortemperature (2021), which is on the blocklist above.
    name: 'a white balance on a clip',
    project: project({
      clips: [clip({ id: 'a', color: { brightness: 0, contrast: 1, saturation: 1, temperature: 0.6, tint: -0.2 } })]
    })
  },
  {
    // B3's chroma key with everything that meets it: despill, a graded `eq`
    // (wrapped to keep alpha), a turn and a keyframed fade (geq's alpha()).
    // chromakey is 2015 and despill 2017; the Windows CI renders prove it.
    name: 'a keyed, graded, turned clip with a keyframed fade',
    project: project({
      clips: [
        clip({
          id: 'a',
          key: { color: '#00b140', similarity: 0.12, blend: 0.08, despill: 0.6 },
          color: { brightness: 0.1, contrast: 1.1, saturation: 1.2 },
          transform: { x: 0, y: 0, scale: 0.9, rotation: 10, opacity: 1 },
          keyframes: { opacity: [{ frame: 0, value: 0 }, { frame: 30, value: 1 }] } as Clip['keyframes']
        })
      ]
    })
  },
  {
    // Its formula goes on past the corner's own radius (mask.ts), which the ones below never need.
    name: 'a rounded window whose edge is softer than its corners',
    project: project({
      clips: [
        clip({
          id: 'a',
          mask: { mode: 'reveal', blur: 0, shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.3, height: 0.3, rotation: 10, feather: 0.4, radius: 0.12, invert: false } }
        })
      ]
    })
  },
  {
    // B3's moving mask: keyed curves in the mask's geq, held with st()/ld().
    name: 'a mask whose centre and size are keyed',
    project: project({
      clips: [
        clip({
          id: 'a',
          mask: { mode: 'reveal', blur: 0, shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.3, height: 0.3, rotation: 10, feather: 0.1, radius: 0.2, invert: false } },
          keyframes: {
            maskX: [{ frame: 0, value: 0.3 }, { frame: 30, value: 0.7 }],
            maskWidth: [{ frame: 0, value: 0.1 }, { frame: 30, value: 0.4, ease: 'smooth' }]
          }
        })
      ]
    })
  },
  {
    // C4's moment: a drawn frame sequence on the lane above a cut — the image2
    // input, the tpad hold and an overlay with alpha, as the card ring and the
    // captions already use.
    name: 'a moment’s frames over a cut',
    project: project({
      tracks: [
        { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
        { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
        { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, duck: true }
      ],
      assets: [
        asset('v'),
        { id: 'mo', path: '/tmp/mo.seq/00000.png', name: 'Zoom punch', kind: 'image', durationFrames: 300, width: W, height: H, fps: null, hasVideo: true, hasAudio: false, size: 0, frames: { pattern: '/tmp/mo.seq/%05d.png', count: 12 } }
      ],
      clips: [
        clip({ id: 'a' }),
        clip({ id: 'b', start: 60, duration: 30, inPoint: 150 }),
        clip({
          id: 'mo', assetId: 'mo', trackId: 'v2', start: 54, duration: 12,
          moment: { kind: 'zoom-punch', from: { clipId: 'a' }, to: { clipId: 'b' }, seconds: 0.4, intensity: 0.5, seed: 1, version: 1 }
        })
      ]
    })
  },
  {
    /*
     * Step 3's graphic (docs/CLIPS.md §6.3): the image2 input, the tpad hold,
     * `format=yuva420p`, the exit's geq on alpha and an overlay at the box's
     * own x and y. Nothing in it is new (§13's row: 2010 / Oct 2018), and the
     * moment above reaches the same input and hold; it is here so the scan
     * covers the graphic's own shape. graphic.int's phase-1 case is the
     * render, in CI on both runners.
     */
    name: GRAPHIC,
    project: project({
      tracks: [
        { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
        { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
        { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, duck: true }
      ],
      assets: [
        asset('v'),
        {
          id: 'gr', path: GRAPHIC_PATTERN.replace('%05d', '00000'), name: 'counter — graphic', kind: 'image', durationFrames: 300,
          width: GRAPHIC_BOX.width, height: GRAPHIC_BOX.height, fps: null, hasVideo: true, hasAudio: false, size: 0,
          frames: { pattern: GRAPHIC_PATTERN, count: 46, box: GRAPHIC_BOX }
        }
      ],
      clips: [
        clip({ id: 'a' }),
        clip({
          id: 'gr', assetId: 'gr', trackId: 'v2', start: 10, duration: 60,
          graphic: { data: { template: 'counter', value: '3', label: 'shape' }, seconds: 2, beats: [0.5, 1], place: { auto: false, box: { x: 0.2, y: 0.3, width: 0.5, height: 0.25 } }, seed: 1, version: 1 },
          keyframes: graphicExitKeys(60, 30)
        })
      ]
    })
  },
  {
    // B2's range export trims the finished picture and the finished mix; the
    // branch only exists with a range, so without this shape nothing checks it.
    name: 'a range export, so the picture and the mix are trimmed',
    project: project({
      clips: [
        clip({ id: 'a' }),
        clip({ id: 'b', start: 60, duration: 30, inPoint: 150 }),
        clip({ id: 'm', assetId: 'm', trackId: 'a1', start: 0, duration: 90 })
      ]
    }),
    range: { start: 20, end: 80 }
  },
  {
    /*
     * The styled captions' bake: a concat list of PNGs as one more input,
     * its clock scaled to the project's (`settb=AVTB,setpts=PTS*25/30`)
     * before `fps` and the band's overlay (EFFECTS.md §44). settb is
     * 214c0d420b (2010-10-11), setpts a532bb390f (2010-11-02), fps
     * 54c5dd89e3 (2012-05-18). The input takes no options before
     * `-f concat`: the demuxer opens each file with none on the 2018 build.
     * `-framerate` there is fatal on the Mac (measured, §44), and on the 2018
     * build by its source: its concat demuxer has no framerate option (only
     * safe, auto_convert, segment_time_metadata), and ffmpeg_opt.c exits on
     * a format option nothing consumed (assert_avoptions, at f22fcd4).
     */
    name: BAKED,
    project: project({ clips: [clip({ id: 'a' })] }),
    captionOverlay: BAKE
  },
  {
    name: SONG_UNDER_CARD,
    project: songUnderCard()
  },
  {
    name: CARDS_BLENDED,
    project: cardsBlended()
  },
  {
    // Every other shape delays one clip at most (b at 60); this one delays
    // two, at different offsets and on different tracks.
    name: SEVERAL,
    project: project({
      clips: [
        clip({ id: 'a' }),
        clip({ id: 'b', start: 60, duration: 30, inPoint: 150 }),
        clip({ id: 'm', assetId: 'm', trackId: 'a1', start: 30, duration: 60 })
      ]
    })
  },
  {
    /*
     * §3.4's footage zoom: `fps=<rate>,zoompan=…:d=1:…:fps=<rate>`. zoompan is
     * 2013 and fps 2012; zoompan's restamping (each frame its own output count
     * over its fps, vf_zoompan.c:158/:225 at f22fcd4) is why the `fps=` must
     * come first. zoomVideo.int is the render, in Windows CI.
     */
    name: ZOOMED,
    project: project({
      clips: [clip({ id: 'a', keyframes: { zoom: [{ frame: 0, value: 1 }, { frame: 59, value: 1.5 }] } })]
    })
  },
  {
    // The same filters the many-key and the slider paths write, at a fixed value. keyframes.int is the render.
    name: LONE_KEYS,
    project: project({
      clips: [clip({ id: 'a', keyframes: { zoom: [{ frame: 0, value: 1.5 }], rotation: [{ frame: 0, value: 12 }], opacity: [{ frame: 0, value: 0.5 }] } })]
    })
  },
  {
    name: RUNS_OUT,
    project: project({ assets: [asset('v')], clips: [clip({ id: 'a', inPoint: 30 }), clip({ id: 'b', start: 60, inPoint: 90, speed: 0.5 })] }),
    filmEnds: { v: { last: 2 } }
  },
  {
    // The drawn frames above are PNGs too, but the plan leaves those alone. palettePng.int is the render, in Windows CI.
    name: CLEAR_PNG,
    project: project({
      assets: [{ ...asset('v'), path: '/tmp/logo.png', name: 'logo.png', kind: 'image', fps: null, hasAudio: false }],
      clips: [clip({ id: 'a', hold: true, motion: { kind: 'shake', amount: 0.41, hz: 17, decay: 0.46 } })]
    })
  },
  {
    /*
     * `tpad` with `start`, `start_mode=clone`, `stop` and `stop_mode=clone`
     * (vf_tpad.c:53-58), and `trim` with `start_frame` and `end_frame`
     * (trim.c:182-184), all read at the Windows build's own commit, f22fcd4.
     * matteShapes.int is the render, in Windows CI.
     */
    name: FILLED,
    project: project({
      tracks: [
        { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
        { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
        { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, duck: true }
      ],
      assets: [
        asset('v'),
        { ...asset('w'), path: '/tmp/w.seq/00000.png', name: 'word', kind: 'image', fps: null, hasAudio: false, frames: { pattern: '/tmp/w.seq/%05d.png', count: 12 } }
      ],
      clips: [
        clip({ id: 'a', duration: 60, matte: { clipId: 'late' }, transform: { x: 0, y: 0, scale: 0.5, rotation: 20, opacity: 1 } }),
        clip({ id: 'b', start: 60, duration: 30, matte: { clipId: 'early' } }),
        clip({ id: 'late', assetId: 'w', trackId: 'v2', start: 10, duration: 40, matteOnly: true }),
        clip({ id: 'early', assetId: 'w', trackId: 'v2', start: 50, duration: 40, matteOnly: true })
      ]
    })
  },
  {
    /*
     * `asetnsamples` with `n` and `p`, so a volume line is a slope whatever the
     * file's own packets are (plan.ts addAudio). It has been in ffmpeg since
     * 2012 with the same two options, which is from memory: its source was not
     * read at f22fcd4. volumeEnvelope.int is the render, in Windows CI, and if
     * that build refuses it, it goes: the edge is then a flight of steps, as
     * it was.
     */
    name: DRAWN_LINE,
    project: project({
      clips: [clip({ id: 'a', keyframes: { volume: [{ frame: 10, value: 1 }, { frame: 16, value: 0.25 }] } })]
    })
  },
  /*
   * Step 1f's followed crop (docs/CLIPS.md §4.7). Read at the Windows build's
   * own commit, f22fcd4, not run there (reframe.int is the run, in Windows
   * CI): the flat sum's `gte`, `min` and `max` are in libavutil/eval.c's
   * function table (`"max"`, `"min"` :440–441, `"gte"` :443) and evaluate as
   * here (:309–313); crop evaluates x and y on every frame, `lrint`s them and
   * clears the subsampled low bit (vf_crop.c:263–281), the `lrint(x) & ~1`
   * the preview copies. The two-up's `split` (split.c:123), `vstack`
   * (vf_stack.c:368, merged 2015) and `tpad` with `stop` and `stop_mode=clone`
   * (vf_tpad.c:54, :57–58, merged 2018-10) are all before the floor; `fps=`
   * ahead of the crop is 2012, and its `start_time` (the followed clock,
   * plan.ts `followClock`) is in its option table at f22fcd4 (vf_fps.c:80),
   * setting the first output pts in config_props (:159–172) as on the Mac.
   */
  {
    /*
     * A clip's shadow and glow (render/shadow.ts), whole and seen through, on a
     * rounded window: `gblur` (2016), `lutyuv`, and `blend` with one plane's
     * mode given. From memory, their source not read at f22fcd4;
     * clipShadow.int is the run, in Windows CI.
     */
    name: CAST,
    project: project({
      clips: [
        clip({ id: 'a', mask: defaultMask('reveal'), shadow: SHADOW, transform: { x: 0, y: 0, scale: 0.6, rotation: 10, opacity: 1 } }),
        clip({ id: 'b', start: 50, duration: 40, mask: defaultMask('reveal'), shadow: GLOW, transitionIn: { id: 'dissolve', durationFrames: 20 }, path: [{ frame: 0, x: 0, y: 0 }, { frame: 30, x: 0.2, y: 0 }] })
      ]
    })
  },
  { name: FOLLOWED, project: followed(false) },
  { name: TWO_UP, project: followed(true) }
]

/*
 * The argument builders that are NOT render plans (docs/CLIPS.md §3.5).
 *
 * `graphOf` scans only `buildRenderPlan`'s graph, but the bundled ffmpeg runs
 * other commands on the same 2018 build: the probes main runs at launch, the
 * moments' footage pre-pass, a steady clip's motion analysis, the Converter's
 * presets, a voice-over's conversion — and the AI helper's decodes, which are
 * Python (sidecar/forge_sidecar/media.py `frame_args` / `decode_args`, the
 * face pass's decoder, §4.3, `audio_args`, the voice splitter's, and beats.py
 * `decode_args`, a song's), asked for their argv through the helper's own
 * interpreter. Each is scanned whole by the same blocklist.
 *
 * Not here, because no pure builder exists: the helper's plane writer
 * (depth.py `_write_rgba`, an image encode), and main's stems
 * split, waveform, mask-tag probe (src/main/transitions/maskTags.ts:50,
 * `scale=…,format=gray`) and graphics compositor
 * (src/main/graphics/compositor.ts:60, `overlay=0:0:shortest=1,
 * format=yuv420p`), which build their argv inline. All old filters today;
 * a new one added to any of these is NOT scanned until it gets a builder here.
 *
 * Step 1's scene pass, `sceneArgs` in src/shared/reframe/shots.ts (§4.2, run
 * by src/main/ffmpeg/shots.ts), is on it — `scdet` is on the blocklist
 * because that pass is where it would be reached for.
 */

/** The helper's decode argv, from the helper itself: stdlib-only, so a bare interpreter answers. Asked once. */
interface HelperArgs {
  frames: string[]
  frame: string[]
  sound: string[]
  song: string[]
  opens: string[]
}
let helperOnce: HelperArgs | null = null
function helperArgs(): HelperArgs {
  if (helperOnce) return helperOnce
  const script = [
    'import json',
    'from forge_sidecar import media',
    'from forge_sidecar.capabilities import beats',
    'print(json.dumps({',
    '  "frames": media.frame_args("/tmp/in.mp4", "ffmpeg", 5, 640, 360, 1500, 2500),',
    '  "frame": media.decode_args("/tmp/in.mp4", "ffmpeg", 640, 360, 1500),',
    '  "sound": media.audio_args("/tmp/in.mp4", "ffmpeg", 1500, 2500),',
    '  "song": beats.decode_args("/tmp/in.mp4", "ffmpeg", 1500, 2500),',
    '  "opens": beats.decode_args("/tmp/in.mp4", "ffmpeg", 0.4, 2500),',
    '}))'
  ].join('\n')
  const out = execFileSync(HELPER_PYTHON, ['-c', script], {
    cwd: SIDECAR,
    env: { ...process.env, PYTHONPATH: SIDECAR, PYTHONDONTWRITEBYTECODE: '1' },
    encoding: 'utf8',
    windowsHide: true
  })
  helperOnce = JSON.parse(out) as HelperArgs
  return helperOnce
}

const FOOTAGE = { path: '/tmp/v.mp4', inPoint: 30, duration: 60, first: 10, count: 12, fps: 30, size: { width: W, height: H }, maxEdge: 2160 }

/**
 * An export's loudness: the run that hears its mix, and the export with the
 * gain that found (render/loudness.ts). Read at f22fcd4: f_ebur128.c has `peak`
 * and `framelog`, begins at the -70 LUFS an unheard graph prints, and prints
 * the two lines the reader wants in the same words; af_alimiter.c has these
 * four options and delays by its attack; setpts.c has `SR` and `TB`.
 * loudness.int is the run, in Windows CI, and fails there if the reading does
 * not come out of that build's lines.
 */
const HEARD_MIX = 'the run that hears an export’s mix, its gain and its limiter on it (plan.ts `measure`)'
const heardMix = (): RenderPlan =>
  buildRenderPlan({
    project: project({ settings: { width: W, height: H, fps: 30, sampleRate: 48000, loudness: -14 }, clips: [clip({ id: 'a' }), clip({ id: 'm', assetId: 'm', trackId: 'a1' })] }),
    outputPath: '/tmp/out.mp4',
    range: { start: 10, end: 40 },
    mixGain: 6
  })

/**
 * An export made in parts (main/render/exportParts.ts): a part that begins
 * inside a film and inside a photo, whose fronts are left out, the sound by
 * itself, and the join. `-noaccurate_seek` is 4a4de5e0f8 of 2014, trim's
 * start_frame 2013; the concat demuxer at f22fcd4 has `auto_convert` and the
 * list's `duration` (both 2014), and opens bare names of letters and digits.
 */
const IN_PARTS = {
  part: 'one part of an export made in parts, begun inside two clips',
  sound: 'the sound of an export made in parts',
  join: 'the join of an export made in parts'
}
const half = (only: 'picture' | 'sound', range?: { start: number; end: number }): string[] =>
  buildRenderPlan({
    project: project({
      tracks: [...emptyProject().tracks, { ...emptyProject().tracks[0], id: 'v9' }],
      assets: [asset('v'), asset('m'), { ...asset('p'), path: '/tmp/p.png', name: 'p.png', kind: 'image', fps: null, hasAudio: false }],
      clips: [clip({ id: 'a', duration: 200 }), clip({ id: 'p', assetId: 'p', trackId: 'v9', duration: 200 }), clip({ id: 'm', assetId: 'm', trackId: 'a1', duration: 200 })]
    }),
    outputPath: '/tmp/0002.mp4',
    only,
    range
  }).args

const ANALYSIS_SHAPES: { name: string; args: () => string[] }[] = [
  { name: IN_PARTS.part, args: () => half('picture', { start: 120, end: 180 }) },
  { name: IN_PARTS.sound, args: () => half('sound') },
  ...ENCODERS.map((e) => ({ name: `${IN_PARTS.join}, ${e.id}`, args: () => joinArgs({ ...DEFAULT_ENCODE, encoder: e.id }, '/tmp/out.mp4.part') })),
  { name: HEARD_MIX, args: () => heardMix().measure! },
  { name: 'an export with its measured gain and its limiter', args: () => heardMix().args },
  { name: 'the chroma-key scale probe (main, at launch)', args: () => keyProbeArgs() },
  ...ENCODERS.map((e) => ({ name: `the encoder probe, ${e.id}`, args: () => probeArgs(e.id, '/tmp/probe.mp4') })),
  { name: 'a moment’s footage pre-pass, cropped', args: () => momentFrameArgs({ ...FOOTAGE, crop: { x: 40, y: 0, width: 202, height: 360 } }, '/tmp/m/%05d.png') },
  { name: 'a moment’s footage pre-pass, at half speed', args: () => momentFrameArgs({ ...FOOTAGE, speed: 0.5 }, '/tmp/m/%05d.png') },
  { name: 'a moment’s footage pre-pass, smooth slow motion', args: () => momentFrameArgs({ ...FOOTAGE, speed: 0.5, smoothSlow: true }, '/tmp/m/%05d.png') },
  { name: 'a moment’s footage pre-pass, over a ramp', args: () => momentFrameArgs({ ...FOOTAGE, ramp: { from: 1, to: 0.25 } }, '/tmp/m/%05d.png') },
  { name: 'a moment’s footage pre-pass, on a freeze', args: () => momentFrameArgs({ ...FOOTAGE, hold: true }, '/tmp/m/%05d.png') },
  ...[false, true].map((twoUp) => ({
    name: `a moment’s footage pre-pass over a followed clip${twoUp ? ', stacked two-up' : ''}`,
    args: (): string[] => {
      const p = followed(twoUp)
      // A window across the cut at clip frame 165, so the pull's own keys hold a step for the scan to reach.
      return momentFrameArgs({ ...FOOTAGE, inPoint: 0, duration: 200, first: 160, ...followedFootage(p, p.clips[0], 30) }, '/tmp/m/%05d.png')
    }
  })),
  {
    // main/render/steady.ts runs exactly this: the film as the export opens it, then the detect filter.
    name: 'a steady clip’s motion analysis',
    args: () => {
      const { input, picture } = openFilm(clip({ id: 'a', inPoint: 30 }), { path: '/tmp/v.webm' }, 30)
      return [...input, '-vf', [...picture, steadyDetectFilter('steady-0.trf')].join(','), '-f', 'null', '-']
    }
  },
  { name: 'a voice-over kept', args: () => voiceOverArgs('/tmp/take.webm', '/tmp/take.wav', 48000) },
  ...PRESETS.filter((p) => p.buildArgs).map((p) => ({
    name: `the Converter’s ${p.id}`,
    args: () =>
      p.buildArgs!({
        input: '/tmp/in', output: `/tmp/out.${p.outExt(defaultParams(p))}`, params: defaultParams(p),
        info: { path: '/tmp/in', name: 'in', size: 1, kind: p.kind, durationMs: 10_000, width: W, height: H, rotation: 0, videoCodec: 'h264', audioCodec: 'aac', fps: 30 }
      })
  })),
  { name: 'the helper’s frame stream (media.frame_args — the face pass’s decoder)', args: () => helperArgs().frames },
  { name: 'the helper’s one-frame decode (media.decode_args)', args: () => helperArgs().frame },
  { name: 'the helper’s sound decode (media.audio_args — the voice splitter’s)', args: () => helperArgs().sound },
  { name: 'the helper’s song decode (beats.decode_args)', args: () => helperArgs().song },
  { name: 'step 1’s scene pass (sceneArgs — the shot finder)', args: () => sceneArgs('/tmp/in.mp4', { ...SCENE_DEFAULTS, startMs: 1500, endMs: 2500 }) },
  // Step 1's exit reader (docs/CLIPS.md §4.10): the source frames the export shows on chosen clip frames, then a sheet of them.
  ...[1, 2].map((speed) => ({
    name: `step 1’s exit reader, its frame pull over a followed two-up clip${speed === 1 ? '' : ` at ${speed}×`} (exitPullArgs)`,
    args: (): string[] => {
      const p = followed(true)
      const c = { ...p.clips[0], speed, duration: p.clips[0].duration / speed }
      return exitPullArgs(c, { path: '/tmp/v.mp4' }, 30, followKeys(p, c, 30), [22, 23, 24, 90], '/tmp/exit/%05d.png')
    }
  })),
  {
    name: 'step 1’s exit reader, a contact sheet (exitSheetArgs)',
    args: () =>
      exitSheetArgs(
        [0, 1, 2].map((i) => ({
          file: `/tmp/exit/${i}.png`,
          size: { width: W, height: H },
          boxes: [
            { rect: { x: 40, y: 0, width: 202, height: 180 }, colour: EXIT_COLOURS.crop },
            { rect: { x: 300, y: 180, width: 202, height: 180 }, colour: EXIT_COLOURS.bottom },
            { rect: { x: 80.4, y: 60.6, width: 51.2, height: 50.4 }, colour: EXIT_COLOURS.face }
          ]
        })),
        '/tmp/exit/sheet.png'
      )
  }
]

describe('a filter graph runs on the oldest bundled ffmpeg', () => {
  for (const { name, project: p, range, captionOverlay, filmEnds } of SHAPES) {
    it(`uses nothing merged after 2018-12-17 — ${name}`, () => {
      const graph = graphOf(p, range, captionOverlay, filmEnds)
      for (const { pattern, since, why } of TOO_NEW) {
        const hit = pattern.exec(graph)
        expect(
          hit,
          `"${hit?.[0]}" first shipped in ffmpeg ${since}, and was merged after ` +
            `the Windows build's 2018-12-17 snapshot of master — ${why}`
        ).toBeNull()
      }
    })
  }

  describe('no pixel of a geq keeps a number for itself', () => {
    /*
     * The 2018 build works a geq out in several threads that share ONE set of
     * `st`/`ld` variables (libavfilter/vf_geq.c at f22fcd4: `AVExpr *e[4]`);
     * the Mac's has a set for each thread. So a number stored for a pixel is
     * read by another thread's pixel: on 2026-12-26 a soft rounded window came
     * out as noise on Windows, 255 levels off, and right on the Mac. What every
     * row stores the same (a curve of T, at X = 0) is safe.
     */
    const kept = (expression: string): string[] => {
      const [, stores, rest] = /^(?:if\(eq\(X,0\),(.*?),0\);)?(.*)$/s.exec(expression)!
      const wrong = [...rest.matchAll(/\bst\([^,]*,/g)].map((m) => `a store at every pixel: ${m[0]}`)
      if (stores && /\b(?:[XY]|SW|SH|p|lum|cb|cr|r|g|b|alpha)\b/.test(stores)) wrong.push(`a store that is not the same in every row: ${stores}`)
      return wrong
    }
    const geqs = (graph: string): string[] => [...graph.matchAll(/\bgeq=((?:[a-z]+='[^']*':?)+)/g)].flatMap((m) => [...m[1].matchAll(/='([^']*)'/g)].map((e) => e[1]))

    it('in any graph above', () => {
      let read = 0
      for (const { name, project: p, range, captionOverlay } of SHAPES) {
        const graph = graphOf(p, range, captionOverlay)
        const found = geqs(graph)
        expect(found.length >= [...graph.matchAll(/\bgeq=/g)].length, `${name}: every geq read`).toBe(true)
        read += found.length
        for (const e of found) expect(kept(e), name).toEqual([])
      }
      expect(read).toBeGreaterThan(10)
    })

    it('in any mask, still or moving', () => {
      const keys = [{ frame: 0, value: 0.3 }, { frame: 9, value: 0.4 }]
      let [soft, moving] = [0, 0]
      for (const kind of ['rectangle', 'ellipse', 'linear'] as MaskKind[])
        for (const rotation of [0, 25])
          for (const radius of [0, 0.12, 1])
            for (const feather of [0, 0.4, 1])
              for (const keyed of [undefined, { maskX: keys }, { maskY: keys, maskWidth: keys, maskHeight: keys }])
                for (const stream of [{ width: 160, height: 90 }, { width: 90, height: 160 }]) {
                  const shape: MaskShape = { kind, x: 0.5, y: 0.5, width: 0.4, height: 0.3, rotation, radius, feather, invert: false }
                  const e = maskExpression(shape, keyed && { keyframes: keyed, fps: 30, durationFrames: 10 }, stream)
                  expect(kept(e), JSON.stringify({ kind, rotation, radius, feather })).toEqual([])
                  if (/if\(gt\(/.test(e)) soft++
                  if (e.startsWith('if(eq(X,0),')) moving++
                }
      // The two kinds of formula that have a reason to hold a number were among them.
      expect([soft > 0, moving > 0]).toEqual([true, true])
    })
  })

  it('still mixes rather than silently dropping a stream', () => {
    /*
     * The guard above is satisfied by emitting no audio at all, so this pins
     * the thing it is guarding: three sources still reach one output, and the
     * amix that joins them still compensates for its own normalisation.
     */
    const graph = graphOf(SHAPES[2].project)
    expect(graph).toMatch(/amix=inputs=2:duration=longest:dropout_transition=0,volume=2/)
    expect(graph).toContain('apad,asetpts=N,atrim=end=')
    // Each on its own clock first, in the words of the helper's own sound command (below) and one more of the resampler's, all of 2013 and before.
    expect([...graph.matchAll(/\[\d+:a\]aformat=[^,]*,aresample=\d+:async=1:min_hard_comp=0\.03:first_pts=0,/g)]).toHaveLength([...graph.matchAll(/\[\d+:a\]/g)].length)
    expect(graph).toContain('sidechaincompress')
  })

  it('reaches the PNG still’s conversion, ahead of its hold and its move, so the scan above is not of a graph without it', () => {
    const graph = graphOf(SHAPES.find((s) => s.name === CLEAR_PNG)!.project)
    expect(graph).toMatch(/\[0:v\]format=rgba,[^;]*loop=loop=\d+:size=1,[^;]*zoompan=/)
  })

  it('reaches what goes on behind a film’s last picture, so the scan above is not of a graph without it', () => {
    const shape = SHAPES.find((s) => s.name === RUNS_OUT)!
    expect([...graphOf(shape.project, undefined, undefined, shape.filmEnds).matchAll(/tpad=stop_mode=clone:stop_duration=[\d.]+,select='lte\(t,[\d.]+\)\+gte\(t-prev_selected_t,0\.015\)'/g)]).toHaveLength(2)
  })

  it('reaches the short frames ahead of a drawn line, and no other form of them, so the scan above is not of a graph without them', () => {
    const graph = graphOf(SHAPES.find((s) => s.name === DRAWN_LINE)!.project)
    expect([...graph.matchAll(/asetnsamples=[^,;[\]]*/g)].map((m) => m[0])).toEqual(['asetnsamples=n=256:p=0'])
    expect(graph).toContain(',asetnsamples=n=256:p=0,volume=volume=')
    // Only where a line is drawn: a clip at one level has nothing to smooth.
    expect(graphOf(SHAPES.find((s) => s.name === SEVERAL)!.project)).not.toContain('asetnsamples')
  })

  it('reaches the limiter and the meter, so the scan below is not of a loudness without them', () => {
    const measure = ANALYSIS_SHAPES.find((s) => s.name === HEARD_MIX)!.args().join(' ')
    expect(measure).toMatch(/volume=6\.00dB,.*alimiter=limit=[\d.]+:attack=5:release=50:level=disabled,.*ebur128=peak=true:framelog=verbose,aformat=channel_layouts=stereo\[aout\]/)
    expect(heardMix().args.join(' ')).toContain('alimiter=')
  })

  it('reaches the drawn shapes’ clocks and the late turn, so the scan above is not of a graph without them', () => {
    const graph = graphOf(SHAPES.find((s) => s.name === FILLED)!.project)
    expect(graph).toMatch(/fps=30,tpad=start_mode=clone:start=10\[sh0\]/)
    expect(graph).toMatch(/fps=30,tpad=stop_mode=clone:stop=10,trim=start_frame=10:end_frame=40,setpts=PTS-STARTPTS\[sh1\]/)
    // The turn waits for the shape: it stands after the merge, not before it.
    expect(graph).toMatch(/alphamerge\[mm0\];\[mm0\]rotate=/)
  })

  it('reaches the clip maker’s song: three clips of it delayed, faded and ducked, so the scan above is not of a graph without them', () => {
    const shape = SHAPES.find((s) => s.name === SONG_UNDER_CARD)!
    expect(musicClips(shape.project)).toHaveLength(3)
    const graph = graphOf(shape.project)
    expect(graph).toContain('sidechaincompress')
    // The head's fade in, two crossfades (each an out and an in) and the tail's fade out: six afades, every one qsin.
    const fades = [...graph.matchAll(/afade=t=(in|out)[^,;[\]]*/g)].map((m) => m[0])
    expect(fades).toHaveLength(6)
    for (const f of fades) expect(f).toContain('curve=qsin')
    expect(graph).not.toMatch(/\baloop\b/)
  })

  it('reaches the clip maker’s dissolve: the second clip fades in over the first, their sounds crossing, so the scan above is not of a graph without it', () => {
    const shape = SHAPES.find((s) => s.name === CARDS_BLENDED)!
    expect(shape.project.clips.find((c) => c.id === 'b')?.transitionIn).toEqual({ id: 'dissolve', durationFrames: 10 })
    const graph = graphOf(shape.project)
    expect(graph).toMatch(/fade=t=in:st=0:d=[\d.]+:alpha=1/)
    // The overlap's sound: an out on the first clip and an in on the second, both equal-power.
    const fades = [...graph.matchAll(/afade=t=(in|out)[^,;[\]]*/g)].map((m) => m[0])
    expect(fades.filter((f) => f.startsWith('afade=t=out'))).toHaveLength(1)
    expect(fades.filter((f) => f.startsWith('afade=t=in'))).toHaveLength(1)
    for (const f of fades) expect(f).toContain('curve=qsin')
    expect(graph).not.toMatch(/\bxfade\b/)
  })

  it('reaches a delayed clip, and every delay in every shape is in samples', () => {
    /*
     * `adelay=<n>S|<n>S|…` places each clip on its exact sample (docs/CLIPS.md
     * §3.3, EFFECTS.md §39); whole milliseconds put a split 16 samples apart.
     *
     * Dated, not run here. The `S` form is b5314333de, 2016-08-11 ("make it
     * possible to delay channels by exact number of samples"). At the Windows
     * build's own commit, f22fcd4 (committed 2018-12-17), each entry is read
     *
     *     ret = av_sscanf(arg, "%d%c", &d->delay, &type);
     *
     * and is samples when `ret == 2 && type == 'S'`; anything else falls to
     * `%f` milliseconds. (The plan cited 7748f395de: a vf_select commit of
     * 2018-11-11 whose tree it read — the right file, the wrong commit.) The
     * render check, tests/integration/audioSplit.int.test.ts, is the run, in
     * Windows CI.
     *
     * The CASE matters. Lowercase `s` is seconds, and that is 35a8179149,
     * 2019-01-01 — after the floor. On the 2018 build `2s` scans as 2 and 's',
     * fails the `'S'` test, falls to `%f` and is 2 ms: silently wrong, no
     * error. The case-sensitive /^\d+S$/ below is the guard against it.
     *
     * Every site in every shape, not the first.
     */
    const sites = new Map<string, number>()
    for (const { name, project: p, range, captionOverlay } of SHAPES) {
      let n = 0
      for (const m of graphOf(p, range, captionOverlay).matchAll(/adelay=([^,;[\]]*)/g)) {
        n++
        for (const entry of m[1].split('|')) expect(entry, name).toMatch(/^\d+S$/)
      }
      sites.set(name, n)
    }
    // The scan is not of graphs without a delay in them: each shape with a
    // clip off zero reached one (five today; more is fine)…
    expect([...sites.values()].filter((n) => n > 0).length).toBeGreaterThanOrEqual(5)
    // …and the shape with two clips off zero reached both.
    expect(sites.get(SEVERAL)).toBeGreaterThanOrEqual(2)
  })

  it('reaches the caption bake, its clock scaled once, before fps, so the scan above is not of a graph without it', () => {
    const shape = SHAPES.find((s) => s.name === BAKED)!
    const args = buildRenderPlan({ project: shape.project, outputPath: '/tmp/out.mp4', captionOverlay: shape.captionOverlay }).args
    // The list is one more input, read by the concat demuxer, with no input option of its own: the
    // token before `-f concat` is the previous input's path, after its `-i`.
    const sites = args.flatMap((a, i) => (a === BAKE!.listPath ? [i] : []))
    expect(sites, 'the list in the argv').toHaveLength(1)
    const at = sites[0]
    expect(args.slice(at - 5, at + 1)).toEqual(['-f', 'concat', '-safe', '0', '-i', BAKE!.listPath])
    expect(args[at - 7], 'an input option before -f concat').toBe('-i')
    // Its chain, at its one site, by filter and order only: a time base set, the clock moved once, then onto
    // the shape's 30 fps frames. The expressions are not pinned. More than one form is frame-exact (§44
    // measured `fps=25,settb=AVTB,setpts=N/(30*TB)` as well), and whether a form puts each picture on its
    // frame is captionBakeTiming.int's to say, on decoded frames. This checks that the floor's three filters
    // are what the bake reaches.
    const graph = graphOf(shape.project, undefined, shape.captionOverlay)
    const chains = [...graph.matchAll(/\[(\d+):v\]([^[;]*)\[cap\]/g)]
    expect(chains, 'caption chains').toHaveLength(1)
    const steps = chains[0][2].split(',')
    const setpts = steps.flatMap((f, i) => (f.startsWith('setpts=') ? [i] : []))
    expect(setpts, `${chains[0][2]}: the clock moved once`).toHaveLength(1)
    const order = [steps.findIndex((f) => f.startsWith('settb=')), setpts[0], steps.lastIndexOf('fps=30')]
    expect(order.every((i) => i >= 0), `${chains[0][2]} has settb, setpts and fps=30`).toBe(true)
    expect([...order].sort((a, b) => a - b), `${chains[0][2]} in order`).toEqual(order)
    expect(graph).toContain(`[cap]overlay=0:${BAKE!.y}:shortest=1`)
  })

  it('reaches the footage zoom, one frame in for one out, at the project rate', () => {
    /*
     * Membership and order, not the expression. Every zoompan in the shape (one
     * today), its chain read back to the input label: an `fps=30` before it, and
     * `d=1`. `d=<the clip's length>` froze the clip on its first frame, and
     * `d=1` without the `fps=` played 60 fps footage at half speed
     * (EFFECTS.md §46); which frames each form shows is zoomVideo.int's to say.
     */
    const graph = graphOf(SHAPES.find((s) => s.name === ZOOMED)!.project)
    const chains = [...graph.matchAll(/\[\d+:v\]([^;]*)/g)].map((m) => m[1]).filter((c) => c.includes('zoompan='))
    expect(chains, 'chains with a zoompan').toHaveLength(1)
    const steps = chains[0].split(/,(?![^']*'(?:[^']*'[^']*')*[^']*$)/)
    const zoom = steps.findIndex((f) => f.startsWith('zoompan='))
    expect(steps.slice(0, zoom), 'an fps= before the zoompan').toContain('fps=30')
    expect(steps[zoom].split(':'), 'one output frame per input frame').toContain('d=1')
  })

  it('reaches a clip with one key each, so the scan above is not of a graph without them', () => {
    const graph = graphOf(SHAPES.find((s) => s.name === LONE_KEYS)!.project)
    for (const filter of ["zoompan=z='1.50000'", 'rotate=12*PI/180', 'colorchannelmixer=aa=0.500']) {
      expect(graph.split(filter), filter).toHaveLength(2)
    }
    expect(graph).not.toContain('geq=')
  })

  it('reaches the shadow and the glow, each its own way, so the scan above is not of a graph without them', () => {
    const graph = graphOf(SHAPES.find((s) => s.name === CAST)!.project)
    expect(graph.split('gblur=sigma=')).toHaveLength(3)
    expect(graph).toContain('blend=c3_mode=multiply')
    expect(graph).toContain('fade=t=out:')
    expect(graph).toContain('ld(0)')
  })

  it('reaches the followed crop and the stacked two-up, so the scan above is not of a graph without them', () => {
    // Counted, not found: each site the shape is meant to have, and no more.
    const sites = (graph: string, re: RegExp): number => [...graph.matchAll(re)].length
    const one = graphOf(SHAPES.find((s) => s.name === FOLLOWED)!.project)
    expect(sites(one, /fps=30:start_time=0,crop=w='min\(202,in_w\)':h='min\(360,in_h\)':x='max\(0,min\(/g), 'the clock then the keyed crop').toBe(1)
    expect(sites(one, /\*gte\(t,\d+\.\d{6}\)/g), 'held steps').toBeGreaterThanOrEqual(3)
    expect(sites(one, /\*\(3-2\*\(min\(1,max\(0,\(t-/g), 'a smoothstep pan').toBeGreaterThanOrEqual(1)
    const two = graphOf(SHAPES.find((s) => s.name === TWO_UP)!.project)
    expect(sites(two, /fps=30:start_time=0,split=2\[r0a\]\[r0b\];\[r0a\]crop=w=/g), 'the clock then the split').toBe(1)
    expect(sites(two, /crop=w=/g), 'two keyed crops').toBe(2)
    expect(sites(two, /\[r0t\]\[r0u\]vstack,tpad=stop_mode=clone:stop=1,/g), 'the stack and its tpad').toBe(1)
  })

  it('spawns every shape with its graph in a file, by an option the 2018 build has', () => {
    /*
     * The export does not pass the graph scanned above on its command line: it
     * writes it to a file and passes `-filter_complex_script <file>`
     * (docs/CLIPS.md §3.7, EFFECTS.md §47). That option is ffmpeg 2.0's (2013,
     * Changelog), and at the Windows build's f22fcd4 it is in the option table
     * (fftools/ffmpeg_opt.c:3478) and reads the file whole into the same
     * graph_desc `-filter_complex` fills (:3109). The newer spelling of the
     * same thing, `-/filter_complex <file>`, is 7.0 (2024): nothing spawned may
     * use it. Every shape, every argument.
     */
    for (const { name, project: p, range, captionOverlay } of SHAPES) {
      const args = buildRenderPlan({ project: p, outputPath: '/tmp/out.mp4', range, captionOverlay }).args
      const spawned = withGraphFile(args, '/tmp/graph-0.txt')
      expect(spawned.filter((a) => a === '-filter_complex_script'), name).toHaveLength(1)
      expect(spawned.filter((a) => a === '-filter_complex'), name).toHaveLength(0)
      expect(spawned.filter((a) => /^-\//.test(a)), `${name}: -/option is ffmpeg 7.0`).toEqual([])
      // What goes in the file is the graph the scan above read.
      expect(filterGraphOf(args), name).toBe(graphOf(p, range, captionOverlay))
    }
  })

  it('reaches the graphic’s overlay: its PNGs, the hold, the exit on alpha and the box’s place, so the scan above is not of a graph without them', () => {
    const shape = SHAPES.find((s) => s.name === GRAPHIC)!
    const args = buildRenderPlan({ project: shape.project, outputPath: '/tmp/out.mp4' }).args
    // The sequence is one image2 input, numbered from 0 at the project's rate (plan.ts's `-start_number 0 -framerate`).
    const sites = args.flatMap((a, i) => (a === GRAPHIC_PATTERN ? [i] : []))
    expect(sites, 'the pattern in the argv').toHaveLength(1)
    expect(args.slice(sites[0] - 5, sites[0] + 1)).toEqual(['-start_number', '0', '-framerate', '30', '-i', GRAPHIC_PATTERN])
    // Its input's index: the inputs before its own `-i`.
    const input = args.slice(0, sites[0] - 1).filter((a) => a === '-i').length
    // Its chain, at its one site, by step and order: the hold, then yuva420p, then the exit's geq on alpha; then the overlay at the box's x and y.
    const graph = graphOf(shape.project)
    const chains = [...graph.matchAll(new RegExp(`\\[${input}:v\\]([^;]*)\\[(v\\d+)\\]`, 'g'))]
    expect(chains, `chains from input ${input}: ${graph}`).toHaveLength(1)
    const chain = chains[0][1]
    const count = (re: RegExp): number => [...chain.matchAll(re)].length
    expect([count(/tpad=stop_mode=clone:/g), count(/format=yuva420p/g), count(/geq=/g), count(/:a='alpha\(X,Y\)\*/g)], `${chain}: tpad, yuva420p, geq, alpha keys`).toEqual([1, 1, 1, 1])
    const order = [chain.indexOf('tpad='), chain.indexOf('format=yuva420p'), chain.indexOf('geq=')]
    expect([...order].sort((a, b) => a - b), `${chain} in order`).toEqual(order)
    const overlays = [...graph.matchAll(new RegExp(`\\[${chains[0][2]}\\]overlay=x='${GRAPHIC_BOX.x}':y='${GRAPHIC_BOX.y}':format=yuv420:`, 'g'))]
    expect(overlays, 'the overlay at the box').toHaveLength(1)
  })

  it('reaches the range trims, so the scan above is not of a graph without them', () => {
    const shape = SHAPES.find((s) => s.range)!
    const graph = graphOf(shape.project, shape.range)
    expect(graph).toContain('trim=start=')
    expect(graph).toContain('atrim=start=')
  })
})

describe('every other ffmpeg command runs on the oldest bundled ffmpeg', () => {
  for (const { name, args } of ANALYSIS_SHAPES) {
    it(`uses nothing merged after 2018-12-17 — ${name}`, () => {
      const argv = args()
      expect(argv.length, name).toBeGreaterThan(0)
      const text = argv.join('\n')
      for (const { pattern, since, why } of TOO_NEW) {
        const hit = pattern.exec(text)
        expect(
          hit,
          `"${hit?.[0]}" first shipped in ffmpeg ${since}, and was merged after ` +
            `the Windows build's 2018-12-17 snapshot of master — ${why}`
        ).toBeNull()
      }
    })
  }

  it('reaches the filters it says it scans', () => {
    // The scan above is satisfied by an empty argv; this pins what the shapes hold.
    const filterOf = (argv: string[]): string => argv[argv.indexOf('-vf') + 1] ?? ''
    const byName = new Map(ANALYSIS_SHAPES.map((s) => [s.name, s.args()]))
    const part = byName.get(IN_PARTS.part)!.join(' ')
    for (const words of ['-itsoffset 3 -noaccurate_seek -ss 3.', '-itsoffset 3 -loop 1', 'trim=start_frame=120,', 'setpts=PTS-floor(', 'trim=start=0:end=', ':start_time=3']) expect(part, words).toContain(words)
    expect(byName.get(IN_PARTS.sound)!.join(' ')).toContain('[aout]')
    expect(byName.get(`${IN_PARTS.join}, libx264`)!.join(' ')).toContain('-auto_convert 0 -f concat -i list.txt')
    expect(filterOf(byName.get('a moment’s footage pre-pass, cropped')!)).toContain('crop=')
    const pulledFollow = filterOf(byName.get('a moment’s footage pre-pass over a followed clip')!)
    expect(pulledFollow, 'the pull’s keyed crop, before its trim').toMatch(/^fps=30:start_time=0,crop=w='[^']*':h='[^']*':x='max\(0,min\([^']*gte\(t,[^']*\),in_w-out_w\)\)'/)
    const pulledStack = filterOf(byName.get('a moment’s footage pre-pass over a followed clip, stacked two-up')!)
    expect([...pulledStack.matchAll(/\[r0t\]\[r0u\]vstack,tpad=stop_mode=clone:stop=1,/g)], 'the pull’s stack').toHaveLength(1)
    expect(filterOf(byName.get('a moment’s footage pre-pass, smooth slow motion')!)).toContain('minterpolate')
    // With all that opens a film in it: the size held, the cut's clock, the clip's length.
    expect(filterOf(byName.get('a steady clip’s motion analysis')!)).toMatch(/^scale,setpts=PTS-floor\([^,]*,trim=start=0:duration=[\d.]+,vidstabdetect=/)
    expect(filterOf(byName.get('the chroma-key scale probe (main, at launch)')!)).toContain('chromakey=')
    const helper = helperArgs()
    // fps's `round` and its `up` are in vf_fps.c's option table at f22fcd4 (:81, :85; read): each sample the frame
    // on screen at its ms (media.frame_args, EFFECTS.md §54), where the default rounding showed one 66.7 ms later.
    expect(filterOf(helper.frames).split(','), 'the frame stream').toEqual(expect.arrayContaining(['fps=5:round=up']))
    // indexOf is -1 for a missing -ss, which is "before" anything: present first, then before.
    expect(helper.frames.indexOf('-ss'), 'the frame stream seeks').toBeGreaterThanOrEqual(0)
    expect(helper.frames.indexOf('-ss'), 'the seek before the input').toBeLessThan(helper.frames.indexOf('-i'))
    expect(filterOf(helper.frame)).toMatch(/^scale=/)
    // Its gaps kept as silence and its ends counted in samples, by filters of 2013 and before; the seek is early by the lead.
    expect(helper.sound[helper.sound.indexOf('-af') + 1]).toBe('aresample=44100:async=1:first_pts=0,atrim=start_sample=11025:end_sample=55125')
    expect(helper.sound.slice(0, helper.sound.indexOf('-i')).join(' ')).toContain('-ss 1.250')
    // A song's beats are laid on the same clock as the song in the export: its words.
    expect(helper.song[helper.song.indexOf('-af') + 1]).toBe('aresample=22050:async=1:min_hard_comp=0.03:first_pts=0')
    // And never a seek to 0, which is not the same as none (EFFECTS.md §75).
    expect(helper.song.slice(0, helper.song.indexOf('-i')).join(' ')).toContain('-ss 1.500')
    expect(helper.opens).not.toContain('-ss')
    // The scene pass: select's scene score, printed, on rgb24, on a branch that ends in a sink.
    const scene = filterOf(byName.get('step 1’s scene pass (sceneArgs — the shot finder)')!)
    expect(scene.split(/[,;]/), 'the scene pass').toEqual(expect.arrayContaining(['format=rgb24', 'metadata=print', 'nullsink']))
    expect(scene, 'the scene pass scores with select').toMatch(/(^|[,;\]])select='gt\(scene,/)
    // The exit reader's pull: the export's clock, then select on the slot; at 2× the retime first, as the render's chain.
    expect(filterOf(byName.get('step 1’s exit reader, its frame pull over a followed two-up clip (exitPullArgs)')!)).toBe(
      "fps=30:start_time=0,select='eq(n,22)+eq(n,23)+eq(n,24)+eq(n,90)'"
    )
    expect(filterOf(byName.get('step 1’s exit reader, its frame pull over a followed two-up clip at 2× (exitPullArgs)')!)).toMatch(
      /^setpts=PTS\/2,fps=30,fps=30:start_time=0,select='eq\(n,22\)/
    )
    // Its sheet: three boxes on each of three panels, then hstack.
    const sheet = byName.get('step 1’s exit reader, a contact sheet (exitSheetArgs)')!
    const sheetGraph = sheet[sheet.indexOf('-filter_complex') + 1]
    expect([...sheetGraph.matchAll(/drawbox=x=\d+:y=\d+:w=\d+:h=\d+:color=0x[0-9A-F]{6}:t=\d+/g)], 'the sheet’s boxes').toHaveLength(9)
    expect(sheetGraph, 'the sheet’s stack').toMatch(/;\[s0\]\[s1\]\[s2\]hstack=inputs=3$/)
  })
})

/*
 * M4 (docs/CLIPS.md §6.15, §6.11): three filters step 3 may reach for later,
 * asked of the bundled build, so that both CI runners answer for theirs.
 * Nothing here is emitted. `tmix` would be motion blur, `overlay`'s
 * `alpha=premultiplied` a raw RGBA path (M11), `perspective` the screen card's
 * ffmpeg alternative. One missing on the Windows build is struck from §13's
 * later options, never worked around; one used later goes into SHAPES and the
 * TOO_NEW scan above first.
 *
 * Presence is read from the TEXT, never the exit code. Measured on the Mac's
 * bundled 4.4 (2026-10-21, `-hide_banner -h filter=<name>`): an existing
 * filter's help begins with the line "Filter tmix", "Filter overlay",
 * "Filter perspective", exit 0; an unknown name prints "Unknown filter
 * 'nosuchfilter'." and ALSO exits 0, so the exit code says nothing. Both went
 * to stdout there, stderr empty; stdout and stderr are read together here so
 * the answer is read wherever the 2018 build puts it, and lines are split on
 * \r?\n for a Windows text-mode stdout. A line that is exactly "Filter <name>"
 * anywhere counts (the plan says the help BEGINS with it, as on the Mac; any
 * line is the simplest reading that a stray first line on the other build
 * cannot turn into "absent"). The control, a name no ffmpeg has, must read
 * absent: that is what keeps the read honest.
 */
const M4_FILTERS = ['tmix', 'overlay', 'perspective'] as const
const M4_CONTROL = 'nosuchfilter'

interface FilterHelp {
  name: string
  present: boolean
  exit: number | null
  /** The first non-empty line printed, for the notice. */
  first: string
  lines: string[]
  error?: string
}

function filterHelp(name: string): FilterHelp {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-h', `filter=${name}`], { encoding: 'utf8', windowsHide: true, timeout: 30_000 })
  const lines = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split(/\r?\n/)
  return {
    name,
    present: lines.some((l) => l === `Filter ${name}`),
    exit: r.status,
    first: lines.find((l) => l.trim() !== '') ?? '(nothing printed)',
    lines,
    error: r.error?.message
  }
}

/**
 * The values listed under each `<option>` line of a help text. An option's
 * line is indented two spaces ("  alpha             <int> …") and its named
 * values five ("     premultiplied   1 …"), as measured on the Mac. Every
 * occurrence is returned, not the first: the Mac's overlay help has one
 * `alpha` line (counted), and the notice says how many the other build has.
 */
function optionValues(lines: string[], option: string): string[][] {
  const at = new RegExp(`^ {2}${option}\\s+<`)
  return lines.flatMap((line, i) => {
    if (!at.test(line)) return []
    const values: string[] = []
    for (let j = i + 1; j < lines.length && /^ {3,}\S/.test(lines[j]); j++) values.push(lines[j].trim().split(/\s+/)[0])
    return [values]
  })
}

describe('M4: the filters step 3 may use later, asked of the bundled ffmpeg (docs/CLIPS.md §6.15)', () => {
  it('reads each filter’s presence from its help text, and records tmix, overlay’s alpha=premultiplied and perspective', () => {
    const probes = M4_FILTERS.map(filterHelp)
    const control = filterHelp(M4_CONTROL)
    const overlay = probes.find((p) => p.name === 'overlay')!
    const alphas = optionValues(overlay.lines, 'alpha')
    const premultiplied = alphas.some((values) => values.includes('premultiplied'))
    // The build's own version line, so the notice says which ffmpeg answered (the plan is silent; one more spawn).
    const version = spawnSync(FFMPEG, ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 30_000 })
    const said = (p: FilterHelp): string =>
      `${p.name}: ${p.present ? 'present' : 'ABSENT'} (exit ${p.exit}; first line "${p.first}"${p.error ? `; ${p.error}` : ''})`
    ciNotice(
      'oldestFfmpeg: M4 probes',
      [
        `${process.platform}-${process.arch}: ${(version.stdout ?? '').split(/\r?\n/)[0] || '(no version line)'}`,
        ...probes.map((p) =>
          p === overlay
            ? `${said(p)}; alpha with premultiplied: ${premultiplied ? 'listed' : 'NOT LISTED'} (${alphas.length} alpha option line(s); values ${alphas.map((v) => v.join(', ') || 'none').join(' / ') || 'none'})`
            : said(p)
        ),
        `control ${said(control)}`
      ].join('\n')
    )
    // Only these two are asserted; the rest is the notice's to record (§6.11).
    expect(overlay.present, `overlay's help was not read: ${said(overlay)}`).toBe(true)
    expect(control.present, `the control "${M4_CONTROL}" read as present: ${said(control)}`).toBe(false)
  })
})
