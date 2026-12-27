import { describe, expect, it } from 'vitest'
import { APP_PROP_FILES } from '@shared/assets/catalog'
import { PROP_TAGS, inflectionsOf, normaliseToken } from '@shared/automation/keywords'
import { designOf, LAYOUTS } from '@shared/posters/layouts'
import { INDIC_WORDS, LOOSE_WORDS } from '@shared/posters/looseWords'
import { dealNewPhotos, fillPicks, GONE, LONG_WORD, NO_DESIGN, notShown, notShownNote, NOT_READY, offersFor, placeRow, type PosterSetting } from '@shared/posters/pick'
import { KNOWN_BY_ITS_ENDS, photosToDeal, propsFor } from '@shared/posters/pictures'
import { TOO_LONG, WHY } from '@shared/posters/place'
import { bigAt, lineSeconds, secondsOf, spansByLength } from '@shared/posters/times'
import type { PosterPick } from '@shared/posters/types'
import { bigWord } from '@shared/posters/words'
import type { Measure } from '@shared/posters/letters'
import { LOOKS, measure, PICTURES, settingOf, SQUARE, TALL, WIDE } from './fixtures/posters'

/*
 * What each line gets by itself (pick.ts, pictures.ts) and how long it stays
 * (times.ts). The pictures are made up; the lines are ordinary ones.
 */
const LINES = [
  'Your photos deserve better', 'We shot 40 weddings last year', 'Nobody tells you this about pricing', 'Stop scrolling',
  'I bake sourdough in a small kitchen', 'Is your first cut too long?', 'We opened our cafe in March', 'The light was perfect',
  'No monthly fee', 'Every good story starts with a small detail', 'She said yes', '50% off till Sunday', 'We drove six hours through the rain',
  'to photograph the first look', 'Good light is free. Good timing is not.', '“He cried before she did”', 'Your whole shop on one screen',
  'This one took us two years', 'Our team never sleeps in December', 'Book your date before June'
]
const picksOf = (lines: readonly string[], from = 0): PosterPick[] => lines.map((_, i) => ({ id: `l${from + i}` }))
const fill = (lines: readonly string[], photos: readonly string[] = [], canvas = TALL): readonly PosterPick[] => fillPicks(lines, picksOf(lines), settingOf(photos, canvas))
const layoutOf = (pick: PosterPick): string => pick.design!.split('.')[0]
const groundOf = (pick: PosterPick): string => designOf(pick.design!)!.colours.ground
const nameOf = (pick: PosterPick): string => (pick.pictures ?? []).map((p) => ('prop' in p ? p.prop : p.asset)).join('+')

