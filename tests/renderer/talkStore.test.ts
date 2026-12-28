import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveStyle } from '@shared/captions/style'
import { captionsTold } from '@shared/captions/timeline'
import { correctWord } from '@shared/edit/splitVocals'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { talkBehind } from '@shared/posters/talkFollow'
import { wordsHeard } from '@shared/posters/heard'
import { talkClips } from '@shared/posters/talk'
import type { Gets, TalkPick } from '@shared/posters/types'
import { wordsOf } from '@shared/posters/words'
import { clipEnd, isPropSound, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { heard, lipsOff, SAID, takeOut } from '../fixtures/posters/talk'
import type { TalkRow } from '../../src/renderer/src/talk'
import type { PlayedPictures } from './talkPictures'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * "My video", the store's half (src/renderer/src/talk.ts) in the real store:
 * from no video to posters on the timeline, stopped at every stage, undone,
 * heard again, and taken off. Main is played (postersMain.ts), and so is what
 * is known of the pictures (talkPictures.ts).
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
const played = vi.hoisted(() => ({ pictures: null as unknown }))
vi.mock('../../src/renderer/src/posterPictures', async (original) => {
  const { playPictures } = await import('./talkPictures')
  played.pictures = playPictures()
  return { ...(await original<typeof import('../../src/renderer/src/posterPictures')>()), createPictures: () => played.pictures }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { BUILD_STOPPED, CLEAR_WAITS_MS, LINES_TAKEN_BACK } = await import('../../src/renderer/src/posters')
const { MANY_BOTH, MANY_POSTERS, NO_ROOM, NO_VIDEO, WITH_YOUR_WORDS } = await import('../../src/renderer/src/talk')

const world = played.pictures as PlayedPictures
const s = useEditor.getState
const now = (): Project => s().project
const steps = (): number => s().past.length
const notices = (): string[] => s().notices.map((n) => n.text)
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const press = async (go: Promise<void>): Promise<void> => {
  await rest()
  await go
  await rest()
}
const rows = (): readonly TalkRow[] => s().talkLines()
const count = (gets: TalkRow['gets']): number => rows().filter((r) => r.gets === gets).length
const theirs = (p: Project = now()): Clip[] => p.clips.filter((c) => !c.poster && !isPropSound(c))
const laid = (p: Project = now()): Clip[] => p.clips.filter((c) => c.poster?.talk)
const linesOn = (p: Project = now()): Set<string> => new Set(laid(p).map((c) => c.poster!.line))
const pick = (id: string): TalkPick => now().talk!.lines.find((l) => l.id === id)!
/** Every word the captions of the film show, in their order. */
const captioned = (): string => Object.values(captionsTold(now(), resolveStyle(now().captions.styleId)).project.transcripts).flatMap((t) => t.words.map((w) => w.text)).join(' ')
const video = (name: string, text = SAID, more: Partial<MediaAsset> = {}): MediaAsset => ({
  ...photoAt(name), id: name, path: `/videos/${name}.mp4`, name: `${name}.mp4`, kind: 'video', durationFrames: Math.ceil((heard(name, text).durationMs / 1000 + 1) * 30), width: 1080, height: 1920, fps: 30, hasAudio: true, ...more
})
/** What each video says when it is heard, by its asset. */
const says = new Map<string, () => Promise<Transcript>>()

let main: PlayedMain
function open(project: Project = openProject()): void {
  useEditor.setState({
    ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '16:9',
    helperStatus: { state: 'ready', hello: { capabilities: ['asr.transcribe'] } } as never, speechModel: { present: true } as never
  })
  s().refreshTalk(true)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  says.clear()
  main.forge.transcribe = async ({ assetId }: { assetId: string }) => (says.get(assetId) ?? (async () => heard(assetId)))()
  main.forge.cancelTranscribe = async () => undefined
  main.forge.probe = async (paths: string[]) => ({ assets: paths.map((path) => (path.endsWith('.mp4') ? video(path.split('/').pop()!.replace('.mp4', '')) : photoAt('couple'))), failed: [] })
  main.forge.pickMedia = async () => ['/videos/film.mp4']
  stubPage(main)
  Object.assign(world, { looks: 'selfie', because: 'none', findGate: null, printGate: null, failing: false, finds: [], cutShort: 0, prints: [] })
  world.gone.clear()
  world.clear()
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
  open()
})
afterEach(async () => {
  s().stopTalk()
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The page refreshes on every change of the project (useTalkAsked). */
const page = useEditor.subscribe((state, before) => void (state.project !== before.project && state.shelfTool === 'narration' && state.refreshTalk()))
void page

async function hearFilm(): Promise<void> {
  await press(s().addTalkVideo(['/videos/film.mp4']))
  await press(s().hearTalk())
}
async function built(): Promise<Project> {
  await hearFilm()
  await press(s().buildTalk())
  expect(laid().length).toBeGreaterThan(0)
  return now()
}

describe('from no video to a film', () => {
  it('the video, its words, its lines, its posters: each press one undo step, and nothing of the person\'s is touched', async () => {
    expect(s().talkAt()).toBe('no-video')
    expect(s().talkNobody()).toBe(false)
    await press(s().addTalkVideo())
    expect(s().talkAt()).toBe('unheard')
    expect(now().settings).toMatchObject({ width: 1080, height: 1920 })
    expect(s().aspect).toBe('9:16')
    expect(steps()).toBe(1)
    const own = theirs()
    expect(own).toHaveLength(1)

    let go = (): void => undefined
    says.set('film', () => new Promise((resolve) => (go = () => resolve(heard('film')))))
    const hearing = s().hearTalk()
    await rest(300)
    expect(s().talkAt()).toBe('hearing')
    s().setTranscribeProgress('film', 0.4)
    await rest(300)
    expect(s().talkShare).toBeCloseTo(0.4)
    go()
    await press(hearing)
    expect(s().talkAt()).toBe('ready')
    expect(s().talkShare).toBeNull()
    expect(steps()).toBe(2)
    // It is said on the page, and nowhere beside it.
    expect(notices()).toEqual([])
    expect(rows().length).toBe(12)
    expect(count('poster')).toBeGreaterThan(2)
    expect(rows().map((r) => r.text).join(' ')).toBe(SAID)
    const plan = s().talkPlan()
    expect(plan).toMatchObject({ posters: count('poster'), labels: count('label'), problem: null, stands: false })

    await press(s().buildTalk())
    expect(steps()).toBe(3)
    expect(linesOn().size).toBe(plan.posters + plan.labels)
    expect(theirs()).toEqual(own)
    expect(s().talkSaid()).toBe(`${plan.posters} posters${plan.labels ? ` and ${plan.labels} label${plan.labels === 1 ? '' : 's'}` : ''} placed over your video, as ordinary clips.`)
    expect(s().talkPlan()).toMatchObject({ problem: NOTHING_CHANGED, stands: true })
    expect(notices()).toEqual([])
    // The person on them is a film of the very frames that are under it.
    const films = now().assets.filter((a) => a.cutout?.film)
    expect(films.length).toBeGreaterThan(1)
    expect(films.every((a) => a.kind === 'video' && a.matte)).toBe(true)
    expect(now().assets.some((a) => a.path.startsWith('film:'))).toBe(false)
    expect(lipsOff(now())).toEqual([])
    expect(talkBehind(now())).toBe(0)

    s().undo()
    expect(laid()).toEqual([])
    expect(theirs()).toEqual(own)
    expect(s().talkSaid()).toBeNull()
    expect(rows().length).toBe(12)
    s().redo()
    expect(linesOn().size).toBe(plan.posters + plan.labels)
  })
  it('a video that is in Upload is put on the timeline, once; a file that is none is said', async () => {
    open(openProject([], { assets: [video('film', SAID, { width: 1920, height: 1080 }), photoAt('bust')] }))
    expect(s().talkAt()).toBe('pick')
    expect(s().talkFiles()).toMatchObject([{ asset: 'film', on: false }])
    s().useTalkFile('film')
    expect(s().aspect).toBe('16:9')
    expect(steps()).toBe(1)
    expect(s().talkFiles()).toMatchObject([{ asset: 'film', on: true }])
    await press(s().addTalkVideo(['/videos/film.mp4']))
    expect(theirs()).toHaveLength(1)
    expect(notices()).toEqual([])
    await press(s().addTalkVideo(['/photos/x.jpg']))
    expect(notices()).toEqual([NO_VIDEO])
    expect(theirs()).toHaveLength(1)
  })
  it('one that is not where it was is that one again when it is dropped, and no second video', async () => {
    const whole = await built()
    const away = { ...whole, assets: whole.assets.map((a) => (a.id === 'film' ? { ...a, offline: true } : a)) }
    open(away)
    expect(s().talkAt()).toBe('missing')
    await press(s().addTalkVideo(['/videos/film.mp4']))
    expect(s().talkAt()).toBe('ready')
    expect(now().clips).toEqual(whole.clips)
    // On another disk by now.
    open(away)
    main.forge.probe = async () => ({ assets: [{ ...video('film'), id: 'again', path: '/new/film.mp4' }], failed: [] })
    await press(s().addTalkVideo(['/new/film.mp4']))
    expect(s().talkAt()).toBe('ready')
    expect(now().clips).toEqual(whole.clips)
    expect(now().assets.filter((a) => a.kind === 'video' && !a.cutout).map((a) => [a.id, a.path])).toEqual([['film', '/new/film.mp4']])
  })
  it('a second video goes behind the first with the shape there is, and only what is ticked is heard', async () => {
    await hearFilm()
    const { settings } = now()
    main.forge.probe = async () => ({ assets: [video('more', 'We went to the sea. It was cold and we swam.', { width: 1920, height: 1080 })], failed: [] })
    await press(s().addTalkVideo(['/videos/more.mp4']))
    expect(now().settings).toEqual(settings)
    const [one, two] = theirs()
    expect([two.trackId, two.start]).toEqual([one.trackId, clipEnd(one)])
    expect(s().talkAt()).toBe('unheard')
    says.set('more', async () => heard('more', 'We went to the sea. It was cold and we swam.'))
    const words = now().transcripts.film
    await press(s().hearTalk())
    expect(now().transcripts.film).toBe(words)
    expect(rows().filter((r) => r.asset === 'more').length).toBeGreaterThan(0)
    const before = rows().length
    s().setTalkFile('film', false)
    await rest()
    expect(rows().every((r) => r.asset === 'more')).toBe(true)
    expect(s().talkFiles().map((f) => f.on)).toEqual([false, true])
    s().setTalkFile('film', true)
    await rest()
    expect(rows().length).toBe(before)
  })
  it('leaves nothing selected, or the Trimmer would stand where the lines come: for a video that is added, one from Upload, and one that is there already', async () => {
    const selected = (): unknown => [s().selectedClipIds, s().selectedClipId, s().selectedGap]
    const nothing = [[], null, null]
    await press(s().addTalkVideo())
    expect([theirs().length, selected()]).toEqual([1, nothing])
    s().select(theirs()[0].id)
    await press(s().addTalkVideo(['/videos/film.mp4']))
    expect([theirs().length, selected()]).toEqual([1, nothing])
    // They put it there themselves, by its tile or by a drop, which selects it.
    s().select(theirs()[0].id)
    await press(s().hearTalk())
    expect([rows().length, selected()]).toEqual([12, nothing])
    open(openProject([], { assets: [video('film')] }))
    s().useTalkFile('film')
    expect([theirs().length, selected()]).toEqual([1, nothing])
  })
  it('says what is in the way', async () => {
    open(openProject([], { assets: [video('film', SAID, { hasAudio: false })] }))
    expect(s().talkAt()).toBe('no-video')
    s().useTalkFile('film')
    expect(s().talkAt()).toBe('no-sound')
    open()
    await press(s().addTalkVideo(['/videos/film.mp4']))
    useEditor.setState({ speechModel: null })
    expect(s().talkAt()).toBe('no-model')
    useEditor.setState({ helperStatus: null })
    expect(s().talkAt()).toBe('starting')
    useEditor.setState({ helperStatus: { state: 'absent', offer: {} } as never })
    expect(s().talkAt()).toBe('no-helper')
    open(now())
    says.set('film', async () => ({ ...heard('film'), words: [], segments: [] }))
    await press(s().hearTalk())
    expect(s().talkAt()).toBe('wordless')
    useEditor.setState({ project: { ...now(), assets: now().assets.map((a) => ({ ...a, offline: true })) } })
    expect(s().talkAt()).toBe('missing')
  })
})

it('the posters come one by one while the video is looked at: some before anybody was found, and none is another one when the next comes', async () => {
  /** Each look waits for the next `go`. */
  let go = (): void => undefined
  const gate = (): void => void (world.findGate = new Promise((done) => (go = done)))
  gate()
  // Some of its lines name a thing the app has a picture of, which is wanted only once somebody was found.
  const text = 'I teach in a small town. We had 40 chairs for 90 children. My students come at seven. They sleep until I open the big window. So I wrote a book. The umbrella in the corner is mine. My wife laughs at it. Nobody is ever late now. The old clock on the wall never stops. That is why I still teach. My camera stays at home these days. It took me 3 winters to learn that. One of them cried. We walk to the river with them. Come and sit with us.'
  says.set('film', async () => heard('film', text))
  main.forge.probe = async () => ({ assets: [video('film', text)], failed: [] })
  await hearFilm()
  const shown = (): Map<string, string> => new Map(rows().flatMap(({ pick: { id, design, pictures } }) => (design ? [[id, JSON.stringify([design, pictures])]] : [])))
  let had = shown()
  expect(had.size).toBeGreaterThan(0)
  expect([...had.keys()].every((id) => s().talkPoster(id).ok)).toBe(true)
  // One that waits for its person is at no fault.
  const waiting = rows().filter((r) => r.gets === 'poster' && !had.has(r.pick.id))
  expect(waiting.length).toBeGreaterThan(0)
  for (const { pick: { id } } of waiting) expect(s().talkPoster(id)).toMatchObject({ ok: false, waits: true })
  const sizes = [had.size]
  for (let i = 0; i < 60 && s().talkFinding; i++) {
    const open = go
    gate()
    open()
    await rest(50)
    const has = shown()
    for (const [id, is] of had) expect(has.get(id)).toBe(is)
    had = has
    if (has.size > sizes.at(-1)!) sizes.push(has.size)
  }
  expect(sizes.length).toBeGreaterThan(3)
  expect(had.size).toBe(count('poster') + count('label'))
  // Nothing was looked at twice for it, and no look was broken off for the next thing that is wanted.
  expect(world.cutShort).toBe(0)
  const looks = world.finds.flat().filter(({ film }) => film)
  expect(new Set(looks.map((one) => JSON.stringify(one))).size).toBeLessThanOrEqual(count('poster') + count('label'))
})

describe('stopped', () => {
  it('while it listens: no words, no line, and a hearing that ends later writes nothing', async () => {
    await press(s().addTalkVideo(['/videos/film.mp4']))
    let go = (): void => undefined
    says.set('film', () => new Promise((resolve) => (go = () => resolve(heard('film')))))
    const project = now()
    const hearing = s().hearTalk()
    await rest(300)
    s().stopHearing()
    expect(s().talkShare).toBeNull()
    go()
    await press(hearing)
    expect(now()).toBe(project)
    expect(s().talkAt()).toBe('unheard')
  })
  it('while it looks, prints the still pictures, and prints the moving ones: nothing is placed', async () => {
    await hearFilm()
    const project = now()
    const wall = new Promise<void>(() => undefined)
    const stages: ['findGate' | 'printGate', number][] = [['findGate', 0], ['printGate', 0], ['printGate', 1]]
    for (const [gate, after] of stages) {
      if (gate === 'findGate') world.clear()
      Object.assign(world, { findGate: null, printGate: null, prints: [] })
      if (after === 0) world[gate] = wall
      const go = s().buildTalk()
      if (after > 0) {
        // The first print goes through, and the next one waits.
        const print = world.print.bind(world)
        let nth = 0
        world.print = (...given) => {
          if (nth++ === after) world.printGate = wall
          return print(...given)
        }
        await rest(300)
        world.print = print
        expect(world.prints.length).toBeGreaterThan(after)
      } else await rest(300)
      expect(s().postersBuilding, gate).toBe(true)
      // Without the person finder nobody can be found, and the page says so.
      expect(s().talkWork!.line).toMatch(gate === 'findGate' ? /^Looking at your video, part 1 of / : /^Printing/)
      s().cancelTalk()
      expect(s().postersBuilding).toBe(false)
      expect(s().talkWork).toBeNull()
      await press(go)
      expect(now().clips, `${gate} ${after}`).toBe(project.clips)
      expect(now().assets).toBe(project.assets)
      expect(notices()).toEqual([])
      Object.assign(world, { findGate: null, printGate: null })
    }
    await press(s().buildTalk())
    expect(laid().length).toBeGreaterThan(0)
  })
  it('by an Undo: the press before stays, and with the tile shut it is said', async () => {
    await hearFilm()
    world.printGate = new Promise<void>(() => undefined)
    const project = now()
    const go = s().buildTalk()
    await rest(300)
    useEditor.setState({ shelfTool: 'upload' })
    s().undo()
    expect(notices()).toEqual([BUILD_STOPPED])
    expect(s().postersBuilding).toBe(false)
    expect(now()).toBe(project)
    await press(go)
    expect(now()).toBe(project)
  })
  it('not by a drag, and nothing lands in the middle of one: neither the posters nor what a clip on its way would say', async () => {
    await hearFilm()
    let open = (): void => undefined
    world.printGate = new Promise((resolve) => (open = resolve))
    const go = s().buildTalk()
    await rest(300)
    const lines = now().talk!.lines
    const { transform } = now().clips.find((c) => c.assetId === 'film')!
    const to = (more: Partial<Clip>): void => s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.assetId === 'film' ? { ...c, ...more } : c)) }))
    s().begin()
    // So near that no label has room: those 3dit thought of would be given up on the way.
    to({ transform: { ...transform, scale: 3, y: 0.6 } })
    open()
    world.printGate = null
    await rest(600)
    expect(laid()).toEqual([])
    expect(now().talk!.lines).toBe(lines)
    to({ start: 12, transform })
    s().commit()
    await press(go)
    expect(laid().length).toBeGreaterThan(0)
    expect(lipsOff(now())).toEqual([])
    s().undo()
    expect([laid(), now().clips.find((c) => c.assetId === 'film')!.start]).toEqual([[], 12])
  })
  it('by a print that cannot be made: that is said once, and nothing is placed', async () => {
    await hearFilm()
    world.failing = true
    const project = now()
    await press(s().buildTalk())
    expect(notices()).toHaveLength(1)
    expect(now().clips).toBe(project.clips)
    expect(s().postersBuilding).toBe(false)
  })
  it('by another project: neither the words nor the posters of the old one come into it', async () => {
    await press(s().addTalkVideo(['/videos/film.mp4']))
    let go = (): void => undefined
    says.set('film', () => new Promise((resolve) => (go = () => resolve(heard('film')))))
    const project = now()
    const hearing = s().hearTalk()
    await rest(300)
    // The very same project opened again has a file of that name too.
    s().loadProject(structuredClone(project), '/x/a.forge', [])
    await rest()
    go()
    await press(hearing)
    expect(now().transcripts).toEqual({})
    expect(s().talkShare).toBeNull()

    says.delete('film')
    await press(s().hearTalk())
    world.printGate = new Promise<void>(() => undefined)
    const build = s().buildTalk()
    await rest(300)
    s().loadProject(structuredClone(project), '/x/a.forge', [])
    expect(s().postersBuilding).toBe(false)
    await press(build)
    expect(laid()).toEqual([])
    expect(s().dirty).toBe(false)
  })
})

