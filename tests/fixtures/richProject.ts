import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, DEFAULT_TEXT, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { DEFAULT_KEY } from '@shared/render/chromaKey'
import { DEFAULT_CAROUSEL } from '@shared/render/carousel'
import { DEFAULT_PAPER } from '@shared/render/paper'
import { defaultMask } from '@shared/render/mask'
import { GLOW, SHADOW } from '@shared/render/shadow'
import type { GraphicSpec } from '@shared/graphics/template'

/*
 * One project holding every kind of thing a project can hold, each field set
 * to a value of the kind the app writes there: every clip kind (footage,
 * stills with each move, text with its frames, a colour card, a title, an
 * adjustment layer, newspaper clippings, a card ring, a moment, a graphic and
 * its sound), masks with waves, keys, grades with curves and a look, a
 * followed crop, a shadow and a glow, ramps, voices, fades, keyframes on every property, a motion
 * path, mattes, transitions, captions with overrides and looks, transcripts,
 * a depth bake, graphic proposals, folders.
 *
 * Used by the security tests (tests/projectSanitize.test.ts, B3/B4/B5): the
 * loader must hand it back exactly as it was, and a hostile value put in any
 * of its leaves must not come out of the loader, or reach the export's
 * arguments. The paths are made-up local paths under `root`; nothing here is
 * ever read unless a caller makes the files.
 */

export const GRAPHIC_SPECS: { id: string; spec: GraphicSpec }[] = (
  JSON.parse(readFileSync(join(__dirname, 'graphics', 'specs.json'), 'utf8')) as { specs: { id: string; spec: GraphicSpec }[] }
).specs

