import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PhoneStatus } from '@shared/phone'
import * as words from '@shared/phoneWords'
import { DIGITS_MS, TRIES_ALL, TRIES_CHAT } from '../src/main/phone'
import { DISK, type PhoneDisk } from '../src/main/phone/store'
import { acquireLock } from '../src/main/sidecar/lock'
import { Computer, firstLines, pass, removeComputers, until, useClock, type Copy } from './fixtures/phoneComputer'
import { BREAD, HERE, link } from './fixtures/phoneTalk'
import { BOT, KEY, nextFail } from './fixtures/pretendTelegram'

/*
 * The connection: made with a key and six digits, kept, shared by nobody, and
 * ended. What is done about each message is tests/phoneDesk.test.ts.
 */

/** How long the computer has been on; null where the system will not say (a sandbox). */
const system = vi.hoisted(() => ({ up: 3600 as number | null }))
vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>()
  return {
    ...os,
    uptime: () => {
      if (system.up === null) throw Object.assign(new Error('EPERM'), { code: 'ERR_SYSTEM_ERROR' })
      return system.up
    }
  }
})

beforeEach(() => useClock())
afterEach(() => {
  vi.useRealTimers()
  removeComputers()
  system.up = 3600
})

const SECRET = KEY.split(':')[1]
type On = Extract<PhoneStatus, { is: 'on' }>
const on = (copy: Copy): On => {
  const status = copy.status()
  expect(status.is).toBe('on')
  return status as On
}
/** Every file with the key in it. */
const withKey = (pc: Computer): string[] => pc.files().filter((f) => readFileSync(join(pc.home, f), 'utf8').includes(SECRET))
/** A disk that refuses while `refused.code` stands. */
function moody(refused: { code: string; jobs: (keyof PhoneDisk)[]; only?: RegExp }): PhoneDisk {
  return Object.fromEntries(
    Object.entries(DISK).map(([job, run]) => [
      job,
      (...args: string[]) => {
        if (refused.code && refused.jobs.includes(job as keyof PhoneDisk) && (refused.only ?? /./).test(args[0])) throw Object.assign(new Error(`made up ${args[0]}`), { code: refused.code })
        return (run as (...a: string[]) => unknown)(...args)
      }
    ])
  ) as unknown as PhoneDisk
}

describe('connecting', () => {
  it('a key, six digits on the page, the same six from the phone: connected, and the phone is told how it works', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya R')
    const done = app.phone.connect(`Use this token to access the HTTP API:\n${KEY}\nKeep it secure`)
    expect(app.status()).toEqual({ is: 'checking' })
    expect(app.phone.keys()).toEqual([KEY])
    await pass(1000)
    await done
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: '482913', wrong: false })
    // Until then the key is nowhere on the disk.
    expect(pc.files()).toEqual([])

    priya.send('/start')
    await pass(2000)
    expect(priya.heard).toEqual([])
    priya.send('482 913')
    await pass(3000)
    expect(on(app)).toMatchObject({ bot: BOT, phone: 'Priya R', line: 'listening', reading: false, waiting: 0, stay: { on: false, held: 'no' } })
    expect(priya.heard.map((m) => m.text)).toEqual([words.HELLO])
    expect(withKey(pc)).toEqual(['phone/phone.json'])
    // The page is told each step, and never the key or the chat's number.
    expect([...new Set(app.told.map((s) => s.is))]).toEqual(['checking', 'digits', 'on'])
    expect(JSON.stringify(app.told)).not.toMatch(new RegExp(`${SECRET}|501`))
    // It is said once, and not at the next start.
    pc.close(app)
    const next = pc.open()
    next.phone.start()
    await pass(60_000)
    expect(priya.heard).toHaveLength(1)
  })

  it('what is not a key asks Telegram nothing', async () => {
    const pc = new Computer()
    const app = pc.open()
    for (const bad of ['', 'hello', KEY.slice(0, 20)]) {
      await app.phone.connect(bad)
      expect(app.status()).toEqual({ is: 'off', problem: 'notAKey' })
    }
    await app.phone.connect(undefined as unknown as string)
    expect(app.status()).toEqual({ is: 'off', problem: 'notAKey' })
    expect(pc.telegram.calls).toEqual([])
  })

  it.each<[string, (pc: Computer) => void, PhoneStatus]>([
    ['a key Telegram does not know', (pc) => void (pc.telegram.key = `7123456789:${'x'.repeat(35)}`), { is: 'off', problem: 'refused' }],
    ['a bot that works for another program', (pc) => void (pc.telegram.webhook = 'https://shop.example/hook'), { is: 'off', problem: 'webhook' }],
    ['no internet', (pc) => nextFail(pc.telegram, 'getMe', 'offline'), { is: 'off', problem: 'unreached' }],
    ['Telegram blocked at the second step', (pc) => nextFail(pc.telegram, 'getWebhookInfo', 'lost'), { is: 'off', problem: 'unreached' }],
    ['and at the third', (pc) => nextFail(pc.telegram, 'getUpdates', 'page'), { is: 'off', problem: 'unreached' }],
    ['no answer at all', (pc) => nextFail(pc.telegram, 'getMe', 'unanswered'), { is: 'off', problem: 'unreached' }]
  ])('%s', async (_, make, is) => {
    const pc = new Computer()
    make(pc)
    const app = pc.open()
    void app.phone.connect(KEY)
    await pass(16_000)
    expect(app.status()).toEqual(is)
    expect(app.phone.keys()).toEqual([])
    expect(pc.files()).toEqual([])
    // The other program's way in is never taken away.
    expect(pc.telegram.count('deleteWebhook')).toBe(0)
  })

  it('Cancel: at once, at any step, and nothing is left or still asked', async () => {
    for (const after of [0, 5000]) {
      const pc = new Computer()
      if (after === 0) pc.telegram.faults.push(() => ({ late: 3000 }))
      const app = pc.open()
      void app.phone.connect(KEY)
      await pass(after)
      app.phone.cancel()
      expect(app.status()).toEqual({ is: 'off' })
      expect(app.phone.keys()).toEqual([])
      const asked = pc.telegram.calls.length
      await pass(60_000)
      expect(pc.telegram.calls.length).toBe(asked)
      expect(app.status()).toEqual({ is: 'off' })
      expect(pc.files()).toEqual([])
    }
  })

  it('a second press while the first is checked does nothing', async () => {
    const pc = new Computer()
    const app = pc.open()
    void app.phone.connect(KEY)
    void app.phone.connect('hello')
    await pass(1000)
    expect(app.status().is).toBe('digits')
    void app.phone.connect(KEY)
    await pass(1000)
    expect(pc.telegram.count('getMe')).toBe(1)
  })
})

