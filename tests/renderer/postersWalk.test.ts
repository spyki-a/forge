import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { appPropFile } from '@shared/assets/catalog'
import { captionFrameAt } from '@shared/captions/placement'
import { deserializeProject, serializeProject } from '@shared/project'
import { addTrack, clipEnd, isPropSound, isPropSoundLane, MAX_TRACKS, trackCount, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { joined } from '@shared/edit/joined'
import { PROP_SOUND_GAIN } from '@shared/edit/propSounds'
import { early } from '@shared/posters/arrange'
import { endedByPosters, goesOn, isAgain, songsWhole } from '@shared/posters/songWhole'
import { namedSong, songsFor, voicesOf } from '@shared/posters/sounds'
import { spansByLength } from '@shared/posters/times'
import { hearLines, talkClips } from '@shared/posters/talk'
import { linesBehind } from '@shared/posters/talkFollow'
import { opensAt } from '@shared/posters/spoken'
import { LENDS } from '@shared/posters/gets'
import { wordsHeard, type HeardWord } from '@shared/posters/heard'
import type { PosterList } from '@shared/posters/types'
import { sourceFrameAt } from '@shared/render/speed'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { momentsOf } from '@shared/cutoutFilm'
import { filmsNeeded, typedUnder } from '@shared/posters/films'
import { readInputs } from '@shared/posters/inputs'
import { laidOnEachOther, pausedAt, saidWithPauses, wordsLost, type Said } from '../fixtures/posters/pauses'
import { heard, lipsOff, SAID as TOLD } from '../fixtures/posters/talk'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, videoAt, type PlayedMain } from './postersMain'

/*
 * Posters and the sounds of their props in the real store, walked by chance:
 * lines typed, mended, moved and taken out, pictures and times chosen, props
 * placed, moved and deleted, sounds moved, turned down and deleted, a talk
 * before them sped up, cut and crossfaded, clips and posters cut and pasted,
 * and Build between them. After every press the rules a person would name are
 * read. In some of them there are photos, and an AI model that picks one for
 * each line while the next presses are made, or never answers. In others there
 * are a song and a recording as well, whose beats and words are found out while
 * the next presses are made, or cannot be. And in others there are videos,
 * begun here and there on the lines, whose posters are cropped, trimmed and
 * pulled longer, while the person finder comes and goes. And in the last ones
 * somebody talks in the video under all this, and "My video" lays the posters
 * of what is said beside the typed ones: two lists over one timeline.
 *
 * The two were made apart, and each was right by itself. What was wrong where
 * they meet was found by a walk like this one, in presses nobody had thought
 * of; so here is a small one that stays. The same walks every time: a fault is
 * told with the fewest presses that make it.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')

const WALKS = 90
const PRESSES = 36

const LINES = ['The camera never lies', 'We drank coffee till noon', 'The light was perfect', 'She said yes', 'Our dog ate the cake', 'Best day ever', 'It rained all day and nobody minded at all', 'Take a photo', 'He forgot his umbrella', 'Good light is free']
const PROPS = ['camera', 'umbrella', 'rain cloud', 'airplane', 'coffee cup', 'dog', 'football', 'cake']
/** The longest sound there is, in frames. */
const LONGEST = 51
const SPEEDS = [0.5, 0.8, 1, 1.5, 2, 4]
/** The level a prop's sound is given beside the talk, whose every peak is TALKS. */
const [TALKS, BESIDE_IT] = [0.2, 0.28]

let main: PlayedMain
const s = useEditor.getState
const now = (): Project => s().project
const list = (): PosterList => s().posterList()
const rest = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

/** Chance that is the same every time (mulberry32). */
const chanceOf = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const oneOf = <T,>(all: readonly T[], r: number): T | undefined => all[Math.floor(r * all.length)]

/* ------------------------------------------------------ what is read of a film */

/** The app's own prop a clip shows, itself or printed. */
const propOf = (p: Project, clip: Clip): string | undefined => {
  const asset = p.assets.find((a) => a.id === clip.assetId)
  const shown = asset?.cutout ? p.assets.find((a) => a.id === asset.cutout!.of) : asset
  return shown?.library ? appPropFile(shown.path) : undefined
}
const soundsOf = (p: Project): Clip[] => p.clips.filter(isPropSound)
/** A poster's prop is the same one to a person however often its line is made again; one placed by hand is its clip. */
const nameOf = (p: Project, clip: Clip): string => (clip.poster ? `${propOf(p, clip)} of ${clip.poster.line}` : clip.id)
const propsOf = (p: Project): Map<string, Clip> => new Map(p.clips.filter((c) => propOf(p, c)).map((c) => [nameOf(p, c), c]))
/** How far from its prop each sound begins, whole, and how loud it is. */
const heardIn = (p: Project): Map<string, { later: number; volume: number; length: number; byApp: boolean }> => {
  const byId = new Map(p.clips.map((c) => [c.id, c]))
  return new Map(soundsOf(p).flatMap((c) => {
    const prop = byId.get(c.forGraphic!)
    return prop ? [[nameOf(p, prop), { later: c.start - c.inPoint - prop.start, volume: c.volume, length: c.inPoint + c.duration, byApp: c.volume === PROP_SOUND_GAIN || c.volume === c.propSoundLevel }] as const] : []
  }))
}
const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : value
/** By value, whatever the order of what is written. */
const same = (a: Project, b: Project): boolean => a === b || JSON.stringify(a) === JSON.stringify(b) || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
/** What an AI model wrote of a photo is kept without an undo step, so it may have come after what Undo goes back to; and so are the designs of lines whose video a Build finds nobody cut out of. */
const unseen = (p: Project): Project => ({
  ...p, vision: undefined, ...(main.person?.present ? {} : { posters: undefined }),
  // What a line of the talk gets, and its design, is found out as well: only what was built and what a hand chose is looked at.
  ...(p.talk ? { talk: { ...p.talk, lines: p.talk.lines.filter((l) => l.built || l.own || l.getsOwn || l.words !== undefined).map(({ design: _, pictures: _p, gets: _g, big: _b, ...line }) => line) } } : {})
})
const opened = (p: Project): Project => deserializeProject(JSON.parse(JSON.stringify(serializeProject(p, { appVersion: '1' })))).project

/** The clips of the track the talk is on, in their order. */
const sequence = (p: Project): Clip[] => p.clips.filter((c) => c.trackId === p.tracks.find((t) => t.kind === 'video')!.id).sort((a, b) => a.start - b.start)

/** How far each part of a poster is from its ground. */
const standing = (p: Project): Map<string, { part: Clip; away: number }> => {
  const grounds = new Map(p.clips.filter((c) => c.poster?.part === 'ground').map((c) => [c.poster!.line, c]))
  return new Map(p.clips.flatMap((c) => (c.poster && grounds.has(c.poster.line) ? [[c.id, { part: c, away: c.start - grounds.get(c.poster.line)!.start }] as const] : [])))
}

/** What must be true of any film. The first thing that is not, in words. */
function wrongIn(p: Project): string | null {
  const byId = new Map(p.clips.map((c) => [c.id, c]))
  const tracks = new Map(p.tracks.map((t) => [t.id, t]))
  const seen = new Set<string>()
  for (const c of p.clips) {
    if (!(c.duration >= 1) || c.start < 0) return `a clip is ${c.duration} frames long at ${c.start}`
    if (!tracks.has(c.trackId)) return 'a clip is on a track that is not there'
  }
  for (const c of soundsOf(p)) {
    const prop = byId.get(c.forGraphic!)
    if (!prop || !propOf(p, prop)) return 'a sound has no prop'
    if (seen.has(prop.id)) return 'a prop is heard twice'
    seen.add(prop.id)
    // Two that are crossfaded share the frames they were asked to.
    const other = p.clips.find((o) => o !== c && o.trackId === c.trackId && o.start < clipEnd(c) && clipEnd(o) > c.start && !joined(o, c) && !joined(c, o))
    if (other) return `two sounds lie on one another: ${c.start} for ${c.duration}, ${other.start} for ${other.duration}`
  }
  // With nothing but props to hear a sound is as it landed, or as the person set it (never one of these two), and so is one that waits.
  if (!p.clips.some((c) => c.assetId === 'talk') && !p.assets.some((a) => a.id === 'song') && p.clips.some((c) => (isPropSound(c) ? c.volume : c.propSoundWas?.volume) === BESIDE_IT)) return 'a sound is as quiet as beside the talk that is gone'
  const ours = p.tracks.filter(isPropSoundLane).length
  if (ours > 3 || trackCount(p) > MAX_TRACKS) return `${ours} tracks of sounds beside ${trackCount(p)}`
  return null
}

