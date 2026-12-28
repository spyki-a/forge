import { FILM_MOST, type FilmStretch } from '../cutout'
import { PROP_TAGS, inflectionsOf, isOtherWord, normaliseToken } from '../automation/keywords'
import { INDIC_WORDS, LOOSE_WORDS } from './looseWords'
import { kindsOf } from './kinds'
import { LEAST_SECONDS } from './times'
import type { BigWords, PosterPick, PosterPicture } from './types'
import { plain, wordsOf } from './words'

/**
 * Which picture a line gets by itself: one of the photos the person added, in
 * the order they were dropped, and else one of the app's own props, by the
 * line's own words. Both are suggestions; what a row has, it keeps (pick.ts).
 */

/* ------------------------------------------------------- a prop by its words */

/*
 * What a prop is a picture of. A thing first, then a time, then a feeling,
 * then a bare mark: "stop scrolling" is a phone and not a cross, and in "check
 * the venue" the venue is the picture. Every name that is in none is a thing.
 */
const TIME = new Set(['calendar', 'clock'])
const FEELING = new Set([
  'fire', 'rocket', 'lightning', 'bomb', 'trophy', 'crown', 'star', 'medal', 'heart', 'thumbs up', 'thumbs down', 'warning', 'eyes', 'skull',
  'siren', 'chart up', 'chart down', 'gem', 'lightbulb', 'brain', 'target', 'magnet', 'key', 'badge', 'sparkles', 'party popper', 'hashtag',
  'at sign', 'toggle', 'neural net', 'waving hand', 'link', 'megaphone', 'bell', 'gift', 'piggy bank', 'handshake'
])
const MARK = new Set(['cross', 'hundred', 'question', 'exclamation', 'arrow', 'check'])
const rankOf = (prop: string): number => (MARK.has(prop) ? 3 : FEELING.has(prop) ? 2 : TIME.has(prop) ? 1 : 0)

/**
 * The app's pictures a person still knows with a strip over their middle: an
 * umbrella by its top and its hook. The others say what they say in the middle:
 * under a strip a tick is a plain disc. Chosen by eye from posters the app had
 * exported, at the size the frame cuts them: in a small drawing a heart passed
 * too, and as a poster it was no heart. A new one is not here until it was seen so.
 */
export const KNOWN_BY_ITS_ENDS: ReadonlySet<string> = new Set([
  'baby bottle', 'bell', 'bomb', 'book', 'bug', 'cake', 'calendar', 'chart down', 'chart up', 'clapperboard', 'clock', 'crown', 'dog', 'dress',
  'fire', 'football', 'gift', 'handbag', 'house', 'key', 'lightbulb', 'lock', 'magnifying glass', 'medal', 'microphone', 'necklace', 'phone',
  'plant', 'rain cloud', 'ring light', 'rocket', 'scissors', 'shopping bag', 'snowflake', 'star', 'stopwatch', 'suitcase', 'sun', 'tea glass',
  'teddy bear', 'trophy', 'umbrella', 'water bottle'
])

let words: Map<string, { prop: string; sure: boolean }> | null = null
/** Every form of every word, to its prop. Made at the first question: a window that never shows a poster never pays for it. */
function byWord(): Map<string, { prop: string; sure: boolean }> {
  if (words) return words
  words = new Map()
  for (const [tags, sure] of [[PROP_TAGS, true], [LOOSE_WORDS, false]] as const) {
    for (const [prop, list] of Object.entries(tags)) for (const tag of list) for (const form of inflectionsOf(tag)) if (!words.has(form)) words.set(form, { prop, sure })
  }
  return words
}

/** An Indic word as it is compared: without the dot under फ़ and the joiners, which people type or leave out. */
const bare = (word: string): string => word.normalize('NFC').replace(/[\u093c\u200c\u200d]/g, '').replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, '')
let stems: { stem: string; prop: string }[] | null = null
/** The prop of a Telugu or Hindi word, by the longest beginning that is known. */
function byStem(raw: string): { prop: string; sure: boolean } | undefined {
  if (!/[\u0900-\u097f\u0c00-\u0c7f]/.test(raw)) return undefined
  stems ??= Object.entries(INDIC_WORDS).flatMap(([prop, list]) => list.map((stem) => ({ stem: bare(stem), prop }))).sort((a, b) => b.stem.length - a.stem.length)
  const word = bare(raw)
  const hit = stems.find(({ stem }) => (stem.length <= 3 ? word === stem : word.startsWith(stem)))
  return hit && { prop: hit.prop, sure: true }
}

