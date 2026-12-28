import { kindsOf, listsIn, numberIn, placeIn, SAID_PLACES } from './kinds'
import { bigOf } from './inputs'
import { designOf, LAYOUTS, type Layout } from './layouts'
import { offersFor, type PosterSetting } from './pick'
import { propsFor } from './pictures'
import type { BigWords, PosterPick, PosterPicture } from './types'
import { joinsOthers, plain, wordsOf } from './words'

/**
 * Which lines of a talk get a poster, which a label, and which nothing: by
 * plain rules and no AI, the same each time. A poster takes the speaker's face
 * away, so there is never more than one for three lines; a label only takes the
 * hair, and stands where a line has a word worth it.
 */
export type Gets = 'poster' | 'label' | 'nothing'

/** One line of the talk, for the choice: its words, and where it would stand, in seconds of the timeline. */
export interface TalkSpan {
  text: string
  /** Where the poster would begin, and where the next line does. */
  from: number
  to: number
  /** What a person chose, or an earlier Build: it stays. */
  gets?: Gets
  /** It begins a sentence, and it ends one (spoken.ts `wholeOf`). */
  opens: boolean
  ends: boolean
  /** The words the transcriber doubted, by their places in the line. */
  unsure?: ReadonlySet<number>
  /** The person chose something on it. */
  own?: boolean
  /** `Weighed.held`, as it was found before. */
  held?: boolean
}
export interface Weighed {
  gets: Gets
  /** It gets nothing for its words alone: were they heard clearly, it would have a poster or a label. */
  held?: true
  /** What the line weighs, and what of: for the table a test prints, never on screen. */
  weight: number
  why: string[]
}

/** Shorter than this a poster is a flash: `SHORTEST` of a typed line (times.ts). A label leaves the face where it is, and may be gone sooner. */
export const LEAST_POSTER = 1.5
export const LEAST_LABEL = 1.1
/** So much a poster that is too short is lent of the time on each side of it (talk.ts `talkTimes`): of a poster what that one can spare, of a line that shows nothing the first or the last word of it. */
export const LENDS = 0.3
/** What a line has to weigh for a poster, and it counts by what it weighs over that: a plain sentence, which weighs just this, gets one only where a long stretch would have none. */
const WORTH = 2
/** One line in so many, rounded up. */
const ONE_IN = 3
/** The posters of one talk, whatever its length (`MOST_POSTERS`, pick.ts). */
const MOST = 30
/** Posters and labels together: each is five files or six on ffmpeg's command line, and Windows ends that at 32,767 characters. */
export const MOST_BOTH = 40

/** A person says so when a line is the one to remember. */
const WEIGHTY =
  /\b(?:never|always|biggest|most important|the (?:truth|secret|problem|trick|point|lesson|whole lesson)|mistake|remember|nobody|everybody|everything|every (?:single )?(?:day|time|year)|the only|changed? everything|no excuses?|decides?|matters?|beats?|you always)\b|हमेशा|कभी नहीं|सबसे|గుర్తు|ఎప్పుడూ/iu
