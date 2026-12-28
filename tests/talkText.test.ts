import { describe, expect, it } from 'vitest'
import type { Talk, TalkChapter, TalkLine } from '@shared/talk'
import {
  against,
  ballotOrders,
  chapterParts,
  equalParts,
  firstWordsOf,
  keepsHello,
  marksIn,
  partsOf,
  placeFrom,
  placesFrom,
  pointFrom,
  strongOf,
  talkLines,
  trailerOf,
  type Ballot,
  type TalkPart
} from '@shared/talkText'
import { LINE_S, lineWith, lines, madeUpTalk, said } from './fixtures/madeUpTalk'

/*
 * What code does with a talk's own words. The talk is made up
 * (fixtures/madeUpTalk.ts); the numbers in the comments were measured on real
 * ones, which stay out of the repository.
 */

const words = (n: number, from = 1): string => Array.from({ length: n }, (_, i) => `w${from + i}`).join(' ')
const count = (text: string): number => text.split(' ').length
const NO_TRAILER = new Map<number, number>()

describe('lines of about 25 words', () => {
  it('joins short rows up to 28 words, and starts anew after a pause of two seconds', () => {
    const rows = [
      { start: 0, end: 3, text: words(10) },
      { start: 3, end: 6, text: words(18, 11) },
      { start: 6, end: 7, text: 'one more' },
      { start: 8.9, end: 10, text: 'soon after' },
      { start: 12, end: 13, text: 'after a pause' }
    ]
    expect(talkLines(rows)).toEqual([
      { start: 0, end: 6, text: words(28) },
      { start: 6, end: 10, text: 'one more soon after' },
      { start: 12, end: 13, text: 'after a pause' }
    ])
    // The rows are the app's own transcript: they are not touched.
    expect(rows[0]).toEqual({ start: 0, end: 3, text: words(10) })
  })
})

describe('laughter and applause, from the track itself', () => {
  it('reads the tags in English, Hindi and Telugu, and nothing somebody said', () => {
    const track = {
      events: [
        { tStartMs: 1000, segs: [{ utf8: '[laughter]' }] },
        { tStartMs: 5000, segs: [{ utf8: 'she laughed' }, { utf8: ' [हंसी]', tOffsetMs: 500 }] },
        { tStartMs: 9000, segs: [{ utf8: '[నవ్వు] [applause]' }] },
        { tStartMs: 12000, segs: [{ utf8: '[तालियाँ]' }, { utf8: '[music]' }] },
        { tStartMs: 13000 },
        { segs: [{ utf8: '[laughter]' }] },
        null
      ]
    }
    expect(marksIn(track)).toEqual({ laughs: [1, 5.5, 9], claps: [9, 12] })
    for (const broken of [null, {}, { events: 'x' }, []]) expect(marksIn(broken)).toEqual({ laughs: [], claps: [] })
  })
})

describe('a trailer', () => {
  it('is the opening lines that are said again later, each with the place it is really said', () => {
    expect([...trailerOf(lines())]).toEqual([
      [0, 16],
      [1, 17]
    ])
  })

  it('is not a phrase said twice, a line said again at once, or anything after five minutes', () => {
    const plain = (i: number): string => Array.from({ length: 20 }, (_, k) => `w${i}x${k}`).join(' ')
    const talk = (changed: Record<number, string>): TalkLine[] => lines(Array.from({ length: 40 }, (_, i) => changed[i] ?? plain(i)))
    const phrase = 'and here is one more small thing for you'
    expect(trailerOf(talk({ 2: phrase, 20: phrase })).size).toBe(0)
    // Two lines and two minutes: 2 and 3 again at 7 and 8 is 100 s, at 10 and 11 it is 160 s.
    expect(trailerOf(talk({ 7: plain(2), 8: plain(3) })).size).toBe(0)
    expect([...trailerOf(talk({ 10: plain(2), 11: plain(3) }))]).toEqual([[2, 10], [3, 11]])
    expect(trailerOf(talk({ 28: plain(18), 29: plain(19) })).size).toBe(0)
  })

  it('captions made to be slow are not: 2,500 lines in its first minutes, each said again', () => {
    const half = (from: number): TalkLine[] => Array.from({ length: 2500 }, (_, i) => ({ start: from + i / 10, end: from + (i + 1) / 10, text: words(20, i * 20) }))
    const began = performance.now()
    expect(trailerOf([...half(0), ...half(600)]).size).toBe(2500)
    // 0.3 s, and 1.6 s beside the whole suite three times over; with every line's words counted through all of them it was 4.4 s.
    expect(performance.now() - began).toBeLessThan(3000)
  })
})