describe('a pick stays', () => {
  const lines = LINES.slice(0, 9)
  const setting = settingOf(['bust', 'hung', 'couple'])
  const picks = fillPicks(lines, picksOf(lines), setting)

  it('a list that lacks nothing is the very same list', () => {
    expect(fillPicks(lines, picks, setting)).toBe(picks)
    expect(fillPicks(lines, [...picks], setting).every((p, i) => p === picks[i])).toBe(true)
  })

  it('and so is one with a line that no design holds: whoever watches the list would else see it change for ever', () => {
    const LONG = ['one two three '.repeat(20).trim(), 'Antidisestablishmentarianismistically', '...', 'We opened our cafe in March', '🌿🌿🌿', 'First, second and third '.repeat(9)]
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const photos of [[], ['bust', 'hung', 'couple'], ['side']]) {
        const all = settingOf(photos, canvas)
        const once = fillPicks([...LONG, ...LINES], picksOf([...LONG, ...LINES]), all)
        expect(once.some((p) => !p.design)).toBe(true)
        expect(fillPicks([...LONG, ...LINES], once, all)).toBe(once)
      }
    }
  })

  it('a line put in anywhere, one taken away, or one more photo changes no other line\'s', () => {
    for (const at of [0, 4, 9]) {
      const more = [...lines.slice(0, at), 'Nobody waits for slow', ...lines.slice(at)]
      const next = fillPicks(more, [...picks.slice(0, at), { id: 'new' }, ...picks.slice(at)], setting)
      expect(next[at].design).toBeDefined()
      expect(next.filter((_, i) => i !== at).every((p, i) => p === picks[i]), `put in at ${at}`).toBe(true)
    }
    const less = lines.filter((_, i) => i !== 3)
    expect(fillPicks(less, picks.filter((_, i) => i !== 3), setting).every((p, i) => p === picks[i < 3 ? i : i + 1])).toBe(true)
    const photo = settingOf(['bust', 'hung', 'couple', 'selfie'])
    expect(fillPicks(lines, picks, photo)).toBe(picks)
    // and the next new line gets it
    expect(nameOf(fillPicks([...lines, 'hello there'], [...picks, { id: 'new' }], photo)[9])).toBe('selfie')
  })

  it('what the person chose is never replaced, not even when it fits no more; the row says why', () => {
    const own: PosterPick[] = [{ id: 'a', design: 'foot.0', pictures: [{ prop: 'clock' }], own: ['design'] }, { id: 'b', pictures: [{ asset: 'side' }], own: ['pictures'] }]
    const next = fillPicks(['Nobody waits for slow and then some', 'hello there'], own, settingOf())
    expect(next[0].design).toBe('foot.0')
    expect(placeRow('Nobody waits for slow and then some', { ...next[0], big: { from: 3, count: 1 } }, settingOf())).toEqual({ ok: false, why: WHY.bigLast })
    expect(next[1].pictures).toEqual([{ asset: 'side' }])
    expect(designOf(next[1].design!)!.layout.pictures).toBe(1)
  })

  it('a photo that has left the project leaves its line with it, unless the person put it there: then the row says so', () => {
    const at = picks.findIndex((pick) => pick.pictures!.some((p) => 'asset' in p && p.asset === 'hung'))
    const without: PosterSetting = { ...settingOf(['bust', 'couple']), known: (p) => ('asset' in p && p.asset === 'hung' ? 'gone' : setting.known(p)) }
    const after = (own: PosterPick['own']): PosterPick => fillPicks(lines, picks.map((pick, i) => (i === at && own ? { ...pick, own } : pick)), without)[at]
    for (const own of [undefined, ['design']] satisfies PosterPick['own'][]) {
      expect(nameOf(after(own))).not.toContain('hung')
      expect(placeRow(lines[at], after(own), without).ok).toBe(true)
    }
    expect(after(['design']).design).toBe(picks[at].design)
    expect(after(['pictures']).pictures).toEqual([{ asset: 'hung' }])
    expect(placeRow(lines[at], after(['pictures']), without)).toEqual({ ok: false, why: GONE })
    expect(fillPicks(lines, picks, without).filter((pick, i) => pick !== picks[i])).toHaveLength(1)
  })

  it('a design chosen by hand gets a picture it can show', () => {
    const [a] = fillPicks(['We opened our cafe in March'], [{ id: 'a', design: 'night.0', own: ['design'] }], settingOf(['bust']))
    // a person cut at the foot cannot float in a circle: the cup of the cafe can
    expect([a.design, nameOf(a)]).toEqual(['night.0', 'coffee cup'])
    const [b] = fillPicks(['We opened our cafe in March'], [{ id: 'a', design: 'wall.0', own: ['design'] }], settingOf(['bust']))
    expect([b.design, b.pictures]).toEqual(['wall.0', []])
  })

  it('3dit\'s own design is chosen anew when the video\'s shape leaves no room for it, and the picture stays', () => {
    const picked: PosterPick = { id: 'a', big: { from: 3, count: 1 }, pictures: [{ asset: 'selfie' }], design: 'behind.0' }
    const line = 'Nobody waits for slow'
    expect(fillPicks([line], [picked], settingOf())[0]).toBe(picked)
    const [wide] = fillPicks([line], [picked], settingOf([], WIDE))
    expect(layoutOf(wide)).not.toBe('behind')
    expect(nameOf(wide)).toBe('selfie')
  })

  it('a photo that is still being cut out has its line, and its design comes when it is known', () => {
    const waits = settingOf(['bust'], TALL, { known: (p) => ('asset' in p ? null : settingOf().known(p)) })
    const first = fillPicks(['The light was perfect'], [{ id: 'a' }], waits)
    expect(first[0]).toMatchObject({ pictures: [{ asset: 'bust' }] })
    expect(first[0].design).toBeUndefined()
    expect(placeRow('The light was perfect', first[0], waits)).toEqual({ ok: false, why: NOT_READY, waits: true })
    expect(fillPicks(['The light was perfect'], first, waits)).toBe(first)
    expect(fillPicks(['The light was perfect'], first, settingOf(['bust']))[0].design).toBeDefined()
  })
})

