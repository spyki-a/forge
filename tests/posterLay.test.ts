import { describe, expect, it } from 'vitest'
import { early } from '@shared/posters/arrange'
import { laidFrom, NOTHING_CHANGED, planPosters, readyRows, STAYS } from '@shared/posters/build'
import { readInputs } from '@shared/posters/inputs'
import { LAYOUTS } from '@shared/posters/layouts'
import { clearPosters, layPosters, NOT_PRINTED, posterCount, standsWhole } from '@shared/posters/lay'
import { STILL, stepAt, textAnimationById } from '@shared/render/textAnimation'
import { closeGap, gapAt, removeMany } from '@shared/edit/recipes'
import { postersFollow } from '@shared/posters/follow'
import { MOST_POSTERS } from '@shared/posters/pick'
import { spansByLength } from '@shared/posters/times'
import type { PosterPick } from '@shared/posters/types'
import { linesOf } from '@shared/posters/words'
import { convertFrameRate, FRAME_RATES } from '@shared/project/frameRate'
import { isClipKey } from '@shared/project/sanitize'
import { addTrack, clipEnd, emptyProject, MAX_TRACKS, PROP_SOUND_LANE_NAME, PROP_SOUND_RULE, trackCount, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { settingOf, SQUARE, TALL, WIDE } from './fixtures/posters'
import { build, clip, filled, IDS, laid, LINES, newId, of, part, photo, project, rowsOf, WORDS } from './fixtures/posters/laid'

/*
 * Posters laid on a timeline, and laid again after the lines, the photos or
 * the clips themselves were changed (build.ts, arrange.ts, lay.ts). What the
 * person did by hand stays: that is what most of this is about.
 */
const plan = (p: Project, again?: ReadonlySet<string>): ReturnType<typeof planPosters> => {
  const ready = { ...p, posters: { ...p.posters!, lines: filled(p) } }
  return planPosters(ready, rowsOf(ready), { again })
}
/** The lines as they are now, each with the pick it had; a new one gets a new id. */
const retyped = (p: Project, words: string[], ids: (string | null)[]): Project => ({
  ...p,
  posters: { ...p.posters!, words: words.join('\n'), lines: ids.map((id) => p.posters!.lines.find((pick) => pick.id === id) ?? { id: id ?? newId('line') }) }
})
/** Where a poster begins: its cut. */
const cutOf = (p: Project, line: string): number => Math.min(...of(p, line).filter((c) => !c.transitionIn).map((c) => c.start), part(p, line, 'ground').start + (part(p, line, 'ground').transitionIn ? early(p.settings.fps) : 0))
const height = (p: Project, c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
const without = <T extends object>(value: T, ...keys: (keyof T)[]): Partial<T> => Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k as keyof T))) as Partial<T>

/** A point about a part's own middle, turned with it. */
const carriedAt = (x: number, y: number, turn: number): [number, number] => {
  const a = (turn * Math.PI) / 180
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
}

/** What must be true of posters whatever was done to them. */
function sound(p: Project): string[] {
  const wrong: string[] = []
  const track = new Map(p.tracks.map((t, i) => [t.id, { ...t, i }]))
  if (new Set(p.clips.map((c) => c.id)).size !== p.clips.length) wrong.push('two clips with one id')
  if (new Set(p.assets.map((a) => a.id)).size !== p.assets.length) wrong.push('two assets with one id')
  if (new Set(p.tracks.map((t) => t.id)).size !== p.tracks.length || p.tracks.length > MAX_TRACKS) wrong.push('the tracks')
  for (const c of p.clips) {
    if (track.get(c.trackId)?.kind !== (c.id.startsWith('song') ? 'audio' : 'video')) wrong.push(`${c.id} is on no track of its kind`)
    if (!p.assets.some((a) => a.id === c.assetId)) wrong.push(`${c.id} shows an asset that is not there`)
    if (c.start < 0 || c.duration < 1 || !Number.isInteger(c.start) || !Number.isInteger(c.duration)) wrong.push(`${c.id} ${c.start} for ${c.duration}`)
    if (c.poster && !isClipKey(c.id)) wrong.push(`${c.id} is no id`)
  }
  for (const t of p.tracks) {
    const own = p.clips.filter((c) => c.trackId === t.id).sort((a, b) => a.start - b.start)
    for (let i = 1; i < own.length; i++) {
      const lap = clipEnd(own[i - 1]) - own[i].start
      // A clip that slides in may lie over the one before it, for as long as it slides.
      if (lap > (own[i].transitionIn ? own[i].transitionIn!.durationFrames : 0)) wrong.push(`${own[i].id} lies ${lap} frames over ${own[i - 1].id}`)
    }
  }
  // Nothing that was drawn or printed for a poster stays behind without its clip.
  const used = new Set([...p.clips.map((c) => c.assetId), ...p.assets.flatMap((a) => (a.cutout ? [a.cutout.of] : []))])
  for (const a of p.assets) if ((a.library || a.path === '') && !used.has(a.id)) wrong.push(`${a.name} is left behind`)
  return wrong
}
/** The posters stand one after the other in the order of their lines, with no frame between and no poster under another's ground. */
function inStep(p: Project): string[] {
  const wrong: string[] = []
  const lines = p.posters!.lines.map((pick) => pick.id).filter((id) => of(p, id).length > 0)
  lines.forEach((line, i) => {
    const next = lines[i + 1]
    if (!next) return
    const [cut, end] = [cutOf(p, next), Math.max(...of(p, line).filter((c) => c.poster!.part !== 'ground').map(clipEnd))]
    if (end !== cut) wrong.push(`${line} ends at ${end} and ${next} begins at ${cut}`)
    const [ground, over] = [part(p, line, 'ground'), part(p, next, 'ground')]
    if (over.transitionIn && clipEnd(ground) < over.start + over.transitionIn.durationFrames) wrong.push(`${next} slides over nothing`)
    if (over.transitionIn && height(p, over) < height(p, ground)) wrong.push(`${next} slides under ${line}`)
    if (!over.transitionIn && clipEnd(ground) > cut) wrong.push(`${line}'s ground lies on ${next}`)
  })
  return wrong
}