describe('Clear', () => {
  it('straight after a Build is no press; after it the project is as before Build but for the lines', async () => {
    await hearFilm()
    const before = now()
    const go = s().buildTalk()
    await rest(CLEAR_WAITS_MS / 2)
    await go
    const after = now()
    expect(laid(after).length).toBeGreaterThan(0)
    s().clearTalk()
    expect(now()).toBe(after)
    await rest(CLEAR_WAITS_MS)
    s().clearTalk()
    const { talk, ...bare } = now()
    const { talk: had, ...was } = before
    expect(bare).toEqual(was)
    expect(talk!.lines.map(({ built, at, ...pick }) => (void built, void at, pick))).toEqual(had!.lines)
    expect(talk!.lines.every((l) => l.built === undefined && l.at === undefined)).toBe(true)
    expect(rows().length).toBe(12)
    expect(s().talkSaid()).toBeNull()
    s().undo()
    expect(linesOn()).toEqual(linesOn(after))
  })
})

describe('a press on a row', () => {
  beforeEach(hearFilm)
  const last = (): string => rows()[rows().length - 1].pick.id
  const bare = (): TalkRow => rows().find((r) => r.gets === 'nothing')!

  it('is one undo step and the person\'s own, and stays whatever is found out later', async () => {
    const { pick: { id } } = bare()
    const before = steps()
    s().setGets(id, 'poster')
    expect(steps()).toBe(before + 1)
    expect(pick(id)).toMatchObject({ gets: 'poster', getsOwn: true })
    await rest()
    // Its picture and its design came with no step of their own.
    expect(steps()).toBe(before + 1)
    expect(s().talkPoster(id).ok).toBe(true)
    s().setTalkBig(id, { from: 1, count: 1 })
    s().setTalkPictures(id, [])
    await rest()
    expect(pick(id)).toMatchObject({ big: { from: 1, count: 1 }, pictures: [], own: ['big', 'pictures'] })
    const offer = s().talkOffers(id).find((o) => o.ok && o.design !== pick(id).design)!
    s().setTalkDesign(id, offer.design)
    expect(pick(id).design).toBe(offer.design)
    s().setTalkDesign(id, null)
    expect(pick(id).own).toEqual(['big', 'pictures'])
    expect(steps()).toBe(before + 5)
    s().setGets(id, 'nothing')
    s().setGets(id, 'poster')
    expect(pick(id)).toMatchObject({ big: { from: 1, count: 1 }, pictures: [] })
    s().undo()
    expect(rows().find((r) => r.pick.id === id)!.gets).toBe('nothing')
  })
  it('a label has four places, those on the face are none, and one that has no room says so', async () => {
    const { pick: { id } } = bare()
    s().setGets(id, 'label')
    await rest()
    const places = s().talkPlaces(id)
    expect(places.map((p) => p.name)).toEqual(['Over the hair', 'Under the chin', 'Left', 'Right'])
    expect(places.some((p) => !p.free)).toBe(true)
    const free = places.filter((p) => p.free)
    expect(free.length).toBeGreaterThan(0)
    s().setTalkDesign(id, free[free.length - 1].design)
    const label = s().talkLabel(id)
    expect(label.ok && label.design).toBe(free[free.length - 1].design)
    expect(s().talkStill(id)).not.toBeNull()
    const plan = s().talkPlan()
    s().setTalkDesign(id, places.find((p) => !p.free)!.design)
    expect(s().talkLabel(id)).toEqual({ ok: false, why: NO_ROOM })
    // It is not counted, and nothing is in the way of the others.
    expect(s().talkPlan()).toMatchObject({ labels: plan.labels - 1, problem: null })
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(false)
    expect(linesOn().size).toBe(plan.posters + plan.labels - 1)
  })
  it('a picture beside a label\'s words leaves it where it stands', async () => {
    const { pick: { id } } = bare()
    s().setGets(id, 'label')
    await rest()
    const { design } = pick(id)
    s().setTalkPictures(id, [{ prop: 'umbrella' }])
    expect(pick(id)).toMatchObject({ design, pictures: [{ prop: 'umbrella' }], own: ['pictures'] })
    await rest()
    await press(s().buildTalk())
    expect(laid().some((c) => c.poster!.line === id && now().assets.find((a) => a.id === c.assetId)?.path.endsWith('umbrella.png'))).toBe(true)
  })
  it('a word put right is put right in the transcript; more words are the line\'s own, and big words chosen by their place are not kept', async () => {
    const line = rows()[4]
    s().setTalkBig(line.pick.id, { from: 2, count: 1 })
    const before = steps()
    s().setTalkWords(line.pick.id, 'I phoned the couple that night.')
    expect(steps()).toBe(before + 1)
    expect(now().transcripts.film.words.some((w) => w.text === 'phoned')).toBe(true)
    expect(rows()[4].text).toBe('I phoned the couple that night.')
    expect(pick(line.pick.id)).toMatchObject({ big: { from: 2, count: 1 }, own: ['big'] })
    expect(pick(line.pick.id).words).toBeUndefined()
    s().setTalkWords(line.pick.id, 'I phoned them.')
    expect(rows()[4].text).toBe('I phoned them.')
    expect(pick(line.pick.id).own).toBeUndefined()
    s().setTalkWords(line.pick.id, 'I phoned them.')
    expect(steps()).toBe(before + 2)
  })
  it('the 31st poster and the 41st in all are told at the foot, and the press stays', async () => {
    const text = Array.from({ length: 45 }, (_, i) => `The ${['light', 'cake', 'song', 'dog', 'rain'][i % 5]} on day ${i + 2} was so good.`).join(' ')
    open()
    says.set('film', async () => heard('film', text))
    main.forge.probe = async () => ({ assets: [video('film', text)], failed: [] })
    await hearFilm()
    const ids = rows().map((r) => r.pick.id)
    expect(ids).toHaveLength(45)
    ids.slice(0, 30).forEach((id) => s().setGets(id, 'poster'))
    ids.slice(30).forEach((id) => s().setGets(id, 'nothing'))
    await rest()
    expect(s().talkPlan()).toMatchObject({ posters: 30, problem: null })
    s().setGets(ids[30], 'poster')
    await rest()
    expect(s().talkPlan()).toMatchObject({ posters: 31, problem: MANY_POSTERS })
    ids.slice(30, 41).forEach((id) => s().setGets(id, 'label'))
    await rest()
    expect(s().talkPlan()).toMatchObject({ posters: 30, labels: 11, problem: MANY_BOTH })
    expect(rows()[40].gets).toBe('label')
  })
  it('Make this poster again is that one alone, and is said by its place in the list', async () => {
    await press(s().buildTalk())
    const id = last()
    const own = laid().filter((c) => c.poster!.line === id)
    const others = laid().filter((c) => c.poster!.line !== id)
    await press(s().remakeTalk(id))
    expect(s().talkSaid()).toBe(`Line ${rows().length} is made again.`)
    expect(laid().filter((c) => own.some((o) => o.id === c.id))).toEqual([])
    const after = new Map(now().clips.map((c) => [c.id, c]))
    for (const c of others) expect(after.get(c.id)).toMatchObject({ start: c.start, assetId: c.assetId, trackId: c.trackId })
  })
  it('one that was deleted on the timeline stays away whatever is cut out of its line, until something is pressed on its row', async () => {
    await press(s().buildTalk())
    const id = last()
    const gone = async (): Promise<void> => {
      s().update((p) => ({ ...p, clips: p.clips.filter((c) => c.poster?.line !== id) }))
      await rest()
      expect(s().talkPlan().notes.join(' ')).toMatch(/1 poster was deleted on the timeline and stays away/)
    }
    const presses: Record<string, () => void> = {
      'Poster, which it is': () => s().setGets(id, 'poster'),
      'Nothing and Poster': () => (s().setGets(id, 'nothing'), s().setGets(id, 'poster')),
      'its picture': () => s().setTalkPictures(id, []),
      'its words': () => s().setTalkWords(id, 'Buy your own second card today.')
    }
    for (const [name, go] of Object.entries(presses)) {
      await gone()
      const row = rows().find((r) => r.pick.id === id)!
      const [before, text] = [steps(), row.text]
      const [, second] = wordsHeard(talkClips(now()), now().transcripts, 30).filter((w) => w.at >= row.from && w.at < row.to)
      s().update((p) => takeOut(p, second.at, second.to))
      await rest()
      expect(rows().find((r) => r.pick.id === id)!.text).not.toBe(text)
      s().setTalkLook({ accent: '#0f6a4a' })
      await rest()
      await press(s().buildTalk())
      expect(linesOn().has(id), name).toBe(false)
      while (steps() > before) s().undo()
      await rest()
      expect(linesOn().has(id), name).toBe(false)
      go()
      await rest()
      await press(s().buildTalk())
      expect(linesOn().has(id), name).toBe(true)
    }
  })
  it('a poster that is given up goes with the next Build, and nothing calls it deleted when it is wanted again', async () => {
    await press(s().buildTalk())
    const id = last()
    s().setGets(id, 'nothing')
    await rest()
    expect(s().talkPlan().notes).toContain('1 poster is taken off.')
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(false)
    s().setGets(id, 'poster')
    await rest()
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(true)
  })
})

