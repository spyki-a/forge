import { describe, expect, it } from 'vitest'
import { DEFAULT_TEXT, type TextSpec, type WordColour } from '@shared/timeline'
import { newWordColour, retyped, typeOn, withWordColour, wordAfter, wordColours, wordsOnCard, type TypingRun } from '@shared/render/wordColour'

/*
 * Words in a colour of their own (render/wordColour.ts): what a file may put
 * in the list, what the chips are told, and which word a colour is on once the
 * words around it have changed.
 *
 * In the examples a star after a word is its colour; `*a` and `*b` are two.
 */

const COLOURS: Record<string, string> = { '': '#ff0000', a: '#00ff00', b: '#0000ff' }
const card = (content: string, over: Partial<TextSpec> = {}): TextSpec => ({ ...DEFAULT_TEXT, content, version: 1, ...over })

/** 'WE TURN LONG* VIDEOS' as a card. */
function read(marked: string): TextSpec {
  const wordColors: WordColour[] = []
  let word = -1
  const content = marked.replace(/\S+/g, (text) => {
    word++
    const star = /\*([ab]?)$/.exec(text)
    if (!star) return text
    wordColors.push({ word, color: COLOURS[star[1]] })
    return text.slice(0, star.index)
  })
  return card(content, wordColors.length > 0 ? { wordColors } : {})
}
/** And back: a colour on a number past the last word shows as `word 9*`, so none is lost from sight. */
function show(spec: Pick<TextSpec, 'content' | 'wordColors'>): string {
  const left = new Map((spec.wordColors ?? []).map(({ word, color }) => [word, color]))
  let word = -1
  const text = spec.content.replace(/\S+/g, (one) => {
    word++
    const color = left.get(word)
    left.delete(word)
    return color ? `${one}*${Object.entries(COLOURS).find(([, c]) => c === color)![0]}` : one
  })
  return [text, ...[...left.keys()].map((n) => `word ${n}*`)].join(' ')
}
const change = (from: string, content: string): string => {
  const spec = read(from)
  return show({ ...spec, ...retyped(spec, content) })
}

