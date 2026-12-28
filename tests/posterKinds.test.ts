import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { kindsOf, listsIn, numberIn, placeIn, SAID_PLACES, signOf, turnIn, withoutIn } from '@shared/posters/kinds'
import { partsOf, wordsOf } from '@shared/posters/words'

/* What a line says, by plain rules (src/shared/posters/kinds.ts). The lines that read wrong were read out of a real talk. */

const halves = (line: string): [string, string] | null => {
  const at = turnIn(line)
  const words = wordsOf(line)
  return at < 0 ? null : [words.slice(0, at).join(' '), words.slice(at).join(' ')]
}

describe('kindsOf', () => {
  it.each([
    ['Who told you that was enough?', ['question']],
    ['“He cried first”', ['quote']],
    ['No monthly fee', ['without']],
    ['50% off till Sunday', ['offer', 'number']],
    ['Every print half price till Sunday', ['offer']],
    ['Wrapped free', ['offer']],
    ['We shot 40 weddings', ['number']],
    ['Weddings end. Photos stay.', ['halves']],
    ['Done beats perfect', ['halves']],
    ['Handmade in Jaipur', []]
  ])('%s', (line, kinds) => {
    expect(kindsOf(line)).toEqual(kinds)
  })

  it('a question is never an offer, nor is a share of something', () => {
    expect(kindsOf('40% of you come back?')).toEqual(['question', 'number'])
    expect(kindsOf('15% of the day')).toEqual(['number'])
    expect(kindsOf('Is it free?')).toEqual(['question'])
    expect(kindsOf('Feel free to call')).toEqual([])
    // and one that is about money still is
    expect(kindsOf('Flat 30% off')).toContain('offer')
    expect(kindsOf('Save ₹500')).toContain('offer')
  })

  it('a free that gives nothing away is no offer, nor is offer as something to do', () => {
    const offer = (line: string): boolean => kindsOf(line).includes('offer')
    for (const line of ['I am free on Monday', 'Set yourself free', 'Stress free weddings', 'Sugar-free since 2015', 'Feel free to ask', 'She was free', 'Free from worry', 'Offer her a chair', 'What we offer', 'We offer hope']) expect(offer(line), line).toBe(false)
    for (const line of ['Free parking', 'Your free trial', 'Free shipping on every order', 'Buy one get one free', 'First month free', 'An album free with every booking', 'Special offer', 'Offer ends Sunday', 'Sale ends tonight']) expect(offer(line), line).toBe(true)
  })

  it('a word said before the line begins is no turn, and one said inside it is', () => {
    for (const line of ['First, charge your battery', 'Second, format the card', 'Third, check the venue', 'Now, the light', 'Okay, one more', 'Today, we shoot'])
      expect(halves(line), line).toBeNull()
    expect(halves('Dinner, done.')).toEqual(['Dinner,', 'done.'])
    expect(halves('First, it rained. Then, it poured.')).toEqual(['First, it rained.', 'Then, it poured.'])
  })

  it('a turn is at a stop before it is at "but", and nearest the middle', () => {
    expect(halves('Your brand is not your logo')).toEqual(['Your brand is', 'not your logo'])
    expect(halves('Good, but not cheap, not today')).toEqual(['Good, but not cheap,', 'not today'])
    // a half holds six words
    expect(halves('One two three four five six seven, eight')).toBeNull()
  })

  it('a hyphen inside a word is no turn', () => {
    expect(halves('A well-made film')).toBeNull()
  })

  it('a line too long for any poster is of no kind, and is not read for one', () => {
    const began = performance.now()
    for (const line of [`${'7'.repeat(200_000)}x`, `7${'.'.repeat(200_000)}x`, 'no '.repeat(70_000), '"'.repeat(200_000)]) {
      expect(kindsOf(line)).toEqual([])
      expect(numberIn(line)).toBe(-1)
      expect(turnIn(line)).toBe(-1)
      expect(withoutIn(line)).toBeNull()
      expect(placeIn(line)).toBe(0)
    }
    expect(performance.now() - began).toBeLessThan(2000)
  })
})

