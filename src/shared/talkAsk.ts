import type { AskKind, BestParts, Talk } from './talk'
import { placeFrom } from './talkText'

/**
 * What a message about a talk asks for, sorted by code. The model was tried at
 * this and called ordinary questions that begin with "why" a wish for the main
 * points.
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
  "(?:(?:what|whats|what's|wat|wht|which|is|are|r|was|were|the|a|an|all|me|us|give|tell|send|show|share|list|get|make|write|can|could|would|you|i|have|want|need|like|to|see|know|please|pls|plz|just|only|now|ok|okay|hi|hey|hello|some|any|its|it's|of|so|out|final|overall|whole|full|quick|short|brief|small|few|top|real|most|very|your|do|did|then|\\d+|three|five|ten)\\s+)*"

const POINTS = new RegExp(
  `^${SMALL}(?:` +
    `(?:(?:important|importent|imp\\.?|key|main|major|big|biggest|crucial|essential|useful)\\s+)+(?:points?|ponts?|things?|ideas?|parts?|messages?|highlights?|insights?|facts?|notes?|learnings?|lessons?|take\\s*-?\\s*aways?)` +
    `|points?|ponts?|take\\s*-?\\s*aways?|conclusions?|lessons?|learnings?|sum+[ae]r(?:y|ies|ise|ize)(?:\\s+(?:it|this|that|(?:this|that|the)\\s+${VIDEO}))?|highlights?|gist|recap|overview|notes?|tl;?\\s?dr` +
    `|explain\\s+(?:this|that|the)\\s+(?:(?:whole|full)\\s+)?${VIDEO}` +
    // "What is this video about?", with nothing named after it.
    `|(?:this|that|the|it)(?:\\s+(?:whole\\s+)?${VIDEO})?\\s+(?:all\\s+)?about` +
    `|(?:they|he|she)\\s+(?:talk|talking|talked|speak|speaking|say|saying)\\s+about` +
    `)$`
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

/**
 * One question's kind, by whole patterns: the points only when nothing but the
 * video itself is named ("the main points of his plan" is an ordinary
 * question), and a subject only when it is asked for wherever it comes up
 * ("what did she say about the rent?" is ordinary, and right in a second).
 */
export function kindOf(text: string): AskKind {
  let core = text.toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.,;:"“”]+/g, ' ').replace(/\s+/g, ' ').trim().replace(WHICH_VIDEO, '')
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
 * beside it. Links in it are not read.
 */
export function asksIn(text: string): { kind: AskKind; text: string }[] {
  const pieces = [...text.replace(LINK, ' ').matchAll(/([^?？\n]+)([?？]*)/g)]
    .map(([, words, mark]) => ({ text: words.trim().replace(/^(?:(?:or|and|also)\b[\s,]*)+/i, ''), asks: mark !== '' }))
    .filter((piece) => /[\p{L}\p{N}]/u.test(piece.text))
  const anyMark = pieces.some((piece) => piece.asks)
  const out: { kind: AskKind; text: string }[] = []
  let aside = ''
  for (const piece of pieces) {
    const kind = kindOf(piece.text)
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
