/**
 * A project that came from a file, made safe to use (security review B3, B4,
 * B5).
 *
 * A project can come from anyone — a client's hard drive, a download, a
 * share — and the app used to take it as it stood. Three holes came of that:
 *
 *  - B3: a field that is a number by its type was a string in the file, and
 *    on Export the string became part of ffmpeg's filtergraph, which can be
 *    made to write a file of the sender's choosing.
 *  - B4: a clip's id became part of a file name in the app's title cache, so
 *    an id holding `../` wrote pictures outside the app's folders and removed
 *    a folder ending in `.seq`.
 *  - B5: a path in the project was a network share or a web address, and
 *    opening the project reached out to it.
 *
 * So this is the ONE place a project from a file passes through on its way in
 * (`deserializeProject` calls it, and every door — Open, a recovered
 * autosave, an opened project's relink — goes through that). It walks the
 * project's shape and, for each field it knows:
 *
 *  - a number is a finite number within wide bounds, or its default;
 *  - a field with a fixed set of values holds one of them, or its default;
 *  - a clip id is the shape the app's own ids have, or a new one is minted and
 *    every reference to the old one rewritten (`renameClipIds`);
 *  - a path is a local path of this computer's shape (localPath.ts), or the
 *    file is marked missing — the app's own "missing file" state, which the
 *    person can relink — and nothing ever looks for it.
 *
 * What it does NOT do, so that a project this app made opens exactly as it
 * did: a field that is ABSENT stays absent (an older file simply lacks it,
 * and every reader already has its default), a field it does not know is kept
 * (a newer build's), and a value that is already right is left byte for byte.
 * A present value of the wrong kind is replaced by the default when the field
 * is required, and removed when it is optional — absent is always a value
 * every reader handles.
 */

import { REEL_PACES, type BeatReelChoice, type Clip, type HalfPart, type MediaAsset, type Project } from '../timeline'
import { filmOf, printOf } from '../cutoutCalls'
import { isLocalAbsolutePath } from '../localPath'
import { savedPart, savedPosters, savedTalk } from '../posters/saved'
import { isLoudnessTarget } from '../render/loudness'
import { CAPTION_STYLES } from '../captions/style'
import { isCaptionColour, isFontFamily } from '../look'
import { cardGradient, isCardColour, isSixDigitColour } from '../render/cardColour'
import { cardShape } from '../render/cardShape'
import { saneShadow } from '../render/shadow'
import { wordColours } from '../render/wordColour'

/* ------------------------------------------------------------------ the rules */

const INVALID: unique symbol = Symbol('invalid')
type Checked = unknown | typeof INVALID
type Check = (value: unknown) => Checked

/** A field: its check, and what a present-but-wrong value becomes (absent: the field is removed). */
interface Field {
  check: Check
  fallback?: () => unknown
}
type Shape = Record<string, Check | Field>

/**
 * Wide on purpose: the hole is TEXT where a number goes, not a large number.
 * A graphic's seed is a 32-bit number (3816307015 in a real one), so the
 * bound is the largest whole number a double holds exactly.
 */
const BIG = Number.MAX_SAFE_INTEGER

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A finite number, held inside [min, max]. */
function num(min = -BIG, max = BIG): Check {
  return (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : INVALID)
}

function oneOf<T>(values: readonly T[]): Check {
  return (value) => (values.includes(value as T) ? value : INVALID)
}

const str: Check = (value) => (typeof value === 'string' ? value : INVALID)
const bool: Check = (value) => (typeof value === 'boolean' ? value : INVALID)
/** A flag that is `true` or absent. */
const yes: Check = (value) => (value === true ? true : INVALID)

function nullable(check: Check): Check {
  return (value) => (value === null ? null : check(value))
}

/** A string, or a number (a field the app has written as both). */
const strOrNum: Check = (value) =>
  typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) ? value : INVALID

/** A list; an item of the wrong kind is dropped, the rest kept in order. */
function list(item: Check): Check {
  return (value) => {
    if (!Array.isArray(value)) return INVALID
    const out: unknown[] = []
    for (const entry of value) {
      const checked = item(entry)
      if (checked !== INVALID) out.push(checked)
    }
    return out
  }
}

