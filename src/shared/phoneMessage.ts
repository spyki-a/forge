import { isCollection, youtubeId } from './ingest/url'
import { OPENS_LIKE_ONE, asksIn } from './talkAsk'

/**
 * What the phone sent (src/main/phone/): whose message it is, and which of the
 * few things 3dit does it asks for. Pure; nothing here answers anybody.
 *
 * ONLY A YOUTUBE VIDEO'S ID LEAVES THIS FILE. `parseLink` takes an address on
 * this computer or this home too, for a person who pastes one at the keyboard;
 * from a phone it would be a way in.
 */

export interface PhoneMessage {
  /** Telegram's number for it in this chat: these only go up, unlike an update's. */
  id: number
  /** The words. A photo's or a file's only when a link is among them: nobody here can see what they are about. */
  text: string
  /** Addresses hidden behind words: a forwarded message has them so. */
  links: string[]
  /** The message it answers, if it is a reply. */
  replyTo: number | null
}

export interface Incoming {
  chat: number
  name: string
  message: PhoneMessage
}

/** What Telegram writes into a chat by itself. Anything else a person sent, known here or not, is answered. */
const NOT_SENT_BY_HAND = ['pinned_message', 'message_auto_delete_timer_changed', 'chat_background_set', 'write_access_allowed', 'forum_topic_created', 'forum_topic_edited', 'forum_topic_closed', 'forum_topic_reopened']

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/**
 * One update read as a stranger's. Null for all but a message a person sent in
 * a private chat of their own: a chat of a business account and one a guest bot
 * was called into can carry the SAME number and be another chat (Telegram's
 * page, Message), so the number alone does not say who it is.
 */
export function readMessage(update: unknown): Incoming | null {
  const raw = isObject(update) ? update.message : null
  if (!isObject(raw) || !isObject(raw.chat) || !isObject(raw.from)) return null
  const { chat, from } = raw
  if (chat.type !== 'private' || !Number.isSafeInteger(chat.id) || chat.id !== from.id || from.is_bot !== false) return null
  if (raw.business_connection_id !== undefined || raw.guest_query_id !== undefined) return null
  if (!Number.isSafeInteger(raw.message_id) || (raw.message_id as number) <= 0) return null
  if (NOT_SENT_BY_HAND.some((field) => field in raw)) return null
  const entities = [raw.entities, raw.caption_entities].flatMap((list) => (Array.isArray(list) ? list : []))
  const links = entities.flatMap((e: unknown) => (isObject(e) && e.type === 'text_link' && typeof e.url === 'string' ? [e.url] : []))
  const caption = typeof raw.caption === 'string' && (links.length > 0 || linksIn(raw.caption).length > 0) ? raw.caption : ''
  const text = typeof raw.text === 'string' ? raw.text : caption
  const reply = isObject(raw.reply_to_message) ? raw.reply_to_message.message_id : null
  return {
    chat: chat.id as number,
    name: [from.first_name, from.last_name].filter((part) => typeof part === 'string').join(' '),
    message: { id: raw.message_id as number, text, links, replyTo: Number.isSafeInteger(reply) ? (reply as number) : null }
  }
}

/** Six digits and nothing else, a space in the middle allowed. Digits inside a longer text are no try: one message can hold 585 of them. */
export function digitsIn(text: string): string | null {
  const m = /^\s*(\d{3})\s?(\d{3})\s*$/.exec(text)
  return m ? m[1] + m[2] : null
}

/** An address with its https, or one of YouTube's without. */
const FIND = /(?:https?:\/\/|(?<![\w@./-])(?=(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/))[^\s<>"'`]+/gi
/** Another site's address with no https and nothing beside it. */
const BARE_ADDRESS = /^[\w-]+(?:\.[\w-]+)+\/\S*$/

function linksIn(text: string): string[] {
  return [...text.matchAll(FIND)].map(([found]) => {
    const link = found.replace(/[)\].,;:!?…»”’*_~|]+$/u, '')
    return /^https?:/i.test(link) ? link : `https://${link}`
  })
}

/** Of YouTube's own addresses, one that names many videos, or one that names none: a clip, a post, a link cut short by copying. */
function onYouTube(link: string): 'list' | 'noVideo' | null {
  try {
    const url = new URL(link)
    if (!/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(url.hostname)) return null
    return isCollection(url) ? 'list' : 'noVideo'
  } catch {
    return null
  }
}

/** The most videos taken from one message. */
export const LINKS_MAX = 3

export type Want =
  | { is: 'stop' }
  /** Start, which Telegram's own button sends, any other command but one that means "more", or somebody who asks what this is. */
  | { is: 'hello' }
  | { is: 'videos'; ids: string[]; more: boolean; question: string | null }
  | { is: 'list' }
  /** An address of YouTube's with no video in it. */
  | { is: 'noVideo' }
  | { is: 'elsewhere' }
  | { is: 'noWords' }
  | { is: 'clip' }
  /** "Thanks", "ok", a thumb: asked of the talk, the answer would be "I did not find this in the video." */
  | { is: 'chat' }
  | { is: 'question' }