describe('the six digits', () => {
  const digits = async (): Promise<{ pc: Computer; app: Copy }> => {
    const pc = new Computer()
    const app = pc.open()
    void app.phone.connect(KEY)
    await until(() => app.status().is === 'digits')
    return { pc, app }
  }

  it('are six, with their zeros, and not the same ones each time', async () => {
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const pc = new Computer()
      const app = pc.open({ newDigits: undefined })
      void app.phone.connect(KEY)
      await until(() => app.status().is === 'digits', 5000, 5)
      const status = app.status() as Extract<PhoneStatus, { is: 'digits' }>
      expect(status.digits).toMatch(/^\d{6}$/)
      seen.add(status.digits!)
      app.phone.cancel()
    }
    expect(seen.size).toBeGreaterThan(35)
  })

  it('a wrong number: the page says so, and whoever sent it hears nothing; three from one phone and it is not read any more', async () => {
    const { pc, app } = await digits()
    const stranger = pc.telegram.person(9, 'Somebody')
    const priya = pc.telegram.person(501, 'Priya')
    stranger.send('hello?')
    stranger.send('/start')
    await pass(2000)
    expect(app.status()).toMatchObject({ digits: '482913', wrong: false })
    for (let i = 0; i < TRIES_CHAT; i++) stranger.send(`00000${i}`)
    await pass(2000)
    expect(app.status()).toMatchObject({ digits: '482913', wrong: true })
    // Now even the right one is not read from there.
    stranger.send('482913')
    await pass(2000)
    expect(app.status().is).toBe('digits')
    // And a try is a message that is nothing but the number, or one could hold 585 of them.
    priya.send('482913 482914 482915')
    priya.send('my number is 482913')
    await pass(2000)
    expect(app.status().is).toBe('digits')
    priya.send('482913')
    await pass(3000)
    expect(on(app).phone).toBe('Priya')
    expect(stranger.heard).toEqual([])
    expect(app.log).toEqual([])
    // New digits, a new start for everybody.
  })

  it('thirty in all, from however many phones, and the digits are over', async () => {
    const { pc, app } = await digits()
    for (let i = 0; i < TRIES_ALL; i++) pc.telegram.person(1000 + i, 'x').send('111111')
    await pass(5000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: null, why: 'tries', wrong: false })
    const asked = pc.telegram.calls.length
    const priya = pc.telegram.person(501, 'Priya')
    priya.send('482913')
    await pass(60_000)
    // Nobody listens now.
    expect(pc.telegram.calls.length).toBe(asked)

    // New digits: what came meanwhile is thrown away first, the right number among it.
    pc.digits = '000111'
    priya.send('000111')
    void app.phone.newDigits()
    await pass(3000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: '000111', wrong: false })
    priya.send('000111')
    await pass(3000)
    expect(on(app).phone).toBe('Priya')
    expect(priya.heard).toHaveLength(1)
  })

  it('stand for ten minutes', async () => {
    const { pc, app } = await digits()
    await pass(DIGITS_MS - 3000, 5000)
    expect(app.status()).toMatchObject({ digits: '482913' })
    await pass(5000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: null, why: 'over', wrong: false })
    pc.telegram.person(501, 'Priya').send('482913')
    await pass(60_000)
    expect(app.status()).toMatchObject({ is: 'digits', digits: null })
    void app.phone.newDigits()
    await pass(1000)
    // The first ten minutes' clock does not end the second ones.
    await pass(DIGITS_MS - 60_000, 5000)
    expect(app.status()).toMatchObject({ digits: '482913' })
  })

  it('new ones while the old are shown: the old no longer work', async () => {
    const { pc, app } = await digits()
    pc.digits = '777777'
    void app.phone.newDigits()
    await pass(1000)
    const priya = pc.telegram.person(501, 'Priya')
    priya.send('482913')
    await pass(2000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: '777777', wrong: true })
    priya.send('777777')
    await pass(3000)
    expect(on(app).line).toBe('listening')
  })

  it('with no internet for new ones, that is said, and they can be asked for again', async () => {
    const { pc, app } = await digits()
    pc.telegram.faults.unshift(() => 'offline')
    void app.phone.newDigits()
    await pass(1000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: null, why: 'unreached', wrong: false })
    pc.telegram.faults.length = 0
    void app.phone.newDigits()
    await pass(1000)
    expect(app.status()).toMatchObject({ digits: '482913' })
  })

  it('a computer that slept does not make them last longer: older than ten minutes by the clock, they are over', async () => {
    const one = await digits()
    one.app.phone.sleep()
    vi.setSystemTime(Date.now() + DIGITS_MS + 1000)
    one.app.phone.wake()
    expect(one.app.status()).toEqual({ is: 'digits', bot: BOT, digits: null, why: 'over', wrong: false })
    // And where nobody says that it woke: the right number connects nothing.
    const two = await digits()
    vi.setSystemTime(Date.now() + DIGITS_MS + 1000)
    two.pc.telegram.person(501, 'Priya').send('482913')
    await pass(5000)
    expect(two.app.status()).toMatchObject({ is: 'digits', digits: null, why: 'over' })
    expect(two.pc.files()).toEqual([])
  })

  it('a name with marks that turn a line round is shown without them, from the first moment', async () => {
    const { pc, app } = await digits()
    await pc.connected(app, pc.telegram.person(501, 'Pri\u202eya'))
    expect(on(app).phone).toBe('Priya')
    expect(JSON.stringify(app.told)).not.toContain('\u202e')
  })

  it('a day of messages Telegram still holds uses up nothing: they are gone before the digits show', async () => {
    const pc = new Computer()
    const old = pc.telegram.person(9, 'Yesterday')
    for (let i = 0; i < 250; i++) old.send(i % 2 ? '482913' : '123456')
    const app = pc.open()
    void app.phone.connect(KEY)
    await pass(3000)
    expect(app.status()).toEqual({ is: 'digits', bot: BOT, digits: '482913', wrong: false })
    expect(pc.telegram.waiting()).toBe(0)
  })

  it('the key ended meanwhile, or another program took the bot', async () => {
    const one = await digits()
    one.pc.telegram.key = 'x'
    await pass(120_000)
    expect(one.app.status()).toEqual({ is: 'off', problem: 'refused' })
    const two = await digits()
    two.pc.telegram.webhook = 'https://shop.example'
    two.pc.telegram.person(1, 'x').send('hm')
    await pass(120_000)
    expect(two.app.status()).toEqual({ is: 'off', problem: 'webhook' })
  })

  it('the disk refuses the file: said, and nothing half made stays', async () => {
    for (const refused of [{ code: 'ENOSPC', job: 'write' }, { code: 'EPERM', job: 'rename' }, { code: 'EACCES', job: 'makeDir' }] as const) {
      const pc = new Computer()
      const app = pc.open({ disk: moody({ code: refused.code, jobs: [refused.job] }) })
      void app.phone.connect(KEY)
      await until(() => app.status().is === 'digits')
      pc.telegram.person(501, 'Priya').send('482913')
      await pass(3000)
      expect(app.status(), refused.job).toEqual({ is: 'off', problem: 'disk' })
      expect(withKey(pc), refused.job).toEqual([])
      expect(app.phone.keys()).toEqual([])
      app.phone.start()
      await pass(1000)
      expect(app.status().is, refused.job).toBe('off')
    }
  })
})

