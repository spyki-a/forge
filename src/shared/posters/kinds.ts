import type { BigWords } from './types'
import { bigWord, plain, wordsOf } from './words'

/**
 * What a line says, by plain rules and no AI: a question, a quote, something
 * done without, an offer, something to do now, a number, a turn in the middle. Some layouts are
 * drawn for one kind and are offered for no other (`Layout.kind`).
 *
 * On a real talk (2026-12-26) three of these read wrong, and are mended here:
 * "First, charge your battery" was taken for a turn, "40% of you come back?"
 * and "15% of the day" for an offer.
 */
export type LineKind = 'question' | 'quote' | 'without' | 'offer' | 'ask' | 'number' | 'halves'

/** A line past this is no poster, and the patterns below are not run over it: some of them begin again at every digit. */
const MOST_CHARS = 240

/** 40  50%  ₹999  4.9  7:30  10x  2nd */
const NUMBER = /^[₹$€£+-]?\d[\d.,:/]*(?:%|x|k|K|M|\+|st|nd|rd|th|am|pm)?[.,!?]*$/
/** "1." and "2)" at the front of a line count it. */
const COUNTS_THE_LINE = /^\(?\d{1,2}[.)]$/
const WITHOUT = /^(?:no|zero|without|बिना|వద్దు)$/i
/** "No one", "no matter", "no 5": not a thing done without. */
const NOT_A_THING = /^(?:one|matter|wonder|doubt|longer|sooner|more|less|better|\d.*)$/i
const OFFER = /%\s+off\b|[₹$€£]?\d\s+off\b|\bsale\b|\bhalf price\b|\d\s?%(?!\s+of\b)|\bsave\s+[₹$€£]?\d|मुफ़?्त|छूट|ఉచితం|తగ్గింపు/iu
const set = (words: string): ReadonlySet<string> => new Set(words.split(/\s+/))
/** "I am free on Monday", "Set yourself free", "Stress free weddings": nothing is given away. */
const NOT_GIVEN = set(`am is are was were be been being feel set run born break so finally not me you him her us them myself yourself himself herself ourselves yourselves themselves
 stress sugar gluten hassle duty dairy fat pain worry care cruelty plastic smoke risk debt ad error`)
/** "Free from worry", "free spirits". */
const NO_GIFT = set('from as to of and spirit spirits range will world time hand')
/** What is given away: "Your free trial". */
const GIVEN = set(`delivery shipping trial parking entry consultation session class lesson workshop call quote sample samples gift gifts album albums print prints guide ebook template templates
 download coffee tea dessert drink drinks meal cake wifi pickup returns installation repair repairs month week tickets seats photo photos video videos reel reels`)
/** "Get it free with every booking". */
const GOES_ON = set('with for when till until on today tonight this if')
/** "Offer ends Sunday", "Special offer"; and in "Offer her a chair" it is no thing. */
const OFFER_IS = set('ends end valid closes starts till until')
const BEFORE_OFFER = set('special limited best big biggest this our the an launch festival festive opening time new last wedding')
/** Words an offer has room for beside its star. */
const OFFER_WORDS = 7
/** A line that asks for something to be done, now: what a button says. */
const ASKS = /^(?:please\s+)?(?:book|order|buy|call|comment|dm|download|follow|get|join|reserve|save|send|share|shop|sign up|start|subscribe|swipe|tap|text|try|visit|whatsapp|write|बुक|कॉल|ख़रीदें|खरीदें|देखें|సంప్రదించండి|బుక్)(?=\s|$)/iu
/** "Shop is closed today", "Book lovers welcome": the thing, and nobody is asked for anything. */
const NOT_ASKED = set('is are was were has had will opens closes lover lovers club clubs hours owner owners keeper keepers assistant front window cover covers')
const TURNS = /^(?:but|or|not|then|than|beats|vs\.?|yet|so|लेकिन|या|కానీ|లేదా)$/i
/** "I do not charge" has no two halves: "I DO" stood there as large as the rest. */
const HOLDS_NOT = /^(?:do|does|did|will|would|can|could|should|must|may|might|if|or|why)$/i
/** Words said before the line begins: the comma after one is no turn. */
const OPENS = new Set(
  'first firstly second secondly third thirdly fourth fifth next then finally last lastly now okay ok so well today tomorrow yes hey hi hello look listen see और अब आज पहले ఇప్పుడు ఈరోజు ముందు'.split(' ')
)
/** Each half is set large, in two rows at most. */
const HALF_WORDS = 6

