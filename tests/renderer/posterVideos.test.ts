import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addTrack, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import type { PosterList, PosterPick, PosterPicture } from '@shared/posters/types'
import { momentsOf } from '@shared/cutoutFilm'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { LOOKS } from '../fixtures/posters'
import { catalog, FACES, openProject, photoAt, placeOf, playMain, stubPage, videoAt, type PlayedMain } from './postersMain'

/*
 * Videos as pictures of "My words, my photos", in the real store: dropped,
 * chosen for a line, begun somewhere else, built, and in another look. Main is
 * played (postersMain.ts). Which frames a clip shows is tests/posterFilms.test.ts.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))

const { HELD_UNTIL_BUILD, useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { BUILD_STOPPED, LOOK_STOPPED, NO_PICTURE, PICTURE_GONE } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const steps = (): number => s().past.length
const notices = (): string[] => s().notices.map((n) => n.text)
const list = (): PosterList => s().posterList()
const pick = (i: number): PosterPick => list().lines[i]
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const drop = async (...names: string[]): Promise<void> => {
  await s().addPosterPhotos(names.map((n) => placeOf(n)))
  await rest()
}
const show = async (i: number, ...pictures: PosterPicture[]): Promise<void> => {
  s().setPosterPictures(pick(i).id, pictures)
  await rest()
}
const build = async (): Promise<void> => {
  const done = s().buildPosters()
  await rest()
  await done
}
const TALK = { asset: 'asset-bust-talk' }
const pictureOf = (line: string): Clip => s().project.clips.find((c) => c.poster?.line === line && c.poster.part === 'picture')!
const assetOf = (clip: Clip): MediaAsset => s().project.assets.find((a) => a.id === clip.assetId)!
/** The large prints that were asked for, of videos and of photos. */
const large = (): number[] => main.prints.filter((p) => p.for === 'posters').map((p) => p.prints.length)
const films = (): string[] => main.films.map(({ films: [{ film }] }) => `${film.runs[0].at}+${film.runs[0].frames / film.fps}`)

