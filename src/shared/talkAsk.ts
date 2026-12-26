import type { AskKind, BestParts, Talk } from './talk'
import { placeFrom } from './talkText'

/**
 * What a message about a talk asks for, as far as code can say. These patterns
 * go first and take only what is sure: what they leave as a question is put to
 * the model (`askWish`, talkPrompts.ts), which is good at a wish for the points
 * in anybody's own words, and weak at a subject and at "more".
 */

/* ------------------------------------------------------ what kind it is */

/** What people call the video itself. */
const VIDEO = '(?:video|link|talk|podcast|episode|interview|tutorial|lesson|lecture|course|class|clip|short|reel|show|speech|film|movie|one|vid)s?'
/** "for the smallest one python tutorial …": which video is meant, said first. No word that begins the question itself. */
const WHICH_VIDEO = new RegExp(`^(?:for|from|in|of|about|on|regarding)\\s+(?:(?!(?:what|which|who|how|where|when|why|is|are|was|were|give|tell|send|show|did|do|does)\\b)\\S+\\s+){0,6}${VIDEO}\\b[\\s,:-]*`)
/** "… from this link", "… of it", "… to remember", "… he makes", "please": what may stand after it and still ask for the whole video. */
const AFTER = new RegExp(
  `\\s+(?:(?:from|of|in|for|on|at)\\s+(?:(?:this|that|the|these|those)\\s+(?:\\S+\\s+){0,3}?${VIDEO}|it|this|that|here)` +
    `|to\\s+(?:rem\\w*|note|know|keep|take|learn)(?:\\s+(?:in\\s+mind|down|away|home))?` +
    `|in\\s+(?:\\w+\\s+){0,2}(?:points?|lines?|words?|sentences?|bullets?|english|hindi|telugu|short|brief)` +
    `|(?:that\\s+|which\\s+)?(?:did\\s+)?(?:he|she|they|you|we)\\s+(?:\\w+\\s+)?(?:made|make|makes|gave|give|gives|said|say|says|covered?|covers|discussed|talked\\s+about|spoke\\s+about)` +
    `|please|pls|plz|thanks|thank\\s+you|here|now|again|briefly|quickly)$`
)
/** The small words a request is made with. */
const SMALL =
  "(?:(?:what|whats|what's|wat|wht|which|is|are|r|was|were|the|a|an|all|me|us|give|tell|send|show|share|list|get|make|write|can|could|would|you|i|have|want|need|like|to|see|know|please|pls|plz|just|only|now|ok|okay|hi|hey|hello|some|any|every|its|it's|of|so|out|final|overall|whole|full|quick|short|brief|small|few|top|real|most|very|your|do|did|then|\\d+|three|five|ten)\\s+)*"

const POINTS = new RegExp(
  `^${SMALL}(?:` +
    `(?:(?:important|importent|imp\\.?|key|main|major|big|biggest|crucial|essential|useful)\\s+)+(?:points?|ponts?|things?|ideas?|parts?|messages?|highlights?|insights?|facts?|notes?|learnings?|lessons?|take\\s*-?\\s*aways?)` +
    `|points?|ponts?|take\\s*-?\\s*aways?|conclusions?|lessons?|learnings?|sum+[ae]r(?:y|ies|ise|ize)(?:\\s+(?:it|this|that|(?:this|that|the)\\s+${VIDEO}))?|highlights?|insights|tips|ideas|gist|recap|overview|notes?|tl;?\\s?dr` +
    `|explain\\s+(?:this|that|the)\\s+(?:(?:whole|full)\\s+)?${VIDEO}` +
    // "What is this video about?", with nothing named after it.
    `|(?:this|that|the|it)(?:\\s+(?:whole\\s+)?${VIDEO})?\\s+(?:all\\s+)?about` +
    `|(?:they|he|she)\\s+(?:talk|talking|talked|speak|speaking|say|saying)\\s+about` +
    `)$`
)

