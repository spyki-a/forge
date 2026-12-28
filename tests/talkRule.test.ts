import { describe, expect, it } from 'vitest'
import { bigSaid, getsOf, saidAgain, weigh, type Gets } from '@shared/posters/gets'
import { spokenLines, wholeOf } from '@shared/posters/spoken'
import { hearLines, talkEnds, talkTimes, unsureIn, withGets, type TalkHeard } from '@shared/posters/talk'
import { wordsOf } from '@shared/posters/words'
import { filmed, heard, SAID } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'
import { listsIn, SAID_PLACES } from '@shared/posters/kinds'

/*
 * The rule that picks which lines of a talk are posters and which get a label.
 * No AI, so the same talk gives the same film; and what it gives is what a
 * person sees after the first press, so it is held line by line.
 */
interface Read { heard: TalkHeard; got: { text: string; gets: Gets }[]; seconds: number[] }
function read(text: string, doubted: readonly string[] = []): Read {
  const p = { ...filmed('', text), transcripts: { film: heard('film', text, doubted) } }
  const all = withGets(hearLines(p, [], ids()), talkEnds(p), 30)
  return { heard: all, got: all.lines.map((l) => ({ text: l.text, gets: l.pick.gets! })), seconds: talkTimes(all, talkEnds(p), 30).map((s) => s.start / 30) }
}
const ids = (): (() => string) => {
  let n = 0
  return () => `s${n++}`
}
const NAMES = Object.keys(TALKS)
const posters = (r: Read): number[] => r.got.flatMap((l, i) => (l.gets === 'poster' ? [i] : []))
const line = (r: Read, words: string): Gets | undefined => r.got.find((l) => l.text.includes(words))?.gets

/** Somebody who counts seven things, in the middle of a talk that has room for them. */
const SEVEN =
  'I plan every shoot the same way. It took me four years to learn it. Here are the seven things I do. First, I call the venue. Second, I look at the light. Third, I pack two cameras. Fourth, I charge every battery the night before. Fifth, I write the names of the family down. Sixth, I eat before I leave the house. Seventh, I get there an hour early. None of it is hard. It only has to be done each time. My first year I did none of it. The bride waited for me in the rain. I still think about that day. Now I sleep well before a wedding. You can do the same with one sheet of paper. Print it and put it in your bag. Then nothing is left to chance. Try it at your next shoot and tell me how it went.'
const counted = (r: Read): Gets[] => r.got.filter((l) => /^(?:And )?(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|One|Two|Three|Four|Five|Six|Seven),/.test(l.text)).map((l) => l.gets)

describe('a list that is said', () => {
  it('is on posters to its last one, or on none and on no labels', () => {
    expect(counted(read(SEVEN))).toEqual(Array.from({ length: 7 }, () => 'poster'))
    // In half as much talk there is no room for seven.
    const short = read(SEVEN.slice(0, SEVEN.indexOf(' My first year')))
    expect(counted(short)).toEqual(Array.from({ length: 7 }, () => 'nothing'))
  })
  it('of which one would flash has none, and one that lacks a little is lent it', () => {
    const talk = (...items: readonly string[]): string => `I pack my bag the same way every time. ${items.join(' ')} That is the whole of it. I learned it the hard way at a wedding by the sea. Nothing was in my bag that day but sand. So write it down and put it on your door.`
    expect(counted(read(talk('One, two cameras and a strap.', 'Two, ice.', 'Three, all of the batteries.')))).toEqual(['poster', 'poster', 'poster'])
    // None of these has any to spare for the one beside it.
    expect(counted(read(talk('One, me.', 'Two, ice.', 'Three, tea.')))).toEqual(['nothing', 'nothing', 'nothing'])
  })
  it('counts beside its big words, and is big only where nothing else is', () => {
    const big = (text: string): string => {
      const b = bigSaid(text, {})!
      return wordsOf(text).slice(b.from, b.from + b.count).join(' ')
    }
    expect(['Two, cards.', 'And ten, I sleep.', 'Third, it is you.', 'Second.'].map(big)).toEqual(['cards.', 'sleep.', 'Third,', 'Second.'])
  })
})