describe('words that may be wrong', () => {
  const wordsOn = (id: string): string => laid().filter((c) => c.poster!.line === id && c.text).map((c) => c.text!.content).join(' ')
  const drawn = (id: string): string => {
    const got = s().talkPoster(id)
    return got.ok ? got.poster.parts.flatMap((p) => (p.text ? [p.text.content] : [])).join(' ') : ''
  }
  const hearDoubted = async (...doubted: string[]): Promise<void> => {
    says.set('film', async () => heard('film', SAID, doubted))
    await hearFilm()
  }
  const kindsOf = (): (Gets | undefined)[] => now().talk!.lines.map((l) => l.gets)
  const lineOf = (words: string): TalkRow => rows().find((r) => r.text.startsWith(words))!

  it('are on no poster of a list by themselves: its row has them all, and once they are put right the rest comes on', async () => {
    await hearDoubted('photos.')
    const { pick: { id }, ...row } = lineOf('Third')
    expect(row).toMatchObject({ gets: 'poster', text: 'Third, I never delete the photos.', shows: 'Third, I never delete', unsure: [5] })
    expect(drawn(id)).toMatch(/delete/i)
    expect(drawn(id)).not.toMatch(/photos/i)
    expect(captioned()).toContain('Third, I never delete the photos.')
    await press(s().buildTalk())
    expect(wordsOn(id)).not.toMatch(/photos/i)
    // Nor do the captions say what was left off: the line is the poster's, with all of its words.
    expect(captioned()).not.toMatch(/Third|delete|photos\. It/)
    expect(captioned()).toContain('That is nothing')
    s().setTalkWords(id, 'Third, I never delete the pictures.')
    await rest()
    expect(lineOf('Third')).toMatchObject({ shows: 'Third, I never delete the pictures.', unsure: [] })
    expect(s().talkPlan().problem).toBeNull()
    await press(s().buildTalk())
    expect(wordsOn(id)).toMatch(/pictures/i)
  })
  it('leave a line of a list nothing where no more than its number was heard: the captions say it, and one look gives it its poster', async () => {
    await hearDoubted('delete')
    const { pick: { id }, text } = lineOf('Third')
    const kinds = (): (Gets | undefined)[] => ['First', 'Second', 'Third'].map((n) => lineOf(n).pick.gets)
    expect(kinds()).toEqual(['poster', 'poster', 'nothing'])
    expect(pick(id)).toMatchObject({ held: true })
    await press(s().buildTalk())
    expect(captioned()).toContain('Third, I never delete the photos.')
    // Next one finds it with the captions off as well: they are not all that it waits for.
    s().setCaptionsEnabled(false)
    expect(s().talkDoubted()).toEqual([id])
    s().setCaptionsEnabled(true)
    const [before, had] = [steps(), kindsOf()]
    s().setTalkWords(id, text)
    await rest()
    expect(kinds()).toEqual(['poster', 'poster', 'poster'])
    expect(pick(id).held).toBeUndefined()
    expect(kindsOf().filter((gets) => gets === 'poster').length).toBeLessThanOrEqual(Math.ceil(rows().length / 3))
    expect(steps()).toBe(before + 1)
    await press(s().buildTalk())
    expect(wordsOn(id)).toMatch(/delete/i)
    s().undo()
    s().undo()
    expect(kindsOf()).toEqual(had)
    expect(pick(id)).toMatchObject({ held: true })
    // Poster is pressed on what is there.
    s().setGets(id, 'poster')
    await rest()
    expect(pick(id).held).toBeUndefined()
    expect(lineOf('Third')).toMatchObject({ shows: text, unsure: [3] })
    s().setGets(id, 'nothing')
    expect(pick(id).held).toBeUndefined()
  })
  it('looked at after a Build: the line gets its poster, the one that stood in its stead goes with the next Build, and there are no more than before', async () => {
    await hearDoubted('today.')
    const kinds = (): string[] => ['Buy', 'Eleven'].map((n) => lineOf(n).pick.gets!)
    expect([kinds(), lineOf('Buy').pick.held]).toEqual([['nothing', 'poster'], true])
    await press(s().buildTalk())
    const { posters } = s().talkPlan()
    const [buy, eleven] = ['Buy', 'Eleven'].map((n) => lineOf(n).pick.id)
    expect([wordsOn(buy), wordsOn(eleven) !== '']).toEqual(['', true])
    const before = steps()
    s().setTalkWords(buy, lineOf('Buy').text)
    await rest()
    expect([kinds(), steps(), s().talkPlan().posters]).toEqual([['poster', 'label'], before + 1, posters])
    // Nothing is taken off the timeline before that.
    expect(laid().some((c) => c.poster!.line === eleven)).toBe(true)
    await press(s().buildTalk())
    expect(wordsOn(buy)).toMatch(/today/i)
    expect(new Set(laid().map((c) => c.poster!.line)).size).toBe(s().talkPlan().posters + s().talkPlan().labels)
    s().undo()
    s().undo()
    expect([kinds(), lineOf('Buy').pick.held]).toEqual([['nothing', 'poster'], true])
    // One that was deleted on the timeline does not come back as a label.
    s().update((p) => ({ ...p, clips: p.clips.filter((c) => c.poster?.line !== eleven) }))
    s().setTalkWords(buy, lineOf('Buy').text)
    await rest()
    await press(s().buildTalk())
    expect([wordsOn(buy) !== '', wordsOn(eleven)]).toEqual([true, ''])
    s().undo()
    s().undo()
    s().undo()
    expect([kinds(), lineOf('Buy').pick.held]).toEqual([['nothing', 'poster'], true])
    // And what somebody chose for the other one stays.
    s().setGets(eleven, 'poster')
    s().setTalkWords(buy, lineOf('Buy').text)
    expect(kinds()[1]).toBe('poster')
  })
  it('that come with another hearing take a poster off that 3dit had chosen, and a look brings it back', async () => {
    await hearDoubted()
    await press(s().buildTalk())
    const { id } = lineOf('Buy').pick
    expect(wordsOn(id)).toMatch(/today/i)
    says.set('film', async () => heard('film', SAID, ['today.']))
    await press(s().hearAgain(''))
    expect(pick(id)).toMatchObject({ gets: 'nothing', held: true })
    await press(s().buildTalk())
    expect(wordsOn(id)).toBe('')
    s().setTalkWords(id, lineOf('Buy').text)
    await rest()
    expect(pick(id)).toMatchObject({ gets: 'poster' })
    await press(s().buildTalk())
    expect(wordsOn(id)).toMatch(/today/i)
  })
  it('are on the poster of a line somebody pressed Poster on: the marks were seen', async () => {
    await hearDoubted('today.')
    const { pick: { id }, gets } = lineOf('Buy')
    expect(gets).toBe('nothing')
    s().setGets(id, 'poster')
    await rest()
    expect(lineOf('Buy')).toMatchObject({ shows: 'Buy a second card today.', unsure: [4] })
    expect(drawn(id)).toMatch(/today/i)
  })
  it('are sure once their line was looked at, changed or not: one undo step, and no word of the transcript is touched', async () => {
    await hearDoubted('photos.')
    await press(s().buildTalk())
    const { pick: { id }, text } = lineOf('Third')
    const [before, { transcripts }] = [steps(), now()]
    expect(s().talkDoubted()).toEqual([id])
    s().setTalkWords(id, text)
    expect([steps(), now().transcripts === transcripts]).toEqual([before + 1, true])
    expect(pick(id)).toMatchObject({ sure: true })
    expect(pick(id).words).toBeUndefined()
    expect(lineOf('Third')).toMatchObject({ shows: text, unsure: [] })
    expect(s().talkDoubted()).toEqual([])
    // Looked at again there is nothing to change, and an Undo gives the doubt back with the poster it had.
    s().setTalkWords(id, text)
    expect(steps()).toBe(before + 1)
    s().undo()
    expect(lineOf('Third')).toMatchObject({ shows: 'Third, I never delete', unsure: [5] })
    expect([s().talkDoubted(), s().talkPlan().problem]).toEqual([[id], NOTHING_CHANGED])
    s().redo()
    expect(s().talkDoubted()).toEqual([])
  })
  it('with more words or fewer than were heard are what the captions say as well: one undo step, the transcript as it was, and emptied it is what was heard', async () => {
    await hearFilm()
    const { pick: { id }, text } = lineOf('Everything')
    const [was, before, { transcripts }] = [captioned(), steps(), now()]
    const typed = 'Everything about it was just perfect.'
    s().setTalkWords(id, typed)
    expect(captioned()).toBe(was.replace(text, typed))
    expect([steps(), now().transcripts === transcripts, lineOf('Everything').text]).toEqual([before + 1, true, typed])
    s().undo()
    expect(captioned()).toBe(was)
    s().redo()
    expect(captioned()).toBe(was.replace(text, typed))
    // Somebody corrects one of its words where all that was heard is written: what they typed for the line stands, and the correction is there when it is emptied.
    const at = now().transcripts.film.words.findIndex((w) => w.text === 'perfect.')
    s().update((p) => correctWord(p, 'film', at, 'splendid.'))
    expect(captioned()).toBe(was.replace(text, typed))
    s().setTalkWords(id, '')
    expect(captioned()).toBe(was.replace('perfect.', 'splendid.'))
  })
  it('stay sure when the video is heard again, as they were looked at, and so does a line with another number of words', async () => {
    await hearDoubted('photos.', 'Goa', 'perfect.')
    const [looked, typed, left] = [lineOf('Third'), lineOf('Everything'), lineOf('I shot')]
    s().setTalkWords(looked.pick.id, looked.text)
    s().setTalkWords(typed.pick.id, 'It was all just perfect.')
    await rest()
    expect(s().talkDoubted()).toEqual([left.pick.id])
    says.set('film', async () => {
      const t = heard('film', SAID, ['photos.'])
      return { ...t, words: t.words.map((w) => ({ ...w, startMs: w.startMs + 12, endMs: w.endMs + 12, text: w.text === 'Goa' ? 'Gokarna' : w.text === 'photos.' ? 'fotos.' : w.text })) }
    })
    await press(s().hearAgain('Gokarna'))
    expect(rows().map((r) => r.text)).toEqual(expect.arrayContaining(['Third, I never delete the photos.', 'It was all just perfect.', 'I shot a wedding in Gokarna last year.']))
    expect(s().talkDoubted()).toEqual([])
  })
  it('on a poster that was deleted by hand bring it back only when they are changed', async () => {
    await hearDoubted('photos.')
    await press(s().buildTalk())
    const { pick: { id }, text } = lineOf('Third')
    useEditor.setState({ project: { ...now(), clips: now().clips.filter((c) => c.poster?.line !== id) } })
    s().setTalkWords(id, text)
    await rest()
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(false)
    s().setTalkWords(id, 'Third, I never delete the pictures.')
    await rest()
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(true)
  })
  it('are counted where somebody sees them: in every line with the captions on, else on posters and labels, and it is one answer while nothing changed', async () => {
    await hearDoubted('photos.', 'dead.')
    const [bare, list] = [lineOf('And then'), lineOf('Third')]
    expect(bare.gets).toBe('nothing')
    expect(s().talkDoubted()).toEqual([bare.pick.id, list.pick.id])
    const captions = (enabled: boolean): void => s().update((p) => ({ ...p, captions: { ...p.captions, enabled } }))
    captions(false)
    const only = s().talkDoubted()
    expect(only).toEqual([list.pick.id])
    s().setPlayhead(200)
    s().update((p) => ({ ...p, clips: [...p.clips], talk: { ...p.talk! } }))
    expect(s().talkDoubted()).toBe(only)
    captions(true)
    expect(s().talkDoubted()).toHaveLength(2)
  })
  it('in a talk of a thousand lines are gone through one by one, each its own undo step, and the others keep their doubt', async () => {
    const things = ['light', 'cake', 'song', 'dog', 'rain', 'door', 'boat', 'lamp', 'tent', 'road']
    const text = Array.from({ length: 1000 }, (_, i) => `The ${things[i % 10]} by the ${things[(i * 7 + 3) % 10]} was number ${i + 2} for me.`).join(' ')
    says.set('film', async () => heard('film', text, ['light', 'boat']))
    main.forge.probe = async () => ({ assets: [video('film', text)], failed: [] })
    // Nobody has to be found for it.
    world.findGate = new Promise(() => undefined)
    await hearFilm()
    expect(rows().length).toBeGreaterThan(990)
    const all = s().talkDoubted()
    expect(all.length).toBeGreaterThan(300)
    const before = steps()
    for (const [i, id] of all.slice(0, 6).entries()) {
      s().openTalkRow(id)
      s().setTalkWords(id, rows().find((r) => r.pick.id === id)!.text)
      expect(s().talkDoubted()).toEqual(all.slice(i + 1))
    }
    expect(steps()).toBe(before + 6)
    s().undo()
    expect(s().talkDoubted()).toEqual(all.slice(5))
  }, 60_000)
})

