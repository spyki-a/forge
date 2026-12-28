import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { PEOPLE_MODEL_GET, PEOPLE_MODEL_GETTING, STOP_PEOPLE_MODEL } from '@shared/peopleModel'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { FIRST_LOOK } from '@shared/posters/looks'
import { GONE } from '@shared/posters/pick'
import type { BigWords, Gets, PosterPicture } from '@shared/posters/types'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { helperParts } from '@shared/sidecar/row'
import type { MediaAsset, Project } from '@shared/timeline'
import type { TalkAt, TalkPausesSeen, TalkPlace, TalkRow, TalkState } from '../../src/renderer/src/talk'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import census from '../fixtures/ui-census.json'
import { catalog, FACES, openProject, playMain, stubPage } from './postersMain'

/*
 * "My video" of the Narration tile as it is drawn (components/tools/MyVideo.tsx,
 * TalkRow.tsx), over the real store with a talk put into it by hand: what the
 * page says, what can be pressed, and what a press asks for. How it looks is
 * not here: that was looked at in the harness (harness/talkStates.ts).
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
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/posterCanvas', () => ({ pictureAt: () => null, wantPictures: () => () => undefined, drawPoster: () => null, drawPicture: () => undefined }))
vi.mock('../../src/renderer/src/components/ui/CardCanvas', () => ({ CardCanvas: (face: object) => createElement('canvas', { 'data-face': face }) }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { LOOKING_FOR_PAUSES, MyVideo, NOTHING_CHOSEN, NOTHING_CLEAR, TOO_LOUD } = await import('../../src/renderer/src/components/tools/MyVideo')
const { HELD, NONE_LEFT, PART, TalkLine, TOUCHES, WITH_LIST } = await import('../../src/renderer/src/components/tools/TalkRow')
const { NO_ROOM } = await import('../../src/renderer/src/talk')
const { ENDS_TOO_SOON } = await import('../../src/renderer/src/components/tools/BeginsAt')
const { YOU } = await import('../../src/renderer/src/components/tools/PosterRow')
const { SHELF_TOOLS } = await import('../../src/renderer/src/components/shelf/tools')

const s = useEditor.getState
const NO_PAUSES: TalkPausesSeen = { at: 'none' }
const HERE = { present: true, bytes: 249_537 }
const NOT_HERE = { present: false, bytes: 249_537 }

/* A made-up talk: what each line gets, its words, the big ones, and those that may be misheard. */
const LINES: [Gets, string, (BigWords | null)?, number[]?][] = [
  ['poster', 'Stop buying bread on a Monday', { from: 5, count: 1 }],
  ['nothing', 'I work with flour'],
  ['nothing', 'and I will tell you why', null, [5]],
  ['label', 'We close on Sundays', { from: 3, count: 1 }],
  ['poster', 'So Mondays loaf is two days old', { from: 4, count: 2 }, [1]],
  ['label', 'Ask for the ria instead', { from: 3, count: 1 }, [3]],
  ['nothing', 'That is all']
]
const rowOf = ([gets, text, big, unsure = []]: (typeof LINES)[number], i: number): TalkRow => ({
  pick: { id: `line-${i}`, said: { asset: 'talk', from: i * 3000, to: i * 3000 + 2500 }, gets, ...(big ? { big } : {}) }, text, shows: text, gets,
  from: i * 90, to: i * 90 + 75, asset: 'talk', at: i * 3 + 1, unsure
})
const video = (id: string, name = `${id}.mov`): MediaAsset => ({ id, name, path: `/films/${name}`, kind: 'video', durationFrames: 900, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 10 })
const photo = (id: string): MediaAsset => ({ id, name: `${id}.jpg`, path: `/photos/${id}.jpg`, kind: 'image', durationFrames: 150, width: 900, height: 1200, fps: null, hasVideo: false, hasAudio: false, size: 10 })
const PLACES: TalkPlace[] = [{ design: 'label-top.0', name: 'Over the hair', free: true }, { design: 'label-foot.0', name: 'Under the chin', free: true }, { design: 'label-side.0', name: 'Left', free: false }, { design: 'label-other.0', name: 'Right', free: true }]
const helper = { state: 'ready', hello: { capabilities: Object.values(SIDECAR_METHODS) } }

let m: Mounted
/** What the presses asked the store for, in order. */
let asked: unknown[][] = []
/** Everything any test here had on the page: every sentence, title and name is read once at the end. */
const shown = new Set<string>()
let page: EventTarget
/** What the page's own elements are where it measures them. */
let hostOf: (el: El) => unknown = () => null

const ACTIONS = ['refreshTalk', 'addTalkVideo', 'useTalkFile', 'setTalkFile', 'hearTalk', 'hearAgain', 'turnTalkSoundOn', 'stopHearing', 'setGets', 'setTalkWords', 'setTalkBig', 'setTalkPictures', 'setTalkDesign', 'setTalkLook', 'openTalkRow', 'goToTalkLine', 'buildTalk', 'cutPauses', 'remakeTalk', 'cancelTalk', 'clearTalk', 'getPersonFinder', 'stopPersonFinder', 'getSpeechModel', 'cancelSpeechModel', 'openSettingsAt', 'setShelfTool'] as const