describe('who is heard', () => {
  it('the one phone. A stranger, a group and a bot are stepped over: no answer, no line, nothing written', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    await pass(2000)
    const before = readFileSync(join(pc.dir, 'phone.json'), 'utf8')
    const told = app.told.length
    const stranger = pc.telegram.person(9, 'Somebody')
    const chat = { id: 501, type: 'private' }
    const from = { id: 501, is_bot: false, first_name: 'Priya' }
    stranger.send(link(BREAD))
    stranger.send('482913')
    for (const message of [
      { message_id: 90, chat, from, text: 'a guest’s', guest_query_id: 'g' },
      { message_id: 91, chat, from, text: 'a shop’s', business_connection_id: 'b' },
      { message_id: 92, chat: { id: 501, type: 'group' }, from, text: 'a group’s' },
      { message_id: 93, chat, from: { ...from, is_bot: true }, text: 'a bot’s' }
    ])
      pc.telegram.push({ message })
    await pass(10_000)
    expect(pc.telegram.waiting()).toBe(0)
    expect(pc.telegram.calls.filter((c) => c.method !== 'getUpdates' && c.at > Date.now() - 10_000)).toEqual([])
    expect(readFileSync(join(pc.dir, 'phone.json'), 'utf8')).toBe(before)
    expect(app.told.length).toBe(told)
    expect(app.log).toEqual([])
    expect(stranger.heard).toEqual([])
    expect(priya.heard).toHaveLength(1)
  })

  it('a message that comes twice is answered once', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    pc.telegram.repeats = true
    priya.send('thanks')
    await pass(10_000)
    expect(firstLines(priya).filter((l) => l === words.CHATTER)).toHaveLength(1)
  })

  it('sixty messages, and what is kept to know them again stays short', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    priya.send(link(BREAD))
    await until(() => pc.file()!.waiting.length === 0)
    // Two hundred and more messages about the one video: the person's link, and an answer to each question.
    const file = pc.file()!
    pc.close(app)
    writeFileSync(join(pc.dir, 'phone.json'), JSON.stringify({ ...file, about: Array.from({ length: 200 }, (_, i) => [10_000 + i, BREAD]) }))
    const next = pc.open()
    next.phone.start()
    for (let i = 0; i < 60; i++) priya.send(i % 2 ? 'thanks' : 'what about the salt?')
    await until(() => pc.telegram.waiting() === 0 && pc.file()!.waiting.length === 0, 30 * 60_000)
    expect(pc.file()!.done).toHaveLength(50)
    expect(pc.file()!.about).toHaveLength(200)
  })

  it('an hour in which nothing comes: which AI answers is not asked, since LM Studio writes down every ask', async () => {
    const pc = new Computer()
    const app = pc.open()
    await pc.connected(app, pc.telegram.person(501, 'Priya'))
    await pass(1000)
    const asked = vi.spyOn(pc.reader, 'whoAnswers')
    await pass(3_600_000, 30_000)
    expect(on(app).line).toBe('listening')
    // Once, by `on` above.
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('Telegram’s numbers start again lower: still read', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    pc.telegram.startNumbersAgain(17)
    priya.send('thanks')
    await pass(35_000)
    expect(firstLines(priya)).toContain(words.CHATTER)
    expect(pc.file()!.next).toBe(18)
  })
})