/** What a press may not do to the sounds that were there. `hand`: the props whose sound it was meant for. */
function wrongBetween(before: Project, after: Project, hand: ReadonlySet<string> | 'all'): string | null {
  if (hand === 'all') return null
  const [was, is, props] = [heardIn(before), heardIn(after), propsOf(after)]
  for (const [prop, a] of was) {
    const clip = props.get(prop)
    // One that was moved ahead of its prop has nothing left to hear where that begins the film.
    if (!clip || hand.has(prop) || clip.start + a.later + a.length <= 0) continue
    const b = is.get(prop)
    // Over three others there is no track for it, and it waits with its prop.
    if (!b && !clip.propSoundWas) return `the sound of ${prop} is gone`
    if (b && b.later !== a.later) return `the sound of ${prop} was ${a.later} frames after it and is ${b.later}`
    // The app gives a level when the talk is there to be heard with, or a song at the level that has, and takes it back when that goes. What a hand has set stays.
    if (b && b.volume !== a.volume && !(a.byApp && b.byApp && b.volume <= PROP_SOUND_GAIN)) return `the sound of ${prop} was at ${a.volume} and is at ${b.volume}`
  }
  return null
}

/** A poster goes whole: only a hand moves a part of it alone, and then it moves nothing else. */
function tornBetween(before: Project, after: Project, name: string): string | null {
  const was = new Map(before.clips.map((c) => [c.id, c]))
  // How exactly those of a group go is told by tests/renderer/postersPush.test.ts.
  if (name === 'some clips nudged' || name === 'a moving picture begun later') return null
  if (name.endsWith(' moved')) {
    // A song goes with all its times.
    const went = after.clips.filter((c) => !isPropSound(c) && !(name === 'their sound moved' && isAgain(c)) && was.has(c.id) && was.get(c.id)!.start !== c.start)
    return went.length > (name === 'a sound moved' ? 0 : 1) ? `${went.length} clips went where one was moved` : null
  }
  const stood = standing(before)
  const grounds = new Map(after.clips.filter((c) => c.poster?.part === 'ground').map((c) => [c.poster!.line, c]))
  const placeOf = (p: Project, line: string): string => JSON.stringify(p.posters?.lines.find((l) => l.id === line)?.at)
  // What slides in begins a frame early, and just begins once the poster before it is gone.
  const beside = ['Build', 'Make this poster again', 'a look', 'a look in another ink'].includes(name) ? 1 : 0
  for (const [id, { part, away }] of standing(after)) {
    const then = stood.get(id)
    // At the first frame there is no further to go, and a ground that came to begin before it is cut there; with the most tracks there can be no place beside a clip of the person's, and in a line with another time what was there for a blink begins sooner.
    // On a talk the big word comes as it is said, and goes nearer when that does; and one with a part that a hand has moved is laid anew by a frame more or less.
    if (part.poster!.talk && !ON_CLIPS.has(name) && (placedByHand.has(part.poster!.line) || (part.start > 0 && away >= 0 && away < (grounds.get(part.poster!.line)?.duration ?? 0)))) continue
    // One of the talk is laid anew by whatever changes the talk.
    if (!then || Math.abs(then.away - away) <= Math.max(beside, part.poster!.talk ? 1 : 0) || part.start === 0 || (part.start === away && away < then.away && /closed up|cut out|Build/.test(name)) || trackCount(after) === MAX_TRACKS || then.part.poster!.of !== part.poster!.of || then.part.poster!.later !== part.poster!.later || placeOf(before, part.poster!.line) !== placeOf(after, part.poster!.line)) continue
    return `the ${part.poster!.part} of a poster stood ${then.away} frames from its ground and stands ${away}`
  }
  return null
}

/** After a Build each line's prop is heard, but where one is heard a moment before it, the person wanted none, or both tracks are busy. */
function silentIn(before: Project, after: Project, quiet: ReadonlySet<string>): string | null {
  if (after.propSounds === false) return null
  const had = new Set(before.clips.map((c) => c.id))
  const heard = new Set(soundsOf(after).map((c) => c.forGraphic!))
  const ours = after.tracks.filter(isPropSoundLane)
  for (const [name, clip] of propsOf(after)) {
    if (!clip.poster || had.has(clip.id) || heard.has(clip.id) || clip.propSoundWas) continue
    if ([...quiet].some((other) => other.endsWith(` of ${clip.poster!.line}`))) continue
    if (after.clips.some((c) => heard.has(c.id) && c.start <= clip.start && clip.start - c.start < after.settings.fps)) continue
    if (ours.length > 1 && ours.every((t) => after.clips.some((c) => c.trackId === t.id && c.start < clip.start + LONGEST && clipEnd(c) > clip.start))) continue
    return `the new ${name} is not heard`
  }
  return null
}

/** A poster that was made is there for as long as its line asks. */
function shortIn(before: Project, after: Project): string | null {
  const had = new Set(before.clips.map((c) => c.id))
  const spans = spansByLength(words().map((line, i) => ({ line, pick: list().lines[i] })), after.settings.fps)
  for (const [i, { id }] of list().lines.entries()) {
    const parts = after.clips.filter((c) => c.poster?.line === id)
    if (parts.length === 0 || parts.some((c) => had.has(c.id))) continue
    const long = Math.max(...parts.map(clipEnd)) - Math.min(...parts.map((c) => c.start))
    if (long < spans[i].duration) return `the poster of line ${i + 1} is there for ${long} frames and not ${spans[i].duration}`
  }
  return null
}

/** Presses that a hand makes on the clips themselves, a poster's among them. */
const ON_CLIPS = new Set(['a part of a poster moved', 'a prop moved', 'a prop deleted', 'a clip deleted and the rest closed up', 'a gap closed up', 'some clips nudged', 'cut or copied, and pasted', 'a moving picture shorter or longer', 'a moving picture begun later', 'a moving picture cut in two', 'a moving picture faster or slower'])
/** From where to where each poster of the talk stands, by its line. */
const placesIn = (p: Project): Map<string, string> => {
  const at = new Map<string, [number, number]>()
  for (const c of theTalks(p)) at.set(c.poster!.line, [Math.min(at.get(c.poster!.line)?.[0] ?? c.start, c.start), Math.max(at.get(c.poster!.line)?.[1] ?? 0, clipEnd(c))])
  return new Map([...at].map(([line, place]) => [line, place.join()]))
}
/** The lines whose poster a hand has put elsewhere, or made last longer or shorter: in every state there was, and now. */
const byHandIn = new WeakMap<Project, ReadonlySet<string>>()
let placedByHand: ReadonlySet<string> = new Set()
function noteHands(before: Project, after: Project, name: string): void {
  byHandIn.set(before, placedByHand)
  const [was, is] = [placesIn(before), placesIn(after)]
  const moved = ON_CLIPS.has(name) ? [...is.keys()].filter((line) => was.get(line) !== is.get(line)) : []
  placedByHand = name === 'Undo' || name === 'Redo' ? (byHandIn.get(after) ?? placedByHand) : new Set([...placedByHand, ...moved])
}
const theTalks = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.talk)
/** A clip as it was laid: its card and its words are drawn a moment later, and a prop's sound gets its level. */
const asLaid = (clips: readonly Clip[]): string => JSON.stringify(sorted(clips.map((c) => ({ ...c, solid: 0, text: c.text?.content }))))