/** The page in a state, with a store that notes what it is asked and does the least of it. */
function open(at: TalkAt, { rows = [], files = [video('talk')], speech = true, ...more }: { rows?: TalkRow[]; files?: MediaAsset[]; speech?: boolean } & Partial<Record<string, unknown>> = {}): void {
  m?.unmount()
  asked = []
  let lines: readonly TalkRow[] = rows
  const counted = (gets: Gets): number => lines.filter((r) => r.gets === gets).length
  let doubts = { of: null as unknown, all: true, is: [] as string[] }
  let plan = { of: null as unknown, is: { posters: 0, labels: 0, problem: null as string | null, notes: [] as string[], stands: false } }
  const listed = files.map((a, i) => ({ asset: a.id, name: a.name, path: a.path, seconds: 30 + i, on: i === 0 }))
  const offers = [{ design: 'foot.0', layout: 'foot', name: 'Picture below', ground: 'paper' as const, ok: true }]
  const notReady = { ok: false as const, why: '', waits: true as const }
  const noted = Object.fromEntries(ACTIONS.map((name) => [name, (...args: unknown[]) => void asked.push([name, ...args])]))
  const talk: Partial<TalkState> = {
    talkAt: () => at,
    talkFiles: () => listed,
    talkLines: () => lines,
    talkLook: () => FIRST_LOOK,
    talkPlan: () => (plan.of === lines ? plan.is : (plan = { of: lines, is: { posters: counted('poster'), labels: counted('label'), problem: null, notes: [], stands: false } }).is),
    talkDoubted: () => {
      const { enabled } = s().project.captions
      if (doubts.of !== lines || doubts.all !== enabled) doubts = { of: lines, all: enabled, is: lines.flatMap((r) => (r.unsure.length > 0 && (enabled || r.gets !== 'nothing') ? [r.pick.id] : [])) }
      return doubts.is
    },
    talkSaid: () => null, talkQuiet: () => false, talkNobody: () => false, talkHere: () => null,
    talkPoster: () => notReady, talkLabel: () => notReady, talkPlaces: () => PLACES, talkOffers: () => offers, talkIn: () => notReady, talkStill: () => null, talkStanding: () => null, talkPauses: () => NO_PAUSES,
    talkShare: null, talkFinding: null, talkWork: null, talkOpen: null
  }
  useEditor.setState({
    ...useEditor.getInitialState(), ...noted, ...talk,
    openTalkRow: (line: string | null) => (asked.push(['openTalkRow', line]), useEditor.setState({ talkOpen: line })),
    setGets: (line: string, gets: Gets) => {
      asked.push(['setGets', line, gets])
      lines = lines.map((r) => (r.pick.id === line ? { ...r, gets, pick: { ...r.pick, gets } } : r))
    },
    setTalkWords: (line: string, words: string) => {
      asked.push(['setTalkWords', line, words])
      lines = lines.map((r) => (r.pick.id === line ? { ...r, text: words, shows: words, unsure: [] } : r))
    },
    project: { ...openProject(), assets: at === 'no-video' ? [] : [...files, photo('cake')] },
    helperStatus: helper, speechModel: { present: speech, bytes: 464_000_000, label: 'the speech model', host: 'huggingface.co', model: 'small' }, speechChoice: 'small', personModel: HERE,
    ...more
  } as never)
  m = mountTree(createElement(MyVideo, { onBack: () => void asked.push(['back']), look: createElement('i', { 'data-look': '' }) }), (el) => hostOf(el))
  read()
}
const read = (): void => {
  for (const el of m.all()) {
    for (const name of ['title', 'aria-label', 'placeholder', 'aria-valuetext']) if (typeof el.props[name] === 'string') shown.add(el.props[name] as string)
    shown.add(wordsOf(el))
  }
}
const drawn = (): void => {
  m.render()
  read()
}

