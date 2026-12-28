import { graphemeCount } from '../ingest/captions'
import type { BigWords } from './types'

/**
 * The words of "My words, my photos" by rule, with no AI: where a long line
 * may be cut (`splitWords`), and which of a line's words is the big one
 * (`bigWord`). What was typed is never changed: a line is a slice of it, and
 * a big word is a place in the line, counted at its spaces as the text
 * painter counts them.
 *
 * Both take time by the length of the text and nothing else (docs/SECURITY.md
 * §13, rule 23): these run on every draw of the list, on words that may come
 * from somebody else's project. A pattern that ends in `$` begins again at
 * every mark it meets, so the ones below are asked only of a word's last
 * `TAIL` characters, and `plain` leaves a word longer than any real one as it
 * is: one line of 5,000 emoji took .8 s before that.
 */

/** Letters one poster holds easily: two rows of about 22 at 8 % of the width, measured in type. */
export const LINE_ROOM = 42

/** How much wider a script's letter is than an English one: a Telugu letter takes the room of one and a half. */
const WIDE: readonly (readonly [RegExp, number])[] = [
  [/\p{Script=Telugu}/u, 1.5],
  [/\p{Script=Devanagari}/u, 1.15],
  [/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u, 2]
]

/** Which of WIDE a text's letters are measured by: the first that is in it, none past the end. */
const scriptOf = (text: string): number => {
  const i = WIDE.findIndex(([script]) => script.test(text))
  return i < 0 ? WIDE.length : i
}

/** A line's words, at its spaces: what every place in a line (`BigWords`) is counted in. */
export function wordsOf(line: string): string[] {
  return line.split(/\s+/).filter(Boolean)
}

/** What was read off a line is kept for the lines asked for last: all of a list is read again at each letter typed in it, and each of its lines some fifty times. */
function onceEach<T>(read: (line: string) => T): (line: string) => T {
  const kept = new Map<string, T>()
  return (line) => {
    const had = kept.get(line)
    if (had !== undefined || kept.has(line)) return had as T
    if (kept.size >= 500) kept.clear()
    const got = read(line)
    kept.set(line, got)
    return got
  }
}
export const wordCount = onceEach((line) => wordsOf(line).length)

/* -------------------------------------------------------- the lines of the box */

/** The box holds this many characters (rulings R19), and says so when it is full. */
export const MOST_TYPED = 20_000

const BREAK = /\r\n|[\n\r\u2028\u2029]/g

export interface TypedLine {
  text: string
  /** Where the line, its spaces at both ends left out, stands in what was typed. */
  at: number
  end: number
}
export function typedLines(words: string): TypedLine[] {
  const out: TypedLine[] = []
  let from = 0
  const add = (to: number): void => {
    const raw = words.slice(from, to)
    const text = raw.trim()
    if (text) out.push({ text, at: from + raw.indexOf(text), end: from + raw.indexOf(text) + text.length })
  }
  for (const found of words.matchAll(BREAK)) {
    add(found.index)
    from = found.index + found[0].length
  }
  add(words.length)
  return out
}

/** The lines of what was typed, one poster each. An empty line is none. */
export const linesOf = (words: string): string[] => typedLines(words).map((line) => line.text)

/* ------------------------------------------------- a long text, cut into lines */

export interface LineAt {
  /** Where it begins and ends in the text it was cut from. */
  at: number
  end: number
  text: string
}