/** Where the middle of a word may be: as it is written, as its line opens with it, and where it is really heard. Beside a pause these are far apart, and of one that a hand cut out only the silence behind it may be there: then none. */
function middlesOf(p: Project, w: HeardWord): number[] {
  const { fps } = p.settings
  const written = [w.at, opensAt(w, fps)].map((at) => (at + w.to) / 2)
  const voice = told?.voice[w.index]
  if (!voice) return written
  const middle = ((voice.from + voice.to) / 2000) * fps
  const plays = talkClips(p).filter((c) => c.assetId === w.asset && sourceFrameAt(c, c.start) <= middle && sourceFrameAt(c, clipEnd(c)) > middle).map((c) => captionFrameAt(c, (middle / fps) * 1000, fps)!)
  return plays.length === 0 ? [] : [...written, plays.reduce((near, at) => (Math.abs(at - w.at) < Math.abs(near - w.at) ? at : near))]
}
/** What is not right about the posters of the talk, and what a press on one page did to what is not its own. */
function wrongTalk(before: Project, after: Project, name: string): string | null {
  const page = name in BY_TALK ? 'talk' : ['Build', 'Make this poster again', 'Clear', 'a line more', 'a letter mended', 'a line less', 'two lines change places', 'a picture', 'a time', 'a design', 'a video', 'where it begins'].includes(name) || name.startsWith('a look') ? 'typed' : null
  if (page) {
    // A poster of typed lines that stays on longer puts off what stands behind it on its track.
    const first = Math.min(...before.clips.filter((c) => c.poster && !c.poster.talk).map((c) => c.start))
    const putOff = new Set(page === 'typed' ? before.clips.filter((c) => (c.poster ? c.poster.talk : true) && c.start >= first).map((c) => c.poster?.line ?? c.id) : [])
    const others = (p: Project): Clip[] => p.clips.filter((c) => !isPropSound(c) && !putOff.has(c.poster?.line ?? c.id) && (!c.poster || (page === 'talk') !== !!c.poster.talk))
    if (asLaid(others(before)) !== asLaid(others(after))) return `${name} touched clips that are not its own`
  }
  const lines = new Map((after.talk ? hearLines(after, after.talk.lines, () => 'none').lines : []).map((l) => [l.pick.id, l]))
  const told = linesBehind(after)
  const off = lipsOff(after).find((at) => !told.has(at.split(' ')[0]))
  if (off) return `the lips are off and nothing tells it: ${off.replace(/^\S+/, '')}`
  const words = wordsHeard(talkClips(after), after.transcripts, after.settings.fps, after.talk?.pauses)
  for (const line of new Set(theTalks(after).map((c) => c.poster!.line))) {
    const says = lines.get(line)
    const nth = `line ${s().talkLines().findIndex((row) => row.pick.id === line) + 1}`
    if (!says) return `the poster of ${nth} stands and nobody says it`
    if (told.has(line) || placedByHand.has(line)) continue
    const own = theTalks(after).filter((c) => c.poster!.line === line)
    const [from, to] = [Math.min(...own.map((c) => c.start)), Math.max(...own.map(clipEnd))]
    // One that would flash is lent a moment of its neighbour's words.
    const lent = Math.round(LENDS * after.settings.fps) + 2 * early(after.settings.fps)
    const other = words.find((w, i) => {
      const middles = i < says.from || i > says.to ? middlesOf(after, w) : []
      return middles.length > 0 && middles.every((at) => at > from + lent && at < to - lent)
    })
    if (other) return `the poster of ${nth} from ${from} to ${to} stands over a word that is not its own at ${other.at}`
  }
  return null
}
/** What a Build of the talk may not leave. */
function leftBehind(p: Project): string | null {
  if (!s().talkSaid() || !main.person?.present) return null
  const [off, told] = [lipsOff(p), linesBehind(p)]
  return off.length > 0 ? `a Build left lips that are off: ${off[0].replace(/^\S+/, '')}` : told.size > 0 ? `a Build left ${told.size} as they were, and tells it` : null
}

/* ----------------------------------------------------------------- the presses */

const words = (): string[] => list().words.split('\n').filter(Boolean)
const type = (lines: string[]): void => (s().typePosterWords(lines.join('\n')), s().settlePosters(true))
const build = async (press: () => Promise<void>): Promise<void> => {
  const done = press()
  await rest(700)
  await done
}
const aProp = (r: number): Clip | undefined => oneOf([...propsOf(now()).values()], r)
const aSound = (r: number): Clip | undefined => oneOf(soundsOf(now()), r)
/** The prop a sound is of, by its name. */
const whose = (sound: Clip): string[] => [nameOf(now(), now().clips.find((c) => c.id === sound.forGraphic)!)]

const aPiece = (r: number): Clip | undefined => oneOf(sequence(now()).filter((c) => c.assetId === 'talk'), r)
/** A clip of the talk's track with one before it. */
const joint = (r: number): Clip | undefined => oneOf(sequence(now()).slice(1), r)