describe('a colour stays on its word', () => {
  it.each([
    ['typing inside the word', 'WE TURN LONG* VIDEOS', 'WE TURN LOONG* VIDEOS'],
    ['a word in front of all', 'WE TURN LONG* VIDEOS', 'NOW WE TURN LONG* VIDEOS'],
    ['a word just before it', 'WE TURN LONG* VIDEOS', 'WE TURN VERY LONG* VIDEOS'],
    ['the word taken out', 'WE TURN LONG* VIDEOS', 'WE TURN VIDEOS'],
    ['the word before it taken out', 'WE TURN LONG* VIDEOS', 'WE LONG* VIDEOS'],
    ['another word in its place', 'WE TURN LONG* VIDEOS', 'WE TURN BORING* VIDEOS'],
    ['two words in its place', 'WE TURN LONG* VIDEOS', 'WE TURN VERY* BORING* VIDEOS'],
    ['two equal words, the plain one gone', 'NO NO* YES', 'NO* YES'],
    ['a word between two equal ones', 'NO NO* YES', 'NO BIG NO* YES'],
    ['a third equal word after them', 'GO* GO', 'GO* GO GO'],
    ['the line break moved', 'WE TURN\nLONG* VIDEOS', 'WE TURN LONG*\nVIDEOS'],
    ['an empty line put in', 'WE TURN LONG* VIDEOS', 'WE TURN\n\nLONG* VIDEOS'],
    ['another text altogether', 'WE TURN LONG* VIDEOS', 'THIS IS MY REEL'],
    ['another text with the word in it', 'WE TURN LONG* VIDEOS', 'THE LONG* WAY HOME'],
    ['small letters and a comma', 'WE TURN LONG* VIDEOS', 'we turn long,* videos'],
    ['joined to the next', 'WE TURN LONG* VIDEOS', 'WE TURN LONGVIDEOS*'],
    ['joined, two colours: the first', 'WE TURN LONG*a VIDEOS*b', 'WE TURN LONGVIDEOS*a'],
    ['cut in two', 'WE TURN LONGFORM* INTO', 'WE TURN LONG* FORM* INTO'],
    ['a card of one word, put right', 'HELO*', 'HELLO*'],
    ['a card of one word, one more added', 'HELLO*', 'HELLO* THERE'],
    ['everything taken out', 'WE TURN LONG*', ''],
    ['Hindi, a word in front', 'प्रिय मित्र* किताब', 'मेरे प्रिय मित्र* किताब'],
    ['Hindi, its full stop', 'यह मेरी किताब*', 'यह मेरी किताब।*'],
    ['Telugu, typing inside the word', 'మీ వీడియో* బాగుంది', 'మీ వీడియోలు* బాగుంది'],
    ['an emoji, a word put in', 'GO BIG 🚀*', 'GO VERY BIG 🚀*'],
    ['two emoji, the first taken out', '❤️ ⭐️* NOW', '⭐️* NOW'],
    ['a price changed', 'ONLY $20* TODAY', 'ONLY $25* TODAY'],
    ['two of one colour, the word between them out', 'A* B C*', 'A* C*'],
    ['two coloured words, one in their place', 'MAKE LONG* VIDEOS* SHORT', 'MAKE CLIPS* SHORT'],
    ['two colours, as many words in their place', 'WE LONG*a VIDEOS*b NOW', 'WE SHORT*a CLIPS*b NOW'],
    // The same word twice, and the one with the colour is the one that changed.
    ['of two equal words, the second', 'NO NO* EXCUSES', 'NO MORE* EXCUSES'],
    ['of two equal words, the first', 'MORE* MORE VIDEOS', 'MANY* MORE VIDEOS'],
    ['of three equal words, the middle one', 'NO NO* NO', 'NO YES* NO'],
    // More than one change in one go, where only the spelling says which word is which.
    ['a comma and quotes, and a word in front', 'WE TURN LONG* VIDEOS', 'WE TURN VERY “LONG,”* VIDEOS!'],
    ['an accent written as a sign of its own, and a word in front', 'MY CAFE\u0301* TODAY', 'MY OLD CAF\u00c9* NOW'],
    ['of two words alike but for a capital, the one spelt the same', 'OH Go* NOW', 'MY GO Go* DAY']
  ])('%s: %s', (_what, from, to) => {
    expect(change(from, to.replace(/\*[ab]?(?=\s|$)/g, ''))).toBe(to)
  })

  it('the Director’s picked word moves by the same rule, and goes with its word', () => {
    const picked = card('WE TURN LONG VIDEOS', { highlight: { word: 2, color: '#FFD400', scale: 1.15 } })
    expect(retyped(picked, 'NOW WE TURN LONG VIDEOS').highlight).toEqual({ word: 3, color: '#FFD400', scale: 1.15 })
    // One word stays picked, the first of what came in its place.
    expect(retyped(picked, 'WE TURN VERY BORING VIDEOS').highlight).toEqual({ word: 2, color: '#FFD400', scale: 1.15 })
    const gone = retyped(picked, 'WE TURN VIDEOS')
    expect('highlight' in gone).toBe(true)
    expect(gone.highlight).toBeUndefined()
    expect('wordColors' in gone).toBe(false)
  })

  it('with a colour of its own beside the picked one, both keep to theirs', () => {
    const both = card('NO NO YES', { highlight: { word: 1 }, wordColors: [{ word: 2, color: '#ff0000' }] })
    expect(retyped(both, 'NO BIG NO YES')).toEqual({ content: 'NO BIG NO YES', highlight: { word: 2 }, wordColors: [{ word: 3, color: '#ff0000' }] })
  })

  it('a card with neither is written as it always was: its words and nothing more', () => {
    expect(retyped(card('ONE TWO'), 'ONE')).toStrictEqual({ content: 'ONE' })
  })

  it('where one word went: the chip pressed before the words changed', () => {
    expect(wordAfter('NO NO EXCUSES', 1, 'NO MORE EXCUSES')).toBe(1)
    expect(wordAfter('WE TURN LONG VIDEOS', 2, 'NOW WE TURN LONG VIDEOS')).toBe(3)
    expect(wordAfter('WE TURN LONG VIDEOS', 2, 'WE TURN VIDEOS')).toBeNull()
    expect(wordAfter('WE TURN LONG VIDEOS', 2, 'WE TURN VERY BORING VIDEOS')).toBe(2)
  })

  it('whatever is made of whatever, no colour stands on a word that is not there, and the same words keep their list', () => {
    const words = ['A', 'B', 'C', 'NO', 'no', '🚀', 'मित्र', 'x,', 'AB']
    // A made-up order of its own, the same in every run.
    let seed = 7
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const text = (): string => Array.from({ length: next(8) }, () => words[next(words.length)]).join([' ', '\n', '  '][next(3)])
    for (let i = 0; i < 4000; i++) {
      const [before, after] = [text(), text()]
      const count = before.split(/\s+/).filter(Boolean).length
      const wordColors = Array.from({ length: count }, (_, word) => ({ word, color: `#00000${next(3)}` })).filter(() => next(3) === 0)
      if (wordColors.length === 0) continue
      const from = card(before, { wordColors })
      expect(retyped(from, before).wordColors).toEqual(wordColors)
      const list = retyped(from, after).wordColors ?? []
      const there = after.split(/\s+/).filter(Boolean).length
      expect(list.every(({ word }, k) => word >= 0 && word < there && (k === 0 || list[k - 1].word < word)), JSON.stringify([before, after])).toBe(true)
    }
  })

  it('a book in a card is compared where it changed, and one pasted over another not word by word with every other', () => {
    const words = Array.from({ length: 20_000 }, (_, i) => `w${i % 700}`)
    const from = card(words.join(' '), { wordColors: [{ word: 1, color: '#ff0000' }, { word: 19_999, color: '#0000ff' }] })
    const longer = [...words.slice(0, 10_000), 'new', ...words.slice(10_000)].join(' ')
    const began = performance.now()
    expect(retyped(from, longer).wordColors).toEqual([{ word: 1, color: '#ff0000' }, { word: 20_000, color: '#0000ff' }])
    expect(retyped(from, `another ${longer} here`).wordColors).toBeUndefined()
    // 11 ms on the Mac; every pair would be 400 million.
    expect(performance.now() - began).toBeLessThan(2000)
  })
})