/** The points that were left out, by name: "3 more points", "the smaller points from this video", "the ones you left out". "Small key points" are short ones. */
const LEFT_POINTS =
  `(?:(?:(?:any |some |a few |\\d+ )?more|(?:the |all |all the |any |some |\\d+ )?(?:other|remaining|smaller|small(?= point))) (?:(?:key|main|important) )?points?(?: (?:of|from|in) (?:this|that|the) ${VIDEO})?` +
  '|the (?:points|ones) (?:that )?you left out)'
/** Or by a word that stands for them. "Rest" has its "the": "I need rest" wants no points. */
const LEFT = `(?:${LEFT_POINTS}|(?:any |some |a few |\\d+ )?more(?: of (?:these|those|them|the points)| from (?:this|that|the) ${VIDEO})?|(?:all )?the (?:others|(?:other|remaining|small|smaller) ones)|the rest(?: of (?:them|the points))?)`
/** How a wish begins. No bag of small words: "what can I do more?" and "what do you tell the others?" are made of the same ones. */
const WISH =
  '(?:(?:(?:can|could) you )?(?:please )?(?:(?:give|send|show)(?: me| us)?|tell (?:me|us)|list)|see|reply|(?:can|could|may) i (?:see|have|get)|(?:i (?:want|need|would like)|id like)(?: to (?:see|have))?|do you have|(?:is|are) there)'
/** Names no points, and means the list goes on. */
const GO_ON = '(?:what else(?: (?:you got|did you find|do you have))?|keep going|go on|continue|next(?: ones)?)'
/**
 * "More", "the other points", "send the rest", "what else". Only what is sure,
 * the whole message and never a piece of one: "tell me more about the fire" and
 * "what more did she say" are questions, and so is "is it the smaller one?".
 */
const MORE = new RegExp(
  '^(?:(?:ok|okay|yes|yeah|and|hi|hey|sure|nice|great|good|thanks|thank you|please|pls|plz) )*' +
    `(?:(?:${WISH} )?${LEFT}|what(?:s| is| are) (?:the rest|${LEFT_POINTS})|${GO_ON})` +
    '(?: (?:please|pls|plz|now|thanks|thank you|bro|sir))*$'
)

const PART = '(?:parts?|moments?|bits?|scenes?|sections?|portions?)'
const MOST = '(?:funniest|best|(?:the\\s+)?most\\s+(?:funny|fun|hilarious|replayed|rewatched|watched|viewed|popular|liked|loved|viral|exciting|interesting|entertaining)|funny|hilarious|(?:more|much)\\s+funny|craziest|coolest)'
const BEST = new RegExp(
  `^${SMALL}(?:${MOST}\\s+${PART}(?:\\s+ones?)?` +
    `|${PART}\\s+(?:(?:is|was|are|were|the|that|which|do|did|people|they|find|found|a|of|it|this)\\s+)*${MOST}(?:\\s+(?:ones?|${PART}))?` +
    `|(?:where|when)\\s+(?:do|did|does)\\s+(?:the\\s+)?(?:people|they|everyone|everybody|audience|crowd|viewers)\\s+(?:laugh|replay|rewatch|watch)(?:\\s+(?:it|again))?(?:\\s+the)?\\s+most)$`
)

/** "About", as people type it on a phone. The owner's own message had "out". */
const ABOUT = '(?:about|abt|abut|abot|aobut|abuot|abou|bout|baout|out|regarding|on|related\\s+to|concerning)'
/** What is asked after must be a thing: not "anything out of it", nor nothing at all. */
const THING = `${ABOUT}\\s+(?!(?:of|there|here|loud)\\b|(?:it|this|that|him|her|them)\\W*$)\\S`
const SPEAK = '(?:talk|talks|talked|talking|speak|speaks|spoke|speaking|say|says|said|saying|tell|tells|told|mention|mentions|mentioned|discuss|discusses|discussed|chat)'
const SUBJECT = [
  // "anything / something / everything … about X"; not "what is something he …", which has one answer.
  new RegExp(`^(?!(?:what|why|how|who)\\b).*\\b(?:any\\s*things?|some\\s*things?|every\\s*things?)\\b.*\\b${THING}`),
  new RegExp(`\\bevery\\s*things?\\b.*\\b${THING}`),
  new RegExp(`^(?:did|do|does|have|has|is|are|was|were)\\b.*\\b${SPEAK}\\b.*\\b${THING}`),
  new RegExp(`^(?:where|when|(?:in\\s+)?(?:which|what)\\s+(?:parts?|places?|time|minutes?)|at\\s+(?:what|which)\\s+(?:times?|minutes?|points?))\\b.*\\b${SPEAK}\\b.*\\b${THING}`)
]

