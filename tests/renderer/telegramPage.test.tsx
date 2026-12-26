import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import type { ConnectProblem, PhoneLine, PhoneStatus } from '@shared/phone'
import * as WORDS from '@shared/phonePageWords'
import { SETTINGS_PAGES } from '@shared/settingsPages'
import { linkToOpen } from '@shared/windowGuard'
import { cardPage, type Spot } from './cardPage'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * Settings > Telegram (components/settings/TelegramPage.tsx), drawn in the
 * settings window over the real store, in every state main can say
 * (harness/phoneStates.ts): its words, what can be pressed, the key's box, and
 * a double-click on a press that is gone by the second one. How it looks is the
 * harness page's; what main does with a press is tests/phoneIpc.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { SettingsWindow } = await import('../../src/renderer/src/components/SettingsWindow')
const { menuTextFocus } = await import('../../src/renderer/src/components/ui/cardKeys')
const { followPhone } = await import('../../src/renderer/src/phone')
const { PHONE_STATES } = await import('../../src/renderer/src/harness/phoneStates')
type StateName = keyof typeof PHONE_STATES
const STATES = Object.entries(PHONE_STATES) as [StateName, PhoneStatus][]
const OPEN = STATES.filter(([, status]) => status.is !== 'closed')

/** A made-up key of a real one's length and shape. */
const KEY = '8123456789:AAtestonlyMadeUpKeyForTheTests_12345678'

/** Main: each call it was given, by its name, and an answer when the test gives one. */
let asked: unknown[][] = []
let answers: { name: string; done: () => void; fail: () => void }[] = []
const main = new Proxy(
  {},
  {
    get:
      (_none, name: string) =>
      (...args: unknown[]) => {
        asked.push([name, ...args])
        return new Promise<void>((done, fail) => answers.push({ name, done, fail: () => fail(new Error(`Error invoking remote method '${name}': ${KEY}`)) }))
      }
  }
)

let page = cardPage()
/** What waits for 3dit to be the window in front again. */
let back = new Set<() => void>()
let card: Spot
let box: Spot & { value: string }
beforeEach(() => {
  asked = []
  answers = []
  page = cardPage()
  box = Object.assign(page.spot('the key box', [], { tag: 'input', type: 'password' }), { value: '' })
  card = page.spot('the window', [box], { tag: 'div' })
  vi.stubGlobal('document', page.document)
  vi.stubGlobal('MutationObserver', page.MutationObserver)
  back = new Set()
  const { addEventListener, removeEventListener } = page.window
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: () => void, capture?: boolean) => void (type === 'focus' ? back.add(fn) : addEventListener(type, fn, capture)),
    removeEventListener: (type: string, fn: () => void, capture?: boolean) => void (type === 'focus' ? back.delete(fn) : removeEventListener(type, fn, capture)),
    forge: main
  })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

const host = (el: El): unknown => {
  if ('data-phone-key' in el.props) return box
  if (!('data-settings-card' in el.props)) return null
  card.tabIndex = el.props.tabIndex as number | undefined
  return card
}
const say = (status: PhoneStatus): void => useEditor.getState().setPhoneStatus(status)
const open = (status: PhoneStatus): Mounted => {
  say(status)
  useEditor.getState().openSettingsAt('telegram')
  return mountTree(createElement(SettingsWindow, { onReport: () => undefined }), host)
}
/** What is under the cards: the page's own elements, after its box (cardRunner draws a parent before its children). */
const drawn = (m: Mounted): El[] => {
  m.render()
  const all = m.all()
  const at = all.findIndex((el) => 'data-settings-body' in el.props)
  expect(at).toBeGreaterThan(0)
  return all.slice(at + 1)
}
/** Each text on it that a person reads, one for every paragraph, heading, button and name. */
const lines = (m: Mounted): string[] =>
  drawn(m)
    .filter((el) => ['p', 'h3', 'button'].includes(String(el.type)) || (el.type === 'span' && 'aria-live' in el.props))
    .map((el) => wordsOf(el))
const buttons = (m: Mounted): [string, boolean][] => drawn(m).filter((el) => el.type === 'button').map((el) => [wordsOf(el), el.props.disabled !== true])
const the = (m: Mounted, mark: string): El => {
  const found = drawn(m).filter((el) => mark in el.props)
  expect(found, mark).toHaveLength(1)
  return found[0]
}
const button = (m: Mounted, says: string): El => {
  const found = drawn(m).filter((el) => el.type === 'button' && wordsOf(el) === says)
  expect(found, says).toHaveLength(1)
  return found[0]
}
/** A press as the browser makes it: a greyed button takes none, and the later click of a burst may be dropped before it lands. */
const press = (m: Mounted, at: El, detail = 1): boolean => {
  if (at.props.disabled || !page.press(detail)) return false
  fire(m, at, 'onClick', { detail })
  return true
}
const type = (m: Mounted, typed: string): void => {
  box.value = typed
  fire(m, the(m, 'data-phone-key'), 'onChange', { target: box })
}
const settle = async (m: Mounted): Promise<void> => {
  await new Promise((done) => setTimeout(done, 0))
  m.render()
}

