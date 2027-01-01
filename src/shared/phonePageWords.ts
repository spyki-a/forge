import type { ConnectProblem, PhoneLine } from './phone'
import type { WhoAnswers } from './talk'

/**
 * Every word on Settings > Telegram (components/settings/TelegramPage.tsx).
 * What the phone hears is phoneWords.ts.
 *
 * The person does this once, and may never have heard of a bot. So one line a
 * step, with the words Telegram itself uses, and never "token" or "API", which
 * BotFather's own answer says. Nothing else is explained (SettingsWindow.tsx).
 */

/* ------------------------------------------------------- making the bot */

export const PHONE_TITLE = 'Connect your phone'

/**
 * A link is written whole, and is pressable on the page (SettingsPanel.tsx
 * `linked`): no full stop straight after one, nor after /newbot, which is typed
 * as it stands. BotFather is no link: t.me's one button opens Telegram's own
 * app, which may not be on this computer (looked at 2026-12-26).
 */
export const BOT_STEPS: readonly string[] = [
  'Open Telegram here: its app, or https://web.telegram.org',
  'Search @BotFather (blue tick). Send /newbot then a name and a username that ends in bot.',
  'Paste the key it sends you here.'
]

export const KEY_LABEL = 'Key'
export const KEY_PLACE = 'paste the key here'
export const CONNECT = 'Connect'
export const CHECKING_KEY = 'Checking the key…'
/** Over Connect: what leaves this computer with that press. What is fetched for a link without one stands in the Privacy list (whatLeaves.ts). */
export const BEFORE_CONNECT = 'Keep the key private. Telegram can read these messages.'

/** The box is empty by the time one of these shows, so each that can be tried again says to paste. */
export const CONNECT_PROBLEMS: Record<ConnectProblem, string> = {
  notAKey: 'That is not a key from BotFather. It is numbers, a colon, then a long row of letters. Paste it again.',
  refused: 'Telegram did not accept this key. Copy all of it and paste it again.',
  webhook: 'This bot works for another program. Make a new one for 3dit.',
  unreached: 'Telegram did not answer. Check the internet, then paste the key again.',
  disk: '3dit could not save the key. Make some room on the disk, then paste it again.'
}

/** A press main could not do for a reason it did not name. Main's failed channels throw this one sentence too (main/ipc.ts). */
export const PHONE_FAILED = 'Something went wrong on this computer. Try again.'

/* ------------------------------------------------------- the six digits */

export const DIGITS_TITLE = 'One step left'
export const NEW_DIGITS = 'New digits'
export const CANCEL = 'Cancel'
export const CANCEL_TITLE = 'Forget the key and start again'
/** Three from one phone, and that phone is not read until there are new digits (TRIES_CHAT, main/phone/index.ts). */
export const DIGITS_WRONG = 'That number was wrong. After three wrong ones, press New digits.'

/** Why there are none. */
export const DIGITS_NONE = {
  over: 'These digits ran out. Press New digits.',
  tries: 'Too many wrong tries. Press New digits.',
  unreached: 'Telegram did not answer. Check the internet, then press New digits.'
} as const

export const digitsWords = (bot: string): string =>
  `On your phone, search @${bot} in Telegram, press Start and send these digits within 10 minutes.`

/** In two halves, as a person says them. */
export const digitsShown = (digits: string): string => `${digits.slice(0, 3)} ${digits.slice(3)}`

/* ----------------------------------------------------------- connected */

export const connectedWith = (phone: string): string => `Connected with ${phone.trim() || 'your phone'}`

export const LINE_WELL: Record<Extract<PhoneLine, 'starting' | 'listening'>, string> = {
  starting: 'Connecting…',
  listening: 'Listening'
}

export const LINE_TROUBLE: Record<Exclude<PhoneLine, 'starting' | 'listening'>, string> = {
  unreached: 'Telegram cannot be reached. 3dit tries again by itself.',
  key: 'Telegram does not accept this key any more. Disconnect, then connect with a new one.',
  taken: 'Another program is using this bot. Disconnect it there.',
  disk: '3dit could not save what your phone sent. Is the disk full?',
  unreadable: '3dit cannot read its own file yet. It keeps trying.',
  shut: 'Your phone blocked this chat. Open it in Telegram and press Start.',
  twice: '3dit is open twice. Use the other one.'
}

export const sendTo = (bot: string): string => `Send a YouTube link to @${bot}.`

/** What it is doing for the phone; null while that is nothing. */
export function workWords(reading: boolean, waiting: number): string | null {
  const more = waiting === 1 ? '1 more is waiting.' : `${waiting} more are waiting.`
  if (reading) return `Reading a video for your phone.${waiting > 0 ? ` ${more}` : ''}`
  if (waiting <= 0) return null
  return waiting === 1 ? '1 message from your phone is waiting.' : `${waiting} messages from your phone are waiting.`
}

/** The second sentence is said wherever the AI is not on this computer: it is what costs, and what leaves. A link too: its key points are asked for before anybody asks anything. */
export const answersWords = (ai: WhoAnswers): string => `AI: ${ai.label}${ai.here ? '' : ". Each link and each question sends it the video's words."}`
export const NO_AI = "No AI answers now: your phone gets only the video's own chapters."
export const OPEN_AI_MODELS = 'Open AI models'

export const STAY = 'Stay reachable while plugged in'
/** On the switch's title. */
export const STAY_WORDS =
  '3dit then keeps this computer from falling asleep by itself. The screen still goes dark. A closed lid, Sleep, or closing 3dit still stops it.'
/** On, and not held: `held` of PhoneStatus. */
export const STAY_NOT_HELD = {
  battery: 'On battery now, so this computer may fall asleep.',
  no: '3dit is not listening now, so this computer may fall asleep.'
} as const

/*
 * Nothing here about a closed window: on a Mac 3dit goes on without one, but
 * macOS may slow it, and nobody has tried that for hours yet.
 */
export const WORKS_WHILE = 'Works while 3dit is open.'
/** On Disconnect's title. */
export const KEPT_UNTIL = '3dit keeps the words of the last 20 videos on this computer, until you Disconnect.'

export const DISCONNECT = 'Disconnect'
export const DISCONNECT_ASK = 'Disconnect? 3dit forgets the key, the phone and what it read for it. The bot and the chat stay in Telegram.'
export const STAY_CONNECTED = 'Stay connected'
export const DISCONNECTING = 'Disconnecting…'

/** Disconnected, and the file with the key would not go. The key can be ended without the file: /revoke is BotFather's own. */
export const LEFT_TITLE = 'Not fully disconnected'
export const LEFT_WORDS =
  '3dit no longer listens, but could not delete its file with the key. Try again, or send /revoke to BotFather in Telegram to end the key.'
export const LEFT_AGAIN = 'Try again'