/** A table by key; an entry of the wrong kind is dropped. */
function table(item: Check): Check {
  return (value) => {
    if (!isRecord(value)) return INVALID
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      // JSON.parse makes `__proto__` an own key; assigned here it would set the table's prototype, and a whole unchecked entry could hide behind it.
      if (key === '__proto__') continue
      const checked = item(entry)
      if (checked !== INVALID) out[key] = checked
    }
    return out
  }
}

/**
 * An object: each known field checked when present, unknown fields kept.
 * A value already right comes back unchanged.
 */
function obj(shape: Shape): Check {
  return (value) => {
    if (!isRecord(value)) return INVALID
    const out: Record<string, unknown> = { ...value }
    for (const [key, rule] of Object.entries(shape)) {
      if (!(key in out) || out[key] === undefined) continue
      const field: Field = typeof rule === 'function' ? { check: rule } : rule
      const checked = field.check(out[key])
      if (checked !== INVALID) out[key] = checked
      else if (field.fallback) out[key] = field.fallback()
      else delete out[key]
    }
    return out
  }
}

/** A required field: a present-but-wrong value becomes this. */
function or(check: Check, fallback: unknown): Field {
  return { check, fallback: () => structuredClone(fallback) }
}

/* ------------------------------------------------------------------ the shape */

const n = num()
const frames = num()
const unitRect = obj({ x: n, y: n, width: n, height: n })
const clipRef = obj({ clipId: str })

const MEDIA_KINDS = ['video', 'audio', 'image'] as const
const TRACK_KINDS = ['video', 'audio'] as const
const HALF_PARTS: readonly HalfPart[] = ['vocals', 'music']
/** Every rate a project could sensibly hold; the app itself only ever writes 48000. */
const SAMPLE_RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 176400, 192000] as const
const MOTION_MOVES = ['in', 'out', 'inLeft', 'inRight', 'inUp', 'inDown', 'outLeft', 'outRight', 'panLeft', 'panRight', 'panUp', 'panDown'] as const
const MASK_KINDS = ['rectangle', 'ellipse', 'linear'] as const
const MASK_MODES = ['reveal', 'blur', 'grade'] as const
const EASES = ['linear', 'hold', 'smooth'] as const
const VOICE_IDS = ['chipmunk', 'bright', 'deep', 'monster', 'phone', 'radio'] as const
const MOMENT_KINDS = ['zoom-punch', 'whip-blur', 'light-burn', 'depth-push', 'kinetic-type'] as const
const GRAPHIC_TEMPLATES = [
  'counter', 'bars', 'steps', 'quote', 'callout', 'ring', 'keyword', 'lower-third', 'screen-card', 'timeline',
  'before-after', 'versus', 'source'
] as const
const GRAPHIC_DEPTHS = ['flat', 'tilt', 'parallax', 'dolly', 'focus'] as const

const settings = obj({
  sampleRate: or(oneOf(SAMPLE_RATES), 48000),
  loudness: (value: unknown) => (isLoudnessTarget(value) ? value : INVALID)
})

/** Caption and graphic style overrides: plain values only. */
const overrides = table((value) =>
  value === null || typeof value === 'boolean' || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
    ? value
    : INVALID
)

/**
 * A caption style's overrides are laid over the style field for field
 * (captions/style.ts resolveStyle), so each must be of its field's kind: a
 * word where the font size goes is dropped, as it would be at any other door.
 */
const BASE_CAPTION_STYLE = CAPTION_STYLES[0] as unknown as Record<string, unknown>
/**
 * The font and the three colours are written into the caption file's style
 * line (captions/ass.ts), where a comma or a line break starts a new field or
 * a new section: so each is held to what the look importer accepts from a
 * stranger's file (look.ts isFontFamily, isCaptionColour), the same fields
 * by the same rule at either door.
 */
const CAPTION_TEXT_CHECKS: Record<string, (value: unknown) => boolean> = {
  fontFamily: isFontFamily,
  primaryColor: isCaptionColour,
  highlightColor: isCaptionColour,
  outlineColor: isCaptionColour
}
const captionOverrides: Check = (value) => {
  const plain = overrides(value)
  if (plain === INVALID) return INVALID
  return Object.fromEntries(
    Object.entries(plain as Record<string, unknown>).filter(([key, v]) => {
      if (Object.hasOwn(CAPTION_TEXT_CHECKS, key) && v !== null && !CAPTION_TEXT_CHECKS[key](v)) return false
      if (!Object.hasOwn(BASE_CAPTION_STYLE, key) || v === null) return true
      const kind = typeof BASE_CAPTION_STYLE[key]
      return kind === 'object' || kind === 'undefined' || typeof v === kind
    })
  )
}