describe('the states', () => {
  it('are all there: every problem, every line, each reason for no digits, each way it is held awake', () => {
    // Typed, so that a new one in shared/phone.ts does not compile until it is here.
    const problems: Record<ConnectProblem, true> = { notAKey: true, refused: true, webhook: true, unreached: true, disk: true }
    const lineNames: Record<PhoneLine, true> = { starting: true, listening: true, unreached: true, key: true, taken: true, disk: true, unreadable: true, shut: true, twice: true }
    const seen = STATES.map(([, status]) => status)
    const on = seen.filter((status) => status.is === 'on')
    expect([...new Set(seen.map((status) => status.is))].sort()).toEqual(['checking', 'closed', 'digits', 'off', 'on'])
    expect(seen.flatMap((status) => (status.is === 'off' && status.problem ? [status.problem] : [])).sort()).toEqual(Object.keys(problems).sort())
    expect([...new Set(on.map((status) => status.line))].sort()).toEqual(Object.keys(lineNames).sort())
    expect(new Set(on.map((status) => status.stay && `${status.stay.on} ${status.stay.held}`))).toEqual(new Set([null, 'false no', 'true yes', 'true battery', 'true no']))
    expect(seen.flatMap((status) => (status.is === 'digits' && status.digits === null ? [status.why] : []))).toEqual(Object.keys(WORDS.DIGITS_NONE))
    expect([on.some((s) => s.ai === null), on.some((s) => s.ai?.here === false), on.some((s) => s.leftBehind)]).toEqual([true, true, true])
  })

  it('no two say the same, and only a connected one asks main anything: how the phone is, once', () => {
    const said = new Map<string, string>()
    for (const [name, status] of OPEN) {
      // The one thing it is for is a switch that is not drawn, which the words show too.
      const words = JSON.stringify([lines(open(status)), status.is === 'on' && status.stay?.on])
      expect(said.get(words), name).toBeUndefined()
      said.set(words, name)
      expect(asked, name).toEqual(status.is === 'on' ? [['phoneStatus']] : [])
      asked = []
    }
  })

  it('off: what it is for, three steps, the key, and what must be known before the press', () => {
    const m = open(PHONE_STATES.off)
    expect(lines(m)).toEqual([
      WORDS.PHONE_TITLE,
      WORDS.PHONE_WHAT,
      WORDS.BOT_WHAT,
      ...WORDS.BOT_STEPS.flatMap(({ lead, lines: each }) => [lead, ...each]),
      WORDS.CONNECT,
      WORDS.BEFORE_CONNECT,
      WORDS.FETCHES_READER
    ])
    expect(drawn(m).filter((el) => el.type === 'li').map((el) => wordsOf(el)[0])).toEqual(['1', '2', '3'])
    expect(buttons(m)).toEqual([[WORDS.CONNECT, false]])
    expect(the(m, 'data-phone-key').props).toMatchObject({ type: 'password', placeholder: WORDS.KEY_PLACE })
    // Or the browser inside offers to keep it, and to fill it in again.
    expect(the(m, 'data-phone-key').props.autoComplete).toBe('off')
  })

  it.each([
    ['not-a-key', WORDS.CONNECT_PROBLEMS.notAKey],
    ['refused', WORDS.CONNECT_PROBLEMS.refused],
    ['webhook', WORDS.CONNECT_PROBLEMS.webhook],
    ['no-answer', WORDS.CONNECT_PROBLEMS.unreached],
    ['not-saved', WORDS.CONNECT_PROBLEMS.disk]
  ] as const)('%s: why, beside the box, brought into view, and the box can be used again', (name, why) => {
    const m = open(PHONE_STATES[name])
    const problem = the(m, 'data-phone-problem')
    expect([wordsOf(problem), problem.props.role]).toEqual([why, 'alert'])
    const seen: unknown[] = []
    ;(problem.props.ref as (el: unknown) => void)({ scrollIntoView: (how: unknown) => seen.push(how) })
    expect(seen).toEqual([{ block: 'nearest' }])
    expect(the(m, 'data-phone-key').props.disabled).toBe(false)
    expect(new Set(Object.values(WORDS.CONNECT_PROBLEMS)).size).toBe(5)
  })

  it('checking: nothing can be pressed or typed, and the last problem is not still said', () => {
    const m = open(PHONE_STATES.refused)
    say(PHONE_STATES.checking)
    expect(buttons(m)).toEqual([[WORDS.CHECKING_KEY, false]])
    expect(the(m, 'data-phone-key').props.disabled).toBe(true)
    expect(lines(m)).not.toContain(WORDS.CONNECT_PROBLEMS.refused)
    // Nor from the press on, before main has said that it is checking.
    say(PHONE_STATES.refused)
    type(m, KEY)
    press(m, button(m, WORDS.CONNECT))
    expect(buttons(m)).toEqual([[WORDS.CHECKING_KEY, false]])
    expect(lines(m)).not.toContain(WORDS.CONNECT_PROBLEMS.refused)
  })

  it('the digits: in two halves, which chat to send them in, and what went wrong', () => {
    const m = open(PHONE_STATES.digits)
    expect(lines(m)).toEqual([
      WORDS.DIGITS_TITLE,
      '482 913',
      'On your phone, open Telegram and search for @priya_3dit_bot. Press Start, then send it these six digits. They work for 10 minutes.',
      WORDS.NEW_DIGITS,
      WORDS.CANCEL
    ])
    say(PHONE_STATES['digits-wrong'])
    expect(lines(m)).toContain(WORDS.DIGITS_WRONG)
    // A leading nought is a digit.
    say({ ...PHONE_STATES.digits, digits: '004207' })
    expect(lines(m)).toContain('004 207')
    for (const [name, why] of [['digits-over', WORDS.DIGITS_NONE.over], ['digits-tries', WORDS.DIGITS_NONE.tries]] as const) {
      say(PHONE_STATES[name])
      expect(lines(m), name).toEqual([WORDS.DIGITS_TITLE, why, WORDS.NEW_DIGITS, WORDS.CANCEL])
    }
  })

  it('connected: with whom, that it listens, where to send, who answers, the switch, what is kept, Disconnect', () => {
    expect(lines(open(PHONE_STATES.on))).toEqual([
      'Connected with Priya',
      'Listening',
      'Send a YouTube link to @priya_3dit_bot.',
      'The AI it uses: LM Studio on this computer.',
      WORDS.STAY,
      WORDS.STAY_WORDS,
      WORDS.WORKS_WHILE,
      WORDS.KEPT_UNTIL,
      WORDS.DISCONNECT
    ])
  })

  it('a line that is not listening is never called so, says why, and asks for no link', () => {
    for (const [name, status] of OPEN) {
      if (status.is !== 'on' || status.leftBehind) continue
      const m = open(status)
      const said = lines(m)
      const [dot] = drawn(m).filter((el) => el.type === 'span' && String(el.props.className).includes('rounded-full'))
      const well = status.line === 'listening' || status.line === 'starting'
      expect([said.includes('Listening'), String(dot.props.className).includes('emerald')], name).toEqual([status.line === 'listening', status.line === 'listening'])
      expect(String(dot.props.className).includes('bg-red-'), name).toBe(!well)
      expect(said.some((words) => words.startsWith('Send a YouTube link')), name).toBe(well)
      if (!well) expect(said, name).toContain(WORDS.LINE_TROUBLE[status.line as keyof typeof WORDS.LINE_TROUBLE])
    }
    expect(new Set(Object.values(WORDS.LINE_TROUBLE)).size).toBe(7)
  })

  it('what it is doing: reading, how many wait, and no line while it rests', () => {
    expect([[true, 0], [true, 1], [true, 2], [false, 0], [false, 1], [false, 3]].map(([reading, waiting]) => WORDS.workWords(reading as boolean, waiting as number))).toEqual([
      'Reading a video for your phone.',
      'Reading a video for your phone. 1 more is waiting.',
      'Reading a video for your phone. 2 more are waiting.',
      null,
      '1 message from your phone is waiting.',
      '3 messages from your phone are waiting.'
    ])
    expect(wordsOf(the(open(PHONE_STATES.reading), 'data-phone-work'))).toBe('Reading a video for your phone. 2 more are waiting.')
    expect(drawn(open(PHONE_STATES.on)).filter((el) => 'data-phone-work' in el.props)).toEqual([])
  })

  it('who answers: an AI elsewhere is named with what goes there each time, and none is said with the way to one', () => {
    expect(wordsOf(the(open(PHONE_STATES.hosted), 'data-phone-ai'))).toBe('The AI it uses: api.example.com. The words of the video are sent there again with each question.')
    expect(wordsOf(the(open(PHONE_STATES.on), 'data-phone-ai'))).not.toContain('sent there')
    const m = open(PHONE_STATES['no-ai'])
    expect(lines(m)).toContain(WORDS.NO_AI)
    press(m, button(m, WORDS.OPEN_AI_MODELS))
    expect(useEditor.getState().settingsPage).toBe('ai')
    expect(page.press(2)).toBe(false)
    expect(WORDS.OPEN_AI_MODELS).toBe(`Open ${SETTINGS_PAGES[0].name}`)
  })

  it('who answers is looked at again as the page opens, and each time somebody comes back to 3dit while it is open', async () => {
    // Main finds out only when it is asked: LM Studio started a minute ago would stay "No AI answers now", and one closed a minute ago "The AI it uses".
    const m = open(PHONE_STATES['no-ai'])
    expect([asked, back.size]).toEqual([[['phoneStatus']], 1])
    m.render()
    back.forEach((run) => run())
    expect(asked).toEqual([['phoneStatus'], ['phoneStatus']])
    // An ask that fails says nothing, and changes nothing.
    answers.forEach((answer) => answer.fail())
    await settle(m)
    expect(lines(m)).toContain(WORDS.NO_AI)
    expect(lines(m)).not.toContain(WORDS.PHONE_FAILED)
    say(PHONE_STATES.on)
    m.render()
    back.forEach((run) => run())
    expect(asked).toHaveLength(3)
    m.unmount()
    expect(back.size).toBe(0)
  })

  it('the switch: on battery or not listening it says it does not hold, and only while it is on', () => {
    const held = (stay: Extract<PhoneStatus, { is: 'on' }>['stay']): unknown[] => {
      const m = open({ ...PHONE_STATES.on, stay })
      return [...drawn(m).filter((el) => el.props.role === 'switch').map((el) => el.props['aria-checked']), ...drawn(m).filter((el) => 'data-phone-not-held' in el.props).map((el) => wordsOf(el))]
    }
    expect(held({ on: true, held: 'yes' })).toEqual([true])
    expect(held({ on: true, held: 'battery' })).toEqual([true, WORDS.STAY_NOT_HELD.battery])
    expect(held({ on: true, held: 'no' })).toEqual([true, WORDS.STAY_NOT_HELD.no])
    expect(held({ on: false, held: 'battery' })).toEqual([false])
    expect(held(null)).toEqual([])
    expect(lines(open(PHONE_STATES['no-switch'])).some((words) => words.includes('asleep'))).toBe(false)
  })

  it('open twice: nothing to press here, for the other one has the key; left behind: only the way to try again', () => {
    expect(lines(open(PHONE_STATES.twice))).toEqual(['Connected with Priya', WORDS.LINE_TROUBLE.twice])
    expect(lines(open(PHONE_STATES['left-behind']))).toEqual([WORDS.LEFT_TITLE, WORDS.LEFT_WORDS, WORDS.LEFT_AGAIN])
  })

  it('a chat with no name is still somebody’s', () => {
    expect([WORDS.connectedWith('Priya'), WORDS.connectedWith(' ')]).toEqual(['Connected with Priya', 'Connected with your phone'])
  })
})

