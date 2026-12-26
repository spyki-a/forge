import { describe, expect, it } from 'vitest'
import * as words from '@shared/phoneWords'
import type { PhoneText } from '@shared/phoneWords'
import type { ReadProblem, TalkPoint } from '@shared/talk'
import { BEST, BREAD, HERE, chaptersOf, pointsOf, talk } from './fixtures/phoneTalk'

/** Every word the phone hears, and how a point and an answer look there. */

const NOTHING = { replayed: [], laughed: [] }
const HOSTED = { label: 'api.example.com', here: false }
const bare = (texts: readonly PhoneText[]): string => texts.map((t) => t.text.replaceAll('\u2060', '')).join('\n———\n')
/** What each link and each bold run covers, read off the text as Telegram does: by its offsets. */
const covered = ({ text, entities }: PhoneText, type: string): string[] => entities.filter((e) => e.type === type).map((e) => text.slice(e.offset, e.offset + e.length))

describe('the key points', () => {
  const t = talk()

  it('are the time, the chapter’s name, the AI’s sentence and the exact words, whichever there are', () => {
    expect(bare(words.pointsMessages(t, pointsOf(t), BEST))).toBe(
      [
        'A morning in the bakery · Station Street · 8 min',
        '1:00 Before the doors open\nThe dough needs three hours, so the day begins at four.\n“We begin at four because the dough needs three hours before anybody can touch it”',
        '4:00 Flour costs nine percent more than it did.\n“People ask me about the price of flour and I tell them it has gone up by nine percent”',
        '7:00 “If you remember one thing then remember to wait”',
        'Most replayed\n3:00 “My father sold one loaf for two coins and he still gave the third one away”',
        'Where people laugh most\n6:00 “The window broke in the storm and we baked with coats on, and that was the best week of the year”',
        'Ask me about this video.'
      ].join('\n\n')
    )
  })

  it('the small ones are left out, which the last line says in place of "Ask me"; "more" has them, headed as an answer is, and says that there are no others', () => {
    const [a, b, c] = pointsOf(t)
    const small = (p: TalkPoint): TalkPoint => ({ ...p, small: true })
    const first = bare(words.pointsMessages(t, [small(a), b, small(c)], BEST))
    expect(first).toMatch(/^A morning in the bakery · Station Street · 8 min\n\n4:00 Flour[^]*”\n\nMost replayed\n3:00 [^]*\n\nWhere people laugh most\n6:00 [^]*”\n\nI left out 2 smaller points\. Reply "more" to this message to see them, or ask me about this video\.$/)
    expect(first).not.toMatch(/1:00|7:00|Ask me/)
    expect(bare(words.pointsMessages(t, [a, b, small(c)], NOTHING))).toMatch(/\n\nI left out 1 smaller point\. Reply "more" to this message to see it, or ask me about this video\.$/)
    expect(bare(words.moreMessages(t, [small(a), b, small(c)]))).toBe(
      'In “A morning in the bakery”:\n\n1:00 Before the doors open\nThe dough needs three hours, so the day begins at four.\n“We begin at four because the dough needs three hours before anybody can touch it”\n\n7:00 “If you remember one thing then remember to wait”\n\nThose were all the points I found.'
    )
    expect(bare(words.moreMessages(t, [a, b, c]))).toBe('In “A morning in the bakery”:\n\nThose were all the points I found.')
  })

  it('a chapter’s name stands over the first of its points that is sent, and not again over the next', () => {
    const point = (i: number, name: string | null, small = false): TalkPoint => ({ ...pointsOf(t)[1], start: i * 60, name, ...(small ? { small: true } : {}) })
    const points = [point(0, 'The flour', true), point(1, 'The flour'), point(2, 'The flour'), point(3, 'The salt'), point(4, null), point(5, 'The flour', true), point(6, 'The flour', true)]
    const named = (messages: PhoneText[]): string[] => [...bare(messages).matchAll(/^\d+:\d\d .*$/gm)].map((m) => m[0])
    expect(named(words.pointsMessages(t, points, NOTHING))).toEqual(['1:00 The flour', '2:00 Flour costs nine percent more than it did.', '3:00 The salt', '4:00 Flour costs nine percent more than it did.'])
    expect(named(words.moreMessages(t, points))).toEqual(['0:00 The flour', '5:00 Flour costs nine percent more than it did.', '6:00 Flour costs nine percent more than it did.'])
  })

  it('a time opens the video there; the title and the chapter’s name are bold', () => {
    const [message] = words.pointsMessages(t, pointsOf(t), NOTHING)
    expect(covered(message, 'text_link')).toEqual(['1:00', '4:00', '7:00'])
    expect(message.entities.flatMap((e) => e.url ?? [])).toEqual([60, 240, 420].map((s) => `https://youtu.be/${BREAD}?t=${s}`))
    expect(covered(message, 'bold').map((b) => b.replaceAll('\u2060', ''))).toEqual(['A morning in the bakery', 'Before the doors open'])
  })

  it('ten long ones in Telugu, with a face before a time: cut between two of them, and every link still on its time', () => {
    const point = (i: number): TalkPoint => ({ start: 3700 + i * 61, end: 3710 + i * 61, name: `😀 అధ్యాయం ${i}`, say: '👩‍🍳 పిండి మూడు గంటలు ఆగాలి. '.repeat(7), words: 'రొట్టె నిన్నటిది అయినా పాతది కాదు 🥖 '.repeat(14) })
    const points = Array.from({ length: 10 }, (_, i) => point(i))
    const messages = words.pointsMessages(talk(BREAD, { title: '😀😀 పొద్దున్నే బేకరీలో' }), points, NOTHING)
    expect(messages.length).toBeGreaterThan(1)
    for (const m of messages) expect(m.text.length).toBeLessThanOrEqual(words.MESSAGE_MAX)
    expect(messages.flatMap((m) => covered(m, 'text_link'))).toEqual(points.map((p) => words.clock(p.start)))
    expect(messages.flatMap((m) => covered(m, 'bold')).slice(1).map((b) => b.replaceAll('\u2060', ''))).toEqual(points.map((p) => p.name))
    // Whole points: a message begins with a time, and ends with the end of a quote or the last line.
    for (const m of messages.slice(1)) expect(m.text).toMatch(/^1:\d\d:\d\d /)
    for (const m of messages.slice(0, -1)) expect(m.text).toMatch(/”$/)
    // Hindi and Telugu are written with joiners; a face of three people is one too.
    expect(messages[0].text).toContain('👩‍🍳')
  })
})