describe('an installed app', () => {
  it('asks Telegram nothing, whatever is on the disk and whatever is pressed', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const dev = pc.open()
    await pc.connected(dev, priya)
    pc.close(dev)
    const asked = pc.telegram.calls.length
    const before = readFileSync(join(pc.dir, 'phone.json'), 'utf8')
    const app = pc.open({ open: false })
    app.phone.start()
    void app.phone.connect(KEY)
    void app.phone.newDigits()
    app.phone.cancel()
    app.phone.setStay(true)
    app.phone.sleep()
    app.phone.wake()
    void app.phone.disconnect()
    await pass(120_000)
    expect(app.status()).toEqual({ is: 'closed' })
    app.phone.stop()
    expect(pc.telegram.calls.length).toBe(asked)
    expect(readFileSync(join(pc.dir, 'phone.json'), 'utf8')).toBe(before)
    expect(app.told).toEqual([])
    expect(pc.power.held.size).toBe(0)
  })
})

describe('never connected', () => {
  it('asks nobody anything, makes no folder and holds no clock', async () => {
    const pc = new Computer()
    const app = pc.open()
    app.phone.start()
    await pass(5000)
    expect(app.status()).toEqual({ is: 'off' })
    expect(pc.telegram.calls).toEqual([])
    expect(pc.reader.asked).toEqual([])
    expect(existsSync(pc.dir)).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('Disconnect', () => {
  const connected = async (over: Parameters<Computer['open']>[0] = {}): Promise<{ pc: Computer; app: Copy; priya: ReturnType<Computer['telegram']['person']> }> => {
    const pc = new Computer()
    const app = pc.open(over)
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    return { pc, app, priya }
  }

  it('the whole folder is gone, and only it; then the phone hears goodbye, once; the same bot connects again', async () => {
    const { pc, app, priya } = await connected()
    writeFileSync(join(pc.home, 'notepad.json'), '{}')
    priya.send(link(BREAD))
    await until(() => pc.files().some((f) => f.includes(BREAD)))
    await app.phone.disconnect()
    expect(app.status()).toEqual({ is: 'off' })
    expect(pc.files()).toEqual(['notepad.json'])
    expect(existsSync(pc.dir)).toBe(false)
    await pass(10_000)
    expect(firstLines(priya).filter((l) => l === words.GOODBYE)).toHaveLength(1)
    expect(app.phone.keys()).toEqual([])
    expect(pc.power.held.size).toBe(0)
    const asked = pc.telegram.calls.length
    await pass(120_000)
    expect(pc.telegram.calls.length).toBe(asked)
    expect(pc.files()).toEqual(['notepad.json'])

    await pc.connected(app, priya)
    expect(on(app).line).toBe('listening')
  })

  it('in the middle of a video, whose reading will not stop at once: nothing comes back to the disk afterwards', async () => {
    const { pc, app, priya } = await connected()
    pc.reader.ms.read = 20_000
    pc.reader.deaf = true
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    let done = false
    void app.phone.disconnect().then(() => (done = true))
    // A second press waits for the same one.
    void app.phone.disconnect()
    expect(pc.reader.signals.at(-1)!.aborted).toBe(true)
    await pass(6000)
    expect(done).toBe(true)
    expect(pc.files()).toEqual([])
    // It wrote its captions there after all.
    mkdirSync(join(pc.dir, 'reading-abc'), { recursive: true })
    await pass(30_000)
    expect(existsSync(pc.dir)).toBe(false)
    expect(firstLines(priya).at(-1)).toBe(words.GOODBYE)
  })

  /* A press that writes nothing until the work has let go is no Disconnect when 3dit ends in between: the next start would listen again. */
  it('and 3dit killed at any step after it: the next start connects nothing, and has no key and no word of a video', async () => {
    const press = async (dieAt = Infinity): Promise<{ pc: Computer; from: number; to: number; priya: ReturnType<Computer['telegram']['person']> }> => {
      const pc = new Computer()
      const app = pc.open({}, dieAt)
      const priya = pc.telegram.person(501, 'Priya')
      await pc.connected(app, priya)
      priya.send(link(BREAD))
      await until(() => priya.heard.some((m) => m.text.includes(words.ASK_ME)))
      pc.reader.ms.read = 20_000
      pc.reader.deaf = true
      priya.send(link('tea_talk_22'))
      await until(() => pc.reader.asked.includes('read tea_talk_22'))
      const from = app.steps()
      void app.phone.disconnect()
      await pass(9000)
      const to = app.steps()
      app.kill()
      return { pc, from, to, priya }
    }
    const whole = await press()
    expect(whole.pc.files()).toEqual([])
    // Three steps make the mark: its folder, and before and after its write.
    expect(whole.to - whole.from).toBeGreaterThan(8)
    for (let step = whole.from + 3; step <= whole.to; step++) {
      const { pc, priya } = await press(step)
      const heard = priya.heard.length
      const next = pc.open()
      next.phone.start()
      await pass(5000)
      expect(next.status(), `step ${step}`).toEqual({ is: 'off' })
      expect(pc.files(), `step ${step}`).toEqual([])
      expect(next.phone.keys()).toEqual([])
      expect(priya.heard.length, `step ${step}`).toBe(heard)
      removeComputers()
    }
  })

  it('and connected again while the old reading still lets go: the new connection stays', async () => {
    const { pc, app, priya } = await connected()
    pc.reader.ms.read = 40_000
    pc.reader.deaf = true
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    void app.phone.disconnect()
    await pass(6000)
    await pc.connected(app, priya)
    await pass(60_000)
    expect(on(app).line).toBe('listening')
    expect(withKey(pc)).toEqual(['phone/phone.json'])
  })

  it('a goodbye that is never answered: the key leaves the memory after five seconds all the same', async () => {
    const { pc, app } = await connected()
    nextFail(pc.telegram, 'sendMessage', 'unanswered')
    void app.phone.disconnect()
    await pass(1000)
    expect(app.phone.keys()).toEqual([KEY])
    await pass(5000)
    expect(app.phone.keys()).toEqual([])
  })

  it('with no internet: gone at once all the same', async () => {
    const { pc, app } = await connected()
    pc.telegram.faults.unshift(() => 'offline')
    await pass(60_000)
    void app.phone.disconnect()
    await pass(100)
    expect(app.status()).toEqual({ is: 'off' })
    expect(existsSync(pc.dir)).toBe(false)
    await pass(10_000)
    expect(app.phone.keys()).toEqual([])
  })

  it('and 3dit closed at once, while the reading still lets go: the key is gone, not kept for the next start', async () => {
    const { pc, app, priya } = await connected()
    pc.reader.ms.read = 20_000
    pc.reader.deaf = true
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    void app.phone.disconnect()
    await pass(100)
    expect(withKey(pc)).toHaveLength(1)
    app.phone.stop()
    expect(pc.files()).toEqual([])
    await pass(10_000)
    expect(pc.files()).toEqual([])
  })

  it('a folder that will not go: said on the page, the key out of it, and pressed again it goes', async () => {
    const refused = { code: '', jobs: ['remove'] as (keyof PhoneDisk)[], only: /phone$/ }
    const { pc, app } = await connected({ disk: moody(refused) })
    refused.code = 'EBUSY'
    void app.phone.disconnect()
    await pass(2000)
    expect(on(app)).toMatchObject({ bot: BOT, phone: 'Priya', line: 'unreadable', leftBehind: true })
    expect(withKey(pc)).toEqual([])
    expect(app.log).toContain('the phone’s file could not be removed')
    const asked = pc.telegram.count('getUpdates')
    await pass(60_000)
    expect(pc.telegram.count('getUpdates')).toBe(asked)
    // The next start does it by itself, and connects nothing.
    refused.code = ''
    pc.close(app)
    const next = pc.open()
    next.phone.start()
    await pass(1000)
    expect(next.status()).toEqual({ is: 'off' })
    expect(existsSync(pc.dir)).toBe(false)
    expect(pc.telegram.count('getUpdates')).toBe(asked)
  })

  it('the file removed by hand while it listens is a Disconnect too, and it is not written again', async () => {
    const { pc, app, priya } = await connected()
    rmSync(join(pc.dir, 'phone.json'))
    priya.send('thanks')
    await pass(3000)
    expect(app.status()).toEqual({ is: 'off' })
    expect(existsSync(pc.dir)).toBe(false)
    expect(app.phone.keys()).toEqual([])
    const asked = pc.telegram.calls.length
    await pass(60_000)
    expect(pc.telegram.calls.length).toBe(asked)
  })
})

describe('two copies of 3dit', () => {
  it('one listens, the other says so and takes over within a quarter of a minute when the first closes', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const first = pc.open()
    await pc.connected(first, priya)
    const second = pc.open()
    second.phone.start()
    await pass(1000)
    expect(on(second)).toMatchObject({ line: 'twice', phone: 'Priya', bot: BOT, stay: null })
    // Disconnect is the first one's: it would write its file again.
    void second.phone.disconnect()
    await pass(40_000)
    expect(on(second).line).toBe('twice')
    expect(on(first).line).toBe('listening')
    expect(second.log).toEqual(['telegram: twice'])
    pc.close(first)
    await pass(16_000)
    expect(on(second).line).toBe('listening')
    priya.send('thanks')
    await pass(3000)
    expect(firstLines(priya)).toEqual(['Connected to 3dit on your computer.', words.CHATTER])
  })

  it('the first disconnects: the second is off too, and has no key', async () => {
    const pc = new Computer()
    const first = pc.open()
    await pc.connected(first, pc.telegram.person(501, 'Priya'))
    const second = pc.open()
    second.phone.start()
    await pass(1000)
    void first.phone.disconnect()
    await pass(20_000)
    expect(second.status()).toEqual({ is: 'off' })
    expect(second.phone.keys()).toEqual([])
    expect(existsSync(pc.dir)).toBe(false)
  })

  it('one opened before the other connected sees it when Connect is pressed there', async () => {
    const pc = new Computer()
    const second = pc.open()
    second.phone.start()
    await pass(1000)
    const first = pc.open()
    await pc.connected(first, pc.telegram.person(501, 'Priya'))
    void second.phone.connect(KEY)
    await pass(1000)
    expect(on(second).line).toBe('twice')
    expect(on(first).line).toBe('listening')
  })

  it('a lock from before the computer started is nobody’s, though its number is a running program’s', async () => {
    const pc = new Computer()
    const app = pc.open()
    await pc.connected(app, pc.telegram.person(501, 'Priya'))
    app.kill()
    // This process's own parent runs, and is not a copy of 3dit.
    const lock = (minutesAgo: number): void => writeFileSync(join(pc.dir, '.lock'), JSON.stringify({ pid: process.ppid, startedAt: Date.now() - minutesAgo * 60_000 }))
    const line = async (): Promise<string> => {
      const next = pc.open({ asksSystem: true })
      next.phone.start()
      await pass(1000)
      const { line } = on(next)
      pc.close(next)
      return line
    }
    lock(61)
    expect(await line()).toBe('listening')
    lock(59)
    expect(await line()).toBe('twice')
    // Where the computer will not say when it started, a running program's lock holds.
    system.up = null
    lock(61)
    expect(await line()).toBe('twice')
  })
})

describe('a quit', () => {
  it('is at once: nothing is asked, held or waited for afterwards, and a second word of it does nothing', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    app.phone.setStay(true)
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    app.phone.stop()
    app.phone.stop()
    expect(pc.reader.signals.at(-1)!.aborted).toBe(true)
    expect(pc.power.held.size).toBe(0)
    expect(pc.file()!.waiting).toMatchObject([{ tries: 0 }])
    expect(existsSync(join(pc.dir, '.lock'))).toBe(false)
    const asked = pc.telegram.calls.length
    await pass(1000)
    expect(vi.getTimerCount()).toBe(0)
    expect(pc.telegram.calls.length).toBe(asked)
  })
})

describe('the next start', () => {
  it('a file another program holds for a moment: said, nothing written over it, and picked up when it lets go', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    pc.close(app)
    const before = readFileSync(join(pc.dir, 'phone.json'), 'utf8')
    const refused = { code: 'EBUSY', jobs: ['read'] as (keyof PhoneDisk)[] }
    const next = pc.open({ disk: moody(refused) })
    next.phone.start()
    await pass(30_000)
    expect(on(next).line).toBe('unreadable')
    // And which AI would answer is looked up all the same: "No AI answers now" would not be true.
    await pass(100)
    expect(on(next).ai).toEqual(HERE)
    expect(next.log).toEqual(['telegram: unreadable'])
    expect(readFileSync(join(pc.dir, 'phone.json'), 'utf8')).toBe(before)
    refused.code = ''
    priya.send('thanks')
    await pass(8000)
    expect(on(next)).toMatchObject({ line: 'listening', phone: 'Priya' })
    expect(firstLines(priya)).toContain(words.CHATTER)
  })

  it('the file gone or damaged while 3dit was closed: not connected, and at that same start no key and no word of a video is left', async () => {
    for (const harm of [(file: string) => rmSync(file), (file: string) => writeFileSync(file, `{"key":"${KEY}`)]) {
      const pc = new Computer()
      const app = pc.open()
      const priya = pc.telegram.person(501, 'Priya')
      await pc.connected(app, priya)
      priya.send(link(BREAD))
      await until(() => pc.files().some((f) => f.includes(BREAD)) && pc.file()!.waiting.length === 0)
      pc.close(app)
      harm(join(pc.dir, 'phone.json'))
      const next = pc.open()
      next.phone.start()
      await pass(1000)
      expect(next.status()).toEqual({ is: 'off' })
      expect(pc.files()).toEqual([])
    }
  })

  it('what another copy saved between the look at the file and the lock counts: nothing is answered twice', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    pc.close(app)
    const file = pc.file()!
    const save = (waiting: unknown[], done: number[]): void => writeFileSync(join(pc.dir, 'phone.json'), JSON.stringify({ ...file, waiting, done }))
    save([{ id: 700, text: 'thanks', links: [], replyTo: null, tries: 0, step: 0, note: null }], [])
    const next = pc.open({
      lock: (root, fs, o) => {
        // The first copy answered it, and closed.
        save([], [700])
        return acquireLock(root, fs, { ...o, isAlive: () => false, settle: async () => undefined })
      }
    })
    next.phone.start()
    await pass(10_000)
    expect(on(next).line).toBe('listening')
    expect(firstLines(priya)).toEqual(['Connected to 3dit on your computer.'])
    expect(pc.file()!.done).toEqual([700])
  })

  it('a damaged file: not connected, and the page can connect again', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    mkdirSync(pc.dir, { recursive: true })
    writeFileSync(join(pc.dir, 'phone.json'), `{"key":"${KEY}`)
    const app = pc.open()
    app.phone.start()
    expect(app.status()).toEqual({ is: 'off' })
    expect(app.log).toEqual(['the phone’s file was damaged, and removed'])
    await pc.connected(app, priya)
    expect(withKey(pc)).toEqual(['phone/phone.json'])
  })

  it('what waited while 3dit was closed is not begun before Telegram answers: there may be no internet at all', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    priya.send(`${link(BREAD)} what about the salt?`)
    await until(() => pc.reader.asked.some((a) => a.startsWith('answer')))
    pc.close(app)
    pc.reader.asked.length = 0
    pc.telegram.faults.unshift(() => 'offline')
    const next = pc.open()
    next.phone.start()
    await pass(60_000)
    expect(pc.reader.asked).toEqual([])
    expect(on(next).line).toBe('unreached')
    pc.telegram.faults.length = 0
    await until(() => pc.file()!.waiting.length === 0)
    expect(firstLines(priya)).toEqual(['Connected to 3dit on your computer.', 'A morning in the bakery · Station Street · 8 min', 'In “A morning in the bakery”:'])
  })

  it('after days away the phone is told once, quietly: what is older than a day is not there any more', async () => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    pc.close(app)
    priya.send(link(BREAD))
    vi.setSystemTime(Date.now() + 3 * 86_400_000 + 60_000)
    const next = pc.open()
    next.phone.start()
    await pass(120_000)
    const away = priya.heard.filter((m) => m.text.startsWith('3dit was away'))
    expect(away.map((m) => [m.text, m.silent])).toEqual([[words.awayWords(3 * 86_400 + 60), true]])
    pc.close(next)
    const again = pc.open()
    again.phone.start()
    await pass(60_000)
    expect(priya.heard.filter((m) => m.text.startsWith('3dit was away'))).toHaveLength(1)
  })

  it.each([2016, 2036])('that is by Telegram’s clock: this computer’s may be ten years wrong (%i)', async (year) => {
    const pc = new Computer()
    const priya = pc.telegram.person(501, 'Priya')
    const app = pc.open()
    await pc.connected(app, priya)
    pc.close(app)
    vi.setSystemTime(new Date(year, 0, 1))
    pc.telegram.clockOff = new Date(2026, 11, 28, 10).getTime() - Date.now()
    const next = pc.open()
    next.phone.start()
    await pass(60_000)
    expect(on(next).line).toBe('listening')
    expect(priya.heard).toHaveLength(1)
  })
})

