import { samePath } from '../assetPath'
import { buildTrack, isPropSoundLane, trackLimitReached, type MediaAsset, type Project, type Track } from '../timeline'
import { cameWithPicture } from './song'

/**
 * Beat sync's "Add music" puts the song on the timeline (the owner, 2026-12-09;
 * docs/PRODUCT.md 4.8, 6.4, §7 item 3).
 *
 * The sync builds from the first clip on an audio track whose file has sound
 * (tools/shared.ts `musicOf`, store.ts `buildReel`), so a song that was only
 * imported left the first try at a greyed button. Now, once the import is
 * done, the song goes onto the timeline the way the store's own "add to the
 * timeline" puts a file there (`addAssetToTimeline`: the first audio track
 * that is not locked, else the first audio track; at the end of what that
 * track holds, which is its start here), as one undo step of its own:
 *
 *   - `place`: no audio track holds a clip, so the song is placed. A sound
 *     that came with a graphic or a prop is not counted, and never moves the
 *     song from the start: with one on that first track it goes on another
 *     (`songTrack`);
 *   - `held`: an audio track already holds a clip (one with no sound, since
 *     with a song there Add music is not shown), or there is no room for a
 *     track beside those sounds: the song is imported only, and the panel says
 *     so (`MUSIC_HELD_LINE`);
 *   - `no-track`: the timeline has no audio track at all, where the store's
 *     own add puts nothing: imported only, and the panel says so
 *     (`MUSIC_NO_TRACK_LINE`).
 *
 * Pure: the store does the placing.
 */

/** Imported only: an audio track already holds a clip, and the sync reads the first one there with sound. */
export const MUSIC_HELD_LINE =
  'The song is in Upload, not on the timeline, as an audio track already holds a clip. Drag it onto an audio track: the sync uses the first clip there that has sound.'

/** Imported only: there is no audio track to put it on. */
export const MUSIC_NO_TRACK_LINE = 'The song is in Upload, not on the timeline: there is no audio track to put it on. Add an audio track in the timeline, then drag the song onto it.'

/** What Add music did with the song, for the panel's line: nothing to say when placed, or when no song was chosen. */
export type AddMusicNote = 'held' | 'no-track'

/** The line for a note. */
export function addMusicLine(note: AddMusicNote): string {
  return note === 'held' ? MUSIC_HELD_LINE : MUSIC_NO_TRACK_LINE
}

/** What the store keeps after Add music imported a song only: why, and which song. */
export interface AddMusicNoteState {
  reason: AddMusicNote
  assetId: string
}

/**
 * The line the panel draws now, or null: the note is a snapshot of the moment
 * Add music ran, and the line is drawn only while it is still true. The song
 * must still be in the media (an undo of the import takes it out), no clip of
 * it on an audio track (dragged there, it is on the timeline), and the reason
 * must still hold (`songPlacement`: a track added after "no-track", or the
 * holding clip deleted after "held", makes the line false).
 */
export function addMusicLineFor(project: Project, note: AddMusicNoteState | null): string | null {
  if (!note) return null
  if (!project.assets.some((a) => a.id === note.assetId)) return null
  const audio = new Set(project.tracks.filter((t) => t.kind === 'audio').map((t) => t.id))
  if (project.clips.some((c) => c.assetId === note.assetId && audio.has(c.trackId))) return null
  if (songPlacement(project) !== note.reason) return null
  return addMusicLine(note.reason)
}

/**
 * The song among the files chosen: the first, in the order chosen, that is in
 * the project as a sound file with sound (a file already in the project counts,
 * found as the import finds it: by the file the person chose). A video or a
 * photo chosen with it is imported as before and never placed as the song.
 */
export function songOf(project: Project, paths: readonly string[]): MediaAsset | null {
  for (const path of paths) {
    const asset = project.assets.find((a) => samePath(a.source ?? a.path, path))
    if (asset && asset.kind === 'audio' && asset.hasAudio) return asset
  }
  return null
}

/** Where the song can go: placed, or imported only and why. */
export function songPlacement(project: Project): 'place' | AddMusicNote {
  const audio = project.tracks.filter((t) => t.kind === 'audio')
  if (audio.length === 0) return 'no-track'
  const ids = new Set(audio.map((t) => t.id))
  if (project.clips.some((c) => ids.has(c.trackId) && !cameWithPicture(c))) return 'held'
  return songTrack(project) || !trackLimitReached(project) ? 'place' : 'held'
}

/**
 * The track the song starts on: where the store's own add puts a sound, or,
 * with the sound of a graphic or of a prop on that one, the next that holds
 * nothing. Never the props' own. Undefined: one has to be added.
 */
export function songTrack(project: Project): Track | undefined {
  const free = (t: Track): boolean => !isPropSoundLane(t) && !project.clips.some((c) => c.trackId === t.id)
  const first = buildTrack(project, 'audio') ?? project.tracks.find((t) => t.kind === 'audio')
  return first && free(first) ? first : project.tracks.find((t) => t.kind === 'audio' && !t.locked && !t.director && free(t))
}
