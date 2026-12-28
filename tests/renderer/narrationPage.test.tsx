import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { CUTTING_FAILED, NEEDS_THE_FINDER, NOTHING_FOUND } from '@shared/cutoutCalls'
import { DEFAULT_DIRECTOR, publicConfig } from '@shared/director/provider'
import { LOCKED, NOTHING_CHANGED } from '@shared/posters/build'
import { LOOKS } from '@shared/posters/looks'
import { GONE, LONG_WORD, offersFor, type Offer } from '@shared/posters/pick'
import { TOO_LONG } from '@shared/posters/place'
import type { PosterList, PosterPick } from '@shared/posters/types'
import { MOST_TYPED } from '@shared/posters/words'
import { DOT_SIZES } from '@shared/render/dots'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { settingOf, SQUARE, TALL, WIDE } from '../fixtures/posters'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { catalog, FACES, openProject, placeOf, playMain, stubPage, type PlayedMain } from './postersMain'

/*
 * The Narration tile as it is drawn (components/tools/Narration.tsx,
 * PosterRow.tsx), over the real store, with main played as in
 * postersStore.test.ts. How it looks is not here: that was looked at.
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
/** Which picture files are there to be drawn, and what was drawn last. */
const here = vi.hoisted(() => ({ files: new Set<string>(), wanted: [] as string[], drawn: '', prints: 0 }))
vi.mock('../../src/renderer/src/posterCanvas', () => ({
  pictureAt: (path: string) => (here.files.has(path) ? { path } : null),
  wantPictures: (paths: string[]) => (here.wanted.push(...paths), () => undefined),
  drawPoster: ({ parts }: { parts: { text?: { content: string }; print?: { key: string } }[] }, _: unknown, printOf: (want: { key: string }) => object | null) => {
    here.prints = parts.filter((p) => p.print && printOf(p.print)).length
    return { path: `poster ${parts.map((p) => p.text?.content ?? '').join(' ').trim()}` }
  },
  drawPicture: (_: unknown, picture: { path: string }) => (here.drawn = picture.path)
}))
vi.mock('../../src/renderer/src/components/ui/CardCanvas', () => ({ CardCanvas: (face: object) => createElement('canvas', { 'data-face': face }) }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { MATCH_FIRST, Narration } = await import('../../src/renderer/src/components/tools/Narration')
const { SAMPLES, CLEAR_WAITS_MS } = await import('../../src/renderer/src/posters')

const s = useEditor.getState
const steps = (): number => s().past.length
const list = (): PosterList => s().posterList()
const pick = (i: number): PosterPick => list().lines[i]
const rest = (ms = 1000): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

let main: PlayedMain
/** Another place for the app's own pictures in every test: what the store knows of a file it keeps. */
let app = 0
let page: EventTarget
let m: Mounted
/** The page's own scroller, with its rows as high as a test says: `then` once the page has been drawn anew. */
const scroller = { scrollTop: 0, tops: {} as Record<string, number>, then: null as Record<string, number> | null, querySelectorAll: () => Object.entries(scroller.tops).map(([posterRow, offsetTop]) => ({ dataset: { posterRow }, offsetTop })) }
const laidAnew = (): typeof scroller => {
  // A page that has become shorter than where it was scrolled to comes back by itself.
  if (scroller.then) Object.assign(scroller, { tops: scroller.then, then: null, scrollTop: Math.min(scroller.scrollTop, Math.max(...Object.values(scroller.then))) })
  return scroller
}
/** What was done to the box by the page itself. */
let box: string[] = []
/** The tile opened on a project with these lines, everything it waits for there. */
async function open(words = '', photos: string[] = []): Promise<void> {
  m?.unmount()
  useEditor.setState({ ...useEditor.getInitialState(), project: openProject(), projectGeneration: s().projectGeneration + 1, past: [], future: [], notices: [], shelfTool: 'narration', aspect: '9:16' })
  if (words) {
    s().refreshPosters(true)
    s().typePosterWords(words)
    s().settlePosters(true)
  }
  if (photos.length > 0) {
    s().refreshPosters(true)
    await s().addPosterPhotos(photos.map(placeOf))
  }
  useEditor.setState({ past: [], future: [] })
  box = []
  m = mountTree(createElement(Narration), (el) => has(el, 'data-card-scroll') ? laidAnew() : (el.type === 'textarea' ? { value: el.props.value, focus: () => box.push('focus'), setSelectionRange: (from: number, to: number) => box.push(`caret ${from} ${to}`) } : null))
  await rest()
  m.render()
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  main = playMain()
  stubPage(main)
  page = window as unknown as EventTarget
  here.files.clear()
  here.wanted = []
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: `/app/${(app += 1)}/assets`, loadedFonts: FACES })
})
afterEach(async () => {
  m?.unmount()
  s().stopPosters()
  await rest()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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
const noButton = (text: string): boolean => !m.all().some((el) => el.type === 'button' && wordsOf(el).trim() === text)
/** A mouse's click; a later click of a burst has detail 2. */
const click = (el: El, detail = 1): void => {
  if (el.props.disabled) throw new Error('disabled')
  fire(m, el, 'onClick', { detail, target: null, currentTarget: null, stopPropagation: () => undefined })
}
/** The words of one row, as they are pressed. */
const words = (row: number): El[] => {
  const drawn = m.all()
  const rows = drawn.flatMap((el, i) => (has(el, 'data-poster-row') ? [i] : []))
  return drawn.slice(rows[row], rows[row + 1] ?? drawn.length).filter((el) => has(el, 'data-poster-word'))
}
const marked = (row: number): string[] => words(row).filter((el) => el.props['aria-pressed'] === true).map((el) => wordsOf(el))
const foot = (): El => one('data-poster-foot')
const footSays = (): string[] => all('data-poster-said').map((el) => wordsOf(el))
const openRow = (row: number): void => click(all('data-poster-open')[row])

const THREE = 'The light was perfect\nWe opened our cafe in March\nShe said yes'
const LONG = 'so last summer i was working on this one small idea for a really long time and nobody wanted it'

describe('the choice', () => {
  it('is the first page of a project that has no lines; what is not there yet cannot be pressed', async () => {
    await open()
    expect(one('data-narration').props['data-narration']).toBe('choice')
    expect(said('Write it for me')).toBe(true)
    expect(m.all().filter((el) => el.type === 'button').map((el) => Object.keys(el.props).find((name) => name.startsWith('data-')))).toEqual(['data-narration-open', 'data-narration-video'])
    click(one('data-narration-open'))
    expect(one('data-narration').props['data-narration']).toBe('words')
    expect(steps()).toBe(0)
  })

  it('has My video beside it, there and back, and nothing that was typed is lost by it', async () => {
    await open(THREE)
    const back = (): void => click(m.all().find((el) => el.type === 'button' && String(el.props.title).startsWith('Back'))!)
    back()
    // The second click of a double-click falls on the press that has come in under it, and would open the window that picks a file.
    const second = (): boolean => page.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail: 2 }))
    page.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }))
    expect(second()).toBe(true)
    click(one('data-narration-video'))
    expect(second()).toBe(false)
    page.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }))
    expect([one('data-narration').props['data-narration'], said('My video')]).toEqual(['video', true])
    back()
    expect(one('data-narration').props['data-narration']).toBe('choice')
    click(one('data-narration-open'))
    expect(one('data-poster-words').props.value).toBe(THREE)
    expect(list().words).toBe(THREE)
    expect(steps()).toBe(0)
  })

  it('is passed over for the one that was begun; where both were, for the one that was open last', async () => {
    const at = (): unknown => one('data-narration').props['data-narration']
    const again = (): void => {
      m.unmount()
      m = mountTree(createElement(Narration), (el) => (has(el, 'data-card-scroll') ? laidAnew() : null))
    }
    await open()
    useEditor.setState({ project: { ...s().project, talk: { files: [], lines: [] } as never } })
    again()
    expect(at()).toBe('video')
    await open(THREE)
    useEditor.setState({ project: { ...s().project, talk: { files: [], lines: [] } as never } })
    again()
    expect(at()).toBe('words')
    click(m.all().find((el) => el.type === 'button' && String(el.props.title).startsWith('Back'))!)
    click(one('data-narration-video'))
    again()
    expect(at()).toBe('video')
    // Another project: what was open in this one says nothing of it.
    useEditor.setState({ projectGeneration: s().projectGeneration + 1 })
    again()
    expect(at()).toBe('video')
  })

  it('shows three real posters, each of which is one at every shape of video, and asks for them only while it is on screen', async () => {
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const { line, pick } of SAMPLES) {
        expect(offersFor(line, pick, settingOf([], canvas)).find((o: Offer) => o.design === pick.design)?.ok, `${line} ${canvas.width}`).toBe(true)
      }
    }
    await open()
    expect(main.finds.flatMap((f) => f.pictures).map((p) => p.split('/').pop())).toEqual(['rings.png', 'umbrella.png', 'camera.png'])
    expect(s().posterSamples).toBe(true)
    click(one('data-narration-open'))
    expect(s().posterSamples).toBe(false)
  })

  it('is passed over when there is something to go on with, and the way back keeps it', async () => {
    await open(THREE)
    expect(one('data-poster-words').props.value).toBe(THREE)
    const back = m.all().filter((el) => el.type === 'button' && String(el.props.title).startsWith('Back'))
    click(back[0])
    expect(one('data-narration').props['data-narration']).toBe('choice')
    // Somebody who opens the tool on their lines may be about to press a key of the window's.
    expect(box).toEqual([])
    click(one('data-narration-open'))
    expect(one('data-poster-words').props.value).toBe(THREE)
    // Who opened it to type types into it, after what is there: an S went to the window, and cut a clip.
    expect(box).toEqual(['focus', `caret ${THREE.length} ${THREE.length}`])
    await open('', ['bust.jpg'])
    expect(one('data-narration').props['data-narration']).toBe('words')
    expect(box).toEqual([])
  })
})

