import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { clearPosters } from '@shared/posters/lay'
import { endedByPosters } from '@shared/posters/songWhole'
import { talkView } from '@shared/posters/talk'
import { addTrack, clipEnd, MAX_TRACKS, trackCount, type Clip, type Project } from '@shared/timeline'
import { builtTalk, filmed, takeOut } from '../fixtures/posters/talk'
import { catalog, FACES, openProject, photoAt, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * "My words, my photos" in a project that has the posters of a talk as well:
 * two lists over one timeline, and no press on one page touches the other's.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { CLEAR_WAITS_MS } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const theTalks = (p: Project = s().project): Clip[] => p.clips.filter((c) => c.poster?.talk)
const typed = (p: Project = s().project): Clip[] => p.clips.filter((c) => c.poster && !c.poster.talk)
const theirs = (p: Project = s().project): Clip[] => p.clips.filter((c) => !c.poster)
const press = async (go: Promise<void>): Promise<void> => {
  await rest()
  await go
}

let main: PlayedMain
let talk: Project
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
  const p = filmed()
  talk = builtTalk({ ...openProject(), tracks: p.tracks, clips: p.clips, transcripts: p.transcripts, assets: p.assets })
  useEditor.setState({ ...useEditor.getInitialState(), project: talk, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16' })
  s().refreshPosters(true)
})
afterEach(async () => {
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const WORDS = 'The light was perfect\nWe opened our cafe in March\nShe said yes'
async function buildTyped(): Promise<void> {
  s().typePosterWords(WORDS)
  await rest()
  await press(s().buildPosters())
}

describe('the typed list, beside the posters of a talk', () => {
  it('Build lays its own, and every clip of the talk is the one it was', async () => {
    await buildTyped()
    expect(new Set(typed().map((c) => c.poster!.line)).size).toBe(3)
    expect(theTalks()).toEqual(theTalks(talk))
    expect(s().project.talk).toBe(talk.talk)
    // A second press has nothing to do: the talk's posters are not posters whose lines are gone.
    expect(s().posterPlan().plan!.problem).toBe(NOTHING_CHANGED)
    expect(s().posterPlan().plan!.gone).toBe(0)
    expect(s().posterPlan()).toBe(s().posterPlan())
    expect(s().posterPlan().plan!.notes.join(' ')).not.toMatch(/gone/)
  })
  it('another look, one made again and Clear are its own alone, and Undo gives each back', async () => {
    await buildTyped()
    const built = s().project
    s().setPosterLook({ accent: '#2442e6' })
    await rest()
    expect(typed().some((c) => c.solid?.color === '#2442e6')).toBe(true)
    expect(theTalks()).toEqual(theTalks(talk))
    await press(s().remakePoster(s().posterList().lines[1].id))
    expect(theTalks()).toEqual(theTalks(talk))
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    expect(typed()).toEqual([])
    expect(theTalks()).toEqual(theTalks(talk))
    expect(theirs()).toEqual(theirs(talk))
    expect(s().project.assets.map((a) => a.id).sort()).toEqual(talk.assets.map((a) => a.id).sort())
    s().undo()
    expect(typed().length).toBeGreaterThan(0)
    expect(built.clips.length).toBe(s().project.clips.length)
  })
  it('with no typed poster there a look is only chosen, and a lock on a talk\'s track is none of its business', async () => {
    s().typePosterWords(WORDS)
    await rest()
    const track = theTalks()[0].trackId
    useEditor.setState({ project: { ...s().project, tracks: s().project.tracks.map((t) => (t.id === track ? { ...t, locked: true } : t)) } })
    s().setPosterLook({ accent: '#2442e6' })
    // At once: there is nothing to print for it.
    expect(s().project.posters!.look.accent).toBe('#2442e6')
    expect(s().posterWork).toBeNull()
    await rest()
    expect(s().posterLocked()).toBe(false)
    expect(theTalks()).toEqual(theTalks(talk))
  })
  it('a cut of the talk takes its posters along, in the edit\'s own step', () => {
    const second = theTalks().find((c) => c.poster!.part === 'picture' && talk.assets.find((a) => a.id === c.assetId)?.cutout?.film)!
    s().update((p) => takeOut(p, second.start - 40, second.start - 20))
    expect(s().past.length).toBe(1)
    expect(theTalks().filter((c) => c.poster!.line === second.poster!.line)[0].start).toBe(theTalks(talk).filter((c) => c.poster!.line === second.poster!.line)[0].start - 20)
    s().undo()
    expect(s().project).toBe(talk)
  })
  it('a gap closed on a track that parts of the talk\'s posters are on moves none of them, and it is said why', () => {
    const [first, second] = theTalks().flatMap((c) => {
      const next = theTalks().filter((o) => o.trackId === c.trackId && o.start > clipEnd(c)).sort((a, b) => a.start - b.start)[0]
      return next && next.poster!.line !== c.poster!.line && !theTalks().some((o) => o.trackId === c.trackId && o.start < next.start && clipEnd(o) > clipEnd(c)) ? [[c, next]] : []
    })[0]
    s().selectGapAt(first.trackId, second.start - 1)
    expect(s().selectedGap).not.toBeNull()
    s().rippleDeleteSelection()
    expect(s().project).toBe(talk)
    expect(s().past).toEqual([])
    expect(s().notices.map((n) => n.text)).toEqual(['The parts of a poster stay with their poster. Drag one to move it by itself.'])
    // What is the person's own on that track still closes up.
    const own: Clip = { ...theirs(talk)[0], id: 'own', assetId: 'asset-own', trackId: first.trackId, start: Math.max(...talk.clips.map(clipEnd)) + 200, duration: 30 }
    useEditor.setState({ project: { ...talk, assets: [...talk.assets, photoAt('own')], clips: [...talk.clips, own] }, past: [] })
    s().selectGapAt(first.trackId, own.start - 1)
    s().rippleDeleteSelection()
    expect(s().project.clips.find((c) => c.id === 'own')!.start).toBeLessThan(own.start)
    expect(theTalks()).toEqual(theTalks(talk))
  })
  it('a last frame of the talk that was cut off stays before the posters when a line comes in front of them', async () => {
    const [whole] = theirs(talk)
    s().splitAt(clipEnd(whole) - 1, whole.id)
    await buildTyped()
    const stood = theirs()
    expect(stood.at(-1)!.duration).toBe(1)
    expect(Math.min(...typed().map((c) => c.start))).toBe(clipEnd(whole))
    s().typePosterWords(`Good light is free\n${WORDS}`)
    await rest()
    await press(s().buildPosters())
    expect(new Set(typed().map((c) => c.poster!.line)).size).toBe(4)
    expect(theirs()).toEqual(stood)
  })
  it('with the talk taken out the typed posters come forward whole, though the most tracks there can be are in use', async () => {
    let p = talk
    while (trackCount(p) < MAX_TRACKS) p = addTrack(p, 'audio')
    // Something of the person's where they are to stand, on a track of theirs.
    const over: Clip = { ...theirs(talk)[0], id: 'over', trackId: talk.tracks.filter((t) => t.kind === 'video')[1].id, start: 0, duration: 40 }
    useEditor.setState({ project: p, past: [] })
    await buildTyped()
    const lead = typed().find((c) => c.poster!.part === 'lead')!
    useEditor.setState({ project: { ...s().project, clips: [...s().project.clips, { ...over, trackId: lead.trackId }] }, past: [] })
    const apart = (): string[] => typed().map((c) => `${c.id} ${c.start - typed().find((g) => g.poster!.line === c.poster!.line && g.poster!.part === 'ground')!.start}`).sort()
    const stood = apart()
    s().selectMany([theirs(talk)[0].id])
    s().rippleDeleteSelection()
    expect(theTalks()).toEqual([])
    expect(Math.min(...typed().map((c) => c.start))).toBe(0)
    expect(apart()).toEqual(stood)
  })
  it('a song that was ended with the typed posters is whole again when they go, and stays ended when the talk\'s do', () => {
    const audio = talk.tracks.find((t) => t.kind === 'audio')!.id
    const at = Math.max(...talk.clips.map(clipEnd))
    const song: Clip = { ...theirs(talk)[0], id: 'song', trackId: audio, start: at, duration: 60, assetId: 'song', postersEnd: { was: 20, at: 2 } }
    expect(endedByPosters(song, 30)).toBe(true)
    const [some] = theTalks(talk)
    const p: Project = {
      ...talk, clips: [...talk.clips, { ...some, id: 'typed', start: at, duration: 60, poster: { ...some.poster!, line: 'l0', talk: undefined } }, song],
      assets: [...talk.assets, { ...talk.assets[0], id: 'song', kind: 'audio', hasVideo: false, hasAudio: true, durationFrames: 900, path: '/s/song.mp3' }]
    }
    const inIt = (q: Project): Clip | undefined => q.clips.find((c) => c.id === 'song')
    useEditor.setState({ project: p, past: [] })
    s().update((q) => ({ ...q, clips: q.clips.filter((c) => !c.poster?.talk) }))
    expect(inIt(s().project)).toEqual(song)
    const view = talkView(p, p.talk!, p.talk!.lines.map((pick) => ({ text: '', pick })))
    expect(inIt(clearPosters(view))).toEqual(song)
    useEditor.setState({ project: p, past: [] })
    s().update((q) => ({ ...q, clips: q.clips.filter((c) => c.id !== 'typed') }))
    expect(inIt(s().project)!.duration).toBe(600)
  })
})