const has = (el: El, name: string, value?: unknown): boolean => name in el.props && (value === undefined || el.props[name] === value)
const all = (name: string, value?: unknown): El[] => m.all().filter((el) => has(el, name, value))
const one = (name: string, value?: unknown): El => {
  const found = all(name, value)
  if (found.length !== 1) throw new Error(`${found.length} of ${name} ${String(value ?? '')}`)
  return found[0]
}
const said = (text: string): boolean => m.all().some((el) => wordsOf(el).includes(text))
const button = (text: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el).trim() === text)
  if (found.length !== 1) throw new Error(`${found.length} buttons called ${text}`)
  return found[0]
}
const click = (el: El, detail = 1): void => {
  if (el.props.disabled) throw new Error('disabled')
  fire(m, el, 'onClick', { detail, target: null, currentTarget: null, stopPropagation: () => undefined })
  read()
}
/** The elements of one row, in their order. */
const inRow = (id: string): El[] => {
  const within = (node: unknown, out: El[] = []): El[] => {
    if (Array.isArray(node)) node.forEach((n) => within(n, out))
    else if (typeof node === 'object' && node !== null && 'props' in node) (out.push(node as El), within((node as El).props.children, out))
    return out
  }
  return within(one('data-poster-row', id))
}
/** What a line gets, by its three presses. */
const setIn = (id: string, gets: Gets): El => inRow(id).find((el) => has(el, 'data-talk-set', gets))!
const rows = (): TalkRow[] => LINES.map(rowOf)
/** The places in the list, as they stand: a line by its own, a folded run by its first line. */
const places = (): string[] => m.all().flatMap((el) => (has(el, 'data-poster-row') ? [String(el.props['data-poster-row'])] : has(el, 'data-talk-between') ? [`fold of ${String(el.props['data-talk-between'])}`] : []))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  stubPage(playMain())
  page = window as unknown as EventTarget
  hostOf = () => null
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1))
  vi.stubGlobal('CSS', { escape: (text: string) => text })
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets', loadedFonts: FACES })
})
afterEach(() => {
  m?.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/* ------------------------------------------------------------- the states */

describe('every state of the page', () => {
  const link = 'needs the AI helper'
  /** What it says, and what is there to press for it, by the words on it; null where it only takes its time. */
  const STATES: Record<TalkAt, { says: string; press: string | null; asks?: unknown[]; open?: Parameters<typeof open>[1] }> = {
    'no-video': { says: 'You, talking to the camera. Posters and labels go on top. What you say stays.', press: 'Add your video, or drop it here', asks: ['addTalkVideo'], open: { files: [] } },
    pick: { says: 'Which one are you talking in?', press: 'Add another video', asks: ['addTalkVideo'], open: { files: [video('one'), video('two')] } },
    missing: { says: 'This video is not where it was. Find it in Upload.', press: 'Upload', asks: ['setShelfTool', 'upload'] },
    'no-sound': { says: 'This video has no sound, so there is nothing to hear.', press: 'Add another video', asks: ['addTalkVideo'] },
    'no-helper': { says: 'To hear you, 3dit ', press: link, asks: ['openSettingsAt', 'helper'], open: { helperStatus: { state: 'notInstalled' } } },
    starting: { says: 'The AI helper is starting', press: null, open: { helperStatus: { state: 'starting' } } },
    'no-model': { says: '3dit needs this once, to hear you.', press: 'Get the speech model · 443 MB', asks: ['getSpeechModel', 'small'], open: { speech: false } },
    unheard: { says: 'Then your lines come here, about one in three with a poster. You change what you like.', press: 'Hear what I say', asks: ['hearTalk'] },
    hearing: { says: 'Listening to what you say', press: '', asks: ['stopHearing'], open: { talkShare: 0.42 } },
    wordless: { says: 'No words are heard in this video. Is it the right one?', press: 'Add another video', asks: ['addTalkVideo'] },
    ready: { says: '2 posters, 2 labels.', press: 'Build 2 posters, 2 labels', asks: ['buildTalk'], open: { rows: rows() } }
  }
  it.each(Object.entries(STATES))('%s says what it is, and what to press next is there', (at, { says, press, asks, open: more }) => {
    open(at as TalkAt, more)
    expect(said(says)).toBe(true)
    if (press === null) {
      expect(all('role', 'status').map(wordsOf)).toEqual([says])
      return
    }
    const next = press === '' ? one('title', 'Stop listening') : button(press)
    click(next)
    expect(asked.at(-1)).toEqual(asks)
  })

  it('shows how much was heard, and a video that is chosen goes on the timeline', () => {
    open('hearing', { talkShare: 0.42 })
    expect(said('42%')).toBe(true)
    open('hearing', { talkShare: null })
    expect(said('%')).toBe(false)
    open('pick', { files: [video('one'), video('two')] })
    click(one('data-talk-file', 'two'))
    expect(asked.at(-1)).toEqual(['useTalkFile', 'two'])
    expect(said('It goes on the timeline. What you say stays.')).toBe(true)
  })

  it('with several videos on the timeline has each of them to tick', () => {
    open('unheard', { files: [video('one'), video('two')] })
    expect(said('Which ones are you talking in?')).toBe(true)
    expect(all('data-talk-file').map((el) => el.props['aria-pressed'])).toEqual([true, false])
    click(one('data-talk-file', 'two'))
    expect(asked.at(-1)).toEqual(['setTalkFile', 'two', true])
    click(one('data-talk-file', 'one'))
    expect(asked.at(-1)).toEqual(['setTalkFile', 'one', false])
  })

  it('an upright video in a wide or a square project is said under it, with the press that turns the project; and nothing where the shapes agree', () => {
    const shape = (width: number, height: number): object => ({ ...openProject(), settings: { ...openProject().settings, width, height } })
    const at = (files: MediaAsset[], width: number, height: number): void => {
      open('unheard', { files, talkFiles: () => talking, project: { ...shape(width, height), assets: files } })
    }
    const wide = { ...video('b'), width: 1920, height: 1080 }
    let talking = [video('a')].map((a) => ({ asset: a.id, name: a.name, path: a.path, seconds: 30, on: true }))
    at([video('a')], 1920, 1080)
    expect(said('Your video is upright and this project is wide.')).toBe(true)
    const steps = s().past.length
    click(one('data-talk-shape'))
    expect([s().aspect, s().project.settings.height > s().project.settings.width, s().past.length]).toEqual(['9:16', true, steps + 1])
    drawn()
    expect(all('data-talk-upright')).toEqual([])
    at([video('a')], 1080, 1080)
    expect(said('Your video is upright and this project is square.')).toBe(true)
    at([wide], 1920, 1080)
    expect(all('data-talk-upright')).toEqual([])

    const [first] = talking
    talking = [first, { ...first, asset: 'b' }]
    at([video('a'), video('b')], 1920, 1080)
    expect(said('Your videos are upright and this project is wide.')).toBe(true)
    // One of them is at home here; and one that is not ticked is not talked in.
    at([video('a'), wide], 1920, 1080)
    expect(all('data-talk-upright')).toEqual([])
    talking = [first, { ...first, asset: 'b', on: false }]
    at([video('a'), wide], 1920, 1080)
    expect(said('Your video is upright and this project is wide.')).toBe(true)
    talking = talking.map((file) => ({ ...file, on: false }))
    at([video('a'), wide], 1920, 1080)
    expect(all('data-talk-upright')).toEqual([])
  })

  it('says which part of the video is looked at', () => {
    open('ready', { rows: rows(), talkFinding: { at: 3, of: 9 } })
    expect(said('Finding you in part 3 of 9')).toBe(true)
    // Nobody can be found without the person finder, and that is said under it.
    for (const personModel of [NOT_HERE, null]) {
      open('ready', { rows: rows(), talkFinding: { at: 3, of: 9 }, personModel })
      expect([said('Finding you'), said('Looking at your video, part 3 of 9')]).toEqual([false, true])
    }
  })

  it('keeps the lines, and the way to clear what stands, whatever became of the video', () => {
    for (const at of ['missing', 'hearing', 'no-helper'] as const) {
      open(at, { rows: rows(), talkPlan: () => STANDS })
      expect(all('data-poster-row').length, at).toBeGreaterThan(0)
      expect(one('data-talk-build').props.disabled, at).toBe(true)
      click(one('data-talk-clear'))
      expect(asked.at(-1)).toEqual(['clearTalk'])
    }
  })

  describe('its long pauses', () => {
    const pauses = (is: TalkPausesSeen, more: object = {}): void => open('ready', { rows: rows(), talkPauses: () => is, ...more })
    const line = (): string[] => all('data-talk-pauses').map(wordsOf)
    /** The page goes on with another answer. */
    const then = (is: TalkPausesSeen): void => (useEditor.setState({ talkPauses: () => is }), drawn())

    it('are told between the video and what the posters need, with how many there are, what goes with them, and one press', () => {
      pauses({ at: 'found', count: 22, seconds: 22.6 }, { personModel: NOT_HERE })
      expect(line()).toEqual(['22 long pauses. Without them your video is 23 seconds shorter.Cut them'])
      const order = m.all().flatMap((el) => ['data-talk-pauses', 'data-person-get', 'data-look'].filter((name) => has(el, name)))
      expect(order).toEqual(['data-talk-pauses', 'data-person-get', 'data-look'])
      expect(one('data-talk-cut').props.title).toBe('One Undo brings them back')
      click(one('data-talk-cut'))
      expect(asked.at(-1)).toEqual(['cutPauses'])
      then({ at: 'none' })
      expect(line()).toEqual([])
      pauses({ at: 'found', count: 1, seconds: 0.4 })
      expect(line()).toEqual(['1 long pause. Without it your video is half a second shorter.Cut it'])
    })

    it('are nothing where there are none, and where the room is too loud that is said, with no press', () => {
      pauses({ at: 'none' })
      expect(line()).toEqual([])
      pauses({ at: 'loud' })
      expect(line()).toEqual([TOO_LOUD])
      expect(all('data-talk-cut')).toEqual([])
      open('unheard', { talkPauses: () => ({ at: 'found', count: 2, seconds: 2 }) })
      expect(line()).toEqual([])
    })

    it('keep their place while they are looked for, and with none found nothing under it goes up', () => {
      pauses({ at: 'listening' })
      expect(line()).toEqual([LOOKING_FOR_PAUSES])
      const high = String(one('data-talk-pauses').props.className)
      expect(high).toContain('min-h-')
      then({ at: 'none' })
      expect([line(), one('data-talk-pauses').props.className]).toEqual([[''], high])
      // Found after all, and cut, it is gone as ever.
      then({ at: 'found', count: 2, seconds: 2 })
      expect(line()).toHaveLength(1)
      then({ at: 'none' })
      expect(line()).toEqual([])
    })

    it('wait while something is heard or built', () => {
      const found = { at: 'found', count: 2, seconds: 2 } as const
      const waits = (at: TalkAt, more: object): unknown => (open(at, { rows: rows(), talkPauses: () => found, ...more }), one('data-talk-cut').props.disabled)
      expect([waits('ready', {}), waits('hearing', {}), waits('ready', { talkWork: { line: 'Printing', at: 0, of: 2 }, postersBuilding: true }), waits('ready', { reelBuilding: true, reelMaker: 'Beat sync', reelStage: null })]).toEqual([false, true, true, true])
    })
  })

  it('takes a video dropped anywhere on it', () => {
    open('no-video')
    ;(window as unknown as { forge: { getPathForFile: (f: { name: string }) => string } }).forge.getPathForFile = ({ name }) => `/films/${name}`
    const event = { preventDefault: () => undefined, dataTransfer: { types: ['Files'], files: [{ name: 'me.mov' }] } }
    fire(m, one('data-narration'), 'onDragEnter', event)
    read()
    expect(said('Drop to add your video')).toBe(true)
    fire(m, one('data-narration'), 'onDrop', event)
    expect(said('Drop to add your video')).toBe(false)
    expect(asked.at(-1)).toEqual(['addTalkVideo', ['/films/me.mov']])
  })
})
const STANDS = { posters: 2, labels: 2, problem: null, notes: [], stands: true }

/* --------------------------------------------------------- the person finder */

describe('the person finder', () => {
  const COMES = 'The person finder, 0.2\u00a0MB, comes with it.'
  it('comes with the press that hears, which says so, and only while it is not here', () => {
    open('unheard', { personModel: NOT_HERE })
    expect(said(COMES)).toBe(true)
    click(one('data-talk-hear'))
    expect(asked.slice(-2)).toEqual([['getPersonFinder'], ['hearTalk']])
    for (const more of [{ personModel: HERE }, { personModel: null }, { personModel: NOT_HERE, personFetch: { progress: 0.1 } }]) {
      open('unheard', more)
      expect(said('The person finder,')).toBe(false)
      click(one('data-talk-hear'))
      expect(asked.at(-1)).toEqual(['hearTalk'])
      expect(asked.some(([name]) => name === 'getPersonFinder')).toBe(false)
    }
  })

  it('and with the speech model’s press; the X of that one brings nothing', () => {
    open('no-model', { speech: false, personModel: NOT_HERE })
    expect(said(`3dit needs this once, to hear you. ${COMES} Your video never leaves this computer.`)).toBe(true)
    const pressed = (dataset: Record<string, string>): unknown => ({ target: { closest: () => ({ dataset }) } })
    fire(m, one('data-talk-needs'), 'onClickCapture', pressed({ speechCancel: '' }))
    fire(m, one('data-talk-needs'), 'onClickCapture', { target: { closest: () => null } })
    expect(asked.some(([name]) => name === 'getPersonFinder')).toBe(false)
    fire(m, one('data-talk-needs'), 'onClickCapture', pressed({}))
    expect(asked.at(-1)).toEqual(['getPersonFinder'])
  })

  it.each([
    ['here', { personModel: HERE }, null, null],
    ['not here', { personModel: NOT_HERE }, 'Posters show all of the picture. To cut you out of it, 3dit needs the person finder.', 'getPersonFinder'],
    ['failed', { personModel: NOT_HERE, personFailed: true }, 'Posters show all of the picture. To cut you out of it, 3dit needs the person finder.', 'getPersonFinder'],
    ['on its way', { personModel: NOT_HERE, personFetch: { progress: 0.4 } }, PEOPLE_MODEL_GETTING, 'stopPersonFinder']
  ] as const)('over the lines, when it is %s', (_, more, says, asks) => {
    open('ready', { rows: rows(), ...more })
    if (says === null) {
      expect(all('data-person-get').length + all('data-person-stop').length).toBe(0)
      return
    }
    expect(said(says)).toBe(true)
    if (asks === 'getPersonFinder') {
      click(button(`${PEOPLE_MODEL_GET} · 0.2 MB`))
    } else {
      expect(said('40%')).toBe(true)
      click(one('title', STOP_PEOPLE_MODEL))
    }
    expect(asked.at(-1)).toEqual([asks])
  })

  it('that found nobody is said, and only when it is here', () => {
    const NOBODY = 'No person was found in this video, so posters show all of the picture.'
    open('ready', { rows: rows(), talkNobody: () => true })
    expect(said(NOBODY)).toBe(true)
    open('ready', { rows: rows(), talkNobody: () => true, personModel: NOT_HERE })
    expect(said(NOBODY)).toBe(false)
  })
})

describe('a video that is not heard on the timeline', () => {
  it.each([['unheard', []], ['ready', rows()]] as const)('is said, with the press that turns it on: %s', (at, lines) => {
    open(at, { rows: [...lines], talkQuiet: () => true })
    expect(said('Your video is not heard on the timeline.')).toBe(true)
    expect(all('data-poster-row').length > 0).toBe(lines.length > 0)
    click(button('Turn its sound on'))
    expect(asked.at(-1)).toEqual(['turnTalkSoundOn'])
  })
})

/* ---------------------------------------------------------------- the list */

describe('the list', () => {
  it('has a row for each poster and label, and one for each run of lines between them, unfolded by a press', () => {
    open('ready', { rows: rows() })
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    expect(said('The other 3 lines get nothing.')).toBe(true)
    expect(all('data-talk-fold').map(wordsOf)).toEqual(['I work with flour and I will tell you why2 lines', 'That is all1 line'])
    click(all('data-talk-fold')[0])
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-1', 'line-2', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    click(all('data-talk-fold')[0])
    expect(places()).toHaveLength(6)
  })

  it('a row given nothing and its poster again stays the same row, as high as it was, and the list where it was scrolled to', () => {
    const scroller = { scrollTop: 300, querySelectorAll: () => rows().map(({ pick }, i) => ({ dataset: { posterRow: pick.id }, offsetTop: i * 80 })) }
    hostOf = (el) => (el.type === 'div' ? { closest: () => scroller } : null)
    open('ready', { rows: rows() })
    const high = (): unknown => inRow('line-4').find((el) => el.type === 'span' && String(el.props.className).startsWith('shrink-0'))!.props.className
    const was = [places(), high()]
    expect(was[1]).toContain('h-16')
    click(setIn('line-4', 'nothing'))
    expect(asked.at(-1)).toEqual(['setGets', 'line-4', 'nothing'])
    expect(setIn('line-4', 'nothing').props['aria-pressed']).toBe(true)
    expect([places(), high()]).toEqual(was)
    expect(said('The other 4 lines get nothing.')).toBe(true)
    click(setIn('line-4', 'poster'))
    expect([places(), high(), scroller.scrollTop]).toEqual([...was, 300])
  })

  it('a line between that is given a label stays where it is until its fold is shut, and is a row of its own then', () => {
    open('ready', { rows: rows() })
    click(all('data-talk-fold')[0])
    const was = places()
    click(setIn('line-1', 'label'))
    expect(places()).toEqual(was)
    click(all('data-talk-fold')[0])
    expect(places()).toEqual(['line-0', 'line-1', 'fold of line-2', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
  })

  it('a line that gets a poster while its fold is shut, by an Undo or another hearing, is not hidden in it', () => {
    open('ready', { rows: rows() })
    s().setGets('line-2', 'poster')
    drawn()
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-2', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
  })

  it('of 400 lines draws one when one is changed, though every one came back as another object', () => {
    const many = Array.from({ length: 400 }, (_, i) => rowOf(LINES[i % 2 === 0 ? 0 : 3], i))
    open('ready', { rows: many })
    const props = (): Record<string, unknown>[] => [...m.memoed().values()].filter((p) => 'row' in p && 'tall' in p)
    const before = props()
    expect(before).toHaveLength(400)
    useEditor.setState({ talkLines: () => again } as never)
    const again = many.map((row, i) => (i === 7 ? { ...row, text: 'We close on Fridays' } : { ...row, unsure: [...row.unsure] }))
    drawn()
    const same = (TalkLine as unknown as { compare: (a: object, b: object) => boolean }).compare
    expect(props().map((p, i) => same(before[i], p)).flatMap((is, i) => (is ? [] : [i]))).toEqual([7])
  })

  it('a label with no room says so on its row and is not counted; red is only for what somebody asked for', () => {
    const none = { posters: 2, labels: 1, problem: null, notes: [], stands: false }
    const own = rows().map((row, i) => (i === 5 ? { ...row, pick: { ...row.pick, getsOwn: true as const } } : row))
    open('ready', { rows: own, talkLabel: () => ({ ok: false, why: NO_ROOM }), talkPlan: () => none })
    expect(said('2 posters, 1 label.')).toBe(true)
    expect(said('The other 4 lines get nothing.')).toBe(true)
    const told = all('data-poster-problem')
    expect(told.map(wordsOf)).toEqual([NO_ROOM, NO_ROOM])
    expect(told.map((el) => String(el.props.className).includes('text-red'))).toEqual([false, true])
  })

  it('the time in a row goes to its line, and the page says which one is said now', () => {
    open('ready', { rows: rows(), talkHere: () => 'line-2' })
    expect(all('data-talk-now')).toHaveLength(1)
    const go = inRow('line-3').length
    expect(go).toBeGreaterThan(0)
    click(all('data-talk-go')[1])
    expect(asked.at(-1)).toEqual(['goToTalkLine', 'line-3'])
  })

  it('has a press that shows the line under the playhead while that is out of sight, and it moves the list, never the playhead', () => {
    let seen: ((records: { isIntersecting: boolean }[]) => void) | null = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(run: (records: { isIntersecting: boolean }[]) => void) { seen = run }
      observe(): void {}
      disconnect(): void {}
    })
    const scroller = { scrollTop: 0, getBoundingClientRect: () => ({ top: 100 }), querySelector: (q: string) => (q.includes('data-poster-row="line-5"') ? { getBoundingClientRect: () => ({ top: 900 }) } : null), querySelectorAll: () => [] }
    // Only the zero-high place the press stands in is asked where the list is.
    hostOf = (el) => (String(el.props.className).includes('sticky') ? { closest: () => scroller } : null)
    open('ready', { rows: rows(), talkHere: () => 'line-5' })
    expect(all('data-talk-here')).toHaveLength(0)
    seen!([{ isIntersecting: false }])
    drawn()
    click(button('Go to 0:15'))
    expect(scroller.scrollTop).toBe(794)
    expect(asked.some(([name]) => name === 'goToTalkLine')).toBe(false)
    seen!([{ isIntersecting: true }])
    drawn()
    expect(all('data-talk-here')).toHaveLength(0)
  })
})

/* ------------------------------------------------------- what may be misheard */

describe('words that may be wrong', () => {
  /** A project whose captions are off. */
  const mute = (): Project => ({ ...openProject(), assets: [video('talk')], captions: { enabled: false, styleId: 'pop' } })
  const box = (): El => m.all().find((el) => el.type === 'textarea')!
  /** The list as the press finds it: its rows by their names, and the box of the one that is open. */
  const taken: unknown[][] = []
  const listed = (): void => {
    const scroller = {
      scrollTop: 0, getBoundingClientRect: () => ({ top: 100 }), querySelectorAll: () => [],
      querySelector: (q: string) => {
        const id = /data-poster-row="([^"]+)"/.exec(q)?.[1]
        if (!id) return null
        const area = { focus: () => taken.push(['focus', id]), setSelectionRange: (from: number, to: number) => taken.push(['take', from, to]) }
        return { getBoundingClientRect: () => ({ top: 900 }), querySelector: () => (s().talkOpen === id ? area : null) }
      }
    }
    taken.length = 0
    hostOf = (el) => (has(el, 'data-talk-next') || el.type === 'div' ? { closest: () => scroller } : null)
  }

  it('are underlined, and Next one opens the lines that have some, one after the other, with the word under the cursor', () => {
    listed()
    open('ready', { rows: rows(), project: mute() })
    // With the captions off the line between that has one is shown to nobody.
    expect(said('Some words may be wrong in 2 lines.')).toBe(true)
    expect(all('data-unsure').map(wordsOf)).toEqual(['Mondays', 'ria'])
    for (const line of ['line-4', 'line-5', 'line-4']) {
      click(all('data-talk-next')[0])
      expect(asked.at(-1)).toEqual(['openTalkRow', line])
    }
    expect(taken.slice(0, 4)).toEqual([['focus', 'line-4'], ['take', 3, 10], ['focus', 'line-5'], ['take', 12, 15]])
    click(all('data-talk-fold')[0])
    expect(all('data-unsure').map(wordsOf)).toEqual(['why', 'Mondays', 'ria'])
  })

  it('are counted in the lines that get nothing too while the captions show them, and Next one opens the fold such a line lies in', () => {
    listed()
    open('ready', { rows: rows() })
    expect(said('Some words may be wrong in 3 lines.')).toBe(true)
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    click(all('data-talk-next')[0])
    drawn()
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-1', 'line-2', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    expect(taken).toEqual([['focus', 'line-2'], ['take', 20, 23]])
    // Shut again it takes its open line with it, and stays shut.
    click(all('data-talk-fold')[0])
    drawn()
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    expect(s().talkOpen).toBeNull()
  })

  it('are right once somebody has looked at them: the box left as it was, by Enter, by a press elsewhere, or by Next one', () => {
    listed()
    open('ready', { rows: rows(), talkOpen: 'line-4' })
    const area = {}
    asked = []
    const stop = { preventDefault: () => undefined, stopPropagation: () => undefined }
    // Another window came up over it: that is no look.
    vi.stubGlobal('document', { activeElement: area })
    fire(m, box(), 'onBlur', { currentTarget: area })
    // Nor is what Escape takes back, until something is typed again.
    vi.stubGlobal('document', { activeElement: null })
    fire(m, box(), 'onChange', { target: { value: 'So Tuesdays' } })
    fire(m, box(), 'onKeyDown', { key: 'Escape', ...stop })
    fire(m, box(), 'onBlur', { currentTarget: area })
    expect(asked).toEqual([])
    fire(m, box(), 'onFocus')
    let left = 0
    const enter = { key: 'Enter', ...stop, currentTarget: { blur: () => left++ } }
    // The key that opened the box is still held.
    fire(m, box(), 'onKeyDown', { ...enter, repeat: true })
    expect(left).toBe(0)
    fire(m, box(), 'onKeyDown', enter)
    expect(left).toBe(1)
    fire(m, box(), 'onBlur', { currentTarget: area })
    expect(asked).toEqual([['setTalkWords', 'line-4', LINES[4][1]]])
    drawn()
    expect(said('Some words may be wrong in 2 lines.')).toBe(true)
    // Left once more, there is nothing in it to be sure of.
    fire(m, box(), 'onBlur', { currentTarget: area })
    expect(asked).toHaveLength(1)
    // On to the next from the row itself: the head is out of sight by then. The press does not leave the box before the click.
    let kept = 0
    fire(m, all('data-talk-next')[1], 'onMouseDown', { preventDefault: () => kept++ })
    expect(kept).toBe(1)
    click(all('data-talk-next')[1])
    drawn()
    vi.stubGlobal('document', { activeElement: { blur: () => fire(m, box(), 'onBlur', { currentTarget: area }) } })
    click(all('data-talk-next')[1])
    drawn()
    expect(asked.slice(1)).toEqual([['openTalkRow', 'line-5'], ['setTalkWords', 'line-5', LINES[5][1]], ['openTalkRow', 'line-2']])
    click(all('data-talk-next')[1])
    drawn()
    expect(asked.at(-1)).toEqual(['setTalkWords', 'line-2', LINES[2][1]])
    // None is left, and both places say so.
    expect(all('data-talk-next')).toHaveLength(0)
    expect(m.all().filter((el) => (el.type === 'p' || el.type === 'span') && wordsOf(el) === NONE_LEFT)).toHaveLength(2)
    expect(s().talkOpen).toBe('line-2')
  })

  it('a second press of a double one is not another look: the line it opened is still to be read', () => {
    open('ready', { rows: rows() })
    click(all('data-talk-next')[0])
    const second = Object.assign(new Event('click', { cancelable: true }), { detail: 2 })
    expect(page.dispatchEvent(second)).toBe(false)
  })

  it('that are not on the poster 3dit made of a line: its row has them all, says so, and draws the poster that is', () => {
    open('ready', { rows: rows().map((row, i) => (i === 4 ? { ...row, shows: 'So Mondays loaf' } : row)) })
    expect(all('data-talk-part').map(wordsOf)).toEqual([PART])
    // Its words, and its small poster.
    expect(inRow('line-4').flatMap(({ props: { line, onBig, talk } }) => (onBig ? [line] : talk ? [line] : []))).toEqual(['So Mondays loaf', LINES[4][1]])
  })

  it('that alone keep a poster off a line: it stands outside the fold and says so, the head counts it, and once looked at it waits for its list and for nothing else', () => {
    const held = (...at: number[]): TalkRow[] => rows().map((row, i) => (at.includes(i) ? { ...row, pick: { ...row.pick, gets: 'nothing', held: true }, gets: 'nothing' } : row))
    open('ready', { rows: held(2) })
    expect(places()).toEqual(['line-0', 'fold of line-1', 'line-2', 'line-3', 'line-4', 'line-5', 'fold of line-6'])
    expect(all('data-talk-held').map(wordsOf)).toEqual([HELD])
    expect(wordsOf(one('data-talk-doubted'))).toContain('Some words may be wrong in 3 lines. One of them gets nothing until you check it.')
    s().setTalkWords('line-2', LINES[2][1])
    drawn()
    // The store keeps a line of a list waiting for the next one of it, and says that.
    expect(all('data-talk-held').map(wordsOf)).toEqual([WITH_LIST])
    expect(wordsOf(one('data-talk-doubted'))).toMatch(/^Some words may be wrong in 2 lines\.(?! )/)
    expect(places()).toContain('line-2')
    open('ready', { rows: held(2, 4) })
    expect(wordsOf(one('data-talk-doubted'))).toContain('2 of them get nothing until you check them.')
    open('ready', { rows: held(2).map((row, i) => (i === 2 ? row : { ...row, unsure: [] })) })
    expect(wordsOf(one('data-talk-doubted'))).toContain('Some words may be wrong in 1 line. It gets nothing until you check it.')
    open('ready', { rows: held(2, 4).map((row, i) => (i === 2 || i === 4 ? row : { ...row, unsure: [] })) })
    expect(wordsOf(one('data-talk-doubted'))).toContain('Some words may be wrong in 2 lines. They get nothing until you check them.')
    // A talk that was hardly heard has no poster at all, and the foot does not say that this was chosen.
    open('ready', { rows: held(0, 1, 2, 3, 4, 5, 6) })
    expect([all('data-poster-said').map(wordsOf), one('data-talk-build').props.disabled]).toEqual([[NOTHING_CLEAR], true])
  })

  it('whose last one is put right leaves the place of its line, or the list would come up under the pointer', () => {
    open('ready', { rows: rows(), project: mute() })
    expect(wordsOf(one('data-talk-doubted'))).toContain('Some words may be wrong in 2 lines.')
    s().setGets('line-4', 'nothing')
    s().setGets('line-5', 'nothing')
    drawn()
    expect(wordsOf(one('data-talk-doubted'))).toBe(NONE_LEFT)
    open('ready', { rows: [rows()[0]] })
    expect(all('data-talk-doubted')).toHaveLength(0)
  })

  it('can be typed right in the open row: once, when the box is left, and Escape takes it back', () => {
    open('ready', { rows: rows(), talkOpen: 'line-4' })
    expect(said('What you said')).toBe(true)
    expect(said('Heard wrong? Type it right.')).toBe(true)
    fire(m, box(), 'onChange', { target: { value: 'So Monday’s  loaf is two days old ' } })
    expect(asked.some(([name]) => name === 'setTalkWords')).toBe(false)
    fire(m, box(), 'onBlur')
    expect(asked.at(-1)).toEqual(['setTalkWords', 'line-4', 'So Monday’s loaf is two days old'])
    const count = asked.length
    fire(m, box(), 'onChange', { target: { value: 'Nothing of it' } })
    const key = { key: 'Escape', stopped: false, preventDefault: () => undefined, stopPropagation() { this.stopped = true }, currentTarget: { blur: () => undefined } }
    fire(m, box(), 'onKeyDown', key)
    expect(key.stopped).toBe(true)
    fire(m, box(), 'onBlur')
    // An empty line is none to be read.
    fire(m, box(), 'onChange', { target: { value: '  ' } })
    fire(m, box(), 'onBlur')
    expect(asked).toHaveLength(count)
    expect(box().props.value).toBe('So Monday’s loaf is two days old')
  })

  it('are heard once more with the names that are typed, which are those of the project at first', () => {
    open('ready', { rows: rows(), project: { ...openProject(), assets: [video('talk')], vocabulary: 'Ria' } })
    click(button('Hear it again'))
    const box = m.all().find((el) => el.type === 'input')!
    expect(said('Names to listen for')).toBe(true)
    expect(box.props.value).toBe('Ria')
    fire(m, box, 'onChange', { target: { value: ' Ria, rye ' } })
    click(button('Listen again'))
    expect(asked.at(-1)).toEqual(['hearAgain', 'Ria, rye'])
    expect(m.all().some((el) => el.type === 'input')).toBe(false)
  })
})