describe('heard again', () => {
  it('with names: what was mended and chosen stays, in one undo step', async () => {
    await hearFilm()
    const id = rows()[4].pick.id
    s().setTalkWords(id, 'I phoned the couple that night.')
    const other = rows().find((r) => r.gets === 'nothing' && r.pick.id !== id)!.pick.id
    s().setGets(other, 'poster')
    await rest()
    const [before, texts] = [steps(), rows().map((r) => r.text)]
    let asked = ''
    main.forge.transcribe = async ({ assetId, initialPrompt }: { assetId: string; initialPrompt?: string }) => {
      asked = initialPrompt ?? ''
      const t = heard(assetId)
      return { ...t, words: t.words.map((w) => ({ ...w, startMs: w.startMs + 12, endMs: w.endMs + 12, text: w.text === 'Goa' ? 'Gokarna' : w.text })) }
    }
    await press(s().hearAgain(' Gokarna, Priya '))
    expect(asked).toContain('Gokarna, Priya')
    expect(now().vocabulary).toBe('Gokarna, Priya')
    expect(steps()).toBe(before + 1)
    expect(rows().map((r) => r.text)).toEqual(texts.map((t) => t.replace('Goa', 'Gokarna')))
    expect(rows()[4].text).toBe('I phoned the couple that night.')
    expect(pick(other)).toMatchObject({ gets: 'poster', getsOwn: true })
    s().undo()
    expect(now().vocabulary).toBeUndefined()
    expect(rows().map((r) => r.text)).toEqual(texts)
  })
})