it.each([['wide', 1920, 1080], ['square', 1080, 1080], ['tall', 1080, 1920]])('the drawing on My video’s card shows whole heads in a %s project', async (_, width, height) => {
  await open()
  useEditor.setState({ project: { ...s().project, settings: { ...s().project.settings, width, height } } })
  m.render()
  const drawings = m.all().filter((el) => el.type === 'svg' && 'viewBox' in el.props)
  expect(drawings).toHaveLength(3)
  for (const svg of drawings) {
    const [w, h] = String(svg.props.viewBox).split(' ').slice(2).map(Number)
    // Cut by nothing but its own edges: a new project is wide, and a tall drawing there was three people without heads.
    expect(w / h).toBeCloseTo(width / height)
    const within = (node: unknown): El[] => (Array.isArray(node) ? node.flatMap(within) : typeof node === 'object' && node !== null && 'props' in node ? [node as El, ...within((node as El).props.children)] : [])
    const you = within(svg.props.children).find((el) => el.type === 'g' && within(el.props.children).some((part) => part.type === 'ellipse'))!
    const [, x = 0, y = 0, k = 1] = (/translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(String(you.props.transform ?? '')) ?? []).map(Number)
    // From the hair to the chin, and the shoulders to the lower edge.
    expect([y + 56 * k, x + 4 * k].every((v) => v > 0), 'top and left').toBe(true)
    expect([y + 109 * k < h, x + 86 * k < w, Math.abs(y + 160 * k - h) < 0.01]).toEqual([true, true, true])
  }
})

describe('the box', () => {
  it('takes what is typed, counts it, and has it in the project when it is left or the tile closes', async () => {
    await open()
    click(one('data-narration-open'))
    expect(said('Your posters show here while you type.')).toBe(true)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'She said yes' } })
    expect(one('data-poster-words').props.value).toBe('She said yes')
    expect(said('1 line')).toBe(true)
    expect(all('data-poster-row')).toHaveLength(1)
    expect(s().project.posters).toBeUndefined()
    fire(m, one('data-poster-words'), 'onBlur')
    expect(s().project.posters!.words).toBe('She said yes')
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'She said yes\nAnd we cried' } })
    m.unmount()
    expect(s().project.posters!.words).toBe('She said yes\nAnd we cried')
    expect(steps()).toBe(2)
  })

  it('says when it is full, and shows no more rows than one Build makes', async () => {
    await open('Stop\n'.repeat(34))
    expect(all('data-poster-row')).toHaveLength(30)
    expect(said('4 more lines in the box. 30 is the most. Keep the 30 you want.')).toBe(true)
    expect(one('data-poster-build').props.disabled).toBe(true)
    expect(footSays()).toEqual(['That makes 34 posters. 30 is the most.'])
    expect(one('data-poster-words').props.maxLength).toBe(MOST_TYPED)
    expect(said('The box is full')).toBe(false)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'a '.repeat(MOST_TYPED) } })
    expect(said('The box is full: it holds 20,000 letters.')).toBe(true)
  })

  it('a letter typed in one line gives no other row anything new to draw', async () => {
    await open(THREE)
    const rows = (): Record<string, unknown>[] => [...m.memoed().values()].filter((props) => 'pick' in props)
    const before = rows()
    fire(m, one('data-poster-words'), 'onChange', { target: { value: THREE.replace('March', 'Marc') } })
    const after = rows()
    expect(after.map((props, i) => Object.keys(props).every((key) => Object.is(props[key], before[i][key])))).toEqual([true, false, true])
  })
})