const captions = obj({ enabled: or(bool, true), styleId: or(str, 'pop'), overrides: captionOverrides })

/**
 * A path relative to the project's folder, as `relativeToProject` writes it:
 * no root, no drive, no `name:/` in front, no `..`. Joined onto the folder the
 * person opened the project from, so it must not be able to climb out of it.
 * A colon inside a name is kept: a Mac file Finder shows as "Bride 5/30pm.jpg"
 * is "Bride 5:30pm.jpg" on disk, an ordinary wedding filename (CLAUDE.md), and
 * joined under the project's folder it is still a name in that folder.
 */
const relative: Check = (value) => {
  if (typeof value !== 'string' || value.length === 0 || /[\0\r\n]/.test(value)) return INVALID
  if (/^[\\/]/.test(value) || /^[A-Za-z]:/.test(value) || /^[A-Za-z][A-Za-z0-9+.-]*:[\\/]/.test(value)) return INVALID
  if (value.split(/[\\/]/).some((part) => part === '..')) return INVALID
  return value
}

/**
 * What a split half is a half of (timeline.ts AssetHalf). All of it or none:
 * without one of the three it cannot be made again or told from the other
 * half, and the file then stays an ordinary sound.
 */
const half: Check = (value) =>
  isRecord(value) &&
  typeof value.of === 'string' &&
  value.of !== '' &&
  HALF_PARTS.includes(value.part as HalfPart) &&
  typeof value.fromMs === 'number' &&
  value.fromMs >= 0 &&
  value.fromMs <= BIG
    ? value
    : INVALID

/** What a printed picture was made from and how (cutout.ts). All of it or none: it is made again from these on opening. */
const cutout: Check = (value) => {
  if (!isRecord(value) || typeof value.of !== 'string' || value.of === '' || !printOf(value)) return INVALID
  if (value.film === undefined) return value
  const film = filmOf(value.film)
  return film ? { ...value, film } : INVALID
}

const asset = obj({
  path: or(str, ''),
  relativeTo: relative,
  source: str,
  broughtBy: str,
  name: or(str, ''),
  kind: or(oneOf(MEDIA_KINDS), 'video'),
  durationFrames: or(num(0), 0),
  width: or(nullable(num(0)), null),
  height: or(nullable(num(0)), null),
  rotation: n,
  fps: or(nullable(num(0)), null),
  hasVideo: or(bool, false),
  hasAudio: or(bool, false),
  size: or(num(0, 1e15), 0),
  frames: obj({ pattern: or(str, ''), count: or(num(0), 0), box: unitRect }),
  matte: str,
  credit: obj({ title: str, author: nullable(str), pageUrl: str, line: str, attributionRequired: bool, fetchedAt: str }),
  speaker: str,
  folder: str,
  library: yes,
  leaveOut: yes,
  half,
  cutout
})

const track = obj({
  kind: or(oneOf(TRACK_KINDS), 'video'),
  name: or(str, ''),
  muted: or(bool, false),
  hidden: or(bool, false),
  locked: or(bool, false),
  director: yes,
  duck: bool,
  solo: bool,
  dialogue: bool,
  posters: yes
})

const transform = obj({
  x: or(n, 0),
  y: or(n, 0),
  scale: or(n, 1),
  scaleY: n,
  fit: oneOf(['contain', 'cover'] as const),
  rotation: or(n, 0),
  opacity: or(n, 1)
})

const curvePoints = list(obj({ x: or(n, 0), y: or(n, 0) }))
const color = obj({
  brightness: or(n, 0),
  contrast: or(n, 1),
  saturation: or(n, 1),
  temperature: n,
  tint: n,
  curves: table(curvePoints),
  lut: obj({ file: or(str, ''), name: str, intensity: or(n, 0) })
})

const keyframe = obj({ frame: or(frames, 0), value: or(n, 0), ease: oneOf(EASES) })

