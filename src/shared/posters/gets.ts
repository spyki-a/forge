import { kindsOf, listsIn, numberIn } from './kinds'
import { bigOf } from './inputs'
import { propsFor } from './pictures'
import type { BigWords, PosterPick } from './types'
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
}
export interface Weighed {
  gets: Gets
  /** What the line weighs, and what of: for the table a test prints, never on screen. */
  weight: number
  why: string[]
}

/** Shorter than this a poster is a flash: `SHORTEST` of a typed line (times.ts). One of a list is known by the last. A label leaves the face where it is, and may be gone sooner. */
export const LEAST_POSTER = 1.5
export const LEAST_LABEL = 1.1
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
/** Words of greeting and of leave: everybody says them, and a poster of one says nothing. */
const MANNERS =
  /\b(?:thank(?:s| you)(?: so much| very much)?(?: all| guys| everybody| everyone)?(?: for watching)?|welcome(?: back)?|hello|hey|hi|good (?:morning|evening)|see you|bye|like and subscribe|subscribe|okay so|so basically|let me (?:ask|tell|talk)|as i said|i'll say|quick correction|sorry|i mean|you know what i mean|that's it|it is all|that is all|that's all)\b|नमस्ते|धन्यवाद|शुक्रिया|నమస్తే|ధన్యవాద/iu
/** A line that begins or ends in the middle of something: what a cut of a long sentence leaves. */
const HANGS = new Set('a an the my your his her its our their to of in on at for from with and or but because if when that who how i we you he she they is are was were would could can will so'.split(' '))
/** What the number is of: money, a share, or more than a handful. "One more", "two" and a year say little. */
const A_LARGE_ONE = /[₹$€£%]|\d[\d,.]*\s?(?:k|x|%)|\d{2,}/i
const SAID_NUMBER = /\b(?:hundred|thousand|million|lakhs?|crores?|percent|kilos?|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|eleven|twelve|fourteen|fifteen|eighteen))\b/i

/** What a poster of half a sentence costs. A label may be one, as a caption is. */
const PIECE = -3

/** What one line weighs by itself. */
export function weigh(text: string, place: { first: boolean; last: boolean; inList: boolean; /** It begins a sentence, and it ends one. */ opens: boolean; ends: boolean; seconds: number; /** Words that came without marks: nobody knows where a sentence ends. */ loose: boolean; unsure?: ReadonlySet<number> }): { weight: number; why: string[] } {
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
  if (ADVICE.test(text)) give(2, 'advice')
  if (place.inList) give(4, 'list')
  if (place.first) give(3, 'opens')
  if (place.last) give(3, 'last')
  const big = bigSaid(text, {}, place.unsure)
  if (big && propsFor(text, big).some((p) => p.sure && p.thing)) give(1, 'a thing')
  if (big && isUnsure(big, place.unsure)) give(-4, 'misheard')
  if (MANNERS.test(text)) give(place.last ? -1 : -5, 'manners')
  const tail = plain(words[words.length - 1] ?? '')
  if (place.opens && place.ends) give(2, 'whole')
  else if (!place.inList && !place.loose) give(PIECE, 'a piece')
  if (HANGS.has(tail) && /[\p{L}\p{N}]$/u.test(text)) give(-3, 'ends in the middle')
  if (words.filter((w) => !joinsOthers(plain(w))).length < 2 && !place.last) give(-3, 'says little')
  if (words.length > 10) give(-1, 'long')
  if (place.seconds > 5) give(-2, 'slow')
  return { weight, why }
}

/** Whether a line has a word a label is worth: a number, a thing the app has a picture of, or what a person says to be remembered. */
function worthALabel(text: string, unsure?: ReadonlySet<number>): string | null {
  if (MANNERS.test(text)) return null
  const big = bigSaid(text, {}, unsure)
  if (!big || isUnsure(big, unsure)) return null
  if (kindsOf(text).includes('number') || SAID_NUMBER.test(text)) return 'number'
  const own = propsFor(text, big)[0]
  if (own?.sure && own.thing) return own.prop
  return WEIGHTY.test(text) && wordsOf(text).length <= 7 ? 'to remember' : null
}

