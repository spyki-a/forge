import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { plainText } from '@shared/phoneWords'
import { createOutbox, listen, type HeardLine, type Listening, type Outbox } from '../src/main/phone/door'
import { POLL_S, type Answer, type Ask, type Why } from '../src/main/phone/telegram'

/*
 * The listening, which nothing may end, and the table of what is done about each
 * refusal of a message: one that Telegram will not take must never hold up the
 * next one.
 */

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

const no = (why: Why, waitS?: number): Answer => ({ ok: false, why, ...(waitS ? { waitS } : {}) })
const yes = (result: unknown = [], now: number | null = 1000): Answer => ({ ok: true, result, now })

/** A Telegram that answers from a list, then goes on with its last word. `at`: when each request came, in seconds. */
function script(answers: (Answer | 'wait')[], then: Answer | 'wait' = 'wait'): { ask: Ask; asked: { method: string; params: Record<string, unknown>; at: number; limitMs?: number }[] } {
  const start = Date.now()
  const asked: { method: string; params: Record<string, unknown>; at: number; limitMs?: number }[] = []
  const ask: Ask = (method, params = {}, { signal, limitMs } = {}) => {
    asked.push({ method, params, at: (Date.now() - start) / 1000, limitMs })
    // One that asks without a pause would never let the test end.
    if (asked.length > 3000) return new Promise(() => undefined)
    const answer = answers.shift() ?? then
    if (answer !== 'wait') return Promise.resolve(answer)
    // A long poll with nothing to say.
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(yes()), Number(params.timeout ?? 0) * 1000)
      signal?.addEventListener('abort', () => (clearTimeout(timer), resolve(no('stopped'))), { once: true })
    })
  }
  return { ask, asked }
}