describe('the steps', () => {
  it('have one link, which opens in the browser through the window guard, pressable whole and no more than itself', () => {
    const m = open(PHONE_STATES.off)
    const links = drawn(m).filter((el) => el.type === 'a')
    expect(links.map((el) => [el.props.href, wordsOf(el)])).toEqual([['https://web.telegram.org', 'https://web.telegram.org']])
    const [{ props }] = links
    expect([props.target, props.rel]).toEqual(['_blank', 'noreferrer'])
    expect(linkToOpen(String(props.href))).toBe('https://web.telegram.org/')
  })

  it('name no button of t.me/BotFather, whose one button opens an app that may not be there: the chat is searched for, with its @ and its tick', () => {
    const steps = WORDS.BOT_STEPS.flatMap(({ lines: each }) => each).join('\n')
    expect(steps).toMatch(/Search for @BotFather, the one with the blue tick\./)
    expect(steps).not.toMatch(/t\.me|Open in Web/)
  })

  it('say what BotFather asks for, in its order, with a username it would take', () => {
    const steps = WORDS.BOT_STEPS.flatMap(({ lead, lines: each }) => [lead, ...each]).join('\n')
    const order = ['web.telegram.org', 'BotFather', 'Press Start', '/newbot', 'a name', 'a username', 'ends in bot', 'taken', 'long key', 'paste it here'].map((part) => steps.indexOf(part))
    expect(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]))).toBe(true)
    // Telegram's own rule (core.telegram.org/bots/features): 5 to 32 of a-z, 0-9 and _, ending in bot.
    const [, example] = /like (\w+)\./.exec(steps)!
    expect(example).toMatch(/^(?=.{5,32}$)[a-z][a-z0-9_]*bot$/i)
    // What is sent is typed as it stands there: nothing may stand straight after it.
    expect(steps).toMatch(/\/newbot$/m)
  })
})