/** "If you ..., do ...": what the talk is for. */
const ADVICE = /^if you\b[^,]{8,},|\byou (?:have to|need to|should)\b/iu
/** "X is not Y", said of a thing and not of oneself. */
const NOT_THIS = /\b(?:is|are) (?:not|n't)\b|\b(?:isn't|aren't)\b|\bnot (?:two|three|four|five|\d|at|in|what|the)\b/iu
/** Said to whoever watches, before they do it wrong. */
const DO_NOT = /^(?:please,? )?(?:don['’]?t|do not|stop|avoid)\b/iu
/** Words of greeting and of leave: everybody says them, and a poster of one says nothing. */
const MANNERS =
  /\b(?:thank(?:s| you)(?: so much| very much)?(?: all| guys| everybody| everyone)?(?: for watching)?|welcome(?: back)?|hello|hey|hi|good (?:morning|evening)|see you|bye|like and subscribe|subscribe|okay so|so basically|let me (?:ask|tell|talk)|as i said|i'll say|quick correction|sorry|i mean|you know what i mean|that's (?:really )?(?:it|all)|(?:it|that|this) is (?:really )?all)\b|नमस्ते|धन्यवाद|शुक्रिया|నమస్తే|ధన్యవాద/iu
/** A line that begins or ends in the middle of something: what a cut of a long sentence leaves. */
const HANGS = new Set('a an the my your his her its our their to of in on at for from with and or but because if when that who how i we you he she they is are was were would could can will so take get make give put let has had be been not into than'.split(' '))
/** It stops on one of those, and without a mark. */
const breaksOff = (text: string): boolean => /[\p{L}\p{N}]$/u.test(text) && HANGS.has(plain(wordsOf(text).at(-1) ?? ''))
/** What the number is of: money, a share, or more than a handful. "One more", "two" and a year say little. */
const A_LARGE_ONE = /[₹$€£%]|\d[\d,.]*\s?(?:k|x|%)|\d{2,}/i
const SAID_NUMBER = /\b(?:hundred|thousand|million|lakhs?|crores?|percent|kilos?|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|eleven|twelve|fourteen|fifteen|eighteen))\b/i

/** What a poster of half a sentence costs. A label may be one, as a caption is. */
const PIECE = -3

/** What one line weighs by itself. */
export function weigh(text: string, place: { first: boolean; last: boolean; inList: boolean; /** It begins a sentence, and it ends one. */ opens: boolean; ends: boolean; seconds: number; /** Words that came without marks: nobody knows where a sentence ends. */ loose: boolean }): { weight: number; why: string[] } {
  const why: string[] = []
  let weight = 0
  const give = (by: number, what: string): void => {
    weight += by
    why.push(`${what} ${by > 0 ? '+' : ''}${by}`)
  }
  const words = wordsOf(text)
  const kinds = kindsOf(text)
  if (kinds.includes('number') && A_LARGE_ONE.test(words[numberIn(text)] ?? '')) give(4, 'number')
  else if (SAID_NUMBER.test(text)) give(3, 'number in words')
  else if (kinds.includes('number')) give(1, 'small number')
  if (kinds.includes('question')) give(3, 'question')
  if (kinds.includes('quote')) give(3, 'quote')
  if (kinds.includes('without')) give(3, 'without')
  if (kinds.includes('offer')) give(2, 'offer')
  if (kinds.includes('halves')) give(1, 'turn')
  if (NOT_THIS.test(text)) give(2, 'not this')
  if (WEIGHTY.test(text)) give(3, 'to remember')
  if (kinds.includes('ask')) give(1, 'ask')
  if (ADVICE.test(text)) give(3, 'advice')
  else if (DO_NOT.test(text)) give(2, 'do not')
  if (place.inList) give(4, 'list')
  if (place.first) give(3, 'opens')
  if (place.last) give(3, 'last')
  const big = bigSaid(text, {})
  if (big && propsFor(text, big).some((p) => p.sure && p.thing)) give(1, 'a thing')
  if (MANNERS.test(text)) give(place.last ? -1 : -5, 'manners')
  if (place.opens && place.ends) give(2, 'whole')
  else if (!place.inList && !place.loose) give(PIECE, 'a piece')
  if (breaksOff(text)) give(-3, 'ends in the middle')
  if (words.filter((w) => !joinsOthers(plain(w))).length < 2 && !place.last) give(-3, 'says little')
  if (words.length > 10) give(-1, 'long')
  if (place.seconds > 5) give(-2, 'slow')
  return { weight, why }
}

/** Whether a line has a word a label is worth: a number, a thing the app has a picture of, or what a person says to be remembered. */
function worthALabel(text: string): string | null {
  if (MANNERS.test(text)) return null
  const big = bigSaid(text, {})
  if (!big) return null
  if (kindsOf(text).includes('number') || SAID_NUMBER.test(text)) return 'number'
  const own = propsFor(text, big)[0]
  if (own?.sure && own.thing) return own.prop
  return WEIGHTY.test(text) && wordsOf(text).length <= 7 ? 'to remember' : null
}

/* ------------------------------------------------------------- words that were doubted */

/** The words of a line that say something and were doubted. "Of" for "off" is seen by nobody. */
const doubtedIn = (text: string, unsure: ReadonlySet<number>): number[] => (unsure.size === 0 ? [] : wordsOf(text).flatMap((word, i) => (unsure.has(i) && !joinsOthers(plain(word)) ? [i] : [])))
/** After one of these the thing itself still comes: "the big", "two", "I never", "go and tell". */
const WANTS_MORE = new Set('never always not no only another other every each more most less new old big small long short good bad best great better first last next same own whole full tell say see show send bring buy keep want need use'.split(' '))
/** "The heavy (battery)": before a word that was not heard, what follows one of these may only describe it. */
const BEGINS_A_THING = new Set('a an the my your his her its our their this that these those every each some any no'.split(' '))
const BEGINS_A_CLAUSE = new Set('until till when while because if unless before after since that who which where'.split(' '))
/** How many words at its front count the line: "Third,", "And ten,", "Step one,". */
const countsIn = (words: readonly string[]): number => (placeIn(words.join(' '), SAID_PLACES) > 0 ? [1, 2, 3].find((k) => placeIn(words.slice(0, k).join(' '), SAID_PLACES) > 0)! : 0)
/** Where a part of a sentence ends, and one that only leads up to another: "If you make it,". */
const CLAUSE = /[.,;:!?…।\u2013\u2014][”’"')]*$/u
const LEADS_UP = /^(?:if|when|while|because|since|although|unless|before|after|as|so|and|but|or|then)$/i
const MARKS = /[,;:\u2013\u2014-]{1,3}$/
/** No more words than these are left off a poster: the captions rest for its whole line, and what is left off nobody reads. "First LIGHT" stood for three seconds while ten more words were said. */
const MOST_LEFT = 3

/**
 * What 3dit puts of a line on a poster by itself: never a word the transcriber
 * doubted. Of a list the words before the first of them, as far as they say
 * something: "first light" of "first light of a Peter". Of another line what
 * is whole before it: "Eleven hundred photos" of "Eleven hundred photos, gone."
 * Null for a line that has nothing of the kind, or too much more to say: a
 * list's number alone is no poster.
 */
export function surelySaid(text: string, unsure: ReadonlySet<number>): string | null {
  if (unsure.size === 0) return text
  const words = wordsOf(text)
  const low = words.map(plain)
  const counts = countsIn(words)
  // The word that counts is no guess: it was known by the ones before and after it.
  const at = doubtedIn(text, unsure).find((i) => i >= counts)
  if (at === undefined) return text
  if (counts === 0) {
    const n = words.slice(0, at).findLastIndex((word) => CLAUSE.test(word)) + 1
    const says = low.slice(0, n).filter((word) => !joinsOthers(word)).length
    return says >= 2 && !LEADS_UP.test(low[0]) && words.length - n <= MOST_LEFT ? words.slice(0, n).join(' ').replace(MARKS, '') : null
  }
  // Nor what was only begun: "until the album is (printed)".
  const begun = low.slice(0, at).findLastIndex((word, i) => i >= counts && BEGINS_A_CLAUSE.has(word))
  let n = begun >= 0 ? begun : BEGINS_A_THING.has(low[at - 2]) && !joinsOthers(low[at - 1]) ? at - 2 : at
  while (n > counts && (joinsOthers(low[n - 1]) || HANGS.has(low[n - 1]) || WANTS_MORE.has(low[n - 1]) || /\d/.test(low[n - 1]) || NUMBER_WORD.test(low[n - 1]))) n--
  return n > counts && words.length - n <= MOST_LEFT ? words.slice(0, n).join(' ').replace(MARKS, '') : null
}

/** Whether 3dit may put a line on a poster or a label by itself, with what was doubted in it: a label has all its words. */
export const mayShow = (gets: Gets, text: string, unsure: ReadonlySet<number>): boolean => gets === 'nothing' || (gets === 'label' ? doubtedIn(text, unsure).length === 0 : surelySaid(text, unsure) !== null)

/**
 * What every line gets. Posters: the heaviest lines, no two one after the other
 * but in a list, and none so far from the next that a stretch of the talk has
 * none. Labels: of what is left, where the line has a word worth it, and not
 * on two lines running.
 *
 * A line with a doubted word gets none, but in a list, whose posters show what
 * was surely heard. Where that leaves less than half a film, for the microphone
 * was bad, the surely heard beginnings of other lines come in. And where there
 * is no film even so there is none until somebody has looked at the lines: a
 * poster of a word that was not said is worse than none. Those that get nothing
 * for that alone are told apart (`held`).
 */
export function getsOf(lines: readonly TalkSpan[]): Weighed[] {
  const budget = budgetOf(lines.length)
  const doubts = lines.map((l) => (l.unsure ? doubtedIn(l.text, l.unsure).length : 0))
  const whole = getsBy(lines, lines.map((l) => l.text), budget)
  if (doubts.every((n) => n === 0)) return whole
  const lists = listsIn(lines.map((l) => l.text), SAID_PLACES)
  const said = lines.map((l, i) => (doubts[i] === 0 ? l.text : surelySaid(l.text, l.unsure!)))
  const sure = said.map((words, i) => (doubts[i] === 0 || lists[i] >= 0 ? words : null))
  let got = getsBy(lines, sure, budget)
  if (2 * got.filter((w) => w.gets === 'poster').length < budget) got = getsBy(lines, said.map((words, i) => sure[i] ?? (words !== null && countsIn(wordsOf(words)) === 0 ? words : null)), budget)
  /** Nothing but its words is in its way: heard clearly it would have a poster or a label, or it is one of a list with others on posters. */
  const held = (i: number): boolean => sure[i] === null && (whole[i].gets !== 'nothing' || (lists[i] >= 0 && lists.some((at, k) => at === lists[i] && got[k].gets === 'poster')))
  return got.map((w, i) => (w.gets === 'nothing' && !lines[i].gets && held(i) ? { ...w, held: true } : w))
}
const budgetOf = (lines: number): number => Math.min(MOST, Math.max(1, Math.ceil(lines / ONE_IN)))

/**
 * What the lines get now that some of those that were held back for their words
 * (`held`) can be shown: what the rule gives them in a talk that was heard
 * clearly. Of a list each comes when it can, but no list begins with fewer than
 * half of its lines. Where all places are taken the nearest poster that stands
 * only in their stead gives way, and else nothing that is chosen changes.
 */
export function letBack(lines: readonly TalkSpan[]): { gets: Gets; held: boolean }[] {
  const lists = listsIn(lines.map((l) => l.text), SAID_PLACES)
  const now = lines.map((l) => ({ gets: l.gets ?? ('nothing' as Gets), held: l.held === true }))
  const [isPoster, isLabel] = (['poster', 'label'] as const).map((gets) => (i: number): boolean => now[i]?.gets === gets)
  const count = (is: (i: number) => boolean): number => now.filter((_, i) => is(i)).length
  /** The lines of its list, or it alone. */
  const family = (i: number): number[] => (lists[i] < 0 ? [i] : lists.flatMap((at, k) => (at === lists[i] ? [k] : [])))
  const can = lines.map((l, i) => mayShow(lists[i] < 0 ? 'label' : 'poster', l.text, l.unsure ?? new Set()))
  const comes = (i: number): boolean => now[i].held && can[i] && (family(i).some(isPoster) || 2 * family(i).filter((k) => !can[k]).length <= family(i).length)
  if (!lines.some((_, i) => comes(i))) return now

  const budget = budgetOf(lines.length)
  const whole = getsBy(lines.map((l) => (l.own ? l : { ...l, gets: undefined })), lines.map((l) => l.text), budget)
  /** With the places that are kept for those of a list that are still to come. */
  const taken = (): number => count(isPoster) + count((i) => now[i].held && family(i).some(isPoster))
  /** Those that would have none of this in a talk that was heard clearly, the nearest to a line first. */
  const inTheirStead = (gets: Gets, at = 0): number[] =>
    now.flatMap((one, i) => (one.gets === gets && lists[i] < 0 && whole[i].gets !== gets ? [i] : [])).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))
  const without = (i: number): void => {
    now[i] = { gets: 'nothing', held: false }
    if (whole[i].gets !== 'label') return
    const loose = inTheirStead('label', i)
    const beside = [i - 1, i + 1].filter(isLabel)
    if (!beside.every((k) => loose.includes(k))) return
    const go = beside.length > 0 ? beside : count(isLabel) < Math.min(count(isPoster), MOST_BOTH - count(isPoster)) ? [] : loose.slice(0, 1)
    for (const k of go) now[k].gets = 'nothing'
    if (count(isLabel) < Math.min(count(isPoster), MOST_BOTH - count(isPoster))) now[i].gets = 'label'
  }
  lines.forEach((_, i) => {
    if (!comes(i)) return
    const own = family(i).filter((k) => now[k].held || !family(i).some(isPoster))
    if (!family(i).some(isPoster) && (whole[i].gets !== 'poster' || taken() + own.length - inTheirStead('poster').length > budget)) return without(i)
    const come = own.filter((k) => can[k])
    for (const k of come) now[k] = { gets: 'poster', held: false }
    for (const k of inTheirStead('poster', i)) if (taken() > budget || come.includes(k - 1) || come.includes(k + 1)) without(k)
  })
  return now
}

/** `shows`: the words a line's poster would show, fewer than its own where some were doubted, or null for one that is not to have one by itself. */
function getsBy(lines: readonly TalkSpan[], shows: readonly (string | null)[], budget: number): Weighed[] {
  const n = lines.length
  if (n === 0) return []
  const lists = listsIn(lines.map((l) => l.text), SAID_PLACES)
  const seconds = lines.map((l) => l.to - l.from)
  const may = (i: number): boolean => shows[i] !== null || lines[i].gets !== undefined
  const whole = (i: number): boolean => may(i) && !breaksOff(shows[i] ?? lines[i].text)
  // The first line that is no greeting opens the talk, a whole one before a piece of one; the last of all closes it, or one just before it. None that breaks off: "and she says the wedding is" was the first thing a film showed.
  const opening = lines.flatMap((l, i) => (MANNERS.test(l.text) || seconds[i] < LEAST_POSTER ? [] : [i])).slice(0, 3).filter(whole)
  const first = opening.find((i) => lines[i].opens && lines[i].ends) ?? opening[0] ?? -1
  const last = lines.findLastIndex((l, i) => i > n - 4 && whole(i) && (i === n - 1 || (seconds[i] >= LEAST_POSTER && !MANNERS.test(l.text))))
  const again = saidAgain(lines.map((l) => l.text), may)
  const loose = lines.filter((l) => l.opens && l.ends).length < n / 8
  const out = lines.map((l, i): Weighed => ({ gets: 'nothing', ...weigh(shows[i] ?? l.text, { first: i === first, last: i === last, inList: lists[i] >= 0, opens: l.opens, ends: l.ends, seconds: seconds[i], loose }) }))

  const asked = lines.map((l) => l.gets === 'poster')
  const most = Math.max(budget, asked.filter(Boolean).length)
  const total = Math.max(1, lines[n - 1].to - lines[0].from)
  /** How far one poster is from the next where they are spread evenly. */
  const even = total / budget
  /** What a stretch without a poster costs, once it is twice that. */
  const bare = (from: number, to: number): number => 3 * Math.max(0, (to - from) / even - 2)

  /** The best chain of posters through all that `forced` names, and none that `never` does. */
  const chain = (forced: readonly boolean[], never: readonly boolean[]): { value: number; at: number[] } => {
    const can = lines.map((l, i) => forced[i] || (l.gets === undefined && shows[i] !== null && !never[i] && out[i].weight >= WORTH && (seconds[i] >= LEAST_POSTER || i === n - 1)))
    // What a talk is for is often the line before "thank you", and the two of them close it together.
    const leaves = last === n - 1 && MANNERS.test(lines[last].text)
    const besides = (a: number, b: number): boolean => b - a > 1 || (forced[a] && forced[b]) || asked[a] || asked[b] || (b === last && leaves)
    const must = [0]
    for (let i = 0; i < n; i++) must.push(must[i] + (forced[i] ? 1 : 0))
    let row = lines.map((l, i) => (can[i] && must[i] === 0 ? out[i].weight - WORTH - bare(lines[0].from, l.from) : -Infinity))
    const came: Int32Array[] = []
    let best = { value: -Infinity, k: -1, at: -1 }
    for (let k = 0; k < most; k++) {
      row.forEach((v, i) => {
        if (v === -Infinity || must[n] !== must[i + 1]) return
        const value = v - bare(lines[i].to, lines[n - 1].to)
        if (value > best.value + 1e-9) best = { value, k, at: i }
      })
      if (k === most - 1) break
      const from = new Int32Array(n).fill(-1)
      const next = new Array<number>(n).fill(-Infinity)
      for (let i = 0; i < n; i++) {
        if (!can[i]) continue
        for (let j = i - 1; j >= 0; j--) {
          // None that has to be there is passed over.
          if (must[i] !== must[j + 1]) break
          if (row[j] === -Infinity || !besides(j, i)) continue
          const value = row[j] + out[i].weight - WORTH - bare(lines[j].to, lines[i].from)
          if (value > next[i] + 1e-9) [next[i], from[i]] = [value, j]
        }
      }
      came.push(from)
      row = next
    }
    const at: number[] = []
    for (let [k, i] = [best.k, best.at]; i >= 0; i = k > 0 ? came[--k][i] : -1) at.push(i)
    return { value: best.value, at }
  }
  // "First", "second" and "third" get their posters all together or not at all: one of three is a mistake to whoever watches. But for those that were not heard clearly, while they are not the more of them: the list is weighed with them and they keep their places, for when they are put right, and the captions say them.
  // The film opens and closes on a poster, where there are three and more of them.
  const ends = budget >= 3 && asked.filter(Boolean).length < budget - 1 ? [first, last].filter((i) => i >= 0) : []
  let [forced, never] = [asked.map((is, i) => is || (ends.includes(i) && lines[i].gets === undefined)), again.map((is, i) => is && !ends.includes(i))]
  for (const head of new Set(lists.filter((at) => at >= 0))) {
    const own = lists.map((at) => at === head)
    /** What it could be lent, where the lines beside it are as they would be with the whole list on posters. */
    const lent = (i: number): number => (own[i + 1] || i === n - 1 ? 0 : LENDS) + (i === 0 ? 0 : own[i - 1] ? Math.max(0, Math.min(LENDS, seconds[i - 1] - LEAST_POSTER)) : LENDS)
    const free = 2 * own.filter((is, i) => is && shows[i] === null).length <= own.filter(Boolean).length && own.every((is, i) => !is || (lines[i].gets === undefined && seconds[i] + lent(i) >= LEAST_POSTER))
    const without = never.map((no, i) => no || own[i])
    // Where there is no room for a list and both ends, the list has it: the ends stand on their own weight.
    const all = [forced, asked].map((is) => is.map((it, i) => it || own[i])).find((is) => is.filter(Boolean).length <= most)
    if (free && all && chain(all, never).value > chain(forced, without).value) forced = all
    else never = without
  }
  const best = chain(forced, never)
  if (best.at.length > 0) for (const i of best.at) out[i].gets = shows[i] === null ? 'nothing' : 'poster'
  else {
    // Nothing weighs enough: the heaviest line it is, and of two the longer one, for one there has to be. None that would flash with all it could be lent.
    const lent = (i: number): number => (i > 0 ? LENDS : 0) + (i < n - 1 ? LENDS : 0)
    const free = lines.flatMap((l, i) => (l.gets === undefined && shows[i] !== null && seconds[i] + lent(i) >= LEAST_POSTER ? [i] : []))
    // One of a list only where there is nothing else.
    const open = free.some((i) => lists[i] < 0) ? free.filter((i) => lists[i] < 0) : free
    if (open.length > 0) out[open.reduce((a, b) => (out[b].weight > out[a].weight || (out[b].weight === out[a].weight && seconds[b] > seconds[a]) ? b : a))].gets = 'poster'
  }

  lines.forEach((l, i) => {
    if (l.gets) out[i].gets = l.gets
  })
  const fit: { i: number; worth: string }[] = []
  lines.forEach((l, i) => {
    // Nor is a list half labels, "Seven" and "Nine" of ten.
    if (l.gets || shows[i] !== l.text || again[i] || lists[i] >= 0 || out[i].gets === 'poster' || out[i - 1]?.gets === 'label' || fit.at(-1)?.i === i - 1 || seconds[i] < LEAST_LABEL) return
    // A poster beside it that is too short is lent its time.
    if ([i - 1, i + 1].some((k) => out[k]?.gets === 'poster' && seconds[k] < LEAST_POSTER)) return
    const own = out[i].weight - (out[i].why.includes(`a piece ${PIECE}`) ? PIECE : 0)
    const worth = own > 0 ? worthALabel(l.text) : null
    if (worth) fit.push({ i, worth })
  })
  // More than there is room for, or than there are posters: some of them all along the talk, and not its first ones.
  const [placed, posters] = [out.filter((w) => w.gets !== 'nothing').length, out.filter((w) => w.gets === 'poster').length]
  const room = Math.max(0, Math.min(posters, MOST_BOTH - placed))
  fit.forEach(({ i, worth }, k) => {
    if (fit.length > room && Math.floor((k * room) / fit.length) === Math.floor(((k + 1) * room) / fit.length)) return
    out[i] = { ...out[i], gets: 'label', why: [...out[i].why, `label: ${worth}`] }
  })
  return out
}

/** So much alike, and it is the same line said again. */
const ALIKE = 0.6
const NOT = /^(?:not|no|never|nobody|nothing|without|\p{L}+n['’]?t)$/iu
/** Lines that say what an earlier one said, and those that were broken off and begun again in the next: shown once is enough. `counts`: the earlier ones that can be shown; one that was misheard and said again is not said twice. */
export function saidAgain(lines: readonly string[], counts: (i: number) => boolean = () => true): boolean[] {
  const words = lines.map((l) => wordsOf(l).map(plain).filter(Boolean))
  const sets = words.map((w) => new Set(w))
  const denies = words.map((w) => w.some((word) => NOT.test(word)))
  /** The amounts of a line, and the beginnings of its other words: "cost" and "costs" are one. */
  const amounts = lines.map((l) => new Set(wordsOf(l).filter((w) => A_LARGE_ONE.test(w)).map(plain)))
  const stems = words.map((w) => new Set(w.filter((word) => word.length >= 4 && !/\d/.test(word)).map((word) => word.slice(0, 4))))
  const shares = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => [...a].some((v) => b.has(v))
  return words.map((own, i) => {
    if (own.length < 3) return false
    const next = words[i + 1]
    if (next && own[0] === next[0] && own[1] === next[1] && !/[.?!।…]["”’']?$/.test(lines[i])) return true
    // Only its near past: a talk of an hour is not read a thousand times over.
    const near = Math.max(0, i - 200)
    // "More is better" and "More is not better" are the two sides of the talk. An amount said of the same thing again is the same line, however it was heard the second time.
    // Two amounts are two lines, whatever else is alike.
    const other = (k: number): boolean => amounts[k].size > 0 && amounts[i].size > 0 && !shares(amounts[i], amounts[k])
    return sets.slice(near, i).some((had, k) => counts(near + k) && denies[near + k] === denies[i] && !other(near + k) && ((had.size > 2 && [...sets[i]].filter((w) => had.has(w)).length >= ALIKE * Math.max(had.size, sets[i].size)) || (shares(amounts[i], amounts[near + k]) && shares(stems[i], stems[near + k]))))
  })
}

/** Words a number is said in: "twelve hundred", "fifty percent", "a hundred and twenty". */
const NUMBER_WORD = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|lakhs?|crores?|percent|half|\d[\d.,]*)$/i
/** After these an "and" goes on with the number. */
const ROUND = /^(?:hundred|thousand|million|lakhs?|crores?)$/i
/** The words of a said line that are set big: the pick's, and else a number in words whole, for "HUNDRED" alone is another number. */
export function bigSaid(text: string, pick: Pick<PosterPick, 'big'>, unsure?: ReadonlySet<number>): BigWords | null {
  if (pick.big) return bigOf(text, pick)
  const by = byRule(text, pick)
  if (!by || !isUnsure(by, unsure)) return by
  // Read again with "a" in the place of each word that was doubted: a word that says something is the big one, or it stays as it was. Of a number with a doubt in it none is left, for "hundred" of "three hundred" is a wrong one for sure.
  const out = (i: number): boolean => unsure!.has(i) || (by.count > 1 && i >= by.from && i < by.from + by.count)
  const other = byRule(wordsOf(text).map((w, i) => (out(i) ? 'a' : w)).join(' '), pick)
  return other && !isUnsure(other, unsure) && !joinsOthers(plain(wordsOf(text)[other.from])) ? other : by
}
const isUnsure = (big: BigWords, unsure?: ReadonlySet<number>): boolean => !!unsure && [big.from, big.from + big.count - 1].some((i) => unsure.has(i))
function byRule(text: string, pick: Pick<PosterPick, 'big'>): BigWords | null {
  const words = wordsOf(text).map(plain)
  // "THANK" over a small "you." is what no person would set.
  if (words.length <= 4 && /^thank$/i.test(words[0]) && /^you$/i.test(words[1] ?? '')) return { from: 0, count: 2 }
  let several: BigWords | null = null
  let one: BigWords | null = null
  const long = new Set<number>()
  for (let i = 0; i < words.length; i++) {
    if (!NUMBER_WORD.test(words[i])) continue
    let to = i
    for (;;) {
      if (NUMBER_WORD.test(words[to + 1] ?? '')) to++
      else if (/^and$/i.test(words[to + 1] ?? '') && ROUND.test(words[to]) && NUMBER_WORD.test(words[to + 2] ?? '')) to += 2
      else break
    }
    const count = to - i + 1
    // Three words are the most that are set big, and three of "a hundred and forty thousand" are another number.
    if (count > 3) for (let k = i; k <= to; k++) long.add(k)
    else if (count > 1 && count > (several?.count ?? 0)) several = { from: i, count: count as BigWords['count'] }
    // One word of it goes with what it counts: "eighteen kilos".
    else if (count === 1 && !one && SAID_NUMBER.test(words[i])) one = { from: i, count: words[i + 1] && !joinsOthers(words[i + 1]) && /[\p{L}\p{N}]$/u.test(wordsOf(text)[i]) ? 2 : 1 }
    i = to
  }
  /** Read with "a" in the place of these words. */
  const without = (out: (i: number) => boolean): string => wordsOf(text).map((w, i) => (out(i) ? 'a' : w)).join(' ')
  const by = several ?? one ?? bigOf(without((i) => long.has(i)), pick)
  // "First light" is the first thing, and what it is: the word that counts stands small before the other.
  const counts = by && by.count > 1 ? countsIn(wordsOf(text)) : 0
  if (by && by.from < counts && by.from + by.count > counts) return { from: counts, count: (by.from + by.count - counts) as BigWords['count'] }
  if (!by || by.count > 1) return by
  // "Every battery you own": the thing is what is remembered, and 3dit has its picture.
  if (/^(?:i|you|we|they|he|she)$/.test(words[by.from - 1] ?? '') && propsFor(words[by.from - 2] ?? '', { from: 0, count: 1 }).some((p) => p.sure && p.thing)) return { from: by.from - 2, count: 1 }
  const but = without((i) => i === by.from || long.has(i))
  // "Second, I carry one": it counts nothing there, and a poster of "ONE." says nothing. Nor does "THIRD" of a list, where the others have what is to be done.
  const idle = (by.from === words.length - 1 && /^ones?$/i.test(words[by.from])) || (placeIn(text, SAID_PLACES) > 0 && placeIn(but, SAID_PLACES) === 0)
  const other = idle ? bigOf(but, pick) : null
  return other && !joinsOthers(plain(wordsOf(but)[other.from])) ? other : by
}

/* ------------------------------------------------------------- who is on which poster */

/** The one of its list with the person: the first, or the last where that closes the talk. */
const theirsIn = (lists: readonly number[], at: number): number => (lists[lists.length - 1] === lists[at] ? lists.length - 1 : lists[at])
const fitsIn = (line: string, pick: PosterPick, pictures: PosterPicture[], setting: PosterSetting, ok: (layout: Layout) => boolean): boolean =>
  offersFor(line, { ...pick, pictures }, setting).some((o) => o.ok && ok(LAYOUTS.find((l) => l.id === o.layout)!))
/** A design made for its words (a number, a question), with nobody on it. */
const strongIn = (line: string, pick: PosterPick, setting: PosterSetting): boolean => {
  const kinds = kindsOf(line)
  return kinds.length > 0 && fitsIn(line, pick, [], setting, (l) => l.pictures === 0 && [...(l.kinds ?? []), ...(l.suits ?? [])].some((kind) => kinds.includes(kind)))
}

/** Which lines need nobody to be looked for: what they show is chosen already, or is not the person whoever is found (`withPerson`). They need not wait for the video, and nor does whoever watches the page. */
export function needNobody(lines: readonly string[], picks: readonly PosterPick[], setting: PosterSetting): boolean[] {
  const lists = listsIn(lines, SAID_PLACES)
  return picks.map((pick, at) => {
    if (pick.pictures || (pick.design && designOf(pick.design)?.layout.pictures === 0)) return true
    if (lists[at] >= 0) return at !== theirsIn(lists, at)
    return at > 0 && at < lines.length - 1 && strongIn(lines[at], pick, setting)
  })
}

/**
 * The person themselves on the posters of their talk. The first and the last
 * are always them; a line with a design made for its words (a number, a
 * question) keeps that; after a poster with them a line that names a thing 3dit
 * has a picture of shows the thing; and every other line is them again. Of a
 * list, whose posters stand one after the other, one shows them, for else they
 * are the same picture in the same place three times; the others are one family
 * (`fillPicks`). `me`: the video while that line is said, or null where nothing
 * of it can be shown. `until`: the line nobody has looked at yet, and from there
 * on nothing is chosen, for it goes by the ones before. What is chosen already
 * stays.
 */
export function withPerson(lines: readonly string[], picks: readonly PosterPick[], me: (at: number) => PosterPicture | null, setting: PosterSetting, until = lines.length): readonly PosterPick[] {
  let before = false
  const lists = listsIn(lines, SAID_PLACES)
  const nobody = needNobody(lines, picks, setting)
  const next = picks.map((pick, at): PosterPick => {
    if (at >= until) return pick
    if (nobody[at]) {
      before = pick.pictures?.some((p) => 'asset' in p) ?? false
      return pick
    }
    const [line, own] = [lines[at], me(at)]
    const big = pick.big ?? bigOf(line, pick)
    const strong = strongIn(line, pick, setting)
    const thing = big && propsFor(line, big).find((p) => p.sure && p.thing)
    if (own && fitsIn(line, pick, [own], setting, (l) => l.pictures === 1) && (at === 0 || at === lines.length - 1 || lists[at] >= 0 || (!strong && !(before && thing)))) {
      before = true
      return { ...pick, pictures: [own] }
    }
    before = false
    return strong || !thing ? pick : { ...pick, pictures: [{ prop: thing.prop }] }
  })
  return next.every((pick, i) => pick === picks[i]) ? picks : next
}
