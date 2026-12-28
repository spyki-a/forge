import { describe, expect, it } from 'vitest'
import type { UnitRect } from '@shared/reframe/types'
import { needNobody, withPerson } from '@shared/posters/gets'
import { designOf, LABELS } from '@shared/posters/layouts'
import { faceOf, labelPlaces } from '@shared/posters/label'
import { fillTalk, labelIn, labelRoom, personIn, spansOf, type TalkEyes } from '@shared/posters/talkFill'
import { dressPosters, dressPrints } from '@shared/posters/dress'
import { wordsOf } from '@shared/posters/words'
import { hearLines, talkEnds, talkView, withGets, type TalkHeard, type TalkLine } from '@shared/posters/talk'
import { fillPicks, placeRow, type PosterSetting } from '@shared/posters/pick'
import type { PosterPick, PosterPicture, TalkPick } from '@shared/posters/types'
import type { Project } from '@shared/timeline'
import { known, settingOf, SQUARE, TALL, WIDE, type PictureName } from './fixtures/posters'
import { builtTalk, filmed, SAID, talkSetting } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * What each line of a talk is made of once the video was looked at: who is on
 * which poster, and where a label may stand.
 */
const heardOf = (p: Project): TalkHeard => {
  let n = 0
  return withGets(hearLines(p, p.talk?.lines ?? [], () => `s${n++}`), talkEnds(p), 30)
}
/** The video, as the person finder sees it: `selfie` is a head and shoulders held at arm's length. */
const settingFor = (p: Project, looks: PictureName = 'selfie', canvas = TALL): PosterSetting => {
  const base = settingOf([], canvas)
  return { ...base, spoken: true, look: p.posters!.look, known: (picture) => ('asset' in picture && picture.asset === 'film' ? { ...known(looks), picture } : base.known(picture)) }
}
const HEAD: UnitRect = { x: 0.24, y: 0.12, width: 0.52, height: 0.4 }
const eyes = (heads: readonly UnitRect[] | null = [HEAD]): TalkEyes => ({ me: (l) => ({ asset: 'film', from: l.pick.said.from / 1000 }), heads: () => heads })
const shows = (pick: TalkPick): 'person' | 'thing' | 'words' => {
  const n = designOf(pick.design!)!.layout.pictures
  const p = (pick.pictures ?? []).slice(0, n)
  return p.some((q) => 'asset' in q) ? 'person' : p.length > 0 ? 'thing' : 'words'
}
const posters = (h: TalkHeard): TalkLine[] => h.lines.filter((l) => l.pick.gets === 'poster')
const labels = (h: TalkHeard): TalkLine[] => h.lines.filter((l) => l.pick.gets === 'label')