describe('every word on it', () => {
  const texts = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : typeof value === 'object' && value !== null ? Object.values(value).flatMap(texts) : []
  const spoken = [...texts({ ...WORDS }), WORDS.digitsWords('b_bot'), WORDS.sendTo('b_bot'), WORDS.answersWords({ label: 'x', here: false })]

  it('is one a person knows: no word of the code’s, of Telegram’s makers’ or of the helper’s name in it', () => {
    expect(spoken.length).toBeGreaterThan(50)
    // By its name once, beside what it is: what is fetched from the internet can be looked up.
    expect(spoken.filter((words) => words.includes('yt-dlp'))).toEqual([WORDS.FETCHES_READER])
    expect(WORDS.FETCHES_READER).toContain('the small program that reads links (yt-dlp)')
    for (const words of spoken) expect(words).not.toMatch(/\b(tokens?|API|JSON|webhook|userData|null|undefined|errors?|sidecar|Python|poll\w*|process|folder)\b/i)
  })

  it('promises nothing about a closed window, which nobody has tried for hours yet, and no answer for sure', () => {
    for (const words of spoken) expect(words).not.toMatch(/close the window|closed window|always|never lost/i)
    expect(WORDS.WORKS_WHILE).toContain('It works while 3dit is open and this computer is awake.')
  })

  it('is short: no paragraph over 200 letters, no step over 120', () => {
    for (const words of spoken) expect(words.length, words).toBeLessThanOrEqual(200)
    for (const { lines: each } of WORDS.BOT_STEPS) for (const words of each) expect(words.length, words).toBeLessThanOrEqual(120)
  })
})