/** How a question opens. */
const ASKS = /^(?:(?:so|and|but|ok|okay|hi|hello|hey|please|pls|wait|then)\W+)*(?:what|whats|how|hows|why|who|whos|when|where|wheres|which|is|are|was|were|do|does|did|can|could|has|have|will|would|should)\b/i
/** What a wish for the whole video calls it, or asks of it. */
const THE_WHOLE =
  /\b(?:this|it|its|here|vids?|videos?|clip|talk|show|episode|podcast|interview|whole|all|everything|anything|main|key|important|useful|gist|summary|sum|short|miss|missed|take ?aways?|points?|lessons?|basically|overall)\b/i
/**
 * "What is a boolean?", "what did he say about cats": opens like a question and
 * never names the whole. The model calls one in six of the short ones a wish
 * for the points, and then the person gets the list and no answer.
 */
export const asksOneThing = (text: string): boolean => ASKS.test(text.trim()) && !THE_WHOLE.test(text)

/** Telegram takes 4,096 characters. */
const LONGEST = 4096
/** Without the thumb, the star or the brackets beside the words. "50% more?" and "$5 more?" keep theirs: they ask something. */
const wordsAlone = (text: string): string => text.replace(/'/g, '').replace(/[^\p{L}\p{M}\p{N}%\p{Sc}]+/gu, ' ').trim()

/**
 * One question's kind, by whole patterns: the points only when nothing but the
 * video itself is named ("the main points of his plan" is an ordinary
 * question), and a subject only when it is asked for wherever it comes up
 * ("what did she say about the rent?" is ordinary, and right in a second).
 */
export function kindOf(text: string): AskKind {
  // No message is longer, and what is taken off its end below goes piece by piece.
  if (text.length > LONGEST) return 'question'
  let core = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.,;:"“”]+/g, ' ').replace(/\s+/g, ' ').trim().replace(WHICH_VIDEO, '')
  // Once, before anything is taken off its end: "what more did she say" is not "what more".
  if (MORE.test(wordsAlone(core))) return 'more'
  for (let before = ''; before !== core; ) {
    before = core
    if (POINTS.test(core)) return 'points'
    if (BEST.test(core)) return 'best'
    core = core.replace(AFTER, '')
  }
  const asked = text.toLowerCase().replace(/\s+/g, ' ').trim().replace(WHICH_VIDEO, '')
  return SUBJECT.some((pattern) => pattern.test(asked)) ? 'subject' : 'question'
}

/* --------------------------------------------------- one message, cut up */

const MOST_ASKS = 3
const LINK = /(?:https?:\/\/|www\.|(?:m\.|music\.)?youtube\.com\/|youtu\.be\/)\S+/gi
/** A piece without a question mark that asks all the same; words beside a link too (phoneMessage.ts). */
export const OPENS_LIKE_ONE = /^(?:what|which|who|whose|how|where|when|why|is|are|was|were|do|does|did|can|could|would|should|will|has|have|tell|show|give|find|explain|list|send|any|every|some)\b/i

/**
 * What a message asks, in its order: cut at each question mark and new line, a
 * leading "or" or "and" dropped, three at most, the points and the best part
 * once each. A piece that asks nothing ("I have a Mac") stays with the question
 * beside it, and so does a "more" that is not the whole message: it is more of
 * what was asked there. Links in it are not read.
 */
export function asksIn(text: string): { kind: AskKind; text: string }[] {
  const pieces = [...text.replace(LINK, ' ').matchAll(/([^?？\n]+)([?？]*)/g)]
    .map(([, words, mark]) => ({ text: words.trim().replace(/^(?:(?:or|and|also)\b[\s,]*)+/i, ''), asks: mark !== '' }))
    .filter((piece) => /[\p{L}\p{N}]/u.test(piece.text))
  const anyMark = pieces.some((piece) => piece.asks)
  const out: { kind: AskKind; text: string }[] = []
  let aside = ''
  for (const piece of pieces) {
    const sorted = kindOf(piece.text)
    const kind = sorted === 'more' && pieces.length > 1 ? 'question' : sorted
    if (anyMark && !piece.asks && kind === 'question' && !OPENS_LIKE_ONE.test(piece.text)) {
      const last = out.at(-1)
      if (last) last.text += ` ${piece.text}`
      else aside += `${piece.text}. `
      continue
    }
    const asked = `${aside}${piece.text}${piece.asks ? '?' : ''}`
    aside = ''
    const known = out.some((ask) => (kind === 'points' || kind === 'best' ? ask.kind === kind : ask.text.toLowerCase() === asked.toLowerCase()))
    if (!known) out.push({ kind, text: asked })
  }
  return out.slice(0, MOST_ASKS)
}

/* --------------------------------------------- what people like the most */

const MOST_PLACES = 3
const APART_S = 120
/** The first seconds may stand high only because everybody who opens the video plays them: no part people came back to. */
const OPENING_S = 30
const REPLAYED_LEAST = 0.5
const LAUGHS_LEAST = 8
const LAUGHS_IN_S = 75
const FIRST_WORDS = 24

/** How many of these, in their order, come before the first that does not fit: halved, not walked, as there may be thousands. */
function howMany(sorted: readonly number[], fits: (n: number) => boolean): number {
  let from = 0
  for (let to = sorted.length; from < to; ) {
    const middle = (from + to) >> 1
    if (fits(sorted[middle])) from = middle + 1
    else to = middle
  }
  return from
}

/**
 * The places people play again most, and those where the captions mark the most
 * laughter. YouTube's own numbers and marks, so no model has a part in them.
 */
export function bestParts(talk: Talk): BestParts {
  const { lines, laughs } = talk
  const spread = <T extends { at: number }>(best: T[]): T[] => {
    const kept: T[] = []
    for (const place of best) if (kept.length < MOST_PLACES && kept.every((k) => Math.abs(k.at - place.at) >= APART_S)) kept.push(place)
    return kept
  }
  const starts = lines.map((line) => line.start)
  // The line being said at a second: the last that has begun, or the first of all.
  const lineAt = (at: number): number => Math.max(0, howMany(starts, (start) => start <= at) - 1)
  const show = (at: number): BestParts['replayed'][number] => placeFrom(lines, lineAt(at), { most: FIRST_WORDS })
  if (lines.length === 0) return { replayed: [], laughed: [] }

  const replayed = spread(
    talk.replays
      .filter((part) => part.start >= OPENING_S && part.value > REPLAYED_LEAST)
      .sort((a, b) => b.value - a.value || a.start - b.start)
      .map((part) => ({ at: part.start }))
  )
  const inOrder = [...laughs].sort((a, b) => a - b)
  const laughsBefore = (at: number): number => howMany(inOrder, (laugh) => laugh < at)
  const laughed = spread(
    [...new Set(laughs.map(lineAt))]
      .map((i) => ({ at: lines[i].start, laughs: laughsBefore(lines[i].start + LAUGHS_IN_S) - laughsBefore(lines[i].start) }))
      .filter((place) => laughs.length >= LAUGHS_LEAST && place.laughs > 1)
      .sort((a, b) => b.laughs - a.laughs || a.at - b.at)
  )
  return { replayed: replayed.map(({ at }) => show(at)), laughed: laughed.map(({ at }) => show(at)) }
}
