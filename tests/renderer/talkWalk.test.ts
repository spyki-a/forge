import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { captionFrameAt } from '@shared/captions/placement'
import { captionClips, wordsRest } from '@shared/captions/quiet'
import { resolveStyle } from '@shared/captions/style'
import { captionsTold, captionTrack } from '@shared/captions/timeline'
import { byItself, hearLines, talkTrack, unsureIn } from '@shared/posters/talk'
import { readInputs } from '@shared/posters/inputs'
import { linesBehind } from '@shared/posters/talkFollow'
import { joinsOthers, plain, wordsOf } from '@shared/posters/words'
import { sourceFrameAt } from '@shared/render/speed'
import { clipEnd, clipsOnTrack, isPropSound, splitClip, type Clip, type Project } from '@shared/timeline'
import { laidOnEachOther, pausedAt, saidWithPauses, wordsLost } from '../fixtures/posters/pauses'
import { heard, lipsOff, SAID, takeOut } from '../fixtures/posters/talk'
import type { PlayedPictures } from './talkPictures'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * "My video" in the real store, walked by chance: the talk cut, trimmed, sped
 * up, moved and muted, lines given a poster, a label or nothing and put right,
 * Build, Clear and another look between them, posters of typed lines beside
 * them, Undo and Redo. After every press the rules a person would name are
 * read: their own clips are as they would be with no poster there, no person on
 * a poster says other words than those that are heard unless it is told, no
 * caption says a word of a line that has a poster or a label, a Build lays as
 * many as the page said, nothing 3dit chose by itself shows a word that was not
 * heard clearly or a list's number alone, and what one page does leaves the
 * other's posters alone. The captions say each line that has no poster or label
 * in the words its row has, typed or heard. In half of the walks some words are not heard clearly,
 * and in some of those nothing but "Third" of a line.
 * The same walks every time: a fault is told with the presses that made it.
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

const TALKS = [
  SAID,
  'Do you still shoot in daylight only? I did that for ten years. Then a storm came at noon. We had one lamp and an umbrella. Those were the best pictures of the day. So buy one lamp. Learn it well. It is $90 and it fits in a coat. And if it rains, stay outside.',
  'My first cake fell on the floor. Nobody laughed. The bride took a fork and sat down beside it. We ate it from the floor, all forty of us. That is how I learned what a party is. Not the cake. The people. So now I bake two of them.',
  'We walked for three days and we saw nobody at all, only birds and a river that was green in the morning and black at night, and on the last evening a dog came out of the trees and sat down with us. We gave it bread. It stayed. Its name is Monday.'
]
const WALKS = 40
const PRESSES = 26

const world = played.pictures as PlayedPictures
let main: PlayedMain
const s = useEditor.getState
const now = (): Project => s().project
const rest = (ms = 700): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
/** Chance that is the same every time (mulberry32). */
const chanceOf = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const oneOf = <T,>(all: readonly T[], r: number): T => all[Math.floor(r * all.length)]
const theirs = (p: Project): Clip[] => p.clips.filter((c) => !c.poster && !isPropSound(c))
const ofTalk = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.talk)
const typed = (p: Project): Clip[] => p.clips.filter((c) => c.poster && !c.poster.talk)
const pieces = (p: Project): Clip[] => theirs(p).filter((c) => c.assetId === 'film').sort((a, b) => a.start - b.start)
const bare = (p: Project): Project => ({ ...p, clips: theirs(p) })

