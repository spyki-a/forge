import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_DIRECTOR, publicConfig, type CompletionRequest } from '@shared/director/provider'
import { MOST_LOOKED, PHOTO_WITHIN_MS } from '@shared/posters/ask'
import { designOf } from '@shared/posters/layouts'
import type { PosterList, PosterPick } from '@shared/posters/types'
import { emptyProject } from '@shared/timeline'
import { catalog, FACES, openProject, placeOf, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * Match photos in the real store (src/renderer/src/posters.ts): the AI model
 * looks at the photos and picks one for each line. Main is played, and the
 * model with it: it knows each photo by its file's name, and each line by a
 * table.
 */
vi.mock('@shared/posters/letters', async (original) => {
  const { measure } = await import('../fixtures/posters')
  return { ...(await original<typeof import('@shared/posters/letters')>()), measureWith: () => measure }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { CLEAR_WAITS_MS, MATCH_ALL_ALIKE, MATCH_ALL_YOURS, MATCH_AS_IT_WAS, MATCH_CANNOT_SEE, MATCH_KEPT, MATCH_NO_LINE, MATCH_NO_USE, MATCH_NOT_ANSWERED, MATCH_SAW_NONE, MATCH_STOPPED } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const steps = (): number => s().past.length
const list = (): PosterList => s().posterList()
const pick = (i: number): PosterPick => list().lines[i]
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
const type = (words: string): void => (s().typePosterWords(words), s().settlePosters(true))
const shows = (): string[] => list().lines.map(({ pictures }) => (pictures ?? []).map((p) => ('asset' in p ? p.asset.replace('asset-', '') : p.prop)).join())
const said = (): string | null => s().posterMatchSaid()

const LINES = ['We opened our cafe in March', 'She said yes', 'The light was perfect']
const THREE = LINES.join('\n')

/** The AI model. What it wrote of each photo, and which it wants for a line, by the file's name; null for none of them. */
interface Played {
  asked: CompletionRequest[]
  wrote: Record<string, string>
  wants: Record<string, string | null>
  /** Asks wait while this is set, and go on when it is called. */
  held: (() => void)[] | null
  /** Thrown at the next look, or the next choice. */
  fails: { look?: string; choice?: string }
  /** The photos, and the lines, it answers about in prose. */
  prose: Set<string>
}
let main: PlayedMain
let ai: Played
/** The second time a photo is shown it is told of. */
const tells = (request: CompletionRequest): boolean => JSON.stringify(request.schema).includes('"about"')
const looks = (): string[] => ai.asked.filter((r) => !tells(r)).flatMap((r) => (r.images ?? []).map((path) => path.split('/').pop()!.replace('.jpg', '')))
const lineOf = ({ user }: CompletionRequest): string => user.split('THE LINE:\n')[1].split('\n')[0].replace(/\[\d+\]/g, '')
const choices = (): string[] => ai.asked.filter((r) => !r.images).map(lineOf)
function playModel(): void {
  ai = { asked: [], wrote: { bust: 'a woman alone', couple: 'a couple laughing', hung: 'a man with a camera' }, wants: { [LINES[0]]: 'hung', [LINES[1]]: 'couple', [LINES[2]]: 'bust' }, held: null, fails: {}, prose: new Set() }
  main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `key ${p}`]))
  main.forge.measurePhotos = vi.fn(async () => ({ measures: [], keys: {} }))
  main.forge.directorComplete = async (request: CompletionRequest) => {
    ai.asked.push(request)
    if (ai.held) await new Promise<void>((go) => ai.held!.push(go))
    const [path] = request.images ?? []
    const fails = path ? ai.fails.look : ai.fails.choice
    if (fails) throw new Error(`Error invoking remote method 'director:complete': Error: ${fails}`)
    const name = path?.split('/').pop()!.replace('.jpg', '')
    if (ai.prose.has(name ?? lineOf(request))) return { text: 'What a lovely picture!', model: 'm', provider: 'openai', truncated: false }
    let answer: object
    if (tells(request)) answer = { words: `This is ${ai.wrote[name!]}.`, about: 'one two three four five six' }
    else if (path) answer = { reasoning: 'r', people: 'one', shot: 'close', mood: 'warm', product_visible: 'no', hero: 'usable', words: ai.wrote[name!] }
    else {
      const wants = ai.wants[lineOf(request)]
      const rows = request.user.split('PHOTOS:\n')[1].split('\n\n')[0].split('\n')
      answer = { word: 1, photo: wants ? rows.findIndex((row) => row.includes(`: ${ai.wrote[wants]}. This is `)) + 1 : 0 }
    }
    return { text: JSON.stringify(answer), model: 'm', provider: 'openai', truncated: false }
  }
}