/** The number among the line's big words, from 0; -1 for none. So the number a poster is made of is the one the row shows as big. */
export function numberIn(line: string, big = line.length > MOST_CHARS ? null : bigWord(line)): number {
  if (line.length > MOST_CHARS || !big) return -1
  const at = wordsOf(line).slice(big.from, big.from + big.count).findIndex((w, i) => NUMBER.test(w) && !(big.from + i === 0 && COUNTS_THE_LINE.test(w)))
  return at < 0 ? -1 : big.from + at
}

/** Where the line's second half begins, from 0: after a stop or a comma inside it, else before "but" and its like; the turn nearest the middle. -1 for none. */
export function turnIn(line: string): number {
  if (line.length > MOST_CHARS) return -1
  const words = wordsOf(line)
  const n = words.length
  let [at, least] = [-1, Infinity]
  for (let i = 1; i < n; i++) {
    if (i > HALF_WORDS || n - i > HALF_WORDS) continue
    const stop = /[.,;:!?।–—-]$/.test(words[i - 1]) && !(i === 1 && OPENS.has(plain(words[0])))
    if (!stop && (!TURNS.test(words[i]) || (/^not$/i.test(words[i]) && HOLDS_NOT.test(words[i - 1])))) continue
    // a stop anywhere wins over a joining word
    const far = Math.abs(i - n / 2) + (stop ? 0 : n)
    if (far < least) [at, least] = [i, far]
  }
  return at
}

/** What the line does without, "monthly fee" in "No monthly fee": up to three words, and no further than the next small word. Null for a line that is no such thing. */
export function withoutIn(line: string): BigWords | null {
  if (line.length > MOST_CHARS) return null
  const words = wordsOf(line)
  const n = words.length
  if (n < 2 || n > 8 || !WITHOUT.test(words[0]) || NOT_A_THING.test(plain(words[1])) || /[.!?।,;:]\s/.test(line.trim())) return null
  let count = 1
  while (count < 3 && 1 + count < n && !ENDS_A_THING.has(plain(words[1 + count]))) count++
  return { from: 1, count: count as BigWords['count'] }
}
const ENDS_A_THING = new Set(
  'a an the this that these those in on at for from with to of by till until and or but is are was were ever at all here there now today needed required anymore again just only after before when while because if you we i it'.split(' ')
)

