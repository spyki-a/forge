import type { PhoneStatus } from '@shared/phone'

type On = Extract<PhoneStatus, { is: 'on' }>
type Digits = Extract<PhoneStatus, { is: 'digits' }>

const on = (more: Partial<On> = {}): On => ({
  is: 'on',
  bot: 'priya_3dit_bot',
  phone: 'Priya',
  line: 'listening',
  reading: false,
  waiting: 0,
  ai: { label: 'LM Studio on this computer', here: true },
  stay: { on: false, held: 'no' },
  ...more
})
const digits = (more: Partial<Digits> = {}): Digits => ({ is: 'digits', bot: 'priya_3dit_bot', digits: '482913', wrong: false, ...more })

/**
 * Every state of Settings > Telegram, as main would say it, for the page
 * alone: no bot and no Telegram. Each has a recipe in the census
 * ('settings-telegram-<name>', the first one 'settings-telegram') and can be
 * put on screen by hand with `__forgePhoneStub.show('<name>')`.
 * tests/renderer/telegramPage.test.tsx holds that none is missing.
 */
export const PHONE_STATES = {
  off: { is: 'off' },
  closed: { is: 'closed' },
  checking: { is: 'checking' },
  'not-a-key': { is: 'off', problem: 'notAKey' },
  refused: { is: 'off', problem: 'refused' },
  webhook: { is: 'off', problem: 'webhook' },
  'no-answer': { is: 'off', problem: 'unreached' },
  'not-saved': { is: 'off', problem: 'disk' },
  digits: digits(),
  'digits-wrong': digits({ wrong: true }),
  'digits-over': digits({ digits: null, why: 'over' }),
  'digits-tries': digits({ digits: null, why: 'tries' }),
  'digits-unreached': digits({ digits: null, why: 'unreached' }),
  on: on(),
  starting: on({ line: 'starting' }),
  unreached: on({ line: 'unreached' }),
  'key-ended': on({ line: 'key' }),
  taken: on({ line: 'taken' }),
  disk: on({ line: 'disk' }),
  unreadable: on({ line: 'unreadable' }),
  blocked: on({ line: 'shut' }),
  twice: on({ line: 'twice' }),
  reading: on({ reading: true, waiting: 2 }),
  waiting: on({ waiting: 1 }),
  stay: on({ stay: { on: true, held: 'yes' } }),
  battery: on({ stay: { on: true, held: 'battery' } }),
  'stay-idle': on({ line: 'unreached', stay: { on: true, held: 'no' } }),
  // Windows, until it has been tried there.
  'no-switch': on({ stay: null }),
  hosted: on({ ai: { label: 'api.example.com', here: false } }),
  'no-ai': on({ ai: null }),
  'left-behind': on({ leftBehind: true }),
  // The tallest and the widest at once: Telegram's longest username and a long name.
  longest: on({
    bot: 'priya_and_arjun_wedding_film_bot',
    phone: 'Priya Venkata Lakshmi Narasimha Rao of Wedding Films Hyderabad',
    reading: true,
    waiting: 5,
    ai: { label: 'a-long-name-for-a-server.models.example.com', here: false },
    stay: { on: true, held: 'battery' }
  })
} as const satisfies Record<string, PhoneStatus>

export type PhoneStateName = keyof typeof PHONE_STATES
