import type { AiProblem, AnswerResult, BestParts, ReadProblem, Talk, TalkPlace, TalkPoint, WhoAnswers } from './talk'

/**
 * Every word the phone hears from 3dit, and how a point and an answer look
 * there. The page's own words are in phonePageWords.ts.
 *
 * A message is its text and a list of what is bold and what is a link, never
 * HTML: nothing in a title or in what somebody said can become markup. What
 * Telegram makes a link of BY ITSELF is another matter: it looks for addresses,
 * @names, /commands and #words in a bot's message too (its MessageEntity.cpp),
 * so a video called "log in at t.me/some_bot" would carry a live link in a
 * message from the person's own bot. `spoken` breaks those.
 */

export interface PhoneEntity {
  type: 'bold' | 'text_link'
  /** UTF-16 units, as Telegram counts them and as `.length` does. */
  offset: number
  length: number
  url?: string
}

export interface PhoneText {
  text: string
  entities: PhoneEntity[]
}

/** Telegram takes 4,096. */
export const MESSAGE_MAX = 3900

type Part = string | { bold: string } | { link: string; url: string }

function put(...parts: Part[]): PhoneText {
  let text = ''
  const entities: PhoneEntity[] = []
  for (const part of parts) {
    const words = typeof part === 'string' ? part : 'bold' in part ? part.bold : part.link
    if (typeof part !== 'string' && words !== '') {
      const at = { offset: text.length, length: words.length }
      entities.push('bold' in part ? { type: 'bold', ...at } : { type: 'text_link', ...at, url: part.url })
    }
    text += words
  }
  return { text, entities }
}

/** One of the sentences below, as a message. */
export const plainText = (words: string): PhoneText => put(words)

/**
 * Words that are not 3dit's own (a title, a name, what was said): on one line,
 * at most `max` long, with the marks that turn a line round or hide in it taken
 * out, and an invisible join (U+2060, which Telegram takes for the end of an
 * address, a name or a command) inside whatever it would make a link of.
 */
export function spoken(words: string, max: number): string {
  // The two joiners stay: Hindi and Telugu are written with them.
  const line = words.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (/[\u200c\u200d]/.test(c) ? c : /\s/.test(c) ? ' ' : '')).replace(/\s+/g, ' ').trim()
  let cut = line
  if (line.length > max) {
    const space = line.lastIndexOf(' ', max - 1)
    // Never through the middle of a letter written as two units.
    cut = `${line.slice(0, space > max / 2 ? space : max - 1).replace(/[\ud800-\udbff]$/, '')}…`
  }
  return cut.replace(/[@/](?=\S)|#(?=[\p{L}\p{N}_])|[.$](?=\p{L})/gu, '$&\u2060')
}

/** 18:14, 1:02:03. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const two = (n: number): string => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}

/** 45 s, 41 min, 1 h 16 min. */
export function lengthWords(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`
  const minutes = Math.round(seconds / 60)
  const rest = minutes % 60
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ''}`
}

/* ------------------------------------------------------------ the sentences */

export const HELLO = `Connected to 3dit on your computer.

Send me a YouTube link. I send back the key points, each with its time and the exact words. A long video's smaller points come when you send "more". Then ask me anything about that video, in your own words.

The words in quotes come from YouTube's captions, so a name may be spelt wrong, and they do not say who is speaking. The short sentence of each point is the AI's own and can be wrong.

Tap a time to open the video there. Send stop to stop me.`
export const GOODBYE = '3dit on your computer has disconnected this phone.'

export const GOT_IT = 'Got it. Reading the video…'
export const READING_NEXT = 'Reading the next video…'
export const FIRST_THREE = 'I took the first three. Send the others after these.'
export const FULL = 'Five are waiting already. Send it again when I have answered some.'
export const LINE_FULL = 'A lot is waiting already. Send it again when I have answered some.'
export const LOOKING_THROUGH = 'Looking through the whole video…'
export const LOOKING_AGAIN = 'Looking again, more carefully…'
export const ASK_ME = 'Ask me about this video.'
export const NO_MORE = 'Those were all the points I found.'

export const PLAYLIST = 'That is a playlist or a channel. Send me one video.'
export const OTHER_SITE = 'I can read YouTube links only, for now.'
export const NO_VIDEO_IN_IT = 'I find no video in that link. Open the video in YouTube, press Share and send me that link.'
export const NO_VIDEO = 'Send me a YouTube link first. Then ask me about it.'
/** A link was sent, and could not be read or was stopped. Not answered from the video before it: that would pass for this one's answer. */
export const NO_WORDS = 'I have no words of the last video you sent. To ask about an older one, reply to its message or send its link again.'
export const FORGOTTEN = 'I no longer have the words of that video. Send the link again.'
export const TEXT_ONLY = 'I can read text only. Send me a YouTube link, or type your question.'
export const NO_CLIPS = 'I cannot send clips yet, only the times and the words.'
export const CHATTER = 'I am here. Send me a YouTube link, or ask me about the last video.'
export const STOPPED = 'Stopped.'
export const STOPPED_ALL = 'Stopped. The ones that were waiting are dropped too.'
export const NOTHING_RUNS = 'Nothing is running.'
export const WENT_WRONG = 'Something went wrong on your computer. Send it to me again.'