it('no poster flashes by: 1.5 seconds each at the least, at any pace, and one that is too short takes no label\'s time', () => {
  const bursts = 'New camera. Big day. Look here. So shiny. Love it. Battery in. Card in. Lens on. First shot. Too dark. Try again. Much better. Wow. Okay. Now you. Big smile. Got it. Thank you.'
  for (const [name, text] of Object.entries({ ...TALKS, SEVEN, SAID, bursts })) for (const fps of [24, 30, 60]) {
    const p = filmed('', text, {}, fps)
    const all = withGets(hearLines(p, [], ids()), talkEnds(p), fps)
    const spans = talkTimes(all, talkEnds(p), fps)
    all.lines.forEach((l, i) => {
      if (l.pick.gets === 'poster') expect(spans[i].duration / fps, `${name}: ${l.text}`).toBeGreaterThanOrEqual(1.5)
      if (l.pick.gets === 'label') expect(spans[i].duration / fps, `${name}: ${l.text}`).toBeGreaterThanOrEqual(1.1 - 1 / fps)
      const next = all.lines.findIndex((m, k) => k > i && m.pick.gets !== 'nothing')
      if (l.pick.gets !== 'nothing' && next > 0) expect(spans[i].start + spans[i].duration, `${name}: ${l.text} runs into the next`).toBeLessThanOrEqual(spans[next].start)
    })
  }
  // The first line of the bursts was a poster for want of a longer one.
  expect(read(bursts).got[0].gets).not.toBe('poster')
})
it('nor in two hundred talks put together at random, of short lines and long ones, with a list in them or none', () => {
  let seed = 7
  const any = <T>(from: readonly T[]): T => from[(seed = (seed * 16807) % 2147483647) % from.length]
  const LINES = ['I came home late that night.', 'Tea.', 'New camera.', 'My camera died.', 'It was $40.', 'We had 300 guests in a small hall by the sea.', 'You know?', 'The rings were on the table.', 'Never do that.', 'So I called her mother and we talked for an hour.', 'It rained.', 'Light matters more than gear.', 'Look at the sky.', 'Two.', 'And that was the last wedding of the year for me.']
  const THINGS = ['tea.', 'two cameras.', 'me.', 'all of the batteries.', 'a bag for the rain.', 'ice.', 'the names of the family.']
  let posters = 0
  for (let k = 0; k < 200; k++) {
    const some = (n: number): string[] => Array.from({ length: n }, () => any(LINES))
    const list = any([true, false]) ? ['One', 'Two', 'Three', 'Four'].map((n) => `${n}, ${any(THINGS)}`) : []
    const text = [...some(2 + (k % 5)), ...list, ...some(3 + (k % 7))].join(' ')
    // Every second one stops with its last word: a goodbye is no longer than it is said.
    const whole = filmed('', text)
    const p = k % 2 ? whole : { ...whole, clips: whole.clips.map((c) => ({ ...c, duration: c.duration - 41 })) }
    const all = withGets(hearLines(p, [], ids()), talkEnds(p), 30)
    const spans = talkTimes(all, talkEnds(p), 30)
    let until = 0
    all.lines.forEach((l, i) => {
      if (l.pick.gets === 'nothing') return
      if (l.pick.gets === 'poster') posters++
      expect(spans[i].start, `${text}: ${l.text} begins in the one before`).toBeGreaterThanOrEqual(until)
      until = spans[i].start + spans[i].duration
      expect(spans[i].duration, `${text}: ${l.text}`).toBeGreaterThanOrEqual(l.pick.gets === 'poster' ? 45 : 33)
    })
  }
  expect(posters).toBeGreaterThan(400)
})
it('a short line that somebody asked a poster for holds on over a line that shows nothing, and its big word is where it is said', () => {
  const p = filmed('', 'I came home late that night. New camera. And then I went to bed.')
  const heard = hearLines(p, [], ids())
  const as = (gets: Gets): TalkHeard => ({ ...heard, lines: heard.lines.map((l, i) => ({ ...l, pick: { ...l.pick, gets: i === 1 ? gets : ('nothing' as const) } })) })
  const [bare, asked] = [as('nothing'), as('poster')].map((h) => talkTimes(h, talkEnds(p), 30)[1])
  expect(bare.duration).toBeLessThan(45)
  expect(asked.duration).toBe(45)
  expect(asked.start + asked.bigAt!).toBe(bare.start + bare.bigAt!)
  // With one behind it, it comes sooner instead, and the one before it goes sooner.
  const all = (first: Gets): TalkHeard => ({ ...heard, lines: heard.lines.map((l, i) => ({ ...l, pick: { ...l.pick, gets: i === 0 ? first : ('poster' as const) } })) })
  for (const first of ['nothing', 'poster'] as const) {
    const [had, short, next] = talkTimes(all(first), talkEnds(p), 30)
    expect(short.duration, first).toBe(45)
    expect(short.start, first).toBeLessThan(bare.start)
    expect([short.start + short.duration, short.start + short.bigAt!], first).toEqual([next.start, bare.start + bare.bigAt!])
    if (first === 'poster') expect(had.start + had.duration).toBe(short.start)
  }
})