/*
 * A line about somebody's death gets no picture by itself. Its words brought a
 * skull ("died"), an airplane ("passed away") and wedding rings; a photo of the
 * person's own it may have. A battery that died is another matter.
 */
const GRIEF =
  /\b(?:passed (?:away|on)|funeral|cremat(?:ed|ion)|last rites|condolences?|loving memory|rest in peace|miscarriage|stillborn|suicide|cancer|widow(?:ed|er)?)\b|\blost (?:him|her|them|(?:my|our|his|her|their|a) (?:\w+ )?(?:mother|father|mom|mum|dad|parents?|wife|husband|son|daughter|brother|sister|bab(?:y|ies)|child|children|friend|grand\w+|uncle|aunt|cousin|nana|nani|dada|dadi|thatha|dog|cat))\b|చనిపో|మరణ|అంత్యక్రియ|निधन|मृत्यु|मौत|अंतिम संस्कार|गुज़र ग|गुजर ग/iu
const DEATH = /\b(?:died|dies|dying|dead|deaths?)\b/i
const A_THING_DIED = /\b(?:batter(?:y|ies)|phone|laptop|computer|camera|card|drive|dis[ck]|car|bike|engine|app|wifi|internet|lights?|bulb|plants?|flowers?|trends?|reach|channel|page|views?|ideas?|projects?|signal|mic|email|print|seo|dead (?:simple|easy|serious|on|tired|slow|stock|line|lift))\b/i
const isGrief = (line: string): boolean => GRIEF.test(line) || (DEATH.test(line) && !A_THING_DIED.test(line))
/** Words of the skull's that are said of people, or of nothing at all ("to die for"). */
const NO_SKULL = /^(?:di(?:e|es|ed)|dying|dead|deaths?|rip|kill(?:s|ed)?)$/

export interface PropAnswer {
  prop: string
  /** One of the words Place props goes by, and not a loose one. */
  sure: boolean
  /** A picture of a thing, not of a feeling, a time or a mark. */
  thing: boolean
}

/**
 * The props a line's words bring, the best first. A sure word before a loose
 * one, a thing before a feeling, one in the big words before another, and then
 * the first said. On 200 lines, read by somebody else, this order gave the
 * picture that fits for 158; the big word first, before all else, for 120.
 */
export function propsFor(line: string, big: BigWords): PropAnswer[] {
  if (isGrief(line)) return []
  const said = wordsOf(line)
  const given = kindsOf(line).includes('offer')
  const hits: (PropAnswer & { order: number[] })[] = []
  for (const [i, raw] of said.entries()) {
    const word = raw.replace(/[’‘]/g, "'").replace(/^'+|'+$/g, '')
    const token = normaliseToken(word)
    const hit = byWord().get(token) ?? byStem(raw)
    if (!hit || isOtherWord(said[i - 1], word, said[i + 1]) || (hit.prop === 'skull' && NO_SKULL.test(token))) continue
    // "I am free on Monday" gives nothing away.
    if (hit.prop === 'gift' && !given && /^(?:free|offers?)$/.test(plain(raw))) continue
    // "Second, format the card" counts, and is no stopwatch.
    if (i === 0 && /^second\W*$/i.test(word)) continue
    const rank = rankOf(hit.prop)
    hits.push({ ...hit, thing: rank === 0, order: [hit.sure ? 0 : 1, rank, i >= big.from && i < big.from + big.count ? 0 : 1, i] })
  }
  hits.sort((a, b) => a.order.map((v, k) => v - b.order[k]).find((d) => d !== 0) ?? 0)
  return hits.filter((hit, i) => hits.findIndex((h) => h.prop === hit.prop) === i).map(({ order: _, ...answer }) => answer)
}

/* ------------------------------------------------------------------ the photos */

/** What the pictures are dealt over: a row's pictures, or that it has none chosen yet. */
export interface DealRow {
  line: string
  big: BigWords
  pictures?: readonly PosterPicture[]
  /** It has a design of its own that shows no picture (a question, a number, an offer). */
  strong: boolean
}

export const samePicture = (a: PosterPicture | undefined, b: PosterPicture | undefined): boolean =>
  !!a && !!b && ('asset' in a ? 'asset' in b && a.asset === b.asset : 'prop' in b && a.prop === b.prop)
const has = (row: DealRow | undefined, picture: PosterPicture): boolean => !!row?.pictures?.some((p) => samePicture(p, picture))
const hasPhoto = (row: DealRow | undefined): boolean => !!row?.pictures?.some((p) => 'asset' in p)