describe('no key points', () => {
  const t = talk()
  it('no AI: the video’s own chapters, then what people like, then why', () => {
    const text = bare(words.chaptersMessages(t, chaptersOf(t), BEST, 'none', null))
    expect(text).toMatch(/^A morning in the bakery.*\n\n0:00 Before the doors open\n“Good morning[^]*3:00 What it costs\n“My father[^]*Most replayed[^]*Where people laugh most[^]*\n\nThe AI on your computer is not answering, so these are the video's own chapters\. Open LM Studio or Ollama there and send the link again\.$/)
    expect(text).not.toContain('Ask me about this video.')
  })
  it('and none of those either: what to do', () => {
    expect(bare(words.chaptersMessages(t, [], NOTHING, 'none', null))).toContain('I have the words of this video, but the AI on your computer is not answering, so I have no key points. Open LM Studio or Ollama there and send the link again. You can already ask me for a word.')
    expect(bare(words.chaptersMessages(t, [], NOTHING, 'failed', HERE))).toContain('but the AI on your computer gave no key points this time. Send the link again to try once more.')
    expect(bare(words.chaptersMessages(t, chaptersOf(t), NOTHING, 'failed', HERE))).toMatch(/The AI on your computer gave no key points this time, so these are the video's own chapters\.$/)
  })
  it('an AI that is somebody else’s server is not one to open on this computer', () => {
    for (const text of [bare(words.chaptersMessages(t, [], NOTHING, 'failed', HOSTED)), bare(words.answerMessages(t, { is: 'failed', why: 'failed' }, HOSTED)), bare(words.chaptersMessages(t, chaptersOf(t), NOTHING, 'none', HOSTED)), bare(words.answerMessages(t, { is: 'wordsOnly', places: [] }, HOSTED))]) {
      expect(text.toLowerCase()).toContain('your ai at api.example.com')
      expect(text).not.toMatch(/LM Studio|the AI on your computer/i)
    }
  })
})

describe('an answer', () => {
  const t = talk()
  const [a, b] = pointsOf(t)

  it('is the talk’s words and their times, and nothing else', () => {
    expect(bare(words.answerMessages(t, { is: 'found', places: [a, b] }, HERE))).toBe(
      'In “A morning in the bakery”:\n\n1:00 “We begin at four because the dough needs three hours before anybody can touch it”\n\n4:00 “People ask me about the price of flour and I tell them it has gone up by nine percent”'
    )
    // The AI's own sentence and a name are in the points; an answer to a question has neither, though the place carries them.
    expect(bare(words.answerMessages(t, { is: 'found', places: [a] }, HERE))).not.toContain(a.say)
  })
  it('of a subject: each place as a point is', () => {
    expect(bare(words.answerMessages(t, { is: 'subject', places: [b] }, HERE))).toBe(`In “A morning in the bakery”:\n\n4:00 ${b.say}\n“${b.words}”`)
  })
  it('not found is said of the looking, never of the video', () => {
    expect(bare(words.answerMessages(t, { is: 'notFound' }, HERE))).toBe('I did not find this in the video.')
    expect(bare(words.answerMessages(t, { is: 'closest', places: [a] }, HERE))).toMatch(/^I did not find this in the video\. The closest I found:\n\n1:00 “We begin/)
    // An empty list is nothing found, not a heading with nothing under it.
    for (const is of ['found', 'subject', 'closest'] as const) expect(bare(words.answerMessages(t, { is, places: [] }, HERE))).toBe(words.NOT_FOUND)
  })
  it('without an AI, and when it failed', () => {
    expect(bare(words.answerMessages(t, { is: 'wordsOnly', places: [a] }, null))).toMatch(/^The AI on your computer is not answering, so I only looked for your words\.\n\n1:00 “We/)
    expect(bare(words.answerMessages(t, { is: 'wordsOnly', places: [] }, null))).toBe('The AI on your computer is not answering, so I only looked for your words. I did not find them.')
    expect(bare(words.answerMessages(t, { is: 'failed', why: 'failed' }, HERE))).toBe('The AI on your computer could not answer this time. Ask me again.')
  })
  it('the best part: YouTube’s own numbers, or that there are none', () => {
    expect(bare(words.bestMessages(t, BEST))).toMatch(/^In “A morning in the bakery”:\n\nMost replayed\n3:00 [^]*\n\nWhere people laugh most\n6:00 /)
    expect(bare(words.bestMessages(t, NOTHING))).toBe('YouTube has no replay numbers for this video, so I cannot tell which part people like most.')
  })
})

describe('words that are not 3dit’s own', () => {
  /** What Telegram makes a link of by itself (MessageEntity.cpp): an address, a name, a command, a word after # or $. */
  const LIVE = [/(?:^|[^\p{L}\p{N}])[a-z0-9-]+\.[a-z]{2,}/iu, /@\w/, /(?:^|\s)\/\w/, /:\/\//, /#[\p{L}\p{N}_]/u, /\$[A-Z]/]

  it('nothing in a title, a name or what was said becomes a link, a command or markup', () => {
    for (const nasty of ['Log in at t.me/some_bot now', 'https://evil.example/x', '@some_bot', '/stop', 'www.evil.example', 'mail me at a@b.example', '#win $BTC', '<b>bold</b> *x* _y_ [a](http://b.example)', 'пример.рф']) {
      const clean = words.spoken(nasty, 200)
      for (const live of LIVE) expect(clean, `${nasty} ${live}`).not.toMatch(live)
      // The same words to the eye.
      expect(clean.replaceAll('\u2060', '')).toBe(nasty)
      const messages = [...words.pointsMessages(talk(BREAD, { title: nasty, channel: nasty }), [{ start: 1, end: 2, words: nasty, name: nasty, say: nasty }], NOTHING), words.lookingWords(talk(BREAD, { title: nasty }))]
      for (const m of messages) {
        for (const live of LIVE) expect(m.text, `${nasty} ${live}`).not.toMatch(live)
        // The only links are the times.
        for (const link of covered(m, 'text_link')) expect(link).toMatch(/^\d+:\d\d$/)
      }
    }
  })

  it('numbers, times and prices stay whole', () => {
    for (const plain of ['It is 9.5 percent at 12:30, for $5.00', 'He said: wait.', 'Mr. Rao, 3.14', 'one... two']) expect(words.spoken(plain, 200)).toBe(plain)
  })

  it('are on one line, with nothing hidden in them, and end between two words', () => {
    expect(words.spoken('one\n\ntwo\u202e\u200b three\u0007', 200)).toBe('one two three')
    expect(words.spoken('नहीं क्\u200dष', 200)).toBe('नहीं क्\u200dष')
    expect(words.spoken('the bread is ready now', 14)).toBe('the bread is…')
    // Never half a letter: a lone half is refused with the whole message.
    for (let max = 3; max < 12; max++) expect(words.spoken('😀😀😀😀😀😀😀😀', max)).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })
})

describe('times and lengths', () => {
  it('as people write them', () => {
    expect([0, 59.9, 60, 1094, 3599, 3600, 3723, -5].map(words.clock)).toEqual(['0:00', '0:59', '1:00', '18:14', '59:59', '1:00:00', '1:02:03', '0:00'])
    expect([5, 59, 60, 2460, 3570, 3600, 4560, 14400].map(words.lengthWords)).toEqual(['5 s', '59 s', '1 min', '41 min', '1 h', '1 h', '1 h 16 min', '4 h'])
  })
})

describe('the sentences', () => {
  const PROBLEMS: ReadProblem[] = ['gone', 'signIn', 'busy', 'offline', 'slow', 'live', 'long', 'tooMuch', 'noCaptions', 'noLanguage', 'tool', 'stopped', 'unknown']
  const all = (): string[] => [
    ...Object.values(words).flatMap((v) => (typeof v === 'string' ? [v] : [])),
    ...PROBLEMS.flatMap((p) => [words.problemWords(p), words.problemWords(p, 20_000)]),
    ...[0, 1, 2, 5].flatMap((n) => [words.waitingWords(n, true), words.waitingWords(n, false)]),
    words.awayWords(100_000),
    words.awayWords(300_000)
  ]

  it('every refusal has its own, and none has a word of a program’s in it', () => {
    expect(new Set(PROBLEMS.map((p) => words.problemWords(p))).size).toBe(PROBLEMS.length - 1)
    for (const text of all()) {
      expect(text.length).toBeGreaterThan(5)
      expect(text).not.toMatch(/yt-dlp|\berror\b|\bAPI\b|token|undefined|null|NaN|exception|sidecar|metadata/i)
      // Nothing here promises a time it cannot keep, or that something is not in the video.
      expect(text).not.toMatch(/about \d+ minutes?|not in (?:this|the) video|read all of it/i)
    }
  })
  it('the first message says whose words are whose', () => {
    for (const part of ['the key points, each with its time and the exact words', 'A long video\'s smaller points come when you send "more".', 'ask me anything about that video, in your own words', 'so a name may be spelt wrong', 'they do not say who is speaking', "is the AI's own and can be wrong", 'Send stop to stop me.']) expect(words.HELLO).toContain(part)
  })
  it('how long a video is, how many are ahead, how long 3dit was away', () => {
    expect(words.problemWords('long', 18_000)).toBe('This video is 5 h. I can read up to 4 hours.')
    expect(words.waitingWords(1, false)).toBe('Got it. One video is ahead of it.')
    expect(words.waitingWords(2, false)).toBe('Got it. 2 videos are ahead of it.')
    expect(words.waitingWords(1, true)).toBe('Got it. I answer this after the video ahead of it.')
    expect(words.awayWords(3 * 86_400 + 5)).toMatch(/^3dit was away for 3 days\. /)
    expect(words.awayWords(90_000)).toMatch(/^3dit was away for more than a day\. /)
  })
})