describe('the first Build', () => {
  it('lays a poster for every line, at the start of an empty timeline, and nobody writes into the project handed in', () => {
    for (const canvas of [TALL, SQUARE, WIDE]) {
      const got = build(project(WORDS, { canvas }))
      expect(got.note).toBe('6 posters placed, as ordinary clips.')
      expect([posterCount(got.project), cutOf(got.project, 'l0')]).toEqual([6, 0])
      expect([...sound(got.project), ...inStep(got.project)]).toEqual([])
      expect(got.solidClipIds.length + got.textClipIds.length).toBe(got.project.clips.filter((c) => c.solid || c.text).length)
    }
    expect(build(project('Stop')).note).toBe('1 poster placed, as ordinary clips.')
  })

  it('goes after the video that is there, on free tracks and never over a clip, and says so', () => {
    const film = [clip('film-1', 'v1', 0, 200), clip('film-2', 'v2', 90, 160), clip('song-1', 'a1', 0, 4000)]
    const got = build(project(WORDS, { clips: film }))
    expect(got.note).toBe('6 posters placed after your video, as ordinary clips.')
    expect(cutOf(got.project, 'l0')).toBe(250)
    expect(got.project.clips.slice(0, 3)).toEqual(film)
    expect([...sound(got.project), ...inStep(got.project)]).toEqual([])
    // the two tracks that were there are used first
    expect(part(got.project, 'l0', 'ground').trackId).toBe('v1')
  })

  it('lays the parts back to front, each on a track above the last', () => {
    const p = laid(project(WORDS))
    const height = (c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
    for (const row of rowsOf(p)) {
      const clips = of(p, row.pick.id)
      expect(clips.map((c) => c.poster!.part)).toEqual(row.poster.parts.map((x) => x.part))
      for (let i = 1; i < clips.length; i++) expect(height(clips[i])).toBeGreaterThan(height(clips[i - 1]))
    }
  })

  it('moves as in the film: grounds and shapes slide over the old ground, the picture and the small words come with them, the big word a moment later', () => {
    for (const [fps, early, slide] of [[30, 1, 7], [24, 1, 6], [60, 2, 14]]) {
      const p = laid(project(WORDS, { fps }))
      const spans = spansByLength(LINES.map((line) => ({ line })), fps)
      LINES.forEach((_, i) => {
        const [clips, cut, end] = [of(p, `l${i}`), spans[i].start, spans[i].start + spans[i].duration]
        const ground = clips[0]
        const whole = rowsOf(p)[i].poster.parts[0].comes === 'cut'
        if (i === 0 || whole) expect([ground.start, ground.transitionIn]).toEqual([cut, undefined])
        else expect([ground.start, ground.transitionIn]).toEqual([cut - early, { id: expect.stringMatching(/^slide-/), durationFrames: slide, anchored: true }])
        for (const c of clips.slice(1)) {
          expect(clipEnd(c), `${c.poster!.part} of line ${i}`).toBe(end)
          const first = rowsOf(p)[i].poster.parts[clips.indexOf(c)].when === 'first'
          // on the poster's first frame, all but the big words and what follows them
          if (first) expect(c.start).toBe(i === 0 || whole ? cut : cut - early)
          else expect(c.start).toBeGreaterThan(cut)
          if (c.text) expect(c.text.animationId).toBe(first ? undefined : c.poster!.part === 'big' ? 'zoom-out' : 'rise')
        }
      })
      // every third one from below
      expect(part(p, 'l2', 'ground').transitionIn!.id).toBe('slide-up')
      expect(part(p, 'l1', 'ground').transitionIn!.id).toBe('slide-left')
    }
  })

  it('a picture hung from the top comes from above, one on its foot from below, and a poster that cannot slide cuts in whole', () => {
    const one = (design: string, asset: string, canvas = TALL): Clip[] => {
      const p = project('The light was perfect\nShe said yes', { canvas })
      p.posters!.lines = [{ id: 'l0' }, { id: 'l1', design, pictures: [{ asset }], own: ['design', 'pictures'] }]
      return of(laid(p), 'l1')
    }
    const picture = (clips: Clip[]): string | undefined => clips.find((c) => c.poster!.part === 'picture')!.transitionIn?.id
    expect(picture(one('over.0', 'hung'))).toBe('slide-down')
    expect(picture(one('disc.0', 'bust'))).toBe('slide-up')
    expect(one('over.0', 'hung', WIDE).map((c) => c.transitionIn)).toEqual(one('over.0', 'hung', WIDE).map(() => undefined))
  })

  it('nothing of the next poster lies over the last one before its cut, but a corner of a few', () => {
    const over: string[] = []
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const { id } of LAYOUTS) {
        for (const nth of [1, 2]) {
          const lines = ['Stop scrolling', 'She said yes', 'No monthly fee', '40 weddings this year', '50% off till Sunday', 'Weddings end. Photos stay.', 'Is your first cut too long?']
          const pick = { id: `l${nth}`, design: `${id}.0`, pictures: [], own: ['design', 'pictures'] } satisfies PosterPick
          const pictures = [[], [{ prop: 'gift' }], [{ asset: 'bust' }], [{ asset: 'bust' }, { asset: 'hung' }, { asset: 'couple' }]]
          const fits = lines.flatMap((line) => pictures.map((own) => ({ line, pick: { ...pick, pictures: own } }))).find(({ line, pick }) => readyRows([line], [pick], settingOf(['bust', 'hung', 'couple'], canvas)).problem === null)
          if (!fits) continue
          const p = project([...lines.slice(0, nth), fits.line].join('\n'), { canvas })
          const q = laid({ ...p, posters: { ...p.posters!, lines: [...p.posters!.lines.slice(0, nth), fits.pick] } })
          const { poster } = rowsOf(q)[nth]
          of(q, pick.id).forEach(({ transitionIn }, i) => {
            const { box, turn, comes } = poster.parts[i]
            if (!transitionIn || comes !== 'sheet') return
            // the corner of it that is nearest the side it comes from
            const at = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => carriedAt(x * box.w / 2, y * box.h / 2, turn))
            const reach = transitionIn.id === 'slide-up' ? -(box.y + box.h / 2 + Math.min(...at.map(([, y]) => y))) / canvas.height : -(box.x + box.w / 2 + Math.min(...at.map(([x]) => x))) / canvas.width
            if (reach > 0.02) over.push(`${canvas.width}x${canvas.height} ${id}`)
            expect(reach, `${id} ${canvas.width}x${canvas.height}`).toBeLessThan(0.19)
          })
        }
      }
    }
    expect([...new Set(over)].sort()).toEqual(['1080x1080 burst', '1080x1080 cross', '1080x1080 strip', '1920x1080 cross', '1920x1080 strip'])
  })

  it('what comes with a picture is one piece with it on every frame, or its straight edge is seen', () => {
    const ways = new Set<string>()
    const designs = LAYOUTS.filter((l) => l.pictures === 1 && !l.own).map((l) => `${l.id}.0`)
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const asset of ['bust', 'hung']) {
        const picks = designs.map((design, i): PosterPick => ({ id: `l${i + 1}`, design, pictures: [{ asset }], own: ['design', 'pictures'] })).filter((pick) => readyRows(['She said yes'], [pick], settingOf(['bust', 'hung'], canvas)).problem === null)
        const p = project(['Stop scrolling', ...picks.map(() => 'She said yes')].join('\n'), { canvas })
        const q = laid({ ...p, posters: { ...p.posters!, lines: [{ id: 'l0' }, ...picks] } })
        expect(inStep(q)).toEqual([])
        for (const { pick, poster } of rowsOf(q).slice(1)) {
          const clips = of(q, pick.id)
          const at = poster.parts.findIndex((x) => x.print)
          const { comes } = poster.parts[at]
          ways.add(comes)
          poster.parts.forEach((x, i) => {
            if (x.when === 'first' && x.comes === comes) expect([clips[i].start, clips[i].transitionIn], `${pick.design} ${x.part}`).toEqual([clips[at].start, clips[at].transitionIn])
          })
        }
      }
    }
    expect(['above', 'below', 'cut', 'sheet'].filter((way) => !ways.has(way))).toEqual([])
  })

  it('what is printed keeps what it was printed from, and a prop comes with its print', () => {
    const p = laid(project('She said yes\nWe opened our cafe in March', { photos: ['bust'] }))
    const prints = p.assets.filter((a) => a.cutout)
    expect(prints).toHaveLength(2)
    expect(prints.every((a) => a.library === true && a.size > 0)).toBe(true)
    expect(p.assets.find((a) => a.id === prints[0].cutout!.of)!.id).toBe('bust')
    expect(prints[0].cutout!.cut).toBe('subject')
    expect(p.assets.find((a) => a.id === prints[1].cutout!.of)).toMatchObject({ name: 'coffee cup', library: true })
    expect(prints[1]).toMatchObject({ name: 'coffee cup (printed dots)', cutout: { cut: 'clear' } })
    // a prop the project has already is not brought again
    const had = project('We opened our cafe in March', { photos: [] })
    had.assets.push({ ...photo('mine'), path: '/props/coffee cup.png', library: true })
    const again = laid(had)
    expect(again.assets.find((a) => a.cutout)!.cutout!.of).toBe('mine')
  })

  it('says why there is nothing to press', () => {
    const ready = (words: string, picks?: PosterPick[]): string | null => readyRows(linesOf(words), picks ?? linesOf(words).map((_, i) => ({ id: `l${i}` })), settingOf()).problem
    expect(ready('')).toBe('Write a line first.')
    expect(ready(Array.from({ length: MOST_POSTERS + 11 }, () => 'Stop').join('\n'))).toBe('That makes 41 posters. 30 is the most.')
    const long = 'when somebody asks me what I do for a living I never know which of my seven jobs they mean to hear about'
    expect(ready(`Stop\n${long}`, [{ id: 'a', design: 'wall.0', pictures: [] }, { id: 'b', pictures: [] }])).toBe('Line 2 is too long for one poster.')
    expect(ready('Stop\n...', [{ id: 'a', design: 'wall.0', pictures: [] }, { id: 'b' }])).toBe('Line 2 has no words in it.')
    const gone = readyRows(['Stop'], [{ id: 'a', design: 'night.0', pictures: [{ asset: 'x' }] }], settingOf([], TALL, { known: () => 'gone' }))
    expect(gone.problem).toBe('Line 1: its picture is missing.')
    const waits = readyRows(['Stop'], [{ id: 'a', design: 'night.0', pictures: [{ asset: 'x' }] }], settingOf([], TALL, { known: () => null }))
    expect(waits.problem).toBe('Line 1: its picture is not ready yet.')
    expect(waits.waits).toBe(true)
    // What is wrong with a line further down is said before that: Build waits for a picture, and for no line to get shorter.
    const both = readyRows(['Stop', 'one two three '.repeat(20)], [{ id: 'a', design: 'night.0', pictures: [{ asset: 'x' }] }, { id: 'b' }], settingOf([], TALL, { known: () => null }))
    expect([both.problem, 'waits' in both]).toEqual(['Line 2 is too long for one poster.', false])
  })

  it('a poster that stands as its line asks needs no picture; one that is made, or that was deleted since, does', () => {
    const p = laid({ ...project('She said yes\nWe cried'), posters: { ...project('She said yes\nWe cried').posters!, lines: ['l1', 'l2'].map((id) => ({ id, pictures: [{ asset: 'bust' }], own: ['pictures'] })) } })
    const ready = (known: 'gone' | null, again?: ReadonlySet<string>): ReturnType<typeof readyRows> =>
      readyRows(linesOf(p.posters!.words), p.posters!.lines, settingOf([], TALL, { known: () => known }), undefined, { project: p, again })
    for (const known of ['gone', null] as const) {
      const { rows, problem } = ready(known)
      expect([problem, rows.map((row) => row.poster)]).toEqual([null, [null, null]])
      expect(planPosters(p, rows)).toMatchObject({ rows: ['keep', 'keep'], problem: NOTHING_CHANGED })
      expect(planPosters({ ...p, clips: p.clips.filter((c) => c.poster?.line === 'l1') }, rows).problem).toBe(NOTHING_CHANGED)
      expect(planPosters({ ...p, clips: [] }, rows).problem).toBe('Line 1: its picture is missing.')
    }
    expect(ready('gone', new Set(['l2'])).problem).toBe('Line 2: its picture is missing.')
    expect(ready(null, new Set(['l2']))).toMatchObject({ problem: 'Line 2: its picture is not ready yet.', waits: true })
  })

  it('without all of its prints nothing is laid', () => {
    const p = project('She said yes')
    p.posters!.lines = filled(p)
    const got = layPosters(p, rowsOf(p), { prints: new Map(), props: new Map() })
    expect([got.project, got.done, got.note]).toEqual([p, false, NOT_PRINTED])
  })

  it('no room for its tracks is said before the press; a locked, a hidden or the Director\'s track is not used', () => {
    let p = project(WORDS)
    for (let i = 0; i < 5; i++) p = addTrack(p, 'audio')
    const needs = Math.max(...rowsOf({ ...p, posters: { ...p.posters!, lines: filled(p) } }).map((r) => r.poster.parts.length))
    expect(needs).toBeGreaterThan(5)
    expect(plan(p).problem).toBe(`There is no room for the posters: the timeline already has 9 tracks and they need ${needs - 2} more. Remove a track, or start a new project.`)
    // The tracks of the props' sounds take no room from them.
    const heard = { ...p, tracks: p.tracks.map((t) => (t.kind === 'audio' ? { ...t, name: PROP_SOUND_LANE_NAME } : t)) }
    expect([trackCount(p), trackCount(heard)]).toEqual([9, 2])
    expect(plan(heard).problem).toBeNull()
    expect(build(p)).toMatchObject({ done: false, project: { clips: [] } })
    const barred = (more: object): string => part(laid({ ...project(WORDS), tracks: emptyProject().tracks.map((t) => (t.id === 'v1' ? { ...t, ...more } : t)) }), 'l0', 'ground').trackId
    expect(barred({})).toBe('v1')
    for (const more of [{ locked: true }, { hidden: true }, { director: true }]) expect(barred(more), Object.keys(more)[0]).toBe('v2')
  })
})