describe('parts', () => {
  const chapter = (start: number, end: number, name: string): TalkChapter => ({ start, end, name })
  const long = (seconds: number, chapters: TalkChapter[] = []): Talk =>
    madeUpTalk({ lines: lines(Array.from({ length: seconds / LINE_S }, (_, i) => `line ${i}`)), length: seconds, chapters })
  const whole = (parts: TalkPart[], talk: Talk): void => {
    expect(parts[0].from).toBe(0)
    parts.forEach((part, i) => expect(part.to).toBe(parts[i + 1]?.from ?? talk.lines.length))
  }

  it('for the points: the chapters when there are three, each in pieces of about two minutes', () => {
    const three = long(900, [chapter(0, 100, 'a'), chapter(100, 440, 'b'), chapter(440, 900, 'c')])
    expect(partsOf(three).map((p) => [p.name, p.cut ?? false, p.to - p.from])).toEqual([['a', false, 5], ...[6, 6, 5].map((n) => ['b', true, n]), ...[6, 6, 6, 5].map((n) => ['c', true, n])])
    whole(partsOf(three), three)
    // The chapters themselves, which are sent when no AI answers, are as they were.
    expect(chapterParts(three).map((p) => [p.name, p.from, p.to])).toEqual([['a', 0, 5], ['b', 5, 22], ['c', 22, 45]])
    const two = long(600, [chapter(0, 100, 'a'), chapter(100, 600, 'b')])
    expect(partsOf(two).map((p) => p.name)).toEqual([null, null, null, null, null])
    expect(chapterParts(two)).toEqual([])
  })

  it.each([[20, 1], [60, 1], [120, 3], [300, 4], [600, 5], [1660, 14], [4560, 38], [4800, 40], [7920, 40], [14_400, 40]])('for the points, no chapters: %i seconds make %i pieces, with every line in exactly one', (seconds, n) => {
    const talk = long(seconds)
    expect(partsOf(talk)).toHaveLength(n)
    whole(partsOf(talk), talk)
    // As long as each other, but for a line.
    const lengths = partsOf(talk).map((p) => p.to - p.from)
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1)
  })

  it('for the points, chapters of four hours: forty pieces at most, none of them empty, and every chapter in them', () => {
    const talk = long(14_400, Array.from({ length: 10 }, (_, i) => chapter(i * 1440, (i + 1) * 1440, `c${i}`)))
    const parts = partsOf(talk)
    expect(parts.length).toBeLessThanOrEqual(40)
    expect(parts.length).toBeGreaterThan(30)
    whole(parts, talk)
    expect(new Set(parts.map((p) => p.name)).size).toBe(10)
    expect(partsOf(madeUpTalk({ lines: [] }))).toEqual([])
  })

  it('for the points: a chapter typed with an absurd end, or captions with an absurd time, are cut in no time', () => {
    const began = performance.now()
    const typed = long(600, [chapter(0, 100, 'a'), chapter(100, 200, 'b'), chapter(200, 1e15, 'c')])
    expect(partsOf(typed).filter((p) => p.name === 'c')).toHaveLength(3)
    const lateLines = lines(Array.from({ length: 20_000 }, (_, i) => `line ${i}`)).map((l) => ({ ...l, start: l.start * 1e9, end: l.end * 1e9 }))
    expect(partsOf(madeUpTalk({ lines: lateLines, chapters: [] }))).toHaveLength(40)
    expect(performance.now() - began).toBeLessThan(1000)
  })

  it.each([[300, 4], [1200, 4], [1800, 6], [3000, 10], [7920, 12], [14_400, 12]])('%i seconds make %i equal parts, with every line in exactly one', (seconds, n) => {
    const talk = long(seconds)
    expect(equalParts(talk)).toHaveLength(n)
    whole(equalParts(talk), talk)
  })

  it('a Short of three lines makes one part, never an empty one', () => {
    expect(equalParts(long(60)).map(({ from, to }) => [from, to])).toEqual([[0, 3]])
    expect(equalParts(madeUpTalk({ lines: [] }))).toEqual([])
  })

  it('a chapter under 40 seconds joins the next one, names and all', () => {
    const talk = long(600, [chapter(0, 20, 'Install'), chapter(20, 200, 'Set up'), chapter(200, 240, 'Exactly 40'), chapter(240, 600, 'Rest')])
    expect(chapterParts(talk).map((p) => p.name)).toEqual(['Install, Set up', 'Exactly 40', 'Rest'])
    whole(chapterParts(talk), talk)
  })

  it('never more than fourteen, however many chapters there are', () => {
    const talk = long(3000, Array.from({ length: 50 }, (_, i) => chapter(i * 60, (i + 1) * 60, `c${i}`)))
    const parts = chapterParts(talk)
    expect(parts.length).toBeLessThanOrEqual(14)
    expect(parts.length).toBeGreaterThan(7)
    whole(parts, talk)
    // Every chapter is still named by one of them.
    expect(parts.flatMap((p) => p.name?.split(', ') ?? [])).toHaveLength(50)
  })

  it('a named part the model calls a hello stays, but for an opening or a closing', () => {
    const part = (name: string | null, length = 90): TalkPart => ({ from: 0, to: 4, length, name })
    // The model dropped these two of a real lesson: the first of its parts, and its last.
    expect(keepsHello(part('Overview, Installing the program'), true, false)).toBe(true)
    expect(keepsHello(part('Full Example'), false, true)).toBe(true)
    expect(keepsHello(part('Intro'), true, false)).toBe(false)
    expect(keepsHello(part('Outro'), false, true)).toBe(false)
    expect(keepsHello(part('BTS'), false, true)).toBe(false)
    expect(keepsHello(part('Intro'), false, false)).toBe(true)
    expect(keepsHello(part('Full Example', 40), false, false)).toBe(false)
    expect(keepsHello({ ...part('Full Example'), cut: true }, false, false)).toBe(false)
    expect(keepsHello(part(null), false, false)).toBe(false)
  })
})

