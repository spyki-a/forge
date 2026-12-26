import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReadProblem } from '@shared/talk'
import * as words from '@shared/phoneWords'
import { Computer, firstLines, pass, removeComputers, until, useClock, type Copy } from './fixtures/phoneComputer'
import { BEST, BREAD, HERE, SHOP, TEA, fakeReader, link, pointsOf, talk } from './fixtures/phoneTalk'
import { PretendTelegram, nextFail, type Person } from './fixtures/pretendTelegram'

/** What is done about each message, as the phone sees it. */

beforeEach(() => useClock())
afterEach(() => {
  vi.useRealTimers()
  removeComputers()
})

interface Chat {
  pc: Computer
  app: Copy
  priya: Person
  /** Everything after "Connected to 3dit". */
  heard: () => string[]
  answered: () => Promise<void>
}
async function chat(over: Parameters<Computer['open']>[0] = {}, talks?: Parameters<typeof fakeReader>[0]): Promise<Chat> {
  const pc = new Computer(new PretendTelegram(), fakeReader(talks))
  const app = pc.open(over)
  const priya = pc.telegram.person(501, 'Priya')
  await pc.connected(app, priya)
  return {
    pc,
    app,
    priya,
    heard: () => firstLines(priya).slice(1),
    answered: () => until(() => pc.telegram.waiting() === 0 && pc.file()!.waiting.length === 0, 30 * 60_000)
  }
}
const HEAD = 'A morning in the bakery · Station Street · 8 min'
const TEA_HEAD = 'The talk called tea_talk_22 · Station Street · 8 min'
const IN = 'In “A morning in the bakery”:'
const IN_TEA = 'In “The talk called tea_talk_22”:'