/* ------------------------------------------------------------ the row opened */

describe('an open row', () => {
  it('opens by its picture, one at a time, and Escape shuts it', () => {
    open('ready', { rows: rows() })
    click(inRow('line-0').find((el) => has(el, 'data-poster-open'))!)
    expect(asked.at(-1)).toEqual(['openTalkRow', 'line-0'])
    expect(all('data-poster-picker')).toHaveLength(1)
    const event = { key: 'Escape', stopped: false, stopPropagation() { this.stopped = true }, currentTarget: { querySelector: () => null } }
    fire(m, one('data-narration'), 'onKeyDown', event)
    expect(asked.at(-1)).toEqual(['openTalkRow', null])
    expect(event.stopped).toBe(true)
  })

  it('of a poster has the person first, then the photos and the app’s own, and no other video', () => {
    const lines = rows()
    lines[0].pick.pictures = [{ prop: 'coffee cup' }]
    open('ready', { rows: lines, files: [video('talk'), video('other')], talkOpen: 'line-0' })
    const cells = all('data-poster-picture')
    expect(cells.slice(0, 3).map((el) => el.props['data-poster-picture'])).toEqual(['talk', '', 'cake'])
    expect(cells.some((el) => el.props['data-poster-picture'] === 'other')).toBe(false)
    expect([cells[0].props.title, wordsOf(cells[0])]).toEqual([YOU, 'You'])
    click(cells[0])
    expect(asked.at(-1)).toEqual(['setTalkPictures', 'line-0', [{ asset: 'talk', from: 0 }] satisfies PosterPicture[]])
    click(all('data-poster-picture', 'cake')[0])
    expect(asked.at(-1)).toEqual(['setTalkPictures', 'line-0', [{ asset: 'cake' }]])
    click(one('data-poster-design'))
    expect(asked.at(-1)).toEqual(['setTalkDesign', 'line-0', 'foot.0'])
    // Where it is said is its beginning, and how long it is said how long it stays.
    expect(said('Begins at') || said('Stays')).toBe(false)
  })

  it('of a poster whose picture has gone says so', () => {
    open('ready', { rows: rows(), talkOpen: 'line-0', talkPoster: () => GONE_ROW })
    expect(said(`${GONE}.`)).toBe(true)
  })
  const GONE_ROW = { ok: false as const, why: GONE }

  it('of a label has the four places, and one where it would touch the face cannot be pressed', () => {
    open('ready', { rows: rows(), talkOpen: 'line-3' })
    expect(all('data-talk-place').map((el) => [wordsOf(el), el.props.disabled, el.props.title])).toEqual([['Over the hair', false, undefined], ['Under the chin', false, undefined], ['Left', true, TOUCHES], ['Right', false, undefined]])
    expect(said('Grey: it would touch your face there.')).toBe(true)
    expect(() => click(one('data-talk-place', 'label-side.0'))).toThrow('disabled')
    click(one('data-talk-place', 'label-foot.0'))
    expect(asked.at(-1)).toEqual(['setTalkDesign', 'line-3', 'label-foot.0'])
    click(all('data-poster-picture')[1])
    expect(asked.at(-1)![0]).toBe('setTalkPictures')
    click(one('data-poster-picture', ''))
    expect(asked.at(-1)).toEqual(['setTalkPictures', 'line-3', []])
    open('ready', { rows: rows(), talkOpen: 'line-3', talkPlaces: () => ALL_FREE })
    expect(said('Grey:')).toBe(false)
  })
  const ALL_FREE = PLACES.map((p) => ({ ...p, free: true }))

  it('of a line that gets nothing has its words and no more', () => {
    open('ready', { rows: rows() })
    click(all('data-talk-fold')[0])
    s().openTalkRow('line-1')
    drawn()
    expect(m.all().filter((el) => el.type === 'textarea')).toHaveLength(1)
    expect(all('data-poster-picture').length + all('data-talk-place').length).toBe(0)
  })
})

