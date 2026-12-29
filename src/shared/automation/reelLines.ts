import { APP_NAME } from '../appName'
import { framesToSeconds, type Frames, type MediaAsset, type ReelPace } from '../timeline'
import { PACES, type SongPlan } from './beatCuts'
import { cutsKey, isLongVideo, lookSeconds, reelItems, toLookThrough, withRoom, type KnownCuts, type ReelFiles } from './reelItems'
import { secondsToShow, tooShortFor, type FilledReel } from './reelMoments'

/** What the Beat sync tile says of a reel's files, before it is built and after. */

export const NO_REEL_FILES = 'no photos or videos yet — upload some'
export const NOTHING_IN = 'Nothing is in your reel. Press a picture above.'
export const NO_STEADY_BEAT = 'This song has no steady beat, so the cuts fall on its hits.'

/** Said before the press only where the first look through the videos takes longer. */
const WORTH_SAYING_SECONDS = 20

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** "3 photos and 2 videos"; without the kind there is none of. */
function counted(files: readonly Pick<MediaAsset, 'kind'>[], between = ' and '): string {
  const videos = files.filter((file) => file.kind === 'video').length
  const photos = files.length - videos
  return [...(photos > 0 ? [count(photos, 'photo')] : []), ...(videos > 0 ? [count(videos, 'video')] : [])].join(between)
}

/** The tile's right corner: what there is. */
export const reelCount = ({ all }: ReelFiles): string => counted(all, ', ') || '0 photos'

/** The "Uses:" line. */
export function reelUses({ all, on, talks, missing, sings }: ReelFiles): string {
  if (all.length === 0) {
    if (missing > 0) return `nothing yet — ${missing === 1 ? 'the file is' : `${missing} files are`} missing`
    return sings ? 'nothing yet — the one video is the song’s own' : NO_REEL_FILES
  }
  if (on.length === 0) return talks.length === all.length ? `nothing yet — somebody talks in your ${all.length === 1 ? 'video' : 'videos'}` : 'nothing yet — every picture is taken out'
  // The numbers say nothing more while they go as the files lie in Upload.
  if (on.length < all.length || on.some((file, i) => file !== all[i])) return on.length === 1 ? counted(on) : `${counted(on)}, in the order of their numbers`
  if (all.length === 1) return `the one ${all[0].kind === 'video' ? 'video' : 'photo'} in Upload`
  if (all.length === 2) return all[0].kind === all[1].kind ? `both ${all[0].kind === 'video' ? 'videos' : 'photos'} in Upload` : 'the photo and the video in Upload'
  const said = counted(all)
  return `${said.startsWith('1 ') ? '' : 'all '}${said} in Upload`
}