describe('the photos', () => {
  it('dropped anywhere on the page are added; words dragged into the box are the box’s own', async () => {
    await open(THREE)
    const files = [{ name: 'bust.jpg' }, { name: 'nowhere' }]
    main.forge.getPathForFile = (file: { name: string }) => (file.name === 'nowhere' ? '' : placeOf(file.name))
    const event = (types: string[]): Record<string, unknown> & { prevented: boolean } => ({ prevented: false, preventDefault() { this.prevented = true }, dataTransfer: { types, files } })
    const root = (): El => one('data-narration')
    const word = event(['text/plain'])
    fire(m, root(), 'onDragEnter', word)
    expect(word.prevented).toBe(false)
    expect(said('Drop to add photos or videos')).toBe(false)
    fire(m, root(), 'onDragEnter', event(['Files']))
    fire(m, root(), 'onDragEnter', event(['Files']))
    fire(m, root(), 'onDragLeave', event(['Files']))
    expect(said('Drop to add photos or videos')).toBe(true)
    const drop = event(['Files'])
    fire(m, root(), 'onDrop', drop)
    expect(drop.prevented).toBe(true)
    expect(said('Drop to add photos or videos')).toBe(false)
    await rest()
    m.render()
    expect(list().photos).toEqual(['asset-bust'])
    expect(said('1 photo, on a poster.')).toBe(true)
  })

  it('that are being cut out are counted in a line that was there before, and stays after', async () => {
    main.holding.add('couple')
    await open(THREE, ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    expect(said('Cutting out photo 2 of 3')).toBe(true)
    main.holding.clear()
    main.held.get('couple')!()
    await rest()
    m.render()
    expect(said('Cutting out')).toBe(false)
    expect(said('3 photos, all on posters.')).toBe(true)
  })

  it('are counted as they are: how many are on posters, and that a line is wanted', async () => {
    const status = (): string => wordsOf(m.all().find((el) => el.props.role === 'status')!)
    await open('', ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    expect(status()).toBe('3 photos. Type a line to see them.')
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'She said yes' } })
    expect(status()).toBe('3 photos, 1 on posters.')
    s().setPosterPictures(pick(0).id, [])
    m.render()
    expect(status()).toBe('3 photos, none on posters.')
  })

  it('that are not where they were are not counted; the page says so, how to put them right, and opens Upload', async () => {
    await open(THREE, ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    const missing = (ids: string[]): void => {
      useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (ids.includes(a.id) ? { ...a, offline: true } : a)) } })
      s().refreshPosters()
      m.render()
    }
    expect(all('data-poster-missing')).toHaveLength(0)
    missing(['asset-couple'])
    expect(wordsOf(one('data-poster-missing'))).toBe('One photo is not where it was. Drop it here, or find it in Upload.')
    expect(said('2 photos, all on posters.')).toBe(true)
    missing(['asset-couple', 'asset-hung'])
    expect(wordsOf(one('data-poster-missing'))).toBe('2 photos are not where they were. Drop them here, or find them in Upload.')
    click(button('Upload'))
    expect(s().shelfTool).toBe('upload')
  })

  it('without what cuts them out: said once, with the press that gets it; and not of one that failed', async () => {
    main.without = 'finder'
    main.forge.subjectModel = async () => ({ present: false, bytes: 100_000_000 })
    await open(THREE, ['bust.jpg', 'couple.jpg'])
    await rest()
    m.render()
    expect(all('data-poster-lacks')).toHaveLength(1)
    expect(m.all().filter((el) => el.type === 'p' && wordsOf(el).includes(NEEDS_THE_FINDER))).toHaveLength(1)
    main.without = 'failed'
    await open(THREE, ['hung.jpg'])
    expect(all('data-poster-lacks')).toHaveLength(0)
    openRow(list().lines.findIndex((p) => p.pictures?.some((q) => 'asset' in q)))
    expect(said(CUTTING_FAILED)).toBe(true)
    main.without = null
    const asked = main.finds.length
    click(button('Try again'))
    await rest()
    m.render()
    expect(main.finds.length).toBe(asked + 1)
    expect(said(CUTTING_FAILED)).toBe(false)
  })

  it('are cut out by themselves once the AI helper is there', async () => {
    main.without = 'helper'
    await open(THREE, ['bust.jpg'])
    expect(all('data-poster-lacks')).toHaveLength(1)
    main.without = null
    const asked = main.finds.length
    useEditor.setState({ helperStatus: { state: 'ready', hello: { capabilities: [SIDECAR_METHODS.salient], degraded: {} } } as never })
    m.render()
    await rest()
    m.render()
    expect(main.finds.length).toBe(asked + 1)
    expect(all('data-poster-lacks')).toHaveLength(0)
  })

  it('one with nothing in it to cut out says so in its row', async () => {
    await open('She said yes', ['whole.jpg'])
    expect(said(NOTHING_FOUND)).toBe(false)
    openRow(0)
    expect(said(NOTHING_FOUND)).toBe(true)
  })
})