const waveEdge = obj({ cycles: or(n, 0), phase: or(n, 0), from: or(n, 0), to: or(n, 0) })
const mask = obj({
  shape: or(
    obj({
      kind: or(oneOf(MASK_KINDS), 'ellipse'),
      x: or(n, 0.5),
      y: or(n, 0.5),
      width: or(n, 0.25),
      height: or(n, 0.25),
      rotation: or(n, 0),
      feather: or(n, 0.2),
      radius: n,
      wave: obj({ vertical: waveEdge, horizontal: waveEdge }),
      invert: or(bool, false)
    }),
    { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.25, height: 0.25, rotation: 0, feather: 0.2, invert: false }
  ),
  mode: or(oneOf(MASK_MODES), 'blur'),
  blur: or(n, 24)
})

const motionWindow = obj({ from: or(frames, 0), length: or(frames, 0) })
const motion: Check = (value) => {
  if (!isRecord(value)) return INVALID
  const shared = { window: motionWindow }
  if (value.kind === 'kenburns' || value.kind === 'parallax') {
    return obj({ ...shared, direction: or(oneOf(MOTION_MOVES), 'in'), amount: or(n, 0) })(value)
  }
  if (value.kind === 'shake') {
    return obj({ ...shared, amount: or(n, 0), hz: n, decay: n, anchor: oneOf(['camera', 'subject'] as const) })(value)
  }
  return INVALID
}

/** A colour card's colours go into a drawing as they stand, so each is a colour or is not kept (render/cardColour.ts, the one door). */
const cardColourCheck: Check = (value) => (isCardColour(value) ? value : INVALID)
/** One that is no gradient goes, and the card is flat; a bad middle colour goes alone, and so does a glow that is not one. What a newer build put beside them is kept, as `obj` does. */
const gradientCheck: Check = (value) => {
  const clean = cardGradient(value)
  if (!clean) return INVALID
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>), ...clean }
  if (clean.via === undefined) delete out.via
  if (clean.round === undefined) delete out.round
  else out.round = { ...((value as Record<string, unknown>).round as object), ...clean.round }
  return out
}

/**
 * One that is no shape goes, and the card is whole. A kind only a newer build
 * knows, a plain word, stays in the file as it is, as any field does that this
 * one does not know: nothing draws it, for every reader asks `cardShape`
 * (render/cardShape.ts).
 */
const shapeCheck: Check = (value) => {
  const clean = cardShape(value)
  if (clean) return { ...(value as object), ...clean }
  const kind = (value as { kind?: unknown } | null)?.kind
  return typeof kind === 'string' && /^[a-z]{1,24}$/.test(kind) ? value : INVALID
}

const text = obj({
  content: or(str, ''),
  font: or(str, 'sans-serif'),
  size: or(n, 0.1),
  color: or(str, '#f5f2ec'),
  align: or(oneOf(['left', 'center', 'right'] as const), 'center'),
  position: or(oneOf(['top', 'center', 'lower'] as const), 'center'),
  weight: or(n, 700),
  tracking: or(n, 0),
  uppercase: or(bool, false),
  shadow: or(n, 0),
  stroke: or(n, 0),
  strokeColor: or(str, '#000000'),
  styleId: str,
  animationId: str,
  highlight: obj({ word: or(n, -1), color: str, scale: n }),
  wordColors: (value) => wordColours(value) ?? INVALID,
  glow: num(0, 1),
  glowColor: (value) => (isSixDigitColour(value) ? value : INVALID),
  margin: n,
  offsetX: n,
  offsetY: n,
  leading: num(0.6, 2),
  version: or(n, 0)
})

const paper = obj({
  keyword: or(str, ''),
  lookId: or(str, 'newsprint'),
  seed: or(n, 1),
  holdFrames: or(n, 5),
  clippings: or(n, 20),
  mode: oneOf(['page', 'letters'] as const),
  reveal: oneOf(['none', 'type'] as const),
  shape: str,
  scale: n,
  distortion: n,
  texture: n,
  highlight: str,
  paper: str,
  ink: str,
  headline: str,
  masthead: str
})

const carousel = obj({
  cards: n,
  radius: n,
  cardWidth: n,
  aspect: n,
  arc: n,
  spin: n,
  offset: n,
  tilt: n,
  roll: n,
  facingCamera: bool,
  assetIds: or(list(str), [])
})