describe('what one letter costs', () => {
  // Each a little over what most designs hold, so that all of them are tried, and none like another.
  const long = LINES.slice(0, 15).flatMap((line, i) => [`${line} and we said so to all ${i + 2} of them`, `${line} so come and see for yourself on day ${i + 2}`])
  const ids = picksOf(long)
  let asked = 0
  const counting: Measure = (text, face, px) => ((asked += 1), measure(text, face, px))
  const setting = settingOf(['bust', 'hung', 'couple'], TALL, { measure: counting })
  // As the store hands them out: one of each picture.
  const facts = new Map<string, ReturnType<PosterSetting['known']>>()
  const same: PosterSetting = {
    ...setting,
    known: (p) => {
      const name = JSON.stringify(p)
      if (!facts.has(name)) facts.set(name, setting.known(p))
      return facts.get(name)!
    }
  }

  it('in a list of thirty: the other lines are not looked at again', () => {
    const picks = fillPicks(long, ids, same)
    // As it was once: every line of the list, in a video a pixel taller.
    asked = 0
    fillPicks(long, picks, { ...same, canvas: { width: 1080, height: 1921 } })
    const all = asked
    const costs = long.map((_, i) => {
      asked = 0
      const typed = long.map((line, k) => (k === i ? `${line}.` : line))
      fillPicks(typed, picks, { ...same })
      return asked
    })
    expect(Math.min(...costs)).toBeGreaterThan(0)
    // One that has to be given another design is tried in all of them.
    expect(costs.sort((a, b) => a - b)[Math.floor(costs.length / 2)]).toBeLessThan(all / 10)
  })

  it('and a colour that is dragged nothing, for a design fits in every colour or in none', () => {
    const picks = fillPicks(long, ids, same)
    asked = 0
    const other = { ...same, look: { ...same.look, accent: '#0f1230', paper: '#0f1231', ink: '#0f1232', light: '#0f1233' } }
    expect(fillPicks(long, picks, other)).toBe(picks)
    for (const [i, line] of long.entries()) offersFor(line, picks[i], other)
    asked = 0
    for (const [i, line] of long.entries()) offersFor(line, picks[i], { ...other, look: { ...other.look, accent: '#ff0000' } })
    fillPicks(long, picks, { ...other, look: { ...other.look, accent: '#ff0000' } })
    expect(asked).toBe(0)
    const pictures = [{ asset: 'bust' }]
    for (const look of [other.look, { ...LOOKS[2], ink: '#ffffff' }]) {
      for (const line of LINES) {
        for (const offer of offersFor(line, { id: 'a', pictures }, same)) expect(placeRow(line, { id: 'a', pictures }, { ...same, look }, offer.design).ok, `${line} ${offer.design}`).toBe(offer.ok)
      }
    }
  })

  it('what is kept is never another one: the dots, the letters, the colours, the shape, the picture, and words chosen by hand', () => {
    const [line, turns] = ['We shot 40 weddings last year', 'Good light is free. Good timing is not.']
    const pick: PosterPick = { id: 'a', big: { from: 4, count: 1 }, pictures: [{ asset: 'bust' }], design: 'disc.0' }
    const ways: [PosterPick, PosterSetting, string?][] = [
      [pick, same], [pick, { ...same, look: { ...same.look, dot: 0.02 } }], [pick, { ...same, look: { ...same.look, letters: 'typed' } }], [pick, { ...same, look: { ...same.look, accent: '#102030' } }],
      [pick, { ...same, canvas: SQUARE }], [{ ...pick, pictures: [{ asset: 'hung' }] }, same], [{ ...pick, big: { from: 1, count: 1 } }, same],
      [{ ...pick, design: 'halves.0', pictures: [] }, same, turns], [{ ...pick, design: 'halves.0', pictures: [], own: ['big'] }, same, turns]
    ]
    const got = ways.map(([p, setting, other]) => JSON.stringify(placeRow(other ?? line, p, setting)))
    // Each worked out with nothing kept.
    expect(ways.map(([p, setting, other]) => JSON.stringify(placeRow(other ?? line, p, { ...setting, measure: (...of) => measure(...of) })))).toEqual(got)
    expect(new Set(got).size).toBe(got.length)
  })

  it('and it is not kept for ever: what was not asked for the longest goes', () => {
    const cost = (line: string): number => {
      asked = 0
      placeRow(line, { id: 'a', pictures: [] }, same, 'wall.0')
      return asked
    }
    expect([cost('Come and see us'), cost('Come again')].every((n) => n > 0)).toBe(true)
    for (let i = 0; i < 2100; i++) {
      cost(`Stop ${i}`)
      if (i % 500 === 0) expect(cost('Come again'), String(i)).toBe(0)
    }
    expect(cost('Come and see us')).toBeGreaterThan(0)
  })
})