describe('who is on which poster', () => {
  it('the person on the first and the last, on a third of them at least, and with a design each', () => {
    for (const [name, text] of Object.entries(TALKS)) {
      const p = filmed('', text)
      const all = posters(fillTalk(p, heardOf(p), settingFor(p), eyes()))
      const on = all.map((l) => shows(l.pick))
      expect(on[0], name).toBe('person')
      expect(on.at(-1), name).toBe('person')
      expect(on.filter((v) => v === 'person').length, `${name}: ${on}`).toBeGreaterThanOrEqual(Math.max(2, Math.ceil(on.length / 3)))
      // The video from where the line is said, and not from its first frame.
      for (const l of all) for (const picture of l.pick.pictures ?? []) if ('asset' in picture) expect(picture).toEqual({ asset: 'film', from: l.pick.said.from / 1000 })
    }
  })
  it('a list has the person on one of its posters, and the others are one family without them', () => {
    const items = ['First, I call the venue.', 'Second, I pack two cameras.', 'Third, I write the names down.', 'Fourth, I charge every battery.', 'Fifth, I look at the light.', 'Sixth, I eat something.', 'Seventh, I leave early.']
    const lines = ['We began in March.', ...items, 'And we went home.']
    const of = (texts: readonly string[]): ReturnType<typeof shows>[] => {
      const setting = settingFor(filmed())
      const picks = texts.map((_, i): TalkPick => ({ id: `a${i}`, said: { asset: 'film', from: i * 1000, to: i * 1000 + 900 }, gets: 'poster' }))
      const got = fillPicks(texts, withPerson(texts, picks, (at) => ({ asset: 'film', from: at }), setting), setting) as TalkPick[]
      const members = got.filter((_, i) => items.includes(texts[i]))
      const without = members.filter((pick) => shows(pick) !== 'person')
      expect(without).toHaveLength(6)
      expect(new Set(without.map((pick) => pick.design!.split('.')[0])).size).toBe(1)
      return got.map(shows)
    }
    const all = of(lines)
    expect([all[0], all[1], all[8]]).toEqual(['person', 'person', 'person'])
    // Where the list closes the talk it is its last one.
    const last = of(lines.slice(0, 8))
    expect([last[0], last[7]]).toEqual(['person', 'person'])
  })
  it('and those are one family before anybody was looked for', () => {
    const lines = ['We began in March.', 'First, pack two cameras.', 'Second, write the names of all of the family down on a card.', 'Third, call.', 'Fourth, 40 people.', 'Fifth, pack two cameras.', 'And we went home.']
    const setting = settingFor(filmed())
    const picks = lines.map((_, i) => ({ id: `a${i}` }))
    const nobody = needNobody(lines, picks, setting)
    expect(nobody).toEqual([false, false, true, true, true, true, false])
    const got = fillPicks(lines, picks, setting, (at) => nobody[at])
    expect(new Set(got.map((pick) => pick.design?.split('.')[0]))).toEqual(new Set([undefined, got[2].design!.split('.')[0]]))
  })
  it('nor do their pictures, read one after the other, take one of them out of it', () => {
    const lines = ['We began in March.', 'First, the camera.', 'Second, write the names of all of the family down in a book.', 'Third, the umbrella.', 'Fourth, a clock.', 'And we went home.']
    const base = settingFor(filmed())
    const picks: readonly PosterPick[] = lines.map((_, i) => ({ id: `a${i}` }))
    const may = (at: number): boolean => at > 1 && at < 5
    const once = fillPicks(lines, picks, base, may)
    expect(new Set(once.slice(2, 5).map((pick) => pick.pictures?.length))).toEqual(new Set([1]))
    const read = new Set<string>()
    let now = picks
    for (let i = 0; i < 4; i++) {
      now = fillPicks(lines, now, { ...base, known: (q) => ('prop' in q && !read.has(q.prop) ? null : base.known(q)) }, may)
      // All of them are asked for at once, and none is made before the last is there.
      const [prop] = now.slice(2, 5).flatMap((pick) => pick.pictures!.flatMap((q) => ('prop' in q && !read.has(q.prop) ? [q.prop] : [])))
      if (prop === undefined) break
      expect(now.some((pick) => pick.design)).toBe(false)
      read.add(prop)
    }
    expect(read.size).toBe(3)
    expect(now).toEqual(once)
  })
  it('a line with a design made for its words keeps it, and a thing it names comes after a poster with the person', () => {
    const lines = ['We began in March.', 'Only 40 of us stayed.', 'Everybody was kind.', 'My camera was old that day.', 'And we went home.']
    const picks = lines.map((_, i) => ({ id: `a${i}` }))
    const setting = settingFor(filmed())
    const got = withPerson(lines, picks, () => ({ asset: 'film', from: 1 }), setting)
    expect(got.map((p) => p.pictures?.map((q) => ('asset' in q ? 'me' : 'a thing')))).toEqual([['me'], undefined, ['me'], ['a thing'], ['me']])
  })
  it('what was chosen stays: a picture, a design of words only, and all of it the second time', () => {
    const p = filmed()
    const first = fillTalk(p, heardOf(p), settingFor(p), eyes())
    expect(fillTalk(p, first, settingFor(p), eyes())).toBe(first)
    const [a, b] = posters(first)
    const chosen: Record<string, Partial<TalkPick>> = { [a.pick.id]: { pictures: [{ prop: 'rings' }], own: ['pictures'], design: undefined }, [b.pick.id]: { design: 'wall.0', own: ['design'], pictures: undefined } }
    const own = { ...first, lines: first.lines.map((l) => ({ ...l, pick: JSON.parse(JSON.stringify({ ...l.pick, ...chosen[l.pick.id] })) as TalkPick })) }
    const next = posters(fillTalk(p, own, settingFor(p), eyes()))
    expect(next[0].pick.pictures).toEqual([{ prop: 'rings' }])
    expect(next[1].pick.design).toBe('wall.0')
    for (const [i, l] of posters(own).entries()) if (i > 1) expect(next[i].pick).toEqual(l.pick)
  })
  it('come one by one: what needs nobody at once, the rest from the top as far as the video was looked at, and none is another one when the next comes', () => {
    let atOnce = 0
    // Line by line, all in one look, and from the end: after an edit some of it is known from before.
    const orders: readonly ((line: number, lines: number) => number)[] = [(line) => line, () => 0, (line, lines) => lines - 1 - line]
    // The head goes to and fro, and a label may have no room where the others are.
    const HEADS: readonly UnitRect[] = [{ x: 0.2, y: 0.4, width: 0.6, height: 0.5 }, { x: 0.44, y: 0.3, width: 0.1, height: 0.14 }, HEAD, { x: 0.2, y: 0, width: 0.6, height: 0.3 }]
    const looked: TalkEyes = { me: eyes().me, heads: (l) => [HEADS[Math.round(l.pick.said.from) % HEADS.length]] }
    const { photographer, gym, cook, hands } = TALKS
    for (const [name, text] of Object.entries({ photographer, gym, cook, hands, SAID })) for (const order of orders) {
      const p = filmed('', text)
      const base = settingFor(p)
      const all = heardOf(p)
      const place = new Map(all.lines.map((l, i) => [l.pick.id, i]))
      const made = (h: TalkHeard): Map<string, string> => new Map(h.lines.flatMap(({ pick }) => (pick.design ? [[pick.id, JSON.stringify([pick.design, pick.pictures])]] : [])))
      const turn = (l: TalkLine): number => order(place.get(l.pick.id)!, all.lines.length)
      let now = all
      let begun = false
      for (let seen = 0; seen <= Math.max(...all.lines.map(turn)) + 1; seen++) {
        const far = (l: TalkLine): boolean => turn(l) >= seen
        const sight: TalkEyes = { me: (l) => (far(l) ? null : looked.me(l)), heads: (l) => (far(l) ? null : looked.heads(l)) }
        const had = made(now)
        now = fillTalk(p, now, base, sight)
        for (const [id, is] of had) expect(made(now).get(id), `${name}, line ${place.get(id)! + 1}`).toBe(is)
        // A line that waits for its person waits, and so does what is under it. What is above does not.
        const first = all.lines.findIndex(far)
        for (const l of posters(now)) if (first < 0 || place.get(l.pick.id)! < first) expect(l.pick.design, `${name}: ${l.text}`).toBeTruthy()
        if (begun) continue
        begun = true
        atOnce += posters(now).filter((l) => l.pick.design).length
        expect(posters(now).some((l) => l.pick.pictures?.some((q) => 'asset' in q))).toBe(false)
        expect(labels(now).some((l) => l.pick.design)).toBe(false)
      }
      // The film is the same one however long the look took.
      const once = fillTalk(p, all, base, looked)
      expect(made(now), name).toEqual(made(once))
      const spans = spansOf(p, once)
      once.lines.forEach((l, i) => l.pick.gets === 'label' && l.pick.design && expect(labelRoom(p, l, spans[i], base, looked.heads(l)!).map((r) => r.design), `${name}: ${l.text}`).toContain(l.pick.design))
    }
    expect(atOnce).toBeGreaterThan(20)
  })
  it('where the video cannot be shown the lines have what a typed one has', () => {
    const p = filmed()
    const all = heardOf(p)
    const base = settingFor(p)
    const gone = posters(fillTalk(p, all, { ...base, known: (q: PosterPicture) => ('asset' in q ? 'gone' : base.known(q)) }, eyes()))
    expect(gone.every((l) => l.pick.design && !(l.pick.pictures ?? []).some((q) => 'asset' in q))).toBe(true)
  })
  it('the lines with the person are the ones whose poster shows them', () => {
    const p = filmed()
    const all = fillTalk(p, heardOf(p), settingFor(p), eyes())
    expect([...personIn(p, all.lines)]).toEqual(posters(all).filter((l) => shows(l.pick) === 'person').map((l) => l.pick.id))
    // A picture that is kept for a design that shows none is on nothing.
    const wall = all.lines.map((l) => (l.pick.gets === 'poster' ? { ...l, pick: { ...l.pick, design: 'wall.0' } } : l))
    expect(personIn(p, wall).size).toBe(0)
  })
})