/** The tile open on these lines, with these photos dropped, everything it waits for there, and nothing to undo. */
async function open(words = THREE, photos = ['bust', 'couple', 'hung']): Promise<void> {
  useEditor.setState({ ...useEditor.getInitialState(), project: openProject(), projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16' })
  s().refreshPosters(true)
  type(words)
  await s().addPosterPhotos(photos.map((name) => placeOf(`${name}.jpg`)))
  await rest()
  useEditor.setState({ past: [], future: [] })
}
const match = async (): Promise<void> => {
  await rest(CLEAR_WAITS_MS)
  const done = s().matchPosterPhotos()
  await rest()
  await done
}
/** The next `n` asks answered, one after the other. */
const answer = async (n = 1): Promise<void> => {
  for (let i = 0; i < n; i++) {
    ai.held!.shift()!()
    await rest(0)
  }
}

/** Every photo looked at, and told of. */
const seen = async (): Promise<void> => {
  while (s().posterMatching?.startsWith('Looking')) await answer()
}

/** Each test an hour after the last: the store remembers when a match ended. */
let hour = 0
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.UTC(2026, 11, 27, (hour += 1)) })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  stubPage(main)
  playModel()
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
  await open()
})
afterEach(async () => {
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('one press', () => {
  it('has each photo looked at once, a photo picked for each line, and is one undo step', async () => {
    expect(shows()).toEqual(['bust', 'couple', 'hung'])
    expect(ai.asked).toEqual([])
    const before = list()
    await match()
    expect(shows()).toEqual(['hung', 'couple', 'bust'])
    expect(looks()).toEqual(['bust', 'couple', 'hung'])
    expect(choices()).toEqual(LINES)
    // What it shows already is no change: the very same pick.
    expect(pick(1)).toBe(before.lines[1])
    for (const i of [0, 2]) expect(designOf(pick(i).design!)!.layout.pictures).toBe(1)
    expect(steps()).toBe(1)
    expect(s().posterMatching).toBeNull()
    expect(said()).toBeNull()
    s().undo()
    expect(shows()).toEqual(['bust', 'couple', 'hung'])
    s().redo()
    expect(shows()).toEqual(['hung', 'couple', 'bust'])

    // Again: what was seen is known, and nothing changes. Another photo is looked at alone.
    ai.asked = []
    await match()
    expect(looks()).toEqual([])
    expect([steps(), said()]).toEqual([1, MATCH_AS_IT_WAS])
    ai.wrote.child = 'a child asleep'
    await s().addPosterPhotos([placeOf('child.jpg')])
    await match()
    expect(looks()).toEqual(['child'])
  })

  it('asks for the looks alone, in words of its own: the Director’s line and what is measured for it are left out', async () => {
    const told: unknown[] = []
    const stage: unknown[] = []
    const end = useEditor.subscribe((now) => (told.push(now.posterMatching), stage.push(now.directStage)))
    await match()
    end()
    const once = told.filter((line, i) => line !== told[i - 1])
    expect(once.filter((line) => line !== null)).toEqual(['Looking at your photos', 'Looking at photo 1 of 3', 'Looking at photo 2 of 3', 'Looking at photo 3 of 3', 'Choosing photos, 1 of 3', 'Choosing photos, 2 of 3', 'Choosing photos, 3 of 3'])
    expect(new Set(stage)).toEqual(new Set([null]))
    expect(main.forge.measurePhotos).not.toHaveBeenCalled()
    expect(ai.asked[0].user).toContain('the product is "not named"')
    // What it wrote is kept for the Director, and is no undo step of its own.
    expect(Object.values(s().project.vision!).map((v) => v.look!.words)).toEqual(['a woman alone', 'a couple laughing', 'a man with a camera'])
  })

  it('leaves a line alone whose picture the person chose, before it and while it runs', async () => {
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust' }])
    ai.wants[LINES[2]] = 'couple'
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(0)
    await seen()
    expect(choices()).toEqual([LINES[1]])
    s().setPosterPictures(pick(2).id, [{ prop: 'camera' }])
    await answer(2)
    // The one before it shows the couple too: asked once more, without it, and then without the script.
    await answer(2)
    await done
    expect(shows()).toEqual(['bust', 'couple', 'camera'])
    expect(choices()).not.toContain(LINES[0])
  })

  it('a line none of them suits gets what its words bring, and a photo that stands on no poster is named', async () => {
    ai.wants = { [LINES[0]]: null, [LINES[1]]: 'couple', [LINES[2]]: 'hung' }
    await match()
    expect(shows()).toEqual(['coffee cup', 'couple', 'hung'])
    expect(s().posterPhotos()).toMatchObject({ here: 3, used: 2 })
    expect(said()).toBe('bust.jpg is on no poster.')
    // Until something is done after it.
    type(`${THREE}!`)
    expect(said()).toBeNull()
    s().undo()
    s().undo()
    expect(said()).toBeNull()
  })

  it('leaves a number, an offer and a turn the posters made for their words, whatever the model would say', async () => {
    const typed = [...LINES, 'We sold 90 chairs in May', '50% off until Sunday', 'Not a studio, but a home']
    await open(typed.join('\n'))
    for (const line of typed) ai.wants[line] ??= 'couple'
    const before = list()
    expect(shows()).toEqual(['bust', 'couple', 'hung', '', '', ''])
    await match()
    expect(choices()).toEqual(LINES)
    expect(shows()).toEqual(['hung', 'couple', 'bust', '', '', ''])
    for (const i of [3, 4, 5]) expect(pick(i)).toBe(before.lines[i])
  })

  it('but for a photo that is on no other: that one takes a number’s design away', async () => {
    const typed = [...LINES, 'We sold 90 chairs in May', '50% off until Sunday']
    await open(typed.join('\n'))
    ai.wants = { ...ai.wants, [LINES[2]]: 'couple', [typed[3]]: 'bust', [typed[4]]: 'bust' }
    const before = list()
    await match()
    // The third line wanted the photo beside it, and was asked once more without it, and then without the script.
    expect(choices()).toEqual([...LINES, LINES[2], LINES[2], typed[3]])
    expect(shows()).toEqual(['hung', 'couple', 'couple', 'bust', ''])
    expect(designOf(pick(3).design!)!.layout.pictures).toBe(1)
    expect(pick(4)).toBe(before.lines[4])
    expect([steps(), said()]).toEqual([1, null])
  })

  it('and when none of them suits such lines, that is said; when no line is left to pick for, too, and nothing is asked', async () => {
    const typed = ['We sold 90 chairs in May', '50% off until Sunday']
    await open(typed.join('\n'), [])
    await s().addPosterPhotos(['bust', 'couple'].map((name) => placeOf(`${name}.jpg`)))
    await rest()
    ai.wants = {}
    await match()
    // Neither photo suits them, so both have their own posters again.
    expect(shows()).toEqual(['', ''])
    ai.asked = []
    await match()
    expect([choices(), said()]).toEqual([typed, MATCH_KEPT])
    for (const { id, design } of list().lines) s().setPosterDesign(id, design!)
    ai.asked = []
    await match()
    expect([ai.asked, said()]).toEqual([[], MATCH_NO_LINE])
  })

  it('asks nothing when every picture is the person’s own', async () => {
    for (const { id } of list().lines) s().setPosterPictures(id, [{ asset: 'asset-bust' }])
    const before = list()
    await match()
    expect(ai.asked).toEqual([])
    expect(said()).toBe(MATCH_ALL_YOURS)
    expect(list()).toBe(before)
  })
})

const told = (): string[] => ai.asked.filter(tells).map((r) => r.images![0].split('/').pop()!.replace('.jpg', ''))

describe('what the AI tells of a photo when it sees it again', () => {
  const photosIn = (): string[] => ai.asked.findLast((r) => !r.images)!.user.split('PHOTOS:\n')[1].split('\n\n')[0].split('\n')

  it('stands behind the look in each ask, is asked for once while the app is open, and is not in the project', async () => {
    await match()
    expect(told()).toEqual(['bust', 'couple', 'hung'])
    expect(photosIn()[0]).toBe('1: a woman alone. This is a woman alone. About: one two three four five six')
    expect(JSON.stringify(s().project)).not.toContain('This is ')
    ai.asked = []
    await match()
    expect([told(), looks()]).toEqual([[], []])
    // Another file under that name is another photo.
    main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, p.includes('bust') ? 'key new' : `key ${p}`]))
    ai.wrote.bust = 'a man alone'
    await match()
    expect([told(), looks()]).toEqual([['bust'], ['bust']])
    expect(photosIn()[0]).toContain('1: a man alone. This is a man alone.')
    // Nor do words of the file before it stand behind a look at this one, when the model stops between the two.
    main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, p.includes('bust') ? 'key newer' : `key ${p}`]))
    ai.wrote.bust = 'a dog alone'
    const complete = main.forge.directorComplete as (request: CompletionRequest) => Promise<object>
    main.forge.directorComplete = async (request: CompletionRequest) => {
      if (tells(request)) throw new Error('the server went away')
      return complete(request)
    }
    await match()
    expect(photosIn()[0]).toBe('1: a dog alone')
  })

  it('and a photo of which it tells nothing that can be read goes by the look alone, and is not asked about again', async () => {
    const complete = main.forge.directorComplete as (request: CompletionRequest) => Promise<object>
    main.forge.directorComplete = async (request: CompletionRequest) => {
      const answer = await complete(request)
      return tells(request) && request.images![0].includes('bust') ? { ...answer, text: 'So nice!' } : answer
    }
    await match()
    expect(photosIn()[0]).toBe('1: a woman alone')
    expect(said()).not.toContain('could not look')
    ai.asked = []
    await match()
    expect(told()).toEqual([])
  })
})