/**
 * What every line gets. Posters: the heaviest lines, no two one after the other
 * but in a list, and none so far from the next that a stretch of the talk has
 * none. Labels: of what is left, where the line has a word worth it, and not
 * on two lines running.
 */
export function getsOf(lines: readonly TalkSpan[]): Weighed[] {
  const n = lines.length
  if (n === 0) return []
  const lists = listsIn(lines.map((l) => l.text))
  const seconds = lines.map((l) => l.to - l.from)
  // The first line that is no greeting opens the talk, a whole one before a piece of one; the last that is long enough to be seen closes it.
  const opening = lines.flatMap((l, i) => (MANNERS.test(l.text) || seconds[i] < LEAST_POSTER ? [] : [i])).slice(0, 3)
  const first = opening.find((i) => lines[i].opens && lines[i].ends) ?? opening[0] ?? 0
  const last = Math.max(0, lines.findLastIndex((_, i) => seconds[i] >= LEAST_POSTER || i === n - 1))
  const again = saidAgain(lines.map((l) => l.text))
  const loose = lines.filter((l) => l.opens && l.ends).length < n / 8
  const out = lines.map((l, i): Weighed => ({ gets: 'nothing', ...weigh(l.text, { first: i === first, last: i === last, inList: lists[i] >= 0, opens: l.opens, ends: l.ends, seconds: seconds[i], loose, unsure: l.unsure }) }))

  const budget = Math.min(MOST, Math.max(1, Math.ceil(n / ONE_IN)))
  const asked = lines.map((l) => l.gets === 'poster')
  const most = Math.max(budget, asked.filter(Boolean).length)
  const total = Math.max(1, lines[n - 1].to - lines[0].from)
  /** How far one poster is from the next where they are spread evenly. */
  const even = total / budget
  /** What a stretch without a poster costs, once it is twice that. */
  const bare = (from: number, to: number): number => 3 * Math.max(0, (to - from) / even - 2)

  /** The best chain of posters through all that `forced` names, and none that `never` does. */
  const chain = (forced: readonly boolean[], never: readonly boolean[]): { value: number; at: number[] } => {
    const may = lines.map((l, i) => forced[i] || (l.gets === undefined && !never[i] && out[i].weight >= WORTH && (seconds[i] >= LEAST_POSTER || i === n - 1)))
    const besides = (a: number, b: number): boolean => b - a > 1 || (forced[a] && forced[b]) || asked[a] || asked[b]
    const must = [0]
    for (let i = 0; i < n; i++) must.push(must[i] + (forced[i] ? 1 : 0))
    let row = lines.map((l, i) => (may[i] && must[i] === 0 ? out[i].weight - WORTH - bare(lines[0].from, l.from) : -Infinity))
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
        if (!may[i]) continue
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
  // "First", "second" and "third" get their posters all together or not at all: one of three is a mistake to whoever watches.
  // The film opens and closes on a poster, where there are three and more of them.
  const ends = budget >= 3 && asked.filter(Boolean).length < budget - 1 ? [first, last] : []
  let [forced, never] = [asked.map((is, i) => is || (ends.includes(i) && lines[i].gets === undefined)), again.map((is, i) => is && !ends.includes(i))]
  for (const head of new Set(lists.filter((at) => at >= 0))) {
    const own = lists.map((at) => at === head)
    const free = own.every((is, i) => !is || (lines[i].gets === undefined && seconds[i] >= LEAST_LABEL))
    const without = never.map((no, i) => no || own[i])
    // Where there is no room for a list and both ends, the list has it: the ends stand on their own weight.
    const all = [forced, asked].map((is) => is.map((it, i) => it || own[i])).find((is) => is.filter(Boolean).length <= most)
    if (free && all && chain(all, never).value > chain(forced, without).value) forced = all
    else never = without
  }
  const best = chain(forced, never)
  if (best.at.length > 0) for (const i of best.at) out[i].gets = 'poster'
  else {
    // Nothing weighs enough: the heaviest line it is, and of two the longer one, for one there has to be.
    const open = lines.flatMap((l, i) => (l.gets === undefined ? [i] : []))
    if (open.length > 0) out[open.reduce((a, b) => (out[b].weight > out[a].weight || (out[b].weight === out[a].weight && seconds[b] > seconds[a]) ? b : a))].gets = 'poster'
  }

  lines.forEach((l, i) => {
    if (l.gets) out[i].gets = l.gets
  })
  const fit: { i: number; worth: string }[] = []
  lines.forEach((l, i) => {
    if (l.gets || again[i] || out[i].gets === 'poster' || out[i - 1]?.gets === 'label' || fit.at(-1)?.i === i - 1 || seconds[i] < LEAST_LABEL) return
    const own = out[i].weight - (out[i].why.includes(`a piece ${PIECE}`) ? PIECE : 0)
    const worth = own > 0 ? worthALabel(l.text, l.unsure) : null
    if (worth) fit.push({ i, worth })
  })
  // More than there is room for: some of them all along the talk, and not its first ones.
  const room = Math.max(0, Math.min(budget, MOST_BOTH - out.filter((w) => w.gets !== 'nothing').length))
  fit.forEach(({ i, worth }, k) => {
    if (fit.length > room && Math.floor((k * room) / fit.length) === Math.floor(((k + 1) * room) / fit.length)) return
    out[i] = { ...out[i], gets: 'label', why: [...out[i].why, `label: ${worth}`] }
  })
  return out
}

/** So much alike, and it is the same line said again. */
const ALIKE = 0.6
/** Lines that say what an earlier one said, and those that were broken off and begun again in the next: shown once is enough. */
export function saidAgain(lines: readonly string[]): boolean[] {
  const words = lines.map((l) => wordsOf(l).map(plain).filter(Boolean))
  const sets = words.map((w) => new Set(w))
  return words.map((own, i) => {
    if (own.length < 3) return false
    const next = words[i + 1]
    if (next && own[0] === next[0] && own[1] === next[1] && !/[.?!।…]["”’']?$/.test(lines[i])) return true
    // Only its near past: a talk of an hour is not read a thousand times over.
    return sets.slice(Math.max(0, i - 200), i).some((had) => had.size > 2 && [...sets[i]].filter((w) => had.has(w)).length >= ALIKE * Math.max(had.size, sets[i].size))
  })
}

/** Words a number is said in: "twelve hundred", "fifty percent", "a hundred and twenty". */
const NUMBER_WORD = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|lakhs?|crores?|percent|half|\d[\d.,]*)$/i
/** The words of a said line that are set big: the pick's, and else a number in words whole, for "HUNDRED" alone is another number. */
export function bigSaid(text: string, pick: Pick<PosterPick, 'big'>, unsure?: ReadonlySet<number>): BigWords | null {
  if (pick.big) return bigOf(text, pick)
  const by = byRule(text, pick)
  if (!by || !isUnsure(by, unsure)) return by
  // Read again with "a" in the place of each word that was doubted: a word that says something is the big one, or it stays as it was.
  const other = byRule(wordsOf(text).map((w, i) => (unsure!.has(i) ? 'a' : w)).join(' '), pick)
  return other && !isUnsure(other, unsure) && !joinsOthers(plain(wordsOf(text)[other.from])) ? other : by
}
const isUnsure = (big: BigWords, unsure?: ReadonlySet<number>): boolean => !!unsure && [big.from, big.from + big.count - 1].some((i) => unsure.has(i))
function byRule(text: string, pick: Pick<PosterPick, 'big'>): BigWords | null {
  const words = wordsOf(text).map(plain)
  let best: BigWords | null = null
  for (let i = 0; i < words.length; i++) {
    if (!NUMBER_WORD.test(words[i])) continue
    let to = i
    while (to + 1 < words.length && to - i < 2 && NUMBER_WORD.test(words[to + 1])) to++
    if (to > i && (!best || to - i + 1 > best.count)) best = { from: i, count: (to - i + 1) as BigWords['count'] }
    i = to
  }
  return best ?? bigOf(text, pick)
}