const moment = obj({
  kind: or(oneOf(MOMENT_KINDS), 'zoom-punch'),
  from: clipRef,
  to: or(clipRef, { clipId: '' }),
  seconds: or(n, 0.5),
  intensity: or(n, 0.5),
  seed: or(n, 1),
  text: str,
  version: or(n, 0)
})

const graphicData = obj({
  template: or(oneOf(GRAPHIC_TEMPLATES), 'callout'),
  lit: n,
  clipId: str,
  items: list((item) => (isRecord(item) ? obj({ parent: n, label: strOrNum, value: strOrNum })(item) : INVALID))
})

const graphic = obj({
  data: or(graphicData, { template: 'callout', label: '', shape: 'arrow' }),
  seconds: or(n, 3),
  beats: or(list(n), []),
  grounding: obj({ assetId: str, sentence: str, words: list(n) }),
  place: or(
    obj({ auto: bool, third: oneOf(['top', 'middle', 'bottom'] as const), box: unitRect }),
    { auto: true, third: 'middle' }
  ),
  subject: nullable(obj({ clipId: str, box: unitRect, ms: n })),
  style: str,
  seed: or(n, 1),
  version: or(n, 0),
  depth: oneOf(GRAPHIC_DEPTHS),
  hero: yes,
  anchor: obj({ assetId: str, event: str })
})

/** A shadow or a glow with its numbers in their bounds and its colour a colour (render/shadow.ts); what is not one at all is none. */
const shadowCheck: Check = (value) => {
  const sane = saneShadow(value)
  return sane ? { ...(value as object), ...sane } : INVALID
}

const keptShape: Shape = {
  file: str,
  trackId: str,
  start: frames,
  duration: num(1),
  inPoint: num(0),
  volume: num(0, BIG),
  muted: yes,
  fadeIn: num(0),
  fadeOut: num(0),
  speed: num(0, BIG),
  voice: obj({ id: oneOf(VOICE_IDS) }),
  keyframes: table(list(keyframe)),
  propSoundLevel: num(0, BIG)
}

/** A prop's sound its switch keeps is a clip again when it is turned on, so of what a file says there only these fields are kept; without one of the first six it is no sound, and the prop lands with a new one. */
const keptSound: Check = (value) => {
  const kept = obj(keptShape)(value)
  if (!isRecord(kept) || ['file', 'trackId', 'start', 'duration', 'inPoint', 'volume'].some((key) => kept[key] === undefined)) return INVALID
  return Object.fromEntries(Object.keys(keptShape).flatMap((key) => (kept[key] === undefined ? [] : [[key, kept[key]]])))
}

const clip = obj({
  assetId: or(str, ''),
  trackId: or(str, ''),
  start: or(frames, 0),
  duration: or(num(0), 0),
  inPoint: or(frames, 0),
  volume: or(num(0, BIG), 1),
  transform: or(transform, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }),
  color: or(color, { brightness: 0, contrast: 1, saturation: 1 }),
  crop: unitRect,
  follow: obj({
    phrase: str,
    offsets: table(n),
    halfOffsets: table(obj({ top: obj({ x: n, y: n }), bottom: obj({ x: n, y: n }) })),
    twoUp: bool,
    version: or(n, 0)
  }),
  speed: num(0, BIG),
  ramp: obj({ from: or(n, 1), to: or(n, 1) }),
  hold: yes,
  // An unknown voice is no voice (voiceById finds nothing), never another one.
  voice: obj({ id: oneOf(VOICE_IDS) }),
  fadeIn: num(0),
  fadeOut: num(0),
  smoothSlow: bool,
  steady: bool,
  mask,
  shadow: shadowCheck,
  transitionIn: obj({ id: or(str, ''), durationFrames: or(num(0), 0), anchored: yes }),
  title: obj({ template: or(str, ''), texts: or(list(str), []), version: or(n, 0), pin: yes }),
  text,
  solid: obj({ color: or(cardColourCheck, '#000000'), opacity: or(n, 1), version: or(n, 0), gradient: gradientCheck, shape: shapeCheck }),
  paper,
  carousel,
  moment,
  graphic,
  forGraphic: str,
  propSoundOff: yes,
  propSoundWas: keptSound,
  propSoundLevel: num(0, BIG),
  generatedBy: obj({ rule: or(str, ''), reason: or(str, '') }),
  directorTrim: obj({ duration: or(num(0), 0), fadeOut: num(0), silenced: yes }),
  postersEnd: obj({ at: or(num(0), 0), was: or(num(0), 0), fade: num(0), rest: list((value) => waiting(value)) }),
  motion,
  path: list(obj({ frame: or(frames, 0), x: or(n, 0), y: or(n, 0) })),
  keyframes: table(list(keyframe)),
  matte: clipRef,
  matteOnly: bool,
  adjustment: bool,
  key: obj({ color: or(str, '#00b140'), similarity: or(n, 0.12), blend: or(n, 0.08), despill: or(n, 0.6) }),
  audioDetached: bool,
  muted: yes,
  planes: oneOf(['background', 'front'] as const),
  poster: (value: unknown) => savedPart(value, isClipKey) ?? INVALID
})

