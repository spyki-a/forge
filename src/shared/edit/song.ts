import { sourceFrameAt } from '../render/speed'
import { PROP_SOUND_RULE, assetById, clipEnd, secondsToFrames, type AssetHalf, type Clip, type Frames, type MediaAsset, type Project } from '../timeline'

/** How long the music fades where the app gives it its end: the Director, Best clips and the posters. */
export const MUSIC_FADE_SECONDS = 0.6

/**
 * Which clip on the timeline is the song.
 *
 * Asked by everything that builds to music: Beat sync, One photo, the photo
 * grid, the film strips and the Director, with the panels that show what they
 * will use. It was the same few lines in seven places, and none of them asked
 * whether the clip is heard: after Split vocals and music the first clip on an
 * audio track is the original, which is quiet, and the clip after it could be
 * the singer alone, who gives no beat to cut on.
 *
 * So: the first clip on an audio track whose file has sound, that is not muted
 * and is not the Vocals half of a split. A Music half is a song like any other,
 * until its lane is muted: that is how a person loses the music under a talk
 * they split, and the song they then add is the one. With no other it is still
 * the song. A whole song on a muted lane is, as it was before there were
 * halves: people mute it while they work.
 *
 * And a sound that came with something on screen (`cameWithPicture`) is never
 * it: placed before the song was, the tick of a chart was the beat a reel was
 * cut to.
 */
export function songClip(project: Pick<Project, 'clips' | 'tracks' | 'assets'>): Clip | undefined {
  const songs = project.clips.filter((clip) => !clip.muted && couldBeSong(project, clip))
  const switchedOff = (clip: Clip): boolean =>
    project.assets.find((a) => a.id === clip.assetId)?.half !== undefined && project.tracks.find((t) => t.id === clip.trackId)?.muted === true
  return songs.find((clip) => !switchedOff(clip)) ?? songs[0]
}

/** The maker's line when `songMuted`: the song is there, so asking for one would be wrong. */
export const SONG_MUTED = 'The song on the timeline is muted. Unmute it first — the reel is built from its beats'

/** There is no song only because the one there is is muted. */
export function songMuted(project: Pick<Project, 'clips' | 'tracks' | 'assets'>): boolean {
  return !songClip(project) && project.clips.some((clip) => couldBeSong(project, clip))
}

/** Whether a clip is one of those `songClip` chooses from. */
export function couldBeSong(project: Pick<Project, 'tracks' | 'assets'>, clip: Clip): boolean {
  const track = project.tracks.find((t) => t.id === clip.trackId)
  const asset = project.assets.find((a) => a.id === clip.assetId)
  return track?.kind === 'audio' && asset?.hasAudio === true && asset.half?.part !== 'vocals' && !cameWithPicture(clip)
}

/** A graphic's or a prop's own sound (`Clip.forGraphic`), and a prop's that was copied alone and follows nothing. */
export const cameWithPicture = (clip: Pick<Clip, 'forGraphic' | 'generatedBy'>): boolean =>
  clip.forGraphic !== undefined || clip.generatedBy?.rule === PROP_SOUND_RULE

/**
 * The file a song's words are read from, when the song is the Music half of a
 * split: its Vocals, the singer alone. The Music has no words to hear.
 */
export function vocalsOf(project: Pick<Project, 'assets'>, song: MediaAsset): MediaAsset | undefined {
  const { half } = song
  if (half?.part !== 'music') return undefined
  return project.assets.find(
    (a) => !a.offline && a.half?.part === 'vocals' && a.half.of === half.of && a.half.fromMs === half.fromMs && a.durationFrames === song.durationFrames
  )
}

/** The files of the split sound `clip` plays, by asset id: the one that was split, and its halves with what each is. None when it plays no split sound. */
function splitFiles(project: Project, clip: Clip): Map<string, AssetHalf | undefined> {
  const source = assetById(project, clip.assetId)?.half?.of ?? clip.assetId
  const halves = project.assets.flatMap((a) => (a.half?.of === source ? [[a.id, a.half] as const] : []))
  return new Map(halves.length > 0 ? [[source, undefined], ...halves] : [])
}

/** A half's own frame, as the frame of the file it was split from; the original's is that already. */
const inSplitFile = (half: AssetHalf | undefined, frame: Frames, fps: number): Frames =>
  half ? frame + secondsToFrames(half.fromMs / 1000, fps) : frame

/**
 * The song `songId` with the rest of a split one: its Music, its Vocals and the
 * original, whichever of them it is. A split that lands while the Director
 * works leaves it holding the original.
 *
 * `all` end together: a lane left out sings on past the end of the ad, and the
 * original left out holds the ad to the whole song's length. `heard` are ducked
 * and silenced: all of them but an original that is quiet already.
 *
 * Standing with it is the same start and the same place in the same file: a
 * Vocals clip the person has moved is an edit of theirs, and is left alone. So
 * is a picture whose sound was split.
 */
export function songClipIds(project: Project, songId: string): { all: Set<string>; heard: Set<string> } {
  const song = project.clips.find((c) => c.id === songId)
  if (!song) return { all: new Set([songId]), heard: new Set([songId]) }
  const files = splitFiles(project, song)
  const place = (clip: Clip): Frames => inSplitFile(files.get(clip.assetId), clip.inPoint, project.settings.fps)
  const parts = project.clips.filter(
    (clip) =>
      clip.id === songId ||
      (files.has(clip.assetId) &&
        (files.get(clip.assetId) ?? files.get(song.assetId)) !== undefined &&
        clip.start === song.start &&
        place(clip) === place(song) &&
        project.tracks.find((t) => t.id === clip.trackId)?.kind === 'audio')
  )
  const quietOriginal = (clip: Clip): boolean => parts.length > 1 && clip.muted === true && !files.get(clip.assetId)
  return { all: new Set(parts.map((c) => c.id)), heard: new Set(parts.filter((c) => !quietOriginal(c)).map((c) => c.id)) }
}

/**
 * The other parts of a split sound that play it with `clip`: of a half, its
 * other half and the original; of an original, its halves.
 *
 * Over it in time AND at the same place in the file, to a second: a song
 * repeated into itself stands under its own halves for the length of the
 * crossfade, and those are another part of it.
 */
export function inStepWith(project: Project, clip: Clip): { clip: Clip; half: AssetHalf | undefined }[] {
  const { fps } = project.settings
  const files = splitFiles(project, clip)
  const own = files.get(clip.assetId)
  const out: { clip: Clip; half: AssetHalf | undefined }[] = []
  for (const other of project.clips) {
    const half = files.get(other.assetId)
    if (other.id === clip.id || !files.has(other.assetId) || (!half && !own)) continue
    const at = Math.max(clip.start, other.start)
    if (at >= Math.min(clipEnd(clip), clipEnd(other))) continue
    const apart = inSplitFile(half, sourceFrameAt(other, at), fps) - inSplitFile(own, sourceFrameAt(clip, at), fps)
    if (Math.abs(apart) <= fps) out.push({ clip: other, half })
  }
  return out
}