/** Each press with how often it comes, and what it does with three chances. It answers with the props whose sound the person meant. */
const HANDS: Record<string, [often: number, press: (a: number, b: number, c: number) => Promise<string[] | 'all' | void> | string[] | 'all' | void]> = {
  'a line more': [4, (a, b) => void (words().length < 6 && type(words().toSpliced(Math.floor(a * (words().length + 1)), 0, oneOf(LINES, b)!)))],
  'a letter mended': [3, (a) => type(words().map((line, i, { length }) => (i === Math.floor(a * length) ? `${line}!` : line)))],
  'a line less': [2, (a) => void (words().length > 1 && type(words().toSpliced(Math.floor(a * words().length), 1)))],
  'two lines change places': [4, (a) => {
    const at = Math.floor(a * (words().length - 1))
    if (words().length > 1) type(words().toSpliced(at, 2, words()[at + 1], words()[at]))
  }],
  'a picture': [4, (a, b) => void (oneOf(list().lines, a) && s().setPosterPictures(oneOf(list().lines, a)!.id, [{ prop: oneOf(PROPS, b)! }]))],
  'a time': [3, (a, b) => void (oneOf(list().lines, a) && s().setPosterSeconds(oneOf(list().lines, a)!.id, 1 + Math.round(b * 20) / 10))],
  'a design': [1, (a, b) => {
    const at = Math.floor(a * words().length)
    const offer = words()[at] && oneOf(s().posterOffers(words()[at], list().lines[at]).filter((o) => o.ok), b)
    if (offer) s().setPosterDesign(list().lines[at].id, offer.design)
  }],
  Build: [12, () => build(() => s().buildPosters())],
  'Make this poster again': [2, async (a) => {
    const pick = oneOf(list().lines, a)
    if (pick) await build(() => s().remakePoster(pick.id))
  }],
  'a look': [1, async (a) => {
    s().setPosterLook({ accent: a < 0.5 ? '#2442e6' : '#0f6a4a' })
    await rest(900)
  }],
  'another shape': [1, (a) => s().setAspect(a < 0.5 ? '9:16' : '1:1')],
  'a prop from the Library': [4, async (a, b, c) => {
    const at = oneOf(now().clips.filter((clip) => clip.poster), a)?.start ?? 0
    await s().placeLibraryAsset(`app_props/${oneOf(PROPS, b)!.replace(' ', '_')}.png`, '', oneOf(now().tracks.filter((t) => t.kind === 'video'), c)!.id, at)
  }],
  'a prop moved': [2, (a, b) => void (aProp(a) && s().moveClip(aProp(a)!.id, aProp(a)!.start + Math.round((b - 0.5) * 120)))],
  'a prop deleted': [1, (a) => void (aProp(a) && s().removeClip(aProp(a)!.id))],
  'a part of a poster moved': [2, (a, b) => {
    const part = oneOf(now().clips.filter((c) => c.poster), a)
    if (part) s().moveClip(part.id, part.start + Math.round((b - 0.5) * 300))
  }],
  'a clip deleted and the rest closed up': [2, (a) => {
    const clip = oneOf(now().clips, a)
    if (!clip) return
    const prop = isPropSound(clip) ? whose(clip) : undefined
    s().selectMany([clip.id])
    s().rippleDeleteSelection()
    return prop
  }],
  'a gap closed up': [2, (a, b) => {
    const clip = oneOf(now().clips.filter((c) => c.start > 0), a)
    if (!clip) return
    s().selectGapAt(clip.trackId, clip.start - 1)
    if (s().selectedGap && b < 0.5) s().deleteSelection()
    else if (s().selectedGap) s().rippleDeleteSelection()
  }],
  'some clips nudged': [1, (a, b, c) => {
    const from = Math.floor(a * now().clips.length)
    const some = now().clips.slice(from, from + 2 + Math.floor(c * 5))
    s().selectMany(some.map((o) => o.id))
    s().nudgeSelection(Math.round((b - 0.5) * 60))
    return some.filter(isPropSound).flatMap(whose)
  }],
  'a sound slower or faster': [1, (a, b) => {
    const sound = aSound(a)
    if (!sound) return
    s().setClipSpeed(sound.id, oneOf(SPEEDS, b)!)
    return whose(sound)
  }],
  'a sound crossfaded': [1, (a) => {
    const sound = aSound(a)
    if (!sound) return
    s().crossfadeWithPrevious(sound.id)
    return whose(sound)
  }],
  'a sound moved': [2, (a, b) => {
    const sound = aSound(a)
    if (!sound) return
    s().moveClip(sound.id, sound.start + Math.round((b - 0.4) * 40))
    return whose(sound)
  }],
  'a sound turned down': [2, (a, b) => {
    const sound = aSound(a)
    if (!sound) return
    s().setClipVolume(sound.id, 0.05 + b / 10)
    return whose(sound)
  }],
  'a sound deleted': [2, (a) => {
    const sound = aSound(a)
    if (!sound) return
    const prop = whose(sound)
    s().removeClip(sound.id)
    return prop
  }],
  'Prop sounds': [1, () => (s().setPropSounds(now().propSounds === false), 'all' as const)],
  'the talk faster or slower': [3, (a, b) => void (aPiece(a) && s().setClipSpeed(aPiece(a)!.id, oneOf(SPEEDS, b)!))],
  'the talk cut in two': [2, (a, b) => void (aPiece(a) && s().splitAt(aPiece(a)!.start + Math.round(b * aPiece(a)!.duration), aPiece(a)!.id))],
  'a piece of the talk cut out': [2, (a) => void (aPiece(a) && (s().selectMany([aPiece(a)!.id]), s().rippleDeleteSelection()))],
  'a piece of the talk deleted': [1, (a) => void (aPiece(a) && s().removeClip(aPiece(a)!.id))],
  'a crossfade': [2, (a) => void (joint(a) && s().crossfadeWithPrevious(joint(a)!.id))],
  'a dissolve': [1, (a, b) => void (joint(a) && s().setTransition(joint(a)!.id, 'dissolve', 3 + Math.round(b * 20)))],
  'a dissolve taken away': [1, (a) => void (joint(a)?.transitionIn && s().clearTransition(joint(a)!.id))],
  'cut or copied, and pasted': [4, async (a, b, c) => {
    const clip = oneOf(now().clips, a)
    if (!clip) return
    // Alone, or with its whole poster.
    const some = clip.poster && b < 0.5 ? now().clips.filter((o) => o.poster?.line === clip.poster!.line) : [clip]
    const cut = b % 0.5 < 0.3
    const prop = cut && isPropSound(clip) ? whose(clip) : undefined
    s().selectMany(some.map((o) => o.id))
    if (cut) s().cutSelection()
    else s().copySelection()
    s().setPlayhead(Math.round(c * 600))
    await s().pasteClipboard()
    return prop
  }],
  'Match photos': [6, (a, b) => {
    if (s().posterPhotos().here < 2) return
    // From an answer at once to one that comes some presses later; and none at all.
    model = { chance: chanceOf(Math.floor(a * 1e6)), after: b < 0.85 ? Math.round(b * 25) : null }
    void s().matchPosterPhotos()
  }],
  'Match photos stopped': [1, () => s().cancelMatch()],
  Clear: [1, async () => (await rest(600), s().clearPosters())],
  Undo: [3, () => s().undo()],
  Redo: [2, () => s().redo()]
}
/** The AI model of a walk: it looks at a photo and picks one by chance, some time after it is asked or never. */
let model: { chance: () => number; after: number | null } = { chance: () => 0, after: null }
async function answered({ images, user }: { images?: string[]; user: string }): Promise<object> {
  const { chance, after } = model
  await (after === null ? new Promise(() => undefined) : new Promise((go) => setTimeout(go, after)))
  // One look in six cannot be read.
  if (images && chance() < 1 / 6) return { text: 'How nice!', model: 'm', provider: 'ollama', truncated: false }
  const answer = images
    ? { people: 'one', shot: 'close', mood: 'warm', product_visible: 'no', hero: 'usable', words: images[0] }
    : { word: 1, photo: Math.floor(chance() * (user.slice(0, user.indexOf('\n\n')).split('\n').length + 1)) }
  return { text: JSON.stringify(answer), model: 'm', provider: 'ollama', truncated: false }
}

/** What Match photos may do while nobody presses anything: photos of the project on lines whose picture nobody chose, in one step, and not a frame of the film. */
function wrongInMatch(was: { film: Project; list: PosterList; steps: number }): string | null {
  const [is, photos] = [list(), new Set(now().assets.filter((asset) => !asset.library && !asset.cutout).map((asset) => asset.id))]
  // Its cards are drawn a moment after they are laid, and a prop's sound gets its level.
  const film = ({ tracks, clips }: Project): unknown => sorted([tracks, clips.map((c) => ({ ...c, solid: 0, text: c.text?.content, ...(isPropSound(c) ? { volume: 0, propSoundLevel: 0 } : {}) }))])
  if (now().clips !== was.film.clips && JSON.stringify(film(now())) !== JSON.stringify(film(was.film))) return 'Match photos changed the film'
  if (is.words !== was.list.words) return 'Match photos changed the words'
  if (JSON.stringify([is.timing, is.songs]) !== JSON.stringify([was.list.timing, was.list.songs])) return 'Match photos changed what sets the times'
  if (s().past.length > was.steps + 1) return 'Match photos is more than one step'
  for (const [i, pick] of is.lines.entries()) {
    const before = was.list.lines[i]
    if (pick.id !== before.id) return 'Match photos made another line of one'
    // Its design may come a moment later, once its picture is known.
    if (before.own?.includes('pictures') && JSON.stringify({ ...pick, design: before.design ?? pick.design }) !== JSON.stringify({ ...before, design: before.design ?? pick.design })) return `Match photos changed line ${i + 1}, whose picture was chosen by hand`
    if (pick !== before && before.pictures?.some((p) => 'asset' in p && photos.has(p.asset) && !now().vision?.[p.asset]?.look)) return `Match photos took away the photo of line ${i + 1}, which the AI did not see`
    if (JSON.stringify([pick.own, pick.built, pick.seconds, pick.at]) !== JSON.stringify([before.own, before.built, before.seconds, before.at])) return `Match photos changed what was chosen for line ${i + 1}`
    if (pick !== before && pick.pictures?.some((p) => 'asset' in p && !photos.has(p.asset))) return `line ${i + 1} got a photo that is not there`
  }
  return null
}

/* ------------------------------------------- a song and a voice, and the posters on them */

/** Somebody says every line there is, a word every .3 s and a second between two, from .6 s on; and a song of 120 beats a minute, its first at .5 s. */
const SAID: Transcript = (() => {
  let at = 600
  const words = LINES.flatMap((line) => {
    const own = line.split(' ').map((text): Word => ({ index: 0, text, startMs: (at += 300) - 300, endMs: at - 20, confidence: 0.9 }))
    at += 1000
    return own
  }).map((w, index) => ({ ...w, index }))
  return { assetId: 'take', language: 'en', model: 'made up', durationMs: 40_000, words, segments: segmentIntoSentences(words) }
})()
const BEATS = Array.from({ length: 119 }, (_, i) => 500 + i * 500)
const soundFile = (id: string, seconds: number): MediaAsset => ({ ...photoAt(id), id, path: `/walk/${id}.wav`, name: `${id}.wav`, kind: 'audio', durationFrames: seconds * 30, width: null, height: null, hasVideo: false, hasAudio: true })
const theirs = (p: Project): Clip[] => p.clips.filter((c) => (c.assetId === 'song' || c.assetId === 'take') && !isAgain(c))
/** In three walks of five the song is over after nine seconds, half a second before its file is, and is played again from a bar at 4.5 s on, or where it can be. */
const shortSong = (seed: number): boolean => seed % 5 > 1
const SHORT = 9
let picks = ''
/** The files some part of which could not be listened to. */
const unheard = new Set<string>()
/** The second after which no file has a beat. */
let beatsTo = 60
/** How many presses wait for the words of a recording. */
let hearing = 0
/** As long as it takes, with what it waits for coming meanwhile. */
async function whole(press: Promise<void>): Promise<void> {
  let done = false
  void press.finally(() => (done = true))
  for (let i = 0; i < 40 && !done; i++) await rest(100)
}
const aTheirs = (r: number): Clip | undefined => oneOf(theirs(now()), r)