describe('a link', () => {
  it('one message, from "Got it" to the key points', async () => {
    const { priya, pc, answered, app } = await chat()
    priya.send(link(BREAD))
    await pass(1500)
    expect(priya.heard.at(-1)!.text).toBe('Got it. Reading the video…')
    expect(app.status()).toMatchObject({ reading: true, waiting: 0 })
    await answered()
    expect(priya.heard).toHaveLength(2)
    expect(priya.heard[1].was.map((t) => t.split('\n')[0].replaceAll('\u2060', ''))).toEqual(['Got it. Reading the video…', 'A morning in the bakery · 8 min. Looking for the key points…', HEAD])
    expect(priya.heard[1].text).toContain('The dough needs three hours, so the day begins at four.')
    // Words it has already are not sent again: an edit is a second in which nothing else goes out.
    expect(pc.telegram.count('editMessageText')).toBe(2)
    expect(app.status()).toMatchObject({ reading: false, waiting: 0 })
  })

  it('the same one again: the points are sent as they were, and nobody is asked anything', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    pc.reader.asked.length = 0
    priya.send(link(BREAD))
    await answered()
    expect(heard()).toEqual([HEAD, HEAD])
    expect(pc.reader.asked).toEqual([])
  })

  it.each<[ReadProblem, number | undefined]>([['gone', undefined], ['signIn', undefined], ['busy', undefined], ['offline', undefined], ['slow', undefined], ['live', undefined], ['long', 18_000], ['tooMuch', undefined], ['noCaptions', undefined], ['noLanguage', undefined], ['tool', undefined], ['unknown', undefined]])('that cannot be read (%s): its sentence, in place of "Got it"', async (why, length) => {
    const { priya, pc, app, answered } = await chat()
    pc.reader.cannot.set(BREAD, { ok: false, why, ...(length ? { length } : {}) })
    priya.send(link(BREAD))
    await answered()
    expect(priya.heard.slice(1).map((m) => m.text)).toEqual([words.problemWords(why, length)])
    expect(app.log).toEqual([`video not read: ${why}`])
    // The next one is read.
    priya.send(link(TEA))
    await answered()
    expect(firstLines(priya).at(-1)).toBe(TEA_HEAD)
  })

  it('after one that could not be read, or was stopped, a question is not answered from the video before it, and is told how to ask about that', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    priya.send(link('gone_talk_9'))
    await answered()
    priya.send('what about the salt?')
    await answered()
    expect(heard()).toEqual([HEAD, words.problemWords('gone'), words.NO_WORDS])
    // As it says: a reply to the older one.
    priya.send('what about the salt?', { reply_to_message: { message_id: priya.heard[1].id } })
    await answered()
    expect(heard().at(-1)).toBe(IN)
    pc.reader.ms.read = 600_000
    priya.send(link(TEA))
    await until(() => pc.reader.asked.includes(`read ${TEA}`))
    priya.send('stop')
    await answered()
    priya.send('what about the salt?')
    await answered()
    expect(heard().at(-1)).toBe(words.NO_WORDS)
  })

  it('with nothing but its own title beside it, as Share writes one: no question is made of that', async () => {
    const name = 'How to Wait, and Why I Left the City'
    const { priya, pc, heard, answered } = await chat({}, { [BREAD]: talk(BREAD, { title: name }) })
    priya.send(`${name}\n${link(BREAD)}`)
    await answered()
    expect(heard()).toHaveLength(1)
    expect(pc.reader.asked.filter((a) => a.startsWith('answer'))).toEqual([])
    priya.send(`${link(BREAD)} How long do I wait?`)
    await answered()
    expect(pc.reader.asked.filter((a) => a.startsWith('answer'))).toEqual([`answer ${BREAD}: How long do I wait?`])
  })

  it('a chapter’s name of 5,000 letters: the points arrive all the same', async () => {
    const { priya, pc, heard, answered } = await chat()
    pc.reader.points = (t) => ({ ok: true, points: [{ ...pointsOf(t)[0], name: 'n'.repeat(5000) }] })
    priya.send(link(BREAD))
    await answered()
    expect(heard()).toEqual([HEAD])
    expect(priya.heard[1].text).toContain('The dough needs three hours')
  })

  it('three in one message: three times the points, each its own message; the rest is said to be left', async () => {
    const { priya, heard, answered } = await chat()
    priya.send([BREAD, TEA, SHOP, 'fourth_vid4'].map(link).join('\n'))
    await answered()
    expect(heard().sort()).toEqual([HEAD, words.FIRST_THREE, 'The talk called shop-talk-3 · Station Street · 8 min', TEA_HEAD].sort())
    expect(priya.heard.find((m) => m.text.includes('shop'))!.was[0]).toBe(words.READING_NEXT)
  })

  it('with a question beside it: the points, then the answer; a wish for the main points is what a link gets anyway', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(`${link(BREAD)} what about the salt?`)
    await answered()
    expect(heard()).toEqual([HEAD, IN])
    // Who answers is chosen once, for all of it: never a server elsewhere in the middle.
    expect(pc.reader.asked.filter((a) => a === 'job')).toHaveLength(1)
    priya.send(`${link(TEA)} what are the main points?`)
    await answered()
    expect(heard().slice(2)).toEqual([TEA_HEAD])
    // The question beside a link that cannot be read has no answer of its own: why is said already.
    priya.send(`${link('gone_talk_9')} what about the salt?`)
    await answered()
    expect(heard().slice(3)).toEqual([words.problemWords('gone')])
    expect(pc.reader.asked.filter((a) => a.startsWith('answer'))).toHaveLength(1)
  })

  it('and as an answer to an older message: the question is about the link', async () => {
    const { priya, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    priya.send(`${link(TEA)} what about the salt?`, { reply_to_message: { message_id: priya.heard[1].id } })
    await answered()
    expect(heard()).toEqual([HEAD, TEA_HEAD, IN_TEA])
  })

  it('no AI: the video’s own chapters, and the points once there is one', async () => {
    const { priya, pc, app, answered } = await chat()
    pc.reader.who = null
    priya.send(link(BREAD))
    await answered()
    expect(priya.heard[1].text).toMatch(/0:00 Before the doors open[^]*The AI on your computer is not answering, so these are the video's own chapters\. Open LM Studio or Ollama there and send the link again\.$/)
    expect(app.log).toEqual(['no key points: none'])
    expect(app.status()).toMatchObject({ ai: null })
    // Not kept as if they were the points.
    pc.reader.who = HERE
    priya.send(link(BREAD))
    await answered()
    expect(priya.heard[2].text).toContain('The dough needs three hours')
    expect(pc.reader.asked.filter((a) => a.startsWith('read'))).toHaveLength(1)
    expect(app.status()).toMatchObject({ ai: HERE })
  })

  it('more points than one message holds: the first becomes the "Got it", the rest follow, and each can be answered', async () => {
    const { priya, pc, heard, answered } = await chat()
    pc.reader.points = (t) => ({ ok: true, points: Array.from({ length: 12 }, (_, i) => ({ ...pointsOf(t)[0], start: i * 30, words: 'the oven is never cold '.repeat(20), say: 'It is warm. '.repeat(15) })) })
    priya.send(link(BREAD))
    await answered()
    expect(priya.heard.length).toBeGreaterThan(3)
    const last = priya.heard.at(-1)!
    priya.send(link(TEA))
    await answered()
    priya.send('what about the salt?', { reply_to_message: { message_id: last.id } })
    await answered()
    expect(heard().at(-1)).toBe(IN)
  })
})