describe('listening', () => {
  let stop = new AbortController()
  afterEach(() => stop.abort())
  function open(answers: (Answer | 'wait')[], then: Answer | 'wait' = 'wait', keep: (updates: readonly unknown[]) => boolean | Promise<boolean> = () => true): { asked: ReturnType<typeof script>['asked']; lines: HeardLine[]; ear: Listening; next: { at: number }; kept: unknown[] } {
    stop = new AbortController()
    const { ask, asked } = script(answers, then)
    const lines: HeardLine[] = []
    const next = { at: 7 }
    const kept: unknown[] = []
    const ear = listen({ ask, signal: stop.signal, next: () => next.at, keep: (updates) => (kept.push(...updates), keep(updates)), line: (l) => void (lines.at(-1) !== l && lines.push(l)) })
    return { asked, lines, ear, next, kept }
  }
  const times = (asked: { at: number }[]): number[] => asked.map((a) => Math.round(a.at))

  it('asks for messages only, thirty seconds at a time; the first time it waits for none, so the page hears at once', async () => {
    const { asked, lines } = open([])
    await pass(65_000)
    expect(asked[0].params).toEqual({ offset: 7, limit: 10, timeout: 0, allowed_updates: ['message'] })
    expect(asked[1].params).toEqual({ offset: 7, limit: 10, timeout: POLL_S, allowed_updates: ['message'] })
    expect(times(asked)).toEqual([0, 0, 30, 60])
    expect(lines).toEqual(['listening'])
    // Each is given longer than Telegram may take over it, or it would be cut off and asked again, all day.
    for (const { limitMs } of asked) expect(limitMs).toBeGreaterThan(POLL_S * 1000)
  })

  it('no internet: again after 1, 2, 4, 8, 16, 30 seconds and then every minute, for as long as it takes', async () => {
    const { asked, lines } = open([], no('unreached'))
    await pass(3 * 60_000)
    expect(times(asked)).toEqual([0, 1, 3, 7, 15, 31, 61, 121])
    expect(lines).toEqual(['unreached'])
    await pass(24 * 3_600_000)
    expect(asked.length).toBeGreaterThan(1400)
  })

  it('one that comes back is heard at once, and the next trouble begins at one second again', async () => {
    const { asked, lines } = open([no('unreached'), no('lost'), no('unreached'), yes(), 'wait', no('lost'), yes()])
    await pass(40_000)
    expect(times(asked).slice(0, 7)).toEqual([0, 1, 3, 7, 7, 37, 38])
    expect(lines).toEqual(['unreached', 'listening'])
  })

  it('one failure alone is not shown: the page would flicker at every change of Wi-Fi', async () => {
    const { lines } = open([yes(), no('lost'), yes(), 'wait'])
    await pass(10_000)
    expect(lines).toEqual(['listening'])
  })

  it('a key that is refused: shown at the third time, then asked about every ten minutes, never for the last time', async () => {
    const { asked, lines } = open([yes(), no('key'), no('key'), no('key'), no('key'), no('key'), yes()])
    await pass(60_000)
    expect(times(asked)).toEqual([0, 0, 5, 20, 60])
    expect(lines).toEqual(['listening', 'key'])
    await pass(1200_000)
    expect(times(asked).slice(4)).toEqual([60, 660, 1260, 1260])
    expect(lines).toEqual(['listening', 'key', 'listening'])
  })

  it('another reader: a copy of ours that has just closed is waited out, one that stays is shown and asked once a minute', async () => {
    const { asked, lines } = open([no('taken'), no('taken'), yes()])
    await pass(11_000)
    expect(times(asked)).toEqual([0, 5, 10, 10])
    expect(lines).toEqual(['listening'])
    const other = open([], no('taken'))
    await pass(131_000)
    expect(times(other.asked)).toEqual([0, 5, 10, 70, 130])
    expect(other.lines).toEqual(['taken'])
  })

  it('asked too often: it waits exactly as long as Telegram says', async () => {
    const { asked, lines } = open([no('wait', 17), yes(), no('wait', 300), yes()])
    await pass(320_000)
    expect(times(asked).slice(0, 5)).toEqual([0, 17, 17, 317, 317])
    expect(lines).toEqual(['listening', 'unreached', 'listening'])
  })

  it('what the disk would not take is asked for again with the same number, and the page says why', async () => {
    let full = true
    const message = { update_id: 7 }
    const { asked, lines, next, kept } = open([yes([message]), yes([message]), yes([message])], 'wait', (updates) => {
      if (full && updates.length > 0) return false
      if (updates.length > 0) next.at = 8
      return true
    })
    await pass(15_000)
    expect(asked.map((a) => a.params.offset)).toEqual([7, 7])
    expect(lines).toEqual(['disk'])
    full = false
    await pass(10_000)
    expect(asked.map((a) => a.params.offset)).toEqual([7, 7, 7, 8])
    expect(times(asked)).toEqual([0, 10, 20, 20])
    expect(lines).toEqual(['disk', 'listening'])
    expect(kept).toHaveLength(3)
  })

  it('nothing that is thrown in there ends it', async () => {
    let throws = 3
    const { asked, lines } = open([yes(), yes([{}])], yes(), () => {
      if (throws-- > 0) throw new Error('made up')
      return true
    })
    await pass(60_000)
    expect(asked.length).toBeGreaterThan(5)
    expect(lines).toEqual(['disk', 'listening'])
  })

  it('something in between that answers at once, with nothing or with the same again, is asked once a second and not ten thousand times', async () => {
    for (const answer of [yes(), yes('x'), yes([{ update_id: 3 }])]) {
      const { asked } = open([], answer)
      await pass(10_000)
      expect(asked.length).toBeGreaterThan(8)
      expect(asked.length).toBeLessThan(13)
      stop.abort()
    }
  })

  it('the computer sleeps: the ask is dropped, none is made till it wakes, and then at once', async () => {
    const { asked, ear } = open([])
    await pass(10_000)
    ear.sleep()
    await pass(50_000)
    expect(times(asked)).toEqual([0, 0])
    ear.wake()
    await pass(0)
    expect(times(asked)).toEqual([0, 0, 60, 60])
    // A computer that says it sleeps and never that it woke.
    ear.sleep()
    await pass(61_000)
    expect(times(asked).slice(4)).toEqual([120, 120])
  })

  it('waking ends a long wait too: an hour of no internet, then the lid is opened', async () => {
    const { asked, ear } = open(Array(10).fill(no('unreached')))
    await pass(130_000)
    const before = asked.length
    ear.wake()
    await pass(0)
    expect(asked.length).toBe(before + 1)
    await pass(1000)
    expect(asked.length).toBe(before + 2)
  })

  it('ends when it is told to, and asks nothing more', async () => {
    const { asked } = open([])
    await pass(10_000)
    stop.abort()
    await pass(300_000)
    expect(asked).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('what is sent', () => {
  let stop = new AbortController()
  afterEach(() => stop.abort())
  function open(answers: (Answer | 'wait')[], then: Answer = yes({ message_id: 40 })): { asked: ReturnType<typeof script>['asked']; box: Outbox; shut: () => number } {
    stop = new AbortController()
    const { ask, asked } = script(answers, then)
    let shut = 0
    return { asked, box: createOutbox({ ask, signal: stop.signal, chat: 501, shut: () => void shut++ }), shut: () => shut }
  }
  const text = { text: '1:00 the words', entities: [{ type: 'text_link' as const, offset: 0, length: 4, url: 'https://youtu.be/x?t=60' }] }
  const texts = (asked: { method: string; params: Record<string, unknown> }[]): string[] => asked.map((a) => `${a.method === 'sendMessage' ? 'send' : a.method === 'editMessageText' ? 'edit' : a.method}${a.params.text ? ` ${String(a.params.text)}` : ''}`)

  it('goes to the one chat, with its links and no preview, never as markup', async () => {
    const { asked, box } = open([])
    const id = box.say(text, { quiet: true })
    await pass(0)
    expect(await id).toBe(40)
    expect(asked[0]).toMatchObject({ method: 'sendMessage', params: { chat_id: 501, text: text.text, entities: text.entities, link_preview_options: { is_disabled: true }, disable_notification: true } })
    expect(Object.keys(asked[0].params)).not.toContain('parse_mode')
  })

  it('one at a time, in order, a good second apart', async () => {
    const { asked, box } = open([])
    void box.say(plainText('one'))
    void box.change(3, plainText('two'))
    void box.say(plainText('three'))
    await pass(5000)
    expect(texts(asked)).toEqual(['send one', 'edit two', 'send three'])
    expect(asked[0].at).toBe(0)
    expect(asked[1].at).toBeGreaterThanOrEqual(1.1)
    expect(asked[2].at).toBeGreaterThanOrEqual(2.2)
  })

  it('a clock set back an hour does not hold a message for an hour', async () => {
    const { asked, box } = open([])
    void box.say(plainText('one'))
    await pass(100)
    vi.setSystemTime(Date.now() - 3_600_000)
    void box.say(plainText('two'))
    await pass(2000)
    expect(asked).toHaveLength(2)
  })

  /*
   * The table. `sent`: every request there was, the next message's last; `is`:
   * what the sender is told.
   */
  it.each<[string, (Answer | 'wait')[], { sent: string[]; is: number | null; shut?: number }]>([
    ['taken', [yes({ message_id: 9 })], { sent: ['send 1:00 the words', 'send next'], is: 9 }],
    ['400 for how it is written: the bare words, once', [no('refused'), yes({ message_id: 9 })], { sent: ['send 1:00 the words', 'send 1:00 the words', 'send next'], is: 9 }],
    ['400 for ever: given up, and the next one goes', [no('refused'), no('refused')], { sent: ['send 1:00 the words', 'send 1:00 the words', 'send next'], is: null }],
    ['429: after as long as it says', [no('wait', 7), yes({ message_id: 9 })], { sent: ['send 1:00 the words', 'send 1:00 the words', 'send next'], is: 9 }],
    ['no internet: for as long as it takes', [no('unreached'), no('unreached'), no('unreached'), yes({ message_id: 9 })], { sent: [...Array(4).fill('send 1:00 the words'), 'send next'], is: 9 }],
    ['its answer lost: once more, when Telegram is there again', [no('lost'), no('lost'), yes({}), yes({ message_id: 9 })], { sent: ['send 1:00 the words', 'getMe', 'getMe', 'send 1:00 the words', 'send next'], is: 9 }],
    ['every answer lost: twice and never more', [no('lost'), yes({}), no('lost')], { sent: ['send 1:00 the words', 'getMe', 'send 1:00 the words', 'send next'], is: null }],
    ['the key refused for a moment', [no('key'), yes({ message_id: 9 })], { sent: ['send 1:00 the words', 'send 1:00 the words', 'send next'], is: 9 }],
    ['blocked: nothing more goes out', [no('shut')], { sent: ['send 1:00 the words'], is: null, shut: 1 }]
  ])('a message: %s', async (_, answers, { sent, is, shut = 0 }) => {
    const box = open(answers)
    let got: number | null | undefined
    void box.box.say(text).then((id) => (got = id))
    void box.box.say(plainText('next'))
    await pass(60_000)
    expect(texts(box.asked)).toEqual(sent)
    expect(got).toBe(is)
    expect(box.shut()).toBe(shut)
  })

  it('the bare words have no link: what was refused may be one', async () => {
    const { asked, box } = open([no('refused')])
    void box.say(text)
    await pass(5000)
    expect(asked[1].params).toEqual({ chat_id: 501, text: text.text })
  })

  it.each<[string, Answer[], { edits: number; is: boolean }]>([
    ['done', [yes({})], { edits: 1, is: true }],
    ['the same words are there already', [no('same')], { edits: 1, is: true }],
    // The person deleted it: whoever wanted the edit sends its words as a message.
    ['refused', [no('refused')], { edits: 1, is: false }],
    // It says the same however often it goes.
    ['lost, twice', [no('lost'), yes({}), no('lost'), yes({}), yes({})], { edits: 3, is: true }],
    ['lost, and then an hour of no internet', [no('lost'), ...Array(5).fill(no('unreached')), yes({}), yes({})], { edits: 2, is: true }],
    ['no internet', [no('unreached'), yes({})], { edits: 2, is: true }]
  ])('a change of a message: %s', async (_, answers, { edits, is }) => {
    const { asked, box } = open(answers)
    let got: boolean | undefined
    void box.change(3, text).then((done) => (got = done))
    await pass(60_000)
    expect(asked.filter((a) => a.method === 'editMessageText')).toHaveLength(edits)
    expect(got).toBe(is)
  })

  /* One edit that Telegram answered with a 500 each time held up everything after it for six hours, with "Listening" on the page. */
  it('a change of a message, lost for ever: given up, and the next one goes', async () => {
    stop = new AbortController()
    const { ask, asked } = script([], yes({ message_id: 40 }))
    const box = createOutbox({ ask: (method, ...rest) => (method === 'editMessageText' ? (void ask(method, ...rest), Promise.resolve(no('lost'))) : ask(method, ...rest)), signal: stop.signal, chat: 501, shut: () => undefined })
    let got: boolean | undefined
    void box.change(3, text).then((done) => (got = done))
    void box.say(plainText('next'))
    await pass(30_000)
    expect(texts(asked).filter((t) => t !== 'getMe')).toEqual([...Array(3).fill('edit 1:00 the words'), 'send next'])
    expect(got).toBe(false)
  })

  it('asked to wait 20 seconds, it waits 20 seconds', async () => {
    const { asked, box } = open([no('wait', 20)])
    void box.say(text)
    await pass(19_000)
    expect(asked).toHaveLength(1)
    await pass(2000)
    expect(asked).toHaveLength(2)
  })

  it('blocked: what is said meanwhile goes nowhere, and when the person writes again it goes', async () => {
    const { asked, box, shut } = open([no('shut')])
    void box.say(plainText('one'))
    void box.say(plainText('two'))
    await pass(5000)
    expect(texts(asked)).toEqual(['send one'])
    box.reopen()
    void box.say(plainText('three'))
    await pass(5000)
    expect(texts(asked)).toEqual(['send one', 'send three'])
    expect(shut()).toBe(1)
  })

  it('a stop drops the one it belongs to, also one that waits for the internet, and no other', async () => {
    const { asked, box } = open([no('unreached'), no('unreached')])
    const job = new AbortController()
    let got: number | null | undefined
    void box.say(plainText('of the job'), { signal: job.signal }).then((id) => (got = id))
    void box.say(plainText('Stopped.'))
    await pass(1500)
    expect(got).toBeUndefined()
    job.abort()
    await pass(10_000)
    expect(got).toBeNull()
    expect(texts(asked).at(-1)).toBe('send Stopped.')
  })
})
