import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as words from '@shared/phoneWords'
import { Computer, firstLines, pass, removeComputers, until, useClock, type Copy } from './fixtures/phoneComputer'
import { BREAD, SHOP, TEA, fakeReader, link } from './fixtures/phoneTalk'
import { KEY, PretendTelegram, type Fault, type Person } from './fixtures/pretendTelegram'

/*
 * What matters most: no message of the owner's is lost or left without an
 * answer, whatever happens in between, and nobody else ever hears a word. A
 * whole day of a person's messages, over bad internet, with 3dit closed, killed
 * and opened again; and one short chat killed at each of its steps in turn.
 */

beforeEach(() => useClock())
afterEach(() => {
  vi.useRealTimers()
  removeComputers()
})

/** The same numbers each time, so a day that fails can be looked at. */
function dice(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Bad internet: about one request in three goes wrong, in any of the ways there
 * are, but never two of one kind in a row: a message whose answer is lost twice
 * is given up (tests/phoneDoor.test.ts), or it might come for ever.
 */
function badLine(telegram: PretendTelegram, roll: () => number): { faults: number } {
  const seen = { faults: 0 }
  const bad = new Set<string>()
  telegram.faults.push((method) => {
    if (bad.delete(method) || roll() > 0.4) return null
    bad.add(method)
    seen.faults++
    const ways: Fault[] = ['offline', 'lost', 'unanswered', 'page', { code: 500 }, { code: 502 }, { code: 429, retryAfter: 3 }, { late: 4000 }, { late: 20_000 }]
    return ways[Math.floor(roll() * ways.length)]
  })
  return seen
}

/** What the person types, and the words by which its answer is known. */
const DAY: [text: string, answer: RegExp][] = [
  [link(BREAD), /^A morning in the bakery · Station Street/],
  ['what does he say about the yeast?', /Never put the salt straight on the yeast/],
  ['what are the final take aways ? or did they anything out politics?', /Flour costs nine percent more/],
  ['दादी ने नहीं कहा?', /नहीं, a loaf from yesterday/],
  ['which part is the funniest one?', /YouTube has no replay numbers/],
  ['who flew the zeppelin?', /I did not find this in the video/],
  ['https://www.youtube.com/playlist?list=PLmadeup', /playlist or a channel/],
  ['https://example.com/a-talk', /YouTube links only/],
  [`${link(TEA)} what about the window?`, /The window broke in the storm/],
  ['send me the third one as a clip', /cannot send clips/],
  ['thanks 🙏', /I am here/],
  [link('gone_talk_9'), /could not open this video/],
  [`have a look ${link(SHOP)}`, /^The talk called shop-talk-3/],
  ['and the price of flour?', /price of flour/],
  ['/help', /Connected to 3dit/]
]

/** Every message of the day has been answered: how often each answer came. */
function answersTo(person: Person, answer: RegExp): number {
  return person.heard.filter((m) => m.was.some((text) => text.replaceAll('\u2060', '').split('\n').some((line) => answer.test(line)))).length
}

describe('a whole day', () => {
  it.each(Array.from({ length: 24 }, (_, i) => i + 1))('over bad internet, with 3dit closed, killed and opened again: every message is answered, and nobody else hears a word (day %i)', async (seed) => {
    const roll = dice(seed)
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const stranger = pc.telegram.person(777, 'Somebody')
    let app: Copy = pc.open()
    app.phone.start()
    await pc.connected(app, priya)
    const line = badLine(pc.telegram, roll)

    let numbers = 90_000_000
    for (const [text] of DAY) {
      // Telegram's numbers begin again somewhere else after a quiet week, here always lower; and what it was told to forget it may say again.
      if (pc.telegram.waiting() === 0 && roll() < 0.15) pc.telegram.startNumbersAgain((numbers -= 1_000_000))
      pc.telegram.repeats = roll() < 0.1
      priya.send(text)
      if (roll() < 0.3) stranger.send(roll() < 0.5 ? pc.digits : link(BREAD))
      await pass(Math.floor(roll() * 40_000), 1000)
      if (roll() < 0.35) {
        // Killed, closed in good order, or the computer sleeps.
        const how = roll()
        if (how < 0.4) app.kill()
        else if (how < 0.7) pc.close(app)
        if (how < 0.7) {
          await pass(Math.floor(roll() * 90_000), 1000)
          app = pc.open()
          app.phone.start()
        } else {
          app.phone.sleep()
          await pass(20_000, 1000)
          app.phone.wake()
        }
      }
    }
    pc.telegram.repeats = false
    await until(() => pc.telegram.waiting() === 0 && pc.file()?.waiting.length === 0, 30 * 60_000, 2000)

    expect(line.faults).toBeGreaterThan(8)
    // One that was being answered at two of the kills is told so instead ("given up"), and the questions after such a link that there are no words of it: answers too.
    const missed = DAY.filter(([, answer]) => answersTo(priya, answer) === 0).map(([text]) => text)
    expect(missed.length, `${missed.join('\n')}\n\n${firstLines(priya).join('\n')}`).toBeLessThanOrEqual(answersTo(priya, /^Something went wrong on your computer|^I have no words of the last video you sent/))
    expect(stranger.heard).toEqual([])
    expect(pc.file()!.waiting).toEqual([])
    expect(pc.telegram.waiting()).toBe(0)
  })

  it('on good internet each is answered once, in the order it was sent', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    for (const [text] of DAY) {
      priya.send(text)
      await until(() => pc.file()!.waiting.length === 0 && pc.telegram.waiting() === 0)
    }
    expect(firstLines(priya)).toEqual([
      'Connected to 3dit on your computer.',
      'A morning in the bakery · Station Street · 8 min',
      'In “A morning in the bakery”:',
      'A morning in the bakery · Station Street · 8 min',
      'In “A morning in the bakery”:',
      'In “A morning in the bakery”:',
      'YouTube has no replay numbers for this video, so I cannot tell which part people like most.',
      words.NOT_FOUND,
      words.PLAYLIST,
      words.OTHER_SITE,
      'The talk called tea_talk_22 · Station Street · 8 min',
      'In “The talk called tea_talk_22”:',
      words.NO_CLIPS,
      words.CHATTER,
      words.problemWords('gone'),
      'The talk called shop-talk-3 · Station Street · 8 min',
      'In “The talk called shop-talk-3”:',
      'Connected to 3dit on your computer.'
    ])
    // Each is at least a second after the one before it, as Telegram asks.
    const sent = pc.telegram.calls.filter((c) => c.method === 'sendMessage' || c.method === 'editMessageText').map((c) => c.at)
    for (const [i, at] of sent.entries()) if (i > 0) expect(at - sent[i - 1]).toBeGreaterThanOrEqual(1100)
  })
})