const CUT_THEM = 'the long pauses cut'
type Edit = (p: Project) => Project
type Press = { name: string; edit?: Edit; go?: () => unknown; page?: 'talk' | 'typed' }
/** Edits of the talk that a hand makes on the timeline: nothing of the posters is in them. */
function edits(r: () => number): Press[] {
  const p = now()
  const own = pieces(p)
  if (own.length === 0) return []
  const end = clipEnd(own[own.length - 1])
  const at = Math.floor(r() * end)
  const long = 4 + Math.floor(r() * 40)
  const piece = oneOf(own, r())
  const by = Math.floor(r() * 40)
  const behind = (from: number, add: number): Edit => (q) => ({ ...q, clips: q.clips.map((c) => (!c.poster && !isPropSound(c) && c.assetId === 'film' && c.start >= from ? { ...c, start: c.start + add } : c)) })
  return [
    { name: `out ${at} to ${at + long}`, edit: (q) => takeOut(q, at, at + long) },
    { name: `S ${at}`, edit: (q) => ({ ...q, clips: q.clips.flatMap((c) => (!c.poster && !isPropSound(c) && c.start < at && clipEnd(c) > at ? splitClip(c, at)!.map((half, i) => (i === 0 ? half : { ...half, id: `s-${at}-${long}-${own.length}` })) : [c])) }) },
    ...(piece.duration > by + 10 ? [{ name: `end in ${piece.id} ${by}`, edit: (q: Project) => ({ ...q, clips: q.clips.map((c) => (c.id === piece.id ? { ...c, duration: c.duration - by } : c)) }) }] : []),
    { name: `moved ${by}`, edit: behind(0, by) },
    ...(piece.speed === undefined && piece.duration > 60 ? [{ name: `faster ${piece.id}`, edit: (q: Project) => behind(piece.start + 1, Math.floor(piece.duration / 1.25) - piece.duration)({ ...q, clips: q.clips.map((c) => (c.id === piece.id ? { ...c, speed: 1.25, duration: Math.floor(c.duration / 1.25) } : c)) }) }] : []),
    ...[1, 1.4, 3].map((scale) => ({ name: `zoom ${scale}`, edit: (q: Project): Project => ({ ...q, clips: q.clips.map((c) => (!c.poster && !isPropSound(c) && c.assetId === 'film' ? { ...c, transform: { ...c.transform, scale, y: (scale - 1) * 0.3 } } : c)) }) })),
    { name: `muted ${piece.id}`, edit: (q) => ({ ...q, clips: q.clips.map((c) => (c.id === piece.id ? { ...c, muted: !c.muted } : c)) }) },
    ...(own.length > 2 ? [{ name: `gone ${piece.id}`, edit: (q: Project) => ({ ...q, clips: q.clips.filter((c) => c.id !== piece.id) }) }] : [])
  ]
}
function presses(r: () => number): Press[] {
  const row = oneOf(s().talkLines(), r())
  const word = oneOf(['light', 'cake', 'never', 'March'], r())
  const talk: Press[] = row ? [
    { name: `gets ${row.pick.id}`, go: () => s().setGets(row.pick.id, oneOf(['poster', 'label', 'nothing', 'poster'] as const, r())), page: 'talk' },
    { name: 'a word right', go: () => s().setTalkWords(row.pick.id, row.text.split(' ').map((w, i) => (i === 1 ? word : w)).join(' ')), page: 'talk' },
    { name: 'looked at', go: () => s().setTalkWords(row.pick.id, row.text), page: 'talk' },
    { name: 'more words', go: () => s().setTalkWords(row.pick.id, `${row.text} ${word}`), page: 'talk' },
    { name: 'big', go: () => s().setTalkBig(row.pick.id, { from: 0, count: 1 }), page: 'talk' },
    { name: 'words only', go: () => s().setTalkPictures(row.pick.id, []), page: 'talk' },
    { name: 'itself', go: () => s().setTalkPictures(row.pick.id, [{ asset: row.asset, from: row.pick.said.from / 1000 }]), page: 'talk' },
    { name: 'again', go: () => s().remakeTalk(row.pick.id), page: 'talk' }
  ] : []
  const build: Press = { name: 'Build', go: () => s().buildTalk(), page: 'talk' }
  return [
    ...edits(r), ...talk, build, build, build,
    ...Array.from({ length: 4 }, () => ({ name: CUT_THEM, go: () => s().cutPauses() })),
    { name: 'turned', go: () => s().setAspect(now().settings.width > now().settings.height ? '9:16' : '16:9') },
    { name: 'Clear', go: () => s().clearTalk(), page: 'talk' },
    { name: 'look', go: () => s().setTalkLook({ accent: oneOf(['#2442e6', '#e5281e', '#0f6a4a'], r()) }), page: 'talk' },
    { name: 'typed', go: () => s().typePosterWords(oneOf(['The light was perfect\nShe said yes', 'We opened our cafe in March', ''], r())), page: 'typed' },
    { name: 'typed Build', go: () => s().buildPosters(), page: 'typed' },
    { name: 'typed Clear', go: () => s().clearPosters(), page: 'typed' }
  ]
}