describe('the designs go round', () => {
  const lists = [LINES, [...LINES].reverse(), LINES.filter((_, i) => i % 3 !== 1), ['Stop.', 'Look.', 'Breathe.', 'Now go.'], ['We shoot.', 'We edit.', 'We deliver.', 'You smile.']]

  it('never the same ground twice running, never the same design twice running, and a loud one once', () => {
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const photos of [[], ['bust'], ['bust', 'hung', 'couple'], ['whole'], ['side', 'selfie', 'family']]) {
        for (const lines of lists) {
          const picks = fill(lines, photos, canvas)
          const what = `${canvas.width}x${canvas.height} ${photos.join()} ${lines[0]}`
          for (const [i, pick] of picks.entries()) {
            expect(pick.design, `${what}: ${lines[i]}`).toBeDefined()
            if (i > 0) expect(groundOf(pick), `${what}: ${lines[i]}`).not.toBe(groundOf(picks[i - 1]))
            // words with no picture have one design, and then only its ground changes
            if (i > 0 && !(layoutOf(pick) === 'wall' && pick.pictures!.length === 0)) expect(layoutOf(pick), `${what}: ${lines[i]}`).not.toBe(layoutOf(picks[i - 1]))
          }
          expect(picks.filter((p) => designOf(p.design!)!.layout.loud).length).toBeLessThanOrEqual(1)
        }
      }
    }
    const offers = ['Free shipping', 'The light was perfect', 'Half price', 'She said yes', 'Free delivery']
    expect(fill(offers).filter((p) => layoutOf(p) === 'burst')).toHaveLength(1)
  })

  it('a line put in between two others goes round both of them', () => {
    const picks = fill(LINES, ['bust', 'hung'])
    for (let at = 1; at < LINES.length; at++) {
      const lines = [...LINES.slice(0, at), 'We opened our bakery', ...LINES.slice(at)]
      const next = fillPicks(lines, [...picks.slice(0, at), { id: 'new' }, ...picks.slice(at)], settingOf(['bust', 'hung']))
      const [before, now, after] = [next[at - 1], next[at], next[at + 1]]
      expect([groundOf(before), groundOf(after)], lines[at + 1]).not.toContain(groundOf(now))
      expect([layoutOf(before), layoutOf(after)], lines[at + 1]).not.toContain(layoutOf(now))
    }
  })

  it('every design that fits has its turn', () => {
    const words = ['coffee', 'pizza', 'camera', 'laptop', 'dress', 'bed', 'dog', 'cat', 'bread', 'guitar', 'umbrella', 'necklace', 'suitcase', 'sofa', 'phone']
    const lines = words.map((word) => `This is all about ${word}`)
    const picks = fill(lines)
    const seen = new Map<string, number>()
    for (const pick of picks) seen.set(layoutOf(pick), (seen.get(layoutOf(pick)) ?? 0) + 1)
    const could = new Set(offersFor(lines[0], { ...picks[0], pictures: [{ prop: 'camera' }] }, settingOf()).filter((o) => o.ok && LAYOUTS.find((l) => l.id === o.layout)!.pictures === 1).map((o) => o.layout))
    expect(could.size).toBeGreaterThanOrEqual(4)
    expect([...seen.keys()].sort()).toEqual([...could].sort())
    expect(Math.max(...seen.values()) - Math.min(...seen.values())).toBeLessThanOrEqual(1)
  })

  it('a strip over the middle comes by itself only over a picture that is known by its ends', () => {
    const props = new Set(APP_PROP_FILES.map((file) => file.replace('.png', '').replace(/_/g, ' ')))
    expect([...KNOWN_BY_ITS_ENDS].filter((prop) => !props.has(prop))).toEqual([])
    const covered = new Set(LAYOUTS.filter((l) => l.hidesMiddle).map((l) => l.id))
    expect(covered.size).toBeGreaterThan(0)
    // Every design has had its turn many times over in so long a list, one picture on all of its lines.
    const under = (prop: string, more: Partial<PosterPick> = {}, canvas = TALL): boolean => {
      const lines = LINES.concat(LINES, LINES).slice(0, 30)
      return fillPicks(lines, lines.map((_, i) => ({ id: `l${i}`, pictures: [{ prop }], ...more })), settingOf([], canvas)).some((pick) => covered.has(pick.design?.split('.')[0] ?? ''))
    }
    for (const canvas of [TALL, SQUARE, WIDE]) {
      expect(under('umbrella', {}, canvas)).toBe(true)
      for (const prop of ['check', 'cross', 'hundred', 'coffee cup', 'eyes', 'rings', 'heart', 'exclamation']) expect([prop, under(prop, {}, canvas)]).toEqual([prop, false])
    }
    // Whoever wants it there has it.
    const by = fillPicks(['She said yes'], [{ id: 'l0', pictures: [{ prop: 'check' }], design: 'strip.1', own: ['design', 'pictures'] }], settingOf([]))
    expect(by[0].design).toBe('strip.1')
    expect(offersFor('She said yes', by[0], settingOf([])).find((o) => o.design === 'strip.1')!.ok).toBe(true)
  })

  it('a design drawn for one kind of line comes by itself for that kind only', () => {
    const picks = fill(LINES)
    const of = (line: string): string => layoutOf(picks[LINES.indexOf(line)])
    expect(of('We shot 40 weddings last year')).toBe('number')
    expect(of('Is your first cut too long?')).toBe('sign')
    expect(of('No monthly fee')).toBe('cross')
    expect(of('50% off till Sunday')).toBe('burst')
    expect(of('Good light is free. Good timing is not.')).toBe('halves')
    expect(of('Book your date before June')).toBe('last')
    for (const [i, pick] of picks.entries()) if (layoutOf(pick) === 'last') expect(LINES[i]).toMatch(/^(?:Book|Stop)/)
  })

  it('a photo that can be cut out is first seen so, and one that cannot is printed whole', () => {
    expect(layoutOf(fill(['The light was perfect'], ['bust'])[0])).not.toBe('print')
    expect(['print', 'over']).toContain(layoutOf(fill(['The light was perfect'], ['whole'])[0]))
  })

  it('First, Second and Third are one family: one design, each on a ground of its own', () => {
    const lines = ['Three things before a shoot', 'First, charge your battery', 'Second, pack your suitcase', 'Third, check the venue', 'Then go']
    for (const photos of [[], ['bust', 'hung', 'couple'], ['bust']]) {
      const picks = fill(lines, photos)
      const family = picks.slice(1, 4)
      expect(new Set(family.map(layoutOf)).size, photos.join()).toBe(1)
      expect(new Set(family.map(groundOf)).size, photos.join()).toBe(3)
    }
    expect(fill(lines).slice(1, 4).map(nameOf)).toEqual(['battery', 'suitcase', 'map pin'])
  })

  it('a line that fits nowhere has no design, and says so', () => {
    const line = 'when somebody asks me what I do for a living I never know which of my seven jobs they mean to hear about'
    const [pick] = fill([line])
    expect(pick.design).toBeUndefined()
    expect(placeRow(line, pick, settingOf())).toEqual({ ok: false, why: TOO_LONG })
    // there is nothing to divide in one word, so nothing offers it
    const link = 'https://www.example.com/a-very-long-address-that-never-ends/page'
    expect(placeRow(link, fill([link])[0], settingOf())).toEqual({ ok: false, why: LONG_WORD })
    // one that would fit without its picture says that instead
    const long = 'Do not post another reel before you have watched this one'
    const [held] = fillPicks([long], [{ id: 'a', pictures: [{ asset: 'close' }], own: ['pictures'] }], settingOf([], WIDE))
    if (!held.design) expect(placeRow(long, held, settingOf([], WIDE))).toEqual({ ok: false, why: NO_DESIGN })
  })

  it('what is not offered says why', () => {
    const offers = offersFor('We opened our cafe in March', { id: 'a', pictures: [{ prop: 'coffee cup' }] }, settingOf())
    expect(offers).toHaveLength(LAYOUTS.reduce((n, l) => n + l.colours.length, 0))
    for (const offer of offers) expect(offer.ok ? offer.why === undefined : (Object.values(WHY) as string[]).includes(offer.why!), offer.design).toBe(true)
    expect(offers.find((o) => o.design === 'number.0')).toMatchObject({ name: 'Big number', ok: false, why: WHY.number })
  })
})