describe('the key’s box', () => {
  /** Everything React was given to draw, and what the store holds. */
  const held = (m: Mounted): string => {
    m.render()
    const seen = new Set<unknown>()
    return JSON.stringify([m.all().map((el) => el.props), useEditor.getState()], (name, value: unknown) => {
      if (name === 'ref') return undefined
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return undefined
        seen.add(value)
      }
      return value
    })
  }

  it('is the browser’s own: what is typed is in nothing React draws or keeps, not while it is typed and not after', async () => {
    const m = open(PHONE_STATES.off)
    const field = the(m, 'data-phone-key')
    // With either, React writes the words into the box's attribute.
    for (const name of ['value', 'defaultValue', 'title', 'name']) expect(name in field.props, name).toBe(false)
    type(m, KEY)
    expect(held(m)).not.toContain('AAtestonly')
    press(m, button(m, WORDS.CONNECT))
    expect(held(m)).not.toContain('AAtestonly')
    answers[0].fail()
    await settle(m)
    expect(lines(m)).toContain(WORDS.PHONE_FAILED)
    expect(held(m)).not.toContain('AAtestonly')
  })

  it('goes to main whole, as it was pasted, once, and is empty before main has answered', () => {
    const m = open(PHONE_STATES.off)
    // BotFather's whole message, its lines joined as the browser joins them in a box of one line.
    const pasted = `Done! Use this token to access the HTTP API: ${KEY} Keep your token secure `
    type(m, pasted)
    expect(press(m, button(m, WORDS.CONNECT))).toBe(true)
    expect([asked, box.value]).toEqual([[['phoneConnect', pasted]], ''])
    expect(buttons(m)).toEqual([[WORDS.CHECKING_KEY, false]])
    expect(the(m, 'data-phone-key').props.disabled).toBe(true)
  })

  it('sends nothing while it is empty or holds a space alone, by the button or by Enter', () => {
    const m = open(PHONE_STATES.off)
    const enter = (more = {}): void => fire(m, the(m, 'data-phone-key'), 'onKeyDown', { key: 'Enter', nativeEvent: { isComposing: false }, ...more })
    enter()
    type(m, '  ')
    enter()
    expect(buttons(m)).toEqual([[WORDS.CONNECT, false]])
    type(m, KEY)
    enter({ key: 'a' })
    enter({ nativeEvent: { isComposing: true } })
    expect(asked).toEqual([])
    expect(buttons(m)).toEqual([[WORDS.CONNECT, true]])
    enter()
    expect([asked, box.value]).toEqual([[['phoneConnect', KEY]], ''])
    // Again before main has answered, with something pasted meanwhile by a hand that was quicker than the page.
    box.value = KEY
    enter()
    expect(asked).toHaveLength(1)
  })

  it('can be used again when main could not be asked, and says nothing of why', async () => {
    const m = open(PHONE_STATES.off)
    type(m, KEY)
    press(m, button(m, WORDS.CONNECT))
    answers[0].fail()
    await settle(m)
    expect(wordsOf(the(m, 'data-phone-problem'))).toBe(WORDS.PHONE_FAILED)
    expect(buttons(m)).toEqual([[WORDS.CONNECT, false]])
    type(m, KEY)
    expect(press(m, button(m, WORDS.CONNECT))).toBe(true)
    expect(asked).toHaveLength(2)
  })

  it('keys pressed in it do what they do there and never reach the timeline, nor the Edit menu’s', () => {
    const m = open(PHONE_STATES.off)
    box.focus()
    for (const key of ['Backspace', 'Delete', 's', ' ', 'x', 'z', 'ArrowLeft', 'Home', 'Enter']) {
      expect(page.key(key, m, card), key).toEqual({ heard: false, prevented: false })
      expect(page.document.activeElement).toBe(box)
    }
    // Sent, the box is greyed and lets go of the focus: the window has it before the next key.
    type(m, KEY)
    fire(m, the(m, 'data-phone-key'), 'onKeyDown', { key: 'Enter', nativeEvent: { isComposing: false } })
    page.greyed(box)
    page.changed()
    expect(page.document.activeElement).toBe(card)
    expect(page.key('Backspace', m, card).heard).toBe(false)
    expect(menuTextFocus(null, useEditor.getState().settingsOpen)).toBe(true)
  })

  it('is read in two places: whether there is something in it, and the step that sends and empties it', () => {
    const path = resolve(__dirname, '../../src/renderer/src/components/settings/TelegramPage.tsx')
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const reads: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'value') {
        let at: ts.Node = node
        while (!ts.isCallExpression(at) && !ts.isBinaryExpression(at)) at = at.parent
        // `.trim()` is the call nearest to a `.value.trim()`: the comparison round it says what it is for.
        reads.push((ts.isCallExpression(at) && ts.isBinaryExpression(at.parent) ? at.parent : at).getText())
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    expect(reads).toEqual(["field.value.trim() === ''", 'window.forge.phoneConnect(field.value)', "field.value = ''", "e.target.value.trim() !== ''"])
    expect(file.getText()).not.toMatch(/console\./)
  })
})

