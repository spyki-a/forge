import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addTrack, clipEnd, emptyProject, isPropSound, MAX_TRACKS, PROP_SOUND_RULE, trackCount, type Clip, type Project } from '@shared/timeline'
import type { PosterList, PosterPick } from '@shared/posters/types'
import { TOO_LONG } from '@shared/posters/place'
import { LOCKED, NOTHING_CHANGED } from '@shared/posters/build'
import { madeForPosters } from '@shared/posters/lay'
import { missingFiles } from '@shared/edit/print'
import { offlineAssets } from '@shared/project/relink'
import { designOf } from '@shared/posters/layouts'
import { linesOf, MOST_TYPED } from '@shared/posters/words'
import { STILL, stepAt, textAnimationById } from '@shared/render/textAnimation'
import { WIDE } from '../fixtures/posters'
import { catalog, FACES, openProject, photoAt, placeOf, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * "My words, my photos", the store's half (src/renderer/src/posters.ts) in the
 * real store: what is typed, dropped, chosen, built and undone. Main is played
 * (postersMain.ts); a word is measured by the fixtures.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { saveTheOpen } = await import('../../src/renderer/src/store')
const { BUILD_STOPPED, CLEAR_WAITS_MS, LINES_TAKEN_BACK, LOOK_STOPPED, TYPED_REST_MS, VIDEOS_LATER, NO_PICTURE, PICTURE_GONE } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const steps = (): number => s().past.length
const notices = (): string[] => s().notices.map((n) => n.text)
const list = (): PosterList => s().posterList()
const pick = (i: number): PosterPick => list().lines[i]
const saved = (): PosterList => s().project.posters!
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const type = (words: string): void => s().typePosterWords(words)
/** Typed letter by letter, as a hand does. */
const byHand = async (words: string): Promise<void> => {
  const from = list().words
  for (let n = from.length + 1; n <= words.length; n++) {
    type(words.slice(0, n))
    await rest(60)
  }
}
const of = (line: string): Clip[] => s().project.clips.filter((c) => c.poster?.line === line)
const posters = (): string[] => [...new Set(s().project.clips.flatMap((c) => (c.poster ? [c.poster.line] : [])))]
const drop = async (...names: string[]): Promise<void> => {
  await s().addPosterPhotos(names.map((n) => placeOf(n.includes('.') ? n : `${n}.jpg`)))
}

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
const build = async (): Promise<void> => {
  const done = s().buildPosters()
  await rest()
  await done
}

describe('what is typed', () => {
  it('is in the project after a rest, one undo step a visit, and unsaved from the first letter', async () => {
    type('S')
    expect(s().dirty).toBe(true)
    expect(s().project.posters).toBeUndefined()
    await byHand('She said yes\nAnd we cried')
    await rest(TYPED_REST_MS)
    expect(saved().words).toBe('She said yes\nAnd we cried')
    expect(steps()).toBe(1)
    await byHand('She said yes\nAnd we cried a lot')
    await rest()
    expect(steps()).toBe(1)
    s().settlePosters(true)
    type('She said yes\nAnd we cried a lot. ')
    await rest()
    expect(steps()).toBe(2)
    s().undo()
    expect(list().words).toBe('She said yes\nAnd we cried a lot')
  })

  it('is lost by no way out: saving, autosaving, an Undo, a letter typed as the project is written', async () => {
    let written: Project | null = null
    main.forge.saveProject = async (project: Project) => ((written = project), { path: '/x/a.forge' })
    main.forge.rememberRecent = async () => undefined
    main.forge.clearAutosave = async () => undefined
    type('She said yes')
    await saveTheOpen()
    expect(written!.posters!.words).toBe('She said yes')
    type('She said yes and')
    s().undo()
    // One visit, one step.
    expect(list().words).toBe('')
    s().redo()
    expect(list().words).toBe('She said yes and')
  })

  it('belongs to its project: another one is not written into', async () => {
    type('She said yes')
    s().loadProject({ ...emptyProject('other'), id: 'other' }, '/x/other.forge', [])
    await rest()
    expect(s().project.posters).toBeUndefined()
    expect(list().words).toBe('')
    expect(s().dirty).toBe(false)
  })

  it('takes 20,000 characters and every line of them has a pick', async () => {
    type('a word here\n'.repeat(5000))
    expect(list().words).toHaveLength(MOST_TYPED)
    expect(list().lines).toHaveLength(linesOf(list().words).length)
    expect(new Set(list().lines.map((p) => p.id)).size).toBe(list().lines.length)
  })

  it('says so when an Undo takes it back while another tool is open, and only then', async () => {
    type(THREE)
    s().settlePosters(true)
    s().undo()
    expect(notices()).toEqual([])
    s().redo()
    s().setShelfTool('text')
    s().undo()
    expect(notices()).toEqual([LINES_TAKEN_BACK])
    s().redo()
    expect(list().words).toBe(THREE)
  })

  it('gives each line its picture and its design at once, and no other line another one', async () => {
    await drop('bust', 'couple')
    await rest()
    await byHand('She said yes\nWe opened our cafe')
    await rest()
    const before = [...list().lines]
    expect(before.map((p) => p.pictures)).toEqual([[{ asset: 'asset-bust' }], [{ asset: 'asset-couple' }]])
    expect(before.every((p) => p.design)).toBe(true)
    // A line put in at the top, one more at the end, and the first one deleted again.
    type(`Good light is free\n${list().words}\nThe end`)
    await rest()
    expect(list().lines.slice(1, 3).every((p, i) => p === before[i])).toBe(true)
    type(list().words.split('\n').slice(1).join('\n'))
    await rest()
    expect(list().lines.slice(0, 2).every((p, i) => p === before[i])).toBe(true)
    await drop('hung')
    await rest()
    expect(list().lines.slice(0, 2).every((p, i) => p === before[i])).toBe(true)
  })

  const SAID = [
    'They met in a bookshop', 'He asked her on a rainy Tuesday', 'Her grandmother danced till midnight', 'We cried behind the camera', 'Nobody wanted to go home', 'Come and see the ring she chose',
    'See our new shop in the old town', 'Is your first cut too long?', '50% off till Sunday', 'Good light is free. Good timing is not.', 'No shortcuts, only flour', 'Why does it cost more?'
  ]
  const chosen = (): object[] => list().lines.map(({ big, pictures, design }) => ({ big, pictures, design }))
  it('letter by letter gives each line the picture and the design it gets when it is pasted', async () => {
    // Once before, so that what is in the app's own pictures is known: a line that waits for it has its turn after the others.
    type(SAID.join('\n'))
    await rest()
    open()
    type(SAID.join('\n'))
    await rest()
    const pasted = chosen()
    open()
    await byHand(SAID.join('\n'))
    await rest()
    expect(chosen()).toEqual(pasted)
    expect(new Set(list().lines.map((p) => p.design!.split('.')[0])).size).toBeGreaterThan(5)
  })

  it('a line that is written keeps its poster: typed on after the box was left, or a letter mended later, changes none', async () => {
    const words = SAID.join('\n')
    await byHand(words)
    await rest()
    // Another question gets the last line's design by hand: chosen anew, the last one would take another.
    const last = SAID.length - 1
    const { design } = pick(last)
    s().setPosterDesign(pick(SAID.indexOf('Is your first cut too long?')).id, design!)
    type(words.replace('cost more', 'cost mxre'))
    await rest()
    expect(pick(last).design).toBe(design)

    const before = chosen()
    // As many letters, in words that bring no picture.
    const mended = list().words.replace('met', 'mxt').replace('danced', 'dxnced').replace('behind', 'bxhind').replace('Nobody wanted', 'Nobody wxnted').replace('first', 'fxrst')
    for (const [at, line] of linesOf(mended).entries()) {
      type(linesOf(list().words).map((now, i) => (i === at ? line : now)).join('\n'))
      await rest(60)
    }
    expect(list().words).toBe(mended)
    expect(chosen()).toEqual(before)
  })
})

describe('the photos', () => {
  it('come in the order dropped, before the project’s others, and are cut out one at a time while the person types', async () => {
    open(openProject(['close']))
    main.holding = new Set(['hung', 'bust', 'couple'])
    await drop('hung', 'bust', 'couple')
    type(THREE)
    await rest()
    expect(list().photos).toEqual(['asset-hung', 'asset-bust', 'asset-couple'])
    expect(list().lines.map((p) => p.pictures)).toEqual([[{ asset: 'asset-hung' }], [{ asset: 'asset-bust' }], [{ asset: 'asset-couple' }]])
    expect(list().lines.some((p) => p.design)).toBe(false)
    const photos = (): string[] => main.finds.filter((f) => f.for === 'posters-photos').flatMap((f) => f.pictures)
    expect(photos()).toEqual([placeOf('hung.jpg')])
    main.held.get('hung')!()
    await rest()
    expect(photos()).toEqual([placeOf('hung.jpg'), placeOf('bust.jpg')])
    expect(pick(0).design).toBeDefined()
    main.held.get('bust')!()
    await rest()
    main.held.get('couple')!()
    await rest()
    expect(list().lines.every((p) => p.design)).toBe(true)
    // The project's own photo is offered in the row and never dealt.
    expect(photos()).toHaveLength(3)
  })

  it('an outline that lands is no undo step, and leaves Redo alone', async () => {
    main.holding = new Set(['bust'])
    await drop('bust')
    type('She said yes\nWe cried')
    s().settlePosters(true)
    s().typePosterWords('She said yes')
    s().settlePosters(true)
    s().undo()
    const before = [steps(), s().future.length]
    main.held.get('bust')!()
    await rest()
    expect(pick(0).design).toBeDefined()
    expect([steps(), s().future.length]).toEqual(before)
  })

  it('one that is taken out of the project is not cut out any longer', async () => {
    main.holding = new Set(['bust', 'couple'])
    await drop('bust', 'couple')
    type('She said yes')
    await rest()
    s().removeAsset('asset-bust')
    s().refreshPosters()
    await rest()
    expect(main.cancelled).toContain(main.finds.find((f) => f.pictures.includes(placeOf('bust.jpg')))!.id)
    main.held.get('couple')!()
    await rest()
    expect(pick(0).pictures).toEqual([{ asset: 'asset-couple' }])
    expect(pick(0).design).toBeDefined()
  })

  it('a drop is one undo step, a photo from an iPhone is one, and a film goes to Upload with a word', async () => {
    type('She said yes')
    s().settlePosters(true)
    const before = steps()
    await drop('bust.heic', 'film.mp4')
    await rest()
    expect(steps()).toBe(before + 1)
    expect(list().photos).toEqual(['asset-bust'])
    expect(pick(0).pictures).toEqual([{ asset: 'asset-bust' }])
    expect(s().posterDropNote).toBe(VIDEOS_LATER)
    expect(s().project.assets.map((a) => a.kind)).toEqual(['image', 'video'])
    s().undo()
    expect(s().project.assets).toEqual([])
    expect(list().photos).toBeUndefined()
    await drop('song.mp3')
    expect(s().posterDropNote).toBe(NO_PICTURE)
  })

  it('one that is in Upload already is added too, and dropped twice it is there once', async () => {
    open(openProject(['bust', 'couple']))
    type('She said yes')
    await rest()
    await drop('couple', 'couple')
    expect(list().photos).toEqual(['asset-couple'])
    // In the order dropped, whatever order Upload has them in.
    s().undo()
    await drop('couple', 'hung', 'bust')
    expect(list().photos).toEqual(['asset-couple', 'asset-hung', 'asset-bust'])
    s().undo()
    await drop('couple')
    expect(s().project.assets).toHaveLength(2)
  })

  it('that come in through Upload go to the lines that have none yet, in Upload’s own undo step', async () => {
    const upload = async (...names: string[]): Promise<void> => {
      await s().importDropped(names.map((n) => placeOf(`${n}.jpg`)))
      // The tile looks at the project's new files, or at them all when it is opened again.
      s().refreshPosters()
      await rest()
    }
    open(openProject(['close']))
    type('She said yes\nWe cried\nBest day ever\nThank you all')
    await rest()
    expect(pick(0).pictures).toEqual([{ asset: 'asset-close' }])
    expect(pick(2).pictures![0]).toHaveProperty('prop')
    s().setPosterPictures(pick(1).id, [{ prop: 'rings' }])
    const [before, last] = [steps(), pick(3)]
    await upload('bust')
    expect(steps()).toBe(before + 1)
    expect(list().lines.map((p) => p.pictures![0]).slice(0, 3)).toEqual([{ asset: 'asset-close' }, { prop: 'rings' }, { asset: 'asset-bust' }])
    expect(pick(3)).toBe(last)
    expect(list().photos).toBeUndefined()
    s().undo()
    s().refreshPosters()
    await rest()
    expect(pick(2).pictures![0]).toHaveProperty('prop')

    // Lines that go leave their photo free, and no other line turns into another poster for it.
    const others = [pick(1), pick(2)]
    type('We cried\nBest day ever')
    s().settlePosters(true)
    s().refreshPosters()
    await rest()
    expect(list().lines).toEqual(others)

    // Where some were added here, the others are only offered: one line after these has no photo yet.
    type('We cried\nBest day ever\nWe danced till four\nThank you all')
    await rest()
    expect(list().lines.filter((p) => 'prop' in p.pictures![0]).length).toBeGreaterThan(2)
    await drop('couple')
    await rest()
    expect(list().lines.filter((p) => !p.own && 'prop' in p.pictures![0]).length).toBeGreaterThan(0)
    const now = list().lines
    await upload('hung')
    expect(list().lines).toEqual(now)
  })

  it('without the finder every line still has its poster, and once it is here the lines nobody chose for get a better one', async () => {
    main.without = 'finder'
    await drop('bust', 'couple')
    type('She said yes\nWe cried')
    await rest()
    expect(s().posterWhole({ asset: 'asset-bust' })).toBe('finder')
    expect(list().lines.every((p) => p.design)).toBe(true)
    const mine = pick(1).design!
    s().setPosterDesign(pick(1).id, mine)
    main.without = null
    s().cutPosterPhotosAgain()
    await rest()
    expect(s().posterWhole({ asset: 'asset-bust' })).toBeNull()
    expect(pick(1).design).toBe(mine)
    const row = s().posterRow(linesOf(list().words)[0], pick(0))
    expect(row.ok && row.poster.prints[0].cut).toBe('subject')
  })

  it('a main that fails leaves no line waiting', async () => {
    main.forge.findCutouts = async () => Promise.reject(new Error('gone wrong'))
    await drop('bust')
    type('She said yes')
    await rest()
    expect(pick(0).design).toBeDefined()
    expect(s().posterWhole({ asset: 'asset-bust' })).toBe('failed')
  })
})

describe('what is chosen in a row', () => {
  beforeEach(async () => {
    await drop('bust', 'couple')
    type(THREE)
    s().settlePosters(true)
    await rest()
  })

  it('is one undo step each, the person’s own, and touches no other row', async () => {
    const before = steps()
    const others = [pick(1), pick(2)]
    s().setPosterBig(pick(0).id, { from: 1, count: 2 })
    s().setPosterSeconds(pick(0).id, 2.26)
    s().setPosterPictures(pick(0).id, [{ prop: 'camera' }])
    await rest()
    expect(steps()).toBe(before + 3)
    expect(pick(0)).toMatchObject({ big: { from: 1, count: 2 }, seconds: 2.3, pictures: [{ prop: 'camera' }], own: ['big', 'seconds', 'pictures'] })
    expect(pick(0).design).toBeDefined()
    expect([pick(1), pick(2)]).toEqual(others)
    expect(pick(1)).toBe(others[0])
    s().setPosterSeconds(pick(0).id, null)
    expect(pick(0).seconds).toBeUndefined()
    s().undo()
    s().undo()
    expect(pick(0).pictures).toEqual([{ asset: 'asset-bust' }])
  })

  it('the same press twice is one step', () => {
    const { id } = pick(0)
    s().setPosterPictures(id, [])
    const before = steps()
    s().setPosterPictures(id, [])
    s().setPosterBig(id, { from: 0, count: 1 })
    s().setPosterBig(id, { from: 0, count: 1 })
    expect(steps()).toBe(before + 1)
  })

  it('a design that cannot show what was chosen after it gives way, and one that can stays', async () => {
    const { id } = pick(0)
    s().setPosterDesign(id, 'behind.0')
    expect(pick(0).design).toBe('behind.0')
    // Here the big word has to be the last one.
    s().setPosterBig(id, { from: 0, count: 1 })
    expect(pick(0).design).not.toBe('behind.0')
    expect(s().posterRow('The light was perfect', pick(0)).ok).toBe(true)
    // Both hold it with the word before the last one as well.
    const fits = (from: number): string[] => s().posterOffers('The light was perfect', { ...pick(0), big: { from, count: 1 } }).filter((o) => o.ok && o.design !== pick(0).design).map((o) => o.design)
    const mine = fits(1).find((design) => fits(3).includes(design))!
    s().setPosterDesign(id, mine)
    s().setPosterBig(id, { from: 1, count: 1 })
    s().setPosterBig(id, { from: 3, count: 1 })
    expect(pick(0).design).toBe(mine)
    s().setPosterPictures(id, [])
    await rest()
    expect(pick(0).design).not.toBe(mine)
    expect(s().posterRow('The light was perfect', pick(0)).ok).toBe(true)
  })

  it('pictures side by side get a design that shows all of them, and one of them alone its own', async () => {
    const { id } = pick(0)
    s().setPosterPictures(id, [{ asset: 'asset-bust' }, { asset: 'asset-couple' }])
    await rest()
    expect(designOf(pick(0).design!)!.layout.pictures).toBe(3)
    const row = s().posterRow('The light was perfect', pick(0))
    expect(row.ok && row.poster.prints).toHaveLength(2)
    s().setPosterPictures(id, [{ asset: 'asset-couple' }])
    await rest()
    expect(designOf(pick(0).design!)!.layout.pictures).toBe(1)
  })

  it('the picture of a line the project has not got any more is another one, and one that was chosen is said to be missing', async () => {
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust' }])
    s().removeAsset('asset-bust')
    s().removeAsset('asset-couple')
    s().refreshPosters()
    await rest()
    expect(s().posterRow(linesOf(THREE)[0], pick(0))).toMatchObject({ ok: false })
    expect(pick(1).pictures?.some((p) => 'asset' in p) ?? false).toBe(false)
    expect(s().posterPlan().problem).toBe('Line 1: its picture is missing.')
  })

  it('a photo whose disk is away is kept for its line', async () => {
    const before = list().lines
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => ({ ...a, offline: true })) } })
    s().refreshPosters(true)
    await rest()
    expect(list().lines).toBe(before)
    expect(s().posterPlan().problem).toBe('Line 1: its picture is missing.')
  })
})

