import { clipLevelAt, isAudible, playsOwnSound } from '../render/audibility'
import { valueAt } from '../render/keyframes'
import { clipEnd, hasSound, isPropSound, type Clip, type MediaAsset, type Project } from '../timeline'
import { PROP_SOUND_GAIN } from './propSounds'

/**
 * How loud a prop's sound is: as far under the voice it is heard with as under
 * any other, however loud that was recorded.
 *
 * The files are levelled alike, and the export's loudness lifts the finished
 * mix as one, so with one number for every project a voice recorded far from
 * the microphone was drowned: with a talk that peaks at -25 dBFS each of them
 * stood 3 to 22 dB OVER it (measured in an export).
 *
 * The voice is read from the peaks its waveform is drawn with on the timeline,
 * so that mostly they are known already. They say it as well as the file's
 * loudness would: on six recordings, two of speech and four of music, the
 * loudest tenth of a second within 1.5 s of a place, as the ear hears it, is 5
 * to 10 dB under the peak there, and 3 to 7 over the LUFS of the file.
 */

/**
 * The fader of a sound, for a voice whose peak is at full level. Measured in
 * exports: of the 52 sounds the middle one is then 8 dB under a talk recorded
 * at -18.6 LUFS and 9 under one at -40, and the loudest of them 6.6 and 8.
 */
const FOR_FULL_PEAK = 1.4

/** A place is read as the highest peak in this long: longer than the breath between two sentences. */
const PLACE_SECONDS = 3

/** Of the loudest place, this much quieter is a pause and not the voice (-30 dB). */
const PAUSE = 10 ** (-30 / 20)

/** A file under this is the hum of a camera nobody spoke to (-46 dBFS). */
const NOTHING_SAID = 0.005

/** The bottom of the fader and full level: a sound is somewhere between, whatever is read. */
const [QUIETEST, LOUDEST] = [0.01, 1]

/** The peak a file mostly reaches, 0 to 1: the middle one of its places. Null for one in which nothing is heard. Of what main reads for a waveform (main/waveform.ts). */
export function recordedPeak({ values, buckets, durationMs }: { values: readonly number[]; buckets: number; durationMs: number }): number | null {
  const wide = Math.max(1, Math.round((PLACE_SECONDS * 1000 * buckets) / Math.max(1, durationMs)))
  const places: number[] = []
  for (let from = 0; from < buckets; from += wide) places.push(values.slice(from * 2, (from + wide) * 2).reduce((most, v) => Math.max(most, Math.abs(v)), 0))
  const loudest = Math.max(0, ...places)
  if (loudest < NOTHING_SAID) return null
  const said = places.filter((p) => p > loudest * PAUSE).sort((a, b) => a - b)
  return said[said.length >> 1]
}

/** What the person has in the film that is heard, with how far from `sound` it is and its level there. Never another effect: neither the Library's nor one the app brought. */
function heardWith(project: Project, sound: Clip): { asset: MediaAsset; level: number; away: number }[] {
  return project.clips.flatMap((clip) => {
    const track = project.tracks.find((t) => t.id === clip.trackId)
    const asset = project.assets.find((a) => a.id === clip.assetId)
    if (!track || !asset || !hasSound(asset) || asset.library || asset.broughtBy !== undefined || asset.offline) return []
    if (!isAudible(track, project.tracks) || !playsOwnSound(clip)) return []
    const into = Math.max(0, Math.min(clip.duration, sound.start - clip.start))
    const level = clipLevelAt(clip, into, (keys, frame, duration) => valueAt(keys, frame, duration, 1))
    return level > 0 ? [{ asset, level, away: Math.max(0, clip.start - clipEnd(sound), sound.start - clipEnd(clip)) }] : []
  })
}

/**
 * The props' sounds at their level, and the files that have to be heard first
 * for the rest. A sound still at PROP_SOUND_GAIN has had none given yet: one
 * the person has turned up or down is as they left it, and one in a film with
 * nothing else to hear waits for what it is to be heard with.
 *
 * What it is heard with is the loudest of what plays there, or of the nearest
 * when nothing does. `recorded` answers `recordedPeak`, or undefined for a file
 * that has not been read.
 */
export function levelPropSounds(project: Project, recorded: (asset: MediaAsset) => number | null | undefined): { project: Project; unread: MediaAsset[] } {
  const levels = new Map<string, number>()
  const unread = new Set<MediaAsset>()
  for (const sound of project.clips) {
    if (!isPropSound(sound) || sound.volume !== PROP_SOUND_GAIN) continue
    const heard = heardWith(project, sound).map((h) => ({ ...h, peak: recorded(h.asset) })).filter((h) => h.peak !== null)
    const nearest = Math.min(...heard.map((h) => h.away))
    const there = heard.filter((h) => h.away === nearest)
    const waits = there.filter((h) => h.peak === undefined)
    if (waits.length > 0) waits.forEach((h) => unread.add(h.asset))
    else if (there.length > 0) levels.set(sound.id, Math.round(Math.min(LOUDEST, Math.max(QUIETEST, ...there.map((h) => FOR_FULL_PEAK * h.peak! * h.level))) * 1e4) / 1e4)
  }
  const clips = project.clips.map((c) => (levels.has(c.id) && levels.get(c.id) !== c.volume ? { ...c, volume: levels.get(c.id)! } : c))
  return { project: clips.some((c, i) => c !== project.clips[i]) ? { ...project, clips } : project, unread: [...unread] }
}