describe('Build again', () => {
  /** Hand work of every kind: a word moved, a colour changed, a part deleted, a picture turned. */
  const worked = (p: Project): Project => ({
    ...p,
    assets: p.assets.filter((a) => a.id !== part(p, 'l4', 'lead').assetId),
    clips: p.clips
      .filter((c) => c !== part(p, 'l4', 'lead'))
      .map((c) =>
        c === part(p, 'l1', 'big') ? { ...c, transform: { ...c.transform, x: 0.2 } }
          : c === part(p, 'l2', 'ground') ? { ...c, solid: { ...c.solid!, color: '#00ff00' } }
            : c === part(p, 'l5', 'big') ? { ...c, text: { ...c.text!, content: 'SHORT' } } : c)
  })
  const first = (): Project => worked(laid(project(WORDS)))

  it('with nothing changed there is nothing to press', () => {
    const p = first()
    expect(plan(p)).toMatchObject({ rows: IDS.map(() => 'keep'), problem: NOTHING_CHANGED })
    expect(build(p).project.clips).toBe(p.clips)
  })

  it('a changed line is made again and says so; every other poster\'s clips are the very same', () => {
    const p = first()
    // as long to read, so nothing after it moves
    const words = LINES.map((line, i) => (i === 2 ? 'She said nay' : line))
    const next = retyped(p, words, IDS)
    expect(plan(next).notes).toEqual(['Line 3 is made again. The other posters stay as you left them.'])
    const q = laid(next)
    for (const id of IDS) if (id !== 'l2') expect(of(q, id).every((c, i) => c === of(p, id)[i]), id).toBe(true)
    expect(part(q, 'l2', 'big').text!.content.toLowerCase()).toContain('nay')
    expect([...sound(q), ...inStep(q)]).toEqual([])
  })

  it('a line put in at the top, one deleted, one more photo: every other poster keeps its clips, moved as one', () => {
    const p = first()
    const cases: [string, Project, string][] = [
      ['put in at the top', retyped(p, ['Nobody waits for slow', ...LINES], [null, ...IDS]), 'Line 1 gets a poster.'],
      ['put in the middle', retyped(p, [...LINES.slice(0, 3), 'Nobody waits for slow', ...LINES.slice(3)], [...IDS.slice(0, 3), null, ...IDS.slice(3)]), 'Line 4 gets a poster.'],
      ['put in at the end', retyped(p, [...LINES, 'Nobody waits for slow'], [...IDS, null]), 'Line 7 gets a poster.'],
      ['deleted', retyped(p, LINES.filter((_, i) => i !== 1), IDS.filter((id) => id !== 'l1')), 'A line is gone, so its poster goes too.']
    ]
    for (const [what, next, note] of cases) {
      expect(plan(next).notes, what).toEqual([note, STAYS])
      const q = laid(next)
      for (const id of IDS) {
        if (what === 'deleted' && id === 'l1') continue
        const [was, now] = [of(p, id), of(q, id)]
        const by = now[0].start - was[0].start + (Boolean(was[0].transitionIn) === Boolean(now[0].transitionIn) ? 0 : now[0].transitionIn ? 1 : -1)
        // Only the ground runs on or not, where another poster stands after it now, and only what slid in over a poster that is gone begins on its cut.
        const ends: (keyof Clip)[] = ['start', 'duration', 'transitionIn']
        expect(now.map((c) => without(c, ...ends)), `${what}: ${id}`).toEqual(was.map((c) => without(c, ...ends)))
        for (const [i, c] of now.entries()) if (c.poster!.part !== 'ground' && !was[i].transitionIn) expect([c.start - was[i].start, c.duration], `${what}: ${id}`).toEqual([by, was[i].duration])
        if (by === 0 && what !== 'put in at the end') expect(now.slice(1).every((c, i) => c === was[i + 1]), `${what}: ${id}`).toBe(true)
      }
      expect([...sound(q), ...inStep(q)], what).toEqual([])
    }
    const more = { ...p, assets: [...p.assets, photo('selfie')] }
    expect(plan(more).problem).toBe(NOTHING_CHANGED)
  })

  it('a poster deleted by hand stays away, until its line is another, or it is asked for', () => {
    const p = first()
    const less = { ...p, clips: p.clips.filter((c) => c.poster!.line !== 'l3'), assets: p.assets.filter((a) => !of(p, 'l3').some((c) => c.assetId === a.id)) }
    expect(plan(less)).toMatchObject({ rows: ['keep', 'keep', 'keep', 'away', 'keep', 'keep'], problem: NOTHING_CHANGED, notes: ['Line 4 has no poster: it was deleted on the timeline.'] })
    const words = LINES.map((line, i) => (i === 0 ? 'The light was awful' : line))
    const q = laid(retyped(less, words, IDS))
    expect([posterCount(q), of(q, 'l3')]).toEqual([5, []])
    // the picture 3dit suggests for it meanwhile is no reason either
    const meanwhile = (own: PosterPick['own']): string => {
      const lines = q.posters!.lines.map((pick) => (pick.id === 'l3' ? { ...pick, design: 'wall.0', pictures: [], ...(own ? { own } : {}) } : pick))
      return plan({ ...q, posters: { ...q.posters!, lines } }).rows[3]
    }
    expect(q.posters!.lines[3].design).not.toBe('wall.0')
    expect([meanwhile(undefined), meanwhile(['design', 'pictures'])]).toEqual(['away', 'make'])
    expect(plan(retyped(less, LINES.map((line, i) => (i === 3 ? 'We shot 41 weddings last year' : line)), IDS)).rows[3]).toBe('make')
    expect(posterCount(laid(less, { again: new Set(['l3']) }))).toBe(6)
    // with not one left there is no hand work to keep, and a press makes them all
    expect(posterCount(laid({ ...p, clips: [] }))).toBe(6)
  })

  it('Make this poster again makes that one, though its line is the same', () => {
    const p = first()
    const q = laid(p, { again: new Set(['l5']) })
    expect(part(q, 'l5', 'big').text!.content).not.toBe('SHORT')
    for (const id of IDS.slice(0, 5)) expect(of(q, id).every((c, i) => c === of(p, id)[i]), id).toBe(true)
  })

  it('another time for a poster moves nothing in it: what ended with it ends with it, and the rest keeps its place', () => {
    const p = first()
    const timed = (seconds: number): Project => ({ ...p, posters: { ...p.posters!, lines: p.posters!.lines.map((pick) => (pick.id === 'l1' ? { ...pick, seconds, own: ['seconds'] } : pick)) } })
    expect(plan(timed(4)).notes).toEqual(['Line 2 gets its new time.', STAYS])
    for (const seconds of [1, 1.5, 4, 10]) {
      const q = laid(timed(seconds))
      expect(cutOf(q, 'l2') - cutOf(q, 'l1'), `${seconds} s`).toBe(seconds * 30)
      expect(part(q, 'l1', 'big').transform.x).toBe(0.2)
      expect(of(q, 'l1').map((c) => without(c, 'duration', 'start', 'poster'))).toEqual(of(p, 'l1').map((c) => without(c, 'duration', 'start', 'poster')))
      expect(of(q, 'l0').every((c, i) => c === of(p, 'l0')[i])).toBe(true)
      expect([...sound(q), ...inStep(q)], `${seconds} s`).toEqual([])
      expect(plan(q).problem).toBe(NOTHING_CHANGED)
    }
  })

  it('lines that change places take their posters with them, hand work and all', () => {
    const p = first()
    const order = [3, 0, 1, 2, 5, 4]
    const q = laid(retyped(p, order.map((i) => LINES[i]), order.map((i) => IDS[i])))
    expect([...IDS].sort((a, b) => cutOf(q, a) - cutOf(q, b))).toEqual(order.map((i) => IDS[i]))
    for (const id of IDS) expect(of(q, id).map((c) => c.id), id).toEqual(of(p, id).map((c) => c.id))
    expect([...sound(q), ...inStep(q)]).toEqual([])
  })

  it('what the person put with a poster goes where the poster goes: a sound on its cut, the video after them; a song under all of them stays', () => {
    const p = first()
    const cut = cutOf(p, 'l3')
    const end = Math.max(...p.clips.map(clipEnd))
    const mine: Project = { ...p, clips: [...p.clips, clip('song-whoosh', 'a1', cut - 1, 20), clip('song-bed', 'a2', 0, 5000), clip('film-after', 'v1', end + 30, 100)] }
    const next = retyped(mine, ['Nobody waits for slow', ...LINES], [null, ...IDS])
    const q = laid(next)
    const by = cutOf(q, 'l3') - cut
    expect(by).toBeGreaterThan(0)
    const at = (id: string): number => q.clips.find((c) => c.id === id)!.start
    expect([at('song-whoosh'), at('song-bed'), at('film-after')]).toEqual([cut - 1 + by, 0, end + 30 + by])
    // and on a locked track nothing of theirs moves
    const locked = laid({ ...next, tracks: next.tracks.map((t) => (t.id === 'a1' ? { ...t, locked: true } : t)) })
    expect(locked.clips.find((c) => c.id === 'song-whoosh')!.start).toBe(cut - 1)
  })

  it('a prop\'s sound is left where it is, for it goes with its prop; and it is in the way of nobody\'s clip beside it', () => {
    const p = first()
    // which clip of the poster shows it is no matter here
    const prop = part(p, 'l3', 'big')
    const [cut, next] = [cutOf(p, 'l3'), cutOf(p, 'l4')]
    /** The sound of a prop, on a track of the person's: they dragged it there. */
    const heard = (id: string, of: string, start: number, duration: number): Clip => clip(id, 'a1', start, duration, { forGraphic: of, generatedBy: { rule: PROP_SOUND_RULE, reason: '' } })
    const mine: Project = { ...p, clips: [...p.clips, heard('song-prop', prop.id, cut - 1, 20), clip('song-whoosh', 'a1', next, 20)] }
    const at = (q: Project, id: string): number => q.clips.find((c) => c.id === id)!.start
    for (const [words, ids] of [[['Nobody waits for slow', ...LINES], [null, ...IDS]], [LINES.slice(1), IDS.slice(1)]] as const) {
      const q = laid(retyped(mine, [...words], [...ids]))
      const by = cutOf(q, 'l4') - next
      expect(by).not.toBe(0)
      expect([at(q, prop.id) - prop.start, at(q, 'song-prop'), at(q, 'song-whoosh') - next]).toEqual([by, cut - 1, by])
    }
    // Its own line goes up in the list: that poster is lifted out and put in again, and the rest stands where it did.
    const order = [0, 3, 1, 2, 4, 5]
    expect(at(laid(retyped(mine, order.map((i) => LINES[i]), order.map((i) => IDS[i]))), 'song-whoosh')).toBe(next)
    // One that stays with its prop is in the way as any clip is: nothing of theirs is laid over it.
    const long = { ...mine, clips: mine.clips.map((c) => (c.id === 'song-prop' ? { ...c, forGraphic: part(p, 'l1', 'big').id, duration: next - cut } : c)) }
    const q = laid(retyped(long, LINES.filter((_, i) => i !== 3), IDS.filter((_, i) => i !== 3)))
    expect([at(q, 'song-prop'), at(q, 'song-whoosh')]).toEqual([cut - 1, next])
  })

  it('the sound of a graphic goes where its graphic goes, and stays where it stays', () => {
    const p = first()
    const next = cutOf(p, 'l4')
    /** A chart, and a tick of it 12 frames in. */
    const chart = (start: number): Project => ({ ...p, clips: [...p.clips, clip('film-chart', 'v1', start, 60), clip('song-tick', 'a1', start + 12, 10, { forGraphic: 'film-chart', generatedBy: { rule: 'graphics', reason: '' } })] })
    const at = (q: Project, id: string): number => q.clips.find((c) => c.id === id)!.start
    for (const [words, ids] of [[['Nobody waits for slow', ...LINES], [null, ...IDS]], [LINES.slice(1), IDS.slice(1)]] as const) {
      // One line more at the top, or one less. A chart that begins after that poster goes, and its tick with it.
      const q = laid(retyped(chart(next + 4), [...words], [...ids]))
      expect(at(q, 'film-chart')).not.toBe(next + 4)
      expect(at(q, 'song-tick') - at(q, 'film-chart')).toBe(12)
    }
    // It lies over the cut between two posters, and its tick is after it: with the second made longer both stay, and so with it shorter.
    const over = chart(next - 6)
    for (const seconds of [8, 1]) {
      const list = { ...over.posters!, lines: over.posters!.lines.map((pick) => (pick.id === 'l3' ? { ...pick, seconds } : pick)) }
      const q = laid({ ...over, posters: list })
      expect(cutOf(q, 'l4')).not.toBe(next)
      expect([at(q, 'film-chart'), at(q, 'song-tick')]).toEqual([next - 6, next + 6])
    }
    // On a track that is locked it stays, whatever its graphic does.
    const locked = chart(next + 4)
    const q = laid(retyped({ ...locked, tracks: locked.tracks.map((t) => (t.id === 'a1' ? { ...t, locked: true } : t)) }, ['Nobody waits for slow', ...LINES], [null, ...IDS]))
    expect([at(q, 'film-chart') !== next + 4, at(q, 'song-tick')]).toEqual([true, next + 16])
  })

  it('no clip is ever shorter than a frame: a part that was moved to end before its poster begins keeps its length when the line before goes', () => {
    const p = addTrack(laid(project(WORDS, { clips: [clip('film-1', 'v1', 0, 200)] })), 'video')
    const free = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id
    const sliding = of(p, 'l1').filter((c) => c.poster!.part !== 'ground' && c.transitionIn)
    expect(sliding.length).toBeGreaterThan(1)
    for (const moved of sliding) {
      const start = cutOf(p, 'l1') - moved.duration - 8
      const q = laid(retyped({ ...p, clips: p.clips.map((c) => (c === moved ? { ...c, start, trackId: free } : c)) }, LINES.slice(1), IDS.slice(1)))
      const by = cutOf(p, 'l1') - 200
      expect(q.clips.find((c) => c.id === moved.id)).toEqual({ ...without(moved, 'transitionIn'), start: start - by, trackId: free })
      expect(q.clips.filter((c) => c.duration < 1)).toEqual([])
    }
    // Whatever a project was saved with: one with no length at all makes ffmpeg give up the film.
    const none = { ...p, clips: p.clips.map((c) => (c === part(p, 'l4', 'big') ? { ...c, duration: -18 } : c)) }
    expect(laid(retyped(none, LINES.slice(1), IDS.slice(1))).clips.filter((c) => c.duration < 1)).toEqual([])
  })

  it('a part that was moved to begin before its poster begins there still, whole, when the line before goes; one that only slid in begins with it', () => {
    const p = addTrack(laid(project(WORDS, { clips: [clip('film-1', 'v1', 0, 200)] })), 'video')
    const free = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id
    const [cut, by] = [cutOf(p, 'l1'), cutOf(p, 'l1') - 200]
    const sliding = of(p, 'l1').filter((c) => c.poster!.part !== 'ground' && c.transitionIn && c.duration > 40)
    expect(sliding.length).toBeGreaterThan(1)
    for (const moved of sliding) {
      const q = laid(retyped({ ...p, clips: p.clips.map((c) => (c === moved ? { ...c, start: cut - 30, trackId: free } : c)) }, LINES.slice(1), IDS.slice(1)))
      expect(q.clips.find((c) => c.id === moved.id)).toEqual({ ...without(moved, 'transitionIn'), start: cut - 30 - by, trackId: free })
      for (const other of sliding) if (other !== moved && other.start === cut - early(30)) expect(q.clips.find((c) => c.id === other.id)).toMatchObject({ start: cut - by, duration: other.duration - early(30) })
    }
  })

  it('a poster whose ground was deleted, the rest closed up over it, is made again whole and in its place; and one that stays gets its time', () => {
    const p = laid(project(WORDS))
    const [was, next] = [cutOf(p, 'l1'), cutOf(p, 'l2')]
    // The one after it begins where its words do now.
    const gone = removeMany(p, [part(p, 'l1', 'ground').id])
    const closed = postersFollow(gone, closeGap(gone, gapAt(gone, part(p, 'l1', 'ground').trackId, was + 30)!))
    expect(part(closed, 'l2', 'ground').start).toBeLessThanOrEqual(was + 6)
    expect(of(closed, 'l1')).toEqual(of(gone, 'l1'))
    const chosen = (pick: Partial<PosterPick>): Project => laid({ ...closed, posters: { ...closed.posters!, lines: closed.posters!.lines.map((l) => (l.id === 'l1' ? { ...l, ...pick } : l)) } })
    const q = chosen({ pictures: [{ prop: 'umbrella' }], design: undefined, own: ['pictures'] })
    expect([cutOf(q, 'l1'), Math.max(...of(q, 'l1').filter((c) => c.poster!.part !== 'ground').map(clipEnd)), part(q, 'l2', 'ground').start]).toEqual([was, next, part(p, 'l2', 'ground').start])
    expect(of(q, 'l1').every((c) => c.duration >= 20)).toBe(true)
    const r = chosen({ seconds: 5, own: ['seconds'] })
    expect([Math.max(...of(r, 'l1').map(clipEnd)), part(r, 'l2', 'ground').start]).toEqual([was + 150, was + 150])
    expect(of(r, 'l1').map((c) => c.id)).toEqual(of(closed, 'l1').map((c) => c.id))
  })

  it('a clip of the person\'s right after them is in nobody\'s way: every ground stays on the track of the talk, whatever is changed', () => {
    const talk = clip('film-talk', 'v1', 0, 200)
    const p = laid(project(WORDS, { clips: [talk] }))
    const end = Math.max(...p.clips.map(clipEnd))
    const change: [string, (p: Project, at: number) => Project][] = [
      ['a letter', (q, at) => retyped(q, LINES.map((line, i) => (i === at ? `${line}!` : line)), IDS)],
      ['a line more', (q, at) => retyped(q, LINES.toSpliced(at + 1, 0, 'Nobody waits for slow'), IDS.toSpliced(at + 1, 0, null as unknown as string))],
      ['a line less', (q, at) => retyped(q, LINES.toSpliced(at, 1), IDS.toSpliced(at, 1))],
      ['a time', (q, at) => ({ ...q, posters: { ...q.posters!, lines: q.posters!.lines.map((pick, i) => (i === at ? { ...pick, seconds: 2, own: ['seconds'] as const } : pick)) } } as Project)]
    ]
    // A ground the person cut short, and put a clip of theirs behind, is in its way no more than it was.
    const short = { ...p, clips: [...p.clips.map((c) => (c === part(p, 'l5', 'ground') ? { ...c, duration: c.duration - 30 } : c)), clip('film-next', 'v1', end - 30, 200)] }
    expect(part(laid(retyped(short, LINES.map((line, i) => (i === 0 ? `${line}!` : line)), IDS)), 'l5', 'ground').trackId).toBe('v1')
    // Right after them, and with less between than the next ground would have run on for.
    for (const gap of [0, 3]) for (const [what, how] of change) for (const [at] of LINES.entries()) {
      const q = laid(how({ ...p, clips: [...p.clips, clip('film-next', 'v1', end + gap, 200)] }, at))
      const grounds = q.clips.filter((c) => c.poster?.part === 'ground')
      const say = `${what}, line ${at + 1}, ${gap} frames`
      expect(new Set(grounds.map((c) => c.trackId)), say).toEqual(new Set(['v1']))
      expect(q.clips.find((c) => c.id === 'film-next')!.start - Math.max(...grounds.map(clipEnd)), say).toBe(gap)
      expect([...sound(q), ...inStep(q)], say).toEqual([])
    }
  })

  it('a ground that was dragged away from its poster by hand stays there, and the words and the picture where they are, when another line is changed', () => {
    const p = laid(project(WORDS, { clips: [clip('film-talk', 'v1', 0, 200)] }))
    for (const [line, by] of [['l0', 40], ['l0', 1000], ['l1', 1000], ['l3', 1000], ['l3', -130], ['l5', 400]] as const) {
      const ground = part(p, line, 'ground')
      const moved = { ...p, clips: p.clips.map((c) => (c === ground ? { ...c, start: c.start + by } : c)) }
      const last = line === 'l5' ? 0 : 5
      const q = laid(retyped(moved, LINES.map((text, i) => (i === last ? `${text}!` : text)), IDS))
      const went = (c: Clip): number => clipEnd(q.clips.find((o) => o.id === c.id)!) - clipEnd(c)
      const say = `${line} by ${by}`
      // Those before the changed line went nowhere, and the last one, after it, as far as the others there.
      const shift = line === 'l5' ? cutOf(q, 'l4') - cutOf(p, 'l4') : 0
      for (const c of moved.clips) if (c.poster?.line === line) expect(went(c), `${say}: ${c.poster.part}`).toBe(shift)
      expect(q.clips.filter((c) => c.poster && c.duration < 10), say).toEqual([])
    }
    // Nor does it say where its poster ends: a new line after the last one begins with its last word gone.
    const off = { ...p, clips: p.clips.map((c) => (c === part(p, 'l5', 'ground') ? { ...c, start: c.start + 400 } : c)) }
    expect(cutOf(laid(retyped(off, [...LINES, 'Nobody waits for slow'], [...IDS, 'new'])), 'new')).toBe(clipEnd(part(p, 'l5', 'big')))
    // One of two parts alone says nothing of which was moved: the ground does, as ever.
    const pair = { ...p, clips: p.clips.filter((c) => c.poster?.line !== 'l2' || ['ground', 'big'].includes(c.poster.part)).map((c) => (c === part(p, 'l2', 'big') ? { ...c, start: c.start - 200 } : c)) }
    const q = laid(retyped(pair, LINES.map((text, i) => (i === 5 ? `${text}!` : text)), IDS))
    expect(of(q, 'l2')).toEqual(of(pair, 'l2'))
  })

  it('a poster made again goes round what the person has put there, and slides in over the one before it as it did', () => {
    // laid above two tracks that were not free then, and are now
    const busy = project(WORDS)
    const first = laid({ ...busy, tracks: busy.tracks.map((t) => (t.kind === 'video' ? { ...t, hidden: true } : t)) })
    const p = { ...first, tracks: first.tracks.map((t) => ({ ...t, hidden: false })) }
    const q = laid(retyped(p, LINES.map((line, i) => (i === 3 ? 'We shot 41 weddings last year' : line)), IDS))
    expect([part(p, 'l3', 'ground'), part(q, 'l3', 'ground')].map((c) => c.transitionIn?.id)).toEqual(['slide-left', 'slide-left'])
    expect([...sound(q), ...inStep(q)]).toEqual([])
    // a logo over three posters, where some of their parts were
    const [from, to] = [cutOf(p, 'l2'), cutOf(p, 'l5')]
    for (const name of ['shape', 'big'] as const) {
      const { trackId } = part(p, 'l2', name) ?? part(p, 'l2', 'picture')
      const away = p.clips.filter((c) => c.trackId === trackId && ['l2', 'l3', 'l4'].includes(c.poster!.line))
      const assets = p.assets.filter((asset) => !away.some((c) => c.assetId === asset.id))
      const r = laid({ ...p, assets, clips: [...p.clips.filter((c) => !away.includes(c)), clip('film-logo', trackId, from + 5, to - from - 10)] }, { again: new Set(['l2', 'l3', 'l4']) })
      expect(r.clips.filter((c) => c.trackId === trackId && c.start < to - 5 && clipEnd(c) > from + 5).map((c) => c.id)).toEqual(['film-logo'])
      expect([...sound(r), ...inStep(r)]).toEqual([])
    }
  })

  it('a sticker of the person\'s never comes to lie on one track with a poster at once, whatever happens to the lines', () => {
    const lines = ['She said yes', 'We shot 40 weddings last year', 'Stop scrolling', 'We opened our cafe in March', 'Our team never sleeps in December']
    let moved = 0
    for (const [at] of lines.entries()) {
      const p = laid(project(lines.join('\n')))
      const id = p.posters!.lines[at].id
      const from = Math.max(...of(p, id).map((c) => c.start)) + 2
      const to = Math.min(...of(p, id).filter((c) => c.poster!.part !== 'ground').map(clipEnd))
      const ids = p.posters!.lines.map((pick) => pick.id)
      for (const t of p.tracks.filter((track) => track.kind === 'video')) {
        const mine = clip('film-sticker', t.id, from, Math.min(30, to - from))
        if (p.clips.some((c) => c.trackId === t.id && c.start < clipEnd(mine) && clipEnd(c) > mine.start)) continue
        const q: Project = { ...p, clips: [...p.clips, mine] }
        const rest = <T,>(all: T[]): T[] => all.filter((_, i) => i !== at)
        for (const next of [retyped(q, rest(lines), rest(ids)), retyped(q, [...rest(lines), lines[at]], [...rest(ids), id]), retyped(q, lines.map((line, i) => (i === at ? 'Do not open the door today' : line)), ids), retyped(q, [...lines.slice(0, at), 'Nobody waits for slow', ...lines.slice(at)], [...ids.slice(0, at), null, ...ids.slice(at)])]) {
          const r = laid(next)
          expect([...sound(r), ...inStep(r)], `line ${at + 1}, ${t.name}`).toEqual([])
          // a poster that gave way is the same but for a track, and its parts lie as they lay
          for (const line of ids) {
            const [was, now] = [of(q, line), of(r, line)].map((all, k) => [...all].sort((a, b) => height([q, r][k], a) - height([q, r][k], b)))
            if (now.length === 0 || now.some((c) => !was.some((o) => o.id === c.id))) continue
            expect(now.map((c) => c.id)).toEqual(was.map((c) => c.id))
            if (now.some((c, i) => c.trackId !== was[i].trackId)) moved++
          }
        }
      }
    }
    expect(moved).toBeGreaterThan(0)
  })

  it('a clip of the person\'s that ends on the cut is in no poster\'s way: what slides in begins a frame before it', () => {
    const p = laid(project(WORDS))
    let tried = 0
    for (const c of p.clips.filter((one) => one.poster && one.transitionIn && one.poster.line !== 'l4')) {
      const line = c.poster!.line
      const mine = clip('film-sticker', c.trackId, cutOf(p, line) - 12, 12)
      if (p.clips.some((o) => o !== c && o.trackId === c.trackId && o.start < clipEnd(mine) && clipEnd(o) > mine.start)) continue
      tried++
      const q: Project = { ...p, clips: [...p.clips, mine] }
      const r = laid(retyped(q, LINES.map((words, i) => (i === 4 ? 'Do not open it yet' : words)), p.posters!.lines.map((pick) => pick.id)))
      expect(of(r, line).map((o) => o.trackId)).toEqual(of(q, line).map((o) => o.trackId))
    }
    expect(tried).toBeGreaterThan(0)
  })

  it('after another frame rate every poster that stays keeps its slides', () => {
    // An end that is rounded by itself may stand a frame beside its cut.
    for (const from of FRAME_RATES) {
      for (const to of FRAME_RATES) {
        const p = convertFrameRate(laid(project(WORDS, { fps: from })), to)
        const slides = (r: Project, of: string[]): string[] => r.clips.filter((c) => of.includes(c.poster!.line) && c.transitionIn).map((c) => c.id)
        expect(slides(p, IDS).length).toBeGreaterThan(9)
        for (const at of [1, 2, 3, 6]) {
          const q = laid(retyped(p, Object.assign([...LINES], { [at]: 'Nobody waits for slow' }), [...IDS, null].slice(0, Math.max(6, at + 1))))
          const others = IDS.filter((_, i) => i !== at)
          expect(slides(q, others), `${from} to ${to}, line ${at + 1}`).toEqual(slides(p, others))
          expect(q.tracks.length, `${from} to ${to}, line ${at + 1}`).toBe(p.tracks.length)
          expect(sound(q).filter((wrong) => wrong.includes('lies')), `${from} to ${to}, line ${at + 1}`).toEqual([])
        }
      }
    }
  })

  it('a word that was moved to begin before its poster does not come to lie over the one before that, on one track', () => {
    const lines = ['She said yes', 'Stop scrolling', 'We shot 40 weddings last year', 'We opened our cafe in March']
    let moved = 0
    for (const at of [2, 3]) {
      const p = laid(project(lines.join('\n')))
      const ids = p.posters!.lines.map((pick) => pick.id)
      for (const word of of(p, ids[at]).filter((c) => c.text)) {
        // As far back as there is room on its own track.
        const from = Math.max(0, ...p.clips.filter((c) => c.trackId === word.trackId && c.start < word.start).map(clipEnd))
        if (from > word.start - 12) continue
        const q: Project = { ...p, clips: p.clips.map((c) => (c === word ? { ...without(c, 'transitionIn'), start: from, duration: clipEnd(c) - from } as Clip : c)) }
        const rest = <T,>(all: T[]): T[] => all.filter((_, i) => i !== at - 1)
        const r = laid(retyped(q, rest(lines), rest(ids)))
        expect(sound(r), `${at} ${word.poster!.part}`).toEqual([])
        moved++
      }
    }
    expect(moved).toBeGreaterThan(0)
  })

  it('and one that ends a frame after it is: a poster that is made again goes round it', () => {
    const p = laid(project(WORDS))
    let tried = 0
    for (const line of IDS.slice(1)) {
      for (const t of p.tracks.filter((track) => track.kind === 'video')) {
        const cut = cutOf(p, line)
        const mine = clip('film-sticker', t.id, cut - 12, 13)
        const q: Project = { ...p, clips: [...p.clips.filter((c) => c.poster!.line !== line), mine] }
        if (q.clips.some((c) => c !== mine && c.trackId === t.id && c.start < clipEnd(mine) && clipEnd(c) > mine.start)) continue
        tried++
        const r = laid({ ...p, clips: [...p.clips, mine] }, { again: new Set([line]) })
        expect(of(r, line).filter((c) => c.trackId === t.id && c.start < clipEnd(mine)), `${line} ${t.name}`).toEqual([])
      }
    }
    expect(tried).toBeGreaterThan(0)
  })

  it('a logo that lies over the posters lies over the ones that are made again, and over a new one', () => {
    let more = 0
    for (const words of [WORDS, 'She said yes\nStop scrolling\nMy camera broke\nTaste it warm']) {
      const p = laid(project(words))
      const lines = linesOf(words)
      const ids = p.posters!.lines.map((pick) => pick.id)
      const [cut, end] = [cutOf(p, 'l1'), Math.max(...p.clips.map(clipEnd))]
      const top = addTrack(p, 'video', 'top')
      const track = top.tracks.filter((t) => t.kind === 'video').at(-1)!.id
      for (const logo of [clip('film-logo', track, 0, end), clip('film-logo', track, cut + 10, 40)]) {
        const q: Project = { ...top, clips: [...top.clips, logo] }
        const picks = (all: PosterPick[]): PosterPick[] => all.map((pick) => (pick.id === 'l1' ? { ...pick, pictures: [{ prop: 'camera' }], design: 'strip.0', own: ['design', 'pictures'] } : pick))
        const another = retyped(q, lines.map((line, i) => (i === 1 ? 'Do not open it yet' : line)), ids)
        for (const next of [{ ...another, posters: { ...another.posters!, lines: picks(another.posters!.lines) } }, retyped(q, [lines[0], 'We shot 1,999 weddings last year', ...lines.slice(1)], [ids[0], null, ...ids.slice(1)])]) {
          const r = laid(next)
          if (r.tracks.length > q.tracks.length) more++
          const mine = r.clips.find((c) => c.id === 'film-logo')!
          expect(r.clips.filter((c) => c.poster && c.start < clipEnd(mine) && clipEnd(c) > mine.start && height(r, c) > height(r, mine)).map((c) => c.poster!.part)).toEqual([])
          expect([...sound(r), ...inStep(r)]).toEqual([])
          // the tracks made for it are named and leave again with the posters
          expect(clearPosters(r).tracks.map((t) => t.id)).toEqual(q.tracks.filter((t) => !t.posters).map((t) => t.id))
        }
      }
    }
    expect(more).toBeGreaterThan(0)
  })

  it('a sticker on a poster\'s own top track stays on top too, but where the tracks would run out for it Build goes on', () => {
    const seen: string[] = []
    for (const words of [WORDS, 'She said yes\nStop scrolling\nMy camera broke\nTaste it warm']) {
      const p = laid(project(words))
      const word = of(p, 'l1').reduce((a, b) => (height(p, b) > height(p, a) ? b : a))
      // cut short by hand, and the sticker after it
      const sticker = clip('film-sticker', word.trackId, word.start + 10, 15)
      const q: Project = { ...p, clips: [...p.clips.map((c) => (c.id === word.id ? { ...c, duration: 10 } : c)), sticker] }
      const another = retyped(q, linesOf(words).map((line, i) => (i === 1 ? 'Do not open it yet' : line)), p.posters!.lines.map((pick) => pick.id))
      const r = laid({ ...another, posters: { ...another.posters!, lines: another.posters!.lines.map((pick) => (pick.id === 'l1' ? { ...pick, pictures: [{ prop: 'camera' }], design: 'strip.0', own: ['design', 'pictures'] } : pick)) } })
      expect([...sound(r), ...inStep(r)]).toEqual([])
      const mine = r.clips.find((c) => c.id === 'film-sticker')!
      const over = r.clips.some((c) => c.poster && c.start < clipEnd(mine) && clipEnd(c) > mine.start && height(r, c) > height(r, mine))
      seen.push(over ? 'under' : 'on top')
    }
    // the first needs all twelve tracks as it is
    expect(seen).toEqual(['under', 'on top'])
  })

  it('the first poster of a list whose first line is gone just begins', () => {
    const q = laid(retyped(first(), LINES.slice(1), IDS.slice(1)))
    expect(of(q, 'l1').map((c) => c.transitionIn)).toEqual(of(q, 'l1').map(() => undefined))
    expect(part(q, 'l1', 'ground').start).toBe(0)
  })

  it('in another shape every poster is made again, and that is said; the same shape in another size changes nothing', () => {
    const p = first()
    const wide = { ...p, settings: { ...p.settings, ...WIDE } }
    expect(plan(wide).notes).toEqual(['The video is 16:9 now, so every poster is made again. Undo brings these back.'])
    expect(inStep(laid(wide))).toEqual([])
    expect(plan({ ...p, settings: { ...p.settings, width: 2160, height: 3840 } }).problem).toBe(NOTHING_CHANGED)
  })

  it('posters on a locked track are not touched, and it says why', () => {
    const p = first()
    const next = retyped({ ...p, tracks: p.tracks.map((t) => (t.id === 'v1' ? { ...t, locked: true } : t)) }, LINES.slice(1), IDS.slice(1))
    expect(plan(next).problem).toBe('The posters are on a locked track. Unlock it first.')
    expect(build(next).project.clips).toBe(next.clips)
  })

  it('the picture of a poster that goes leaves with it, the person\'s photo stays, and so does a prop another poster shows', () => {
    const words = ['She said yes', 'We opened our cafe in March', 'Stop scrolling', 'I love this phone']
    const p = laid(project(words.join('\n'), { photos: ['bust'] }))
    expect(sound(p)).toEqual([])
    const q = laid(retyped(p, words.slice(2), ['l2', 'l3']))
    expect(sound(q)).toEqual([])
    expect(q.assets.some((a) => a.id === 'bust')).toBe(true)
    expect(q.assets.some((a) => a.name.startsWith('coffee cup'))).toBe(false)
    expect(q.assets.filter((a) => a.library).length).toBeLessThan(p.assets.filter((a) => a.library).length)
  })

  it('remembers what each line was laid from', () => {
    const p = laid(project(WORDS))
    for (const pick of p.posters!.lines) {
      expect(pick.built).toBe(of(p, pick.id)[0].poster!.of)
      expect(readInputs(pick.built)).toMatchObject({ line: LINES[Number(pick.id.slice(1))], pick: { design: pick.design, pictures: pick.pictures }, shape: 0.563 })
    }
    for (const text of ['', '[]', '{', '["a",null,null,null,null]', 'null']) expect(readInputs(text)).toBeNull()
    expect(laidFrom(p).size).toBe(6)
  })
})