describe('a row', () => {
  it('marks the words that are big in the poster', async () => {
    await open(THREE)
    for (const i of [0, 1, 2]) {
      const got = s().posterRow(THREE.split('\n')[i], pick(i))
      if (!got.ok) throw new Error(got.why)
      const { from, count } = got.poster.big
      expect(marked(i)).toEqual(THREE.split('\n')[i].split(' ').slice(from, from + count))
    }
  })

  const drag = (row: number, from: number, over: (number | null)[]): void => {
    const el = { contains: () => true }
    const root = m.all().filter((e) => e.props.role === 'group' && String(e.props['aria-label']).startsWith('Press a word'))[row]
    ;(root.props.ref as { current: unknown }).current = el
    let under: number | null = from
    ;(document as unknown as Record<string, unknown>).elementFromPoint = () => ({ closest: () => (under === null ? null : { dataset: { posterWord: String(under) } }) })
    fire(m, words(row)[from], 'onPointerDown', { button: 0, pointerId: 4 })
    for (const at of over) {
      under = at
      page.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 4, clientX: 1, clientY: 1 }))
      m.render()
    }
    page.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 4 }))
    m.render()
  }
  it('a press on a word makes only that one big, a drag two or three; nothing else, in one step', async () => {
    await open(THREE)
    drag(1, 1, [])
    expect(pick(1).big).toEqual({ from: 1, count: 1 })
    expect(marked(1)).toEqual(['opened'])
    drag(1, 1, [2, null, 3])
    expect(pick(1).big).toEqual({ from: 1, count: 3 })
    drag(1, 3, [2])
    expect(pick(1).big).toEqual({ from: 2, count: 2 })
    // Past three it is the three nearest to where it began.
    drag(1, 0, [5])
    expect(pick(1).big).toEqual({ from: 0, count: 3 })
    drag(1, 5, [0])
    expect(pick(1).big).toEqual({ from: 3, count: 3 })
    expect(steps()).toBe(5)
    expect(pick(0).own).toBeUndefined()
  })

  it('and so do the keys: one stop for the Tab key, the arrows from word to word, and not to the playhead', async () => {
    await open(THREE)
    expect(words(1).map((el) => el.props.tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
    const key = (at: number, name: string, more: object = {}): { stopped: boolean } => {
      const event = { key: name, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, stopped: false, preventDefault: () => undefined, stopPropagation() { this.stopped = true }, ...more }
      fire(m, words(1)[at], 'onKeyDown', event)
      return event
    }
    fire(m, words(1)[1], 'onClick', { detail: 0 })
    expect(pick(1).big).toEqual({ from: 1, count: 1 })
    // The mouse's own click was heard at its press.
    fire(m, words(1)[4], 'onClick', { detail: 1 })
    expect(pick(1).big).toEqual({ from: 1, count: 1 })
    expect(key(0, 'ArrowRight').stopped).toBe(true)
    expect(words(1).map((el) => el.props.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1])
    key(1, 'ArrowRight', { shiftKey: true })
    expect(pick(1).big).toEqual({ from: 1, count: 2 })
    expect(key(1, 'ArrowUp').stopped).toBe(false)
    expect(key(1, 'ArrowRight', { metaKey: true }).stopped).toBe(false)
  })

  it('that is too long says so and can be divided; one long word cannot', async () => {
    await open(`${LONG}\nAntidisestablishmentarianismistically`)
    expect(all('data-poster-problem').map((el) => wordsOf(el).trim())).toEqual([TOO_LONG, LONG_WORD])
    expect(all('data-poster-divide')).toHaveLength(1)
    expect(footSays()).toEqual(['Line 1 is too long for one poster.'])
    expect(one('data-poster-build').props.disabled).toBe(true)
    // Of one that is a whole letter only its beginning, and none of its words are presses.
    expect(m.all().filter((el) => el.type === 'p' && wordsOf(el) === LONG)).toHaveLength(1)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: `${`${LONG} `.repeat(20)}\nShe said yes` } })
    expect(m.all().filter((el) => el.type === 'p' && wordsOf(el).startsWith(LONG)).map((el) => wordsOf(el).length)).toEqual([240])
    expect(words(0)).toHaveLength(0)
    expect(words(1)).toHaveLength(3)
    s().undo()
    m.render()
    useEditor.setState({ past: [], future: [] })
    click(one('data-poster-divide'))
    await rest()
    m.render()
    expect(list().words.replace(/\n/g, ' ')).toBe(`${LONG} Antidisestablishmentarianismistically`)
    expect(all('data-poster-row').length).toBeGreaterThan(2)
    expect(steps()).toBe(1)
  })

  it('whose picture is missing has the press for another one', async () => {
    await open('She said yes', ['bust.jpg'])
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust' }])
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => ({ ...a, offline: true })) } })
    s().refreshPosters()
    m.render()
    expect(wordsOf(one('data-poster-problem'))).toContain(GONE)
    click(button('Another picture'))
    expect(all('data-poster-picker')).toHaveLength(1)
    expect(noButton('Another picture')).toBe(true)
  })

  it('whose picture is missing and whose poster stands shows that poster, and only the open row says it', async () => {
    await open(THREE, ['bust.jpg', 'couple.jpg'])
    click(one('data-poster-build'))
    await rest()
    m.render()
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (a.cutout ? a : { ...a, offline: true })) } })
    s().refreshPosters()
    for (const clip of s().project.assets) if (clip.cutout) here.files.add(clip.path)
    m.render()
    const row = pick(0).pictures!.length > 0 ? 0 : 1
    expect(s().posterRow(THREE.split('\n')[row], pick(row))).toMatchObject({ ok: false, why: GONE })
    expect(all('data-poster-problem')).toHaveLength(0)
    here.drawn = ''
    ;(all('data-face')[row].props['data-face'] as { draw: (context: object, w: number, h: number) => void }).draw({ drawImage: ({ path }: { path: string }) => (here.drawn = path) }, 36, 64)
    expect(here.drawn).toContain(THREE.split('\n')[row].split(' ').at(-1))
    openRow(row)
    expect(said(`${GONE}. The poster on the timeline stays as it is.`)).toBe(true)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: THREE.replace('yes', 'no') } })
    await rest()
    m.render()
    expect(footSays()).toEqual(['Line 3 is made again. The other posters stay as you left them.'])
    expect(one('data-poster-build').props.disabled).toBe(false)
  })

  it('whose poster was deleted on the timeline says so, and brings it back with a press', async () => {
    await open(THREE)
    click(one('data-poster-build'))
    await rest()
    m.render()
    expect(all('data-poster-away')).toHaveLength(0)
    s().selectMany(s().project.clips.filter((c) => c.poster?.line === pick(1).id).map((c) => c.id))
    s().deleteSelection()
    m.render()
    expect(wordsOf(one('data-poster-away'))).toContain('Deleted on the timeline.')
    expect(footSays()).toEqual([NOTHING_CHANGED, 'Line 2 has no poster: it was deleted on the timeline.'])
    openRow(1)
    expect(wordsOf(one('data-poster-again'))).toBe('Make this poster')
    click(one('data-poster-back'))
    await rest()
    m.render()
    expect(s().project.clips.some((c) => c.poster?.line === pick(1).id)).toBe(true)
    expect(all('data-poster-away')).toHaveLength(0)
    expect(wordsOf(one('data-poster-again'))).toBe('Make this poster again')
  })

  it('whose own design holds the line no more has the press for another one', async () => {
    await open('Nobody waits for slow')
    s().setPosterDesign(pick(0).id, 'foot.0')
    s().typePosterWords('Nobody waits for slow and then some')
    s().settlePosters(true)
    m.render()
    expect(pick(0).design).toBe('foot.0')
    expect(said(TOO_LONG)).toBe(false)
    click(button('Another design'))
    expect(pick(0).own ?? []).not.toContain('design')
    expect(s().posterRow('Nobody waits for slow and then some', pick(0)).ok).toBe(true)
    expect(all('data-poster-problem')).toHaveLength(0)
  })

  it('shows the photo as it is while it is cut out, and its prints once they are there', async () => {
    main.holding.add('bust')
    await open('She said yes', ['bust.jpg'])
    expect(here.wanted).toContain(placeOf('bust.jpg'))
    here.wanted = []
    main.holding.clear()
    main.held.get('bust')!()
    await rest()
    m.render()
    expect(here.wanted.filter((path) => path.startsWith('/prints/')).length).toBeGreaterThan(0)
  })

  it('draws the photo first, then the poster, which stays while the line is typed on, and never another picture’s', async () => {
    main.holding.add('bust')
    await open('She said yes', ['bust.jpg', 'couple.jpg'])
    const face = (): { drawKey: string; draw: (context: object, w: number, h: number) => void } => (m.render(), all('data-face')[0].props['data-face'] as never)
    const shows = (): string => {
      here.drawn = ''
      face().draw({ drawImage: (picture: { path: string }) => (here.drawn = picture.path) }, 9, 16)
      return here.drawn
    }
    here.files.add(placeOf('bust.jpg'))
    expect(shows()).toBe(placeOf('bust.jpg'))
    main.holding.clear()
    main.held.get('bust')!()
    await rest()
    expect(shows()).toBe(placeOf('bust.jpg'))
    const before = face().drawKey
    here.wanted.filter((path) => path.startsWith('/prints/')).forEach((path) => here.files.add(path))
    // Its canvas is painted anew only when the key is another one.
    expect(face().drawKey).not.toBe(before)
    expect(shows().toLowerCase()).toBe('poster she said yes')

    const { posterPrint } = s()
    useEditor.setState({ posterPrint: () => null })
    s().typePosterWords('She said yes today')
    expect(shows().toLowerCase()).toBe('poster she said yes')
    here.files.add(placeOf('couple.jpg'))
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-couple' }])
    expect(shows()).toBe(placeOf('couple.jpg'))
    useEditor.setState({ posterPrint })
  })
})

describe('a design’s card', () => {
  it('shows its words before its picture is printed, and is drawn again with it', async () => {
    let go = (): void => undefined
    await open('She said yes', ['bust.jpg'])
    main.printGate = new Promise((r) => (go = r))
    // Prints of its own: those of the tests before are still known.
    s().setPosterLook({ ink: '#030201' })
    openRow(0)
    await rest()
    m.render()
    const other = s().posterOffers('She said yes', pick(0)).find((o) => o.ok && o.design !== pick(0).design && s().posterIn('She said yes', pick(0), o.design).ok && (s().posterIn('She said yes', pick(0), o.design) as { poster: { prints: object[] } }).poster.prints.length > 0)!
    const draw = (): number => {
      m.render()
      const drawn = m.all()
      const at = drawn.findIndex((el) => el.props['data-poster-design'] === other.layout)
      here.prints = -1
      ;(drawn.slice(at).find((el) => 'data-face' in el.props)!.props['data-face'] as { draw: (context: object, w: number, h: number) => void }).draw({ drawImage: () => undefined }, 9, 16)
      return here.prints
    }
    expect(draw()).toBe(0)
    main.printGate = null
    go()
    await rest(5000)
    m.render()
    here.wanted.forEach((path) => here.files.add(path))
    expect(draw()).toBeGreaterThan(0)
  })
})