describe('the parts a kind is drawn in', () => {
  it('the number is the word that is one, and not the one that counts the line', () => {
    expect(numberIn('You have 3 seconds')).toBe(2)
    expect(numberIn('From ₹1,999 a month')).toBe(1)
    expect(numberIn('Doors open at 7:30 pm')).toBe(3)
    expect(numberIn('1. Open the app')).toBe(-1)
    expect(numberIn('Meet A4 paper')).toBe(-1)
    // the one that is big, by the rule or by hand
    expect(numberIn('You get 800 edited photos in 14 days')).toBe(2)
    expect(numberIn('You get 800 edited photos in 14 days', { from: 6, count: 2 })).toBe(6)
    expect(numberIn('In 2019 everything changed')).toBe(-1)
  })

  it('what is done without ends before the next small word, and "No one" is not a thing', () => {
    const struck = (line: string): string | null => {
      const at = withoutIn(line)
      return at && partsOf(line, at).big
    }
    expect(struck('No making charges this whole week')).toBe('making charges')
    expect(struck('Zero sugar')).toBe('sugar')
    expect(struck('No signal')).toBe('signal')
    for (const line of ['No one told me', 'No matter what', 'No. That is all', 'Not a drill', 'No filter. Just sunlight.']) expect(struck(line), line).toBeNull()
  })

  it('a line asks for something to be done when that is its first word, and is no question', () => {
    for (const line of ['Book your date before June', 'Comment PRICE', 'dm us', 'Please share this with a bride', 'बुक करें आज ही']) expect(kindsOf(line), line).toContain('ask')
    for (const line of ['Shop is closed today', 'Book lovers welcome', 'Call was dropped']) expect(kindsOf(line), line).not.toContain('ask')
    for (const line of ['Try it?', 'Bookings are open', 'We book fast', 'Sharing is caring', '“Call me”']) expect(kindsOf(line), line).not.toContain('ask')
  })

  it('the sign shows the mark the line has', () => {
    expect(signOf('Ready?')).toBe('?')
    expect(signOf('"Ready?"')).toBe('?')
    expect(signOf('“Just chai”')).toBe('“')
    expect(signOf("'90s kids know")).toBeNull()
    expect(signOf('Just chai')).toBeNull()
  })
})

describe('a list said aloud', () => {
  it('First, Second and Third are one family, with what is said between them left out', () => {
    expect(listsIn(['Three things', 'First, charge your battery', 'All of them', 'Second, format the card', 'Third, check the venue', 'Then go'])).toEqual([-1, 1, -1, 1, 1, -1])
    expect(listsIn(['1. Open the app', '2. Drop your photos', '3. Press Build'])).toEqual([0, 0, 0])
    expect(listsIn(['Step one: light', 'Step two: lens'])).toEqual([0, 0])
  })

  it('one First is no list, nor are lines that only begin with a count, nor two far apart', () => {
    expect(listsIn(['First, charge your battery', 'Go'])).toEqual([-1, -1])
    expect(listsIn(['One light is all you need', 'Two would be too many'])).toEqual([-1, -1])
    expect(listsIn(['First look', 'a', 'b', 'c', 'd', 'Second look'])).toEqual([-1, -1, -1, -1, -1, -1])
  })

  it('somebody who talks counts to twelve, and a typed list is known as far as it always was', () => {
    const said = ['First, a', 'Second, b', 'Third, c', 'Fourth, d', 'Fifth, e', 'Sixth, f', 'Seventh, g', 'Eighth, h', 'Ninth, i', 'Tenth, j', 'Eleventh, k', 'And twelfth, l']
    const counted = ['One, a', 'Two, b', 'Three, c', 'Four, d', 'Five, e', 'Six, f', 'Seven, g', 'Eight, h', 'Nine, i', 'Ten, j', 'Eleven, k', 'And twelve, l']
    for (const lines of [said, counted]) {
      expect(listsIn(lines, SAID_PLACES)).toEqual(lines.map(() => 0))
      expect(listsIn(lines)).toEqual(lines.map((_, i) => (i < 5 ? 0 : -1)))
    }
    for (const line of ['Ten things I check', 'Six of us went', 'And one more thing', 'And then we left']) expect(placeIn(line, SAID_PLACES), line).toBe(0)
  })

  it('a second list is a family of its own', () => {
    expect(listsIn(['First, a', 'Second, b', 'First, c', 'Second, d'])).toEqual([0, 0, 2, 2])
  })
})

it('the 150 marked lines: every line of a kind can be parted by it', () => {
  const lines = (JSON.parse(readFileSync(join(__dirname, 'fixtures', 'posters', 'marked.json'), 'utf8')) as { line: string }[]).map((r) => r.line)
  for (const line of lines) {
    const kinds = kindsOf(line)
    expect(kinds.includes('number'), line).toBe(numberIn(line) >= 0)
    expect(kinds.includes('halves'), line).toBe(turnIn(line) > 0)
  }
  // most lines are of none: these layouts are for the few that ask for them
  expect(lines.filter((l) => kindsOf(l).length === 0).length).toBeGreaterThan(75)
})