/** The same photo again only with this many rows between, before and after. */
const PHOTO_APART = 2
/** After three photos in a row something else, where every photo had its turn. */
const PHOTOS_RUNNING = 3
/** The same prop again only this far away. */
const PROP_APART = 4

/** The photo a row gets, or null when it is to have a prop or nothing. `photos`: the assets, in the order dropped. */
export function photoFor(rows: readonly DealRow[], at: number, photos: readonly string[]): PosterPicture | null {
  if (photos.length === 0) return null
  const used = (asset: string): number => rows.filter((row) => has(row, { asset })).length
  const unused = photos.filter((asset) => used(asset) === 0)
  if (unused.length > 0) {
    // A question or an offer has a design of its own: it lets the photo go by, while there are other rows enough for all of them.
    const others = rows.slice(at + 1).filter((row) => row.pictures === undefined && !row.strong).length
    return rows[at].strong && others >= unused.length ? null : { asset: unused[0] }
  }
  const { line, big, strong } = rows[at]
  if (strong || (propsFor(line, big)[0]?.thing && propsFor(line, big)[0].sure)) return null
  if (rows.slice(Math.max(0, at - PHOTOS_RUNNING), at).filter(hasPhoto).length === PHOTOS_RUNNING) return null
  const near = rows.filter((_, i) => i !== at && Math.abs(i - at) <= PHOTO_APART)
  const free = photos.filter((asset) => !near.some((row) => has(row, { asset })))
  if (free.length === 0) return null
  return { asset: free.reduce((a, b) => (used(b) < used(a) ? b : a)) }
}

/** The prop a row gets: the best its words bring that no row near it has; one no row has at all before that, as long as it is as sure. */
export function propAt(rows: readonly DealRow[], at: number): PosterPicture | null {
  const all = propsFor(rows[at].line, rows[at].big)
  const near = rows.filter((_, i) => i !== at && Math.abs(i - at) <= PROP_APART)
  const free = all.filter(({ prop }) => !near.some((row) => has(row, { prop })))
  if (free.length === 0) return null
  const best = free[0]
  const fresh = free.find((a) => a.sure === best.sure && a.thing === best.thing && !rows.some((row, i) => i !== at && has(row, { prop: a.prop })))
  return { prop: (fresh ?? best).prop }
}

/** The photos that are dealt: those added in the tile, and only when there are none, the project's own. */
export const photosToDeal = (added: readonly string[], inProject: readonly string[]): readonly string[] => (added.length > 0 ? added : inProject)

/* ------------------------------------------------------------------ the videos */

/** So many seconds of a video from where its picture begins, in frames of the timeline. */
export const stretchOf = ({ from }: { asset: string; from: number }, fps: number, seconds: number): FilmStretch => ({
  fps, runs: [{ at: from, frames: Math.max(1, Math.min(Math.round(FILM_MOST.seconds * fps), Math.round(seconds * fps))) }]
})

/**
 * Every video gets where it begins, where nothing says it: where the last line
 * above that shows it ends, or 0, and so early that its poster does not run
 * past its end. One that begins so near its end, or past it, that a poster
 * would be one still picture begins earlier. The very same picks when nothing
 * of that is so. `secondsOfFile`: how long its pictures go on, null for what is
 * no video. `secondsOfLine` by the line's place in the list.
 */
export function withBegins(picks: readonly PosterPick[], secondsOfFile: (asset: string) => number | null, secondsOfLine: (at: number) => number): readonly PosterPick[] {
  const next = new Map<string, number>()
  let changed = false
  const all = picks.map((pick, at) => {
    if (!pick.pictures?.some((p) => 'asset' in p)) return pick
    let own = false
    const pictures = pick.pictures.map((picture): PosterPicture => {
      const long = 'asset' in picture ? secondsOfFile(picture.asset) : null
      if (!('asset' in picture) || long === null) return picture
      const lasts = secondsOfLine(at)
      const latest = Math.round(Math.max(0, long - (picture.from === undefined ? lasts : LEAST_SECONDS)) * 1000) / 1000
      const from = Math.min(latest, picture.from ?? Math.round((next.get(picture.asset) ?? 0) * 1000) / 1000)
      next.set(picture.asset, from + lasts)
      if (picture.from === from) return picture
      own = true
      return { asset: picture.asset, from }
    })
    if (own) changed = true
    return own ? { ...pick, pictures } : pick
  })
  return changed ? all : picks
}