describe('Divide it', () => {
  const LONG = 'so last summer i was working on this one small idea for a really long time and nobody wanted it'
  it('changes only spaces into line breaks, in one undo step, and nothing of it when it was typed on', async () => {
    type(LONG)
    s().settlePosters(true)
    await rest()
    expect(s().posterRow(LONG, pick(0))).toEqual({ ok: false, why: TOO_LONG })
    const { id } = pick(0)
    const done = s().dividePosterLine(id)
    expect(s().posterDividing).toEqual([id])
    await done
    expect(s().posterDividing).toEqual([])
    expect(linesOf(list().words).length).toBeGreaterThan(1)
    expect(list().words.replace(/\n/g, ' ')).toBe(LONG)
    expect(steps()).toBe(2)
    s().undo()
    expect(list().words).toBe(LONG)

    const again = s().dividePosterLine(pick(0).id)
    type(`${LONG} now`)
    await again
    expect(list().words).toBe(`${LONG} now`)
  })

  /** The AI model, played: its answers one after the other, and what it was asked. */
  const model = (...answers: (string | Error | null)[]): { user: string }[] => {
    const asked: { user: string }[] = []
    main.forge.directorComplete = async (request: { user: string }) => {
      asked.push(request)
      const answer = answers.shift() ?? null
      if (answer instanceof Error) throw answer
      if (answer === null) await new Promise(() => undefined)
      return { text: answer, model: 'm', provider: 'ollama', truncated: false }
    }
    return asked
  }
  const PARTS = ['so last summer i was working on this one small idea', 'for a really long time', 'and nobody wanted it']
  /** The rule's own cut of it. */
  const byRule = async (): Promise<string> => {
    delete main.forge.directorComplete
    type(LONG)
    await s().dividePosterLine(pick(0).id)
    const cut = list().words
    type('')
    await rest()
    return cut
  }

  it('is where the AI model cut it, and the model is asked at the press alone', async () => {
    const asked = model(JSON.stringify({ posters: PARTS }))
    type(LONG)
    await rest()
    expect(asked).toEqual([])
    await s().dividePosterLine(pick(0).id)
    expect(list().words).toBe(PARTS.join('\n'))
    expect(asked).toHaveLength(1)
    expect(asked[0].user).toContain(LONG)
  })

  it('pressed on several lines, one after the other: each says so, none is forgotten, and a project that is closed ends it', async () => {
    const [a, b, c] = ['we opened our cafe in march and the light was perfect and she said yes', 'my grandmother danced till midnight and then she asked for one more song', LONG]
    let answer: (text: string) => void = () => undefined
    const asked: string[] = []
    main.forge.directorComplete = ({ user }: { user: string }) => {
      asked.push(user)
      return new Promise((go) => (answer = (text) => go({ text, model: 'm', provider: 'ollama', truncated: false })))
    }
    type([a, b, c].join('\n'))
    s().settlePosters(true)
    const ids = list().lines.map((p) => p.id)
    const done = ids.map((id) => s().dividePosterLine(id))
    void s().dividePosterLine(ids[1])
    expect(s().posterDividing).toEqual(ids)
    await rest(0)
    expect(asked).toHaveLength(1)
    // The second is taken out of the box while the first is asked about.
    type([a, c].join('\n'))
    answer(JSON.stringify({ posters: ['we opened our cafe in march', 'and the light was perfect', 'and she said yes'] }))
    await rest(0)
    expect(asked).toHaveLength(2)
    expect(asked[1]).toContain(LONG)
    expect(s().posterDividing).toEqual([ids[2]])
    answer(JSON.stringify({ posters: PARTS }))
    await Promise.all(done)
    expect(linesOf(list().words)).toEqual(['we opened our cafe in march', 'and the light was perfect', 'and she said yes', ...PARTS])
    expect(s().posterDividing).toEqual([])

    type([a, b].join('\n'))
    s().settlePosters(true)
    for (const { id } of list().lines) void s().dividePosterLine(id)
    await rest(0)
    s().loadProject({ ...emptyProject('other'), id: 'other', posters: { words: a, lines: list().lines.slice(0, 1), look: list().look } }, '/x/other.forge', [])
    expect(s().posterDividing).toEqual([])
    // Asked for there too, before the old answer comes.
    const old = answer
    void s().dividePosterLine(pick(0).id)
    await rest(0)
    old(JSON.stringify({ posters: ['we opened our cafe in march', 'and the light was perfect', 'and she said yes'] }))
    await rest(0)
    expect(list().words).toBe(a)
    expect(s().posterDividing).toEqual([pick(0).id])
  })

  it('is the rule’s when the model changes a letter, fails, or has not answered in ten seconds, with no word about it', async () => {
    const cut = await byRule()
    expect(cut).not.toBe(PARTS.join('\n'))
    for (const answer of [JSON.stringify({ posters: PARTS.map((part) => part.replace('nobody', 'Nobody')) }), new Error('No AI running')]) {
      model(answer)
      type(LONG)
      await s().dividePosterLine(pick(0).id)
      expect(list().words).toBe(cut)
      type('')
    }
    model(null)
    type(LONG)
    const done = s().dividePosterLine(pick(0).id)
    await rest(9_000)
    expect(list().words).toBe(LONG)
    await rest(1_100)
    await done
    expect(list().words).toBe(cut)
    expect(notices()).toEqual([])
    expect(console.error).not.toHaveBeenCalled()
  })
})

