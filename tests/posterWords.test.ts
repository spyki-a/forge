import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { graphemeCount } from '@shared/ingest/captions'
import { bigWord, LINE_ROOM, partsOf, splitWords, wordsOf } from '@shared/posters/words'
import { ownTime } from './ownTime'

/*
 * The two rules of "My words, my photos" (src/shared/posters/words.ts): where
 * a long text is cut into lines, and which word of a line is the big one.
 * The big words were marked by hand before the rule was written
 * (fixtures/posters/marked.json: made-up lines, and what a designer would set
 * large in each; `ok` would not look wrong; everything else is wrong).
 */

const split = (typed: string): string[] => splitWords(typed).map((l) => l.text)
const big = (line: string): string => {
  const at = bigWord(line)
  return at ? partsOf(line, at).big : ''
}

describe('splitWords', () => {
  const CASES: [string, string, string[]][] = [
    ['one short line', 'Your photos deserve better', ['Your photos deserve better']],
    ['a break always cuts', 'Stop scrolling.\nStart building.', ['Stop scrolling.', 'Start building.']],
    ['blank lines and the spaces at the edges give nothing', '\n\n  Slow down  \n\n\nLook up\n', ['Slow down', 'Look up']],
    ['Windows line ends', 'One light.\r\nOne lens.\r\n', ['One light.', 'One lens.']],
    ['two short sentences typed on one line stay together', 'New year. New you.', ['New year. New you.']],
    ['a paragraph goes by its sentences', 'We shoot. We edit. We deliver. You enjoy the day with your family.', ['We shoot.', 'We edit.', 'We deliver.', 'You enjoy the day with your family.']],
    ['a long sentence goes at its comma', 'If your reel starts slow, nobody will stay to watch the end', ['If your reel starts slow,', 'nobody will stay to watch the end']],
    ['Mr. and Dr. end nothing', 'Mr. Rao booked us in May. Dr. Mehta called the same evening to say yes.', ['Mr. Rao booked us in May.', 'Dr. Mehta called the same evening', 'to say yes.']],
    ['3.5 and 1,50,000 stay whole', 'It weighs 3.5 grams. It costs ₹1,50,000. It lasts for your whole life.', ['It weighs 3.5 grams.', 'It costs ₹1,50,000.', 'It lasts for your whole life.']],
    ['Rs. before a number ends nothing', 'Only Rs. 499 this week. Tell every friend you have about it.', ['Only Rs. 499 this week.', 'Tell every friend you have about it.']],
    ['"no." as a word does end one', 'Did they say no. They did not say no. They said ask us tomorrow.', ['Did they say no.', 'They did not say no.', 'They said ask us tomorrow.']],
    ['three dots before a capital end it', 'Wait... You have been editing in the dark all this time?', ['Wait...', 'You have been editing', 'in the dark all this time?']],
    ['curly quotes', '“Is it real?” Everybody asks that. “Touch it.” That is what I say.', ['“Is it real?”', 'Everybody asks that.', '“Touch it.”', 'That is what I say.']],
    ['two spaces inside a line are kept', 'Real  leather.   Real stitching.', ['Real  leather.   Real stitching.']],
    ['a family emoji is one letter, not seven', '👨‍👩‍👧‍👦 forever', ['👨‍👩‍👧‍👦 forever']],
    ['a link is never cut', 'https://example.com/a-very-long-address-that-never-ends/page', ['https://example.com/a-very-long-address-that-never-ends/page']],
    ['a numbered list', '1. Open the app\n2. Drop your photos\n3. Press Build', ['1. Open the app', '2. Drop your photos', '3. Press Build']],
    ['the Hindi danda', 'बाहर आओ। हवा महसूस करो। आज का दिन तुम्हारा है और कल भी तुम्हारा होगा।', ['बाहर आओ।', 'हवा महसूस करो।', 'आज का दिन तुम्हारा है और कल भी तुम्हारा होगा।']],
    ['all small letters, as people type', 'i quit my job. then i built this. now i work from a beach in goa.', ['i quit my job.', 'then i built this.', 'now i work from a beach in goa.']],
    ['only marks: a line of its own, nothing thrown away', '...\n???', ['...', '???']]
  ]
  it.each(CASES)('%s', (_what, typed, want) => {
    expect(split(typed)).toEqual(want)
  })

  it('"a.m. and" goes on, and a small letter after a closed quote does too', () => {
    expect(split('We open at 6 a.m. and we close when the last guest goes home.')[0]).not.toBe('We open at 6 a.m.')
    expect(split('"Yes!" she said, and the whole room started to clap at once.')[0]).toMatch(/^"Yes!" she said,/)
  })

  it('an emoji stays with the sentence before it', () => {
    for (const line of split('We did it! 🎉 Thank you to everybody who came to the opening night. ❤️')) expect(line).toMatch(/[\p{L}\p{N}]/u)
  })

  it('Telugu is cut sooner than English of as many letters: its letters are wider', () => {
    const telugu = 'మీ పెళ్లి రోజు మళ్లీ రాదు ఆ జ్ఞాపకాలు ఎప్పటికీ మీతోనే ఉంటాయి'
    expect(graphemeCount(telugu)).toBeLessThanOrEqual(LINE_ROOM)
    expect(split(telugu).length).toBeGreaterThan(1)
  })

  it('no character is lost, moved or changed, over 20,000 awkward texts', () => {
    const parts = ['the', 'Mr.', 'a.m.', '3.5', '...', '…', '“so”', '"Yes!"', '।', 'आओ।', 'పెళ్లి', '👨‍👩‍👧', '#ad', '—', ',', 'word,', 'end.', 'A.', '  ', '\n', '\r\n', '\t', '\u00a0', 'extraordinarily', '₹1,50,000', '1.', '(ok)', 'https://a.co/b', '\u2028', 'é', 'e\u0301', '!?']
    let seed = 7
    const next = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (let k = 0; k < 20_000; k++) {
      const typed = Array.from({ length: 2 + Math.floor(next() * 26) }, () => parts[Math.floor(next() * parts.length)]).join(next() < 0.8 ? ' ' : '')
      let at = 0
      for (const line of splitWords(typed)) {
        // only space may be left out, and a line is the very slice it says it is
        if (line.at < at || typed.slice(at, line.at).trim() !== '' || typed.slice(line.at, line.end) !== line.text || line.text !== line.text.trim() || /[\r\n\u2028]/.test(line.text))
          throw new Error(`text ${k} is not kept: ${JSON.stringify(typed)}`)
        at = line.end
      }
      if (typed.slice(at).trim() !== '') throw new Error(`the end of text ${k} is lost: ${JSON.stringify(typed)}`)
    }
  })
})

