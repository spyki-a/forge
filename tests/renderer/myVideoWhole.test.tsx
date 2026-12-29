import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { goneBefore, pausesOf } from '@shared/posters/pauses'
import { linesBehind } from '@shared/posters/talkFollow'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { clipEnd, isPropSound, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { saidWithPauses, WITH_PAUSES, type Said } from '../fixtures/posters/pauses'
import { heard, lipsOff, SAID, takeOut } from '../fixtures/posters/talk'
import type { TalkRow } from '../../src/renderer/src/talk'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * "My video" whole: its page (MyVideo.tsx) on the real store (talk.ts) with
 * the real pictures (posterPictures.ts), which both pages of Narration share.
 * Only main is played (postersMain.ts). Each of the three has a test of its
 * own with the others played, and what is between them is here.
 */
vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = { ...real.useCatalog }
  return { ...real, useCatalog: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/posterCanvas', () => ({ pictureAt: () => null, wantPictures: () => () => undefined, drawPoster: () => null, drawPicture: () => undefined }))
vi.mock('../../src/renderer/src/components/ui/CardCanvas', () => ({ CardCanvas: (face: object) => createElement('canvas', { 'data-face': face }) }))

const { HELD_UNTIL_BUILD, useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { Narration } = await import('../../src/renderer/src/components/tools/Narration')
const { ExportStrip } = await import('../../src/renderer/src/components/ExportStrip')
const { CLEAR_WAITS_MS, STAYS_AS_IT_WAS } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const now = (): Project => s().project
const helper = { state: 'ready', hello: { capabilities: Object.values(SIDECAR_METHODS), degraded: {} } }
const notices = (): string[] => s().notices.map((n) => n.text)
const theirs = (p: Project = now()): Clip[] => p.clips.filter((c) => !c.poster && !isPropSound(c))
const laid = (p: Project = now()): Clip[] => p.clips.filter((c) => c.poster?.talk)
const films = (p: Project = now()): MediaAsset[] => p.assets.filter((a) => a.cutout?.film)
const rows = (): readonly TalkRow[] => s().talkLines()

let main: PlayedMain
let m: Mounted
let says: () => Promise<Transcript>
/** Drawn and waited for until nothing more comes of it. */
async function rest(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    m.render()
    await vi.advanceTimersByTimeAsync(400)
  }
  m.render()
}
const has = (el: El, name: string, value?: unknown): boolean => name in el.props && (value === undefined || el.props[name] === value)
const all = (name: string, value?: unknown): El[] => m.all().filter((el) => has(el, name, value))
const one = (name: string, value?: unknown): El => {
  const found = all(name, value)
  if (found.length !== 1) throw new Error(`${found.length} of ${name} ${String(value ?? '')}`)
  return found[0]
}
const said = (text: string): boolean => m.all().some((el) => wordsOf(el).includes(text))
const foot = (): string => wordsOf(one('data-poster-foot'))
const click = (el: El): void => {
  if (el.props.disabled) throw new Error('disabled')
  fire(m, el, 'onClick', { detail: 1, target: null, currentTarget: null, stopPropagation: () => undefined })
}
const video = (name: string, text = SAID): MediaAsset => ({
  ...photoAt(name), id: 'film', path: `/videos/${name}.mp4`, name: `${name}.mp4`, kind: 'video', durationFrames: Math.ceil((heard('film', text).durationMs / 1000 + 1) * 30), width: 1080, height: 1920, fps: 30, hasAudio: true
})
/** Another name in each test: what the store knows of a file it keeps for as long as the app is open. */
let nth = 0

async function open(project = openProject(), text = SAID): Promise<void> {
  m?.unmount()
  s().stopTalk()
  s().stopPosters()
  const name = `selfie-${(nth += 1)}`
  main.forge.probe = async () => ({ assets: [video(name, text)], failed: [] })
  main.forge.pickMedia = async () => [`/videos/${name}.mp4`]
  says = async () => heard('film', text)
  useEditor.setState({
    ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '16:9',
    helperStatus: helper as never, speechModel: { present: true } as never
  })
  m = mountTree(createElement(Narration), (el) => (has(el, 'data-card-scroll') ? { scrollTop: 0, querySelectorAll: () => [], querySelector: () => null, closest: () => null } : el.type === 'textarea' ? { value: el.props.value, focus: () => undefined, setSelectionRange: () => undefined } : null))
  await rest()
}
/** By the page's own presses, up to the lines. */
async function hear(): Promise<void> {
  click(one('data-narration-video'))
  await rest()
  click(one('data-talk-add'))
  await rest()
  click(one('data-talk-hear'))
  await rest()
}
/** A talk with eight long pauses in it that are worth a cut. */
async function hearPaused(script?: string): Promise<Said> {
  const talk = saidWithPauses('film', script)
  await open()
  const film = { ...video(`selfie-${nth}`), durationFrames: Math.floor(talk.seconds * 30) }
  main.forge.probe = async () => ({ assets: [film], failed: [] })
  main.levels.set(film.path, talk.levels)
  says = async () => talk.transcript
  await hear()
  return talk
}
async function build(): Promise<void> {
  click(one('data-talk-build'))
  await rest()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  main.forge.transcribe = async () => says()
  main.forge.cancelTranscribe = async () => undefined
  stubPage(main)
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1))
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  vi.stubGlobal('IntersectionObserver', class { observe(): void {} disconnect(): void {} })
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
})
afterEach(async () => {
  m?.unmount()
  s().stopTalk()
  s().stopPosters()
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('My video, by its own presses', () => {
  it('from no video to a film with its posters, and Clear gives the video back', async () => {
    main.person = { present: false, bytes: 249_537 }
    await open()
    click(one('data-narration-video'))
    await rest()
    expect(one('data-talk-at').props['data-talk-at']).toBe('no-video')
    click(one('data-talk-add'))
    await rest()
    expect(one('data-talk-at').props['data-talk-at']).toBe('unheard')
    expect(said('The person finder, 0.2\u00a0MB, comes with it.')).toBe(true)
    const own = theirs()
    expect(own).toHaveLength(1)

    let let_go = (): void => undefined
    const there = heard('film')
    says = () => new Promise((go) => (let_go = () => go(there)))
    click(one('data-talk-hear'))
    await rest(2)
    expect([one('data-talk-at').props['data-talk-at'], said('Listening to what you say'), main.person.present]).toEqual(['hearing', true, true])
    // The lines are there before anybody was looked for: no row says that something is wrong with it.
    main.holding.add(now().assets[0].name.replace('.mp4', ''))
    let_go()
    await rest()
    expect(rows()).toHaveLength(12)
    expect(said('Finding you in part 1 of ')).toBe(true)
    expect(all('data-poster-problem').map(wordsOf)).toEqual([])
    expect([foot(), one('data-talk-build').props.disabled]).toEqual([expect.stringMatching(/^Build \d posters, \d labels?/), false])
    main.holding.clear()
    main.held.forEach((go) => go())
    await rest(12)
    expect(s().talkFinding).toBeNull()
    const plan = s().talkPlan()
    expect(plan).toMatchObject({ problem: null, stands: false })
    expect(all('data-poster-problem')).toEqual([])
    // Each poster has its small picture, made from the still of its own stretch.
    const wants = rows().filter((r) => r.gets === 'poster').map((r) => s().talkPoster(r.pick.id)).flatMap((got) => (got.ok ? got.poster.prints : []))
    expect(wants.length).toBeGreaterThan(2)
    expect(wants.map((want) => s().posterPrint(want)).filter((file) => file === null)).toEqual([])

    let print = (): void => undefined
    main.printGate = new Promise((go) => (print = go))
    click(one('data-talk-build'))
    // Its own Build from the first moment, with its own Stop: nothing of the other page's.
    expect(foot()).toBe('Starting…Stop')
    await rest(2)
    expect(foot()).toMatch(/^Printing/)
    expect([all('data-talk-stop').length, all('data-talk-build').length, s().talkWork!.at, notices()]).toEqual([1, 0, 0, []])
    print()
    main.printGate = null
    await rest()
    expect(notices()).toEqual([])
    expect(foot()).toContain('placed over your video, as ordinary clips.')
    expect(new Set(laid().map((c) => c.poster!.line)).size).toBe(plan.posters + plan.labels)
    expect(films().length).toBeGreaterThan(1)
    expect(films().every((a) => a.path.startsWith('/prints/') && a.matte !== undefined)).toBe(true)
    expect([lipsOff(now()), linesBehind(now()).size, s().talkToTell(), theirs()]).toEqual([[], 0, null, own])
    expect(s().talkPlan().problem).toBe(NOTHING_CHANGED)
    expect(s().past.length).toBe(3)

    await vi.advanceTimersByTimeAsync(CLEAR_WAITS_MS)
    click(one('data-talk-clear'))
    await rest()
    expect([laid(), films(), theirs()]).toEqual([[], [], own])
    expect(rows()).toHaveLength(12)
    expect(all('data-talk-clear')).toEqual([])
  })

  it('one press cuts its long pauses, before the Build or after it, and Undo has them back', async () => {
    await hearPaused()
    const line = (): string[] => all('data-talk-pauses').map(wordsOf)
    const long = (): string | undefined => m.all().map(wordsOf).find((text) => /^\d:\d\d on the timeline$/.test(text))
    const found = ['8 long pauses. Without them your video is 6 seconds shorter.Cut them']
    expect([line(), long()]).toEqual([found, '0:39 on the timeline'])
    const steps = s().past.length
    const whole = long()
    click(one('data-talk-cut'))
    await rest()
    const gone = '8 long pauses cut. Your video is 6 seconds shorter.'
    expect([line(), long(), s().past.length]).toEqual([[], '0:32 on the timeline', steps + 1])
    expect(foot()).toContain(gone)
    s().undo()
    await rest()
    expect([line(), long(), foot().includes(gone)]).toEqual([found, whole, false])

    await build()
    expect(line()).toEqual(found)
    const lines = new Set(laid().map((c) => c.poster!.line))
    click(one('data-talk-cut'))
    await rest()
    expect([line(), foot().includes(gone), notices()]).toEqual([[], true, []])
    expect([lipsOff(now()), linesBehind(now()).size, new Set(laid().map((c) => c.poster!.line))]).toEqual([[], 0, lines])
    // Nothing is left to be done: what stands is what a Build would lay.
    expect(s().talkToTell()).toBeNull()
  })

  it('and the posters of the other page go with what is said under them, each part of them', async () => {
    // One of its pauses is so short that all of what goes of it is over before a big word lands.
    const { levels } = await hearPaused(WITH_PAUSES.replace('|0.9', '|0.75'))
    s().typePosterWords('The light was perfect\nTake a photo\nBest day ever\nShe said yes\nGood light is free')
    s().settlePosters(true)
    await Promise.all([s().buildPosters(), rest(12)])
    const typed = (p: Project): Clip[] => p.clips.filter((c) => c.poster && !c.poster.talk)
    const pauses = (p: Project): ReturnType<typeof pausesOf>['goes'] => pausesOf(p, new Map([['film', levels]])).goes
    // They are laid behind the video, and somebody takes them over it, the first one to where that pause goes.
    const by_ = Math.min(...typed(now()).map((c) => c.start)) - pauses(now()).find((g) => g.to - g.from < 13)!.from
    s().update((p) => ({ ...p, clips: p.clips.map((c) => (c.poster ? { ...c, start: c.start - by_ } : c)) }))
    const before = now()
    const goes = pauses(before)
    // Under some of them a part of a pause goes before their big word lands.
    const ground = (c: Clip): Clip => typed(before).find((o) => o.poster!.line === c.poster!.line && o.poster!.part === 'ground')!
    const by = ({ start }: Clip): number => start - goneBefore(goes, start)
    expect(typed(before).filter((c) => by(c) !== by(ground(c))).length).toBeGreaterThan(0)
    click(one('data-talk-cut'))
    await rest()
    const went = (c: Clip): number[] => [c.start, clipEnd(c)]
    expect(typed(now()).map((c) => [c.poster!.part, ...went(c)])).toEqual(typed(before).map((c) => [c.poster!.part, ...went(c).map((at) => goneBefore(goes, at))]))
  })

  it('without the person finder all of the picture is printed, and its press cuts the person out of posters nobody chose', async () => {
    main.person = { present: false, bytes: 249_537 }
    main.fetchFails = new Error('Cancelled')
    await open()
    await hear()
    await rest(10)
    expect(said('To cut you out of it, 3dit needs the person finder.')).toBe(true)
    const you = (): TalkRow[] => rows().filter((r) => r.gets === 'poster' && r.pick.pictures?.some((p) => 'asset' in p))
    const cuts = (): string[] => you().flatMap((r) => {
      const got = s().talkPoster(r.pick.id)
      return got.ok ? got.poster.prints.map((want) => want.cut) : ['none']
    })
    expect(new Set(cuts())).toEqual(new Set(['whole']))
    const kept = you()[0].pick.id
    s().setTalkDesign(kept, you()[0].pick.design!)
    const before = new Map(you().map((r) => [r.pick.id, r.pick.design]))
    main.fetchFails = null
    click(one('data-person-get'))
    await rest(12)
    expect(all('data-person-get')).toEqual([])
    expect(new Set(cuts())).toContain('subject')
    expect(cuts()).not.toContain('none')
    // What a hand chose stays, and the others have the design they would have had.
    expect(you().find((r) => r.pick.id === kept)!.pick.design).toBe(before.get(kept))
    expect(you().filter((r) => before.get(r.pick.id) !== r.pick.design).length).toBeGreaterThan(0)
    await build()
    expect(films().filter((a) => a.cutout!.cut === 'subject').length).toBeGreaterThan(0)
  })

  it('with the finder gone a poster that stands keeps the person it has, the rest is built, and that is said', async () => {
    await open()
    await hear()
    await rest(8)
    await build()
    const built = now()
    const first = laid().find((c) => c.poster!.part === 'picture' && films().some((a) => a.id === c.assetId))!
    main.person = null
    // Pulled longer by hand, it needs frames that its film has not: they would be printed.
    s().trimClipEnd(first.id, clipEnd(first) + 20)
    await rest()
    expect(notices()).toEqual([HELD_UNTIL_BUILD])
    useEditor.setState({ notices: [] })
    expect(s().talkPlan().problem).toBeNull()
    const [bare] = rows().filter((r) => r.gets === 'nothing')
    s().setGets(bare.pick.id, 'poster')
    s().setTalkPictures(bare.pick.id, [])
    await rest()
    await build()
    expect(notices()).toEqual([`To cut the person out, 3dit needs the AI helper. ${STAYS_AS_IT_WAS}`])
    expect(laid().some((c) => c.poster!.line === bare.pick.id)).toBe(true)
    expect(laid().filter((c) => c.poster!.line === first.poster!.line && c.poster!.part === 'picture').every((c) => built.assets.some((a) => a.id === c.assetId))).toBe(true)
    // Nothing else is new: then only that is said, and the page goes on telling it.
    const { clips } = now()
    useEditor.setState({ notices: [] })
    await vi.advanceTimersByTimeAsync(1000)
    await build()
    expect([notices(), now().clips]).toEqual([['To cut the person out, 3dit needs the AI helper. Nothing was placed.'], clips])
    expect(s().talkToTell()).not.toBeNull()
    // It is here again.
    main.person = { present: true, bytes: 249_537 }
    await build()
    expect([lipsOff(now()), s().talkToTell()]).toEqual([[], null])
  })

  it('a video that cannot be read now says so in its rows, Build stays pressable and reads it again', async () => {
    await open()
    main.unread.set(`selfie-${nth}`, 'failed')
    await hear()
    await rest(10)
    const problems = all('data-poster-problem').map(wordsOf)
    expect(problems.length).toBeGreaterThan(0)
    expect(new Set(problems)).toEqual(new Set(['This video could not be read']))
    expect(one('data-talk-build').props.disabled).toBe(false)
    await build()
    expect([laid(), s().postersBuilding, s().talkWork]).toEqual([[], false, null])
    expect(notices()).toEqual([expect.stringMatching(/^The line at 0:\d\d: this video could not be read\.$/)])
    main.unread.clear()
    useEditor.setState({ notices: [] })
    await build()
    await rest()
    expect(notices()).toEqual([])
    expect(laid().length).toBeGreaterThan(0)
  })

  it('while it prints, the typed page waits for it by its name, and the other way round', async () => {
    await open()
    s().typePosterWords('The light was perfect\nShe said yes')
    s().settlePosters(true)
    await hear()
    await rest(8)
    let print = (): void => undefined
    main.printGate = new Promise((go) => (print = go))
    click(one('data-talk-build'))
    await rest(2)
    click(one('title', 'Back to the choice. Your lines stay.'))
    m.render()
    click(one('data-narration-open'))
    await rest(2)
    expect(foot()).toContain('Wait for My video to finish')
    expect([all('data-poster-stop').length, one('data-poster-build').props.disabled]).toEqual([0, true])
    void s().buildPosters()
    await rest(1)
    expect(notices()).toEqual(['Wait for My video to finish'])
    s().undo()
    expect([s().talkWork, laid()]).toEqual([null, []])
    print()
    await rest()
    expect(laid()).toEqual([])

    main.printGate = new Promise((go) => (print = go))
    click(one('data-poster-build'))
    await rest(2)
    click(one('title', 'Back to the choice. Your lines stay.'))
    m.render()
    click(one('data-narration-video'))
    await rest(2)
    expect(foot()).toContain('Wait for My words, my photos to finish')
    expect([all('data-talk-stop').length, one('data-talk-build').props.disabled]).toEqual([0, true])
    print()
    main.printGate = null
    await rest()
    expect(now().clips.some((c) => c.poster && !c.poster.talk)).toBe(true)
  })

  it('EXPORT says how many are from before the last change, and goes on', async () => {
    await open()
    await hear()
    await rest(8)
    await build()
    const renders: unknown[] = []
    Object.assign(main.forge, { encoders: async () => [{ id: 'libx264', ok: true }], chooseExportPath: async () => '/out/film.mp4', startRender: async (request: unknown) => void renders.push(request) })
    const press = async (): Promise<string[]> => {
      useEditor.setState({ notices: [] })
      const strip = mountTree(createElement(ExportStrip))
      const go = strip.all().find((el) => el.type === 'button' && wordsOf(el).trim() === 'Export')!
      fire(strip, go, 'onClick')
      await vi.advanceTimersByTimeAsync(500)
      strip.unmount()
      // No card is drawn here, and each says so.
      return notices().filter((text) => !text.startsWith('A card could not'))
    }
    expect([await press(), renders.length]).toEqual([[], 1])
    const poster = laid().find((c) => c.poster!.part === 'picture' && films().some((a) => a.id === c.assetId))!
    const line = rows().find((r) => r.pick.id === poster.poster!.line)!
    s().setTalkWords(line.pick.id, `${line.text} Always.`)
    await rest()
    expect([await press(), renders.length]).toEqual([['1 poster is from before your last change. Press Build again in My video.'], 2])
  })

  it('a typed Build with a video in it prints that one, and leaves the films of the talk as they are', async () => {
    await open()
    await hear()
    await rest(8)
    await build()
    const talk = laid()
    const had = films()
    s().typePosterWords('The light was perfect\nShe said yes')
    s().settlePosters(true)
    const [line] = s().posterList().lines
    s().setPosterPictures(line.id, [{ asset: 'film' }])
    // The person's hand on the talk, which only the talk's own Build answers.
    s().update((p) => takeOut(p, talk[0].start + 12, talk[0].start + 30))
    await rest()
    const cut = laid()
    const asks = main.prints.length
    await Promise.all([s().buildPosters(), rest()])
    expect(notices()).toEqual([])
    expect(now().clips.filter((c) => c.poster && !c.poster.talk).map((c) => c.poster!.line)).toContain(line.id)
    expect(laid()).toEqual(cut)
    const asked = main.prints.slice(asks).filter((r) => r.for === 'posters').flatMap((r) => r.prints).filter((ask) => ask.film)
    expect(asked).toHaveLength(1)
    expect(had.every((a) => now().assets.includes(a) || !cut.some((c) => c.assetId === a.id))).toBe(true)
  })
})