describe('Build', () => {
  beforeEach(async () => {
    await drop('bust', 'couple')
    type(THREE)
    s().settlePosters(true)
  })

  it('places all of it in one undo step and selects nothing', async () => {
    const before = steps()
    const was = s().project
    await build()
    expect(posters()).toEqual(list().lines.map((p) => p.id))
    expect(steps()).toBe(before + 1)
    expect(s().selectedClipId).toBeNull()
    expect(s().posterNote).toBe('3 posters placed, as ordinary clips.')
    expect(s().postersBuilding).toBe(false)
    expect(s().posterPlan()).toMatchObject({ count: 3, problem: null, plan: { problem: NOTHING_CHANGED } })
    // Every colour card is drawn, and landing them took no step.
    const solids = s().project.clips.filter((c) => c.solid)
    expect(solids.every((c) => s().project.assets.find((a) => a.id === c.assetId)!.path !== '')).toBe(true)
    expect(steps()).toBe(before + 1)
    s().undo()
    expect(s().project.clips).toEqual([])
    expect(s().project).toBe(was)
  })

  it('waits for the photos and says which, and a Stop changes nothing', async () => {
    open()
    main.holding = new Set(['hung', 'family'])
    await drop('hung', 'family')
    type('She said yes\nWe cried')
    s().settlePosters(true)
    const was = s().project
    const before = steps()
    const done = s().buildPosters()
    await rest()
    expect(s().posterWork).toEqual({ line: 'Finding the person or thing in photo 1 of 2', at: 0, of: 2 })
    main.held.get('hung')!()
    await rest()
    expect(s().posterWork?.line).toBe('Finding the person or thing in photo 2 of 2')
    s().cancelPosters()
    await done
    main.held.get('family')!()
    await rest()
    expect(s().postersBuilding).toBe(false)
    expect(s().project.clips).toEqual(was.clips)
    expect(steps()).toBe(before)
    expect(notices()).toEqual([])
    // What was found is kept.
    expect(list().lines.every((p) => p.design)).toBe(true)
  })

  it('gives each prop on a poster its sound, in the same undo step, and a line made again has one and not two', async () => {
    type('The camera never lies\nWe drank coffee till noon\nThe light was perfect')
    await rest()
    s().setPosterPictures(pick(0).id, [{ prop: 'camera' }])
    s().setPosterPictures(pick(1).id, [{ prop: 'coffee cup' }])
    s().setPosterPictures(pick(2).id, [])
    const before = steps()
    await build()
    const sounds = (): Clip[] => s().project.clips.filter((c) => c.generatedBy?.rule === PROP_SOUND_RULE)
    const shows = (sound: Clip): string => s().project.clips.find((c) => c.id === sound.forGraphic)!.poster!.line
    const lanes = (): number => s().project.tracks.filter((t) => t.name === 'Prop sounds').length
    expect(steps()).toBe(before + 1)
    expect(sounds().map(shows)).toEqual([pick(0).id, pick(1).id])
    for (const sound of sounds()) expect(sound.start).toBe(s().project.clips.find((c) => c.id === sound.forGraphic)!.start)
    const [first, second] = sounds()
    // The second line is another one: its poster is made again, the first keeps its very own.
    type('The camera never lies\nWe drank coffee till very late\nThe light was perfect')
    await rest()
    s().setPosterPictures(pick(1).id, [{ prop: 'coffee cup' }])
    await build()
    expect(sounds()).toHaveLength(2)
    expect(sounds()[0].id).toBe(first.id)
    expect(sounds()[1].id).not.toBe(second.id)
    expect(lanes()).toBe(1)
    s().clearPosters()
    await rest(CLEAR_WAITS_MS + 100)
    s().clearPosters()
    expect([sounds().length, lanes()]).toEqual([0, 0])
    s().undo()
    expect(sounds()).toHaveLength(2)
  })

  describe('and the sounds of its props', () => {
    const FOUR = ['The camera never lies', 'We drank coffee till noon', 'My heart stood still', 'He forgot his umbrella']
    const PROPS = ['camera', 'coffee cup', 'heart', 'umbrella']
    const at = (id: string): Clip => s().project.clips.find((c) => c.id === id)!
    const sounds = (): Clip[] => s().project.clips.filter(isPropSound)
    const pictureOf = (clip: Clip): string => {
      const { assets } = s().project
      const shown = assets.find((a) => a.id === clip.assetId)!
      return (assets.find((a) => a.id === shown.cutout?.of) ?? shown).path.split('/').pop()!.replace('.png', '')
    }
    /** Every prop that is heard, in time, with how many frames after it its sound begins. */
    const heard = (): [prop: string, later: number][] =>
      sounds().map((c) => ({ c, prop: at(c.forGraphic!) })).sort((a, b) => a.prop.start - b.prop.start).map(({ c, prop }) => [pictureOf(prop), c.start - prop.start])
    const soundOf = (prop: string): Clip => sounds().find((c) => pictureOf(at(c.forGraphic!)) === prop)!
    const together = (...props: string[]): [string, number][] => props.map((prop) => [prop, 0])
    const apart = (): boolean => sounds().every((a) => sounds().every((b) => a === b || a.trackId !== b.trackId || clipEnd(a) <= b.start || clipEnd(b) <= a.start))
    const four = async (project?: Project): Promise<void> => {
      if (project) open(project)
      type(FOUR.join('\n'))
      await rest()
      PROPS.forEach((prop, i) => s().setPosterPictures(pick(i).id, [{ prop }]))
      await rest()
    }

    it('two lines change places: each sound goes with its prop, and Undo is one step', async () => {
      await four()
      await build()
      expect(heard()).toEqual(together('camera', 'coffee_cup', 'heart', 'umbrella'))
      const [was, before] = [s().project, steps()]
      // Every two neighbours: the lifted one's sound was in the way of one shift, and not of the next.
      for (const [order, names] of [[[1, 0, 2, 3], ['coffee_cup', 'camera', 'heart', 'umbrella']], [[0, 2, 1, 3], ['camera', 'heart', 'coffee_cup', 'umbrella']], [[0, 1, 3, 2], ['camera', 'coffee_cup', 'umbrella', 'heart']]] as const) {
        type(order.map((i) => FOUR[i]).join('\n'))
        await rest()
        await build()
        expect(heard()).toEqual(together(...names))
        s().undo()
        expect(s().project.clips).toBe(was.clips)
        s().undo()
        expect([s().project, steps()]).toEqual([was, before])
      }
    })

    it('a prop the person placed on the first poster keeps its sound when a line comes before it', async () => {
      type('Take a photo')
      await rest()
      await build()
      await s().placeLibraryAsset('app_props/dog.png', 'dog', 'v2', 0)
      expect(heard()).toContainEqual(['dog', 0])
      type('She said yes\nTake a photo')
      await rest()
      await build()
      expect(heard().filter(([, later]) => later !== 0)).toEqual([])
      expect(heard()).toContainEqual(['dog', 0])
    })

    it('a new one finds room beside those that move away in the same Build', async () => {
      type('The light was perfect\nHe forgot his umbrella')
      await rest()
      s().setPosterPictures(pick(0).id, [])
      s().setPosterPictures(pick(1).id, [{ prop: 'umbrella' }])
      await build()
      // Both tracks of the sounds are taken where the new poster will stand.
      const cut = at(soundOf('umbrella').forGraphic!).start
      await s().placeLibraryAsset('app_props/airplane.png', 'airplane', 'v2', cut)
      expect(new Set(sounds().map((c) => c.trackId)).size).toBe(2)
      type('The light was perfect\nOur dog ate the cake\nHe forgot his umbrella')
      await rest()
      s().setPosterPictures(pick(1).id, [{ prop: 'dog' }])
      await build()
      expect(at(soundOf('dog').forGraphic!).start).toBe(cut)
      expect(heard().sort()).toEqual([['airplane', 0], ['dog', 0], ['umbrella', 0]])
    })

    it('a letter mended in a line leaves its sound as the person had it, and so does Make this poster again', async () => {
      await four()
      await build()
      s().removeClip(soundOf('heart').id)
      s().setClipVolume(soundOf('camera').id, 0.1)
      s().moveClip(soundOf('umbrella').id, soundOf('umbrella').start + 7)
      const stands = (): unknown[] => [heard(), soundOf('camera').volume, soundOf('coffee_cup').id]
      const asLeft = [[['camera', 0], ['coffee_cup', 0], ['umbrella', 7]], 0.1, soundOf('coffee_cup').id]
      const old = new Set(s().project.clips.map((c) => c.id))
      const before = steps()
      type(`${FOUR[0]}!\n${FOUR[1]}\n${FOUR[2]}!\n${FOUR[3]}!`)
      await rest()
      await build()
      expect(stands()).toEqual(asLeft)
      // They are other clips, and it was one step beside the typing.
      expect(['camera', 'umbrella'].map((prop) => old.has(soundOf(prop).forGraphic!))).toEqual([false, false])
      expect(steps()).toBe(before + 2)
      for (const i of [0, 2, 3]) {
        const done = s().remakePoster(pick(i).id)
        await rest()
        await done
        expect(stands()).toEqual(asLeft)
      }
      // Another picture for the line whose sound was deleted: that one is heard, as new.
      s().setPosterPictures(pick(2).id, [{ prop: 'dog' }])
      await build()
      expect(heard()).toContainEqual(['dog', 0])
      expect(soundOf('dog').volume).toBe(soundOf('coffee_cup').volume)
    })

    it('with the most tracks there can be every one is heard, and none lies over another', async () => {
      let full = openProject()
      while (trackCount(full) < MAX_TRACKS - 7) full = addTrack(full, 'audio')
      await four(full)
      s().setPosterDesign(pick(0).id, 'strip.0')
      await build()
      expect(trackCount(s().project)).toBe(MAX_TRACKS)
      expect(heard()).toEqual(together('camera', 'coffee_cup', 'heart', 'umbrella'))
      // One placed by hand on a poster with a prop is heard as well.
      const top = s().project.tracks.filter((t) => t.kind === 'video').at(-1)!
      await s().placeLibraryAsset('app_props/dog.png', 'dog', top.id, at(soundOf('umbrella').forGraphic!).start)
      expect(heard()).toContainEqual(['dog', 0])
      // The lines get shorter, and what rang on by itself meets the next.
      for (const i of [0, 1, 2]) s().setPosterSeconds(pick(i).id, 1)
      await build()
      expect([sounds().length, apart(), heard().filter(([, later]) => later !== 0)]).toEqual([5, true, []])
    })
  })

  it('stopped while it prints it places nothing, and Clear hears no press for half a second', async () => {
    await build()
    type(`${THREE}\nThe end`)
    let go = (): void => undefined
    main.printGate = new Promise((r) => (go = r))
    const clips = s().project.clips
    const done = s().buildPosters()
    await rest()
    expect(s().posterWork?.line).toMatch(/^Printing/)
    s().cancelPosters()
    go()
    main.printGate = null
    s().clearPosters()
    await done
    expect(s().project.clips).toBe(clips)
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    expect(s().project.clips).toEqual([])
    expect(list().words).toBe(`${THREE}\nThe end`)
    s().undo()
    expect(posters()).toHaveLength(3)
  })

  it('again with one line changed leaves every other poster the very same clips', async () => {
    await build()
    const kept = [of(pick(0).id), of(pick(2).id)]
    const moved = kept[0].find((c) => c.text)!
    s().setText(moved.id, { color: '#123456' })
    await rest()
    const hand = of(pick(0).id)
    type(THREE.replace('in March', 'in May'))
    await rest()
    expect(s().posterPlan().plan!.notes[0]).toBe('Line 2 is made again. The other posters stay as you left them.')
    await build()
    expect(of(pick(0).id).every((c, i) => c === hand[i])).toBe(true)
    expect(of(pick(2).id).length).toBe(kept[1].length)
    expect(of(pick(1).id).some((c) => c.text?.content.includes('May'))).toBe(true)
  })

  it('Make this poster again makes that one, and the hand work on it is gone', async () => {
    await build()
    const text = of(pick(0).id).find((c) => c.text)!
    s().setText(text.id, { color: '#123456' })
    await rest()
    const others = of(pick(1).id)
    const done = s().remakePoster(pick(0).id)
    await rest()
    await done
    expect(of(pick(0).id).some((c) => c.text?.color === '#123456')).toBe(false)
    expect(of(pick(1).id).every((c, i) => c === others[i])).toBe(true)
  })

  /** Pressed and printing, until `go`. */
  const printing = async (press: () => unknown): Promise<() => Promise<void>> => {
    let go = (): void => undefined
    main.printGate = new Promise((r) => (go = r))
    press()
    await rest()
    expect(s().posterWork?.line).toMatch(/^Printing/)
    return async () => {
      main.printGate = null
      go()
      await rest(3000)
    }
  }

  it('an Undo while it prints takes the press back and nothing before it, and what was typed or dropped is not lost', async () => {
    s().undo()
    s().redo()
    const [was, words] = [s().project, list().words]
    let go = await printing(() => void s().buildPosters())
    s().undo()
    expect(s().postersBuilding).toBe(false)
    await go()
    expect(s().project).toBe(was)
    // The next one takes back what was done before the press, and Redo has it.
    go = await printing(() => void s().buildPosters())
    s().undo()
    s().undo()
    await go()
    expect(s().project.clips).toEqual([])
    expect(list().words).toBe('')
    s().redo()
    expect(list().words).toBe(words)

    // Typed while it printed: that goes, and the posters do not come in over it.
    go = await printing(() => void s().buildPosters())
    type(`${words}\nThe end`)
    s().undo()
    expect(list().words).toBe(words)
    await go()
    expect(s().project.clips).toEqual([])
    s().redo()
    expect(list().words).toBe(`${words}\nThe end`)
    expect(notices()).toEqual([])

    // A Redo stops it too, or what it was to bring back next would be gone.
    s().undo()
    go = await printing(() => void s().buildPosters())
    s().redo()
    await go()
    expect(s().project.clips).toEqual([])
    expect(list().words).toBe(`${words}\nThe end`)
  })

  it('a Redo and another shape of video find what was typed written', async () => {
    await build()
    s().undo()
    type(`${THREE}\nThe end`)
    s().redo()
    expect(saved().words).toBe(`${THREE}\nThe end`)
    expect(s().future).toEqual([])
    type(`${THREE}\nThe end, or not`)
    s().setAspect('1:1')
    s().undo()
    expect([saved().words, s().project.settings.width]).toEqual([`${THREE}\nThe end, or not`, 1080])
    expect(s().project.settings.height).toBe(1920)
  })

  it('another shape of video, chosen while it prints, is the one the posters are laid for', async () => {
    const go = await printing(() => void s().buildPosters())
    s().setAspect('16:9')
    await go()
    expect(s().project.settings).toMatchObject({ width: 1920, height: 1080 })
    expect(s().posterPlan().plan?.problem).toBe(NOTHING_CHANGED)
    const cards = s().project.assets.filter((a) => s().project.clips.some((c) => c.poster?.part === 'ground' && c.assetId === a.id))
    expect(cards.length).toBe(3)
    expect(cards.every((a) => a.width === 1920)).toBe(true)
  })

  it('a look chosen meanwhile is not taken, and Clear waits; and nobody listens on when it is done', async () => {
    const heard = main.hearing()
    const { look } = list()
    const go = await printing(() => void s().buildPosters())
    s().setPosterLook({ ink: '#0f1230' })
    s().clearPosters()
    await go()
    expect(s().project.clips.length).toBeGreaterThan(0)
    expect(list().look).toEqual(look)
    expect(main.hearing()).toBe(heard)
  })

  it('ends with its project: a new one or another one that is opened stops it', async () => {
    for (const leave of [() => s().newProject(), () => s().loadProject(emptyProject('other'), '/x/other.forge', [])]) {
      open()
      type(THREE)
      await rest()
      await printing(() => void s().buildPosters())
      const { id } = main.prints.at(-1)!
      leave()
      expect(main.cancelled).toContain(id)
      expect(s().postersBuilding).toBe(false)
      main.printGate = null
      await rest()
      expect(s().project.clips).toEqual([])
    }
  })

  it('stopped by an Undo while another tool is open, it says so', async () => {
    const go = await printing(() => void s().buildPosters())
    s().setShelfTool('text')
    s().undo()
    await go()
    expect(notices()).toEqual([BUILD_STOPPED])
    expect(s().project.clips).toEqual([])
    expect(list().words).toBe(THREE)
  })

  it('on an empty timeline the playhead goes to where the first poster stands whole; with something there it stays', async () => {
    await drop('bust')
    type(THREE)
    await rest()
    const designs = s().posterOffers(THREE.split('\n')[0], pick(0)).flatMap((o) => (o.ok ? [o.design] : []))
    expect(designs.length).toBeGreaterThan(5)
    for (const design of designs) {
      open()
      await drop('bust')
      type(THREE)
      await rest()
      s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust' }])
      s().setPosterDesign(pick(0).id, design)
      await build()
      const first = of(pick(0).id)
      expect(first.length, design).toBeGreaterThan(2)
      expect(s().playhead).toBeGreaterThan(0)
      for (const c of first) {
        expect(s().playhead, design).toBeGreaterThanOrEqual(c.start + (c.transitionIn?.durationFrames ?? 0))
        // A word that comes in by itself is there too, to its last letter.
        const moves = textAnimationById(c.text?.animationId)
        if (moves) expect(stepAt(moves, s().playhead - c.start, 30, 9, 10), design).toEqual(STILL)
        expect(s().playhead, design).toBeLessThan(c.start + c.duration)
      }
    }
    open()
    type(THREE)
    s().setPosterSeconds(pick(0).id, 1)
    await build()
    expect(s().playhead).toBeGreaterThan(0)
    for (const c of of(pick(0).id)) expect(s().playhead).toBeLessThan(c.start + c.duration)
    s().setPlayhead(7)
    type(`${THREE}\nThe end`)
    await build()
    expect(of(pick(3).id).length).toBeGreaterThan(0)
    expect(s().playhead).toBe(7)
  })

  it('what it says when it is done goes with the next thing that is done', async () => {
    const DONE = '3 posters placed, as ordinary clips.'
    await build()
    expect(s().posterSaid()).toBe(DONE)
    s().undo()
    expect(s().posterSaid()).toBeNull()
    await build()
    expect(s().posterSaid()).toBe(DONE)
    s().selectMany(of(pick(1).id).map((c) => c.id))
    s().deleteSelection()
    expect(s().posterSaid()).toBeNull()
    s().undo()
    expect(s().posterSaid()).toBeNull()
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    await build()
    s().setAspect('16:9')
    expect(s().posterSaid()).toBeNull()
  })

  it('posters on a locked track are not changed, made again or taken away by any press, and it says why', async () => {
    await build()
    await rest(CLEAR_WAITS_MS)
    useEditor.setState({ project: { ...s().project, tracks: s().project.tracks.map((t) => ({ ...t, locked: true })) } })
    const was = s().project
    main.prints = []
    s().setPosterLook({ paper: '#112233' })
    await rest(3000)
    expect(main.prints).toEqual([])
    s().clearPosters()
    void s().remakePoster(pick(0).id)
    await rest()
    expect(s().project).toBe(was)
    expect(s().posterLook).toBeNull()
    expect(notices()).toEqual([LOCKED, LOCKED, LOCKED])
    // Locked while the new look prints.
    useEditor.setState({ project: { ...was, tracks: was.tracks.map((t) => ({ ...t, locked: false })) }, notices: [] })
    const go = await printing(() => s().setPosterLook({ ink: '#112233' }))
    useEditor.setState({ project: was })
    await go()
    expect(s().project).toBe(was)
    expect(notices()).toEqual([LOCKED])
  })

  it('what is typed while it prints is not lost, and is the next Build’s', async () => {
    let go = (): void => undefined
    await rest()
    main.printGate = new Promise((r) => (go = r))
    const done = s().buildPosters()
    await rest()
    type(`${THREE}\nThe end`)
    main.printGate = null
    go()
    await rest()
    await done
    expect(posters()).toHaveLength(3)
    expect(list().words).toBe(`${THREE}\nThe end`)
    expect(list().lines.map((p) => p.built !== undefined)).toEqual([true, true, true, false])
    expect(s().posterPlan().plan!.notes[0]).toBe('Line 4 gets a poster.')
  })

  it('does not begin while another build runs, holds the others back, and keeps its files in the project', async () => {
    useEditor.setState({ gridBuilding: true })
    await build()
    expect(notices()).toEqual(['Wait for Grid split to finish'])
    expect(s().project.clips).toEqual([])
    useEditor.setState({ gridBuilding: false })
    let go = (): void => undefined
    main.printGate = new Promise((r) => (go = r))
    const done = s().buildPosters()
    await rest()
    s().removeAsset('asset-bust')
    expect(s().project.assets.some((a) => a.id === 'asset-bust')).toBe(true)
    main.printGate = null
    go()
    await rest()
    await done
    expect(posters()).toHaveLength(3)
  })

  it('a copy of a poster is the person’s own: Build again and Clear leave it, and the next poster begins where the last one ends', async () => {
    await build()
    const end = Math.max(...s().project.clips.map((c) => c.start + c.duration))
    s().selectMany(of(pick(0).id).map((c) => c.id))
    s().copySelection()
    await s().placeCopies(s().clipboard!, end + 60)
    const copies = (): Clip[] => s().project.clips.filter((c) => c.start >= end + 58 && !c.poster)
    const made = copies()
    expect(made).toHaveLength(of(pick(0).id).length)
    type(`${THREE.replace('perfect', 'so perfect')}\nThe end`)
    await build()
    expect(Math.min(...of(pick(3).id).map((c) => c.start))).toBe(Math.max(...of(pick(2).id).filter((c) => c.text).map((c) => c.start + c.duration)) - 1)
    // They made room for the poster before them, and are what they were.
    expect(copies().map((c) => c.id)).toEqual(made.map((c) => c.id))
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    expect(s().project.clips.map((c) => c.id)).toEqual(made.map((c) => c.id))
  })

  it('for a project that was closed places nothing in the next one', async () => {
    let go = (): void => undefined
    await rest()
    main.printGate = new Promise((r) => (go = r))
    const done = s().buildPosters()
    await rest()
    s().newProject()
    main.printGate = null
    go()
    await rest()
    await done
    expect(s().project.clips).toEqual([])
    expect(s().past).toEqual([])
    expect(s().postersBuilding).toBe(false)
  })

  it('finds an outline again that was taken off the disk', async () => {
    await rest()
    main.uncut.add('bust')
    await build()
    expect(posters()).toHaveLength(3)
    expect(main.finds.filter((f) => f.pictures.includes(placeOf('bust.jpg')))).toHaveLength(2)
  })

  it('says a photo is missing and places nothing', async () => {
    await rest()
    main.gone.add('bust')
    await build()
    expect(notices()).toEqual([PICTURE_GONE])
    expect(s().project.clips).toEqual([])
  })

  it('after the video became wide the lines have designs that fit it, in the same undo step', async () => {
    await build()
    const before = steps()
    s().setAspect('16:9')
    expect(steps()).toBe(before + 1)
    const { width, height } = s().project.settings
    expect({ width, height }).toEqual(WIDE)
    const lines = linesOf(THREE)
    expect(lines.every((line, i) => s().posterRow(line, saved().lines[i]).ok)).toBe(true)
    expect(s().posterPlan().plan!.notes[0]).toContain('The video is 16:9 now')
  })

  it('a design that was chosen gives way too where the new shape cannot hold it, with the tile closed as well', async () => {
    const line = linesOf(THREE)[0]
    s().setAspect('16:9')
    // Its letters stand in front of the photo, wider than a tall video.
    const mine = 'front.0'
    s().setPosterDesign(pick(0).id, mine)
    expect(s().posterRow(line, pick(0)).ok).toBe(true)
    s().setShelfTool('text')
    const before = steps()
    s().setAspect('9:16')
    expect(steps()).toBe(before + 1)
    expect(saved().lines[0].design).not.toBe(mine)
    expect(s().posterRow(line, saved().lines[0]).ok).toBe(true)
    s().undo()
    expect(saved().lines[0].design).toBe(mine)
  })
})