describe('a question', () => {
  it('is answered in the talk’s own words, and the model’s own sentence is nowhere: not on the phone, on the disk or in the log', async () => {
    const { priya, pc, app, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    const own = 'He is rather unhappy about the salt, I think'
    // As a reader might by mistake: with the sentence on every place, and beside them.
    pc.reader.answers.set('what about the salt?', { is: 'found', places: [{ ...pointsOf(talk())[1], say: own, name: own }], say: own } as never)
    priya.send('what about the salt?')
    await answered()
    expect(priya.heard.at(-1)!.text).toContain('gone up by nine percent')
    expect(JSON.stringify([priya.heard, app.log, app.told])).not.toContain(own)
    for (const file of pc.files()) expect(readFileSync(join(pc.home, file), 'utf8'), file).not.toContain(own)
  })

  it('not found at the first look: it says that it looks again, and that becomes the answer', async () => {
    const { priya, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    priya.send('who flew the zeppelin?')
    await answered()
    expect(priya.heard.at(-1)!.was).toEqual([words.LOOKING_AGAIN, words.NOT_FOUND])
  })

  it('the owner’s own message, word for word: two questions, two answers, in their order', async () => {
    const { priya, pc, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    pc.reader.asked.length = 0
    priya.send('what are the final take aways ? or did they anything out politics?')
    await answered()
    const [first, second] = priya.heard.slice(2)
    expect(first.text).toContain('Ask me about this video.')
    expect(second.was[0]).toBe('Looking through the whole video…')
    expect(second.text.replaceAll('\u2060', '')).toMatch(/^In “A morning in the bakery”:\n\n4:00 Flour costs/)
    // The points are kept: only the second is asked of the AI, and whoever was chosen for it is asked once.
    expect(pc.reader.asked).toEqual(['job', `subject ${BREAD}: did they anything out politics?`])
  })

  it('the best part comes from YouTube’s own numbers, with no AI', async () => {
    const { priya, pc, answered } = await chat()
    pc.best = BEST
    pc.reader.who = null
    priya.send(link(BREAD))
    await answered()
    pc.reader.asked.length = 0
    priya.send('which part is the funniest?')
    await answered()
    expect(priya.heard.at(-1)!.text).toMatch(/Most replayed\n3:00 [^]*Where people laugh most\n6:00 /)
    expect(pc.reader.asked).toEqual([])
  })

  it('with no video yet; and of one whose words are gone', async () => {
    const { priya, heard, answered } = await chat()
    priya.send('what about the salt?')
    await answered()
    expect(heard()).toEqual([words.NO_VIDEO])
    priya.send(link(BREAD))
    await answered()
    vi.setSystemTime(Date.now() + 40 * 86_400_000)
    // Another is read, and the first is swept.
    for (const id of [TEA, SHOP]) {
      priya.send(link(id))
      await answered()
    }
    priya.send('and the salt?', { reply_to_message: { message_id: priya.heard[2].id } })
    await answered()
    expect(heard().at(-1)).toBe(words.FORGOTTEN)
  })

  it('an answer to an older message means that video, 3dit’s or the person’s own; any other means the last one', async () => {
    const { priya, pc, answered } = await chat()
    const mine = priya.send(link(BREAD))
    await answered()
    priya.send(link(TEA))
    await answered()
    pc.reader.asked.length = 0
    for (const to of [mine, priya.heard[1].id, priya.heard[2].id, null]) {
      priya.send('what about the salt?', to === null ? {} : { reply_to_message: { message_id: to } })
      await answered()
    }
    // Also the answer to a question: a talk can be gone on with.
    priya.send('and the yeast?', { reply_to_message: { message_id: priya.heard[3].id } })
    await answered()
    expect(pc.reader.asked.filter((a) => a.startsWith('answer')).map((a) => a.split(':')[0])).toEqual([BREAD, BREAD, TEA, TEA, BREAD].map((id) => `answer ${id}`))
  })

  it('one that fails is said to have failed, never "not found"; what is thrown is in no line', async () => {
    const { priya, pc, app, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    pc.reader.answers.set('one?', { is: 'failed', why: 'failed' })
    priya.send('one?')
    await answered()
    expect(heard().at(-1)).toBe('The AI on your computer could not answer this time. Ask me again.')
    pc.reader.startJob = () => Promise.reject(new Error('the line "never cold" at /Users/priya'))
    priya.send('two?')
    await answered()
    expect(heard().at(-1)).toBe(words.WENT_WRONG)
    expect(app.log).toEqual(['an answer failed', 'an answer failed'])
  })
})

describe('what needs no reading is answered at once, whatever runs', () => {
  it('while a video is read', async () => {
    const { priya, pc, heard } = await chat()
    pc.reader.ms.read = 600_000
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.sendRaw({ voice: {} })
    priya.sendRaw({ photo: [{}], caption: 'what is this' })
    priya.send('https://www.youtube.com/@someone')
    priya.send('https://www.youtube.com/clip/made_up')
    priya.send('https://example.com/a')
    priya.send('send me that as a clip')
    priya.send('👍')
    priya.send('/help')
    await pass(12_000)
    expect(heard()).toEqual(['Got it. Reading the video…', words.TEXT_ONLY, words.PLAYLIST, words.NO_VIDEO_IN_IT, words.OTHER_SITE, words.NO_CLIPS, words.CHATTER, 'Connected to 3dit on your computer.'])
    expect(pc.file()!.waiting).toHaveLength(1)
  })

  it('an album is one message for each photo, and one answer', async () => {
    const { priya, app, heard, answered } = await chat()
    app.phone.sleep()
    for (let i = 0; i < 4; i++) priya.sendRaw({ photo: [{}], media_group_id: 'a' })
    priya.send('thanks')
    app.phone.wake()
    await pass(1000)
    await answered()
    expect(heard()).toEqual([words.TEXT_ONLY, words.CHATTER])
  })
})

describe('the line', () => {
  it('one at a time, in the order they were sent, each told how many are before it', async () => {
    const { priya, pc, app, heard, answered } = await chat()
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.send(link(TEA))
    priya.send('what about the salt?')
    priya.send(link(SHOP))
    await until(() => heard().length === 4)
    expect(heard().slice(1)).toEqual(['Got it. One video is ahead of it.', 'Got it. I answer this after the 2 videos ahead of it.', 'Got it. 2 videos are ahead of it.'])
    expect(app.status()).toMatchObject({ reading: true, waiting: 3 })
    await answered()
    expect(heard()).toEqual([HEAD, TEA_HEAD, IN_TEA, 'The talk called shop-talk-3 · Station Street · 8 min'])
    expect(pc.reader.asked.filter((a) => /^(?:read|answer)/.test(a))).toEqual([`read ${BREAD}`, `read ${TEA}`, `answer ${TEA}: what about the salt?`, `read ${SHOP}`])
  })

  it('a question sent with its link in one breath waits for it', async () => {
    const { priya, app, heard, answered } = await chat()
    app.phone.sleep()
    priya.send(link(BREAD))
    priya.send('what about the salt?')
    app.phone.wake()
    await pass(1000)
    await answered()
    expect(heard()).toEqual([HEAD, IN])
  })

  it('five videos wait; the sixth is told so, and can be sent again', async () => {
    const { priya, pc, app, heard, answered } = await chat()
    pc.reader.ms.read = 30_000
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    for (let i = 0; i < 6; i++) priya.send(link(`video_${i}_abc`))
    await until(() => heard().includes(words.FULL))
    expect(app.status()).toMatchObject({ waiting: 5 })
    expect(heard().filter((l) => l === words.FULL)).toHaveLength(1)
    priya.send('thanks')
    await answered()
    expect(pc.reader.asked.filter((a) => a.startsWith('read'))).toHaveLength(6)
  })

  it.each([
    ['six videos', 6, (i: number) => link(`video_${i}_abc`)],
    ['a video and twenty questions', 21, (i: number) => (i === 0 ? link(BREAD) : `question ${i}, the salt?`)]
  ])('%s, taken once, are all answered after a start: closed in good order or killed, none is told that the line is full', async (_name, n, text) => {
    for (const how of ['closed', 'killed'] as const) {
      const videos = Object.fromEntries([BREAD, ...Array.from({ length: 6 }, (_, i) => `video_${i}_abc`)].map((id) => [id, talk(id)]))
      const { priya, pc, app, heard, answered } = await chat({}, videos)
      pc.reader.ms.read = 60_000
      priya.send(text(0))
      await until(() => pc.reader.asked.length > 0)
      for (let i = 1; i < n; i++) priya.send(text(i))
      await until(() => pc.file()!.waiting.length === n && pc.file()!.waiting.every((m) => m.note !== null))
      if (how === 'closed') pc.close(app)
      else app.kill()
      pc.reader.asked.length = 0
      pc.reader.ms.read = 500
      pc.open().phone.start()
      await answered()
      expect(heard().filter((l) => l === words.FULL || l === words.LINE_FULL), how).toEqual([])
      expect(pc.reader.asked.filter((a) => /^(?:read|answer)/.test(a)), how).toHaveLength(n)
      removeComputers()
    }
  })

  it('twenty questions wait, and no more', async () => {
    const { priya, pc, app, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    pc.reader.ms.answer = 200_000
    for (let i = 0; i < 24; i++) priya.send(`question ${i}, the salt?`)
    await until(() => heard().filter((l) => l === words.LINE_FULL).length === 3, 120_000)
    await pass(10_000)
    expect(app.status()).toMatchObject({ reading: false, waiting: 20 })
    expect(heard().filter((l) => l === words.LINE_FULL)).toHaveLength(3)
  })
})

describe('stop', () => {
  it('ends what runs and drops what waits; a start afterwards does not begin them again', async () => {
    const { priya, pc, app, heard } = await chat()
    pc.reader.ms.points = 600_000
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`points ${BREAD}`))
    priya.send(link(TEA))
    await pass(3000)
    priya.send('stop')
    await pass(3000)
    expect(pc.reader.signals.at(-1)!.aborted).toBe(true)
    expect(heard().at(-1)).toBe(words.STOPPED_ALL)
    expect(pc.file()!.waiting).toEqual([])
    expect(app.status()).toMatchObject({ reading: false, waiting: 0 })
    const asked = pc.reader.asked.length
    app.kill()
    const next = pc.open()
    next.phone.start()
    await pass(30_000)
    expect(pc.reader.asked.length).toBe(asked)
  })

  it('no line on the phone goes on promising what will not come', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(link(BREAD))
    await answered()
    pc.reader.ms.points = 600_000
    priya.send(link(TEA))
    await until(() => pc.reader.asked.includes(`points ${TEA}`))
    priya.send(link(SHOP))
    priya.send('what about the salt?')
    await until(() => heard().length === 4)
    priya.send('stop')
    await answered()
    await pass(10_000)
    expect(heard()).toEqual([HEAD, words.STOPPED, words.STOPPED, words.STOPPED, words.STOPPED_ALL])
  })

  it('as long an answer as is there already stays: only what was still to come is stopped', async () => {
    const { priya, pc, heard } = await chat()
    pc.reader.points = (t) => ({ ok: true, points: Array.from({ length: 30 }, (_, i) => ({ ...pointsOf(t)[0], start: i * 30, words: 'the oven is never cold '.repeat(20), say: 'It is warm. '.repeat(15) })) })
    priya.send(link(BREAD))
    await until(() => priya.heard.length === 3)
    priya.send('stop')
    await pass(20_000)
    expect(heard()[0]).toBe(HEAD)
    expect(heard().at(-1)).toBe(words.STOPPED)
    expect(heard().filter((l) => l === words.STOPPED)).toHaveLength(1)
  })

  it('sent with the link in one breath: its "Got it" is stopped too', async () => {
    const { priya, app, heard } = await chat()
    app.phone.sleep()
    priya.send(link(BREAD))
    priya.send('stop')
    app.phone.wake()
    await pass(10_000)
    expect(heard()).toEqual([words.STOPPED, words.STOPPED_ALL])
  })

  it('with one that runs, and with none', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send('stop')
    await answered()
    expect(heard()).toEqual([words.NOTHING_RUNS])
    pc.reader.ms.read = 600_000
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.send('Stop!')
    await answered()
    expect(heard().at(-1)).toBe(words.STOPPED)
    // It was not read, and what comes next is.
    pc.reader.ms.read = 1000
    priya.send(link(BREAD))
    await answered()
    expect(heard().at(-1)).toBe(HEAD)
  })

  it('a reading that lets go slowly: the next link is not told of a video ahead of it', async () => {
    const { priya, pc, app, heard, answered } = await chat()
    pc.reader.ms.read = 20_000
    pc.reader.deaf = true
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`read ${BREAD}`))
    priya.send('stop')
    await pass(3000)
    expect(app.status()).toMatchObject({ reading: false })
    priya.send('stop')
    await pass(3000)
    priya.send(link(TEA))
    await pass(3000)
    expect(heard().slice(1)).toEqual([words.STOPPED, words.NOTHING_RUNS, words.GOT_IT])
    await answered()
    expect(heard().at(-1)).toBe(TEA_HEAD)
    expect(heard()).not.toContain(HEAD)
  })
})