describe('the pictures', () => {
  it('the photos come first, in the order dropped, each once before any comes twice', () => {
    const lines = ['The light was perfect', 'She said yes', 'to photograph the first look', 'This one took us two years', 'and then we slept', 'for a week']
    const picks = fill(lines, ['bust', 'hung', 'couple'])
    expect(picks.slice(0, 3).map(nameOf)).toEqual(['bust', 'hung', 'couple'])
    expect(picks.filter((p) => nameOf(p) === 'bust').length).toBeLessThanOrEqual(2)
    for (const photos of [['bust'], ['bust', 'hung']]) {
      const names = fill(LINES, photos).map(nameOf)
      for (const photo of photos) {
        const at = names.flatMap((n, i) => (n === photo ? [i] : []))
        expect(at.length).toBeGreaterThan(1)
        for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1], photo).toBeGreaterThan(2)
      }
    }
  })

  it('a question or an offer lets a photo go by, while there are other lines enough', () => {
    expect(fill(['Is your first cut too long?', 'The light was perfect'], ['bust']).map(nameOf)).toEqual(['', 'bust'])
    expect(nameOf(fill(['Is your first cut too long?'], ['bust'])[0])).toBe('bust')
  })

  it('photos added in the tile are the only ones dealt; without any, the project\'s own', () => {
    expect(photosToDeal(['a'], ['b', 'c'])).toEqual(['a'])
    expect(photosToDeal([], ['b', 'c'])).toEqual(['b', 'c'])
  })

  it('photos dropped after the lines were typed go to lines that never were posters, and leave the rest alone', () => {
    const lines = ['The light was perfect', 'Is your first cut too long?', 'We opened our cafe in March', 'She said yes', 'Our team never sleeps']
    const first = fill(lines)
    const built = first.map((p, i) => (i === 0 ? { ...p, built: 'x' } : i === 2 ? { ...p, own: ['pictures' as const] } : p))
    const next = dealNewPhotos(lines, built, ['bust', 'hung'], settingOf(['bust', 'hung']))
    expect(next.map(nameOf).filter((n) => n === 'bust' || n === 'hung')).toEqual(['bust', 'hung'])
    expect([next[0], next[1], next[2]].map((p, i) => p === built[i])).toEqual([true, true, true])
    expect(next.every((p) => p.design)).toBe(true)
    // the same photos a second time change nothing
    expect(dealNewPhotos(lines, next, ['bust', 'hung'], settingOf(['bust', 'hung']))).toBe(next)
  })

  it('a line\'s words bring the picture of what it is about: a thing before a feeling, a sure word before a loose one', () => {
    for (const [line, prop] of [
      ['We opened our cafe in March', 'coffee cup'], ['Stop scrolling', 'phone'], ['check the venue', 'map pin'], ['I love this camera', 'camera'],
      ['We drove six hours through the rain', 'rain cloud'], ['Every loaf takes two days', 'bread'], ['Our team never sleeps in December', 'bed'],
      ['nobody would book', 'cross'], ['read the book', 'book'], ['in ten minutes', 'clock'], ['save ₹500 on every dress', 'dress']
    ]) expect(propsFor(line, bigWord(line)!)[0]?.prop, line).toBe(prop)
    // given away it is a gift, and else it is none
    expect([propsFor('Free parking', bigWord('Free parking')!)[0]?.prop, propsFor('I am free on Monday', bigWord('I am free on Monday')!)[0]?.prop]).toEqual(['car', 'calendar'])
    for (const line of ['Set yourself free', 'Offer her a chair']) expect(propsFor(line, bigWord(line)!), line).toEqual([])
    for (const line of ['He is eighty', 'మనం', 'Second, format the card', 'our album']) expect(propsFor(line, bigWord(line)!), line).toEqual([])
  })

  it('a photo no design can show is passed over and named, and the others have their turn', () => {
    const lines = ['Your wedding is one day', 'The photos are for sixty years', 'I arrive before the makeup artist', 'My father cried in the third row', 'We do it slow', 'She said yes']
    const row = { ...PICTURES.family, width: 3000, height: 1000, box: { x: 0.03, y: 0.25, width: 0.94, height: 0.75 }, heads: [0.08, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.92].map((x) => ({ x, top: 0.28, foot: 0.44, width: 0.07 })) }
    const photos = ['eight', 'bust', 'couple', 'figure']
    for (const canvas of [TALL, SQUARE, WIDE]) {
      const base = settingOf(photos, canvas)
      const setting: PosterSetting = { ...base, known: (p) => ('asset' in p && p.asset === 'eight' ? { picture: p, facts: row, clear: false } : base.known(p)) }
      expect(notShown(setting)).toEqual(['eight'])
      const names = fillPicks(lines, lines.map((_, i) => ({ id: `l${i}` })), setting).map(nameOf)
      expect(names.slice(0, 3)).toEqual(['bust', 'couple', 'figure'])
      expect(names).not.toContain('eight')
      // and where the lines were typed first
      const typed = fillPicks(lines, lines.map((_, i) => ({ id: `l${i}` })), { ...setting, photos: [] })
      expect(dealNewPhotos(lines, typed, photos, setting).map(nameOf).slice(0, 3)).toEqual(['bust', 'couple', 'figure'])
      // one that is still being cut out is waited for, and not named
      expect(notShown({ ...setting, known: (p) => ('asset' in p ? null : base.known(p)) })).toEqual([])
    }
    expect([notShownNote([]), notShownNote(['group.jpg']), notShownNote(['a.jpg', 'b.jpg'])]).toEqual([null, 'group.jpg fits no design in this shape of video, so it is not used.', '2 photos fit no design in this shape of video, so they are not used.'])
  })

  it('a line about a death gets no picture by itself, and a skull stands for no person', () => {
    const none = ['My grandmother died in May', 'She passed away in June', 'He died before the wedding', 'I lost my father last year', 'We lost her in March', 'We lost our first baby', 'Rest in peace, thatha', 'For my mother, who beat cancer twice', 'నాన్న చనిపోయారు', 'दादाजी का निधन हो गया', 'Death is not the end']
    for (const line of none) expect(propsFor(line, bigWord(line)!), line).toEqual([])
    for (const [i, pick] of fill(none).entries()) expect(pick.pictures, none[i]).toEqual([])
    // the person's own photo it may have
    expect(fill(none, ['bust']).map(nameOf)[0]).toBe('bust')
    for (const [line, prop] of [['My battery died', 'battery'], ['My phone died again', 'phone'], ['A dress to die for', 'dress'], ['We lost our way', 'chart down'], ['Halloween at our cafe', 'coffee cup'], ['Halloween', 'skull'], ['Walk away', 'sneaker']]) {
      const got = propsFor(line, bigWord(line)!)
      expect(got[0]?.prop, line).toBe(prop)
      if (prop !== 'skull') expect(got.filter((p) => p.prop === 'airplane' || /died?/.test(line) && p.prop === 'skull'), line).toEqual([])
    }
  })

  it('Telugu and Hindi lines find their pictures, with the endings and the dots people type or leave out', () => {
    for (const [line, prop] of [
      ['మన పెళ్లి రోజు', 'rings'], ['పెళ్లికూతురు వచ్చింది', 'bouquet'], ['అందరికీ బిర్యానీ', 'rice bowl'], ['కొత్త దుకాణం తెరిచాం', 'storefront'], ['మీ ఫోటోలు సిద్ధంగా ఉన్నాయి', 'camera'], ['ఈ వారం మాత్రమే ఉచితం', 'calendar'], ['మంచి టీ', 'tea glass'],
      ['आपकी शादी का दिन', 'rings'], ['आपकी शादी की हर याद', 'photo prints'], ['सबके लिए चाय', 'tea glass'], ['हमारी नई दुकानों में', 'storefront'], ['सब मुफ़्त', 'gift'], ['सब मुफ्त', 'gift'], ['आपकी तस्वीरें तैयार हैं', 'camera'], ['पूरा परिवार साथ था', 'family']
    ]) expect(propsFor(line, bigWord(line)!)[0]?.prop, line).toBe(prop)
    // a short word is that word, and not the beginning of a longer one
    for (const line of ['टीम तैयार है', 'दिलचस्प बात', 'माँग बढ़ी']) expect(propsFor(line, bigWord(line)!), line).toEqual([])
    const names = new Set(APP_PROP_FILES.map((file) => file.replace(/\.png$/, '').replaceAll('_', ' ')))
    const stems = Object.entries(INDIC_WORDS).flatMap(([prop, list]) => {
      expect(names, prop).toContain(prop)
      return list.map((stem) => stem.normalize('NFC').replace(/\u093c/g, ''))
    })
    expect(stems.filter((stem, i) => stems.indexOf(stem) !== i)).toEqual([])
    // in one script each
    for (const stem of stems) expect(stem).toMatch(/^(?:[\u0900-\u097f]+|[\u0c00-\u0c7f]+)$/)
  })

  it('the same prop does not come twice within four lines', () => {
    const names = fill(['Our wedding film', 'The wedding day', 'A wedding song', 'Your wedding', 'Any wedding', 'This wedding']).map(nameOf)
    expect(names.filter((n) => n === 'rings')).toHaveLength(2)
    for (const [i, name] of names.entries()) if (name) expect(names.slice(Math.max(0, i - 4), i), name).not.toContain(name)
  })

  it('no loose word belongs to two props, or to one of Place props\' words, in any form', () => {
    const names = new Set(APP_PROP_FILES.map((file) => file.replace(/\.png$/, '').replaceAll('_', ' ')))
    const of = new Map<string, string>()
    const twice: string[] = []
    for (const tags of [PROP_TAGS, LOOSE_WORDS] as Record<string, readonly string[]>[]) {
      for (const [prop, list] of Object.entries(tags)) {
        if (tags === LOOSE_WORDS) expect(names, prop).toContain(prop)
        for (const tag of list) {
          expect(normaliseToken(tag), `${prop}: ${tag}`).toBe(tag)
          for (const form of inflectionsOf(tag)) {
            if ((of.get(form) ?? prop) !== prop) twice.push(`${of.get(form)} and ${prop}: ${form}`)
            of.set(form, prop)
          }
        }
      }
    }
    expect(twice).toEqual([])
  })
})