export const NOT_FOUND = 'I did not find this in the video.'
const CLOSEST = 'The closest I found:'
const NO_REPLAYS = 'YouTube has no replay numbers for this video, so I cannot tell which part people like most.'
const MOST_REPLAYED = 'Most replayed'
const MOST_LAUGHS = 'Where people laugh most'

/** In place of `ASK_ME`, when some of the points are small. A reply, because "more" alone is about the last video. */
const leftOut = (n: number): string => `I left out ${n === 1 ? '1 smaller point' : `${n} smaller points`}. Reply "more" to this message to see ${n === 1 ? 'it' : 'them'}, or ask me about this video.`

/** For one that has to wait. `ahead`: the videos before it, the one being read among them; none when only questions are. */
export function waitingWords(ahead: number, question: boolean): string {
  if (ahead === 0) return question ? 'Got it. I answer this next.' : 'Got it. This one is next.'
  const videos = ahead === 1 ? 'the video' : `the ${ahead} videos`
  if (question) return `Got it. I answer this after ${videos} ahead of it.`
  return ahead === 1 ? 'Got it. One video is ahead of it.' : `Got it. ${ahead} videos are ahead of it.`
}

/** Why a video was not read. `stopped` is said only when nobody pressed stop. */
export function problemWords(why: ReadProblem, length?: number): string {
  switch (why) {
    case 'gone':
      return 'I could not open this video. It may be private or removed.'
    case 'signIn':
      return 'YouTube wants a sign-in for this video, so I cannot read it.'
    case 'busy':
      return 'YouTube is refusing this computer for now. Try again in an hour.'
    case 'offline':
      return 'Your computer could not reach YouTube. Send the link again in a while.'
    case 'slow':
      return 'YouTube took too long to answer. Send the link again.'
    case 'live':
      return 'This one is live, has not started, or has only just ended. Send it again a few hours after it ends.'
    case 'long':
      return `This video is ${length === undefined ? 'too long' : lengthWords(length)}. I can read up to 4 hours.`
    case 'tooMuch':
      return 'This video has more words than I can read.'
    case 'noCaptions':
      return 'This video has no captions, so I have no words to read.'
    case 'noLanguage':
      return 'It has captions, but YouTube does not say in which language, so I cannot read them.'
    case 'tool':
      return '3dit could not get the newest copy of the program that reads links. Check the internet on your computer, then send the link again.'
    case 'stopped':
    case 'unknown':
      return WENT_WRONG
  }
}

/** After more than a day out of Telegram's reach, which keeps a message for one. */
export function awayWords(seconds: number): string {
  const days = Math.floor(seconds / 86_400)
  return `3dit was away for ${days > 1 ? `${days} days` : 'more than a day'}. Telegram keeps a message for one day only, so send older links again.`
}

/** Who did not answer: a server of somebody else's is not opened on this computer. */
function silent(who: WhoAnswers | null): { subject: string; way: string } {
  return who && !who.here
    ? { subject: `Your AI at ${spoken(who.label, 100)}`, way: 'Look at Settings > AI models on your computer' }
    : { subject: 'The AI on your computer', way: 'Open LM Studio or Ollama there' }
}

/* ------------------------------------------------------ points and answers */

const at = (id: string, seconds: number): Part => ({ link: clock(seconds), url: `https://youtu.be/${id}?t=${Math.max(0, Math.floor(seconds))}` })
const quote = (words: string): string => `“${spoken(words, 600)}”`
const titled = (talk: Talk): string => spoken(talk.title, 150)
const inTalk = (talk: Talk): PhoneText => put('In “', { bold: titled(talk) }, '”:')

function placeText(id: string, place: TalkPlace): PhoneText {
  return put(at(id, place.start), ` ${quote(place.words)}`)
}

/** The time, the chapter's name, the AI's sentence, then the words: whichever of the middle two there are. */
function pointText(id: string, point: TalkPoint): PhoneText {
  const name = point.name ? spoken(point.name, 100) : ''
  const say = point.say ? spoken(point.say, 250) : ''
  return put(at(id, point.start), ' ', { bold: name }, name && say ? '\n' : '', say, name || say ? '\n' : '', quote(point.words))
}

/** Points one after another. A chapter's name stands over the first of its own, not again over the next. */
const pointTexts = (id: string, points: readonly TalkPoint[]): PhoneText[] => points.map((p, i) => pointText(id, p.name === points[i - 1]?.name ? { ...p, name: null } : p))