describe('after an edit of the talk', () => {
  it('a pause cut out in a line takes its posters along, and the lips; a poster the print has no frames for is told, and Build again makes it', async () => {
    await built()
    const film = laid().find((c) => c.poster!.part === 'picture' && now().assets.find((a) => a.id === c.assetId)?.cutout?.film && c.start > 200)!
    s().update((p) => takeOut(p, film.start + 20, film.start + 27))
    expect(lipsOff(now())).toEqual([])
    await rest()
    expect(s().talkPlan().notes.join(' ')).not.toMatch(/last change/)
    s().undo()

    // A little taken out at the end of each longer word: more pieces than its picture is cut into, and every word is still said.
    const row = (): TalkRow => rows().find((r) => r.pick.id === film.poster!.line)!
    const [text, n] = [row().text, wordsOf(row().text).length]
    for (let i = 0; i < n - 1; i++) {
      const words = wordsHeard(talkClips(now()), now().transcripts, 30).filter((w) => w.at >= row().from && w.at < row().to)
      if (words[i].to - words[i].at > 6) s().update((p) => takeOut(p, words[i].to - 3, words[i].to))
    }
    await rest()
    expect(row().text).toBe(text)
    expect(talkBehind(now())).toBe(1)
    expect(s().talkPlan()).toMatchObject({ problem: null })
    expect(s().talkPlan().notes).toEqual(['1 poster is from before your last change. Press Build again.'])
    expect(s().talkToTell()).toBe('1 poster is from before your last change. Press Build again in My video.')
    const prints = world.prints.length
    await press(s().buildTalk())
    expect(talkBehind(now())).toBe(0)
    expect(world.prints.length).toBe(prints + 1)
    expect(world.prints.at(-1)).toHaveLength(1)
    expect(s().talkSaid()).toBe(WITH_YOUR_WORDS)
    expect(s().talkPlan().problem).toBe(NOTHING_CHANGED)
  })
  it('words that are cut out stand on no poster without its being said: the big ones take it along, and of the others the page and an Export tell', async () => {
    await built()
    const without = (...words: string[]): void => words.forEach((word) => s().update((p) => {
      const at = wordsHeard(talkClips(p), p.transcripts, 30).find((w) => w.text === word)!
      return takeOut(p, at.at, at.to)
    }))
    const lineOf = (text: string): string => rows().find((r) => r.text.includes(text))!.pick.id
    const steps0 = steps()
    for (const [text, ...words] of [['$40', '$40'], ['Eleven hundred', 'Eleven', 'hundred'], ['two cards', 'two', 'cards.']]) {
      const id = lineOf(text)
      expect(linesOn().has(id), text).toBe(true)
      without(...words)
      await rest()
      expect(linesOn().has(id), text).toBe(false)
      expect(s().talkToTell()).toBeNull()
      // It is no poster somebody deleted: what is left of its line has one again.
      expect(s().talkPlan().notes.join(' '), text).toMatch(/^1 (poster|label) is new\./)
      while (steps() > steps0) s().undo()
      await rest()
      expect(linesOn().has(id), text).toBe(true)
      expect(s().talkToTell()).toBeNull()
    }
    without('month.')
    await rest()
    expect(linesOn().has(lineOf('$40'))).toBe(true)
    expect(s().talkToTell()).toBe('1 label is from before your last change. Press Build again in My video.')
    // The page says what becomes of it, and says it once.
    expect(s().talkPlan().notes.filter((note) => /1 label/.test(note))).toHaveLength(1)
    await press(s().buildTalk())
    expect(s().talkToTell()).toBeNull()
  })
  it('one whose cuts are closed again shows what it showed, and nothing is printed for it', async () => {
    await built()
    const whole = theirs()
    const film = laid().find((c) => c.poster!.part === 'picture' && now().assets.find((a) => a.id === c.assetId)?.cutout?.film && c.start > 200)!
    // Moved by hand inside its frame: other frames than those that are said.
    s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === film.id ? { ...c, inPoint: 40 } : c)) }))
    await rest()
    expect(talkBehind(now())).toBe(1)
    const prints = world.prints.length
    await press(s().buildTalk())
    expect([talkBehind(now()), lipsOff(now())]).toEqual([0, []])
    expect(world.prints.length).toBe(prints)
    expect(theirs()).toEqual(whole)
  })
  it('a picture in the pieces a cut left is one again where a Build gives its poster another length: no piece lies on another', async () => {
    await built()
    const pictures = (line: string): Clip[] => laid().filter((c) => c.poster!.line === line && c.poster!.part === 'picture').sort((a, b) => a.start - b.start)
    const film = laid().find((c) => c.poster!.part === 'picture' && now().assets.find((a) => a.id === c.assetId)?.cutout?.film && c.start > 200)!
    const { line } = film.poster!
    // Out of the pause after its last word: a short piece is left behind it.
    const { to: last } = rows().find((r) => r.pick.id === line)!
    s().update((p) => takeOut(p, last + 5, last + 8))
    await rest()
    expect(pictures(line).length).toBeGreaterThan(1)
    // Heard once more what comes after it begins sooner, and so its poster is gone sooner with the next Build.
    const { to: over } = pick(line).said
    says.set('film', async () => {
      const t = heard('film')
      return { ...t, words: t.words.map((w) => (w.startMs < over ? w : { ...w, startMs: w.startMs - 300, endMs: w.endMs - 300 })) }
    })
    await press(s().hearAgain(''))
    expect(s().talkPlan().notes.join(' ')).toContain('Build again to put them on your words.')
    const end = Math.max(...pictures(line).map(clipEnd))
    await press(s().buildTalk())
    const own = pictures(line)
    expect(clipEnd(own.at(-1)!)).toBeLessThan(end - 5)
    own.slice(1).forEach((c, i) => expect(c.start).toBe(clipEnd(own[i])))
    expect([lipsOff(now()), talkBehind(now())]).toEqual([[], 0])
  })
  it('a label whose place the face took goes, and is there again when the face is as it was', async () => {
    await hearFilm()
    const { pick: { id } } = rows().find((r) => r.gets === 'nothing')!
    s().setGets(id, 'label')
    await rest()
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(true)
    const zoom = (scale: number, y: number): void => s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.poster || isPropSound(c) ? c : { ...c, transform: { ...c.transform, scale, y } })) }))
    // With the tile shut nobody looks for another place, and an Export tells all the same.
    useEditor.setState({ shelfTool: null })
    expect(s().talkToTell()).toBeNull()
    zoom(3, 0.6)
    await rest()
    expect(s().talkToTell()).toMatch(/^\d+ labels? (is|are) from before your last change\./)
    useEditor.setState({ shelfTool: 'narration' })
    s().refreshTalk(true)
    await rest()
    expect(s().talkLabel(id)).toEqual({ ok: false, why: NO_ROOM })
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(false)
    zoom(1, 0)
    await rest()
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(true)
  })
  it('an end pulled in, let go and pulled out later has its posters again with the next Build', async () => {
    const was = await built()
    const [talk] = theirs()
    s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === talk.id ? { ...c, duration: 400 } : c)) }))
    await rest()
    expect(linesOn().size).toBeLessThan(linesOn(was).size)
    s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === talk.id ? talk : c)) }))
    await rest()
    expect(rows().map((r) => r.pick.id)).toEqual(was.talk!.lines.map((l) => l.id))
    await press(s().buildTalk())
    expect(linesOn()).toEqual(linesOn(was))
  })
})