describe('where a label stands', () => {
  const over = (parts: readonly { box: { x: number; y: number; w: number; h: number } }[], face: { x: number; y: number; w: number; h: number }): boolean =>
    parts.some(({ box: b }) => b.x < face.x + face.w && face.x < b.x + b.w && b.y < face.y + face.h && face.y < b.y + b.h)
  const LOOKS: [string, UnitRect][] = [
    ['in the middle', HEAD], ['high', { x: 0.2, y: 0, width: 0.6, height: 0.3 }], ['low', { x: 0.2, y: 0.4, width: 0.6, height: 0.5 }], ['at the left', { x: 0.02, y: 0.2, width: 0.3, height: 0.5 }], ['at the right', { x: 0.66, y: 0.2, width: 0.3, height: 0.5 }], ['small', { x: 0.44, y: 0.3, width: 0.1, height: 0.14 }]
  ]
  it.each([['tall', TALL], ['square', SQUARE], ['wide', WIDE]] as const)('never on a face in a %s video, wherever the face is', (_, canvas) => {
    let there = 0
    for (const [name, head] of LOOKS) for (const text of [SAID, TALKS.hands, TALKS.gym]) {
      const one = filmed('', text)
      const p: Project = { ...one, settings: { ...one.settings, ...canvas }, assets: one.assets.map((a) => (a.id === 'film' ? { ...a, ...canvas } : a)) }
      const setting = settingFor(p, 'selfie', canvas)
      for (const l of labels(fillTalk(p, heardOf(p), setting, eyes([head])))) {
        if (!l.pick.design) continue
        there++
        const f = faceOf(head)
        const parts = labelIn(l, l.pick.pictures ?? [], l.pick.design, setting)!
        expect(over(parts, { x: f.x * canvas.width, y: f.y * canvas.height, w: f.width * canvas.width, h: f.height * canvas.height }), `${name}: ${l.text} ${l.pick.design}`).toBe(false)
      }
    }
    expect(there).toBeGreaterThan(20)
  })
  it('the eyes and the mouth are the face, and the hair is not', () => {
    const face = faceOf({ x: 0, y: 0, width: 1, height: 1 })
    expect(face.y).toBeGreaterThan(0.3)
    expect(face.y).toBeLessThan(0.5)
    expect(face.y + face.height).toBeGreaterThanOrEqual(1)
  })
  it('one place for all of them where it holds most, and one with no room stands nowhere', () => {
    const p = filmed('', TALKS.hands)
    const setting = settingFor(p)
    const all = labels(fillTalk(p, heardOf(p), setting, eyes()))
    expect(all.length).toBeGreaterThan(2)
    expect(new Set(all.map((l) => l.pick.design)).size).toBe(1)
    // Where the face takes all of the picture they are labels without a place, and have the same one again once there is room.
    const everywhere = eyes([{ x: 0, y: -0.7, width: 1, height: 1.7 }])
    const full = fillTalk(p, fillTalk(p, heardOf(p), setting, eyes()), setting, everywhere)
    expect(labels(full).map((l) => [l.pick.id, l.pick.gets, l.pick.design])).toEqual(all.map((l) => [l.pick.id, 'label', undefined]))
    expect(fillTalk(p, full, setting, everywhere)).toBe(full)
    expect(labels(fillTalk(p, full, setting, eyes())).map((l) => l.pick.design)).toEqual(all.map((l) => l.pick.design))
  })
  it('one the person chose stays, even where the face is now', () => {
    const p = filmed('', TALKS.hands)
    const first = fillTalk(p, heardOf(p), settingFor(p), eyes())
    const [one] = labels(first)
    const own = { ...first, lines: first.lines.map((l) => (l === one ? { ...l, pick: { ...l.pick, design: 'label-foot.1', own: ['design' as const] } } : l)) }
    expect(labels(fillTalk(p, own, settingFor(p), eyes()))[0].pick.design).toBe('label-foot.1')
  })
  it('four places have four names, and all that are free are handed out', () => {
    expect(LABELS.map((l) => l.name)).toEqual(['Over the hair', 'Under the chin', 'Left', 'Right'])
    const p = filmed('', TALKS.hands)
    const all = heardOf(p)
    const i = all.lines.findIndex((l) => l.pick.gets === 'label')
    const room = labelRoom(p, all.lines[i], spansOf(p, all)[i], settingFor(p), [])
    expect(room.map((r) => r.design.split('.')[0])).toEqual(['label-top', 'label-foot', 'label-side', 'label-other'])
    // Small, and it has room under it: that is the first place then.
    const small = labelPlaces(() => [], [{ x: 500, y: 600, w: 100, h: 140 }], 1920)
    expect(small[0].design).toBe('label-foot.0')
  })
  it('one that opens the film begins with it, and not a frame before it', () => {
    const text = 'My camera was old that day. We went home. Everybody was kind.'
    for (const fps of [24, 30, 60]) {
      // The recording begins with its first word.
      const p = filmed('', text, { inPoint: Math.round(0.3 * fps) }, fps)
      const [first, ...rest] = hearLines(p, [], () => 'line').lines.map((l, i) => ({ ...l.pick, id: `l${i}` }))
      const got = builtTalk({ ...p, talk: { look: p.posters!.look, lines: [{ ...first, gets: 'label', getsOwn: true, big: { from: 1, count: 1 }, own: ['big'] }, ...rest] } })
      const own = got.clips.filter((c) => c.poster?.line === first.id)
      expect(own.some((c) => c.poster!.part === 'picture' && c.transitionIn)).toBe(true)
      expect(Math.min(...own.map((c) => c.start)), `${fps}`).toBe(0)
      expect(builtTalk(got).clips).toEqual(got.clips)
    }
  })
  it('a line that was a poster and is a label now has neither its design nor its picture', () => {
    const p = filmed()
    const first = fillTalk(p, heardOf(p), settingFor(p), eyes())
    const [one] = posters(first)
    const turned = { ...first, lines: first.lines.map((l) => (l === one ? { ...l, pick: { ...l.pick, gets: 'label' as const, getsOwn: true as const, own: ['design' as const] } } : l)) }
    const now = fillTalk(p, turned, settingFor(p), eyes()).lines.find((l) => l.pick.id === one.pick.id)!
    expect(now.pick.design).toMatch(/^label-/)
    expect((now.pick.pictures ?? []).some((q) => 'asset' in q)).toBe(false)
    const back = { ...first, lines: first.lines.map((l) => (l.pick.id === one.pick.id ? { ...l, pick: { ...now.pick, gets: 'poster' as const } } : l)) }
    expect(fillTalk(p, back, settingFor(p), eyes()).lines.find((l) => l.pick.id === one.pick.id)!.pick.design).not.toMatch(/^label-/)
  })
})