describe('the times', () => {
  it('a line stays as long as it takes to read, between one and a half and four seconds', () => {
    expect(lineSeconds('Stop')).toBe(1.5)
    expect(lineSeconds('Nobody waits for slow')).toBeCloseTo(0.35 + 21 / 20 + 0.8, 5)
    expect(lineSeconds('x'.repeat(200))).toBe(4)
    // a vowel sign is no letter to read by itself
    expect(lineSeconds('మన పెళ్లి మన ఊరిలోనే జరిగింది')).toBeLessThan(0.35 + 'మన పెళ్లి మన ఊరిలోనే జరిగింది'.length / 20 + 0.8)
  })

  it('what a hand set wins, between one second and ten, and the last one holds a second more', () => {
    expect(secondsOf('Stop', { seconds: 2.5 }, false)).toBe(2.5)
    expect(secondsOf('Stop', { seconds: 2.5 }, true)).toBe(2.5)
    expect(secondsOf('Stop', { seconds: 0.2 }, false)).toBe(1)
    expect(secondsOf('Stop', { seconds: 60 }, false)).toBe(10)
    expect(secondsOf('Stop', undefined, true)).toBe(2.5)
  })

  it('one follows the other with no frame between', () => {
    const spans = spansByLength([{ line: 'Stop' }, { line: 'Nobody waits for slow' }, { line: 'Go', pick: { seconds: 2 } }], 30, 100)
    expect(spans).toEqual([{ start: 100, duration: 45 }, { start: 145, duration: 66 }, { start: 211, duration: 60 }])
  })

  it('the big word comes when the words before it are read, and at once where there is nothing before it', () => {
    expect(bigAt('Nobody waits for', false, 66, 30)).toBe(13)
    expect(bigAt('', true, 45, 30)).toBe(3)
    expect(bigAt('', true, 45, 60)).toBe(6)
    expect(bigAt('one two three four five six seven eight nine ten', false, 45, 30)).toBe(20)
    expect(bigAt('Nobody waits for', false, 132, 60)).toBe(26)
  })
})