const PARAGRAPH = /[^\r\n\u000b\u000c\u0085\u2028\u2029]+/g
/** Something is said by it: a letter or a digit, not only marks. */
const HOLDS = /[\p{L}\p{N}]/u
/** Something can be set large of it: an emoji can, a dash cannot. */
const SHOWS = /[\p{L}\p{N}\p{Extended_Pictographic}]/u
const TAIL = 40
const CLOSERS = `["'”’»)\\]\\p{Extended_Pictographic}\\ufe0f\\u200d]*$`
const ENDS = new RegExp(`(?:[.!?।॥！？。]|…)${CLOSERS}`, 'u')
const TRAILS_OFF = new RegExp(`(?:\\.\\.+|…)${CLOSERS}`, 'u')
const CLOSED = /[.!?…]["'”’»)\]]+$/u
const CLAUSE = new RegExp(`[,;:—–)\\]]${CLOSERS}|^[-–—|/•]+$`, 'u')
const SHORTENED = new Set(['mr.', 'mrs.', 'ms.', 'dr.', 'prof.', 'sr.', 'jr.', 'st.', 'vs.', 'e.g.', 'i.e.', 'smt.', 'shri.', 'sri.', 'feat.', 'ft.'])
const BEFORE_A_NUMBER = new Set(['no.', 'rs.', 'approx.', 'vol.', 'ch.', 'pt.', 'ep.', 'pg.', 'fig.', 'est.', 'max.', 'min.'])

const tail = (word: string): string => (word.length > TAIL ? word.slice(-TAIL) : word)

/** Whether a word ends a sentence, given the word after it and whether it opens the line. */
export function endsSentence(word: string, next: string | undefined, first: boolean): boolean {
  const end = tail(word)
  if (!ENDS.test(end)) return false
  const low = end.toLowerCase()
  if (SHORTENED.has(low) || /^\p{Lu}\.$/u.test(end)) return false
  // "1." at the front of a line counts it
  if (first && /^\(?\d{1,2}\.$/.test(end)) return false
  if (next === undefined) return true
  if (BEFORE_A_NUMBER.has(low) && /^\p{N}/u.test(next)) return false
  // "a.m. and", "so... yeah", '"Yes!" she said': a small letter goes on with it
  const goesOn = /^["'“‘(]{0,4}\p{Ll}/u.test(next)
  return !(goesOn && (/^(?:\p{L}\.){2,}$/u.test(end) || TRAILS_OFF.test(end) || CLOSED.test(end)))
}

const set = (words: string): ReadonlySet<string> => new Set(words.split(/\s+/).filter(Boolean))

/** Words a new line reads well from. */
const LEADS = set(`and but or so because that which who when while if with without for to from in on at until before after than then where as like into over about
 और लेकिन मगर क्योंकि ताकि जब अगर కానీ మరియు ఎందుకంటే అయితే`)
/** Words that hold on to what follows them: "the | light" is no place for a break. */
const HOLDS_ON = set(`a an the my your his her its our their this that these those of to in on at for from with and or but is are was were be i we you he she they it not no very so as by if
 एक यह ये वह वो मेरी मेरा आपकी आपका हमारी हमारा हर ఒక ఈ ఆ మీ నా మా ప్రతి`)
const SOMEBODY = set('i you we they he she')
/** Words a person begins the next thing with: read only where the words were said. */
const COUNTS_OFF = set('first second third fourth fifth finally पहला दूसरा तीसरा మొదట')
/** ...and words one stops to think after: no line ends there. */
const THINKS_AFTER = set('would could can will should might have has do does did im its dont cant um uh')
const GOES_ON_WITH = set('next okay ok now last today yesterday tomorrow then let step tip number अब फिर తర్వాత ఇప్పుడు')
/** Words that belong to the one before them, in Hindi and Telugu. */
const LEANS_BACK = set('का की के को से में पर ने है हैं था थी थे हो हूँ ही भी तो गया गई रहा रही रहे कर के लिए కోసం తో లో కూడా గా')

/** Longer than any word of a sentence: a link, or a run of marks. */
const LONGEST_WORD = 60

/** A word as it is looked up: small letters, without the marks round it. */
export function plain(word: string): string {
  const low = word.toLowerCase()
  if (word.length > LONGEST_WORD) return low
  return low.replace(/^[^\p{L}\p{M}\p{N}₹$€£#@]+|[^\p{L}\p{M}\p{N}%+]+$/gu, '')
}

const holds = (word: string): boolean => HOLDS_ON.has(word) || THINKS_AFTER.has(word)

/** What a break between two words costs: nothing after a comma, little before "and", much after "the". */
function breakCost(here: string, next: string, said = false): number {
  // a dash, a danda or an emoji stays with the word before it
  if (!HOLDS.test(next)) return 1000
  const end = tail(here)
  const [low, then] = [plain(here), plain(next)]
  let cost = CLAUSE.test(end) || TRAILS_OFF.test(end) ? 0 : said && COUNTS_OFF.has(then) ? 1 : LEADS.has(then) ? 5 : SOMEBODY.has(then) || (said && GOES_ON_WITH.has(then)) ? 7 : 22
  if (cost > 0 && (HOLDS_ON.has(low) || LEADS.has(low) || (said && THINKS_AFTER.has(low)))) cost += 12
  // "the wedding is | in eleven days"
  if (said && /^(?:is|are|was|were)$/.test(low)) cost += 6
  // "10 | minutes"
  if (cost > 0 && /\p{N}[%+x]?$/u.test(low) && !(said && (LEADS.has(then) || GOES_ON_WITH.has(then)))) cost += 12
  // "a hundred | and twenty"
  if (said && then === 'and' && /^(?:hundred|thousand|lakh|million|crore)$/.test(low)) cost += 24
  if (LEANS_BACK.has(then)) cost += 14
  return cost
}

interface Token extends LineAt {
  letters: number
  script: number
}

/** The room of the words a to b, in English letters. Counted once a word, so a word of 100,000 accents is not read again at every step. */
function roomOf(tokens: readonly Token[], a: number, b: number): number {
  let letters = b - a
  let script = WIDE.length
  for (let i = a; i <= b; i++) {
    letters += tokens[i].letters
    script = Math.min(script, tokens[i].script)
  }
  return letters * (WIDE[script]?.[1] ?? 1)
}

/** One long sentence cut into pieces that fit: the cheapest breaks, few pieces, none left tiny. */
function cutLong(tokens: readonly Token[], most: number, rests?: readonly number[]): [number, number][] {
  const n = tokens.length
  const best = new Array<number>(n + 1).fill(Infinity)
  const from = new Array<number>(n + 1).fill(0)
  best[0] = 0
  for (let b = 1; b <= n; b++) {
    // Somebody who stops for breath ends something there, but not after "the" or "if", where one stops to think.
    const rest = Math.min(1.5, rests?.[b] ?? 0) * (b < n && holds(plain(tokens[b - 1].text)) ? 8 : 30)
    const after = b < n ? breakCost(tokens[b - 1].text, tokens[b].text, !!rests) - rest : 0
    let letters = -1
    let script = WIDE.length
    /** "Second" and "third" in the middle of a line: each is a line of its own. */
    let counted = 0
    for (let a = b - 1; a >= 0; a--) {
      letters += tokens[a].letters + 1
      script = Math.min(script, tokens[a].script)
      const room = letters * (WIDE[script]?.[1] ?? 1)
      const held = b - a
      if (room > most && held > 1) break
      const cost = best[a] + (rests ? 5 : 9) + 8 * ((most - Math.min(room, most)) / most) ** 2 + (held === 1 ? (rests ? 16 : 8) : 0) + 14 * counted + after
      if (cost < best[b]) {
        best[b] = cost
        from[b] = a
      }
      if (rests && COUNTS_OFF.has(plain(tokens[a].text)) && !HOLDS_ON.has(plain(tokens[a - 1]?.text ?? ''))) counted++
    }
  }
  const cuts: [number, number][] = []
  for (let b = n; b > 0; b = from[b]) cuts.push([from[b], b - 1])
  return cuts.reverse()
}

/**
 * A text as lines that fit a poster. A line break always cuts; a line that
 * fits stays whole; one that does not is cut at its sentences, and a sentence
 * that does not is cut at its commas and before its small words. Every line
 * is a slice of the text, in order, and only the space between two is left out.
 */
export function splitWords(typed: string, most = LINE_ROOM, rests?: readonly number[]): LineAt[] {
  const out: LineAt[] = []
  let nth = 0
  for (const paragraph of typed.matchAll(PARAGRAPH)) {
    const start = paragraph.index
    const tokens: Token[] = [...paragraph[0].matchAll(/\S+/gu)].map((word) => ({
      at: start + word.index,
      end: start + word.index + word[0].length,
      text: word[0],
      letters: graphemeCount(word[0]),
      script: scriptOf(word[0])
    }))
    if (tokens.length === 0) continue
    const first = nth
    nth += tokens.length
    const line = (a: number, b: number): void => {
      out.push({ at: tokens[a].at, end: tokens[b].end, text: typed.slice(tokens[a].at, tokens[b].end) })
    }
    if (roomOf(tokens, 0, tokens.length - 1) <= most) {
      line(0, tokens.length - 1)
      continue
    }
    let from = 0
    for (let i = 0; i < tokens.length; i++) {
      const next = tokens[i + 1]
      if (next && !HOLDS.test(next.text)) continue
      // the last word of the sentence, back over the emoji and dashes behind it
      let k = i
      while (k > from && !HOLDS.test(tokens[k].text) && !ENDS.test(tail(tokens[k].text))) k--
      if (next && !endsSentence(tokens[k].text, next.text, k === from)) continue
      if (roomOf(tokens, from, i) <= most) line(from, i)
      else for (const [a, b] of cutLong(tokens.slice(from, i + 1), most, rests?.slice(first + from, first + i + 1))) line(from + a, from + b)
      from = i + 1
    }
  }
  return out
}

/* --------------------------------------------------- a line, and its big word */

/** Words that join others: never the big one while the line has any other. */
const SMALL = set(`a an the my your his her its our their this that these those of to in on at for from with and or but nor so as by if is are was were be been being am
 i we you he she they it me us him them im ive ill youre theyre dont cant wont isnt thats whats lets do does did has have had will would can could should may might must just very really also too than then there here into onto over under
 about up down out off like before after when while where which who whom whose what how because until since every each some any it's i'm we're you're they're that's i'll we'll you'll let's let one's
 है हैं था थी थे हो हूँ ही भी तो का की के को से में पर ने और या एक यह ये वह वो कि जो इस उस लिए गया गई रहा रही रहे कर दी दिया दो दे ली लिया लो ले कुछ करना करो करते करती किया
 ఒక ఈ ఆ మీ నా మా మన ఉంది ఉన్నాయి ఉన్నారు కోసం తో లో కూడా గా ఇది అది
 b c d e f g h j k l m n o p q r s t u v w x y z`)
/** Whether a word only joins others: it is heard everywhere, and says nothing of which line it is in. `word` as `plain` gives it. */
export const joinsOthers = (word: string): boolean => SMALL.has(word)
/** Whole words that say little: a line may end on one, and then it seldom is the big one. */
const LIGHT = set(`now today again please ever yet still already away back around together well more most lot thing things way kind part need want say said see saw get got go goes
 make makes take takes put look looks come came`)
const STRONG: ReadonlyMap<string, number> = new Map(
  Object.entries({
    free: 12, never: 10, nobody: 10, nothing: 9, zero: 9, no: 9, stop: 9, quit: 8, everything: 8, impossible: 8, secret: 7, mistake: 7, mistakes: 7, kill: 7, save: 9, not: 5, love: 5, hate: 6,
    better: 4, best: 4, new: 3, yes: 7, only: 2, first: 2, last: 2, everyone: 5, always: 4, perfect: 5, half: 6, double: 7, twice: 7, tonight: 6, "don't": 4
  })
)
/** In "one good shot" the shot is the one thing, and not the one. */
const DESCRIBES = set('very really good great best small little tiny big simple single quick short long new old bad perfect real honest quiet beautiful')
/** "No one", "which one": one that counts nothing. */
const STANDS_FOR = set('no any which this that each every')
const COUNTED = set('two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty hundred thousand million')
const UNIT = set('am pm a.m. p.m. off % percent x k years year months month weeks week days day nights night hours hour hrs minutes minute mins min seconds second secs people clients orders seats spots times kg g gm grams gram ml litres km kms kilometres kilometers miles lakh lakhs crore crores million thousand hundred')
const LINKISH = /^(?:https?:|www\.)|^@|\.(?:com|in|net|org|app|me|co)\b/i
/** Two words are big together only while they still make one short row. */
const PAIR_ROOM = 13
/** After one of these the next word belongs to something else. */
const STOPS = /[,.;:!?…]$/u

/** How strongly a word asks to be the big one. */
function weightOf(words: readonly string[], low: readonly string[], i: number, last: number, loud: boolean, caseless: boolean): number {
  const [word, w] = [words[i], low[i]]
  const number = /\p{N}/u.test(w)
  let s = 0
  // "No one" is one word, and not a big one
  if (SMALL.has(w) || (w === 'no' && low[i + 1] === 'one')) s -= 14
  if (LINKISH.test(w)) s -= 20
  if (word.startsWith('#')) s -= 12
  if (LIGHT.has(w)) s -= 5
  if (i === last && !number) s += 6
  if (number) s += /[₹$€£%]|\dx$/iu.test(w) ? 14 : i === 0 && /[.)]$/.test(word) ? -10 : /^(?:19|20)\d\d$/.test(w) ? 2 : 9
  else if (COUNTED.has(w) || (w === 'one' && !STANDS_FOR.has(low[i - 1]) && i < words.length - 1 && !DESCRIBES.has(low[i + 1]))) s += 9
  if (low[i + 1] === 'than' && w.endsWith('er')) s += 9
  // GUIDE in a line of small letters was typed loud on purpose
  if (!loud && !caseless && /^\p{Lu}[\p{Lu}\p{N}]+$/u.test(word.replace(/[^\p{L}\p{N}]/gu, ''))) s += 16
  s += STRONG.get(w) ?? 0
  // Of two numbers alike the first is the big one, wherever they stand and however long they are.
  if (number) return s + 2
  return s + Math.min(9, graphemeCount(w)) * (caseless ? 0.9 : 0.35) + (i / words.length) * 1.5
}

/**
 * The big words of a line by rule: a number with its unit, a word in capitals,
 * a strong word, else the last word that says something. Null for a line of
 * nothing, or of nothing but marks. On the 150 lines marked by hand before the rule was run
 * (`tests/fixtures/posters/marked.json`): none wrong.
 */
export const bigWord = onceEach((line: string): BigWords | null => {
  const words = wordsOf(line)
  const n = words.length
  if (!SHOWS.test(line)) return null
  const low = words.map(plain)
  const letters = line.replace(/[^\p{L}]/gu, '')
  const caseless = letters.toLowerCase() === letters.toUpperCase()
  const loud = letters !== '' && letters === letters.toUpperCase()
  const holds = words.map((w) => HOLDS.test(w))
  const strong = low.some((w, i) => holds[i] && !SMALL.has(w))
  let last = n - 1
  while (strong && last > 0 && (!holds[last] || SMALL.has(low[last]) || LIGHT.has(low[last]) || words[last].startsWith('#'))) last--

  const ends = (i: number): boolean => STOPS.test(tail(words[i]))
  const number = (i: number): boolean => /\p{N}/u.test(low[i])
  let at = 0
  let most = -Infinity
  for (let i = 0; i < n; i++) {
    if (!holds[i]) continue
    const s = weightOf(words, low, i, last, loud, caseless)
    if (s > most) {
      most = s
      at = i
    }
  }

  const next = low[at + 1]
  // "3 am", "14 days", "one bottle"; and never "12 smells": a word is joined to digits only when it counts them
  if (
    next !== undefined && !ends(at) && (number(at) ? UNIT.has(next) : (COUNTED.has(low[at]) || low[at] === 'one') && (UNIT.has(next) || (holds[at + 1] && !SMALL.has(next)))) &&
    graphemeCount(`${low[at]} ${next}`) <= PAIR_ROOM
  ) {
    return { from: at, count: 2 }
  }
  // "tiny garden", "photo album": the strong word just before the line's last one goes with it
  if (at === last && at > 0) {
    const before = low[at - 1]
    const alone = (): boolean => words.every((w, i) => i < 2 || !holds[i] || w.startsWith('#'))
    const opens = at === 1 ? alone() : SMALL.has(low[at - 2]) || ends(at - 2)
    if (
      opens && holds[at - 1] && !SMALL.has(before) && !LIGHT.has(before) && !number(at) && !STRONG.has(low[at]) && !ends(at - 1) &&
      graphemeCount(`${before} ${low[at]}`) <= PAIR_ROOM
    ) {
      return { from: at - 1, count: 2 }
    }
  }
  return { from: at, count: 1 }
})

/** Where the big words of a line are after some of its words are gone, or back; null where it does not say them any more. */
export function bigNow(was: string, now: string, big: BigWords): BigWords | null {
  const [before, after] = [was, now].map((line) => wordsOf(line).map(plain))
  const own = before.slice(big.from, big.from + big.count)
  const places = (words: readonly string[]): number[] => words.flatMap((_, i) => (own.every((word, k) => words[i + k] === word) ? [i] : []))
  const [had, there] = [places(before), places(after)]
  // Said twice in one line, it is the same one of the two while there are two.
  return there.length === 0 ? null : { ...big, from: there[Math.min(had.indexOf(big.from), there.length - 1)] }
}

/** The three parts a line is drawn in: what stands before the big words, the big words, and what stands after. */
export function partsOf(line: string, big: BigWords): { lead: string; big: string; tail: string } {
  const words = wordsOf(line)
  const end = big.from + big.count
  return { lead: words.slice(0, big.from).join(' '), big: words.slice(big.from, end).join(' '), tail: words.slice(end).join(' ') }
}