describe('an AI that does not tell of photos', () => {
  const FIVE = ['bust', 'couple', 'hung', 'bust-2', 'bust-3']
  let files = 0
  /** Its answers to the second ask are these, and it looks and chooses as ever. */
  const answers = async (tell: (path: string) => Partial<{ text: string }>): Promise<void> => {
    playModel()
    await open(THREE, FIVE)
    Object.assign(ai.wrote, { 'bust-2': 'a man at a desk', 'bust-3': 'a woman in the rain' })
    // Photos that nobody has seen: what was told of one is kept while the app is open.
    files++
    main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `key ${files} ${p}`]))
    const complete = main.forge.directorComplete as (request: CompletionRequest) => Promise<object>
    main.forge.directorComplete = async (request: CompletionRequest) => {
      const answer = await complete(request)
      return tells(request) ? { ...answer, ...tell(request.images![0]) } : answer
    }
  }
  const unlike = (): string[] => [...new Set(told())]

  it('but answers in prose is asked for three, and one that told of any for each', async () => {
    await answers(() => ({ text: 'What a lovely picture!' }))
    await match()
    expect([looks(), unlike(), choices().length > 0]).toEqual([FIVE, FIVE.slice(0, 3), true])
    expect(said()).not.toContain('did not answer')
    await answers((path) => (path.includes('couple') ? {} : { text: 'What a lovely picture!' }))
    await match()
    expect(unlike()).toEqual(FIVE)
  })

  it('but fails at it is asked once, and looks at them all and chooses by that', async () => {
    await answers(() => {
      throw new Error("Error invoking remote method 'director:complete': Error: The server returned 500")
    })
    for (const seen of [FIVE, []]) {
      ai.asked = []
      await match()
      expect([looks(), told().length, choices().length > 0]).toEqual([seen, 1, true])
      expect(said()).not.toBe(MATCH_NOT_ANSWERED)
    }
  })
})