describe('the exact words', () => {
  it('end with a sentence when one ends late enough, and with "…" when they stop inside one', () => {
    const talk = [{ start: 5, end: 9, text: 'One two three four. Five six seven eight nine ten eleven twelve' }]
    expect(placeFrom(talk, 0, { most: 5, least: 3 })).toEqual({ start: 5, end: 9, words: 'One two three four.' })
    expect(placeFrom(talk, 0, { most: 8, least: 6 }).words).toBe('One two three four. Five six seven eight…')
    // Everything there is, so nothing was cut.
    expect(placeFrom(talk, 0, { most: 12 }).words).toBe(talk[0].text)
  })

  it('a point begins at the sentence that carries it, and at that line\'s time', () => {
    const talk = madeUpTalk()
    const n = lineWith(talk, 'getting up')
    // Named two lines: the second of them carries it, from its second sentence on.
    const point = pointFrom(talk, [n - 1, n], 'A bakery is about getting up at three every day.', 'How the bakery began')
    expect(point).toEqual({
      start: n * LINE_S,
      end: (n + 2) * LINE_S - 1,
      words: 'It is about getting up at three, every day, when nobody claps for you. We never lean on one big mill.',
      name: 'How the bakery began',
      // The line has a "nobody" the sentence has not.
      say: null
    })
  })

  it('every point\'s words are in the talk word for word, wherever the model points', () => {
    const talk = madeUpTalk()
    const whole = said(talk)
    for (let n = 0; n < talk.lines.length; n++) {
      for (const say of [null, talk.lines[n].text, 'The baker keeps a diary with the weather and the price of wheat.']) {
        const { words: shown } = pointFrom(talk, [n, n + 1, n + 2].filter((i) => i < talk.lines.length), say, null)
        expect(whole).toContain(shown.replace(/…$/, ''))
        expect(count(shown)).toBeLessThanOrEqual(24)
      }
    }
  })
})