describe('what Telegram will not take', () => {
  it('one message that is refused for ever does not hold up the next', async () => {
    const { priya, pc, heard, answered } = await chat()
    pc.telegram.faults.push((method, params) => (method !== 'getUpdates' && String(params.text ?? '').includes('Station Street') ? { code: 400, description: 'Bad Request: made up' } : null))
    priya.send(link(BREAD))
    priya.send('what about the salt?')
    await answered()
    expect(heard().at(-1)).toBe(IN)
    expect(pc.file()!.waiting).toEqual([])
  })

  it('Telegram loses every change of a message: the points come as a message of their own, and what waits behind them is answered', async () => {
    const { priya, pc, heard, answered } = await chat()
    pc.telegram.faults.push((method) => (method === 'editMessageText' ? { code: 500 } : null))
    priya.send(link(BREAD))
    priya.send('what about the salt?')
    await answered()
    expect(heard()).toContain(HEAD)
    expect(heard()).toContain(IN)
  })

  it('the person deleted the "Got it": the points come as a message of their own', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`points ${BREAD}`))
    priya.heard.pop()
    await answered()
    expect(heard()).toEqual([HEAD])
  })

  it('no internet in the middle: the answer waits for it', async () => {
    const { priya, pc, heard, answered } = await chat()
    priya.send(link(BREAD))
    await until(() => pc.reader.asked.includes(`points ${BREAD}`))
    let offline = true
    pc.telegram.faults.unshift(() => (offline ? 'offline' : null))
    await pass(20 * 60_000, 5000)
    expect(pc.file()!.waiting).toHaveLength(1)
    offline = false
    await answered()
    expect(heard()).toEqual([HEAD])
  })

  it('an answer whose sending was never confirmed is sent once more, not for ever', async () => {
    const { priya, pc, heard, answered } = await chat()
    nextFail(pc.telegram, 'sendMessage', 'unanswered', 2)
    priya.send('thanks')
    await answered()
    await pass(120_000)
    expect(heard()).toEqual([words.CHATTER, words.CHATTER])
  })
})

describe('what stays on this computer', () => {
  it('no word of the person’s, of a talk, no name and no number in the log; the key in its one file', async () => {
    const { priya, pc, app, answered } = await chat()
    for (const text of [link(BREAD), 'what about the salt?', link('gone_talk_9'), 'who flew the zeppelin?', 'thanks']) {
      priya.send(text)
      await answered()
    }
    pc.reader.cannot.set(TEA, { ok: false, why: 'slow' })
    priya.send(link(TEA))
    await answered()
    expect(app.log).toEqual(['video not read: gone', 'video not read: slow'])
    // The page is told a state, a name and a number of messages.
    expect(JSON.stringify(app.told)).not.toMatch(/bakery|salt|zeppelin|501|youtu/)
    // Nothing the person wrote stays once it is answered.
    const kept = readFileSync(join(pc.dir, 'phone.json'), 'utf8')
    expect(kept).not.toMatch(/salt|zeppelin|thanks/)
    expect(pc.files().filter((f) => !f.startsWith('phone/'))).toEqual([])
  })
})