/** No model has a part in these (YouTube's graph and the laughs in the captions). */
function bestTexts(id: string, best: BestParts): PhoneText[] {
  const group = (name: string, places: TalkPlace[]): PhoneText[] => (places.length === 0 ? [] : [glue([put({ bold: name }), ...places.map((p) => placeText(id, p))], '\n')])
  return [...group(MOST_REPLAYED, best.replayed), ...group(MOST_LAUGHS, best.laughed)]
}

function glue(texts: readonly PhoneText[], between: string): PhoneText {
  let text = ''
  const entities: PhoneEntity[] = []
  for (const [i, one] of texts.entries()) {
    if (i > 0) text += between
    entities.push(...one.entities.map((e) => ({ ...e, offset: e.offset + text.length })))
    text += one.text
  }
  return { text, entities }
}

/** As few messages as hold them, none cut in the middle of a point. */
function messagesFrom(texts: readonly PhoneText[]): PhoneText[] {
  const out: PhoneText[][] = []
  let size = 0
  for (const one of texts) {
    const more = one.text.length + 2
    if (out.length === 0 || size + more > MESSAGE_MAX) {
      out.push([])
      size = 0
    }
    out.at(-1)!.push(one)
    size += more
  }
  return out.map((group) => glue(group, '\n\n'))
}

/** What the "Got it" becomes once the video's details are in. */
export function lookingWords(talk: Talk): PhoneText {
  return put({ bold: titled(talk) }, ` · ${lengthWords(talk.length)}. Looking for the key points…`)
}

function head(talk: Talk): PhoneText {
  const channel = spoken(talk.channel, 60)
  return put({ bold: titled(talk) }, channel ? ` · ${channel}` : '', ` · ${lengthWords(talk.length)}`)
}

export function pointsMessages(talk: Talk, points: readonly TalkPoint[], best: BestParts): PhoneText[] {
  const strong = points.filter((p) => !p.small)
  const small = points.length - strong.length
  return messagesFrom([head(talk), ...pointTexts(talk.id, strong), ...bestTexts(talk.id, best), put(small > 0 ? leftOut(small) : ASK_ME)])
}

/** Which video, what `pointsMessages` left out of the same points, if anything, and that this was all. */
export function moreMessages(talk: Talk, points: readonly TalkPoint[]): PhoneText[] {
  return messagesFrom([inTalk(talk), ...pointTexts(talk.id, points.filter((p) => p.small)), put(NO_MORE)])
}

/** No key points: the video's own chapters, which need no AI, and why. */
export function chaptersMessages(talk: Talk, chapters: readonly TalkPoint[], best: BestParts, why: AiProblem, who: WhoAnswers | null): PhoneText[] {
  const { subject, way } = silent(who)
  const none = why === 'none'
  const reason =
    chapters.length > 0
      ? `${subject} ${none ? 'is not answering' : 'gave no key points this time'}, so these are the video's own chapters.${none ? ` ${way} and send the link again.` : ''}`
      : none
        ? `I have the words of this video, but ${lower(subject)} is not answering, so I have no key points. ${way} and send the link again. You can already ask me for a word.`
        : `I have the words of this video, but ${lower(subject)} gave no key points this time. Send the link again to try once more. You can already ask me about it.`
  return messagesFrom([head(talk), ...chapters.map((c) => pointText(talk.id, c)), ...bestTexts(talk.id, best), put(reason)])
}

const lower = (words: string): string => words[0].toLowerCase() + words.slice(1)

export function bestMessages(talk: Talk, best: BestParts): PhoneText[] {
  const places = bestTexts(talk.id, best)
  return places.length === 0 ? [put(NO_REPLAYS)] : messagesFrom([inTalk(talk), ...places])
}

/** The talk's own words and their times, and nothing of the AI's but the sentences of a subject. */
export function answerMessages(talk: Talk, answer: AnswerResult, who: WhoAnswers | null): PhoneText[] {
  if (answer.is !== 'wordsOnly' && 'places' in answer && answer.places.length === 0) return [put(NOT_FOUND)]
  switch (answer.is) {
    case 'found':
      return messagesFrom([inTalk(talk), ...answer.places.map((p) => placeText(talk.id, p))])
    case 'subject':
      return messagesFrom([inTalk(talk), ...answer.places.map((p) => pointText(talk.id, p))])
    case 'closest':
      return messagesFrom([put(`${NOT_FOUND} ${CLOSEST}`), ...answer.places.map((p) => placeText(talk.id, p))])
    case 'notFound':
      return [put(NOT_FOUND)]
    case 'wordsOnly':
      return messagesFrom([
        put(`${silent(who).subject} is not answering, so I only looked for your words.${answer.places.length === 0 ? ' I did not find them.' : ''}`),
        ...answer.places.map((p) => placeText(talk.id, p))
      ])
    case 'failed':
      return [put(`${silent(who).subject} could not answer this time. Ask me again.`)]
  }
}