it('where the last line is to have none and every other is short, the one poster is a line that can be lent enough, or there is none', () => {
  const of = (...seconds: readonly number[]): Gets[] => {
    let at = 0
    return getsOf(seconds.map((s, i) => ({ text: ['So.', 'You know?', 'Well.', 'Okay.'][i], from: at, to: (at += s), opens: true, ends: true, ...(i === 3 ? { gets: 'nothing' as const } : {}) }))).map((w) => w.gets!)
  }
  expect(of(0.6, 0.7, 0.8, 1.15)).toEqual(['nothing', 'nothing', 'nothing', 'nothing'])
  expect(of(0.6, 0.7, 1, 1.15)).toEqual(['nothing', 'nothing', 'poster', 'nothing'])
  // A film of one line is that poster from its first frame to its last.
  expect(of(1)).toEqual(['poster'])
})

describe('over eight talks', () => {
  it('no more than one line in three is a poster, there is one at least, and never more labels than posters', () => {
    for (const name of NAMES) {
      const r = read(TALKS[name])
      const n = posters(r).length
      expect(n, name).toBeGreaterThanOrEqual(Math.min(4, Math.ceil(r.got.length / 3)))
      expect(n, name).toBeLessThanOrEqual(Math.ceil(r.got.length / 3))
      expect(r.got.filter((l) => l.gets === 'label').length, name).toBeLessThanOrEqual(n)
    }
  })
  it('the film opens and closes on one, and no stretch of it is bare', () => {
    for (const name of NAMES) {
      const r = read(TALKS[name])
      const at = posters(r)
      expect(at[0], name).toBeLessThanOrEqual(3)
      expect(at.at(-1), name).toBe(r.got.length - 1)
      const total = r.seconds.at(-1)!
      for (let k = 1; k < at.length; k++) expect(r.seconds[at[k]] - r.seconds[at[k - 1]], `${name} after ${r.got[at[k - 1]].text}`).toBeLessThanOrEqual((3.2 * total) / at.length)
    }
  })
  it('no two stand one after the other, but in a list and before a goodbye; nor two labels', () => {
    for (const name of NAMES) {
      const r = read(TALKS[name])
      const lists = listsIn(r.got.map((l) => l.text), SAID_PLACES)
      r.got.forEach((l, i) => {
        if (i === 0 || l.gets !== r.got[i - 1].gets) return
        if (l.gets === 'label') expect.fail(`${name}: two labels running at ${l.text}`)
        if (l.gets === 'poster') expect(lists[i] >= 0 || i === r.got.length - 1, `${name}: ${l.text}`).toBe(true)
      })
    }
  })
  it('a list is whole, and a greeting, an aside and half a sentence are none', () => {
    const wedding = read(TALKS.photographer)
    expect([line(wedding, 'First,'), line(wedding, 'Second,'), line(wedding, 'Third,')]).toEqual(['poster', 'poster', 'poster'])
    expect(line(wedding, 'Hey guys')).toBe('nothing')
    expect(line(read(TALKS.gym), "That's it")).toBe('nothing')
    for (const name of NAMES.filter((n) => n !== 'onesentence')) {
      const r = read(TALKS[name])
      const last = r.got.length - 1
      const pieces = r.heard.lines.flatMap((l, i) => {
        const { opens, ends } = wholeOf(r.heard.words, l.from, l.to)
        return r.got[i].gets === 'poster' && !(opens && ends) && i > 1 && i !== last && !/^(?:First|Second|Third)/.test(l.text) ? [l.text] : []
      })
      expect(pieces.length, `${name}: ${pieces.join(' / ')}`).toBeLessThanOrEqual(1)
    }
  })
  it('what each is there for has its poster', () => {
    const want: Record<string, string[]> = {
      photographer: ['Eleven hundred photos'], gym: ['eighteen kilos', 'ten thousand steps', 'More is not better', 'Consistency beats'], cook: ["Don't skip", 'biggest mistake', 'always low heat', "Don't open"],
      teacher: ['Recognising is not', 'Write down everything', 'Fifty percent', "If you can't explain"], nonumbers: ['Listening is not', 'trust you, talk less'], onesentence: ['always take a deposit', 'the whole lesson'], hands: ['The other one?', 'first second going to be'], baker: ['We never lean', 'VALLEY']
    }
    for (const [name, lines] of Object.entries(want)) for (const words of lines) expect(line(read(TALKS[name]), words), `${name}: ${words}`).toBe('poster')
  })
  it('the same talk is read the same way each time, and its words are the ones that were said', () => {
    for (const name of NAMES) {
      expect(read(TALKS[name]).got).toEqual(read(TALKS[name]).got)
      const r = read(TALKS[name])
      for (const l of r.heard.lines) expect(l.text).toBe(r.heard.words.slice(l.from, l.to + 1).map((w) => w.text).join(' '))
    }
  })
  it('a talk of twenty minutes takes the rule under 50 ms, and has thirty posters and forty of both at most', () => {
    const spans = Array.from({ length: 330 }, (_, i) => ({ text: i % 4 === 0 ? `We shot ${40 + i} weddings, never fewer.` : 'My camera was old and the light was good.', from: i * 3.3, to: i * 3.3 + 3.3, opens: true, ends: true }))
    let got = getsOf(spans)
    const times = Array.from({ length: 5 }, () => {
      const t = performance.now()
      got = getsOf(spans)
      return performance.now() - t
    })
    // The best of five: what it takes, and not what else the computer was doing.
    expect(Math.min(...times)).toBeLessThan(50)
    expect(got.filter((g) => g.gets === 'poster').length).toBe(30)
    expect(got.filter((g) => g.gets !== 'nothing').length).toBeLessThanOrEqual(40)
  })
})