const BY_SOUND: typeof HANDS = {
  'a song laid': [5, async () => void (theirs(now()).some((c) => c.assetId === 'song') || ((picks = '/walk/song.wav'), await whole(s().addPosterSound('song'))))],
  'a voice laid': [4, async () => void (theirs(now()).some((c) => c.assetId === 'take') || ((picks = '/walk/take.wav'), await whole(s().addPosterSound('voice'))))],
  Timing: [6, (a) => s().setPosterTiming(oneOf(['song', 'voice', 'length'] as const, a)!)],
  'their sound moved': [3, (a, b) => void (aTheirs(a) && s().moveClip(aTheirs(a)!.id, Math.round(b * 400)))],
  'their sound cut in two': [2, (a, b) => void (aTheirs(a) && s().splitAt(aTheirs(a)!.start + Math.round(b * aTheirs(a)!.duration), aTheirs(a)!.id))],
  'their sound faster or slower': [2, (a, b) => void (aTheirs(a) && s().setClipSpeed(aTheirs(a)!.id, oneOf(SPEEDS, b)!))],
  'their sound muted, or heard again': [2, (a) => void (aTheirs(a) && s().toggleClipMute(aTheirs(a)!.id))],
  'their sound deleted': [2, (a) => void (aTheirs(a) && s().removeClip(aTheirs(a)!.id))],
  'a file dragged onto a track': [3, (a) => {
    const id = a < 0.5 ? 'song' : 'take'
    if (!theirs(now()).some((c) => c.assetId === id)) s().addAssetToTimeline(id)
  }],
  'the song once, or again': [2, () => s().setPosterSongOnce(!list().songOnce)],
  'a time of the song again changed': [2, (a, b) => {
    const time = oneOf(now().clips.filter(isAgain), a)
    if (time && b < 0.4) s().setClipVolume(time.id, b)
    else if (time && b < 0.7) s().removeClip(time.id)
    else if (time) s().trimClipEnd(time.id, clipEnd(time) - 20)
  }],
  'a sound named': [5, (a) => {
    const { asks } = s().posterTimes()
    if (asks) s().namePosterSound(asks.asset, a < 0.6 ? 'song' : 'voice')
  }],
  'the words that were said': [1, async () => void (theirs(now()).length < 4 && (await whole(s().usePosterWords())))],
  'the words that were said, and on with it': [2, () => void (theirs(now()).length < 4 && (hearing++, void s().usePosterWords().finally(() => hearing--)))],
  'the head of their sound trimmed': [2, (a, b) => void (aTheirs(a) && s().trimClipStart(aTheirs(a)!.id, aTheirs(a)!.start + Math.round((b * aTheirs(a)!.duration) / 2)))],
  'their sound faded': [2, (a, b) => void (aTheirs(a) && s().setFade(aTheirs(a)!.id, 'out', Math.round(b * 90)))],
  'their sound shorter': [2, (a, b) => void (aTheirs(a) && s().trimClipEnd(aTheirs(a)!.id, aTheirs(a)!.start + Math.max(20, Math.round(b * aTheirs(a)!.duration))))]
}

const VIDEOS = ['asset-bust-talk', 'asset-couple-talk']
/** The picture of a poster that moves. */
const aFilm = (r: number): Clip | undefined => oneOf(now().clips.filter((c) => c.poster?.part === 'picture' && now().assets.some((a) => a.id === c.assetId && a.cutout?.film)), r)
const BY_VIDEO: typeof HANDS = {
  'a video': [10, (a, b) => void (oneOf(list().lines, a) && s().setPosterPictures(oneOf(list().lines, a)!.id, [{ asset: oneOf(VIDEOS, b)! }]))],
  'where it begins': [4, (a, b) => {
    const line = oneOf(list().lines.filter((pick) => pick.pictures?.some((p) => 'asset' in p && VIDEOS.includes(p.asset))), a)
    if (line) s().setPosterBegins(line.id, (line.pictures![0] as { asset: string }).asset, Math.round(b * 90) / 10)
  }],
  'a moving picture shorter or longer': [3, (a, b) => void (aFilm(a) && s().trimClipEnd(aFilm(a)!.id, clipEnd(aFilm(a)!) + Math.round((b - 0.5) * 60)))],
  'a moving picture begun later': [2, (a, b) => void (aFilm(a) && s().trimClipStart(aFilm(a)!.id, aFilm(a)!.start + Math.round(b * 20)))],
  'a moving picture cut in two': [2, (a, b) => void (aFilm(a) && s().splitAt(aFilm(a)!.start + Math.round(b * aFilm(a)!.duration), aFilm(a)!.id))],
  'a moving picture faster or slower': [1, (a, b) => void (aFilm(a) && s().setClipSpeed(aFilm(a)!.id, oneOf(SPEEDS, b)!))],
  'a look in another ink': [6, async (a) => {
    s().setPosterLook({ ink: a < 0.5 ? '#101010' : '#7a1f3d' })
    await rest(900)
  }],
  'the person finder goes, or comes': [6, async (a) => {
    main.person = a < 0.3 ? null : { present: a > 0.6, bytes: 249_537 }
    if (a > 0.6) s().cutPosterVideosAgain()
    await rest(200)
  }],
  'a moving picture cropped': [2, (a) => void (aFilm(a) && s().setCrop(aFilm(a)!.id, { x: 100, y: 100, width: 400, height: 500 }))]
}

/** "My video": its own presses, over the talk that the presses above cut, move and speed up. */
const aLine = (r: number): ReturnType<typeof talkLines>[number] | undefined => oneOf(talkLines(), r)
const talkLines = (): ReturnType<ReturnType<typeof s>['talkLines']> => s().talkLines()
const BY_TALK: typeof HANDS = {
  'Build My video': [16, () => build(() => s().buildTalk())],
  'My video again': [3, async (a) => {
    const line = aLine(a)
    if (line) await build(() => s().remakeTalk(line.pick.id))
  }],
  'Clear My video': [1, async () => (await rest(600), s().clearTalk())],
  'a line gets': [6, (a, b) => void (aLine(a) && s().setGets(aLine(a)!.pick.id, oneOf(['poster', 'label', 'nothing', 'poster'] as const, b)!))],
  'a word put right': [3, (a, b) => void (aLine(a) && s().setTalkWords(aLine(a)!.pick.id, aLine(a)!.text.split(' ').map((w, i) => (i === 1 ? oneOf(['light', 'cake', 'March'], b)! : w)).join(' ')))],
  'the big word': [2, (a, b) => void (aLine(a) && s().setTalkBig(aLine(a)!.pick.id, { from: Math.floor(b * aLine(a)!.text.split(' ').length), count: 1 }))],
  'its picture': [3, (a, b) => void (aLine(a) && s().setTalkPictures(aLine(a)!.pick.id, b < 0.3 ? [] : b < 0.6 ? [{ prop: oneOf(PROPS, (b - 0.3) / 0.3)! }] : [{ asset: b < 0.8 ? 'talk' : VIDEOS[0] }]))],
  'its design': [3, (a, b) => {
    const line = aLine(a)
    if (line?.gets === 'poster') s().setTalkDesign(line.pick.id, oneOf(s().talkOffers(line.pick.id).filter((o) => o.ok), b)?.design ?? null)
    else if (line?.gets === 'label') s().setTalkDesign(line.pick.id, oneOf(s().talkPlaces(line.pick.id), b)?.design ?? null)
  }],
  'another look for My video': [1, async (a) => {
    s().setTalkLook(a < 0.5 ? { accent: '#0f6a4a' } : { ink: '#7a1f3d' })
    await rest(900)
  }],
  'heard again': [1, async (_, b) => {
    const done = s().hearAgain(b < 0.5 ? 'Goa' : '')
    await rest(300)
    await done
  }]
}