/*
 * Letter by letter, with the time of each key. What a key makes is compared
 * with the words as they were when its run of typing began, and a run ends: it
 * once ended at nothing but a click, and four ordinary sessions lost the colour
 * or spread it over their words.
 */
describe('a colour through a whole typing session', () => {
  interface Step { at: string; after?: true; del?: number; type?: string; paste?: string; pause?: number }
  const type = (from: string, steps: Step[]): string => {
    let spec = read(from)
    let run: TypingRun | null = null
    let time = 1_000_000
    const key = (content: string, pause: number): void => {
      time += pause
      run = typeOn(run, spec, content, time)
      spec = { ...spec, ...retyped(run.from, content, run.touched) }
    }
    for (const { at, after, del = 0, type: letters = '', paste, pause = 3000 } of steps) {
      let place = spec.content.indexOf(at) + (after ? at.length : 0)
      let wait = pause
      if (paste !== undefined) {
        key(spec.content.slice(0, place) + paste + spec.content.slice(place + del), pause)
        continue
      }
      for (let k = 1; k <= del; k++, wait = 100) key(spec.content.slice(0, place + del - k) + spec.content.slice(place + del - k + 1), wait)
      for (const letter of letters) {
        key(spec.content.slice(0, place) + letter + spec.content.slice(place), wait)
        place++
        wait = 100
      }
    }
    return show(spec)
  }

  it.each<[string, string, Step[], string]>([
    ['VERY typed in front of LONG', 'WE TURN LONG* VIDEOS', [{ at: 'LONG', type: 'VERY ' }], 'WE TURN VERY LONG* VIDEOS'],
    ['LONG taken out and typed again at once', 'WE TURN LONG* VIDEOS', [{ at: 'LONG', del: 4, type: 'LONG' }], 'WE TURN LONG* VIDEOS'],
    [
      'LONG becomes SHORT, and later VERY goes before it',
      'WE TURN LONG* VIDEOS',
      [{ at: 'LONG', del: 4, type: 'SHORT' }, { at: 'SHORT', type: 'VERY ' }],
      'WE TURN VERY SHORT* VIDEOS'
    ],
    [
      'LONG becomes SHORT, and later VIDEOS becomes CLIPS FAST',
      'WE TURN LONG* VIDEOS',
      [{ at: 'LONG', del: 4, type: 'SHORT' }, { at: 'VIDEOS', del: 6, type: 'CLIPS' }, { at: 'CLIPS', after: true, type: ' FAST' }],
      'WE TURN SHORT* CLIPS FAST'
    ],
    [
      'a card of one word is changed, and later has two more',
      'HELLO*',
      [{ at: 'HELLO', del: 5, type: 'HEY' }, { at: 'HEY', after: true, type: ' THERE YOU' }],
      'HEY* THERE YOU'
    ],
    [
      'a slip is put right, and later the words round it change',
      'MAKE VIDOES* TODAY',
      [{ at: 'OES', del: 3, type: 'EOS' }, { at: 'TODAY', del: 5, type: 'NOW' }, { at: 'VIDEOS', type: 'GOOD ' }],
      'MAKE GOOD VIDEOS* NOW'
    ],
    [
      'the same, with no pause at all: the next word is another place',
      'MAKE VIDOES* TODAY',
      [{ at: 'OES', del: 3, type: 'EOS', pause: 100 }, { at: 'TODAY', del: 5, type: 'NOW', pause: 100 }, { at: 'MAKE', type: 'GO ', pause: 100 }],
      'GO MAKE VIDEOS* NOW'
    ],
    ['NO NO, and the coloured second is retyped', 'NO NO* EXCUSES', [{ at: 'NO EX', del: 2, type: 'MORE' }], 'NO MORE* EXCUSES'],
    ['MORE MORE, and the coloured first is retyped', 'MORE* MORE VIDEOS', [{ at: 'MORE', del: 4, type: 'MANY' }], 'MANY* MORE VIDEOS'],
    ['NO NO NO, and the middle one is retyped', 'NO NO* NO', [{ at: ' NO NO', del: 3, type: ' YES' }], 'NO YES* NO'],
    ['of two equal words the coloured one is taken out: the other does not get its colour', 'NO NO* YES', [{ at: ' NO YES', del: 3 }], 'NO YES'],
    ['of two equal words the plain one is', 'NO NO* YES', [{ at: 'NO', del: 2 }, { at: ' ', del: 1, pause: 100 }], 'NO* YES'],
    ['the same word typed in front of it', 'WE GO* NOW', [{ at: 'GO', type: 'GO ' }], 'WE GO GO* NOW'],
    ['and behind it', 'WE GO* NOW', [{ at: 'GO', after: true, type: ' GO' }], 'WE GO* GO NOW'],
    ['taken out, typed again and once more behind it', 'WE GO* NOW', [{ at: 'GO', del: 2, type: 'GO GO' }], 'WE GO* GO NOW'],
    // The stretch a run has touched goes along with what is typed before its end, and shrinks with what is taken out.
    [
      'a word behind it and at once one before it',
      'WE TURN LONG* VIDEOS',
      [{ at: 'LONG', after: true, type: ' FAST' }, { at: 'LONG', type: 'VERY ', pause: 100 }],
      'WE TURN VERY LONG* FAST VIDEOS'
    ],
    [
      'shortened, and at once the next word is another',
      'WE TURN LONG* VIDEOS',
      [{ at: 'NG', del: 2 }, { at: 'VIDEOS', del: 6, type: 'CLIPS FAST', pause: 100 }],
      'WE TURN LO* CLIPS FAST'
    ],
    // What came in one go reaches no further than itself, nor does a space beside a space: the word before is another place.
    [
      'a word pasted in, and at once the one before it is retyped',
      'WE TURN LONG* VIDEOS',
      [{ at: 'VIDEOS', paste: 'BIG ' }, { at: 'LONG', del: 4, type: 'SHORT', pause: 100 }],
      'WE TURN SHORT* BIG VIDEOS'
    ],
    [
      'two words pasted over one, and the same',
      'WE LONG* OK NOW',
      [{ at: 'OK', del: 2, paste: 'I AM' }, { at: 'LONG', del: 4, type: 'SHORT', pause: 100 }],
      'WE SHORT* I AM NOW'
    ],
    [
      'a word typed in with a space too many, and the same',
      'WE TURN LONG* VIDEOS',
      [{ at: 'VIDEOS', type: ' BIG ' }, { at: 'LONG', del: 4, type: 'SHORT', pause: 100 }],
      'WE TURN SHORT*  BIG VIDEOS'
    ],
    // Joined by a slip, put right at one end of the long word, and parted again: all one run, or the first colour is on both.
    [
      'two words joined by a slip, a letter at the far end, and parted again',
      'WE LONG*a VIDEO*b NOW',
      [{ at: ' VIDEO', del: 1 }, { at: 'VIDEO', after: true, type: 'S', pause: 100 }, { at: 'VIDEOS', type: ' ', pause: 100 }],
      'WE LONG*a VIDEOS*b NOW'
    ],
    [
      'and with the letter at the near end',
      'WE ONG*a VIDEOS*b NOW',
      [{ at: ' VIDEOS', del: 1 }, { at: 'ONG', type: 'L', pause: 100 }, { at: 'VIDEOS', type: ' ', pause: 100 }],
      'WE LONG*a VIDEOS*b NOW'
    ]
  ])('%s', (_what, from, steps, to) => {
    expect(type(from, steps)).toBe(to)
  })

  it('a run ends two seconds after its last key, and not before', () => {
    const from = read('A B')
    const run = typeOn(null, from, 'A BC', 0)
    expect(typeOn(run, card('A BC'), 'A BCD', 1999).from).toBe(from)
    expect(typeOn(run, card('A BC'), 'A BCD', 2000).from).not.toBe(from)
  })
})