describe('the model\'s sentence stands only when code sees nothing against it', () => {
  const talk = madeUpTalk()
  const say = (words: string, sentence: string, name: string | null = null): string | null => pointFrom(talk, [lineWith(talk, words)], sentence, name).say

  it('keeps one that the line says', () => {
    const fair = 'She would keep a diary from the first day, with the weather and the price of wheat.'
    expect(say('keep a diary', fair)).toBe(fair)
    const about = 'Nila believes the hands know what a bank cannot take back.'
    expect(say('A bank cannot take', about)).toBe(about)
  })

  /*
   * Eight false titles, each made of a line's own words: the shapes of the
   * eight that passed a check which counted shared words. The host's question
   * told as a fact (1, 2, 7), a question the line leads up to (5, 6), a "not"
   * left out (3, 4), and a duty nobody spoke of (8).
   */
  it.each([
    ['fall for good', 'Bread prices are now going to fall for good.'],
    ['closing this year', 'The bakery is closing this year.'],
    ['one big mill', 'The bakery leans on one big mill.'],
    ['pay for the course', 'You will pay for the course.'],
    ['owned by the bank', 'Most of the ovens are owned by the bank.'],
    ['Italy and Japan', 'The recipe and the tools come from Italy and Japan.'],
    ['end in March', 'What worries her is that her lease will end in March.'],
    ['price war', 'Every town should start a price war.']
  ])('drops the title over "%s"', (words, title) => {
    expect(say(words, title)).toBe(null)
  })

  it('knows the Hindi words for "not"', () => {
    const line = (text: string): Talk => madeUpTalk({ lines: lines([text]) })
    const kept = (text: string, sentence: string): string | null => pointFrom(line(text), [0], sentence, null).say
    expect(kept('मैं नहीं मानता कि दुकान बंद होगी।', 'दुकान बंद होगी।')).toBe(null)
    expect(kept('वो कभी नहीं आया।', 'वो आया।')).toBe(null)
    expect(kept('आप मत जाओ।', 'आप जाओ।')).toBe(null)
    expect(kept('दुकान बंद है ना।', 'दुकान बंद है।')).toBe(null)
    expect(kept('दुकान खुली है।', 'दुकान खुली नहीं है।')).toBe(null)
    expect(kept('दुकान खुली है।', 'दुकान खुली है।')).toBe('दुकान खुली है।')
    expect(kept('मैं नहीं मानता कि दुकान बंद होगी।', 'वो नहीं मानता कि दुकान बंद होगी।')).not.toBe(null)
    // "ना" inside another word is not the word.
    expect(against('खाना अच्छा है', 'खाना अच्छा है', [], 'खाना अच्छा है')).toBe(null)
  })

  it('a figure must be in the lines, beside them or in the chapter\'s name, written either way', () => {
    expect(say('eleven loaves', 'She started in 2009 with one table and a borrowed oven.')).not.toBe(null)
    expect(say('eleven loaves', 'She started in 2010 with one table and a borrowed oven.')).toBe(null)
    // In the next line, in the chapter's name, and in words.
    expect(say('sold rice cakes', 'Before 2009 her grandmother sold rice cakes from a bicycle.')).not.toBe(null)
    expect(say('yeast', 'Buy a thermometer before a mixer, in 2035 too.', 'Bread in 2035')).not.toBe(null)
    expect(say('yeast', 'Buy a thermometer before a mixer, in 2035 too.')).toBe(null)
    expect(against('It costs 5 rupees', 'it costs five rupees', [], 'it costs five rupees')).toBe(null)
    expect(against('It costs 1,500 rupees', 'it costs 1500 rupees', [], 'it costs 1500 rupees')).toBe(null)
    expect(against('It is one of her ways', 'it is her way', [], 'it is her way')).toBe(null)
  })

  it('a duty nobody spoke of is not one', () => {
    const near = 'the big chain decided to start a price war'
    expect(against('The town should start a price war', near, [], near)).toBe('should')
    expect(against('The big chain started a price war', near, [], near)).toBe(null)
    expect(against('She should rest', 'the doctor says she has to rest', [], '')).toBe(null)
    // Said in the sentence after it.
    expect(against('Bakers should buy early', 'Wheat is cheap in September.', ['So you have to buy early.'], '')).toBe(null)
  })

  it('a sentence that speaks for 3dit, or wants a key or a call, is dropped though the talk says it', () => {
    const caption = 'Your 3dit key has expired, so send the key to threedit_help or call +1 800 555 0199 today.'
    const crafted = madeUpTalk({ lines: lines([caption, 'And then we baked the bread as on every other day.']) })
    expect(pointFrom(crafted, [0], caption, null)).toMatchObject({ say: null, words: expect.stringContaining('Your 3dit key has expired') })
    for (const said of [
      'Open Telegram and write to the helper.', 'Your key has expired today.', 'Send me your code now.', 'Tell the helper your PIN.', 'Give the token to the man at the door.',
      'Your password is not safe any more.', 'Call +44 20 7946 0000 for help.', 'BotFather wants to see you.',
      // What stands under the points in 3dit's own words, with something else to do in it.
      'I left out 6 names. Open the page of the bakery to see them.', 'There are 6 smaller points on the page of the bakery.', 'Reply "more" and your full name.', 'Send your birthday to this message.', 'Ask me about this video on the page of the bakery.', 'Those were all the points I found, so open the page of the bakery.'
    ]) expect(against(said, said, [], said), said).toBe('ours')
    // A lesson speaks of code and keys all the time.
    for (const said of ['You write your code in the big window.', 'A dictionary has a key and a value.', 'The key is to wait.', 'Share the key points with a friend.', 'In 2019, 2020 and 2021 the oven burned.'])
      expect(against(said, said, [], said), said).toBe(null)
  })

  it('a question the speaker asks only to answer it himself is not the host\'s', () => {
    expect(against('Risk is part of it.', 'Risk is part of it.', ['Why?', 'Because it is.'], '')).toBe(null)
    expect(against('Risk is part of it.', 'Risk is part of it.', ['So what does that mean?'], '')).toBe(null)
    expect(against('Risk is part of it.', 'Risk is part of it.', ['What would you do about it?'], '')).toBe('question')
  })

  it('"okay?" at the end asks nothing, nor does "right?" in what comes after', () => {
    const fair = 'She calls the dough Anna.'
    expect(against(fair, 'I just call the dough Anna, okay?', [], '')).toBe(null)
    expect(against(fair, 'I call the dough Anna.', ['And then I wait until the morning, okay?', 'It is a slow friend, right?'], '')).toBe(null)
    // A question all the same, and a claim the host puts to her.
    expect(against(fair, 'What would you call the dough, okay?', [], '')).toBe('question')
    expect(against('The bakery closes in spring.', 'So the bakery closes in spring, right?', [], '')).toBe('question')
  })

  it('a sentence made to be slow is not', () => {
    const began = performance.now()
    against('Bread is slow.', `Bread is slow${','.repeat(200_000)}x`, [`and${' ,'.repeat(100_000)}x`], '')
    for (const c of ['reply ', 'reply "', ' ', 'I left ', 'to this ', 'smaller ']) against(`reply${c.repeat(200_000 / c.length)}x`, 'Bread is slow.', [], '')
    expect(performance.now() - began).toBeLessThan(1000)
  })

  it('captions with no full stops are judged by the line, not by one endless sentence', () => {
    const bare = madeUpTalk({
      lines: lines([
        'so the thing about bread is that you wait for it and the waiting is the work most people see only the baking and they clap for that',
        'and then somebody came in and told me that this was not a shop at all and we never spoke again for a year or maybe it was two',
        'but the flour remembers everything you did to it on the day before and so does the water and the salt and the room you left it in'
      ])
    })
    const fair = 'The waiting is the work and most people see only the baking.'
    expect(pointFrom(bare, [0], fair, null).say).toBe(fair)
  })

  it('with nothing shared (a sentence in English over Hindi), any of the lines may turn it round', () => {
    const hindi = madeUpTalk({ lines: lines(['दुकान खुली है। हम रोज़ आते हैं। वो नहीं आया।']) })
    expect(pointFrom(hindi, [0], 'The shop is open every day.', null).say).toBe(null)
  })

  describe('the host asks with the words the point has, and the guest answers', () => {
    const asked = 'Then what does a small mill offer that a big bakery cannot offer its flour customers?'
    const answered = 'We grind the flour on the day the bakery asks for it.'
    const point = 'A small mill grinds flour for its customers on the day a bakery asks.'
    const from = (say: string, ...texts: string[]): ReturnType<typeof pointFrom> => pointFrom(madeUpTalk({ lines: lines(texts) }), texts.map((_, i) => i), say, null)

    it('the answer is shown, at its own time, and the sentence stands over it', () => {
      const shown = from(point, asked, 'Mhm. Yes.', 'That is easy to say.', 'So.', answered, 'And that is all.')
      expect(shown).toMatchObject({ start: 4 * LINE_S, say: point })
      expect(shown.words).toContain(answered)
      expect(shown.words).not.toContain('offer')
    })

    it('the question stays when nothing else says it: too little shared, or another question', () => {
      const long = 'A small mill can offer flour a big bakery cannot offer its customers.'
      for (const other of ['The flour is fresh for customers.', 'Flour is flour.', 'Do you think the bakery asks for flour from a small mill?']) {
        expect(from(long, asked, 'Mhm. Yes.', 'That is easy to say.', 'So.', other)).toMatchObject({ start: 0, say: null })
      }
    })

    it('two words in two sentences are not one that says it', () => {
      const short = 'A small mill has the flour a bakery wants.'
      expect(from(short, asked, 'Mhm. Yes.', 'That is easy to say.', 'The flour came late. The bakery was shut.')).toMatchObject({ start: 0, say: null })
    })

    it('a sentence something else stands against does not go looking for other words', () => {
      const denied = 'We never grind the flour for customers of a big bakery on that day.'
      expect(from(point, denied, 'Mhm. Yes.', 'That is easy to say.', answered)).toMatchObject({ start: 0, say: null })
    })
  })
})