let main: PlayedMain
function open(project: Project = openProject()): void {
  useEditor.setState({ ...useEditor.getInitialState(), project, projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16' })
  s().refreshPosters(true)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
  open()
})
afterEach(async () => {
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const THREE = 'The light was perfect\nWe opened our cafe in March\nShe said yes'
/** A recording in which the lines are said, the second one seven seconds after the first. */
const withVoice = (p: Project): Project => {
  const next = addTrack(p, 'audio')
  const lane = next.tracks.find((t) => !p.tracks.includes(t))!.id
  const words = THREE.split('\n').flatMap((line, i) => line.split(' ').map((text, w): Word => ({ index: 0, text, startMs: 500 + i * 7000 + w * 300, endMs: 780 + i * 7000 + w * 300, confidence: 0.9 }))).map((w, index) => ({ ...w, index }))
  const take: MediaAsset = { ...photoAt('take'), path: '/sound/take.wav', name: 'take.wav', kind: 'audio', durationFrames: 900, width: null, height: null, hasVideo: false, hasAudio: true }
  const clip: Clip = { id: 'take-1', assetId: take.id, trackId: lane, start: 0, duration: 900, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  return {
    ...next, tracks: next.tracks.map((t) => (t.id === lane ? { ...t, dialogue: true } : t)), assets: [...next.assets, take], clips: [...next.clips, clip],
    transcripts: { [take.id]: { assetId: take.id, language: 'en', model: 'made up', durationMs: 30_000, words, segments: segmentIntoSentences(words) } }
  }
}
/** Three lines typed, one photo and one video added. */
const ready = async (): Promise<void> => {
  s().typePosterWords(THREE)
  s().settlePosters(true)
  await drop('bust-talk.mp4', 'couple.jpg')
}

describe('a video that is dropped', () => {
  it('is added beside the photos, in the drop’s one undo step, and no line gets it by itself', async () => {
    s().typePosterWords(THREE)
    s().settlePosters(true)
    const before = steps()
    await drop('bust-talk.mp4', 'couple.jpg', 'song.mp3')
    expect(steps()).toBe(before + 1)
    expect(list().photos).toEqual([TALK.asset, 'asset-couple'])
    expect(s().posterPhotos()).toEqual({ here: 1, used: 1, away: 0, videos: { here: 1, used: 0, away: 0 } })
    expect(list().lines.flatMap((p) => p.pictures ?? [])).not.toContainEqual(expect.objectContaining(TALK))
    expect(s().posterDropNote).toBe(NO_PICTURE)
    expect(NO_PICTURE).toBe('Only photos and videos go on posters. What you dropped is in Upload.')
    // Nobody has asked for its person yet.
    expect(main.films).toEqual([])
  })

  it('alone it leaves the project’s own photos to the lines', async () => {
    open(openProject(['hung']))
    s().typePosterWords('She said yes')
    await drop('bust-talk.mp4')
    expect(pick(0).pictures).toEqual([{ asset: 'asset-hung' }])
  })

  it('brings the person finder, once, with a press that failed said on the page', async () => {
    main.person = { present: false, bytes: 249_537 }
    let go = (): void => undefined
    main.fetchGate = new Promise((done) => (go = done))
    await ready()
    expect(s().personFetch).not.toBeNull()
    // The line's video waits for it, and is looked at once.
    await show(0, TALK)
    expect([main.films.length, s().posterCutting, s().posterRow('The light was perfect', pick(0))]).toEqual([0, null, expect.objectContaining({ waits: true })])
    go()
    await rest()
    expect([main.films.length, s().personModel?.present, s().posterRow('The light was perfect', pick(0)).ok]).toEqual([1, true, true])
    await drop('couple-talk.mp4')
    expect(s().personFetch).toBeNull()
  })

  it('chosen from Upload for a line it brings it too, and once it was stopped nothing but its own press does', async () => {
    main.person = { present: false, bytes: 249_537 }
    main.fetchGate = new Promise(() => undefined)
    let stopped = 0
    main.forge.cancelPeopleModel = async () => void stopped++
    open(openProject([], { assets: [videoAt('bust-talk'), videoAt('couple-talk')] }))
    s().typePosterWords(THREE)
    await rest()
    expect(s().personFetch).toBeNull()
    s().setPosterPictures(pick(0).id, [TALK])
    await rest()
    expect(s().personFetch).not.toBeNull()
    s().stopPersonFinder()
    useEditor.setState({ personFetch: null })
    s().setPosterPictures(pick(1).id, [{ asset: 'asset-couple-talk' }])
    await drop('child-talk.mp4')
    expect([stopped, s().personFetch]).toEqual([1, null])
  })

  it('with none to be had it is printed whole and says why, and is cut out once the finder is here', async () => {
    main.person = { present: false, bytes: 249_537 }
    main.fetchFails = new Error('getaddrinfo ENOTFOUND storage.googleapis.com')
    await ready()
    await show(0, TALK)
    const [picture] = pick(0).pictures!
    expect([s().personFailed, s().posterWhole(picture), s().posterFilmsLack(), s().posterLacks()]).toEqual([true, 'finder', 'finder', null])
    const whole = pick(0).design
    main.fetchFails = null
    void s().getPersonFinder()
    await rest()
    expect([s().posterWhole(picture), s().posterFilmsLack()]).toEqual([null, null])
    expect(main.films).toHaveLength(2)
    // The design was found for the whole picture: nobody chose it.
    expect(pick(0).design).not.toBe(whole)
    // The photo beside it was not looked at again for it.
    expect(main.finds.filter((f) => f.for === 'posters-photos')).toHaveLength(1)
  })
})

describe('a video on a line', () => {
  it('begins where the last line that shows it ends, and is looked at for as long as its poster stands', async () => {
    await ready()
    await show(0, TALK)
    await show(2, TALK)
    const [first, last] = [pick(0).pictures![0], pick(2).pictures![0]] as { asset: string; from: number }[]
    expect([first.asset, first.from]).toEqual([TALK.asset, 0])
    expect(last.from).toBeGreaterThan(1.5)
    expect(films()).toEqual(['0+3', `${last.from}+4`])
    // A small picture of it is there for the row, and its small print is made of that, not of the video.
    expect(s().posterStill(first)).toBe('/stills/bust-talk.1.jpg')
    const small = main.prints.filter((p) => p.for === 'posters-rows').flatMap((p) => p.prints).filter((ask) => ask.picture.startsWith('/stills/'))
    expect(small.length).toBeGreaterThan(0)
    expect(small.every((ask) => ask.film === undefined && ask.cut === (ask.picture.endsWith('.png') ? 'clear' : 'whole'))).toBe(true)
    expect(main.prints.some((p) => p.prints.some((ask) => ask.film))).toBe(false)
  })

  it('Begins at is one undo step of the person’s own, and the person there is looked for', async () => {
    await ready()
    await show(0, TALK)
    const before = steps()
    s().setPosterBegins(pick(0).id, TALK.asset, 5.25)
    await rest()
    expect([steps(), pick(0).pictures]).toEqual([before + 1, [{ ...TALK, from: 5.25 }]])
    expect(films().at(-1)).toBe('5.25+3')
    s().undo()
    expect(pick(0).pictures).toEqual([{ ...TALK, from: 0 }])
  })

  it('says which video it is at, and typing on in its line does not have it looked at again', async () => {
    main.holding = new Set(['bust-talk'])
    await ready()
    await show(0, TALK)
    expect(s().posterCutting).toEqual({ at: 1, of: 1, film: true })
    main.held.get('bust-talk')!()
    await rest()
    expect(s().posterCutting).toBeNull()
    main.holding.clear()
    s().typePosterWords(THREE.replace('perfect', 'so perfect'))
    await rest()
    expect(main.films).toHaveLength(1)
  })

  it('that is not where it was says so, and no Build begins with it', async () => {
    main.gone = new Set(['bust-talk'])
    await ready()
    await show(0, TALK)
    expect(s().posterRow('The light was perfect', pick(0))).toMatchObject({ ok: false, why: 'Its picture is missing' })
    await build()
    expect(s().project.clips).toEqual([])
  })
})

describe('Build', () => {
  it('prints the photos, lays, prints the films for the frames that are seen, and lands in one undo step', async () => {
    await ready()
    await show(0, TALK)
    await show(2, TALK)
    const before = steps()
    await build()
    expect(steps()).toBe(before + 1)
    // The photo of the second line, and then both films.
    expect(large()).toEqual([1, 2])
    for (const i of [0, 2]) {
      const clip = pictureOf(pick(i).id)
      const asset = assetOf(clip)
      expect(asset).toMatchObject({ kind: 'video', matte: expect.stringMatching(/\.matte\.mp4$/), cutout: { of: TALK.asset } })
      const moments = momentsOf(asset.cutout!.film!)
      expect([moments.length, moments[0]]).toEqual([clip.duration, (pick(i).pictures![0] as { from: number }).from])
    }
    // Nothing without a file is in the project.
    expect(s().project.assets.filter((a) => a.kind === 'video' && a.path === '')).toEqual([])
    const stood = s().project
    await build()
    expect([notices(), s().project === stood]).toEqual([[NOTHING_CHANGED], true])
    expect(large()).toEqual([1, 2])
    // One line changed: only its film.
    s().setPosterBegins(pick(0).id, TALK.asset, 3)
    await rest()
    await build()
    expect(large()).toEqual([1, 2, 1])
  })

  it('says which moving picture it is at', async () => {
    await ready()
    await show(0, TALK)
    await show(2, TALK)
    const said = new Set<string>()
    const stop = useEditor.subscribe((now) => now.posterWork && said.add(now.posterWork.line))
    await build()
    stop()
    expect([...said]).toEqual(expect.arrayContaining(['Printing moving picture 1 of 2', 'Printing moving picture 2 of 2']))
  })

  it('one that stands longer than its line takes to read, for a voice says so, is looked at for all of it before it is printed', async () => {
    open(withVoice(openProject()))
    await ready()
    await show(0, TALK)
    expect(films()).toEqual(['0+3'])
    await build()
    // The second line is said seven seconds after the first.
    const clip = pictureOf(pick(0).id)
    expect(clip.duration / 30).toBeGreaterThan(5)
    expect(films()).toEqual(['0+3', `0+${Math.ceil(clip.duration / 30 + 0.3)}`])
    expect(momentsOf(assetOf(clip).cutout!.film!)).toHaveLength(clip.duration)
    // The pictures of the other lines were printed in the first round, and the film once.
    expect(large()).toEqual([2, 1])
    // What was found out holds: another look asks for nothing more.
    s().setPosterLook({ ink: LOOKS[1].ink, paper: LOOKS[1].paper, accent: LOOKS[1].accent })
    await rest()
    expect([films().length, assetOf(pictureOf(pick(0).id)).cutout!.look]).toEqual([2, expect.objectContaining({ ink: LOOKS[1].ink })])
  })

  it('a length of the person’s own is looked at as soon as it is chosen', async () => {
    await ready()
    await show(0, TALK)
    const { design } = pick(0)
    main.holding = new Set(['bust-talk'])
    s().setPosterSeconds(pick(0).id, 7)
    await rest()
    expect(films()).toEqual(['0+3', '0+8'])
    // Meanwhile its row shows what is known of the shorter part.
    expect([s().posterCutting, s().posterRow('The light was perfect', pick(0)).ok, pick(0).design]).toEqual([{ at: 1, of: 1, film: true }, true, design])
    main.held.get('bust-talk')!()
    await rest()
    expect(s().posterCutting).toBeNull()
  })

  it('what sets the times is another one by the time it has printed: the film goes to the poster’s end all the same', async () => {
    open(withVoice(openProject()))
    await ready()
    await show(0, TALK)
    let go = (): void => undefined
    main.printGate = new Promise((done) => (go = done))
    const done = s().buildPosters()
    while (large().length < 2) {
      await rest(10)
      if (large().length === 1) (go(), (main.printGate = new Promise((yes) => (go = yes))))
    }
    // The second line is said three seconds later now.
    s().update((p) => ({ ...p, transcripts: { 'asset-take': { ...p.transcripts['asset-take'], words: p.transcripts['asset-take'].words.map((w) => (w.startMs > 5000 ? { ...w, startMs: w.startMs + 3000, endMs: w.endMs + 3000 } : w)) } } }))
    main.printGate = null
    go()
    await rest()
    await done
    const clip = pictureOf(pick(0).id)
    expect(clip.duration / 30).toBeGreaterThan(8)
    expect([assetOf(clip).path === '', momentsOf(assetOf(clip).cutout!.film!).length]).toEqual([false, clip.duration])
  })

  it('a Stop places nothing and ends the print that runs; and one whose finder has gone since is found again, whole', async () => {
    await ready()
    await show(0, TALK)
    main.printGate = new Promise(() => undefined)
    const done = s().buildPosters()
    await rest()
    s().cancelPosters()
    await rest()
    await done
    expect(main.cancelled).toContain(main.prints.filter((p) => p.for === 'posters').at(-1)!.id)
    expect(s().project.clips).toEqual([])
    main.printGate = null
    main.person = { present: false, bytes: 1 }
    await build()
    expect(assetOf(pictureOf(pick(0).id))).toMatchObject({ kind: 'video', cutout: { cut: 'whole' } })
    expect(assetOf(pictureOf(pick(0).id)).matte).toBeUndefined()
  })

  it('one that never comes to an end says that it was stopped', async () => {
    await ready()
    // Every print of a photo is said to have lost its outline, whatever was found.
    main.uncut = { delete: () => true } as unknown as Set<string>
    await build()
    expect([notices(), s().project.clips, s().postersBuilding]).toEqual([[BUILD_STOPPED], [], false])
  })

  it('says a video is missing that went while it printed, and places nothing', async () => {
    await ready()
    await show(0, TALK)
    main.gone = new Set(['bust-talk'])
    await build()
    expect([notices(), s().project.clips]).toEqual([[PICTURE_GONE], []])
  })
})

describe('another look on posters with a video', () => {
  it('is the same frames in other colours: a Stop leaves them, and else they change in one step', async () => {
    await ready()
    await show(0, TALK)
    await build()
    const was = assetOf(pictureOf(pick(0).id))
    const before = steps()
    s().setPosterLook({ ink: LOOKS[1].ink, paper: LOOKS[1].paper, accent: LOOKS[1].accent })
    await rest()
    const now = assetOf(pictureOf(pick(0).id))
    expect(steps()).toBe(before + 1)
    expect(now.path).not.toBe(was.path)
    expect(now.cutout).toMatchObject({ film: was.cutout!.film, look: { ink: LOOKS[1].ink } })
    expect(now.matte).toMatch(/\.matte\.mp4$/)
  })
})

describe('a moving picture that a hand pulls longer', () => {
  it('goes on as a photo does, says that its last picture stays, and the next Build prints all of it and nothing else', async () => {
    await ready()
    await show(0, TALK)
    await show(2, TALK)
    await build()
    const [was, other] = [pictureOf(pick(0).id), assetOf(pictureOf(pick(2).id))]
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
    // Later ones stand on the same track.
    s().moveClip(was.id, 900)
    const from = pictureOf(pick(0).id)
    s().trimClipEnd(was.id, from.start + was.duration + 20)
    s().trimClipEnd(was.id, from.start + was.duration)
    s().trimClipEnd(was.id, from.start + was.duration + 45)
    expect([pictureOf(pick(0).id).duration, notices()]).toEqual([was.duration + 45, [HELD_UNTIL_BUILD]])
    expect(s().posterPlan().plan).toMatchObject({ problem: null, notes: ['Line 1 has its moving picture printed again.'] })
    main.prints = []
    const before = steps()
    await build()
    const now = pictureOf(pick(0).id)
    expect([steps(), large(), now.start, now.duration]).toEqual([before + 1, [1], from.start, was.duration + 45])
    expect(momentsOf(assetOf(now).cutout!.film!)).toHaveLength(was.duration + 45)
    expect([assetOf(pictureOf(pick(2).id)) === other, s().posterSaid()]).toEqual([true, 'The moving pictures are printed again.'])
    // And then there is nothing more to do.
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
    await build()
    expect([large(), notices()]).toEqual([[1], [HELD_UNTIL_BUILD, NOTHING_CHANGED]])
  })

  it('at a speed of the person’s own it holds its last picture, and a Build leaves it alone', async () => {
    await ready()
    await show(0, TALK)
    await build()
    const { id, duration } = pictureOf(pick(0).id)
    s().moveClip(id, 900)
    s().setClipSpeed(id, 2)
    s().setClipDuration(id, duration)
    expect([pictureOf(pick(0).id).duration, notices()]).toEqual([duration, []])
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
  })
})

describe('while nobody can be cut out', () => {
  const look = async (n: number): Promise<void> => {
    s().setPosterLook({ ink: LOOKS[n].ink, paper: LOOKS[n].paper, accent: LOOKS[n].accent })
    await rest(3000)
  }
  /** Three lines built, the first one with the person of a video cut out in a circle of the person's own choice. */
  const stands = async (): Promise<void> => {
    await ready()
    await show(0, TALK)
    s().setPosterDesign(pick(0).id, 'disc.0')
    await rest()
    await build()
    expect(assetOf(pictureOf(pick(0).id)).matte).toBeDefined()
    main.prints = []
  }

  it.each([['finder', 'To cut the person out, 3dit needs the person finder. The posters are as they were.'], ['helper', 'To cut the person out, 3dit needs the AI helper. The posters are as they were.']] as const)('another look ends with what is missing (the %s), the posters stay, and one comes when it is here', async (lacks, said) => {
    await stands()
    const was = s().project
    main.person = lacks === 'finder' ? { present: false, bytes: 1 } : null
    await look(1)
    expect([notices(), s().posterLook, s().posterWork, s().project === was]).toEqual([[said], null, null, true])
    // Once with what was known, and once with what is.
    expect(large().length).toBeLessThanOrEqual(2)
    await look(2)
    expect(notices()).toHaveLength(2)
    main.person = { present: true, bytes: 1 }
    s().cutPosterVideosAgain()
    await look(1)
    expect([notices().length, assetOf(pictureOf(pick(0).id)).cutout!.look]).toEqual([2, expect.objectContaining({ ink: LOOKS[1].ink })])
  })

  it('another look on a photo whose outline has gone and does not come again ends too', async () => {
    await ready()
    await build()
    main.uncut = { delete: (name: string) => name === 'couple' } as unknown as Set<string>
    const was = s().project
    await look(1)
    expect([notices(), s().posterLook, s().project === was]).toEqual([[LOOK_STOPPED], null, true])
    main.without = 'finder'
    await look(2)
    expect(notices().slice(1)).toEqual(['To cut a photo out, 3dit needs the subject finder. The posters are as they were.'])
    expect(s().project.clips === was.clips).toBe(true)
  })

  it('a poster that stands with them keeps the design its line was given: Build gives it its time, says what is missing, and prints the rest once it is here', async () => {
    await stands()
    main.person = null
    // It is looked at for longer.
    s().setPosterSeconds(pick(0).id, 4)
    await rest()
    expect(pick(0).design).toBe('disc.0')
    expect(s().posterRow('The light was perfect', pick(0))).toMatchObject({ ok: false, why: 'To cut the person out, 3dit needs the AI helper' })
    const film = assetOf(pictureOf(pick(0).id))
    // Another line changed too: that has nothing to do with it.
    s().setPosterSeconds(pick(1).id, 5)
    await rest()
    await build()
    expect(notices()).toEqual(['To cut the person out, 3dit needs the AI helper. The moving picture that was there stays as it is.'])
    expect([assetOf(pictureOf(pick(0).id)) === film, pictureOf(pick(0).id).duration, pictureOf(pick(1).id).duration >= 150]).toEqual([true, 120, true])
    // With nothing else to do a Build says only that.
    const was = s().project
    await build()
    expect([notices().slice(1), s().project === was]).toEqual([['To cut the person out, 3dit needs the AI helper. Nothing was placed.'], true])
    main.person = { present: true, bytes: 1 }
    s().cutPosterVideosAgain()
    await rest()
    await build()
    expect([pick(0).design, momentsOf(assetOf(pictureOf(pick(0).id)).cutout!.film!).length, notices().length]).toEqual(['disc.0', 120, 2])
  })

  it('the same of a design 3dit chose itself, where its poster stands; a line with no poster yet is made whole', async () => {
    await ready()
    await show(0, TALK)
    const { design } = pick(0)
    await build()
    main.person = { present: false, bytes: 1 }
    s().setPosterSeconds(pick(0).id, 4)
    await show(2, TALK)
    expect(s().posterFilmsLack()).toBe('finder')
    expect([pick(0).design, s().posterRow('The light was perfect', pick(0)).ok]).toEqual([design, false])
    expect(s().posterRow('She said yes', pick(2)).ok).toBe(true)
  })
})

describe('a video that is there and cannot be read now', () => {
  it.each([['failed', 'This video could not be read'], ['full', 'There is not enough room on the disk']] as const)('says so (%s), its line keeps it, and the next Build reads it again', async (why, said) => {
    main.unread.set('bust-talk', why)
    await ready()
    await show(0, TALK)
    s().setPosterDesign(pick(0).id, 'disc.0')
    s().setPosterSeconds(pick(0).id, 4)
    await rest()
    expect(pick(0).design).toBe('disc.0')
    expect(s().posterRow('The light was perfect', pick(0))).toMatchObject({ ok: false, why: said })
    // It stays pressable, and says it once more if nothing has changed.
    expect(s().posterPlan().problem).toBeNull()
    const looked = main.films.length
    await build()
    expect([notices(), main.films.length, s().project.clips]).toEqual([[`Line 1: ${said[0].toLowerCase()}${said.slice(1)}.`], looked + 1, []])
    main.unread.clear()
    await build()
    expect(assetOf(pictureOf(pick(0).id))).toMatchObject({ kind: 'video', cutout: { of: TALK.asset } })
    expect(notices()).toHaveLength(1)
  })

  it('while it is printed: that is said, and nothing is placed', async () => {
    await ready()
    await show(0, TALK)
    main.unread.set('bust-talk', 'failed')
    await build()
    expect([notices(), s().project.clips]).toEqual([['This video could not be read.'], []])
  })
})

describe('a video whose sound goes on after its pictures', () => {
  it('begins no later than a second before they end, once it was looked at, with no undo step; and at 0 when it is one picture', async () => {
    main.ends.set('bust-talk', 4)
    await ready()
    await show(0, TALK)
    const before = steps()
    s().setPosterBegins(pick(0).id, TALK.asset, 8)
    await rest()
    expect([steps(), pick(0).pictures]).toEqual([before + 1, [{ ...TALK, from: 3 }]])
    // One that was given to a line before it was looked at.
    main.ends.set('couple-talk', 0.04)
    open(openProject([], { assets: [videoAt('couple-talk')], posters: { words: 'She said yes', look: LOOKS[0], lines: [{ id: 'l0', pictures: [{ asset: 'asset-couple-talk', from: 6 }], own: ['pictures'] }] } }))
    await rest()
    expect([steps(), pick(0).pictures, s().posterRow('She said yes', pick(0)).ok]).toEqual([0, [{ asset: 'asset-couple-talk', from: 0 }], true])
    expect(films().at(-1)).toMatch(/^0\+/)
    await build()
    expect(momentsOf(assetOf(pictureOf('l0')).cutout!.film!)[0]).toBe(0)
  })
})

describe('a project that is opened with a video on its lines', () => {
  it('has it looked at from where it begins, and one that says nothing of that gets it, with no undo step', async () => {
    const line = (id: string, pictures: PosterPicture[]): PosterPick => ({ id, pictures, own: ['pictures'] })
    open(openProject([], { assets: [photoAt('couple'), videoAt('bust-talk')], posters: { words: 'She said yes\nWe cried', look: LOOKS[0], lines: [line('l0', [{ ...TALK, from: 4 }]), line('l1', [TALK])] } }))
    await rest()
    expect(films()[0]).toBe('4+3')
    expect((pick(1).pictures![0] as { from: number }).from).toBeGreaterThan(5)
    expect([steps(), s().posterRow('We cried', pick(1)).ok]).toEqual([0, true])
  })
})
