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

type Heard = { clip: Clip; asset: MediaAsset }

/** What the person has in the film that is heard. Never another effect: neither the Library's nor one the app brought. */
function theirsHeard({ clips, tracks, assets }: Project): Heard[] {
  const audible = new Set(tracks.filter((t) => isAudible(t, tracks)).map((t) => t.id))
  const files = new Map(assets.filter((a) => hasSound(a) && !a.library && a.broughtBy === undefined && !a.offline).map((a) => [a.id, a]))
  return clips.flatMap((clip) => {
    const asset = audible.has(clip.trackId) && playsOwnSound(clip) ? files.get(clip.assetId) : undefined
    return asset ? [{ clip, asset }] : []
  })
}

/** Of that, what is not turned all the way down where `sound` is, with how far from it that is and its level there. */
function heardWith(theirs: readonly Heard[], sound: Clip): { asset: MediaAsset; level: number; away: number }[] {
  return theirs.flatMap(({ clip, asset }) => {
    const into = Math.max(0, Math.min(clip.duration, sound.start - clip.start))
    const level = clipLevelAt(clip, into, (keys, frame, duration) => valueAt(keys, frame, duration, 1))
    return level > 0 ? [{ asset, level, away: Math.max(0, clip.start - clipEnd(sound), sound.start - clipEnd(clip)) }] : []
  })
}

/** The fader of a sound beside something with this peak at this level: a number the file keeps as it is. */
const faderFor = (peak: number, level: number): number => Math.round(Math.min(LOUDEST, Math.max(QUIETEST, FOR_FULL_PEAK * peak * level)) * 1e4) / 1e4

/** `recordedPeak` of a file, or undefined for one that has not been read. */
export type Recorded = (asset: MediaAsset) => number | null | undefined

/**
 * The props' sounds at their level, and the files that have to be heard first
 * for the rest. A sound still at PROP_SOUND_GAIN has had none given yet: one
 * the person has turned up or down is as they left it, and one in a film with
 * nothing else to hear waits for what it is to be heard with.
 *
 * What it is heard with is the loudest of what plays there, or of the nearest
 * when nothing does.
 */
export function levelPropSounds(project: Project, recorded: Recorded): { project: Project; unread: MediaAsset[] } {
  const levels = new Map<string, number>()
  const unread = new Set<MediaAsset>()
  const fresh = project.clips.filter((c) => isPropSound(c) && c.volume === PROP_SOUND_GAIN)
  const theirs = fresh.length > 0 ? theirsHeard(project) : []
  for (const sound of fresh) {
    const heard = heardWith(theirs, sound).map((h) => ({ ...h, peak: recorded(h.asset) })).filter((h) => h.peak !== null)
    const nearest = Math.min(...heard.map((h) => h.away))
    const there = heard.filter((h) => h.away === nearest)
    const waits = there.filter((h) => h.peak === undefined)
    if (waits.length > 0) waits.forEach((h) => unread.add(h.asset))
    else if (there.length > 0) levels.set(sound.id, Math.max(...there.map((h) => faderFor(h.peak!, h.level))))
  }
  return { project: atLevels(project, levels), unread: [...unread] }
}

/** A prop's sound: the clip, or for one that waits with its prop (`propSoundWas`) how loud that is. */
const soundOf = (c: Clip): Pick<Clip, 'id' | 'volume' | 'propSoundLevel'>[] => (isPropSound(c) ? [c] : c.propSoundWas ? [{ ...c.propSoundWas, id: c.id }] : [])

/** Whether nobody has touched its fader: it is as it landed, or at the level the app gave it. */
const isTheApps = ({ volume, propSoundLevel }: Pick<Clip, 'volume' | 'propSoundLevel'>): boolean => volume === PROP_SOUND_GAIN || volume === propSoundLevel

/** The project with these sounds at these levels of the app's, those that wait with their props among them, and the same one when they are at them. */
function atLevels(project: Project, levels: ReadonlyMap<string, number>): Project {
  const at = <T extends Pick<Clip, 'volume' | 'propSoundLevel'>>({ propSoundLevel: _was, ...sound }: T, volume: number): T => ({ ...sound, volume, ...(volume === PROP_SOUND_GAIN ? {} : { propSoundLevel: volume }) }) as T
  const clips = project.clips.map((c) => {
    const volume = levels.get(c.id)
    if (volume === undefined || soundOf(c)[0]?.volume === volume) return c
    return isPropSound(c) ? at(c, volume) : { ...c, propSoundWas: at(c.propSoundWas!, volume) }
  })
  return clips.some((c, i) => c !== project.clips[i]) ? { ...project, clips } : project
}

/** Whether a clip is heard at any moment of its own: not at the bottom of its fader, nor of a line drawn all along it. */
const everUp = ({ volume = 1, keyframes }: Clip): boolean => (keyframes?.volume?.length ? keyframes.volume.some((k) => k.value > 0) : volume > 0)

/**
 * The sounds back at PROP_SOUND_GAIN once nothing is left to hear them with:
 * the talk was deleted, or muted. Theirs was the level for that talk, and alone
 * they are exported as they are (render/audibility.ts `onlyPropsHeard`): for
 * one recorded at -36 LUFS that was 18 dB too quiet, and nearly nothing. One
 * that waits with its prop, for the switch or for a track, too: it comes back
 * as loud as it was kept.
 *
 * Only one that is still at the level the app gave it: any other the person has
 * set, and it stays. That level is written on the sound (`propSoundLevel`). It
 * used to be worked out from the project before the edit, and so was known for
 * the last edit alone: with the talk deleted, and then the song that was left,
 * or the talk turned up before it went, nobody knew the level for the app's own.
 */
export function unlevelPropSounds(project: Project, recorded: Recorded): { project: Project; unread: MediaAsset[] } {
  const levelled = project.clips.flatMap(soundOf).filter((c) => c.volume !== PROP_SOUND_GAIN && isTheApps(c))
  const left = levelled.length > 0 ? theirsHeard(project).filter(({ clip }) => everUp(clip)) : []
  if (levelled.length === 0 || left.some((h) => typeof recorded(h.asset) === 'number')) return { project, unread: [] }
  // Not known yet whether anything is said in it.
  const unread = [...new Set(left.map((h) => h.asset))].filter((asset) => recorded(asset) === undefined)
  return { project: unread.length > 0 ? project : atLevels(project, new Map(levelled.map((c) => [c.id, PROP_SOUND_GAIN]))), unread }
}

/**
 * The sounds nobody has touched at the level a gesture `found` them with, for
 * its next step to go on from. A talk's fader drawn all the way down and up
 * again passes nothing left to hear, where they go back as they landed, and
 * then a talk that is all but silent: they had their level for that one, and
 * kept it.
 */
export function levelsAsFound(found: Project, project: Project): Project {
  const were = new Map(found.clips.flatMap(soundOf).filter(isTheApps).map((c) => [c.id, c.volume]))
  return atLevels(project, new Map(project.clips.flatMap(soundOf).flatMap((c) => (isTheApps(c) && were.has(c.id) ? [[c.id, were.get(c.id)!] as const] : []))))
}