describe('killed at any step', () => {
  /** A link, a question and a photo, sent while 3dit is closed; answered by a copy that is killed at `step`, then by the next. */
  async function chat(step: number): Promise<{ priya: Person; pc: Computer; steps: number }> {
    const reader = fakeReader()
    reader.ms = { read: 300, wish: 100, points: 300, answer: 200, second: 300 }
    const pc = new Computer(new PretendTelegram(), reader)
    const priya = pc.telegram.person(501, 'Priya')
    const first = pc.open()
    await pc.connected(first, priya)
    pc.close(first)
    priya.send(`${link(BREAD)} what about the salt?`)
    priya.send('and the price of flour?')
    priya.sendRaw({ photo: [{}] })
    const doomed = pc.open({}, step)
    doomed.phone.start()
    await until(() => !pc.alive.size || (pc.file()!.waiting.length === 0 && pc.telegram.waiting() === 0), 60_000, 300)
    const steps = doomed.steps()
    if (step === Infinity) return { priya, pc, steps }
    doomed.kill()
    const next = pc.open()
    next.phone.start()
    await until(() => pc.file()!.waiting.length === 0 && pc.telegram.waiting() === 0, 90_000, 300)
    return { priya, pc, steps }
  }
  const ANSWERS = [/^1:00 Before the doors open/, /Never put the salt/, /^4:00 .*price of flour/, /^I can read text only/]

  it('whichever step it is, all three are answered by the copy opened after it', async () => {
    const whole = await chat(Infinity)
    expect(ANSWERS.map((a) => answersTo(whole.priya, a))).toEqual([1, 1, 1, 1])
    expect(whole.steps).toBeGreaterThan(80)

    const often: Record<number, number> = {}
    for (let step = 1; step <= whole.steps; step++) {
      const { priya, pc } = await chat(step)
      const came = ANSWERS.map((a) => answersTo(priya, a))
      expect(Math.min(...came), `killed at step ${step}: ${JSON.stringify(firstLines(priya))}`).toBeGreaterThan(0)
      // Twice at worst: the phone had the answer and the disk did not know it yet.
      expect(Math.max(...came), `killed at step ${step}`).toBeLessThanOrEqual(2)
      const doubles = came.filter((n) => n > 1).length
      expect(doubles, `killed at step ${step}`).toBeLessThanOrEqual(1)
      often[doubles] = (often[doubles] ?? 0) + 1
      expect(pc.file()!.waiting).toEqual([])
      // Nothing half written stays, and the key is in its one file.
      expect(pc.files().sort()).toEqual(['phone/.lock', 'phone/phone.json', `phone/talks/${BREAD}.json`])
      removeComputers()
    }
    // A double is the rare one: only in the moment between the answer and the disk.
    expect(often[1] ?? 0).toBeLessThan((often[0] ?? 0) / 4)
  })

  it('while the phone is being paired: either nothing is connected, with no key on the disk, or it is and the phone hears so', async () => {
    const pair = async (step: number): Promise<number> => {
      const pc = new Computer()
      const priya = pc.telegram.person(501, 'Priya')
      const app = pc.open({}, step)
      void app.phone.connect(KEY)
      await until(() => pc.alive.size === 0 || app.status().is === 'digits', 20_000)
      priya.send(pc.digits)
      await until(() => pc.alive.size === 0 || (pc.file()?.waiting.length === 0 && priya.heard.length > 0), 20_000)
      const steps = app.steps()
      if (step === Infinity) return steps
      app.kill()
      const next = pc.open()
      next.phone.start()
      await pass(20_000)
      const status = next.status()
      if (status.is === 'on') {
        expect(status.line, `step ${step}`).toBe('listening')
        expect(answersTo(priya, /^Connected to 3dit/), `step ${step}`).toBeGreaterThan(0)
      } else {
        expect(status, `step ${step}`).toEqual({ is: 'off' })
        expect(pc.files().filter((f) => f !== 'phone/.lock'), `step ${step}`).toEqual([])
        expect(priya.heard).toEqual([])
      }
      pc.close(next)
      return steps
    }
    const steps = await pair(Infinity)
    expect(steps).toBeGreaterThan(15)
    for (let step = 1; step <= steps; step++) await pair(step)
  })

  it('a message that has ended 3dit twice is not begun a third time, and says so; the one after it is answered', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    let app = pc.open()
    await pc.connected(app, priya)
    priya.send(link(BREAD))
    priya.send('what about the salt?')
    for (let i = 0; i < 2; i++) {
      await until(() => pc.reader.asked.filter((a) => a === `read ${BREAD}`).length === i + 1)
      app.kill()
      app = pc.open()
      app.phone.start()
    }
    await until(() => pc.file()!.waiting.length === 0)
    expect(pc.reader.asked.filter((a) => a === `read ${BREAD}`)).toHaveLength(2)
    expect(answersTo(priya, /^Something went wrong on your computer/)).toBe(1)
    expect(app.log).toContain('given up')
    expect(answersTo(priya, /^I have no words of the last video you sent/)).toBe(1)
  })

  it('killed at the second thing a message asks: the first is not answered again', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    priya.send(`${link(BREAD)} what about the salt?`)
    await until(() => pc.reader.asked.some((a) => a.startsWith('answer')))
    app.kill()
    const next = pc.open()
    next.phone.start()
    await until(() => pc.file()!.waiting.length === 0)
    const once = ['Connected to 3dit on your computer.', 'A morning in the bakery · Station Street · 8 min', 'In “A morning in the bakery”:']
    expect(firstLines(priya)).toEqual(once)
    priya.send('what are the final take aways ? or did they anything out politics?')
    await until(() => pc.reader.asked.some((a) => a.startsWith('subject')))
    next.kill()
    const last = pc.open()
    last.phone.start()
    await until(() => pc.file()!.waiting.length === 0)
    expect(firstLines(priya)).toEqual([...once, ...once.slice(1)])
  })

  it('closed in good order in the middle of a video, as often as anybody likes: that is no try, and it is read in the end', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    let app = pc.open()
    await pc.connected(app, priya)
    priya.send(link(BREAD))
    for (let i = 0; i < 4; i++) {
      await until(() => pc.reader.asked.filter((a) => a === `read ${BREAD}`).length === i + 1)
      pc.close(app)
      app = pc.open()
      app.phone.start()
    }
    await until(() => pc.file()!.waiting.length === 0)
    // One "Got it", which became the points.
    expect(firstLines(priya)).toEqual(['Connected to 3dit on your computer.', 'A morning in the bakery · Station Street · 8 min'])
  })
})