describe('what a file may put in the list', () => {
  const ok = { word: 2, color: '#ff0000' }
  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['one entry and no list', ok],
    ['a string', '[{"word":2}]'],
    ['an empty list', []],
    ['nothing that is a word', [null, 3, 'x', [], { word: 2 }, { color: '#ff0000' }]],
    ['numbers that are no word’s', [{ ...ok, word: -1 }, { ...ok, word: 1.5 }, { ...ok, word: '2' }, { ...ok, word: NaN }, { ...ok, word: 10_000 }]],
    ['colours that are none', [{ ...ok, color: 'red' }, { ...ok, color: '#f00' }, { ...ok, color: '#ff0000ff' }, { ...ok, color: '#ff0000;' }, { ...ok, color: 7 }]]
  ])('%s: no list at all', (_what, value) => {
    expect(wordColours(value)).toBeUndefined()
  })

  it('keeps what is right, in order, one entry a word, and nothing else that stood beside it', () => {
    expect(wordColours([{ word: 5, color: '#0000FF', more: 1 }, ok, { word: 2, color: '#00ff00' }, { word: 9999, color: '#ffffff' }])).toStrictEqual([
      ok,
      { word: 5, color: '#0000FF' },
      { word: 9999, color: '#ffffff' }
    ])
  })

  it('reads the first thousand entries', () => {
    const many = Array.from({ length: 1500 }, (_, i) => ({ word: 1499 - i, color: '#ff0000' }))
    expect(wordColours(many)).toHaveLength(1000)
    expect(wordColours(many)![0].word).toBe(500)
  })
})