/** What is wrong with it, in words, or nothing. */
function wrongWith(p: Project): string[] {
  const out: string[] = []
  if (new Set(p.clips.map((c) => c.id)).size !== p.clips.length) out.push('two clips of one name')
  for (const c of p.clips) if (c.duration < 1 || c.start < 0 || !Number.isInteger(c.start) || !Number.isInteger(c.duration) || !p.assets.some((a) => a.id === c.assetId) || !p.tracks.some((t) => t.id === c.trackId)) out.push(`${c.id} is no clip`)
  for (const track of p.tracks) {
    const on = p.clips.filter((c) => c.trackId === track.id && c.poster?.talk).sort((a, b) => a.start - b.start)
    on.slice(1).forEach((c, i) => c.poster!.line === on[i].poster!.line && c.start < clipEnd(on[i]) && out.push(`${c.id} lies on ${on[i].id}`))
  }
  const off = new Set(lipsOff(p).map((at) => at.split(' ')[0]))
  const behind = linesBehind(p)
  if ([...off].some((line) => !behind.has(line))) out.push(`the lips of ${off.size} are off and ${behind.size} are told`)
  const said = new Map((p.talk ? hearLines(p, p.talk.lines, () => 'none') : { words: [], lines: [] }).lines.map((l) => [l.pick.id, l]))
  for (const [line, of] of new Map(ofTalk(p).map((c) => [c.poster!.line, c.poster!.of]))) {
    const text = said.get(line)?.text
    if (text === undefined) out.push(`${line} is said no more`)
    else if (text !== readInputs(of)!.line && !behind.has(line)) out.push(`${line} shows other words and nothing tells it`)
  }
  return out
}

/** What 3dit chose by itself and nobody could have heard: a doubted word, or nothing but the number of a list. */
function notHeard(p: Project): string[] {
  const heard = p.talk ? hearLines(p, p.talk.lines, () => 'none') : null
  return (heard?.lines ?? []).flatMap((line) => {
    const { gets = 'nothing', id } = line.pick
    const unsure = unsureIn(heard!.words, line)
    if (gets === 'nothing' || !byItself(line.pick) || unsure.size === 0) return []
    const shows = wordsOf(line.text)
    const counts = /^(?:first|second|third)$/i.test(plain(shows[0])) ? 1 : 0
    return shows.length === counts || shows.some((word, i) => i >= counts && unsure.has(i) && !joinsOthers(plain(word))) ? [`${gets} of ${id}: ${line.text}`] : []
  })
}

/** The words a caption shows of lines that have a poster or a label. */
function saidTwice(p: Project): string[] {
  const track = captionTrack(p)?.id
  if (!track) return []
  const lines = new Set(ofTalk(p).filter((c) => c.text).map((c) => c.poster!.line))
  return captionClips(p, track).flatMap((c) => (p.transcripts[c.assetId]?.words ?? []).flatMap((w) => {
    const [middle, at] = [(w.startMs + w.endMs) / 2, captionFrameAt(c, (w.startMs + w.endMs) / 2, p.settings.fps)]
    const line = p.talk!.lines.find(({ id, said }) => lines.has(id) && middle >= said.from && middle < said.to)
    return line && at !== null && at > c.start && at < clipEnd(c) ? [`${w.text} of ${line.id}`] : []
  }))
}

