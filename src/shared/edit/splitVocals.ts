import { kindForPath } from '../media'
import { clipMuted, isAudible, playsOwnSound } from '../render/audibility'
import { fadesWithNeighbours } from '../render/audioFade'
import { clipRamp } from '../render/speed'
import type { SplitRunResult } from '../splitModel'
import {
  MAX_TRACKS,
  addTrack,
  assetById,
  clipsOnTrack,
  framesToSeconds,
  hasSound,
  overlapsOn,
  secondsToFrames,
  trackCount,
  type AssetHalf,
  type Clip,
  type Frames,
  type HalfPart,
  type MediaAsset,
  type Project,
  type Track
} from '../timeline'
import { withWordText, type Transcript } from '../transcript'
import { clipSourceWindow, clipWords } from './clipIt'
import { freshId, soundOf } from './recipes'
import { inStepWith } from './song'
import { timesOf } from '../posters/songWhole'

/**
 * Split vocals and music: a clip's sound taken apart into the singer and the
 * song, each on a lane of its own, with the clip itself gone quiet.
 *
 * The two files are the AI helper's (sidecar/protocol.ts SplitParams) and add
 * up to the clip's own sound, so the lanes are given everything that describes
 * that sound and play as the clip did: measured through the export, a trim, a
 * crossfade and a ducked song come out the same (tests/integration/
 * splitLanes.int.test.ts). At another speed, or with a voice effect, only the
 * loudness does.
 *
 * Pure. The window asks `splitOffer` to draw its item and again at the press,
 * main makes the files, and `landSplit` is the whole of the one undo step.
 */

/* ------------------------------------------------------------- the words */

/** The menu's item, and what its title says when it can be pressed. */
export const SPLIT_LABEL = 'Split vocals and music'
export const SPLIT_TITLE = "Makes a Vocals lane and a Music lane, and turns the original's sound off"
/** The title when the press only makes files again (SplitAsk.again). */
export const SPLIT_AGAIN_TITLE = 'Makes the Vocals and Music files this project is missing. Nothing on the timeline changes'

export const SPLIT_ALREADY = 'This clip is split already: its sound is on the Vocals and Music lanes.'
export const SPLIT_MUTED = 'This clip is muted. Unmute it first, then split it.'
export const SPLIT_NO_SOUND = 'A held frame, or a clip with a changing speed, plays no sound to split.'
export const SPLIT_FILE_MISSING = 'This file is missing. Use Relink in Upload first.'

/** What the notice says when the lanes are there. */
export const SPLIT_LANDED = "Vocals and Music now have their own lanes, and the original's sound is off. Undo puts it all back."
export const SPLIT_LANDED_AGAIN = 'The missing Vocals and Music files are made again.'
/** The clip went, or no longer plays what was split. The files stay on disk, so the next press is quick. */
export const SPLIT_CLIP_CHANGED = 'The clip changed while it was being split. Press Split again: the work done so far is kept.'

/** The title of the mark on a clip whose own sound is off (`ownSoundOff`). */
export const OWN_SOUND_OFF = "This clip's own sound is off"

const PARTS: readonly HalfPart[] = ['vocals', 'music']
const LANE_NAMES: Record<HalfPart, string> = { vocals: 'Vocals', music: 'Music' }

/* ------------------------------------------------------------ the stretch */

/** Up to this long a file is split whole, so a second clip of the same song costs nothing. */
const WHOLE_FILE_MS = 10 * 60_000
/**
 * Of a longer one (an hour of a ceremony is 1.3 GB of files), the clip's own
 * stretch with this much on each side: room to pull its ends out later, and
 * the first few ms of a decode that starts inside a file are not its sound.
 */
const AROUND_MS = 10_000

export interface SplitWindow {
  startMs: number
  endMs: number
}

/**
 * Up to a whole ms, never down: a half a fraction of one short of its clip
 * would run out while the clip still plays. The grace is for a whole ms that
 * floating point put a hair above itself. A half asked for again is rounded
 * the same way (`windowOfHalf`), so it is the same stretch and the same file.
 */