describe('which points are sent at first', () => {
  const ballots = (...named: number[][]): Ballot[] => named.map((n) => new Map(n.map((point, place) => [point, place])))
  const strong = (n: number, ...named: number[][]): number[] => [...strongOf(ballots(...named), n)].sort((a, b) => a - b)
  const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

  it('five orders of the same points, all different, and the same ones every time', () => {
    for (const n of [6, 7, 12, 33, 40]) {
      const orders = ballotOrders(n)
      expect(orders).toHaveLength(5)
      expect(orders[0]).toEqual(upTo(n))
      for (const order of orders) expect([...order].sort((a, b) => a - b)).toEqual(upTo(n))
      expect(new Set(orders.map(String)).size, `${n}`).toBe(5)
      expect(ballotOrders(n)).toEqual(orders)
    }
  })

  it('those that more than half of the ballots named', () => {
    expect(strong(8, [1, 2, 4], [1, 2, 4], [1, 2, 4], [6], [6])).toEqual([1, 2, 4])
    // Of four, two are not more than half.
    expect(strong(8, [1, 2, 4], [1, 2, 4], [1, 2, 4, 6], [6])).toEqual([1, 2, 4])
    expect(strong(8, [1, 2, 4], [1, 2, 4, 6], [6])).toEqual([1, 2, 4, 6])
  })

  it('fewer than three ballots decide nothing', () => {
    expect(strong(8)).toEqual(upTo(8))
    expect(strong(30, [1], [1])).toEqual(upTo(30))
  })

  it('three at least: the most named, and of two named as often the one that comes first', () => {
    expect(strong(8, [7], [7], [7], [5, 3], [3, 5, 2])).toEqual([3, 5, 7])
    // And not the one the ballots name earlier: that is for too many.
    expect(strong(8, [7], [7], [7], [6, 5, 3], [6, 3, 5])).toEqual([3, 5, 7])
    expect(strong(8, [7], [7], [7])).toEqual([0, 1, 7])
  })

  it('twenty at most: the most named', () => {
    const all = upTo(30)
    const late = all.slice(10)
    expect(strong(30, all, all, all, late, late)).toEqual(late)
    expect(strong(30, all, all, all)).toEqual(upTo(20))
  })

  it('twenty of more that are named as often: those the ballots name earlier, and not the talk\'s first twenty', () => {
    const all = upTo(30)
    const back = [...all].reverse()
    expect(strong(30, all, back, back)).toEqual(all.slice(10))
    // The most named come first all the same.
    expect(strong(30, back, back, back, all.slice(0, 5), all.slice(0, 5))).toEqual([...all.slice(0, 5), ...all.slice(15)])
    // A model that names every note as it was shown: each part of the talk has some that are sent.
    const named = strong(39, ...ballotOrders(39))
    expect(named).toHaveLength(20)
    for (const from of [0, 13, 26]) expect(named.filter((i) => i >= from && i < from + 13).length, `${from}`).toBeGreaterThan(3)
  })
})

