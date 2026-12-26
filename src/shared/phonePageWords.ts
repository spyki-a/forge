import type { ConnectProblem, PhoneLine } from './phone'
import type { WhoAnswers } from './talk'

/**
 * Every word on Settings > Telegram (components/settings/TelegramPage.tsx).
 * What the phone hears is phoneWords.ts.
 *
 * The person does this once, and may never have heard of a bot. So one thing a
 * line, the words Telegram itself uses for what it will ask, and never "token"
 * or "API", which BotFather's own answer says.
 */

/* ------------------------------------------------------- making the bot */

export const PHONE_TITLE = 'Connect your phone'
export const PHONE_WHAT =
  'Send 3dit a YouTube link from Telegram on your phone. It sends back the key points, each with its time and the exact words. Then ask it about that video in your own words.'
export const BOT_WHAT = 'For that you make a bot: a chat of your own that 3dit answers in. It is free, and you do it once.'

/** A link is written whole, and is pressable on the page (SettingsPanel.tsx `linked`): no full stop straight after one. */
export const BOT_STEPS: readonly { lead: string; lines: readonly string[] }[] = [
  {
    lead: 'Open Telegram on this computer.',
    lines: ['Use its app if you have it here. If not, go to https://web.telegram.org and sign in with your phone.']
  },
  {
    lead: 'Make your bot.',
    lines: [
      // Not a link to t.me/BotFather: its one button opens Telegram's own app, which may not be on this computer (looked at 2026-12-26).
      "Search for @BotFather, the one with the blue tick. It is Telegram's own chat for making bots.",
      'Press Start, then send it /newbot',
      'It asks for a name. Send any name.',
      'It asks for a username. Send one word that ends in bot, like priya_3dit_bot. If that one is taken, send another.',
      'Made one before? Its key is still in the BotFather chat.'
    ]
  },
  {
    lead: 'Bring the key here.',
    lines: ['BotFather now sends you a message with a long key in it. Copy the key, or the whole message, and paste it here.']
  }
]

export const KEY_LABEL = 'Key'
export const KEY_PLACE = 'paste the key here'
export const CONNECT = 'Connect'
export const CHECKING_KEY = 'Checking the key…'
export const BEFORE_CONNECT =
  'Keep the key to yourself: whoever has it can read what you send. Telegram carries your messages and can read them. After this, a link from your phone is read without a press here.'
/** The one download of this app that needs no press (main/ingest/fresh.ts), so it is said before Connect. */
export const FETCHES_READER = 'If the small program that reads links (yt-dlp) is missing or too old, 3dit gets it from github.com.'

/** The box is empty by the time one of these shows, so each that can be tried again says to paste. */
export const CONNECT_PROBLEMS: Record<ConnectProblem, string> = {
  notAKey: 'That does not look like a key from BotFather. It is numbers, a colon, then a long row of letters. Copy it and paste it again.',
  refused: 'Telegram did not accept this key. Copy the whole key and paste it again.',
  webhook: 'This bot already works for another program. Make a new bot for 3dit.',
  unreached: 'Telegram did not answer. Check the internet, then paste the key again. It may also be blocked on this network.',
  disk: '3dit could not save the key. Is the disk full? Make some room, then paste it again.'
}

/** A press main could not do for a reason it did not name. Main's failed channels throw this one sentence too (main/ipc.ts). */
export const PHONE_FAILED = 'Something went wrong on this computer. Try again.'

/* ------------------------------------------------------- the six digits */

export const DIGITS_TITLE = 'One step left'
export const NEW_DIGITS = 'New digits'
export const CANCEL = 'Cancel'
export const CANCEL_TITLE = 'Forget the key and start again'
/** Three from one phone, and that phone is not read until there are new digits (TRIES_CHAT, main/phone/index.ts). */
export const DIGITS_WRONG = 'A wrong number came in. Type the six digits exactly. After three wrong ones, press New digits.'

/** Why there are none. */
export const DIGITS_NONE = {
  over: 'These digits ran out. Press New digits.',
  tries: 'Too many wrong tries. Press New digits.',
  unreached: 'Telegram did not answer. Check the internet, then press New digits. It may also be blocked on this network.'
} as const

export const digitsWords = (bot: string): string =>
  `On your phone, open Telegram and search for @${bot}. Press Start, then send it these six digits. They work for 10 minutes.`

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
  taken: 'Another computer or program is using this bot. Disconnect it there.',
  disk: '3dit could not save what your phone sent. Is the disk full?',
  unreadable: '3dit cannot read its own file yet. It keeps trying.',
  shut: 'Your phone blocked this chat. Open it in Telegram and press Start.',
  twice: '3dit is open twice, and the other one is listening. To disconnect your phone, use the other one.'
}

export const sendTo = (bot: string): string => `Send a YouTube link to @${bot}.`

/** What it is doing for the phone; null while that is nothing. */
export function workWords(reading: boolean, waiting: number): string | null {
  const more = waiting === 1 ? '1 more is waiting.' : `${waiting} more are waiting.`
  if (reading) return `Reading a video for your phone.${waiting > 0 ? ` ${more}` : ''}`
  if (waiting <= 0) return null
  return waiting === 1 ? '1 message from your phone is waiting.' : `${waiting} messages from your phone are waiting.`
}

/** The second sentence is said wherever the AI is not on this computer: it is what costs, and what leaves. */
export const answersWords = (ai: WhoAnswers): string =>
  `The AI it uses: ${ai.label}.${ai.here ? '' : ' The words of the video are sent there again with each question.'}`
export const NO_AI = "No AI answers now, so your phone gets only the video's own chapters."
export const OPEN_AI_MODELS = 'Open AI models'

export const STAY = 'Stay reachable while plugged in'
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
export const WORKS_WHILE =
  'It works while 3dit is open and this computer is awake. If a link gets no answer within a minute, 3dit is not listening. Telegram keeps what you send for one day.'
export const KEPT_UNTIL = '3dit keeps the words of the last 20 videos on this computer, until you Disconnect.'

export const DISCONNECT = 'Disconnect'
export const DISCONNECT_ASK =
  'Disconnect this phone? 3dit forgets the key, the phone and the videos it read for it. The chat and the bot stay in Telegram until you delete them there.'
export const STAY_CONNECTED = 'Stay connected'
export const DISCONNECTING = 'Disconnecting…'

/** Disconnected, and the file with the key would not go. The key can be ended without the file: /revoke is BotFather's own. */
export const LEFT_TITLE = 'Not fully disconnected'
export const LEFT_WORDS =
  '3dit no longer listens, but it could not delete its file with the key. It tries again when 3dit starts. To end the key yourself, send /revoke to BotFather in Telegram.'
export const LEFT_AGAIN = 'Try again'