/** A piece of a song that waits for Clear is a clip like any other then, and holds no others itself. */
const waiting: Check = (value) => {
  if (!isRecord(value) || !isClipKey(value.id)) return INVALID
  const { postersEnd: _, ...piece } = value
  return clip(piece)
}

const transcript = obj({
  assetId: str,
  language: str,
  model: str,
  durationMs: or(num(0), 0),
  words: or(list(obj({ index: or(n, 0), text: or(str, ''), startMs: or(n, 0), endMs: or(n, 0), confidence: or(nullable(n), null) })), []),
  segments: or(
    list(obj({ id: or(str, ''), startMs: or(n, 0), endMs: or(n, 0), text: or(str, ''), wordStart: or(n, 0), wordEnd: or(n, 0) })),
    []
  ),
  approximate: bool
})

const parallaxBake = obj({
  width: or(n, 0),
  height: or(n, 0),
  separated: or(bool, false),
  spread: or(n, 0),
  subject: bool,
  subjectBox: unitRect,
  layers: or(list(obj({ file: or(str, ''), index: or(n, 0), depth: or(n, 0), coverage: or(n, 0) })), [])
})

const graphicsSettings = obj({ styleId: or(str, 'clean'), overrides, sound: or(bool, true) })
const proposal = obj({ id: or(str, ''), clipId: or(str, ''), spec: or(graphic, {}), rule: or(str, ''), note: or(str, '') })

/* ------------------------------------------------------------------ the ids */

/**
 * The shape every clip id the app mints has: letters, digits, `-`, `_` and
 * `.` (an automation rule's name, `props.keyword`, is part of its clips'
 * ids). No separator and no colon (a Windows file's second stream), so an id
 * joined into a file name stays one name in its folder, and never one of
 * Windows' reserved device names (`CON`, `NUL`, `COM1`…), which a file
 * called `CON.png` would open instead of a file.
 *
 * Long ids are the app's own too: each split of a right half adds eleven
 * characters to its id (the store's razor: `<id>-<time>`), so twenty cuts
 * make one past 230. The loader's bound is only against a file that is all
 * id; main/titles.ts checks the shape again where the id becomes a file
 * name, and names the file by a hash of a long one (Windows' path limit).
 */
export const CLIP_KEY_MAX = 4096

export function isClipKey(id: unknown, max = CLIP_KEY_MAX): id is string {
  if (typeof id !== 'string' || id.length === 0 || id.length > max) return false
  if (!/^[A-Za-z0-9._-]+$/.test(id)) return false
  return !/^(con|prn|aux|nul|conin\$|conout\$|com[0-9]|lpt[0-9])(\..*)?$/i.test(id)
}

/**
 * The new id for one that is not of the app's shape: made from the old one
 * (FNV-1a, two seeds), so the same file opens with the same ids every time.
 */
function mintClipId(old: unknown, taken: Set<string>): string {
  const text = typeof old === 'string' ? old : JSON.stringify(old) ?? ''
  const fnv = (seed: number): string => {
    let h = seed >>> 0
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(36)
  }
  const base = `clip-${fnv(0x811c9dc5)}${fnv(0x2f2b9a1d)}`
  for (let n = 0; ; n++) {
    const id = n === 0 ? base : `${base}-${n}`
    if (!taken.has(id)) return id
  }
}