it('300 lists edited over and over, by hand and in the box: nothing lies over anything, and all is in step', () => {
  let seed = 7
  const random = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
  const MORE = ['Nobody waits for slow', 'Stop scrolling', 'I love this camera', 'to photograph the first look', 'No monthly fee', 'Good light is free. Good timing is not.', 'Now go.', 'Your whole shop on one screen']
  for (let list = 0; list < 300; list++) {
    const count = 1 + random(5)
    let words = Array.from({ length: count }, () => [...LINES, ...MORE][random(14)])
    let ids: string[] = words.map((_, i) => `l${i}`)
    let p = laid(project(words.join('\n'), { fps: [24, 30, 60][random(3)], canvas: [TALL, SQUARE, WIDE][random(3)], photos: ['bust', 'hung', 'couple'].slice(random(4)), clips: random(2) ? [clip('film-1', 'v1', 0, 100)] : [] }))
    const told: string[] = []
    for (let step = 0; step < 4; step++) {
      const at = random(words.length)
      const how = random(6)
      if (how === 0) {
        const id = newId('line')
        words = [...words.slice(0, at), MORE[random(MORE.length)], ...words.slice(at)]
        ids = [...ids.slice(0, at), id, ...ids.slice(at)]
      } else if (how === 1 && words.length > 1) [words, ids] = [words.filter((_, i) => i !== at), ids.filter((_, i) => i !== at)]
      else if (how === 2) words = words.map((line, i) => (i === at ? MORE[random(MORE.length)] : line))
      else if (how === 3) {
        const to = random(words.length)
        const move = <T,>(all: T[]): T[] => {
          const rest = all.filter((_, i) => i !== at)
          return [...rest.slice(0, to), all[at], ...rest.slice(to)]
        }
        ;[words, ids] = [move(words), move(ids)]
      } else if (how === 4) p = { ...p, posters: { ...p.posters!, lines: p.posters!.lines.map((pick) => (pick.id === ids[at] ? { ...pick, seconds: 1 + random(5), own: ['seconds'] } : pick)) } }
      else {
        // a sticker of the person's, wherever there is room for it
        const mine = clip(newId('film'), p.tracks[random(p.tracks.filter((t) => t.kind === 'video').length)].id, random(400), 10 + random(80))
        if (!p.clips.some((c) => c.trackId === mine.trackId && c.start < clipEnd(mine) && clipEnd(c) > mine.start)) p = { ...p, clips: [...p.clips, mine] }
      }
      told.push(`${how}@${at}`)
      p = retyped(p, words, ids)
      const got = build(p)
      if (!got.done) expect(got.note).toBe(NOTHING_CHANGED)
      p = got.project
      expect([...sound(p), ...inStep(p)], `list ${list}: ${told.join(' ')}`).toEqual([])
      expect(plan(p).problem, `list ${list}: ${told.join(' ')}`).toBe(NOTHING_CHANGED)
    }
  }
})