describe('what was made for the posters', () => {
  const files = (): string[] => s().project.assets.map((a) => a.id)
  const named = (name: string): string[] => s().project.assets.filter((a) => a.name.startsWith(name)).map((a) => a.name)
  /** What Upload shows: MediaPool.tsx's own rule. */
  const tiles = (): string[] => {
    const made = madeForPosters(s().project)
    return s().project.assets.filter((a) => a.broughtBy !== PROP_SOUND_RULE && !made.has(a.id)).map((a) => a.name)
  }
  const picture = (i: number): Clip => of(pick(i).id).find((c) => c.poster!.part === 'picture')!
  beforeEach(async () => {
    await drop('bust')
    type('The camera never lies\nWe drank coffee till noon\nShe said yes')
    await rest()
    s().setPosterPictures(pick(0).id, [{ prop: 'camera' }])
    s().setPosterPictures(pick(1).id, [{ prop: 'coffee cup' }])
    s().setPosterPictures(pick(2).id, [{ asset: 'asset-bust' }])
    await rest()
    await build()
    expect(files().length).toBeGreaterThan(12)
    expect(tiles()).toEqual(['bust.jpg'])
  })

  it.each<[string, () => void]>([
    ['Delete with all of it selected', () => (s().selectAll(), s().deleteSelection())],
    ['Ripple delete', () => (s().selectAll(), s().rippleDeleteSelection())],
    ['Cut', () => (s().selectAll(), s().cutSelection())],
    ['Clear', () => s().clearPosters()]
  ])('goes with them, by %s, in its one step, and Undo and Redo bring it back and take it', async (_what, press) => {
    await rest(CLEAR_WAITS_MS)
    const [there, before] = [s().project, steps()]
    press()
    expect(files()).toEqual(['asset-bust'])
    expect(steps()).toBe(before + 1)
    const gone = s().project
    s().undo()
    expect(s().project).toBe(there)
    s().redo()
    expect(s().project).toBe(gone)
    // And the next Build makes it all again, with nothing left over from the first.
    await build()
    expect(posters()).toHaveLength(3)
    expect(tiles()).toEqual(['bust.jpg'])
    expect(files()).toHaveLength(there.assets.length)
  })

  it('goes one by one: a word takes its own, a picture its print, its prop and its sound, and the others keep theirs', async () => {
    const before = files()
    const word = of(pick(2).id).find((c) => c.text)!
    s().removeClip(word.id)
    expect(files()).toEqual(before.filter((id) => id !== word.assetId))
    expect(named('camera')).toHaveLength(2)
    s().removeClip(picture(0).id)
    expect([named('camera'), named('coffee'), named('shutter')]).toEqual([[], ['coffee_cup.jpg', 'coffee_cup.jpg (printed dots)'], []])
    s().removeClip(picture(2).id)
    // The photo is the person's.
    expect(named('bust')).toEqual(['bust.jpg'])
    expect(tiles()).toEqual(['bust.jpg'])
  })

  it('stays while anything else shows it, a copy the person made or another print of the prop', async () => {
    s().selectMany([picture(0).id])
    await s().duplicateSelection()
    const copy = s().selectedClipIds[0]
    expect(s().project.clips.find((c) => c.id === copy)!.poster).toBeUndefined()
    s().removeClip(picture(0).id)
    expect(named('camera')).toEqual(['camera.jpg', 'camera.jpg (printed dots)'])
    // Printed in another colour, the copy's is another picture of the same prop as the poster's.
    s().undo()
    const printed = s().setPrintedDots(copy, { ink: '#c00000' })
    await rest()
    await printed
    expect(named('camera')).toHaveLength(3)
    s().removeClip(picture(0).id)
    expect(named('camera')).toEqual(['camera.jpg', 'camera.jpg (printed dots)'])
    expect(s().project.assets.some((a) => a.id === s().project.clips.find((c) => c.id === copy)!.assetId)).toBe(true)
  })

  it('a poster cut and pasted has all of it again, the picture each print was made from too', async () => {
    s().selectMany(of(pick(0).id).map((c) => c.id))
    s().cutSelection()
    expect(named('camera')).toEqual([])
    await s().pasteClipboard()
    const here = new Set(files())
    const pasted = s().project.clips.filter((c) => s().selectedClipIds.includes(c.id))
    expect(pasted.length).toBeGreaterThan(4)
    for (const c of s().project.clips) expect(here.has(c.assetId), c.id).toBe(true)
    for (const a of s().project.assets) if (a.cutout) expect(here.has(a.cutout.of), a.name).toBe(true)
    expect(named('camera')).toEqual(['camera.jpg (printed dots)', 'camera.jpg'])
  })

  it('a prop a poster shows as it is, with Photo pressed, goes with it too', async () => {
    await s().setPrintedDots(picture(0).id, null)
    expect([named('camera'), tiles()]).toEqual([['camera.jpg'], ['bust.jpg']])
    s().removeClip(picture(0).id)
    expect(named('camera')).toEqual([])
  })

  it('but a prop the person has put into a folder is theirs: Upload shows it, and nothing takes it away', async () => {
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    const mine = { ...photoAt('mine'), name: 'camera', path: '/app/assets/app_props/camera.png', library: true as const }
    s().update((p) => ({ ...p, assets: [...p.assets, mine] }))
    s().makeFolder('Props', [mine.id])
    await build()
    // The print was made from that very one.
    expect(s().project.assets.find((a) => a.id === picture(0).assetId)!.cutout!.of).toBe(mine.id)
    expect(tiles()).toEqual(['bust.jpg', 'camera'])
    s().removeClip(picture(0).id)
    expect(files()).toContain(mine.id)
    s().undo()
    await rest(CLEAR_WAITS_MS)
    s().clearPosters()
    expect(files()).toEqual(['asset-bust', mine.id])
  })

  it('one of the app’s own pictures that this copy does not have is a missing file, and none once the line has another', async () => {
    const away = s().project.assets.filter((a) => a.name.startsWith('camera')).map((a) => a.id)
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (away.includes(a.id) ? { ...a, offline: true } : a)) } })
    const names = (assets: { name: string }[]): string[] => assets.map((a) => a.name)
    // Export refuses for the print, and it is the prop that is to be found: the print is made from it.
    expect([names(offlineAssets(s().project)), names(missingFiles(s().project))]).toEqual([['camera.jpg (printed dots)'], ['camera.jpg']])
    expect(tiles()).toEqual(['bust.jpg'])
    s().setPosterPictures(pick(0).id, [{ prop: 'heart' }])
    await rest()
    await build()
    expect([offlineAssets(s().project), missingFiles(s().project), named('camera')]).toEqual([[], [], []])
  })
})