describe('a photo the AI could not look at', () => {
  it('stays on its line, which is not asked about, and is named: it was not refused', async () => {
    ai.prose.add('couple')
    const before = list()
    await match()
    expect(shows()).toEqual(['hung', 'couple', 'bust'])
    expect(pick(1)).toBe(before.lines[1])
    expect(choices()).toEqual([LINES[0], LINES[2]])
    expect(said()).toBe('The AI could not look at couple.jpg.')
  })

  it('and with one that it saw left, no list is all that one', async () => {
    for (const name of ['couple', 'hung']) ai.prose.add(name)
    const typed = [...LINES, 'They came back anyway', 'She forgot her umbrella']
    await open(typed.join('\n'))
    ai.wants = Object.fromEntries(typed.map((line) => [line, 'bust']))
    ai.asked = []
    expect(shows().slice(0, 3)).toEqual(['bust', 'couple', 'hung'])
    await match()
    expect(shows()).toEqual(['bust', 'couple', 'hung', 'bust', 'umbrella'])
    expect(said()).toBe('The AI could not look at couple.jpg and hung.jpg.')
  })

  it('when no line is left without one, or it saw none, the list is as it was, and that is said', async () => {
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust' }])
    for (const name of ['couple', 'hung']) ai.prose.add(name)
    const before = list()
    await match()
    expect([choices(), said()]).toEqual([[], 'The AI could not look at couple.jpg and hung.jpg. Your list is as it was.'])
    ai.prose.add('bust')
    s().project.vision = undefined
    await match()
    expect([choices(), said()]).toEqual([[], MATCH_SAW_NONE])
    expect(list()).toBe(before)
  })

  it('and one that is dropped while it chooses stays where it landed', async () => {
    const LAST = 'They came back anyway'
    await open([...LINES, LAST].join('\n'))
    ai.wants[LAST] = 'hung'
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(0)
    await seen()
    await s().addPosterPhotos([placeOf('child.jpg')])
    await rest()
    expect(shows()[3]).toBe('child')
    await answer(4)
    await done
    expect(shows()).toEqual(['hung', 'couple', 'bust', 'child'])
    expect(said()).toBeNull()
  })
})