describe('bigWord', () => {
  interface Marked {
    list: string
    line: string
    best: string[]
    ok: string[]
  }
  const marked = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'posters', 'marked.json'), 'utf8')) as Marked[]
  const bare = (text: string): string[] =>
    wordsOf(text.toLowerCase()).map((w) => w.replace(/^[^\p{L}\p{N}₹$€£]+|[^\p{L}\p{M}\p{N}%]+$/gu, '')).filter(Boolean)
  const inside = (pick: string, whole: string): boolean => {
    const [p, w] = [bare(pick), bare(whole)]
    return p.length > 0 && w.some((_, i) => p.every((word, k) => word === w[i + k]))
  }
  /** A pick wider than a mark by one word would not look wrong. */
  const judge = (row: Marked): 'right' | 'ok' | 'wrong' => {
    const pick = big(row.line)
    if (row.best.some((b) => inside(pick, b))) return 'right'
    return row.ok.some((b) => inside(pick, b)) || row.best.some((b) => inside(b, pick) && bare(pick).length <= bare(b).length + 1) ? 'ok' : 'wrong'
  }

  it('none of the 150 marked lines is wrong, and at least 120 are what a designer would take', () => {
    expect(marked).toHaveLength(150)
    const said = marked.map((row) => [judge(row), row.line, big(row.line)] as const)
    expect(said.filter(([is]) => is === 'wrong')).toEqual([])
    expect(said.filter(([is]) => is === 'right').length).toBeGreaterThanOrEqual(120)
  })

  it('a run-on line, typed as people type: a name, a number in a word, a pair at the end', () => {
    expect(big('hi im priya')).toBe('priya')
    expect(big('i was working on this cool project')).toBe('cool project')
    expect(big('called 3dit')).toBe('3dit')
    expect(big('its an video edtior')).toBe('video edtior')
    expect(big('so im tired')).toBe('tired')
    // of the approved pictures
    expect(big('Try it tonight and tell me')).toBe('tonight')
    expect(big('It starts with one good shot')).toBe('shot')
    expect(big('Every good video starts with one very good cut')).toMatch(/cut$/)
    expect(big('Your whole shop on one screen')).toBe('one screen')
  })

  it('of two numbers the first is big, and a word is joined to digits only when it counts them', () => {
    for (const [line, is] of [
      ['You get 800 edited photos in 14 days', '800'], ['3 sets of 12', '3'], ['Only 3 people out of 100 finish this', '3 people'], ['From 0 to 10k in a year', '0'], ['One loaf ₹180, two for ₹320', '₹180,'],
      ['Room 12 smells of bread', '12'], ['By 6 everyone is asleep', '6'], ['Stop editing at 3 am', '3 am'], ['Answer within 2 seconds', '2 seconds'], ['No one eats alone here', 'alone'], ['Which one would you pick?', 'pick?'], ['Which one would you pick, A or B?', 'pick,'], ['What is your plan B', 'plan']
    ]) expect(big(line), line).toBe(is)
    // a price or a share before a plain count, wherever it stands
    expect([big('Two albums, 40 prints, ₹9000'), big('In 2 weeks 90% were gone')]).toEqual(['₹9000', '90%'])
  })

  it('a link, a hashtag, an emoji and a small word are never big beside a real one', () => {
    expect(big('More at www.example.com/spring-offer today')).not.toContain('example')
    expect(big('Golden hour #weddingphotography')).toBe('Golden hour')
    expect(big('We did it 🎉🎉')).not.toContain('🎉')
    expect(big('This is for the bride')).toBe('bride')
  })

  it('stands inside its line, and a line with no words has none', () => {
    expect(bigWord('')).toBeNull()
    expect(bigWord('   ')).toBeNull()
    for (const marks of ['...', '- - -', '“”']) expect(bigWord(marks), marks).toBeNull()
    expect(bigWord('🎉')).toEqual({ from: 0, count: 1 })
    for (const row of marked) {
      const at = bigWord(row.line)!
      expect(at.from + at.count).toBeLessThanOrEqual(wordsOf(row.line).length)
      const { lead, big: word, tail } = partsOf(row.line, at)
      expect([lead, word, tail].filter(Boolean).join(' ')).toBe(wordsOf(row.line).join(' '))
    }
  })
})