describe('chosen, and has room', () => {
  const zoom = (scale: number, y: number): void => s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.poster || isPropSound(c) ? c : { ...c, transform: { ...c.transform, scale, y } })) }))
  const labels = (): TalkRow[] => rows().filter((r) => r.gets === 'label')
  const states = (): unknown[] => rows().map(({ pick: { gets, design, pictures } }) => [gets, design, pictures])

  it('a label 3dit chose stays one while the face leaves it no room: its row says so, it is not counted, and the zoom taken back it stands where it stood', async () => {
    await hearFilm()
    const [was, plan, before] = [states(), s().talkPlan(), steps()]
    expect(plan.labels).toBe(3)
    expect(labels()).toHaveLength(3)
    zoom(3, 0.6)
    await rest()
    expect(labels()).toHaveLength(3)
    for (const { pick: { id } } of labels()) expect(s().talkLabel(id)).toEqual({ ok: false, why: NO_ROOM })
    expect(s().talkPlan()).toMatchObject({ posters: plan.posters, labels: 0, problem: null })
    await press(s().buildTalk())
    expect(linesOn().size).toBe(plan.posters)
    // Nothing stands there, so the captions have its words.
    for (const { text } of labels()) expect(captioned()).toContain(text)
    zoom(1, 0)
    await rest()
    expect(states()).toEqual(was)
    expect(s().talkPlan()).toMatchObject({ posters: plan.posters, labels: 3, problem: null })
    await press(s().buildTalk())
    expect(linesOn().size).toBe(plan.posters + 3)
    for (const { text } of labels()) expect(captioned()).not.toContain(text)
    // The two zooms and the two Builds, and nothing else.
    expect(steps()).toBe(before + 4)
  })
  it('so with another shape of the video, and what somebody set to Nothing stays that', async () => {
    await hearFilm()
    const [first, ...others] = labels().map((r) => r.pick.id)
    s().setGets(first, 'nothing')
    const { width, height } = now().settings
    const shape = (w: number, h: number): void => s().update((p) => ({ ...p, settings: { ...p.settings, width: w, height: h } }))
    // So near the face is as wide as a picture that lies on its side.
    zoom(4, 0)
    await rest()
    expect(s().talkPlan().labels).toBe(others.length)
    shape(height, width)
    await rest()
    expect(labels().map((r) => r.pick.id)).toEqual(others)
    expect(s().talkPlan().labels).toBe(others.length - 1)
    expect(others.map((id) => s().talkLabel(id)).filter((got) => !got.ok)).toEqual([{ ok: false, why: NO_ROOM }])
    shape(width, height)
    await rest()
    expect(labels().map((r) => r.pick.id)).toEqual(others)
    expect(s().talkPlan().labels).toBe(others.length)
    expect(pick(first)).toMatchObject({ gets: 'nothing', getsOwn: true })
  })
  it('a poster 3dit chose that no design holds is left out and says why, and one somebody asked for is in the way until it is mended', async () => {
    await hearFilm()
    const { pick: { id } } = rows().find((r) => r.gets === 'nothing')!
    const plan = s().talkPlan()
    const gets = (own: boolean): void => useEditor.setState({ project: { ...now(), talk: { ...now().talk!, lines: now().talk!.lines.map((l): TalkPick => (l.id === id ? { ...l, gets: 'poster', words: 'unbelievable'.repeat(9), getsOwn: own || undefined } : l)) } } })
    gets(false)
    await rest()
    const got = s().talkPoster(id)
    expect(got.ok || got.why).toBe('This word is too long for one poster')
    expect(rows().find((r) => r.pick.id === id)!.gets).toBe('poster')
    expect(s().talkPlan()).toMatchObject({ posters: plan.posters, labels: plan.labels, problem: null })
    gets(true)
    await rest()
    expect(s().talkPlan()).toMatchObject({ posters: plan.posters + 1, problem: expect.stringContaining('too long') })
    gets(false)
    await rest()
    await press(s().buildTalk())
    expect(linesOn().size).toBe(plan.posters + plan.labels)
    expect(linesOn().has(id)).toBe(false)
  })
  it('a project of the build before, whose label without room had become a line with nothing, opens as it was left', async () => {
    await hearFilm()
    const id = labels()[0].pick.id
    open({ ...now(), talk: { ...now().talk!, lines: now().talk!.lines.map((l) => (l.id === id ? { id, said: l.said, gets: 'nothing' as const } : l)) } })
    await rest()
    expect(pick(id)).toMatchObject({ gets: 'nothing' })
    expect(s().talkPlan()).toMatchObject({ labels: 2, problem: null })
  })
})