describe('another AI model', () => {
  const answers = (model: string): void => useEditor.setState({ directorStatus: [{ id: 'openai', label: 'LM Studio', kind: 'local', ready: true, reason: null }], directorConfig: { ...publicConfig(DEFAULT_DIRECTOR), openai: { ...publicConfig(DEFAULT_DIRECTOR).openai, model } } })

  it('looks at the photos itself, and not again at its own', async () => {
    answers('m')
    await match()
    ai.asked = []
    await match()
    expect([looks(), told()]).toEqual([[], []])
    answers('n')
    await match()
    expect([looks(), told()]).toEqual([['bust', 'couple', 'hung'], ['bust', 'couple', 'hung']])
  })

  it('and one that cannot see chooses by what the last one wrote', async () => {
    answers('m')
    await match()
    s().undo()
    answers('n')
    ai.fails.look = 'The server returned 400. Model does not support images'
    await match()
    expect(shows()).toEqual(['hung', 'couple', 'bust'])
    // One photo more, and there is something it does not know.
    await s().addPosterPhotos([placeOf('child.jpg')])
    await match()
    expect(said()).toBe(MATCH_CANNOT_SEE)
  })
})

describe('more photos than anybody waits for', () => {
  it('40 are looked at: those on the lines, wherever they stand, and the next ones; and that is said', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `bust-${i}`)
    // None was added in the tile: they are the project's.
    useEditor.setState({ project: openProject(many, { posters: s().project.posters && { ...s().project.posters!, photos: undefined, lines: LINES.map((_, i) => ({ id: `l${i}` })) } }), projectGeneration: s().projectGeneration + 1, past: [], future: [] })
    s().refreshPosters(true)
    await rest()
    s().setPosterPictures('l1', [{ asset: 'asset-bust-59' }])
    // Chosen by hand it stays, and is looked at all the same: the lines beside it may not get it.
    ai.wrote = Object.fromEntries(many.map((name) => [name, `a picture of ${name}`]))
    ai.wants = { [LINES[0]]: 'bust-7', [LINES[2]]: 'bust-9' }
    await match()
    expect(looks()).toHaveLength(MOST_LOOKED)
    expect(looks()).toEqual([...many.slice(0, MOST_LOOKED - 1), 'bust-59'])
    expect(shows()).toEqual(['bust-7', 'bust-59', 'bust-9'])
    expect(said()).toBe('The AI looked at 40 of your 60 photos.')
  })
})