export function richProject(root = '/forge-rich'): Project {
  const at = (name: string): string => `${root}/${name}`
  const video: MediaAsset = {
    id: 'asset-video',
    path: at('ceremony.mp4'),
    relativeTo: 'clips/ceremony.mp4',
    name: 'ceremony.mp4',
    kind: 'video',
    durationFrames: 900,
    width: 1920,
    height: 1080,
    fps: 29.97,
    hasVideo: true,
    hasAudio: true,
    size: 123456789,
    credit: {
      source: 'link',
      title: 'Our day',
      author: null,
      pageUrl: 'https://www.youtube.com/watch?v=abc',
      line: 'Our day — https://www.youtube.com/watch?v=abc',
      attributionRequired: false,
      fetchedAt: '2026-11-25T10:00:00.000Z'
    },
    speaker: 'Priya',
    folder: 'Ceremony'
  }
  const photo: MediaAsset = {
    id: 'asset-photo',
    path: at('cache/converted/bride.png'),
    source: at('Bride 5_30pm.heic'),
    name: 'Bride 5_30pm.heic',
    kind: 'image',
    durationFrames: 150,
    width: 3024,
    height: 4032,
    rotation: 90,
    fps: null,
    hasVideo: true,
    hasAudio: false,
    size: 2048000,
    leaveOut: true
  }
  const song: MediaAsset = {
    id: 'asset-song',
    path: at('song.mp3'),
    name: 'song.mp3',
    kind: 'audio',
    durationFrames: 5400,
    width: null,
    height: null,
    fps: null,
    hasVideo: false,
    hasAudio: true,
    size: 8000000,
    broughtBy: 'director.sound'
  }
  const vocals: MediaAsset = {
    id: 'asset-vocals',
    path: at('stems/0123456789abcdef.vocals.wav'),
    name: 'ceremony (vocals)',
    kind: 'audio',
    durationFrames: 600,
    width: null,
    height: null,
    fps: null,
    hasVideo: false,
    hasAudio: true,
    size: 3528044,
    half: { of: 'asset-video', part: 'vocals', fromMs: 90000 }
  }
  const print: MediaAsset = {
    id: 'asset-print',
    path: at('prints/0123456789abcdef-1274.png'),
    name: 'Bride 5_30pm.heic (printed dots)',
    kind: 'image',
    durationFrames: 150,
    width: 1080,
    height: 1440,
    fps: null,
    hasVideo: true,
    hasAudio: false,
    size: 210000,
    library: true,
    cutout: { of: 'asset-photo', cut: 'subject', box: { x: 0.1, y: 0, width: 0.8, height: 1 }, look: { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2', ground: '#e5281e' } }
  }
  const card: MediaAsset = {
    id: 'asset-card',
    path: at('titles/text-1.png'),
    name: 'Text',
    kind: 'image',
    durationFrames: 90,
    width: 1920,
    height: 1080,
    fps: null,
    hasVideo: true,
    hasAudio: false,
    size: 0,
    frames: { pattern: at('titles/text-1.seq/%05d.png'), count: 12, box: { x: 100, y: 200, width: 840, height: 300 } }
  }
  const sticker: MediaAsset = {
    id: 'asset-sticker',
    path: at('library/stickers/heart.mp4'),
    matte: at('library/stickers/heart.matte.mp4'),
    name: 'heart',
    kind: 'video',
    durationFrames: 60,
    width: 512,
    height: 512,
    fps: 30,
    hasVideo: true,
    hasAudio: false,
    size: 40000,
    library: true
  }
  const blank: MediaAsset = { ...card, id: 'asset-blank', path: at('titles/adjust-1.png'), name: 'Adjustment', frames: undefined }
  delete blank.frames

  const base: Omit<Clip, 'id' | 'assetId' | 'trackId' | 'start' | 'duration'> = {
    inPoint: 0,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const graphicSpec: GraphicSpec = {
    ...GRAPHIC_SPECS[0].spec,
    grounding: { assetId: 'asset-video', sentence: 'ten lakh views', words: [3, 4, 5] },
    subject: { clipId: 'clip-footage-1', box: { x: 0.2, y: 0.1, width: 0.4, height: 0.6 }, ms: 1200 },
    depth: 'tilt',
    hero: true,
    anchor: { assetId: 'asset-video', event: 'drop' },
    style: 'neon',
    sources: [{ title: 'A page', url: 'https://example.org/p', outlet: 'Example', date: '2026-11-01', licence: 'cc-by' }],
    proposal: { reason: 'pointed' }
  }

  const clips: Clip[] = [
    {
      ...base,
      id: 'clip-footage-1',
      assetId: 'asset-video',
      trackId: 'v1',
      start: 0,
      duration: 120,
      inPoint: 30,
      volume: 0.8,
      transform: { x: 0.1, y: -0.2, scale: 1.2, scaleY: 1.1, fit: 'cover', rotation: 12.5, opacity: 0.9 },
      color: {
        brightness: 0.05,
        contrast: 1.1,
        saturation: 0.9,
        temperature: 0.2,
        tint: -0.1,
        curves: { master: [{ x: 0, y: 0.05 }, { x: 1, y: 0.95 }], r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.55 }, { x: 1, y: 1 }] },
        lut: { file: at('looks/teal.cube'), name: 'Teal', intensity: 0.5 }
      },
      crop: { x: 100, y: 0, width: 1080, height: 1080 },
      follow: { phrase: 'the bride', offsets: { 0: 0.1, 2400: -0.05 }, halfOffsets: { 0: { top: { x: 0.1, y: 0 }, bottom: { x: 0, y: 0.1 } } }, twoUp: false, version: 3 },
      speed: 0.5,
      smoothSlow: true,
      fadeIn: 6,
      fadeOut: 9,
      voice: { id: 'deep' },
      mask: { ...defaultMask('grade'), shape: { ...defaultMask().shape, kind: 'rectangle', radius: 0.2, wave: { vertical: { cycles: 2, phase: 0.5, from: 0.1, to: 0.3 } } } },
      keyframes: {
        zoom: [{ frame: 0, value: 1 }, { frame: 60, value: 1.3, ease: 'smooth' }],
        rotation: [{ frame: 0, value: 0 }, { frame: 60, value: 15, ease: 'hold' }],
        opacity: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }],
        volume: [{ frame: 0, value: 1 }, { frame: 100, value: 0.25, ease: 'linear' }],
        maskX: [{ frame: 0, value: 0.4 }, { frame: 30, value: 0.6 }]
      },
      path: [{ frame: 0, x: 0, y: 0 }, { frame: 60, x: 0.3, y: -0.1 }],
      key: { ...DEFAULT_KEY },
      shadow: { ...SHADOW },
      generatedBy: { rule: 'director.select', reason: 'the best laugh' }
    },
    {
      ...base,
      id: 'clip-footage-2',
      assetId: 'asset-video',
      trackId: 'v1',
      start: 110,
      duration: 90,
      inPoint: 300,
      ramp: { from: 0.5, to: 2 },
      steady: true,
      transitionIn: { id: 'dissolve', durationFrames: 10 }
    },
    { ...base, id: 'clip-freeze', assetId: 'asset-video', trackId: 'v1', start: 200, duration: 30, inPoint: 400, hold: true },
    {
      ...base,
      id: 'clip-photo-burns',
      assetId: 'asset-photo',
      trackId: 'v2',
      start: 0,
      duration: 150,
      motion: { kind: 'kenburns', direction: 'inLeft', amount: 0.15, window: { from: 30, length: 300 } },
      shadow: { ...GLOW }
    },
    {
      ...base,
      id: 'clip-photo-shake',
      assetId: 'asset-photo',
      trackId: 'v2',
      start: 150,
      duration: 60,
      motion: { kind: 'shake', amount: 0.05, hz: 8, decay: 0.6, anchor: 'subject' },
      planes: 'front'
    },
    { ...base, id: 'clip-photo-depth', assetId: 'asset-photo', trackId: 'v2', start: 210, duration: 60, motion: { kind: 'parallax', direction: 'panRight', amount: 0.1 } },
    {
      ...base,
      id: 'text-mo3x2k-abcde',
      assetId: 'asset-card',
      trackId: 'v3',
      start: 0,
      duration: 90,
      text: { ...DEFAULT_TEXT, content: 'PRIYA & ARJUN', styleId: 'gradient', animationId: 'rise', highlight: { word: 1, color: '#ffd400', scale: 1.2 }, wordColors: [{ word: 0, color: '#2f6bff' }, { word: 2, color: '#FF3B30' }], glow: 0.5, glowColor: '#2f6bff', leading: 0.9, margin: 0.08, offsetX: 0.02, offsetY: -0.05, version: 4 },
      matteOnly: true
    },
    { ...base, id: 'auto-props.keyword-0-mo3x2k', assetId: 'asset-video', trackId: 'v3', start: 0, duration: 90, matte: { clipId: 'text-mo3x2k-abcde' } },
    { ...base, id: 'solid-1', assetId: 'asset-card', trackId: 'v3', start: 100, duration: 30, solid: { color: '#202020', opacity: 0.6, version: 2, gradient: { to: '#1f49d8', via: '#6a2bd9', angle: 90, round: { x: 0.4, y: 0.1, size: 1.2, centre: 'from' } }, shape: { kind: 'fade', ratio: 0.9, cell: 0.034, from: 0, to: 0.47, way: 'down' } } },
    { ...base, id: 'adjust-1', assetId: 'asset-blank', trackId: 'v3', start: 140, duration: 30, adjustment: true, color: { brightness: 0.1, contrast: 1.2, saturation: 1.3 } },
    { ...base, id: 'title-1', assetId: 'asset-card', trackId: 'v3', start: 180, duration: 30, title: { template: 'titles/lower-third.svg', texts: ['Priya', 'Bride'], version: 1 } },
    { ...base, id: 'poster-mo3x2k-1-abcde', assetId: 'asset-card', trackId: 'v3', start: 400, duration: 60, text: { ...DEFAULT_TEXT, content: 'better', version: 1 }, poster: { line: 'line-mo3x2k-abcde', part: 'big', design: 'disc.0', of: '["Your photos deserve better",{"from":3,"count":1},[{"asset":"asset-photo"}],"disc.0",2.5,0.563]', role: 'accent', edge: 'paper' } },
    { ...base, id: 'paper-1', assetId: 'asset-card', trackId: 'v3', start: 220, duration: 45, paper: { ...DEFAULT_PAPER, keyword: 'forever', mode: 'letters', reveal: 'type', shape: 'torn', scale: 1.1, distortion: 0.3, texture: 0.4, highlight: '#ffeb3b', paper: '#f3ead8', ink: '#111111', headline: 'Wed', masthead: 'The Times' } },
    { ...base, id: 'ring-1', assetId: 'asset-card', trackId: 'v3', start: 270, duration: 60, carousel: { ...DEFAULT_CAROUSEL, assetIds: ['asset-photo', 'asset-photo'] } },
    { ...base, id: 'dir-moment-1', assetId: 'asset-card', trackId: 'v3', start: 105, duration: 12, moment: { kind: 'whip-blur', from: { clipId: 'clip-footage-1' }, to: { clipId: 'clip-footage-2' }, seconds: 0.4, intensity: 0.6, seed: 77, version: 1 } },
    { ...base, id: 'dir-moment-2', assetId: 'asset-card', trackId: 'v3', start: 330, duration: 60, moment: { kind: 'kinetic-type', to: { clipId: 'clip-photo-depth' }, seconds: 2, intensity: 0.5, seed: 3816307015, text: 'Forever', version: 1 } },
    { ...base, id: 'graphic-mo3x2k-abcde', assetId: 'asset-card', trackId: 'v3', start: 400, duration: 75, graphic: graphicSpec },
    { ...base, id: 'graphic-sound-1', assetId: 'asset-song', trackId: 'a2', start: 400, duration: 20, forGraphic: 'graphic-mo3x2k-abcde', volume: 0.5 },
    { ...base, id: 'sticker-1', assetId: 'asset-sticker', trackId: 'v3', start: 500, duration: 60, propSoundOff: true, propSoundWas: { file: 'shutter.wav', trackId: 'a2', start: 4, duration: 9, inPoint: 0, volume: 0.2, fadeOut: 3, propSoundLevel: 0.2 } },
    {
      ...base,
      id: 'music-1',
      assetId: 'asset-song',
      trackId: 'a1',
      start: 0,
      duration: 600,
      directorTrim: { duration: 900, fadeOut: 30, silenced: true },
      audioDetached: true,
      keyframes: { volume: [{ frame: 0, value: 1 }, { frame: 300, value: 0.5 }] }
    }
  ]

  const project: Project = {
    ...emptyProject('Rich'),
    id: 'p-rich-1',
    settings: { ...DEFAULT_SETTINGS, width: 1080, height: 1920, fps: 30, loudness: -14 },
    assets: [video, photo, song, card, sticker, blank, vocals, print],
    tracks: [
      { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
      { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false, director: true },
      { id: 'v3', kind: 'video', name: 'V3', muted: false, hidden: false, locked: true },
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, duck: true },
      { id: 'a2', kind: 'audio', name: 'A2', muted: false, hidden: false, locked: false, solo: false, dialogue: true }
    ],
    clips,
    transcripts: {
      'asset-video': {
        assetId: 'asset-video',
        language: 'en',
        model: 'whisper-small',
        durationMs: 30000,
        words: [
          { index: 0, text: 'ten', startMs: 0, endMs: 300, confidence: 0.9 },
          { index: 1, text: 'lakh', startMs: 300, endMs: 600, confidence: null },
          { index: 2, text: 'views', startMs: 600, endMs: 900, confidence: 0.8 }
        ],
        segments: [{ id: 's0', startMs: 0, endMs: 900, text: 'ten lakh views', wordStart: 0, wordEnd: 3 }],
        approximate: true
      }
    },
    vocabulary: 'Priya, Arjun',
    parallax: {
      'asset-photo': {
        width: 1512,
        height: 2016,
        separated: true,
        spread: 0.6,
        subject: true,
        subjectBox: { x: 0.3, y: 0.2, width: 0.4, height: 0.7 },
        layers: [
          { file: at('depth/bride-0.png'), index: 0, depth: 0.1, coverage: 0.7 },
          { file: at('depth/bride-1.png'), index: 1, depth: 0.9, coverage: 0.3 }
        ]
      }
    },
    captions: { enabled: true, styleId: 'pop', overrides: { fontSize: 70, primaryColour: '#ffffff', bold: true }, placement: 'smart', looks: 'smart2' },
    graphics: { styleId: 'neon', overrides: { accent: '#2663e9' }, sound: true },
    graphicProposals: [{ id: 'graphic-proposal-1', clipId: 'clip-footage-1', spec: GRAPHIC_SPECS[1].spec, rule: 'graphics', note: 'Check the number' }],
    folders: ['Ceremony'],
    propSounds: false,
    posters: {
      words: 'Your photos deserve better\n\n  Stop scrolling ',
      lines: [
        { id: 'line-mo3x2k-abcde', big: { from: 3, count: 1 }, pictures: [{ asset: 'asset-photo' }], design: 'disc.0', seconds: 2.5, own: ['pictures', 'seconds'], built: '["Your photos deserve better",{"from":3,"count":1},[{"asset":"asset-photo"}],"disc.0",2.5,0.563]' },
        { id: 'line-mo3x2k-fghij', big: { from: 0, count: 1 }, pictures: [{ prop: 'phone' }], design: 'foot.1' }
      ],
      look: { id: 'dots', paper: '#f2e6c8', accent: '#e5281e', ink: '#14110f', light: '#faf4e2', dot: 0.0118, letters: 'capitals' },
      timing: 'song'
    }
  }
  return project
}