/** The long pauses of the talk cut out: all that lies over it goes with its words, whichever page laid it. */
const CUT_THEM = 'the long pauses cut out'
const BY_PAUSES: typeof HANDS = { [CUT_THEM]: [16, () => s().cutPauses()] }
/** What is said, and when: in two of three walks with a talk there are pauses in it. */
let told: Said | null = null
/** What that press may not do: lose a word, or leave a pause it told of. */
function wrongWithoutPauses(before: Project, after: Project): string | null {
  if (!told || before.clips === after.clips) return null
  cuts++
  const lost = wordsLost(before, after, told, 'talk')
  if (lost.length > 0) return `with the pauses these words are gone: ${lost.join(', ')}`
  const on = laidOnEachOther(before, after)
  if (on.length > 0) return `without the pauses ${on[0]} lie on each other`
  const is = s().talkPauses()
  return is.at === 'none' ? null : `with its pauses cut the talk still has ${JSON.stringify(is)}`
}
let cuts = 0

/** What is not right about the moving pictures: one without a file, one a Build has just laid that is not its video from where it begins to the poster's end, or one that stood and shows another moment now. */
function wrongFilm(before: Project, after: Project): string | null {
  const had = new Map(before.clips.map((c) => [c.id, c]))
  // Behind the end of its print a clip goes on from where that would have been.
  const first = (p: Project, c: Clip): number => {
    const moments = momentsOf(p.assets.find((a) => a.id === c.assetId)!.cutout!.film!)
    const at = Math.min(c.inPoint, moments.length - 1)
    return moments[at] + (c.inPoint - at) / p.settings.fps
  }
  const file = new Map(after.assets.map((a) => [a.id, a]))
  const lacks = new Set(filmsNeeded(after, typedUnder(after)).map(({ clip }) => clip))
  // One that places nothing may still have found out who is there, and with nobody to be cut out what stands stays.
  if (main.person?.present && after.clips !== before.clips && lacks.size > 0) return 'a Build left a moving picture that is not the one that belongs there'
  for (const c of after.clips) {
    const asset = file.get(c.assetId)
    if (asset?.kind !== 'video' || !asset.cutout) continue
    if (!asset.path || !asset.cutout.film) return 'a moving picture has no file'
    // What the talk's own show is read by the voice under them (`lipsOff`).
    if (c.poster?.part !== 'picture' || c.poster.talk) continue
    const was = had.get(c.id)
    if (was && Math.abs(first(before, was) - first(after, c)) > 0.02) return 'a Build made a poster that stays show another moment'
    if (was) continue
    if (lacks.has(c.id)) return 'a new poster shows other frames than it asks for'
    const [picture] = readInputs(c.poster.of)?.pick.pictures ?? []
    const [begins, asked] = [first(after, c), (picture as { from?: number }).from]
    if (asked === undefined || Math.abs(begins - asked) > 0.05) return `a moving picture begins at ${begins} and not at ${asked}`
  }
  return null
}

/** The person's sounds with no end that the posters gave one: no Build may make them others. */
const soundsAsHad = (p: Project, all = false): string =>
  theirs(songsWhole(p, all)).map(({ id, trackId, start, inPoint, duration, speed = 1, muted = false }) => JSON.stringify([id, trackId, start, inPoint, duration, speed, muted])).sort().join()

/** What is not right about the times a song is played again: none without the song, and after a Build no hole in it and none past the posters. */
function wrongAgain(p: Project, built: boolean): string | null {
  for (const time of p.clips.filter(isAgain)) {
    const before = p.clips.filter((c) => c !== time && c.trackId === time.trackId && c.assetId === time.assetId && c.start < time.start).sort((a, b) => clipEnd(b) - clipEnd(a))[0]
    if (!p.clips.some((c) => c.assetId === time.assetId && !isAgain(c))) return 'a song is played again that is not there'
    if (!p.clips.some((c) => c.poster)) return 'a song is played again with no poster to be there for'
    if (built && (!before || clipEnd(before) < time.start)) return 'there is a hole in the song that is played again'
    if (built && p.clips.some((c) => c !== time && c.trackId === time.trackId && !isAgain(c) && c.start < clipEnd(time) && c.start > time.start)) return 'a song is played again over another sound'
  }
  if (!built) return null
  const last = Math.max(0, ...p.clips.filter((c) => c.poster).map(clipEnd))
  const ends = Math.max(0, ...p.clips.filter(isAgain).map(clipEnd))
  if (ends > last + 1 && !theirs(p).some((c) => c.assetId === 'take')) return `a song is played again until ${ends} and the posters are over at ${last}`
  return null
}

/** What a Build may not do with a song or a voice there. `by`: what set the times when it was pressed. */
function wrongOnSound(before: Project, after: Project, by: string): string | null {
  // It was refused, for want of a track.
  if (before === after) return null
  // By length, chosen, they go with the poster they were put with, and one of them out of another's way.
  const [had, has] = [before, after].map((p) => soundsAsHad(p))
  if (by !== 'length' && had !== has) return `the person had the sounds ${had} and has ${has}`
  const were = new Map(before.clips.map((c) => [c.id, c]))
  // Two pieces of it that play on are one sound, whatever sets the times.
  const [whole, there] = [songsWhole(before).clips, new Map(songsWhole(after).clips.map((c) => [c.id, c]))]
  const torn = whole.find((c) => theirs(before).includes(were.get(c.id)!) && whole.some((b) => goesOn(b, c) && there.has(b.id) && there.has(c.id) && !goesOn(there.get(b.id)!, there.get(c.id)!)))
  if (torn) return `the ${torn.assetId} is torn apart at ${torn.start}`
  const cut = theirs(after).find((c) => !namedSong(before, c) && (c.duration !== were.get(c.id)!.duration || c.fadeOut !== were.get(c.id)!.fadeOut))
  if (cut) return `the ${cut.assetId}, which nobody has called a song, is not the clip it was`
  const last = Math.max(0, ...after.clips.filter((c) => c.poster).map(clipEnd))
  const long = theirs(after).filter((c) => endedByPosters(c, 30) && clipEnd(c) > last + 1)
  // But for a voice, which may still be heard, or a piece that a hand put after them.
  if (long.length > 0 && !theirs(after).some((c) => c.assetId === 'take' || (c.start >= last && !endedByPosters(c, 30)))) return 'a song that was ended with the posters goes on after them'
  const wrong = wrongAgain(after, !after.tracks.some((t) => t.locked))
  if (wrong) return wrong
  if (by === 'length') return null
  // It went by length: the song has nothing to go by, or not one line is heard.
  if (!s().posterPlan().plan?.spans) return null
  const lines = words()
  const placed = after.posters?.lines ?? []
  if (by === 'song') {
    // One of a second and a half may have no two beats, and one that could not be read has none, nor has what is after the last of them: a hole then.
    const all = after.clips.some(isAgain) ? songsFor(after) : songsFor(songsWhole({ ...before, transcripts: after.transcripts }))
    const pieces = all.filter((c) => all.length === 1 || (Math.min(c.duration * (c.speed ?? 1), beatsTo * 30 - c.inPoint) > 46 && !unheard.has(after.assets.find((a) => a.id === c.assetId)!.path)))
    // A ground that a hand has moved takes the cut with it, and the one before it.
    const byHand = before.clips.some((c) => {
      const stood = c.poster?.part === 'ground' && before.posters?.lines.find((l) => l.id === c.poster!.line)?.at
      return stood && Math.abs(c.start + (c.transitionIn ? early(30) : 0) - stood.from * 30) > 1.1
    })
    // Before the first of them the beats are that one's, carried back.
    if (byHand || (all[0] !== pieces[0] && placed.some(({ at }) => at && at.to * 30 < pieces[0]?.start))) return null
    for (const [i, { id, at }] of placed.entries()) {
      const had = before.posters?.lines.find((l) => l.id === id)?.at
      if (at?.by !== 'song' || JSON.stringify(had) === JSON.stringify(at)) continue
      const stood = before.clips.filter((c) => c.poster?.line === id && c.poster.part !== 'ground')
      // The end a hand gave it is its end still.
      if (had && stood.length > 0 && Math.abs(Math.max(...stood.map(clipEnd)) - had.to * 30) > 1.1) continue
      // In a hole of it, and up to the first beat behind one, the pace before goes on.
      if (all.length > 1 && !pieces.some((c) => at.to * 30 > c.start + 16 / (c.speed ?? 1) && at.to * 30 <= clipEnd(c))) continue
      // With no bar to begin again at two times cross for a second, and the last poster may end on a beat of the next one, which it does not wait for.
      if (i === placed.length - 1 && after.clips.some((c) => isAgain(c) && all.some((b) => b.start < c.start && clipEnd(b) - c.start > 10))) continue
      // Beside a cut of the song the beats of both its sides are heard.
      const off = Math.min(...pieces.filter((c) => all.length === 1 || (at.to * 30 > c.start - 32 && at.to * 30 < clipEnd(c) + 32)).map((c) => {
        const speed = c.speed ?? 1
        const heard = (c.inPoint + (at.to * 30 - c.start) * speed) / 30
        return (Math.abs(heard * 2 - Math.round(heard * 2)) * 15) / speed
      }))
      if (off !== Infinity && off > 1.6) return `the poster of line ${i + 1} ends ${off} frames from a beat`
    }
    return null
  }
  const heard = voicesOf(before).flatMap((c) => SAID.words.flatMap((w, at) => {
    const frame = (w.startMs / 1000) * 30
    const speed = c.speed ?? 1
    // One that began a moment before the clip is heard too.
    return frame >= c.inPoint - 4 && frame < c.inPoint + c.duration * speed ? [{ at, frame: c.start + Math.max(0, frame - c.inPoint) / speed }] : []
  }))
  const inIt = s().posterPlan().plan?.heard ?? []
  const bare = lines.map((line) => LINES.indexOf(line.replace(/!/g, '')))
  // Typed in another order than it was said, a line may be taken for what sounds like it; and so with two that say the same words at once.
  const atOnce = voicesOf(before).some((c, i, all) => i > 0 && c.start < clipEnd(all[i - 1]))
  const inOrder = !atOnce && bare.every((at, i) => i === 0 || at > bare[i - 1])
  for (const [i, { id, at }] of placed.entries()) {
    if (JSON.stringify(before.posters?.lines.find((l) => l.id === id)?.at) === JSON.stringify(at)) continue
    const [first] = (lines[i] ?? '').replace(/!/g, '').split(' ')
    const says = heard.filter((w) => SAID.words[w.at].text === first)
    // A take that was cut inside the line begins it later.
    // Nor is the first that is heard where it is said, with lines before it that are not: they are shown there first, and the next one may be put off by them too.
    // Nor one that is right behind another, for that one has to be seen: in a recording of a few frames.
    const pushed = i > 0 && at !== undefined && placed[i - 1].at !== undefined && at.from - placed[i - 1].at!.from < 0.45
    if (pushed || at?.by !== 'voice' || !inIt[i] || says.length === 0 || (inIt.indexOf(true) > 0 && i <= inIt.indexOf(true) + 1)) continue
    const began = heard.some((w) => w.frame >= at.from * 30 - 1.1 && w.frame < at.to * 30)
    if (!began) return `nobody speaks while the poster of line ${i + 1} is there`
    const whole = heard.filter((w) => {
      const own = SAID.words.slice(w.at, w.at + lines[i].split(' ').length)
      return own.map((o) => o.text).join(' ') === LINES[bare[i]] && own.every((_, k) => heard.some((o) => o.at === w.at + k))
    })
    if (inOrder && whole.length > 0 && !whole.some((w) => w.frame >= at.from * 30 - 1.1 && w.frame < at.to * 30)) return `line ${i + 1} is said while another poster is there`
  }
  return null
}