describe('the presses', () => {
  /** With what a connected page asks as it opens out of the way. */
  const opened = (status: PhoneStatus): Mounted => {
    const m = open(status)
    asked = []
    answers = []
    return m
  }

  it.each([
    ['digits', WORDS.NEW_DIGITS, 'phoneDigits'],
    ['digits-over', WORDS.NEW_DIGITS, 'phoneDigits'],
    ['digits', WORDS.CANCEL, 'phoneCancel'],
    ['left-behind', WORDS.LEFT_AGAIN, 'phoneDisconnect']
  ] as const)('%s, %s: %s, once, and the next waits for main', async (name, says, call) => {
    const m = opened(PHONE_STATES[name])
    expect(press(m, button(m, says))).toBe(true)
    expect(asked).toEqual([[call]])
    expect(buttons(m).every(([, can]) => !can)).toBe(true)
    // The second click of a double-click lands on nothing, whatever stands there by then.
    expect(page.press(2)).toBe(false)
    answers[0].done()
    await settle(m)
    expect(buttons(m).every(([, can]) => can)).toBe(true)
    expect(lines(m)).not.toContain(WORDS.PHONE_FAILED)
  })

  it('Connect becomes the digits under the pointer, and the second click presses neither New digits nor Cancel', () => {
    const m = opened(PHONE_STATES.off)
    type(m, KEY)
    press(m, button(m, WORDS.CONNECT))
    say(PHONE_STATES.digits)
    expect(press(m, button(m, WORDS.CANCEL), 2)).toBe(false)
    expect(press(m, button(m, WORDS.NEW_DIGITS), 3)).toBe(false)
    expect(asked.map(([name]) => name)).toEqual(['phoneConnect'])
    // A press of its own is heard.
    expect(press(m, button(m, WORDS.NEW_DIGITS))).toBe(true)
  })

  it('Cancel brings back the box, empty', () => {
    const m = opened(PHONE_STATES.digits)
    press(m, button(m, WORDS.CANCEL))
    say(PHONE_STATES.off)
    expect(buttons(m)).toEqual([[WORDS.CONNECT, false]])
    expect(page.press(2)).toBe(false)
  })

  it('Disconnect asks first, brings its question into view, and a double-click on it answers nothing', async () => {
    const m = opened(PHONE_STATES.on)
    press(m, the(m, 'data-phone-disconnect'))
    expect(asked).toEqual([])
    expect(lines(m)).toContain(WORDS.DISCONNECT_ASK)
    expect(press(m, the(m, 'data-phone-disconnect-now'), 2)).toBe(false)
    expect(press(m, the(m, 'data-phone-disconnect'))).toBe(false)
    const seen: unknown[] = []
    ;(the(m, 'data-phone-ask').props.ref as (el: unknown) => void)({ scrollIntoView: (how: unknown) => seen.push(how) })
    expect(seen).toEqual([{ block: 'nearest' }])

    press(m, button(m, WORDS.STAY_CONNECTED))
    expect([asked, lines(m).includes(WORDS.DISCONNECT_ASK)]).toEqual([[], false])
    expect(page.press(2)).toBe(false)

    press(m, the(m, 'data-phone-disconnect'))
    press(m, the(m, 'data-phone-disconnect-now'))
    expect(asked).toEqual([['phoneDisconnect']])
    // It waits for a job to end: both presses are greyed and it says what it is doing.
    expect(buttons(m).slice(-2)).toEqual([[WORDS.DISCONNECTING, false], [WORDS.STAY_CONNECTED, false]])
    answers[0].fail()
    await settle(m)
    expect(lines(m)).toEqual(expect.arrayContaining([WORDS.PHONE_FAILED, WORDS.DISCONNECT_ASK]))
    press(m, the(m, 'data-phone-disconnect-now'))
    say(PHONE_STATES.off)
    expect(lines(m)[0]).toBe(WORDS.PHONE_TITLE)
    expect(page.press(2)).toBe(false)
  })

  it('a file that would not go: Disconnect says so, and is tried again with no question', () => {
    const m = opened(PHONE_STATES.on)
    press(m, the(m, 'data-phone-disconnect'))
    press(m, the(m, 'data-phone-disconnect-now'))
    say(PHONE_STATES['left-behind'])
    expect(lines(m)).not.toContain(WORDS.DISCONNECT_ASK)
    expect(lines(m)).toContain(WORDS.LEFT_WORDS)
  })

  it('the switch asks for the other of what main last said, so two quick presses are one wish', () => {
    const m = opened(PHONE_STATES.on)
    const flip = (): boolean => press(m, the(m, 'data-phone-stay'))
    flip()
    flip()
    say(PHONE_STATES.stay)
    m.render()
    flip()
    expect(asked).toEqual([['phoneStay', true], ['phoneStay', true], ['phoneStay', false]])
  })
})