describe('a video as a picture', () => {
  const FINDER = { present: true, bytes: 249_537 }
  const film = (id: string, seconds = 60) => ({ id, name: `${id}.mov`, path: placeOf(`bust-${id}.mov`), kind: 'video' as const, durationFrames: seconds * 30, width: 1920, height: 1080, fps: 25, hasVideo: true, hasAudio: true, size: 10 })
  /** Beside the photos, as Add photos or videos puts them there. */
  const withFilms = async (ids: string[], seconds = 60): Promise<void> => {
    const { project } = s()
    useEditor.setState({ project: { ...project, assets: [...project.assets, ...ids.map((id) => film(id, seconds))], posters: { ...list(), photos: [...(list().photos ?? []), ...ids] } } })
    m.render()
    await rest()
    m.render()
  }
  const status = (): string => wordsOf(m.all().find((el) => el.props.role === 'status')!)
  const picture = (id: string): El => one('data-poster-picture', id)
  const begins = (): string[] => all('data-begins-at').map((el) => String(el.props['data-begins-at']))

  it('is counted beside the photos, and how many of all are on posters', async () => {
    await open('', ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    await withFilms(['cake'])
    expect(status()).toBe('3 photos and 1 video. Type a line to see them.')
    await open(THREE, ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    await withFilms(['cake', 'cut'])
    // A video goes on no poster by itself: which of them are on none is said.
    expect(status()).toBe('3 photos on posters, 2 videos on none yet.')
    s().setPosterPictures(pick(0).id, [{ asset: 'cake' }])
    m.render()
    // While the person in it is looked for that is said there, of a video as it is of a photo; without the person finder nobody can be found, and it is only looked at.
    expect(status()).toBe('Looking at your video')
    useEditor.setState({ personModel: { present: true, bytes: 249_537 } })
    m.render()
    expect(status()).toBe('Finding the person…')
    await rest()
    m.render()
    expect(status()).toBe('2 of 3 photos on posters, 1 of 2 videos on posters.')
    await open()
    click(one('data-narration-open'))
    await withFilms(['cake'])
    expect(status()).toBe('1 video. Type a line to see it.')
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'She said yes' } })
    expect(status()).toBe('Your video is on no poster yet. Press a small poster and choose it.')
    s().settlePosters(true)
    await withFilms(['cut'])
    expect(status()).toBe('Your videos are on no poster yet. Press a small poster and choose one.')
    s().setPosterPictures(pick(0).id, [{ asset: 'cake' }, { asset: 'cut' }])
    await rest()
    m.render()
    expect(status()).toBe('2 videos, all on posters.')
    await open('She said yes', ['bust.jpg'])
    await withFilms(['cake'])
    expect(status()).toBe('1 photo on a poster, 1 video on none yet.')
    s().setPosterPictures(pick(0).id, [])
    m.render()
    expect(status()).toBe('1 photo and 1 video, on no poster yet.')
    s().setPosterPictures(pick(0).id, [{ asset: 'cake' }])
    await rest()
    m.render()
    expect(status()).toBe('1 photo on none yet, 1 video on a poster.')
  })

  it('that is not where it was is called what it is', async () => {
    await open(THREE, ['bust.jpg'])
    await withFilms(['cake', 'cut'])
    const missing = (ids: string[]): string => {
      useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => ({ ...a, offline: ids.includes(a.id) })) } })
      m.render()
      return wordsOf(one('data-poster-missing'))
    }
    expect(missing(['cake'])).toBe('One video is not where it was. Drop it here, or find it in Upload.')
    expect(missing(['cake', 'cut'])).toBe('2 videos are not where they were. Drop them here, or find them in Upload.')
    expect(missing(['cake', 'asset-bust'])).toBe('2 photos and videos are not where they were. Drop them here, or find them in Upload.')
  })

  it('pressed in a row begins at its beginning, and has where it begins under the pictures; a photo has none', async () => {
    await open(THREE, ['bust.jpg'])
    await withFilms(['cake'])
    openRow(1)
    click(picture('asset-bust'))
    expect(begins()).toEqual([])
    click(picture('cake'))
    expect(pick(1).pictures).toEqual([{ asset: 'cake', from: 0 }])
    expect(begins()).toEqual(['cake'])
    expect(wordsOf(one('data-begins'))).toBe('0:00')
    const [undo, design] = [steps(), pick(1).design]
    click(one('title', 'Half a second later'))
    expect([pick(1).pictures, pick(1).design, steps(), wordsOf(one('data-begins'))]).toEqual([[{ asset: 'cake', from: 0.5 }], design, undo + 1, '0:00.5'])
    // Pressed once more it stays where the person put it.
    click(picture('cake'))
    expect([pick(1).pictures, steps()]).toEqual([[{ asset: 'cake', from: 0.5 }], undo + 1])
  })

  it('beside others has the number of its picture at where it begins', async () => {
    await open(THREE, ['bust.jpg'])
    await withFilms(['cake', 'cut'])
    s().setPosterPictures(pick(1).id, [{ asset: 'asset-bust' }, { asset: 'cake', from: 0 }, { asset: 'cut', from: 3 }])
    openRow(1)
    expect(begins()).toEqual(['cake', 'cut'])
    expect(all('data-begins').map(wordsOf)).toEqual(['0:00', '0:03'])
    expect(m.all().filter((el) => el.type === 'span' && String(el.props.className).startsWith('mt-1 flex size-3.5')).map(wordsOf)).toEqual(['2', '3'])
    click(all('title', 'Half a second later')[1])
    expect(pick(1).pictures).toEqual([{ asset: 'asset-bust' }, { asset: 'cake', from: 0 }, { asset: 'cut', from: 3.5 }])
  })

  it('the first one brings the person finder; a project that has some already is shown its press, and nothing is fetched', async () => {
    const press = (): number => all('data-person-get').length
    main.person = { ...FINDER, present: false }
    main.fetchFails = new Error('Cancelled')
    await open(THREE, ['bust.jpg'])
    await withFilms(['cake'])
    expect([s().personModel, press(), said('The person finder cuts people out of a video. Without it all of the picture is printed.')]).toEqual([null, 0, false])
    useEditor.setState({ helperStatus: { state: 'ready', hello: { capabilities: Object.values(SIDECAR_METHODS), degraded: {} } } as never })
    m.render()
    await rest()
    m.render()
    // Opened with a video in it: its press, and nothing is on its way.
    expect([press(), said('The person finder cuts people out of a video. Without it all of the picture is printed.'), s().personFetch]).toEqual([1, true, null])
    let let_go = (): void => undefined
    main.fetchGate = new Promise((go) => (let_go = go))
    // The first that is put on a line brings it.
    s().setPosterPictures(pick(0).id, [{ asset: 'cake' }])
    await rest(10)
    m.render()
    expect([s().personFetch !== null, all('data-person-stop').length]).toEqual([true, 1])
    main.fetchFails = null
    let_go()
    await rest()
    m.render()
    expect([s().personModel?.present, press(), all('data-person-stop').length]).toEqual([true, 0, 0])
  })

  it('and with no AI helper that is what is missing, said once', async () => {
    await open(THREE, ['bust.jpg'])
    await withFilms(['cake'])
    useEditor.setState({ helperStatus: { state: 'absent' } as never, personModel: null })
    m.render()
    expect(said('Without it all of the picture is printed.')).toBe(true)
    expect([all('data-helper-pointer').length, all('data-person-get').length]).toEqual([1, 0])
  })
})

