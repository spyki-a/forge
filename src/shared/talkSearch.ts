import type { TalkLine } from './talk'

/**
 * The lines of a talk that hold a question's words, with no model.
 *
 * It only ever adds: where the model found nothing it shows "the closest", and
 * where no model answers it is all there is. It never says that something is
 * not in the talk: asked in other words than the talk's it found 0 of 11.
 * Measured 2026-12-25 on five talks, a line that covers three fifths of the
 * question or more: right 23 times, wrong 3, none 28, and given to 1 of the 23
 * questions that have no answer.
 */

/** Words that say nothing about what is asked. The Telugu and Hindi ones were written by hand and want a speaker's eye. */
const EMPTY = new Set(
  ('a an the of to in on at for from by with and or but so as is are was were be been being it its this that these those our my your their his her our i we you they he she him them me us ' +
    'have has had do does did done not no nor will would can could should may might must shall if then than there here what when where who whom whose which why how about into over ' +
    'after before again also just very really like get got say says said tell tells told talk talks talked talking mention mentions mentioned think thinks thought know mean means ' +
    'video speaker guy man woman person people thing things something anything any some all one much many more most other ' +
    'ఏమి ఏం ఏంటి ఏమిటి ఎందుకు ఎప్పుడు ఎక్కడ ఎలా ఎవరు ఎంత ఎన్ని ఏ ఈ ఆ అది ఇది గురించి చెప్పారు చెప్పాడు చెప్పింది అన్నారు చేయాలి ఉంది ఉన్నాయి మరియు కూడా ఒక ' +
    'क्या क्यों कब कहाँ कैसे कौन कितना कितने कितनी के का की को में से ने पर है हैं था थे थी हो बारे कहा बताया बोला और या यह वह ये वे इस उस एक भी').split(' ')
)

/** A word without the dots and quotes around it. From its first letter to its last in one go: cut off at the end by a pattern of its own, a "word" of 590,000 dots in a caption was never done. */
const WORD = /[\p{L}\p{N}$€£₹](?:.*[\p{L}\p{M}\p{N}%])?/u
const wordsOf = (text: string): string[] =>
  text.normalize('NFC').toLowerCase().replace(/’/g, "'").split(/[^\p{L}\p{M}\p{N}'%$€£₹.,]+/u)
    .map((w) => (WORD.exec(w)?.[0] ?? '').replace(/'s$/, ''))
    .filter((w) => w !== '' && !EMPTY.has(w) && (/\p{N}/u.test(w) || [...w].length > 1))

const isLatin = (w: string): boolean => /\p{Script=Latin}/u.test(w)
/** English endings off, so wedding and weddings are one word. Not a dictionary: "came" stays apart from "camera". */
const stem = (w: string): string => {
  const cut = w.replace(/(ingly|edly|ings|ing|ers|ies|ied|ed|es|er|ly|s|y|e)$/, '')
  return cut.length >= 3 ? cut.replace(/([bdgklmnprt])\1$/, '$1') : w
}
const letterPairs = (w: string): Set<string> => {
  const c = [...`^${w}$`]
  return new Set(c.slice(1).map((letter, i) => c[i] + letter))
}

/** How alike two words are, 0 to 1: the same, one of them with an ending, or a name the captions spelt their own way. */
function alike(a: string, b: string): number {
  if (a === b) return 1
  if (/\p{N}/u.test(a + b)) return 0
  if (isLatin(a) && isLatin(b)) {
    const root = stem(a)
    if (root.length >= 3 && root === stem(b)) return 0.85
  } else {
    // Telugu and Hindi put their endings on the word itself.
    const [short, long] = [[...a], [...b]].sort((x, y) => x.length - y.length)
    let same = 0
    while (same < short.length && short[same] === long[same]) same++
    if (short.length >= 3 && same === short.length && short.length / long.length >= 0.5) return 0.85
    if (same >= 4 && same / long.length >= 0.6) return 0.75
  }
  if (Math.min([...a].length, [...b].length) < 5) return 0
  const [x, y] = [letterPairs(a), letterPairs(b)]
  return (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size) >= 0.66 ? 0.55 : 0
}

/** How much of the question a line must cover to be shown. */
const COVERS = 0.6

/** The lines (from 0) that hold most of the question's words, the best first. Rare words weigh more, and one never said the most. */
export function linesWithWords(lines: readonly TalkLine[], question: string): number[] {
  const texts = lines.map((line) => new Set(wordsOf(line.text)))
  const inLines = new Map<string, number>()
  for (const words of texts) for (const w of words) inLines.set(w, (inLines.get(w) ?? 0) + 1)
  const weigh = (n: number): number => Math.log(1 + (lines.length - n + 0.5) / (n + 0.5))

  const asked = [...new Set(wordsOf(question))].map((word) => {
    const like = new Map([...inLines.keys()].map((w) => [w, alike(word, w)] as const).filter(([, v]) => v > 0))
    const n = [...like.keys()].reduce((sum, w) => sum + (inLines.get(w) ?? 0), 0)
    // A word the talk never says counts as the rarest there is, so a line cannot cover a question by its other words alone.
    return { like, weight: weigh(like.size > 0 ? Math.min(lines.length, n) : 0.5) }
  })
  const all = asked.reduce((sum, { weight }) => sum + weight, 0)
  const own = texts.map((words) => asked.reduce((sum, { like, weight }) => sum + weight * Math.max(0, ...[...words].map((w) => like.get(w) ?? 0)), 0))
  const near = (i: number): number => own[i] + 0.4 * ((own[i - 1] ?? 0) + (own[i + 1] ?? 0))
  return own
    .flatMap((score, i) => (all > 0 && score / all >= COVERS ? [i] : []))
    .sort((a, b) => near(b) - near(a) || a - b)
}