/** Every place a clip id is named, rewritten through `rename`. */
function renameInGraphic(spec: unknown, rename: (id: string) => string): unknown {
  if (!isRecord(spec)) return spec
  let out = spec
  if (isRecord(out.subject) && typeof out.subject.clipId === 'string') {
    out = { ...out, subject: { ...out.subject, clipId: rename(out.subject.clipId) } }
  }
  if (isRecord(out.data) && typeof out.data.clipId === 'string') {
    out = { ...out, data: { ...out.data, clipId: rename(out.data.clipId) } }
  }
  return out
}

/**
 * Clip ids not of the app's own shape, replaced, and every reference to them
 * with them — so the person loses nothing: an id is never shown, and the
 * matte, the moment's two shots, a graphic's sound, its subject and its
 * screen card, and a waiting proposal all still point at the same clip.
 * Refusing the project instead would lose the whole edit over a name nobody
 * sees.
 */
function renameClipIds(project: Record<string, unknown>): void {
  const clips = project.clips as Record<string, unknown>[]
  const taken = new Set(clips.map((c) => c.id).filter((id): id is string => isClipKey(id)))
  const renamed = new Map<string, string>()
  for (const c of clips) {
    if (isClipKey(c.id)) continue
    const fresh = mintClipId(c.id, taken)
    taken.add(fresh)
    if (typeof c.id === 'string' && !renamed.has(c.id)) renamed.set(c.id, fresh)
    c.id = fresh
  }
  if (renamed.size === 0) return
  const rename = (id: string): string => renamed.get(id) ?? id
  project.clips = clips.map((c) => {
    let out = c
    if (isRecord(out.matte) && typeof out.matte.clipId === 'string') out = { ...out, matte: { ...out.matte, clipId: rename(out.matte.clipId) } }
    if (isRecord(out.moment)) {
      const m = out.moment
      out = {
        ...out,
        moment: {
          ...m,
          ...(isRecord(m.from) && typeof m.from.clipId === 'string' ? { from: { ...m.from, clipId: rename(m.from.clipId) } } : {}),
          ...(isRecord(m.to) && typeof m.to.clipId === 'string' ? { to: { ...m.to, clipId: rename(m.to.clipId) } } : {})
        }
      }
    }
    if (typeof out.forGraphic === 'string') out = { ...out, forGraphic: rename(out.forGraphic) }
    if (out.graphic !== undefined) out = { ...out, graphic: renameInGraphic(out.graphic, rename) }
    return out
  })
  if (Array.isArray(project.graphicProposals)) {
    project.graphicProposals = project.graphicProposals.map((p: unknown) =>
      isRecord(p)
        ? { ...p, ...(typeof p.clipId === 'string' ? { clipId: rename(p.clipId) } : {}), ...(p.spec !== undefined ? { spec: renameInGraphic(p.spec, rename) } : {}) }
        : p
    )
  }
}

/* ------------------------------------------------------------------ the paths */

/**
 * An asset whose file is named by anything but a local path: marked missing,
 * so nothing looks for it — not the open (main/imports.ts locateAsset), not
 * the preview, not the export, which refuses a missing file. The person sees
 * the app's own missing-file card and can relink it. `offline` from the file
 * itself is dropped first: it is a mark of THIS computer, never saved.
 */
function markUnreachable(raw: Record<string, unknown>): Record<string, unknown> {
  const { offline: _fromFile, ...a } = raw
  const named = (value: unknown): boolean => typeof value === 'string' && value.length > 0
  const frames = isRecord(a.frames) ? a.frames.pattern : undefined
  const unreachable = [a.path, a.source, a.matte, frames].some((p) => named(p) && !isLocalAbsolutePath(p))
  return unreachable ? { ...a, offline: true } : a
}

/** A depth bake whose plane files are not all local is dropped, as one whose files are gone is (ipc.ts project:open). */
function localBakes(value: unknown): unknown {
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, bake]) => isRecord(bake) && Array.isArray(bake.layers) && bake.layers.every((l) => isRecord(l) && isLocalAbsolutePath(l.file))
    )
  )
}

/** A clip's look whose file is not local is taken off; the rest of its grade stays. */
function localLook(c: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(c.color) || !isRecord(c.color.lut)) return c
  if (isLocalAbsolutePath(c.color.lut.file)) return c
  const { lut: _gone, ...color } = c.color
  return { ...c, color }
}