describe('trouble while it listens', () => {
  const connected = async (over: Parameters<Computer['open']>[0] = {}): Promise<{ pc: Computer; app: Copy; priya: ReturnType<Computer['telegram']['person']> }> => {
    const pc = new Computer()
    const app = pc.open(over)
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    return { pc, app, priya }
  }

  it('a full disk: Telegram keeps the message, the page says why, and it is answered when there is room', async () => {
    const refused = { code: '', jobs: ['write'] as (keyof PhoneDisk)[] }
    const { pc, app, priya } = await connected({ disk: moody(refused) })
    refused.code = 'ENOSPC'
    priya.send('thanks')
    await pass(25_000)
    expect(on(app).line).toBe('disk')
    expect(pc.telegram.waiting()).toBe(1)
    expect(priya.heard).toHaveLength(1)
    refused.code = ''
    await pass(12_000)
    expect(on(app).line).toBe('listening')
    expect(firstLines(priya).at(-1)).toBe(words.CHATTER)
    expect(pc.telegram.waiting()).toBe(0)
  })

  it('the person blocks the bot: said on the page; when they write again everything goes on', async () => {
    const { pc, app, priya } = await connected()
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.blocked = true
    await pass(20_000)
    expect(on(app).line).toBe('shut')
    expect(pc.file()!.waiting).toEqual([])
    priya.blocked = false
    priya.send('/start')
    await pass(5000)
    expect(on(app).line).toBe('listening')
    expect(firstLines(priya).at(-1)).toBe('Connected to 3dit on your computer.')
  })

  it('and what waited behind the work in hand is still there when they write again', async () => {
    const { pc, priya } = await connected()
    pc.reader.ms.read = 20_000
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.send(link('tea_talk_22'))
    await pass(5000)
    priya.blocked = true
    await pass(60_000)
    priya.blocked = false
    priya.send('thanks')
    await until(() => pc.telegram.waiting() === 0 && pc.file()!.waiting.length === 0, 600_000)
    expect(pc.reader.asked).toContain('read tea_talk_22')
    expect(firstLines(priya)).toContain('The talk called tea_talk_22 · Station Street · 8 min')
  })

  it('the key ended at BotFather, another reader, and no internet: each its own word on the page', async () => {
    const { pc, app } = await connected()
    pc.telegram.key = 'x'
    await pass(120_000)
    expect(on(app).line).toBe('key')
    const two = await connected()
    two.pc.telegram.webhook = 'https://shop.example'
    two.priya.send('hm')
    await pass(120_000)
    expect(on(two.app).line).toBe('taken')
    const three = await connected()
    three.pc.telegram.faults.unshift(() => 'offline')
    await pass(120_000)
    expect(on(three.app).line).toBe('unreached')
  })

  it('a window that is just closing throws when it is told: the phone is heard and answered all the same', async () => {
    const pc = new Computer()
    const app = pc.open({ changed: () => { throw new Error('Object has been destroyed') } })
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    priya.send(link(BREAD))
    await until(() => priya.heard.some((m) => m.text.includes(words.ASK_ME)))
    void app.phone.disconnect()
    await pass(1000)
    expect(app.status()).toEqual({ is: 'off' })
  })

  it('a night of bad internet is a few lines in the log, and none has the person’s in it', async () => {
    const { pc, app, priya } = await connected()
    for (let i = 0; i < 16; i++) {
      pc.telegram.faults.unshift(() => 'offline')
      await pass(10 * 60_000, 5000)
      pc.telegram.faults.shift()
      await pass(20 * 60_000, 5000)
    }
    priya.send(link('gone_talk_9'))
    pc.reader.cannot.set(BREAD, { ok: false, why: 'busy' })
    priya.send(link(BREAD))
    await pass(60_000)
    expect(app.log.length).toBeLessThan(20)
    expect(app.log).toContain('video not read: gone')
    expect(app.log).toContain('video not read: busy')
    for (const line of app.log) expect(line).toMatch(/^(?:telegram: (?:\w+|heard again after \d+ min)|video not read: \w+)$/)
  })
})