describe('Look', () => {
  beforeEach(async () => {
    await drop('bust', 'couple')
    type(THREE)
    s().settlePosters(true)
    await rest()
  })

  it('before a Build it is written at once, one step', () => {
    const before = steps()
    s().setPosterLook({ letters: 'typed' })
    expect(steps()).toBe(before + 1)
    expect(saved().look.letters).toBe('typed')
    s().setPosterLook({ paper: '#ffffff' })
    expect(saved().look).not.toHaveProperty('light')
  })

  it('after a Build prints first, then changes every poster in one step, and the newest wish is the one that lands', async () => {
    await build()
    const before = steps()
    const was = s().project
    let go = (): void => undefined
    main.printGate = new Promise((r) => (go = r))
    main.prints = []
    s().setPosterLook({ ink: '#0f6a4a' })
    expect(s().posterLook?.ink).toBe('#0f6a4a')
    await rest()
    expect(s().project).toBe(was)
    expect(s().posterWork?.line).toMatch(/^Printing/)
    expect(s().postersBuilding).toBe(false)
    s().setPosterLook({ ink: '#2442e6' })
    main.printGate = null
    go()
    await rest(3000)
    expect(s().posterLook).toBeNull()
    expect(saved().look.ink).toBe('#2442e6')
    expect(steps()).toBe(before + 1)
    const inked = s().project.clips.filter((c) => c.text && c.poster?.role === 'ink')
    expect(inked.length).toBeGreaterThan(0)
    expect(inked.every((c) => c.text!.color === '#2442e6')).toBe(true)
    expect(s().project.assets.filter((a) => a.cutout).every((a) => a.cutout!.look.ink === '#2442e6')).toBe(true)
    s().undo()
    expect(s().project).toBe(was)
  })

  /** The page's rows and its foot each ask in a selector, by turns: another answer each time and it draws for ever. */
  it('while it prints, the page is given the same answers for the same question', async () => {
    await build()
    main.printGate = new Promise(() => undefined)
    s().setPosterLook({ ink: '#0f1230' })
    for (let turn = 0; turn < 2; turn++) {
      await rest()
      expect(s().posterLook).not.toBeNull()
      const asked = (): unknown[] => [s().posterPlan(), s().posterList(), ...linesOf(THREE).flatMap((line, i) => [s().posterRow(line, pick(i)), s().posterOffers(line, pick(i))])]
      const first = asked()
      asked().forEach((answer, i) => expect(answer, String(i)).toBe(first[i]))
      // The rows are in the new look before the timeline is.
      const row = s().posterRow('She said yes', pick(2))
      expect(row.ok && row.poster.parts.some((p) => p.text?.color === '#0f1230')).toBe(true)
      s().setPosterLook({ ink: '#0f1230' })
    }
    main.printGate = null
    s().cancelPosters()
  })

  it('an Undo while it prints takes the wish back, and not the Build or a line that was typed before it', async () => {
    await build()
    type(`${THREE}\nThe end`)
    s().settlePosters(true)
    const was = s().project
    main.printGate = new Promise(() => undefined)
    s().setPosterLook({ ink: '#0f1230' })
    await rest()
    s().undo()
    expect(s().posterLook).toBeNull()
    main.printGate = null
    await rest(3000)
    expect(s().project).toBe(was)
    expect(notices()).toEqual([])
    s().setPosterLook({ ink: '#0f1230' })
    s().setShelfTool('text')
    s().undo()
    await rest(3000)
    expect(s().project).toBe(was)
    expect(notices()).toEqual([LOOK_STOPPED])
  })

  it('one that is chosen right after a Stop lands, though the stopped one has not ended yet', async () => {
    await build()
    let end = (): void => undefined
    const { cancelCutouts } = main.forge
    // A computer that takes its time to stop.
    main.forge.cancelCutouts = async (ask: { id: string }) => {
      await new Promise<void>((go) => (end = go))
      return (cancelCutouts as (ask: { id: string }) => Promise<void>)(ask)
    }
    main.printGate = new Promise(() => undefined)
    s().setPosterLook({ ink: '#0f1230' })
    await rest()
    s().cancelPosters()
    main.printGate = null
    s().setPosterLook({ ink: '#2442e6' })
    end()
    await rest(50)
    expect(s().posterLook?.ink).toBe('#2442e6')
    await rest(3000)
    expect(s().posterLook).toBeNull()
    expect(saved().look.ink).toBe('#2442e6')
  })

  it('chosen again after a Stop, it is printed again', async () => {
    await build()
    main.printGate = new Promise(() => undefined)
    s().setPosterLook({ ink: '#0f1230' })
    await rest()
    s().cancelPosters()
    main.printGate = null
    s().setPosterLook({ ink: '#0f1230' })
    await rest(3000)
    expect(saved().look.ink).toBe('#0f1230')
  })

  it('while it prints Clear waits; and once no poster is there, the look that is chosen then is the one that stays', async () => {
    await build()
    await rest(CLEAR_WAITS_MS)
    let go = (): void => undefined
    main.printGate = new Promise((r) => (go = r))
    s().setPosterLook({ ink: '#0f1230' })
    await rest()
    s().clearPosters()
    expect(s().project.clips.some((c) => c.poster)).toBe(true)
    s().selectMany(s().project.clips.map((c) => c.id))
    s().deleteSelection()
    s().setPosterLook({ ink: '#2442e6' })
    main.printGate = null
    go()
    await rest(3000)
    expect(saved().look.ink).toBe('#2442e6')
  })

  it('finds the pictures of a poster whose line is gone from the box, a photo and one of the app’s own', async () => {
    open(openProject(['bust']))
    type('She said yes\nThe light was perfect\nThe end')
    await rest()
    await build()
    type('The end')
    s().settlePosters(true)
    // As when the project is opened again: nothing is known of either.
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (a.id === 'asset-bust' ? { ...a, path: '/photos/later/bust.jpg' } : a)) } })
    useCatalog.setState({ root: '/app/later/assets' })
    s().setPosterLook({ ink: '#0f1230', dot: 0.02 })
    await rest(3000)
    expect(s().posterLook).toBeNull()
    expect(saved().look.ink).toBe('#0f1230')
    expect(posters()).toHaveLength(3)
  })

  it('a Stop leaves the posters as they were', async () => {
    await build()
    const was = s().project
    main.printGate = new Promise(() => undefined)
    s().setPosterLook({ ink: '#0f1230' })
    await rest()
    s().cancelPosters()
    expect(s().posterLook).toBeNull()
    main.printGate = null
    await rest()
    expect(s().project).toBe(was)
    expect(s().posterLook).toBeNull()
    expect(s().posterWork).toBeNull()
  })
})