/* ---------------------------------------------------------------- the foot */

describe('the foot', () => {
  const foot = (): string[] => all('data-poster-said').map(wordsOf)
  const plan = (more: object): Partial<Record<string, unknown>> => {
    const is = { posters: 2, labels: 2, problem: null, notes: [], stands: false, ...more }
    return { rows: rows(), talkPlan: () => is }
  }
  it('names what Build makes, and has no Clear before something stands', () => {
    for (const [posters, labels, name] of [[9, 5, 'Build 9 posters, 5 labels'], [1, 1, 'Build 1 poster, 1 label'], [3, 0, 'Build 3 posters'], [0, 2, 'Build 2 labels']] as const) {
      open('ready', plan({ posters, labels }))
      expect(wordsOf(one('data-talk-build'))).toBe(name)
      expect(all('data-talk-clear')).toHaveLength(0)
    }
    open('ready', plan({ stands: true }))
    expect(wordsOf(one('data-talk-build'))).toBe('Build again')
    expect(one('data-talk-clear').props.title).toBe('Take these posters and labels off your video. Your lines stay.')
  })

  it('says why it cannot be pressed: nothing chosen, what is in its way, or another build', () => {
    open('ready', plan({ posters: 0, labels: 0 }))
    expect([foot(), one('data-talk-build').props.disabled]).toEqual([[NOTHING_CHOSEN], true])
    // Then Build again takes away what stands.
    open('ready', plan({ posters: 0, labels: 0, stands: true }))
    expect([foot(), one('data-talk-build').props.disabled]).toEqual([[], false])
    open('ready', plan({ problem: 'The posters are on a locked track.' }))
    expect([foot(), one('data-talk-build').props.disabled]).toEqual([['The posters are on a locked track.'], true])
    open('ready', { ...plan({}), postersBuilding: true })
    expect([foot(), one('data-talk-build').props.disabled]).toEqual([['Wait for My words, my photos to finish'], true])
    open('ready', { ...plan({ problem: NOTHING_CHANGED, stands: true, notes: ['A note'] }), talkSaid: () => 'Done.' })
    expect([foot(), wordsOf(one('data-poster-note'))]).toEqual([['A note'], 'Done.'])
  })

  it('has only Stop while it builds, and the second click of the press before never reaches it', () => {
    open('ready', { ...plan({}), postersBuilding: true, talkWork: { line: 'Printing moving picture 3 of 9', at: 2, of: 9 } })
    expect(said('Printing moving picture 3 of 9')).toBe(true)
    expect(all('data-talk-build')).toHaveLength(0)
    const stop = one('data-talk-stop')
    expect(stop.props.title).toBe('Stop: nothing is placed')
    const guard = m.all().find((el) => has(el, 'onClickCapture') && !has(el, 'data-talk-needs'))!
    const second = { detail: 2, stopped: false, stopPropagation() { this.stopped = true } }
    fire(m, guard, 'onClickCapture', second)
    expect(second.stopped).toBe(true)
    click(stop)
    expect(asked.at(-1)).toEqual(['cancelTalk'])
  })
})