describe('what main says of it', () => {
  const status = (): PhoneStatus | null => useEditor.getState().phoneStatus
  /** Main, as App has it when the window opens. */
  const forge = (): { say: (s: PhoneStatus) => void; answer: (s: PhoneStatus) => Promise<void>; refuse: () => Promise<void>; listening: () => number } => {
    const listeners = new Set<(s: PhoneStatus) => void>()
    let settleAsk: { done: (s: PhoneStatus) => void; fail: () => void }
    const first = new Promise<PhoneStatus>((done, fail) => (settleAsk = { done, fail: () => fail(new Error('no')) }))
    vi.stubGlobal('window', {
      forge: {
        phoneStatus: () => first,
        onPhoneChanged: (cb: (s: PhoneStatus) => void) => {
          listeners.add(cb)
          return () => listeners.delete(cb)
        }
      }
    })
    const soon = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
    return {
      say: (s) => listeners.forEach((cb) => cb(s)),
      answer: (s) => (settleAsk.done(s), soon()),
      refuse: () => (settleAsk.fail(), soon()),
      listening: () => listeners.size
    }
  }

  it('is asked for once and then followed, and an answer older than a change does not undo it', async () => {
    const asks = forge()
    const stop = followPhone()
    await asks.answer(PHONE_STATES.off)
    expect(status()).toEqual(PHONE_STATES.off)
    asks.say(PHONE_STATES.digits)
    expect(status()).toEqual(PHONE_STATES.digits)
    stop()
    expect(asks.listening()).toBe(0)

    const late = forge()
    followPhone()
    late.say(PHONE_STATES.on)
    await late.answer(PHONE_STATES.checking)
    expect(status()).toEqual(PHONE_STATES.on)
  })

  it('an ask that fails leaves the page that says it is not ready', async () => {
    useEditor.setState({ phoneStatus: null })
    const asks = forge()
    followPhone()
    await asks.refuse()
    expect(status()).toBeNull()
  })

  it('with the app’s bridge missing it is the page that says it is not ready, and no press is there to fail', async () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('queueMicrotask', () => undefined)
    const { installFallbackBridge } = await import('../../src/renderer/src/fallbackBridge')
    installFallbackBridge()
    expect(typeof followPhone()).toBe('function')
    await new Promise((done) => setTimeout(done, 0))
    expect(status()).toEqual({ is: 'closed' })
    for (const name of ['phoneConnect', 'phoneDigits', 'phoneCancel', 'phoneStay', 'phoneDisconnect'] as const) expect(() => (window.forge[name] as (x?: unknown) => unknown)(), name).toThrow('The app bridge did not load')
  })

  it('App follows it from its start', () => {
    const app = readFileSync(resolve(__dirname, '../../src/renderer/src/App.tsx'), 'utf8')
    expect([...app.matchAll(/^ {2}useEffect\(\(\) => followPhone\(\), \[\]\)$/gm)]).toHaveLength(1)
  })
})