describe('another look', () => {
  it('on posters that stand is printed first and put on in one step; with none there it is only chosen', async () => {
    await hearFilm()
    s().setTalkLook({ accent: '#2442e6' })
    expect(now().talk!.look.accent).toBe('#2442e6')
    expect(s().postersBuilding).toBe(false)
    await press(s().buildTalk())
    const [before, clips] = [steps(), now().clips]
    world.printGate = new Promise<void>(() => undefined)
    s().setTalkLook({ ink: '#3a0a2a' })
    s().setTalkLook({ ink: '#0a3a2a' })
    expect(s().talkLook().ink).toBe('#0a3a2a')
    await rest(600)
    expect(now().clips).toBe(clips)
    s().cancelTalk()
    await rest()
    expect(s().talkLook().ink).not.toBe('#0a3a2a')
    expect(now().clips).toBe(clips)
    world.printGate = null
    s().setTalkLook({ ink: '#0a3a2a' })
    await rest(2000)
    expect(now().talk!.look.ink).toBe('#0a3a2a')
    expect(now().posters?.look).toBeUndefined()
    expect(steps()).toBe(before + 1)
    expect(laid().some((c) => c.text?.color.toLowerCase() === '#0a3a2a')).toBe(true)
    expect(now().assets.filter((a) => a.cutout).every((a) => a.cutout!.look.ink === '#0a3a2a')).toBe(true)
    expect(lipsOff(now())).toEqual([])
    // Whenever it comes, before a print or after the last of them, the last wish is the one that counts.
    for (const [i, wait] of [50, 250, 450, 650].entries()) {
      s().setTalkLook({ ink: `#3a0a${i}0` })
      await rest(wait)
      s().setTalkLook({ ink: `#0a3a${i}0` })
      await rest(2500)
      expect(now().talk!.look.ink, `${wait}`).toBe(`#0a3a${i}0`)
    }
  })
})