/** The mark the sign shows: a question's own, or the one a quote opens with. A line that opens with an apostrophe ("'90s kids") is a quote only when it closes. */
export function signOf(line: string): '?' | '“' | null {
  const text = line.trim()
  if (/\?["”’']?$/.test(text)) return '?'
  if (/^["“‘]/.test(text) || (/^'/.test(text) && /'[.!?]?$/.test(text) && text.length > 1)) return '“'
  return null
}

/** Whether a line gives something away or takes something off, as a price star says it. */
function offers(line: string): boolean {
  if (OFFER.test(line)) return true
  const said = wordsOf(line).map(plain)
  return said.some((word, i) => {
    const [before, next] = [said[i - 1], said[i + 1]]
    if (word === 'offer' || word === 'offers') return OFFER_IS.has(next) || (next === undefined && BEFORE_OFFER.has(before))
    if (word !== 'free' || NOT_GIVEN.has(before) || NO_GIFT.has(next)) return false
    return next === undefined ? i > 0 : i === 0 || GIVEN.has(next) || GOES_ON.has(next)
  })
}

/** Whether it asks for something to be done. */
const asks = (line: string): boolean => {
  const verb = ASKS.exec(line)
  return !!verb && !NOT_ASKED.has(plain(wordsOf(line.slice(verb[0].length))[0] ?? ''))
}

/** Every kind the line is, the one that says most first. */
export function kindsOf(line: string): LineKind[] {
  if (line.length > MOST_CHARS) return []
  const out: LineKind[] = []
  const sign = signOf(line)
  if (sign === '?') out.push('question')
  if (sign === '“') out.push('quote')
  if (withoutIn(line)) out.push('without')
  if (sign !== '?' && wordsOf(line).length <= OFFER_WORDS && offers(line)) out.push('offer')
  if (sign === null && asks(line.trim())) out.push('ask')
  if (numberIn(line) >= 0) out.push('number')
  if (turnIn(line) >= 0) out.push('halves')
  return out
}

/* --------------------------------------------- First, Second, Third, said aloud */

const PLACES: readonly ReadonlySet<string>[] = [
  new Set(['first', 'firstly', 'one', 'पहला', 'पहली', 'पहले', 'మొదటిది', 'మొదట']),
  new Set(['second', 'secondly', 'two', 'दूसरा', 'दूसरी', 'दूसरे', 'రెండవది', 'రెండోది']),
  new Set(['third', 'thirdly', 'three', 'तीसरा', 'तीसरी', 'तीसरे', 'మూడవది', 'మూడోది']),
  new Set(['fourth', 'four', 'चौथा', 'నాలుగవది']),
  new Set(['fifth', 'five', 'पाँचवा', 'ఐదవది']),
  new Set(['sixth', 'six', 'छठा', 'छठी', 'ఆరవది']),
  new Set(['seventh', 'seven', 'सातवाँ', 'सातवां', 'ఏడవది']),
  new Set(['eighth', 'eight', 'आठवाँ', 'आठवां', 'ఎనిమిదవది']),
  new Set(['ninth', 'nine', 'नौवाँ', 'नौवां', 'తొమ్మిదవది']),
  new Set(['tenth', 'ten', 'दसवाँ', 'दसवां', 'పదవది']),
  new Set(['eleventh', 'eleven']),
  new Set(['twelfth', 'twelve'])
]
/** So far a typed list is known by its words, as it always was. Somebody who talks counts on: with "Six" their list broke off in the middle. */
const TYPED_PLACES = 5
export const SAID_PLACES = PLACES.length
/** "Step 1", "Tip two", "Number three". */
const BEFORE_A_PLACE = /^(?:step|tip|number|no|rule|reason|mistake|part|point|day)$/i
/** Lines that may stand between two of a list: what is said about the first before the second. */
const BETWEEN = 2

/** Which one of a list the line opens as, from 1; 0 for a line that opens as none. `most`: how far it is known by words. */
export function placeIn(line: string, most = TYPED_PLACES): number {
  // only its first two words are read, whatever its length
  // "And ten, I sleep": the last one of a list, as it is said.
  const [first = '', second = ''] = wordsOf(line.slice(0, MOST_CHARS)).filter((word, i) => i > 0 || most === TYPED_PLACES || !/^(?:and|और|మరియు)$/i.test(word))
  const named = BEFORE_A_PLACE.test(plain(first))
  const word = plain(named ? second : first)
  if (/^\d{1,2}$/.test(word) && (named || COUNTS_THE_LINE.test(first))) return Number(word)
  const at = PLACES.slice(0, most).findIndex((names) => names.has(word))
  // "One light is all you need" is no list: a bare count needs "Step" before it, or a mark after it
  const counts = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/.test(word)
  return at >= 0 && (!counts || named || /[,.:)–—-]$/.test(first)) ? at + 1 : 0
}

/**
 * The lines that belong to one list said aloud ("First, ...", "Second, ...",
 * "Third, ..."): for each line, the line its list begins at, or -1. The
 * posters of one list are one family: the same layout, each on a ground of its
 * own. One "First" with nothing after it is no list.
 */
export function listsIn(lines: readonly string[], most?: number): number[] {
  const out = lines.map(() => -1)
  const places = lines.map((line) => placeIn(line, most))
  for (let i = 0; i < lines.length; i++) {
    if (places[i] !== 1 || out[i] >= 0) continue
    const own = [i]
    for (let j = i + 1; j < lines.length && j - own[own.length - 1] <= BETWEEN + 1; j++) {
      if (places[j] === own.length + 1) own.push(j)
      else if (places[j] === 1) break
    }
    if (own.length > 1) for (const j of own) out[j] = i
  }
  return out
}