/*
 * The census counts these rows on the harness page, which needs a browser. The
 * same rows are counted here against what the page draws in each state, so a
 * sentence changed without its row, or a row on a state that does not draw it,
 * fails without one.
 */
describe('the census’s rows of this page', () => {
  interface Row {
    label: string
    match: 'text' | 'title' | 'placeholder'
    home: string
    needs: string
    part?: true
    count?: number
  }
  const rows = (JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as Row[]).filter((row) => row.needs.startsWith('settings-telegram'))
  const census = readFileSync(resolve(__dirname, '../../src/renderer/src/harness/census.ts'), 'utf8')
  const norm = (text: string): string => text.replace(/\s+/g, ' ').trim()
  const WORD = /[\p{L}\p{N}]/u
  /** As census.ts has it: whole, or inside a longer text at a word's edge. */
  const fits = (text: string, row: Row): boolean => {
    if (text === row.label) return true
    if (!row.part) return false
    const at = text.indexOf(row.label)
    return at >= 0 && !(WORD.test(row.label[0]) && WORD.test(text[at - 1] ?? '')) && !(WORD.test(row.label.at(-1)!) && WORD.test(text[at + row.label.length] ?? ''))
  }

  it('there is a recipe for every state, and it shows that state', () => {
    for (const [name] of STATES) {
      const needs = name === 'off' ? 'settings-telegram' : `settings-telegram-${name}`
      expect(census.split(`\n  '${needs}': async () => telegram('${name}'),\n`), needs).toHaveLength(2)
    }
    expect(rows.length).toBeGreaterThan(60)
  })

  it('each is drawn in its state, as often as it says', () => {
    const wrong: string[] = []
    for (const needs of new Set(rows.map((row) => row.needs))) {
      const name = needs === 'settings-telegram' ? 'off' : needs.slice('settings-telegram-'.length)
      const m = open(name === 'disconnect' ? PHONE_STATES.on : PHONE_STATES[name as StateName])
      if (name === 'disconnect') press(m, the(m, 'data-phone-disconnect'))
      m.render()
      const own = (node: ReactNode): string[] => (Array.isArray(node) ? node.flatMap((n) => own(n as ReactNode)) : typeof node === 'string' || typeof node === 'number' ? [norm(String(node))] : [])
      const carriers = { text: m.all().flatMap((el) => own(el.props.children)), title: m.all().map((el) => el.props.title), placeholder: m.all().map((el) => el.props.placeholder) }
      for (const row of rows.filter((row) => row.needs === needs)) {
        const seen = carriers[row.match].filter((text) => typeof text === 'string' && fits(text, row)).length
        if (seen !== (row.count ?? 1)) wrong.push(`${row.label} [${needs}]: ${seen}, not ${row.count ?? 1}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('no sentence of the page is without one', () => {
    const unrowed: string[] = []
    for (const [name, status] of STATES) {
      // Said with a name or a number in it, which the fixture holds by its parts.
      const said = status.is === 'closed' ? [] : lines(open(status))
      for (const words of said) {
        if (/^\d{3} \d{3}$/.test(words)) continue
        if (!rows.some((row) => fits(norm(words), row) || (row.part && norm(words).includes(row.label)))) unrowed.push(`${name}: ${words}`)
      }
    }
    expect(unrowed).toEqual([])
  })
})