describe('time by the length alone', () => {
  /*
   * A project file is somebody else's: 200,000 of the worst character must not
   * hold the window (docs/SECURITY.md §13, rule 23). A tenth of it goes first,
   * so a pattern that begins again at every mark fails here in seconds and not
   * after minutes.
   */
  const WORST: [string, (n: number) => string][] = [
    ['emoji, one word', (n) => '🎉'.repeat(n)],
    ['emoji inside a word', (n) => `a${'🎉'.repeat(n)}b`],
    ['emoji apart', (n) => '🎉 '.repeat(n)],
    ['dashes', (n) => '—'.repeat(n)],
    ['dashes apart', (n) => '- '.repeat(n)],
    ['full stops', (n) => `${'.'.repeat(n)}x`],
    ['full stops and an emoji', (n) => `${'.🎉'.repeat(n / 2)}…`],
    ['brackets', (n) => `${')'.repeat(n)}x`],
    ['quotes after a stop', (n) => `.${'"'.repeat(n)}x`],
    ['accents on one letter', (n) => `a${'\u0301'.repeat(n)} b`],
    ['accents, many short words', (n) => 'e\u0301\u0301\u0301 '.repeat(n / 4)],
    ['digits', (n) => '7'.repeat(n)],
    ['one-letter words', (n) => 'a '.repeat(n)]
  ]
  const took = (typed: string): number => {
    const began = ownTime()
    // alone, and as a word among others, which is where a break is weighed
    for (const text of [typed, `so then the ${typed} and that is all of it for now`]) {
      splitWords(text)
      bigWord(text)
    }
    return ownTime() - began
  }
  it.each(WORST)('%s', (_what, make) => {
    expect(took(make(20_000))).toBeLessThan(1500)
    // the slowest took .7 s here with two other builds running
    expect(took(make(200_000))).toBeLessThan(12_000)
  }, 60_000)
})