it('the second click of a double-click on a press that moves the page is dropped', () => {
  const atWindow = (detail: number): boolean => page.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail }))
  const pressed = (state: () => void, el: () => El): void => {
    state()
    atWindow(1)
    expect(atWindow(2), 'before').toBe(true)
    click(el())
    expect(atWindow(2), wordsOf(el())).toBe(false)
    atWindow(1)
  }
  pressed(() => open('unheard'), () => one('data-talk-hear'))
  pressed(() => open('no-video'), () => one('data-talk-add'))
  pressed(() => open('ready', { rows: rows(), personModel: NOT_HERE }), () => one('data-person-get'))
  pressed(() => open('ready', { rows: rows() }), () => one('data-talk-build'))
  pressed(() => open('ready', { rows: rows(), talkPlan: () => STANDS }), () => one('data-talk-clear'))
  pressed(() => open('ready', { rows: rows() }), () => all('data-poster-open')[0])
  pressed(() => open('ready', { rows: rows() }), () => all('data-talk-fold')[0])
  pressed(() => open('ready', { rows: rows() }), () => setIn('line-0', 'label'))
})

/* R83: plain words. Last, so that it has read whatever the tests above had on the page. */
it('says nothing a wedding photographer would have to look up, and has no dash in a sentence', () => {
  // And what else of the tile is on screen, by the list of all that is.
  const listed = (census as { home: string; label: string }[]).flatMap((row) => (row.home === 'narration' ? [row.label] : []))
  expect(listed).toContain(ENDS_TOO_SOON)
  const others = [...listed, ...helperParts(HERE, NOT_HERE, NOT_HERE), SHELF_TOOLS.find((tool) => tool.id === 'narration')!.hint]
  expect(shown.size).toBeGreaterThan(150)
  const wrong = [...shown, ...others].filter((text) => /\b(?:segment|mask|matte|bake|render|layout|transcript|transcribe)|\u2014/i.test(text))
  expect(wrong).toEqual([])
})