describe('Clear', () => {
  it('takes the posters, what was drawn for them and their tracks, and leaves the lines and all that was there', () => {
    const film = [clip('film-1', 'v1', 0, 200)]
    const p = project(WORDS, { clips: film })
    const q = clearPosters(laid(p))
    expect([q.clips, q.assets, q.tracks]).toEqual([p.clips, p.assets, p.tracks])
    expect(q.posters!.words).toBe(WORDS)
    expect(q.posters!.lines.every((pick) => pick.design && !('built' in pick))).toBe(true)
    expect(clearPosters(q)).toBe(q)
    expect(clearPosters(p)).toBe(p)
    expect(posterCount(laid(q))).toBe(6)
  })

  it('takes what was printed for a picture that was deleted by hand, and the prop it was made from', () => {
    const p = laid(project(WORDS, { photos: ['bust'] }))
    const lies = (name: string): MediaAsset => ({ ...photo(name), path: `/3dit/app_props/${name}.png`, library: true })
    const prints = p.assets.filter((a) => a.cutout)
    const props = p.assets.filter((a) => prints.some((q) => q.cutout!.of === a.id) && a.library).map((a) => a.id)
    expect(props.length).toBeGreaterThan(0)
    // as they are on a real computer; and beside them a prop the person has on the timeline, and a sound of the Library's
    const real = { ...p, assets: [...p.assets.map((a) => (props.includes(a.id) ? { ...lies('camera'), id: a.id } : a)), lies('rings'), { ...photo('whoosh'), kind: 'audio' as const, library: true as const }], clips: [...p.clips.filter((c) => c.poster?.part !== 'picture'), clip('mine', 'v1', 9000, 30, { assetId: 'rings' })] }
    const q = clearPosters(real)
    expect(q.assets.map((a) => a.id)).toEqual(['bust', 'film', 'rings', 'whoosh'])
  })

  it('a track the person has put something on stays', () => {
    const p = laid(project(WORDS))
    const track = p.tracks.find((t) => t.posters)!.id
    const q = clearPosters({ ...p, clips: [...p.clips, clip('film-mine', track, 5000, 20)] })
    expect(q.tracks.filter((t) => t.posters).map((t) => t.id)).toEqual([track])
    expect(q.clips.map((c) => c.id)).toEqual(['film-mine'])
  })
})

it('a poster stands whole once each of its clips has come in, and one that ends before that at its last frame', () => {
  const clip = (start: number, duration: number, more: object): Clip => ({ start, duration, ...more }) as Clip
  const ground = clip(10, 60, { transitionIn: { type: 'slide-left', durationFrames: 12 } })
  expect(standsWhole([ground, clip(12, 58, {})], 30)).toBe(22)
  const word = clip(20, 50, { text: { content: 'March', animationId: 'zoom-out' } })
  const whole = standsWhole([ground, word], 30)
  expect(whole).toBeGreaterThan(22)
  expect(stepAt(textAnimationById('zoom-out')!, whole - 20, 30, 0, 1)).toEqual(STILL)
  expect(standsWhole([{ ...ground, duration: 15 }, { ...word, duration: 5 }], 30)).toBe(24)
})