it('a line of a talk without marks that ends on a word that goes on says less', () => {
  const place = { first: false, last: false, inList: false, opens: false, ends: false, seconds: 3, loose: true }
  for (const [half, whole] of [["forty people on one staircase wish me luck I'll take", 'forty people on one staircase wish me luck'], ['then you put the flour and make', 'then you put the flour'], ['we baked eleven hundred loaves and get', 'we baked eleven hundred loaves']]) {
    expect(weigh(half, place).weight, half).toBeLessThan(weigh(whole, place).weight)
  }
  // With its mark it is a whole one.
  expect(weigh('That is what it will take.', { ...place, opens: true, ends: true }).why.join()).not.toMatch(/middle/)
})

describe('how a line begins', () => {
  const lines = (text: string): string[] => read(text).got.map((l) => l.text)
  it('not with "um", and with nothing else gone', () => {
    expect(lines('So, um, I shot a wedding. Okay so everybody asks me. Uh.')).toEqual(['I shot a wedding.', 'everybody asks me.'])
    // Here they are words of the sentence.
    expect(lines('So here is what I do now. Well done to all of you. Now the salt. And then it rained.')).toEqual(['So here is what I do now.', 'Well done to all of you.', 'Now the salt.', 'And then it rained.'])
  })
  it('and it is a whole sentence for all that', () => {
    const { words, lines: all } = read('Okay so everybody asks me how. We went home.').heard
    expect(wholeOf(words, all[0].from, all[0].to)).toEqual({ opens: true, ends: true })
    const two = read('We cooked for hours and hours in that kitchen, um, nobody came to eat it in the end.').heard
    const cut = spokenLines(two.words)
    expect(cut.length).toBe(2)
    expect(wholeOf(two.words, cut[1].from, cut[1].to).opens).toBe(false)
  })
})