describe('what is said at the end is true', () => {
  it('of a photo that was dropped meanwhile and is on no poster', async () => {
    await open(LINES.slice(0, 2).join('\n'), ['couple', 'hung'])
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(0)
    await seen()
    await s().addPosterPhotos([placeOf('child.jpg')])
    await rest()
    await answer(2)
    await done
    expect(shows()).toEqual(['hung', 'couple'])
    expect(said()).toBe('child.jpg is on no poster.')
  })

  it('and when nothing changed: that it picked what was there only if it did', async () => {
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(0)
    await seen()
    ai.wants = { [LINES[0]]: 'bust', [LINES[1]]: 'couple', [LINES[2]]: 'bust' }
    s().setPosterPictures(pick(2).id, [{ prop: 'camera' }])
    const before = list()
    await answer(3)
    await done
    expect(list()).toBe(before)
    expect(said()).toBe(MATCH_KEPT)
  })
})

describe('an answer that comes late', () => {
  /** Pressed, and every photo looked at; the first line is being asked about. */
  const choosing = async (): Promise<{ done: Promise<void> }> => {
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(0)
    await seen()
    expect(s().posterMatching).toBe('Choosing photos, 1 of 3')
    return { done }
  }

  it('lands on no line that says something else by now, and on one that only moved', async () => {
    const { done } = await choosing()
    type(['The light was golden', LINES[0], LINES[1]].join('\n'))
    expect(shows()[1]).toBe('bust')
    await answer(3)
    await done
    expect(list().words.split('\n')[0]).toBe('The light was golden')
    expect(shows().slice(1)).toEqual(['hung', 'couple'])
    expect(shows()[0]).not.toBe('bust')
  })

  it('brings back no photo that was taken out of the project', async () => {
    const { done } = await choosing()
    s().removeAsset('asset-hung')
    await answer(3)
    await done
    expect(shows()).not.toContain('hung')
  })

  it('lands nowhere once it was stopped, and Stop is at once: the list is the very same', async () => {
    const before = list()
    for (const looked of [null, 'the photos', 'and one line']) {
      ai.asked = []
      s().project.vision = undefined
      ai.held = []
      await rest(CLEAR_WAITS_MS)
      void s().matchPosterPhotos()
      await rest(0)
      if (looked) await seen()
      if (looked === 'and one line') await answer()
      const asked = ai.asked.length
      s().cancelMatch()
      expect(s().posterMatching).toBeNull()
      await answer(ai.held.length)
      await rest()
      expect(ai.asked).toHaveLength(asked)
      expect(list()).toBe(before)
      expect([steps(), said(), s().notices]).toEqual([0, null, []])
    }
  })

  it('waits for a drag to end, is a step of its own after it, and does not land when it was stopped meanwhile', async () => {
    for (const stopped of [true, false]) {
      const { done } = await choosing()
      s().begin()
      await answer(3)
      expect([shows(), s().posterMatching !== null]).toEqual([['bust', 'couple', 'hung'], true])
      if (stopped) s().cancelMatch()
      s().update((p) => ({ ...p, name: `dragged ${stopped}` }))
      s().commit()
      await rest()
      await done
      expect([steps(), shows()]).toEqual(stopped ? [1, ['bust', 'couple', 'hung']] : [3, ['hung', 'couple', 'bust']])
      s().project.vision = undefined
    }
  })

  it('and the button that comes back where the X stood is not pressed by the same hand', async () => {
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    void s().matchPosterPhotos()
    s().cancelMatch()
    void s().matchPosterPhotos()
    expect(s().posterMatching).toBeNull()
    await rest(CLEAR_WAITS_MS)
    void s().matchPosterPhotos()
    expect(s().posterMatching).not.toBeNull()
  })

  it('belongs to its project: another one is not written into', async () => {
    const { done } = await choosing()
    const { posters, assets } = s().project
    s().loadProject({ ...emptyProject('other'), id: 'other', posters, assets }, '/x/other.forge', [])
    expect(s().posterMatching).toBeNull()
    await answer(ai.held!.length)
    await done
    await rest()
    expect(shows()).toEqual(['bust', 'couple', 'hung'])
    expect(s().past).toEqual([])
  })

  it('and Undo takes back the press itself: nothing more is asked, and nothing done before it is undone', async () => {
    s().setPosterBig(pick(0).id, { from: 0, count: 1 })
    const before = list()
    await choosing()
    s().undo()
    expect(s().posterMatching).toBeNull()
    expect(list()).toBe(before)
    s().undo()
    expect(pick(0).own).toBeUndefined()
    // With the tile closed nobody saw it stop.
    s().setPosterBig(pick(0).id, { from: 0, count: 1 })
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    void s().matchPosterPhotos()
    s().setShelfTool('text')
    s().undo()
    expect(s().notices.map((n) => n.text)).toEqual([MATCH_STOPPED])
  })
})