describe('what the chips are told, and write', () => {
  const picked = card('WE  TURN\nLONG VIDEOS', { highlight: { word: 2, color: '#FFD400', scale: 1.15 } })

  it('every word in order, with its own colour, or the one the Director picked it out with', () => {
    expect(wordsOnCard(picked)).toEqual([{ text: 'WE' }, { text: 'TURN' }, { text: 'LONG', color: '#FFD400' }, { text: 'VIDEOS' }])
    expect(wordsOnCard({ ...picked, wordColors: [{ word: 2, color: '#0000ff' }, { word: 3, color: '#00ff00' }] }).map((w) => w.color)).toEqual([undefined, undefined, '#0000ff', '#00ff00'])
    // Picked by its size alone, a word has the card's colour; and one past the last word is nobody's.
    expect(wordsOnCard({ ...picked, highlight: { word: 2, scale: 1.2 } }).some((w) => 'color' in w)).toBe(false)
    expect(wordsOnCard({ ...picked, highlight: { word: 9, color: '#FFD400' } }).some((w) => 'color' in w)).toBe(false)
    expect(wordsOnCard(card(' \n '))).toEqual([])
  })

  it('a picked colour that no colour well can show is the yellow, on the chip and for the next word', () => {
    for (const color of ['red', '#ff0', 'url(x)', '']) {
      const odd = { ...picked, highlight: { word: 2, color } }
      expect(wordsOnCard(odd)[2].color).toBe('#ffd400')
      expect(newWordColour(odd)).toBe('#ffd400')
    }
  })

  it('a new colour is the last one in use on the card, else the yellow', () => {
    expect(newWordColour(card('A B C'))).toBe('#ffd400')
    expect(newWordColour(picked)).toBe('#FFD400')
    expect(newWordColour(card('A B C', { wordColors: [{ word: 0, color: '#0000ff' }, { word: 1, color: '#00ff00' }] }))).toBe('#00ff00')
  })

  it('a colour goes on, in order; off, the word is the card’s again, the Director’s pick with it', () => {
    const one = withWordColour(card('A B C'), 2, '#0000ff')
    expect(one).toEqual({ wordColors: [{ word: 2, color: '#0000ff' }] })
    expect(withWordColour(one, 0, '#00ff00').wordColors).toEqual([{ word: 0, color: '#00ff00' }, { word: 2, color: '#0000ff' }])
    expect(withWordColour(one, 2, '#ff0000').wordColors).toEqual([{ word: 2, color: '#ff0000' }])
    // Never an empty list: the saved file of a card that had a colour once is as it was.
    expect(withWordColour(one, 2, null)).toStrictEqual({ wordColors: undefined })

    // A colour on the picked word leaves the pick, whose size it keeps; taking it off takes both.
    expect('highlight' in withWordColour(picked, 2, '#0000ff')).toBe(false)
    const off = withWordColour(picked, 2, null)
    expect('highlight' in off && off.highlight === undefined).toBe(true)
    expect('highlight' in withWordColour({ ...picked, wordColors: [{ word: 1, color: '#0000ff' }] }, 1, null)).toBe(false)
  })
})
