/**
 * The phone beside 3dit: a person's own Telegram bot carries a YouTube link in
 * and the words of the video back (Settings > Telegram). What crosses between
 * main and the page. Types and channel names only: the page's words are in
 * src/shared/phonePageWords.ts, the phone's in src/shared/phoneWords.ts.
 *
 * THE KEY never crosses back. The page sends it once, with `phone:connect`,
 * and from then on it is main's alone (userData/phone/phone.json).
 *
 * THIS FILE IMPORTS TYPES ONLY (tests/importRings.test.ts).
 */
import type { WhoAnswers } from './talk'

export const PHONE_STATUS = 'phone:status'
export const PHONE_CONNECT = 'phone:connect'
export const PHONE_DIGITS = 'phone:digits'
export const PHONE_CANCEL = 'phone:cancel'
export const PHONE_STAY = 'phone:stay'
export const PHONE_DISCONNECT = 'phone:disconnect'
/** Main to the page, with a whole new PhoneStatus. */
export const PHONE_CHANGED = 'phone:changed'

/** Why Connect did not work. */
export type ConnectProblem =
  | 'notAKey'
  | 'refused'
  /** The bot already works for another program; 3dit never takes it over. */
  | 'webhook'
  | 'unreached'
  | 'disk'

export type PhoneLine =
  | 'starting'
  | 'listening'
  | 'unreached'
  /** Telegram does not accept the key any more. */
  | 'key'
  /** Another program or computer reads this bot. */
  | 'taken'
  /** What the phone sent could not be saved, so it was not taken from Telegram either. */
  | 'disk'
  /** 3dit's own file is held by something else for now. */
  | 'unreadable'
  /** The person blocked the bot on the phone. */
  | 'shut'
  /** Another copy of 3dit on this computer is listening. */
  | 'twice'

export type PhoneStatus =
  /** An installed app, for now: the page says "Not ready yet." and Telegram is never asked. */
  | { is: 'closed' }
  | { is: 'off'; problem?: ConnectProblem }
  | { is: 'checking' }
  | {
      is: 'digits'
      bot: string
      /** Six digits, or null when there are none now. */
      digits: string | null
      /** Why not: they ran out, too many wrong ones came, or Telegram did not answer when new ones were asked for. */
      why?: 'over' | 'tries' | 'unreached'
      /** Somebody sent a wrong number since these digits were shown. */
      wrong: boolean
    }
  | {
      is: 'on'
      bot: string
      /** The name of the person's own chat. */
      phone: string
      line: PhoneLine
      reading: boolean
      waiting: number
      /** Who would answer now; null when no AI does. */
      ai: WhoAnswers | null
      /** "Stay reachable while plugged in": null where the switch is not drawn (Windows, until it was tried there). */
      stay: { on: boolean; held: 'yes' | 'battery' | 'no' } | null
      /** Disconnect could not remove the file that holds the key; it is tried again when 3dit starts. */
      leftBehind?: boolean
    }