describe('the row that is open', () => {
  beforeEach(async () => {
    await open(THREE, ['bust.jpg', 'couple.jpg', 'hung.jpg'])
    openRow(0)
  })
  const picture = (id: string): El => one('data-poster-picture', id)

  it('stays under the pointer when the one over it closes', () => {
    const ids = list().lines.map((p) => p.id)
    // The first is open and 400 high; then the third is pressed, and the first closes.
    scroller.tops = { [ids[0]]: 0, [ids[1]]: 460, [ids[2]]: 520 }
    m.render()
    scroller.scrollTop = 300
    scroller.then = { [ids[0]]: 0, [ids[1]]: 60, [ids[2]]: 120 }
    openRow(2)
    expect(scroller.scrollTop).toBe(-100)
    scroller.tops = {}
  })
  it('and when the one over it has grown since the page was drawn, by a press inside it', () => {
    const ids = list().lines.map((p) => p.id)
    m.render()
    scroller.tops = { [ids[0]]: 0, [ids[1]]: 960, [ids[2]]: 1020 }
    scroller.scrollTop = 900
    scroller.then = { [ids[0]]: 0, [ids[1]]: 60, [ids[2]]: 120 }
    openRow(2)
    expect(scroller.scrollTop).toBe(0)
    scroller.tops = {}
  })

  it('is one at a time, and Escape closes it and leaves the window its own', () => {
    openRow(1)
    expect(all('data-poster-picker')).toHaveLength(1)
    const event = { key: 'Escape', target: null, stopped: false, stopPropagation() { this.stopped = true }, currentTarget: { querySelector: () => null } }
    vi.stubGlobal('HTMLTextAreaElement', class {})
    vi.stubGlobal('CSS', { escape: (text: string) => text })
    fire(m, one('data-narration'), 'onKeyDown', event)
    expect(event.stopped).toBe(true)
    expect(all('data-poster-picker')).toHaveLength(0)
    event.stopped = false
    fire(m, one('data-narration'), 'onKeyDown', event)
    expect(event.stopped).toBe(false)
  })

  it('has No picture first, the photos added here, then the project’s others, then the app’s own with those the line speaks of first', async () => {
    await open('We drank coffee', ['couple.jpg'])
    useEditor.setState({ project: { ...s().project, assets: [{ ...s().project.assets[0], id: 'other', path: placeOf('hung.jpg'), name: 'other.jpg' }, ...s().project.assets] } })
    openRow(0)
    const shown = all('data-poster-picture').map((el) => el.props['data-poster-picture'])
    expect(shown.slice(0, 4)).toEqual(['', 'asset-couple', 'other', 'coffee cup'])
    expect(shown).toHaveLength(13)
    click(button('All 138 pictures'))
    expect(all('data-poster-picture')).toHaveLength(141)
  })

  it('shows the photo it has, though it is past the first of many', async () => {
    await open('We drank coffee', Array.from({ length: 20 }, (_, i) => `bust-${i}.jpg`))
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-bust-18' }])
    openRow(0)
    const shown = all('data-poster-picture').map((el) => String(el.props['data-poster-picture'])).filter((id) => id.startsWith('asset-'))
    expect(shown).toHaveLength(15)
    expect(shown.at(-1)).toBe('asset-bust-18')
    expect(picture('asset-bust-18').props['aria-pressed']).toBe(true)
    // One whose file is away is not read.
    here.wanted = []
    useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => (a.id === 'asset-bust-3' ? { ...a, offline: true, path: '/away/bust-3.jpg' } : a)) } })
    m.render()
    expect(here.wanted).not.toContain('/away/bust-3.jpg')
  })

  it('a picture pressed is the line’s, None is words only, each one step', () => {
    click(picture('asset-hung'))
    expect(pick(0).pictures).toEqual([{ asset: 'asset-hung' }])
    expect(picture('asset-hung').props['aria-pressed']).toBe(true)
    click(picture('fire'))
    expect(pick(0).pictures).toEqual([{ prop: 'fire' }])
    click(picture(''))
    expect(pick(0).pictures).toEqual([])
    expect(picture('').props['aria-pressed']).toBe(true)
    expect(steps()).toBe(3)
  })

  it('up to three: each press adds one or takes it off again, the last stays, and One goes back to the first', async () => {
    await open(THREE, ['couple.jpg', 'couple-2.jpg', 'couple-3.jpg'])
    openRow(0)
    click(picture('asset-couple'))
    click(button('Up to three'))
    expect(steps()).toBe(1)
    click(picture('asset-couple-2'))
    click(picture('asset-couple-3'))
    const ids = (): string[] => pick(0).pictures!.map((p) => ('asset' in p ? p.asset : p.prop))
    expect(ids()).toEqual(['asset-couple', 'asset-couple-2', 'asset-couple-3'])
    click(picture('fire'))
    expect(ids()).toEqual(['asset-couple', 'asset-couple-2', 'fire'])
    click(picture('asset-couple-2'))
    click(picture('asset-couple'))
    expect(ids()).toEqual(['fire'])
    click(picture('fire'))
    expect(ids()).toEqual(['fire'])
    click(picture('asset-couple'))
    click(button('One'))
    expect(ids()).toEqual(['fire'])
  })

  it('one that does not fit beside the rest is not taken, and says so until the next press', async () => {
    await open(THREE, ['bust.jpg', 'hung.jpg', 'bust-2.jpg', 'couple.jpg', 'selfie.jpg'])
    openRow(0)
    click(picture('asset-bust'))
    click(button('Up to three'))
    click(picture('asset-hung'))
    const two = [{ asset: 'asset-bust' }, { asset: 'asset-hung' }]
    expect(pick(0).pictures).toEqual(two)
    expect(all('data-poster-beside')).toHaveLength(0)
    const before = steps()
    click(picture('asset-bust-2'))
    expect(pick(0).pictures).toEqual(two)
    expect(steps()).toBe(before)
    expect(wordsOf(one('data-poster-beside'))).toBe('That one does not fit beside the rest.')
    click(picture('asset-hung'))
    expect(all('data-poster-beside')).toHaveLength(0)
    // Chosen before they were cut out, and found to be too wide after.
    s().setPosterPictures(pick(0).id, [{ asset: 'asset-couple' }, { asset: 'asset-selfie' }])
    await rest()
    m.render()
    expect(wordsOf(one('data-poster-beside'))).toBe('These do not fit side by side. Only the first is shown.')
    // And only that one counts.
    expect(s().posterPhotos()).toEqual({ here: 5, used: 3, away: 0 })
  })

  it('has a card for each design that fits, its backgrounds, and why the others do not, only when asked', () => {
    const offers = s().posterOffers(THREE.split('\n')[0], pick(0))
    const fits = [...new Set(offers.filter((o) => o.ok).map((o) => o.layout))]
    expect(all('data-poster-design').map((el) => el.props['data-poster-design'])).toEqual(fits)
    expect(all('data-poster-design').filter((el) => el.props['aria-pressed'] === true).map((el) => el.props['data-poster-design'])).toEqual([pick(0).design!.split('.')[0]])
    const other = fits.find((layout) => layout !== pick(0).design!.split('.')[0] && offers.filter((o) => o.ok && o.layout === layout).length > 1)!
    click(one('data-poster-design', other))
    expect(pick(0)).toMatchObject({ design: `${other}.0`, own: ['design'] })
    click(one('data-poster-ground', `${other}.1`))
    expect(pick(0).design).toBe(`${other}.1`)
    // The card has the background that was chosen, and a second press on it changes nothing.
    click(one('data-poster-design', other))
    expect(pick(0).design).toBe(`${other}.1`)
    expect(steps()).toBe(2)
    const why = offers.find((o) => !o.ok)!.why!
    expect(said(why)).toBe(false)
    click(m.all().find((el) => el.type === 'button' && wordsOf(el).includes('not fit here'))!)
    expect(said(why)).toBe(true)
  })

  it('stays longer or shorter by half a second, between one and ten, or by the length of the line', () => {
    const seconds = (): string => wordsOf(one('data-poster-seconds'))
    const first = seconds()
    expect(noButton('By length')).toBe(true)
    click(one('aria-label', 'Longer'))
    expect(pick(0).seconds! * 2).toBe(Math.round(pick(0).seconds! * 2))
    expect(pick(0).seconds!).toBeGreaterThan(parseFloat(first))
    const longer = pick(0).seconds!
    click(one('aria-label', 'Longer'))
    expect(pick(0).seconds).toBe(longer + 0.5)
    click(one('aria-label', 'Shorter'))
    expect(pick(0).seconds).toBe(longer)
    while (!one('aria-label', 'Shorter').props.disabled) click(one('aria-label', 'Shorter'))
    expect(pick(0).seconds).toBe(1)
    while (!one('aria-label', 'Longer').props.disabled) click(one('aria-label', 'Longer'))
    expect(pick(0).seconds).toBe(10)
    click(button('By length'))
    expect(seconds()).toBe(first)
    expect(pick(0).seconds).toBeUndefined()
  })

  it('makes its poster again only once there is one', async () => {
    expect(all('data-poster-again')).toHaveLength(0)
    click(one('data-poster-build'))
    await rest()
    m.render()
    const clips = s().project.clips.filter((c) => c.poster?.line === pick(0).id).map((c) => c.id)
    click(one('data-poster-again'))
    await rest()
    m.render()
    const now = s().project.clips.filter((c) => c.poster?.line === pick(0).id).map((c) => c.id)
    expect(now.length).toBeGreaterThan(0)
    expect(now.some((id) => clips.includes(id))).toBe(false)
  })
})