/** "0:14" */
export const clockOf = (seconds: number): string => {
  const whole = Math.floor(seconds + 1e-6)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A tenth more is no harm and one less would be untrue: a video of just that length has to do. */
function atLeast(seconds: number, fps: number): string {
  const tenths = Math.ceil((seconds + 1 / fps) * 10 - 1e-6)
  return tenths === 10 ? '1 second' : `${tenths / 10} seconds`
}

const lookTime = (seconds: number): string => (seconds < 55 ? `${Math.ceil(seconds / 10) * 10} seconds` : count(Math.max(1, Math.round(seconds / 60)), 'minute'))

export interface BeforeReel {
  known: KnownCuts
  fps: number
  pace: ReelPace
  /** How long the song plays; null while there is none. */
  song: Frames | null
}

/** Of so many clips that are heard under the reel (`heardUnder`), and what the press beside it says. */
export const underLine = (n: number): string => (n === 1 ? 'A clip on your timeline is heard under the reel. Mute it to hear only the song.' : `${n} clips on your timeline are heard under the reel. Mute them to hear only the song.`)
export const muteUnder = (n: number): string => (n === 1 ? 'Mute it' : 'Mute them')

/** What the person had better know before the press, of a reel with a video in it: what cannot be used, what comes again, how long the first look takes. */
export function linesBefore({ on }: Pick<ReelFiles, 'on'>, { known, fps, pace, song }: BeforeReel): string[] {
  const videos = on.filter((file) => file.kind === 'video')
  if (videos.length === 0) return []
  const items = reelItems(on, known, fps)
  const { files, least } = tooShortFor(items, { fps, pace })
  const short = videos.filter((file) => files.includes(file.id))
  const chopped = short.filter((file) => (known[cutsKey(file)]?.cuts.length ?? 0) > 0 && framesToSeconds(file.durationFrames, fps) >= least + 1 / fps)
  const lines: string[] = []
  const needs = atLeast(least, fps)
  const brief = short.length - chopped.length
  if (brief > 0) lines.push(`${count(brief, 'video')} ${brief === 1 ? 'is too short to use: it needs' : 'are too short to use: they need'} at least ${needs}.`)
  if (chopped.length > 0) lines.push(`${count(chopped.length, 'video')} cannot be used: nowhere in ${chopped.length === 1 ? 'it' : 'them'} are ${needs} without a cut.`)

  const long = videos.filter((file) => isLongVideo(file, fps)).length
  if (long > 0) lines.push(`${count(long, 'video')} ${long === 1 ? 'is' : 'are'} longer than 3 minutes, so a piece may hold a cut of its own.`)

  const usable = on.length - short.length
  if (song !== null && usable > 0) {
    const seconds = framesToSeconds(song, fps)
    const { quiet, loud } = PACES[pace]
    const photos = on.length - videos.length
    const [film, still] = [secondsToShow(items, { fps, pace }), photos * Math.sqrt(quiet * loud)]
    if (film + still < seconds) {
      const gives = photos === 0 ? `Your videos give ${clockOf(film)}` : `Your videos give ${clockOf(film)}, your photos about ${clockOf(still)},`
      lines.push(`${gives} and the song is ${clockOf(seconds)}, so some pictures come again. Add more, or take a shorter part of the song.`)
    }
  }

  const ahead = toLookThrough(withRoom(on, known, song, { fps, pace }), known).filter((file) => !isLongVideo(file, fps))
  const takes = lookSeconds(ahead, fps)
  if (takes > WORTH_SAYING_SECONDS) lines.push(`Looking through ${ahead.length === videos.length ? `your ${ahead.length === 1 ? 'video' : `${ahead.length} videos`}` : `${ahead.length} of your ${videos.length} videos`} takes about ${lookTime(takes)}, once each time you open ${APP_NAME}.`)
  return lines
}

/** What was found while a reel was built, for as long as that reel is on the timeline. */
export interface ReelTold {
  /** Its first clip: another reel's, or none, and these lines are not said. */
  clip: string
  lines: string[]
}

export interface BuiltReel {
  plan: SongPlan
  filled: FilledReel
  files: readonly MediaAsset[]
  pace: ReelPace
  /** The videos that could not be looked through. */
  unread: number
}

const partOf = (files: readonly MediaAsset[], used: ReadonlySet<string>, kind: 'video' | 'image'): string | null => {
  const own = files.filter((file) => file.kind === kind)
  return own.length === 0 ? null : `${own.filter((file) => used.has(file.id)).length} of ${count(own.length, kind === 'video' ? 'video' : 'photo')}`
}

/** "3 of 3 videos and 29 of 100 photos" */
const usedOf = (files: readonly MediaAsset[], filled: FilledReel): string => {
  const used = new Set(filled.used)
  return [partOf(files, used, 'video'), partOf(files, used, 'image')].filter((part) => part !== null).join(' and ')
}

/** What the tile says under a reel that was just built. */
export function linesAfter({ plan, filled, files, pace, unread }: BuiltReel): string[] {
  const lines: string[] = []
  if (plan.feel === 'hits') lines.push(NO_STEADY_BEAT)
  const left = files.length - filled.used.length - filled.tooShort.length
  const said = usedOf(files, filled)
  if (left > 0) lines.push(`${said} ${said.startsWith('1 ') && !said.includes(' and ') ? 'is' : 'are'} in it. ${pace === 'fast' ? 'Take a longer part of the song' : 'Choose Fast'} to fit more.`)
  if (unread > 0) lines.push(`${count(unread, 'video')} could not be looked through, so a piece may hold a cut of its own.`)
  return lines
}

/** The notice of the build. `where`: the track, when it is not the usual one. */
export function reelNotice({ plan, filled, files }: BuiltReel, o: { where: string; seconds: number; transitions: number; bpm: number }): string {
  const soft = o.transitions > 0 ? `, ${o.transitions} with transitions` : ''
  const built = `Built ${count(filled.moments.length, 'shot')}${o.where} over ${o.seconds.toFixed(1)}s, ${usedOf(files, filled)} used${soft}`
  return plan.feel === 'hits' ? `${built}. ${NO_STEADY_BEAT}` : `${built}, ${o.bpm} BPM`
}
