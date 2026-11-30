import { addTrack, clipEnd, secondsToFrames, trackLimitReached, type Clip, type MediaAsset, type Project, type Track } from '../timeline'
import { MUSIC_FADE_SECONDS } from '../director/apply'
import { SFX_MAX_SECONDS } from '../edit/clipKind'
import { samePath } from '../assetPath'
import { clearGenerated } from '../automation/apply'

/**
 * Music under what Clip it places (the clip maker's lane 4, piece 1; the
 * owner's sheet 30: "BGM" with a list that says "Upload"). Pure, so a test
 * holds every rule: no `window`, no clock, no `node:`.
 *
 * THE CHOICE (`CardMusic`): Best clips' row has a Music chip, Off or a song
 * of the owner's own, chosen from their computer. Session state beside the
 * captions choice: never in the project, never undone, not dirty, not part of
 * what Analyse asks, and it survives New Project and Open, so it holds the
 * song's PATH, name and length, never an asset id (an asset belongs to the
 * project it was imported into). Nothing is copied: the path is the owner's
 * file where it lies, and no file of ours is ever named from it. A card's
 * record takes the song as it was at the press (`frozenSong`).
 *
 * THE MUSIC STEP (`layMusic`), after graphics: ONE song under every clip a
 * card placed in this project, from the first one's first frame to the last
 * one's end, as ordinary audio clips on a lane of its own (an audio track
 * named `MUSIC_LANE_NAME` with `Track.duck`), so the export's
 * sidechaincompress and the preview's ducker take it down under the clips'
 * own speech with no new ffmpeg and no second set of duck numbers
 * (render/duck.ts is the one set). Each clip carries `generatedBy` with
 * `MUSIC_RULE`, so a later card clears and lays it again in the same single
 * update, to the new end.
 *
 *   - It starts at the song's start (`slide`: the sync, beatFit.ts, moves it by up to a bar), with a
 *     short fade in (`MUSIC_FADE_IN_SECONDS`) and the Director's fade out at
 *     the end (`MUSIC_FADE_SECONDS`, director/apply.ts, the one constant).
 *   - A song shorter than the clips is REPEATED: another clip of the same
 *     song from its start, overlapping the one before by
 *     `MUSIC_REPEAT_OVERLAP_SECONDS`. An overlap on a track is an
 *     equal-power crossfade at render with no code (render/audioFade.ts
 *     `fadesWithNeighbours`, EFFECTS.md §27): no aloop, no -stream_loop, no
 *     new filter. A song too short to cross into itself (two overlaps or
 *     less) plays once and ends.
 *   - Its level is `MUSIC_LEVEL`, written as each clip's volume, so the
 *     timeline's own fader shows and changes it.
 *   - It never runs past the last placed clip, so the project gets no longer
 *     (the graphics budget reads the project's length).
 *
 * THE RULES OF WHEN, as the captions step has them: a project that already
 * holds music of its own (`hasOwnMusic`) keeps its sound exactly as it is;
 * a bed the owner has changed by hand (`bedState`) is left as they made it.
 */

/** A song of the owner's, as the chip and a card's record hold it. */
export interface MusicSong {
  /** The owner's file where it lies (never copied, never a name of ours). */
  path: string
  /** What the probe called it: the chip shows it, cut in the middle when long. */
  name: string
  durationMs: number
}

/** The chip's state: the song chosen (null: Off), and the last song chosen this session, so Off and back is one press. */
export interface CardMusic {
  song: MusicSong | null
  known: MusicSong | null
}

/** Off, nothing chosen yet. */
export const MUSIC_OFF: CardMusic = Object.freeze({ song: null, known: null }) as CardMusic

/** The song as a card's record keeps it: a copy, or null for Off. */
export function frozenSong(song: MusicSong | null | undefined): MusicSong | null {
  if (!song || typeof song.path !== 'string' || song.path === '') return null
  return { path: song.path, name: song.name, durationMs: song.durationMs }
}