describe('the small prints', () => {
  it('are made for the rows and the open row’s designs, small, each once', async () => {
    // In colours of its own, as in the tests after it: the prints of the others are still known.
    s().setPosterLook({ ink: '#010207' })
    await drop('bust')
    type('She said yes')
    await rest()
    const row = (): ReturnType<ReturnType<typeof s>['posterRow']> => s().posterRow('She said yes', pick(0))
    const got = row()
    expect(got.ok && got.poster.prints.every((want) => s().posterPrint(want))).toBe(true)
    const asked = main.prints.flatMap((p) => p.prints)
    expect(asked.map((p) => p.side)).toEqual(asked.map(() => 360))
    expect(asked.length).toBeGreaterThan(0)
    s().openPosterRow(pick(0).id)
    await rest(4000)
    const offers = s().posterOffers('She said yes', pick(0)).filter((o) => o.ok)
    expect(offers.length).toBeGreaterThan(6)
    for (const { design } of offers) {
      const card = s().posterIn('She said yes', pick(0), design)
      expect(card.ok && card.poster.prints.every((want) => s().posterPrint(want)), design).toBe(true)
    }
    const again = main.prints.length
    s().refreshPosters()
    await rest()
    expect(main.prints).toHaveLength(again)
  })

  it('of thirty rows and no more, however long the list is', async () => {
    s().setPosterLook({ ink: '#010205' })
    const lines = Array.from({ length: 34 }, (_, i) => `We drank coffee ${i}`)
    type(lines.join('\n'))
    await rest(10_000)
    const printed = (i: number, design = pick(i).design!): boolean => {
      const got = s().posterIn(lines[i], pick(i), design)
      return got.ok && got.poster.prints.every((want) => s().posterPrint(want) !== null)
    }
    expect(lines.slice(0, 30).every((_, i) => printed(i))).toBe(true)
    // The picture is there, but not in this design.
    const other = s().posterOffers(lines[32], pick(32)).find((o) => o.ok && !printed(32, o.design))!
    s().setPosterDesign(pick(32).id, other.design)
    await rest(10_000)
    expect(printed(32)).toBe(false)
    s().setPosterDesign(pick(2).id, other.design)
    await rest(10_000)
    expect(printed(2)).toBe(true)
  })

  it('one that could not be printed is asked for again when the tile is opened again', async () => {
    s().setPosterLook({ ink: '#010206' })
    const { printCutouts } = main.forge
    main.forge.printCutouts = async ({ prints }: { prints: unknown[] }) => prints.map(() => ({ missing: 'cut' }))
    await drop('bust')
    type('She said yes')
    await rest(3000)
    const small = (): boolean => {
      const row = s().posterRow('She said yes', pick(0))
      return row.ok && row.poster.prints.every((want) => s().posterPrint(want) !== null)
    }
    expect(small()).toBe(false)
    main.forge.printCutouts = printCutouts
    s().refreshPosters()
    await rest(3000)
    expect(small()).toBe(false)
    s().refreshPosters(true)
    await rest(3000)
    expect(small()).toBe(true)
  })

  it('a photo whose outline has left the disk is found again and printed; one time, where the disk keeps none', async () => {
    // In colours of its own: the prints of the tests before this one are still known.
    s().setPosterLook({ ink: '#010203' })
    await drop('bust', 'couple')
    main.uncut.add('bust')
    type('She said yes\nWe cried')
    await rest(100)
    main.holding.add('bust')
    await rest(3000)
    main.held.get('bust')!()
    await rest(3000)
    const small = (i: number): boolean => {
      const row = s().posterRow(linesOf(list().words)[i], pick(i))
      return row.ok && row.poster.prints.every((want) => s().posterPrint(want) !== null)
    }
    expect([small(0), small(1)]).toEqual([true, true])
    const finds = (name: string): number => main.finds.filter((f) => f.pictures.includes(placeOf(`${name}.jpg`))).length
    expect(finds('bust')).toBe(2)
    const always = { delete: (name: string) => name === 'couple' }
    main.uncut = always as unknown as Set<string>
    s().setPosterLook({ ink: '#010204' })
    await rest(20_000)
    expect(finds('couple')).toBe(2)
    expect(s().posterRow('We cried', pick(1)).ok).toBe(true)
  })
})