/**
 * A title's template is a file of the app's library, named relative to it as
 * the Library writes it (`titles/…svg`): main reads it on every bake of the
 * title (the export's, a canvas-size change's). One named any other way (a
 * share, a path from the root, one that climbs out with `..`) would have that
 * read reach a share or draw any picture on the disk into the export, so the
 * title's editable template is taken off; the clip keeps the picture it
 * already has, as any picture clip does.
 */
function libraryTitle(c: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(c.title) || relative(c.title.template) !== INVALID) return c
  const { title: _gone, ...rest } = c
  return rest
}

/* ------------------------------------------------------------------ the walk */

function apply(check: Check, value: unknown, fallback: unknown): unknown {
  const checked = check(value)
  return checked === INVALID ? fallback : checked
}

/**
 * The whole walk, over a project whose skeleton `deserializeProject` has
 * already checked (settings, tracks, clips and assets are there; width,
 * height and fps are positive numbers). Returns a new object; the input is
 * not changed.
 */
export function sanitizeProject(raw: Record<string, unknown>): Record<string, unknown> {
  const project: Record<string, unknown> = { ...raw }
  project.settings = apply(settings, project.settings, project.settings)

  const isRecordList = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter(isRecord) : []

  project.assets = isRecordList(project.assets).map((a) => markUnreachable(apply(asset, a, a) as Record<string, unknown>))
  project.tracks = isRecordList(project.tracks).map((t) => apply(track, t, t))
  project.clips = isRecordList(project.clips).map((c) => libraryTitle(localLook(apply(clip, c, c) as Record<string, unknown>)))
  renameClipIds(project)

  if (project.captions !== undefined) {
    const checked = captions(project.captions)
    if (checked !== INVALID) project.captions = checked
  }
  if (project.transcripts !== undefined) {
    const checked = table(transcript)(project.transcripts)
    if (checked !== INVALID) project.transcripts = checked
  }
  if (project.parallax !== undefined) {
    const checked = table(parallaxBake)(project.parallax)
    project.parallax = checked === INVALID ? {} : localBakes(checked)
  }
  if (project.graphics !== undefined) {
    const checked = graphicsSettings(project.graphics)
    if (checked === INVALID) delete project.graphics
    else project.graphics = checked
  }
  if (project.graphicProposals !== undefined) {
    const checked = list(proposal)(project.graphicProposals)
    if (checked === INVALID) delete project.graphicProposals
    else project.graphicProposals = checked
  }
  if (project.posters !== undefined) {
    const checked = savedPosters(project.posters, isClipKey)
    if (checked) project.posters = checked
    else delete project.posters
  }
  if (project.talk !== undefined) {
    const checked = savedTalk(project.talk, isClipKey)
    if (checked) project.talk = checked
    else delete project.talk
  }
  if (project.beatReel !== undefined) {
    const checked = savedReelChoice(project.beatReel)
    if (checked) project.beatReel = checked
    else delete project.beatReel
  }
  // Off is the one thing it can say: absent is on.
  if (project.propSounds !== undefined && project.propSounds !== false) delete project.propSounds
  if (project.vocabulary !== undefined && typeof project.vocabulary !== 'string') delete project.vocabulary
  if (typeof project.name !== 'string') project.name = 'Untitled'
  return project
}

/** Beat sync's choices: what is right in them stays as it is, the rest goes. Null: nothing is left. */
function savedReelChoice(value: unknown): BeatReelChoice | null {
  if (!isRecord(value)) return null
  const ids = (list: unknown): string[] | undefined => (Array.isArray(list) && list.every((id) => typeof id === 'string') ? list : undefined)
  const choice: Record<string, unknown> = { ...value }
  for (const key of ['on', 'off', 'pressed']) if (key in choice && !ids(choice[key])) delete choice[key]
  if ('pace' in choice && !REEL_PACES.some((pace) => pace === choice.pace)) delete choice.pace
  if ('whole' in choice && choice.whole !== true) delete choice.whole
  return Object.keys(choice).length > 0 ? choice : null
}

/** For a caller that holds a typed project. */
export function sanitizedProject(project: Project): Project {
  return sanitizeProject(project as unknown as Record<string, unknown>) as unknown as Project
}

export type { Clip, MediaAsset }