/** What deletes a sound when it is one that was picked. */
const QUIETENS = new Set(['a sound deleted', 'cut or copied, and pasted', 'a clip deleted and the rest closed up'])
const oftenIn = (hands: typeof HANDS): string[] => Object.entries(hands).flatMap(([name, [often]]) => Array.from({ length: often }, () => name))
const OFTEN = oftenIn(HANDS)
const WITH_VIDEOS = [...OFTEN, ...oftenIn(BY_VIDEO), ...Array.from({ length: 6 }, () => 'Build')]
const WITH_TALK = [...OFTEN, ...oftenIn(BY_VIDEO), ...oftenIn(BY_TALK), ...oftenIn(BY_PAUSES), ...Array.from({ length: 6 }, () => 'the talk cut in two'), ...Array.from({ length: 6 }, () => 'a piece of the talk cut out')]
const WITH_SOUND = [...OFTEN, ...oftenIn(BY_SOUND), ...Array.from({ length: 6 }, () => 'Build')]

type Press = [name: string, a: number, b: number, c: number]
const pressesOf = (seed: number, often = OFTEN): Press[] => {
  const chance = chanceOf(seed)
  return Array.from({ length: PRESSES }, (): Press => [oneOf(often, chance())!, chance(), chance(), chance()])
}

const TALK = { id: 'talk', assetId: 'talk', start: 0, duration: 300, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }

/** The walks from this one on have videos. */
const FILMS = 2001
/** And from this one on somebody talks in the one that is under them all. */
const TALKED = 3001