const wholeMs = (ms: number): number => Math.ceil(ms - 1e-6)

const framesOf = (ms: number, fps: number): Frames => secondsToFrames(ms / 1000, fps)

/**
 * What to split of a file `durationMs` long for a clip that plays
 * [startMs, endMs) of it. It starts on a whole second, which is a whole number
 * of frames at every rate a project can have, so an in-point less it is still
 * the same instant.
 */
export function splitWindow(durationMs: number, startMs: number, endMs: number): SplitWindow {
  const fileEnd = wholeMs(durationMs)
  if (durationMs <= WHOLE_FILE_MS) return { startMs: 0, endMs: fileEnd }
  return {
    startMs: Math.max(0, Math.floor((startMs - AROUND_MS) / 1000)) * 1000,
    endMs: Math.min(fileEnd, Math.ceil((endMs + AROUND_MS) / 1000) * 1000)
  }
}

/** The part of its file a clip plays; past the file's end there is nothing, on the clip and on its halves alike. */
function stretchOf(project: Project, clip: Clip, source: MediaAsset): SplitWindow {
  const fps = project.settings.fps
  const { startMs, endMs } = clipSourceWindow(clip, fps)
  const fileEnd = framesToSeconds(source.durationFrames, fps) * 1000
  return { startMs: Math.min(startMs, fileEnd), endMs: Math.min(endMs, fileEnd) }
}

/** `stretch` lies in `window`, to within the ms its end was rounded to. */
const holds = (window: SplitWindow, stretch: SplitWindow): boolean =>
  stretch.startMs >= window.startMs - 1 && stretch.endMs <= window.endMs + 1

/** The stretch of the source a half holds, by its field and its own length (ruling M21): what makes the same file again. */
const windowOfHalf = (half: AssetHalf, frames: Frames, fps: number): SplitWindow => ({
  startMs: half.fromMs,
  endMs: half.fromMs + wholeMs(framesToSeconds(frames, fps) * 1000)
})

/** Is this asset a half of that stretch? To a frame: its length is rounded again when the project's frame rate changes. */
function isHalfOf(asset: MediaAsset, sourceId: string, window: SplitWindow, fps: number): asset is MediaAsset & { half: AssetHalf } {
  return (
    asset.half?.of === sourceId &&
    asset.half.fromMs === window.startMs &&
    Math.abs(asset.durationFrames - framesOf(window.endMs - window.startMs, fps)) <= 1
  )
}

/* ------------------------------------------------- what the window asks */

/** One press of Split, worked out from the project. */
export interface SplitAsk extends SplitWindow {
  /** The asset whose sound is split, and its file. */
  sourceId: string
  path: string
  /** Halves of this stretch are on the timeline and a file of theirs is missing: the press only makes the files. */
  again: boolean
}

export type SplitOffer = { ok: true; ask: SplitAsk } | { ok: false; why: string }

/**
 * What the item does on this clip: a press, greyed with why, or null for not
 * drawn (a picture, a silent file, a half, a picture whose sound is on a lane
 * of its own).
 *
 * MISSING HALVES COME FIRST (ruling M21). A missing half on the timeline stops
 * every export, and its song is muted or detached, so the ordinary answer here
 * would be "unmute it first" for ever. A press then makes the files again and
 * changes nothing on the timeline. It is offered on the missing half too: that
 * is the clip with the red mark, and the original may have been deleted since.
 */