describe('no answer', () => {
  const nothing = async (say: string): Promise<void> => {
    const before = list()
    await match()
    expect(said()).toBe(say)
    expect(list()).toBe(before)
    expect([steps(), s().posterMatching]).toEqual([0, null])
  }

  it('no AI running, or one that stops half way: one line, and the list is as it was', async () => {
    ai.fails.look = 'No model available. Local server: no server answering'
    await nothing(MATCH_NOT_ANSWERED)
    expect(looks()).toEqual(['bust'])
    ai.fails = { choice: 'the server went away' }
    await nothing(MATCH_NOT_ANSWERED)
    expect(choices()).toEqual([LINES[0]])
  })

  it('a model that cannot see pictures says so once, whatever server it is on, and is asked about no line', async () => {
    for (const refusal of [
      'The server returned 400. Model does not support images. Please use a model that does.',
      'The server returned 500. image input is not supported - hint: if this is unexpected, you may need to provide the mmproj',
      'Ollama returned 500. this model is missing data required for image input',
      'The server returned 400. Invalid content type. image_url is only supported by certain models.',
      'The server returned 422. messages[1]: unknown variant `image_url`, expected `text`',
      'The server returned 404. No endpoints found that support image input',
      'The server returned 400. qwen3-8b is not a multimodal model'
    ]) {
      ai.fails.look = refusal
      await nothing(MATCH_CANNOT_SEE)
    }
    // Another trouble of the server's is not blamed on the model, whatever that is called: a person would leave one that sees.
    for (const other of [
      'The server returned 429. Too many requests',
      'The server returned 429. Rate limit reached for model `llama-3.2-90b-vision-preview`',
      'The server returned 404. The model `acme/image` does not exist',
      'Ollama returned 500. llama3.2-vision:11b ran out of memory',
      'The server returned 503. The vision model is loading',
      'The server returned 400. You uploaded an unsupported image. Please make sure your image is valid.',
      'The model did not answer in time',
      'fetch failed: cannot reach images.example.com'
    ]) {
      ai.fails.look = other
      await nothing(MATCH_NOT_ANSWERED)
    }
    expect(choices()).toEqual([])
    // Nor is one that has looked at every photo.
    ai.fails = { choice: 'The server returned 400. Model does not support images' }
    await nothing(MATCH_NOT_ANSWERED)
    expect(choices()).toEqual([LINES[0]])
  })

  it('nor is one whose server leaves the pictures out without a word: it writes the same of each, and that is forgotten', async () => {
    const wrote = ai.wrote
    ai.wrote = { bust: 'a photograph', couple: 'a photograph', hung: 'a photograph' }
    await nothing(MATCH_ALL_ALIKE)
    expect(choices()).toEqual([])
    expect(Object.values(s().project.vision!).some((v) => v.look)).toBe(false)
    // Another model is chosen, and sees them.
    ai.wrote = wrote
    ai.asked = []
    await match()
    expect([looks(), told()]).toEqual([['bust', 'couple', 'hung'], ['bust', 'couple', 'hung']])
    expect(shows()).toEqual(['hung', 'couple', 'bust'])
  })

  it('an AI that answers every line in prose is not asked thirty times, and is not said to be silent', async () => {
    const typed = [...LINES, 'They came back anyway', 'Come and see us', 'It rained all day']
    await open(typed.join('\n'))
    for (const line of typed) ai.prose.add(line)
    await nothing(MATCH_NO_USE)
    // Each is asked twice: the second time for the numbers alone.
    expect([...new Set(choices())]).toEqual(LINES)
    // A list shorter than that, and an AI that comes to its senses.
    await open(LINES[0], ['bust', 'couple'])
    await nothing(MATCH_NO_USE)
    await open(typed.join('\n'))
    for (const line of typed.slice(1)) ai.prose.delete(line)
    await match()
    expect(said()).not.toBe(MATCH_NO_USE)
    expect(shows().slice(0, 3)).toEqual(['bust', 'couple', 'bust'])
  })

  it('one that never comes ends it by itself', async () => {
    await match()
    s().undo()
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    const done = s().matchPosterPhotos()
    await rest(PHOTO_WITHIN_MS - 1000)
    expect(s().posterMatching).toBe('Choosing photos, 1 of 3')
    await rest(1500)
    await done
    expect([said(), s().posterMatching]).toEqual([MATCH_NOT_ANSWERED, null])
    expect(shows()).toEqual(['bust', 'couple', 'hung'])
  })

  it('is told by a notice when another tool is open, and the typed words are in no log', async () => {
    ai.fails.choice = `The server returned 400. Bad request: ${LINES[0]}`
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    s().setShelfTool('text')
    await match()
    expect(s().notices.map((n) => n.text)).toEqual([MATCH_NOT_ANSWERED])
    for (const log of [vi.mocked(console.error), warned]) expect(JSON.stringify(log.mock.calls.map(String))).not.toContain('cafe')
  })
})

describe('beside a Build', () => {
  it('neither begins while the other runs', async () => {
    ai.held = []
    await rest(CLEAR_WAITS_MS)
    void s().matchPosterPhotos()
    await s().buildPosters()
    expect(s().project.clips).toEqual([])
    s().cancelMatch()
    await rest(CLEAR_WAITS_MS)
    ai.held = null
    ai.asked = []
    let go: () => void = () => undefined
    main.printGate = new Promise((resolve) => (go = resolve))
    const built = s().buildPosters()
    await rest()
    expect(s().postersBuilding).toBe(true)
    await s().matchPosterPhotos()
    expect([ai.asked, s().posterMatching]).toEqual([[], null])
    go()
    await rest()
    await built
    expect(s().project.clips.length).toBeGreaterThan(0)
    // A line with a poster is matched too, and Build then has something to do.
    await match()
    expect(shows()).toEqual(['hung', 'couple', 'bust'])
    expect(s().posterPlan().plan!.rows).toEqual(['make', 'keep', 'make'])
  })
})