describe('Look', () => {
  const fold = (): void => click(m.all().find((el) => el.type === 'button' && wordsOf(el).startsWith('Look'))!)

  it('has three ready sets, three colours, the dots and the big word’s letters, each one step for every poster', async () => {
    await open(THREE)
    expect(all('data-poster-look')).toHaveLength(0)
    fold()
    expect(all('data-poster-look').map((el) => wordsOf(el))).toEqual(['Print', 'Cobalt', 'Garden'])
    expect(all('data-poster-look').map((el) => el.props['aria-pressed'])).toEqual([true, false, false])
    click(one('data-poster-look', 'garden'))
    expect(list().look).toMatchObject(LOOKS[2].colours)
    click(button('Large'))
    expect(list().look.dot).toBe(DOT_SIZES.large)
    click(button('As typed'))
    expect(list().look.letters).toBe('typed')
    expect(steps()).toBe(3)
    expect(m.all().filter((el) => el.props.type === 'color').map((el) => el.props['aria-label'])).toEqual(['Light', 'Colour', 'Dark'])
  })

  it('cannot be changed while a poster stands on a locked track, and says why', async () => {
    await open(THREE)
    click(one('data-poster-build'))
    await rest()
    m.render()
    fold()
    expect(one('id', 'poster-look').props.disabled).toBe(false)
    expect(m.all().filter((el) => wordsOf(el) === LOCKED)).toHaveLength(0)
    useEditor.setState({ project: { ...s().project, tracks: s().project.tracks.map((t) => ({ ...t, locked: true })) } })
    m.render()
    expect(one('id', 'poster-look').props.disabled).toBe(true)
    expect(m.all().filter((el) => el.type === 'p' && wordsOf(el) === LOCKED && !has(el, 'data-poster-said'))).toHaveLength(1)
  })

  it('a colour that is dragged is one undo step', async () => {
    await open(THREE)
    fold()
    const target = { value: '' }
    const well = (): El => one('aria-label', 'Colour')
    fire(m, well(), 'onPointerDown', { currentTarget: target })
    for (const value of ['#112233', '#223344', '#334455']) {
      target.value = value
      fire(m, well(), 'onChange', { target, currentTarget: target, nativeEvent: {} })
    }
    expect(list().look.accent).toBe('#334455')
    expect(steps()).toBe(1)
  })
})

describe('the foot', () => {
  it('says how many it makes, and before the first line only Build, greyed', async () => {
    await open()
    click(one('data-narration-open'))
    expect(wordsOf(one('data-poster-build'))).toBe('Build')
    expect(one('data-poster-build').props.disabled).toBe(true)
    expect(footSays()).toEqual([])
    fire(m, one('data-poster-words'), 'onChange', { target: { value: 'She said yes' } })
    expect(said('Build 1 poster')).toBe(true)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: THREE } })
    expect(said('Build 3 posters')).toBe(true)
    expect(one('data-poster-build').props.disabled).toBe(false)
  })

  it('builds, says what it is doing, has a Stop, and a double click on Build is no Stop', async () => {
    await open(THREE, ['bust.jpg'])
    let go = (): void => undefined
    main.printGate = new Promise<void>((r) => (go = r))
    click(one('data-poster-build'))
    await rest(10)
    m.render()
    expect(all('data-poster-build')).toHaveLength(0)
    expect(wordsOf(foot())).toContain('Printing 1 of')
    const guarded = m.all().find((el) => typeof el.props.onClickCapture === 'function')!
    const second = { detail: 2, stopped: false, stopPropagation() { this.stopped = true } }
    fire(m, guarded, 'onClickCapture', second)
    expect(second.stopped).toBe(true)
    click(one('data-poster-stop'))
    main.printGate = null
    go()
    await rest()
    m.render()
    expect(s().project.clips).toEqual([])
    expect(all('data-poster-build')).toHaveLength(1)
  })

  it('done: what was placed, Build again greyed, and Clear; a changed line says what happens before the press', async () => {
    await open(THREE)
    click(one('data-poster-build'))
    await rest()
    m.render()
    expect(wordsOf(one('data-poster-note'))).toBe('3 posters placed, as ordinary clips.')
    expect(footSays()).toEqual([])
    expect(said('Build again')).toBe(true)
    expect(one('data-poster-build').props.disabled).toBe(true)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: THREE.replace('March', 'April') } })
    expect(all('data-poster-note')).toHaveLength(0)
    expect(footSays()).toEqual(['Line 2 is made again. The other posters stay as you left them.'])
    expect(one('data-poster-build').props.disabled).toBe(false)
    fire(m, one('data-poster-words'), 'onChange', { target: { value: THREE } })
    expect(footSays()).toEqual([NOTHING_CHANGED])
    vi.setSystemTime(Date.now() + CLEAR_WAITS_MS)
    click(one('data-poster-clear'))
    expect(s().project.clips).toEqual([])
    expect(list().words).toBe(THREE)
    expect(all('data-poster-clear')).toHaveLength(0)
    expect(said('Build 3 posters')).toBe(true)
  })

  it('what was placed is not said any more once one of them is deleted', async () => {
    await open(THREE)
    click(one('data-poster-build'))
    await rest()
    m.render()
    s().selectMany(s().project.clips.filter((c) => c.poster?.line === pick(1).id).map((c) => c.id))
    s().deleteSelection()
    m.render()
    expect(all('data-poster-note')).toHaveLength(0)
  })

  it('waits for another build, by its name', async () => {
    await open(THREE)
    useEditor.setState({ directing: true })
    m.render()
    expect(one('data-poster-build').props.disabled).toBe(true)
    expect(footSays()).toEqual(['Wait for the Director to finish'])
  })
})