export function splitOffer(project: Project, clipId: string): SplitOffer | null {
  const clip = project.clips.find((c) => c.id === clipId)
  const asset = clip ? assetById(project, clip.assetId) : null
  if (!clip || !asset || !hasSound(asset)) return null
  const source = asset.half ? assetById(project, asset.half.of) : asset
  if (!source) return null
  const fps = project.settings.fps

  const missing = missingHalf(project, clip, asset, source)
  if (!missing && (asset.half || clip.audioDetached)) return null
  if (source.offline) return { ok: false, why: SPLIT_FILE_MISSING }
  const ask = { sourceId: source.id, path: source.path }
  if (missing) return { ok: true, ask: { ...ask, ...windowOfHalf(missing.half, missing.durationFrames, fps), again: true } }

  if (halvesOver(project, clip).length > 0) return { ok: false, why: SPLIT_ALREADY }
  if (clip.hold || clipRamp(clip)) return { ok: false, why: SPLIT_NO_SOUND }
  if (clipMuted(clip)) return { ok: false, why: SPLIT_MUTED }
  const lanes = PARTS.filter((part) => !laneFor(project, clip, part)).length
  if (trackCount(project) + lanes > MAX_TRACKS) return { ok: false, why: noRoom(lanes) }
  return { ok: true, ask: { ...ask, ...windowFor(project, clip, source), again: false } }
}

const noRoom = (lanes: number): string =>
  lanes === 1
    ? `There is no room for one more track (the most is ${MAX_TRACKS}). Remove one, then split again.`
    : `There is no room for two more tracks (the most is ${MAX_TRACKS}). Remove one, then split again.`

/** A missing half a clip on the timeline plays: this clip's own first, else any of its source's. */
function missingHalf(project: Project, clip: Clip, asset: MediaAsset, source: MediaAsset): (MediaAsset & { half: AssetHalf }) | undefined {
  const used = new Set(project.clips.map((c) => c.assetId))
  const missing = project.assets.filter(
    (a): a is MediaAsset & { half: AssetHalf } => a.offline === true && a.half?.of === source.id && used.has(a.id)
  )
  const { half } = asset
  if (half) {
    const own = windowOfHalf(half, asset.durationFrames, project.settings.fps)
    return missing.find((a) => isHalfOf(a, source.id, own, project.settings.fps))
  }
  const over = new Set(halvesOver(project, clip).map((h) => h.clip.assetId))
  return missing.find((a) => over.has(a.id)) ?? missing[0]
}

/** The stretch to split for this clip: one that is split already and holds all it plays, else its own (`splitWindow`). */
function windowFor(project: Project, clip: Clip, source: MediaAsset): SplitWindow {
  const fps = project.settings.fps
  const stretch = stretchOf(project, clip, source)
  for (const { half, durationFrames } of project.assets) {
    if (half?.of !== source.id) continue
    const split = windowOfHalf(half, durationFrames, fps)
    if (holds(split, stretch)) return split
  }
  return splitWindow(framesToSeconds(source.durationFrames, fps) * 1000, stretch.startMs, stretch.endMs)
}

/** Is this clip one half of a split sound? */
export function isHalf(project: Pick<Project, 'assets'>, clip: Pick<Clip, 'assetId'>): boolean {
  return project.assets.find((a) => a.id === clip.assetId)?.half !== undefined
}

/** The clip's own sound is off by a flag: muted, or lifted onto a lane. What the timeline marks (`OWN_SOUND_OFF`). */
export function ownSoundOff(clip: Pick<Clip, 'muted' | 'audioDetached'>): boolean {
  return clip.muted === true || clip.audioDetached === true
}

/** The halves on the timeline that play what this original plays, where it plays it (song.ts `inStepWith`); none over a half. */
function halvesOver(project: Project, clip: Clip): { clip: Clip; part: HalfPart }[] {
  if (isHalf(project, clip)) return []
  return inStepWith(project, clip).flatMap(({ clip: over, half }) => (half ? [{ clip: over, part: half.part }] : []))
}

/**
 * This clip is quiet and its halves are on the timeline: moving its Level
 * fader must not turn it back on, which a muted clip's fader does otherwise,
 * and the song would play twice, 6 dB louder (ruling M23).
 */
export function quietBySplit(project: Project, clipId: string): boolean {
  const clip = project.clips.find((c) => c.id === clipId)
  return clip !== undefined && ownSoundOff(clip) && halvesOver(project, clip).length > 0
}