describe('what the page asks', () => {
  it('is the same object while nothing changed, and while the film plays', async () => {
    await built()
    const all = (): unknown[] => {
      const t = s()
      return [
        t.talkFiles(), t.talkLines(), t.talkLook(), t.talkPlan(), ...t.talkLines().flatMap(({ pick: { id, design } }) => [t.talkPoster(id), t.talkLabel(id), t.talkPlaces(id), t.talkOffers(id), t.talkIn(id, design ?? 'x'), t.talkStanding(id)])
      ]
    }
    const first = all()
    s().setPlayhead(200)
    useEditor.setState({ selectedClipId: null })
    all().forEach((one, i) => expect(one, `${i}`).toBe(first[i]))
    const row = rows()[3]
    s().setGets(row.pick.id, row.gets === 'poster' ? 'nothing' : 'poster')
    // The rows that are the same are the same objects still.
    expect(rows().filter((r) => first.includes(r) || (first[1] as TalkRow[]).includes(r)).length).toBe(rows().length - 1)
  })
  it('stays as a drag found it until the drag is let go, but for what the page itself changes', async () => {
    await built()
    const [lines, plan] = [s().talkLines(), s().talkPlan()]
    const film = theirs().at(-1)!
    s().begin()
    for (const by of [40, 200, 420]) {
      s().trimClipEnd(film.id, clipEnd(film) - by)
      expect([s().talkLines() === lines, s().talkPlan() === plan], `${by}`).toEqual([true, true])
    }
    s().setTalkLook({ letters: 'typed' })
    expect(s().talkLook().letters).toBe('typed')
    expect(s().talkPlan()).not.toBe(plan)
    s().commit()
    await rest()
    expect(s().talkLines().length).toBeLessThan(lines.length)
    expect(s().talkPlan().posters).toBeLessThan(plan.posters)
  })
  it('the line that is said stays through the rest after it', async () => {
    await hearFilm()
    const [one, two] = rows()
    s().setPlayhead(0)
    expect(s().talkHere()).toBeNull()
    for (const frame of [one.from, one.to - 1, two.from - 1]) {
      s().setPlayhead(frame)
      expect(s().talkHere()).toBe(one.pick.id)
    }
    const last = rows()[rows().length - 1]
    s().setPlayhead(last.to + 10)
    expect(s().talkHere()).toBe(last.pick.id)
    s().setPlayhead(last.to + 40)
    expect(s().talkHere()).toBeNull()
    s().goToTalkLine(two.pick.id)
    expect(s().playhead).toBe(two.from)
    expect(s().talkHere()).toBe(two.pick.id)
  })
  it('its sound off is told and put on again; one part somebody muted stays muted', async () => {
    const p = await built()
    expect(s().talkQuiet()).toBe(false)
    const [talk] = theirs()
    s().update((q) => takeOut(q, 300, 301))
    const cough = theirs()[1].id
    s().update((q) => ({ ...q, clips: q.clips.map((c) => (c.id === cough ? { ...c, muted: true } : c)), tracks: q.tracks.map((t) => (t.id === talk.trackId ? { ...t, muted: true } : t)) }))
    expect(s().talkQuiet()).toBe(true)
    expect(linesOn().size).toBe(linesOn(p).size)
    s().turnTalkSoundOn()
    expect(s().talkQuiet()).toBe(false)
    expect(now().clips.find((c) => c.id === cough)!.muted).toBe(true)
    s().update((q) => ({ ...q, clips: q.clips.map((c) => (theirs(q).includes(c) ? { ...c, volume: 0 } : c)) }))
    expect(s().talkQuiet()).toBe(true)
    s().turnTalkSoundOn()
    expect(s().talkQuiet()).toBe(false)
    expect(theirs().every((c) => c.volume === 1 && !c.muted)).toBe(true)
  })
  it('nobody in the picture is said, and without the finder a label keeps off where a head would be', async () => {
    world.looks = null
    await hearFilm()
    expect(s().talkNobody()).toBe(true)
    world.because = 'finder'
    expect(s().talkNobody()).toBe(false)
    const { pick: { id } } = rows().find((r) => r.gets === 'nothing')!
    s().setGets(id, 'label')
    await rest()
    expect(s().talkPlaces(id).filter((p) => p.free).map((p) => p.name)).toEqual(['Under the chin'])
    await press(s().buildTalk())
    expect(linesOn().has(id)).toBe(true)
    // A place where a head would be is nobody's: the captions do not go by it.
    expect(now().talk!.lines.some((l) => 'heads' in l)).toBe(false)
  })
  it('a head that was found stays with its line in the project, where every caption is drawn from, and is no step of its own', async () => {
    await hearFilm()
    const before = steps()
    await rest()
    const lines = now().talk!.lines
    // A poster that shows nobody waits for no look, and one that is not needed is not taken.
    const looked = (l: TalkPick): boolean => l.gets === 'label' || (l.gets === 'poster' && l.pictures!.some((p) => 'asset' in p))
    expect(lines.filter(looked).length).toBeGreaterThan(4)
    expect(looked(lines[0]) && looked(lines[lines.length - 1])).toBe(true)
    for (const l of lines) expect(l.heads, l.gets).toEqual(looked(l) ? [{ x: 0.18, y: 0.12, width: 0.6, height: 0.4 }] : undefined)
    expect(steps()).toBe(before)
    s().refreshTalk(true)
    await rest()
    expect(now().talk!.lines).toBe(lines)
  })
})

it('an Undo that takes back what was chosen in a tile that is shut says so, and one of the timeline does not', async () => {
  await hearFilm()
  s().setGets(rows()[3].pick.id, 'poster')
  await rest()
  await press(s().buildTalk())
  useEditor.setState({ shelfTool: 'upload', notices: [] })
  s().undo()
  expect(notices()).toEqual([])
  s().undo()
  expect(notices()).toEqual([LINES_TAKEN_BACK])
  // What 3dit had chosen by itself is no loss, and what was heard is.
  useEditor.setState({ shelfTool: 'narration', notices: [], past: [], project: { ...now(), talk: undefined } })
  s().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, volume: 0.9 })) }))
  await rest()
  useEditor.setState({ shelfTool: 'upload' })
  s().undo()
  expect(notices()).toEqual([])
  open({ ...now(), transcripts: {}, talk: undefined })
  await press(s().hearTalk())
  useEditor.setState({ shelfTool: 'upload' })
  s().undo()
  expect(notices()).toEqual([LINES_TAKEN_BACK])
})
it('the two pages of Narration wait for one another', async () => {
  await hearFilm()
  s().refreshPosters(true)
  world.printGate = new Promise<void>(() => undefined)
  const go = s().buildTalk()
  await rest(300)
  s().typePosterWords('She said yes')
  await rest()
  await s().buildPosters()
  expect(notices()).toEqual(['Wait for My video to finish'])
  s().cancelTalk()
  await press(go)
  world.printGate = null
  useEditor.setState({ notices: [] })
  await press(s().buildPosters())
  expect(now().clips.some((c) => c.poster && !c.poster.talk)).toBe(true)
  await press(s().buildTalk())
  expect(laid().length).toBeGreaterThan(0)
  expect(now().clips.filter((c) => c.poster && !c.poster.talk).length).toBeGreaterThan(0)
})