/** A probed file usable as a song: a sound file with sound in it and a length. A picture, a video or a silent file is not. */
export function songUsable(asset: Pick<MediaAsset, 'kind' | 'hasAudio' | 'durationFrames'> | undefined): boolean {
  return asset !== undefined && asset.kind === 'audio' && asset.hasAudio && asset.durationFrames > 0
}

/** The longest song name the chip shows whole; a longer one is cut in the middle (`chipName`). */
export const MUSIC_NAME_MAX = 14

/**
 * A song's name as the chip shows it: whole up to `max` characters (as a
 * person counts them: grapheme clusters, so no accent or Indic vowel sign is
 * split from its letter), else its head and its tail with an ellipsis
 * between, `max` characters in all with the ellipsis.
 */
export function chipName(name: string, max = MUSIC_NAME_MAX): string {
  const chars = graphemes(name)
  if (chars.length <= max) return name
  const keep = max - 1
  const head = Math.ceil(keep / 2)
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - (keep - head)).join('')}`
}

function graphemes(text: string): string[] {
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (t: string) => Iterable<{ segment: string }> } }).Segmenter
  if (Segmenter) return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment)
  return Array.from(text)
}

/* ------------------------------------------------------------- the bed */

/** The `generatedBy` rule of the music's clips: the step clears and lays again by it. */
export const MUSIC_RULE = 'clipmaker.music'

/** The lane's name on the timeline (an audio track's name, as "Graphic sounds" is). */
export const MUSIC_LANE_NAME = 'Music'

/** The song's starting level under the clips, as a clip volume (the fader's): to be tuned by ear. The ducker lowers it further under speech. */
export const MUSIC_LEVEL = 0.35

/** The fade in at the song's first frame: short, only so it never starts with a click. */
export const MUSIC_FADE_IN_SECONDS = 0.3

/** How long a repeat of the song crosses into the one before it (an equal-power crossfade at render). */
export const MUSIC_REPEAT_OVERLAP_SECONDS = 1

/** The `generatedBy` reason each of the music's clips carries. */
export const MUSIC_REASON = 'your song under the clips'

/** One clip of the song, before it has an id or a track. */
export interface BedPiece {
  start: number
  duration: number
  inPoint: number
  /** Only on the first piece: the head's short fade in. */
  fadeIn?: number
  /** Only on the last piece: the Director's fade out. Middle joins take the derived crossfade. */
  fadeOut?: number
}

/**
 * The clips of a song of `songFrames` under [start, end): the first from the
 * song's frame `slide` (0 unless the sync moved it), each later one from the
 * song's start, overlapping the one before by the repeat overlap (no more
 * than half the one before), until `end`. Fades: the first piece's head, the
 * last piece's tail; every join's fade is left to the overlap. Empty when
 * there is nothing to cover.
 */
export function bedPieces(o: { songFrames: number; start: number; end: number; fps: number; slide?: number }): BedPiece[] {
  const songFrames = Math.floor(o.songFrames)
  if (!(o.end > o.start) || !(songFrames > 0) || !(o.fps > 0)) return []
  const slide = Math.min(songFrames - 1, Math.max(0, Math.round(o.slide ?? 0)))
  const overlap = Math.max(1, secondsToFrames(MUSIC_REPEAT_OVERLAP_SECONDS, o.fps))
  const repeats = songFrames > 2 * overlap
  const pieces: BedPiece[] = []
  let at = o.start
  let inPoint = slide
  for (;;) {
    const duration = Math.min(o.end - at, songFrames - inPoint)
    pieces.push({ start: at, duration, inPoint })
    const end = at + duration
    if (end >= o.end || !repeats) break
    at = end - Math.min(overlap, Math.floor(duration / 2))
    inPoint = 0
  }
  const fadeOut = secondsToFrames(MUSIC_FADE_SECONDS, o.fps)
  /*
   * A short tail after a whole song would make a last repeat too short to
   * hold both its crossfade in and its fade out: audioFade.ts clipFades then
   * shrinks both, and the join is no longer an equal-power crossfade. So the
   * last repeat starts earlier, by what it lacks, and the one before it ends
   * earlier by as much (the overlap between them is unchanged), when the one
   * before can spare it.
   */
  if (pieces.length >= 2) {
    const last = pieces[pieces.length - 1]
    const before = pieces[pieces.length - 2]
    const join = before.start + before.duration - last.start
    const least = join + fadeOut + 1
    const lacks = least - last.duration
    if (lacks > 0 && before.duration - lacks >= least && last.inPoint + last.duration + lacks <= songFrames) {
      before.duration -= lacks
      last.start -= lacks
      last.duration += lacks
    }
  }
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  first.fadeIn = Math.max(0, Math.min(secondsToFrames(MUSIC_FADE_IN_SECONDS, o.fps), first.duration - 1))
  last.fadeOut = Math.max(0, Math.min(fadeOut, last.duration - 1))
  return pieces
}

/** The music's clips on the project, in time order. */
export function musicClips(project: Pick<Project, 'clips'>): Clip[] {
  return project.clips.filter((c) => c.generatedBy?.rule === MUSIC_RULE).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

/**
 * The project holds music that is not this step's: any clip on a track
 * marked to duck (someone said "this is music"), or any clip longer than
 * `SFX_MAX_SECONDS` on an audio track that is not marked as speech (the
 * timeline's own music-or-effect line, clipKind.ts; a speech lane, such as
 * the sound a clip's detach put there, is not music). This step's own clips
 * are not counted, and nor are the clips a card placed (`placed`): a card of
 * the owner's own sound file (a talk saved as an mp3) lands on an audio
 * track, and it is the speech the song goes under, not music.
 */
export function hasOwnMusic(project: Pick<Project, 'clips' | 'tracks' | 'settings'>, placed: readonly string[] = []): boolean {
  const fps = project.settings.fps
  const tracks = new Map(project.tracks.map((t) => [t.id, t]))
  const cards = new Set(placed)
  return project.clips.some((c) => {
    if (c.generatedBy?.rule === MUSIC_RULE) return false
    if (cards.has(c.id)) return false
    // A graphic's own sound (the 'Graphic sounds' lane) is a sound effect, however long a pack's whoosh is.
    if (c.forGraphic) return false
    const track = tracks.get(c.trackId)
    if (!track || track.kind !== 'audio') return false
    if (track.duck) return true
    return !track.dialogue && fps > 0 && c.duration / fps > SFX_MAX_SECONDS
  })
}

/**
 * What a laid bed is, for telling it from one changed by hand: each clip
 * WHOLE but for its id (its place in time and in the song, its level, fades,
 * track and file, and any field the owner can set that this step does not
 * write), with its keys in a fixed order, so a change to any of them counts.
 */
export type BedSignature = string

export function bedSignature(clips: readonly Clip[]): BedSignature {
  return JSON.stringify(
    [...clips]
      .sort((a, b) => a.start - b.start)
      .map((c) => {
        const { id: _id, ...rest } = c
        return canonical(rest)
      })
  )
}

/** A value with every object's keys sorted, absent (undefined) fields dropped, so two equal clips stringify the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])])
    )
  }
  return value
}

/**
 * The music already on the project, as this step reads it:
 *
 *   - 'none': none of its clips;
 *   - 'ours': exactly what it lays: one track marked to duck, one file, the
 *     clips `bedPieces` gives for their own span and first in-point, at
 *     `MUSIC_LEVEL`, no speed, no drawn level; and, when this session has
 *     laid music into this project (`laid`, every version, so an undo back to
 *     an earlier one still counts), one of those. `remembered` says which;
 *   - 'changed': anything else — moved, trimmed, its level changed, a clip
 *     deleted or added, or its track locked — so the owner has made it their own.
 */
export type BedState = { kind: 'none' } | { kind: 'ours'; start: number; end: number; trackId: string; remembered: boolean } | { kind: 'changed' }

export function bedState(project: Pick<Project, 'clips' | 'tracks' | 'assets' | 'settings'>, laid: readonly BedSignature[] = []): BedState {
  const ours = musicClips(project)
  if (ours.length === 0) return { kind: 'none' }
  const first = ours[0]
  const trackId = first.trackId
  const track = project.tracks.find((t) => t.id === trackId)
  const asset = project.assets.find((a) => a.id === first.assetId)
  // A locked lane is the owner's way of saying 'keep this as it is': never cleared or laid again.
  if (!track || track.kind !== 'audio' || !track.duck || track.dialogue || track.locked || !asset) return { kind: 'changed' }
  if (ours.some((c) => c.trackId !== trackId || c.assetId !== first.assetId || c.volume !== MUSIC_LEVEL || (c.speed ?? 1) !== 1 || c.keyframes !== undefined)) return { kind: 'changed' }
  const start = first.start
  const end = Math.max(...ours.map(clipEnd))
  const want = bedPieces({ songFrames: asset.durationFrames, start, end, fps: project.settings.fps, slide: first.inPoint })
  const same =
    want.length === ours.length &&
    want.every((p, i) => {
      const c = ours[i]
      return c.start === p.start && c.duration === p.duration && c.inPoint === p.inPoint && c.fadeIn === p.fadeIn && c.fadeOut === p.fadeOut
    })
  if (!same) return { kind: 'changed' }
  const signature = bedSignature(ours)
  if (laid.length > 0 && !laid.includes(signature)) return { kind: 'changed' }
  return { kind: 'ours', start, end, trackId, remembered: laid.includes(signature) }
}

/** What the step did, for its line. */
export type MusicOutcome = 'laid' | 'again' | 'own' | 'changed' | 'no-room' | 'nothing'

/**
 * The music step's change (design 2): the song (`asset`, already in
 * `project.assets`) laid under the clips a card placed in this project
 * (`placed`, their ids), or the reason it is not. The project comes back as
 * the same object when nothing changes, so the caller makes no undo step.
 *
 *   - 'own': the project has music of its own: its sound is left exactly as it is.
 *   - 'changed': the music this step laid has been changed by hand: left.
 *   - 'nothing': no placed clip is on the timeline.
 *   - 'no-room': no lane is free and no track can be added: nothing changes.
 *   - 'laid' / 'again': laid, the first time or over music this step laid
 *     before (cleared and laid afresh, in the one change).
 *
 * The span runs from the first placed clip's first frame to the last one's
 * end. A placed clip on an audio track (a card of the owner's own sound file)
 * has its track marked as speech (`Track.dialogue`) in the same change, so
 * the song steps back under that talk as it does under a video's own sound
 * (audibility.ts `audioRole`: a plain audio track is 'other', and nothing
 * ducks under it). A bed of this step's from an earlier session (not `remembered`)
 * that starts earlier keeps its start: those cards' records are gone, and
 * shortening it would take the music from under clips that had it.
 */
export function layMusic(
  project: Project,
  o: {
    asset: Pick<MediaAsset, 'id' | 'durationFrames'>
    placed: readonly string[]
    laid?: readonly BedSignature[]
    slide?: number
    newId?: () => string
  }
): { kind: MusicOutcome; project: Project; pieces: BedPiece[] } {
  const none = (kind: MusicOutcome): { kind: MusicOutcome; project: Project; pieces: BedPiece[] } => ({ kind, project, pieces: [] })
  if (hasOwnMusic(project, o.placed)) return none('own')
  const state = bedState(project, o.laid)
  if (state.kind === 'changed') return none('changed')
  const ids = new Set(o.placed)
  const cards = project.clips.filter((c) => ids.has(c.id))
  if (cards.length === 0) return none('nothing')
  let start = Math.min(...cards.map((c) => c.start))
  const end = Math.max(...cards.map(clipEnd))
  if (state.kind === 'ours' && !state.remembered) start = Math.min(start, state.start)
  const fps = project.settings.fps
  const pieces = bedPieces({ songFrames: o.asset.durationFrames, start, end, fps, slide: o.slide })
  if (pieces.length === 0) return none('nothing')

  const speech = new Set(cards.map((c) => c.trackId))
  const marks = project.tracks.some((t) => speech.has(t.id) && t.kind === 'audio' && !t.dialogue)
  const spoken: Project = marks ? { ...project, tracks: project.tracks.map((t) => (speech.has(t.id) && t.kind === 'audio' && !t.dialogue ? { ...t, dialogue: true } : t)) } : project
  const cleared: Project = clearGenerated(spoken, MUSIC_RULE)
  const lane = musicLane(cleared, start, end, state.kind === 'ours' ? state.trackId : null)
  if (!lane) return none('no-room')
  const newId = o.newId ?? (() => `music-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`)
  const clips: Clip[] = pieces.map((p) => ({
    id: newId(),
    assetId: o.asset.id,
    trackId: lane.trackId,
    start: p.start,
    duration: p.duration,
    inPoint: p.inPoint,
    volume: MUSIC_LEVEL,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...(p.fadeIn !== undefined ? { fadeIn: p.fadeIn } : {}),
    ...(p.fadeOut !== undefined ? { fadeOut: p.fadeOut } : {}),
    generatedBy: { rule: MUSIC_RULE, reason: MUSIC_REASON }
  }))
  const kind: MusicOutcome = state.kind === 'ours' ? 'again' : 'laid'
  // Laid again exactly as it was (a later card that changed nothing it covers): no change, no undo step.
  if (state.kind === 'ours' && !marks && lane.project === cleared && bedSignature(musicClips(project)) === bedSignature(clips)) return { kind, project, pieces }
  return { kind, project: { ...lane.project, clips: [...lane.project.clips, ...clips] }, pieces }
}

/**
 * The music's lane over [start, end): the track it was on (`prefer`), else an
 * EMPTY audio track named `MUSIC_LANE_NAME` (one holding clips of the owner's
 * is not taken: marking it to duck would make those clips music), not
 * locked, not the Director's, not speech, free over the span; else a new one
 * so named, at the foot of the audio tracks. Marked to duck either way. Null
 * at the track limit. `project` comes with this step's own clips cleared.
 */
export function musicLane(project: Project, start: number, end: number, prefer: string | null): { project: Project; trackId: string } | null {
  const free = (t: Track): boolean => !project.clips.some((c) => c.trackId === t.id && start < clipEnd(c) && end > c.start)
  const empty = (t: Track): boolean => !project.clips.some((c) => c.trackId === t.id)
  const usable = (t: Track): boolean => t.kind === 'audio' && !t.locked && !t.director && !t.dialogue && free(t)
  const found = project.tracks.find((t) => t.id === prefer && usable(t)) ?? project.tracks.find((t) => t.name === MUSIC_LANE_NAME && usable(t) && empty(t))
  if (found) {
    if (found.duck) return { project, trackId: found.id }
    return { project: { ...project, tracks: project.tracks.map((t) => (t.id === found.id ? { ...t, duck: true } : t)) }, trackId: found.id }
  }
  if (trackLimitReached(project)) return null
  const next = addTrack(project, 'audio', 'top')
  const added = next.tracks.find((t) => !project.tracks.some((u) => u.id === t.id))
  if (!added) return null
  return { project: { ...next, tracks: next.tracks.map((t) => (t.id === added.id ? { ...t, name: MUSIC_LANE_NAME, duck: true } : t)) }, trackId: added.id }
}

/** The song already in the project, by its path (a converted copy known by the file the owner chose). */
export function songAsset(project: Pick<Project, 'assets'>, path: string): MediaAsset | undefined {
  return project.assets.find((a) => samePath(a.source ?? a.path, path) && songUsable(a))
}