/** One walk: the press after which a rule is broken, and which. Of three walks one begins with a prop placed by hand, and one with tracks enough that posters fill all there can be; of two one has a talk before the posters; and of four one has photos, or three where there are `sounds`. */
async function walk(seed: number, presses: readonly Press[], sounds = false): Promise<{ at: number; wrong: string } | null> {
  vi.spyOn(Math, 'random').mockImplementation(chanceOf(seed * 7919))
  main = playMain()
  main.forge.peaks = async (_: string, buckets: number) => ({ values: Array.from({ length: buckets * 2 }, (_, i) => (i % 2 ? TALKS : -TALKS)), buckets, durationMs: 10_000 })
  main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((path) => [path, path]))
  main.forge.directorComplete = answered
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
  let project = openProject(seed % 4 === 3 || (sounds && seed % 4 !== 1) ? ['bust', 'couple', 'child'] : [], { id: 'walk' })
  if (seed % 2 === 0) project = { ...project, assets: [...project.assets, { ...photoAt('talk'), id: 'talk', kind: 'video', durationFrames: 300, hasAudio: true, fps: 30 } satisfies MediaAsset], clips: [{ ...TALK, trackId: project.tracks[0].id }] }
  const films = seed >= FILMS
  if (films) project = { ...project, assets: [...project.assets, ...VIDEOS.map((id) => videoAt(id.replace('asset-', '')))] }
  const talks = seed >= TALKED
  if (talks) {
    told = seed % 3 !== 0 ? saidWithPauses('talk', pausedAt(TOLD, chanceOf(seed))) : null
    const words = told?.transcript ?? heard('talk', TOLD)
    const long = Math.ceil((words.durationMs / 1000 + 1) * 30)
    const film: MediaAsset = { ...videoAt('selfie-talk'), id: 'talk', durationFrames: long, width: 1080, height: 1920 }
    project = { ...project, assets: [...project.assets.filter((a) => a.id !== 'talk'), film], transcripts: { talk: words }, clips: [{ ...TALK, trackId: project.tracks[0].id, duration: long }] }
    main.forge.transcribe = async () => words
    if (told) main.levels.set(film.path, told.levels)
  }
  if (seed % 3 === 1) while (project.tracks.length < 8) project = addTrack(project, 'audio')
  if (sounds) {
    // One in two takes as long as some presses, and one in eight cannot be read.
    const chance = chanceOf(seed * 31)
    const found = async <T,>(what: T): Promise<T> => {
      if (chance() < 0.5) await new Promise((go) => setTimeout(go, chance() * 250))
      if (chance() < 0.12) throw new Error('not to be read')
      return what
    }
    unheard.clear()
    const listened = <T,>(path: string, what: T): Promise<T> => found(what).catch((why) => {
      unheard.add(path)
      throw why
    })
    const short = shortSong(seed)
    beatsTo = short ? SHORT : 60
    const beats = BEATS.filter((ms) => ms < beatsTo * 1000)
    project = { ...project, assets: [...project.assets, soundFile('song', short ? SHORT : 60), soundFile('take', 40)] }
    Object.assign(main.forge, {
      analyseBeats: (path: string) => listened(path, { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: (short ? SHORT : 60) * 1000, ...(short ? { stopsMs: 8600, ...(seed % 5 > 2 ? { loop: { fromMs: 4500, toMs: 8500 } } : {}) } : {}) }),
      transcribe: () => found(SAID),
      pickMedia: async () => [picks]
    })
  }
  useEditor.setState({ ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], shelfTool: 'narration', aspect: '9:16', ...(sounds || talks ? { helperStatus: { state: 'ready', hello: { capabilities: talks ? Object.values(SIDECAR_METHODS) : [SIDECAR_METHODS.beats, SIDECAR_METHODS.transcribe], degraded: {} } } as never, speechModel: { present: true } as never } : {}) })
  s().refreshPosters(true)
  if (talks) s().refreshTalk(true)
  // As the page does (MyVideo.tsx useTalkAsked).
  const page = useEditor.subscribe((state, was) => void (talks && state.project !== was.project && state.refreshTalk()))
  if (seed % 3 === 2) await s().placeLibraryAsset('app_props/dog.png', '', 'v2', 0)
  type(LINES.slice(seed % 7, (seed % 7) + 3))
  await rest(500)

  /** The props whose sound the person deleted, in every state there was: Undo goes back to one. */
  const quietIn = new WeakMap<Project, ReadonlySet<string>>()
  let quiet: ReadonlySet<string> = new Set()
  placedByHand = new Set()
  try {
    for (const [at, [name, a, b, c]] of presses.entries()) {
      quietIn.set(now(), quiet)
      const [before, steps] = [now(), s().past.length]
      const by = sounds && name === 'Build' ? s().posterTimes().by : 'length'
      // Build waits until the photos are chosen.
      const built = name === 'Build' && s().posterMatching === null
      const hand = (await { ...HANDS, ...BY_SOUND, ...BY_VIDEO, ...BY_TALK, ...BY_PAUSES }[name][1](a, b, c)) ?? []
      const after = now()
      noteHands(before, after, name)
      const back = name === 'Undo' || name === 'Redo'

      const deleted = QUIETENS.has(name) && hand !== 'all' ? hand : []
      const there = propsOf(after)
      quiet = back ? (quietIn.get(after) ?? quiet) : new Set([...quiet, ...deleted].filter((prop) => there.has(prop)))
      const returned = [...heardIn(after).keys()].find((prop) => quiet.has(prop))

      const wrong =
        wrongIn(after) ??
        (sounds ? wrongAgain(after, false) : null) ??
        (talks ? (wrongTalk(before, after, name) ?? (name === 'Build My video' ? leftBehind(after) : null)) : null) ??
        (name.startsWith('a look') && s().posterLook !== null ? 'another look never ends' : null) ??
        (films ? wrongFilm(built || name === 'Make this poster again' ? before : after, after) : null) ??
        (returned ? `the sound of ${returned} was deleted, and is back` : null) ??
        (back ? null : (wrongBetween(before, after, hand === 'all' ? hand : new Set(hand)) ?? (name === CUT_THEM ? wrongWithoutPauses(before, after) : tornBetween(before, after, name)))) ??
        (sounds && name === 'Clear' && after !== before && soundsAsHad(before, true) !== soundsAsHad(after) ? 'after Clear the sounds are not as they were' : null) ??
        (sounds && !after.clips.some((c) => c.poster) && before.clips.some((c) => c.poster) && theirs(after).some((c) => c.postersEnd && !after.tracks.find((t) => t.id === c.trackId)!.locked && !after.clips.some((o) => o !== c && o.trackId === c.trackId)) ? 'without a poster a song is ended with them' : null) ??
        (name === 'Build' && !built && after.clips.some((c) => c.poster && !before.clips.some((o) => o.id === c.id)) ? 'Build did not wait for the photos to be chosen' : null) ??
        (built ? (silentIn(before, after, quiet) ?? (by === 'length' && !sounds ? shortIn(before, after) : wrongOnSound(before, after, by))) : null) ??
        // The slowest to ask, so not after each.
        (at % 6 === 5 && !same(opened(after), after) ? 'saved and opened it is another film' : null)
      if (wrong) return { at, wrong }

      // Cut and paste are two steps.
      const made = back ? 0 : s().past.length - steps
      // An Undo stops Match photos too: with a song and a voice it goes on two times in three, and lands between their presses.
      if (made > 0 && !(sounds && s().posterMatching !== null && at % 3 > 0)) {
        for (let i = 0; i < made; i++) s().undo()
        if (!same(unseen(now()), unseen(before))) return { at, wrong: 'Undo does not bring back what stood' }
        for (let i = 0; i < made; i++) s().redo()
        if (!same(unseen(now()), unseen(after))) return { at, wrong: 'Redo is not what was made' }
      }
      const alone = { film: now(), list: list(), steps: s().past.length }
      // Nobody else writes meanwhile.
      const matching = s().posterMatching !== null && hearing === 0 && Object.keys(s().transcribing).length === 0
      await rest(60)
      const matched = matching ? wrongInMatch(alone) : null
      if (matched) return { at, wrong: matched }
      if (!sounds && now().clips.some((c) => c.assetId === 'talk') && soundsOf(now()).some((c) => c.volume === PROP_SOUND_GAIN)) return { at, wrong: 'a sound has no level beside the talk' }
    }
    return null
  } finally {
    page()
    s().stopTalk()
    s().stopPosters()
    await rest(1000)
  }
}

/** The same fault with as few presses as make it. */
async function fewest(seed: number, presses: Press[], wrong: string, sounds = false): Promise<{ presses: Press[]; wrong: string }> {
  const kind = (say: string): string => say.replace(/-?[\d.]+|(sound|new) .* (?=is |was )/g, '')
  let least = { presses, wrong }
  for (let size = presses.length >> 1; size >= 1; size >>= 1) {
    for (let from = 0; from < least.presses.length; ) {
      const less = least.presses.toSpliced(from, size)
      const got = await walk(seed, less, sounds)
      if (got && kind(got.wrong) === kind(wrong)) least = { presses: less.slice(0, got.at + 1), wrong: got.wrong }
      else from += size
    }
  }
  return least
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.UTC(2026, 11, 27) })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const walks = async (seeds: readonly number[], often: string[], sounds: boolean): Promise<string> => {
  const told: string[] = []
  for (const seed of seeds) {
    if (told.length === 3) break
    const presses = pressesOf(seed, often)
    const got = await walk(seed, presses, sounds)
    if (!got) continue
    const least = await fewest(seed, presses.slice(0, got.at + 1), got.wrong, sounds)
    told.push(`walk ${seed}: ${least.wrong}\n${least.presses.map(([name, ...r]) => `    ${name} [${r.map((x) => x.toFixed(2)).join(', ')}]`).join('\n')}`)
  }
  return told.join('\n')
}

/** Beside the whole suite two minutes were not enough, and walks that are not waited for go on in the next test's store. */
const PATIENT = 240_000

it('90 walks with a song and a voice too, and photos an AI model picks meanwhile: no Build moves them, every cut is on a beat, every line is said under its own poster, and Undo brings back what stood', async () => {
  expect(await walks(Array.from({ length: 90 }, (_, i) => 1001 + i), WITH_SOUND, true)).toBe('')
}, PATIENT)

it('60 walks with videos on the lines: each poster shows its own part of one to its end, and Undo brings back what stood', async () => {
  expect(await walks(Array.from({ length: 60 }, (_, i) => FILMS + i), WITH_VIDEOS, false)).toBe('')
}, PATIENT)

it('30 walks with a talk under them and both lists of posters over it: no page touches the other\'s, or a clip of the person\'s, and no poster is over words or lips that are not its own but where that is told', async () => {
  cuts = 0
  expect(await walks(Array.from({ length: 30 }, (_, i) => TALKED + i), WITH_TALK, false)).toBe('')
  expect(cuts).toBeGreaterThan(8)
}, PATIENT)

it(`${WALKS} walks through posters and their sounds: every sound with its prop, none twice, none on another, none back that was deleted, and Undo, Redo and a saved file are what they were`, async () => {
  const told: string[] = []
  for (let seed = 1; seed <= WALKS && told.length < 3; seed++) {
    const presses = pressesOf(seed)
    const got = await walk(seed, presses)
    if (!got) continue
    const least = await fewest(seed, presses.slice(0, got.at + 1), got.wrong)
    told.push(`walk ${seed}: ${least.wrong}\n${least.presses.map(([name, ...r]) => `    ${name} [${r.map((x) => x.toFixed(2)).join(', ')}]`).join('\n')}`)
  }
  expect(told.join('\n')).toBe('')
}, PATIENT)