/**
 * What to say after Unmute or Restore its own sound, asked of the project as it
 * then is: that the halves are heard with it. Null when nothing plays twice.
 */
export function playingTooLine(project: Project, clipId: string): string | null {
  const heard = (clip: Clip): boolean => {
    const track = project.tracks.find((t) => t.id === clip.trackId)
    return playsOwnSound(clip) && track !== undefined && isAudible(track, project.tracks)
  }
  const clip = project.clips.find((c) => c.id === clipId)
  if (!clip || !heard(clip)) return null
  const parts = new Set(halvesOver(project, clip).filter((h) => heard(h.clip)).map((h) => h.part))
  if (parts.size === 2) return 'Vocals and Music are playing this sound too.'
  if (parts.has('vocals')) return 'Vocals is playing this sound too.'
  return parts.has('music') ? 'Music is playing this sound too.' : null
}

/* ------------------------------------------------------------- the lanes */

/** How a lane is heard: what both halves take over from the clip's own track. */
interface Place {
  muted: boolean
  solo: boolean
  duck: boolean
  dialogue: boolean
}

/**
 * From an audio track, its own settings, on both lanes: marking a ducked song's
 * Vocals as speech would duck the Music under its own singer, measured 4.3 dB
 * down before anyone else spoke. From a video track both are speech, as its
 * sound was (audibility.ts audioRole), and a muted or hidden one gives muted
 * lanes, so a split never makes a silent thing heard (ruling M28).
 */
function placeOf(track: Track): Place {
  const solo = track.solo === true
  if (track.kind === 'video') return { muted: track.muted || track.hidden, solo, duck: false, dialogue: true }
  return { muted: track.muted, solo, duck: track.duck === true, dialogue: track.dialogue === true }
}

/**
 * A lane this clip's half can share: one that holds halves of that kind, is
 * heard the same way and is free over exactly the clip's span. Never a lane
 * known by its name: Best clips calls one Music too.
 */
function laneFor(project: Project, clip: Clip, part: HalfPart): Track | undefined {
  const from = project.tracks.find((t) => t.id === clip.trackId)
  if (!from) return undefined
  const want = placeOf(from)
  return project.tracks.find((track) => {
    if (track.kind !== 'audio' || track.locked || track.director) return false
    const has = placeOf(track)
    if ((Object.keys(want) as (keyof Place)[]).some((key) => want[key] !== has[key])) return false
    return (
      project.clips.some((c) => c.trackId === track.id && assetById(project, c.assetId)?.half?.part === part) &&
      overlapsOn(project, track.id, clip.start, clip.duration).length === 0
    )
  })
}

/** A lane for a half, at the foot of the audio tracks: a song added next still lands on A1. */
function withLane(project: Project, part: HalfPart, place: Place): { project: Project; trackId: string } {
  const grown = addTrack(project, 'audio')
  const { id } = grown.tracks[grown.tracks.length - 1]
  const { muted, solo, duck, dialogue } = place
  return {
    trackId: id,
    project: {
      ...grown,
      tracks: grown.tracks.map((t) =>
        t.id === id
          ? { ...t, name: LANE_NAMES[part], muted, ...(solo ? { solo } : {}), ...(duck ? { duck } : {}), ...(dialogue ? { dialogue } : {}) }
          : t
      )
    }
  }
}

/* ------------------------------------------------------------ what lands */

export type SplitFiles = Pick<SplitRunResult, 'vocals' | 'music'>

export type SplitLanding =
  | {
      ok: true
      project: Project
      /** The Vocals clip; null when only files were made again. */
      vocalsClipId: string | null
    }
  | { ok: false; why: string }

/**
 * The split on the project, all of it: the two files in the pool, the two
 * lanes, the two clips, the quiet original and the words on the Vocals.
 *
 * On the project as it is NOW, which may be minutes after the press: the clip
 * may have moved, been trimmed or sped up, and the lanes follow it. When it is
 * gone, or plays a part of a long recording that was not split, nothing lands
 * and `why` says what to do.
 */