it('a comma of the transcriber stands at the end of nothing that is shown, and stays in the line', () => {
  let commas = 0
  for (const text of Object.values(TALKS)) {
    const p = builtTalk(filmed('', text))
    for (const line of new Set(p.clips.flatMap((c) => (c.poster ? [c.poster.line] : [])))) {
      const own = p.clips.filter((c) => c.poster?.line === line && c.text)
      const last = own.find((c) => c.poster!.part === 'tail') ?? own.find((c) => c.poster!.part === 'big')!
      for (const c of [last, own.find((one) => one.poster!.part === 'big')!]) expect(c.text!.content).not.toMatch(/[,;:]$/)
    }
    commas += hearLines(p, p.talk!.lines, () => 'x').lines.filter((l) => l.pick.gets !== 'nothing' && (/,$/.test(l.text) || /,$/.test(wordsOf(l.text)[l.pick.big!.from + l.pick.big!.count - 1]))).length
  }
  expect(commas).toBeGreaterThan(3)
  // One that somebody typed is theirs, and stands as they typed it, whichever of the two was asked for first.
  const typed = { ...talkSetting(filmed()), spoken: false }
  const shown = (setting: PosterSetting): string => {
    const got = placeRow('We had 40 guests,', { id: 'a', big: { from: 3, count: 1 } }, setting, 'wall.0')
    return got.ok ? got.poster.parts.flatMap((part) => (part.part === 'big' ? [part.text!.content] : [])).join() : got.why
  }
  expect([{ ...typed, spoken: true }, typed].map(shown)).toEqual(['guests', 'guests,'])
  // The same in another look: what is laid and what is compared with it are one.
  const p = builtTalk(filmed())
  const setting = talkSetting(p)
  const to = { ...setting.look, letters: 'typed' as const }
  const view = talkView(p, p.talk!, p.talk!.lines.map((pick) => ({ text: '', pick })))
  const got = dressPosters(view, to, setting, new Map(dressPrints(view, to, setting).map((want) => [want.key, { path: `/p/${want.key.length}.png`, width: 9, height: 9, size: 1 }])))!
  expect(got.project.clips.filter((c) => c.poster?.part === 'big' && /,$/.test(c.text!.content))).toEqual([])
})

it('a line no design holds has none, and what it gets stays as it was chosen', () => {
  const p = filmed('', `I came home. It was ${'unbelievable'.repeat(6)} that day. And then we went home.`)
  const heard = heardOf(p)
  const long = heard.lines.reduce((a, b) => (b.text.length > a.text.length ? b : a))
  const as = (own: boolean): TalkHeard => ({ ...heard, lines: heard.lines.map((l) => ({ ...l, pick: { ...l.pick, gets: 'poster' as const, ...(own && l === long ? { getsOwn: true as const } : {}) } })) })
  for (const own of [false, true]) {
    const { gets, design } = fillTalk(p, as(own), settingFor(p), eyes()).lines.find((l) => l.pick.id === long.pick.id)!.pick
    expect([gets, design]).toEqual(['poster', undefined])
  }
})