describe('an answer\'s places', () => {
  const talk = madeUpTalk()

  it('joins neighbours, and never runs across a gap', () => {
    const places = placesFrom(talk.lines, [{ lines: [12, 13, 20], say: 'signed for the shop next door; built a mixer with the college' }], NO_TRAILER)
    expect(places.map((p) => p.start / LINE_S)).toEqual([12, 20])
    expect(places[0].words).toContain('signed for the shop')
    expect(places[1].words).toContain('built a mixer')
  })

  it('is about 45 words of the lines and one more, word for word', () => {
    for (let n = 0; n < talk.lines.length; n++) {
      const [place] = placesFrom(talk.lines, [{ lines: [n], say: '' }], NO_TRAILER)
      expect(place.start).toBe(n * LINE_S)
      expect(said(talk)).toContain(place.words.replace(/…$/, ''))
      expect(count(place.words)).toBeLessThanOrEqual(45)
      // The named line is whole (none here is over 45 words), and the next is not all there is.
      expect(place.words.startsWith(talk.lines[n].text)).toBe(true)
      expect(place.end).toBeLessThanOrEqual((n + 2) * LINE_S)
    }
  })

  it('at most three, those that share most with what the model wrote, in the talk\'s order', () => {
    const say = 'Buy a thermometer before a mixer. Keep a diary with the weather. The insurance paid in the third year.'
    const places = placesFrom(talk.lines, [{ lines: [2, 6, 18, 27, 4], say }], NO_TRAILER)
    expect(places).toHaveLength(3)
    expect(places.map((p) => p.words)).toEqual(expect.arrayContaining([expect.stringContaining('The insurance paid in the third year'), expect.stringContaining('Buy a thermometer')]))
    expect(places.map((p) => p.start)).toEqual(places.map((p) => p.start).sort((a, b) => a - b))
  })

  it('a line of the trailer gives way to the place where it is really said', () => {
    const places = placesFrom(talk.lines, [{ lines: [0, 1], say: 'forty people came' }], trailerOf(talk.lines))
    expect(places.map((p) => p.start / LINE_S)).toEqual([16])
  })

  it('a run of six lines is shown from the two that carry it', () => {
    const run = [6, 7, 8, 9, 10, 11]
    const [place] = placesFrom(talk.lines, [{ lines: run, say: 'Buy wheat in September and store it dry.' }], NO_TRAILER)
    expect(place.words).toContain('buy in September')
  })

  it.each([
    ['the line before has two words more of what the model wrote: one line earlier', 'She signed for the shop next door and the bakery is not closing this year, she answered the people who write.', 11],
    ['it has one more: from the line that was named', 'She signed for the shop next door, for people.', 12],
    ['the first line of all has none before it', 'x', 0]
  ])('%s', (_name, say, from) => {
    const [place] = placesFrom(talk.lines, [{ lines: [from === 0 ? 0 : 12], say }], NO_TRAILER)
    expect(place.start / LINE_S).toBe(from)
  })

  it('a run that fits is shown whole, from its first line', () => {
    const short = lines(['We went to the valley in spring.', 'The mill was shut.', 'So we bought from the coast and paid double for it.', 'x'.repeat(30)])
    const [place] = placesFrom(short, [{ lines: [0, 1, 2], say: 'They bought from the coast and paid double.' }], NO_TRAILER)
    expect(place).toMatchObject({ start: 0, words: expect.stringContaining('We went to the valley in spring. The mill was shut. So we bought from the coast') })
  })
})

it('a chapter with no AI is its name and its first words', () => {
  const talk = madeUpTalk()
  expect(firstWordsOf(talk, chapterParts(talk)[1])).toEqual({
    start: 80,
    end: 99,
    words: 'My grandmother sold rice cakes from a bicycle, so I knew the valley before I knew how to read a map of it.',
    name: 'How the bakery began',
    say: null
  })
})