describe('photos that are not where they were', () => {
  const lost = (names: string[], back = false): void => {
    const ids = names.map((name) => `asset-${name}`)
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (ids.includes(a.id) ? { ...a, offline: back ? undefined : true } : a)) } })
    s().refreshPosters()
  }
  const PHOTOS = ['bust', 'couple', 'hung']
  const FOUR = 'The light was perfect\nShe said yes\nWe cried and danced\nCome and see us'
  const picked = (): unknown[] => list().lines.map(({ pictures, design }) => [pictures, design])
  const clipsOf = (at: number): string[] => of(pick(at).id).map((c) => c.id)

  it('do not keep a changed line from being built: the posters that are not made again need none', async () => {
    await drop(...PHOTOS)
    type(FOUR)
    await rest()
    await build()
    const shows = list().lines.map(({ pictures }) => pictures!.some((p) => 'asset' in p))
    expect(shows.filter(Boolean)).toHaveLength(3)
    const words = shows.indexOf(false)
    lost(PHOTOS)
    await rest()
    const before = [0, 1, 2, 3].map(clipsOf)
    const lines = FOUR.split('\n')
    lines[words] += ' again'
    type(lines.join('\n'))
    await rest()
    expect(s().posterPlan().problem).toBeNull()
    expect(s().posterPlan().plan?.problem).toBeNull()
    await build()
    expect(notices()).toEqual([])
    const after = [0, 1, 2, 3].map(clipsOf)
    expect(after.map((ids, i) => ids.join() === before[i].join())).toEqual([0, 1, 2, 3].map((i) => i !== words))
    // One of the others changed: that one needs its photo.
    lines[shows.indexOf(true)] += ' once more'
    type(lines.join('\n'))
    await rest()
    expect(s().posterPlan().problem).toBe(`Line ${shows.indexOf(true) + 1}: its picture is missing.`)
    s().setPosterPictures(pick(shows.indexOf(true)).id, [])
    await rest()
    expect(s().posterPlan().problem).toBeNull()
  })

  it('one from Upload that is chosen for a line is cut out then', async () => {
    open(openProject(['hung']))
    await drop('bust')
    type('She said yes')
    await rest()
    expect(main.finds.flatMap((f) => f.pictures)).not.toContain(placeOf('hung.jpg'))
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-hung' }])
    await rest()
    expect(main.finds.flatMap((f) => f.pictures)).toContain(placeOf('hung.jpg'))
  })

  it('another shape of video gives nothing to a project the tile was never open in', () => {
    const posters: PosterList = { words: 'She said yes', lines: [{ id: 'a' }], look: list().look }
    s().loadProject({ ...openProject(), id: 'other', posters }, '/x/other.forge', [])
    s().setAspect('16:9')
    expect(saved()).toEqual(posters)
  })

  it('chosen from a dialog that a project was closed under are not the next one’s', async () => {
    let choose: (paths: string[]) => void = () => undefined
    main.forge.pickMedia = () => new Promise((go) => (choose = go))
    const picked = s().pickPosterPhotos()
    open({ ...openProject(), id: 'other' })
    choose([placeOf('bust.jpg')])
    await picked
    await rest()
    expect(s().project.assets).toEqual([])
  })

  it('what comes by itself when one is cut out is work that is not saved yet', async () => {
    main.holding.add('bust')
    await drop('bust')
    type('She said yes')
    s().settlePosters(true)
    await rest()
    expect(pick(0).design).toBeUndefined()
    useEditor.setState({ dirty: false })
    main.held.get('bust')!()
    await rest()
    expect(pick(0).design).toBeDefined()
    expect(s().dirty).toBe(true)
  })

  it('are not waited for either, where a poster that stays shows them', async () => {
    await drop('bust')
    type('She said yes\nThe light was perfect')
    await rest()
    await build()
    const words = list().lines.findIndex(({ pictures }) => pictures!.every((p) => !('asset' in p)))
    // As when the project is opened again: nothing is known of the photo, and finding it takes its time.
    main.holding.add('bust')
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (a.id === 'asset-bust' ? { ...a, path: '/photos/again/bust.jpg' } : a)) } })
    type(list().words.replace(linesOf(list().words)[words], 'We cried'))
    await rest()
    const was = of(pick(1 - words).id).map((c) => c.id)
    await build()
    expect(s().postersBuilding).toBe(false)
    expect(of(pick(words).id).some((c) => c.text?.content.toLowerCase().includes('cried'))).toBe(true)
    expect(of(pick(1 - words).id).map((c) => c.id)).toEqual(was)
  })

  it('can be shorter or longer all the same, and one is not made again by its own press', async () => {
    await drop('bust')
    type('She said yes\nThe light was perfect')
    await rest()
    await build()
    const at = list().lines.findIndex(({ pictures }) => pictures!.some((p) => 'asset' in p))
    lost(['bust'])
    const was = clipsOf(at)
    s().setPosterSeconds(pick(at).id, 6)
    await build()
    expect(clipsOf(at)).toEqual(was)
    const picture = of(pick(at).id)[0]
    expect(picture.duration).toBeGreaterThanOrEqual(5 * s().project.settings.fps)
    void s().remakePoster(pick(at).id)
    await rest(3000)
    expect(clipsOf(at)).toEqual(was)
    expect(s().postersBuilding).toBe(false)
  })

  it('dropped here are found again: the same photos, not new ones, in the one undo step of the drop', async () => {
    await drop(...PHOTOS)
    type(FOUR)
    await rest()
    const [assets, picks] = [s().project.assets.length, picked()]
    lost(PHOTOS)
    await rest()
    expect(s().posterPhotos()).toEqual({ here: 0, used: 0, away: 3 })
    // Moved: another folder, the same names and sizes. The first is another photo of that name.
    const moved = (name: string): string => `/moved/${name}.jpg`
    main.forge.probe = async (paths: string[]) => ({
      assets: paths.map((path) => ({ ...photoAt('bust'), id: `new-${path}`, path, name: path.split('/').pop()!, size: path.includes('bust') ? 7 : 1000 })), failed: []
    })
    const steps = s().past.length
    await s().addPosterPhotos(['couple', 'hung'].map(moved))
    await rest()
    expect(s().past.length).toBe(steps + 1)
    expect(s().project.assets).toHaveLength(assets)
    expect(s().project.assets.filter((a) => a.offline).map((a) => a.id)).toEqual(['asset-bust'])
    expect(s().project.assets.find((a) => a.id === 'asset-couple')!.path).toBe(moved('couple'))
    expect(picked()).toEqual(picks)
    expect(list().photos).toEqual(PHOTOS.map((name) => `asset-${name}`))
    expect(s().posterPhotos()).toMatchObject({ here: 2, away: 1 })
    await s().addPosterPhotos([moved('bust')])
    expect(s().project.assets).toHaveLength(assets + 1)
    expect(s().project.assets.find((a) => a.id === 'asset-bust')!.offline).toBe(true)
    // The drive is back, and the photo is dropped from where it always was.
    await s().addPosterPhotos([placeOf('bust.jpg')])
    expect(s().project.assets.find((a) => a.id === 'asset-bust')!.offline).toBeUndefined()
    expect(s().project.assets).toHaveLength(assets + 1)
  })
})