describe('said again', () => {
  it('is the same words, or the same amount of the same thing; and not the other side of it', () => {
    expect(saidAgain(['A whole roof costs $8,400.', 'We drove home.', 'A hole of rough costs $8,400.'])).toEqual([false, false, true])
    expect(saidAgain(['People think more is better.', 'More is not better.'])).toEqual([false, false])
    expect(saidAgain(['30% of the guests came late.', 'If 30% of you read the card itself.'])).toEqual([false, false])
    expect(saidAgain(['We shot 40 weddings that year.', 'We shot 44 weddings that year.'])).toEqual([false, false])
    expect(saidAgain(['We sold eleven loaves.', 'I went home.', 'We sold eleven loaves.'])).toEqual([false, false, true])
  })
})

describe('the big word of a line that was said', () => {
  const big = (text: string, unsure: readonly string[] = []): string => {
    const words = wordsOf(text)
    const b = bigSaid(text, {}, new Set(words.flatMap((w, i) => (unsure.includes(w) ? [i] : []))))!
    return words.slice(b.from, b.from + b.count).join(' ')
  }
  it('is a number whole, or another word, and never a part of it', () => {
    expect(big('Eleven hundred photos, gone.')).toBe('Eleven hundred')
    expect(big('I ate a hundred and twenty grams of protein,')).toBe('hundred and twenty')
    expect(big('everybody asks me how I lost eighteen kilos.')).toBe('eighteen kilos.')
    expect(big('We had a hundred and forty thousand guests')).toBe('guests')
    expect(big('Thank you.')).toBe('Thank you.')
  })
  it('is no "one" that ends a line and counts nothing', () => {
    expect(big('Then I bought the one.')).toBe('bought')
    expect(big('Second, I always carry one')).toBe('always carry')
    expect(big('Your camera is the one.')).toBe('camera')
    // With the word before it it says something, it counts something, or there is no other.
    expect(big('See you in the next one.')).toBe('next one.')
    expect(big('We only need one light.')).toBe('one light.')
    for (const text of ['Which one?', 'It is the one?']) expect(big(text)).toBe('one?')
  })
  it('is never one the transcriber doubted, while the line has another', () => {
    for (const name of NAMES) {
      const doubted = wordsOf(TALKS[name]).filter((w, i) => i % 5 === 0 && w.length > 3)
      const r = read(TALKS[name], doubted)
      for (const l of r.heard.lines) {
        const unsure = unsureIn(r.heard.words, l)
        const b = bigSaid(l.text, l.pick, unsure)
        if (!b || ![b.from, b.from + b.count - 1].some((i) => unsure.has(i))) continue
        // Then there is no other word of it that says something.
        expect(l.pick.gets, l.text).not.toBe('label')
      }
    }
    expect(big('There were three hundred people in the garden', ['three'])).toBe('garden')
    for (const text of ['We bought a thermometer for the kitchen', 'The flour comes on a truck from the coast', 'Our camera cost $4,000 that year']) {
      const first = big(text)
      const other = big(text, first.split(' '))
      expect(other, text).not.toBe(first)
      expect(other, text).toMatch(/\p{L}{3}/u)
    }
  })
})
