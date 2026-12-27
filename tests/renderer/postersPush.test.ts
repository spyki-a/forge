import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clipEnd, isPropSound, isPropSoundLane, MAX_TRACKS, trackCount, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { PosterPart } from '@shared/posters/types'
import { fadesWithNeighbours } from '@shared/render/audioFade'
import { catalog, FACES, openProject, photoAt, playMain, stubPage } from './postersMain'

/*
 * Posters after a talk, in the real store: what the person does to the talk,
 * to clips of their own beside the posters, and to the posters by hand; and a
 * poster copied and pasted. The rule itself is tests/posterFollow.test.ts's.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
const { inOneStep, useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { CLEAR_WAITS_MS } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const p = (): Project => s().project
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const at = (id: string, of = p()): Clip => of.clips.find((c) => c.id === id)!
const lines = (): string[] => s().posterList().lines.map((pick) => pick.id)
const of = (line: string): Clip[] => p().clips.filter((c) => c.poster?.line === line)
const part = (line: string, name: PosterPart['part']): Clip => of(line).find((c) => c.poster!.part === name)!
const sounds = (): Clip[] => p().clips.filter(isPropSound)
const height = (project: Project, c: Clip): number => project.tracks.findIndex((t) => t.id === c.trackId)

const film: MediaAsset = { ...photoAt('talk'), id: 'talk', name: 'talk.mp4', path: '/films/talk.mp4', kind: 'video', durationFrames: 300, hasAudio: true, fps: 30 }
const shot = (id: string, trackId: string, start: number, duration: number, inPoint = 0): Clip => ({
  id, assetId: 'talk', trackId, start, duration, inPoint, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
})
const build = async (): Promise<void> => {
  const done = s().buildPosters()
  await rest()
  await done
}
const PROPS = ['camera', 'coffee cup', 'umbrella', 'dog']
const WORDS = ['The camera never lies', 'We drank coffee till noon', 'He forgot his umbrella', 'The dog ate the cake']
const type = (words: string[]): void => {
  s().typePosterWords(words.join('\n'))
  s().settlePosters(true)
}
/** A letter more in this line, and Build. */
const mend = async (at: number): Promise<void> => {
  type(WORDS.map((line, i) => (i === at ? `${line}!` : line)))
  await build()
}
/** A talk of ten seconds, to its file's end, and four posters after it, each with a prop and its sound. */
const open = async (clips: Clip[] = [shot('talk', 'v1', 0, 300)], words = WORDS): Promise<void> => {
  const project = { ...openProject(), assets: [film], clips }
  useEditor.setState({ ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16' })
  s().refreshPosters(true)
  s().typePosterWords(words.join('\n'))
  s().settlePosters(true)
  for (const [i, line] of lines().entries()) s().setPosterPictures(line, [{ prop: PROPS[i] }])
  await rest()
  await build()
  expect(sounds()).toHaveLength(words.length)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  stubPage(playMain())
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
})
afterEach(async () => {
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** How far each poster went with all of its parts and its prop's sound, in the order of the lines. */
const went = (before: Project): (number | number[])[] =>
  lines().map((line) => {
    const own = of(line)
    const by = [...new Set([...own, ...sounds().filter((c) => own.some((o) => o.id === c.forGraphic))].map((c) => c.start - at(c.id, before).start))]
    return by.length === 1 ? by[0] : by
  })
/** One undo step, which is taken back and done again by value. */
const inOneUndo = (press: () => void): Project => {
  const [before, steps] = [p(), s().past.length]
  press()
  const after = p()
  expect(s().past.length).toBe(steps + 1)
  s().undo()
  expect(p()).toEqual(before)
  s().redo()
  expect(p()).toEqual(after)
  return before
}

describe('what is done to the talk before the posters', () => {
  const ground = (i: number): string => part(lines()[i], 'ground').id
  it.each<[string, () => void, number[]]>([
    ['Speed, faster', () => s().setClipSpeed('talk', 2), [-150, -150, -150, -150]],
    ['Speed, slower', () => s().setClipSpeed('talk', 0.5), [300, 300, 300, 300]],
    ['a transition into the first poster', () => s().setTransition(ground(0), 'dissolve', 15), [-15, -15, -15, -15]],
    ['Crossfade with the clip before', () => s().crossfadeWithPrevious(ground(0)), [-15, -15, -15, -15]]
  ])('%s: words, pictures and sounds go with their grounds', async (_, press, by) => {
    await open()
    expect(went(inOneUndo(press))).toEqual(by)
  })

  it('Cut gives the time back, a pause goes by Ripple delete, and a gap by Delete and by Ripple delete', async () => {
    await open([shot('t1', 'v1', 0, 100), shot('t2', 'v1', 100, 60, 100), shot('t3', 'v1', 160, 70, 160), shot('t4', 'v1', 260, 40, 260)])
    const all = (by: number): number[] => lines().map(() => by)
    s().setTransition(ground(0), 'dissolve', 15)
    expect(went(inOneUndo(() => s().clearTransition(ground(0))))).toEqual(all(15))
    expect(went(inOneUndo(() => (s().select('t2'), s().rippleDeleteSelection())))).toEqual(all(-60))
    expect(went(inOneUndo(() => (s().selectGapAt('v1', 180), s().deleteSelection())))).toEqual(all(-30))
    s().removeClip('t3')
    expect(went(inOneUndo(() => (s().selectGapAt('v1', 120), s().rippleDeleteSelection())))).toEqual(all(-70))
    expect([clipEnd(at('t4')), part(lines()[0], 'ground').start]).toEqual([140, 140])
  })

  it('a slider that is drawn past a sticker of the person’s and back is one step, and leaves no track and nothing out of its place', async () => {
    await open()
    const word = part(lines()[3], 'lead')
    s().update((q) => ({ ...q, clips: [...q.clips.filter((c) => c.id === word.id || c.trackId !== word.trackId), shot('sticker', word.trackId, word.start - 100, 30)] }))
    const [before, steps, key] = [p(), s().past.length, {}]
    const draw = (speed: number): void => inOneStep(key, () => s().setClipSpeed('talk', speed))
    draw(1.5)
    expect(at(word.id).trackId).not.toBe(word.trackId)
    expect(went(before)).toEqual([-100, -100, -100, -100])
    draw(3)
    draw(1)
    expect([p().tracks, p().clips.map((c) => [c.id, c.start, c.duration, c.trackId])]).toEqual([before.tracks, before.clips.map((c) => [c.id, c.start, c.duration, c.trackId])])
    expect(s().past.length).toBe(steps + 1)
  })
})

describe('posters whose grounds are not all on the track of the talk', () => {
  /** A talk in three pieces: the second is the pause. */
  const TALK = [shot('t1', 'v1', 0, 100), shot('t2', 'v1', 100, 60, 100), shot('t3', 'v1', 160, 140, 160)]
  const cutPause = (): void => (s().select('t2'), s().rippleDeleteSelection())
  /** No two posters at once but for the frames of a slide. */
  const apart = (): boolean => {
    const spans = lines().map((line) => of(line).filter((c) => c.poster!.part !== 'ground')).map((own) => [Math.min(...own.map((c) => c.start)), Math.max(...own.map(clipEnd))])
    return spans.every(([start], i) => i === 0 || spans[i - 1][1] - start <= 2)
  }

  it('a second talk right after them, one line mended, a pause cut out of the first: they go up with it, all of them', async () => {
    for (const at of [0, 1, 2, 3]) {
      await open(TALK)
      s().addAssetToTimeline('talk', 'v1')
      await mend(at)
      const second = p().clips.find((c) => c.assetId === 'talk' && c.start > 300)!
      expect(second.start).toBe(Math.max(...of(lines()[3]).map(clipEnd)))
      expect(went(inOneUndo(cutPause)), `line ${at + 1}`).toEqual([-60, -60, -60, -60])
      expect(lines().map((line) => part(line, 'ground').trackId)).toEqual(lines().map(() => 'v1'))
      expect(clipEnd(part(lines()[3], 'ground'))).toBeLessThanOrEqual(p().clips.find((c) => c.id === second.id)!.start)
    }
  })

  it('a dissolve from the talk into the first one, that line mended: laid above the talk now, it goes with the others', async () => {
    await open(TALK)
    s().setTransition(part(lines()[0], 'ground').id, 'dissolve', 15)
    await mend(0)
    expect(part(lines()[0], 'ground').trackId).not.toBe('v1')
    expect(went(inOneUndo(cutPause))).toEqual([-60, -60, -60, -60])
    expect(apart()).toBe(true)
  })

  it('the ground of one deleted, or dragged to the end of the film: its words go with the others, and stay when the others do', async () => {
    for (const how of [(id: string) => s().removeClip(id), (id: string) => s().moveClip(id, 2000)]) for (const at of [0, 1, 3]) {
      await open([...TALK, shot('broll', 'v2', 20, 90)])
      const ground = part(lines()[at], 'ground').id
      how(ground)
      const before = p()
      const words = (): number[] => lines().map((line) => part(line, 'big').start - part2(before, line).start)
      const part2 = (q: Project, line: string): Clip => q.clips.find((c) => c.poster?.line === line && c.poster.part === 'big')!
      s().select('broll')
      s().rippleDeleteSelection()
      expect(words()).toEqual([0, 0, 0, 0])
      cutPause()
      expect(words()).toEqual([-60, -60, -60, -60])
    }
  })

  it('Ripple delete of a ground alone takes it and closes nothing: no poster comes over its words', async () => {
    for (const at of [0, 1, 2, 3]) {
      await open()
      s().select(part(lines()[at], 'ground').id)
      const before = inOneUndo(() => s().rippleDeleteSelection())
      expect(p().clips).toEqual(before.clips.filter((c) => c.poster?.line !== lines()[at] || c.poster.part !== 'ground'))
      expect(apart()).toBe(true)
    }
    // The whole of one: what comes after it closes up, as it always did.
    s().undo()
    const gone = lines()[1]
    const second = part(gone, 'ground')
    s().selectMany(of(gone).map((c) => c.id))
    const before = inOneUndo(() => s().rippleDeleteSelection())
    expect(of(gone)).toEqual([])
    expect(part(lines()[2], 'ground').start).toBe(second.start)
    expect([went(before)[2], went(before)[3]].map((by) => Array.isArray(by))).toEqual([false, false])
  })

  it('the ground of one dragged away by hand, another line given a time, and Build: its words are where they were', async () => {
    for (const at of [0, 1]) {
      await open()
      const ground = part(lines()[at], 'ground')
      s().moveClip(ground.id, ground.start + 400)
      const before = p()
      s().setPosterSeconds(lines()[3], 2)
      await build()
      expect(went(before).slice(0, 2).map((by) => (Array.isArray(by) ? by : [by]).every((one) => Math.abs(one) <= 1))).toEqual([true, true])
      expect(p().clips.filter((c) => c.poster && c.duration < 12)).toEqual([])
    }
  })
})

describe('a clip of the person’s that comes to lie on a part', () => {
  it('slowed down until it runs into one: the part goes to another track, and its own sound is not faded out under it', async () => {
    await open([shot('talk', 'v1', 0, 300), shot('broll', 'v2', 240, 50)])
    const before = inOneUndo(() => s().setClipSpeed('broll', 0.5))
    const own = at('broll')
    expect([own.start, own.duration]).toEqual([240, 100])
    const lane = p().clips.filter((c) => c.trackId === own.trackId).sort((a, b) => a.start - b.start)
    const next = lane[lane.indexOf(own) + 1]
    expect(next.start).toBeGreaterThanOrEqual(clipEnd(own))
    expect(fadesWithNeighbours(own, null, next)).toEqual(fadesWithNeighbours(own, null, null))
    expect(went(before)).toEqual([0, 0, 0, 0])
  })
})

it('the speed slider wears nothing off a word that was moved ahead of its poster', async () => {
  await open([shot('talk', 'v1', 0, 60)])
  const word = part(lines()[0], 'lead')
  s().moveClip(word.id, word.start - 20)
  const [before, key] = [p(), {}]
  const draw = (...speeds: number[]): void => speeds.forEach((speed) => inOneStep(key, () => s().setClipSpeed('talk', speed)))
  draw(1.5, 2, 3, 3.5, 4, 5)
  const there = at(word.id)
  s().undo()
  s().setClipSpeed('talk', 5)
  expect([there.start, there.duration]).toEqual([0, at(word.id).duration])
  expect(there.duration).toBeLessThan(word.duration)
  s().undo()
  draw(3, 5, 2, 1)
  expect(p().clips.map((c) => [c.id, c.start, c.duration])).toEqual(before.clips.map((c) => [c.id, c.start, c.duration]))
})

it('a gap that does not close makes no step, and it is said why', async () => {
  await open()
  const big = part(lines()[1], 'big')
  for (const press of [() => s().deleteSelection(), () => s().rippleDeleteSelection()]) {
    const [before, steps, dirty, said] = [p(), s().past.length, s().dirty, s().notices.length]
    s().selectGapAt(big.trackId, big.start - 2)
    expect(s().selectedGap).not.toBeNull()
    press()
    expect([p() === before, s().past.length, s().dirty, s().selectedGap]).toEqual([true, steps, dirty, null])
    expect(s().notices.slice(said).map((n) => [n.text, n.tone])).toEqual([['The parts of a poster stay with their poster. Drag one to move it by itself.', 'info']])
  }
  // With a clip of the person's behind them on that track there is something to close.
  s().update((q) => ({ ...q, clips: [...q.clips, shot('mine', big.trackId, 2000, 30)] }))
  const said = s().notices.length
  inOneUndo(() => (s().selectGapAt(big.trackId, big.start - 2), s().deleteSelection()))
  expect([at('mine').start < 2000, at(big.id).start, s().notices.length]).toEqual([true, big.start, said])
})

describe('what is moved by hand', () => {
  it('some words of two posters dragged or nudged together go exactly as far, and nothing else does', async () => {
    await open()
    const some = [part(lines()[1], 'big'), part(lines()[1], 'lead'), part(lines()[2], 'big')]
    const ids = some.map((c) => c.id)
    const moved = (before: Project): (number | string)[][] => p().clips.filter((c) => c !== at(c.id, before)).map((c) => [c.id, c.start - at(c.id, before).start]).sort()
    const drag = (): void => {
      s().begin()
      const origins = new Map(some.map((c) => [c.id, c.start]))
      for (const by of [4, 9, 6]) s().moveSelectionTo(origins, by)
      s().commit()
    }
    // A drag stops at the next clip on a track, and the words of the next poster begin where these end: those are taken off first.
    s().update((q) => ({ ...q, clips: q.clips.filter((c) => ids.includes(c.id) || !some.some((o) => o.trackId === c.trackId && c.start > o.start)) }))
    expect(moved(inOneUndo(drag))).toEqual(ids.map((id) => [id, 6]).sort())
    s().selectMany(ids)
    expect(moved(inOneUndo(() => s().nudgeSelection(3)))).toEqual(ids.map((id) => [id, 3]).sort())
    // And they keep that distance when their posters go.
    const before = p()
    s().setClipSpeed('talk', 2)
    expect(ids.map((id) => at(id).start - at(id, before).start)).toEqual([-150, -150, -150])
  })
})

it('a clip of the person’s before the posters, on the track of their pictures, ripple deleted: they stay whole', async () => {
  await open([shot('talk', 'v1', 0, 300), shot('own', 'v2', 0, 90), shot('after', 'v2', 2000, 30)])
  expect(p().clips.some((c) => c.poster && c.trackId === 'v2')).toBe(true)
  const before = inOneUndo(() => (s().select('own'), s().rippleDeleteSelection()))
  expect(went(before)).toEqual([0, 0, 0, 0])
  expect(at('after').start).toBe(1910)
})

it('every edit that pushes a track asks where the posters went, and none asks for it elsewhere', () => {
  const PUSHES = /\b(withClipSpeed|withClipRamp|closeGap|rippleDelete|addTransition|removeTransition|handTransition|clearHandTransition|crossfadeAt|freezeFrame)\b/g
  const src = resolve(__dirname, '../../src/renderer/src')
  const code = (file: string): string => readFileSync(join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*|import\b[^'"]*from '[^']+'/g, '')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('harness'))
  const sites = files.flatMap((file) => {
    const text = code(file)
    return [...text.matchAll(PUSHES)].map((m) => [m[1], [...text.slice(0, m.index).matchAll(/\b(\w+)\(\((?:p|project)?\) =>/g)].at(-1)?.[1]])
  })
  expect(sites.map(([name]) => name).sort()).toEqual(['clearHandTransition', 'closeGap', 'closeGap', 'crossfadeAt', 'handTransition', 'rippleDelete', 'withClipSpeed'])
  expect(new Set(sites.map(([, by]) => by))).toEqual(new Set(['push']))
  const store = code('store.ts')
  expect([...store.matchAll(/postersFollow\(/g)]).toHaveLength(1)
  expect(store.slice(store.indexOf('function push('), store.indexOf('function startedStep('))).toContain('postersFollow(')
})

describe('at random: a talk, its posters, and the person’s own clips over and before them', () => {
  /** A seeded chance (mulberry32). */
  const chances = (a: number) => (): number => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  /** Each part's distance from its ground, and each sound's from its prop. */
  const distances = (project: Project): Map<string, number> => {
    const start = new Map(project.clips.flatMap((c) => [[c.id, c.start] as const, ...(c.poster?.part === 'ground' ? [[c.poster.line, c.start] as const] : [])]))
    return new Map(project.clips.flatMap((c) => (c.poster && start.has(c.poster.line) ? [[c.id, c.start - start.get(c.poster.line)!]] : isPropSound(c) ? [[c.id, c.start - c.inPoint - start.get(c.forGraphic!)!]] : [])))
  }

  it.each([1, 2, 3, 4, 5, 6])('%i', async (seed) => {
    await open([shot('talk', 'v1', 0, 300)])
    const chance = chances(seed)
    const one = <T,>(all: readonly T[]): T => all[Math.floor(chance() * all.length)]
    const built = s().past.length
    let made = 0
    let full = 0
    for (let step = 0; step < 70; step++) {
      // A second half is named by the clock, which stands still here.
      await rest(5)
      const before = p()
      const talk = p().clips.filter((c) => c.assetId === 'talk' && c.trackId === 'v1')
      const own = p().clips.filter((c) => c.assetId === 'talk' && c.trackId !== 'v1')
      const grounds = p().clips.filter((c) => c.poster?.part === 'ground')
      const parts = p().clips.filter((c) => c.poster && c.poster.part !== 'ground')
      const video = p().tracks.filter((t) => t.kind === 'video')
      const n = chance()
      let hand: string[] | null = null
      if (n < 0.2) {
        // A piece shorter than a transition is wholly under it, and the next one with it.
        const [it, speed] = [one(talk), one([0.5, 0.8, 1, 1.5, 2])]
        if ((it.duration * (it.speed ?? 1)) / speed >= 30) s().setClipSpeed(it.id, speed)
      } else if (n < 0.3) {
        const it = one(talk)
        if (it.duration > 90) s().splitAt(it.start + 45, it.id)
      } else if (n < 0.38 && talk.length > 2) (s().select(one(talk).id), s().rippleDeleteSelection())
      else if (n < 0.46 && !grounds[0].fadeIn) s().setTransition(one(grounds).id, 'dissolve', 5 + Math.floor(chance() * 20))
      else if (n < 0.5) s().clearTransition(one(grounds).id)
      else if (n < 0.54 && !grounds[0].transitionIn) s().crossfadeWithPrevious(grounds[0].id)
      else if (n < 0.68) {
        // Over a poster, beside one, or before them all.
        const [track, start, duration] = [one(video.slice(1)).id, chance() < 0.4 ? 0 : one(parts).start + Math.floor(chance() * 30), 20 + Math.floor(chance() * 60)]
        if (!p().clips.some((c) => c.trackId === track && c.start < start + duration && clipEnd(c) > start)) s().update((q) => ({ ...q, clips: [...q.clips, shot(`own-${made++}`, track, start, duration)] }))
      } else if (n < 0.78 && own.length > 0) (s().select(one(own).id), s().rippleDeleteSelection())
      else if (n < 0.82 && own.length > 0) s().setClipSpeed(one(own).id, one([0.5, 2]))
      else if (n < 0.86) s().setTransition(one(parts).id, 'dissolve', 8)
      else if (n < 0.95) {
        hand = [...new Set([one(parts).id, one(parts).id, one(parts).id])]
        s().selectMany(hand)
        s().nudgeSelection(Math.round((chance() - 0.5) * 40))
      } else if (s().past.length > built) s().undo()

      const say = `seed ${seed}, step ${step}, ${n.toFixed(3)}`
      if (n >= 0.95) continue
      const after = p()
      expect(after.clips.filter((c) => !after.tracks.some((t) => t.id === c.trackId) || c.duration < 1 || c.start < 0), say).toEqual([])
      expect(trackCount(after), say).toBeLessThanOrEqual(MAX_TRACKS)
      if (hand) {
        // Each as far as the others, and nobody else.
        const by = new Set(hand.map((id) => at(id).start - at(id, before).start))
        expect(by.size, say).toBe(1)
        expect(after.clips.filter((c) => !hand!.includes(c.id) && !isPropSound(c) && c !== at(c.id, before)), say).toEqual([])
        continue
      }
      const [was, now] = [distances(before), distances(after)]
      const torn = [...now].filter(([id, by]) => was.has(id) && was.get(id) !== by && at(id).start > 0)
      // Only with the most tracks there can be may a part be left.
      if (trackCount(after) === MAX_TRACKS) full += torn.length
      else expect(torn, say).toEqual([])
      for (const line of new Set(parts.map((c) => c.poster!.line))) {
        const order = (project: Project): string[] => project.clips.filter((c) => c.poster?.line === line).sort((a, b) => height(project, a) - height(project, b)).map((c) => c.id)
        expect(order(after), say).toEqual(order(before))
      }
      // The posters one after the other as they were, and the talk before them.
      const starts = after.clips.filter((c) => c.poster?.part === 'ground').map((c) => c.start)
      expect(starts, say).toEqual([...starts].sort((a, b) => a - b))
      const end = Math.max(...after.clips.filter((c) => c.assetId === 'talk' && c.trackId === 'v1').map(clipEnd))
      expect([end - starts[0] <= 25, end - starts[0] >= 0], say).toEqual([true, true])
    }
    expect(full).toBeLessThan(20)
  })
})

describe('a paste where a track is gone', () => {
  const placed = (ids: readonly string[]): Clip[] => p().clips.filter((c) => !ids.includes(c.id))
  const trackOf = (c: Clip): string | undefined => p().tracks.find((t) => t.id === c.trackId)?.kind

  it('a prop’s sound that is cut, its track with it, lands where it is heard', async () => {
    await open([shot('talk', 'v1', 0, 300)], ['The camera never lies'])
    const [sound] = sounds()
    s().select(sound.id)
    s().cutSelection()
    expect(p().tracks.some(isPropSoundLane)).toBe(false)
    const ids = p().clips.map((c) => c.id)
    s().setPlayhead(30)
    await s().pasteClipboard()
    const [copy, ...others] = placed(ids)
    expect([others.length, copy.start, copy.assetId, trackOf(copy)]).toEqual([0, 30, sound.assetId, 'audio'])
  })

  it('a word of a poster copied, and pasted after Clear over the talk: it is over it', async () => {
    await open()
    const top = p().clips.filter((c) => c.text).sort((a, b) => height(p(), b) - height(p(), a))[0]
    s().select(top.id)
    s().copySelection()
    await rest(CLEAR_WAITS_MS + 100)
    s().clearPosters()
    expect(p().tracks.some((t) => t.id === top.trackId)).toBe(false)
    s().setPlayhead(60)
    await s().pasteClipboard()
    const [copy] = placed(['talk'])
    expect([copy.start, trackOf(copy)]).toEqual([60, 'video'])
    expect(height(p(), copy)).toBeGreaterThan(height(p(), at('talk')))
  })

  it('a whole poster copied, its line taken out, and pasted: every part on a track, in their order, in one step', async () => {
    await open([], ['The camera never lies', 'We drank coffee till noon'])
    const first = lines()[0]
    s().setPosterDesign(first, 'strip.0')
    await build()
    const whole = of(first).sort((a, b) => height(p(), a) - height(p(), b))
    s().selectMany(whole.map((c) => c.id))
    s().copySelection()
    s().typePosterWords('We drank coffee till noon')
    s().settlePosters(true)
    await build()
    const gone = whole.filter((c) => !p().tracks.some((t) => t.id === c.trackId))
    expect(gone.length).toBeGreaterThan(1)
    const ids = p().clips.map((c) => c.id)
    s().setPlayhead(400)
    const steps = s().past.length
    await s().pasteClipboard()
    expect(s().past.length).toBe(steps + 1)
    const copies = placed(ids).filter((c) => !isPropSound(c)).sort((a, b) => height(p(), a) - height(p(), b))
    const looks = (c: Clip): string => JSON.stringify([c.transform, c.text?.content, c.solid?.color, c.duration])
    expect(copies.map(looks)).toEqual(whole.map(looks))
    expect(copies.map(trackOf)).toEqual(whole.map(() => 'video'))
    expect(placed(ids).filter(isPropSound).map(trackOf)).toEqual(['audio'])
  })

  it('a whole poster copied and pasted over the talk stands as it stood, its ground under it and over the talk, with Clear between or not', async () => {
    for (const cleared of [true, false]) {
      await open()
      const whole = of(lines()[0]).sort((a, b) => height(p(), a) - height(p(), b))
      const from = Math.min(...whole.map((c) => c.start))
      s().selectMany(whole.map((c) => c.id))
      s().copySelection()
      if (cleared) {
        await rest(CLEAR_WAITS_MS + 100)
        s().clearPosters()
      }
      const [ids, end, others] = [p().clips.map((c) => c.id), Math.max(...p().clips.map(clipEnd)), p().clips]
      s().setPlayhead(60)
      await s().pasteClipboard()
      const copies = placed(ids).filter((c) => !isPropSound(c)).sort((a, b) => height(p(), a) - height(p(), b))
      expect(copies.map((c) => [c.start - 60, c.duration, c.solid?.color, c.text?.content])).toEqual(whole.map((c) => [c.start - from, c.duration, c.solid?.color, c.text?.content]))
      expect(new Set(copies.map((c) => c.trackId)).size).toBe(whole.length)
      expect(height(p(), copies[0])).toBeGreaterThan(height(p(), at('talk')))
      // Nothing was put behind the film, and nothing that was there moved.
      expect(Math.max(...p().clips.map(clipEnd))).toBe(end)
      expect(p().clips.filter((c) => ids.includes(c.id))).toEqual(others)
    }
  })

  it('what finds no track is said, in one line', async () => {
    await open([], ['The camera never lies'])
    const words = p().clips.filter((c) => c.text)
    s().selectMany(words.map((c) => c.id))
    s().copySelection()
    await rest(CLEAR_WAITS_MS + 100)
    s().clearPosters()
    while (trackCount(p()) < MAX_TRACKS) s().addTrack('video')
    const video = p().tracks.filter((t) => t.kind === 'video')
    s().update((q) => ({ ...q, assets: [film], clips: video.map((t) => shot(`on-${t.id}`, t.id, 0, 200)) }))
    const [before, notices] = [p(), s().notices.length]
    const lost = words.filter((c) => !video.some((t) => t.id === c.trackId)).length
    expect(lost).toBeGreaterThan(0)
    s().select(before.clips[0].id)
    await s().pasteClipboard()
    expect(s().notices.slice(notices).map((n) => n.text)).toEqual([expect.stringMatching(new RegExp(`^${lost} clips? (was|were) not pasted: no track is free there`))])
    expect(p().clips.every((c) => p().tracks.some((t) => t.id === c.trackId))).toBe(true)
  })
})