describe('staying reachable', () => {
  it('held while it is on, plugged in, and the phone can be heard; let go of otherwise', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    expect(pc.power.held.size).toBe(0)
    app.phone.setStay(true)
    expect(on(app).stay).toEqual({ on: true, held: 'yes' })
    expect(pc.power.held.size).toBe(1)

    pc.power.battery = true
    await pass(31_000)
    expect([on(app).stay, pc.power.held.size]).toEqual([{ on: true, held: 'battery' }, 0])
    pc.power.battery = false
    await pass(31_000)
    expect(pc.power.held.size).toBe(1)

    // No internet: an hour, since it may come back; then the computer is not kept awake for nothing.
    pc.telegram.faults.unshift(() => 'offline')
    await pass(30 * 60_000, 5000)
    expect(pc.power.held.size).toBe(1)
    await pass(35 * 60_000, 5000)
    expect([on(app).stay, pc.power.held.size]).toEqual([{ on: true, held: 'no' }, 0])
    pc.telegram.faults.shift()
    await pass(61_000)
    expect(pc.power.held.size).toBe(1)

    // The key refused: nothing can come.
    pc.telegram.key = 'x'
    await pass(120_000)
    expect([on(app).line, pc.power.held.size]).toEqual(['key', 0])
    pc.telegram.key = KEY
    await pass(11 * 60_000, 5000)
    expect(pc.power.held.size).toBe(1)

    // It is kept over a start, and a closed app holds nothing.
    pc.close(app)
    expect(pc.power.held.size).toBe(0)
    const next = pc.open()
    next.phone.start()
    await pass(2000)
    expect(on(next).stay).toEqual({ on: true, held: 'yes' })
    void next.phone.disconnect()
    await pass(2000)
    expect(pc.power.held.size).toBe(0)
  })

  it('blocked, or open twice: not held', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    app.phone.setStay(true)
    const second = pc.open()
    second.phone.start()
    await pass(1000)
    second.phone.setStay(true)
    expect(pc.power.held.size).toBe(1)
    priya.blocked = true
    priya.send('thanks')
    await pass(35_000)
    expect([on(app).line, pc.power.held.size]).toEqual(['shut', 0])
  })

  it('where it is not offered, the switch is not there and does nothing', async () => {
    const pc = new Computer()
    const app = pc.open({ power: null })
    await pc.connected(app, pc.telegram.person(501, 'Priya'))
    app.phone.setStay(true)
    expect(on(app).stay).toBeNull()
    expect(pc.file()!.stay).toBe(false)
  })

  it('the lid is closed in the middle of a reading: what failed over it is read once more', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    const read = pc.reader.readTalk
    for (const why of ['slow', 'offline'] as const) {
      let n = 0
      pc.reader.readTalk = async (id, o) => {
        const got = await read(id, o)
        return n++ === 0 ? { ok: false, why } : got
      }
      const id = why === 'slow' ? BREAD : 'tea_talk_22'
      priya.send(link(id))
      await until(() => pc.reader.asked.includes(`read ${id}`))
      app.phone.sleep()
      vi.setSystemTime(Date.now() + 3 * 3_600_000)
      app.phone.wake()
      await until(() => pc.file()!.waiting.length === 0)
      expect(n, why).toBe(2)
      expect(priya.heard.at(-1)!.text, why).toContain(words.ASK_ME)
    }
  })

  it('the computer sleeps and wakes: a link sent meanwhile is begun at once', async () => {
    const pc = new Computer()
    const app = pc.open()
    const priya = pc.telegram.person(501, 'Priya')
    await pc.connected(app, priya)
    app.phone.sleep()
    priya.send(link(BREAD))
    vi.setSystemTime(Date.now() + 3 * 3_600_000)
    app.phone.wake()
    await pass(1000)
    expect(pc.reader.asked).toContain(`read ${BREAD}`)
  })
})