/** Whole, so that "why did he stop?" stays a question. */
const STOP = /^\/?(?:(?:ok|okay|please|pls|plz|now|just|can you|could you)[\s,]+)*(?:stop|cancel)\b(?:[\s,]+(?:it|now|please|pls|plz|ok|okay|this|that|all|everything|stop|cancel|reading|the video|the reading))*[\s.!]*$/i
/**
 * "Send me the third one as a clip", "make a reel of that", "cut a short from
 * the start": an order. "Give me the main points of this short" is not one, nor
 * is a question about clips. "Short" is one only as a thing: "a short summary",
 * "make it short" are what people ask of any answer.
 */
const CLIP =
  /^(?:(?:please|pls|plz|can|could|will|would|you|now|and)\s+)*(?:(?:send|give|cut|make|create|export|share|get)\b.*(?<!\b(?:of|from|in|about)\s+(?:(?:this|the|that|my)\s+)?)(?:\b(?:clips?|reels?)\b|\b(?:a|an|the|one|\d+|some|this|that|youtube)\s+shorts?(?:\s+videos?)?(?=\W*$|\s+(?:from|of|about|with|for|on|please|pls|plz)\b))|clip\b)/i
const CHAT =
  /^(?:(?:ok(?:ay)?|k|hi+|hey+|hello+|yo|thanks?|thank (?:you|u)|thank(?:u|you)|thx|ty|tq|so much|a lot|very much|cool|nice|great|good|super|superb|perfect|wow|awesome|amazing|(?:good|great|nice) (?:job|work|one)|well done|bro|man|sir|dear|buddy|(?:ha){2,}h?|lol|h+m+|are you there|is it done|yes|yeah|no|bye|got it|good (?:morning|afternoon|evening|night)|namaste|धन्यवाद|शुक्रिया|नमस्ते|ధన్యవాదాలు|నమస్తే)(?:\s+|$))+$/iu
/** Asked of 3dit and not of the video. */
const WHAT_IS_THIS = /^(?:(?:please|pls|hi|hey|hello)\s+)*(?:help(?: me)?|start|who (?:are|r) (?:you|u)|what (?:can|do) (?:you|u) do|how does this work)(?:\s+(?:please|pls))?$/i

/*
 * Whether the words beside a link ask something. Most often they do not: they
 * are what YouTube's own Share wrote, a title or "Check out this video". A
 * question left out here is lost without a word to the person, so everything
 * that is a question when it is sent alone is one here, but for how a title or
 * a friend's note opens.
 */
const BEFORE_IT = /^(?:(?:please|pls|plz|and|or|also|so|then|hi|hey|hello|(?:in|from) (?:this|the|that)(?: (?:video|one|talk|podcast|link))?)\b[\s,:]*)+/i
const ASKS_TOO = /^(?:whom|summari[sz]e|i (?:want|need|would like|wanna)\b|i'd like|क्या|कौन|कब|कहाँ|कहां|कैसे|क्यों|कितना|कितने|ఏమి|ఎవరు|ఎందుకు|ఎలా|ఎప్పుడు|ఎక్కడ)(?:\s|$)/iu
const NOTE_OR_TITLE = /^(?:have a|give (?:it|this) a|some|every|everything (?:you|i|we))\b/i
function asksBeside(rest: string): boolean {
  if (/[?？؟]/.test(rest)) return true
  const words = rest.replace(/[’‘]/g, "'").replace(BEFORE_IT, '')
  if (NOTE_OR_TITLE.test(words)) return false
  return OPENS_LIKE_ONE.test(words) || ASKS_TOO.test(words) || asksIn(words).some(({ kind }) => kind === 'subject' || kind === 'best')
}

export function wantOf(message: Pick<PhoneMessage, 'text' | 'links'>): Want {
  const text = message.text.trim()
  const links = [...linksIn(text), ...message.links]
  const ids = [...new Set(links.map(youtubeId).filter((id): id is string => id !== null))]
  if (ids.length > 0) {
    const rest = text.replace(FIND, ' ').replace(/\s+/g, ' ').trim()
    return { is: 'videos', ids: ids.slice(0, LINKS_MAX), more: ids.length > LINKS_MAX, question: asksBeside(rest) ? rest : null }
  }
  if (links.length > 0) {
    const own = links.map(onYouTube)
    return { is: own.includes('list') ? 'list' : own.includes('noVideo') ? 'noVideo' : 'elsewhere' }
  }
  if (text === '') return { is: 'noWords' }
  if (STOP.test(text)) return { is: 'stop' }
  if (text.startsWith('/') && asksIn(text)[0]?.kind !== 'more') return { is: 'hello' }
  if (BARE_ADDRESS.test(text)) return { is: 'elsewhere' }
  if (CLIP.test(text)) return { is: 'clip' }
  const words = text.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  if (WHAT_IS_THIS.test(words)) return { is: 'hello' }
  return { is: words === '' || CHAT.test(words) ? 'chat' : 'question' }
}