/**
 * The rich project with its values at the ends of what the app writes, for
 * the loader's "opens exactly as it was saved" (tests/projectSanitize.test.ts):
 * a bound set too tight cuts one of these and the deep-equal fails. Volume at
 * the most a clip is turned up (audibility.ts MAX_GAIN), speeds at the slider's
 * two ends (speed.ts MIN_SPEED, MAX_SPEED), turns of -90, 270 and 12.5
 * degrees, a shadow at the ends of its sliders, an 8K file four hours long at 60 fps (864000 frames), negative
 * places and key values, a 32-bit seed, a caption style with its own face and
 * colours, and a file whose Mac name holds a colon ("Bride 5:30pm.jpg").
 */
export function boundaryProject(root = '/forge-rich'): Project {
  const base = richProject(root)
  const long = 864000
  const assets = base.assets.map((a, i) =>
    i === 0
      ? { ...a, width: 7680, height: 4320, durationFrames: long, fps: 60, relativeTo: 'clips/Bride 5:30pm.jpg', path: `${root}/Bride 5:30pm.jpg` }
      : a
  )
  const clips = base.clips.map((c, i): Clip => {
    if (i === 0) return { ...c, volume: 2, speed: 0.1, duration: long, inPoint: long - 1, transform: { ...c.transform, rotation: -90, x: -0.4, y: -1.2 } }
    if (i === 1) return { ...c, volume: 0, speed: 8, start: long, transform: { ...c.transform, rotation: 270 } }
    if (i === 2) return { ...c, shadow: { kind: 'shadow', color: '#ABCDEF', opacity: 0, blur: 0.1, y: 0.1 }, transform: { ...c.transform, rotation: 12.5, scale: 0.05 }, keyframes: { rotation: [{ frame: 0, value: -90 }, { frame: long, value: -12.5 }], maskX: [{ frame: 0, value: -0.25 }] } }
    return c
  })
  return {
    ...base,
    settings: { ...base.settings, width: 7680, height: 4320 },
    assets,
    clips,
    captions: { ...base.captions!, overrides: { ...base.captions!.overrides, fontFamily: 'Paytone One', primaryColor: '#ff40c0', highlightColor: '#FFD400', outlineColor: '#000000', fontSize: 84 } }
  }
}