describe('Match photos', () => {
  const NAMES = ['bust.jpg', 'couple.jpg', 'hung.jpg']
  const matches = (): El[] => all('data-poster-match')
  const status = (): string => wordsOf(m.all().find((el) => el.props.role === 'status')!)
  /** Whether an AI model answers, and how often main was asked. */
  let ready = true
  let asked = 0
  let held: (() => void)[] = []
  let hour = 0
  beforeEach(() => {
    // The store remembers when a match ended, and is the same one in every test.
    vi.setSystemTime(Date.now() + (hour += 3_600_000))
    ready = true
    asked = 0
    held = []
    main.forge.directorStatus = async () => ((asked += 1), [{ id: 'ollama', label: 'o', kind: 'local', ready, reason: null }])
    main.forge.directorSettings = async () => publicConfig(DEFAULT_DIRECTOR)
    main.forge.fileKeys = async (paths: string[]) => Object.fromEntries(paths.map((path) => [path, path]))
    main.forge.directorComplete = async ({ images }: { images?: string[] }) => {
      await new Promise<void>((go) => held.push(go))
      // Every line wants the first photo it may have.
      const answer = images ? { words: `photo ${images[0]}`, people: 'one', shot: 'close', mood: 'warm', product_visible: 'no', hero: 'usable' } : { word: 1, photo: 1 }
      return { text: JSON.stringify(answer), model: 'm', provider: 'ollama', truncated: false }
    }
  })
  const answered = async (): Promise<void> => {
    held.shift()!()
    await rest(0)
    m.render()
  }

  it('is there once an AI model answers, and nobody is asked while there is nothing to match', async () => {
    await open('', NAMES)
    expect([matches().length, asked]).toEqual([0, 0])
    await open(THREE, NAMES.slice(0, 1))
    expect([matches().length, asked]).toEqual([0, 0])
    await open(THREE, NAMES)
    expect(asked).toBe(1)
    expect(matches()).toHaveLength(1)
    expect(status()).toBe('All 3 on posters.')
    s().setPosterPictures(pick(0).id, [])
    m.render()
    expect(status()).toBe('2 of 3 on posters.')
  })

  it('is not there without one, and the line says what it always said; it comes when the person is back from starting one', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now())
    ready = false
    await open(THREE, NAMES)
    expect(matches()).toHaveLength(0)
    expect(status()).toBe('3 photos, all on posters.')
    ready = true
    page.dispatchEvent(new Event('focus'))
    await rest(0)
    m.render()
    expect(matches()).toHaveLength(1)
    // One that answers is not asked again at every look at the window.
    const before = asked
    await rest(60_000)
    page.dispatchEvent(new Event('focus'))
    await rest(0)
    expect(asked).toBe(before)
  })

  it('says how far it is, with an X beside it; Build waits, and a line’s picture can still be chosen by hand', async () => {
    await open(THREE, NAMES)
    openRow(0)
    // The second click of a double click falls on the X, which comes in under it: it is taken at the window.
    const atWindow = (detail: number): boolean => page.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail }))
    expect(atWindow(1)).toBe(true)
    click(one('data-poster-match'))
    expect(atWindow(2)).toBe(false)
    await rest(0)
    m.render()
    expect(status()).toBe('Looking at photo 1 of 3')
    expect(matches()).toHaveLength(0)
    expect(one('data-poster-build').props.disabled).toBe(true)
    expect(footSays()).toEqual([MATCH_FIRST])
    click(all('title', 'Words only').find((el) => el.type === 'button')!)
    expect(pick(0)).toMatchObject({ pictures: [], own: ['pictures'] })
    // Each of them is asked about twice: what is in it, and what it tells.
    for (let i = 0; i < 6; i++) await answered()
    expect(status()).toBe('Choosing photos, 1 of 3')
    click(one('data-poster-match-stop'))
    expect(s().posterMatching).toBeNull()
    expect(status()).toBe('2 of 3 on posters.')
    expect(matches()).toHaveLength(1)
    expect(one('data-poster-build').props.disabled).toBe(false)
    expect(all('data-poster-matched')).toHaveLength(0)
  })

  it('names the photo that is on no poster now, until something else is done', async () => {
    await open(THREE, NAMES)
    click(one('data-poster-match'))
    await rest(0)
    while (held.length > 0) await answered()
    await rest(0)
    m.render()
    expect(status()).toBe('2 of 3 on posters.')
    expect(wordsOf(one('data-poster-matched'))).toBe('hung.jpg is on no poster.')
    s().undo()
    m.render()
    expect(all('data-poster-matched')).toHaveLength(0)
    expect(status()).toBe('All 3 on posters.')
  })

  it('stops by itself when its photos are gone, a drive pulled out or taken from the project: the X went with them, and Build waited for ever', async () => {
    const gone = [
      () => useEditor.setState({ project: { ...s().project, assets: s().project.assets.map((a) => ({ ...a, offline: true })) } }),
      () => s().posterList().photos!.forEach((id) => s().removeAsset(id))
    ]
    for (const [i, go] of gone.entries()) {
      await open(THREE, NAMES)
      await rest(CLEAR_WAITS_MS)
      click(one('data-poster-match'))
      await rest(0)
      m.render()
      expect(all('data-poster-match-stop')).toHaveLength(1)
      go()
      m.render()
      await rest(0)
      m.render()
      expect([s().posterMatching, all('data-poster-match-stop').length]).toEqual([null, 0])
      expect(footSays()).not.toContain(MATCH_FIRST)
      expect(all('data-poster-matched')).toHaveLength(0)
      if (i === 1) expect(one('data-poster-build').props.disabled).toBe(false)
    }
  })

  it('says before the press how many it looks at when there are more than a person would wait for', async () => {
    await open(THREE, NAMES)
    expect(one('data-poster-match').props.title).toBe('The AI looks at your photos and picks one for each line. What you picked yourself stays.')
    await open(THREE, Array.from({ length: 41 }, (_, i) => `bust-${i}.jpg`))
    expect(one('data-poster-match').props.title).toBe('The AI looks at 40 of your 41 photos and picks one for each line. What you picked yourself stays.')
  })

  it('waits for a Build', async () => {
    await open(THREE, NAMES)
    useEditor.setState({ postersBuilding: true, posterWork: { line: 'Printing 1 of 3', at: 0, of: 3 } })
    m.render()
    expect(one('data-poster-match').props.disabled).toBe(true)
  })
})