/** The lines that nothing stands on, and that the captions do not say in the words of their rows. */
function saidOther(p: Project): string[] {
  const track = captionTrack(p)?.id
  const { lines, words } = p.talk ? hearLines(p, p.talk.lines, () => 'none') : { lines: [], words: [] }
  if (!track || talkTrack(p)?.id !== track) return []
  const on = new Set(ofTalk(p).map((c) => c.poster!.line))
  const told = Object.values(captionsTold(p, resolveStyle('pop')).project.transcripts).flatMap((t) => t.words.map((w) => w.text)).join(' ')
  const rests = wordsRest(p, clipsOnTrack(p, track))
  return lines.flatMap(({ whole, pick, from, to }) => {
    const [begins, ends] = [words[from].at, words[to].to]
    // A poster that was moved by hand or by a cut stands over a part of it, and a clip over its end.
    const free = !on.has(pick.id) && !rests.some((r) => r.from < ends + 4 && r.to > begins - 4) && pick.words !== undefined
    return free && !` ${told} `.includes(` ${whole} `) ? [`${pick.id}: ${whole}`] : []
  })
}

/** The lines whose poster stands on the big words of theirs that are said. */
function bigSaidOn(p: Project): Set<string> {
  // Of "It is $90 and it fits" without its first two words "it" is said still.
  const spaced = (words: readonly string[]): string => ` ${words.map(plain).join(' ')} `
  const said = new Map((p.talk ? hearLines(p, p.talk.lines, () => 'none').lines : []).map((l) => [l.pick.id, spaced(wordsOf(l.whole))]))
  return new Set(ofTalk(p).flatMap(({ poster }) => {
    const { line, pick } = readInputs(poster!.of)!
    return said.get(poster!.line)?.includes(spaced(wordsOf(line).slice(pick.big!.from, pick.big!.from + pick.big!.count))) ? [poster!.line] : []
  }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
})
afterEach(async () => {
  s().stopTalk()
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
useEditor.subscribe((state, before) => {
  if (state.project === before.project || state.shelfTool !== 'narration') return
  state.refreshTalk()
  state.refreshPosters()
})

it('whatever is pressed, their clips are theirs, the lips go with the voice, and one page leaves the other alone', async () => {
  let builds = 0
  let waited = 0
  let own = 0
  let cuts = 0
  for (let walk = 0; walk < WALKS; walk++) {
    const r = chanceOf(walk * 7919 + 3)
    const text = TALKS[walk % TALKS.length]
    const doubted = walk % (2 * TALKS.length) < TALKS.length ? [] : text.split(' ').filter((_, i, all) => i % 7 === walk % 5 || (walk % 3 === 0 && all[i - 2] === 'Third,'))
    // In every other one there are long pauses, and the transcript is wrong about the words round each.
    const said = walk % 2 === 1 ? saidWithPauses('film', pausedAt(text, r), doubted) : null
    const words = said?.transcript ?? heard('film', text, doubted)
    const long = Math.ceil((words.durationMs / 1000 + 1) * 30)
    const p = openProject(['bust'], {})
    const film = { ...photoAt('film'), id: 'film', path: '/videos/film.mp4', name: 'film.mp4', kind: 'video' as const, durationFrames: long, width: 1080, height: 1920, fps: 30, hasAudio: true }
    const track = p.tracks.find((t) => t.kind === 'video')!.id
    s().stopTalk()
    const talk: Clip = { id: 'talk', assetId: 'film', trackId: track, start: 0, duration: long, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
    useEditor.setState({
      ...useEditor.getInitialState(), project: { ...p, assets: [...p.assets, film], clips: [talk], transcripts: { film: words } }, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16',
      helperStatus: { state: 'ready', hello: { capabilities: ['asr.transcribe'] } } as never, speechModel: { present: true } as never
    })
    world.clear()
    main.levels = new Map(said ? [[film.path, said.levels]] : [])
    s().refreshPosters(true)
    s().refreshTalk(true)
    await rest()
    const done: string[] = []
    const told = (what: string): string => `walk ${walk}: ${what} after ${done.join(' | ')}`
    for (let n = 0; n < PRESSES; n++) {
      const press = n === 0 ? { name: 'Build', go: () => s().buildTalk(), page: 'talk' as const } : oneOf(presses(r), r())
      const before = now()
      done.push(press.name)
      const steps = s().past.length
      if ('edit' in press && press.edit) {
        const { edit } = press
        // Half of them as a drag does it: a step, another one, and let go.
        if (r() < 0.4) {
          s().begin()
          s().update(edit)
          s().commit()
        } else s().update(edit)
        expect(theirs(now()), told('their clips are not what the edit made of them')).toEqual(theirs(edit(bare(before))))
        const big = bigSaidOn(now())
        expect([...bigSaidOn(before)].filter((line) => !big.has(line) && ofTalk(now()).some((c) => c.poster!.line === line)), told('big words stand that are not said')).toEqual([])
      } else {
        const go = Promise.resolve(press.go!())
        await rest(1500)
        await go
      }
      await rest()
      expect(wrongWith(now()), told('it is wrong')).toEqual([])
      expect(notHeard(now()), told('3dit chose what was not heard')).toEqual([])
      if (now().talk?.lines.some((l) => l.held)) waited++
      expect(saidOther(now()), told('the captions say other words than were typed')).toEqual([])
      if (now().talk?.lines.some((l) => l.words !== undefined && l.gets === 'nothing')) own++
      if (press.page) {
        expect(theirs(now()), told('their clips were touched')).toEqual(theirs(before))
        expect((press.page === 'talk' ? typed : ofTalk)(now()), told('the other page\'s posters were touched')).toEqual((press.page === 'talk' ? typed : ofTalk)(before))
      }
      if (press.name === CUT_THEM && now().clips !== before.clips) {
        cuts++
        // Of a word that a hand cut in its very middle the last part of a frame decides, and at another speed each piece rounds that by itself.
        const cutAt = pieces(before).flatMap((c) => [c.start, clipEnd(c)].map((at) => (sourceFrameAt(c, at) / 30) * 1000))
        const heardIn = (p: Project): string => hearLines(p, [], () => '').words.flatMap((w) => (cutAt.some((ms) => Math.abs(ms - (w.fromMs + w.toMs) / 2) < 1000 / 30) ? [] : [w.text])).join(' ')
        expect([s().past.length - steps, wordsLost(before, now(), said!), heardIn(now())], told('with the pauses more was cut')).toEqual([1, [], heardIn(before)])
        expect([theirs(now()).length === pieces(now()).length && laidOnEachOther(bare(before), bare(now())), s().talkPauses().at], told('the pauses are not cut')).toEqual([[], 'none'])
      }
      if (press.name === 'Build' && ofTalk(now()).length > 0 && s().talkSaid()) {
        builds++
        expect([lipsOff(now()), linesBehind(now()).size, s().talkToTell()], told('a Build left lips off')).toEqual([[], 0, null])
        const { notes, posters, labels } = s().talkPlan()
        expect(notes, told('a Build left something to be told')).toEqual([])
        expect(new Set(ofTalk(now()).map((c) => c.poster!.line)).size, told('the page counted others than were laid')).toBe(posters + labels)
        expect(saidTwice(now()), told('it is said twice')).toEqual([])
      }
      if (press.name === 'Clear' && !s().talkPlan().stands) expect(now().clips.some((c) => c.poster?.talk), told('Clear left some')).toBe(false)
      expect(s().postersBuilding, told('it builds for ever')).toBe(false)
      if (s().past.length > steps && r() < 0.3) {
        const after = now()
        s().undo()
        await rest()
        // A card that came back is drawn again, and what is found out lands with no step.
        const plain = (q: Project): unknown => JSON.parse(JSON.stringify({ ...q, talk: undefined, posters: undefined }, (key, value) => (key === 'version' ? undefined : value)))
        expect(plain(now()), told('Undo brought back another project')).toEqual(plain(before))
        if (r() < 0.5) {
          s().redo()
          await rest()
          expect(plain(now()), told('Redo brought another project')).toEqual(plain(after))
        }
      }
    }
  }
  expect(builds).toBeGreaterThan(WALKS)
  expect(waited).toBeGreaterThan(WALKS)
  expect(own).toBeGreaterThan(WALKS)
  expect(cuts).toBeGreaterThan(WALKS / 3)
}, 240_000)