export function landSplit(project: Project, clipId: string, ask: SplitAsk, files: SplitFiles): SplitLanding {
  const changed: SplitLanding = { ok: false, why: SPLIT_CLIP_CHANGED }
  const known = withFiles(project, ask, files)
  if (ask.again) return known === project ? changed : { ok: true, project: known, vocalsClipId: null }

  const offer = splitOffer(project, clipId)
  if (offer?.ok === false) return offer
  const clip = project.clips.find((c) => c.id === clipId)
  const track = project.tracks.find((t) => t.id === clip?.trackId)
  const source = assetById(project, ask.sourceId)
  if (!offer || !clip || !track || !source || clip.assetId !== source.id) return changed
  if (!holds(ask, stretchOf(project, clip, source))) return changed

  const fps = project.settings.fps
  // A song that is played again under the posters: so are its halves, and it does not fade into itself.
  const times = timesOf(project, clip)
  const onTrack = clipsOnTrack(project, clip.trackId).filter((c) => !times.includes(c))
  const at = onTrack.findIndex((c) => c.id === clip.id)
  // With its neighbours', which are worked out and not stored: copying the clip's own alone left a crossfade 0.7 dB loud.
  const fades = fadesWithNeighbours(clip, onTrack[at - 1] ?? null, onTrack[at + 1] ?? null)

  let next = known
  const again: Clip[] = []
  const from = ask.startMs / 1000
  const halves = PARTS.map((part): Clip => {
    let asset = next.assets.find((a) => a.half?.part === part && isHalfOf(a, source.id, ask, fps))
    if (!asset) {
      asset = halfAsset(source, part, ask, files, fps)
      next = { ...next, assets: [...next.assets, asset] }
    }
    let laneId = laneFor(project, clip, part)?.id
    if (!laneId) {
      const made = withLane(next, part, placeOf(track))
      next = made.project
      laneId = made.trackId
    }
    const on = { assetId: asset.id, trackId: laneId }
    again.push(...times.map((time) => ({ ...time, ...on, id: freshId(part), inPoint: time.inPoint - framesOf(ask.startMs, fps) })))
    return {
      ...soundOf(clip, { ...on, id: freshId(part) }, fades),
      inPoint: clip.inPoint - framesOf(ask.startMs, fps),
      // A song Direct shortened: its Clear gives both halves their length back with it, or they end at the ad that is gone.
      ...(clip.directorTrim ? { directorTrim: clip.directorTrim } : {}),
      // And one the posters ended has its end from them still, in the half's own seconds.
      ...(clip.postersEnd ? { postersEnd: { at: clip.postersEnd.at - from, was: Math.min(clip.postersEnd.was, ask.endMs / 1000) - from, ...(clip.postersEnd.fade !== undefined ? { fade: clip.postersEnd.fade } : {}) } } : {})
    }
  })
  const [vocals, music] = halves
  const quiet = track.kind === 'audio' ? { muted: true } : { audioDetached: true }

  return {
    ok: true,
    vocalsClipId: vocals.id,
    project: withWords(
      {
        ...next,
        // The song before its singer: what looks for the song takes the first there is (edit/song.ts).
        clips: [...next.clips.map((c) => (c.id === clipId ? { ...c, ...quiet } : c)), music, vocals, ...again]
      },
      source.id,
      vocals.assetId,
      ask
    )
  }
}

/**
 * The halves of this stretch the project holds already, playing the files just
 * made: no longer missing, and at a new path when the song was found at one.
 * The same project when it holds none.
 */
function withFiles(project: Project, ask: SplitAsk, files: SplitFiles): Project {
  const fps = project.settings.fps
  if (!project.assets.some((a) => isHalfOf(a, ask.sourceId, ask, fps))) return project
  return {
    ...project,
    assets: project.assets.map((asset) => {
      if (!isHalfOf(asset, ask.sourceId, ask, fps)) return asset
      // Runtime-only, so taken off rather than set false, as a relink does (project/relink.ts applyRelink).
      const { offline: _made, ...rest } = asset
      const { path, size } = files[asset.half.part]
      return { ...rest, path, size }
    })
  }
}

function halfAsset(source: MediaAsset, part: HalfPart, ask: SplitAsk, files: SplitFiles, fps: number): MediaAsset {
  const { path, size } = files[part]
  const { name } = source
  // Without the source's ".mp3": this file is a wav.
  const bare = kindForPath(name) === null ? name : name.slice(0, name.lastIndexOf('.'))
  return {
    id: freshId('half'),
    path,
    name: `${bare} (${part})`,
    kind: 'audio',
    durationFrames: Math.max(1, framesOf(ask.endMs - ask.startMs, fps)),
    width: null,
    height: null,
    fps: null,
    hasVideo: false,
    hasAudio: true,
    size,
    ...(source.folder !== undefined ? { folder: source.folder } : {}),
    ...(source.credit ? { credit: source.credit } : {}),
    half: { of: source.id, part, fromMs: ask.startMs }
  }
}

/**
 * The source's words, on the Vocals too (ruling M25): the picture they were
 * read from has no rows once its sound is elsewhere (clipIt.ts DETACHED_NOTE).
 * Never over words the Vocals has already, which may have been corrected.
 * Captions are drawn from video tracks alone (captions/timeline.ts), so none
 * comes out twice.
 */
function withWords(project: Project, sourceId: string, vocalsId: string, window: SplitWindow): Project {
  const whole = project.transcripts[sourceId]
  if (!whole || project.transcripts[vocalsId]) return project
  const words = clipWords(whole, window, 'overlap')?.transcript
  if (!words) return project
  const moved = <T extends { startMs: number; endMs: number }>(timed: T): T => ({
    ...timed,
    startMs: Math.max(0, timed.startMs - window.startMs),
    endMs: Math.max(0, timed.endMs - window.startMs)
  })
  const copy: Transcript = {
    ...words,
    assetId: vocalsId,
    durationMs: window.endMs - window.startMs,
    words: words.words.map(moved),
    segments: words.segments.map(moved)
  }
  return { ...project, transcripts: { ...project.transcripts, [vocalsId]: copy } }
}

/**
 * A word corrected, on every copy of it. The captions are drawn from the
 * video's own words and the split selects the Vocals, so a word put right there
 * alone stayed wrong on screen and in the export.
 *
 * A copy is the same moment of the same file: words heard again on one of them
 * have moments of their own, and are left alone.
 */
export function correctWord(project: Project, assetId: string, index: number, text: string): Project {
  const own = project.transcripts[assetId]
  const word = own?.words.find((w) => w.index === index)
  if (!word) return project
  const corrected = withWordText(own, index, text)
  if (corrected === own) return project
  const halfOf = (id: string): AssetHalf | undefined => assetById(project, id)?.half
  const its = halfOf(assetId)
  const from = its?.fromMs ?? 0
  const transcripts = { ...project.transcripts, [assetId]: corrected }
  for (const [id, other] of Object.entries(project.transcripts)) {
    const half = halfOf(id)
    if (id === assetId || (half?.of ?? id) !== (its?.of ?? assetId)) continue
    const otherFrom = half?.fromMs ?? 0
    // Starts compared from the later of the two beginnings: a word a stretch begins inside is copied from there on (`withWords`).
    const both = Math.max(from, otherFrom)
    const copy = other.words.find(
      (w) =>
        Math.abs(w.endMs + otherFrom - (word.endMs + from)) < 1 &&
        Math.abs(Math.max(w.startMs + otherFrom, both) - Math.max(word.startMs + from, both)) < 1
    )
    if (copy) transcripts[id] = withWordText(other, copy.index, text)
  }
  return { ...project, transcripts }
}
